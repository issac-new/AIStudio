// 场景准入签署状态的唯一判定函数（2026-12-02 FDE 批一）：
// BPA 准入读取路由与 Outcome 合同投影共用，避免两处各自解释「签署是否仍有效」。
// 次序固定（spec 2.1）：缺源/缺节点版本 → unknown；未签署 → missing；暂缓 → deferred；
// 存量签署缺版本 → unknown；版本或规则不匹配 → stale；全部满足 → valid。
import type { AdmissionAssessment } from './bpa-admission'
import type { BpaAdmissionRecord } from './bpa-admission-store'

export type AdmissionSignatureState = 'valid' | 'missing' | 'deferred' | 'stale' | 'unknown'

export function deriveAdmissionSignatureState(input: {
  current: AdmissionAssessment | null
  latest: BpaAdmissionRecord | null
  /** 当前节点 updatedAt；缺失或非正数由调用方传 null（不得用 0 当有效版本） */
  nodeUpdatedAt: number | null
  /** 合同 processRef.definitionVersion；未携带时不参与判定 */
  contractDefinitionVersion?: string
  sourcesAvailable: boolean
}): AdmissionSignatureState {
  if (!input.sourcesAvailable || !input.current || input.nodeUpdatedAt === null) return 'unknown'
  if (!input.latest) return 'missing'
  if (input.latest.conclusion === 'deferred') return 'deferred'
  // 结论只认 pilot：账本可被手改/损坏，第三种取值不得因版本匹配落到 valid（spec §2.1）
  if ((input.latest.conclusion as string) !== 'pilot') return 'unknown'
  if (typeof input.latest.nodeUpdatedAt !== 'number') return 'unknown'
  if (input.latest.nodeUpdatedAt !== input.nodeUpdatedAt) return 'stale'
  if (input.contractDefinitionVersion !== undefined
    && input.contractDefinitionVersion !== String(input.nodeUpdatedAt)) return 'stale'
  if (input.current.derived !== 'eligible') return 'stale'
  return 'valid'
}
