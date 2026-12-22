// 14 天冷启动盘点（M25，L058）：纯函数无 IO，只产分桶与导入建议计划，不自动公开任何材料。
// 口径：shared-candidate 仅为共享候选建议，仍需本人显式确认后才进入团队共享。
import type { ColdStartPlan, ColdStartPlanItem, ColdStartTarget, RecentWorkCandidate } from './types'

export const DEFAULT_COLD_START_WINDOW_DAYS = 14
export const DEFAULT_COLD_START_MAX_ITEMS = 50
export const DEFAULT_ACTIVE_WINDOW_MS = 2 * 3600 * 1000
export const DEFAULT_MAX_FILE_BYTES = 20 * 1024 * 1024

const DAY_MS = 86_400_000
const MAX_TITLE_LEN = 120

/** 跳过原因固定优先级：数组按此顺序输出，主原因取第一个命中项，四类互斥计数保证总数守恒。 */
export const COLD_START_REASON_PRIORITY: readonly string[] = [
  'secret-risk',
  'too-large',
  'invalid-meta',
  'outside-window',
  'still-active',
]

export interface RecentWorkImportInput {
  items: readonly RecentWorkCandidate[]
  nowMs: number
  windowDays?: number
  maxItems?: number
  activeWindowMs?: number
  maxBytes?: number
}

interface ResolvedOptions {
  nowMs: number
  windowDays: number
  maxItems: number
  activeWindowMs: number
  maxBytes: number
}

/** 负值、NaN、非有限数回落默认；非负值向下取整后夹到 [min, max]。 */
function normalizeBoundedInt(value: number | undefined, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return fallback
  return Math.min(max, Math.max(min, Math.floor(value)))
}

/** 非有限数或负值回落默认；0 合法保留。 */
function normalizeNonNegative(value: number | undefined, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return fallback
  return value
}

function resolveOptions(input: {
  nowMs: number
  windowDays?: number
  maxItems?: number
  activeWindowMs?: number
  maxBytes?: number
}): ResolvedOptions {
  return {
    nowMs: input.nowMs,
    windowDays: normalizeBoundedInt(input.windowDays, DEFAULT_COLD_START_WINDOW_DAYS, 1, 90),
    maxItems: normalizeBoundedInt(input.maxItems, DEFAULT_COLD_START_MAX_ITEMS, 1, 500),
    activeWindowMs: normalizeNonNegative(input.activeWindowMs, DEFAULT_ACTIVE_WINDOW_MS),
    maxBytes: normalizeNonNegative(input.maxBytes, DEFAULT_MAX_FILE_BYTES),
  }
}

function cleanTitle(raw: string): string {
  const flat = String(raw ?? '').replace(/\s+/g, ' ').trim()
  if (flat.length <= MAX_TITLE_LEN) return flat
  let cut = flat.slice(0, MAX_TITLE_LEN)
  // 避免在 UTF-16 代理对中间截断
  const last = cut.charCodeAt(cut.length - 1)
  if (last >= 0xd800 && last <= 0xdbff) cut = cut.slice(0, -1)
  return cut
}

function classifyResolved(item: RecentWorkCandidate, opts: ResolvedOptions): ColdStartPlanItem {
  const found = new Set<string>()
  if (item.hasSecret === true) found.add('secret-risk')

  const size = item.sizeBytes
  if (typeof size !== 'number' || !Number.isFinite(size) || size < 0) {
    found.add('invalid-meta')
  } else if (size > opts.maxBytes) {
    found.add('too-large')
  }

  const ts = item.updatedAtMs
  const outsideWindow = typeof ts !== 'number' || !Number.isFinite(ts)
    || ts > opts.nowMs
    || opts.nowMs - ts > opts.windowDays * DAY_MS
  if (outsideWindow) {
    found.add('outside-window')
  } else if (opts.nowMs - ts < opts.activeWindowMs) {
    found.add('still-active')
  }

  const reasons = COLD_START_REASON_PRIORITY.filter((r) => found.has(r))
  let target: ColdStartTarget | 'skipped'
  if (reasons.length > 0) {
    target = 'skipped'
  } else if (item.kind === 'memory') {
    target = 'personal-memory'
  } else if (item.isDraftOrProcess === true || item.explicitPrivate === true) {
    target = 'personal-resources'
  } else {
    target = 'shared-candidate'
  }

  return {
    id: item.id,
    title: cleanTitle(item.title),
    target,
    reasons,
    sourceRef: item.sourceRef,
    updatedAtMs: item.updatedAtMs,
  }
}

/** 单条候选判定（纯函数）：供跳过原因核对与预览使用，返回该条全部命中原因（固定优先级序）。 */
export function classifyRecentWorkCandidate(
  item: RecentWorkCandidate,
  input: { nowMs: number; windowDays?: number; activeWindowMs?: number; maxBytes?: number },
): ColdStartPlanItem {
  return classifyResolved(item, resolveOptions({ ...input, maxItems: DEFAULT_COLD_START_MAX_ITEMS }))
}

/**
 * 盘点 14 天近期工作并给出分桶计划（纯函数，不改写入参）：
 * - 先按 id 去重保留 updatedAtMs 最大者，totalCandidates 为去重后候选数；
 * - byTarget 统计全部合格未跳过条目的三桶分布（不含 skipped 键）；
 * - selected 为全部合格条目按 updatedAtMs 降序（平手 id 升序）截取的前 maxItems 条，reasons 均为 []；
 * - overflow 为合格但未进 selected 的条数；
 * - skippedByReason 按每条第一个命中的主原因互斥计数（只出现实际非零的原因键）；
 * 守恒不变量：sum(byTarget) === selected.length + overflow，且 totalCandidates === sum(byTarget) + sum(skippedByReason)。
 */
export function planRecentWorkImport(input: RecentWorkImportInput): ColdStartPlan {
  const opts = resolveOptions(input)

  const byId = new Map<string, RecentWorkCandidate>()
  for (const item of input.items) {
    const prev = byId.get(item.id)
    if (!prev) {
      byId.set(item.id, item)
      continue
    }
    const prevTs = prev.updatedAtMs
    const nextTs = item.updatedAtMs
    // 有限时间戳优先于非有限值；同为有限值取较大者，平手保留先到的一条
    if (Number.isFinite(nextTs) && (!Number.isFinite(prevTs) || nextTs > prevTs)) {
      byId.set(item.id, item)
    }
  }

  const eligible: Array<ColdStartPlanItem & { target: ColdStartTarget }> = []
  const skipped: ColdStartPlanItem[] = []
  for (const item of byId.values()) {
    const entry = classifyResolved(item, opts)
    if (entry.target === 'skipped') {
      skipped.push(entry)
    } else {
      eligible.push({ ...entry, target: entry.target })
    }
  }

  const byTarget: Record<ColdStartTarget, number> = {
    'personal-memory': 0,
    'personal-resources': 0,
    'shared-candidate': 0,
  }
  for (const entry of eligible) byTarget[entry.target] += 1

  const skippedByReason: Record<string, number> = {}
  for (const entry of skipped) {
    const primary = entry.reasons[0]
    if (primary !== undefined) skippedByReason[primary] = (skippedByReason[primary] ?? 0) + 1
  }

  eligible.sort((a, b) => (b.updatedAtMs - a.updatedAtMs) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  const selected: ColdStartPlanItem[] = eligible.slice(0, opts.maxItems).map((entry) => ({
    id: entry.id,
    title: entry.title,
    target: entry.target,
    reasons: [],
    sourceRef: entry.sourceRef,
    updatedAtMs: entry.updatedAtMs,
  }))

  return {
    windowDays: opts.windowDays,
    maxItems: opts.maxItems,
    activeWindowMs: opts.activeWindowMs,
    maxBytes: opts.maxBytes,
    totalCandidates: byId.size,
    byTarget,
    skippedByReason,
    overflow: eligible.length - selected.length,
    selected,
  }
}
