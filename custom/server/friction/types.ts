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
  generator: ModelIdentity
  reviewer: ModelIdentity
}
