// overlay/custom/__tests__/ycode-deps-security-021.test.ts
// 守门：zcode-patch 021（2026-12-22 Ycode 依赖三次刷新，规格 2026-12-22-ycode-deps-security-refresh）。
// 只读文件、不加载 zcode 源码——根测试面在全新检出与持续集成里没有 zcode 依赖，加载源码的断言
// 会把根测试面绑到「依赖已装」这个前提上。zcode 树缺席（未克隆环境）时整组跳过并说明原因。
import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'fs'
import { resolve } from 'path'

const OVERLAY_ROOT = resolve(__dirname, '../..')
const ZCODE_ROOT = resolve(OVERLAY_ROOT, 'vendor', 'zcode')
const SERIES = resolve(OVERLAY_ROOT, 'zcode-patches', 'series')
const PATCH_021 = resolve(OVERLAY_ROOT, 'zcode-patches', '021-deps-security-overrides-20261222.patch')

// 021 落下的 12 条钉值（规格「做法」表）。既有钉值原位抬 5 条、新增 8 条选择器，合计 13 行新增、
// 其中 @ai-sdk/provider-utils@4 只是行尾逗号变化的上下文行，值不变，不在本表内。
const PINS: Record<string, string> = {
  'parse5': '8.1.1',
  'parse5-htmlparser2-tree-adapter@7': '8.0.2',
  'parse5-parser-stream@7': '8.1.1',
  'hast-util-from-html@2': '2.1.0',
  'hast-util-raw@9': '9.2.2',
  'protobufjs@7': '7.6.6',
  'semver@7': '7.8.6',
  'semver@6': '6.3.2',
  'vite@7': '7.3.8',
  'vite@8': '8.1.7',
  'fast-xml-parser@5': '5.12.1',
  'http-cache-semantics@4': '4.3.0',
  'tar@7': '7.5.24',
}

/** 锁文件顶部 overrides 段：`  'selector': version` 或 `  selector: version`（到第一个空行为止）。 */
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

/** 锁文件 packages 段里某个包的全部版本（不带 peer 后缀）。 */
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

describe('zcode-patch 021：Ycode 依赖三次刷新', () => {
  const hasTree = existsSync(resolve(ZCODE_ROOT, 'package.json'))
  const injected = hasTree && existsSync(resolve(ZCODE_ROOT, 'packages/zcode-cua/node-backend.js'))

  it('series 登记 021 且补丁文件在位', () => {
    const active = readFileSync(SERIES, 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
    expect(active.filter((p) => p.startsWith('021-deps-'))).toEqual(['021-deps-security-overrides-20261222.patch'])
    expect(existsSync(PATCH_021)).toBe(true)
    const text = readFileSync(PATCH_021, 'utf8')
    const targets = [...text.matchAll(/^diff --git a\/(.+?) b\//gm)].map((m) => m[1])
    // 依赖刷新只许改这两处
    expect([...targets].sort()).toEqual(['package.json', 'pnpm-lock.yaml'])
  })

  it('补丁的覆盖项段新增行恰好是 12 条钉值（多一条少一条都红）', () => {
    const text = readFileSync(PATCH_021, 'utf8')
    const manifestHunk = text.slice(text.indexOf('diff --git a/package.json '), text.indexOf('diff --git a/pnpm-lock.yaml '))
    const added = [...manifestHunk.matchAll(/^\+\s+"([^"]+)": "([^"]+)",?$/gm)].map((m) => [m[1], m[2]] as const)
    // @ai-sdk/provider-utils@4 是行尾逗号变化的上下文行，值不变
    expect(added.filter(([s]) => s === '@ai-sdk/provider-utils@4')).toEqual([['@ai-sdk/provider-utils@4', '4.0.69']])
    expect(Object.fromEntries(added.filter(([s]) => s !== '@ai-sdk/provider-utils@4'))).toEqual(PINS)
  })

  it.skipIf(!hasTree)('注入态：12 条钉值在 package.json 与锁文件顶部覆盖项里', () => {
    const manifest = JSON.parse(readFileSync(resolve(ZCODE_ROOT, 'package.json'), 'utf8')) as { pnpm?: { overrides?: Record<string, string> } }
    const lock = readFileSync(resolve(ZCODE_ROOT, 'pnpm-lock.yaml'), 'utf8')
    const ov = lockOverrides(lock)
    for (const [selector, version] of Object.entries(PINS)) {
      if (injected) {
        expect(manifest.pnpm?.overrides?.[selector], `${selector} 未写入注入态 package.json——021 未注入？先 npm run inject`).toBe(version)
        expect(ov.get(selector), `${selector} 未出现在注入态锁文件顶部覆盖项`).toBe(version)
      } else {
        // 干净树（未注入）不应带着 021 新增的选择器：说明有人绕过补丁通道直接改了 vendor
        expect(manifest.pnpm?.overrides?.[selector] ?? null, `干净树上已有新增覆盖项 ${selector}——vendor 基线被直接改动`).not.toBe(version)
      }
    }
  })

  it.skipIf(!injected)('注入态：parse5 族在锁文件里只剩 8.x，cheerio 解析到 parse5 8.1.1', () => {
    const lock = readFileSync(resolve(ZCODE_ROOT, 'pnpm-lock.yaml'), 'utf8')
    expect(packageVersions(lock, 'parse5')).toEqual(['8.1.1'])
    expect(packageVersions(lock, 'parse5-htmlparser2-tree-adapter')).toEqual(['8.0.2'])
    expect(packageVersions(lock, 'parse5-parser-stream')).toEqual(['8.1.1'])
    expect(packageVersions(lock, 'hast-util-from-html')).toEqual(['2.1.0'])
    // cheerio 自己声明 parse5 ^7.3.0；覆盖项生效后它的快照依赖解析到 8.1.1
    const snap = lock.slice(lock.indexOf('\nsnapshots:\n') + 1)
    // 快照块 = 从该键到下一个二级键（2 空格缩进）之前；块内先有 4 空格的 dependencies: 行，依赖行是 6 空格
    const start = snap.indexOf('\n  cheerio@1.2.0:\n')
    expect(start, '锁文件缺 cheerio@1.2.0 快照').toBeGreaterThan(-1)
    const rest = snap.slice(start + 1)
    // 下一个二级键 = 换行后恰好两个空格、第三个字符不是空格（4 空格与 6 空格的缩进行也以「换行＋两空格」开头，不能当边界）
    const nextKey = /\n {2}(?! )/.exec(rest.slice(1))
    const block = rest.slice(0, nextKey ? 1 + nextKey.index : undefined)
    expect(block).toMatch(/^ {6}parse5: 8\.1\.1$/m)
    expect(block).toMatch(/^ {6}parse5-htmlparser2-tree-adapter: 8\.0\.2$/m)
    expect(block).toMatch(/^ {6}parse5-parser-stream: 8\.1\.1$/m)
  })

  it.skipIf(!injected)('注入态：重解析的形状约束——不同包名数与阶段 0 快照相同、包条目只少 1、tar 8 与 semver 5 未被连带改动', () => {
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
    // 阶段 0（重解析前）实测：包条目 2473、不同包名 1994。覆盖项合并了同名多版本：parse5 2→1、entities 4→3、
    // semver 4→3（各少 1 条），domhandler 与 domelementtype 各多 1 条给适配器 8 用——净少 1 条，没有包被整个移除。
    expect(names.size).toBe(1994)
    expect(entries).toBe(2472)
    expect(packageVersions(lock, 'tar')).toEqual(['7.5.24', '8.1.5'])
    expect(packageVersions(lock, 'semver')).toEqual(['5.7.2', '6.3.2', '7.8.6'])
  })
})
