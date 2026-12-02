// custom/server/friction/analysis-store.ts
// Task 7：分析存档与租约（<HERMES_WEB_UI_HOME>/friction/<analysisId>.json）。
// 纪律（task-7 简报 + 规格 §5）：
//   - analysisId 按 {tenantId,source,profile,sessions,generator,reviewer} sha256 截 24 位——
//     tenantId 必参与（变异探针锚点：删掉后跨租户隔离测试必须 FAIL）；
//   - 存档原子写 0600 + fsync（台账级持久化，atomicWriteJson 单点）；
//   - 存档只装数量统计与 outputs 结构化条目，任何字段不得携带用户正文/模型原始响应；
//   - 租约 120000ms：租约内第二个同键 runAnalysis 409 analysis_in_progress，过期可覆盖重跑。
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { atomicWriteJson } from '../lib/fs-store'
import { identityOf } from './config'
import type { FrictionActor } from './source'
import type { AnalysisRecord, FrictionConfig, SessionSource } from './types'

/** 租约时长（ms）；task-7 简报锁定 120000，不提供配置覆盖。 */
export const ANALYSIS_LEASE_MS = 120_000

export interface AnalysisKeyInput {
  actor: FrictionActor
  source: SessionSource
  profile: string | null
  sessions: Array<{ sessionId: string; revision?: number }>
  config: FrictionConfig
}

// 简报代码逐字：sha256 of {tenantId:actor.id, source, profile, sessions:[[id,revision]…] sorted,
// generator, reviewer} 截 24 位。sessions 排序让输入顺序不影响键；tenantId 保证跨租户不同键。
// generator 经 identityOf 只取 {baseUrl, model}：密钥（config.generator.apiKey）不参与键——
// 换钥不得孤儿化在途存档，且密钥不进哈希输入面。
export function analysisKey(input: AnalysisKeyInput): string {
  return createHash('sha256').update(JSON.stringify({
    tenantId: input.actor.id,
    source: input.source,
    profile: input.profile,
    sessions: input.sessions.map(s => [s.sessionId, s.revision]).sort(),
    generator: identityOf(input.config.generator),
    reviewer: input.config.reviewer,
  })).digest('hex').slice(0, 24)
}

// analysisId 只可能是 24 位小写十六进制（sha256 截断）；任何其他形态直接判缺失，
// 杜绝 ':id' 拼路径时的注入面。
function isAnalysisId(analysisId: string): boolean {
  return /^[0-9a-f]{24}$/.test(analysisId)
}

function recordFile(storeRoot: string, analysisId: string): string {
  return join(storeRoot, `${analysisId}.json`)
}

function leaseFile(storeRoot: string, analysisId: string): string {
  return join(storeRoot, `${analysisId}.lease.json`)
}

/** 保存存档（覆盖式）：原子写 0600 + fsync。running/completed/review_rejected/failed 同一通道。 */
export function saveAnalysis(storeRoot: string, record: AnalysisRecord): void {
  atomicWriteJson(recordFile(storeRoot, record.analysisId), record, { mode: 0o600, fsync: true })
}

/** 读存档；缺失/analysisId 形态非法/坏 JSON 一律 null（fail-soft 不猜）。 */
export function getAnalysisRecord(storeRoot: string, analysisId: string): AnalysisRecord | null {
  if (!isAnalysisId(analysisId)) return null
  const file = recordFile(storeRoot, analysisId)
  if (!existsSync(file)) return null
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as AnalysisRecord
    return parsed && typeof parsed === 'object' && parsed.analysisId === analysisId ? parsed : null
  } catch {
    return null
  }
}

/** 列出存档（坏档跳过并计数，不抛）；按 createdAt 降序。 */
export function listAnalyses(storeRoot: string): { records: AnalysisRecord[]; skipped: number } {
  if (!existsSync(storeRoot)) return { records: [], skipped: 0 }
  const records: AnalysisRecord[] = []
  let skipped = 0
  for (const name of readdirSync(storeRoot)) {
    if (!name.endsWith('.json') || name.endsWith('.lease.json')) continue
    const analysisId = name.slice(0, -'.json'.length)
    const record = getAnalysisRecord(storeRoot, analysisId)
    if (record) records.push(record)
    else skipped += 1
  }
  records.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
  return { records, skipped }
}

export interface LeaseAcquireResult {
  ok: boolean
  /** ok=false 时给出在租租约的到期时刻（ms） */
  expiresAt?: number
}

/** 取租约：在租（expiresAt > nowMs）返回 ok:false；无租约或已过期则原子覆盖新租约。 */
export function acquireLease(storeRoot: string, analysisId: string, nowMs: number): LeaseAcquireResult {
  if (!isAnalysisId(analysisId)) return { ok: false }
  const file = leaseFile(storeRoot, analysisId)
  if (existsSync(file)) {
    try {
      const existing = JSON.parse(readFileSync(file, 'utf8')) as { expiresAt?: number }
      if (typeof existing?.expiresAt === 'number' && existing.expiresAt > nowMs) {
        return { ok: false, expiresAt: existing.expiresAt }
      }
    } catch { /* 坏租约档视为无租约，覆盖 */ }
  }
  atomicWriteJson(file, { analysisId, acquiredAt: nowMs, expiresAt: nowMs + ANALYSIS_LEASE_MS }, { mode: 0o600, fsync: true })
  return { ok: true, expiresAt: nowMs + ANALYSIS_LEASE_MS }
}

/** 释放租约（删除租约档）；文件缺失不报错。 */
export function releaseLease(storeRoot: string, analysisId: string): void {
  if (!isAnalysisId(analysisId)) return
  try { rmSync(leaseFile(storeRoot, analysisId), { force: true }) } catch { /* 已消失 */ }
}

/** 存档文件权限断言辅助（测试守门用；生产不消费）。 */
export function analysisFileMode(storeRoot: string, analysisId: string): number | null {
  if (!isAnalysisId(analysisId)) return null
  const file = recordFile(storeRoot, analysisId)
  if (!existsSync(file)) return null
  return statSync(file).mode & 0o777
}
