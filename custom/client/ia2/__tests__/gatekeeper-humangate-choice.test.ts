// @vitest-environment jsdom
// 等授权的看板卡进审批收件箱·队列组件（2026-12-05 N38 第二轮，验收 4）：
//   - 只有 T2 显示选择框（预填既有惯例文案），T3 与发布类批准单不因缺 choice 被拦；
//   - 看板卡与已登记批准单同队列、共用同一组批准/驳回按钮，看板卡走「登记并裁决」；
//   - 卡被改过（409）时先刷新再报错；看板读不到时如实提示。
// 封装层的请求体断言在 gatekeeper-humangate-api.test.ts；这里替身掉封装，只测组件行为。
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

vi.mock('../api/gatekeeper', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/gatekeeper')>()
  return {
    ...actual,
    fetchInterventionsPending: vi.fn(),
    fetchClearanceLedger: vi.fn(),
    fetchHumanGateRequests: vi.fn(),
    fetchKanbanDecisionPending: vi.fn(),
    decideHumanGate: vi.fn(),
    decideKanbanDecision: vi.fn(),
  }
})

import GatekeeperSection from '../components/inbox/GatekeeperSection.vue'
import {
  DEFAULT_TASK_CHOICE,
  decideHumanGate,
  decideKanbanDecision,
  fetchClearanceLedger,
  fetchHumanGateRequests,
  fetchInterventionsPending,
  fetchKanbanDecisionPending,
  type HumanGateRequestView,
  type KanbanDecisionItem,
} from '../api/gatekeeper'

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
const KANBAN_T3: KanbanDecisionItem = {
  ...KANBAN_T2,
  id: `hgate:kanban:demo:t_card3:${'b'.repeat(64)}`,
  kanbanDecision: { board: 'demo', taskId: 't_card3', tier: 'T3', taskRevision: 'b'.repeat(64) },
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(fetchInterventionsPending).mockResolvedValue({ points: [], sources: {} })
  vi.mocked(fetchClearanceLedger).mockResolvedValue({ rows: [], open: 0, resolved: 0, waived: 0, pass: true })
  vi.mocked(fetchHumanGateRequests).mockResolvedValue([])
  vi.mocked(fetchKanbanDecisionPending).mockResolvedValue({ items: [], issues: [] })
  vi.mocked(decideHumanGate).mockResolvedValue({ ...T2_REQUEST, status: 'approved' })
  vi.mocked(decideKanbanDecision).mockResolvedValue({ request: { ...T2_REQUEST, status: 'approved' }, created: true })
})

type Wrapper = ReturnType<typeof mount>

async function mountQueue(): Promise<Wrapper> {
  const w = mount(GatekeeperSection)
  await flushPromises()
  return w
}

function row(w: Wrapper, id: string) {
  return w.find(`[data-testid="gk-hgate-${id}"]`)
}

describe('GatekeeperSection：前置批准队列', () => {
  it('T2 批准单显示选择框并预填既有惯例文案；点批准时把它作为 choice 发出', async () => {
    vi.mocked(fetchHumanGateRequests).mockResolvedValue([T2_REQUEST])
    const w = await mountQueue()
    const input = row(w, T2_REQUEST.id).find('[data-testid="gk-hgate-choice"]')
    expect(input.exists()).toBe(true)
    expect((input.element as HTMLInputElement).value).toBe(DEFAULT_TASK_CHOICE)
    expect(DEFAULT_TASK_CHOICE).toBe('批准当前修订并执行')

    await row(w, T2_REQUEST.id).find('[data-testid="gk-hgate-approve"]').trigger('click')
    await flushPromises()
    expect(decideHumanGate).toHaveBeenCalledTimes(1)
    expect(vi.mocked(decideHumanGate).mock.calls[0]).toEqual([T2_REQUEST.id, 'approve', '批准当前修订并执行'])
    expect(decideKanbanDecision).not.toHaveBeenCalled()
    w.unmount()
  })

  it('T2 的选择被清空时批准按钮不可点；填了内容恢复可点，改过的文字原样发出', async () => {
    vi.mocked(fetchHumanGateRequests).mockResolvedValue([T2_REQUEST])
    const w = await mountQueue()
    const approve = row(w, T2_REQUEST.id).find('[data-testid="gk-hgate-approve"]')
    const input = row(w, T2_REQUEST.id).find('[data-testid="gk-hgate-choice"]')
    expect(approve.attributes('disabled')).toBeUndefined()
    await input.setValue('')
    expect(approve.attributes('disabled')).toBeDefined()
    await approve.trigger('click')
    expect(decideHumanGate).not.toHaveBeenCalled() // 空选择点不动，不发必然 400 的请求
    await input.setValue('走方案 B')
    expect(approve.attributes('disabled')).toBeUndefined()
    await approve.trigger('click')
    await flushPromises()
    expect(vi.mocked(decideHumanGate).mock.calls[0]).toEqual([T2_REQUEST.id, 'approve', '走方案 B'])
    w.unmount()
  })

  it('T3 批准单与发布类批准单没有选择框，批准不带 choice 也不被拦（T2 的规则不套到它们）', async () => {
    vi.mocked(fetchHumanGateRequests).mockResolvedValue([T3_REQUEST, RELEASE_REQUEST])
    const w = await mountQueue()
    for (const request of [T3_REQUEST, RELEASE_REQUEST]) {
      expect(row(w, request.id).find('[data-testid="gk-hgate-choice"]').exists()).toBe(false)
      const approve = row(w, request.id).find('[data-testid="gk-hgate-approve"]')
      expect(approve.attributes('disabled')).toBeUndefined()
      await approve.trigger('click')
      await flushPromises()
    }
    expect(vi.mocked(decideHumanGate).mock.calls).toEqual([
      [T3_REQUEST.id, 'approve', undefined],
      [RELEASE_REQUEST.id, 'approve', undefined],
    ])
    w.unmount()
  })

  it('T2 批准单点驳回时不带 choice，驳回按钮不因选择为空被禁用', async () => {
    vi.mocked(fetchHumanGateRequests).mockResolvedValue([T2_REQUEST])
    const w = await mountQueue()
    const reject = row(w, T2_REQUEST.id).find('[data-testid="gk-hgate-reject"]')
    await row(w, T2_REQUEST.id).find('[data-testid="gk-hgate-choice"]').setValue('')
    expect(reject.attributes('disabled')).toBeUndefined()
    await reject.trigger('click')
    await flushPromises()
    expect(vi.mocked(decideHumanGate).mock.calls).toEqual([[T2_REQUEST.id, 'reject', undefined]])
    w.unmount()
  })

  it('等授权的看板卡与已登记批准单同队列：同一组批准/驳回按钮，走「登记并裁决」', async () => {
    vi.mocked(fetchHumanGateRequests).mockResolvedValue([T3_REQUEST])
    vi.mocked(fetchKanbanDecisionPending).mockResolvedValue({ items: [KANBAN_T2, KANBAN_T3], issues: [] })
    const w = await mountQueue()
    // 待批计数=两张看板卡＋一张已登记批准单；等得最久的在前
    expect(w.text()).toContain('待批 3')
    const ids = w.findAll('[data-testid^="gk-hgate-hgate:"]').map(li => li.attributes('data-testid'))
    expect(ids).toEqual([`gk-hgate-${T3_REQUEST.id}`, `gk-hgate-${KANBAN_T2.id}`, `gk-hgate-${KANBAN_T3.id}`])

    const t2Card = row(w, KANBAN_T2.id)
    expect(t2Card.text()).toContain('看板 demo · 卡 t_card · 层级 T2')
    expect(t2Card.text()).toContain('等授权：还没有人批准') // 原因代号翻成人话
    expect(t2Card.find('[data-testid="gk-hgate-choice"]').exists()).toBe(true)
    await t2Card.find('[data-testid="gk-hgate-approve"]').trigger('click')
    await flushPromises()
    expect(vi.mocked(decideKanbanDecision).mock.calls[0]).toEqual([KANBAN_T2.kanbanDecision, 'approve', DEFAULT_TASK_CHOICE])
    expect(decideHumanGate).not.toHaveBeenCalled()

    const t3Card = row(w, KANBAN_T3.id)
    expect(t3Card.find('[data-testid="gk-hgate-choice"]').exists()).toBe(false)
    expect(t3Card.find('[data-testid="gk-hgate-approve"]').attributes('disabled')).toBeUndefined()
    await t3Card.find('[data-testid="gk-hgate-approve"]').trigger('click')
    await flushPromises()
    expect(vi.mocked(decideKanbanDecision).mock.calls[1]).toEqual([KANBAN_T3.kanbanDecision, 'approve', undefined])

    await row(w, KANBAN_T2.id).find('[data-testid="gk-hgate-reject"]').trigger('click')
    await flushPromises()
    expect(vi.mocked(decideKanbanDecision).mock.calls[2]).toEqual([KANBAN_T2.kanbanDecision, 'reject', undefined])
    w.unmount()
  })

  it('裁决后刷新队列：看板卡消失、空态出现', async () => {
    vi.mocked(fetchKanbanDecisionPending).mockResolvedValue({ items: [KANBAN_T2], issues: [] })
    const w = await mountQueue()
    expect(row(w, KANBAN_T2.id).exists()).toBe(true)
    vi.mocked(fetchKanbanDecisionPending).mockResolvedValue({ items: [], issues: [] })
    await row(w, KANBAN_T2.id).find('[data-testid="gk-hgate-approve"]').trigger('click')
    await flushPromises()
    expect(fetchKanbanDecisionPending).toHaveBeenCalledTimes(2)
    expect(row(w, KANBAN_T2.id).exists()).toBe(false)
    expect(w.find('[data-testid="gk-hgate-empty"]').exists()).toBe(true)
    w.unmount()
  })

  it('卡在批准期间被改过（409 revision_changed）：先刷新到新修订再报错，原因取服务端原话', async () => {
    vi.mocked(fetchKanbanDecisionPending).mockResolvedValue({ items: [KANBAN_T3], issues: [] })
    vi.mocked(decideKanbanDecision).mockRejectedValueOnce(
      Object.assign(new Error('卡 t_card3 在批准期间被改过，不签发旧版本的授权——请刷新后重新批准'), { code: 'revision_changed' }),
    )
    const w = await mountQueue()
    await row(w, KANBAN_T3.id).find('[data-testid="gk-hgate-approve"]').trigger('click')
    await flushPromises()
    expect(fetchKanbanDecisionPending).toHaveBeenCalledTimes(2)
    expect(w.find('[data-testid="gk-action-error"]').text())
      .toContain('前置批准批准失败：卡 t_card3 在批准期间被改过，不签发旧版本的授权——请刷新后重新批准')
    w.unmount()
  })

  it('其它失败不额外刷新，错误就地显示供重试', async () => {
    vi.mocked(fetchHumanGateRequests).mockResolvedValue([T3_REQUEST])
    vi.mocked(decideHumanGate).mockRejectedValueOnce(Object.assign(new Error('T3 批准单所在看板暂时读不出'), { code: 'x' }))
    const w = await mountQueue()
    await row(w, T3_REQUEST.id).find('[data-testid="gk-hgate-approve"]').trigger('click')
    await flushPromises()
    expect(fetchHumanGateRequests).toHaveBeenCalledTimes(1)
    expect(w.find('[data-testid="gk-action-error"]').text()).toContain('前置批准批准失败：T3 批准单所在看板暂时读不出')
    expect(row(w, T3_REQUEST.id).exists()).toBe(true)
    w.unmount()
  })

  it('看板读不到时如实提示「可能没有列全」；看板卡取数失败不拖垮已登记批准单', async () => {
    vi.mocked(fetchHumanGateRequests).mockResolvedValue([T3_REQUEST])
    vi.mocked(fetchKanbanDecisionPending).mockResolvedValue({
      items: [], issues: [{ source: 'kanban-decision', board: 'locked', available: false, error: 'database is locked' }],
    })
    const w = await mountQueue()
    const degraded = w.find('[data-testid="gk-hgate-source-degraded"]')
    expect(degraded.text()).toContain('有 1 处看板读不到，等授权的卡可能没有列全')
    expect(degraded.attributes('title')).toContain('locked：database is locked')

    vi.mocked(fetchKanbanDecisionPending).mockRejectedValue(new Error('审批待办 → 500'))
    await w.find('[data-testid="gk-refresh"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="gk-kanban-error"]').text()).toContain('等授权的看板卡读取失败：审批待办 → 500')
    expect(row(w, T3_REQUEST.id).exists()).toBe(true)
    expect(w.find('[data-testid="gk-hgate-empty"]').exists()).toBe(false)
    w.unmount()
  })

  it('整源不可用（问题项没有具体的板）时转述服务端给的原因，不说成「可能没有列全」；原因不在客户端猜', async () => {
    vi.mocked(fetchHumanGateRequests).mockResolvedValue([T3_REQUEST])
    vi.mocked(fetchKanbanDecisionPending).mockResolvedValue({
      items: [], issues: [{ source: 'kanban-decision', available: false, error: '批准库读不出来，等授权的卡未列出：Unexpected token' }],
    })
    const w = await mountQueue()
    const degraded = w.find('[data-testid="gk-hgate-source-degraded"]')
    expect(degraded.text()).toBe('批准库读不出来，等授权的卡未列出：Unexpected token')
    expect(degraded.attributes('title')).toContain('全部看板：批准库读不出来，等授权的卡未列出：Unexpected token')
    w.unmount()

    // 该源意外抛错时服务端给的是另一句，照转不误
    vi.mocked(fetchKanbanDecisionPending).mockResolvedValue({
      items: [], issues: [{ source: 'kanban-decision', available: false, error: '等授权的看板卡未列出：boom' }],
    })
    const w2 = await mountQueue()
    expect(w2.find('[data-testid="gk-hgate-source-degraded"]').text()).toBe('等授权的看板卡未列出：boom')
    // 已登记批准单那一列可用与否由它自己的取数决定，不被连带清空
    expect(row(w2, T3_REQUEST.id).exists()).toBe(true)
    w2.unmount()
  })
})
