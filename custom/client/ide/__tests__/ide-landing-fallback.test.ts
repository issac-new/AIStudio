// overlay/custom/client/ide/__tests__/ide-landing-fallback.test.ts
// 守门（2026-09-17 24h 评审）：patch 276/277 登录守卫硬指向 /ide，
// features.ide 关闭时 bootstrap 必须注册 /ide 重定向兜底，否则登录后
// 命中无匹配路由白屏。
// 2026-09-18 统一导航 Task 5：兜底目标 /hermes/cockpit 已是死路由，改指 /app。
// @vitest-environment jsdom
// 2026-09-29：bootstrap→上游 router/index.ts 模块级 createWebHashHistory 需要 location——
// 环境钉 tgu 注入树（OVERLAY_UPSTREAM_ROOT）后 import 链必达，无 DOM 必炸。
import { describe, it, expect, beforeEach, vi } from 'vitest'

const featuresState = vi.hoisted(() => ({
  ide: true,
  matrixChat: false,
  kanbanEnhancements: false,
  branding: false,
  cockpit: false,
}))
vi.mock('../../../../config/features', () => ({ features: featuresState }))

const routerStubs = vi.hoisted(() => ({ addRoute: vi.fn() }))
// bootstrap 只经 @ 别名引入上游 router，mock 这一个模块号即可。原先另有一条按相对路径
// （上五级进旧兄弟 upstream）的 mock，没有任何代码经那个模块号引入——2026-12-23 复盘批
// 变更 6 删除。
vi.mock('@/router', () => ({ default: routerStubs }))

const ia2Stubs = vi.hoisted(() => ({
  registerIa2: vi.fn(async () => {}),
}))
vi.mock('../../../../custom/client/ia2', () => ia2Stubs)

const ideStubs = vi.hoisted(() => ({ registerIde: vi.fn(async () => {}) }))
vi.mock('../../../../custom/client/ide', () => ideStubs)

import { bootstrapClient } from '../../../../registries/client/bootstrap'

describe('bootstrap /ide 落点兜底', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('features.ide 开启：走 registerIde，不注册重定向', async () => {
    featuresState.ide = true
    await bootstrapClient({} as never)
    expect(ideStubs.registerIde).toHaveBeenCalledTimes(1)
    expect(routerStubs.addRoute).not.toHaveBeenCalledWith(expect.objectContaining({ path: '/ide' }))
  })

  it('features.ide 关闭：注册 /ide → /app 重定向兜底', async () => {
    featuresState.ide = false
    await bootstrapClient({} as never)
    expect(ideStubs.registerIde).not.toHaveBeenCalled()
    expect(routerStubs.addRoute).toHaveBeenCalledWith({ path: '/ide', redirect: '/app' })
  })
})
