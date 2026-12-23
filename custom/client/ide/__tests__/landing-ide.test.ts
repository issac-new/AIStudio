// overlay/custom/client/ide/__tests__/landing-ide.test.ts
// 守门：登录默认落点与起始页都指向 /app——2026-09-18 统一导航裁决：登录默认落驾驶舱总览。
//
// 演进：274/275 定 /hermes/cockpit → 同日改判 /ide → 297/298 统一导航改判 /app → 838 修回退：
// 上游 v0.8.23 把 login-redirect 默认值改成 /home（按导航顺序启动，首项是本仓侧栏没有入口的
// /person），2026-11-19 换血带入后 297/298 的改判条件 `=== '/hermes/chat'` 恒不成立，登录实际
// 落 /person 约五周。当时只有文本断言，文本原样而行为已坏——所以前两条改为行为断言：
// 真执行注入态的 resolveLoginRedirect，并核对 /home 路由记录的形态。
// 断言对象是注入态上游文件，patch 丢失/漂移时当场 fail。
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { pathToFileURL } from 'url'
import { upstreamPath } from '../../../test/upstream-root'

const UPSTREAM_CLIENT = upstreamPath('hermes-studio/packages/client/src')

function readUpstream(rel: string): string {
  return readFileSync(resolve(__dirname, `${UPSTREAM_CLIENT}/${rel}`), 'utf8')
}

describe('登录落点 → /app（patch 276/277+297/298+838 守门）', () => {
  const router = readUpstream('router/index.ts')
  const loginView = readUpstream('views/LoginView.vue')

  it('行为：登录默认落点解析为 /app，站内路径原样保留，非站内值回落 /app', async () => {
    const mod = await import(pathToFileURL(upstreamPath('hermes-studio/packages/client/src/utils/login-redirect.ts')).href) as {
      resolveLoginRedirect: (value: unknown) => string
    }
    expect(mod.resolveLoginRedirect(undefined)).toBe('/app')
    expect(mod.resolveLoginRedirect('')).toBe('/app')
    expect(mod.resolveLoginRedirect('/app/stage/setup?tab=design')).toBe('/app/stage/setup?tab=design')
    // 协议相对地址不是站内路径，必须回落而不是放行
    expect(mod.resolveLoginRedirect('//evil.example/x')).toBe('/app')
  })

  it('行为：/home 起始页是跳转 /app，不再是空渲染页', () => {
    expect(router).toContain("{ path: '/home', name: 'studio.start', redirect: '/app' }")
    expect(router).not.toContain("component: { render: () => null }")
  })

  it('守卫：已持 key 访问登录页跳过重定向 → /app', () => {
    expect(router).toContain(`next(resolved === '/hermes/chat' ? '/app' : resolved)`)
  })

  it('守卫：非 superadmin 访问受限页兜底 → /app', () => {
    expect(router).toContain(`next('/app')`)
  })

  it('LoginView 表单登录落点 → /app', () => {
    expect(loginView).toContain(`return resolved === "/hermes/chat" ? "/app" : resolved;`)
  })

  it('历史落点字面量已全部退位（cockpit/ide 不再作登录落点）', () => {
    expect(router).not.toContain(`? '/hermes/cockpit' : resolved)`)
    expect(router).not.toContain(`next('/hermes/cockpit')`)
    expect(router).not.toContain(`? '/ide' : resolved)`)
    expect(router).not.toContain(`next('/ide')`)
    expect(loginView).not.toContain(`? "/ide" : resolved;`)
  })
})
