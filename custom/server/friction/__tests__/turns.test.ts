// 对话轮重组守门：噪音判定、工具行合并、重复事件去重与投影截断语义。
// 「buildTurns」两例来自 task-1 简报（逐字）；其余为同一语义的负例、排序与投影补强。
import { describe, expect, it } from 'vitest'
import { buildTurns, isRealUser, projectTurnsForModel } from '../turns'
import type { SourceMessage } from '../types'

const row = (partial: Partial<SourceMessage>): SourceMessage => ({
  id: 1, eventId: 'e1', sessionId: 's1', role: 'user', content: '术语不对',
  timestamp: 1, toolCalls: [], taskId: null,
  ...partial,
})

describe('buildTurns', () => {
  it('一条真实 user 开启新轮，工具结果与重复事件不开启新轮', () => {
    const result = buildTurns([
      row({ id: 1, eventId: 'u1', content: '底纹词不是氛围词' }),
      row({ id: 2, eventId: 'a1', role: 'assistant', content: '我先核对' }),
      row({ id: 3, eventId: 't1', role: 'tool', content: 'ok', toolName: 'Read' }),
      row({ id: 4, eventId: 'u2', content: '<task-notification><task-id>x</task-id></task-notification>' }),
      row({ id: 5, eventId: 'a1', role: 'assistant', content: '我先核对' }),
      row({ id: 6, eventId: 'u3', content: '继续' }),
    ])
    expect(result.turns).toHaveLength(2)
    expect(result.turns[0].assistantText).toBe('我先核对')
    expect(result.turns[0].tools).toEqual([{ name: 'Read', ok: true }])
    expect(result.stats.duplicateEvents).toBe(1)
    expect(result.stats.noiseRows).toBe(1)
  })

  it('模型投影逐轮保留首尾证据，超限轮显式标记', () => {
    const { turns } = buildTurns([
      row({ content: '前'.repeat(20) + '中'.repeat(20) + '后'.repeat(20) }),
      row({ id: 2, eventId: 'a2', role: 'assistant', content: '答'.repeat(80) }),
    ])
    const projected = projectTurnsForModel(turns, 100)
    expect(projected.truncatedIds).toEqual([turns[0].id])
    expect(projected.turns[0].userText).toContain('前')
    expect(projected.turns[0].userText).toContain('后')
    expect(JSON.stringify(projected.turns).length).toBeLessThanOrEqual(140)
  })
})

describe('真实 user 判定拒绝伪装行', () => {
  it('toolCallId、tool_result 前缀、system-reminder 与助手系统行都不开启新轮', () => {
    const result = buildTurns([
      row({ id: 1, eventId: 'u1', content: '真问题' }),
      row({ id: 2, eventId: 't2', role: 'user', content: '[{"type":"tool_result","content":"x"}]', toolCallId: 'call-1' }),
      row({ id: 3, eventId: 't3', role: 'user', content: '[{"type":"tool_result","content":"y"}]' }),
      row({ id: 4, eventId: 't4', role: 'user', content: '<system-reminder>背景</system-reminder>' }),
      row({ id: 5, eventId: 't5', role: 'user', content: 'You are running as a chat assistant. 请继续' }),
    ])
    expect(result.turns).toHaveLength(1)
    expect(result.turns[0].userText).toBe('真问题')
    expect(result.turns[0].tools).toEqual([])
    expect(result.stats.noiseRows).toBe(4)
    expect(result.stats.duplicateEvents).toBe(0)
  })

  it('无当前轮的工具行跳过并计入噪音', () => {
    const result = buildTurns([
      row({ id: 1, eventId: 'w1', role: 'tool', content: 'ok', toolName: 'Bash' }),
      row({ id: 2, eventId: 'u1', content: '开始' }),
    ])
    expect(result.turns).toHaveLength(1)
    expect(result.turns[0].tools).toEqual([])
    expect(result.stats.noiseRows).toBe(1)
  })

  it('两条会话混入时，A 会话回复不得挂到 B 会话轮（跨会话守卫）', () => {
    const result = buildTurns([
      row({ id: 1, eventId: 'a-u1', sessionId: 'sA', timestamp: 10, content: 'A问' }),
      row({ id: 2, eventId: 'b-u1', sessionId: 'sB', timestamp: 20, content: 'B问' }),
      row({ id: 3, eventId: 'b-a1', sessionId: 'sB', timestamp: 30, role: 'assistant', content: 'B答' }),
      // A 的回复在 B 轮开启后才到：不得错挂进 B 轮
      row({ id: 4, eventId: 'a-a1', sessionId: 'sA', timestamp: 40, role: 'assistant', content: 'A答' }),
      row({ id: 5, eventId: 'b-t1', sessionId: 'sB', timestamp: 50, role: 'tool', content: 'ok', toolName: 'Read' }),
      row({ id: 6, eventId: 'b-u2', sessionId: 'sB', timestamp: 60, content: 'B问二' }),
      row({ id: 7, eventId: 'b-a2', sessionId: 'sB', timestamp: 70, role: 'assistant', content: 'B答二' }),
    ])
    const turnA = result.turns.filter(t => t.sessionId === 'sA')
    const turnB1 = result.turns.filter(t => t.sessionId === 'sB' && t.userText === 'B问')
    const turnB2 = result.turns.filter(t => t.sessionId === 'sB' && t.userText === 'B问二')
    expect(turnA).toHaveLength(1)
    expect(turnA[0].assistantText).toBe('')
    expect(turnB1).toHaveLength(1)
    expect(turnB1[0].assistantText).toBe('B答')
    expect(turnB1[0].tools).toEqual([{ name: 'Read', ok: true }])
    expect(turnB2[0].assistantText).toBe('B答二')
    // A 的错位回复被守卫拦截，计入噪音
    expect(result.stats.noiseRows).toBe(1)
  })

  it('isRealUser 对伪装行逐一拒绝，正常输入放行', () => {
    expect(isRealUser(row({ content: '正常输入' }))).toBe(true)
    expect(isRealUser(row({ toolCallId: 'call-1', content: 'x' }))).toBe(false)
    expect(isRealUser(row({ content: '[{"type":"tool_result","content":"x"}]' }))).toBe(false)
    expect(isRealUser(row({ content: '<task-notification><task-id>x</task-id></task-notification>' }))).toBe(false)
    expect(isRealUser(row({ content: '<system-reminder>x</system-reminder>' }))).toBe(false)
    expect(isRealUser(row({ content: 'You are running as a chat assistant' }))).toBe(false)
    expect(isRealUser(row({ role: 'assistant', content: '回答' }))).toBe(false)
  })
})

describe('去重与排序', () => {
  it('先按 timestamp 再按 id 排序，assistant 乱序仍并入正确轮', () => {
    const result = buildTurns([
      row({ id: 1, eventId: 'u1', timestamp: 10, content: '第一问' }),
      row({ id: 3, eventId: 'u2', timestamp: 30, content: '第二问' }),
      row({ id: 2, eventId: 'a1', role: 'assistant', timestamp: 20, content: '中间回答' }),
    ])
    expect(result.turns.map(t => t.id)).toEqual(['s1:1', 's1:3'])
    expect(result.turns[0].assistantText).toBe('中间回答')
  })

  it('同 eventId 只保留首行并计入 duplicateEvents', () => {
    const result = buildTurns([
      row({ id: 1, eventId: 'u1', content: '首现' }),
      row({ id: 2, eventId: 'u1', content: '重复' }),
    ])
    expect(result.turns).toHaveLength(1)
    expect(result.turns[0].userText).toBe('首现')
    expect(result.stats.duplicateEvents).toBe(1)
  })

  it('多条 assistant 以换行并入同一轮，endMessageId 随之推进', () => {
    const result = buildTurns([
      row({ id: 1, eventId: 'u1', content: '问' }),
      row({ id: 2, eventId: 'a1', role: 'assistant', content: '答一' }),
      row({ id: 3, eventId: 'a2', role: 'assistant', content: '答二' }),
    ])
    expect(result.turns[0].assistantText).toBe('答一\n答二')
    expect(result.turns[0].endMessageId).toBe(3)
  })
})

describe('projectTurnsForModel', () => {
  it('预算充足时整轮加入且无截断标记', () => {
    const { turns } = buildTurns([
      row({ content: '短问' }),
      row({ id: 2, eventId: 'a1', role: 'assistant', content: '短答' }),
    ])
    const projected = projectTurnsForModel(turns, 10000)
    expect(projected.truncatedIds).toEqual([])
    expect(projected.turns[0]).toEqual({ id: 's1:1', userText: '短问', assistantText: '短答' })
  })

  it('截断轮保留原文首段与末段并以省略号拼接', () => {
    const { turns } = buildTurns([
      row({ content: '甲'.repeat(40) + '乙'.repeat(40) }),
      row({ id: 2, eventId: 'a1', role: 'assistant', content: '丙'.repeat(40) }),
    ])
    const projected = projectTurnsForModel(turns, 100)
    expect(projected.truncatedIds).toEqual([turns[0].id])
    expect(projected.turns[0].userText).toMatch(/^甲+…乙+$/)
    expect(projected.turns[0].assistantText).toMatch(/^丙+…丙+$/)
  })
})
