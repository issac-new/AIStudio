// 场景准入结论账本（B2，2026-11-28）：追加式、原子写、不覆盖历史。
// 只存人签署的结论（pilot=可进入试点 / deferred=暂缓）；「需补条件」由缺口推导
// （bpa-admission.assessAdmission），不落账不签署（spec D8）。签署人取服务端登录身份，
// 由控制器写入；本模块不读登录态。
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { homedir } from 'node:os'
import { atomicWriteJson } from '../lib/fs-store'
import { underWebUi } from '../lib/paths'
import type { AdmissionRuleResult } from './bpa-admission'
import type { ReadinessAssessment } from './bpa-readiness'
import type { BpaNode } from './bpa-types'

export type AdmissionConclusion = 'pilot' | 'deferred'

export interface BpaAdmissionRecord {
  recordId: string
  nodeId: string
  nodeName: string
  conclusion: AdmissionConclusion
  /** 签署理由（必填：结论是对外承诺，一句话理由不足以复核——结算 rationale 同款下限另在控制器） */
  reason: string
  /** 签署时四条规则的三态快照（结论对着当时的事实，事后规则变了不改写历史） */
  rulesSnapshot: AdmissionRuleResult[]
  /** 签署时的待补清单（pilot 时应为空数组） */
  pendingItems: string[]
  /** 服务端登录身份（请求体同名字段不采纳） */
  signedBy: string
  signedAt: number
  /** 签署绑定的节点 updatedAt；存量记录无此字段、不回填（2026-12-02 FDE 批一） */
  nodeUpdatedAt?: number
  /** 签署时的就绪问卷快照（2026-12-08 批一；存量记录无此字段、不回填） */
  readinessSnapshot?: ReadinessAssessment
  /** 签署时并排核对的现状/目标流程摘要（2026-12-08 批一；存量记录无此字段、不回填） */
  asIs?: string
  toBe?: string
}

export function admissionStoreFile(): string {
  return process.env.BPA_ADMISSION_STORE?.trim()
    ? resolve(process.env.BPA_ADMISSION_STORE.replace(/^~/, homedir()))
    : join(underWebUi('overlay'), 'bpa-admission.json')
}

interface StoreShape { records: BpaAdmissionRecord[] }

/** 稳定问题码：响应会出站到 metadata 读面，不得携带解析原文（原文可能引用文件片段）。 */
const ADMISSION_PARSE_PROBLEM = '准入签署账解析失败（内容不是合法 JSON 或缺少 records 数组）'

/** 带可用性的读：缺文件是合法空账；解析或读取失败不是空账（2026-12-02 FDE 批一，裁定不回退吞异常）。 */
export type AdmissionStoreRead =
  | { available: true; records: BpaAdmissionRecord[] }
  | { available: false; problem: string }

export function readAdmissionStore(): AdmissionStoreRead {
  const file = admissionStoreFile()
  if (!existsSync(file)) return { available: true, records: [] }
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as Partial<StoreShape>
    if (!Array.isArray(raw.records)) {
      // 形状失败同样只给稳定问题码：原因留在服务端日志
      console.warn('[bpa-admission-store] 准入签署账读取失败：缺少 records 数组')
      return { available: false, problem: ADMISSION_PARSE_PROBLEM }
    }
    return { available: true, records: raw.records.filter((r) => r && typeof r.recordId === 'string') }
  } catch (e) {
    // 解析错误可能引用文件片段（如签署理由），原文只进服务端日志，不进响应
    console.warn('[bpa-admission-store] 准入签署账读取失败：', e instanceof Error ? e.message : String(e))
    return { available: false, problem: ADMISSION_PARSE_PROBLEM }
  }
}

/** 某节点最新签署（signedAt 最大）；账不可读时没有「最新」，返回 null 由调用方标 unknown。 */
export function latestAdmissionFrom(read: AdmissionStoreRead, nodeId: string): BpaAdmissionRecord | null {
  if (!read.available) return null
  return read.records.filter((r) => r.nodeId === nodeId)
    .sort((a, b) => a.signedAt - b.signedAt).at(-1) ?? null
}

/** 追加一条签署结论（追加式：同节点重复签署产生新记录，不覆盖）。
 *  账不可读时拒绝写入——否则「空账 + 新记录」会覆盖坏档，把读失败伪装成从未签署。 */
export function appendAdmissionRecord(
  input: Omit<BpaAdmissionRecord, 'recordId' | 'signedAt'> & { signedAt?: number },
): BpaAdmissionRecord {
  const read = readAdmissionStore()
  if (!read.available) throw new Error('无法读取准入账，拒绝追加覆盖')
  const record: BpaAdmissionRecord = {
    ...input,
    recordId: `adm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    signedAt: input.signedAt ?? Date.now(),
  }
  atomicWriteJson(admissionStoreFile(), { records: [...read.records, record] })
  return record
}

/** 节点名快照用（签署时记下当时的节点名，节点后来改名历史仍可读）。 */
export function nodeNameOf(node: Pick<BpaNode, 'name'>): string {
  return node.name
}
