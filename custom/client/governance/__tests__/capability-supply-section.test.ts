// @vitest-environment jsdom
// 能力供需区渲染守门（批二点五 Task 10；2026-12-02 批一 Task 8 增资产证据分区）：
// 指标卡、缺口行、源缺席、未知不渲染成 0；资产源不可用只降级资产区，不拖垮原供需区。
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

const api = vi.hoisted(() => ({
  fetchCapabilitySupplyDemand: vi.fn(),
  fetchCapabilityMetrics: vi.fn(),
  fetchAssetReuseEvidence: vi.fn(),
}))

vi.mock('@/custom/governance/api/capability-pool', () => api)

const baseSources = {
  'capability-ledger': { available: true },
  'capability-graph': { available: false, note: '能力图缺席' },
  'skill-provisioning': { available: true },
  profiles: { available: true },
  'fleet-directory': { available: true },
}

const assetSources = {
  experience: { available: true },
  components: { available: true },
  effects: { available: true },
  adoptions: { available: true },
}

const supplyPayload = {
  ok: true,
  report: {
    generatedAt: 1,
    demandSource: 'skills-fallback',
    rows: [
      {
        tag: 'coding', demand: 2, supplyUnits: 1, supplyAgents: 1, supplySkills: 0, gap: 0,
        distinctBoards: 2, supplyLeadTimeMedianMs: 1500, lastUsedAt: null,
        sources: baseSources, evidenceRefs: ['task:t1'],
      },
    ],
    tagIssues: [],
    sources: baseSources,
    unknowns: [],
  },
}

const metricsPayload = {
  ok: true,
  readings: [
    {
      key: 'measure/capability-supply-lead-time', title: '能力供给时效', value: 1500, unit: 'ms',
      sample: 2, available: true, definition: '中位时长 / 同口径任务数', sources: [],
    },
  ],
}

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset()
  // 默认资产投影为空且四源在位：不干扰既有供需区用例，空态由资产区自身守门。
  api.fetchAssetReuseEvidence.mockResolvedValue({
    ok: true,
    report: { generatedAt: '2026-12-02T00:00:00.000Z', rows: [], sources: assetSources },
  })
})

describe('CapabilitySupplySection', () => {
  it('渲染指标卡/缺口行/源缺席，未知不渲染成 0', async () => {
    api.fetchCapabilityMetrics.mockResolvedValue({
      ok: true,
      readings: [
        {
          key: 'measure/capability-supply-lead-time', title: '能力供给时效', value: 1500, unit: 'ms',
          sample: 2, available: true, definition: '中位时长 / 同口径任务数', sources: [],
        },
        {
          // 0-1 分数 × 100 渲染守门（审查 S3：需求标签跨板覆盖与 autonomy-rate 同约定）
          key: 'measure/capability-demand-board-coverage', title: '需求标签跨板覆盖', value: 0.5, unit: '%',
          sample: 2, available: true, definition: '被 ≥2 板声明为需求的标签数 / 至少被声明一次的标签数', sources: [],
        },
        {
          key: 'measure/human-ai-team-success', title: '人机团队成功率', value: null, unit: '%',
          sample: 0, available: false, gap: '批三 OutcomeTeam/Settlement 未落地', definition: '成功团队数 / 已结算团队数', sources: [],
        },
      ],
    })
    api.fetchCapabilitySupplyDemand.mockResolvedValue({
      ok: true,
      report: {
        generatedAt: 1,
        demandSource: 'skills-fallback',
        rows: [
          {
            tag: 'coding', demand: 2, supplyUnits: 1, supplyAgents: 1, supplySkills: 0, gap: 0,
            distinctBoards: 2, supplyLeadTimeMedianMs: 1500, lastUsedAt: null,
            sources: baseSources, evidenceRefs: ['task:t1'],
          },
          {
            tag: 'missing', demand: 1, supplyUnits: 0, supplyAgents: 0, supplySkills: 0, gap: 1,
            distinctBoards: 1, supplyLeadTimeMedianMs: null, lastUsedAt: null,
            sources: baseSources, evidenceRefs: ['task:t2'],
          },
        ],
        tagIssues: [{ tag: 'Bad Tag', reason: 'illegal' }],
        sources: baseSources,
        unknowns: ['capability-graph: 能力图缺席'],
      },
    })

    const { default: Section } = await import('../components/CapabilitySupplySection.vue')
    const w = mount(Section)
    await flushPromises()

    expect(w.find('[data-testid="capability-supply-section"]').exists()).toBe(true)
    expect(w.find('[data-testid="cp-metrics"]').text()).toContain('1,500 ms')
    expect(w.find('[data-testid="cp-metrics"]').text()).toContain('50.0%')
    expect(w.find('[data-testid="cp-metrics"]').text()).toContain('批三 OutcomeTeam/Settlement 未落地')
    expect(w.find('[data-testid="cp-demand-source"]').text()).toContain('skills 过渡口径')
    expect(w.find('[data-testid="cp-row-missing"]').classes()).toContain('is-gap')
    expect(w.find('[data-testid="cp-table"]').text()).toContain('missing')
    expect(w.find('[data-testid="cp-sources"]').text()).toContain('能力图 未知')
    expect(w.find('[data-testid="cp-source-gaps"]').text()).toContain('能力图缺席')
    expect(w.find('[data-testid="cp-tag-issues"]').text()).toContain('Bad Tag')
    expect(w.find('[data-testid="cp-unknowns"]').text()).toContain('能力图缺席')
  })

  it('空报告显示“暂无需求”，不显示 0 供给', async () => {
    api.fetchCapabilityMetrics.mockResolvedValue({ ok: true, readings: [] })
    api.fetchCapabilitySupplyDemand.mockResolvedValue({
      ok: true,
      report: { generatedAt: 1, rows: [], tagIssues: [], sources: baseSources, unknowns: [] },
    })
    const { default: Section } = await import('../components/CapabilitySupplySection.vue')
    const w = mount(Section)
    await flushPromises()
    expect(w.find('[data-testid="cp-empty"]').text()).toContain('暂无需求')
    expect(w.find('[data-testid="cp-table"]').exists()).toBe(false)
    expect(w.find('[data-testid="cp-asset-empty"]').text()).toContain('暂无经验或组件资产')
  })

  it('渲染资产证据分区：召回/采用/效果与逐源可用性，未知不写成 0', async () => {
    api.fetchCapabilitySupplyDemand.mockResolvedValue(supplyPayload)
    api.fetchCapabilityMetrics.mockResolvedValue(metricsPayload)
    api.fetchAssetReuseEvidence.mockResolvedValue({
      ok: true,
      report: {
        generatedAt: '2026-12-02T00:00:00.000Z',
        rows: [
          {
            assetKind: 'experience', assetId: 'exp-1', eligible: true, recallCount: 2,
            adoptionCount: null, effect: 'improved', evidenceRefs: ['task:t1'], gap: null,
          },
          {
            assetKind: 'component', assetId: 'memory-1', eligible: false, recallCount: null,
            adoptionCount: 3, effect: 'unknown', evidenceRefs: ['proposal:p1'],
            gap: '组件采用后的独立效果对照未建立',
          },
        ],
        sources: {
          experience: { available: true },
          components: { available: true },
          effects: { available: false, note: '没有可读看板库（no_db）' },
          adoptions: { available: false, note: '工作台读取失败：EBUSY' },
        },
      },
    })

    const { default: Section } = await import('../components/CapabilitySupplySection.vue')
    const w = mount(Section)
    await flushPromises()

    expect(w.find('[data-testid="cp-asset-reuse"]').exists()).toBe(true)
    const expRow = w.find('[data-testid="cp-asset-experience-exp-1"]')
    expect(expRow.text()).toContain('召回 2')
    expect(expRow.text()).toContain('采用 未知')
    expect(expRow.text()).toContain('效果 有改善迹象')
    expect(expRow.text()).toContain('满足')

    const componentRow = w.find('[data-testid="cp-asset-component-memory-1"]')
    expect(componentRow.text()).toContain('效果 未知')
    // 采用源不可读时 eligible=false 只是保守缺省，不构成“未满足”的确定判定
    expect(componentRow.text()).toContain('采用 未知')
    expect(componentRow.text()).toContain('无法判定')

    // 不可用来源必须显式出现并带 note，不隐藏也不渲染成 0
    const sources = w.find('[data-testid="cp-asset-sources"]')
    expect(sources.text()).toContain('效果源 不可用')
    expect(sources.text()).toContain('没有可读看板库（no_db）')
    expect(sources.text()).toContain('采用源 不可用')
    expect(sources.text()).toContain('工作台读取失败：EBUSY')
    expect(w.find('[data-testid="cp-asset-reuse"]').text()).not.toContain('总复用率')
  })

  it('资产来源不可用时合格显示无法判定，不拿 eligible 猜', async () => {
    api.fetchCapabilitySupplyDemand.mockResolvedValue(supplyPayload)
    api.fetchCapabilityMetrics.mockResolvedValue(metricsPayload)
    api.fetchAssetReuseEvidence.mockResolvedValue({
      ok: true,
      report: {
        generatedAt: '2026-12-02T00:00:00.000Z',
        rows: [
          {
            assetKind: 'experience', assetId: 'exp-2', eligible: true, recallCount: null,
            adoptionCount: null, effect: 'unknown', evidenceRefs: [], gap: '效果源不可用',
          },
          {
            assetKind: 'component', assetId: 'comp-2', eligible: true, recallCount: null,
            adoptionCount: 3, effect: 'unknown', evidenceRefs: [], gap: '组件采用后的独立效果对照未建立',
          },
          {
            assetKind: 'component', assetId: 'comp-3', eligible: false, recallCount: null,
            adoptionCount: 0, effect: 'unknown', evidenceRefs: [], gap: '组件采用后的独立效果对照未建立',
          },
        ],
        sources: {
          experience: { available: false, note: '经验库读取失败：EACCES' },
          components: { available: false, note: '组件库读取失败：EACCES' },
          effects: { available: true },
          adoptions: { available: true },
        },
      },
    })

    const { default: Section } = await import('../components/CapabilitySupplySection.vue')
    const w = mount(Section)
    await flushPromises()

    const expRow = w.find('[data-testid="cp-asset-experience-exp-2"]')
    expect(expRow.text()).toContain('无法判定')
    expect(expRow.text()).toContain('召回 未知')
    expect(w.find('[data-testid="cp-asset-component-comp-2"]').text()).toContain('无法判定')
    // 组件源不可读时，eligible 无论真假都不可采信
    expect(w.find('[data-testid="cp-asset-component-comp-3"]').text()).toContain('无法判定')
    // 来源不可用时不冒充空资产：来源缺口照常显示，不给“暂无”结论
    expect(w.find('[data-testid="cp-asset-sources"]').text()).toContain('经验库读取失败：EACCES')
    expect(w.find('[data-testid="cp-asset-empty"]').exists()).toBe(false)
  })

  it('组件与采用源均可用、效果源缺席时仍按 eligible 判满足/未满足', async () => {
    api.fetchCapabilitySupplyDemand.mockResolvedValue(supplyPayload)
    api.fetchCapabilityMetrics.mockResolvedValue(metricsPayload)
    api.fetchAssetReuseEvidence.mockResolvedValue({
      ok: true,
      report: {
        generatedAt: '2026-12-02T00:00:00.000Z',
        rows: [
          {
            assetKind: 'component', assetId: 'comp-ok', eligible: true, recallCount: null,
            adoptionCount: 1, effect: 'unknown', evidenceRefs: [], gap: '组件采用后的独立效果对照未建立',
          },
          {
            assetKind: 'component', assetId: 'comp-bad', eligible: false, recallCount: null,
            adoptionCount: 0, effect: 'unknown', evidenceRefs: [], gap: '组件采用后的独立效果对照未建立',
          },
        ],
        sources: {
          experience: { available: true },
          components: { available: true },
          effects: { available: false, note: '没有可读看板库（no_db）' },
          adoptions: { available: true },
        },
      },
    })

    const { default: Section } = await import('../components/CapabilitySupplySection.vue')
    const w = mount(Section)
    await flushPromises()

    expect(w.find('[data-testid="cp-asset-component-comp-ok"]').text()).toContain('满足')
    expect(w.find('[data-testid="cp-asset-component-comp-ok"]').text()).not.toContain('无法判定')
    expect(w.find('[data-testid="cp-asset-component-comp-bad"]').text()).toContain('未满足')
    expect(w.find('[data-testid="cp-asset-component-comp-bad"]').text()).not.toContain('无法判定')
  })

  it('经验合格只由经验源决定，不受采用源与效果源缺席影响', async () => {
    api.fetchCapabilitySupplyDemand.mockResolvedValue(supplyPayload)
    api.fetchCapabilityMetrics.mockResolvedValue(metricsPayload)
    api.fetchAssetReuseEvidence.mockResolvedValue({
      ok: true,
      report: {
        generatedAt: '2026-12-02T00:00:00.000Z',
        rows: [
          {
            assetKind: 'experience', assetId: 'exp-ok', eligible: true, recallCount: 1,
            adoptionCount: null, effect: 'improved', evidenceRefs: [], gap: '效果源不可用',
          },
          {
            assetKind: 'experience', assetId: 'exp-bad', eligible: false, recallCount: 0,
            adoptionCount: null, effect: 'unknown', evidenceRefs: [], gap: '效果源不可用',
          },
        ],
        sources: {
          experience: { available: true },
          components: { available: true },
          effects: { available: false, note: '没有可读看板库（no_db）' },
          adoptions: { available: false, note: '工作台读取失败：EBUSY' },
        },
      },
    })

    const { default: Section } = await import('../components/CapabilitySupplySection.vue')
    const w = mount(Section)
    await flushPromises()

    expect(w.find('[data-testid="cp-asset-experience-exp-ok"]').text()).toContain('满足')
    expect(w.find('[data-testid="cp-asset-experience-exp-bad"]').text()).toContain('未满足')
    // 效果源缺席只影响效果列，不改合格判定
    expect(w.find('[data-testid="cp-asset-experience-exp-bad"]').text()).toContain('效果 未知')
  })

  it('资产接口失败时原供需表与指标卡照常渲染，资产区单独报错', async () => {
    api.fetchCapabilitySupplyDemand.mockResolvedValue(supplyPayload)
    api.fetchCapabilityMetrics.mockResolvedValue(metricsPayload)
    api.fetchAssetReuseEvidence.mockRejectedValue(new Error('asset endpoint down'))

    const { default: Section } = await import('../components/CapabilitySupplySection.vue')
    const w = mount(Section)
    await flushPromises()

    expect(w.find('[data-testid="cp-metrics"]').text()).toContain('1,500 ms')
    expect(w.find('[data-testid="cp-table"]').text()).toContain('coding')
    expect(w.find('[data-testid="cp-error"]').exists()).toBe(false)
    expect(w.find('[data-testid="cp-asset-reuse"]').exists()).toBe(true)
    expect(w.find('[data-testid="cp-asset-error"]').text()).toContain('资产证据读取失败：asset endpoint down')
    expect(w.find('[data-testid="cp-asset-reuse"]').text()).not.toContain('暂无经验或组件资产')
  })
})
