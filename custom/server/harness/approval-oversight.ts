// custom/server/harness/approval-oversight.ts
// 判断负载读数（2026-12-19 吸收 L054）：Anthropic Institute《Evidence from scaling agents at
// Anthropic》的监督负载与权限请求风暴、高勇《AI 时代，组织该围绕什么重新设计》的判断带宽与
// 瓶颈迁移，四条收缩吸收共用这一个读模型。
// 只读：从执法决策账算每日人审需求与拒绝量、按规则与按工具的分布、按会话的集中度与风暴标记，
// 加上审批收件箱的积压时长与人否决时填理由的覆盖率。口径只有一条——「人审需求」＝执法门判为
// 可走审批桥的拒绝（APPROVAL_CLASS_RULES）。测不到的维度写进 limits，不猜数。

import { APPROVAL_CLASS_RULES } from '../toolpipeline/enforce-gate'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { policyDecisionDir, queryPolicyDecisions, type PolicyDecisionEntry } from '../toolpipeline/policy-decisions'
import { collectPendingItems, type PendingItem, type PendingSourceIssue } from '../approval-inbox/pending-sources'
import { queryApprovalLog, resolveApprovalLogPath, type ApprovalLogEntry } from '../approval-inbox/approval-log'
import { APPROVAL_DECISIONS } from '../approval-rules/approval-domain'
import { APPROVE_DECISIONS, DENY_DECISIONS } from '../autonomygov/dualsign'
import { enCount, enForm, type ReadModelLocale } from './read-model-locale'

/** 单个会话一天内的人审需求达到这个数，标为风暴候选。 */
export const STORM_THRESHOLD_PER_SESSION_DAY = 20
/** 按工具、按会话各只列前这么多。 */
export const OVERSIGHT_TOP_N = 10
/** 决策账单次查询上限（policy-decisions 的硬上限），超出即标截断。 */
export const OVERSIGHT_QUERY_LIMIT = 5000

/** 读模型自己的文案，按语言分两张（2026-12-19 L054 后续批，规格 2026-12-19-harness-readmodels-locale.md）。
 *  数据自带的文字不走这里：收件箱来源名、别的模块抛出的错误原文按原样拼进句子。 */
const zhText = {
  listSep: '、',
  clauseSep: '；',
  noTool: '（未记工具）',
  limits: [
    '裁决延迟算不出：审批历史只记裁决时刻，不记请求时刻',
    '「人要读的产出量」没有数据面，这里用需要人审的裁决数作代理',
    '按会话统计依赖运行时自报的会话标识，未带标识的裁决只计入总量',
    '决策账保留 14 天，窗口再长也只有这些',
    '理由覆盖率只看审批历史里窗口内的记录，而审批历史一次最多取最近 500 条',
  ],
  problems: {
    ledgerAllUnreadable: (count: number, names: string) => `决策账窗口内的 ${count} 个日文件都读不到（${names}），本次没有读数`,
    ledgerSomeUnreadable: (count: number, names: string) => `决策账有 ${count} 个日文件读不到（${names}），窗口内的条数可能偏少`,
    ledgerBrokenLines: (count: number) => `决策账有 ${count} 行损坏被跳过，窗口内的条数可能偏少`,
    decisionsReadFailed: (message: string) => `执法决策账读取失败：${message}`,
    pendingReadFailed: (message: string) => `审批收件箱读取失败：${message}`,
    pendingSourceUnreadable: (source: string, board: string | null, error: string) => `${source}${board ? `（${board}）` : ''}读不到：${error}`,
    approvalLogQuarantined: '审批历史解析失败，加载器已把原文件隔离（同目录 .corrupt-* 后缀），理由覆盖率本次没有读数',
    approvalLogReadFailed: (message: string) => `审批历史读取失败：${message}`,
  },
}
type OversightText = typeof zhText
const enText: OversightText = {
  listSep: ', ',
  clauseSep: '; ',
  noTool: '(tool not recorded)',
  limits: [
    'Decision latency cannot be computed: the approval history records only the decision time, not the request time',
    'There is no data surface for how much output humans must read; the number of decisions that need human approval is used as a proxy',
    'Per-session statistics rely on session ids reported by the runtime; decisions without one are counted only in the totals',
    'The decision ledger is retained for 14 days; a longer window has no more than that',
    'The reason-coverage rate looks only at approval-history records inside the window, and the history is fetched at most 500 most recent entries at a time',
  ],
  problems: {
    ledgerAllUnreadable: (count, names) => `All ${enCount(count, 'decision-ledger day file', 'decision-ledger day files')} in the window ${enForm(count, 'is', 'are')} unreadable (${names}); no reading this time`,
    ledgerSomeUnreadable: (count, names) => `${enCount(count, 'decision-ledger day file', 'decision-ledger day files')} ${enForm(count, 'is', 'are')} unreadable (${names}); counts in the window may be low`,
    ledgerBrokenLines: (count) => `${enCount(count, 'corrupt decision-ledger line', 'corrupt decision-ledger lines')} ${enForm(count, 'was', 'were')} skipped; counts in the window may be low`,
    decisionsReadFailed: (message) => `Failed to read the enforcement decision ledger: ${message}`,
    pendingReadFailed: (message) => `Failed to read the approval inbox: ${message}`,
    pendingSourceUnreadable: (source, board, error) => `${source}${board ? ` (${board})` : ''} is unreadable: ${error}`,
    approvalLogQuarantined: 'The approval history failed to parse; the loader has quarantined the original file (same directory, .corrupt-* suffix); no reason-coverage reading this time',
    approvalLogReadFailed: (message) => `Failed to read the approval history: ${message}`,
  },
}
export const OVERSIGHT_TEXT: Record<ReadModelLocale, OversightText> = { zh: zhText, en: enText }

/** 人工裁决词的分类：批准、推翻、其他（待裁决、只留评）。词都取自既有定义，不另造词表——
 *  approval-rules 的冻结八态、autonomygov 的批准词与拒绝词；另收评审的打回，以及工作台与
 *  人工门落账时写的过去式。批准不欠理由，只有「推翻」才问有没有留原因。 */
export function classifyApprovalDecision(decision: string): 'approve' | 'reject' | 'other' {
  if ((APPROVAL_DECISIONS as readonly string[]).includes(decision)) {
    if (decision.startsWith('denied') || decision === 'hard_blocked') return 'reject'
    return decision === 'pending' ? 'other' : 'approve'
  }
  if (DENY_DECISIONS.includes(decision) || decision === 'rejected' || decision === 'denied' || decision === 'request_changes') return 'reject'
  if ((APPROVE_DECISIONS as readonly string[]).includes(decision) || decision === 'approved') return 'approve'
  return 'other'
}

/** 真人明确做出的否决：来源是人工，授权强度不是代批或规则推断（旧记录没有强度字段，按真人算），
 *  且裁决词属于「推翻」。 */
function isExplicitHumanRejection(e: ApprovalLogEntry): boolean {
  return (e.source ?? 'human') === 'human'
    && (e.strength === undefined || e.strength === 'explicit')
    && classifyApprovalDecision(e.decision) === 'reject'
}

/** 创建时刻：毫秒数原样用，日期文本解析成毫秒数；缺失、0（收件箱在条目没带时刻时补的占位）、
 *  解析不了的都算没有可用时刻，返回 null。 */
export function createdAtMs(value: unknown): number | null {
  let ms: number
  if (typeof value === 'number') ms = value
  else if (typeof value === 'string' && value.trim()) ms = Date.parse(value)
  else return null
  return Number.isFinite(ms) && ms > 0 ? ms : null
}

const MINUTE_MS = 60_000
const DAY_MS = 86_400_000

export interface OversightDay { day: string; decisions: number; allow: number; deny: number; approvalDemand: number }
export interface OversightRule { rule: string; count: number; denied: number; approvalDemand: boolean }
export interface OversightTool { tool: string; decisions: number; deny: number; approvalDemand: number }
export interface OversightSession {
  sessionId: string
  decisions: number
  approvalDemand: number
  deny: number
  activeDays: number
  peak: { day: string; approvalDemand: number }
  storm: boolean
}

/** 一个来源的读取状态：ok＝读到；degraded＝只读到一部分（条数可能偏少）；failed＝读不到。 */
export type OversightSourceState = 'ok' | 'degraded' | 'failed'
export interface OversightSources {
  /** 执法决策账 */
  decisions: OversightSourceState
  /** 审批收件箱的待处理项 */
  pending: OversightSourceState
  /** 审批历史 */
  approvalLog: OversightSourceState
}

export interface ApprovalOversightReport {
  /** 三个来源至少读到一个。都读到了但没有记录时为 true（没有记录由 decisions.available 说明），
   *  三个都读不到才是 false。 */
  available: boolean
  generatedAt: number
  windowDays: number
  /** 决策账在窗口内的读数面 */
  decisions: {
    available: boolean
    analyzed: number
    total: number
    truncated: boolean
    withoutSession: number
    allow: number
    deny: number
    approvalDemand: number
    /** 窗口内放行时带「网络名单未配置」提示的条数：浏览器或委托目标没有域名约束。提示不是裁决，
     *  这些条目已经计入 allow。只告警不拦（吸收总账 P242，2026-12-19 L054 后续批）。 */
    unrestrictedBrowser: number
  }
  byDay: OversightDay[]
  byRule: OversightRule[]
  byTool: OversightTool[]
  bySession: OversightSession[]
  /** 风暴候选会话数（全部会话里数，不只前几名） */
  storms: number
  threshold: { stormPerSessionDay: number }
  pending: {
    total: number
    byRisk: { high: number; medium: number; low: number }
    /** 有可用创建时刻的条目里，最旧一条等了多久；一条都没有时为 null */
    oldestAgeMinutes: number | null
    over24h: number
    /** 没有可用创建时刻的条目数；这些条目算不出等待时长，不计入上面两项 */
    withoutTimestamp: number
  }
  noteCoverage: {
    humanRejections: number
    withNote: number
    /** 填了理由的占比；没有人工否决时为 null */
    rate: number | null
  }
  /** 三个来源各自的读取状态。来源读不到时，由它算出的数字不是读数。 */
  sources: OversightSources
  /** 这个读数回答不了的事 */
  limits: string[]
  /** 采集时读取失败的来源与说明 */
  problems: Record<string, string>
}

export interface ApprovalOversightInput {
  now: number
  windowDays: number
  /** 窗口内决策账的总条数（含因上限没取到的） */
  total: number
  decisions: PolicyDecisionEntry[]
  pending: PendingItem[]
  approvalLog: ApprovalLogEntry[]
  /** 来源读取状态；调用方没给时按都读到算 */
  sources?: OversightSources
  /** 文案语言；调用方没给时按中文 */
  locale?: ReadModelLocale
}

/** 与决策账文件名同一个日戳口径（本地时间）。 */
export function dayStampOf(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** 纯函数：由已采集的三份数据算读数，不做任何读写。 */
export function buildApprovalOversight(input: ApprovalOversightInput): ApprovalOversightReport {
  const { now, decisions, pending, approvalLog } = input
  const sources: OversightSources = input.sources ?? { decisions: 'ok', pending: 'ok', approvalLog: 'ok' }
  // 文案变量不叫 t：循环体里已有按工具累加的 t，重名会在「没记工具名」的分支上踩到暂时性死区。
  const text = OVERSIGHT_TEXT[input.locale ?? 'zh']

  const byDay = new Map<string, OversightDay>()
  const byRule = new Map<string, OversightRule>()
  const byTool = new Map<string, OversightTool>()
  const bySession = new Map<string, { decisions: number; approvalDemand: number; deny: number; days: Map<string, number> }>()
  let allow = 0
  let deny = 0
  let approvalDemand = 0
  let withoutSession = 0
  let unrestrictedBrowser = 0

  for (const e of decisions) {
    const demand = APPROVAL_CLASS_RULES.has(e.rule)
    const day = dayStampOf(e.ts)
    const d = byDay.get(day) ?? { day, decisions: 0, allow: 0, deny: 0, approvalDemand: 0 }
    d.decisions += 1
    if (e.allow) { d.allow += 1; allow += 1 } else { d.deny += 1; deny += 1 }
    if (demand) { d.approvalDemand += 1; approvalDemand += 1 }
    if (e.allow && e.advisory === 'network-unconfigured') unrestrictedBrowser += 1
    byDay.set(day, d)

    const r = byRule.get(e.rule) ?? { rule: e.rule, count: 0, denied: 0, approvalDemand: demand }
    r.count += 1
    if (!e.allow) r.denied += 1
    byRule.set(e.rule, r)

    const tool = e.tool || text.noTool
    const t = byTool.get(tool) ?? { tool, decisions: 0, deny: 0, approvalDemand: 0 }
    t.decisions += 1
    if (!e.allow) t.deny += 1
    if (demand) t.approvalDemand += 1
    byTool.set(tool, t)

    if (!e.sessionId) {
      withoutSession += 1
      continue
    }
    const s = bySession.get(e.sessionId) ?? { decisions: 0, approvalDemand: 0, deny: 0, days: new Map<string, number>() }
    s.decisions += 1
    if (!e.allow) s.deny += 1
    if (demand) {
      s.approvalDemand += 1
      s.days.set(day, (s.days.get(day) ?? 0) + 1)
    }
    bySession.set(e.sessionId, s)
  }

  const sessions: OversightSession[] = [...bySession.entries()].map(([sessionId, s]) => {
    let peak = { day: '', approvalDemand: 0 }
    for (const [day, count] of s.days) {
      if (count > peak.approvalDemand) peak = { day, approvalDemand: count }
    }
    return {
      sessionId,
      decisions: s.decisions,
      approvalDemand: s.approvalDemand,
      deny: s.deny,
      activeDays: s.days.size,
      peak,
      storm: peak.approvalDemand >= STORM_THRESHOLD_PER_SESSION_DAY,
    }
  })
  const byDemand = (a: { approvalDemand: number; decisions: number }, b: { approvalDemand: number; decisions: number }) =>
    b.approvalDemand - a.approvalDemand || b.decisions - a.decisions

  const stamped = pending.map((p) => createdAtMs(p.createdAt)).filter((ms): ms is number => ms !== null)
  const ages = stamped.map((ms) => (now - ms) / MINUTE_MS)
  const byRisk = { high: 0, medium: 0, low: 0 }
  for (const p of pending) byRisk[p.risk === 'high' ? 'high' : p.risk === 'low' ? 'low' : 'medium'] += 1
  // 理由覆盖率跟着窗口走：区块写的是「窗口内没有人工否决」，窗口外的旧否决不能算进来。
  const cutoff = now - input.windowDays * DAY_MS
  const rejections = approvalLog.filter((e) => e.ts >= cutoff && isExplicitHumanRejection(e))
  const withNote = rejections.filter((e) => (e.note ?? '').trim() !== '').length

  return {
    available: Object.values(sources).some((state) => state !== 'failed'),
    sources,
    generatedAt: now,
    windowDays: input.windowDays,
    decisions: {
      available: decisions.length > 0,
      analyzed: decisions.length,
      total: input.total,
      truncated: input.total > decisions.length,
      withoutSession,
      allow,
      deny,
      approvalDemand,
      unrestrictedBrowser,
    },
    byDay: [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day)),
    byRule: [...byRule.values()].sort((a, b) => b.count - a.count || b.denied - a.denied),
    byTool: [...byTool.values()].sort(byDemand).slice(0, OVERSIGHT_TOP_N),
    bySession: sessions.sort(byDemand).slice(0, OVERSIGHT_TOP_N),
    storms: sessions.filter((s) => s.storm).length,
    threshold: { stormPerSessionDay: STORM_THRESHOLD_PER_SESSION_DAY },
    pending: {
      total: pending.length,
      byRisk,
      oldestAgeMinutes: ages.length ? Math.max(0, Math.round(Math.max(...ages))) : null,
      over24h: ages.filter((a) => a > 24 * 60).length,
      withoutTimestamp: pending.length - stamped.length,
    },
    noteCoverage: {
      humanRejections: rejections.length,
      withNote,
      rate: rejections.length ? Math.round((withNote / rejections.length) * 1000) / 1000 : null,
    },
    limits: [...text.limits],
    problems: {},
  }
}

/** 决策账查询把读不到的目录与文件按空账处理、坏行跳过，读数面因此分不清「没有记录」和「读不到」。
 *  这里只读地复核窗口内的日文件（文件名与截止日口径与查询相同），不改既有查询；目录不存在＝还没有账，算读到。 */
function probeDecisionLedger(windowDays: number, now: number, t: OversightText): { failed: boolean; problem: string | null } {
  const cutoffDay = dayStampOf(now - windowDays * DAY_MS)
  try {
    const dir = policyDecisionDir()
    if (!existsSync(dir)) return { failed: false, problem: null }
    const unreadable: string[] = []
    let brokenLines = 0
    let files = 0
    for (const name of readdirSync(dir)) {
      const stamp = /^policy-decisions-(\d{4}-\d{2}-\d{2})\.jsonl$/.exec(name)?.[1]
      if (!stamp || stamp < cutoffDay) continue
      files += 1
      try {
        for (const line of readFileSync(join(dir, name), 'utf8').split('\n')) {
          if (!line) continue
          try {
            const entry = JSON.parse(line) as { ts?: unknown } | null
            if (!entry || typeof entry.ts !== 'number') brokenLines += 1
          } catch {
            brokenLines += 1
          }
        }
      } catch {
        unreadable.push(name)
      }
    }
    if (unreadable.length === files) {
      return { failed: true, problem: t.problems.ledgerAllUnreadable(files, unreadable.join(t.listSep)) }
    }
    if (unreadable.length) {
      return { failed: false, problem: t.problems.ledgerSomeUnreadable(unreadable.length, unreadable.join(t.listSep)) }
    }
    if (brokenLines) return { failed: false, problem: t.problems.ledgerBrokenLines(brokenLines) }
    return { failed: false, problem: null }
  } catch (e) {
    return { failed: true, problem: t.problems.decisionsReadFailed(e instanceof Error ? e.message : String(e)) }
  }
}

/** 生产读数：三份数据各读各的；哪个来源读不到或只读到一部分记进 sources 与 problems，其余照算。 */
export function readApprovalOversight(rawDays: number, now = Date.now(), locale: ReadModelLocale = 'zh'): ApprovalOversightReport {
  const problems: Record<string, string> = {}
  const msg = (e: unknown): string => (e instanceof Error ? e.message : String(e))
  const t = OVERSIGHT_TEXT[locale]
  const sources: OversightSources = { decisions: 'ok', pending: 'ok', approvalLog: 'ok' }
  // 与 queryPolicyDecisions 同一条钳位：读数面写的窗口与实际查的窗口才是同一个。
  const windowDays = Math.min(90, Math.max(1, Math.round(rawDays)))
  let total = 0
  let decisions: PolicyDecisionEntry[] = []
  const ledger = probeDecisionLedger(windowDays, now, t)
  if (ledger.problem) {
    sources.decisions = ledger.failed ? 'failed' : 'degraded'
    problems.decisions = ledger.problem
  }
  try {
    const q = queryPolicyDecisions({ days: windowDays, limit: OVERSIGHT_QUERY_LIMIT }, now)
    total = q.total
    decisions = q.entries
  } catch (e) {
    sources.decisions = 'failed'
    problems.decisions = t.problems.decisionsReadFailed(msg(e))
  }
  let pending: PendingItem[] = []
  const issues: PendingSourceIssue[] = []
  try { pending = collectPendingItems(issues) } catch (e) { sources.pending = 'failed'; problems.pending = t.problems.pendingReadFailed(msg(e)) }
  // 收件箱某个来源降级时聚合不中断，但要把「读不到」随读数外显，不把它当成「没有待处理」。
  if (issues.length) {
    sources.pending = 'degraded'
    problems.pendingSources = issues.map((i) => t.problems.pendingSourceUnreadable(i.source, i.board ?? null, i.error)).join(t.clauseSep)
  }
  let approvalLog: ApprovalLogEntry[] = []
  const logFile = resolveApprovalLogPath()
  try {
    const existed = existsSync(logFile)
    approvalLog = queryApprovalLog(500)
    // 审批历史的加载器遇到损坏文件会先把原文件隔离（改名 .corrupt-*）再按空处理：读前在、读后不在就是这个动作。
    if (existed && !existsSync(logFile)) {
      sources.approvalLog = 'failed'
      problems.approvalLog = t.problems.approvalLogQuarantined
    }
  } catch (e) {
    sources.approvalLog = 'failed'
    problems.approvalLog = t.problems.approvalLogReadFailed(msg(e))
  }
  const report = buildApprovalOversight({ now, windowDays, total, decisions, pending, approvalLog, sources, locale })
  return { ...report, problems }
}
