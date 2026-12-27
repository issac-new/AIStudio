#!/usr/bin/env node
// API 面观察管线驱动（规格 docs/superpowers/specs/2026-12-10-retro-batch5-gate-infrastructure.md 变更 3）。
//
// 四个子命令：
//   observe [--check]  跑枚举器＋消费者扫描，产出观察文件到 .qgate/observations/
//                   （api-surface / api-openapi / api-expected / api-observed / api-breaking
//                    与 api-consumers/ 逐消费者文件——全部是入库登记或观察面的投影，评审正本
//                    在 registries/server/api-contract.json）；带 --check 时接着对账入库登记
//                   （判定同 check），有差异退出 1——四个 API 门的 command 步跑的是它，观察文件
//                   必须在同一格里刷新，契约步才读不到上一轮的旧文件
//   check           观察面对账入库登记：端点面增删/访问档变化/覆盖账漂移/未解析棘轮回升，
//                   有差异逐条列出并退出 1
//   write [--yes]   用观察面重写入库登记（重算 contentSha256；变更须人工评审后提交）
//   diff-released [--tag <tag>]  对上个发布 tag 的登记做破坏性差异 → api-breaking.json
//
// 观察面的性质（诚实声明）：加载模块读注册栈，不是对运行中服务的探测；不设 requireLive，
// 观察文件不声明 mode（契约执行器只在 requireLive 开启时才查 mode）。

import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDirectRun } from './lib/cli-contract.mjs'

const ROOT = resolve(fileURLToPath(import.meta.url), '../..')
const REGISTRY = 'registries/server/api-contract.json'
const OBS_DIR = '.qgate/observations'
const CONSUMERS_DIR = `${OBS_DIR}/api-consumers`
const SERVER_ROOT = join(ROOT, 'vendor/hermes-studio/packages/server')
const ENTRY_FILE = join(SERVER_ROOT, 'src/bootstrap/routes.ts')
const HANDWRITTEN_FILE = join(SERVER_ROOT, 'src/bootstrap/http.ts')

/** 破坏性判定的访问档收紧序：沿此序变严才算破坏（放宽不破坏）。 */
const ACCESS_ORDER = ['public', 'authenticated', 'profile', 'super-admin']
/** 消费者扫描根与归类（规格变更 3：web-client / scripts / sim-harness / agent-runtime）。 */
export const CONSUMER_ROOTS = [
  { id: 'web-client', dir: 'custom/client' },
  { id: 'scripts', dir: 'scripts' },
  { id: 'sim-harness', dir: 'simharness' },
  // exclude：根下不进消费者扫描的文件（相对根的路径）。只许列上游模块的镜像——它们是接口路径的提供方，
  // 不是调用方；守门测试要求每一条在上游基线的入库树里有同名文件（2026-12-27，规格
  // 2026-12-27-release-v1.0.38-overlay）。gateway/platforms/api_server.py 是智能体网关自带的接口服务端，
  // 随补丁触碰面同步进覆盖层。注意：本扫描按正则扫源码行，注释里带引号的接口路径示例也会被当成字面量计进来。
  { id: 'agent-runtime', dir: 'runtime', exclude: ['gateway/platforms/api_server.py'] },
]
const CONSUMER_EXTS = new Set(['.ts', '.mts', '.mjs', '.js', '.py', '.vue'])
/**
 * 补充登记种子：模块导出里取不到实例的路由器挂载（覆盖账的声明正本；registry.supplements
 * 初建账从这里取，之后随登记走）。mount 键必须与枚举器观察到的 `文件相对仓根#挂载表达式`
 * 逐字一致——对不上=声明失效，check 直接点名。
 */
const SUPPLEMENTS = [
  {
    mount: 'vendor/hermes-studio/packages/server/src/bootstrap/routes.ts#loopRouter.routes()',
    module: 'custom/server/loop/controllers/loop.ts',
    note: '工厂 createLoopRouter 创建，模块导出里取不到实例',
  },
  {
    mount: 'vendor/hermes-studio/packages/server/src/bootstrap/routes.ts#graphRouter.routes()',
    module: 'custom/server/loop/controllers/graph.ts',
    note: '工厂 createGraphRouter 创建',
  },
  {
    mount: 'vendor/hermes-studio/packages/server/src/bootstrap/routes.ts#graphAssembly.router.routes()',
    module: 'custom/server/loop/graph/graph-rest.ts',
    extraModules: ['custom/server/loop/graph/graph-assembly.ts'],
    note: '路由面横跨两模块：graph-rest 建路由器、graph-assembly 追加 engine/mind 两条 GET',
  },
  {
    mount: 'vendor/hermes-studio/packages/server/src/bootstrap/routes.ts#commandPost.fleetRouter.routes()',
    module: 'custom/server/controllers/hermes/fleet.ts',
    note: 'createFleetRouter 工厂创建，经 command-post 单例挂载',
  },
  {
    mount: 'vendor/hermes-studio/packages/server/src/custom/matrix/routes.ts#router.routes()',
    module: 'custom/server/matrix/routes.ts',
    note: '同文件工厂内创建，返回值挂载',
  },
]

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'))
}

function writeJson(file, value) {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`)
}

function loadRegistry() {
  const path = join(ROOT, REGISTRY)
  if (!existsSync(path)) {
    console.error(`[api-contract] 登记不存在：${REGISTRY}——先 observe 再 write 建账`)
    process.exit(2)
  }
  return readJson(path)
}

// ———————————————————————— 枚举器子进程 ————————————————————————

/** 在 server 根加载枚举器跑全量观察（ts-node 纯转译；HOME 隔离在枚举器内部做）。 */
function runEnumerator(supplements) {
  const supplementsFile = join(ROOT, OBS_DIR, 'api-supplements.input.json')
  const outFile = join(ROOT, OBS_DIR, 'api-surface.child.json')
  writeJson(supplementsFile, supplements ?? [])
  // rootDir 必须显式给：这套 TypeScript 6 的 TS5011 要求（common source 跨仓两棵树时
  // 无法自动推导）；transpile-only 下布局无意义，给 '/' 即可。
  const env = {
    ...process.env,
    TS_NODE_TRANSPILE_ONLY: '1',
    TS_NODE_COMPILER_OPTIONS: '{"module":"commonjs","target":"es2022","rootDir":"/","esModuleInterop":true}',
    API_CONTRACT_SUPPLEMENTS: supplementsFile,
    API_CONTRACT_OUT: outFile,
  }
  // --eval 加载：枚举器无导入期副作用；观察结果写临时文件（stdout 大对象会被
  // process.exit 截断未刷完的异步写——不走过管道）。被加载的路由模块会留下
  // 定时器/句柄，事件循环不会自己清，写完文件后显式退出。
  const script = `
    const { readFileSync, writeFileSync } = require('node:fs');
    const { createRequire } = require('node:module');
    const { pathToFileURL } = require('node:url');
    const req = createRequire(pathToFileURL(${JSON.stringify(SERVER_ROOT + '/package.json')}));
    const { enumerateApiSurface } = req(${JSON.stringify(join(ROOT, 'custom/server/platform/api-surface-enumeration.ts'))});
    // 路由政策登记表在这里加载后传给枚举器：枚举器不跨目录引仓根的登记表（规格 2026-12-12-release-chain-live-closeout）。
    const { platformRoutePolicies } = req(${JSON.stringify(join(ROOT, 'registries/server/platform-route-policy.ts'))});
    const supplements = JSON.parse(readFileSync(process.env.API_CONTRACT_SUPPLEMENTS, 'utf8'));
    const obs = enumerateApiSurface({
      root: ${JSON.stringify(ROOT)},
      entryFile: ${JSON.stringify(ENTRY_FILE)},
      handwrittenFile: ${JSON.stringify(HANDWRITTEN_FILE)},
      supplements,
      routePolicies: platformRoutePolicies,
    });
    writeFileSync(process.env.API_CONTRACT_OUT, JSON.stringify(obs));
    process.exit(0);
  `
  const r = spawnSync('node', ['--no-warnings', '-r', 'ts-node/register/transpile-only', '--eval', script], {
    cwd: SERVER_ROOT,
    env,
    encoding: 'utf8',
    timeout: 180_000,
  })
  try { rmSync(supplementsFile, { force: true }) } catch { /* 清理失败不影响结果 */ }
  if (r.error) throw new Error(`枚举器子进程失败：${r.error.message}`)
  if (r.status !== 0 || !existsSync(outFile)) {
    throw new Error(`枚举器退出码 ${r.status}：${(r.stderr ?? '').slice(-600) || '没有写出观察文件'}`)
  }
  const obs = readJson(outFile)
  try { rmSync(outFile, { force: true }) } catch { /* 清理失败不影响结果 */ }
  return obs
}

// ———————————————————————— 消费者扫描 ————————————————————————

/** 收集一个目录树下的源码文件路径。 */
function listSourceFiles(dir) {
  const out = []
  const walk = (d) => {
    let entries
    try {
      entries = readdirSync(d, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      const p = join(d, e.name)
      if (e.isDirectory()) {
        if (e.name === '__tests__' || e.name === 'node_modules' || e.name === 'dist') continue
        walk(p)
      } else if (CONSUMER_EXTS.has(e.name.slice(e.name.lastIndexOf('.')))) {
        out.push(p)
      }
    }
  }
  walk(dir)
  return out
}

/** 行首括号深度：只数圆括号与方括号，引号内不计。大于 0 表示这一行是前面开起的调用的续行。 */
function bracketDepthAtLineStart(lines, index) {
  let depth = 0
  for (let i = 0; i < index; i += 1) {
    const code = (lines[i] ?? '').replace(/(['"`])(?:\\.|(?!\1).)*\1/g, '')
    for (const ch of code) {
      if (ch === '(' || ch === '[') depth += 1
      else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1)
    }
  }
  return depth
}

/** 字面量之后、同一层实参表之内的原文：字面量后紧跟逗号（后面还有实参）才往下看，走到配对的右括号为止，
 *  最多 10 行。跨行调用把 method 选项写在后几行时靠它取到。 */
function argsAfterLiteral(lines, index, literalEnd) {
  const first = (lines[index] ?? '').slice(literalEnd)
  if (!/^\s*,/.test(first)) return ''
  const chunks = [first]
  let depth = 0
  for (let i = index; i < Math.min(lines.length, index + 10); i += 1) {
    const text = i === index ? first : (lines[i] ?? '')
    let quote = ''
    for (let c = 0; c < text.length; c += 1) {
      const ch = text[c]
      if (quote) {
        if (ch === '\\') c += 1
        else if (ch === quote) quote = ''
        continue
      }
      if (ch === "'" || ch === '"' || ch === '`') quote = ch
      else if (ch === '(' || ch === '[' || ch === '{') depth += 1
      else if (ch === ')' || ch === ']' || ch === '}') {
        if (depth === 0) return chunks.join('\n')
        depth -= 1
      }
    }
    if (i !== index) chunks.push(text)
  }
  return chunks.join('\n')
}

/** 包住这个字面量的那一次调用的原文：从调用名起，到字面量之后同一层实参表为止。
 *  本行找不到开括号（curl、命令行一行流）就取本行字面量之前的部分；本行是续行时把上一行接在前面。 */
function callTextAroundLiteral(lines, index, start, end) {
  const line = lines[index] ?? ''
  let depth = 0
  let from = 0
  for (let c = start - 1; c >= 0; c -= 1) {
    const ch = line[c]
    if (ch === ')' || ch === ']' || ch === '}') depth += 1
    else if (ch === '(' || ch === '[' || ch === '{') {
      if (depth === 0) {
        from = c
        while (from > 0 && /[\w$.]/.test(line[from - 1])) from -= 1
        break
      }
      depth -= 1
    }
  }
  const continuation = index > 0 && bracketDepthAtLineStart(lines, index) > 0
  const before = `${continuation ? `${lines[index - 1] ?? ''}\n` : ''}${line.slice(from, start)}`
  return { before, after: argsAfterLiteral(lines, index, end) }
}

/** 方法推断：只在包住这个字面量的那次调用的原文里找显式方法标记；找不到按 GET 记并计入未解析数。
 *  上下文不取「上一行」——并列的两个调用各占一行时，上一行的标记与本行无关（2026-12-12 实录：
 *  紧邻两行一个带 POST、一个不带，后者被判 POST；路径叠写修复后消费者矩阵门首次真核对，把它查了出来）。 */
export function inferMethod(lines, index, literalStart = -1, literalEnd = -1) {
  const line = lines[index] ?? ''
  let start = literalStart
  let end = literalEnd
  if (start < 0 || end < 0) {
    const first = /(['"`])\/api\/[^'"`]*\1/.exec(line)
    start = first?.index ?? 0
    end = first ? first.index + first[0].length : line.length
  }
  const { before, after } = callTextAroundLiteral(lines, index, start, end)
  // 位置参数形态：call('POST', 路径, 请求体)——紧挨在路径之前的方法字面量。
  const leading = /['"`](DELETE|PUT|PATCH|POST|GET)['"`]\s*,\s*$/.exec(before)
  if (leading) return { method: leading[1], resolved: true }
  const source = `${before}${line.slice(start, end)}${after}`
  const curl = /curl\s+[^]*?-X\s*(DELETE|PUT|PATCH|POST|GET)\b/.exec(source)
  if (curl) return { method: curl[1], resolved: true }
  const explicit = /method\s*:\s*['"]?(DELETE|PUT|PATCH|POST|GET)['"]?/.exec(source)
  if (explicit) return { method: explicit[1], resolved: true }
  const cli = /\b(?:studio|hermes)\s+(DELETE|PUT|PATCH|POST|GET)\s+\S*\/api\//.exec(source)
  if (cli) return { method: cli[1], resolved: true }
  const verbs = /\.(?:del|remove)\s*\(|\bmethod\s*=\s*['"]?(DELETE|PUT|PATCH|POST)['"]?/.exec(source)
  if (verbs) return { method: verbs[1] ?? 'DELETE', resolved: true }
  // 方法比较与字面量并列：字面量不包在调用里，而是与同一个条件里的方法比较写在一起（对请求上下文的
  // method 与 path 各做一次等值比较，测试里的假 fetch 桩常见）。同一行只有一个接口字面量、只出现一种方法
  // 比较时才认；两个并列分支各带各的方法时不猜（2026-12-27，规格 2026-12-27-release-v1.0.38-overlay）。
  const literalsOnLine = line.match(/(['"`])\/api\/[^'"`]*\1/g) ?? []
  const compared = new Set([...line.matchAll(/\bmethod\s*===?\s*['"`](DELETE|PUT|PATCH|POST|GET)['"`]/g)].map((m) => m[1]))
  if (literalsOnLine.length === 1 && compared.size === 1) return { method: [...compared][0], resolved: true }
  return { method: 'GET', resolved: false }
}

/** 消费者字面量是否落在一条提供面路径模式上：段数相同、静态段逐段相等、参数段（`:id`、`*`）任意。
 *  只做字符串前缀会把更长的字面量错归到较短的接口上——推演探针拿不存在的编号调
 *  `/interventions/<编号>/feedback`，曾被前缀规则归到 `/interventions` 列表接口（2026-12-12 实录）。 */
export function matchesRoutePattern(patternPath, literalSegments) {
  const patternSegments = patternPath.split('/')
  if (patternSegments.length !== literalSegments.length) return false
  return patternSegments.every((segment, i) => segment.startsWith(':') || segment === '*' || segment === literalSegments[i])
}

/** 消费者扫描：四个根的 /api/ 字面量 → 逐消费者期望（端点级）＋未解析/未匹配计数。
 *  roots 可注入（测试用临时目录；生产缺省用 CONSUMER_ROOTS）。 */
export function scanConsumers(provKeys, roots = CONSUMER_ROOTS) {
  const consumers = []
  let unresolvedCount = 0
  let unmatchedCount = 0
  for (const { id, dir, exclude = [] } of roots) {
    // roots 的 dir 可为绝对路径（测试注入临时目录）；仓相对路径按 ROOT 解析。
    const base = isAbsolute(dir) ? dir : join(ROOT, dir)
    // exclude 是相对根的路径：提供方镜像（上游模块的同步件）不进消费者扫描
    const skipped = new Set(exclude)
    const files = listSourceFiles(base).filter((f) => !skipped.has(relative(base, f).split('\\').join('/')))
    const byEndpoint = new Map()
    const unmatched = new Map()
    let unresolved = 0
    let templates = 0
    for (const file of files) {
      const src = readFileSync(file, 'utf8')
      const lines = src.split('\n')
      // 按引号对捕获（[^'"`]* 到同类引号止），才能识别反引号里的 ${插值} 模板字面量
      const litRe = /(['"`])(\/api\/[^'"`]*)\1/g
      for (let i = 0; i < lines.length; i += 1) {
        litRe.lastIndex = 0
        let m
        while ((m = litRe.exec(lines[i])) !== null) {
          const raw = m[2]
          if (m[1] === '`' && raw.includes('${')) {
            templates += 1
            continue
          }
          const path = raw.replace(/\?.*$/, '').replace(/\/+$/, '') || '/'
          // 归一到提供面模式：按「路径」匹配（方法由调用处推断，提供面同路径常多方法）。
          // 完全相等优先；否则按段匹配（拼了具体编号的字面量）或段边界上的前缀匹配（只写到前缀的字面量），
          // 歧义不硬归一；
          // 匹配不到提供面的是真缺口，进 unmatched 评审面。
          // 键形如「METHOD path」：方法名长度不一（GET 3 字符、POST/DELETE/PATCH 5/6/5），
          // 必须按空格定位取路径，slice(4) 会让非 GET 方法带前导空格永不命中。
          const provPaths = new Set([...provKeys].map((k) => k.slice(k.indexOf(' ') + 1)))
          let normalized = null
          if (provPaths.has(path)) normalized = path
          else {
            const hits = []
            const literalSegments = path.split('/')
            for (const p of provPaths) {
              // 调用处只写到前缀：提供面路径以它为前缀且落在段边界上。
              if (p.startsWith(`${path}/`)) hits.push(p)
              // 拼了具体编号的字面量：段数相同、静态段相等、参数段任意。
              else if (matchesRoutePattern(p, literalSegments)) hits.push(p)
            }
            if (hits.length === 1) normalized = hits[0]
          }
          const inf = inferMethod(lines, i, m.index, m.index + m[0].length)
          if (!inf.resolved) unresolved += 1
          if (normalized === null) {
            unmatchedCount += 1
            const ukey = `${path}`
            if (!unmatched.has(ukey)) unmatched.set(ukey, { path, files: [] })
            unmatched.get(ukey).files.push(`${relative(ROOT, file)}:${i + 1}`)
            continue
          }
          // 端点级语义：方法没推断出来的（默认 GET）按提供面该路径的实际方法落期望
          //（一个或多个各记一条）——消费者期望锁的是「调用这个端点」，不是猜来的方法；
          // 推断出方法而提供面没有该方法的组合照常记，由矩阵门拦（可能是真破坏）。
          const provMethods = [...provKeys]
            .filter((k) => k.slice(k.indexOf(' ') + 1) === normalized)
            .map((k) => k.slice(0, k.indexOf(' ')))
          if (!inf.resolved && provMethods.length > 0) {
            for (const m of provMethods) {
              const ekey = `${m} ${normalized}`
              if (!byEndpoint.has(ekey)) byEndpoint.set(ekey, { method: m, path: normalized, unresolvedMethod: true })
            }
            continue
          }
          const ekey = `${inf.method} ${normalized}`
          if (!byEndpoint.has(ekey)) byEndpoint.set(ekey, { method: inf.method, path: normalized, unresolvedMethod: !inf.resolved })
        }
      }
    }
    unresolvedCount += unresolved
    consumers.push({
      consumer: id,
      expected: [...byEndpoint.values()].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : a.method < b.method ? -1 : 1)),
      unmatched: [...unmatched.values()].map((u) => ({ path: u.path, refs: u.files.slice(0, 5) })),
      readings: { unresolvedMethods: unresolved, unmatchedLiterals: unmatched.size, templateLiterals: templates },
    })
  }
  return { consumers, unresolvedCount, unmatchedCount }
}

// ———————————————————————— 观察与对账 ————————————————————————

function endpointKey(e) {
  return `${e.method} ${e.path}`
}

function registryProjection(reg) {
  return reg.endpoints.map((e) => ({ method: e.method, path: e.path, access: e.access }))
}

function observationProjection(obs) {
  return obs.endpoints.map((e) => ({ method: e.method, path: e.path, access: e.access }))
}

/** 破坏性差异：端点被删、方法被删、访问档收紧（沿 ACCESS_ORDER 变严）。 */
export function breakingDiff(oldReg, newEndpoints) {
  const oldByKey = new Map(oldReg.endpoints.map((e) => [endpointKey(e), e]))
  const newKeys = new Set(newEndpoints.map(endpointKey))
  const breaking = []
  for (const [key, oldE] of oldByKey) {
    if (!newKeys.has(key)) {
      breaking.push({ kind: 'endpoint-removed', detail: `${key}（router ${oldE.router}）` })
      continue
    }
    const newE = newEndpoints.find((e) => endpointKey(e) === key)
    const a = ACCESS_ORDER.indexOf(oldE.access)
    const b = ACCESS_ORDER.indexOf(newE.access)
    if (b > a) breaking.push({ kind: 'access-tightened', detail: `${key}：${oldE.access} → ${newE.access}` })
  }
  // 方法被删：判定键是「方法+路径」，旧键不在新面即 endpoint-removed——同路径新增方法不算破坏。
  return breaking
}

function emitObservations(obs, supplements, registry) {
  mkdirSync(join(ROOT, OBS_DIR), { recursive: true })
  rmSync(join(ROOT, CONSUMERS_DIR), { force: true, recursive: true })
  mkdirSync(join(ROOT, CONSUMERS_DIR), { recursive: true })

  // 1. 观察面（matrix 门的 provider 面：endpoints[] 形态由契约执行器消费）
  writeJson(join(ROOT, `${OBS_DIR}/api-surface.json`), obs)

  // 2. 观察面导出的 OpenAPI 文档（surface 门）
  const paths = {}
  for (const e of obs.endpoints) {
    (paths[e.path] ??= {})[e.method.toLowerCase()] = { summary: `${e.router}（${e.source}）` }
  }
  const openapi = { openapi: '3.0.3', info: { title: 'aistudio server api surface', version: 'observation' }, paths }
  const openapiBytes = Buffer.from(`${JSON.stringify(openapi, null, 2)}\n`, 'utf8')
  writeFileSync(join(ROOT, `${OBS_DIR}/api-openapi.json`), openapiBytes)

  // 3/4. 登记投影 vs 观察投影（alignment 门的双输入）
  if (registry) writeJson(join(ROOT, `${OBS_DIR}/api-expected.json`), { endpoints: registryProjection(registry) })
  writeJson(join(ROOT, `${OBS_DIR}/api-observed.json`), { endpoints: observationProjection(obs) })

  // 5. 逐消费者期望文件（matrix 门 consumersDir；登记是评审正本，这里是投影）
  const provKeys = new Set(obs.endpoints.map(endpointKey))
  const scan = scanConsumers(provKeys)
  for (const c of scan.consumers) writeJson(join(ROOT, CONSUMERS_DIR, `${c.consumer}.json`), { consumer: c.consumer, expected: c.expected })

  // 6. 破坏性差异（breaking 门）：对上个发布 tag 的登记。tag 早于建账（读不到登记）
  // 不是「没检查」：对空基线做比较、以登记初版为基线，如实带 baselineNote。
  let breaking = { checked: false, breaking: [] }
  if (registry?.releasedTag) {
    const r = spawnSync('git', ['show', `${registry.releasedTag}:${REGISTRY}`], { cwd: ROOT, encoding: 'utf8' })
    if (r.status === 0) {
      const released = JSON.parse(r.stdout)
      breaking = { checked: true, breaking: breakingDiff(released, obs.endpoints), releasedTag: registry.releasedTag }
    } else {
      breaking = {
        checked: true,
        breaking: [],
        releasedTag: registry.releasedTag,
        baselineNote: `发布 tag ${registry.releasedTag} 早于建账、无登记可读——以登记初版为基线（${registry.generatedAt ?? '初版'}）`,
      }
    }
  }
  writeJson(join(ROOT, `${OBS_DIR}/api-breaking.json`), breaking)
  return { scan, openapiSha: createHash('sha256').update(openapiBytes).digest('hex'), breaking }
}

// ———————————————————————— 子命令 ————————————————————————

function cmdObserve(withCheck) {
  const registry = existsSync(join(ROOT, REGISTRY)) ? loadRegistry() : null
  const supplements = registry?.supplements ?? SUPPLEMENTS
  const obs = runEnumerator(supplements)
  const { scan, openapiSha } = emitObservations(obs, supplements, registry)
  if (withCheck) {
    // 门接线的 command 步用 observe --check：观察文件（含 api-breaking.json）必须新鲜，
    // 且产出与对账在同一步完成——对账有差异即退出 1（alignment 的登记投影随之更新）。
    if (!registry) {
      console.error('[api-contract] observe --check：登记不存在，先 write 建账')
      process.exit(2)
    }
    const problems = compareAgainstRegistry(registry, obs, scan)
    if (problems.length > 0) {
      console.error(`[api-contract] observe --check：${problems.length} 项差异`)
      for (const p of problems) console.error(`  - ${p}`)
      process.exit(1)
    }
  }
  const unclassified = obs.mountSites.filter((m) => m.coverage === 'unclassified')
  console.log(`[api-contract] observe：挂载点 ${obs.counts.mountSites}（枚举 ${obs.counts.enumerated}＋补充 ${obs.counts.supplement}＋中间件 ${obs.counts.middleware}）、端点 ${obs.counts.endpoints}（静态 ${obs.counts.staticEndpoints}）、未归类 ${unclassified.length}`)
  for (const u of unclassified) console.log(`  未归类：${u.at} ${u.expr} → ${u.note}`)
  if (obs.loadErrors.length > 0) console.log(`  加载错误 ${obs.loadErrors.length} 条（详见 api-surface.json）`)
  console.log(`  消费者：未解析方法 ${scan.unresolvedCount}、未匹配字面量 ${scan.unmatchedCount}`)
  console.log(`  openapi sha256：${openapiSha.slice(0, 12)}…`)
}

/** 登记对账主体：返回问题清单（空=一致）。check 命令与 observe --check 共用。 */
export function compareAgainstRegistry(registry, obs, scan) {
  const problems = []

  // 覆盖账：未归类挂载点只许显式为零；挂载点分类签名与登记一致（缺口只能显式增长）。
  const unclassified = obs.mountSites.filter((m) => m.coverage === 'unclassified')
  for (const u of unclassified) problems.push(`未归类挂载点：${u.at} ${u.expr} → ${u.note}`)
  const mountSig = (o) => o.mountSites.map((m) => `${m.at}|${m.coverage}|${m.routes}`).join('\n')
  if (registry.coverage?.mountSignature !== undefined && mountSig(obs) !== registry.coverage.mountSignature) {
    problems.push('挂载点分类签名与登记不一致——新增挂载点或分类变化，覆盖账须显式更新')
  }
  if (obs.loadErrors.length > 0) problems.push(`路由模块加载错误 ${obs.loadErrors.length} 条：${obs.loadErrors.map((e) => e.router).join(', ')}`)
  if (obs.supplementErrors.length > 0) {
    for (const e of obs.supplementErrors) problems.push(`补充登记抽取不完整：${e.mount} → ${e.message}`)
  }

  // 端点面：登记投影 vs 观察投影逐条对账
  const regMap = new Map(registry.endpoints.map((e) => [endpointKey(e), e]))
  const obsMap = new Map(obs.endpoints.map((e) => [endpointKey(e), e]))
  for (const [key, e] of obsMap) {
    if (!regMap.has(key)) problems.push(`观察面多出端点 ${key}（router ${e.router}）——先评审再 write`)
  }
  for (const [key, e] of regMap) {
    if (!obsMap.has(key)) problems.push(`登记里的端点从观察面消失 ${key}（router ${e.router}）`)
  }
  for (const [key, e] of regMap) {
    const o = obsMap.get(key)
    if (o && o.access !== e.access) problems.push(`访问档变化 ${key}：${e.access} → ${o.access}——评审后 write`)
  }
  if (registry.endpoints.length !== obs.endpoints.length) {
    problems.push(`端点总数变化：登记 ${registry.endpoints.length} vs 观察 ${obs.endpoints.length}`)
  }

  // 未解析/未匹配棘轮：只许减不许增（本命令不做扫描归一评审，比较登记数与本次观察）。
  if (scan.unresolvedCount > (registry.consumers?.unresolvedCount ?? 0)) {
    problems.push(`消费者未解析方法数回升：${registry.consumers?.unresolvedCount ?? 0} → ${scan.unresolvedCount}（只许减）`)
  }
  if (scan.unmatchedCount > (registry.consumers?.unmatchedCount ?? 0)) {
    problems.push(`消费者未匹配字面量数回升：${registry.consumers?.unmatchedCount ?? 0} → ${scan.unmatchedCount}（只许减）`)
  }
  return problems
}

function cmdCheck() {
  const registry = loadRegistry()
  const obs = runEnumerator(registry.supplements ?? [])
  const provKeys = new Set(obs.endpoints.map(endpointKey))
  const scan = scanConsumers(provKeys)
  const problems = compareAgainstRegistry(registry, obs, scan)
  if (problems.length > 0) {
    console.error(`[api-contract] check：${problems.length} 项差异`)
    for (const p of problems) console.error(`  - ${p}`)
    process.exit(1)
  }
  console.log(`[api-contract] check：对账一致（端点 ${registry.endpoints.length}、挂载点 ${obs.counts.mountSites}、消费者未解析 ${scan.unresolvedCount}/未匹配 ${scan.unmatchedCount}）`)
}

function cmdWrite(yes) {
  const registry = existsSync(join(ROOT, REGISTRY)) ? loadRegistry() : null
  const supplements = registry?.supplements ?? SUPPLEMENTS
  const obs = runEnumerator(supplements)
  const provKeys = new Set(obs.endpoints.map(endpointKey))
  const scan = scanConsumers(provKeys)
  const { openapiSha, breaking } = emitObservations(obs, supplements, { ...registry, releasedTag: registry?.releasedTag ?? 'v1.0.30-overlay' })
  if (registry && !yes) {
    console.error('[api-contract] write 会覆盖入库登记；确认变更已评审请加 --yes（初次建账直接 --yes）')
    process.exit(2)
  }
  const unclassified = obs.mountSites.filter((m) => m.coverage === 'unclassified')
  const next = {
    schemaVersion: 1,
    // 破坏性差异的对照基线：下一个发布 tag。发布时该 tag 的登记即基线；
    // 建账时的登记本身是第一份基线（emitObservations 对读不到的 tag 如实记 baselineNote）。
    releasedTag: registry?.releasedTag ?? 'v1.0.30-overlay',
    contentSha256: openapiSha,
    endpoints: observationProjection(obs).map((e, i) => ({ ...e, source: obs.endpoints[i].source, router: obs.endpoints[i].router })),
    coverage: {
      mountSignature: obs.mountSites.map((m) => `${m.at}|${m.coverage}|${m.routes}`).join('\n'),
      supplements: obs.mountSites.filter((m) => m.coverage === 'supplement').map((m) => ({ at: m.at, routes: m.routes, note: m.note })),
      middleware: obs.mountSites.filter((m) => m.coverage === 'middleware').map((m) => ({ at: m.at, expr: m.expr })),
      handwritten: obs.handwrittenLiterals,
      counts: obs.counts,
    },
    supplements,
    consumers: {
      unresolvedCount: scan.unresolvedCount,
      unmatchedCount: scan.unmatchedCount,
      declared: scan.consumers.map((c) => ({
        consumer: c.consumer,
        expected: c.expected,
        unmatched: c.unmatched,
        readings: c.readings,
      })),
    },
    lastBreaking: breaking,
    generatedAt: new Date().toISOString(),
  }
  writeJson(join(ROOT, REGISTRY), next)
  console.log(`[api-contract] write：登记 ${REGISTRY} 重写完成（端点 ${next.endpoints.length}、未解析 ${scan.unresolvedCount}、未匹配 ${scan.unmatchedCount}）`)
}

function cmdDiffReleased(tag) {
  const registry = loadRegistry()
  const releasedTag = tag ?? registry.releasedTag
  if (!releasedTag) {
    console.error('[api-contract] diff-released：登记没有 releasedTag，用 --tag 显式给')
    process.exit(2)
  }
  const r = spawnSync('git', ['show', `${releasedTag}:${REGISTRY}`], { cwd: ROOT, encoding: 'utf8' })
  if (r.status !== 0) {
    console.error(`[api-contract] release tag ${releasedTag} 的登记读不到（该 tag 早于建账属正常）：${(r.stderr ?? '').slice(-200)}`)
    process.exit(2)
  }
  const released = JSON.parse(r.stdout)
  const breaking = breakingDiff(released, registry.endpoints)
  writeJson(join(ROOT, `${OBS_DIR}/api-breaking.json`), { checked: true, breaking, releasedTag })
  if (breaking.length > 0) {
    console.error(`[api-contract] diff-released：${breaking.length} 项破坏性差异`)
    for (const b of breaking) console.error(`  - ${b.kind}: ${b.detail}`)
    process.exit(1)
  }
  console.log(`[api-contract] diff-released：对 ${releasedTag} 无破坏性差异`)
}

function main(argv) {
  const cmd = argv[2]
  const rest = argv.slice(3)
  try {
    if (cmd === 'observe') cmdObserve(rest.includes('--check'))
    else if (cmd === 'check') cmdCheck()
    else if (cmd === 'write') cmdWrite(rest.includes('--yes'))
    else if (cmd === 'diff-released') cmdDiffReleased(rest.includes('--tag') ? rest[rest.indexOf('--tag') + 1] : undefined)
    else {
      console.error('用法：node scripts/api-contract.mjs <observe|check|write|diff-released> [--yes] [--tag <tag>]')
      process.exit(2)
    }
  } catch (e) {
    console.error(`[api-contract] ${e.message}`)
    process.exit(2)
  }
}

// 直跑守卫：走 scripts/lib/cli-contract.mjs 的 isDirectRun（两侧都取真实路径再比）。调用路径上
// 只要有一级符号链接，自写的地址比较就恒假——主流程不执行、退出码 0、零输出，门只认退出码就会
// 假通过（2026-12-11 实录，规格 2026-12-11-api-contract-direct-run-guard）。
// 被测试或别的脚本导入时只暴露函数、不执行 CLI。
if (isDirectRun(import.meta.url)) main(process.argv)
