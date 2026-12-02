// Outcome 合同对 BPA 场景准入的只读投影（2026-12-02 FDE 批一，spec
// 2026-12-02-fde-ai-native-organization-design.md §2.1）。
// projectOutcomeAdmission 是纯函数：不读盘、不取时钟、不抛异常；无 processRef 返回 null。
// collectOutcomeAdmission 是本模块唯一 IO 入口：读取架构、准入账与在岗名单后交给纯投影。
// 纪律：任一源读取失败如实降为 available=false，不把异常改写成空数组后继续报可用。
import { readArchitectureDetail } from '../bpa/bpa-store'
import type { ArchitectureRead } from '../bpa/bpa-store'
import { latestAdmissionFrom, readAdmissionStore } from '../bpa/bpa-admission-store'
import type { AdmissionStoreRead, BpaAdmissionRecord } from '../bpa/bpa-admission-store'
import { deriveAdmissionSignatureState } from '../bpa/bpa-admission-status'
import type { AdmissionSignatureState } from '../bpa/bpa-admission-status'
import { assessAdmission } from '../bpa/bpa-admission'
import type { AdmissionAssessment } from '../bpa/bpa-admission'
import { listPeople } from '../agentidentity/people'
import type { OutcomeContract } from './types'

export interface OutcomeAdmissionView {
  available: boolean
  nodeId: string
  current: AdmissionAssessment | null
  latestSignature: BpaAdmissionRecord | null
  signatureState: AdmissionSignatureState
  problems: string[]
}

export interface OutcomeAdmissionSources {
  architecture: ArchitectureRead
  admissions: AdmissionStoreRead
  activePeople: Array<{ id: string; name: string }> | null
}

/** 节点版本只在正数时参与判定；缺失或 0 交给判定函数按「无版本」处理（不猜）。 */
function usableNodeUpdatedAt(node: { updatedAt?: number } | null): number | null {
  return typeof node?.updatedAt === 'number' && node.updatedAt > 0 ? node.updatedAt : null
}

/** 纯投影：临时关联 BPA 节点、当前准入评估与最新签署，不在合同里保存副本。 */
export function projectOutcomeAdmission(
  contract: OutcomeContract,
  sources: OutcomeAdmissionSources,
): OutcomeAdmissionView | null {
  const ref = contract.processRef
  if (!ref) return null
  const problems: string[] = []
  const node = sources.architecture.available
    ? sources.architecture.architecture.nodes.find((n) => n.id === ref.processId) ?? null
    : null
  if (!sources.architecture.available) problems.push(sources.architecture.problem)
  else if (!node) problems.push(`BPA 节点 ${ref.processId} 不存在`)
  if (!sources.admissions.available) problems.push(sources.admissions.problem)
  if (sources.activePeople === null) problems.push('在岗自然人名单不可读')
  // 当前评估只在节点存在且名单可读时给结论；名单读不到不是「全清」。
  const current = node && sources.activePeople !== null
    ? assessAdmission(node, { activePeople: sources.activePeople })
    : null
  const latestSignature = sources.admissions.available
    ? latestAdmissionFrom(sources.admissions, ref.processId)
    : null
  const sourcesAvailable = Boolean(node) && sources.admissions.available && sources.activePeople !== null
  return {
    available: sourcesAvailable,
    nodeId: ref.processId,
    current,
    latestSignature,
    signatureState: deriveAdmissionSignatureState({
      current,
      latest: latestSignature,
      nodeUpdatedAt: usableNodeUpdatedAt(node),
      contractDefinitionVersion: ref.definitionVersion,
      sourcesAvailable,
    }),
    problems,
  }
}

/** 唯一 IO 入口：无 processRef 直接 null，不触盘。 */
export function collectOutcomeAdmission(contract: OutcomeContract): OutcomeAdmissionView | null {
  if (!contract.processRef) return null
  let activePeople: Array<{ id: string; name: string }> | null = null
  try {
    activePeople = listPeople().filter((p) => p.active).map((p) => ({ id: p.id, name: p.name }))
  } catch {
    activePeople = null
  }
  return projectOutcomeAdmission(contract, {
    architecture: readArchitectureDetail(),
    admissions: readAdmissionStore(),
    activePeople,
  })
}
