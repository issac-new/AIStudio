// 需求自主完成率读数单元（2026-12-19 吸收 L056）：纯函数的两种口径、四个介入信号、通道分类、
// 四档分布与分位、阶段门槛两头、样本不足、集中度、确定性，以及会话来源词表的漂移守门。
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  AMBIGUOUS_SESSION_SOURCES,
  AUTOMATION_SESSION_SOURCES,
  AUTONOMY_MAX_INTERVENTIONS,
  buildRequirementAutonomy,
  classifySessionSource,
  deliveredAtOf,
  isDeliveredTask,
  isDiscardedTask,
  judgeStage,
  resolveSessionRoots,
} from '../requirement-autonomy'
import type { AutonomyEventInput, AutonomySessionInput, AutonomyTaskInput, RequirementAutonomyInput } from '../requirement-autonomy'

const NOW = new Date(2026, 11, 19, 12, 0, 0).getTime()
const DAY = 86_400_000
const HUMAN = new Set(['张三'])
const KNOWN = new Set(['张三', 'orchestrator'])

let seq = 0
const task = (over: Partial<AutonomyTaskInput> = {}): AutonomyTaskInput => ({
  board: 'swarm',
  taskId: `t-${++seq}`,
  sessionId: null,
  status: 'done',
  completedAt: NOW - 1000,
  completedEventAt: null,
  ...over,
})
const nd = (taskId: string): AutonomyEventInput => ({ taskId, kind: 'needs_decision', blockKind: null, actor: null })
const ev = (taskId: string, kind: string, over: Partial<AutonomyEventInput> = {}): AutonomyEventInput => ({ taskId, kind, blockKind: null, actor: null, ...over })
const session = (id: string, source: string, parentSessionId: string | null = null): AutonomySessionInput => ({ id, source, parentSessionId })

const build = (over: Partial<RequirementAutonomyInput> = {}) =>
  buildRequirementAutonomy({
    now: NOW,
    windowDays: 90,
    tasks: [],
    events: [],
    sessions: [],
    humanMessages: {},
    humanNames: HUMAN,
    knownNames: KNOWN,
    ...over,
  })

/** 造一组任务，第 i 个任务的介入次数由 waitsOf 配成 counts[i]（每段等待授权算一次）。*/
const tasksWithWaits = (counts: number[]): AutonomyTaskInput[] => {
  seq = 0
  return counts.map((_, i) => task({ taskId: `w-${i}`, board: `b${i}` }))
}
/** 给 tasksWithWaits 造出来的任务各配 n 段等待授权：每段两条等待裁决事件，段与段之间用一次认领隔开。 */
const waitsOf = (counts: number[]): AutonomyEventInput[] => counts.flatMap((n, i) => waitsFor(`w-${i}`, n))
const waitsFor = (taskId: string, n: number): AutonomyEventInput[] => {
  const out: AutonomyEventInput[] = []
  for (let k = 0; k < n; k += 1) out.push(nd(taskId), nd(taskId), ev(taskId, 'claimed'))
  return out
}

describe('需求自主完成率：交付判定与窗口', () => {
  it('已交付＝已完成，或已归档且带完成事件；被取消与未完成就归档算弃置；其余算未收尾', () => {
    expect(isDeliveredTask(task({ status: 'done' }))).toBe(true)
    expect(deliveredAtOf(task({ status: 'done', completedAt: 5, completedEventAt: 9 }))).toBe(5)
    expect(isDeliveredTask(task({ status: 'archived', completedEventAt: 9 }))).toBe(true)
    // 已交付但没有完成时间：回落到完成事件。
    expect(deliveredAtOf(task({ status: 'archived', completedAt: null, completedEventAt: 9 }))).toBe(9)
    expect(isDeliveredTask(task({ status: 'archived' }))).toBe(false)
    expect(isDiscardedTask(task({ status: 'archived' }))).toBe(true)
    expect(isDiscardedTask(task({ status: 'cancelled' }))).toBe(true)
    expect(isDiscardedTask(task({ status: 'ready' }))).toBe(false)
    expect(deliveredAtOf(task({ status: 'ready' }))).toBeNull()
  })

  it('窗口按完成时间：窗口外的已交付任务不进分母，只进已交付总数；没有完成时间的单列', () => {
    const r = build({
      tasks: [
        task({ taskId: 'in', completedAt: NOW - DAY }),
        task({ taskId: 'old', completedAt: NOW - 91 * DAY }),
        task({ taskId: 'no-time', completedAt: null }),
      ],
    })
    expect(r.available).toBe(true)
    expect(r.byTask.units).toBe(1)
    expect(r.coverage.deliveredTasks).toBe(3)
    expect(r.coverage.inWindowTasks).toBe(1)
    expect(r.coverage.withoutCompletionTime).toBe(1)
  })

  it('什么都没有但看板库读到了：可用，两种口径都是零个需求、比例与阶段为空', () => {
    const r = build()
    expect(r.available).toBe(true)
    expect(r.byTask).toMatchObject({ units: 0, autonomous: 0, rate: null, stage: null, median: null, p90: null, max: null, concentration: null, top: [], smallSample: true })
    expect(r.bySession.units).toBe(0)
    expect(r.channels).toEqual([])
  })
})

describe('需求自主完成率：人工介入的四个信号', () => {
  it('等待裁决按段计：只写一条就通过不算介入；两条及以上算一段；认领把前后两段分开；末尾一段照算', () => {
    const tasks = ['a', 'b', 'c', 'd', 'e'].map((id) => task({ taskId: id }))
    const events = [
      nd('a'),
      nd('b'), nd('b'), nd('b'), nd('b'),
      nd('c'), nd('c'), nd('c'), ev('c', 'claimed'), nd('c'),
      nd('d'), nd('d'), ev('d', 'claimed'), nd('d'), nd('d'), nd('d'),
      nd('e'), nd('e'), ev('e', 'claimed'),
    ]
    const r = build({ tasks, events })
    // a 一条不算；b 四条一段；c 三段一条被认领分开＝一段加一次直通；d 两段；e 一段。
    expect(r.byTask.interventions.waitEpisodes).toBe(5)
    expect(r.coverage.instantPasses).toBe(2)
    expect(r.byTask.interventions.total).toBe(5)
  })

  it('只写一条就通过记入「授权已在位」；按发起会话口径里它同样不算介入', () => {
    const r = build({
      tasks: [task({ taskId: 'a', sessionId: 's-a' }), task({ taskId: 'b', sessionId: 's-a' })],
      events: [nd('a'), nd('b'), ev('b', 'claimed')],
      sessions: [session('s-a', 'cron')],
    })
    expect(r.byTask.interventions.waitEpisodes).toBe(0)
    expect(r.byTask.interventions.total).toBe(0)
    expect(r.bySession.interventions.total).toBe(0)
    expect(r.coverage.instantPasses).toBe(2)
  })

  it('需要人输入：连续的阻塞算一次，中间隔着解阻再阻塞算两次，其它阻塞不算', () => {
    const tasks = [task({ taskId: 'a' }), task({ taskId: 'b' }), task({ taskId: 'c' })]
    const r = build({
      tasks,
      events: [
        ev('a', 'blocked', { blockKind: 'needs_input' }), ev('a', 'blocked', { blockKind: 'needs_input' }),
        ev('b', 'blocked', { blockKind: 'needs_input' }), ev('b', 'unblocked'), ev('b', 'blocked', { blockKind: 'needs_input' }),
        ev('c', 'blocked', { blockKind: 'worker_busy' }),
      ],
    })
    expect(r.byTask.interventions.needsInput).toBe(3)
    expect(r.byTask.interventions.total).toBe(3)
  })

  it('看板事件的操作系统按身份台账判：登记为人的计入；登记为代理的不计；没登记的单列', () => {
    const r = build({
      tasks: [task({ taskId: 'a' })],
      events: [
        ev('a', 'commented', { actor: '张三' }), ev('a', 'commented', { actor: '张三' }),
        ev('a', 'commented', { actor: 'orchestrator' }),
        ev('a', 'commented', { actor: 'someone-else' }),
      ],
    })
    expect(r.byTask.interventions.humanEvents).toBe(2)
    expect(r.coverage.registeredActorEvents).toBe(3)
    expect(r.coverage.unregisteredActorEvents).toBe(1)
    expect(r.coverage.identities).toBe(2)
    expect(r.coverage.humanIdentities).toBe(1)
  })
})

describe('需求自主完成率：两种需求口径', () => {
  it('按看板任务：一个已交付任务一个需求，介入不分摊', () => {
    const tasks = tasksWithWaits([0, 2, 5])
    const r = build({ tasks, events: waitsOf([0, 2, 5]) })
    expect(r.byTask.units).toBe(3)
    expect(r.byTask.interventions.waitEpisodes).toBe(7)
    expect(r.byTask.distribution).toEqual({ zero: 1, low: 1, mid: 1, high: 0 })
  })

  it('按发起会话：同一根会话派生的任务合成一个需求，介入相加；上溯父会话找根', () => {
    const tasks = [
      task({ taskId: 'a', sessionId: 'child-1' }),
      task({ taskId: 'b', sessionId: 'child-2' }),
      task({ taskId: 'c', sessionId: 'other' }),
    ]
    const sessions = [
      session('child-1', 'subagent', 'root'), session('child-2', 'subagent', 'mid'), session('mid', 'subagent', 'root'),
      session('root', 'tui'), session('other', 'cli'),
    ]
    const r = build({
      tasks,
      events: [...waitsFor('a', 2), ...waitsFor('b', 1)],
      sessions,
      humanMessages: { root: 3, other: 1 },
    })
    expect(r.bySession.units).toBe(2)
    // root：两段＋一段等待＝3，加根会话里首条之后的 2 条消息＝5；other：首条不算，0。
    expect(r.bySession.interventions).toEqual({ waitEpisodes: 3, needsInput: 0, humanEvents: 0, humanMessages: 2, total: 5 })
    expect(r.bySession.distribution).toEqual({ zero: 1, low: 0, mid: 1, high: 0 })
    expect(r.byTask.interventions.total).toBe(3)
  })

  it('没有来源会话的任务自成需求，不算「找不到会话」', () => {
    const r = build({ tasks: [task({ taskId: 'a' }), task({ taskId: 'b' })] })
    expect(r.bySession.units).toBe(2)
    expect(r.coverage.unmatchedUnits).toBe(0)
    expect(r.coverage.tasksWithoutSession).toBe(2)
  })

  it('还有未收尾任务的需求不进分母，单列；被取消与未完成就归档的任务不拖住需求，但它们的介入照数', () => {
    const tasks = [
      task({ taskId: 'done-1', sessionId: 's-done' }),
      task({ taskId: 'cancelled', sessionId: 's-done', status: 'cancelled' }),
      task({ taskId: 'done-2', sessionId: 's-open' }),
      task({ taskId: 'todo', sessionId: 's-open', status: 'todo', completedAt: null }),
    ]
    const r = build({
      tasks,
      events: [...waitsFor('cancelled', 3), ...waitsFor('todo', 1)],
      sessions: [session('s-done', 'cli'), session('s-open', 'cli')],
    })
    expect(r.bySession.units).toBe(1)
    expect(r.coverage.unfinishedUnits).toBe(1)
    // 被取消的任务上那三段等待算进它所在的需求；未收尾任务上的那段不算（需求没进分母）。
    expect(r.bySession.interventions.waitEpisodes).toBe(3)
    expect(r.byTask.interventions.waitEpisodes).toBe(0)
    expect(r.coverage.discardedTasks).toBe(1)
    expect(r.byTask.units).toBe(2)
  })
})

describe('需求自主完成率：会话通道与消息', () => {
  it('来源归类：自动化、一次性运行、人在对话、找不到', () => {
    for (const s of AUTOMATION_SESSION_SOURCES) expect(classifySessionSource(s)).toBe('automation')
    for (const s of AMBIGUOUS_SESSION_SOURCES) expect(classifySessionSource(s)).toBe('ambiguous')
    for (const s of ['tui', 'desktop', 'cli', 'acp', 'local', 'weixin', 'telegram', '没见过的来源']) expect(classifySessionSource(s)).toBe('human')
    expect(classifySessionSource('')).toBe('unknown')
    expect(classifySessionSource(null)).toBe('unknown')
    expect(classifySessionSource(undefined)).toBe('unknown')
  })

  it('只数人在对话通道的根会话消息，首条不算；自动化与一次性运行的需求只数看板信号', () => {
    const tasks = ['tui', 'cron', 'oneshot', 'local'].map((s) => task({ taskId: `k-${s}`, sessionId: `s-${s}` }))
    const sessions = [session('s-tui', 'tui'), session('s-cron', 'cron'), session('s-oneshot', 'oneshot'), session('s-local', 'local')]
    const r = build({ tasks, sessions, humanMessages: { 's-tui': 1, 's-cron': 50, 's-oneshot': 9, 's-local': 12 } })
    expect(r.bySession.units).toBe(4)
    expect(r.bySession.interventions.humanMessages).toBe(11)
    expect(r.bySession.distribution).toEqual({ zero: 3, low: 0, mid: 0, high: 1 })
    expect(r.coverage.automationUnits).toBe(1)
    expect(r.coverage.ambiguousUnits).toBe(1)
    // 单元数并列时按来源名排序。
    expect(r.channels).toEqual([
      { source: 'cron', channel: 'automation', units: 1 },
      { source: 'local', channel: 'human', units: 1 },
      { source: 'oneshot', channel: 'ambiguous', units: 1 },
      { source: 'tui', channel: 'human', units: 1 },
    ])
  })

  it('来源会话在会话库里找不到：需求照进分母，消息不计，单列', () => {
    const r = build({ tasks: [task({ taskId: 'a', sessionId: 'ghost' })], humanMessages: { ghost: 99 } })
    expect(r.bySession.units).toBe(1)
    expect(r.bySession.interventions.humanMessages).toBe(0)
    expect(r.coverage.unmatchedUnits).toBe(1)
    expect(r.coverage.unmatchedSessionTasks).toBe(1)
  })

  it('根会话上溯最多 32 层，成环不会转不出来', () => {
    const ring = ['a', 'b', 'c'].map((id) => session(id, 'cli', id === 'a' ? 'c' : String.fromCharCode(id.charCodeAt(0) - 1)))
    const rootOf = resolveSessionRoots(ring)
    expect(rootOf('a')).toBeTruthy()
    expect(rootOf('nope')).toBeNull()
    // 长链：第 33 层之外的祖先不再追。
    const long = Array.from({ length: 40 }, (_, i) => session(`n${i}`, 'cli', i === 0 ? null : `n${i - 1}`))
    expect(resolveSessionRoots(long)('n39')).toBe('n7')
  })
})

describe('需求自主完成率：分布、门槛与集中度', () => {
  it('四档分布与分位：0 次、1 至 3 次、4 至 10 次、超过 10 次；中位数与九成分位', () => {
    const counts = [0, 1, 3, 4, 10, 11]
    const r = build({ tasks: tasksWithWaits(counts), events: waitsOf(counts) })
    expect(r.byTask.distribution).toEqual({ zero: 1, low: 2, mid: 2, high: 1 })
    expect(r.byTask.median).toBe(3)
    expect(r.byTask.p90).toBe(11)
    expect(r.byTask.max).toBe(11)
    expect(r.byTask.autonomous).toBe(5)
    expect(r.byTask.rate).toBe(0.833)
    expect(r.byTask.stage).toBe('half')
  })

  it('阶段门槛严格大于：正好九成是半托管，正好七成是未达半托管', () => {
    expect(judgeStage(0.9)).toBe('half')
    expect(judgeStage(0.901)).toBe('full')
    expect(judgeStage(0.7)).toBe('none')
    expect(judgeStage(0.701)).toBe('half')
    expect(judgeStage(0)).toBe('none')
    expect(judgeStage(1)).toBe('full')
    expect(judgeStage(null)).toBeNull()
    // 十个需求九个自主＝正好九成。
    const nine = build({ tasks: tasksWithWaits([0, 0, 0, 0, 0, 0, 0, 0, 0, 11]), events: waitsOf([0, 0, 0, 0, 0, 0, 0, 0, 0, 11]) })
    expect(nine.byTask.rate).toBe(0.9)
    expect(nine.byTask.stage).toBe('half')
  })

  it('样本不足五个需求：比例与阶段留空；满五个照算', () => {
    const four = build({ tasks: tasksWithWaits([0, 0, 0, 0]) })
    expect(four.byTask.smallSample).toBe(true)
    expect(four.byTask.rate).toBeNull()
    expect(four.byTask.stage).toBeNull()
    expect(four.byTask.autonomous).toBe(4)
    const five = build({ tasks: tasksWithWaits([0, 0, 0, 0, 0]) })
    expect(five.byTask.smallSample).toBe(false)
    expect(five.byTask.rate).toBe(1)
    expect(five.byTask.stage).toBe('full')
  })

  it('集中度：介入最多的那一成需求占全部介入的比例；介入最多的需求只列前五，不带标题与会话号', () => {
    const counts = [100, 1, 1, 1, 1, 1, 1, 1, 1, 1]
    const r = build({ tasks: tasksWithWaits(counts), events: waitsOf(counts) })
    expect(r.byTask.concentration).toBe(0.917)
    expect(r.byTask.top).toHaveLength(5)
    expect(r.byTask.top[0]).toEqual({ board: 'b0', tasks: 1, interventions: 100, channel: '' })
    const withIds = build({
      tasks: [task({ taskId: 'TASK-SECRET-ID', sessionId: 'SESSION-SECRET-ID', board: 'swarm' })],
      events: [nd('TASK-SECRET-ID'), nd('TASK-SECRET-ID')],
      sessions: [session('SESSION-SECRET-ID', 'tui')],
      humanMessages: { 'SESSION-SECRET-ID': 4 },
    })
    // 一段等待加根会话首条之后的 3 条消息。
    expect(withIds.bySession.top[0]).toEqual({ board: 'swarm', tasks: 1, interventions: 4, channel: 'tui' })
    expect(JSON.stringify(withIds)).not.toContain('SECRET')
  })

  it('没有介入时集中度为空、清单为空', () => {
    const r = build({ tasks: tasksWithWaits([0, 0, 0]) })
    expect(r.byTask.concentration).toBeNull()
    expect(r.byTask.top).toEqual([])
  })

  it('来源读不到时如实标出：看板库读不到才算不可用；会话库读不到时需求照算、通道不再算作「找不到会话」', () => {
    const tasks = [task({ taskId: 'a', sessionId: 's-a' }), task({ taskId: 'b' })]
    const failed = build({ tasks, sources: { kanban: 'failed', sessions: 'ok', identities: 'ok' } })
    expect(failed.available).toBe(false)
    const sessionsFailed = build({ tasks, sources: { kanban: 'degraded', sessions: 'failed', identities: 'failed' } })
    expect(sessionsFailed.available).toBe(true)
    expect(sessionsFailed.bySession.units).toBe(2)
    expect(sessionsFailed.coverage.unmatchedUnits).toBe(0)
    expect(sessionsFailed.sources).toEqual({ kanban: 'degraded', sessions: 'failed', identities: 'failed' })
  })

  it('阈值随读数返回，与常量一致；介入上限恰好等于阈值时算自主', () => {
    const counts = [AUTONOMY_MAX_INTERVENTIONS, AUTONOMY_MAX_INTERVENTIONS + 1]
    const r = build({ tasks: tasksWithWaits(counts), events: waitsOf(counts) })
    expect(r.threshold).toEqual({ maxInterventions: 10, halfSupervisedRate: 0.7, fullAutonomyRate: 0.9, minSample: 5 })
    expect(r.byTask.autonomous).toBe(1)
  })

  it('确定性：任务、事件与会话行的输入顺序不同，读数逐字节相同（任务内事件顺序不变）', () => {
    const tasks = [
      task({ taskId: 'a', sessionId: 's-1' }), task({ taskId: 'b', sessionId: 's-1' }), task({ taskId: 'c', sessionId: 's-2' }), task({ taskId: 'd' }),
    ]
    const sessions = [session('s-1', 'tui'), session('s-2', 'cron')]
    const one = build({
      tasks,
      events: [...waitsFor('a', 2), ...waitsFor('b', 1), ev('c', 'blocked', { blockKind: 'needs_input' }), ev('d', 'commented', { actor: '张三' })],
      sessions,
      humanMessages: { 's-1': 7 },
    })
    // 同一批事件，任务之间交错排列，任务内顺序不变。
    const two = build({
      tasks: [...tasks].reverse(),
      events: [nd('b'), nd('a'), nd('a'), ev('a', 'claimed'), ev('c', 'blocked', { blockKind: 'needs_input' }), nd('b'), ev('b', 'claimed'), nd('a'), ev('d', 'commented', { actor: '张三' }), nd('a'), ev('a', 'claimed')],
      sessions: [...sessions].reverse(),
      humanMessages: { 's-1': 7 },
    })
    expect(JSON.stringify(two)).toBe(JSON.stringify(one))
    expect(one.byTask.interventions.total).toBe(5)
    // 一个根会话两个任务：两段加一段等待，加根会话首条之后的 6 条消息＝9；另两个需求各一次＝11。
    expect(one.bySession.interventions.total).toBe(11)
  })
})

describe('会话来源词表漂移守门', () => {
  // 来源名与它的上游出处：换上游版本改了词表时，这里的断言会转红，提醒复核分类。
  const AGENT = resolve(__dirname, '../../../../vendor/hermes-agent')
  const read = (rel: string): string => readFileSync(resolve(AGENT, rel), 'utf8')
  it('自动化与一次性运行的来源名仍出现在上游的对应位置', () => {
    const source = read('agent/session_source.py')
    expect(source).toContain('Automation sources (tool, a2a')
    expect(source).toContain('ONESHOT_SOURCE = "oneshot"')
    expect(read('hermes_cli/web_routers/cron.py')).toContain("source='cron'")
    expect(read('persistence/sqlite/conversation/_store/core.py')).toContain("source = 'kanban'")
    expect(read('agent/subagents/child_run.py')).toContain('source="subagent"')
    expect(read('gateway/session_a2a.py')).toContain("source='a2a'")
    expect(read('agent/session_persistence.py')).toContain('gateway.platforms.api_server')
  })
  it('归为人在对话的来源名与上游「有人边看边等」的清单一致', () => {
    const source = read('agent/session_source.py')
    expect(source).toContain('UI_TRANSPORT_SOURCES = frozenset({"tui", "desktop"})')
    expect(source).toContain('ATTENDED_SOURCES = UI_TRANSPORT_SOURCES | {"cli", "acp"}')
  })
})
