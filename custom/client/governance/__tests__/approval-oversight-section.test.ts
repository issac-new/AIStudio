// 判断负载读数区块守门（2026-12-19 吸收 L054）：读数渲染、风暴候选标记、等待时长换算、
// 没有决策记录与截断的提示、窗口切换、失败与不可用如实显示、「没有记录」与「读不到」分开；中英词条成对。
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'

const api = await import('@/custom/governance/api/harness')

vi.mock('@/custom/governance/api/harness', () => ({
  fetchApprovalOversight: vi.fn(),
}))

// 全局 setup 把 useI18n 换成只有 t 的桩（没有 locale），组件在单测里只会走中文分支。
// 本文件换成带 locale 的响应式桩：英文分支量得到，区块监听界面语言切换后重新取数也量得到
// （真实页面上的英文另由隔离环境浏览器走查）。
const i18nStub = vi.hoisted(() => ({ locale: undefined as unknown }))
vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  const { reactive } = await import('vue')
  i18nStub.locale ??= reactive({ value: 'zh-CN' })
  return { ...actual, useI18n: () => ({ t: (key: string) => key, locale: i18nStub.locale }) }
})
/** 桩的界面语言值；区块首次导入时才建出来，所以用函数取。 */
const stubLocale = (): { value: string } => i18nStub.locale as { value: string }

const i18n = createI18n({ legacy: false, locale: 'zh-CN', messages: {} })

async function mountSection() {
  const { default: ApprovalOversightSection } = await import('@/custom/governance/components/ApprovalOversightSection.vue')
  return mount(ApprovalOversightSection, { global: { plugins: [i18n] } })
}

const report = (over: Record<string, any> = {}) => ({
  ok: true,
  report: {
    available: true,
    generatedAt: 1766092800000,
    windowDays: 7,
    decisions: { available: true, analyzed: 42, total: 42, truncated: false, withoutSession: 3, allow: 20, deny: 22, approvalDemand: 31 },
    byDay: [
      { day: '2026-12-18', decisions: 12, allow: 8, deny: 4, approvalDemand: 3 },
      { day: '2026-12-19', decisions: 30, allow: 12, deny: 18, approvalDemand: 28 },
    ],
    byRule: [
      { rule: 'policy-require-approval', count: 25, denied: 25, approvalDemand: true },
      { rule: 'mode-pass', count: 20, denied: 0, approvalDemand: false },
      { rule: 'mode-off', count: 5, denied: 5, approvalDemand: false },
    ],
    byTool: [{ tool: 'git', decisions: 25, deny: 25, approvalDemand: 25 }],
    bySession: [
      { sessionId: 'sess-storm', decisions: 30, approvalDemand: 22, deny: 22, activeDays: 1, peak: { day: '2026-12-19', approvalDemand: 22 }, storm: true },
      { sessionId: 'sess-quiet', decisions: 9, approvalDemand: 6, deny: 6, activeDays: 2, peak: { day: '2026-12-18', approvalDemand: 3 }, storm: false },
    ],
    storms: 1,
    threshold: { stormPerSessionDay: 20 },
    pending: { total: 4, byRisk: { high: 1, medium: 2, low: 1 }, oldestAgeMinutes: 1500, over24h: 2 },
    noteCoverage: { humanRejections: 5, withNote: 2, rate: 0.4 },
    limits: ['裁决延迟算不出：审批历史只记裁决时刻，不记请求时刻'],
    problems: {},
    ...over,
  },
})

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(api.fetchApprovalOversight).mockResolvedValue(report() as any)
})

describe('ApprovalOversightSection', () => {
  it('渲染总量、风暴候选、待处理等待时长、留理由比例与四个分布', async () => {
    const w = await mountSection()
    await flushPromises()
    expect(api.fetchApprovalOversight).toHaveBeenCalledWith(7, 'zh')
    expect(w.find('[data-testid="harness-ao-demand"]').text()).toBe('31')
    expect(w.find('[data-testid="harness-ao-decisions"]').text()).toBe('42')
    expect(w.find('[data-testid="harness-ao-deny"]').text()).toBe('22')
    expect(w.find('[data-testid="harness-ao-storms"]').text()).toBe('1')
    expect(w.find('[data-testid="harness-ao-storm"]').classes()).toContain('ao__stat--warn')
    // 1500 分钟＝25 小时；超 24 小时的条数一并给出。
    const pending = w.find('[data-testid="harness-ao-pending"]').text()
    expect(pending).toContain('4')
    expect(pending).toContain('25.0 小时')
    expect(pending).toContain('超 24 小时 2 条')
    expect(w.find('[data-testid="harness-ao-note"]').text()).toContain('2 / 5（40%）')
    expect(w.text()).toContain('单个会话一天内人审需求达到 20 次，标为风暴候选')

    const rules = w.findAll('[data-testid="harness-ao-rule"]')
    expect(rules).toHaveLength(3)
    expect(rules[0]!.text()).toContain('policy-require-approval')
    expect(rules[0]!.find('.ao__chip--ask').text()).toBe('需人审')
    expect(rules[1]!.find('.ao__chip--ask').exists()).toBe(false)
    expect(rules[2]!.text()).toContain('5')

    expect(w.findAll('[data-testid="harness-ao-day"]').map((d) => d.text())).toEqual([
      '2026-12-18人审需求 3 · 裁决 12',
      '2026-12-19人审需求 28 · 裁决 30',
    ])
    expect(w.findAll('[data-testid="harness-ao-tool"]')).toHaveLength(1)
    const sessions = w.findAll('[data-testid="harness-ao-session"]')
    expect(sessions.map((s) => s.attributes('data-storm'))).toEqual(['1', '0'])
    expect(sessions[0]!.find('[data-testid="harness-ao-storm-chip"]').text()).toBe('风暴候选 · 2026-12-19 22')
    expect(sessions[1]!.find('[data-testid="harness-ao-storm-chip"]').exists()).toBe(false)
    // 没带会话标识的裁决数与「回答不了的事」都摊在面上。
    expect(w.find('[data-testid="harness-ao-without-session"]').text()).toBe('另有 3 条裁决没带会话标识，只计入总量')
    expect(w.find('[data-testid="harness-ao-limits"]').text()).toContain('裁决延迟算不出')
    expect(w.find('[data-testid="harness-ao-nodata"]').exists()).toBe(false)
    expect(w.find('[data-testid="harness-ao-truncated"]').exists()).toBe(false)
    expect(w.find('[data-testid="harness-ao-problems"]').exists()).toBe(false)
  })

  it('窗口内没有决策记录时亮提示，不把 0 当读数；截断时给出已分析与总条数', async () => {
    vi.mocked(api.fetchApprovalOversight).mockResolvedValueOnce(report({
      decisions: { available: false, analyzed: 0, total: 0, truncated: false, withoutSession: 0, allow: 0, deny: 0, approvalDemand: 0 },
      byDay: [], byRule: [], byTool: [], bySession: [], storms: 0,
    }) as any)
    const w = await mountSection()
    await flushPromises()
    expect(w.find('[data-testid="harness-ao-nodata"]').text()).toBe('窗口内没有执法决策记录——可能没开执法、没有产生调用，或记录已过 14 天保留期')
    expect(w.findAll('[data-testid="harness-ao-rules"]').length).toBe(0)
    w.unmount()

    vi.mocked(api.fetchApprovalOversight).mockResolvedValueOnce(report({
      decisions: { available: true, analyzed: 5000, total: 6500, truncated: true, withoutSession: 0, allow: 2500, deny: 2500, approvalDemand: 10 },
    }) as any)
    const t = await mountSection()
    await flushPromises()
    expect(t.find('[data-testid="harness-ao-truncated"]').text()).toBe('决策账超出单次读取上限：以下只统计了最近 5000 条，窗口内共 6500 条')
    t.unmount()
  })

  it('等待时长按量级换算；没有人工否决与来源读不到时各有各的说法', async () => {
    const minutes = await mountSection()
    await flushPromises()
    vi.mocked(api.fetchApprovalOversight).mockResolvedValueOnce(report({ pending: { total: 1, byRisk: { high: 0, medium: 1, low: 0 }, oldestAgeMinutes: 40, over24h: 0 } }) as any)
    await minutes.find('[data-testid="harness-ao-refresh"]').trigger('click')
    await flushPromises()
    expect(minutes.find('[data-testid="harness-ao-pending"]').text()).toContain('40 分钟')
    minutes.unmount()

    // 夹具要在挂载前备好：区块挂载时就会取数。
    vi.mocked(api.fetchApprovalOversight).mockResolvedValueOnce(report({
      pending: { total: 2, byRisk: { high: 0, medium: 2, low: 0 }, oldestAgeMinutes: 3 * 1440 + 30, over24h: 2 },
      noteCoverage: { humanRejections: 0, withNote: 0, rate: null },
      problems: { pendingSources: 'kanban-decision（pay）读不到：板库不可用' },
    }) as any)
    const days = await mountSection()
    await flushPromises()
    expect(days.find('[data-testid="harness-ao-pending"]').text()).toContain('3 天')
    expect(days.find('[data-testid="harness-ao-note"]').text()).toContain('窗口内没有人工否决')
    expect(days.find('[data-testid="harness-ao-problems"]').text()).toContain('kanban-decision（pay）读不到：板库不可用')
    days.unmount()
  })

  it('切换窗口会按新天数重新取数；没有待处理时不显示等待时长', async () => {
    const w = await mountSection()
    vi.mocked(api.fetchApprovalOversight).mockResolvedValueOnce(report({
      windowDays: 14,
      pending: { total: 0, byRisk: { high: 0, medium: 0, low: 0 }, oldestAgeMinutes: null, over24h: 0 },
    }) as any)
    await flushPromises()
    const windows = w.findAll('[data-testid="harness-ao-window"]')
    expect(windows.map((b) => b.text())).toEqual(['最近 7 天', '最近 14 天'])
    expect(windows[0]!.classes()).toContain('ao__window--on')
    await windows[1]!.trigger('click')
    await flushPromises()
    expect(api.fetchApprovalOversight).toHaveBeenLastCalledWith(14, 'zh')
    expect(windows[1]!.classes()).toContain('ao__window--on')
    expect(windows[0]!.classes()).not.toContain('ao__window--on')
    expect(w.find('[data-testid="harness-ao-pending"]').text()).not.toContain('最久已等')
  })

  it('报告不可用与接口抛错如实显示；不可用时读不到的来源与原因照样列出', async () => {
    vi.mocked(api.fetchApprovalOversight).mockResolvedValueOnce(report({
      available: false,
      sources: { decisions: 'failed', pending: 'failed', approvalLog: 'failed' },
      problems: { decisions: '决策账窗口内的 1 个日文件都读不到（policy-decisions-2026-12-19.jsonl），本次没有读数' },
    }) as any)
    const w = await mountSection()
    await flushPromises()
    expect(w.find('[data-testid="harness-ao-unavailable"]').text()).toBe('判断负载读数不可用')
    expect(w.find('[data-testid="harness-ao-summary"]').exists()).toBe(false)
    expect(w.find('[data-testid="harness-ao-limits"]').exists()).toBe(false)
    expect(w.find('[data-testid="harness-ao-problems"]').text()).toContain('决策账窗口内的 1 个日文件都读不到')
    w.unmount()

    vi.mocked(api.fetchApprovalOversight).mockRejectedValueOnce(new Error('network down'))
    const err = await mountSection()
    await flushPromises()
    expect(err.find('[data-testid="harness-ao-error"]').text()).toBe('加载失败：network down')
    err.unmount()
  })

  it('三个来源都读到了但没有记录：提示没有记录，数字照实是 0，不说「不可用」', async () => {
    vi.mocked(api.fetchApprovalOversight).mockResolvedValueOnce(report({
      sources: { decisions: 'ok', pending: 'ok', approvalLog: 'ok' },
      decisions: { available: false, analyzed: 0, total: 0, truncated: false, withoutSession: 0, allow: 0, deny: 0, approvalDemand: 0 },
      byDay: [], byRule: [], byTool: [], bySession: [], storms: 0,
      pending: { total: 0, byRisk: { high: 0, medium: 0, low: 0 }, oldestAgeMinutes: null, over24h: 0 },
      noteCoverage: { humanRejections: 0, withNote: 0, rate: null },
    }) as any)
    const w = await mountSection()
    await flushPromises()
    expect(w.find('[data-testid="harness-ao-unavailable"]').exists()).toBe(false)
    expect(w.find('[data-testid="harness-ao-nodata"]').text()).toContain('窗口内没有执法决策记录')
    expect(w.find('[data-testid="harness-ao-demand"]').text()).toBe('0')
    expect(w.find('[data-testid="harness-ao-pending"]').text()).toBe('待处理 0')
    expect(w.find('[data-testid="harness-ao-problems"]').exists()).toBe(false)
    // 四个分布都没有记录时各自写「没有记录」，不留空白；零匹配等于没检查。
    expect(w.findAll('.ao__empty')).toHaveLength(4)
    w.unmount()
  })

  it('来源读不到：由它算出的数字不显示成 0，写「读不到」并给出原因；决策账读不到时不再说「没有记录」', async () => {
    const zero = { available: false, analyzed: 0, total: 0, truncated: false, withoutSession: 0, allow: 0, deny: 0, approvalDemand: 0 }
    const empty = { byDay: [], byRule: [], byTool: [], bySession: [], storms: 0 }
    vi.mocked(api.fetchApprovalOversight).mockResolvedValueOnce(report({
      ...empty,
      decisions: zero,
      sources: { decisions: 'failed', pending: 'ok', approvalLog: 'ok' },
      problems: { decisions: '决策账窗口内的 1 个日文件都读不到（policy-decisions-2026-12-19.jsonl），本次没有读数' },
    }) as any)
    const ledger = await mountSection()
    await flushPromises()
    expect(ledger.find('[data-testid="harness-ao-decisions-failed"]').text()).toBe('执法决策账读不到：人审需求与按规则、按日、按工具、按会话的分布，本次没有读数')
    expect(ledger.find('[data-testid="harness-ao-demand"]').exists()).toBe(false)
    expect(ledger.find('[data-testid="harness-ao-rules"]').exists()).toBe(false)
    expect(ledger.find('[data-testid="harness-ao-nodata"]').exists()).toBe(false)
    expect(ledger.find('[data-testid="harness-ao-problems"]').text()).toContain('都读不到')
    // 其余两个来源读到了，照常显示。
    expect(ledger.find('[data-testid="harness-ao-pending"]').text()).toContain('4')
    expect(ledger.find('[data-testid="harness-ao-note"]').text()).toContain('2 / 5（40%）')
    ledger.unmount()

    vi.mocked(api.fetchApprovalOversight).mockResolvedValueOnce(report({
      sources: { decisions: 'degraded', pending: 'failed', approvalLog: 'failed' },
      problems: {
        decisions: '决策账有 3 行损坏被跳过，窗口内的条数可能偏少',
        pending: '审批收件箱读取失败：EACCES',
        approvalLog: '审批历史解析失败，加载器已把原文件隔离',
      },
    }) as any)
    const part = await mountSection()
    await flushPromises()
    expect(part.find('[data-testid="harness-ao-decisions-degraded"]').text()).toBe('有记录没读到，条数可能偏少')
    expect(part.find('[data-testid="harness-ao-demand"]').text()).toBe('31')
    expect(part.find('[data-testid="harness-ao-pending-unreadable"]').text()).toBe('读不到')
    expect(part.find('[data-testid="harness-ao-pending"]').text()).not.toContain('最久已等')
    expect(part.find('[data-testid="harness-ao-note"]').text()).toBe('人否决时留了理由 读不到')
    part.unmount()

    vi.mocked(api.fetchApprovalOversight).mockResolvedValueOnce(report({
      sources: { decisions: 'ok', pending: 'degraded', approvalLog: 'ok' },
      problems: { pendingSources: 'kanban-decision（pay）读不到：板库不可用' },
    }) as any)
    const inbox = await mountSection()
    await flushPromises()
    expect(inbox.find('[data-testid="harness-ao-pending"]').text()).toContain('4')
    expect(inbox.find('[data-testid="harness-ao-pending-degraded"]').text()).toBe('（有记录没读到，条数可能偏少）')
    inbox.unmount()
  })

  it('有待处理项没有可用的创建时刻时提示条数；全部没有时刻时只提示条数，不显示最久等待', async () => {
    vi.mocked(api.fetchApprovalOversight).mockResolvedValueOnce(report({
      pending: { total: 3, byRisk: { high: 0, medium: 3, low: 0 }, oldestAgeMinutes: 1500, over24h: 1, withoutTimestamp: 1 },
    }) as any)
    const some = await mountSection()
    await flushPromises()
    expect(some.find('[data-testid="harness-ao-pending"]').text()).toContain('25.0 小时')
    expect(some.find('[data-testid="harness-ao-pending-no-time"]').text()).toBe('待处理里另有 1 条没有可用的创建时刻，算不出等待时长')
    some.unmount()

    vi.mocked(api.fetchApprovalOversight).mockResolvedValueOnce(report({
      pending: { total: 2, byRisk: { high: 0, medium: 2, low: 0 }, oldestAgeMinutes: null, over24h: 0, withoutTimestamp: 2 },
    }) as any)
    const all = await mountSection()
    await flushPromises()
    expect(all.find('[data-testid="harness-ao-pending"]').text()).not.toContain('最久已等')
    expect(all.find('[data-testid="harness-ao-pending-no-time"]').text()).toBe('待处理里另有 2 条没有可用的创建时刻，算不出等待时长')
    all.unmount()

    // 旧服务端不带这个字段时不提示。
    const legacy = await mountSection()
    await flushPromises()
    expect(legacy.find('[data-testid="harness-ao-pending-no-time"]').exists()).toBe(false)
    legacy.unmount()
  })

  it('网络名单未配置的浏览器放行：条数大于 0 才出提示并写对条数；为 0 或旧服务端不带字段不出提示（P242 只告警）', async () => {
    const base = report().report.decisions
    vi.mocked(api.fetchApprovalOversight).mockResolvedValueOnce(report({ decisions: { ...base, unrestrictedBrowser: 3 } }) as any)
    const w = await mountSection()
    await flushPromises()
    expect(w.find('[data-testid="harness-ao-unrestricted-browser"]').text()).toBe('窗口内有 3 次浏览器目标放行时网络名单未配置，没有判目标域名；配置 HERMES_BROWSER_ALLOWLIST 或 HERMES_BROWSER_DENYLIST 后才会判')
    w.unmount()

    for (const decisions of [{ ...base, unrestrictedBrowser: 0 }, base]) {
      vi.mocked(api.fetchApprovalOversight).mockResolvedValueOnce(report({ decisions }) as any)
      const x = await mountSection()
      await flushPromises()
      expect(x.find('[data-testid="harness-ao-unrestricted-browser"]').exists()).toBe(false)
      x.unmount()
    }
  })

  it('英文界面恰好一条没有可用的创建时刻时用单数句；两条以上用复数句；拼在词条外的标点是半角', async () => {
    // 把桩的界面语言切到英文再挂载（区块监听语言切换会重新取数，所以先切语言、等一轮再挂），
    // 量完切回。
    stubLocale().value = 'en-US'
    await flushPromises()
    try {
      vi.mocked(api.fetchApprovalOversight).mockResolvedValueOnce(report({
        pending: { total: 3, byRisk: { high: 0, medium: 3, low: 0 }, oldestAgeMinutes: 1500, over24h: 1, withoutTimestamp: 1 },
        decisions: { ...report().report.decisions, unrestrictedBrowser: 1 },
      }) as any)
      const one = await mountSection()
      await flushPromises()
      expect(one.find('.ao__title').text()).toBe('Judgment Load')
      const flat = (sel: string) => one.find(sel).text().replace(/\s+/g, ' ').trim()
      expect(flat('[data-testid="harness-ao-pending"]')).toBe('Pending 3 (Longest wait 25.0 h), 1 over 24 hours')
      expect(flat('[data-testid="harness-ao-note"]')).toBe('Human rejections with a reason 2 / 5 (40%)')
      expect(flat('[data-testid="harness-ao-unrestricted-browser"]')).toBe('1 browser target was allowed in the window with no network list configured, so its target domain was not checked; set HERMES_BROWSER_ALLOWLIST or HERMES_BROWSER_DENYLIST to have it checked')
      expect(one.find('[data-testid="harness-ao-pending-no-time"]').text()).toBe('1 more pending item has no usable creation time, so its wait cannot be measured')
      one.unmount()

      vi.mocked(api.fetchApprovalOversight).mockResolvedValueOnce(report({
        pending: { total: 2, byRisk: { high: 0, medium: 2, low: 0 }, oldestAgeMinutes: null, over24h: 0, withoutTimestamp: 2 },
        decisions: { ...report().report.decisions, unrestrictedBrowser: 2 },
      }) as any)
      const two = await mountSection()
      await flushPromises()
      expect(two.find('[data-testid="harness-ao-pending-no-time"]').text()).toBe('2 more pending items have no usable creation time, so their wait cannot be measured')
      expect(two.find('[data-testid="harness-ao-unrestricted-browser"]').text().replace(/\s+/g, ' ').trim()).toBe('2 browser targets were allowed in the window with no network list configured, so their target domains were not checked; set HERMES_BROWSER_ALLOWLIST or HERMES_BROWSER_DENYLIST to have them checked')
      two.unmount()
    } finally {
      stubLocale().value = 'zh-CN'
    }
  })

  it('取数带界面语言；界面语言切换后重新取数', async () => {
    const w = await mountSection()
    await flushPromises()
    expect(api.fetchApprovalOversight).toHaveBeenLastCalledWith(7, 'zh')
    stubLocale().value = 'en-US'
    await flushPromises()
    expect(api.fetchApprovalOversight).toHaveBeenLastCalledWith(7, 'en')
    expect(w.find('.ao__title').text()).toBe('Judgment Load')
    stubLocale().value = 'zh-CN'
    await flushPromises()
    expect(api.fetchApprovalOversight).toHaveBeenLastCalledWith(7, 'zh')
    w.unmount()
  })

  it('中英词条成对（approvalOversight 键在 zh/en 两侧齐备，占位符一致）', async () => {
    const { governanceMessages } = await import('@/custom/governance/i18n')
    const zh = governanceMessages.zh.governance.harness as Record<string, string>
    const en = governanceMessages.en.governance.harness as Record<string, string>
    const keys = Object.keys(zh).filter((k) => k.startsWith('approvalOversight'))
    // zh 侧前缀 approvalOversight 的词条共 36（含「读不到」三词条、「没有可用的创建时刻」两句与「网络名单未配置」提示）。
    expect(keys.length).toBeGreaterThanOrEqual(36)
    const placeholders = (s: string) => (s.match(/\{[a-z]+\}/g) ?? []).sort()
    for (const k of keys) {
      expect(typeof en[k], `en 缺 ${k}`).toBe('string')
      expect(placeholders(en[k]), `${k} 占位符两侧不一致`).toEqual(placeholders(zh[k] ?? ''))
    }
    expect(en.approvalOversightTitle).toBe('Judgment Load')
  })
})
