// 代码知识事实层守门（2026-12-18 L053）：确定性抽取的符号/导入/环境变量映射，
// 以及有界扫描的 scope 逃逸拒绝、跳过目录、超限截断披露。
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { extractCodeFacts, scanRepoFacts } from '../code-facts'

const APP_TS = [
  "import { readFileSync } from 'node:fs'",
  "import { helper } from './util'",
  "import { x } from './sub'",
  '',
  'export function main(): void {',
  '  const token = process.env.API_TOKEN',
  "  readFileSync(token ?? '')",
  '}',
  '',
  'const internal = () => 1',
  'export const run = () => {',
  '  return import.meta.env.VITE_FLAG',
  '}',
  'export interface Config { a: string }',
  "export type Mode = 'a' | 'b'",
  'export enum Level { Low = 1 }',
  'export class Service {}',
].join('\n')

const UTIL_TS = ['export function helper() {', '  return 1', '}', 'const plain = 2'].join('\n')

const SUB_INDEX_TS = 'export const x = 1\n'

const INDEX_TS = "export { main } from './app'\n"

const PY_HELPER = ['def thing():', '    return 1'].join('\n')

const PY_TOOL = [
  'import os',
  'from .helper import thing',
  'from json import loads',
  '',
  'def run_tool():',
  "    return os.environ.get('TOOL_KEY')",
  '',
  'class Worker:',
  '    pass',
].join('\n')

const VUE = [
  '<script setup lang="ts">',
  "import { helper } from './util'",
  'function greet() { return helper() }',
  '</script>',
  '<template><div>{{ greet() }}</div></template>',
].join('\n')

function fixtureFiles(): Array<{ path: string; content: string }> {
  return [
    { path: 'src/app.ts', content: APP_TS },
    { path: 'src/util.ts', content: UTIL_TS },
    { path: 'src/sub/index.ts', content: SUB_INDEX_TS },
    { path: 'src/index.ts', content: INDEX_TS },
    { path: 'src/py/helper.py', content: PY_HELPER },
    { path: 'src/py/tool.py', content: PY_TOOL },
    { path: 'src/Comp.vue', content: VUE },
  ]
}

let dir = ''
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'code-facts-')) })
afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

describe('extractCodeFacts：纯函数确定性抽取', () => {
  it('抽取文件/符号/导入/环境变量映射，证据行号精确', () => {
    const facts = extractCodeFacts(fixtureFiles(), { root: '/repo', scope: 'src', generatedAt: '2026-12-18T00:00:00Z' })
    expect(facts.available).toBe(true)
    expect(facts.files).toHaveLength(7)
    expect(facts.stats.byLanguage).toEqual({ ts: 4, py: 2, vue: 1 })

    const sym = (path: string, name: string) => facts.symbols.find((s) => s.path === path && s.name === name)
    expect(sym('src/app.ts', 'main')).toMatchObject({ kind: 'function', exported: true, line: 5 })
    expect(sym('src/app.ts', 'internal')).toMatchObject({ kind: 'const', exported: false, line: 10 })
    expect(sym('src/app.ts', 'run')).toMatchObject({ kind: 'const', exported: true, line: 11 })
    expect(sym('src/app.ts', 'Config')).toMatchObject({ kind: 'interface', exported: true, line: 14 })
    expect(sym('src/app.ts', 'Mode')).toMatchObject({ kind: 'type', exported: true, line: 15 })
    expect(sym('src/app.ts', 'Level')).toMatchObject({ kind: 'enum', exported: true, line: 16 })
    expect(sym('src/app.ts', 'Service')).toMatchObject({ kind: 'class', exported: true, line: 17 })
    expect(sym('src/util.ts', 'helper')).toMatchObject({ kind: 'function', exported: true, line: 1 })
    expect(sym('src/sub/index.ts', 'x')).toMatchObject({ kind: 'const', exported: true, line: 1 })
    expect(sym('src/py/tool.py', 'run_tool')).toMatchObject({ kind: 'def', exported: true, line: 5 })
    expect(sym('src/py/tool.py', 'Worker')).toMatchObject({ kind: 'class', exported: true, line: 8 })
    expect(sym('src/Comp.vue', 'greet')).toMatchObject({ kind: 'function', exported: false, line: 3 })
    // 非函数式普通常量不进符号表（减少噪声）
    expect(sym('src/util.ts', 'plain')).toBeUndefined()
    expect(facts.symbols).toHaveLength(13)
  })

  it('相对导入解析到仓内文件（扩展名补全 / index / Python 相对导入），外部包标 external', () => {
    const facts = extractCodeFacts(fixtureFiles(), { root: '/repo', scope: 'src' })
    const edge = (from: string, specifier: string) => facts.imports.find((e) => e.from === from && e.specifier === specifier)
    expect(edge('src/app.ts', './util')).toMatchObject({ to: 'src/util.ts', external: false, kind: 'import', line: 2 })
    expect(edge('src/app.ts', './sub')).toMatchObject({ to: 'src/sub/index.ts', external: false, line: 3 })
    expect(edge('src/app.ts', 'node:fs')).toMatchObject({ to: null, external: true, line: 1 })
    expect(edge('src/index.ts', './app')).toMatchObject({ to: 'src/app.ts', external: false, kind: 'export-from', line: 1 })
    expect(edge('src/Comp.vue', './util')).toMatchObject({ to: 'src/util.ts', external: false })
    expect(edge('src/py/tool.py', '.helper')).toMatchObject({ to: 'src/py/helper.py', external: false, line: 2 })
    expect(edge('src/py/tool.py', 'json')).toMatchObject({ to: null, external: true, line: 3 })
    expect(edge('src/py/tool.py', 'os')).toMatchObject({ to: null, external: true, line: 1 })
    expect(facts.stats.internalImports).toBe(5)
    expect(facts.stats.externalImports).toBe(3)
  })

  it('环境变量引用归到最近前置符号，并按 key 聚成配置映射', () => {
    const facts = extractCodeFacts(fixtureFiles(), { root: '/repo', scope: 'src' })
    const ref = (path: string, key: string) => facts.envRefs.find((e) => e.path === path && e.key === key)
    expect(ref('src/app.ts', 'API_TOKEN')).toMatchObject({ line: 6, symbol: 'main', via: 'process.env' })
    expect(ref('src/app.ts', 'VITE_FLAG')).toMatchObject({ line: 12, symbol: 'run', via: 'import.meta.env' })
    expect(ref('src/py/tool.py', 'TOOL_KEY')).toMatchObject({ line: 6, symbol: 'run_tool', via: 'os.environ' })
    expect(facts.configMaps.map((m) => m.key)).toEqual(['API_TOKEN', 'TOOL_KEY', 'VITE_FLAG'])
    expect(facts.configMaps.find((m) => m.key === 'API_TOKEN')?.references).toEqual([
      { path: 'src/app.ts', line: 6, symbol: 'main', via: 'process.env' },
    ])
  })

  it('重复路径输入只取首条；行注释与块注释里的声明/导入/环境变量不误命中', () => {
    const files = [
      {
        path: 'a.ts',
        content: [
          '// export function ghost() {}',
          '/* export function hidden() {}',
          "import { nope } from './nope'",
          'process.env.GHOST_KEY */',
          '// process.env.LINE_KEY',
          'export function real() { return process.env.REAL_KEY }',
        ].join('\n'),
      },
      { path: 'a.ts', content: 'export function shadow() {}' },
    ]
    const facts = extractCodeFacts(files)
    expect(facts.files).toHaveLength(1)
    expect(facts.symbols.map((s) => s.name)).toEqual(['real'])
    expect(facts.imports).toEqual([])
    expect(facts.envRefs.map((e) => e.key)).toEqual(['REAL_KEY'])
  })

  it('import.meta 与动态 import( 不触发跨行 from 误配', () => {
    const files = [
      {
        path: 'src/main.ts',
        content: [
          'import.meta.env.DEV && init()',
          "const lazy = () => import('./lazy')",
          "import { real } from './real'",
        ].join('\n'),
      },
      { path: 'src/real.ts', content: 'export const real = 1\n' },
      { path: 'src/lazy.ts', content: 'export default 1\n' },
    ]
    const facts = extractCodeFacts(files)
    expect(facts.imports.map((e) => ({ line: e.line, specifier: e.specifier, to: e.to }))).toEqual([
      { line: 3, specifier: './real', to: 'src/real.ts' },
    ])
    expect(facts.envRefs.map((e) => ({ key: e.key, line: e.line }))).toEqual([{ key: 'DEV', line: 1 }])
  })

  it('problems 非空不自动判不可用（available 由调用方明确）', () => {
    const facts = extractCodeFacts([{ path: 'a.ts', content: 'export function a() {}\n' }], { problems: ['跳过超大文件 x'] })
    expect(facts.available).toBe(true)
    expect(facts.problems).toEqual(['跳过超大文件 x'])
  })
})

describe('scanRepoFacts：有界目录扫描', () => {
  it('只扫代码扩展名、跳过依赖目录，路径相对根且内部导入可解析', () => {
    mkdirSync(join(dir, 'src'), { recursive: true })
    mkdirSync(join(dir, 'node_modules', 'pkg'), { recursive: true })
    writeFileSync(join(dir, 'src', 'a.ts'), 'export function a() { return process.env.A }\n')
    writeFileSync(join(dir, 'src', 'b.ts'), "import { a } from './a'\nexport const b = () => a()\n")
    writeFileSync(join(dir, 'src', 'readme.md'), '# doc\n')
    writeFileSync(join(dir, 'node_modules', 'pkg', 'index.ts'), 'export const ignored = 1\n')
    const facts = scanRepoFacts(dir, { scope: 'src' })
    expect(facts.available).toBe(true)
    expect(facts.files.map((f) => f.path)).toEqual(['src/a.ts', 'src/b.ts'])
    expect(facts.imports.find((e) => e.specifier === './a')).toMatchObject({ to: 'src/a.ts', external: false })
    expect(facts.stats.scannedFiles).toBe(2)
    expect(facts.stats.skippedFiles).toBe(1)
    expect(facts.symbols.some((s) => s.name === 'ignored')).toBe(false)
  })

  it('scope 逃逸（.. / 绝对路径 / NUL）与不存在的目录返回 available:false 且问题点名', () => {
    for (const scope of ['../outside', '/etc', 'a\0b']) {
      const facts = scanRepoFacts(dir, { scope })
      expect(facts.available).toBe(false)
      expect(facts.problems.join('；')).toMatch(/scope/)
    }
    const missing = scanRepoFacts(dir, { scope: 'nope' })
    expect(missing.available).toBe(false)
    expect(missing.problems.join('；')).toContain('扫描目录不存在')
  })

  it('scope 命中跳过目录（vendor/.claude/node_modules）被拒；scope 符号链接与链接分量越出根都被拒', () => {
    mkdirSync(join(dir, 'vendor', 'pkg'), { recursive: true })
    writeFileSync(join(dir, 'vendor', 'pkg', 'x.ts'), 'export function x() {}\n')
    for (const scope of ['vendor', 'node_modules', '.claude/worktrees']) {
      const facts = scanRepoFacts(dir, { scope })
      expect(facts.available, scope).toBe(false)
      expect(facts.problems.join('；'), scope).toContain('命中跳过目录')
    }
    const outside = mkdtempSync(join(tmpdir(), 'code-facts-outside-'))
    try {
      writeFileSync(join(outside, 'secret.ts'), 'export function secret() {}\n')
      symlinkSync(outside, join(dir, 'linked'))
      const direct = scanRepoFacts(dir, { scope: 'linked' })
      expect(direct.available).toBe(false)
      expect(direct.problems.join('；')).toContain('符号链接')
      // 中间分量是符号链接、末段是真实子目录：realpath 后仍在根外 → 拒
      symlinkSync(outside, join(dir, 'linked2'))
      const nested = scanRepoFacts(dir, { scope: 'linked2' })
      expect(nested.available).toBe(false)
    } finally {
      rmSync(outside, { recursive: true, force: true })
    }
  })

  it('文件数上限与单文件大小上限都显式披露（不静默截断）', () => {
    mkdirSync(join(dir, 'src'), { recursive: true })
    writeFileSync(join(dir, 'src', 'a.ts'), 'export function a() {}\n')
    writeFileSync(join(dir, 'src', 'b.ts'), 'export function b() {}\n')
    writeFileSync(join(dir, 'src', 'c.ts'), 'export function c() {}\n')
    const capped = scanRepoFacts(dir, { scope: 'src', maxFiles: 2 })
    expect(capped.available).toBe(true)
    expect(capped.files).toHaveLength(2)
    expect(capped.stats.truncated).toBe(true)
    expect(capped.problems.join('；')).toContain('上限 2')

    writeFileSync(join(dir, 'src', 'big.ts'), 'x'.repeat(500))
    const sized = scanRepoFacts(dir, { scope: 'src', maxBytesPerFile: 100 })
    expect(sized.files.some((f) => f.path === 'src/big.ts')).toBe(false)
    expect(sized.problems.join('；')).toContain('跳过超大文件')
    expect(sized.stats.skippedFiles).toBeGreaterThanOrEqual(1)
  })
})

// 2026-12-18 L055：开关→符号映射（动态开关与类/方法的映射）与头注事实（健康度头注维度）。
describe('开关→符号映射与头注（L055）', () => {
  it('从 features 模块导入的文件里 features.<key> 归到最近声明符号，并按 key 聚合', () => {
    const facts = extractCodeFacts([
      {
        path: 'custom/client/a.ts',
        content: [
          "import { features } from '../../config/features'",
          '',
          'export function showPet() {',
          '  return features.pet',
          '}',
          '',
          'export function openIde() {',
          '  if (features.ide) {',
          '    return 1',
          '  }',
          '  return features.pet ? 2 : 0',
          '}',
        ].join('\n'),
      },
      {
        path: 'custom/client/b.ts',
        content: "import { features } from '../../config/features'\nexport const x = () => features.pet\n",
      },
    ])
    expect(facts.flagRefs.map((r) => `${r.path}:${r.line}:${r.key}:${r.symbol}`)).toEqual([
      'custom/client/a.ts:4:pet:showPet',
      'custom/client/a.ts:8:ide:openIde',
      'custom/client/a.ts:11:pet:openIde',
      'custom/client/b.ts:2:pet:x',
    ])
    expect(facts.flagMaps.map((m) => m.key)).toEqual(['ide', 'pet'])
    expect(facts.flagMaps.find((m) => m.key === 'pet')?.references).toHaveLength(3)
    expect(facts.stats.flagRefs).toBe(4)
    expect(facts.stats.flagKeys).toBe(2)
  })

  it('没导入 features 的文件里 features.x 不算；metadata.features.x 这类属性访问不算', () => {
    const facts = extractCodeFacts([
      {
        path: 'custom/client/c.ts',
        content: [
          'export function f(meta: { features: { x: boolean } }) {',
          '  return meta.features.x',
          '}',
          'const g = { features: { x: 1 } }',
          'export function h() { return g.features.x }',
        ].join('\n'),
      },
      {
        path: 'custom/client/d.ts',
        content: [
          "import { features } from '../../config/features'",
          'export function k(o: { features: { x: boolean } }) { return o.features.x }',
        ].join('\n'),
      },
      // 裸 features.x 但没从 features 模块导入：导入守卫必须自己挡下来（变异探针 2026-12-19：
      // 只放属性访问的夹具考不到这条守卫——不导入也会被「前面是点」的正则挡掉）。
      { path: 'custom/client/e.ts', content: 'export function m() { return features.x }\n' },
      { path: 'custom/client/f.ts', content: "import { features } from './local-features'\nexport function n() { return features.x }\n" },
    ])
    expect(facts.flagRefs).toHaveLength(0)
    expect(facts.stats.flagRefs).toBe(0)
    expect(facts.stats.flagKeys).toBe(0)
  })

  it('多行 import 块导入 features 也认；注释里的 features.x 不抽', () => {
    const facts = extractCodeFacts([
      {
        path: 'custom/client/e.ts',
        content: [
          'import {',
          '  other,',
          '  features,',
          "} from '../../config/features'",
          'export function m() {',
          '  // features.pet 已退役',
          '  return features.pet',
          '}',
        ].join('\n'),
      },
    ])
    expect(facts.flagRefs.map((r) => `${r.line}:${r.key}:${r.symbol}`)).toEqual(['7:pet:m'])
  })

  it('只导入类型或起别名的导入不算绑定了 features：裸 features.x 不计入', () => {
    const facts = extractCodeFacts([
      { path: 'custom/client/type-only.ts', content: "import type { FeatureConfig } from '../../config/features'\nexport const a: FeatureConfig = { pet: true }\nexport const uses = () => features.pet\n" },
      { path: 'custom/client/mixed.ts', content: "import { type FeatureConfig, features as f } from '../../config/features'\nexport const b = () => features.pet\n" },
      { path: 'custom/client/other-module.ts', content: "import { features } from './my-features'\nexport const c = () => features.pet\n" },
      // 真绑定了：默认导入、具名导入（含混入类型说明符）都算
      { path: 'custom/client/default.ts', content: "import features from '../../config/features'\nexport const d = () => features.pet\n" },
      { path: 'custom/client/named.ts', content: "import { type FeatureConfig, features } from '../../config/features'\nexport const e = () => features.ide\n" },
    ])
    expect(facts.flagRefs.map((r) => `${r.path}:${r.key}`)).toEqual(['custom/client/default.ts:pet', 'custom/client/named.ts:ide'])
  })

  it('headerComment：ts 行注释/块注释、vue HTML 注释、py 井号或 docstring 为真，代码开头为假', () => {
    const facts = extractCodeFacts([
      { path: 'custom/a.ts', content: '\n// overlay 头注\nexport const a = 1\n' },
      { path: 'custom/b.ts', content: '/** 块注释 */\nexport const b = 1\n' },
      { path: 'custom/c.ts', content: 'export const c = 1\n' },
      { path: 'custom/d.vue', content: '<!-- 说明 -->\n<template><div /></template>\n' },
      { path: 'custom/e.vue', content: '<script setup lang="ts">\nconst x = 1\n</script>\n' },
      { path: 'custom/f.py', content: '# 说明\nX = 1\n' },
      { path: 'custom/g.py', content: '"""模块说明"""\nX = 1\n' },
      { path: 'custom/h.py', content: 'X = 1\n' },
      // shebang 不是头注：跳过它再看下一行，js 与 py 同一口径
      { path: 'custom/i.mjs', content: '#!/usr/bin/env node\n// 说明\nexport const i = 1\n' },
      { path: 'custom/j.mjs', content: '#!/usr/bin/env node\nexport const j = 1\n' },
      { path: 'custom/k.py', content: '#!/usr/bin/env python3\n# 说明\nX = 1\n' },
    ])
    const byPath = Object.fromEntries(facts.files.map((f) => [f.path, f.headerComment]))
    expect(byPath).toEqual({
      'custom/a.ts': true,
      'custom/b.ts': true,
      'custom/c.ts': false,
      'custom/d.vue': true,
      'custom/e.vue': false,
      'custom/f.py': true,
      'custom/g.py': true,
      'custom/h.py': false,
      'custom/i.mjs': true,
      'custom/j.mjs': false,
      'custom/k.py': true,
    })
  })
})
