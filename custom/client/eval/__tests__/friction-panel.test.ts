// @vitest-environment jsdom
// 会话摩擦面板（Task 8）：选会话 → 授权确认 → 运行分析 → 双轴计数与产物呈现。
// 纪律：未勾授权不调 API（fail-closed）；unavailable 如实降级不冒充 0 会话；
// review_rejected 拒绝原因与 analysisId 可见且不打断页面；三形态产物（knowledge/
// proposal/manual）逐字段消费 DTO，客户端不重推导分类。
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

// locale 用可变 hoisted 状态：英文用例切 'en' 后再挂载（flywheel-panel 同款 mock 形态）
const i18nState = vi.hoisted(() => ({ locale: 'zh' }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ locale: { get value() { return i18nState.locale } } }) }))
vi.mock('@/custom/eval/friction-api', () => ({
  frictionApi: { listSessions: vi.fn(), analyze: vi.fn(), getAnalysis: vi.fn() },
}))

import FrictionPanel from '@/custom/eval/components/FrictionPanel.vue'
import { frictionApi } from '@/custom/eval/friction-api'
import type { FrictionSessionsOkDto, FrictionAnalysisRecordDto } from '@/custom/eval/friction-api'
import { evalMessages } from '@/custom/eval/i18n'

const sessionReport: FrictionSessionsOkDto = {
  ok: true,
  available: true,
  total: 2,
  rows: [
    { sessionId: 's1', title: '修下拉框回归', messageCount: 12 },
    { sessionId: 's2', title: '导出报表会话', messageCount: 5 },
  ],
  modelDisclosure: {
    generator: { baseUrl: 'https://gen.example.com/v1', model: 'glm-gen' },
    reviewer: { baseUrl: 'https://rev.example.com/v1', model: 'glm-review' },
  },
}

const analysisResult: FrictionAnalysisRecordDto = {
  analysisId: 'fa-1',
  status: 'completed',
  createdAt: 1,
  actorId: 'u1',
  source: 'studio',
  profile: null,
  sessionCount: 1,
  turnCount: 3,
  stats: { duplicateEvents: 0, noiseRows: 0, crossSessionRows: 0 },
  interventionCounts: { correction: 1, supplementation: 0, progression: 0, none: 2, unclassified: 0 },
  layerCounts: { context: 1, tool_capability: 0, workflow: 0, project_memory: 0, evaluation_observability: 0, constraint_recovery: 0, unclassified: 0 },
  findings: { assessmentCount: 3, candidateCount: 1, promotedCount: 1, approvedCount: 1, reviewRejectedCount: 0, reviewUnknownCount: 0, draftCount: 0 },
  outputs: [
    { kind: 'knowledge', action: 'fresh', created: true, pathOrProposalId: 'kb-1', reasons: ['知识候选已写入（status: CANDIDATE）'] },
    { kind: 'system_prompt', action: 'proposal', created: true, pathOrProposalId: 'fp-7', reasons: ['SOUL 附加变体补丁'] },
  ],
  generator: { baseUrl: 'https://gen.example.com/v1', model: 'glm-gen' },
  reviewer: { baseUrl: 'https://rev.example.com/v1', model: 'glm-review' },
  rejectedCount: 0,
  reviewStatus: 'approved',
}

// RouterLink 桩：保留 to prop 并序列化进 DOM（断言 {name,query} 跳转目标用）
const routerLinkStub = {
  name: 'RouterLink',
  props: ['to'],
  template: '<a class="router-link-stub" :data-to="JSON.stringify(to)"><slot /></a>',
}
function mountPanel() {
  return mount(FrictionPanel, { global: { stubs: { RouterLink: routerLinkStub } } })
}

beforeEach(() => {
  i18nState.locale = 'zh'
  vi.clearAllMocks()
  vi.mocked(frictionApi.listSessions).mockResolvedValue(sessionReport as never)
})

describe('FrictionPanel 主链路', () => {
  it('选择会话后必须确认模型，结果双轴与产物真实呈现', async () => {
    vi.mocked(frictionApi.analyze).mockResolvedValue(analysisResult as never)
    const wrapper = mountPanel()
    await flushPromises()
    await wrapper.find('[data-testid="eval-friction-session-s1"]').setValue(true)
    await wrapper.find('[data-testid="eval-friction-run"]').trigger('click')
    expect(frictionApi.analyze).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="eval-friction-consent-error"]').exists()).toBe(true)
    await wrapper.find('[data-testid="eval-friction-consent"]').setValue(true)
    await wrapper.find('[data-testid="eval-friction-run"]').trigger('click')
    await flushPromises()
    expect(frictionApi.analyze).toHaveBeenCalledWith({
      source: 'studio', profile: null, sessionIds: ['s1'], confirmModelUse: true,
    })
    expect(wrapper.find('[data-testid="eval-friction-intervention-correction"]').text()).toContain('1')
    expect(wrapper.find('[data-testid="eval-friction-layer-context"]').text()).toContain('1')
    expect(wrapper.find('[data-testid="eval-friction-output-kb-1"]').text()).toContain('CANDIDATE')
  })

  it('零计数键不渲染，unclassified 零值仍保留且只出现一次', async () => {
    vi.mocked(frictionApi.analyze).mockResolvedValue(analysisResult as never)
    const wrapper = mountPanel()
    await flushPromises()
    await wrapper.find('[data-testid="eval-friction-session-s1"]').setValue(true)
    await wrapper.find('[data-testid="eval-friction-consent"]').setValue(true)
    await wrapper.find('[data-testid="eval-friction-run"]').trigger('click')
    await flushPromises()
    // 有计数的键才渲染（supplementation/progression 均为 0）
    expect(wrapper.find('[data-testid="eval-friction-intervention-supplementation"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="eval-friction-layer-tool_capability"]').exists()).toBe(false)
    // unclassified 双轴零值都不隐藏，且各只计一次
    expect(wrapper.findAll('[data-testid="eval-friction-intervention-unclassified"]')).toHaveLength(1)
    expect(wrapper.findAll('[data-testid="eval-friction-layer-unclassified"]')).toHaveLength(1)
  })

  it('模型主机与名称在授权前可见', async () => {
    const wrapper = mountPanel()
    await flushPromises()
    const models = wrapper.find('[data-testid="eval-friction-models"]')
    expect(models.exists()).toBe(true)
    expect(models.text()).toContain('glm-gen')
    expect(models.text()).toContain('gen.example.com')
    expect(models.text()).toContain('glm-review')
    // 未勾授权（授权前）即可见——不存在任何「先授权才披露」的门
    expect(wrapper.find('[data-testid="eval-friction-consent"]').element.checked).toBe(false)
  })

  it('服务端未随列表披露模型时显示配置提示文案，不显示空白冒充', async () => {
    vi.mocked(frictionApi.listSessions).mockResolvedValue({ ok: true, available: true, total: 2, rows: sessionReport.rows } as never)
    const wrapper = mountPanel()
    await flushPromises()
    const models = wrapper.find('[data-testid="eval-friction-models"]')
    expect(models.text()).toContain('friction 配置')
    expect(models.text()).not.toContain('（—）')
  })

  it('profile 源：输入 profile 名后加载该源会话，analyze 收到 profile 值', async () => {
    vi.mocked(frictionApi.analyze).mockResolvedValue(analysisResult as never)
    const wrapper = mountPanel()
    await flushPromises()
    await wrapper.find('[data-testid="eval-friction-source"]').setValue('profile')
    expect(wrapper.find('[data-testid="eval-friction-profile"]').exists()).toBe(true)
    await wrapper.find('[data-testid="eval-friction-profile"]').setValue('p1')
    await flushPromises()
    expect(frictionApi.listSessions).toHaveBeenCalledWith({ source: 'profile', profile: 'p1' })
    await wrapper.find('[data-testid="eval-friction-session-s1"]').setValue(true)
    await wrapper.find('[data-testid="eval-friction-consent"]').setValue(true)
    await wrapper.find('[data-testid="eval-friction-run"]').trigger('click')
    await flushPromises()
    expect(frictionApi.analyze).toHaveBeenCalledWith({
      source: 'profile', profile: 'p1', sessionIds: ['s1'], confirmModelUse: true,
    })
  })

  it('会话源缺席显示 unavailable 文案与 note，不冒充 0 会话列表', async () => {
    vi.mocked(frictionApi.listSessions).mockResolvedValue({ ok: true, available: false, note: 'studio_db_missing' } as never)
    const wrapper = mountPanel()
    await flushPromises()
    expect(wrapper.find('[data-testid="eval-friction-unavailable"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="eval-friction-unavailable"]').text()).toContain('studio_db_missing')
    expect(wrapper.find('[data-testid="eval-friction-session-s1"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('无可分析会话')
  })

  it('review_rejected（422）：拒绝原因与 analysisId 可见，页面不被打断', async () => {
    vi.mocked(frictionApi.analyze).mockRejectedValue(
      Object.assign(new Error('独立复核未通过，未产生任何写入或提案'), { status: 422, code: 'review_rejected', analysisId: 'fa-9' }),
    )
    const wrapper = mountPanel()
    await flushPromises()
    await wrapper.find('[data-testid="eval-friction-session-s1"]').setValue(true)
    await wrapper.find('[data-testid="eval-friction-consent"]').setValue(true)
    await wrapper.find('[data-testid="eval-friction-run"]').trigger('click')
    await flushPromises()
    const err = wrapper.find('[data-testid="eval-friction-error"]')
    expect(err.exists()).toBe(true)
    expect(err.text()).toContain('独立复核未通过')
    expect(err.text()).toContain('fa-9')
    // 页面仍可继续操作（错误不打断交互面）
    expect(wrapper.find('[data-testid="eval-friction-run"]').exists()).toBe(true)
  })

  it('请求失败可见且不伪造结果；结果区不出现', async () => {
    vi.mocked(frictionApi.analyze).mockRejectedValue(new Error('模型通道不可达'))
    const wrapper = mountPanel()
    await flushPromises()
    await wrapper.find('[data-testid="eval-friction-session-s1"]').setValue(true)
    await wrapper.find('[data-testid="eval-friction-consent"]').setValue(true)
    await wrapper.find('[data-testid="eval-friction-run"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="eval-friction-error"]').text()).toContain('模型通道不可达')
    expect(wrapper.find('[data-testid="eval-friction-interventions"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="eval-friction-outputs"]').exists()).toBe(false)
  })

  it('产物三形态：knowledge 路径含 CANDIDATE / proposal 链接改进实验 / manual 显示 reasons', async () => {
    vi.mocked(frictionApi.analyze).mockResolvedValue({
      ...analysisResult,
      outputs: [
        { kind: 'knowledge', action: 'fresh', created: true, pathOrProposalId: 'candidate/auto/KB-CANDIDATE-FRICTION-001.md', reasons: ['去重判定 fresh'] },
        { kind: 'system_prompt', action: 'proposal', created: true, pathOrProposalId: 'fp-11', reasons: ['SOUL 附加变体补丁'] },
        { kind: 'skills', action: 'manual_target_required', created: false, reasons: ['目标技能不存在，需人工落位'] },
      ],
    } as never)
    const wrapper = mountPanel()
    await flushPromises()
    await wrapper.find('[data-testid="eval-friction-session-s1"]').setValue(true)
    await wrapper.find('[data-testid="eval-friction-consent"]').setValue(true)
    await wrapper.find('[data-testid="eval-friction-run"]').trigger('click')
    await flushPromises()

    const kb = wrapper.find('[data-testid="eval-friction-output-candidate/auto/KB-CANDIDATE-FRICTION-001.md"]')
    expect(kb.exists()).toBe(true)
    expect(kb.text()).toContain('CANDIDATE')
    expect(kb.text()).toContain('fresh')

    const proposal = wrapper.find('[data-testid="eval-friction-output-fp-11"]')
    expect(proposal.exists()).toBe(true)
    expect(proposal.text()).toContain('fp-11')
    const link = proposal.findComponent({ name: 'RouterLink' })
    expect(link.props('to')).toEqual({ name: 'ia2.stage6', query: { tab: 'improve', proposal: 'fp-11' } })
    expect(link.text()).toContain('改进实验')

    const manual = wrapper.find('[data-testid="eval-friction-output-manual_target_required"]')
    expect(manual.exists()).toBe(true)
    expect(manual.text()).toContain('目标技能不存在')
  })

  it('英文 locale：tabs.friction 与面板键无中文残留', async () => {
    const cjk = /[\u4e00-\u9fff]/
    // 模块级扫描：en 的 tabs.friction 与 friction 节零 CJK；zh friction 节必须存在中文（对照）
    expect(cjk.test(evalMessages.en.eval.tabs.friction)).toBe(false)
    expect(cjk.test(JSON.stringify(evalMessages.en.eval.friction))).toBe(false)
    expect(evalMessages.en.eval.tabs.friction).toBe('Session friction')
    expect(cjk.test(JSON.stringify(evalMessages.zh.eval.friction))).toBe(true)

    i18nState.locale = 'en'
    const wrapper = mountPanel()
    await flushPromises()
    expect(wrapper.find('[data-testid="eval-friction-run"]').text()).toBe('Run analysis')
    expect(cjk.test(wrapper.find('[data-testid="eval-friction-run"]').text())).toBe(false)
    // 授权文案在包裹 label 上（testid 在 input 上）；models 披露行取整行节点
    const consentLabel = wrapper.find('[data-testid="eval-friction-consent"]').element.closest('label')
    expect(consentLabel).not.toBeNull()
    expect(cjk.test(consentLabel?.textContent ?? '')).toBe(false)
    expect(wrapper.find('.eval-friction__models').text()).toContain('Model disclosure')
  })
})
