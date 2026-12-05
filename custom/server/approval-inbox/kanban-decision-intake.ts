// custom/server/approval-inbox/kanban-decision-intake.ts
// 看板决策待办源与「登记并裁决」端点（2026-12-05 N38 第二轮，
// spec 2026-12-05-n38-round2-decisions 变更 2、决策 D2-D4）。
//
// 为什么需要：派发器对 T2/T3 卡只读授权库（approvals/human-gate.json）且从不建单——
// 等人授权时把卡停在派发车道，并每拍写一条 needs_decision 事件
// （hermes_cli/kanban_db_dispatch.py 的 _dispatch_lane_task，ready 与 review 两条车道
// 都过这道门）。没有任何程序替卡登记批准单，收件箱里就看不到它。
//
// 边界：
//   - 扫板只读（readOnly 打开、用完即关）；逐板 fail-soft，读不到的板标 available:false。
//   - 层级与修订号一律用 decision-grant.ts 的现成函数。修订号的输入字段集与派发器
//     _authorize_decision_row 逐字一致（按库行算，行里没有 updated_at 列即 null），
//     否则这里签发的授权会被派发器判 revision_mismatch。
//   - 登记人与裁决人分开（D3）：登记是系统身份，裁决必须是认证的操作者，才落成真人裁决。
//   - 登记并裁决按修订号复核（D4）：卡被改过返回 409，不签发旧版本的授权。
//   - 不写看板库、不写事件：卡被认领仍只由派发器做。
import Router from '@koa/router'
import { createRequire } from 'node:module'
import type { Context } from 'koa'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { allBoardDbsOf, boardDbPathOf } from '../services/hermes/kanban-layout'
import { kanbanHome } from '../lib/paths'
import { bodyOf, fail, ok } from '../lib/http'
import {
  computeTaskRevision, decisionTierForTask, normalizeDecisionBoard,
  type DecisionTask, type DecisionTier,
} from './decision-grant'
import {
  actorOrReply, createTaskRequest, decide, listHumanGateRequests,
  T2_CHOICE_REQUIRED_MESSAGE, taskChoiceRequired, taskRequestCovers,
  type HumanGateRequest,
} from './human-gate'
import type { PendingItem, PendingSourceIssue } from './pending-sources'

// ── 待办项 id：hgate:kanban:<板>:<卡号>:<修订号> ──
// 挂在 hgate: 族下，收件箱通用裁决端点据此转「登记并裁决」；修订号进 id，卡一改就是另一条待办。
export const KANBAN_DECISION_ID_PREFIX = 'hgate:kanban:'

/** 登记批准单用的系统身份；与裁决人不同主体，裁决才记成真人裁决（strength explicit）。 */
export const KANBAN_DECISION_REQUESTER = 'kanban-decision-intake'

/** 派发器过决策门的两条车道（_lane_rows('ready')／'review' → _dispatch_lane_task）；卡等人授权时停在其中之一。 */
const WAITING_STATUSES = ['ready', 'review'] as const

/** 修订号里可为 null 的文本列；老库缺列时不选，按 null 计（派发器 _decision_row_value 同义）。 */
const REVISION_TEXT_COLUMNS = ['body', 'assignee', 'status', 'workspace_kind', 'workspace_path', 'branch_name'] as const

const LATEST_EVENT_SQL = 'select kind, payload, created_at from task_events where task_id = ? order by created_at desc, id desc limit 1'
// 等授权起始时间 = 最近一条非 needs_decision 事件之后的首条 needs_decision（没有别的事件就是第一条）。
const WAITING_SINCE_SQL = `select min(e.created_at) as since from task_events e
  where e.task_id = ? and e.kind = 'needs_decision'
    and e.id > coalesce((select max(x.id) from task_events x where x.task_id = ? and x.kind != 'needs_decision'), 0)`

export interface KanbanDecisionCard {
  board: string
  taskId: string
  title: string
  tier: DecisionTier
  taskRevision: string
  /** 等授权起始时间（epoch ms）；库里给的是秒，换算后回填。 */
  waitingSince: number
  /** 最新一条 needs_decision 事件记的原因（missing_grant／revision_mismatch…）；payload 里没有就缺省。 */
  reason?: string
  /** 修订号的来源行投影；登记批准单时原样交给 createTaskRequest，不再读第二遍。 */
  task: DecisionTask
}

export interface KanbanDecisionBoardStatus {
  slug: string
  available: boolean
  /** available=false 的原因（库被锁、表结构不符、卡面字段算不出修订号）。 */
  error?: string
}

export interface KanbanDecisionScan {
  cards: KanbanDecisionCard[]
  boards: KanbanDecisionBoardStatus[]
  /** false＝批准库读不出来，本次没有核对哪些卡已被批准单覆盖，cards 为空（不猜数）。 */
  approvalsAvailable: boolean
  approvalsError?: string
}

// node:sqlite 双运行时取法（服务端 ts-node CJS 与 vitest ESM 同源，见 kanban-task-fast.ts）；解不出＝板库读不了。
const nodeRequire: NodeRequire | null = (() => {
  try { return createRequire('/index.js') } catch { return null }
})()

interface ReadOnlyDb {
  prepare: (sql: string) => { all: (...p: unknown[]) => unknown[]; get: (...p: unknown[]) => unknown }
  close: () => void
}

type Row = Record<string, unknown>

function messageOf(error: unknown): string {
  return String((error instanceof Error ? error.message : error) || error).slice(0, 160)
}

/** 单形态返回：error 非空＝该板读失败（库缺席、被锁、表结构不符都落这里）。 */
function queryBoard<T>(dbPath: string, fn: (db: ReadOnlyDb) => T): { value: T | null; error: string | null } {
  let db: ReadOnlyDb | null = null
  try {
    if (!nodeRequire) return { value: null, error: 'node:sqlite 不可用，板库读不了' }
    const { DatabaseSync } = nodeRequire('node:sqlite') as { DatabaseSync: new (p: string, o: { readOnly: boolean }) => ReadOnlyDb }
    db = new DatabaseSync(dbPath, { readOnly: true })
    return { value: fn(db), error: null }
  } catch (error) {
    return { value: null, error: messageOf(error) }
  } finally {
    try { db?.close() } catch { /* 已关 */ }
  }
}

/** 要扫的板库：布局解析走 kanban-layout 单一事实源；`_` 前缀的归档目录不入业务枚举。 */
export function kanbanDecisionBoardTargets(home: string): Array<{ slug: string; dbPath: string }> {
  const out: Array<{ slug: string; dbPath: string }> = []
  const seen = new Set<string>()
  for (const { slug } of allBoardDbsOf(home, { skipUnderscored: true })) {
    // 同名板多布局并存时取派发器同款解析序（boardDbPathOf），同一块板不扫两遍。
    const dbPath = boardDbPathOf(slug, home)
    if (!dbPath || seen.has(dbPath)) continue
    seen.add(dbPath)
    out.push({ slug, dbPath })
  }
  return out
}

/**
 * 扫板家目录的缺省值。显式 env 优先（HERMES_KANBAN_HOME → HERMES_HOME，见 lib/paths.kanbanHome）。
 * vitest 进程内两个 env 都没显式指定时不落真实 ~/.hermes：收件箱聚合每次都扫板，没钉家目录的
 * 用例会去读真实板库。与 governance/dispatch-ledger.ts 的 dispatchLedgerPath 同一道防线。
 * 返回的路径不需要存在——没有板库就是空结果。
 */
export function kanbanDecisionIntakeHome(env: NodeJS.ProcessEnv = process.env): string {
  if (env.VITEST && !env.HERMES_KANBAN_HOME?.trim() && !env.HERMES_HOME?.trim()) {
    return join(tmpdir(), `aistudio-vitest-kanban-home-${process.pid}`)
  }
  return kanbanHome(env)
}

/** 库行 → 修订号输入。字段类型是否合规交给 computeTaskRevision 判定，这里不替它猜值。 */
function taskOfRow(board: string, row: Row): DecisionTask {
  return {
    id: row.id,
    board,
    title: row.title,
    body: row.body,
    assignee: row.assignee,
    status: row.status,
    // 列缺席（没选出来）即 null：派发器按库行取值，行里没有这一列就是 null。
    updated_at: row.updated_at ?? null,
    workspace_kind: row.workspace_kind,
    workspace_path: row.workspace_path,
    branch_name: row.branch_name,
  } as unknown as DecisionTask
}

/** tasks 表时间戳容错：epoch 秒（<1e12）换算成毫秒；空/非法记 0（不猜数）。 */
function msOf(value: unknown): number {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return 0
  return n < 1e12 ? n * 1000 : n
}

function latestEventReason(payload: unknown): string | undefined {
  if (typeof payload !== 'string' || !payload) return undefined
  try {
    const parsed = JSON.parse(payload) as { reason?: unknown } | null
    return parsed && typeof parsed.reason === 'string' && parsed.reason.trim() ? parsed.reason.trim().slice(0, 80) : undefined
  } catch {
    return undefined
  }
}

/** 选列只取修订号要用的列；老库缺 updated_at 时不选（选了会整板报错）。 */
function revisionColumns(db: ReadOnlyDb): string[] {
  const names = new Set((db.prepare("select name from pragma_table_info('tasks')").all() as Row[]).map(r => String(r.name)))
  if (!names.has('id') || !names.has('title') || !names.has('status')) throw new Error('tasks 表缺少 id/title/status 列')
  const picked = ['id', 'title', 'created_at', ...REVISION_TEXT_COLUMNS.filter(c => names.has(c))]
  return names.has('updated_at') ? [...picked, 'updated_at'] : picked
}

function loadCard(db: ReadOnlyDb, board: string, row: Row): KanbanDecisionCard {
  const task = taskOfRow(board, row)
  // 先算修订号再定层级：修订字段类型不合规在这里抛出，由调用方按「这张卡读不出来」处理。
  const taskRevision = computeTaskRevision(task)
  const tier = decisionTierForTask(task)
  const last = db.prepare(LATEST_EVENT_SQL).get(row.id) as Row | undefined
  const streak = db.prepare(WAITING_SINCE_SQL).get(row.id, row.id) as Row | undefined
  const reason = latestEventReason(last?.payload)
  return {
    board, taskId: task.id, title: task.title, tier, taskRevision,
    waitingSince: msOf(streak?.since ?? last?.created_at ?? row.created_at),
    ...(reason ? { reason } : {}),
    task,
  }
}

/** 停在等授权的行：派发车道内，且最新一条事件是 needs_decision。 */
function waitingRows(db: ReadOnlyDb): Row[] {
  const columns = revisionColumns(db).map(c => `t.${c}`).join(', ')
  const placeholders = WAITING_STATUSES.map(() => '?').join(', ')
  return db.prepare(
    `select ${columns} from tasks t where t.status in (${placeholders})
       and (select e.kind from task_events e where e.task_id = t.id order by e.created_at desc, e.id desc limit 1) = 'needs_decision'`,
  ).all(...WAITING_STATUSES) as Row[]
}

/**
 * 只读扫板（聚合时调用，不起定时器——D2）。挑出「停在派发车道、最新事件是 needs_decision、
 * 批准库里没有覆盖其当前修订号的批准单」的卡。读不到的板标 available:false，不阻断其余板。
 */
export function scanKanbanDecisionPending(home = kanbanDecisionIntakeHome(), now = Date.now()): KanbanDecisionScan {
  let requests: HumanGateRequest[]
  try {
    requests = listHumanGateRequests()
  } catch (error) {
    // 批准库读不出来就不知道哪些卡已被覆盖：整源按不可用处理，不把已批准的卡当成待办列出来。
    return { cards: [], boards: [], approvalsAvailable: false, approvalsError: messageOf(error) }
  }
  const scan: KanbanDecisionScan = { cards: [], boards: [], approvalsAvailable: true }
  for (const { slug, dbPath } of kanbanDecisionBoardTargets(home)) {
    const board = normalizeDecisionBoard(slug)
    const read = queryBoard(dbPath, db => {
      const cards: KanbanDecisionCard[] = []
      let skipped = 0
      for (const row of waitingRows(db)) {
        try {
          const card = loadCard(db, board, row)
          // T1 不需要任务授权；已有覆盖当前修订号的批准单（待裁决或生效中）的卡由那条批准单代表，只出现一条。
          if (card.tier !== 'T1' && !requests.some(r => taskRequestCovers(r, card, now))) cards.push(card)
        } catch {
          skipped++ // 卡面字段算不出修订号：跳过并计入该板的降级事实
        }
      }
      return { cards, skipped }
    })
    if (read.error != null || read.value === null) {
      scan.boards.push({ slug: board, available: false, error: read.error ?? '板库读不出来' })
      continue
    }
    scan.boards.push(read.value.skipped > 0
      ? { slug: board, available: false, error: `${read.value.skipped} 张等授权的卡算不出修订号，未列出` }
      : { slug: board, available: true })
    scan.cards.push(...read.value.cards)
  }
  // 等得最久的在前；同一时刻按卡号，保证两次扫描之间顺序稳定。
  scan.cards.sort((a, b) => a.waitingSince - b.waitingSince || a.taskId.localeCompare(b.taskId))
  return scan
}

export function kanbanDecisionItemId(card: { board: string; taskId: string; taskRevision: string }): string {
  return `${KANBAN_DECISION_ID_PREFIX}${normalizeDecisionBoard(card.board)}:${card.taskId}:${card.taskRevision}`
}

/** 从待办项 id 还原 板名／卡号／修订号；形状不对返回 null（调用方按非法 id 拒绝）。 */
export function parseKanbanDecisionItemId(id: string): { board: string; taskId: string; taskRevision: string } | null {
  if (!id.startsWith(KANBAN_DECISION_ID_PREFIX)) return null
  const parts = id.slice(KANBAN_DECISION_ID_PREFIX.length).split(':')
  if (parts.length < 3) return null
  const taskRevision = parts.pop() ?? ''
  const board = parts.shift() ?? ''
  const taskId = parts.join(':')
  if (!board || !taskId || !/^[0-9a-f]{64}$/.test(taskRevision)) return null
  return { board, taskId, taskRevision }
}

/** 投影成收件箱待办项：与已登记的任务批准单同队列（kind=review、risk=high）。 */
export function kanbanDecisionPendingItems(cards: KanbanDecisionCard[]): PendingItem[] {
  return cards.map(card => ({
    id: kanbanDecisionItemId(card),
    kind: 'review' as const,
    title: `任务 HumanGate：${card.title}`,
    detail: `board=${card.board} task=${card.taskId} tier=${card.tier} 修订 ${card.taskRevision.slice(0, 12)}（等授权${card.reason ? `：${card.reason}` : ''}）`,
    taskId: card.taskId,
    createdAt: card.waitingSince,
    risk: 'high' as const,
    kanbanDecision: {
      board: card.board, taskId: card.taskId, tier: card.tier, taskRevision: card.taskRevision,
      ...(card.reason ? { reason: card.reason } : {}),
    },
  }))
}

/** 收件箱聚合出口（pending-sources.collectPendingItems 消费）：读不到的板记进 issues 随响应外显。 */
export function readKanbanDecisionPending(
  opts: { issues?: PendingSourceIssue[]; home?: string; now?: number } = {},
): PendingItem[] {
  const scan = scanKanbanDecisionPending(opts.home, opts.now)
  if (!scan.approvalsAvailable) {
    opts.issues?.push({
      source: 'kanban-decision', available: false,
      error: `批准库读不出来，等授权的卡未列出：${scan.approvalsError ?? '未知原因'}`,
    })
    return []
  }
  for (const board of scan.boards) {
    if (board.available) continue
    opts.issues?.push({ source: 'kanban-decision', board: board.slug, available: false, error: board.error ?? '板库读不出来' })
  }
  return kanbanDecisionPendingItems(scan.cards)
}

/** 按 板名＋卡号 重读一张卡（只读）。卡不在、所在板读不出来、算不出修订号，都返回 null。 */
export function readKanbanDecisionCard(board: string, taskId: string, home = kanbanDecisionIntakeHome()): KanbanDecisionCard | null {
  const normalized = normalizeDecisionBoard(board)
  const dbPath = boardDbPathOf(normalized, home)
  if (!dbPath || !taskId) return null
  const read = queryBoard(dbPath, db => {
    const columns = revisionColumns(db).join(', ')
    const row = db.prepare(`select ${columns} from tasks where id = ?`).get(taskId) as Row | undefined
    return row ? loadCard(db, normalized, row) : null
  })
  return read.error != null ? null : read.value
}

/** 路由据此落失败信封：status 决定状态码，code 给前端分支，message 是给人看的一句话。 */
function decisionError(status: number, code: string, message: string): Error & { status: number; code: string } {
  return Object.assign(new Error(message), { status, code })
}

/**
 * 登记并裁决一步完成（D3、D4）。抛出的错误带 status／code，由路由统一转失败信封：
 *   404 card_not_found   卡读不到
 *   409 revision_changed 卡在批准期间被改过，不签发旧版本的授权
 *   400 choice_required  T2 批准没带 choice（校验先于登记，失败不留半成品批准单）
 *   409 already_decided  当前修订已有一条生效的批准单，不能重复裁决
 */
export function registerAndDecideKanbanDecision(input: {
  board: string
  taskId: string
  taskRevision: string
  decision: 'approve' | 'reject'
  choice?: string
  note?: string
  actor: { username: string; role: string }
  home?: string
}): { request: HumanGateRequest; created: boolean } {
  const board = normalizeDecisionBoard(input.board)
  const card = readKanbanDecisionCard(board, input.taskId, input.home)
  if (!card) {
    throw decisionError(404, 'card_not_found',
      `看板 ${board} 上读不到卡 ${input.taskId}（卡已不在、所在板库读不出来，或卡面字段算不出修订号）——请刷新待办后重试`)
  }
  if (card.taskRevision !== input.taskRevision) {
    throw decisionError(409, 'revision_changed',
      `卡 ${input.taskId} 在批准期间被改过（待办时的修订 ${input.taskRevision.slice(0, 12)} ≠ 当前 ${card.taskRevision.slice(0, 12)}），不签发旧版本的授权——请刷新后重新批准`)
  }
  if (card.tier === 'T1') throw decisionError(400, 'grant_not_required', `卡 ${input.taskId} 是 T1，不需要任务授权`)
  if (input.decision === 'approve' && taskChoiceRequired(card.tier, input.decision, input.choice)) {
    throw decisionError(400, 'choice_required', T2_CHOICE_REQUIRED_MESSAGE)
  }
  const { req, existed } = createTaskRequest({
    task: card.task, requestedBy: KANBAN_DECISION_REQUESTER,
    detail: `看板 ${board} 的卡在等授权，由审批收件箱代为登记`,
  })
  const decided = decide(req.id, input.decision, input.actor.username, input.note, input.choice, { role: input.actor.role })
  if (!decided) {
    throw decisionError(409, 'already_decided',
      `卡 ${input.taskId} 当前修订的批准单已是「${req.status}」，不能重复裁决——刷新待办后如仍在等授权，请重新发起`)
  }
  return { request: decided, created: !existed }
}

// 子路由不带前缀，由 pending-controller 挂载为 /api/approvals/human-gate/kanban/task/decide
// （与既有 human-gate 子路由同前缀、同 super_admin 守卫；新路由须在
// registries/server/platform-route-policy.ts 登记，否则启动对账直接失败）。
export const kanbanDecisionRouter = new Router()

kanbanDecisionRouter.post('/kanban/task/decide', async (ctx: Context) => {
  const actor = actorOrReply(ctx)
  if (!actor) return
  const body = bodyOf(ctx)
  const taskId = String(body.taskId ?? '').trim()
  const taskRevision = String(body.taskRevision ?? '').trim()
  const decision = body.decision
  if (!taskId || !/^[0-9a-f]{64}$/.test(taskRevision)) {
    fail(ctx, 400, 'taskId 必填，taskRevision 须为待办项给出的 64 位修订号', { code: 'bad_request' })
    return
  }
  if (decision !== 'approve' && decision !== 'reject') {
    fail(ctx, 400, 'decision 须为 approve|reject', { code: 'bad_request' })
    return
  }
  try {
    const result = registerAndDecideKanbanDecision({
      board: String(body.board ?? 'default'), taskId, taskRevision, decision,
      choice: typeof body.choice === 'string' ? body.choice : undefined,
      note: typeof body.note === 'string' ? body.note.slice(0, 500) : undefined,
      actor,
    })
    const warnings = result.request.warnings
    ok(ctx, { request: result.request, created: result.created, ...(warnings ? { warnings } : {}) })
  } catch (error) {
    const e = error as Error & { status?: number; code?: string }
    fail(ctx, e.status ?? 500, e.status ? e.message : `登记并裁决失败：${e.message}`, e.code ? { code: e.code } : {})
  }
})
