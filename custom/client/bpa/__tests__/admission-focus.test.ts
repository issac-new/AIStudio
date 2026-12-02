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
vi.mock('@/custom/bpa/api', () => ({ bpaApi: { admission: admissionMock } }))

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
