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
  frictionApi: { listSessions: vi.fn(), analyze: vi.fn(), getAnalysis: vi.fn(), discover: vi.fn() },
}))

import FrictionPanel from '@/custom/eval/components/FrictionPanel.vue'
import { frictionApi } from '@/custom/eval/friction-api'
import type { FrictionDiscoverOkDto, FrictionSessionsOkDto, FrictionAnalysisRecordDto } from '@/custom/eval/friction-api'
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

// 出站文案归一（2026-12-02 挂账清偿）：action 是固定词表，客户端按 locale 本地化；
// reason 是自由事实串保留服务端原文作次要详情（前缀微标签 reasonHint）；
// 会话 title 等用户数据保持原样是有意口径，不翻译。
describe('FrictionPanel 出站文案归一（action 词表本地化）', () => {
  /** 跑一次分析并渲染产物区，返回 wrapper。 */
  const runWithOutputs = async (outputs: FrictionAnalysisRecordDto['outputs']) => {
    vi.mocked(frictionApi.analyze).mockResolvedValue({ ...analysisResult, outputs } as never)
    const wrapper = mountPanel()
    await flushPromises()
    await wrapper.find('[data-testid="eval-friction-session-s1"]').setValue(true)
    await wrapper.find('[data-testid="eval-friction-consent"]').setValue(true)
    await wrapper.find('[data-testid="eval-friction-run"]').trigger('click')
    await flushPromises()
    return wrapper
  }
  const actionText = (wrapper: ReturnType<typeof mount>, key: string) =>
    wrapper.find(`[data-testid="eval-friction-output-${key}"] .eval-friction__output-action`).text()

  it('zh locale：action=fresh 显示「新增写入」；en locale 显示英文案', async () => {
    const zh = await runWithOutputs(analysisResult.outputs)
    expect(actionText(zh, 'kb-1')).toBe('新增写入')
    expect(actionText(zh, 'fp-7')).toBe('已生成改进提案')
    zh.unmount()

    i18nState.locale = 'en'
    const en = await runWithOutputs(analysisResult.outputs)
    expect(actionText(en, 'kb-1')).toBe('Newly written')
    expect(actionText(en, 'fp-7')).toBe('Improvement proposal created')
    en.unmount()
    i18nState.locale = 'zh'
  })

  it('未知 action 值原样回显不炸（?? action 兜底）', async () => {
    const wrapper = await runWithOutputs([
      { kind: 'knowledge', action: 'weird_action', created: false, reasons: ['未知词表值'] },
    ])
    expect(actionText(wrapper, 'weird_action')).toBe('weird_action')
    wrapper.unmount()
  })

  it('reason 前缀微标签（事实详情/服务端原文）两种 locale 都出现', async () => {
    const zh = await runWithOutputs(analysisResult.outputs)
    const zhReason = zh.find('[data-testid="eval-friction-output-kb-1"] .eval-friction__reason')
    expect(zhReason.exists()).toBe(true)
    expect(zhReason.text()).toContain('事实详情（服务端原文）')
    expect(zhReason.text()).toContain('知识候选已写入（status: CANDIDATE）')
    zh.unmount()

    i18nState.locale = 'en'
    const en = await runWithOutputs(analysisResult.outputs)
    const enReason = en.find('[data-testid="eval-friction-output-kb-1"] .eval-friction__reason')
    expect(enReason.exists()).toBe(true)
    expect(enReason.text()).toContain('Fact detail (server-side)')
    en.unmount()
    i18nState.locale = 'zh'
  })

  it('en 与 zh 的 friction.actions 键集一致（词表成对守门）', () => {
    expect(Object.keys(evalMessages.zh.eval.friction.actions).sort())
      .toEqual(Object.keys(evalMessages.en.eval.friction.actions).sort())
    // 词表覆盖服务端 action 全值域（service.ts 赋值点枚举：去重四档+评审三态+提案三态）
    for (const key of ['fresh', 'duplicate', 'review', 'migrate', 'proposal', 'manual_target_required', 'new_skill_draft', 'review_rejected', 'review_unknown', 'draft']) {
      expect(evalMessages.zh.eval.friction.actions[key]).toBeTruthy()
      expect(evalMessages.en.eval.friction.actions[key]).toBeTruthy()
    }
  })
})

describe('FrictionPanel 候选发现（L034 实施批：人触发、只读、只置顶）', () => {
  const discovery: FrictionDiscoverOkDto = {
    ok: true,
    available: true,
    days: 7,
    total: 15,
    scanned: 10,
    skipped: 2,
    truncated: true,
    boundary: '候选发现只按确定性信号置顶，不调模型、不写盘',
    candidates: [
      {
        sessionId: 's2',
        title: '导出报表会话',
        score: 9,
        signals: { turnCount: 1, toolCalls: 3, toolFailures: 3, maxFailureStreak: 3, retryTurns: 0, heavyTurns: 0, highFailureRate: true },
        reasons: ['同一工具连续失败 3 次', '工具失败率 100%（3/3）'],
      },
    ],
  }

  it('不点不发；点击后摘要全取服务端读数（跳过/截断句按需出现），候选带徽标与理由；不自动勾选、不改授权', async () => {
    vi.mocked(frictionApi.discover).mockResolvedValue(discovery)
    const w = mountPanel()
    await flushPromises()
    expect(frictionApi.discover).not.toHaveBeenCalled()
    expect(w.find('[data-testid="eval-friction-discover-summary"]').exists()).toBe(false)

    await w.find('[data-testid="eval-friction-discover"]').trigger('click')
    await flushPromises()
    expect(frictionApi.discover).toHaveBeenCalledWith({ source: 'studio', days: 7 })
    const summary = w.find('[data-testid="eval-friction-discover-summary"]').text()
    expect(summary).toContain('最近 7 天共 15 个会话，已扫描 10 个')
    expect(summary).toContain('跳过 2 个过长会话')
    expect(summary).toContain('只扫描了最近 12 个')
    expect(summary).toContain('可疑 1 个')
    const cand = w.find('[data-testid="eval-friction-candidate-s2"]')
    expect(cand.exists()).toBe(true)
    expect(cand.text()).toContain('可疑，9 分')
    expect(cand.text()).toContain('同一工具连续失败 3 次')
    // 只置顶不替人决定：候选未自动进已选，授权框未动
    expect((w.find('[data-testid="eval-friction-session-s2"]').element as HTMLInputElement).checked).toBe(false)
    expect((w.find('[data-testid="eval-friction-consent"]').element as HTMLInputElement).checked).toBe(false)
    expect(frictionApi.analyze).not.toHaveBeenCalled()
  })

  it('一键勾选把候选并入已选（不替换已勾的会话）', async () => {
    vi.mocked(frictionApi.discover).mockResolvedValue(discovery)
    const w = mountPanel()
    await flushPromises()
    await w.find('[data-testid="eval-friction-session-s1"]').setValue(true)
    await w.find('[data-testid="eval-friction-discover"]').trigger('click')
    await flushPromises()
    await w.find('[data-testid="eval-friction-select-candidates"]').trigger('click')
    expect((w.find('[data-testid="eval-friction-session-s1"]').element as HTMLInputElement).checked).toBe(true)
    expect((w.find('[data-testid="eval-friction-session-s2"]').element as HTMLInputElement).checked).toBe(true)
  })

  it('零候选 → 未命中文案，不出现一键勾选；零跳过零截断 → 摘要不出对应句', async () => {
    vi.mocked(frictionApi.discover).mockResolvedValue({ ...discovery, total: 3, scanned: 3, skipped: 0, truncated: false, candidates: [] })
    const w = mountPanel()
    await flushPromises()
    await w.find('[data-testid="eval-friction-discover"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="eval-friction-discover-empty"]').text()).toBe('没有命中信号的会话')
    expect(w.find('[data-testid="eval-friction-select-candidates"]').exists()).toBe(false)
    const summary = w.find('[data-testid="eval-friction-discover-summary"]').text()
    expect(summary).toBe('最近 7 天共 3 个会话，已扫描 3 个；可疑 0 个')
  })

  it('源缺席 available:false → 降级文案带 note，不冒充 0 候选', async () => {
    vi.mocked(frictionApi.discover).mockResolvedValue({ available: false, note: 'studio_db_missing' })
    const w = mountPanel()
    await flushPromises()
    await w.find('[data-testid="eval-friction-discover"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="eval-friction-discover-error"]').text()).toBe('会话源不可用：studio_db_missing')
    expect(w.find('[data-testid="eval-friction-discover-empty"]').exists()).toBe(false)
  })

  it('请求失败可见且不伪造候选', async () => {
    vi.mocked(frictionApi.discover).mockRejectedValue(Object.assign(new Error('network down'), { status: 500 }))
    const w = mountPanel()
    await flushPromises()
    await w.find('[data-testid="eval-friction-discover"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="eval-friction-discover-error"]').text()).toBe('network down')
    expect(w.find('[data-testid="eval-friction-candidates"]').exists()).toBe(false)
  })

  it('英文 locale：候选发现相关文案无中文残留（服务端 reasons 原样除外）', async () => {
    i18nState.locale = 'en'
    vi.mocked(frictionApi.discover).mockResolvedValue(discovery)
    const w = mountPanel()
    await flushPromises()
    await w.find('[data-testid="eval-friction-discover"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="eval-friction-discover"]').text()).toBe('Find suspicious sessions')
    expect(w.find('[data-testid="eval-friction-discover-summary"]').text()).toBe('15 sessions in the last 7 days, 10 scanned; 2 oversized sessions skipped; Only the most recent 12 were scanned; narrow the window to see all; 1 suspicious')
    expect(w.find('[data-testid="eval-friction-candidate-s2"] .eval-friction__badge').text()).toBe('suspicious, score 9')
    expect(w.find('[data-testid="eval-friction-select-candidates"]').text()).toBe('Select suspicious sessions')
  })
})
