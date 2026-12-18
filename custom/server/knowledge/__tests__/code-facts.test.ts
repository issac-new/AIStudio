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
