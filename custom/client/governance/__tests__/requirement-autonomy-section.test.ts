// 需求自主完成率区块守门（2026-12-19 吸收 L056）：两种口径并排渲染、阶段与不一致提示、四档分布、
// 四个介入信号、集中度、来源通道、覆盖说明、样本不足与零交付、会话库与身份台账读不到时如实显示、
// 窗口切换、失败、慢响应不覆盖新结果；中英词条成对。
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'

const api = await import('@/custom/governance/api/harness')

vi.mock('@/custom/governance/api/harness', () => ({
  fetchRequirementAutonomy: vi.fn(),
}))

const i18n = createI18n({ legacy: false, locale: 'zh-CN', messages: {} })

async function mountSection() {
  const { default: RequirementAutonomySection } = await import('@/custom/governance/components/RequirementAutonomySection.vue')
  return mount(RequirementAutonomySection, { global: { plugins: [i18n] } })
}

const reading = (over: Record<string, any> = {}) => ({
  units: 10,
  autonomous: 10,
  rate: 1,
  stage: 'full',
  median: 0,
  p90: 1,
  max: 3,
  distribution: { zero: 8, low: 2, mid: 0, high: 0 },
  interventions: { waitEpisodes: 2, needsInput: 0, humanEvents: 0, humanMessages: 0, total: 2 },
  concentration: 0.5,
  top: [],
  smallSample: false,
  ...over,
})

/** 按给定覆盖值取数并挂载，等渲染完成。 */
async function mountWith(over: Record<string, any>) {
  vi.mocked(api.fetchRequirementAutonomy).mockResolvedValue(report(over) as any)
  const w = await mountSection()
  await flushPromises()
  return w
}

const report = (over: Record<string, any> = {}) => ({
  ok: true,
  report: {
    available: true,
    generatedAt: 1766116800000,
    windowDays: 90,
    byTask: reading({ units: 1429, autonomous: 1429, distribution: { zero: 1178, low: 251, mid: 0, high: 0 }, interventions: { waitEpisodes: 251, needsInput: 18, humanEvents: 2, humanMessages: 0, total: 271 }, concentration: 0.21 }),
    bySession: reading({
      units: 872, autonomous: 813, rate: 0.932, median: 0, p90: 3, max: 566,
      distribution: { zero: 592, low: 197, mid: 24, high: 59 },
      interventions: { waitEpisodes: 200, needsInput: 18, humanEvents: 2, humanMessages: 5000, total: 5220 },
      concentration: 0.81,
      top: [
        { board: 'swarm', tasks: 12, interventions: 566, channel: 'tui' },
        { board: 'ops', tasks: 1, interventions: 40, channel: 'cron' },
      ],
    }),
    threshold: { maxInterventions: 10, halfSupervisedRate: 0.7, fullAutonomyRate: 0.9, minSample: 5 },
    sources: { kanban: 'ok', sessions: 'ok', identities: 'ok' },
    channels: [
      { source: 'tui', channel: 'human', units: 500 },
      { source: 'cron', channel: 'automation', units: 83 },
      { source: 'oneshot', channel: 'ambiguous', units: 2 },
      { source: '', channel: 'unknown', units: 5 },
    ],
    coverage: {
      kanbanDbs: 26, unreadableKanbanDbs: 0, skippedBoardDirs: 2, sessionDbs: 54, unreadableSessionDbs: 0,
      tasksTotal: 2012, deliveredTasks: 1848, inWindowTasks: 1429, discardedTasks: 124, withoutCompletionTime: 0,
      tasksWithoutSession: 848, unmatchedSessionTasks: 32, unfinishedUnits: 3, automationUnits: 83, ambiguousUnits: 2, unmatchedUnits: 5,
      instantPasses: 400, unregisteredActorEvents: 120, registeredActorEvents: 0, identities: 17, humanIdentities: 1,
    },
    limits: ['仓里没有需求实体：需求按看板任务或发起会话归并'],
    problems: {},
    ...over,
  },
})

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(api.fetchRequirementAutonomy).mockResolvedValue(report() as any)
})

describe('RequirementAutonomySection', () => {
  it('两种口径并排：比例、阶段与计数各自渲染，按发起会话在前；取数默认 90 天', async () => {
    const w = await mountSection()
    await flushPromises()
    expect(api.fetchRequirementAutonomy).toHaveBeenCalledWith(90)
    expect(w.find('[data-testid="harness-ra-session-rate"]').text()).toBe('93.2%')
    expect(w.find('[data-testid="harness-ra-session-stage"]').text()).toBe('全托管')
    expect(w.find('[data-testid="harness-ra-session-count"]').text()).toBe('813 / 872 个需求自主完成')
    expect(w.find('[data-testid="harness-ra-task-rate"]').text()).toBe('100.0%')
    expect(w.find('[data-testid="harness-ra-task-stage"]').text()).toBe('全托管')
    expect(w.find('[data-testid="harness-ra-task-count"]').text()).toBe('1429 / 1429 个任务自主完成')
    // 文章口径的三个数写在副标题里。
    const sub = w.find('.ra__sub').text()
    expect(sub).toContain('不超过 10 次')
    expect(sub).toContain('超过 90.0% 判全托管')
    expect(sub).toContain('超过 70.0% 判半托管')
    expect(w.find('[data-testid="harness-ra-window-label"]').text()).toBe('按完成时间，最近 90 天内交付的')
    expect(w.find('[data-testid="harness-ra-stage-mismatch"]').exists()).toBe(false)
  })

  it('四档分布、分位与集中度', async () => {
    const w = await mountSection()
    await flushPromises()
    const buckets = w.findAll('[data-testid="harness-ra-bucket"]')
    expect(buckets.map((b) => b.attributes('data-bucket'))).toEqual(['zero', 'low', 'mid', 'high'])
    expect(buckets.map((b) => b.find('[data-testid="harness-ra-bucket-count"]').text())).toEqual(['592', '197', '24', '59'])
    expect(buckets[0].text()).toContain('0 次')
    expect(buckets[3].text()).toContain('超过 10 次')
    // 872 个需求里 592 个零介入：条长约 67.9%；「4 至 10 次」24 个约 2.8%。
    expect(buckets[0].find('.ra__bar-fill').attributes('style')).toContain('width: 67.9%')
    expect(buckets[2].find('.ra__bar-fill').attributes('style')).toContain('width: 2.8%')
    const q = w.find('[data-testid="harness-ra-quantiles"]').text()
    expect(q).toContain('中位 0')
    expect(q).toContain('九成分位 3')
    expect(q).toContain('最大 566')
    expect(w.find('[data-testid="harness-ra-concentration"]').text()).toBe('集中度：介入最多的那 10% 需求占全部介入的 81.0%')
  })

  it('介入构成四个信号、介入最多的需求与来源通道', async () => {
    const w = await mountSection()
    await flushPromises()
    const comp = w.find('[data-testid="harness-ra-composition"]').text()
    expect(comp).toContain('停下等授权 200 段')
    expect(comp).toContain('需要人输入 18 次')
    expect(comp).toContain('登记为人的操作 2 条')
    expect(comp).toContain('会话里人发的消息 5000 条')
    const rows = w.findAll('[data-testid="harness-ra-top-row"]')
    expect(rows).toHaveLength(2)
    expect(rows[0].text()).toContain('swarm')
    expect(rows[0].text()).toContain('12 个任务，介入 566 次')
    expect(rows[0].text()).toContain('终端交互')
    expect(rows[1].text()).toContain('定时任务')
    const chips = w.findAll('[data-testid="harness-ra-channel"]').map((c) => c.text())
    expect(chips).toEqual(['终端交互（人在对话）500', '定时任务（自动化）83', '一次性运行（分不清）2', '没有来源会话，或会话库里找不到 5'])
  })

  it('覆盖说明只列本窗口里确实有的项', async () => {
    const w = await mountSection()
    await flushPromises()
    const lines = w.findAll('[data-testid="harness-ra-coverage"] li').map((li) => li.text())
    expect(lines).toEqual([
      '窗口内已交付 1429 个任务，读了 26 块看板',
      '5 个需求的来源会话在会话库里找不到，会话消息没有计',
      '自动化通道 83 个、一次性运行 2 个需求只数看板信号',
      '3 个需求还有未收尾的任务，没有计入',
      '另有 124 个任务被取消或未完成就归档，不算交付',
      '400 次卡在授权已在位的情况下直接通过，不算介入',
      '带操作人名字的事件里 120 条的名字没在身份台账登记，没有计',
      '没读 2 个归档目录',
    ])
  })

  it('两个口径阶段不一致时提示；只剩交付一行时不出覆盖说明', async () => {
    vi.mocked(api.fetchRequirementAutonomy).mockResolvedValue(report({
      byTask: reading({ units: 1429, autonomous: 1000, rate: 0.7, stage: 'none' }),
      coverage: { ...report().report.coverage, unmatchedUnits: 0, automationUnits: 0, ambiguousUnits: 0, unfinishedUnits: 0, discardedTasks: 0, instantPasses: 0, unregisteredActorEvents: 0, skippedBoardDirs: 0 },
    }) as any)
    const w = await mountSection()
    await flushPromises()
    expect(w.find('[data-testid="harness-ra-task-stage"]').text()).toBe('未达半托管')
    expect(w.find('[data-testid="harness-ra-stage-mismatch"]').text()).toBe('两个口径的阶段结论不一致：按发起会话是全托管，按看板任务是未达半托管')
    expect(w.find('[data-testid="harness-ra-coverage"]').exists()).toBe(false)
  })

  it('样本不足不出比例与阶段；窗口内没有已交付任务时明说', async () => {
    vi.mocked(api.fetchRequirementAutonomy).mockResolvedValue(report({ byTask: reading({ units: 3, autonomous: 3, rate: null, stage: null, smallSample: true }) }) as any)
    const w = await mountSection()
    await flushPromises()
    expect(w.find('[data-testid="harness-ra-task-rate"]').text()).toBe('样本不足：窗口内只有 3 个任务，至少要有 5 个才出比例')
    expect(w.find('[data-testid="harness-ra-task-stage"]').exists()).toBe(false)
    expect(w.find('[data-testid="harness-ra-task-count"]').text()).toBe('')
    w.unmount()

    vi.mocked(api.fetchRequirementAutonomy).mockResolvedValue(report({
      byTask: reading({ units: 0, autonomous: 0, rate: null, stage: null }),
      bySession: reading({ units: 0, autonomous: 0, rate: null, stage: null, smallSample: true, concentration: null }),
      channels: [],
      coverage: { ...report().report.coverage, inWindowTasks: 0, unmatchedUnits: 0, automationUnits: 0, ambiguousUnits: 0, unfinishedUnits: 0, discardedTasks: 0, instantPasses: 0, unregisteredActorEvents: 0, skippedBoardDirs: 0 },
    }) as any)
    const empty = await mountSection()
    await flushPromises()
    expect(empty.find('[data-testid="harness-ra-session-rate"]').text()).toBe('窗口内没有已交付的任务')
    expect(empty.find('[data-testid="harness-ra-distribution"]').exists()).toBe(false)
    expect(empty.find('[data-testid="harness-ra-coverage"]').exists()).toBe(false)
  })

  it('会话库读不到：比例照显示，但明说偏乐观；只读到一部分时提示可能偏少', async () => {
    vi.mocked(api.fetchRequirementAutonomy).mockResolvedValue(report({ sources: { kanban: 'ok', sessions: 'failed', identities: 'ok' } }) as any)
    const w = await mountSection()
    await flushPromises()
    expect(w.find('[data-testid="harness-ra-session-rate"]').text()).toBe('93.2%')
    expect(w.find('[data-testid="harness-ra-sessions-failed"]').text()).toBe('会话库读不到，没有数会话消息，这个比例偏乐观')
    w.unmount()
    vi.mocked(api.fetchRequirementAutonomy).mockResolvedValue(report({ sources: { kanban: 'ok', sessions: 'degraded', identities: 'ok' } }) as any)
    const d = await mountSection()
    await flushPromises()
    expect(d.find('[data-testid="harness-ra-sessions-failed"]').exists()).toBe(false)
    expect(d.find('[data-testid="harness-ra-sessions-degraded"]').text()).toBe('部分会话库读不到，会话消息可能偏少')
    // 会话库读不到时通道不写成「没有来源会话」。
    const failedView = await mountWith({ sources: { kanban: 'ok', sessions: 'failed', identities: 'ok' } })
    expect(failedView.findAll('[data-testid="harness-ra-channel"]').at(-1)?.text()).toBe('来源会话读不到 5')
  })

  it('身份台账读不到：「登记为人的操作」显示读不到，不显示成 0', async () => {
    vi.mocked(api.fetchRequirementAutonomy).mockResolvedValue(report({ sources: { kanban: 'ok', sessions: 'ok', identities: 'failed' } }) as any)
    const w = await mountSection()
    await flushPromises()
    const items = w.findAll('[data-testid="harness-ra-composition"] .ra__stat')
    const events = items.filter((i) => i.text().startsWith('登记为人的操作'))
    expect(events).toHaveLength(1)
    expect(events[0].text()).toContain('读不到')
    expect(events[0].classes()).toContain('ra__unreadable')
  })

  it('接口报不可用时如实显示；读不到的来源与原因在两种状态下都看得见', async () => {
    vi.mocked(api.fetchRequirementAutonomy).mockResolvedValue(report({ available: false, sources: { kanban: 'failed', sessions: 'ok', identities: 'ok' }, problems: { kanban: '26 个看板库都读不到' } }) as any)
    const w = await mountSection()
    await flushPromises()
    expect(w.find('[data-testid="harness-ra-unavailable"]').text()).toBe('需求自主完成率读数不可用')
    expect(w.find('[data-testid="harness-ra-by-session"]').exists()).toBe(false)
    expect(w.find('[data-testid="harness-ra-problems"]').text()).toContain('kanban：26 个看板库都读不到')
  })

  it('窗口切换带上天数；接口失败显示原因', async () => {
    const w = await mountSection()
    await flushPromises()
    const buttons = w.findAll('[data-testid="harness-ra-window"]')
    expect(buttons.map((b) => b.text())).toEqual(['最近 30 天', '最近 90 天', '最近一年'])
    await buttons[0].trigger('click')
    await flushPromises()
    expect(api.fetchRequirementAutonomy).toHaveBeenLastCalledWith(30)
    vi.mocked(api.fetchRequirementAutonomy).mockRejectedValueOnce(new Error('网络断了'))
    await w.find('[data-testid="harness-ra-refresh"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="harness-ra-error"]').text()).toBe('加载失败：网络断了')
    expect(w.find('[data-testid="harness-ra-by-session"]').exists()).toBe(false)
  })

  it('慢响应回来时不覆盖更新的结果', async () => {
    let resolveSlow: (v: any) => void = () => {}
    vi.mocked(api.fetchRequirementAutonomy)
      .mockImplementationOnce(() => new Promise((r) => { resolveSlow = r }))
      .mockResolvedValueOnce(report({ windowDays: 30, bySession: reading({ units: 30, autonomous: 30, rate: 1 }) }) as any)
    const w = await mountSection()
    await buttons(w)
    await flushPromises()
    expect(w.find('[data-testid="harness-ra-session-count"]').text()).toBe('30 / 30 个需求自主完成')
    resolveSlow(report({ windowDays: 90, bySession: reading({ units: 872, autonomous: 100, rate: 0.115, stage: 'none' }) }))
    await flushPromises()
    expect(w.find('[data-testid="harness-ra-session-count"]').text()).toBe('30 / 30 个需求自主完成')
  })

  it('中英词条成对（requirementAutonomy 键在 zh/en 两侧齐备，占位符一致）；通道与阶段词表两侧键一致', async () => {
    const { governanceMessages } = await import('@/custom/governance/i18n')
    const zh = governanceMessages.zh.governance.harness as Record<string, string>
    const en = governanceMessages.en.governance.harness as Record<string, string>
    const keys = Object.keys(zh).filter((k) => k.startsWith('requirementAutonomy'))
    expect(keys.length).toBeGreaterThanOrEqual(55)
    const placeholders = (s: string) => (s.match(/\{[a-z]+\}/g) ?? []).sort()
    for (const k of keys) {
      expect(typeof en[k], `en 缺 ${k}`).toBe('string')
      expect(placeholders(en[k]), `${k} 占位符两侧不一致`).toEqual(placeholders(zh[k] ?? ''))
    }
    expect(en.requirementAutonomyTitle).toBe('Requirement Autonomy')
    const { autonomyLabels } = await import('@/custom/governance/autonomy-labels')
    const zl = autonomyLabels('zh-CN')
    const el = autonomyLabels('en-US')
    for (const group of ['channel', 'channelClass', 'stage'] as const) {
      expect(Object.keys(el[group]).sort(), `${group} 两侧键不一致`).toEqual(Object.keys(zl[group]).sort())
      for (const key of Object.keys(zl[group])) expect(el[group][key], `${group}.${key} 英文为空`).not.toBe('')
    }
    expect(zl.channel.cron).toBe('定时任务')
    expect(el.stage.full).toBe('Fully managed')
  })
})

async function buttons(w: Awaited<ReturnType<typeof mountSection>>): Promise<void> {
  const b = w.find('[data-testid="harness-ra-window"][data-days="30"]')
  await b.trigger('click')
}
