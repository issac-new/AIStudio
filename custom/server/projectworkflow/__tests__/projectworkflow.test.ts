// custom/server/projectworkflow/__tests__/projectworkflow.test.ts
// 项目工作流域回归：跨板聚合、完成守卫（422/override/幂等）、pause/resume 流转、
// 坏 JSON fail-soft（2026-11-04 项目工作流域）；暂停带原因、被拒的控制尝试留痕
// 与被拒事件上限（规格 2026-12-25-agentteams-delta-landings 变更二、D6、D7）。
// 控制器层用最小 mock ctx 直调导出 handler——ok/fail 落在 ctx.status/ctx.body 上，
// 断言 HTTP 语义（422+problems / 409 / 200）不需要起真服务。
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Context } from 'koa'
import {
  appendRejected, getProjectState, projectsStatePath, readState, setStatus,
  REJECTED_TIMELINE_MAX,
} from '../state-store'
import { listProjectIds, projectTaskStats, unfinishedProjectTasks } from '../project-tasks'
import {
  completeProject, getProject, listProjects, pauseProject, resumeProject,
} from '../controller'

let root: string
let prevHome: string | undefined

/** 最小看板库：tasks 只建本域依赖的列（id/title/status/project_id）。 */
function makeKanbanDb(path: string, rows: Array<{ id: string; title: string; status: string; project_id: string }>): void {
  const { DatabaseSync } = require('node:sqlite') as {
    DatabaseSync: new (p: string) => { exec(sql: string): void; prepare(sql: string): { run(...a: unknown[]): unknown }; close(): void }
  }
  mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec('CREATE TABLE tasks (id TEXT PRIMARY KEY, title TEXT, status TEXT, project_id TEXT)')
  for (const r of rows) {
    db.prepare('INSERT INTO tasks (id, title, status, project_id) VALUES (?, ?, ?, ?)')
      .run(r.id, r.title, r.status, r.project_id)
  }
  db.close()
}

function execSql(path: string, sql: string, ...params: unknown[]): void {
  const { DatabaseSync } = require('node:sqlite') as {
    DatabaseSync: new (p: string) => { prepare(s: string): { run(...a: unknown[]): unknown }; close(): void }
  }
  const db = new DatabaseSync(path)
  db.prepare(sql).run(...params)
  db.close()
}

interface MockCtxInput {
  params?: Record<string, string>
  query?: Record<string, string>
  body?: Record<string, unknown>
  username?: string
}

/** 最小 ctx：ok/fail 只写 status/body；handler 只读 params/query/request.body/state。 */
function makeCtx(input: MockCtxInput = {}): Context {
  return {
    params: input.params ?? {},
    query: input.query ?? {},
    request: { body: input.body ?? {} },
    state: input.username ? { user: { username: input.username } } : {},
    status: 0,
    body: undefined,
  } as unknown as Context
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'projectworkflow-'))
  prevHome = process.env.HERMES_KANBAN_HOME
  process.env.HERMES_KANBAN_HOME = root
  // 两板三项目：default 板 p-alpha/p-beta；team-a 板 p-alpha/p-gamma；
  // p-delta 只在状态文件（零板任务）。
  makeKanbanDb(join(root, 'kanban.db'), [
    { id: 't-a1', title: 'alpha 收尾卡', status: 'done', project_id: 'p-alpha' },
    { id: 't-a2', title: 'alpha 在途卡', status: 'in_progress', project_id: 'p-alpha' },
    { id: 't-b1', title: 'beta 待办卡', status: 'todo', project_id: 'p-beta' },
  ])
  makeKanbanDb(join(root, 'kanban', 'boards', 'team-a', 'kanban.db'), [
    { id: 't-a3', title: 'alpha 阻塞卡', status: 'blocked', project_id: 'p-alpha' },
    { id: 't-a4', title: 'alpha 完成卡', status: 'done', project_id: 'p-alpha' },
    { id: 't-c1', title: 'gamma 全结卡', status: 'done', project_id: 'p-gamma' },
  ])
  mkdirSync(root, { recursive: true })
  writeFileSync(projectsStatePath(), JSON.stringify({
    version: 1,
    projects: {
      'p-delta': {
        status: 'paused',
        pausedAt: 1_000,
        timeline: [
          { at: 1_000, kind: 'pause', detail: 'actor=seed' },
          { at: 2_000, kind: 'note', detail: 'seed 事件（验 timeline 倒序）' },
        ],
      },
    },
  }))
})

afterEach(() => {
  if (prevHome === undefined) delete process.env.HERMES_KANBAN_HOME
  else process.env.HERMES_KANBAN_HOME = prevHome
  rmSync(root, { recursive: true, force: true })
})

describe('project-tasks：跨板只读聚合', () => {
  it('unfinished 跨 default+team-a 两板聚合，done/archived 不算未终结', () => {
    const rows = unfinishedProjectTasks('p-alpha')
    expect(rows.sort((a, b) => a.id.localeCompare(b.id))).toEqual([
      { id: 't-a2', status: 'in_progress', title: 'alpha 在途卡', board: 'default' },
      { id: 't-a3', status: 'blocked', title: 'alpha 阻塞卡', board: 'team-a' },
    ])
  })

  it('stats 按 status 聚合并计总数（跨板求和）', () => {
    expect(projectTaskStats('p-alpha')).toEqual({
      byStatus: { done: 2, in_progress: 1, blocked: 1 },
      total: 4,
    })
    // 零板任务的项目：空统计而非报错
    expect(projectTaskStats('p-delta')).toEqual({ byStatus: {}, total: 0 })
  })

  it('listProjectIds 全库发现三项目（无状态行也算）', () => {
    expect(listProjectIds()).toEqual(['p-alpha', 'p-beta', 'p-gamma'])
  })
})

describe('controller：GET 面合并状态与事实', () => {
  it('列表并集：库发现项目 × 状态文件项目（零板任务也列出）', async () => {
    const ctx = makeCtx()
    await listProjects(ctx)
    expect(ctx.status).toBe(200)
    const projects = (ctx.body as { projects: Array<Record<string, unknown>> }).projects
    const byId = Object.fromEntries(projects.map((p) => [p.id, p]))
    expect(Object.keys(byId).sort()).toEqual(['p-alpha', 'p-beta', 'p-delta', 'p-gamma'])
    expect(byId['p-delta']).toMatchObject({ status: 'paused', pausedAt: 1_000 })
    expect((byId['p-delta'] as { taskStats: { total: number } }).taskStats.total).toBe(0)
    expect((byId['p-alpha'] as { taskStats: { total: number } }).taskStats.total).toBe(4)
  })

  it('详情：未终结清单 + timeline 倒序（最新在前）', async () => {
    const ctx = makeCtx({ params: { id: 'p-delta' } })
    await getProject(ctx)
    expect(ctx.status).toBe(200)
    const body = ctx.body as {
      status: string; unfinishedTasks: unknown[]; timeline: Array<{ at: number }>
    }
    expect(body.status).toBe('paused')
    expect(body.unfinishedTasks).toEqual([])
    expect(body.timeline.map((e) => e.at)).toEqual([2_000, 1_000])
  })
})

describe('controller：pause/resume 流转', () => {
  it('pause 落 pausedAt+事件，resume 清 pausedAt 回 active', async () => {
    const pauseCtx = makeCtx({ params: { id: 'p-beta' }, username: 'ops' })
    await pauseProject(pauseCtx)
    expect(pauseCtx.status).toBe(200)
    expect((pauseCtx.body as { status: string }).status).toBe('paused')
    const paused = getProjectState('p-beta')
    expect(paused.status).toBe('paused')
    expect(typeof paused.pausedAt).toBe('number')
    expect(paused.timeline.at(-1)).toMatchObject({ kind: 'pause', detail: 'actor=ops' })

    const resumeCtx = makeCtx({ params: { id: 'p-beta' } })
    await resumeProject(resumeCtx)
    expect(resumeCtx.status).toBe(200)
    const resumed = getProjectState('p-beta')
    expect(resumed.status).toBe('active')
    expect(resumed.pausedAt).toBeUndefined()
    expect(resumed.timeline.map((e) => e.kind)).toEqual(['pause', 'resume'])
  })

  it('completed 是终态：resume 与 pause 均 409', async () => {
    await completeProject(makeCtx({ params: { id: 'p-gamma' } })) // 全 done → 可直接完成
    const resumeCtx = makeCtx({ params: { id: 'p-gamma' } })
    await resumeProject(resumeCtx)
    expect(resumeCtx.status).toBe(409)
    expect((resumeCtx.body as { ok: boolean; code?: string }).code).toBe('completed_terminal')
    const pauseCtx = makeCtx({ params: { id: 'p-gamma' } })
    await pauseProject(pauseCtx)
    expect(pauseCtx.status).toBe(409)
  })
})

describe('controller：complete 完成守卫', () => {
  it('有未终结任务 → 422 + problems 带板/卡/状态/标题', async () => {
    const ctx = makeCtx({ params: { id: 'p-alpha' } })
    await completeProject(ctx)
    expect(ctx.status).toBe(422)
    const body = ctx.body as { ok: boolean; code: string; problems: string[] }
    expect(body.ok).toBe(false)
    expect(body.code).toBe('unfinished_tasks')
    expect(body.problems.sort()).toEqual([
      'default/t-a2 [in_progress] alpha 在途卡',
      'team-a/t-a3 [blocked] alpha 阻塞卡',
    ])
  })

  it('override=true 缺 reason → 400；带 reason → 放行并落 override+complete_override', async () => {
    const missing = makeCtx({ params: { id: 'p-beta' }, query: { override: 'true' } })
    await completeProject(missing)
    expect(missing.status).toBe(400)
    expect((missing.body as { code?: string }).code).toBe('override_reason_required')

    const withReason = makeCtx({
      params: { id: 'p-beta' },
      query: { override: 'true' },
      body: { reason: '下游已手动接管剩余卡' },
      username: 'manager',
    })
    await completeProject(withReason)
    expect(withReason.status).toBe(200)
    const done = getProjectState('p-beta')
    expect(done.status).toBe('completed')
    expect(done.override).toMatchObject({ reason: '下游已手动接管剩余卡', actor: 'manager' })
    expect(done.timeline.at(-1)?.kind).toBe('complete_override')
  })

  it('全 done 后直接完成 200；已完成再完成幂等 200 不追加事件', async () => {
    const first = makeCtx({ params: { id: 'p-gamma' }, username: 'ops' })
    await completeProject(first)
    expect(first.status).toBe(200)
    expect(getProjectState('p-gamma').timeline.map((e) => e.kind)).toEqual(['complete'])

    const again = makeCtx({ params: { id: 'p-gamma' } })
    await completeProject(again)
    expect(again.status).toBe(200)
    expect((again.body as { idempotent?: boolean }).idempotent).toBe(true)
    // 幂等：不追加第二条 complete 事件
    expect(getProjectState('p-gamma').timeline.map((e) => e.kind)).toEqual(['complete'])
  })

  it('在途卡清账后（全 done）守卫放行 200', async () => {
    execSql(join(root, 'kanban.db'), "UPDATE tasks SET status = 'done' WHERE id = 't-a2'")
    execSql(join(root, 'kanban', 'boards', 'team-a', 'kanban.db'), "UPDATE tasks SET status = 'archived' WHERE id = 't-a3'")
    const ctx = makeCtx({ params: { id: 'p-alpha' } })
    await completeProject(ctx)
    expect(ctx.status).toBe(200)
    expect((ctx.body as { status: string }).status).toBe('completed')
  })
})

describe('controller：暂停带原因（规格 2026-12-25-agentteams-delta-landings 变更二）', () => {
  it('body.reason 非空 → 进 pause 事件 detail（actor= reason= 写法同完成豁免）；响应形状不变', async () => {
    const ctx = makeCtx({ params: { id: 'p-beta' }, body: { reason: '等待外部评审' }, username: 'ops' })
    await pauseProject(ctx)
    expect(ctx.status).toBe(200)
    expect(Object.keys(ctx.body as object).sort()).toEqual(['id', 'ok', 'pausedAt', 'status'])
    expect(getProjectState('p-beta').timeline.at(-1)).toMatchObject({
      kind: 'pause', detail: 'actor=ops reason=等待外部评审',
    })
  })

  it('查询串 reason 同样生效并去首尾空白；空白或非字符串的 reason 不记', async () => {
    const fromQuery = makeCtx({ params: { id: 'p-alpha' }, query: { reason: '  等下游联调  ' }, username: 'ops' })
    await pauseProject(fromQuery)
    expect(fromQuery.status).toBe(200)
    expect(getProjectState('p-alpha').timeline.at(-1)?.detail).toBe('actor=ops reason=等下游联调')

    const blank = makeCtx({ params: { id: 'p-beta' }, body: { reason: '   ' }, username: 'ops' })
    await pauseProject(blank)
    expect(blank.status).toBe(200)
    expect(getProjectState('p-beta').timeline.at(-1)?.detail).toBe('actor=ops')

    const nonString = makeCtx({ params: { id: 'p-gamma' }, body: { reason: 123 }, username: 'ops' })
    await pauseProject(nonString)
    expect(nonString.status).toBe(200)
    expect(getProjectState('p-gamma').timeline.at(-1)?.detail).toBe('actor=ops')
  })
})

describe('controller：被拒的控制尝试留痕（规格 2026-12-25-agentteams-delta-landings 变更二、D6）', () => {
  it('已完成项目的暂停与恢复：各 409、错误体不变，各记一条 rejected，项目状态与完成时间不变', async () => {
    await completeProject(makeCtx({ params: { id: 'p-gamma' }, username: 'owner' }))
    const done = getProjectState('p-gamma')

    const pauseCtx = makeCtx({ params: { id: 'p-gamma' }, username: 'ops' })
    await pauseProject(pauseCtx)
    expect(pauseCtx.status).toBe(409)
    const pauseBody = pauseCtx.body as Record<string, unknown>
    expect(Object.keys(pauseBody).sort()).toEqual(['code', 'error', 'ok'])
    expect(pauseBody.ok).toBe(false)
    expect(pauseBody.code).toBe('completed_terminal')
    expect(pauseBody.error).toBe('项目已完成（终态），须显式 reopen 后才能变更（本轮未提供 reopen）')

    const resumeCtx = makeCtx({ params: { id: 'p-gamma' } })
    await resumeProject(resumeCtx)
    expect(resumeCtx.status).toBe(409)
    const resumeBody = resumeCtx.body as Record<string, unknown>
    expect(Object.keys(resumeBody).sort()).toEqual(['code', 'error', 'ok'])
    expect(resumeBody.code).toBe('completed_terminal')

    const after = getProjectState('p-gamma')
    expect(after.status).toBe('completed')
    expect(after.completedAt).toBe(done.completedAt)
    expect(after.pausedAt).toBeUndefined()
    expect(after.override).toBeUndefined()
    expect(after.timeline.map((e) => [e.kind, e.detail])).toEqual([
      ['complete', 'actor=owner'],
      ['rejected', 'action=pause actor=ops code=completed_terminal'],
      // 无会话上下文的调用：操作者记 api
      ['rejected', 'action=resume actor=api code=completed_terminal'],
    ])
    expect(typeof after.timeline[1]?.at).toBe('number')
  })

  it('被完成守卫拦下的完成：422 与 problems 不变，记 rejected(code=unfinished_tasks)，无状态行的项目按 active 建行', async () => {
    const ctx = makeCtx({ params: { id: 'p-alpha' }, username: 'ops' })
    await completeProject(ctx)
    expect(ctx.status).toBe(422)
    const body = ctx.body as { ok: boolean; code: string; error: string; problems: string[] }
    expect(body.ok).toBe(false)
    expect(body.code).toBe('unfinished_tasks')
    expect(body.error).toBe('项目存在 2 张未终结任务，不能完成（须清账或 ?override=true 带 reason）')
    expect(body.problems).toHaveLength(2)
    expect(Object.keys(body).sort()).toEqual(['code', 'error', 'ok', 'problems'])

    const after = getProjectState('p-alpha')
    expect(after.status).toBe('active')
    expect(after.completedAt).toBeUndefined()
    expect(readState().projects['p-alpha']?.status).toBe('active')
    expect(after.timeline.map((e) => [e.kind, e.detail])).toEqual([
      ['rejected', 'action=complete actor=ops code=unfinished_tasks'],
    ])
  })

  it('带 override 却没给理由的完成：400 不变，记 rejected(code=override_reason_required)，项目仍 active', async () => {
    const ctx = makeCtx({
      params: { id: 'p-beta' }, query: { override: 'true' }, body: { reason: '  ' }, username: 'manager',
    })
    await completeProject(ctx)
    expect(ctx.status).toBe(400)
    const body = ctx.body as Record<string, unknown>
    expect(Object.keys(body).sort()).toEqual(['code', 'error', 'ok'])
    expect(body.code).toBe('override_reason_required')
    expect(body.error).toBe('override=true 必须带非空 reason（body.reason 或 ?reason=）')

    const after = getProjectState('p-beta')
    expect(after.status).toBe('active')
    expect(after.override).toBeUndefined()
    expect(after.timeline.map((e) => [e.kind, e.detail])).toEqual([
      ['rejected', 'action=complete actor=manager code=override_reason_required'],
    ])
  })

  it('同态重试仍幂等：已暂停再暂停（带原因）、已活跃再恢复、已完成再完成都不追加事件', async () => {
    const pauseAgain = makeCtx({ params: { id: 'p-delta' }, body: { reason: '再说一次' }, username: 'ops' })
    await pauseProject(pauseAgain)
    expect(pauseAgain.status).toBe(200)
    // 种子两条（pause + note）原样：既无新 pause，也无 rejected
    expect(getProjectState('p-delta').timeline.map((e) => e.kind)).toEqual(['pause', 'note'])

    const resumeActive = makeCtx({ params: { id: 'p-alpha' } })
    await resumeProject(resumeActive)
    expect(resumeActive.status).toBe(200)
    expect(getProjectState('p-alpha').timeline).toEqual([])

    await completeProject(makeCtx({ params: { id: 'p-gamma' } }))
    const completeAgain = makeCtx({ params: { id: 'p-gamma' }, query: { override: 'true' } })
    await completeProject(completeAgain)
    expect(completeAgain.status).toBe(200)
    expect((completeAgain.body as { idempotent?: boolean }).idempotent).toBe(true)
    expect(getProjectState('p-gamma').timeline.map((e) => e.kind)).toEqual(['complete'])
  })

  it('读接口的时间线里能看到被拒事件（倒序，最新在前）', async () => {
    await completeProject(makeCtx({ params: { id: 'p-alpha' }, username: 'ops' })) // 422 → 记一条 rejected
    const ctx = makeCtx({ params: { id: 'p-alpha' } })
    await getProject(ctx)
    expect(ctx.status).toBe(200)
    const body = ctx.body as { status: string; timeline: Array<{ at: number; kind: string; detail?: string }> }
    expect(body.status).toBe('active')
    expect(body.timeline).toHaveLength(1)
    expect(body.timeline[0]).toMatchObject({
      kind: 'rejected', detail: 'action=complete actor=ops code=unfinished_tasks',
    })
    expect(typeof body.timeline[0]?.at).toBe('number')
  })

  it('留痕写盘失败只告警，拒绝响应不变', async () => {
    // 状态文件换成同名目录：读档按坏档回空状态，写档改名必失败
    rmSync(projectsStatePath())
    mkdirSync(projectsStatePath())
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const ctx = makeCtx({ params: { id: 'p-alpha' }, username: 'ops' })
      await completeProject(ctx)
      expect(ctx.status).toBe(422)
      expect((ctx.body as { code?: string }).code).toBe('unfinished_tasks')
      expect(warn).toHaveBeenCalledTimes(1)
      expect(String(warn.mock.calls[0]?.[0])).toContain('被拒尝试留痕失败')
    } finally {
      warn.mockRestore()
    }
  })
})

describe('state-store：被拒事件上限（规格 2026-12-25-agentteams-delta-landings D7）', () => {
  it('上限是 50；超过时丢最旧的被拒事件，成功流转事件一条不丢，时间戳取注入的 now', () => {
    expect(REJECTED_TIMELINE_MAX).toBe(50)
    let clock = 5_000
    const tick = (): number => clock++
    setStatus('p-cap', 'paused', { actor: 'seed', reason: '种子暂停' }, process.env, tick)
    const attempts = REJECTED_TIMELINE_MAX + 2
    for (let i = 0; i < attempts; i++) {
      appendRejected('p-cap', { action: 'complete', actor: `u${i}`, code: 'unfinished_tasks' }, process.env, tick)
    }

    const stored = readState().projects['p-cap']
    expect(stored?.status).toBe('paused')
    expect(stored?.timeline).toHaveLength(REJECTED_TIMELINE_MAX + 1)
    const rejected = stored?.timeline.filter((e) => e.kind === 'rejected') ?? []
    expect(rejected).toHaveLength(REJECTED_TIMELINE_MAX)
    // 丢的是最旧两条（u0、u1），留下的保持先后
    expect(rejected.map((e) => e.detail)).toEqual(
      Array.from({ length: REJECTED_TIMELINE_MAX }, (_, k) => `action=complete actor=u${k + 2} code=unfinished_tasks`),
    )
    // u2 是第 3 次被拒：种子暂停取走 5000，u0、u1 取走 5001、5002
    expect(rejected[0]?.at).toBe(5_003)
    expect(stored?.timeline[0]).toMatchObject({ at: 5_000, kind: 'pause', detail: 'actor=seed reason=种子暂停' })

    // 上限满了之后成功流转照常追加：被拒的仍是最新的 50 条，resume 落在最后
    const resumed = setStatus('p-cap', 'active', { actor: 'seed' }, process.env, tick)
    expect(resumed.timeline.filter((e) => e.kind === 'rejected')).toHaveLength(REJECTED_TIMELINE_MAX)
    expect(resumed.timeline.filter((e) => e.kind !== 'rejected').map((e) => e.kind)).toEqual(['pause', 'resume'])
    expect(resumed.timeline.at(-1)).toMatchObject({ kind: 'resume', at: 5_000 + attempts + 1 })
  })

  it('状态行缺 timeline（坏档）时仍能记：按空时间线起建', () => {
    writeFileSync(projectsStatePath(), JSON.stringify({ version: 1, projects: { 'p-bare': { status: 'active' } } }))
    const entry = appendRejected('p-bare', { action: 'pause', actor: 'ops', code: 'completed_terminal' }, process.env, () => 7)
    expect(entry.timeline).toEqual([{ at: 7, kind: 'rejected', detail: 'action=pause actor=ops code=completed_terminal' }])
    expect(readState().projects['p-bare']?.timeline).toHaveLength(1)
  })
})

describe('state-store：fail-soft', () => {
  it('坏 JSON → 空状态重建，读面不抛、项目回落缺省 active', () => {
    writeFileSync(projectsStatePath(), '{not-json')
    expect(readState()).toEqual({ version: 1, projects: {} })
    expect(getProjectState('p-alpha').status).toBe('active')
    // 写面在坏档上可恢复：setStatus 覆写坏档为新状态
    const next = setStatus('p-alpha', 'paused', { actor: 'recover' })
    expect(next.status).toBe('paused')
    expect(readState().projects['p-alpha']?.status).toBe('paused')
  })

  it('缺文件 → 空状态（不猜数）', () => {
    rmSync(projectsStatePath())
    expect(readState().projects).toEqual({})
    expect(projectsStatePath().startsWith(root)).toBe(true)
  })
})
