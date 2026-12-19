/**
 * overlay/knowledge · 代码知识事实层（2026-12-18 L053 吸收：淘宝 AI 原生研发 M30 收缩吸收）。
 *
 * 定位：从源码仓确定性抽取「可回查锚点」的静态事实——文件、符号、相对导入边、
 * 环境变量引用→最近声明符号映射。只做确定性规则，不调模型、不猜语义：
 *   - 每条事实带 repo 相对路径与 1-based 行号，供知识中间层树与双轨核验消费；
 *   - 行级正则（D4）：跨行复杂导出、动态 require、别名路径与构建期重写不入边——
 *     局限如实登记在头注，不宣称完整语义图；
 *   - 与 skills/swarm-yuan/scripts/relations-extract.sh 的关系：那枚脚本服务
 *     生成期技能构建（输出 <skill>/references/relations.jsonl，只覆盖生成时刻），
 *     本模块服务运行期只读查询（实时源码＋符号＋env 映射）；边形状对齐
 *     {from,to,kind,evidence} 但不合并实现（D10）。
 *
 * 安全与边界：只扫代码扩展名文件；跳过依赖/产物目录；scope 只许仓根内相对路径
 * （拒绝绝对路径、`..` 与 NUL）；文件数/单文件字节有上限且截断必在 problems 披露。
 */
import { lstatSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { extname, isAbsolute, join, posix, relative, resolve, sep } from 'node:path'

export type CodeLanguage = 'ts' | 'js' | 'vue' | 'py'

export type SymbolKind =
  | 'function'
  | 'class'
  | 'interface'
  | 'type'
  | 'enum'
  | 'const'
  | 'def'

export interface CodeFileFact {
  path: string
  language: CodeLanguage
  lines: number
  bytes: number
  /** 首个非空行是否为注释（ts/js: `//`、`/*`；vue: `<!--`；py: `#` 或三引号）。供代码库 AI 健康度的头注维度使用。 */
  headerComment: boolean
}

export interface CodeSymbolFact {
  id: string
  name: string
  kind: SymbolKind
  path: string
  line: number
  exported: boolean
  language: CodeLanguage
}

export interface CodeImportFact {
  from: string
  /** 解析到仓内文件时为目标 repo 相对路径；外部依赖为 null。 */
  to: string | null
  specifier: string
  kind: 'import' | 'export-from' | 'require'
  line: number
  external: boolean
}

export type EnvRefVia = 'process.env' | 'import.meta.env' | 'os.environ' | 'os.getenv'

export interface EnvRefFact {
  key: string
  path: string
  line: number
  /** 同一文件内最近的前置符号声明（近似归属；无则 null）。 */
  symbol: string | null
  via: EnvRefVia
}

export interface ConfigMapFact {
  key: string
  references: Array<{ path: string; line: number; symbol: string | null; via: EnvRefVia }>
}

/** 功能开关引用（`features.<key>`，仅限从 config/features 导入 features 的文件；归最近声明符号）。 */
export interface FlagRefFact {
  key: string
  path: string
  line: number
  symbol: string | null
}

/** 开关 key → 引用清单（「动态开关与类/方法的映射」）。 */
export interface FlagMapFact {
  key: string
  references: Array<{ path: string; line: number; symbol: string | null }>
}

export interface CodeFactsStats {
  scannedFiles: number
  skippedFiles: number
  truncated: boolean
  maxFiles: number
  byLanguage: Record<string, number>
  symbols: number
  exportedSymbols: number
  imports: number
  internalImports: number
  externalImports: number
  envRefs: number
  envKeys: number
  flagRefs: number
  flagKeys: number
}

export interface CodeFacts {
  available: boolean
  root: string
  scope: string
  generatedAt: string
  files: CodeFileFact[]
  symbols: CodeSymbolFact[]
  imports: CodeImportFact[]
  envRefs: EnvRefFact[]
  configMaps: ConfigMapFact[]
  flagRefs: FlagRefFact[]
  flagMaps: FlagMapFact[]
  problems: string[]
  stats: CodeFactsStats
}

export interface CodeFactsInputFile {
  path: string
  content: string
}

export interface ExtractOptions {
  root?: string
  scope?: string
  generatedAt?: string
  problems?: string[]
  /** 是否可用；缺省 true（问题清单非空不自动判定不可用——只有扫描入口的非法 scope/目录缺失才置 false）。 */
  available?: boolean
}

export const DEFAULT_SKIP_DIRS: readonly string[] = [
  '.git',
  'node_modules',
  '.claude',
  'dist',
  'coverage',
  'build',
  '.next',
  '.turbo',
  '.cache',
  '.venv',
  '__pycache__',
  '.runtime-deploy-shadow',
  'vendor',
]

export const DEFAULT_MAX_FILES = 4000
export const DEFAULT_MAX_BYTES_PER_FILE = 512 * 1024

const CODE_EXTENSIONS: Record<string, CodeLanguage> = {
  '.ts': 'ts',
  '.mts': 'ts',
  '.cts': 'ts',
  '.tsx': 'ts',
  '.js': 'js',
  '.jsx': 'js',
  '.mjs': 'js',
  '.cjs': 'js',
  '.vue': 'vue',
  '.py': 'py',
}

const RESOLVE_EXTS: readonly string[] = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.vue']

export function languageOf(path: string): CodeLanguage | null {
  return CODE_EXTENSIONS[extname(path).toLowerCase()] ?? null
}

function normalizeNewlines(text: string): string {
  return text.replace(/\r\n?/g, '\n')
}

function lineCountOf(text: string): number {
  if (text.length === 0) return 0
  return text.split('\n').length
}

function posixPath(p: string): string {
  return p.split(sep).join('/')
}

function emptyStats(maxFiles: number): CodeFactsStats {
  return {
    scannedFiles: 0,
    skippedFiles: 0,
    truncated: false,
    maxFiles,
    byLanguage: {},
    symbols: 0,
    exportedSymbols: 0,
    imports: 0,
    internalImports: 0,
    externalImports: 0,
    envRefs: 0,
    envKeys: 0,
    flagRefs: 0,
    flagKeys: 0,
  }
}

function emptyFacts(root: string, scope: string, generatedAt: string, maxFiles: number): CodeFacts {
  return {
    available: false,
    root,
    scope,
    generatedAt,
    files: [],
    symbols: [],
    imports: [],
    envRefs: [],
    configMaps: [],
    flagRefs: [],
    flagMaps: [],
    problems: [],
    stats: emptyStats(maxFiles),
  }
}

interface RawSymbol {
  name: string
  kind: SymbolKind
  line: number
  exported: boolean
}

// TS/JS/Vue 行级抽取：先剥掉整行注释，避免注释里的声明词误命中（Vue 走行级保守剥离）。
function stripJsCommentPrefix(line: string): string {
  const t = line.trimStart()
  if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*') || t.startsWith('*/')) return ''
  return line
}

/**
 * TS/JS 注释剥离（保留行数与字符串内容）：状态机识别 //、块注释与三种引号串；
 * 模板字符串内不解析 ${} 嵌套（确定性保守处理，够行级抽取用）。
 */
function stripTsComments(content: string): string {
  let out = ''
  let i = 0
  let state: 'code' | 'line' | 'block' | 'single' | 'double' | 'template' = 'code'
  const n = content.length
  while (i < n) {
    const ch = content[i] ?? ''
    const next = content[i + 1] ?? ''
    if (state === 'code') {
      if (ch === '/' && next === '/') { out += '  '; i += 2; state = 'line'; continue }
      if (ch === '/' && next === '*') { out += '  '; i += 2; state = 'block'; continue }
      if (ch === "'") { out += ch; i += 1; state = 'single'; continue }
      if (ch === '"') { out += ch; i += 1; state = 'double'; continue }
      if (ch === '`') { out += ch; i += 1; state = 'template'; continue }
      out += ch; i += 1; continue
    }
    if (state === 'line') {
      if (ch === '\n') { out += '\n'; state = 'code' } else out += ' '
      i += 1; continue
    }
    if (state === 'block') {
      if (ch === '*' && next === '/') { out += '  '; i += 2; state = 'code'; continue }
      out += ch === '\n' ? '\n' : ' '
      i += 1; continue
    }
    // 字符串态：原样保留；反斜杠转义跳过下一字符；单/双引号遇换行兜底复位防失控。
    out += ch
    i += 1
    if (state === 'single' && ch === "'") state = 'code'
    else if (state === 'double' && ch === '"') state = 'code'
    else if (state === 'template' && ch === '`') state = 'code'
    else if (ch === '\\' && i < n) { out += content[i] ?? ''; i += 1 }
    else if (ch === '\n' && (state === 'single' || state === 'double')) state = 'code'
  }
  return out
}

function tsSourceLines(content: string, language: CodeLanguage): string[] {
  if (language === 'vue') return content.split('\n').map(stripJsCommentPrefix)
  return stripTsComments(content).split('\n')
}

const TS_SYMBOL_PATTERNS: ReadonlyArray<{ re: RegExp; kind: SymbolKind }> = [
  { re: /^\s*export\s+default\s+(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/, kind: 'function' },
  { re: /^\s*export\s+(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/, kind: 'function' },
  { re: /^\s*export\s+default\s+class\s+([A-Za-z_$][\w$]*)/, kind: 'class' },
  { re: /^\s*export\s+(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/, kind: 'class' },
  { re: /^\s*export\s+interface\s+([A-Za-z_$][\w$]*)/, kind: 'interface' },
  { re: /^\s*export\s+type\s+([A-Za-z_$][\w$]*)\s*=/, kind: 'type' },
  { re: /^\s*export\s+(?:const\s+)?enum\s+([A-Za-z_$][\w$]*)/, kind: 'enum' },
  { re: /^\s*export\s+(?:const|let|var)\s+([A-Za-z_$][\w$]*)/, kind: 'const' },
  { re: /^\s*(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/, kind: 'function' },
  { re: /^\s*(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/, kind: 'class' },
  { re: /^\s*interface\s+([A-Za-z_$][\w$]*)/, kind: 'interface' },
  { re: /^\s*type\s+([A-Za-z_$][\w$]*)\s*=/, kind: 'type' },
  { re: /^\s*enum\s+([A-Za-z_$][\w$]*)/, kind: 'enum' },
  // 非导出的函数式 const（箭头/function 表达式）才计入，避免海量普通常量噪声。
  { re: /^\s*(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/, kind: 'const' },
  { re: /^\s*(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s+)?function\b/, kind: 'const' },
]

function extractTsSymbols(lines: string[]): RawSymbol[] {
  const out: RawSymbol[] = []
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? ''
    if (!line.trim()) continue
    for (const { re, kind } of TS_SYMBOL_PATTERNS) {
      const m = re.exec(line)
      if (!m) continue
      const name = m[1] ?? ''
      if (!name) continue
      const exported = /^\s*export\b/.test(line)
      out.push({ name, kind, line: i + 1, exported })
      break
    }
  }
  return out
}

function extractPySymbols(content: string): RawSymbol[] {
  const out: RawSymbol[] = []
  const lines = content.split('\n')
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? ''
    if (!line.trim() || line.trimStart().startsWith('#')) continue
    const fn = /^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(/.exec(line)
    if (fn?.[1]) {
      out.push({ name: fn[1], kind: 'def', line: i + 1, exported: !fn[1].startsWith('_') })
      continue
    }
    const cls = /^\s*class\s+([A-Za-z_]\w*)\b/.exec(line)
    if (cls?.[1]) {
      out.push({ name: cls[1], kind: 'class', line: i + 1, exported: !cls[1].startsWith('_') })
    }
  }
  return out
}

interface RawImport {
  specifier: string
  kind: 'import' | 'export-from' | 'require'
  line: number
}

function extractTsImports(lines: string[]): RawImport[] {
  const out: RawImport[] = []
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? ''
    const trimmed = line.trim()
    if (!trimmed) continue
    // import.meta / 动态 import( 不是静态导入声明，跳过（envRefs 另有扫描）。
    if (/^import\s*\(/.test(trimmed) || /^import\.meta\b/.test(trimmed)) continue
    // 静态 import / export ... from（单行；多行 import 块继续向后拼接最多 8 行找 from）
    let candidate = trimmed
    if (/^import\b/.test(candidate) && !/\bfrom\s*['"]/.test(candidate) && !/^import\s+['"]/.test(candidate)) {
      let joined = candidate
      for (let j = i + 1; j < Math.min(lines.length, i + 8); j += 1) {
        joined += ` ${(lines[j] ?? '').trim()}`
        if (/\bfrom\s*['"]/.test(joined)) break
      }
      candidate = joined
    }
    const fromMatch = /\bfrom\s*['"]([^'"]+)['"]/.exec(candidate)
    if (/^(?:import|export)\b/.test(candidate) && fromMatch?.[1]) {
      out.push({
        specifier: fromMatch[1],
        kind: /^export\b/.test(candidate) ? 'export-from' : 'import',
        line: i + 1,
      })
      continue
    }
    const bare = /^import\s*['"]([^'"]+)['"]/.exec(candidate)
    if (bare?.[1]) {
      out.push({ specifier: bare[1], kind: 'import', line: i + 1 })
      continue
    }
    const reqRe = /\brequire\(\s*['"]([^'"]+)['"]\s*\)/g
    let rm = reqRe.exec(line)
    while (rm) {
      if (rm[1]) out.push({ specifier: rm[1], kind: 'require', line: i + 1 })
      rm = reqRe.exec(line)
    }
  }
  return out
}

interface RawPyImport {
  specifier: string
  relative: boolean
  line: number
}

function extractPyImports(content: string): RawPyImport[] {
  const out: RawPyImport[] = []
  const lines = content.split('\n')
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? ''
    const t = line.trim()
    if (!t || t.startsWith('#')) continue
    const fromRel = /^from\s+(\.+)([\w.]*)\s+import\b/.exec(t)
    if (fromRel) {
      out.push({ specifier: `${fromRel[1] ?? '.'}${fromRel[2] ?? ''}`, relative: true, line: i + 1 })
      continue
    }
    const fromAbs = /^from\s+([A-Za-z_][\w.]*)\s+import\b/.exec(t)
    if (fromAbs?.[1]) {
      out.push({ specifier: fromAbs[1], relative: false, line: i + 1 })
      continue
    }
    const imp = /^import\s+([A-Za-z_][\w.]*(?:\s*,\s*[A-Za-z_][\w.]*)*)/.exec(t)
    if (imp?.[1]) {
      for (const part of imp[1].split(',')) {
        const spec = part.trim().split(/\s+as\s+/)[0]?.trim()
        if (spec) out.push({ specifier: spec, relative: false, line: i + 1 })
      }
    }
  }
  return out
}

interface RawEnvRef {
  key: string
  line: number
  via: EnvRefVia
}

function extractTsEnvRefs(lines: string[]): RawEnvRef[] {
  const out: RawEnvRef[] = []
  const patterns: Array<{ re: RegExp; via: EnvRefVia }> = [
    { re: /\bprocess\.env\.([A-Za-z_][A-Za-z0-9_]*)/g, via: 'process.env' },
    { re: /\bprocess\.env\[\s*['"]([A-Za-z_][A-Za-z0-9_]*)['"]\s*\]/g, via: 'process.env' },
    { re: /\bimport\.meta\.env\.([A-Za-z_][A-Za-z0-9_]*)/g, via: 'import.meta.env' },
    { re: /\bimport\.meta\.env\[\s*['"]([A-Za-z_][A-Za-z0-9_]*)['"]\s*\]/g, via: 'import.meta.env' },
  ]
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? ''
    if (!line.includes('env')) continue
    for (const { re, via } of patterns) {
      re.lastIndex = 0
      let m = re.exec(line)
      while (m) {
        const key = m[1] ?? ''
        if (key) out.push({ key, line: i + 1, via })
        m = re.exec(line)
      }
    }
  }
  return out
}

function extractPyEnvRefs(content: string): RawEnvRef[] {
  const out: RawEnvRef[] = []
  const lines = content.split('\n')
  const patterns: Array<{ re: RegExp; via: EnvRefVia }> = [
    { re: /\bos\.environ\.get\(\s*['"]([A-Za-z_][A-Za-z0-9_]*)['"]/g, via: 'os.environ' },
    { re: /\bos\.environ\[\s*['"]([A-Za-z_][A-Za-z0-9_]*)['"]\s*\]/g, via: 'os.environ' },
    { re: /\bos\.getenv\(\s*['"]([A-Za-z_][A-Za-z0-9_]*)['"]/g, via: 'os.getenv' },
  ]
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? ''
    if (!line.includes('environ') && !line.includes('getenv')) continue
    if (line.trimStart().startsWith('#')) continue
    for (const { re, via } of patterns) {
      re.lastIndex = 0
      let m = re.exec(line)
      while (m) {
        const key = m[1] ?? ''
        if (key) out.push({ key, line: i + 1, via })
        m = re.exec(line)
      }
    }
  }
  return out
}

function nearestSymbolAt(symbols: RawSymbol[], line: number): string | null {
  let best: RawSymbol | null = null
  for (const s of symbols) {
    if (s.line > line) break
    if (!best || s.line >= best.line) best = s
  }
  return best?.name ?? null
}

// 文件是否从 config/features 模块绑定了名为 features 的值（多行 import 块按 extractTsImports 同法向后拼接）。
// 只导入类型（import type { FeatureConfig }、{ type X }）、起别名（features as f）或模块路径里恰好带
// features 字样的都不算——它们不会绑定名为 features 的值，也就不会产生裸的 features.<key> 引用。
function importsFeaturesObject(lines: string[]): boolean {
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = (lines[i] ?? '').trim()
    if (!/^import\b/.test(trimmed)) continue
    let candidate = trimmed
    for (let j = i + 1; j < Math.min(lines.length, i + 8) && !/\bfrom\s*['"]/.test(candidate); j += 1) {
      candidate += ` ${(lines[j] ?? '').trim()}`
    }
    // 整句 type 导入不会绑定名为 features 的值，下面按绑定名单判定即可，不必单看 type 关键字。
    const m = /^import\s+([\s\S]*?)\s+from\s+['"][^'"]*\/features(?:\.ts)?['"];?\s*$/.exec(candidate)
    if (!m) continue
    const clause = m[1] ?? ''
    const braced = /\{([^}]*)\}/.exec(clause)
    const defaultPart = braced ? clause.slice(0, braced.index) : clause
    if (/^features\s*(?:,|$)/.test(defaultPart.trim())) return true
    const names = braced ? braced[1]!.split(',').map((n) => n.trim()).filter((n) => /^features$/.test(n)) : []
    if (names.length > 0) return true
  }
  return false
}

// 开关引用：裸 `features.<key>`；前面是标识符或点（如 metadata.features.x）的不算。
const FLAG_REF_RE = /(?<![\w$.])features\.([A-Za-z_$][\w$]*)/g

function extractFlagRefs(lines: string[], rawSymbols: RawSymbol[]): Array<{ key: string; line: number; symbol: string | null }> {
  if (!importsFeaturesObject(lines)) return []
  const out: Array<{ key: string; line: number; symbol: string | null }> = []
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? ''
    if (!line.includes('features.')) continue
    FLAG_REF_RE.lastIndex = 0
    let m = FLAG_REF_RE.exec(line)
    while (m) {
      const key = m[1] ?? ''
      if (key) out.push({ key, line: i + 1, symbol: nearestSymbolAt(rawSymbols, i + 1) })
      m = FLAG_REF_RE.exec(line)
    }
  }
  return out
}

// 首个非空行是否注释头：按语言取注释起始记号。
function hasHeaderComment(content: string, language: CodeLanguage): boolean {
  for (const raw of content.split('\n')) {
    const line = raw.trim()
    // shebang（#!/usr/bin/env node）是启动声明不是头注：跳过再看下一行，js 与 py 口径一致。
    if (!line || line.startsWith('#!')) continue
    if (language === 'vue') return line.startsWith('<!--')
    if (language === 'py') return line.startsWith('#') || line.startsWith('"""') || line.startsWith("'''")
    return line.startsWith('//') || line.startsWith('/*')
  }
  return false
}

// JS/TS 相对说明符解析：扩展名补全、目录 index、以及 TS 常见的 .js→.ts/.tsx 映射。
function resolveTsSpecifier(fromPath: string, specifier: string, fileSet: Set<string>): string | null {
  if (!specifier.startsWith('.')) return null
  const dir = posix.dirname(fromPath)
  const base = posix.normalize(posix.join(dir, specifier))
  // 越出仓根的相对说明符解析不到仓内文件，按 external 记（不产出指向根外的边）。
  if (base.startsWith('..')) return null
  const candidates: string[] = [base]
  const ext = extname(base).toLowerCase()
  if ((ext === '.js' || ext === '.jsx' || ext === '.mjs' || ext === '.cjs') && !fileSet.has(base)) {
    const stem = base.slice(0, -ext.length)
    for (const e of ['.ts', '.tsx', '.d.ts']) candidates.push(`${stem}${e}`)
  }
  for (const e of RESOLVE_EXTS) candidates.push(`${base}${e}`)
  for (const e of RESOLVE_EXTS) candidates.push(`${base}/index${e}`)
  if (ext) candidates.push(`${base}/index${ext}`)
  for (const c of candidates) {
    if (fileSet.has(c)) return c
  }
  return null
}

function resolvePySpecifier(fromPath: string, specifier: string, relativeImport: boolean, fileSet: Set<string>): string | null {
  if (relativeImport) {
    const dir = posix.dirname(fromPath)
    let up = 0
    while (specifier.startsWith('.')) { up += 1; specifier = specifier.slice(1) }
    let base = dir
    for (let i = 0; i < up - 1; i += 1) base = posix.dirname(base)
    const modPath = specifier ? posix.join(base, ...specifier.split('.')) : base
    const candidates = [`${modPath}.py`, `${modPath}/__init__.py`]
    for (const c of candidates) if (fileSet.has(c)) return c
    return null
  }
  const modPath = specifier.split('.').join('/')
  const candidates = [`${modPath}.py`, `${modPath}/__init__.py`]
  for (const c of candidates) if (fileSet.has(c)) return c
  return null
}

/**
 * 纯函数：从给定文件清单抽取代码事实。输入按 path 排序去重，输出确定性排序。
 * 同一 path 重复出现只取首条；不做文件 IO。
 */
export function extractCodeFacts(inputs: readonly CodeFactsInputFile[], opts: ExtractOptions = {}): CodeFacts {
  const generatedAt = opts.generatedAt ?? new Date().toISOString()
  const maxFiles = DEFAULT_MAX_FILES
  const facts = emptyFacts(opts.root ?? '', opts.scope ?? '', generatedAt, maxFiles)
  facts.available = opts.available ?? true
  facts.problems = [...(opts.problems ?? [])]
  facts.stats.scannedFiles = inputs.length

  const sorted = inputs
    .map((f) => ({ path: posixPath(f.path), content: normalizeNewlines(f.content) }))
    .sort((a, b) => a.path.localeCompare(b.path))
  const seenPaths = new Set<string>()
  const unique: Array<{ path: string; content: string; language: CodeLanguage }> = []
  for (const f of sorted) {
    if (seenPaths.has(f.path)) continue
    const language = languageOf(f.path)
    if (!language) continue
    seenPaths.add(f.path)
    unique.push({ path: f.path, content: f.content, language })
    facts.stats.byLanguage[language] = (facts.stats.byLanguage[language] ?? 0) + 1
  }

  const fileSet = new Set(unique.map((u) => u.path))
  const symbols: CodeSymbolFact[] = []
  const symbolSeen = new Set<string>()
  const imports: CodeImportFact[] = []
  const envRefs: EnvRefFact[] = []
  const flagRefs: FlagRefFact[] = []

  for (const file of unique) {
    const lines = lineCountOf(file.content)
    facts.files.push({
      path: file.path,
      language: file.language,
      lines,
      bytes: Buffer.byteLength(file.content, 'utf8'),
      headerComment: hasHeaderComment(file.content, file.language),
    })

    const tsLines = file.language === 'py' ? null : tsSourceLines(file.content, file.language)
    const rawSymbols = file.language === 'py'
      ? extractPySymbols(file.content)
      : extractTsSymbols(tsLines ?? [])
    rawSymbols.sort((a, b) => a.line - b.line || a.name.localeCompare(b.name))
    for (const s of rawSymbols) {
      const key = `${file.path}#${s.name}@${s.line}`
      if (symbolSeen.has(key)) continue
      symbolSeen.add(key)
      symbols.push({
        id: `symbol:${key}`,
        name: s.name,
        kind: s.kind,
        path: file.path,
        line: s.line,
        exported: s.exported,
        language: file.language,
      })
    }

    if (file.language === 'py') {
      for (const r of extractPyImports(file.content)) {
        const to = resolvePySpecifier(file.path, r.specifier, r.relative, fileSet)
        imports.push({
          from: file.path,
          to,
          specifier: r.specifier,
          kind: 'import',
          line: r.line,
          external: to === null,
        })
      }
      for (const r of extractPyEnvRefs(file.content)) {
        envRefs.push({
          key: r.key,
          path: file.path,
          line: r.line,
          symbol: nearestSymbolAt(rawSymbols, r.line),
          via: r.via,
        })
      }
    } else {
      const linesForTs = tsLines ?? []
      for (const r of extractTsImports(linesForTs)) {
        const to = resolveTsSpecifier(file.path, r.specifier, fileSet)
        imports.push({
          from: file.path,
          to,
          specifier: r.specifier,
          kind: r.kind,
          line: r.line,
          external: to === null,
        })
      }
      for (const r of extractTsEnvRefs(linesForTs)) {
        envRefs.push({
          key: r.key,
          path: file.path,
          line: r.line,
          symbol: nearestSymbolAt(rawSymbols, r.line),
          via: r.via,
        })
      }
      for (const r of extractFlagRefs(linesForTs, rawSymbols)) {
        flagRefs.push({ key: r.key, path: file.path, line: r.line, symbol: r.symbol })
      }
    }
  }

  // 去重：同文件同说明符同类型同一行只记一条；不同行（局部 require）各自保留。
  const edgeSeen = new Set<string>()
  const dedupImports: CodeImportFact[] = []
  for (const e of imports) {
    const key = `${e.from}|${e.line}|${e.kind}|${e.specifier}`
    if (edgeSeen.has(key)) continue
    edgeSeen.add(key)
    dedupImports.push(e)
  }
  dedupImports.sort((a, b) => a.from.localeCompare(b.from) || a.line - b.line || a.specifier.localeCompare(b.specifier))

  const envSeen = new Set<string>()
  const dedupEnv: EnvRefFact[] = []
  for (const r of envRefs) {
    const key = `${r.path}|${r.line}|${r.key}|${r.via}`
    if (envSeen.has(key)) continue
    envSeen.add(key)
    dedupEnv.push(r)
  }
  dedupEnv.sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line || a.key.localeCompare(b.key))

  const mapByKey = new Map<string, ConfigMapFact>()
  for (const r of dedupEnv) {
    let entry = mapByKey.get(r.key)
    if (!entry) {
      entry = { key: r.key, references: [] }
      mapByKey.set(r.key, entry)
    }
    entry.references.push({ path: r.path, line: r.line, symbol: r.symbol, via: r.via })
  }
  const configMaps = [...mapByKey.values()].sort((a, b) => a.key.localeCompare(b.key))

  // 开关映射：同文件同行同 key 只记一条；key → 引用清单按 key 排序。
  const flagSeen = new Set<string>()
  const dedupFlags: FlagRefFact[] = []
  for (const r of flagRefs) {
    const key = `${r.path}|${r.line}|${r.key}`
    if (flagSeen.has(key)) continue
    flagSeen.add(key)
    dedupFlags.push(r)
  }
  dedupFlags.sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line || a.key.localeCompare(b.key))
  const flagsByKey = new Map<string, FlagMapFact>()
  for (const r of dedupFlags) {
    let entry = flagsByKey.get(r.key)
    if (!entry) {
      entry = { key: r.key, references: [] }
      flagsByKey.set(r.key, entry)
    }
    entry.references.push({ path: r.path, line: r.line, symbol: r.symbol })
  }
  const flagMaps = [...flagsByKey.values()].sort((a, b) => a.key.localeCompare(b.key))

  facts.files.sort((a, b) => a.path.localeCompare(b.path))
  facts.symbols = symbols.sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line || a.name.localeCompare(b.name))
  facts.imports = dedupImports
  facts.envRefs = dedupEnv
  facts.configMaps = configMaps
  facts.flagRefs = dedupFlags
  facts.flagMaps = flagMaps
  facts.stats.symbols = facts.symbols.length
  facts.stats.exportedSymbols = facts.symbols.filter((s) => s.exported).length
  facts.stats.imports = facts.imports.length
  facts.stats.internalImports = facts.imports.filter((i) => !i.external).length
  facts.stats.externalImports = facts.imports.filter((i) => i.external).length
  facts.stats.envRefs = facts.envRefs.length
  facts.stats.envKeys = facts.configMaps.length
  facts.stats.flagRefs = facts.flagRefs.length
  facts.stats.flagKeys = facts.flagMaps.length
  return facts
}

export interface ScanOptions {
  /** 相对 root 的子目录（默认 ''=整棵 root）；拒绝绝对路径、`..` 与 NUL。 */
  scope?: string
  maxFiles?: number
  maxBytesPerFile?: number
  skipDirs?: readonly string[]
  now?: () => number
}

function normalizeScope(scope: string): { ok: true; scope: string } | { ok: false; problem: string } {
  const raw = (scope ?? '').trim()
  if (raw.includes('\0')) return { ok: false, problem: 'scope 含 NUL 字符' }
  if (isAbsolute(raw)) return { ok: false, problem: `scope 不许绝对路径：${raw}` }
  const parts = raw.replace(/\\/g, '/').split('/').filter((p) => p.length > 0 && p !== '.')
  if (parts.some((p) => p === '..')) return { ok: false, problem: `scope 不许越出根：${raw}` }
  return { ok: true, scope: parts.join('/') }
}

/** scope 校验的对外出口：合法返回 null，否则问题描述（路由用来先判 400）。 */
export function scopeProblemOf(scope: string): string | null {
  const checked = normalizeScope(scope)
  return checked.ok ? null : checked.problem
}

/** 规范化后的 scope（cache 键与扫描同口径：`custom/`/`./custom` 都归到 `custom`）。非法返回 null。 */
export function canonicalScopeOf(scope: string): string | null {
  const checked = normalizeScope(scope)
  return checked.ok ? checked.scope : null
}

/**
 * 有界目录扫描：只读代码扩展名文件；目录/文件按名排序保证确定性；上限截断在
 * problems 披露。文件缺失或 scope 非法返回 available:false（不抛错）。
 */
export function scanRepoFacts(root: string, opts: ScanOptions = {}): CodeFacts {
  const now = opts.now ?? Date.now
  const generatedAt = new Date(now()).toISOString()
  const maxFiles = Number.isFinite(opts.maxFiles) && (opts.maxFiles ?? 0) > 0 ? Math.floor(opts.maxFiles as number) : DEFAULT_MAX_FILES
  const maxBytes = Number.isFinite(opts.maxBytesPerFile) && (opts.maxBytesPerFile ?? 0) > 0
    ? Math.floor(opts.maxBytesPerFile as number)
    : DEFAULT_MAX_BYTES_PER_FILE
  const absRoot = resolve(root)
  const scopeCheck = normalizeScope(opts.scope ?? '')
  if (!scopeCheck.ok) {
    const f = emptyFacts(absRoot, opts.scope ?? '', generatedAt, maxFiles)
    f.problems.push(scopeCheck.problem)
    return f
  }
  const scope = scopeCheck.scope
  const skip = new Set(opts.skipDirs ?? DEFAULT_SKIP_DIRS)
  const isOutside = (rel: string): boolean => rel === '..' || rel.startsWith('../') || rel.startsWith('..\\') || isAbsolute(rel)
  // scope 自身也不许穿过跳过目录（vendor/.claude/node_modules…）：否则跳过名单可被 scope 绕过。
  for (const seg of scope ? scope.split('/') : []) {
    if (skip.has(seg)) {
      const f = emptyFacts(absRoot, scope, generatedAt, maxFiles)
      f.problems.push(`scope 命中跳过目录：${seg}`)
      return f
    }
  }
  const base = resolve(absRoot, scope)
  if (isOutside(relative(absRoot, base))) {
    const f = emptyFacts(absRoot, scope, generatedAt, maxFiles)
    f.problems.push(`scope 越出根：${scope}`)
    return f
  }
  let baseStat: import('node:fs').Stats
  try {
    baseStat = lstatSync(base)
  } catch {
    const f = emptyFacts(absRoot, scope, generatedAt, maxFiles)
    f.problems.push(`扫描目录不存在：${scope || '.'}`)
    return f
  }
  if (baseStat.isSymbolicLink()) {
    const f = emptyFacts(absRoot, scope, generatedAt, maxFiles)
    f.problems.push(`scope 指向符号链接：${scope}`)
    return f
  }
  if (!baseStat.isDirectory()) {
    const f = emptyFacts(absRoot, scope, generatedAt, maxFiles)
    f.problems.push(`扫描路径不是目录：${scope || '.'}`)
    return f
  }
  // 符号链接分量解析后仍须落在根内（防 scope 中外层目录是链接指向根外）。
  try {
    const rootReal = realpathSync(absRoot)
    const baseReal = realpathSync(base)
    if (isOutside(relative(rootReal, baseReal))) {
      const f = emptyFacts(absRoot, scope, generatedAt, maxFiles)
      f.problems.push(`scope 越出根（符号链接解析后）：${scope}`)
      return f
    }
  } catch {
    const f = emptyFacts(absRoot, scope, generatedAt, maxFiles)
    f.problems.push(`无法解析扫描路径：${scope || '.'}`)
    return f
  }

  const problems: string[] = []
  const inputs: CodeFactsInputFile[] = []
  let skippedFiles = 0
  let truncated = false
  let stop = false

  const visit = (dir: string): void => {
    if (stop) return
    let entries: import('node:fs').Dirent[]
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch (e) {
      problems.push(`读取目录失败 ${posixPath(relative(absRoot, dir)) || '.'}：${e instanceof Error ? e.message : String(e)}`)
      return
    }
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      if (stop) return
      if (entry.isSymbolicLink()) { skippedFiles += 1; continue }
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (skip.has(entry.name)) continue
        visit(full)
        continue
      }
      if (!entry.isFile()) continue
      const language = languageOf(entry.name)
      if (!language) { skippedFiles += 1; continue }
      if (inputs.length >= maxFiles) {
        truncated = true
        stop = true
        return
      }
      try {
        const st = statSync(full)
        if (st.size > maxBytes) {
          skippedFiles += 1
          problems.push(`跳过超大文件 ${posixPath(relative(absRoot, full))}（${st.size} 字节 > 上限 ${maxBytes}）`)
          continue
        }
        const content = readFileSync(full, 'utf8')
        inputs.push({ path: posixPath(relative(absRoot, full)), content })
      } catch (e) {
        skippedFiles += 1
        problems.push(`读取文件失败 ${posixPath(relative(absRoot, full))}：${e instanceof Error ? e.message : String(e)}`)
      }
    }
  }
  visit(base)

  if (truncated) problems.push(`文件数达到上限 ${maxFiles}——已按截断提取（覆盖面不全）`)

  const facts = extractCodeFacts(inputs, { root: absRoot, scope, generatedAt, problems })
  facts.available = true
  facts.stats.skippedFiles = skippedFiles
  facts.stats.truncated = truncated
  facts.stats.maxFiles = maxFiles
  return facts
}
