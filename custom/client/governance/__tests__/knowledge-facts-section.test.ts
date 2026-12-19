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
        imports: 3, internalImports: 2, externalImports: 1, envRefs: 4, envKeys: 2, flagRefs: 6, flagKeys: 3,
      },
      flags: [{ key: 'pet', references: 4 }, { key: 'ide', references: 1 }, { key: 'eval', references: 1 }],
      skeleton: [
        { id: 'dir:custom/server', title: 'server', kind: 'directory', summary: '2 个文件 · 6 个符号', childCount: 2, stats: { files: 2, symbols: 6, envRefs: 3, imports: 2 } },
        { id: 'dir:custom/client', title: 'client', kind: 'directory', summary: '1 个文件 · 3 个符号', childCount: 1, stats: { files: 1, symbols: 3, envRefs: 1, imports: 0 } },
      ],
      verification: { nodes: 7, verified: 5, stale: 0, unverifiable: 2, anchors: 9, missingAnchors: 0, lineDrift: 0 },
      skeletonSource: {
        kind: 'default',
        sources: [{ path: 'AGENTS.md', nodes: 3 }, { path: 'custom/server/AGENTS.md', nodes: 2 }, { path: 'custom/client/AGENTS.md', nodes: 0 }],
        problems: ['域 custom/gone 下没有被事实层扫到的代码文件'],
      },
      problems: [],
    },
  })),
  fetchKnowledgeCalibration: vi.fn(async () => ({
    ok: true,
    report: {
      available: true, generatedAt: '2026-12-19T00:00:00.000Z', scope: 'custom', windowDays: 30,
      signals: {
        available: true, total: 9, byKind: { read: 2, edit: 6, deny: 1 },
        coverage: { from: '2026-12-12T02:11:09.000Z', to: '2026-12-18T16:05:03.000Z' }, note: '轨迹信号已计入',
      },
      nodes: 12,
      // 汇总口径与 anchoredNodes 一致：五类相加等于 9；成文后变更与过期都只判给骨架节点
      anchoredNodes: 9,
      summary: { fresh: 7, stale: 1, drifted: 1, consultedThenChanged: 0, unknown: 0 },
      attention: [
        { nodeId: 'skel:x', title: '旧域', kind: 'skeleton', pathTitles: [], reads: 0, edits: 0, denies: 0, lastSignalAt: null, lastEditAt: null, anchorStatus: 'stale', freshness: 'stale', reasons: ['路径不存在：custom/gone.ts'], suggestion: 'reextract' },
        { nodeId: 'skel:custom/server/AGENTS.md:harness', title: 'harness', kind: 'skeleton', pathTitles: ['custom/server'], reads: 2, edits: 1, denies: 0, lastSignalAt: 1, lastEditAt: 1, anchorStatus: 'verified', freshness: 'drifted', reasons: ['骨架成文后其下 1 个文件又变更'], suggestion: 'review' },
      ],
      hotNodes: [], skeletonCandidates: [],
      notes: ['轨迹信号：门禁运行记录共 4412 个文件，只读最近 800 个', '未提供文件修改时间，不判成文后变更与查阅后变更'],
    },
  })),
  addressKnowledgeFacts: vi.fn(async () => ({
    ok: true,
    available: true,
    result: {
      query: 'alpha', tokens: ['alpha'], unmatched: [], budgetChars: 2000, truncated: false,
      stats: { nodes: 12, candidates: 1, pruned: 0 },
      hits: [{ nodeId: 'symbol:a', title: 'alpha（function · 导出）', kind: 'symbol', pathIds: ['file:a'], pathTitles: ['server', 'a.ts'], depth: 2, score: 2, matched: ['alpha'], inherited: [], evidence: ['标题命中 alpha'], view: { nodeId: 'symbol:a', nodes: [{ id: 'symbol:a', title: 'alpha', kind: 'symbol', depth: 0, summary: '', childCount: 0, detail: '符号 alpha 位于 custom/server/a.ts:1' }], chars: 120, budgetChars: 2000, truncated: false, stopReason: 'complete' } }],
      excluded: [{ nodeId: 'file:t', title: 'a.test.ts', reason: '排除词命中：test' }],
      notes: [],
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
  it('寻址：提交表单调用 addressKnowledgeFacts，渲染命中（标题、面包屑、命中词、详情）、计数与排除行', async () => {
    // 输入框在表单里，浏览器里按回车即提交；测试工具里回车不触发 submit，这里直接提交表单
    const w = await mountSection()
    await flushPromises()
    const input = w.find('[data-testid="harness-kf-address-input"]')
    await input.setValue('alpha')
    await w.find('form[data-testid="harness-kf-address"]').trigger('submit')
    await flushPromises()
    expect(api.addressKnowledgeFacts).toHaveBeenCalledWith({ q: 'alpha', budget: 2000 })
    expect(w.find('[data-testid="harness-kf-address-result"]').exists()).toBe(true)
    expect(w.find('[data-testid="harness-kf-address-count"]').text()).toBe('1 条命中')
    const hit = w.find('[data-testid="harness-kf-address-hit"]')
    expect(hit.text()).toContain('alpha（function · 导出）')
    expect(hit.text()).toContain('server › a.ts')
    expect(hit.text()).toContain('符号 alpha 位于 custom/server/a.ts:1')
    expect(w.find('[data-testid="harness-kf-address-excluded"]').text()).toBe('已排除：a.test.ts（排除词命中：test）')
    expect(w.find('[data-testid="harness-kf-address-error"]').exists()).toBe(false)
  })

  it('寻址：无命中时渲染服务端 notes；空查询提示先写内容；不可用显示问题', async () => {
    const w = await mountSection()
    await flushPromises()
    await w.find('form[data-testid="harness-kf-address"]').trigger('submit')
    await flushPromises()
    expect(api.addressKnowledgeFacts).not.toHaveBeenCalled()
    expect(w.find('[data-testid="harness-kf-address-error"]').text()).toBe('先写下要查的内容')

    vi.mocked(api.addressKnowledgeFacts).mockResolvedValueOnce({
      ok: true, available: true,
      result: { query: 'zzz', tokens: ['zzz'], unmatched: ['zzz'], budgetChars: 2000, truncated: false, stats: { nodes: 12, candidates: 0, pruned: 0 }, hits: [], excluded: [], notes: ['查询词在知识树里一个都没命中，不返回猜测结果'] },
    })
    const input = w.find('[data-testid="harness-kf-address-input"]')
    await input.setValue('zzz')
    await input.trigger('keyup.enter')
    await flushPromises()
    // 回车走表单提交：keyup 不触发 submit，这里显式提交
    await w.find('form[data-testid="harness-kf-address"]').trigger('submit')
    await flushPromises()
    expect(w.find('[data-testid="harness-kf-address-empty"]').text()).toContain('不返回猜测结果')
    expect(w.find('[data-testid="harness-kf-address-count"]').text()).toContain('未命中：zzz')

    vi.mocked(api.addressKnowledgeFacts).mockResolvedValueOnce({ ok: true, available: false, result: null, report: { scope: 'nope', problems: ['扫描目录不存在：nope'] } })
    await input.setValue('alpha')
    await w.find('form[data-testid="harness-kf-address"]').trigger('submit')
    await flushPromises()
    expect(w.find('[data-testid="harness-kf-address-error"]').text()).toContain('扫描目录不存在：nope')
  })

  it('寻址：先发后到的响应不得覆盖后发先到的结果（竞态守卫）', async () => {
    const w = await mountSection()
    await flushPromises()
    type AddressResponse = Awaited<ReturnType<typeof api.addressKnowledgeFacts>>
    const hitOf = (q: string): AddressResponse => ({
      ok: true, available: true,
      result: {
        query: q, tokens: [q], unmatched: [], budgetChars: 2000, truncated: false,
        stats: { nodes: 12, candidates: 1, pruned: 0 },
        hits: [{ nodeId: `symbol:${q}`, title: `${q}（function · 导出）`, kind: 'symbol', pathIds: ['file:a'], pathTitles: ['server', 'a.ts'], depth: 2, score: 2, matched: [q], inherited: [], evidence: [`标题命中 ${q}`], view: { nodeId: `symbol:${q}`, nodes: [{ id: `symbol:${q}`, title: q, kind: 'symbol', depth: 0, summary: '', childCount: 0, detail: `符号 ${q}` }], chars: 120, budgetChars: 2000, truncated: false, stopReason: 'complete' } }],
        excluded: [], notes: [],
      },
    })
    const deferred = (): { promise: Promise<AddressResponse>; resolve: (v: AddressResponse) => void } => {
      let resolve!: (v: AddressResponse) => void
      const promise = new Promise<AddressResponse>((r) => { resolve = r })
      return { promise, resolve }
    }
    const slow = deferred()
    const fast = deferred()
    vi.mocked(api.addressKnowledgeFacts).mockReturnValueOnce(slow.promise).mockReturnValueOnce(fast.promise)
    const input = w.find('[data-testid="harness-kf-address-input"]')
    const form = w.find('form[data-testid="harness-kf-address"]')
    await input.setValue('slow')
    await form.trigger('submit')
    await input.setValue('fast')
    await form.trigger('submit')
    fast.resolve(hitOf('fast'))
    await flushPromises()
    expect(w.find('[data-testid="harness-kf-address-hit"]').text()).toContain('fast（function')
    slow.resolve(hitOf('slow'))
    await flushPromises()
    const shown = w.find('[data-testid="harness-kf-address-hit"]').text()
    expect(shown).toContain('fast（function')
    expect(shown).not.toContain('slow')
  })

  it('校准：渲染信号读数、新鲜度计数与待处置清单；校准接口失败只在子块显示错误，事实层读数仍在', async () => {
    const w = await mountSection()
    await flushPromises()
    // 标称窗口 30 天，实际覆盖取服务端给的起止日
    expect(w.find('[data-testid="harness-kf-calibration-signals"]').text()).toBe('近 30 天轨迹信号 9 条 · 读 2 · 改 6 · 拦 1 · 实际覆盖 2026-12-12 至 2026-12-18（UTC）')
    expect(w.findAll('[data-testid="harness-kf-calibration-notes"] li').map((li) => li.text())).toEqual([
      '轨迹信号：门禁运行记录共 4412 个文件，只读最近 800 个',
      '未提供文件修改时间，不判成文后变更与查阅后变更',
    ])
    const calib = w.find('[data-testid="harness-kf-calibration"]')
    expect(calib.text()).toContain('过期 1')
    expect(calib.text()).toContain('成文后变更 1')
    const attention = w.findAll('[data-testid="harness-kf-calibration-attention"] li')
    expect(attention[0].text()).toContain('旧域')
    expect(attention[0].text()).toContain('需重新抽取')
    expect(attention[0].text()).toContain('路径不存在：custom/gone.ts')
    expect(attention[1].text()).toContain('harness')
    expect(attention[1].text()).toContain('需复核')
    expect(w.find('[data-testid="harness-kf-summary"]').text()).toContain('功能开关 3')

    vi.mocked(api.fetchKnowledgeCalibration).mockRejectedValueOnce(new Error('信号源读不了'))
    const w2 = await mountSection()
    await flushPromises()
    expect(w2.find('[data-testid="harness-kf-calibration-error"]').text()).toBe('校准读数加载失败：信号源读不了')
    expect(w2.find('[data-testid="harness-kf-summary"]').exists()).toBe(true)
  })

  it('专家骨架来源行：域索引（份数与节点数只算有节点的）、显式文件、无骨架；来源问题逐条列出', async () => {
    const w = await mountSection()
    await flushPromises()
    // 第三份索引节点数为 0，不计入份数
    expect(w.find('[data-testid="harness-kf-skeleton-source"]').text()).toBe('专家骨架来自仓内域索引（2 份索引、5 个节点）')
    expect(w.text()).toContain('域 custom/gone 下没有被事实层扫到的代码文件')

    const base = await api.fetchKnowledgeFacts()
    vi.mocked(api.fetchKnowledgeFacts).mockResolvedValueOnce({ ...base, report: { ...base.report, skeletonSource: { kind: 'env', sources: [{ path: 'skeleton.json', nodes: 4 }], problems: [] } } } as never)
    const w2 = await mountSection()
    await flushPromises()
    expect(w2.find('[data-testid="harness-kf-skeleton-source"]').text()).toBe('专家骨架来自显式配置的骨架文件')

    vi.mocked(api.fetchKnowledgeFacts).mockResolvedValueOnce({ ...base, report: { ...base.report, skeletonSource: { kind: 'none', sources: [], problems: [] } } } as never)
    const w3 = await mountSection()
    await flushPromises()
    expect(w3.find('[data-testid="harness-kf-skeleton-source"]').text()).toBe('没有专家骨架，按目录树组织')
  })

  it('校准：先发后到的响应不得覆盖后发先到的结果（竞态守卫）', async () => {
    type CalibResponse = Awaited<ReturnType<typeof api.fetchKnowledgeCalibration>>
    const deferred = (): { promise: Promise<CalibResponse>; resolve: (v: CalibResponse) => void } => {
      let resolve!: (v: CalibResponse) => void
      const promise = new Promise<CalibResponse>((r) => { resolve = r })
      return { promise, resolve }
    }
    const slow = deferred()
    const fast = deferred()
    vi.mocked(api.fetchKnowledgeCalibration).mockReturnValueOnce(slow.promise).mockReturnValueOnce(fast.promise)
    const w = await mountSection()
    const section = w.findComponent({ name: 'KnowledgeFactsSection' })
    void section.vm.refresh()
    fast.resolve({ ok: true, report: { ...(await api.fetchKnowledgeCalibration()).report, summary: { fresh: 41, stale: 0, drifted: 0, consultedThenChanged: 0, unknown: 0 } } })
    await flushPromises()
    expect(w.find('[data-testid="harness-kf-calibration"]').text()).toContain('新鲜 41')
    slow.resolve({ ok: true, report: { ...(await api.fetchKnowledgeCalibration()).report, summary: { fresh: 1, stale: 0, drifted: 0, consultedThenChanged: 0, unknown: 0 } } })
    await flushPromises()
    // 两次挂载的默认取数各消耗一次 mock：这里只认最后发出的那次（fast）的结果
    expect(w.find('[data-testid="harness-kf-calibration"]').text()).toContain('新鲜 41')
  })

  it('中英词条成对：寻址与校准前缀的 key 两边一致', async () => {
    const { governanceMessages } = await import('@/custom/governance/i18n')
    const pick = (m: Record<string, string>): string[] => Object.keys(m).filter((k) => k.startsWith('knowledgeAddress') || k.startsWith('knowledgeCalibration')).sort()
    expect(pick(governanceMessages.en.governance.harness)).toEqual(pick(governanceMessages.zh.governance.harness))
  })
})
