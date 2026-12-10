// @vitest-environment jsdom
// overlay/custom/client/ia2/__tests__/gate-repairs-panel.test.ts
// 质量门修复单面板守门（规格 2026-12-10-retro-batch2-default-deny 变更 3）：流转成功后
// 紧跟一次刷新（面板既有行为），成功提示此前被 refresh() 无条件清空——用户永远看不到
// 「已派修」。锁两件事：动作后提示可见；刷新后提示仍在（直到下一次动作覆写）。
// 另锁被拒时错误提示照常显示（批一变更 1 的拒绝原因经 api 层抛出）。
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import GateRepairsPanel from '../views/gov/GateRepairsPanel.vue'

const govMocks = vi.hoisted(() => ({
  fetchGateRepairs: vi.fn(),
  transitionGateRepair: vi.fn(),
}))
vi.mock('../api/gov', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/gov')>()
  return { ...actual, fetchGateRepairs: govMocks.fetchGateRepairs, transitionGateRepair: govMocks.transitionGateRepair }
})
const routerPush = vi.hoisted(() => vi.fn())
vi.mock('vue-router', () => ({ useRouter: () => ({ push: routerPush }) }))

const rec = {
  id: 'gr-1', gate: 'G1', state: 'fail_registered' as const, ts: '2026-12-10T00:00:00Z',
  fail_evidence: '证据', missing: [], history: [],
}
const page = (records: typeof rec[]) => Promise.resolve({ count: records.length, records, open: records.filter((r) => r.state !== 'pass' && r.state !== 'waived').length })

const mountPanel = async () => {
  const w = mount(GateRepairsPanel)
  await flushPromises()
  return w
}
const textOf = (w: ReturnType<typeof mount> extends Promise<infer T> ? T : never, sel: string): string =>
  w.find(sel).text()

beforeEach(() => {
  vi.resetAllMocks()
  govMocks.fetchGateRepairs.mockImplementation(() => page([rec]))
})

describe('质量门修复单面板', () => {
  it('流转成功 → 提示立即可见（不被随后的刷新清空）', async () => {
    govMocks.transitionGateRepair.mockResolvedValue({ ...rec, state: 'repair_dispatched' })
    const w = await mountPanel()
    await w.find('[data-testid="grp-tr-gr-1-repair_dispatched"]').trigger('click')
    await flushPromises()
    expect(govMocks.transitionGateRepair).toHaveBeenCalledWith('gr-1', 'repair_dispatched', '界面操作 repair_dispatched')
    const msg = textOf(w, '[data-testid="grp-action-msg"]')
    expect(msg).toContain('已派修')
    expect(w.find('[data-testid="grp-error"]').exists()).toBe(false)
  })

  it('刷新（筛选切换/手动）后成功提示仍在', async () => {
    govMocks.transitionGateRepair.mockResolvedValue({ ...rec, state: 'repair_dispatched' })
    const w = await mountPanel()
    await w.find('[data-testid="grp-tr-gr-1-repair_dispatched"]').trigger('click')
    await flushPromises()
    await w.find('[data-testid="grp-refresh"]').trigger('click')
    await flushPromises()
    expect(textOf(w, '[data-testid="grp-action-msg"]')).toContain('已派修')
  })

  it('流转被拒 → 错误提示可见且无成功提示', async () => {
    govMocks.transitionGateRepair.mockRejectedValue(new Error('transition gr-1→repair_dispatched → 403（需要平台超级管理员权限）'))
    const w = await mountPanel()
    await w.find('[data-testid="grp-tr-gr-1-repair_dispatched"]').trigger('click')
    await flushPromises()
    expect(textOf(w, '[data-testid="grp-error"]')).toContain('403')
    expect(w.find('[data-testid="grp-action-msg"]').exists()).toBe(false)
  })

  it('无修复单时空态渲染，不炸面板', async () => {
    govMocks.fetchGateRepairs.mockImplementation(() => page([]))
    const w = await mountPanel()
    expect(w.find('[data-testid="grp-panel"]').exists()).toBe(true)
    expect(w.text()).toContain('无修复单')
  })
})
