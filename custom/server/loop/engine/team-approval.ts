// overlay/custom/server/loop/engine/team-approval.ts
import type { MatrixClient } from 'matrix-js-sdk'
import { sendMessage } from '../store/matrix-client'

export type ApprovalDecision = 'approved' | 'rejected' | 'changes-requested' | 'pending'

export interface ApprovalRequest {
  contractId: string
  loopId: string
  approvers: string[]
  summary: string
  worktreeId: string | null
  timestamp: string
}

/** 审批应答授权结果（LoopForge 4405099 吸收，2026-12-11）：outcome≠consumed 时
 *  pending 条目不被消费，指定确认人稍后仍可应答。判别键用 outcome，不加 ok
 *  字面量（架构棘轮 K19：新失败体不走 ok 布尔）。 */
export type ApprovalResponseOutcome =
  | { outcome: 'consumed'; contractId: string; decision: ApprovalDecision }
  | { outcome: 'not-authorized'; contractId: string; approvers: string[] }
  | { outcome: 'unknown-contract'; contractId: string }

const APPROVAL_TIMEOUT_MS = 72 * 60 * 60 * 1000  // 72 hours

/** 指定确认人对照（LoopForge 4405099 吸收）：@ 归一同 requestApproval 的 mentions
 *  规则（裸名补 @，team-approval.ts:43）；卡上名单须与应答者身份同形态才能命中。 */
function isDesignatedApprover(approvers: string[], approver: string): boolean {
  const norm = (s: string) => (s.startsWith('@') ? s : `@${s}`)
  const candidate = norm(approver)
  return approvers.some(a => norm(a) === candidate)
}

interface PendingEntry {
  request: ApprovalRequest
  resolves: (decision: ApprovalDecision) => void
}

export class TeamApprovalManager {
  private pending: Map<string, PendingEntry[]> = new Map()

  constructor(private client: MatrixClient, private roomId: string) {}

  async requestApproval(request: ApprovalRequest): Promise<ApprovalDecision> {
    // Register the pending entry synchronously so a caller that fires
    // `handleApprovalResponse` immediately after invoking this method still
    // resolves the returned promise.
    const promise = new Promise<ApprovalDecision>((resolve) => {
      const key = request.loopId
      const pending = this.pending.get(key) ?? []
      pending.push({ request, resolves: resolve })
      this.pending.set(key, pending)

      // Auto-timeout → 'pending'
      setTimeout(() => resolve('pending'), APPROVAL_TIMEOUT_MS)
    })

    // Send approval request to Matrix room
    const mentions = request.approvers.map(a => a.startsWith('@') ? a : `@${a}`).join(' ')
    await sendMessage(this.client, this.roomId, 'm.loop.approval-request', {
      ...request,
      mentions,
      body: `⚠️ Approval needed for ${request.contractId} (${request.summary}). Approvers: ${mentions}`,
    })

    return promise
  }

  handleApprovalResponse(contractId: string, approver: string, decision: ApprovalDecision): ApprovalResponseOutcome {
    // Find the pending request for this contract
    for (const [loopId, pendingList] of this.pending.entries()) {
      const idx = pendingList.findIndex(p => p.request.contractId === contractId)
      if (idx >= 0) {
        const { request, resolves } = pendingList[idx]
        // 指定确认人服务端强制（LoopForge 4405099 吸收，2026-12-11）：卡上 approvers
        // 非空＝指定门禁，非指定人应答拒绝且不消费 pending 条目（指定人稍后仍可
        // 应答）；名单为空＝未指定，维持原规则（任何应答者可 resolve，向后兼容）。
        if (request.approvers.length > 0 && !isDesignatedApprover(request.approvers, approver)) {
          return { outcome: 'not-authorized', contractId, approvers: request.approvers }
        }
        pendingList.splice(idx, 1)
        if (pendingList.length === 0) {
          this.pending.delete(loopId)
        }
        resolves(decision)
        return { outcome: 'consumed', contractId, decision }
      }
    }
    return { outcome: 'unknown-contract', contractId }
  }

  getPendingRequests(loopId: string): ApprovalRequest[] {
    return (this.pending.get(loopId) ?? []).map(p => p.request)
  }
}
