// 规则矩阵与运行事实区块守门（2026-12-19 L055）：四类计数、行渲染与截断提示、类别筛选改请求、
// 运行事实半区、两个请求互不拖累；中英新词条成对。
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import { governanceMessages } from '@/custom/governance/i18n'

const api = await import('@/custom/governance/api/harness')

function rules(over: Record<string, unknown> = {}) {
  return {
    ok: true,
    report: {
      available: true, generatedAt: '2026-12-19T00:00:00.000Z',
      kinds: ['gate', 'sunset', 'regression-axis', 'feature-flag'],
      rows: [
        { id: 'L0.mini', kind: 'gate', title: 'L0 迷你门', summary: '管一件事', source: { path: '.qgate/gates/g.yaml', line: 4 }, enforcedBy: 'qgate（L0）', trigger: 'pre_commit', action: '失败处置：block' },
        { id: 'a', kind: 'sunset', title: '机制退役条件：a', summary: '条件成熟即退役', source: { path: 'config/mechanism-budget.json', line: 1 }, enforcedBy: 'scripts/governance-lint.mjs --budget', action: '到 reviewBy 复审；满足条件即退役', reviewBy: '2027-01-01', retireWhen: '条件成熟即退役' },
        { id: 'vitest', kind: 'regression-axis', title: '根 vitest', summary: '覆盖 custom/**/*.test.ts', source: { path: 'config/regression-matrix.json', line: 3 }, enforcedBy: 'scripts/regression-matrix.mjs（merge；推送前：never）', action: '超时 1800000 ms' },
        { id: 'flag:pet', kind: 'feature-flag', title: '功能开关 pet', summary: '桌面宠物三件', source: { path: 'config/features.ts', line: 3 }, enforcedBy: 'config/features.ts', trigger: 'VITE_CUSTOM_PET', action: "开：显式设 'true' 才开；默认关", extra: { default: false, consumers: 4, consumerFiles: 3 } },
      ],
      stats: { total: 128, byKind: { gate: 57, sunset: 25, 'regression-axis': 26, 'feature-flag': 20 }, truncated: true },
      problems: [],
      ...over,
    },
  }
}

function runtime(over: Record<string, unknown> = {}) {
  return {
    ok: true,
    report: {
      available: true, generatedAt: '2026-12-19T00:00:00.000Z', windowDays: 30,
      sources: [
        { id: 'run-outcomes', files: 1, events: 645, bytes: 250493, truncated: false },
        { id: 'gate-runs', files: 800, events: 800, bytes: 1, truncated: true, problem: '门禁运行记录共 4412 个文件，只读最近 800 个' },
        { id: 'tool-exec-audit', files: 1, events: 0, bytes: 1, truncated: false },
      ],
      events: [],
      edges: [
        { from: 'kanban', to: 'silence', kind: 'run-outcome', count: 585, lastAt: '2026-12-18T10:00:00.000Z', evidence: [] },
        { from: 'L0.scope-check', to: 'PASS', kind: 'gate-verdict', count: 101, lastAt: null, evidence: [] },
      ],
      // 关系边被截到上限：edgesTotal 是去重后的总数，edges 是保留数
      stats: { events: 1757, edges: 67, edgesTotal: 612, files: 805, oldestAt: '2026-11-19T01:21:43.816Z', newestAt: '2026-12-18T16:05:03.449Z' },
      problems: [],
      ...over,
    },
  }
}

vi.mock('@/custom/governance/api/harness', () => ({
  fetchRuleMatrix: vi.fn(async () => rules()),
  fetchRuntimeFacts: vi.fn(async () => runtime()),
}))

const i18n = createI18n({ legacy: false, locale: 'zh-CN', messages: {} })

async function mountSection() {
  const { default: RuleMatrixSection } = await import('@/custom/governance/components/RuleMatrixSection.vue')
  return mount(RuleMatrixSection, { global: { plugins: [i18n] } })
}

beforeEach(() => { vi.clearAllMocks() })

describe('RuleMatrixSection', () => {
  it('四类计数、规则行与来源 文件:行、截断提示；运行事实半区渲染来源行与关系边', async () => {
    const w = await mountSection()
    await flushPromises()
    expect(api.fetchRuleMatrix).toHaveBeenCalledWith({})
    expect(api.fetchRuntimeFacts).toHaveBeenCalledWith()
    const kinds = w.findAll('[data-testid="harness-rule-matrix-kind"]')
    expect(kinds.map((k) => k.text().replace(/\s+/g, ' '))).toEqual(['门禁 57', '机制退役条件 25', '回归轴 26', '功能开关 20'])
    const rows = w.findAll('[data-testid="harness-rule-matrix-row"]')
    expect(rows).toHaveLength(4)
    expect(rows[0].text()).toContain('.qgate/gates/g.yaml:4')
    expect(rows[0].text()).toContain('失败处置：block')
    // 每条规则纵向排布：来源独占一行（带「来源」标签）、执行方在标题右侧、触发与处置带标签
    expect(rows[0].find('[data-testid="harness-rule-matrix-source"]').text()).toBe('来源：.qgate/gates/g.yaml:4')
    expect(rows[0].find('.rm__tag').text()).toBe('qgate（L0）')
    expect(rows[0].findAll('.rm__terms span').map((x) => x.text())).toEqual(['触发/条件：pre_commit', '处置/退役：失败处置：block'])
    expect(w.find('table.rm__table:not(.rm__table--sources)').exists()).toBe(false)
    expect(rows[1].text()).toContain('2027-01-01')
    expect(w.find('[data-testid="harness-rule-matrix-more"]').text()).toBe('还有 124 条未展示')

    const facts = w.find('[data-testid="harness-runtime-facts"]')
    expect(facts.text()).toContain('最近 30 天')
    const sources = w.findAll('[data-testid="harness-runtime-source"]')
    expect(sources.map((s) => s.find('.rm__name').text())).toEqual(['运行结果', '门禁运行记录', '工具执行审计'])
    expect(sources[1].text()).toContain('已截断')
    expect(w.text()).toContain('只读最近 800 个')
    // 「共 N 条边」说总数，不说保留数；时间标明是 UTC
    expect(w.text()).toContain('共 612 条边')
    expect(w.text()).not.toContain('共 67 条边')
    const edges = w.findAll('[data-testid="harness-runtime-edge"]')
    expect(edges.map((e) => e.text().replace(/\s+/g, ' '))).toEqual(['kanban → silence运行结果 × 585 · 2026-12-18 10:00 UTC', 'L0.scope-check → PASS门禁裁决 × 101 · —'])
  })

  it('点类别 chip 改变请求参数并高亮，行随之减少而四类计数不变；再点取消恢复', async () => {
    const w = await mountSection()
    await flushPromises()
    expect(w.findAll('[data-testid="harness-rule-matrix-row"]')).toHaveLength(4)
    // 服务端按类别筛选只返回该类的行，byKind 仍是四类全量计数
    vi.mocked(api.fetchRuleMatrix).mockResolvedValueOnce(rules({
      kinds: ['gate'],
      rows: [rules().report.rows[0]],
      stats: { total: 1, byKind: { gate: 57, sunset: 25, 'regression-axis': 26, 'feature-flag': 20 }, truncated: false },
    }) as never)
    const gates = w.findAll('[data-testid="harness-rule-matrix-kind"]')[0]
    await gates.trigger('click')
    await flushPromises()
    expect(api.fetchRuleMatrix).toHaveBeenLastCalledWith({ kind: 'gate' })
    expect(w.find('[data-testid="harness-rule-matrix-kind"][data-kind="gate"]').classes()).toContain('rm__chip--on')
    expect(api.fetchRuleMatrix).toHaveBeenCalledTimes(2)
    expect(w.findAll('[data-testid="harness-rule-matrix-row"]')).toHaveLength(1)
    expect(w.findAll('[data-testid="harness-rule-matrix-kind"]').map((k) => k.text().replace(/\s+/g, ' '))).toEqual(['门禁 57', '机制退役条件 25', '回归轴 26', '功能开关 20'])
    expect(w.find('[data-testid="harness-rule-matrix-more"]').exists()).toBe(false)
    await gates.trigger('click')
    await flushPromises()
    expect(api.fetchRuleMatrix).toHaveBeenLastCalledWith({})
    expect(w.findAll('[data-testid="harness-rule-matrix-row"]')).toHaveLength(4)
  })

  it('规则来源不可用显示问题；规则接口失败不影响运行事实半区；运行事实不可用只显示说明', async () => {
    vi.mocked(api.fetchRuleMatrix).mockResolvedValueOnce({ ok: true, report: { available: false, generatedAt: '', kinds: [], rows: [], stats: { total: 0, byKind: { gate: 0, sunset: 0, 'regression-axis': 0, 'feature-flag': 0 }, truncated: false }, problems: ['门禁来源缺席', '来源缺席或不是普通文件：config/mechanism-budget.json'] } } as never)
    const w = await mountSection()
    await flushPromises()
    expect(w.find('[data-testid="harness-rule-matrix-error"]').text()).toContain('门禁来源缺席')
    expect(w.findAll('[data-testid="harness-runtime-edge"]')).toHaveLength(2)

    vi.mocked(api.fetchRuleMatrix).mockRejectedValueOnce(new Error('后端重启中'))
    vi.mocked(api.fetchRuntimeFacts).mockResolvedValueOnce({ ok: true, report: { available: false, generatedAt: '', windowDays: 30, sources: [], events: [], edges: [], stats: { events: 0, edges: 0, files: 0, oldestAt: null, newestAt: null }, problems: ['窗口内没有任何运行记录（六个来源都没有可读记录）'] } } as never)
    const w2 = await mountSection()
    await flushPromises()
    expect(w2.find('[data-testid="harness-rule-matrix-error"]').text()).toBe('规则矩阵加载失败：后端重启中')
    expect(w2.find('[data-testid="harness-runtime-facts-error"]').text()).toContain('窗口内没有任何运行记录')
    expect(w2.findAll('[data-testid="harness-runtime-source"]')).toHaveLength(0)
  })

  it('摘要为空的规则行不渲染空的「管什么」行，来源与触发处置照常', async () => {
    const base = rules()
    vi.mocked(api.fetchRuleMatrix).mockResolvedValueOnce({ ...base, report: { ...base.report, rows: [{ ...base.report.rows[0], summary: '' }] } } as never)
    const w = await mountSection()
    await flushPromises()
    const row = w.find('[data-testid="harness-rule-matrix-row"]')
    expect(row.findAll('.rm__text')).toHaveLength(0)
    expect(row.find('[data-testid="harness-rule-matrix-source"]').text()).toBe('来源：.qgate/gates/g.yaml:4')
    expect(row.findAll('.rm__terms span')).toHaveLength(2)
  })

  it('规则为空显示空态；中英词条成对', async () => {
    vi.mocked(api.fetchRuleMatrix).mockResolvedValueOnce(rules({ rows: [], stats: { total: 0, byKind: { gate: 0, sunset: 0, 'regression-axis': 0, 'feature-flag': 0 }, truncated: false } }) as never)
    const w = await mountSection()
    await flushPromises()
    expect(w.find('[data-testid="harness-rule-matrix-empty"]').text()).toBe('没有读到规则声明')
    const pick = (m: Record<string, string>, prefixes: string[]): string[] => Object.keys(m).filter((k) => prefixes.some((p) => k.startsWith(p))).sort()
    for (const prefixes of [['ruleMatrix'], ['runtimeFacts']]) {
      expect(pick(governanceMessages.en.governance.harness, prefixes)).toEqual(pick(governanceMessages.zh.governance.harness, prefixes))
    }
  })
})
