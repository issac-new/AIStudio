// overlay[eval] Outcome 版本引用解析（规格 2026-12-07 D2）。
// 版本由服务端在运行时冻结，客户端自报版本不可信；复评版本变化即拒绝，不冒充同版本。
import { getContract } from '../outcome/outcome-store'
import type { EvalOutcomeRef } from './types'

export type ResolveOutcomeRefResult =
  | { ok: true; ref?: EvalOutcomeRef }
  | { ok: false; problems: string[] }

/** 解析 Outcome 引用：未传 outcomeId 不绑定（旧行为）；合同不存在/读取失败拒绝；
 *  传了 contractVersion 且与当前版本不符拒绝；只传 outcomeId 冻结当前版本。 */
export function resolveOutcomeRef(input: { outcomeId?: string; contractVersion?: number }): ResolveOutcomeRefResult {
  const outcomeId = typeof input.outcomeId === 'string' ? input.outcomeId.trim() : ''
  if (!outcomeId) return { ok: true }
  const contract = getContract(outcomeId)
  if (!contract) {
    return { ok: false, problems: [`Outcome 合同不存在或读取失败：${outcomeId}（不静默降级为未绑定运行）`] }
  }
  if (input.contractVersion !== undefined && input.contractVersion !== contract.version) {
    return { ok: false, problems: [`Outcome 合同版本不符：期望 v${input.contractVersion}，当前 v${contract.version}（须显式新建运行，不能冒充同版本复评）`] }
  }
  return { ok: true, ref: { outcomeId, contractVersion: contract.version } }
}
