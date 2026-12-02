// overlay/custom/client/governance/api/capability-pool.ts
// 能力池地基（批二点五）数据面：/api/harness/capabilitypool/* + /api/metricpolicy/capability。
// DTO 与服务端 capabilitypool/types.ts、metricpolicy/types.ts 逐字段对齐；请求走 @/api/client。
import { request } from '@/api/client'
import type { DerivedReadingDto } from './org-governance'

export interface CapabilitySourceAvailabilityDto {
  available: boolean
  note?: string
}

export interface CapabilityGapRowDto {
  tag: string
  demand: number
  supplyUnits: number
  supplyAgents: number
  supplySkills: number
  gap: number
  distinctBoards: number
  supplyLeadTimeMedianMs: number | null
  lastUsedAt: number | null
  sources: Record<string, CapabilitySourceAvailabilityDto>
  evidenceRefs: string[]
}

export interface CapabilityTagIssueDto {
  tag: string
  reason: 'empty' | 'illegal' | 'duplicate'
}

export interface CapabilitySupplyReportDto {
  generatedAt: number
  /** 需求侧口径：skills-fallback=任务 skills 过渡口径（Task 8 落地后切 declared） */
  demandSource: 'declared' | 'skills-fallback'
  rows: CapabilityGapRowDto[]
  tagIssues: CapabilityTagIssueDto[]
  sources: Record<string, CapabilitySourceAvailabilityDto>
  unknowns: string[]
}

export function fetchCapabilitySupplyDemand(): Promise<{ ok: boolean; report: CapabilitySupplyReportDto }> {
  return request<{ ok: boolean; report: CapabilitySupplyReportDto }>('/api/harness/capabilitypool/supply-demand')
}

export function fetchCapabilityMetrics(): Promise<{ ok: boolean; readings: DerivedReadingDto[] }> {
  return request<{ ok: boolean; readings: DerivedReadingDto[] }>('/api/metricpolicy/capability')
}

export interface CapabilityReadinessCandidateDto {
  agentId: string
  tags: string[]
  reliability: number | null
  load: number
  evidenceRefs: string[]
}

export interface CapabilityReadinessDto {
  decision: 'pass' | 'warn' | 'block' | 'unknown'
  reasons: string[]
  candidates: CapabilityReadinessCandidateDto[]
  evidenceRefs: string[]
}

/** 派单前能力候选/准入（只读建议，不自动改派）。 */
export function fetchCapabilityCandidates(
  tags: string[],
  assignee?: string | null,
): Promise<{ ok: boolean; readiness: CapabilityReadinessDto }> {
  const params = new URLSearchParams({ tags: tags.join(',') })
  if (assignee?.trim()) params.set('assignee', assignee.trim())
  return request<{ ok: boolean; readiness: CapabilityReadinessDto }>(
    `/api/harness/capabilitypool/candidates?${params.toString()}`,
  )
}

/** 与服务端 capabilitypool/asset-reuse.ts 的 AssetReuseEvidence 逐字段对齐。 */
export interface AssetReuseEvidenceDto {
  assetKind: 'experience' | 'component'
  assetId: string
  eligible: boolean
  recallCount: number | null
  adoptionCount: number | null
  effect: 'improved' | 'degraded' | 'neutral' | 'unknown'
  evidenceRefs: string[]
  gap: string | null
}

export interface AssetReuseReportDto {
  generatedAt: string
  rows: AssetReuseEvidenceDto[]
  sources: Record<'experience' | 'components' | 'effects' | 'adoptions', CapabilitySourceAvailabilityDto>
}

/** 资产召回/采用/效果证据（只读投影，四源各自降级）。 */
export function fetchAssetReuseEvidence(): Promise<{ ok: boolean; report: AssetReuseReportDto }> {
  return request<{ ok: boolean; report: AssetReuseReportDto }>('/api/harness/capabilitypool/asset-reuse')
}
