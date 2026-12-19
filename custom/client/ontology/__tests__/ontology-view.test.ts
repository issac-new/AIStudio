// @vitest-environment jsdom
// 本体工作台视图冒烟：挂载 + 概览统计卡 + 页签切换（模式页类型卡渲染——
// 防 computed<泛型> 编译拆链回归：曾产出 "computed < Array(() =>" 使 v-for 恒空，
// 浏览器走查抓到；本测试在 jsdom 用真编译产物锚同一断言）+ 数据契约预检路径。
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createRouter, createMemoryHistory } from 'vue-router'

vi.mock('vue-i18n', () => ({ useI18n: () => ({ locale: { value: 'zh' } }) }))
// 登录态只用到「是不是超管」；用例里按需拨动（纠偏提取是超管写面）
const authState = vi.hoisted(() => ({ super: true }))
vi.mock('@/stores/hermes/auth', () => ({
  useAuthStore: () => ({ get isSuperAdmin() { return authState.super } }),
}))
const { flowMount } = vi.hoisted(() => ({ flowMount: vi.fn() }))
vi.mock('@vue-flow/core', () => ({
  VueFlow: {
    name: 'VueFlow', props: ['nodes', 'edges', 'defaultViewport', 'minZoom', 'zoomOnScroll', 'panOnScroll'],
    mounted() { flowMount() },
    template: '<div class="vue-flow-stub" />',
  },
}))
vi.mock('@/custom/ontology/api', () => ({
  ontologyApi: {
    getSpec: vi.fn(),
    listInstances: vi.fn(),
    validate: vi.fn(),
    createInstance: vi.fn(),
    replaceInstance: vi.fn(),
    deleteInstance: vi.fn(),
    listVersions: vi.fn(),
    rollback: vi.fn(),
    resetSeed: vi.fn(),
    saveSpec: vi.fn(),
    exportText: vi.fn(),
    getFiboPack: vi.fn(),
    importFibo: vi.fn(),
  },
  constraintsApi: {
    list: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
    preview: vi.fn(),
    extract: vi.fn(),
  },
  parseList: (v: string) => v.split(/[,，;；\s]+/).map((s: string) => s.trim()).filter(Boolean),
}))
// @/api/client 被 api.ts 引用——mock 掉 request（不被直接使用但防链式副作用）
vi.mock('@/api/client', () => ({ request: vi.fn(), getBaseUrlValue: () => '' }))

import OntologyView from '@/custom/ontology/views/OntologyView.vue'
import { seedSpec, seedInstances } from '../../../server/ontology/ontology-seed'
import { ontologyApi as apiMocks, constraintsApi as ctrMocks } from '@/custom/ontology/api'
import { ontologyMessages } from '@/custom/ontology/i18n'

function keyPaths(obj: Record<string, unknown>, base = ''): string[] {
  return Object.entries(obj).flatMap(([k, v]) => {
    const p = base ? `${base}.${k}` : k
    return v && typeof v === 'object' ? keyPaths(v as Record<string, unknown>, p) : [p]
  })
}

describe('i18n 键齐平（zh/en 词面守门）', () => {
  it('zh 与 en 键路径完全一致', () => {
    expect(keyPaths(ontologyMessages.en as never)).toEqual(keyPaths(ontologyMessages.zh as never))
  })
})

function mountView() {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { template: '<div/>' } }] })
  return mount(OntologyView, { global: { plugins: [router] } })
}

beforeEach(() => {
  vi.clearAllMocks()
  apiMocks.getSpec.mockResolvedValue({
    ok: true, spec: seedSpec(0), stats: { typeCount: 16, dataPropCount: 51, objPropCount: 12, axiomCount: 6, instanceCount: 2 },
    health: { error: 0, warning: 0, info: 0 },
  })
})

describe('OntologyView 冒烟', () => {
  it('挂载出概览：统计卡 + 零违规徽标 + 版本 IRI', async () => {
    const w = mountView()
    await flushPromises()
    expect(w.find('[data-testid="ontology-view"]').exists()).toBe(true)
    const cards = w.findAll('.onto-card')
    expect(cards.length).toBe(5)
    expect(cards[0].text()).toContain('16')
    expect(w.find('[data-testid="ontology-health-clean"]').exists()).toBe(true)
    expect(w.text()).toContain('/v1')
  })

  it('模式页：四组类型卡渲染（computed 无泛型编译链守门）', async () => {
    const w = mountView()
    await flushPromises()
    await w.find('[data-testid="onto-tab-schema"]').trigger('click')
    expect(w.find('[data-testid="onto-type-Task"]').exists()).toBe(true)
    expect(w.find('[data-testid="onto-type-Agent"]').exists()).toBe(true)
    expect(w.findAll('.onto-group').length).toBe(4)
    // 对象属性表带 Domain/Range
    expect(w.text()).toContain('assignedTo')
  })

  it('实例页：预检违规路径（必填缺失 → field:required 呈现且不保存）', async () => {
    apiMocks.validate.mockResolvedValue({
      ok: true, persisted: false, count: 1,
      violations: [{ severity: 'error', code: 'field:required', subject: 'x', path: 'title', detail: '必填数据属性缺失' }],
      summary: { error: 1, warning: 0, info: 0 },
    })
    apiMocks.listInstances.mockResolvedValue({ ok: true, instances: seedInstances(0), total: 2 })
    const w = mountView()
    await flushPromises()
    await w.find('[data-testid="onto-tab-instances"]').trigger('click')
    await flushPromises()
    expect(w.text()).toContain('std-gbt-48000-3')
    await w.find('[data-testid="ontology-inst-new"]').trigger('click')
    expect(w.find('[data-testid="ontology-inst-editor"]').exists()).toBe(true)
    // 直接点保存：预检返回 error → 不提交写入
    await w.find('[data-testid="ontology-inst-save"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="ontology-editor-violations"]').text()).toContain('field:required')
    expect(apiMocks.createInstance).not.toHaveBeenCalled()
  })

  it('约束卡页签：列表渲染 + 空态（2026-10-14 阿里调研轮 D）', async () => {
    ctrMocks.list.mockResolvedValue({
      ok: true,
      cards: [{
        id: 'ctr-001', statement: '在已有 API 上扩展能力，不新增并列 API',
        scope: { columns: ['devimpl'] }, sourceAnchor: 'specs/x.md', enabled: true,
        createdAt: '2026-10-14T00:00:00Z', updatedAt: '2026-10-14T00:00:00Z',
      }],
    })
    const w = mountView()
    await flushPromises()
    await w.find('[data-testid="onto-tab-constraints"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="ontology-ctr-row-ctr-001"]').exists()).toBe(true)
    expect(w.text()).toContain('不新增并列 API')
    expect(ctrMocks.list).toHaveBeenCalled()
  })

  it('FIBO 页签：真实 IRI 目录渲染 + 导入调用（2026-10-21 深调研）', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    apiMocks.getFiboPack.mockResolvedValue({
      ok: true,
      pack: {
        id: 'fibo-finance',
        label: 'FIBO 金融域本体对齐包',
        namespace: 'https://swarm.studio/ns/fibo-alignment#',
        source: {
          repo: 'https://github.com/edmcouncil/fibo', release: 'master_2026Q3',
          releasedAt: '2026-10-20', retrievedAt: '2026-10-21', license: 'MIT', viewer: '', spec: '',
        },
        counts: { concepts: 37, fibo: 33, commons: 2, localExtensions: 2, objectProperties: 21, axioms: 16 },
        modules: [],
        concepts: [{
          id: 'Payment', label: 'payment', labelZh: '支付',
          definitionZh: '为履行义务而交付货币的行为',
          definitionEn: 'delivery of money in fulfillment of an obligation',
          iri: 'https://spec.edmcouncil.org/fibo/ontology/FND/ProductsAndServices/PaymentsAndSchedules/Payment',
          origin: 'fibo', module: 'FND/ProductsAndServices/PaymentsAndSchedules',
          versionIri: 'https://spec.edmcouncil.org/fibo/ontology/FND/20250701/ProductsAndServices/PaymentsAndSchedules/',
          maturity: 'Release', category: '支付与金额',
        }],
        objectProperties: [],
      },
      applied: { concepts: 0, total: 37, applied: [] },
    })
    apiMocks.importFibo.mockResolvedValue({
      ok: true,
      added: { types: 37, objectProperties: 21, axioms: 16 },
      skipped: { types: 0, objectProperties: 0, axioms: 0 },
      applied: { concepts: 37, total: 37, applied: [] },
    })
    const w = mountView()
    await flushPromises()
    await w.find('[data-testid="onto-tab-fibo"]').trigger('click')
    await flushPromises()
    const table = w.find('[data-testid="ontology-fibo-table"]').text()
    expect(table).toContain('PaymentsAndSchedules')
    expect(table).toContain('Release')
    await w.find('[data-testid="ontology-fibo-import"]').trigger('click')
    await flushPromises()
    expect(apiMocks.importFibo).toHaveBeenCalled()
    expect(w.find('[data-testid="ontology-fibo-result"]').text()).toContain('37')
  })

  it('FIBO 官方参照：域成熟度、场景切换、文字关系与固定源码链接', async () => {
    apiMocks.getFiboPack.mockResolvedValue({
      ok: true,
      pack: {
        id: 'fibo-finance', label: 'FIBO 金融域本体对齐包', namespace: 'https://swarm.studio/ns/fibo-alignment#',
        source: {
          repo: 'https://github.com/edmcouncil/fibo', release: 'master_2026Q3',
          commit: '2d73435a4419b66b7c9f44cb9763e35fe8ac7890', releasedAt: '2026-10-20',
          retrievedAt: '2026-10-21', license: 'MIT', viewer: '', spec: '',
        },
        counts: { concepts: 1, fibo: 1, commons: 0, localExtensions: 0, objectProperties: 0, axioms: 0 },
        modules: [],
        concepts: [{
          id: 'Payment', label: 'payment', labelZh: '支付', definitionZh: '支付', definitionEn: 'payment',
          iri: 'https://spec.edmcouncil.org/fibo/ontology/FND/ProductsAndServices/PaymentsAndSchedules/Payment',
          sourceUrl: 'https://github.com/edmcouncil/fibo/blob/master_2026Q3/FND/ProductsAndServices/PaymentsAndSchedules.rdf',
          origin: 'fibo', module: 'FND/ProductsAndServices/PaymentsAndSchedules', maturity: 'Release', category: '支付与金额',
        }],
        objectProperties: [],
        reference: {
          domains: [{
            code: 'MD', nameEn: 'Market Data', nameZh: '市场数据', summaryEn: 'Market data', summaryZh: '市场数据',
            modules: ['DebtTemporal'], maturityNote: '仍为 Provisional', maturityNoteEn: 'Still Provisional',
            sourceUrl: 'https://github.com/edmcouncil/fibo/blob/master_2026Q3/MD/MetadataMD.rdf#L34-L36',
          }],
          scenarios: [
            {
              id: 'apple-listed-share', titleEn: 'Apple', titleZh: 'Apple 股票', summaryEn: 'Apple', summaryZh: 'Apple 示例',
              domains: ['SEC', 'EXMP'],
              nodes: [
                { id: 'AppleIncCommonStock', labelZh: 'Apple 股票', kind: 'individual', domain: 'EXMP', level: 0 },
                { id: 'AppleIncEquityIssuer', labelZh: '发行角色', kind: 'individual', domain: 'EXMP', level: 1 },
              ],
              edges: [{
                source: 'AppleIncCommonStock', target: 'AppleIncEquityIssuer', property: 'fnd-rel:isIssuedBy',
                labelEn: 'is issued by', labelZh: '发行方',
                sourceUrl: 'https://github.com/edmcouncil/fibo/blob/master_2026Q3/EXMP/Securities/EquitiesExamples.rdf#L191-L210',
              }],
              facts: [{ textEn: 'Fact', textZh: '事实', sourceUrl: 'https://github.com/edmcouncil/fibo/blob/master_2026Q3/EXMP/Securities/EquitiesExamples.rdf#L191-L210' }],
            },
            {
              id: 'mortgage-security-agreement', titleEn: 'Mortgage', titleZh: 'Mortgage 区分', summaryEn: 'Mortgage', summaryZh: '担保协议',
              domains: ['LOAN'],
              nodes: [
                { id: 'Mortgage', labelZh: 'Mortgage', kind: 'class', domain: 'LOAN', level: 0 },
                { id: 'SecurityAgreement', labelZh: '担保协议', kind: 'class', domain: 'FBC', level: 1 },
              ],
              edges: [{
                source: 'Mortgage', target: 'SecurityAgreement', property: 'rdfs:subClassOf', labelEn: 'subclass', labelZh: '子类',
                sourceUrl: 'https://github.com/edmcouncil/fibo/blob/master_2026Q3/LOAN/RealEstateLoans/Mortgages.rdf#L126-L137',
              }],
              facts: [{ textEn: 'Schema', textZh: 'Schema', sourceUrl: 'https://github.com/edmcouncil/fibo/blob/master_2026Q3/LOAN/RealEstateLoans/Mortgages.rdf#L126-L137' }],
            },
          ],
        },
      },
      applied: { concepts: 0, total: 1, applied: [] },
    })
    const w = mountView()
    await flushPromises()
    await w.find('[data-testid="onto-tab-fibo"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="ontology-fibo-domain-MD"]').text()).toContain('Provisional')
    expect(w.find('[data-testid="ontology-fibo-concept-source-Payment"]').attributes('href')).toContain('/master_2026Q3/')
    expect(w.find('[data-testid="ontology-fibo-relations"]').text()).toContain('fnd-rel:isIssuedBy')
    expect(w.find('[data-testid="ontology-fibo-edge-source-0"]').attributes('href')).toContain('EquitiesExamples.rdf')
    await w.find('[data-testid="ontology-fibo-scenario-mortgage-security-agreement"]').trigger('click')
    expect(w.find('[data-testid="ontology-fibo-relations"]').text()).toContain('rdfs:subClassOf')
    expect(w.find('[data-testid="ontology-fibo-relations"]').text()).not.toContain('fnd-rel:isIssuedBy')
    expect(flowMount).toHaveBeenCalledTimes(2)
    const flow = w.findComponent({ name: 'VueFlow' })
    expect(flow.props('defaultViewport')).toEqual({ x: 10, y: 12, zoom: 0.65 })
    expect(flow.props('minZoom')).toBe(0.15)
  })
})

describe('约束卡页签：纠偏提取与候选改写（2026-12-19 L057）', () => {
  const candidate = {
    id: 'ctr-002', statement: '新增接口要先登记契约', scope: { columns: ['done', 'ready', 'review', 'todo'] },
    sourceAnchor: 'correction://decision/rejected/2026-12-18/alpha/T-1#ab12cd34',
    correction: { signal: 'decision', decision: 'rejected', day: '2026-12-18', origin: 'alpha/T-1' },
    enabled: false, createdAt: '2026-12-19T12:00:00.000Z', updatedAt: '2026-12-19T12:00:00.000Z',
  }
  const handMade = {
    id: 'ctr-001', statement: '在已有 API 上扩展能力，不新增并列 API', scope: { columns: ['devimpl'] },
    sourceAnchor: 'specs/x.md', enabled: true,
    createdAt: '2026-10-14T00:00:00Z', updatedAt: '2026-10-14T00:00:00Z',
  }
  const extractPayload = {
    ok: true,
    result: {
      days: 90, created: [candidate], skippedExisting: 1, skippedDismissed: 0,
      decisions: { total: 344, decided: 344, inWindow: 120, withNote: 20, trivial: 15, notHuman: 2 },
      deciders: [
        { name: 'shi', kind: 'human', decided: 60 },
        { name: 'owner-auto', kind: 'unregistered', decided: 58 },
        { name: 'bot-a', kind: 'agent', decided: 2 },
      ],
      needsInput: { boards: 3, windows: 28, resolved: 28, comments: 62, humanComments: 0 },
      sources: { gate: 'ok', kanban: 'degraded', identities: 'ok' },
      problems: { kanban: '1 处读不到：broken：不是数据库' },
    },
  }

  async function openConstraints() {
    const w = mountView()
    await flushPromises()
    await w.find('[data-testid="onto-tab-constraints"]').trigger('click')
    await flushPromises()
    return w
  }

  const textOf = (w: ReturnType<typeof mountView>, selector: string): string => w.find(selector).text()

  beforeEach(() => {
    authState.super = true
    ctrMocks.list.mockResolvedValue({ ok: true, cards: [handMade, candidate] })
    ctrMocks.extract.mockResolvedValue(extractPayload)
    ctrMocks.update.mockResolvedValue({ ok: true, card: candidate })
    ctrMocks.remove.mockResolvedValue({ ok: true })
  })

  it('非超管不显示提取区（超管写面）', async () => {
    authState.super = false
    const w = await openConstraints()
    expect(w.find('[data-testid="ontology-ctr-extract"]').exists()).toBe(false)
  })

  it('超管点提取：按时间窗调用；摘要逐行等于预期，读不到的源也列出来', async () => {
    const w = await openConstraints()
    await w.find('[data-testid="ontology-ctr-extract-days"]').setValue('30')
    await w.find('[data-testid="ontology-ctr-extract-button"]').trigger('click')
    await flushPromises()
    expect(ctrMocks.extract).toHaveBeenCalledWith(30)
    const lines = w.find('[data-testid="ontology-ctr-extract-result"]').findAll('p').map((p) => p.text())
    expect(lines).toEqual([
      '新建候选 1 张（停用）；已有同说法的跳过 1；删过的不再提 0；无实质内容跳过 15',
      '人工裁决：近 90 天内 120 条，带说明 20，不是人做的 2',
      '需要人输入：查了 3 个看板库，共 28 个窗口（已解除 28），窗口内评论 62 条，登记为人的 0 条',
      '裁决人：shi（人·60） · owner-auto（未登记·58） · bot-a（代理·2）',
      '1 处读不到：broken：不是数据库',
    ])
  })

  it('没有新候选、也没有任何可报的跳过数：摘要第一行是「没有新的候选」', async () => {
    ctrMocks.extract.mockResolvedValue({ ok: true, result: { ...extractPayload.result, created: [], skippedExisting: 0, deciders: [], problems: {}, decisions: { ...extractPayload.result.decisions, trivial: 0 } } })
    const w = await openConstraints()
    await w.find('[data-testid="ontology-ctr-extract-button"]').trigger('click')
    await flushPromises()
    const lines = w.find('[data-testid="ontology-ctr-extract-result"]').findAll('p').map((p) => p.text())
    expect(lines[0]).toBe('没有新的候选')
    expect(lines).toHaveLength(3)
  })

  it('提取被拒或失败：错误行如实显示，不留半截结果', async () => {
    ctrMocks.extract.mockRejectedValue(new Error('API Error 500: 纠偏提取失败：约束卡注册表读不到或写不了'))
    const w = await openConstraints()
    await w.find('[data-testid="ontology-ctr-extract-button"]').trigger('click')
    await flushPromises()
    expect(textOf(w, '[data-testid="ontology-constraints-error"]')).toBe('API Error 500: 纠偏提取失败：约束卡注册表读不到或写不了')
    expect(w.find('[data-testid="ontology-ctr-extract-result"]').exists()).toBe(false)
  })

  it('上一次提取成功过、这一次失败：上一次的摘要撤下，只留错误行', async () => {
    const w = await openConstraints()
    await w.find('[data-testid="ontology-ctr-extract-button"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="ontology-ctr-extract-result"]').exists()).toBe(true)
    ctrMocks.extract.mockRejectedValueOnce(new Error('API Error 500: 纠偏提取失败'))
    await w.find('[data-testid="ontology-ctr-extract-button"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="ontology-ctr-extract-result"]').exists()).toBe(false)
    expect(textOf(w, '[data-testid="ontology-constraints-error"]')).toBe('API Error 500: 纠偏提取失败')
  })

  it('没有新建候选、但有跳过数：摘要照常报数，不写「没有新的候选」', async () => {
    ctrMocks.extract.mockResolvedValue({ ok: true, result: { ...extractPayload.result, created: [], skippedExisting: 3 } })
    const w = await openConstraints()
    await w.find('[data-testid="ontology-ctr-extract-button"]').trigger('click')
    await flushPromises()
    const lines = w.find('[data-testid="ontology-ctr-extract-result"]').findAll('p').map((p) => p.text())
    expect(lines[0]).toBe('新建候选 0 张（停用）；已有同说法的跳过 3；删过的不再提 0；无实质内容跳过 15')
  })

  it('候选行带标记与可读来源；手建卡照显示来源锚原文、没有标记', async () => {
    const w = await openConstraints()
    expect(textOf(w, '[data-testid="ontology-ctr-candidate-ctr-002"]')).toBe('纠偏候选')
    expect(textOf(w, '[data-testid="ontology-ctr-source-ctr-002"]')).toBe('人工裁决（驳回） · 2026-12-18 · alpha/T-1')
    expect(textOf(w, '[data-testid="ontology-ctr-source-ctr-001"]')).toBe('specs/x.md')
    expect(w.find('[data-testid="ontology-ctr-candidate-ctr-001"]').exists()).toBe(false)
  })

  it('编辑候选：表单载入这张卡；保存时带上原来的启停状态（停用保持停用）', async () => {
    const w = await openConstraints()
    await w.find('[data-testid="ontology-ctr-edit-ctr-002"]').trigger('click')
    expect(textOf(w, '[data-testid="ontology-ctr-form-title"]')).toBe('改卡 ctr-002（启停状态不变）')
    expect((w.find('[data-testid="ontology-ctr-statement"]').element as HTMLTextAreaElement).value).toBe('新增接口要先登记契约')
    expect((w.find('[data-testid="ontology-ctr-columns"]').element as HTMLInputElement).value).toBe('done, ready, review, todo')
    await w.find('[data-testid="ontology-ctr-statement"]').setValue('新增接口必须先登记契约，再写实现')
    await w.find('[data-testid="ontology-ctr-columns"]').setValue('ready')
    await w.find('[data-testid="ontology-ctr-save"]').trigger('click')
    await flushPromises()
    expect(ctrMocks.update).toHaveBeenCalledTimes(1)
    const [id, input] = ctrMocks.update.mock.calls[0] as [string, { statement: string; enabled: boolean; scope: { columns: string[] }; sourceAnchor: string }]
    expect([id, input.statement, input.enabled, input.scope.columns, input.sourceAnchor]).toEqual([
      'ctr-002', '新增接口必须先登记契约，再写实现', false, ['ready'], 'correction://decision/rejected/2026-12-18/alpha/T-1#ab12cd34',
    ])
    // 保存后回到建卡态、表单清空
    expect(textOf(w, '[data-testid="ontology-ctr-form-title"]')).toBe('建卡')
    expect((w.find('[data-testid="ontology-ctr-statement"]').element as HTMLTextAreaElement).value).toBe('')
    expect(w.find('[data-testid="ontology-ctr-save"]').exists()).toBe(false)
  })

  it('编辑校验不过：清空适用范围后保存被挡在本地，不发请求', async () => {
    const w = await openConstraints()
    await w.find('[data-testid="ontology-ctr-edit-ctr-002"]').trigger('click')
    await w.find('[data-testid="ontology-ctr-columns"]').setValue('')
    await w.find('[data-testid="ontology-ctr-save"]').trigger('click')
    await flushPromises()
    expect(ctrMocks.update).not.toHaveBeenCalled()
    expect(textOf(w, '[data-testid="ontology-constraints-error"]')).toBe('适用范围至少一维（列/角色/关键词）')
  })

  it('取消编辑：回到建卡态并清空表单', async () => {
    const w = await openConstraints()
    await w.find('[data-testid="ontology-ctr-edit-ctr-002"]').trigger('click')
    await w.find('[data-testid="ontology-ctr-cancel"]').trigger('click')
    expect(textOf(w, '[data-testid="ontology-ctr-form-title"]')).toBe('建卡')
    expect((w.find('[data-testid="ontology-ctr-statement"]').element as HTMLTextAreaElement).value).toBe('')
    expect(w.find('[data-testid="ontology-ctr-create"]').exists()).toBe(true)
  })

  it('删除带回告警时如实显示', async () => {
    ctrMocks.remove.mockResolvedValue({ ok: true, warning: '弃用记录没写上：下次提取这张卡可能再出现' })
    const w = await openConstraints()
    await w.find('[data-testid="ontology-ctr-row-ctr-002"]').findAll('button')[2]!.trigger('click')
    await flushPromises()
    expect(ctrMocks.remove).toHaveBeenCalledWith('ctr-002')
    expect(textOf(w, '[data-testid="ontology-constraints-error"]')).toBe('弃用记录没写上：下次提取这张卡可能再出现')
  })
})
