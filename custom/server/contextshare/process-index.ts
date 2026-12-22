// 过程索引只读投影（L058 吸收 M11）：从公开规格、吸收总账与债务登记抽取决策/待定/债务行。
// 约束：纯只读投影，不 import 约束库/看板图谱等重副作用模块（KG 未决数由调用方回调注入）。
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { SourceAnchor } from './types'
import { hasSecretRisk } from './share-safety'

export interface DecisionRow {
  decision: string
  rationale: string
  rejected: string[]
  supersedes: string[]
  statusTier: 'draft' | 'final'
  status: string | null
  subjectKey: string
  /** 行首或首格形如 D12 的本地编号（用于同规格内显式取代链定位）。 */
  decisionId?: string | null
  anchor: SourceAnchor
}

export interface PendingRow {
  id: string
  item: string
  origin: string
  reviewBy: string
  overdue: boolean
  owner: string | null
  anchor: SourceAnchor
}

export interface DebtRow {
  id: string
  owner: string | null
  description: string
  status: string
  anchor: SourceAnchor
}

export interface ProcessIndexReport {
  available: boolean
  generatedAt: string
  sources: {
    specs: 'ok' | 'missing' | 'failed'
    ledger: 'ok' | 'missing' | 'failed'
    debt: 'ok' | 'missing' | 'failed'
    kgConflicts: 'ok' | 'unavailable' | 'disabled'
  }
  decisions: DecisionRow[]
  rejectedAlternatives: Array<{ text: string; decision: string; anchor: SourceAnchor }>
  pendingItems: PendingRow[]
  debtItems: DebtRow[]
  counts: {
    decisions: number
    rejectedAlternatives: number
    pendingItems: number
    overduePendingItems: number
    debtOpenItems: number
    openKgConflicts: number | null
  }
  problems: string[]
  truncated: boolean
}

// 密钥判定复用 share-safety 全量规则族（覆盖 sk-proj-、ghp_、password=、Bearer 等），命中行只跳过记位置不记原句。
const hasSecret = hasSecretRisk

function cleanInline(text: string): string {
  return (text ?? '').replace(/\s+/g, ' ').trim()
}

function sliceChars(text: string, max: number): string {
  return text.length > max ? text.slice(0, max) : text
}

function normalizeSubjectKey(text: string): string {
  const stripped = text.replace(/[\s\p{P}\p{S}]/gu, '')
  return sliceChars(stripped || cleanInline(text), 16)
}

function isCodeToken(s: string): boolean {
  const t = s.trim()
  return /^[A-Za-z]{0,6}-?\d{1,5}$/.test(t) || (t.length <= 5 && /^[A-Za-z0-9_-]+$/.test(t) && /\d/.test(t))
}

function splitTableRow(line: string): string[] {
  const s = line.trim()
  if (!s.startsWith('|')) return []
  // 反引号代码段内的 | 与转义 \| 不是列分隔符；无尾 | 时末格也不得被砍掉（P2-9）
  const cells: string[] = []
  let curCell = ''
  let tickLen = 0
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!
    if (ch === '\\' && s[i + 1] === '|') {
      curCell += '\\|'
      i += 1
      continue
    }
    if (ch === '`') {
      let run = 1
      while (s[i + run] === '`') run += 1
      if (tickLen === 0) tickLen = run
      else if (tickLen === run) tickLen = 0
      curCell += s.slice(i, i + run)
      i += run - 1
      continue
    }
    if (ch === '|' && tickLen === 0) {
      cells.push(curCell)
      curCell = ''
    } else {
      curCell += ch
    }
  }
  cells.push(curCell)
  let out = cells.slice(1)
  if (s.endsWith('|') && !s.endsWith('\\|')) out = out.slice(0, -1)
  return out.map((x) => x.trim())
}

function isTableSeparator(line: string | undefined): boolean {
  if (line === undefined) return false
  const t = line.trim()
  if (!t.startsWith('|')) return false
  return /^\|[\s:|-]+\|$/.test(t) || (t.includes('---') && /^[\s|:-]+$/.test(t))
}

function isFenceLine(line: string): boolean {
  const t = line.trim()
  return t.startsWith('```') || t.startsWith('~~~')
}

function extractRejected(text: string): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  const push = (raw: string | undefined): void => {
    const v = sliceChars(cleanInline(raw ?? ''), 200)
    if (v && !seen.has(v)) {
      seen.add(v)
      out.push(v)
    }
  }
  for (const m of text.matchAll(/（否决[:：]([^）]+)）/g)) push(m[1])
  for (const m of text.matchAll(/\((?:否决|rejected)[:：]\s*([^)]+)\)/g)) push(m[1])
  return out
}

function extractSupersedes(text: string): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const m of text.matchAll(/(?:取代|废止|推翻)\s*([A-Za-z0-9_.:/-]{2,60})/g)) {
    const token = (m[1] ?? '').replace(/[.:]+$/g, '')
    if (token && !seen.has(token)) {
      seen.add(token)
      out.push(token)
    }
  }
  return out
}

function specStatusOf(lines: string[]): { status: string | null; statusTier: 'draft' | 'final' } {
  let status: string | null = null
  for (const line of lines.slice(0, 20)) {
    const m = line.replace(/\*/g, '').match(/^>\s*状态\s*[:：]\s*(.+)$/)
    if (m && m[1] && cleanInline(m[1])) {
      status = cleanInline(m[1])
      break
    }
  }
  const statusTier: 'draft' | 'final' = status !== null && /已合并|已实施|已完成|已批准/.test(status) ? 'final' : 'draft'
  return { status, statusTier }
}

interface SpecSectionBounds {
  startIdx: number
  endIdx: number
}

function findDecisionSection(lines: string[]): SpecSectionBounds | null {
  let headingIdx = -1
  for (let i = 0; i < lines.length; i++) {
    if (/^##\s+决策记录\s*$/.test(lines[i] ?? '')) {
      headingIdx = i
      break
    }
  }
  if (headingIdx < 0) return null
  let endIdx = lines.length
  for (let i = headingIdx + 1; i < lines.length; i++) {
    if (/^##\s+/.test(lines[i] ?? '')) {
      endIdx = i
      break
    }
  }
  return { startIdx: headingIdx + 1, endIdx }
}

interface SpecExtractResult {
  rows: DecisionRow[]
  sensitiveLineNumbers: number[]
}

function extractSpecDecisions(relPath: string, content: string): SpecExtractResult {
  const lines = content.split(/\r?\n/)
  const section = findDecisionSection(lines)
  if (!section) return { rows: [], sensitiveLineNumbers: [] }
  const { status, statusTier } = specStatusOf(lines)
  const rows: DecisionRow[] = []
  const sensitiveLineNumbers: number[] = []

  let inFence = false
  let header: { decisionCol: number; rationaleCol: number; altCol: number } | null = null

  for (let i = section.startIdx; i < section.endIdx; i++) {
    const line = lines[i] ?? ''
    const lineNo = i + 1
    if (isFenceLine(line)) {
      inFence = !inFence
      continue
    }
    if (inFence) continue

    const trimmed = line.trim()
    if (trimmed.startsWith('|')) {
      if (isTableSeparator(line)) continue
      const nextLine = lines[i + 1]
      if (isTableSeparator(nextLine)) {
        const cols = splitTableRow(line)
        const explicitDecisionIdx = cols.findIndex((c) => c.includes('决策') && c !== '决策记录')
        const decisionCol = explicitDecisionIdx >= 0 ? explicitDecisionIdx : 1
        const rationaleCol = cols.findIndex((c) => c.includes('依据') || c.includes('理由'))
        const altCol = cols.findIndex((c) => c.includes('备选') || c.includes('代价'))
        header = { decisionCol, rationaleCol, altCol }
        continue
      }
      if (!header) continue
      const cells = splitTableRow(line)
      const needMax = Math.max(header.decisionCol, header.rationaleCol, header.altCol)
      if (cells.length <= needMax) continue

      let decisionRaw = cleanInline(cells[header.decisionCol] ?? '')
      // D 编号在「编号」列（通常第 0 格），而非「决策」列（review P2-7 接线测试实锤修正）
      let decisionId: string | null = cells.slice(0, 2).map((c) => c.trim()).find((c) => /^D\d+$/.test(c)) ?? null
      const inlineIdMatch = decisionRaw.match(/^(D\d+)\s*[：:]\s*(.+)$/)
      if (inlineIdMatch && inlineIdMatch[1] && inlineIdMatch[2]) {
        decisionId = inlineIdMatch[1]
        decisionRaw = cleanInline(inlineIdMatch[2])
      }
      let subjectKey: string | null = null
      let statementCol = header.decisionCol

      if (isCodeToken(decisionRaw)) {
        const nextCell = cleanInline(cells[header.decisionCol + 1] ?? '')
        if (nextCell && !isCodeToken(nextCell)) {
          subjectKey = `${relPath}#${decisionRaw}`
          decisionRaw = nextCell
          statementCol = header.decisionCol + 1
        } else {
          continue
        }
      }
      if (!decisionRaw || /^D\d+$/.test(decisionRaw)) continue

      const altText = header.altCol >= 0 ? (cells[header.altCol] ?? '') : ''
      const rationale = header.rationaleCol >= 0 && header.rationaleCol !== statementCol ? cleanInline(cells[header.rationaleCol] ?? '') : ''
      if (hasSecret(line) || hasSecret(decisionRaw)) {
        sensitiveLineNumbers.push(lineNo)
        continue
      }
      const decision = sliceChars(decisionRaw, 300)
      const rejected = extractRejected(`${decisionRaw}\n${altText}`)
      const supersedes = extractSupersedes(`${decisionRaw}\n${altText}\n${rationale}`)
      rows.push({
        decision,
        rationale: sliceChars(rationale, 300),
        rejected,
        supersedes,
        statusTier,
        status,
        subjectKey: subjectKey ?? normalizeSubjectKey(decision),
        decisionId,
        anchor: { path: relPath, line: lineNo },
      })
      continue
    }

    // 非表格非空行结束当前表格上下文，防止跨表误用旧表头。
    if (trimmed) header = null

    const listMatch = line.match(/^\s*[-*]\s+(.+)/)
    if (!listMatch || !listMatch[1]) continue
    const rawListText = cleanInline(listMatch[1])
    if (!rawListText) continue
    const listIdMatch = rawListText.match(/^(D\d+)\s*[：:]\s*(.+)$/)
    const decisionId = listIdMatch && listIdMatch[1] ? listIdMatch[1] : null
    const contentText = listIdMatch && listIdMatch[2] ? cleanInline(listIdMatch[2]) : rawListText
    if (!contentText) continue
    if (hasSecret(line) || hasSecret(contentText)) {
      sensitiveLineNumbers.push(lineNo)
      continue
    }
    rows.push({
      decision: sliceChars(contentText, 300),
      rationale: '',
      rejected: extractRejected(contentText),
      supersedes: extractSupersedes(contentText),
      statusTier,
      status,
      subjectKey: normalizeSubjectKey(contentText),
      decisionId,
      anchor: { path: relPath, line: lineNo },
    })
  }

  return { rows, sensitiveLineNumbers }
}

export function parseSpecDecisions(relPath: string, content: string): DecisionRow[] {
  return extractSpecDecisions(relPath, content).rows
}

export function parseLedgerPending(relPath: string, content: string, todayIso: string = new Date().toISOString().slice(0, 10)): PendingRow[] {
  const lines = content.split(/\r?\n/)
  let startIdx = -1
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i] ?? ''
    if (/^##\s+/.test(l) && l.includes('记档待定')) {
      startIdx = i + 1
      break
    }
  }
  if (startIdx < 0) return []
  let endIdx = lines.length
  for (let i = startIdx; i < lines.length; i++) {
    if (/^##\s+/.test(lines[i] ?? '')) {
      endIdx = i
      break
    }
  }

  let cols: { id: number; origin: number; item: number; review: number; action: number } | null = null
  const out: PendingRow[] = []
  for (let i = startIdx; i < endIdx; i++) {
    const line = lines[i] ?? ''
    if (!line.trim().startsWith('|')) continue
    if (isTableSeparator(line)) continue
    if (!cols) {
      const headers = splitTableRow(line)
      const id = headers.findIndex((h) => h.includes('编号'))
      const origin = headers.findIndex((h) => h.includes('提出处'))
      const item = headers.findIndex((h) => h.includes('事项'))
      const review = headers.findIndex((h) => h.includes('回看日'))
      const action = headers.findIndex((h) => h.includes('处置'))
      if (id >= 0 && origin >= 0 && item >= 0 && review >= 0 && action >= 0) {
        cols = { id, origin, item, review, action }
      }
      continue
    }
    const cells = splitTableRow(line)
    const maxCol = Math.max(cols.id, cols.origin, cols.item, cols.review, cols.action)
    if (cells.length <= maxCol) continue
    if ((cells[cols.action] ?? '').trim() !== '记档待定') continue
    if (hasSecret(line)) continue
    const id = cleanInline(cells[cols.id] ?? '')
    if (!id) continue
    const reviewBy = cleanInline(cells[cols.review] ?? '')
    const overdue = /^\d{4}-\d{2}-\d{2}$/.test(reviewBy) && reviewBy < todayIso
    out.push({
      id,
      item: sliceChars(cleanInline(cells[cols.item] ?? ''), 300),
      origin: sliceChars(cleanInline(cells[cols.origin] ?? ''), 200),
      reviewBy,
      overdue,
      owner: null,
      anchor: { path: relPath, line: i + 1 },
    })
  }
  return out
}

interface RawDebtItem {
  id?: unknown
  owner?: unknown
  description?: unknown
  status?: unknown
}

export function parseDebtRegister(relPath: string, jsonText: string): DebtRow[] {
  const parsed: unknown = JSON.parse(jsonText)
  let list: unknown[] = []
  if (Array.isArray(parsed)) {
    list = parsed
  } else if (parsed !== null && typeof parsed === 'object') {
    const items = (parsed as { items?: unknown }).items
    if (Array.isArray(items)) list = items
  }
  const lines = jsonText.split(/\r?\n/)
  // 一次遍历全部行，用全局 matchAll 提取所有精确 JSON 字符串 id 值建立 id→行号 映射：
  // 兼容 id 在末字段（后无逗号）与单行紧凑多对象；精确字符串值使 id='2' 永不误中 '"id": "12"'（N-3）。
  const lineById = new Map<string, number>()
  for (let li = 0; li < lines.length; li++) {
    const text = lines[li] ?? ''
    for (const m of text.matchAll(/"id"\s*:\s*("(?:[^"\\]|\\.)*"|-?\d+)/g)) {
      const token = m[1]
      if (!token) continue
      try {
        const val = JSON.parse(token) as unknown
        if ((typeof val === 'string' || typeof val === 'number') && !lineById.has(String(val))) lineById.set(String(val), li)
      } catch {
        // 忽略非字符串字面量片段
      }
    }
  }
  const out: DebtRow[] = []
  for (const entry of list) {
    if (entry === null || typeof entry !== 'object') continue
    const obj = entry as RawDebtItem
    const id = typeof obj.id === 'string' ? obj.id : typeof obj.id === 'number' ? String(obj.id) : ''
    if (!id) continue
    const status = typeof obj.status === 'string' ? obj.status : ''
    if (status === 'resolved') continue
    const idx = lineById.get(id)
    if (idx === undefined) continue
    const owner = typeof obj.owner === 'string' && obj.owner.trim() ? obj.owner.trim() : null
    const description = typeof obj.description === 'string' ? sliceChars(cleanInline(obj.description), 300) : ''
    if (hasSecret(description) || (owner !== null && hasSecret(owner))) continue
    out.push({
      id,
      owner,
      description,
      status,
      anchor: { path: relPath, line: idx + 1 },
    })
  }
  return out
}

function errorCodeOf(err: unknown): string | undefined {
  if (err !== null && typeof err === 'object' && 'code' in err) {
    const c = (err as { code?: unknown }).code
    return typeof c === 'string' ? c : undefined
  }
  return undefined
}

export function collectProcessIndex(opts: {
  root: string
  q?: string
  limit?: number
  nowMs?: number
  openKgConflicts?: () => number | null
}): ProcessIndexReport {
  const root = opts.root
  const nowMs = opts.nowMs ?? Date.now()
  const todayIso = new Date(nowMs).toISOString().slice(0, 10)
  const problems: string[] = []
  const sources: ProcessIndexReport['sources'] = {
    specs: 'missing',
    ledger: 'missing',
    debt: 'missing',
    kgConflicts: 'disabled',
  }

  let allDecisions: DecisionRow[] = []
  let allPending: PendingRow[] = []
  let allDebt: DebtRow[] = []

  const specsDir = join(root, 'docs', 'superpowers', 'specs')
  try {
    const st = statSync(specsDir)
    if (!st.isDirectory()) {
      sources.specs = 'missing'
    } else {
      const entries = readdirSync(specsDir, { withFileTypes: true })
        .filter((d) => d.isFile() && d.name.endsWith('.md'))
        .map((d) => d.name)
        .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
      if (entries.length > 1500) {
        problems.push('specs 目录 .md 文件超过 1500 个上限，已按文件名排序截断')
      }
      const selected = entries.slice(0, 1500)
      sources.specs = 'ok'
      for (const name of selected) {
        const relPath = `docs/superpowers/specs/${name}`
        try {
          const text = readFileSync(join(specsDir, name), 'utf8')
          const extracted = extractSpecDecisions(relPath, text)
          allDecisions = allDecisions.concat(extracted.rows)
          for (const lineNo of extracted.sensitiveLineNumbers) {
            problems.push(`疑似敏感行已跳过：${relPath}:${lineNo}`)
          }
        } catch (err) {
          problems.push(`规格读取失败：${relPath}（${errorCodeOf(err) ?? 'read-error'}）`)
        }
      }
    }
  } catch (err) {
    if (errorCodeOf(err) === 'ENOENT') {
      sources.specs = 'missing'
    } else {
      sources.specs = 'failed'
      problems.push(`specs 目录读取失败（${errorCodeOf(err) ?? 'read-error'}）`)
    }
  }

  const ledgerRel = 'team/shared/research/absorption-ledger.md'
  try {
    const text = readFileSync(join(root, ledgerRel), 'utf8')
    allPending = parseLedgerPending(ledgerRel, text, todayIso)
    sources.ledger = 'ok'
  } catch (err) {
    if (errorCodeOf(err) === 'ENOENT') {
      sources.ledger = 'missing'
    } else {
      sources.ledger = 'failed'
      problems.push(`吸收总账读取失败（${errorCodeOf(err) ?? 'read-error'}）`)
    }
  }

  const debtRel = '.qgate/registers/debt.json'
  try {
    const text = readFileSync(join(root, debtRel), 'utf8')
    allDebt = parseDebtRegister(debtRel, text)
    sources.debt = 'ok'
  } catch (err) {
    if (errorCodeOf(err) === 'ENOENT') {
      sources.debt = 'missing'
    } else {
      sources.debt = 'failed'
      problems.push(`债务登记读取失败或 JSON 损坏（${errorCodeOf(err) ?? 'parse-error'}）`)
    }
  }

  let openKgConflicts: number | null = null
  if (typeof opts.openKgConflicts === 'function') {
    try {
      const n = opts.openKgConflicts()
      if (typeof n === 'number' && Number.isFinite(n)) {
        openKgConflicts = n
        sources.kgConflicts = 'ok'
      } else {
        openKgConflicts = null
        sources.kgConflicts = 'unavailable'
      }
    } catch {
      openKgConflicts = null
      sources.kgConflicts = 'unavailable'
      problems.push('KG 未决冲突计数回调执行失败，记为不可用')
    }
  } else {
    openKgConflicts = null
    sources.kgConflicts = 'disabled'
  }

  const query = (opts.q ?? '').trim().toLowerCase()
  const filteredDecisions = query ? allDecisions.filter((d) => d.decision.toLowerCase().includes(query)) : allDecisions
  const filteredPending = query ? allPending.filter((p) => p.item.toLowerCase().includes(query)) : allPending
  const filteredDebt = query ? allDebt.filter((d) => d.description.toLowerCase().includes(query)) : allDebt

  const expandedRejected: Array<{ text: string; decision: string; anchor: SourceAnchor }> = []
  for (const d of filteredDecisions) {
    for (const text of d.rejected) {
      expandedRejected.push({ text, decision: d.decision, anchor: d.anchor })
    }
  }

  const rawLimit = opts.limit ?? 200
  const limit = Number.isFinite(rawLimit) ? Math.min(1000, Math.max(1, Math.floor(rawLimit))) : 200
  const truncated =
    filteredDecisions.length > limit ||
    filteredPending.length > limit ||
    filteredDebt.length > limit ||
    expandedRejected.length > limit
  if (truncated) {
    problems.push(`结果已按 limit=${limit} 截断（counts 为过滤后未截断总数）`)
  }

  const decisions = filteredDecisions.slice(0, limit)
  const pendingItems = filteredPending.slice(0, limit)
  const debtItems = filteredDebt.slice(0, limit)
  const rejectedAlternatives = expandedRejected.slice(0, limit)

  return {
    available: sources.specs === 'ok' || sources.ledger === 'ok',
    generatedAt: new Date(nowMs).toISOString(),
    sources,
    decisions,
    rejectedAlternatives,
    pendingItems,
    debtItems,
    counts: {
      decisions: filteredDecisions.length,
      rejectedAlternatives: expandedRejected.length,
      pendingItems: filteredPending.length,
      overduePendingItems: filteredPending.filter((p) => p.overdue).length,
      debtOpenItems: filteredDebt.length,
      openKgConflicts,
    },
    problems,
    truncated,
  }
}
