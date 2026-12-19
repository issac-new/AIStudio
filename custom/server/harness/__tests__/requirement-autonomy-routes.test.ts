// 需求自主完成率端点的只读路由守门（2026-12-19 吸收 L056）：真 Koa + fetch，家目录指到临时目录，
// 夹具按用例写，不读本机真实的看板库、会话库与身份台账。
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer, type Server } from 'node:http'

let dir = ''
let server: Server
let port = 0
const saved: Record<string, string | undefined> = {}
const ENV_KEYS = [
  'HERMES_WEB_UI_HOME', 'HERMES_HOME', 'HERMES_KANBAN_HOME', 'AGENT_IDENTITY_STORE', 'HERMES_ENFORCE_APPROVALS_DIR',
] as const

const get = async (path: string): Promise<{ status: number; body: any; text: string }> => {
  const res = await fetch(`http://127.0.0.1:${port}${path}`)
  const text = await res.text()
  return { status: res.status, body: JSON.parse(text), text }
}

const SECRET = '不得外泄-标题与正文'

/** 隔离家目录里种：人发起的会话派了一个任务，卡停下来等过授权一次，人追加过两条消息。 */
function seed(): void {
  const kanban = process.env.HERMES_KANBAN_HOME as string
  const home = process.env.HERMES_HOME as string
  const ids = process.env.AGENT_IDENTITY_STORE as string
  const now = Date.now()
  mkdirSync(join(kanban, 'kanban', 'boards', 'alpha'), { recursive: true })
  const db = new DatabaseSync(join(kanban, 'kanban', 'boards', 'alpha', 'kanban.db'))
  db.exec('CREATE TABLE tasks (id TEXT PRIMARY KEY, title TEXT, status TEXT, created_at INTEGER, completed_at INTEGER, session_id TEXT)')
  db.exec('CREATE TABLE task_events (id INTEGER PRIMARY KEY, task_id TEXT, kind TEXT, payload TEXT, created_at INTEGER)')
  db.prepare('INSERT INTO tasks VALUES (?, ?, ?, ?, ?, ?)').run('T1', SECRET, 'done', Math.floor(now / 1000) - 7200, Math.floor(now / 1000) - 3600, 'root-1')
  db.prepare('INSERT INTO tasks VALUES (?, ?, ?, ?, ?, ?)').run('T2', SECRET, 'done', Math.floor(now / 1000) - 7200, Math.floor(now / 1000) - 3600, null)
  const insert = db.prepare('INSERT INTO task_events (task_id, kind, payload, created_at) VALUES (?, ?, ?, ?)')
  insert.run('T1', 'needs_decision', JSON.stringify({ reason: SECRET }), Math.floor(now / 1000) - 7000)
  insert.run('T1', 'needs_decision', JSON.stringify({ reason: SECRET }), Math.floor(now / 1000) - 6900)
  insert.run('T1', 'claimed', '{}', Math.floor(now / 1000) - 6800)
  db.close()
  mkdirSync(join(home, 'profiles', 'orch'), { recursive: true })
  const sdb = new DatabaseSync(join(home, 'profiles', 'orch', 'state.db'))
  sdb.exec('CREATE TABLE sessions (id TEXT PRIMARY KEY, source TEXT, parent_session_id TEXT)')
  sdb.exec('CREATE TABLE messages (id INTEGER PRIMARY KEY, session_id TEXT, role TEXT, content TEXT, timestamp INTEGER)')
  sdb.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run('root-1', 'tui', null)
  for (const role of ['user', 'assistant', 'user', 'user', 'tool']) sdb.prepare('INSERT INTO messages (session_id, role, content, timestamp) VALUES (?, ?, ?, ?)').run('root-1', role, SECRET, 1)
  sdb.close()
  mkdirSync(ids, { recursive: true })
  writeFileSync(join(ids, 'identities.json'), JSON.stringify({ identities: [], nextSeq: 1, nextDelegationSeq: 1 }))
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'requirement-autonomy-http-'))
  for (const key of ENV_KEYS) {
    saved[key] = process.env[key]
    delete process.env[key]
  }
  for (const sub of ['web', 'home', 'kanban', 'ids', 'approvals']) mkdirSync(join(dir, sub), { recursive: true })
  process.env.HERMES_WEB_UI_HOME = join(dir, 'web')
  process.env.HERMES_HOME = join(dir, 'home')
  process.env.HERMES_KANBAN_HOME = join(dir, 'kanban')
  process.env.AGENT_IDENTITY_STORE = join(dir, 'ids')
  // 执法审批单存在系统临时目录，不随家目录隔离：单独指开，别读到他人在途的真实挂单。
  process.env.HERMES_ENFORCE_APPROVALS_DIR = join(dir, 'approvals')
  const autonomy = await import('../requirement-autonomy')
  autonomy._resetRequirementAutonomyCacheForTests()
  const Koa = (await import('koa')).default
  const mod = await import('../harness-controller')
  const app = new Koa()
  app.use(mod.harnessRoutes.routes())
  server = createServer(app.callback())
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  port = (server.address() as { port: number }).port
})

afterEach(async () => {
  await new Promise<void>((r) => server.close(() => r()))
  const autonomy = await import('../requirement-autonomy')
  autonomy._resetRequirementAutonomyCacheForTests()
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key]
    else process.env[key] = saved[key]
  }
  rmSync(dir, { recursive: true, force: true })
})

describe('GET /api/harness/requirement-autonomy', () => {
  it('读到隔离家目录里的看板库、会话库与身份台账，回包结构与读数对得上；不带任务标题、消息正文与会话号', async () => {
    seed()
    const { status, body, text } = await get('/api/harness/requirement-autonomy')
    expect(status).toBe(200)
    expect(body.ok).toBe(true)
    const r = body.report
    expect(r.available).toBe(true)
    expect(r.windowDays).toBe(90)
    expect(r.sources).toEqual({ kanban: 'ok', sessions: 'ok', identities: 'ok' })
    expect(r.byTask).toMatchObject({ units: 2, autonomous: 2, rate: null, stage: null, smallSample: true, interventions: { waitEpisodes: 1, needsInput: 0, humanEvents: 0, humanMessages: 0, total: 1 } })
    expect(r.bySession).toMatchObject({ units: 2, interventions: { waitEpisodes: 1, humanMessages: 2, total: 3 } })
    expect(r.threshold).toEqual({ maxInterventions: 10, halfSupervisedRate: 0.7, fullAutonomyRate: 0.9, minSample: 5 })
    // 读的是隔离家目录：只有一块板、一个会话库、零个身份。
    expect(r.coverage).toMatchObject({ kanbanDbs: 1, sessionDbs: 1, identities: 0, tasksTotal: 2 })
    expect(text).not.toContain('不得外泄')
    expect(text).not.toContain('root-1')
    expect(r.limits.length).toBeGreaterThan(0)
  })

  it('窗口天数：缺省 90；7 天照取；非法回落 90；超上限取 365', async () => {
    seed()
    expect((await get('/api/harness/requirement-autonomy?days=7')).body.report.windowDays).toBe(7)
    expect((await get('/api/harness/requirement-autonomy?days=abc')).body.report.windowDays).toBe(90)
    expect((await get('/api/harness/requirement-autonomy?days=5000')).body.report.windowDays).toBe(365)
  })

  it('隔离家目录里什么都没有：可用、零个需求、比例与阶段为空，不报不可用', async () => {
    const { status, body } = await get('/api/harness/requirement-autonomy')
    expect(status).toBe(200)
    expect(body.report.available).toBe(true)
    expect(body.report.byTask.units).toBe(0)
    expect(body.report.byTask.rate).toBeNull()
    expect(body.report.byTask.stage).toBeNull()
    expect(body.report.coverage.kanbanDbs).toBe(0)
    expect(body.report.problems).toEqual({})
  })
})
