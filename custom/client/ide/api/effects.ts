// custom/client/ide/api/effects.ts
// 会话效果摘要客户端（GET /api/ide/session/:id/effects；只读）。
import { request } from '@/api/client'

export type EffectClueKind = 'outside-write' | 'sudo' | 'sensitive-path' | 'network-child'

export interface EffectClue {
  kind: EffectClueKind
  severity: 'high' | 'medium'
  summary: string
  evidence: string
}

export interface SessionEffectsReport {
  ok: boolean
  available: boolean
  sessionId: string
  workspace: string | null
  generatedAt: number
  sources: Array<{ id: 'git' | 'process' | 'network' | 'files'; available: boolean; note?: string }>
  git: {
    available: boolean
    branch: string | null
    changes: Array<{ status: string; path: string }>
    diffStat: string | null
  }
  processes: Array<{ pid: number; ppid: number; cpuPct: number; memPct: number; command: string }>
  endpoints: Array<{ pid: number; proto: string; local: string; remote: string; state: string }>
  openFiles: Array<{ pid: number; path: string; mode: string }>
  clues: EffectClue[]
  notes: string[]
}

export async function fetchSessionEffects(
  sessionId: string,
  opts: { workspace: string; profile?: string },
): Promise<SessionEffectsReport> {
  const qs = new URLSearchParams()
  if (opts.workspace) qs.set('workspace', opts.workspace)
  if (opts.profile) qs.set('profile', opts.profile)
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return request<SessionEffectsReport>(`/api/ide/session/${encodeURIComponent(sessionId)}/effects${suffix}`)
}
