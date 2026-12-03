// custom/server/friction/__tests__/discovery.test.ts
// 摩擦候选发现守门（spec 2026-12-03-dispatch-origin-friction-discovery-impl.md D5-D7）。
// 变异探针锚点：
//   - 删掉 scoreSession 的连续失败计分 → 「同名工具连续失败」用例必须 FAIL；
//   - rankSessions 改为不排序 → 「分数降序、同分按 sessionId」用例必须 FAIL；
//   - discoverCandidates 删掉 messageCount 上限 → 「过长会话跳过并计数、不读消息」用例必须 FAIL。
import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  DISCOVERY_BOUNDARY, DISCOVERY_DEFAULTS, discoverCandidates, rankSessions, scoreSession,
} from '../discovery'
import { buildTurns } from '../turns'
import type { SourceMessage } from '../types'
import type { SessionRef } from '../source'

const actor = { id: 'u1', username: 'u1', role: 'user', profiles: [] }

/** 合成消息：每轮 = 一条真实用户行 + 若干工具行（name/ok 由用例给定）。经真实 buildTurns 重组。 */
function messages(sessionId: string, turns: Array<{ user: string; tools: Array<{ name: string; ok: boolean }> }>): SourceMessage[] {
  const out: SourceMessage[] = []
  let id = 1
  let ts = 1000
  for (const t of turns) {
    out.push({ id: id++, eventId: `${sessionId}:${id - 1}`, sessionId, role: 'user', content: t.user, timestamp: ts++, toolCalls: [], taskId: null })
    for (const tool of t.tools) {
      out.push({
        // 真实库口径：失败的工具结果也是 role=tool，靠 finish_reason=error（source.ts 折成 ok=false）表达
        id: id++, eventId: `${sessionId}:${id - 1}`, sessionId, role: 'tool', content: '', timestamp: ts++,
        toolName: tool.name, toolCalls: [{ name: tool.name, ok: tool.ok }], taskId: null,
      })
    }
  }
  return out
}

function turnsOf(sessionId: string, spec: Array<{ user: string; tools: Array<{ name: string; ok: boolean }> }>) {
  return buildTurns(messages(sessionId, spec)).turns
}

const ok = (name: string) => ({ name, ok: true })
const bad = (name: string) => ({ name, ok: false })

describe('scoreSession：四个确定性信号', () => {
  it('干净会话：零分、零理由', () => {
    const r = scoreSession(turnsOf('clean', [{ user: 'a', tools: [ok('read_file'), ok('edit_file')] }, { user: 'b', tools: [ok('terminal_exec')] }]))
    expect(r.score).toBe(0)
    expect(r.reasons).toEqual([])
    expect(r.signals).toMatchObject({ turnCount: 2, toolCalls: 3, toolFailures: 0, maxFailureStreak: 0, retryTurns: 0, heavyTurns: 0, highFailureRate: false })
  })

  it('同名工具连续失败 3 次 → 串长 3、分 9（3×串长），理由带数字；串长计分封顶 4', () => {
    const r = scoreSession(turnsOf('streak', [{ user: 'a', tools: [bad('terminal_exec'), bad('terminal_exec'), bad('terminal_exec')] }]))
    expect(r.signals.maxFailureStreak).toBe(3)
    expect(r.score).toBe(9)
    expect(r.reasons).toContain('同一工具连续失败 3 次')
    const capped = scoreSession(turnsOf('streak6', [{ user: 'a', tools: Array.from({ length: 6 }, () => bad('terminal_exec')) }]))
    expect(capped.signals.maxFailureStreak).toBe(6)
    expect(capped.score).toBe(14) // 串分 3 × min(6, 4) = 12，再加高失败率 2（6/6 失败）
  })

  it('串被换工具或一次成功打断：不同工具各失败一次不算串；失败→成功→失败串长为 1', () => {
    const diff = scoreSession(turnsOf('d', [{ user: 'a', tools: [bad('read_file'), bad('terminal_exec')] }]))
    expect(diff.signals.maxFailureStreak).toBe(1)
    const broken = scoreSession(turnsOf('b', [{ user: 'a', tools: [bad('terminal_exec'), ok('terminal_exec'), bad('terminal_exec')] }]))
    expect(broken.signals.maxFailureStreak).toBe(1)
  })

  it('失败后同名工具再来一次 → 重试轮计 1（每轮最多记一次），分 2', () => {
    const r = scoreSession(turnsOf('retry', [
      { user: 'a', tools: [bad('terminal_exec'), ok('terminal_exec'), bad('terminal_exec'), ok('terminal_exec')] },
      { user: 'b', tools: [ok('read_file')] },
    ]))
    expect(r.signals.retryTurns).toBe(1)
    expect(r.score).toBe(2)
  })

  it('单轮工具调用达到 12 次 → 重轮计 1，分 1', () => {
    const r = scoreSession(turnsOf('heavy', [{ user: 'a', tools: Array.from({ length: 12 }, (_, i) => ok(i % 2 ? 'read_file' : 'grep')) }]))
    expect(r.signals.heavyTurns).toBe(1)
    expect(r.score).toBe(1)
    expect(r.reasons[0]).toContain('12 次')
  })

  it('工具失败率 ≥50% 且调用 ≥4 → 高失败率 +2（非连续失败不记串）', () => {
    const r = scoreSession(turnsOf('rate', [{ user: 'a', tools: [bad('read_file'), ok('terminal_exec'), bad('read_file'), ok('terminal_exec')] }]))
    expect(r.signals.highFailureRate).toBe(true)
    expect(r.signals.maxFailureStreak).toBe(1)
    expect(r.reasons).toContain('工具失败率 50%（2/4）')
    expect(r.score).toBe(2) // 只有高失败率 2；read_file 失败后未再调用、terminal_exec 未失败过，不计重试轮
  })

  it('调用数不足 4 不判高失败率（1/1 失败也不判）', () => {
    const r = scoreSession(turnsOf('few', [{ user: 'a', tools: [bad('read_file')] }]))
    expect(r.signals.highFailureRate).toBe(false)
  })
})

describe('rankSessions：只留有信号的，分数降序、同分按 sessionId', () => {
  const entries = [
    { sessionId: 's-mid', title: 'M', turns: turnsOf('s-mid', [{ user: 'a', tools: [bad('t'), ok('t')] }]) },          // 2
    { sessionId: 's-clean', title: 'C', turns: turnsOf('s-clean', [{ user: 'a', tools: [ok('t')] }]) },               // 0
    { sessionId: 's-high', title: 'H', turns: turnsOf('s-high', [{ user: 'a', tools: [bad('t'), bad('t')] }]) },      // 6
    { sessionId: 's-b', turns: turnsOf('s-b', [{ user: 'a', tools: [bad('t'), ok('t')] }]) },                         // 2（与 s-mid 同分）
  ]
  const ranked = rankSessions(entries)
  it('顺序：高分在前，零分剔除，同分按 sessionId 升序；标题透传', () => {
    expect(ranked.map(c => c.sessionId)).toEqual(['s-high', 's-b', 's-mid'])
    expect(ranked[0].title).toBe('H')
    expect(ranked[1].title).toBeUndefined()
  })
  it('确定性：同输入两次结果逐字相同', () => {
    expect(JSON.stringify(rankSessions(entries))).toBe(JSON.stringify(ranked))
  })
})

describe('discoverCandidates：人触发、有界、零模型零写盘', () => {
  const rows: SessionRef[] = [
    { sessionId: 's1', title: '一', messageCount: 10, lastActiveAt: 5 },
    { sessionId: 's2', title: '二', messageCount: 20, lastActiveAt: 4 },
    { sessionId: 's3', title: '三', messageCount: 5000, lastActiveAt: 3 },  // 过长
    { sessionId: 's4', title: '四', messageCount: 8, lastActiveAt: 2 },
  ]
  function deps(overrides: Partial<{ list: ReturnType<typeof vi.fn>; read: ReturnType<typeof vi.fn> }> = {}) {
    const list = vi.fn(async () => ({ available: true, rows }))
    const read = vi.fn(async (_a: unknown, refs: SessionRef[]) => refs.map(ref => ({
      sessionId: ref.sessionId,
      messages: ref.sessionId === 's2'
        ? messages('s2', [{ user: '正文不应外泄-SENTINEL', tools: [bad('terminal_exec'), bad('terminal_exec'), bad('terminal_exec')] }])
        : messages(ref.sessionId, [{ user: '干净', tools: [ok('read_file')] }]),
    })))
    return { list, read, ...overrides }
  }
  const input = { actor, source: 'studio' as const, profile: null }

  it('源缺席如实透传 available:false', async () => {
    const d = deps({ list: vi.fn(async () => ({ available: false, reason: 'studio_db_missing', rows: [] })) })
    expect(await discoverCandidates(input, { list: d.list, read: d.read })).toEqual({ available: false, reason: 'studio_db_missing' })
    expect(d.read).not.toHaveBeenCalled()
  })

  it('过长会话跳过并计数、不读其消息；列举带缺省时间窗；候选只含有信号者且不带正文', async () => {
    const d = deps()
    const r = await discoverCandidates(input, { list: d.list, read: d.read })
    expect(r.available).toBe(true)
    if (!r.available) return
    expect(d.list).toHaveBeenCalledWith(actor, 'studio', null, { days: DISCOVERY_DEFAULTS.days })
    expect(d.read.mock.calls[0][1].map((x: SessionRef) => x.sessionId)).toEqual(['s1', 's2', 's4'])
    expect(r).toMatchObject({ days: 7, total: 4, scanned: 3, skipped: 1, truncated: false })
    expect(r.candidates.map(c => c.sessionId)).toEqual(['s2'])
    expect(r.candidates[0].title).toBe('二')
    expect(r.candidates[0].reasons).toContain('同一工具连续失败 3 次')
    expect(r.boundary).toBe(DISCOVERY_BOUNDARY)
    expect(JSON.stringify(r)).not.toContain('SENTINEL')
  })

  it('会话总数超过扫描上限 → truncated=true 且只读前 N 个；limit 截断候选数；上限夹紧', async () => {
    const many: SessionRef[] = Array.from({ length: 120 }, (_, i) => ({ sessionId: `s${i}`, messageCount: 3, lastActiveAt: 120 - i }))
    const list = vi.fn(async () => ({ available: true, rows: many }))
    const read = vi.fn(async (_a: unknown, refs: SessionRef[]) => refs.map(ref => ({
      sessionId: ref.sessionId,
      messages: messages(ref.sessionId, [{ user: 'a', tools: [bad('t'), bad('t')] }]),
    })))
    const r = await discoverCandidates({ ...input, days: 1000, maxSessions: 1000, limit: 1000 }, { list, read })
    if (!r.available) throw new Error('unreachable')
    expect(r.days).toBe(90)
    expect((read.mock.calls[0][1] as SessionRef[]).length).toBe(100)
    expect(r.truncated).toBe(true)
    expect(r.scanned).toBe(100)
    expect(r.candidates).toHaveLength(50)
  })

  it('全部会话过长 → 不调读面，候选为空', async () => {
    const list = vi.fn(async () => ({ available: true, rows: [{ sessionId: 'big', messageCount: 9999, lastActiveAt: 1 }] }))
    const read = vi.fn()
    const r = await discoverCandidates(input, { list, read })
    expect(r).toMatchObject({ available: true, total: 1, scanned: 0, skipped: 1, candidates: [] })
    expect(read).not.toHaveBeenCalled()
  })

  it('结构守门：模块不引 fs 与模型客户端（零写盘、零模型的结构性保证）', () => {
    const src = readFileSync(resolve(__dirname, '../discovery.ts'), 'utf8')
    expect(src).not.toMatch(/from 'node:fs'|from 'fs'/)
    expect(src).not.toMatch(/model-client/)
    // 只匹配代码形态（注释里会提到「无 cron」）
    expect(src).not.toMatch(/setInterval\(|node-cron|cron\.schedule/)
  })
})
