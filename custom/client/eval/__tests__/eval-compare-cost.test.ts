// @vitest-environment jsdom
// A/B 成本差与经济性结论渲染守门（规格 2026-12-07）。
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const routeQuery = vi.hoisted(() => ({ value: {} as Record<string, string> }))
vi.mock('vue-router', () => ({ useRoute: () => ({ query: routeQuery.value }), useRouter: () => ({ push: vi.fn() }) }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ locale: { value: 'zh' } }) }))
vi.mock('@/api/client', () => ({ request: vi.fn(), getApiKey: () => '', getBaseUrlValue: () => '' }))
vi.mock('@/custom/ia2/components/TopicPageLayout.vue', () => ({ default: { template: '<div><slot name="tabs" /><slot /></div>' } }))
vi.mock('@/custom/eval/api', () => ({ evalApi: { listSets: vi.fn(), listRuns: vi.fn(), compareRuns: vi.fn(), launchRun: vi.fn() } }))

import EvalView from '@/custom/eval/views/EvalView.vue'
import { evalApi } from '@/custom/eval/api'

const set = { id: 'eset-1', name: 'S', track: 'e2e', sealed: false, contentHash: 'a'.repeat(40), revision: 1, createdAt: 1, taskCount: 1, runCount: 2 }
function run(id: string) {
  return {
    id, setId: 'eset-1', target: {}, k: 1, status: 'done', createdAt: 2,
    aggregates: { taskCount: 1, passAt1: 1, passAtK: 1, byLayer: { result: 1, trajectory: null, risk: 'clean', efficiency: { avgTokens: null, avgCostUsd: 1, avgSteps: null, avgDurationMs: null } }, unknownRatio: 0, rubricDrilldownHint: false, riskVeto: false, statisticallyInsufficient: true, judgeOnline: true },
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(evalApi.listSets).mockResolvedValue({ sets: [set] } as never)
  vi.mocked(evalApi.listRuns).mockResolvedValue({ runs: [run('erun-a'), run('erun-b')] } as never)
})

const STUBS = { EvalReportPanel: true, EvalOraclePanel: true, EvalAdvicePanel: true, MetricRegistryPanel: true, RedteamPanel: true, HeldOutPanel: true, FlywheelPanel: true, FrictionPanel: true, SkillGradePanel: true }

describe('A/B 成本差与经济性结论', () => {
  it('lower_cost 渲染成本差与结论', async () => {
    vi.mocked(evalApi.compareRuns).mockResolvedValue({ compare: {
      setId: 'eset-1', base: { runId: 'erun-a', target: {}, createdAt: 1 }, head: { runId: 'erun-b', target: {}, createdAt: 2 },
      perTask: [], deltas: { passAt1: 0, passAtK: 0, unknownRatio: 0, avgTokens: null, avgDurationMs: null, toolHeadAccuracy: null, trajectoryMatchScore: null, avgCostUsd: -0.5 },
      economic: { verdict: 'lower_cost', reasons: [] }, currency: 'CNY',
    } } as never)
    const w = mount(EvalView, { global: { stubs: STUBS } })
    await flushPromises()
    await w.find('[data-testid="eval-tab-runs"]').trigger('click')
    await w.find('[data-testid="eval-compare-base"]').setValue('erun-a')
    await w.find('[data-testid="eval-compare-head"]').setValue('erun-b')
    await w.find('[data-testid="eval-compare-go"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="eval-compare-cost"]').text()).toContain('-0.5')
    expect(w.find('[data-testid="eval-compare-economic"]').text()).toContain('更省')
  })

  it('unavailable 渲染不可比原因，不显示成本结论', async () => {
    vi.mocked(evalApi.compareRuns).mockResolvedValue({ compare: {
      setId: 'eset-1', base: { runId: 'erun-a', target: {}, createdAt: 1 }, head: { runId: 'erun-b', target: {}, createdAt: 2 },
      perTask: [], deltas: { passAt1: 0, passAtK: 0, unknownRatio: 0, avgTokens: null, avgDurationMs: null, toolHeadAccuracy: null, trajectoryMatchScore: null, avgCostUsd: null },
      economic: { verdict: 'unavailable', reasons: ['judgeFingerprint 不一致'] },
    } } as never)
    const w = mount(EvalView, { global: { stubs: STUBS } })
    await flushPromises()
    await w.find('[data-testid="eval-tab-runs"]').trigger('click')
    await w.find('[data-testid="eval-compare-base"]').setValue('erun-a')
    await w.find('[data-testid="eval-compare-head"]').setValue('erun-b')
    await w.find('[data-testid="eval-compare-go"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="eval-compare-economic"]').text()).toContain('judgeFingerprint')
    expect(w.find('[data-testid="eval-compare-cost"]').exists()).toBe(false)
  })
})
