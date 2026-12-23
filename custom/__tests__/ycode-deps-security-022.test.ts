// overlay/custom/__tests__/ycode-deps-security-022.test.ts
// 守门：zcode-patch 022（2026-12-23 Ycode 依赖四次刷新，规格 2026-12-22-tech-ledger-refresh-studio-v0848 变更 10）。
// 只读文件、不加载 zcode 源码——根测试面在全新检出与持续集成里没有 zcode 依赖，加载源码的断言
// 会把根测试面绑到「依赖已装」这个前提上。zcode 树缺席（未克隆环境）时整组跳过并说明原因。
import { describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'fs'
import { resolve } from 'path'

const OVERLAY_ROOT = resolve(__dirname, '../..')
const ZCODE_ROOT = resolve(OVERLAY_ROOT, 'vendor', 'zcode')
const SERIES = resolve(OVERLAY_ROOT, 'zcode-patches', 'series')
const PATCH_022 = resolve(OVERLAY_ROOT, 'zcode-patches', '022-deps-security-overrides-20261223.patch')

// 022 落下的钉值：axios@1 原位抬到 1.22.0、es-toolkit@1 新增 1.54.0；另两条是把 013 钉的既有覆盖项原位抬到修复版本
// （hono 的 GHSA-fchq-xxfc-3c5m、postcss-selector-parser 的 GHSA-67xj-gfww-g738，两条通告都是 2026-12-22 傍晚发布的）。
const PINS: Record<string, string> = {
  'axios@1': '1.22.0', 'es-toolkit@1': '1.54.0', 'hono@4': '4.13.26', 'shadcn>postcss-selector-parser': '7.1.8',
}
// 原位抬值的三个选择器在补丁里以 - 行带着 013 钉的旧值
const RAISED_FROM: Record<string, string> = { 'axios@1': '1.20.0', 'hono@4': '4.13.16', 'shadcn>postcss-selector-parser': '7.1.6' }
// 删掉 cheerio 声明的两个包（Ycode 源码对 cheerio 零导入，domutils 在生产面唯一的引入路径就是它们）。
// 锁文件里它们是 importers 段的两个导入方（目录路径），补丁里它们是各自的 package.json。
const CHEERIO_IMPORTERS = ['apps/zcode-cli/packages/adapters', 'apps/zcode-cli/packages/core']
const CHEERIO_REMOVED_FROM = CHEERIO_IMPORTERS.map((importer) => `${importer}/package.json`)
const CHEERIO_LINE = '    "cheerio": "^1.0.0",'

/** 锁文件顶部 overrides 段：`  selector: version`（到第一个空行为止）。 */
function lockOverrides(lock: string): Map<string, string> {
  const out = new Map<string, string>()
  const start = lock.indexOf('\noverrides:\n')
  expect(start, '锁文件缺 overrides 段').toBeGreaterThan(-1)
  const body = lock.slice(start + '\noverrides:\n'.length)
  for (const line of body.split('\n')) {
    if (line.trim() === '') break
    const m = /^ {2}'?([^':]+)'?: (\S+)$/.exec(line)
    if (m) out.set(m[1], m[2])
  }
  return out
}

/** 锁文件 packages 段里某个包的全部版本。 */
function packageVersions(lock: string, name: string): string[] {
  const out: string[] = []
  let section = ''
  for (const line of lock.split('\n')) {
    if (line === 'packages:' || line === 'snapshots:') { section = line; continue }
    if (section !== 'packages:') continue
    const key = line.replace(/:$/, '').trim()
    if (key.startsWith(`${name}@`)) out.push(key.slice(name.length + 1))
  }
  return out.sort()
}

/** 锁文件 importers 段里某个导入方的整块（从它的二级键到下一个二级键之前）。 */
function importerBlock(lock: string, importer: string): string {
  const start = lock.indexOf(`\n  ${importer}:\n`)
  expect(start, `锁文件缺导入方 ${importer}`).toBeGreaterThan(-1)
  const rest = lock.slice(start + 1)
  // 下一个二级键 = 换行后恰好两个空格、第三个字符不是空格
  const nextKey = /\n {2}(?! )/.exec(rest.slice(1))
  return rest.slice(0, nextKey ? 1 + nextKey.index : undefined)
}

describe('zcode-patch 022：Ycode 依赖四次刷新', () => {
  const hasTree = existsSync(resolve(ZCODE_ROOT, 'package.json'))
  const injected = hasTree && existsSync(resolve(ZCODE_ROOT, 'packages/zcode-cua/node-backend.js'))

  it('series 登记 022 且补丁文件在位，只改这四个文件', () => {
    const active = readFileSync(SERIES, 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
    expect(active.filter((p) => p.startsWith('022-deps-'))).toEqual(['022-deps-security-overrides-20261223.patch'])
    expect(existsSync(PATCH_022)).toBe(true)
    const text = readFileSync(PATCH_022, 'utf8')
    const targets = [...text.matchAll(/^diff --git a\/(.+?) b\//gm)].map((m) => m[1])
    expect([...targets].sort()).toEqual(['apps/zcode-cli/packages/adapters/package.json', 'apps/zcode-cli/packages/core/package.json', 'package.json', 'pnpm-lock.yaml'])
  })

  it('根清单那一段：axios@1 与 013 钉的 hono@4、shadcn>postcss-selector-parser 原位抬值（- 行带旧值），新增 es-toolkit@1 1.54.0；http-cache-semantics@4 只是行尾多了逗号', () => {
    const text = readFileSync(PATCH_022, 'utf8')
    const manifestHunk = text.slice(text.indexOf('diff --git a/package.json '), text.indexOf('diff --git a/apps/zcode-cli/'))
    const added = [...manifestHunk.matchAll(/^\+\s+"([^"]+)": "([^"]+)",?$/gm)].map((m) => [m[1], m[2]] as const)
    expect(Object.fromEntries(added.filter(([s]) => s !== 'http-cache-semantics@4'))).toEqual(PINS)
    expect(added.filter(([s]) => s === 'http-cache-semantics@4')).toEqual([['http-cache-semantics@4', '4.3.0']])
    const removed = [...manifestHunk.matchAll(/^-\s+"([^"]+)": "([^"]+)",?$/gm)].map((m) => [m[1], m[2]] as const)
    expect(Object.fromEntries(removed.filter(([s]) => s !== 'http-cache-semantics@4'))).toEqual(RAISED_FROM)
  })

  it('两个 CLI 包清单那两段：各删一行 cheerio 声明，不新增任何行', () => {
    const text = readFileSync(PATCH_022, 'utf8')
    for (const rel of CHEERIO_REMOVED_FROM) {
      const start = text.indexOf(`diff --git a/${rel} `)
      expect(start, `补丁缺 ${rel} 的块`).toBeGreaterThan(-1)
      const end = text.indexOf('diff --git a/', start + 10)
      const hunk = text.slice(start, end === -1 ? undefined : end)
      expect([...hunk.matchAll(/^-([^-].*)$/gm)].map((m) => m[1])).toEqual([CHEERIO_LINE])
      expect([...hunk.matchAll(/^\+([^\+].*)$/gm)]).toEqual([])
    }
  })

  it.skipIf(!hasTree)('注入态：两条钉值在 package.json 与锁文件顶部覆盖项里；干净树上没有它们', () => {
    const manifest = JSON.parse(readFileSync(resolve(ZCODE_ROOT, 'package.json'), 'utf8')) as { pnpm?: { overrides?: Record<string, string> } }
    const lock = readFileSync(resolve(ZCODE_ROOT, 'pnpm-lock.yaml'), 'utf8')
    const ov = lockOverrides(lock)
    for (const [selector, version] of Object.entries(PINS)) {
      if (injected) {
        expect(manifest.pnpm?.overrides?.[selector], `${selector} 未写入注入态 package.json——022 未注入？先 npm run inject`).toBe(version)
        expect(ov.get(selector), `${selector} 未出现在注入态锁文件顶部覆盖项`).toBe(version)
      } else {
        // 干净树（未注入）不应带着 022 的钉值：说明有人绕过补丁通道直接改了 vendor
        expect(manifest.pnpm?.overrides?.[selector] ?? null, `干净树上已有 ${selector} 的钉值——vendor 基线被直接改动`).not.toBe(version)
      }
    }
  })

  it.skipIf(!injected)('注入态：axios 与 es-toolkit 各只剩修复版本，hono 与 postcss-selector-parser 的 7.x 支线是修复版本；adapters 与 core 不再声明 cheerio', () => {
    const lock = readFileSync(resolve(ZCODE_ROOT, 'pnpm-lock.yaml'), 'utf8')
    expect(packageVersions(lock, 'axios')).toEqual(['1.22.0'])
    expect(packageVersions(lock, 'es-toolkit')).toEqual(['1.54.0'])
    expect(packageVersions(lock, 'hono')).toEqual(['4.13.26'])
    // 6.x 支线由 014 钉在 6.1.5，不在通告范围（>=7.0.0 <7.1.8）内
    expect(packageVersions(lock, 'postcss-selector-parser')).toEqual(['6.1.5', '7.1.8'])
    for (const importer of CHEERIO_IMPORTERS) {
      expect(importerBlock(lock, importer)).not.toMatch(/^ {6}'?cheerio'?:/m)
    }
    // cheerio 本身还留在锁文件里：webdriverio 9.27.0 的开发依赖带着它，不进生产面
    expect(packageVersions(lock, 'cheerio')).toEqual(['1.2.0'])
  })

  it.skipIf(!injected)('注入态：重解析的形状约束——包条目数与不同包名数同 021 之后（没有包被增删）', () => {
    const lock = readFileSync(resolve(ZCODE_ROOT, 'pnpm-lock.yaml'), 'utf8')
    let section = ''
    let entries = 0
    const names = new Set<string>()
    for (const line of lock.split('\n')) {
      if (line === 'packages:' || line === 'snapshots:') { section = line; continue }
      if (section === 'packages:' && /^ {2}\S.*:$/.test(line)) {
        entries += 1
        const key = line.replace(/:$/, '').trim()
        names.add(key.slice(0, key.lastIndexOf('@')))
      }
    }
    // 021 之后实测：包条目 2472、不同包名 1994。022 换四个包的版本（axios、hono、es-toolkit、
    // postcss-selector-parser@7）并删 adapters/core 两处 cheerio 声明，条目数与包名数不变。
    expect(names.size).toBe(1994)
    expect(entries).toBe(2472)
  })

  it('Ycode 源码对 cheerio 零导入（删声明的依据；哪天有人真用上了，这里先红）', () => {
    // 退出码 0＝有匹配、1＝零匹配；别的退出码是 git 自己出错，不能当成零匹配放行
    let out = ''
    let status = 0
    try {
      out = execFileSync('git', ['-C', OVERLAY_ROOT, 'grep', '-lE', "(from|require\\()[[:space:]]*['\"]cheerio['\"]", '--', 'vendor/zcode', ':!vendor/zcode/pnpm-lock.yaml', ':!vendor/zcode/apps/zcode-cli/pnpm-lock.yaml', ':!vendor/zcode/third-party'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    } catch (e) {
      status = (e as { status?: number }).status ?? -1
    }
    if (status !== 0 && status !== 1) throw new Error(`git grep 退出码 ${status}，无法判定`)
    expect(out.trim(), `以下文件导入了 cheerio，声明不能删：\n${out}`).toBe('')
  })
})
