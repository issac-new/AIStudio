/**
 * zcode 引擎健康面 + 会话投影面（/api/zcode-engine/*）——R4-P1/P2。
 *
 * 挂载：B 类 patch 380 在 packages/server/src/bootstrap/routes.ts
 * `app.use(zcodeEngineRoutes.routes())`，与 ide/git 同款模式。
 *
 * GET  /api/zcode-engine/health —— 引擎进程在线探测（WS open 握手即算在线）。
 *   返回 { ok, online, url, latencyMs }；offline 时 ok=false（HTTP 200，
 *   探测失败是业务常态不是服务错误）。
 *
 * POST /api/zcode-engine/projection/watch    { workspacePath[, sessionId] }
 *   —— 开始投影（sessions-index 必订；sessionId 可选加订 conversation topic）。
 *   引擎离线时返回 503 + reason（词表值）；意图保留，引擎上线后自动重放。
 * POST /api/zcode-engine/projection/unwatch  { workspacePath } —— 停止投影。
 * GET  /api/zcode-engine/projection —— { connected, watching:[...] }。
 *
 * 归属闸（X1）：/mention 与 /checkpoint/recover 是引擎 run 入口，workspacePath 必须
 * 注册于 Studio 会话注册表且对调用方可见（归属模型与残余风险见 workspace-access.ts
 * 头注释），拒绝回 403 + invocation_not_allowed。投影入口 /projection/watch|unwatch
 * 同闸（X1 收口）：watch 会触发引擎连接并把该 workspace 的会话活动投影给调用方，
 * 未注册/不可见的 workspace 同样不得建立/拆除投影。预演入口 /mention/preview 同闸
 * （P-C(a)）：预演暴露派单判定与 pending 槽位信息，不得给未授权 workspace 窥探。
 * /squad/evaluations 为台账只读面：登录校验 + 按调用方可见面过滤 + sessionId 脱敏。
 *
 * 投影事件经 /zcode socket.io 命名空间扇出（projection-socket.ts，patch 398 注册）。
 */
import Router from '@koa/router'
import type { Context } from 'koa'
import { ensureEngineProject, probeZCodeEngine } from '../zcode/engine-bridge'
import { getZcodeProjectionRuntime } from '../zcode/projection-runtime'
import { MentionDispatchService, collectUnitGate, parseMentions, uuidV7Like } from '../zcode/mention-dispatch'
import { appendDispatchOutcome } from '../governance/dispatch-ledger'
import { CHECKPOINT_RECOVERY_MODES, buildRecoveryEnvelopes, isCheckpointRecoveryMode } from '../zcode/checkpoint-options'
import { ControlBaseUnavailableError, createEngineSession, fetchControlBase, sendCasCommand, type ControlBase } from '../zcode/cas-command'
import { canUseWorkspace, type WorkspaceCaller } from '../zcode/workspace-access'
import { loadUpstreamModule } from '../lib/upstream'
import { fail } from '../lib/http'

const router = new Router({ prefix: '/api/zcode-engine' })
const CHECKPOINT_MODES_JOIN = CHECKPOINT_RECOVERY_MODES.join('/')

/** X1 归属闸（引擎 run / 编排 run 入口共用）：拒绝时已写 403 + invocation_not_allowed，调用侧直接 return。 */
export function workspaceAccessDenied(ctx: Context, workspacePath: string): boolean {
  const caller = (ctx.state as { user?: WorkspaceCaller } | undefined)?.user
  if (canUseWorkspace(caller, workspacePath)) return false
  fail(ctx, 403, 'workspace 未注册或当前用户无权访问', { extra: { reason: 'invocation_not_allowed', detail: 'workspace 未注册或当前用户无权访问' } })
  return true
}

/** 调用方身份（上游 requireUserJwt 写入；未启用鉴权的部署为 undefined）。 */
function callerOf(ctx: { state?: unknown }): WorkspaceCaller | undefined {
  return (ctx.state as { user?: WorkspaceCaller } | undefined)?.user
}

/**
 * 登录校验用鉴权状态探测：启用鉴权的部署，ctx.state.user 缺席即未登录 → 拒；
 * 未启用鉴权（单用户部署）放行（fleet.ts / workspace-access.ts 先例）。
 * 测试注入 stub（上游 lazy require 在测试链不可达时按未启用处理）。
 */
let testAuthEnabled: (() => Promise<boolean>) | null = null

export function setAuthEnabledProbeForTests(fn: (() => Promise<boolean>) | null): void {
  testAuthEnabled = fn
}

/** 鉴权状态探测：本控制器登录校验用；导出供同进程其余控制器复用（收件箱的身份绑定）。 */
export async function isAuthEnabled(): Promise<boolean> {
  if (testAuthEnabled) return testAuthEnabled()
  try {
    // 字面量 require 供构建期打包；开发态由 lib/upstream 先按解析序取当前检出的树，字面量排其后（见该模块头注）。
    const auth = loadUpstreamModule(
      () => require('../../../../upstream/hermes-studio/packages/server/src/modules/studio/public/auth'),
      'hermes-studio', 'packages', 'server', 'src', 'modules', 'studio', 'public', 'auth',
    ) as {
      isAuthEnabled?: () => Promise<boolean>
    }
    return typeof auth.isAuthEnabled === 'function' ? await auth.isAuthEnabled() : false
  } catch {
    return false
  }
}

let dispatchSingleton: MentionDispatchService | null = null
/** 测试注入口：替换引擎端口（column-automation 用桩不连真引擎）；置 null 恢复默认。 */
let dispatchEngineFactoryForTests: (() => {
  probe: () => Promise<boolean>
  createSession: (p: { workspacePath: string; config?: { mode?: string }; projectId?: string }) => Promise<{ session: { sessionId: string } }>
  sendCommand: (p: { workspacePath: string; envelope: Record<string, unknown> }) => Promise<{ status: string; reasonCode?: string }>
}) | null = null
export function setDispatchEngineFactoryForTests(factory: typeof dispatchEngineFactoryForTests): void {
  dispatchEngineFactoryForTests = factory
  dispatchSingleton = null
}

/**
 * 派单服务单例：引擎面经投影 runtime（ensureConnected + 桥上调用）。
 * 共享 getter（P-A(b)）：列编排（column-dispatch）与 /mention REST 必须共用这一实例
 * ——pending 槽是实例级状态，各建实例会同 (workspace,zcode) 双槽并存双跑。
 */
export function getMentionDispatch(): MentionDispatchService {
  if (dispatchSingleton) return dispatchSingleton
  const runtime = getZcodeProjectionRuntime()
  const enginePort = (dispatchEngineFactoryForTests?.() ?? {
    probe: () => probeZCodeEngine(),
    // N34-2：独立形态引擎要求会话属于已登记项目——先按工作区登记（幂等复用），再经 4.0 建会话
    // 命令带项目标识建会话（旧远程过程调用方法建出的会话无法执行回合，见 cas-command.ts）。
    createSession: (p: { workspacePath: string; config?: { mode?: string } }) => runtime.withBridge(async (bridge) => {
      const projectId = await ensureEngineProject(bridge.project, p.workspacePath)
      const sessionId = await createEngineSession(bridge.agent, {
        workspacePath: p.workspacePath, projectId, clientId: bridge.clientId, commandId: uuidV7Like(),
        ...(p.config ? { config: p.config } : {}),
      })
      return { session: { sessionId } }
    }),
    // 连接作用域（clientMismatch 根治，2026-11-25 隔离引擎实测）：引擎对 terminal-client 连接要求
    // 每条命令的 envelope.clientId 等于握手登记的桥接 clientId（zcodeAgentConnectionScope.ts
    // sendConversationCommandV4 → fault.command.clientMismatch）。派单服务内部带的是自己的业务标识，
    // 发送前在此归一——不归一时真实引擎一律拒收（建会话能成功、发文本必被拒）。
    sendCommand: (p: { workspacePath: string; envelope: Record<string, unknown> }) => runtime.withBridge(async (bridge) =>
      bridge.agent.sendConversationCommandV4({ workspacePath: p.workspacePath, envelope: { ...p.envelope, clientId: bridge.clientId } })),
  })
  dispatchSingleton = new MentionDispatchService({
    engine: enginePort,
    clientId: 'swarmstudio-mention-bus',
    knownAgents: ['zcode', ...(('' + (process.env.ZCODE_MENTION_AGENTS ?? '')).split(',').filter(Boolean))],
    deferredAgents: ['claude-code', 'codex', 'pi', 'grok', 'dsh', 'opencode', 'mimo'],
    // 4A 治理层第三期：派发结果台账（fail-soft 留痕，消费关系/dispatch.successRate 信号面）。
    // column 派发经同一单例，会先落 kind=mention 通用条目、再由 column-dispatch 落归因更细
    // 的 kind=column 条目（同 commandId，统计去重优先 column）。
    onOutcome: (o) => appendDispatchOutcome({
      kind: 'mention', target: o.target, mentionKind: o.mentionKind, reason: o.reason,
      commandId: o.commandId, sessionId: o.sessionId, workspaceId: o.workspaceId,
      ...(o.taskId ? { taskId: o.taskId } : {}),
      detail: o.detail?.slice(0, 200),
    }),
  })
  return dispatchSingleton
}

/** 测试用：丢弃单例（pending 槽状态随实例重置）。 */
export function resetMentionDispatchForTests(): void {
  dispatchSingleton = null
}

router.get('/health', async (ctx) => {
  const startedAt = Date.now()
  const online = await probeZCodeEngine()
  ctx.body = {
    ok: online,
    online,
    url: 'ws://127.0.0.1:3030/ws',
    latencyMs: Date.now() - startedAt,
  }
})

router.post('/projection/watch', async (ctx) => {
  const { workspacePath, sessionId } = (ctx.request.body ?? {}) as { workspacePath?: string; sessionId?: string }
  if (typeof workspacePath !== 'string' || workspacePath.length === 0) {
    fail(ctx, 400, 'workspacePath 必填', { extra: { reason: 'target_unavailable', detail: 'workspacePath 必填' } })
    return
  }
  // X1 归属闸：watch 即把该 workspace 的会话活动投影给调用方（并触发引擎连接），
  // 未注册/不可见的 workspace 不得建立投影。
  if (workspaceAccessDenied(ctx, workspacePath)) return
  const runtime = getZcodeProjectionRuntime()
  try {
    // 先 watchWorkspace 再 watchSession（对齐 /mention 路径顺序）：watchSession 要求
    // workspace 已 watch，带 sessionId 直调首调必失败。
    await runtime.watchWorkspace(workspacePath)
    if (typeof sessionId === 'string' && sessionId.length > 0) {
      await runtime.watchSession(workspacePath, sessionId)
    }
    ctx.body = { ok: true, connected: runtime.connected, watching: runtime.watching }
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err)
    fail(ctx, 503, detail, {
      extra: {
        reason: /handshake|protocolVersion/i.test(detail) ? 'handshake_failed' : 'engine_unreachable',
        detail,
        // retained 按实际意图状态回报（意图已登记才保留、引擎上线后重放），不再无条件 true。
        retained: runtime.hasWatchIntent(workspacePath),
        watching: runtime.watching,
      },
    })
  }
})

router.post('/projection/unwatch', async (ctx) => {
  const { workspacePath } = (ctx.request.body ?? {}) as { workspacePath?: string }
  if (typeof workspacePath !== 'string' || workspacePath.length === 0) {
    fail(ctx, 400, 'workspacePath 必填', { extra: { reason: 'target_unavailable', detail: 'workspacePath 必填' } })
    return
  }
  // X1 归属闸：拆除投影同判据（与 watch 对称——不可见的 workspace 调用方本就不该持有投影意图）。
  if (workspaceAccessDenied(ctx, workspacePath)) return
  const runtime = getZcodeProjectionRuntime()
  await runtime.unwatch(workspacePath)
  ctx.body = { ok: true, watching: runtime.watching }
})

router.post('/mention', async (ctx) => {
  const { workspacePath, text, taskId } = (ctx.request.body ?? {}) as { workspacePath?: string; text?: string; taskId?: string }
  if (typeof workspacePath !== 'string' || workspacePath.length === 0 || typeof text !== 'string' || text.length === 0) {
    fail(ctx, 400, 'workspacePath 与 text 必填', { extra: { reason: 'target_unavailable', detail: 'workspacePath 与 text 必填' } })
    return
  }
  // X1 归属闸：派单即引擎 run，未注册/不可见的 workspace 不得触发。
  if (workspaceAccessDenied(ctx, workspacePath)) return
  const runtime = getZcodeProjectionRuntime()
  const service = getMentionDispatch()
  // 自触发抑制 per-request 取发起者（P-C(d)）：从 ctx.state.user 取，构造器字段废弃。
  const outcomes = await service.dispatch({ origin: 'human', workspacePath, text, mentionAuthor: callerOf(ctx)?.username, ...(typeof taskId === 'string' && taskId ? { taskId } : {}) })
  // run 可追溯：成功派发的会话立即挂上投影（conversation topic → /zcode 房间）。
  for (const o of outcomes) {
    if (o.reason === 'queued' && o.sessionId) {
      try {
        await runtime.watchWorkspace(workspacePath).catch(() => undefined)
        await runtime.watchSession(workspacePath, o.sessionId).catch(() => undefined)
      } catch { /* 投影失败不回滚派单；outcome 已携带 sessionId/commandId 可追溯 */ }
    }
  }
  ctx.body = { ok: outcomes.every((o) => o.reason === 'queued' || o.reason === 'coalesced' || o.reason === 'deferred'), outcomes, pending: service.pendingSnapshot() }
})

router.get('/rows', async (ctx) => {
  const { workspacePath, sessionId } = ctx.query as { workspacePath?: string; sessionId?: string }
  if (typeof workspacePath !== 'string' || typeof sessionId !== 'string' || !workspacePath || !sessionId) {
    fail(ctx, 400, 'workspacePath/sessionId 必填', { extra: { reason: 'target_unavailable', detail: 'workspacePath/sessionId 必填' } })
    return
  }
  if (workspaceAccessDenied(ctx, workspacePath)) return
  const runtime = getZcodeProjectionRuntime()
  const rows = runtime.listRows(workspacePath, sessionId)
  ctx.body = { ok: true, sessionId, count: rows.length, rows }
})

// ── workflow 查询面（workflow 集成轮；全 GET 只读——新文件非 GET 404 坑不适用，
// 本文件既有 koa-router 注册链）──
// 锚点 upstream/zcode zcodeAgentService conversationWorkflowRunsV4:5322 /
// conversationWorkflowRunEventsV4:5307 / listSavedWorkflows:3938 /
// listSavedWorkflowRuns:3974。引擎离线 → 503 engine_unreachable（/projection/watch 同款词表）。

/** query 数值钳制：非有限正数取缺省。 */
function positiveIntParam(raw: unknown, fallback?: number): number | undefined {
  const n = Number(raw)
  if (!Number.isFinite(n) || n <= 0) return fallback
  return Math.min(Math.floor(n), 200)
}

router.get('/workflow/runs', async (ctx) => {
  const { workspacePath, sessionId } = ctx.query as { workspacePath?: string; sessionId?: string }
  if (typeof workspacePath !== 'string' || typeof sessionId !== 'string' || !workspacePath || !sessionId) {
    fail(ctx, 400, 'workspacePath/sessionId 必填', { extra: { reason: 'target_unavailable', detail: 'workspacePath/sessionId 必填' } })
    return
  }
  if (workspaceAccessDenied(ctx, workspacePath)) return
  const limit = positiveIntParam(ctx.query.limit, 50)
  try {
    const runtime = getZcodeProjectionRuntime()
    const result = await runtime.withAgent((agent) => agent.conversationWorkflowRunsV4({ workspacePath, sessionId, limit }))
    ctx.body = { ok: true, sessionId, ...result }
  } catch (err) {
    const detail = err instanceof Error ? err.message.slice(0, 300) : String(err)
    fail(ctx, 503, detail, { extra: { reason: 'engine_unreachable', detail } })
  }
})

router.get('/workflow/run-events', async (ctx) => {
  const { workspacePath, sessionId, runId } = ctx.query as { workspacePath?: string; sessionId?: string; runId?: string }
  if (typeof workspacePath !== 'string' || typeof sessionId !== 'string' || typeof runId !== 'string' || !workspacePath || !sessionId || !runId) {
    fail(ctx, 400, 'workspacePath/sessionId/runId 必填', { extra: { reason: 'target_unavailable', detail: 'workspacePath/sessionId/runId 必填' } })
    return
  }
  if (workspaceAccessDenied(ctx, workspacePath)) return
  const afterSequence = Number.isFinite(Number(ctx.query.afterSequence)) && Number(ctx.query.afterSequence) >= 0
    ? Math.floor(Number(ctx.query.afterSequence))
    : undefined
  const limit = positiveIntParam(ctx.query.limit, 100)
  try {
    const runtime = getZcodeProjectionRuntime()
    const result = await runtime.withAgent((agent) => agent.conversationWorkflowRunEventsV4({ workspacePath, sessionId, runId, afterSequence, limit }))
    ctx.body = { ok: true, sessionId, runId, ...result }
  } catch (err) {
    const detail = err instanceof Error ? err.message.slice(0, 300) : String(err)
    fail(ctx, 503, detail, { extra: { reason: 'engine_unreachable', detail } })
  }
})

router.get('/workflow/saved', async (ctx) => {
  const { workspacePath, scope } = ctx.query as { workspacePath?: string; scope?: string }
  if (typeof workspacePath !== 'string' || !workspacePath) {
    fail(ctx, 400, 'workspacePath 必填', { extra: { reason: 'target_unavailable', detail: 'workspacePath 必填' } })
    return
  }
  if (workspaceAccessDenied(ctx, workspacePath)) return
  if (scope !== undefined && scope !== 'project' && scope !== 'global') {
    fail(ctx, 400, 'scope 仅 project/global', { extra: { reason: 'target_unavailable', detail: 'scope 仅 project/global' } })
    return
  }
  try {
    const runtime = getZcodeProjectionRuntime()
    const result = await runtime.withAgent((agent) => agent.listSavedWorkflows({ workspacePath, ...(scope ? { scope } : {}) }))
    ctx.body = { ok: true, ...result }
  } catch (err) {
    const detail = err instanceof Error ? err.message.slice(0, 300) : String(err)
    fail(ctx, 503, detail, { extra: { reason: 'engine_unreachable', detail } })
  }
})

router.get('/workflow/saved-runs', async (ctx) => {
  const { workspacePath, name, scope } = ctx.query as { workspacePath?: string; name?: string; scope?: string }
  if (typeof workspacePath !== 'string' || !workspacePath) {
    fail(ctx, 400, 'workspacePath 必填', { extra: { reason: 'target_unavailable', detail: 'workspacePath 必填' } })
    return
  }
  if (workspaceAccessDenied(ctx, workspacePath)) return
  if (scope !== undefined && scope !== 'project' && scope !== 'global') {
    fail(ctx, 400, 'scope 仅 project/global', { extra: { reason: 'target_unavailable', detail: 'scope 仅 project/global' } })
    return
  }
  const limit = positiveIntParam(ctx.query.limit, 20) ?? 20
  try {
    const runtime = getZcodeProjectionRuntime()
    const result = await runtime.withAgent((agent) => agent.listSavedWorkflowRuns({ workspacePath, ...(name ? { name } : {}), limit, ...(scope ? { scope } : {}) }))
    ctx.body = { ok: true, ...result }
  } catch (err) {
    const detail = err instanceof Error ? err.message.slice(0, 300) : String(err)
    fail(ctx, 503, detail, { extra: { reason: 'engine_unreachable', detail } })
  }
})

// fork：对稳定 assistant 行分叉（zcode v4 原生 forkAssistant——fork.ts StableForkTarget
// 的命令面；rowId/entityId 来自 /rows 行缓存锚点）。
router.post('/fork', async (ctx) => {
  const body = (ctx.request.body ?? {}) as Record<string, unknown>
  const { workspacePath, sessionId, rowId, entityId } = body
  if (typeof workspacePath !== 'string' || typeof sessionId !== 'string'
      || typeof rowId !== 'number' || typeof entityId !== 'string') {
    fail(ctx, 400, 'workspacePath/sessionId/rowId/entityId 必填', { extra: { reason: 'target_unavailable', detail: 'workspacePath/sessionId/rowId/entityId 必填' } })
    return
  }
  if (workspaceAccessDenied(ctx, workspacePath)) return
  const runtime = getZcodeProjectionRuntime()
  // forkAssistant 是引擎的比对基线命令（N34-1）：baseRevision/baseLogEpoch 取自引擎只读查询，
  // 引擎回「基线已旧」时由 sendCasCommand 重取重发（commandId 重试不变）。
  const commandId = `${Date.now()}-fork-${rowId}`
  try {
    // clientId 用桥接持久化标识（连接作用域校验，见 sendCommand 端口注释）——
    // 此前的写死标识 'swarmstudio-ide' 会被真实引擎拒 fault.command.clientMismatch。
    const r = await runtime.withBridge((bridge) => sendCasCommand(bridge.agent, {
      workspacePath, sessionId,
      build: (base) => ({
        commandId,
        clientId: bridge.clientId,
        sessionId,
        type: 'forkAssistant',
        issuedAt: Date.now(),
        baseRevision: base.revision,
        baseLogEpoch: base.logEpoch,
        payload: { target: { rowId, entityId } },
      }),
    }))
    ctx.body = { ok: r?.status === 'accepted', status: r?.status ?? 'unknown', reasonCode: r?.reasonCode }
  } catch (err) {
    if (err instanceof ControlBaseUnavailableError) {
      fail(ctx, 409, err.message, { extra: { reason: err.reason, reasonCode: err.reason, detail: err.message } })
      return
    }
    const detail = err instanceof Error ? err.message : String(err)
    fail(ctx, 503, detail, { extra: { reason: 'engine_unreachable', detail } })
  }
})

router.post('/checkpoint/recover', async (ctx) => {
  const body = (ctx.request.body ?? {}) as Record<string, unknown>
  const { mode, workspacePath, sessionId, rowId, entityId, originalQueryText } = body as Record<string, unknown>
  if (typeof workspacePath !== 'string' || typeof sessionId !== 'string'
      || typeof rowId !== 'number' || typeof entityId !== 'string') {
    fail(ctx, 400, 'workspacePath/sessionId/rowId/entityId 必填', { extra: { reason: 'target_unavailable', detail: 'workspacePath/sessionId/rowId/entityId 必填' } })
    return
  }
  if (!isCheckpointRecoveryMode(mode)) {
    const detail = `mode 须为四档之一（${CHECKPOINT_MODES_JOIN}）`
    fail(ctx, 400, detail, { extra: { reason: 'target_unavailable', detail } })
    return
  }
  // X1 归属闸：checkpoint 恢复即向引擎发命令，未注册/不可见的 workspace 不得触发。
  if (workspaceAccessDenied(ctx, workspacePath)) return
  const runtime = getZcodeProjectionRuntime()
  // 比对基线（N34-1）：editUserQuery/applyFileRewind 必须带会话当前的修订号与日志纪元。
  // 先取基线；取不到即明确失败，不发必被引擎拒的信封（引擎不可达归 503 词表值）。
  let base: ControlBase
  let bridgeClientId: string
  try {
    // 基线与 clientId 同一次桥接取（连接作用域校验：命令 clientId 必须等于握手登记值）。
    const got = await runtime.withBridge(async (bridge) => ({
      base: await fetchControlBase(bridge.agent, workspacePath, sessionId),
      clientId: bridge.clientId,
    }))
    base = got.base
    bridgeClientId = got.clientId
  } catch (err) {
    if (err instanceof ControlBaseUnavailableError) {
      fail(ctx, 409, err.message, { extra: { reason: err.reason, reasonCode: err.reason, detail: err.message } })
      return
    }
    const detail = err instanceof Error ? err.message : String(err)
    fail(ctx, 503, detail, { extra: { reason: /handshake/i.test(detail) ? 'handshake_failed' : 'engine_unreachable', detail } })
    return
  }
  const envelopes = buildRecoveryEnvelopes(mode, {
    workspacePath, sessionId, rowId, entityId,
    clientId: bridgeClientId,
    originalQueryText: typeof originalQueryText === 'string' ? originalQueryText : undefined,
    baseRevision: base.revision,
    baseLogEpoch: base.logEpoch,
  }, Date.now())
  // 逐条 try、逐条回报（S8）：summarize 档两条命令可能一条已生效一条失败，一条失败即
  // 503 会让调用方整单重试（双写）；逐条 rejected 也不能谎报 ok:true。ok 由全部命令推导。
  const commands: Array<{ commandId: string; type: string; status?: string; reasonCode?: string; ok: boolean; detail?: string; transportError?: boolean }> = []
  for (const envelope of envelopes) {
    try {
      // 带基线的信封经 sendCasCommand 发送（基线已旧时重取重发）；摘要指令不带基线，直发。
      const r = envelope.baseRevision === undefined
        ? await runtime.withAgent((agent) => agent.sendConversationCommandV4({ workspacePath, envelope: envelope as unknown as Record<string, unknown> }))
        : await runtime.withAgent((agent) => sendCasCommand(agent, {
          workspacePath, sessionId, base,
          build: (b) => ({ ...envelope, baseRevision: b.revision, baseLogEpoch: b.logEpoch }),
        }))
      const accepted = !r.status || r.status === 'accepted' || r.status === 'ok'
      commands.push({ commandId: envelope.commandId, type: envelope.type, status: r.status, reasonCode: r.reasonCode, ok: accepted })
    } catch (err) {
      // transportError：调用链本身失败（引擎不可达/超时），区别于引擎回 rejected 的业务拒绝
      commands.push({ commandId: envelope.commandId, type: envelope.type, ok: false, transportError: true, detail: err instanceof Error ? err.message : String(err) })
    }
  }
  const landed = commands.filter((c) => c.ok).length
  const ok = landed === commands.length
  if (ok) {
    ctx.body = { ok: true, mode, commands }
    return
  }
  // 部分成功（已有命令生效）回 200 + partial:true，防止调用方按 503 整单重试双写；
  // 全部失败且均为传输层错误才 503（重试安全，什么都没生效）。
  const firstFailure = commands.find((c) => !c.ok)
  const transportDown = commands.every((c) => c.ok || c.transportError === true)
  ctx.status = landed === 0 && transportDown ? 503 : 200
  ctx.body = {
    ok: false,
    partial: landed > 0,
    landed,
    total: commands.length,
    mode,
    commands,
    reason: ctx.status === 503
      ? (/handshake/i.test(firstFailure?.detail ?? '') ? 'handshake_failed' : 'engine_unreachable')
      : 'command_rejected',
    detail: firstFailure?.detail,
  }
})

router.post('/mention/preview', async (ctx) => {
  // 分派预演（multica WillEnqueueRun 语义，矩阵 §3.5 P1）：预测会不会起跑、为谁跑。
  const body = (ctx.request.body ?? {}) as Record<string, unknown>
  const { workspacePath, text } = body as Record<string, unknown>
  if (typeof workspacePath !== 'string' || !workspacePath || typeof text !== 'string' || !text) {
    fail(ctx, 400, 'workspacePath 与 text 必填', { extra: { detail: 'workspacePath 与 text 必填' } })
    return
  }
  // X1 归属闸（P-C(a)）：与 /mention 同闸——未注册/不可见的 workspace 不得窥探派单判定。
  if (workspaceAccessDenied(ctx, workspacePath)) return
  const service = getMentionDispatch()
  const { willEnqueueRun } = await import('../zcode/will-enqueue')
  // 可达性事实用真实探测（与写路径同源：引擎离线如实回 runtime_offline，不再硬编码在线）；
  // 判定事实走服务只读快照 planFacts()（P-A(d)），不再反射私有字段。
  // 预演没有任务上下文（能力读数不评），但派单门必须评：否则预演显示「将起跑」而
  // 写路径被门拦（预演/写路径同源语义，数字员工批一 Task 4 对「预演控制器不改」的修正）。
  const engineOnline = await probeZCodeEngine().catch(() => false)
  const previews = willEnqueueRun(text, workspacePath, {
    ...service.planFacts({ unitGate: collectUnitGate(parseMentions(text)) }),
    mentionAuthor: callerOf(ctx)?.username, // 与写路径同源的 per-request 发起者（P-C(d)）
    engineOnline,
  })
  ctx.body = { ok: true, previews }
})

router.post('/queue/enqueue', async (ctx) => {
  // GOAL-05 让位队列（minimax 矩阵 §3.4 P1）：自治项遇用户消息让位，轮空恢复。
  const body = (ctx.request.body ?? {}) as Record<string, unknown>
  const { itemId, workspacePath, origin, text, source } = body as Record<string, unknown>
  if (typeof itemId !== 'string' || !itemId || typeof workspacePath !== 'string' || !workspacePath
      || (origin !== 'user' && origin !== 'autonomy') || typeof text !== 'string' || !text) {
    fail(ctx, 400, 'itemId/workspacePath/origin(user|autonomy)/text 必填', { extra: { detail: 'itemId/workspacePath/origin(user|autonomy)/text 必填' } })
    return
  }
  const { enqueue } = await import('../zcode/dispatch-queue')
  const result = enqueue({ itemId, workspacePath, origin, text, at: Date.now(), state: 'pending', source: typeof source === 'string' ? source : undefined })
  ctx.body = { ok: true, ...result }
})

router.post('/queue/yield', async (ctx) => {
  const body = (ctx.request.body ?? {}) as Record<string, unknown>
  const { workspacePath } = body as Record<string, unknown>
  if (typeof workspacePath !== 'string' || !workspacePath) {
    fail(ctx, 400, 'workspacePath 必填', { extra: { detail: 'workspacePath 必填' } })
    return
  }
  const { yieldToUser } = await import('../zcode/dispatch-queue')
  ctx.body = { ok: true, yielded: yieldToUser(workspacePath) }
})

router.post('/queue/drain', async (ctx) => {
  const body = (ctx.request.body ?? {}) as Record<string, unknown>
  const { workspacePath } = body as Record<string, unknown>
  if (typeof workspacePath !== 'string' || !workspacePath) {
    fail(ctx, 400, 'workspacePath 必填', { extra: { detail: 'workspacePath 必填' } })
    return
  }
  const dq = await import('../zcode/dispatch-queue')
  ctx.body = { ok: true, restored: dq.restoreYielded(workspacePath), next: dq.dequeueNext(workspacePath) }
})

router.get('/queue/:workspacePath', async (ctx) => {
  const { queueView } = await import('../zcode/dispatch-queue')
  ctx.body = { ok: true, queue: queueView(ctx.params.workspacePath) }
})

// ── 遗留清单 L8：多源会话导入（#22）——解析预览端点 ──
// 三源（codex/kimi/claude）JSONL → session-importer 归一化行+坏行计数；
// 写入面（引擎 importSession RPC）见 zcode-patches 草稿，未开前导入按钮如实报错。
router.get('/import/history-preview', async (ctx) => {
  const { source, ref } = ctx.query as { source?: string; ref?: string }
  if (source !== 'codex' && source !== 'kimi' && source !== 'claude') {
    fail(ctx, 400, 'source ∈ codex|kimi|claude', { extra: { detail: 'source ∈ codex|kimi|claude' } })
    return
  }
  if (typeof ref !== 'string' || !ref) {
    fail(ctx, 400, 'ref 必填（JSONL 文件服务器路径）', { extra: { detail: 'ref 必填（JSONL 文件服务器路径）' } })
    return
  }
  // 只读服务器本地文件（导入方上传落盘后的路径；无上传面时 curl/CLI 供路径）。
  const { readFileSync } = await import('fs')
  const { resolve } = await import('path')
  const filePath = resolve(ref)
  let lines: string[]
  try {
    lines = readFileSync(filePath, 'utf8').split('\n').filter((l) => l.trim())
  } catch (err) {
    const detail = `读取失败：${err instanceof Error ? err.message.slice(0, 200) : String(err)}`
    fail(ctx, 404, detail, { extra: { detail } })
    return
  }
  const { parseSessionHistory } = await import('../importer/session-importer')
  const parsed = parseSessionHistory(source, filePath, lines)
  ctx.body = {
    ok: true,
    source,
    sourceId: parsed.sourceId,
    rowCount: parsed.rows.length,
    skippedRows: parsed.skippedRows,
    preview: parsed.rows.slice(0, 20).map((r) => ({ role: r.role, text: r.text.slice(0, 120), at: r.at })),
  }
})

// 写入端点（#22 收口）：引擎 importSessionV4（zcode-patch 002）真写入——
// 读取 JSONL→session-importer 解析→归一化行经桥 RPC 写 imported 会话。
// 引擎进程未载入 002 补丁时（旧引擎进程）→ 503 如实（重启引擎窗口后生效）。
router.post('/import/history', async (ctx) => {
  const body = (ctx.request.body ?? {}) as { workspacePath?: unknown; source?: unknown; ref?: unknown }
  const workspacePath = typeof body.workspacePath === 'string' ? body.workspacePath : ''
  const source = body.source
  const ref = typeof body.ref === 'string' ? body.ref : ''
  if (!workspacePath || (source !== 'codex' && source !== 'kimi' && source !== 'claude') || !ref) {
    fail(ctx, 400, 'workspacePath/source(codex|kimi|claude)/ref 必填', { extra: { detail: 'workspacePath/source(codex|kimi|claude)/ref 必填' } })
    return
  }
  if (workspaceAccessDenied(ctx, workspacePath)) return
  const { readFileSync } = await import('fs')
  const { resolve } = await import('path')
  let lines: string[]
  try {
    lines = readFileSync(resolve(ref), 'utf8').split('\n').filter((l) => l.trim())
  } catch (err) {
    const detail = `读取失败：${err instanceof Error ? err.message.slice(0, 200) : String(err)}`
    fail(ctx, 404, detail, { extra: { detail } })
    return
  }
  const { parseSessionHistory } = await import('../importer/session-importer')
  const parsed = parseSessionHistory(source, resolve(ref), lines)
  if (!parsed.rows.length) {
    fail(ctx, 422, '无可导入行（全部坏行）', { extra: { detail: '无可导入行（全部坏行）' } })
    return
  }
  try {
    const runtime = getZcodeProjectionRuntime()
    // 词表转换：session-importer 用 'claude'（源格式名）→ 引擎 migrationSource 用 'claudeCode'。
    const engineSource = source === 'claude' ? 'claudeCode' as const : source
    const result = await runtime.withAgent((agent) => agent.importSessionV4({
      workspacePath, source: engineSource, sourceId: parsed.sourceId,
      rows: parsed.rows.map((r) => ({ role: r.role, text: r.text, at: r.at })),
    }))
    ctx.body = { ok: true, ...result, skippedRows: parsed.skippedRows }
  } catch (err) {
    const detail = err instanceof Error ? err.message.slice(0, 300) : String(err)
    const message = `引擎写入面失败（旧引擎进程未载 zcode-patch 002 时重启引擎后生效）：${detail}`
    fail(ctx, 503, message, {
      extra: { reason: /method|unknown|no such|not a function/i.test(detail) ? 'engine_rpc_not_loaded' : 'engine_unreachable', detail: message },
    })
  }
})

router.get('/squad/roster', async (ctx) => {
  // 名册树数据面（吸收第一批 B5，routa 名册树视图）：squads 定义（leader+members）。
  // 登录校验同 /squad/evaluations；delegateCounts 由客户端从 subagentStreams 聚合。
  const caller = callerOf(ctx)
  if (!caller && (await isAuthEnabled())) {
    fail(ctx, 401, '未登录', { extra: { reason: 'invocation_not_allowed', detail: '未登录' } })
    return
  }
  const { loadSquads } = await import('../zcode/squad-protocol')
  ctx.body = { ok: true, squads: loadSquads() }
})

router.get('/squad/evaluations', async (ctx) => {
  const caller = callerOf(ctx)
  // 登录校验（P-C(a)）：启用鉴权的部署，未登录（ctx.state.user 缺席）不得读台账；
  // 未启用鉴权的单用户部署放行（fleet.ts / workspace-access.ts 先例）。
  if (!caller && (await isAuthEnabled())) {
    fail(ctx, 401, '未登录', { extra: { reason: 'invocation_not_allowed', detail: '未登录' } })
    return
  }
  const { listEvaluations, maskSessionId } = await import('../zcode/squad-protocol')
  const squad = typeof ctx.query.squad === 'string' && ctx.query.squad ? ctx.query.squad : undefined
  // 可见面过滤（P-C(a)）：只回调用方有权工作区的记录，不泄漏全租户数据；无归属面的
  // 旧记录对登录用户不外泄（fail-closed）。sessionId 一律脱敏，不给全量引用。
  const rows = listEvaluations(squad).filter((e) => {
    if (!caller || caller.role === 'super_admin') return true
    if (!e.workspacePath) return false
    return canUseWorkspace(caller, e.workspacePath)
  })
  ctx.body = {
    ok: true,
    evaluations: rows.map((e) => ({
      ...e,
      placeholder: e.verdict === 'pending', // 占位/实评区分（P-B(a)）
      sessionId: e.sessionId ? maskSessionId(e.sessionId) : undefined,
    })),
  }
})

router.get('/projection', async (ctx) => {
  const runtime = getZcodeProjectionRuntime()
  ctx.body = { connected: runtime.connected, watching: runtime.watching }
})

export const zcodeEngineRoutes = router
