// custom/server/sessioneffects/types.ts
// 效果摘要响应形状（规格 2026-12-02-session-effects-ledger 三节）。
export type EffectsSourceId = 'git' | 'process' | 'network' | 'files'

export interface EffectsSourceStatus {
  id: EffectsSourceId
  available: boolean
  note?: string
}

export interface GitChange { status: string; path: string }
export interface ProcessRow { pid: number; ppid: number; cpuPct: number; memPct: number; command: string }
export interface EndpointRow { pid: number; proto: string; local: string; remote: string; state: string }
export interface OpenFileRow { pid: number; path: string; mode: string }

export type EffectClueKind = 'outside-write' | 'sudo' | 'sensitive-path' | 'network-child'

export interface EffectClue {
  kind: EffectClueKind
  severity: 'high' | 'medium'
  summary: string
  evidence: string
}

export interface SessionEffectsReport {
  ok: true
  available: boolean
  sessionId: string
  workspace: string | null
  generatedAt: number
  sources: EffectsSourceStatus[]
  git: {
    available: boolean
    branch: string | null
    changes: GitChange[]
    diffStat: string | null
  }
  processes: ProcessRow[]
  endpoints: EndpointRow[]
  openFiles: OpenFileRow[]
  clues: EffectClue[]
  notes: string[]
}
