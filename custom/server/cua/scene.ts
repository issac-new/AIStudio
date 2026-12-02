// custom/server/cua/scene.ts
// 现场数据面：动作环形缓冲（最近 50 条）+ 按需截图（500ms 缓存）+ 权限/显示读取。
// 帧只在内存；失败如实返回 available:false，不造占位图。
// socket 由调用方（REST handler）从 policy 取出后传入——本模块不读策略文件。
import { cuaModulePath } from './source'

export interface CuaAction {
  at: number
  method: string
  x: number | null
  y: number | null
  toX?: number | null
  toY?: number | null
  ok: boolean
  reason?: string
}

export interface CuaFrame {
  available: boolean
  dataUrl?: string
  bytes?: number
  capturedAt?: number
  reason?: string
  cached?: boolean
}

export interface CuaPermissions {
  accessibility: string
  screenRecording: string
}

export interface CuaDisplay {
  id: number
  name: string
  resolution: string | null
}

export interface BrokerCall {
  (args: { socketPath: string; method: string; params?: Record<string, unknown>; timeoutMs?: number }): Promise<unknown>
}

const RING_MAX = 50
const FRAME_CACHE_MS = 500
const rings = new Map<string, CuaAction[]>()
const frameCache = new Map<string, { at: number; frame: CuaFrame }>()
let brokerCall: BrokerCall | null = null

export function resetSceneForTests(): void {
  rings.clear()
  frameCache.clear()
  brokerCall = null
}

export async function loadBrokerCall(): Promise<BrokerCall> {
  if (brokerCall) return brokerCall
  const mod = await import(/* @vite-ignore */ cuaModulePath('broker.js')) as { callBrokerMethod: BrokerCall }
  brokerCall = mod.callBrokerMethod
  return brokerCall
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

export function normalizePoint(
  method: string,
  params?: Record<string, unknown>,
): { x: number | null; y: number | null; toX?: number | null; toY?: number | null } {
  const p = params ?? {}
  const point = p.point as { x?: unknown; y?: unknown } | undefined
  if (point && typeof point === 'object') return { x: num(point.x), y: num(point.y) }
  if (method === 'drag') {
    const from = p.from as { x?: unknown; y?: unknown } | undefined
    const to = p.to as { x?: unknown; y?: unknown } | undefined
    return { x: num(from?.x), y: num(from?.y), toX: num(to?.x), toY: num(to?.y) }
  }
  return { x: num(p.x), y: num(p.y) }
}

export function recordAction(sessionId: string, action: CuaAction): void {
  const list = rings.get(sessionId) ?? []
  list.push(action)
  if (list.length > RING_MAX) list.splice(0, list.length - RING_MAX)
  rings.set(sessionId, list)
}

export function recentActions(sessionId: string, limit = 20): CuaAction[] {
  const list = rings.get(sessionId) ?? []
  return list.slice(Math.max(0, list.length - Math.max(1, limit)))
}

function classifyFrameError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  if (/timeout/i.test(message)) return 'screenshot-timeout'
  if (/permission|denied|screen recording|accessibility/i.test(message)) return 'screen-recording-denied'
  if (/unsupported platform/i.test(message)) return 'unsupported-platform'
  return 'broker-unavailable'
}

export async function captureFrame(
  sessionId: string,
  deps: { call?: BrokerCall; socket?: string | null; now?: () => number; cacheMs?: number } = {},
): Promise<CuaFrame> {
  const now = deps.now ?? (() => Date.now())
  const cacheMs = deps.cacheMs ?? FRAME_CACHE_MS
  const cached = frameCache.get(sessionId)
  if (cached && now() - cached.at < cacheMs) return { ...cached.frame, cached: true }

  const socket = deps.socket === undefined ? null : deps.socket
  if (!socket) return { available: false, reason: 'broker-unavailable' }

  try {
    const call = deps.call ?? await loadBrokerCall()
    const result = await call({ socketPath: socket, method: 'screenshot', params: {}, timeoutMs: 5000 }) as {
      data?: unknown; bytes?: unknown
    }
    if (!result || typeof result.data !== 'string' || !result.data) {
      return { available: false, reason: 'screenshot-failed' }
    }
    const frame: CuaFrame = {
      available: true,
      dataUrl: `data:image/png;base64,${result.data}`,
      bytes: typeof result.bytes === 'number' ? result.bytes : undefined,
      capturedAt: now(),
    }
    frameCache.set(sessionId, { at: frame.capturedAt!, frame })
    return frame
  } catch (e) {
    return { available: false, reason: classifyFrameError(e) }
  }
}

export async function readPermissions(
  sessionId: string,
  deps: { call?: BrokerCall; socket?: string | null } = {},
): Promise<CuaPermissions> {
  const socket = deps.socket === undefined ? null : deps.socket
  if (!socket) return { accessibility: 'unknown', screenRecording: 'unknown' }
  try {
    const call = deps.call ?? await loadBrokerCall()
    const r = await call({ socketPath: socket, method: 'permission_status', timeoutMs: 5000 }) as Record<string, unknown>
    return {
      accessibility: typeof r.accessibility === 'string' ? r.accessibility : 'unknown',
      screenRecording: typeof r.screen_recording === 'string' ? r.screen_recording : 'unknown',
    }
  } catch {
    return { accessibility: 'unknown', screenRecording: 'unknown' }
  }
}

export async function readDisplay(
  sessionId: string,
  deps: { call?: BrokerCall; socket?: string | null } = {},
): Promise<CuaDisplay | null> {
  const socket = deps.socket === undefined ? null : deps.socket
  if (!socket) return null
  try {
    const call = deps.call ?? await loadBrokerCall()
    const r = await call({ socketPath: socket, method: 'list_displays', timeoutMs: 5000 }) as {
      displays?: Array<{ id?: unknown; name?: unknown; resolution?: unknown }>
    }
    const first = r?.displays?.[0]
    if (!first) return null
    return {
      id: typeof first.id === 'number' ? first.id : 1,
      name: typeof first.name === 'string' ? first.name : '',
      resolution: typeof first.resolution === 'string' ? first.resolution : null,
    }
  } catch {
    return null
  }
}
