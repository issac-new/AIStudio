// @vitest-environment jsdom
// 跨团队服务链接面板守门（FDE 批二 Task 5）：挂载即并行拉链接与候选；链接失败只坏
// 本区；候选失败只坏创建区；状态/过期/逾期文案与配色；创建域-单元联动与幂等键稳定；
// 复核/接受/取消的按钮显隐与载荷；服务端 problems 逐条展示。api 层 mock 用
// importOriginal 展开保留真 newServiceLinkId（组件生成 linkId 依赖同一实现）。
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const apiMocks = vi.hoisted(() => ({
  fetchServiceLinks: vi.fn(),
  fetchServiceLinkCandidates: vi.fn(),
  createServiceLink: vi.fn(),
  reviewDelivery: vi.fn(),
  acceptBusiness: vi.fn(),
  cancelLink: vi.fn(),
}))
vi.mock('@/custom/kanban/api/service-links', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/service-links')>()
  return { ...actual, ...apiMocks }
})

import OutcomeServiceLinksSection from '../OutcomeServiceLinksSection.vue'
import { OutcomeApiError } from '../../api/outcome'
import type {
  ServiceLinkCandidates,
  ServiceLinkSources,
  ServiceLinkView,
} from '../../api/service-links'

function makeLink(over: Partial<ServiceLinkView> = {}): ServiceLinkView {
  return {
    linkId: 'lnk-1',
    taskId: 't-1',
    requesterDomain: 'swarm',
    executorDomain: 'ops',
    executorUnitId: 'unit-ops',
    kind: 'development',
    acceptanceStatements: ['接口联调通过', '回归用例全绿'],
    responseDueAt: null,
    state: 'pending_review',
    signatures: [],
    acceptance: null,
    cancellation: null,
    stale: false,
    overdue: false,
    invalidAcceptance: false,
    ...over,
  }
}

function makeSources(over: Partial<ServiceLinkSources> = {}): ServiceLinkSources {
  return { registry: true, identity: true, board: true, ...over }
}

function makeCandidates(over: Partial<ServiceLinkCandidates> = {}): ServiceLinkCandidates {
  return {
    domains: [
      { domain: 'ops', board: 'ops-board' },
      { domain: 'swarm', board: 'swarm-board' },
    ],
    unitsByDomain: {
      ops: [
        { unitId: 'unit-ops', name: '运维单元', unitType: 'post', stage: 'active' },
        { unitId: 'unit-ops-2', name: '运维二单元', unitType: 'assistant', stage: 'active' },
      ],
      swarm: [{ unitId: 'unit-swarm', name: '研发单元', unitType: 'post', stage: 'active' }],
    },
    tasks: [
      { id: 't-1', status: 'in_progress' },
      { id: 't-2', status: 'done' },
    ],
    sources: makeSources(),
    ...over,
  }
}

async function mountSection(actor = 'alice') {
  const w = mount(OutcomeServiceLinksSection, {
    props: { outcomeId: 'oc-1', actor },
  })
  await flushPromises()
  return w
}

beforeEach(() => {
  vi.clearAllMocks()
  apiMocks.fetchServiceLinks.mockResolvedValue({
    links: [makeLink()],
    sources: makeSources(),
  })
  apiMocks.fetchServiceLinkCandidates.mockResolvedValue(makeCandidates())
  apiMocks.createServiceLink.mockResolvedValue({ link: makeLink(), replayed: false })
  apiMocks.reviewDelivery.mockResolvedValue(makeLink({ state: 'reviewed' }))
  apiMocks.acceptBusiness.mockResolvedValue(makeLink({ state: 'accepted' }))
  apiMocks.cancelLink.mockResolvedValue(makeLink({ state: 'cancelled' }))
})

describe('OutcomeServiceLinksSection — 加载与列表', () => {
  it('挂载并行拉取链接与候选，渲染状态文案、域路与验收陈述', async () => {
    apiMocks.fetchServiceLinks.mockResolvedValue({
      links: [
        makeLink({ linkId: 'lnk-p', state: 'pending_review' }),
        makeLink({
          linkId: 'lnk-r', state: 'reviewed',
          signatures: [{ personId: 'p-1', role: 'primary', runId: 'run-1', signedAt: 1 }],
        }),
        makeLink({
          linkId: 'lnk-a', state: 'accepted',
          acceptance: { acceptedBy: 'alice', runId: 'run-1', acceptedAt: 2 },
        }),
        makeLink({
          linkId: 'lnk-c', state: 'cancelled',
          cancellation: { reason: '需求变更，终止该服务关系', cancelledAt: 3, cancelledBy: 'alice' },
        }),
      ],
      sources: makeSources(),
    })
    const w = await mountSection()
    expect(apiMocks.fetchServiceLinks).toHaveBeenCalledWith('oc-1')
    expect(apiMocks.fetchServiceLinkCandidates).toHaveBeenCalledWith('oc-1')
    expect(w.find('[data-testid="outcome-service-links"]').exists()).toBe(true)
    expect(w.find('[data-testid="osl-state-lnk-p"]').text()).toContain('待专业复核')
    expect(w.find('[data-testid="osl-state-lnk-r"]').text()).toContain('专业已复核')
    expect(w.find('[data-testid="osl-state-lnk-a"]').text()).toContain('业务已接受')
    expect(w.find('[data-testid="osl-state-lnk-c"]').text()).toContain('已取消')
    expect(w.find('[data-testid="osl-link-lnk-p"]').text()).toContain('接口联调通过')
    expect(w.find('[data-testid="osl-link-lnk-p"]').text()).toContain('swarm')
    expect(w.find('[data-testid="osl-link-lnk-p"]').text()).toContain('ops')
    expect(w.find('[data-testid="osl-link-lnk-r"]').text()).toContain('p-1')
    expect(w.find('[data-testid="osl-link-lnk-c"]').text()).toContain('需求变更，终止该服务关系')
  })

  it('stale/overdue 追加文案且非 accepted 不着绿；accepted 才用绿色', async () => {
    apiMocks.fetchServiceLinks.mockResolvedValue({
      links: [
        makeLink({ linkId: 'lnk-s', state: 'reviewed', stale: true, overdue: true }),
        makeLink({
          linkId: 'lnk-a', state: 'accepted',
          acceptance: { acceptedBy: 'alice', runId: 'run-1', acceptedAt: 2 },
        }),
      ],
      sources: makeSources(),
    })
    const w = await mountSection()
    const staleState = w.find('[data-testid="osl-state-lnk-s"]')
    expect(staleState.text()).toContain('签署已过期')
    expect(staleState.text()).toContain('已逾期')
    expect(staleState.classes()).not.toContain('is-accepted')
    expect(w.find('[data-testid="osl-state-lnk-a"]').classes()).toContain('is-accepted')
  })

  it('invalidAcceptance 链接显示失效提示、旧接受不作为当前接受、状态不着绿', async () => {
    apiMocks.fetchServiceLinks.mockResolvedValue({
      links: [
        makeLink({
          linkId: 'lnk-inv',
          state: 'reviewed',
          invalidAcceptance: true,
          acceptance: { acceptedBy: 'alice', runId: 'run-1', acceptedAt: 2 },
        }),
      ],
      sources: makeSources(),
    })
    const w = await mountSection()
    const notice = w.find('[data-testid="osl-invalid-acceptance-lnk-inv"]')
    expect(notice.exists()).toBe(true)
    expect(notice.text()).toBe('业务接受已失效，需重新接受')
    const state = w.find('[data-testid="osl-state-lnk-inv"]')
    expect(state.classes()).not.toContain('is-accepted')
    expect(state.classes()).toContain('is-invalid-acceptance')
    // 旧接受记录不作为「当前接受」展示
    expect(w.find('[data-testid="osl-link-lnk-inv"]').text()).not.toContain('接受 alice')
  })

  it('空列表且源可用才显示「暂无服务链接」；源不可用显示缺口不显示空态', async () => {
    apiMocks.fetchServiceLinks.mockResolvedValue({ links: [], sources: makeSources() })
    let w = await mountSection()
    expect(w.find('[data-testid="osl-empty"]').text()).toContain('暂无服务链接')

    apiMocks.fetchServiceLinks.mockResolvedValue({
      links: [],
      sources: makeSources({ board: false }),
    })
    w = await mountSection()
    expect(w.find('[data-testid="osl-board-unavailable"]').text()).toContain('看板源不可用')
    expect(w.find('[data-testid="osl-empty"]').exists()).toBe(false)
  })

  it('候选失败只在创建区显示 candidatesError，列表照常渲染', async () => {
    apiMocks.fetchServiceLinkCandidates.mockRejectedValue(new Error('候选读取失败（503）'))
    const w = await mountSection()
    expect(w.find('[data-testid="osl-link-lnk-1"]').exists()).toBe(true)
    await w.find('[data-testid="osl-create-toggle"]').trigger('click')
    expect(w.find('[data-testid="osl-candidates-error"]').text()).toContain('候选读取失败')
  })

  it('链接失败只坏本区：osl-error 显示原因与 problems，创建表单仍可打开', async () => {
    apiMocks.fetchServiceLinks.mockRejectedValue(new OutcomeApiError(
      503, '看板库不可用（无法判定签名时效）', 'board_unavailable', ['没有可读看板库'],
    ))
    const w = await mountSection()
    expect(w.find('[data-testid="outcome-service-links"]').exists()).toBe(true)
    const err = w.find('[data-testid="osl-error"]')
    expect(err.exists()).toBe(true)
    expect(err.text()).toContain('看板库不可用')
    expect(err.text()).toContain('没有可读看板库')
    expect(w.find('[data-testid="osl-empty"]').exists()).toBe(false)
    await w.find('[data-testid="osl-create-toggle"]').trigger('click')
    expect(w.find('[data-testid="osl-create"]').exists()).toBe(true)
  })
})

describe('OutcomeServiceLinksSection — 创建表单', () => {
  async function openForm() {
    const w = await mountSection()
    await w.find('[data-testid="osl-create-toggle"]').trigger('click')
    return w
  }

  it('任务/域来自候选，单元随域联动；必填未填拦截且不发请求', async () => {
    const w = await openForm()
    const taskOptions = w.find('[data-testid="osl-task-select"]').findAll('option')
    expect(taskOptions.some((o) => o.text().includes('t-1'))).toBe(true)
    expect(taskOptions.some((o) => o.text().includes('t-2'))).toBe(true)
    const domainOptions = w.find('[data-testid="osl-domain-select"]').findAll('option')
    expect(domainOptions.map((o) => o.attributes('value'))).toContain('ops')
    expect(domainOptions.map((o) => o.attributes('value'))).toContain('swarm')
    // 未选域：无单元候选；空表单提交逐项提示、零请求
    expect(w.find('[data-testid="osl-unit-select"]').findAll('option')).toHaveLength(1)
    await w.find('[data-testid="osl-create"]').trigger('submit')
    const err = w.find('[data-testid="osl-create-error"]')
    expect(err.text()).toContain('任务')
    expect(err.text()).toContain('执行域')
    expect(err.text()).toContain('执行单元')
    expect(err.text()).toContain('验收陈述')
    expect(apiMocks.createServiceLink).not.toHaveBeenCalled()
    // 选 ops 后单元联动为 ops 单元
    await w.find('[data-testid="osl-domain-select"]').setValue('ops')
    const unitValues = w.find('[data-testid="osl-unit-select"]').findAll('option')
      .map((o) => o.attributes('value'))
    expect(unitValues).toContain('unit-ops')
    expect(unitValues).toContain('unit-ops-2')
    expect(unitValues).not.toContain('unit-swarm')
  })

  it('提交载荷含域/单元/类型/陈述；失败重试 linkId 稳定，成功收起并刷新列表', async () => {
    const w = await openForm()
    await w.find('[data-testid="osl-task-select"]').setValue('t-1')
    await w.find('[data-testid="osl-domain-select"]').setValue('ops')
    await w.find('[data-testid="osl-unit-select"]').setValue('unit-ops')
    await w.find('[data-testid="osl-kind-select"]').setValue('architecture_review')
    await w.find('[data-testid="osl-acceptance"]').setValue('评审意见已闭环\n风险清单已确认')
    apiMocks.createServiceLink.mockRejectedValueOnce(new OutcomeApiError(
      422, '服务链接入参非法', 'invalid_input', ['executor_domain_required'],
    ))
    await w.find('[data-testid="osl-create"]').trigger('submit')
    await flushPromises()
    expect(w.find('[data-testid="osl-create-problems"]').text()).toContain('executor_domain_required')
    expect(w.find('[data-testid="osl-create"]').exists()).toBe(true) // 失败不收起
    const first = apiMocks.createServiceLink.mock.calls[0]![1]
    expect(first.linkId).toMatch(/^lnk-/)
    apiMocks.createServiceLink.mockResolvedValueOnce({ link: makeLink(), replayed: false })
    await w.find('[data-testid="osl-create"]').trigger('submit')
    await flushPromises()
    expect(apiMocks.createServiceLink).toHaveBeenCalledTimes(2)
    const second = apiMocks.createServiceLink.mock.calls[1]![1]
    expect(second.linkId).toBe(first.linkId)
    expect(second).toMatchObject({
      taskId: 't-1',
      executorDomain: 'ops',
      executorUnitId: 'unit-ops',
      kind: 'architecture_review',
      acceptanceStatements: ['评审意见已闭环', '风险清单已确认'],
      responseDueAt: null,
    })
    expect(apiMocks.fetchServiceLinks).toHaveBeenCalledTimes(2)
    expect(w.find('[data-testid="osl-create"]').exists()).toBe(false)
  })
})

describe('OutcomeServiceLinksSection — 复核/接受/取消', () => {
  it('复核按钮仅 pending/reviewed 显示；点击生成 reviewId 并刷新列表', async () => {
    apiMocks.fetchServiceLinks.mockResolvedValue({
      links: [
        makeLink({ linkId: 'lnk-p', state: 'pending_review' }),
        makeLink({ linkId: 'lnk-r', state: 'reviewed' }),
        makeLink({
          linkId: 'lnk-a', state: 'accepted',
          acceptance: { acceptedBy: 'alice', runId: 'run-1', acceptedAt: 2 },
        }),
        makeLink({
          linkId: 'lnk-c', state: 'cancelled',
          cancellation: { reason: '需求变更，终止该服务关系', cancelledAt: 3, cancelledBy: 'alice' },
        }),
      ],
      sources: makeSources(),
    })
    const w = await mountSection()
    expect(w.find('[data-testid="osl-review-lnk-p"]').exists()).toBe(true)
    expect(w.find('[data-testid="osl-review-lnk-r"]').exists()).toBe(true)
    expect(w.find('[data-testid="osl-review-lnk-a"]').exists()).toBe(false)
    expect(w.find('[data-testid="osl-review-lnk-c"]').exists()).toBe(false)
    await w.find('[data-testid="osl-review-lnk-p"]').trigger('click')
    await flushPromises()
    expect(apiMocks.reviewDelivery).toHaveBeenCalledTimes(1)
    const [outcomeId, linkId, input] = apiMocks.reviewDelivery.mock.calls[0]!
    expect(outcomeId).toBe('oc-1')
    expect(linkId).toBe('lnk-p')
    expect(input.reviewId).toMatch(/^rev-/)
    expect(apiMocks.fetchServiceLinks).toHaveBeenCalledTimes(2)
  })

  it('接受按钮仅 reviewed 且非 stale 显示；客户端不预判 owner（actor=bob 也显示）', async () => {
    apiMocks.fetchServiceLinks.mockResolvedValue({
      links: [
        makeLink({ linkId: 'lnk-ok', state: 'reviewed' }),
        makeLink({ linkId: 'lnk-stale', state: 'reviewed', stale: true }),
        makeLink({ linkId: 'lnk-pending', state: 'pending_review' }),
        makeLink({
          linkId: 'lnk-a', state: 'accepted',
          acceptance: { acceptedBy: 'alice', runId: 'run-1', acceptedAt: 2 },
        }),
      ],
      sources: makeSources(),
    })
    const w = await mountSection('bob')
    expect(w.find('[data-testid="osl-accept-lnk-ok"]').exists()).toBe(true)
    expect(w.find('[data-testid="osl-accept-lnk-stale"]').exists()).toBe(false)
    expect(w.find('[data-testid="osl-accept-lnk-pending"]').exists()).toBe(false)
    expect(w.find('[data-testid="osl-accept-lnk-a"]').exists()).toBe(false)
    await w.find('[data-testid="osl-accept-lnk-ok"]').trigger('click')
    await flushPromises()
    expect(apiMocks.acceptBusiness).toHaveBeenCalledTimes(1)
    const [, linkId, input] = apiMocks.acceptBusiness.mock.calls[0]!
    expect(linkId).toBe('lnk-ok')
    expect(input.acceptanceId).toMatch(/^acc-/)
    expect(apiMocks.fetchServiceLinks).toHaveBeenCalledTimes(2)
  })

  it('取消理由 trim 后 ≥10 字才可点；accepted/cancelled 无取消入口', async () => {
    apiMocks.fetchServiceLinks.mockResolvedValue({
      links: [
        makeLink({ linkId: 'lnk-r', state: 'reviewed' }),
        makeLink({
          linkId: 'lnk-a', state: 'accepted',
          acceptance: { acceptedBy: 'alice', runId: 'run-1', acceptedAt: 2 },
        }),
        makeLink({
          linkId: 'lnk-c', state: 'cancelled',
          cancellation: { reason: '需求变更，终止该服务关系', cancelledAt: 3, cancelledBy: 'alice' },
        }),
      ],
      sources: makeSources(),
    })
    const w = await mountSection()
    expect(w.find('[data-testid="osl-cancel-reason-lnk-a"]').exists()).toBe(false)
    expect(w.find('[data-testid="osl-cancel-lnk-a"]').exists()).toBe(false)
    expect(w.find('[data-testid="osl-cancel-reason-lnk-c"]').exists()).toBe(false)
    expect(w.find('[data-testid="osl-cancel-lnk-c"]').exists()).toBe(false)
    const reasonInput = w.find('[data-testid="osl-cancel-reason-lnk-r"]')
    const cancelButton = w.find('[data-testid="osl-cancel-lnk-r"]')
    expect((cancelButton.element as HTMLButtonElement).disabled).toBe(true)
    await reasonInput.setValue('太短')
    expect((cancelButton.element as HTMLButtonElement).disabled).toBe(true)
    await reasonInput.setValue('交付已由其他团队接手，无需继续')
    expect((cancelButton.element as HTMLButtonElement).disabled).toBe(false)
    await cancelButton.trigger('click')
    await flushPromises()
    expect(apiMocks.cancelLink).toHaveBeenCalledTimes(1)
    const [, linkId, input] = apiMocks.cancelLink.mock.calls[0]!
    expect(linkId).toBe('lnk-r')
    expect(input.reason).toBe('交付已由其他团队接手，无需继续')
    expect(input.cancellationId).toMatch(/^can-/)
    expect(apiMocks.fetchServiceLinks).toHaveBeenCalledTimes(2)
  })

  it('服务端错误在 osl-action-error 逐条显示 problems 与错误码', async () => {
    apiMocks.reviewDelivery.mockRejectedValue(new OutcomeApiError(
      403, '仅责任卡主责任人或复核人可签署专业复核', 'not_responsible_signer',
      ['当前身份 bob 不在执行单元 ops/unit-ops 的责任卡内'],
    ))
    const w = await mountSection('bob')
    await w.find('[data-testid="osl-review-lnk-1"]').trigger('click')
    await flushPromises()
    const err = w.find('[data-testid="osl-action-error"]')
    expect(err.exists()).toBe(true)
    expect(err.text()).toContain('not_responsible_signer')
    expect(err.text()).toContain('当前身份 bob 不在执行单元 ops/unit-ops 的责任卡内')
  })
})
