// 冲突尾注契约与人工结论保护（L058 M14/M15）：clean-room 独立实现。
// 人工记录回写始终使用原始 JSON 切片，不重序列化；校验错误详情不带字段原值。

import type { ContextConflict, MergePageResult, PreparePageResult } from './types'

export const CONFLICTS_MARKER = 'CONTEXT_CONFLICTS'
export const HUMAN_FIX_PLAN = '人工已确认，以当前正文为准'
export const HUMAN_RESOLUTION_BASIS = '人工确认'
export const CONFLICT_FIELDS: readonly string[] = [
  'match_text',
  'problem_description',
  'reason',
  'severity',
  'state',
  'begin_time',
  'fix_plan',
  'fix_time',
  'resolution_basis',
  'conflict_type',
  'resolved_by',
  'owner',
]

const CONFLICT_FIELD_SET: ReadonlySet<string> = new Set(CONFLICT_FIELDS)

class ConflictBlockError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'ConflictBlockError'
    this.code = code
  }
}

function failure(code: string, detail: string): { success: false; code: string; detail: string } {
  return { success: false, code, detail }
}

function isNonEmptyText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isRecordObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

export function isHumanRecord(record: ContextConflict): boolean {
  return record.fix_plan === HUMAN_FIX_PLAN
}

export function validateConflictRecord(
  raw: unknown,
  index: number,
): { success: true; record: ContextConflict } | { success: false; code: string; detail: string } {
  if (!isRecordObject(raw)) {
    return failure('field-set', `record[${index}] must be a plain JSON object`)
  }
  const keys = Object.keys(raw)
  const hasExactFields =
    keys.length === CONFLICT_FIELDS.length &&
    keys.every((key) => CONFLICT_FIELD_SET.has(key)) &&
    CONFLICT_FIELDS.every((field) => Object.prototype.hasOwnProperty.call(raw, field))
  if (!hasExactFields) {
    return failure('field-set', `record[${index}] field set must equal the 12 contract fields without extras`)
  }

  for (const field of ['match_text', 'problem_description', 'reason'] as const) {
    if (!isNonEmptyText(raw[field])) {
      return failure('field-type', `record[${index}] field ${field}: must be a non-empty string`)
    }
  }

  if (raw.severity !== 'high' && raw.severity !== 'medium' && raw.severity !== 'low') {
    return failure('severity-invalid', `record[${index}] field severity: must be high, medium, or low`)
  }
  if (raw.state !== 'fixed' && raw.state !== 'unfixed') {
    return failure('state-invalid', `record[${index}] field state: must be fixed or unfixed`)
  }
  if (raw.conflict_type !== 'human_conclusion' && raw.conflict_type !== 'opinion' && raw.conflict_type !== 'fact') {
    return failure('conflict-type-invalid', `record[${index}] field conflict_type: must be human_conclusion, opinion, or fact`)
  }
  const beginTime = raw.begin_time
  if (typeof beginTime !== 'number' || !Number.isInteger(beginTime) || beginTime < 0) {
    return failure('begin-time-invalid', `record[${index}] field begin_time: must be a non-negative integer (Unix seconds)`)
  }

  if (raw.fix_plan === HUMAN_FIX_PLAN) {
    if (raw.state !== 'fixed' || raw.resolution_basis !== HUMAN_RESOLUTION_BASIS) {
      return failure('human-shape', `record[${index}] field resolution_basis: human fix requires fixed state and human resolution basis`)
    }
  }

  if (raw.state === 'unfixed') {
    if (
      raw.fix_plan !== '' ||
      raw.fix_time !== null ||
      raw.resolution_basis !== '' ||
      raw.resolved_by !== ''
    ) {
      return failure('unfixed-shape', `record[${index}] unfixed record must keep fix fields empty and fix_time null`)
    }
  } else {
    const fixTime = raw.fix_time
    if (
      !isNonEmptyText(raw.fix_plan) ||
      !isNonEmptyText(raw.resolution_basis) ||
      typeof fixTime !== 'number' ||
      !Number.isInteger(fixTime) ||
      fixTime < beginTime ||
      !isNonEmptyText(raw.resolved_by)
    ) {
      return failure('fixed-shape', `record[${index}] fixed record requires non-empty plan, basis, resolver, and integer fix_time >= begin_time`)
    }
  }

  if (raw.owner !== null && (typeof raw.owner !== 'string' || raw.owner.trim().length === 0)) {
    return failure('owner-invalid', `record[${index}] field owner: must be null or a non-empty string`)
  }

  return { success: true, record: { ...(raw as unknown as ContextConflict) } }
}

/** 空白替换保留换行与 UTF-16 长度，保证后续匹配偏移与行号不变。 */
function blankNonNewlines(text: string): string {
  return text.replace(/[^\r\n]/g, ' ')
}

export function searchableBodyOf(markdown: string): string {
  let text = markdown.length > 0 && markdown.charCodeAt(0) === 0xfeff ? markdown.slice(1) : markdown

  // 开头 YAML frontmatter：首行 ---，闭合行 --- 或 ...，缺失闭合行则不当作 frontmatter。
  const firstNewline = text.indexOf('\n')
  const firstLineRaw = firstNewline === -1 ? text : text.slice(0, firstNewline)
  const firstLine = firstLineRaw.endsWith('\r') ? firstLineRaw.slice(0, -1) : firstLineRaw
  if (firstLine === '---') {
    let cursor = firstNewline === -1 ? text.length : firstNewline + 1
    while (cursor <= text.length) {
      const nextNl = text.indexOf('\n', cursor)
      const lineEnd = nextNl === -1 ? text.length : nextNl + 1
      const rawLine = text.slice(cursor, nextNl === -1 ? text.length : nextNl)
      const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine
      if (line === '---' || line === '...') {
        text = blankNonNewlines(text.slice(0, lineEnd)) + text.slice(lineEnd)
        break
      }
      if (nextNl === -1) break
      cursor = nextNl + 1
    }
  }

  return text.replace(/<!--[\s\S]*?-->/g, (comment) => blankNonNewlines(comment))
}

export function parseBlockPayload(payload: string): { records: ContextConflict[]; rawJsons: string[] } {
  const rawJsons: string[] = []
  const records: ContextConflict[] = []
  const len = payload.length
  const isSpace = (ch: string): boolean => ch === ' ' || ch === '\n' || ch === '\r' || ch === '\t'
  let i = 0

  while (i < len && isSpace(payload.charAt(i))) i++
  if (i === len) return { records, rawJsons }

  while (i < len) {
    if (payload.charAt(i) !== '{') {
      throw new ConflictBlockError('outer-array-or-shape', 'conflict trailer payload expects top-level JSON objects separated by commas, not an outer array')
    }
    const start = i
    let depth = 0
    let inString = false
    let escape = false
    let closed = false

    for (; i < len; i++) {
      const ch = payload.charAt(i)
      if (inString) {
        if (escape) {
          escape = false
        } else if (ch === '\\') {
          escape = true
        } else if (ch === '"') {
          inString = false
        }
        continue
      }
      if (ch === '"') {
        inString = true
      } else if (ch === '{') {
        depth++
      } else if (ch === '}') {
        depth--
        if (depth < 0) {
          throw new ConflictBlockError('bad-json', 'unbalanced closing brace in conflict trailer payload')
        }
        if (depth === 0) {
          i++
          closed = true
          break
        }
      }
    }

    if (!closed || depth !== 0 || inString) {
      throw new ConflictBlockError('bad-json', 'unterminated JSON object in conflict trailer payload')
    }

    const raw = payload.slice(start, i)
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      throw new ConflictBlockError('bad-json', 'invalid JSON object in conflict trailer payload')
    }
    if (!isRecordObject(parsed)) {
      throw new ConflictBlockError('outer-array-or-shape', 'each conflict entry must be a JSON object')
    }
    rawJsons.push(raw)
    records.push(parsed as unknown as ContextConflict)

    while (i < len && isSpace(payload.charAt(i))) i++
    if (i === len) break
    if (payload.charAt(i) !== ',') {
      throw new ConflictBlockError('bad-json', 'conflict entries must be separated by exactly one comma')
    }
    i++
    while (i < len && isSpace(payload.charAt(i))) i++
    if (i === len) {
      throw new ConflictBlockError('trailing-comma', 'conflict trailer payload must not end with a trailing comma')
    }
  }

  return { records, rawJsons }
}

export function stripTrailer(markdown: string): string {
  return markdown.replace(/<!--\s*CONTEXT_CONFLICTS\b[\s\S]*?-->/g, '').trimEnd()
}

export function bodyWithoutTrailer(markdown: string): string {
  return stripTrailer(markdown)
}

export function serializeConflictsTrailer(
  records: ContextConflict[],
  rawSlices?: Array<string | null>,
): string {
  const slices = records.map((record, i) => {
    const raw = rawSlices?.[i]
    return typeof raw === 'string' && raw.length > 0 ? raw : JSON.stringify(record, null, 2)
  })
  if (slices.length === 0) {
    return `<!-- ${CONFLICTS_MARKER}\n\n-->\n`
  }
  return `<!-- ${CONFLICTS_MARKER}\n${slices.join(',\n')}\n-->\n`
}

export function prepareContextPage(markdown: string): PreparePageResult {
  const matches = [...markdown.matchAll(/<!--\s*CONTEXT_CONFLICTS\b([\s\S]*?)-->/g)]
  const openers = [...markdown.matchAll(/<!--\s*CONTEXT_CONFLICTS\b/g)]
  if (matches.length !== 1 || openers.length !== 1) {
    return failure('trailer-count', `expected exactly one ${CONFLICTS_MARKER} trailer block at end of page`)
  }
  const match = matches[0]
  if (match === undefined || match.index === undefined) {
    return failure('trailer-count', 'trailer match position missing')
  }
  const matchStart = match.index
  const matchEnd = matchStart + match[0].length
  if (markdown.slice(matchEnd).trim() !== '') {
    return failure('trailer-count', `${CONFLICTS_MARKER} trailer must be the last block in the file`)
  }

  let parsed: { records: ContextConflict[]; rawJsons: string[] }
  try {
    parsed = parseBlockPayload(match[1] ?? '')
  } catch (err) {
    if (err instanceof ConflictBlockError) return failure(err.code, err.message)
    return failure('bad-json', 'failed to parse conflict trailer payload')
  }

  const entries: Array<{ index: number; record: ContextConflict; raw: string }> = []
  for (let i = 0; i < parsed.records.length; i++) {
    const rawRecord = parsed.records[i]
    const checked = validateConflictRecord(rawRecord, i)
    if (!checked.success) return failure(checked.code, checked.detail)
    const rawSlice = parsed.rawJsons[i]
    entries.push({
      index: i,
      record: checked.record,
      raw: typeof rawSlice === 'string' ? rawSlice : JSON.stringify(checked.record),
    })
  }

  const bodyForMatch = searchableBodyOf(markdown.slice(0, matchStart))
  const keptIndices = new Set<number>()
  const humanAnchors = new Set<string>()

  for (const entry of entries) {
    if (!isHumanRecord(entry.record)) continue
    const anchor = entry.record.match_text
    if (anchor.trim().length === 0 || !bodyForMatch.includes(anchor)) {
      return failure(
        'human-anchor-missing',
        `record[${entry.index}] field match_text: human-confirmed anchor is not present in page body`,
      )
    }
    humanAnchors.add(anchor)
    // 人工记录绝不按 match_text 互相去重：同一结论的多条人工确认/补充全部原样保留（P1-4）。
    keptIndices.add(entry.index)
  }

  const autoByAnchor = new Map<string, Array<{ index: number; record: ContextConflict }>>()
  for (const entry of entries) {
    if (isHumanRecord(entry.record)) continue
    const anchor = entry.record.match_text
    if (anchor.trim().length === 0 || !bodyForMatch.includes(anchor)) continue
    const group = autoByAnchor.get(anchor)
    if (group === undefined) {
      autoByAnchor.set(anchor, [{ index: entry.index, record: entry.record }])
    } else {
      group.push({ index: entry.index, record: entry.record })
    }
  }

  for (const [anchor, group] of autoByAnchor) {
    if (humanAnchors.has(anchor)) {
      // 人工锚点组只剔除自动 fixed，保留未决自动记录（可多条）与人工结论并存。
      for (const item of group) {
        if (item.record.state === 'unfixed') keptIndices.add(item.index)
      }
      continue
    }
    const firstUnfixed = group.find((g) => g.record.state === 'unfixed')
    if (firstUnfixed !== undefined) {
      keptIndices.add(firstUnfixed.index)
    } else {
      const first = group[0]
      if (first !== undefined) keptIndices.add(first.index)
    }
  }

  const kept = entries.filter((entry) => keptIndices.has(entry.index))
  const keptRecords = kept.map((entry) => entry.record)
  const keptRawSlices = kept.map((entry) => entry.raw)
  const bodyOut = markdown.slice(0, matchStart).trimEnd()
  const content = (bodyOut.length > 0 ? `${bodyOut}\n\n` : '') + serializeConflictsTrailer(keptRecords, keptRawSlices)

  return {
    success: true,
    content,
    unresolvedCount: keptRecords.filter((record) => record.state === 'unfixed').length,
    droppedCount: entries.length - kept.length,
    humanCount: keptRecords.filter((record) => isHumanRecord(record)).length,
  }
}

export function mergeProtectedConflicts(
  existingMarkdown: string | null,
  nextBodyMarkdown: string,
  autoRecords: ContextConflict[],
  nowSec?: number,
): MergePageResult {
  void nowSec
  const nextBody = bodyWithoutTrailer(nextBodyMarkdown)
  const oldHumans: Array<{ record: ContextConflict; raw: string }> = []

  if (existingMarkdown !== null && existingMarkdown.trim() !== '') {
    const prep = prepareContextPage(existingMarkdown)
    if (!prep.success) {
      return failure('existing-conflicts-unreadable', '旧页尾注不可解析，拒绝覆盖以保护人工结论')
    }
    try {
      const match = /<!--\s*CONTEXT_CONFLICTS\b([\s\S]*?)-->/.exec(prep.content)
      if (match === null) {
        return failure('existing-conflicts-unreadable', '旧页尾注不可解析，拒绝覆盖以保护人工结论')
      }
      const parsed = parseBlockPayload(match[1] ?? '')
      for (let i = 0; i < parsed.records.length; i++) {
        const record = parsed.records[i]
        if (record === undefined || !isHumanRecord(record)) continue
        const rawSlice = parsed.rawJsons[i]
        oldHumans.push({
          record,
          raw: typeof rawSlice === 'string' ? rawSlice : JSON.stringify(record),
        })
      }
    } catch {
      return failure('existing-conflicts-unreadable', '旧页尾注不可解析，拒绝覆盖以保护人工结论')
    }
  }

  const newSearchableBody = searchableBodyOf(nextBody)
  for (let i = 0; i < oldHumans.length; i++) {
    const human = oldHumans[i]
    if (human === undefined) continue
    if (!newSearchableBody.includes(human.record.match_text)) {
      return failure(
        'protected-human-anchor-lost',
        `protected human record #${i} match_text anchor was removed or rewritten in the new body`,
      )
    }
  }

  const combinedRecords = [...oldHumans.map((h) => h.record), ...autoRecords]
  const combinedRaw: Array<string | null> = [
    ...oldHumans.map((h) => h.raw as string | null),
    ...autoRecords.map(() => null as string | null),
  ]
  const trimmedNext = nextBody.trimEnd()
  const candidateContent = (trimmedNext.length > 0 ? `${trimmedNext}\n\n` : '') +
    serializeConflictsTrailer(combinedRecords, combinedRaw)

  const finalPrep = prepareContextPage(candidateContent)
  if (!finalPrep.success) return finalPrep
  return { success: true, content: finalPrep.content, unresolvedCount: finalPrep.unresolvedCount }
}

export function hasHumanRecords(markdown: string): boolean {
  // 优先按结构化尾注判定，避免正文普通句子提到人工标记串就被误判成人工保护页；
  // 尾注损坏解析失败时，只在尾注块片段内查人工标记（保守留档方向不丢数据）。
  const prep = prepareContextPage(markdown)
  if (prep.success) return prep.humanCount > 0
  const m = /<!--\s*CONTEXT_CONFLICTS\b[\s\S]*$/i.exec(markdown)
  return m !== null && m[0].includes(HUMAN_FIX_PLAN)
}

export function buildHumanContradiction(
  human: Pick<ContextConflict, 'severity' | 'owner'>,
  anchorSentence: string,
  reason: string,
  nowSec: number,
): ContextConflict {
  return {
    match_text: anchorSentence,
    problem_description: '后续来源与人工已确认的结论不一致',
    reason,
    severity: human.severity,
    state: 'unfixed',
    begin_time: nowSec,
    fix_plan: '',
    fix_time: null,
    resolution_basis: '',
    conflict_type: 'human_conclusion',
    resolved_by: '',
    owner: human.owner,
  }
}
