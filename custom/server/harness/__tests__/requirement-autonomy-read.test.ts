// 需求自主完成率读取器（2026-12-19 吸收 L056）：临时看板库与会话库夹具。只读、回包不带标题与正文、
// 读不了的库分三态、没有记录与读不到分开、窗口钳位、短缓存。身份台账指到临时目录，不读本机真实台账。
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  _resetRequirementAutonomyCacheForTests,
  kanbanDbPathsForAutonomy,
  readRequirementAutonomy,
  requirementAutonomyCached,
  sessionDbPathsForAutonomy,
} from '../requirement-autonomy'

const NOW = new Date(2026, 11, 19, 12, 0, 0).getTime()
const HOUR = 3_600_000
const SECRET_TITLE = '秘密标题-不得外泄'
const SECRET_BODY = '秘密正文-不得外泄'

let dir = ''
let kanban = ''
let home = ''
let ids = ''
const savedStore = process.env.AGENT_IDENTITY_STORE

type TaskSeed = { id: string; status: string; completedAt: number | null; sessionId?: string | null }
type EventSeed = { taskId: string; kind: string; payload?: Record<string, unknown>; at?: number; rawPayload?: string }

function seedKanban(board: string, tasks: TaskSeed[], events: EventSeed[] = []): void {
  const file = board === 'default' ? join(kanban, 'kanban.db') : join(kanban, 'kanban', 'boards', board, 'kanban.db')
  mkdirSync(join(file, '..'), { recursive: true })
  const db = new DatabaseSync(file)
  try {
    db.exec('CREATE TABLE tasks (id TEXT PRIMARY KEY, title TEXT, status TEXT, created_at INTEGER, completed_at INTEGER, session_id TEXT)')
    db.exec('CREATE TABLE task_events (id INTEGER PRIMARY KEY, task_id TEXT, kind TEXT, payload TEXT, created_at INTEGER)')
    for (const t of tasks) {
      db.prepare('INSERT INTO tasks (id, title, status, created_at, completed_at, session_id) VALUES (?, ?, ?, ?, ?, ?)')
        .run(t.id, SECRET_TITLE, t.status, Math.floor((NOW - 2 * HOUR) / 1000), t.completedAt === null ? null : Math.floor(t.completedAt / 1000), t.sessionId ?? null)
    }
    events.forEach((e, i) => {
      db.prepare('INSERT INTO task_events (task_id, kind, payload, created_at) VALUES (?, ?, ?, ?)')
        .run(e.taskId, e.kind, e.rawPayload ?? JSON.stringify({ note: SECRET_BODY, ...(e.payload ?? {}) }), Math.floor((e.at ?? NOW - HOUR + i) / 1000))
    })
  } finally {
    db.close()
  }
}

type SessionSeed = { id: string; source: string; parent?: string | null }
function seedSession(profile: string | null, sessions: SessionSeed[], messages: Array<{ sessionId: string; role: string }> = []): void {
  const file = profile === null ? join(home, 'state.db') : join(home, 'profiles', profile, 'state.db')
  mkdirSync(join(file, '..'), { recursive: true })
  const db = new DatabaseSync(file)
  try {
    db.exec('CREATE TABLE sessions (id TEXT PRIMARY KEY, source TEXT, parent_session_id TEXT)')
    db.exec('CREATE TABLE messages (id INTEGER PRIMARY KEY, session_id TEXT, role TEXT, content TEXT, timestamp INTEGER)')
    for (const s of sessions) db.prepare('INSERT INTO sessions (id, source, parent_session_id) VALUES (?, ?, ?)').run(s.id, s.source, s.parent ?? null)
    messages.forEach((m, i) => db.prepare('INSERT INTO messages (session_id, role, content, timestamp) VALUES (?, ?, ?, ?)').run(m.sessionId, m.role, SECRET_BODY, i))
  } finally {
    db.close()
  }
}

const writeIdentities = (list: Array<{ name: string; kind: string }>): void => {
  mkdirSync(ids, { recursive: true })
  writeFileSync(join(ids, 'identities.json'), JSON.stringify({
    identities: list.map((x, i) => ({ id: `aid-${i + 1}`, name: x.name, kind: x.kind, owner: '测试', toolAllowlist: [] })),
    nextSeq: list.length + 1,
    nextDelegationSeq: 1,
  }))
}

const read = (rawDays: unknown = undefined, now = NOW) => readRequirementAutonomy(rawDays, now, { kanbanHome: kanban, hermesHomeDir: home })

/** 一套带齐四个介入信号的夹具：人发起的根会话派了子代理，子代理与根会话各建了任务。 */
function seedFull(): void {
  seedKanban('alpha', [
    { id: 'T1', status: 'done', completedAt: NOW - HOUR, sessionId: 'root-1' },
    { id: 'T2', status: 'done', completedAt: NOW - HOUR, sessionId: 'child-1' },
    { id: 'T3', status: 'done', completedAt: NOW - HOUR },
    { id: 'T4', status: 'cancelled', completedAt: null, sessionId: 'root-1' },
    { id: 'T5', status: 'done', completedAt: NOW - 100 * 86_400_000, sessionId: 'root-1' },
  ], [
    { taskId: 'T1', kind: 'needs_decision' }, { taskId: 'T1', kind: 'needs_decision' }, { taskId: 'T1', kind: 'needs_decision' },
    { taskId: 'T1', kind: 'heartbeat' },
    { taskId: 'T1', kind: 'claimed' },
    { taskId: 'T2', kind: 'blocked', payload: { kind: 'needs_input' } }, { taskId: 'T2', kind: 'unblocked' },
    { taskId: 'T4', kind: 'needs_decision' }, { taskId: 'T4', kind: 'needs_decision' },
    { taskId: 'T3', kind: 'commented', payload: { actor: '张三' } }, { taskId: 'T3', kind: 'commented', payload: { actor: 'orchestrator' } },
    { taskId: 'T3', kind: 'commented', payload: { actor: '没登记的人' } },
    // 负载不是合法 JSON 的一条：取不到操作人，不该让整板读不了。
    { taskId: 'T3', kind: 'created', rawPayload: '{"actor": "张三"', at: NOW },
  ])
  seedSession('orch', [
    { id: 'root-1', source: 'tui' },
    { id: 'child-1', source: 'subagent', parent: 'root-1' },
  ], [
    ...Array.from({ length: 5 }, () => ({ sessionId: 'root-1', role: 'user' })),
    ...Array.from({ length: 3 }, () => ({ sessionId: 'root-1', role: 'assistant' })),
    ...Array.from({ length: 9 }, () => ({ sessionId: 'child-1', role: 'user' })),
  ])
  writeIdentities([{ name: '张三', kind: 'human' }, { name: 'orchestrator', kind: 'agent' }])
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'requirement-autonomy-'))
  kanban = join(dir, 'kanban-home')
  home = join(dir, 'hermes-home')
  ids = join(dir, 'ids')
  for (const d of [kanban, home, ids]) mkdirSync(d, { recursive: true })
  process.env.AGENT_IDENTITY_STORE = ids
  _resetRequirementAutonomyCacheForTests()
})

afterEach(() => {
  if (savedStore === undefined) delete process.env.AGENT_IDENTITY_STORE
  else process.env.AGENT_IDENTITY_STORE = savedStore
  _resetRequirementAutonomyCacheForTests()
  rmSync(dir, { recursive: true, force: true })
})

describe('需求自主完成率读取器', () => {
  it('读到任务、事件、会话来源与根会话的消息条数；回包不带任务标题与消息正文', async () => {
    seedFull()
    const r = await read()
    expect(r.available).toBe(true)
    expect(r.sources).toEqual({ kanban: 'ok', sessions: 'ok', identities: 'ok' })
    expect(r.windowDays).toBe(90)
    // 按看板任务：T1 一段等待；T2 一次需要人输入；T3 一次登记为人的操作。
    expect(r.byTask.units).toBe(3)
    expect(r.byTask.interventions).toEqual({ waitEpisodes: 1, needsInput: 1, humanEvents: 1, humanMessages: 0, total: 3 })
    // 按发起会话：根会话一个需求（T1、T2 与窗口外的 T5，加上被取消的 T4），没有来源会话的 T3 自成一个。
    // 根会话那个＝一段等待＋一段等待＋一次需要人输入＋首条之后的 4 条消息。
    expect(r.bySession.units).toBe(2)
    expect(r.bySession.interventions).toEqual({ waitEpisodes: 2, needsInput: 1, humanEvents: 1, humanMessages: 4, total: 8 })
    expect(r.coverage).toMatchObject({
      kanbanDbs: 1, sessionDbs: 1, tasksTotal: 5, deliveredTasks: 4, inWindowTasks: 3, discardedTasks: 1,
      tasksWithoutSession: 1, unmatchedSessionTasks: 0, unfinishedUnits: 0, automationUnits: 0, ambiguousUnits: 0, unmatchedUnits: 0,
      instantPasses: 0, unregisteredActorEvents: 1, registeredActorEvents: 2, identities: 2, humanIdentities: 1,
    })
    const text = JSON.stringify(r)
    expect(text).not.toContain('不得外泄')
    expect(text).not.toContain('root-1')
    expect(text).not.toContain('child-1')
    expect(text).not.toContain('张三')
  })

  it('窗口按完成时间：窗口外的已交付任务不进分母', async () => {
    seedFull()
    const r = await read(7)
    expect(r.windowDays).toBe(7)
    expect(r.coverage.inWindowTasks).toBe(3)
    expect(r.coverage.deliveredTasks).toBe(4)
  })

  it('窗口天数钳位：超上限取上限，非法取默认，小数四舍五入，不足一天取一天', async () => {
    seedFull()
    expect((await read(1000)).windowDays).toBe(365)
    expect((await read('abc')).windowDays).toBe(90)
    expect((await read(7.6)).windowDays).toBe(8)
    expect((await read(0)).windowDays).toBe(90)
    expect((await read(-3)).windowDays).toBe(90)
    expect((await read('14')).windowDays).toBe(14)
  })

  it('自动化通道的根会话不数消息；来源会话找不到的需求单列；一次性运行单列', async () => {
    seedKanban('alpha', [
      { id: 'C1', status: 'done', completedAt: NOW - HOUR, sessionId: 'cron-1' },
      { id: 'O1', status: 'done', completedAt: NOW - HOUR, sessionId: 'one-1' },
      { id: 'G1', status: 'done', completedAt: NOW - HOUR, sessionId: 'ghost-1' },
    ])
    seedSession('orch', [{ id: 'cron-1', source: 'cron' }, { id: 'one-1', source: 'oneshot' }], Array.from({ length: 40 }, () => ({ sessionId: 'cron-1', role: 'user' })))
    const r = await read()
    expect(r.bySession.interventions.humanMessages).toBe(0)
    expect(r.coverage.automationUnits).toBe(1)
    expect(r.coverage.ambiguousUnits).toBe(1)
    expect(r.coverage.unmatchedUnits).toBe(1)
    expect(r.coverage.unmatchedSessionTasks).toBe(1)
    // 单元数并列时按来源名排序，空串在前。
    expect(r.channels).toEqual([
      { source: '', channel: 'unknown', units: 1 },
      { source: 'cron', channel: 'automation', units: 1 },
      { source: 'oneshot', channel: 'ambiguous', units: 1 },
    ])
  })

  it('下划线前缀的归档容器目录不读，随读数报出跳过数', async () => {
    mkdirSync(join(kanban, 'kanban', 'boards', '_archive'), { recursive: true })
    writeFileSync(join(kanban, 'kanban', 'boards', '_archive', 'kanban.db'), '不是数据库')
    seedKanban('alpha', [{ id: 'T1', status: 'done', completedAt: NOW - HOUR }])
    const r = await read()
    expect(r.coverage.kanbanDbs).toBe(1)
    expect(r.coverage.skippedBoardDirs).toBe(1)
    expect(r.sources.kanban).toBe('ok')
    expect(r.problems).toEqual({})
  })

  it('个别看板库读不到：只读到一部分，读数照算并点名；全部读不到才算不可用', async () => {
    seedKanban('alpha', [{ id: 'T1', status: 'done', completedAt: NOW - HOUR }])
    mkdirSync(join(kanban, 'kanban', 'boards', 'broken'), { recursive: true })
    writeFileSync(join(kanban, 'kanban', 'boards', 'broken', 'kanban.db'), '不是数据库')
    const partial = await read()
    expect(partial.sources.kanban).toBe('degraded')
    expect(partial.available).toBe(true)
    expect(partial.coverage).toMatchObject({ kanbanDbs: 2, unreadableKanbanDbs: 1 })
    expect(partial.problems.kanban).toContain('有 1 个看板库读不到')
    expect(partial.byTask.units).toBe(1)

    mkdirSync(join(kanban, 'kanban', 'boards', 'only'), { recursive: true })
    writeFileSync(join(kanban, 'kanban', 'boards', 'only', 'kanban.db'), '不是数据库')
    const brokenHome = join(dir, 'only-broken')
    mkdirSync(join(brokenHome, 'kanban', 'boards', 'x'), { recursive: true })
    writeFileSync(join(brokenHome, 'kanban', 'boards', 'x', 'kanban.db'), '不是数据库')
    const failed = await readRequirementAutonomy(undefined, NOW, { kanbanHome: brokenHome, hermesHomeDir: home })
    expect(failed.available).toBe(false)
    expect(failed.sources.kanban).toBe('failed')
    expect(failed.problems.kanban).toContain('都读不到')
  })

  it('会话库读不到：需求照算但消息没数，标出偏乐观；会话库都读不到时来源记为读不到', async () => {
    seedFull()
    mkdirSync(join(home, 'profiles', 'broken'), { recursive: true })
    writeFileSync(join(home, 'profiles', 'broken', 'state.db'), '不是数据库')
    const degraded = await read()
    expect(degraded.sources.sessions).toBe('degraded')
    expect(degraded.problems.sessions).toContain('偏乐观')
    expect(degraded.coverage).toMatchObject({ sessionDbs: 2, unreadableSessionDbs: 1 })
    expect(degraded.bySession.interventions.humanMessages).toBe(4)

    rmSync(join(home, 'profiles', 'orch'), { recursive: true, force: true })
    const failed = await read()
    expect(failed.available).toBe(true)
    expect(failed.sources.sessions).toBe('failed')
    expect(failed.bySession.interventions.humanMessages).toBe(0)
    // 会话库读不到时根会话无从判断：不算「找不到会话」，通道全是空；父子会话也合不起来（子代理的任务与根会话的任务各成一个需求）。
    expect(failed.coverage.unmatchedUnits).toBe(0)
    expect(failed.bySession.units).toBe(3)
    expect(failed.channels.every((c) => c.source === '' && c.channel === 'unknown')).toBe(true)
  })

  it('消息条数读不到（会话库在、消息表不在）：标出偏乐观，消息按零计', async () => {
    seedKanban('alpha', [{ id: 'T1', status: 'done', completedAt: NOW - HOUR, sessionId: 'root-1' }])
    mkdirSync(join(home, 'profiles', 'orch'), { recursive: true })
    const db = new DatabaseSync(join(home, 'profiles', 'orch', 'state.db'))
    db.exec('CREATE TABLE sessions (id TEXT PRIMARY KEY, source TEXT, parent_session_id TEXT)')
    db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run('root-1', 'tui', null)
    db.close()
    const r = await read()
    expect(r.sources.sessions).toBe('degraded')
    expect(r.problems.messages).toContain('消息条数读不到')
    expect(r.bySession.interventions.humanMessages).toBe(0)
  })

  it('一个看板库都没有：可用、零个需求、没有读数问题；有库但没有已交付任务也一样', async () => {
    const empty = await read()
    expect(empty.available).toBe(true)
    expect(empty.coverage.kanbanDbs).toBe(0)
    expect(empty.byTask.units).toBe(0)
    expect(empty.byTask.rate).toBeNull()
    expect(empty.problems).toEqual({})
    seedKanban('alpha', [{ id: 'T1', status: 'todo', completedAt: null }])
    const none = await read()
    expect(none.available).toBe(true)
    expect(none.byTask.units).toBe(0)
    expect(none.coverage).toMatchObject({ tasksTotal: 1, deliveredTasks: 0, discardedTasks: 0, unfinishedUnits: 0 })
  })

  it('身份台账读不到（文件损坏）：登记为人的操作不计，标出', async () => {
    seedKanban('alpha', [{ id: 'T1', status: 'done', completedAt: NOW - HOUR }], [{ taskId: 'T1', kind: 'commented', payload: { actor: '张三' } }])
    mkdirSync(ids, { recursive: true })
    writeFileSync(join(ids, 'identities.json'), '{坏了')
    const r = await read()
    expect(r.sources.identities).toBe('failed')
    expect(r.problems.identities).toContain('身份台账读不到')
    expect(r.byTask.interventions.humanEvents).toBe(0)
    expect(r.coverage.unregisteredActorEvents).toBe(1)
  })

  it('库清单：主库在前、具名板随后；会话库含家目录一个与各档位一个，没有库的档位与不是文件的条目跳过', () => {
    seedKanban('default', [])
    seedKanban('beta', [])
    seedKanban('alpha', [])
    const k = kanbanDbPathsForAutonomy(kanban)
    expect(k.files.map((f) => f.split('/').slice(-2).join('/'))).toEqual(['kanban-home/kanban.db', 'alpha/kanban.db', 'beta/kanban.db'])
    expect(k.skippedBoardDirs).toBe(0)
    expect(kanbanDbPathsForAutonomy(join(dir, 'nope'))).toEqual({ files: [], skippedBoardDirs: 0 })

    seedSession(null, [])
    seedSession('a', [])
    mkdirSync(join(home, 'profiles', 'empty'), { recursive: true })
    mkdirSync(join(home, 'profiles', 'dir-not-file', 'state.db'), { recursive: true })
    expect(sessionDbPathsForAutonomy(home).map((f) => f.slice(home.length))).toEqual(['/profiles/a/state.db', '/state.db'])
    expect(sessionDbPathsForAutonomy(join(dir, 'nope'))).toEqual([])
  })
})

describe('需求自主完成率的短缓存', () => {
  it('同一窗口 30 秒内复用同一次读取（并发请求合并）；换窗口或过了时限重新读', async () => {
    const paths = { kanbanHome: kanban, hermesHomeDir: home }
    seedFull()
    const a = requirementAutonomyCached(30, NOW, paths)
    const b = requirementAutonomyCached(30, NOW + 1000, paths)
    expect(b).toBe(a)
    await a
    expect(requirementAutonomyCached(30, NOW + 29_000, paths)).toBe(a)
    const later = requirementAutonomyCached(30, NOW + 31_000, paths)
    const other = requirementAutonomyCached(60, NOW + 1000, paths)
    expect(later).not.toBe(a)
    expect(other).not.toBe(a)
    expect((await Promise.all([later, other])).map((r) => r.windowDays)).toEqual([30, 60])
    // 读过之后库里多了任务：缓存内不变，重置后读到新数。
    seedKanban('beta', [{ id: 'B1', status: 'done', completedAt: NOW - HOUR }])
    expect((await requirementAutonomyCached(60, NOW + 2000, paths)).coverage.kanbanDbs).toBe(1)
    _resetRequirementAutonomyCacheForTests()
    expect((await requirementAutonomyCached(60, NOW + 2000, paths)).coverage.kanbanDbs).toBe(2)
  })
})
