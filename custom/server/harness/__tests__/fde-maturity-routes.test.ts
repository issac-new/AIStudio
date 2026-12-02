// FDE 内部自评路由（2026-12-02 FDE 批三规格；计划 Task 3）。
// 真 Koa + fetch；临时 HERMES_HOME 与四类账本目录，people.json 预置在岗 person-1，
// AISTUDIO_LOCAL_OPERATOR=person-1；测试后恢复全部 env 原值（不触真 home/真仓）。
// 断言口径：门→鉴权→输入→服务端重算的顺序与错误码；客户端自报 availability 一律不采信。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { appendEvidence } from '../../evidence/evidence-store'
import { FDE_DOMAINS, FDE_ITEMS, FDE_LEVELS, FDE_SOURCE_REVISION } from '../fde-maturity'
import { appendFdeAssessment, type FdeAssessmentRecord } from '../fde-maturity-store'

const ENV_KEYS = [
  'HERMES_HOME',
  'HERMES_KANBAN_HOME',
  'AGENT_IDENTITY_STORE',
  'OUTCOME_STORE',
  'EVAL_STORE',
  'HERMES_EVIDENCE_DIR',
  'AISTUDIO_LOCAL_OPERATOR',
  'FDE_SELF_ASSESSMENT',
] as const

const LONG_RATIONALE =
  '内部自评依据：18 项能力证据均已在真实项目中形成可核验交付记录，任务、结果与评测材料可逐条追溯，本等级申报仅为内部自评。'

type ItemEvidence = { itemKey: string; refs: string[]; [extra: string]: unknown }

let root = ''
let server: Server
let port = 0
let savedEnv: Record<string, string | undefined> = {}
/** 非 null 时测试中间件把它注入 ctx.state.user（鉴权路径走上游认证主体）。 */
let stateUser: { id: string; username: string; role: string } | null = null

/** 18 项逐项证据；refsFor 缺省统一指向可用证据。 */
function items(refsFor: (itemKey: string, index: number) => string[] = () => ['evidence:t1:e1']): ItemEvidence[] {
  return FDE_ITEMS.map((item, index) => ({ itemKey: item.key, refs: refsFor(item.key, index) }))
}

async function request(
  path: string,
  init?: { method?: string; body?: unknown },
): Promise<{ status: number; body: Record<string, unknown>; headers: Headers }> {
  const res = await fetch(`http://127.0.0.1:${port}${path}`, {
    method: init?.method ?? 'GET',
    ...(init?.body === undefined
      ? {}
      : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(init.body) }),
  })
  return { status: res.status, body: (await res.json()) as Record<string, unknown>, headers: res.headers }
}

function postAssessment(
  body: unknown,
): Promise<{ status: number; body: Record<string, unknown>; headers: Headers }> {
  return request('/api/harness/fde-maturity/assessments', { method: 'POST', body })
}

function validBody(over: Record<string, unknown> = {}): Record<string, unknown> {
  return { itemEvidence: items(), claimedLevel: null, rationale: LONG_RATIONALE, ...over }
}

beforeEach(async () => {
  savedEnv = {}
  stateUser = null
  for (const key of ENV_KEYS) savedEnv[key] = process.env[key]
  root = mkdtempSync(join(tmpdir(), 'fde-maturity-routes-'))
  const agentIdentity = join(root, 'agent-identity')
  process.env.HERMES_HOME = join(root, 'hermes')
  delete process.env.HERMES_KANBAN_HOME
  process.env.AGENT_IDENTITY_STORE = agentIdentity
  process.env.OUTCOME_STORE = join(root, 'outcome')
  process.env.EVAL_STORE = join(root, 'eval')
  process.env.HERMES_EVIDENCE_DIR = join(root, 'evidence')
  process.env.AISTUDIO_LOCAL_OPERATOR = 'person-1'
  process.env.FDE_SELF_ASSESSMENT = '1'

  mkdirSync(agentIdentity, { recursive: true })
  writeFileSync(
    join(agentIdentity, 'people.json'),
    JSON.stringify({
      people: [
        { id: 'person-1', name: 'Person One', emails: [], active: true, source: 'manual', createdAt: 1 },
      ],
      nextSeq: 2,
    }),
    'utf8',
  )
  mkdirSync(join(root, 'eval'), { recursive: true })
  writeFileSync(join(root, 'eval', 'eval-store.json'), JSON.stringify({ runs: [{ id: 'run-1' }] }), 'utf8')
  appendEvidence({ taskId: 't1', evidenceId: 'e1', kind: 'artifact', artifactType: 'log', ref: 'r', at: Date.now() })
  appendEvidence({
    taskId: 't1',
    evidenceId: 'ext1',
    kind: 'artifact',
    artifactType: 'external-adoption',
    ref: 'r2',
    at: Date.now(),
  })

  const Koa = (await import('koa')).default
  const { harnessRoutes } = await import('../harness-controller')
  const app = new Koa()
  // 鉴权路径测试：按需注入上游认证主体（生产中由会话中间件写入 ctx.state.user）。
  app.use(async (ctx: any, next: () => Promise<unknown>) => {
    if (stateUser) ctx.state.user = stateUser
    await next()
  })
  // 测试用 JSON body 解析（生产由 bootstrap 的 createRequestBodyParser 承担）。
  app.use(async (ctx: any, next: () => Promise<unknown>) => {
    if (ctx.method === 'POST') {
      const chunks: Buffer[] = []
      for await (const chunk of ctx.req) chunks.push(Buffer.from(chunk))
      const raw = Buffer.concat(chunks).toString('utf8')
      ctx.request.body = raw ? JSON.parse(raw) : {}
    }
    await next()
  })
  app.use(harnessRoutes.routes())
  server = createServer(app.callback())
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  port = (server.address() as { port: number }).port
})

// 本文件每例起真实 Koa + 临时账本；并行回归负载下 10s 默认 hook 超时会误报
// （终审实测：与另一处 regress 并行时两次超时，空载复跑全绿）。
vi.setConfig({ hookTimeout: 30000 })

afterEach(async () => {
  if (server?.listening) {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()))
    })
  }
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key]
    else process.env[key] = savedEnv[key]
  }
  rmSync(root, { recursive: true, force: true })
})

describe('FDE 自评路由：功能门', () => {
  it('门关闭时三个端点均 404 fde_self_assessment_disabled（先门后鉴权）', async () => {
    delete process.env.FDE_SELF_ASSESSMENT
    delete process.env.AISTUDIO_LOCAL_OPERATOR

    const getCatalog = await request('/api/harness/fde-maturity')
    expect(getCatalog.status).toBe(404)
    expect(getCatalog.body.code).toBe('fde_self_assessment_disabled')

    const getAssessments = await request('/api/harness/fde-maturity/assessments')
    expect(getAssessments.status).toBe(404)
    expect(getAssessments.body.code).toBe('fde_self_assessment_disabled')

    const post = await postAssessment(validBody())
    expect(post.status).toBe(404)
    expect(post.body.code).toBe('fde_self_assessment_disabled')
  })
})

describe('FDE 自评路由：鉴权', () => {
  it('无认证主体：401 authenticated_actor_required', async () => {
    delete process.env.AISTUDIO_LOCAL_OPERATOR
    const res = await postAssessment(validBody())
    expect(res.status).toBe(401)
    expect(res.body.code).toBe('authenticated_actor_required')
  })

  it('签署人不在岗：400 signer_not_active', async () => {
    process.env.AISTUDIO_LOCAL_OPERATOR = 'ghost'
    const res = await postAssessment(validBody())
    expect(res.status).toBe(400)
    expect(res.body.code).toBe('signer_not_active')
  })
})

describe('FDE 自评路由：输入校验与等级前置', () => {
  it('未知项 / 重复项 / 理由过短：422 invalid_input 且 problems 非空', async () => {
    const unknown = items()
    unknown[0] = { itemKey: 'not_a_real_item', refs: ['evidence:t1:e1'] }
    const duplicate: ItemEvidence[] = [...items(), { itemKey: 'scenario_value', refs: ['evidence:t1:e1'] }]

    const cases = [
      validBody({ itemEvidence: unknown }),
      validBody({ itemEvidence: duplicate }),
      validBody({ rationale: '太短' }),
    ]
    for (const body of cases) {
      const res = await postAssessment(body)
      expect(res.status).toBe(422)
      expect(res.body.code).toBe('invalid_input')
      expect(Array.isArray(res.body.problems)).toBe(true)
      expect((res.body.problems as string[]).length).toBeGreaterThan(0)
    }
  })

  it('申报等级但某项证据缺失：422 evidence_incomplete 并点名该项', async () => {
    const evidence = items((key) => (key === 'process_design' ? ['evidence:t1:missing'] : ['evidence:t1:e1']))
    const res = await postAssessment(validBody({ itemEvidence: evidence, claimedLevel: 2 }))
    expect(res.status).toBe(422)
    expect(res.body.code).toBe('evidence_incomplete')
    expect((res.body.problems as string[]).some((p) => p.includes('process_design'))).toBe(true)
  })

  it('L5 全项可用但无外部采用证据：422 external_adoption_required', async () => {
    const res = await postAssessment(validBody({ claimedLevel: 5 }))
    expect(res.status).toBe(422)
    expect(res.body.code).toBe('external_adoption_required')
    // base error 固定为通用句，公告口径只出现在 problems 一次（前端两处都渲染，避免同句重复）。
    expect(res.body.error).toBe('等级申报证据不完整')
    const l5Problems = (res.body.problems as string[]).filter((p) => p.includes('L5 需要外部组织持续采用证据'))
    expect(l5Problems).toHaveLength(1)
  })

  it('L5 外部采用与 18 项缺项同时存在：code 优先 external_adoption_required，problems 两类都列（D12）', async () => {
    const evidence = items((key) => (key === 'process_design' ? ['evidence:t1:missing'] : ['evidence:t1:e1']))
    const res = await postAssessment(validBody({ itemEvidence: evidence, claimedLevel: 5 }))
    expect(res.status).toBe(422)
    expect(res.body.code).toBe('external_adoption_required')
    const problems = res.body.problems as string[]
    expect(problems.some((p) => p.includes('process_design'))).toBe(true)
    expect(problems.some((p) => p.includes('L5 需要外部组织持续采用证据'))).toBe(true)
  })
})

describe('FDE 自评路由：成功写入与服务端重算', () => {
  it('L5 引用已归档的外部采用证据：201 且该 ref availability 为服务端重算值', async () => {
    const evidence = items((key) => (key === 'scenario_value' ? ['evidence:t1:ext1'] : ['evidence:t1:e1']))
    const res = await postAssessment(validBody({ itemEvidence: evidence, claimedLevel: 5 }))
    expect(res.status).toBe(201)
    expect(res.body.replayed).toBe(false)
    const assessment = res.body.assessment as {
      claimedLevel: number
      sourceRevision: string
      itemEvidence: Array<{ itemKey: string; refs: string[]; availability: string }>
    }
    expect(assessment.claimedLevel).toBe(5)
    expect(assessment.sourceRevision).toBe(FDE_SOURCE_REVISION)
    expect(assessment.itemEvidence.find((e) => e.itemKey === 'scenario_value')).toEqual({
      itemKey: 'scenario_value',
      refs: ['evidence:t1:ext1'],
      availability: 'available',
    })
  })

  it('客户端伪造 availability 不被采信：refs 为空的项按 missing 落账', async () => {
    const evidence = items((key) => (key === 'data_semantics' ? [] : ['evidence:t1:e1']))
    const target = evidence.find((e) => e.itemKey === 'data_semantics')!
    target.availability = 'available'
    const res = await postAssessment(validBody({ itemEvidence: evidence }))
    expect(res.status).toBe(201)
    const assessment = res.body.assessment as {
      itemEvidence: Array<{ itemKey: string; refs: string[]; availability: string }>
    }
    expect(assessment.itemEvidence.find((e) => e.itemKey === 'data_semantics')).toEqual({
      itemKey: 'data_semantics',
      refs: [],
      availability: 'missing',
    })
  })

  it('成功 201 后 GET 可读回：signedBy=person-1、sourceRevision 正确；catalog 18 项/5 域/latest 非空', async () => {
    // 第一项用 eval 引用，证明服务端对 eval 源同样重算为 available。
    const evidence = items((_key, index) => (index === 0 ? ['eval:run-1'] : ['evidence:t1:e1']))
    const created = await postAssessment(validBody({ itemEvidence: evidence }))
    expect(created.status).toBe(201)

    const list = await request('/api/harness/fde-maturity/assessments')
    expect(list.status).toBe(200)
    const assessments = list.body.assessments as Array<{
      signedBy: string
      sourceRevision: string
      itemEvidence: Array<{ availability: string }>
    }>
    expect(assessments).toHaveLength(1)
    expect(assessments[0].signedBy).toBe('person-1')
    expect(assessments[0].sourceRevision).toBe(FDE_SOURCE_REVISION)
    expect(assessments[0].itemEvidence[0].availability).toBe('available')

    const catalog = await request('/api/harness/fde-maturity')
    expect(catalog.status).toBe(200)
    const c = catalog.body.catalog as {
      domains: unknown[]
      items: unknown[]
      levels: unknown[]
      sourceRevision: string
    }
    expect(c.domains).toHaveLength(FDE_DOMAINS.length)
    expect(c.items).toHaveLength(FDE_ITEMS.length)
    expect(c.levels).toHaveLength(FDE_LEVELS.length)
    expect(c.sourceRevision).toBe(FDE_SOURCE_REVISION)
    expect(catalog.body.latest).not.toBeNull()
  })

  it('同 assessmentId 重放：200 replayed:true，不追加第二条', async () => {
    const body = validBody({ assessmentId: 'fde-replay-1' })
    const first = await postAssessment(body)
    expect(first.status).toBe(201)
    expect(first.body.replayed).toBe(false)

    const second = await postAssessment(body)
    expect(second.status).toBe(200)
    expect(second.body.replayed).toBe(true)
    expect((second.body.assessment as { assessmentId: string }).assessmentId).toBe('fde-replay-1')

    const list = await request('/api/harness/fde-maturity/assessments')
    expect(list.body.assessments).toHaveLength(1)
  })

  it('GET assessments 新在前且 limit 生效（1..100 之外回缺省）', async () => {
    const first = await postAssessment(validBody({ assessmentId: 'fde-order-1' }))
    expect(first.status).toBe(201)
    await new Promise((resolve) => setTimeout(resolve, 10))
    const second = await postAssessment(validBody({ assessmentId: 'fde-order-2' }))
    expect(second.status).toBe(201)

    const all = await request('/api/harness/fde-maturity/assessments')
    const rows = all.body.assessments as Array<{ assessmentId: string; signedAt: number }>
    expect(rows.map((r) => r.assessmentId)).toEqual(['fde-order-2', 'fde-order-1'])
    expect(rows[0].signedAt).toBeGreaterThan(rows[1].signedAt)

    const limited = await request('/api/harness/fde-maturity/assessments?limit=1')
    expect((limited.body.assessments as Array<{ assessmentId: string }>).map((r) => r.assessmentId)).toEqual([
      'fde-order-2',
    ])
    const outOfRange = await request('/api/harness/fde-maturity/assessments?limit=0')
    expect((outOfRange.body.assessments as unknown[]).length).toBe(2)
  })
})

describe('FDE 自评路由：assessmentId 幂等键契约', () => {
  it('畸形 assessmentId：422 invalid_input 且 problems 点名 assessmentId', async () => {
    const malformed: unknown[] = [123, '', '   ', ['fde-1'], '自评-1', 'fde-\u0001bad', 'fde/1']
    for (const assessmentId of malformed) {
      const res = await postAssessment(validBody({ assessmentId }))
      expect(res.status, JSON.stringify(assessmentId)).toBe(422)
      expect(res.body.code).toBe('invalid_input')
      expect(
        (res.body.problems as string[]).some((problem) => problem.includes('assessmentId')),
        JSON.stringify(assessmentId),
      ).toBe(true)
    }
    const list = await request('/api/harness/fde-maturity/assessments')
    expect(list.body.assessments).toEqual([])
  })

  it('合法 id trim 后原样落库、可重放；201 响应不带 Location 头（无 GET-by-id 路由）', async () => {
    const id = 'FDE.assessment_1-a'
    const first = await postAssessment(validBody({ assessmentId: `  ${id}  ` }))
    expect(first.status).toBe(201)
    expect(first.headers.get('location')).toBeNull()
    expect((first.body.assessment as { assessmentId: string }).assessmentId).toBe(id)

    const second = await postAssessment(validBody({ assessmentId: id }))
    expect(second.status).toBe(200)
    expect(second.body.replayed).toBe(true)
    expect((second.body.assessment as { assessmentId: string }).assessmentId).toBe(id)

    const list = await request('/api/harness/fde-maturity/assessments')
    expect(list.body.assessments).toHaveLength(1)
  })
})

describe('FDE 自评路由：重放先于结构校验与证据重算', () => {
  it('同 id 不同 body：200 原记录，不重新校验（差异 body 本应 422）', async () => {
    const first = await postAssessment(validBody({ assessmentId: 'fde-idem-1' }))
    expect(first.status).toBe(201)

    const different = await postAssessment(
      validBody({
        assessmentId: 'fde-idem-1',
        claimedLevel: 5,
        rationale: '第二次提交换了理由与证据，按幂等键语义不得覆盖首条记录。',
        itemEvidence: items(() => ['evidence:t1:missing']),
      }),
    )
    expect(different.status).toBe(200)
    expect(different.body.replayed).toBe(true)
    expect(different.body.assessment).toEqual(first.body.assessment)

    const list = await request('/api/harness/fde-maturity/assessments')
    expect(list.body.assessments).toHaveLength(1)
    expect((list.body.assessments as Array<{ rationale: string }>)[0].rationale).toBe(LONG_RATIONALE)
  })

  it('首次成功后证据源消失，同 id 仍 200 原记录（不重算可用性）', async () => {
    const body = validBody({ assessmentId: 'fde-idem-2', claimedLevel: 2 })
    const first = await postAssessment(body)
    expect(first.status).toBe(201)

    rmSync(join(root, 'evidence'), { recursive: true, force: true })
    writeFileSync(join(root, 'eval', 'eval-store.json'), '{ 损坏的评测账', 'utf8')

    const replay = await postAssessment(body)
    expect(replay.status).toBe(200)
    expect(replay.body.replayed).toBe(true)
    expect(replay.body.assessment).toEqual(first.body.assessment)
  })

  it('新 id 同 body：正常 201 并追加第二条', async () => {
    const first = await postAssessment(validBody({ assessmentId: 'fde-idem-3' }))
    expect(first.status).toBe(201)
    const second = await postAssessment(validBody({ assessmentId: 'fde-idem-4' }))
    expect(second.status).toBe(201)
    expect(second.body.replayed).toBe(false)
    const list = await request('/api/harness/fde-maturity/assessments')
    expect(list.body.assessments).toHaveLength(2)
  })
})

describe('FDE 自评路由：读源不可用与身份来源', () => {
  function storedAssessment(assessmentId: string, signedAt: number): FdeAssessmentRecord {
    return {
      assessmentId,
      kind: 'fde_self_assessment',
      sourceRevision: FDE_SOURCE_REVISION,
      itemEvidence: [{ itemKey: 'scenario_value', refs: [], availability: 'missing' }],
      claimedLevel: null,
      rationale: LONG_RATIONALE,
      signedBy: 'person-1',
      signedAt,
      source: 'human-entry',
    }
  }

  it('eval 账损坏：该项 availability=unavailable 且带 detail=read_failed 照常保存（claimedLevel=null）', async () => {
    writeFileSync(join(root, 'eval', 'eval-store.json'), '{ 损坏的评测账', 'utf8')
    const evidence = items((key) => (key === 'scenario_value' ? ['eval:run-1'] : ['evidence:t1:e1']))
    const res = await postAssessment(validBody({ itemEvidence: evidence }))
    expect(res.status).toBe(201)
    const assessment = res.body.assessment as {
      itemEvidence: Array<{ itemKey: string; refs: string[]; availability: string; detail?: string }>
    }
    // 不可读项带原因码；可读项不带 detail（原因码只服务不可读态）。
    expect(assessment.itemEvidence.find((entry) => entry.itemKey === 'scenario_value')).toEqual({
      itemKey: 'scenario_value',
      refs: ['eval:run-1'],
      availability: 'unavailable',
      detail: 'read_failed',
    })
    expect(assessment.itemEvidence.find((entry) => entry.itemKey === 'process_design')).toEqual({
      itemKey: 'process_design',
      refs: ['evidence:t1:e1'],
      availability: 'available',
    })
  })

  it('伪造 signedBy/signedAt/sourceRevision 被忽略：取登录身份、当前时间与常量', async () => {
    const before = Date.now()
    const res = await postAssessment(
      validBody({ signedBy: 'forged', signedAt: 1, sourceRevision: 'forged-revision' }),
    )
    expect(res.status).toBe(201)
    const assessment = res.body.assessment as { signedBy: string; signedAt: number; sourceRevision: string }
    expect(assessment.signedBy).toBe('person-1')
    expect(assessment.signedAt).toBeGreaterThanOrEqual(before)
    expect(assessment.signedAt).toBeLessThanOrEqual(Date.now())
    expect(assessment.sourceRevision).toBe(FDE_SOURCE_REVISION)
  })

  it('ctx.state.user 认证主体路径：签署人取 username，people 在岗校验通过', async () => {
    delete process.env.AISTUDIO_LOCAL_OPERATOR
    stateUser = { id: 'person-1', username: 'person-1', role: 'user' }
    const res = await postAssessment(validBody())
    expect(res.status).toBe(201)
    expect((res.body.assessment as { signedBy: string }).signedBy).toBe('person-1')
  })

  it('空账：GET 目录 latest 为 null', async () => {
    const catalog = await request('/api/harness/fde-maturity')
    expect(catalog.status).toBe(200)
    expect(catalog.body.latest).toBeNull()
  })

  it('limit 边界：100 生效，101 回缺省 20，均新在前', async () => {
    for (let i = 1; i <= 101; i += 1) {
      expect(appendFdeAssessment(storedAssessment(`fde-limit-${i}`, i)).ok).toBe(true)
    }
    const hundred = await request('/api/harness/fde-maturity/assessments?limit=100')
    const hundredIds = (hundred.body.assessments as Array<{ assessmentId: string }>).map((row) => row.assessmentId)
    expect(hundredIds).toHaveLength(100)
    expect(hundredIds[0]).toBe('fde-limit-101')
    expect(hundredIds[99]).toBe('fde-limit-2')

    const over = await request('/api/harness/fde-maturity/assessments?limit=101')
    const overIds = (over.body.assessments as Array<{ assessmentId: string }>).map((row) => row.assessmentId)
    expect(overIds).toHaveLength(20)
    expect(overIds[0]).toBe('fde-limit-101')
  })
})

describe('FDE 自评路由：重放前鉴权与账本故障', () => {
  it('既有 id 也不绕过鉴权与在岗校验：401 先于重放，非在岗 400 先于重放', async () => {
    expect((await postAssessment(validBody({ assessmentId: 'fde-order-1' }))).status).toBe(201)

    delete process.env.AISTUDIO_LOCAL_OPERATOR
    const anonymous = await postAssessment(validBody({ assessmentId: 'fde-order-1' }))
    expect(anonymous.status).toBe(401)
    expect(anonymous.body.code).toBe('authenticated_actor_required')

    process.env.AISTUDIO_LOCAL_OPERATOR = 'ghost'
    const inactive = await postAssessment(validBody({ assessmentId: 'fde-order-1' }))
    expect(inactive.status).toBe(400)
    expect(inactive.body.code).toBe('signer_not_active')
  })

  it('ctx.state.user 取 username 而非 id：id 不在人员名册，仍按 username 通过', async () => {
    delete process.env.AISTUDIO_LOCAL_OPERATOR
    stateUser = { id: 'not-in-people', username: 'person-1', role: 'user' }
    const res = await postAssessment(validBody())
    expect(res.status).toBe(201)
    expect((res.body.assessment as { signedBy: string }).signedBy).toBe('person-1')
  })

  it('自评账读失败：GET 500 固定文案、POST 500 write_failed，且不冒充门关', async () => {
    mkdirSync(join(process.env.AGENT_IDENTITY_STORE as string, 'judgments.jsonl'), { recursive: true })

    const catalog = await request('/api/harness/fde-maturity')
    expect(catalog.status).toBe(500)
    expect(catalog.body.code).toBeUndefined()
    expect(catalog.body.error).toBe('自评账读取失败')

    const post = await postAssessment(validBody())
    expect(post.status).toBe(500)
    expect(post.body.code).toBe('write_failed')
    expect(post.body.error).toBe('自评写入失败')
  })
})
