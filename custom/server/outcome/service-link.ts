// custom/server/outcome/service-link.ts
// 跨团队服务链接的类型、输入校验与只读投影（FDE 批二 Task 1；spec
// 2026-12-02-fde-service-links-impl.md，用户裁决 2026-12-02）。
//
// 定位：服务链接只是结果事件账上的一组追加事件，按 linkId 投影成只读视图；
// 任务真值仍属原看板，本模块不复制任务状态、不建第二状态机。
// 纪律：projectServiceLinks / validateServiceLinkInput 均为纯函数——不读盘、不取
// 时钟（now 由调用方传入）、不抛异常；上下文（最新 run/任务状态）由调用方注入。
// 事件顺序即数组顺序：created 之后的事件才归属该链接，先前事件按孤儿忽略。
import type { OutcomeEventType } from './outcome-store'

/** 服务类型（spec 批二节；数组顺序即对外展示口径）。 */
export const SERVICE_LINK_KINDS = [
  'development',
  'architecture_review',
  'incident_analysis',
  'platform_change',
  'security_review',
  'other',
] as const
export type ServiceLinkKind = (typeof SERVICE_LINK_KINDS)[number]

/** 执行单元类型：assistant 只需主责签，post 需主责＋复核双签。 */
export type ServiceLinkUnitType = 'assistant' | 'post'
/** 专业复核角色。 */
export type ServiceLinkReviewRole = 'primary' | 'reviewer'

/** 本域新增的四类事件（outcome-store.OutcomeEventType 已登记）。 */
export type ServiceLinkEventType = Extract<
  OutcomeEventType,
  | 'service_link_created'
  | 'service_link_delivery_reviewed'
  | 'service_link_business_accepted'
  | 'service_link_cancelled'
>

/** created 事件固定字段（用户裁决）：执行单元类型与发起域均由服务端解析后写入。 */
export interface ServiceLinkCreatedPayload {
  linkId: string
  taskId: string
  requesterDomain: string
  executorDomain: string
  executorUnitId: string
  executorUnitType: ServiceLinkUnitType
  kind: ServiceLinkKind
  acceptanceStatements: string[]
  responseDueAt: number | null
}

/** 专业复核签名；signedAt 为确定性时间（缺省时投影回退事件 at）。 */
export interface ServiceLinkReviewedPayload {
  linkId: string
  reviewId: string
  personId: string
  role: ServiceLinkReviewRole
  runId: string
  signedAt: number
  note?: string
}

/** 业务接受：接受人必须是结果 owner（端点侧鉴权，本模块只承载事实）。 */
export interface ServiceLinkAcceptedPayload {
  linkId: string
  acceptanceId: string
  acceptedBy: string
  runId: string
}

/** 取消：只终止服务关系，不取消任务（任务真值属原看板）。 */
export interface ServiceLinkCancelledPayload {
  linkId: string
  cancellationId: string
  reason: string
}

export type ServiceLinkEventPayload =
  | ServiceLinkCreatedPayload
  | ServiceLinkReviewedPayload
  | ServiceLinkAcceptedPayload
  | ServiceLinkCancelledPayload

/** 投影输入：与 OutcomeEvent 结构兼容（type/payload/at/actor），调用方可直接传事件账。 */
export interface ServiceLinkEvent {
  type: ServiceLinkEventType | string
  payload: Record<string, unknown>
  /** 事件时间；接受/取消时间取此值。 */
  at?: number
  /** 事件操作者；取消人取此值。 */
  actor?: string
}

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

export interface ServiceLinkView {
  linkId: string
  taskId: string
  requesterDomain: string
  executorDomain: string
  executorUnitId: string
  kind: ServiceLinkKind
  acceptanceStatements: string[]
  responseDueAt: number | null
  state: 'pending_review' | 'reviewed' | 'accepted' | 'cancelled'
  stale: boolean
  overdue: boolean
  signatures: ServiceLinkSignature[]
  acceptance: ServiceLinkAcceptance | null
  cancellation: ServiceLinkCancellation | null
  invalidAcceptance: boolean
}

/** 投影上下文：由调用方注入（Task 2 的 serviceLinkContext 为生产实现）。 */
export interface ServiceLinkProjectionContext {
  latestRunIdOf: (taskId: string) => string | null
  taskStatusOf: (taskId: string) => string | null
}

/** 服务链接创建输入（客户端可见面）：发起域/执行单元类型来自服务端解析，不在输入里。 */
export interface ServiceLinkInput {
  taskId: string
  executorDomain: string
  executorUnitId: string
  kind: ServiceLinkKind
  acceptanceStatements: string[]
  responseDueAt: number | null
}

/** 校验事实（服务端解析结果）：发起域来自根任务所属看板，执行单元类型来自责任卡。 */
export interface ServiceLinkFacts {
  requesterDomain: string
  executorUnitType: ServiceLinkUnitType
}

// ---------- 内部工具（纯函数） ----------

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
const nonEmpty = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const oneOf = <T extends string>(allowed: readonly T[], v: unknown): v is T =>
  (allowed as readonly string[]).includes(v as string)

function parseUnitType(v: unknown): ServiceLinkUnitType | null {
  return v === 'assistant' || v === 'post' ? v : null
}

/** assistant → 主责单签；post 与未知（旧账缺字段）→ 双签保守处理：缺信息不得宣称已复核。 */
function requiredRolesOf(unitType: ServiceLinkUnitType | null): ServiceLinkReviewRole[] {
  return unitType === 'assistant' ? ['primary'] : ['primary', 'reviewer']
}

interface LinkAccrual {
  linkId: string
  taskId: string
  requesterDomain: string
  executorDomain: string
  executorUnitId: string
  executorUnitType: ServiceLinkUnitType | null
  kind: ServiceLinkKind
  acceptanceStatements: string[]
  responseDueAt: number | null
  signatures: ServiceLinkSignature[]
  signatureKeys: Set<string>
  acceptances: ServiceLinkAcceptance[]
  cancellation: ServiceLinkCancellation | null
}

/** 上下文读取包一层 try/catch：调用方注入的函数抛错时投影仍不抛（返回 null）。 */
function latestRunIdOf(context: ServiceLinkProjectionContext, taskId: string): string | null {
  try {
    const runId = context?.latestRunIdOf?.(taskId)
    return typeof runId === 'string' ? runId : null
  } catch {
    return null
  }
}

/** 任务状态读取同款 fail-soft：读不到按 null（非终态）处理——不猜任务已完成。 */
function taskStatusOf(context: ServiceLinkProjectionContext, taskId: string): string | null {
  try {
    const status = context?.taskStatusOf?.(taskId)
    return typeof status === 'string' ? status : null
  } catch {
    return null
  }
}

// ---------- 只读投影 ----------

/**
 * 按 linkId 聚合服务链接事件为视图数组（created 出现顺序）。
 * 状态推导见 spec 批二节与用户裁决：cancelled 覆盖一切；accepted 仅当当前 run 复核齐备、
 * 未 stale 且接受事件 runId 一致；其余按 reviewed/pending_review 区分。
 * now 可选：缺省不读墙钟（overdue 恒 false），需要逾期标记的调用方显式传入当前时刻。
 */
export function projectServiceLinks(
  events: readonly ServiceLinkEvent[],
  context: ServiceLinkProjectionContext,
  now?: number,
): ServiceLinkView[] {
  const links = new Map<string, LinkAccrual>()

  for (const event of Array.isArray(events) ? events : []) {
    if (!isRecord(event)) continue
    const payload = isRecord(event.payload) ? event.payload : null
    if (!payload) continue

    switch (event.type) {
      case 'service_link_created': {
        const linkId = payload.linkId
        const taskId = payload.taskId
        if (!nonEmpty(linkId) || !nonEmpty(taskId)) break
        // 同 linkId 重复创建：首条为准（linkId 由创建方作幂等键）。
        if (links.has(linkId)) break
        const statements = Array.isArray(payload.acceptanceStatements)
          ? payload.acceptanceStatements.filter(nonEmpty)
          : []
        links.set(linkId, {
          linkId,
          taskId,
          requesterDomain: nonEmpty(payload.requesterDomain) ? payload.requesterDomain : '',
          executorDomain: nonEmpty(payload.executorDomain) ? payload.executorDomain : '',
          executorUnitId: nonEmpty(payload.executorUnitId) ? payload.executorUnitId : '',
          executorUnitType: parseUnitType(payload.executorUnitType),
          kind: oneOf(SERVICE_LINK_KINDS, payload.kind) ? payload.kind : 'other',
          acceptanceStatements: statements,
          responseDueAt: finite(payload.responseDueAt) ? payload.responseDueAt : null,
          signatures: [],
          signatureKeys: new Set(),
          acceptances: [],
          cancellation: null,
        })
        break
      }
      case 'service_link_delivery_reviewed': {
        const link = typeof payload.linkId === 'string' ? links.get(payload.linkId) : undefined
        if (!link) break // 无 created 的孤儿事件忽略
        const role = payload.role
        const personId = payload.personId
        const runId = payload.runId
        if (role !== 'primary' && role !== 'reviewer') break
        if (!nonEmpty(personId) || !nonEmpty(runId)) break
        // 按 (personId, role, runId) 去重：重放/重复签署幂等，保留首次 signedAt。
        const key = `${personId}\u0000${role}\u0000${runId}`
        if (link.signatureKeys.has(key)) break
        link.signatureKeys.add(key)
        link.signatures.push({
          personId,
          role,
          runId,
          signedAt: finite(payload.signedAt) ? payload.signedAt : finite(event.at) ? event.at : 0,
        })
        break
      }
      case 'service_link_business_accepted': {
        const link = typeof payload.linkId === 'string' ? links.get(payload.linkId) : undefined
        if (!link) break
        // 取消是终止态：取消后的接受事件不再记为有效接受（不计入 acceptances）。
        if (link.cancellation) break
        const runId = payload.runId
        if (!nonEmpty(runId)) break
        link.acceptances.push({
          acceptedBy: nonEmpty(payload.acceptedBy)
            ? payload.acceptedBy
            : typeof event.actor === 'string' ? event.actor : '',
          runId,
          acceptedAt: finite(event.at) ? event.at : 0,
        })
        break
      }
      case 'service_link_cancelled': {
        const link = typeof payload.linkId === 'string' ? links.get(payload.linkId) : undefined
        if (!link) break
        if (link.cancellation) break // 取消是终止态：后到取消/接受不再改写
        link.cancellation = {
          reason: typeof payload.reason === 'string' ? payload.reason : '',
          cancelledAt: finite(event.at) ? event.at : 0,
          cancelledBy: typeof event.actor === 'string' ? event.actor : '',
        }
        break
      }
      default:
        break
    }
  }

  const views: ServiceLinkView[] = []
  for (const link of links.values()) {
    const currentRunId = latestRunIdOf(context, link.taskId)
    const signatures = link.signatures
    // stale 按最新一条签名判定（数组按事件顺序追加）：新交付重新签署后旧签名自然失效，
    // 不再让历史上的旧 run 签名永久污染；无签名或最新签名属当前 run 即不 stale。
    const latestSignature = signatures.length ? signatures[signatures.length - 1] : null
    const stale = latestSignature !== null && latestSignature.runId !== currentRunId
    // 当前 run 内按角色取首位签署人。post 型双签必须由不同自然人完成：同一人先后签
    // primary 与 reviewer（责任卡换人可造成角色漂移）不构成复核。
    const signerByRole = new Map<ServiceLinkReviewRole, string>()
    for (const s of signatures) {
      if (s.runId !== currentRunId) continue
      if (!signerByRole.has(s.role)) signerByRole.set(s.role, s.personId)
    }
    const requiredRoles = requiredRolesOf(link.executorUnitType)
    const signerIds = requiredRoles.map((role) => signerByRole.get(role))
    const reviewed =
      signerIds.every((id): id is string => typeof id === 'string' && id.length > 0) &&
      new Set(signerIds).size === signerIds.length
    // 多次接受取最后一条：旧 run 的接受被新交付覆盖，只有当前 run 的接受可成立。
    const acceptanceRecord = link.acceptances.length
      ? link.acceptances[link.acceptances.length - 1]
      : null
    // 任务重开（status 离开 done/archived）使旧接受失效：接受是「已完成交付」的确认，
    // 同 run 重新打开任务后必须重新接受，不能沿用旧账宣称 accepted。
    const status = taskStatusOf(context, link.taskId)
    const terminal = status === 'done' || status === 'archived'
    const invalidAcceptance =
      acceptanceRecord !== null &&
      (acceptanceRecord.runId !== currentRunId || !terminal)
    const accepted =
      acceptanceRecord !== null &&
      !invalidAcceptance &&
      reviewed &&
      !stale
    const state = link.cancellation
      ? 'cancelled'
      : accepted
        ? 'accepted'
        : reviewed
          ? 'reviewed'
          : 'pending_review'
    // now 缺省=不做逾期判定（纯投影不读墙钟）；调用方要用逾期标记必须显式传入时刻。
    const overdue =
      !accepted &&
      !link.cancellation &&
      link.responseDueAt !== null &&
      typeof now === 'number' &&
      Number.isFinite(now) &&
      now > link.responseDueAt

    views.push({
      linkId: link.linkId,
      taskId: link.taskId,
      requesterDomain: link.requesterDomain,
      executorDomain: link.executorDomain,
      executorUnitId: link.executorUnitId,
      kind: link.kind,
      acceptanceStatements: [...link.acceptanceStatements],
      responseDueAt: link.responseDueAt,
      state,
      stale,
      overdue,
      signatures: signatures.map((s) => ({ ...s })),
      acceptance: acceptanceRecord ? { ...acceptanceRecord } : null,
      cancellation: link.cancellation ? { ...link.cancellation } : null,
      invalidAcceptance,
    })
  }
  return views
}

// ---------- 输入校验 ----------

/**
 * 创建输入校验：返回问题码数组，空数组=可接受；不抛异常。
 * 问题码：input_not_object | kind_invalid | task_id_required |
 * executor_domain_required | executor_unit_id_required | requester_domain_required |
 * same_domain | acceptance_statements_required | response_due_at_invalid。
 * same_domain：同域不是跨团队服务链接（用户裁决）。
 */
export function validateServiceLinkInput(
  input: unknown,
  facts: ServiceLinkFacts,
): { problems: string[] } {
  if (!isRecord(input)) return { problems: ['input_not_object'] }
  const problems: string[] = []

  if (!oneOf(SERVICE_LINK_KINDS, input.kind)) problems.push('kind_invalid')
  if (!nonEmpty(input.taskId)) problems.push('task_id_required')
  if (!nonEmpty(input.executorDomain)) problems.push('executor_domain_required')
  if (!nonEmpty(input.executorUnitId)) problems.push('executor_unit_id_required')

  const requesterDomain = isRecord(facts) ? facts.requesterDomain : undefined
  if (!nonEmpty(requesterDomain)) problems.push('requester_domain_required')
  else if (nonEmpty(input.executorDomain) && input.executorDomain.trim() === requesterDomain.trim())
    problems.push('same_domain')

  const statements = input.acceptanceStatements
  if (!Array.isArray(statements) || !statements.some(nonEmpty))
    problems.push('acceptance_statements_required')

  // 期限三态：null=无期限；正有限数=期限；0/负数/NaN/Infinity 一律拒绝。
  if (!(input.responseDueAt === null || (finite(input.responseDueAt) && input.responseDueAt > 0)))
    problems.push('response_due_at_invalid')

  return { problems }
}
