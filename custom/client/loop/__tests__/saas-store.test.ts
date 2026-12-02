// overlay/custom/client/loop/__tests__/saas-store.test.ts
import { describe, it, expect, vi } from 'vitest'

// Mock pg（vitest 4 起 vi.fn() 不可 new，Pool 须为可构造 class）
vi.mock('pg', () => {
  const mockClient = {
    query: vi.fn().mockResolvedValue({ rows: [] }),
    release: vi.fn(),
  }
  class MockPool {
    connect = vi.fn().mockResolvedValue(mockClient)
    query = vi.fn().mockResolvedValue({ rows: [] })
    end = vi.fn().mockResolvedValue(undefined)
  }
  return { Pool: MockPool }
})

import { SaaSStore } from '../../../server/loop/store/saas-store'
import type { LoopInstance } from '../types'

const verificationIntent: NonNullable<LoopInstance['verificationIntent']> = {
  programmatic: [{ command: 'npm test', expectedExitCode: 0, timeout: 60_000 }],
  judge: null,
  human: { gate: 'on-fail', approvers: ['alice'] },
}

function makeLoop(): LoopInstance {
  return {
    id: 'loop-1', name: 'Loop', goal: 'g', stopCondition: 'done', pattern: 'daily-triage',
    schedule: { mode: 'manual', timezone: 'UTC' }, stage: 'discovery', status: 'idle',
    autonomyLevel: 'L1', stateAdapter: 'saas', verificationIntent,
    createdAt: '2026-12-02T00:00:00.000Z', updatedAt: '2026-12-02T00:00:00.000Z',
    lastTickAt: null, nextTickAt: null,
    budget: { maxCostPerTick: 1, maxCostTotal: 4, killMode: 'throw', warningThreshold: 0.8 },
    stats: { totalIterations: 0, tasksDiscovered: 0, tasksCompleted: 0, tasksBlocked: 0, totalCost: 0, currentIteration: 0 },
  }
}

describe('SaaSStore', () => {
  it('constructs with connection string and tenant ID', () => {
    const store = new SaaSStore({ connectionString: 'postgres://localhost/test', tenantId: 'tenant-a' })
    expect(store).toBeDefined()
  })

  it('init creates schema and RLS policies', async () => {
    const store = new SaaSStore({ connectionString: 'postgres://localhost/test', tenantId: 'tenant-a' })
    // 换成会记下每条语句的假客户端：init 发了什么语句，只能从记下的语句里验
    const queries: string[] = []
    ;(store as unknown as { pool: unknown }).pool = {
      connect: async () => ({
        query: async (text: string) => { queries.push(text); return { rows: [] } },
        release: () => {},
      }),
    }
    await store.init()
    for (const table of ['loops', 'loop_contracts', 'loop_verifications', 'loop_events']) {
      expect(queries.some((sql) => sql.includes(`CREATE TABLE IF NOT EXISTS ${table} (`))).toBe(true)
      expect(queries).toContain(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`)
    }
    expect(queries.filter((sql) => sql.includes('CREATE POLICY IF NOT EXISTS'))).toHaveLength(4)
    expect(queries[0]).toContain('verification_intent JSONB')
    expect(queries[0]).toContain('ALTER TABLE loops ADD COLUMN IF NOT EXISTS verification_intent JSONB;')
  })

  it('persists verificationIntent through INSERT and row mapping', async () => {
    const store = new SaaSStore({ connectionString: 'postgres://localhost/test', tenantId: 'tenant-a' })
    const loop = makeLoop()
    const queries: Array<{ text: string; params?: unknown[] }> = []
    const row = {
      id: loop.id, tenant_id: 'tenant-a', name: loop.name, goal: loop.goal,
      stop_condition: loop.stopCondition, pattern: loop.pattern, schedule: loop.schedule,
      stage: loop.stage, status: loop.status, autonomy_level: loop.autonomyLevel,
      verification_intent: verificationIntent,
      created_at: new Date(loop.createdAt), updated_at: new Date(loop.updatedAt),
      last_tick_at: null, next_tick_at: null, budget: loop.budget, stats: loop.stats,
    }
    const client = {
      query: async (text: string, params?: unknown[]) => {
        queries.push({ text, params })
        return { rows: text.startsWith('SELECT') ? [row] : [] }
      },
      release: () => {},
    }
    ;(store as unknown as { pool: unknown }).pool = { connect: async () => client }
    await store.createLoop(loop)
    const insert = queries.find(q => q.text.startsWith('INSERT INTO loops'))!
    expect(insert.text).toContain('verification_intent')
    expect(insert.params?.[10]).toBe(JSON.stringify(verificationIntent))
    const restored = await store.getLoop(loop.id)
    expect(restored?.verificationIntent).toEqual(verificationIntent)
  })

  it('persists stopCondition and verificationIntent through UPDATE', async () => {
    const store = new SaaSStore({ connectionString: 'postgres://localhost/test', tenantId: 'tenant-a' })
    const queries: Array<{ text: string; params?: unknown[] }> = []
    const client = {
      query: async (text: string, params?: unknown[]) => { queries.push({ text, params }); return { rows: [] } },
      release: () => {},
    }
    ;(store as unknown as { pool: unknown }).pool = { connect: async () => client }
    await store.updateLoop('loop-1', { stopCondition: 'all green', verificationIntent })
    const update = queries.find(q => q.text.startsWith('UPDATE loops'))!
    expect(update.text).toContain('stop_condition')
    expect(update.text).toContain('verification_intent')
    expect(update.params).toContain('all green')
    expect(update.params).toContain(JSON.stringify(verificationIntent))
  })

  it('getLoop returns null for non-existent', async () => {
    const store = new SaaSStore({ connectionString: 'postgres://localhost/test', tenantId: 'tenant-a' })
    const result = await store.getLoop('nonexistent')
    expect(result).toBeNull()
  })

  it('listLoops returns empty array', async () => {
    const store = new SaaSStore({ connectionString: 'postgres://localhost/test', tenantId: 'tenant-a' })
    const loops = await store.listLoops()
    expect(loops).toEqual([])
  })

  it('detectDrift returns false (DB is source of truth)', async () => {
    const store = new SaaSStore({ connectionString: 'postgres://localhost/test', tenantId: 'tenant-a' })
    const report = await store.detectDrift('any')
    expect(report.hasDrift).toBe(false)
  })

  it('close ends the pool', async () => {
    const store = new SaaSStore({ connectionString: 'postgres://localhost/test', tenantId: 'tenant-a' })
    const end = vi.fn()
    ;(store as unknown as { pool: unknown }).pool = { end }
    await store.close()
    expect(end).toHaveBeenCalledTimes(1)
  })
})

// ---------------------------------------------------------------------------
// P3 台账（T4/T7 合并，顺延 P4 清偿）：queryEvents 事件窗口语义统一——
// limit 截断取"最新 N 条、升序返回"（与 local-store.slice(-limit) 同契约）。
// 此前 ASC+LIMIT 取最旧 N 条：stuck 检测（limit 1/20）、loop socket 回放（limit 50）
// 在 saas 形态下窗口整体偏旧，熔断计数少计。本组以伪 pg 捕获 SQL 并验证行序反转。
// ---------------------------------------------------------------------------

describe('SaaSStore.queryEvents — 事件窗口语义（P3 台账：与 local 统一取最新 N）', () => {
  interface Recorded { text: string; params?: unknown[] }

  /** 替换 store 内部 pool 为捕获型假客户端；rows 为 pg 按 SQL 序返回的行 */
  async function callQueryEvents(
    rows: Array<{ payload: { type: string } }>,
    args: { loopId?: string; since?: string; limit?: number } = {},
  ): Promise<{ events: Array<{ type: string }>; queries: Recorded[] }> {
    const store = new SaaSStore({ connectionString: 'postgres://localhost/test', tenantId: 'tenant-a' })
    const queries: Recorded[] = []
    const fakeClient = {
      query: async (text: string, params?: unknown[]) => {
        queries.push({ text, params })
        return { rows }
      },
      release: () => {},
    }
    ;(store as unknown as { pool: unknown }).pool = {
      connect: async () => fakeClient,
    }
    const events = await store.queryEvents(args.loopId ?? 'loop-1', args.since, args.limit)
    return { events: events as Array<{ type: string }>, queries }
  }

  it('limit 截断走 ORDER BY ts DESC + LIMIT（取最新 N）并反转回升序', async () => {
    // pg 按 DESC 序返回（最新在前）——e5/e4/e3 即"5 条事件截最新 3 条"的服务端形态
    const { events, queries } = await callQueryEvents(
      [{ payload: { type: 'e5' } }, { payload: { type: 'e4' } }, { payload: { type: 'e3' } }],
      { limit: 3 },
    )
    const select = queries.find(q => q.text.includes('FROM loop_events'))!
    expect(select.text).toContain('ORDER BY ts DESC, id DESC')
    expect(select.text).toContain('LIMIT')
    expect(select.params).toEqual(['loop-1', 3])
    // 反转回升序：返回序契约与 local-store 一致（时间升序，最新 N 条）
    expect(events.map(e => e.type)).toEqual(['e3', 'e4', 'e5'])
  })

  it('since + limit 组合：since 过滤先行，limit 仍取最新 N（DESC 截后反转）', async () => {
    const { events, queries } = await callQueryEvents(
      [{ payload: { type: 'e4' } }, { payload: { type: 'e3' } }],
      { since: '2026-09-10T00:00:00Z', limit: 2 },
    )
    const select = queries.find(q => q.text.includes('FROM loop_events'))!
    expect(select.text).toContain('ts > $2')
    expect(select.text).toContain('ORDER BY ts DESC, id DESC')
    expect(select.params).toEqual(['loop-1', '2026-09-10T00:00:00Z', 2])
    expect(events.map(e => e.type)).toEqual(['e3', 'e4'])
  })

  it('无 limit：全量维持升序（不截断、不反转）', async () => {
    const { events, queries } = await callQueryEvents(
      [{ payload: { type: 'e1' } }, { payload: { type: 'e2' } }],
    )
    const select = queries.find(q => q.text.includes('FROM loop_events'))!
    expect(select.text).toContain('ORDER BY ts ASC, id ASC')
    expect(select.text).not.toContain('LIMIT')
    expect(events.map(e => e.type)).toEqual(['e1', 'e2'])
  })
})
