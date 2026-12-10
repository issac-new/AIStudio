// custom/server/outcome/__tests__/co-sign-two-phase.test.ts
// 两段式联签与根任务归属（规格 2026-12-09-critical-retro-batch1-stop-loss 变更 6）。
// 此前结算与冻结修订的「联签」只比较请求体里的字符串：责任人一个人填上验证责任人的名字
// 就能直接结算；创建合同也只证明根任务存在，不看发起人与任务有没有关系。
// 现在：责任人提交只落提案（202），验证责任人用自己的登录身份调 POST /:id/co-sign 才生效；
// 非超管发起人必须是根任务的创建人或负责人，且只能给自己建合同。
// 挂载范式跟随 outcome-controller.test.ts（Koa + createServer + fetch + node:sqlite 看板夹具）。
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createServer } from 'http'
import Koa from 'koa'
import type { AddressInfo } from 'net'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { createRequire } from 'node:module'
import type { PlatformPrincipal } from '../../../platform/contracts/identity'

type BoardDb = {
  exec: (sql: string) => void
  prepare: (sql: string) => { get: (...p: unknown[]) => any; run: (...p: unknown[]) => unknown }
  close: () => void
}
const nodeRequire: NodeRequire = (() => {
  try { return createRequire('/index.js') } catch { return null as unknown as NodeRequire }
})()
const { DatabaseSync } = nodeRequire('node:sqlite') as { DatabaseSync: new (p: string) => BoardDb }

async function fetchJson(base: string, path: string, init?: RequestInit) {
  const res = await fetch(`${base}${path}`, init)
  return { status: res.status, body: (await res.json()) as Record<string, unknown> }
}
const post = (base: string, path: string, body: unknown) =>
  fetchJson(base, path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
const put = (base: string, path: string, body: unknown) =>
  fetchJson(base, path, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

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

const RATIONALE = '成功率 96% 高于目标 95%，验收陈述全部满足，准予结算。'
const measuresPatch = (patch: Record<string, unknown>) => [
  { measureId: 'm1', name: '成功率', definition: '分钟粒度 5xx 以外的请求占比', unit: '%', operator: 'gte', baseline: 90, target: 95, sourceRef: 'metrics://gateway/success_rate', ...patch },
]

type Pending = { proposalId: string; kind: string; proposedBy: string; proposedAt: number; touched?: string[]; input?: Record<string, unknown> }

describe('两段式联签与根任务归属', () => {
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

  const asUser = (username: string, role: 'super_admin' | 'admin' = 'super_admin', profiles?: string[]) => {
    currentUser = { id: 1, username, role, status: 'active', ...(profiles ? { profiles } : {}) }
  }

  /** 建合同并推进到指定状态（owner 视角，全链走 REST 端点）。 */
  const seedContract = async (to: 'draft' | 'observing', overrides: Record<string, unknown> = {}) => {
    asUser('owner-1')
    ctlBoard
      .prepare('INSERT OR IGNORE INTO tasks (id, title, status, outcome_id) VALUES (?, ?, ?, ?)')
      .run('task-root-1', '根任务', 'todo', null)
    const created = await post(base, '/api/hermes/outcomes', contractBody(overrides))
    expect(created.status).toBe(201)
    const id = (created.body.contract as { outcomeId: string }).outcomeId
    if (to === 'draft') return id
    expect((await post(base, `/api/hermes/outcomes/${id}/transitions`, { to: 'active' })).status).toBe(201)
    allTasksTerminal = true
    expect((await post(base, `/api/hermes/outcomes/${id}/transitions`, { to: 'observing' })).status).toBe(201)
    return id
  }

  /** 就绪条件齐备的 observing 合同：登记 rollbackTrigger 并确认团队。 */
  const seedReadyObserving = async () => {
    const id = await seedContract('observing', { rollbackTrigger: '成功率连续 30 分钟低于 90% 即回滚上线' })
    expect((await put(base, `/api/hermes/outcomes/${id}/team`, {
      expectedVersion: 0,
      members: [
        { subjectKind: 'person', subjectId: 'owner-1', role: 'accountable', responsibility: '对结果指标负责' },
        { subjectKind: 'person', subjectId: 'verifier-1', role: 'reviewer', responsibility: '独立复核' },
      ],
      status: 'active',
      changeReason: '初始成队',
    })).status).toBe(200)
    return id
  }

  /** 责任人提交结算提案，返回待联签视图。 */
  const proposeSettlement = async (id: string, overrides: Record<string, unknown> = {}): Promise<Pending> => {
    asUser('owner-1')
    const res = await post(base, `/api/hermes/outcomes/${id}/settlement`, {
      settlementId: 'set-tp', contractVersion: 1, verdict: 'achieved', rationale: RATIONALE, measurementIds: [], ...overrides,
    })
    expect(res.status).toBe(202)
    return res.body.pendingCoSign as Pending
  }

  const coSign = (id: string, proposalId: string) =>
    post(base, `/api/hermes/outcomes/${id}/co-sign`, { proposalId })
  const pendingOf = (id: string) => fetchJson(base, `/api/hermes/outcomes/${id}/co-sign`)

  beforeEach(async () => {
    tmpOutcome = mkdtempSync(join(tmpdir(), 'outcome-cosign-store-'))
    tmpPeople = mkdtempSync(join(tmpdir(), 'outcome-cosign-people-'))
    ctlKhome = mkdtempSync(join(tmpdir(), 'outcome-cosign-kanban-'))
    ctlBoard = new DatabaseSync(join(ctlKhome, 'kanban.db'))
    // 真实板库带创建人与负责人两列：根任务归属正身按这两列判
    ctlBoard.exec(`CREATE TABLE tasks (
      id TEXT PRIMARY KEY, title TEXT, status TEXT, outcome_id TEXT,
      assignee TEXT, created_by TEXT, version INTEGER NOT NULL DEFAULT 0)`)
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
    for (const id of ['owner-1', 'verifier-1', 'other-1', 'member-1']) {
      people.upsertPerson({ id, name: `人-${id}` }, 'seed')
      people.activatePerson(id, 'seed')
    }

    // 归属证明走真实现（kanban-resolution）：板库里有没有创建人/负责人关系由夹具决定
    const controller = await import('../outcome-controller')
    const resolution = await import('../kanban-resolution')
    admissionOf.mockReset()
    const routes = controller.createOutcomeRoutes({
      tasksTerminalOf: () => allTasksTerminal,
      taskSummaryOf: () => null,
      verifyRootTask: resolution.verifyRootTaskFor,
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
    server.closeAllConnections?.()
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

  describe('根任务归属：非超管只能为自己的根任务、给自己建合同', () => {
    /** 板上放一张根任务，创建人与负责人按参数给。 */
    const setTaskOwners = (createdBy: string | null, assignee: string | null) => {
      ctlBoard
        .prepare('INSERT OR REPLACE INTO tasks (id, title, status, outcome_id, assignee, created_by) VALUES (?, ?, ?, ?, ?, ?)')
        .run('task-root-1', '根任务', 'todo', null, assignee, createdBy)
    }

    it('根任务与发起人无关系 → 422 ownership_unavailable，写明创建人或负责人', async () => {
      setTaskOwners('someone-else', 'other-profile')
      asUser('member-1', 'admin', ['member-profile'])
      const res = await post(base, '/api/hermes/outcomes', contractBody({ ownerPersonId: 'member-1' }))
      expect(res.status).toBe(422)
      expect(res.body.code).toBe('ownership_unavailable')
      expect((res.body.problems as string[]).join()).toContain('创建人或负责人')
    })

    it('发起人是根任务创建人 → 201', async () => {
      setTaskOwners('member-1', null)
      asUser('member-1', 'admin', ['member-profile'])
      const res = await post(base, '/api/hermes/outcomes', contractBody({ ownerPersonId: 'member-1' }))
      expect(res.status).toBe(201)
    })

    it('发起人的档位名是根任务负责人 → 201（负责人列存的是档位名）', async () => {
      setTaskOwners('someone-else', 'Member-Profile')
      asUser('member-1', 'admin', ['member-profile'])
      const res = await post(base, '/api/hermes/outcomes', contractBody({ ownerPersonId: 'member-1' }))
      expect(res.status).toBe(201)
    })

    it('发起人与任务有关系，但把 ownerPersonId 填成别人 → 422，写明须为发起人本人', async () => {
      setTaskOwners('member-1', null)
      asUser('member-1', 'admin', ['member-profile'])
      const res = await post(base, '/api/hermes/outcomes', contractBody({ ownerPersonId: 'other-1' }))
      expect(res.status).toBe(422)
      expect(res.body.code).toBe('ownership_unavailable')
      expect((res.body.problems as string[]).join()).toContain('发起人本人')
    })

    it('未登录不得建合同；超管不受这两条限制（替他人建、为无关任务建均 201）', async () => {
      setTaskOwners('someone-else', null)
      currentUser = undefined
      const anon = await post(base, '/api/hermes/outcomes', contractBody({ ownerPersonId: 'owner-1' }))
      expect(anon.status).toBe(422)
      ctlBoard
        .prepare('INSERT OR IGNORE INTO tasks (id, title, status, outcome_id, created_by) VALUES (?, ?, ?, ?, ?)')
        .run('task-root-2', '第二张根任务', 'todo', null, 'someone-else')
      asUser('root-admin')
      for (const body of [
        contractBody({ ownerPersonId: 'owner-1' }),
        contractBody({ ownerPersonId: 'other-1', rootTaskId: 'task-root-2', outcomeId: 'oc-for-other' }),
      ]) {
        const res = await post(base, '/api/hermes/outcomes', body)
        expect(res.status).toBe(201)
      }
    })
  })

  describe('结算两段式', () => {
    it('责任人自填 coSign 只得到 202 待联签：合同仍在观察期，账上只有提案、没有结算', async () => {
      const id = await seedReadyObserving()
      const pending = await proposeSettlement(id, { coSign: 'verifier-1' })
      expect(pending).toMatchObject({ kind: 'settlement', proposedBy: 'owner-1' })
      expect(pending.proposalId).toMatch(/^csp-/)
      expect(pending.input).toMatchObject({ verdict: 'achieved', rationale: RATIONALE, settlementId: 'set-tp' })
      expect(storeMod.getContract(id)?.status).toBe('observing')
      expect(storeMod.listEvents(id, 'settlement_signed')).toHaveLength(0)
      expect(storeMod.listEvents(id, 'cosign_proposed')).toHaveLength(1)
    })

    it('验证责任人联签 → 201：状态到 settled，signedBy 是责任人、coSignedBy 是联签人', async () => {
      const id = await seedReadyObserving()
      const pending = await proposeSettlement(id, { coSign: 'verifier-1' })
      asUser('verifier-1')
      const signed = await coSign(id, pending.proposalId)
      expect(signed.status).toBe(201)
      const settlement = signed.body.settlement as Record<string, unknown>
      expect(settlement).toMatchObject({
        settlementId: 'set-tp', verdict: 'achieved', signedBy: 'owner-1', coSignedBy: 'verifier-1', contractVersion: 1,
      })
      expect(typeof settlement.coSignedAt).toBe('number')
      expect(storeMod.getContract(id)?.status).toBe('settled')
      const recorded = storeMod.listEvents(id, 'cosign_recorded')
      expect(recorded).toHaveLength(1)
      expect(recorded[0]!.actor).toBe('verifier-1')
      expect(recorded[0]!.payload).toMatchObject({ proposalId: pending.proposalId, coSignedBy: 'verifier-1' })
      expect(storeMod.listEvents(id, 'settlement_signed')).toHaveLength(1)
      expect((await pendingOf(id)).body.pendingCoSign).toBeNull()
    })

    it('非验证责任人联签 → 403；未登录 → 403；合同不动', async () => {
      const id = await seedReadyObserving()
      const pending = await proposeSettlement(id)
      asUser('other-1')
      const other = await coSign(id, pending.proposalId)
      expect(other.status).toBe(403)
      expect(other.body.code).toBe('forbidden')
      currentUser = undefined
      const anon = await coSign(id, pending.proposalId)
      expect(anon.status).toBe(403)
      expect(storeMod.getContract(id)?.status).toBe('observing')
      expect(storeMod.listEvents(id, 'settlement_signed')).toHaveLength(0)
    })

    it('没有待联签提案时联签 → 404 proposal_not_found', async () => {
      const id = await seedReadyObserving()
      asUser('verifier-1')
      const res = await coSign(id, 'csp-nothing')
      expect(res.status).toBe(404)
      expect(res.body.code).toBe('proposal_not_found')
    })

    it('联签重跑校验：提案后团队被关闭 → 422 not_operationally_ready，仍不结算', async () => {
      const id = await seedReadyObserving()
      const pending = await proposeSettlement(id)
      asUser('owner-1')
      const closed = await put(base, `/api/hermes/outcomes/${id}/team`, {
        expectedVersion: 1,
        members: [
          { subjectKind: 'person', subjectId: 'owner-1', role: 'accountable', responsibility: '对结果指标负责' },
          { subjectKind: 'person', subjectId: 'verifier-1', role: 'reviewer', responsibility: '独立复核' },
        ],
        status: 'closed',
        changeReason: '团队解散，结算提案联签前关闭',
      })
      expect(closed.status).toBe(200)
      asUser('verifier-1')
      const res = await coSign(id, pending.proposalId)
      expect(res.status).toBe(422)
      expect(res.body.code).toBe('not_operationally_ready')
      expect(storeMod.getContract(id)?.status).toBe('observing')
    })

    it('提案后合同被修订（版本前进）→ 联签 409 proposal_stale，修订内容不被提案覆盖', async () => {
      const id = await seedReadyObserving()
      const pending = await proposeSettlement(id)
      asUser('owner-1')
      // rollbackTrigger 不是冻结字段：责任人单签修订，合同版本 1 → 2
      const revised = await put(base, `/api/hermes/outcomes/${id}`, {
        expectedVersion: 1,
        rollbackTrigger: '成功率连续 60 分钟低于 85% 即回滚上线',
      })
      expect(revised.status).toBe(200)
      asUser('verifier-1')
      const res = await coSign(id, pending.proposalId)
      expect(res.status).toBe(409)
      expect(res.body.code).toBe('proposal_stale')
      expect(storeMod.getContract(id)?.status).toBe('observing')
      expect((await pendingOf(id)).body.pendingCoSign).toBeNull()
    })

    it('新提案取代旧提案：旧提案号联签 409；新提案号联签以新裁决为准', async () => {
      const id = await seedReadyObserving()
      const first = await proposeSettlement(id, { settlementId: 'set-old' })
      const second = await proposeSettlement(id, { settlementId: 'set-new', verdict: 'missed', rationale: '成功率回落到 91% 未达目标 95%，按未达成结算。' })
      expect(second.proposalId).not.toBe(first.proposalId)
      asUser('verifier-1')
      const stale = await coSign(id, first.proposalId)
      expect(stale.status).toBe(409)
      expect(stale.body.code).toBe('proposal_stale')
      const signed = await coSign(id, second.proposalId)
      expect(signed.status).toBe(201)
      expect((signed.body.settlement as { settlementId: string; verdict: string })).toMatchObject({ settlementId: 'set-new', verdict: 'missed' })
    })

    it('联签重试幂等：同一提案号重复联签 → 200 replayed，账上仍只有一笔结算', async () => {
      const id = await seedReadyObserving()
      const pending = await proposeSettlement(id)
      asUser('verifier-1')
      expect((await coSign(id, pending.proposalId)).status).toBe(201)
      const again = await coSign(id, pending.proposalId)
      expect(again.status).toBe(200)
      expect(again.body.replayed).toBe(true)
      expect(storeMod.listEvents(id, 'settlement_signed')).toHaveLength(1)
      expect(storeMod.listEvents(id, 'cosign_recorded')).toHaveLength(1)
    })

    it('待联签读面：责任人与验证责任人看到提案内容，其他登录人只看到提案号与种类', async () => {
      const id = await seedReadyObserving()
      const pending = await proposeSettlement(id)
      asUser('owner-1')
      expect((await pendingOf(id)).body.pendingCoSign).toMatchObject({ proposalId: pending.proposalId, kind: 'settlement', input: { verdict: 'achieved' } })
      asUser('verifier-1')
      expect((await pendingOf(id)).body.pendingCoSign).toMatchObject({ proposalId: pending.proposalId, input: { verdict: 'achieved' } })
      asUser('other-1')
      const limited = (await pendingOf(id)).body.pendingCoSign as Record<string, unknown>
      expect(limited).toMatchObject({ proposalId: pending.proposalId, kind: 'settlement' })
      expect(limited.input).toBeUndefined()
      asUser('owner-1')
      expect((await fetchJson(base, `/api/hermes/outcomes/${id}`)).body.pendingCoSign).toMatchObject({ proposalId: pending.proposalId })
    })

    it('责任人与验证责任人是同一人（低风险）：仍是两次独立请求，先提案后联签', async () => {
      const id = await seedContract('observing', {
        verificationOwnerId: 'owner-1',
        rollbackTrigger: '成功率连续 30 分钟低于 90% 即回滚上线',
      })
      expect((await put(base, `/api/hermes/outcomes/${id}/team`, {
        expectedVersion: 0,
        members: [
          { subjectKind: 'person', subjectId: 'owner-1', role: 'accountable', responsibility: '对结果指标负责' },
          { subjectKind: 'person', subjectId: 'verifier-1', role: 'reviewer', responsibility: '独立复核' },
        ],
        status: 'active',
        changeReason: '初始成队',
      })).status).toBe(200)
      const pending = await proposeSettlement(id)
      asUser('owner-1')
      expect((await coSign(id, pending.proposalId)).status).toBe(201)
      expect(storeMod.getContract(id)?.status).toBe('settled')
    })
  })

  describe('冻结修订两段式（同形态）', () => {
    it('责任人改冻结字段只得到 202 待联签：合同未变；验证责任人联签后 200、版本加一', async () => {
      const id = await seedContract('observing')
      asUser('owner-1')
      const proposed = await put(base, `/api/hermes/outcomes/${id}`, { expectedVersion: 1, measures: measuresPatch({ target: 99 }), coSign: 'verifier-1' })
      expect(proposed.status).toBe(202)
      const pending = proposed.body.pendingCoSign as Pending
      expect(pending).toMatchObject({ kind: 'frozen_revision', proposedBy: 'owner-1' })
      expect(pending.touched).toContain('measures[m1].target')
      expect((storeMod.getContract(id) as { version: number; measures: Array<{ target: number }> })).toMatchObject({ version: 1, measures: [{ target: 95 }] })
      asUser('other-1')
      expect((await coSign(id, pending.proposalId)).status).toBe(403)
      asUser('verifier-1')
      const signed = await coSign(id, pending.proposalId)
      expect(signed.status).toBe(200)
      expect(signed.body.contract).toMatchObject({ version: 2 })
      expect((signed.body.contract as { measures: Array<{ target: number }> }).measures[0]!.target).toBe(99)
      expect(storeMod.listEvents(id, 'cosign_recorded')).toHaveLength(1)
    })

    it('提案后合同版本前进 → 联签 409 proposal_stale，冻结字段原样', async () => {
      const id = await seedContract('observing')
      asUser('owner-1')
      const proposed = await put(base, `/api/hermes/outcomes/${id}`, { expectedVersion: 1, measures: measuresPatch({ target: 99 }) })
      const pending = proposed.body.pendingCoSign as Pending
      expect((await put(base, `/api/hermes/outcomes/${id}`, { expectedVersion: 1, rollbackTrigger: '成功率连续 60 分钟低于 85% 即回滚上线' })).status).toBe(200)
      asUser('verifier-1')
      const res = await coSign(id, pending.proposalId)
      expect(res.status).toBe(409)
      expect(res.body.code).toBe('proposal_stale')
      expect((storeMod.getContract(id) as { version: number; measures: Array<{ target: number }> })).toMatchObject({ version: 2, measures: [{ target: 95 }] })
    })

    it('冻结前（draft）修订维持责任人单签：200 直接生效，不产生提案', async () => {
      const id = await seedContract('draft')
      asUser('owner-1')
      const res = await put(base, `/api/hermes/outcomes/${id}`, { expectedVersion: 1, measures: measuresPatch({ target: 97 }) })
      expect(res.status).toBe(200)
      expect(storeMod.listEvents(id, 'cosign_proposed')).toHaveLength(0)
      expect((await pendingOf(id)).body.pendingCoSign).toBeNull()
    })
  })
})
