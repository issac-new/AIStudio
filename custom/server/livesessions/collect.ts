// custom/server/livesessions/collect.ts
// 六源只读聚合：hermes 会话、zcode CLI 会话、fleet 父子、看板阻塞、进程资源、观测信号。
// 缺席一律 available:false；字段缺 null，不把读不到填 0。
import { existsSync } from 'node:fs'
import { resolveStudioDb } from '../harness/cost-accounts'
import { collectAssigneeStats, kanbanReadability, openReadonly } from '../governance/governance-analytics'
import { collectObsSignals } from '../obssignals/collect'
import { readUsageSessions, zcodeUsageDbPath } from '../controllers/ide/zcode-usage'
import { aggregateByProfile, collectProcessResources } from './process-resources'
import { deriveLiveState } from './derive'
import type { LiveEngine, LiveSessionRow, LiveSessionsReport, LiveSourceStatus } from './types'

export interface HermesSourceRow {
  id: string
  title: string
  agent: string | null
  model: string | null
  messageCount: number | null
  toolCalls: number | null
  tokens: number | null
  costUsd: number | null
  lastActiveAt: number | null
  isArchived: boolean
  parentSessionId: string | null
  isSubagent: boolean
  turnErrors?: number
}

export interface ZcodeSourceRow extends HermesSourceRow { turnErrors: number }

export interface HermesSourceResult { available: boolean; rows: HermesSourceRow[]; note?: string }
export interface ZcodeSourceResult { available: boolean; rows: ZcodeSourceRow[]; note?: string }
export interface ProcessSourceResult {
  available: boolean
  byProfile: Map<string, { cpuPct: number; memPct: number; rssKb: number }>
  note?: string
}
export interface KanbanSourceResult {
  available: boolean
  byAssignee: Map<string, { blocked: number; inFlight: number }>
  note?: string
}
export interface ObsSourceResult {
  available: boolean
  sessions: number | null
  toolFailureRate: number | null
  cacheHitRate: number | null
  rateLimit429Rate: number | null
  note?: string
}

export interface LiveDeps {
  now?: () => number
  hermes?: () => Promise<HermesSourceResult>
  zcode?: () => Promise<ZcodeSourceResult>
  process?: () => Promise<ProcessSourceResult>
  kanban?: () => Promise<KanbanSourceResult>
  obs?: () => Promise<ObsSourceResult>
}

function numOrNull(v: unknown): number | null {
  if (v == null) return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

function strOrNull(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const t = v.trim()
  return t ? t : null
}

/** 秒/毫秒统一到毫秒；0/负值按缺锚处理。 */
function msOf(v: unknown): number | null {
  const n = Number(v)
  if (!Number.isFinite(n) || n <= 0) return null
  return n > 1e12 ? n : n * 1000
}

function sumOrNull(values: Array<number | null>): number | null {
  const present = values.filter((v): v is number => v != null)
  if (!present.length) return null
  return present.reduce((a, b) => a + b, 0)
}

async function readHermes(limit: number): Promise<HermesSourceResult> {
  const file = resolveStudioDb()
  if (!file) return { available: false, rows: [], note: 'hermes-web-ui.db 缺席（候选路径均未命中）' }
  let db: any
  try {
    db = await openReadonly(file)
  } catch (e) {
    return { available: false, rows: [], note: `打开失败：${(e as Error).message}` }
  }
  try {
    const cols = (db.prepare('PRAGMA table_info(sessions)').all() as Array<{ name: string }>).map(c => c.name)
    const has = (name: string): boolean => cols.includes(name)
    const col = (name: string): string => has(name) ? name : `NULL AS ${name}`
    const select = [
      'id', col('title'), col('agent'), col('model'), col('message_count'), col('tool_call_count'),
      col('input_tokens'), col('output_tokens'), col('cache_read_tokens'), col('cache_write_tokens'),
      col('estimated_cost_usd'), col('actual_cost_usd'), col('last_active'), col('is_archived'),
      col('parent_session_id'),
    ].join(', ')
    const order = has('last_active') ? 'ORDER BY last_active DESC' : 'ORDER BY rowid DESC'
    const raw = db.prepare(`SELECT ${select} FROM sessions ${order} LIMIT ?`).all(limit) as Array<Record<string, unknown>>
    const rows = raw.map(r => {
      const parent = strOrNull(r.parent_session_id)
      const tokenParts = [r.input_tokens, r.output_tokens, r.cache_read_tokens, r.cache_write_tokens]
        .map(numOrNull)
      const tokens = tokenParts.some(v => v != null)
        ? tokenParts.reduce<number>((sum, v) => sum + (v ?? 0), 0)
        : null
      const cost = numOrNull(r.actual_cost_usd) ?? numOrNull(r.estimated_cost_usd)
      return {
        id: String(r.id ?? ''),
        title: strOrNull(r.title) ?? '（未命名会话）',
        agent: strOrNull(r.agent),
        model: strOrNull(r.model),
        messageCount: numOrNull(r.message_count),
        toolCalls: numOrNull(r.tool_call_count),
        tokens,
        costUsd: cost,
        lastActiveAt: msOf(r.last_active),
        isArchived: Number(r.is_archived) === 1,
        parentSessionId: parent,
        isSubagent: Boolean(parent),
        turnErrors: 0,
      }
    }).filter(r => r.id)
    return { available: true, rows }
  } catch (e) {
    return { available: false, rows: [], note: `读取失败：${(e as Error).message}` }
  } finally {
    try { db?.close() } catch { /* 已关 */ }
  }
}

async function readZcode(limit: number): Promise<ZcodeSourceResult> {
  const file = zcodeUsageDbPath()
  if (!existsSync(file)) return { available: false, rows: [], note: 'zcode CLI 会话库缺席' }
  let db: any
  try {
    db = await openReadonly(file)
  } catch (e) {
    return { available: false, rows: [], note: `打开失败：${(e as Error).message}` }
  }
  try {
    const rows = readUsageSessions(db as never, limit, 0).map(r => ({
      id: r.id,
      title: r.title,
      agent: null,
      model: null,
      // zcode 的「回合」就是一次用户/助手交换，作为 messageCount 口径
      messageCount: r.turns,
      toolCalls: r.toolCalls,
      tokens: r.billedTokens,
      costUsd: null,
      lastActiveAt: msOf(r.lastAt ?? r.timeUpdated),
      isArchived: false,
      parentSessionId: r.parentId,
      isSubagent: r.isSubagent,
      turnErrors: r.turnErrors,
    }))
    return { available: true, rows }
  } catch (e) {
    return { available: false, rows: [], note: `读取失败：${(e as Error).message}` }
  } finally {
    try { db?.close() } catch { /* 已关 */ }
  }
}

async function readProcess(): Promise<ProcessSourceResult> {
  const face = await collectProcessResources()
  return { available: face.ok, byProfile: aggregateByProfile(face.procs), note: face.error }
}

async function readKanban(): Promise<KanbanSourceResult> {
  const readability = await kanbanReadability()
  if (readability.state !== 'readable') {
    return { available: false, byAssignee: new Map(), note: readability.state === 'no_db' ? '看板库缺席' : '看板库不可读' }
  }
  const stats = await collectAssigneeStats()
  const byAssignee = new Map<string, { blocked: number; inFlight: number }>()
  for (const [name, s] of stats) byAssignee.set(name, { blocked: s.blocked, inFlight: s.inFlight })
  return { available: true, byAssignee }
}

function readObs(days: number): ObsSourceResult {
  try {
    const { report } = collectObsSignals(days)
    return {
      available: report.available,
      sessions: report.totals.sessions,
      toolFailureRate: report.totals.toolFailureRate,
      cacheHitRate: report.totals.cacheHitRate,
      rateLimit429Rate: report.totals.rateLimit429Rate,
    }
  } catch (e) {
    return {
      available: false, sessions: null, toolFailureRate: null, cacheHitRate: null, rateLimit429Rate: null,
      note: (e as Error).message.slice(0, 120),
    }
  }
}

export async function collectLiveSessions(
  deps: LiveDeps = {},
  opts: { limit?: number; includeArchived?: boolean; days?: number } = {},
): Promise<LiveSessionsReport> {
  const now = deps.now ?? (() => Date.now())
  const limit = Math.min(100, Math.max(1, Math.round(opts.limit ?? 50)))
  const includeArchived = opts.includeArchived === true
  const days = Math.min(30, Math.max(1, Math.round(opts.days ?? 1)))
  const [hermes, zcode, process, kanban, obs] = await Promise.all([
    (deps.hermes ?? (() => readHermes(200)))(),
    (deps.zcode ?? (() => readZcode(200)))(),
    (deps.process ?? readProcess)(),
    (deps.kanban ?? readKanban)(),
    (deps.obs ?? (() => Promise.resolve(readObs(days))))(),
  ])

  const sources: LiveSourceStatus[] = [
    { id: 'hermes', available: hermes.available, ...(hermes.note ? { note: hermes.note } : {}) },
    { id: 'zcode', available: zcode.available, ...(zcode.note ? { note: zcode.note } : {}) },
    { id: 'fleet', available: hermes.available || zcode.available, note: '父子关系随会话源' },
    { id: 'process', available: process.available, ...(process.note ? { note: process.note } : {}) },
    { id: 'kanban', available: kanban.available, ...(kanban.note ? { note: kanban.note } : {}) },
    { id: 'obs', available: obs.available, ...(obs.note ? { note: obs.note } : {}) },
  ]

  const rows: LiveSessionRow[] = []
  const push = (r: HermesSourceRow, engine: LiveEngine): void => {
    if (!includeArchived && r.isArchived) return
    const agent = r.agent?.trim() || null
    const resource = agent ? process.byProfile.get(agent) : undefined
    const blocked = kanban.available ? (agent ? kanban.byAssignee.get(agent)?.blocked ?? 0 : 0) : null
    const turnErrors = engine === 'hermes' ? 0 : (r.turnErrors ?? 0)
    rows.push({
      id: r.id,
      engine,
      title: r.title,
      agent,
      model: r.model,
      state: deriveLiveState({
        lastActiveAt: r.lastActiveAt,
        messageCount: r.messageCount,
        blockedCards: blocked ?? 0,
        turnErrors,
        now: now(),
      }),
      lastActiveAt: r.lastActiveAt,
      messageCount: r.messageCount,
      toolCalls: r.toolCalls,
      tokens: r.tokens,
      costUsd: r.costUsd,
      cpuPct: resource?.cpuPct ?? null,
      memPct: resource?.memPct ?? null,
      resourceScope: resource ? 'profile' : null,
      parentSessionId: r.parentSessionId,
      isSubagent: r.isSubagent,
      blockedCards: blocked,
      turnErrors,
    })
  }
  for (const r of hermes.rows) push(r, 'hermes')
  for (const r of zcode.rows) push(r, 'zcode')

  rows.sort((a, b) => (b.lastActiveAt ?? 0) - (a.lastActiveAt ?? 0))
  const visible = rows.slice(0, limit)

  return {
    ok: true,
    available: hermes.available || zcode.available,
    generatedAt: now(),
    sources,
    totals: {
      sessions: visible.length,
      working: visible.filter(r => r.state === 'working').length,
      waiting: visible.filter(r => r.state === 'waiting').length,
      needsAttention: visible.filter(r => r.state === 'needs-attention').length,
      tokens: sumOrNull(visible.map(r => r.tokens)),
      costUsd: sumOrNull(visible.map(r => r.costUsd)),
      blockedCards: kanban.available ? visible.reduce((n, r) => n + (r.blockedCards ?? 0), 0) : null,
    },
    rows: visible,
    notes: [
      'CPU/内存按 profile 口径，不是每会话精确值',
      'zcode 的 messageCount 为回合数；无价目，costUsd 恒 null',
      '看板源不可用时 blockedCards 为 null，不填 0',
    ],
  }
}
