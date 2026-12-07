// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'

// ── mock profiles store ──
const mockProfiles = [
  { name: 'orchestrator', active: true },
  { name: 'worker-coder', active: false },
  { name: 'worker-researcher', active: false },
]
vi.mock('@/stores/hermes/profiles', () => ({
  useProfilesStore: () => ({ profiles: mockProfiles, activeProfileName: 'orchestrator' }),
}))

// ── mock sessions API (fetchHermesSessions 从 state.db 获取，跨 profile) ──
// 时间戳统一以钉住的钟表为基准（秒级），匹配 overview 默认"仅加载今天"的时间窗（今天 00:00 ~ 现在）。
// 钟表必须钉住，不能取真实时钟：夹具的时间锚一旦取自真实时钟，午夜前后就会落到组件的时间窗之外。
// 两次实录：now-3600 在午夜后 1 小时内跨到昨天（提交 419dfbffe 修过一次）；修补后的锚点
// max(今天 00:00+30 秒, now-3600) 在午夜后头 30 秒是未来时刻，落在窗口上界之外（2026-12-08 00:03
// 准出链；把 Date 钉在 00:00:10、00:00:20、00:00:29 稳定复现同一断言，钉在 00:00:31 起通过）。
// 钉在固定日期的正午：窗口长 12 小时，「一小时前完成」永远在同一天，断言语义不变。
// 只钉 Date，用例里等待用的 setTimeout 仍是真实计时器；文件结束前还原。
const { todaySec, childSec, childDoneSec, mockFetchHermesSessions, mockFetchSessionMessagesPage } = vi.hoisted(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 8, 12, 0, 0))
  const _todaySec = Math.floor(Date.now() / 1000) // 钉住的时刻（秒）
  // t_child(done) 一小时前创建、半小时前完成：默认隐藏，勾选「已完成」后才纳入
  const _childSec = _todaySec - 3600
  const _childDoneSec = _todaySec - 1800
  return {
    todaySec: _todaySec,
    childSec: _childSec,
    childDoneSec: _childDoneSec,
    mockFetchHermesSessions: vi.fn(async (_source?: string, _limit?: number, profile?: string) => {
      if (profile === 'orchestrator') return [
        { id: 's1', title: 'Hermes Session 1', model: 'gpt-4', ended_at: null, started_at: _todaySec, last_active: _todaySec + 4000, message_count: 10, source: 'cli' },
        // t_child 的 worker 会话（标题精确匹配 matchSessionTaskId）
        { id: 'wc1', title: 'work kanban task t_child', model: 'gpt-4', ended_at: _todaySec + 1000, started_at: _todaySec + 100, last_active: _todaySec + 1100, message_count: 5, source: 'cli' },
      ]
      if (profile === 'worker-coder') return [
        { id: 'w1', title: 'Worker Coder Session', model: 'gpt-4', ended_at: _todaySec + 2000, started_at: _todaySec + 1000, last_active: _todaySec + 2000, message_count: 3, source: 'cli' },
      ]
      if (profile === 'worker-researcher') return [
        { id: 'r1', title: 'Worker Researcher Session', model: 'claude', ended_at: _todaySec + 3000, started_at: _todaySec + 2000, last_active: _todaySec + 3000, message_count: 2, source: 'cli' },
      ]
      return []
    }),
    mockFetchSessionMessagesPage: vi.fn(async () => ({ messages: [], total: 0, offset: 0, limit: 500, hasMore: false, session: {} })),
  }
})
afterAll(() => {
  vi.useRealTimers()
})
vi.mock('@/api/studio/sessions', () => ({
  fetchHermesSessions: mockFetchHermesSessions,
  fetchSessionMessagesPage: mockFetchSessionMessagesPage,
}))
vi.mock('@/stores/hermes/chat', () => ({
  useChatStore: () => ({
    loadSessions: vi.fn(async () => {}),
    messages: [],
    sendMessage: vi.fn(async () => {}),
    switchSession: vi.fn(async () => {}),
    sessions: [
      { id: 's1', title: 'Session 1', model: 'gpt-4', endedAt: null, updatedAt: Date.now() },
      { id: 's2', title: 'Session 2', model: 'claude', endedAt: 1000, updatedAt: 2000 },
    ],
    isSessionUnread: vi.fn(() => false),
    getSessionUnreadCount: vi.fn(() => 0),
    getSessionUnreadInfo: vi.fn(() => null),
    clearSessionUnread: vi.fn(),
    isSessionCompletedUnread: vi.fn(() => false),
    clearSessionCompletedUnread: vi.fn(),
  }),
}))

// ── mock kanban store ──
vi.mock('@/stores/hermes/kanban', () => ({
  useKanbanStore: () => ({
    tasks: [],
    boards: [{ slug: 'default', name: 'default', total: 0 }],
    fetchTasks: vi.fn(async () => {}),
    fetchAssignees: vi.fn(async () => {}),
    startEventStream: vi.fn(),
    fetchBoards: vi.fn(async () => {}),
    setSelectedBoard: vi.fn(),
  }),
}))

// ── mock group-chat/matrix ──
vi.mock('@/stores/hermes/group-chat', () => ({
  useGroupChatStore: () => ({
    connect: vi.fn(async () => {}),
    disconnect: vi.fn(),
    loadRooms: vi.fn(async () => {}),
    joinRoom: vi.fn(async () => {}),
    sendMessage: vi.fn(async () => {}),
    sortedMessages: [],
    rooms: [],
    getRoomUnread: vi.fn(() => 0),
    clearRoomUnread: vi.fn(),
    clearAllUnread: vi.fn(),
    lastMessageMap: {},
  }),
}))
vi.mock('@/custom/matrix-chat/stores/matrix-client', () => ({
  useMatrixClientStore: () => ({ initClient: vi.fn(async () => {}), syncState: { value: 'PREPARED' } }),
}))
vi.mock('@/custom/matrix-chat/stores/matrix-room', () => ({
  useMatrixRoomStore: () => ({ selectRoom: vi.fn(), activeRoomMessages: [], roomList: [], sortedRooms: [], getRoomUnreadCount: vi.fn(() => 0) }),
}))
vi.mock('@/custom/matrix-chat/stores/matrix-composer', () => ({
  useMatrixComposerStore: () => ({ sendMessage: vi.fn(async () => {}) }),
}))

// ── mock kanban-extras ──
vi.mock('@/custom/shared/api/kanban-extras', () => ({
  searchSessions: vi.fn(async () => []),
  listWorkspaceFiles: vi.fn(async () => []),
  getTimeline: vi.fn(async () => ({ items: [], total: 0 })),
}))

// ── mock kanban api ──
// 示例任务树：t_parent(running) → t_child(done)；t_child 的 worker 会话标题为 "work kanban task t_child"
// 默认隐藏已完成/已归档任务，故 t_child 默认不显示，需勾选"已完成"后才纳入。
// 时间戳用今天（todaySec），匹配 overview 默认"仅加载今天"的时间窗。
const mockKanbanTasks = [
  { id: 't_parent', title: '父任务', body: null, assignee: null, status: 'running', priority: 2, created_by: null, created_at: todaySec, started_at: todaySec, completed_at: null, workspace_kind: 'git', workspace_path: null, tenant: null, project_id: null, result: null, skills: null, session_id: 's1', parents: [], children: ['t_child'] },
  { id: 't_child', title: '子任务', body: null, assignee: null, status: 'done', priority: 2, created_by: null, created_at: childSec, started_at: childSec, completed_at: childDoneSec, workspace_kind: 'git', workspace_path: null, tenant: null, project_id: null, result: null, skills: null, session_id: null, parents: ['t_parent'], children: [] },
]
vi.mock('@/api/hermes/kanban', async () => {
  const actual = await vi.importActual<any>('@/api/hermes/kanban')
  return {
    ...actual,
    listBoards: vi.fn(async () => [{ slug: 'default', name: 'default', archived: false, total: 2 }]),
    listTasks: vi.fn(async (opts?: any) => mockKanbanTasks.map(t => ({ ...t, board: opts?.board ?? 'default' }))),
    getTask: vi.fn(async (id: string) => {
      const t = mockKanbanTasks.find(x => x.id === id)
      if (!t) return null
      const parents = id === 't_child' ? ['t_parent'] : []
      const children = id === 't_parent' ? ['t_child'] : []
      return {
        task: { ...t, session_id: id === 't_parent' ? 's1' : null },
        latest_summary: null,
        comments: [],
        events: [],
        runs: [{ id: 1, task_id: id, profile: 'orchestrator', status: 'completed', outcome: null, summary: null, error: null, metadata: null, worker_pid: null, started_at: todaySec, ended_at: todaySec + 1000 }],
        parents,
        children,
      }
    }),
    addComment: vi.fn(async () => ({ ok: true })),
    patchTask: vi.fn(async () => ({})),
  }
})

// run-trace-adapter 静态导入 @/api/client 的 request helper（→ router → location），
// 在 jsdom 外的环境不稳定，mock 掉避免模块链加载。
vi.mock('@/api/client', async () => {
  const actual = await vi.importActual<any>('@/api/client')
  return { ...actual, request: vi.fn(async () => null) }
})

vi.mock('@/api/studio/sessions', async () => {
  const actual = await vi.importActual<any>('@/api/studio/sessions')
  return { ...actual, fetchHermesSessions: mockFetchHermesSessions, fetchSessionMessagesPage: mockFetchSessionMessagesPage, searchSessions: vi.fn(async () => []) }
})

// echarts 在 jsdom 下无法渲染 canvas，mock init 返回带 setOption/on/dispose 的实例。
// 组件挂载后通过 mock 实例的 click 回调模拟节点点击。
const { echartsMock } = vi.hoisted(() => ({
  echartsMock: {
    init: vi.fn(() => ({
      setOption: vi.fn(),
      on: vi.fn((event: string, cb: any) => {
        if (!(echartsMock.init as any)._cbs) (echartsMock.init as any)._cbs = {}
        ;(echartsMock.init as any)._cbs[event] = cb
      }),
      dispose: vi.fn(),
      resize: vi.fn(),
    })),
  },
}))
vi.mock('echarts', () => ({ default: echartsMock, ...echartsMock, __esModule: true }))
// vue-flow mock：单会话详细视图（RunTraceGraph）仍用 vue-flow，渲染节点可点击。
vi.mock('@vue-flow/core', () => ({
  VueFlow: { name: 'VueFlow', props: ['nodes', 'edges'], template: '<div class="vue-flow-stub" data-run-trace-graph><div v-for="n in nodes" :key="n.id" :data-node-id="n.id" class="trace-node-card is-l1 is-active" @click="$emit(\'node-click\', { node: n })">{{ n.data?.label }}</div></div>', emits: ['node-click'] },
  useVueFlow: () => ({ onPaneReady: () => {}, fitView: () => {}, setNodes: () => {}, setEdges: () => {} }),
  MarkerType: { ArrowClosed: 'arrowclosed', Arrow: 'arrow' },
}))

// d3-force 在 jsdom 下需 requestAnimationFrame，mock 为简单坐标计算避免异步。
// 所有 force 工厂返回带链式方法的对象（每个方法返回自身）。
vi.mock('d3-force', () => {
  const makeForce = () => {
    const f: any = (links?: any) => f
    f.id = () => f
    f.distance = () => f
    f.strength = () => f
    f.radius = () => f
    f.x = () => f
    f.y = () => f
    return f
  }
  const sim: any = { force: () => sim, stop: () => sim, tick: () => sim }
  return {
    forceSimulation: () => sim,
    forceLink: makeForce(),
    forceManyBody: makeForce(),
    forceCollide: makeForce(),
    forceX: makeForce(),
    forceY: makeForce(),
  }
})

vi.mock('@/custom/shared/composables/useRunTrace', () => ({
  extractKanbanTaskId: (title: string) => {
    const m = title?.match(/work kanban task (t_\w+)/i)
    return m ? m[1] : null
  },
  useRunTrace: () => ({
    nodes: {
      value: [
        { id: 'run:s1:r1', kind: 'workflow', label: 'Run r1', status: 'running', startedAt: 1, evidence: 'L1', children: [] },
        { id: 'skill:s1:auth:1', kind: 'skill', label: 'auth-refactor', status: 'running', startedAt: 2, evidence: 'L1', children: [
          { id: 'think:1', kind: 'thinking', ts: 3, text: '先读现有实现。', attribution: 'inferred' },
        ] },
      ],
    },
    edges: { value: [{ id: 'e1', from: 'run:s1:r1', to: 'skill:s1:auth:1', kind: 'call', evidence: 'L1' }] },
    focusedNodeId: { value: 'run:s1:r1' },
    l2Available: { value: false },
    l2Usage: { value: { input_tokens: 1234, output_tokens: 567, api_calls: 8 } },
    mode: { value: 'live' as const },
    scrubberTime: { value: Date.now() },
    replayProgress: { value: 0 },
    sessionStartedAt: { value: Date.now() - 3600000 },
    sessionEnded: { value: false },
    relatedSessions: { value: [] },
    relatedSessionIds: { value: new Set<string>() },
    aggregateMode: { value: true },
    fetchL2Data: vi.fn(async () => {}),
    switchToLive: vi.fn(),
    switchToReplay: vi.fn(),
    scrubTo: vi.fn(),
    scrubEnd: vi.fn(),
    route: vi.fn(),
    setAllSessionsRef: vi.fn(),
    loadRelatedSessions: vi.fn(async () => []),
  }),
}))

import CockpitRunTraceModal from '@/custom/shared/components/CockpitRunTraceModal.vue'
import { useCockpitStore } from '@/custom/shared/store/cockpit'

// 内存 localStorage polyfill
class MemStorage {
  private m = new Map<string, string>()
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null }
  setItem(k: string, v: string) { this.m.set(k, String(v)) }
  removeItem(k: string) { this.m.delete(k) }
  clear() { this.m.clear() }
}

describe('CockpitRunTraceModal', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    // happy-dom 新版 localStorage 为 getter-only，改用 defineProperty 覆盖
    Object.defineProperty(globalThis, 'localStorage', { value: new MemStorage(), configurable: true })
  })

  it('does not render when closed', () => {
    const w = mount(CockpitRunTraceModal, { global: { stubs: { teleport: true } } })
    expect(w.find('[data-run-trace-modal]').exists()).toBe(false)
  })

  it('renders graph, time band, and inspector when opened', () => {
    const store = useCockpitStore()
    store.openRunTrace({ taskId: 'task-1', sessionId: 's1', runId: 'r1' })
    const w = mount(CockpitRunTraceModal, { global: { stubs: { teleport: true } } })
    expect(w.find('[data-run-trace-modal]').exists()).toBe(true)
    expect(w.text()).toContain('Run Observatory')
    expect(w.text()).toContain('1.2k in / 567 out · 8 calls') // L2 用量汇总 chip
    expect(w.find('[data-run-trace-graph]').exists()).toBe(true)
    expect(w.find('[data-run-trace-timeband]').exists()).toBe(true)
    expect(w.find('[data-run-trace-inspector]').exists()).toBe(true)
  })

  it('opens with focus on dialog root so Esc closes (2026-10-18 回归)', async () => {
    const store = useCockpitStore()
    const w = mount(CockpitRunTraceModal, { attachTo: document.body, global: { stubs: { teleport: true } } })
    store.openRunTrace({ sessionId: 's1', runId: 'r1' })
    await w.vm.$nextTick()
    await w.vm.$nextTick()
    const root = w.find('[data-run-trace-modal]').element as HTMLElement
    expect(document.activeElement).toBe(root)
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await w.vm.$nextTick()
    expect(store.runTraceOpen).toBe(false)
    w.unmount()
  })

  it('opens skill drilldown when a skill node is selected', async () => {
    const store = useCockpitStore()
    store.openRunTrace({ sessionId: 's1', runId: 'r1' })
    const w = mount(CockpitRunTraceModal, { global: { stubs: { teleport: true } } })
    await w.find('[data-node-id="skill:s1:auth:1"]').trigger('click')
    expect(w.find('[data-run-trace-skill-drilldown]').exists()).toBe(true)
    expect(w.text()).toContain('先读现有实现')
  })

  it('marks inferred skill timeline items and evidence tiers', async () => {
    const store = useCockpitStore()
    store.openRunTrace({ sessionId: 's1', runId: 'r1' })
    const w = mount(CockpitRunTraceModal, { global: { stubs: { teleport: true } } })
    expect(w.find('.trace-node-card.is-l1').exists()).toBe(true)
    await w.find('[data-node-id="skill:s1:auth:1"]').trigger('click')
    // i18n is mocked in test setup to return the raw key; assert the key is rendered
    expect(w.text()).toContain('cockpit.inference')
  })

  it('renders scrubber with live mode indicator', () => {
    const store = useCockpitStore()
    store.openRunTrace({ sessionId: 's1', runId: 'r1' })
    const w = mount(CockpitRunTraceModal, { global: { stubs: { teleport: true } } })
    expect(w.find('[data-run-trace-scrubber]').exists()).toBe(true)
    // Live mode indicator (green mode badge)
    expect(w.find('.run-trace-scrubber__mode.is-live').exists()).toBe(true)
    // Live mode dot in header (green pulse)
    expect(w.find('.run-trace-modal__dot.is-live').exists()).toBe(true)
  })

  it('shows overview (task topology graph) when sessionId is empty', async () => {
    mockFetchHermesSessions.mockClear()
    const store = useCockpitStore()
    store.openRunTrace({ sessionId: '' }) // Empty → show overview
    const w = mount(CockpitRunTraceModal, { global: { stubs: { teleport: true } } })
    // Wait for async task tree + session loading
    await new Promise(r => setTimeout(r, 400))
    await w.vm.$nextTick()
    expect(w.find('[data-run-trace-overview]').exists()).toBe(true)
    expect(w.find('[data-run-trace-topology]').exists()).toBe(true)
    expect(w.text()).toContain('kanban cockpit.taskTopology')
    // echarts 节点数据在 setOption 中（canvas 渲染，不在 DOM 文本）
    const inst = (echartsMock.init as any).mock.results[0]?.value
    const opt = inst?.setOption.mock.calls.at(-1)?.[0]
    const nodeNames = (opt?.series?.[0]?.data ?? []).map((d: any) => d.name).join(' ')
    // 默认隐藏已完成/已归档：t_parent(running) 显示，t_child(done) 不显示
    expect(nodeNames).toContain('t_parent')
    expect(nodeNames).not.toContain('t_child')
  })

  it('toggling "已完成" filter reloads done tasks', async () => {
    const store = useCockpitStore()
    store.openRunTrace({ sessionId: '' })
    const w = mount(CockpitRunTraceModal, { global: { stubs: { teleport: true } } })
    await new Promise(r => setTimeout(r, 400))
    await w.vm.$nextTick()
    // 默认 t_child(done) 不显示
    const inst0 = (echartsMock.init as any).mock.results[0]?.value
    const opt0 = inst0?.setOption.mock.calls.at(-1)?.[0]
    const names0 = (opt0?.series?.[0]?.data ?? []).map((d: any) => d.name).join(' ')
    expect(names0).not.toContain('t_child')
    // 点击"已完成"标签 → 重新加载
    const doneBtn = w.findAll('.run-trace-overview__filter').find(b => b.text().includes('cockpit.completed'))!
    await doneBtn.trigger('click')
    await new Promise(r => setTimeout(r, 600))
    await w.vm.$nextTick()
    // 现在 t_child 出现（取最新 init 实例的 setOption）
    const results = (echartsMock.init as any).mock.results
    const lastInst = results.at(-1)?.value
    const opt1 = lastInst?.setOption.mock.calls.at(-1)?.[0]
    const names1 = (opt1?.series?.[0]?.data ?? []).map((d: any) => d.name).join(' ')
    expect(names1).toContain('t_child')
  })

  it('clicking a task node opens the focused task-tree detail view', async () => {
    const store = useCockpitStore()
    store.openRunTrace({ sessionId: '' })
    const w = mount(CockpitRunTraceModal, { global: { stubs: { teleport: true } } })
    await new Promise(r => setTimeout(r, 400))
    await w.vm.$nextTick()
    // 初始无“返回全部”按钮
    expect(w.find('.run-trace-overview__back-all').exists()).toBe(false)
    // 拓扑组件渲染（echarts 容器）
    expect(w.find('[data-run-trace-topology]').exists()).toBe(true)
    expect(echartsMock.init).toHaveBeenCalled()
    // echarts setOption 应被调用，含 graph 系列 data
    const inst = (echartsMock.init as any).mock.results[0]?.value
    expect(inst?.setOption).toHaveBeenCalled()
    const opt = inst?.setOption.mock.calls[0]?.[0]
    expect(opt?.series?.[0]?.data?.length).toBeGreaterThan(0)
    // 模拟点击第一个节点（任务节点 ingress/workflow）→ 聚焦
    const clickCb = (echartsMock.init as any)._cbs?.click
    expect(typeof clickCb).toBe('function')
    const firstNodeData = opt.series[0].data[0]
    clickCb({ data: firstNodeData })
    await new Promise(r => setTimeout(r, 150))
    await w.vm.$nextTick()
    // 聚焦后出现“返回全部”按钮 + 右侧面板
    expect(w.find('.run-trace-overview__back-all').exists()).toBe(true)
    // 点击返回全部 → 恢复
    await w.find('.run-trace-overview__back-all').trigger('click')
    await w.vm.$nextTick()
    expect(w.find('.run-trace-overview__back-all').exists()).toBe(false)
  })
})
