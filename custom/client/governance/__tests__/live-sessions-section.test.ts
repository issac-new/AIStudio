// @vitest-environment jsdom
// 台账组件守门：表渲染、状态文案、源 chips、hermes 跳转 / zcode 不跳、空态。
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const api = vi.hoisted(() => ({
  fetchLiveSessions: vi.fn(async () => ({
    ok: true,
    available: true,
    generatedAt: 1,
    sources: [
      { id: 'hermes', available: true },
      { id: 'zcode', available: false, note: 'no db' },
      { id: 'process', available: true },
      { id: 'kanban', available: true },
      { id: 'obs', available: true },
    ],
    totals: { sessions: 2, working: 1, waiting: 1, needsAttention: 0, tokens: 300, costUsd: 0.5, blockedCards: 0 },
    rows: [
      { id: 'h1', engine: 'hermes', title: 'Hermes A', agent: 'writer', model: 'm1', state: 'working', lastActiveAt: 1, messageCount: 2, toolCalls: 1, tokens: 100, costUsd: 0.5, cpuPct: 4, memPct: 6, resourceScope: 'profile', parentSessionId: null, isSubagent: false, blockedCards: 0, turnErrors: 0 },
      { id: 'z1', engine: 'zcode', title: 'Zcode A', agent: null, model: null, state: 'waiting', lastActiveAt: 2, messageCount: 3, toolCalls: 2, tokens: 200, costUsd: null, cpuPct: null, memPct: null, resourceScope: null, parentSessionId: null, isSubagent: false, blockedCards: 0, turnErrors: 0 },
    ],
    notes: [],
  })),
}))
vi.mock('../api/live-sessions', () => api)
vi.mock('vue-i18n', () => ({ useI18n: () => ({ locale: { value: 'zh' } }) }))
const push = vi.hoisted(() => vi.fn())
vi.mock('vue-router', () => ({ useRouter: () => ({ push }) }))

import LiveSessionsSection from '../components/LiveSessionsSection.vue'

beforeEach(() => vi.clearAllMocks())

describe('LiveSessionsSection', () => {
  it('渲染两行、状态与源 chips；hermes 行点击跳转，zcode 不跳', async () => {
    const w = mount(LiveSessionsSection, { props: { poll: false } })
    await flushPromises()
    expect(w.findAll('[data-testid="live-session-row-h1"], [data-testid="live-session-row-z1"]')).toHaveLength(2)
    expect(w.find('[data-testid="live-session-state-h1"]').text()).toContain('工作中')
    expect(w.find('[data-testid="live-session-source-zcode"]').attributes('data-available')).toBe('false')
    await w.find('[data-testid="live-session-row-h1"]').trigger('click')
    expect(push).toHaveBeenCalledWith({ name: 'ide.shell', query: { session: 'h1' } })
    await w.find('[data-testid="live-session-row-z1"]').trigger('click')
    expect(push).toHaveBeenCalledTimes(1)
  })

  it('会话源全缺席 → 显示 noSource，不渲染空表', async () => {
    api.fetchLiveSessions.mockResolvedValueOnce({
      ok: true, available: false, generatedAt: 1,
      sources: [{ id: 'hermes', available: false }, { id: 'zcode', available: false }],
      totals: { sessions: 0, working: 0, waiting: 0, needsAttention: 0, tokens: null, costUsd: null, blockedCards: null },
      rows: [], notes: [],
    })
    const w = mount(LiveSessionsSection, { props: { poll: false } })
    await flushPromises()
    expect(w.find('[data-testid="live-sessions-table"]').exists()).toBe(false)
    expect(w.find('[data-testid="live-sessions-empty"]').text()).toContain('会话源不可用')
  })
})
