// overlay/custom/client/governance/api/harness.ts
// 驾驭工程治理面数据面（/api/harness/*，信通院《驾驭工程》报告产品化）。
// 类型与 server harness-controller 四子路由回包逐字段对齐（DTO 即契约）；
// 请求走 @/api/client 的 request（与 governance/changeGov api 同款）。
// 不改 governance.ts（并行会话在改）——本文件独立成面。
import { request } from '@/api/client'

// ---- B1 统一能力目录 ----
export type CapabilitySourceId = 'mcpcatalog' | 'extmarket' | 'registry-admin'
export type FactorKey = 'registered' | 'permission' | 'version' | 'audit'

export interface CapabilityEntryDto {
  source: CapabilitySourceId
  kind: string
  id: string
  name: string
  version?: string | null
  registeredAt?: number | null
  auditTrail?: string | null
  permissionBound?: boolean | null
  note?: string
  factors: Record<FactorKey, boolean>
  gaps: FactorKey[]
}

export interface SourceGapStatDto {
  source: CapabilitySourceId
  total: number
  byFactor: Record<FactorKey, number>
  gapRate: number
  entriesWithAnyGap: number
}

export interface CapabilityCatalogDto {
  ok: boolean
  source: CapabilitySourceId | 'all'
  entries: CapabilityEntryDto[]
  gapSummary: {
    totalEntries: number
    bySource: Record<CapabilitySourceId, SourceGapStatDto>
    overall: { factorSlots: number; gapFactorCount: number; gapRate: number; entriesWithAnyGap: number }
  }
  sources: Array<{ id: CapabilitySourceId; available: boolean; note?: string; count: number }>
  meta: { scope: string; notDoing: string }
}

export function fetchCapabilityCatalog(source?: CapabilitySourceId): Promise<CapabilityCatalogDto> {
  const q = source ? `?source=${encodeURIComponent(source)}` : ''
  return request<CapabilityCatalogDto>(`/api/harness/capability-catalog${q}`)
}

// ---- B2 六类成本账 ----
export type AccountKey = 'token' | 'humanIntervention' | 'toolExecution' | 'waitLatency' | 'rework' | 'securityGovernance'

export interface AccountSourceStatusDto { id: string; available: boolean; note?: string }

export type AccountDataDto =
  | {
      dbPath: string | null; sessionsCount: number | null
      inputTokens: number | null; outputTokens: number | null
      cacheReadTokens: number | null; cacheWriteTokens: number | null; reasoningTokens: number | null
      totalTokens: number | null; windowed: boolean
    }
  | { sampleCap: number; events: number | null; byAction: Array<{ action: string; count: number }> }
  | { auditToolActions: number | null; traceDir: string | null; traceFiles: number | null; traceSpanCount: number | null }
  | { boards: string[]; tasksDone: number | null; avgSeconds: number | null; medianSeconds: number | null; p95Seconds: number | null; p95SecondsWithinDay?: number | null; overDayCount?: number | null }
  | { requests: number | null; reworkHours: number | null }
  | { severityBuckets: { high: number; medium: number; low: number }; freezeWindows: { total: number | null; active: number | null } }

export interface CostAccountDto {
  key: AccountKey
  available: boolean
  note?: string
  sources: AccountSourceStatusDto[]
  data: AccountDataDto
}

export interface CostAccountsDto {
  ok: boolean
  days: number
  accounts: CostAccountDto[]
  _defs: Record<AccountKey, { title: string; definition: string; sources: string[] }>
}

export function fetchCostAccounts(days = 7): Promise<CostAccountsDto> {
  return request<CostAccountsDto>(`/api/harness/cost-accounts?days=${encodeURIComponent(String(days))}`)
}

// ---- B3 L1-L5 成熟度自检 ----
export interface MaturityMetricDto {
  key: string
  value: number | null
  unit: string
  source: string
  note?: string
}

export interface MaturityItemDto {
  title: string
  passed: boolean | null
  evidence: string
  metric?: string
}

export interface MaturityLevelDto {
  level: number
  key: 'L1' | 'L2' | 'L3' | 'L4' | 'L5'
  name: string
  achieved: boolean | null
  items: MaturityItemDto[]
}

export interface MaturityDto {
  ok: boolean
  days: number
  levels: MaturityLevelDto[]
  metrics: MaturityMetricDto[]
  meta: { note: string; levelsNote: string }
}

export function fetchMaturity(days = 7): Promise<MaturityDto> {
  return request<MaturityDto>(`/api/harness/maturity?days=${encodeURIComponent(String(days))}`)
}

// ---- B4 八工程原语对账 ----
export type CoverageStatus = '有' | '部分' | '缺'
export type CoverageAttribute = 'identity' | 'version' | 'lifecycle' | 'audit'

export interface PrimitiveRowDto {
  key: string
  name: string
  enName: string
  idPattern: string
  storage: string
  versionSource: string
  lifecycle: string[]
  auditHook: string
  anchors: string[]
  coverage: Record<CoverageAttribute, CoverageStatus>
  coverageNotes: Partial<Record<CoverageAttribute, string>>
  liveCount: number | null
  liveCountNote?: string
}

export interface PrimitivesDto {
  ok: boolean
  primitives: PrimitiveRowDto[]
  matrix: {
    totalPrimitives: number
    byAttribute: Record<CoverageAttribute, Record<CoverageStatus, number>>
    fullyCovered: number
  }
}

export function fetchPrimitives(): Promise<PrimitivesDto> {
  return request<PrimitivesDto>('/api/harness/primitives')
}

// ---- B5 四层评估读模型（2026-10-04 九源调研落地项②）----
export type EvalLayerKey = 'result' | 'execution' | 'resource' | 'governance'

export interface EvalMetricDto {
  key: string
  status: 'instrumented' | 'gap'
  value: number | null
  unit: string
  source: string
  definition?: string
  note?: string
}

export interface EvalLayerDto {
  key: EvalLayerKey
  metrics: EvalMetricDto[]
}

export interface EvalLayersDto {
  ok: boolean
  days: number
  layers: EvalLayerDto[]
  counts: { instrumented: number; gap: number }
  meta: { note: string; source: string; gapNote: string }
}

export function fetchEvalLayers(days = 7): Promise<EvalLayersDto> {
  return request<EvalLayersDto>(`/api/harness/eval-layers?days=${encodeURIComponent(String(days))}`)
}

// ---- B7 九层运行体检（2026-10-18 Harness 可靠性轮）----
export type NineLayerKeyDto =
  | 'tools' | 'loop' | 'memory' | 'context' | 'sandbox'
  | 'verification' | 'permissions' | 'observability' | 'evals'

export type NineLayerStatusDto = 'covered' | 'partial' | 'missing'
/** unavailable＝机制在、窗口内无事件可评（2026-11-28）：不计分母，不等于缺失。 */
export type NineCheckStatusDto = 'yes' | 'partial' | 'no' | 'unavailable'

export interface NineLayerCheckDto {
  key: string
  label?: string
  status: NineCheckStatusDto
  evidence: string
  critical?: boolean
}

export interface NineLayerDto {
  key: NineLayerKeyDto
  status: NineLayerStatusDto
  /** 已评估检查项的得分；本层没有可评估项时为 null，界面显示「—」。 */
  score: number | null
  checks: NineLayerCheckDto[]
  gaps: string[]
  /** 无法评估的检查项说明（窗口内无事件），与差距分列。旧服务端不带此字段。 */
  unevaluated?: string[]
  actions: string[]
}

export interface NineLayersDto {
  ok: boolean
  days: number
  layers: NineLayerDto[]
  counts: { covered: number; partial: number; missing: number }
  meta: { source: string; note: string; layersOrder: NineLayerKeyDto[] }
  cachedAt?: number
}

export function fetchNineLayers(days = 7): Promise<NineLayersDto> {
  return request<NineLayersDto>(`/api/harness/nine-layers?days=${encodeURIComponent(String(days))}`)
}

// ---- AI Native 评分卡（2026-11-05 吸收批 T9）：系列五篇「30 秒判断」12 问 ----
export interface ScorecardCriterionDto {
  id: string
  stance: 'positive' | 'negative'
  title: string
  status: 'pass' | 'partial' | 'fail' | 'unknown'
  evidence: string
}

export interface AiNativeScorecardDto {
  ok: boolean
  generatedAt: string
  criteria: ScorecardCriterionDto[]
  score: number | null
  passed: number
  partial: number
  failed: number
  unknown: number
  gaps: string[]
  notes: string[]
}

export function fetchAiNativeScorecard(): Promise<AiNativeScorecardDto> {
  return request<AiNativeScorecardDto>('/api/harness/ai-native-scorecard')
}

// ---- B8 运行运维面（2026-10-18 残余项）：过程质量 / 执法决策 / 运行清单 / 预算 / 恢复判定 ----
export interface ProcessQualityDto {
  ok: boolean
  days: number
  metrics: {
    runs: number
    toolCalls: number
    failedCalls: number
    duplicateCallRate: number | null
    toolFailureRate: number | null
    longChainRate: number | null
    firstPassSuccessRate: number | null
    specComplianceRate: number | null
  }
  steps: { p50: number | null; p95: number | null; max: number | null }
  qgate: { total: number; pass: number; fail: number; conditional: number; other: number }
  notes: string[]
}

export function fetchProcessQuality(days = 7): Promise<ProcessQualityDto> {
  return request<ProcessQualityDto>(`/api/harness/process-quality?days=${days}`)
}

export interface PolicyDecisionDto {
  ts: number
  tool: string
  userId?: string
  profileId?: string
  sessionId?: string
  runId?: string
  enforcing: boolean
  allow: boolean
  rule: string
  risk?: string
  reason?: string
}

export interface PolicyDecisionsDto {
  ok: boolean
  total: number
  entries: PolicyDecisionDto[]
  byRule: Array<{ rule: string; count: number; denied: number }>
  byOutcome: { allow: number; deny: number }
  windowDays: number
}

export function fetchPolicyDecisions(days = 7): Promise<PolicyDecisionsDto> {
  return request<PolicyDecisionsDto>(`/api/harness/policy-decisions?days=${days}&limit=50`)
}

export interface RunManifestCostDto {
  priced: boolean
  inputTokens: number
  outputTokens: number
  costIdleUsd: number | null
  costPeakUsd: number | null
  traceFound: boolean
}

export interface RunManifestDto {
  runId: string
  sessionId: string
  userId?: string
  profileId: string
  model: string
  provider: string
  apiMode?: string
  reasoningEffort?: string
  promptHash?: string
  permissionMode?: string
  toolContractVersion: string
  startedAt: number
  cost?: RunManifestCostDto
}

export interface RunManifestsDto {
  ok: boolean
  total: number
  entries: RunManifestDto[]
  windowDays: number
}

export function fetchRunManifests(days = 7): Promise<RunManifestsDto> {
  return request<RunManifestsDto>(`/api/harness/run-manifests?days=${days}&limit=20&withCost=1`)
}

export interface BudgetStatusDto {
  ok: boolean
  status: {
    userId?: string
    profileId?: string
    day: string
    spentUsd: number
    limitUsd: number | null
    ratio: number | null
    action: 'allow' | 'warn' | 'downgrade' | 'block'
    runs: number
    missingPricedRuns: number
    enforce: boolean
    note: string
  }
}

export function fetchBudgetStatus(userId?: string, profileId?: string): Promise<BudgetStatusDto> {
  const q = new URLSearchParams()
  if (userId) q.set('userId', userId)
  if (profileId) q.set('profileId', profileId)
  return request<BudgetStatusDto>(`/api/harness/budget-status?${q.toString()}`)
}

export type ResumeDecisionDto = 'auto_resume' | 'manual_gate' | 'new_session'

export interface ResumePlanDto {
  ok: boolean
  plan: {
    runId?: string
    sessionId?: string
    decision: ResumeDecisionDto
    reasons: string[]
    next?: string
    facts: {
      graph: { found: boolean; superStep?: number; pendingInterrupts?: number; ageMs?: number | null; note?: string }
      handoff: { found: boolean; path?: string; next?: string; corrupt?: boolean }
      progress: { found: boolean; path?: string; next?: string }
    }
  }
}

export function fetchResumePlan(input: { runId?: string; sessionId?: string }): Promise<ResumePlanDto> {
  const q = new URLSearchParams()
  if (input.runId) q.set('runId', input.runId)
  if (input.sessionId) q.set('sessionId', input.sessionId)
  return request<ResumePlanDto>(`/api/harness/resume-plan?${q.toString()}`)
}

// ---- 观测信号聚合（2026-10-19 观测层轮）----
export interface TokenSplitDto {
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  reasoning: number
}

export interface ObsDayAggDto {
  day: string
  sessions: number
  llmCalls: number
  llmErrors: number
  rateLimit429: number
  toolCalls: number
  toolFailures: number
  tokens: TokenSplitDto
  ttftMs: { p50: number | null; p95: number | null; samples: number }
  llmDurationMs: { p50: number | null; p95: number | null }
}

export interface ObsSignalsDto {
  ok: boolean
  days: number
  available: boolean
  byDay: ObsDayAggDto[]
  totals: Omit<ObsDayAggDto, 'day'> & {
    llmErrorRate: number | null
    toolFailureRate: number | null
    rateLimit429Rate: number | null
    cacheHitRate: number | null
  }
  byModel: Array<{ model: string; llmCalls: number; tokens: TokenSplitDto }>
  /** token 按 profile 分桶（2026-10-24 清账批；仅带 profile 字段的 span 归桶，可缺席） */
  byProfile?: Array<{ profile: string; llmCalls: number; tokens: TokenSplitDto }>
  notes: string[]
  sources: { traceFiles: number; traceRows: number }
}

export function fetchObsSignals(days = 7): Promise<ObsSignalsDto> {
  return request<ObsSignalsDto>(`/api/harness/obs-signals?days=${encodeURIComponent(String(days))}`)
}

// ---- 基线漂移告警（2026-10-19 观测层轮）----
export type ObsAlertKindDto = 'cost-spike' | 'latency-spike' | 'error-rate' | 'quality-drift'

export interface ObsAlertDto {
  kind: ObsAlertKindDto
  severity: 'warn' | 'critical'
  current: number | null
  baseline: number | null
  ratio?: number | null
  deltaPp?: number | null
  threshold: number
  evidence: string
}

export interface ObsAlertsDto {
  ok: boolean
  baselineDays: number
  windowDays: number
  alerts: ObsAlertDto[]
  skipped: Array<{ kind: ObsAlertKindDto; reason: 'no_baseline' | 'no_data'; detail: string }>
  thresholds: {
    costSpikeRatio: number
    latencySpikeRatio: number
    errorRateDeltaPp: number
    qualityDropPp: number
    minBaselineSamples: number
  }
  sources: { traceRows: number; traceFiles: number; evalRunsCurrent: number; evalRunsBaseline: number }
  notes: string[]
}

export function fetchObsAlerts(days = 7): Promise<ObsAlertsDto> {
  return request<ObsAlertsDto>(`/api/harness/obs-alerts?days=${encodeURIComponent(String(days))}`)
}

// ---- 域上下文就绪度（2026-12-02 吸收 L032 批二）----
export type DomainAxisKeyDto = 'entry' | 'knowledge' | 'skill'
export type DomainAxisStatusDto = 'ready' | 'partial' | 'missing' | 'unverified'

export interface DomainAxisDto {
  key: DomainAxisKeyDto
  label: string
  status: DomainAxisStatusDto
  present: string[]
  gaps: string[]
  evidence: string[]
}

export interface DomainReadinessDto {
  domain: string
  board: string
  owner: string | null
  profiles: string[]
  axes: DomainAxisDto[]
  readyAxes: number
  totalAxes: number
  gaps: string[]
}

export interface DomainReadinessReportDto {
  ok: boolean
  report: {
    available: boolean
    source: string
    updated: string | null
    domains: DomainReadinessDto[]
    summary: { total: number; ready: number; partial: number; missing: number; unverified: number }
    problems: string[]
  }
}

export function fetchDomainReadiness(): Promise<DomainReadinessReportDto> {
  return request<DomainReadinessReportDto>('/api/harness/domain-readiness')
}

// ---- 代码知识事实层与知识中间层（2026-12-18 L053 吸收）----
export interface KnowledgeNodeStatsDto {
  files: number
  symbols: number
  envRefs: number
  imports: number
}

export interface KnowledgeSkeletonNodeDto {
  id: string
  title: string
  kind: string
  summary: string
  childCount: number
  stats: KnowledgeNodeStatsDto
}

export interface KnowledgeSkeletonSourceDto {
  kind: 'env' | 'default' | 'none'
  sources: Array<{ path: string; nodes: number }>
  problems: string[]
}

export interface KnowledgeFactsReportDto {
  ok: boolean
  report: {
    available: boolean
    root: string
    scope: string
    generatedAt: string
    stats: {
      scannedFiles: number
      skippedFiles: number
      truncated: boolean
      maxFiles: number
      byLanguage: Record<string, number>
      symbols: number
      exportedSymbols: number
      imports: number
      internalImports: number
      externalImports: number
      envRefs: number
      envKeys: number
      flagRefs?: number
      flagKeys?: number
    }
    /** 开关 key → 引用数与其中测试文件里的引用数（2026-12-19 L055）；旧后端不回此字段。 */
    flags?: Array<{ key: string; references: number; testReferences?: number }>
    skeleton: KnowledgeSkeletonNodeDto[]
    /** 专家骨架来源（2026-12-19 L055 补）：显式文件、仓内域索引表，或没有骨架；旧后端不回此字段。 */
    skeletonSource?: KnowledgeSkeletonSourceDto
    verification: {
      nodes: number
      verified: number
      stale: number
      unverifiable: number
      anchors: number
      missingAnchors: number
      lineDrift: number
    }
    problems: string[]
  }
}

export interface KnowledgeAnchorDto {
  path: string
  symbol?: string
  envKey?: string
  line?: number
}

export interface KnowledgeExpandedNodeDto {
  id: string
  title: string
  kind: string
  depth: number
  summary: string
  childCount: number
  stats: KnowledgeNodeStatsDto
  detail?: string
  anchors?: KnowledgeAnchorDto[]
}

export interface KnowledgeExpandViewDto {
  nodeId: string
  nodes: KnowledgeExpandedNodeDto[]
  chars: number
  budgetChars: number
  depth: number
  includeDetail: boolean
  truncated: boolean
  stopReason: 'complete' | 'depth' | 'budget'
  totalMatched: number
}

export interface KnowledgeExpandDto {
  ok: boolean
  available: boolean
  view: KnowledgeExpandViewDto | null
  report?: { scope: string; problems: string[] }
}

export function fetchKnowledgeFacts(scope?: string): Promise<KnowledgeFactsReportDto> {
  const q = scope ? `?scope=${encodeURIComponent(scope)}` : ''
  return request<KnowledgeFactsReportDto>(`/api/harness/knowledge-facts${q}`)
}

export function expandKnowledgeFacts(params: {
  scope?: string
  node?: string
  depth?: number
  budget?: number
  detail?: boolean
}): Promise<KnowledgeExpandDto> {
  const qs: string[] = []
  if (params.scope) qs.push(`scope=${encodeURIComponent(params.scope)}`)
  if (params.node) qs.push(`node=${encodeURIComponent(params.node)}`)
  if (params.depth !== undefined) qs.push(`depth=${encodeURIComponent(String(params.depth))}`)
  if (params.budget !== undefined) qs.push(`budget=${encodeURIComponent(String(params.budget))}`)
  if (params.detail) qs.push('detail=1')
  return request<KnowledgeExpandDto>(`/api/harness/knowledge-facts/expand${qs.length > 0 ? `?${qs.join('&')}` : ''}`)
}

// ---- 判断权地图与判断负载读数（2026-12-19 吸收 L054）----
// 类型与 server harness/decision-rights.ts、harness/approval-oversight.ts 的回包逐字段对齐。
export type DecisionDeciderDto = 'human' | 'agent' | 'policy'

export interface DecisionRightRowDto {
  id: string
  subject: string
  decider: DecisionDeciderDto
  decision: string
  boundary?: string
  escalation?: string
  owner?: string
  rules: string[]
  active?: boolean
}

export interface DecisionRightsSectionDto {
  id: string
  order: number | null
  available: boolean
  problem?: string
  note?: string
  source: string
  rows: DecisionRightRowDto[]
}

export interface DecisionRightsDto {
  ok: boolean
  report: {
    available: boolean
    generatedAt: number
    enforceOn: boolean
    approvalClassRules: string[]
    sections: DecisionRightsSectionDto[]
  }
}

/** 判断负载读数一个来源的读取状态：ok＝读到；degraded＝只读到一部分；failed＝读不到。 */
export type OversightSourceDto = 'ok' | 'degraded' | 'failed'

export interface ApprovalOversightDto {
  ok: boolean
  report: {
    available: boolean
    generatedAt: number
    windowDays: number
    decisions: {
      available: boolean
      analyzed: number
      total: number
      truncated: boolean
      withoutSession: number
      allow: number
      deny: number
      approvalDemand: number
      /** 窗口内放行时带「网络名单未配置」提示的条数（浏览器或委托目标没有域名约束）；旧服务端不带这个字段 */
      unrestrictedBrowser?: number
    }
    byDay: { day: string; decisions: number; allow: number; deny: number; approvalDemand: number }[]
    byRule: { rule: string; count: number; denied: number; approvalDemand: boolean }[]
    byTool: { tool: string; decisions: number; deny: number; approvalDemand: number }[]
    bySession: {
      sessionId: string
      decisions: number
      approvalDemand: number
      deny: number
      activeDays: number
      peak: { day: string; approvalDemand: number }
      storm: boolean
    }[]
    storms: number
    threshold: { stormPerSessionDay: number }
    pending: {
      total: number
      byRisk: { high: number; medium: number; low: number }
      oldestAgeMinutes: number | null
      over24h: number
      /** 没有可用创建时刻的条目数；这些条目算不出等待时长 */
      withoutTimestamp: number
    }
    noteCoverage: { humanRejections: number; withNote: number; rate: number | null }
    limits: string[]
    /** 三个来源各自的读取状态；来源读不到时由它算出的数字不是读数。旧服务端不带这个字段，按都读到算 */
    sources?: { decisions: OversightSourceDto; pending: OversightSourceDto; approvalLog: OversightSourceDto }
    problems: Record<string, string>
  }
}

/** 治理读模型的文案语言：与界面语言一致（只认 zh 与 en）。读模型自己的文案随它返回，数据自带的文字不翻译。 */
export type HarnessReadModelLocale = 'zh' | 'en'

export function fetchDecisionRights(locale: HarnessReadModelLocale = 'zh'): Promise<DecisionRightsDto> {
  return request<DecisionRightsDto>(`/api/harness/decision-rights?locale=${locale}`)
}

export function fetchApprovalOversight(days = 7, locale: HarnessReadModelLocale = 'zh'): Promise<ApprovalOversightDto> {
  return request<ApprovalOversightDto>(`/api/harness/approval-oversight?days=${encodeURIComponent(String(days))}&locale=${locale}`)
}



// ---- 知识线清偿（2026-12-19 L055 吸收）：树形寻址、代码库 AI 健康度、轨迹校准、规则矩阵、运行事实 ----
export interface AddressHitDto {
  nodeId: string
  title: string
  kind: string
  pathIds: string[]
  pathTitles: string[]
  depth: number
  score: number
  matched: string[]
  inherited: string[]
  evidence: string[]
  view: {
    nodeId: string
    nodes: Array<{ id: string; title: string; kind: string; depth: number; summary: string; childCount: number; detail?: string }>
    chars: number
    budgetChars: number
    truncated: boolean
    stopReason: string
  } | null
}

export interface AddressResultDto {
  query: string
  tokens: string[]
  unmatched: string[]
  hits: AddressHitDto[]
  excluded: Array<{ nodeId: string; title: string; reason: string }>
  budgetChars: number
  truncated: boolean
  stats: { nodes: number; candidates: number; pruned: number }
  notes: string[]
}

export interface KnowledgeAddressDto {
  ok: boolean
  available: boolean
  result: AddressResultDto | null
  report?: { scope: string; problems: string[] }
}

export type AiHealthDimensionIdDto = 'size' | 'navigable' | 'testProximity' | 'fanOut' | 'headerComment'

export interface AiHealthWeakFileDto {
  path: string
  language: string
  lines: number
  symbols: number
  internalImports: number
  tested: boolean | null
  headerComment: boolean
}

export interface AiRepoHealthReportDto {
  available: boolean
  scope: string
  generatedAt: string
  score: number | null
  baseline: number
  passed: boolean
  thresholds: { maxFileLines: number; maxInternalImportsPerFile: number }
  dimensions: Array<{
    id: AiHealthDimensionIdDto
    weight: number
    score: number | null
    passedFiles: number
    countedFiles: number
    skippedNote?: string
  }>
  anchorValidity: { score: number | null; note: string }
  directories: Array<{ path: string; files: number; score: number | null; weakest: string | null }>
  weakest: {
    largestFiles: AiHealthWeakFileDto[]
    noSymbolFiles: AiHealthWeakFileDto[]
    untestedByDir: Array<{ path: string; sources: number; untested: number }>
  }
  caveats: string[]
  problems: string[]
}

export interface AiRepoHealthDto {
  ok: boolean
  report: AiRepoHealthReportDto
}

export type CalibrationFreshnessDto = 'fresh' | 'stale' | 'drifted' | 'consulted-then-changed' | 'unknown'
export type CalibrationSuggestionDto = 'reextract' | 'review' | 'none'

export interface NodeCalibrationDto {
  nodeId: string
  title: string
  kind: 'root' | 'skeleton' | 'directory' | 'file' | 'symbol' | 'env' | 'unsorted'
  pathTitles: string[]
  reads: number
  edits: number
  denies: number
  lastSignalAt: number | null
  lastEditAt: number | null
  anchorStatus: 'verified' | 'stale' | 'unverifiable'
  freshness: CalibrationFreshnessDto
  reasons: string[]
  suggestion: CalibrationSuggestionDto
}

export interface KnowledgeCalibrationReportDto {
  available: boolean
  generatedAt: string
  scope: string
  windowDays: number | null
  /** coverage＝保留下来的信号实际覆盖的最早与最晚时间：标称窗口 30 天，实际可能短得多；旧后端不回此字段。 */
  signals: { available: boolean; total: number; byKind: { read: number; edit: number; deny: number }; coverage?: { from: string | null; to: string | null }; note: string }
  nodes: number
  /** 带自身锚点的节点数（叶与专家骨架）；summary 五类相加等于它。 */
  anchoredNodes: number
  summary: { fresh: number; stale: number; drifted: number; consultedThenChanged: number; unknown: number }
  attention: NodeCalibrationDto[]
  hotNodes: NodeCalibrationDto[]
  skeletonCandidates: Array<{ nodeId: string; pathTitles: string[]; signals: number; files: number; reason: string }>
  notes: string[]
}

export interface KnowledgeCalibrationDto {
  ok: boolean
  report: KnowledgeCalibrationReportDto
}

export type RuleKindDto = 'gate' | 'sunset' | 'regression-axis' | 'feature-flag'

export interface RuleRowDto {
  id: string
  kind: RuleKindDto
  title: string
  summary: string
  source: { path: string; line: number }
  enforcedBy: string
  trigger?: string
  action?: string
  owner?: string
  retireWhen?: string
  reviewBy?: string
  extra?: Record<string, string | number | boolean | null>
}

export interface RuleMatrixReportDto {
  available: boolean
  generatedAt: string
  kinds: RuleKindDto[]
  rows: RuleRowDto[]
  stats: { total: number; byKind: Record<RuleKindDto, number>; truncated: boolean }
  problems: string[]
}

export interface RuleMatrixDto {
  ok: boolean
  report: RuleMatrixReportDto
}

export interface RuntimeEventDto {
  id: string
  source: string
  file: string
  line: number
  at: string | null
  kind: string
  subject: string
  outcome: string | null
  detail: Record<string, string | number | boolean | null>
}

export interface RuntimeEdgeDto {
  from: string
  to: string
  kind: string
  count: number
  lastAt: string | null
  evidence: Array<{ file: string; line: number }>
}

export interface RuntimeFactsReportDto {
  available: boolean
  generatedAt: string
  windowDays: number
  sources: Array<{ id: string; files: number; events: number; bytes: number; truncated: boolean; problem?: string }>
  events: RuntimeEventDto[]
  edges: RuntimeEdgeDto[]
  stats: { events: number; edges: number; edgesTotal?: number; files: number; oldestAt: string | null; newestAt: string | null }
  problems: string[]
}

export interface RuntimeFactsDto {
  ok: boolean
  report: RuntimeFactsReportDto
}

export function addressKnowledgeFacts(params: { q: string; budget?: number; limit?: number; exclude?: string[] }): Promise<KnowledgeAddressDto> {
  const qs: string[] = [`q=${encodeURIComponent(params.q)}`]
  if (params.budget !== undefined) qs.push(`budget=${encodeURIComponent(String(params.budget))}`)
  if (params.limit !== undefined) qs.push(`limit=${encodeURIComponent(String(params.limit))}`)
  for (const e of params.exclude ?? []) qs.push(`exclude=${encodeURIComponent(e)}`)
  return request<KnowledgeAddressDto>(`/api/harness/knowledge-facts/address?${qs.join('&')}`)
}

export function fetchAiRepoHealth(scope?: string): Promise<AiRepoHealthDto> {
  const q = scope ? `?scope=${encodeURIComponent(scope)}` : ''
  return request<AiRepoHealthDto>(`/api/harness/knowledge-facts/ai-health${q}`)
}

export function fetchKnowledgeCalibration(params?: { scope?: string; days?: number }): Promise<KnowledgeCalibrationDto> {
  const qs: string[] = []
  if (params?.scope) qs.push(`scope=${encodeURIComponent(params.scope)}`)
  if (params?.days !== undefined) qs.push(`days=${encodeURIComponent(String(params.days))}`)
  return request<KnowledgeCalibrationDto>(`/api/harness/knowledge-facts/calibration${qs.length > 0 ? `?${qs.join('&')}` : ''}`)
}

export function fetchRuleMatrix(params?: { scope?: string; kind?: RuleKindDto; limit?: number }): Promise<RuleMatrixDto> {
  const qs: string[] = []
  if (params?.scope) qs.push(`scope=${encodeURIComponent(params.scope)}`)
  if (params?.kind) qs.push(`kind=${encodeURIComponent(params.kind)}`)
  if (params?.limit !== undefined) qs.push(`limit=${encodeURIComponent(String(params.limit))}`)
  return request<RuleMatrixDto>(`/api/harness/knowledge-facts/rules${qs.length > 0 ? `?${qs.join('&')}` : ''}`)
}

export function fetchRuntimeFacts(params?: { days?: number; limit?: number }): Promise<RuntimeFactsDto> {
  const qs: string[] = []
  if (params?.days !== undefined) qs.push(`days=${encodeURIComponent(String(params.days))}`)
  if (params?.limit !== undefined) qs.push(`limit=${encodeURIComponent(String(params.limit))}`)
  return request<RuntimeFactsDto>(`/api/harness/knowledge-facts/runtime${qs.length > 0 ? `?${qs.join('&')}` : ''}`)
}

// ---- 需求自主完成率读数（2026-12-19 吸收 L056）----
// 类型与 server harness/requirement-autonomy.ts 的回包逐字段对齐。
export type AutonomyStageDto = 'full' | 'half' | 'none'
export type AutonomySourceStateDto = 'ok' | 'degraded' | 'failed'
export type SessionChannelClassDto = 'human' | 'automation' | 'ambiguous' | 'unknown'

export interface AutonomyReadingDto {
  units: number
  autonomous: number
  /** 样本不足时为 null */
  rate: number | null
  stage: AutonomyStageDto | null
  median: number | null
  p90: number | null
  max: number | null
  distribution: { zero: number; low: number; mid: number; high: number }
  interventions: { waitEpisodes: number; needsInput: number; humanEvents: number; humanMessages: number; total: number }
  /** 介入最多的那 10% 需求占全部介入的比例；没有介入时为 null */
  concentration: number | null
  top: Array<{ board: string; tasks: number; interventions: number; channel: string }>
  smallSample: boolean
}

export interface RequirementAutonomyDto {
  ok: boolean
  report: {
    available: boolean
    generatedAt: number
    windowDays: number
    byTask: AutonomyReadingDto
    bySession: AutonomyReadingDto
    threshold: { maxInterventions: number; halfSupervisedRate: number; fullAutonomyRate: number; minSample: number }
    sources: { kanban: AutonomySourceStateDto; sessions: AutonomySourceStateDto; identities: AutonomySourceStateDto }
    channels: Array<{ source: string; channel: SessionChannelClassDto; units: number }>
    coverage: {
      kanbanDbs: number
      unreadableKanbanDbs: number
      skippedBoardDirs: number
      sessionDbs: number
      unreadableSessionDbs: number
      tasksTotal: number
      deliveredTasks: number
      inWindowTasks: number
      discardedTasks: number
      withoutCompletionTime: number
      tasksWithoutSession: number
      unmatchedSessionTasks: number
      unfinishedUnits: number
      automationUnits: number
      ambiguousUnits: number
      unmatchedUnits: number
      instantPasses: number
      unregisteredActorEvents: number
      registeredActorEvents: number
      identities: number
      humanIdentities: number
    }
    limits: string[]
    problems: Record<string, string>
  }
}

export function fetchRequirementAutonomy(days = 90): Promise<RequirementAutonomyDto> {
  return request<RequirementAutonomyDto>(`/api/harness/requirement-autonomy?days=${encodeURIComponent(String(days))}`)
}


// ---- 团队上下文共享与知识编译（2026-12-22 吸收 L058）----
// 类型与服务端 contextshare/context-share-controller.ts 回包对齐；POST 显式 method 便于契约消费者扫描。
export interface ContextPoolItemDto {
  id: string
  kind: 'preference' | 'decision' | 'experience' | 'fact' | 'note'
  text: string
  sharedText: string | null
  ownerUserId: string
  visibility: 'private' | 'shared'
  teamKey: string | null
  sourceRef: string
  contentHash: string
  lineageKey: string
  subjectKey: string | null
  value: string | null
  ownerTag: string | null
  revision: number
  createdAt: string
  updatedAt: string
  sharedAt: string | null
  sharedBy: string | null
  unsharedAt: string | null
  ownedByMe?: boolean
}

export interface ContextPoolListDto {
  ok: boolean
  items: ContextPoolItemDto[]
  count: number
  visibilityScope: 'mine' | 'team' | 'all'
  teamKey: string | null
}

export function fetchContextPool(params?: { visibilityScope?: 'mine' | 'team' | 'all'; teamKey?: string; q?: string }): Promise<ContextPoolListDto> {
  const qs: string[] = []
  if (params?.visibilityScope) qs.push(`visibilityScope=${encodeURIComponent(params.visibilityScope)}`)
  if (params?.teamKey) qs.push(`teamKey=${encodeURIComponent(params.teamKey)}`)
  if (params?.q) qs.push(`q=${encodeURIComponent(params.q)}`)
  return request<ContextPoolListDto>(`/api/harness/context-share/pool${qs.length ? `?${qs.join('&')}` : ''}`)
}

export function createContextPoolItem(input: { kind: string; text: string; sourceRef: string }): Promise<{ ok: boolean; item: ContextPoolItemDto }> {
  return request<{ ok: boolean; item: ContextPoolItemDto }>('/api/harness/context-share/pool', { method: 'POST', body: JSON.stringify(input) })
}

export function shareContextPoolItem(id: string, input: { teamKey: string }): Promise<{ ok: boolean; item: ContextPoolItemDto; redacted: boolean }> {
  return request<{ ok: boolean; item: ContextPoolItemDto; redacted: boolean }>(`/api/harness/context-share/pool/${encodeURIComponent(id)}/share`, { method: 'POST', body: JSON.stringify(input) })
}

export function unshareContextPoolItem(id: string): Promise<{ ok: boolean; item: ContextPoolItemDto }> {
  return request<{ ok: boolean; item: ContextPoolItemDto }>(`/api/harness/context-share/pool/${encodeURIComponent(id)}/unshare`, { method: 'POST', body: JSON.stringify({}) })
}

export interface ContextLayersDto {
  ok: boolean
  available?: boolean
  note?: string
  view?: {
    l0: string
    l1: string
    l2Refs: Array<{ path: string; startLine: number; endLine: number }>
    maintenance: 'auto' | 'manual'
    sourceCount: number
    effectiveDetail: 'abstract' | 'overview'
  } | null
  refresh?: {
    action: 'refresh-now' | 'noop' | 'mark-pending'
    reason: string
    nextPendingChanges: number
  }
}

export function fetchContextLayers(params?: {
  visibilityScope?: 'mine' | 'team' | 'all'
  teamKey?: string
  detail?: 'abstract' | 'overview' | 'full'
  knownL0?: string
  pendingChanges?: number
}): Promise<ContextLayersDto> {
  const qs: string[] = []
  if (params?.visibilityScope) qs.push(`visibilityScope=${encodeURIComponent(params.visibilityScope)}`)
  if (params?.teamKey) qs.push(`teamKey=${encodeURIComponent(params.teamKey)}`)
  if (params?.detail) qs.push(`detail=${encodeURIComponent(params.detail)}`)
  if (params?.knownL0 !== undefined) qs.push(`knownL0=${encodeURIComponent(params.knownL0)}`)
  if (params?.pendingChanges !== undefined) qs.push(`pendingChanges=${encodeURIComponent(String(params.pendingChanges))}`)
  return request<ContextLayersDto>(`/api/harness/context-share/layers${qs.length ? `?${qs.join('&')}` : ''}`)
}

export interface ContextL2ExcerptDto {
  ok: boolean
  available?: boolean
  note?: string
  layer?: 'L2'
  refIndex?: number
  excerpt?: { path: string; startLine: number; endLine: number; text: string; truncated: boolean }
}

export function fetchContextLayerL2(params: { refIndex: number; visibilityScope?: 'mine' | 'team' | 'all'; teamKey?: string }): Promise<ContextL2ExcerptDto> {
  const qs: string[] = [`refIndex=${encodeURIComponent(String(params.refIndex))}`]
  if (params.visibilityScope) qs.push(`visibilityScope=${encodeURIComponent(params.visibilityScope)}`)
  if (params.teamKey) qs.push(`teamKey=${encodeURIComponent(params.teamKey)}`)
  return request<ContextL2ExcerptDto>(`/api/harness/context-share/layers/l2?${qs.join('&')}`)
}

export interface ContextProcessIndexDto {
  ok: boolean
  report: {
    available: boolean
    generatedAt: string
    decisions: Array<{ decision: string; rationale: string; rejected: string[]; anchor: { path: string; line: number } }>
    rejectedAlternatives: Array<{ text: string; decision: string; anchor: { path: string; line: number } }>
    pendingItems: Array<{ id: string; item: string; reviewBy: string; overdue: boolean; owner: string | null; anchor: { path: string; line: number } }>
    counts: { decisions: number; rejectedAlternatives: number; pendingItems: number; overduePendingItems: number; debtOpenItems: number; openKgConflicts: number | null }
    problems: string[]
  }
}

export function fetchContextProcessIndex(params?: { q?: string; limit?: number }): Promise<ContextProcessIndexDto> {
  const qs: string[] = []
  if (params?.q) qs.push(`q=${encodeURIComponent(params.q)}`)
  if (params?.limit !== undefined) qs.push(`limit=${encodeURIComponent(String(params.limit))}`)
  return request<ContextProcessIndexDto>(`/api/harness/context-share/process-index${qs.length ? `?${qs.join('&')}` : ''}`)
}

export interface ContextCompileResultDto {
  ok: boolean
  result?: {
    name: string
    profile: string
    mode: 'initial' | 'full' | 'incremental' | 'noop'
    completionStatus: string
    written: number
    unchanged: number
    removedPages: number
    archivedPreservedPages: number
    droppedUnverifiedAnchor: number
    unresolvedConflicts: number
    pages: string[]
  }
  warnings?: string[]
}

export function compileContextShare(input: { name: string; profile: 'project-wiki' | 'team-playbook'; teamKey: string }): Promise<ContextCompileResultDto> {
  return request<ContextCompileResultDto>('/api/harness/context-share/compile', { method: 'POST', body: JSON.stringify(input) })
}

export interface ContextConventionInstallDto {
  ok: boolean
  result?: { installed: number; createdIds: string[]; skippedExisting: number; skippedDismissed: number; enabled: boolean }
  note?: string
}

export function installContextConventions(): Promise<ContextConventionInstallDto> {
  return request<ContextConventionInstallDto>('/api/harness/context-share/conventions/install', { method: 'POST', body: JSON.stringify({}) })
}

export interface ContextColdStartDto {
  ok: boolean
  dryRun?: boolean
  note?: string
  plan?: {
    totalCandidates: number
    byTarget: { 'personal-memory': number; 'personal-resources': number; 'shared-candidate': number }
    skippedByReason: Record<string, number>
    overflow: number
    selected: Array<{ id: string; title: string; target: string; reasons: string[]; sourceRef: string }>
  }
}

export function previewContextColdStart(input?: { days?: number }): Promise<ContextColdStartDto> {
  return request<ContextColdStartDto>('/api/harness/context-share/onboarding/preview', { method: 'POST', body: JSON.stringify(input ?? {}) })
}


export function fetchContextCompileStatus(name: string): Promise<{
  ok: boolean
  status: { available: boolean; name: string; mode?: string; lastCompiledAt?: string; pages: string[] }
}> {
  return request<{ ok: boolean; status: { available: boolean; name: string; mode?: string; lastCompiledAt?: string; pages: string[] } }>(
    `/api/harness/context-share/compile-status?name=${encodeURIComponent(name)}`,
  )
}
