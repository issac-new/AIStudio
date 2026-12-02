// @vitest-environment node
// 六源聚合守门：合并/排序/资源与阻塞映射/源缺席/不造假 0。
import { describe, it, expect, vi } from 'vitest'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { collectLiveSessions } from '../collect'

const now = 1_000_000
const deps = {
  now: () => now,
  hermes: vi.fn(async () => ({
    available: true,
    rows: [
      { id: 'h1', title: 'Hermes A', agent: 'writer', model: 'm1', messageCount: 3, toolCalls: 2, tokens: 100, costUsd: 0.5, lastActiveAt: now - 1000, isArchived: false, parentSessionId: null, isSubagent: false, turnErrors: 0 },
      { id: 'h2', title: 'Hermes B', agent: 'writer', model: 'm1', messageCount: 1, toolCalls: 0, tokens: null, costUsd: null, lastActiveAt: now - 10_000_000, isArchived: false, parentSessionId: 'h1', isSubagent: true, turnErrors: 0 },
    ],
  })),
  zcode: vi.fn(async () => ({
    available: true,
    rows: [
      { id: 'z1', title: 'Zcode A', agent: null, model: null, messageCount: 4, toolCalls: 3, tokens: 200, costUsd: null, lastActiveAt: now - 500, isArchived: false, parentSessionId: null, isSubagent: false, turnErrors: 0 },
    ],
  })),
  process: vi.fn(async () => ({ available: true, byProfile: new Map([['writer', { cpuPct: 4, memPct: 6, rssKb: 300 }]]) })),
  kanban: vi.fn(async () => ({ available: true, byAssignee: new Map([['writer', { blocked: 2, inFlight: 1 }]]) })),
  obs: vi.fn(async () => ({ available: true, sessions: 3, toolFailureRate: 0.1, cacheHitRate: 0.5, rateLimit429Rate: 0 })),
}

describe('collectLiveSessions', () => {
  it('合并两引擎、排序、按 profile 贴资源与阻塞、needs-attention 优先', async () => {
    const r = await collectLiveSessions(deps as never)
    expect(r.available).toBe(true)
    expect(r.rows.map(x => x.id)).toEqual(['z1', 'h1', 'h2'])
    const h1 = r.rows.find(x => x.id === 'h1')!
    expect(h1.state).toBe('needs-attention')
    expect(h1.cpuPct).toBe(4)
    expect(h1.resourceScope).toBe('profile')
    expect(h1.blockedCards).toBe(2)
    const z1 = r.rows.find(x => x.id === 'z1')!
    expect(z1.costUsd).toBeNull()
    expect(z1.cpuPct).toBeNull()
  })

  it('看板源不可用 → blockedCards:null（不填 0）', async () => {
    const r = await collectLiveSessions({
      ...deps,
      kanban: vi.fn(async () => ({ available: false, byAssignee: new Map(), note: 'no db' })),
    } as never)
    expect(r.rows.length).toBeGreaterThan(0)
    expect(r.rows.every(x => x.blockedCards === null)).toBe(true)
    expect(r.totals.blockedCards).toBeNull()
  })

  it('默认 zcode 读取：真实 SQLite 行映射，成本恒 null', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'live-zcode-'))
    const file = join(dir, 'db.sqlite')
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(file)
    db.exec('CREATE TABLE session (id TEXT PRIMARY KEY, title TEXT, directory TEXT, task_type TEXT, parent_id TEXT, time_created INTEGER, time_updated INTEGER)')
    db.exec('CREATE TABLE turn_usage (session_id TEXT, turn_id TEXT, status TEXT, started_at INTEGER, input_tokens INTEGER, output_tokens INTEGER, reasoning_tokens INTEGER, cache_creation_input_tokens INTEGER, cache_read_input_tokens INTEGER)')
    db.exec('CREATE TABLE model_usage (session_id TEXT, provider_id TEXT, model_id TEXT)')
    db.exec('CREATE TABLE tool_usage (session_id TEXT, tool_name TEXT)')
    db.prepare('INSERT INTO session VALUES (?,?,?,?,?,?,?)').run('z1', 'Z', '/lab/ws', '', null, now - 1000, now - 1000)
    db.prepare('INSERT INTO turn_usage VALUES (?,?,?,?,?,?,?,?,?)').run('z1', 't1', 'ok', now - 1000, 10, 20, 0, 0, 0)
    db.prepare('INSERT INTO model_usage VALUES (?,?,?)').run('z1', 'p', 'm')
    db.prepare('INSERT INTO tool_usage VALUES (?,?)').run('z1', 'bash')
    db.close()
    const before = process.env.ZCODE_CLI_DB
    process.env.ZCODE_CLI_DB = file
    try {
      const r = await collectLiveSessions({
        now: () => now,
        hermes: vi.fn(async () => ({ available: false, rows: [] })),
        process: vi.fn(async () => ({ available: false, byProfile: new Map() })),
        kanban: vi.fn(async () => ({ available: false, byAssignee: new Map() })),
        obs: vi.fn(async () => ({ available: false, sessions: null, toolFailureRate: null, cacheHitRate: null, rateLimit429Rate: null })),
      } as never)
      const z = r.rows.find(x => x.id === 'z1')!
      expect(z.tokens).toBe(30)
      expect(z.costUsd).toBeNull()
      expect(z.state).toBe('working')
    } finally {
      if (before === undefined) delete process.env.ZCODE_CLI_DB
      else process.env.ZCODE_CLI_DB = before
    }
  })

  it('两源都缺席 → available:false、rows 空、源状态如实', async () => {
    const r = await collectLiveSessions({
      ...deps,
      hermes: vi.fn(async () => ({ available: false, rows: [], note: 'no db' })),
      zcode: vi.fn(async () => ({ available: false, rows: [], note: 'no db' })),
    } as never)
    expect(r.available).toBe(false)
    expect(r.rows).toEqual([])
    expect(r.sources.find(s => s.id === 'hermes')).toMatchObject({ available: false, note: 'no db' })
  })
})
