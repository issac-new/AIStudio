// overlay/custom/client/loop/__tests__/team-approval.test.ts
import { describe, it, expect, vi } from 'vitest'

vi.mock('matrix-js-sdk', () => ({
  createClient: vi.fn(() => ({
    sendMessage: vi.fn().mockResolvedValue('$event:id'),
    sendStateEvent: vi.fn().mockResolvedValue('$event:id'),
    startClient: vi.fn(),
    stopClient: vi.fn(),
    getStateEvent: vi.fn().mockResolvedValue(null),
    roomState: vi.fn().mockResolvedValue([]),
    createMessagesRequest: vi.fn().mockResolvedValue({ chunk: [] }),
  })),
}))

import { TeamApprovalManager, type ApprovalRequest } from '../../../server/loop/engine/team-approval'

function makeRequest(): ApprovalRequest {
  return {
    contractId: 'task/test-001',
    loopId: 'loop-1',
    approvers: ['@alice:matrix.org', '@bob:matrix.org'],
    summary: 'Fix auth token leak',
    worktreeId: 'wt-1',
    timestamp: new Date().toISOString(),
  }
}

describe('TeamApprovalManager', () => {
  it('requests approval via Matrix message', async () => {
    const { createClient } = await import('matrix-js-sdk')
    const client = createClient()
    const mgr = new TeamApprovalManager(client, '!room:matrix.org')
    const promise = mgr.requestApproval(makeRequest())
    // Simulate approval
    mgr.handleApprovalResponse('task/test-001', '@alice:matrix.org', 'approved')
    const decision = await promise
    expect(decision).toBe('approved')
    expect(client.sendMessage).toHaveBeenCalled()
  })

  it('lists pending requests', async () => {
    const { createClient } = await import('matrix-js-sdk')
    const mgr = new TeamApprovalManager(createClient(), '!room:matrix.org')
    const req = makeRequest()
    // Don't await — keep it pending. Awaiting registers the entry synchronously,
    // then awaits the Matrix send; we only need the registration side effect.
    const p = mgr.requestApproval(req)
    // Allow the microtask queue to flush so sendMessage resolves; the entry is
    // already registered synchronously inside requestApproval before send.
    await Promise.resolve()
    const pending = mgr.getPendingRequests('loop-1')
    expect(pending.length).toBe(1)
    expect(pending[0].contractId).toBe('task/test-001')
    // Resolve the promise to avoid dangling timer rejection.
    mgr.handleApprovalResponse('task/test-001', '@alice:matrix.org', 'approved')
    await p
  })

  it('handleApprovalResponse is a no-op for unknown contract', async () => {
    const { createClient } = await import('matrix-js-sdk')
    const mgr = new TeamApprovalManager(createClient(), '!room:matrix.org')
    expect(() => mgr.handleApprovalResponse('unknown', '@x:y.z', 'approved')).not.toThrow()
  })
})

// 指定确认人服务端强制（LoopForge 4405099 吸收，2026-12-11）：卡上指定了
// approvers 时，非指定人 approve/reject 服务端拒绝且不消费 pending 条目；
// 名单为空的卡行为不变（向后兼容）。
describe('TeamApprovalManager 指定确认人强制（LoopForge 4405099）', () => {
  it('非指定人应答被拒（not-authorized），pending 不被消费，指定人稍后仍可应答', async () => {
    const { createClient } = await import('matrix-js-sdk')
    const mgr = new TeamApprovalManager(createClient(), '!room:matrix.org')
    const p = mgr.requestApproval(makeRequest())  // approvers: @alice / @bob
    await Promise.resolve()
    const outcome = mgr.handleApprovalResponse('task/test-001', '@eve:matrix.org', 'approved')
    expect(outcome.outcome).toBe('not-authorized')
    if (outcome.outcome === 'not-authorized') {
      expect(outcome.approvers).toEqual(['@alice:matrix.org', '@bob:matrix.org'])
    }
    // 应答未消费 pending 条目：请求仍在途，指定人随后应答才 resolve
    expect(mgr.getPendingRequests('loop-1').length).toBe(1)
    const second = mgr.handleApprovalResponse('task/test-001', '@bob:matrix.org', 'rejected')
    expect(second.outcome).toBe('consumed')
    await expect(p).resolves.toBe('rejected')
  })

  it('指定人应答放行（裸名与 @ 归一同 mentions 规则）', async () => {
    const { createClient } = await import('matrix-js-sdk')
    const mgr = new TeamApprovalManager(createClient(), '!room:matrix.org')
    const req = { ...makeRequest(), approvers: ['alice'] }
    const p = mgr.requestApproval(req)
    await Promise.resolve()
    expect(mgr.handleApprovalResponse('task/test-001', '@alice', 'approved').outcome).toBe('consumed')
    await expect(p).resolves.toBe('approved')
  })

  it('卡上无 approvers → 行为不变，任何应答者放行（向后兼容）', async () => {
    const { createClient } = await import('matrix-js-sdk')
    const mgr = new TeamApprovalManager(createClient(), '!room:matrix.org')
    const req = { ...makeRequest(), approvers: [] }
    const p = mgr.requestApproval(req)
    await Promise.resolve()
    const outcome = mgr.handleApprovalResponse('task/test-001', '@anyone:matrix.org', 'approved')
    expect(outcome.outcome).toBe('consumed')
    await expect(p).resolves.toBe('approved')
  })
})
