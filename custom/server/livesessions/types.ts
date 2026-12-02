// custom/server/livesessions/types.ts
// 实时会话台账的响应形状（规格 2026-12-02-live-sessions-ledger 三节）。
export type LiveEngine = 'hermes' | 'zcode'
export type LiveState = 'working' | 'waiting' | 'needs-attention' | 'idle' | 'unknown'

export interface LiveSessionRow {
  id: string
  engine: LiveEngine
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
  /** 看板源不可用时为 null（读不到≠0） */
  blockedCards: number | null
  turnErrors: number
}

export interface LiveSourceStatus {
  id: string
  available: boolean
  note?: string
}

export interface LiveSessionsTotals {
  sessions: number
  working: number
  waiting: number
  needsAttention: number
  tokens: number | null
  costUsd: number | null
  blockedCards: number | null
}

export interface LiveSessionsReport {
  ok: true
  available: boolean
  generatedAt: number
  sources: LiveSourceStatus[]
  totals: LiveSessionsTotals
  rows: LiveSessionRow[]
  notes: string[]
}
