// @vitest-environment node
// 端点守门：参数透传、limit/includeArchived、collector 抛错 → 500 + fail 体。
import { describe, it, expect, vi } from 'vitest'
import { handleLiveSessions } from '../controller'

function ctxOf(query: Record<string, string> = {}): { query: Record<string, string>; status: number; body: any; set(): void } {
  return { query, status: 200, body: undefined, set() { /* headers not asserted */ } }
}

const now = 1_000_000
const deps = {
  now: () => now,
  hermes: vi.fn(async () => ({
    available: true,
    rows: [
      { id: 'h1', title: 'A', agent: 'writer', model: 'm', messageCount: 2, toolCalls: 1, tokens: 10, costUsd: 0.1, lastActiveAt: now - 1000, isArchived: false, parentSessionId: null, isSubagent: false },
      { id: 'h2', title: 'B', agent: null, model: null, messageCount: 1, toolCalls: 0, tokens: null, costUsd: null, lastActiveAt: now - 2000, isArchived: false, parentSessionId: null, isSubagent: false },
      { id: 'h3', title: 'C', agent: null, model: null, messageCount: 1, toolCalls: 0, tokens: null, costUsd: null, lastActiveAt: now - 3000, isArchived: true, parentSessionId: null, isSubagent: false },
    ],
  })),
  zcode: vi.fn(async () => ({ available: false, rows: [], note: 'no db' })),
  process: vi.fn(async () => ({ available: true, byProfile: new Map() })),
  kanban: vi.fn(async () => ({ available: true, byAssignee: new Map() })),
  obs: vi.fn(async () => ({ available: true, sessions: 2, toolFailureRate: 0, cacheHitRate: 0.5, rateLimit429Rate: 0 })),
}

describe('handleLiveSessions', () => {
  it('limit 截断；默认排除 archived；includeArchived=1 纳入', async () => {
    const c1 = ctxOf({ limit: '1' })
    await handleLiveSessions(c1 as never, deps as never)
    expect(c1.status).toBe(200)
    expect(c1.body.ok).toBe(true)
    expect(c1.body.rows).toHaveLength(1)

    const c2 = ctxOf({ includeArchived: '1', limit: '10' })
    await handleLiveSessions(c2 as never, deps as never)
    expect(c2.body.rows.map((r: { id: string }) => r.id)).toContain('h3')
  })

  it('collector 抛错 → 500 + fail 体', async () => {
    const c = ctxOf()
    await handleLiveSessions(c as never, {
      ...deps,
      hermes: vi.fn(async () => { throw new Error('boom') }),
    } as never)
    expect(c.status).toBe(500)
    expect(c.body.ok).toBe(false)
    expect(c.body.error).toContain('boom')
  })
})
