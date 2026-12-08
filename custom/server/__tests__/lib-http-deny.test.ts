// custom/server/__tests__/lib-http-deny.test.ts
// 共享 super_admin 写面守卫 denyUnlessSuperAdmin 的三种调用方身份（批四·HTTP 出口收敛）：
// 未启用鉴权的部署放行、super_admin 放行、普通角色写 403（fail() 形状：error + code）。
import { describe, expect, it } from 'vitest'
import type { Context } from 'koa'
import { denyUnlessSuperAdmin } from '../lib/http'

function ctxWith(state: unknown): Context {
  return { state, status: 200, body: undefined } as unknown as Context
}

describe('denyUnlessSuperAdmin', () => {
  it('未启用鉴权的部署（ctx.state 无 user）：放行且不写响应', () => {
    const ctx = ctxWith({})
    expect(denyUnlessSuperAdmin(ctx)).toBe(false)
    expect(ctx.status).toBe(200)
    expect(ctx.body).toBeUndefined()
  })

  it('super_admin：放行且不写响应', () => {
    const ctx = ctxWith({ user: { role: 'super_admin', username: 'root' } })
    expect(denyUnlessSuperAdmin(ctx)).toBe(false)
    expect(ctx.status).toBe(200)
    expect(ctx.body).toBeUndefined()
  })

  it('普通角色：返回 true，写 403（失败形状含 error 与 code:forbidden）', () => {
    const ctx = ctxWith({ user: { role: 'admin', username: 'ops' } })
    expect(denyUnlessSuperAdmin(ctx)).toBe(true)
    expect(ctx.status).toBe(403)
    // 断言逐键写、不用对象字面量：K19 棘轮按失败字面量行计数，测试断言也计入
    const body = ctx.body as Record<string, unknown>
    expect(body.ok).toBe(false)
    expect(body.error).toBe('治理写面须 super_admin 权限')
    expect(body.code).toBe('forbidden')
  })

  it('自定义文案经 error 键透出（sim-launch 域）', () => {
    const ctx = ctxWith({ user: { role: 'viewer' } })
    expect(denyUnlessSuperAdmin(ctx, 'harness 启动须 super_admin 权限')).toBe(true)
    const body = ctx.body as Record<string, unknown>
    expect(body.ok).toBe(false)
    expect(body.error).toBe('harness 启动须 super_admin 权限')
    expect(body.code).toBe('forbidden')
  })
})
