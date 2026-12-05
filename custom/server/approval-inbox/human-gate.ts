// custom/server/approval-inbox/human-gate.ts
// HumanGate 发布批准前置请求：store 是审批权威，审计/事件只是可告警投影。
// 任务 grant 在同一 store 上以 additive scope 扩展；既有 runId/cardId 发布接口不变。
import Router from '@koa/router'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync, appendFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { appendApprovalLog } from './approval-log'
import {
  computeTaskRevision, decisionTierForTask, normalizeDecisionBoard,
  type DecisionGrant, type DecisionTask, type DecisionTier,
} from './decision-grant'
import type { PendingItem } from './pending-controller'
import { atomicWriteJson } from '../lib/fs-store'
import { hermesHome } from '../lib/paths'
import { fail } from '../lib/http'

export interface AuthenticatedActor {
  id: string
  username: string
  role: string
}

interface ActorContext {
  state?: unknown
  status?: number
  body?: unknown
}

/**
 * 需要人责证据的写入口只信上游认证的 ctx.state.user。
 * 显式无鉴权单机部署以 AISTUDIO_LOCAL_OPERATOR 提供本机操作者；不编造 anonymous/studio-ui。
 */
export function requireAuthenticatedActor(ctx: ActorContext): AuthenticatedActor {
  const user = (ctx.state as {
    user?: { id?: unknown; username?: unknown; role?: unknown } | undefined
  } | undefined)?.user
  const username = typeof user?.username === 'string'
    ? user.username.trim()
    : typeof user?.id === 'string' ? user.id.trim() : ''
  if (user && username) {
    return {
      id: typeof user.id === 'string' && user.id.trim() ? user.id.trim() : username,
      username,
      role: typeof user.role === 'string' && user.role.trim() ? user.role.trim() : 'user',
    }
  }
  const local = process.env.AISTUDIO_LOCAL_OPERATOR?.trim()
  if (local) return { id: local, username: local, role: 'local_operator' }
  const error = new Error('关键决策需要认证用户；显式单机部署须设置 AISTUDIO_LOCAL_OPERATOR') as Error & {
    status?: number
    code?: string
  }
  error.status = 401
  error.code = 'authenticated_actor_required'
  throw error
}

/** 认证操作者；取不到时已写好 401 并返回 null（供需要人责证据的路由共用同一取法）。 */
export function actorOrReply(ctx: ActorContext): AuthenticatedActor | null {
  try {
    return requireAuthenticatedActor(ctx)
  } catch (error) {
    const e = error as Error & { status?: number; code?: string }
    ctx.status = e.status ?? 401
    ctx.body = { ok: false, code: e.code ?? 'authenticated_actor_required', detail: e.message }
    return null
  }
}

/** 审批规则策略版本（2026-10-31 A+B 批）：由编排域递增，这里只读部署侧钉版本；
 *  缺省 0 与旧 grant 兼容，不引入跨域 import。 */
function approvalPolicyVersion(env: NodeJS.ProcessEnv): number {
  const pinned = (env.ORCHESTRATOR_POLICY_APPROVAL_RULES_VERSION ?? '').trim()
  const n = Number(pinned)
  return pinned && Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0
}

export interface HumanGateRequest {
  id: string                       // hgate:<runId>:<cardId>
  runId: string
  cardId: string
  title: string
  detail?: string
  requestedBy: string
  createdAt: number
  status: 'pending' | 'approved' | 'rejected'
  decidedBy?: string
  decidedAt?: number
  note?: string
  /** 仅本次裁决响应：审计/事件投影失败；不当作审批权威字段持久化。 */
  warnings?: string[]
  /** task 为新增授权范围；缺省保持既有发布审批语义。 */
  scope?: 'release' | 'task'
  taskId?: string
  board?: string
  tier?: DecisionTier
  taskRevision?: string
  expiresAt?: number
  grant?: DecisionGrant
  /** 2026-10-31 A+B 批（spec D5/D6）：裁决人角色与代批标记，审计可区分真人批准与代批。 */
  decidedByRole?: string
  deciderMode?: 'human' | 'delegated'
}

const store = new Map<string, HumanGateRequest>()
let loadedStoreFile: string | null = null

export function humanGateStoreFile(): string {
  const override = process.env.HUMAN_GATE_STORE?.trim()
  if (override) return resolve(override)
  const home = process.env.HERMES_HOME?.trim() || hermesHome()
  return resolve(home, 'approvals', 'human-gate.json')
}

function isRequest(value: unknown): value is HumanGateRequest {
  if (!value || typeof value !== 'object') return false
  const r = value as Record<string, unknown>
  return typeof r.id === 'string' && typeof r.runId === 'string' && typeof r.cardId === 'string'
    && typeof r.title === 'string' && typeof r.requestedBy === 'string'
    && typeof r.createdAt === 'number'
    && (r.status === 'pending' || r.status === 'approved' || r.status === 'rejected')
}

function ensureLoaded(): void {
  const file = humanGateStoreFile()
  if (loadedStoreFile === file) return
  store.clear()
  let parsed: unknown = []
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      loadedStoreFile = file
      return
    }
    // 权威记录不可读/损坏必须 fail-closed，不能以空表覆盖。
    throw error
  }
  const rows = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { requests?: unknown }).requests)
      ? (parsed as { requests: unknown[] }).requests
      : null
  if (!rows) {
    throw new Error(`HumanGate store 格式无效：${file}`)
  }
  // 2026-10-31 合并统一：兼容旧版裸 grant 行（{scope:'task', board|task, grant}，旧 TS
  // 写入、runtime/tools/kanban_tools.py 只读消费的历史形态）——装载时升级为请求信封行
  // （grant 原样内嵌，python 消费者按 scope+grant 提取，契约不变），并归一化回写。
  // 未知形状（既非请求也非裸 grant）保持 fail-closed，不猜数。
  const upgraded: HumanGateRequest[] = []
  for (const row of rows) {
    if (isRequest(row)) { store.set(row.id, row); continue }
    const legacy = upgradeLegacyGrantRow(row)
    if (!legacy) throw new Error(`HumanGate store 格式无效：${file}`)
    store.set(legacy.id, legacy)
    upgraded.push(legacy)
  }
  if (upgraded.length > 0) persist([...store.values()])
  loadedStoreFile = file
}

/** 旧版裸 grant 行 → 请求信封行（grant 原样内嵌；id 用 legacy- 前缀防撞真批次）。
 *  grant 内字段缺失致无法定位任务（无 taskId/board）→ 返回 null 交 fail-closed。 */
function upgradeLegacyGrantRow(row: unknown): HumanGateRequest | null {
  if (!row || typeof row !== 'object') return null
  const r = row as Record<string, unknown>
  if (r.scope !== 'task' || typeof r.grant !== 'object' || r.grant === null) return null
  const grant = r.grant as Record<string, unknown>
  const taskId = typeof grant.taskId === 'string' && grant.taskId.trim() ? grant.taskId.trim() : null
  const boardRaw = typeof grant.board === 'string' && grant.board.trim()
    ? grant.board.trim()
    : typeof r.board === 'string' && r.board.trim() ? r.board.trim()
      : typeof r.task === 'string' && r.task.trim() ? r.task.trim() : null
  if (!taskId || !boardRaw) return null
  const board = normalizeDecisionBoard(boardRaw)
  const tier: DecisionTier = grant.tier === 'T2' || grant.tier === 'T3' ? grant.tier : 'T3'
  const decidedAt = typeof grant.decidedAt === 'number' && grant.decidedAt >= 0 ? grant.decidedAt : Date.now()
  const actor = typeof grant.actor === 'string' && grant.actor.trim() ? grant.actor.trim() : 'legacy-grant'
  return {
    id: `hgate:task:${board}:${taskId}:legacy-${decidedAt}`,
    runId: `task:${board}`, cardId: taskId,
    title: '旧版任务 grant（装载器自动迁移）',
    requestedBy: actor, createdAt: decidedAt,
    status: 'approved', decidedBy: actor, decidedAt,
    note: 'legacy-grant-migrated',
    scope: 'task', taskId, board, tier,
    taskRevision: typeof grant.taskRevision === 'string' ? grant.taskRevision : undefined,
    expiresAt: typeof grant.expiresAt === 'number' ? grant.expiresAt : undefined,
    grant: grant as unknown as DecisionGrant,
  }
}

function persist(rows: HumanGateRequest[]): void {
  const file = humanGateStoreFile()
  mkdirSync(dirname(file), { recursive: true })
  // 2026-10-28 收敛：原子写单一实现（lib/fs-store，失败时内部已清理 tmp）
  atomicWriteJson(file, rows, { indent: 1 })
}

/** 仅测试使用：丢弃进程内加载标记；各测试负责提供独立临时 store。 */
export function resetHumanGateForTests(): void {
  store.clear()
  loadedStoreFile = null
}

export function mkId(runId: string, cardId: string): string {
  return `hgate:${runId}:${cardId}`
}

export function createRequest(input: {
  runId: string; cardId: string; title: string; detail?: string; requestedBy: string
  id?: string; scope?: 'release' | 'task'; taskId?: string; board?: string; tier?: DecisionTier
  taskRevision?: string; expiresAt?: number
}): { req: HumanGateRequest; existed: boolean } {
  ensureLoaded()
  const id = input.id ?? mkId(input.runId, input.cardId)
  const existed = store.get(id)
  if (existed) return { req: existed, existed: true }
  const req: HumanGateRequest = {
    id, runId: input.runId, cardId: input.cardId, title: input.title,
    detail: input.detail, requestedBy: input.requestedBy,
    createdAt: Date.now(), status: 'pending',
    scope: input.scope, taskId: input.taskId, board: input.board, tier: input.tier,
    taskRevision: input.taskRevision, expiresAt: input.expiresAt,
  }
  // 先持久化再进入内存权威集，失败不会留下假 pending。
  persist([...store.values(), req])
  store.set(id, req)
  return { req, existed: false }
}

/**
 * T2 任务批准必须由人给出非空 choice——与 decision-grant.ts checkDecisionGrant 的
 * choice_required 同边界。裁决与「登记并裁决」端点的登记前校验共用这一处判定。
 */
export function taskChoiceRequired(
  tier: DecisionTier | undefined,
  decision: 'approve' | 'reject',
  choice?: string,
): boolean {
  return tier === 'T2' && decision === 'approve' && (typeof choice !== 'string' || !choice.trim())
}

/**
 * T2 批准缺 choice 时的提示，两处校验（裁决、登记并裁决的登记前校验）共用一句话。
 * 共享的审批面板没有选择框，只说「必须给 choice」会让人卡在原地，所以写清去哪里补。
 */
export const T2_CHOICE_REQUIRED_MESSAGE = 'T2 任务批准必须带上人给的选择（choice）：请到「审批待办 › 前置批准」队列，在选择框里填写后批准'

/**
 * 「批准单覆盖某任务的当前修订」：登记复用规则（createTaskRequest 的 pending 复用与
 * 未过期 approved 复用）与收件箱看板决策待办的去重共用同一口径——两处判定不一致时，
 * 待办里会出现一张登记不下去的卡。
 */
export function taskRequestCovers(
  req: Pick<HumanGateRequest, 'scope' | 'taskId' | 'board' | 'taskRevision' | 'status' | 'grant'>,
  task: { board: string; taskId: string; taskRevision: string },
  now = Date.now(),
): boolean {
  if (req.scope !== 'task' || !req.taskId || !req.board || !req.taskRevision) return false
  if (req.taskId !== task.taskId) return false
  if (req.board !== normalizeDecisionBoard(task.board) || req.taskRevision !== task.taskRevision) return false
  if (req.status === 'pending') return true
  return req.status === 'approved' && !!req.grant
    && (req.grant.expiresAt === undefined || req.grant.expiresAt > now)
}

export function createTaskRequest(input: {
  task: DecisionTask; requestedBy: string; detail?: string; expiresAt?: number
}): { req: HumanGateRequest; existed: boolean } {
  ensureLoaded()
  const task = { ...input.task, board: normalizeDecisionBoard(input.task.board) }
  const tier = decisionTierForTask(task)
  if (tier === 'T1') {
    const error = new Error('T1 无需任务 grant') as Error & { code?: string }
    error.code = 'grant_not_required'
    throw error
  }
  const taskRevision = computeTaskRevision(task)
  const baseId = `hgate:task:${task.board}:${task.id}:${taskRevision}`
  const previous = store.get(baseId)
  if (previous?.status === 'pending') return { req: previous, existed: true }
  if (previous?.status === 'approved' && previous.grant
    && (previous.grant.expiresAt === undefined || previous.grant.expiresAt > Date.now())) {
    return { req: previous, existed: true }
  }
  // 驳回或过期后可对同一修订重新人审；发布审批的 runId/cardId 幂等规则不受影响。
  const id = previous ? `${baseId}:${Date.now()}` : baseId
  return createRequest({
    id, runId: `task:${task.board}`, cardId: task.id, title: task.title,
    detail: input.detail, requestedBy: input.requestedBy,
    scope: 'task', taskId: task.id, board: task.board, tier, taskRevision,
    expiresAt: input.expiresAt,
  })
}

async function fetchTaskDetailForGrant(
  ctx: { get?: (key: string) => string },
  taskId: string,
  board: string,
): Promise<DecisionTask | null> {
  const token = typeof ctx.get === 'function' ? ctx.get('authorization') : ''
  const port = process.env.PORT || '8647'
  const query = board !== 'default' ? `?board=${encodeURIComponent(board)}` : ''
  const res = await fetch(
    `http://127.0.0.1:${port}/api/hermes/kanban/${encodeURIComponent(taskId)}${query}`,
    { headers: token ? { authorization: token } : {}, signal: AbortSignal.timeout(45_000) },
  )
  if (!res.ok) return null
  const detail = await res.json() as { task?: DecisionTask }
  return detail.task ?? null
}

function projectionError(kind: string, error: unknown): string {
  return `${kind} projection failed: ${error instanceof Error ? error.message : String(error)}`
}

/**
 * 批准前任务版本复核（B 批）：重取看板任务并重算 revision，与批准单建单时的版本比对。
 * - mismatch：任务已变更——签发旧版本 grant 前拦截（409）。
 * - unavailable：任务不可达——不阻断人裁（不可达≠过期），消费侧 revision_mismatch 兜底。
 * - ok / skipped：一致，或非任务类批准单（无可比对象）。
 */
export async function recheckTaskRevision(
  ctx: { get?: (key: string) => string },
  pending: Pick<HumanGateRequest, 'scope' | 'taskId' | 'board' | 'taskRevision'>,
): Promise<{ outcome: 'ok' | 'mismatch' | 'unavailable' | 'skipped'; actualRevision?: string }> {
  if (pending.scope !== 'task' || !pending.taskId || !pending.board || !pending.taskRevision) {
    return { outcome: 'skipped' }
  }
  const task = await fetchTaskDetailForGrant(ctx, pending.taskId, pending.board)
  if (!task) return { outcome: 'unavailable' }
  let actualRevision = ''
  try { actualRevision = computeTaskRevision(task) } catch { return { outcome: 'unavailable' } }
  if (!actualRevision) return { outcome: 'unavailable' }
  if (actualRevision !== pending.taskRevision) return { outcome: 'mismatch', actualRevision }
  return { outcome: 'ok', actualRevision }
}

export function decide(
  id: string,
  decision: 'approve' | 'reject',
  actor: string,
  note?: string,
  choice?: string,
  opts: { role?: string; strict?: boolean; env?: NodeJS.ProcessEnv } = {},
): HumanGateRequest | null {
  ensureLoaded()
  const req = store.get(id)
  if (!req || req.status !== 'pending') return null
  const env = opts.env ?? process.env

  // 2026-10-31 A+B 批（spec D5/D6）：
  // - 角色白名单只在显式配置 HUMAN_GATE_DECIDER_ROLES 时生效（缺省不校验，保持存量行为）。
  // - 自批（同一主体注册并裁决）默认不拒绝，记 delegated 强度；严格模式下拒绝。
  const role = typeof opts.role === 'string' ? opts.role.trim() : ''
  const allowedRoles = (env.HUMAN_GATE_DECIDER_ROLES ?? '').split(',').map(s => s.trim()).filter(Boolean)
  if (allowedRoles.length && role && !allowedRoles.includes(role)) {
    const error = new Error(`裁决角色 ${role} 不在允许列表（${allowedRoles.join(',')}）`) as Error & { code?: string; status?: number }
    error.code = 'decider_role_not_allowed'
    error.status = 403
    throw error
  }
  const strictDecider = opts.strict ?? (env.HUMAN_GATE_REQUIRE_HUMAN_DECIDER ?? '').trim() === '1'
  const selfApproval = req.requestedBy.trim() === actor.trim()
  if (strictDecider && selfApproval) {
    const error = new Error('严格模式：注册人与裁决人不得为同一主体') as Error & { code?: string; status?: number }
    error.code = 'self_approval_denied'
    error.status = 403
    throw error
  }
  const deciderMode: 'human' | 'delegated' = selfApproval ? 'delegated' : 'human'

  if (req.scope === 'task' && taskChoiceRequired(req.tier, decision, choice)) {
    const error = new Error(T2_CHOICE_REQUIRED_MESSAGE) as Error & { code?: string; status?: number }
    error.code = 'choice_required'
    error.status = 400
    throw error
  }
  const decidedAt = Date.now()
  let grant: DecisionGrant | undefined
  if (req.scope === 'task' && decision === 'approve') {
    if (!req.taskId || !req.board || !req.tier || !req.taskRevision) {
      throw new Error('任务批准单缺少 grant 绑定字段')
    }
    grant = {
      taskId: req.taskId, board: req.board, tier: req.tier, decision: 'approved', actor,
      taskRevision: req.taskRevision, issuedAt: decidedAt, decidedAt,
      // 强度与策略版本随凭证签发（spec §4.3）：代批可审计，真人批准为 explicit。
      strength: deciderMode === 'delegated' ? 'delegated' : 'explicit',
      // 审批规则版本由编排域统一递增；HumanGate 只读钉版本，不引入跨域依赖。
      policyVersion: approvalPolicyVersion(env),
      ...(role ? { issuerRole: role } : {}),
      ...(choice?.trim() ? { choice: choice.trim() } : {}),
      ...(req.expiresAt !== undefined ? { expiresAt: req.expiresAt } : {}),
    }
  }
  const next: HumanGateRequest = {
    ...req,
    status: decision === 'approve' ? 'approved' : 'rejected',
    decidedBy: actor,
    decidedByRole: role || undefined,
    deciderMode,
    decidedAt,
    note,
    ...(grant ? { grant } : {}),
  }
  // 决定先落权威 store；写失败时不改变状态，也不写“已批准”审计。
  persist([...store.values()].map(r => r.id === id ? next : r))
  store.set(id, next)

  const warnings: string[] = []
  try {
    appendApprovalLog({
      id: `hgate-${req.cardId}-${next.decidedAt}`,
      actor, targetKind: req.scope === 'task' ? 'kanban' : 'harness', targetId: req.cardId,
      targetTitle: `HumanGate ${req.runId}/${req.cardId}`,
      decision: next.status, note: req.title,
      strength: deciderMode === 'delegated' ? 'delegated' : 'explicit',
      policyVersion: approvalPolicyVersion(env),
    })
  } catch (error) {
    warnings.push(projectionError('approval audit', error))
  }
  const events = process.env.HUMAN_GATE_EVENTS?.trim()
  if (events) {
    try {
      mkdirSync(dirname(resolve(events)), { recursive: true })
      appendFileSync(events,
        `humangate:${req.cardId} HUMAN-GATE-${next.status.toUpperCase()} ${actor} ${Math.floor(next.decidedAt! / 1000)}\n`,
        'utf8')
    } catch (error) {
      warnings.push(projectionError('event', error))
    }
  }
  return warnings.length ? { ...next, warnings } : next
}

export function listHumanGateRequests(): HumanGateRequest[] {
  ensureLoaded()
  return [...store.values()]
}

/** 收件箱聚合出口（pending-controller.collectPendingItems 消费）。 */
export function listHumanGatePending(): PendingItem[] {
  ensureLoaded()
  return [...store.values()]
    .filter(r => r.status === 'pending')
    .map(r => ({
      id: r.id, kind: 'review' as const,
      title: `${r.scope === 'task' ? '任务' : '发布'} HumanGate：${r.title}`,
      detail: r.detail ?? (r.scope === 'task'
        ? `board=${r.board} task=${r.taskId} tier=${r.tier}（执行前授权）`
        : `run=${r.runId} card=${r.cardId}（前置批准请求——run22 复盘②）`),
      taskId: r.scope === 'task' ? r.taskId : undefined,
      createdAt: r.createdAt, risk: 'high' as const,
    }))
}

// 子路由不带前缀，由 approvals 父路由挂载为 /api/approvals/human-gate/*。
export const humanGateRouter = new Router()

humanGateRouter.post('/', async ctx => {
  const actor = actorOrReply(ctx)
  if (!actor) return
  const b = ((ctx.request as { body?: unknown }).body ?? {}) as Record<string, unknown>
  const runId = String(b.runId ?? '').trim()
  const cardId = String(b.cardId ?? '').trim()
  const title = String(b.title ?? '').trim()
  if (!runId || !cardId || !title) {
    ctx.status = 400; ctx.body = { ok: false, detail: 'runId/cardId/title 必填' }; return
  }
  try {
    const { req, existed } = createRequest({
      runId, cardId, title,
      detail: typeof b.detail === 'string' ? b.detail.slice(0, 500) : undefined,
      requestedBy: actor.username,
    })
    ctx.status = existed ? 200 : 201
    ctx.body = { ok: true, request: req, existed }
  } catch (error) {
    ctx.status = 500
    ctx.body = { ok: false, detail: `HumanGate store 写入失败：${error instanceof Error ? error.message : String(error)}` }
  }
})

humanGateRouter.post('/task', async ctx => {
  const actor = actorOrReply(ctx)
  if (!actor) return
  const body = ((ctx.request as { body?: unknown }).body ?? {}) as Record<string, unknown>
  const taskId = String(body.taskId ?? '').trim()
  const board = normalizeDecisionBoard(String(body.board ?? 'default'))
  if (!taskId) {
    ctx.status = 400; ctx.body = { ok: false, detail: 'taskId 必填' }; return
  }
  if (body.expiresAt !== undefined && (typeof body.expiresAt !== 'number'
    || !Number.isFinite(body.expiresAt) || body.expiresAt <= Date.now())) {
    ctx.status = 400; ctx.body = { ok: false, detail: 'expiresAt 须为未来 epoch ms' }; return
  }
  let task: DecisionTask | null
  try {
    task = await fetchTaskDetailForGrant(ctx, taskId, board)
  } catch (error) {
    ctx.status = 502
    ctx.body = { ok: false, detail: `任务详情读取失败：${error instanceof Error ? error.message : String(error)}` }
    return
  }
  if (!task) {
    ctx.status = 404; ctx.body = { ok: false, detail: 'task not found' }; return
  }
  if (task.id !== taskId) {
    ctx.status = 502; ctx.body = { ok: false, detail: '任务详情 id 与请求不一致' }; return
  }
  try {
    const { req, existed } = createTaskRequest({
      task: { ...task, board }, requestedBy: actor.username,
      detail: typeof body.detail === 'string' ? body.detail.slice(0, 500) : undefined,
      expiresAt: body.expiresAt as number | undefined,
    })
    ctx.status = existed ? 200 : 201
    ctx.body = { ok: true, request: req, existed }
  } catch (error) {
    const e = error as Error & { code?: string }
    ctx.status = e.code === 'grant_not_required' ? 400 : 500
    ctx.body = { ok: false, code: e.code, detail: e.message }
  }
})

humanGateRouter.get('/', async ctx => {
  ctx.body = { ok: true, requests: listHumanGateRequests() }
})

humanGateRouter.post('/:id/decide', async ctx => {
  const actor = actorOrReply(ctx)
  if (!actor) return
  const body = ((ctx.request as { body?: unknown }).body ?? {}) as Record<string, unknown>
  const decision = String(body.decision ?? '')
  if (decision !== 'approve' && decision !== 'reject') {
    ctx.status = 400; ctx.body = { ok: false, detail: 'decision 须为 approve|reject' }; return
  }
  // 批准前版本复核（2026-11-06 B 批，spec 2026-11-06-decision-receipts.md）：任务类
  // 批准签发 grant 前重取看板任务并重算 revision，与建单时不符即 409——此前建单时的
  // 版本被原样签发，批准期间卡被改只能等执行侧 checkDecisionGrant 才拒。fail-soft：
  // 任务不可达不阻断人裁（不可达≠过期），消费侧 revision_mismatch 仍是终兜底；本侧
  // 只拦「已知的过期」。复核不可达时审计日志留一行（不装作复核过了）。
  const decideId = String(ctx.params.id ?? '')
  const pending = listHumanGateRequests().find(r => r.id === decideId)
  if (pending && pending.status === 'pending' && pending.scope === 'task'
    && decision === 'approve' && pending.taskId && pending.board) {
    const recheck = await recheckTaskRevision(ctx, pending)
    if (recheck.outcome === 'mismatch') {
      // 统一失败信封（K19）：detail 文案并入 error；消费侧按 code=revision_mismatch 判定。
      fail(ctx, 409, '批准期间任务已变更（建单 revision≠当前），拒绝签发旧版本 grant——请刷新任务后重新发起批准单', { code: 'revision_mismatch' })
      return
    }
    if (recheck.outcome === 'unavailable') {
      try {
        appendApprovalLog({
          id: `hgate-recheck-${decideId}-${Date.now()}`,
          actor: actor.username, targetKind: 'kanban', targetId: pending.taskId,
          targetTitle: 'HumanGate 决策侧复核不可达（放行，消费侧兜底）',
          decision: 'recheck_unavailable', note: pending.title,
          strength: 'delegated', policyVersion: approvalPolicyVersion(process.env),
        })
      } catch { /* 审计失败可见但不阻断人裁 */ }
    }
  }
  let req: HumanGateRequest | null
  try {
    req = decide(
      decideId, decision, actor.username,
      typeof body.note === 'string' ? body.note.slice(0, 500) : undefined,
      typeof body.choice === 'string' ? body.choice : undefined,
      // 角色随认证主体传入：白名单未配置时不校验，配置后按角色拒绝（spec D5/D6）。
      { role: actor.role },
    )
  } catch (error) {
    const e = error as Error & { status?: number; code?: string }
    ctx.status = e.status ?? 500
    ctx.body = {
      ok: false, code: e.code,
      detail: e.status === 400
        ? e.message
        : `HumanGate store 写入失败：${e.message}`,
    }
    return
  }
  if (!req) { fail(ctx, 404, '批准单不存在或已裁决', { code: 'not_found' }); return }
  ctx.body = { ok: true, request: req, ...(req.warnings ? { warnings: req.warnings } : {}) }
})
