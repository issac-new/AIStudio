// overlay/custom/client/ia2/api/gatekeeper.ts
// S7 审批待办数据面（B3 工单，R5/R6——设计正本 §二 S7）。
// 消费 orgloop X2 端点：介入点聚合 /interventions/pending 与清偿门 /ledger
// （resolve/waive/check-clearance）。纯函数层（分组/收尾令模板）=守门测试锚点，
// fetch 层只做薄封装；类型按服务端 aggregateInterventions/computeClearanceView
// 的响应形状最小镜像，多余字段透传不裁剪。
import { authFetch } from '../../ide/utils/auth-fetch'
import { describeFailure } from '../../shared/http'

// ── 类型（服务端契约的最小镜像）──

export type InterventionSourceKind = 'gate' | 'approval' | 'clearance' | 'uat' | 'registry'

export interface InterventionPointView {
  id: string
  title: string
  sourceKind: InterventionSourceKind
  sourceKey: string
  /** 决策前提（批准前必须成立的前提，服务端静态登记；三篇调研轮 A 件）。旧后端缺席=如实显示缺席 */
  belief?: string | null
  /** true=等人决定；false=已办；null=源缺席状态未知（如实不猜） */
  pending: boolean | null
}

export interface InterventionsView {
  points: InterventionPointView[]
  sources: Record<string, 'ok' | 'absent'>
}

export interface ClearanceRow {
  id: string
  type: string
  defect: string
  detail: string
  status: string
  state: 'open' | 'resolved' | 'waived'
}

export interface ClearanceLedgerView {
  rows: ClearanceRow[]
  open: number
  resolved: number
  waived: number
  pass: boolean
}

// ── 纯函数层（测试锚点）──

/** 清偿队列按处置目标分组（键=defect 优先、缺席回落 type，与服务端清偿匹配键同轴）。 */
export function groupClearanceTargets(view: ClearanceLedgerView): Array<{
  target: string
  openCount: number
  types: string[]
}> {
  const map = new Map<string, { target: string; openCount: number; types: Set<string> }>()
  for (const r of view.rows) {
    if (r.state === 'resolved' || r.state === 'waived') continue
    const key = r.defect || r.type
    const hit = map.get(key) ?? { target: key, openCount: 0, types: new Set<string>() }
    hit.openCount += 1
    hit.types.add(r.type)
    map.set(key, hit)
  }
  return [...map.values()]
    .map(g => ({ target: g.target, openCount: g.openCount, types: [...g.types] }))
    .sort((a, b) => b.openCount - a.openCount)
}

/** 收尾三步指令模板（R5 延伸：结论行＋翻卡＋禁再跑——派发词极简单步纪律）。 */
export function buildClosingOrder(cardId: string, commitHint?: string): string {
  const anchor = `收尾三步（只做这三步，做完即停）：
1. 在群里发一行结论行：${cardId} DONE ${commitHint ? `提交 ${commitHint}，` : ''}一句话结果
2. 把看板卡 ${cardId} 翻到 done
3. 发完即停——禁止再跑任何新步骤`
  return anchor
}

// ── fetch 层（薄封装；失败抛错由调用方呈现，不静默）──

// 回归测试 D2（2026-10-17）：非 2xx 时优先透出服务端 error 消息（fail-closed
// 端点带人话原因，如「清偿台账未配置（ORGLOOP_LEDGER_TSV 缺席=fail-closed）」），
// 避免把内部端点路径+状态码裸露给最终用户。
async function getJson<T>(path: string): Promise<T> {
  const res = await authFetch(path)
  if (!res.ok) {
    const body = await res.json().catch(() => null) as { error?: string } | null
    throw new Error(body?.error || `${path} → ${res.status}`)
  }
  return res.json() as Promise<T>
}

export function fetchInterventionsPending(): Promise<InterventionsView> {
  return getJson('/api/hermes/orgloop/interventions/pending')
}

// W4（2026-10-20 验收挂账清零轮）：台账端点未配置（fail-closed 503/「未配置」）时
// 记一次失败并停轮询——同会话后续调用直接复用该失败（空态由调用方如实呈现），
// 不再每页刷网络请求与控制台 503。
let clearanceUnavailable: Error | null = null

/** 测试专用：清未配置闩（生产代码勿调） */
export function __resetClearanceUnavailableForTest(): void {
  clearanceUnavailable = null
}

export function fetchClearanceLedger(): Promise<ClearanceLedgerView> {
  if (clearanceUnavailable) return Promise.reject(clearanceUnavailable)
  return getJson<ClearanceLedgerView>('/api/hermes/orgloop/ledger').catch((err) => {
    if (err instanceof Error && /503|未配置/.test(err.message)) clearanceUnavailable = err
    throw err
  })
}

export async function resolveClearance(target: string, pr: string, commit?: string): Promise<ClearanceLedgerView> {
  const res = await authFetch('/api/hermes/orgloop/clearance/resolve', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ target, pr, commit }),
  })
  if (!res.ok) throw new Error(await describeFailure('resolve', res))
  return res.json() as Promise<ClearanceLedgerView>
}

export async function waiveClearance(target: string, reason: string): Promise<ClearanceLedgerView> {
  const res = await authFetch('/api/hermes/orgloop/clearance/waive', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ target, reason }),
  })
  // 清障裁定与豁免自 2026-12-09 起限平台超管（平台路由政策）：被拒时把服务端的原因带给界面
  if (!res.ok) throw new Error(await describeFailure('waive', res))
  return res.json() as Promise<ClearanceLedgerView>
}

// ── HumanGate 前置批准（2026-10-22 P0 接线批：run22 复盘② 服务端复活后的收件箱消费）──

export type DecisionTier = 'T1' | 'T2' | 'T3'

export interface HumanGateRequestView {
  id: string
  runId: string
  cardId: string
  title: string
  detail?: string
  requestedBy: string
  createdAt: number
  status: 'pending' | 'approved' | 'rejected'
  decidedBy?: string
  decidedAt?: number
  /** 任务型批准单才有（scope=task）：T2 批准必须带人给的 choice，队列据此显示选择框。 */
  scope?: 'release' | 'task'
  taskId?: string
  board?: string
  tier?: DecisionTier
  taskRevision?: string
}

export async function fetchHumanGateRequests(): Promise<HumanGateRequestView[]> {
  const res = await authFetch('/api/approvals/human-gate')
  if (!res.ok) throw new Error(`human-gate → ${res.status}`)
  const body = await res.json() as { requests?: HumanGateRequestView[] }
  return body.requests ?? []
}

/** 非 2xx：优先透出服务端的一句话原因与错误码（K19 统一失败信封；老端点的 detail 键一并认），
 *  队列据此分支（如 revision_changed 先刷新），不靠匹配文案。 */
async function responseError(res: Response, label: string): Promise<Error & { code?: string }> {
  const body = await res.json().catch(() => null) as { error?: string; detail?: string; code?: string } | null
  const error = new Error(body?.error || body?.detail || `${label} → ${res.status}`) as Error & { code?: string }
  if (body?.code) error.code = body.code
  return error
}

/**
 * 裁决一张已登记的批准单。choice 只在 T2 批准时必填（服务端缺了回 400 choice_required）；
 * T3 及以上、驳回、发布类批准不带 choice 照常通过。
 */
export async function decideHumanGate(id: string, decision: 'approve' | 'reject', choice?: string): Promise<HumanGateRequestView> {
  const picked = choice?.trim() || undefined
  const res = await authFetch(`/api/approvals/human-gate/${encodeURIComponent(id)}/decide`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ decision, ...(picked ? { choice: picked } : {}) }),
  })
  if (!res.ok) throw await responseError(res, 'human-gate decide')
  const body = await res.json() as { request: HumanGateRequestView }
  return body.request
}

// ── 等授权的看板卡（2026-12-05 N38 第二轮：等授权的看板卡进审批收件箱）──
// 派发器只读授权库、不建单：卡停在人审门上时批准库里还没有它的单子，由收件箱聚合时只读扫板
// 投成待办项，裁决走「登记并裁决」端点一步完成。

/** T2 批准的选择框预填文案（既有惯例）；操作者可以改成别的一句话再批准。 */
export const DEFAULT_TASK_CHOICE = '批准当前修订并执行'

export interface KanbanDecisionRef {
  board: string
  taskId: string
  tier: DecisionTier
  taskRevision: string
  /** 派发器记的等授权原因代号（missing_grant／revision_mismatch…）；队列翻成人话显示。 */
  reason?: string
}

/** 收件箱待办项（/api/approvals/pending）里代表看板决策卡的那一部分字段。 */
export interface KanbanDecisionItem {
  id: string
  title: string
  detail: string
  createdAt: number
  kanbanDecision: KanbanDecisionRef
}

/** 源降级事实：有待办可能没列全（如某块看板库被锁）。available 恒为 false，带它即降级。 */
export interface InboxSourceIssue {
  source: string
  board?: string
  available: boolean
  error: string
}

export const KANBAN_DECISION_ID_PREFIX = 'hgate:kanban:'

/** 收件箱聚合里与本队列有关的字段；其余来源的待办项字段不关心，按未知处理。 */
interface PendingInboxItem {
  id?: unknown
  title?: unknown
  detail?: unknown
  createdAt?: unknown
  kanbanDecision?: unknown
}

function isKanbanDecisionItem(item: PendingInboxItem | undefined): item is PendingInboxItem & KanbanDecisionItem {
  return typeof item?.id === 'string' && item.id.startsWith(KANBAN_DECISION_ID_PREFIX)
    && typeof item.kanbanDecision === 'object' && item.kanbanDecision !== null
}

/** 等授权的看板卡与已登记的任务批准单同队列：从收件箱聚合里取前缀为 hgate:kanban: 的待办项。 */
export async function fetchKanbanDecisionPending(): Promise<{ items: KanbanDecisionItem[]; issues: InboxSourceIssue[] }> {
  const res = await authFetch('/api/approvals/pending')
  if (!res.ok) throw new Error(`审批待办 → ${res.status}`)
  const body = await res.json() as { items?: PendingInboxItem[]; sourceIssues?: InboxSourceIssue[] }
  return {
    items: (body.items ?? []).filter(isKanbanDecisionItem),
    issues: (body.sourceIssues ?? []).filter(issue => issue?.source === 'kanban-decision'),
  }
}

/** 登记并裁决一步完成：服务端重读该卡、按修订号复核、以系统身份登记批准单、以操作者身份裁决。 */
export async function decideKanbanDecision(
  ref: KanbanDecisionRef,
  decision: 'approve' | 'reject',
  choice?: string,
): Promise<{ request: HumanGateRequestView; created: boolean }> {
  const picked = choice?.trim() || undefined
  const res = await authFetch('/api/approvals/human-gate/kanban/task/decide', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      board: ref.board, taskId: ref.taskId, taskRevision: ref.taskRevision, decision,
      ...(picked ? { choice: picked } : {}),
    }),
  })
  if (!res.ok) throw await responseError(res, '看板卡裁决')
  return await res.json() as { request: HumanGateRequestView; created: boolean }
}

// ── 催办 owner 动态路由（run21/22 复盘①；2026-10-22 P0 接线批：看板批量催办消费）──

export interface NudgeDecision {
  found: boolean
  reason?: string
  route?: 'assignee' | 'board-team' | 'unassigned'
  target?: string
  cardId?: string
  title?: string
  note?: string
  /** 投递三态（P2 Task 3）：服务端契约随响应返回——只解析路由、未发送消息；
   *  UI 不得把路由解析当送达（手册 §8.4 三态定义）。 */
  delivery?: { state: 'routed-only'; sent: null; received: null }
}

export async function nudgeRoute(cardId: string): Promise<NudgeDecision> {
  const res = await authFetch('/api/kanban/nudge/route', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cardId }),
  })
  if (!res.ok) throw new Error(`nudge/route → ${res.status}`)
  const body = await res.json() as { decision: NudgeDecision; delivery?: NudgeDecision['delivery'] }
  if (body.delivery) body.decision.delivery = body.delivery
  return body.decision
}
