// 会话只读来源与租户过滤（task-2）：studio 主库与 profile state.db 的会话列举与消息读取。
// 边界由规格锁定（2026-12-02-qianwen-friction-knowledge-evolution-design.md §2）：
//   - 全部 SQL 用 node:sqlite readOnly + 绑定参数，绝不字符串拼接用户输入；
//   - profile 名称校验与授权先于任何文件探测；库路径固定
//     HERMES_HOME/profiles/<profile>/state.db（测试经 opts.profilesRoot 注入），请求体
//     永远拿不到 dbFile/profilesRoot——这两个选项只给测试注入；
//   - 普通用户 studio 源按 user_id/studio_user_id 过滤；profile 源按 profile 授权整库放行；
//   - 读取时重做归属复查，不信任调用方传入的 ref。
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { canAccessProfile } from '../platform/authz/policy'
import type { PlatformPrincipal } from '../../platform/contracts/identity'
import { hermesHome } from '../lib/paths'
// 主库候选链单一复用（incident-sources 同思路，不另立候选序）
import { findFirstDb } from '../incident/incident-sources'
import type { SessionSource, SourceMessage } from './types'

export interface FrictionActor {
  id: string
  username: string
  role: string
  profiles: string[]
  status?: string
}

export interface SessionRef {
  sessionId: string
  title?: string
  profile?: string
  messageCount?: number
  lastActiveAt?: number
  /** 本轮不取首条预览：恒 null 不猜。 */
  firstUserPreview?: null
}

export interface SessionListResult {
  available: boolean
  reason?: string
  rows: SessionRef[]
}

export interface ListSessionsOpts {
  /** 测试注入专用；路由层不传（规格 §2：请求体不得替换数据库路径）。 */
  dbFile?: string
  /** 测试注入专用；路由层不传。 */
  profilesRoot?: string
  /** 会话时间窗（天）；缺省不设窗。 */
  days?: number
  /** 窗口锚点（秒，测试确定性用）；缺省取当前时刻。 */
  now?: number
}

export interface ReadSelectedOpts {
  /** 缺省 'studio'（task-2 简报基准用例口径）。 */
  source?: SessionSource
  profile?: string | null
  dbFile?: string
  profilesRoot?: string
}

// 归属谓词全列形态（task-2 简报逐字）：super_admin 直通，否则命中任一归属列。
const STUDIO_WHERE = `(? = 'super_admin' OR s.user_id = ? OR s.studio_user_id = ?)`

export function assertProfileName(profile: string): void {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(profile) || profile.includes('..')) {
    throw Object.assign(new Error('profile 参数非法'), { status: 400, code: 'invalid_profile_name' })
  }
}

export function sessionIdIn(refs: SessionRef[], sessionId: string): boolean {
  return refs.some(ref => ref.sessionId === sessionId)
}

// ---------- 内部工具 ----------

interface NormalizedActor extends FrictionActor {
  profiles: string[]
  status: string
}

// JWT principal 缺 profiles 按 [username] 回填、缺 status 按 active（authz middleware N28-3/N29-17 先例）。
function normalizeActor(actor: FrictionActor): NormalizedActor {
  return {
    ...actor,
    profiles: Array.isArray(actor.profiles) ? actor.profiles : (actor.username ? [actor.username] : []),
    status: actor.status ?? 'active',
  }
}

// profile 授权：单一口径走平台 canAccessProfile（status==='active' 且 profiles 命中）。
// 不做 profiles 命中兜底——那会给 status 非 active 的 actor 放行整库（2026-12-02 审查修复）；
// middleware 先例回填后也只调 canAccessProfile，无 OR 兜底。
function profileAllowed(actor: NormalizedActor, profile: string): boolean {
  // 超管与普通用户统一走 canAccessProfile：避免绕过 status 检查放行显式 disabled 超管（L064）
  const principal: PlatformPrincipal = {
    id: actor.id,
    username: actor.username,
    role: actor.role === 'super_admin' ? 'super_admin' : undefined,
    // 归一只做「缺场=在役」（middleware N29-17 先例）；显式 disabled 或未知值交由
    // canAccessProfile 的 ==='active' 判定拒绝，不在此放大。
    status: actor.status as PlatformPrincipal['status'],
    profiles: actor.profiles,
  }
  return canAccessProfile(principal, profile)
}

function frictionError(status: number, code: string, message: string): Error {
  return Object.assign(new Error(message), { status, code })
}

// 库内时间戳秒/毫秒自适配：毫秒整数必 ≥10^12，秒级（含 orchestrator state.db 的 REAL 秒）乘 1000。
function normalizeTs(raw: unknown): number | null {
  const n = typeof raw === 'number' ? raw : Number(raw)
  if (!Number.isFinite(n) || n <= 0) return null
  return n < 1e12 ? Math.round(n * 1000) : n
}

type SessionRow = Record<string, unknown>

function openReadonly(file: string): DatabaseSync {
  return new DatabaseSync(file, { readOnly: true })
}

// 列清单走 PRAGMA 自适配（库结构随上游演进；表名为本模块常量，无注入面）。
function tableColumns(db: DatabaseSync, table: string): Set<string> {
  try {
    const rows = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>
    return new Set(rows.map(r => r.name))
  } catch {
    return new Set()
  }
}

function resolveProfileDb(profile: string, opts: { profilesRoot?: string }): string {
  // 调用方保证：名称校验与授权已先于本函数的路径拼接（先授权后探测的顺序红线）。
  const root = opts.profilesRoot?.trim() || join(hermesHome(), 'profiles')
  return join(root, profile, 'state.db')
}

// studio 主库解析：测试注入 dbFile 时严格取用（不回退宿主库，避免测试误读真实数据）；
// 正式路径走 incident-sources 的候选链。
function resolveStudioDb(opts: { dbFile?: string }): string | null {
  if (opts.dbFile) return opts.dbFile
  return findFirstDb()
}

function windowSinceMs(opts: { days?: number; now?: number }): number | null {
  if (typeof opts.days !== 'number' || !Number.isFinite(opts.days)) return null
  const days = Math.max(0, Math.floor(opts.days))
  const nowSec = typeof opts.now === 'number' && Number.isFinite(opts.now) ? opts.now : Math.floor(Date.now() / 1000)
  return Math.round(nowSec * 1000) - days * 86400_000
}

// studio 归属谓词：全列形态用简报锁定的 STUDIO_WHERE；缺列库退化为存在的归属列（绑定参数不变）。
function studioOwnership(actor: NormalizedActor, cols: Set<string>): { where: string; params: string[] } {
  const fullForm = cols.has('user_id') && cols.has('studio_user_id')
  if (fullForm) return { where: STUDIO_WHERE, params: [actor.role, actor.id, actor.id] }
  const conds = ["? = 'super_admin'"]
  const params: string[] = [actor.role]
  if (cols.has('user_id')) { conds.push('s.user_id = ?'); params.push(actor.id) }
  if (cols.has('studio_user_id')) { conds.push('s.studio_user_id = ?'); params.push(actor.id) }
  return { where: conds.join(' OR '), params }
}

// ---------- 会话列举 ----------

interface ListContext {
  source: SessionSource
  profile?: string
  sinceMs: number | null
}

function listFromDb(file: string, actor: NormalizedActor, ctx: ListContext): SessionListResult {
  let db: DatabaseSync
  try {
    db = openReadonly(file)
  } catch {
    return { available: false, reason: ctx.source === 'profile' ? 'profile_state_db_missing' : 'studio_db_missing', rows: [] }
  }
  try {
    const cols = tableColumns(db, 'sessions')
    if (!cols.has('id')) return { available: false, reason: 'sessions_table_missing', rows: [] }
    const hasMessages = tableColumns(db, 'messages').has('session_id')

    const selectCols = ['s.id']
    for (const col of ['title', 'profile', 'started_at', 'last_active']) {
      if (cols.has(col)) selectCols.push(`s.${col}`)
    }
    const joinExpr = hasMessages ? 'LEFT JOIN messages m ON m.session_id = s.id' : ''
    const messageCountExpr = hasMessages ? 'COUNT(m.id) AS message_count' : '0 AS message_count'
    const orderExpr = cols.has('last_active') ? 's.last_active' : cols.has('started_at') ? 's.started_at' : 's.id'

    const params: string[] = []
    let where = '1 = 1'
    if (ctx.source === 'studio') {
      const ownership = studioOwnership(actor, cols)
      where = ownership.where
      params.push(...ownership.params)
    }

    const raw = db.prepare(
      `SELECT ${selectCols.join(', ')}, ${messageCountExpr}
       FROM sessions s ${joinExpr}
       WHERE ${where}
       GROUP BY s.id
       ORDER BY ${orderExpr} DESC, s.id DESC`,
    ).all(...params) as SessionRow[]

    const rows: SessionRef[] = []
    for (const row of raw) {
      const lastActiveMs = normalizeTs(row.last_active) ?? normalizeTs(row.started_at)
      // 设窗时无法证明在窗内的会话不冒充全量，如实排除。
      if (ctx.sinceMs !== null && (lastActiveMs === null || lastActiveMs < ctx.sinceMs)) continue
      const ref: SessionRef = {
        sessionId: String(row.id),
        firstUserPreview: null,
      }
      if (row.title !== undefined && row.title !== null && String(row.title) !== '') ref.title = String(row.title)
      if (ctx.profile) ref.profile = ctx.profile
      else if (row.profile !== undefined && row.profile !== null && String(row.profile) !== '') ref.profile = String(row.profile)
      if (hasMessages) ref.messageCount = Number(row.message_count) || 0
      if (lastActiveMs !== null) ref.lastActiveAt = lastActiveMs
      rows.push(ref)
    }
    return { available: true, rows }
  } catch (error) {
    // 只读列举 fail-soft：库损坏/结构漂移如实降级，不阻断、不造数。
    return { available: false, reason: `session_list_error: ${(error as Error).message}`, rows: [] }
  } finally {
    try { db.close() } catch { /* 已关 */ }
  }
}

export async function listAccessibleSessions(
  actor: FrictionActor,
  source: SessionSource,
  profile: string | null,
  opts: ListSessionsOpts = {},
): Promise<SessionListResult> {
  const normalized = normalizeActor(actor)
  if (source === 'profile') {
    // 畸形名 400 先于授权（authz middleware 先例）；授权 403 先于任何文件探测。
    if (typeof profile !== 'string' || !profile) {
      throw frictionError(400, 'invalid_profile_name', 'profile 参数缺失')
    }
    assertProfileName(profile)
    if (!profileAllowed(normalized, profile)) {
      throw frictionError(403, 'profile_forbidden', '无权访问该 profile')
    }
    return listFromDb(resolveProfileDb(profile, opts), normalized, {
      source: 'profile',
      profile,
      sinceMs: windowSinceMs(opts),
    })
  }
  const file = resolveStudioDb(opts)
  if (!file) return { available: false, reason: 'studio_db_missing', rows: [] }
  return listFromDb(file, normalized, { source: 'studio', sinceMs: windowSinceMs(opts) })
}

// ---------- 消息读取 ----------

const MESSAGE_SELECT_COLS = ['id', 'session_id', 'role', 'content', 'timestamp'] as const
const MESSAGE_OPTIONAL_COLS = ['tool_call_id', 'tool_calls', 'tool_name', 'finish_reason', 'task_id'] as const

type MessageRow = Record<string, unknown>

// tool_calls JSON 两形态（数组或 {tool_calls:[…]}），元素取 function.name；ok 由整行推导（task-1 口径）。
// tool 结果行通常只带 tool_name 列而不带 tool_calls JSON：此时以 tool_name 兜底合成一条，
// 保证 role/finish_reason=error 的失败语义能穿过 turns 层的 toolCalls[0].ok 读取。
function parseToolCalls(raw: unknown, ok: boolean, toolName: string | null): Array<{ id?: string; name: string; ok: boolean }> {
  const fromJson: Array<{ id?: string; name: string; ok: boolean }> = []
  if (typeof raw === 'string' && raw.trim() !== '') {
    try {
      const parsed = JSON.parse(raw) as unknown
      const arr = Array.isArray(parsed) ? parsed : (parsed as { tool_calls?: unknown } | null)?.tool_calls
      if (Array.isArray(arr)) {
        for (const entry of arr) {
          const name = (entry as { function?: { name?: unknown } } | null)?.function?.name
          if (typeof name !== 'string' || name === '') continue
          const id = (entry as { id?: unknown } | null)?.id
          fromJson.push({
            ...(typeof id === 'string' && id !== '' ? { id } : {}),
            name,
            ok,
          })
        }
      }
    } catch { /* 坏 JSON 按 fallback 走 */ }
  }
  if (fromJson.length === 0 && toolName) return [{ name: toolName, ok }]
  return fromJson
}

function toSourceMessage(row: MessageRow, sessionId: string, cols: Set<string>): SourceMessage {
  const id = Number(row.id)
  const role = String(row.role ?? '')
  const finishReason = cols.has('finish_reason') && row.finish_reason !== null && row.finish_reason !== undefined
    ? String(row.finish_reason)
    : null
  const toolCallId = cols.has('tool_call_id') && row.tool_call_id !== null && row.tool_call_id !== undefined && String(row.tool_call_id) !== ''
    ? String(row.tool_call_id)
    : undefined
  // ok 推导：role=error 或 finish_reason=error 视为失败，其余成功（task-1 简报口径）。
  const ok = role !== 'error' && finishReason !== 'error'
  const ts = normalizeTs(row.timestamp)
  const toolName = cols.has('tool_name') && row.tool_name !== null && row.tool_name !== undefined && String(row.tool_name) !== ''
    ? String(row.tool_name)
    : undefined
  return {
    id,
    // eventId 优先 tool_call_id，否则 sessionId:id（task-1 简报口径，buildTurns 去重键）。
    eventId: toolCallId ?? `${sessionId}:${id}`,
    sessionId,
    role,
    content: row.content !== null && row.content !== undefined ? String(row.content) : '',
    timestamp: ts ?? 0,
    ...(toolName ? { toolName } : {}),
    ...(toolCallId ? { toolCallId } : {}),
    toolCalls: parseToolCalls(cols.has('tool_calls') ? row.tool_calls : null, ok, toolName ?? null),
    taskId: cols.has('task_id') && row.task_id !== null && row.task_id !== undefined && String(row.task_id) !== ''
      ? String(row.task_id)
      : null,
  }
}

function readSessionMessages(db: DatabaseSync, sessionId: string): SourceMessage[] {
  const cols = tableColumns(db, 'messages')
  for (const col of MESSAGE_SELECT_COLS) {
    if (!cols.has(col)) return []
  }
  const selectCols: string[] = [...MESSAGE_SELECT_COLS]
  for (const col of MESSAGE_OPTIONAL_COLS) {
    if (cols.has(col)) selectCols.push(col)
  }
  const raw = db.prepare(
    `SELECT ${selectCols.join(', ')} FROM messages WHERE session_id = ? ORDER BY timestamp ASC, id ASC`,
  ).all(sessionId) as MessageRow[]
  return raw.map(row => toSourceMessage(row, sessionId, cols))
}

export async function readSelectedMessages(
  actor: FrictionActor,
  refs: SessionRef[],
  opts: ReadSelectedOpts = {},
): Promise<Array<{ sessionId: string; messages: SourceMessage[] }>> {
  const normalized = normalizeActor(actor)
  const source: SessionSource = opts.source ?? 'studio'
  const profile = opts.profile ?? null
  if (source === 'profile') {
    // 与列举同一顺序红线：名称 400 → 授权 403 → 才允许触碰文件系统。
    if (typeof profile !== 'string' || !profile) {
      throw frictionError(400, 'invalid_profile_name', 'profile 参数缺失')
    }
    assertProfileName(profile)
    if (!profileAllowed(normalized, profile)) {
      throw frictionError(403, 'profile_forbidden', '无权访问该 profile')
    }
  }
  const file = source === 'profile' ? resolveProfileDb(profile as string, opts) : resolveStudioDb(opts)
  if (!file) throw frictionError(503, 'source_unavailable', '会话主库不可用')
  let db: DatabaseSync
  try {
    db = openReadonly(file)
  } catch {
    throw frictionError(503, 'source_unavailable', `会话库不可读: ${file}`)
  }
  try {
    const sessionCols = tableColumns(db, 'sessions')
    if (!sessionCols.has('id')) throw frictionError(503, 'source_unavailable', 'sessions 表缺失')
    const ownership = source === 'studio' ? studioOwnership(normalized, sessionCols) : null
    const existsStmt = db.prepare(`SELECT 1 FROM sessions s WHERE s.id = ?${ownership ? ` AND (${ownership.where})` : ''}`)
    const existsParams = ownership ? ownership.params : []

    const out: Array<{ sessionId: string; messages: SourceMessage[] }> = []
    const seen = new Set<string>()
    for (const ref of refs) {
      const sessionId = String(ref?.sessionId ?? '')
      if (!sessionId) throw frictionError(400, 'invalid_session_ref', '会话 ref 缺 sessionId')
      if (seen.has(sessionId)) continue
      seen.add(sessionId)
      // 二次归属复查：ref 只是意图，真正的授权必须对着库内行重做（变异探针守门点）。
      const owned = existsStmt.get(sessionId, ...existsParams)
      if (!owned) throw frictionError(403, 'session_forbidden', '会话不属于当前授权范围')
      out.push({ sessionId, messages: readSessionMessages(db, sessionId) })
    }
    return out
  } finally {
    try { db.close() } catch { /* 已关 */ }
  }
}
