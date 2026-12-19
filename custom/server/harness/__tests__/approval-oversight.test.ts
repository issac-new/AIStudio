// 判断负载读数单元（2026-12-19 吸收 L054，同日真实数据后续修正与英文文案）：纯函数各维度、阈值两头、
// 截断、零数据、来源读取状态、裁决词分类与创建时刻；中英两张文案表成对、英文回包不含汉字。
import { describe, it, expect } from 'vitest'
import {
  OVERSIGHT_QUERY_LIMIT,
  OVERSIGHT_TEXT,
  OVERSIGHT_TOP_N,
  STORM_THRESHOLD_PER_SESSION_DAY,
  buildApprovalOversight,
  classifyApprovalDecision,
  createdAtMs,
  dayStampOf,
} from '../approval-oversight'
import { APPROVAL_DECISIONS } from '../../approval-rules/approval-domain'
import { APPROVE_DECISIONS, DENY_DECISIONS } from '../../autonomygov/dualsign'
import type { PolicyDecisionEntry } from '../../toolpipeline/policy-decisions'
import type { PendingItem } from '../../approval-inbox/pending-sources'
import type { ApprovalLogEntry } from '../../approval-inbox/approval-log'

const NOW = new Date(2026, 11, 19, 12, 0, 0).getTime()
const HOUR = 3_600_000
const DAY = 86_400_000

let seq = 0
const entry = (over: Partial<PolicyDecisionEntry> = {}): PolicyDecisionEntry => ({
  ts: NOW - (++seq) * 1000,
  tool: 'terminal_exec',
  sessionId: 's-1',
  enforcing: true,
  allow: true,
  rule: 'mode-pass',
  ...over,
})

const pending = (createdAt: number, risk: PendingItem['risk'] = 'medium'): PendingItem => ({
  id: `cmd-${createdAt}-${risk}`,
  kind: 'command',
  title: '跑一条命令',
  detail: 'npm test',
  createdAt,
  risk,
})

const log = (over: Partial<ApprovalLogEntry> = {}): ApprovalLogEntry => ({
  id: `log-${++seq}`,
  ts: NOW,
  actor: '张三',
  targetKind: 'command',
  targetId: 'cmd-1',
  targetTitle: '跑一条命令',
  decision: 'reject',
  ...over,
})

const build = (decisions: PolicyDecisionEntry[], over: Partial<Parameters<typeof buildApprovalOversight>[0]> = {}) =>
  buildApprovalOversight({ now: NOW, windowDays: 7, total: decisions.length, decisions, pending: [], approvalLog: [], ...over })

describe('判断负载读数：零数据与按日', () => {
  it('什么都没有但三个来源都读到了：可用，「没有记录」由 decisions.available 说明；最旧等待与理由占比为 null', () => {
    const r = build([])
    expect(r.available).toBe(true)
    expect(r.sources).toEqual({ decisions: 'ok', pending: 'ok', approvalLog: 'ok' })
    expect(r.decisions).toEqual({ available: false, analyzed: 0, total: 0, truncated: false, withoutSession: 0, allow: 0, deny: 0, approvalDemand: 0, unrestrictedBrowser: 0 })
    expect(r.byDay).toEqual([])
    expect(r.byRule).toEqual([])
    expect(r.byTool).toEqual([])
    expect(r.bySession).toEqual([])
    expect(r.storms).toBe(0)
    expect(r.pending).toEqual({ total: 0, byRisk: { high: 0, medium: 0, low: 0 }, oldestAgeMinutes: null, over24h: 0, withoutTimestamp: 0 })
    expect(r.noteCoverage).toEqual({ humanRejections: 0, withNote: 0, rate: null })
  })

  it('三个来源都读不到才算不可用；读不到的来源在 sources 里标出来，调用方没给 sources 按都读到算', () => {
    const all = build([entry()], {
      pending: [pending(NOW - HOUR)],
      approvalLog: [log()],
      sources: { decisions: 'failed', pending: 'failed', approvalLog: 'failed' },
    })
    expect(all.available).toBe(false)
    expect(all.sources).toEqual({ decisions: 'failed', pending: 'failed', approvalLog: 'failed' })
    const some = build([], { sources: { decisions: 'ok', pending: 'failed', approvalLog: 'degraded' } })
    expect(some.available).toBe(true)
    expect(some.sources).toEqual({ decisions: 'ok', pending: 'failed', approvalLog: 'degraded' })
    // 纯函数不因为读不到就改数字；哪些数字不能当读数由区块按 sources 决定。
    expect(some.pending.total).toBe(0)
  })

  it('按日统计放行、拒绝与人审需求；日戳是本地日期并升序', () => {
    const r = build([
      entry({ ts: NOW - DAY, allow: true, rule: 'mode-pass' }),
      entry({ ts: NOW - DAY, allow: false, rule: 'mode-off' }),
      entry({ ts: NOW - DAY, allow: false, rule: 'mode-needs-approval' }),
      entry({ ts: NOW, allow: false, rule: 'ladder-approval-point' }),
      entry({ ts: NOW, allow: true, rule: 'policy-allow' }),
    ])
    expect(r.decisions).toMatchObject({ available: true, analyzed: 5, total: 5, truncated: false, allow: 2, deny: 3, approvalDemand: 2 })
    expect(r.byDay.map((d) => d.day)).toEqual([dayStampOf(NOW - DAY), dayStampOf(NOW)])
    expect(r.byDay[0]).toEqual({ day: dayStampOf(NOW - DAY), decisions: 3, allow: 1, deny: 2, approvalDemand: 1 })
    expect(r.byDay[1]).toEqual({ day: dayStampOf(NOW), decisions: 2, allow: 1, deny: 1, approvalDemand: 1 })
  })

  it('「人审需求」只数可走审批桥的四条规则；硬拒绝不算需求', () => {
    const r = build([
      entry({ allow: false, rule: 'policy-require-approval' }),
      entry({ allow: false, rule: 'proactivity-draft-cap' }),
      entry({ allow: false, rule: 'sandbox-path' }),
      entry({ allow: false, rule: 'managed-deny' }),
    ])
    expect(r.decisions.approvalDemand).toBe(2)
    expect(r.decisions.deny).toBe(4)
    expect(r.byRule.find((x) => x.rule === 'sandbox-path')).toMatchObject({ count: 1, denied: 1, approvalDemand: false })
  })
  it('带「网络名单未配置」提示的放行单独计数；拒绝条目与不带提示的不算（P242 只告警）', () => {
    const r = build([
      entry({ tool: 'browser_navigate', advisory: 'network-unconfigured' }),
      entry({ tool: 'browser_navigate', advisory: 'network-unconfigured' }),
      entry({ tool: 'browser_navigate' }),
      entry({ tool: 'git', allow: false, rule: 'mode-off', advisory: 'network-unconfigured' }),
    ])
    expect(r.decisions).toMatchObject({ analyzed: 4, allow: 3, deny: 1, approvalDemand: 0, unrestrictedBrowser: 2 })
    // 提示只汇成条数，不随读数外扩成明细。
    expect(JSON.stringify(r)).not.toContain('"advisory"')
    expect(build([entry()]).decisions.unrestrictedBrowser).toBe(0)
  })
})

describe('判断负载读数：分布与集中度', () => {
  it('按规则计数并按条数降序；按工具按人审需求降序且只列前十', () => {
    const decisions: PolicyDecisionEntry[] = []
    for (let i = 0; i < 30; i += 1) decisions.push(entry({ rule: 'mode-pass', tool: 't-a' }))
    for (let i = 0; i < 12; i += 1) decisions.push(entry({ rule: 'mode-needs-approval', allow: false, tool: 't-b' }))
    for (let i = 0; i < 5; i += 1) decisions.push(entry({ rule: 'mode-off', allow: false, tool: 't-c' }))
    for (let t = 0; t < 11; t += 1) decisions.push(entry({ rule: 'mode-pass', tool: `t-x${t}`, sessionId: 's-9' }))
    const r = build(decisions)
    expect(r.byRule.map((x) => [x.rule, x.count, x.denied])).toEqual([
      ['mode-pass', 41, 0],
      ['mode-needs-approval', 12, 12],
      ['mode-off', 5, 5],
    ])
    expect(r.byTool.length).toBe(OVERSIGHT_TOP_N)
    // 先按人审需求降序：需求最高的工具排最前，哪怕它的总条数不是最多。
    expect(r.byTool.slice(0, 3).map((x) => x.tool)).toEqual(['t-b', 't-a', 't-c'])
    expect(r.byTool[0]).toEqual({ tool: 't-b', decisions: 12, deny: 12, approvalDemand: 12 })
    expect(r.byTool[1]).toEqual({ tool: 't-a', decisions: 30, deny: 0, approvalDemand: 0 })
    // 十一个各一条的工具只进得了七个（前十减去前面三个）。
    expect(r.byTool.filter((x) => x.tool.startsWith('t-x')).length).toBe(7)
  })

  it('没记工具名的裁决归到「未记工具」，不丢', () => {
    const r = build([entry({ tool: '' })])
    expect(r.byTool).toEqual([{ tool: '（未记工具）', decisions: 1, deny: 0, approvalDemand: 0 }])
  })

  it('按会话集中度：单日人审需求达到阈值标风暴候选，差一次不标；跨日不累加', () => {
    const threshold = STORM_THRESHOLD_PER_SESSION_DAY
    expect(threshold).toBe(20)
    const decisions: PolicyDecisionEntry[] = []
    for (let i = 0; i < threshold; i += 1) decisions.push(entry({ sessionId: 's-storm', rule: 'policy-require-approval', allow: false }))
    for (let i = 0; i < threshold - 1; i += 1) decisions.push(entry({ sessionId: 's-split', ts: NOW - DAY, rule: 'policy-require-approval', allow: false }))
    for (let i = 0; i < 10; i += 1) decisions.push(entry({ sessionId: 's-split', rule: 'policy-require-approval', allow: false }))
    for (let i = 0; i < 3; i += 1) decisions.push(entry({ sessionId: 's-split', rule: 'mode-off', allow: false }))
    for (let i = 0; i < 4; i += 1) decisions.push(entry({ sessionId: undefined, rule: 'policy-require-approval', allow: false }))
    const r = build(decisions)
    expect(r.bySession.map((s) => s.sessionId)).toEqual(['s-split', 's-storm'])
    expect(r.bySession[0]).toEqual({
      sessionId: 's-split', decisions: threshold - 1 + 10 + 3, approvalDemand: threshold - 1 + 10, deny: threshold - 1 + 10 + 3,
      activeDays: 2, peak: { day: dayStampOf(NOW - DAY), approvalDemand: threshold - 1 }, storm: false,
    })
    expect(r.bySession[1]).toMatchObject({ sessionId: 's-storm', approvalDemand: threshold, activeDays: 1, peak: { day: dayStampOf(NOW), approvalDemand: threshold }, storm: true })
    expect(r.storms).toBe(1)
    expect(r.decisions.withoutSession).toBe(4)
  })

  it('风暴候选数在全部会话里数，不只前十', () => {
    const decisions: PolicyDecisionEntry[] = []
    for (let s = 0; s < 12; s += 1) {
      for (let i = 0; i < STORM_THRESHOLD_PER_SESSION_DAY + s; i += 1) {
        decisions.push(entry({ sessionId: `s-${s}`, rule: 'mode-needs-approval', allow: false }))
      }
    }
    const r = build(decisions)
    expect(r.bySession.length).toBe(OVERSIGHT_TOP_N)
    expect(r.storms).toBe(12)
  })
})

describe('判断负载读数：截断、积压与理由', () => {
  it('决策账超过单次查询上限时标截断，已分析条数如实给出', () => {
    const decisions = Array.from({ length: OVERSIGHT_QUERY_LIMIT }, () => entry())
    const r = build(decisions, { total: OVERSIGHT_QUERY_LIMIT + 1500 })
    expect(r.decisions.truncated).toBe(true)
    expect(r.decisions.analyzed).toBe(OVERSIGHT_QUERY_LIMIT)
    expect(r.decisions.total).toBe(OVERSIGHT_QUERY_LIMIT + 1500)
    const full = build([entry()], { total: 1 })
    expect(full.decisions.truncated).toBe(false)
  })

  it('待处理：按风险档计数，最旧等待时长与超 24 小时条数；没有待处理时为 null', () => {
    const r = build([], {
      pending: [
        pending(NOW - 30 * 60_000, 'low'),
        pending(NOW - 25 * HOUR, 'high'),
        pending(NOW - 25 * HOUR, 'medium'),
      ],
    })
    expect(r.pending).toEqual({ total: 3, byRisk: { high: 1, medium: 1, low: 1 }, oldestAgeMinutes: 25 * 60, over24h: 2, withoutTimestamp: 0 })
    expect(r.available).toBe(true)
    expect(r.decisions.available).toBe(false)
  })

  it('待处理项的创建时刻在未来（时钟偏移）时等待时长按 0 计，不出负数', () => {
    const r = build([], { pending: [pending(NOW + 40 * 60_000)] })
    expect(r.pending.oldestAgeMinutes).toBe(0)
  })

  it('理由覆盖率只数人工否决：批准不欠理由，策略否决不算，空理由算没填', () => {
    const r = build([], {
      approvalLog: [
        log({ decision: 'reject', source: 'human', note: '越权改生产配置' }),
        log({ decision: 'reject', source: 'human' }),
        log({ decision: 'request_changes', source: 'human', note: '  需要补测试 ' }),
        log({ decision: 'deny', source: 'human', note: '   ' }),
        log({ decision: 'approve', source: 'human' }),
        log({ decision: 'reject', source: 'policy', note: '红线' }),
        log({ decision: 'denied_for_session' }),
      ],
    })
    expect(r.noteCoverage).toEqual({ humanRejections: 5, withNote: 2, rate: 0.4 })
    const none = build([], { approvalLog: [log({ decision: 'approve', source: 'human' })] })
    expect(none.noteCoverage).toEqual({ humanRejections: 0, withNote: 0, rate: null })
  })

  it('理由覆盖率跟着窗口走：窗口外的旧否决不算进来，窗口边界上的算', () => {
    const outside = build([], { approvalLog: [log({ ts: NOW - 7 * DAY - 1, source: 'human', note: '旧账' })] })
    expect(outside.noteCoverage).toEqual({ humanRejections: 0, withNote: 0, rate: null })
    const inside = build([], { approvalLog: [log({ ts: NOW - 7 * DAY + 1, source: 'human', note: '边界' })] })
    expect(inside.noteCoverage).toEqual({ humanRejections: 1, withNote: 1, rate: 1 })
    const wider = build([], { windowDays: 14, approvalLog: [log({ ts: NOW - 7 * DAY - 1, source: 'human', note: '旧账' })] })
    expect(wider.noteCoverage.humanRejections).toBe(1)
  })

  it('裁决词分类：冻结八态每个词都有明确分类；收件箱、评审与工作台的词各归其位', () => {
    const expected: Record<string, 'approve' | 'reject' | 'other'> = {
      pending: 'other',
      approved_once: 'approve',
      approved_for_session: 'approve',
      approved_scoped: 'approve',
      execpolicy_amendment: 'approve',
      denied_once: 'reject',
      denied_for_session: 'reject',
      hard_blocked: 'reject',
    }
    // 词表加了词而这里没跟着分类，下一行当场转红。
    expect(Object.keys(expected).sort()).toEqual([...APPROVAL_DECISIONS].sort())
    for (const [word, kind] of Object.entries(expected)) expect(classifyApprovalDecision(word), word).toBe(kind)
    // 收件箱自己的批准词与拒绝词（autonomygov 的两张单源清单）也各归其位。
    for (const word of APPROVE_DECISIONS) expect(classifyApprovalDecision(word), word).toBe('approve')
    for (const word of DENY_DECISIONS) expect(classifyApprovalDecision(word), word).toBe('reject')
    for (const word of ['approved']) expect(classifyApprovalDecision(word), word).toBe('approve')
    for (const word of ['denied', 'rejected', 'request_changes']) expect(classifyApprovalDecision(word), word).toBe('reject')
    expect(classifyApprovalDecision('comment')).toBe('other')
    expect(classifyApprovalDecision('没见过的词')).toBe('other')
  })

  it('理由覆盖率数得全也数得准：冻结词表里的否决、工作台的过去式、评审打回都算；代批、规则推断与策略否决不算', () => {
    const r = build([], {
      approvalLog: [
        log({ decision: 'denied_once', note: '越权' }),
        log({ decision: 'hard_blocked', source: 'human' }),
        log({ decision: 'rejected', source: 'human', note: '改了生产配置' }),
        log({ decision: 'denied_for_session' }),
        log({ decision: 'denied_once', source: 'human', strength: 'delegated', note: '代批' }),
        log({ decision: 'reject', source: 'human', strength: 'inferred', note: '规则推断' }),
        log({ decision: 'rejected', source: 'policy' }),
        log({ decision: 'approve', source: 'human', strength: 'explicit' }),
        log({ decision: 'comment', source: 'human' }),
      ],
    })
    expect(r.noteCoverage).toEqual({ humanRejections: 4, withNote: 2, rate: 0.5 })
  })

  it('待处理项的创建时刻：毫秒数与日期文本都认；缺失、0、解析不了的算没有可用时刻；最久等待只在有时刻的条目里取', () => {
    expect(createdAtMs(NOW)).toBe(NOW)
    expect(createdAtMs(0)).toBeNull()
    expect(createdAtMs('2026-12-19T00:00:00Z')).toBe(Date.parse('2026-12-19T00:00:00Z'))
    expect(createdAtMs('不是日期')).toBeNull()
    expect(createdAtMs(null)).toBeNull()
    expect(createdAtMs(undefined)).toBeNull()
    const noTime = (risk: PendingItem['risk']): PendingItem => ({ ...pending(0, risk), createdAt: undefined as unknown as number })
    const r = build([], {
      pending: [
        pending(NOW - 30 * 60_000, 'low'),
        { ...pending(0), createdAt: new Date(NOW - 3 * HOUR).toISOString() as unknown as number },
        { ...pending(0), createdAt: '不是日期' as unknown as number },
        { ...pending(0), createdAt: 0 },
        noTime('medium'),
      ],
    })
    expect(r.pending).toEqual({ total: 5, byRisk: { high: 0, medium: 4, low: 1 }, oldestAgeMinutes: 180, over24h: 0, withoutTimestamp: 3 })
    // 全都没有可用时刻：最久等待为 null，不报 0，也不报非数。
    const none = build([], { pending: [noTime('high')] })
    expect(none.pending).toEqual({ total: 1, byRisk: { high: 1, medium: 0, low: 0 }, oldestAgeMinutes: null, over24h: 0, withoutTimestamp: 1 })
  })

  it('读数自带回答不了的事与阈值', () => {
    const r = build([entry()])
    expect(r.threshold).toEqual({ stormPerSessionDay: STORM_THRESHOLD_PER_SESSION_DAY })
    expect(r.limits.some((l) => l.includes('裁决延迟算不出'))).toBe(true)
    // 理由覆盖率只取审批历史最近 500 条，这个上限要随读数说出来。
    expect(r.limits.some((l) => l.includes('500'))).toBe(true)
    expect(r.windowDays).toBe(7)
  })
})

describe('判断负载读数：英文文案（2026-12-19 L054 后续批）', () => {
  const CJK = /[\u3400-\u9fff]/
  /** 递归收集键路径，只留叶子（字符串、函数、空容器）；带参数的句子是函数叶子，必须两种语言各有一份。 */
  const keyPaths = (o: unknown, prefix = ''): string[] => {
    if (o === null || typeof o !== 'object') return []
    return Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => {
      const path = `${prefix}.${k}`
      if (typeof v === 'function') return [path]
      if (v && typeof v === 'object') return Object.keys(v as object).length ? keyPaths(v, path) : [path]
      return [path]
    })
  }
  /** 所有文字叶子：字符串原样，函数取源码。 */
  const leaves = (o: unknown): string[] => {
    if (typeof o === 'string') return [o]
    if (typeof o === 'function') return [String(o)]
    if (o && typeof o === 'object') return Object.values(o as Record<string, unknown>).flatMap(leaves)
    return []
  }

  it('两张文案表的键路径集合相等，英文表里没有汉字', () => {
    const zhKeys = keyPaths(OVERSIGHT_TEXT.zh).sort()
    const enKeys = keyPaths(OVERSIGHT_TEXT.en).sort()
    expect(enKeys).toEqual(zhKeys)
    // 键路径确实采到了东西（空集合对空集合也相等，那样的相等不算守门）。
    expect(zhKeys.length).toBeGreaterThan(15)
    expect(zhKeys).toContain('.problems.pendingSourceUnreadable')
    expect(leaves(OVERSIGHT_TEXT.en).filter((s) => CJK.test(s))).toEqual([])
  })

  it('英文回包：回答不了的事与「没记工具名」的归并都是英文；计数照常', () => {
    const r = build([entry({ tool: '' }), entry()], { locale: 'en' })
    expect(r.limits).toEqual(OVERSIGHT_TEXT.en.limits)
    expect(r.byTool.map((t) => t.tool)).toEqual(['(tool not recorded)', 'terminal_exec'])
    expect(JSON.stringify(r)).not.toMatch(CJK)
  })

  it('中文回包逐字不变；缺省语言与显式 zh 相等', () => {
    const implicit = build([entry({ tool: '' })])
    const explicit = build([entry({ tool: '' })], { locale: 'zh' })
    expect(explicit).toEqual(implicit)
    expect(implicit.limits).toEqual(OVERSIGHT_TEXT.zh.limits)
    expect(implicit.byTool[0].tool).toBe('（未记工具）')
  })

  it('带数量的英文说明：1 用单数，其余用复数（读不到的日文件、被跳过的坏行）', () => {
    const p = OVERSIGHT_TEXT.en.problems
    expect(p.ledgerBrokenLines(1)).toBe('1 corrupt decision-ledger line was skipped; counts in the window may be low')
    expect(p.ledgerBrokenLines(2)).toBe('2 corrupt decision-ledger lines were skipped; counts in the window may be low')
    expect(p.ledgerAllUnreadable(1, '2026-12-19')).toBe('All 1 decision-ledger day file in the window is unreadable (2026-12-19); no reading this time')
    expect(p.ledgerAllUnreadable(2, '2026-12-18, 2026-12-19')).toBe('All 2 decision-ledger day files in the window are unreadable (2026-12-18, 2026-12-19); no reading this time')
    expect(p.ledgerSomeUnreadable(1, '2026-12-19')).toBe('1 decision-ledger day file is unreadable (2026-12-19); counts in the window may be low')
    expect(p.ledgerSomeUnreadable(3, 'a, b, c')).toBe('3 decision-ledger day files are unreadable (a, b, c); counts in the window may be low')
  })
})
