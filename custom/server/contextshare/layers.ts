// 三层摘要与概览刷新节流（L058 M06/M07）：L0 极短、L1 导航、L2 锚点原文。
// clean-room 独立实现；人工 L0 原样保留，自动 L0 按码点截断不破坏代理对。

import { readFileSync, statSync } from 'node:fs'
import { isAbsolute, resolve, sep } from 'node:path'
import type { LayerItem, LayersView, OverviewRefreshAction } from './types'

export const L0_MAX_CHARS = 256
export const L1_MAX_CHARS = 4000
export const DEFAULT_OVERVIEW_SAMPLE_LIMIT = 32
export const DEFAULT_REFRESH_RATIO = 0.1

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

function isValidLayerItem(item: LayerItem): boolean {
  return (
    Number.isInteger(item.startLine) &&
    Number.isInteger(item.endLine) &&
    item.startLine >= 1 &&
    item.endLine >= item.startLine
  )
}

function groupNameOf(item: LayerItem): string {
  return item.group ?? '默认'
}

function truncateCodePoints(text: string, maxChars: number): string {
  const points = Array.from(text)
  if (points.length <= maxChars) return text
  if (maxChars <= 0) return ''
  if (maxChars === 1) return '…'
  return `${points.slice(0, maxChars - 1).join('')}…`
}

function buildAutoL0(title: string, items: LayerItem[]): string {
  const counts = new Map<string, number>()
  for (const item of items) {
    const name = groupNameOf(item)
    counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  const topGroups = [...counts.keys()].sort(compareStrings).slice(0, 4)
  let sentence = `${title}：共 ${items.length} 项`
  if (topGroups.length > 0) {
    sentence += `，${topGroups.map((name) => `${name} ${counts.get(name) ?? 0} 项`).join('、')}`
  }

  let latest: LayerItem | null = null
  for (const item of items) {
    const ts = item.updatedAtMs
    if (typeof ts !== 'number' || !Number.isFinite(ts)) continue
    if (latest === null || ts > (latest.updatedAtMs ?? Number.NEGATIVE_INFINITY)) {
      latest = item
    }
  }
  if (latest !== null) {
    sentence += `；最近更新：${latest.title}`
  }
  sentence += '。'
  return truncateCodePoints(sentence, L0_MAX_CHARS)
}

export function buildLayers(input: {
  title: string
  items: LayerItem[]
  manualAbstract?: string | null
  detail?: 'abstract' | 'overview' | 'full'
  sampleLimit?: number
}): LayersView {
  void input.sampleLimit
  const validItems = input.items.filter((item) => isValidLayerItem(item))
  const invalidAnchors = input.items.length - validItems.length
  const sourceCount = validItems.length

  let l0: string
  let maintenance: 'auto' | 'manual'
  if (typeof input.manualAbstract === 'string' && input.manualAbstract.trim().length > 0) {
    l0 = input.manualAbstract
    maintenance = 'manual'
  } else {
    l0 = buildAutoL0(input.title, validItems)
    maintenance = 'auto'
  }

  const grouped = new Map<string, LayerItem[]>()
  for (const item of validItems) {
    const name = groupNameOf(item)
    const bucket = grouped.get(name)
    if (bucket === undefined) grouped.set(name, [item])
    else bucket.push(item)
  }
  const sortedGroupNames = [...grouped.keys()].sort(compareStrings)
  const sections: string[] = [
    `本页汇总 ${input.title}（共 ${sourceCount} 项有效来源），用于快速了解构成与定位原文。`,
  ]
  for (const name of sortedGroupNames) {
    const bucket = grouped.get(name) ?? []
    const lines = bucket.map((item) => {
      const flatSummary = item.summary.replace(/\s+/g, ' ').trim()
      const shortSummary = truncateCodePoints(flatSummary, 160)
      const srcLabel = item.omitLineSuffix ? item.path : `${item.path}:${item.startLine}-${item.endLine}`
      return `- ${item.title}：${shortSummary}（来源：${srcLabel}）`
    })
    sections.push(`### ${name}\n${lines.join('\n')}`)
  }
  let l1 = `${sections.join('\n\n')}\n\n使用指引：先按上方分组定位条目，再按来源行号读取原文核对。\n`

  let truncatedL1 = false
  if (Array.from(l1).length > L1_MAX_CHARS) {
    const suffix = '\n\n（已按预算截断，完整来源见 L2 锚点列表）'
    const budget = Math.max(0, L1_MAX_CHARS - Array.from(suffix).length)
    l1 = `${Array.from(l1).slice(0, budget).join('')}${suffix}`
    truncatedL1 = true
  }

  const l2Refs = validItems
    .map((item) => ({ path: item.path, startLine: item.startLine, endLine: item.endLine }))
    .sort((a, b) => compareStrings(a.path, b.path) || a.startLine - b.startLine || a.endLine - b.endLine)

  return {
    l0,
    l1,
    l2Refs,
    maintenance,
    l0Chars: Array.from(l0).length,
    l1Chars: Array.from(l1).length,
    sourceCount,
    truncatedL1,
    invalidAnchors,
    effectiveDetail: input.detail === 'abstract' ? 'abstract' : 'overview',
  }
}

export function decideOverviewRefresh(input: {
  l0Changed: boolean
  directChildCount: number
  pendingChanges: number
  sampleLimit?: number
  refreshRatio?: number
  force?: boolean
  hasBaseline?: boolean
}): { action: OverviewRefreshAction; reason: string; nextPendingChanges: number } {
  const sampleLimit =
    typeof input.sampleLimit === 'number' && Number.isFinite(input.sampleLimit) && input.sampleLimit > 0
      ? Math.floor(input.sampleLimit)
      : DEFAULT_OVERVIEW_SAMPLE_LIMIT
  const refreshRatio =
    typeof input.refreshRatio === 'number' && Number.isFinite(input.refreshRatio) && input.refreshRatio > 0
      ? input.refreshRatio
      : DEFAULT_REFRESH_RATIO
  const rawPending = typeof input.pendingChanges === 'number' && Number.isFinite(input.pendingChanges)
    ? Math.floor(input.pendingChanges)
    : 0
  const pending = Math.max(0, rawPending || 0)
  const directChildCount =
    typeof input.directChildCount === 'number' && Number.isFinite(input.directChildCount)
      ? input.directChildCount
      : 0

  if (input.force === true) {
    return { action: 'refresh-now', reason: 'force', nextPendingChanges: 0 }
  }
  if (input.hasBaseline === false) {
    return { action: 'refresh-now', reason: 'no-baseline', nextPendingChanges: 0 }
  }
  if (input.l0Changed !== true) {
    return { action: 'noop', reason: 'l0-unchanged', nextPendingChanges: pending }
  }
  if (directChildCount <= sampleLimit) {
    return { action: 'refresh-now', reason: 'small-directory', nextPendingChanges: 0 }
  }

  const next = pending + 1
  if (directChildCount > 0 && next / directChildCount >= refreshRatio) {
    return { action: 'refresh-now', reason: 'ratio-reached', nextPendingChanges: 0 }
  }
  return { action: 'mark-pending', reason: 'below-ratio', nextPendingChanges: next }
}

export function readL2Excerpt(
  root: string,
  ref: { path: string; startLine: number; endLine: number },
  maxChars?: number,
  contentOverride?: string,
): { path: string; startLine: number; endLine: number; text: string; truncated: boolean } | null {
  const budget = typeof maxChars === 'number' && Number.isFinite(maxChars)
    ? Math.max(100, Math.floor(maxChars))
    : 8000
  if (!ref || !Number.isInteger(ref.startLine) || !Number.isInteger(ref.endLine) || ref.startLine < 1 || ref.endLine < ref.startLine) return null

  let text: string
  let actualEndLine: number
  if (contentOverride !== undefined) {
    // 内存已投影文本模式（生产池 L2 使用）：只切调用方已按权限过滤/脱敏后的字符串，绝不回读磁盘原记录
    const lines = contentOverride.split('\n')
    actualEndLine = lines.length
    text = contentOverride
  } else {
    if (typeof ref.path !== 'string' || !ref.path) return null
    const abs = isAbsolute(ref.path) ? resolve(ref.path) : resolve(root, ref.path)
    if (!isAbsolute(ref.path) && !abs.startsWith(resolve(root) + sep)) return null
    let stat
    try {
      stat = statSync(abs)
    } catch {
      return null
    }
    if (!stat.isFile()) return null
    let raw: string
    try {
      raw = readFileSync(abs, 'utf8')
    } catch {
      return null
    }
    const splitLines = raw.split(/\r?\n/)
    if (splitLines.length > 1 && splitLines[splitLines.length - 1] === '') splitLines.pop()
    const actualLines = raw.length === 0 ? [] : splitLines
    if (ref.startLine > actualLines.length) return null
    actualEndLine = Math.min(ref.endLine, actualLines.length)
    text = actualLines.slice(ref.startLine - 1, actualEndLine).join('\n')
  }

  const codePoints = Array.from(text)
  const truncated = codePoints.length > budget
  const outText = truncated ? codePoints.slice(0, budget).join('') : text
  return {
    path: ref.path,
    startLine: ref.startLine,
    endLine: actualEndLine,
    text: outText,
    truncated,
  }
}
