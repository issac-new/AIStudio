// 代码知识事实层区块守门（2026-12-18 L053）：读数渲染、骨架节点展开调用 expand、
// 截断提示、失败与 unavailable 如实显示；中英词条成对。
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'

const api = await import('@/custom/governance/api/harness')

vi.mock('@/custom/governance/api/harness', () => ({
  fetchKnowledgeFacts: vi.fn(async () => ({
    ok: true,
    report: {
      available: true,
      root: '/repo',
      scope: 'custom',
      generatedAt: '2026-12-18T00:00:00.000Z',
      stats: {
        scannedFiles: 3, skippedFiles: 1, truncated: false, maxFiles: 4000,
        byLanguage: { ts: 2, vue: 1 }, symbols: 9, exportedSymbols: 5,
        imports: 3, internalImports: 2, externalImports: 1, envRefs: 4, envKeys: 2,
      },
      skeleton: [
        { id: 'dir:custom/server', title: 'server', kind: 'directory', summary: '2 个文件 · 6 个符号', childCount: 2, stats: { files: 2, symbols: 6, envRefs: 3, imports: 2 } },
        { id: 'dir:custom/client', title: 'client', kind: 'directory', summary: '1 个文件 · 3 个符号', childCount: 1, stats: { files: 1, symbols: 3, envRefs: 1, imports: 0 } },
      ],
      verification: { nodes: 7, verified: 5, stale: 0, unverifiable: 2, anchors: 9, missingAnchors: 0, lineDrift: 0 },
      problems: [],
    },
  })),
  expandKnowledgeFacts: vi.fn(async () => ({
    ok: true,
    available: true,
    view: {
      nodeId: 'dir:custom/server',
      nodes: [
        { id: 'dir:custom/server', title: 'server', kind: 'directory', depth: 0, summary: '2 个文件 · 6 个符号', childCount: 2, stats: { files: 2, symbols: 6, envRefs: 3, imports: 2 }, detail: '子节点：a.ts、sub', anchors: [] },
        { id: 'file:custom/server/a.ts', title: 'a.ts', kind: 'file', depth: 1, summary: '1 个文件 · 3 个符号', childCount: 3, stats: { files: 1, symbols: 3, envRefs: 2, imports: 1 } },
        { id: 'dir:custom/server/sub', title: 'sub', kind: 'directory', depth: 1, summary: '1 个文件', childCount: 1, stats: { files: 1, symbols: 1, envRefs: 0, imports: 0 } },
      ],
      chars: 220, budgetChars: 2000, depth: 1, includeDetail: true, truncated: false, stopReason: 'depth', totalMatched: 4,
    },
  })),
}))

const i18n = createI18n({ legacy: false, locale: 'zh-CN', messages: {} })

async function mountSection() {
  const { default: KnowledgeFactsSection } = await import('@/custom/governance/components/KnowledgeFactsSection.vue')
  return mount(KnowledgeFactsSection, { global: { plugins: [i18n] } })
}

beforeEach(() => { vi.clearAllMocks() })

describe('KnowledgeFactsSection', () => {
  it('渲染摘要读数、核验计数与骨架节点；点击展开调用 expand 并显示子节点与 detail', async () => {
    const w = await mountSection()
    await flushPromises()
    const summary = w.find('[data-testid="harness-kf-summary"]').text()
    expect(summary).toContain('custom')
    expect(summary).toContain('3')
    expect(summary).toContain('已核验 5')
    expect(summary).toContain('过期 0')
    const nodes = w.findAll('[data-testid="harness-kf-node"]')
    expect(nodes).toHaveLength(2)
    expect(nodes[0].attributes('data-node-id')).toBe('dir:custom/server')
    expect(nodes[0].text()).toContain('server')

    await nodes[0].find('[data-testid="harness-kf-toggle"]').trigger('click')
    await flushPromises()
    expect(api.expandKnowledgeFacts).toHaveBeenCalledWith({ node: 'dir:custom/server', depth: 1, budget: 2000, detail: true })
    expect(w.find('[data-testid="harness-kf-detail"]').text()).toContain('子节点：a.ts、sub')
    const children = w.findAll('[data-testid="harness-kf-children"] li')
    expect(children.map((c) => c.text())).toHaveLength(2)
    expect(children[0].text()).toContain('a.ts')
    expect(w.find('[data-testid="harness-kf-toggle"]').text()).toBe('收起')

    // 再点收起，不再调用 API
    await w.find('[data-testid="harness-kf-toggle"]').trigger('click')
    await flushPromises()
    expect(api.expandKnowledgeFacts).toHaveBeenCalledTimes(1)
    expect(w.find('[data-testid="harness-kf-expanded"]').exists()).toBe(false)
  })

  it('展开被预算截断时显示提示', async () => {
    vi.mocked(api.expandKnowledgeFacts).mockResolvedValueOnce({
      ok: true,
      available: true,
      view: {
        nodeId: 'dir:custom/server',
        nodes: [{ id: 'dir:custom/server', title: 'server', kind: 'directory', depth: 0, summary: '', childCount: 2, stats: { files: 0, symbols: 0, envRefs: 0, imports: 0 } }],
        chars: 200, budgetChars: 200, depth: 1, includeDetail: true, truncated: true, stopReason: 'budget', totalMatched: 98,
      },
    })
    const w = await mountSection()
    await flushPromises()
    await w.find('[data-testid="harness-kf-toggle"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="harness-kf-budget"]').text()).toContain('预算')
  })

  it('unavailable 报告如实显示问题；API 抛错显示错误行', async () => {
    vi.mocked(api.fetchKnowledgeFacts).mockResolvedValueOnce({
      ok: true,
      report: {
        available: false, root: '/repo', scope: 'custom', generatedAt: '',
        stats: { scannedFiles: 0, skippedFiles: 0, truncated: false, maxFiles: 4000, byLanguage: {}, symbols: 0, exportedSymbols: 0, imports: 0, internalImports: 0, externalImports: 0, envRefs: 0, envKeys: 0 },
        skeleton: [],
        verification: { nodes: 0, verified: 0, stale: 0, unverifiable: 0, anchors: 0, missingAnchors: 0, lineDrift: 0 },
        problems: ['扫描目录不存在：custom'],
      },
    })
    const w = await mountSection()
    await flushPromises()
    expect(w.find('[data-testid="harness-kf-unavailable"]').text()).toContain('扫描目录不存在')
    expect(w.find('[data-testid="harness-kf-summary"]').exists()).toBe(false)
    w.unmount()

    vi.mocked(api.fetchKnowledgeFacts).mockRejectedValueOnce(new Error('network down'))
    const err = await mountSection()
    await flushPromises()
    expect(err.find('[data-testid="harness-kf-error"]').text()).toContain('network down')
    expect(err.find('[data-testid="harness-kf-error"]').text()).toContain('加载失败')
    err.unmount()
  })

  it('展开失败显示错误行；问题清单截断项置顶并显示剩余数', async () => {
    vi.mocked(api.expandKnowledgeFacts).mockRejectedValueOnce(new Error('expand boom'))
    const w = await mountSection()
    await flushPromises()
    await w.find('[data-testid="harness-kf-toggle"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="harness-kf-expand-error"]').text()).toContain('expand boom')
    w.unmount()

    vi.mocked(api.fetchKnowledgeFacts).mockResolvedValueOnce({
      ok: true,
      report: {
        available: true, root: '/repo', scope: 'custom', generatedAt: '',
        stats: { scannedFiles: 2, skippedFiles: 0, truncated: true, maxFiles: 4000, byLanguage: {}, symbols: 1, exportedSymbols: 1, imports: 0, internalImports: 0, externalImports: 0, envRefs: 0, envKeys: 0 },
        skeleton: [],
        verification: { nodes: 1, verified: 1, stale: 0, unverifiable: 0, anchors: 1, missingAnchors: 0, lineDrift: 0 },
        problems: ['p1', 'p2', 'p3', '文件数达到上限 4000——已按截断提取', 'p5'],
      },
    })
    const w2 = await mountSection()
    await flushPromises()
    const problems = w2.find('[data-testid="harness-kf-problems"]')
    expect(problems.text()).toContain('文件数达到上限')
    expect(w2.find('[data-testid="harness-kf-problems-more"]').text()).toContain('2')
    expect(w2.find('[data-testid="harness-kf-empty"]').text()).toContain('没有可展示的骨架节点')
  })

  it('中英词条成对（knowledgeFacts 键在 zh/en 两侧齐备）', async () => {
    const { governanceMessages } = await import('@/custom/governance/i18n')
    const zh = governanceMessages.zh.governance.harness as Record<string, string>
    const en = governanceMessages.en.governance.harness as Record<string, string>
    const keys = Object.keys(zh).filter((k) => k.startsWith('knowledgeFacts'))
    expect(keys.length).toBeGreaterThanOrEqual(10)
    for (const k of keys) {
      expect(typeof en[k], `en 缺 ${k}`).toBe('string')
      expect(en[k].length, `en 空 ${k}`).toBeGreaterThan(0)
    }
    expect(en.knowledgeFactsTitle).toBe('Code Knowledge Fact Layer')
  })
})
