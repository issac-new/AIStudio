// overlay/custom/client/governance/api/workbench.ts
// Harness² 改进实验台数据面（/api/harness/workbench/*）。
// DTO 与 custom/server/harness/workbench/types.ts 逐字段对齐；请求走 @/api/client。
import { request } from '@/api/client'

export type SurfaceKey =
  | 'system_prompt' | 'guardrails' | 'memory' | 'tool_guidance'
  | 'subagents' | 'skills' | 'scripts' | 'plugins'

export type ProposalStatus =
  | 'draft' | 'submitted' | 'approved' | 'rejected'
  | 'probing' | 'composed' | 'promoted' | 'rolled_back'

export interface SurfaceSourceDto {
  components: string[]
  context: 'always_on' | 'on_demand' | 'tool_loop'
  opencode: string
  codex: string
}

export interface SurfaceDto {
  key: SurfaceKey
  nameZh: string
  nameEn: string
  source: SurfaceSourceDto
  applyMode: 'managed' | 'advisory'
  risk: 'low' | 'medium' | 'high'
  editable: boolean
  available: boolean
  artifacts: { count: number; samples: string[] }
  revision: string | null
  writableRoots: string[] | null
  expected: string
  managedBy: string
  note: string
}

export interface VariantFileDto {
  path: string
  content: string
  digest: string
}

export interface VariantDto {
  id: string
  label: string
  content: string
  digest: string
  diffSummary: { added: number; removed: number; unchanged: number }
  files?: VariantFileDto[]
  deletions?: string[]
}

export interface RegressionDto {
  runId: string
  suiteName: string
  total: number
  failed: number
  failedTaskIds: string[]
  /** 回归集通过率（RRSI held-out 侧读数）。 */
  passAt1?: number | null
}

/** 人工否决一个提案的原因归属（2026-11-26 Palantir 架构吸收轮）。 */
export type DecisionCauseDto = 'proposal' | 'external' | 'undetermined'

/** 一个根因类别的失败题数与样例题号。 */
export interface FailureClusterDto {
  rootCause: string
  count: number
  sampleTaskIds: string[]
  /** 其中「这次弄坏」（基线通过、候选没通过）的题数。旧服务端，或没有基线运行可比时缺席。 */
  hurtCount?: number
  /** 其中「仍没解决」（基线与候选都没通过）的题数；与 hurtCount 同时出现。 */
  unresolvedCount?: number
}

/** 与基线运行逐题比首样本的对错翻转。 */
export interface CaseFlipsDto {
  compared: number
  fixed: string[]
  broken: string[]
  bothPassed: number
  bothFailed: number
}

/** 提交提案时写下的预测（2026-11-28 谷歌 SIM 吸收轮）：预计修好哪些题。提交后不可改。 */
export interface ProposalPredictionDto {
  taskIds: string[]
  note: string
  actor: string
  at: string
}

/** 预测与逐题对比的核对结果：三组题号互不重叠；没法核对的题不在任何一组。 */
export interface PredictionOutcomeDto {
  /** 预计修好，评测后真修好。 */
  hit: string[]
  /** 预计修好，评测后仍没通过。 */
  missed: string[]
  /** 没预计到，评测后修好了。 */
  unexpected: string[]
}

/** 评估条件指纹：这份读数是在哪份试卷、哪组裁判下得到的。 */
export interface EvaluatorFingerprintDto {
  setHash: string | null
  setRevision?: number | null
  judge?: { models: string[]; backend: string; tauYes: number; tauNo: number } | null
}

/**
 * 审阅结论（2026-11-26 Palantir 架构吸收轮）：置信档、限制与支撑读数、基线与候选的评估条件可比性。
 * 旧服务端不带该字段，面板按缺席处理。
 */
export interface ReviewAssessmentDto {
  confidence: 'sufficient' | 'limited' | 'insufficient' | 'unknown'
  evaluatorComparability: 'same' | 'changed' | 'unknown'
  evaluatorChangedFields: string[]
  strengths: string[]
  limitations: string[]
}

export interface ProbeMetricsDto {
  /** 失败根因分布；null=未采集，空数组=没有失败题。 */
  failureClusters?: FailureClusterDto[] | null
  evalRunId: string
  setId: string
  setRevision?: number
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
  regression?: RegressionDto
  /** W1（2026-11-05）：执行证迹——增益是否伴随机制真的运行过。 */
  executionTrace?: {
    status: 'observed' | 'static' | 'absent'
    markers: string[]
    hit: string[]
    hitRatio: number | null
    scannedChars: number
    source: 'stream-json' | 'none'
    at: string
  } | null
  /** W6（2026-11-05）：命令式验收器读数。 */
  commandChecks?: { total: number; passed: number } | null
}

export interface BehaviorContrastDto {
  quality: 'improved' | 'regressed' | 'neutral' | 'unknown'
  reasons: string[]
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

export interface AutoRunStateDto {
  status: 'running' | 'done' | 'stopped' | 'failed'
  setId: string
  tasksTotal: number
  tasksDone: number
  costUsd: number
  estimatedTasks: number
  reason?: string
  error?: string
  startedAt: string
  finishedAt?: string
}

export interface ProbeDto {
  id: string
  variantId: string
  status: 'planned' | 'recorded' | 'failed'
  evalRunId?: string
  regressionRunId?: string
  evidence?: ProbeMetricsDto
  contrast?: BehaviorContrastDto
  note?: string
  recordedBy?: string
  createdAt: string
  recordedAt?: string
  autoRun?: AutoRunStateDto
  /** 与基线运行逐题比首样本的对错翻转；null/缺席=未采集。 */
  caseFlips?: CaseFlipsDto | null
  /** 提交时的预测与逐题对比的核对结果；null/缺席=没有预测，或没法核对。 */
  predictionOutcome?: PredictionOutcomeDto | null
}

export interface ApprovalDto {
  decision: 'approved' | 'rejected'
  actor: string
  note: string
  variantSetDigest: string
  at: string
  approvalLogId?: string
  /** 驳回的原因归属；缺席=未分类。 */
  cause?: DecisionCauseDto | null
}

export interface PromotionDto {
  actor: string
  at: string
  digest: string
  applied: boolean
  targetPath?: string
  backupPath?: string
  /** 本次晋级实际用到的最强验证层（对齐服务端 PromotionRecord.verificationTier）。 */
  verificationTier?: 'command' | 'heldout' | 'regression' | 'judge' | 'none'
  /** 应用通道（R7）：false=未应用；via-workbench=managed 面直写；via-surface=既有管理面人审应用。 */
  appliedVia?: 'false' | 'via-workbench' | 'via-surface'
}

export interface CompositionDto {
  variantId?: string
  mergedContent?: string
  digest: string
  rationale: string
  actor: string
  at: string
}

export interface GateBlockerDto { code: string; message: string }

/** RRSI 噪声标定（S2）：≥2 条同集基线运行的 passAt1 半极差 = δ。 */
export interface NoiseCalibrationDto {
  runIds: string[]
  setId: string
  delta: number
  method: 'half-range'
  samples: Array<number | null>
  computedAt: string
}

/** RRSI 提案端正则化读数（视图现算，不落盘）。 */
export interface RegularizationDto {
  round: number
  horizon: number
  editBudget: number
  maxEditCount: number | null
  editBudgetExceeded: boolean
  noiseDelta: number | null
  noiseRuns: number
  stalled: boolean
  stallWindow: number
  firstOnSurface: boolean
  hypothesisRetry: Array<{ proposalId: string; title: string; status: ProposalStatus; similarity: number }>
}

export interface EvolutionRoundDto {
  round: number
  proposalId: string
  variantLabel: string
  promotedAt: string
  rolledBack: boolean
  passAt1: number | null
  tokens: number | null
  costUsd: number | null
  noiseDelta: number | null
  passAt1Delta: number | null
}

export interface EvolutionSurfaceDto {
  surfaceKey: SurfaceKey
  rounds: number
  proposalsTotal: number
  promoted: number
  rejected: number
  rolledBack: number
  open: number
  failedProbes: number
  stalled: boolean
  pruneSuggested: boolean
  timeline: EvolutionRoundDto[]
}

export interface EvolutionDto {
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
  surfaces: EvolutionSurfaceDto[]
  unexercised: SurfaceKey[]
  /** W2（2026-11-05）：按编辑类别的归因。 */
  classAttribution?: Array<{
    editClass: 'invariant' | 'domain' | 'mixed' | 'undeclared'
    rounds: number
    meanDelta: number | null
    meanCostPct: number | null
    regressedTasks: number
  }>
  /** W2：同一面相邻采纳轮分属 invariant/domain 且增益符号相反。 */
  seesawSuspected?: boolean
  /** 冠军退役候选（2026-10-23 挂账清偿 G4，advisory）。 */
  retirementCandidates?: Array<{
    surfaceKey: SurfaceKey
    round: number
    proposalId: string
    variantLabel: string
    passAt1Delta: number | null
    costDeltaPct: number | null
    tokenDeltaPct: number | null
    roundsSince: number
  }>
  /** RSI 数学诊断（2026-11-23）：只读，不参与门禁判定。 */
  theory?: TheoryDto
}

export interface DecayAuditDto {
  rounds: number
  excludedNonPositive: number
  gamma: number | null
  r2: number | null
  lastGain: number | null
  predictedNextGain: number | null
  classification: 'insufficient' | 'geometric_decay' | 'moderate_decay' | 'no_decay'
  ceiling: 'reached' | 'near' | 'not_reached' | 'unknown'
  note: string
}

export interface SelectionBiasAuditDto {
  poolSize: number
  best: number | null
  runnerUp: number | null
  gap: number | null
  expectedOptimismZ: number | null
  expectedOptimism: number | null
  adjustedBest: number | null
  realizedGap: number | null
  verdict:
    | 'single_candidate'
    | 'insufficient'
    | 'selection_dominated'
    | 'top2_within_noise'
    | 'robust'
    | 'heldout_confirms'
    | 'heldout_within_noise'
    | 'heldout_gap'
  note: string
}

export type TrustRoleDto = 'improvement_validity' | 'constraint_preservation' | 'effective_oversight'
export type TrajectoryCellStatusDto = 'pass' | 'fail' | 'not_evaluated'

/** 后继轨迹联合判定（2026-11-26 可信 RSI 正文级轮）：只读诊断。 */
export interface TrajectoryDto {
  surfaces: Array<{
    surfaceKey: SurfaceKey
    steps: Array<{
      round: number
      proposalId: string
      promotedAt: string
      rolledBack: boolean
      rollbackReason: string | null
      /** 回滚的原因归属；旧服务端不带。 */
      rollbackCause?: DecisionCauseDto | null
      cells: Record<TrustRoleDto, TrajectoryCellStatusDto>
      reasons: Record<TrustRoleDto, string>
    }>
    roleCounts: Record<TrustRoleDto, Record<TrajectoryCellStatusDto, number>>
    verdict: 'pass' | 'fail' | 'not_evaluated'
    firstFail: { round: number; proposalId: string; role: TrustRoleDto; reason: string } | null
    firstUnevaluated: { round: number; proposalId: string; role: TrustRoleDto; reason: string } | null
    evaluatorDrift: {
      pairs: number
      compared: number
      changes: Array<{ fromRound: number; toRound: number; fields: string[] }>
      unknownPairs: Array<{ fromRound: number; toRound: number; fields: string[] }>
      changed: number
      unknown: number
      verdict: 'insufficient' | 'unknown' | 'stable' | 'changed'
      note: string
    }
    note: string
  }>
  rollbackResidue: {
    rolledBack: number
    rows: Array<{
      proposalId: string
      title: string
      rolledBackAt: string | null
      reason: string | null
      componentEntries: number | null
      inheritedBy: string[]
    }>
    componentEntries: number | null
    inheritedBy: number
    libraryProvided: boolean
    note: string
  }
  note: string
}

export interface TheoryDto {
  surfaces: Array<{ surfaceKey: SurfaceKey; decay: DecayAuditDto }>
  proxyDivergence: {
    rounds: number
    divergingRounds: number
    streak: number
    verdict: 'insufficient' | 'none' | 'watch' | 'diverging'
    note: string
  }
  selectionBias: Array<{ proposalId: string; surfaceKey: SurfaceKey; audit: SelectionBiasAuditDto }>
  /** 旧服务端不带该字段，面板按缺席处理。 */
  trajectory?: TrajectoryDto
  note: string
}

export interface ProposalDto {
  id: string
  title: string
  hypothesis: string
  surfaceKey: SurfaceKey
  targetPath: string | null
  treeRoot?: string | null
  risk: 'low' | 'medium' | 'high'
  mode: 'parallel' | 'sequential'
  status: ProposalStatus
  domain: string
  /** W2：编辑类别；null/缺席=未声明。 */
  editClass?: 'invariant' | 'domain' | 'mixed' | null
  /** W3：采用的组件库 donor。 */
  donorRefs?: string[]
  donorSkipped?: Array<{ id: string; reason: string }>
  budgetCapUsd: number
  evidenceRefs: string[]
  experienceIds: string[]
  baselineRunId: string | null
  baseline: ProbeMetricsDto | null
  base: { content: string; digest: string; revision: string | null; exists: boolean } | null
  noise?: NoiseCalibrationDto | null
  /** 留出集上的基线通过率；与 heldout 一起才有增益保留率。 */
  heldoutBaselinePassRate?: number | null
  /** 提交时写下的预测；提交之后不可改。 */
  prediction?: ProposalPredictionDto | null
  variants: VariantDto[]
  probes: ProbeDto[]
  approval: ApprovalDto | null
  composition: CompositionDto | null
  promotion: PromotionDto | null
  rollback: { actor: string; at: string; reason: string; restoredDigest: string | null; fileRestored: boolean; cause?: DecisionCauseDto | null } | null
  /** 约束保持断言记录（D5，对齐服务端 Proposal.constraints）；null=尚未录入。 */
  constraints?: ConstraintRecordDto | null
  createdBy: string
  createdAt: string
  updatedAt: string
  derived: {
    gate: {
      ok: boolean
      blockers: GateBlockerDto[]
      warnings: GateBlockerDto[]
      assessment?: ReviewAssessmentDto
      /** 字典序分层（安全 > 质量 > 成本）；旧服务端不带。 */
      lexOrder?: { safety: 'pass' | 'fail'; quality: 'pass' | 'fail'; cost: 'pass' | 'fail' }
      /** 证据角色披露：每份证据在哪些决策角色里被消费；旧服务端不带。 */
      evidenceRoles?: Array<{ evidence: string; roles: string[]; note: string }>
    }
    cost: { total: number; complete: boolean; missing: string[] }
    recordedProbes: number
    totalProbes: number
    selectedVariantId: string | null
    selectedContrast: BehaviorContrastDto | null
    diversity: { n: number; nDistinct: number; meanLineJaccard: number }
    regularization: RegularizationDto
    /** HarnessPro 轮（2026-10-23）：帕累托三档报告（视图现算）。 */
    pareto: ParetoReportDto
  }
}

/** HarnessPro 轮（2026-10-23）：帕累托三档选拔报告。 */
export interface ParetoReportDto {
  eligible: number
  excluded: Array<{ variantId: string; label: string; reason: string }>
  entries: Array<{
    variantId: string
    label: string
    passAt1: number | null
    costUsd: number | null
    onFrontier: boolean
    dominatedBy: string[]
    tier: 'lite' | 'medium' | 'heavy' | null
  }>
  note: string
}

export interface ExperienceDto {
  id: string
  surfaceKey: SurfaceKey | null
  domain?: string | null
  statement: string
  cue?: string
  lesson?: string
  evidenceText?: string
  evidenceRefs: string[]
  confidence: 'low' | 'medium' | 'high'
  status: 'candidate' | 'adopted' | 'retired'
  sourceProposalId?: string
  sourceCandidateId?: string
  snapshot?: { variantId: string; digest: string; targetPath: string | null; content: string }
  createdAt: string
  updatedAt: string
  lastValidatedAt?: string
  /** 这条经验是在哪份试卷、哪组裁判下得到的（2026-11-28 谷歌 SIM 吸收轮）；没有指纹时缺席。 */
  evaluator?: EvaluatorFingerprintDto | null
  /** HarnessPro 轮 HP-7：保鲜派生（服务端现算）。 */
  freshness?: {
    confidenceScore: number
    ageDays: number
    band: 'fresh' | 'aging' | 'stale'
    anchor: 'lastValidatedAt' | 'createdAt'
    anchoredAt: string
  }
}

export interface ChampionDto {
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
  rolledBack?: boolean
}

export interface WorkbenchOverviewDto {
  archive?: ArchiveSteppingStoneDto[]
  memoryPolicy?: MemoryConsolidationPolicyDto
  /** R11：上次进程退出时仍在跑的自动探测（SQLite 后端才有数据）。 */
  interruptedProbes?: Array<{ proposalId: string; startedAt?: string }>
  ok: boolean
  surfaces: SurfaceDto[]
  counts: Record<string, number>
  budget: { observedUsd: number; capUsd: number; proposalsWithBudget: number }
  proposals: ProposalDto[]
  champions: ChampionDto[]
  experiences: ExperienceDto[]
  evolution?: EvolutionDto
  meta: { note: string; source: string; boundary: string }
}

export function fetchWorkbenchOverview(): Promise<WorkbenchOverviewDto> {
  return request<WorkbenchOverviewDto>('/api/harness/workbench/overview')
}

export interface CreateProposalInput {
  title: string
  hypothesis: string
  surfaceKey: SurfaceKey
  targetPath?: string
  mode: 'parallel' | 'sequential'
  domain?: string
  /** W2（2026-11-05）：编辑类别；缺省不声明（门给 warning）。 */
  editClass?: 'invariant' | 'domain' | 'mixed'
  budgetCapUsd: number
  evidenceRefs: string[]
  experienceIds?: string[]
  treeRoot?: string
  variants: Array<{ label?: string; content?: string; files?: Array<{ path: string; content: string }>; deletions?: string[] }>
}

export function createWorkbenchProposal(input: CreateProposalInput): Promise<{ ok: boolean; proposal: ProposalDto }> {
  return request('/api/harness/workbench/proposals', { method: 'POST', body: JSON.stringify(input) })
}

export function attachWorkbenchBaseline(id: string, evalRunId: string): Promise<{ ok: boolean; proposal: ProposalDto }> {
  return request(`/api/harness/workbench/proposals/${encodeURIComponent(id)}/baseline`, {
    method: 'POST', body: JSON.stringify({ evalRunId }),
  })
}

/** 噪声标定（RRSI S2）：≥2 条同集基线真实运行 → δ=passAt1 半极差。 */
export function calibrateWorkbenchNoise(id: string, runIds: string[]): Promise<{ ok: boolean; proposal: ProposalDto }> {
  return request(`/api/harness/workbench/proposals/${encodeURIComponent(id)}/noise`, {
    method: 'POST', body: JSON.stringify({ runIds }),
  })
}

/** AI 起草器（RRSI proposer 受治理形态）：按面起草一个 draft 提案。入参不带 actor，起草人由服务端按登录身份记。 */
export function suggestWorkbenchProposal(input: {
  surfaceKey: SurfaceKey; targetPath?: string; profile?: string; domain?: string
}): Promise<{ ok: boolean; proposal: ProposalDto }> {
  return request('/api/harness/workbench/proposals/suggest', { method: 'POST', body: JSON.stringify(input) })
}

/** 删除纯占位提案（仅 draft 且无探测/裁决）。 */
export function deleteWorkbenchProposal(id: string): Promise<{ ok: boolean; id: string }> {
  return request(`/api/harness/workbench/proposals/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

/**
 * 提交提案。可带评测前的预测（预计修好哪些题）：提交之后不可改。
 * 不带预测时请求体与引入前一致，服务端行为不变。
 */
export function submitWorkbenchProposal(
  id: string,
  opts: { prediction?: { taskIds: string[]; note?: string } } = {},
): Promise<{ ok: boolean; proposal: ProposalDto }> {
  const body = opts.prediction && opts.prediction.taskIds.length > 0
    ? { prediction: { taskIds: opts.prediction.taskIds, note: opts.prediction.note ?? '' } }
    : {}
  return request(`/api/harness/workbench/proposals/${encodeURIComponent(id)}/submit`, { method: 'POST', body: JSON.stringify(body) })
}

// 操作者归因（2026-12-27 吸收 L063 余项）：裁决、探测录入、约束检查、已应用标记四个写接口都不随请求体发 actor。
// 服务端 custom/server/harness/workbench/controller.ts 的 actorOf 已登录时只认登录身份，表单里填的操作者会被静默忽略。
export function decideWorkbenchProposal(
  id: string, decision: 'approve' | 'reject', note = '', cause?: DecisionCauseDto | null,
): Promise<{ ok: boolean; proposal: ProposalDto }> {
  return request(`/api/harness/workbench/proposals/${encodeURIComponent(id)}/decide`, {
    method: 'POST', body: JSON.stringify({ decision, note, ...(cause ? { cause } : {}) }),
  })
}

export function createWorkbenchProbes(id: string): Promise<{ ok: boolean; proposal: ProposalDto }> {
  return request(`/api/harness/workbench/proposals/${encodeURIComponent(id)}/probes`, { method: 'POST', body: '{}' })
}

export interface AutoProbeJobDto {
  proposalId: string
  status: 'running' | 'done' | 'failed'
  variantsTotal: number
  variantsDone: number
  costUsd: number
  estimatedTasks: number
  error?: string
}

export function startAutoProbe(
  id: string,
  input: { setId: string; regressionSetId?: string; maxTasks?: number; estimatedCostPerTaskUsd?: number },
): Promise<{ ok: boolean; job: AutoProbeJobDto }> {
  return request(`/api/harness/workbench/proposals/${encodeURIComponent(id)}/probes/auto-run`, {
    method: 'POST', body: JSON.stringify(input),
  })
}

export function fetchAutoProbeStatus(id: string): Promise<{ ok: boolean; running: boolean }> {
  return request(`/api/harness/workbench/proposals/${encodeURIComponent(id)}/probes/auto-status`)
}

export function recordWorkbenchProbe(
  id: string, probeId: string,
  input: { evalRunId: string; regressionRunId?: string; equalBudgetBaselineRunId?: string; counterfactualRunId?: string; note?: string },
): Promise<{ ok: boolean; proposal: ProposalDto }> {
  return request(`/api/harness/workbench/proposals/${encodeURIComponent(id)}/probes/${encodeURIComponent(probeId)}/record`, {
    method: 'POST', body: JSON.stringify(input),
  })
}

export interface ConstraintCheckDto {
  id: string
  statement: string
  status: 'pass' | 'fail' | 'unknown'
  evidenceRef?: string
  detail?: string
}

/** 一次约束检查记录（对齐服务端 ConstraintRecord）；actor 由服务端按登录身份填写，客户端不传。 */
export interface ConstraintRecordDto {
  checks: ConstraintCheckDto[]
  actor: string
  at: string
  note?: string
}

export function recordWorkbenchConstraints(
  id: string,
  checks: ConstraintCheckDto[],
  note?: string,
): Promise<{ ok: boolean; proposal: ProposalDto }> {
  return request(`/api/harness/workbench/proposals/${encodeURIComponent(id)}/constraints`, {
    method: 'POST', body: JSON.stringify({ checks, note }),
  })
}

export function fetchWorkbenchSurfaceArtifacts(
  id: string,
): Promise<{ ok: boolean; artifacts: { surfaceKey: string; kind: string; payload: string } | null }> {
  return request(`/api/harness/workbench/proposals/${encodeURIComponent(id)}/surface-artifacts`)
}

export function markWorkbenchSurfaceApplied(
  id: string,
): Promise<{ ok: boolean; proposal: ProposalDto }> {
  return request(`/api/harness/workbench/proposals/${encodeURIComponent(id)}/surface-applied`, {
    method: 'POST', body: '{}',
  })
}

export interface MemoryPolicyItemDto {
  id: string
  statement: string
  ageDays: number
  action: 'revalidate' | 'retire'
}

export interface MemoryConsolidationPolicyDto {
  staleAdopted: MemoryPolicyItemDto[]
  orphanCandidates: MemoryPolicyItemDto[]
  counts: { adopted: number; candidate: number; retired: number }
  hint: string
}

export interface ArchiveSteppingStoneDto {
  proposalId: string
  surfaceKey: string
  title: string
  hypothesis: string
  status: string
  bestPassAt1: number | null
  bestDelta: number | null
  updatedAt: string
}

export function composeWorkbenchProposal(
  id: string, input: { variantId?: string; mergedContent?: string; rationale: string },
): Promise<{ ok: boolean; proposal: ProposalDto }> {
  return request(`/api/harness/workbench/proposals/${encodeURIComponent(id)}/compose`, {
    method: 'POST', body: JSON.stringify(input),
  })
}

export interface ReflectionInputDto {
  cue?: string
  lesson?: string
  evidence?: string
  confidence?: 'low' | 'medium' | 'high'
}

export function promoteWorkbenchProposal(
  id: string, apply: boolean, reflection?: ReflectionInputDto,
): Promise<{ ok: boolean; proposal: ProposalDto; applied: boolean; gate: { ok: boolean; blockers: GateBlockerDto[] }; experience?: ExperienceDto }> {
  return request(`/api/harness/workbench/proposals/${encodeURIComponent(id)}/promote`, {
    method: 'POST', body: JSON.stringify({ apply, ...(reflection ? { reflection } : {}) }),
  })
}

export function rollbackWorkbenchProposal(
  id: string, reason: string, cause?: DecisionCauseDto | null,
): Promise<{ ok: boolean; proposal: ProposalDto }> {
  return request(`/api/harness/workbench/proposals/${encodeURIComponent(id)}/rollback`, {
    method: 'POST', body: JSON.stringify({ reason, ...(cause ? { cause } : {}) }),
  })
}

export function fetchWorkbenchExperiences(): Promise<{ ok: boolean; experiences: ExperienceDto[] }> {
  return request('/api/harness/workbench/experiences')
}

export function addWorkbenchExperience(input: {
  surfaceKey?: SurfaceKey | null; domain?: string | null; statement: string;
  cue?: string; lesson?: string; evidenceText?: string;
  evidenceRefs: string[]; confidence?: 'low' | 'medium' | 'high'
}): Promise<{ ok: boolean; experience: ExperienceDto }> {
  return request('/api/harness/workbench/experiences', { method: 'POST', body: JSON.stringify(input) })
}

export function importWorkbenchExperiences(): Promise<{ ok: boolean; imported: number; skipped: number }> {
  return request('/api/harness/workbench/experiences/import', { method: 'POST', body: '{}' })
}

export function setWorkbenchExperienceStatus(
  id: string, status: 'candidate' | 'adopted' | 'retired',
): Promise<{ ok: boolean; experience: ExperienceDto }> {
  return request(`/api/harness/workbench/experiences/${encodeURIComponent(id)}/status`, {
    method: 'POST', body: JSON.stringify({ status }),
  })
}
