// 会话摩擦分析链的领域类型唯一事实源：对话轮、统计、配置与身份。
// 形状由已批准规格锁定（docs/superpowers/specs/2026-12-02-qianwen-friction-knowledge-evolution-design.md
// 与 docs/superpowers/plans/2026-12-02-qianwen-friction-evolution.md Task 1），
// 下游任务只消费这些名字，不得改名或另立重复定义。

export type SessionSource = 'studio' | 'profile'
export type InterventionType = 'correction' | 'supplementation' | 'progression' | 'none' | 'unclassified'
export type ProblemLayer = 'context' | 'tool_capability' | 'workflow' | 'project_memory' | 'evaluation_observability' | 'constraint_recovery' | 'unclassified'
export type AssetKind = 'knowledge' | 'system_prompt' | 'skills'

export interface SourceMessage {
  id: number
  eventId: string
  sessionId: string
  role: string
  content: string
  timestamp: number
  toolName?: string
  toolCallId?: string
  toolCalls: Array<{ id?: string; name: string; ok: boolean }>
  taskId: string | null
}

export interface ConversationTurn {
  id: string
  sessionId: string
  startMessageId: number
  endMessageId: number
  userText: string
  assistantText: string
  tools: Array<{ name: string; ok: boolean }>
  taskId: string | null
}

// 发给模型的最小轮投影；截断轮的 id 由 projectTurnsForModel 单独返回，
// 模型证据锚不得落在截断轮上（Task 3 validateGenerationPayload 消费该约束）。
export interface ModelTurn {
  id: string
  userText: string
  assistantText: string
}

export interface TurnProjection {
  turns: ModelTurn[]
  truncatedIds: string[]
}

export interface TurnStats {
  duplicateEvents: number
  noiseRows: number
}

export interface TurnBuildResult {
  turns: ConversationTurn[]
  stats: TurnStats
}

// 模型通道身份：baseUrl 尾斜杠归一后比较（自动写入要求生成与评审身份不同）。
export interface ModelIdentity {
  baseUrl: string
  model: string
}

// 生成端配置身份：在 ModelIdentity 之上携带可选鉴权密钥（GRAPH_JUDGE_API_KEY 单点读取在 config.ts）。
// 密钥只进请求头：不参与身份比较（sameIdentity/analysisKey 只看 baseUrl/model），不入存档/日志/错误体。
export interface GeneratorIdentity extends ModelIdentity {
  apiKey?: string
}

// 生成端协议：openai=/chat/completions（system 在 messages），anthropic=/v1/messages（system 顶层）。
export type ModelProtocol = 'openai' | 'anthropic'

// Task 3（GRAPH 严格 JSON 起草）产出类型：模型逐轮评估与资产候选草案。
export interface TurnAssessment {
  turnId: string
  intervention: InterventionType
  layer: ProblemLayer
  rootCause: string
  confidence: string
  evidenceMessageIds: number[]
  layerReason?: string
}

export interface AssetCandidateDraft {
  id: string
  kind: AssetKind
  knowledgeSubtype?: 'domain' | 'decision'
  statement: string
  boundary: string
  gateEvidence: Record<string, string>
  evidenceTurnIds: string[]
  problemFingerprint: string
  target: { profile: string | null; path: string | null; shared?: boolean }
}

export interface RejectedCandidate {
  id: string
  reasons: string[]
}

// Task 4（E 门与 Eval 独立复核）产出类型：晋升门结果、评审三态与批复条目。
// 下游 Task 5/6 只消费这些名字，不得另立重复定义。
export interface GateResult {
  gate: string
  ok: boolean
  reason: string
}

export interface PromotionEvaluation {
  ok: boolean
  results: GateResult[]
  reasons: string[]
}

export type ReviewStatus = 'draft' | 'approved' | 'review_rejected' | 'review_unknown'

export interface ReviewAnswer {
  dim: string
  /** noul P(yes)；答案缺失/非数值为 null（按 unknown 处理）。 */
  p: number | null
  model: string
}

// 评审批复：model 与 thresholds 随报告留痕（审计口径：保存 model、每个 p、阈值和状态，不保存密钥）。
export interface ReviewOutcome {
  id: string
  status: ReviewStatus
  answers: ReviewAnswer[]
  reasons: string[]
  model: string
  thresholds: { tauYes: number; tauNo: number }
}

// Task 5（知识落盘）产出类型：四档去重判定与写入结果。
// 阈值固定 duplicate>=0.92、review>=0.70、决策知识覆盖 migrate>=0.5
// （docs/superpowers/specs/2026-12-02-qianwen-friction-knowledge-evolution-design.md E5/M09）。
export interface DuplicateClass {
  action: 'fresh' | 'duplicate' | 'review' | 'migrate'
  /** 命中的已有知识条目 id（fresh 时缺省）。 */
  matchId?: string
  /** 与命中条目的二元组 Dice 相似度（fresh 与同 id 冲突时缺省）。 */
  similarity?: number
  reason: string
}

// 写入结果：duplicate=true 表示来源指纹重放，path 指向已存在的原文件（不新写）。
export interface KnowledgeWriteResult {
  id: string
  path: string
  duplicate: boolean
}

// Task 6（追加式 Agent/技能提案）产出类型：正本绑定、结构化补丁与提案结果。
// 下游 Task 7 只消费这些名字，不得另立重复定义。补丁是纯数据（人工审查输入），本链不写盘。
export interface CanonicalBinding {
  runtimePath: string
  canonicalPath: string
  patchRef: string
  baseDigest: string | null
}

export interface CanonicalPatch {
  version: 1
  operation: 'append'
  canonicalPath: string
  marker: string
  block: string
  baseDigest: string | null
}

export interface FrictionProposalResult {
  proposalId: string | null
  output: 'proposal' | 'manual_target_required' | 'new_skill_draft'
  variantContent: string | null
  patch: CanonicalPatch | null
  bindings: CanonicalBinding[]
  reasons: string[]
  /** 新技能草案全文（SKILL.md 完整文本）；仅 output='new_skill_draft' 时产出。 */
  skillDraft?: string
}

// 生成结果不保留原文响应：raw 恒为 undefined（JSON.stringify 丢弃，占位锁定契约）。
export interface GenerationResult {
  assessments: TurnAssessment[]
  candidates: AssetCandidateDraft[]
  rejected: RejectedCandidate[]
  model: ModelIdentity
  raw?: undefined
}

// Task 7（分析存档）：存档输出条目。纪律（规格 §5）：任何字段不得携带用户正文或
// 模型原始响应（rootCause/layerReason/userText 均不入档）；证据只到 sessionId+turnId 引用。
// bindings 与 patch 必须随档持久化（Task 6 contract：两者只在 createFrictionProposal 返回值里）。
export interface AnalysisOutputEntry {
  kind: AssetKind
  /** knowledge 面=去重判定档（fresh/duplicate/review/migrate）或评审档；提案面=proposal 输出档 */
  action: string
  created: boolean
  /** knowledge fresh=新写文件路径；duplicate/migrate/review=已有条目路径或 id；提案=proposalId */
  pathOrProposalId?: string
  reasons: string[]
  bindings?: CanonicalBinding[]
  patch?: CanonicalPatch[]
  /** 仅 new_skill_draft：新技能草案全文（渲染产物，非模型原始响应） */
  skillDraft?: string
}

// findings 数量摘要：只留计数，不留任何正文（含 rootCause/layerReason/陈述原值）。
export interface AnalysisFindings {
  assessmentCount: number
  candidateCount: number
  promotedCount: number
  approvedCount: number
  reviewRejectedCount: number
  reviewUnknownCount: number
  draftCount: number
}

// 分析存档正身（<storeRoot>/<analysisId>.json，0600）。stats.crossSessionRows：编排层逐会话
// 调 buildTurns，跨会话混入结构上不可能（turns.ts 把混入行折入 noiseRows），恒 0 如实记录。
export interface AnalysisRecord {
  analysisId: string
  status: 'running' | 'completed' | 'review_rejected' | 'failed'
  createdAt: number
  finishedAt?: number
  actorId: string
  source: SessionSource
  profile: string | null
  sessionCount: number
  turnCount: number
  stats: { duplicateEvents: number; noiseRows: number; crossSessionRows: number }
  interventionCounts: Record<InterventionType, number>
  layerCounts: Record<ProblemLayer, number>
  findings: AnalysisFindings
  outputs: AnalysisOutputEntry[]
  generator: ModelIdentity
  reviewer: ModelIdentity
  rejectedCount: number
  reviewStatus: ReviewStatus
}

// EvalConfig 的最小面：独立复核只读 judge 两个字段，不冒充生成端。
export interface EvalJudgeConfig {
  judgeBaseUrl: string
  judgeModel: string
}

export interface FrictionConfig {
  maxSessions: number
  maxTurns: number
  maxInputChars: number
  timeoutMs: number
  generator: GeneratorIdentity
  generatorProtocol: ModelProtocol
  reviewer: ModelIdentity
}
