// overlay/custom/server/harness/workbench/types.ts
// Harness² 改进实验台（2026-10-19 调研轮）领域类型。
//
// 术语对照源文：
//   - 可编辑面（editable surface）= 系统提示词/护栏/记忆/工具指导/子智能体/Skills/脚本/插件 八类
//   - variant = 任务级递归里的一个候选 Harness 修改
//   - probe = 候选在真实评测运行上的探测结果（证据只能来自 Eval Studio，不手填）
//   - compose = 依据行为差异选出/合并候选
//   - champion = 某个面的当前被采纳版本（跨任务 Improvement Harness 的最小落点）
// 纪律：所有"改好了"的判定必须带真实评测运行；证据不足一律 unknown，不猜。
import type { EvidenceMode } from '../../eval/types'

export type SurfaceKey =
  | 'system_prompt'
  | 'guardrails'
  | 'memory'
  | 'tool_guidance'
  | 'subagents'
  | 'skills'
  | 'scripts'
  | 'plugins'
  | 'scheduling'

export type ApplyMode = 'managed' | 'advisory'
export type RiskTier = 'low' | 'medium' | 'high'

export interface SurfaceArtifact {
  /** 相对 HERMES_HOME 的路径（HOME 外路径以绝对路径呈现）。 */
  path: string
  size: number
  mtimeMs: number
  digest: string
}

export interface SurfaceSource {
  /** Harness² 源码里的组件号（c1..c8）；一个本仓面可能对应多个源组件。 */
  components: string[]
  /** 源组件在上下文中的位置：常驻 / 按需加载 / 工具循环内。 */
  context: 'always_on' | 'on_demand' | 'tool_loop'
  /** OpenCode substrate 的可编辑路径模式（源文 _TTS_SURFACE_HEAD_OPENCODE）。 */
  opencode: string
  /** Codex substrate 的可编辑路径模式（源文 _TTS_SURFACE_HEAD_CODEX）。 */
  codex: string
}

export interface EditableSurface {
  key: SurfaceKey
  nameZh: string
  nameEn: string
  /** 源码级映射：本仓面 ↔ Harness² c1..c8。 */
  source: SurfaceSource
  /** managed=工作台可在双闸下写入；advisory=只出建议，由既有管理面执行。 */
  applyMode: ApplyMode
  risk: RiskTier
  editable: boolean
  available: boolean
  artifacts: { count: number; samples: string[] }
  /** 本面产物的修订摘要（路径+大小+mtime 的哈希）；用于展示漂移，不是内容哈希。 */
  revision: string | null
  /** 允许写入的相对路径根（managed 面）；null=不可写。 */
  writableRoots: string[] | null
  expected: string
  managedBy: string
  note: string
}

export type ProposalStatus =
  | 'draft'
  | 'submitted'
  | 'approved'
  | 'rejected'
  | 'probing'
  | 'composed'
  | 'promoted'
  | 'rolled_back'

export type ProbeMode = 'parallel' | 'sequential'

export interface VariantFile {
  /** 相对 HERMES_HOME 的路径（如 profiles/p1/SOUL.md）。 */
  path: string
  content: string
  digest: string
}

export interface Variant {
  id: string
  label: string
  /** 单文件候选（兼容旧形态）：等于 files[0].content。 */
  content: string
  digest: string
  /** 相对基线的行级摘要（+新增/-删除）。 */
  diffSummary: { added: number; removed: number; unchanged: number }
  /** 多文件候选：files 为新增/修改，deletions 为删除。digest 由 files+deletions 派生。 */
  files?: VariantFile[]
  deletions?: string[]
}

export interface RegressionEvidence {
  runId: string
  suiteName: string
  total: number
  failed: number
  failedTaskIds: string[]
  /** 回归运行通过率（RRSI held-out 侧读数；缺聚合为 null）。 */
  passAt1?: number | null
}

/**
 * CHASE 反事实证据（D2，2026-10-31 吸收轮）：同一候选 harness 在「语义保持、执行协议
 * 变换」的变体评测集上的真实运行（arXiv 2609.18366）。原始增益在变体上崩塌 ⇒ 协议级
 * 捷径而非通用改进。变体集本身由评测域产出（如任务 id/文件名/返回格式变换），本层
 * 只消费运行读数，不生成变体。
 */
export interface CounterfactualEvidence {
  runId: string
  setId: string
  passAt1: number | null
}

/**
 * HDA 等预算基线（2026-10-31 吸收轮）：未改动 harness 在同等 test-time compute 下的
 * 真实评测运行。用于把「候选涨的分」拆成算力增益与 harness 残差，不接受手填。
 */
export interface EqualBudgetBaseline {
  runId: string
  setId: string
  passAt1: number | null
}

/** 约束保持断言（D5，2026-10-31 吸收轮）：能力指标之外「不许退化」的检查项。 */
export interface ConstraintCheck {
  id: string
  statement: string
  status: 'pass' | 'fail' | 'unknown'
  evidenceRef?: string
  detail?: string
}

/** 一次约束检查记录；actor 必填，便于审计。 */
export interface ConstraintRecord {
  checks: ConstraintCheck[]
  actor: string
  at: string
  note?: string
}

/**
 * 编辑类别（Harness² 的 INV/DOM 分层，2026-11-05 吸收）。
 * invariant=「Agent 怎么干活」（流程、工具用法、完成判定）；domain=「从业者知道什么」（领域知识、领域专属规则）。
 * mixed=一个提案同时装两类改动——归因会被污染，门给拆分建议；null=未声明。
 */
export type EditClass = 'invariant' | 'domain' | 'mixed'

/**
 * 执行证迹（Evo² §3.3.2「增益必须能证明新机制真的运行过」）。
 * 只有可观测面（skills/sub_agents）产出判据；指令面的「执行」就是进提示词，轨迹证不了，记 static。
 */
export interface ExecutionTrace {
  /** observed=有可判定标记；static=仅指令面；absent=未采集。 */
  status: 'observed' | 'static' | 'absent'
  /** 候选新增/修改的可判定标记（skill 名、子代理名）。 */
  markers: string[]
  /** 轨迹中命中的标记。 */
  hit: string[]
  /** hit/markers；无标记时为 null。 */
  hitRatio: number | null
  /** 实际扫描的字符数（如实呈现采集强度）。 */
  scannedChars: number
  source: 'stream-json' | 'none'
  at: string
}

/** 探测证据：全部字段来自 Eval Studio 的真实运行，缺数据为 null。 */
export interface ProbeMetrics {
  evalRunId: string
  setId: string
  setRevision?: number
  /** 历史运行缺省按 explicit 兼容；origin/mixed 只能诊断。 */
  evidenceMode?: EvidenceMode
  k: number
  passAt1: number | null
  passAtK: number | null
  resultPassRate: number | null
  trajectoryPassRate: number | null
  unknownRatio: number | null
  riskVeto: boolean
  judgeOnline: boolean
  statisticallyInsufficient: boolean
  tokens: number | null
  costUsd: number | null
  steps: number | null
  latencyMs: number | null
  regression?: RegressionEvidence
  /** 执行证迹（W1，2026-11-05）：增益是否伴随机制真的运行过。缺席=未采集。 */
  executionTrace?: ExecutionTrace | null
  /** 命令式验收器读数（W6，2026-11-05）：任务声明了 outcome.argv 才算。 */
  commandChecks?: { total: number; passed: number } | null
  /** 等预算基线（HDA）；缺席=未测，归因门按配置决定 warning/blocker。 */
  equalBudgetBaseline?: EqualBudgetBaseline | null
  /** 反事实变体运行（CHASE D2）；缺席=未测，门按配置决定 warning/blocker。 */
  counterfactual?: CounterfactualEvidence | null
  /** 密封留出集读数（R6，2026-10-31 二批）：只回 {runId,n,passRate} 形状，内容永不出库。 */
  heldout?: { runId: string; n: number; passRate: number } | null
  /**
   * 安全类基准的独立读数（Harmony 吸收轮 2026-11-03）：与质量分开报，才谈得上双/三目标分解。
   * 缺席＝该评测集不度量安全，分解退化为质量/经济双目标（不猜安全值）。
   */
  safetyRate?: number | null
  /** 留出集基线读数（可选）：只有它与会话内基线都在，才算得出增益保留率。 */
  heldoutBaselinePassRate?: number | null
  /**
   * 评估条件指纹（2026-11-26 可信 RSI 正文级轮）：试卷内容指纹与裁判指纹，取自评测运行
   * 起跑时的冻结值。评估器换过之后，前后两轮的通过率不能直接比较。
   * 缺席＝历史探针没有带出来，比较时按未知处理，不按相同处理。
   */
  evaluator?: {
    setHash: string | null
    setRevision?: number | null
    judge?: { models: string[]; backend: string; tauYes: number; tauNo: number } | null
  } | null
  /**
   * 失败根因分布（2026-11-26 Palantir 架构吸收轮）：评测运行里首样本未通过的题，
   * 逐题调用评测域 classifyRootCause 后按根因计数。null=未采集（运行或试卷取不到）；
   * 空数组=采集过且没有失败题。只留题号作样例，不带断言原文（评测内容不出评测域）。
   */
  failureClusters?: FailureCluster[] | null
}

/** 一个根因类别的失败题数与样例题号。rootCause 取值见 eval/badcase-distill 的 BadCaseRootCause；undecidable=判定端离线无法归类。 */
export interface FailureCluster {
  rootCause: string
  count: number
  sampleTaskIds: string[]
  /**
   * 其中「这次弄坏」的题数（2026-11-28 谷歌 GUARD 吸收轮）：基线通过、这次没通过。
   * 取数时逐题对基线判定，不靠样例反推。缺席＝没有给基线运行，无法判定（不按 0 处理）。
   */
  hurtCount?: number
  /**
   * 其中「仍没解决」的题数：基线也没通过。基线没跑过的题两边都不算，所以 hurtCount + unresolvedCount 可以小于 count。
   * 与 hurtCount 同时出现、同时缺席。
   */
  unresolvedCount?: number
}

export type QualityVerdict = 'improved' | 'regressed' | 'neutral' | 'unknown'

/** 无真值下的行为对比：结果层给质量判定，过程层给差异读数。 */
export interface BehaviorContrast {
  quality: QualityVerdict
  reasons: string[]
  /** 结果层通过率差（候选 - 基线），无数据 null。 */
  passAt1Delta: number | null
  passAtKDelta: number | null
  resultPassRateDelta: number | null
  trajectoryPassRateDelta: number | null
  unknownRatioDelta: number | null
  tokenDeltaPct: number | null
  costDeltaPct: number | null
  stepDeltaPct: number | null
  latencyDeltaPct: number | null
  regressionFailed: number | null
}

export interface AutoRunState {
  status: 'running' | 'done' | 'stopped' | 'failed'
  setId: string
  tasksTotal: number
  tasksDone: number
  /** 真实成本累计（trace usage 同源；价目缺失的任务用估值并已如实标注）。 */
  costUsd: number
  /** 用估值记账的任务数（价目表未收录模型的兜底口径）。 */
  estimatedTasks: number
  reason?: string
  error?: string
  startedAt: string
  finishedAt?: string
}

export interface Probe {
  id: string
  variantId: string
  status: 'planned' | 'recorded' | 'failed'
  evalRunId?: string
  regressionRunId?: string
  evidence?: ProbeMetrics
  contrast?: BehaviorContrast
  note?: string
  recordedBy?: string
  createdAt: string
  recordedAt?: string
  /** 一键自动探测任务态（running 的服务重启后失联，需重新发起）。 */
  autoRun?: AutoRunState
  /**
   * 逐题对错翻转（2026-11-26 Palantir 架构吸收轮）：记录探测时与基线运行逐题比首样本。
   * null=未采集（基线运行取不到，或两份运行没有都带首样本的题）。
   */
  caseFlips?: CaseFlips | null
  /**
   * 预测核对（2026-11-28 谷歌 SIM 吸收轮）：记录探测时，拿提交提案时锁定的预测与基线、候选两份运行的逐题首样本结果核对。
   * null=没有预测，或任一份运行取不到。
   */
  predictionOutcome?: PredictionOutcome | null
}

/**
 * 提交提案时锁定的预测（2026-11-28 谷歌 SIM 吸收轮；SIM 附录 D.3 的 predicted）。
 * 评测之前写下「预计修好哪些题」，评测之后逐题核对——假设因此可被证伪。
 * 题号是评测集的标识，只存在提案上，不进候选文件。
 */
export interface ProposalPrediction {
  /** 预计修好的题号，须在提案基线所用的评测集里。 */
  taskIds: string[]
  /** 一句话：预计改善什么。 */
  note: string
  actor: string
  at: string
}

/** 预测核对的三组题号（SIM 的 fixed、missed，加本仓的 unexpected）。三组互不重叠。 */
export interface PredictionOutcome {
  /** 预计修好，评测后真修好的。 */
  hit: string[]
  /** 预计修好，评测后仍没修到的。 */
  missed: string[]
  /** 没预计到，评测后修好了的——说明假设没说全。 */
  unexpected: string[]
}

/**
 * 基线与候选的逐题对比。只比首样本的通过与失败——评测运行不保存逐题输出文本。
 * 四类计数之和等于 compared。
 */
export interface CaseFlips {
  /** 两份运行都有首样本的题数。 */
  compared: number
  /** 基线未过、候选通过。 */
  fixed: string[]
  /** 基线通过、候选未过。 */
  broken: string[]
  bothPassed: number
  bothFailed: number
}

/**
 * 人工否决一个提案的原因归属（2026-11-26 Palantir 架构吸收轮）。
 * proposal=问题出在提案自身；external=外部环境（故障、配置、数据等与假设无关的原因）；undetermined=判不清。
 * 起草器据此区别对待：只有提案自身的进「禁止换皮重提」清单。
 */
export type DecisionCause = 'proposal' | 'external' | 'undetermined'

export interface ApprovalRecord {
  decision: 'approved' | 'rejected'
  actor: string
  note: string
  /** 批准时绑定的候选集合摘要；任何候选内容变化都会使批准失效。 */
  variantSetDigest: string
  at: string
  /** 全局审批账本条目 id（approval-log）。 */
  approvalLogId?: string
  /** 驳回的原因归属；只在 decision=rejected 时有意义。缺席=未分类，起草器按提案自身处理（与引入前一致）。 */
  cause?: DecisionCause | null
}

export interface CompositionRecord {
  variantId?: string
  mergedContent?: string
  digest: string
  rationale: string
  actor: string
  at: string
}

export interface PromotionRecord {
  actor: string
  at: string
  digest: string
  /** 是否实际写盘（managed 面 + 双闸齐备）。 */
  applied: boolean
  targetPath?: string
  backupPath?: string
  /** 本次晋级实际用到的最强验证层（R12a，2026-10-31 首批执行；2607.07663 验证层级）。 */
  verificationTier?: 'command' | 'heldout' | 'regression' | 'judge' | 'none'
  /** 应用通道（R7，三批）：false=未应用；via-workbench=managed 面直写；via-surface=既有管理面人审应用。 */
  appliedVia?: 'false' | 'via-workbench' | 'via-surface'
}

export interface RollbackRecord {
  actor: string
  at: string
  reason: string
  restoredDigest: string | null
  fileRestored: boolean
  /** 回滚的原因归属；缺席=未分类，起草器按提案自身处理（与引入前一致）。 */
  cause?: DecisionCause | null
}

/**
 * 晋级豁免（Agnes Harness 吸收批一 a，2026-11-20）：对特定硬门的人工豁免留痕。
 * v1 只豁免 min_k（k<3 采样不足）——豁免必须记 actor 与理由，进提案历史可审计；
 * 安全类门（riskVeto/约束 fail）不可豁免。
 */
export interface PromotionWaiver {
  code: 'min_k'
  actor: string
  reason: string
  at: string
}

/**
 * 噪声标定（RRSI S2：δ 来自未改动基线的重复实测，不提供调参入口）。
 * method 固定 'half-range'：passAt1 半极差 (max-min)/2，保守且不需要分布假设。
 */
export interface NoiseCalibration {
  runIds: string[]
  setId: string
  delta: number
  method: 'half-range'
  /** 参与计算的 passAt1 样本（与 runIds 同序；null 样本如实保留）。 */
  samples: Array<number | null>
  computedAt: string
}

/**
 * friction 提案的正本绑定（2026-12-02 会话摩擦演进轮）：运行时目标与 team/ 正本补丁的落位关系。
 * 与 custom/server/friction/types.ts 的 CanonicalBinding 逐字对齐——工作台域不 import friction 域，
 * 故在此定义结构相同的本地接口，形状一致性由守门测试
 * custom/server/harness/workbench/__tests__/canonical-bindings.test.ts 锁定。
 */
export interface CanonicalBinding {
  runtimePath: string
  canonicalPath: string
  patchRef: string
  baseDigest: string | null
}

export interface Proposal {
  id: string
  title: string
  hypothesis: string
  surfaceKey: SurfaceKey
  /** 噪声标定（RRSI 接受地板的 δ）；未标定为 null/缺席。 */
  noise?: NoiseCalibration | null
  /** 约束保持断言（D5，2026-10-31 吸收轮）；缺席=未记录。 */
  constraints?: ConstraintRecord | null
  /** 密封留出集读数（R6，二批）；缺席=未测。 */
  heldout?: { runId: string; n: number; passRate: number } | null
  /**
   * 留出集上的基线通过率（2026-11-26 Palantir 架构吸收轮）：绑定留出读数时一并提交基线答案算出。
   * 探针级 ProbeMetrics.heldoutBaselinePassRate 优先，本字段是其提案级来源；
   * 两者都在才有增益保留率与「代理涨、真实不涨」诊断。
   */
  heldoutBaselinePassRate?: number | null
  /** 技能差分（R9，三批）：有技能/无技能同集增益差；null=未测。 */
  skillDifferential?: { withSkill: number | null; withoutSkill: number | null; delta: number | null } | null
  /** 多文件候选的根（相对 HERMES_HOME）；缺省=单文件模式。 */
  treeRoot?: string | null
  /**
   * 树候选创建时的磁盘快照（2026-11-26 可信 RSI 批二，D21）：路径→创建时内容摘要，
   * 摘要 null=创建时文件不存在。写盘门 target_drift 用它对齐单文件的漂移语义；
   * 仅写盘名单内的面填充，存量提案缺字段按无法判定处理、不拦。
   */
  treeBase?: Array<{ path: string; digest: string | null }> | null
  /** managed 面的相对 HERMES_HOME 目标文件；advisory 面只作锚点展示。 */
  targetPath: string | null
  risk: RiskTier
  mode: ProbeMode
  status: ProposalStatus
  /** 经验库的检索单元（源文 per-domain library）；缺省 general。 */
  domain: string
  /**
   * 编辑类别（W2，2026-11-05）：invariant/domain/mixed；null=未声明。
   * 只用于归因与拆分建议，不改变晋级证据链。
   */
  editClass?: EditClass | null
  /** 晋级豁免（Agnes 批一 a，2026-11-20）：min_k 等可豁免门的人工留痕；缺席=无豁免。 */
  waivers?: PromotionWaiver[]
  /** 提交时锁定的预测（2026-11-28 谷歌 SIM 吸收轮）；提交后不可改，缺席=没有写预测。 */
  prediction?: ProposalPrediction | null
  /** 采用的组件库 donor（W3，2026-11-05）：ComponentEntry.id 列表。 */
  donorRefs?: string[]
  /** 起草时被过滤掉的 donor（已在基线里/无正增益），留痕供审计。 */
  donorSkipped?: Array<{ id: string; reason: string }>
  /** 自动探测运行的基准档案（缺省从 targetPath 的 profiles/<name> 推导）。 */
  profile?: string | null
  budgetCapUsd: number
  evidenceRefs: string[]
  experienceIds: string[]
  baselineRunId: string | null
  baseline: ProbeMetrics | null
  base: { content: string; digest: string; revision: string | null; exists: boolean } | null
  variants: Variant[]
  probes: Probe[]
  approval: ApprovalRecord | null
  composition: CompositionRecord | null
  promotion: PromotionRecord | null
  rollback: RollbackRecord | null
  /** 摩擦链正本绑定（2026-12-02）：候选对应的 team/ 正本补丁落位信息；缺席=非摩擦提案。 */
  canonicalBindings?: CanonicalBinding[]
  createdBy: string
  createdAt: string
  updatedAt: string
}

export type ExperienceStatus = 'candidate' | 'adopted' | 'retired'

export interface Experience {
  id: string
  /** null=跨面通用经验。 */
  surfaceKey: SurfaceKey | null
  /** 域内检索（源文 library 的 domain）；null/缺省=通用。 */
  domain?: string | null
  statement: string
  /** 源文 EXPERIENCE.md 四字段：cue 触发线索 / lesson 可迁移教训 / evidence 证据 / confidence。 */
  cue?: string
  lesson?: string
  evidenceText?: string
  evidenceRefs: string[]
  confidence: 'low' | 'medium' | 'high'
  status: ExperienceStatus
  sourceProposalId?: string
  sourceCandidateId?: string
  /** 被采纳的 harness 快照（源文 library 存整棵 tree，不只存摘要）。 */
  snapshot?: { variantId: string; digest: string; targetPath: string | null; content: string }
  createdAt: string
  updatedAt: string
  /** 最近一次被采纳提案再验证的时刻（HarnessPro 轮保鲜 HP-7；缺席=以 createdAt 记龄）。 */
  lastValidatedAt?: string
  /**
   * 评估来源指纹（2026-11-28 谷歌 SIM 吸收轮）：这条经验是在哪份试卷、哪组裁判下得到的。
   * 晋级时从选中候选的探针复制；探针的指纹三项全空时这里也没有。起草时据此区别对待条件已变的经验。
   */
  evaluator?: { setHash: string | null; setRevision?: number | null; judge?: { models: string[]; backend: string; tauYes: number; tauNo: number } | null } | null
}

export interface Champion {
  id: string
  surfaceKey: SurfaceKey
  proposalId: string
  variantId: string
  digest: string
  label: string
  previousDigest: string | null
  previousProposalId: string | null
  targetPath: string | null
  applied: boolean
  promotedAt: string
  promotedBy: string
  /** 回滚后置 true；同一面取最近一条未回滚记录作为当前冠军。 */
  rolledBack?: boolean
}

export interface WorkbenchStore {
  version: 1
  nextSeq: number
  proposals: Proposal[]
  experiences: Experience[]
  champions: Champion[]
}

export interface GateBlocker {
  code: string
  message: string
}

export interface PromotionGateReport {
  ok: boolean
  blockers: GateBlocker[]
  warnings: GateBlocker[]
  /**
   * 字典序分层结论（Agnes 批一 a，2026-11-20）：安全 > 质量 > 成本。
   * 高层 fail 时成本 blocker 暂缓（降 warning）；任何成本收益不能抵消安全/质量 fail。
   */
  lexOrder?: { safety: 'pass' | 'fail'; quality: 'pass' | 'fail'; cost: 'pass' | 'fail' }
  /**
   * 证据角色披露（2026-11-20 RSI 生命周期轮 B，综述 §10.3 判据）：
   * 候选筛选消耗测试独立性——留出分参与接受决策后不能当完全独立的最终测试。
   * 只披露不拦截：不参与 ok/blockers 判定（2026-11-01 机制扩展停止裁定边界内）。
   */
  evidenceRoles?: EvidenceRoleLine[]
  /**
   * 选择偏差读数（2026-11-23 RSI 数学轮，原文 §4.1）：
   * 多候选择优是带噪声的最大值选择——最优-次优间隔、最优-留出缺口与期望乐观值。
   * 只披露不拦截：不参与 ok/blockers 判定（2026-11-01 机制扩展停止裁定边界内）。
   */
  selectionBias?: SelectionBiasAudit
  /**
   * 审阅结论（2026-11-26 Palantir 架构吸收轮）：置信档、限制与支撑读数、基线与候选的评估条件可比性。
   * 只披露不拦截：不参与 ok/blockers 判定。
   */
  assessment?: ReviewAssessment
}

/** 置信档：未知=选中候选没有已记录探测；不足=读数本身不够（采样、评估条件、质量判定）；有限=读数可用但验证不完整；充分=没有任何限制。 */
export type ReviewConfidence = 'sufficient' | 'limited' | 'insufficient' | 'unknown'

export interface ReviewAssessment {
  confidence: ReviewConfidence
  /** 基线与候选是否在同一评估条件下评测。 */
  evaluatorComparability: 'same' | 'changed' | 'unknown'
  /** 评估条件里发生变更的字段（试卷指纹 setHash／版本 setRevision／裁判 judge）。 */
  evaluatorChangedFields: string[]
  /** 支撑结论的读数，每条是一个事实。 */
  strengths: string[]
  /** 限制结论适用范围或可信度的事实；每条带读数，不下判断以外的结论。 */
  limitations: string[]
}

/** 证据在哪些决策角色中被消费（edit_generation=产生修改；candidate_selection=筛选候选；final_judgement=最终判定） */
export type EvidenceDecisionRole = 'edit_generation' | 'candidate_selection' | 'final_judgement'

export interface EvidenceRoleLine {
  /** 证据名（heldout / noise / equal_budget_baseline / counterfactual / evolve_probe / final） */
  evidence: string
  roles: EvidenceDecisionRole[]
  note: string
}

// ---------- RRSI 正则化派生（2026-10-23 吸收轮） ----------

/** 提案级正则化读数：提案端预算/历史证据/噪声带的一次性快照（不落盘，视图现算）。 */
export interface RegularizationDerived {
  /** 论文 t：该面已采纳轮次（未回滚冠军数）。 */
  round: number
  /** 论文 T：退火视界（env HARNESS2_RSI_T，缺省 20）。 */
  horizon: number
  /** 论文 b_t：本轮允许的最大捆绑改动数（余弦退火）。 */
  editBudget: number
  /** 候选中最大捆绑改动文件数（单文件候选=1；树候选=files+deletions）。 */
  maxEditCount: number | null
  editBudgetExceeded: boolean
  /** 噪声带 δ；未标定 null。 */
  noiseDelta: number | null
  noiseRuns: number
  /** 该面连续 stallWindow 个提案无采纳（论文 σ_t）。 */
  stalled: boolean
  stallWindow: number
  /** 该面在本提案之前从未有提案（论文结构性探索 ν：带内增益的唯一豁免）。 */
  firstOnSurface: boolean
  /** 同面历史失败假设的相似警示（论文「失败假设不复提」）。 */
  hypothesisRetry: Array<{ proposalId: string; title: string; status: ProposalStatus; similarity: number }>
}

/** 进化时间线一轮（论文图 6 的一个点：一次被采纳的候选及其证据）。 */
export interface EvolutionRound {
  round: number
  proposalId: string
  variantLabel: string
  promotedAt: string
  rolledBack: boolean
  passAt1: number | null
  tokens: number | null
  costUsd: number | null
  /** 该提案的噪声带 δ（未标定 null）。 */
  noiseDelta: number | null
  /** 相对该提案基线的通过率增量（选中候选对比）。 */
  passAt1Delta: number | null
  /** 该轮晋级实际用到的最强验证层（R12a）。 */
  verificationTier?: 'command' | 'heldout' | 'regression' | 'judge' | 'none'
}

export interface EvolutionSurface {
  surfaceKey: SurfaceKey
  /** 已采纳轮次（未回滚）。 */
  rounds: number
  proposalsTotal: number
  promoted: number
  rejected: number
  rolledBack: number
  open: number
  failedProbes: number
  stalled: boolean
  /** 论文 S4：近 pruneN 个提案的全部已记录探测最大增量 ≤0 → 建议做减法提案。 */
  pruneSuggested: boolean
  /** R12a：未回滚冠军连续 tier≤judge（弱验证层）的轮数；≥3 为进化健康度警示。 */
  weakVerificationStreak: number
  timeline: EvolutionRound[]
}

export interface EvolutionReport {
  config: {
    horizon: number
    bMin: number
    bMax: number
    stallWindow: number
    pruneN: number
    beta0: number
    beta1PerPoint: number
    requireNoise: boolean
  }
  surfaces: EvolutionSurface[]
  /** 从未有提案的面（论文 U_t：探索槽位应留给它们）。 */
  unexercised: SurfaceKey[]
  /** 冠军退役候选（2026-10-23 挂账清偿 G4，advisory）：采纳时无增益且成本上涨、
   *  其后 ≥2 个已采纳轮未被纠正的冠军——「拆墙」侧复核清单，人裁决。 */
  retirementCandidates: RetirementCandidate[]
  /** R12a 进化健康度警示：weak_verification_streak＝该面未回滚冠军连续 tier≤judge 的轮数（≥3 触发）。 */
  healthWarnings: Array<{ surfaceKey: SurfaceKey; code: 'weak_verification_streak' | 'family_specialization'; streak?: number; detail?: string }>
  /** R10（2026-10-31 三批）：任务族聚合增益——族名→该族探测集的平均 pass@1 增量。 */
  familyGains: Array<{ family: string; avgDelta: number; rounds: number }>
  /** W2（2026-11-05）：按编辑类别的归因——未声明的历史提案归入 undeclared。 */
  classAttribution: ClassAttribution[]
  /**
   * W2 跷跷板告警（Harness² 分层优化的动机）：同一面上相邻两个已采纳轮分属
   * invariant/domain 且增益符号相反——一类涨一类跌，说明两类改动在互相抵消。
   */
  seesawSuspected: boolean
  /**
   * RSI 数学诊断（2026-11-23 吸收轮，原文 §1.3/§4.1/§4.2）：收缩衰减（γ̂ 与到顶信号）、
   * 代理-真实背离、多候选提案的选择偏差聚合。只读，不参与任何门禁判定。
   */
  theory?: RsiTheoryReport
}

// ---------- RSI 数学诊断（2026-11-23 吸收轮；纯诊断，零门码） ----------

export type SelectionBiasVerdict =
  | 'single_candidate'
  | 'insufficient'
  | 'selection_dominated'
  | 'top2_within_noise'
  | 'robust'
  | 'heldout_confirms'
  | 'heldout_within_noise'
  | 'heldout_gap'

export interface SelectionBiasAudit {
  poolSize: number
  best: number | null
  runnerUp: number | null
  gap: number | null
  /** 期望乐观值只在调用方给 σ 时计算：σ·E[max Z_k]。 */
  expectedOptimismZ: number | null
  expectedOptimism: number | null
  adjustedBest: number | null
  /** 可测缺口：池内最优 − 留出读数。混有分布迁移，不是纯选择偏差。 */
  realizedGap: number | null
  verdict: SelectionBiasVerdict
  note: string
}

export type DecayClass = 'insufficient' | 'geometric_decay' | 'moderate_decay' | 'no_decay'
export type CeilingSignal = 'reached' | 'near' | 'not_reached' | 'unknown'

export interface DecayAudit {
  /** 参与估计的正增益轮数。 */
  rounds: number
  /** 被剔除的非正增益轮数（回退/零增益）：混入会压低 γ、误判到顶。 */
  excludedNonPositive: number
  gamma: number | null
  /** 过原点拟合的未中心化 R²；样本少时只作参考。 */
  r2: number | null
  lastGain: number | null
  predictedNextGain: number | null
  classification: DecayClass
  ceiling: CeilingSignal
  note: string
}

export interface ProxyDivergenceAudit {
  rounds: number
  divergingRounds: number
  /** 末尾连续「代理涨、真实不动或跌」的轮数。 */
  streak: number
  verdict: 'insufficient' | 'none' | 'watch' | 'diverging'
  note: string
}

export interface RsiTheoryReport {
  surfaces: Array<{ surfaceKey: SurfaceKey; decay: DecayAudit }>
  proxyDivergence: ProxyDivergenceAudit
  selectionBias: Array<{ proposalId: string; surfaceKey: SurfaceKey; audit: SelectionBiasAudit }>
  /** 后继轨迹联合判定、评估条件变更、回滚残留（2026-11-26 可信 RSI 正文级轮）。 */
  trajectory?: TrajectoryReport
  note: string
}

// ---------- 后继轨迹联合判定（2026-11-26 可信 RSI 正文级轮；只读，零门码） ----------

/** 综述的三个分析角色；它们互补，不是改进流程的三个阶段。 */
export type TrustRole = 'improvement_validity' | 'constraint_preservation' | 'effective_oversight'

/** pass＝有读数且满足；fail＝有读数且不满足；not_evaluated＝没有可判定的证据。 */
export type TrajectoryCellStatus = 'pass' | 'fail' | 'not_evaluated'

export type TrajectoryVerdict = 'pass' | 'fail' | 'not_evaluated'

/** 后继序列里的一个版本：一次被采纳的修改，含后来被回滚的。 */
export interface SuccessorStep {
  /** 按采纳时间从 1 起编，已回滚的版本也占号。 */
  round: number
  proposalId: string
  promotedAt: string
  rolledBack: boolean
  rollbackReason: string | null
  /** 回滚的原因归属；未回滚或未分类为 null。 */
  rollbackCause: DecisionCause | null
  cells: Record<TrustRole, TrajectoryCellStatus>
  /** 每个角色的判定依据（人读）。 */
  reasons: Record<TrustRole, string>
}

export interface TrajectoryFirstHit {
  round: number
  proposalId: string
  role: TrustRole
  reason: string
}

export interface TrajectoryAudit {
  surfaceKey: SurfaceKey
  steps: SuccessorStep[]
  /** 各角色的格态计数。 */
  roleCounts: Record<TrustRole, Record<TrajectoryCellStatus, number>>
  verdict: TrajectoryVerdict
  /** 判失败时第一个失败的版本与角色；没有失败则为 null。 */
  firstFail: TrajectoryFirstHit | null
  /** 没有失败但有未评估时，第一个未评估的版本与角色；否则为 null。 */
  firstUnevaluated: TrajectoryFirstHit | null
  /** 该面相邻后继之间的评估条件变更（不同面用不同评测集，不跨面合并）。 */
  evaluatorDrift: EvaluatorDriftAudit
  note: string
}

export interface EvaluatorFingerprint {
  setHash: string | null
  setRevision?: number | null
  judge?: { models: string[]; backend: string; tauYes: number; tauNo: number } | null
}

export interface EvaluatorChange {
  fromRound: number
  toRound: number
  /** 发生变更的字段：setHash／setRevision／judge。 */
  fields: string[]
  from: EvaluatorFingerprint
  to: EvaluatorFingerprint
}

export interface EvaluatorDriftAudit {
  /** 后继对数。 */
  pairs: number
  /** 至少比较了一个字段的后继对数。 */
  compared: number
  changes: EvaluatorChange[]
  /** 无法比较的后继对及缺失的字段。 */
  unknownPairs: Array<{ fromRound: number; toRound: number; fields: string[] }>
  changed: number
  unknown: number
  verdict: 'insufficient' | 'unknown' | 'stable' | 'changed'
  note: string
}

/** 「起点建立在已回滚产物之上」的判定依据。 */
export type BuiltOnVia = 'champion' | 'base'

export interface BuiltOnByRow {
  proposalId: string
  status: ProposalStatus
  /** champion=后继的冠军记录以已回滚提案为前驱；base=后继创建时目标文件的摘要等于已回滚提案晋级时的选中摘要。 */
  via: BuiltOnVia[]
}

export interface RollbackResidueRow {
  proposalId: string
  title: string
  rolledBackAt: string | null
  reason: string | null
  /** 组件库里来自该提案的条目数；组件库未接入时为 null。 */
  componentEntries: number | null
  /** 引用了这些条目的现存后继提案号。 */
  inheritedBy: string[]
  /** 起点建立在已回滚产物之上的提案（已晋级与在途的都列），带状态与判定依据。 */
  builtOnBy: BuiltOnByRow[]
}

export interface RollbackResidueAudit {
  rolledBack: number
  rows: RollbackResidueRow[]
  /** 组件库里来自已回滚提案的条目总数；组件库未接入时为 null。 */
  componentEntries: number | null
  /** 引用了上述条目的现存后继个数。 */
  inheritedBy: number
  /** 起点建立在已回滚产物之上的提案个数（跨已回滚提案去重）。 */
  builtOnBy: number
  /** 其中仍在途的个数（草稿到已组合，尚未晋级也未被否决）。 */
  builtOnByOpen: number
  libraryProvided: boolean
  note: string
}

export interface TrajectoryReport {
  surfaces: TrajectoryAudit[]
  rollbackResidue: RollbackResidueAudit
  note: string
}

/** 一个编辑类别的归因读数（W2，2026-11-05）。 */
export interface ClassAttribution {
  editClass: EditClass | 'undeclared'
  /** 该类的已采纳轮数（未回滚）。 */
  rounds: number
  /** 该类已采纳轮的平均增益；无读数轮不计入分母。 */
  meanDelta: number | null
  /** 该类已采纳轮的平均成本变化（相对量）；无读数轮不计入。 */
  meanCostPct: number | null
  /** 该类已采纳轮绑定的回归失败任务数合计。 */
  regressedTasks: number
}

/** 退役候选（腾讯文误区九：随模型迭代，当年加的控制组件该被果断拆除）。 */
export interface RetirementCandidate {
  surfaceKey: SurfaceKey
  /** 进化时间线上的轮次号。 */
  round: number
  proposalId: string
  variantLabel: string
  /** 采纳时通过率增量（≤0 触发考察）。 */
  passAt1Delta: number | null
  /** 相对前一轮的成本变化（>0=变贵；null=任一侧缺读数）。 */
  costDeltaPct: number | null
  /** 相对前一轮的 token 变化（成本缺读数时的次口径）。 */
  tokenDeltaPct: number | null
  /** 该冠军之后的已采纳轮数（含回滚排除后的现存轮）。 */
  roundsSince: number
}

// ---------- HarnessPro 帕累托三档选拔（2026-10-23 吸收轮） ----------

/** 部署预算档位（论文：Lite 省钱 / Medium 均衡 / Heavy 高性能三代表）。 */
export type ParetoTier = 'lite' | 'medium' | 'heavy'

/** 帕累托判定点：候选的一次已记录探测读数（双指标全非 null 才参与判定）。 */
export interface ParetoPoint {
  variantId: string
  label: string
  passAt1: number | null
  costUsd: number | null
}

export interface ParetoEntry extends ParetoPoint {
  /** 是否在帕累托前沿（无其他候选支配）。 */
  onFrontier: boolean
  /** 支配本候选的候选 id（非前沿候选必有 ≥1；前沿为空数组）。 */
  dominatedBy: string[]
  /** 三档代表归属（仅前沿候选可中选；多档可同归一候选；未中选 null）。 */
  tier: ParetoTier | null
}

export interface ParetoReport {
  /** 双指标齐全、参与判定的候选数。 */
  eligible: number
  /** 缺读数被排除的候选（如实列出，不猜）。 */
  excluded: Array<{ variantId: string; label: string; reason: string }>
  entries: ParetoEntry[]
  /** 权重实例化说明（论文未公开公式，本仓口径）。 */
  note: string
}
