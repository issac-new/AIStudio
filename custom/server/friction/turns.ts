// 对话轮重组纯函数：eventId 去重 → timestamp,id 排序 → 轮切分与模型投影。
// 语义由 task-1 简报锁定：真实 user 开新轮，role='tool' 行并入当前轮，
// 伪装行、孤儿行与跨会话混入的 assistant/tool 行计入 noiseRows；截断轮不得作为模型证据锚。
import type {
  ConversationTurn,
  ModelTurn,
  SourceMessage,
  TurnBuildResult,
  TurnProjection,
} from './types'

// 工具结果伪装成 user 输入的标记（Claude Code 会话实录形态，简报逐字锁定）。
const TOOL_RESULT_PREFIX = '[{"type":"tool_result"'
const NOISE_MARKERS = ['<task-notification>', '<system-reminder>', 'You are running as a chat assistant'] as const

// 真实用户输入判定：拒绝工具回执行与三类系统注入行；判定为假且非 assistant/tool 的行只计噪音。
export function isRealUser(message: SourceMessage): boolean {
  if (message.role !== 'user') return false
  if (message.toolCallId) return false
  if (message.content.startsWith(TOOL_RESULT_PREFIX)) return false
  return !NOISE_MARKERS.some(marker => message.content.includes(marker))
}

function toolEntry(message: SourceMessage): { name: string; ok: boolean } {
  // ok 推导：来源已声明的布尔优先，否则按 role!=='error' 近似（简报允许的推导口径）。
  const declared = message.toolCalls[0]?.ok
  return {
    name: message.toolName ?? 'unknown',
    ok: typeof declared === 'boolean' ? declared : message.role !== 'error',
  }
}

export function buildTurns(messages: SourceMessage[]): TurnBuildResult {
  // 去重在排序之前：同 eventId 只保留首现行，重复行计入 duplicateEvents。
  const seen = new Set<string>()
  let duplicateEvents = 0
  const deduped: SourceMessage[] = []
  for (const message of messages) {
    if (seen.has(message.eventId)) {
      duplicateEvents += 1
      continue
    }
    seen.add(message.eventId)
    deduped.push(message)
  }

  const ordered = [...deduped].sort((a, b) => a.timestamp - b.timestamp || a.id - b.id)

  const turns: ConversationTurn[] = []
  let noiseRows = 0
  let current: ConversationTurn | null = null

  for (const message of ordered) {
    if (isRealUser(message)) {
      current = {
        id: `${message.sessionId}:${message.id}`,
        sessionId: message.sessionId,
        startMessageId: message.id,
        endMessageId: message.id,
        userText: message.content,
        assistantText: '',
        tools: [],
        taskId: message.taskId,
      }
      turns.push(current)
      continue
    }
    // 无当前轮时无处归属：一律跳过并计入噪音，不静默丢弃。
    if (!current) {
      noiseRows += 1
      continue
    }
    // 跨会话守卫（task-1 审查 deferred minor 收口）：assistant/tool 行不属于当前轮所在
    // 会话时不得错挂（多会话混入会静默污染轮内容），跳过并计入噪音。
    if (current.sessionId !== message.sessionId) {
      noiseRows += 1
      continue
    }
    if (message.role === 'assistant') {
      current.assistantText = current.assistantText
        ? `${current.assistantText}\n${message.content}`
        : message.content
      current.endMessageId = message.id
      continue
    }
    if (message.role === 'tool') {
      current.tools.push(toolEntry(message))
      current.endMessageId = message.id
      continue
    }
    noiseRows += 1
  }

  return { turns, stats: { duplicateEvents, noiseRows } }
}

// 文本过短时截断只会与原文重叠，保留原文（首段与末段仍完整）。
const CLIP_MIN_LENGTH = 8
const ELLIPSIS = '…'

// 截断口径：保留原文首尾各四分之一，省略号拼接，保证首段与末段都在。
function clipText(text: string): string {
  if (text.length <= CLIP_MIN_LENGTH) return text
  const quarter = Math.floor(text.length / 4)
  return text.slice(0, quarter) + ELLIPSIS + text.slice(-quarter)
}

function toModelTurn(turn: ConversationTurn, clip: boolean): ModelTurn {
  return {
    id: turn.id,
    userText: clip ? clipText(turn.userText) : turn.userText,
    assistantText: clip ? clipText(turn.assistantText) : turn.assistantText,
  }
}

// 投影：整轮 JSON 装得下预算就整轮加入；装不下该轮保留首尾证据并记入 truncatedIds。
// 预算是逐轮装入的判据，不是输出总长的硬上限（截断轮仍会发出，只是失去锚资格）。
export function projectTurnsForModel(turns: ConversationTurn[], maxChars: number): TurnProjection {
  const projected: ModelTurn[] = []
  const truncatedIds: string[] = []
  let used = 0
  for (const turn of turns) {
    const whole = toModelTurn(turn, false)
    const wholeLength = JSON.stringify(whole).length
    if (used + wholeLength <= maxChars) {
      projected.push(whole)
      used += wholeLength
      continue
    }
    const clipped = toModelTurn(turn, true)
    projected.push(clipped)
    used += JSON.stringify(clipped).length
    truncatedIds.push(turn.id)
  }
  return { turns: projected, truncatedIds }
}
