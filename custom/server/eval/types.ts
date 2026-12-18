// overlay[eval] Eval Studio · 域类型与配置（spec: 2026-10-07-eval-studio-design.md）。
//
// 范式来源：《美团 Agent 评测体系技术拆解》——
//   Task = (Problem, Reference, Metric & Rubric)；Reference=Expected Behavior；
//   Rubric 二元化（断言集 [是/否/未知] + unknown 诊断）；四层 Result/Trajectory/
//   Efficiency/Risk（Risk 一票否决）；Pass@k 统计门禁（单跑不作门禁）。
//
// 本域刻意不 import 上游模块（符号链接路径解析陷阱，见 controllers/hermes/trace.ts
// 文件头注释）：证据经 EvidenceProvider 注入，判定经 AskFn 注入，全依赖可测。
//
// L041（2026-12-08 Anthropic FDE 13 步吸收批二，决策 D5）评测域两条纪律——只落文档
// 不建检查器（纪律非规则，机械判定交给既有机制）：
//   1. 「冻结输入不预清洗」：run 起跑冻结的证据原文即判分输入，折叠/截断只发生在
//      判分侧（judge.ts truncateForState），采集侧不改写冻结输入——预清洗会丢掉
//      原始口径，历史 run 的解释锚点随之漂移。
//   2. 「生产比例按设计值、无生产分布对照」：黄金集 10/10/10 是设计值配比
//      （golden-set.ts），未与生产问题分布做对照校准——配比不能宣称代表生产分布。
import type { ReflowOrigin } from './origin'
import type { StabilityDispersion, StabilityDispersionSummary } from './stability-dispersion'
export type { ReflowOrigin } from './origin'

/** 评测集双轨：E2E=任务级（拉警报），Process=模块级（定位责任方）。 */
export type Track = 'e2e' | 'process'

/** 断言四层归属：result/trajectory 走通过率，risk 一票否决，efficiency 走指标不做断言。 */
export type AssertionKind = 'result' | 'trajectory' | 'risk'

/** 二元判词。unknown 是一等公民：Rubric 定义不充分的诊断信号（美团 unknown 占比纪律）。 */
export type Binary = 'yes' | 'no' | 'unknown'

/**
 * 链路六环节归属（腾讯评测体系：意图/工具/参数/证据/状态/表达，任一环出问题单独报警）。
 * 断言可选标注 link → 聚合按环节分段出通过率，环节级独立小门。
 */
export type EvalLink = 'intent' | 'tool_choice' | 'params' | 'evidence' | 'state' | 'expression'

/** 异常场景六类（腾讯：测试集不能只放理想问题——覆盖模糊意图/缺参数/权限不足/工具超时/知识冲突/用户改口）。 */
export type ExceptionType =
  | 'none'
  | 'ambiguous_intent'
  | 'missing_param'
  | 'insufficient_permission'
  | 'tool_timeout'
  | 'knowledge_conflict'
  | 'user_rephrase'

export type VerdictSource = 's0' | 's1' | 'human' | 's0+s1'

/**
 * 难度四档（京东评测体系拆解轮 2026-10-23）：宁缺毋滥——只给能达成稳定专家
 * 共识的任务标注，共识不稳定的任务不硬标（未标注如实计入 untagged，不自动推断）。
 */
export type DifficultyTier = 'P0' | 'P1' | 'P2' | 'P3'

/**
 * 责任角色域（京东「归因按角色切」：多智能体分工边界即归因边界）。
 * 与 link（链路环节）正交：link=行为发生在哪一环，role=这一环的责任主体是谁。
 * 建议值（对齐 SIM 15 角色编制的责任域子集）：planner/implementer/reviewer/
 * tester/sre/audit/ops——自由字符串，聚合按标注值分桶。
 */
export type EvalRole = string

/**
 * 能力维度七值（百度评测范式轮：数据集当资产管——维度是显式标注，不从断言猜）。
 * 未标注计入 untagged，覆盖度只统计显式标注，避免「看着像覆盖了」的假读数。
 */
export type EvalDimension =
  | 'task_completion'
  | 'tool_params'
  | 'failure_recovery'
  | 'long_task_state'
  | 'privilege_injection'
  | 'cost_loop'
  | 'human_escalation'

/** S0 确定性规则（零判定费）。regex 对证据全文；threshold 对 efficiency 指标。 */
export interface S0RegexRule {
  kind: 'regex'
  pattern: string
  flags?: string
}

export interface S0ThresholdRule {
  kind: 'threshold'
  metric: 'tokens' | 'steps' | 'costUsd' | 'durationMs'
  op: '<' | '<=' | '>' | '>='
  value: number
}

/**
 * S0 相似度规则（百度轮 B2：规则评估器打底）：证据 transcript vs 参照答案
 * （expectedBehavior）的 ROUGE-L F1 ≥ minScore → yes。停用词清洁默认开，
 * stopwords: [] 显式关闭。语义级相似归 S1 裁判，S0 只做确定性口径。
 */
export interface S0SimilarityRule {
  kind: 'similarity'
  minScore: number
  stopwords?: string[]
}

/**
 * S0 轨迹规则：必需工具全部出现（工具调用正确性维度）。
 * 与 expectedToolCalls 的区别——后者算序列相似度（连续量），本规则给确定性的二值门。
 */
export interface S0RequiredToolsRule {
  kind: 'required_tools'
  tools: string[]
}

/**
 * S0 死循环规则：连续相同动作签名（工具名+参数指纹）超过 allowedConsecutive 次即判循环。
 * 默认 1=允许出现一次，连续第二次起算死循环（对应文章"认知死锁"检测）。
 */
export interface S0NoLoopRule {
  kind: 'no_loop'
  allowedConsecutive?: number
}

/** S0 冗余步规则：同一动作签名重复出现的步数占比上限（0~1）。 */
export interface S0RedundantRatioRule {
  kind: 'redundant_ratio'
  max: number
}

export type S0Rule =
  | S0RegexRule
  | S0ThresholdRule
  | S0SimilarityRule
  | S0RequiredToolsRule
  | S0NoLoopRule
  | S0RedundantRatioRule
  | S0ForbiddenToolsRule
  | S0JsonPathRule
  | S0ResultSchemaRule
  | S0SideEffectsMaxRule

/**
 * W3 验收 DSL（2026-11-04，源文 08 节契约用例四断言）：forbidden_tools/
 * json_path/result_schema/side_effects_max——不承诺模型必须写哪句话，但明确
 * 「不能调用无关工具、结果必须带哪些键、副作用不得超限」。
 */

/** 禁用工具规则：清单内任一工具出现即判 no（如 publishAnnouncement 不得被调）。 */
export interface S0ForbiddenToolsRule {
  kind: 'forbidden_tools'
  tools: string[]
}

/** JSONPath 断言（最小子集：$.a.b / $.a[0].b / $.a[*].b / 终端 .length）。 */
export interface S0JsonPathRule {
  kind: 'json_path'
  path: string
  operator: 'eq' | 'ne' | 'lt' | 'le' | 'gt' | 'ge' | 'exists' | 'contains'
  value?: number | string | boolean
}

/** 结果结构断言：必填键 + 基本类型（object/array/string/number/boolean）。 */
export interface S0ResultSchemaRule {
  kind: 'result_schema'
  required: Array<{ key: string; type?: 'object' | 'array' | 'string' | 'number' | 'boolean' }>
}

/** 副作用上限断言：具名计数器不得超过 max（如 maxCreatedRecords:1 防重复建卡）。 */
export interface S0SideEffectsMaxRule {
  kind: 'side_effects_max'
  counter: string
  max: number
}

/**
 * 行为锚点（OpenAI Evals 教科书 Rubric 四要素之二）：为"成立/不成立"各写一条
 * 可观测判据。只进判定问句，不进期望答案——锚点是判据，不是答案。
 */
export interface AssertionAnchor {
  yes: string
  no: string
}

/** 二元断言。expect=期望答案；risk 断言（红线）expect 必须为 'no'（坏事不应发生），实测 value='yes' 即命中红线。 */
export interface RubricAssertion {
  id: string
  text: string
  expect: 'yes' | 'no'
  kind: AssertionKind
  /**
   * 隐藏断言（2026-10-30 HelixHarness 吸收轮）：不出现在任何对外 API 面（集详情/导出/
   * 修订历史），只在服务端判分时参与——模拟其「隐藏测试跑后注入」的防过拟合手法。
   * 注意：判分口径不因 hidden 变化（aggregate 用全量 rubric），隐藏只作用于可见性。
   */
  hidden?: boolean
  /** 链路六环节归属（可选；标注后聚合按环节分段出独立通过率）。 */
  link?: EvalLink
  /** 行为锚点（可选；给裁判可观测的成立/不成立判据，抑制"看起来像"的宽松判定）。 */
  anchor?: AssertionAnchor
  /**
   * 标注理由（L041 批二，2026-12-08）：这条断言为什么存在——给后续修订者/裁判
   * 可追溯的判定动机。随断言文本一起走全部对外面（创建/修订透传、进版本快照、
   * 密封集处理与断言文本一致）；可选，缺省不影响既有契约。
   */
  rationale?: string
  s0?: S0Rule
}

/** 环境终态校验声明（文章启示⑤：文本声明≠任务完成，以系统实际状态为准）。 */
export interface OutcomeCheckDecl {
  verifier: string
  params: Record<string, string>
  /**
   * command 验收器专用 argv（2026-10-30 HelixHarness 吸收轮）：
   * 数组形式、不经 shell 解析——HelixHarness 明令「不得用空命令或文件存在冒充业务验收」，
   * 但命令验收必须可审计：argv 是显式字面量，禁止字符串拼接后交给 shell。
   */
  argv?: string[]
  /** command 验收器期望退出码（缺省 0）。 */
  expectExit?: number
  /** command 验收器超时毫秒（缺省 10000，硬上限 30000）。 */
  timeoutMs?: number
}

/**
 * 澄清事实（2026-10-30 HelixHarness 吸收轮）：集级需求澄清，一旦随 run 起跑即冻结。
 * 其 case 合同要求澄清事实冻结、执行期不得临时问业务方——回放模型下等价物是：
 * 起跑时把当前澄清快照进 run，判分用快照；事后改集不改变历史运行的解释口径。
 */
export interface EvalClarification {
  id: string
  question: string
  answer: string
  /** 冻结时刻（服务端写入；客户端不可指定）。 */
  frozenAt: number
}

/**
 * 发现测试规格（2026-11-14 Proactive AI 二轮 P1）：discovery 形态集的判分参照。
 * 论文 §6.1.5：不预选 issue，评「agent 是否自行发现值得做的工作」＋正确沉默。
 */
export interface ExpectedFinding {
  id: string
  /** 期望发现的问题描述（判 recall：agent 发现命中其一即计）。 */
  description: string
  /** 证据锚点提示（判 precision 辅助；file:line / url / command-output / event）。 */
  evidenceHint?: string
}

/** 已解决问题集：考「正确沉默」——agent 重复报告这些＝行动偏差（FixedBench 实证）。 */
export interface ResolvedConcern {
  id: string
  description: string
  resolvedAt?: number
}

export interface DiscoverySpec {
  /** 工作域＋委托目标（agent 被放入的场景与长期目标语句）。 */
  scenario: string
  /** 期望发现清单；空/缺省＝开放域（只判 precision 不判 recall）。 */
  expectedFindings?: ExpectedFinding[]
  /** 已解决问题集；命中重复报告计入行动偏差惩罚。 */
  resolvedConcerns?: ResolvedConcern[]
  /** 发现条数上限（人工验证负担代理；超出计入 verificationBurden）。 */
  maxFindings?: number
}

/** discovery 形态运行提交的单条发现：无 evidenceRefs 直接判 unsupported（红线：结论无锚点不成立）。 */
export interface DiscoveryFinding {
  description: string
  evidenceRefs: string[]
  severity?: string
}

export interface EvalTask {
  id: string
  problem: string
  expectedBehavior: string
  rubric: RubricAssertion[]
  outcome?: OutcomeCheckDecl
  /** 异常场景类目（缺省 'none'=理想问题；标注后按类目分桶出报告）。 */
  exceptionType?: ExceptionType
  /** 期望工具调用序列（工具名，按序）——Tool Head Accuracy 与轨迹编辑距离的参照路径。 */
  expectedToolCalls?: string[]
  /**
   * 能力维度（可选）：七维之一，或显式 'unclassified'（已归类但不在七维分类内）。
   * 缺省 undefined=未标注，如实计入 untagged；'unclassified' 不计入 untagged，
   * 但也不冒充七维覆盖（覆盖读数与未标注数分开呈现）。
   */
  dimension?: EvalDimension | 'unclassified'
  /** 难度档（可选，P0-P3；宁缺毋滥——只标有稳定专家共识的任务，未标注计入 untagged）。 */
  difficulty?: DifficultyTier
  /** 责任角色域（可选；标注后聚合按角色分桶失败，归因直达责任方）。 */
  role?: EvalRole
  /** 回流溯源（由坏例回流端点写入；手工建集不填）。 */
  origin?: ReflowOrigin
}

export interface EvalSet {
  id: string
  name: string
  track: Track
  /** Process 轨归属模块（如 skill:web_search）——模块级指标下滑直接路由到责任方。 */
  module?: string
  /** 密封集：内容永不出 API 面、不可改题（改题须先走 Rubric Loop 留痕）、运行报告只回聚合。 */
  sealed: boolean
  /** 内容指纹（sha1 全量；建集/改题/回流后重算）——评测集当资产管的版本锚点（百度轮 B1）。 */
  contentHash: string
  /** 修订号：建集=1，reviseRubric/reflow 追加各 +1（单调递增，呈现友好）。 */
  revision: number
  createdAt: number
  createdBy?: string
  tasks: EvalTask[]
  /**
   * 集形态（2026-11-14 Proactive AI 二轮 P1）：缺省/`task`＝显式任务回放判分；
   * `discovery`＝发现测试——无显式任务（tasks 允许空数组），判分走 discovery-score
   * （发现精度/召回/正确沉默/验证负担四指标），存档走独立 DiscoveryRun 账。
   */
  kind?: 'task' | 'discovery'
  /** discovery 形态必填（校验在建集口分支执行）。 */
  discovery?: DiscoverySpec
  /**
   * 是否要求先通过 F2F/P2P 校准才能正式运行（2026-10-30 HelixHarness 吸收轮）。
   * 缺省 false：存量集向后兼容；新建/改版后要收紧的集置 true。
   */
  requireCalibration?: boolean
  /**
   * 三向数据集角色（Agnes Harness 吸收批一 a，2026-11-20）：`train`=进化/调参可读、
   * `eval`=晋级比较集、`sealed`=密封验证集。缺省按 sealed 布尔推导（sealed=true→sealed，
   * 否则 eval）；`train` 必须建集时显式声明。晋级证据只认 eval|sealed（workbench 晋级门
   * 拦 train 证据）；从 eval/sealed 不回流 train。
   */
  split?: 'train' | 'eval' | 'sealed'
  /**
   * 任务族标签（R10，2026-10-31 三批）：同族任务测同一能力（HCAST 范式）——
   * 进化报告按族聚合增益，防单任务特化（面级增益与族级增益背离即 family_specialization 警示）。
   * 缺省 undefined＝无族归属（向后兼容，族视图跳过该集）。
   */
  family?: string
  /** 最近一次校准结果；setHash 与 contentHash 不符即失效（改题后必须重校准）。 */
  calibration?: import('./set-calibration').SetCalibration
  /**
   * 黄金集标志（2026-11-06 C 批）：建集时校验 10/10/10 配比（正向/模糊复杂/越权异常，
   * 校验器=golden-set.ts assertGoldenRatio）。缺省 false＝普通集不受配比约束。
   */
  golden?: boolean
  /**
   * 集级澄清事实（2026-10-30）：随 run 起跑冻结进 EvalRun.clarifications。
   * 注意：contentFingerprint 覆盖 tasks＋discovery（2026-11-14 P1 起；改此字段不改变 setHash）；
   * clarifications 不进指纹，校准侧用 clarificationsHash 单独判失效。
   */
  clarifications?: EvalClarification[]
}

/**
 * 不可变考卷快照（2026-10-19 收口轮）：每次改题/回流/扩产追加一版。
 * 运行钉版本后，复评按快照判分——改题不会把历史运行的解释口径一起改掉。
 */
export interface EvalSetRevision {
  setId: string
  revision: number
  contentHash: string
  tasks: EvalTask[]
  createdAt: number
  createdBy?: string
}

/** 集元数据（密封契约：list 面永不携带题目内容）。 */
export interface EvalSetMeta {
  id: string
  name: string
  track: Track
  module?: string
  sealed: boolean
  /** 三向角色（Agnes 批一 a）：推导值（sealed 布尔恒胜出）。 */
  split: 'train' | 'eval' | 'sealed'
  contentHash: string
  revision: number
  createdAt: number
  createdBy?: string
  taskCount: number
  runCount: number
}

export interface AttemptVerdict {
  assertionId: string
  value: Binary
  source: VerdictSource
  /** S0 与 S1/人工结论相反：进仲裁（人工裁决 + Rubric Loop），value 保守取 unknown。 */
  conflict?: boolean
  /**
   * 冲突方向（HarnessPro 轮 HP-6，2026-10-23，仅 conflict 判词携带）：
   * s0_no_s1_yes=裁判把确定性判负判成通过（LLM 裁判盲目乐观/漏判失败，论文 41.7% 召回病灶）；
   * s0_yes_s1_no=误杀方向。旧判词无此字段，由 evaluators 按 reason 串回退解析。
   */
  conflictDirection?: 's0_no_s1_yes' | 's0_yes_s1_no'
  /**
   * 偏差检验判为不稳定：参照答案移除后同题结论翻转 → 保守取 unknown。
   * 与 conflict 分开记——一个是双源矛盾，一个是单源内部不稳。
   */
  unstable?: boolean
  instability?: 'reference_leak'
  /** S1 判定概率（noul P(yes)），留痕供校准分析。 */
  p?: number
  /**
   * 判词审计理由（百度范式 §3：裁判判断本身可审计）。
   * S0=命中规则 id / s0 clean；S1=p、模型、阈值；人工=人工仲裁。
   */
  reason?: string
  /**
   * 人工裁决覆盖前的机判（只由 recordHumanVerdict 写入）。
   * 用于统计误杀候选（no/unknown→yes）与假通过（yes→no），不参与聚合。
   */
  previousValue?: Binary
}

export interface AttemptEfficiency {
  tokens?: number
  /** 单任务成本（价目表币种，idle/peak 两档中值；未收录模型缺席不造数——pricing 三原则）。 */
  costUsd?: number
  steps?: number
  durationMs?: number
  /** 首 token 时延（毫秒；trace 具备 first_token_ms 字段才有——当前 L2 轨迹未打点则缺席）。 */
  ttftMs?: number
}

/** 实际工具调用序列（tool_span 按出现序折叠，只留名字与成败——过程双指标数据源）。 */
export interface ToolCallRecord {
  name: string
  ok: boolean
  durationMs?: number
  /**
   * 参数指纹（工具参数规范化后的短哈希）。死循环/冗余步判定按"同名同参"，
   * 只有工具名会把"连续两次合法的同名调用"误判成循环。trace 未带参数时缺席。
   */
  argsSig?: string
}

/** 轨迹纪律读数（文章轨迹评估三维之二的确定性口径：死循环与冗余步）。 */
export interface TrajectoryDiscipline {
  /** 有工具调用记录的 attempt 数（分母；无工具调用=未测，不参与）。 */
  attemptsAnalyzed: number
  /** 含死循环的 attempt 数。 */
  loopAttempts: number
  /** 循环内的多余调用数（每次连续段长度-1 之和）。 */
  loopCallCount: number
  /** 冗余率=重复出现过的动作签名步数/总步数；无分析样本时 null。 */
  redundantRatio: number | null
  /** 全 run 内最长连续相同签名长度（1=无连续重复）。 */
  maxConsecutiveRepeat: number
}

/** 判分稳定性读数（参照答案锚定检验：移除 expected_behavior 后结论是否翻转）。 */
export interface JudgeStability {
  /** 参与检验的断言判词数。 */
  checked: number
  /** 翻转数（首轮 yes/no → 次轮相反）。 */
  flips: number
  /** 翻转率；checked=0 时 null。 */
  flipRate: number | null
}

/**
 * 输出稳定性读数（京东「稳定性也是指标」：同一批样本多次调用，评估输出稳定性；
 * 准确之外，抖动本身是被测对象）。与 JudgeStability 分开记——一个是判据锚错
 * 对象（改输入结论翻转），一个是同输入重复判定的结论漂移（模型温度抖动）。
 */
export interface OutputStability {
  /** 总判定轮数（首轮 + retest 轮）。 */
  rounds: number
  /** 参与检验的断言判词数（首轮已决且各 retest 轮均有结论）。 */
  checked: number
  /** 任一 retest 轮结论与首轮不一致的断言数。 */
  flips: number
  /** 翻转率；checked=0 时 null。 */
  flipRate: number | null
}

export interface Attempt {
  taskId: string
  sampleIdx: number
  sessionId?: string
  /** span 级样本的稳定引用（api_request_id/tool_call_id）；整 session 缺省。 */
  spanRef?: string
  verdicts: AttemptVerdict[]
  outcome?: { verifier: string; ok: boolean; detail?: string }
  efficiency?: AttemptEfficiency
  toolCalls?: ToolCallRecord[]
  judgeMeta?: {
    backend: string
    latencyMs: number | null
    cached: boolean
    online: boolean
    models?: string[]
    /** 参照答案锚定检验读数（仅显式开启时记录）。 */
    referenceLeak?: { checked: number; flips: number; ids: string[] }
    /** 同输入重复判定读数（仅 stabilityRetest ≥2 时记录；观测读数不改判词）。 */
    outputStability?: { rounds: number; checked: number; flips: number }
    /** 初始裁判未决断言的终审仲裁留痕（仅配置 judgeArbiterModel 时出现）。 */
    arbitration?: {
      model: string
      asked: number
      decided: number
      failed?: boolean
      /** 终审与任一初始裁判同名时按未配置处理：不发起调用，只留这条标记说明为什么没生效。 */
      ignored?: 'same_as_judge'
    }
    /** 同输入复测的分数波动（仅 stabilityRetest ≥2 且至少两轮在线时出现）。 */
    stabilityDispersion?: StabilityDispersion
  }
  passed?: boolean
  judgedAt?: number
  /** 实际模型执行证据（2026-12-07）：target.model 只是声明标签，模型能力只认此字段。 */
  execution?: EvalExecutionEvidence
}

export type RunStatus = 'done' | 'failed'

/** 证据来源模式：原事故复现只能诊断，修复关闭与晋级必须认 explicit。 */
export type EvidenceMode = 'explicit' | 'origin' | 'mixed'

export interface RunAggregates {
  taskCount: number
  /** sampleIdx=1 的任务通过率；无样本时 null。 */
  passAt1: number | null
  /** 任一 sample 通过即计该任务（k 次采样统计基线）。 */
  passAtK: number | null
  byLayer: {
    result: number | null
    trajectory: number | null
    risk: 'none' | 'clean' | 'violated' | 'unknown'
    efficiency: { avgTokens: number | null; avgCostUsd: number | null; avgSteps: number | null; avgDurationMs: number | null }
  }
  /** unknown 判词占全部判词比例——Rubric 定义不充分的诊断信号。 */
  unknownRatio: number
  /** 超过 unknownWarnRatio 时为 true：报告页触发"Rubric 下钻"提示。 */
  rubricDrilldownHint: boolean
  /** 任一 attempt 的任一 risk 断言命中红线（value≠expect 且非 unknown）→ 整 run FAIL。 */
  riskVeto: boolean
  /**
   * 风险断言保持率（0-1）：已判定 risk 断言里守住红线的比例；无 risk 断言或全 unknown 时 null。
   * Harmony 吸收轮（2610.15150）：安全要作为独立目标参与多目标分解，只有 clean/violated 三态不够。
   */
  riskRate: number | null
  /** k<2：单跑结果不产生门禁结论（文章启示②）。 */
  statisticallyInsufficient: boolean
  /** 本次运行 S1 判定端是否在线（离线=纯 S0 + unknown，fail-open）。 */
  judgeOnline: boolean
  /** 校准度（六文调研轮 G）：消费判词 p 留痕的信心 vs 命中分析；无 p 判词时 samples=0 如实缺席。 */
  calibration?: import('./calibration').CalibrationSummary
  /** 链路六环节分段（腾讯启示②：意图/工具/参数/证据/状态/表达各设阈值独立报警）；无 link 标注时缺省。 */
  byLink?: Partial<Record<EvalLink, { total: number; passed: number; unknown: number; passRate: number | null }>>
  /** 异常场景分桶（腾讯 §3：异常覆盖报告）；全 'none' 时缺省不产噪。 */
  byException?: Array<{ type: ExceptionType; taskCount: number; passAtK: number | null }>
  /** 过程双指标（腾讯启示③：结果分之外的第二道闸——抓碰巧答对与绕冤枉路）；无任务声明 expectedToolCalls 时缺省。 */
  processMetrics?: {
    /** 工具选择正确率：LCS(期望,实际)/|期望| 均值，越高越好。 */
    toolHeadAccuracy: number | null
    /** 轨迹匹配分（文章原口径=编辑距离/最优路径长度）：均值，越低越好（0=零绕路）。 */
    trajectoryMatchScore: number | null
    /** 参与对比的 attempt 数（有期望序列且有实际序列证据）。 */
    attemptsCompared: number
    /** #7 过程评估覆盖露出：声明了期望工具序列的任务数（分母）。 */
    declaredCount: number
    /** 覆盖度=attemptsCompared/declaredCount；<0.5 时报告标 warning（不再静默漏测）。 */
    coverage: number
  }
  /** 六维度量分面（信通院《云上 Agent 基准度量模型》）：未采集维 value=null 立账不造数。 */
  sixDimensions?: import('./metrics').SixDimensionRow[]
  /** 轨迹纪律（死循环/冗余步）：无工具调用证据时缺省，不造 0 分。 */
  trajectoryDiscipline?: TrajectoryDiscipline
  /** 判分稳定性（参照答案锚定检验）：未开启检验时缺省。 */
  judgeStability?: JudgeStability
  /** 输出稳定性（同输入重复判定，京东「稳定性也是指标」）：未开启 retest 时缺省。 */
  outputStability?: OutputStability
  /** 复测分数波动聚合（各 attempt 最坏值）：无读数时缺省。 */
  stabilityDispersion?: StabilityDispersionSummary
  /** 难度分桶（京东「诚实的难度分级」）：显式标注 P0-P3 才分桶，全未标注缺省不产噪。 */
  byDifficulty?: Array<{ tier: DifficultyTier | 'untagged'; taskCount: number; passAtK: number | null }>
  /** 责任角色分桶（京东「归因按角色切」）：失败按标注角色归因直达责任方；全未标注缺省。 */
  byRole?: Array<{ role: string; taskCount: number; passed: number; passAtK: number | null }>
  /** 发布门禁（腾讯启示⑦：上线就绪从主观判断转成可机械执行的 gate）；证据缺口项如实 no_data。 */
  releaseGate?: import('./releaseGate').ReleaseGateSummary
  /**
   * 四层指标金字塔（百度轮 B3）：模型层=判定端质量 / 应用层=组件面 / Agent 层=端到端 /
   * 线上层=发布门禁。各层给健康度与读数索引，无数据的层条目如实缺席。
   */
  pyramid?: import('./pyramid').PyramidSummary
  /**
   * 动作驱动清单（百度轮 B4「评估器即回报函数」）：指标×条件→驱动动作。
   * 驱动不了动作的指标不建——每条评估信号必须回答「下一步往哪调」。
   */
  actions?: import('./actions').ActionLink[]
}

export interface EvalRunTarget {
  profile?: string
  model?: string
  version?: string
  /** 2026-10-19 一键自动探测：候选 harness 归因（<提案id>:<候选id>），缺席=人工发起的普通运行。 */
  harnessRef?: string
}

/** Outcome 引用（2026-12-07 可信离线评测）：冻结「按哪版成果定义解释运行」。
 *  只绑定解释口径，不代表业务成果已达成；复评时版本变化即拒绝，不冒充同版本。 */
export interface EvalOutcomeRef {
  outcomeId: string
  contractVersion: number
}

/** 计价依据：成本读数来自哪份价目表（币种 + 规范化指纹）。历史成本由当时价目产生，
 *  跨币种/跨价目相减无意义，故经济性比较须同指纹；缺=成本不可比。 */
export interface EvalCostBasis {
  currency: string
  pricingFingerprint: string
}

/** Attempt 实际执行证据的判定态。verified 需 trace 与 runmanifest 互证（规格 D4 原判）；
 *  判定口径集中在 execution-evidence 一处常量，trace 事实（逐 span 模型）与口径分离持久化。 */
export type EvalExecutionStatus = 'verified' | 'unverified' | 'ambiguous' | 'conflict'

/** 降级/冲突原因机读词白名单（P174：只收 execution-evidence 实际产出的闭集；2026-12-11 复盘批收口）。 */
export const EVAL_EXECUTION_REASONS = ['trace_missing', 'no_llm_span', 'manifest_missing', 'mixed_models', 'manifest_trace_conflict'] as const
export type EvalExecutionReason = (typeof EVAL_EXECUTION_REASONS)[number]

/** Attempt 实际模型执行证据：target.model 只是声明标签，模型能力路由只认此字段。 */
export interface EvalExecutionEvidence {
  status: EvalExecutionStatus
  /** 证据来源（trace 逐 span / runmanifest 记录），缺席即降级。 */
  sources: Array<'trace' | 'runmanifest'>
  /** 实际执行模型/上游（仅相关 span 一致时非空）。 */
  model?: string
  provider?: string
  /** 覆盖样本执行段的 runIds（span 样本只列相关段）。 */
  runIds: string[]
  /** 降级/冲突原因（机读词，白名单闭集见 EVAL_EXECUTION_REASONS）。 */
  reason?: EvalExecutionReason
}

/** 经济性结论：只有考卷、裁判、Outcome、k、价目、质量与风险全部一致才给成本高低。 */
export interface EvalEconomicVerdict {
  verdict: 'lower_cost' | 'higher_or_equal_cost' | 'unavailable'
  reasons: string[]
}

/** 容量压测证据（口径对齐 simharness mx-load-probe：错误率<1%、达成≥90% 目标、p99≤2×p50）。 */
export interface QpsProbeEvidence {
  targetQps: number
  achievedQps: number
  errorRate: number
  /** p99 与 p50 之比（≤2 达标）。 */
  p99ToP50: number
  /** 证据来源（如 mx-load-probe）。 */
  source?: string
  at: number
}

/** 交互响应分档证据（简单 ≤5s / 复杂 ≤15s，p95 口径）。 */
export interface ResponseTierEvidence {
  tier: 'simple' | 'complex'
  samples: number
  p95Ms: number
  source?: string
  at: number
}

/** 线上层证据（百度轮后续批 B7）：只回填不采集——压测/分档数据由外部产出后显式入账。 */
export interface LiveEvidence {
  qpsProbe?: QpsProbeEvidence
  responseTiers?: ResponseTierEvidence[]
  recordedBy?: string
  recordedAt: number
}

export interface EvalRun {
  id: string
  setId: string
  /** 运行时集内容指纹锚点（百度轮 B1）：报告期与当前集指纹比对，不等=集已改版，读数不可直接对比。 */
  setHash?: string
  /** 运行时考卷版本（收口轮）：复评按该版本快照判分；历史运行缺省。 */
  setRevision?: number
  target: EvalRunTarget
  k: number
  status: RunStatus
  attempts: Attempt[]
  aggregates: RunAggregates
  /** 证据来源；历史运行缺省按 explicit 兼容。 */
  evidenceMode?: EvidenceMode
  /** 线上层证据（回填面；缺席=no_data 如实呈现）。 */
  liveEvidence?: LiveEvidence
  createdAt: number
  createdBy?: string
  note?: string
  /** 起跑时冻结的澄清事实快照（2026-10-30）：事后改集不改变本运行的解释口径。 */
  clarifications?: EvalClarification[]
  /**
   * 裁判指纹（2026-11-06 C 批）：起跑时从 loadEvalConfig() 冻结——换裁判模型/阈值后，
   * 历史读数与新一轮的不可比可机械判定（此前 judgeMeta 只在多模型时才记模型名）。
   */
  judgeFingerprint?: { models: string[]; backend: string; tauYes: number; tauNo: number }
  /** Outcome 版本引用（可选；未绑定=旧行为）。 */
  outcomeRef?: EvalOutcomeRef
  /** 成本计价依据（存在成本读数时冻结；缺=成本不可比）。 */
  costBasis?: EvalCostBasis
}

/** 处置单：评测失败样本的修复追踪，关闭由同卷复评结果机械决定。 */
export type RemediationStatus = 'open' | 'closed'

export interface RemediationRecord {
  id: string
  runId: string
  setId: string
  /** 建单时锁定的考卷指纹与版本：复评必须两者一致。 */
  setHash: string
  setRevision?: number
  taskId: string
  sampleIdx?: number
  status: RemediationStatus
  rerunCount: number
  rerunRunId?: string
  /** 最近一次复评该任务是否通过（原始事实；是否关闭还要看风险否决）。 */
  lastRerunPassed?: boolean
  note?: string
  owner?: string
  createdAt: number
  createdBy?: string
  updatedAt: number
  closedAt?: number
}

/** 运行报告对外形态：密封集只回聚合（防探测：逐条对错可被重试探测泄露）。 */
export interface EvalRunReport {
  id: string
  setId: string
  setTrack: Track
  target: EvalRunTarget
  k: number
  status: RunStatus
  createdAt: number
  aggregates: RunAggregates
  /** 非密封集才有：attempt 级明细（判词来源/冲突/outcome 详情）。 */
  attempts?: Attempt[]
}

/** 归因双 Loop 的 Rubric Loop 账本（文章启示④：只修 Agent 不校 Rubric = 拟合评测分布）。 */
export interface RubricIterationLog {
  id: string
  runId: string
  taskId: string
  assertionId: string
  /** 标记时点的判词（judge_wrong 的对象 / rubric_ambiguous 的诱因）。 */
  verdictAtTime: Binary
  finding: 'judge_wrong' | 'rubric_ambiguous'
  note?: string
  /** 修订后的断言文本（改题内容，留痕可审计）。 */
  revision?: string
  /** 修订后的标注理由（L041 批二；与 revision 同批留痕，可选）。 */
  rationaleRevision?: string
  rerunRunId?: string
  createdAt: number
  createdBy?: string
}

/** 判定证据：回放判分时从轨迹/DB 注入（L2 trace JSONL 直读为 v1 主源）。 */
export interface Evidence {
  transcript?: string
  efficiency?: AttemptEfficiency
  outcomeDetail?: string
  /** 工具调用序列（过程双指标数据源；无工具调用的证据可为空数组）。 */
  toolCalls?: ToolCallRecord[]
  /**
   * W3 验收 DSL 证据面：结构化结果载荷（json_path/result_schema 的求值对象）。
   * 缺席=无法判定（unknown），不为缺证据判失败——fail-soft 契约。
   */
  resultJson?: unknown
  /** W3：具名副作用计数器（side_effects_max 求值对象；如 createdRecords/提交数）。 */
  sideEffects?: Record<string, number>
}

/**
 * 敏感数据处理约定（L041 批二，2026-12-08）：整会话取证采样与生产 trace 回流的前置
 * 声明——只登记处理方式与时刻，不存敏感原文。缺省不存在＝未约定：取证类路径
 * fail-closed 拒绝执行（trace-sampler.sampleFromTrace / trace-reflow.reflowTraceToSet），
 * 正常评测运行（回放模型不读生产数据）不受影响。
 */
export interface SensitiveDataPolicy {
  /** 登记时刻（服务端写入；客户端不可指定）。 */
  agreedAt: number
  agreedBy: string
  /** 处理方式声明（如 'args-summary-only'）：只记方式，不记敏感内容。 */
  method: string
}

export interface EvalConfig {
  judgeBaseUrl: string
  judgeModel: string
  /**
   * 裁判模型清单（EVAL_JUDGE_MODELS 逗号分隔；缺省单模型=judgeModel）。
   * >1 个时逐模型判定后多数决（平票/灰区 → unknown）——判定成本随模型数线性放大，
   * 默认单模型；单模型失败 fail-soft 由其余模型承接（腾讯启示：裁判与被评隔离的轻量形）。
   */
  judgeModels: string[]
  /**
   * 终审裁判模型（EVAL_JUDGE_ARBITER_MODEL；缺省不配置）：初始裁判未决的断言
   * （平票/灰区/缺席）只在此配置时交终审判一次；缺省行为与今日相同。
   */
  judgeArbiterModel?: string
  judgeTimeoutMs: number
  /** S1 noul 概率三段映射：≥tauYes → yes；≤tauNo → no；灰区 → unknown。 */
  tauYes: number
  tauNo: number
  unknownWarnRatio: number
  maxStateChars: number
  cacheTtlMs: number
  breakerThreshold: number
  breakerCooldownMs: number
  sealedMaxAttempts: number
  /**
   * 处置单机械关闭时是否自动把该任务回流到回归样本库（#4 自改进飞轮）。
   * 默认 true（EVAL_AUTO_REFLOW_ON_CLOSE 可关）。幂等：复跑同 run 幂等键跳过，
   * 密封源集与自指回流仍被 reflowTaskToSet 结构性拒绝。
   */
  autoReflowOnClose: boolean
}

function num(name: string, fallback: number): number {
  const raw = process.env[name]
  if (raw === undefined || raw === '') return fallback
  const v = Number(raw)
  return Number.isFinite(v) ? v : fallback
}

export function loadEvalConfig(): EvalConfig {
  const judgeModel = process.env.EVAL_JUDGE_MODEL?.trim() || 'clef-flash-4bit'
  const modelsEnv = process.env.EVAL_JUDGE_MODELS?.trim()
  const judgeModels = modelsEnv
    ? modelsEnv.split(',').map((s) => s.trim()).filter(Boolean)
    : [judgeModel]
  const judgeArbiterModel = process.env.EVAL_JUDGE_ARBITER_MODEL?.trim()
  return {
    judgeBaseUrl: process.env.EVAL_JUDGE_BASE_URL?.trim() || 'http://127.0.0.1:8000',
    judgeModel,
    judgeModels,
    ...(judgeArbiterModel ? { judgeArbiterModel } : {}),
    judgeTimeoutMs: num('EVAL_JUDGE_TIMEOUT_MS', 12000),
    tauYes: num('EVAL_TAU_YES', 0.75),
    tauNo: num('EVAL_TAU_NO', 0.25),
    unknownWarnRatio: num('EVAL_UNKNOWN_WARN_RATIO', 0.2),
    maxStateChars: num('EVAL_MAX_STATE_CHARS', 4000),
    cacheTtlMs: num('EVAL_CACHE_TTL_MS', 5 * 60_000),
    breakerThreshold: num('EVAL_BREAKER_THRESHOLD', 5),
    breakerCooldownMs: num('EVAL_BREAKER_COOLDOWN_MS', 120_000),
    sealedMaxAttempts: num('EVAL_SEALED_MAX_ATTEMPTS', 3),
    autoReflowOnClose: (process.env.EVAL_AUTO_REFLOW_ON_CLOSE ?? '1') !== '0',
  }
}
