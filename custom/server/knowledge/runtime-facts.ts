/**
 * overlay/knowledge · 运行事实（2026-12-19 L055 吸收：淘宝 AI 原生研发 M30 余项收缩吸收）。
 *
 * 定位：文章的事实层要「从运行态日志全自动抽取运行时调用关系」。本模块读 AIStudio 自己的
 * 结构化运行记录，产出带「来源文件:行」锚点的运行事实与运行期关系边：
 *   - 工具执行审计（webUiHome/tool-exec-audit）、编码运行记录（execution-records）、
 *     运行结果（run-outcome）在 web-ui 状态根下；
 *   - 门禁运行记录（<repo>/.qgate/runs，每文件一个 JSON）、门禁拒绝与审计台账
 *     （<repo>/.swarm-yuan/gate-deny.jsonl、gate-audit.jsonl）在仓内。
 * 另给轨迹信号（读/改/拦三类，按仓内文件路径归集），供知识校准消费。
 *
 * 边界：
 *   - 只读、有界：按窗口天数筛文件与记录，单文件只读尾部、门禁记录只读最近 N 个文件，
 *     截断一律在 truncated/problems 披露；不读符号链接；路径只由固定目录名拼出；
 *   - 安全：台账里的 target（完整命令文本）与 workspace 字段可能含敏感原值，绝不进
 *     返回结构——只取结构化字段，gate-deny 只从 target 里抽仓内文件路径片段；
 *   - fail-soft：目录缺席、坏行、坏 JSON 不抛错，如实进 problems，不造数。
 */
import { closeSync, lstatSync, openSync, readdirSync, readFileSync, readSync } from 'node:fs'
import { DEFAULT_SKIP_DIRS } from './code-facts'
import { join } from 'node:path'

export type RuntimeSourceId = 'tool-exec-audit' | 'execution-records' | 'run-outcomes' | 'gate-runs' | 'gate-deny' | 'gate-audit'
/** 六个来源 id 的值清单（客户端词表成对守门对照用）。 */
export const RUNTIME_SOURCE_IDS: readonly RuntimeSourceId[] = ['tool-exec-audit', 'execution-records', 'run-outcomes', 'gate-runs', 'gate-deny', 'gate-audit']

export type RuntimeEventKind = 'tool-call' | 'coding-run' | 'run-outcome' | 'gate-run' | 'gate-deny' | 'gate-audit'

export interface RuntimeEvent {
  id: string
  source: RuntimeSourceId
  file: string
  line: number
  /** ISO；解析不出为 null。 */
  at: string | null
  kind: RuntimeEventKind
  subject: string
  outcome: string | null
  detail: Record<string, string | number | boolean | null>
}

export interface RuntimeEdge {
  from: string
  to: string
  kind: string
  count: number
  lastAt: string | null
  evidence: Array<{ file: string; line: number }>
}

export interface RuntimeSourceReport {
  id: RuntimeSourceId
  files: number
  events: number
  bytes: number
  truncated: boolean
  problem?: string
}

export interface RuntimeFactsReport {
  available: boolean
  generatedAt: string
  windowDays: number
  sources: RuntimeSourceReport[]
  /** 最新 maxEvents 条，at 升序（at 为 null 的排最前，再按 id）。 */
  events: RuntimeEvent[]
  edges: RuntimeEdge[]
  stats: { events: number; edges: number; edgesTotal: number; files: number; oldestAt: string | null; newestAt: string | null }
  problems: string[]
}

export interface RuntimeFactsOptions {
  repoRoot: string
  webUiHome: string
  /** 默认 30，夹 1..365。 */
  windowDays?: number
  /** 默认 2000，夹 100..20000。 */
  maxEvents?: number
  /** 默认 400，夹 50..5000。 */
  maxEdges?: number
  /** 默认 4 MiB：超限只读文件尾部这么多字节，丢掉首个不完整行并标 truncated。 */
  maxBytesPerFile?: number
  /** 默认 800，夹 50..5000：门禁运行记录按文件名时间戳倒序只读最近这么多文件。 */
  maxGateRunFiles?: number
  /** 默认 800，夹 50..5000：按日滚动的 JSONL 目录（工具执行审计、编码运行记录）按文件名取最近这么多文件。 */
  maxJsonlFiles?: number
  now?: () => number
}

// ===== 轨迹信号（知识校准的消费契约）=====
export type TrajectorySignalKind = 'read' | 'edit' | 'deny'

export interface TrajectorySignal {
  kind: TrajectorySignalKind
  /** repo 相对路径，正斜杠。 */
  path: string
  /** epoch ms；未知为 0。 */
  at: number
  source: string
  line: number
}

export type TrajectorySourceId = 'context-reads' | 'gate-run-changed-paths' | 'gate-deny'

export interface TrajectorySignalsReport {
  available: boolean
  signals: TrajectorySignal[]
  sources: Array<{ id: TrajectorySourceId; available: boolean; signals: number; note: string }>
  /** 保留下来信号的最早与最晚时间：读数标的是窗口天数，实际覆盖可能短得多。 */
  coverage: { from: string | null; to: string | null }
  problems: string[]
}

const DAY_MS = 86_400_000
const DEFAULT_WINDOW_DAYS = 30
const DEFAULT_MAX_EVENTS = 2000
const DEFAULT_MAX_EDGES = 400
const DEFAULT_MAX_BYTES = 4 * 1024 * 1024
const DEFAULT_MAX_GATE_FILES = 800
const DEFAULT_MAX_JSONL_FILES = 800
const DEFAULT_MAX_SIGNALS = 5000
const EDGE_EVIDENCE_MAX = 3

const RUNS_DIR = join('.qgate', 'runs')
const DENY_REL = '.swarm-yuan/gate-deny.jsonl'
const AUDIT_REL = '.swarm-yuan/gate-audit.jsonl'
const READS_REL = '.qgate/reads.jsonl'
/** 文件名里的日期（tool-exec-2026-10-19.jsonl 这类按日滚动的台账）。 */
const NAME_DATE_RE = /-(\d{4})-(\d{2})-(\d{2})\.jsonl$/
/** 门禁运行记录文件名里的时间戳（run-YYYYMMDDHHMMSS-xxxx.json）。 */
const GATE_RUN_NAME_RE = /^run-\d{14}-[0-9a-f]+\.json$/
/** 治理路径：门禁运行记录的 changedPaths 里这些不是作业对象，不进轨迹信号。 */
const GOVERNANCE_PREFIXES = ['.qgate/', '.swarm-yuan/']

/** 路径的顶层目录是否是事实层本来就不扫的目录（vendor、依赖目录、构建产物）。 */
function underNonSourceDir(path: string): boolean {
  return DEFAULT_SKIP_DIRS.includes(path.split('/')[0] ?? '')
}
/** 像仓内文件路径的整段记号：可带 ./ 或 ../ 前缀，以代码/文档扩展名结尾。 */
const PATH_TOKEN_RE = /^(?:\.{1,2\/)*[\w.@+-]+(?:\/[\w.@+-]+)*\.(?:ts|mts|tsx|js|mjs|cjs|vue|py|json|md|sh|yaml|yml|patch)$/
const TOKEN_LEAD_PUNCT = /^[\"'`(=<[{|;&]+/
const TOKEN_TAIL_PUNCT = /[\")'\]}|;&,]+$/
const LINE_SUFFIX_RE = /:\d+(?:-\d+)?$/

function clampInt(raw: unknown, min: number, max: number, fallback: number): number {
  const n = typeof raw === 'number' && Number.isFinite(raw) ? Math.floor(raw) : fallback
  return Math.max(min, Math.min(max, n))
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v : null
}

/** 记录时间：epoch ms 或 ISO 字符串 → ISO 与 epoch ms；解析不出两者皆 null。 */
function toTime(value: unknown): { iso: string | null; ms: number | null } {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    const d = new Date(value)
    return Number.isNaN(d.getTime()) ? { iso: null, ms: null } : { iso: d.toISOString(), ms: value }
  }
  const s = str(value)
  if (s) {
    const ms = Date.parse(s)
    if (Number.isFinite(ms)) return { iso: new Date(ms).toISOString(), ms }
  }
  return { iso: null, ms: null }
}

/** 只收白名单键的 detail（防把未审字段带出去）。 */
function pick(value: Record<string, unknown>, keys: readonly string[]): Record<string, string | number | boolean | null> {
  const out: Record<string, string | number | boolean | null> = {}
  for (const k of keys) {
    const v = value[k]
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') out[k] = v
  }
  return out
}

/** 逐行解析 JSONL：坏行记 problem 并继续；行号为 1-based。 */
export function parseJsonlLines(text: string): Array<{ line: number; value: unknown } | { line: number; problem: string }> {
  const out: Array<{ line: number; value: unknown } | { line: number; problem: string }> = []
  const lines = text.split('\n')
  for (let i = 0; i < lines.length; i += 1) {
    const raw = (lines[i] ?? '').trim()
    if (!raw) continue
    try {
      out.push({ line: i + 1, value: JSON.parse(raw) as unknown })
    } catch (e) {
      out.push({ line: i + 1, problem: `第 ${i + 1} 行不是合法 JSON：${e instanceof Error ? e.message : String(e)}` })
    }
  }
  return out
}

/**
 * 单条记录 → 运行事实。认不出（不是对象、缺主体字段）返回 null。
 * target / workspace / changedPaths 原文一律不进事件：前者是完整命令文本，后者只留数量。
 */
export function eventFromRecord(source: RuntimeSourceId, file: string, line: number, value: unknown): RuntimeEvent | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const r = value as Record<string, unknown>
  const base = { source, file, line, id: `${source}:${file}:${line}` }
  switch (source) {
    case 'tool-exec-audit': {
      const tool = str(r.tool)
      if (!tool) return null
      return {
        ...base,
        at: toTime(r.ts).iso,
        kind: 'tool-call',
        subject: tool,
        // 执行中的记录没有 ok 字段：结果未知就记 null，不猜成失败。
        outcome: typeof r.ok === 'boolean' ? (r.ok ? 'ok' : 'failed') : null,
        detail: pick(r, ['phase', 'profileId', 'runId', 'durationMs', 'sideEffect']),
      }
    }
    case 'execution-records': {
      const cli = str(r.cli) ?? str(r.agentId)
      if (!cli) return null
      return { ...base, at: toTime(r.startedAt).iso, kind: 'coding-run', subject: cli, outcome: str(r.outcome), detail: pick(r, ['runId', 'agentId', 'cli', 'reason']) }
    }
    case 'run-outcomes': {
      const runKind = str(r.runKind)
      if (!runKind) return null
      return { ...base, at: toTime(r.at).iso, kind: 'run-outcome', subject: runKind, outcome: str(r.outcome), detail: pick(r, ['runId', 'reasonCode', 'audience']) }
    }
    case 'gate-runs': {
      const gateId = str(r.gateId)
      if (!gateId) return null
      const changed = Array.isArray(r.changedPaths) ? r.changedPaths.length : 0
      return {
        ...base,
        id: `${source}:${file}:1`,
        at: toTime(r.startedAt).iso,
        kind: 'gate-run',
        subject: gateId,
        outcome: str(r.verdict),
        detail: { ...pick(r, ['trigger', 'executionStatus', 'domain']), changedPathsCount: changed },
      }
    }
    case 'gate-deny': {
      const tool = str(r.tool)
      if (!tool) return null
      return { ...base, at: toTime(r.ts).iso, kind: 'gate-deny', subject: tool, outcome: 'denied', detail: pick(r, ['gates']) }
    }
    case 'gate-audit': {
      const handler = str(r.handler)
      if (!handler) return null
      return { ...base, at: toTime(r.ts).iso, kind: 'gate-audit', subject: handler, outcome: str(r.decision), detail: pick(r, ['tool', 'gates', 'reason']) }
    }
    default:
      return null
  }
}

type RuntimeEdgeKind = RuntimeEventKind | 'gate-verdict'

interface EdgeRule {
  event: RuntimeEventKind
  kind: RuntimeEdgeKind
  from: (e: RuntimeEvent) => string | null
  to: (e: RuntimeEvent) => string | null
}

const detailStr = (e: RuntimeEvent, key: string): string | null => (typeof e.detail[key] === 'string' ? (e.detail[key] as string) : null)

/** 运行期调用关系：谁调了什么、什么跑出了什么结果。缺端点的事件不出边。 */
const EDGE_RULES: ReadonlyArray<EdgeRule> = [
  { event: 'tool-call', kind: 'tool-call', from: (e) => detailStr(e, 'profileId'), to: (e) => e.subject },
  { event: 'coding-run', kind: 'coding-run', from: (e) => e.subject, to: (e) => e.outcome },
  { event: 'run-outcome', kind: 'run-outcome', from: (e) => e.subject, to: (e) => e.outcome },
  { event: 'gate-run', kind: 'gate-run', from: (e) => detailStr(e, 'trigger'), to: (e) => e.subject },
  { event: 'gate-run', kind: 'gate-verdict', from: (e) => e.subject, to: (e) => e.outcome },
  { event: 'gate-deny', kind: 'gate-deny', from: (e) => e.subject, to: (e) => detailStr(e, 'gates') },
  { event: 'gate-audit', kind: 'gate-audit', from: (e) => e.subject, to: (e) => e.outcome },
]

/** 关系边种类的值清单（由聚合规则去重得出，客户端词表成对守门对照用）。 */
export const RUNTIME_EDGE_KINDS: readonly RuntimeEdgeKind[] = [...new Set(EDGE_RULES.map((r) => r.kind))]

const EDGE_RULES_BY_EVENT: ReadonlyMap<RuntimeEventKind, readonly EdgeRule[]> = new Map(
  EDGE_RULES.reduce((acc, rule) => {
    const list = acc.get(rule.event) ?? []
    list.push(rule)
    acc.set(rule.event, list)
    return acc
  }, new Map<RuntimeEventKind, EdgeRule[]>()),
)

/** 关系边的去重后总数（不设上限数一遍）。 */
export function countRuntimeEdges(events: readonly RuntimeEvent[]): number {
  const seen = new Set<string>()
  for (const e of events) {
    for (const rule of EDGE_RULES_BY_EVENT.get(e.kind) ?? []) {
      const from = rule.from(e)
      const to = rule.to(e)
      if (from && to) seen.add(`${rule.kind}|${from}|${to}`)
    }
  }
  return seen.size
}

/** 关系边：count 降序、再 from/to/kind 排序，最多 maxEdges；每条边带至多 3 条证据（文件:行）。 */
export function buildRuntimeEdges(events: readonly RuntimeEvent[], maxEdges?: number): RuntimeEdge[] {
  const cap = clampInt(maxEdges, 1, 100_000, DEFAULT_MAX_EDGES)
  const grouped = new Map<string, RuntimeEdge>()
  for (const e of events) {
    for (const rule of EDGE_RULES_BY_EVENT.get(e.kind) ?? []) {
      const from = rule.from(e)
      const to = rule.to(e)
      if (!from || !to) continue
      const key = `${rule.kind}|${from}|${to}`
      let edge = grouped.get(key)
      if (!edge) {
        edge = { from, to, kind: rule.kind, count: 0, lastAt: null, evidence: [] }
        grouped.set(key, edge)
      }
      edge.count += 1
      if (e.at && (!edge.lastAt || e.at > edge.lastAt)) edge.lastAt = e.at
      if (edge.evidence.length < EDGE_EVIDENCE_MAX) edge.evidence.push({ file: e.file, line: e.line })
    }
  }
  return [...grouped.values()]
    .sort((a, b) => b.count - a.count || a.from.localeCompare(b.from) || a.to.localeCompare(b.to) || a.kind.localeCompare(b.kind))
    .slice(0, cap)
}

// ===== 有界读取 =====

interface ReadResult {
  text: string
  bytes: number
  truncated: boolean
}

/** 读文件尾部：超过 maxBytes 只读尾部并丢掉首个不完整行；缺席或符号链接返回 null。 */
function readTail(path: string, maxBytes: number): ReadResult | null {
  let size: number
  try {
    const st = lstatSync(path)
    if (!st.isFile() || st.isSymbolicLink()) return null
    size = st.size
  } catch {
    return null
  }
  if (size <= maxBytes) {
    try {
      return { text: readFileSync(path, 'utf8'), bytes: size, truncated: false }
    } catch {
      return null
    }
  }
  let fd: number | null = null
  try {
    fd = openSync(path, 'r')
    const buf = Buffer.alloc(maxBytes)
    const read = readSync(fd, buf, 0, maxBytes, size - maxBytes)
    const text = buf.subarray(0, read).toString('utf8')
    const nl = text.indexOf('\n')
    return { text: nl >= 0 ? text.slice(nl + 1) : '', bytes: read, truncated: true }
  } catch {
    return null
  } finally {
    if (fd !== null) closeSync(fd)
  }
}

function fileDateInWindow(name: string, sinceMs: number): boolean {
  const m = NAME_DATE_RE.exec(name)
  if (!m) return true
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  return Number.isFinite(ms) && ms + DAY_MS > sinceMs
}

function listDir(dir: string, suffix: string, sinceMs: number): { files: string[]; missing: boolean } {
  let entries: import('node:fs').Dirent[]
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return { files: [], missing: true }
  }
  const files = entries
    .filter((e) => e.isFile() && e.name.endsWith(suffix) && fileDateInWindow(e.name, sinceMs))
    .map((e) => e.name)
    .sort()
  return { files, missing: false }
}

interface JsonlRead {
  events: RuntimeEvent[]
  files: number
  bytes: number
  truncated: boolean
  missing: boolean
}

/** 一组 JSONL 文件 → 事件：窗口外记录（时间可判）跳过，坏行计入 problems。 */
function readJsonlSource(source: RuntimeSourceId, files: Array<{ path: string; name: string }>, sinceMs: number, maxBytes: number, problems: string[]): JsonlRead {
  const events: RuntimeEvent[] = []
  let bytes = 0
  let truncated = false
  let present = 0
  let badLines = 0
  for (const f of files) {
    const read = readTail(f.path, maxBytes)
    if (!read) continue
    present += 1
    bytes += read.bytes
    if (read.truncated) truncated = true
    for (const row of parseJsonlLines(read.text)) {
      if ('problem' in row) {
        badLines += 1
        continue
      }
      const event = eventFromRecord(source, f.name, row.line, row.value)
      if (!event) continue
      if (event.at && Date.parse(event.at) < sinceMs) continue
      events.push(event)
    }
  }
  if (badLines > 0) problems.push(`${source}：${badLines} 行坏记录已跳过`)
  return { events, files: present, bytes, truncated, missing: present === 0 }
}

function sourceReport(id: RuntimeSourceId, read: JsonlRead, missingProblem: string): RuntimeSourceReport {
  return {
    id,
    files: read.files,
    events: read.events.length,
    bytes: read.bytes,
    truncated: read.truncated,
    ...(read.missing ? { problem: missingProblem } : {}),
  }
}

/** 门禁运行记录：按文件名时间戳倒序只取最近 maxFiles 个，再按 startedAt 过滤；单文件超上限跳过。 */
function readGateRuns(repoRoot: string, sinceMs: number, maxFiles: number, maxBytes: number): { records: Array<{ file: string; value: Record<string, unknown> }>; files: number; bytes: number; truncated: boolean; missing: boolean; skipped: number; total: number } {
  const dir = join(repoRoot, RUNS_DIR)
  let entries: import('node:fs').Dirent[]
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return { records: [], files: 0, bytes: 0, truncated: false, missing: true, skipped: 0, total: 0 }
  }
  const names = entries.filter((e) => e.isFile() && GATE_RUN_NAME_RE.test(e.name)).map((e) => e.name).sort().reverse()
  const limited = names.slice(0, maxFiles)
  const records: Array<{ file: string; value: Record<string, unknown> }> = []
  let bytes = 0
  let skipped = 0
  for (const name of limited) {
    const read = readTail(join(dir, name), maxBytes)
    // JSON 文件不能截半截读：尾部读取等于坏文件，按跳过计。
    if (!read || read.truncated) {
      skipped += 1
      continue
    }
    bytes += read.bytes
    let value: unknown
    try {
      value = JSON.parse(read.text)
    } catch {
      skipped += 1
      continue
    }
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      skipped += 1
      continue
    }
    const rec = value as Record<string, unknown>
    if (toTime(rec.startedAt).ms !== null && (toTime(rec.startedAt).ms as number) < sinceMs) continue
    records.push({ file: name, value: rec })
  }
  records.sort((a, b) => a.file.localeCompare(b.file))
  return { records, files: limited.length, bytes, truncated: names.length > maxFiles, missing: false, skipped, total: names.length }
}

export function readRuntimeFacts(opts: RuntimeFactsOptions): RuntimeFactsReport {
  const now = opts.now ?? Date.now
  const generatedAt = new Date(now()).toISOString()
  const windowDays = clampInt(opts.windowDays, 1, 365, DEFAULT_WINDOW_DAYS)
  const maxEvents = clampInt(opts.maxEvents, 100, 20_000, DEFAULT_MAX_EVENTS)
  const maxBytes = clampInt(opts.maxBytesPerFile, 4096, 64 * 1024 * 1024, DEFAULT_MAX_BYTES)
  const maxGateFiles = clampInt(opts.maxGateRunFiles, 50, 5000, DEFAULT_MAX_GATE_FILES)
  const maxJsonlFiles = clampInt(opts.maxJsonlFiles, 50, 5000, DEFAULT_MAX_JSONL_FILES)
  const sinceMs = now() - windowDays * DAY_MS
  const problems: string[] = []
  const sources: RuntimeSourceReport[] = []
  const all: RuntimeEvent[] = []
  let totalFiles = 0

  const addJsonl = (id: RuntimeSourceId, files: Array<{ path: string; name: string }>, missingProblem: string, listTruncated = false): void => {
    const read = readJsonlSource(id, files, sinceMs, maxBytes, problems)
    totalFiles += read.files
    const report = sourceReport(id, read, missingProblem)
    if (listTruncated) report.truncated = true
    sources.push(report)
    // 不用 push(...events)：十万级参数会触发调用栈上限，整个端点 500。
    for (const e of read.events) all.push(e)
  }

  for (const s of [
    { id: 'tool-exec-audit' as const, dir: join(opts.webUiHome, 'tool-exec-audit'), problem: '工具执行审计目录缺席' },
    { id: 'execution-records' as const, dir: join(opts.webUiHome, 'execution-records'), problem: '编码运行记录目录缺席' },
  ]) {
    const listed = listDir(s.dir, '.jsonl', sinceMs)
    if (listed.missing) {
      sources.push({ id: s.id, files: 0, events: 0, bytes: 0, truncated: false, problem: s.problem })
      continue
    }
    // 文件数上限：文件名按日滚动，取名字最靠后（最近）的。
    const listTruncated = listed.files.length > maxJsonlFiles
    if (listTruncated) problems.push(`${s.id} 共 ${listed.files.length} 个文件，只读最近 ${maxJsonlFiles} 个`)
    addJsonl(s.id, (listTruncated ? listed.files.slice(-maxJsonlFiles) : listed.files).map((name) => ({ path: join(s.dir, name), name })), s.problem, listTruncated)
  }
  addJsonl('run-outcomes', [{ path: join(opts.webUiHome, 'run-outcome', 'run-outcomes.jsonl'), name: 'run-outcomes.jsonl' }], '运行结果台账缺席')

  {
    const runs = readGateRuns(opts.repoRoot, sinceMs, maxGateFiles, maxBytes)
    if (runs.missing) {
      sources.push({ id: 'gate-runs', files: 0, events: 0, bytes: 0, truncated: false, problem: '门禁运行记录目录缺席' })
    } else {
      const events: RuntimeEvent[] = []
      for (const rec of runs.records) {
        const event = eventFromRecord('gate-runs', rec.file, 1, rec.value)
        if (event) events.push(event)
      }
      totalFiles += runs.files
      // 截断与坏损两件事同时发生时都报，不互相顶掉。
      const gateProblems = [
        ...(runs.truncated ? [`门禁运行记录共 ${runs.total} 个文件，只读最近 ${maxGateFiles} 个`] : []),
        ...(runs.skipped > 0 ? [`门禁运行记录 ${runs.skipped} 个文件坏损或超限已跳过`] : []),
      ]
      sources.push({ id: 'gate-runs', files: runs.files, events: events.length, bytes: runs.bytes, truncated: runs.truncated, ...(gateProblems.length > 0 ? { problem: gateProblems.join('；') } : {}) })
      problems.push(...gateProblems)
      for (const e of events) all.push(e)
    }
  }

  addJsonl('gate-deny', [{ path: join(opts.repoRoot, DENY_REL), name: 'gate-deny.jsonl' }], '门禁拒绝台账缺席')
  addJsonl('gate-audit', [{ path: join(opts.repoRoot, AUDIT_REL), name: 'gate-audit.jsonl' }], '门禁审计台账缺席')

  const sorted = [...all].sort((a, b) => {
    if (a.at === null && b.at === null) return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
    if (a.at === null) return -1
    if (b.at === null) return 1
    return a.at < b.at ? -1 : a.at > b.at ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })
  const events = sorted.slice(-maxEvents)
  const edgeCap = clampInt(opts.maxEdges, 50, 5000, DEFAULT_MAX_EDGES)
  const edges = buildRuntimeEdges(sorted, edgeCap)
  // 关系边被截到上限时如实标出：界面上的「保留 N 条」不等于「共 N 条」。
  const edgesTotal = edges.length >= edgeCap ? countRuntimeEdges(sorted) : edges.length
  const timed = sorted.map((e) => e.at).filter((at): at is string => at !== null)
  const available = all.length > 0
  if (!available) {
    problems.push(totalFiles > 0
      ? `最近 ${windowDays} 天没有任何运行记录（来源文件在，但窗口内没有记录）`
      : '窗口内没有任何运行记录（六个来源都没有可读记录）')
  }

  return {
    available,
    generatedAt,
    windowDays,
    sources,
    events,
    edges,
    stats: {
      events: all.length,
      files: totalFiles,
      edges: edges.length,
      edgesTotal,
      oldestAt: timed[0] ?? null,
      newestAt: timed[timed.length - 1] ?? null,
    },
    problems,
  }
}

/** 仓内相对路径归一：正斜杠、去前导 ./；绝对路径、越出仓、带协议或 NUL 的返回 null。 */
function normalizeRepoPath(raw: string): string | null {
  const p = raw.trim().replace(/\\/g, '/')
  let out = p
  while (out.startsWith('./')) out = out.slice(2)
  if (!out || out.startsWith('/') || out.startsWith('../') || out.includes('://') || out.includes('\0')) return null
  if (out.includes('/../') || out.endsWith('/..')) return null
  return out
}

/** 从门禁拒绝的命令文本里抽仓内文件路径片段（不带原文）；去重，按出现序。 */
/**
 * knownDirs：事实层扫到的文件的全部上级目录。带已知扩展名的记号一律算文件；
 * 不带扩展名的记号只有恰好是已知目录时才算（拦到整个目录的情形），其余记号（参数名、单词）不抽。
 */
export function pathFragmentsOfTarget(target: unknown, knownDirs: ReadonlySet<string> = new Set()): string[] {
  const text = typeof target === 'string' ? target : ''
  if (!text) return []
  const out: string[] = []
  const seen = new Set<string>()
  // 按空白切记号再整段比对：不从记号中间截取，避免把 /abs/b.ts 的后半截当成仓内路径。
  for (const rawToken of text.split(/\s+/)) {
    let token = rawToken.replace(TOKEN_LEAD_PUNCT, '').replace(TOKEN_TAIL_PUNCT, '').replace(LINE_SUFFIX_RE, '')
    if (!token || token.startsWith('/')) continue
    const normalized = normalizeRepoPath(token)
    if (!normalized || (!PATH_TOKEN_RE.test(token) && !knownDirs.has(normalized))) continue
    if (!normalized || seen.has(normalized)) continue
    seen.add(normalized)
    out.push(normalized)
  }
  return out
}

/**
 * 轨迹信号：读（.qgate/reads.jsonl，本机常见缺席）、改（门禁运行记录的 changedPaths，按提交×路径去重）、
 * 拦（门禁拒绝命令文本里的仓内路径片段）。按 at 升序；超上限保留最近的并披露。
 */
export function collectTrajectorySignals(opts: {
  repoRoot: string
  windowDays?: number
  now?: () => number
  maxSignals?: number
  /**
   * 事实层扫到的仓内路径：给了就只留归属得到知识节点的信号（vendor、依赖目录、已删除的文件、
   * 拦信号里抽出来的不存在路径都剔掉），并且先剔再截断——不然噪声会把 5000 条上限占满。
   */
  knownPaths?: ReadonlySet<string>
  /** 事实层的扫描范围（如 custom）：只用于把剔除说明说清楚（范围外的路径本来就扫不到）。 */
  scope?: string
}): TrajectorySignalsReport {
  const now = opts.now ?? Date.now
  const windowDays = clampInt(opts.windowDays, 1, 365, DEFAULT_WINDOW_DAYS)
  const maxSignals = clampInt(opts.maxSignals, 100, 50_000, DEFAULT_MAX_SIGNALS)
  const sinceMs = now() - windowDays * DAY_MS
  const problems: string[] = []
  const rows: TrajectorySignalsReport['sources'] = []
  const signals: TrajectorySignal[] = []
  const dropped: Record<TrajectorySignalKind, number> = { read: 0, edit: 0, deny: 0 }
  // 归属得到知识节点的信号才留：顶层目录在事实层跳过名单里的（vendor 等）一律不留；
  // 给了事实层路径集的，不在集里的（已删除、未扫到的类型、拦信号里抽出来的不存在路径）也不留。
  // 事实层给的是文件路径，信号落在目录上（拦的是整个目录）同样归属得到目录节点：补出文件的所有上级目录。
  const knownDirs = new Set<string>()
  if (opts.knownPaths) {
    for (const p of opts.knownPaths) {
      for (let i = p.indexOf('/'); i > 0; i = p.indexOf('/', i + 1)) knownDirs.add(p.slice(0, i))
    }
  }
  const attributable = (kind: TrajectorySignalKind, path: string): boolean => {
    if (underNonSourceDir(path) || (opts.knownPaths && !opts.knownPaths.has(path) && !knownDirs.has(path))) {
      dropped[kind] += 1
      return false
    }
    return true
  }

  {
    const read = readTail(join(opts.repoRoot, READS_REL), DEFAULT_MAX_BYTES)
    let count = 0
    if (read?.truncated) problems.push('读取计量账本超过 4 MiB，只读了尾部')
    if (read) {
      for (const row of parseJsonlLines(read.text)) {
        if ('problem' in row) continue
        const r = row.value as Record<string, unknown>
        const path = typeof r.path === 'string' ? normalizeRepoPath(r.path) : null
        if (!path || !attributable('read', path)) continue
        const ms = toTime(r.ts).ms
        if (ms !== null && ms < sinceMs) continue
        signals.push({ kind: 'read', path, at: ms ?? 0, source: READS_REL, line: row.line })
        count += 1
      }
    }
    rows.push(read
      ? { id: 'context-reads', available: count > 0, signals: count, note: count > 0 ? '来自读取计量钩子的逐行记录' : '账本可读但窗口内没有记录' }
      : { id: 'context-reads', available: false, signals: 0, note: '读取计量账本缺席（.qgate/reads.jsonl）' })
  }

  {
    const runs = readGateRuns(opts.repoRoot, sinceMs, DEFAULT_MAX_GATE_FILES, DEFAULT_MAX_BYTES)
    let count = 0
    // 同一提交会跑多道门、每道门都记同一份变更路径：按「提交 × 路径」去重，信号数才是「改动次数」。
    const seen = new Set<string>()
    for (const rec of runs.records) {
      const changed = rec.value.changedPaths
      if (!Array.isArray(changed)) continue
      const at = toTime(rec.value.startedAt).ms ?? 0
      const commit = typeof rec.value.commit === 'string' && rec.value.commit ? rec.value.commit : rec.file
      for (const raw of changed) {
        if (typeof raw !== 'string') continue
        const path = normalizeRepoPath(raw)
        if (!path || GOVERNANCE_PREFIXES.some((p) => path.startsWith(p))) continue
        const key = `${commit}|${path}`
        if (seen.has(key)) continue
        seen.add(key)
        // 先去重再计剔除：剔除数与留下的信号数同一口径（都是去重后的「改动次数」）
        if (!attributable('edit', path)) continue
        signals.push({ kind: 'edit', path, at, source: `${RUNS_DIR.replace(/\\/g, '/')}/${rec.file}`, line: 1 })
        count += 1
      }
    }
    if (runs.missing) rows.push({ id: 'gate-run-changed-paths', available: false, signals: 0, note: '门禁运行记录目录缺席' })
    else {
      rows.push({ id: 'gate-run-changed-paths', available: count > 0, signals: count, note: count > 0 ? '来自门禁运行记录的变更路径' : '窗口内没有带变更路径的门禁运行记录' })
      if (runs.truncated) problems.push(`门禁运行记录共 ${runs.total} 个文件，只读最近 ${DEFAULT_MAX_GATE_FILES} 个`)
      if (runs.skipped > 0) problems.push(`门禁运行记录 ${runs.skipped} 个文件坏损或超限已跳过`)
    }
  }

  {
    const read = readTail(join(opts.repoRoot, DENY_REL), DEFAULT_MAX_BYTES)
    let count = 0
    if (read?.truncated) problems.push('门禁拒绝台账超过 4 MiB，只读了尾部')
    if (read) {
      for (const row of parseJsonlLines(read.text)) {
        if ('problem' in row) continue
        const r = row.value as Record<string, unknown>
        const ms = toTime(r.ts).ms
        if (ms !== null && ms < sinceMs) continue
        for (const path of pathFragmentsOfTarget(r.target, knownDirs)) {
          if (!attributable('deny', path)) continue
          signals.push({ kind: 'deny', path, at: ms ?? 0, source: DENY_REL, line: row.line })
          count += 1
        }
      }
    }
    rows.push(read
      ? { id: 'gate-deny', available: count > 0, signals: count, note: count > 0 ? '来自门禁拒绝命令文本里的仓内路径片段' : '窗口内没有含仓内路径的门禁拒绝' }
      : { id: 'gate-deny', available: false, signals: 0, note: '门禁拒绝台账缺席' })
  }

  const droppedTotal = dropped.read + dropped.edit + dropped.deny
  if (droppedTotal > 0) {
    problems.push(opts.scope
      ? `${droppedTotal} 条轨迹信号的路径不在事实层扫描范围内（范围 ${opts.scope} 之外，或是 vendor、依赖目录、已删除或未扫到的文件），未计入`
      : `${droppedTotal} 条轨迹信号的路径不在事实层扫描范围内（vendor、依赖目录、已删除或未扫到的文件），未计入`)
  }
  // 先剔后截：留下的都是归属得到的，再按时间取最近的。
  signals.sort((a, b) => a.at - b.at || a.path.localeCompare(b.path) || a.source.localeCompare(b.source) || a.line - b.line)
  const kept = signals.length > maxSignals ? signals.slice(-maxSignals) : signals
  if (signals.length > maxSignals) problems.push(`轨迹信号共 ${signals.length} 条超过上限 ${maxSignals}，只保留最近的`)
  const timed = kept.map((s) => s.at).filter((at) => at > 0)
  const coverage = {
    from: timed.length > 0 ? new Date(Math.min(...timed)).toISOString() : null,
    to: timed.length > 0 ? new Date(Math.max(...timed)).toISOString() : null,
  }
  return { available: kept.length > 0, signals: kept, sources: rows, coverage, problems }
}
