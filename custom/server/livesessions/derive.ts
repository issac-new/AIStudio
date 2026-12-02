// custom/server/livesessions/derive.ts
// 会话状态五态派生：needs-attention 优先，5 分钟窗口，缺时间锚 unknown。
export const LIVE_WINDOW_MS = 300_000

export interface LiveStateInput {
  lastActiveAt: number | null
  messageCount: number | null
  blockedCards: number
  turnErrors: number
  now: number
}

export function deriveLiveState(input: LiveStateInput): 'working' | 'waiting' | 'needs-attention' | 'idle' | 'unknown' {
  if (input.blockedCards > 0 || input.turnErrors > 0) return 'needs-attention'
  if (input.lastActiveAt == null) return 'unknown'
  if (input.now - input.lastActiveAt <= LIVE_WINDOW_MS) return 'working'
  if ((input.messageCount ?? 0) > 0) return 'waiting'
  return 'idle'
}
