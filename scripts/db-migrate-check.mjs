#!/usr/bin/env node
// scripts/db-migrate-check.mjs — 迁移安全检查器（spec 2026-12-10-retro-batch5 §变更2，D2/D3/D4）
// 三步：①登记完备性静态扫描（未登记的 node:sqlite 取用、分类与规则推导不一致 → 退出 1 并点名 file:line）
//      ②升级复演：spawn vitest 跑 custom/server/lib/__tests__/db-upgrade-replay.test.ts，
//        TAP 报告落 .qgate/observations/db-migrate-check.tap（qgate 内核按 minTotal 核对测试点数，防复演被掏空），
//        本地再加一道 plan 数 = Σ基线表数（库×表）的核对
//      ③透传退出码
// --capture-baseline：从「当前代码建空库」实录五库基线，重写 config/db-stores.json 的 baseline 区
// （其余区原样保留，JSON 键序不变 → 两次重录之间无库表变化时逐字节等价；来历见规格 D4）
// 分类推导规则（config/db-stores.json 的 classificationRules 有文字版，此处是机检实现）：
//   owned             = stores[].module 本身（建表与 ALTER 的 schema 演进点）
//   owned（候选）     = 未登记文件，但存在不带 readOnly 的开库构造且文件含 CREATE TABLE → 必须登记 stores[]，扫描即失败
//   external-writer   = 存在不带 readOnly 的开库构造且无建表（持外部库可写句柄）
//   external-readonly = 全部构造带 readOnly:true，或本文件不构造（类型引用/经他处 openReadonly）
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDirectRun } from './lib/cli-contract.mjs'

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const CONFIG_FILE = join(REPO_ROOT, 'config/db-stores.json')
export const TAP_FILE = join(REPO_ROOT, '.qgate/observations/db-migrate-check.tap')
export const CAPTURE_FILE = join(REPO_ROOT, '.qgate/observations/db-baseline-capture.json')
export const REPLAY_TEST = 'custom/server/lib/__tests__/db-upgrade-replay.test.ts'

const SOURCE_EXT = /\.(ts|tsx|mts|cts|mjs|cjs|js)$/

// 测试文件不参与登记面：__tests__/ 目录与 *.test.* / *.spec.* / *.fixture.* 命名
export function isTestFilePath(relPath) {
  return relPath.includes('/__tests__/') || /\.(test|spec|fixture)\.[cm]?[jt]sx?$/.test(relPath)
}

// 注释行置空（保留行号）：仓内大量「node:sqlite」字样只出现在说明注释里，不是取用
export function stripCommentLines(text) {
  return text
    .split('\n')
    .map((line) => {
      const t = line.trim()
      return t.startsWith('//') || t.startsWith('*') || t.startsWith('/*') ? '' : line
    })
    .join('\n')
}

// 三种取用形态；require 形态用大小写不敏感匹配以覆盖 nodeRequire(...) 别名接收者
export const REFERENCE_FORMS = [
  { form: 'static-import', re: /from\s+['"]node:sqlite['"]/ },
  { form: 'dynamic-import', re: /import\(\s*['"]node:sqlite['"]\s*\)/ },
  { form: 'require', re: /require\s*\(\s*['"]node:sqlite['"]\s*\)/i },
]

// 开库构造：覆盖仓内已知 ctor 别名（DatabaseSync / DatabaseSyncCtor / Database / Sqlite）
const CTOR_RE = /new\s+(?:DatabaseSync|DatabaseSyncCtor|Database|Sqlite)\s*\(/g

/** 按行找取用点：[{ line(1 起), form }] */
export function findReferences(strippedText) {
  const refs = []
  strippedText.split('\n').forEach((line, i) => {
    for (const { form, re } of REFERENCE_FORMS) {
      if (re.test(line)) { refs.push({ line: i + 1, form }); break }
    }
  })
  return refs
}

/** 找不带 readOnly 的开库构造（构造参数括号内做平衡截取后查 readOnly:true） */
export function findWritableConstructions(strippedText) {
  const out = []
  for (const m of strippedText.matchAll(CTOR_RE)) {
    const tail = strippedText.slice(m.index, m.index + 400)
    const open = tail.indexOf('(')
    let depth = 0
    let end = -1
    for (let i = open; i < tail.length; i++) {
      if (tail[i] === '(') depth++
      else if (tail[i] === ')') { depth--; if (depth === 0) { end = i; break } }
    }
    const args = end >= 0 ? tail.slice(open + 1, end) : tail
    if (!/readOnly\s*:\s*true/.test(args)) {
      out.push({ line: strippedText.slice(0, m.index).split('\n').length })
    }
  }
  return out
}

/** 分类推导：返回 { kind, writableLine(可写构造行号或 null), hasCreateTable, reason } */
export function deriveSqliteKind(strippedText, { registeredAsStore = false } = {}) {
  const writables = findWritableConstructions(strippedText)
  const hasCreateTable = /CREATE TABLE/i.test(strippedText)
  if (registeredAsStore) {
    return { kind: 'owned', writableLine: writables[0]?.line ?? null, hasCreateTable, reason: 'stores[] 登记的自有库模块（schema 演进点）' }
  }
  if (writables.length > 0 && hasCreateTable) {
    return { kind: 'owned', writableLine: writables[0].line, hasCreateTable, reason: '可写开库且含 CREATE TABLE（自有库候选，未登记 stores[]）' }
  }
  if (writables.length > 0) {
    return { kind: 'external-writer', writableLine: writables[0].line, hasCreateTable, reason: '存在不带 readOnly 的开库构造且无建表（外部库可写句柄）' }
  }
  return { kind: 'external-readonly', writableLine: null, hasCreateTable, reason: '全部开库构造带 readOnly 或本文件不构造' }
}

function listSourceFiles(rootDir) {
  const out = []
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name)
      if (e.isDirectory()) { if (e.name !== 'node_modules') walk(p); continue }
      if (SOURCE_EXT.test(e.name)) out.push(p)
    }
  }
  if (existsSync(rootDir)) walk(rootDir)
  return out
}

/**
 * 登记完备性扫描。problems 每条 { file(repo 相对), line, message }；users 是推导出的取用面。
 * 检查：未登记取用 / 失效登记 / 分类与推导不一致 / 自有库候选未入 stores[] / stores 模块文件缺失。
 */
export function scanNodeSqliteRegistration({ repoRoot = REPO_ROOT, config } = {}) {
  const rootDir = join(repoRoot, 'custom/server')
  const storeModules = new Set((config.stores ?? []).map((s) => s.module))
  const registered = new Map((config.nodeSqliteUsers ?? []).map((u) => [u.file, u]))
  const users = []
  const problems = []
  const seen = new Set()
  for (const abs of listSourceFiles(rootDir)) {
    const rel = relative(repoRoot, abs).split('\\').join('/')
    if (isTestFilePath(`/${rel}`)) continue
    const text = stripCommentLines(readFileSync(abs, 'utf8'))
    const refs = findReferences(text)
    if (refs.length === 0) continue
    seen.add(rel)
    const reg = registered.get(rel)
    const derived = deriveSqliteKind(text, { registeredAsStore: storeModules.has(rel) })
    users.push({ file: rel, line: refs[0].line, form: refs[0].form, kind: derived.kind })
    const anchorLine = derived.writableLine ?? refs[0].line
    if (!reg) {
      problems.push({ file: rel, line: refs[0].line, message: `node:sqlite 取用未登记（nodeSqliteUsers 缺条目，分类应=${derived.kind}）` })
      continue
    }
    if (reg.kind !== derived.kind) {
      problems.push({ file: rel, line: anchorLine, message: `分类不一致：登记 ${reg.kind}，按规则推导 ${derived.kind}（${derived.reason}）` })
    }
    if (derived.kind === 'owned' && !storeModules.has(rel)) {
      problems.push({ file: rel, line: anchorLine, message: '自有库候选未入库：可写开库且含 CREATE TABLE，必须登记 stores[] 并纳入升级复演基线' })
    }
  }
  for (const [rel] of registered) {
    if (!seen.has(rel)) problems.push({ file: rel, line: 1, message: '登记已失效：文件已无 node:sqlite 取用' })
  }
  for (const s of config.stores ?? []) {
    if (!existsSync(join(repoRoot, s.module))) problems.push({ file: s.module, line: 1, message: 'stores 登记的模块文件不存在' })
  }
  return { users, problems }
}

function runReplayVitest(extraEnv, { captureStdout = false } = {}) {
  const args = ['vitest', 'run', REPLAY_TEST]
  if (captureStdout) args.push('--reporter=tap') // TAP 落盘走捕获 stdout，见 main()
  return spawnSync('npx', args, {
    cwd: REPO_ROOT,
    env: { ...process.env, ...extraEnv },
    stdio: captureStdout ? ['ignore', 'pipe', 'inherit'] : 'inherit',
  })
}

/**
 * vitest 嵌套 TAP → 叶测试点列表。容器行（套件）以 " {" 结尾、闭合格为独立 "}" 行；
 * 叶点剥掉 "# time=…" 尾注，名字用 describe 栈拼全路径（db-upgrade-replay/<库>/<表>）。
 */
function flattenVitestTap(raw) {
  const stack = []
  const leaves = []
  for (const line of raw.split('\n')) {
    if (/^\s*\}\s*$/.test(line)) { stack.pop(); continue }
    const m = /^\s*(not )?ok \d+ - (.*?)(?:\s*#\s*time=[\d.]+ms)?\s*(\{)?\s*$/.exec(line)
    if (!m) continue
    const title = m[2].trim()
    if (m[3]) { stack.push(title); continue }
    // 最外层容器是测试文件路径，入名只留 db-upgrade-replay/<库>/<表>
    const path = [...stack, title]
    if (path.length > 1 && path[0].endsWith('.test.ts')) path.shift()
    leaves.push({ ok: !m[1], name: path.join('/') })
  }
  return { leaves, stack }
}

/** --capture-baseline：当前代码空库实录 → 重写 baseline 区（其余区与键序原样保留） */
function captureBaseline(config) {
  mkdirSync(dirname(CAPTURE_FILE), { recursive: true })
  const r = runReplayVitest({ DB_MIGRATE_CAPTURE_OUT: CAPTURE_FILE })
  if (r.status !== 0) {
    console.error(`db-migrate-check --capture-baseline: 实录失败（vitest 退出码 ${r.status}）`)
    return r.status ?? 1
  }
  const captured = JSON.parse(readFileSync(CAPTURE_FILE, 'utf8'))
  const next = { ...config, baseline: captured }
  writeFileSync(CONFIG_FILE, `${JSON.stringify(next, null, 2)}\n`)
  let tables = 0
  let columns = 0
  for (const [store, tbls] of Object.entries(captured)) {
    const n = Object.keys(tbls).length
    const c = Object.values(tbls).reduce((acc, cols) => acc + cols.length, 0)
    tables += n
    columns += c
    console.log(`  ${store}: ${n} 表 / ${c} 列`)
  }
  console.log(`db-migrate-check --capture-baseline: 已重录 config/db-stores.json baseline（${captured ? Object.keys(captured).length : 0} 库 / ${tables} 表 / ${columns} 列）`)
  return 0
}

function main() {
  const args = process.argv.slice(2)
  const config = JSON.parse(readFileSync(CONFIG_FILE, 'utf8'))
  if (args.includes('--capture-baseline')) process.exit(captureBaseline(config))

  // ① 登记完备性静态扫描
  const { users, problems } = scanNodeSqliteRegistration({ config })
  if (problems.length > 0) {
    console.error(`db-migrate-check: 登记完备性扫描失败（${problems.length} 条）`)
    for (const p of problems) console.error(`  ${p.file}:${p.line} ${p.message}`)
    process.exit(1)
  }
  const byKind = { owned: 0, 'external-readonly': 0, 'external-writer': 0 }
  for (const u of users) byKind[u.kind] += 1
  console.log(`db-migrate-check: 登记扫描通过（${users.length} 个取用文件：owned ${byKind.owned} / external-readonly ${byKind['external-readonly']} / external-writer ${byKind['external-writer']}）`)

  // ② 升级复演：vitest tap reporter 的 TAP 只出 stdout（--outputFile 在 3.2.7 实测不落盘）。
  //    qgate 内核 parseTAP 要求同一缩进层级只有一个 plan 且与点数互核；vitest 嵌套 TAP 在同一
  //    缩进出现多个兄弟 plan（每个 describe 一份），原样落盘必被判畸形——故折平成单层 plan，
  //    每个叶测试点带「库/表」全名（实测核验：qgate parseTAP(total=19) 通过）
  mkdirSync(dirname(TAP_FILE), { recursive: true })
  const r = runReplayVitest({ DB_MIGRATE_TAP_MODE: '1' }, { captureStdout: true })
  const raw = r.stdout?.toString() ?? ''
  if (!/^TAP version/m.test(raw)) {
    console.error('db-migrate-check: 复演输出不含 TAP 报告（reporter 缺失？）')
    process.exit(1)
  }
  const { leaves } = flattenVitestTap(raw)
  const expected = Object.values(config.baseline ?? {}).reduce((n, t) => n + Object.keys(t).length, 0)
  if (leaves.length !== expected) {
    console.error(`db-migrate-check: 复演叶测试点 ${leaves.length} ≠ 基线库×表 ${expected}（复演被掏空或基线未重录），不落 TAP`)
    process.exit(1)
  }
  const passed = leaves.filter((p) => p.ok).length
  const flat = [
    'TAP version 13',
    `1..${leaves.length}`,
    ...leaves.map((p, i) => `${p.ok ? 'ok' : 'not ok'} ${i + 1} - ${p.name}`),
    `# tests ${leaves.length}`,
    `# pass ${passed}`,
    `# fail ${leaves.length - passed}`,
  ]
  writeFileSync(TAP_FILE, `${flat.join('\n')}\n`)
  if (r.status !== 0) {
    // 失败详情在嵌套原始输出里，透给操作者看；TAP（含 not ok）已先落盘供门交叉核验
    console.error(raw)
    console.error(`db-migrate-check: 升级复演失败（vitest 退出码 ${r.status}），TAP 已落 ${relative(REPO_ROOT, TAP_FILE)}`)
    process.exit(r.status ?? 1)
  }
  console.log(`db-migrate-check: 升级复演 ${leaves.length} 测试点（=库×表）全绿，TAP → ${relative(REPO_ROOT, TAP_FILE)}`)
  // ③ 透传：到这里即全绿
  process.exit(0)
}

// 仅直接执行时进 CLI；被测试 import 时只取导出函数（直跑判定走 isDirectRun 单一事实源）
if (isDirectRun(import.meta.url)) main()
