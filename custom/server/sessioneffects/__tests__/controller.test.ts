// @vitest-environment node
// 效果端点守门：workspace/profile 透传、ok 体、空 workspace 降级。
import { describe, it, expect, vi } from 'vitest'
import { handleSessionEffects } from '../controller'

function ctxOf(query: Record<string, string> = {}): { query: Record<string, string>; status: number; body: any; set(): void } {
  return { query, status: 200, body: undefined, set() { /* headers not asserted */ } }
}

const exec = vi.fn(async () => ({ stdout: '' }))

describe('handleSessionEffects', () => {
  it('透传 workspace/profile，返回 ok 体', async () => {
    const c = ctxOf({ workspace: '/lab/ws', profile: 'writer' })
    await handleSessionEffects(c as never, 's1', { exec: exec as never })
    expect(c.status).toBe(200)
    expect(c.body.ok).toBe(true)
    expect(c.body.sessionId).toBe('s1')
    expect(c.body.workspace).toBe('/lab/ws')
  })

  it('workspace 为空 → available:false 且 sources 全 false', async () => {
    const c = ctxOf()
    await handleSessionEffects(c as never, 's1', { exec: exec as never })
    expect(c.body.available).toBe(false)
    expect(c.body.sources.every((s: { available: boolean }) => !s.available)).toBe(true)
  })
})
