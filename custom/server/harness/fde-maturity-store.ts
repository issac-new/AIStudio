// custom/server/harness/fde-maturity-store.ts
// FDE 自评记录在既有 judgments.jsonl 上的追加式适配层（2026-12-02 FDE 批三规格 D5；
// 计划 Task 2）。与六 kind 人署名判断、contribution_review 共存一账，读侧按 kind 判别，
// 不新建物理账本（机制预算不增）。
//
// 纪律：
// - 幂等键 assessmentId：命中即重放，不追加、不覆盖（appendContributionReview 同款）。
// - 写前校验与读侧 isFdeAssessment 判别对齐（kind / assessmentId / itemEvidence /
//   claimedLevel / rationale）：否则会落进「写成功但读不出」的半记录。业务规格校验
//   （18 项覆盖、理由字数、等级前置）仍归 validateAssessmentInput 与端点，本层不重复。
// - 坏行由 readJsonl 跳过并计数（不静默吞整个账本）。
import { judgmentFilePath } from '../agentidentity/judgments'
import { appendJsonl, readJsonl } from '../lib/fs-store'
import { normalizeAssessmentId, type FdeEvidenceAvailability } from './fde-maturity'

export type { FdeEvidenceAvailability } from './fde-maturity'

export interface FdeAssessmentRecord {
  assessmentId: string
  kind: 'fde_self_assessment'
  sourceRevision: string
  itemEvidence: Array<{
    itemKey: string
    refs: string[]
    availability: FdeEvidenceAvailability
    /** 不可读原因码（read_failed / unparsable），服务端重算时产出；读判别不强制。 */
    detail?: string
  }>
  claimedLevel: number | null
  rationale: string
  signedBy: string
  signedAt: number
  source: 'human-entry'
}

export interface AppendFdeAssessmentResult {
  ok: boolean
  /** true=assessmentId 命中重放，未追加（返回既有记录）。 */
  replayed: boolean
  problems: string[]
  /** 追加成功返回新记录，重放返回既有记录；半记录被拒时缺席。 */
  record?: FdeAssessmentRecord
}

const FDE_KIND = 'fde_self_assessment'

/** 单项证据判别：顶层数组合法但元素非法（如 [null]）不得进读面——
 *  客户端按 availability 聚合，元素缺字段会直接抛错。 */
const isItemEvidence = (entry: unknown): entry is FdeAssessmentRecord['itemEvidence'][number] => {
  if (typeof entry !== 'object' || entry === null) return false
  const e = entry as Record<string, unknown>
  return (
    typeof e.itemKey === 'string' &&
    e.itemKey.trim().length > 0 &&
    Array.isArray(e.refs) &&
    e.refs.every((ref) => typeof ref === 'string') &&
    (e.availability === 'available' || e.availability === 'missing' || e.availability === 'unavailable') &&
    (e.detail === undefined || typeof e.detail === 'string')
  )
}

/** 判别读：schema 完整才认（kind + 非空 assessmentId + itemEvidence 数组及其元素形状 +
 *  字段类型）。只看 kind 会把 {"kind":"fde_self_assessment"} 当合法记录返回，并让仅有
 *  id 的半行阻断后续完整记录（判重放），故重放扫描与 list 共用本判别。 */
const isFdeAssessment = (row: unknown): row is FdeAssessmentRecord => {
  if (typeof row !== 'object' || row === null) return false
  const r = row as Record<string, unknown>
  if (r.kind !== FDE_KIND) return false
  if (typeof r.assessmentId !== 'string' || !r.assessmentId.trim()) return false
  if (!Array.isArray(r.itemEvidence) || !r.itemEvidence.every(isItemEvidence)) return false
  if (r.claimedLevel !== null && typeof r.claimedLevel !== 'number') return false
  return typeof r.rationale === 'string'
}

/** 读账并告警坏行（固定文案，不带路径——账本目录可能含服务器路径）。 */
function readAssessmentLedger(): { rows: FdeAssessmentRecord[]; skipped: number } {
  const result = readJsonl<FdeAssessmentRecord>(judgmentFilePath())
  if (result.skipped > 0) {
    console.warn('[fde-maturity-store] 自评账存在无法解析的行，已跳过')
  }
  return result
}

/** 追加自评记录（human-entry 唯一写面由端点保证）；同 assessmentId 重放不追加。
 *  写前校验与 isFdeAssessment 对齐：kind / 非空 assessmentId / itemEvidence 数组 /
 *  claimedLevel 为 number|null / rationale 为 string——五项任一不符即拒绝，避免
 *  「写成功但读不出」且半行长期占住幂等键。 */
export function appendFdeAssessment(record: FdeAssessmentRecord): AppendFdeAssessmentResult {
  const problems: string[] = []
  const candidate = (record ?? {}) as Partial<FdeAssessmentRecord>
  // 幂等键语法与端点共用 normalizeAssessmentId（单一事实源）：直接调用本层也不能
  // 写入路由永远重放不到的 id。
  const idCheck = normalizeAssessmentId(candidate.assessmentId)
  if (!idCheck.ok) problems.push(idCheck.problem)
  else if (idCheck.id === null) problems.push('assessmentId 必填')
  const assessmentId = idCheck.ok && idCheck.id ? idCheck.id : ''
  if (candidate.kind !== FDE_KIND) problems.push(`kind 必须是 ${FDE_KIND}`)
  if (!Array.isArray(candidate.itemEvidence)) problems.push('itemEvidence 必须是数组')
  else if (!candidate.itemEvidence.every(isItemEvidence)) problems.push('itemEvidence 元素结构不合法')
  if (candidate.claimedLevel !== null && typeof candidate.claimedLevel !== 'number') {
    problems.push('claimedLevel 必须是数字或 null')
  }
  if (typeof candidate.rationale !== 'string') problems.push('rationale 必须是字符串')
  if (problems.length) return { ok: false, replayed: false, problems }

  const existing = readAssessmentLedger().rows
  const replay = existing.find(
    (row) => isFdeAssessment(row) && row.assessmentId.trim() === assessmentId,
  )
  if (replay) return { ok: true, replayed: true, problems: [], record: replay }
  // 幂等键统一 trim 后落盘：" id " 与 "id" 是同一键。
  const stored: FdeAssessmentRecord = { ...record, assessmentId }
  appendJsonl(judgmentFilePath(), stored)
  return { ok: true, replayed: false, problems: [], record: stored }
}

/**
 * 按幂等键读单条自评（trim 后精确匹配；schema 判别与 list 共用）。
 * 未知 id、空白 id、畸形半行一律 null；供端点把重放判定前移到结构校验之前。
 */
export function getFdeAssessment(assessmentId: string): FdeAssessmentRecord | null {
  const idCheck = normalizeAssessmentId(assessmentId)
  if (!idCheck.ok || idCheck.id === null) return null
  const id = idCheck.id
  const match = readAssessmentLedger().rows.find(
    (row) => isFdeAssessment(row) && row.assessmentId.trim() === id,
  )
  return match ?? null
}

/**
 * 读自评记录（文件序=追加序，旧在前）。limit 为有限数时取最新 N 条，
 * 窗口内仍保持文件序；非有限数（缺省/NaN/Infinity）返回全部。
 */
export function listFdeAssessments(limit?: number): FdeAssessmentRecord[] {
  const rows = readAssessmentLedger().rows.filter(isFdeAssessment)
  if (typeof limit !== 'number' || !Number.isFinite(limit)) return rows
  const n = Math.max(0, Math.floor(limit))
  return n === 0 ? [] : rows.slice(-n)
}
