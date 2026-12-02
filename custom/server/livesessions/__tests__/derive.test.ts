// @vitest-environment node
// 状态派生守门：needs-attention 优先、5 分钟边界、unknown/waiting/idle。
import { describe, it, expect } from 'vitest'
import { deriveLiveState, LIVE_WINDOW_MS } from '../derive'

const base = { lastActiveAt: 1_000, messageCount: 2, blockedCards: 0, turnErrors: 0, now: 1_000 + LIVE_WINDOW_MS }

describe('deriveLiveState', () => {
  it('needs-attention 优先于 working', () => {
    expect(deriveLiveState({ ...base, blockedCards: 1 })).toBe('needs-attention')
    expect(deriveLiveState({ ...base, turnErrors: 1 })).toBe('needs-attention')
  })

  it('5 分钟边界内 working，外 waiting；有历史无消息 idle', () => {
    expect(deriveLiveState({ ...base, lastActiveAt: base.now - LIVE_WINDOW_MS })).toBe('working')
    expect(deriveLiveState({ ...base, lastActiveAt: base.now - LIVE_WINDOW_MS - 1 })).toBe('waiting')
    expect(deriveLiveState({ ...base, lastActiveAt: 1, messageCount: 0 })).toBe('idle')
  })

  it('缺时间锚 unknown', () => {
    expect(deriveLiveState({ ...base, lastActiveAt: null })).toBe('unknown')
  })
})
