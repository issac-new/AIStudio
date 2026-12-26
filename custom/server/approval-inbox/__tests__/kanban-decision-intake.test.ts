// 等授权的看板卡进收件箱（2026-12-05 N38 第二轮，spec 2026-12-05-n38-round2-decisions
// 变更 2、验收 2-3）。
// 夹具：临时目录里就地建 sqlite 板库（列取自真实板库 schema），Hermes 家目录与批准库
// 全部钉到临时目录——不读也不写真实 ~/.hermes。
// 断言口径：响应失败体一律用 expect(body.ok).toBe(false)（K19 棘轮不给失败体字面量留余量）。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import Koa from 'koa'
import bodyParser from '@koa/bodyparser'
import { DatabaseSync } from 'node:sqlite'
import type { PlatformPrincipal } from '../../../platform/contracts/identity'
import { appendApprovalLog } from '../approval-log'

// decide() 会追加审批台账：替身掉，台账不落盘；其余导出保持原样。
vi.mock('../approval-log', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../approval-log')>()
  return { ...actual, appendApprovalLog: vi.fn() }
})

import {
  createRequest, createTaskRequest, decide, listHumanGateRequests, resetHumanGateForTests, taskRequestCovers,
  T2_CHOICE_REQUIRED_MESSAGE,
} from '../human-gate'
import { collectPendingItems, type PendingItem, type PendingSourceIssue } from '../pending-sources'
import { _resetAutopassScanThrottleForTests, approvalsRoutes, summarizePendingItems } from '../pending-controller'
import { autopassGraceMs, isAutopassCandidate } from '../autopass'
import { buildAgenda, type AgendaDeps } from '../../orgworkbench/agenda'
import {
  KANBAN_DECISION_ID_PREFIX,
  KANBAN_DECISION_REQUESTER,
  kanbanDecisionIntakeHome,
  kanbanDecisionRouter,
  parseKanbanDecisionItemId,
  readKanbanDecisionCard,
  readKanbanDecisionPending,
  registerAndDecideKanbanDecision,
  scanKanbanDecisionPending,
} from '../kanban-decision-intake'

const approvalLogMock = vi.mocked(appendApprovalLog)

const SCHEMA = `
CREATE TABLE tasks (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, body TEXT, assignee TEXT, status TEXT NOT NULL,
  priority INTEGER DEFAULT 0, created_by TEXT, created_at INTEGER NOT NULL, started_at INTEGER, completed_at INTEGER,
  workspace_kind TEXT NOT NULL DEFAULT 'scratch', workspace_path TEXT, branch_name TEXT, project_id TEXT,
  claim_lock TEXT, claim_expires INTEGER, tenant TEXT, result TEXT, idempotency_key TEXT);
CREATE TABLE task_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT NOT NULL, run_id INTEGER, kind TEXT NOT NULL, payload TEXT,
  created_at INTEGER NOT NULL);
`

const T0 = 1_700_000_000 // epoch 秒，真实板库的时间戳单位

interface TaskSeed {
  id: string
  title: string
  body?: string | null
  assignee?: string | null
  status?: string
  workspaceKind?: string
  workspacePath?: string | null
  branchName?: string | null
}

let root = ''
let home = ''
let storePath = ''

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'kanban-decision-intake-'))
  home = join(root, 'home')
  mkdirSync(home, { recursive: true })
  storePath = join(root, 'store', 'human-gate.json')
  vi.stubEnv('HUMAN_GATE_STORE', storePath)
  vi.stubEnv('HERMES_HOME', home)
  vi.stubEnv('HERMES_KANBAN_HOME', home)
  vi.stubEnv('HERMES_WEB_UI_HOME', join(root, 'web-ui'))
  vi.stubEnv('HERMES_APPROVALS_QUEUE_DIR', join(root, 'approvals'))
  vi.stubEnv('HERMES_APPROVALS_LOG_FILE', join(root, 'approvals-log.json'))
  vi.stubEnv('HERMES_REVIEW_DIR', join(root, 'review'))
  vi.stubEnv('HERMES_ENFORCE_APPROVALS_DIR', join(root, 'enforce'))
  vi.stubEnv('HERMES_AUTONOMY_GOV_DIR', join(root, 'autonomygov'))
  vi.stubEnv('AISTUDIO_LOCAL_OPERATOR', '')
  vi.stubEnv('HUMAN_GATE_EVENTS', '')
  vi.stubEnv('HUMAN_GATE_DECIDER_ROLES', '')
  vi.stubEnv('HUMAN_GATE_REQUIRE_HUMAN_DECIDER', '')
  vi.stubEnv('KANBAN_UNMARKED_TIER', '')
  resetHumanGateForTests()
  approvalLogMock.mockReset()
})

afterEach(() => {
  resetHumanGateForTests()
  vi.unstubAllEnvs()
  rmSync(root, { recursive: true, force: true })
})

/** 在临时家目录里建一块板（default 板=根级主库，其余=kanban/boards/<slug>），返回库路径。 */
function createBoard(slug: string): string {
  const dir = slug === 'default' ? home : join(home, 'kanban', 'boards', slug)
  mkdirSync(dir, { recursive: true })
  const dbPath = join(dir, 'kanban.db')
  withDb(dbPath, db => db.exec(SCHEMA))
  return dbPath
}

/** 夹具专用读写连接（只在临时目录里用）；生产面的只读打开见 kanban-decision-intake.ts。 */
function withDb<T>(dbPath: string, fn: (db: InstanceType<typeof DatabaseSync>) => T): T {
  const db = new DatabaseSync(dbPath)
  try {
    return fn(db)
  } finally {
    db.close()
  }
}

function insertTask(dbPath: string, t: TaskSeed): void {
  withDb(dbPath, db => {
    db.prepare('insert into tasks (id, title, body, assignee, status, created_by, created_at, workspace_kind, workspace_path, branch_name) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(t.id, t.title, t.body ?? null, t.assignee ?? null, t.status ?? 'ready', 'user', T0,
        t.workspaceKind ?? 'scratch', t.workspacePath ?? null, t.branchName ?? null)
  })
}

function insertEvent(dbPath: string, taskId: string, kind: string, createdAt: number, payload?: Record<string, unknown>): void {
  withDb(dbPath, db => {
    db.prepare('insert into task_events (task_id, run_id, kind, payload, created_at) values (?, ?, ?, ?, ?)')
      .run(taskId, null, kind, payload ? JSON.stringify(payload) : null, createdAt)
  })
}

/** 派发器每拍写的 needs_decision 事件（payload 形状照 kanban_db_dispatch.py）。 */
function needsDecision(dbPath: string, taskId: string, createdAt: number, reason = 'missing_grant'): void {
  insertEvent(dbPath, taskId, 'needs_decision', createdAt, { tier: 'T2', reason, board: 'demo' })
}

function updateTask(dbPath: string, id: string, column: 'status' | 'title' | 'body', value: string): void {
  withDb(dbPath, db => db.prepare(`update tasks set ${column} = ? where id = ?`).run(value, id))
}

/** 批准库落盘的行；还没写过任何行时文件不存在，读会抛 ENOENT。 */
function storeRows(): Array<Record<string, unknown>> {
  return JSON.parse(readFileSync(storePath, 'utf8')) as Array<Record<string, unknown>>
}

function sha256Of(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

const ACTOR = { username: 'qa-lead', role: 'super_admin' }

describe('扫板：哪些卡算「等授权的看板卡」', () => {
  it('① 停在等授权的卡（派发车道内、最新事件 needs_decision、无批准单）进待办，带板名/卡号/层级/修订号', () => {
    const demo = createBoard('demo')
    insertTask(demo, { id: 't_wait_1', title: '年度报告汇总', body: 'routed:heavy tier=T2 src=test\n\n# 正文', assignee: 'sample-arch', workspaceKind: 'worktree', workspacePath: '/ws/t_wait_1' })
    insertEvent(demo, 't_wait_1', 'created', T0 + 1)
    needsDecision(demo, 't_wait_1', T0 + 70)
    needsDecision(demo, 't_wait_1', T0 + 135)

    const items = readKanbanDecisionPending({ home })
    expect(items).toHaveLength(1)
    const item = items[0]
    // 修订号进 id：卡一改就是另一条待办
    expect(item.id.startsWith(`${KANBAN_DECISION_ID_PREFIX}demo:t_wait_1:`)).toBe(true)
    expect(item).toMatchObject({ kind: 'review', risk: 'high', taskId: 't_wait_1', createdAt: (T0 + 70) * 1000 })
    expect(item.title).toBe('任务 HumanGate：年度报告汇总')
    expect(item.detail).toContain('board=demo task=t_wait_1 tier=T2')
    expect(item.detail).toContain('等授权：missing_grant')
    expect(item.kanbanDecision).toMatchObject({ board: 'demo', taskId: 't_wait_1', tier: 'T2' })
    expect(item.kanbanDecision?.taskRevision).toMatch(/^[0-9a-f]{64}$/)
    expect(item.id.endsWith(`:${item.kanbanDecision?.taskRevision}`)).toBe(true)
  })

  it('修订号与派发器同口径：按库行算，字段集与键序照 _authorize_decision_row，行里没有 updated_at 列即 null', () => {
    const demo = createBoard('demo')
    insertTask(demo, { id: 't_rev', title: '修订口径', body: 'routed tier=T3\n正文', assignee: 'worker-a', workspacePath: '/ws/t_rev', branchName: 'wt/t_rev' })
    needsDecision(demo, 't_rev', T0 + 1)
    // Python 侧 serialize_task_revision = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    const canonical = '{"id":"t_rev","board":"demo","title":"修订口径","body":"routed tier=T3\\n正文","assignee":"worker-a","status":"ready","updated_at":null,"workspace_kind":"scratch","workspace_path":"/ws/t_rev","branch_name":"wt/t_rev"}'
    const card = readKanbanDecisionCard('demo', 't_rev', home)
    expect(card?.taskRevision).toBe(sha256Of(canonical))
    expect(card?.tier).toBe('T3')
  })

  it('库里有 updated_at 列时它进修订号（派发器读的是同一列）', () => {
    const demo = createBoard('demo')
    withDb(demo, db => db.exec('alter table tasks add column updated_at INTEGER'))
    insertTask(demo, { id: 't_upd', title: '带更新时间', body: 'tier=T3' })
    withDb(demo, db => db.prepare('update tasks set updated_at = ? where id = ?').run(1_700_000_123, 't_upd'))
    needsDecision(demo, 't_upd', T0 + 1)
    const canonical = '{"id":"t_upd","board":"demo","title":"带更新时间","body":"tier=T3","assignee":null,"status":"ready","updated_at":1700000123,"workspace_kind":"scratch","workspace_path":null,"branch_name":null}'
    expect(readKanbanDecisionCard('demo', 't_upd', home)?.taskRevision).toBe(sha256Of(canonical))
  })

  it('② 已被认领或已离开人审门的卡不出现：最新事件不是 needs_decision、不在派发车道、还没有事件', () => {
    const demo = createBoard('demo')
    insertTask(demo, { id: 't_claimed', title: '已认领' })
    insertEvent(demo, 't_claimed', 'created', T0 + 1)
    needsDecision(demo, 't_claimed', T0 + 70)
    updateTask(demo, 't_claimed', 'status', 'running')
    insertEvent(demo, 't_claimed', 'claimed', T0 + 140) // 批准后派发器认领：此后不再等授权

    insertTask(demo, { id: 't_done', title: '已完成' })
    needsDecision(demo, 't_done', T0 + 1)
    updateTask(demo, 't_done', 'status', 'done') // 离开派发车道，即使最新事件仍是 needs_decision

    insertTask(demo, { id: 't_fresh', title: '刚建好' })
    insertEvent(demo, 't_fresh', 'created', T0 + 1) // 就绪，但派发器还没看过它

    insertTask(demo, { id: 't_noevent', title: '没有事件' })

    expect(readKanbanDecisionPending({ home })).toEqual([])
  })

  it('review 车道同样过决策门：停在 review 且最新事件 needs_decision 的卡也进待办', () => {
    const demo = createBoard('demo')
    insertTask(demo, { id: 't_review', title: '评审回炉', status: 'review', body: 'tier=T3' })
    needsDecision(demo, 't_review', T0 + 1, 'revision_mismatch')
    const items = readKanbanDecisionPending({ home })
    expect(items.map(i => i.taskId)).toEqual(['t_review'])
    expect(items[0].detail).toContain('revision_mismatch')
  })

  it('③ 已有覆盖当前修订号的批准单（待裁决／生效中）的卡不出现，聚合里这张卡只剩已登记的那一条', () => {
    const demo = createBoard('demo')
    insertTask(demo, { id: 't_covered', title: '已登记待裁决', body: 'tier=T3' })
    needsDecision(demo, 't_covered', T0 + 1)
    insertTask(demo, { id: 't_granted', title: '已批准待认领', body: 'tier=T3' })
    needsDecision(demo, 't_granted', T0 + 1)
    const revCovered = readKanbanDecisionCard('demo', 't_covered', home)!.taskRevision
    const revGranted = readKanbanDecisionCard('demo', 't_granted', home)!.taskRevision
    // 已登记的批准单按真实路径建（createTaskRequest：id 带修订号），一张待裁决、一张已批准待认领
    createTaskRequest({ task: readKanbanDecisionCard('demo', 't_covered', home)!.task, requestedBy: 'bot-a' })
    const granted = createTaskRequest({ task: readKanbanDecisionCard('demo', 't_granted', home)!.task, requestedBy: 'bot-a' })
    decide(granted.req.id, 'approve', 'human-b', undefined, undefined, { role: 'super_admin' })
    expect(granted.req.taskRevision).toBe(revGranted)

    const items = collectPendingItems()
    const coveredRows = items.filter(i => i.taskId === 't_covered')
    expect(coveredRows).toHaveLength(1)
    expect(coveredRows[0].id).toBe(`hgate:task:demo:t_covered:${revCovered}`) // 已登记的那条，不是扫板投出来的
    expect(items.some(i => i.taskId === 't_granted')).toBe(false)
  })

  it('③ 不算覆盖的情形照常进待办：批准单已过期、已驳回、或钉的是别的修订号', () => {
    const demo = createBoard('demo')
    for (const id of ['t_expired', 't_rejected', 't_stale']) {
      insertTask(demo, { id, title: `卡 ${id}` })
      needsDecision(demo, id, T0 + 1)
    }
    const revisionOf = (id: string) => readKanbanDecisionCard('demo', id, home)!.taskRevision
    const now = Date.now()
    const expiring = createRequest({ runId: 'task:demo', cardId: 't_expired', title: '过期', requestedBy: 'bot-a', scope: 'task', taskId: 't_expired', board: 'demo', tier: 'T3', taskRevision: revisionOf('t_expired'), expiresAt: now + 60_000 })
    decide(expiring.req.id, 'approve', 'human-b', undefined, undefined, { role: 'super_admin' })
    const rejected = createRequest({ runId: 'task:demo', cardId: 't_rejected', title: '驳回', requestedBy: 'bot-a', scope: 'task', taskId: 't_rejected', board: 'demo', tier: 'T3', taskRevision: revisionOf('t_rejected') })
    decide(rejected.req.id, 'reject', 'human-b', '不要做', undefined, { role: 'super_admin' })
    createRequest({ runId: 'task:demo', cardId: 't_stale', title: '旧修订', requestedBy: 'bot-a', scope: 'task', taskId: 't_stale', board: 'demo', tier: 'T3', taskRevision: 'f'.repeat(64) })

    const scan = scanKanbanDecisionPending(home, now + 120_000)
    expect(scan.cards.map(c => c.taskId).sort()).toEqual(['t_expired', 't_rejected', 't_stale'])
  })

  it('「算覆盖」与 createTaskRequest 的复用规则同口径：待裁决、未过期批准算；驳回、过期不算', () => {
    const seedOf = (id: string) => ({ id, board: 'demo', title: `规则 ${id}`, body: 'tier=T3', status: 'ready' })
    const asHuman = { role: 'super_admin' } as const

    // 待裁决：再登记复用同一张；算覆盖
    const first = createTaskRequest({ task: seedOf('t_pending'), requestedBy: 'bot-a' })
    expect(first.existed).toBe(false)
    expect(taskRequestCovers(first.req, first.req)).toBe(true)
    expect(createTaskRequest({ task: seedOf('t_pending'), requestedBy: 'bot-c' })).toMatchObject({ existed: true, req: { id: first.req.id } })

    // 未过期批准：再登记仍复用；算覆盖；没写期限的批准不会过期
    const approved = decide(first.req.id, 'approve', 'human-b', undefined, undefined, asHuman)!
    expect(taskRequestCovers(approved, approved)).toBe(true)
    expect(createTaskRequest({ task: seedOf('t_pending'), requestedBy: 'bot-a' }).existed).toBe(true)
    expect(taskRequestCovers(approved, approved, Date.now() + 365 * 86_400_000)).toBe(true)

    // 驳回：不算覆盖；同一修订重新人审会另建一张待裁决的，新的一张算覆盖
    const rejected = decide(createTaskRequest({ task: seedOf('t_rejected'), requestedBy: 'bot-a' }).req.id, 'reject', 'human-b', undefined, undefined, asHuman)!
    expect(taskRequestCovers(rejected, rejected)).toBe(false)
    const reopened = createTaskRequest({ task: seedOf('t_rejected'), requestedBy: 'bot-a' })
    expect(reopened.existed).toBe(false)
    expect(reopened.req.status).toBe('pending')
    expect(taskRequestCovers(reopened.req, reopened.req)).toBe(true)

    // 过期批准：不算覆盖；过期后再登记也另建一张。createTaskRequest 内部按真实时钟判过期，
    // 所以把时钟拨到期限之后，再对照两边的判定。
    const expiring = createTaskRequest({ task: seedOf('t_expired'), requestedBy: 'bot-a', expiresAt: Date.now() + 60_000 })
    const expApproved = decide(expiring.req.id, 'approve', 'human-b', undefined, undefined, asHuman)!
    const deadline = expApproved.grant!.expiresAt!
    expect(taskRequestCovers(expApproved, expApproved, deadline)).toBe(false)
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(deadline + 1)
      expect(taskRequestCovers(expApproved, expApproved)).toBe(false)
      expect(createTaskRequest({ task: seedOf('t_expired'), requestedBy: 'bot-a', expiresAt: deadline + 60_000 }).existed).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('T1 卡不需要任务授权，不进待办', () => {
    const demo = createBoard('demo')
    insertTask(demo, { id: 't_t1', title: '免授权', body: 'tier=T1' })
    needsDecision(demo, 't_t1', T0 + 1)
    expect(readKanbanDecisionPending({ home })).toEqual([])
  })
})

describe('扫板 fail-soft：读不到的板标 available:false，不抛错也不猜数', () => {
  it('板库损坏／被独占锁／缺表：该板标 available:false 并给出原因，其余板照常扫', () => {
    const demo = createBoard('demo')
    insertTask(demo, { id: 't_ok', title: '好板上的卡' })
    needsDecision(demo, 't_ok', T0 + 1)

    const brokenDir = join(home, 'kanban', 'boards', 'broken')
    mkdirSync(brokenDir, { recursive: true })
    writeFileSync(join(brokenDir, 'kanban.db'), Buffer.from('this is not a sqlite database at all, just bytes'))

    const locked = createBoard('locked')
    insertTask(locked, { id: 't_locked', title: '被锁的卡' })
    const holder = new DatabaseSync(locked)
    holder.exec('begin exclusive')
    let scan: ReturnType<typeof scanKanbanDecisionPending>
    try {
      scan = scanKanbanDecisionPending(home)
    } finally {
      holder.exec('rollback')
      holder.close()
    }

    expect(scan.approvalsAvailable).toBe(true)
    expect(scan.cards.map(c => c.taskId)).toEqual(['t_ok'])
    const bySlug = Object.fromEntries(scan.boards.map(b => [b.slug, b]))
    expect(bySlug.demo).toEqual({ slug: 'demo', available: true })
    expect(bySlug.broken.available).toBe(false)
    expect(bySlug.broken.error).toMatch(/not a database/i)
    expect(bySlug.locked.available).toBe(false)
    expect(bySlug.locked.error).toMatch(/locked/i)

    // 解锁后同一块板恢复可读：降级是当次扫描的事实，不是粘住的
    expect(scanKanbanDecisionPending(home).boards.find(b => b.slug === 'locked')).toEqual({ slug: 'locked', available: true })
  })

  it('空库文件（没有 tasks 表）标 available:false；`_` 前缀的归档目录不入枚举、不报降级', () => {
    createBoard('demo')
    for (const slug of ['empty', '_archive']) {
      const dir = join(home, 'kanban', 'boards', slug)
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, 'kanban.db'), '')
    }

    const issues: PendingSourceIssue[] = []
    expect(readKanbanDecisionPending({ home, issues })).toEqual([])
    expect(issues).toHaveLength(1)
    expect(issues[0]).toMatchObject({ source: 'kanban-decision', board: 'empty', available: false })
    expect(issues[0].error).toMatch(/tasks/)
  })

  it('聚合出口把降级事实交给调用方；各板可读时不产生降级；家目录里没有看板就是空', () => {
    const demo = createBoard('demo')
    insertTask(demo, { id: 't_ok', title: '卡' })
    needsDecision(demo, 't_ok', T0 + 1)
    const issues: PendingSourceIssue[] = []
    expect(readKanbanDecisionPending({ home, issues })).toHaveLength(1)
    expect(issues).toEqual([])
    expect(readKanbanDecisionPending({ home: join(root, 'no-such-home') })).toEqual([])
    // 不传收集器的既有调用方照常拿到待办
    expect(readKanbanDecisionPending({ home })).toHaveLength(1)
  })

  it('批准库读不出来时整源按不可用处理：不列任何卡、给出可见标记，聚合本身不抛错', () => {
    const demo = createBoard('demo')
    insertTask(demo, { id: 't_x', title: '卡' })
    needsDecision(demo, 't_x', T0 + 1)
    mkdirSync(join(storePath, '..'), { recursive: true })
    writeFileSync(storePath, '[{"scope":"task","grant":"not-an-object"}]') // 未知形状：HumanGate 装载 fail-closed
    resetHumanGateForTests()

    const scan = scanKanbanDecisionPending(home)
    expect(scan).toMatchObject({ approvalsAvailable: false, cards: [], boards: [] })
    const issues: PendingSourceIssue[] = []
    expect(readKanbanDecisionPending({ home, issues })).toEqual([])
    expect(issues).toHaveLength(1)
    expect(issues[0]).toMatchObject({ source: 'kanban-decision', available: false })
    expect(issues[0].error).toMatch(/批准库读不出来/)
    expect(() => collectPendingItems(issues)).not.toThrow()
    expect(collectPendingItems(issues).some(i => i.id.startsWith(KANBAN_DECISION_ID_PREFIX))).toBe(false)
  })

  it('卡面字段算不出修订号（正文是 BLOB）：跳过该卡并把所在板标成降级', () => {
    const demo = createBoard('demo')
    insertTask(demo, { id: 't_blob', title: '正文损坏' })
    needsDecision(demo, 't_blob', T0 + 1)
    withDb(demo, db => db.prepare("update tasks set body = x'00ff00ff' where id = 't_blob'").run())
    const issues: PendingSourceIssue[] = []
    expect(readKanbanDecisionPending({ home, issues })).toEqual([])
    expect(issues).toHaveLength(1)
    expect(issues[0]).toMatchObject({ source: 'kanban-decision', board: 'demo', available: false })
    expect(issues[0].error).toMatch(/算不出修订号/)
  })
})

describe('测试隔离：扫板的缺省家目录', () => {
  it('显式 env 优先：HERMES_KANBAN_HOME、其次 HERMES_HOME 指到哪就扫哪', () => {
    expect(kanbanDecisionIntakeHome({ VITEST: 'true', HERMES_KANBAN_HOME: '/tmp/pin-kanban' })).toBe('/tmp/pin-kanban')
    expect(kanbanDecisionIntakeHome({ VITEST: 'true', HERMES_HOME: '/tmp/pin-home' })).toBe('/tmp/pin-home')
    expect(kanbanDecisionIntakeHome({ HERMES_KANBAN_HOME: '  ', HERMES_HOME: '/tmp/pin-home2' })).toBe('/tmp/pin-home2')
  })

  it('vitest 进程内、两个 env 都没显式指定时不落真实 ~/.hermes（聚合每次都扫板，没钉家目录的用例不得读真实板库）', () => {
    expect(process.env.VITEST, '本用例须在 vitest 进程内运行').toBeTruthy()
    const home = kanbanDecisionIntakeHome({ VITEST: 'true' })
    expect(home.startsWith(tmpdir())).toBe(true)
    expect(home).not.toBe(join(homedir(), '.hermes'))
    // 生产服务（不在 vitest 进程里）仍按 lib/paths 解析到真实家目录
    expect(kanbanDecisionIntakeHome({})).toBe(join(homedir(), '.hermes'))
  })
})

describe('待办项 id', () => {
  it('id 与 板名／卡号／修订号 可互转；卡号含冒号时不歧义', () => {
    const ref = { board: 'swarm', taskId: 't_a:b', taskRevision: 'a'.repeat(64) }
    expect(parseKanbanDecisionItemId(`${KANBAN_DECISION_ID_PREFIX}swarm:t_a:b:${'a'.repeat(64)}`)).toEqual(ref)
  })

  it('不是看板决策待办的 id、或形状不对的 id 一律返回 null', () => {
    const rev = 'a'.repeat(64)
    expect(parseKanbanDecisionItemId(`hgate:task:swarm:t_1:${rev}`)).toBeNull() // 已登记的任务批准单
    expect(parseKanbanDecisionItemId('hgate:run-1:card-1')).toBeNull()
    expect(parseKanbanDecisionItemId(`${KANBAN_DECISION_ID_PREFIX}swarm:t_1`)).toBeNull()
    expect(parseKanbanDecisionItemId(`${KANBAN_DECISION_ID_PREFIX}swarm:t_1:not-a-revision`)).toBeNull()
    expect(parseKanbanDecisionItemId(`${KANBAN_DECISION_ID_PREFIX}:t_1:${rev}`)).toBeNull()
  })
})

describe('登记并裁决（核心函数）', () => {
  let demo: string
  beforeEach(() => {
    demo = createBoard('demo')
    insertTask(demo, { id: 't_decide', title: '待裁决的卡', body: 'tier=T3\n正文' })
    needsDecision(demo, 't_decide', T0 + 1)
  })

  it('④ 批准：批准库多一行带 choice 且 strength explicit，登记人与裁决人分开；待办消失', () => {
    const before = readKanbanDecisionPending({ home })
    expect(before).toHaveLength(1)
    const ref = before[0].kanbanDecision!

    const result = registerAndDecideKanbanDecision({ ...ref, decision: 'approve', choice: '批准当前修订并执行', actor: ACTOR, home })

    expect(result.created).toBe(true)
    expect(result.request).toMatchObject({
      id: `hgate:task:demo:t_decide:${ref.taskRevision}`, scope: 'task', status: 'approved',
      requestedBy: KANBAN_DECISION_REQUESTER, decidedBy: 'qa-lead', decidedByRole: 'super_admin', deciderMode: 'human',
    })
    expect(result.request.grant).toMatchObject({
      taskId: 't_decide', board: 'demo', tier: 'T3', decision: 'approved', actor: 'qa-lead',
      strength: 'explicit', choice: '批准当前修订并执行',
    })
    const rows = storeRows()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ id: result.request.id, requestedBy: KANBAN_DECISION_REQUESTER, status: 'approved' })
    expect(approvalLogMock).toHaveBeenCalledWith(expect.objectContaining({ actor: 'qa-lead', strength: 'explicit', decision: 'approved' }))

    // 生效中的批准覆盖当前修订：待办里不再出现这张卡，聚合里也没有它的第二条
    expect(readKanbanDecisionPending({ home })).toEqual([])
    expect(collectPendingItems().some(i => i.taskId === 't_decide')).toBe(false)
  })

  it('驳回同样先登记再裁决：落一条 rejected、不发授权；卡仍在待办里可重新发起', () => {
    const ref = readKanbanDecisionCard('demo', 't_decide', home)!
    const result = registerAndDecideKanbanDecision({ ...ref, decision: 'reject', note: '暂缓', actor: ACTOR, home })
    expect(result.request).toMatchObject({
      status: 'rejected', decidedBy: 'qa-lead', note: '暂缓', requestedBy: KANBAN_DECISION_REQUESTER,
    })
    expect(result.request.grant).toBeUndefined()
    expect(readKanbanDecisionPending({ home })).toHaveLength(1)
  })

  it('⑤ 修订号不一致：抛 409 revision_changed，批准库不落任何行', () => {
    const ref = readKanbanDecisionCard('demo', 't_decide', home)!
    updateTask(demo, 't_decide', 'title', '被改过标题的卡')
    let caught: unknown
    try {
      registerAndDecideKanbanDecision({ ...ref, decision: 'approve', actor: ACTOR, home })
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(Error)
    expect(caught).toMatchObject({ status: 409, code: 'revision_changed' })
    expect((caught as Error).message).toMatch(/被改过/)
    expect(() => storeRows()).toThrow()
  })

  it('⑥ T2 批准不带 choice（缺省、空串、全空白）：抛 400 choice_required，且不留下半成品批准单', () => {
    insertTask(demo, { id: 't_t2', title: '未标层', body: '正文' })
    needsDecision(demo, 't_t2', T0 + 1)
    const ref = readKanbanDecisionCard('demo', 't_t2', home)!
    expect(ref.tier).toBe('T2')
    for (const choice of [undefined, '', '   ']) {
      let miss: unknown
      try {
        registerAndDecideKanbanDecision({ board: 'demo', taskId: 't_t2', taskRevision: ref.taskRevision, decision: 'approve', choice, actor: ACTOR, home })
      } catch (error) {
        miss = error
      }
      expect(miss).toMatchObject({ status: 400, code: 'choice_required' })
      // 提示要能照着做：说清去哪里补选择（共享的审批面板没有选择框）
      expect((miss as Error).message).toBe(T2_CHOICE_REQUIRED_MESSAGE)
    }
    expect(T2_CHOICE_REQUIRED_MESSAGE).toContain('前置批准')
    expect(() => storeRows()).toThrow()
  })

  it('T3 批准不带 choice 照常通过（T2 的规则不套到 T3）', () => {
    const ref = readKanbanDecisionCard('demo', 't_decide', home)!
    const result = registerAndDecideKanbanDecision({ ...ref, decision: 'approve', actor: ACTOR, home })
    expect(result.request.status).toBe('approved')
    expect(result.request.grant?.choice).toBeUndefined()
    expect(result.request.grant?.strength).toBe('explicit')
  })

  it('卡读不到抛 404 card_not_found；同一修订重复批准抛 409 already_decided，批准库不多行', () => {
    const ref = readKanbanDecisionCard('demo', 't_decide', home)!
    const capture = (run: () => unknown): unknown => {
      try {
        run()
      } catch (error) {
        return error
      }
      return undefined
    }
    expect(capture(() => registerAndDecideKanbanDecision({ ...ref, taskId: 't_nope', decision: 'approve', actor: ACTOR, home })))
      .toMatchObject({ status: 404, code: 'card_not_found' })
    expect(() => storeRows()).toThrow()

    registerAndDecideKanbanDecision({ ...ref, decision: 'approve', actor: ACTOR, home })
    expect(capture(() => registerAndDecideKanbanDecision({ ...ref, decision: 'approve', actor: ACTOR, home })))
      .toMatchObject({ status: 409, code: 'already_decided' })
    expect(storeRows()).toHaveLength(1)
  })

  it('T1 卡不需要授权：抛 400 grant_not_required，不登记', () => {
    insertTask(demo, { id: 't_t1', title: '免授权', body: 'tier=T1' })
    needsDecision(demo, 't_t1', T0 + 1)
    const ref = readKanbanDecisionCard('demo', 't_t1', home)!
    let caught: unknown
    try {
      registerAndDecideKanbanDecision({ ...ref, decision: 'approve', actor: ACTOR, home })
    } catch (error) {
      caught = error
    }
    expect(caught).toMatchObject({ status: 400, code: 'grant_not_required' })
    expect(() => storeRows()).toThrow()
  })
})

// ── HTTP：经 approvals 父路由（super_admin 守卫＋平台路由政策登记面） ──
function startApp(initialUser: PlatformPrincipal | undefined): Promise<{
  base: string
  close: () => Promise<void>
  setUser: (user: PlatformPrincipal | undefined) => void
}> {
  let user = initialUser
  const app = new Koa()
  app.use(bodyParser())
  app.use(async (ctx, next) => {
    if (user) (ctx.state as { user?: PlatformPrincipal }).user = user
    await next()
  })
  app.use(approvalsRoutes.routes())
  const server: Server = createServer(app.callback())
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({
        base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
        setUser: (next) => { user = next },
        close: () => new Promise<void>((done) => server.close(() => done())),
      })
    })
  })
}

async function post(base: string, path: string, payload?: unknown): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
  })
  return { status: res.status, body: await res.json() as Record<string, unknown> }
}

async function getJson(base: string, path: string): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await fetch(`${base}${path}`)
  return { status: res.status, body: await res.json() as Record<string, unknown> }
}

const SUPER_ADMIN: PlatformPrincipal = { id: 1, username: 'qa-lead', role: 'super_admin', status: 'active' }
const ADMIN: PlatformPrincipal = { id: 2, username: 'alice-admin', role: 'admin', status: 'active', profiles: ['alice'] }
const DECIDE_PATH = '/api/approvals/human-gate/kanban/task/decide'
const isKanbanItem = (item: Record<string, unknown>) => typeof item.id === 'string' && item.id.startsWith(KANBAN_DECISION_ID_PREFIX)

describe('端点 POST /api/approvals/human-gate/kanban/task/decide', () => {
  let app: Awaited<ReturnType<typeof startApp>>
  let demo: string

  beforeEach(async () => {
    demo = createBoard('demo')
    insertTask(demo, { id: 't_http', title: '经端点裁决', body: 'tier=T3' })
    needsDecision(demo, 't_http', T0 + 1)
    insertTask(demo, { id: 't_http_t2', title: '经端点裁决的 T2', body: '未标层' })
    needsDecision(demo, 't_http_t2', T0 + 1)
    app = await startApp(SUPER_ADMIN)
  })
  afterEach(async () => { await app.close() })

  it('GET /pending 里出现这张卡（验收 2 前半）；各板可读时不带 sourceIssues，响应形状不变', async () => {
    const { status, body } = await getJson(app.base, '/api/approvals/pending')
    expect(status).toBe(200)
    const mine = (body.items as Array<Record<string, unknown>>).filter(isKanbanItem)
    expect(mine.map(i => i.taskId).sort()).toEqual(['t_http', 't_http_t2'])
    expect(Object.keys(body).sort()).toEqual(['items', 'ok', 'ts'])
  })

  it('GET /pending：有板读不到时带 sourceIssues（available=false），待办与其余聚合照常返回', async () => {
    const brokenDir = join(home, 'kanban', 'boards', 'broken')
    mkdirSync(brokenDir, { recursive: true })
    writeFileSync(join(brokenDir, 'kanban.db'), Buffer.from('not a database'))
    const { status, body } = await getJson(app.base, '/api/approvals/pending')
    expect(status).toBe(200)
    expect((body.items as unknown[]).length).toBeGreaterThan(0)
    const issues = body.sourceIssues as Array<Record<string, unknown>>
    expect(issues.find(i => i.board === 'broken')).toMatchObject({ source: 'kanban-decision', available: false })
  })

  it('认证与权限：无身份 401；普通 admin 403 且批准库不落行；super_admin 才能裁决', async () => {
    const ref = readKanbanDecisionCard('demo', 't_http', home)!
    app.setUser(undefined)
    expect((await post(app.base, DECIDE_PATH, { board: 'demo', taskId: 't_http', taskRevision: ref.taskRevision, decision: 'approve' })).status).toBe(401)
    app.setUser(ADMIN)
    expect((await post(app.base, DECIDE_PATH, { board: 'demo', taskId: 't_http', taskRevision: ref.taskRevision, decision: 'approve' })).status).toBe(403)
    expect(() => storeRows()).toThrow()
    app.setUser(SUPER_ADMIN)
    const allowed = await post(app.base, DECIDE_PATH, { board: 'demo', taskId: 't_http', taskRevision: ref.taskRevision, decision: 'approve' })
    expect(allowed.status).toBe(200)
    expect(allowed.body.ok).toBe(true)
    expect((allowed.body.request as Record<string, unknown>).status).toBe('approved')
  })

  it('批准一步完成（验收 2 后半）：200、待办消失、批准库里多一行带 choice 且 strength explicit', async () => {
    const ref = readKanbanDecisionCard('demo', 't_http_t2', home)!
    const approved = await post(app.base, DECIDE_PATH, {
      board: 'demo', taskId: 't_http_t2', taskRevision: ref.taskRevision, decision: 'approve', choice: '批准当前修订并执行',
    })
    expect(approved.status).toBe(200)
    expect(approved.body.created).toBe(true)
    const request = approved.body.request as { requestedBy?: string; grant?: Record<string, unknown> }
    expect(request.requestedBy).toBe(KANBAN_DECISION_REQUESTER)
    expect(request.grant).toMatchObject({ choice: '批准当前修订并执行', strength: 'explicit', tier: 'T2', taskRevision: ref.taskRevision })
    const rows = storeRows()
    expect(rows).toHaveLength(1)
    expect(rows[0].grant).toMatchObject({ choice: '批准当前修订并执行', strength: 'explicit' })

    const rest = (await getJson(app.base, '/api/approvals/pending')).body.items as Array<Record<string, unknown>>
    expect(rest.filter(isKanbanItem).map(i => i.taskId)).toEqual(['t_http'])
  })

  it('修订号不一致 409 revision_changed、T2 缺 choice 400 choice_required，两种失败都不落行', async () => {
    const ref = readKanbanDecisionCard('demo', 't_http_t2', home)!
    updateTask(demo, 't_http_t2', 'title', '端点测试里被改过')
    const stale = await post(app.base, DECIDE_PATH, { board: 'demo', taskId: 't_http_t2', taskRevision: ref.taskRevision, decision: 'approve', choice: '批' })
    expect(stale.status).toBe(409)
    expect(stale.body.code).toBe('revision_changed')
    expect(stale.body.ok).toBe(false)

    const fresh = readKanbanDecisionCard('demo', 't_http_t2', home)!
    const noChoice = await post(app.base, DECIDE_PATH, { board: 'demo', taskId: 't_http_t2', taskRevision: fresh.taskRevision, decision: 'approve', choice: '  ' })
    expect(noChoice.status).toBe(400)
    expect(noChoice.body.code).toBe('choice_required')
    expect(noChoice.body.ok).toBe(false)
    expect(String(noChoice.body.error)).toContain('前置批准')
    expect(() => storeRows()).toThrow()
  })

  it('入参校验：缺修订号、修订号不是 64 位十六进制、决策词不对，都是 400', async () => {
    const rev = readKanbanDecisionCard('demo', 't_http', home)!.taskRevision
    expect((await post(app.base, DECIDE_PATH, { board: 'demo', taskId: 't_http', decision: 'approve' })).status).toBe(400)
    expect((await post(app.base, DECIDE_PATH, { board: 'demo', taskId: 't_http', taskRevision: 'abc', decision: 'approve' })).status).toBe(400)
    expect((await post(app.base, DECIDE_PATH, { board: 'demo', taskId: 't_http', taskRevision: rev, decision: 'later' })).status).toBe(400)
    expect(() => storeRows()).toThrow()
  })

  it('收件箱通用裁决端点认得看板决策待办：同一张卡换入口批准走同一条路', async () => {
    const ref = readKanbanDecisionCard('demo', 't_http', home)!
    const itemId = `${KANBAN_DECISION_ID_PREFIX}demo:t_http:${ref.taskRevision}`
    const res = await post(app.base, `/api/approvals/${encodeURIComponent(itemId)}/decide`, { decision: 'approve' })
    expect(res.status).toBe(200)
    expect(res.body.created).toBe(true)
    expect((res.body.request as Record<string, unknown>).status).toBe('approved')
    const rest = (await getJson(app.base, '/api/approvals/pending')).body.items as Array<Record<string, unknown>>
    expect(rest.filter(isKanbanItem).map(i => i.taskId)).toEqual(['t_http_t2'])
  })
})

describe('⑦ 通用裁决端点透传 choice（已登记的 T2 批准单）', () => {
  let app: Awaited<ReturnType<typeof startApp>>
  beforeEach(async () => { app = await startApp(SUPER_ADMIN) })
  afterEach(async () => { await app.close() })

  it('不带 choice → 400 choice_required 且仍待裁决；带 choice → 通过，授权里记下 choice', async () => {
    const { req } = createRequest({
      runId: 'task:demo', cardId: 't_reg', title: '已登记的 T2', requestedBy: 'bot-a',
      scope: 'task', taskId: 't_reg', board: 'demo', tier: 'T2', taskRevision: 'rev-1',
    })
    const path = `/api/approvals/${encodeURIComponent(req.id)}/decide`
    const miss = await post(app.base, path, { decision: 'approve' })
    expect(miss.status).toBe(400)
    expect(miss.body.code).toBe('choice_required')
    expect(listHumanGateRequests().find(r => r.id === req.id)?.status).toBe('pending')

    const hit = await post(app.base, path, { decision: 'approve', choice: '方案 B' })
    expect(hit.status).toBe(200)
    expect(hit.body.ok).toBe(true)
    const request = hit.body.request as { status: string; grant?: Record<string, unknown> }
    expect(request.status).toBe('approved')
    expect(request.grant).toMatchObject({ choice: '方案 B', strength: 'explicit' })
  })
})

// 聚合是共用的：自动放行扫描、决策议程、计数投影都读 collectPendingItems。新源并进来之后，
// 这三个消费方对它只能有「不自动放行、不进议程、按既有口径计数」三种行为——逐一钉住。
describe('共享聚合的其它消费方：自动放行、决策议程、计数投影', () => {
  let demo: string
  beforeEach(() => {
    demo = createBoard('demo')
    insertTask(demo, { id: 't_wait', title: '等授权的卡', body: 'tier=T3' })
    needsDecision(demo, 't_wait', T0 + 1)
    vi.stubEnv('HERMES_APPROVALS_AUTOPASS', '') // 默认开；显式置空，宿主环境关着也不影响本用例
  })

  it('自动放行不碰看板决策待办：不是候选（非 command、非 low），扫描一条也不放，批准库不落行', async () => {
    const [item] = collectPendingItems().filter(i => i.id.startsWith(KANBAN_DECISION_ID_PREFIX))
    expect(item).toBeDefined()
    // 早已过宽限期：排除「只是还没到时间」
    expect(Date.now() - item!.createdAt).toBeGreaterThan(autopassGraceMs())
    expect(isAutopassCandidate(item!)).toBe(false)
    // 守的就是这两项：同一张卡投成 command／low 就成了候选
    expect(isAutopassCandidate({ ...item!, kind: 'command', risk: 'low' })).toBe(true)

    _resetAutopassScanThrottleForTests() // 扫描有 1 秒节流，先复位，保证这次真的扫了
    const app = await startApp(SUPER_ADMIN)
    try {
      const scan = await post(app.base, '/api/approvals/autopass/scan')
      expect(scan.status).toBe(200)
      expect(scan.body).toEqual({ ok: true, acted: 0 })
    } finally {
      await app.close()
    }
    expect(() => storeRows()).toThrow()
    expect(approvalLogMock).not.toHaveBeenCalledWith(expect.objectContaining({ decision: 'auto_pass' }))
    expect(collectPendingItems().some(i => i.id === item!.id)).toBe(true)
  })

  it('决策议程不收录看板决策待办（例行审批：没有结果合同绑定，也不是双签项），审批源照常可用', () => {
    const agendaDeps = (pending: PendingItem[]): AgendaDeps => ({
      collectPendingItems: () => pending,
      listContracts: () => [], listPremises: () => [], listCases: () => [],
      listPendingEscalations: () => [], listCandidates: () => [], listDraftTeams: () => [],
    })
    const items = collectPendingItems()
    expect(items.some(i => i.id.startsWith(KANBAN_DECISION_ID_PREFIX))).toBe(true)
    const now = Date.now()
    expect(buildAgenda(agendaDeps(items), now).sources.approvals).toEqual({ available: true, itemCount: 0, items: [] })
    // 对照：同一批条目带上双签标记就进议程——这张卡是被「不属于议程」排除的，不是审批源读失败
    const dualSign = items.map(i => ({ ...i, dualSignRequired: true }))
    expect(buildAgenda(agendaDeps(dualSign), now).sources.approvals)
      .toMatchObject({ available: true, itemCount: 1, items: [{ kind: 'dual_sign_pending' }] })
  })

  it('计数投影与已登记的批准单同口径：计入评审与高危，不计入命令', () => {
    insertTask(demo, { id: 't_registered', title: '已登记待裁决', body: 'tier=T3' })
    needsDecision(demo, 't_registered', T0 + 1)
    createTaskRequest({ task: readKanbanDecisionCard('demo', 't_registered', home)!.task, requestedBy: 'bot-a' })
    const items = collectPendingItems()
    const kanban = items.filter(i => i.id.startsWith(KANBAN_DECISION_ID_PREFIX))
    const registered = items.filter(i => i.id.startsWith('hgate:task:'))
    expect(kanban.map(i => i.taskId)).toEqual(['t_wait'])
    expect(registered.map(i => i.taskId)).toEqual(['t_registered'])

    // ts 是投影时刻，不参与比较
    const counts = (s: ReturnType<typeof summarizePendingItems>) =>
      ({ total: s.total, command: s.command, review: s.review, enforce: s.enforce, byRisk: s.byRisk })
    expect(counts(summarizePendingItems(kanban))).toEqual(counts(summarizePendingItems(registered)))
    expect(counts(summarizePendingItems(kanban))).toEqual({
      total: 1, command: 0, review: 1, enforce: 0, byRisk: { high: 1, medium: 0, low: 0 },
    })
  })
})

describe('子路由单独挂载（显式单机部署：AISTUDIO_LOCAL_OPERATOR）', () => {
  let server: Server | undefined
  let base = ''
  beforeEach(async () => {
    const demo = createBoard('demo')
    insertTask(demo, { id: 't_local', title: '本机操作者', body: 'tier=T3' })
    needsDecision(demo, 't_local', T0 + 1)
    const app = new Koa()
    app.use(bodyParser())
    app.use(kanbanDecisionRouter.routes())
    server = createServer(app.callback())
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve))
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })
  afterEach(async () => {
    if (server) await new Promise<void>((resolve) => server!.close(() => resolve()))
    server = undefined
  })

  it('没有登录用户时只认 AISTUDIO_LOCAL_OPERATOR；两者都没有则 401', async () => {
    const ref = readKanbanDecisionCard('demo', 't_local', home)!
    const denied = await post(base, '/kanban/task/decide', { board: 'demo', taskId: 't_local', taskRevision: ref.taskRevision, decision: 'approve' })
    expect(denied.status).toBe(401)
    expect(denied.body.code).toBe('authenticated_actor_required')

    vi.stubEnv('AISTUDIO_LOCAL_OPERATOR', 'local-human')
    const allowed = await post(base, '/kanban/task/decide', { board: 'demo', taskId: 't_local', taskRevision: ref.taskRevision, decision: 'approve' })
    expect(allowed.status).toBe(200)
    expect(allowed.body.request).toMatchObject({ status: 'approved', decidedBy: 'local-human', decidedByRole: 'local_operator', deciderMode: 'human' })
    expect((allowed.body.request as { grant?: { strength?: string } }).grant?.strength).toBe('explicit')
  })
})
