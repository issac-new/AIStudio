// custom/server/outcome/__tests__/fde-batch2-freeze-settlement.test.ts
// FDE 批二（规格 2026-12-08-anthropic-fde-13steps-absorption.md 变更 3）：
// D3 验收线锁定——observing 起 acceptance 与 measures 的 target/operator 冻结，
// 修订须 verificationOwnerId 联签，冻结前维持 owner 单签；
// D4 结算双签＋运营就绪两项（团队 active 且非空、rollbackTrigger 已登记）。
// 联签形态自 2026-12-09 批一变更 6 起是两段式：责任人提交只落提案（202），验证责任人
// 调 POST /:id/co-sign 才生效；请求体里的 coSign 字符串不参与判定。
// 挂载范式跟随 outcome-controller.test.ts（Koa + createServer + fetch + node:sqlite 看板夹具）。
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createServer } from 'http'
import Koa from 'koa'
import type { AddressInfo } from 'net'
import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { createRequire } from 'node:module'
import type { PlatformPrincipal } from '../../../platform/contracts/identity'

// I2 激活即绑定要求根卡在板：kanban-bind.test.ts 同款最小表结构
const nodeRequire: NodeRequire = (() => {
  try { return createRequire('/index.js') } catch { return null as unknown as NodeRequire }
})()
type BoardDb = {
  exec: (sql: string) => void
  prepare: (sql: string) => { get: (...p: unknown[]) => any; run: (...p: unknown[]) => unknown }
  close: () => void
}
const { DatabaseSync } = nodeRequire('node:sqlite') as { DatabaseSync: new (p: string) => BoardDb }

async function fetchJson(base: string, path: string, init?: RequestInit) {
  const res = await fetch(`${base}${path}`, init)
  return { status: res.status, body: (await res.json()) as Record<string, unknown> }
}
const post = (base: string, path: string, body: unknown) =>
  fetchJson(base, path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
const put = (base: string, path: string, body: unknown) =>
  fetchJson(base, path, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

/** 合同入参工厂：过 validateContractInput 的最小正身（owner/verifier 分离，低风险允许同人提示）。 */
const contractBody = (overrides: Record<string, unknown> = {}) => ({
  rootTaskId: 'task-root-1',
  title: '接口成功率结果合同',
  valueStatement: '以分钟粒度成功率衡量网关交付的业务结果',
  ownerPersonId: 'owner-1',
  verificationOwnerId: 'verifier-1',
  measures: [
    {
      measureId: 'm1',
      name: '成功率',
      definition: '分钟粒度 5xx 以外的请求占比',
      unit: '%',
      operator: 'gte',
      baseline: 90,
      target: 95,
      sourceRef: 'metrics://gateway/success_rate',
    },
  ],
  acceptance: { statements: ['成功率达标且无 P0 事故'], requiredEvidenceKinds: ['metric'] },
  scope: { included: ['网关'], excluded: [] },
  riskTier: 'low',
  defaultReversibility: 'reversible',
  contextPolicy: { allowedScopes: ['project'], excludedSourceKinds: ['secret'] },
  learningOptIn: false,
  ...overrides,
})

describe('FDE 批二：验收线冻结（D3）与结算双签/运营就绪（D4）', () => {
  let base: string
  let server: ReturnType<typeof createServer>
  let tmpOutcome: string
  let tmpPeople: string
  let ctlKhome: string
  let ctlBoard: BoardDb
  let currentUser: PlatformPrincipal | undefined
  let allTasksTerminal = false
  const admissionOf = vi.fn()
  let storeMod: typeof import('../outcome-store')

  const asUser = (username: string) => {
    currentUser = { id: 1, username, role: 'super_admin', status: 'active' }
  }

  /** 建合同并推进到指定状态（owner 视角，全链走 REST 端点）。 */
  const seedContract = async (
    to: 'draft' | 'active' | 'observing',
    overrides: Record<string, unknown> = {},
  ) => {
    asUser('owner-1')
    const rootTaskId = typeof overrides.rootTaskId === 'string' ? overrides.rootTaskId : 'task-root-1'
    ctlBoard
      .prepare('INSERT OR IGNORE INTO tasks (id, title, status, outcome_id) VALUES (?, ?, ?, ?)')
      .run(rootTaskId, `根任务-${rootTaskId}`, 'todo', null)
    const created = await post(base, '/api/hermes/outcomes', contractBody(overrides))
    expect(created.status).toBe(201)
    const id = (created.body.contract as { outcomeId: string }).outcomeId
    if (to === 'draft') return id
    expect((await post(base, `/api/hermes/outcomes/${id}/transitions`, { to: 'active' })).status).toBe(201)
    if (to === 'active') return id
    allTasksTerminal = true
    expect((await post(base, `/api/hermes/outcomes/${id}/transitions`, { to: 'observing' })).status).toBe(201)
    return id
  }

  /** measures patch 工厂：改指定字段后整体提交（PUT 是全数组替换）。 */
  const measuresPatch = (patch: Record<string, unknown>) => [
    { measureId: 'm1', name: '成功率', definition: '分钟粒度 5xx 以外的请求占比', unit: '%', operator: 'gte', baseline: 90, target: 95, sourceRef: 'metrics://gateway/success_rate', ...patch },
  ]

  /** D4 运营就绪夹具：owner 确认最小合法团队（owner/verifier 双 person 成员）。 */
  const confirmTeamAsOwner = (id: string) => {
    asUser('owner-1')
    return put(base, `/api/hermes/outcomes/${id}/team`, {
      expectedVersion: 0,
      members: [
        { subjectKind: 'person', subjectId: 'owner-1', role: 'accountable', responsibility: '对结果指标负责' },
        { subjectKind: 'person', subjectId: 'verifier-1', role: 'reviewer', responsibility: '独立复核' },
      ],
      status: 'active',
      changeReason: '初始成队',
    })
  }

  /** 结算请求工厂：就绪条件齐备（团队＋rollbackTrigger）；专项用例自行拆项。 */
  const settleBody = (overrides: Record<string, unknown> = {}) => ({
    settlementId: 'set-b2',
    contractVersion: 1,
    verdict: 'achieved',
    rationale: '成功率 96% 高于目标 95%，验收陈述全部满足，准予结算。',
    measurementIds: [],
    ...overrides,
  })

  /** 验证责任人以本人身份联签最新提案。 */
  const coSignAsVerifier = (id: string, proposalId: string) => {
    asUser('verifier-1')
    return post(base, `/api/hermes/outcomes/${id}/co-sign`, { proposalId })
  }
  const proposalIdOf = (res: { body: Record<string, unknown> }) =>
    (res.body.pendingCoSign as { proposalId: string }).proposalId

  beforeEach(async () => {
    tmpOutcome = mkdtempSync(join(tmpdir(), 'outcome-b2-store-'))
    tmpPeople = mkdtempSync(join(tmpdir(), 'outcome-b2-people-'))
    ctlKhome = mkdtempSync(join(tmpdir(), 'outcome-b2-kanban-'))
    ctlBoard = new DatabaseSync(join(ctlKhome, 'kanban.db'))
    ctlBoard.exec(`CREATE TABLE tasks (
      id TEXT PRIMARY KEY, title TEXT, status TEXT,
      outcome_id TEXT, version INTEGER NOT NULL DEFAULT 0)`)
    ctlBoard.exec(`CREATE TABLE task_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT, kind TEXT, payload TEXT, created_at INTEGER)`)
    ctlBoard.exec(`CREATE TABLE task_links (parent_id TEXT, child_id TEXT)`)
    process.env.HERMES_HOME = ctlKhome
    allTasksTerminal = false
    asUser('owner-1')
    process.env.OUTCOME_WORKBENCH = '1'

    const { _useOutcomeStoreForTests } = await import('../outcome-store')
    _useOutcomeStoreForTests(tmpOutcome)
    const people = await import('../../agentidentity/people')
    people._usePeopleStoreForTests(tmpPeople)
    for (const id of ['owner-1', 'verifier-1', 'other-1']) {
      people.upsertPerson({ id, name: `人-${id}` }, 'seed')
      people.activatePerson(id, 'seed')
    }

    const controller = await import('../outcome-controller')
    admissionOf.mockReset()
    const routes = controller.createOutcomeRoutes({
      tasksTerminalOf: () => allTasksTerminal,
      taskSummaryOf: () => null,
      verifyRootTask: () => ({ ok: true }),
      admissionOf,
    })
    storeMod = await import('../outcome-store')

    const app = new Koa()
    app.use(async (ctx, next) => {
      if (currentUser) (ctx.state as { user?: PlatformPrincipal }).user = currentUser
      await next()
    })
    app.use(async (ctx, next) => {
      if (ctx.method === 'POST' || ctx.method === 'PUT') {
        const chunks: Buffer[] = []
        for await (const c of ctx.req) chunks.push(c as Buffer)
        try {
          ctx.request.body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
        } catch {
          ctx.request.body = {}
        }
      }
      await next()
    })
    app.use(routes.routes())
    server = createServer(app.callback())
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })

  afterEach(async () => {
    await new Promise<void>((r) => server.close(() => r()))
    try { ctlBoard.close() } catch { /* noop */ }
    delete process.env.HERMES_HOME
    rmSync(ctlKhome, { recursive: true, force: true })
    rmSync(tmpOutcome, { recursive: true, force: true })
    rmSync(tmpPeople, { recursive: true, force: true })
    delete process.env.OUTCOME_WORKBENCH
    const { _useOutcomeStoreForTests } = await import('../outcome-store')
    _useOutcomeStoreForTests(null)
    const people = await import('../../agentidentity/people')
    people._usePeopleStoreForTests(null)
    currentUser = undefined
  })

  describe('D3 验收线锁定：observing 起冻结、联签生效', () => {
    it('observing 改 measures[].target：责任人提交只得到 202 待联签（合同未变）；验证责任人联签后 200 且 version+1', async () => {
      const id = await seedContract('observing')
      const proposed = await put(base, `/api/hermes/outcomes/${id}`, {
        expectedVersion: 1,
        measures: measuresPatch({ target: 99 }),
      })
      expect(proposed.status).toBe(202)
      expect(proposed.body.pendingCoSign).toMatchObject({ kind: 'frozen_revision', proposedBy: 'owner-1' })
      expect((storeMod.getContract(id) as { version: number }).version).toBe(1)

      const signed = await coSignAsVerifier(id, proposalIdOf(proposed))
      expect(signed.status).toBe(200)
      const contract = signed.body.contract as { version: number; measures: Array<{ target: number }> }
      expect(contract.version).toBe(2)
      expect(contract.measures[0]!.target).toBe(99)
    })

    it('observing 改 measures[].operator / acceptance 两字段同样待联签（点名触碰字段）；非验证责任人联签 403', async () => {
      const id = await seedContract('observing')
      const touchedOf = async (patch: Record<string, unknown>) => {
        const res = await put(base, `/api/hermes/outcomes/${id}`, { expectedVersion: 1, ...patch })
        expect(res.status).toBe(202)
        return [(res.body.pendingCoSign as { touched: string[] }).touched, proposalIdOf(res)] as const
      }
      const [operatorTouched] = await touchedOf({ measures: measuresPatch({ operator: 'lte' }) })
      expect(operatorTouched.join()).toContain('measures[m1].operator')

      const [statementsTouched] = await touchedOf({
        acceptance: { statements: ['成功率达标且无 P0 事故', '新增验收陈述'], requiredEvidenceKinds: ['metric'] },
      })
      expect(statementsTouched.join()).toContain('acceptance.statements')

      const [evidenceTouched, proposalId] = await touchedOf({
        acceptance: { statements: ['成功率达标且无 P0 事故'], requiredEvidenceKinds: ['metric', 'ticket'] },
      })
      expect(evidenceTouched.join()).toContain('acceptance.requiredEvidenceKinds')

      // 联签只认登录身份：在册的第三人拿着提案号也联不了，冻结字段原样
      asUser('other-1')
      const wrongSigner = await post(base, `/api/hermes/outcomes/${id}/co-sign`, { proposalId })
      expect(wrongSigner.status).toBe(403)
      expect(wrongSigner.body.code).toBe('forbidden')
      expect((storeMod.getContract(id) as { measures: Array<{ target: number; operator: string }> }).measures[0]).toMatchObject({ target: 95, operator: 'gte' })
    })

    it('observing 改 baseline / name / definition / unit 不视为验收线变更：owner 单签 200', async () => {
      const id = await seedContract('observing')
      const baseline = await put(base, `/api/hermes/outcomes/${id}`, {
        expectedVersion: 1,
        measures: measuresPatch({ baseline: 88 }),
      })
      expect(baseline.status).toBe(200)
      const renamed = await put(base, `/api/hermes/outcomes/${id}`, {
        expectedVersion: 2,
        measures: measuresPatch({ baseline: 88, name: '可用率', definition: '含超时的成功占比', unit: 'ratio' }),
      })
      expect(renamed.status).toBe(200)
      const measure = (renamed.body.contract as { measures: Array<Record<string, unknown>> }).measures[0]!
      expect(measure.target).toBe(95) // 冻结字段原样未动
      expect(measure.baseline).toBe(88)
      expect(measure.name).toBe('可用率')
    })

    it('冻结前（draft/active）修订 target 维持 owner 单签：无 coSign 也 200（旧行为回归）', async () => {
      const draftId = await seedContract('draft')
      const draftRes = await put(base, `/api/hermes/outcomes/${draftId}`, {
        expectedVersion: 1,
        measures: measuresPatch({ target: 97 }),
      })
      expect(draftRes.status).toBe(200)
      const activeId = await seedContract('active', { rootTaskId: 'task-root-active' })
      const activeRes = await put(base, `/api/hermes/outcomes/${activeId}`, {
        expectedVersion: 1,
        measures: measuresPatch({ target: 97 }),
        acceptance: { statements: ['改过的验收陈述'], requiredEvidenceKinds: ['metric'] },
      })
      expect(activeRes.status).toBe(200)
      expect(((activeRes.body.contract as { measures: Array<{ target: number }> }).measures)[0]!.target).toBe(97)
    })

    it('observing 新增 measureId 不在冻结清单（D3 口径只冻结既有度量达标线）：单签 200', async () => {
      const id = await seedContract('observing')
      const res = await put(base, `/api/hermes/outcomes/${id}`, {
        expectedVersion: 1,
        measures: [
          ...measuresPatch({}),
          { measureId: 'm2', name: '延迟', definition: 'P99 延迟毫秒数', unit: 'ms', operator: 'lte', baseline: null, target: 300, sourceRef: 'metrics://gateway/p99' },
        ],
      })
      expect(res.status).toBe(200)
    })
  })

  describe('D4 结算双签与运营就绪门', () => {
    /** 就绪条件齐备的 observing 合同：登记 rollbackTrigger 且确认团队。 */
    const seedReadyObserving = async (overrides: Record<string, unknown> = {}) => {
      const id = await seedContract('observing', {
        rollbackTrigger: '成功率连续 30 分钟低于 90% 即回滚上线',
        ...overrides,
      })
      expect((await confirmTeamAsOwner(id)).status).toBe(200)
      return id
    }

    it('请求体里的联签字符串不算数：责任人自填 coSign 只得 202 待联签；非验证责任人联签 403', async () => {
      const id = await seedReadyObserving()
      const selfSigned = await post(base, `/api/hermes/outcomes/${id}/settlement`, settleBody({ coSign: 'verifier-1' }))
      expect(selfSigned.status).toBe(202)
      expect(storeMod.getContract(id)?.status).toBe('observing')
      const bare = await post(base, `/api/hermes/outcomes/${id}/settlement`, settleBody({ settlementId: 'set-b2-bare' }))
      expect(bare.status).toBe(202) // 带不带 coSign 结果相同：都只是提案
      asUser('other-1')
      const wrong = await post(base, `/api/hermes/outcomes/${id}/co-sign`, { proposalId: proposalIdOf(bare) })
      expect(wrong.status).toBe(403)
      expect(wrong.body.code).toBe('forbidden')
    })

    it('运营就绪（a）：团队未确认 → 422 not_operationally_ready＋team_not_active', async () => {
      const id = await seedContract('observing', { rollbackTrigger: '成功率连续 30 分钟低于 90% 即回滚上线' })
      const res = await post(base, `/api/hermes/outcomes/${id}/settlement`, settleBody())
      expect(res.status).toBe(422)
      expect(res.body.code).toBe('not_operationally_ready')
      expect(res.body.problems).toEqual(['team_not_active'])
    })

    it('运营就绪（a）：团队 active 但成员为空 → 422 team_members_empty', async () => {
      const id = await seedContract('observing', { rollbackTrigger: '成功率连续 30 分钟低于 90% 即回滚上线' })
      // confirmTeam 拒空成员（validateTeam），空团队现场直写 team.json 造（读侧权威仍是 team 正身）
      expect((await confirmTeamAsOwner(id)).status).toBe(200)
      writeFileSync(
        join(storeMod.outcomeStoreRoot(), id, 'team.json'),
        JSON.stringify({ outcomeId: id, version: 1, members: [], status: 'active', changeReason: '初始成队', updatedBy: 'owner-1', updatedAt: Date.now() }),
      )
      const res = await post(base, `/api/hermes/outcomes/${id}/settlement`, settleBody())
      expect(res.status).toBe(422)
      expect(res.body.code).toBe('not_operationally_ready')
      expect(res.body.problems).toEqual(['team_members_empty'])
    })

    it('运营就绪（b）：rollbackTrigger 未登记 → 422 rollback_trigger_missing；补登后通过', async () => {
      const id = await seedContract('observing') // 未登记 rollbackTrigger
      expect((await confirmTeamAsOwner(id)).status).toBe(200)
      const blocked = await post(base, `/api/hermes/outcomes/${id}/settlement`, settleBody())
      expect(blocked.status).toBe(422)
      expect(blocked.body.code).toBe('not_operationally_ready')
      expect(blocked.body.problems).toEqual(['rollback_trigger_missing'])

      // rollbackTrigger 非冻结字段：observing 期 owner 单签可补登（version+1 照常）
      const patched = await put(base, `/api/hermes/outcomes/${id}`, {
        expectedVersion: 1,
        rollbackTrigger: '成功率连续 30 分钟低于 90% 即回滚上线',
      })
      expect(patched.status).toBe(200)
      const proposed = await post(base, `/api/hermes/outcomes/${id}/settlement`, settleBody({ contractVersion: 2 }))
      expect(proposed.status).toBe(202)
      expect((await coSignAsVerifier(id, proposalIdOf(proposed))).status).toBe(201)
      expect((storeMod.getContract(id)?.status)).toBe('settled')
    })

    it('就绪两项齐：责任人提案 202，验证责任人联签 201，结算正身留联签痕 coSignedBy', async () => {
      const id = await seedReadyObserving()
      const proposed = await post(base, `/api/hermes/outcomes/${id}/settlement`, settleBody())
      expect(proposed.status).toBe(202)
      const signed = await coSignAsVerifier(id, proposalIdOf(proposed))
      expect(signed.status).toBe(201)
      const settlement = signed.body.settlement as Record<string, unknown>
      expect(settlement.signedBy).toBe('owner-1')
      expect(settlement.coSignedBy).toBe('verifier-1')
    })

    it('rollbackTrigger 形状校验：创建带空串/非文本 → 422；存量合同无该字段不受影响的口径由就绪门兜底', async () => {
      const empty = await post(base, '/api/hermes/outcomes', contractBody({ rollbackTrigger: '  ' }))
      expect(empty.status).toBe(422)
      expect((empty.body.problems as string[]).join()).toContain('rollbackTrigger')
      const num = await post(base, '/api/hermes/outcomes', contractBody({ rollbackTrigger: 42 }))
      expect(num.status).toBe(422)
      expect((num.body.problems as string[]).join()).toContain('rollbackTrigger')
    })
  })
})
