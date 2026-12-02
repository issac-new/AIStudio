// custom/server/harness/fde-maturity-store.ts
// FDE 自评记录在既有 judgments.jsonl 上的追加式适配层（2026-12-02 FDE 批三规格 D5；
// 计划 Task 2）。与六 kind 人署名判断、contribution_review 共存一账，读侧按 kind 判别，
// 不新建物理账本（机制预算不增）。
//
// 纪律：
// - 幂等键 assessmentId：命中即重放，不追加、不覆盖（appendContributionReview 同款）。
// - 只做最低结构防御（assessmentId 非空 / kind 正确 / itemEvidence 是数组）；
//   业务规格校验归 validateAssessmentInput 与端点（Task 3），本层不重复。
// - 坏行由 readJsonl 跳过并计数（不静默吞整个账本）。
import { judgmentFilePath } from '../agentidentity/judgments'
import { appendJsonl, readJsonl } from '../lib/fs-store'
import type { FdeEvidenceAvailability } from './fde-maturity'

export type { FdeEvidenceAvailability } from './fde-maturity'

export interface FdeAssessmentRecord {
  assessmentId: string
  kind: 'fde_self_assessment'
  sourceRevision: string
  itemEvidence: Array<{ itemKey: string; refs: string[]; availability: FdeEvidenceAvailability }>
  claimedLevel: number | null
  rationale: string
  signedBy: string
  signedAt: number
  source: 'human-entry'
}

export interface AppendFdeAssessmentResult {
  ok: boolean
  /** true=assessmentId 命中重放，返回的是既有记录（未追加）。 */
  replayed: boolean
  problems: string[]
}

const FDE_KIND = 'fde_self_assessment'

/** 判别读（fde-maturity 的 kind 判别同口径）：只看 kind，不猜其余字段。 */
const isFdeAssessment = (row: unknown): row is FdeAssessmentRecord =>
  typeof row === 'object' && row !== null && (row as { kind?: unknown }).kind === FDE_KIND

/** 追加自评记录（human-entry 唯一写面由端点保证）；同 assessmentId 重放返回原记录。 */
export function appendFdeAssessment(record: FdeAssessmentRecord): AppendFdeAssessmentResult {
  const problems: string[] = []
  const candidate = (record ?? {}) as Partial<FdeAssessmentRecord>
  if (typeof candidate.assessmentId !== 'string' || !candidate.assessmentId.trim()) {
    problems.push('assessmentId 必填')
  }
  if (candidate.kind !== FDE_KIND) problems.push(`kind 必须是 ${FDE_KIND}`)
  if (!Array.isArray(candidate.itemEvidence)) problems.push('itemEvidence 必须是数组')
  if (problems.length) return { ok: false, replayed: false, problems }

  const existing = readJsonl<FdeAssessmentRecord>(judgmentFilePath()).rows
  if (existing.some((row) => isFdeAssessment(row) && row.assessmentId === candidate.assessmentId)) {
    return { ok: true, replayed: true, problems: [] }
  }
  appendJsonl(judgmentFilePath(), record)
  return { ok: true, replayed: false, problems: [] }
}

/**
 * 读自评记录（文件序=追加序，旧在前）。limit 为有限数时取最新 N 条，
 * 窗口内仍保持文件序；非有限数（缺省/NaN/Infinity）返回全部。
 */
export function listFdeAssessments(limit?: number): FdeAssessmentRecord[] {
  const rows = readJsonl<FdeAssessmentRecord>(judgmentFilePath()).rows.filter(isFdeAssessment)
  if (typeof limit !== 'number' || !Number.isFinite(limit)) return rows
  const n = Math.max(0, Math.floor(limit))
  return n === 0 ? [] : rows.slice(-n)
}
