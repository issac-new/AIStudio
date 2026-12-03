// @vitest-environment jsdom
// 会话摩擦页签接线（Task 8）：EvalView 挂 friction 页签（按钮/Tab 类型/面板挂载），
// i18n 中英 tabs.friction 成对，frictionApi 三方法的 URL 与请求体线格式正确。
// EvalView 挂载形态对齐 eval-view-origin.test.ts（mock 路由/i18n/evalApi，桩化其余面板）。
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const routeQuery = vi.hoisted(() => ({ value: {} as Record<string, string> }))
vi.mock('vue-router', () => ({
  useRoute: () => ({ query: routeQuery.value }),
  useRouter: () => ({ push: vi.fn() }),
}))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ locale: { value: 'zh' } }) }))
vi.mock('@/api/client', () => ({ request: vi.fn(), getApiKey: () => '', getBaseUrlValue: () => '' }))
vi.mock('@/custom/ia2/components/TopicPageLayout.vue', () => ({
  default: { template: '<div><slot name="tabs" /><slot /></div>' },
}))
vi.mock('@/custom/eval/api', () => ({
  evalApi: { listSets: vi.fn(), listRuns: vi.fn() },
}))
vi.mock('@/custom/eval/friction-api', () => ({
  frictionApi: { listSessions: vi.fn(), analyze: vi.fn(), getAnalysis: vi.fn(), discover: vi.fn() },
}))

import EvalView from '@/custom/eval/views/EvalView.vue'
import { evalApi } from '@/custom/eval/api'
import { frictionApi } from '@/custom/eval/friction-api'
import { evalMessages } from '@/custom/eval/i18n'

beforeEach(() => {
  vi.clearAllMocks()
  routeQuery.value = {}
  vi.mocked(evalApi.listSets).mockResolvedValue({ sets: [] } as never)
  vi.mocked(evalApi.listRuns).mockResolvedValue({ runs: [] } as never)
  vi.mocked(frictionApi.listSessions).mockResolvedValue({
    ok: true, available: true, total: 0, rows: [],
  } as never)
})

describe('EvalView friction 页签接线', () => {
  it('源文件含 friction 页签按钮、Tab 联合类型与面板挂载', () => {
    const source = readFileSync(resolve(__dirname, '../views/EvalView.vue'), 'utf8')
    expect(source).toContain(`data-testid="eval-tab-friction"`)
    expect(source).toContain(`<FrictionPanel v-if="tab === 'friction'" />`)
    expect(source).toContain(`import FrictionPanel from '@/custom/eval/components/FrictionPanel.vue'`)
    expect(source).toMatch(/type Tab = [^\n]*'friction'/)
    // 页签次序：friction 在 flywheel 之后、skill-grade 之前
    expect(source.indexOf('eval-tab-flywheel')).toBeLessThan(source.indexOf('eval-tab-friction'))
    expect(source.indexOf('eval-tab-friction')).toBeLessThan(source.indexOf('eval-tab-skill-grade'))
  })

  it('点击页签挂载 FrictionPanel，标签取 zh tabs.friction', async () => {
    const wrapper = mount(EvalView, {
      global: { stubs: { EvalReportPanel: true, EvalOraclePanel: true, EvalAdvicePanel: true, MetricRegistryPanel: true, RedteamPanel: true, HeldOutPanel: true } },
    })
    await flushPromises()
    const btn = wrapper.find('[data-testid="eval-tab-friction"]')
    expect(btn.exists()).toBe(true)
    expect(btn.text()).toBe('会话摩擦')
    await btn.trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="eval-friction"]').exists()).toBe(true)
    // 面板真实发起会话列表读取（studio 缺省源）
    expect(frictionApi.listSessions).toHaveBeenCalledWith({ source: 'studio' })
    wrapper.unmount()
  })

  it('i18n：zh/en tabs.friction 成对且 friction 节键集合一致', () => {
    expect(evalMessages.zh.eval.tabs.friction).toBe('会话摩擦')
    expect(evalMessages.en.eval.tabs.friction).toBe('Session friction')
    expect(Object.keys(evalMessages.zh.eval.friction).sort()).toEqual(Object.keys(evalMessages.en.eval.friction).sort())
  })
})

describe('frictionApi 线格式（真实模块 + mock transport）', () => {
  it('四方法 URL 正确；analyze 把 sessionIds 翻译成 sessions:[{sessionId}] 线格式；discover 带 days 与 profile', async () => {
    const { request } = await import('@/api/client')
    const real = await vi.importActual<typeof import('@/custom/eval/friction-api')>('@/custom/eval/friction-api')
    const record = { analysisId: 'fa-1', status: 'completed' }

    vi.mocked(request).mockResolvedValue({ ok: true, available: true, rows: [] } as never)
    await real.frictionApi.listSessions({ source: 'studio' })
    expect(request).toHaveBeenLastCalledWith('/api/harness/friction/sessions?source=studio', expect.anything())

    await real.frictionApi.listSessions({ source: 'profile', profile: 'p-1' })
    expect(request).toHaveBeenLastCalledWith('/api/harness/friction/sessions?source=profile&profile=p-1', expect.anything())

    vi.mocked(request).mockResolvedValue({ ok: true, ...record } as never)
    await real.frictionApi.analyze({ source: 'studio', profile: null, sessionIds: ['s1', 's2'], confirmModelUse: true })
    expect(request).toHaveBeenLastCalledWith('/api/harness/friction/analyses', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({
        source: 'studio', profile: null,
        sessions: [{ sessionId: 's1' }, { sessionId: 's2' }],
        confirmModelUse: true,
      }),
    }))

    vi.mocked(request).mockResolvedValue({ ok: true, record } as never)
    await real.frictionApi.getAnalysis('fa/9')
    expect(request).toHaveBeenLastCalledWith('/api/harness/friction/analyses/fa%2F9', expect.anything())

    vi.mocked(request).mockResolvedValue({ ok: true, available: true, days: 7, total: 0, scanned: 0, skipped: 0, truncated: false, candidates: [], boundary: '' } as never)
    await real.frictionApi.discover({ source: 'studio', days: 7 })
    expect(request).toHaveBeenLastCalledWith('/api/harness/friction/discover?source=studio&days=7', expect.anything())
    await real.frictionApi.discover({ source: 'profile', profile: 'p-1' })
    expect(request).toHaveBeenLastCalledWith('/api/harness/friction/discover?source=profile&profile=p-1', expect.anything())
  })

  it('transport 抛错时 code/analysisId 透传给调用方', async () => {
    const { request } = await import('@/api/client')
    const real = await vi.importActual<typeof import('@/custom/eval/friction-api')>('@/custom/eval/friction-api')
    vi.mocked(request).mockRejectedValue(
      Object.assign(new Error('独立复核未通过'), { status: 422, code: 'review_rejected', analysisId: 'fa-9' }),
    )
    await expect(real.frictionApi.analyze({ source: 'studio', profile: null, sessionIds: ['s1'], confirmModelUse: true }))
      .rejects.toMatchObject({ code: 'review_rejected', analysisId: 'fa-9' })
  })
})
