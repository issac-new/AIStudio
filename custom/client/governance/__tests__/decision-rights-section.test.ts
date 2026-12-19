// 判断权地图区块守门（2026-12-19 吸收 L054）：节标题与判定词走词条、未配置与读取失败如实显示、
// 总闸关闭时逐行标「未参与」、接口失败显示错误行；中英词条成对；取数带界面语言、切换后重取。
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'

const api = await import('@/custom/governance/api/harness')

vi.mock('@/custom/governance/api/harness', () => ({
  fetchDecisionRights: vi.fn(),
}))

// 全局 setup 的 useI18n 桩没有 locale。本文件换成带 locale 的响应式桩，量得到「取数带界面语言、
// 界面语言切换后重新取数」（2026-12-19 L054 后续批）。
const i18nStub = vi.hoisted(() => ({ locale: undefined as unknown }))
vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  const { reactive } = await import('vue')
  i18nStub.locale ??= reactive({ value: 'zh-CN' })
  return { ...actual, useI18n: () => ({ t: (key: string) => key, locale: i18nStub.locale }) }
})
const stubLocale = (): { value: string } => i18nStub.locale as { value: string }

const i18n = createI18n({ legacy: false, locale: 'zh-CN', messages: {} })

async function mountSection() {
  const { default: DecisionRightsSection } = await import('@/custom/governance/components/DecisionRightsSection.vue')
  return mount(DecisionRightsSection, { global: { plugins: [i18n] } })
}

const report = (over: Record<string, any> = {}) => ({
  ok: true,
  report: {
    available: true,
    generatedAt: 1766092800000,
    enforceOn: true,
    approvalClassRules: ['mode-needs-approval', 'ladder-approval-point', 'policy-require-approval', 'proactivity-draft-cap'],
    sections: [
      {
        id: 'master', order: 0, available: true, source: 'enforce-gate.ts toolEnforceOn',
        rows: [{ id: 'master', subject: '工具执法总闸', decider: 'policy', decision: 'on', boundary: '缺省开', escalation: '设 HERMES_TOOL_ENFORCE', rules: ['master-off'], active: true }],
      },
      {
        id: 'tool-policy', order: 6, available: true, source: '仓内默认策略包 config/default-tool-policies.json',
        rows: [
          { id: 'policy:ask-git-push', subject: '推送先审', decider: 'human', decision: 'require_approval', boundary: '类别 执行类；参数匹配 /git\\s+push/', escalation: '批准后重试即放行（一单一执行）', rules: ['policy-require-approval'] },
          { id: 'policy:deny-secret-read', subject: '凭证红线', decider: 'policy', decision: 'deny', boundary: '类别 读类', escalation: '不可经审批放行', owner: '李四', rules: ['policy-deny'] },
        ],
      },
      {
        id: 'budget', order: 5, available: true, source: 'HERMES_BUDGET_ENFORCE',
        rows: [{ id: 'budget', subject: '当日预算耗尽', decider: 'policy', decision: 'block', boundary: '未开预算执法', rules: ['budget-exceeded'], active: false }],
      },
      { id: 'autonomy-ladder', order: 8, available: false, note: '未配置自治阶梯', source: 'autonomyladder', rows: [] },
      { id: 'responsibility-cards', order: null, available: false, problem: '身份册读取失败：磁盘不可读', source: 'agentidentity 责任卡', rows: [] },
    ],
    ...over,
  },
})

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(api.fetchDecisionRights).mockResolvedValue(report() as any)
})

describe('DecisionRightsSection', () => {
  it('节标题与判定词走词条；未配置的节显示原因；带责任人的行显示责任人', async () => {
    const w = await mountSection()
    await flushPromises()
    expect(api.fetchDecisionRights).toHaveBeenCalledTimes(1)
    const sections = w.findAll('[data-testid="harness-dr-section"]')
    expect(sections.map((s) => s.attributes('data-section-id'))).toEqual(['master', 'tool-policy', 'budget', 'autonomy-ladder', 'responsibility-cards'])
    const names = sections.map((s) => s.find('.dr__name').text())
    expect(names).toEqual(['执法总闸', '工具策略', '预算', '自治阶梯', '责任卡'])
    // 节次序号照实显示；责任卡不在执法顺序里，没有次序号。
    expect(sections.map((s) => s.find('.dr__order').exists())).toEqual([true, true, true, true, false])
    expect(sections[0].find('.dr__order').text()).toBe('0')

    const policyRows = sections[1].findAll('[data-testid="harness-dr-row"]')
    expect(policyRows.map((r) => r.attributes('data-row-id'))).toEqual(['policy:ask-git-push', 'policy:deny-secret-read'])
    expect(policyRows[0].text()).toContain('推送先审')
    expect(policyRows[0].text()).toContain('须人审')
    expect(policyRows[0].text()).toContain('批准后重试即放行')
    expect(policyRows[0].find('.dr__decider').classes()).toContain('dr__decider--human')
    expect(policyRows[1].text()).toContain('凭证红线')
    expect(policyRows[1].text()).toContain('拒绝')
    expect(policyRows[1].text()).toContain('硬性规定')
    expect(policyRows[1].text()).toContain('李四')

    // 状态字只写「未配置」，原因在下一行，不重复长句。
    expect(sections[3].find('[data-testid="harness-dr-status"]').text()).toBe('未配置')
    expect(sections[3].find('[data-testid="harness-dr-note"]').text()).toBe('未配置自治阶梯')
    expect(sections[1].find('[data-testid="harness-dr-status"]').text()).toBe('2 行')
    // 没填「怎样上报」的格显示破折号，不留空。
    const budgetRow = sections[2].find('[data-testid="harness-dr-row"]')
    expect(budgetRow.text()).toContain('—')
  })

  it('规则当前不参与判定时逐行标「未参与」', async () => {
    const w = await mountSection()
    await flushPromises()
    const inactive = w.findAll('[data-testid="harness-dr-inactive"]')
    expect(inactive).toHaveLength(1)
    const row = inactive[0]!.element.closest('tr')!
    expect(row.getAttribute('data-row-id')).toBe('budget')
    expect(row.classList.contains('dr__row--inactive')).toBe(true)
    expect(inactive[0]!.text()).toBe('未参与')
  })

  it('总闸关闭时顶部亮提示，服务端标为不参与判定的行逐行带「未参与」', async () => {
    const base = report()
    // 服务端在总闸关闭时会把除总闸行之外的每一行标成不参与判定；区块只如实渲染。
    const off = {
      ...base,
      report: {
        ...base.report,
        enforceOn: false,
        sections: base.report.sections.map((s: Record<string, any>) => (
          s.order === 0 ? s : { ...s, rows: s.rows.map((r: Record<string, any>) => ({ ...r, active: false })) }
        )),
      },
    }
    vi.mocked(api.fetchDecisionRights).mockResolvedValueOnce(off as any)
    const w = await mountSection()
    await flushPromises()
    expect(w.find('[data-testid="harness-dr-enforce-off"]').text()).toBe('执法总闸关闭：下面各节的规则都不参与判定')
    const rows = w.findAll('[data-testid="harness-dr-row"]')
    expect(rows).toHaveLength(4)
    expect(w.findAll('[data-testid="harness-dr-inactive"]')).toHaveLength(3)
  })

  it('来源读取失败：节状态标「读取失败」并显示原因', async () => {
    const w = await mountSection()
    await flushPromises()
    const cards = w.findAll('[data-testid="harness-dr-section"]').find((s) => s.attributes('data-section-id') === 'responsibility-cards')!
    expect(cards.find('[data-testid="harness-dr-status"]').text()).toBe('读取失败')
    expect(cards.find('[data-testid="harness-dr-problem"]').text()).toBe('身份册读取失败：磁盘不可读')
  })

  it('报告不可用、接口抛错都如实显示；刷新会重新取数', async () => {
    vi.mocked(api.fetchDecisionRights).mockResolvedValueOnce(report({ available: false, sections: [] }) as any)
    const w = await mountSection()
    await flushPromises()
    expect(w.find('[data-testid="harness-dr-unavailable"]').text()).toBe('判断权地图不可用')
    expect(w.find('[data-testid="harness-dr-section"]').exists()).toBe(false)
    w.unmount()

    vi.mocked(api.fetchDecisionRights).mockRejectedValueOnce(new Error('gateway down'))
    const err = await mountSection()
    await flushPromises()
    expect(err.find('[data-testid="harness-dr-error"]').text()).toBe('加载失败：gateway down')
    err.unmount()

    const ok = await mountSection()
    await flushPromises()
    await ok.find('[data-testid="harness-dr-refresh"]').trigger('click')
    await flushPromises()
    expect(api.fetchDecisionRights).toHaveBeenCalledTimes(4)
    ok.unmount()
  })

  it('取数带界面语言；界面语言切换后重新取数', async () => {
    const w = await mountSection()
    await flushPromises()
    expect(api.fetchDecisionRights).toHaveBeenLastCalledWith('zh')
    stubLocale().value = 'en-US'
    await flushPromises()
    expect(api.fetchDecisionRights).toHaveBeenLastCalledWith('en')
    expect(w.find('.dr__title').text()).toBe('Decision Rights Map')
    stubLocale().value = 'zh-CN'
    await flushPromises()
    expect(api.fetchDecisionRights).toHaveBeenLastCalledWith('zh')
    w.unmount()
  })

  it('中英词条成对（decisionRights 键在 zh/en 两侧齐备）', async () => {
    const { governanceMessages } = await import('@/custom/governance/i18n')
    const zh = governanceMessages.zh.governance.harness as Record<string, string>
    const en = governanceMessages.en.governance.harness as Record<string, string>
    const keys = Object.keys(zh).filter((k) => k.startsWith('decisionRights'))
    // 标题与说明 3、谁来做 3、状态与表头 11、节标题 12、判定词 14，共 43。
    expect(keys.length).toBeGreaterThanOrEqual(43)
    for (const k of keys) {
      expect(typeof en[k], `en 缺 ${k}`).toBe('string')
      expect(en[k].length, `en 空 ${k}`).toBeGreaterThan(0)
    }
    // 词条里的占位符两侧要一致，替换时才不会留下裸的 {n}。
    expect(zh.decisionRightsRows).toContain('{n}')
    expect(en.decisionRightsRows).toContain('{n}')
    expect(en.decisionRightsTitle).toBe('Decision Rights Map')
  })
})
