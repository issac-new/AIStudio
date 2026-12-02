// overlay/custom/client/ide/api/cua.ts
// Cua 会话闸门客户端（/api/ide/cua/*，server 见 custom/server/cua/policy +
// native-routes）。fail-closed 默认；PUT 成功回传服务端生效值（写失败时以 false 为准）。
import { request } from '@/api/client'

export interface CuaStatus {
  ok: boolean
  available: boolean
  seededAt: string | null
  note: string
}

export interface CuaSessionState {
  ok: boolean
  sessionId: string
  enabled: boolean
  /** 本会话 broker 是否就绪；旧全局 broker 不再注入 env，false 时 UI 提示重新开启 */
  brokerReady?: boolean
}

export interface CuaControl {
  owner: 'agent' | 'human'
  since: number
  actor: string
  reason: string
  unreadable?: boolean
}

export interface CuaSceneFrame {
  dataUrl: string
  bytes?: number
  capturedAt?: number
  cached: boolean
}

export interface CuaSceneAction {
  at: number
  method: string
  x: number | null
  y: number | null
  toX?: number | null
  toY?: number | null
  ok: boolean
  reason?: string
}

export interface CuaDisplay {
  id: number
  name: string
  resolution: string | null
}

export interface CuaSceneResponse {
  ok: boolean
  sessionId: string
  available: boolean
  reason?: string
  frame?: CuaSceneFrame
  actions: CuaSceneAction[]
  control: CuaControl
  permissions?: { accessibility: string; screenRecording: string } | null
  display?: CuaDisplay | null
  notes?: string[]
}

export interface CuaControlResponse {
  ok: boolean
  sessionId: string
  control: CuaControl
  already?: boolean
  warnings?: string[]
}

export const ideCuaApi = {
  status(): Promise<CuaStatus> {
    return request<CuaStatus>('/api/ide/cua/status')
  },
  session(sessionId: string): Promise<CuaSessionState> {
    return request<CuaSessionState>(`/api/ide/cua/session/${encodeURIComponent(sessionId)}`)
  },
  setSession(sessionId: string, enabled: boolean): Promise<CuaSessionState> {
    return request<CuaSessionState>(`/api/ide/cua/session/${encodeURIComponent(sessionId)}`, {
      method: 'PUT',
      body: JSON.stringify({ enabled }),
    })
  },
  scene(sessionId: string, opts: { frame?: boolean } = {}): Promise<CuaSceneResponse> {
    const suffix = opts.frame === false ? '?frame=0' : ''
    return request<CuaSceneResponse>(`/api/ide/cua/session/${encodeURIComponent(sessionId)}/scene${suffix}`)
  },
  takeover(sessionId: string, reason?: string): Promise<CuaControlResponse> {
    return request<CuaControlResponse>(`/api/ide/cua/session/${encodeURIComponent(sessionId)}/takeover`, {
      method: 'POST',
      body: JSON.stringify(reason ? { reason } : {}),
    })
  },
  release(sessionId: string, reason?: string): Promise<CuaControlResponse> {
    return request<CuaControlResponse>(`/api/ide/cua/session/${encodeURIComponent(sessionId)}/release`, {
      method: 'POST',
      body: JSON.stringify(reason ? { reason } : {}),
    })
  },
}
