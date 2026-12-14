import type { Context } from 'koa'
import { readFile, stat, copyFile, readdir } from 'fs/promises'
import { homedir } from 'os'
import { join, resolve, normalize, isAbsolute } from 'path'
import * as kanbanCli from '../services/kanban/kanban-service'
import { detectHermesRootHome, isRealPathWithin, isPathWithin } from '../services/runtime/path'
// HERMES_CUSTOM[TaskWorkspaceAllowlist] BEGIN: 放行任务 workspace_path 越界请求
import { isWithinKnownTaskWorkspace, primeTaskWorkspaceCache } from '../../../custom/services/hermes/task-workspace-cache'
// HERMES_CUSTOM[TaskWorkspaceAllowlist] END
// HERMES_CUSTOM[AttachUrl] BEGIN: SSRF-guarded URL attachment
import { assertSafeOutboundUrl, UnsafeUrlError } from '../../../custom/security/url-guard'
// HERMES_CUSTOM[AttachUrl] END
import { listProfileNamesFromDisk, getActiveProfileName, getProfileDir } from '../services/profiles/profile'
import { safeFileStore } from '../../studio/public/safe-file-store'
import {
  searchSessionSummariesWithProfile,
  getSessionDetailFromDbWithProfile,
  getExactSessionDetailFromDbWithProfile,
  findLatestExactSessionIdWithProfile,
} from '../services/history/sessions-db'
import { listUserProfiles } from '../../studio/public/users'

const DEFAULT_PROFILE = 'default'

function profileName(value: string | null | undefined): string {
  return value?.trim() || DEFAULT_PROFILE
}

function requestedProfile(ctx: Context): string | null {
  return ctx.state?.profile?.name || null
}

function allowedProfileSet(ctx: Context): Set<string> | null {
  const user = ctx.state?.user
  if (!user || user.role === 'super_admin') return null
  return new Set(listUserProfiles(user.id).map(profile => profile.profile_name))
}

function visibleProfileSet(ctx: Context): Set<string> | null {
  return allowedProfileSet(ctx)
}

function canUseProfile(ctx: Context, profile: string | null | undefined): boolean {
  const allowed = allowedProfileSet(ctx)
  // overlay[477 同族·regress-2026-10-18]：空映射不拦（477 只豁免了列表过滤，这里
  // 仍 403——matrix 建号 admin 的 user_profiles 空集会把一切 profile 定向读全拒，
  // 旧看板任务详情的 search-sessions?profile=… 即弹全局「无权限」toast）。
  return !allowed || allowed.size === 0 || allowed.has(profileName(profile))
}

function denyProfileAccess(ctx: Context, profile: string | null | undefined): boolean {
  if (canUseProfile(ctx, profile)) return false
  ctx.status = 403
  ctx.body = { error: `Profile "${profileName(profile)}" is not available for this user` }
  return true
}

function taskAssigneeProfile(task: { assignee: string | null }): string {
  return profileName(task.assignee)
}

function filterTasksByVisibleProfiles(ctx: Context, tasks: kanbanCli.KanbanTask[]): kanbanCli.KanbanTask[] {
  const visible = visibleProfileSet(ctx)
  // overlay[477] 空映射不滤光（09-28 实锤）：Mux 自动建号（auth.ts createFromMatrix）
  // 固定 role=admin 且不写 user_profiles 行 → 空 Set → 整板 {"tasks":[]}（HTTP 200，
  // CLI 直查正常）。admin 空映射视为不限制（admin 本就应见全部板）。
  if (!visible || visible.size === 0) return tasks
  // overlay[547] 未指派卡不滤（run7 实锤）：G5 评审卡/评审登记卡 assignee=NULL，
  // 滤光后板面恒 0——建卡人在自己板上建的未指派卡从列表消失、抽屉打不开
  // （ui-g5-carddrawer「抽屉未开」采集 FAIL 根因）。围栏本意是"认领白名单"
  // （391：别人的 agent 认领不了你的任务）——认领时已按 board.json profiles 卡；
  // 列表可见性不应拦未指派卡（未指派=可认领态，板内对有权看板者可见）。
  return tasks.filter(task => !task.assignee || visible.has(taskAssigneeProfile(task)))
}

// HERMES_CUSTOM[492] BEGIN: 跨板任务解析——错板/缺省板 404 兜底。
// 实锤缺陷：看板抽屉/任务深链/消息卡链接恒带 board=default，任务在他板即 404
// （推演截图"API Error 404: Task not found"抽屉根因）。任务 ID 全局唯一，
// 先按板库 sqlite 快查定位（10ms 级），再用命中板重试一次 show。
async function resolveTaskBoard(taskId: string, skipBoards: ReadonlySet<string>): Promise<string | null> {
  try {
    const boards = await kanbanCli.listBoards({ includeArchived: true })
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { DatabaseSync } = require('node:sqlite')
    for (const b of boards) {
      if (!b.db_path || skipBoards.has(b.slug)) continue
      try {
        const db = new DatabaseSync(b.db_path, { readOnly: true })
        try {
          const row = db.prepare('SELECT 1 AS ok FROM tasks WHERE id = ?').get(taskId) as { ok?: number } | undefined
          if (row) return b.slug
        } finally {
          db.close()
        }
      } catch { /* 单板库不可读/表缺失：跳过继续 */ }
    }
  } catch { /* 解析失败交回上层 404 */ }
  return null
}

async function getTaskResilient(board: string, taskId: string): Promise<kanbanCli.KanbanTaskDetail | null> {
  const detail = await kanbanCli.getTask(taskId, { board })
  if (detail) return detail
  const alt = await resolveTaskBoard(taskId, new Set([board]))
  return alt ? kanbanCli.getTask(taskId, { board: alt }) : null
}
// HERMES_CUSTOM[492] END

async function getAuthorizedTask(
  ctx: Context,
  board: string,
  taskId: string,
): Promise<kanbanCli.KanbanTaskDetail | null> {
  const detail = await getTaskResilient(board, taskId)
  if (!detail) {
    ctx.status = 404
    ctx.body = { error: 'Task not found' }
    return null
  }
  // overlay[regress-2026-10-17]：读详情/日志/附件不套认领白名单（admin/super_admin
  // 放行）；写路径的权限仍由各 handler 的业务校验把守。
  const role = ctx.state?.user?.role
  if (role !== 'admin' && role !== 'super_admin' && !filterTasksByVisibleProfiles(ctx, [detail.task]).length) {
    ctx.status = 404
    ctx.body = { error: 'Task not found' }
    return null
  }
  return detail
}

async function authorizeTaskIds(
  ctx: Context,
  board: string,
  taskIds: string[],
  allowedStatuses?: ReadonlySet<kanbanCli.KanbanTaskStatus>,
  action = 'update',
): Promise<boolean> {
  const visible = visibleProfileSet(ctx)
  const role = ctx.state?.user?.role
  // 2026-10-31 未做项收口：写路径的 profile 可见性只对 super_admin 放开。
  // admin 可以读全局详情（overlay 的读放行口径），但仍是 profile-scoped——
  // 否则 profile 绑定的 admin 可完成/派发其他 profile 的卡（上游测试
  // "prevents profile-scoped users from mutating hidden tasks" 锁死该行为）。
  const isSuperAdmin = role === 'super_admin'
  if (!visible && !allowedStatuses) return true
  const ids = [...new Set(taskIds.map(id => id.trim()).filter(Boolean))]
  const details = await Promise.all(ids.map(id => getTaskResilient(board, id)))
  if (details.some(detail => !detail || (!isSuperAdmin && visible && !filterTasksByVisibleProfiles(ctx, [detail.task]).length))) {
    ctx.status = 404
    ctx.body = { error: 'Task not found' }
    return false
  }
  const invalid = allowedStatuses
    ? details.find(detail => detail && !allowedStatuses.has(detail.task.status))
    : null
  if (invalid) {
    ctx.status = 409
    ctx.body = { error: `Cannot ${action} task "${invalid.task.id}" from status "${invalid.task.status}"` }
    return false
  }
  return true
}

/** 子资源读的 board：跨板任务先解析命中板，解析不到保持请求 board（交 CLI 裁决）。 */
async function resolveSubresourceBoard(board: string, taskId: string): Promise<string> {
  return (await resolveTaskBoard(taskId, new Set([board]))) || board
}

function attachmentRoot(board: string): string {
  const override = process.env.HERMES_KANBAN_ATTACHMENTS_ROOT?.trim()
  if (override) return resolve(override)
  const kanbanHome = resolve(process.env.HERMES_KANBAN_HOME?.trim() || detectHermesRootHome())
  return board === 'default'
    ? join(kanbanHome, 'kanban', 'attachments')
    : join(kanbanHome, 'kanban', 'boards', board, 'attachments')
}

function contentDispositionFilename(filename: string): string {
  const encoded = encodeURIComponent(filename)
    .replace(/[!'()*]/g, char => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)
  return `attachment; filename*=UTF-8''${encoded}`
}

function safeAttachmentContentType(value: string | null): string {
  return value && /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/i.test(value)
    ? value
    : 'application/octet-stream'
}

function statsForTasks(tasks: kanbanCli.KanbanTask[]): kanbanCli.KanbanStats {
  const by_status: Record<string, number> = {}
  const by_assignee: Record<string, number> = {}
  for (const task of tasks) {
    by_status[task.status] = (by_status[task.status] || 0) + 1
    const assignee = taskAssigneeProfile(task)
    by_assignee[assignee] = (by_assignee[assignee] || 0) + 1
  }
  return { by_status, by_assignee, total: tasks.length }
}

function assignableProfileNames(ctx: Context): Set<string> | null {
  const user = ctx.state?.user
  if (!user) return null
  if (user.role === 'super_admin') return new Set(listProfileNamesFromDisk())
  return new Set(listUserProfiles(user.id).map(profile => profile.profile_name))
}

function assigneesForUser(ctx: Context, assignees: kanbanCli.KanbanAssignee[]): kanbanCli.KanbanAssignee[] {
  const assignable = assignableProfileNames(ctx)
  if (!assignable) return assignees

  const byName = new Map<string, kanbanCli.KanbanAssignee>()
  for (const assignee of assignees) {
    const name = profileName(assignee.name)
    if (assignable.has(name)) byName.set(name, { ...assignee, name })
  }
  for (const name of [...assignable].sort()) {
    if (!byName.has(name)) byName.set(name, { name, on_disk: true, counts: null })
  }
  return [...byName.values()]
}

async function getVisibleTasksForBoard(ctx: Context, board: string, opts: {
  status?: string
  assignee?: string
  tenant?: string
  includeArchived?: boolean
} = {}): Promise<kanbanCli.KanbanTask[]> {
  if (opts.assignee && denyProfileAccess(ctx, opts.assignee)) return []
  const tasks = await kanbanCli.listTasks({
    board,
    status: opts.status,
    assignee: opts.assignee,
    tenant: opts.tenant,
    includeArchived: opts.includeArchived,
  })
  return filterTasksByVisibleProfiles(ctx, tasks)
}

function getLatestRunProfile(detail: { runs: Array<{ profile: string | null }> }): string | null {
  return [...detail.runs].reverse().find(run => run.profile)?.profile || null
}

function firstQueryValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value
}

function requestBoard(ctx: Context): string | null {
  const rawBoard = firstQueryValue(ctx.query.board as string | string[] | undefined)
  if (rawBoard !== undefined && !rawBoard.trim()) {
    ctx.status = 400
    ctx.body = { error: 'invalid board slug' }
    return null
  }
  try {
    return kanbanCli.normalizeBoardSlug(rawBoard)
  } catch {
    ctx.status = 400
    ctx.body = { error: 'invalid board slug' }
    return null
  }
}

function validSeverity(value?: string): value is 'warning' | 'error' | 'critical' {
  return value === undefined || value === 'warning' || value === 'error' || value === 'critical'
}

const MAX_LOG_TAIL_BYTES = 1_000_000
const MAX_DISPATCH_TASKS = 100
const MAX_DISPATCH_FAILURE_LIMIT = 100
const MAX_BULK_TASKS = 100

type PositiveIntegerResult = { value?: number; error?: string }
type StringResult = { value?: string; error?: string }
type BooleanResult = { value?: boolean; error?: string }
type BodyResult = { body: Record<string, unknown>; error?: string }

function optionalPositiveInteger(value: unknown, name: string, max: number): PositiveIntegerResult {
  if (value === undefined || value === null || value === '') return {}
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    return { error: `${name} must be a positive integer` }
  }
  if (value > max) {
    return { error: `${name} must be <= ${max}` }
  }
  return { value }
}

function optionalPositiveIntegerQuery(value: string | undefined, name: string, max: number): PositiveIntegerResult {
  if (value === undefined || value === '') return {}
  const numeric = Number(value)
  if (!Number.isInteger(numeric) || numeric <= 0) {
    return { error: `${name} must be a positive integer` }
  }
  if (numeric > max) {
    return { error: `${name} must be <= ${max}` }
  }
  return { value: numeric }
}

function requestBody(ctx: Context): BodyResult {
  const body = ctx.request.body
  if (body === undefined || body === null) return { body: {} }
  if (typeof body !== 'object' || Array.isArray(body)) {
    return { body: {}, error: 'request body must be an object' }
  }
  return { body: body as Record<string, unknown> }
}

function optionalString(value: unknown, name: string): StringResult {
  if (value === undefined || value === null) return {}
  if (typeof value !== 'string') return { error: `${name} must be a string` }
  return { value }
}

function optionalNullableString(value: unknown, name: string): { value?: string | null; error?: string } {
  if (value === undefined) return {}
  if (value === null) return { value: null }
  if (typeof value !== 'string') return { error: `${name} must be a string` }
  return { value }
}

function hasOwn(body: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(body, key)
}

function optionalTaskStatus(value: unknown, name: string): { value?: kanbanCli.KanbanTaskStatus; error?: string } {
  if (value === undefined || value === null) return {}
  if (value !== 'triage' && value !== 'todo' && value !== 'scheduled' && value !== 'ready' && value !== 'running' && value !== 'blocked' && value !== 'review' && value !== 'done' && value !== 'archived') {
    return { error: `${name} must be a valid kanban task status` }
  }
  return { value }
}

function requiredNonEmptyString(value: unknown, name: string): StringResult {
  if (typeof value !== 'string' || !value.trim()) return { error: `${name} is required` }
  return { value }
}

function requiredNonEmptyStringArray(value: unknown, name: string): { value?: string[]; error?: string } {
  if (!Array.isArray(value) || value.length === 0 || value.some(item => typeof item !== 'string' || !item.trim())) {
    return { error: `${name} is required` }
  }
  return { value }
}

function optionalStringArray(value: unknown, name: string): { value?: string[]; error?: string } {
  if (value === undefined || value === null) return {}
  if (!Array.isArray(value) || value.some(item => typeof item !== 'string')) {
    return { error: `${name} must be an array of strings` }
  }
  return { value: value.map(item => item.trim()).filter(Boolean) }
}

function optionalBoolean(value: unknown, name: string): BooleanResult {
  if (value === undefined || value === null) return {}
  if (typeof value !== 'boolean') return { error: `${name} must be boolean` }
  return { value }
}

function optionalInteger(value: unknown, name: string): PositiveIntegerResult {
  if (value === undefined || value === null || value === '') return {}
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    return { error: `${name} must be an integer` }
  }
  return { value }
}

function rejectBadRequest(ctx: Context, error?: string): boolean {
  if (!error) return false
  ctx.status = 400
  ctx.body = { error }
  return true
}

export async function listBoards(ctx: Context) {
  const includeArchived = firstQueryValue(ctx.query.includeArchived as string | string[] | undefined) === 'true'
  try {
    const boards = await kanbanCli.listBoards({ includeArchived })
    ctx.body = { boards }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

export async function createBoard(ctx: Context) {
  const bodyResult = requestBody(ctx)
  if (rejectBadRequest(ctx, bodyResult.error)) return
  const body = bodyResult.body
  const slug = requiredNonEmptyString(body.slug, 'slug')
  const name = optionalString(body.name, 'name')
  const description = optionalString(body.description, 'description')
  const icon = optionalString(body.icon, 'icon')
  const color = optionalString(body.color, 'color')
  const switchCurrent = optionalBoolean(body.switchCurrent, 'switchCurrent')
  // HERMES_CUSTOM[v020] BEGIN: board project scope
  const project = optionalString(body.project, 'project')
  const defaultWorkdir = optionalString(body.defaultWorkdir, 'defaultWorkdir')
  // HERMES_CUSTOM[v020] END
  if (rejectBadRequest(ctx, slug.error || name.error || description.error || icon.error || color.error || switchCurrent.error || project.error || defaultWorkdir.error)) return
  try {
    const board = await kanbanCli.createBoard({
      slug: slug.value!,
      name: name.value,
      description: description.value,
      icon: icon.value,
      color: color.value,
      switchCurrent: switchCurrent.value,
      // HERMES_CUSTOM[v020] BEGIN
      project: project.value,
      defaultWorkdir: defaultWorkdir.value,
      // HERMES_CUSTOM[v020] END
    })
    ctx.body = { board }
  } catch (err: any) {
    ctx.status = err.message?.includes('Invalid kanban board slug') ? 400 : 500
    ctx.body = { error: err.message }
  }
}

export async function archiveBoard(ctx: Context) {
  const slug = ctx.params.slug
  if (!slug?.trim()) {
    ctx.status = 400
    ctx.body = { error: 'slug is required' }
    return
  }
  try {
    await kanbanCli.archiveBoard(slug)
    ctx.body = { ok: true }
  } catch (err: any) {
    ctx.status = err.message?.includes('default') || err.message?.includes('Invalid kanban board slug') ? 400 : 500
    ctx.body = { error: err.message }
  }
}

export async function capabilities(ctx: Context) {
  try {
    const capabilities = await kanbanCli.getCapabilities()
    ctx.body = { capabilities }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

export async function list(ctx: Context) {
  const status = firstQueryValue(ctx.query.status as string | string[] | undefined)
  const assignee = firstQueryValue(ctx.query.assignee as string | string[] | undefined)
  const tenant = firstQueryValue(ctx.query.tenant as string | string[] | undefined)
  const includeArchived = firstQueryValue(ctx.query.includeArchived as string | string[] | undefined) === 'true'
  const board = requestBoard(ctx)
  if (!board) return
  try {
    const tasks = await getVisibleTasksForBoard(ctx, board, { status, assignee, tenant, includeArchived })
    if (ctx.status === 403) return
    ctx.body = { tasks }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

export async function get(ctx: Context) {
  const board = requestBoard(ctx)
  if (!board) return
  try {
    const detail = await getTaskResilient(board, ctx.params.id)
    if (!detail) {
      ctx.status = 404
      ctx.body = { error: 'Task not found' }
      return
    }
    // overlay[regress-2026-10-17]：详情读侧不套「认领白名单」——该围栏本意是防
    // agent 认领他人任务；聚合看板列表本就不按可见 profile 过滤，读侧再拦会表现为
    // 「看得到卡、点开 404」。写操作仍由 authorizeTaskIds/denyProfileAccess 把守。
    if (ctx.state?.user?.role !== 'admin' && ctx.state?.user?.role !== 'super_admin'
      && !filterTasksByVisibleProfiles(ctx, [detail.task]).length) {
      ctx.status = 404
      ctx.body = { error: 'Task not found' }
      return
    }

    // For terminal tasks, find related session from the worker's profile DB.
    // Archived tasks can still carry the worker result/session users need to inspect.
    if ((detail.task.status === 'done' || detail.task.status === 'archived') && detail.runs.length > 0) {
      const profile = getLatestRunProfile(detail)
      if (profile) {
        try {
          const exactSessionId = await findLatestExactSessionIdWithProfile(detail.task.id, profile)
          if (exactSessionId) {
            const sessionDetail = await getExactSessionDetailFromDbWithProfile(exactSessionId, profile)
            if (sessionDetail) {
              ;(detail as any).session = {
                id: exactSessionId,
                title: sessionDetail.title,
                source: sessionDetail.source,
                model: sessionDetail.model,
                started_at: sessionDetail.started_at,
                ended_at: sessionDetail.ended_at,
                messages: sessionDetail.messages,
              }
            }
          } else {
            const results = await searchSessionSummariesWithProfile(detail.task.id, profile, undefined, 5)
            if (results.length > 0) {
              const sessionId = results[0].id
              const sessionDetail = await getSessionDetailFromDbWithProfile(sessionId, profile)
              if (sessionDetail) {
                ;(detail as any).session = {
                  id: sessionId,
                  title: sessionDetail.title,
                  source: sessionDetail.source,
                  model: sessionDetail.model,
                  started_at: sessionDetail.started_at,
                  ended_at: sessionDetail.ended_at,
                  messages: sessionDetail.messages,
                }
              }
            }
          }
        } catch {
          // Session lookup is best-effort, don't fail the whole request
        }
      }
    }

    ctx.body = detail
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

export async function create(ctx: Context) {
  const bodyResult = requestBody(ctx)
  if (rejectBadRequest(ctx, bodyResult.error)) return
  const payload = bodyResult.body
  const title = requiredNonEmptyString(payload.title, 'title')
  const body = optionalString(payload.body, 'body')
  const assignee = optionalString(payload.assignee, 'assignee')
  const priority = optionalInteger(payload.priority, 'priority')
  const tenant = optionalString(payload.tenant, 'tenant')
  const project = optionalString(payload.project, 'project')
  const workspace = optionalString(payload.workspace, 'workspace')
  const branch = optionalString(payload.branch, 'branch')
  const triage = optionalBoolean(payload.triage, 'triage')
  const skills = optionalStringArray(payload.skills, 'skills')
  // Capability pool Task 8：能力需求标签（dispatch readiness，非 worker 强载）。
  const requiredCapabilities = optionalStringArray(payload.requiredCapabilities, 'requiredCapabilities')
  const maxRuntime = optionalString(payload.maxRuntime, 'maxRuntime')
  const maxRetries = optionalPositiveInteger(payload.maxRetries, 'maxRetries', 100)
  const goalMode = optionalBoolean(payload.goalMode, 'goalMode')
  const goalMaxTurns = optionalPositiveInteger(payload.goalMaxTurns, 'goalMaxTurns', 100)
  // HERMES_CUSTOM[v020] BEGIN: model/provider/reasoning pins
  const model = optionalString(payload.model, 'model')
  const provider = optionalString(payload.provider, 'provider')
  const reasoning = optionalString(payload.reasoning, 'reasoning')
  // HERMES_CUSTOM[v020] END
  if (rejectBadRequest(ctx, title.error || body.error || assignee.error || priority.error || tenant.error || project.error || workspace.error || branch.error || triage.error || skills.error || requiredCapabilities.error || maxRuntime.error || maxRetries.error || goalMode.error || goalMaxTurns.error || model.error || provider.error || reasoning.error)) return
  const targetAssignee = assignee.value || requestedProfile(ctx) || undefined
  if (targetAssignee && denyProfileAccess(ctx, targetAssignee)) return
  const board = requestBoard(ctx)
  if (!board) return
  try {
    const task = await kanbanCli.createTask(title.value!, {
      board,
      body: body.value,
      assignee: targetAssignee,
      priority: priority.value,
      tenant: tenant.value,
      project: project.value,
      workspace: workspace.value,
      branch: branch.value,
      triage: triage.value,
      skills: skills.value,
      requiredCapabilities: requiredCapabilities.value,
      maxRuntime: maxRuntime.value,
      maxRetries: maxRetries.value,
      goalMode: goalMode.value,
      goalMaxTurns: goalMaxTurns.value,
      // HERMES_CUSTOM[v020] BEGIN
      model: model.value,
      provider: provider.value,
      reasoning: reasoning.value,
      // HERMES_CUSTOM[v020] END
    })
    ctx.body = { task }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

export async function complete(ctx: Context) {
  const bodyResult = requestBody(ctx)
  if (rejectBadRequest(ctx, bodyResult.error)) return
  const payload = bodyResult.body
  const taskIds = requiredNonEmptyStringArray(payload.task_ids, 'task_ids')
  const summary = optionalString(payload.summary, 'summary')
  const expectedVersion = optionalInteger(payload.expectedVersion, 'expectedVersion')
  if (rejectBadRequest(ctx, taskIds.error || summary.error || expectedVersion.error)) return
  const board = requestBoard(ctx)
  if (!board) return
  try {
    if (!await authorizeTaskIds(
      ctx,
      board,
      taskIds.value!,
      new Set<kanbanCli.KanbanTaskStatus>(['running', 'ready', 'blocked', 'review']),
      'complete',
    )) return
    await kanbanCli.completeTasks(taskIds.value!, summary.value, {
      board, operatorOverride: true,
      ...(expectedVersion.value != null ? { expectedVersion: expectedVersion.value } : {}),
    })
    ctx.body = { ok: true }
  } catch (err: any) {
    // HERMES_CUSTOM[aipaydev] BEGIN
    if (/version conflict/i.test(String(err?.message || ''))) {
      // 批二：乐观锁拒绝——409 version_conflict（CLI 文本带 current/expected）。
      ctx.status = 409
      ctx.body = { error: String(err?.message || ''), code: 'version_conflict' }
      return
    }
    if (err?.kanbanBlocked) {
      ctx.status = 422
      ctx.body = { error: err.message, code: 'completion_blocked',
        hint: /result\/summary/.test(err.message) ? 'fill result/summary then complete' : 'resolve blockers then complete' }
      return
    }
    // HERMES_CUSTOM[aipaydev] END
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

export async function block(ctx: Context) {
  const bodyResult = requestBody(ctx)
  if (rejectBadRequest(ctx, bodyResult.error)) return
  const reason = requiredNonEmptyString(bodyResult.body.reason, 'reason')
  if (rejectBadRequest(ctx, reason.error)) return
  const expectedVersion = optionalInteger((bodyResult.body as any).expectedVersion, 'expectedVersion')
  if (rejectBadRequest(ctx, expectedVersion.error)) return
  const board = requestBoard(ctx)
  if (!board) return
  try {
    if (!await authorizeTaskIds(
      ctx,
      board,
      [ctx.params.id],
      new Set<kanbanCli.KanbanTaskStatus>(['running', 'ready']),
      'block',
    )) return
    await kanbanCli.blockTask(ctx.params.id, reason.value!, {
      board,
      ...(expectedVersion.value != null ? { expectedVersion: expectedVersion.value } : {}),
    })
    ctx.body = { ok: true }
  } catch (err: any) {
    if (/version conflict/i.test(String(err?.message || ''))) {
      ctx.status = 409
      ctx.body = { error: String(err?.message || ''), code: 'version_conflict' }
      return
    }
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

export async function reopenReview(ctx: Context) {
  const bodyResult = requestBody(ctx)
  const taskIds = requiredNonEmptyStringArray(bodyResult.body.task_ids, 'task_ids')
  const reason = optionalString(bodyResult.body.reason, 'reason')
  if (rejectBadRequest(ctx, taskIds.error || reason.error)) return
  const board = requestBoard(ctx)
  if (!board) return
  try {
    if (!await authorizeTaskIds(
      ctx,
      board,
      taskIds.value!,
      new Set<kanbanCli.KanbanTaskStatus>(['review']),
      'reopen review',
    )) return
    await kanbanCli.reopenReview(taskIds.value!, reason.value ?? undefined, { board })
    ctx.body = { ok: true }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

export async function unblock(ctx: Context) {
  const bodyResult = requestBody(ctx)
  if (rejectBadRequest(ctx, bodyResult.error)) return
  const taskIds = requiredNonEmptyStringArray(bodyResult.body.task_ids, 'task_ids')
  if (rejectBadRequest(ctx, taskIds.error)) return
  const board = requestBoard(ctx)
  if (!board) return
  try {
    if (!await authorizeTaskIds(
      ctx,
      board,
      taskIds.value!,
      new Set<kanbanCli.KanbanTaskStatus>(['blocked', 'scheduled']),
      'unblock',
    )) return
    await kanbanCli.unblockTasks(taskIds.value!, { board })
    ctx.body = { ok: true }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

export async function assign(ctx: Context) {
  const bodyResult = requestBody(ctx)
  if (rejectBadRequest(ctx, bodyResult.error)) return
  const profile = requiredNonEmptyString(bodyResult.body.profile, 'profile')
  if (rejectBadRequest(ctx, profile.error)) return
  if (denyProfileAccess(ctx, profile.value)) return
  const board = requestBoard(ctx)
  if (!board) return
  try {
    if (!await authorizeTaskIds(ctx, board, [ctx.params.id])) return
    await kanbanCli.assignTask(ctx.params.id, profile.value!, { board })
    ctx.body = { ok: true }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

export async function addComment(ctx: Context) {
  const bodyResult = requestBody(ctx)
  if (rejectBadRequest(ctx, bodyResult.error)) return
  const bodyPayload = bodyResult.body
  const body = requiredNonEmptyString(bodyPayload.body, 'body')
  const author = optionalString(bodyPayload.author, 'author')
  if (rejectBadRequest(ctx, body.error || author.error)) return
  const board = requestBoard(ctx)
  if (!board) return
  try {
    if (!await authorizeTaskIds(ctx, board, [ctx.params.id])) return
    ctx.body = await kanbanCli.addComment(ctx.params.id, body.value!, { board, author: author.value })
    // HERMES_CUSTOM[MentionBus] BEGIN
    // R6 @mention 总线（multica comment.go:3100）：评论入库后解析 [@agent]/
    // @squad → 为 agent enqueue run 并落系统行留痕（为何触发/为何不跑可审计）。
    // best-effort：总线失败不影响评论入库。
    try {
      const { runMentionBus } = await import('../../../custom/controllers/hermes/mention-bus')
      const { getCommandPost } = await import('../../../custom/services/hermes/command-post')
      const roster = (await getCommandPost()?.teams?.list?.()) ?? []
      await runMentionBus(ctx.params.id, body.value!, {
        isKnownAgent: (name) => roster.some((a: { name?: string }) => String(a.name ?? '').toLowerCase() === name.toLowerCase()),
        isRuntimeHealthy: () => true,
        appendSystemComment: async (taskId, text) => {
          await kanbanCli.addComment(taskId, text, { board, author: 'mention-bus' })
        },
      })
    } catch { /* mention-bus 失败不阻断评论入库 */ }
    // HERMES_CUSTOM[MentionBus] END
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

export async function linkTasks(ctx: Context) {
  const bodyResult = requestBody(ctx)
  if (rejectBadRequest(ctx, bodyResult.error)) return
  const parentId = requiredNonEmptyString(bodyResult.body.parent_id, 'parent_id')
  const childId = requiredNonEmptyString(bodyResult.body.child_id, 'child_id')
  if (rejectBadRequest(ctx, parentId.error || childId.error)) return
  const board = requestBoard(ctx)
  if (!board) return
  try {
    if (!await authorizeTaskIds(ctx, board, [parentId.value!, childId.value!])) return
    ctx.body = await kanbanCli.linkTasks(parentId.value!.trim(), childId.value!.trim(), { board })
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

export async function unlinkTasks(ctx: Context) {
  const parentId = requiredNonEmptyString(firstQueryValue(ctx.query.parent_id as string | string[] | undefined), 'parent_id')
  const childId = requiredNonEmptyString(firstQueryValue(ctx.query.child_id as string | string[] | undefined), 'child_id')
  if (rejectBadRequest(ctx, parentId.error || childId.error)) return
  const board = requestBoard(ctx)
  if (!board) return
  try {
    if (!await authorizeTaskIds(ctx, board, [parentId.value!, childId.value!])) return
    ctx.body = await kanbanCli.unlinkTasks(parentId.value!.trim(), childId.value!.trim(), { board })
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

export async function bulkUpdateTasks(ctx: Context) {
  const bodyResult = requestBody(ctx)
  if (rejectBadRequest(ctx, bodyResult.error)) return
  const body = bodyResult.body
  const ids = requiredNonEmptyStringArray(body.ids, 'ids')
  const status = optionalTaskStatus(body.status, 'status')
  const assignee = optionalNullableString(body.assignee, 'assignee')
  const archive = optionalBoolean(body.archive, 'archive')
  const summary = optionalString(body.summary, 'summary')
  const reason = optionalString(body.reason, 'reason')
  if (rejectBadRequest(ctx, ids.error || status.error || assignee.error || archive.error || summary.error || reason.error)) return
  if (assignee.value && denyProfileAccess(ctx, assignee.value)) return
  if (!archive.value && status.value === undefined && !hasOwn(body, 'assignee')) {
    ctx.status = 400
    ctx.body = { error: 'at least one bulk action is required' }
    return
  }
  if (ids.value!.length > MAX_BULK_TASKS) {
    ctx.status = 400
    ctx.body = { error: `ids must contain <= ${MAX_BULK_TASKS} tasks` }
    return
  }
  if (archive.value && status.value !== undefined) {
    ctx.status = 400
    ctx.body = { error: 'archive cannot be combined with status' }
    return
  }
  const board = requestBoard(ctx)
  if (!board) return
  try {
    const allowedStatuses = status.value === 'done'
      ? new Set<kanbanCli.KanbanTaskStatus>(['running', 'ready', 'blocked', 'review'])
      : status.value === 'blocked'
        ? new Set<kanbanCli.KanbanTaskStatus>(['running', 'ready'])
        : status.value === 'ready'
          ? new Set<kanbanCli.KanbanTaskStatus>(['blocked', 'scheduled'])
          : undefined
    if (!await authorizeTaskIds(ctx, board, ids.value!, allowedStatuses, `set status to "${status.value}"`)) return
    ctx.body = await kanbanCli.bulkUpdateTasks({
      board,
      ids: ids.value!.map(id => id.trim()),
      status: status.value,
      assignee: assignee.value,
      archive: archive.value,
      summary: summary.value,
      reason: reason.value,
      operatorOverride: true,
    })
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

export async function taskLog(ctx: Context) {
  const board = requestBoard(ctx)
  if (!board) return
  const tailRaw = firstQueryValue(ctx.query.tail as string | string[] | undefined)
  const tail = optionalPositiveIntegerQuery(tailRaw, 'tail', MAX_LOG_TAIL_BYTES)
  if (rejectBadRequest(ctx, tail.error)) return
  try {
    if (!await authorizeTaskIds(ctx, board, [ctx.params.id])) return
    const readBoard = await resolveSubresourceBoard(board, ctx.params.id)
    ctx.body = await kanbanCli.getTaskLog(ctx.params.id, { board: readBoard, tail: tail.value })
  } catch (err: any) {
    ctx.status = err.message?.includes('not found') ? 404 : 500
    ctx.body = { error: err.message }
  }
}

export async function diagnostics(ctx: Context) {
  const board = requestBoard(ctx)
  if (!board) return
  const task = firstQueryValue(ctx.query.task as string | string[] | undefined)
  const severity = firstQueryValue(ctx.query.severity as string | string[] | undefined)
  if (!validSeverity(severity)) {
    ctx.status = 400
    ctx.body = { error: 'severity must be warning, error, or critical' }
    return
  }
  try {
    if (task && !await authorizeTaskIds(ctx, board, [task])) return
    const diagnostics = await kanbanCli.getDiagnostics({ board, task, severity })
    if (!task && visibleProfileSet(ctx)) {
      const visibleTaskIds = new Set(
        (await getVisibleTasksForBoard(ctx, board, { includeArchived: true })).map(item => item.id),
      )
      ctx.body = {
        diagnostics: diagnostics.filter((item: any) => visibleTaskIds.has(String(item?.task_id || ''))),
      }
      return
    }
    ctx.body = { diagnostics }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

export async function reclaim(ctx: Context) {
  const bodyResult = requestBody(ctx)
  if (rejectBadRequest(ctx, bodyResult.error)) return
  const body = bodyResult.body
  const reason = optionalString(body.reason, 'reason')
  if (rejectBadRequest(ctx, reason.error)) return
  const board = requestBoard(ctx)
  if (!board) return
  try {
    if (!await authorizeTaskIds(ctx, board, [ctx.params.id])) return
    ctx.body = await kanbanCli.reclaimTask(ctx.params.id, { board, reason: reason.value })
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

export async function reassign(ctx: Context) {
  const bodyResult = requestBody(ctx)
  if (rejectBadRequest(ctx, bodyResult.error)) return
  const body = bodyResult.body
  const profile = requiredNonEmptyString(body.profile, 'profile')
  const reclaim = optionalBoolean(body.reclaim, 'reclaim')
  const reason = optionalString(body.reason, 'reason')
  if (rejectBadRequest(ctx, profile.error || reclaim.error || reason.error)) return
  if (denyProfileAccess(ctx, profile.value)) return
  const board = requestBoard(ctx)
  if (!board) return
  try {
    if (!await authorizeTaskIds(ctx, board, [ctx.params.id])) return
    ctx.body = await kanbanCli.reassignTask(ctx.params.id, profile.value!, { board, reclaim: reclaim.value, reason: reason.value })
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

export async function specify(ctx: Context) {
  const bodyResult = requestBody(ctx)
  if (rejectBadRequest(ctx, bodyResult.error)) return
  const body = bodyResult.body
  const author = optionalString(body.author, 'author')
  if (rejectBadRequest(ctx, author.error)) return
  const board = requestBoard(ctx)
  if (!board) return
  try {
    if (!await authorizeTaskIds(ctx, board, [ctx.params.id])) return
    const results = await kanbanCli.specifyTask(ctx.params.id, { board, author: author.value })
    ctx.body = { results }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

export async function dispatch(ctx: Context) {
  const bodyResult = requestBody(ctx)
  if (rejectBadRequest(ctx, bodyResult.error)) return
  const body = bodyResult.body
  const dryRun = optionalBoolean(body.dryRun, 'dryRun')
  const max = optionalPositiveInteger(body.max, 'max', MAX_DISPATCH_TASKS)
  const failureLimit = optionalPositiveInteger(body.failureLimit, 'failureLimit', MAX_DISPATCH_FAILURE_LIMIT)
  if (rejectBadRequest(ctx, dryRun.error || max.error || failureLimit.error)) return
  const board = requestBoard(ctx)
  if (!board) return
  if (visibleProfileSet(ctx)) {
    ctx.status = 403
    ctx.body = { error: 'Only super administrators can dispatch an entire kanban board' }
    return
  }
  try {
    const result = await kanbanCli.dispatch({ board, dryRun: dryRun.value, max: max.value, failureLimit: failureLimit.value })
    ctx.body = { result }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

export async function stats(ctx: Context) {
  const board = requestBoard(ctx)
  if (!board) return
  try {
    const visible = visibleProfileSet(ctx)
    const stats = visible
      ? statsForTasks(await getVisibleTasksForBoard(ctx, board, { includeArchived: true }))
      : await kanbanCli.getStats({ board })
    ctx.body = { stats }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

export async function assignees(ctx: Context) {
  const board = requestBoard(ctx)
  if (!board) return
  try {
    const assignees = assigneesForUser(ctx, await kanbanCli.getAssignees({ board }))
    ctx.body = { assignees }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

export async function listAttachments(ctx: Context) {
  const board = requestBoard(ctx)
  if (!board) return
  try {
    if (!await getAuthorizedTask(ctx, board, ctx.params.id)) return
    const readBoard = await resolveSubresourceBoard(board, ctx.params.id)
    const attachments = await kanbanCli.listAttachments(ctx.params.id, { board: readBoard })
    ctx.body = {
      attachments: attachments.map(attachment => ({
        id: attachment.id,
        filename: attachment.filename,
        content_type: attachment.content_type,
        size: attachment.size,
        uploaded_by: attachment.uploaded_by,
        created_at: attachment.created_at,
      })),
    }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

export async function readAttachment(ctx: Context) {
  const board = requestBoard(ctx)
  if (!board) return
  const attachmentId = Number(ctx.params.attachmentId)
  if (!Number.isSafeInteger(attachmentId) || attachmentId <= 0) {
    ctx.status = 400
    ctx.body = { error: 'invalid attachment id' }
    return
  }
  try {
    const detail = await getAuthorizedTask(ctx, board, ctx.params.id)
    if (!detail) return
    const readBoard = await resolveSubresourceBoard(board, detail.task.id)
    const attachments = await kanbanCli.listAttachments(detail.task.id, { board: readBoard })
    const attachment = attachments.find(item => item.id === attachmentId)
    if (!attachment) {
      ctx.status = 404
      ctx.body = { error: 'Attachment not found' }
      return
    }
    const storedPath = resolve(attachment.stored_path)
    const allowedRoot = join(attachmentRoot(board), detail.task.id)
    if (!await isRealPathWithin(storedPath, allowedRoot)) {
      ctx.status = 403
      ctx.body = { error: 'Attachment path is outside the task attachment directory' }
      return
    }
    ctx.type = safeAttachmentContentType(attachment.content_type)
    ctx.set('Content-Disposition', contentDispositionFilename(attachment.filename))
    ctx.set('Cache-Control', 'private, no-store')
    ctx.set('X-Content-Type-Options', 'nosniff')
    ctx.body = await readFile(storedPath)
  } catch (err: any) {
    if (err.code === 'ENOENT') {
      ctx.status = 404
      ctx.body = { error: 'Attachment file not found' }
    } else {
      ctx.status = 500
      ctx.body = { error: err.message }
    }
  }
}

export async function readArtifact(ctx: Context) {
  const filePath = ctx.query.path as string | undefined
  const taskId = ctx.query.task_id as string | undefined
  if (!filePath || !taskId) {
    ctx.status = 400
    ctx.body = { error: 'path and task_id are required' }
    return
  }
  const board = requestBoard(ctx)
  if (!board) return
  try {
    const detail = await getAuthorizedTask(ctx, board, taskId)
    if (!detail) return
    const workspacePath = detail.task.workspace_path
    if (!workspacePath) {
      ctx.status = 404
      ctx.body = { error: 'Task workspace is not available' }
      return
    }
    const resolved = resolve(filePath)
    if (!await isRealPathWithin(resolved, resolve(workspacePath))) {
      ctx.status = 403
      ctx.body = { error: 'Path must be within the task workspace' }
      return
    }
    const data = await readFile(resolved, 'utf-8')
    ctx.body = { content: data, path: filePath }
  } catch (err: any) {
    if (err.code === 'ENOENT') {
      ctx.status = 404
      ctx.body = { error: 'File not found' }
    } else {
      ctx.status = 500
      ctx.body = { error: err.message }
    }
  }
}

interface WorkspaceFileEntry { name: string; isDir: boolean; size: number; modified: number; children?: WorkspaceFileEntry[] }
async function readDirTree(dir: string, depth: number): Promise<WorkspaceFileEntry[]> {
  if (depth <= 0) return []; let names: string[]; try { names = await readdir(dir) } catch { return [] }
  return Promise.all(names.map(async (name) => {
    const full = join(dir, name); let st: Awaited<ReturnType<typeof stat>>; try { st = await stat(full) } catch { return { name, isDir: false, size: 0, modified: 0 } }
    const entry: WorkspaceFileEntry = { name, isDir: st.isDirectory(), size: st.size, modified: st.mtimeMs }
    if (entry.isDir && depth > 1) entry.children = await readDirTree(full, depth - 1); return entry
  }))
}
export async function listWorkspaceFiles(ctx: Context) {
  const taskId = ctx.query.task_id as string | undefined; const board = (ctx.query.board as string | undefined) || 'default'; const sub = (ctx.query.path as string | undefined) ?? ''; const depthRaw = parseInt(ctx.query.depth as string, 10); const depth = Number.isFinite(depthRaw) ? Math.min(Math.max(depthRaw, 1), 4) : 2
  if (!taskId) { ctx.status = 400; ctx.body = { error: 'task_id is required' }; return }
  const detail = await kanbanCli.getTask(taskId, { board }); const wsPath = detail?.task?.workspace_path; if (!wsPath) { ctx.body = { path: '', entries: [] }; return }
  // HERMES_CUSTOM[TaskWorkspaceAllowlist] BEGIN: 预热任务 workspace 缓存
  await primeTaskWorkspaceCache()
  // HERMES_CUSTOM[TaskWorkspaceAllowlist] END
  const kanbanHome = resolve(homedir(), '.hermes', 'kanban'); const workspacesRoot = board === 'default' ? resolve(kanbanHome, 'workspaces') : resolve(kanbanHome, 'boards', board, 'workspaces')
  // wsPath 可能是绝对路径（系统级任务 workspace 在 ~/.hermes 外），也可能是相对 workspacesRoot 的路径
  const root = isAbsolute(wsPath) ? resolve(normalize(wsPath)) : resolve(workspacesRoot, normalize(wsPath))
  // HERMES_CUSTOM[TaskWorkspaceAllowlist] BEGIN: 越界时放行已知任务 workspace_path
  if (!isPathWithin(root, workspacesRoot) && !isWithinKnownTaskWorkspace(root)) { ctx.status = 403; ctx.body = { error: 'workspace path out of sandbox' }; return }
  // HERMES_CUSTOM[TaskWorkspaceAllowlist] END
  const target = sub ? resolve(root, normalize(sub)) : root; if (!isPathWithin(target, root)) { ctx.status = 403; ctx.body = { error: 'sub path out of task workspace' }; return }
  try { const entries = await readDirTree(target, depth); ctx.body = { path: sub, entries } } catch (err: any) { ctx.status = 500; ctx.body = { error: err.message } }
}
export async function listTimeline(ctx: Context) {
  const limitRaw = parseInt(ctx.query.limit as string, 10); const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 500) : 100; const since = parseInt(ctx.query.since as string, 10); const sinceTs = Number.isFinite(since) ? since : 0
  const allTasks = await kanbanCli.listTasks({}); const items: Array<Record<string, unknown>> = []
  await Promise.all(allTasks.map(async (t) => { const detail = await kanbanCli.getTask(t.id); if (!detail) return; const archived = detail.task.status === 'archived'; for (const e of detail.events ?? []) items.push({ source: 'event', id: 'evt-' + e.id, taskId: t.id, taskTitle: t.title, taskArchived: archived, ts: e.created_at, kind: e.kind, payload: e.payload }); for (const c of detail.comments ?? []) items.push({ source: 'comment', id: 'cmt-' + c.id, taskId: t.id, taskTitle: t.title, taskArchived: archived, ts: c.created_at, author: c.author, body: c.body }) }))
  const filtered = items.filter(x => (x.ts as number) >= sinceTs).sort((a, b) => (b.ts as number) - (a.ts as number)).slice(0, limit); ctx.body = { items: filtered, total: filtered.length }
}
export async function searchSessions(ctx: Context) {
  const { task_id, profile, q } = ctx.query as {
    task_id?: string
    profile?: string
    q?: string
  }
  if (!task_id || !profile) {
    ctx.status = 400
    ctx.body = { error: 'task_id and profile are required' }
    return
  }
  if (denyProfileAccess(ctx, profile)) return
  try {
    if (!q) {
      const exactSessionId = await findLatestExactSessionIdWithProfile(task_id, profile)
      if (exactSessionId) {
        const sessionDetail = await getExactSessionDetailFromDbWithProfile(exactSessionId, profile)
        if (sessionDetail) {
          ctx.body = {
            results: [{
              id: exactSessionId,
              source: sessionDetail.source,
              title: sessionDetail.title,
              preview: sessionDetail.preview,
              model: sessionDetail.model,
              started_at: sessionDetail.started_at,
              ended_at: sessionDetail.ended_at,
              last_active: sessionDetail.last_active,
              message_count: sessionDetail.message_count,
              tool_call_count: sessionDetail.tool_call_count,
              input_tokens: sessionDetail.input_tokens,
              output_tokens: sessionDetail.output_tokens,
              cache_read_tokens: sessionDetail.cache_read_tokens,
              cache_write_tokens: sessionDetail.cache_write_tokens,
              reasoning_tokens: sessionDetail.reasoning_tokens,
              billing_provider: sessionDetail.billing_provider,
              estimated_cost_usd: sessionDetail.estimated_cost_usd,
              actual_cost_usd: sessionDetail.actual_cost_usd,
              cost_status: sessionDetail.cost_status,
              matched_message_id: null,
              snippet: sessionDetail.preview,
              rank: 0,
            }],
          }
          return
        }
      }
    }

    const searchQuery = q || task_id
    const results = await searchSessionSummariesWithProfile(searchQuery, profile, undefined, 10)
    ctx.body = { results }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

// ─── Task lifecycle（overlay 补充：delete/patch/decompose）─────────
// 补丁 770（2026-11-13 超级智能体吸收批一）：三写入口与 complete/block 同权——
// board 统一走 requestBoard（非法 400），副作用前过 authorizeTaskIds（隐藏
// profile 404 且零副作用）；super_admin 无 profile 限制时沿用快路径，不额外预读。

export async function deleteTask(ctx: Context) {
  try {
    const board = requestBoard(ctx)
    if (!board) return
    if (!await authorizeTaskIds(ctx, board, [ctx.params.id], undefined, 'delete')) return
    await kanbanCli.deleteTask(ctx.params.id, { board })
    ctx.body = { ok: true }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

export async function patchTask(ctx: Context) {
  try {
    const board = requestBoard(ctx)
    if (!board) return
    if (!await authorizeTaskIds(ctx, board, [ctx.params.id], undefined, 'patch')) return
    const body = ctx.request.body as any
    const task = await kanbanCli.patchTask(ctx.params.id, { ...body, board })
    ctx.body = { task }
  } catch (err: any) {
    // HERMES_CUSTOM[v713]: CLI 状态机拒绝（"cannot X for Y"/"is not in ..."）是业务
    // 规则拒绝而非服务器错误——回 409 让前端可区分（此前一律 500：走查实录
    // triage→review 直转被状态机拒时表象为服务端故障）。
    const msg = String(err?.message || '')
    if (/version conflict/i.test(msg)) {
      // 批二：乐观锁拒绝——CLI 文本携带 current/expected，交前端引导重读。
      ctx.status = 409
      ctx.body = { error: msg, code: 'version_conflict' }
      return
    }
    if (/\bcannot\b.*\bfor\b|\bis not in\b|cannot be set manually|entered by a worker claim|BLOCKED_BY_POLICY/i.test(msg)) {
      ctx.status = 409
      ctx.body = { error: msg, code: 'state_transition_rejected' }
      return
    }
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

export async function decomposeTask(ctx: Context) {
  try {
    const board = requestBoard(ctx)
    if (!board) return
    if (!await authorizeTaskIds(ctx, board, [ctx.params.id], undefined, 'decompose')) return
    const body = (ctx.request.body as any) || {}
    const result = await kanbanCli.decomposeTask(ctx.params.id, { board, author: body.author })
    ctx.body = { result }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

// ─── Orchestration ──────────────────────────────────────────────

import { readConfigYaml, writeConfigYaml } from '../services/profiles/config'

export async function getOrchestration(ctx: Context) {
  try {
    const config = await readConfigYaml()
    const kanban = config.kanban || {}
    const explicitOrch = kanban.orchestrator_profile || null
    const explicitDefault = kanban.default_assignee || null
    const autoDecompose = kanban.auto_decompose !== false // default true
    const autoPromoteChildren = kanban.auto_promote_children === true // default false

    // Resolve fallbacks
    const profiles = listProfileNamesFromDisk()
    const activeProfile = config.profile?.default || 'default'
    const resolvedOrch = explicitOrch || activeProfile
    const resolvedDefault = explicitDefault || activeProfile

    ctx.body = {
      orchestrator_profile: explicitOrch,
      default_assignee: explicitDefault,
      auto_decompose: autoDecompose,
      auto_promote_children: autoPromoteChildren,
      resolved_orchestrator_profile: resolvedOrch,
      resolved_default_assignee: resolvedDefault,
      active_profile: activeProfile,
      profiles,
    }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

export async function setOrchestration(ctx: Context) {
  const bodyResult = requestBody(ctx)
  if (rejectBadRequest(ctx, bodyResult.error)) return
  const body = bodyResult.body
  try {
    const config = await readConfigYaml()
    if (!config.kanban) config.kanban = {}
    if ('orchestrator_profile' in body) config.kanban.orchestrator_profile = body.orchestrator_profile || null
    if ('default_assignee' in body) config.kanban.default_assignee = body.default_assignee || null
    if ('auto_decompose' in body) config.kanban.auto_decompose = !!body.auto_decompose
    if ('auto_promote_children' in body) config.kanban.auto_promote_children = !!body.auto_promote_children
    await writeConfigYaml(config)
    await getOrchestration(ctx)
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

// ─── Attachments（CLI 模型：hermes kanban attach / attach-rm）────────
//
// v0.6.35 上游已把 listAttachments/readAttachment 切到 service 层 CLI 模型
// （kanban.db 单一事实源）。此段补全 upload/remove 两个缺口：
//   upload → multipart 文件落临时盘 → hermes kanban attach
//   remove → hermes kanban attach-rm
// 不再维护 .attachments.json 旁路 meta store。

import { mkdir, writeFile, unlink } from 'fs/promises'
import { join as pathJoin, basename } from 'path'
import { tmpdir } from 'os'
import { randomUUID } from 'crypto'
import { execHermes } from '../services/runtime/process'

const execOpts = { windowsHide: true }
const BOARD_SLUG_RE_ATTACH = /^[a-z0-9][a-z0-9_-]{0,63}$/
const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024 // 25 MB（对齐 agent KANBAN_ATTACHMENT_MAX_BYTES）

function boardArgsFor(board?: string | null): string[] {
  const trimmed = (board ?? 'default').trim().toLowerCase() || 'default'
  if (!BOARD_SLUG_RE_ATTACH.test(trimmed)) throw new Error('Invalid kanban board slug')
  return ['kanban', '--board', trimmed]
}

function safeAttachmentName(filename: string): string {
  const name = basename(filename).trim()
  if (!name || name.startsWith('.')) return 'unnamed'
  // Windows 非法文件字符(: * ? " < > |)一并替换:NTFS 上 ":" 会变 ADS、
  // 其余直接 EINVAL/EPERM,writeFile 500(2026-09-22 win-x64 排查 S10)。
  return name.replace(/[\x00-\x1f\\/:*?"<>|]/g, '_').slice(0, 255)
}

interface AttachmentMeta {
  id: number
  filename: string
  content_type: string | null
  size: number
  uploaded_by: string | null
  stored_path: string
  created_at: number
}

async function runKanbanAttach(
  taskId: string,
  filePath: string,
  opts: { board?: string; name?: string; contentType?: string; author?: string },
): Promise<void> {
  const args = [...boardArgsFor(opts.board), 'attach', taskId, filePath]
  if (opts.name) args.push('--name', opts.name)
  if (opts.contentType) args.push('--content-type', opts.contentType)
  if (opts.author) args.push('--author', opts.author)
  await execHermes(args, { maxBuffer: 10 * 1024 * 1024, ...execOpts })
}

async function runKanbanAttachRm(attachmentId: number, board?: string): Promise<void> {
  const args = [...boardArgsFor(board), 'attach-rm', String(attachmentId)]
  await execHermes(args, { maxBuffer: 10 * 1024 * 1024, ...execOpts })
}

async function findAttachmentById(taskId: string, attachmentId: number, board?: string): Promise<AttachmentMeta | null> {
  const list = await kanbanCli.listAttachments(taskId, { board })
  return (list as any[]).find(a => Number(a?.id) === attachmentId) ?? null
}

async function syncAttachmentToWorkspace(taskId: string, board: string | undefined, filename: string, srcPath: string): Promise<void> {
  try {
    const detail = await kanbanCli.getTask(taskId, { board: board || 'default' })
    const wsPath = detail?.task?.workspace_path; if (!wsPath) return
    const kanbanHome = resolve(homedir(), '.hermes', 'kanban')
    const workspacesRoot = (!board || board === 'default') ? resolve(kanbanHome, 'workspaces') : resolve(kanbanHome, 'boards', board, 'workspaces')
    const root = resolve(workspacesRoot, normalize(wsPath)); if (!isPathWithin(root, workspacesRoot)) return
    await mkdir(root, { recursive: true }); await copyFile(srcPath, join(root, filename)).catch(() => {})
  } catch { }
}
async function removeAttachmentFromWorkspace(taskId: string, board: string | undefined, filename: string): Promise<void> {
  try {
    const detail = await kanbanCli.getTask(taskId, { board: board || 'default' })
    const wsPath = detail?.task?.workspace_path; if (!wsPath) return
    const kanbanHome = resolve(homedir(), '.hermes', 'kanban')
    const workspacesRoot = (!board || board === 'default') ? resolve(kanbanHome, 'workspaces') : resolve(kanbanHome, 'boards', board, 'workspaces')
    const root = resolve(workspacesRoot, normalize(wsPath)); if (!isPathWithin(root, workspacesRoot)) return
    await unlink(join(root, filename)).catch(() => {})
  } catch { }
}

export async function uploadAttachment(ctx: Context) {
  const taskId = ctx.params.id
  const board = ctx.query.board as string | undefined

  try {
    const contentType = ctx.get('content-type') || ''
    if (!contentType.startsWith('multipart/form-data')) {
      ctx.status = 400
      ctx.body = { error: 'Expected multipart/form-data' }
      return
    }

    const { parseMultipartBoundary, parseMultipartFilename, splitMultipart } = await import('../../studio/public/multipart')
    const boundaryBuf = parseMultipartBoundary(contentType)
    if (!boundaryBuf) {
      ctx.status = 400
      ctx.body = { error: 'Missing boundary' }
      return
    }

    const chunks: Buffer[] = []
    let totalSize = 0
    for await (const chunk of (ctx as any).req) {
      totalSize += chunk.length
      if (totalSize > MAX_ATTACHMENT_BYTES) {
        ctx.status = 413
        ctx.body = { error: `Attachment too large (max ${MAX_ATTACHMENT_BYTES} bytes)` }
        return
      }
      chunks.push(chunk)
    }
    const raw = Buffer.concat(chunks)
    const parts = splitMultipart(raw, boundaryBuf)

    let uploadedFile: { filename: string; data: Buffer; size: number } | null = null
    for (const part of parts) {
      const headerEnd = part.indexOf(Buffer.from('\r\n\r\n'))
      if (headerEnd === -1) continue
      const headerBuf = part.subarray(0, headerEnd)
      const header = headerBuf.toString('utf-8')
      const data = part.subarray(headerEnd + 4, part.length - 2)
      const filename = parseMultipartFilename(header)
      if (!filename) continue
      uploadedFile = { filename, data, size: data.length }
      break
    }

    if (!uploadedFile) {
      ctx.status = 400
      ctx.body = { error: 'No file uploaded' }
      return
    }

    const safeName = safeAttachmentName(uploadedFile.filename)
    const tmpPath = pathJoin(tmpdir(), `hermes-kanban-attach-${randomUUID()}-${safeName}`)
    await writeFile(tmpPath, uploadedFile.data)
    try {
      await runKanbanAttach(taskId, tmpPath, {
        board,
        name: safeName,
        author: ctx.state.user?.username || 'dashboard',
      })
    } finally {
      await unlink(tmpPath).catch(() => {})
    }

    // CLI attach 不写 HTTP 返回；回读附件列表取最新一条返回（按 id 最大）
    const list = await kanbanCli.listAttachments(taskId, { board })
    const record = (list as AttachmentMeta[]).reduce<AttachmentMeta | null>((a, b) => (a && a.id > b.id ? a : b), null)
    if (record?.stored_path) await syncAttachmentToWorkspace(taskId, board, record.filename, record.stored_path)
    ctx.body = { attachment: record ?? { id: 0, filename: safeName, content_type: null, size: uploadedFile.size, uploaded_by: ctx.state.user?.username || 'dashboard', stored_path: '', created_at: Math.floor(Date.now() / 1000) } }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

export async function removeAttachment(ctx: Context) {
  const attachmentId = Number(ctx.params.id)
  const board = ctx.query.board as string | undefined
  const taskId = (ctx.query.task_id as string | undefined) || undefined
  try {
    // CLI 模型下 attach-rm 只收 attachment id；workspace 反向清理需先按 task_id 查到记录
    if (taskId) {
      const rec = await findAttachmentById(taskId, attachmentId, board)
      if (rec) await removeAttachmentFromWorkspace(taskId, board, rec.filename)
    }
    await runKanbanAttachRm(attachmentId, board)
    ctx.body = { ok: true }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

// ─── Home channel notification subscriptions ──────────────────────

export async function homeChannels(ctx: Context) {
  try {
    const taskId = (ctx.query.task as string) || null
    const board = ctx.query.board as string | undefined
    const channels = await kanbanCli.getHomeChannels(taskId, { board })
    ctx.body = { home_channels: channels }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

export async function debugHomeChannels(ctx: Context) {
  try {
    const board = ctx.query.board as string | undefined
    const channels = await kanbanCli.getHomeChannels(null, { board })
    ctx.body = {
      home_channels: channels,
      active_profile: getActiveProfileName(),
      profile_dir: getProfileDir(getActiveProfileName()),
    }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

export async function subscribeHome(ctx: Context) {
  try {
    const taskId = ctx.params.id
    const platform = ctx.params.platform
    const board = ctx.query.board as string | undefined
    const channels = await kanbanCli.getHomeChannels(taskId, { board })
    const home = channels.find(c => c.platform === platform)
    if (!home) {
      ctx.status = 404
      ctx.body = { error: `No home channel for platform: ${platform}` }
      return
    }
    await kanbanCli.subscribeHomeChannel(taskId, platform, home.chat_id, {
      board,
      threadId: home.thread_id || undefined,
    })
    ctx.body = { ok: true, task_id: taskId }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

export async function unsubscribeHome(ctx: Context) {
  try {
    const taskId = ctx.params.id
    const platform = ctx.params.platform
    const board = ctx.query.board as string | undefined
    const channels = await kanbanCli.getHomeChannels(taskId, { board })
    const home = channels.find(c => c.platform === platform)
    if (!home) {
      ctx.status = 404
      ctx.body = { error: `No home channel for platform: ${platform}` }
      return
    }
    await kanbanCli.unsubscribeHomeChannel(taskId, platform, home.chat_id, {
      board,
      threadId: home.thread_id || undefined,
    })
    ctx.body = { ok: true, task_id: taskId }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}
// HERMES_CUSTOM[AttachUrl] BEGIN: attach-from-URL（逐跳 SSRF 守卫）
//
// Agent surface 有 kanban_attach_url（Python 工具，TS service 无法直调），且
// upstream CLI `kanban attach` 只收本地路径。此 controller 先以逐跳 SSRF 守卫
// 下载 URL 到临时文件（redirect:'manual' + 每跳 assertSafeOutboundUrl，对齐
// agent _download_url_with_cap 的 follow_redirects=False + 每跳 is_safe_url），
// 再走 CLI `hermes kanban attach` 写入 kanban.db（单一事实源）。
export async function uploadAttachmentFromUrl(ctx: Context) {
  const taskId = ctx.params.id
  const board = ctx.query.board as string | undefined
  const bodyResult = requestBody(ctx)
  if (rejectBadRequest(ctx, bodyResult.error)) return
  const body = bodyResult.body
  const url = optionalString(body, 'url')
  const filename = optionalString(body, 'filename')
  const contentType = optionalString(body, 'content_type')
  if (rejectBadRequest(ctx, url.error)) return

  try {
    const { buf, resolvedContentType, leafPathname } =
      await _downloadUrlWithCapAndSsrf(url.value!, MAX_ATTACHMENT_BYTES)

    const safeName = safeAttachmentName(filename.value || leafPathname || 'download')
    const tmpPath = pathJoin(tmpdir(), `hermes-kanban-attach-url-${randomUUID()}-${safeName}`)
    await writeFile(tmpPath, buf)
    try {
      await runKanbanAttach(taskId, tmpPath, {
        board,
        name: safeName,
        contentType: contentType.value || resolvedContentType || undefined,
        author: requestedProfile(ctx) || 'url',
      })
    } finally {
      await unlink(tmpPath).catch(() => {})
    }

    // 回读最新附件记录；同步到任务 workspace（对齐 uploadAttachment 行为）
    const list = await kanbanCli.listAttachments(taskId, { board })
    const record = (list as AttachmentMeta[]).reduce<AttachmentMeta | null>((a, b) => (a && a.id > b.id ? a : b), null)
    if (record?.stored_path) await syncAttachmentToWorkspace(taskId, board, record.filename, record.stored_path)
    ctx.body = { attachment: record }
  } catch (err: any) {
    if (err instanceof UnsafeUrlError) {
      ctx.status = 400
      ctx.body = { error: err.message }
      return
    }
    if (err instanceof AttachUrlTooLargeError) {
      ctx.status = 413
      ctx.body = { error: err.message }
      return
    }
    if (err instanceof AttachUrlFetchError) {
      ctx.status = 502
      ctx.body = { error: err.message }
      return
    }
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

// ─── attach-from-URL 内部：逐跳 SSRF 守卫下载 ──────────────────
// 对齐 agent tools/kanban_tools.py:_download_url_with_cap：每跳都过
// assertSafeOutboundUrl，手动跟 redirect Location，25MB 上限双校验。
const _MAX_ATTACH_URL_REDIRECTS = 5

class AttachUrlTooLargeError extends Error {
  constructor(msg: string) { super(msg); this.name = 'AttachUrlTooLargeError' }
}
class AttachUrlFetchError extends Error {
  constructor(msg: string) { super(msg); this.name = 'AttachUrlFetchError' }
}

async function _downloadUrlWithCapAndSsrf(
  rawUrl: string,
  maxBytes: number,
): Promise<{ buf: Buffer; resolvedContentType: string | null; leafPathname: string }> {
  let currentUrl = rawUrl
  for (let i = 0; i <= _MAX_ATTACH_URL_REDIRECTS; i++) {
    // 每跳 SSRF 守卫（含初始 URL）
    let safeOrigin: string
    try {
      safeOrigin = await assertSafeOutboundUrl(currentUrl, { allowHttp: true })
    } catch (err: unknown) {
      throw err instanceof UnsafeUrlError ? err : new UnsafeUrlError('Invalid URL')
    }
    let parsed: URL
    try {
      parsed = new URL(currentUrl)
    } catch {
      throw new UnsafeUrlError('Invalid URL')
    }
    const targetUrl = safeOrigin + parsed.pathname + parsed.search

    const resp = await fetch(targetUrl, { redirect: 'manual' })
    // 3xx：手动跟 Location（redirect:'manual' 下 status/headers 仍可读）
    if (resp.status >= 300 && resp.status < 400) {
      const location = resp.headers.get('location')
      if (!location) throw new AttachUrlFetchError(`redirect without Location header from ${currentUrl}`)
      // 相对 Location 用当前 URL 解析为绝对
      currentUrl = new URL(location, currentUrl).toString()
      continue
    }
    if (!resp.ok) {
      throw new AttachUrlFetchError(`Fetch failed: ${resp.status}`)
    }
    const contentLength = Number(resp.headers.get('content-length') || 0)
    if (contentLength > maxBytes) {
      throw new AttachUrlTooLargeError(`Attachment too large (max ${maxBytes} bytes)`)
    }
    const buf = Buffer.from(await resp.arrayBuffer())
    if (buf.length > maxBytes) {
      throw new AttachUrlTooLargeError(`Attachment too large (max ${maxBytes} bytes)`)
    }
    const resolvedContentType = (resp.headers.get('content-type') || '').split(';')[0].trim() || null
    const leafPathname = parsed.pathname.split('/').pop() || ''
    return { buf, resolvedContentType, leafPathname }
  }
  throw new AttachUrlFetchError(`too many redirects fetching ${rawUrl}`)
}
// HERMES_CUSTOM[AttachUrl] END


// HERMES_CUSTOM[v020] BEGIN: estimate / projects / board project controllers

/** POST /api/hermes/kanban/:id/estimate — rough token + complexity read via the auxiliary model. */
export async function estimateTask(ctx: Context) {
  try {
    ctx.body = await kanbanCli.estimateTask(ctx.params.id, { board: ctx.query.board as string | undefined })
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

/** POST /api/hermes/kanban/estimate — estimate from raw title/body (create dialog). */
export async function estimateText(ctx: Context) {
  const bodyResult = requestBody(ctx)
  if (rejectBadRequest(ctx, bodyResult.error)) return
  const title = requiredNonEmptyString(bodyResult.body.title, 'title')
  const body = optionalString(bodyResult.body.body, 'body')
  if (rejectBadRequest(ctx, title.error || body.error)) return
  try {
    ctx.body = await kanbanCli.estimateText(title.value!, body.value)
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

/** GET /api/hermes/kanban/projects — first-class Hermes projects for board scoping. */
export async function listProjects(ctx: Context) {
  try {
    ctx.body = { projects: await kanbanCli.listProjects() }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

/** PATCH /api/hermes/kanban/boards/:slug — currently only the project scope is mutable. */
export async function patchBoard(ctx: Context) {
  const bodyResult = requestBody(ctx)
  if (rejectBadRequest(ctx, bodyResult.error)) return
  const hasProject = 'project_id' in (bodyResult.body || {})
  const projectId = optionalString(bodyResult.body.project_id, 'project_id')
  if (rejectBadRequest(ctx, projectId.error)) return
  if (!hasProject) {
    ctx.status = 400
    ctx.body = { error: 'nothing to patch (supported: project_id)' }
    return
  }
  try {
    await kanbanCli.setBoardProject(ctx.params.slug, projectId.value || null)
    ctx.body = { ok: true }
  } catch (err: any) {
    ctx.status = err.message?.includes('does not exist') ? 400 : 500
    ctx.body = { error: err.message }
  }
}
// HERMES_CUSTOM[v020] END
