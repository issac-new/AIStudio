// custom/server/harness/requirement-autonomy.ts
// 需求自主完成率读数（2026-12-19 吸收 L056）：大淘宝技术《从辅助编码到 Agent 主导交付》的需求自主完成率
// （全链路人工介入不超过 10 次的需求数 ÷ AI 原生交付总数）与半托管、全托管两阶段门槛（P221、P222）。
// 只读：从看板库（任务与事件）、会话库（会话来源与「用户」角色消息的条数）、身份台账算两种需求口径的读数，
// 并排给出、不合成一个数。口径的每个选择记在规格的决策记录里；要改口径只改本文件的常量与纯函数。
// 不读消息正文，回包不带任务标题、会话标识与人名；不改任何派单、审批、阶梯行为。

import { existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { listIdentities } from '../agentidentity/agent-identity'
import { hermesHome, kanbanHome } from '../lib/paths'
import { mainDbOf, namedBoardDbsOf } from '../services/hermes/kanban-layout'

/** 一个需求的全链路人工介入不超过这个数，算自主完成（文章口径）。 */
export const AUTONOMY_MAX_INTERVENTIONS = 10
/** 自主完成率严格超过这个比例判半托管（文章口径）。 */
export const STAGE_HALF_SUPERVISED_RATE = 0.7
/** 自主完成率严格超过这个比例判全托管（文章口径）。 */
export const STAGE_FULL_AUTONOMY_RATE = 0.9
/** 需求单元少于这个数时不出百分比与阶段。 */
export const AUTONOMY_MIN_SAMPLE = 5
/** 「介入最多的需求」只列前这么多。 */
export const AUTONOMY_TOP_UNITS = 5
/** 集中度看介入最多的这占比的需求。 */
export const AUTONOMY_CONCENTRATION_SHARE = 0.1
export const AUTONOMY_DEFAULT_WINDOW_DAYS = 90
export const AUTONOMY_MAX_WINDOW_DAYS = 365
/** 来源会话沿父会话上溯的最多层数（防环）。 */
export const SESSION_CHAIN_MAX_DEPTH = 32
/** 一条等待裁决的连续事件至少这么多条，才算卡真的停下来等过人（派发器一拍写一条）。 */
export const WAIT_EPISODE_MIN_EVENTS = 2

/** 会话来源里由程序发起的通道：其中的「用户」消息是程序注入的提示，不是人发的。
 *  来源名出自上游 vendor/hermes-agent/agent/session_source.py 及各来源的赋值处，守门测试钉住。 */
export const AUTOMATION_SESSION_SOURCES: ReadonlySet<string> = new Set(['cron', 'kanban', 'subagent', 'tool', 'a2a', 'api_server'])
/** 有限次的命令行运行：人从终端敲一条也算，脚本调用也算，分不清。 */
export const AMBIGUOUS_SESSION_SOURCES: ReadonlySet<string> = new Set(['oneshot'])

/** 读事件时与等待裁决一起取的种类：它们把连续的等待裁决事件分成段（认领、解阻、完成等都意味着上一次等待结束）。 */
const EVENT_KINDS: readonly string[] = ['needs_decision', 'blocked', 'unblocked', 'claimed', 'completed', 'gave_up', 'crashed']

const DAY_MS = 86_400_000
const SQL_CHUNK = 400
const CACHE_TTL_MS = 30_000

export type AutonomyStage = 'full' | 'half' | 'none'
export type AutonomySourceState = 'ok' | 'degraded' | 'failed'
/** 人在对话 / 自动化 / 分不清 / 会话库里找不到 */
export type SessionChannelClass = 'human' | 'automation' | 'ambiguous' | 'unknown'

export interface AutonomySources {
  /** 看板库（任务与事件） */
  kanban: AutonomySourceState
  /** 会话库（会话来源与消息条数） */
  sessions: AutonomySourceState
  /** 身份台账 */
  identities: AutonomySourceState
}

export interface AutonomyInterventions {
  /** 停下来等授权的段数 */
  waitEpisodes: number
  /** 需要人输入的阻塞次数 */
  needsInput: number
  /** 操作人登记为人的看板事件数 */
  humanEvents: number
  /** 人在根会话里发的消息数（首条不算） */
  humanMessages: number
  total: number
}

export interface AutonomyTopUnit {
  board: string
  tasks: number
  interventions: number
  /** 来源通道；没有来源会话时为空串 */
  channel: string
}

export interface AutonomyReading {
  /** 进分母的需求数 */
  units: number
  /** 介入次数不超过阈值的需求 */
  autonomous: number
  /** autonomous ÷ units；样本不足时为 null */
  rate: number | null
  stage: AutonomyStage | null
  median: number | null
  p90: number | null
  max: number | null
  /** 0 次 / 1 至 3 次 / 4 至 10 次 / 超过 10 次 */
  distribution: { zero: number; low: number; mid: number; high: number }
  interventions: AutonomyInterventions
  /** 介入最多的那 10% 需求占全部介入的比例；没有介入时为 null */
  concentration: number | null
  top: AutonomyTopUnit[]
  /** 少于最小样本数 */
  smallSample: boolean
}

export interface AutonomyChannel {
  source: string
  channel: SessionChannelClass
  units: number
}

export interface AutonomyCoverage {
  kanbanDbs: number
  unreadableKanbanDbs: number
  /** 没读的归档容器目录（下划线前缀的板目录） */
  skippedBoardDirs: number
  sessionDbs: number
  unreadableSessionDbs: number
  tasksTotal: number
  deliveredTasks: number
  inWindowTasks: number
  /** 被取消，或未完成就归档 */
  discardedTasks: number
  /** 已交付但没有完成时间、放不进窗口 */
  withoutCompletionTime: number
  tasksWithoutSession: number
  /** 窗口内已交付、但来源会话在会话库里找不到的任务 */
  unmatchedSessionTasks: number
  /** 窗口内有已交付任务、但还有未收尾任务的需求（按发起会话口径，不进分母） */
  unfinishedUnits: number
  automationUnits: number
  ambiguousUnits: number
  /** 来源会话在会话库里找不到的需求 */
  unmatchedUnits: number
  /** 只写了一条等待裁决事件就通过的次数（授权已在位，不算介入） */
  instantPasses: number
  /** 带操作人名字的事件里，名字没在身份台账登记的条数 */
  unregisteredActorEvents: number
  /** 带操作人名字的事件里，名字在身份台账登记了的条数（含登记为人的） */
  registeredActorEvents: number
  identities: number
  humanIdentities: number
}

export interface RequirementAutonomyReport {
  /** 看板库至少读到一个。读到了但没有已交付任务时仍为 true（由 units 为 0 说明） */
  available: boolean
  generatedAt: number
  windowDays: number
  byTask: AutonomyReading
  bySession: AutonomyReading
  threshold: { maxInterventions: number; halfSupervisedRate: number; fullAutonomyRate: number; minSample: number }
  sources: AutonomySources
  /** 按发起会话口径里，进分母的需求的来源通道分布 */
  channels: AutonomyChannel[]
  coverage: AutonomyCoverage
  /** 这个读数回答不了的事 */
  limits: string[]
  /** 采集时读取失败的来源与说明 */
  problems: Record<string, string>
}

export interface AutonomyTaskInput {
  board: string
  taskId: string
  /** 来源会话；没有为 null */
  sessionId: string | null
  status: string
  /** 毫秒；没有为 null */
  completedAt: number | null
  /** 完成事件的时刻（毫秒）；没有为 null */
  completedEventAt: number | null
}

export interface AutonomyEventInput {
  taskId: string
  kind: string
  /** blocked 事件负载里的 kind；其它为 null */
  blockKind: string | null
  /** 负载里的操作人名字；没有为 null */
  actor: string | null
}

export interface AutonomySessionInput {
  id: string
  source: string
  parentSessionId: string | null
}

export interface RequirementAutonomyInput {
  now: number
  windowDays: number
  tasks: AutonomyTaskInput[]
  /** 任务内按事件序号升序 */
  events: AutonomyEventInput[]
  sessions: AutonomySessionInput[]
  /** 根会话里「用户」角色的消息条数 */
  humanMessages: Record<string, number>
  /** 身份台账里登记为人的名字 */
  humanNames: ReadonlySet<string>
  /** 身份台账里的全部名字 */
  knownNames: ReadonlySet<string>
  sources?: AutonomySources
}

/** 会话来源归类：自动化 / 分不清 / 会话库里找不到；其余（终端、桌面、命令行、网关托管的聊天与各消息平台）
 *  按人在对话算——多算介入比少算保守。 */
export function classifySessionSource(source: string | null | undefined): SessionChannelClass {
  if (!source) return 'unknown'
  if (AUTOMATION_SESSION_SOURCES.has(source)) return 'automation'
  if (AMBIGUOUS_SESSION_SOURCES.has(source)) return 'ambiguous'
  return 'human'
}

/** 阶段判定（文章口径，严格大于）。比例是 null 时不出阶段。 */
export function judgeStage(rate: number | null): AutonomyStage | null {
  if (rate === null) return null
  if (rate > STAGE_FULL_AUTONOMY_RATE) return 'full'
  if (rate > STAGE_HALF_SUPERVISED_RATE) return 'half'
  return 'none'
}

type DeliveryFields = Pick<AutonomyTaskInput, 'status' | 'completedAt' | 'completedEventAt'>

/** 已交付：状态为已完成，或已归档且带完成事件。 */
export function isDeliveredTask(task: DeliveryFields): boolean {
  return task.status === 'done' || (task.status === 'archived' && task.completedEventAt !== null)
}

/** 交付时刻：完成时间，没有就回落到完成事件；都没有为 null。 */
export function deliveredAtOf(task: DeliveryFields): number | null {
  return isDeliveredTask(task) ? task.completedAt ?? task.completedEventAt : null
}

/** 被取消，或未完成就归档：不算交付，也不拖住它所在的需求。 */
export function isDiscardedTask(task: Pick<AutonomyTaskInput, 'status'> & DeliveryFields): boolean {
  return (task.status === 'cancelled' || task.status === 'archived') && !isDeliveredTask(task)
}

/** 由全部会话行求根会话：沿父会话上溯到头，找不到父会话时它自己就是根；会话库里没有的返回 null。 */
export function resolveSessionRoots(sessions: readonly AutonomySessionInput[]): (id: string) => string | null {
  const parent = new Map<string, string | null>()
  for (const s of sessions) if (!parent.has(s.id)) parent.set(s.id, s.parentSessionId)
  return (id: string): string | null => {
    if (!parent.has(id)) return null
    let cur = id
    for (let depth = 0; depth < SESSION_CHAIN_MAX_DEPTH; depth += 1) {
      const p = parent.get(cur)
      if (!p || p === cur || !parent.has(p)) break
      cur = p
    }
    return cur
  }
}

interface TaskSignals {
  waitEpisodes: number
  instantPasses: number
  needsInput: number
  humanEvents: number
  unregisteredActor: number
  registeredActor: number
}
const noSignals = (): TaskSignals => ({ waitEpisodes: 0, instantPasses: 0, needsInput: 0, humanEvents: 0, unregisteredActor: 0, registeredActor: 0 })

function signalsOf(events: readonly AutonomyEventInput[], humanNames: ReadonlySet<string>, knownNames: ReadonlySet<string>): TaskSignals {
  const s = noSignals()
  const closeWait = (run: number): void => {
    if (run >= WAIT_EPISODE_MIN_EVENTS) s.waitEpisodes += 1
    else if (run > 0) s.instantPasses += 1
  }
  let waitRun = 0
  let inputRun = false
  for (const e of events) {
    if (e.kind === 'needs_decision') {
      waitRun += 1
      continue
    }
    closeWait(waitRun)
    waitRun = 0
    // 连续的「需要人输入」阻塞算一次。
    const needsInput = e.kind === 'blocked' && e.blockKind === 'needs_input'
    if (needsInput && !inputRun) s.needsInput += 1
    inputRun = needsInput
    if (e.actor !== null) {
      if (humanNames.has(e.actor)) s.humanEvents += 1
      else if (!knownNames.has(e.actor)) s.unregisteredActor += 1
      if (knownNames.has(e.actor)) s.registeredActor += 1
    }
  }
  closeWait(waitRun)
  return s
}

function quantile(sorted: readonly number[], q: number): number | null {
  if (sorted.length === 0) return null
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))]
}

interface Unit {
  key: string
  tasks: AutonomyTaskInput[]
  signals: TaskSignals
  /** 根会话里人发的消息数（首条不算） */
  messages: number
  channel: string
  channelClass: SessionChannelClass
}
const interventionsOf = (u: Unit): number => u.signals.waitEpisodes + u.signals.needsInput + u.signals.humanEvents + u.messages

function readingOf(units: readonly Unit[]): AutonomyReading {
  const values = units.map(interventionsOf).sort((a, b) => a - b)
  const autonomous = values.filter((v) => v <= AUTONOMY_MAX_INTERVENTIONS).length
  const small = units.length < AUTONOMY_MIN_SAMPLE
  const rate = small || units.length === 0 ? null : autonomous / units.length
  const total = values.reduce((a, b) => a + b, 0)
  const ranked = units
    .map((u) => ({ u, n: interventionsOf(u) }))
    .sort((a, b) => b.n - a.n || b.u.tasks.length - a.u.tasks.length || a.u.key.localeCompare(b.u.key))
  const topSum = ranked.slice(0, Math.ceil(AUTONOMY_CONCENTRATION_SHARE * ranked.length)).reduce((a, r) => a + r.n, 0)
  const sum = (pick: (s: TaskSignals) => number): number => units.reduce((a, u) => a + pick(u.signals), 0)
  return {
    units: units.length,
    autonomous,
    rate: rate === null ? null : Math.round(rate * 1000) / 1000,
    stage: judgeStage(rate),
    median: quantile(values, 0.5),
    p90: quantile(values, 0.9),
    max: values.length ? values[values.length - 1] : null,
    distribution: {
      zero: values.filter((v) => v === 0).length,
      low: values.filter((v) => v >= 1 && v <= 3).length,
      mid: values.filter((v) => v >= 4 && v <= AUTONOMY_MAX_INTERVENTIONS).length,
      high: values.filter((v) => v > AUTONOMY_MAX_INTERVENTIONS).length,
    },
    interventions: {
      waitEpisodes: sum((s) => s.waitEpisodes),
      needsInput: sum((s) => s.needsInput),
      humanEvents: sum((s) => s.humanEvents),
      humanMessages: units.reduce((a, u) => a + u.messages, 0),
      total,
    },
    concentration: total > 0 ? Math.round((topSum / total) * 1000) / 1000 : null,
    top: ranked.filter((r) => r.n > 0).slice(0, AUTONOMY_TOP_UNITS).map((r) => ({
      board: mainBoardOf(r.u.tasks),
      tasks: r.u.tasks.length,
      interventions: r.n,
      channel: r.u.channel,
    })),
    smallSample: small,
  }
}

/** 一个需求的任务最多的那块板（并列取名字靠前的）。 */
function mainBoardOf(tasks: readonly AutonomyTaskInput[]): string {
  const count = new Map<string, number>()
  for (const t of tasks) count.set(t.board, (count.get(t.board) ?? 0) + 1)
  return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? ''
}

/** 纯函数：由已采集的数据算两种口径的读数，不做任何读写。 */
export function buildRequirementAutonomy(input: RequirementAutonomyInput): RequirementAutonomyReport {
  const { now, tasks, events, humanMessages, humanNames, knownNames } = input
  const sources: AutonomySources = input.sources ?? { kanban: 'ok', sessions: 'ok', identities: 'ok' }
  const cutoff = now - input.windowDays * DAY_MS
  const rootOf = resolveSessionRoots(input.sessions)
  const sourceOf = new Map<string, string>()
  for (const s of input.sessions) if (!sourceOf.has(s.id)) sourceOf.set(s.id, s.source)

  const eventsByTask = new Map<string, AutonomyEventInput[]>()
  for (const e of events) {
    const list = eventsByTask.get(e.taskId)
    if (list) list.push(e)
    else eventsByTask.set(e.taskId, [e])
  }
  const signalsByTask = new Map<string, TaskSignals>()
  const signalsOfTask = (taskId: string): TaskSignals => {
    let s = signalsByTask.get(taskId)
    if (!s) {
      s = signalsOf(eventsByTask.get(taskId) ?? [], humanNames, knownNames)
      signalsByTask.set(taskId, s)
    }
    return s
  }

  const byTaskUnits: Unit[] = []
  const groups = new Map<string, { tasks: AutonomyTaskInput[]; inWindow: number; open: number }>()
  const cov = { tasksTotal: tasks.length, deliveredTasks: 0, inWindowTasks: 0, discardedTasks: 0, withoutCompletionTime: 0, tasksWithoutSession: 0, unmatchedSessionTasks: 0, unfinishedUnits: 0 }
  for (const t of tasks) {
    const deliveredAt = deliveredAtOf(t)
    const inWindow = deliveredAt !== null && deliveredAt >= cutoff
    if (isDeliveredTask(t)) cov.deliveredTasks += 1
    else if (isDiscardedTask(t)) cov.discardedTasks += 1
    if (isDeliveredTask(t) && deliveredAt === null) cov.withoutCompletionTime += 1
    if (inWindow) {
      cov.inWindowTasks += 1
      byTaskUnits.push({ key: `${t.board}\u0000${t.taskId}`, tasks: [t], signals: signalsOfTask(t.taskId), messages: 0, channel: '', channelClass: 'unknown' })
      if (t.sessionId && !sourceOf.has(t.sessionId)) cov.unmatchedSessionTasks += 1
    }
    if (!t.sessionId) cov.tasksWithoutSession += 1
    const key = t.sessionId ? `s\u0000${rootOf(t.sessionId) ?? t.sessionId}` : `t\u0000${t.board}\u0000${t.taskId}`
    let g = groups.get(key)
    if (!g) groups.set(key, (g = { tasks: [], inWindow: 0, open: 0 }))
    g.tasks.push(t)
    if (inWindow) g.inWindow += 1
    // 未收尾＝既没交付也没弃置（待办、就绪、阻塞、进行中等）。
    if (deliveredAt === null && !isDiscardedTask(t)) g.open += 1
  }

  const bySessionUnits: Unit[] = []
  const channelCount = new Map<string, AutonomyChannel>()
  const extra = { automationUnits: 0, ambiguousUnits: 0, unmatchedUnits: 0, instantPasses: 0, unregisteredActorEvents: 0, registeredActorEvents: 0 }
  for (const [key, g] of groups) {
    if (g.inWindow === 0) continue
    // 需求交付了一半时介入数不代表完整链路：还有未收尾任务的需求不进分母。
    if (g.open > 0) {
      cov.unfinishedUnits += 1
      continue
    }
    const signals = noSignals()
    // 交付了的任务与弃置的任务都数介入：弃置的卡也可能耗过人的时间。
    for (const t of g.tasks) {
      const s = signalsOfTask(t.taskId)
      signals.waitEpisodes += s.waitEpisodes
      signals.needsInput += s.needsInput
      signals.humanEvents += s.humanEvents
      extra.instantPasses += s.instantPasses
      extra.unregisteredActorEvents += s.unregisteredActor
      extra.registeredActorEvents += s.registeredActor
    }
    const first = g.tasks[0]
    let channel = ''
    let channelClass: SessionChannelClass = 'unknown'
    let messages = 0
    if (first.sessionId) {
      const root = rootOf(first.sessionId)
      const rootSource = root ? sourceOf.get(root) ?? null : null
      channelClass = classifySessionSource(rootSource)
      channel = rootSource ?? ''
      if (channelClass === 'human' && root) messages = Math.max(0, (humanMessages[root] ?? 0) - 1)
    }
    // 没有来源会话的任务自成需求，没有会话消息可数，不算「找不到会话」。
    if (channelClass === 'automation') extra.automationUnits += 1
    else if (channelClass === 'ambiguous') extra.ambiguousUnits += 1
    else if (channelClass === 'unknown' && first.sessionId && sources.sessions !== 'failed') extra.unmatchedUnits += 1
    const c = channelCount.get(channel) ?? { source: channel, channel: channelClass, units: 0 }
    c.units += 1
    channelCount.set(channel, c)
    bySessionUnits.push({ key, tasks: g.tasks, signals, messages, channel, channelClass })
  }

  return {
    available: sources.kanban !== 'failed',
    generatedAt: now,
    windowDays: input.windowDays,
    byTask: readingOf(byTaskUnits),
    bySession: readingOf(bySessionUnits),
    threshold: {
      maxInterventions: AUTONOMY_MAX_INTERVENTIONS,
      halfSupervisedRate: STAGE_HALF_SUPERVISED_RATE,
      fullAutonomyRate: STAGE_FULL_AUTONOMY_RATE,
      minSample: AUTONOMY_MIN_SAMPLE,
    },
    sources,
    channels: [...channelCount.values()].sort((a, b) => b.units - a.units || a.source.localeCompare(b.source)),
    coverage: {
      ...cov,
      ...extra,
      identities: knownNames.size,
      humanIdentities: humanNames.size,
      kanbanDbs: 0, unreadableKanbanDbs: 0, skippedBoardDirs: 0, sessionDbs: 0, unreadableSessionDbs: 0,
    },
    limits: [
      '仓里没有需求实体：需求按看板任务或发起会话归并，两种口径都是代理，并排给出、不合成一个数',
      '不经看板任务、在会话里直接完成的交付不在分母',
      '人工介入只数可观测的四个信号（停下等授权、需要人输入、登记为人的操作、人在根会话里发的消息），口头与聊天工具里的介入、审查代码的时间不在内',
      '会话消息只数根会话里「用户」角色的条数，不看内容：提需求与说「继续」都算一次',
      '自动化通道与一次性运行的会话里人有没有介入看不出来，这两类需求只数看板信号',
      '「全托管」只说明介入次数达标，不说明交付质量',
      '与 metricpolicy/derive.ts 的 autonomyRate（自治刻度指派率：派给 AL≥4 目标承接的任务占比）是两个量，不要混用',
    ],
    problems: {},
  }
}

// ── 读取 ──

const toMs = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN
  if (!Number.isFinite(n)) return null
  return n < 1e12 ? n * 1000 : n
}
const text = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)
const msg = (e: unknown): string => (e instanceof Error ? e.message : String(e))
/** 让出事件循环：读几十个库时别把网关卡住。 */
const breathe = (): Promise<void> => new Promise((r) => setImmediate(r))

function openReadonly(dbPath: string): DatabaseSync {
  return new DatabaseSync(dbPath, { readOnly: true })
}

/** 要读的看板库：主库加具名板，下划线前缀的归档容器目录不读。 */
export function kanbanDbPathsForAutonomy(home: string): { files: string[]; skippedBoardDirs: number } {
  const kept = namedBoardDbsOf(home, { skipUnderscored: true })
  const files = kept.map((e) => e.dbPath)
  const main = mainDbOf(home)
  if (main && !files.includes(main)) files.unshift(main)
  return { files, skippedBoardDirs: namedBoardDbsOf(home).length - kept.length }
}

/** 要读的会话库：家目录下的一个，加各档位目录下各一个。 */
export function sessionDbPathsForAutonomy(home: string): string[] {
  const out: string[] = []
  const root = join(home, 'state.db')
  if (existsSync(root)) out.push(root)
  try {
    for (const name of readdirSync(join(home, 'profiles'))) {
      const p = join(home, 'profiles', name, 'state.db')
      try {
        if (statSync(p).isFile()) out.push(p)
      } catch {
        // 读不到状态的条目不进清单
      }
    }
  } catch {
    // 没有 profiles 目录：只有家目录下的会话库
  }
  return out.sort()
}

/** 生产读数：三个来源各读各的；哪个来源读不到或只读到一部分记进 sources 与 problems，其余照算。 */
export async function readRequirementAutonomy(
  rawDays: unknown,
  now = Date.now(),
  paths: { kanbanHome?: string; hermesHomeDir?: string } = {},
): Promise<RequirementAutonomyReport> {
  const problems: Record<string, string> = {}
  const sources: AutonomySources = { kanban: 'ok', sessions: 'ok', identities: 'ok' }
  const n = typeof rawDays === 'number' || typeof rawDays === 'string' ? Number(rawDays) : NaN
  const windowDays = Number.isFinite(n) && n >= 1 ? Math.min(AUTONOMY_MAX_WINDOW_DAYS, Math.max(1, Math.round(n))) : AUTONOMY_DEFAULT_WINDOW_DAYS

  // 看板库
  const { files: kanbanFiles, skippedBoardDirs } = kanbanDbPathsForAutonomy(paths.kanbanHome?.trim() || kanbanHome())
  const tasks: AutonomyTaskInput[] = []
  const events: AutonomyEventInput[] = []
  let unreadableKanban = 0
  const unreadableKanbanFiles: string[] = []
  for (const file of kanbanFiles) {
    try {
      const db = openReadonly(file)
      try {
        const board = /boards\/([^/]+)\/kanban\.db$/.exec(file)?.[1] ?? 'default'
        const completed = new Map<string, number | null>()
        for (const r of db.prepare("SELECT task_id, created_at FROM task_events WHERE kind = 'completed' ORDER BY id").all() as Array<{ task_id: string; created_at: unknown }>) {
          if (!completed.has(r.task_id)) completed.set(r.task_id, toMs(r.created_at))
        }
        for (const r of db.prepare('SELECT id, status, completed_at, session_id FROM tasks').all() as Array<{ id: string; status: string; completed_at: unknown; session_id: unknown }>) {
          tasks.push({ board, taskId: r.id, sessionId: text(r.session_id), status: r.status, completedAt: toMs(r.completed_at), completedEventAt: completed.has(r.id) ? completed.get(r.id) ?? null : null })
        }
        // 只取裁决相关的几种事件与带操作人名字的事件；负载里的两个键在库里取，正文不进内存。
        // 只对阻塞行与带操作人名字的行解析负载、不在库里排序：最大的看板库这样读快四倍（实测 432 毫秒降到 89 毫秒）。
        const rows = db.prepare(
          `SELECT task_id, kind, id, CASE WHEN kind = 'blocked' AND json_valid(payload) THEN json_extract(payload, '$.kind') END AS block_kind,
                  CASE WHEN payload LIKE '%"actor"%' AND json_valid(payload) THEN json_extract(payload, '$.actor') END AS actor
           FROM task_events
           WHERE kind IN (${EVENT_KINDS.map(() => '?').join(',')}) OR payload LIKE '%"actor"%'`,
        ).all(...EVENT_KINDS) as Array<{ task_id: string; kind: string; id: number; block_kind: unknown; actor: unknown }>
        // 等待段按事件序号切，纯函数要求任务内按序号升序；全表扫描不保证顺序，这里排一次。
        rows.sort((a, b) => (a.task_id < b.task_id ? -1 : a.task_id > b.task_id ? 1 : a.id - b.id))
        for (const r of rows) events.push({ taskId: r.task_id, kind: r.kind, blockKind: text(r.block_kind), actor: text(r.actor) })
      } finally {
        db.close()
      }
    } catch (e) {
      unreadableKanban += 1
      if (unreadableKanbanFiles.length < 5) unreadableKanbanFiles.push(`${file}：${msg(e)}`)
    }
    await breathe()
  }
  if (kanbanFiles.length > 0 && unreadableKanban === kanbanFiles.length) {
    sources.kanban = 'failed'
    problems.kanban = `${kanbanFiles.length} 个看板库都读不到（${unreadableKanbanFiles.join('；')}），本次没有读数`
  } else if (unreadableKanban > 0) {
    sources.kanban = 'degraded'
    problems.kanban = `有 ${unreadableKanban} 个看板库读不到（${unreadableKanbanFiles.join('；')}），读数可能偏少`
  }

  // 会话库：先读会话行，再只为「人在对话」通道的根会话数消息条数。
  const sessionFiles = sessionDbPathsForAutonomy(paths.hermesHomeDir?.trim() || hermesHome())
  const sessions: AutonomySessionInput[] = []
  const dbOfSession = new Map<string, string>()
  let unreadableSessions = 0
  const unreadableSessionFiles: string[] = []
  for (const file of sessionFiles) {
    try {
      const db = openReadonly(file)
      try {
        for (const r of db.prepare('SELECT id, source, parent_session_id AS parent FROM sessions').all() as Array<{ id: string; source: unknown; parent: unknown }>) {
          sessions.push({ id: r.id, source: text(r.source) ?? '', parentSessionId: text(r.parent) })
          if (!dbOfSession.has(r.id)) dbOfSession.set(r.id, file)
        }
      } finally {
        db.close()
      }
    } catch (e) {
      unreadableSessions += 1
      if (unreadableSessionFiles.length < 5) unreadableSessionFiles.push(`${file}：${msg(e)}`)
    }
    await breathe()
  }
  if (sessionFiles.length > 0 && unreadableSessions === sessionFiles.length) {
    sources.sessions = 'failed'
    problems.sessions = `${sessionFiles.length} 个会话库都读不到（${unreadableSessionFiles.join('；')}），按发起会话口径没有数会话消息，读数偏乐观`
  } else if (unreadableSessions > 0) {
    sources.sessions = 'degraded'
    problems.sessions = `有 ${unreadableSessions} 个会话库读不到（${unreadableSessionFiles.join('；')}），部分需求的会话消息没数上，读数偏乐观`
  }
  const humanMessages: Record<string, number> = {}
  if (sources.sessions !== 'failed') {
    const rootOf = resolveSessionRoots(sessions)
    const wanted = new Map<string, Set<string>>()
    for (const t of tasks) {
      const root = t.sessionId ? rootOf(t.sessionId) : null
      const file = root ? dbOfSession.get(root) : undefined
      if (!root || !file) continue
      let set = wanted.get(file)
      if (!set) wanted.set(file, (set = new Set()))
      set.add(root)
    }
    let messageFailed = 0
    let messageFailedAt = ''
    for (const [file, set] of wanted) {
      try {
        const db = openReadonly(file)
        try {
          const list = [...set]
          for (let i = 0; i < list.length; i += SQL_CHUNK) {
            const chunk = list.slice(i, i + SQL_CHUNK)
            const rows = db.prepare(
              `SELECT session_id, COUNT(*) AS n FROM messages WHERE role = 'user' AND session_id IN (${chunk.map(() => '?').join(',')}) GROUP BY session_id`,
            ).all(...chunk) as Array<{ session_id: string; n: number }>
            for (const r of rows) humanMessages[r.session_id] = r.n
          }
        } finally {
          db.close()
        }
      } catch (e) {
        messageFailed += 1
        if (!messageFailedAt) messageFailedAt = `${file}：${msg(e)}`
      }
      await breathe()
    }
    if (messageFailed > 0) {
      sources.sessions = 'degraded'
      problems.messages = `有 ${messageFailed} 个会话库的消息条数读不到（${messageFailedAt}），这些需求的会话消息按零计，读数偏乐观`
    }
  }

  // 身份台账
  let humanNames: ReadonlySet<string> = new Set()
  let knownNames: ReadonlySet<string> = new Set()
  try {
    const identities = listIdentities()
    knownNames = new Set(identities.map((i) => i.name))
    humanNames = new Set(identities.filter((i) => i.kind === 'human').map((i) => i.name))
  } catch (e) {
    sources.identities = 'failed'
    problems.identities = `身份台账读不到：${msg(e)}；登记为人的操作没有计入，带操作人名字的事件全部按未登记处理`
  }

  const report = buildRequirementAutonomy({ now, windowDays, tasks, events, sessions, humanMessages, humanNames, knownNames, sources })
  return {
    ...report,
    coverage: {
      ...report.coverage,
      kanbanDbs: kanbanFiles.length,
      unreadableKanbanDbs: unreadableKanban,
      skippedBoardDirs,
      sessionDbs: sessionFiles.length,
      unreadableSessionDbs: unreadableSessions,
    },
    problems,
  }
}

/** 短缓存：一次读数要打开几十个库（本机冷读约一秒），同一窗口 30 秒内复用，并发请求合并成一次读。 */
let cache: { key: string; at: number; value: Promise<RequirementAutonomyReport> } | null = null
export function requirementAutonomyCached(
  rawDays: unknown,
  now = Date.now(),
  paths: { kanbanHome?: string; hermesHomeDir?: string } = {},
): Promise<RequirementAutonomyReport> {
  const key = `${rawDays}\u0000${paths.kanbanHome ?? ''}\u0000${paths.hermesHomeDir ?? ''}`
  if (cache && cache.key === key && now - cache.at < CACHE_TTL_MS) return cache.value
  const value = readRequirementAutonomy(rawDays, now, paths)
  cache = { key, at: now, value }
  return value
}
export function _resetRequirementAutonomyCacheForTests(): void {
  cache = null
}
