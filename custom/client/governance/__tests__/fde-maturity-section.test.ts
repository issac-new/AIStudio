// FDE 内部自评面板守门（批三 Task 4，2026-12-02）。
// 覆盖：五域 18 项逐行证据输入与载荷组装（换行/逗号切分、trim、去空）、
// 等级 null 与 1-5、服务端 422 problems 逐条显示、提交成功刷新 latest/history、
// 门关整段不渲染、反目标文案（无总分/排名/徽章/认证等级）、历史空态与两条记录。
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'

vi.mock('@/custom/governance/api/fde-maturity', () => {
  class FdeSelfAssessmentDisabledError extends Error {
    readonly code = 'fde_self_assessment_disabled'
    constructor() {
      super('FDE 内部自评未启用（需 FDE_SELF_ASSESSMENT=1）')
      this.name = 'FdeSelfAssessmentDisabledError'
    }
  }
  class ApiError extends Error {
    readonly status: number
    readonly code: string | null
    readonly problems: string[]
    constructor(message: string, status: number, code: string | null = null, problems: string[] = []) {
      super(message)
      this.name = 'ApiError'
      this.status = status
      this.code = code
      this.problems = problems
    }
  }
  return {
    FdeSelfAssessmentDisabledError,
    ApiError,
    fetchFdeMaturity: vi.fn(),
    fetchFdeAssessments: vi.fn(),
    submitFdeAssessment: vi.fn(),
    newAssessmentId: vi.fn(() => 'fde-mock-0001'),
  }
})

import * as api from '@/custom/governance/api/fde-maturity'

/** 公告版 5 域（顺序与公告框架图一致；DTO 口径 domains=域显示名）。 */
const DOMAINS = ['工程服务能力', '组织人才能力', '资产工具能力', '治理保障能力', '客户服务运营']

/** 公告版 18 项（名称逐字；domain 用 DTO 域显示名）。 */
const ITEMS = [
  { key: 'scenario_value', name: '场景识别与价值定义', domain: '工程服务能力' },
  { key: 'process_design', name: '流程重塑与方案设计', domain: '工程服务能力' },
  { key: 'prototype_validation', name: '快速原型与关键验证', domain: '工程服务能力' },
  { key: 'data_semantics', name: '数据治理与语义工程', domain: '工程服务能力' },
  { key: 'capability_integration', name: '能力构建与系统集成', domain: '工程服务能力' },
  { key: 'eval_release', name: '评测验证与交付上线', domain: '工程服务能力' },
  { key: 'org_strategy', name: '组织定位与战略实施', domain: '组织人才能力' },
  { key: 'role_performance', name: '岗位能力与绩效考核', domain: '组织人才能力' },
  { key: 'talent_pipeline', name: '人才规划与梯队建设', domain: '组织人才能力' },
  { key: 'asset_reuse', name: '资产沉淀与能力复用', domain: '资产工具能力' },
  { key: 'dev_toolchain', name: '研发与编排工具链', domain: '资产工具能力' },
  { key: 'env_compat', name: '跨环境兼容与适配', domain: '资产工具能力' },
  { key: 'project_quality', name: '项目管理与质量管控', domain: '治理保障能力' },
  { key: 'resource_cost', name: '资源配置与成本管控', domain: '治理保障能力' },
  { key: 'security_ai_gov', name: '安全合规与AI治理', domain: '治理保障能力' },
  { key: 'customer_ops', name: '客户经营与项目运营', domain: '客户服务运营' },
  { key: 'product_iteration', name: '产品迭代与服务优化', domain: '客户服务运营' },
  { key: 'value_measurement', name: '价值度量与效能分析', domain: '客户服务运营' },
]

const LEVELS = [
  { level: 1, definition: '企业能够针对边界明确的业务问题开展需求探索、方案构建和应用验证，形成可检查的交付结果，交付主要依赖项目成员经验；' },
  { level: 2, definition: '企业将已验证经验转化为可重复执行的方法，交付结果具有基本一致性；' },
  { level: 3, definition: '企业形成组织级、可复用的交付方法和质量控制能力，支持跨团队、跨项目复用；' },
  { level: 4, definition: '企业能够基于交付和运行数据解释不同业务条件下的效果差异，实施差异化配置与精细化运营；' },
  { level: 5, definition: '企业将智能化技术、行业知识与工程实践融合，形成经实际应用验证、可被外部组织持续采用的新型交付模式。' },
]

const CATALOG = {
  domains: DOMAINS,
  items: ITEMS,
  levels: LEVELS,
  sourceRevision: 'announcement-2026-12-01',
}

function makeAssessment(overrides: Record<string, unknown> = {}) {
  return {
    assessmentId: 'fde-1',
    kind: 'fde_self_assessment' as const,
    sourceRevision: 'announcement-2026-12-01',
    itemEvidence: ITEMS.map((item, index) => ({
      itemKey: item.key,
      refs: [`task:t-${index}`],
      availability: index === 0 ? 'missing' : index === 1 ? 'unavailable' : 'available',
      ...(index === 1 ? { detail: 'eval_ledger_corrupt' } : {}),
    })),
    claimedLevel: 2,
    rationale: '依据各项任务与证据账逐项核对后申报，证据与等级对应关系已写在理由里。',
    signedBy: 'person-1',
    signedAt: 1700000000000,
    source: 'human-entry' as const,
    ...overrides,
  }
}

const i18n = createI18n({ legacy: false, locale: 'zh-CN', messages: {} })

async function mountSection() {
  const mod = await import('@/custom/governance/components/FdeMaturitySection.vue')
  return mount(mod.default, { global: { plugins: [i18n] } })
}

/** 填满 18 行（默认每项一条可解析引用）。 */
async function fillAllRefs(w: Awaited<ReturnType<typeof mountSection>>): Promise<void> {
  for (const item of ITEMS) {
    await w.find(`[data-testid="fde-item-${item.key}"] textarea`).setValue(`task:${item.key}`)
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(api.fetchFdeMaturity).mockResolvedValue({ catalog: CATALOG, latest: null })
  vi.mocked(api.fetchFdeAssessments).mockResolvedValue([])
  vi.mocked(api.submitFdeAssessment).mockResolvedValue({
    assessment: makeAssessment(),
    replayed: false,
  })
})

describe('FDE 证据自评面板', () => {
  it('五域 18 行全部渲染，等级下拉含「不申报」+ L1-L5 共 6 个选项', async () => {
    const w = await mountSection()
    await flushPromises()

    expect(w.find('[data-testid="fde-maturity"]').exists()).toBe(true)
    expect(w.findAll('[data-testid="fde-domain"]')).toHaveLength(5)
    expect(w.findAll('[data-testid^="fde-item-"]')).toHaveLength(18)
    for (const item of ITEMS) {
      expect(w.find(`[data-testid="fde-item-${item.key}"]`).exists(), item.key).toBe(true)
    }
    const options = w.find('[data-testid="fde-level-select"]').findAll('option')
    expect(options).toHaveLength(6)
    expect(options[0].text()).toContain('不申报')
    expect(options.map((o) => o.text())).toEqual(
      expect.arrayContaining(['L1', 'L2', 'L3', 'L4', 'L5']),
    )
  })

  it('提交载荷：18 项 itemEvidence，refs 按换行/逗号切分、trim、去空；不申报时 claimedLevel=null', async () => {
    const w = await mountSection()
    await flushPromises()

    // 首项混用换行/逗号并夹空行与空白；其余项各一条。
    await w.find('[data-testid="fde-item-scenario_value"] textarea').setValue(
      'task:t-1\noutcome:o-1, eval:e-1\n\n  task:t-2 ,  ',
    )
    for (const item of ITEMS.slice(1)) {
      await w.find(`[data-testid="fde-item-${item.key}"] textarea`).setValue(`task:${item.key}`)
    }
    await w.find('[data-testid="fde-rationale"]').setValue('依'.repeat(60))
    await w.find('[data-testid="fde-submit"]').trigger('click')
    await flushPromises()

    expect(api.submitFdeAssessment).toHaveBeenCalledTimes(1)
    const payload = vi.mocked(api.submitFdeAssessment).mock.calls[0][0]
    expect(payload.itemEvidence).toHaveLength(18)
    expect(payload.claimedLevel).toBeNull()
    expect(payload.rationale).toBe('依'.repeat(60))
    expect(payload.assessmentId).toBe('fde-mock-0001')
    expect(payload.itemEvidence[0]).toEqual({
      itemKey: 'scenario_value',
      refs: ['task:t-1', 'outcome:o-1', 'eval:e-1', 'task:t-2'],
    })
    // 18 项各出现一次，顺序与目录一致。
    expect(payload.itemEvidence.map((e) => e.itemKey)).toEqual(ITEMS.map((i) => i.key))
  })

  it('申报 1-5 级时 claimedLevel 为数字（L5 用例）', async () => {
    const w = await mountSection()
    await flushPromises()

    await fillAllRefs(w)
    await w.find('[data-testid="fde-level-select"]').setValue('5')
    await w.find('[data-testid="fde-rationale"]').setValue('证'.repeat(50))
    await w.find('[data-testid="fde-submit"]').trigger('click')
    await flushPromises()

    expect(api.submitFdeAssessment).toHaveBeenCalledTimes(1)
    const payload = vi.mocked(api.submitFdeAssessment).mock.calls[0][0]
    expect(payload.claimedLevel).toBe(5)
    expect(payload.itemEvidence).toHaveLength(18)
  })

  it('服务端 422 problems 在 fde-error 里逐条显示', async () => {
    const problems = [
      '能力项 scenario_value 的证据引用无法解析：https://example.com/x',
      'rationale 至少需要 50 个字符（当前 12）',
    ]
    vi.mocked(api.submitFdeAssessment).mockRejectedValueOnce(
      new api.ApiError('自评输入不合法', 422, 'invalid_input', problems),
    )

    const w = await mountSection()
    await flushPromises()

    await fillAllRefs(w)
    await w.find('[data-testid="fde-rationale"]').setValue('理'.repeat(60))
    await w.find('[data-testid="fde-submit"]').trigger('click')
    await flushPromises()

    const error = w.find('[data-testid="fde-error"]')
    expect(error.exists()).toBe(true)
    expect(error.text()).toContain('自评输入不合法')
    for (const p of problems) expect(error.text()).toContain(p)
    expect(error.findAll('li')).toHaveLength(2)
  })

  it('提交成功后再次拉取目录，fde-latest 显示新记录的签署人/等级与三态（不可读带原因码）', async () => {
    const fresh = makeAssessment({
      assessmentId: 'fde-2',
      claimedLevel: 3,
      signedBy: 'person-2',
      signedAt: 1700000100000,
    })
    vi.mocked(api.fetchFdeMaturity)
      .mockReset()
      .mockResolvedValueOnce({ catalog: CATALOG, latest: null })
      .mockResolvedValueOnce({ catalog: CATALOG, latest: fresh })
      .mockResolvedValue({ catalog: CATALOG, latest: fresh })
    vi.mocked(api.fetchFdeAssessments).mockResolvedValue([fresh])
    vi.mocked(api.submitFdeAssessment).mockResolvedValueOnce({ assessment: fresh, replayed: false })

    const w = await mountSection()
    await flushPromises()

    await fillAllRefs(w)
    await w.find('[data-testid="fde-level-select"]').setValue('3')
    await w.find('[data-testid="fde-rationale"]').setValue('据'.repeat(60))
    await w.find('[data-testid="fde-submit"]').trigger('click')
    await flushPromises()

    expect(api.fetchFdeMaturity).toHaveBeenCalledTimes(2)
    const latest = w.find('[data-testid="fde-latest"]')
    expect(latest.exists()).toBe(true)
    expect(latest.text()).toContain('person-2')
    expect(latest.text()).toContain('L3')
    expect(latest.text()).toContain('可用')
    expect(latest.text()).toContain('缺失')
    expect(latest.text()).toContain('不可读')
    expect(latest.text()).toContain('eval_ledger_corrupt')
    // 历史也刷新为最新一条
    expect(w.find('[data-testid="fde-history"]').text()).toContain('person-2')
  })

  it('门关：FdeSelfAssessmentDisabledError → 根节点不存在', async () => {
    vi.mocked(api.fetchFdeMaturity).mockRejectedValue(
      new api.FdeSelfAssessmentDisabledError(),
    )
    vi.mocked(api.fetchFdeAssessments).mockRejectedValue(
      new api.FdeSelfAssessmentDisabledError(),
    )

    const w = await mountSection()
    await flushPromises()

    expect(w.find('[data-testid="fde-maturity"]').exists()).toBe(false)
    expect(w.text()).not.toContain('FDE')
  })

  it('文案含「内部自评，不是官方认证」，且不出现总分/排名/徽章/认证等级', async () => {
    const w = await mountSection()
    await flushPromises()
    const text = w.text()

    expect(text).toContain('内部自评，不是官方认证')
    for (const banned of ['总分', '排名', '徽章', '认证等级']) {
      expect(text, banned).not.toContain(banned)
    }
  })

  it('历史列表渲染两条记录；空列表显示「暂无自评记录」', async () => {
    const rows = [
      makeAssessment({ assessmentId: 'fde-a', signedBy: 'person-a', claimedLevel: 1 }),
      makeAssessment({ assessmentId: 'fde-b', signedBy: 'person-b', claimedLevel: null }),
    ]
    vi.mocked(api.fetchFdeAssessments).mockResolvedValueOnce(rows)

    const w = await mountSection()
    await flushPromises()

    const history = w.find('[data-testid="fde-history"]')
    expect(history.exists()).toBe(true)
    expect(history.findAll('[data-testid^="fde-history-row-"]')).toHaveLength(2)
    expect(history.text()).toContain('person-a')
    expect(history.text()).toContain('person-b')
    expect(history.text()).toContain('不申报')
    expect(history.text()).not.toContain('暂无自评记录')

    // 空态：单独挂载，history 返回空数组。
    vi.mocked(api.fetchFdeAssessments).mockResolvedValueOnce([])
    const w2 = await mountSection()
    await flushPromises()
    expect(w2.find('[data-testid="fde-history"]').text()).toContain('暂无自评记录')
  })
})
