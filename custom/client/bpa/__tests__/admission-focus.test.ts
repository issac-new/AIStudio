// @vitest-environment jsdom
// 场景准入面板深链与来源可读性守门（批一 T5）：
// - ?node=<nodeId> 聚焦对应卡片（node--focused）并在刷新后滚到可见位置；
// - 签署账/架构源不可读时必须显示来源警告，不得伪装成「无记录」；
// - 旧服务响应没有 architectureAvailable/storeAvailable 字段时按可用处理。
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { bpaMessages } from '@/custom/bpa/i18n'

const scrollIntoView = vi.fn()
Object.defineProperty(Element.prototype, 'scrollIntoView', { value: scrollIntoView, configurable: true })
vi.mock('vue-router', () => ({
  useRoute: () => ({ query: { tab: 'admission', node: 'L3-01-01-01' } }),
}))
const admissionMock = vi.hoisted(() => vi.fn())
const registerReadinessMock = vi.hoisted(() => vi.fn())
vi.mock('@/custom/bpa/api', () => ({ bpaApi: { admission: admissionMock, registerReadiness: registerReadinessMock } }))

import BpaAdmissionPanel from '../components/BpaAdmissionPanel.vue'

const L = bpaMessages.zh.bpa

function node(over: Record<string, unknown> = {}) {
  return {
    nodeId: 'L3-01-01-01', nodeName: '工单处理', level: 3,
    rules: [], derived: 'eligible', pendingItems: [],
    latest: null, nodeUpdatedAt: 200, signatureState: 'missing',
    ...over,
  }
}

function response(over: Record<string, unknown> = {}) {
  return {
    ok: true, peopleAvailable: true, architectureAvailable: true, storeAvailable: true,
    nodes: [node(), node({ nodeId: 'L3-01-01-02', nodeName: '对账', nodeUpdatedAt: 300 })],
    checkedAt: 1,
    ...over,
  }
}

async function mountPanel() {
  const w = mount(BpaAdmissionPanel, { props: { L } })
  await flushPromises()
  await nextTick()
  return w
}

beforeEach(() => {
  vi.clearAllMocks()
  admissionMock.mockResolvedValue(response())
})

describe('BpaAdmissionPanel — 深链聚焦', () => {
  it('query.node 对应卡片带 node--focused，刷新后滚动到可见位置', async () => {
    const w = await mountPanel()
    const focused = w.find('[data-testid="bpa-admission-node-L3-01-01-01"]')
    const other = w.find('[data-testid="bpa-admission-node-L3-01-01-02"]')
    expect(focused.classes()).toContain('node--focused')
    expect(other.classes()).not.toContain('node--focused')
    expect(scrollIntoView).toHaveBeenCalledTimes(1)
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'center' })
    expect((scrollIntoView.mock.instances[0] as unknown as Element).getAttribute('data-testid'))
      .toBe('bpa-admission-node-L3-01-01-01')
  })
})

describe('BpaAdmissionPanel — 签署状态徽标', () => {
  const latest = {
    recordId: 'adm-1', nodeId: 'L3-01-01-01', nodeName: '工单处理', conclusion: 'pilot',
    reason: '四条全清，可以进入试点', rulesSnapshot: [], pendingItems: [], signedBy: 'p-1',
    signedAt: 1, nodeUpdatedAt: 200,
  }
  const badge = (w: Awaited<ReturnType<typeof mountPanel>>) =>
    w.find('[data-testid="bpa-admission-state-L3-01-01-01"]')

  it('signatureState=stale → 签署已过期（节点已变更），且不用有效态样式', async () => {
    admissionMock.mockResolvedValue(response({
      nodes: [node({ signatureState: 'stale', latest })],
    }))
    const w = await mountPanel()
    expect(badge(w).exists()).toBe(true)
    expect(badge(w).text()).toContain('签署已过期')
    expect(badge(w).text()).not.toContain('签署有效')
    expect(badge(w).classes()).not.toContain('sig--valid')
  })

  it('signatureState=valid → 签署有效', async () => {
    admissionMock.mockResolvedValue(response({
      nodes: [node({ signatureState: 'valid', latest })],
    }))
    const w = await mountPanel()
    expect(badge(w).text()).toContain('签署有效')
  })

  it('旧服务缺少 signatureState → 签署状态无法判定，不冒充有效', async () => {
    admissionMock.mockResolvedValue(response({
      nodes: [node({ signatureState: undefined, latest })],
    }))
    const w = await mountPanel()
    expect(badge(w).exists()).toBe(true)
    expect(badge(w).text()).toContain('签署状态无法判定')
    expect(badge(w).text()).not.toContain('签署有效')
  })
})

describe('BpaAdmissionPanel — 来源不可读', () => {
  it('storeAvailable:false → 显示「准入签署账不可读」与原因，不显示成无记录', async () => {
    admissionMock.mockResolvedValue(response({
      storeAvailable: false, storeProblem: '准入账 JSON 损坏',
    }))
    const w = await mountPanel()
    const warn = w.find('[data-testid="bpa-admission-store-unavailable"]')
    expect(warn.exists()).toBe(true)
    expect(warn.text()).toContain('准入签署账不可读')
    expect(warn.text()).toContain('准入账 JSON 损坏')
    expect(w.text()).not.toContain(L.admission.empty)
  })

  it('architectureAvailable:false → 显示架构来源警告与原因，不显示「还没有三级流程」', async () => {
    admissionMock.mockResolvedValue(response({
      architectureAvailable: false, architectureProblem: '架构文件不可读', nodes: [],
    }))
    const w = await mountPanel()
    const warn = w.find('[data-testid="bpa-admission-architecture-unavailable"]')
    expect(warn.exists()).toBe(true)
    expect(warn.text()).toContain('流程架构不可读')
    expect(warn.text()).toContain('架构文件不可读')
    expect(w.text()).not.toContain(L.admission.empty)
    expect(w.text()).not.toContain('还没有三级流程')
  })

  it('旧服务响应缺少两个可用性字段 → 按可用处理，不显示来源警告', async () => {
    admissionMock.mockResolvedValue(response({
      architectureAvailable: undefined, storeAvailable: undefined,
    }))
    const w = await mountPanel()
    expect(w.find('[data-testid="bpa-admission-store-unavailable"]').exists()).toBe(false)
    expect(w.find('[data-testid="bpa-admission-architecture-unavailable"]').exists()).toBe(false)
  })
})

describe('BpaAdmissionPanel — 开建就绪区（2026-12-08 批一）', () => {
  const readinessRow = {
    classes: [
      { cls: 'SYSTEM_ENV', nameZh: '系统与环境', state: 'in_place', detail: '已登记：到位' },
      { cls: 'PROCESS_KNOWLEDGE', nameZh: '流程知识', state: 'dated', date: '2026-12-20', detail: '已登记：有日期（2026-12-20）' },
      { cls: 'DATA_ACCESS', nameZh: '数据访问', state: 'missing', detail: '未登记' },
      { cls: 'PEOPLE', nameZh: '人员', state: 'missing', detail: '未登记' },
      { cls: 'SECURITY_COMPLIANCE', nameZh: '安全与合规', state: 'missing', detail: '未登记' },
    ],
    ready: false,
    pendingItems: ['就绪·数据访问：未登记', '就绪·人员：未登记', '就绪·安全与合规：未登记'],
    redirectFirst: { questionZh: '先排除其他方案', verdict: 'hit', detail: '规则可解决——建议 Redirect：写代码' },
    supplementary: [
      { check: 'ORCHESTRATION', nameZh: '编排', questionZh: '是否需要编排？', verdict: 'clear', detail: '已登记' },
      { check: 'JUDGMENT', nameZh: '判断', questionZh: '是否需要判断？', verdict: 'hit', detail: '没有判断成分——用规则解决' },
      { check: 'COACHABILITY', nameZh: '可引导性', questionZh: '能否引导？', verdict: 'undetermined', detail: '未登记' },
      { check: 'VOLUME_FREQUENCY', nameZh: '量与频次', questionZh: '量频？', verdict: 'clear', detail: '已登记' },
      { check: 'PERSISTENCE', nameZh: '持久性', questionZh: '持续？', verdict: 'clear', detail: '已登记' },
    ],
  }

  it('就绪未清：显示待补数；首问命中 Redirect 以结论文本呈现（不建对象）', async () => {
    admissionMock.mockResolvedValue(response({
      nodes: [node({ asIs: '现状摘要', toBe: '目标摘要', readiness: readinessRow })],
    }))
    const w = await mountPanel()
    const state = w.find('[data-testid="bpa-readiness-state-L3-01-01-01"]')
    expect(state.exists()).toBe(true)
    expect(state.text()).toContain('就绪未清')
    expect(state.text()).toContain('3')
    // 五类三态逐类呈现
    expect(w.find('[data-testid="bpa-readiness-class-L3-01-01-01-SYSTEM_ENV"]').text()).toContain('到位')
    expect(w.find('[data-testid="bpa-readiness-class-L3-01-01-01-PROCESS_KNOWLEDGE"]').text()).toContain('2026-12-20')
    expect(w.find('[data-testid="bpa-readiness-class-L3-01-01-01-DATA_ACCESS"]').text()).toContain('缺')
    // 首问命中 Redirect：文本展示，不存在 Redirect 对象结构
    const redirect = w.find('[data-testid="bpa-readiness-redirect-L3-01-01-01"]')
    expect(redirect.text()).toContain('Redirect')
    expect(redirect.text()).toContain('命中')
  })

  it('就绪已清：显示「就绪已清」', async () => {
    admissionMock.mockResolvedValue(response({
      nodes: [node({ readiness: { ...readinessRow, ready: true, pendingItems: [] } })],
    }))
    const w = await mountPanel()
    expect(w.find('[data-testid="bpa-readiness-state-L3-01-01-01"]').text()).toContain('就绪已清')
  })

  it('旧服务无 readiness 字段 → 提示先登记，不报错、不显示就绪状态徽标', async () => {
    admissionMock.mockResolvedValue(response({ nodes: [node()] }))
    const w = await mountPanel()
    expect(w.find('[data-testid="bpa-readiness-missing-L3-01-01-01"]').exists()).toBe(true)
    expect(w.find('[data-testid="bpa-readiness-state-L3-01-01-01"]').exists()).toBe(false)
  })

  it('保存就绪登记：整单提交问卷 + 两摘要，成功后刷新', async () => {
    admissionMock.mockResolvedValue(response({
      nodes: [node({ asIs: '现状A', toBe: '目标A', readiness: readinessRow })],
    }))
    registerReadinessMock.mockResolvedValue({ ok: true })
    const w = await mountPanel()
    // 修改草稿：系统与环境改为有日期
    const draft = (w.vm as unknown as { readinessDrafts: Record<string, { classes: Record<string, { state: string; date: string }> }> }).readinessDrafts
    draft['L3-01-01-01'].classes['SYSTEM_ENV'] = { state: 'dated', date: '2026-12-31' }
    await w.find('[data-testid="bpa-readiness-save-L3-01-01-01"]').trigger('click')
    await flushPromises()
    expect(registerReadinessMock).toHaveBeenCalledTimes(1)
    const [nodeId, payload] = registerReadinessMock.mock.calls[0] as unknown as [string, Record<string, unknown>]
    expect(nodeId).toBe('L3-01-01-01')
    expect(payload.asIs).toBe('现状A')
    expect(payload.toBe).toBe('目标A')
    expect((payload.readinessClasses as Record<string, unknown>).SYSTEM_ENV).toEqual({ state: 'dated', date: '2026-12-31' })
    // 读取面被重拉（refresh 后再取一次）
    expect(admissionMock.mock.calls.length).toBeGreaterThanOrEqual(2)
  })
})
