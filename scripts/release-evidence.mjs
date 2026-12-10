#!/usr/bin/env node
// 发布证据（v0.4 治理可信度修复）。
//
// 背景：发布链此前只对版本载体做静态对账（release:check），不证明「这份包里带的
// 测试证据对应当前 HEAD」。本脚本把 版本 / tag / HEAD / treeHash / junit 计数 /
// engineering.basic-check 判定 / 复发读数新鲜度 绑成一份 RELEASE-EVIDENCE.json，
// 缺证据或证据陈旧即失败。
//
// 用法：
//   node scripts/release-evidence.mjs [--check] [--write] [--json]
// 退出码：0=证据齐全；1=证据缺失/陈旧/判定非 PASS；2=环境错误。

import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDirectRun } from './lib/cli-contract.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const JUNIT = '.qgate/junit-report.xml'
const STATE = '.qgate/state.json'
const OUT = 'dist/release/RELEASE-EVIDENCE.json'
const RECURRENCE = '.swarm-yuan/recurrence.jsonl'

// 复发读数的最长间隔（天）。复发报告脚本 scripts/recurrence-report.mjs 没有调度点（N39-4），
// 发版前必须有一次不早于它的读数，由本脚本把关。
export const RECURRENCE_MAX_AGE_DAYS = 7

/**
 * 复发账本里最新一条合法读数的时间（毫秒），没有合法读数返回 null。
 * 合法只看能否解析成对象、ts 能否解析成时间；字段齐全与否归 governance-lint
 * （config/governance-schema.json），这里不重复校验。
 * 取全部合法读数的最大值而不是末行：账本按行追加，末行可能是写了一半的残行。
 */
export function latestRecurrenceTs(text) {
  let latest = null
  for (const line of String(text ?? '').split('\n')) {
    const trimmed = line.trim()
    if (!trimmed) continue
    let row
    try {
      row = JSON.parse(trimmed)
    } catch {
      continue
    }
    if (!row || typeof row !== 'object' || typeof row.ts !== 'string') continue
    const ms = Date.parse(row.ts)
    if (Number.isFinite(ms) && (latest === null || ms > latest)) latest = ms
  }
  return latest
}

function git(args) {
  const res = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' })
  return res.status === 0 ? res.stdout.trim() : undefined
}

/** 源码最新 mtime：证据必须比它新，否则「改完代码没重跑」也能过。 */
export function newestSourceMtime(dirs = ['custom', 'scripts', 'patches']) {
  let newest = 0
  const visit = (rel) => {
    let entries
    try {
      entries = readdirSync(join(ROOT, rel), { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      if (e.name === 'node_modules' || e.name === 'dist' || e.name === '.git' || e.name.startsWith('.')) continue
      const child = `${rel}/${e.name}`
      if (e.isDirectory()) visit(child)
      else {
        try {
          const m = statSync(join(ROOT, child)).mtimeMs
          if (m > newest) newest = m
        } catch {
          /* 读不了的文件不影响证据新鲜度判定 */
        }
      }
    }
  }
  for (const d of dirs) visit(d)
  return newest
}

export function buildEvidence({ now, junitText, junitMtime, state, version, tag, head, tree, runStartedAt, sourceNewestMtime, recurrenceText = null }) {
  const problems = []
  const maxAgeMs = 24 * 3600 * 1000
  let junit = null
  if (!junitText) problems.push(`${JUNIT} missing`)
  else if (!Number.isFinite(junitMtime) || now - junitMtime > maxAgeMs) problems.push(`${JUNIT} stale >24h`)
  else {
    const tests = Number((/tests="(\d+)"/.exec(junitText) ?? [])[1])
    const failures = Number((/failures="(\d+)"/.exec(junitText) ?? [])[1])
    junit = { tests, failures }
    if (!Number.isFinite(tests) || tests === 0) problems.push('junit tests=0/unparseable')
    if (Number.isFinite(failures) && failures > 0) problems.push(`junit failures=${failures}`)
  }
  const entry = state?.['engineering.basic-check']
  if (!entry) problems.push('engineering.basic-check no run recorded')
  else if (entry.verdict !== 'PASS') problems.push(`engineering.basic-check verdict=${entry.verdict}`)
  if (Number.isFinite(runStartedAt) && Number.isFinite(sourceNewestMtime) && runStartedAt < sourceNewestMtime) {
    problems.push('source newer than test evidence: 先重跑 engineering.basic-check 再发版')
  }
  // 复发读数：缺失、无合法读数、陈旧都算问题；修法写在问题行里，发版执行者照着做即可。
  const recurrenceLatestMs = latestRecurrenceTs(recurrenceText)
  const recurrence = {
    latestTs: recurrenceLatestMs === null ? null : new Date(recurrenceLatestMs).toISOString(),
    ageDays: recurrenceLatestMs === null ? null : Math.round(((now - recurrenceLatestMs) / maxAgeMs) * 10) / 10,
    maxAgeDays: RECURRENCE_MAX_AGE_DAYS,
  }
  const recurrenceFix = '发版前跑 node scripts/recurrence-report.mjs，并把账本新增行带进发版回填提交'
  if (recurrenceLatestMs === null) {
    problems.push(`${RECURRENCE} missing or no valid reading: ${recurrenceFix}`)
  } else if (now - recurrenceLatestMs > RECURRENCE_MAX_AGE_DAYS * maxAgeMs) {
    problems.push(`${RECURRENCE} stale >${RECURRENCE_MAX_AGE_DAYS}d (latest ${recurrence.latestTs}, age ${recurrence.ageDays}d): ${recurrenceFix}`)
  }
  return {
    evidenceVersion: 1,
    at: new Date(now).toISOString(),
    version,
    tag,
    head,
    treeHash: tree,
    junit,
    runStartedAt,
    sourceNewestMtime,
    engineeringBasicCheck: entry ? { runId: entry.runId, verdict: entry.verdict, startedAt: entry.startedAt } : null,
    recurrence,
    problems,
    pass: problems.length === 0,
  }
}

function main(argv = process.argv.slice(2), out = process.stdout, err = process.stderr) {
  if (argv.includes('--help') || argv.includes('-h')) {
    out.write('usage: node scripts/release-evidence.mjs [--check] [--write] [--json]\n')
    return 0
  }
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
  const manifest = JSON.parse(readFileSync(join(ROOT, 'RELEASE-MANIFEST.json'), 'utf8'))
  const junitPath = join(ROOT, JUNIT)
  const junitText = existsSync(junitPath) ? readFileSync(junitPath, 'utf8') : null
  const junitMtime = existsSync(junitPath) ? statSync(junitPath).mtimeMs : NaN
  const state = existsSync(join(ROOT, STATE)) ? JSON.parse(readFileSync(join(ROOT, STATE), 'utf8')) : null
  // 证据必须比源码新：读 engineering.basic-check 的 runStartedAt，和 custom/scripts/patches 的最新 mtime 比。
  const entry = state?.['engineering.basic-check']
  const runFile = entry?.runId ? join(ROOT, '.qgate', 'runs', `${entry.runId}.json`) : null
  let runStartedAt
  if (runFile && existsSync(runFile)) {
    try {
      runStartedAt = JSON.parse(readFileSync(runFile, 'utf8')).startedAt
    } catch {
      runStartedAt = undefined
    }
  }
  // 复发账本：不在按缺失处理；在却读不动（权限、被目录占位）是环境错误，退 2。
  const recurrencePath = join(ROOT, RECURRENCE)
  let recurrenceText = null
  if (existsSync(recurrencePath)) {
    try {
      recurrenceText = readFileSync(recurrencePath, 'utf8')
    } catch (e) {
      err.write(`release-evidence: 环境错误，复发账本读不了（${e.message}）\n`)
      return 2
    }
  }
  const evidence = buildEvidence({
    now: Date.now(),
    junitText,
    junitMtime,
    state,
    version: pkg.version,
    tag: manifest.packaging?.fullPackage?.tag,
    head: git(['rev-parse', 'HEAD']),
    tree: git(['rev-parse', 'HEAD^{tree}']),
    runStartedAt,
    sourceNewestMtime: newestSourceMtime(),
    recurrenceText,
  })
  if (argv.includes('--write')) {
    if (!evidence.pass) {
      err.write(`release-evidence: 证据不齐，拒绝写发布证据：\n${evidence.problems.map((p) => `  - ${p}`).join('\n')}\n`)
      return 1
    }
    mkdirSync(join(ROOT, 'dist/release'), { recursive: true })
    writeFileSync(join(ROOT, OUT), JSON.stringify(evidence, null, 2) + '\n')
  }
  if (argv.includes('--json')) out.write(JSON.stringify(evidence, null, 2) + '\n')
  else {
    out.write(`release-evidence: ${evidence.pass ? 'PASS' : 'FAIL'} version=${evidence.version} head=${evidence.head?.slice(0, 8)} junit=${evidence.junit ? `${evidence.junit.tests} tests/${evidence.junit.failures} failures` : 'missing'} recurrence=${evidence.recurrence.ageDays === null ? 'missing' : `${evidence.recurrence.ageDays}d`}\n`)
    for (const p of evidence.problems) out.write(`  - ${p}\n`)
  }
  return evidence.pass ? 0 : 1
}

if (isDirectRun(import.meta.url)) {
  process.exit(main())
}

export { main }
