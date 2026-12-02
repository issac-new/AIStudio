// FDE 内部自评路由（2026-12-02 FDE 批三规格；计划 Task 3）。
// 真 Koa + fetch；临时 HERMES_HOME 与四类账本目录，people.json 预置在岗 person-1，
// AISTUDIO_LOCAL_OPERATOR=person-1；测试后恢复全部 env 原值（不触真 home/真仓）。
// 断言口径：门→鉴权→输入→服务端重算的顺序与错误码；客户端自报 availability 一律不采信。
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { appendEvidence } from '../../evidence/evidence-store'
import { FDE_DOMAINS, FDE_ITEMS, FDE_LEVELS, FDE_SOURCE_REVISION } from '../fde-maturity'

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

/** 18 项逐项证据；refsFor 缺省统一指向可用证据。 */
function items(refsFor: (itemKey: string, index: number) => string[] = () => ['evidence:t1:e1']): ItemEvidence[] {
  return FDE_ITEMS.map((item, index) => ({ itemKey: item.key, refs: refsFor(item.key, index) }))
}

async function request(
  path: string,
  init?: { method?: string; body?: unknown },
): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await fetch(`http://127.0.0.1:${port}${path}`, {
    method: init?.method ?? 'GET',
    ...(init?.body === undefined
      ? {}
      : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(init.body) }),
  })
  return { status: res.status, body: (await res.json()) as Record<string, unknown> }
}

function postAssessment(body: unknown): Promise<{ status: number; body: Record<string, unknown> }> {
  return request('/api/harness/fde-maturity/assessments', { method: 'POST', body })
}

function validBody(over: Record<string, unknown> = {}): Record<string, unknown> {
  return { itemEvidence: items(), claimedLevel: null, rationale: LONG_RATIONALE, ...over }
}

beforeEach(async () => {
  savedEnv = {}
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

afterEach(() => {
  server.close()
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
    expect((res.body.problems as string[]).some((p) => p.includes('L5 需要外部组织持续采用证据'))).toBe(true)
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
