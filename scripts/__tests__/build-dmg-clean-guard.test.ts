// 打包脚本清理守卫（规格 2026-12-09-critical-retro-batch1-stop-loss 变更 10）。
// build-dmg.mjs 是顶层副作用脚本（一导入就开跑打包），不能在测试里执行，只做源码断言：
// inject --clean 非零后必须中止，且中止发生在任何 vendor 树还原动作之前。
// 背景：inject --clean 在 8647 有服务在听时拒绝执行（2026-10-13 带服清理污染 SQLite
// schema 缓存的事故闸）；此前 build-dmg 吞掉这个非零继续，随后的 tracked restore 照样
// 在带服状态下改写 vendor 树，把那道闸整个绕开。
// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const ROOT = resolve(__dirname, '../..')

function source(): string {
  return readFileSync(join(ROOT, 'scripts/build-dmg.mjs'), 'utf8')
}

describe('build-dmg 清理失败即中止', () => {
  it('inject --clean 非零的分支以 process.exit(1) 结束，不再「继续」', () => {
    const src = source()
    const cleanAt = src.indexOf("run('node scripts/inject.mjs --clean', overlayRoot, 'clean previous inject state');")
    expect(cleanAt).toBeGreaterThan(-1)
    const catchAt = src.indexOf('} catch {', cleanAt)
    expect(catchAt).toBeGreaterThan(cleanAt)
    const catchEnd = src.indexOf('\n}\n', catchAt)
    const body = src.slice(catchAt, catchEnd)
    expect(body).toContain('process.exit(1)')
    expect(src).not.toMatch(/clean 非零退出[^\n]*继续/)
  })

  it('中止发生在任何 vendor 树还原动作之前', () => {
    const src = source()
    const abortAt = src.indexOf('process.exit(1);', src.indexOf("inject.mjs --clean"))
    for (const label of [
      "'restore upstream tracked files (vendor pathspec)'",
      "'restore upstream tracked files'",
      "'isolated mode: hard-clean untracked (keep node_modules)'",
      "'ensure-injected → inject patches → upstream'",
    ]) {
      expect(src.indexOf(label), `清理之后的步骤 ${label} 须在中止点之后`).toBeGreaterThan(abortAt)
    }
  })
})
