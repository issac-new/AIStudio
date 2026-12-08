<!-- overlay/custom/client/ia2/views/WorkbenchView.vue -->
<!-- v12 沟通协作工作台（2026-09-19 统一视图）：三栏唯一职责——
     左=工作流导航（会话∪循环统一列表）；中=对象工作区（会话→对话画布；
     循环→运行画布[实时|历史]）；右=任务与决策（等我队列+挂接任务+动态）恒驻。
     选择态经路由子路径承载（s/chat/:sessionId | s/room/:roomId），路由是唯一
     选择来源——'' 无选择时不再隐式选首会话（2026-10-27 Task 4：对象标题区
     不得出现未选择过的房间/会话名），中栏保持中性空态，flow.select(null)。
     v12.3（2026-09-20 用户裁定）：六态势 chips 迁页头（SitlineBar + 内联面板
     在 IaShellHeader，本视图不再渲染态势行）；行装配/决策动作/态势计数并入
     composables（useSessionRows/useDecisionActions/useSitCounts 单一实现）。
     v12.4（2026-09-20 用户裁定）：三栏栏控迁各栏顶部控制条（IaColumnControls
     左=折叠/中=最大化+独立窗口/右=折叠，页头集中簇退役；折叠态 18px 导轨
     就地展开）；右栏「等我」取数同源于 useDecisionRows（待我决策的任务及会话）。
     v13（2026-09-21 协作感知轮，multica/routa 源码调研落地）：左栏循环行
     运行脉冲（loopRunActivity）+右栏「需关注」节（buildAttention 分诊）+
     运行画布耗时徽章与语义块回放（RunCanvas 内消费）；调研正本
     docs/comm-collab-v13-research.md。 -->
<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useFlowStore } from '../store/flow'
import { useWorkspaceStore } from '@/custom/shared/store/workspace'
import { useLoopStore } from '@/custom/loop/store/loop'
import { useRunCenterStore } from '@/custom/loop/runcenter/store/runs'
import { useCockpitStore } from '@/custom/shared/store/cockpit'
import { useMatrixRoomStore } from '@/custom/matrix-chat/stores/matrix-room'
import { useMatrixClientStore } from '@/custom/matrix-chat/stores/matrix-client'
import { parseTaskFlow, type TaskFlowEvent } from '@/custom/matrix-chat/utils/task-flow'
import MatrixServerMovedBanner from '@/custom/matrix-chat/components/MatrixServerMovedBanner.vue'
import MatrixInviteDialog from '@/custom/matrix-chat/components/MatrixInviteDialog.vue'
import { useGroupChatStore } from '@/stores/hermes/group-chat'
import { useChatStore } from '@/stores/hermes/chat'
import { usePlatformsStore } from '../store/platforms'
import { buildAgentRoster } from '../adapters/agents'
import {
  linkedTaskIdsOfSession, mergeFeed,
  type StreamSelection, type SessionKind,
} from '../adapters/flow'
import { loopRunActivity, type LoopActivity } from '../adapters/activity'
import type { AttentionRow } from '../adapters/overview'
import { useAttentionRows } from '../composables/useAttentionRows'
import type { CockpitTask } from '@/custom/shared/adapters/task-adapter'
import FlowNavPanel from '../components/flow/FlowNavPanel.vue'
import LoopCreateWizard from '@/custom/loop/components/LoopCreateWizard.vue'
import TaskDecisionPanel from '../components/flow/TaskDecisionPanel.vue'
import SessionCanvas from '../components/flow/SessionCanvas.vue'
import IdentityChatCanvas from '../components/IdentityChatCanvas.vue'
import WorkflowPanel from '../components/WorkflowPanel.vue'
import CockpitOverview, { type HealthSignal } from '../components/flow/CockpitOverview.vue'
import { fetchPendingApprovals, dedupePending, type PendingApprovalItem } from '@/custom/shared/api/approvals'
import { fetchTopology, topologyRows } from '../api/ops'
import { getStoredUsername } from '@/api/client'
import IaColumnControls from '../components/IaColumnControls.vue'
import KanbanTaskDrawer from '@/custom/kanban/components/KanbanTaskDrawer.vue'
import type { ParticipantBadge } from '../components/flow/SessionWorkbenchPanel.vue'
import { useSessionRows } from '../composables/useSessionRows'
import { useSitCounts } from '../composables/useSitCounts'
import { useDecisionRows } from '../composables/useDecisionRows'
import { useDecisionActions } from '../composables/useDecisionActions'
import { useIdeJump } from '../composables/useIdeJump'
import { retainBodyClass } from '../composables/useBodyClass'
import { openPanelWindow } from '../wm/popout'
// A0 三中心导航（2026-10-16 屏 0）：入口表/高亮判定/岛屿入口单一事实源
// v14 统一聊天：群聊建房型复用上游 CreateRoomForm（与 GroupChatPanel 同源，
// GroupChatPanel.vue:3528 引用）；NDrawer 未开不渲染内容，测试装载零负担
import { NDrawer, NDrawerContent } from 'naive-ui'
import CreateRoomForm from '@/components/hermes/group-chat/CreateRoomForm.vue'
import type { RoomAgentInput, RoomSummaryConfig } from '@/api/studio/group-chat'

// V1 壳收敛补批（视觉重规划 D7）：工作台同收敛——rail 八入口中六项有强替代
// （设置侧栏/FlowNavPanel/治理·系统设置），聊天主动线在左栏聊天列表；导航唯一性
// 2026-10-18：改为引用计数，IaShell 全程 retain 时本页卸载不会误摘 body 类。
let releaseBodyClass: (() => void) | null = null
onMounted(() => { releaseBodyClass = retainBodyClass('ia-center-full') })
onUnmounted(() => { releaseBodyClass?.(); releaseBodyClass = null })
const route = useRoute()
const router = useRouter()
const { t } = useI18n()
const flow = useFlowStore()
const workspace = useWorkspaceStore()
const loopStore = useLoopStore()
const runsStore = useRunCenterStore()
const cockpit = useCockpitStore()
const matrixRoom = useMatrixRoomStore()
const matrixClient = useMatrixClientStore()
const chatStore = useChatStore()
const platformsStore = usePlatformsStore()

// ── R6 补充：三栏宽度拖拽 + 同步联动（colWidths 单一事实源，协作沟通 ↔ IDE
// 工作台共享同一套宽度；拖任一边另一边跟随，历史 key 迁移回填）──
import { readColWidths, updateColWidth, onColWidthsChange } from '../utils/colWidths'
const shared = readColWidths()
const leftWidth = ref<number>(shared.left)
const rightWidth = ref<number>(shared.right)

/** 视口钳制（2026-10-23 栏控叠放轮）：历史拖拽宽度在窄视口下会令三栏总宽
 *  超出（侧栏 216 + 左 + 中栏硬底 320 + 右 > 视口），右栏连栏控按钮一起出界
 *  不可点。挂载与变更时把两栏宽压回可用预算（中栏硬底 320 + 余量 24）。 */
function clampWidths(): void {
  if (typeof window === 'undefined') return
  const budget = window.innerWidth - 216 - 320 - 24
  if (budget <= 0) return
  const total = leftWidth.value + rightWidth.value
  if (total <= budget) return
  const scale = budget / total
  leftWidth.value = Math.round(leftWidth.value * scale)
  rightWidth.value = Math.round(rightWidth.value * scale)
  updateColWidth('left', leftWidth.value)
  updateColWidth('right', rightWidth.value)
}
clampWidths()
const unsubscribeCols = onColWidthsChange((w) => {
  leftWidth.value = w.left
  rightWidth.value = w.right
})
onUnmounted(unsubscribeCols)

// ── P5 工作台概览数据（J 批 spec 2026-10-31-cockpit-attention-panel）：审批待审
//    30s 轮询 + sim topology 四服务存活（健康节仅异常显形），交付进度复用
//    workspace.tasks（tasksForShow 已在内存）。 ──
const overviewPending = ref<PendingApprovalItem[]>([])
const overviewHealth = ref<HealthSignal[]>([])
const overviewUsername = getStoredUsername() ?? ''
/** P5：#/app/overview 显式概览路由（不占对象选择轴） */
const isOverviewRoute = computed(() => route.name === 'ia2.dash')

// 统一身份聊天（2026-10-23 五轮）：#/app/collab?idc=<profile> 挂 IdentityChatCanvas；
// 不进对象选择轴（与 overview 同法），preset=URL 预选身份。
const isIdentityChat = computed(() => route.name === 'ia2.collab' && typeof route.query.idc === 'string')

// 工作流详情（五轮 H）：#/app/collab?wf=<runId> 挂 WorkflowPanel 详情层
const wfRunId = computed(() => (route.name === 'ia2.collab' && typeof route.query.wf === 'string' ? route.query.wf : null))
const identityPreset = computed(() => (typeof route.query.idc === 'string' ? route.query.idc : ''))
let overviewTimer: ReturnType<typeof setInterval> | null = null
async function refreshOverview(): Promise<void> {
  try {
    const p = await fetchPendingApprovals()
    overviewPending.value = dedupePending(p.items ?? [])
  } catch { /* 后端未就绪保持上次数据 */ }
}

/** 服务名走词表；缺键回退原始名（t 回键名即缺键），不把 i18n 键名甩给用户。 */
function serviceLabel(name: string): string {
  const key = `ia2.overviewDash.service.${name}`
  const label = t(key)
  return label === key ? name : label
}

/** 健康数据装配（spec §3.1/§4.3 + 2026-12-08 批五 D3）：四服务任一不可用→一条
 *  blocker 信号；全部健康→空数组（健康态零占位）。端点失败不再与零异常同形——
 *  显示一条中性的「健康状态暂不可得」（warning，不进 blocker 告警位），
 *  对齐「fail-soft 不造假」：探测失败是未知，不是健康。 */
async function refreshOverviewHealth(): Promise<void> {
  try {
    const topo = await fetchTopology()
    const services = topo.services ?? {}
    // 只报端点明确返回且探测失败的服务；缺键=未知，不伪造「不可用」（fail-soft 不造假）
    overviewHealth.value = topologyRows(services)
      .filter(row => !row.ok && services[row.name])
      .map(row => ({
        id: `svc:${row.name}`,
        label: t('ia2.overviewDash.serviceDown', { service: serviceLabel(row.name) }),
        detail: t('ia2.overviewDash.healthServiceDetail'),
        // 修复面=推演·运行监控（四服务红绿点与原因在 OpsPanel）
        target: 'ia2.simOps',
        severity: 'blocker' as const,
      }))
  } catch {
    overviewHealth.value = [{
      id: 'health:unavailable',
      label: t('ia2.overviewDash.healthUnavailable'),
      detail: t('ia2.overviewDash.healthUnavailableDetail'),
      target: 'ia2.simOps',
      severity: 'warning' as const,
    }]
  }
}

void refreshOverview()
void refreshOverviewHealth()
overviewTimer = setInterval(() => {
  void refreshOverview()
  void refreshOverviewHealth()
}, 30000)
onUnmounted(() => { if (overviewTimer) clearInterval(overviewTimer) })

// 栏宽必须进 grid 轨道：grid item 的内联 width 改不动固定轨道（2026-09-22
// 「拖了不动」根因——aside 拖宽只是溢出轨道被中栏盖住/悬出屏外，可见边界不动）。
// 折叠态 18px 导轨与 v12 铁律轨道同源。
// P2 移动收尾（spec 2026-10-19-studio-p2 §3）：≤720px 三栏让位单列堆叠——
// 内联样式会盖过媒体查询，故窄屏改写内联为单列而非依赖样式表。
const isNarrow = ref(false)
let narrowMq: MediaQueryList | null = null
function onNarrowChange(e: MediaQueryListEvent): void { isNarrow.value = e.matches }
onMounted(() => {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
  narrowMq = window.matchMedia('(max-width: 720px)')
  isNarrow.value = narrowMq.matches
  narrowMq.addEventListener?.('change', onNarrowChange)
})
onUnmounted(() => { narrowMq?.removeEventListener?.('change', onNarrowChange) })

const wbGridStyle = computed(() => {
  if (isNarrow.value) return { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)' }
  // 2026-10-23 栏控统一轮：独占态（恰一栏展开）该栏轨道改 1fr 占满——固定
  // 像素轨道会把独占栏钉在拖拽宽度上，右侧留大片空白（视觉判定实测缺陷）。
  const l = flow.layout
  const leftTrack = l.leftFolded ? '18px' : (l.centerFolded && l.rightFolded ? 'minmax(280px, 1fr)' : `${leftWidth.value}px`)
  const centerTrack = l.centerFolded ? '18px' : 'minmax(320px, 1fr)'
  const rightTrack = l.rightFolded ? '18px' : (l.leftFolded && l.centerFolded ? 'minmax(320px, 1fr)' : `${rightWidth.value}px`)
  return {
    // 2026-10-19 全页走查：全局同名 .wb 规则把 display 改成 flex，三栏竖排；
    // 内联声明压过全局规则，保证「永不换列不堆叠」铁律。
    display: 'grid',
    gridTemplateColumns: `${leftTrack} ${centerTrack} ${rightTrack}`,
  }
})

// 拖拽：mousedown 起捕，mousemove 改宽（实时联动），mouseup 落盘
let dragCol: 'left' | 'right' | null = null
let dragStartX = 0
let dragStartW = 0
function startDrag(col: 'left' | 'right', e: MouseEvent): void {
  dragCol = col
  dragStartX = e.clientX
  dragStartW = col === 'left' ? leftWidth.value : rightWidth.value
  window.addEventListener('mousemove', onDrag)
  window.addEventListener('mouseup', endDrag, { once: true })
  e.preventDefault()
}
function onDrag(e: MouseEvent): void {
  if (!dragCol) return
  const delta = e.clientX - dragStartX
  const w = Math.round(dragCol === 'left' ? dragStartW + delta : dragStartW - delta)
  // 实时写共享源（广播同步到另一边；mouseup 即最终值，无额外落盘步）
  updateColWidth(dragCol, w)
}
function endDrag(): void {
  window.removeEventListener('mousemove', onDrag)
  dragCol = null
}

// ── 行装配与决策动作（composables 单一实现，页头态势/通知下拉同源）──

const { sessionRows, chatSessions, tasksForLink, duties, accounts } = useSessionRows()
const { loopRows } = useSitCounts()

/** 会话 → 工作区（分类聚类批）：经挂接任务的 workspace_path 反查；无挂接=空。 */
const workspaceBySession = computed<Record<string, string>>(() => {
  const taskWs = new Map<string, string>()
  for (const e of workspace.rawTasks ?? []) {
    const ws = e.task?.workspace_path
    if (typeof ws === 'string' && ws) taskWs.set(e.task.id, ws)
  }
  const out: Record<string, string> = {}
  for (const s of sessionRows.value) {
    for (const id of s.taskIds) {
      const ws = taskWs.get(id)
      if (ws) { out[`${s.kind}:${s.id}`] = ws; break }
    }
  }
  return out
})

// R7-C agent 名册统一面：在线/忙闲/在跑（multica roster 语义）——
// 三源合并：platforms 在线探针 + kanban assignee 在跑 + 会话挂靠。
const agentRoster = computed(() => {
  // tasksForLink 投影已带 title/assignee/status（useSessionRows 单一投影面）。
  const tasks = (tasksForLink.value ?? []).map(t => ({
    id: t.id, title: t.title, assignee: t.assignee, status: t.status,
  }))
  const sessions = (chatStore.sessions ?? []).map(s => ({
    id: s.id, agent: (s as { agent?: string | null }).agent ?? null,
  }))
  return buildAgentRoster(platformsStore.platforms ?? [], tasks, sessions)
})
const { decisionRows: waitItems } = useDecisionRows()
const { approveTask, rejectTask, approveRun, rejectRun, approveFleet, rejectFleet } = useDecisionActions()
const { jumpIde } = useIdeJump()

// ── 选择：路由是选择的唯一持久载体 ──

const routeSel = computed<StreamSelection | null>(() => {
  // 按路由名分派：s/room 与 s/group 的参数名同为 roomId，params 判别会互撞
  switch (route.name) {
    case 'ia2.commsRoom': return typeof route.params.roomId === 'string' ? { kind: 'room', id: route.params.roomId } : null
    case 'ia2.groupRoom': return typeof route.params.roomId === 'string' ? { kind: 'group', id: route.params.roomId } : null
    case 'ia2.collabSession': return typeof route.params.sessionId === 'string' ? { kind: 'chat', id: route.params.sessionId } : null
    // /app/l/:loopId 是独立薄详情页（LegacyLoopView，Task 3 分域），不经本工作台分派
    default: return null
  }
})

// ── 选择与 store 同步（路由是唯一选择来源；无选择=中性空态，select(null)）──

// 2026-10-27 Task 4：撤掉「'' 无选择 → 首个会话」的隐式选择——对象标题区曾
// 因此显示用户从未打开过的房间名；保留 Task 3 的 wf/loop 分域行为（?wf= 与
// /app/l/:loopId 均不经本选择轴，中栏分支各自路由驱动）。
const activeSel = computed<StreamSelection | null>(() => routeSel.value)

watch(activeSel, sel => flow.select(sel), { immediate: true })

// V5 补遗⑤ M6：循环画布路由退役（重定向运行中心），循环选中装载逻辑随之移除；
// loopStore.currentEvents 仍供右栏动态（feedRows）消费。

// ── 右栏数据（任务与决策恒驻）──

/** 展示任务源：workspace 聚合行（跨板块全量，含 tenant/状态/指派） */
const tasksForShow = computed(() => workspace.tasks)

const linkedTasks = computed<CockpitTask[]>(() => {
  const sel = activeSel.value
  if (!sel) return recentOpenTasks.value
  // 选择可能是 'loop'（StreamKind）；linkedTaskIdsOfSession 只定义会话三类，loop 走其"非 room"分支
  // 按 session id 精确匹配（运行时行为不变），故此处只在类型层按 SessionKind 传入。
  const ids = new Set(linkedTaskIdsOfSession(sel as { kind: SessionKind; id: string }, tasksForLink.value))
  return tasksForShow.value.filter(x => ids.has(x.id))
})

/** 无选择/无挂接时的兜底：最近开放任务前 8（非 done/archived，按创建倒序） */
const recentOpenTasks = computed<CockpitTask[]>(() =>
  tasksForShow.value
    .filter(x => x.status !== 'done' && x.status !== 'archived')
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 8))

const feedRows = computed(() => mergeFeed(
  loopStore.currentEvents ?? [],
  (runsStore.sortedRuns ?? []).slice(0, 5).map(r => ({ runId: r.runId, events: r.events ?? [] })),
  tasksForShow.value.map(x => ({
    id: x.id, title: x.title, createdAt: x.createdAt,
    startedAt: null, completedAt: null,
  })),
  Date.now(),))

// ── P4③ 群任务流转时间线（2026-09-28 §五）：当前选中对象的消息流解析任务型事件
// （派发/完成回执/缺陷/评审结论），喂给右栏 TaskDecisionPanel 的「任务流转」节。
// 2026-09-29 重构轮根治"分析群面板未出数"：群（group）的消息在 hermes group-chat
// store（GroupChatView 自装载，非 matrix-room store）——按选择类别取对消息源；
// 类别不符一律空（chat 会话无房间消息流；切换对象后旧房消息不再残留右栏）。
const groupChatStore = useGroupChatStore()

const roomFlowEvents = computed<TaskFlowEvent[]>(() => {
  const sel = activeSel.value
  let msgs: Array<{ sender: string; body: string; ts: number }> = []
  if (sel?.kind === 'group') {
    const raw = (groupChatStore.messages ?? []) as Array<{
      senderId?: string; senderName?: string; content?: string; timestamp?: number; isStreaming?: boolean
    }>
    msgs = raw
      .filter((m) => !m.isStreaming)
      .map((m) => ({ sender: m.senderName || m.senderId || '', body: m.content || '', ts: m.timestamp || 0 }))
  } else if (sel?.kind === 'room') {
    const raw = (matrixRoom.activeRoomMessages ?? []) as Array<{
      getSender?: () => string; getContent?: () => { body?: string }; getTs?: () => number
    }>
    msgs = raw.map((ev) => ({
      sender: ev.getSender?.() ?? '',
      body: ev.getContent?.()?.body ?? '',
      ts: ev.getTs?.() ?? 0,
    }))
  }
  return msgs.length ? parseTaskFlow(msgs) : []
})

const linkedContext = computed(() => {
  const sel = activeSel.value
  if (!sel) return ''
  if (sel.kind === 'loop') return loopStore.currentLoop?.name ?? sel.id
  return sessionRows.value.find(s => s.kind === sel.kind && s.id === sel.id)?.name ?? ''
})

// ── v13 协作感知：左栏活动索引 + 右栏需关注行（单一计算，两栏消费）──

const loopActivity = computed<Record<string, LoopActivity>>(() => {
  const m = loopRunActivity(runsStore.sortedRuns ?? [])
  return Object.fromEntries(m)
})

// UX 裁决 B（2026-10-03）：会话受阻/注意力装配统一到 useAttentionRows——
// 与注意力条（IaGlobalTop）同源同口径，需关注徽标与条上 chip 数不再打架。
// 2026-10-27 Task 4 局部口径：右栏排除已在「待我处理」决策队列的等我项
// （includeWaitItems:false）；注意力条/侧栏徽标仍走默认全量口径。
const { attentionRows, sessionAttention } = useAttentionRows({ includeWaitItems: false })

/** 需关注行点击分派：任务→看板预选；运行→运行详情；会话→ide 会话；兜底全局时间线。
 *  统一装配行带 kind——先按 kind 直达，再走历史兜底。
 *  Task 3（2026-10-27 分域）：kind=loop 的行是 /api/loop/loops 域的 blocked Loop
 *  （taskId=loop:<loopId>）——落 /app/l/:loopId 薄详情；不得把 loopId 塞 ?wf=
 *  查工作流 API（跨域裸 ID，必 404/假空态）。
 *  overview 版行没有 sessionId/runId 字段；两类 id 只存在于 id/taskId 的前缀约定里。 */
function onOpenAttention(row: AttentionRow): void {
  const base = row.id.replace(/^att-/, '')
  if (row.kind === 'session') {
    void router.push({ name: 'ide.shell', query: { session: base } })
    return
  }
  if (row.kind === 'loop') {
    const loopId = (row.taskId ?? '').replace(/^loop:/, '')
    if (loopId) void router.push({ name: 'ia2.loopCanvas', params: { loopId } })
    return
  }
  if (row.kind === 'run') {
    // buildWaiting 的 run 行 taskId=run:<runId>（V5 补遗⑤ M6：运行行直落运行详情）。
    const runId = (row.taskId ?? '').replace(/^run:/, '')
    if (runId) void router.push({ name: 'ia2.runDetail', params: { runId } })
    return
  }
  if (row.kind === 'task' && row.taskId) {
    void router.push({ name: 'ia2.board', query: { task: row.taskId } })
    return
  }
  cockpit.openRunTraceGlobal()
}

// ── 右栏动作（动线②指派 / ④决策 / ⑤编码；决策实现=useDecisionActions）──

const drawerTaskId = ref<string | null>(null)
const drawerOpen = ref(false)

function onReassign(taskId: string): void {
  drawerTaskId.value = taskId
  drawerOpen.value = true
}

function onOpenIde(taskId: string): void {
  jumpIde(taskId)
}

/** 推演并入轮（2026-10-21）：sim 卡在右栏的唯一动作——显式跨模式查看 */
function onOpenSim(payload: { taskId: string; runId: string | null }): void {
  void router.push({ name: 'ia2.sim', query: payload.runId ? { run: payload.runId } : {} })
}

function onHandleTask(taskId: string): void {
  // 就地开任务抽屉（不跳看板）
  drawerTaskId.value = taskId
  drawerOpen.value = true
}

/** 健康信号的落点（spec §4.3 target）：路由名走路由，其余按任务 id 开抽屉。 */
function onOpenHealth(signal: HealthSignal): void {
  if (!signal.target) return
  if (router.hasRoute(signal.target)) void router.push({ name: signal.target })
  else onHandleTask(signal.target)
}

function onNewTask(): void {
  // UX 裁决 E（2026-10-03）：跳看板即展开列内建卡表单，操作序列不再断拍
  void router.push({ name: 'ia2.board', query: { new: '1' } })
}

function onAllTimeline(): void {
  cockpit.openRunTraceGlobal()
}

// ── 中栏 · 会话画布数据（会话通道条/参与方条）──

const selectedSessionRow = computed(() => {
  const sel = activeSel.value
  if (!sel || sel.kind === 'loop') return null
  return sessionRows.value.find(s => s.kind === sel.kind && s.id === sel.id) ?? null
})

// ── 直达房间可靠装载（2026-10-01 产品修复）──
// 死锁链根治：直达 s/room/:roomId 到列表外房间（新加入未同步/冷启动 client 未起）
// 时，SessionCanvas 因 selectedSessionRow 为空不渲染 → MatrixRoomCanvas 的
// onMounted initClient 兜底永不触发 → 房间永远进不了 sessionRows。视图层补：
// ①缺失时幂等 initClient；②画布区分「同步中/不可达」态（替代误导性的
// 「未选择会话」空态）；③15s 超时判不可达，可手动重试。
const deepLinkMissing = computed(() => {
  const sel = routeSel.value
  return !!sel && (sel.kind === 'room' || sel.kind === 'group') && !selectedSessionRow.value
})
const deepLinkUnreachable = ref(false)
let deepLinkTimer: ReturnType<typeof setTimeout> | null = null
// F6（2026-10-31 活体收案）：matrix 首同步慢于 15s 看门狗的房会误报「不可达」（活体
// 实录：matrix 在册、client 列表未同步到，手动重试即好）。超时先自动补一刀（幂等
// join＋刷新＝手动重试同语义，仅自动一次），二次超时仍缺才判不可达。
let deepLinkAutoRetried = false

function armDeepLinkWatchdog(): void {
  deepLinkUnreachable.value = false
  if (deepLinkTimer) clearTimeout(deepLinkTimer)
  deepLinkTimer = setTimeout(() => {
    if (!deepLinkMissing.value) return
    if (!deepLinkAutoRetried) {
      deepLinkAutoRetried = true
      retryDeepLinkRoom()
      return
    }
    deepLinkUnreachable.value = true
  }, 15000)
}

function ensureDeepLinkClient(): void {
  const sel = routeSel.value
  if (sel?.kind !== 'room') return
  matrixClient.refreshCredentials()
  if (matrixClient.authenticated && !matrixClient.client) void matrixClient.initClient()
}

function retryDeepLinkRoom(): void {
  armDeepLinkWatchdog()
  ensureDeepLinkClient()
  const sel = routeSel.value
  if (!sel || (sel.kind !== 'room' && sel.kind !== 'group')) return
  // 被邀请未接受的房：不 join 永不进列表（sortedRooms 只认 join 态）——
  // 重试时主动补一刀；未被邀/已退房则 join 报错，如实落回不可达态。
  const client = matrixClient.client
  if (client) {
    void client.joinRoom(sel.id)
      .then(() => { matrixRoom.refreshRoomList() })
      .catch(() => { /* 无邀请权加入失败：留给 15s 看门狗如实判不可达 */ })
  }
}

watch(deepLinkMissing, (missing) => {
  if (!missing) {
    deepLinkUnreachable.value = false
    deepLinkAutoRetried = false
    if (deepLinkTimer) { clearTimeout(deepLinkTimer); deepLinkTimer = null }
    return
  }
  armDeepLinkWatchdog()
  ensureDeepLinkClient()
}, { immediate: true })

onUnmounted(() => { if (deepLinkTimer) clearTimeout(deepLinkTimer) })

/** 门节点标题：等我队列命中当前对象挂接任务时显示（验收中任务标题） */
const gateTitle = computed(() => {
  const sel = activeSel.value
  if (!sel || sel.kind === 'loop') return null
  const linked = new Set(linkedTasks.value.map(t => t.id))
  const hit = waitItems.value.find(w => w.kind === 'task-review' && w.taskId && linked.has(w.taskId))
  return hit ? t('ia2.chain.gateReview') : null
})

const participants = computed<ParticipantBadge[]>(() => {
  const sel = activeSel.value
  if (!sel || sel.kind === 'loop') return []
  if (sel.kind === 'chat') {
    const s = chatSessions.value.find(x => x.id === sel.id)
    return s?.agent ? [{ kind: 'agent', name: s.agent }] : []
  }
  if (sel.kind === 'group') return [] // 群聊成员面在 GroupChatPanel 自有 UI，面板不投影
  const badges: ParticipantBadge[] = []
  try {
    const members = matrixRoom.getRoomMemberList?.(sel.id)
    for (const m of (members?.defaults ?? []).slice(0, 8)) {
      badges.push({ kind: 'human', name: (m as { name?: string; userId?: string }).name || (m as { userId?: string }).userId || '?' })
    }
  } catch { /* 成员列表需就绪的 client；未就绪时留空 */ }
  const duty = duties.value[sel.id]
  if (duty?.assigneeKind === 'agentTeam') {
    for (const a of accounts.value) {
      for (const at of a.agentTeams) {
        if (`${a.userId}/${at.slug}` === duty.assigneeId) {
          badges.push({ kind: 'agent', name: at.name, team: at.slug })
        }
      }
    }
  }
  return badges
})

function onCanvasOpenTask(taskId: string): void {
  drawerTaskId.value = taskId
  drawerOpen.value = true
}

const inviteOpen = ref(false)
function onCanvasInvite(): void {
  // 2026-10-23 五轮 F（房间页全面排查）：room 类型「＋邀请」直接弹 Matrix 邀请
  // 对话框——原实现一律跳历史会话页（2026-10-21 收口权宜），在房间语境是假按钮
  // （用户实报）。chat/group 维持跳历史页（会话详情归属不变）。
  if (activeSel.value?.kind === 'room') { inviteOpen.value = true; return }
  void router.push({ name: 'ia2.collabHistory' })
}

// ── 中栏 · 循环观测落点（Task 3 分域：Legacy Loop 详情在 /app/l/:loopId 薄页；
//    本工作台左栏「工作流」区只承载 Workflow Run（?wf=<runId> 详情层））──

/** 工作流详情取消/关闭：清除 ?wf= 深链（wf=new 取消不留半开 URL） */
function onWfCancel(): void {
  if (typeof route.query.wf === 'string') {
    const query: Record<string, string> = {}
    for (const [k, v] of Object.entries(route.query)) {
      if (k !== 'wf' && typeof v === 'string') query[k] = v
    }
    void router.replace({ name: 'ia2.collab', query })
  }
}

/** 中栏独立窗口：弹出当前对象路由（standalone=1 精简壳；合入在独立窗内） */
function onPopout(): void {
  void openPanelWindow({ path: route.fullPath })
}

// ── 面板事件 ──

function onSelect(sel: StreamSelection): void {
  if (sel.kind === 'room') {
    // 直调 selectRoom 兜底（D3）：router.push 对同路由参数去重为空转，已选
    // 房间首击永远无反馈；selectRoom 本身幂等（清未读 + 确保时间线挂载）
    matrixRoom.selectRoom(sel.id)
    void router.push({ name: 'ia2.commsRoom', params: { roomId: sel.id } })
  }
  else if (sel.kind === 'group') void router.push({ name: 'ia2.groupRoom', params: { roomId: sel.id } })
  else if (sel.kind === 'chat') void router.push({ name: 'ia2.collabSession', params: { sessionId: sel.id } })
  else if (sel.kind === 'loop') void router.push({ name: 'ia2.collab', query: { wf: sel.id } })
}

/** 任务簇 chip → 就地开任务抽屉（R4a；不跳看板） */
function onNavOpenTask(taskId: string): void {
  drawerTaskId.value = taskId
  drawerOpen.value = true
}

/** 行/任务 chip 双击 → IDE 工作台编码动线（R4a 动线⑤；无任务裸进） */
function onNavJumpIde(taskId: string | null): void {
  jumpIde(taskId)
}

async function onCreateRoom(name: string): Promise<void> {
  try {
    // store.createRoom 成功后 selectRoom + refreshRoomList（不回传 room_id）；
    // 按名唯一匹配定位新房间并落路由（多房间同名/未就绪时不导航，列表点击兜底）
    await matrixRoom.createRoom({ name })
    const hits = ((matrixRoom.sortedRooms ?? []) as Array<{ roomId: string; name?: string }>)
      .filter(r => r.name === name)
    roomActionError.value = ''
    if (hits.length === 1) void router.push({ name: 'ia2.commsRoom', params: { roomId: hits[0].roomId } })
  } catch (e) {
    // 2026-10-22 走查批：原静默（承诺的 store error 呈现面不存在）——左栏就地报错
    roomActionError.value = `建房失败：${e instanceof Error ? e.message : String(e)}`
  }
}

// ── v14 统一聊天：新建三型 + 群聊管理（补偿被隐藏画布侧栏的入口）──

/** agent 群聊建房型抽屉开合 */
const groupCreateOpen = ref(false)
/** 2026-10-24 用户裁定「挂回」：场景化创建向导（LoopCreateWizard，两步
 *  scenario→config 自调 createLoop）回归——/hermes/loop 退役后失去唯一入口；
 *  入口放左栏循环区上方，创建成功深链进新循环。
 *  Task 3（2026-10-27 分域）：按名跳 ia2.loopCanvas 薄详情（/app/l/:loopId）——
 *  旧字符串 push 恰逢路由降级为丢参重定向，创建成功即断链；命名跳转保 loopId。 */
const loopWizardOpen = ref(false)
function onLoopCreated(loopId: string): void {
  loopWizardOpen.value = false
  if (loopId) void router.push({ name: 'ia2.loopCanvas', params: { loopId } })
}
/** 左栏建房/删房动作错误（2026-10-22 走查批：原静默失败） */
const roomActionError = ref('')
function onCreateGroup(): void {
  groupCreateOpen.value = true
}

/** CreateRoomForm 提交（签名与 GroupChatPanel.handleCreateGroup 同源）：
 *  setUserInfo + createNewRoom + 跳 ia2.groupRoom（GroupChatView 装载后自 connect/join）。 */
async function onCreateGroupSubmit(
  name: string, inviteCode: string, userName: string, description: string,
  summary: RoomSummaryConfig, workspace: string, agents: RoomAgentInput[],
): Promise<void> {
  try {
    groupChatStore.setUserInfo(userName, description)
    const res = await groupChatStore.createNewRoom(name, inviteCode, agents, summary, workspace, { name: userName, description })
    groupCreateOpen.value = false
    roomActionError.value = ''
    if (res?.room?.id) void router.push({ name: 'ia2.groupRoom', params: { roomId: res.room.id } })
  } catch (e) {
    // 2026-10-22 走查批：原静默（承诺的 store error 呈现面不存在）——左栏就地报错供修正重试
    roomActionError.value = `建房失败：${e instanceof Error ? e.message : String(e)}`
  }
}

/** 群聊删除（行 hover ✕）：删的是当前房间时兜底回工作台首页（auto-select 重选）。
 *  2026-10-22 走查批：删房不可逆，原一步直删无确认——先确认再执行；失败就地报错。 */
async function onDeleteGroup(roomId: string): Promise<void> {
  if (!window.confirm('删除该群聊房间？成员与消息历史将不可再访问，此操作不可逆。')) return
  try {
    await groupChatStore.deleteRoom(roomId)
    roomActionError.value = ''
    if (route.name === 'ia2.groupRoom' && route.params.roomId === roomId) void router.replace('/app')
  } catch (e) {
    roomActionError.value = `删除失败：${e instanceof Error ? e.message : String(e)}`
  }
}
</script>

<template>
  <div
    class="wb"
    :class="{ 'wb--lf': flow.layout.leftFolded, 'wb--cf': flow.layout.centerFolded, 'wb--rf': flow.layout.rightFolded }"
    :style="wbGridStyle"
    data-testid="wb-root"
  >
    <!-- A0 三中心导航已升壳级（IaGlobalTop 顶部行，IaCentersNav 组件）——
         2026-10-16 走查修正：原挂本画布时 sim/gov 路由看不到导航，跨中心切换断链。 -->
    <!-- 左栏：折叠态 18px 导轨（▶ 展开）；栏控叠放首行右上角（2026-10-23 二轮） -->
    <aside v-if="!flow.layout.leftFolded" class="wb__left" data-testid="wb-left">
      <!-- 2026-10-23 二轮（用户裁定）：栏控不单独占行——colhead 绝对定位叠各栏
           首行右上角，三栏统一 top 对齐；首行内容右侧让位防遮罩（R6 教训补齐） -->
      <div class="wb__colhead" data-testid="wb-colhead-left">
        <IaColumnControls
          testid="ia-col-left" :maximized="flow.maximized === 'left'"
          @max="flow.toggleMax('left')"
        />
      </div>
      <!-- R6 补充：左栏右缘拖拽分割条 -->
      <div class="wb__split wb__split--l" data-testid="wb-split-l" @mousedown="startDrag('left', $event)" />
      <div class="wb__loop-entry" data-testid="wb-loop-wizard-entry">
        <button type="button" class="wb__loop-btn" @click="loopWizardOpen = true">＋ 新建循环（场景向导）</button>
      </div>
      <p v-if="roomActionError" style="color: var(--error, #d33); font-size: 12px; margin: 2px 0 0 8px;"
        data-testid="wb-room-action-error">{{ roomActionError }}</p>
      <FlowNavPanel
        :sessions="sessionRows"
        :loops="loopRows"
        :agents="agentRoster"
        :selection="activeSel"
        :workspace-by-session="workspaceBySession"
        :loop-activity="loopActivity"
        @select="onSelect"
        @open-gov="router.push({ name: 'ia2.board' })"
        @open-task="onNavOpenTask"
        @jump-ide="onNavJumpIde"
        @open-identity-chat="router.push({ name: 'ia2.collab', query: { idc: '' } })"
        @delete-group="onDeleteGroup"
      />
    </aside>
    <div v-else class="wb__rail" data-testid="wb-rail-left">
      <button type="button" class="wb__rail-btn" data-testid="wb-unfold-left"
        :title="t('ia2.wm.unfoldLeft')" @click="flow.toggleFold('left')"
      >▶</button>
    </div>
    <section v-if="!flow.layout.centerFolded" class="wb__center" data-testid="wb-center">
      <!-- 存量 homeserver 迁移横幅（server-info 单源对账命中时渲染；房间列不可用时先看这里） -->
      <MatrixServerMovedBanner />
      <!-- R6 补充：中栏栏控（2026-10-23 二轮：叠放首行右上角，不占行） -->
      <div class="wb__colhead wb__colhead--center" data-testid="wb-colhead-center">
        <IaColumnControls
          testid="ia-col-center" :maximized="flow.maximized === 'center'" show-popout
          @max="flow.toggleMax('center')" @popout="onPopout"
        />
      </div>
      <!-- P5 工作台概览：#/app/overview 显式路由（左栏「🏠 概览」入口）——
           J 批三问：现在需要我做什么/系统是否健康/工作进展；健康节仅异常显形。
           不占对象选择轴（auto-select 语义不动） -->
      <CockpitOverview
        v-if="isOverviewRoute"
        :tasks="tasksForShow"
        :pending="overviewPending"
        :health="overviewHealth"
        :username="overviewUsername"
        @open-inbox="router.push({ name: 'ia2.inbox' })"
        @open-board="router.push({ name: 'ia2.board' })"
        @open-task="onHandleTask"
        @open-health="onOpenHealth"
      />
      <WorkflowPanel
        v-else-if="wfRunId"
        :key="`wf:${wfRunId}`"
        :run-id="wfRunId"
        @open-run="(id: string) => router.push({ name: 'ia2.collab', query: { wf: id } })"
        @cancel="onWfCancel"
      />
      <IdentityChatCanvas
        v-else-if="isIdentityChat"
        :key="`idc:${identityPreset}`"
        :preset-profile="identityPreset || null"
      />
      <SessionCanvas
        v-else-if="activeSel && activeSel.kind !== 'loop' && selectedSessionRow"
        :key="`${activeSel.kind}:${activeSel.id}`"
        :kind="activeSel.kind"
        :object-name="selectedSessionRow.name"
        :linked-tasks="linkedTasks"
        :gate-title="gateTitle"
        :participants="participants"
        :duty-name="selectedSessionRow.dutyName"
        @open-task="onCanvasOpenTask"
        @open-timeline="onAllTimeline"
        @open-ide="onOpenIde"
        @invite="onCanvasInvite"
      />
      <!-- V5 补遗⑤ M6：RunCanvas 中栏分支移除——循环观测落运行详情页（组件内嵌复用） -->
      <div v-else class="wb__canvas-ph" :data-testid="`wb-canvas-${activeSel?.kind ?? 'none'}`">
        <div class="wb__canvas-ph-body">
          <!-- 直达房间缺失态：与「未选择」区分——同步中给预期，超时给原因+出路 -->
          <template v-if="deepLinkMissing">
            <p class="wb__canvas-ph-tit" data-testid="wb-canvas-deeplink-state">
              {{ deepLinkUnreachable ? '会话不可达或未加入' : '正在同步会话…' }}
            </p>
            <p class="wb__canvas-ph-sub">
              {{ deepLinkUnreachable
                ? `房间 ${activeSel?.id ?? ''} 未出现在你的会话列表——可能尚未完成加入，或矩阵服务暂不可达。`
                : '正在从矩阵服务同步房间；新加入的房间首次同步可能需要数秒。' }}
            </p>
            <div class="wb__canvas-ph-acts">
              <button v-if="deepLinkUnreachable" type="button" class="wb__canvas-ph-btn" data-testid="wb-canvas-ph-retry" @click="retryDeepLinkRoom">重试同步</button>
              <button type="button" class="wb__canvas-ph-btn" data-testid="wb-canvas-ph-back" @click="router.push({ name: 'ia2.board' })">返回工作台</button>
            </div>
          </template>
          <template v-else>
            <!-- 中性空态（2026-10-27 Task 4）：无路由选择时不假装选中任何对象，
                 标题区不带房间/会话名，只给中性说明与出路。 -->
            <p class="wb__canvas-ph-tit" data-testid="wb-canvas-empty-title">未选择对象</p>
            <p class="wb__canvas-ph-sub">从左侧选择会话、房间或工作流开始；没有合适条目时，也可以直接打开看板处理任务。</p>
            <div class="wb__canvas-ph-acts">
              <button type="button" class="wb__canvas-ph-btn" data-testid="wb-canvas-ph-board" @click="router.push({ name: 'ia2.board' })">打开看板</button>
              <button type="button" class="wb__canvas-ph-btn" data-testid="wb-canvas-ph-tasks" @click="router.push({ name: 'ia2.board', query: { tab: 'board' } })">查看任务</button>
            </div>
          </template>
        </div>
      </div>
    </section>
    <!-- 中栏折叠导轨（2026-10-23 统一轮：中栏也可最小化） -->
    <div v-if="flow.layout.centerFolded" class="wb__rail wb__rail--center" data-testid="wb-rail-center">
      <button type="button" class="wb__rail-btn" data-testid="wb-unfold-center"
        :title="t('ia2.wm.unfoldCenter')" @click="flow.toggleFold('center')"
      >❭</button>
    </div>
    <!-- 右栏：折叠态 18px 导轨（◀ 展开）；栏控迁独立控制条行 -->
    <aside v-if="!flow.layout.rightFolded" class="wb__right" data-testid="wb-right">
      <!-- R6 补充：右栏左缘拖拽分割条 -->
      <div class="wb__split wb__split--r" data-testid="wb-split-r" @mousedown="startDrag('right', $event)" />
      <div class="wb__colhead" data-testid="wb-colhead-right">
        <IaColumnControls
          testid="ia-col-right" :maximized="flow.maximized === 'right'"
          @max="flow.toggleMax('right')"
        />
      </div>
      <TaskDecisionPanel
        :wait-items="waitItems"
        :attention-rows="attentionRows"
        :linked-tasks="linkedTasks"
        :feed-rows="feedRows"
        :flow-events="roomFlowEvents"
        :linked-context="linkedContext"
        @approve-task="approveTask"
        @reject-task="rejectTask"
        @approve-run="approveRun"
        @reject-run="rejectRun"
        @approve-fleet="approveFleet"
        @reject-fleet="rejectFleet"
        @reassign="onReassign"
        @open-ide="onOpenIde"
        @handle-task="onHandleTask"
        @open-sim="onOpenSim"
        @open-task="onHandleTask"
        @new-task="onNewTask"
        @all-timeline="onAllTimeline"
        @open-attention="onOpenAttention"
      />
    </aside>
    <div v-else class="wb__rail" data-testid="wb-rail-right">
      <button type="button" class="wb__rail-btn" data-testid="wb-unfold-right"
        :title="t('ia2.wm.unfoldRight')" @click="flow.toggleFold('right')"
      >◀</button>
    </div>
    <!-- 改派/详情：复用看板任务抽屉（含指派编辑） -->
    <KanbanTaskDrawer v-model:show="drawerOpen" :task-id="drawerTaskId" />
    <!-- 五轮 F：房间参与方「＋邀请」→ Matrix 邀请对话框（自取 activeRoomId） -->
    <MatrixInviteDialog v-if="inviteOpen" @close="inviteOpen = false" />
    <!-- v14 统一聊天：agent 群聊建房型（上游 CreateRoomForm 同款抽屉） -->
    <LoopCreateWizard v-if="loopWizardOpen" @close="loopWizardOpen = false" @created="onLoopCreated" />
    <NDrawer v-model:show="groupCreateOpen" placement="right" :width="520">
      <NDrawerContent :title="t('ia2.flow.newGroupChat')" closable>
        <CreateRoomForm @submit="onCreateGroupSubmit" @cancel="groupCreateOpen = false" />
      </NDrawerContent>
    </NDrawer>
  </div>
</template>

<style scoped lang="scss">
/* v12 三栏铁律：栏宽可拖（180-560，colWidths 单一事实源）| 自适应(≥320) | 栏宽可拖，
 * 永不换列不堆叠（窄屏由外层整体缩放）。此处静态轨道仅作挂载前兜底，数值同源于
 * colWidths 默认 280/480；真实轨道由 wbGridStyle 内联绑定驱动（拖拽即改轨道）。
 * B6 例外：≤1100px 退化为单列堆叠（见文件尾 @media），铁律只在 1100px 以上成立。
 * v12.6 栏控叠放各栏右上角（绝对定位不占行；面板首行右侧元素让位 62px）；
 * 折叠态 18px 导轨就地展开；中栏最大化 = 两侧齐折（flow.centerMaximized）。 */
.wb {
  height: 100%; min-height: 0; min-width: 0;
  display: grid;
  grid-template-columns: 280px minmax(320px, 1fr) 480px;
  grid-template-rows: minmax(0, 1fr);
  gap: 10px;
}
.wb--lf { grid-template-columns: 18px minmax(320px, 1fr) 480px; }
.wb--cf { grid-template-columns: 280px 18px 480px; }
.wb--rf { grid-template-columns: 280px minmax(320px, 1fr) 18px; }
/* 独占态（恰一栏展开）：展开栏 1fr 占满（内联 wbGridStyle 驱动，此处挂载前兜底同规则） */
.wb--lf.wb--cf { grid-template-columns: 18px 18px minmax(320px, 1fr); }
.wb--cf.wb--rf { grid-template-columns: minmax(280px, 1fr) 18px 18px; }
.wb--lf.wb--rf { grid-template-columns: 18px minmax(320px, 1fr) 18px; }
.wb--lf.wb--cf.wb--rf { grid-template-columns: 18px 18px 18px; }
.wb__left, .wb__right, .wb__center {
  min-height: 0; position: relative;
  display: flex; flex-direction: column;
}
/* 栏控叠放后子面板从栏顶吃满高度（colhead 已绝对定位不占列高） */
.wb__left > .flow-nav, .wb__right > .tdp { flex: 1 1 auto; height: auto; min-height: 0; }
.wb__center { overflow: hidden; }
.wb__center > .sc { flex: 1 1 auto; height: auto; min-height: 0; }

/* 栏控叠放（2026-10-23 二轮用户裁定：不单独占行）：colhead 绝对定位叠各栏
 * 首行右上角，三栏统一 top 对齐；R6 遮罩教训用首行让位补齐（下方 :deep 规则）。
 * z-index 95 高于内容低于分割条交互层。 */
.wb__colhead {
  position: absolute; top: 5px; right: 6px; z-index: 95;
  display: flex; justify-content: flex-end; align-items: center;
  padding: 0 2px;
}
.wb__colhead--center { right: 10px; }

/* 首行右侧让位：左栏协作流头/右栏任务决策头（两钮 ~50px）、中栏对象头行
 * （三钮 ~74px，右缘留更多）——按钮叠放区不压内容 */
.wb__left :deep(.flow-nav__head),
.wb__right :deep(.tdp__head) { padding-right: 58px; }
.wb__center :deep(.swp__block--obj) { padding-right: 82px; }
/* 中栏迁移横幅偶发渲染时同样让位 */
.wb__center :deep(.msmb) { padding-right: 82px; }

/* R6 补充：栏宽拖拽分割条（左栏右缘/右栏左缘，hover 加粗可见） */
.wb__loop-entry { padding: 0 8px 4px; }
.wb__loop-btn {
  width: 100%; border: 1px dashed var(--border-color); border-radius: 6px;
  background: transparent; color: var(--text-secondary); font: inherit; font-size: 12px;
  padding: 5px 8px; cursor: pointer;
  &:hover { color: var(--text-primary); border-color: var(--text-muted); }
}
.wb__split {
  position: absolute; top: 0; bottom: 0; width: 5px; z-index: 90;
  cursor: col-resize; background: transparent;
  /* 命中域加宽：视觉 6px 不变，两侧各外延 5px（6px 真实鼠标打不中；z-index
     须压过栏内高层级内容——ide chat-input-area 是 z-80，曾盖住分割条右半） */
  &::before {
    content: ''; position: absolute; top: 0; bottom: 0; left: -5px; right: -5px;
  }
  &:hover, &:active { background: color-mix(in srgb, var(--accent-info) 30%, transparent); }
}
.wb__split--l { right: -3px; }
.wb__split--r { left: -3px; }

/* 旧绝对定位 colctl 已不再挂载（迁 colhead），样式保留兼容；让位规则同步退役 */
.wb__colctl { display: none; }
.wb__rail {
  display: flex; align-items: flex-start; justify-content: center;
  padding-top: 4px; cursor: default;
}
.wb__rail-btn {
  width: 16px; height: 40px; border: 1px solid var(--border-color); border-radius: 4px;
  background: var(--bg-card); color: var(--text-muted); cursor: pointer;
  font-size: 10px; line-height: 1; padding: 0;
  &:hover { color: var(--text-primary); background: var(--bg-secondary); }
}
.wb__canvas-ph {
  height: 100%;
  border: 1px dashed var(--border-color);
  border-radius: 6px;
  display: flex;
  align-items: center;
  justify-content: center;
}
.wb__canvas-ph-body { text-align: center; max-width: 320px; padding: 20px; }
.wb__canvas-ph-tit { margin: 0 0 4px; font-size: 14px; font-weight: 600; color: var(--text-primary); }
.wb__canvas-ph-sub { margin: 0 0 14px; font-size: 12px; color: var(--text-muted); line-height: 1.6; }
.wb__canvas-ph-acts { display: flex; gap: 8px; justify-content: center; }
.wb__canvas-ph-btn {
  padding: 5px 14px; font-size: 12px; border-radius: 6px;
  border: 1px solid var(--border-color); background: var(--bg-primary);
  color: var(--text-primary); cursor: pointer;
  &:hover { background: var(--bg-secondary); }
}

@media (max-width: 1100px) {
  .wb {
    grid-template-columns: minmax(0, 1fr) !important;
    grid-template-rows: auto;
    overflow-y: auto;
  }
  .wb__left, .wb__right { max-height: 45vh; }
  /* 中栏在 auto 行里高度随内容塌缩，保底高度让会话面在窄屏可用 */
  .wb__center { min-height: 360px; }
  .wb__split { display: none; }
}
</style>
