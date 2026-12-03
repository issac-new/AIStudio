// 摩擦分析 Harness API HTTP 投影守门（Task 7，真 koa + fetch）：
// 三端点的成功/400/403/409/502 形态与 unavailable 降级；请求体额外配置键 400
// （变异探针锚点：controller 删额外键检查 → client_config_forbidden 用例 FAIL）；
// 响应体不携带会话原文（secret-user-text）。
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { acquireLease, analysisKey, releaseLease, saveAnalysis } from '../analysis-store'
import { loadFrictionConfig } from '../config'
import { loadEvalConfig } from '../../eval/types'
import type { AnalysisRecord } from '../types'

let dir: string
let server: import('node:http').Server
let port: number
let currentActor: Record<string, unknown>

const ENV_KEYS = ['HERMES_HOME', 'HERMES_WEB_UI_HOME', 'HERMES_INCIDENT_DB', 'GRAPH_JUDGE_BASE_URL', 'GRAPH_JUDGE_MODEL', 'GRAPH_JUDGE_API_KEY', 'EVAL_JUDGE_BASE_URL', 'EVAL_JUDGE_MODEL'] as const
const savedEnv: Record<string, string | undefined> = {}

const SECRET = 'secret-user-text'

const PROFILE_DDL = `
  CREATE TABLE sessions (id TEXT PRIMARY KEY, title TEXT, profile TEXT, started_at INTEGER, last_active INTEGER);
  CREATE TABLE messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL DEFAULT '',
    tool_call_id TEXT,
    tool_calls TEXT,
    tool_name TEXT,
    timestamp INTEGER NOT NULL,
    finish_reason TEXT,
    task_id TEXT
  );
`

function writeProfileDb(profile: string, sessionId: string, content: string): void {
  mkdirSync(join(dir, 'home', 'profiles', profile), { recursive: true })
  const db = new DatabaseSync(join(dir, 'home', 'profiles', profile, 'state.db'))
  try {
    db.exec(PROFILE_DDL)
    db.prepare('INSERT INTO sessions (id, title, profile, started_at, last_active) VALUES (?, ?, ?, ?, ?)')
      .run(sessionId, `${sessionId} 标题`, profile, 1699900000, 1699990000)
    const ins = db.prepare('INSERT INTO messages (session_id, role, content, timestamp) VALUES (?, ?, ?, ?)')
    ins.run(sessionId, 'user', content, 1699900001000)
    ins.run(sessionId, 'assistant', '收到，我先检查', 1699900002000)
  } finally {
    db.close()
  }
}

function studioDbFixture(): string {
  const file = join(dir, 'studio.db')
  const db = new DatabaseSync(file)
  try {
    db.exec(`
      CREATE TABLE sessions (id TEXT PRIMARY KEY, title TEXT, profile TEXT, user_id TEXT, studio_user_id TEXT, started_at INTEGER, last_active INTEGER);
      CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT NOT NULL, role TEXT NOT NULL, content TEXT NOT NULL DEFAULT '', timestamp INTEGER NOT NULL);
    `)
    const ins = db.prepare('INSERT INTO sessions (id, title, profile, user_id, studio_user_id, started_at, last_active) VALUES (?, ?, ?, ?, ?, ?, ?)')
    ins.run('mine-1', '我的会话', null, 'u-alice', null, 1699900000, 1699990000)
    ins.run('other-1', '他人会话', null, 'u-bob', null, 1699900000, 1699990000)
  } finally {
    db.close()
  }
  return file
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'friction-http-'))
  for (const key of ENV_KEYS) {
    savedEnv[key] = process.env[key]
    delete process.env[key]
  }
  process.env.HERMES_HOME = join(dir, 'home')
  process.env.HERMES_WEB_UI_HOME = join(dir, 'webui')
  process.env.GRAPH_JUDGE_BASE_URL = 'http://127.0.0.1:1' // 不可达：POST 走到生成必 502
  process.env.GRAPH_JUDGE_MODEL = 'gen-model'
  process.env.EVAL_JUDGE_BASE_URL = 'http://127.0.0.1:9102'
  process.env.EVAL_JUDGE_MODEL = 'judge-model'
  currentActor = { id: 'u-alice', username: 'alice', role: 'user', profiles: ['alpha'], status: 'active' }

  const Koa = (await import('koa')).default
  const { frictionRoutes } = await import('../controller')
  const app = new Koa()
  // 测试注入认证主体与 JSON body 解析（生产由 bootstrap 中间件承担）
  app.use(async (ctx: unknown, next: () => Promise<unknown>) => {
    const c = ctx as { state: Record<string, unknown>; method: string }
    c.state.user = currentActor
    return next()
  })
  app.use(async (ctx: unknown, next: () => Promise<unknown>) => {
    const c = ctx as { method: string; req: import('node:http').IncomingMessage; request: { body?: unknown } }
    if (c.method === 'POST' || c.method === 'PUT' || c.method === 'PATCH') {
      const chunks: Buffer[] = []
      for await (const chunk of c.req) chunks.push(Buffer.from(chunk))
      const raw = Buffer.concat(chunks).toString('utf8')
      c.request.body = raw ? JSON.parse(raw) : {}
    }
    await next()
  })
  app.use(frictionRoutes.routes())
  app.use(frictionRoutes.allowedMethods())
  const { createServer } = await import('node:http')
  server = createServer(app.callback())
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  port = (server.address() as { port: number }).port
})

afterEach(async () => {
  server.close()
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key]
    else process.env[key] = savedEnv[key]
  }
  rmSync(dir, { recursive: true, force: true })
})

const get = async (path: string): Promise<{ status: number; body: any }> => {
  const res = await fetch(`http://127.0.0.1:${port}${path}`)
  return { status: res.status, body: await res.json() }
}

const post = async (body: unknown, asActor: Record<string, unknown> = currentActor): Promise<{ status: number; body: any }> => {
  const previous = currentActor
  currentActor = asActor
  try {
    const res = await fetch(`http://127.0.0.1:${port}/analyses`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    })
    return { status: res.status, body: await res.json() }
  } finally {
    currentActor = previous
  }
}

const storeRoot = (): string => join(dir, 'webui', 'friction')

function currentConfig() {
  return loadFrictionConfig(process.env, loadEvalConfig())
}

describe('GET /sessions', () => {
  it('studio 源：只读模型降级与归属过滤', async () => {
    // 库缺席 → 200 + available:false（读模型降级）
    process.env.HERMES_INCIDENT_DB = join(dir, 'missing.db')
    const missing = await get('/sessions?source=studio')
    expect(missing.status).toBe(200)
    expect(missing.body).toMatchObject({ ok: true, available: false })

    // 库在 → 只回本人会话（alice 只见 mine-1）
    process.env.HERMES_INCIDENT_DB = studioDbFixture()
    const ok = await get('/sessions?source=studio')
    expect(ok.status).toBe(200)
    expect(ok.body.available).toBe(true)
    expect(ok.body.rows.map((r: { sessionId: string }) => r.sessionId)).toEqual(['mine-1'])
    expect(ok.body.total).toBe(1)
  })

  it('profile 源：非法名 400、越权 403、缺库降级', async () => {
    expect((await get('/sessions?source=profile&profile=..%2Fx')).status).toBe(400)
    expect((await get('/sessions?source=profile&profile=forbidden-x')).status).toBe(403)
    // alice 无 alpha 库 → available:false 降级（授权已过：profiles 含 alpha）
    const missing = await get('/sessions?source=profile&profile=alpha')
    expect(missing.body).toMatchObject({ ok: true, available: false })
    // 越权：bob 无 alpha 授权 → 403 profile_forbidden
    const saved = currentActor
    currentActor = { id: 'u-bob', username: 'bob', role: 'user', profiles: ['bob'], status: 'active' }
    try {
      const res = await get('/sessions?source=profile&profile=alpha')
      expect(res.status).toBe(403)
      expect(res.body.code).toBe('profile_forbidden')
    } finally {
      currentActor = saved
    }
  })
})

describe('POST /analyses 写面', () => {
  const validBody = {
    source: 'profile',
    profile: 'alpha',
    sessions: [{ sessionId: 'ps1' }],
    confirmModelUse: true,
  }

  it('confirmModelUse 缺失 → 400 model_use_not_confirmed', async () => {
    const res = await post({ ...validBody, confirmModelUse: undefined })
    expect(res.status).toBe(400)
    expect(res.body.code).toBe('model_use_not_confirmed')
  })

  it('额外配置键（baseUrl/dbFile/apiKey/profilesRoot）→ 400 client_config_forbidden', async () => {
    const res = await post({ ...validBody, baseUrl: 'http://evil', dbFile: '/tmp/x.db', apiKey: 'sk-anything' })
    expect(res.status).toBe(400)
    expect(res.body.code).toBe('client_config_forbidden')
    expect(JSON.stringify(res.body)).not.toContain('sk-anything')
  })

  it('超 3 会话 → 400 too_many_sessions', async () => {
    const res = await post({ ...validBody, sessions: [{ sessionId: '1' }, { sessionId: '2' }, { sessionId: '3' }, { sessionId: '4' }] })
    expect(res.status).toBe(400)
    expect(res.body.code).toBe('too_many_sessions')
  })

  it('读取层缺库 → 502 source_unavailable（Task 2 concern ①收口，非 500 裸抛）', async () => {
    const res = await post(validBody)
    expect(res.status).toBe(502)
    expect(res.body.code).toBe('source_unavailable')
    expect(res.body.analysisId).toMatch(/^[0-9a-f]{24}$/)
    // 失败存档可查
    const id = res.body.analysisId as string
    expect(existsSync(join(storeRoot(), `${id}.json`))).toBe(true)
  })

  it('profile 越权 → 403 profile_forbidden（带 analysisId）', async () => {
    const bob = { id: 'u-bob', username: 'bob', role: 'user', profiles: ['bob'], status: 'active' }
    const res = await post(validBody, bob)
    expect(res.status).toBe(403)
    expect(res.body.code).toBe('profile_forbidden')
    expect(res.body.analysisId).toMatch(/^[0-9a-f]{24}$/)
  })

  it('生成失败 → 502 generation_failed + analysisId；GET 存档 status=failed；正文不漏出', async () => {
    writeProfileDb('alpha', 'ps1', `部署失败原文 ${SECRET}`)
    const res = await post(validBody)
    expect(res.status).toBe(502)
    expect(res.body.code).toBe('generation_failed')
    const id = res.body.analysisId as string
    expect(id).toMatch(/^[0-9a-f]{24}$/)
    // 响应不携带会话原文与密钥
    expect(JSON.stringify(res.body)).not.toContain(SECRET)
    // 失败存档同样不携带正文
    expect(readFileSync(join(storeRoot(), `${id}.json`), 'utf8')).not.toContain(SECRET)
    // GET 存档：本人可读 status=failed
    const got = await get(`/analyses/${id}`)
    expect(got.status).toBe(200)
    expect(got.body.record.status).toBe('failed')
    expect(got.body.record.actorId).toBe('u-alice')
  })

  it('租约内同键请求 → 409 analysis_in_progress', async () => {
    writeProfileDb('alpha', 'ps1', '任意内容')
    const config = currentConfig()
    const id = analysisKey({
      actor: { id: 'u-alice', username: 'alice', role: 'user', profiles: ['alpha'], status: 'active' },
      source: 'profile', profile: 'alpha', sessions: [{ sessionId: 'ps1' }], config,
    })
    acquireLease(storeRoot(), id, Date.now())
    try {
      const res = await post(validBody)
      expect(res.status).toBe(409)
      expect(res.body.code).toBe('analysis_in_progress')
      expect(res.body.analysisId).toBe(id)
    } finally {
      releaseLease(storeRoot(), id)
    }
  })

  // 终审①：预置终态 review_rejected 存档后重放同请求，断言 422 文案按 outputs 实况两形态。
  function rejectedArchiveFixture(analysisId: string, outputs: AnalysisRecord['outputs']): AnalysisRecord {
    const config = currentConfig()
    return {
      analysisId,
      status: 'review_rejected',
      createdAt: 1,
      actorId: 'u-alice',
      source: 'profile',
      profile: 'alpha',
      sessionCount: 1,
      turnCount: 1,
      stats: { duplicateEvents: 0, noiseRows: 0, crossSessionRows: 0 },
      interventionCounts: { correction: 1, supplementation: 0, progression: 0, none: 0, unclassified: 0 },
      layerCounts: { context: 0, tool_capability: 1, workflow: 0, project_memory: 0, evaluation_observability: 0, constraint_recovery: 0, unclassified: 0 },
      findings: { assessmentCount: 1, candidateCount: 2, promotedCount: 2, approvedCount: 1, reviewRejectedCount: 1, reviewUnknownCount: 0, draftCount: 0 },
      outputs,
      generator: config.generator,
      reviewer: config.reviewer,
      rejectedCount: 0,
      reviewStatus: 'review_rejected',
    }
  }

  function saveRejectedArchive(outputs: AnalysisRecord['outputs']): string {
    const id = analysisKey({
      actor: { id: 'u-alice', username: 'alice', role: 'user', profiles: ['alpha'], status: 'active' },
      source: 'profile', profile: 'alpha', sessions: [{ sessionId: 'ps1' }], config: currentConfig(),
    })
    saveAnalysis(storeRoot(), rejectedArchiveFixture(id, outputs))
    return id
  }

  it('review_rejected 回放（零写入）→ 422 维持旧文案', async () => {
    const id = saveRejectedArchive([
      { kind: 'knowledge', action: 'review_rejected', created: false, reasons: ['评审拒绝'] },
    ])
    const res = await post(validBody)
    expect(res.status).toBe(422)
    expect(res.body.code).toBe('review_rejected')
    expect(res.body.error).toBe('独立复核未通过，未产生任何写入或提案')
    expect(res.body.analysisId).toBe(id)
    expect(res.body.writtenCount).toBe(0)
  })

  it('review_rejected 回放（混合评审已写入）→ 422 新文案如实区分（终审①）', async () => {
    const id = saveRejectedArchive([
      { kind: 'knowledge', action: 'fresh', created: true, pathOrProposalId: '/tmp/kb/KB-CANDIDATE-FRICTION-001.md', reasons: ['全库无显著相似条目'] },
      { kind: 'system_prompt', action: 'review_rejected', created: false, reasons: ['评审拒绝'] },
    ])
    const res = await post(validBody)
    expect(res.status).toBe(422)
    expect(res.body.code).toBe('review_rejected')
    expect(res.body.error).toBe('评审拒绝 1 项，但已写入 1 项（见 outputs；重试不会重复写入）')
    expect(res.body.analysisId).toBe(id)
    expect(res.body.writtenCount).toBe(1)
    expect(res.body.rejectedCount).toBe(1)
    // 已写入内容可经 GET 存档确认（API 面不再只有 422 一个信号）
    const got = await get(`/analyses/${id}`)
    expect(got.status).toBe(200)
    expect(got.body.record.outputs[0]).toMatchObject({ created: true, action: 'fresh' })
  })
})

describe('GET /analyses/:id', () => {
  it('404 未知 id；403 他人存档；200 本人存档', async () => {
    expect((await get('/analyses/ffffffffffffffffffffffff')).status).toBe(404)
    expect((await get('/analyses/not-an-id')).status).toBe(404)

    const config = currentConfig()
    const ownId = analysisKey({
      actor: { id: 'u-alice', username: 'alice', role: 'user', profiles: ['alpha'], status: 'active' },
      source: 'studio', profile: null, sessions: [{ sessionId: 's1' }], config,
    })
    const otherId = analysisKey({
      actor: { id: 'u-bob', username: 'bob', role: 'user', profiles: ['bob'], status: 'active' },
      source: 'studio', profile: null, sessions: [{ sessionId: 's1' }], config,
    })
    const record: AnalysisRecord = {
      analysisId: ownId,
      status: 'completed',
      createdAt: 1,
      actorId: 'u-alice',
      source: 'studio',
      profile: null,
      sessionCount: 1,
      turnCount: 1,
      stats: { duplicateEvents: 0, noiseRows: 0, crossSessionRows: 0 },
      interventionCounts: { correction: 1, supplementation: 0, progression: 0, none: 0, unclassified: 0 },
      layerCounts: { context: 0, tool_capability: 1, workflow: 0, project_memory: 0, evaluation_observability: 0, constraint_recovery: 0, unclassified: 0 },
      findings: { assessmentCount: 1, candidateCount: 0, promotedCount: 0, approvedCount: 0, reviewRejectedCount: 0, reviewUnknownCount: 0, draftCount: 0 },
      outputs: [],
      generator: config.generator,
      reviewer: config.reviewer,
      rejectedCount: 0,
      reviewStatus: 'draft',
    }
    saveAnalysis(storeRoot(), record)
    saveAnalysis(storeRoot(), { ...record, analysisId: otherId, actorId: 'u-bob' })

    expect((await get(`/analyses/${ownId}`)).status).toBe(200)
    const forbidden = await get(`/analyses/${otherId}`)
    expect(forbidden.status).toBe(403)
    expect(forbidden.body.code).toBe('analysis_forbidden')
  })
})

describe('GET /discover（摩擦候选发现，人触发）', () => {
  // 真实库口径：失败的工具结果 role=tool ＋ finish_reason=error（vendor agent-clients.ts:1951）
  function studioDbWithTools(): string {
    const file = join(dir, 'studio-tools.db')
    const db = new DatabaseSync(file)
    try {
      db.exec(`
        CREATE TABLE sessions (id TEXT PRIMARY KEY, title TEXT, profile TEXT, user_id TEXT, studio_user_id TEXT, started_at INTEGER, last_active INTEGER);
        CREATE TABLE messages (
          id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT NOT NULL, role TEXT NOT NULL, content TEXT NOT NULL DEFAULT '',
          tool_call_id TEXT, tool_calls TEXT, tool_name TEXT, timestamp INTEGER NOT NULL, finish_reason TEXT, task_id TEXT
        );
      `)
      const nowSec = Math.floor(Date.now() / 1000)
      const ins = db.prepare('INSERT INTO sessions (id, title, profile, user_id, studio_user_id, started_at, last_active) VALUES (?, ?, ?, ?, ?, ?, ?)')
      ins.run('mine-clean', '干净会话', null, 'u-alice', null, nowSec, nowSec)
      ins.run('mine-bad', '我的坏会话', null, 'u-alice', null, nowSec, nowSec)
      ins.run('other-bad', '他人坏会话', null, 'u-bob', null, nowSec, nowSec)
      const msg = db.prepare('INSERT INTO messages (session_id, role, content, tool_call_id, tool_name, timestamp, finish_reason) VALUES (?, ?, ?, ?, ?, ?, ?)')
      let ts = nowSec * 1000
      const user = (sid: string) => msg.run(sid, 'user', `${SECRET}-discover`, null, null, ts++, null)
      const tool = (sid: string, i: number, failed: boolean) => msg.run(sid, 'tool', '', `call-${sid}-${i}`, 'terminal_exec', ts++, failed ? 'error' : null)
      user('mine-clean'); tool('mine-clean', 1, false)
      user('mine-bad'); tool('mine-bad', 1, true); tool('mine-bad', 2, true); tool('mine-bad', 3, true)
      user('other-bad'); tool('other-bad', 1, true); tool('other-bad', 2, true); tool('other-bad', 3, true)
    } finally {
      db.close()
    }
    return file
  }

  it('source 非法 400、profile 非法名 400（与 /sessions 同口径）；库缺席 200 + available:false', async () => {
    expect((await get('/discover?source=bogus')).status).toBe(400)
    expect((await get('/discover?source=profile&profile=..%2Fx')).status).toBe(400)
    process.env.HERMES_INCIDENT_DB = join(dir, 'missing.db')
    expect((await get('/discover?source=studio')).body).toMatchObject({ ok: true, available: false })
  })

  it('候选只含本人有信号的会话（归属过滤）、理由带数字、响应不带会话正文；days/limit 非法值回缺省不 400', async () => {
    process.env.HERMES_INCIDENT_DB = studioDbWithTools()
    const r = await get('/discover?source=studio&days=30')
    expect(r.status).toBe(200)
    expect(r.body).toMatchObject({ ok: true, available: true, days: 30, total: 2, scanned: 2, skipped: 0, truncated: false })
    expect(r.body.candidates.map((c: { sessionId: string }) => c.sessionId)).toEqual(['mine-bad'])
    expect(r.body.candidates[0].reasons).toContain('同一工具连续失败 3 次')
    expect(JSON.stringify(r.body)).not.toContain(`${SECRET}-discover`)
    const fallback = await get('/discover?source=studio&days=abc&limit=-3')
    expect(fallback.status).toBe(200)
    expect(fallback.body.days).toBe(7)
  })
})
