// custom/server/outcome/__tests__/outcome-service-link-routes.test.ts
// FDE 批二 Task 3 守门：服务链接创建 / 列表 / 候选端点（spec
// 2026-12-02-fde-service-links-impl.md；用户裁决 2026-12-02）。
//
// 覆盖：owner 创建且 requesterDomain/executorUnitType 服务端解析（请求体伪造被忽略）、
// 非 owner 403、任务不属于本 outcome 422、发起域解析失败 409、执行域/单元失败 422、
// 输入校验 422、候选只读端点（含注册表缺席时 200 + 空集 + sources）、同 linkId 重放
// 200 不重复落事件、列表按 linkId 排序并即时反映 stale/overdue、未登录 401、写事件
// 失败 500、serviceLinkDeps 注入面。
//
// 夹具：mkdtemp 隔离 OUTCOME_STORE/people/身份册/HERMES_HOME（看板 sqlite）+ 注册表
// 副本；解析链走 service-link-resolution 真实现（除注入面专项用例）。
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createServer } from 'http'
import Koa from 'koa'
import type Router from '@koa/router'
import type { AddressInfo } from 'net'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { createRequire } from 'node:module'
import type { PlatformPrincipal } from '../../../platform/contracts/identity'
import { appendEvidence } from '../../evidence/evidence-store'

const nodeRequire = createRequire('/index.js')
type BoardDb = {
  exec: (sql: string) => void
  prepare: (sql: string) => { run: (...p: unknown[]) => unknown }
  close: () => void
}
const { DatabaseSync } = nodeRequire('node:sqlite') as {
  DatabaseSync: new (path: string) => BoardDb
}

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

/** 合同入参工厂：过 validateContractInput 的最小正身。 */
const contractBody = (rootTaskId: string, overrides: Record<string, unknown> = {}) => ({
  rootTaskId,
  title: '跨团队服务链接结果合同',
  valueStatement: '以跨团队服务链接衡量交付责任',
  ownerPersonId: 'owner-1',
  verificationOwnerId: 'verifier-1',
  measures: [
    {
      measureId: 'm1',
      name: '链接验收完成率',
      definition: '已接受服务链接占创建链接的比例',
      unit: '%',
      operator: 'gte',
      baseline: 0,
      target: 90,
      sourceRef: 'metrics://service-links/acceptance',
    },
  ],
  acceptance: { statements: ['跨团队交付通过验收'], requiredEvidenceKinds: ['metric'] },
  scope: { included: ['服务链接'], excluded: [] },
  riskTier: 'low',
  defaultReversibility: 'reversible',
  contextPolicy: { allowedScopes: ['project'], excludedSourceKinds: ['secret'] },
  learningOptIn: false,
  ...overrides,
})

/** 注册表：default 板归属 requester 域；ops/assist 为可执行域。 */
const REGISTRY = `version: 1
updated: '2026-12-02'
domains:
- domain: requester
  board: default
  profiles:
  - aid-requester
  - requester-bot
- domain: ops
  board: ops
  profiles:
  - aid-ops
  - ops-devops
  - aid-untyped
  - untyped-bot
- domain: assist
  board: assist
  profiles:
  - aid-assist
  - assist-bot
`

const CARD_BASE: Record<string, unknown> = {
  deliveryStandard: '按验收标准交付',
  unitType: 'post',
  riskTier: 'tier2',
  primaryOwner: 'p-1',
  reviewer: 'p-2',
  escalation: ['出现事故立即升级'],
  pauseConditions: ['异常即暂停'],
  takerOver: 'p-1',
  testCaseVersion: 'v1',
  costBudget: { limit: 100, unit: '小时' },
  maintainer: 'p-1',
  deploymentLocation: '本机',
}

function identity(id: string, name: string, card: Record<string, unknown> | undefined): Record<string, unknown> {
  return {
    id,
    name,
    kind: 'agent',
    owner: 'p-1',
    toolAllowlist: [],
    credentials: [],
    delegations: [],
    createdAt: 1,
    updatedAt: 1,
    lifecycle: { stage: 'running', history: [] },
    ...(card ? { responsibilityCard: card } : {}),
  }
}

const IDENTITIES = [
  // 发起域单元（same_domain 校验用例）
  identity('aid-requester', 'requester-bot', { ...CARD_BASE, unitType: 'assistant', reviewer: undefined }),
  // post 型：主责 p-1 + 复核 p-2
  identity('aid-ops', 'ops-devops', { ...CARD_BASE }),
  // unitType 缺省：候选如实报 null（解析侧保守按 post）
  identity('aid-untyped', 'untyped-bot', (() => {
    const { unitType: _drop, ...rest } = CARD_BASE
    return rest
  })()),
  identity('aid-assist', 'assist-bot', { ...CARD_BASE, unitType: 'assistant', reviewer: undefined }),
]

describe('Outcome 服务链接路由（/api/hermes/outcomes/:id/service-links）', () => {
  let base: string
  let server: ReturnType<typeof createServer>
  let tmpOutcome: string
  let tmpPeople: string
  let home: string
  let registryPath: string
  let identityDir: string
  let tmpEvidence: string
  let boardDb: BoardDb
  let currentUser: PlatformPrincipal | undefined
  let routes: Router
  let storeMod: typeof import('../outcome-store')

  const asUser = (username: string) => {
    currentUser = { id: 1, username, role: 'super_admin', status: 'active' }
  }

  /** 建合同（draft 即可，服务链接不设状态门）；insertRoot=false 用于根任务不在板的用例。 */
  const seedContract = async (
    rootTaskId = 'task-root-1',
    overrides: Record<string, unknown> = {},
    insertRoot = true,
  ) => {
    asUser('owner-1')
    if (insertRoot) {
      boardDb
        .prepare('INSERT OR IGNORE INTO tasks (id, title, status, outcome_id) VALUES (?, ?, ?, ?)')
        .run(rootTaskId, `根任务-${rootTaskId}`, 'todo', null)
    }
    const created = await post(base, '/api/hermes/outcomes', contractBody(rootTaskId, overrides))
    expect(created.status).toBe(201)
    return (created.body.contract as { outcomeId: string }).outcomeId
  }

  /** 种同 outcome 任务；outcomeId=null 时任务在板但不属于任何结果（422 用例）。 */
  const seedTask = (taskId: string, outcomeId: string | null, status = 'todo') => {
    boardDb
      .prepare('INSERT OR REPLACE INTO tasks (id, title, status, outcome_id) VALUES (?, ?, ?, ?)')
      .run(taskId, `任务-${taskId}`, status, outcomeId)
  }

  const addRun = (runId: string, taskId: string, startedAt: number) => {
    boardDb.prepare('INSERT OR REPLACE INTO task_runs (id, task_id, started_at) VALUES (?, ?, ?)').run(
      runId,
      taskId,
      startedAt,
    )
  }

  /** 交付证据：复核前置（终审 I5）；写临时证据目录，隔离真实 ~/.hermes-web-ui。 */
  const addEvidence = (taskId: string, evidenceId = 'ev-1') => {
    const res = appendEvidence({
      evidenceId,
      taskId,
      kind: 'artifact',
      at: Date.now(),
      ref: `evidence://${taskId}/${evidenceId}`,
    })
    expect(res.added).toBe(true)
  }

  const linkBody = (overrides: Record<string, unknown> = {}) => ({
    taskId: 'task-child-1',
    executorDomain: 'ops',
    executorUnitId: 'aid-ops',
    kind: 'development',
    acceptanceStatements: ['接口文档齐备', '回归通过'],
    responseDueAt: null,
    ...overrides,
  })

  // ---------- Task 4 写端点夹具 ----------

  /** 建链夹具：种合同＋同 outcome 任务（可带状态与 run/证据），以 owner 建 linkId=lnk-1。 */
  const seedLink = async (
    opts: {
      status?: string
      runId?: string
      /** 是否种交付证据（缺省 true；复核端点要求 evidenceCount>0）。 */
      evidence?: boolean
      linkOverrides?: Record<string, unknown>
    } = {},
  ) => {
    const id = await seedContract()
    seedTask('task-child-1', id, opts.status ?? 'todo')
    if (opts.runId) {
      addRun(opts.runId, 'task-child-1', 100)
      if (opts.evidence !== false) addEvidence('task-child-1')
    }
    asUser('owner-1')
    const created = await post(base, `/api/hermes/outcomes/${id}/service-links`, linkBody({
      linkId: 'lnk-1',
      ...(opts.linkOverrides ?? {}),
    }))
    expect(created.status).toBe(201)
    return id
  }

  const reviewUrl = (id: string, linkId = 'lnk-1') =>
    `/api/hermes/outcomes/${id}/service-links/${linkId}/delivery-review`
  const acceptUrl = (id: string, linkId = 'lnk-1') =>
    `/api/hermes/outcomes/${id}/service-links/${linkId}/business-acceptance`
  const cancelUrl = (id: string, linkId = 'lnk-1') =>
    `/api/hermes/outcomes/${id}/service-links/${linkId}/cancellation`

  /** post 型双方签署：p-1 primary＋p-2 reviewer（均以服务端身份请求）。 */
  const signBoth = async (id: string, reviewIds: [string, string]) => {
    asUser('p-1')
    expect((await post(base, reviewUrl(id), { reviewId: reviewIds[0] })).status).toBe(201)
    asUser('p-2')
    expect((await post(base, reviewUrl(id), { reviewId: reviewIds[1] })).status).toBe(201)
  }

  /** 从列表读单条链接（stale/state 现算）。 */
  const listLink = async (id: string, linkId = 'lnk-1') => {
    const res = await fetchJson(base, `/api/hermes/outcomes/${id}/service-links`)
    expect(res.status).toBe(200)
    const link = (res.body.links as Array<Record<string, unknown>>).find((l) => l.linkId === linkId)
    expect(link).toBeTruthy()
    return link!
  }

  /** 改写身份册责任卡（模拟责任卡类型漂移）。 */
  const updateIdentityCard = (identityId: string, patch: Record<string, unknown>) => {
    const storeFile = join(identityDir, 'identities.json')
    const store = JSON.parse(readFileSync(storeFile, 'utf8')) as {
      identities: Array<{ id: string; responsibilityCard?: Record<string, unknown> }>
    }
    const target = store.identities.find((i) => i.id === identityId)
    expect(target).toBeTruthy()
    target!.responsibilityCard = { ...(target!.responsibilityCard ?? {}), ...patch }
    writeFileSync(storeFile, JSON.stringify(store), 'utf8')
  }

  const mountRoutes = async (mounted: Router) => {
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
    app.use(mounted.routes())
    const srv = createServer(app.callback())
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r))
    return { srv, url: `http://127.0.0.1:${(srv.address() as AddressInfo).port}` }
  }

  beforeEach(async () => {
    tmpOutcome = mkdtempSync(join(tmpdir(), 'outcome-link-store-'))
    tmpPeople = mkdtempSync(join(tmpdir(), 'outcome-link-people-'))
    tmpEvidence = mkdtempSync(join(tmpdir(), 'outcome-link-evidence-'))
    home = mkdtempSync(join(tmpdir(), 'outcome-link-home-'))
    identityDir = join(home, 'identity')
    registryPath = join(home, 'domain-registry.yaml')
    writeFileSync(registryPath, REGISTRY, 'utf8')
    mkdirSync(identityDir, { recursive: true })
    writeFileSync(
      join(identityDir, 'identities.json'),
      JSON.stringify({ identities: IDENTITIES, nextSeq: 50, nextDelegationSeq: 1 }),
      'utf8',
    )

    process.env.HERMES_HOME = home
    process.env.HERMES_EVIDENCE_DIR = tmpEvidence
    delete process.env.HERMES_KANBAN_HOME // 既有用例走 HERMES_HOME 回落（向后默认）
    process.env.DOMAIN_REGISTRY_PATH = registryPath
    process.env.OUTCOME_WORKBENCH = '1'
    boardDb = new DatabaseSync(join(home, 'kanban.db'))
    boardDb.exec(`CREATE TABLE tasks (
      id TEXT PRIMARY KEY, title TEXT, status TEXT,
      outcome_id TEXT, version INTEGER NOT NULL DEFAULT 0)`)
    boardDb.exec(`CREATE TABLE task_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT, kind TEXT, payload TEXT, created_at INTEGER)`)
    boardDb.exec(`CREATE TABLE task_runs (
      id TEXT PRIMARY KEY, task_id TEXT, started_at INTEGER)`)
    boardDb.exec(`CREATE TABLE task_links (parent_id TEXT, child_id TEXT)`)
    // 根任务在 default 板 → 注册表映射 requester 域
    boardDb
      .prepare('INSERT INTO tasks (id, title, status, outcome_id) VALUES (?, ?, ?, ?)')
      .run('task-root-1', '根任务', 'todo', null)

    const { _useOutcomeStoreForTests } = await import('../outcome-store')
    _useOutcomeStoreForTests(tmpOutcome)
    storeMod = await import('../outcome-store')
    const people = await import('../../agentidentity/people')
    people._usePeopleStoreForTests(tmpPeople)
    for (const id of ['owner-1', 'verifier-1', 'other-1', 'p-1', 'p-2']) {
      people.upsertPerson({ id, name: `人-${id}` }, 'seed')
      people.activatePerson(id, 'seed')
    }
    people.upsertPerson({ id: 'p-3', name: '人-p-3' }, 'seed') // 停用（不激活）
    const identityMod = await import('../../agentidentity/agent-identity')
    identityMod._useStoreDirForTests(identityDir)

    const controller = await import('../outcome-controller')
    routes = controller.createOutcomeRoutes({
      tasksTerminalOf: () => false,
      taskSummaryOf: () => null,
      verifyRootTask: () => ({ ok: true }),
    })
    const mounted = await mountRoutes(routes)
    server = mounted.srv
    base = mounted.url
    asUser('owner-1')
  })

  afterEach(async () => {
    await new Promise<void>((r) => server.close(() => r()))
    try { boardDb.close() } catch { /* noop */ }
    rmSync(home, { recursive: true, force: true })
    rmSync(tmpOutcome, { recursive: true, force: true })
    rmSync(tmpPeople, { recursive: true, force: true })
    rmSync(tmpEvidence, { recursive: true, force: true })
    delete process.env.HERMES_HOME
    delete process.env.HERMES_KANBAN_HOME
    delete process.env.HERMES_EVIDENCE_DIR
    delete process.env.DOMAIN_REGISTRY_PATH
    delete process.env.OUTCOME_WORKBENCH
    const { _useOutcomeStoreForTests } = await import('../outcome-store')
    _useOutcomeStoreForTests(null)
    const people = await import('../../agentidentity/people')
    people._usePeopleStoreForTests(null)
    delete process.env.AGENT_IDENTITY_STORE
    delete process.env.AGENT_IDENTITY_NO_EVENTS
    currentUser = undefined
  })

  // ---------- 创建 ----------

  describe('POST /:id/service-links 创建', () => {
    it('owner 创建成功 201：requesterDomain/executorUnitType 服务端解析，请求体伪造被忽略', async () => {
      const id = await seedContract()
      seedTask('task-child-1', id)
      asUser('owner-1')
      const res = await post(base, `/api/hermes/outcomes/${id}/service-links`, linkBody({
        linkId: 'lnk-owner-1',
        // 伪造字段：发起域与单元类型只能由服务端解析
        requesterDomain: 'evil-domain',
        executorUnitType: 'assistant',
        state: 'accepted',
      }))
      expect(res.status).toBe(201)
      const link = res.body.link as Record<string, unknown>
      expect(link).toMatchObject({
        linkId: 'lnk-owner-1',
        taskId: 'task-child-1',
        requesterDomain: 'requester', // 根任务看板 default → 注册表 requester
        executorDomain: 'ops',
        executorUnitId: 'aid-ops',
        kind: 'development',
        acceptanceStatements: ['接口文档齐备', '回归通过'],
        responseDueAt: null,
        state: 'pending_review',
        stale: false,
        overdue: false,
      })
      // 事件正身：requesterDomain/executorUnitType 均取服务端解析结果
      const events = storeMod.listEvents(id, 'service_link_created')
      expect(events.length).toBe(1)
      expect(events[0].payload).toMatchObject({
        linkId: 'lnk-owner-1',
        requesterDomain: 'requester',
        executorUnitType: 'post',
        executorDomain: 'ops',
        executorUnitId: 'aid-ops',
      })
      expect(events[0].actor).toBe('owner-1')
    })

    it('执行单元按名称引用时落账为身份主键（服务端规范化）', async () => {
      const id = await seedContract()
      seedTask('task-child-1', id)
      const res = await post(base, `/api/hermes/outcomes/${id}/service-links`, linkBody({
        linkId: 'lnk-by-name',
        executorUnitId: 'ops-devops',
      }))
      expect(res.status).toBe(201)
      expect((res.body.link as Record<string, unknown>).executorUnitId).toBe('aid-ops')
      const events = storeMod.listEvents(id, 'service_link_created')
      expect((events[0].payload as { executorUnitId?: string }).executorUnitId).toBe('aid-ops')
    })

    it('非 owner 403（verifier 与普通用户）；不落事件', async () => {
      const id = await seedContract()
      seedTask('task-child-1', id)
      asUser('verifier-1')
      const byVerifier = await post(base, `/api/hermes/outcomes/${id}/service-links`, linkBody({ linkId: 'lnk-v' }))
      expect(byVerifier.status).toBe(403)
      expect(byVerifier.body.code).toBe('forbidden')
      asUser('other-1')
      const byOther = await post(base, `/api/hermes/outcomes/${id}/service-links`, linkBody({ linkId: 'lnk-o' }))
      expect(byOther.status).toBe(403)
      expect(storeMod.listEvents(id, 'service_link_created')).toEqual([])
    })

    it('taskId 不属于本 outcome → 422 task_not_in_outcome', async () => {
      const id = await seedContract()
      seedTask('task-orphan', null) // 在板但不属于任何结果
      const inBoard = await post(base, `/api/hermes/outcomes/${id}/service-links`, linkBody({
        linkId: 'lnk-orphan',
        taskId: 'task-orphan',
      }))
      expect(inBoard.status).toBe(422)
      expect(inBoard.body.code).toBe('task_not_in_outcome')
      const ghost = await post(base, `/api/hermes/outcomes/${id}/service-links`, linkBody({
        linkId: 'lnk-ghost',
        taskId: 'task-ghost',
      }))
      expect(ghost.status).toBe(422)
      expect(ghost.body.code).toBe('task_not_in_outcome')
      expect(storeMod.listEvents(id, 'service_link_created')).toEqual([])
    })

    it('发起域不可解析 → 409 requester_domain_unresolved（请求体伪造 requesterDomain 不救场）', async () => {
      const id = await seedContract('task-ghost-root', {}, false)
      seedTask('task-ghost-child', id)
      const res = await post(base, `/api/hermes/outcomes/${id}/service-links`, linkBody({
        linkId: 'lnk-no-domain',
        taskId: 'task-ghost-child',
        requesterDomain: 'requester', // 伪造也不能替代服务端解析
      }))
      expect(res.status).toBe(409)
      expect(res.body.code).toBe('requester_domain_unresolved')
      expect(storeMod.listEvents(id, 'service_link_created')).toEqual([])
    })

    it('执行域/单元解析失败按 code 映射 422（problem 带原因）', async () => {
      const id = await seedContract()
      seedTask('task-child-1', id)
      const unknownDomain = await post(base, `/api/hermes/outcomes/${id}/service-links`, linkBody({
        linkId: 'lnk-bad-domain',
        executorDomain: 'no-such-domain',
      }))
      expect(unknownDomain.status).toBe(422)
      expect(unknownDomain.body.code).toBe('domain_unknown')
      expect((unknownDomain.body.problems as string[])[0]).toBeTruthy()

      const unknownUnit = await post(base, `/api/hermes/outcomes/${id}/service-links`, linkBody({
        linkId: 'lnk-bad-unit',
        executorUnitId: 'aid-ghost',
      }))
      expect(unknownUnit.status).toBe(422)
      expect(unknownUnit.body.code).toBe('unit_unknown')

      const notInDomain = await post(base, `/api/hermes/outcomes/${id}/service-links`, linkBody({
        linkId: 'lnk-cross-domain',
        executorUnitId: 'assist-bot',
      }))
      expect(notInDomain.status).toBe(422)
      expect(notInDomain.body.code).toBe('unit_not_in_domain')
      expect(storeMod.listEvents(id, 'service_link_created')).toEqual([])
    })

    it('输入校验失败 → 422 invalid_input（same_domain / kind_invalid）', async () => {
      const id = await seedContract()
      seedTask('task-child-1', id)
      const sameDomain = await post(base, `/api/hermes/outcomes/${id}/service-links`, linkBody({
        linkId: 'lnk-same-domain',
        executorDomain: 'requester',
        executorUnitId: 'aid-requester',
      }))
      expect(sameDomain.status).toBe(422)
      expect(sameDomain.body.code).toBe('invalid_input')
      expect(sameDomain.body.problems as string[]).toContain('same_domain')

      const badKind = await post(base, `/api/hermes/outcomes/${id}/service-links`, linkBody({
        linkId: 'lnk-bad-kind',
        kind: 'not-a-kind',
      }))
      expect(badKind.status).toBe(422)
      expect(badKind.body.code).toBe('invalid_input')
      expect(badKind.body.problems as string[]).toContain('kind_invalid')
    })

    it('同 linkId 重放 → 200 replayed:true 且不重复落事件', async () => {
      const id = await seedContract()
      seedTask('task-child-1', id)
      const body = linkBody({ linkId: 'lnk-idem' })
      const first = await post(base, `/api/hermes/outcomes/${id}/service-links`, body)
      expect(first.status).toBe(201)
      const again = await post(base, `/api/hermes/outcomes/${id}/service-links`, body)
      expect(again.status).toBe(200)
      expect(again.body.replayed).toBe(true)
      const firstLink = first.body.link as Record<string, unknown>
      const replayLink = again.body.link as Record<string, unknown>
      expect(replayLink.linkId).toBe(firstLink.linkId)
      expect(replayLink.state).toBe(firstLink.state)
      expect(storeMod.listEvents(id, 'service_link_created').filter(
        (e) => (e.payload as { linkId?: string }).linkId === 'lnk-idem',
      ).length).toBe(1)
    })

    it('事件写失败 → 500 write_failed，不返回成功', async () => {
      const id = await seedContract()
      seedTask('task-child-1', id)
      const eventsFile = join(tmpOutcome, id, 'events.jsonl')
      chmodSync(eventsFile, 0o000)
      try {
        const res = await post(base, `/api/hermes/outcomes/${id}/service-links`, linkBody({ linkId: 'lnk-writefail' }))
        expect(res.status).toBe(500)
        expect(res.body.code).toBe('write_failed')
        expect(res.body.link).toBeUndefined()
      } finally {
        chmodSync(eventsFile, 0o644)
      }
    })

    it('linkId 传入非法值 → 422（显式拒绝，不静默换键）', async () => {
      const id = await seedContract()
      seedTask('task-child-1', id)
      const res = await post(base, `/api/hermes/outcomes/${id}/service-links`, linkBody({ linkId: '   ' }))
      expect(res.status).toBe(422)
      expect(res.body.code).toBe('invalid_input')
    })
  })

  // ---------- 候选 ----------

  describe('GET /:id/service-links/candidates 候选', () => {
    it('owner/verifier 200：domains/unitsByDomain（含 unitType=null 的缺省卡）/tasks/sources', async () => {
      const id = await seedContract()
      seedTask('task-child-1', id)
      asUser('owner-1')
      const res = await fetchJson(base, `/api/hermes/outcomes/${id}/service-links/candidates`)
      expect(res.status).toBe(200)
      expect(res.body.domains).toEqual([
        { domain: 'requester', board: 'default' },
        { domain: 'ops', board: 'ops' },
        { domain: 'assist', board: 'assist' },
      ])
      const units = res.body.unitsByDomain as Record<string, Array<Record<string, unknown>>>
      expect(units.ops).toEqual([
        { unitId: 'aid-ops', name: 'ops-devops', unitType: 'post', stage: 'running' },
        { unitId: 'aid-untyped', name: 'untyped-bot', unitType: null, stage: 'running' },
      ])
      expect(units.assist).toEqual([
        { unitId: 'aid-assist', name: 'assist-bot', unitType: 'assistant', stage: 'running' },
      ])
      expect(res.body.tasks).toEqual([{ id: 'task-child-1', status: 'todo' }])
      expect(res.body.sources).toEqual({ registry: true, identity: true, board: true })

      asUser('verifier-1')
      expect((await fetchJson(base, `/api/hermes/outcomes/${id}/service-links/candidates`)).status).toBe(200)
      asUser('other-1')
      const denied = await fetchJson(base, `/api/hermes/outcomes/${id}/service-links/candidates`)
      expect(denied.status).toBe(403)
      expect(denied.body.code).toBe('forbidden')
    })

    it('注册表不可用 → 200 空集 + sources.registry=false（不 500、不编造）', async () => {
      const id = await seedContract()
      seedTask('task-child-1', id)
      rmSync(registryPath)
      const res = await fetchJson(base, `/api/hermes/outcomes/${id}/service-links/candidates`)
      expect(res.status).toBe(200)
      expect(res.body.domains).toEqual([])
      expect(res.body.unitsByDomain).toEqual({})
      expect((res.body.sources as Record<string, boolean>).registry).toBe(false)
    })

    it('未知 outcome → 404', async () => {
      const res = await fetchJson(base, '/api/hermes/outcomes/oc-nope/service-links/candidates')
      expect(res.status).toBe(404)
      expect(res.body.code).toBe('not_found')
    })
  })

  // ---------- 列表 ----------

  describe('GET /:id/service-links 列表', () => {
    it('任意登录用户可读；按 linkId 排序；overdue 即时反映；sources 三面', async () => {
      const id = await seedContract()
      seedTask('task-child-1', id)
      const due = Date.now() - 1000
      expect((await post(base, `/api/hermes/outcomes/${id}/service-links`, linkBody({ linkId: 'link-z' }))).status).toBe(201)
      expect((await post(base, `/api/hermes/outcomes/${id}/service-links`, linkBody({ linkId: 'link-a' }))).status).toBe(201)
      expect((await post(base, `/api/hermes/outcomes/${id}/service-links`, linkBody({
        linkId: 'link-over',
        responseDueAt: due,
      }))).status).toBe(201)

      asUser('other-1') // 非 owner/verifier 的登录用户同样可读
      const res = await fetchJson(base, `/api/hermes/outcomes/${id}/service-links`)
      expect(res.status).toBe(200)
      const links = res.body.links as Array<Record<string, unknown>>
      expect(links.map((l) => l.linkId)).toEqual(['link-a', 'link-over', 'link-z'])
      const overdue = links.find((l) => l.linkId === 'link-over')!
      expect(overdue.overdue).toBe(true)
      expect(overdue.state).toBe('pending_review')
      expect(res.body.sources).toEqual({ registry: true, identity: true, board: true })
      // 服务链接响应不泄露签署以外的隐私字段（本 payload 本无敏感原文）
      expect(Object.keys(links[0]!)).toEqual(expect.arrayContaining([
        'linkId', 'taskId', 'requesterDomain', 'executorDomain', 'executorUnitId',
        'kind', 'acceptanceStatements', 'responseDueAt', 'state', 'stale', 'overdue',
        'signatures', 'acceptance', 'cancellation',
      ]))
    })

    it('stale 随最新 run 变化即时反映（旧 run 签署 → 新 run 出现后 stale）', async () => {
      const id = await seedContract()
      seedTask('task-child-1', id)
      addRun('run-1', 'task-child-1', 100)
      expect((await post(base, `/api/hermes/outcomes/${id}/service-links`, linkBody({ linkId: 'link-stale' }))).status).toBe(201)
      storeMod.appendEvent(
        id,
        'service_link_delivery_reviewed',
        { linkId: 'link-stale', reviewId: 'rev-1', personId: 'p-1', role: 'primary', runId: 'run-1', signedAt: 150 },
        'p-1',
        1,
      )
      const before = await fetchJson(base, `/api/hermes/outcomes/${id}/service-links`)
      const beforeLink = (before.body.links as Array<Record<string, unknown>>).find((l) => l.linkId === 'link-stale')!
      expect(beforeLink.stale).toBe(false)

      addRun('run-2', 'task-child-1', 200) // 新交付 run 出现
      const after = await fetchJson(base, `/api/hermes/outcomes/${id}/service-links`)
      const afterLink = (after.body.links as Array<Record<string, unknown>>).find((l) => l.linkId === 'link-stale')!
      expect(afterLink.stale).toBe(true) // 签名绑定旧 run → 即时过期
    })

    it('读面 authz：非 owner metadata 脱验收陈述与取消理由（状态/签名保留），owner 全量', async () => {
      const id = await seedLink({ status: 'done', runId: 'run-1' })
      await signBoth(id, ['rev-1', 'rev-2'])
      asUser('owner-1')
      expect((await post(base, cancelUrl(id), {
        cancellationId: 'can-1',
        reason: '需求方撤回本次跨团队服务请求',
      })).status).toBe(201)

      asUser('owner-1')
      const full = await fetchJson(base, `/api/hermes/outcomes/${id}/service-links`)
      expect(full.body.readScope).toBe('full')
      const fullLink = (full.body.links as Array<Record<string, unknown>>)[0]!
      expect(fullLink.acceptanceStatements).toEqual(['接口文档齐备', '回归通过'])
      expect((fullLink.cancellation as Record<string, unknown>).reason).toBe('需求方撤回本次跨团队服务请求')

      asUser('other-1') // 非 owner/verifier：链接事实可见，业务内容脱敏
      const meta = await fetchJson(base, `/api/hermes/outcomes/${id}/service-links`)
      expect(meta.body.readScope).toBe('metadata')
      const metaLink = (meta.body.links as Array<Record<string, unknown>>)[0]!
      expect(metaLink.acceptanceStatements).toEqual([])
      expect(metaLink.state).toBe('cancelled')
      expect(metaLink.cancellation).toMatchObject({ cancelledBy: 'owner-1' })
      expect((metaLink.cancellation as Record<string, unknown>).reason).toBeUndefined()
      const sigs = metaLink.signatures as Array<Record<string, unknown>>
      expect(sigs.map((s) => [s.personId, s.role, s.runId])).toEqual([
        ['p-1', 'primary', 'run-1'],
        ['p-2', 'reviewer', 'run-1'],
      ])
      expect(sigs.every((s) => typeof s.signedAt === 'number')).toBe(true)
    })

    it('未登录 401；未知 outcome 404', async () => {
      const id = await seedContract()
      currentUser = undefined
      const unauth = await fetchJson(base, `/api/hermes/outcomes/${id}/service-links`)
      expect(unauth.status).toBe(401)
      expect(unauth.body.code).toBe('authenticated_actor_required')

      asUser('owner-1')
      const nf = await fetchJson(base, '/api/hermes/outcomes/oc-nope/service-links')
      expect(nf.status).toBe(404)
      expect(nf.body.code).toBe('not_found')
    })
  })

  // ---------- 看板缺源/坏档 ----------

  describe('看板源不可用：缺源与坏档分别可见', () => {
    /** 关闭写连接后把主库写成非 sqlite 内容：可读性探针应报 unreadable。 */
    const corruptBoard = () => {
      try { boardDb.close() } catch { /* 已关 */ }
      writeFileSync(join(home, 'kanban.db'), 'not a sqlite database', 'utf8')
    }
    /** 关闭写连接后删除主库：可读性探针应报 no_db。 */
    const dropBoard = () => {
      try { boardDb.close() } catch { /* 已关 */ }
      rmSync(join(home, 'kanban.db'), { force: true })
    }

    it('坏看板库 → 候选 200：tasks=[]、sources.board=false、boardProblem 非空', async () => {
      const id = await seedContract()
      seedTask('task-child-1', id)
      corruptBoard()
      const res = await fetchJson(base, `/api/hermes/outcomes/${id}/service-links/candidates`)
      expect(res.status).toBe(200)
      expect(res.body.tasks).toEqual([])
      expect((res.body.sources as Record<string, boolean>).board).toBe(false)
      expect(typeof res.body.boardProblem).toBe('string')
      expect((res.body.boardProblem as string).length).toBeGreaterThan(0)
      expect(res.body.boardProblem).toContain('打不开')
    })

    it('坏看板库 → 创建 503 board_unavailable 且零服务事件（不冒充 task_not_in_outcome）', async () => {
      const id = await seedContract()
      seedTask('task-child-1', id)
      corruptBoard()
      const res = await post(base, `/api/hermes/outcomes/${id}/service-links`, linkBody({ linkId: 'lnk-bad-board' }))
      expect(res.status).toBe(503)
      expect(res.body.code).toBe('board_unavailable')
      expect((res.body.problems as string[])[0]).toBeTruthy()
      expect(res.body.code).not.toBe('task_not_in_outcome')
      expect(storeMod.listEvents(id, 'service_link_created')).toEqual([])
    })

    it('坏看板库 → 列表 503 board_unavailable（不返回误导 stale 读数）', async () => {
      const id = await seedContract()
      corruptBoard()
      const res = await fetchJson(base, `/api/hermes/outcomes/${id}/service-links`)
      expect(res.status).toBe(503)
      expect(res.body.code).toBe('board_unavailable')
      expect(res.body.links).toBeUndefined()
    })

    it('无看板库 → 候选 boardProblem=没有可读看板库；创建 503 同文案', async () => {
      const id = await seedContract()
      seedTask('task-child-1', id)
      dropBoard()
      const cand = await fetchJson(base, `/api/hermes/outcomes/${id}/service-links/candidates`)
      expect(cand.status).toBe(200)
      expect(cand.body.tasks).toEqual([])
      expect((cand.body.sources as Record<string, boolean>).board).toBe(false)
      expect(cand.body.boardProblem).toBe('没有可读看板库')
      const create = await post(base, `/api/hermes/outcomes/${id}/service-links`, linkBody({ linkId: 'lnk-no-board' }))
      expect(create.status).toBe(503)
      expect(create.body.code).toBe('board_unavailable')
      expect(create.body.problems).toEqual(['没有可读看板库'])
    })

    it('tasks 表缺 outcome_id 列 → 候选 source=false＋boardProblem；创建 503（不报 task_not_in_outcome）', async () => {
      const id = await seedContract()
      seedTask('task-child-1', id)
      // 旧布局板：tasks 表存在但缺 outcome_id 列（可读性探针通过，严格扫描必报缺列）
      const legacyDir = join(home, 'kanban', 'boards', 'legacy')
      mkdirSync(legacyDir, { recursive: true })
      const legacyDb = new DatabaseSync(join(legacyDir, 'kanban.db'))
      legacyDb.exec('CREATE TABLE tasks (id TEXT PRIMARY KEY, title TEXT, status TEXT)')
      legacyDb.close()

      const cand = await fetchJson(base, `/api/hermes/outcomes/${id}/service-links/candidates`)
      expect(cand.status).toBe(200)
      expect(cand.body.tasks).toEqual([])
      expect((cand.body.sources as Record<string, boolean>).board).toBe(false)
      expect(String(cand.body.boardProblem)).toContain('outcome_id')

      const create = await post(base, `/api/hermes/outcomes/${id}/service-links`, linkBody({
        linkId: 'lnk-legacy-board',
      }))
      expect(create.status).toBe(503)
      expect(create.body.code).toBe('board_unavailable')
      expect(create.body.code).not.toBe('task_not_in_outcome')
      expect(String((create.body.problems as string[])[0])).toContain('outcome_id')
      expect(storeMod.listEvents(id, 'service_link_created')).toEqual([])
    })
  })

  // ---------- 看板根解析（HERMES_KANBAN_HOME） ----------

  describe('看板根解析：HERMES_KANBAN_HOME 独立于 HERMES_HOME', () => {
    it('板树只挂在 HERMES_KANBAN_HOME 时创建 201、候选列出任务（2026-12-02 隔离走查）', async () => {
      const id = await seedContract()
      seedTask('task-child-1', id)
      const emptyHermes = mkdtempSync(join(tmpdir(), 'outcome-link-hermes-empty-'))
      try {
        process.env.HERMES_KANBAN_HOME = home // 板树根（default 板 <root>/kanban.db）
        process.env.HERMES_HOME = emptyHermes // 与板树分离：只看 HERMES_HOME 会读空
        const created = await post(base, `/api/hermes/outcomes/${id}/service-links`, linkBody({
          linkId: 'lnk-kanban-home',
        }))
        expect(created.status).toBe(201)
        expect((created.body.link as Record<string, unknown>).requesterDomain).toBe('requester')

        const cand = await fetchJson(base, `/api/hermes/outcomes/${id}/service-links/candidates`)
        expect(cand.status).toBe(200)
        expect(cand.body.tasks).toEqual([{ id: 'task-child-1', status: 'todo' }])
        expect((cand.body.sources as Record<string, boolean>).board).toBe(true)
        expect(cand.body.boardProblem).toBeUndefined()

        // 列表同根：运行事实可读，不因 HERMES_HOME 为空而 503/误报 stale
        const list = await fetchJson(base, `/api/hermes/outcomes/${id}/service-links`)
        expect(list.status).toBe(200)
        const link = (list.body.links as Array<Record<string, unknown>>).find(
          (l) => l.linkId === 'lnk-kanban-home',
        )!
        expect(link.stale).toBe(false)
      } finally {
        delete process.env.HERMES_KANBAN_HOME
        process.env.HERMES_HOME = home // 交还 afterEach 统一清理
        rmSync(emptyHermes, { recursive: true, force: true })
      }
    })
  })

  // ---------- 专业复核 ----------

  describe('POST /:id/service-links/:linkId/delivery-review 专业复核', () => {
    it('主责任人签 primary 成功 201：runId 绑定服务端最新 run，冒填身份/角色/时间被忽略', async () => {
      const id = await seedLink({ runId: 'run-1' })
      asUser('p-1')
      const res = await post(base, reviewUrl(id), {
        reviewId: 'rev-1',
        note: '   ', // 空白 note 不落账
        // 伪造字段：签署人/角色/时间只能由服务端判定
        personId: 'p-2',
        role: 'reviewer',
        signedAt: 1,
      })
      expect(res.status).toBe(201)
      const link = res.body.link as Record<string, unknown>
      expect(link.state).toBe('pending_review') // post 型还差复核人签署
      expect(link.stale).toBe(false)
      const signatures = link.signatures as Array<Record<string, unknown>>
      expect(signatures).toHaveLength(1)
      expect(signatures[0]).toMatchObject({ personId: 'p-1', role: 'primary', runId: 'run-1' })
      expect(signatures[0]!.signedAt).not.toBe(1)

      const events = storeMod.listEvents(id, 'service_link_delivery_reviewed')
      expect(events).toHaveLength(1)
      expect(events[0]!.actor).toBe('p-1')
      expect(events[0]!.payload).toMatchObject({
        linkId: 'lnk-1',
        reviewId: 'rev-1',
        personId: 'p-1',
        role: 'primary',
        runId: 'run-1',
      })
      expect((events[0]!.payload as Record<string, unknown>).note).toBeUndefined()
    })

    it('复核人签 reviewer 后 reviewed；请求体冒填 personId 无效', async () => {
      const id = await seedLink({ runId: 'run-1' })
      asUser('p-1')
      expect((await post(base, reviewUrl(id), { reviewId: 'rev-1' })).status).toBe(201)
      asUser('p-2')
      const res = await post(base, reviewUrl(id), {
        reviewId: 'rev-2',
        personId: 'owner-1', // 冒填：落账须为服务端身份 p-2
        role: 'primary',
      })
      expect(res.status).toBe(201)
      expect((res.body.link as Record<string, unknown>).state).toBe('reviewed')

      const link = await listLink(id)
      expect(link.state).toBe('reviewed')
      expect(link.stale).toBe(false)
      const sigs = link.signatures as Array<Record<string, unknown>>
      expect(sigs.map((s) => [s.personId, s.role, s.runId])).toEqual([
        ['p-1', 'primary', 'run-1'],
        ['p-2', 'reviewer', 'run-1'],
      ])
      const events = storeMod.listEvents(id, 'service_link_delivery_reviewed')
      expect((events[1]!.payload as Record<string, unknown>).personId).toBe('p-2')
      expect((events[1]!.payload as Record<string, unknown>).role).toBe('reviewer')
    })

    it('非责任卡人员 403 not_responsible_signer（结果 owner/verifier/普通用户都不行）；不落事件', async () => {
      const id = await seedLink({ runId: 'run-1' })
      for (const who of ['owner-1', 'verifier-1', 'other-1']) {
        asUser(who)
        const res = await post(base, reviewUrl(id), { reviewId: `rev-${who}` })
        expect(res.status).toBe(403)
        expect(res.body.code).toBe('not_responsible_signer')
      }
      expect(storeMod.listEvents(id, 'service_link_delivery_reviewed')).toEqual([])
    })

    it('assistant 型单元：主责单签即 reviewed，复核人字段不得代签（403）', async () => {
      // 追加一个 assistant 型仍带 reviewer 字段的单元，并纳入 assist 域 profiles
      const storeFile = join(identityDir, 'identities.json')
      const store = JSON.parse(readFileSync(storeFile, 'utf8')) as {
        identities: Array<Record<string, unknown>>
      }
      store.identities.push(identity('aid-assist-rev', 'assist-rev-bot', {
        ...CARD_BASE,
        unitType: 'assistant',
      }))
      writeFileSync(storeFile, JSON.stringify(store), 'utf8')
      writeFileSync(registryPath, REGISTRY.replace(
        '  - aid-assist\n  - assist-bot\n',
        '  - aid-assist\n  - aid-assist-rev\n  - assist-bot\n',
      ), 'utf8')

      const id = await seedLink({
        runId: 'run-1',
        linkOverrides: { executorDomain: 'assist', executorUnitId: 'aid-assist-rev' },
      })
      asUser('p-2') // 复核人字段填了 p-2，但 assistant 型只认主责单签
      const denied = await post(base, reviewUrl(id), { reviewId: 'rev-r' })
      expect(denied.status).toBe(403)
      expect(denied.body.code).toBe('not_responsible_signer')

      asUser('p-1')
      const res = await post(base, reviewUrl(id), { reviewId: 'rev-p' })
      expect(res.status).toBe(201)
      expect((res.body.link as Record<string, unknown>).state).toBe('reviewed')
    })

    it('同 reviewId 重放 200 幂等不追加；新 run 后旧签名 stale，重签后恢复 reviewed', async () => {
      const id = await seedLink({ runId: 'run-1' })
      await signBoth(id, ['rev-1', 'rev-2'])
      expect((await listLink(id)).state).toBe('reviewed')

      asUser('p-1')
      const replay = await post(base, reviewUrl(id), { reviewId: 'rev-1' })
      expect(replay.status).toBe(200)
      expect(replay.body.replayed).toBe(true)
      expect((replay.body.link as Record<string, unknown>).state).toBe('reviewed')
      expect(storeMod.listEvents(id, 'service_link_delivery_reviewed')).toHaveLength(2)

      addRun('run-2', 'task-child-1', 200) // 新交付 run 出现
      const stale = await listLink(id)
      expect(stale.stale).toBe(true)
      expect(stale.state).toBe('pending_review')

      await signBoth(id, ['rev-3', 'rev-4'])
      const fresh = await listLink(id)
      expect(fresh.stale).toBe(false)
      expect(fresh.state).toBe('reviewed')
    })

    it('无 run → 409 no_run；不落签名事件', async () => {
      const id = await seedLink()
      asUser('p-1')
      const res = await post(base, reviewUrl(id), { reviewId: 'rev-1' })
      expect(res.status).toBe(409)
      expect(res.body.code).toBe('no_run')
      expect(storeMod.listEvents(id, 'service_link_delivery_reviewed')).toEqual([])
    })

    it('链接不存在 404 link_not_found；reviewId 畸形 422；未登录 401', async () => {
      const id = await seedLink({ runId: 'run-1' })
      asUser('p-1')
      const ghost = await post(base, reviewUrl(id, 'lnk-ghost'), { reviewId: 'rev-1' })
      expect(ghost.status).toBe(404)
      expect(ghost.body.code).toBe('link_not_found')

      const bad = await post(base, reviewUrl(id), { reviewId: '   ' })
      expect(bad.status).toBe(422)
      expect(bad.body.code).toBe('invalid_input')

      currentUser = undefined
      const unauth = await post(base, reviewUrl(id), { reviewId: 'rev-2' })
      expect(unauth.status).toBe(401)
      expect(unauth.body.code).toBe('authenticated_actor_required')
    })

    it('执行单元按最新责任卡重新解析：主责被停用 → 422 unit_unresolved（不信任创建时快照）', async () => {
      const id = await seedLink({ runId: 'run-1' })
      const people = await import('../../agentidentity/people')
      expect((await people.deactivatePerson('p-1', 'seed', '测试停用')).ok).toBe(true)
      asUser('p-1')
      const res = await post(base, reviewUrl(id), { reviewId: 'rev-1' })
      expect(res.status).toBe(422)
      expect(res.body.code).toBe('unit_unresolved')
      expect((res.body.problems as string[])[0]).toBeTruthy()
      expect(storeMod.listEvents(id, 'service_link_delivery_reviewed')).toEqual([])
    })

    it('责任卡类型漂移 assistant→post → 422 unit_changed（投影口径与签署口径不可分叉）', async () => {
      const id = await seedLink({
        runId: 'run-1',
        linkOverrides: { executorDomain: 'assist', executorUnitId: 'aid-assist' },
      })
      // 创建时为 assistant（单签）；卡改成 post（双签）后签署不得按旧口径放行
      updateIdentityCard('aid-assist', { unitType: 'post', reviewer: 'p-2' })
      asUser('p-1')
      const res = await post(base, reviewUrl(id), { reviewId: 'rev-1' })
      expect(res.status).toBe(422)
      expect(res.body.code).toBe('unit_changed')
      expect((res.body.problems as string[])[0]).toContain('重建服务链接')
      expect(storeMod.listEvents(id, 'service_link_delivery_reviewed')).toEqual([])
    })

    it('责任卡类型漂移 post→assistant → 422 unit_changed（不落签名）', async () => {
      const id = await seedLink({ runId: 'run-1' }) // aid-ops 创建时为 post
      updateIdentityCard('aid-ops', { unitType: 'assistant' })
      asUser('p-1')
      const res = await post(base, reviewUrl(id), { reviewId: 'rev-1' })
      expect(res.status).toBe(422)
      expect(res.body.code).toBe('unit_changed')
      expect((res.body.problems as string[])[0]).toContain('重建服务链接')
      expect(storeMod.listEvents(id, 'service_link_delivery_reviewed')).toEqual([])
    })

    it('任务无交付证据 → 409 no_delivery_evidence；补证据后可签署', async () => {
      const id = await seedLink({ runId: 'run-1', evidence: false })
      asUser('p-1')
      const denied = await post(base, reviewUrl(id), { reviewId: 'rev-1' })
      expect(denied.status).toBe(409)
      expect(denied.body.code).toBe('no_delivery_evidence')
      expect((denied.body.problems as string[])[0]).toContain('交付证据')
      expect(storeMod.listEvents(id, 'service_link_delivery_reviewed')).toEqual([])

      addEvidence('task-child-1', 'ev-after-review')
      const okRes = await post(base, reviewUrl(id), { reviewId: 'rev-2' })
      expect(okRes.status).toBe(201)
      expect((okRes.body.link as Record<string, unknown>).signatures).toHaveLength(1)
    })

    it('顶岗双签独立性：同一人换角色再签 → 409 not_independent_signer，投影不复核', async () => {
      const id = await seedLink({ runId: 'run-1' })
      // 原卡（主责 p-1 / 复核 p-2）：p-2 先签 reviewer
      asUser('p-2')
      expect((await post(base, reviewUrl(id), { reviewId: 'rev-reviewer' })).status).toBe(201)
      // 责任卡换人：主责改 p-2、复核改 p-3（p-3 须在岗才可通过责任卡解析）
      const people = await import('../../agentidentity/people')
      people.activatePerson('p-3', 'seed')
      updateIdentityCard('aid-ops', { primaryOwner: 'p-2', reviewer: 'p-3' })
      // p-2 现解析为主责，但同一 run 上已用 reviewer 角色签过：不得再签
      const second = await post(base, reviewUrl(id), { reviewId: 'rev-primary' })
      expect(second.status).toBe(409)
      expect(second.body.code).toBe('not_independent_signer')
      expect((second.body.problems as string[])[0]).toContain('同一自然人')
      expect(storeMod.listEvents(id, 'service_link_delivery_reviewed')).toHaveLength(1)
      const link = await listLink(id)
      expect(link.state).toBe('pending_review')
      expect(link.stale).toBe(false)
    })

    it('顶岗双签独立性（反向换人）：主责改签复核 → 409 not_independent_signer', async () => {
      const id = await seedLink({ runId: 'run-1' })
      asUser('p-1')
      expect((await post(base, reviewUrl(id), { reviewId: 'rev-primary' })).status).toBe(201)
      updateIdentityCard('aid-ops', { primaryOwner: 'p-2', reviewer: 'p-1' })
      const second = await post(base, reviewUrl(id), { reviewId: 'rev-reviewer' })
      expect(second.status).toBe(409)
      expect(second.body.code).toBe('not_independent_signer')
      expect(storeMod.listEvents(id, 'service_link_delivery_reviewed')).toHaveLength(1)
      expect((await listLink(id)).state).toBe('pending_review')
    })

    it('签名事件写失败 → 500 write_failed，不返回 link', async () => {
      const id = await seedLink({ runId: 'run-1' })
      const eventsFile = join(tmpOutcome, id, 'events.jsonl')
      chmodSync(eventsFile, 0o444) // 可读但不可追加
      try {
        asUser('p-1')
        const res = await post(base, reviewUrl(id), { reviewId: 'rev-1' })
        expect(res.status).toBe(500)
        expect(res.body.code).toBe('write_failed')
        expect(res.body.link).toBeUndefined()
      } finally {
        chmodSync(eventsFile, 0o644)
      }
    })
  })

  // ---------- 业务接受 ----------

  describe('POST /:id/service-links/:linkId/business-acceptance 业务接受', () => {
    /** 已双签（run-1）的链接，任务状态由调用方定。 */
    const seedReviewedLink = async (status: string) => {
      const id = await seedLink({ status, runId: 'run-1' })
      await signBoth(id, ['rev-1', 'rev-2'])
      return id
    }

    it('非 owner 403（verifier/普通用户/执行单元主责）；不落事件', async () => {
      const id = await seedReviewedLink('done')
      for (const who of ['verifier-1', 'other-1', 'p-1']) {
        asUser(who)
        const res = await post(base, acceptUrl(id), { acceptanceId: `acc-${who}` })
        expect(res.status).toBe(403)
        expect(res.body.code).toBe('forbidden')
      }
      expect(storeMod.listEvents(id, 'service_link_business_accepted')).toEqual([])
    })

    it('复核未齐 → 409 review_incomplete（无签名/仅主责签名）', async () => {
      const id = await seedLink({ status: 'done', runId: 'run-1' })
      asUser('owner-1')
      const none = await post(base, acceptUrl(id), { acceptanceId: 'acc-0' })
      expect(none.status).toBe(409)
      expect(none.body.code).toBe('review_incomplete')

      asUser('p-1')
      expect((await post(base, reviewUrl(id), { reviewId: 'rev-1' })).status).toBe(201)
      asUser('owner-1')
      const half = await post(base, acceptUrl(id), { acceptanceId: 'acc-1' })
      expect(half.status).toBe(409)
      expect(half.body.code).toBe('review_incomplete')
      expect(storeMod.listEvents(id, 'service_link_business_accepted')).toEqual([])
    })

    it('任务非终态 → 409 task_not_terminal（in_progress）', async () => {
      const id = await seedReviewedLink('in_progress')
      asUser('owner-1')
      const res = await post(base, acceptUrl(id), { acceptanceId: 'acc-1' })
      expect(res.status).toBe(409)
      expect(res.body.code).toBe('task_not_terminal')
      expect(storeMod.listEvents(id, 'service_link_business_accepted')).toEqual([])
    })

    it('owner 接受成功 201：acceptedBy/runId 服务端定；同 acceptanceId 重放 200 幂等', async () => {
      const id = await seedReviewedLink('done')
      asUser('owner-1')
      const res = await post(base, acceptUrl(id), {
        acceptanceId: 'acc-1',
        note: '业务验收通过',
        // 伪造字段：接受人/时间/run 只能由服务端解析
        acceptedBy: 'p-1',
        runId: 'run-fake',
        acceptedAt: 1,
      })
      expect(res.status).toBe(201)
      const link = res.body.link as Record<string, unknown>
      expect(link.state).toBe('accepted')
      expect(link.acceptance).toMatchObject({ acceptedBy: 'owner-1', runId: 'run-1' })
      expect((link.acceptance as Record<string, unknown>).acceptedAt).not.toBe(1)

      const events = storeMod.listEvents(id, 'service_link_business_accepted')
      expect(events).toHaveLength(1)
      expect(events[0]!.actor).toBe('owner-1')
      expect(events[0]!.payload).toMatchObject({
        linkId: 'lnk-1',
        acceptanceId: 'acc-1',
        acceptedBy: 'owner-1',
        runId: 'run-1',
        note: '业务验收通过',
      })

      const again = await post(base, acceptUrl(id), { acceptanceId: 'acc-1' })
      expect(again.status).toBe(200)
      expect(again.body.replayed).toBe(true)
      expect((again.body.link as Record<string, unknown>).state).toBe('accepted')
      expect(storeMod.listEvents(id, 'service_link_business_accepted')).toHaveLength(1)
    })

    it('签名绑定旧 run（新 run 出现后 stale）→ 409 review_incomplete', async () => {
      const id = await seedReviewedLink('done')
      addRun('run-2', 'task-child-1', 200)
      asUser('owner-1')
      const res = await post(base, acceptUrl(id), { acceptanceId: 'acc-1' })
      expect(res.status).toBe(409)
      expect(res.body.code).toBe('review_incomplete')
    })

    it('无 run 且未复核 → 409 review_incomplete（复核门先于运行事实）；链接不存在 404；acceptanceId 畸形 422', async () => {
      const id = await seedLink({ status: 'done' }) // 无 runId，也无签名
      asUser('owner-1')
      const noRun = await post(base, acceptUrl(id), { acceptanceId: 'acc-1' })
      expect(noRun.status).toBe(409)
      // 无 run 的链接投影本就是 pending_review：走复核门，不返回合同未列的 no_run
      expect(noRun.body.code).toBe('review_incomplete')

      const ghost = await post(base, acceptUrl(id, 'lnk-ghost'), { acceptanceId: 'acc-2' })
      expect(ghost.status).toBe(404)
      expect(ghost.body.code).toBe('link_not_found')

      const bad = await post(base, acceptUrl(id), { acceptanceId: '' })
      expect(bad.status).toBe(422)
      expect(bad.body.code).toBe('invalid_input')
    })
  })

  // ---------- 取消 ----------

  describe('POST /:id/service-links/:linkId/cancellation 取消', () => {
    it('owner only：verifier/普通用户/执行主责 403；不落事件', async () => {
      const id = await seedLink()
      for (const who of ['verifier-1', 'other-1', 'p-1']) {
        asUser(who)
        const res = await post(base, cancelUrl(id), {
          cancellationId: `can-${who}`,
          reason: '需求方撤回本次跨团队服务请求',
        })
        expect(res.status).toBe(403)
        expect(res.body.code).toBe('forbidden')
      }
      expect(storeMod.listEvents(id, 'service_link_cancelled')).toEqual([])
    })

    it('reason 少于 10 字（含纯空白）→ 422 invalid_input；不落事件', async () => {
      const id = await seedLink()
      asUser('owner-1')
      const short = await post(base, cancelUrl(id), { cancellationId: 'can-1', reason: '太短' })
      expect(short.status).toBe(422)
      expect(short.body.code).toBe('invalid_input')
      const blank = await post(base, cancelUrl(id), { cancellationId: 'can-2', reason: '          ' })
      expect(blank.status).toBe(422)
      expect(storeMod.listEvents(id, 'service_link_cancelled')).toEqual([])
    })

    it('取消成功 201：理由/取消人落账，任务状态不变；同/异 cancellationId 重放 200 不追加', async () => {
      const id = await seedLink({ status: 'in_progress' })
      asUser('owner-1')
      const res = await post(base, cancelUrl(id), {
        cancellationId: 'can-1',
        reason: '需求方撤回本次跨团队服务请求',
        cancelledBy: 'p-1', // 冒填：取消人取服务端身份
      })
      expect(res.status).toBe(201)
      const link = res.body.link as Record<string, unknown>
      expect(link.state).toBe('cancelled')
      expect(link.cancellation).toMatchObject({
        reason: '需求方撤回本次跨团队服务请求',
        cancelledBy: 'owner-1',
      })
      // 取消只终止服务关系：任务状态仍为原看板真值
      const row = boardDb.prepare('SELECT status FROM tasks WHERE id = ?').get('task-child-1') as {
        status?: string
      }
      expect(row.status).toBe('in_progress')

      const same = await post(base, cancelUrl(id), {
        cancellationId: 'can-1',
        reason: '需求方撤回本次跨团队服务请求',
      })
      expect(same.status).toBe(200)
      expect(same.body.replayed).toBe(true)
      const other = await post(base, cancelUrl(id), {
        cancellationId: 'can-2',
        reason: '另一个足够长的取消理由说明',
      })
      expect(other.status).toBe(200)
      expect(other.body.replayed).toBe(true)
      expect(storeMod.listEvents(id, 'service_link_cancelled')).toHaveLength(1)
    })

    it('已业务接受的链接不可取消：409 link_accepted，零新事件，投影仍 accepted', async () => {
      const id = await seedLink({ status: 'done', runId: 'run-1' })
      await signBoth(id, ['rev-1', 'rev-2'])
      asUser('owner-1')
      expect((await post(base, acceptUrl(id), { acceptanceId: 'acc-1' })).status).toBe(201)

      const res = await post(base, cancelUrl(id), {
        cancellationId: 'can-1',
        reason: '需求方撤回本次跨团队服务请求',
      })
      expect(res.status).toBe(409)
      expect(res.body.code).toBe('link_accepted')
      expect((res.body.problems as string[])[0]).toContain('不可取消')
      expect(storeMod.listEvents(id, 'service_link_cancelled')).toEqual([])

      const link = await listLink(id)
      expect(link.state).toBe('accepted')
      expect(link.acceptance).not.toBeNull()
      expect(link.invalidAcceptance).toBe(false)
    })

    it('取消后复核/接受 → 409 link_cancelled；不追加事件', async () => {
      const id = await seedLink({ status: 'done', runId: 'run-1' })
      asUser('owner-1')
      expect((await post(base, cancelUrl(id), {
        cancellationId: 'can-1',
        reason: '需求方撤回本次跨团队服务请求',
      })).status).toBe(201)

      asUser('p-1')
      const review = await post(base, reviewUrl(id), { reviewId: 'rev-1' })
      expect(review.status).toBe(409)
      expect(review.body.code).toBe('link_cancelled')

      asUser('owner-1')
      const accept = await post(base, acceptUrl(id), { acceptanceId: 'acc-1' })
      expect(accept.status).toBe(409)
      expect(accept.body.code).toBe('link_cancelled')

      expect(storeMod.listEvents(id, 'service_link_delivery_reviewed')).toEqual([])
      expect(storeMod.listEvents(id, 'service_link_business_accepted')).toEqual([])
    })

    it('链接不存在 → 404 link_not_found；cancellationId 畸形 422', async () => {
      const id = await seedLink()
      asUser('owner-1')
      const ghost = await post(base, cancelUrl(id, 'lnk-ghost'), {
        cancellationId: 'can-1',
        reason: '需求方撤回本次跨团队服务请求',
      })
      expect(ghost.status).toBe(404)
      expect(ghost.body.code).toBe('link_not_found')

      const bad = await post(base, cancelUrl(id), {
        cancellationId: '   ',
        reason: '需求方撤回本次跨团队服务请求',
      })
      expect(bad.status).toBe(422)
      expect(bad.body.code).toBe('invalid_input')
    })
  })

  // ---------- 三写端点的看板不可读 ----------

  describe('写端点看板不可读：503 board_unavailable', () => {
    it('复核/接受/取消在看板坏档时均 503，且不追加事件', async () => {
      const id = await seedLink({ status: 'done', runId: 'run-1' })
      try { boardDb.close() } catch { /* 已关 */ }
      writeFileSync(join(home, 'kanban.db'), 'not a sqlite database', 'utf8')

      asUser('p-1')
      const review = await post(base, reviewUrl(id), { reviewId: 'rev-1' })
      expect(review.status).toBe(503)
      expect(review.body.code).toBe('board_unavailable')
      expect((review.body.problems as string[])[0]).toBeTruthy()

      asUser('owner-1')
      const accept = await post(base, acceptUrl(id), { acceptanceId: 'acc-1' })
      expect(accept.status).toBe(503)
      expect(accept.body.code).toBe('board_unavailable')

      const cancel = await post(base, cancelUrl(id), {
        cancellationId: 'can-1',
        reason: '需求方撤回本次跨团队服务请求',
      })
      expect(cancel.status).toBe(503)
      expect(cancel.body.code).toBe('board_unavailable')

      expect(storeMod.listEvents(id, 'service_link_delivery_reviewed')).toEqual([])
      expect(storeMod.listEvents(id, 'service_link_business_accepted')).toEqual([])
      expect(storeMod.listEvents(id, 'service_link_cancelled')).toEqual([])
    })
  })

  // ---------- 写路径快照竞态（终审 I1） ----------

  describe('写路径快照竞态：await 期间的并发写不得被旧快照覆盖', () => {
    /** 注入只替换看板可读性探针（其余解析/运行事实走真实现），在探针内制造并发落账。 */
    const makeInjected = async (
      readability: (home: string) => Promise<{ state: string; unreadable?: number }>,
    ) => {
      const controller = await import('../outcome-controller')
      const resolution = await import('../service-link-resolution')
      return controller.createOutcomeRoutes({
        verifyRootTask: () => ({ ok: true }),
        serviceLinkDeps: {
          resolveRequesterDomain: resolution.resolveRequesterDomain,
          resolveExecutorUnit: resolution.resolveExecutorUnit,
          serviceLinkContext: resolution.serviceLinkContext,
          taskRunFacts: resolution.taskRunFacts,
          kanbanReadability: readability,
        },
      })
    }

    it('接受请求在看板等待期间被并发取消 → 409 link_cancelled，不追加接受', async () => {
      const id = await seedLink({ status: 'done', runId: 'run-1' })
      await signBoth(id, ['rev-1', 'rev-2'])
      let raced = false
      const injected = await makeInjected(async () => {
        if (!raced) {
          raced = true
          storeMod.appendEvent(id, 'service_link_cancelled', {
            linkId: 'lnk-1',
            cancellationId: 'can-race',
            reason: '并发取消竞争用例理由',
          }, 'owner-1', 1)
        }
        return { state: 'readable', found: 1, unreadable: 0 }
      })
      const mounted = await mountRoutes(injected)
      try {
        asUser('owner-1')
        const res = await post(mounted.url, acceptUrl(id), { acceptanceId: 'acc-1' })
        expect(res.status).toBe(409)
        expect(res.body.code).toBe('link_cancelled')
        expect(storeMod.listEvents(id, 'service_link_business_accepted')).toEqual([])
      } finally {
        await new Promise<void>((r) => mounted.srv.close(() => r()))
      }
    })

    it('复核请求在看板等待期间同 reviewId 已落账 → 200 replayed，不重复追加', async () => {
      const id = await seedLink({ runId: 'run-1' })
      let raced = false
      const injected = await makeInjected(async () => {
        if (!raced) {
          raced = true
          storeMod.appendEvent(id, 'service_link_delivery_reviewed', {
            linkId: 'lnk-1',
            reviewId: 'rev-race',
            personId: 'p-1',
            role: 'primary',
            runId: 'run-1',
            signedAt: Date.now(),
          }, 'p-1', 1)
        }
        return { state: 'readable', found: 1, unreadable: 0 }
      })
      const mounted = await mountRoutes(injected)
      try {
        asUser('p-1')
        const res = await post(mounted.url, reviewUrl(id), { reviewId: 'rev-race' })
        expect(res.status).toBe(200)
        expect(res.body.replayed).toBe(true)
        const events = storeMod.listEvents(id, 'service_link_delivery_reviewed')
        expect(events.filter(
          (e) => (e.payload as { reviewId?: string }).reviewId === 'rev-race',
        )).toHaveLength(1)
      } finally {
        await new Promise<void>((r) => mounted.srv.close(() => r()))
      }
    })

    it('取消请求在看板等待期间已有并发取消 → 200 replayed，不追加第二次取消', async () => {
      const id = await seedLink({ status: 'in_progress' })
      let raced = false
      const injected = await makeInjected(async () => {
        if (!raced) {
          raced = true
          storeMod.appendEvent(id, 'service_link_cancelled', {
            linkId: 'lnk-1',
            cancellationId: 'can-race',
            reason: '并发取消竞争用例理由',
          }, 'owner-1', 1)
        }
        return { state: 'readable', found: 1, unreadable: 0 }
      })
      const mounted = await mountRoutes(injected)
      try {
        asUser('owner-1')
        const res = await post(mounted.url, cancelUrl(id), {
          cancellationId: 'can-1',
          reason: '需求方撤回本次跨团队服务请求',
        })
        expect(res.status).toBe(200)
        expect(res.body.replayed).toBe(true)
        expect((res.body.link as Record<string, unknown>).state).toBe('cancelled')
        expect(storeMod.listEvents(id, 'service_link_cancelled')).toHaveLength(1)
      } finally {
        await new Promise<void>((r) => mounted.srv.close(() => r()))
      }
    })
  })

  // ---------- 注入面 ----------

  describe('serviceLinkDeps 注入', () => {
    it('最小 deps 可替换解析器/投影上下文/候选，避免依赖注册表与身份册', async () => {
      const id = await seedContract()
      seedTask('task-child-1', id)
      const controller = await import('../outcome-controller')
      const injected = controller.createOutcomeRoutes({
        verifyRootTask: () => ({ ok: true }),
        serviceLinkDeps: {
          resolveRequesterDomain: () => ({ requesterDomain: 'mocked-domain', board: 'mocked-board' }),
          resolveExecutorUnit: () => ({
            ok: true,
            unit: {
              unitId: 'mock-unit',
              name: 'mock-unit-name',
              unitType: 'assistant',
              primaryOwner: 'p-1',
              reviewer: null,
              requiredRoles: ['primary'],
            },
          }),
          serviceLinkContext: () => ({ latestRunIdOf: () => null, taskStatusOf: () => null }),
          candidates: () => ({
            domains: [{ domain: 'mocked-domain', board: 'mocked-board' }],
            unitsByDomain: { 'mocked-domain': [{ unitId: 'mock-unit', name: 'mock-unit-name', unitType: 'assistant', stage: 'running' }] },
            tasks: [],
            sources: { registry: false, identity: false, board: false },
          }),
        },
      })
      const mounted = await mountRoutes(injected)
      try {
        asUser('owner-1')
        const res = await post(mounted.url, `/api/hermes/outcomes/${id}/service-links`, linkBody({ linkId: 'lnk-mocked' }))
        expect(res.status).toBe(201)
        expect(res.body.link).toMatchObject({
          requesterDomain: 'mocked-domain',
          executorDomain: 'ops',
          executorUnitId: 'mock-unit',
        })
        const cand = await fetchJson(mounted.url, `/api/hermes/outcomes/${id}/service-links/candidates`)
        expect(cand.status).toBe(200)
        expect(cand.body.domains).toEqual([{ domain: 'mocked-domain', board: 'mocked-board' }])
        expect(cand.body.sources).toEqual({ registry: false, identity: false, board: false })
      } finally {
        await new Promise<void>((r) => mounted.srv.close(() => r()))
      }
    })

    it('taskRunFacts 可注入：复核绑定注入的 runId 事实，不读真实看板', async () => {
      const id = await seedContract()
      seedTask('task-child-1', id)
      const controller = await import('../outcome-controller')
      const injected = controller.createOutcomeRoutes({
        verifyRootTask: () => ({ ok: true }),
        serviceLinkDeps: {
          resolveRequesterDomain: () => ({ requesterDomain: 'mocked-domain', board: 'mocked-board' }),
          resolveExecutorUnit: () => ({
            ok: true,
            unit: {
              unitId: 'mock-unit',
              name: 'mock-unit-name',
              unitType: 'assistant',
              primaryOwner: 'p-1',
              reviewer: null,
              requiredRoles: ['primary'],
            },
          }),
          serviceLinkContext: () => ({
            latestRunIdOf: () => 'run-injected',
            taskStatusOf: () => 'done',
          }),
          taskRunFacts: () => ({ latestRunId: 'run-injected', status: 'done', evidenceCount: 1 }),
        },
      })
      const mounted = await mountRoutes(injected)
      try {
        asUser('owner-1')
        expect((await post(mounted.url, `/api/hermes/outcomes/${id}/service-links`, linkBody({
          linkId: 'lnk-injected-run',
        }))).status).toBe(201)
        asUser('p-1')
        const res = await post(
          mounted.url,
          `/api/hermes/outcomes/${id}/service-links/lnk-injected-run/delivery-review`,
          { reviewId: 'rev-injected' },
        )
        expect(res.status).toBe(201)
        const sigs = (res.body.link as Record<string, unknown>).signatures as Array<Record<string, unknown>>
        expect(sigs[0]).toMatchObject({ personId: 'p-1', role: 'primary', runId: 'run-injected' })
      } finally {
        await new Promise<void>((r) => mounted.srv.close(() => r()))
      }
    })
  })
})
