// 守门：/api/inbox 三条路由绑定登录身份（2026-12-27 吸收 L063）。
// 坏样本：启用鉴权后改 URL 里的收件人就能读别人的收件箱，或给任意人投递 action_required 假告警。
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Router from '@koa/router'

const auth = vi.hoisted(() => ({ enabled: true }))

// 控制器经动态导入取鉴权探测；这里用桩控制「是否启用鉴权」，不加载引擎控制器整条依赖链。
vi.mock('../../zcode/engine-controller', () => ({ isAuthEnabled: vi.fn(async () => auth.enabled) }))

interface CtxShape {
  params?: Record<string, string>
  query?: Record<string, string>
  request: { body: Record<string, unknown> }
  state?: { user?: { id?: unknown; username?: unknown; role?: string } }
  status: number
  body: unknown
}

let router: Router
let dir = ''
const savedInboxDir = process.env.HERMES_INBOX_DIR

async function run(method: 'get' | 'post', path: string, ctx: Partial<CtxShape>): Promise<CtxShape> {
  const full = { request: { body: {} }, query: {}, status: 200, body: undefined, ...ctx } as CtxShape
  const layer = router.stack.find((l) => l.methods.includes(method.toUpperCase()) && l.match(path))
  expect(layer, `route ${method} ${path} exists`).toBeTruthy()
  // 直接调中间件不经 koa 路由分发，路径参数要自己从匹配结果里取
  // （@koa/router 15 的参数名在 paramNames，旧版在 keys，两处都认）
  const captures = layer.captures(path)
  const names: Array<{ name: string }> = layer.paramNames ?? layer.keys ?? []
  const params = { ...(full.params ?? {}) }
  names.forEach((k, i) => { if (captures[i] !== undefined) params[k.name] = decodeURIComponent(captures[i]) })
  full.params = params
  for (const mw of (layer as unknown as { stack: Array<(c: CtxShape, next?: () => Promise<void>) => Promise<void>> }).stack) {
    await mw(full, async () => {})
  }
  return full
}

const post = (recipientKind: 'member' | 'agent', recipient: string, user?: CtxShape['state']['user'], itemId = `i-${Math.random().toString(36).slice(2)}`) =>
  run('post', '/api/inbox', {
    state: { user },
    request: { body: { itemId, type: 'task_failed', severity: 'action_required', recipientKind, recipient, body: 'x'.repeat(10) } },
  })

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'inbox-authz-'))
  process.env.HERMES_INBOX_DIR = dir
  router = (await import('../inbox-controller')).inboxRoutes as unknown as Router
})

afterEach(() => {
  auth.enabled = true
  rmSync(dir, { recursive: true, force: true })
  dir = mkdtempSync(join(tmpdir(), 'inbox-authz-'))
  process.env.HERMES_INBOX_DIR = dir
})

afterAll(() => {
  rmSync(dir, { recursive: true, force: true })
  if (savedInboxDir === undefined) delete process.env.HERMES_INBOX_DIR
  else process.env.HERMES_INBOX_DIR = savedInboxDir
})

const ALICE = { id: 7, username: 'alice', role: 'user' }
const BOB = { id: 8, username: 'bob', role: 'user' }
const ADMIN = { id: 1, username: 'root', role: 'super_admin' }

describe('/api/inbox 绑定登录身份', () => {
  beforeEach(() => { auth.enabled = true })

  it('启用鉴权但无登录身份：三条路由都 401', async () => {
    expect((await post('member', 'alice', undefined)).status).toBe(401)
    expect((await run('get', '/api/inbox/member/alice', {})).status).toBe(401)
    expect((await run('post', '/api/inbox/member/alice/mark', { request: { body: { itemIds: ['x'], read: true } } })).status).toBe(401)
  })

  it('代他人投递告警：403，对方收件箱里没有这条', async () => {
    expect((await post('member', 'bob', ALICE)).status).toBe(403)
    const bobInbox = await run('get', '/api/inbox/member/bob', { state: { user: BOB } })
    expect(bobInbox.status).toBe(200)
    expect((bobInbox.body as { items: unknown[] }).items).toEqual([])
  })

  it('改 URL 收件人读别人的收件箱：403，读不到条目', async () => {
    await post('member', 'bob', BOB, 'for-bob')
    const stolen = await run('get', '/api/inbox/member/bob', { state: { user: ALICE } })
    expect(stolen.status).toBe(403)
    expect((stolen.body as { ok: boolean }).ok).toBe(false)
    const own = await run('get', '/api/inbox/member/alice', { state: { user: ALICE } })
    expect(own.status).toBe(200)
    expect((own.body as { items: unknown[] }).items).toEqual([])
  })

  it('改 URL 收件人替别人标记已读：403，条目仍未读', async () => {
    await post('member', 'bob', BOB, 'for-bob-2')
    const marked = await run('post', '/api/inbox/member/bob/mark', {
      state: { user: ALICE }, request: { body: { itemIds: ['for-bob-2'], read: true } },
    })
    expect(marked.status).toBe(403)
    const bobSees = await run('get', '/api/inbox/member/bob', { state: { user: BOB }, query: { unreadOnly: 'true' } })
    expect(((bobSees.body as { items: Array<{ itemId: string }> }).items).map((i) => i.itemId)).toContain('for-bob-2')
  })

  it('普通用户读写智能体收件箱：403', async () => {
    expect((await post('agent', 'zcode', ALICE)).status).toBe(403)
    expect((await run('get', '/api/inbox/agent/zcode', { state: { user: ALICE } })).status).toBe(403)
  })

  it('本人读写本人收件箱：200（用户名或用户 id 都认）', async () => {
    expect((await post('member', 'alice', ALICE, 'self-1')).status).toBe(200)
    expect((await post('member', '7', ALICE, 'self-2')).status).toBe(200)
    const byName = await run('get', '/api/inbox/member/alice', { state: { user: ALICE } })
    expect(((byName.body as { items: Array<{ itemId: string }> }).items).map((i) => i.itemId)).toContain('self-1')
    const marked = await run('post', '/api/inbox/member/alice/mark', {
      state: { user: ALICE }, request: { body: { itemIds: ['self-1'], read: true } },
    })
    expect(marked.status).toBe(200)
  })

  it('超级管理员不受收件人限制', async () => {
    expect((await post('member', 'bob', ADMIN, 'admin-1')).status).toBe(200)
    expect((await post('agent', 'zcode', ADMIN, 'admin-2')).status).toBe(200)
    expect((await run('get', '/api/inbox/member/bob', { state: { user: ADMIN } })).status).toBe(200)
    expect((await run('get', '/api/inbox/agent/zcode', { state: { user: ADMIN } })).status).toBe(200)
  })

  it('未启用鉴权的单用户部署：沿用原行为，任意收件人可读写', async () => {
    auth.enabled = false
    expect((await post('member', 'bob', undefined, 'local-1')).status).toBe(200)
    expect((await post('agent', 'zcode', undefined, 'local-2')).status).toBe(200)
    const listed = await run('get', '/api/inbox/member/bob', {})
    expect(((listed.body as { items: Array<{ itemId: string }> }).items).map((i) => i.itemId)).toContain('local-1')
  })
})
