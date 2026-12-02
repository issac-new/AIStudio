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
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { createRequire } from 'node:module'
import type { PlatformPrincipal } from '../../../platform/contracts/identity'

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

  const linkBody = (overrides: Record<string, unknown> = {}) => ({
    taskId: 'task-child-1',
    executorDomain: 'ops',
    executorUnitId: 'aid-ops',
    kind: 'development',
    acceptanceStatements: ['接口文档齐备', '回归通过'],
    responseDueAt: null,
    ...overrides,
  })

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
    delete process.env.HERMES_HOME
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
  })
})
