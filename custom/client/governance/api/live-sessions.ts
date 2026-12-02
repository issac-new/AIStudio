// custom/client/governance/api/live-sessions.ts
// 实时会话台账客户端（GET /api/harness/live-sessions；只读）。
import { request } from '@/api/client'

export type LiveState = 'working' | 'waiting' | 'needs-attention' | 'idle' | 'unknown'

export interface LiveSessionRow {
  id: string
  engine: 'hermes' | 'zcode'
  title: string
  agent: string | null
  model: string | null
  state: LiveState
  lastActiveAt: number | null
  messageCount: number | null
  toolCalls: number | null
  tokens: number | null
  costUsd: number | null
  cpuPct: number | null
  memPct: number | null
  resourceScope: 'profile' | null
  parentSessionId: string | null
  isSubagent: boolean
  blockedCards: number | null
  turnErrors: number
}

export interface LiveSourceStatus {
  id: string
  available: boolean
  note?: string
}

export interface LiveSessionsReport {
  ok: boolean
  available: boolean
  generatedAt: number
  sources: LiveSourceStatus[]
  totals: {
    sessions: number
    working: number
    waiting: number
    needsAttention: number
    tokens: number | null
    costUsd: number | null
    blockedCards: number | null
  }
  rows: LiveSessionRow[]
  notes: string[]
}

export async function fetchLiveSessions(
  opts: { limit?: number; includeArchived?: boolean; days?: number } = {},
): Promise<LiveSessionsReport> {
  const qs = new URLSearchParams()
  if (opts.limit) qs.set('limit', String(opts.limit))
  if (opts.includeArchived) qs.set('includeArchived', '1')
  if (opts.days) qs.set('days', String(opts.days))
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return request<LiveSessionsReport>(`/api/harness/live-sessions${suffix}`)
}
