// overlay/custom/server/loop/graph/phase-nodes.ts
// P1 Task 3 — 五阶段节点工厂：把 Loop 引擎的真实阶段函数绑定为 graph 节点
// discovery / handoff / validation / persistence + gate(R3) + stop-check + human 审批
//
// 设计约束（plan Task 3 + spec §7B.7 P1 微调，2026-09-10）：
// - dryRun=true 时对外副作用（worktree 创建/dispatch/kanban 写/store 台账写）只记日志不执行
//   （shadow 双跑护栏）；channel 状态仍推进，保证 shadow run 走完全流程
// - loop.* 兼容事件经 ctx.deps.emitEvent 桥接转发（装配层按 type 前缀分流到 loop 通道，前端无感）
// - gate 守卫三分法（Jira workflow）：validator=数据校验，失败停在 gate（第几条命令、exitCode、
//   stderr 摘要写进 repairQueue），post 副作用链不执行；post=成功路径上按声明顺序执行的副作用链，
//   单条失败仅 warn 不阻断主流程
// - 审批断链修复：validation 仅在 blocker=human_approval_required/wait 时返回 NodeResult.interrupt 且
//   自路由（goto 回本节点）——runtime interrupt 暂停时保存的 nextNodes 即本节点，resume 写入
//   __resume:<interruptId> 通道后节点重入消费裁决；无 goto 自路由则 resume 直达下游节点，裁决无人消费
// - human 节点审批 config 三元组（JSM 建模）：approvers（审批人来源）/policy（通过策略）/onReject（拒绝去向）

import { execTemplateCommand } from '../../runtime/platform-exec'
import type { NodeDef, NodeContext, StateValues, StateUpdate } from './types'
import type { PredicateExpr } from './predicate'
import { evaluatePredicate } from './predicate'
import type {
  LoopInstance, LoopStats, TaskContract, VerificationRecord, LoopEvent, LoopStage, ContractStatus,
} from '../types'
import { isJudgeFailed } from '../types'
import type { LoopStateStore } from '../store/state-store'
import type { WorktreeManager } from '../engine/worktree-manager'
import type { SubagentDispatcher } from '../engine/subagent-dispatcher'
import type { Verifier } from '../engine/verifier'
import { BudgetGuard } from '../engine/budget-guard'
import { makeVerificationBlocker } from '../engine/verification-policy'

/** I7 成本断链闭合：阶段节点完成即按 BudgetGuard.estimateTickCost 的档位计费
 *  （档位表单一事实源在 budget-guard，不在此复制）。runtime 的 recordCost 包装
 *  负责 run 维度累计（instance.totalCost）并把 cost.recorded 事件写进事件日志。
 *  dryRun（shadow 双跑）同样计费——成本序列同属双跑观测面，且不产生对外副作用。 */
const costEstimator = new BudgetGuard(() => {})

function recordPhaseCost(loop: LoopInstance, ctx: NodeContext): void {
  ctx.deps.recordCost?.(costEstimator.estimateTickCost(loop))
}

/** 编译器与节点共用的 channel 键约定。
 *  reducer 约定：contracts（appendContractsById）/ verifications / gateResults / repairQueue /
 *  approvalResult = append；stage / stopMet / repairNeeded / phaseProgress = overwrite
 *  （phaseProgress 由节点整表维护，handoff 重新交接时清除对应契约的标记）。 */
export const CH = {
  contracts: 'contracts',
  verifications: 'verifications',
  stage: 'stage',
  stopMet: 'stopMet',
  gateResults: 'gateResults',
  repairQueue: 'repairQueue',
  /** 布尔路由信号：PredicateExpr 无法表达数组非空，repair 回边条件以此路由 */
  repairNeeded: 'repairNeeded',
  /** 审批裁决流水（human 节点与 validation 人工门禁共用，append） */
  approvalResult: 'approvalResult',
  /** 节点内部簿记（overwrite）：验证轮次 / 已持久化标记——repair 循环重入的幂等去重 */
  phaseProgress: 'phaseProgress',
} as const

// ---------------------------------------------------------------------------
// 依赖接口
// ---------------------------------------------------------------------------

/** 连接器最小接口（github/local-git/webhook 三实现的结构公共超集） */
export interface Connector {
  discover(loop: LoopInstance): Promise<TaskContract[]>
}

/** 持久化失败结果（P2 Task 4）：适配器把 kanban 写入失败收敛为该值返回（不抛），
 *  persistence 节点据此发 loop.persist-failed 并把契约推入 repairQueue 走守卫回边。 */
export interface PersistFailure {
  ok: false
  error: string
}

export function isPersistFailure(r: unknown): r is PersistFailure {
  return typeof r === 'object' && r !== null && (r as { ok?: unknown }).ok === false
}

/** 持久化产物（P3 Task 7）：artifact 字符串 + 显式 taskId（替代按 `kanban:` 前缀反解）。
 *  taskId 缺省 = 适配器产物无对应工作项（如 dryrun 标记）。 */
export interface PersistedArtifact {
  artifact: string
  taskId?: string
}

/** 适配器成功返回值：纯字符串（旧形态兼容）或结构化产物 */
export type PersistResult = string | PersistedArtifact

/** 产物字符串读取（两种形态统一出口） */
export function persistArtifactOf(r: PersistResult): string {
  return typeof r === 'string' ? r : r.artifact
}

/** 显式 taskId 读取：字符串形态（旧适配器）无 taskId，不猜测不反解 */
export function persistTaskIdOf(r: PersistResult): string | undefined {
  return typeof r === 'string' ? undefined : r.taskId
}

/** 持久化适配器：产物落 kanban/commit/PR（断链 2 的真实副作用出口）。
 *  返回 artifact（字符串或 PersistedArtifact 结构化产物，P3 Task 7 起携带显式 taskId）；
 *  P2 Task 4 起可返回 PersistFailure（失败不炸 run）。
 *  适配器自身抛出的异常仍向上传播（意外缺陷 fail-loud，与 kanban CLI 可预期失败区分）。 */
export interface PersistenceAdapter {
  persist(
    contract: TaskContract,
    verification: VerificationRecord,
    loop: LoopInstance,
    dryRun: boolean,
  ): Promise<PersistResult | PersistFailure>
}

export interface PhaseNodeDeps {
  store: LoopStateStore
  connectors: Connector[]
  worktreeManager: WorktreeManager
  dispatcher: SubagentDispatcher
  verifier: Verifier
  persistence: PersistenceAdapter
  dryRun: boolean
  log?: (msg: string) => void
  /** R2：派发前向 worktree 注入 GRAPH-CONTEXT.md（装配层绑定 workspace-context.ts；
   *  失败不阻断派发——上下文是增强不是依赖） */
  injectWorkspaceContext?: (contract: TaskContract, worktreeId: string) => Promise<void>
  /** validation 人工门禁的审批三元组缺省：approvers 取自 contract.verificationIntent.human.approvers，
   *  此处只配 policy / onReject（缺省 all / { goto: 'handoff' }，即守卫回边）；
   *  timeout 同源透传（缺省 escalate + 72h，P2 台账 h） */
  approvals?: { policy?: ApprovalPolicy; onReject?: OnReject; timeout?: InterruptTimeoutConfig }
}

// ---------------------------------------------------------------------------
// 审批三元组（spec §7B.7：审批人来源 / 通过策略 / 拒绝去向）
// ---------------------------------------------------------------------------

export type ApproverSource = string[] | { from: 'channel' | 'assignee'; name?: string }
export type ApprovalPolicy = 'all' | 'majority' | 'any' | 'specified'
export type OnReject = { goto: string } | 'fail'

/** interrupt 超时策略（P2 台账 h）：审批 interrupt 无人应答达 ms 后的处置方式。
 *  escalate=发 loop.escalated 告警并保持等待（默认）；auto-approve-with-log=自动通过并留痕；
 *  fail=run 判失败。配置随 interrupt value 进 checkpoint（扫描器持久判定源）。 */
export type InterruptTimeoutAction = 'escalate' | 'auto-approve-with-log' | 'fail'

export interface InterruptTimeoutConfig {
  /** 超时时长 ms；缺省用扫描器默认（72h） */
  ms?: number
  /** 超时策略；缺省 escalate */
  onTimeout?: InterruptTimeoutAction
}

export interface ApprovalsConfig {
  approvers: ApproverSource
  policy: ApprovalPolicy
  onReject: OnReject
  /** interrupt 超时策略（P2 台账 h）；缺省 escalate + 72h */
  timeout?: InterruptTimeoutConfig
}

export interface ApprovalDecision {
  approver: string
  decision: 'approved' | 'rejected'
  comment?: string
}

export interface ApprovalOutcome {
  approved: boolean
  decisions: ApprovalDecision[]
  decidedBy: string[]
}

/** approvalResult 通道条目（append） */
export interface ApprovalDecisionRecord {
  nodeId: string
  contractId?: string
  approved: boolean
  decidedBy: string[]
  decisions: ApprovalDecision[]
  policy: ApprovalPolicy
  approvers?: string[]
  ts: string
}

/** resume 值归一化为裁决列表。接受：boolean / 'approved' 等字符串 / { approved } /
 *  { decision, approver?, comment? } / { decisions: [...] } / 数组。'changes-requested' 按拒绝计。 */
export function normalizeDecisions(value: unknown): ApprovalDecision[] {
  if (value == null) return []
  if (typeof value === 'boolean') {
    return [{ approver: 'resume', decision: value ? 'approved' : 'rejected' }]
  }
  if (typeof value === 'string') {
    return [{ approver: 'resume', decision: value === 'approved' ? 'approved' : 'rejected' }]
  }
  if (Array.isArray(value)) return value.flatMap(normalizeDecisions)
  if (typeof value === 'object') {
    const o = value as Record<string, unknown>
    if (Array.isArray(o.decisions)) return (o.decisions as unknown[]).flatMap(normalizeDecisions)
    if (typeof o.approved === 'boolean') {
      return [{
        approver: o.approver != null ? String(o.approver) : 'resume',
        decision: o.approved ? 'approved' : 'rejected',
      }]
    }
    if (typeof o.decision === 'string') {
      return [{
        approver: o.approver != null ? String(o.approver) : 'resume',
        decision: o.decision === 'approved' ? 'approved' : 'rejected',
        comment: typeof o.comment === 'string' ? o.comment : undefined,
      }]
    }
  }
  return []
}

/** 审批人来源解析：名单 / 状态通道 / 契约 assignee */
export function resolveApprovers(source: ApproverSource, state: StateValues): string[] {
  if (Array.isArray(source)) return source
  if (source.from === 'channel') {
    const v = state[source.name ?? 'approvers']
    return Array.isArray(v) ? v.map(String) : []
  }
  const assignee = state['assignee']
  return assignee != null ? [String(assignee)] : ['assignee']
}

/** 通过策略判定（JSM 语义）：all=全体同意、majority=过半、any=任一、specified=指定 approvers 全体。
 *  specified 的 approvers 为动态来源（channel/assignee）时退化为 all 语义。 */
export function evaluateApprovalPolicy(
  cfg: { approvers: ApproverSource; policy: ApprovalPolicy },
  resumeValue: unknown,
): ApprovalOutcome {
  const decisions = normalizeDecisions(resumeValue)
  if (decisions.length === 0) return { approved: false, decisions, decidedBy: [] }
  const approvedCount = decisions.filter(d => d.decision === 'approved').length
  let approved: boolean
  switch (cfg.policy) {
    case 'any': approved = approvedCount >= 1; break
    case 'majority': approved = approvedCount * 2 > decisions.length; break
    case 'specified': {
      if (Array.isArray(cfg.approvers)) {
        approved = cfg.approvers.every(name =>
          decisions.some(d => d.approver === name && d.decision === 'approved'))
      } else {
        approved = approvedCount === decisions.length
      }
      break
    }
    case 'all':
    default: approved = approvedCount === decisions.length; break
  }
  return {
    approved,
    decisions,
    decidedBy: decisions.filter(d => d.decision === 'approved').map(d => d.approver),
  }
}

// ---------------------------------------------------------------------------
// interrupt / resume 握手约定
// ---------------------------------------------------------------------------

/** validation 人工门禁 interrupt id：契约 id + attempts 后缀——repair 循环重开审批时，
 *  上一轮残留的 __resume 通道不会被判作新裁决 */
export function approvalInterruptId(contractId: string, attempts: number): string {
  return `approval:${contractId}@${attempts}`
}

/** runtime resumeFromCheckpoint 把 resume 值写入 `__resume:<interruptId>` 通道 */
export function resumeChannel(interruptId: string): string {
  return `__resume:${interruptId}`
}

// ---------------------------------------------------------------------------
// 节点簿记与 repair 条目
// ---------------------------------------------------------------------------

export type PhaseProgressEntry =
  | { kind: 'verified'; contractId: string; attempts: number; ts: string }
  | { kind: 'persisted'; contractId: string; ts: string }
  /** persistence 写入失败（repair 重试中）：attempts 为本 run 内该契约的 persist 失败轮数 */
  | { kind: 'persist-failed'; contractId: string; attempts: number; ts: string }
  /** persistence 重试封顶升级（终态）：契约已标 escalated，不再重试 */
  | { kind: 'persist-escalated'; contractId: string; attempts: number; ts: string }

export interface RepairEntry {
  source: 'validation' | 'gate' | 'persistence'
  contractId?: string
  name?: string
  message: string
  ts: string
}

function progressOf(state: StateValues): PhaseProgressEntry[] {
  const v = state[CH.phaseProgress]
  return Array.isArray(v) ? [...v as PhaseProgressEntry[]] : []
}

/** 台账累差基准（P3 Task 1）：闭包里的 loop.stats 是编译时快照，repair 回边使同一 run 内
 *  validation/persistence 节点多次激活——按快照写会把上一轮已落库的增量覆盖掉（多轮成功
 *  tasksCompleted 少计、多轮升级 tasksBlocked 少计）。写台账前先从 store 读现值作基准；
 *  store 读不到（mock/旧装配）回退闭包快照，行为与旧实现一致。 */
async function currentStats(loop: LoopInstance, deps: PhaseNodeDeps): Promise<LoopStats> {
  const cur = await deps.store.getLoop(loop.id).catch(() => null)
  return cur?.stats ?? loop.stats
}

const now = () => new Date().toISOString()

/** loop.* 事件经 GraphDeps.emitEvent 桥接：装配层实现按 type 前缀 'loop.' 分流 */
function emitLoopEvent(ctx: NodeContext, event: LoopEvent): void {
  void ctx.deps.emitEvent(event as unknown as Parameters<NodeContext['deps']['emitEvent']>[0])
}

async function transition(
  loop: LoopInstance, deps: PhaseNodeDeps, ctx: NodeContext,
  from: LoopStage, to: LoopStage, reason: string,
): Promise<void> {
  emitLoopEvent(ctx, { type: 'loop.stage-transition', loopId: loop.id, from, to, reason, ts: now() })
  if (!deps.dryRun) await deps.store.updateLoop(loop.id, { stage: to })
}

/** contracts 通道的 dedup-by-id append reducer（同一契约多轮更新只留最新） */
export function appendContractsById(old: TaskContract[] | undefined, next: TaskContract[]): TaskContract[] {
  const merged = new Map((old ?? []).map(c => [c.id, c]))
  for (const c of next) merged.set(c.id, c)
  return [...merged.values()]
}

/** 旧引擎 determineFailType 语义对齐（isJudgeFailed：pending/skipped 不算失败，旧数据回退 passed 布尔） */
function failTypeOf(record: VerificationRecord): string {
  if (record.blocker) return record.blocker.code
  if (record.results.programmatic.some(p => !p.passed)) return 'programmatic'
  if (isJudgeFailed(record.results.judge)) return 'judge'
  if (record.results.human && record.results.human.decision !== 'approved') return 'human'
  return 'unknown'
}

function approvalTriple(deps: PhaseNodeDeps, contract: TaskContract): ApprovalsConfig {
  return {
    approvers: contract.verificationIntent.human?.approvers ?? ['assignee'],
    policy: deps.approvals?.policy ?? 'all',
    onReject: deps.approvals?.onReject ?? { goto: 'handoff' },
    timeout: deps.approvals?.timeout,
  }
}

// ---------------------------------------------------------------------------
// 五阶段节点工厂
// ---------------------------------------------------------------------------

/**
 * 五阶段节点工厂。execute 读 channel 状态、调真实模块、返回 update（含 contracts /
 * verifications / stage 等 channel 键）。
 */
export function createPhaseNode(
  phase: 'discovery' | 'handoff' | 'validation' | 'persistence',
  loop: LoopInstance,
  deps: PhaseNodeDeps,
): NodeDef {
  const to: LoopStage = phase
  const from: LoopStage = phase === 'discovery' ? loop.stage : (
    { handoff: 'discovery', validation: 'handoff', persistence: 'validation' } as const
  )[phase as 'handoff' | 'validation' | 'persistence']

  const execute = async (state: StateValues, ctx: NodeContext) => {
    await transition(loop, deps, ctx, from, to, `${phase} node start`)

    // 阶段工作完成即计费（含 validation 的审批 interrupt 早退——程序化验证已真实执行）
    const result = phase === 'discovery'
      ? await runDiscovery(loop, deps, ctx)
      : phase === 'handoff'
        ? await runHandoff(loop, deps, ctx, state)
        : phase === 'validation'
          ? await runValidation(loop, deps, ctx, state)
          : await runPersistence(loop, deps, ctx, state)
    recordPhaseCost(loop, ctx)
    return result
  }

  return {
    id: phase,
    type: 'function',
    label: `${loop.name}:${phase}`,
    execute,
  }
}

// ---------------------------------------------------------------------------
// discovery
// ---------------------------------------------------------------------------

async function runDiscovery(
  loop: LoopInstance, deps: PhaseNodeDeps, ctx: NodeContext,
) {
  const contracts: TaskContract[] = []
  for (const connector of deps.connectors) {
    contracts.push(...await connector.discover(loop))
  }
  for (const c of contracts) {
    if (!deps.dryRun) await deps.store.appendContract(c)
    emitLoopEvent(ctx, { type: 'loop.task-discovered', loopId: loop.id, contract: c, ts: now() })
  }
  return {
    update: contracts.length === 0
      ? { [CH.contracts]: [], [CH.stage]: 'scheduling' as LoopStage }
      // stage 是 discovery 出边的路由信号：有契约 → handoff，无契约 → scheduling 短路
      : { [CH.contracts]: contracts, [CH.stage]: 'handoff' as LoopStage },
  }
}

// ---------------------------------------------------------------------------
// handoff
// ---------------------------------------------------------------------------

async function runHandoff(
  loop: LoopInstance, deps: PhaseNodeDeps, ctx: NodeContext, state: StateValues,
) {
  const contracts = (state[CH.contracts] as TaskContract[] | undefined) ?? []
  const progress = progressOf(state)
  const updated: TaskContract[] = []
  const log = deps.log ?? (() => {})
  const handedOff = new Set<string>()

  for (const c of contracts) {
    if (c.status !== 'queued') continue // 只交接排队中的契约；修复回流的由 validation 重新置队
    handedOff.add(c.id)
    if (deps.dryRun) {
      // 双跑护栏：不建 worktree、不派发 agent、不写 store；通道内以 dryrun: 前缀标记推进流程
      const worktreeId = `dryrun:${c.id}`
      log(`[dry-run] handoff side effects skipped (worktree+dispatch) for ${c.id}`)
      emitLoopEvent(ctx, {
        type: 'loop.task-handed-off', loopId: loop.id,
        contractId: c.id, worktreeId, ts: now(),
      })
      updated.push({ ...c, status: 'in-progress', worktreeId })
      continue
    }
    const worktreeId = await deps.worktreeManager.create(c)
    const withWorktree = { ...c, worktreeId, status: 'in-progress' as const }
    if (deps.injectWorkspaceContext) {
      try {
        await deps.injectWorkspaceContext(c, worktreeId)
      } catch (err) {
        log(`workspace context injection failed for ${c.id} (non-blocking): ${err instanceof Error ? err.message : err}`)
      }
    }
    await deps.dispatcher.dispatch(withWorktree, 'maker')
    await deps.store.updateContract(c.id, { status: 'in-progress', worktreeId })
    emitLoopEvent(ctx, {
      type: 'loop.task-handed-off', loopId: loop.id,
      contractId: c.id, worktreeId, ts: now(),
    })
    updated.push(withWorktree)
  }

  // 修复环：重新交接的契约清除轮次/持久化标记 → validation 重新验证、persistence 允许重新落库
  const cleared = progress.filter(e => !handedOff.has(e.contractId))
  const update: StateUpdate = { [CH.contracts]: updated, [CH.stage]: 'handoff' as LoopStage }
  if (cleared.length !== progress.length) update[CH.phaseProgress] = cleared
  return { update }
}

// ---------------------------------------------------------------------------
// validation
// ---------------------------------------------------------------------------

const VERIFY_TARGET_STATUSES: ContractStatus[] = ['in-progress', 'submitted', 'verifying']

async function runValidation(
  loop: LoopInstance, deps: PhaseNodeDeps, ctx: NodeContext, state: StateValues,
) {
  const contracts = (state[CH.contracts] as TaskContract[] | undefined) ?? []
  const progress = progressOf(state)
  const records: VerificationRecord[] = []
  const updated: TaskContract[] = []
  const repairQueue: RepairEntry[] = []
  const approvalRecords: ApprovalDecisionRecord[] = []
  let escalatedCount = 0

  const buildUpdate = (): StateUpdate => {
    const update: StateUpdate = {
      [CH.verifications]: records,
      [CH.contracts]: updated,
      [CH.repairQueue]: repairQueue,
      [CH.repairNeeded]: repairQueue.length > 0,
      [CH.phaseProgress]: progress,
      [CH.stage]: 'validation' as LoopStage,
    }
    if (approvalRecords.length > 0) update[CH.approvalResult] = approvalRecords
    return update
  }

  for (const c of contracts.filter(c => VERIFY_TARGET_STATUSES.includes(c.status))) {
    let record: VerificationRecord
    let resumed: { outcome: ApprovalOutcome; triple: ApprovalsConfig } | null = null

    // resume 消费：本契约的人工裁决已写入 __resume 通道（interrupt goto 自路由回本节点后重入）。
    // interrupt id 带 attempts 后缀：repair 循环重开审批时，上一轮残留通道不会被判作新裁决。
    const resumeValue = state[resumeChannel(approvalInterruptId(c.id, c.attempts))]
    if (resumeValue !== undefined) {
      const triple = approvalTriple(deps, c)
      const outcome = evaluateApprovalPolicy(triple, resumeValue)
      resumed = { outcome, triple }
      approvalRecords.push({
        nodeId: 'validation', contractId: c.id, approved: outcome.approved,
        decidedBy: outcome.decidedBy, decisions: outcome.decisions,
        policy: triple.policy, approvers: resolveApprovers(triple.approvers, state), ts: now(),
      })
      // 裁决合成：剥离 human gate 重验程序化/judge 项——审批期间状态可能已变化，失败仍走 repair
      const stripped = { ...c, verificationIntent: { ...c.verificationIntent, human: null } }
      const base = await deps.verifier.verify(stripped, loop)
      const overall = base.overall === 'pending'
        ? 'pending'
        : outcome.approved && base.overall === 'passed' ? 'passed' : 'failed'
      const blocker = base.overall !== 'passed'
        ? base.blocker
        : outcome.approved ? undefined : makeVerificationBlocker('human_rejected', '人工审批拒绝')
      record = {
        ...base,
        overall,
        blocker,
        results: {
          ...base.results,
          human: {
            approver: outcome.decisions[0]?.approver ?? 'resume',
            decision: outcome.approved ? 'approved' : 'rejected',
            comment: outcome.decisions.find(d => d.comment)?.comment ?? '',
            timestamp: now(),
          },
        },
      }
      progress.push({ kind: 'verified', contractId: c.id, attempts: c.attempts, ts: now() })
    } else {
      // 本轮已验证（resume 重入 / 同 run 重复激活）→ 跳过，不重跑 verifier
      if (progress.some(e => e.kind === 'verified' && e.contractId === c.id && e.attempts >= c.attempts)) continue
      record = await deps.verifier.verify(c, loop)
      if (record.overall === 'pending'
        && record.blocker?.action === 'wait'
        && record.blocker.code === 'human_approval_required') {
        // 审批断链修复：pending 人工审批 → graph interrupt，run 进 awaiting-input。
        // goto 指回 validation：resume 从 nextNodes 续跑（被打断节点不自动重跑），
        // __resume:<interruptId> 注入 state 后由本节点按三元组 policy 判定（见上方 resumed 分支）
        const triple = approvalTriple(deps, c)
        const interruptId = approvalInterruptId(c.id, c.attempts)
        return {
          update: {
            [CH.verifications]: records,
            [CH.contracts]: updated,
            [CH.phaseProgress]: progress,
            [CH.stage]: 'validation' as LoopStage,
          },
          interrupt: {
            id: interruptId,
            value: {
              kind: 'approval',
              contractId: c.id,
              loopId: loop.id,
              prompt: `Approval required for contract ${c.id} (${c.source.summary}) in loop ${loop.id}: ${loop.goal}`,
              contractSummary: {
                id: c.id, source: c.source.type, ref: c.source.ref, summary: c.source.summary,
                artifactType: c.resultTemplate.artifactType, attempts: c.attempts,
              },
              policy: triple,
              // 超时策略随 value 进 checkpoint（P2 台账 h）：扫描器从 pendingInterrupts[].value 读，
              // 不反查节点 config——checkpoint 是唯一持久事实源
              timeout: triple.timeout,
            },
          },
          goto: ['validation'],
        }
      }
      progress.push({ kind: 'verified', contractId: c.id, attempts: c.attempts, ts: now() })
    }

    if (!deps.dryRun) await deps.store.appendVerification(record)
    emitLoopEvent(ctx, {
      type: 'loop.verification-complete', contractId: c.id,
      passed: record.overall === 'passed', overall: record.overall, blocker: record.blocker, ts: now(),
    })
    records.push(record)

    if (record.overall !== 'passed') {
      const action = record.blocker?.action ?? 'repair'
      if (action === 'wait') {
        if (!deps.dryRun) await deps.store.updateContract(c.id, { status: 'submitted' })
        updated.push({ ...c, status: 'submitted' as const })
        continue
      }
      // repair 与 escalate 分流：配置/通道问题不消耗 maker 返工次数。
      const attempts = c.attempts + 1
      const escalated = action === 'escalate' || attempts >= c.maxAttempts
      if (!deps.dryRun) {
        await deps.store.updateContract(c.id, {
          attempts, status: escalated ? 'escalated' : 'queued',
        })
      }
      if (escalated) escalatedCount++
      else repairQueue.push({ source: 'validation', contractId: c.id, message: failTypeOf(record), ts: now() })
      updated.push({ ...c, attempts, status: escalated ? 'escalated' as const : 'queued' as const })

      // 只有人工实际拒绝才走 onReject；批准后自检 failed/pending 仍按 blocker 处置。
      if (resumed && !resumed.outcome.approved) {
        if (resumed.triple.onReject === 'fail') {
          throw new Error(
            `Approval rejected for contract ${c.id} (policy ${resumed.triple.policy}, onReject=fail): ${failTypeOf(record)}`,
          )
        }
        const target = resumed.triple.onReject.goto
        if (target !== 'handoff') {
          return { update: buildUpdate(), goto: [target] }
        }
      }
    } else {
      updated.push(c)
    }
  }

  if (!deps.dryRun && escalatedCount > 0) {
    const base = await currentStats(loop, deps)
    await deps.store.updateLoop(loop.id, {
      stats: { ...base, tasksBlocked: base.tasksBlocked + escalatedCount },
    })
  }
  return { update: buildUpdate() }
}

// ---------------------------------------------------------------------------
// persistence
// ---------------------------------------------------------------------------

async function runPersistence(
  loop: LoopInstance, deps: PhaseNodeDeps, ctx: NodeContext, state: StateValues,
) {
  const contracts = (state[CH.contracts] as TaskContract[] | undefined) ?? []
  const verifications = (state[CH.verifications] as VerificationRecord[] | undefined) ?? []
  const progress = progressOf(state)
  const log = deps.log ?? (() => {})
  let completed = 0
  let escalatedCount = 0
  const repairQueue: RepairEntry[] = []
  const updatedContracts: TaskContract[] = []

  for (const v of verifications) {
    if (v.overall !== 'passed') continue
    if (progress.some(e => e.kind === 'persisted' && e.contractId === v.contractId)) continue
    // 重试封顶升级的契约已终态（escalated），不再重试
    if (progress.some(e => e.kind === 'persist-escalated' && e.contractId === v.contractId)) continue
    const contract = contracts.find(c => c.id === v.contractId)
    if (!contract) continue
    if (deps.dryRun) {
      // shadow 对齐：discovery/handoff 同样在 dryRun 下发标记事件（dryrun: 前缀），
      // persistence 缺席会破坏双跑序列对比——事件只进 shadow 日志，非真实副作用。
      // runId 随事件透传（ctx.threadId 即 runId，graph-service 不变量）供双跑对比；
      // 零真实写入 → 无 taskId。
      log(`[dry-run] persistence skipped: persist for ${contract.id}`)
      emitLoopEvent(ctx, {
        type: 'loop.persisted', loopId: loop.id,
        contractId: contract.id, artifact: `dryrun:${contract.id}`,
        runId: ctx.threadId, ts: now(),
      })
      continue
    }
    const persistResult = await deps.persistence.persist(contract, v, loop, deps.dryRun)
    // P2 Task 4（审查修复）：真实 kanban 写入失败不炸 run。失败轮发 loop.persist-failed 并
    // 置 repairNeeded=true——编译器 persistence→handoff 双条件守卫边（与 validation 对称）
    // 在同一 super-step 直接回边重试（BSP 先 apply 再求值出边，gate 的 repairNeeded:false
    // 覆写碰不到本节点的信号）。不标 persisted：回边后本节点对该契约重试；台账不误计。
    if (isPersistFailure(persistResult)) {
      emitLoopEvent(ctx, {
        type: 'loop.persist-failed', loopId: loop.id,
        contractId: contract.id, error: persistResult.error, ts: now(),
      })
      const attempts = progress.filter(e => e.kind === 'persist-failed' && e.contractId === contract.id).length + 1
      if (attempts >= contract.maxAttempts) {
        // 随修 1：重试封顶须有终态（对齐 validation 语义）——契约标 escalated 进台账 +
        // tasksBlocked 计数 + loop.escalated 事件；不再置 repairNeeded（无谓重试）。
        // stop-check 对含 escalated 契约的 run 不判 stopMet（见 defaultEvaluateStop），
        // 否则"验证 passed 但交付物未落库"的 run 会被假判 completed（交付物静默丢失）。
        log(`persistence escalated for ${contract.id} after ${attempts} failed attempts: ${persistResult.error}`)
        escalatedCount++
        progress.push({ kind: 'persist-escalated', contractId: contract.id, attempts, ts: now() })
        const escalated = { ...contract, status: 'escalated' as const }
        updatedContracts.push(escalated)
        if (!deps.dryRun) await deps.store.updateContract(contract.id, { status: 'escalated' })
        emitLoopEvent(ctx, {
          type: 'loop.escalated', loopId: loop.id,
          reason: `persistence failed after ${attempts} attempts for ${contract.id}: ${persistResult.error}`,
          ts: now(),
        })
      } else {
        log(`persistence failed for ${contract.id} (attempt ${attempts}/${contract.maxAttempts}, queued for repair): ${persistResult.error}`)
        repairQueue.push({ source: 'persistence', contractId: contract.id, message: persistResult.error, ts: now() })
        progress.push({ kind: 'persist-failed', contractId: contract.id, attempts, ts: now() })
      }
      continue
    }
    completed++
    progress.push({ kind: 'persisted', contractId: contract.id, ts: now() })
    // P3 Task 7 显式关联链：artifact + taskId 结构化透传（适配器字符串形态无 taskId，
    // 不按前缀反解）；runId 同事件留痕——任务详情反查 run / 追溯矩阵的数据根。
    // taskId 有值时写契约台账（persistedTaskId），store 是反查的单一事实源。
    const artifact = persistArtifactOf(persistResult)
    const taskId = persistTaskIdOf(persistResult)
    if (taskId && !deps.dryRun) {
      await deps.store.updateContract(contract.id, { persistedTaskId: taskId })
    }
    emitLoopEvent(ctx, {
      type: 'loop.persisted', loopId: loop.id,
      contractId: contract.id, artifact,
      ...(taskId !== undefined ? { taskId } : {}),
      runId: ctx.threadId, ts: now(),
    })
  }
  if (!deps.dryRun && (completed > 0 || escalatedCount > 0)) {
    // P3 台账：基准取 store 现值（见 currentStats），repair 多轮成功/升级不再互相覆盖
    const base = await currentStats(loop, deps)
    await deps.store.updateLoop(loop.id, {
      stats: {
        ...base,
        tasksCompleted: base.tasksCompleted + completed,
        tasksBlocked: base.tasksBlocked + escalatedCount,
      },
    })
  }
  // repairNeeded / phaseProgress 每轮必须覆写（overwrite reducer）：成功轮若不显式清零，
  // 上一失败轮残留的 repairNeeded=true 会让守卫回边空转到 guard 耗尽
  const update: StateUpdate = {
    [CH.stage]: 'persistence' as LoopStage,
    [CH.phaseProgress]: progress,
    [CH.repairNeeded]: repairQueue.length > 0,
  }
  if (repairQueue.length > 0) update[CH.repairQueue] = repairQueue
  if (updatedContracts.length > 0) update[CH.contracts] = updatedContracts
  return { update }
}

// ---------------------------------------------------------------------------
// gate（R3 质量门禁）—— validator / post-function 两类语义（§7B.7 守卫三分法）
// ---------------------------------------------------------------------------

export interface GateCommand {
  name: string
  /** validator=数据校验，失败停在 gate（post 副作用链不执行）；post=成功路径上的副作用链 */
  kind: 'validator' | 'post'
  cmd: string
  cwd?: string
  timeoutMs?: number
}

export interface GateResult {
  name: string
  kind: 'validator' | 'post'
  passed: boolean
  exitCode: number
  durationMs: number
  stderr: string
  /** 失败原因：卡在第几条命令、差什么（exitCode + stderr 摘要） */
  message?: string
}

/** 可注入的命令执行器（测试 mock 用，不跑真实进程；缺省 execFile 真实执行） */
export type GateExec = (cmd: string, opts: { cwd?: string; timeoutMs?: number }) => Promise<{
  stdout: string
  stderr: string
  exitCode: number
}>

const defaultGateExec: GateExec = async (cmd, opts) => {
  try {
    // execTemplateCommand:win32 下 npm/npx 等是 .cmd shim 不能 execFile 直调;
    // POSIX 保持既有空白切分 + execFile 语义(见 runtime/platform-exec.ts)。
    await execTemplateCommand(cmd, {
      cwd: opts.cwd ?? process.cwd(),
      timeout: opts.timeoutMs ?? 60_000,
      maxBuffer: 1024 * 1024,
    })
    return { stdout: '', stderr: '', exitCode: 0 }
  } catch (err: unknown) {
    const e = err as { code?: number | string; stderr?: string; stdout?: string; message?: string; killed?: boolean }
    return {
      stdout: String(e.stdout ?? ''),
      stderr: String(e.stderr ?? e.message ?? '').slice(-512),
      exitCode: typeof e.code === 'number' ? e.code : (e.killed ? 124 : 1),
    }
  }
}

/** R3 质量门禁节点：validator 按声明序 fail-fast——失败停在 gate（repairQueue 记录"卡在第几条
 *  命令、exitCode、stderr 摘要"，触发守卫回边回 handoff），post 副作用链不执行；全部通过后
 *  post 按声明序执行副作用链，单条失败仅 warn 不阻断主流程。 */
export function createGateNode(
  loop: LoopInstance,
  deps: { commands: GateCommand[]; exec?: GateExec; log?: (msg: string) => void },
): NodeDef {
  const log = deps.log ?? (() => {})
  const exec = deps.exec ?? defaultGateExec

  const run = async (command: GateCommand, index: number, total: number): Promise<GateResult> => {
    const started = Date.now()
    const r = await exec(command.cmd, { cwd: command.cwd, timeoutMs: command.timeoutMs })
    const passed = r.exitCode === 0
    const stderrTail = r.stderr ? `，stderr: ${r.stderr.slice(-256)}` : ''
    return {
      name: command.name,
      kind: command.kind,
      passed,
      exitCode: r.exitCode,
      durationMs: Date.now() - started,
      stderr: r.stderr.slice(-512),
      message: passed ? undefined : command.kind === 'validator'
        ? `卡在 gate：第 ${index + 1}/${total} 条 validator "${command.name}"（${command.cmd}）失败 — exit code ${r.exitCode}${stderrTail}`
        : `post-function "${command.name}"（${command.cmd}）失败 — exit code ${r.exitCode}${stderrTail}`,
    }
  }

  return {
    id: 'gate',
    type: 'function',
    label: `${loop.name}:gate`,
    execute: async () => {
      const results: GateResult[] = []
      const validators = deps.commands.filter(c => c.kind === 'validator')
      const posts = deps.commands.filter(c => c.kind === 'post')

      // validators：声明序 fail-fast——失败停在 gate，post 副作用链不执行
      for (let i = 0; i < validators.length; i++) {
        const result = await run(validators[i], i, validators.length)
        results.push(result)
        if (!result.passed) {
          const repairQueue: RepairEntry[] = [{
            source: 'gate', name: result.name, message: result.message ?? result.name, ts: now(),
          }]
          return {
            update: {
              [CH.gateResults]: results,
              [CH.repairQueue]: repairQueue,
              [CH.repairNeeded]: true,
            },
          }
        }
      }

      // posts：成功路径上按声明顺序执行；单条失败仅 warn，不阻断主流程
      for (let i = 0; i < posts.length; i++) {
        const result = await run(posts[i], i, posts.length)
        if (!result.passed) {
          log(`gate post-function '${result.name}' failed (exit ${result.exitCode}, non-blocking): ${result.stderr}`)
        }
        results.push(result)
      }
      return { update: { [CH.gateResults]: results, [CH.repairNeeded]: false } }
    },
  }
}

// ---------------------------------------------------------------------------
// stop-check
// ---------------------------------------------------------------------------

/** 默认停止判定：stopCondition 是合法 JSON 谓词则求值，否则回落契约状态启发式。
 *  前置守卫（随修 1）：run 内存在 escalated 契约（validation/persistence 重试封顶）时不判
 *  收敛——验证 passed 但交付物未落库/未达标的 run 一旦 stopMet=true，spawner 会把 loop 标
 *  completed，交付物静默丢失。显式谓词与启发式都被该守卫覆盖。 */
export async function defaultEvaluateStop(stopCondition: string, state: StateValues): Promise<boolean> {
  const contracts = (state[CH.contracts] as TaskContract[] | undefined) ?? []
  if (contracts.some(c => c.status === 'escalated')) return false
  try {
    return evaluatePredicate(JSON.parse(stopCondition) as PredicateExpr, state)
  } catch {
    // 启发式兜底：无待办契约，或全部契约均有 passed 验证记录
    const verifications = (state[CH.verifications] as VerificationRecord[] | undefined) ?? []
    if (contracts.length === 0) return true
    return contracts.every(c => verifications.some(v => v.contractId === c.id && v.overall === 'passed'))
  }
}

/** stop-check 节点：真实评估 loop.stopCondition，产出 stopMet channel */
export function createStopConditionNode(
  loop: LoopInstance,
  deps: { evaluateStop?: (stopCondition: string, state: StateValues) => Promise<boolean> },
): NodeDef {
  return {
    id: 'stop-check',
    type: 'function',
    label: `${loop.name}:stop-check`,
    execute: async (state: StateValues, ctx: NodeContext) => {
      const evaluate = deps.evaluateStop ?? defaultEvaluateStop
      const stopMet = await evaluate(loop.stopCondition, state)
      // from 取状态通道里的真实当前阶段：discovery 无契约短路直入本节点时
      // stage='scheduling'，正常路径 persistence 节点已把 stage 写为 'persistence'
      const from = (state[CH.stage] as LoopStage | undefined) ?? 'persistence'
      emitLoopEvent(ctx, {
        type: 'loop.stage-transition', loopId: loop.id,
        from, to: 'scheduling', reason: `stop-check: ${stopMet}`, ts: now(),
      })
      // 一个 run = 一个 tick：stop-check 即终点，重入由 RunSpawner 发起新 run
      return { update: { [CH.stopMet]: stopMet }, end: true }
    },
  }
}

// ---------------------------------------------------------------------------
// human 审批节点（§7B.7 config 三元组）
// ---------------------------------------------------------------------------

export interface HumanApprovalNodeDeps {
  id?: string
  prompt?: string
  approvals: ApprovalsConfig
}

/** human/审批节点：execute 先发 interrupt（自路由回本节点）；被 resume 后按 resume 值与
 *  三元组 policy 判定 approve/reject，产出 approvalResult channel；拒绝按 onReject 路由
 *  （守卫回边 goto / 'fail' 判 run failed）。interrupt id 内嵌轮次（approvalResult 流水长度），
 *  同节点多轮审批的 __resume 通道互不串扰。 */
export function createHumanApprovalNode(deps: HumanApprovalNodeDeps): NodeDef {
  const nodeId = deps.id ?? 'approval'
  const roundOf = (state: StateValues): number => {
    const history = state[CH.approvalResult] as Array<{ nodeId?: string }> | undefined
    return (Array.isArray(history) ? history : []).filter(e => e?.nodeId === nodeId).length
  }
  return {
    id: nodeId,
    type: 'human',
    label: nodeId,
    timeout: 86_400_000,
    execute: async (state: StateValues) => {
      const interruptId = `approval:${nodeId}@${roundOf(state)}`
      const resumeValue = state[resumeChannel(interruptId)]
      if (resumeValue !== undefined) {
        const outcome = evaluateApprovalPolicy(deps.approvals, resumeValue)
        const entry: ApprovalDecisionRecord = {
          nodeId,
          approved: outcome.approved,
          decidedBy: outcome.decidedBy,
          decisions: outcome.decisions,
          policy: deps.approvals.policy,
          approvers: resolveApprovers(deps.approvals.approvers, state),
          ts: now(),
        }
        const update: StateUpdate = { [CH.approvalResult]: [entry] }
        if (!outcome.approved) {
          if (deps.approvals.onReject === 'fail') {
            throw new Error(`Approval rejected at node '${nodeId}' (policy ${deps.approvals.policy}, onReject=fail)`)
          }
          return { update, goto: [deps.approvals.onReject.goto] }
        }
        return { update }
      }
      return {
        interrupt: {
          id: interruptId,
          value: {
            kind: 'approval',
            nodeId,
            prompt: deps.prompt ?? 'Approval required',
            approvers: resolveApprovers(deps.approvals.approvers, state),
            policy: deps.approvals.policy,
            onReject: deps.approvals.onReject,
            // 超时策略随 value 进 checkpoint（P2 台账 h），扫描器直接读
            timeout: deps.approvals.timeout,
          },
        },
        goto: [nodeId],
      }
    },
  }
}
