// @vitest-environment node
// custom/__tests__/project-client-server-contract.test.ts
// 守门：项目工作流客户端接口层与服务端路由的真实契约（2026-12-25）。
// 背景：两端在 2026-11-04 同一批建立时，客户端按自己想象的形状解析响应——详情读 project 包装层、
// 暂停回执读 body.project、把 422 的未终结任务清单当对象；服务端返回的是扁平字段与「看板/卡号 [状态] 标题」
// 字符串。客户端测试的桩照想象的形状写，三个星期全绿，而真实应用里详情页一直显示「项目数据暂不可用」、
// 暂停成功被报成失败。本测试把客户端接口函数接到真路由上（进程内起服务，桩不得介入）：
// 两端任何一端改了形状，这里立刻红。
import { createRequire } from 'node:module'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import Koa from 'koa'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const authFetchMock = vi.fn()
vi.mock('../client/shared/http', () => ({ authFetch: (path: string, init?: RequestInit) => authFetchMock(path, init) }))

const { fetchProject, fetchProjects, setProjectPaused, completeProject, isProjectActionError } =
  await import('../client/projects/api/projects')
const { projectworkflowRoutes } = await import('../server/projectworkflow/controller')
const { projectsStatePath } = await import('../server/projectworkflow/state-store')

let root: string
let prevHome: string | undefined
let server: http.Server
let base: string

/** 最小看板库：只建本域依赖的列（照 projectworkflow.test.ts 的夹具）。 */
function makeKanbanDb(path: string, rows: Array<{ id: string; title: string; status: string; project_id: string }>): void {
  const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as {
    DatabaseSync: new (p: string) => { exec(sql: string): void; prepare(sql: string): { run(...a: unknown[]): unknown }; close(): void }
  }
  mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec('CREATE TABLE tasks (id TEXT PRIMARY KEY, title TEXT, status TEXT, project_id TEXT)')
  for (const r of rows) db.prepare('INSERT INTO tasks (id, title, status, project_id) VALUES (?, ?, ?, ?)').run(r.id, r.title, r.status, r.project_id)
  db.close()
}

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'project-contract-'))
  prevHome = process.env.HERMES_KANBAN_HOME
  process.env.HERMES_KANBAN_HOME = root
  makeKanbanDb(join(root, 'kanban.db'), [
    { id: 't-a1', title: 'alpha 收尾卡', status: 'done', project_id: 'p-alpha' },
    { id: 't-a2', title: 'alpha 在途卡', status: 'in_progress', project_id: 'p-alpha' },
  ])
  makeKanbanDb(join(root, 'kanban', 'boards', 'team-a', 'kanban.db'), [
    { id: 't-a3', title: 'alpha 阻塞卡', status: 'blocked', project_id: 'p-alpha' },
    { id: 't-g1', title: 'gamma 全结卡', status: 'done', project_id: 'p-gamma' },
  ])
  writeFileSync(projectsStatePath(), JSON.stringify({
    version: 1,
    projects: { 'p-done': { status: 'completed', completedAt: 1_000, timeline: [{ at: 1_000, kind: 'complete' }] } },
  }))
  const app = new Koa()
  // 真服务里的请求体解析在上游挂载处；这里补一个最小的，只认 JSON
  app.use(async (ctx, next) => {
    if (ctx.method === 'POST') {
      let raw = ''
      for await (const chunk of ctx.req) raw += String(chunk)
      ctx.request.body = raw ? JSON.parse(raw) : {}
    }
    await next()
  })
  app.use(projectworkflowRoutes.routes())
  app.use(projectworkflowRoutes.allowedMethods())
  await new Promise<void>((resolve) => { server = http.createServer(app.callback()).listen(0, '127.0.0.1', () => resolve()) })
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  authFetchMock.mockReset()
  authFetchMock.mockImplementation((path: string, init?: RequestInit) => fetch(`${base}${path}`, init))
})

afterEach(async () => {
  await new Promise<void>((resolve, reject) => { server.close((e) => (e ? reject(e) : resolve())) })
  if (prevHome === undefined) delete process.env.HERMES_KANBAN_HOME
  else process.env.HERMES_KANBAN_HOME = prevHome
  rmSync(root, { recursive: true, force: true })
})

describe('项目工作流：客户端接口层接到真路由', () => {
  it('列表：每行有 id、status 与任务统计', async () => {
    const rows = await fetchProjects()
    const alpha = rows.find((p) => p.id === 'p-alpha')
    expect(alpha).toMatchObject({ id: 'p-alpha', status: 'active' })
    expect(alpha?.taskStats.total).toBe(3)
    expect(rows.find((p) => p.id === 'p-done')?.status).toBe('completed')
  })

  it('详情：扁平字段可用，未终结任务成对象，时间线是数组', async () => {
    const detail = await fetchProject('p-alpha')
    expect(detail).toMatchObject({ id: 'p-alpha', status: 'active' })
    expect(detail.taskStats.total).toBe(3)
    expect(detail.unfinished.map((t) => `${t.board}/${t.id}`).sort()).toEqual(['default/t-a2', 'team-a/t-a3'])
    expect(detail.unfinished[0]).toMatchObject({ title: expect.any(String), status: expect.any(String) })
    expect(Array.isArray(detail.timeline)).toBe(true)
  })

  it('暂停带原因：回执有 id 与新状态，原因进时间线', async () => {
    const ack = await setProjectPaused('p-alpha', true, '等待外部评审')
    expect(ack).toMatchObject({ id: 'p-alpha', status: 'paused' })
    expect(typeof ack.pausedAt).toBe('number')
    const pauseEvent = (await fetchProject('p-alpha')).timeline.find((e) => e.kind === 'pause')
    expect(pauseEvent?.detail).toContain('reason=等待外部评审')
    await expect(setProjectPaused('p-alpha', false)).resolves.toMatchObject({ id: 'p-alpha', status: 'active' })
  })

  it('完成被守卫拦下：422 的字符串清单解析成表格对象，被拒尝试进时间线', async () => {
    let caught: unknown
    try { await completeProject('p-alpha') } catch (e) { caught = e }
    expect(isProjectActionError(caught)).toBe(true)
    const err = caught as { status: number; message: string; problems: Array<{ id: string; board: string; status: string; title: string }> }
    expect(err.status).toBe(422)
    expect(err.problems.map((p) => p.id).sort()).toEqual(['t-a2', 't-a3'])
    expect(err.problems.every((p) => p.board && p.status && typeof p.title === 'string')).toBe(true)
    const rejected = (await fetchProject('p-alpha')).timeline.filter((e) => e.kind === 'rejected')
    expect(rejected).toHaveLength(1)
    expect(rejected[0]?.detail).toContain('code=unfinished_tasks')
  })

  it('恢复已完成项目：409 的服务端文案透传给调用方', async () => {
    await expect(setProjectPaused('p-done', false)).rejects.toMatchObject({
      name: 'ProjectActionError', status: 409, message: expect.stringContaining('项目已完成'),
    })
  })
})
