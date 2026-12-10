import Router from '@koa/router'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Context, Next } from 'koa'
import { describe, expect, it, vi } from 'vitest'
import type { PlatformPrincipal } from '../../../platform/contracts/identity'
import { healthRoutes } from '../../../../vendor/hermes-studio/packages/server/src/modules/studio/routes/health'
import { authPublicRoutes } from '../../../../vendor/hermes-studio/packages/server/src/modules/studio/routes/auth'
import { approvalsRoutes } from '../../approval-inbox/pending-controller'
import { autonomyLadderRoutes } from '../../autonomyladder/autonomy-ladder-controller'
import { sessionModeRoutes } from '../../permmodes/session-mode-controller'
import { userenvRoutes } from '../../userenv/controller'
import { orgloopRouter } from '../../orgloop/orgloop-controller'
import { runtimeVerifyRoutes } from '../../runtime-verify/runtime-verify'
import skillgovGeneratorRoutes from '../../skillgov/skillgov-controller'
import skillgovStoreRoutes from '../../skillgov/skillgov-store'
import { approvalRoutes } from '../../../../vendor/hermes-studio/packages/server/src/custom/approval-rules/approval-controller'
import { askRoutes } from '../../../../vendor/hermes-studio/packages/server/src/custom/ask/ask-controller'
import { autonomyGovRoutes } from '../../../../vendor/hermes-studio/packages/server/src/custom/autonomygov/controller'
import { autoschedRouter } from '../../../../vendor/hermes-studio/packages/server/src/custom/autosched/schedule-generator'
import boardStalenessRouter from '../../../../vendor/hermes-studio/packages/server/src/custom/controllers/sim/board-staleness'
import bpaRoutes from '../../../../vendor/hermes-studio/packages/server/src/custom/bpa/bpa-controller'
import { changeGovRoutes } from '../../../../vendor/hermes-studio/packages/server/src/custom/governance/change-governance-controller'
import { columnAutomationRoutes } from '../../../../vendor/hermes-studio/packages/server/src/custom/kanban/column-automation-controller'
import { constraintsRoutes } from '../../../../vendor/hermes-studio/packages/server/src/custom/constraints/constraint-controller'
import { contextArchiveRoutes } from '../../../../vendor/hermes-studio/packages/server/src/custom/contextarchive/context-archive-controller'
import { ctxNotesRoutes } from '../../../../vendor/hermes-studio/packages/server/src/custom/ctxnotes/ctx-notes-controller'
import { deliveryRouter } from '../../../../vendor/hermes-studio/packages/server/src/custom/delivery/delivery-controller'
import { diagramRoutes } from '../../../../vendor/hermes-studio/packages/server/src/custom/diagram/diagram-controller'
import { earnedAutonomyRouter } from '../../../../vendor/hermes-studio/packages/server/src/custom/executioncontract/earned-autonomy'
import { escalationRoutes } from '../../../../vendor/hermes-studio/packages/server/src/custom/escalation/escalation-controller'
import { evalRoutes } from '../../../../vendor/hermes-studio/packages/server/src/custom/eval/controller'
import { evidenceRoutes } from '../../../../vendor/hermes-studio/packages/server/src/custom/evidence/evidence-controller'
import { executionRecordsRoutes } from '../../../../vendor/hermes-studio/packages/server/src/custom/execution-records/controller'
import { expCandidatesRoutes } from '../../../../vendor/hermes-studio/packages/server/src/custom/expcandidates/exp-controller'
import { expDualRoutes } from '../../../../vendor/hermes-studio/packages/server/src/custom/expdual/dual-controller'
import { expertiseRouter } from '../../../../vendor/hermes-studio/packages/server/src/custom/expertise/expertise-controller'
import { failerouteRoutes } from '../../../../vendor/hermes-studio/packages/server/src/custom/faileroute/faileroute-controller'
import fleetUtilizationRouter from '../../../../vendor/hermes-studio/packages/server/src/custom/controllers/sim/fleet-utilization'
import { govBusRoutes } from '../../../../vendor/hermes-studio/packages/server/src/custom/govbus/govbus-controller'
import { governanceRoutes } from '../../../../vendor/hermes-studio/packages/server/src/custom/governance/governance-controller'
import { harnessRoutes } from '../../../../vendor/hermes-studio/packages/server/src/custom/harness/harness-controller'
import { humansimRouter } from '../../../../vendor/hermes-studio/packages/server/src/custom/humansim/humansim-controller'
import ideAutomationsRouter from '../../../../vendor/hermes-studio/packages/server/src/custom/controllers/ide/automations'
import ideCompactionTraceRouter from '../../../../vendor/hermes-studio/packages/server/src/custom/controllers/ide/compaction-trace'
import ideEngineModelsRouter from '../../../../vendor/hermes-studio/packages/server/src/custom/controllers/ide/engine-models'
import ideGitRoutes from '../../../../vendor/hermes-studio/packages/server/src/custom/controllers/ide/git'
import ideRetryCountRoutes from '../../../../vendor/hermes-studio/packages/server/src/custom/controllers/ide/retry-counts'
import ideRunUndoRouter from '../../../../vendor/hermes-studio/packages/server/src/custom/controllers/ide/run-undo'
import ideSessionShareRouter from '../../../../vendor/hermes-studio/packages/server/src/custom/controllers/ide/session-share'
import ideStorageRoutes from '../../../../vendor/hermes-studio/packages/server/src/custom/controllers/system/storage'
import ideTaskWorkspaceRoutes from '../../../../vendor/hermes-studio/packages/server/src/custom/controllers/ide/task-workspace'
import ideVideoFramesRouter from '../../../../vendor/hermes-studio/packages/server/src/custom/controllers/ide/video-frames'
import ideWorktreeRouter from '../../../../vendor/hermes-studio/packages/server/src/custom/controllers/ide/worktree'
import { impactRoutes } from '../../../../vendor/hermes-studio/packages/server/src/custom/impact/impact-controller'
import { inboxRoutes } from '../../../../vendor/hermes-studio/packages/server/src/custom/inbox/inbox-controller'
import { incidentRoutes } from '../../../../vendor/hermes-studio/packages/server/src/custom/incident/incident-controller'
import { kgEvolutionRoutes } from '../../../../vendor/hermes-studio/packages/server/src/custom/kgevolution/kg-evolution-controller'
import { mapAnnotationsRoutes } from '../../../../vendor/hermes-studio/packages/server/src/custom/mapnotes/mapnotes-controller'
import { mcpConfigRoutes } from '../../../../vendor/hermes-studio/packages/server/src/custom/mcpconfig/mcp-config-controller'
import { metricPolicyRoutes } from '../../../../vendor/hermes-studio/packages/server/src/custom/metricpolicy/controller'
import { modelPoolRoutes } from '../../../../vendor/hermes-studio/packages/server/src/custom/modelpool/controller'
import { modelcapRoutes } from '../../../../vendor/hermes-studio/packages/server/src/custom/modelcap/controller'
import { observabilityRouter } from '../../../../vendor/hermes-studio/packages/server/src/custom/observability/observability-controller'
import { ontologyRoutes } from '../../../../vendor/hermes-studio/packages/server/src/custom/ontology/ontology-controller'
import { optAdviceRoutes } from '../../../../vendor/hermes-studio/packages/server/src/custom/optadvice/optadvice-controller'
import { orchestratorRoutes } from '../../../../vendor/hermes-studio/packages/server/src/custom/orchestrator/controller'
import { orgWorkbenchRoutes } from '../../../../vendor/hermes-studio/packages/server/src/custom/orgworkbench/org-workbench-controller'
import { outboxRouter } from '../../../../vendor/hermes-studio/packages/server/src/custom/outbox/outbox-controller'
import { outcomeRoutes } from '../../../../vendor/hermes-studio/packages/server/src/custom/outcome/outcome-controller'
import { persistentSurfaceRoutes } from '../../../../vendor/hermes-studio/packages/server/src/custom/ekko-ui/persistent-controller'
import { precedentRouter } from '../../../../vendor/hermes-studio/packages/server/src/custom/precedent/precedent-controller'
import { premiseLogRoutes } from '../../../../vendor/hermes-studio/packages/server/src/custom/premiselog/controller'
import { proactivityRouter } from '../../../../vendor/hermes-studio/packages/server/src/custom/proactivity/proactivity-controller'
import { progressRoutes } from '../../../../vendor/hermes-studio/packages/server/src/custom/progress/task-progress-controller'
import { projectworkflowRoutes } from '../../../../vendor/hermes-studio/packages/server/src/custom/projectworkflow/controller'
import { reportRoutes } from '../../../../vendor/hermes-studio/packages/server/src/custom/report/report-controller'
import { reviewRoutes } from '../../../../vendor/hermes-studio/packages/server/src/custom/review/review-controller'
import { runOutcomeRouter } from '../../../../vendor/hermes-studio/packages/server/src/custom/notify/run-outcome-controller'
import runtimeCapsRoutes from '../../../../vendor/hermes-studio/packages/server/src/custom/runtimecaps/runtime-caps-controller'
import simCapturePlanRouter from '../../../../vendor/hermes-studio/packages/server/src/custom/controllers/sim/capture-plan'
import simRunRouter from '../../../../vendor/hermes-studio/packages/server/src/custom/controllers/sim/run-progress'
import { simRunSupervisorRoutes } from '../../../../vendor/hermes-studio/packages/server/src/custom/simrun/router'
import simScenariosRouter from '../../../../vendor/hermes-studio/packages/server/src/custom/controllers/sim/scenarios'
import { simcenterRouter } from '../../../../vendor/hermes-studio/packages/server/src/custom/simcenter/simcenter-controller'
import { standingAgendaRouter } from '../../../../vendor/hermes-studio/packages/server/src/custom/standingagenda/agenda-controller'
import terminalToolsRoutes from '../../../../vendor/hermes-studio/packages/server/src/custom/controllers/hermes/terminal-tools'
import { tokenMeterRoutes } from '../../../../vendor/hermes-studio/packages/server/src/custom/tokens/token-meter-controller'
import traceRoutes from '../../../../vendor/hermes-studio/packages/server/src/custom/controllers/hermes/trace'
import { userPermsAuditRoutes } from '../../../../vendor/hermes-studio/packages/server/src/custom/userperms/controller'
import { virtualPlRoutes } from '../../../../vendor/hermes-studio/packages/server/src/custom/harness/virtual-pl-controller'
import { workitemRoutes } from '../../../../vendor/hermes-studio/packages/server/src/custom/workitem/workitem-controller'
import { zcodeEngineRoutes } from '../../../../vendor/hermes-studio/packages/server/src/custom/zcode/engine-controller'
import { nudgeRouter } from '../../../../vendor/hermes-studio/packages/server/src/custom/kanban/owner-routed-nudge'
import {
  assertNoPolicyPathOverlap,
  assertPlatformRoutePolicies,
  enforcePlatformRoutePolicy,
  type PlatformRoutePolicy,
} from '../authz/route-guard'
import { platformRoutePolicies } from '../../../../registries/server/platform-route-policy'

// 受管清单与 vendor bootstrap 的 platformProtectedRouters 同源（补丁 832/833）。
// workflowNative/ideNative（手写匹配中间件）与五个 bootstrap 上下文工厂不在清单，缺口见规格 D5。
const batch2Routers = [
  approvalRoutes, askRoutes, autonomyGovRoutes, autoschedRouter,
  boardStalenessRouter, bpaRoutes, changeGovRoutes, columnAutomationRoutes,
  constraintsRoutes, contextArchiveRoutes, ctxNotesRoutes, deliveryRouter,
  diagramRoutes, earnedAutonomyRouter, escalationRoutes, evalRoutes,
  evidenceRoutes, executionRecordsRoutes, expCandidatesRoutes, expDualRoutes,
  expertiseRouter, failerouteRoutes, fleetUtilizationRouter, govBusRoutes,
  governanceRoutes, harnessRoutes, humansimRouter, ideAutomationsRouter,
  ideCompactionTraceRouter, ideEngineModelsRouter, ideGitRoutes, ideRetryCountRoutes,
  ideRunUndoRouter, ideSessionShareRouter, ideStorageRoutes, ideTaskWorkspaceRoutes,
  ideVideoFramesRouter, ideWorktreeRouter, impactRoutes, inboxRoutes,
  incidentRoutes, kgEvolutionRoutes, mapAnnotationsRoutes, mcpConfigRoutes,
  metricPolicyRoutes, modelPoolRoutes, modelcapRoutes, observabilityRouter,
  ontologyRoutes, optAdviceRoutes, orchestratorRoutes, orgWorkbenchRoutes,
  outboxRouter, outcomeRoutes, persistentSurfaceRoutes, precedentRouter,
  premiseLogRoutes, proactivityRouter, progressRoutes, projectworkflowRoutes,
  reportRoutes, reviewRoutes, runOutcomeRouter, runtimeCapsRoutes,
  simCapturePlanRouter, simRunRouter, simRunSupervisorRoutes, simScenariosRouter,
  simcenterRouter, standingAgendaRouter, terminalToolsRoutes, tokenMeterRoutes,
  traceRoutes, userPermsAuditRoutes, virtualPlRoutes, workitemRoutes,
  zcodeEngineRoutes,
  nudgeRouter,
]
const managedRouters = [
  healthRoutes,
  authPublicRoutes,
  userenvRoutes,
  autonomyLadderRoutes,
  sessionModeRoutes,
  approvalsRoutes,
  orgloopRouter,
  runtimeVerifyRoutes,
  skillgovGeneratorRoutes,
  skillgovStoreRoutes,
  ...batch2Routers,
]

function routeKeys(routers: Router[]): string[] {
  return routers.flatMap((router) => router.stack).flatMap((layer) => {
    if (typeof layer.path !== 'string') return []
    return layer.methods
      .filter((method) => ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method))
      .map((method) => `${method} ${layer.path}`)
  }).sort()
}

function policyKeys(policies: PlatformRoutePolicy[]): string[] {
  return policies.map((policy) => `${policy.method} ${policy.pathPattern}`).sort()
}

function contextFor(
  method: string,
  path: string,
  user?: PlatformPrincipal,
): Context {
  return {
    method,
    path,
    state: user ? { user } : {},
  } as unknown as Context
}

async function runGuard(
  routers: Router[],
  policies: PlatformRoutePolicy[],
  ctx: Context,
): Promise<Next> {
  const next = vi.fn(async () => {})
  await enforcePlatformRoutePolicy(routers, policies)(ctx, next)
  return next
}

describe('平台路由政策真实覆盖', () => {
  it('全部纳管路由器的写面与注册表双向一致；启动对账不抛（读面登记了就必须真实，缺登记至少要登录）', () => {
    const writeKeys = (keys: string[]) => keys.filter((k) => !k.startsWith('GET '))
    expect(writeKeys(policyKeys(platformRoutePolicies))).toEqual(writeKeys(routeKeys(managedRouters)))
    // 读面若有登记，也必须指向真实路由（悬垂检查在 assert 内覆盖全部方法）。
    expect(() => assertPlatformRoutePolicies(managedRouters, platformRoutePolicies)).not.toThrow()
  })


  it('生产 registerRoutes 启动对账，并在公开链与认证后分别执行请求政策', () => {
    const source = readFileSync(resolve(
      __dirname,
      '../../../../vendor/hermes-studio/packages/server/src/bootstrap/routes.ts',
    ), 'utf8')
    // 启动对账=两组并集一次完成（政策注册表是全量）；负例锚定旧形态——
    // 分组各传全量政策时，悬垂检查会把对方组的政策全部判悬垂、真实启动必抛（审查 Critical 1）。
    expect(source).toContain('assertPlatformRoutePolicies([...platformPublicRouters, ...platformProtectedRouters], platformRoutePolicies)')
    expect(source).not.toContain('assertPlatformRoutePolicies(platformPublicRouters, platformRoutePolicies)')
    expect(source).not.toContain('assertPlatformRoutePolicies(platformProtectedRouters, platformRoutePolicies)')
    const publicGuard = source.indexOf('app.use(enforcePlatformRoutePolicy(platformPublicRouters, platformRoutePolicies))')
    const auth = source.indexOf('authMiddleware.forEach((middleware) => app.use(middleware))')
    const protectedGuard = source.indexOf('app.use(enforcePlatformRoutePolicy(platformProtectedRouters, platformRoutePolicies))')
    expect(publicGuard).toBeGreaterThan(-1)
    expect(auth).toBeGreaterThan(publicGuard)
    expect(protectedGuard).toBeGreaterThan(auth)
  })

  it('生产调用形态真执行：两组并集对账一次不抛，双链 enforce 均可执行（Critical 1 回归，探针取反版）', async () => {
    // 复刻生产调用形态：分组与 registry 与 bootstrap/routes.ts 完全一致（补丁 833 起受管=原 8+批二 78）
    const platformPublicRouters = [healthRoutes, authPublicRoutes]
    const platformProtectedRouters = [
      userenvRoutes, autonomyLadderRoutes, sessionModeRoutes, approvalsRoutes,
      orgloopRouter, runtimeVerifyRoutes, skillgovGeneratorRoutes, skillgovStoreRoutes,
      ...batch2Routers,
    ]
    expect(readFileSync(resolve(
      __dirname,
      '../../../../vendor/hermes-studio/packages/server/src/bootstrap/routes.ts',
    ), 'utf8')).toContain('orgloopRouter, runtimeVerifyRoutes, skillgovGeneratorRoutes, skillgovStoreRoutes,')
    expect(() => assertPlatformRoutePolicies([...platformPublicRouters, ...platformProtectedRouters], platformRoutePolicies))
      .not.toThrow()
    // 双链 enforce 同形态可执行：公开链健康检查直过；受保护链 profile 读走归属判定
    const pubNext = await runGuard(platformPublicRouters, platformRoutePolicies, contextFor('GET', '/health'))
    expect(pubNext).toHaveBeenCalledTimes(1)
    const admin = { id: 1, role: 'admin', status: 'active', profiles: ['alice'] } as const
    const ownNext = await runGuard(platformProtectedRouters, platformRoutePolicies, contextFor('GET', '/api/userenv/profiles/alice/env', admin))
    expect(ownNext).toHaveBeenCalledTimes(1)
  })

  it('bootstrap 受管数组仍含批二全部 78 个路由器（补丁冲突丢域即红；悬垂检查只保护反方向）', () => {
    const source = readFileSync(resolve(
      __dirname,
      '../../../../vendor/hermes-studio/packages/server/src/bootstrap/routes.ts',
    ), 'utf8')
    const start = source.indexOf('const platformProtectedRouters')
    const managed = source.slice(start, source.indexOf(']', start))
    // 按词元断言而不是子串：approvalRoutesDropped 之类变异必须变红
    const tokens = managed.split(/[\s,]+/).filter(Boolean)
    for (const name of ["approvalRoutes",  "askRoutes",  "autonomyGovRoutes",  "autoschedRouter",  "boardStalenessRouter",  "bpaRoutes",  "changeGovRoutes",  "columnAutomationRoutes",  "constraintsRoutes",  "contextArchiveRoutes",  "ctxNotesRoutes",  "deliveryRouter",  "diagramRoutes",  "earnedAutonomyRouter",  "escalationRoutes",  "evalRoutes",  "evidenceRoutes",  "executionRecordsRoutes",  "expCandidatesRoutes",  "expDualRoutes",  "expertiseRouter",  "failerouteRoutes",  "fleetUtilizationRouter",  "govBusRoutes",  "governanceRoutes",  "harnessRoutes",  "humansimRouter",  "ideAutomationsRouter",  "ideCompactionTraceRouter",  "ideEngineModelsRouter",  "ideGitRoutes",  "ideRetryCountRoutes",  "ideRunUndoRouter",  "ideSessionShareRouter",  "ideStorageRoutes",  "ideTaskWorkspaceRoutes",  "ideVideoFramesRouter",  "ideWorktreeRouter",  "impactRoutes",  "inboxRoutes",  "incidentRoutes",  "kgEvolutionRoutes",  "mapAnnotationsRoutes",  "mcpConfigRoutes",  "metricPolicyRoutes",  "modelPoolRoutes",  "modelcapRoutes",  "observabilityRouter",  "ontologyRoutes",  "optAdviceRoutes",  "orchestratorRoutes",  "orgWorkbenchRoutes",  "outboxRouter",  "outcomeRoutes",  "persistentSurfaceRoutes",  "precedentRouter",  "premiseLogRoutes",  "proactivityRouter",  "progressRoutes",  "projectworkflowRoutes",  "reportRoutes",  "reviewRoutes",  "runOutcomeRouter",  "runtimeCapsRoutes",  "simCapturePlanRouter",  "simRunRouter",  "simRunSupervisorRoutes",  "simScenariosRouter",  "simcenterRouter",  "standingAgendaRouter",  "terminalToolsRoutes",  "tokenMeterRoutes",  "traceRoutes",  "userPermsAuditRoutes",  "virtualPlRoutes",  "workitemRoutes",  "zcodeEngineRoutes"]) {
      expect(tokens, name).toContain(name)
    }
  })

  it('实际写路由缺登记时启动失败并指出方法与路径', () => {
    const missingPut = platformRoutePolicies.filter((policy) => !(
      policy.method === 'PUT' && policy.pathPattern === '/api/userenv/profiles/:name/env'
    ))
    expect(() => assertPlatformRoutePolicies(managedRouters, missingPut))
      .toThrow('Unregistered write routes: PUT /api/userenv/profiles/:name/env')
  })

  it('新增写路由即使路径相似也不能复用旧政策', () => {
    const router = new Router({ prefix: '/api/userenv' })
    router.put('/profiles/:name/env', async () => {})
    router.post('/profiles/:name/rotate', async () => {})
    const policies = platformRoutePolicies.filter((policy) =>
      policy.method === 'PUT' && policy.pathPattern === '/api/userenv/profiles/:name/env')
    expect(() => assertPlatformRoutePolicies([router], policies))
      .toThrow('POST /api/userenv/profiles/:name/rotate')
  })

  // Task3① 负例：RegExp 写面在 stack 里曾因字符串过滤被静默吞掉（对账不可见）。
  it('RegExp 写路由无法与政策对账 → 启动直接失败，不再静默过滤', () => {
    const router = new Router()
    router.post(/\/api\/userenv\/profiles\/.+\/rotate/, async () => {})
    expect(() => assertPlatformRoutePolicies([router], [])).toThrow(/RegExp/)
  })

  it('RegExp 读路由不阻断启动（读面无强制登记，写面才是对账对象）', () => {
    const router = new Router()
    router.get(/\/api\/userenv\/profiles\/.+\/env/, async () => {})
    expect(() => assertPlatformRoutePolicies([router], [])).not.toThrow()
  })

  // Task3② 负例：启动对账补「多余政策」方向——注册表条目指向不存在路由也要阻断。
  it('政策指向不存在的路由 → 启动失败（双向对账，注册表不得悬垂）', () => {
    const ghost: PlatformRoutePolicy = {
      method: 'PUT',
      pathPattern: '/api/userenv/profiles/:name/ghost',
      access: 'profile',
      profileParam: 'name',
    }
    expect(() => assertPlatformRoutePolicies(managedRouters, [...platformRoutePolicies, ghost]))
      .toThrow(/ghost/)
  })

  it('政策方法与路由方法不一致也算悬垂（同路径不同 method 不算匹配）', () => {
    const router = new Router({ prefix: '/api/userenv' })
    router.put('/profiles/:name/env', async () => {})
    const wrongMethod: PlatformRoutePolicy = {
      method: 'POST',
      pathPattern: '/api/userenv/profiles/:name/env',
      access: 'profile',
      profileParam: 'name',
    }
    expect(() => assertPlatformRoutePolicies([router], [wrongMethod])).toThrow(/POST \/api\/userenv/)
  })

  it.each(['/**', '/api/userenv/**', '/api/userenv/(.*)'])('拒绝通配政策 %s', (pathPattern) => {
    const wildcard: PlatformRoutePolicy = {
      method: 'PUT',
      pathPattern,
      access: 'authenticated',
    }
    expect(() => assertPlatformRoutePolicies([userenvRoutes], [wildcard]))
      .toThrow('wildcard')
  })

  it('公开 Matrix/password 登录、健康检查和认证状态逐条标为 public', () => {
    const paths = [
      'POST /api/auth/login',
      'POST /api/auth/matrix-login',
      'GET /api/auth/status',
      'GET /livez',
      'GET /health',
    ]
    for (const key of paths) {
      const [method, ...path] = key.split(' ')
      expect(platformRoutePolicies).toContainEqual(expect.objectContaining({
        method,
        pathPattern: path.join(' '),
        access: 'public',
      }))
    }
  })

  it('userenv 两种方法都绑定 name，permmode 读绑定 profileId', () => {
    expect(platformRoutePolicies).toContainEqual({
      method: 'GET', pathPattern: '/api/userenv/profiles/:name/env', access: 'profile', profileParam: 'name',
    })
    expect(platformRoutePolicies).toContainEqual({
      method: 'PUT', pathPattern: '/api/userenv/profiles/:name/env', access: 'profile', profileParam: 'name',
    })
    expect(platformRoutePolicies).toContainEqual({
      method: 'GET', pathPattern: '/api/hermes/permmodes/session-mode/:profileId', access: 'profile', profileParam: 'profileId',
    })
  })

  it('自治写面、permmode 写面和整个审批收件箱均为 super-admin', () => {
    const writes = platformRoutePolicies.filter((policy) =>
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(policy.method)
      && (policy.pathPattern.startsWith('/api/hermes/autonomy-ladder')
        || policy.pathPattern.startsWith('/api/hermes/permmodes/session-mode')))
    expect(writes.length).toBe(4)
    expect(writes.every((policy) => policy.access === 'super-admin')).toBe(true)
    const approvals = platformRoutePolicies.filter((policy) => policy.pathPattern.startsWith('/api/approvals'))
    expect(approvals.length).toBeGreaterThan(0)
    expect(approvals.every((policy) => policy.access === 'super-admin')).toBe(true)
  })
})

describe('请求期平台路由政策', () => {
  it('显式公开健康检查不要求身份', async () => {
    const next = await runGuard([healthRoutes], platformRoutePolicies, contextFor('GET', '/health'))
    expect(next).toHaveBeenCalledTimes(1)
  })

  it('已登记 authenticated 读路由无身份 401，普通 admin 可继续', async () => {
    const unauthenticated = contextFor('GET', '/api/hermes/autonomy-ladder/')
    const deniedNext = await runGuard([autonomyLadderRoutes], platformRoutePolicies, unauthenticated)
    expect(deniedNext).not.toHaveBeenCalled()
    expect(unauthenticated.status).toBe(401)

    const authenticated = contextFor('GET', '/api/hermes/autonomy-ladder/', {
      id: 1, role: 'admin', status: 'active', profiles: [],
    })
    const allowedNext = await runGuard([autonomyLadderRoutes], platformRoutePolicies, authenticated)
    expect(allowedNext).toHaveBeenCalledTimes(1)
  })

  it('profile 政策拒绝跨归属并允许本人与 super_admin', async () => {
    const admin = { id: 1, role: 'admin', status: 'active', profiles: ['alice'] } as const
    const denied = contextFor('GET', '/api/userenv/profiles/bob/env', admin)
    const deniedNext = await runGuard([userenvRoutes], platformRoutePolicies, denied)
    expect(deniedNext).not.toHaveBeenCalled()
    expect(denied.status).toBe(403)

    const own = contextFor('GET', '/api/userenv/profiles/alice/env', admin)
    expect((await runGuard([userenvRoutes], platformRoutePolicies, own))).toHaveBeenCalledTimes(1)
    const superAdmin = contextFor('GET', '/api/userenv/profiles/bob/env', { id: 2, role: 'super_admin' })
    expect((await runGuard([userenvRoutes], platformRoutePolicies, superAdmin))).toHaveBeenCalledTimes(1)
  })

  it('未登记写请求默认 403，且不执行后续副作用', async () => {
    const router = new Router()
    router.post('/api/userenv/profiles/:name/rotate', async () => {})
    const ctx = contextFor('POST', '/api/userenv/profiles/alice/rotate', { id: 1, role: 'super_admin' })
    const next = await runGuard([router], [], ctx)
    expect(next).not.toHaveBeenCalled()
    expect(ctx.status).toBe(403)
    expect(ctx.body).toMatchObject({ code: 'PLATFORM_POLICY_UNREGISTERED' })
    expect((ctx.body as { ok: boolean }).ok).toBe(false)
  })

  it('审批政策先于裁决处理器拒绝普通 admin', async () => {
    const ctx = contextFor('POST', '/api/approvals/fleet:s:a/decide', {
      id: 1, role: 'admin', status: 'active', profiles: ['alice'],
    })
    const next = await runGuard([approvalsRoutes], platformRoutePolicies, ctx)
    expect(next).not.toHaveBeenCalled()
    expect(ctx.status).toBe(403)
  })
})

describe('政策路径重叠守卫（P1 Task 1：assertNoPolicyPathOverlap）', () => {
  const policy = (method: PlatformRoutePolicy['method'], pathPattern: string): PlatformRoutePolicy => ({
    method, pathPattern, access: 'authenticated',
  })

  it('静态段与参数段重叠（同 method）→ 抛错并点名两条政策', () => {
    expect(() => assertNoPolicyPathOverlap([
      policy('GET', '/api/x/special'),
      policy('GET', '/api/x/:id'),
    ])).toThrow(/special.*:id/)
  })

  it('完全重复的政策（同 method 同路径）也抛（同一请求双命中）', () => {
    expect(() => assertNoPolicyPathOverlap([
      policy('POST', '/api/x/act'),
      policy('POST', '/api/x/act'),
    ])).toThrow(/\/api\/x\/act.*\/api\/x\/act/)
  })

  it('同位参数名不同（:id vs :name）也抛——换名不消除双命中', () => {
    expect(() => assertNoPolicyPathOverlap([
      policy('GET', '/api/x/:id'),
      policy('GET', '/api/x/:name'),
    ])).toThrow(/:id.*:name/)
  })

  it('不同 method 不算重叠；同位静态段不同不重叠；段数不同不重叠', () => {
    expect(() => assertNoPolicyPathOverlap([
      policy('GET', '/api/y/act'),          // 与 POST 同路径：method 隔离
      policy('POST', '/api/y/act'),
      policy('GET', '/api/x/alpha'),        // 同 method 同位静态段不同（均静态）
      policy('GET', '/api/x/beta'),
      policy('GET', '/api/z/:id'),          // 参数路由与下行段数不同（参数段只吞一段）
      policy('GET', '/api/z/:id/items'),
    ])).not.toThrow()
  })

  it('当前注册表无重叠（存量清单过同一守卫）', () => {
    expect(() => assertNoPolicyPathOverlap(platformRoutePolicies)).not.toThrow()
  })

  it('启动对账接入：union assert 同点连带抛重叠错误（重叠先于悬垂/缺登记检查）', () => {
    const router = new Router()
    router.get('/api/x/special', async () => {})
    router.get('/api/x/:id', async () => {})
    // 两条政策都能对上真实路由（悬垂/缺登记不触发）——唯一失败源是重叠守卫
    expect(() => assertPlatformRoutePolicies([router], [
      policy('GET', '/api/x/special'),
      policy('GET', '/api/x/:id'),
    ])).toThrow(/overlap/)
  })
})

describe('路径归一：trailing-slash 不得绕过重叠判定与对账（P2 Task 4）', () => {
  it('重叠判定：/api/x 与 /api/x/ 是同一路由的两种写法 → 抛重叠错', () => {
    const policies: PlatformRoutePolicy[] = [
      { method: 'POST', pathPattern: '/api/x', access: 'authenticated' },
      { method: 'POST', pathPattern: '/api/x/', access: 'super-admin' },
    ]
    expect(() => assertNoPolicyPathOverlap(policies)).toThrow(/overlap/i)
  })

  it('重叠判定：/api/:id 与 /api/:id/ 同为参数尾斜杠 → 抛重叠错', () => {
    const policies: PlatformRoutePolicy[] = [
      { method: 'GET', pathPattern: '/api/:id', access: 'authenticated' },
      { method: 'GET', pathPattern: '/api/:id/', access: 'authenticated' },
    ]
    expect(() => assertNoPolicyPathOverlap(policies)).toThrow(/overlap/i)
  })

  it('启动对账：政策尾斜杠与 Router 层无斜杠互认（归一后不悬垂、不漏登记）', () => {
    const router = new Router()
    router.post('/api/y', () => {})
    const policies: PlatformRoutePolicy[] = [
      { method: 'POST', pathPattern: '/api/y/', access: 'authenticated' },
    ]
    expect(() => assertPlatformRoutePolicies([router], policies)).not.toThrow()
  })

  it('启动对账：政策与真实路由确为不同路径时仍悬垂（归一不吞真差异）', () => {
    const router = new Router()
    router.post('/api/y', () => {})
    const policies: PlatformRoutePolicy[] = [
      { method: 'POST', pathPattern: '/api/z/', access: 'authenticated' },
    ]
    expect(() => assertPlatformRoutePolicies([router], policies)).toThrow(/without matching routes/)
  })
})

describe('高风险域纳管（规格 2026-12-09-critical-retro-batch1-stop-loss 变更 1）', () => {
  // 此前这四个路由器挂在认证之后但不在受管清单里：任何登录用户都能触发合并推送、
  // 任意目录生成与按请求体起进程。
  const highRiskRouters = [orgloopRouter, runtimeVerifyRoutes, skillgovGeneratorRoutes, skillgovStoreRoutes]
  const HIGH_RISK_PREFIXES = ['/api/hermes/orgloop', '/api/hermes/runtime-verify', '/api/skillgov']
  const highRiskPolicies = platformRoutePolicies.filter((policy) =>
    HIGH_RISK_PREFIXES.some((prefix) => policy.pathPattern.startsWith(prefix)))
  const SUPER_ADMIN_WRITES = [
    'POST /api/hermes/orgloop/gate-repair',
    'POST /api/hermes/orgloop/gate-repair/:id/transition',
    'POST /api/hermes/orgloop/merge-run',
    'POST /api/hermes/orgloop/clearance/resolve',
    'POST /api/hermes/orgloop/clearance/waive',
    'PUT /api/hermes/orgloop/key-ledger',
    'POST /api/hermes/runtime-verify/miniprogram',
    'POST /api/hermes/runtime-verify/browser',
    'POST /api/hermes/runtime-verify/service',
    'POST /api/hermes/runtime-verify/evidence-check',
    'POST /api/skillgov/generator/run',
    'POST /api/skillgov/scan',
    'PUT /api/skillgov/role-mappings',
    'POST /api/skillgov/provision/apply',
    'POST /api/skillgov/provision/rollback',
    'PUT /api/skillgov/provision/manifest',
  ]
  const member = { id: 7, username: 'alice', role: 'user', status: 'active', profiles: ['alice'] } as const
  const superAdmin = { id: 1, username: 'root', role: 'super_admin', status: 'active', profiles: ['root'] } as const
  const concrete = (pattern: string): string => pattern.replace(/:[A-Za-z]+/g, 'x1')

  it('四个路由器共 33 条路由全部登记；超管档恰好是 16 条执行与改写类端点', () => {
    expect(highRiskPolicies).toHaveLength(33)
    expect(highRiskPolicies.filter((policy) => policy.access === 'super-admin')
      .map((policy) => `${policy.method} ${policy.pathPattern}`).sort()).toEqual([...SUPER_ADMIN_WRITES].sort())
    // 读面与不改授权对象的留痕面保持登录档，没有被顺手抬成超管
    expect(highRiskPolicies.filter((policy) => policy.access === 'authenticated')).toHaveLength(17)
  })

  it.each(SUPER_ADMIN_WRITES)('普通登录用户调 %s → 403，不进入处理函数', async (key) => {
    const [method, pattern] = key.split(' ') as [string, string]
    const ctx = contextFor(method, concrete(pattern), member)
    const next = await runGuard(highRiskRouters, platformRoutePolicies, ctx)
    expect(next).not.toHaveBeenCalled()
    expect(ctx.status).toBe(403)
  })

  it('未登录调超管档端点 → 401；超管全部放行', async () => {
    for (const key of SUPER_ADMIN_WRITES) {
      const [method, pattern] = key.split(' ') as [string, string]
      const anon = contextFor(method, concrete(pattern))
      expect(await runGuard(highRiskRouters, platformRoutePolicies, anon)).not.toHaveBeenCalled()
      expect(anon.status).toBe(401)
      expect(await runGuard(highRiskRouters, platformRoutePolicies, contextFor(method, concrete(pattern), superAdmin)))
        .toHaveBeenCalledTimes(1)
    }
  })

  it('登录档端点：登录用户放行、未登录 401', async () => {
    for (const policy of highRiskPolicies.filter((item) => item.access === 'authenticated')) {
      const path = concrete(policy.pathPattern)
      expect(await runGuard(highRiskRouters, platformRoutePolicies, contextFor(policy.method, path, member)))
        .toHaveBeenCalledTimes(1)
      const anon = contextFor(policy.method, path)
      expect(await runGuard(highRiskRouters, platformRoutePolicies, anon)).not.toHaveBeenCalled()
      expect(anon.status).toBe(401)
    }
  })

  it('这四个域里日后新增的写路由未登记 → 启动对账失败，请求时即便超管也 403', async () => {
    const rogue = new Router({ prefix: '/api/skillgov' })
    rogue.post('/generator/wipe', async () => {})
    expect(() => assertPlatformRoutePolicies([...managedRouters, rogue], platformRoutePolicies))
      .toThrow('Unregistered write routes: POST /api/skillgov/generator/wipe')
    const ctx = contextFor('POST', '/api/skillgov/generator/wipe', superAdmin)
    expect(await runGuard([rogue], platformRoutePolicies, ctx)).not.toHaveBeenCalled()
    expect(ctx.status).toBe(403)
  })
})
