// 代码库 AI 健康度区块守门（2026-12-19 L055）：总分与达标标签、五条维度条、null 分不画条、
// unavailable 不造数、请求失败显示错误；中英新词条成对。
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import { governanceMessages } from '@/custom/governance/i18n'

const api = await import('@/custom/governance/api/harness')

const dims = (over: Partial<Record<string, { score: number | null; passedFiles: number; countedFiles: number }>> = {}) => [
  { id: 'size', weight: 20, score: 89.2, passedFiles: 1525, countedFiles: 1710, ...over.size },
  { id: 'navigable', weight: 20, score: 97.9, passedFiles: 1282, countedFiles: 1309, ...over.navigable },
  { id: 'testProximity', weight: 25, score: 29, passedFiles: 495, countedFiles: 1705, ...over.testProximity },
  { id: 'fanOut', weight: 15, score: 98.3, passedFiles: 1681, countedFiles: 1710, ...over.fanOut },
  { id: 'headerComment', weight: 20, score: 86.2, passedFiles: 1474, countedFiles: 1710, ...over.headerComment },
]

function report(over: Record<string, unknown> = {}) {
  return {
    ok: true,
    report: {
      available: true, scope: 'custom', generatedAt: '2026-12-19T00:00:00.000Z', score: 76.7, baseline: 80, passed: false,
      thresholds: { maxFileLines: 400, maxInternalImportsPerFile: 15 },
      dimensions: dims(),
      anchorValidity: { score: null, note: '没有配置专家骨架，未计算' },
      directories: [{ path: 'qgate/plugin', files: 8, score: 50, weakest: 'testProximity' }, { path: 'client/matrix-chat', files: 75, score: 55.3, weakest: 'testProximity' }],
      weakest: {
        largestFiles: [{ path: 'custom/server/outcome/outcome-controller.ts', language: 'ts', lines: 2703, symbols: 1, internalImports: 0, tested: false, headerComment: true }],
        noSymbolFiles: [{ path: 'custom/client/test/setup.ts', language: 'ts', lines: 98, symbols: 0, internalImports: 0, tested: false, headerComment: false }],
        untestedByDir: [{ path: 'client/ia2/views', sources: 80, untested: 80 }],
      },
      caveats: ['五个维度与阈值是本仓自定；文章只给出 80 分达标基线，未公开维度与算法。'],
      problems: [],
      ...over,
    },
  }
}

vi.mock('@/custom/governance/api/harness', () => ({
  fetchAiRepoHealth: vi.fn(async () => report()),
}))

const i18n = createI18n({ legacy: false, locale: 'zh-CN', messages: {} })

async function mountSection() {
  const { default: AiRepoHealthSection } = await import('@/custom/governance/components/AiRepoHealthSection.vue')
  return mount(AiRepoHealthSection, { global: { plugins: [i18n] } })
}

beforeEach(() => { vi.clearAllMocks() })

describe('AiRepoHealthSection', () => {
  it('渲染总分、基线与达标标签；五条维度条带分数与达标文件数；最弱目录与最弱清单点名到路径', async () => {
    const w = await mountSection()
    await flushPromises()
    expect(w.find('[data-testid="harness-ai-health-score"]').text()).toBe('76.7')
    expect(w.find('[data-testid="harness-ai-health-verdict"]').text()).toBe('未达标')
    expect(w.text()).toContain('基线 80')
    const bars = w.findAll('[data-testid="harness-ai-health-dimension"]')
    expect(bars.map((b) => b.attributes('data-dimension'))).toEqual(['size', 'navigable', 'testProximity', 'fanOut', 'headerComment'])
    expect(bars.map((b) => b.find('.arh__dim-name').text())).toEqual(['体量', '可定位', '测试贴近', '扇出', '头注'])
    expect(bars[0].text()).toContain('89.2')
    expect(bars[0].text()).toContain('1525/1710 个文件达标')
    expect(bars[0].find('.arh__fill').attributes('style')).toContain('width: 89.2%')
    expect(bars[2].find('.arh__fill').classes()).toContain('arh__fill--low')
    expect(w.find('[data-testid="harness-ai-health-dirs"]').text()).toContain('qgate/plugin')
    expect(w.find('[data-testid="harness-ai-health-dirs"]').text()).toContain('测试贴近')
    expect(w.text()).toContain('custom/server/outcome/outcome-controller.ts · 2703')
    expect(w.text()).toContain('custom/client/test/setup.ts · 98')
    expect(w.text()).toContain('client/ia2/views')
    expect(w.text()).toContain('80/80 未测')
    expect(w.text()).toContain('没有配置专家骨架，未计算')
  })

  it('维度分为 null 时显示无文件可计且不画条；总分为 null 不显示 0 分', async () => {
    vi.mocked(api.fetchAiRepoHealth).mockResolvedValueOnce(report({ dimensions: dims({ navigable: { score: null, passedFiles: 0, countedFiles: 0 } }) }) as never)
    const w = await mountSection()
    await flushPromises()
    const nav = w.findAll('[data-testid="harness-ai-health-dimension"]')[1]
    expect(nav.text()).toContain('无文件可计')
    expect(nav.find('.arh__fill').exists()).toBe(false)
    vi.mocked(api.fetchAiRepoHealth).mockResolvedValueOnce(report({ score: null, passed: false }) as never)
    const w2 = await mountSection()
    await flushPromises()
    expect(w2.find('[data-testid="harness-ai-health-score"]').exists()).toBe(false)
    expect(w2.text()).toContain('没有可评的代码文件')
    expect(w2.find('[data-testid="harness-ai-health-verdict"]').exists()).toBe(false)
    // 总分缺失时各维度条照常画（它们各自有分）
    expect(w2.findAll('.arh__fill')).toHaveLength(5)
  })

  it('available:false 显示问题且不画条；请求 reject 显示错误行', async () => {
    vi.mocked(api.fetchAiRepoHealth).mockResolvedValueOnce({ ok: true, report: { available: false, scope: 'nope', generatedAt: '', score: null, baseline: 80, passed: false, thresholds: { maxFileLines: 400, maxInternalImportsPerFile: 15 }, dimensions: [], anchorValidity: { score: null, note: '' }, directories: [], weakest: { largestFiles: [], noSymbolFiles: [], untestedByDir: [] }, caveats: [], problems: ['扫描目录不存在：nope'] } } as never)
    const w = await mountSection()
    await flushPromises()
    expect(w.find('[data-testid="harness-ai-health-error"]').text()).toContain('扫描目录不存在：nope')
    expect(w.find('.arh__fill').exists()).toBe(false)
    vi.mocked(api.fetchAiRepoHealth).mockRejectedValueOnce(new Error('网络断了'))
    const w2 = await mountSection()
    await flushPromises()
    expect(w2.find('[data-testid="harness-ai-health-error"]').text()).toBe('加载失败：网络断了')
  })

  it('中英词条成对：aiRepoHealth 前缀的 key 两边一致', () => {
    const pick = (m: Record<string, string>): string[] => Object.keys(m).filter((k) => k.startsWith('aiRepoHealth')).sort()
    expect(pick(governanceMessages.en.governance.harness)).toEqual(pick(governanceMessages.zh.governance.harness))
    expect(pick(governanceMessages.zh.governance.harness).length).toBeGreaterThan(10)
  })
})
