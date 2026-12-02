// custom/server/cua/control.ts
// CUA 控制权账本：agent/human 两态 + append-only 审计。
// 语义：文件缺失或会话条目缺失=默认 agent；文件存在但不可读/损坏=按 human（fail-closed）。
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { appendJsonl, atomicWriteJson } from '../lib/fs-store'

export type ControlOwner = 'agent' | 'human'

export interface ControlEntry {
  owner: ControlOwner
  since: number
  actor: string
  reason: string
  /** 控制态文件损坏时的只读投影；写入一律先抛 ControlStateUnreadableError */
  unreadable?: boolean
}

export interface ControlStateFile {
  version: 1
  sessions: Record<string, ControlEntry>
}

export interface ControlAuditRow {
  at: number
  sessionId: string
  from: ControlOwner
  to: ControlOwner
  actor: string
  reason: string
  source: 'api'
}

export interface ControlTransition {
  entry: ControlEntry
  already: boolean
  warning?: string
}

export class ControlStateUnreadableError extends Error {
  readonly code = 'control-state-unreadable'
  constructor(message = 'control state unreadable') {
    super(message)
    this.name = 'ControlStateUnreadableError'
  }
}

/** 人工接管时仍允许的方法：只读观察 + 无害自清理/生命周期。 */
export const OBSERVE_METHODS: ReadonlySet<string> = new Set([
  'health', 'permission_status', 'screenshot', 'list_displays', 'list_apps', 'list_applications',
  'list_windows', 'get_app_state', 'cursor_position', 'broker_info', 'application_info',
  'capture_app', 'element_at_point',
])

export const SAFE_METHODS: ReadonlySet<string> = new Set([
  'wait', 'cancel_input_holds', 'pip_clear_dismissed', 'request_access',
  'stop_computer_control', 'authenticate',
])

/** 人工接管下是否放行；不在两个允许清单里的一切方法默认拒绝。 */
export function isMethodAllowedDuringHuman(method: string): boolean {
  return OBSERVE_METHODS.has(method) || SAFE_METHODS.has(method)
}

export function controlStorePath(): string {
  const override = process.env.IDE_CUA_CONTROL_FILE?.trim()
  if (override) return override
  return join(__dirname, '..', '..', '..', 'runtime', 'ide-cua-control.json')
}

export function controlAuditPath(): string {
  const override = process.env.IDE_CUA_CONTROL_AUDIT?.trim()
  if (override) return override
  const base = controlStorePath()
  return base.endsWith('.json') ? `${base.slice(0, -5)}.jsonl` : `${base}.jsonl`
}

function normalizeEntry(value: unknown): ControlEntry | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  const owner = v.owner
  if (owner !== 'agent' && owner !== 'human') return null
  if (typeof v.since !== 'number' || !Number.isFinite(v.since)) return null
  if (typeof v.actor !== 'string' || !v.actor.trim()) return null
  if (typeof v.reason !== 'string') return null
  return { owner, since: v.since, actor: v.actor, reason: v.reason }
}

/** 读当前态：文件不存在=空态；其余读取/解析/形状错误一律抛 ControlStateUnreadableError。 */
export function readControlState(): ControlStateFile {
  const file = controlStorePath()
  let raw: string
  try {
    raw = readFileSync(file, 'utf8')
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { version: 1, sessions: {} }
    throw new ControlStateUnreadableError(`control state unreadable: ${file}`)
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new ControlStateUnreadableError(`control state is not valid JSON: ${file}`)
  }
  const doc = parsed as { version?: unknown; sessions?: unknown }
  if (!doc || doc.version !== 1 || !doc.sessions || typeof doc.sessions !== 'object' || Array.isArray(doc.sessions)) {
    throw new ControlStateUnreadableError(`control state shape invalid: ${file}`)
  }
  const sessions: Record<string, ControlEntry> = {}
  for (const [id, value] of Object.entries(doc.sessions as Record<string, unknown>)) {
    const entry = normalizeEntry(value)
    if (!entry) throw new ControlStateUnreadableError(`control entry invalid: ${id}`)
    sessions[id] = entry
  }
  return { version: 1, sessions }
}

function writeControlState(state: ControlStateFile): void {
  atomicWriteJson(controlStorePath(), state, { fsync: true, indent: 1 })
}

function appendControlAudit(row: ControlAuditRow): string | null {
  try {
    appendJsonl(controlAuditPath(), row)
    return null
  } catch (e) {
    return e instanceof Error ? e.message : String(e)
  }
}

function transition(sessionId: string, owner: ControlOwner, actor: string, reason: string): ControlTransition {
  const id = String(sessionId || '').trim()
  if (!id) throw new Error('sessionId is required')
  const state = readControlState()
  const prev = state.sessions[id]?.owner ?? 'agent'
  if (prev === owner) {
    return {
      entry: state.sessions[id] ?? { owner, since: 0, actor: 'system', reason: 'default' },
      already: true,
    }
  }
  const entry: ControlEntry = {
    owner,
    since: Date.now(),
    actor: actor.trim() || 'unknown',
    reason: reason.trim() || (owner === 'human' ? 'manual takeover' : 'hand back'),
  }
  state.sessions[id] = entry
  writeControlState(state)
  const warning = appendControlAudit({
    at: entry.since, sessionId: id, from: prev, to: owner,
    actor: entry.actor, reason: entry.reason, source: 'api',
  })
  return { entry, already: false, ...(warning ? { warning } : {}) }
}

export function takeOver(sessionId: string, actor: string, reason = 'manual takeover'): ControlTransition {
  return transition(sessionId, 'human', actor, reason)
}

export function release(sessionId: string, actor: string, reason = 'hand back'): ControlTransition {
  return transition(sessionId, 'agent', actor, reason)
}

/** 读投影：损坏时返回 human + unreadable，供 UI 显示；不抛。 */
export function getControl(sessionId: string): ControlEntry {
  const id = String(sessionId || '').trim()
  try {
    const state = readControlState()
    return state.sessions[id] ?? { owner: 'agent', since: 0, actor: 'system', reason: 'default' }
  } catch {
    return { owner: 'human', since: 0, actor: 'system', reason: 'control-state-unreadable', unreadable: true }
  }
}

/** broker 每次输入调用前的硬判定：损坏按 human。 */
export function isHumanControl(sessionId: string): boolean {
  return getControl(sessionId).owner === 'human'
}
