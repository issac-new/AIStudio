// 守门：/api/ide/automations 三条写路由的工作区归属闸（2026-12-27 吸收 L063）。
// 坏样本：PATCH、DELETE 不查规则所属工作区（建规则时查了，改删时不查）；
// POST /events 不查事件体 workspacePath，可对任意绝对路径注入事件触发派单。
// 归属闸的判据是「工作区是否登记给当前用户」，登记面本身可由登录用户自绑（吸收总账 P363），
// 所以这道闸挡的是越过工作区边线的改删与投递，不等于「他人规则绝对动不了」。
// 归属闸本身（workspaceAccessDenied）在引擎控制器已测，这里用桩：按路径判拒，拒绝体走统一的失败助手。
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Router from '@koa/router'
import { fail } from '../../../lib/http'

const dir = mkdtempSync(join(tmpdir(), 'ide-automations-authz-'))
const savedStore = process.env.IDE_AUTOMATIONS_STORE
process.env.IDE_AUTOMATIONS_STORE = dir

const access = vi.hoisted(() => ({
  denied: new Set<string>(),
  // 过闸期间要模拟的并发动作（例如规则被删）
  onCheck: null as (() => void) | null,
}))

vi.mock('../../../zcode/engine-controller', () => ({
  workspaceAccessDenied: vi.fn(async (ctx: { status?: number; body?: unknown }, workspacePath: string) => {
    access.onCheck?.()
    if (!access.denied.has(workspacePath)) return false
    fail(ctx as never, 403, 'workspace 未注册或当前用户无权访问')
    return true
  }),
}))

interface CtxShape {
  params?: Record<string, string>
  request: { body: Record<string, unknown> }
  state?: { user?: unknown }
  status: number
  body: unknown
}

async function run(router: Router, method: 'post' | 'patch' | 'delete', path: string, ctx: Partial<CtxShape>): Promise<CtxShape> {
  const full = { request: { body: {} }, status: 200, body: undefined, ...ctx } as CtxShape
  const layer = router.stack.find((l) => l.methods.includes(method.toUpperCase()) && l.match(path))
  expect(layer, `route ${method} ${path} exists`).toBeTruthy()
  for (const mw of (layer as unknown as { stack: Array<(c: CtxShape, next?: () => Promise<void>) => Promise<void>> }).stack) {
    await mw(full, async () => {})
  }
  return full
}

const OWNED = '/ws/owned'
const OTHER = '/ws/other-person'

describe('/api/ide/automations 写路由归属闸', () => {
  let router: Router
  let engine: import('../../../../automations/automation-engine').AutomationEngine

  beforeAll(async () => {
    const mod = await import('../automations')
    router = mod.default as unknown as Router
    engine = mod.getAutomationEngine()
  })

  afterAll(() => {
    if (savedStore === undefined) delete process.env.IDE_AUTOMATIONS_STORE
    else process.env.IDE_AUTOMATIONS_STORE = savedStore
    rmSync(dir, { recursive: true, force: true })
  })

  beforeEach(() => {
    access.denied.clear()
    access.onCheck = null
    for (const r of engine.listRules()) engine.removeRule(r.id)
  })

  function addRule(workspacePath: string): { id: string } {
    const res = engine.addRule({ name: `r-${workspacePath}`, workspacePath, source: { type: 'kanban', board: 'b' }, promptTemplate: 'go', debounceMs: 60_000 })
    if ('errors' in res) throw new Error(JSON.stringify(res.errors))
    return res.rule
  }

  it('规则所属工作区无权访问：PATCH 403 且规则未被改', async () => {
    const rule = addRule(OTHER)
    access.denied.add(OTHER)
    const res = await run(router, 'patch', '/api/ide/automations/rules/x1', {
      params: { id: rule.id }, request: { body: { enabled: false } },
    })
    expect(res.status).toBe(403)
    expect(engine.listRules().find((r) => r.id === rule.id)?.enabled).toBe(true)
  })

  it('PATCH 判的是规则建时登记的工作区，不信请求体里自报的 workspacePath', async () => {
    const rule = addRule(OTHER)
    access.denied.add(OTHER)
    const res = await run(router, 'patch', '/api/ide/automations/rules/x1', {
      params: { id: rule.id }, request: { body: { workspacePath: OWNED, enabled: false } },
    })
    expect(res.status).toBe(403)
    expect(engine.listRules().find((r) => r.id === rule.id)?.enabled).toBe(true)
  })

  it('规则所属工作区无权访问：DELETE 403 且规则仍在', async () => {
    const rule = addRule(OTHER)
    access.denied.add(OTHER)
    const res = await run(router, 'delete', '/api/ide/automations/rules/x1', { params: { id: rule.id } })
    expect(res.status).toBe(403)
    expect(engine.listRules().some((r) => r.id === rule.id)).toBe(true)
  })

  it('事件体 workspacePath 无权访问：POST /events 403，且没有挂上去抖桶', async () => {
    access.denied.add(OTHER)
    const res = await run(router, 'post', '/api/ide/automations/events', {
      request: { body: { type: 'webhook', workspacePath: OTHER, source: 'ci', eventType: 'push' } },
    })
    expect(res.status).toBe(403)
    await engine.flushAllForTests()
    expect(engine.listHistory()).toEqual([])
  })

  it('对照：有权限的工作区三条写路由照常放行', async () => {
    const rule = addRule(OWNED)
    const patched = await run(router, 'patch', '/api/ide/automations/rules/x1', {
      params: { id: rule.id }, request: { body: { enabled: false } },
    })
    expect(patched.status).toBe(200)
    expect((patched.body as { rule: { enabled: boolean } }).rule.enabled).toBe(false)

    const event = await run(router, 'post', '/api/ide/automations/events', {
      request: { body: { type: 'webhook', workspacePath: OWNED, source: 'ci', eventType: 'push' } },
    })
    expect(event.status).toBe(200)

    const removed = await run(router, 'delete', '/api/ide/automations/rules/x1', { params: { id: rule.id } })
    expect(removed.status).toBe(200)
    expect(engine.listRules().some((r) => r.id === rule.id)).toBe(false)
  })

  it('过闸期间规则被并发删除：PATCH 回 404，不回 200 加一条空规则', async () => {
    const rule = addRule(OWNED)
    access.onCheck = () => { for (const r of engine.listRules()) engine.removeRule(r.id) }
    const res = await run(router, 'patch', '/api/ide/automations/rules/x1', {
      params: { id: rule.id }, request: { body: { enabled: false } },
    })
    expect(res.status).toBe(404)
  })

  it('未知规则号仍是 404', async () => {
    const res = await run(router, 'patch', '/api/ide/automations/rules/nope', {
      params: { id: 'nope' }, request: { body: { enabled: true } },
    })
    expect(res.status).toBe(404)
  })
})
