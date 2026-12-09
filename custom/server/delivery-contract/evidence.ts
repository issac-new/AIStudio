// overlay/delivery-contract · 运行证据目录核验（2026-12-02 运行证据闭环批）。
//
// 语义：交付契约说「哪种形态要哪种运行证据」，本模块回答「证据目录里到底有没有、
// 新不新鲜、是不是真的跑过」。只读、纯判定；生产者在 runtime-verify，核验点在
// loop verifier 的 runtimeEvidenceGate 与 REST evidence-check。
//
// 纪律：
//   - 只认 kind 在 DELIVERY_EVIDENCE_KINDS 词表内、launchOk === true、checkedAt 可解析
//     且未过期的记录；坏 JSON、未知 kind、过期记录都进 problems，不静默跳过。
//   - 同一 kind 多条记录先取最新一条，再只对它判成败与新鲜度；旧记录不参与也不报问题。
//     （此前判定在取最新之前：失败或缺时间的记录直接进 problems 后被丢弃，更早的成功
//     成了「最新」，旧成功＋新失败判 ok:true——2026-12-09 批一变更 7。）
//   - 目录缺席如实报问题；没有任何交付形态命中时不要求证据（ok:true）。
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import {
  DELIVERY_EVIDENCE_KINDS,
  detectDeliveryTypes,
  requiredRuntimeEvidence,
  type DeliveryType,
  type RequiredEvidenceKind,
} from './delivery-contract'

/** 证据记录的最大读取体积：证据是凭证不是数据仓，超过 1MB 视为异常。 */
const MAX_RECORD_BYTES = 1024 * 1024
const DEFAULT_MAX_AGE_HOURS = 168

export interface EvidenceRecord {
  /** 记录文件绝对路径。 */
  file: string
  kind: RequiredEvidenceKind
  launchOk: boolean
  /** checkedAt 解析后的毫秒时间戳；缺失时为 null（缺失本身进 problems）。 */
  checkedAt: number | null
}

export interface CollectEvidenceResult {
  records: EvidenceRecord[]
  problems: string[]
}

export interface DeliveryEvidenceVerdict {
  types: DeliveryType[]
  requiredKinds: RequiredEvidenceKind[]
  presentKinds: RequiredEvidenceKind[]
  missingKinds: RequiredEvidenceKind[]
  ok: boolean
  problems: string[]
}

function parseCheckedAt(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim()) {
    const ms = Date.parse(value)
    return Number.isNaN(ms) ? null : ms
  }
  return null
}

function isRequiredKind(value: unknown): value is RequiredEvidenceKind {
  return typeof value === 'string' && (DELIVERY_EVIDENCE_KINDS as readonly string[]).includes(value)
}

/**
 * 读取证据目录下的 JSON 记录。只扫一层（docs/evidence/*.json），不递归。
 * maxAgeHours 省略时用 168h；now 供测试注入。
 */
export function collectEvidenceRecords(
  dir: string,
  opts: { maxAgeHours?: number; now?: number } = {},
): CollectEvidenceResult {
  const problems: string[] = []
  const maxAgeHours = opts.maxAgeHours ?? DEFAULT_MAX_AGE_HOURS
  const now = opts.now ?? Date.now()
  const cutoff = now - maxAgeHours * 3600_000

  if (!existsSync(dir)) {
    return { records: [], problems: [`证据目录不存在：${dir}`] }
  }

  let entries: string[] = []
  try {
    entries = readdirSync(dir).filter((name) => name.endsWith('.json')).sort()
  } catch (e) {
    return { records: [], problems: [`证据目录不可读：${dir}（${e instanceof Error ? e.message : String(e)}）`] }
  }

  // 每 kind 的最新候选：成败与时间先原样保留，取到最新之后再判。
  interface Candidate { file: string; kind: RequiredEvidenceKind; launchOk: boolean; checkedAt: number | null; orderKey: number }
  const latestByKind = new Map<RequiredEvidenceKind, Candidate>()
  for (const name of entries) {
    const file = join(dir, name)
    try {
      const stat = statSync(file)
      if (!stat.isFile()) continue
      if (stat.size > MAX_RECORD_BYTES) {
        problems.push(`证据记录过大，未读取：${file}`)
        continue
      }
      const raw = JSON.parse(readFileSync(file, 'utf-8')) as unknown
      if (!raw || typeof raw !== 'object') {
        problems.push(`证据记录非对象：${file}`)
        continue
      }
      const record = raw as Record<string, unknown>
      if (!isRequiredKind(record.kind)) {
        problems.push(`证据记录 kind 不在词表内：${file}（${String(record.kind ?? '缺失')}）`)
        continue
      }
      const checkedAt = parseCheckedAt(record.checkedAt)
      // 缺可解析时间的记录按文件修改时间参与排序：新写入的坏记录不能被旧成功盖住。
      const orderKey = checkedAt ?? stat.mtimeMs
      const current = latestByKind.get(record.kind)
      // 同刻并列取文件名靠后的（entries 已排序）：写入更晚的同名序记录为准。
      if (!current || current.orderKey <= orderKey) {
        latestByKind.set(record.kind, { file, kind: record.kind, launchOk: record.launchOk === true, checkedAt, orderKey })
      }
    } catch (e) {
      problems.push(`证据记录不可解析：${file}（${e instanceof Error ? e.message : String(e)}）`)
    }
  }

  const records: EvidenceRecord[] = []
  for (const latest of latestByKind.values()) {
    if (!latest.launchOk) {
      problems.push(`证据记录未通过（launchOk !== true，同 kind 最新记录）：${latest.file}`)
      continue
    }
    if (latest.checkedAt === null) {
      problems.push(`证据记录缺可解析的 checkedAt：${latest.file}`)
      continue
    }
    if (latest.checkedAt < cutoff) {
      problems.push(`证据记录已过期（>${maxAgeHours}h）：${latest.file}`)
      continue
    }
    records.push({ file: latest.file, kind: latest.kind, launchOk: true, checkedAt: latest.checkedAt })
  }

  return {
    records: records.sort((a, b) => a.kind.localeCompare(b.kind)),
    problems,
  }
}

/**
 * 交付形态 × 在档证据核验。changedFiles 由调用方给（git diff 或任务声明）。
 * 没有交付形态命中时不要求证据；命中则要求每型的 runtimeEvidence.kind 都在档。
 */
export function evaluateDeliveryEvidence(input: {
  changedFiles: string[]
  evidenceDir: string
  maxAgeHours?: number
  now?: number
}): DeliveryEvidenceVerdict {
  const types = detectDeliveryTypes(input.changedFiles)
  const requiredKinds = [
    ...new Set(
      types
        .map((type) => requiredRuntimeEvidence(type).kind)
        .filter((kind): kind is RequiredEvidenceKind => kind !== 'none-required'),
    ),
  ].sort()

  const collected = collectEvidenceRecords(input.evidenceDir, {
    maxAgeHours: input.maxAgeHours,
    now: input.now,
  })
  const presentKinds = collected.records.map((record) => record.kind)
  const missingKinds = requiredKinds.filter((kind) => !presentKinds.includes(kind))

  return {
    types,
    requiredKinds,
    presentKinds,
    missingKinds,
    ok: missingKinds.length === 0,
    problems: collected.problems,
  }
}
