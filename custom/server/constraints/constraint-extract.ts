// overlay[constraints] 纠偏提取（2026-12-19 吸收 L057，P227 覆盖层一小步）。
// 人工纠偏与避坑约束 → 停用的候选约束卡；人改写陈述、收窄适用列并启用后，才随派单简报注入。
// 取材两路：人工授权库里已裁决且带说明的记录；看板「需要人输入」阻塞窗口内登记为人的评论。
// 这里只读用户数据：取说明与评论正文只为落陈述，结果里只带结构定位（板名、任务号），不带任务标题。
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { humanGateStoreFile } from '../approval-inbox/human-gate'
import { listIdentities } from '../agentidentity/agent-identity'
import { atomicWriteJson } from '../lib/fs-store'
import { kanbanHome } from '../lib/paths'
import { loadColumnAutomations } from '../kanban/column-automation'
import { allBoardDbsOf } from '../services/hermes/kanban-layout'
import { createConstraintCard, listConstraintCards, storeDir } from './constraint-store'
import type { ConstraintCard } from './constraint-types'

export type CorrectionSignal = 'decision' | 'needs-input'

/** 候选卡来源锚前缀：以此开头的卡是提取出来的候选（也是弃用、去重的识别标记）。 */
export const CORRECTION_ANCHOR_PREFIX = 'correction://'
export const DEFAULT_EXTRACT_DAYS = 90
export const MAX_EXTRACT_DAYS = 365

/** 归一后整条相等才算无实质内容：同意类应答里没有可供执行的信息。 */
export const TRIVIAL_NOTES: readonly string[] = [
  '同意', '批准', '通过', '认可', '确认', '好', '好的', '好嘞', '可以', '没问题', '是', '嗯',
  '继续', '执行', '同意执行', '按此执行', '同意按此执行', '照此执行',
  'ok', 'okay', 'yes', 'y', 'go', 't', 'true', 'approve', 'approved',
  '不同意', '驳回', '否决', '拒绝', 'reject', 'rejected',
]

/** 列编排配置读不到时的默认适用列（看板九态里会派单的三列）。 */
export const FALLBACK_CORRECTION_COLUMNS: readonly string[] = ['todo', 'ready', 'review']

const MAX_STATEMENT = 500
const MAX_ORIGIN = 80
const DAY_MS = 86_400_000
/** 小于这个数的整数时刻按秒算（毫秒时间戳在 1e12 量级）。 */
const SECONDS_BELOW = 1e11
const SQL_CHUNK = 500

const ANCHOR_RE = /^correction:\/\/(decision|needs-input)\/(?:(approved|rejected)\/)?(\d{4}-\d{2}-\d{2})(?:\/([^\s#]*))?(?:#([0-9a-f]{8}))$/
const COMMENT_LABEL_RE = /^(?:unblock|解除阻塞|解除|答复|回复)\s*[:：]\s*/i

const msg = (e: unknown): string => (e instanceof Error ? e.message : String(e))
/** 让出事件循环：读几十个库时别把网关卡住。 */
const breathe = (): Promise<void> => new Promise((r) => setImmediate(r))

export interface CorrectionCandidate {
  signal: CorrectionSignal
  /** 人给的话（压掉多余空白，最长 500 字）。 */
  statement: string
  fingerprint: string
  anchor: string
  /** 毫秒；同一句话多次出现时取最近一次。 */
  at: number
  /** 裁决一路才有。 */
  decision?: 'approved' | 'rejected'
  /** 结构定位：板名/任务号/评论号，不含标题。 */
  origin: string
}

export interface CorrectionDeciderRow {
  name: string
  kind: 'human' | 'agent' | 'unregistered'
  decided: number
}

export interface CorrectionCollect {
  days: number
  since: number
  candidates: CorrectionCandidate[]
  decisions: { total: number; decided: number; inWindow: number; withNote: number; trivial: number; notHuman: number }
  deciders: CorrectionDeciderRow[]
  needsInput: { boards: number; windows: number; resolved: number; comments: number; humanComments: number }
  sources: { gate: 'ok' | 'failed' | 'missing'; kanban: 'ok' | 'failed' | 'degraded'; identities: 'ok' | 'failed' }
  problems: Record<string, string>
}

export interface CorrectionExtractResult extends Omit<CorrectionCollect, 'candidates'> {
  /** 新落账的候选卡（全部停用）。 */
  created: ConstraintCard[]
  skippedExisting: number
  skippedDismissed: number
}

export interface CorrectionExtractPaths {
  /** 人工授权库文件；缺省按 human-gate.ts 的解析规则。 */
  gateFile?: string
  /** 看板根；缺省 kanbanHome()。 */
  kanbanHome?: string
}

// ---------- 纯函数 ----------

/** 归一：兼容分解、转小写、去空白与标点符号。只用于判无实质内容与算指纹，不改动落账的陈述。 */
export function normalizeNote(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '')
}

export function isTrivialNote(text: string): boolean {
  const n = normalizeNote(text)
  return n === '' || TRIVIAL_NOTES.includes(n)
}

export function noteFingerprint(text: string): string {
  return createHash('sha256').update(normalizeNote(text)).digest('hex').slice(0, 8)
}

/** 陈述整理：压掉多余空白；超长截断并留省略号，不切开代理对。 */
export function statementOf(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  if (flat.length <= MAX_STATEMENT) return flat
  let cut = flat.slice(0, MAX_STATEMENT - 1)
  if (/[\uD800-\uDBFF]/.test(cut[cut.length - 1])) cut = cut.slice(0, -1)
  return `${cut}…`
}

/** 来源锚：correction://<信号>/[<裁决词>/]<日期>/<结构定位>#<指纹>。裁决一路带裁决词，面板据此显示可读来源。 */
export function correctionAnchor(
  signal: CorrectionSignal, day: string, origin: string, fingerprint: string, decision?: 'approved' | 'rejected',
): string {
  const ref = origin.replace(/[^\w.\-/@:]/g, '').slice(0, MAX_ORIGIN)
  const verdict = signal === 'decision' && decision ? `${decision}/` : ''
  return `${CORRECTION_ANCHOR_PREFIX}${signal}/${verdict}${day}${ref ? `/${ref}` : ''}#${fingerprint}`
}

export interface CorrectionAnchorParts {
  signal: CorrectionSignal
  /** 裁决一路才有。 */
  decision?: 'approved' | 'rejected'
  day: string
  origin: string
  fingerprint: string
}

export function parseCorrectionAnchor(anchor: string): CorrectionAnchorParts | null {
  const m = ANCHOR_RE.exec(anchor)
  if (!m) return null
  return {
    signal: m[1] as CorrectionSignal,
    ...(m[2] ? { decision: m[2] as 'approved' | 'rejected' } : {}),
    day: m[3], origin: m[4] ?? '', fingerprint: m[5],
  }
}

/** 提取卡的指纹；手建卡返回 null。 */
export function fingerprintOfAnchor(anchor: string): string | null {
  return parseCorrectionAnchor(anchor)?.fingerprint ?? null
}

/** 候选卡的默认适用列＝列编排表里有自动化步骤的列；配置读不到回退到三列。 */
export function defaultCorrectionColumns(): string[] {
  try {
    const cols = Object.entries(loadColumnAutomations())
      .filter(([, a]) => Array.isArray(a?.steps) && a.steps.length > 0)
      .map(([name]) => name)
      .sort()
    if (cols.length) return cols
  } catch {
    // 配置读不到：回退默认列
  }
  return [...FALLBACK_CORRECTION_COLUMNS]
}

export function extractDays(rawDays: unknown): number {
  const n = typeof rawDays === 'number' ? rawDays : typeof rawDays === 'string' && rawDays.trim() ? Number(rawDays) : NaN
  return Number.isFinite(n) && n >= 1 ? Math.min(Math.floor(n), MAX_EXTRACT_DAYS) : DEFAULT_EXTRACT_DAYS
}

/** 时刻换算：秒级整数（看板事件与评论）、毫秒（授权库）、日期文本都换成毫秒；换不出返回 null。 */
export function toMs(value: unknown): number | null {
  let ms = NaN
  if (typeof value === 'number') ms = value < SECONDS_BELOW ? value * 1000 : value
  else if (typeof value === 'string' && value.trim()) {
    const asNumber = Number(value)
    ms = Number.isFinite(asNumber) && asNumber > 0 ? (asNumber < SECONDS_BELOW ? asNumber * 1000 : asNumber) : Date.parse(value)
  }
  return Number.isFinite(ms) && ms > 0 ? ms : null
}

function dayOf(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}

// ---------- 弃用记录 ----------

function dismissedPath(): string {
  return join(storeDir(), 'dismissed.json')
}

export function listDismissedFingerprints(): string[] {
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(dismissedPath(), 'utf8'))
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw e
  }
  const list = (raw as { fingerprints?: unknown } | null)?.fingerprints
  return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : []
}

/** 记下「这张候选删过了，以后提取别再提」。只增不减。 */
export function rememberDismissed(fingerprint: string): void {
  const list = listDismissedFingerprints()
  if (list.includes(fingerprint)) return
  mkdirSync(storeDir(), { recursive: true })
  atomicWriteJson(dismissedPath(), { fingerprints: [...list, fingerprint] })
}

// ---------- 取材 ----------

interface GateRequestLike {
  id: string
  runId: string
  cardId: string
  status: 'pending' | 'approved' | 'rejected'
  createdAt: number
  scope?: 'release' | 'task'
  taskId?: string
  board?: string
  requestedBy?: string
  decidedBy?: string
  decidedAt?: number
  note?: string
  /** 授权库的类型只写人工与代批两档；真实数据里出现过别的值（自动放行），所以按文本读。 */
  deciderMode?: string
}

/** 一条裁决算不算人做的。裁决人登记为代理的不算；记了裁决模式的只认「人工」一档（代批、自动放行都不算）；
 *  没记模式的旧记录只排除自己批自己的——代批在授权库里的定义就是裁决人与申请人是同一主体（见 human-gate.ts）。 */
export function isHumanDecision(
  r: Pick<GateRequestLike, 'deciderMode' | 'requestedBy' | 'decidedBy'>,
  kind: CorrectionDeciderRow['kind'],
): boolean {
  if (kind === 'agent') return false
  if (typeof r.deciderMode === 'string' && r.deciderMode.trim()) return r.deciderMode.trim() === 'human'
  const requester = String(r.requestedBy ?? '').trim()
  return requester === '' || requester !== String(r.decidedBy ?? '').trim()
}

/** 授权库是数组或 {requests:[…]} 两种形状都认；只留字段齐全的已裁决记录。 */
function readGateFile(file: string): { total: number; decided: GateRequestLike[] } {
  const raw = JSON.parse(readFileSync(file, 'utf8')) as unknown
  const list = Array.isArray(raw) ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as { requests?: unknown }).requests)
      ? (raw as { requests: unknown[] }).requests : []
  const decided: GateRequestLike[] = []
  for (const r of list as GateRequestLike[]) {
    if (!r || typeof r !== 'object') continue
    if (r.status !== 'approved' && r.status !== 'rejected') continue
    if (typeof r.id !== 'string' || typeof r.runId !== 'string' || typeof r.cardId !== 'string') continue
    decided.push(r)
  }
  return { total: list.length, decided }
}

function hasTable(db: DatabaseSync, name: string): boolean {
  const row = db.prepare(`SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = ?`).get(name)
  return Boolean(row)
}

interface NeedsInputWindow { taskId: string; start: number; end: number | null }

/** 「需要人输入」的阻塞窗口：从阻塞事件起，到同任务下一条解除阻塞事件止。按任务号、事件号排序后一次扫描。 */
export function needsInputWindowsOf(rows: Array<{ task_id: string; kind: string; id: number; created_at: unknown; block_kind: string | null }>): NeedsInputWindow[] {
  const sorted = [...rows].sort((a, b) => (a.task_id < b.task_id ? -1 : a.task_id > b.task_id ? 1 : a.id - b.id))
  const windows: NeedsInputWindow[] = []
  let open: NeedsInputWindow | null = null
  let openTask: string | null = null
  for (const row of sorted) {
    if (row.task_id !== openTask) {
      open = null
      openTask = row.task_id
    }
    if (row.kind === 'blocked') {
      if (row.block_kind !== 'needs_input' || open) continue
      const start = toMs(row.created_at)
      if (start === null) continue
      open = { taskId: row.task_id, start, end: null }
      windows.push(open)
    } else if (open) {
      const end = toMs(row.created_at)
      if (end !== null) {
        open.end = end
        open = null
      }
    }
  }
  return windows
}

function chunked<T>(items: T[], size = SQL_CHUNK): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

/** 逐个看板库找窗口与窗口内评论；单个库读不了记下来，其余照读。 */
async function scanNeedsInput(
  home: string,
  since: number,
  onComment: (c: { board: string; taskId: string; commentId: number; author: string; body: string; at: number; window: NeedsInputWindow }) => void,
): Promise<{ boards: number; windows: number; resolved: number; comments: number; failed: string[] }> {
  const out = { boards: 0, windows: 0, resolved: 0, comments: 0, failed: [] as string[] }
  const boards = allBoardDbsOf(home, { skipUnderscored: true })
  for (const board of boards) {
    let db: DatabaseSync | null = null
    try {
      db = new DatabaseSync(board.dbPath, { readOnly: true })
      if (!hasTable(db, 'task_events')) {
        db.close()
        continue
      }
      out.boards += 1
      const rows = db.prepare(
        `SELECT task_id, kind, id, created_at,
                CASE WHEN kind = 'blocked' AND json_valid(payload) THEN json_extract(payload, '$.kind') END AS block_kind
         FROM task_events WHERE kind IN ('blocked', 'unblocked')`,
      ).all() as Array<{ task_id: string; kind: string; id: number; created_at: unknown; block_kind: string | null }>
      // 窗口早就关上且整段都在时间窗之前的不再看
      const windows = needsInputWindowsOf(rows).filter((w) => w.end === null || w.end >= since)
      out.windows += windows.length
      out.resolved += windows.filter((w) => w.end !== null).length
      if (!windows.length || !hasTable(db, 'task_comments')) {
        db.close()
        await breathe()
        continue
      }
      const byTask = new Map<string, NeedsInputWindow[]>()
      for (const w of windows) byTask.set(w.taskId, [...(byTask.get(w.taskId) ?? []), w])
      for (const taskIds of chunked([...byTask.keys()])) {
        const select = db.prepare(`SELECT id, task_id, author, body, created_at FROM task_comments WHERE task_id IN (${taskIds.map(() => '?').join(',')})`)
        const comments = select.all(...taskIds) as Array<{ id: number; task_id: string; author: string; body: string; created_at: unknown }>
        for (const c of comments) {
          const at = toMs(c.created_at)
          if (at === null || at < since) continue
          const window = (byTask.get(c.task_id) ?? []).find((w) => w.start <= at && (w.end === null || at <= w.end))
          if (!window) continue
          out.comments += 1
          onComment({ board: board.slug, taskId: c.task_id, commentId: c.id, author: String(c.author ?? ''), body: String(c.body ?? ''), at, window })
        }
      }
      db.close()
    } catch (e) {
      if (db) {
        try { db.close() } catch { /* 关库失败不掩盖原错 */ }
      }
      out.failed.push(`${board.slug}：${msg(e)}`)
    }
    await breathe()
  }
  return out
}

/** 取材（不落账）：两路各自读、各自降级，结果里带计数、裁决人明细与问题说明。 */
export async function collectCorrections(
  rawDays: unknown,
  now = Date.now(),
  paths: CorrectionExtractPaths = {},
): Promise<CorrectionCollect> {
  const days = extractDays(rawDays)
  const since = now - days * DAY_MS
  const out: CorrectionCollect = {
    days, since, candidates: [],
    decisions: { total: 0, decided: 0, inWindow: 0, withNote: 0, trivial: 0, notHuman: 0 },
    deciders: [],
    needsInput: { boards: 0, windows: 0, resolved: 0, comments: 0, humanComments: 0 },
    sources: { gate: 'missing', kanban: 'ok', identities: 'ok' },
    problems: {},
  }
  const byPrint = new Map<string, CorrectionCandidate>()
  const keep = (cand: CorrectionCandidate): void => {
    const prev = byPrint.get(cand.fingerprint)
    if (!prev || prev.at <= cand.at) byPrint.set(cand.fingerprint, cand)
  }

  // 身份台账：登记为人的名字、登记为代理/机器人/服务的名字
  const humanNames = new Set<string>()
  const agentNames = new Set<string>()
  try {
    for (const i of listIdentities()) (i.kind === 'human' ? humanNames : agentNames).add(i.name)
  } catch (e) {
    out.sources.identities = 'failed'
    out.problems.identities = `身份台账读不到：${msg(e)}；裁决人全部按未登记处理，需要人输入一路不取材`
  }
  const kindOf = (name: string): CorrectionDeciderRow['kind'] => (humanNames.has(name) ? 'human' : agentNames.has(name) ? 'agent' : 'unregistered')

  // 取材①：裁决。直接读磁盘现状，不经 human-gate.ts 的进程缓存（按路径为键，文件更新后不重读）
  const gateFile = paths.gateFile?.trim() || humanGateStoreFile()
  if (!existsSync(gateFile)) {
    out.sources.gate = 'missing'
  } else {
    const deciders = new Map<string, CorrectionDeciderRow>()
    let gate: { total: number; decided: GateRequestLike[] } | null = null
    try {
      gate = readGateFile(gateFile)
      out.sources.gate = 'ok'
      out.decisions.total = gate.total
      out.decisions.decided = gate.decided.length
    } catch (e) {
      out.sources.gate = 'failed'
      out.problems.gate = `授权库读不到：${msg(e)}；裁决一路不出候选`
    }
    for (const r of gate?.decided ?? []) {
      const at = toMs(r.decidedAt) ?? toMs(r.createdAt)
      if (at === null || at < since || at > now) continue
      out.decisions.inWindow += 1
      const name = String(r.decidedBy ?? '').trim() || '（未记录裁决人）'
      const row = deciders.get(name) ?? { name, kind: kindOf(name), decided: 0 }
      row.decided += 1
      deciders.set(name, row)
      if (!isHumanDecision(r, row.kind)) {
        out.decisions.notHuman += 1
        continue
      }
      const text = statementOf(String(r.note ?? ''))
      if (!text) continue
      out.decisions.withNote += 1
      if (isTrivialNote(text)) {
        out.decisions.trivial += 1
        continue
      }
      const fingerprint = noteFingerprint(text)
      const decision: 'approved' | 'rejected' = r.status === 'approved' ? 'approved' : 'rejected'
      const origin = r.scope === 'task'
        ? `${r.board ?? 'default'}/${r.taskId ?? r.cardId}`
        : `run/${r.runId}`
      keep({
        signal: 'decision', statement: text, fingerprint,
        anchor: correctionAnchor('decision', dayOf(at), origin, fingerprint, decision), at,
        decision, origin: `任务 ${r.taskId ?? r.cardId}（${r.board ?? 'default'} 板）`,
      })
    }
    out.deciders = [...deciders.values()].sort((a, b) => b.decided - a.decided || (a.name < b.name ? -1 : 1))
  }

  // 取材②：需要人输入的窗口内、登记为人的评论
  const kanban = paths.kanbanHome?.trim() || kanbanHome()
  let scanned = { boards: 0, windows: 0, resolved: 0, comments: 0, failed: [] as string[] }
  try {
    scanned = await scanNeedsInput(kanban, since, (c) => {
      if (!humanNames.has(c.author)) return
      out.needsInput.humanComments += 1
      const text = statementOf(c.body.replace(COMMENT_LABEL_RE, ''))
      if (!text || isTrivialNote(text)) return
      const fingerprint = noteFingerprint(text)
      const origin = `${c.board}/${c.taskId}@${c.commentId}`
      keep({
        signal: 'needs-input', statement: text, fingerprint,
        anchor: correctionAnchor('needs-input', dayOf(c.at), origin, fingerprint), at: c.at, origin,
      })
    })
  } catch (e) {
    scanned.failed.push(`看板库枚举失败：${msg(e)}`)
  }
  const { failed, ...counts } = scanned
  out.needsInput = { ...counts, humanComments: out.needsInput.humanComments }
  if (failed.length) {
    // 一处都打不开算整路失败；打开了部分算降级（计数只含读到的部分）
    out.sources.kanban = out.needsInput.boards > 0 ? 'degraded' : 'failed'
    out.problems.kanban = `${failed.length} 处读不到：${failed.join('；')}`
  }

  out.candidates = [...byPrint.values()].sort((a, b) => a.at - b.at || (a.fingerprint < b.fingerprint ? -1 : 1))
  return out
}

// ---------- 落账 ----------

/** 提取并落账：候选以停用状态进约束卡注册表；同指纹的已有卡、删过的都不重复落。 */
export async function extractConstraintCards(
  rawDays: unknown,
  now = Date.now(),
  paths: CorrectionExtractPaths = {},
): Promise<CorrectionExtractResult> {
  const collect = await collectCorrections(rawDays, now, paths)
  // 约束库读坏时这里直接抛：把坏文件当空账会让随后的写卡把注册表整体覆盖
  const known = new Set<string>()
  for (const card of listConstraintCards()) {
    const fingerprint = fingerprintOfAnchor(card.sourceAnchor)
    if (fingerprint) known.add(fingerprint)
  }
  const dismissed = new Set<string>()
  let dismissedProblem: string | null = null
  try {
    for (const f of listDismissedFingerprints()) dismissed.add(f)
  } catch (e) {
    dismissedProblem = `弃用记录读不到：${msg(e)}；本次提取不按弃用记录去重`
  }
  const columns = defaultCorrectionColumns()
  const created: ConstraintCard[] = []
  let skippedExisting = 0
  let skippedDismissed = 0
  for (const cand of collect.candidates) {
    if (dismissed.has(cand.fingerprint)) {
      skippedDismissed += 1
      continue
    }
    if (known.has(cand.fingerprint)) {
      skippedExisting += 1
      continue
    }
    created.push(createConstraintCard({
      statement: cand.statement,
      sourceAnchor: cand.anchor,
      scope: { columns: [...columns] },
      enabled: false,
    }))
    known.add(cand.fingerprint)
  }
  const { candidates: _dropped, ...rest } = collect
  if (dismissedProblem) rest.problems = { ...rest.problems, dismissed: dismissedProblem }
  return { ...rest, created, skippedExisting, skippedDismissed }
}
