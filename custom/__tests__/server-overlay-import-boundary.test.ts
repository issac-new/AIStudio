// 覆盖层服务端源文件的相对导入边界守门（规格 docs/superpowers/specs/2026-12-12-release-chain-live-closeout）。
// 背景：custom/server 经符号链接进入上游服务端代码树参与类型检查（packages/server/src/custom →
// custom/server，见 scripts/inject.mjs）。那条类型检查按链接后的路径解析相对导入，落到 custom/ 之外
// 的相对导入在上游树里解析不到。2026-12-11 批五的 API 面枚举器用 ../../../registries/… 引仓根登记表，
// 上游服务端类型检查报 TS2307，而回归矩阵里没有任何一面跑这条检查，直到 v1.0.31 发版链的完整构建
// 一步才暴露。这里用一次静态扫描把同一条约束前移到根测试面：custom/server 下的非测试源文件，
// 相对导入不得落到 custom/ 之外。
// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'

const root = resolve(import.meta.dirname, '../..')
const overlayCustom = resolve(root, 'custom')
const serverDir = join(overlayCustom, 'server')

// 相对导入的四种写法：from、动态 import()、副作用 import、只导入类型（同样走 from）。
const RELATIVE_IMPORT = /(?:\bfrom\s+|\bimport\s*\(\s*|^\s*import\s+)['"](\.[^'"]+)['"]/gm

function isTestFile(file: string): boolean {
  return file.endsWith('.test.ts') || file.includes(`${sep}__tests__${sep}`)
}

function* walk(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) yield* walk(full)
    else if (entry.isFile()) yield full
  }
}

/** 相对导入是否落到 custom/ 之外。纯字面解析，不看符号链接——约束本身就是按真实路径写的。 */
export function escapesOverlayCustom(fromFile: string, specifier: string, base = overlayCustom): boolean {
  const target = resolve(dirname(fromFile), specifier)
  return !(target === base || target.startsWith(base + sep))
}

function collectViolations(): Array<{ file: string; specifier: string }> {
  const violations: Array<{ file: string; specifier: string }> = []
  let scanned = 0
  for (const file of walk(serverDir)) {
    if (!file.endsWith('.ts') || isTestFile(file)) continue
    scanned += 1
    const text = readFileSync(file, 'utf8')
    for (const match of text.matchAll(RELATIVE_IMPORT)) {
      if (escapesOverlayCustom(file, match[1]!)) violations.push({ file: relative(root, file), specifier: match[1]! })
    }
  }
  expect(scanned).toBeGreaterThan(100) // 扫描面失联（目录改名）时不许空转通过
  return violations
}

describe('覆盖层服务端源文件的相对导入边界', () => {
  it('custom/server 下的非测试源文件没有落到 custom/ 之外的相对导入', () => {
    expect(collectViolations()).toEqual([])
  })

  it('判界：留在 custom/ 内的不算，上到仓根或更外层的算，兄弟前缀目录不算在内', () => {
    const shallow = join(serverDir, 'platform', 'x.ts')
    const nested = join(serverDir, 'platform', 'authz', 'x.ts')
    expect(escapesOverlayCustom(shallow, './authz/route-guard')).toBe(false)
    expect(escapesOverlayCustom(nested, '../../../platform/contracts/identity')).toBe(false)
    expect(escapesOverlayCustom(shallow, '../../../registries/server/platform-route-policy')).toBe(true)
    expect(escapesOverlayCustom(nested, '../../../../../etc/x')).toBe(true)
    expect(escapesOverlayCustom(shallow, '../custom-other/x', join(root, 'a', 'custom'))).toBe(true)
  })

  it('导入写法的识别：from、动态 import、副作用 import 都算', () => {
    const text = [
      "import { a } from '../../../registries/a'",
      "export { b } from '../../../registries/b'",
      "const c = () => import('../../../registries/c')",
      "import '../../../registries/d'",
      "import type { E } from './e'",
    ].join('\n')
    expect([...text.matchAll(RELATIVE_IMPORT)].map((m) => m[1])).toEqual([
      '../../../registries/a',
      '../../../registries/b',
      '../../../registries/c',
      '../../../registries/d',
      './e',
    ])
  })
})
