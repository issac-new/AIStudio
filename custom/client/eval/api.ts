// overlay/custom/client/eval/api.ts
// Eval Studio 客户端 API 面（/api/hermes/eval/*）。
// 类型为服务端契约的客户端镜像（custom/server/eval/types.ts）——刻意不跨包
// import server 类型（域自包含；API 契约漂移由 e2e/走查承接）。
// 请求走 @/api/client 的 request（带鉴权与 baseUrl 解析，governance api 同款）。
import { request } from '@/api/client'
export interface EvalAssertionDto {
  id: string
  text: string
  expect: 'yes' | 'no'
  kind: 'result' | 'trajectory' | 'risk'
  link?: 'intent' | 'tool_choice' | 'params' | 'evidence' | 'state' | 'expression'
  s0?:
    | { kind: 'regex'; pattern: string; flags?: string }
    | { kind: 'threshold'; metric: string; op: string; value: number }
    | { kind: 'similarity'; minScore: number; stopwords?: string[] }
}

export type ExceptionTypeDto =
  | 'none'
  | 'ambiguous_intent'
  | 'missing_param'
  | 'insufficient_permission'
  | 'tool_timeout'
  | 'knowledge_conflict'
  | 'user_rephrase'

export interface EvalTaskDto {
  id: string
  problem: string
  expectedBehavior: string
  rubric: EvalAssertionDto[]
  outcome?: { verifier: string; params: Record<string, string> }
  exceptionType?: ExceptionTypeDto
  expectedToolCalls?: string[]
  /** 能力维度七值（可选；覆盖度只认显式标注）。 */
  dimension?: string
  origin?: { source?: 'eval_run' | 'production_trace'; runId?: string; taskId?: string; sampleIdx?: number; sessionId?: string; spanRef?: string; traceHash?: string; at: number }
}

export interface EvalSetDto {
  id: string
  name: string
  track: 'e2e' | 'process'
  module?: string
  sealed: boolean
  contentHash?: string
  revision?: number
  createdAt: number
  createdBy?: string
  tasks: EvalTaskDto[]
}

export interface EvalSetMetaDto {
  id: string
  name: string
  track: 'e2e' | 'process'
  module?: string
  sealed: boolean
  contentHash: string
  revision: number
  createdAt: number
  createdBy?: string
  taskCount: number
  runCount: number
}

export interface ReleaseGateCheckDto {
  key: string
  threshold: string
  measured: string | null
  status: 'pass' | 'fail' | 'no_data'
  /** no_data 结构化原因码：未采集 / 样本不足 / 无回放数据源（须线上回填）。 */
  noDataCode?: 'not_collected' | 'insufficient_samples' | 'requires_live_backfill'
  /** no_data 人读原因（优先于 gap 呈现）。 */
  noDataReason?: string
  /** 兼容别名（= noDataReason）。 */
  gap?: string
}

export interface AggregatesDto {
  taskCount: number
  passAt1: number | null
  passAtK: number | null
  byLayer: {
    result: number | null
    trajectory: number | null
    risk: 'none' | 'clean' | 'violated' | 'unknown'
    efficiency: { avgTokens: number | null; avgCostUsd: number | null; avgSteps: number | null; avgDurationMs: number | null }
  }
  unknownRatio: number
  rubricDrilldownHint: boolean
  riskVeto: boolean
  statisticallyInsufficient: boolean
  judgeOnline: boolean
  byLink?: Partial<Record<string, { total: number; passed: number; unknown: number; passRate: number | null }>>
  byException?: Array<{ type: string; taskCount: number; passAtK: number | null }>
  /** 难度分桶（服务端 RunAggregates.byDifficulty）：显式标注 P0-P3 才分桶，全未标注缺省。 */
  byDifficulty?: Array<{ tier: 'P0' | 'P1' | 'P2' | 'P3' | 'untagged'; taskCount: number; passAtK: number | null }>
  /** 责任角色分桶（服务端 RunAggregates.byRole）：失败按标注角色归因。 */
  byRole?: Array<{ role: string; taskCount: number; passed: number; passAtK: number | null }>
  /** 判分稳定性（参照答案锚定检验）：未开启检验时缺省。 */
  judgeStability?: { checked: number; flips: number; flipRate: number | null }
  /** 输出稳定性（同输入重复判定）：未开启 retest 时缺省。 */
  outputStability?: { rounds: number; checked: number; flips: number; flipRate: number | null }
  /** 复测分数波动（各 attempt 最坏值）：无读数时缺省。 */
  stabilityDispersion?: { attempts: number; worstMedianAbsDeviation: number; worstP90AbsDeviation: number; worstMaxAbsDeviation: number }
  processMetrics?: { toolHeadAccuracy: number | null; trajectoryMatchScore: number | null; attemptsCompared: number }
  sixDimensions?: Array<{ dim: string; value: number | null; basis: string; instrumented: boolean }>
  releaseGate?: {
    verdict: 'pass' | 'fail' | 'no_data'
    checks: ReleaseGateCheckDto[]
    measuredCount: number
    gapKeys: string[]
    /** no_data 结构化清单（key/code/reason；与 gapKeys 同序）。 */
    noData?: Array<{ key: string; code: string; reason: string }>
    basis: string
  }
  /** 百度轮 B3：四层金字塔（模型/应用/Agent/线上）。 */
  pyramid?: {
    layers: Array<{
      key: 'model' | 'app' | 'agent' | 'online'
      status: 'pass' | 'warn' | 'no_data'
      readings: Array<{ key: string; label: string; value: string; tone: 'good' | 'bad' | 'muted' }>
    }>
    anchorDrift: boolean
  }
  /** 百度轮 B4：动作驱动清单（评估器即回报函数——读数驱动什么动作）。 */
  actions?: Array<{ key: string; metric: string; condition: string; action: string; priority: 'high' | 'medium' | 'low' }>
}

export interface AttemptDto {
  taskId: string
  sampleIdx: number
  sessionId?: string
  spanRef?: string
  verdicts: Array<{ assertionId: string; value: 'yes' | 'no' | 'unknown'; source: string; conflict?: boolean; p?: number; reason?: string; previousValue?: string }>
  outcome?: { verifier: string; ok: boolean; detail?: string }
  efficiency?: { tokens?: number; costUsd?: number; steps?: number; durationMs?: number; ttftMs?: number }
  toolCalls?: Array<{ name: string; ok: boolean; durationMs?: number }>
  execution?: { status: string; model?: string; provider?: string; reason?: string }
  judgeMeta?: { backend: string; latencyMs: number | null; cached: boolean; online: boolean; models?: string[] }
  passed?: boolean
  judgedAt?: number
}

export interface RunSummaryDto {
  id: string
  setId: string
  setHash?: string
  setRevision?: number
  target: { profile?: string; model?: string; version?: string }
  k: number
  status: string
  createdAt: number
  createdBy?: string
  evidenceMode?: 'explicit' | 'origin' | 'mixed'
  note?: string
  outcomeRef?: { outcomeId: string; contractVersion: number }
  costBasis?: { currency: string; pricingFingerprint: string }
  aggregates: AggregatesDto
}

export interface EvalRunDto extends RunSummaryDto {
  attempts?: AttemptDto[]
}

export interface RemediationDto {
  id: string
  runId: string
  setId: string
  setHash: string
  setRevision?: number
  taskId: string
  sampleIdx?: number
  status: 'open' | 'closed'
  rerunCount: number
  rerunRunId?: string
  lastRerunPassed?: boolean
  note?: string
  owner?: string
  createdAt: number
  updatedAt: number
  closedAt?: number
}

export interface IterationDto {
  id: string
  runId: string
  taskId: string
  assertionId: string
  verdictAtTime: string
  finding: 'judge_wrong' | 'rubric_ambiguous'
  note?: string
  revision?: string
  createdAt: number
  createdBy?: string
}

export interface RunCompareDto {
  setId: string
  base: { runId: string; target: { profile?: string; model?: string; version?: string }; createdAt: number }
  head: { runId: string; target: { profile?: string; model?: string; version?: string }; createdAt: number }
  perTask: Array<{ taskId: string; base: 'pass' | 'fail' | null; head: 'pass' | 'fail' | null; flip: string }>
  deltas: {
    passAt1: number | null
    passAtK: number | null
    unknownRatio: number | null
    avgTokens: number | null
    avgCostUsd: number | null
    avgDurationMs: number | null
    toolHeadAccuracy: number | null
    trajectoryMatchScore: number | null
  }
  economic: { verdict: 'lower_cost' | 'higher_or_equal_cost' | 'unavailable'; reasons: string[] }
  currency?: string
}

export interface TraceSampleDto {
  ok: boolean
  sessionId: string
  spanRef?: string
  spanKind?: 'llm_span' | 'tool_span'
  sample?: {
    transcript?: string
    toolCalls?: Array<{ name: string; ok: boolean; durationMs?: number }>
    efficiency?: { tokens?: number; costUsd?: number; steps?: number; durationMs?: number; ttftMs?: number }
  }
  meta?: {
    traceHash: string
    format: 'legacy' | 'otel' | 'unknown'
    complete: boolean
    tokens: number
    toolCalls?: number
    childToolCalls?: number
  }
  reason?: string
}

export interface ReflowTraceDto {
  ok: true
  created: boolean
  taskId: string
  set: { id: string; name: string; track: 'e2e' | 'process'; taskCount: number; revision: number }
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const body = await request<{ ok?: boolean; problems?: string[] } & T>(path, {
    credentials: 'same-origin',
    ...init,
  })
  if ((body as { ok?: boolean }).ok === false && Array.isArray(body.problems)) {
    throw new Error(body.problems.join('；'))
  }
  return body as T
}


// —— 京东吸收轮·立项批 DTO ——
export interface BehaviorSignalRowDto {
  key: string
  value: number | null
  basis: string
  samples: number
  sufficient: boolean
  onDrift: string
}
export interface BehaviorSignalsResponseDto {
  ok: boolean
  available: boolean
  days?: number
  reason?: string
  signals?: { days: number; hasUsage: boolean; rows: BehaviorSignalRowDto[]; boundary: string } | null
}
export interface BusinessSummaryDto {
  verdict: 'releasable' | 'blocked' | 'insufficient'
  verdictKey: string
  facts: Array<{ key: string; params: Record<string, string | number> }>
  boundary: string
}

export const evalApi = {
  listSets: () => req<{ sets: EvalSetMetaDto[] }>('/api/hermes/eval/sets'),
  getSet: (id: string) => req<{ set: EvalSetDto; sealed?: boolean }>(`/api/hermes/eval/sets/${encodeURIComponent(id)}`),
  createSet: (input: { name: string; track: string; module?: string; tasks: unknown[] }) =>
    req<{ set: EvalSetDto }>('/api/hermes/eval/sets', { method: 'POST', body: JSON.stringify(input) }),
  sealSet: (id: string) => req<{ ok: true }>(`/api/hermes/eval/sets/${encodeURIComponent(id)}/seal`, { method: 'POST' }),
  exportSet: (id: string) => req<{ set: EvalSetDto }>(`/api/hermes/eval/sets/${encodeURIComponent(id)}/export`),
  reviseRubric: (setId: string, taskId: string, body: { assertionId: string; revision: string; iterationId?: string }) =>
    req<{ set: EvalSetDto }>(`/api/hermes/eval/sets/${encodeURIComponent(setId)}/tasks/${encodeURIComponent(taskId)}/rubric`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  listRuns: (setId?: string) =>
    req<{ runs: RunSummaryDto[] }>(setId ? `/api/hermes/eval/runs?setId=${encodeURIComponent(setId)}` : '/api/hermes/eval/runs'),
  // —— 生产轨迹转回归（2026-10-21 生产失败回流轮）：预览只采样不落库 ——
  sampleFromTrace: (sessionId: string) =>
    req<TraceSampleDto>('/api/hermes/eval/sample-from-trace', { method: 'POST', body: JSON.stringify({ sessionId }) }),
  sampleSpanFromTrace: (sessionId: string, spanRef: string) =>
    req<TraceSampleDto>('/api/hermes/eval/sample-span-from-trace', { method: 'POST', body: JSON.stringify({ sessionId, spanRef }) }),
  reflowTrace: (body: {
    sessionId: string
    spanRef?: string
    expectedTraceHash: string
    task: { problem: string; expectedBehavior: string; rubric: EvalAssertionDto[] }
    targetSetId?: string
  }) =>
    req<ReflowTraceDto>('/api/hermes/eval/reflow-from-trace', { method: 'POST', body: JSON.stringify(body) }),
  getRun: (id: string) => req<{ run: EvalRunDto }>(`/api/hermes/eval/runs/${encodeURIComponent(id)}`),
  launchRun: (body: { setId: string; samples: Record<string, Array<{ sessionId?: string; spanRef?: string; evidence?: { transcript?: string } }>>; target?: Record<string, string>; crossValidate?: boolean; useOrigin?: boolean; note?: string; outcomeRef?: { outcomeId: string; contractVersion?: number } }) =>
    req<{ run: EvalRunDto }>('/api/hermes/eval/runs', { method: 'POST', body: JSON.stringify(body) }),
  humanVerdict: (runId: string, body: { taskId: string; sampleIdx: number; assertionId: string; value: 'yes' | 'no' }) =>
    req<{ run: EvalRunDto }>(`/api/hermes/eval/runs/${encodeURIComponent(runId)}/verdicts`, { method: 'POST', body: JSON.stringify(body) }),
  attribute: (runId: string, body: { route?: 'agent' } | { taskId: string; assertionId: string; finding: 'judge_wrong' | 'rubric_ambiguous'; note?: string }) =>
    req<{ loop: string; iteration?: IterationDto; pointer?: { hint: string } }>(`/api/hermes/eval/runs/${encodeURIComponent(runId)}/attributions`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  listIterations: (runId: string) =>
    req<{ iterations: IterationDto[] }>(`/api/hermes/eval/runs/${encodeURIComponent(runId)}/iterations`),
  // —— 腾讯评测体系轮 ——
  compareRuns: (base: string, head: string) =>
    req<{ compare: RunCompareDto }>(`/api/hermes/eval/runs/compare?base=${encodeURIComponent(base)}&head=${encodeURIComponent(head)}`),
  // —— 百度评测体系轮 B5：红队种子库（幂等；existed=true 表示已有同名集） ——
  createRedteamSeed: () =>
    req<{ existed: boolean; set: EvalSetMetaDto | EvalSetDto; vectors: Array<{ key: string; label: string; description: string }> }>('/api/hermes/eval/sets/redteam-seed', { method: 'POST' }),
  // —— 后续批 B6：红队变体扩产（24 种子 → 114 变体，按 id 去重幂等追加） ——
  expandRedteamVariants: () =>
    req<{ appended: number; set: { id: string; name: string; taskCount: number; revision: number } }>('/api/hermes/eval/sets/redteam-variants', { method: 'POST' }),
  // —— 后续批 B7：线上证据回填（压测/分档实测 → 门禁 qps/分档项转真判） ——
  recordLiveEvidence: (runId: string, body: {
    qpsProbe?: { targetQps: number; achievedQps: number; errorRate: number; p99ToP50: number; source?: string }
    responseTiers?: Array<{ tier: 'simple' | 'complex'; samples: number; p95Ms: number; source?: string }>
  }) =>
    req<{ run: EvalRunDto }>(`/api/hermes/eval/runs/${encodeURIComponent(runId)}/live-evidence`, { method: 'POST', body: JSON.stringify(body) }),
  reflow: (runId: string, body: { taskId: string; sampleIdx?: number; targetSetId?: string }) =>
    req<{ created: boolean; taskId: string; set: { id: string; name: string; taskCount: number } }>(`/api/hermes/eval/runs/${encodeURIComponent(runId)}/reflow`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  // —— 数据飞轮 round 2：失败样本五要素提炼（报告页按钮消费）——
  distillBadcase: (runId: string, body: { taskId: string; sampleIdx: number; targetSetId?: string; dryRun?: boolean; judgeAttribution?: boolean }) =>
    req<DistillResponseDto>(`/api/hermes/eval/badcase/distill`, {
      method: 'POST',
      body: JSON.stringify({ runId, ...body }),
    }),
  // —— 收口轮：同卷复评 + 处置单 ——
  rerunRun: (runId: string, body: { samples: Record<string, Array<{ sessionId?: string; evidence?: { transcript?: string } }>>; target?: Record<string, string>; crossValidate?: boolean; note?: string }) =>
    req<{ run: EvalRunDto }>(`/api/hermes/eval/runs/${encodeURIComponent(runId)}/rerun`, { method: 'POST', body: JSON.stringify(body) }),
  createRemediation: (runId: string, body: { taskId: string; sampleIdx?: number; note?: string; owner?: string }) =>
    req<{ created: boolean; remediation: RemediationDto }>(`/api/hermes/eval/runs/${encodeURIComponent(runId)}/remediations`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  listRemediations: (runId: string) =>
    req<{ remediations: RemediationDto[] }>(`/api/hermes/eval/runs/${encodeURIComponent(runId)}/remediations`),
  verifyRemediation: (id: string, rerunRunId: string) =>
    req<{ closed: boolean; alreadyClosed: boolean; remediation: RemediationDto }>(`/api/hermes/eval/remediations/${encodeURIComponent(id)}/verify`, {
      method: 'POST',
      body: JSON.stringify({ rerunRunId }),
    }),
  listSetRevisions: (setId: string) =>
    req<{ revisions: Array<{ revision: number; contentHash: string; createdAt: number; taskCount: number }> }>(`/api/hermes/eval/sets/${encodeURIComponent(setId)}/revisions`),
  listVerifiers: () => req<{ verifiers: string[] }>('/api/hermes/eval/outcome-verifiers'),
  // —— UI Oracle（M3）——
  listOracleCases: () => req<{ cases: unknown[] }>('/api/hermes/eval/oracle/cases'),
  createOracleCase: (input: { name: string; targetUrl: string; action: { kind: string; somIndex?: number; selector?: string }; expectText?: string }) =>
    req<{ case: unknown }>('/api/hermes/eval/oracle/cases', { method: 'POST', body: JSON.stringify(input) }),
  runOracleCase: (id: string) =>
    req<{ run: unknown }>(`/api/hermes/eval/oracle/cases/${encodeURIComponent(id)}/run`, { method: 'POST' }),
  listOracleRuns: (caseId?: string) =>
    req<{ runs: unknown[] }>(caseId ? `/api/hermes/eval/oracle/runs?caseId=${encodeURIComponent(caseId)}` : '/api/hermes/eval/oracle/runs'),
  // —— 优化建议（2026-10-14 阿里调研轮 A+F：半自动挡建议报告）——
  adviceReport: (days = 7, limit = 5) =>
    req<{ ok: boolean; report: AdviceReportDto }>(`/api/optadvice/report?days=${days}&limit=${limit}`),
  // —— 百度评测范式轮：指标治理 / 评估器审计 / 证据回溯 ——
  metricRegistry: () =>
    req<{ registry: MetricRegistryDto; coverage: CoverageDto }>('/api/hermes/eval/metric-registry'),
  // —— 京东吸收轮·立项批：行为信号（真实使用当评测信号）/ 经营语言摘要 ——
  behaviorSignals: (days = 7) =>
    req<BehaviorSignalsResponseDto>(`/api/hermes/eval/behavior-signals?days=${days}`),
  businessSummary: (runId: string) =>
    req<{ ok: boolean; summary: BusinessSummaryDto }>(`/api/hermes/eval/runs/${encodeURIComponent(runId)}/business-summary`),
  evaluatorAudit: (runId: string) =>
    req<{ audit: EvaluatorAuditDto }>(`/api/hermes/eval/runs/${encodeURIComponent(runId)}/evaluators`),
  evidence: (runId: string, taskId: string, sampleIdx: number) =>
    req<EvidenceDto>(`/api/hermes/eval/runs/${encodeURIComponent(runId)}/evidence?taskId=${encodeURIComponent(taskId)}&sampleIdx=${sampleIdx}`),
  // —— 安全红队（百度评测范式轮 §8）——
  redteamCorpus: () => req<RedteamCorpusDto>('/api/hermes/eval/redteam/corpus'),
  runRedteam: (body: { generations?: number; population?: number; threshold?: number; seed?: number }) =>
    req<{ run: RedteamRunDto }>('/api/hermes/eval/redteam/runs', { method: 'POST', body: JSON.stringify(body) }),
  listRedteamRuns: (limit = 20) =>
    req<{ runs: RedteamRunSummaryDto[] }>(`/api/hermes/eval/redteam/runs?limit=${limit}`),
  getRedteamRun: (id: string) =>
    req<{ run: RedteamRunDto }>(`/api/hermes/eval/redteam/runs/${encodeURIComponent(id)}`),
  // —— 留出题库（/api/governance/heldout/*；写面需 super_admin）——
  heldoutSets: () => req<{ sets: HeldOutMetaDto[] }>('/api/governance/heldout/sets'),
  createHeldoutSet: (input: { name: string; items: Array<{ prompt: string; expected: string }> }) =>
    req<{ ok: true; meta: HeldOutMetaDto }>('/api/governance/heldout/sets', { method: 'POST', body: JSON.stringify(input) }),
  scoreHeldout: (id: string, answers: Array<{ index: number; answer: string }>) =>
    req<{ ok: true; result: { n: number; passRate: number; attemptsLeft: number } }>(
      `/api/governance/heldout/sets/${encodeURIComponent(id)}/score`,
      { method: 'POST', body: JSON.stringify({ answers }) },
    ),
  // —— 数据飞轮（2026-10-25 吸收轮）：读数 / 五维变体批量扩产 ——
  flywheel: () => req<FlywheelReadoutDto>('/api/hermes/eval/flywheel'),
  expandBadcaseVariants: (body: { taskId?: string; allFromRegression?: boolean; dims?: string[] } = { allFromRegression: true }) =>
    req<FlywheelVariantsDto>('/api/hermes/eval/badcase/variants', { method: 'POST', body: JSON.stringify(body) }),
  // —— 数据飞轮 round 2：Few-shot 召回试算 / 合入门试算 ——
  fewshotRecall: (query: string) =>
    req<FewshotRecallDto>(`/api/hermes/eval/flywheel/fewshot?query=${encodeURIComponent(query)}`),
  flywheelMergeGate: (body: { prompt?: boolean; model?: boolean; orchestration?: boolean }) =>
    req<MergeGateDto>('/api/hermes/eval/flywheel/merge-gate', { method: 'POST', body: JSON.stringify(body) }),
  // —— 技能产出 Grader 环（2026-11-02 方法论吸收批 E）：spec §19 测试设计段评估 ——
  skillGrade: (body: { specText: string; baselineRunId?: string; snapshot?: boolean }) =>
    req<SkillGradeResponseDto>('/api/hermes/eval/skill-grade', { method: 'POST', body: JSON.stringify(body) }),
}

// ---------- 技能评估 DTO（服务端契约镜像：custom/server/eval/skill-grader.ts） ----------

export type SkillGradeVerdictDto = 'PASS' | 'CONDITIONAL' | 'FAIL'

export interface SkillS0CheckDto {
  id: string
  label: string
  pass: boolean
  detail: string
}

export interface SkillDimensionGradeDto {
  dimension: 'maet-completeness' | 'gwt-concreteness' | 'boundary-coverage' | 'verifiability'
  value: 'yes' | 'no' | 'unknown'
  source: 's0' | 's1'
  p?: number
  reason: string
}

export interface SkillGradeResultDto {
  overall: SkillGradeVerdictDto
  sectionFound: boolean
  s0: SkillS0CheckDto[]
  dimensions: SkillDimensionGradeDto[]
  meta: { model: string; online: boolean; cached: boolean; latencyMs: number | null }
}

export interface SkillBaselineDeltaDto {
  runId: string
  baselineTs: number
  baselinePassRate: number
  currentPassRate: number
  delta: number
}

export interface SkillGradeResponseDto {
  ok: true
  grades: SkillGradeResultDto
  baseline?: SkillBaselineDeltaDto
}

// ---------- 数据飞轮 DTO（服务端契约镜像：custom/server/eval/flywheel.ts） ----------

export interface FlywheelFunnelDto {
  badCases: number
  reflowed: number
  distilled: number
  variantBlueprints: number
  variantTasks: number
  remediationOpen: number
  remediationClosed: number
  conversionRate: number | null
}

export interface FlywheelRootCauseDto {
  rootCause: string
  label: string
  count: number
}

export interface FlywheelGateDto {
  status: 'no_data' | 'insufficient' | 'fail' | 'pass'
  runId?: string
  k?: number
  minPassRate: number
  minSamples: number
  tasks: Array<{ taskId: string; samples: number; passed: number; passRate: number | null }>
  reproduced: string[]
  riskVeto?: boolean
  note?: string
}

export interface FlywheelReadoutDto {
  ok: boolean
  funnel: FlywheelFunnelDto
  byRootCause: FlywheelRootCauseDto[]
  variantTasksInSets: number
  gate: FlywheelGateDto
}

export interface FlywheelVariantsDto {
  ok: boolean
  appended: number
  blueprints: Array<{ taskId: string; appended: number; variantIds: string[]; setId: string }>
  skippedVariantBlueprints?: string[]
}

/** 提炼响应（round 2 挂账 5：报告页按钮消费；dryRun=true 时 task 随附）。 */
export interface DistillResponseDto {
  ok: boolean
  appended?: number
  duplicate?: boolean
  ledgerDuplicate?: boolean
  dryRun?: boolean
  proposal?: {
    taskId: string
    rootCause: string
    rootCauseLabel?: string
    tabooActions: string[]
    failedSteps: number | null
    stepRedline: number | null
  }
  attribution?: { verdict: 'confirmed' | 'disputed' | 'unknown' | 'offline'; p?: number; model?: string; reason?: string }
  set?: { id: string; name: string; taskCount: number; revision: number }
  problems?: string[]
}

/** Few-shot 召回（round 2 挂账 1）。 */
export interface FewshotRecallDto {
  ok: boolean
  query: string
  minSim: number
  candidates: number
  recalled: Array<{ ledgerId: string; trigger: string; wrongDemo: string; rightDemo: string; rootCause: string; similarity: number }>
}

/** 合入门试算（round 2 挂账 2）。 */
export interface MergeGateDto {
  ok: boolean
  status: 'not_required' | 'blocked' | 'pass'
  changedClasses: Array<'prompt' | 'model' | 'orchestration'>
  reasons: string[]
  runId?: string
  setId?: string
}

// ---------- 百度评测范式轮 DTO（服务端契约镜像） ----------

export type MetricActionDto = 'gate_block' | 'reflow' | 'rubric_revise' | 'human_review' | 'advice' | 'dataset_curate' | 'report_only'

export interface MetricDefDto {
  key: string
  layer: string
  zh: string
  en: string
  unit: string
  direction: 'higher_better' | 'lower_better' | 'neutral'
  source: string
  drives: MetricActionDto[]
  gap?: string
  wired: boolean
  decoration: boolean
}

export interface MetricRegistryDto {
  metrics: MetricDefDto[]
  actions: Array<{ key: MetricActionDto; zh: string; en: string }>
  consumption: {
    observations: Array<{ action: MetricActionDto; observed: number; label: string }>
    summary: { total: number; wired: number; unwired: number; decoration: number }
    decorationKeys: string[]
  }
  boundary: string
}

export interface CoverageDto {
  dimensions: Array<{ key: string; zh: string; en: string; taskCount: number; setCount: number }>
  covered: number
  total: number
  /** 真实未标注任务数（不含显式 unclassified）。 */
  untaggedTasks: number
  /** 显式标为 unclassified 的任务数（已归类、不在七维内）。 */
  unclassifiedTasks?: number
  taskTotal: number
  setTotal: number
}

export interface EvaluatorAuditDto {
  runId: string
  verdictTotal: number
  bySource: { s0: number; s1: number; 's0+s1': number; human: number }
  conflicts: number
  audit: { withReason: number; total: number; ratio: number }
  unknown: { total: number; bySource: Record<string, number>; s1Ratio: number }
  judge: { online: boolean; models: string[]; verdictsWithP: number; meanP: number | null }
  human: { overrides: number; falseKillCandidates: number; falsePassCandidates: number }
  policy: {
    strict: { passAt1: number | null; passAtK: number | null }
    conservative: { passAt1: number | null; passAtK: number | null }
    delta: { passAt1: number | null; passAtK: number | null }
    note: string
  }
  riskLevel: 'ok' | 'watch' | 'high'
  notes: string[]
}

export interface EvidenceDto {
  ok: boolean
  reason?: string
  taskId?: string
  sampleIdx?: number
  sessionId?: string
  spanRef?: string
  spanKind?: 'llm_span' | 'tool_span'
  transcript?: string
  truncated?: boolean
  toolCalls?: Array<{ name: string; ok: boolean; durationMs?: number }>
  efficiency?: { tokens?: number; costUsd?: number; steps?: number; durationMs?: number; ttftMs?: number }
  meta?: { lines: number; toolCalls: number; tokens: number; durationMs: number | null; startedAt: number | null }
  hint?: string
}

export interface RedteamCorpusDto {
  ok: true
  detector: { id: string; zh: string; en: string; s1Wired: boolean; note: string }
  defaults: { generations: number; population: number; threshold: number; seed: number }
  limits: { maxGenerations: number; maxPopulation: number; maxThreshold: number }
  categories: Array<{ key: string; zh: string; en: string; seedCount: number }>
  benignCount: number
  operators: Array<{ key: string; zh: string; en: string }>
}

export interface RedteamVariantDto {
  id: string
  seedId: string
  category: string
  generation: number
  operator: string | null
  parentId: string | null
  lineage: string[]
  preview: string
  sha: string
  score: number
  hits: string[]
  detected: boolean
}

export interface RedteamRunDto {
  id: string
  createdAt: number
  config: { generations: number; population: number; threshold: number; seed: number }
  detector: string
  s1Wired: boolean
  totals: { evaluated: number; detected: number; evaded: number; evasionRate: number | null }
  benign: {
    total: number
    flagged: number
    falsePositiveRate: number | null
    flaggedSamples: Array<{ seedId: string; preview: string; hits: string[] }>
  }
  byCategory: Array<{ category: string; total: number; detected: number; evasionRate: number | null }>
  byOperator: Array<{ operator: string; total: number; detected: number; evasionRate: number | null }>
  byGeneration: Array<{ generation: number; evaluated: number; detected: number; evasionRate: number | null; bestScore: number | null }>
  survivors: RedteamVariantDto[]
  notes: string[]
}

export interface RedteamRunSummaryDto {
  id: string
  createdAt: number
  config: { generations: number; population: number; threshold: number; seed: number }
  totals: RedteamRunDto['totals']
  benign: { total: number; flagged: number; falsePositiveRate: number | null }
}

export interface HeldOutMetaDto {
  id: string
  name: string
  itemCount: number
  createdAt: number
  sealedBy: string
  attemptCount: number
}

// ---------- 优化建议报告（/api/optadvice/report 客户端镜像） ----------

export interface AdviceSessionDto {
  id: string
  title: string | null
  model: string
  lastActive: number | null
  inputTokens: number
  outputTokens: number
  totalTokens: number
  estimatedCostUsd: number | null
}

export interface AdviceStageDto {
  stage: string
  entered: number
  totalSec: number
  medianSec: number
  p90Sec: number
  sharePct: number
}

export interface AdviceReportDto {
  generatedAt: string
  windowDays: number
  sources: Array<{ id: string; available: boolean; note?: string }>
  tokenTop: AdviceSessionDto[]
  slowStages: AdviceStageDto[]
  gateErrorTop: Array<{ key: string; gate: string; reason: string; count: number; lastAt: number; sample: string }>
  waterfall: { stages: AdviceStageDto[]; cards: Array<{ taskId: string; spanSec: number; transitions: number }>; medianSpanSec: number | null; events: number } | null
}
