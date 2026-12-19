/**
 * overlay/knowledge · 规则矩阵（2026-12-19 L055 吸收：淘宝 AI 原生研发 M30 余项收缩吸收）。
 *
 * 定位：文章的事实层要「全自动抽取客观业务实体规则矩阵」。本仓的「业务规则」是治理与
 * 工程规则，首批接四类声明源，每行回答「管什么、在哪声明（文件:行）、谁执行、何时退役」：
 *   - 门禁：.qgate/gates 下的 YAML，以及 custom/qgate/gate-packs 下各门禁包的 gates 目录里的 YAML；
 *   - 机制退役条件：config/mechanism-budget.json 的 sunset 条目；
 *   - 回归轴：config/regression-matrix.json 的 axes；
 *   - 功能开关：config/features.ts 的声明块（消费者数量取自代码事实层的 flagMaps，不重扫源码）。
 *
 * 边界：
 *   - 只读、有界：单文件最多 1 MiB、门禁文件最多 200 个，超限披露；不读符号链接；
 *     路径只由 repoRoot 加固定子路径拼出，不接受用户传入路径；
 *   - 服务端没有 YAML 解析库，门禁 YAML 走行级确定性解析（正好给出每条的 文件:行 锚点）；
 *     只认本仓门禁文件实际用到的键，不宣称通用 YAML 解析；
 *   - fail-soft：某源缺席或坏格式只让该源出 problem，其它源照常；输出确定性排序。
 */
import { lstatSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { FlagMapFact } from './code-facts'

export type RuleKind = 'gate' | 'sunset' | 'regression-axis' | 'feature-flag'

export const RULE_KINDS: readonly RuleKind[] = ['gate', 'sunset', 'regression-axis', 'feature-flag']

export interface RuleRow {
  id: string
  kind: RuleKind
  title: string
  summary: string
  source: { path: string; line: number }
  enforcedBy: string
  trigger?: string
  action?: string
  owner?: string
  retireWhen?: string
  reviewBy?: string
  extra?: Record<string, string | number | boolean | null>
}

export interface RuleMatrixReport {
  available: boolean
  generatedAt: string
  kinds: RuleKind[]
  rows: RuleRow[]
  stats: { total: number; byKind: Record<RuleKind, number>; truncated: boolean }
  problems: string[]
}

export interface RuleMatrixOptions {
  repoRoot: string
  /** 来自 code-facts 的开关映射；给了才有 feature-flag 行的消费者数。 */
  flagMaps?: readonly FlagMapFact[] | null
  /** 只纳入这些类别；缺省四类全要，未知类别忽略。 */
  kinds?: readonly RuleKind[]
  /** 行数上限，默认 400，夹 10..2000。 */
  limit?: number
  now?: () => number
}

/** 纯函数产出的行：锚点行号已知，repo 相对路径由读取入口补。 */
export type RuleRowDraft = Omit<RuleRow, 'source'> & { line: number }

const DEFAULT_LIMIT = 400
const MAX_FILE_BYTES = 1024 * 1024
const MAX_GATE_FILES = 200
const SUMMARY_MAX = 400
const FLAG_SUMMARY_MAX = 160

const GATE_DIRS: readonly string[] = ['.qgate/gates']
const GATE_PACK_GLOB_DIR = 'custom/qgate/gate-packs'
const BUDGET_REL = 'config/mechanism-budget.json'
const MATRIX_REL = 'config/regression-matrix.json'
const FEATURES_REL = 'config/features.ts'

function clampInt(raw: unknown, min: number, max: number, fallback: number): number {
  const n = typeof raw === 'number' && Number.isFinite(raw) ? Math.floor(raw) : fallback
  return Math.max(min, Math.min(max, n))
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v.trim() : null
}

/** 值非空才带上这个可选键（省得到处写展开三元）。 */
function opt<T>(key: string, value: T | null | undefined): Partial<Record<string, T>> {
  return value === null || value === undefined ? {} : { [key]: value }
}

function unquote(v: string): string {
  const t = v.trim()
  const m = /^(['"])([\s\S]*)\1$/.exec(t)
  return m?.[2] ?? t
}

/** YAML 行内数组 `[a, b]` → 各项（去引号）；不是完整的行内数组返回 null。 */
function inlineArray(value: string): string[] | null {
  const m = /^\[(.*)\]$/.exec(value.trim())
  if (!m) return null
  return (m[1] ?? '').split(',').map((v) => unquote(v.trim())).filter((v) => v.length > 0)
}

function indentOf(line: string): number {
  return line.length - line.trimStart().length
}

/** 折叠标量拼接：中文之间不留空格，其余以空格相连。 */
function joinFolded(lines: readonly string[]): string {
  let out = ''
  for (const raw of lines) {
    const line = raw.trim()
    if (!line) continue
    if (!out) {
      out = line
      continue
    }
    const prev = out[out.length - 1] ?? ''
    const cjk = (ch: string): boolean => /[\u3000-\u9fff\uff00-\uffef]/.test(ch)
    out += cjk(prev) && cjk(line[0] ?? '') ? line : ` ${line}`
  }
  return out
}

/**
 * 门禁 YAML 行级解析：只认本仓门禁文件用到的键（metadata.id/description、
 * spec.domain/claims/triggers/policy）。列表认块写法与行内数组两种。没有 metadata.id 的文件不成行并记 problem。
 */
export function parseGateYaml(text: string): { rows: RuleRowDraft[]; problems: string[] } {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const problems: string[] = []
  let section = ''
  let specKey = ''
  let id: string | null = null
  let idLine = 0
  let descriptionHead: string | null = null
  let descriptionLines: string[] = []
  let inDescription = false
  let domain: string | null = null
  const claims: string[] = []
  const triggers: string[] = []
  const policy: Record<string, string> = {}

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? ''
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const indent = indentOf(line)

    if (inDescription) {
      if (indent >= 4 && !/^[\w.-]+:(?:\s|$)/.test(trimmed)) {
        descriptionLines.push(trimmed.replace(/^>-\??\s*$|^-\s+/, ''))
        continue
      }
      inDescription = false
    }

    if (indent === 0) {
      const m = /^([\w.-]+):/.exec(trimmed)
      section = m?.[1] ?? ''
      specKey = ''
      continue
    }
    if (section !== 'metadata' && section !== 'spec') continue
    if (indent === 2) {
      specKey = ''
      const kv = /^([\w.-]+):\s*(.*)$/.exec(trimmed)
      const key = kv?.[1] ?? ''
      const value = (kv?.[2] ?? '').trim()
      if (section === 'metadata') {
        if (key === 'id') {
          id = unquote(value) || null
          idLine = i + 1
        } else if (key === 'description') {
          if (value === '>' || value === '>-' || value === '|' || value === '|-') {
            inDescription = true
          } else if (value) {
            descriptionHead = unquote(value)
          }
        }
      } else {
        specKey = key
        if (key === 'domain') domain = unquote(value) || null
        // 行内数组写法（本仓 36 个门禁文件用）：triggers: [task_close, pre_commit]
        const inline = key === 'triggers' || key === 'claims' ? inlineArray(value) : null
        if (inline) (key === 'triggers' ? triggers : claims).push(...inline)
      }
      continue
    }
    // 缩进 ≥4：spec 下层键值或列表项。
    const kv = /^([\w.-]+):\s*(.*)$/.exec(trimmed)
    if (kv && specKey === 'policy' && indent === 4) {
      policy[kv[1] ?? ''] = unquote(kv[2] ?? '')
      continue
    }
    const item = /^-\s+(.*)$/.exec(trimmed)
    if (item?.[1] && (specKey === 'triggers' || specKey === 'claims')) {
      ;(specKey === 'triggers' ? triggers : claims).push(unquote(item[1]))
    }
  }

  if (!id) {
    problems.push('没有 metadata.id，无法成行')
    return { rows: [], problems }
  }
  const description = (descriptionHead ?? joinFolded(descriptionLines)).trim()
  const { title, summary } = description ? splitTitleSummary(description) : { title: '无说明', summary: '' }
  const failure = policy.failure
  const actionParts: string[] = []
  if (failure) actionParts.push(`失败处置：${failure}`)
  if (policy.inconclusive) actionParts.push(`不确定：${policy.inconclusive}`)
  return {
    rows: [{
      id,
      kind: 'gate',
      title: title.slice(0, SUMMARY_MAX),
      summary: summary.slice(0, SUMMARY_MAX),
      line: idLine,
      enforcedBy: `qgate（${domain ?? '未标域'}）`,
      ...opt('trigger', triggers.length > 0 ? triggers.join('、') : null),
      ...opt('action', actionParts.length > 0 ? actionParts.join('；') : null),
      extra: {
        ...(claims.length > 0 ? { claims: claims.join('、') } : {}),
        ...(policy.allowWaiver !== undefined ? { allowWaiver: policy.allowWaiver === 'true' } : {}),
      },
    }],
    problems,
  }
}

/**
 * 门禁没有名字字段：说明里第一个冒号之前的片段当标题，余下当「管什么」，界面才不会两行重复同一句。
 * 只认中文冒号，或后跟空白/行尾的英文冒号（URL、时间里的冒号不算）；冒号前不足 4 字或超过 80 字时整句当标题。
 */
function splitTitleSummary(text: string): { title: string; summary: string } {
  const m = /^[^\n]{4,80}?(?:：|:(?=\s|$))/.exec(text)
  if (!m) return { title: text, summary: '' }
  return { title: m[0].replace(/[：:]$/, '').trim(), summary: text.slice(m[0].length).trim() }
}

/** 在原文里找 `"id": "<值>"` 首次出现的行号（1-based）；找不到返回 null。 */
function lineOfId(text: string, id: string): number | null {
  const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(`"id"\\s*:\\s*"${escaped}"`)
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  for (let i = 0; i < lines.length; i += 1) {
    if (re.test(lines[i] ?? '')) return i + 1
  }
  return null
}

/** 机制退役条件：mechanism-budget.json 的 sunset 条目，每条一行（谁负责、何时复审、何时退役）。 */
export function parseMechanismBudget(text: string): { rows: RuleRowDraft[]; problems: string[] } {
  const problems: string[] = []
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (e) {
    // 解析器报错原文可能带源文件片段，不外带。
    return { rows: [], problems: ['mechanism-budget.json 不是合法 JSON'] }
  }
  const sunset = (parsed as { sunset?: unknown })?.sunset
  if (!Array.isArray(sunset)) return { rows: [], problems: ['mechanism-budget.json 没有 sunset 数组'] }
  const rows: RuleRowDraft[] = []
  for (const item of sunset) {
    if (!item || typeof item !== 'object') continue
    const r = item as Record<string, unknown>
    const id = str(r.id)
    if (!id) continue
    const line = lineOfId(text, id)
    if (line === null) problems.push(`sunset 条目 ${id} 在原文里找不到 "id" 行，锚点记第 1 行`)
    rows.push({
      id,
      kind: 'sunset',
      title: `机制退役条件：${id}`,
      summary: str(r.retireWhen) ?? '未声明退役条件',
      line: line ?? 1,
      enforcedBy: 'scripts/governance-lint.mjs --budget',
      action: '到 reviewBy 复审；满足条件即退役',
      ...opt('owner', str(r.owner)),
      ...opt('retireWhen', str(r.retireWhen)),
      ...opt('reviewBy', str(r.reviewBy)),
    })
  }
  return { rows, problems }
}

/** 回归轴：regression-matrix.json 的 axes，每轴一行（跑什么、哪些档、推送前是否跑、超时）。 */
export function parseRegressionMatrix(text: string): { rows: RuleRowDraft[]; problems: string[] } {
  const problems: string[] = []
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (e) {
    return { rows: [], problems: ['regression-matrix.json 不是合法 JSON'] }
  }
  const axes = (parsed as { axes?: unknown })?.axes
  if (!Array.isArray(axes)) return { rows: [], problems: ['regression-matrix.json 没有 axes 数组'] }
  const rows: RuleRowDraft[] = []
  for (const item of axes) {
    if (!item || typeof item !== 'object') continue
    const r = item as Record<string, unknown>
    const id = str(r.id)
    if (!id) continue
    const line = lineOfId(text, id)
    if (line === null) problems.push(`回归轴 ${id} 在原文里找不到 "id" 行，锚点记第 1 行`)
    const scopes = Array.isArray(r.scopes) ? r.scopes.map((s) => String(s)) : []
    const run = r.run && typeof r.run === 'object' ? (r.run as Record<string, unknown>) : {}
    const timeout = typeof run.timeoutMs === 'number' ? run.timeoutMs : null
    const covers = Array.isArray(r.covers) ? r.covers.map((s) => String(s)) : []
    rows.push({
      id,
      kind: 'regression-axis',
      title: str(r.title) ?? id,
      summary: covers.length > 0 ? `覆盖 ${covers.slice(0, 3).join('、')}${covers.length > 3 ? ` 等 ${covers.length} 项` : ''}` : '未声明覆盖面',
      line: line ?? 1,
      enforcedBy: `scripts/regression-matrix.mjs（${scopes.length > 0 ? scopes.join('、') : '未标档'}；推送前：${str(r.prepush) ?? '未声明'}）`,
      ...opt('action', timeout !== null ? `超时 ${timeout} ms` : null),
    })
  }
  return { rows, problems }
}

const FEATURES_BLOCK_START_RE = /^export\s+const\s+features(?:\s*:\s*[\w.]+)?\s*=\s*\{/
const FEATURES_KEY_RE = /^(\s+)([A-Za-z_$][\w$]*)\s*:\s*(.+?)\s*,?\s*$/
const ENV_NAME_RE = /import\.meta\.env\.([A-Za-z_][\w]*)/
/** 测试文件：__tests__ 目录下，或 .test./.spec. 后缀。 */
const TEST_PATH_RE = /(^|\/)__tests__\/|\.(test|spec)\.[cm]?[jt]sx?$/

/** 取某行上方紧邻的注释块首句（没有则 null）。 */
function leadingCommentFirstLine(lines: readonly string[], index: number): string | null {
  let i = index - 1
  while (i >= 0 && !(lines[i] ?? '').trim()) i -= 1
  if (i < 0) return null
  const block: string[] = []
  // 向上收注释行（/** … */、* 开头、// 开头），遇到非注释即停。
  while (i >= 0) {
    const t = (lines[i] ?? '').trim()
    if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')) {
      block.unshift(t)
      i -= 1
      continue
    }
    break
  }
  for (const raw of block) {
    const text = raw.replace(/^\/\*\*?/, '').replace(/\*\/$/, '').replace(/^\*(?!\/)/, '').trim()
    // 跳过纯装饰行与空行
    if (text) return text
  }
  return null
}

/**
 * 功能开关：features.ts 的 `export const features = { … }` 块内每个键一行。
 * 默认值按 `=== 'true'`（默认关）与 `!== 'false'`（默认开）两种写法判定，其它写法记「未识别」。
 */
export function parseFeatureFlags(featuresTs: string, flagMaps?: readonly FlagMapFact[] | null): { rows: RuleRowDraft[]; problems: string[] } {
  const lines = featuresTs.replace(/\r\n?/g, '\n').split('\n')
  const problems: string[] = []
  const start = lines.findIndex((l) => FEATURES_BLOCK_START_RE.test(l))
  if (start < 0) return { rows: [], problems: ['features.ts 里找不到 `export const features = {` 声明块'] }
  const byKey = new Map<string, FlagMapFact>()
  for (const m of flagMaps ?? []) byKey.set(m.key, m)
  const rows: RuleRowDraft[] = []
  for (let i = start + 1; i < lines.length; i += 1) {
    const line = lines[i] ?? ''
    if (/^\}/.test(line)) break
    const m = FEATURES_KEY_RE.exec(line)
    if (!m) continue
    const key = m[2] ?? ''
    const expr = m[3] ?? ''
    const env = ENV_NAME_RE.exec(expr)?.[1] ?? null
    let action: string
    let defaultValue: boolean | null = null
    if (/===\s*['"]true['"]/.test(expr)) {
      defaultValue = false
      action = `开：显式设 'true' 才开；默认关`
    } else if (/!==\s*['"]false['"]/.test(expr)) {
      defaultValue = true
      action = `关：显式设 'false' 才关；默认开`
    } else {
      action = '默认值写法未识别'
    }
    const map = byKey.get(key)
    const references = map?.references ?? []
    // 消费者数只算非测试文件：测试里的引用单列，不然一个开关的「消费者」大半是它自己的用例。
    const isTestRef = (r: { path: string }): boolean => TEST_PATH_RE.test(r.path)
    const sourceRefs = references.filter((r) => !isTestRef(r))
    const testRefs = references.filter(isTestRef)
    rows.push({
      id: `flag:${key}`,
      kind: 'feature-flag',
      title: `功能开关 ${key}`,
      summary: (leadingCommentFirstLine(lines, i) ?? '无说明').slice(0, FLAG_SUMMARY_MAX),
      line: i + 1,
      enforcedBy: FEATURES_REL,
      ...opt('trigger', env),
      action,
      extra: {
        default: defaultValue,
        ...(flagMaps
          ? { consumers: sourceRefs.length, testConsumers: testRefs.length, consumerFiles: new Set(sourceRefs.map((r) => r.path)).size }
          : { consumers: null, testConsumers: null, consumerFiles: null }),
      },
    })
  }
  if (rows.length === 0) problems.push('features.ts 的 features 声明块里没有读到键')
  return { rows, problems }
}

// ===== 读取入口 =====

function readWhole(rel: string, repoRoot: string): { text: string; problem?: string } {
  const path = join(repoRoot, rel)
  try {
    const st = lstatSync(path)
    if (!st.isFile() || st.isSymbolicLink()) return { text: '', problem: `来源缺席或不是普通文件：${rel}` }
    if (st.size > MAX_FILE_BYTES) return { text: '', problem: `来源超过 ${MAX_FILE_BYTES} 字节，未读：${rel}` }
    return { text: readFileSync(path, 'utf8') }
  } catch {
    return { text: '', problem: `来源读取失败：${rel}` }
  }
}

function listGateFiles(repoRoot: string): { rels: string[]; truncated: boolean } {
  const rels: string[] = []
  const dirs: string[] = [...GATE_DIRS]
  try {
    for (const pack of readdirSync(join(repoRoot, GATE_PACK_GLOB_DIR), { withFileTypes: true })) {
      if (pack.isDirectory()) dirs.push(`${GATE_PACK_GLOB_DIR}/${pack.name}/gates`)
    }
  } catch {
    // 门禁包目录缺席不算错：只读 .qgate/gates。
  }
  for (const dir of dirs.sort()) {
    let entries: import('node:fs').Dirent[]
    try {
      entries = readdirSync(join(repoRoot, dir), { withFileTypes: true })
    } catch {
      continue
    }
    for (const e of entries) {
      if (e.isFile() && !e.isSymbolicLink() && e.name.endsWith('.yaml')) rels.push(`${dir}/${e.name}`)
    }
  }
  rels.sort()
  return { rels: rels.slice(0, MAX_GATE_FILES), truncated: rels.length > MAX_GATE_FILES }
}

function byIdCompare(a: RuleRow, b: RuleRow): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

export function readRuleMatrix(opts: RuleMatrixOptions): RuleMatrixReport {
  const now = opts.now ?? Date.now
  const limit = clampInt(opts.limit, 10, 2000, DEFAULT_LIMIT)
  // 四类总是全读：类别筛选只决定返回哪些行，各类计数与缺席披露不受筛选影响。
  const selected = RULE_KINDS.filter((k) => !opts.kinds || opts.kinds.includes(k))
  const byKind: Record<RuleKind, number> = { gate: 0, sunset: 0, 'regression-axis': 0, 'feature-flag': 0 }
  const draftsByKind: Record<RuleKind, RuleRow[]> = { gate: [], sunset: [], 'regression-axis': [], 'feature-flag': [] }
  const problemsByKind: Record<RuleKind, string[]> = { gate: [], sunset: [], 'regression-axis': [], 'feature-flag': [] }
  const add = (kind: RuleKind, parsed: { rows: RuleRowDraft[]; problems: string[] }, rel: string): void => {
    for (const p of parsed.problems) problemsByKind[kind].push(`${rel}：${p}`)
    for (const row of parsed.rows) draftsByKind[kind].push({ ...row, source: { path: rel, line: row.line } })
  }
  const readKind = (kind: RuleKind, rel: string, parse: (text: string) => { rows: RuleRowDraft[]; problems: string[] }): void => {
    const read = readWhole(rel, opts.repoRoot)
    if (read.problem) problemsByKind[kind].push(read.problem)
    else add(kind, parse(read.text), rel)
  }

  {
    const gateDirs = listGateFiles(opts.repoRoot)
    if (gateDirs.rels.length === 0) {
      problemsByKind.gate.push('门禁来源缺席：.qgate/gates 与 custom/qgate/gate-packs/*/gates 都没有 YAML')
    } else {
      for (const rel of gateDirs.rels) {
        const read = readWhole(rel, opts.repoRoot)
        if (read.problem) problemsByKind.gate.push(read.problem)
        else add('gate', parseGateYaml(read.text), rel)
      }
      if (gateDirs.truncated) problemsByKind.gate.push(`门禁文件超过 ${MAX_GATE_FILES} 个，只读前 ${MAX_GATE_FILES} 个`)
      if (draftsByKind.gate.length === 0) problemsByKind.gate.push('门禁来源一个行都没解析出来')
    }
  }
  readKind('sunset', BUDGET_REL, parseMechanismBudget)
  readKind('regression-axis', MATRIX_REL, parseRegressionMatrix)
  readKind('feature-flag', FEATURES_REL, (text) => parseFeatureFlags(text, opts.flagMaps ?? null))
  for (const k of RULE_KINDS) byKind[k] = draftsByKind[k].length

  const drafts = RULE_KINDS.filter((k) => selected.includes(k)).flatMap((k) => draftsByKind[k])
    .map((row) => ({ row, kind: row.kind }))
    .sort((a, b) => {
      const ka = RULE_KINDS.indexOf(a.kind)
      const kb = RULE_KINDS.indexOf(b.kind)
      if (ka !== kb) return ka - kb
      return byIdCompare(a.row, b.row)
    })
  const problems = RULE_KINDS.filter((k) => selected.includes(k)).flatMap((k) => problemsByKind[k])
  const total = drafts.length
  const truncated = total > limit
  const rows = drafts.slice(0, limit).map((d) => d.row)
  if (truncated) problems.push(`规则共 ${total} 行超过上限 ${limit}，只返回前 ${limit} 行`)

  return {
    available: total > 0,
    generatedAt: new Date(now()).toISOString(),
    kinds: selected,
    rows,
    stats: { total, byKind, truncated },
    problems,
  }
}
