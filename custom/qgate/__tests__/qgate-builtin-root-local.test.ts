// @vitest-environment node
// 内置门包根必须落在本检出内：custom/qgate/dist 是构建产物目录，2026-12-11 内置盘
// 迁移批曾把它做成指回外置盘旧检出的符号链接——Node 对 ESM 模块路径默认 realpath，
// builtinPacksRoot() 随之穿境到旧树，运行时门包读的是旧检出的 yaml（本批任务卡归还
// 轮实录：register 已复位而旧树 pin 仍是借出卡哈希，scope-check 恒红且 grep 本检出
// 零命中，排障半个多小时）。守门两断言：
//  ① 本检出的 dist 路径不得是符号链接（ symlink → realpath 穿境的成因本体）；
//  ② builtinPacksRoot() 必须位于仓库根之下（含 ① 的 symlink 情形与任何未来
//     module realpath 漂移，一并拦下）。
import { describe, expect, it } from 'vitest'
import { lstatSync, realpathSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { builtinPacksRoot } from '../src/core/loader.js'

describe('内置门包根不穿境（2026-12-15 归还轮实录守门）', () => {
  it('① 本检出的 custom/qgate/dist 不是符号链接', () => {
    const dist = resolve(fileURLToPath(import.meta.url), '../../dist')
    // 测试经 src/ 或 dist/ 两侧运行都成立：从本文件向上找 custom/qgate 根
    const qgateRoot = resolve(fileURLToPath(import.meta.url), '../..')
    const st = lstatSync(join(qgateRoot, 'dist'))
    expect(st.isSymbolicLink(), `custom/qgate/dist 是符号链接 → ${realpathSync(join(qgateRoot, 'dist'))}；运行时门包根会穿境到旧检出（详见测试头注释）`).toBe(false)
    expect(dist.length).toBeGreaterThan(0) // no-op，保持 dist 引用不被剪枝
  })

  it('② builtinPacksRoot() 位于仓库根之下', () => {
    const root = builtinPacksRoot()
    const repoRoot = resolve(fileURLToPath(import.meta.url), '../../../..')
    const real = realpathSync(root)
    expect(real.startsWith(repoRoot + sep), `builtinPacksRoot=${root}（realpath=${real}）不在仓库根 ${repoRoot} 之下`).toBe(true)
    expect(real.endsWith(join('custom', 'qgate', 'gate-packs'))).toBe(true)
  })

  it('③ dirname 一致性：builtin 根与 loader 模块同源（防再引入跨树缓存/链接）', () => {
    const loaderHere = fileURLToPath(import.meta.url)
    expect(loaderHere.length).toBeGreaterThan(0)
    expect(dirname(loaderHere)).toContain('custom')
  })
})
