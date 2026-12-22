// @vitest-environment jsdom
// ContextShareSection 组件守门（2026-12-22 吸收 L058）：四个小节各自取数与失败态隔离、
// 非本人条目不出操作按钮、noop 提示、失败清空旧结果不冒充新鲜、英文词条成对可用。
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'

const fetchContextPoolMock = vi.fn()
const createContextPoolItemMock = vi.fn()
const shareContextPoolItemMock = vi.fn()
const unshareContextPoolItemMock = vi.fn()
const fetchContextLayersMock = vi.fn()
const fetchContextCompileStatusMock = vi.fn()
const fetchContextLayerL2Mock = vi.fn()
const fetchContextProcessIndexMock = vi.fn()
const compileContextShareMock = vi.fn()
const installContextConventionsMock = vi.fn()
const previewContextColdStartMock = vi.fn()

vi.mock('@/custom/governance/api/harness', () => ({
  fetchContextPool: (...args: unknown[]) => fetchContextPoolMock(...args),
  createContextPoolItem: (...args: unknown[]) => createContextPoolItemMock(...args),
  shareContextPoolItem: (...args: unknown[]) => shareContextPoolItemMock(...args),
  unshareContextPoolItem: (...args: unknown[]) => unshareContextPoolItemMock(...args),
  fetchContextLayers: (...args: unknown[]) => fetchContextLayersMock(...args),
  fetchContextCompileStatus: (...args: unknown[]) => fetchContextCompileStatusMock(...args),
  fetchContextLayerL2: (...args: unknown[]) => fetchContextLayerL2Mock(...args),
  fetchContextProcessIndex: (...args: unknown[]) => fetchContextProcessIndexMock(...args),
  compileContextShare: (...args: unknown[]) => compileContextShareMock(...args),
  installContextConventions: (...args: unknown[]) => installContextConventionsMock(...args),
  previewContextColdStart: (...args: unknown[]) => previewContextColdStartMock(...args),
}))

// 全局 setup 的 useI18n 桩不含 locale（test/setup.ts:85），本文件换带响应式 locale 的桩以覆盖英文分支。
const i18nStub = vi.hoisted(() => ({ locale: undefined as unknown }))
vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  const { reactive } = await import('vue')
  i18nStub.locale ??= reactive({ value: 'zh-CN' })
  return { ...actual, useI18n: () => ({ t: (key: string) => key, locale: i18nStub.locale }) }
})
const stubLocale = (): { value: string } => i18nStub.locale as { value: string }

import ContextShareSection from '@/custom/governance/components/ContextShareSection.vue'

function poolItem(over: Record<string, unknown> = {}) {
  return {
    id: 'ctx-00001',
    kind: 'fact',
    text: '我的私有笔记内容',
    sharedText: null,
    ownerUserId: 'alice',
    visibility: 'private',
    teamKey: null,
    sourceRef: 'session:s1',
    contentHash: 'abc',
    lineageKey: 'l1',
    subjectKey: null,
    value: null,
    ownerTag: null,
    revision: 1,
    createdAt: '2026-12-22T00:00:00.000Z',
    updatedAt: '2026-12-22T00:00:00.000Z',
    sharedAt: null,
    sharedBy: null,
    unsharedAt: null,
    ownedByMe: true,
    ...over,
  }
}

function poolResp(items = defaultItems()) {
  return { ok: true, items, count: items.length, visibilityScope: 'mine', teamKey: null }
}

function defaultItems() {
  return [
    poolItem(),
    poolItem({ id: 'ctx-00002', visibility: 'shared', teamKey: 'team-a', sharedText: '已脱敏共享文本', text: '已脱敏共享文本', ownedByMe: true }),
    poolItem({ id: 'ctx-00003', ownerUserId: 'bob', visibility: 'shared', teamKey: 'team-a', sharedText: '小王的团队共享经验', text: '小王的团队共享经验', ownedByMe: false }),
  ]
}

function layersResp() {
  return {
    ok: true,
    view: {
      l0: '团队共享上下文：共 2 项，最近更新：已脱敏共享文本。',
      l1: '### fact\n- 条目：摘要（来源：/tmp/pool.json:12-12）',
      l2Refs: [{ path: '/tmp/pool.json', startLine: 12, endLine: 12 }],
      maintenance: 'auto',
      l0Chars: 30,
      l1Chars: 40,
      sourceCount: 2,
      truncatedL1: false,
      invalidAnchors: 0,
      effectiveDetail: 'overview',
    },
    refresh: { action: 'refresh-now', reason: 'no-baseline', nextPendingChanges: 0 },
  }
}

function processResp(openKg: number | null = 3) {
  return {
    ok: true,
    report: {
      available: true,
      generatedAt: '2026-12-22T00:00:00.000Z',
      sources: { specs: 'ok', ledger: 'ok', debt: 'ok', kgConflicts: openKg === null ? 'disabled' : 'ok' },
      decisions: [
        { decision: '单次导入上限定为 500 行', rationale: '门店老机器', rejected: ['不限行'], anchor: { path: 'docs/superpowers/specs/a.md', line: 12 } },
      ],
      rejectedAlternatives: [
        { text: '不限行导入', decision: '单次导入上限定为 500 行', anchor: { path: 'docs/superpowers/specs/a.md', line: 12 } },
      ],
      pendingItems: [
        { id: 'P253', item: '目录级三档 ACL 待裁决', origin: 'L058', reviewBy: '2026-12-01', overdue: true, owner: null, anchor: { path: 'team/shared/research/absorption-ledger.md', line: 330 } },
      ],
      debtItems: [],
      counts: { decisions: 12, rejectedAlternatives: 5, pendingItems: 1, overduePendingItems: 1, debtOpenItems: 0, openKgConflicts: openKg },
      problems: [],
      truncated: false,
    },
  }
}

function setupDefaults() {
  fetchContextPoolMock.mockReset().mockResolvedValue(poolResp())
  fetchContextLayersMock.mockReset().mockResolvedValue(layersResp())
  fetchContextCompileStatusMock.mockReset().mockResolvedValue({
    ok: true,
    status: { available: true, name: 'team-context', mode: 'incremental', lastCompiledAt: '2026-12-22T01:00:00.000Z', pages: ['index.md', 'concept/a.md'] },
  })
  fetchContextLayerL2Mock.mockReset().mockResolvedValue({
    ok: true,
    layer: 'L2',
    refIndex: 0,
    excerpt: { path: '/tmp/pool.json', startLine: 12, endLine: 14, text: '"text": "已脱敏共享文本原文行"', truncated: false },
  })
  fetchContextProcessIndexMock.mockReset().mockResolvedValue(processResp(3))
  createContextPoolItemMock.mockReset().mockResolvedValue({ ok: true, item: poolItem() })
  shareContextPoolItemMock.mockReset().mockResolvedValue({ ok: true, item: poolItem(), redacted: false })
  unshareContextPoolItemMock.mockReset().mockResolvedValue({ ok: true, item: poolItem() })
  compileContextShareMock.mockReset().mockResolvedValue({
    ok: true,
    result: { name: 'team-context', profile: 'project-wiki', mode: 'noop', completionStatus: 'noop', written: 0, unchanged: 4, removedPages: 0, archivedPreservedPages: 0, droppedUnverifiedAnchor: 0, unresolvedConflicts: 2, pages: ['index.md'] },
    warnings: [],
  })
  installContextConventionsMock.mockReset().mockResolvedValue({ ok: true, result: { installed: 4, createdIds: [], skippedExisting: 0, skippedDismissed: 0, enabled: false } })
  previewContextColdStartMock.mockReset().mockResolvedValue({
    ok: true,
    dryRun: true,
    note: '仅预演',
    plan: {
      totalCandidates: 6,
      byTarget: { 'personal-memory': 1, 'personal-resources': 2, 'shared-candidate': 2 },
      skippedByReason: { 'secret-risk': 1 },
      overflow: 0,
      selected: [],
    },
  })
}

async function mountSection(locale = 'zh-CN') {
  stubLocale().value = locale
  const i18n = createI18n({ legacy: false, locale, messages: {} })
  const w = mount(ContextShareSection, { global: { plugins: [i18n] } })
  await flushPromises()
  return w
}

beforeEach(() => {
  stubLocale().value = 'zh-CN'
  setupDefaults()
})

describe('ContextShareSection', () => {
  it('首屏加载四个小节：非本人条目不出共享/撤回按钮，null 图谱冲突显示 — 不显示成 0，待认领与逾期标签可见', async () => {
    const w = await mountSection()
    expect(fetchContextPoolMock).toHaveBeenCalledWith(expect.objectContaining({ visibilityScope: 'mine' }))
    expect(w.findAll('[data-testid="context-share-pool-row"]')).toHaveLength(3)
    expect(w.findAll('[data-testid="context-share-share-btn"]')).toHaveLength(1)
    expect(w.findAll('[data-testid="context-share-unshare-btn"]')).toHaveLength(1)
    expect(w.findAll('[data-testid="context-share-decision-row"]')).toHaveLength(1)
    expect(w.find('[data-testid="context-share-decision-row"]').text()).toContain('单次导入上限定为 500 行')
    expect(w.find('[data-testid="context-share-decision-row"]').text()).toContain('docs/superpowers/specs/a.md:12')
    expect(w.findAll('[data-testid="context-share-rejected-row"]')).toHaveLength(1)
    expect(w.find('[data-testid="context-share-rejected-row"]').text()).toContain('不限行导入')
    expect(w.find('[data-testid="context-share-compile-status"]').text()).toContain('incremental')
    expect(fetchContextCompileStatusMock).toHaveBeenCalled()
    expect(w.find('[data-testid="context-share-l0"]').text()).toContain('共 2 项')
    expect(w.find('[data-testid="context-share-l1"]').text()).toContain('来源：/tmp/pool.json:12-12')
    expect(w.findAll('[data-testid="context-share-l2-ref"]')).toHaveLength(1)
    expect(w.find('[data-testid="context-share-refresh-decision"]').text()).toContain('立即刷新')
    await w.find('[data-testid="context-share-l2-btn"]').trigger('click')
    await flushPromises()
    expect(fetchContextLayerL2Mock).toHaveBeenCalledWith(expect.objectContaining({ refIndex: 0 }))
    expect(w.find('[data-testid="context-share-l2-excerpt"]').text()).toContain('已脱敏共享文本原文行')
    await w.find('[data-testid="context-share-l2-btn"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="context-share-l2-excerpt"]').exists()).toBe(false)
    expect(w.find('[data-testid="context-share-open-kg"]').text()).toContain('3')
    const pendingText = w.find('[data-testid="context-share-pending-row"]').text()
    expect(pendingText).toContain('team/shared/research/absorption-ledger.md:330')
    expect(pendingText).toContain('待认领')
    expect(pendingText).toContain('已逾期')

    fetchContextProcessIndexMock.mockResolvedValueOnce(processResp(null))
    await w.find('[data-testid="context-share-refresh"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="context-share-open-kg"]').text()).toContain('—')
  })

  it('刷新三层概览时把上一轮 L0 作为 knownL0 回传给节流判定', async () => {
    const w = await mountSection()
    await w.find('[data-testid="context-share-refresh"]').trigger('click')
    await flushPromises()
    expect(fetchContextLayersMock).toHaveBeenLastCalledWith(expect.objectContaining({
      knownL0: '团队共享上下文：共 2 项，最近更新：已脱敏共享文本。',
      pendingChanges: 0,
    }))
  })

  it('切换作用域按钮改变请求参数', async () => {
    const w = await mountSection()
    await w.find('[data-testid="context-share-scope-team"]').trigger('click')
    await flushPromises()
    expect(fetchContextPoolMock).toHaveBeenLastCalledWith(expect.objectContaining({ visibilityScope: 'team' }))
    expect(w.find('[data-testid="context-share-scope-team"]').classes()).toContain('cs__chip-btn--on')
    expect(fetchContextLayersMock).toHaveBeenLastCalledWith(expect.objectContaining({ visibilityScope: 'team' }))
  })

  it('先展开 L2 再切作用域时收起旧摘录并重取三层概览，防新作用域序号错位', async () => {
    const w = await mountSection()
    await w.find('[data-testid="context-share-l2-btn"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="context-share-l2-excerpt"]').exists()).toBe(true)
    const before = fetchContextLayersMock.mock.calls.length
    await w.find('[data-testid="context-share-scope-team"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="context-share-l2-excerpt"]').exists()).toBe(false)
    expect(fetchContextLayersMock.mock.calls.length).toBeGreaterThan(before)
  })

  it('新建私有条目后刷新列表；加载失败清空列表不展示旧数据', async () => {
    const w = await mountSection()
    await w.find('[data-testid="context-share-new-text"]').setValue('新的经验条目')
    await w.find('[data-testid="context-share-new-source"]').setValue('file.ts:3')
    await w.find('[data-testid="context-share-create"]').trigger('click')
    await flushPromises()
    expect(createContextPoolItemMock).toHaveBeenCalledWith(expect.objectContaining({ text: '新的经验条目', sourceRef: 'file.ts:3' }))

    fetchContextPoolMock.mockRejectedValueOnce(new Error('API Error 500: 上下文池读取失败'))
    await w.find('[data-testid="context-share-query"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="context-share-pool-error"]').text()).toContain('上下文池读取失败')
    expect(w.findAll('[data-testid="context-share-pool-row"]')).toHaveLength(0)
    // 读失败不能把错误态伪装成「空池」，错误横幅与真空列表提示分开
    expect(w.find('[data-testid="context-share-pool-empty"]').exists()).toBe(false)

    fetchContextPoolMock.mockResolvedValueOnce({ ok: true, items: [], count: 0, visibilityScope: 'mine', teamKey: null })
    await w.find('[data-testid="context-share-query"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="context-share-pool-empty"]').exists()).toBe(true)
    expect(w.find('[data-testid="context-share-pool-error"]').exists()).toBe(false)
  })

  it('本人条目共享走两段确认；422 密钥拒绝时显示环境变量名提示与原因', async () => {
    const w = await mountSection()
    await w.find('[data-testid="context-share-share-btn"]').trigger('click')
    await w.find('[data-testid="context-share-share-teamkey"]').setValue('team-a')
    await w.find('[data-testid="context-share-share-confirm"]').trigger('click')
    await flushPromises()
    expect(shareContextPoolItemMock).toHaveBeenCalledWith('ctx-00001', { teamKey: 'team-a' })

    shareContextPoolItemMock.mockRejectedValueOnce(Object.assign(new Error('API Error 422: 文本含密钥/凭据形态'), { status: 422, code: 'secret_in_text' }))
    await w.find('[data-testid="context-share-share-btn"]').trigger('click')
    await w.find('[data-testid="context-share-share-confirm"]').trigger('click')
    await flushPromises()
    const errText = w.find('[data-testid="context-share-pool-error"]').text()
    expect(errText).toContain('API Error 422')
    expect(errText).toContain('环境变量名')
  })

  it('撤回共享调用 unshare 接口', async () => {
    const w = await mountSection()
    await w.find('[data-testid="context-share-unshare-btn"]').trigger('click')
    await flushPromises()
    expect(unshareContextPoolItemMock).toHaveBeenCalledWith('ctx-00002')
  })

  it('三层概览 available=false 时只在该块显示不可用原因，不影响池列表', async () => {
    fetchContextLayersMock.mockReset().mockResolvedValue({ ok: true, available: false, note: '上下文池读取失败，暂时无法生成三层概览' })
    const w = await mountSection()
    expect(w.find('[data-testid="context-share-layers-unavailable"]').text()).toContain('暂时无法生成三层概览')
    expect(w.find('[data-testid="context-share-l0"]').exists()).toBe(false)
    expect(w.findAll('[data-testid="context-share-pool-row"]')).toHaveLength(3)
  })

  it('编译 noop 显示零写入提示；再次编译失败时清掉上一次结果不冒充成功', async () => {
    const w = await mountSection()
    await w.find('[data-testid="context-share-compile-run"]').trigger('click')
    await flushPromises()
    expect(compileContextShareMock).toHaveBeenCalledWith({ name: 'team-context', profile: 'project-wiki', teamKey: 'default' })
    expect(w.find('[data-testid="context-share-compile-noop"]').text()).toContain('零写入')

    compileContextShareMock.mockRejectedValueOnce(new Error('API Error 422: 编译未执行或被拒绝'))
    await w.find('[data-testid="context-share-compile-run"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="context-share-compile-result"]').exists()).toBe(false)
    expect(w.find('[data-testid="context-share-compile-error"]').text()).toContain('编译未执行')
  })

  it('约定安装与 14 天盘点预演各自显示计数与说明，失败各自独立显示错误', async () => {
    const w = await mountSection()
    await w.find('[data-testid="context-share-conv-install"]').trigger('click')
    await w.find('[data-testid="context-share-onboard-run"]').trigger('click')
    await flushPromises()
    expect(installContextConventionsMock).toHaveBeenCalledTimes(1)
    expect(previewContextColdStartMock).toHaveBeenCalledWith({ days: 14 })
    expect(w.find('[data-testid="context-share-conv-result"]').text()).toContain('新建 4')
    expect(w.find('[data-testid="context-share-onboard-result"]').text()).toContain('secret-risk=1')

    installContextConventionsMock.mockRejectedValueOnce(new Error('API Error 403: 需要平台超级管理员权限'))
    previewContextColdStartMock.mockRejectedValueOnce(new Error('API Error 400: candidates 数组格式不合法'))
    await w.find('[data-testid="context-share-conv-install"]').trigger('click')
    await w.find('[data-testid="context-share-onboard-run"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="context-share-conv-result"]').exists()).toBe(false)
    expect(w.find('[data-testid="context-share-conv-error"]').text()).toContain('403')
    expect(w.find('[data-testid="context-share-onboard-result"]').exists()).toBe(false)
    expect(w.find('[data-testid="context-share-onboard-error"]').text()).toContain('400')
  })

  it('英文界面使用英文字典文案', async () => {
    const w = await mountSection('en-US')
    expect(w.find('.cs__title').text()).toBe('Team Context Sharing & Knowledge Compilation')
    expect(w.find('[data-testid="context-share-create"]').text()).toBe('Create private item')
  })
})
