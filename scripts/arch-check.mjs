#!/usr/bin/env node
// 架构适应度检查器（批五变更 1）。
// spec: docs/superpowers/specs/2026-12-10-retro-batch5-gate-infrastructure.md（变更 1、决策 D1/D2）
//
// 目的：把有文档依据、现状在基线内的四条架构约定变成可执行规则，接 architecture.fitness 门：
//   feature-flag-single-source    开关读取点唯一（AGENTS.md 目录导航 config/ 行「特性开关单一读取点」）
//   client-domain-isolation       客户端三域隔离（architecture-ratchet K21「双向 import 只许减少」；
//                                 覆盖 K21 grep 漏掉的形态：双引号、@custom/、相对路径、副作用导入、
//                                 动态 import()、export…from；样式资源 .scss/.css 不计）
//   extension-no-bootstrap-import 扩展层不导入上游装配层 bootstrap/（装配方向单向，反向成环）
//   domain-dir-naming             custom/server 一级域目录 kebab-case（custom/server/AGENTS.md K22）
//
// 扫描面（一线源码，任一规则扫描面为空即检查器自身错误·退出码 2）：
//   规则 1 与提示 3：custom/ + config/ + registries/ + scripts/；规则 2：custom/client/；
//   规则 3/4：custom/server/。只扫生产代码——__tests__/ 目录与 *.test.*、*.spec.* 不算；
//   patches/、vendor/ 是注入材料与钉版基线，不入扫描面（规格现状口径 0/1/0/0 以此为准）。
//
// 已知边界（静态文本扫描，与 K21 grep 同口径）：注释已剥除、字符串保留，故字符串字面量里的
// import 文本会误命中；同一行同一目标的重复导入按一处计。
//
// 基线：config/arch-baseline.json，规则 id → 允许存量（client-domain-isolation 基线 1，锚点
// custom/client/ia2/index.ts:19 的副作用导入）。违例数不超基线即过（逐条列 file:line）；低于
// 基线提示可下调；基线含规则表没有的条目、基线缺失/畸形、规则扫描面为空，一律退出码 2——
// 检查器失效不得当通过。
//
// 用法：
//   node scripts/arch-check.mjs [--root <目录>] [--tap <文件>] [--json]
// 退出码：0=全部规则在基线内；1=有规则超基线；2=检查器自身错误。
// 输出：人读摘要（stdout）；--tap <文件> 每规则一个测试点、带 plan 与摘要注释，供 qgate
// command 执行器 rawOutput 交叉核验（D2：exit 0 但报告含失败/点数不足 → INCONCLUSIVE，
// 检查器被掏空时不会假绿）；--json 机读信封。
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { posix } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDirectRun } from './lib/cli-contract.mjs'

const DEFAULT_ROOT = fileURLToPath(new URL('..', import.meta.url))
const BASELINE_REL = 'config/arch-baseline.json'

/** 规则与提示指标的唯一顺序表；基线校验以此为准。 */
export const RULE_IDS = [
  'feature-flag-single-source',
  'client-domain-isolation',
  'extension-no-bootstrap-import',
  'domain-dir-naming',
]
export const HINT_IDS = [
  'client-to-server-relative-imports',
  'server-to-client-imports',
  'non-flag-vite-reads',
]

const CODE_EXTS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.vue']
const STYLE_EXTS = ['.scss', '.css', '.sass', '.less']
const FIRST_PARTY_ROOTS = ['custom', 'config', 'registries', 'scripts']

// 开关读取点 needle 用 join 拼出：检查器自身在规则 1 的扫描面（scripts/）内，源码里不得出现
// 连续字面量，否则自检自咬（实测约束，非风格）。
const FF_NEEDLE = ['import.meta.env', 'VITE_CUSTOM_'].join('.')
const FF_NEEDLE_RE = new RegExp(FF_NEEDLE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')
const FF_HINT_RE = /import\.meta\.env\.(VITE_[A-Z0-9_]+)/g
// 导入语句三形态：from 子句（静态 import / export…from / type import）、副作用导入、动态 import()。
// [^'"\n] 防止跨字符串吞行；from 与引号间的换行由 \s* 承接（多行 import 语句）。
const FROM_RE = /\bfrom\s*['"]([^'"\n]+)['"]/g
const SIDE_EFFECT_RE = /\bimport\s*['"]([^'"\n]+)['"]/g
const DYNAMIC_RE = /\bimport\s*\(\s*['"]([^'"\n]+)['"]/g
const KEBAB_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/

/** 生产代码判定：__tests__/ 目录与 *.test.* / *.spec.* 不算（规则 1 现状口径 0 依赖此过滤）。 */
function isProdPath(rel) {
  return !/(^|\/)__tests__(\/|$)/.test(rel) && !/\.(test|spec)\.[cm]?[jt]sx?$/i.test(rel)
}

/** 相对 rootAbs 的目录递归枚举，返回 POSIX 相对路径（跳过点目录与 node_modules）。 */
function listFiles(rootAbs, rel) {
  const out = []
  let entries
  try {
    entries = readdirSync(posix.join(rootAbs, rel), { withFileTypes: true })
  } catch {
    return out
  }
  for (const e of entries) {
    if (e.name.startsWith('.') || e.name === 'node_modules') continue
    const relChild = rel ? `${rel}/${e.name}` : e.name
    if (e.isDirectory()) out.push(...listFiles(rootAbs, relChild))
    else if (CODE_EXTS.some((x) => e.name.endsWith(x))) out.push(relChild)
  }
  return out
}

/** 注释剥除：注释替换为等长空白，字符串原样保留，行号不漂移。
 *  约束：字符串先于注释判定进入字符串态，字符串里的「//」不开启注释态。 */
function stripComments(src) {
  let out = ''
  let i = 0
  const n = src.length
  let state = 'code' // code | line | block | squote | dquote | template
  while (i < n) {
    const c = src[i]
    const d = src[i + 1]
    if (state === 'code') {
      if (c === '/' && d === '/') { state = 'line'; out += '  '; i += 2; continue }
      if (c === '/' && d === '*') { state = 'block'; out += '  '; i += 2; continue }
      if (c === "'") { state = 'squote'; out += c; i += 1; continue }
      if (c === '"') { state = 'dquote'; out += c; i += 1; continue }
      if (c === '`') { state = 'template'; out += c; i += 1; continue }
      out += c
      i += 1
      continue
    }
    if (state === 'line') {
      if (c === '\n') { state = 'code'; out += c } else out += ' '
      i += 1
      continue
    }
    if (state === 'block') {
      if (c === '*' && d === '/') { state = 'code'; out += '  '; i += 2 }
      else { out += c === '\n' ? '\n' : ' '; i += 1 }
      continue
    }
    // 字符串态：转义原样透传；闭合引号回 code
    if (c === '\\') { out += src.slice(i, i + 2); i += 2; continue }
    if ((state === 'squote' && c === "'") || (state === 'dquote' && c === '"') || (state === 'template' && c === '`')) {
      state = 'code'
      out += c
      i += 1
      continue
    }
    out += c
    i += 1
  }
  return out
}

/** 提取一个已剥注释源文件的导入点：[{ specifier, line }]。
 *  去重键 = 行号+目标：三种正则对同一语句的重叠命中只计一处（同一行同一目标按一处）。 */
function extractImports(src) {
  const found = new Map()
  const record = (m, spec) => {
    const line = src.slice(0, m.index + m[0].lastIndexOf(spec)).split('\n').length
    const key = `${line}\u0000${spec}`
    if (!found.has(key)) found.set(key, { specifier: spec, line })
  }
  for (const re of [FROM_RE, SIDE_EFFECT_RE, DYNAMIC_RE]) {
    re.lastIndex = 0
    let m
    while ((m = re.exec(src)) !== null) record(m, m[1])
  }
  return [...found.values()]
}

/** 导入目标解析（纯路径运算，POSIX 相对 root；不依赖 fs，夹具仓与符号链接检出都成立）。
 *  @custom/ 与 @/custom/ 都指向 custom/client（vendor/hermes-studio/vite.config.ts:44-47 与
 *  vitest.config.ts 同序）；相对路径按导入文件所在目录归一；其余裸名不解析。 */
function resolveSpec(fileRel, spec) {
  if (spec.startsWith('@custom/')) return posix.normalize(posix.join('custom/client', spec.slice('@custom/'.length)))
  if (spec.startsWith('@/custom/')) return posix.normalize(posix.join('custom/client', spec.slice('@/custom/'.length)))
  if (spec.startsWith('./') || spec.startsWith('../')) {
    return posix.normalize(posix.join(posix.dirname(fileRel), spec))
  }
  return null
}

function domainOfClientPath(rel) {
  const m = rel.match(/^custom\/client\/([^/]+)(\/|$)/)
  return m ? m[1] : null
}

/** 客户端三域隔离的判红方向：shared→ia2/cockpit、ia2→cockpit、cockpit→ia2；
 *  ia2/cockpit→shared 是合法下沉方向（K21 头注：数据层已下沉 shared），不算违例。 */
const FORBIDDEN_DOMAIN_EDGES = {
  ia2: new Set(['cockpit']),
  cockpit: new Set(['ia2']),
  shared: new Set(['ia2', 'cockpit']),
}

/** 相对导入目标落在本仓相对路径空间的归一结果；越出 root 的（../.. 出仓）仍参与段判定。 */
function resolveRelative(fileRel, spec) {
  return posix.normalize(posix.join(posix.dirname(fileRel), spec))
}

// ── 四条规则 ────────────────────────────────────────────────────────────────

/** 规则 1：开关读取点唯一。needle 出现在 config/features.ts 之外的生产行即违例。 */
function checkFeatureFlagSingleSource(rootAbs) {
  const violations = []
  let surface = 0
  for (const dir of FIRST_PARTY_ROOTS) {
    for (const file of listFiles(rootAbs, dir)) {
      if (!isProdPath(file)) continue
      if (file === 'config/features.ts') continue // 开关正本，唯一合法读取点
      surface += 1
      const src = stripComments(readFileSync(posix.join(rootAbs, file), 'utf8'))
      FF_NEEDLE_RE.lastIndex = 0
      let m
      while ((m = FF_NEEDLE_RE.exec(src)) !== null) {
        violations.push({
          file,
          line: src.slice(0, m.index).split('\n').length,
          detail: `开关读取点逃逸（唯一读取点应为 config/features.ts）：${FF_NEEDLE}`,
        })
      }
    }
  }
  return { surface, violations }
}

/** 规则 2：客户端三域隔离。全形态导入解析到目标域后按 FORBIDDEN_DOMAIN_EDGES 判定。 */
function checkClientDomainIsolation(rootAbs) {
  const files = listFiles(rootAbs, 'custom/client').filter(isProdPath)
  const violations = []
  for (const file of files) {
    const from = domainOfClientPath(file)
    if (!from || !FORBIDDEN_DOMAIN_EDGES[from]) continue // 域外文件（如 custom/client 根）不参与
    const src = stripComments(readFileSync(posix.join(rootAbs, file), 'utf8'))
    for (const { specifier, line } of extractImports(src)) {
      const resolved = resolveSpec(file, specifier)
      if (!resolved) continue
      if (STYLE_EXTS.some((x) => resolved.toLowerCase().endsWith(x))) continue // 样式资源不计（规格表）
      const to = domainOfClientPath(resolved)
      if (!to || to === from) continue
      if (!FORBIDDEN_DOMAIN_EDGES[from].has(to)) continue
      violations.push({ file, line, detail: `[${from} -> ${to}] ${specifier}` })
    }
  }
  return { surface: files.length, violations }
}

/** 规则 3：扩展层不导入装配层。相对导入解析后任一路径段为 bootstrap 即违例
 *  （上游装配层 vendor/hermes-studio/packages/server/src/bootstrap/；裸包名无法解析，不判）。 */
function checkExtensionNoBootstrapImport(rootAbs) {
  const files = listFiles(rootAbs, 'custom/server').filter(isProdPath)
  const violations = []
  for (const file of files) {
    const src = stripComments(readFileSync(posix.join(rootAbs, file), 'utf8'))
    for (const { specifier, line } of extractImports(src)) {
      if (!specifier.startsWith('.')) continue
      const resolved = resolveRelative(file, specifier)
      if (resolved.split('/').includes('bootstrap')) {
        violations.push({ file, line, detail: `扩展层导入装配层 bootstrap/：${specifier}` })
      }
    }
  }
  return { surface: files.length, violations }
}

/** 规则 4：custom/server 一级域目录 kebab-case（K22）。__tests__ 与点目录不是域，豁免。 */
function checkDomainDirNaming(rootAbs) {
  let entries
  try {
    entries = readdirSync(posix.join(rootAbs, 'custom/server'), { withFileTypes: true })
  } catch {
    entries = []
  }
  const domains = entries.filter((e) => e.isDirectory() && !e.name.startsWith('.') && e.name !== '__tests__')
  const violations = []
  for (const d of domains) {
    if (!KEBAB_RE.test(d.name)) {
      violations.push({ file: `custom/server/${d.name}`, line: 0, detail: `域目录名不匹配 kebab-case（K22）：${d.name}` })
    }
  }
  return { surface: domains.length, violations }
}

// ── 提示指标（只报告不判红；D1：判红等于立规，立规是用户的决定） ────────────────

/** 提示 1：客户端相对导入服务端目录（规格实测 28，以实跑数为准）。 */
function hintClientToServer(rootAbs) {
  const files = listFiles(rootAbs, 'custom/client').filter(isProdPath)
  const hits = []
  for (const file of files) {
    const src = stripComments(readFileSync(posix.join(rootAbs, file), 'utf8'))
    for (const { specifier, line } of extractImports(src)) {
      if (!specifier.startsWith('.')) continue
      const resolved = resolveRelative(file, specifier)
      if (resolved === 'custom/server' || resolved.startsWith('custom/server/')) {
        hits.push({ file, line, detail: specifier })
      }
    }
  }
  return { surface: files.length, hits }
}

/** 提示 2：服务端导入客户端目录（规格实测 1：ekko-ui/protocol-bridge.ts）。 */
function hintServerToClient(rootAbs) {
  const files = listFiles(rootAbs, 'custom/server').filter(isProdPath)
  const hits = []
  for (const file of files) {
    const src = stripComments(readFileSync(posix.join(rootAbs, file), 'utf8'))
    for (const { specifier, line } of extractImports(src)) {
      if (!specifier.startsWith('.')) continue
      const resolved = resolveRelative(file, specifier)
      if (resolved === 'custom/client' || resolved.startsWith('custom/client/')) {
        hits.push({ file, line, detail: specifier })
      }
    }
  }
  return { surface: files.length, hits }
}

/** 提示 3：非开关类读取点（VITE_ 前缀且非 VITE_CUSTOM_ 开关正本面；规格实测 4）。 */
function hintNonFlagViteReads(rootAbs) {
  const hits = []
  let surface = 0
  for (const dir of FIRST_PARTY_ROOTS) {
    for (const file of listFiles(rootAbs, dir)) {
      if (!isProdPath(file)) continue
      surface += 1
      const src = stripComments(readFileSync(posix.join(rootAbs, file), 'utf8'))
      FF_HINT_RE.lastIndex = 0
      let m
      while ((m = FF_HINT_RE.exec(src)) !== null) {
        if (m[1].startsWith('VITE_CUSTOM_')) continue // 开关面走规则 1 判定
        hits.push({ file, line: src.slice(0, m.index).split('\n').length, detail: m[1] })
      }
    }
  }
  return { surface, hits }
}

// ── 主流程 ──────────────────────────────────────────────────────────────────

/** 基线装载与校验。缺失/不可解析/形态错误/未知条目/非法值，全部按检查器自身错误处理。 */
function loadBaseline(rootAbs) {
  let text
  try {
    text = readFileSync(posix.join(rootAbs, BASELINE_REL), 'utf8')
  } catch {
    return { errors: [`基线缺失：${BASELINE_REL}（检查器失效不得当通过，先建基线再跑）`] }
  }
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch (e) {
    return { errors: [`基线不可解析：${BASELINE_REL} JSON 解析失败（${e.message}）`] }
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { errors: [`基线形态错误：${BASELINE_REL} 必须是「规则 id → 允许存量」对象`] }
  }
  const errors = []
  for (const [key, value] of Object.entries(parsed)) {
    if (!RULE_IDS.includes(key)) errors.push(`基线含规则表没有的条目：${key}（现行规则 ${RULE_IDS.join(', ')}；规则退役须同批清基线）`)
    else if (!Number.isInteger(value) || value < 0) errors.push(`基线值非法：${key}=${JSON.stringify(value)}（须为非负整数）`)
  }
  return { baseline: parsed, errors }
}

const RULE_LABELS = {
  'feature-flag-single-source': '开关读取点唯一',
  'client-domain-isolation': '客户端三域隔离',
  'extension-no-bootstrap-import': '扩展层不导入装配层',
  'domain-dir-naming': '服务端域目录 kebab-case',
}
const HINT_LABELS = {
  'client-to-server-relative-imports': '客户端相对导入服务端目录',
  'server-to-client-imports': '服务端导入客户端目录',
  'non-flag-vite-reads': '非开关类 VITE_ 读取点',
}
const RULE_SCANNERS = {
  'feature-flag-single-source': checkFeatureFlagSingleSource,
  'client-domain-isolation': checkClientDomainIsolation,
  'extension-no-bootstrap-import': checkExtensionNoBootstrapImport,
  'domain-dir-naming': checkDomainDirNaming,
}
const HINT_SCANNERS = {
  'client-to-server-relative-imports': hintClientToServer,
  'server-to-client-imports': hintServerToClient,
  'non-flag-vite-reads': hintNonFlagViteReads,
}

/** 跑全部规则与提示指标。基线自身错误或任一规则扫描面为空 → selfErrors（退出码 2）。 */
export function runCheck(root = DEFAULT_ROOT) {
  const selfErrors = []
  const { baseline, errors: baselineErrors } = loadBaseline(root)

  const ruleResults = []
  if (baselineErrors.length > 0) {
    for (const e of baselineErrors) selfErrors.push(e)
  } else {
    for (const id of RULE_IDS) {
      const { surface, violations } = RULE_SCANNERS[id](root)
      if (surface === 0) {
        selfErrors.push(`规则 ${id} 的扫描面为空（无可扫的生产行/域目录）——检查器失效不得当通过`)
        continue
      }
      const count = violations.length
      const allow = baseline[id]
      ruleResults.push({
        id,
        label: RULE_LABELS[id],
        count,
        baseline: allow,
        status: count > allow ? 'over' : count < allow ? 'under' : 'pass',
        violations,
      })
    }
  }

  const hints = []
  for (const id of HINT_IDS) {
    const { hits } = HINT_SCANNERS[id](root)
    hints.push({ id, label: HINT_LABELS[id], count: hits.length, hits })
  }

  const exitCode = selfErrors.length > 0 ? 2 : ruleResults.some((r) => r.status === 'over') ? 1 : 0
  return { schema: 'arch-check/v1', root, exitCode, selfErrors, rules: ruleResults, hints }
}

/** 人读摘要：结论先行，逐条列 file:line，低于基线给下调提示。 */
export function renderHuman(result) {
  const lines = []
  if (result.selfErrors.length > 0) {
    lines.push('架构适应度检查器：自身错误（退出码 2），不构成通过')
    for (const e of result.selfErrors) lines.push(`  - ${e}`)
    return lines.join('\n')
  }
  lines.push(`架构适应度检查器 — 扫描根 ${result.root}`)
  lines.push(`基线 ${BASELINE_REL} ｜ 规则 ${result.rules.length} 条`)
  for (const r of result.rules) {
    const verdict = r.status === 'over' ? '超基线' : '在基线内'
    lines.push(`规则 ${r.id}（${r.label}）：${r.count} 处 / 基线 ${r.baseline} — ${verdict}`)
    for (const v of r.violations) lines.push(`  ${v.file}:${v.line} ${v.detail}`)
    if (r.status === 'under') lines.push(`  提示：当前 ${r.count} 处低于基线 ${r.baseline}，若无存量可下调基线`)
  }
  lines.push('提示指标（只报告不判红，规格 D1）：')
  for (const h of result.hints) lines.push(`  ${h.id}（${h.label}）：${h.count} 处`)
  const over = result.rules.filter((r) => r.status === 'over')
  lines.push(over.length === 0 ? '结果：通过（退出码 0）' : `结果：${over.map((r) => r.id).join(', ')} 超基线（退出码 1）`)
  return lines.join('\n')
}

/** TAP：每规则一个测试点 + plan + 摘要注释，计数与逐点严格一致（qgate parseTAP 互核口径）。
 *  自身错误写 Bail out!——内核拒收转 INCONCLUSIVE，绝不假绿（D2）。 */
export function renderTap(result) {
  if (result.selfErrors.length > 0) {
    const lines = ['TAP version 14', '# arch-check: self error (checker failure must not read as pass)']
    for (const e of result.selfErrors) lines.push(`# ${e.replace(/\n/g, ' ')}`)
    lines.push(`Bail out! ${result.selfErrors[0].replace(/\n/g, ' ')}`)
    return `${lines.join('\n')}\n`
  }
  const lines = [
    'TAP version 14',
    `# arch-check: architecture fitness, ${result.rules.length} rules x baseline ${BASELINE_REL}`,
    `1..${result.rules.length}`,
  ]
  let passed = 0
  let failed = 0
  result.rules.forEach((r, i) => {
    const ok = r.status !== 'over'
    if (ok) passed += 1
    else failed += 1
    lines.push(`${ok ? 'ok' : 'not ok'} ${i + 1} - ${r.id} count=${r.count} baseline=${r.baseline}`)
    for (const v of r.violations) lines.push(`#   ${v.file}:${v.line} ${v.detail}`)
    if (r.status === 'under') lines.push(`#   below baseline, consider lowering ${BASELINE_REL}`)
  })
  lines.push(`# tests ${result.rules.length}`)
  lines.push(`# pass ${passed}`)
  lines.push(`# fail ${failed}`)
  lines.push('# skipped 0')
  return `${lines.join('\n')}\n`
}

/** 机读信封：单行 JSON，stdout 只放最终结果。 */
export function renderJson(result) {
  return JSON.stringify(result)
}

/** CLI 入口（输出流可注入，供测试断言）。返回退出码、不直接 process.exit——
 *  以 process.exitCode 自然退出，管道排空后再收，不重蹈截断面（cli-contract 2026-12-03 事故）。 */
export function main(argv = process.argv.slice(2), out = process.stdout, err = process.stderr) {
  if (argv.includes('--help') || argv.includes('-h')) {
    out.write('usage: node scripts/arch-check.mjs [--root <目录>] [--tap <文件>] [--json]\n')
    out.write(`rules:\n${RULE_IDS.map((id) => `  ${id}: ${RULE_LABELS[id]}`).join('\n')}\n`)
    out.write(`hints (report-only):\n${HINT_IDS.map((id) => `  ${id}: ${HINT_LABELS[id]}`).join('\n')}\n`)
    out.write('exit: 0=在基线内 1=有规则超基线 2=检查器自身错误\n')
    return 0
  }
  const rootIdx = argv.indexOf('--root')
  if (rootIdx >= 0 && (argv[rootIdx + 1] === undefined || argv[rootIdx + 1].startsWith('--'))) {
    err.write('arch-check: --root 缺少取值\n')
    return 2
  }
  const root = rootIdx >= 0 ? argv[rootIdx + 1] : DEFAULT_ROOT
  const tapIdx = argv.indexOf('--tap')
  if (tapIdx >= 0 && (argv[tapIdx + 1] === undefined || argv[tapIdx + 1].startsWith('--'))) {
    err.write('arch-check: --tap 缺少取值\n')
    return 2
  }
  const tapPath = tapIdx >= 0 ? argv[tapIdx + 1] : null
  const json = argv.includes('--json')
  const result = runCheck(root)
  if (tapPath) {
    try {
      writeFileSync(tapPath, renderTap(result))
    } catch (e) {
      err.write(`arch-check: TAP 写盘失败 ${tapPath}（${e.message}）\n`)
      return 2
    }
  }
  if (json) {
    out.write(`${renderJson(result)}\n`)
  } else if (result.selfErrors.length > 0) {
    for (const e of result.selfErrors) err.write(`arch-check: 检查器自身错误: ${e}\n`)
    err.write('修复: 核对基线条目与扫描面后重跑；检查器失效不得当通过\n')
  } else {
    out.write(`${renderHuman(result)}\n`)
  }
  return result.exitCode
}

if (isDirectRun(import.meta.url)) {
  process.exitCode = main()
}
