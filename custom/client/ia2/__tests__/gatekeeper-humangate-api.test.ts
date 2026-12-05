// 等授权的看板卡进审批收件箱·封装层（2026-12-05 N38 第二轮，验收 4）：
//   - 批准 T2 时请求体带 choice；T3、发布类批准与驳回不带，也不会在客户端被拦；
//   - 非 2xx 透出服务端的一句话原因与错误码，队列据此分支；
//   - 看板卡从收件箱聚合里取，裁决走「登记并裁决」端点。
// 只替身 authFetch：被测的是 gatekeeper.ts 里的真实封装。
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../ide/utils/auth-fetch', () => ({ authFetch: vi.fn() }))

import { authFetch } from '../../ide/utils/auth-fetch'
import {
  decideHumanGate,
  decideKanbanDecision,
  fetchHumanGateRequests,
  fetchKanbanDecisionPending,
  type HumanGateRequestView,
  type KanbanDecisionItem,
} from '../api/gatekeeper'

const authFetchMock = vi.mocked(authFetch)

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

const T2_REQUEST: HumanGateRequestView = {
  id: 'hgate:task:demo:t_t2:rev2', runId: 'task:demo', cardId: 't_t2', title: '任务 HumanGate：T2 卡',
  requestedBy: 'bot-a', createdAt: 1_700_000_200_000, status: 'pending',
  scope: 'task', taskId: 't_t2', board: 'demo', tier: 'T2', taskRevision: 'rev2',
}
const T3_REQUEST: HumanGateRequestView = {
  ...T2_REQUEST, id: 'hgate:task:demo:t_t3:rev3', cardId: 't_t3', title: '任务 HumanGate：T3 卡',
  createdAt: 1_700_000_100_000, taskId: 't_t3', tier: 'T3', taskRevision: 'rev3',
}
const RELEASE_REQUEST: HumanGateRequestView = {
  id: 'hgate:run-9:card-9', runId: 'run-9', cardId: 'card-9', title: '发布 HumanGate：上线',
  requestedBy: 'fanfan', createdAt: 1_700_000_000_000, status: 'pending',
}
const REV = 'a'.repeat(64)
const KANBAN_T2: KanbanDecisionItem = {
  id: `hgate:kanban:demo:t_card:${REV}`, title: '任务 HumanGate：年度报告汇总',
  detail: 'board=demo task=t_card tier=T2 修订 aaaaaaaaaaaa（等授权：missing_grant）',
  createdAt: 1_700_000_300_000,
  kanbanDecision: { board: 'demo', taskId: 't_card', tier: 'T2', taskRevision: REV, reason: 'missing_grant' },
}

function call(index: number): [string, RequestInit] {
  return authFetchMock.mock.calls[index] as [string, RequestInit]
}

function sentBody(index = 0): Record<string, unknown> {
  return JSON.parse(String(call(index)[1].body)) as Record<string, unknown>
}

/** Response 的响应体只能读一次：多次调用时每次给一个新响应。 */
function respondWith(status: number, body: unknown): void {
  authFetchMock.mockImplementation(async () => jsonResponse(status, body))
}

beforeEach(() => {
  authFetchMock.mockReset()
})

describe('封装层：批准 T2 时请求体带 choice', () => {
  it('decideHumanGate(id, approve, choice) → POST …/:id/decide，请求体含 decision 与 choice', async () => {
    respondWith(200, { ok: true, request: { ...T2_REQUEST, status: 'approved' } })
    const decided = await decideHumanGate(T2_REQUEST.id, 'approve', '方案 B')
    expect(call(0)[0]).toBe(`/api/approvals/human-gate/${encodeURIComponent(T2_REQUEST.id)}/decide`)
    expect(call(0)[1].method).toBe('POST')
    expect(sentBody()).toEqual({ decision: 'approve', choice: '方案 B' })
    expect(decided.status).toBe('approved')
  })

  it('T3、发布类批准与驳回不带 choice：请求体里没有 choice 键（客户端不替服务端拦）', async () => {
    respondWith(200, { ok: true, request: { ...T3_REQUEST, status: 'approved' } })
    await decideHumanGate(T3_REQUEST.id, 'approve')
    expect(sentBody()).toEqual({ decision: 'approve' })
    await decideHumanGate(RELEASE_REQUEST.id, 'approve', '   ')
    expect(sentBody(1)).toEqual({ decision: 'approve' })
    await decideHumanGate(T2_REQUEST.id, 'reject')
    expect(sentBody(2)).toEqual({ decision: 'reject' })
  })

  it('非 2xx 透出服务端的一句话原因与错误码；老端点的 detail 键也认', async () => {
    authFetchMock.mockResolvedValueOnce(jsonResponse(409, {
      error: '卡在批准期间被改过，不签发旧版本的授权——请刷新后重新批准', code: 'revision_mismatch',
    }))
    await expect(decideHumanGate(T3_REQUEST.id, 'approve')).rejects.toMatchObject({
      message: '卡在批准期间被改过，不签发旧版本的授权——请刷新后重新批准', code: 'revision_mismatch',
    })
    authFetchMock.mockResolvedValueOnce(jsonResponse(400, { detail: 'T2 批准必须由人选择非空 choice', code: 'choice_required' }))
    await expect(decideHumanGate(T2_REQUEST.id, 'approve')).rejects.toMatchObject({
      message: 'T2 批准必须由人选择非空 choice', code: 'choice_required',
    })
    // 响应体读不出来时退回「标签 → 状态码」，不把人引向内部路径
    authFetchMock.mockResolvedValueOnce(new Response('gateway timeout', { status: 504 }))
    await expect(decideHumanGate(T2_REQUEST.id, 'approve', '批')).rejects.toMatchObject({ message: 'human-gate decide → 504' })
  })

  it('decideKanbanDecision → POST /api/approvals/human-gate/kanban/task/decide，带板名/卡号/修订号/决策/choice', async () => {
    respondWith(200, { ok: true, request: T2_REQUEST, created: true })
    const result = await decideKanbanDecision(KANBAN_T2.kanbanDecision, 'approve', '批准当前修订并执行')
    expect(call(0)[0]).toBe('/api/approvals/human-gate/kanban/task/decide')
    expect(call(0)[1].method).toBe('POST')
    expect(sentBody()).toEqual({
      board: 'demo', taskId: 't_card', taskRevision: REV, decision: 'approve', choice: '批准当前修订并执行',
    })
    expect(result.created).toBe(true)
    await decideKanbanDecision(KANBAN_T2.kanbanDecision, 'reject')
    expect(sentBody(1)).toEqual({ board: 'demo', taskId: 't_card', taskRevision: REV, decision: 'reject' })
  })

  it('decideKanbanDecision 的失败同样带原因与错误码（修订号不一致 409 revision_changed）', async () => {
    authFetchMock.mockResolvedValueOnce(jsonResponse(409, {
      error: '卡 t_card 在批准期间被改过，不签发旧版本的授权——请刷新后重新批准', code: 'revision_changed',
    }))
    await expect(decideKanbanDecision(KANBAN_T2.kanbanDecision, 'approve', '批')).rejects.toMatchObject({
      message: '卡 t_card 在批准期间被改过，不签发旧版本的授权——请刷新后重新批准', code: 'revision_changed',
    })
  })

  it('fetchKanbanDecisionPending 从收件箱聚合里只取看板决策待办，并带回该源的降级事实', async () => {
    respondWith(200, {
      ok: true,
      items: [
        KANBAN_T2,
        { id: 'review:rev-1', kind: 'review', title: '评审卡', detail: '', createdAt: 1, risk: 'medium' },
        { id: 'hgate:kanban:demo:t_broken:x', kind: 'review', title: '缺结构化字段的残项', detail: '', createdAt: 2, risk: 'high' },
      ],
      sourceIssues: [
        { source: 'kanban-decision', board: 'locked', available: false, error: 'database is locked' },
        { source: 'someone-else', available: false, error: '别的源' },
      ],
    })
    const { items, issues } = await fetchKanbanDecisionPending()
    expect(call(0)[0]).toBe('/api/approvals/pending')
    expect(items.map(i => i.id)).toEqual([KANBAN_T2.id])
    expect(issues).toEqual([{ source: 'kanban-decision', board: 'locked', available: false, error: 'database is locked' }])
  })

  it('既有读函数不受影响：fetchHumanGateRequests 仍读 GET /api/approvals/human-gate', async () => {
    respondWith(200, { ok: true, requests: [T2_REQUEST] })
    expect(await fetchHumanGateRequests()).toEqual([T2_REQUEST])
    expect(call(0)[0]).toBe('/api/approvals/human-gate')
  })
})
