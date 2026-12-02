// custom/client/kanban/api/service-links.ts
// 跨团队服务链接 REST 客户端（FDE 批二 Task 5）。DTO 自持镜像服务端
// `custom/server/outcome/service-link.ts` 的投影视图与控制器响应形状——客户端
// 不 import 服务端模块。
//
// 契约要点：
// - 六个端点：候选/列表（GET）、创建/专业复核/业务接受/取消（POST）。身份面
//   （requesterDomain/acceptedBy/cancelledBy/personId/role/runId）一律由服务端
//   解析，客户端不传也不伪装。
// - 幂等键由调用方生成并传入：创建 `linkId` 在表单会话打开时生成一次、失败重试
//   不换键；复核/接受/取消的 `reviewId/acceptanceId/cancellationId` 每次动作生成。
// - 失败与 outcome.ts 同口径：404 outcome_workbench_disabled 抛
//   OutcomeWorkbenchDisabledError；其余非 ok 响应抛 OutcomeApiError（携带状态码/
//   机器码/逐条 problems）。
import { authFetch } from '@/custom/shared/http'
import {
  OutcomeApiError,
  OutcomeWorkbenchDisabledError,
} from '@/custom/kanban/api/outcome'

/** 服务类型（数组顺序即表单展示口径，与服务端 SERVICE_LINK_KINDS 同步）。 */
export const SERVICE_LINK_KINDS = [
  'development',
  'architecture_review',
  'incident_analysis',
  'platform_change',
  'security_review',
  'other',
] as const
export type ServiceLinkKind = (typeof SERVICE_LINK_KINDS)[number]

export type ServiceLinkState = 'pending_review' | 'reviewed' | 'accepted' | 'cancelled'
export type ServiceLinkReviewRole = 'primary' | 'reviewer'

export interface ServiceLinkSignature {
  personId: string
  role: ServiceLinkReviewRole
  runId: string
  signedAt: number
}

export interface ServiceLinkAcceptance {
  acceptedBy: string
  runId: string
  acceptedAt: number
}

export interface ServiceLinkCancellation {
  reason: string
  cancelledAt: number
  cancelledBy: string
}

/** 服务链接只读投影（服务端 projection 逐字段镜像）。 */
export interface ServiceLinkView {
  linkId: string
  taskId: string
  requesterDomain: string
  executorDomain: string
  executorUnitId: string
  kind: ServiceLinkKind
  acceptanceStatements: string[]
  responseDueAt: number | null
  state: ServiceLinkState
  stale: boolean
  overdue: boolean
  signatures: ServiceLinkSignature[]
  acceptance: ServiceLinkAcceptance | null
  cancellation: ServiceLinkCancellation | null
  invalidAcceptance: boolean
}

/** 读源可用性三面：false=源缺席或不可读（空集不得被当成「零数据」）。 */
export interface ServiceLinkSources {
  registry: boolean
  identity: boolean
  board: boolean
}

/** 候选执行单元：unitType 只报身份册声明值，缺省 null=未声明。 */
export interface ServiceLinkCandidateUnit {
  unitId: string
  name: string
  unitType: 'assistant' | 'post' | null
  stage: string
  requiredRoles?: ServiceLinkReviewRole[]
}

export interface ServiceLinkCandidates {
  domains: Array<{ domain: string; board: string }>
  unitsByDomain: Record<string, ServiceLinkCandidateUnit[]>
  tasks: Array<{ id: string; status: string }>
  sources: ServiceLinkSources
  /** 看板不可读时的对外原因（no_db/unreadable），与「本结果无任务」分开报。 */
  boardProblem?: string
}

export interface ServiceLinkListRead {
  links: ServiceLinkView[]
  sources: ServiceLinkSources
}

export interface CreateServiceLinkInput {
  /** 幂等键：表单会话打开时生成一次，失败重试不换键。 */
  linkId: string
  taskId: string
  executorDomain: string
  executorUnitId: string
  kind: ServiceLinkKind
  acceptanceStatements: string[]
  /** null/缺省=无期限；正有限数为响应期限（ms epoch）。 */
  responseDueAt?: number | null
}

export interface CreateServiceLinkResult {
  link: ServiceLinkView
  /** true=linkId 命中重放，返回原链接（未新建）。 */
  replayed: boolean
}

/** 复核/接受/取消共用的幂等键输入。 */
export interface ReviewDeliveryInput {
  reviewId: string
  note?: string
}
export interface AcceptBusinessInput {
  acceptanceId: string
  note?: string
}
export interface CancelLinkInput {
  cancellationId: string
  reason: string
}

function normalizeSources(raw: unknown): ServiceLinkSources {
  const v = (raw ?? {}) as Partial<Record<keyof ServiceLinkSources, unknown>>
  return {
    registry: v.registry === true,
    identity: v.identity === true,
    board: v.board === true,
  }
}

/** 统一响应解析（与 outcome.ts requestOutcome 同款；门关 404 抛专用错误）。 */
async function requestServiceLink(
  path: string,
  init: RequestInit = {},
): Promise<Record<string, unknown>> {
  const res = await authFetch(path, init)
  let j: Record<string, unknown> | null = null
  try {
    j = (await res.json()) as Record<string, unknown>
  } catch {
    /* 非 JSON 体（网关错误页等）→ 走下面状态码分支 */
  }
  if (res.status === 404 && j?.code === 'outcome_workbench_disabled') {
    throw new OutcomeWorkbenchDisabledError()
  }
  if (!res.ok || j?.ok === false) {
    const problems = Array.isArray(j?.problems) ? (j.problems as string[]) : []
    const base = typeof j?.error === 'string' ? j.error : `请求失败（HTTP ${res.status}）`
    const code = typeof j?.code === 'string' ? j.code : null
    throw new OutcomeApiError(
      res.status,
      problems.length ? `${base}：${problems.join('；')}` : base,
      code,
      problems,
    )
  }
  return j ?? {}
}

function linkPath(outcomeId: string, suffix = ''): string {
  return `/api/hermes/outcomes/${encodeURIComponent(outcomeId)}/service-links${suffix}`
}

/** 幂等键生成（与服务端同风格：前缀 + 时间 36 进制 + 随机尾巴）。 */
export function newServiceLinkId(prefix = 'lnk'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

/** 链接列表（任意登录用户可读；看板不可读服务端 503 board_unavailable）。 */
export async function fetchServiceLinks(outcomeId: string): Promise<ServiceLinkListRead> {
  const j = await requestServiceLink(linkPath(outcomeId))
  return {
    links: Array.isArray(j.links) ? (j.links as ServiceLinkView[]) : [],
    sources: normalizeSources(j.sources),
  }
}

/** 创建表单只读候选（owner-or-verifier；源不可用时 200 空集 + sources 缺口）。 */
export async function fetchServiceLinkCandidates(
  outcomeId: string,
): Promise<ServiceLinkCandidates> {
  const j = await requestServiceLink(linkPath(outcomeId, '/candidates'))
  return {
    domains: Array.isArray(j.domains)
      ? (j.domains as Array<{ domain: string; board: string }>)
      : [],
    unitsByDomain: (j.unitsByDomain ?? {}) as Record<string, ServiceLinkCandidateUnit[]>,
    tasks: Array.isArray(j.tasks) ? (j.tasks as Array<{ id: string; status: string }>) : [],
    sources: normalizeSources(j.sources),
    ...(typeof j.boardProblem === 'string' && j.boardProblem.trim()
      ? { boardProblem: j.boardProblem }
      : {}),
  }
}

/** 创建服务链接（owner only；linkId 幂等，命中重放 replayed=true）。 */
export async function createServiceLink(
  outcomeId: string,
  input: CreateServiceLinkInput,
): Promise<CreateServiceLinkResult> {
  const j = await requestServiceLink(linkPath(outcomeId), {
    method: 'POST',
    body: JSON.stringify(input),
  })
  return {
    link: j.link as ServiceLinkView,
    replayed: j.replayed === true,
  }
}

/** 专业交付复核（责任卡主责/reviewer 签署；身份与 run 由服务端定）。 */
export async function reviewDelivery(
  outcomeId: string,
  linkId: string,
  input: ReviewDeliveryInput,
): Promise<ServiceLinkView> {
  const j = await requestServiceLink(
    linkPath(outcomeId, `/${encodeURIComponent(linkId)}/delivery-review`),
    { method: 'POST', body: JSON.stringify(input) },
  )
  return j.link as ServiceLinkView
}

/** 业务接受（owner only；复核齐备且任务终态由服务端把关）。 */
export async function acceptBusiness(
  outcomeId: string,
  linkId: string,
  input: AcceptBusinessInput,
): Promise<ServiceLinkView> {
  const j = await requestServiceLink(
    linkPath(outcomeId, `/${encodeURIComponent(linkId)}/business-acceptance`),
    { method: 'POST', body: JSON.stringify(input) },
  )
  return j.link as ServiceLinkView
}

/** 有理由地取消（owner only；reason trim 后 ≥10 字，服务端同口径校验）。 */
export async function cancelLink(
  outcomeId: string,
  linkId: string,
  input: CancelLinkInput,
): Promise<ServiceLinkView> {
  const j = await requestServiceLink(
    linkPath(outcomeId, `/${encodeURIComponent(linkId)}/cancellation`),
    { method: 'POST', body: JSON.stringify(input) },
  )
  return j.link as ServiceLinkView
}
