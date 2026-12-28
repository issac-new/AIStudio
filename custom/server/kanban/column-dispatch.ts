// overlay/kanban 域：列编排执行半环（routa §七#2 COLUMN_TRANSITION→编排派发，矩阵 §3.6 P0 收尾件）。
//
// 语义：列流转（from,to）→ 匹配器（column-automation.ts）→ 每 step 一条派单
// （复用 P3 MentionDispatchService 单 pending 槽+围栏+outcome 词表）。step 的
// specialist/role 组装成派单文本（简报式：列编排语义+step 职责）。
// 派单服务须为共享单例（engine-controller getMentionDispatch，P-A(b)）：pending 槽是
// 实例级状态，各建实例会与 /mention REST 双槽并存、同 (workspace,zcode) 双跑——跨调用
// 幂等只在同一实例内成立，本层不自建实例（旧注释称「pending 槽兜底」但每次 new，
// 跨调用幂等并不成立，此处如实更正）。
// 同 provider 多步合并进单 run 按序执行（单 pending 槽语义）：派单文本把多步按序
// 显式列出并注明「按序执行」；跨 run 的串行依赖 run 完成信号（未接），不宣称逐 run 有序。
// 事件自动触发（kanban 399 column_transition 事件→本执行链）依赖 loop/kanban
// 跨进程通道列后续；本层给手动/REST 触发面（运维可预演/补触发），执行语义与
// 自动面同源（同一 dispatchColumnTransition 入口）。
import { matchColumnTransition, isSafeStep, type ColumnTransitionTrigger, type AutomationStep } from './column-automation'
import { MentionDispatchService, type MentionOutcome } from '../zcode/mention-dispatch'
import { checkDispatchBudget } from '../governance/governance-budget'
import { loadActionContracts, buildDispatchSemanticContext, loadCapabilityLedger, loadMetricsDefs } from '../governance/governance-ledger'
import { appendDispatchOutcome, hasRecentDispatch } from '../governance/dispatch-ledger'
import { checkDecisionRulesForDispatch, evaluateDecisionRules, type RuleEvaluation } from '../governance/decision-rules'
import { precedentLineFor, recordDispatchDecision } from '../decisiongraph/decision-recorder'
import { constraintLinesForDispatch } from '../constraints/constraint-inject'
import { experienceLinesForDispatch } from '../expcandidates/exp-inject'
import { dualTrackInjectionForDispatch } from '../expdual/dual-inject'
import { selectHandoffRuleForDispatch } from '../handoff/handoff-rules'
import { listLedger } from '../eval/flywheel'
import { appendEvidence } from '../evidence/evidence-store'
import { fewshotRerank, rerankInjectLine, type RerankOutcome } from '../eval/fewshot-rerank'
import { fetchTaskTitleByTaskId } from '../governance/governance-analytics'
import { registerEntry } from '../taskledger/taskledger-store'
import { assessDispatchReadiness, enforceOrWarnReadiness, fetchTaskTitleAndBodyByTaskId, type DispatchReadinessFinding } from './dispatch-readiness'
import { assessTaskCapabilityReadiness } from '../capabilitypool/readiness'
import type { CapabilityReadiness } from '../capabilitypool/types'
import { resolveDispatchOutcome, type DispatchOutcomeContext } from '../outcome/kanban-resolution'
import { settleDueProbation } from '../expcandidates/probation'

/** P1（JoyAI 闭环吸收轮）：按 taskId 跨板取任务标题——派发层 fewshot 召回的语境源。
 * 「接指令→先查知识库」的执行层接线：有任务语境才召回历史教训（无语境不造召回）。
 * 只读各板 SQLite 主键查询（毫秒级）；查不到返回 null，调用方回落无语境现状。 */
// 批三 D2：fetchTaskTitleByTaskId 已搬迁 governance/governance-analytics（zcode 域
// 需复用而 column-dispatch↔mention-dispatch 存在 import 环）——re-export 保兼容。
export { fetchTaskTitleByTaskId } from '../governance/governance-analytics'

export interface ColumnDispatchResult {
  triggers: ColumnTransitionTrigger[]
  outcomes: MentionOutcome[]
  /**
   * 授权五要素完备性（甲3，2026-09-30 调研落地）：每 step 检"责任/空间/资源/约束/
   * 结果标准"五要素，缺项只 warn 不拦截——先让缺口可见，再谈强制。
   */
  delegation: DelegationCheck[]
  /** 决策规则闸求值（乙6）：mode + 命中规则（enforce 时 deny 已在派发前抛出）。 */
  rules: RuleEvaluation[]
  /** 先例检索是否注入（乙5）：null=KG 缺席/无先例。 */
  precedents: Array<{ stepId: string; line: string | null }>
  /** 派发幂等去重（长会话治理 B4）：重放/重启环里被跳过的 step——
   *  30 分钟窗口内同 taskId+column+stepId 已派发过即跳（L064 A1 收窄到步骤级）。 */
  deduped: Array<{ taskId: string; column: string; stepId: string; provider: string }>
  /** fewshot LLM 重排读数（挂账清偿批二 C2）：null=off/无语境；source=llm|fallback。 */
  rerank: { source: string; reason?: string } | null
  /** 交接规则选择面（EvoTeam 批 P5 可观测，2026-11-08）：逐 entry 触发列的选择结果——
   *  ruleId=null 即 NONE/歧义/关闭（reason 给因）；台账侧 handoffRule 字段跨调用积累命中率。 */
  handoffRules: Array<{ column: string; familyId: string | null; ruleId: string | null; version: number | null; reason: string }>
  /** AI 五问准入读数（批二，2026-11-19）：信息/规则/目标/可控/可验证——机械启发式
   *  判据（见 dispatch-readiness.ts 注释），默认 warn；
   *  HERMES_DISPATCH_READINESS_ENFORCE=1 时缺项在任何 step 派发前抛错。 */
  readiness: DispatchReadinessFinding[]
  /** 能力准入读数（批二点五）：任务 `skills` 声明与供给/assignee 的对照；
   *  null=任务无能力声明或快照缺席；默认只 warn，不阻断派发。 */
  capabilityReadiness: CapabilityReadiness | null
  /** 结果合同解析门（批一 Task 10，spec §3.3.2）：taskId 反查 outcome——终态合同
   *  （cancelled/settled）在任何 step 派发前抛 OutcomeDispatchError（REST 422
   *  outcome_not_active）；活跃合同生成最小快照（关键源失败 422
   *  outcome_context_unavailable）并幂等补绑定；无合同任务无此字段（原行为）。 */
  outcome?: DispatchOutcomeContext
}

/** 授权五要素（文章第七节："给责任，也给空间；给资源，也给约束；允许不同路径，同时守住结果标准"）。 */
export type DelegationElement = 'responsibility' | 'space' | 'resource' | 'constraint' | 'outcomeStandard'

export interface DelegationCheck {
  stepId: string
  elements: Record<DelegationElement, boolean>
  missing: DelegationElement[]
}

/**
 * 授权五要素完备性检查（甲3）：责任=role/specialist 已声明；空间=autonomy 已声明；
 * 资源=SLO 档经台账单元可查（语义上下文同源）；约束=constraints 非空；结果标准=
 * 契约块恒在（contractFooter 永远拼上）。台账注册表缺席时 resource 如实 false。
 */
export function delegationCompleteness(steps: AutomationStep[]): DelegationCheck[] {
  const ledger = loadCapabilityLedger().doc
  const metrics = loadMetricsDefs().doc as { sloTargets?: Record<string, unknown> } | null
  return steps.map((s) => {
    const unit = ledger?.units.find((u) => u.id === (s.specialist || s.id))
    const elements: Record<DelegationElement, boolean> = {
      responsibility: Boolean(s.role || s.specialist),
      space: typeof s.autonomy === 'string' && s.autonomy.length > 0,
      resource: Boolean(unit && metrics?.sloTargets?.[unit.sloTier]),
      constraint: Array.isArray(s.constraints) && s.constraints.length > 0,
      outcomeStandard: true,
    }
    return { stepId: s.id, elements, missing: (Object.keys(elements) as DelegationElement[]).filter((k) => !elements[k]) }
  })
}

/** 配置/校验错误（≠引擎不可达）：REST 侧按 400 配置错误回报，不谎报 engine_unreachable。 */
export class ColumnDispatchConfigError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ColumnDispatchConfigError'
  }
}

/**
 * 派单文本（P-D(a)①）：多步按序显式列出并注明「按序执行」——同 provider 多步会合并进
 * 单 run（单 pending 槽），run 里看到的是完整步骤序而非孤零零一步。
 * autoAdvanceOnSuccess 只表达进列意图，话术不承诺自动进列（P-D(e)：完成后由人工/
 * 编排推进列，与 squad-protocol「done 是人类的动作」同一交付边界）。
 */
/**
 * 交付契约块（4A 治理层第三期·派发负载契约化）：从 action-contracts.yaml 取
 * column.dispatch 契约，拼进派单文本尾部——本机派发不再是裸文本任务传递，完成
 * 回执的判定词表与失败词表随负载下发。契约注册表缺席时回落内置短句（fail-soft，
 * 不阻断派发）。文本拼接值全部来自受守门的注册表（id/version 冻结词表），非用户输入。
 */
function contractFooter(): string {
  const res = loadActionContracts()
  const c = res.doc?.contracts.find((x) => x.id === 'column.dispatch')
  if (!c) return '交付契约：完成回执须含结构化判定（verdict），词面相似不构成判定依据。'
  return [
    `交付契约（action-contracts:${c.id} v${c.version}）：`,
    `完成回执须含结构化 verdict（六态：pass/fail/conditional/inconclusive/waived/not_applicable，语义见 runtime/governance/metrics.yaml；词面相似不构成判定依据）。`,
    `失败按冻结错误词表报告：${c.errors.join(' / ')}。`,
  ].join('')
}

/** taskId（第 8 参，批一 b 变更 1）：当前派单任务 id——透传进注入回执（join 任务
 * 终态做效果归因）；缺席时各注入路照旧不留 taskId 痕（向后兼容）。 */
export function stepBrief(trigger: ColumnTransitionTrigger, steps: AutomationStep[], index: number, precedentLine: string | null = null, taskTitle?: string | null, rerankLine?: string | null, handoffLine?: string | null, taskId?: string | null): string {
  const lines = steps.map((s, i) => `  ${i + 1}. ${s.id}（${s.role}${s.specialist ? ` / ${s.specialist}` : ''}）`)
  // 第五期 ①：语义上下文块（agent 消费本体）——单元/能力/SLO 目标/判定词表随负载下发，
  // buildDispatchSemanticContext 内部 fail-soft（注册表缺该单元返回 null 不占行）。
  const semantic = steps[index].specialist
    ? buildDispatchSemanticContext(steps[index].specialist || '')
    : null
  const step = steps[index]
  // 约束卡注入（2026-10-14 阿里调研轮 D）：按列/specialist 命中架构约束卡随简报下发，
  // constraintLinesForDispatch fail-soft（存储缺席/损坏→空行不阻断派发）。
  const constraintCardLines = constraintLinesForDispatch({
    column: trigger.column,
    specialist: step.specialist || undefined,
    stepId: step.id,
  })
  // 历史经验注入（阿里调研轮 B2，方案正本纪律 49）：EXPERIENCE_INJECT=1 才启用，
  // 已审核候选封顶 3 条，凭据形态改写为「历史经验出处」，留痕 injectedRuns。
  // query=P1（JoyAI 闭环吸收轮）：任务标题随派单取到才传——fewshot 按任务语境
  // 召回历史教训（FLYWHEEL_FEWSHOT_INJECT=1 选通）；无语境不传（不造无效召回）。
  // 语境=纯任务标题（不带列前缀：召回是字符级 ROUGE-L，前缀噪声稀释相似度）。
  const experienceLines = experienceLinesForDispatch(
    {
      column: trigger.column,
      specialist: step.specialist || undefined,
      stepId: step.id,
    },
    taskTitle ?? undefined,
    taskId ?? undefined,
  )
  // 双轨经验注入（TTSE 吸收，2026-11-12）：EXP_DUAL_INJECT=1 才启用；FACT/TIP 分块、
  // 通道内独立编号、各封顶 3 条。与历史经验通道独立选通（互不依赖）。批一 b 变更 4：
  // taskId 透传留痕（kind='dual' 回执——效果归因同账）。
  const dualExperienceLines = dualTrackInjectionForDispatch({
    column: trigger.column,
    ...(step.specialist ? { specialist: step.specialist } : {}),
    ...(taskTitle ? { query: taskTitle } : {}),
    ...(taskId ? { taskId } : {}),
  }).lines
  return [
    `[kanban:${trigger.column}] 列编排（时机 ${trigger.matchedTiming}）共 ${steps.length} 步，按序执行：`,
    ...lines,
    `本次派发第 ${index + 1} 步：${step.id}${trigger.autoAdvanceOnSuccess ? '（全部步骤完成后由人工/编排推进列）' : ''}。`,
    `请按职责处理列 ${trigger.column} 的当前任务。`,
    ...(step.autonomy ? [`授权空间：${step.autonomy}（在此范围内可自主决策，无需回问）`] : []),
    ...(step.constraints?.length ? [`约束（硬边界，越界须升级申请）：${step.constraints.map((c, i) => `${i + 1}. ${c}`).join('；')}`] : []),
    ...constraintCardLines,
    ...experienceLines,
    ...dualExperienceLines,
    ...(rerankLine ? [rerankLine] : []),
    ...(precedentLine ? [precedentLine] : []),
    ...(semantic ? [semantic] : []),
    ...(handoffLine ? [handoffLine] : []),
    contractFooter(),
  ].join('\n')
}

/** B4 在途去重键编码（L064 A1）：结构化 JSON 元组替代 "::" 拼接，防 taskId/column 含 "::" 时碰撞。 */
export function columnInflightKey(taskId: string, column: string, stepId: string): string {
  return JSON.stringify([taskId, column, stepId])
}

/**
 * 执行列流转编排：每 step 一条派单到 provider agent（zcode 引擎）；派单返回的
 * outcome 全量收集（P-D(c)：不再 `const [outcome]` 丢弃多余 mention 的结果）。
 * step 字段校验（P-D(d)）：拼文本前先过词表/字符集校验——provider/role 直接拼进
 * 文本即 mention/指令注入面；违规抛 ColumnDispatchConfigError（fail fast，不半途
 * 执行一半步骤）。
 */
export async function dispatchColumnTransition(
  service: MentionDispatchService,
  params: { from: string | null; to: string; workspacePath: string; taskId?: string },
): Promise<ColumnDispatchResult> {
  const triggers = matchColumnTransition(params.from, params.to)
  for (const trigger of triggers) {
    for (const step of trigger.steps) {
      if (!isSafeStep(step)) {
        throw new ColumnDispatchConfigError(
          `列 ${trigger.column} step ${step.id || '?'} 配置非法（provider 限 zcode 词表；id/role/specialist 限 [A-Za-z0-9._-] 且 ≤64 字符）`,
        )
      }
      // SLO 错误预算闸（4A 治理层 ③）：GOVERNANCE_SLO_BUDGET=enforce 时 core 档
      // 预算耗尽抛 BudgetExhaustedError 拒绝派发；warn（默认）日志放行并记档。
      await checkDispatchBudget(step.specialist || step.id)
      // 决策规则闸（乙6，2026-09-30 调研落地）：enforce 模式 deny 命中抛 DecisionRuleError。
      // column 必须随预检传入：漏传时 column 谓词的 deny 规则不命中预检（只落事后
      // ruleEvals 不抛），enforce 对这类规则名存实亡。
      checkDecisionRulesForDispatch({ specialist: step.specialist || undefined, column: trigger.column })
    }
  }
  // 试用期惰性结算（批一 b 变更 3）：下一次派单触发到期条目结算（幂等有界，z 检验
  // 三分支见 probation.ts；spec 决策 1——不新增 watcher）。fail-soft：结算异常只
  // warn 不阻断派发（试用期是派生观测面，不是派发的前置条件）。
  try {
    await settleDueProbation()
  } catch (e) {
    console.warn(`[column-dispatch] 试用期惰性结算失败（不阻断派发）：${e instanceof Error ? e.message : String(e)}`)
  }
  const outcomes: MentionOutcome[] = []
  const delegation: DelegationCheck[] = []
  const ruleEvals: RuleEvaluation[] = []
  const precedents: Array<{ stepId: string; line: string | null }> = []
  const deduped: ColumnDispatchResult['deduped'] = []
  // P1：taskId → 任务快照（一次查询全 step 复用）——标题作 fewshot 召回语境源，
  // body 供五问准入的「结果可验证」判据；查不到/无 taskId 保持 null，回落现状。
  const taskSnapshot = params.taskId ? await fetchTaskTitleAndBodyByTaskId(params.taskId).catch(() => null) : null
  const taskTitle = taskSnapshot?.title ?? null
  // 能力准入（批二点五→Task 8）：declared 能力需求优先（required_capabilities），
  // 旧库回退 skills；默认 warn，不自动改派、不阻断。
  const capabilityReadiness = taskSnapshot?.required_capabilities?.length
    ? assessTaskCapabilityReadiness({ requiredTags: taskSnapshot.required_capabilities, assignee: taskSnapshot.assignee })
    : null
  if (capabilityReadiness && capabilityReadiness.decision !== 'pass') {
    console.warn(`[column-dispatch] 能力准入 ${capabilityReadiness.decision}（warn，不阻断）：${capabilityReadiness.reasons.join('；')}`)
  }
  // 结果合同解析门（批一 Task 10，spec §3.3.2）：任一 step 派发前按 taskId 反查
  // outcome——终态合同拒派（OutcomeDispatchError→REST 422 outcome_not_active）、
  // 活跃合同生成最小快照（关键源失败 422 outcome_context_unavailable）并幂等补
  // 绑定；无合同 null 原行为（readiness 接线同款：门求值在前、语义在
  // kanban-resolution 单一事实源）。守卫经 findByRootTask 兜底，「合同激活后未
  // 绑定」窗口不失明。
  // I1 门统一（审查修复轮二）：OUTCOME_WORKBENCH 统管全部执法面——flag≠1 时
  // 跳过 outcome 解析、完全原行为，关 flag=等价回滚（设计 §批准前六问第 3 条
  // 「功能开关灰度＋按批 revert」）；与 REST 面 404 同名同读（每派发动态读 env）。
  const outcome = params.taskId && process.env.OUTCOME_WORKBENCH === '1'
    ? await resolveDispatchOutcome(params.taskId, { experienceScope: { column: params.to } })
    : null
  const rerank = taskTitle ? await fewshotRerank(taskTitle, listLedger().distills).catch(() => null) : null
  const rerankLine = rerank ? rerankInjectLine(rerank) : null
  // AI 五问准入（批二）：在任一 step 派发前求值；默认 warn，enforce 抛错。
  // 规则面聚合=目标列交接规则命中∨列证据契约∨step 授权要素（与注入面同源查询一次）。
  const readiness = assessDispatchReadiness({
    workspacePath: params.workspacePath,
    taskId: params.taskId,
    task: taskSnapshot,
    handoffRuleLine: selectHandoffRuleForDispatch(params.from, params.to).line,
    columnRequiredArtifacts: [...new Set(triggers.flatMap(t => t.requiredArtifacts ?? []))],
    stepsRuleCoverage: triggers.some(t => t.steps.some(s => (s.autonomy?.length ?? 0) > 0 || (s.constraints?.length ?? 0) > 0)),
  })
  enforceOrWarnReadiness(readiness)
  // B4 在途键：并发重入的同键派发合并（进程内；跨进程靠台账窗口）
  const inflight = new Set<string>()
  // 交接规则选择面（P5 可观测）：逐 entry 触发列记录选择结果（命中/NONE/歧义原因），
  // 随 REST 结果透出；台账侧由 handoffRule 字段跨调用积累命中率。
  const handoffRules: ColumnDispatchResult['handoffRules'] = []
  for (const trigger of triggers) {
    // 团队作用域交接规则（EvoTeam 吸收，2026-11-08）：按 (来源列, 目标列) 取一条
    // 建议规则；无命中/表坏/开关关 → null 不占行。只对目标列的 entry 触发注入，
    // 来源列的 exit 触发不重复（否则同一次流转会在两处贴契约）。
    const handoffSelection = trigger.column === params.to
      ? selectHandoffRuleForDispatch(params.from, trigger.column)
      : null
    const handoffLine = handoffSelection?.line ?? null
    const handoffRuleId = handoffSelection?.ruleId ? `${handoffSelection.familyId}/${handoffSelection.ruleId}` : undefined
    if (trigger.column === params.to) {
      handoffRules.push({
        column: trigger.column,
        familyId: handoffSelection?.familyId ?? null,
        ruleId: handoffSelection?.ruleId ?? null,
        version: handoffSelection?.version ?? null,
        reason: handoffSelection?.reason ?? '非目标列触发（exit 不注入）',
      })
    }
    delegation.push(...delegationCompleteness(trigger.steps))
    // 统一任务生命周期账本接线（wx 挂账 #7，2026-10-27 清偿批）：列流转即任务生命
    // 周期跃迁（source=kanban，sourceKey=taskId）。映射不上的自定义列名不登记只
    // warn——口径缺口如实可见；fail-soft 不阻断派发（lane_handoff 同款纪律）。
    if (params.taskId) registerKanbanLedger(params.taskId, trigger.column, taskTitle ?? undefined)
    for (const [index, step] of trigger.steps.entries()) {
      // 规则闸求值随结果返回（enforce 已在预检抛出；这里收集 warn 档命中供 REST 透出）。
      ruleEvals.push(evaluateDecisionRules({ specialist: step.specialist || undefined, column: trigger.column }))
      // 先例检索（乙5）：预算 5s + TTL 缓存，fail-soft 无先例不占行。
      const scenarioKey = `${trigger.column}:${step.specialist ?? step.provider}`
      const precedent = await precedentLineFor(
        scenarioKey,
        `[kanban:${trigger.column}] ${step.specialist ?? step.provider} ${step.role ?? ''}`,
      ).catch(() => null)
      const precedentLine = precedent?.line ?? null
      precedents.push({ stepId: step.id, line: precedentLine })
      // step→agent 派单：provider 已过词表校验才拼进目标 token；简报文本同理。
      // B4 幂等闸：同 taskId+column+stepId 在 30 分钟窗口内（或在途）已派发 → 跳过；
      // 同 provider 的不同步骤（如 review 的 qa 与 approve）互不吞（L064 A1）。
      const stepId = step.id
      const idemKey = params.taskId ? columnInflightKey(params.taskId, trigger.column, stepId) : ''
      if (idemKey && (inflight.has(idemKey) || hasRecentDispatch(
        { taskId: params.taskId as string, kind: 'column', column: trigger.column, target: step.provider, stepId }))) {
        deduped.push({ taskId: params.taskId as string, column: trigger.column, stepId: step.id, provider: step.provider })
        continue
      }
      inflight.add(idemKey)
      let stepOutcomes: MentionOutcome[]
      const text = `@${step.provider} ${stepBrief(trigger, trigger.steps, index, precedentLine, taskTitle, rerankLine, handoffLine, params.taskId ?? null)}`
      try {
        stepOutcomes = await service.dispatch({ origin: 'internal_task', workspacePath: params.workspacePath, text, ...(params.taskId ? { taskId: params.taskId } : {}) })
      } finally {
        inflight.delete(idemKey)
      }
      outcomes.push(...stepOutcomes)
      for (const o of stepOutcomes) {
        appendDispatchOutcome({
          kind: 'column', target: step.provider, specialist: step.specialist || undefined,
          role: step.role || undefined, column: trigger.column, stepId, reason: o.reason,
          ...(handoffRuleId ? { handoffRule: handoffRuleId } : {}),
          commandId: o.commandId, sessionId: o.sessionId, workspaceId: o.workspaceId,
          taskId: params.taskId,
          detail: o.detail?.slice(0, 200),
        })
        // 泳道证据落账（挂账清偿批 B3）：lane_handoff+lane_session 双写——列流转即
        // 泳道交接（from→to 列）、派发即泳道会话（sessionId 承接）。编码约定（spec D3）：
        // artifactType=目标泳道、note=from→to、ref=commandId>sessionId 回落；
        // evidenceId 确定性幂等（重放去重跳过的 step 天然不双写）。fail-soft 只 warn。
        if (params.taskId) {
          const laneRef = o.commandId ?? o.sessionId ?? `${step.provider}:${o.reason}`
          const laneNote = params.from ? `${params.from} → ${trigger.column}` : `→ ${trigger.column}`
          const laneId = `lane-${params.taskId}-${trigger.column}-${laneRef}`.replace(/[^A-Za-z0-9._:-]/g, '_').slice(0, 120)
          const handoff = appendEvidence({
            evidenceId: laneId, taskId: params.taskId, kind: 'lane_handoff', at: Date.now(),
            artifactType: trigger.column, ref: laneRef.slice(0, 200), note: laneNote, actor: step.provider,
          })
          if (handoff.code) console.warn(`[column-dispatch] lane_handoff 落账 code=${handoff.code}（不阻断派发）`)
          if (o.sessionId) {
            const sess = appendEvidence({
              evidenceId: `${laneId}-s`, taskId: params.taskId, kind: 'lane_session', at: Date.now(),
              artifactType: trigger.column, ref: o.sessionId.slice(0, 200), note: `会话 ${o.sessionId}`, actor: step.provider,
            })
            if (sess.code) console.warn(`[column-dispatch] lane_session 落账 code=${sess.code}（不阻断派发）`)
          }
        }
        // 决策落账（乙4）：派发路由决策进 KG，fire-and-forget 不等不抛。
        recordDispatchDecision({
          column: trigger.column, specialist: step.specialist || undefined, role: step.role || undefined,
          provider: step.provider, reason: o.reason, commandId: o.commandId, text,
        })
      }
    }
  }
  return { triggers, outcomes, delegation, rules: ruleEvals, precedents, deduped, rerank: rerank ? { source: rerank.source, ...(rerank.reason ? { reason: rerank.reason } : {}) } : null, handoffRules, readiness, capabilityReadiness, ...(outcome ? { outcome } : {}) }
}


/**
 * 统一任务生命周期账本接线（wx 挂账 #7）：看板列流转登记进 taskledger
 * （source=kanban）。映射不上的列名 registerEntry 判失败（ok 为假值，口径缺口不猜）；
 * fail-soft：账本异常只 warn，不阻断派发。
 */
function registerKanbanLedger(taskId: string, column: string, title: string | undefined): void {
  try {
    const r = registerEntry({ source: 'kanban', sourceKey: taskId, externalStatus: column, title })
    if (!r.ok) console.warn(`[column-dispatch] taskledger 登记 code=${r.problem}（不阻断派发）`)
  } catch (e) {
    console.warn('[column-dispatch] taskledger 登记异常（不阻断派发）', e)
  }
}
