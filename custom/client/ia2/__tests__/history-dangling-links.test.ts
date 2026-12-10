// overlay/custom/client/ia2/__tests__/history-dangling-links.test.ts
// patch 539 守门（2026-10-02 IDE Fork 走查实锤的悬空链接根治）：
// ①series 登记 ②补丁签名（-行含 hermes/history 路由 × +行含 /app/history）
// ③注入树两文件零残留 hermes/history 悬空引用（#/hermes/history 与
//   name:'hermes.history' 导航均不得再现）
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { upstreamPath } from '../../../test/upstream-root'

const OVERLAY_ROOT = resolve(__dirname, '../../../..')
const UP = upstreamPath('hermes-studio')
function read(rel: string): string {
  return readFileSync(resolve(UP, rel), 'utf8')
}

describe('patch 539：/hermes/history 悬空链接根治', () => {
  it('series 已登记 539', () => {
    expect(readFileSync(resolve(OVERLAY_ROOT, 'patches/series'), 'utf8')).toContain('539-client-history-dangling-links-fix.patch')
  })

  it('补丁内容签名：8 处改向（3 链接+4 内部导航+openHistorySession，2026-10-03 回归补遗）指向 /app/history', () => {
    const patch = readFileSync(resolve(OVERLAY_ROOT, 'patches/539-client-history-dangling-links-fix.patch'), 'utf8')
    const plus = patch.split('\n').filter(l => l.startsWith('+') && !l.startsWith('+++'))
    expect(plus.filter(l => l.includes('/app/history'))).toHaveLength(8)
    const minus = patch.split('\n').filter(l => l.startsWith('-') && !l.startsWith('---'))
    expect(minus.filter(l => l.includes('hermes/history') || l.includes("'hermes.history'"))).toHaveLength(7)
    // 改向后的新增行不得再按悬空路由名导航
    expect(plus.filter(l => l.includes("name: 'hermes.history"))).toHaveLength(0)
  })

  it('patch 551 补遗守门：openDefaultHistorySession/buildHistorySessionUrl 两处同名 push 改路径式', () => {
    const patch = readFileSync(resolve(OVERLAY_ROOT, 'patches/551-history-session-name-dangling-fix.patch'), 'utf8')
    expect(readFileSync(resolve(OVERLAY_ROOT, 'patches/series'), 'utf8')).toContain('551-history-session-name-dangling-fix.patch')
    const plus = patch.split('\n').filter(l => l.startsWith('+') && !l.startsWith('+++'))
    expect(plus.filter(l => l.includes('/app/history/session/'))).toHaveLength(2)
    expect(plus.filter(l => l.includes("name: 'hermes.historySession'"))).toHaveLength(0)
    const minus = patch.split('\n').filter(l => l.startsWith('-') && !l.startsWith('---'))
    expect(minus.filter(l => l.includes("name: 'hermes.historySession'"))).toHaveLength(2)
  })

  it('patch 541 死导航清族：PageSidebarNav/Rail 零 hermes.history 导航（走查复现修复）', () => {
    const patch541 = readFileSync(resolve(OVERLAY_ROOT, 'patches/541-history-deadnav-family-fix.patch'), 'utf8')
    expect(readFileSync(resolve(OVERLAY_ROOT, 'patches/series'), 'utf8')).toContain('541-history-deadnav-family-fix.patch')
    // v0.8.40 重锚：上游整删 useStarInvitation.ts（star 邀请面拆除，#3976），该段随文件消亡；
    // star 拆除把 openHistory 的悬空路由名导航留在 PageSidebarNav.vue（:36），补丁追加第三段
    // 路径化它。守门断言：死文件段已摘、路径化两段都在。
    expect(patch541).not.toContain('useStarInvitation')
    expect(patch541).toContain("route: 'ia2.collabHistory'")
    expect(patch541).toContain("router.push('/app/history')")
    expect(() => read('packages/client/src/composables/useStarInvitation.ts')).toThrow()
    const nav = read('packages/client/src/components/layout/PageSidebarNav.vue')
    expect(nav).not.toContain("name: 'hermes.history'")
    const rail = read('packages/client/src/components/layout/StudioNavigationRail.vue')
    expect(rail).not.toContain("route: 'hermes.history'")
  })

  it('注入树零残留：MessageList/HistoryView 不再产出 /hermes/history 引用', () => {
    const ml = read('packages/client/src/components/hermes/chat/MessageList.vue')
    expect(ml).not.toContain('#/hermes/history')
    expect(ml).toContain('#/app/history')
    const hv = read('packages/client/src/views/hermes/HistoryView.vue')
    expect(hv).not.toContain("name: 'hermes.history'")
    expect(hv.match(/router\.replace\('\/app\/history'\)/g)?.length).toBeGreaterThanOrEqual(4)
  })
})
