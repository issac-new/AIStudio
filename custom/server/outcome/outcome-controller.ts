// custom/server/outcome/outcome-controller.ts
// Outcome 域 REST 控制器与 OUTCOME_WORKBENCH 功能门（spec 2026-11-19-ai-native-
// operating-model-design.md §4.2/§4.6；批一 Task 7）。
//
// 端点表（简报逐字，前缀 /api/hermes/outcomes）：
//   GET  /                    —— 列表，query status/rootTaskId/owner 过滤（行级 readScope，T1 补）
//   POST /                    —— 创建（clientRequestId 幂等；rootTaskId 冲突 409）
//   GET  /:id                 —— 合同详情（批三 T2 起附 team 面：当前团队或 null）
//   PUT  /:id                 —— 修订（expectedVersion 乐观并发）
//   PUT  /:id/team            —— 团队确认（批三 T2：owner only；expectedVersion 409；
//                                 changeReason 必填；validateTeam 422；状态门 active/observing；
//                                 内容幂等；成功 200 返回新团队）
//   POST /:id/transitions     —— 状态迁移（eventId 幂等；非法 422 problems）
//   POST /:id/measurements    —— 测量提交（measurementId 幂等；evidenceRefs 必填）
//   GET  /:id/measurements    —— 测量读面（?measureId= 过滤；当前版本优先全量＋每 measure 最新摘要）
//   POST /:id/settlement      —— 结算提案（settlementId 幂等；unknown 须 gapNote+nextReviewAt；
//                                 校验通过后返回 202 与提案号，验证责任人联签后才入账）
//   GET  /:id/co-sign         —— 当前待联签提案（责任人/验证责任人见提案内容，其他人只见提案号）
//   POST /:id/co-sign         —— 验证责任人以本人登录身份联签 { proposalId }；重跑全部校验后落账
//   GET  /:id/settlement      —— 结算读面（最新有效结算＋历史 superseded 链）
//   POST /:id/context-snapshots —— 生成最小上下文快照（sha256 内容幂等）
//   GET  /:id/context         —— 快照列表（?snapshotId= 指定取全量）
//   GET  /:id/contribution    —— 贡献事实五面 fail-soft＋评审结论面恒 unavailable（批三 T5）
//   POST /:id/contribution-reviews —— 人署名贡献评价（批三 T5：human-entry 唯一；
//                                 owner-or-verifier；person 自评拒；reviewId 幂等）
//   GET  /:id/service-links   —— 服务链接列表（FDE 批二 T3：登录可读，看板不可读 503）
//   POST /:id/service-links   —— 创建服务链接（FDE 批二 T3：owner only；linkId 幂等）
//   POST /:id/service-links/:linkId/delivery-review —— 专业复核（批二 T4：责任卡主责/
//                                 复核人签署；reviewId 幂等；绑定服务端最新 runId）
//   POST /:id/service-links/:linkId/business-acceptance —— 业务接受（批二 T4：owner only；
//                                 复核齐备且未 stale、任务终态；acceptanceId 幂等）
//   POST /:id/service-links/:linkId/cancellation —— 取消（批二 T4：owner only；理由 ≥10 字；
//                                 cancellationId 幂等；不取消任务）
//
// 纪律：
// - 功能门：OUTCOME_WORKBENCH≠1 → 全端点 404 {code:'outcome_workbench_disabled'}（每请求
//   动态读 env，不缓存；fail 用 custom/server/lib/http，K19 信封）。
// - 权限（spec §4.6 + 任务裁决）：激活/修订/取消/结算/团队确认=ownerPersonId；observing
//   迁移与测量提交=owner 或 verificationOwnerId；actor 一律取服务端身份（ctx.state.user，
//   approval-inbox pending-controller actorOf 先例），客户端传入 signedBy/actor/recordedBy
//   一律忽略（白名单挑键实现）。owner/verifier 判权时还须在 people 名单中 active——
//   停用的人不得操作（spec §4.6「人员必须 active」）。
// - 不可变消费：applyReopen 返回新对象，本控制器不就地改嵌套；重开无专门路由（简报未列），
//   以导出函数 reopenOutcome 提供可调用面，由 Task 10 根任务重开外部触发。
// - 撕裂自愈：先账后物写序下「事件已落、contract.json 未写」由重放命中自愈——
//   eventId/settlementId 命中时校验合同状态与事件结果一致，撕裂（合同停在事件
//   from 态）则补写合同完成自愈（对齐 store create/快照的撕裂自愈语义）；合同已
//   演进到其他状态（如重开回 active）则如实返回原事件不回滚。
// - 幂等键作用域：clientRequestId 以 `${actor}:${clientRequestId}` 组合键落账与查定
//   （I2 裁决）——异 actor 重放同键不得命中他人合同；存量无组合键数据无需迁移。
// - 读面 authz（批二 T1，spec 批二 §一）：GET /、/:id、/:id/context、/:id/measurements、
//   /:id/settlement——owner/verifier（authz 同源判权：合同字段→people active 校验）得
//   readScope:'full' 全量；其他登录用户 200 但 readScope:'metadata' 脱去敏感内容
//   （最小集：合同 measures[].definition、快照 content 整体、测量 evidenceRefs、结算
//   rationale/gapNote——快照物化文本与 C1 保护面对齐）；列表面 readScope 行级（混合
//   归属）；功能门/404 语义不变。
// - 归属证明（spec §4.6）：opts.verifyRootTask 注入面返回 null（不可证明）默认
//   422 ownership_unavailable，env OUTCOME_ALLOW_UNVERIFIED_ROOT=1 显式放行（批一
//   试点/测试用，Task 10 接真实现后不再需要）；{ok:false}=可证明且不归属，永不放行。
//   根任务归属（批一变更 6，规格 2026-12-09-critical-retro-batch1-stop-loss）：非超管
//   发起人须为根任务的创建人或负责人，且 ownerPersonId 须为发起人本人。
// - 两段式联签（批一变更 6）：结算与冻结字段修订都由责任人发起提案（事件
//   cosign_proposed，响应 202，合同不变），验证责任人调 POST /:id/co-sign 后才落账
//   （事件 cosign_recorded）。请求体里的 coSign 字符串一律忽略——联签只认登录身份。
import Router from '@koa/router'
import type { Context } from 'koa'
import type { PlatformPrincipal } from '../../platform/contracts/identity'
import { readdirSync } from 'fs'
import { join } from 'path'
import { atomicWriteJson } from '../lib/fs-store'
import { bodyOf, created, fail, ok } from '../lib/http'
import { loadBoardOwnership } from '../a2a/board-ownership'
import type { BoardOwnershipEntry } from '../a2a/board-ownership'
import { kanbanReadability } from '../governance/governance-analytics'
import { activePersonIds, listPeople } from '../agentidentity/people'
import { getIdentity, listIdentities, rosterStatus } from '../agentidentity/agent-identity'
import type { AgentIdentity } from '../agentidentity/agent-identity'
import { stageOf } from '../agentidentity/lifecycle'
import { al5Configured } from '../agentidentity/roster-gaps'
import { assessUnitDispatchGate, DISPATCH_GATE_MODE_ENV } from '../agentidentity/dispatch-gate'
import { appendContributionReview, listContributionReviews } from '../agentidentity/judgments'
import type { ContributionReviewInput, ContributionReviewRecord } from '../agentidentity/judgments'
import { listCandidates, listInjectionLog } from '../expcandidates/exp-store'
import { listAllContracts,
  appendEvent,
  appendMeasurement,
  appendSnapshot,
  canonicalJson,
  confirmTeam,
  createContract,
  getContract,
  getTeam,
  listEvents,
  listMeasurements,
  listSnapshots,
  outcomeStoreRoot,
  updateContract,
} from './outcome-store'
import { applyReopen, transitionGuards } from './state-machine'
import { buildMinimalSnapshot, DEFAULT_DECISION_POLICY_VERSION } from './snapshot'
import type { SnapshotTaskSummary } from './snapshot'
import { collectOutcomeAdmission } from './admission-view'
import type { OutcomeAdmissionView } from './admission-view'
import {
  bindOutcomeFamily,
  rootTaskSummary,
  snapshotPeopleRows,
  tasksByOutcomeStrict,
  tasksTerminalOf,
  verifyRootTaskFor,
} from './kanban-resolution'
import type { RootTaskActor, RootTaskOwnership } from './kanban-resolution'
import {
  projectServiceLinks,
  validateServiceLinkInput,
} from './service-link'
import type {
  ServiceLinkCancellation,
  ServiceLinkCreatedPayload,
  ServiceLinkEventType,
  ServiceLinkKind,
  ServiceLinkProjectionContext,
  ServiceLinkReviewRole,
  ServiceLinkView,
} from './service-link'
import {
  kanbanRoot,
  resolveExecutorUnit,
  resolveRequesterDomain,
  serviceLinkContext,
  taskRunFacts,
} from './service-link-resolution'
import type {
  ExecutorUnitResolution,
  RequesterDomainFacts,
  TaskRunFacts,
} from './service-link-resolution'
import { suggestVerdict, validateSettlementInput, latestCurrentMeasurement, checkOperationalReadiness } from './settlement'
import { ACCEPTANCE_FROZEN_STATUSES, frozenAcceptanceTouched } from './validate'
import { validateTeam } from './team-validate'
import { OUTCOME_STATUSES } from './types'
import type {
  OutcomeContract,
  OutcomeMeasurement,
  OutcomeStatus,
  OutcomeTeam,
  OutcomeTeamMember,
  OutcomeTeamStatus,
} from './types'
import type { OutcomeEvent } from './outcome-store'

// ---------- 服务链接注入面（FDE 批二 Task 3） ----------

/** 三处读源可用性（候选/列表共用）：false=源缺席或不可读，调用方如实展示缺口，
 *  不得把空集当「零数据」或反过来编造候选。 */
export interface ServiceLinkSources {
  registry: boolean
  identity: boolean
  board: boolean
}

/** 候选执行单元：unitType 只报身份册声明值（缺省 null）；解析侧对缺省值按 post
 *  保守处理，候选面不替卡主补声明。 */
export interface ServiceLinkCandidateUnit {
  unitId: string
  name: string
  unitType: 'assistant' | 'post' | null
  stage: string
}

/** 看板库可读性三态探针结果（governance-analytics.kanbanReadability 的注入面形状）：
 *  readable=全部库可查；no_db=一个库都没找到；unreadable=找到但至少一个打不开。 */
export interface ServiceLinkReadabilityResult {
  state: string
  unreadable?: number
}

/** 候选端点载荷：域/单元来自注册表与身份册，任务来自本 outcome 关联看板任务。
 *  看板库不可读时 sources.board=false、tasks=[] 并附非空 boardProblem——缺源与
 *  「本结果确实没有任务」分开报，不拿空集冒充读成功。 */
export interface ServiceLinkCandidates {
  domains: Array<{ domain: string; board: string }>
  unitsByDomain: Record<string, ServiceLinkCandidateUnit[]>
  tasks: Array<{ id: string; status: string }>
  sources: ServiceLinkSources
  boardProblem?: string
}

/** 服务链接解析/投影注入面：生产缺省 import service-link-resolution 真实现；
 *  测试可注入最小 deps（candidates 可选，缺省走真实候选投影；kanbanReadability
 *  可选，缺省走 governance-analytics 真实三态探针，入参为看板根；taskRunFacts
 *  可选，缺省走 service-link-resolution 真实现——复核绑定 run、接受校验任务终态）。 */
export interface ServiceLinkDeps {
  resolveRequesterDomain: (rootTaskId: string) => RequesterDomainFacts | null
  resolveExecutorUnit: (domain: string, unitId: string) => ExecutorUnitResolution
  serviceLinkContext: () => ServiceLinkProjectionContext
  taskRunFacts?: (taskId: string) => TaskRunFacts
  candidates?: () => ServiceLinkCandidates
  kanbanReadability?: (home: string) => Promise<ServiceLinkReadabilityResult>
}

/** 服务链接写端点公共前导选项（批二 T4 审查修复）：三条写路由共用同一 gate 序列，
 *  各路由只声明鉴权模式、幂等键、文案与「已取消」处置，避免门序再次分叉。 */
interface ServiceLinkWriteOptions {
  /** 鉴权模式：login=仅登录身份（401）；owner=结果责任人（403，含在岗校验）。 */
  authzMode: 'login' | 'owner'
  /** 幂等键字段名；与 eventType 一起决定重放扫描面。 */
  idKey: 'reviewId' | 'acceptanceId' | 'cancellationId'
  eventType: ServiceLinkEventType
  /** owner 模式的 403 文案；login 模式的 401 文案（unauthenticatedMessage）。 */
  forbiddenMessage: string
  unauthenticatedMessage?: string
  /** 幂等键畸形（422 invalid_input）与看板不可读（503）的端点文案。 */
  invalidMessage: string
  boardMessage: string
  /** 已取消链接：reject=复核/接受 409 link_cancelled；allow=取消端点按幂等终态处理。 */
  onCancelled: 'reject' | 'allow'
}

/** 公共前导成功返回的上下文；helper 失败或重放时已写响应并返回 null。 */
interface ServiceLinkWriteContext {
  contract: OutcomeContract
  actor: string
  outcomeId: string
  linkId: string
  /** 已 trim 的幂等键值（重放扫描与落账共用）。 */
  idValue: string
  body: Record<string, unknown>
  events: OutcomeEvent[]
  createdEvent: OutcomeEvent
  /** 链接已取消（仅取消端点会以 true 返回；复核/接受在 helper 内已 409）。 */
  cancelled: boolean
}

/** 控制器注入面：observing 迁移的 allTasksTerminal 守卫由 Task 10 的 tasksByOutcome
 *  提供，批一以注入接口承接（缺省 fail-closed 返回 false）；taskSummaryOf 供快照
 *  resolve.task（缺省 null=任务源不可用，快照端点如实 422 不造假）。 */
export interface OutcomeControllerOptions {
  tasksTerminalOf?: (outcomeId: string) => boolean
  taskSummaryOf?: (rootTaskId: string) => SnapshotTaskSummary | null
  /** 根任务归属证明（spec §4.6）：null=不可证明（默认 422 ownership_unavailable，
   *  env OUTCOME_ALLOW_UNVERIFIED_ROOT=1 显式放行，批一试点/测试用，Task 10 接
   *  真实现后不再需要）；{ok:false}=可证明且不归属当前部署，永不放行。
   *  第二参是发起人（登录名与档位名单，批一变更 6）：{ok:true} 时附 actorRelated，
   *  非超管发起人须为根任务创建人或负责人才放行；未附该位按未证明处理。 */
  verifyRootTask?: (rootTaskId: string, actor: RootTaskActor) => RootTaskOwnership | null
  /** 政策版本标识：批一无政策存储，缺省固定标识；接正身后由调用方注入。 */
  decisionPolicyVersion?: string
  /** 场景准入只读投影注入面（批一 Task 4）：缺省走 collectOutcomeAdmission
   *  （唯一 IO 入口，源失败不抛）；测试可注入确定性投影。 */
  admissionOf?: (contract: OutcomeContract) => OutcomeAdmissionView | null
  /** 服务链接解析/投影注入面（FDE 批二 Task 3）：缺省走 service-link-resolution
   *  真实现；测试注入可避免依赖真实注册表/身份册/看板。 */
  serviceLinkDeps?: ServiceLinkDeps
}

/** 服务端身份（pending-controller actorOf 先例）：登录名即 person id 命名空间。 */
function actorOf(ctx: Context): string {
  return ctx.state?.user?.username ?? 'anonymous'
}

const nonEmpty = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0
const isStrArray = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === 'string')

/** 合同可由客户端提供的字段白名单：服务端管理面（schemaVersion/version/status/
 *  createdAt/updatedAt）与身份冒用面（signedBy/actor/recordedBy）一律不在此列——
 *  白名单外的键直接丢弃，客户端冒传被静默忽略而非污染合同。
 *  D4（FDE 批二）：rollbackTrigger 入白名单——创建或修订时登记回滚触发条件，
 *  结算就绪门要求非空（存量合同可在 observing 期经 PUT 补登）。 */
const CONTRACT_INPUT_FIELDS = [
  'rootTaskId',
  'title',
  'valueStatement',
  'ownerPersonId',
  'processRef',
  'measures',
  'acceptance',
  'scope',
  'riskTier',
  'defaultReversibility',
  'verificationOwnerId',
  'contextPolicy',
  'learningOptIn',
  'rollbackTrigger',
] as const

function pickFields(body: Record<string, unknown>, fields: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const k of fields) if (k in body) out[k] = body[k]
  return out
}

/** owner/verifier 判权（含 active 校验）：mode=owner 仅结果责任人；
 *  owner-or-verifier 验证责任人亦可（observing 迁移/测量/快照，spec §4.6）。 */
function authz(contract: OutcomeContract, actor: string, mode: 'owner' | 'owner-or-verifier'): boolean {
  if (!activePersonIds().has(actor)) return false
  if (actor === contract.ownerPersonId) return true
  return mode === 'owner-or-verifier' && actor === contract.verificationOwnerId
}

/** owner/verifier 入册校验（创建/修订换人时）：给定的 personId 须在名单中 active。 */
function activeProblemsFor(ids: string[]): string[] {
  const active = activePersonIds()
  return ids.filter((id) => !active.has(id)).map(
    (id) => `${id} 未在人员名单中激活（owner/verifier 必须为 active 自然人，spec §4.6）`,
  )
}

// ---------- 两段式联签（批一变更 6，规格 2026-12-09-critical-retro-batch1-stop-loss） ----------

type CoSignKind = 'settlement' | 'frozen_revision'

/** 账上的提案（事件 cosign_proposed 的 payload）：结算提案的 input 是过了入参校验的
 *  结算字段；冻结修订提案的 input 是修订补丁与期望版本，另带触碰的冻结字段清单。 */
interface CoSignProposalPayload {
  proposalId: string
  kind: CoSignKind
  /** 提案所基于的合同版本——联签时合同版本已前进即判过期。 */
  baseVersion: number
  input: Record<string, unknown>
  touched?: string[]
}

interface CoSignRecord {
  proposal: CoSignProposalPayload
  proposedBy: string
  proposedAt: number
  recorded: boolean
}

/** 对外的待联签视图：提案内容只给责任人/验证责任人（读面 full 档）。 */
interface CoSignView {
  proposalId: string
  kind: CoSignKind
  proposedBy: string
  proposedAt: number
  touched?: string[]
  input?: Record<string, unknown>
}

/** 结算落账被拒（入参、复审时间、运营就绪门、写盘失败）：带建议状态码与原因码，
 *  由联签路由转成统一失败响应；落账助手自己不拼失败结果对象。 */
class SettleRefused extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code: string,
    readonly problems?: string[],
  ) {
    super(message)
    this.name = 'SettleRefused'
  }
}

const newProposalId = (): string => `csp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`

/** 最新一条提案及它是否已被联签；账上没有提案返回 null。 */
function latestCoSignOf(id: string): CoSignRecord | null {
  let proposal: CoSignProposalPayload | null = null
  let proposedBy = ''
  let proposedAt = 0
  const recordedIds = new Set<string>()
  for (const e of listEvents(id)) {
    if (e.type === 'cosign_proposed') {
      proposal = e.payload as unknown as CoSignProposalPayload
      proposedBy = e.actor
      proposedAt = e.at
    } else if (e.type === 'cosign_recorded') {
      recordedIds.add(String((e.payload as { proposalId?: unknown }).proposalId ?? ''))
    }
  }
  if (!proposal) return null
  return { proposal, proposedBy, proposedAt, recorded: recordedIds.has(proposal.proposalId) }
}

/** 当前待联签的提案：最新一条、未被联签、且基于合同当前版本。后两条不满足都不算。 */
function pendingCoSignOf(id: string, contract: OutcomeContract): CoSignRecord | null {
  const latest = latestCoSignOf(id)
  if (!latest || latest.recorded || latest.proposal.baseVersion !== contract.version) return null
  return latest
}

function coSignViewOf(record: CoSignRecord, scope: OutcomeReadScope): CoSignView {
  return {
    proposalId: record.proposal.proposalId,
    kind: record.proposal.kind,
    proposedBy: record.proposedBy,
    proposedAt: record.proposedAt,
    ...(record.proposal.touched ? { touched: record.proposal.touched } : {}),
    ...(scope === 'full' ? { input: record.proposal.input } : {}),
  }
}

/** 责任人提案入账；返回对外视图，写入失败返回 null（调用方回 500）。 */
function proposeCoSign(
  id: string,
  contract: OutcomeContract,
  actor: string,
  kind: CoSignKind,
  input: Record<string, unknown>,
  touched?: string[],
): CoSignView | null {
  const payload: CoSignProposalPayload = {
    proposalId: newProposalId(), kind, baseVersion: contract.version, input, ...(touched ? { touched } : {}),
  }
  const appended = appendEvent(id, 'cosign_proposed', { ...payload }, actor, contract.version)
  if (!appended.ok || !appended.event) return null
  return {
    proposalId: payload.proposalId, kind, proposedBy: actor, proposedAt: appended.event.at,
    ...(touched ? { touched } : {}), input,
  }
}

// ---------- 读面 authz（批二 T1）：owner/verifier 全量、其他登录用户 metadata ----------

/** 读面档位：full=全量；metadata=200 但脱去敏感内容（脱敏清单见各投影函数）。 */
type OutcomeReadScope = 'full' | 'metadata'

/** 读面判权：与写面同源（authz 'owner-or-verifier'＝合同字段→people active 校验）。
 *  owner/verifier 得 'full'；其他登录用户（含未登录降级 anonymous）得 'metadata'。 */
const readScopeOf = (contract: OutcomeContract, actor: string): OutcomeReadScope =>
  authz(contract, actor, 'owner-or-verifier') ? 'full' : 'metadata'

// ---------- 服务链接候选与读源可用性（FDE 批二 Task 3） ----------

/** 本域四类服务事件：列表端点只取这四型投影，其他事件不进链接视图。 */
const SERVICE_LINK_EVENT_TYPES: readonly ServiceLinkEventType[] = [
  'service_link_created',
  'service_link_delivery_reviewed',
  'service_link_business_accepted',
  'service_link_cancelled',
]
const SERVICE_LINK_EVENT_TYPE_SET = new Set<string>(SERVICE_LINK_EVENT_TYPES)

/** 读源可用性三面：注册表/身份册/看板库。注册表与身份册各自独立探测；看板面取
 *  kanbanReadability 三态探针（文件存在≠可读——坏档必须显式报 false）。 */
function serviceLinkSources(boardReadable: boolean): ServiceLinkSources {
  let registry = false
  try {
    registry = loadBoardOwnership().available
  } catch {
    registry = false
  }
  let identity = true
  try {
    listIdentities()
  } catch {
    identity = false
  }
  return { registry, identity, board: boardReadable }
}

/** 看板不可读的对外文案（no_db 与 unreadable 分开报，不拿「无任务」冒充）。 */
function boardProblemOf(readability: ServiceLinkReadabilityResult): string {
  if (readability.state === 'no_db') return '没有可读看板库'
  if (readability.state === 'unreadable') {
    const count =
      typeof readability.unreadable === 'number' && readability.unreadable > 0
        ? readability.unreadable
        : 1
    return `${count} 个看板库打不开`
  }
  return `看板库不可读（${readability.state}）`
}

/** 严格扫描缺口文案：读失败与缺列分开计数，不把「读不到」说成「本结果无任务」。 */
function boardScanProblemOf(scan: { unreadable: number; schemaMissing: number }): string {
  const parts: string[] = []
  if (scan.unreadable > 0) parts.push(`${scan.unreadable} 个看板库读失败`)
  if (scan.schemaMissing > 0) parts.push(`${scan.schemaMissing} 个看板库缺少 outcome_id 列`)
  return parts.length ? `看板任务读取不完整：${parts.join('，')}` : '看板任务读取不完整'
}

/** 列表 metadata 档脱敏：验收陈述（需求方业务内容）与取消理由（自由文本）不对外；
 *  签名保留 personId/role/runId/signedAt，取消保留时间与取消人（状态可判读所需）。 */
function redactServiceLink(link: ServiceLinkView): ServiceLinkView {
  const redacted: ServiceLinkView = { ...link, acceptanceStatements: [] }
  if (redacted.cancellation) {
    // 投影类型要求 reason 必填（全量档正身），脱敏档按视图裁剪后补类型断言。
    redacted.cancellation = {
      cancelledAt: redacted.cancellation.cancelledAt,
      cancelledBy: redacted.cancellation.cancelledBy,
    } as ServiceLinkCancellation
  }
  return redacted
}

/** 身份册声明值（assistant/post）；缺省/未知一律 null——候选面如实报缺口，不替卡主补声明。 */
function declaredUnitTypeOf(identity: AgentIdentity): 'assistant' | 'post' | null {
  const raw = identity.responsibilityCard?.unitType
  return raw === 'assistant' || raw === 'post' ? raw : null
}

/** 候选投影（生产缺省）：注册表域 → profiles 关联身份册单元；任务取本 outcome 关联任务。
 *  看板三态非 readable 时 tasks=[]、sources.board=false 并附 boardProblem——空集不是
 *  「本结果无任务」的证据。注册表/身份册单源失败同样返回空集并在 sources 标记 false，
 *  不猜数不 500。 */
function buildServiceLinkCandidates(
  outcomeId: string,
  readability: ServiceLinkReadabilityResult,
): ServiceLinkCandidates {
  const boardReadable = readability.state === 'readable'
  const sources = serviceLinkSources(boardReadable)
  let boardProblem = boardReadable ? undefined : boardProblemOf(readability)
  let entries: BoardOwnershipEntry[] = []
  if (sources.registry) {
    try {
      const report = loadBoardOwnership()
      if (report.available) entries = report.entries
    } catch {
      entries = []
    }
  }
  let identities: AgentIdentity[] = []
  if (sources.identity) {
    try {
      identities = listIdentities()
    } catch {
      identities = []
    }
  }
  const domains = entries.map((e) => ({ domain: e.domain, board: e.board }))
  const unitsByDomain: Record<string, ServiceLinkCandidateUnit[]> = {}
  for (const entry of entries) {
    unitsByDomain[entry.domain] = identities
      .filter((i) => entry.profiles.includes(i.name) || entry.profiles.includes(i.id))
      .map((i) => ({
        unitId: i.id,
        name: i.name,
        unitType: declaredUnitTypeOf(i),
        stage: stageOf(i),
      }))
  }
  let tasks: Array<{ id: string; status: string }> = []
  if (boardReadable) {
    try {
      // 严格扫描：缺 outcome_id 列/单板读失败都按「本面不可用」报，不拿空集冒充
      // 「本结果无任务」。全部可读时行为与 tasksByOutcome 一致。
      const scan = tasksByOutcomeStrict(outcomeId, { home: kanbanRoot() })
      if (scan.available) {
        tasks = scan.rows.map((t) => ({ id: t.id, status: t.status }))
      } else {
        tasks = []
        sources.board = false
        boardProblem = boardScanProblemOf(scan)
      }
    } catch {
      // 探针言可读但任务枚举仍失败（竞态/坏档）：不冒充零任务
      tasks = []
      sources.board = false
      boardProblem = '看板任务读取失败'
    }
  }
  return { domains, unitsByDomain, tasks, sources, ...(boardProblem ? { boardProblem } : {}) }
}

// ---------- 场景准入投影挂接（批一 Task 4，spec 2026-12-02 §2.1） ----------

/** 降级对象：投影抛异常或不可用时的诚实形态（不伪装成空账可用的成功读数）。 */
function degradedAdmission(nodeId: string, problem: string): OutcomeAdmissionView {
  return {
    available: false,
    nodeId,
    current: null,
    latestSignature: null,
    signatureState: 'unknown',
    problems: [problem],
  }
}

/** 合同附带的准入投影（POST 成功/重放、PUT 成功、GET 详情共用）。无 processRef
 *  不返回 admission 键；投影异常或 null 就地降级，不把合同读写整体打成 500。
 *  scope='metadata' 只给 available/nodeId/signatureState/problems 四字段——签署记录
 *  （含自然人理由）与规则明细不出站。 */
function admissionPayload(
  contract: OutcomeContract,
  opts: OutcomeControllerOptions,
  scope: OutcomeReadScope,
): { admission?: OutcomeAdmissionView } {
  const ref = contract.processRef
  if (!ref) return {}
  let view: OutcomeAdmissionView | null
  try {
    view = (opts.admissionOf ?? collectOutcomeAdmission)(contract)
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return { admission: degradedAdmission(ref.processId, `准入投影失败：${message}`) }
  }
  if (!view) return { admission: degradedAdmission(ref.processId, '准入投影不可用') }
  if (scope === 'full') return { admission: view }
  return {
    admission: {
      available: view.available,
      nodeId: view.nodeId,
      current: null,
      latestSignature: null,
      signatureState: view.signatureState,
      problems: view.problems,
    },
  }
}

/** metadata 态合同脱敏（批二 T1 敏感度最小集）：measures[].definition（度量口径
 *  文本）整体脱去；度量骨架（measureId/name/unit/operator/baseline/target/sourceRef）
 *  与合同其余字段保留——元数据消费面（身份/状态/骨架）不受影响。 */
function contractMetadata(c: OutcomeContract): Record<string, unknown> {
  const { measures, ...rest } = c
  return {
    ...rest,
    measures: measures.map((m) => {
      const { definition: _d, ...skeleton } = m
      return skeleton
    }),
  }
}

/** metadata 态测量行脱敏：evidenceRefs（证据引用可内嵌 token——sanitizeForSnapshot
 *  同款泄漏形态）脱去；测量事实骨架（measureId/actual/availability/时间戳）保留。 */
function measurementMetadata(m: OutcomeMeasurement): Record<string, unknown> {
  const { evidenceRefs: _e, ...rest } = m
  return rest
}

/** metadata 态结算脱敏：rationale/gapNote（自然人裁决理由与缺口说明文本）脱去；
 *  verdict/settlementId/签署身份与时间等骨架保留。最新结算与 superseded 链同权。 */
function settlementMetadata(s: Record<string, unknown>): Record<string, unknown> {
  const { rationale: _r, gapNote: _g, ...rest } = s
  return rest
}

/** metadata 态团队脱敏（批三 T2）：团队是「非敏感摘要」（成员表＋版本＋状态）——
 *  元数据级可见；changeReason 是人写理由文本，跟随 settlement rationale 脱敏模式脱去；
 *  updatedBy/updatedAt 骨架保留（签署身份与时间同权）。 */
function teamMetadata(t: OutcomeTeam): Record<string, unknown> {
  const { changeReason: _c, ...rest } = t
  return rest
}

/** 合同落盘（先账后物的「物」半边）：路径规则与 store 私有 contractFileOf 一致。 */
function persistContract(next: OutcomeContract): boolean {
  try {
    atomicWriteJson(join(outcomeStoreRoot(), next.outcomeId, 'contract.json'), next)
    return true
  } catch (err) {
    console.warn(`[outcome-controller] 合同落盘失败（${next.outcomeId}）：${err instanceof Error ? err.message : String(err)}`)
    return false
  }
}

/** 身份册快照行已收敛至 kanban-resolution.snapshotPeopleRows（Task 10：控制器与
 *  派发门同一身份投影单一事实源）。 */

// ---------- reopen 可调用面（不挂路由；简报无 reopen 端点，Task 10 外部触发） ----------

export interface ReopenOutcomeResult {
  ok: boolean
  code?: string
  problems?: string[]
  contract?: OutcomeContract
}

/** 根任务重开回退（spec §3.2）：settled/observing → active、旧结算标 superseded。
 *  applyReopen 消费按不可变（返回新对象）；supersededSettlementId 空串不写
 *  settlement_superseded 事件（observing 期重开且从未结算）。version 不递增
 *  （重开不是合同语义变更，spec §4.1）。 */
export function reopenOutcome(outcomeId: string, actor: string): ReopenOutcomeResult {
  const contract = getContract(outcomeId)
  if (!contract) return { ok: false, code: 'not_found', problems: ['合同不存在'] }
  const lastSettlement = listEvents(outcomeId, 'settlement_signed')
  const latestSettlementId =
    (lastSettlement[lastSettlement.length - 1]?.payload as { settlementId?: unknown } | undefined)
      ?.settlementId
  const reopened = applyReopen(
    contract,
    typeof latestSettlementId === 'string' ? latestSettlementId : '',
  )
  if (!reopened) {
    return {
      ok: false,
      code: 'illegal_transition',
      problems: [`仅 settled/observing 合同可重开（当前 ${contract.status}）`],
    }
  }
  if (reopened.supersededSettlementId) {
    const ev = appendEvent(
      outcomeId,
      'settlement_superseded',
      { settlementId: reopened.supersededSettlementId, reason: 'root_task_reopened' },
      actor,
      contract.version,
    )
    if (!ev.ok) return { ok: false, code: 'write_failed', problems: ['结算取代事件写入失败'] }
  }
  const ev = appendEvent(
    outcomeId,
    'status_changed',
    { from: contract.status, to: 'active', reason: 'root_task_reopened' },
    actor,
    contract.version,
  )
  if (!ev.ok) return { ok: false, code: 'write_failed', problems: ['状态迁移事件写入失败'] }
  const next: OutcomeContract = { ...reopened.contract, updatedAt: Date.now() }
  if (!persistContract(next)) return { ok: false, code: 'write_failed', problems: ['合同落盘失败'] }
  return { ok: true, contract: next }
}

// ---------- 路由工厂 ----------

export function createOutcomeRoutes(opts: OutcomeControllerOptions = {}): Router {
  const router = new Router({ prefix: '/api/hermes/outcomes' })

  // 服务链接解析/投影依赖（FDE 批二 Task 3/4）：缺省走 service-link-resolution 真实现，
  // 测试可注入最小 deps；candidates 缺省走 buildServiceLinkCandidates 生产投影；
  // kanbanReadability 缺省走 governance-analytics 三态探针（入参看板根 kanbanRoot()：
  // HERMES_KANBAN_HOME 独立于 HERMES_HOME 时不得读空）；taskRunFacts 缺省走真实任务
  // 运行事实（复核绑定最新 run、接受校验任务终态）。
  const linkDeps: ServiceLinkDeps & {
    kanbanReadability: (home: string) => Promise<ServiceLinkReadabilityResult>
    taskRunFacts: (taskId: string) => TaskRunFacts
  } = {
    resolveRequesterDomain: opts.serviceLinkDeps?.resolveRequesterDomain ?? resolveRequesterDomain,
    resolveExecutorUnit: opts.serviceLinkDeps?.resolveExecutorUnit ?? resolveExecutorUnit,
    serviceLinkContext: opts.serviceLinkDeps?.serviceLinkContext ?? serviceLinkContext,
    taskRunFacts: opts.serviceLinkDeps?.taskRunFacts ?? taskRunFacts,
    candidates: opts.serviceLinkDeps?.candidates,
    kanbanReadability: opts.serviceLinkDeps?.kanbanReadability ?? ((home) => kanbanReadability(home)),
  }

  /** 事件账 → 单链接投影（读失败/缺失返回 null，由调用方按上下文报 500）。 */
  const projectLinkFrom = (
    events: ReturnType<typeof listEvents>,
    linkId: string,
  ): ServiceLinkView | null => {
    try {
      return (
        projectServiceLinks(events, linkDeps.serviceLinkContext(), Date.now()).find(
          (l) => l.linkId === linkId,
        ) ?? null
      )
    } catch {
      return null
    }
  }

  const projectLink = (outcomeId: string, linkId: string): ServiceLinkView | null => {
    try {
      return projectLinkFrom(listEvents(outcomeId), linkId)
    } catch {
      return null
    }
  }

  /** 幂等重放：按同幂等 ID 在账上定位事件并投影其链接（跨链接同键也认——键在账上唯一）。
   *  undefined=未命中；{link:null}=命中但事件缺 linkId 或投影失败（调用方 500，不冒充成功）。 */
  const replayLinkOf = (
    events: ReturnType<typeof listEvents>,
    type: ServiceLinkEventType,
    key: 'reviewId' | 'acceptanceId' | 'cancellationId',
    value: string,
  ): { link: ServiceLinkView | null } | undefined => {
    const hit = events.find(
      (e) => e.type === type && (e.payload as Record<string, unknown>)[key] === value,
    )
    if (!hit) return undefined
    const target = (hit.payload as { linkId?: unknown }).linkId
    if (typeof target !== 'string' || !target) return { link: null }
    return { link: projectLinkFrom(events, target) }
  }

  /** 幂等重放响应：200 { link, replayed:true }；投影失败 500 不返回链接。 */
  const respondReplay = (ctx: Context, replayed: { link: ServiceLinkView | null }): void => {
    if (!replayed.link) {
      fail(ctx, 500, '服务链接重放投影失败（事件在账但无法投影）', { code: 'write_failed' })
      return
    }
    ok(ctx, { link: replayed.link, replayed: true })
  }

  /** 写后投影响应：201 { link }；事件已入账但投影失败 → 500 且不带 link。 */
  const respondLinkCreated = (ctx: Context, outcomeId: string, linkId: string): void => {
    const link = projectLink(outcomeId, linkId)
    if (!link) {
      fail(ctx, 500, '服务链接事件已入账但投影读取失败（读侧可重试）', { code: 'write_failed' })
      return
    }
    created(ctx, { link })
  }

  /** 链接是否已取消（取消是终止态；后到事件不再改写）。 */
  const linkCancelledIn = (events: readonly OutcomeEvent[], linkId: string): boolean =>
    events.some(
      (e) =>
        e.type === 'service_link_cancelled' &&
        (e.payload as { linkId?: unknown }).linkId === linkId,
    )

  /** 服务链接写端点公共前导（批二 T4 审查修复）：合同 404 → 鉴权 → 幂等键校验 →
   *  事件账读取/同键重放 → 链接存在 404 → 已取消 409（取消端点除外）→ 看板可读性 503。
   *  返回 null=响应已写（失败或重放成功），调用方直接 return；各路由只保留自己的
   *  状态门与 payload，不再各自重复前导（门序单一事实源）。
   *  快照纪律（终审 I1）：看板探针 await 之后必须重读事件账——await 期间可能有并发
   *  取消/接受/复核落账；返回给路由的 events 是 await 之后的最新快照。 */
  const loadLinkWriteContext = async (
    ctx: Context,
    opts: ServiceLinkWriteOptions,
  ): Promise<ServiceLinkWriteContext | null> => {
    const outcomeId = String(ctx.params.id ?? '')
    const linkId = String(ctx.params.linkId ?? '')
    const contract = getContract(outcomeId)
    if (!contract) {
      fail(ctx, 404, '合同不存在', { code: 'not_found' })
      return null
    }
    const actor = actorOf(ctx)
    if (opts.authzMode === 'login') {
      const user = ctx.state?.user as { username?: unknown } | undefined
      if (!user || typeof user.username !== 'string' || !user.username.trim()) {
        fail(ctx, 401, opts.unauthenticatedMessage ?? '需要登录用户（服务端身份）', {
          code: 'authenticated_actor_required',
        })
        return null
      }
    } else if (!authz(contract, actor, 'owner')) {
      fail(ctx, 403, opts.forbiddenMessage, { code: 'forbidden' })
      return null
    }
    const body = bodyOf(ctx)
    const rawId = body[opts.idKey]
    if (!nonEmpty(rawId)) {
      fail(ctx, 422, opts.invalidMessage, {
        code: 'invalid_input',
        problems: [`${opts.idKey} 须为非空字符串`],
      })
      return null
    }
    const idValue = rawId.trim()
    let events: OutcomeEvent[]
    try {
      events = listEvents(outcomeId)
    } catch {
      fail(ctx, 500, '服务链接事件账不可读（无法安全落账）', { code: 'write_failed' })
      return null
    }
    // 幂等：同幂等键已落账 → 返回现值 200，不重复追加（先于链接/状态门）。
    const replayed = replayLinkOf(events, opts.eventType, opts.idKey, idValue)
    if (replayed) {
      respondReplay(ctx, replayed)
      return null
    }
    let createdEvent = events.find(
      (e) =>
        e.type === 'service_link_created' &&
        (e.payload as { linkId?: unknown }).linkId === linkId,
    )
    if (!createdEvent) {
      fail(ctx, 404, '服务链接不存在', { code: 'link_not_found' })
      return null
    }
    let cancelled = linkCancelledIn(events, linkId)
    if (cancelled && opts.onCancelled === 'reject') {
      fail(ctx, 409, '服务链接已取消，不能再复核或接受', { code: 'link_cancelled' })
      return null
    }
    // 已取消的链接走幂等终态（取消端点），不再探测看板：终态读取不依赖运行事实。
    if (!cancelled) {
      const readability = await linkDeps.kanbanReadability(kanbanRoot())
      if (readability.state !== 'readable') {
        fail(ctx, 503, opts.boardMessage, {
          code: 'board_unavailable',
          problems: [boardProblemOf(readability)],
        })
        return null
      }
      // 探针 await 之后立即重读：并发写入（取消/接受/复核）必须进入后续门判定。
      try {
        events = listEvents(outcomeId)
      } catch {
        fail(ctx, 500, '服务链接事件账不可读（无法安全落账）', { code: 'write_failed' })
        return null
      }
      const replayedAfterProbe = replayLinkOf(events, opts.eventType, opts.idKey, idValue)
      if (replayedAfterProbe) {
        respondReplay(ctx, replayedAfterProbe)
        return null
      }
      const createdAfterProbe = events.find(
        (e) =>
          e.type === 'service_link_created' &&
          (e.payload as { linkId?: unknown }).linkId === linkId,
      )
      if (!createdAfterProbe) {
        fail(ctx, 404, '服务链接不存在', { code: 'link_not_found' })
        return null
      }
      createdEvent = createdAfterProbe
      cancelled = linkCancelledIn(events, linkId)
      if (cancelled && opts.onCancelled === 'reject') {
        fail(ctx, 409, '服务链接已取消，不能再复核或接受', { code: 'link_cancelled' })
        return null
      }
    }
    return {
      contract,
      actor,
      outcomeId,
      linkId,
      idValue,
      body,
      events,
      createdEvent,
      cancelled,
    }
  }

  /** 落账前重读事件账（终审 I1）：前导/看板 await 与 append 之间仍可能有并发写，
   *  同幂等键已落账则按重放 200 收口，不重复追加。返回 null=响应已写。 */
  const recheckLinkWriteBeforeAppend = (
    ctx: Context,
    outcomeId: string,
    eventType: ServiceLinkEventType,
    idKey: 'reviewId' | 'acceptanceId' | 'cancellationId',
    idValue: string,
  ): { events: OutcomeEvent[] } | null => {
    let events: OutcomeEvent[]
    try {
      events = listEvents(outcomeId)
    } catch {
      fail(ctx, 500, '服务链接事件账不可读（无法安全落账）', { code: 'write_failed' })
      return null
    }
    const replayed = replayLinkOf(events, eventType, idKey, idValue)
    if (replayed) {
      respondReplay(ctx, replayed)
      return null
    }
    return { events }
  }

  // 功能门（每请求动态读 env，测试与运行时切换即时生效）
  router.use(async (ctx, next) => {
    if (process.env.OUTCOME_WORKBENCH !== '1') {
      fail(ctx, 404, '结果工作台未启用（需 OUTCOME_WORKBENCH=1）', { code: 'outcome_workbench_disabled' })
      return
    }
    await next()
  })

  // GET /：列表（query status/rootTaskId/owner 过滤）。读面 authz（批二 T1 补）：行级
  // readScope——owner/verifier 行全量；他人行 metadata（contractMetadata 与 GET /:id
  // 同源，脱 measures[].definition）。列表可混合归属（一屏多合同），故 readScope 落
  // 在行上而非响应级；过滤语义（status/rootTaskId/owner）不变——脱敏不改可见行集。
  router.get('/', async (ctx) => {
    const actor = actorOf(ctx)
    const status = ctx.query.status
    if (status !== undefined && !(OUTCOME_STATUSES as readonly string[]).includes(String(status))) {
      fail(ctx, 422, `status 过滤值非法（须为 ${OUTCOME_STATUSES.join('|')} 之一）`, {
        code: 'invalid_input',
        problems: [`status 过滤值非法：${String(status)}`],
      })
      return
    }
    const rootTaskId = ctx.query.rootTaskId !== undefined ? String(ctx.query.rootTaskId) : null
    const owner = ctx.query.owner !== undefined ? String(ctx.query.owner) : null
    const items: Array<Record<string, unknown>> = []
    try {
      const ids = readdirSync(outcomeStoreRoot(), { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => d.name)
        .sort()
      for (const id of ids) {
        const c = getContract(id) // 非法目录名/坏档由 getContract 自行过滤（null）
        if (!c) continue
        if (status !== undefined && c.status !== String(status)) continue
        if (rootTaskId !== null && c.rootTaskId !== rootTaskId) continue
        if (owner !== null && c.ownerPersonId !== owner) continue
        const scope = readScopeOf(c, actor)
        items.push(
          scope === 'full' ? { ...c, readScope: scope } : { ...contractMetadata(c), readScope: scope },
        )
      }
    } catch {
      /* 存储根不存在=空列表（fail-soft 读侧） */
    }
    ok(ctx, { items })
  })

  // POST /：创建（version=1/status=draft/时间戳由服务端定；clientRequestId 幂等）
  router.post('/', async (ctx) => {
    const actor = actorOf(ctx)
    const body = bodyOf(ctx)
    const now = Date.now()
    const input = pickFields(body, CONTRACT_INPUT_FIELDS)
    // I2 裁决：幂等键作用域收敛到 actor——组合键落账与查定，异 actor 同键不命中
    const rawClientRequestId = nonEmpty(body.clientRequestId) ? body.clientRequestId.trim() : undefined
    const clientRequestId = rawClientRequestId ? `${actor}:${rawClientRequestId}` : undefined
    const outcomeId = nonEmpty(body.outcomeId) ? body.outcomeId.trim() : `oc-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    const contract: Record<string, unknown> = {
      ...input,
      schemaVersion: 1,
      outcomeId,
      version: 1,
      status: 'draft',
      createdAt: now,
      updatedAt: now,
    }
    const activeProblems = activeProblemsFor(
      [input.ownerPersonId, input.verificationOwnerId].filter(nonEmpty),
    )
    if (activeProblems.length) {
      fail(ctx, 422, 'owner/verifier 未在人员名单激活', { code: 'invalid_input', problems: activeProblems })
      return
    }
    // 归属证明（spec §4.6）：null=不可证明默认拒（env 显式放行试点）；ok:false=明确不归属永不放行
    const rootTaskId = String(input.rootTaskId ?? '')
    const principal = ctx.state?.user as PlatformPrincipal | undefined
    const ownership = opts.verifyRootTask
      ? opts.verifyRootTask(rootTaskId, {
        username: typeof principal?.username === 'string' ? principal.username : '',
        profiles: Array.isArray(principal?.profiles) ? principal.profiles.filter((p): p is string => typeof p === 'string') : [],
      })
      : null
    if (ownership?.ok === true) {
      /* 已证明归属，放行 */
    } else if (ownership?.ok === false) {
      fail(ctx, 422, `根任务（${rootTaskId}）归属证明失败：不属于当前部署`, {
        code: 'ownership_unavailable',
      })
      return
    } else if (process.env.OUTCOME_ALLOW_UNVERIFIED_ROOT !== '1') {
      fail(ctx, 422, `根任务（${rootTaskId}）归属不可证明`, {
        code: 'ownership_unavailable',
        problems: ['根任务归属不可证明（批一未接任务系统）；试点可设 OUTCOME_ALLOW_UNVERIFIED_ROOT=1 显式放行'],
      })
      return
    }
    // 根任务归属（批一变更 6）：非超管发起人须为根任务创建人或负责人，且只能给自己建合同。
    // 超管不受限（替他人建合同、为无关系的任务建合同都由超管做）。
    if (principal?.role !== 'super_admin' && ownership?.ok === true) {
      const owner = String(input.ownerPersonId ?? '')
      const problems: string[] = []
      if (ownership.actorRelated !== true)
        problems.push(`根任务（${rootTaskId}）的创建人或负责人里没有当前登录人（${actor}）：非超级管理员只能为自己的根任务建模业务结果`)
      if (owner !== actor) problems.push(`ownerPersonId（${owner}）须为发起人本人（${actor}）`)
      if (problems.length) {
        fail(ctx, 422, `根任务（${rootTaskId}）归属证明失败：非超级管理员只能为自己的根任务建模业务结果`, {
          code: 'ownership_unavailable',
          problems,
        })
        return
      }
    }
    const result = createContract({ ...contract, ...(clientRequestId ? { clientRequestId } : {}) } as never, actor)
    if (!result.ok || !result.contract) {
      const status = result.code === 'root_task_taken' || result.code === 'outcome_exists' ? 409
        : result.code === 'write_failed' ? 500 : 422
      fail(ctx, status, `创建失败（${result.code ?? 'invalid_input'}）`, {
        code: result.code,
        problems: result.problems,
      })
      return
    }
    if (result.replayed) {
      ok(ctx, {
        contract: result.contract,
        replayed: true,
        ...admissionPayload(result.contract, opts, readScopeOf(result.contract, actor)),
      })
      return
    }
    created(ctx, {
      contract: result.contract,
      ...admissionPayload(result.contract, opts, readScopeOf(result.contract, actor)),
    }, `/api/hermes/outcomes/${result.contract.outcomeId}`)
  })

  // GET /:id：详情（读面 authz：owner/verifier 全量；他人 metadata 脱 measures[].definition；
  // 批三 T2 起附 team 面——当前团队或 null，metadata 态脱 changeReason（teamMetadata））
  router.get('/:id', async (ctx) => {
    const id = String(ctx.params.id ?? '')
    const contract = getContract(id)
    if (!contract) {
      fail(ctx, 404, '合同不存在', { code: 'not_found' })
      return
    }
    const scope = readScopeOf(contract, actorOf(ctx))
    const team = getTeam(id) // 未确认/坏档→null（fail-soft 不猜数）
    const pending = pendingCoSignOf(id, contract) // 两段式联签：当前待联签提案，没有则 null
    ok(ctx, {
      contract: scope === 'full' ? contract : contractMetadata(contract),
      team: team === null ? null : scope === 'full' ? team : teamMetadata(team),
      readScope: scope,
      pendingCoSign: pending ? coSignViewOf(pending, scope) : null,
      ...admissionPayload(contract, opts, scope),
    })
  })

  // GET /:id/co-sign：当前待联签提案。责任人/验证责任人（读面 full）看到提案内容；
  // 其他登录人只见提案号与种类（裁决理由、修订补丁属于合同正文，metadata 档不给）。
  router.get('/:id/co-sign', async (ctx) => {
    const id = String(ctx.params.id ?? '')
    const contract = getContract(id)
    if (!contract) {
      fail(ctx, 404, '合同不存在', { code: 'not_found' })
      return
    }
    const scope = readScopeOf(contract, actorOf(ctx))
    const pending = pendingCoSignOf(id, contract)
    ok(ctx, { pendingCoSign: pending ? coSignViewOf(pending, scope) : null })
  })

  // PUT /:id：修订（owner only；白名单挑 patch，expectedVersion 乐观并发）
  router.put('/:id', async (ctx) => {
    const actor = actorOf(ctx)
    const id = String(ctx.params.id ?? '')
    const contract = getContract(id)
    if (!contract) {
      fail(ctx, 404, '合同不存在', { code: 'not_found' })
      return
    }
    if (!authz(contract, actor, 'owner')) {
      fail(ctx, 403, '仅结果责任人（ownerPersonId）可修订合同', { code: 'forbidden' })
      return
    }
    const body = bodyOf(ctx)
    const expectedVersion = body.expectedVersion
    if (typeof expectedVersion !== 'number' || !Number.isInteger(expectedVersion) || expectedVersion < 1) {
      fail(ctx, 422, 'expectedVersion 须为正整数', { code: 'invalid_input', problems: ['expectedVersion 须为正整数'] })
      return
    }
    const patch = pickFields(body, CONTRACT_INPUT_FIELDS)
    const activeProblems = activeProblemsFor(
      [patch.ownerPersonId, patch.verificationOwnerId].filter(nonEmpty),
    )
    if (activeProblems.length) {
      fail(ctx, 422, 'owner/verifier 未在人员名单激活', { code: 'invalid_input', problems: activeProblems })
      return
    }
    // D3 验收线冻结：observing 起 acceptance 与 measures 的 target/operator 冻结，
    // 变更须 verificationOwnerId 联签；冻结前维持 owner 单签。
    // 两段式（批一变更 6）：触碰冻结字段的修订只落提案并回 202，合同不变；验证责任人
    // 调 POST /:id/co-sign 后才生效。请求体里的 coSign 字符串不参与判定。
    if ((ACCEPTANCE_FROZEN_STATUSES as readonly string[]).includes(contract.status)) {
      const touched = frozenAcceptanceTouched(contract, patch as Partial<OutcomeContract>)
      if (touched.length) {
        if (expectedVersion !== contract.version) {
          fail(ctx, 409, `修订绑定版本不符（请求 v${expectedVersion}，当前 v${contract.version}）`, { code: 'version_conflict' })
          return
        }
        const view = proposeCoSign(id, contract, actor, 'frozen_revision', { patch, expectedVersion }, touched)
        if (!view) {
          fail(ctx, 500, '联签提案写入失败', { code: 'write_failed' })
          return
        }
        ok(ctx, {
          pendingCoSign: view,
          contract,
          ...admissionPayload(contract, opts, readScopeOf(contract, actor)),
        })
        ctx.status = 202
        return
      }
    }
    const result = updateContract(id, patch as never, expectedVersion, actor)
    if (!result.ok || !result.contract) {
      const status = result.code === 'version_conflict' ? 409 : result.code === 'write_failed' ? 500 : 422
      fail(ctx, status, `修订失败（${result.code ?? 'invalid_input'}）`, {
        code: result.code,
        problems: result.problems,
      })
      return
    }
    ok(ctx, {
      contract: result.contract,
      ...admissionPayload(result.contract, opts, readScopeOf(result.contract, actor)),
    })
  })

  // PUT /:id/team：团队确认（批三 T2，spec 2026-11-21 批三 §二）。幂等在端点层实现——
  // store confirmTeam 保持 T1 乐观并发语义零改动；「重复提交同 team 输入」判定=内容
  // （members/status/changeReason 三面 canonical 相等）且 expectedVersion 恰为当前版本-1
  // （网络重试原样重放窗口）：命中返回当前团队 200 replayed，不递增版本、不重复落
  // team_confirmed 事件；内容不同或更早版本照常 409（乐观并发不因幂等放宽）。
  // 鉴权序：404（合同）→401（无认证用户，human-gate authenticated_actor_required 先例，
  // 不让 anonymous 参与判权）→403（owner only）→重放扫描（先于状态门，transitions/
  // settlement 幂等同款序：已成功的确认不因合同后续状态演进而拒绝重放）→状态门→约束校验。
  router.put('/:id/team', async (ctx) => {
    const id = String(ctx.params.id ?? '')
    const contract = getContract(id)
    if (!contract) {
      fail(ctx, 404, '合同不存在', { code: 'not_found' })
      return
    }
    const user = ctx.state?.user as { username?: unknown } | undefined
    if (!user || typeof user.username !== 'string' || !user.username.trim()) {
      fail(ctx, 401, '团队确认需要登录用户（服务端身份）', { code: 'authenticated_actor_required' })
      return
    }
    const actor = actorOf(ctx)
    if (!authz(contract, actor, 'owner')) {
      fail(ctx, 403, '仅结果责任人（ownerPersonId）可确认团队', { code: 'forbidden' })
      return
    }
    const body = bodyOf(ctx)
    const expectedVersion = body.expectedVersion
    if (typeof expectedVersion !== 'number' || !Number.isInteger(expectedVersion) || expectedVersion < 0) {
      fail(ctx, 422, 'expectedVersion 须为非负整数（无团队首次确认为 0）', {
        code: 'invalid_input',
        problems: ['expectedVersion 须为非负整数（无团队首次确认为 0）'],
      })
      return
    }
    // 内容幂等扫描：同输入重放命中即返回当前团队（版本/事件零变动）
    const current = getTeam(id)
    if (
      current &&
      expectedVersion === current.version - 1 &&
      body.status === current.status &&
      canonicalJson(body.members) === canonicalJson(current.members) &&
      String(body.changeReason ?? '').trim() === current.changeReason
    ) {
      ok(ctx, { team: current, replayed: true })
      return
    }
    // 状态门（spec §二：合同非 active/observing 拒，outcome_not_active 同语义）
    if (contract.status !== 'active' && contract.status !== 'observing') {
      fail(ctx, 422, `仅 active/observing 合同可确认团队（当前 ${contract.status}）`, {
        code: 'outcome_not_active',
        problems: [`仅 active/observing 合同可确认团队（当前 ${contract.status}）；draft 须先激活，settled/cancelled 为终态`],
      })
      return
    }
    // 约束校验（T1 validateTeam：owner/verifier 到位、person active、agent roster complete、高风险分离；
    // 2026-11-24 数字员工批一追加 agent 派单门 unitGateOk——已绑定单元不可接单时拒）。
    // agent 名册判据走 agentidentity 真实现（D5：rosterStatus==='complete'）；名册读失败按
    // fail-closed 记 blocked（不能证明齐备即不齐备）。
    const rosterOk = (agentId: string): boolean => {
      try {
        const identity = getIdentity(agentId)
        return !!identity && rosterStatus(identity) === 'complete'
      } catch {
        return false
      }
    }
    // 派单门（2026-11-24 数字员工批一）：已绑定 Agent 成员除户口齐备外，门不得为 block
    // （未准入/变更中/已退役/责任卡失效）。未绑定身份（门读数 skipped）沿用现判据；
    // 台账不可读（unknown）不拦（fail-soft 口径同派单链路）；求值异常按不可接单
    // （与 rosterOk 的 fail-closed 同口径——不能证明可接单即不可接单）。
    // 开关与派单链路同口径（2026-11-25 批一审查修复）：曾硬编码 mode:'on'，off 后已退役
    // 绑定单元在派单链路放行、在本端点仍被拒——同一开关两个口径，违反规格 0.6
    // 「off 等价于批一之前的行为」。mode 读 WORKUNIT_DISPATCH_GATE（与 readUnitGateFacts
    // 同一环境变量）；off 时门读数 skipped（gate_off），与 pass/unknown 一样不拦。
    const unitGateOk = (agentId: string): boolean => {
      try {
        const identity = getIdentity(agentId)
        if (!identity) return true // 身份不存在由 rosterOk 拦（blocked），门不重复评
        const agents = identity.runtimeBindings?.agents ?? []
        const matrixAccounts = identity.runtimeBindings?.matrixAccounts ?? []
        const binding = agents[0] ?? matrixAccounts[0]
        if (!binding) return true // 未绑定运行目标：门读数 skipped，只查户口齐备
        const mode = process.env[DISPATCH_GATE_MODE_ENV] === 'off' ? 'off' : 'on'
        const verdict = assessUnitDispatchGate({
          target: binding,
          targetKind: agents[0] ? 'agent' : 'matrix-account',
          identities: [identity],
          people: listPeople(),
          mode,
          al5Configured: al5Configured(),
        })
        return verdict.decision !== 'block'
      } catch {
        return false
      }
    }
    const validation = validateTeam(contract, { members: body.members }, activePersonIds(), rosterOk, unitGateOk)
    if (validation.problems.length) {
      fail(ctx, 422, '团队约束校验失败', { code: 'invalid_input', problems: validation.problems })
      return
    }
    const result = confirmTeam(
      id,
      {
        expectedVersion,
        members: body.members as OutcomeTeamMember[],
        status: body.status as OutcomeTeamStatus,
        changeReason: String(body.changeReason ?? ''),
      },
      actor, // updatedBy=服务端身份，客户端传值忽略（白名单外键不采纳）
    )
    if (!result.ok || !result.team) {
      const status = result.code === 'version_conflict' ? 409
        : result.code === 'not_found' ? 404
        : result.code === 'write_failed' ? 500 : 422
      fail(ctx, status, `团队确认失败（${result.code ?? 'invalid_input'}）`, {
        code: result.code,
        problems: result.problems,
      })
      return
    }
    ok(ctx, { team: result.team })
  })

  // ---------- 批三 T5：贡献回顾域（spec 2026-11-21 批三 §五，设计 §4.8） ----------

  /** metadata 态贡献评价脱敏：rationale/evidenceRefs（自然人裁决理由与证据引用）脱去；
   *  assessment/subject/签署身份与时间骨架保留（settlement rationale 脱敏同款）。 */
  function reviewMetadata(r: ContributionReviewRecord): Record<string, unknown> {
    const { rationale: _r, evidenceRefs: _e, ...rest } = r
    return rest
  }

  /** metadata 态学习候选脱敏：statement（内嵌结算理由摘要）与 evidence 脱去；
   *  id/type/status/outcomeId 骨架保留。 */
  function learningCandidateMetadata<T extends { statement?: unknown; evidence?: unknown }>(c: T): Record<string, unknown> {
    const { statement: _s, evidence: _e, ...rest } = c
    return rest as Record<string, unknown>
  }

  const describeErr = (err: unknown): string => (err instanceof Error ? err.message : String(err))

  // GET /:id/contribution：贡献事实五面 fail-soft（D6）。逐面独立读、独立失败——
  // 源不可读记 {available:false, reason} 不伪装零数据；零数据（无测量/未成队/无评价）
  // 如实 available:true＋空 items。第六面「评审结论」v1 恒 unavailable：评审域无
  // outcome 外键，逐条挂接成本高且易伪造（review_linkage_not_built，不猜数）。
  // 反目标（D9）：本端点纯只读，响应顶层与嵌套均无 score/rank/total/rating 类字段。
  // 读面 authz 同批二：owner/verifier 全量；他人 metadata 脱各面敏感内容。
  router.get('/:id/contribution', async (ctx) => {
    const id = String(ctx.params.id ?? '')
    const contract = getContract(id)
    if (!contract) {
      fail(ctx, 404, '合同不存在', { code: 'not_found' })
      return
    }
    const scope = readScopeOf(contract, actorOf(ctx))

    let measurements: Record<string, unknown>
    try {
      const items = listMeasurements(id)
      measurements = { available: true, items: scope === 'full' ? items : items.map(measurementMetadata) }
    } catch (err) {
      measurements = { available: false, reason: `测量源读取失败（事件账派生）：${describeErr(err)}` }
    }

    let team: Record<string, unknown>
    try {
      const t = getTeam(id) // 未确认/坏档→null（fail-soft 不猜数）
      team = { available: true, item: t === null ? null : scope === 'full' ? t : teamMetadata(t) }
    } catch (err) {
      team = { available: false, reason: `团队源读取失败：${describeErr(err)}` }
    }

    let reviews: Record<string, unknown>
    try {
      const items = listContributionReviews(id)
      reviews = { available: true, items: scope === 'full' ? items : items.map(reviewMetadata) }
    } catch (err) {
      reviews = { available: false, reason: `人署名评价源读取失败（judgments 账）：${describeErr(err)}` }
    }

    let learning: Record<string, unknown>
    try {
      const candidates = listCandidates().filter((c) => c.outcomeId === id)
      const candidateIds = new Set(candidates.map((c) => c.id))
      // 召回留痕反查：注入行引用了本 outcome 候选（candidateIds）即命中——「已注入」
      // ≠「有效」，本面只留事实，效果断言归对照投影（comparison）。
      const injections = listInjectionLog().filter((r) => r.ids.some((x) => candidateIds.has(x)))
      learning = {
        available: true,
        candidates: scope === 'full' ? candidates : candidates.map(learningCandidateMetadata),
        injections,
      }
    } catch (err) {
      learning = { available: false, reason: `学习候选源读取失败（expcandidates 账）：${describeErr(err)}` }
    }

    let events: Record<string, unknown>
    try {
      // 时间线摘要：不带 payload 正身（contract_created 的 payload 含合同全文）
      const timeline = listEvents(id).map((e) => ({
        eventId: e.eventId,
        type: e.type,
        at: e.at,
        actor: e.actor,
        contractVersion: e.contractVersion,
      }))
      events = { available: true, timeline }
    } catch (err) {
      events = { available: false, reason: `事件时间线源读取失败：${describeErr(err)}` }
    }

    ok(ctx, {
      outcomeId: id,
      readScope: scope,
      measurements,
      team,
      reviews,
      learning,
      events,
      // 评审结论面 v1 恒不可用（D6）：评审域无 outcome 外键，不伪造逐条挂接
      reviewConclusions: { available: false, reason: 'review_linkage_not_built' },
    })
  })

  // POST /:id/contribution-reviews：人署名贡献评价（human-entry 唯一写面，D9）。
  // 鉴权序同 T2 团队端点：404（合同）→401（登录用户）→403（owner-or-verifier 且
  // active，authz 含在岗校验）→校验。signedBy/source 服务端定死（客户端冒传忽略），
  // subject/assessment/rationale/evidenceRefs 校验全在服务端（appendContributionReview）；
  // 幂等键 reviewId 重放返回原记录 200 replayed 不重复落账；传入即须为非空字符串
  // （非字符串/空白显式 422，不静默丢弃换键——T5-M4）；成功 201。
  router.post('/:id/contribution-reviews', async (ctx) => {
    const id = String(ctx.params.id ?? '')
    const contract = getContract(id)
    if (!contract) {
      fail(ctx, 404, '合同不存在', { code: 'not_found' })
      return
    }
    const user = ctx.state?.user as { username?: unknown } | undefined
    if (!user || typeof user.username !== 'string' || !user.username.trim()) {
      fail(ctx, 401, '贡献评价需要登录用户（服务端身份）', { code: 'authenticated_actor_required' })
      return
    }
    const actor = actorOf(ctx)
    if (!authz(contract, actor, 'owner-or-verifier')) {
      fail(ctx, 403, '仅 owner 或验证责任人可署名贡献评价', { code: 'forbidden' })
      return
    }
    const body = bodyOf(ctx)
    // T5-M4：reviewId 传入即须为非空字符串——此前 nonEmpty 拣选会把非字符串/空串静默
    // 丢弃再生成新键落账（judgments 侧「reviewId 须为非空字符串」校验从控制器路径不可达，
    // 成死代码面）；幂等键是客户端语义的一部分，畸形键显式 422 而非悄悄换键
    if (body.reviewId !== undefined && (typeof body.reviewId !== 'string' || !body.reviewId.trim())) {
      fail(ctx, 422, '贡献评价入参非法', { code: 'invalid_input', problems: ['reviewId 须为非空字符串'] })
      return
    }
    // 白名单挑键：signedBy/source/unitId/signedAt 等身份冒用面一律不采纳——签署人取服务端身份；
    // 转型仅恢复静态形状（confirmTeam body.members 同款先例），真校验在 appendContributionReview
    const input = {
      ...(nonEmpty(body.reviewId) ? { reviewId: body.reviewId.trim() } : {}),
      signedBy: actor,
      subject: body.subject as ContributionReviewInput['subject'],
      assessment: body.assessment as ContributionReviewInput['assessment'],
      // 非字符串归一为空串：类型诚实（string），缺省由 store 校验拒（governance-controller String 同款）
      rationale: typeof body.rationale === 'string' ? body.rationale : '',
      evidenceRefs: body.evidenceRefs as string[] | undefined,
    }
    let result
    try {
      result = appendContributionReview(input, contract, activePersonIds())
    } catch (err) {
      console.warn(`[outcome-controller] 贡献评价写入失败（${id}）：${describeErr(err)}`)
      fail(ctx, 500, '贡献评价写入失败', { code: 'write_failed' })
      return
    }
    if (!result.ok || !result.record) {
      fail(ctx, 422, '贡献评价入参非法', { code: 'invalid_input', problems: result.problems })
      return
    }
    if (result.replayed) {
      ok(ctx, { review: result.record, replayed: true })
      return
    }
    created(ctx, { review: result.record })
  })

  // POST /:id/transitions：状态迁移（eventId 幂等；observing=owner 或 verifier，其余=owner）
  router.post('/:id/transitions', async (ctx) => {
    const actor = actorOf(ctx)
    const id = String(ctx.params.id ?? '')
    const contract = getContract(id)
    if (!contract) {
      fail(ctx, 404, '合同不存在', { code: 'not_found' })
      return
    }
    const body = bodyOf(ctx)
    const to = body.to as unknown
    if (!(OUTCOME_STATUSES as readonly string[]).includes(to as string)) {
      fail(ctx, 422, `to 须为 ${OUTCOME_STATUSES.join('|')} 之一`, {
        code: 'illegal_transition',
        problems: [`to 须为 ${OUTCOME_STATUSES.join('|')} 之一`],
      })
      return
    }
    if (!authz(contract, actor, to === 'observing' ? 'owner-or-verifier' : 'owner')) {
      fail(ctx, 403, to === 'observing' ? '仅 owner 或验证责任人可发起 observing 迁移' : '仅结果责任人（ownerPersonId）可执行该迁移', { code: 'forbidden' })
      return
    }
    // eventId 幂等：命中 status_changed 账上同 eventId 即返回原事件（重放不重复落账）；
    // 撕裂自愈（I1 裁决）：事件在账而合同停在事件 from 态 → 补写合同完成自愈；
    // 合同已演进到其他状态（如后续再迁移/重开）→ 如实返回原事件不回滚。
    const eventId = nonEmpty(body.eventId) ? body.eventId.trim() : undefined
    if (eventId) {
      const hit = listEvents(id, 'status_changed').find(
        (e) => (e.payload as { eventId?: unknown }).eventId === eventId,
      )
      if (hit) {
        const p = hit.payload as { from?: string; to?: string }
        if (contract.status === p.from && p.to) {
          const healed: OutcomeContract = { ...contract, status: p.to as OutcomeStatus, updatedAt: Date.now() }
          if (!persistContract(healed)) {
            fail(ctx, 500, '合同落盘失败（重放同 eventId 自愈）', { code: 'write_failed' })
            return
          }
          ok(ctx, { replayed: true, healed: true, event: hit, contract: healed })
          return
        }
        ok(ctx, { replayed: true, event: hit })
        return
      }
    }
    const guards = transitionGuards(contract, to as OutcomeStatus, {
      allTasksTerminal: opts.tasksTerminalOf ? opts.tasksTerminalOf(id) : false, // 缺省 fail-closed
      reason: typeof body.reason === 'string' ? body.reason : undefined,
    })
    if (!guards.ok) {
      fail(ctx, 422, '状态迁移被拒', { code: guards.code, problems: guards.problems })
      return
    }
    // 激活即绑定（审查修复轮二 I2 裁决）：仅 draft→active；置于 status_changed 事件
    // 落账之前——事件在前时 eventId 重放撕裂自愈会绕过绑定补完迁移（排序纪律见
    // kanban-resolution.ts bindOutcomeFamily 注释）。绑定失败=迁移整体失败 422，
    // 合同留 draft；预检零写入，失败不留半绑态。
    if (contract.status === 'draft' && to === 'active') {
      const bind = bindOutcomeFamily(id, contract.rootTaskId)
      if (!bind.ok) {
        fail(ctx, 422, '激活即绑定失败（迁移中止，合同留 draft）', {
          code: bind.code ?? 'write_failed',
          problems: bind.problems,
        })
        return
      }
    }
    const payload: Record<string, unknown> = { from: contract.status, to }
    if (typeof body.reason === 'string' && body.reason.trim()) payload.reason = body.reason.trim()
    if (eventId) payload.eventId = eventId
    const ev = appendEvent(id, 'status_changed', payload, actor, contract.version)
    if (!ev.ok) {
      fail(ctx, 500, '状态迁移事件写入失败', { code: 'write_failed' })
      return
    }
    const next: OutcomeContract = { ...contract, status: to as OutcomeStatus, updatedAt: Date.now() }
    if (!persistContract(next)) {
      fail(ctx, 500, '合同落盘失败（事件已入账，读侧以合同为准，可重试自愈）', { code: 'write_failed' })
      return
    }
    created(ctx, { contract: next })
  })

  // POST /:id/measurements：测量提交（owner 或 verifier；contractVersion 须=当前版本）
  router.post('/:id/measurements', async (ctx) => {
    const actor = actorOf(ctx)
    const id = String(ctx.params.id ?? '')
    const contract = getContract(id)
    if (!contract) {
      fail(ctx, 404, '合同不存在', { code: 'not_found' })
      return
    }
    if (!authz(contract, actor, 'owner-or-verifier')) {
      fail(ctx, 403, '仅 owner 或验证责任人可提交测量', { code: 'forbidden' })
      return
    }
    const body = bodyOf(ctx)
    // 控制器级把关：evidenceRefs 必填非空（spec §4.6 无论来源必须附证据引用）
    if (!Array.isArray(body.evidenceRefs) || body.evidenceRefs.length === 0 || !isStrArray(body.evidenceRefs)) {
      fail(ctx, 422, 'evidenceRefs 必填（至少一条非空证据引用）', {
        code: 'invalid_input',
        problems: ['evidenceRefs 必填：须为非空字符串数组（spec §4.6 无论来源如何都必须附 evidenceRefs）'],
      })
      return
    }
    if (typeof body.contractVersion !== 'number' || body.contractVersion !== contract.version) {
      fail(ctx, 409, `contractVersion 与当前合同版本不符（当前 v${contract.version}）`, {
        code: 'stale_contract',
      })
      return
    }
    const now = Date.now()
    const measurement: OutcomeMeasurement = {
      measurementId: String(body.measurementId ?? ''),
      outcomeId: id,
      measureId: String(body.measureId ?? ''),
      contractVersion: body.contractVersion,
      actual: (body.actual === null ? null : body.actual) as number | null, // 非数值由 appendMeasurement 校验拒收（422）
      availability: (body.availability ?? 'available') as OutcomeMeasurement['availability'],
      evidenceRefs: body.evidenceRefs,
      observedAt: typeof body.observedAt === 'number' ? body.observedAt : now,
      recordedBy: actor, // 服务端身份，客户端传值忽略
      recordedAt: now,
    }
    const result = appendMeasurement(measurement, actor)
    if (!result.ok) {
      const status = result.code === 'not_found' ? 404 : result.code === 'write_failed' ? 500 : 422
      fail(ctx, status, `测量提交失败（${result.code ?? 'invalid_input'}）`, {
        code: result.code,
        problems: result.problems,
      })
      return
    }
    if (result.added) created(ctx, { measurement: result.measurement })
    else ok(ctx, { measurement: result.measurement, added: false })
  })

  // GET /:id/measurements：测量读面（T13/T14 双报缺口补齐）。?measureId= 可选过滤。
  // - measurements：全量列表「当前版本优先」——contractVersion=当前版的前排、组内按
  //   落账序；旧版本（定义修订前口径）后排只作历史（spec §4.1）。
  // - latest：每 measureId 最新一条摘要，绑定口径与结算机器建议同一选取器
  //   （latestCurrentMeasurement：仅当前版本、observedAt 最大、后写覆盖）——无当前
  //   版本记录的 measure 不出现在 latest（fail-soft 不拿旧口径充新值）。
  // 读面 authz（批二 T1）：owner/verifier 全量；他人 metadata 脱测量行 evidenceRefs。
  router.get('/:id/measurements', async (ctx) => {
    const id = String(ctx.params.id ?? '')
    const contract = getContract(id)
    if (!contract) {
      fail(ctx, 404, '合同不存在', { code: 'not_found' })
      return
    }
    const measureId = ctx.query.measureId !== undefined ? String(ctx.query.measureId) : undefined
    const all = listMeasurements(id, measureId)
    const currentFirst = [
      ...all.filter((m) => m.contractVersion === contract.version),
      ...all.filter((m) => m.contractVersion !== contract.version),
    ]
    const latest: Record<string, OutcomeMeasurement> = {}
    for (const m of all) {
      if (m.measureId in latest) continue
      const pick = latestCurrentMeasurement(contract, all, m.measureId)
      if (pick) latest[m.measureId] = pick
    }
    const scope = readScopeOf(contract, actorOf(ctx))
    ok(ctx, {
      outcomeId: id,
      contractVersion: contract.version,
      measurements: scope === 'full' ? currentFirst : currentFirst.map(measurementMetadata),
      latest:
        scope === 'full'
          ? latest
          : Object.fromEntries(
              Object.entries(latest).map(([k, v]) => [k, measurementMetadata(v)]),
            ),
      readScope: scope,
    })
  })

  /** 批二 T6：结算触发学习候选（双闸 learningOptIn×EXPERIENCE_INJECT；幂等按
   *  settlementId）——fail-soft：存储异常 warn 不改结算结果（学习是派生面）。 */
  const settlementLearningOf = (contract: OutcomeContract, settlement: Record<string, unknown>) =>
    import('./learning').then(({ generateLearningCandidate }) =>
      generateLearningCandidate(contract, {
        settlementId: String(settlement.settlementId),
        verdict: String(settlement.verdict),
        rationale: String(settlement.rationale ?? ''),
        signedAt: settlement.signedAt as number,
      }),
    ).catch((err: unknown) => ({
      generated: false,
      reason: `学习候选生成异常（不阻断结算）：${err instanceof Error ? err.message : String(err)}`,
    }))

  /** 结算落账（两段式联签的第二段）：按账上提案重跑全部校验后入账。三步写序与单段式
   *  时代相同（结算事件 → 状态迁移事件 → 合同落盘），中间加一条联签事件。每一步都先看账：
   *  同 settlementId 的结算事件、同提案号的联签事件、同 settlementId 的迁移事件已在账上
   *  就跳过，中途失败后重试不重复落账。 */
  const settleFromProposal = async (
    contract: OutcomeContract,
    record: CoSignRecord,
    actor: string,
  ): Promise<Record<string, unknown>> => {
    const id = contract.outcomeId
    const input = record.proposal.input
    const measurements = listMeasurements(id)
    const suggestion = suggestVerdict(contract, measurements)
    // 提案到联签之间在账测量可能变了：入参校验原样重跑
    const validation = validateSettlementInput(input, contract, measurements)
    if (validation.problems.length) {
      throw new SettleRefused(422, '结算入参非法', 'invalid_input', validation.problems)
    }
    if (input.verdict === 'unknown' && typeof input.nextReviewAt === 'number' && input.nextReviewAt <= Date.now()) {
      throw new SettleRefused(422, 'nextReviewAt 必须晚于签署时刻', 'invalid_input', [
        'verdict=unknown 的 nextReviewAt 必须晚于签署时刻（不得排在过去）',
      ])
    }
    // D4 运营就绪门：提案后团队可能变动，联签时再查一遍
    const readiness = checkOperationalReadiness(contract, getTeam(id))
    if (!readiness.ok) {
      throw new SettleRefused(422, '运营就绪检查未通过（D4）', 'not_operationally_ready', readiness.reasons)
    }

    const settlementId = String(input.settlementId ?? '')
    const signedBefore = listEvents(id, 'settlement_signed').find(
      (e) => (e.payload as { settlementId?: unknown }).settlementId === settlementId,
    )
    const settlement: Record<string, unknown> = signedBefore
      ? (signedBefore.payload as { settlement: Record<string, unknown> }).settlement
      : {
          settlementId,
          outcomeId: id,
          contractVersion: contract.version,
          verdict: String(input.verdict),
          rationale: typeof input.rationale === 'string' ? input.rationale.trim() : '',
          measurementIds: Array.isArray(input.measurementIds) ? (input.measurementIds as string[]) : [],
          ...(nonEmpty(input.gapNote) ? { gapNote: input.gapNote } : {}),
          ...(typeof input.nextReviewAt === 'number' ? { nextReviewAt: input.nextReviewAt } : {}),
          // 两个签名都取服务端身份：signedBy=提案时的责任人，coSignedBy=本次联签人
          signedBy: record.proposedBy,
          coSignedBy: actor,
          signedAt: record.proposedAt,
          coSignedAt: Date.now(),
        }
    if (!signedBefore) {
      const signed = appendEvent(
        id,
        'settlement_signed',
        { settlementId, verdict: settlement.verdict, settlement },
        actor,
        contract.version,
      )
      if (!signed.ok) throw new SettleRefused(500, '结算事件写入失败', 'write_failed')
    }
    const proposalId = record.proposal.proposalId
    const recordedBefore = listEvents(id, 'cosign_recorded').some(
      (e) => (e.payload as { proposalId?: unknown }).proposalId === proposalId,
    )
    if (!recordedBefore) {
      const recorded = appendEvent(
        id,
        'cosign_recorded',
        { proposalId, kind: 'settlement', proposedBy: record.proposedBy, coSignedBy: actor },
        actor,
        contract.version,
      )
      if (!recorded.ok) {
        throw new SettleRefused(500, '联签事件写入失败（结算已入账，重试自愈）', 'write_failed')
      }
    }
    const movedBefore = listEvents(id, 'status_changed').some(
      (e) =>
        (e.payload as { to?: unknown; settlementId?: unknown }).to === 'settled' &&
        (e.payload as { settlementId?: unknown }).settlementId === settlementId,
    )
    if (!movedBefore) {
      const moved = appendEvent(
        id,
        'status_changed',
        { from: contract.status, to: 'settled', settlementId },
        actor,
        contract.version,
      )
      if (!moved.ok) {
        throw new SettleRefused(500, '结算后状态迁移事件写入失败（结算已入账，重试自愈）', 'write_failed')
      }
    }
    const next: OutcomeContract = { ...contract, status: 'settled', updatedAt: Date.now() }
    if (!persistContract(next)) {
      throw new SettleRefused(500, '合同落盘失败（结算已入账，读侧以合同为准，可重试自愈）', 'write_failed')
    }
    return { settlement, suggestion, learning: await settlementLearningOf(next, settlement) }
  }

  // POST /:id/settlement：结算提案（owner only；observing 起步；机器建议不代决；
  // 校验通过后回 202 待联签，验证责任人联签后才入账）
  router.post('/:id/settlement', async (ctx) => {
    const actor = actorOf(ctx)
    const id = String(ctx.params.id ?? '')
    const contract = getContract(id)
    if (!contract) {
      fail(ctx, 404, '合同不存在', { code: 'not_found' })
      return
    }
    const body = bodyOf(ctx)
    // C1 裁决：鉴权先于幂等扫描——重放读取结算正身同样受 owner-only 约束，
    // 任何登录用户拿可猜 settlementId 不得读他人结算。
    if (!authz(contract, actor, 'owner')) {
      fail(ctx, 403, '仅结果责任人（ownerPersonId）可签署业务裁决，验证责任人不得代签（spec §4.6）', { code: 'forbidden' })
      return
    }
    // settlementId 幂等：命中账上同 id 即返回原结算（重放不重复落账、不重复迁移）；
    // 撕裂自愈（I1 裁决）：结算事件在账而合同仍 observing（status_changed/contract.json
    // 未落）→ 补迁移事件＋补写合同完成自愈；合同已到 settled=一致；其他状态（重开回
    // active 等）=已演进，如实返回原结算不回滚。
    const settlementId = nonEmpty(body.settlementId) ? body.settlementId.trim() : undefined
    if (settlementId) {
      const hit = listEvents(id, 'settlement_signed').find(
        (e) => (e.payload as { settlementId?: unknown }).settlementId === settlementId,
      )
      if (hit) {
        const original = (hit.payload as { settlement?: unknown }).settlement
        if (contract.status === 'observing') {
          const moved = listEvents(id, 'status_changed').some(
            (e) =>
              (e.payload as { to?: unknown; settlementId?: unknown }).to === 'settled' &&
              (e.payload as { settlementId?: unknown }).settlementId === settlementId,
          )
          if (!moved) {
            const heal = appendEvent(
              id,
              'status_changed',
              { from: 'observing', to: 'settled', settlementId },
              actor,
              contract.version,
            )
            if (!heal.ok) {
              fail(ctx, 500, '自愈迁移事件写入失败（重放同 settlementId 自愈）', { code: 'write_failed' })
              return
            }
          }
          const healed: OutcomeContract = { ...contract, status: 'settled', updatedAt: Date.now() }
          if (!persistContract(healed)) {
            fail(ctx, 500, '合同落盘失败（重放同 settlementId 自愈）', { code: 'write_failed' })
            return
          }
          ok(ctx, { replayed: true, healed: true, settlement: original, contract: healed })
          return
        }
        ok(ctx, { replayed: true, settlement: original })
        return
      }
    }
    if (contract.status !== 'observing') {
      fail(ctx, 422, `仅 observing 合同可结算（当前 ${contract.status}）`, {
        code: 'illegal_transition',
        problems: [`仅 observing 合同可结算（当前 ${contract.status}）；settled/cancelled 为终态，draft/active 须先走 observing`],
      })
      return
    }
    if (typeof body.contractVersion === 'number' && body.contractVersion !== contract.version) {
      fail(ctx, 409, `结算绑定版本不符（请求 v${body.contractVersion}，当前 v${contract.version}）`, {
        code: 'version_conflict',
      })
      return
    }
    const measurements = listMeasurements(id)
    // 结算前打印机器建议供签署人参考（不代决）；建议同时随响应返回
    const suggestion = suggestVerdict(contract, measurements)
    console.log(
      `[outcome] 结算建议（${id}）：verdict=${suggestion.verdict} perMeasure=${JSON.stringify(suggestion.perMeasure)} missing=${JSON.stringify(suggestion.missingMeasureIds)}——机器建议仅供参考，不代签署人裁决`,
    )
    const validation = validateSettlementInput(body, contract, measurements)
    if (validation.problems.length) {
      fail(ctx, 422, '结算入参非法', { code: 'invalid_input', problems: validation.problems })
      return
    }
    // 任务移交裁决：nextReviewAt 必须晚于签署时刻（复审排在未来才有意义）
    if (body.verdict === 'unknown' && typeof body.nextReviewAt === 'number' && body.nextReviewAt <= Date.now()) {
      fail(ctx, 422, 'nextReviewAt 必须晚于签署时刻', {
        code: 'invalid_input',
        problems: ['verdict=unknown 的 nextReviewAt 必须晚于签署时刻（不得排在过去）'],
      })
      return
    }
    // D4 运营就绪门：团队 active 且成员非空＋rollbackTrigger 已登记，缺一 422 带原因码。
    // 就绪门在提案时就查——责任人当场看到缺什么；联签时再查一遍（团队可能在中间变动）。
    const readiness = checkOperationalReadiness(contract, getTeam(id))
    if (!readiness.ok) {
      fail(ctx, 422, '运营就绪检查未通过（D4）', {
        code: 'not_operationally_ready',
        problems: readiness.reasons,
      })
      return
    }
    // 两段式联签（批一变更 6）：责任人的结算请求只落提案并回 202——合同不动、不出结算；
    // 验证责任人调 POST /:id/co-sign 联签后才入账。请求体里的 coSign 字符串被忽略。
    const view = proposeCoSign(id, contract, actor, 'settlement', {
      settlementId: settlementId ?? `set-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      verdict: body.verdict,
      rationale: body.rationale,
      measurementIds: body.measurementIds,
      gapNote: body.gapNote,
      nextReviewAt: body.nextReviewAt,
    })
    if (!view) {
      fail(ctx, 500, '联签提案写入失败', { code: 'write_failed' })
      return
    }
    ok(ctx, { pendingCoSign: view, suggestion })
    ctx.status = 202
  })

  // POST /:id/co-sign：验证责任人以本人登录身份联签（两段式联签的第二段，批一变更 6）。
  // 只认服务端身份——必须是合同当前的 verificationOwnerId 且在人员名单中 active，
  // 请求里带任何名字都不算。落账前重跑提案时的全部校验：提案须是最新一笔、未被联签、
  // 基于合同当前版本；结算还重跑入参校验与运营就绪门。
  router.post('/:id/co-sign', async (ctx) => {
    const actor = actorOf(ctx)
    const id = String(ctx.params.id ?? '')
    const contract = getContract(id)
    if (!contract) {
      fail(ctx, 404, '合同不存在', { code: 'not_found' })
      return
    }
    if (actor !== contract.verificationOwnerId || !activePersonIds().has(actor)) {
      fail(ctx, 403, '只有合同当前的验证责任人可以联签（以本人登录身份操作）', { code: 'forbidden' })
      return
    }
    const body = bodyOf(ctx)
    const requestedId = nonEmpty(body.proposalId) ? body.proposalId.trim() : ''
    const latest = latestCoSignOf(id)
    if (!latest) {
      fail(ctx, 404, '没有待联签的提案', { code: 'proposal_not_found' })
      return
    }
    if (requestedId && requestedId !== latest.proposal.proposalId) {
      fail(ctx, 409, `提案（${requestedId}）已被更新的提案（${latest.proposal.proposalId}）取代`, { code: 'proposal_stale' })
      return
    }
    const { proposal, proposedBy } = latest
    if (latest.recorded) {
      // 重试幂等：这笔提案已经联签过，返回原结果，不重复落账
      if (proposal.kind === 'settlement') {
        const signed = listEvents(id, 'settlement_signed').find(
          (e) => (e.payload as { settlementId?: unknown }).settlementId === proposal.input.settlementId,
        )
        if (signed) {
          ok(ctx, { replayed: true, settlement: (signed.payload as { settlement: unknown }).settlement, contract })
          return
        }
      } else {
        ok(ctx, { replayed: true, contract, coSignedBy: actor })
        return
      }
    }
    if (proposal.baseVersion !== contract.version) {
      fail(ctx, 409, `提案基于合同 v${proposal.baseVersion}，合同已到 v${contract.version}：请责任人重新提交`, {
        code: 'proposal_stale',
      })
      return
    }
    if (proposal.kind === 'settlement') {
      if (contract.status !== 'observing') {
        fail(ctx, 422, `仅 observing 合同可结算（当前 ${contract.status}）`, {
          code: 'illegal_transition',
          problems: [`仅 observing 合同可结算（当前 ${contract.status}）；settled/cancelled 为终态，draft/active 须先走 observing`],
        })
        return
      }
      let settled: Record<string, unknown>
      try {
        settled = await settleFromProposal(contract, latest, actor)
      } catch (err) {
        if (err instanceof SettleRefused) {
          fail(ctx, err.status, err.message, { code: err.code, problems: err.problems })
          return
        }
        throw err
      }
      created(ctx, settled)
      return
    }
    // 冻结修订提案：按提案里的补丁与期望版本修订（updateContract 自带乐观并发与
    // contract_updated 事件），修订生效后再记联签事件。
    const patch = (proposal.input.patch ?? {}) as Record<string, unknown>
    const expectedVersion = proposal.input.expectedVersion
    const touched = frozenAcceptanceTouched(contract, patch as Partial<OutcomeContract>)
    if (!touched.length || typeof expectedVersion !== 'number') {
      fail(ctx, 409, '提案内容对当前合同已不构成验收线变更', { code: 'proposal_stale' })
      return
    }
    const activeProblems = activeProblemsFor(
      [patch.ownerPersonId, patch.verificationOwnerId].filter(nonEmpty),
    )
    if (activeProblems.length) {
      fail(ctx, 422, 'owner/verifier 未在人员名单激活', { code: 'invalid_input', problems: activeProblems })
      return
    }
    const result = updateContract(id, patch as never, expectedVersion, actor)
    if (!result.ok || !result.contract) {
      const status = result.code === 'version_conflict' ? 409 : result.code === 'write_failed' ? 500 : 422
      fail(ctx, status, `联签修订失败（${result.code ?? 'invalid_input'}）`, { code: result.code, problems: result.problems })
      return
    }
    const recorded = appendEvent(
      id,
      'cosign_recorded',
      { proposalId: proposal.proposalId, kind: 'frozen_revision', proposedBy, touched, coSignedBy: actor },
      actor,
      result.contract.version,
    )
    if (!recorded.ok) {
      fail(ctx, 500, '联签事件写入失败（修订已生效，重试自愈）', { code: 'write_failed' })
      return
    }
    ok(ctx, {
      contract: result.contract,
      coSignedBy: actor,
      ...admissionPayload(result.contract, opts, readScopeOf(result.contract, actor)),
    })
  })

  // GET /:id/settlement：结算读面（T13/T14 双报缺口补齐）。
  // - settlement：最新有效结算=账上未被取代（无 settlement_superseded 命中）的
  //   settlement_signed 中最后一条；全被取代（settled 后重开、未再结算）→ null，
  //   历史进 superseded 链，不拿已废结算充当前（fail-soft 不造假）。
  // - superseded：历史取代链，按取代事件落账序；每条含 settlement 正身（账上可
  //   查得时；孤儿 id 只带 settlementId+reason）、取代理由与时间。
  // 读面 authz（批二 T1）：owner/verifier 全量；他人 metadata 脱最新结算与取代链
  // settlement 的 rationale/gapNote（自然人裁决文本），verdict 等骨架保留。
  // GET /:id/comparison（批二 T6）：同口径对照投影——evaluation=本合同（须已
  // settled），baseline=listAllContracts 中最近一个同口径已结算结果；effect 恒三态，
  // 不足两个同口径已结算结果恒 unknown＋缺口说明（「已注入」永不等于「有效」）。
  // 纯读面不写账；owner/verifier 全量、他人 metadata（对照行含实际读数，同测量面纪律）。
  router.get('/:id/comparison', async (ctx) => {
    const id = String(ctx.params.id ?? '')
    const contract = getContract(id)
    if (!contract) {
      fail(ctx, 404, '合同不存在', { code: 'not_found' })
      return
    }
    if (contract.status !== 'settled') {
      fail(ctx, 422, `对照仅适用于已结算合同（当前 ${contract.status}）`, { code: 'not_settled' })
      return
    }
    const { buildOutcomeComparison } = await import('./comparison')
    const { listEvents } = await import('./outcome-store')
    // 装配已结算方：合同＋当前版本测量＋最新有效结算（读侧与 settlement 面同法）
    const latestSettlementOf = (oid: string): { settlementId: string; verdict: string; signedAt: number } | null => {
      const signed = listEvents(oid, 'settlement_signed')
      const superseded = new Set(
        listEvents(oid, 'settlement_superseded')
          .map((e) => (e.payload as { settlementId?: unknown }).settlementId)
          .filter((v): v is string => typeof v === 'string'),
      )
      let latest: { settlementId: string; verdict: string; signedAt: number } | null = null
      for (const e of signed) {
        const sp = (e.payload as { settlement?: { settlementId?: unknown; verdict?: unknown; signedAt?: unknown } }).settlement
        const sid = sp?.settlementId
        if (typeof sid === 'string' && sid && !superseded.has(sid)) {
          latest = {
            settlementId: sid,
            verdict: typeof sp?.verdict === 'string' ? sp.verdict : 'unknown',
            signedAt: typeof sp?.signedAt === 'number' ? sp.signedAt : e.at,
          }
        }
      }
      return latest
    }
    const evaluation = { contract, measurements: listMeasurements(id), settlement: latestSettlementOf(id)! }
    const others = listAllContracts()
      .filter((c) => c.outcomeId !== id && c.status === 'settled')
      .map((c) => ({ contract: c, measurements: listMeasurements(c.outcomeId), settlement: latestSettlementOf(c.outcomeId)! }))
      .filter((o) => o.settlement !== null)
    const scope = readScopeOf(contract, actorOf(ctx))
    const comparison = buildOutcomeComparison(evaluation, others)
    if (scope === 'metadata') {
      // 他人：脱对照行实际读数（actual），骨架（effect/口径/目标）保留
      ok(ctx, {
        readScope: 'metadata',
        comparison: {
          ...comparison,
          rows: comparison.rows.map((r) => ({
            ...r,
            baseline: r.baseline ? { ...r.baseline, actual: null, availability: 'unavailable' } : null,
            evaluation: r.evaluation ? { ...r.evaluation, actual: null, availability: 'unavailable' } : null,
          })),
        },
      })
      return
    }
    ok(ctx, { readScope: 'full', comparison })
  })

  router.get('/:id/settlement', async (ctx) => {
    const id = String(ctx.params.id ?? '')
    const contract = getContract(id)
    if (!contract) {
      fail(ctx, 404, '合同不存在', { code: 'not_found' })
      return
    }
    const signed = listEvents(id, 'settlement_signed')
    const supersededEvents = listEvents(id, 'settlement_superseded')
    const supersededIds = new Set(
      supersededEvents
        .map((e) => (e.payload as { settlementId?: unknown }).settlementId)
        .filter((v): v is string => typeof v === 'string' && v.trim().length > 0),
    )
    const settlements = signed
      .map((e) => (e.payload as { settlement?: unknown }).settlement)
      .filter((s): s is NonNullable<unknown> => !!s && typeof s === 'object')
      .filter((s) => nonEmpty((s as { settlementId?: unknown }).settlementId))
    let latest: Record<string, unknown> | null = null
    for (const s of settlements) {
      if (!supersededIds.has((s as { settlementId: string }).settlementId)) latest = s as Record<string, unknown>
    }
    const scope = readScopeOf(contract, actorOf(ctx))
    const chain = supersededEvents.map((e) => {
      const p = e.payload as { settlementId?: unknown; reason?: unknown }
      const settlementId = typeof p.settlementId === 'string' ? p.settlementId : ''
      const found =
        (settlements.find(
          (s) => (s as { settlementId: string }).settlementId === settlementId,
        ) as Record<string, unknown> | undefined) ?? null
      return {
        settlementId,
        reason: typeof p.reason === 'string' ? p.reason : '',
        supersededAt: e.at,
        settlement:
          scope === 'full' ? found : found ? settlementMetadata(found) : null,
      }
    })
    ok(ctx, {
      outcomeId: id,
      settlement: scope === 'full' ? latest : latest ? settlementMetadata(latest) : null,
      superseded: chain,
      readScope: scope,
    })
  })

  // POST /:id/context-snapshots：生成最小上下文快照（批一 taskSummary 由注入面提供）
  router.post('/:id/context-snapshots', async (ctx) => {
    const actor = actorOf(ctx)
    const id = String(ctx.params.id ?? '')
    const contract = getContract(id)
    if (!contract) {
      fail(ctx, 404, '合同不存在', { code: 'not_found' })
      return
    }
    if (!authz(contract, actor, 'owner-or-verifier')) {
      fail(ctx, 403, '仅 owner 或验证责任人可生成派单快照', { code: 'forbidden' })
      return
    }
    const taskSummary = opts.taskSummaryOf ? opts.taskSummaryOf(contract.rootTaskId) : null
    if (!taskSummary) {
      fail(ctx, 422, `根任务（${contract.rootTaskId}）摘要不可用，禁止派单`, {
        code: 'invalid_input',
        problems: [`任务关键源失败：根任务 ${contract.rootTaskId} 摘要不可用（批一任务系统未接入，Task 10 接真实现）`],
      })
      return
    }
    const built = buildMinimalSnapshot({
      contract,
      decisionPolicyVersion: opts.decisionPolicyVersion ?? DEFAULT_DECISION_POLICY_VERSION,
      resolve: {
        task: () => ({ ok: true, task: taskSummary }),
        people: (ids: string[]) => ({ ok: true, people: snapshotPeopleRows(ids) }),
      },
    })
    if (!built.ok) {
      fail(ctx, 422, '快照构建失败（关键源/临界）', { code: 'invalid_input', problems: built.problems })
      return
    }
    const result = appendSnapshot(built.snapshot, actor)
    if (!result.ok) {
      const status = result.code === 'not_found' ? 404 : result.code === 'write_failed' ? 500 : 422
      fail(ctx, status, `快照落账失败（${result.code ?? 'invalid_input'}）`, {
        code: result.code,
        problems: result.problems,
      })
      return
    }
    if (result.added) created(ctx, { snapshot: result.snapshot })
    else ok(ctx, { snapshot: result.snapshot, added: false })
  })

  // GET /:id/context：快照列表（摘要行，fail-soft 空列表）/?snapshotId= 取全量。
  // 读面 authz（批二 T1）：owner/verifier 全量；他人 metadata——单快照 content 整体
  // 脱去（快照物化文本与 C1 保护面对齐），信封元数据（snapshotId/sha256/sourceRefs）保留；
  // 列表摘要行本就无 content，仅附 readScope。
  router.get('/:id/context', async (ctx) => {
    const id = String(ctx.params.id ?? '')
    const contract = getContract(id)
    if (!contract) {
      fail(ctx, 404, '合同不存在', { code: 'not_found' })
      return
    }
    const snapshots = listSnapshots(id) // 坏行已在读侧跳过（fail-soft）
    const scope = readScopeOf(contract, actorOf(ctx))
    const snapshotId = ctx.query.snapshotId !== undefined ? String(ctx.query.snapshotId) : null
    if (snapshotId !== null) {
      const one = snapshots.find((s) => s.snapshotId === snapshotId)
      if (!one) {
        fail(ctx, 404, '快照不存在', { code: 'snapshot_not_found' })
        return
      }
      if (scope === 'full') {
        ok(ctx, { snapshot: one, readScope: scope })
        return
      }
      const { content: _c, ...envelope } = one
      ok(ctx, { snapshot: envelope, readScope: scope })
      return
    }
    ok(ctx, {
      snapshots: snapshots.map((s) => ({
        snapshotId: s.snapshotId,
        contractVersion: s.contractVersion,
        createdAt: s.createdAt,
        sha256: s.sha256,
      })),
      readScope: scope,
    })
  })

  // ---------- FDE 批二 Task 3：跨团队服务链接（创建/列表/候选，spec 2026-12-02） ----------

  // GET /:id/service-links/candidates：创建表单只读候选。authz owner-or-verifier；
  // 注册表/身份册/看板任一面不可用都返回 200 + 空集 + sources 缺口（fail-soft，不 500、
  // 不编造候选）。unitsByDomain 只认 profiles 围栏内的身份（与解析侧同一围栏口径）。
  router.get('/:id/service-links/candidates', async (ctx) => {
    const id = String(ctx.params.id ?? '')
    const contract = getContract(id)
    if (!contract) {
      fail(ctx, 404, '合同不存在', { code: 'not_found' })
      return
    }
    if (!authz(contract, actorOf(ctx), 'owner-or-verifier')) {
      fail(ctx, 403, '仅 owner 或验证责任人可读服务链接候选', { code: 'forbidden' })
      return
    }
    const candidates = linkDeps.candidates
      ? linkDeps.candidates()
      : buildServiceLinkCandidates(id, await linkDeps.kanbanReadability(kanbanRoot()))
    ok(ctx, { ...candidates })
  })

  // POST /:id/service-links：创建服务链接（owner only）。服务端解析序（用户裁决）：
  // 任务归属本 outcome → 发起域（根任务看板→注册表；请求体 requesterDomain 一律忽略）
  // → 执行单元（域围栏/责任卡/在岗）→ validateServiceLinkInput。linkId 由客户端作幂等键
  // （缺省生成）；同 linkId 已落 created 事件则 200 replayed 不重复落账；写事件失败 500
  // 不返回成功。事件只承载事实，不建第二状态机、不改任务状态。
  router.post('/:id/service-links', async (ctx) => {
    const id = String(ctx.params.id ?? '')
    const contract = getContract(id)
    if (!contract) {
      fail(ctx, 404, '合同不存在', { code: 'not_found' })
      return
    }
    const actor = actorOf(ctx)
    if (!authz(contract, actor, 'owner')) {
      fail(ctx, 403, '仅结果责任人（ownerPersonId）可创建服务链接', { code: 'forbidden' })
      return
    }
    // 0) 看板三态先于任务归属判定：坏板/读通道关闭时「无法证明任务归属」不得说成
    //    task_not_in_outcome（缺源与事实分开报）。
    const readability = await linkDeps.kanbanReadability(kanbanRoot())
    if (readability.state !== 'readable') {
      fail(ctx, 503, '看板库不可用（无法校验任务归属）', {
        code: 'board_unavailable',
        problems: [boardProblemOf(readability)],
      })
      return
    }
    const body = bodyOf(ctx)
    // 幂等键是客户端语义的一部分：传入即须为非空字符串，畸形显式 422（不静默换键）
    if (body.linkId !== undefined && (typeof body.linkId !== 'string' || !body.linkId.trim())) {
      fail(ctx, 422, '服务链接入参非法', {
        code: 'invalid_input',
        problems: ['linkId 须为非空字符串'],
      })
      return
    }
    const taskId = typeof body.taskId === 'string' ? body.taskId.trim() : ''
    // 1) 任务必须属于本 outcome（任务真值属原看板，链接只挂本结果关联任务）。
    // 严格扫描：任何一板读失败/缺 outcome_id 列都按源不可用 503，不冒充「任务不属于」。
    let outcomeTaskIds: Set<string>
    try {
      const scan = tasksByOutcomeStrict(contract.outcomeId, { home: kanbanRoot() })
      if (!scan.available) {
        fail(ctx, 503, '看板任务读取不完整（无法校验任务归属）', {
          code: 'board_unavailable',
          problems: [boardScanProblemOf(scan)],
        })
        return
      }
      outcomeTaskIds = new Set(scan.rows.map((t) => t.id))
    } catch {
      fail(ctx, 503, '看板任务查询失败（无法校验任务归属）', {
        code: 'board_unavailable',
        problems: ['本结果关联任务读取失败'],
      })
      return
    }
    if (!taskId || !outcomeTaskIds.has(taskId)) {
      fail(ctx, 422, '任务不属于本结果', {
        code: 'task_not_in_outcome',
        problems: [`taskId ${taskId || '(空)'} 不在结果 ${contract.outcomeId} 的任务集内`],
      })
      return
    }
    // 2) 发起域：根任务所属看板 → 注册表领域；解析不出即 409（不拿请求体伪造值兜底）
    const requester = linkDeps.resolveRequesterDomain(contract.rootTaskId)
    if (!requester) {
      fail(ctx, 409, '发起域不可解析（根任务不在已登记看板内）', {
        code: 'requester_domain_unresolved',
        problems: [`根任务 ${contract.rootTaskId} 无法映射到注册表领域`],
      })
      return
    }
    // 3) 执行单元：域围栏 + 责任卡 + 在岗校验；失败码原样回传（统一 422，problem 带原因）
    const executorDomain = typeof body.executorDomain === 'string' ? body.executorDomain.trim() : ''
    const executorUnitId = typeof body.executorUnitId === 'string' ? body.executorUnitId.trim() : ''
    const resolution = linkDeps.resolveExecutorUnit(executorDomain, executorUnitId)
    if (!resolution.ok) {
      fail(ctx, 422, `执行单元解析失败（${resolution.code}）`, {
        code: resolution.code,
        problems: [resolution.problem],
      })
      return
    }
    // 4) 输入校验：发起域/单元类型取服务端解析事实，客户端不可冒填
    const input = {
      taskId,
      executorDomain,
      executorUnitId,
      kind: body.kind,
      acceptanceStatements: body.acceptanceStatements,
      responseDueAt: body.responseDueAt === undefined ? null : body.responseDueAt,
    }
    const validation = validateServiceLinkInput(input, {
      requesterDomain: requester.requesterDomain,
      executorUnitType: resolution.unit.unitType,
    })
    if (validation.problems.length) {
      fail(ctx, 422, '服务链接入参非法', { code: 'invalid_input', problems: validation.problems })
      return
    }
    const linkId = typeof body.linkId === 'string' && body.linkId.trim()
      ? body.linkId.trim()
      : `lnk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    // 5) 幂等：同 linkId 的 created 事件已在账 → 200 replayed，不重复追加。
    // 事件账不可读（坏档/权限）时无法安全计算链哈希落账：fail-closed 500，不盲写。
    let events: ReturnType<typeof listEvents>
    try {
      events = listEvents(id)
    } catch {
      fail(ctx, 500, '服务链接事件账不可读（无法安全落账）', { code: 'write_failed' })
      return
    }
    const existing = events.find(
      (e) =>
        e.type === 'service_link_created' &&
        (e.payload as { linkId?: unknown }).linkId === linkId,
    )
    if (existing) {
      const replay = projectServiceLinks(events, linkDeps.serviceLinkContext(), Date.now()).find(
        (l) => l.linkId === linkId,
      )
      if (!replay) {
        fail(ctx, 500, '服务链接重放投影失败（事件在账但无法投影）', { code: 'write_failed' })
        return
      }
      ok(ctx, { link: replay, replayed: true })
      return
    }
    const payload: ServiceLinkCreatedPayload = {
      linkId,
      taskId,
      requesterDomain: requester.requesterDomain,
      executorDomain,
      executorUnitId: resolution.unit.unitId, // 落身份主键（客户端按名称引用也规范化）
      executorUnitType: resolution.unit.unitType,
      kind: input.kind as ServiceLinkKind,
      acceptanceStatements: (input.acceptanceStatements as unknown[]).filter(nonEmpty),
      responseDueAt: input.responseDueAt as number | null,
    }
    const appended = appendEvent(
      id,
      'service_link_created',
      payload as unknown as Record<string, unknown>,
      actor,
      contract.version,
    )
    if (!appended.ok) {
      fail(ctx, 500, '服务链接事件写入失败', { code: 'write_failed' })
      return
    }
    let link: ReturnType<typeof projectServiceLinks>[number] | undefined
    try {
      link = projectServiceLinks(listEvents(id), linkDeps.serviceLinkContext(), Date.now()).find(
        (l) => l.linkId === linkId,
      )
    } catch {
      fail(ctx, 500, '服务链接事件已入账但投影读取失败（读侧可重试）', { code: 'write_failed' })
      return
    }
    if (!link) {
      fail(ctx, 500, '服务链接投影失败（事件已入账，读侧可重试）', { code: 'write_failed' })
      return
    }
    created(ctx, { link })
  })

  // GET /:id/service-links：服务链接列表（与详情同读权限：任意登录用户可读；未登录 401）。
  // 四类服务事件投影后按 linkId 排序；stale/overdue 每次现算（runId 与墙钟即时反映）。
  // sources 报注册表/身份册/看板三面可用性，缺源可见但不阻断链接事实读取。
  // 读面 authz（终审 I6）：owner/verifier 全量；其他登录用户 metadata——验收陈述与
  // 取消理由不对外，状态/签名/取消时间与取消人保留（readScope 落在响应级）。
  router.get('/:id/service-links', async (ctx) => {
    const id = String(ctx.params.id ?? '')
    const contract = getContract(id)
    if (!contract) {
      fail(ctx, 404, '合同不存在', { code: 'not_found' })
      return
    }
    const user = ctx.state?.user as { username?: unknown } | undefined
    if (!user || typeof user.username !== 'string' || !user.username.trim()) {
      fail(ctx, 401, '服务链接列表需要登录用户（服务端身份）', { code: 'authenticated_actor_required' })
      return
    }
    // 看板不可读时 runId 事实缺席，stale 会被误报成 true：整面 503，不返回误导读数。
    const readability = await linkDeps.kanbanReadability(kanbanRoot())
    if (readability.state !== 'readable') {
      fail(ctx, 503, '看板库不可用（无法判定签名时效）', {
        code: 'board_unavailable',
        problems: [boardProblemOf(readability)],
      })
      return
    }
    const scope = readScopeOf(contract, actorOf(ctx))
    const events = listEvents(id).filter((e) => SERVICE_LINK_EVENT_TYPE_SET.has(e.type))
    const links = projectServiceLinks(events, linkDeps.serviceLinkContext(), Date.now())
    links.sort((a, b) => (a.linkId < b.linkId ? -1 : a.linkId > b.linkId ? 1 : 0))
    const visible = scope === 'full' ? links : links.map(redactServiceLink)
    ok(ctx, { links: visible, sources: serviceLinkSources(true), readScope: scope })
  })

  // ---------- FDE 批二 Task 4：专业复核 / 业务接受 / 取消 ----------

  // POST /:id/service-links/:linkId/delivery-review：专业交付复核（spec 批二 §3）。
  // 公共前导（合同/登录/幂等/链接/看板）由 loadLinkWriteContext 统一；本路由只管责任
  // 口径：责任卡重新解析（不信任创建时快照）→ 类型漂移 422 → 签署人资格 403 →
  // 最新 run 409 → 交付证据 409 → 双签独立性 409。角色由责任卡定：主责签 primary，
  // post 型复核人签 reviewer；assistant 型复核人字段不得代签。签名身份/时间/run
  // 全部取服务端事实，请求体冒填忽略。
  router.post('/:id/service-links/:linkId/delivery-review', async (ctx) => {
    const wctx = await loadLinkWriteContext(ctx, {
      authzMode: 'login',
      idKey: 'reviewId',
      eventType: 'service_link_delivery_reviewed',
      unauthenticatedMessage: '专业复核需要登录用户（服务端身份）',
      forbiddenMessage: '仅责任卡主责任人或复核人可签署专业复核',
      invalidMessage: '专业复核入参非法',
      boardMessage: '看板库不可用（无法绑定交付 run）',
      onCancelled: 'reject',
    })
    if (!wctx) return
    const { contract, actor, outcomeId, linkId, body, idValue } = wctx
    const createdPayload = wctx.createdEvent.payload as Partial<ServiceLinkCreatedPayload>
    const executorDomain =
      typeof createdPayload.executorDomain === 'string' ? createdPayload.executorDomain : ''
    const executorUnitId =
      typeof createdPayload.executorUnitId === 'string' ? createdPayload.executorUnitId : ''
    // 责任卡按当前身份册重新解析：创建时的单元快照不再作数（卡可换人/停用/退役）。
    const resolution = linkDeps.resolveExecutorUnit(executorDomain, executorUnitId)
    if (!resolution.ok) {
      fail(ctx, 422, '执行单元重新解析失败（责任卡可能已变更）', {
        code: 'unit_unresolved',
        problems: [resolution.problem],
      })
      return
    }
    // 责任卡类型漂移：投影按创建时 executorUnitType 算应签角色，签署却按当前卡判资格；
    // 两口径不一致会让双签要求被绕过或让链接永久 pending。类型变了必须重建链接。
    if (createdPayload.executorUnitType !== resolution.unit.unitType) {
      fail(ctx, 422, '执行单元类型已变化（无法按原责任口径复核）', {
        code: 'unit_changed',
        problems: [
          `执行单元类型已变化，请重建服务链接（创建时 ${String(createdPayload.executorUnitType ?? '未知')}，当前 ${resolution.unit.unitType}）`,
        ],
      })
      return
    }
    let role: ServiceLinkReviewRole | null = null
    if (actor === resolution.unit.primaryOwner) role = 'primary'
    else if (actor === resolution.unit.reviewer && resolution.unit.unitType !== 'assistant') {
      role = 'reviewer'
    }
    if (!role) {
      fail(ctx, 403, '仅责任卡主责任人或复核人可签署专业复核', {
        code: 'not_responsible_signer',
      })
      return
    }
    const taskId = typeof createdPayload.taskId === 'string' ? createdPayload.taskId : ''
    const facts = linkDeps.taskRunFacts(taskId)
    const runId = facts.latestRunId
    if (!runId) {
      fail(ctx, 409, '任务尚无交付 run（无法绑定复核）', {
        code: 'no_run',
        problems: [`任务 ${taskId || '(空)'} 无可用 runId`],
      })
      return
    }
    // 复核是「对交付的复核」：任务必须已有交付证据（终审 I5），空口签署不成立。
    if (facts.evidenceCount <= 0) {
      fail(ctx, 409, '任务尚无交付证据，不能签署专业复核', {
        code: 'no_delivery_evidence',
        problems: [`任务 ${taskId || '(空)'} 尚无交付证据，不能签署专业复核`],
      })
      return
    }
    // 落账前按最新账重判：并发取消/同 reviewId 已落账不得被旧快照覆盖（终审 I1）。
    const fresh = recheckLinkWriteBeforeAppend(
      ctx,
      outcomeId,
      'service_link_delivery_reviewed',
      'reviewId',
      idValue,
    )
    if (!fresh) return
    if (linkCancelledIn(fresh.events, linkId)) {
      fail(ctx, 409, '服务链接已取消，不能再复核或接受', { code: 'link_cancelled' })
      return
    }
    // 顶岗双签独立性（终审 C1）：同一自然人不得在同一 run 上同时占主责与复核两个
    // 角色——责任卡换人可让同一人先后解析成不同角色，必须按已落账签名拒绝。
    const otherRole = resolution.unit.requiredRoles.find((r) => r !== role)
    const samePersonOtherRole =
      otherRole !== undefined &&
      fresh.events.some((e) => {
        if (e.type !== 'service_link_delivery_reviewed') return false
        const p = e.payload as Record<string, unknown>
        return p.linkId === linkId && p.personId === actor && p.role === otherRole && p.runId === runId
      })
    if (samePersonOtherRole) {
      fail(ctx, 409, '主责任人与复核人不得为同一自然人', {
        code: 'not_independent_signer',
        problems: ['主责任人与复核人不得为同一自然人'],
      })
      return
    }
    const payload: Record<string, unknown> = {
      linkId,
      reviewId: idValue,
      personId: actor, // 服务端身份，请求体 personId/role/signedAt 一律忽略
      role,
      runId,
      signedAt: Date.now(),
    }
    if (typeof body.note === 'string' && body.note.trim()) payload.note = body.note
    const appended = appendEvent(
      outcomeId,
      'service_link_delivery_reviewed',
      payload,
      actor,
      contract.version,
    )
    if (!appended.ok) {
      fail(ctx, 500, '专业复核事件写入失败', { code: 'write_failed' })
      return
    }
    respondLinkCreated(ctx, outcomeId, linkId)
  })

  // POST /:id/service-links/:linkId/business-acceptance：业务接受（spec 批二 §3）。
  // 公共前导后：owner only（helper）；复核门先于运行事实——投影非 reviewed 或 stale
  // → 409 review_incomplete（无 run 的链接本就投影为 pending_review，不走独立 no_run）；
  // reviewed 要求当前 run 双签齐备，此时 runId 必存在；取不到=内部不一致 500。
  // 之后校验任务终态（done/archived），接受人/run 取服务端事实。
  router.post('/:id/service-links/:linkId/business-acceptance', async (ctx) => {
    const wctx = await loadLinkWriteContext(ctx, {
      authzMode: 'owner',
      idKey: 'acceptanceId',
      eventType: 'service_link_business_accepted',
      forbiddenMessage: '仅结果责任人（ownerPersonId）可签署业务接受',
      invalidMessage: '业务接受入参非法',
      boardMessage: '看板库不可用（无法校验交付 run 与任务终态）',
      onCancelled: 'reject',
    })
    if (!wctx) return
    const { contract, actor, outcomeId, linkId, body, idValue } = wctx
    const createdPayload = wctx.createdEvent.payload as Partial<ServiceLinkCreatedPayload>
    const taskId = typeof createdPayload.taskId === 'string' ? createdPayload.taskId : ''
    // 落账前按最新账重判（终审 I1）：并发取消/同 acceptanceId 已落账不得被旧快照覆盖。
    const fresh = recheckLinkWriteBeforeAppend(
      ctx,
      outcomeId,
      'service_link_business_accepted',
      'acceptanceId',
      idValue,
    )
    if (!fresh) return
    if (linkCancelledIn(fresh.events, linkId)) {
      fail(ctx, 409, '服务链接已取消，不能再复核或接受', { code: 'link_cancelled' })
      return
    }
    // 复核齐备判定用最新账只读投影现算（stale 按最新 run）；先于任务事实读取。
    const link = projectLinkFrom(fresh.events, linkId)
    if (!link) {
      fail(ctx, 500, '服务链接投影失败（无法校验复核齐备）', { code: 'write_failed' })
      return
    }
    if (link.state !== 'reviewed' || link.stale) {
      fail(ctx, 409, '专业复核未齐备或已过期，不能业务接受', {
        code: 'review_incomplete',
        problems: [link.stale ? '当前交付 run 的专业复核已过期' : '专业复核尚未齐备'],
      })
      return
    }
    const facts = linkDeps.taskRunFacts(taskId)
    const runId = facts.latestRunId
    if (!runId) {
      // reviewed 需要当前 run 的双签，runId 不可能缺失：投影与运行事实不同源/竞态。
      console.warn(`[outcome-controller] 服务链接 ${linkId} 复核齐备但无 latestRunId（内部不一致）`)
      fail(ctx, 500, '服务链接复核齐备但运行事实缺失（内部不一致）', {
        code: 'internal_inconsistent',
      })
      return
    }
    if (facts.status !== 'done' && facts.status !== 'archived') {
      fail(ctx, 409, `任务未达终态（当前 ${facts.status ?? '未知'}）`, {
        code: 'task_not_terminal',
        problems: [`仅 done/archived 任务可业务接受（当前 ${facts.status ?? '未知'}）`],
      })
      return
    }
    const payload: Record<string, unknown> = {
      linkId,
      acceptanceId: idValue,
      acceptedBy: actor, // 服务端身份，请求体 acceptedBy 一律忽略
      runId,
      acceptedAt: Date.now(),
    }
    if (typeof body.note === 'string' && body.note.trim()) payload.note = body.note
    const appended = appendEvent(
      outcomeId,
      'service_link_business_accepted',
      payload,
      actor,
      contract.version,
    )
    if (!appended.ok) {
      fail(ctx, 500, '业务接受事件写入失败', { code: 'write_failed' })
      return
    }
    respondLinkCreated(ctx, outcomeId, linkId)
  })

  // POST /:id/service-links/:linkId/cancellation：有理由地取消（spec 批二 §3）。
  // 公共前导后：已取消 → 200 幂等终态（不探查看板、不追加）；accepted 是终态 →
  // 409 link_accepted（规格未授权撤销已接受链接）；仅 pending_review/reviewed 可取消。
  // reason trim 后至少 10 字。取消只终止服务关系：不迁移任务状态、不催办。
  router.post('/:id/service-links/:linkId/cancellation', async (ctx) => {
    const wctx = await loadLinkWriteContext(ctx, {
      authzMode: 'owner',
      idKey: 'cancellationId',
      eventType: 'service_link_cancelled',
      forbiddenMessage: '仅结果责任人（ownerPersonId）可取消服务链接',
      invalidMessage: '取消入参非法',
      boardMessage: '看板库不可用（无法校验链接事实）',
      onCancelled: 'allow',
    })
    if (!wctx) return
    const { contract, actor, outcomeId, linkId, body, idValue } = wctx
    // 落账前按最新账重判（终审 I1）：并发取消（异 cancellationId）不得追加第二次取消。
    const fresh = recheckLinkWriteBeforeAppend(
      ctx,
      outcomeId,
      'service_link_cancelled',
      'cancellationId',
      idValue,
    )
    if (!fresh) return
    const current = projectLinkFrom(fresh.events, linkId)
    if (!current) {
      fail(ctx, 500, '服务链接投影失败（无法校验链接状态）', { code: 'write_failed' })
      return
    }
    // 已取消链接：无论 cancellationId 新旧一律 200 返回现值，不追加第二次取消。
    if (linkCancelledIn(fresh.events, linkId)) {
      ok(ctx, { link: current, replayed: true })
      return
    }
    // accepted 是终态：已业务接受不可取消（撤销须由结果 owner 另立变更）。
    if (current.state === 'accepted') {
      fail(ctx, 409, '已业务接受的链接不可取消（如需撤销由结果 owner 另立变更）', {
        code: 'link_accepted',
        problems: ['已业务接受的链接不可取消；如需撤销由结果 owner 另立变更'],
      })
      return
    }
    const reason = typeof body.reason === 'string' ? body.reason.trim() : ''
    if (reason.length < 10) {
      fail(ctx, 422, '取消理由不足（trim 后至少 10 个字符）', {
        code: 'invalid_input',
        problems: ['reason 须至少 10 个字符（trim 后）'],
      })
      return
    }
    const payload: Record<string, unknown> = {
      linkId,
      cancellationId: idValue,
      reason,
      cancelledBy: actor, // 服务端身份，请求体 cancelledBy 一律忽略
      cancelledAt: Date.now(),
    }
    const appended = appendEvent(outcomeId, 'service_link_cancelled', payload, actor, contract.version)
    if (!appended.ok) {
      fail(ctx, 500, '取消事件写入失败', { code: 'write_failed' })
      return
    }
    respondLinkCreated(ctx, outcomeId, linkId)
  })


  return router
}

/** 默认路由实例：宿主挂载补丁（Task 8，patches/804）直接 import（实例名不变，补丁
 *  无需随动）。Task 10 起注入真实现——observing 终态守卫/根任务摘要/归属证明均走
 *  kanban-resolution 看板库只读正身（批一 fail-closed 桩退役）。 */
export const outcomeRoutes: Router = createOutcomeRoutes({
  tasksTerminalOf,
  taskSummaryOf: rootTaskSummary,
  verifyRootTask: verifyRootTaskFor,
})
