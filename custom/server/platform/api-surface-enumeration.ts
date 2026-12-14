// custom/server/platform/api-surface-enumeration.ts
/**
 * API 面枚举器（规格 docs/superpowers/specs/2026-12-10-retro-batch5-gate-infrastructure.md 变更 3）。
 *
 * 做两件事：
 * 1. 静态解析装配文件（及其 register*(app) 注册助手所在模块）的全部 `app.use(…)` 挂载点并逐个归类：
 *    路由器挂载（`接收者.routes()`）、路由器的 allowedMethods 配套、非路由器中间件。
 * 2. 路由器挂载按 import 语句定位模块，用生产同款加载器（ts-node）加载模块取 Router 实例读 stack；
 *    模块导出里取不到实例的（工厂创建、函数内局部常量）按调用方传入的补充登记做静态抽取，来源标 static。
 *
 * 约束：
 * - 不执行 registerRoutes——它夹带启动巡检环、Loop 子系统等后台任务（bootstrap/routes.ts:674-728）。
 * - 被加载模块的 HOME / HERMES_HOME / HERMES_WEB_UI_HOME 指向临时目录，函数返回前恢复。
 * - 本文件没有导入期副作用，加载动作只发生在 enumerateApiSurface 内；它由 scripts/api-contract.mjs
 *   经 `node -r ts-node/register --eval "require(…)"` 以 CommonJS 加载。
 * - 观察面的性质：加载模块读注册栈，不是对运行中服务的探测。
 */
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { normalizePattern, type PlatformRouteAccess, type PlatformRouteMethod } from './authz/route-guard'

export const API_SURFACE_SCHEMA_VERSION = 1

const HTTP_METHODS: readonly PlatformRouteMethod[] = ['DELETE', 'GET', 'PATCH', 'POST', 'PUT']
const ROUTER_VERBS = 'get|post|put|patch|delete|all'
const MAX_HELPER_DEPTH = 3

export type MountKind = 'router' | 'allowed-methods' | 'middleware'
export type CoverageClass = 'enumerated' | 'supplement' | 'middleware' | 'unclassified'
export type EndpointSource = 'runtime' | 'static'

interface LayerLike { path?: unknown; methods?: unknown }
interface RouterLike { stack: unknown; opts?: { prefix?: string } }

export interface MountExpression {
  /** 挂载点所在文件的绝对路径 */
  file: string
  line: number
  /** 挂载表达式（空白归一） */
  expr: string
  kind: MountKind
  /** 路由器挂载的接收者链（`a` / `a.b`）；非路由器挂载为 null */
  receiver: string | null
}

export interface SupplementDeclaration {
  /** `<挂载点所在文件相对仓根>#<挂载表达式>` */
  mount: string
  /** 路由器所在模块（相对仓根） */
  module: string
  /**
   * 路由面横跨多个模块时列出其余模块（如 graphAssembly.router：createGraphRunRouter
   * 建路由器、graph-assembly.ts 再追加两条 GET）。额外模块只扫路由变量的字面量调用，
   * 不要求 `new Router(`；声明文件错了（模块里另有 new Router）按错误处理，不静默漏。
   */
  extraModules?: string[]
  note: string
}

export interface SurfaceEndpoint {
  method: PlatformRouteMethod
  path: string
  access: PlatformRouteAccess | null
  source: EndpointSource
  router: string
}

export interface MountSiteRecord {
  at: string
  file: string
  line: number
  expr: string
  kind: MountKind
  coverage: CoverageClass
  router: string | null
  routes: number
  note: string
}

export interface StaticRoute { method: PlatformRouteMethod; path: string; line: number }

export interface StaticExtraction {
  routerVariable: string | null
  prefix: string
  routes: StaticRoute[]
  /** 模块内对路由变量的其它用法（传给别的函数、改前缀等）——静态抽取看不到它们注册的路由 */
  otherUses: Array<{ line: number; text: string }>
  errors: string[]
}

export interface HandwrittenLiteral { line: number; operator: string; literal: string }

export interface ApiSurfaceObservation {
  schemaVersion: number
  scannedFiles: string[]
  mountSites: MountSiteRecord[]
  /** 按（路径，方法）排序去重后的端点面 */
  endpoints: SurfaceEndpoint[]
  regexpRoutes: Array<{ router: string; path: string }>
  /** 手写端点文件里全部 `ctx.path` 判定字面量 */
  handwrittenLiterals: HandwrittenLiteral[]
  /** 加载成功但栈里没有端点的路由器——路由可能在别处运行期追加，读栈时看不到 */
  emptyRouters: string[]
  loadErrors: Array<{ router: string; module: string; message: string }>
  supplementErrors: Array<{ mount: string; message: string }>
  helperErrors: Array<{ file: string; helper: string; message: string }>
  counts: {
    mountSites: number
    enumerated: number
    supplement: number
    middleware: number
    unclassified: number
    allowedMethods: number
    duplicateDeclarations: number
    endpoints: number
    staticEndpoints: number
  }
}

// ———————————————————————— 词法层 ————————————————————————

function skipString(src: string, start: number): number {
  const quote = src[start]
  let i = start + 1
  while (i < src.length) {
    const ch = src[i]
    if (ch === '\\') { i += 2; continue }
    if (ch === quote) return i + 1
    if (quote !== '`' && ch === '\n') return i
    i += 1
  }
  return i
}

/** 模板字面量：走到收尾反引号之后；`${…}` 内按括号配对递归，嵌套模板与引号都跳过。 */
function skipTemplate(src: string, start: number): number {
  let i = start + 1
  while (i < src.length) {
    const ch = src[i]
    if (ch === '\\') { i += 2; continue }
    if (ch === '`') return i + 1
    if (ch === '$' && src[i + 1] === '{') { i = skipBraced(src, i + 2); continue }
    i += 1
  }
  return i
}

function skipBraced(src: string, start: number): number {
  let depth = 1
  let i = start
  while (i < src.length) {
    const ch = src[i]
    if (ch === '\\') { i += 2; continue }
    if (ch === '`') { i = skipTemplate(src, i); continue }
    if (ch === "'" || ch === '"') { i = skipString(src, i); continue }
    if (ch === '{') depth += 1
    else if (ch === '}') {
      depth -= 1
      if (depth === 0) return i + 1
    }
    i += 1
  }
  return i
}

/** 上一个词是运算位置（return、逗号、括号等）时，`/` 开启正则字面量而不是除号。 */
function regexCanStart(output: string): boolean {
  const match = /([\w$)\]]+)\s*$/.exec(output)
  if (!match) return true
  const token = match[1]
  if (/^[\w$]+$/.test(token)) {
    return /^(return|case|typeof|in|of|new|delete|void|instanceof|do|else|yield|await|throw)$/.test(token)
  }
  return false
}

/** 注释内容替换成空格（换行保留）：字符位置与行号不变，字符串、模板、正则里的 `//` 不受影响。 */
export function stripComments(src: string): string {
  let out = ''
  let i = 0
  const blank = (end: number) => {
    for (let k = i; k < end; k += 1) out += src[k] === '\n' ? '\n' : ' '
  }
  while (i < src.length) {
    const ch = src[i]
    const next = src[i + 1]
    if (ch === '/' && next === '/') {
      let end = src.indexOf('\n', i)
      if (end < 0) end = src.length
      blank(end)
      i = end
      continue
    }
    if (ch === '/' && next === '*') {
      let end = src.indexOf('*/', i + 2)
      end = end < 0 ? src.length : end + 2
      blank(end)
      i = end
      continue
    }
    if (ch === "'" || ch === '"') {
      const end = skipString(src, i)
      out += src.slice(i, end)
      i = end
      continue
    }
    if (ch === '`') {
      const end = skipTemplate(src, i)
      out += src.slice(i, end)
      i = end
      continue
    }
    if (ch === '/' && regexCanStart(out)) {
      // 正则字面量：走到不在字符类内的收尾斜杠。
      let end = i + 1
      let inClass = false
      while (end < src.length) {
        const c = src[end]
        if (c === '\\') { end += 2; continue }
        if (c === '\n') break
        if (c === '[') inClass = true
        else if (c === ']') inClass = false
        else if (c === '/' && !inClass) { end += 1; break }
        end += 1
      }
      out += src.slice(i, end)
      i = end
      continue
    }
    out += ch
    i += 1
  }
  return out
}

/** `open` 指向左括号；返回配对右括号之后的位置（引号与模板内的括号不计）。取不到配对返回文本长度。 */
export function matchingParen(src: string, open: number): number {
  let depth = 0
  let i = open
  while (i < src.length) {
    const ch = src[i]
    if (ch === "'" || ch === '"') { i = skipString(src, i); continue }
    if (ch === '`') { i = skipTemplate(src, i); continue }
    if (ch === '(') depth += 1
    else if (ch === ')') {
      depth -= 1
      if (depth === 0) return i + 1
    }
    i += 1
  }
  return src.length
}

function lineOf(text: string, index: number): number {
  let line = 1
  for (let i = 0; i < index && i < text.length; i += 1) if (text.charCodeAt(i) === 10) line += 1
  return line
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** 包住 index 的最近一对括号的开字符；取不到返回空串。字符串里的括号不感知，误判只会多报不会漏报。 */
function enclosingOpener(text: string, index: number): string {
  let depth = 0
  for (let i = index - 1; i >= 0; i -= 1) {
    const ch = text[i]
    if (ch === ')' || ch === ']' || ch === '}') depth += 1
    else if (ch === '(' || ch === '[' || ch === '{') {
      if (depth === 0) return ch
      depth -= 1
    }
  }
  return ''
}

// ———————————————————————— 导入与模块定位 ————————————————————————

/** import 语句的本地名 → 模块说明符。`import type` 与子句里的 `type` 成员不产生绑定。 */
export function parseImportBindings(src: string): Map<string, string> {
  const map = new Map<string, string>()
  const re = /^import\s+(type\s+)?([\s\S]*?)\s+from\s+['"]([^'"]+)['"]/gm
  let match: RegExpExecArray | null
  while ((match = re.exec(src)) !== null) {
    if (match[1]) continue
    const clause = match[2].trim()
    const spec = match[3]
    const add = (local: string) => { if (local) map.set(local, spec) }
    const braceAt = clause.indexOf('{')
    const before = (braceAt >= 0 ? clause.slice(0, braceAt) : clause).trim().replace(/,$/, '').trim()
    if (before.startsWith('* as ')) add(before.slice(5).trim())
    else if (before) add(before)
    if (braceAt >= 0) {
      const inner = clause.slice(braceAt + 1, clause.lastIndexOf('}'))
      for (const raw of inner.split(',')) {
        const part = raw.trim()
        if (!part || /^type\s/.test(part)) continue
        const [original, alias] = part.split(/\s+as\s+/).map((s) => s.trim())
        add(alias || original)
      }
    }
  }
  return map
}

function isFile(path: string): boolean {
  try { return statSync(path).isFile() } catch { return false }
}

/** 相对说明符解析到磁盘文件（`.ts` / `index.ts` 等候选）；裸包名与非相对说明符返回 null。 */
export function resolveTsModule(fromFile: string, spec: string): string | null {
  if (!spec.startsWith('.')) return null
  const base = resolve(dirname(fromFile), spec)
  const candidates = [base, `${base}.ts`, `${base}.tsx`, `${base}.mts`, `${base}.js`, join(base, 'index.ts'), join(base, 'index.js')]
  for (const candidate of candidates) if (isFile(candidate)) return candidate
  return null
}

// ———————————————————————— 挂载点 ————————————————————————

/** 全文定位 `app.use(`（不按行锚定：行尾带分号、跨行调用、行尾注释带括号都取到同一个表达式）。 */
export function findMountExpressions(file: string, src: string): MountExpression[] {
  const text = stripComments(src)
  const mounts: MountExpression[] = []
  const re = /(?<![\w$.])app\.use\(/g
  let match: RegExpExecArray | null
  while ((match = re.exec(text)) !== null) {
    // match[0] 以左括号结尾：open 指向左括号本身，matchingParen 从它起算配对。
    const open = match.index + match[0].length - 1
    const close = matchingParen(text, open)
    const expr = text.slice(open + 1, Math.max(open + 1, close - 1)).replace(/\s+/g, ' ').trim()
    const classified = classifyMount(expr)
    mounts.push({ file, line: lineOf(text, match.index), expr, kind: classified.kind, receiver: classified.receiver })
  }
  return mounts
}

export function classifyMount(expr: string): { kind: MountKind; receiver: string | null } {
  const router = /^([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\.routes\(\)$/.exec(expr)
  if (router) return { kind: 'router', receiver: router[1] }
  if (/\.allowedMethods\(\)$/.test(expr)) return { kind: 'allowed-methods', receiver: null }
  return { kind: 'middleware', receiver: null }
}

export interface HelperCall { name: string; line: number; local: boolean; target: string | null }

/** `registerXxx(app)` 形态的注册助手调用：本文件内定义的不再追，导入的解析到定义文件。 */
export function findRegistrationHelperCalls(file: string, src: string): HelperCall[] {
  const text = stripComments(src)
  const imports = parseImportBindings(text)
  const calls: HelperCall[] = []
  const re = /(?<![\w$.])(register[A-Za-z0-9_$]*)\(\s*app\s*\)/g
  let match: RegExpExecArray | null
  while ((match = re.exec(text)) !== null) {
    const name = match[1]
    if (calls.some((call) => call.name === name)) continue
    const local = new RegExp(`(?:function\\s+${escapeRegExp(name)}\\s*\\(|(?:const|let|var)\\s+${escapeRegExp(name)}\\s*=)`).test(text)
    const spec = imports.get(name)
    calls.push({ name, line: lineOf(text, match.index), local, target: !local && spec ? resolveTsModule(file, spec) : null })
  }
  return calls
}

// ———————————————————————— 补充登记的静态抽取 ————————————————————————

function joinRoutePath(prefix: string, path: string): string {
  return `${prefix}${path}`.replace(/\/{2,}/g, '/')
}

function isHttpMethod(value: unknown): value is PlatformRouteMethod {
  return typeof value === 'string' && (HTTP_METHODS as readonly string[]).includes(value)
}

/** 模块导出里取不到实例的路由器，按「文件内唯一的 `const <变量> = new Router(`」静态抽路由。
 *  抽不全的形态一律报错而不是漏掉：路径不是字面量、嵌套挂载子路由器、把路由变量交给别的函数。 */
export function extractStaticRoutes(src: string): StaticExtraction {
  const text = stripComments(src)
  const result: StaticExtraction = { routerVariable: null, prefix: '', routes: [], otherUses: [], errors: [] }
  const news = [...text.matchAll(/new Router\s*\(/g)]
  if (news.length !== 1) {
    result.errors.push(`模块内 new Router( 出现 ${news.length} 次，补充登记要求恰好一次`)
    if (news.length === 0) return result
  }
  const declarer = /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::\s*[^=;]+)?=\s*new Router\s*\(/.exec(text)
  if (!declarer) {
    result.errors.push('找不到「const <变量> = new Router(」声明')
    return result
  }
  const variable = declarer[1]
  result.routerVariable = variable
  const constructorOpen = declarer.index + declarer[0].length - 1
  const constructorArgs = text.slice(constructorOpen + 1, matchingParen(text, constructorOpen) - 1)
  const prefix = /\bprefix\s*:\s*(['"])([^'"]*)\1/.exec(constructorArgs)
  if (/\bprefix\s*:/.test(constructorArgs) && !prefix) result.errors.push('new Router 的 prefix 不是字符串字面量')
  result.prefix = prefix ? prefix[2] : ''

  const verbRe = new RegExp(`(?<![\\w$./])${escapeRegExp(variable)}\\.(${ROUTER_VERBS})\\(`, 'g')
  let match: RegExpExecArray | null
  while ((match = verbRe.exec(text)) !== null) {
    const line = lineOf(text, match.index)
    const open = match.index + match[0].length - 1
    const args = text.slice(open + 1, matchingParen(text, open) - 1)
    const literal = /^\s*(['"`])([^'"`]*)\1/.exec(args)
    if (!literal) {
      result.errors.push(`L${line}: router.${match[1]} 的路径不是字面量`)
      continue
    }
    if (literal[1] === '`' && literal[2].includes('${')) {
      result.errors.push(`L${line}: router.${match[1]} 的路径是带插值的模板字符串`)
      continue
    }
    if (!literal[2].startsWith('/')) {
      result.errors.push(`L${line}: router.${match[1]} 的路径不以 / 开头`)
      continue
    }
    result.routes.push({ method: match[1].toUpperCase() as PlatformRouteMethod, path: joinRoutePath(result.prefix, literal[2]), line })
  }

  const useRe = new RegExp(`(?<![\\w$./])${escapeRegExp(variable)}\\.use\\(`, 'g')
  while ((match = useRe.exec(text)) !== null) {
    const open = match.index + match[0].length - 1
    const args = text.slice(open + 1, matchingParen(text, open) - 1)
    if (/\.routes\(\)/.test(args)) result.errors.push(`L${lineOf(text, match.index)}: router.use 里嵌套挂载了子路由器，静态抽取看不到它的路由`)
  }

  const useOfVar = new RegExp(`(?<![\\w$./])${escapeRegExp(variable)}\\b`, 'g')
  while ((match = useOfVar.exec(text)) !== null) {
    const line = lineOf(text, match.index)
    const lineText = (text.split('\n')[line - 1] ?? '').trim()
    const after = text.slice(match.index + variable.length)
    if (/^\s*\.\s*(?:get|post|put|patch|delete|all|use|routes|allowedMethods)\s*\(/.test(after)) continue
    if (new RegExp(`^(?:const|let|var)\\s+${escapeRegExp(variable)}\\b`).test(lineText)) continue
    if (new RegExp(`^return\\s+${escapeRegExp(variable)}\\s*;?$`).test(lineText)) continue
    // 对象字面量的简写属性（return { router, … }）不改变路由面；作为函数实参被传走则算其它用法。
    const nextSignificant = /^\s*([,})\]])/.exec(after)?.[1]
    if ((nextSignificant === ',' || nextSignificant === '}') && enclosingOpener(text, match.index) === '{') continue
    result.otherUses.push({ line, text: lineText })
  }
  return result
}

/**
 * 补充登记的额外模块：只抽「<路由变量>.<动词>(<字面量>」调用（路由器在别的模块创建，
 * 这里是追加注册）。模块里出现 `new Router(` 说明声明指错了文件，按错误处理。
 */
export function extractStaticExtraRoutes(src: string, variable: string): StaticExtraction {
  const text = stripComments(src)
  const result: StaticExtraction = { routerVariable: variable, prefix: '', routes: [], otherUses: [], errors: [] }
  if (/new Router\s*\(/.test(text)) {
    result.errors.push('额外模块里出现 new Router(——补充登记的 module 指错了文件')
    return result
  }
  const verbRe = new RegExp(`(?<![\\w$./])${escapeRegExp(variable)}\\.(${ROUTER_VERBS})\\(`, 'g')
  let match: RegExpExecArray | null
  while ((match = verbRe.exec(text)) !== null) {
    const line = lineOf(text, match.index)
    const open = match.index + match[0].length - 1
    const args = text.slice(open + 1, matchingParen(text, open) - 1)
    const literal = /^\s*(['"`])([^'"`]*)\1/.exec(args)
    if (!literal) {
      result.errors.push(`L${line}: ${variable}.${match[1]} 的路径不是字面量`)
      continue
    }
    if (literal[1] === '`' && literal[2].includes('${')) {
      result.errors.push(`L${line}: ${variable}.${match[1]} 的路径是带插值的模板字符串`)
      continue
    }
    if (!literal[2].startsWith('/')) {
      result.errors.push(`L${line}: ${variable}.${match[1]} 的路径不以 / 开头`)
      continue
    }
    result.routes.push({ method: match[1].toUpperCase() as PlatformRouteMethod, path: literal[2], line })
  }
  const useRe = new RegExp(`(?<![\\w$./])${escapeRegExp(variable)}\\.use\\(`, 'g')
  while ((match = useRe.exec(text)) !== null) {
    const open = match.index + match[0].length - 1
    const args = text.slice(open + 1, matchingParen(text, open) - 1)
    if (/\.routes\(\)/.test(args)) result.errors.push(`L${lineOf(text, match.index)}: 额外模块的 ${variable}.use 里嵌套挂载了子路由器，静态抽取看不到它的路由`)
  }
  return result
}

// ———————————————————————— 运行期读栈 ————————————————————————

function isRouterLike(value: unknown): value is RouterLike {
  return typeof value === 'object' && value !== null && Array.isArray((value as RouterLike).stack)
}

/** 读 Router 的 stack 得端点。层路径直接取 `layer.path`：@koa/router 15.5.0 在 register 末尾对每个路由层
 *  执行 setPrefix(this.opts.prefix)（嵌套挂载克隆进父栈的层也带挂载前缀），层路径一定已含前缀——
 *  再拼一次 opts.prefix 会得到 '/api/x/api/x/y' 这种叠写路径，路由政策与消费者调用全部对不上
 *  （2026-12-12 实测主干登记 1431 个端点里 739 个叠写；守门见 custom/__tests__/api-contract-policy-crosscheck.test.ts）。 */
export function routerEndpoints(router: RouterLike): { endpoints: Array<{ method: PlatformRouteMethod; path: string }>; regexpRoutes: string[] } {
  const endpoints: Array<{ method: PlatformRouteMethod; path: string }> = []
  const regexpRoutes: string[] = []
  for (const layer of (router.stack as LayerLike[])) {
    const methods = Array.isArray(layer.methods) ? layer.methods : []
    if (typeof layer.path !== 'string') {
      if (methods.some((method) => isHttpMethod(method))) regexpRoutes.push(String(layer.path))
      continue
    }
    for (const method of methods) {
      if (isHttpMethod(method)) endpoints.push({ method, path: layer.path })
    }
  }
  return { endpoints, regexpRoutes }
}

/** 端点 → 平台访问档；键与 route-guard 同一归一口径（方法 + 归一后的路径模式）。 */
export function buildAccessIndex(policies: readonly PlatformRoutePolicyLike[]): Map<string, PlatformRouteAccess> {
  const index = new Map<string, PlatformRouteAccess>()
  for (const policy of policies) {
    const key = `${policy.method} ${normalizePattern(policy.pathPattern)}`
    if (!index.has(key)) index.set(key, policy.access)
  }
  return index
}

interface PlatformRoutePolicyLike { method: PlatformRouteMethod; pathPattern: string; access: PlatformRouteAccess }

/** 手写端点文件里全部 `ctx.path` 判定字面量（=== / !== / startsWith）。 */
export function findHandwrittenLiterals(src: string): HandwrittenLiteral[] {
  const text = stripComments(src)
  const found: HandwrittenLiteral[] = []
  const re = /\bctx\.path\s*(!==|===|\.startsWith\()\s*(['"`])([^'"`]*)\2/g
  let match: RegExpExecArray | null
  while ((match = re.exec(text)) !== null) {
    found.push({ line: lineOf(text, match.index), operator: match[1], literal: match[3] })
  }
  return found
}

// ———————————————————————— 主流程 ————————————————————————

export interface EnumerateOptions {
  /** 仓根：输出里的路径都按它算相对路径 */
  root: string
  /** 装配文件绝对路径（vendor/hermes-studio/packages/server/src/bootstrap/routes.ts） */
  entryFile: string
  /** 手写端点文件绝对路径（vendor/hermes-studio/packages/server/src/bootstrap/http.ts） */
  handwrittenFile: string
  /** 补充登记：模块导出里取不到实例的路由器挂载 */
  supplements?: SupplementDeclaration[]
  /**
   * 路由政策登记表（`registries/server/platform-route-policy.ts` 导出的 `platformRoutePolicies`），
   * 由调用方加载后传入。本文件经符号链接进入上游服务端代码树参与类型检查，那边按链接后的路径
   * 解析相对导入，到仓根登记表的相对路径解析不到；所以这里不用导入，也不给默认空表——空表会让
   * 每个端点的访问档悄悄缺失（规格 2026-12-12-release-chain-live-closeout）。
   */
  routePolicies: readonly PlatformRoutePolicyLike[]
}

interface ResolvedMount {
  coverage: CoverageClass
  routes: Array<{ method: PlatformRouteMethod; path: string }>
  source: EndpointSource
  note: string
}

type ModuleLoader = (file: string) => { module?: Record<string, unknown>; error?: string }

interface MountReport {
  loadErrors: ApiSurfaceObservation['loadErrors']
  supplementErrors: ApiSurfaceObservation['supplementErrors']
  regexpRoutes: ApiSurfaceObservation['regexpRoutes']
  emptyRouters: string[]
}

function walkMember(value: unknown, segments: string[]): unknown {
  let current: unknown = value
  for (const segment of segments) {
    if (typeof current !== 'object' || current === null) return undefined
    current = (current as Record<string, unknown>)[segment]
  }
  return current
}

/** 按码元比较（不随区域设置变化），观察文件与入库登记才能逐字节对账。 */
export function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

/** 解析一个路由器接收者：import 绑定走加载读栈；取不到实例的查补充登记（静态抽取）。 */
export function resolveRouterMount(args: {
  root: string
  fileRel: string
  expr: string
  receiver: string
  imported: boolean
  moduleFile: string | null
  supplement: SupplementDeclaration | undefined
  loadModule: ModuleLoader
  report: MountReport
}): ResolvedMount {
  const { root, fileRel, expr, receiver, moduleFile, supplement, loadModule, report } = args
  const segments = receiver.split('.')
  const unclassified = (note: string): ResolvedMount => ({ coverage: 'unclassified', routes: [], source: 'runtime', note })
  if (moduleFile) {
    const loaded = loadModule(moduleFile)
    if (loaded.error || !loaded.module) {
      const message = loaded.error ?? '模块没有导出'
      report.loadErrors.push({ router: receiver, module: relative(root, moduleFile), message: message.slice(0, 600) })
      return unclassified(`模块加载失败：${message.slice(0, 300)}`)
    }
    const mod = loaded.module
    // 命名导入 → mod[本地名]；默认导入与命名空间导入经 ts-node 的 CommonJS 互操作后落在 mod.default 或直接是导出名。
    const value = [walkMember(mod, segments), walkMember(mod, segments.slice(1)), walkMember(mod.default, segments.slice(1))].find(isRouterLike)
    if (!value) return unclassified(`模块导出 ${receiver} 不是 Router 实例`)
    const stack = routerEndpoints(value)
    for (const path of stack.regexpRoutes) report.regexpRoutes.push({ router: receiver, path })
    if (stack.endpoints.length === 0) report.emptyRouters.push(receiver)
    return { coverage: 'enumerated', routes: stack.endpoints, source: 'runtime', note: '' }
  }
  if (args.imported) return unclassified('import 的模块解析不到文件')
  if (!supplement) return unclassified('接收者不是 import 绑定（工厂创建或局部常量），且没有补充登记')
  const mountKey = `${fileRel}#${expr}`
  const extraction = extractStaticRoutes(readFileSync(join(root, supplement.module), 'utf8'))
  const problems = [
    ...extraction.errors,
    ...extraction.otherUses.map((use) => `L${use.line}: 路由变量的其它用法「${use.text}」`),
  ]
  // 额外模块：路由面横跨多模块时逐个抽追加注册；任何错误都进 supplementErrors。
  const extraExtractions: StaticExtraction[] = []
  for (const extra of supplement.extraModules ?? []) {
    let src: string
    try {
      src = readFileSync(join(root, extra), 'utf8')
    } catch (error) {
      problems.push(`额外模块读不到（${extra}）：${(error as Error).message}`)
      continue
    }
    const extraExtraction = extractStaticExtraRoutes(src, extraction.routerVariable ?? '')
    extraExtractions.push(extraExtraction)
    problems.push(...extraExtraction.errors)
  }
  if (problems.length > 0) {
    report.supplementErrors.push({ mount: mountKey, message: problems.join('；') })
    return unclassified(`补充登记的静态抽取不完整：${problems[0]}`)
  }
  const routes = [...extraction.routes, ...extraExtractions.flatMap((e) => e.routes)]
  return { coverage: 'supplement', routes, source: 'static', note: supplement.note }
}

export function enumerateApiSurface(options: EnumerateOptions): ApiSurfaceObservation {
  if (!Array.isArray(options.routePolicies)) {
    throw new Error('enumerateApiSurface：缺 routePolicies（路由政策登记表须由调用方传入；不给默认空表，免得访问档整体缺失）')
  }
  const root = resolve(options.root)
  const supplementIndex = new Map<string, SupplementDeclaration>()
  for (const supplement of options.supplements ?? []) supplementIndex.set(supplement.mount, supplement)

  const observation: ApiSurfaceObservation = {
    schemaVersion: API_SURFACE_SCHEMA_VERSION,
    scannedFiles: [],
    mountSites: [],
    endpoints: [],
    regexpRoutes: [],
    handwrittenLiterals: [],
    emptyRouters: [],
    loadErrors: [],
    supplementErrors: [],
    helperErrors: [],
    counts: {
      mountSites: 0, enumerated: 0, supplement: 0, middleware: 0, unclassified: 0,
      allowedMethods: 0, duplicateDeclarations: 0, endpoints: 0, staticEndpoints: 0,
    },
  }

  // 静态段：挂载点与注册助手递归。
  const mounts: MountExpression[] = []
  const visited = new Set<string>()
  const walk = (file: string, depth: number): void => {
    if (visited.has(file) || depth > MAX_HELPER_DEPTH) return
    visited.add(file)
    observation.scannedFiles.push(relative(root, file))
    const src = readFileSync(file, 'utf8')
    mounts.push(...findMountExpressions(file, src))
    for (const call of findRegistrationHelperCalls(file, src)) {
      if (call.local) continue
      if (!call.target) {
        observation.helperErrors.push({ file: relative(root, file), helper: call.name, message: `L${call.line}: 注册助手的定义文件解析不到` })
        continue
      }
      walk(call.target, depth + 1)
    }
  }
  walk(resolve(options.entryFile), 0)
  observation.handwrittenLiterals = findHandwrittenLiterals(readFileSync(resolve(options.handwrittenFile), 'utf8'))

  const accessIndex = buildAccessIndex(options.routePolicies)

  // 运行期段：加载路由模块读栈。HOME 指向临时目录，被加载模块即使用户目录也不会碰到真实用户数据。
  const isoHome = mkdtempSync(join(tmpdir(), 'api-surface-home-'))
  const savedEnv = { HOME: process.env.HOME, HERMES_HOME: process.env.HERMES_HOME, HERMES_WEB_UI_HOME: process.env.HERMES_WEB_UI_HOME }
  for (const key of Object.keys(savedEnv) as Array<keyof typeof savedEnv>) process.env[key] = isoHome
  const moduleCache = new Map<string, { module?: Record<string, unknown>; error?: string }>()
  const loadModule: ModuleLoader = (file) => {
    const hit = moduleCache.get(file)
    if (hit) return hit
    let entry: { module?: Record<string, unknown>; error?: string }
    try {
      entry = { module: require(file) as Record<string, unknown> }
    } catch (error) {
      entry = { error: error instanceof Error ? error.message : String(error) }
    }
    moduleCache.set(file, entry)
    return entry
  }
  const report: MountReport = {
    loadErrors: observation.loadErrors,
    supplementErrors: observation.supplementErrors,
    regexpRoutes: observation.regexpRoutes,
    emptyRouters: observation.emptyRouters,
  }

  try {
    const seen = new Set<string>()
    const resolved = new Map<string, ResolvedMount>()
    for (const mount of mounts) {
      if (mount.kind === 'allowed-methods') { observation.counts.allowedMethods += 1; continue }
      const fileRel = relative(root, mount.file)
      if (mount.kind === 'middleware') {
        observation.mountSites.push({ at: `${fileRel}:${mount.line}`, file: fileRel, line: mount.line, expr: mount.expr, kind: mount.kind, coverage: 'middleware', router: null, routes: 0, note: '' })
        continue
      }
      // 同一接收者在多处挂载只解析一次；跨接收者的重复端点才计重复声明。
      const receiver = mount.receiver ?? ''
      const resolveKey = `${fileRel}#${receiver}`
      if (!resolved.has(resolveKey)) {
        const imports = parseImportBindings(readFileSync(mount.file, 'utf8'))
        const spec = imports.get(receiver.split('.')[0] ?? '')
        resolved.set(resolveKey, resolveRouterMount({
          root, fileRel, expr: mount.expr, receiver, imported: Boolean(spec),
          moduleFile: spec ? resolveTsModule(mount.file, spec) : null,
          supplement: supplementIndex.get(`${fileRel}#${mount.expr}`),
          loadModule, report,
        }))
      }
      const outcome = resolved.get(resolveKey) as ResolvedMount
      observation.mountSites.push({ at: `${fileRel}:${mount.line}`, file: fileRel, line: mount.line, expr: mount.expr, kind: mount.kind, coverage: outcome.coverage, router: receiver, routes: outcome.routes.length, note: outcome.note })
      for (const endpoint of outcome.routes) {
        const key = `${endpoint.method} ${endpoint.path}`
        if (seen.has(key)) { observation.counts.duplicateDeclarations += 1; continue }
        seen.add(key)
        observation.endpoints.push({ method: endpoint.method, path: endpoint.path, access: accessIndex.get(key) ?? null, source: outcome.source, router: receiver })
        if (outcome.source === 'static') observation.counts.staticEndpoints += 1
      }
    }
  } finally {
    for (const key of Object.keys(savedEnv) as Array<keyof typeof savedEnv>) {
      if (savedEnv[key] === undefined) delete process.env[key]
      else process.env[key] = savedEnv[key]
    }
    try { rmSync(isoHome, { recursive: true, force: true }) } catch { /* 临时目录清理失败不影响观察结果 */ }
  }

  observation.endpoints.sort((a, b) => compareStrings(a.path, b.path) || compareStrings(a.method, b.method))
  observation.emptyRouters.sort(compareStrings)
  for (const record of observation.mountSites) observation.counts[record.coverage] += 1
  observation.counts.mountSites = observation.mountSites.length
  observation.counts.endpoints = observation.endpoints.length
  return observation
}
