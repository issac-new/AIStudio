// custom/server/friction/discovery.ts
// 摩擦候选发现（三篇吸收 L034 实施批；spec 2026-12-03-dispatch-origin-friction-discovery-impl.md D5-D7）。
// 范式来源：美团 AIDE L3「会话采集清洗→信号检测→LLM Judge」与蚂蚁阿福外循环——本模块只做
// 「信号检测」这一段，且是人触发形态：用户点按钮 → 时间窗内最近 N 个会话 → 确定性信号打分置顶。
// 不调模型、不写盘、无定时任务；L033 规格 §2「首轮无 cron、无环境事件监听、无自动全库扫描」不动。
//
// 边界纪律：
//   - 只复用 source.ts 的读面（时间窗列举＋二次归属复查）与 turns.ts 的对话轮重建，不另开读路径；
//   - 候选响应不带会话正文：只有 sessionId、标题、分数、信号计数与人话理由（L033 存档纪律）；
//   - 分数只用于置顶，不是质量结论；候选进入分析仍须人勾选并确认模型使用；
//   - 阈值是起始值（spec D6），没有真实候选样本前不接 env、不进门禁。
import { buildTurns } from './turns'
import { listAccessibleSessions, readSelectedMessages, type FrictionActor, type SessionRef } from './source'
import type { ConversationTurn, SessionSource } from './types'

/** 信号阈值（spec D6）。全部确定性，可逐项复算。 */
export const DISCOVERY_THRESHOLDS = {
  /** 同名工具连续失败达到此串长记信号。 */
  failureStreak: 2,
  /** 串长计分封顶。 */
  streakCap: 4,
  /** 单轮工具调用数达到此值记信号。 */
  heavyTurnTools: 12,
  /** 工具失败率下限（配合 minCallsForRate）。 */
  highFailureRate: 0.5,
  /** 计算失败率所需的最少工具调用数。 */
  minCallsForRate: 4,
} as const

/** 扫描上限（spec D5）：人触发也要有界，响应如实报告扫描面。 */
export const DISCOVERY_DEFAULTS = { days: 7, maxSessions: 30, limit: 10, maxMessagesPerSession: 600 } as const
export const DISCOVERY_MAX = { days: 90, maxSessions: 100, limit: 50 } as const

export interface SessionSignals {
  turnCount: number
  toolCalls: number
  toolFailures: number
  /** 同名工具连续 ok=false 的最长串。 */
  maxFailureStreak: number
  /** 某轮里某工具失败后，同名工具在该轮内再次被调用的轮数。 */
  retryTurns: number
  /** 工具调用数达到 heavyTurnTools 的轮数。 */
  heavyTurns: number
  /** 工具失败率 ≥ highFailureRate 且 toolCalls ≥ minCallsForRate。 */
  highFailureRate: boolean
}

export interface SessionScore {
  score: number
  signals: SessionSignals
  /** 人话理由，带数字；score>0 时至少一条。 */
  reasons: string[]
}

export interface DiscoveryCandidate extends SessionScore {
  sessionId: string
  title?: string
}

/** 一组对话轮 → 信号与分数。纯函数，无 IO。 */
export function scoreSession(turns: ConversationTurn[]): SessionScore {
  let toolCalls = 0
  let toolFailures = 0
  let maxFailureStreak = 0
  let retryTurns = 0
  let heavyTurns = 0
  for (const turn of turns) {
    const tools = turn.tools
    toolCalls += tools.length
    if (tools.length >= DISCOVERY_THRESHOLDS.heavyTurnTools) heavyTurns += 1
    // 连续失败串：只数同名工具的连续失败；换工具或成功即断串
    let streak = 0
    let streakTool: string | null = null
    // 重试：本轮回看，某工具失败后同名工具再次被调用即记一次（每轮最多记一次）
    let retried = false
    const failedTools = new Set<string>()
    for (const call of tools) {
      if (!call.ok) {
        toolFailures += 1
        if (streakTool === call.name) streak += 1
        else { streak = 1; streakTool = call.name }
        if (streak > maxFailureStreak) maxFailureStreak = streak
        failedTools.add(call.name)
        continue
      }
      if (failedTools.has(call.name)) retried = true
      streak = 0
      streakTool = null
    }
    if (retried) retryTurns += 1
  }
  const highFailureRate = toolCalls >= DISCOVERY_THRESHOLDS.minCallsForRate
    && toolCalls > 0 && toolFailures / toolCalls >= DISCOVERY_THRESHOLDS.highFailureRate
  const t = DISCOVERY_THRESHOLDS
  let score = 0
  const reasons: string[] = []
  if (maxFailureStreak >= t.failureStreak) {
    score += 3 * Math.min(maxFailureStreak, t.streakCap)
    reasons.push(`同一工具连续失败 ${maxFailureStreak} 次`)
  }
  if (retryTurns > 0) {
    score += 2 * retryTurns
    reasons.push(`工具失败后在同一轮反复重试，共 ${retryTurns} 轮`)
  }
  if (heavyTurns > 0) {
    score += heavyTurns
    reasons.push(`${heavyTurns} 轮的工具调用达到 ${t.heavyTurnTools} 次以上`)
  }
  if (highFailureRate) {
    score += 2
    reasons.push(`工具失败率 ${Math.round((toolFailures / toolCalls) * 100)}%（${toolFailures}/${toolCalls}）`)
  }
  return {
    score,
    signals: { turnCount: turns.length, toolCalls, toolFailures, maxFailureStreak, retryTurns, heavyTurns, highFailureRate },
    reasons,
  }
}

/** 多会话打分排序：只留 score>0；分数降序、sessionId 升序兜底（确定性）。纯函数。 */
export function rankSessions(entries: Array<{ sessionId: string; title?: string; turns: ConversationTurn[] }>): DiscoveryCandidate[] {
  const out: DiscoveryCandidate[] = []
  for (const e of entries) {
    const s = scoreSession(e.turns)
    if (s.score <= 0) continue
    out.push({ sessionId: e.sessionId, ...(e.title ? { title: e.title } : {}), ...s })
  }
  out.sort((a, b) => b.score - a.score || (a.sessionId < b.sessionId ? -1 : a.sessionId > b.sessionId ? 1 : 0))
  return out
}

export interface DiscoverInput {
  actor: FrictionActor
  source: SessionSource
  profile: string | null
  /** 时间窗（天）；缺省 7，上限 90。 */
  days?: number
  /** 最多扫描的会话数（按最近活跃取前 N）；缺省 30，上限 100。 */
  maxSessions?: number
  /** 返回候选数上限；缺省 10，上限 50。 */
  limit?: number
}

export interface DiscoverDeps {
  /** 测试注入；缺省走 source.ts 真读面。 */
  list?: typeof listAccessibleSessions
  read?: typeof readSelectedMessages
  /** 单会话消息数超过即跳过并计数（避免把超长会话整段读进内存）；缺省 600。 */
  maxMessagesPerSession?: number
}

export interface DiscoverOk {
  available: true
  days: number
  /** 时间窗内会话总数。 */
  total: number
  /** 实际打分的会话数。 */
  scanned: number
  /** 因消息数超过上限跳过的会话数。 */
  skipped: number
  /** 会话总数超过扫描上限时为 true（只看了最近 maxSessions 个）。 */
  truncated: boolean
  candidates: DiscoveryCandidate[]
  boundary: string
}

export type DiscoverResult = DiscoverOk | { available: false; reason: string }

export const DISCOVERY_BOUNDARY = '候选发现只按确定性信号置顶，不调模型、不写盘；分数不是质量结论，分析仍须人勾选并确认模型使用。'

function clampInt(raw: unknown, fallback: number, max: number): number {
  const n = Math.trunc(Number(raw))
  return Number.isFinite(n) && n >= 1 ? Math.min(n, max) : fallback
}

/** 人触发的候选发现：列举 → 读消息 → 重建对话轮 → 打分排序。零模型、零写盘。 */
export async function discoverCandidates(input: DiscoverInput, deps: DiscoverDeps = {}): Promise<DiscoverResult> {
  const days = clampInt(input.days, DISCOVERY_DEFAULTS.days, DISCOVERY_MAX.days)
  const maxSessions = clampInt(input.maxSessions, DISCOVERY_DEFAULTS.maxSessions, DISCOVERY_MAX.maxSessions)
  const limit = clampInt(input.limit, DISCOVERY_DEFAULTS.limit, DISCOVERY_MAX.limit)
  const maxMessages = clampInt(deps.maxMessagesPerSession, DISCOVERY_DEFAULTS.maxMessagesPerSession, Number.MAX_SAFE_INTEGER)
  const list = deps.list ?? listAccessibleSessions
  const read = deps.read ?? readSelectedMessages

  const listed = await list(input.actor, input.source, input.profile, { days })
  if (!listed.available) return { available: false, reason: listed.reason ?? 'source_unavailable' }

  const total = listed.rows.length
  const picked = listed.rows.slice(0, maxSessions)
  const toRead: SessionRef[] = []
  let skipped = 0
  for (const ref of picked) {
    if (typeof ref.messageCount === 'number' && ref.messageCount > maxMessages) { skipped += 1; continue }
    toRead.push(ref)
  }
  const groups = toRead.length > 0 ? await read(input.actor, toRead, { source: input.source, profile: input.profile }) : []
  const titleOf = new Map(toRead.map(r => [r.sessionId, r.title]))
  const candidates = rankSessions(groups.map(g => ({
    sessionId: g.sessionId,
    ...(titleOf.get(g.sessionId) ? { title: titleOf.get(g.sessionId) } : {}),
    turns: buildTurns(g.messages).turns,
  })))
  return {
    available: true,
    days,
    total,
    scanned: groups.length,
    skipped,
    truncated: total > picked.length,
    candidates: candidates.slice(0, limit),
    boundary: DISCOVERY_BOUNDARY,
  }
}
