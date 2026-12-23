#!/usr/bin/env node
// overlay/scripts/dependency-audit.mjs
// 依赖漏洞审计面（2026-11-25，挂账 N35-11）：在 studio 与 Ycode 两处执行生产依赖审计，
// 与一份“已接受的通告”清单比对——清单内的高危/中危不拦，清单外的高危或严重才失败。
// 设计理由（规格 2026-11-24-full-retro-pending-closeout N35-11）：审计要联网、结果随新通告
// 变化，放进推送前会让无关提交变红；合并档与全量档跑，且只拦“清单之外的严重/高危”。
// 退出码遵循 config/cli-contract.json：0 通过，1 有清单外的高危或严重，2 有审计面未执行
// （目录缺席、工具缺席、审计源不可达或输出不是审计结果——没拿到的结果不能算通过）。
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDirectRun } from './lib/cli-contract.mjs'

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))
const ACCEPTED_PATH = resolve(ROOT, 'config/accepted-vulnerabilities.json')

const args = process.argv.slice(2)
const jsonMode = args.includes('--json')

// npm audit / pnpm audit 的 --json 输出形态不同：npm 顶层有 vulnerabilities（按包聚合，
// 每项含 via 通告数组），pnpm 顶层是 advisories（按通告聚合，每项含 findings）。统一成
// [{id, name, severity}]：id 取 GitHub advisory 号（GHSA-…）或 CVE，匹配不到时回退到
// “包@影响版本”作键——清单里的条目也按同一口径写。
// 没拿到审计结果时返回 null（2026-12-23 复盘批，规格 2026-12-23-full-retro-guards-isolation
// 变更 2，存量 P210）：审计源不可达时 npm/pnpm 输出的是只有 error 的报错对象，没有那张表。
// 原先把它解析成空数组，调用方当成「可用、零发现」，两个面各报「共 0」——没结果被写成了通过。
export function normalize(raw, tool) {
  let j
  try {
    j = JSON.parse(raw.slice(raw.indexOf('{')))
  } catch {
    return null
  }
  if (j === null || typeof j !== 'object' || j.error !== undefined) return null
  const table = tool === 'npm' ? j.vulnerabilities : j.advisories
  if (table === null || typeof table !== 'object') return null
  const out = []
  const push = (id, name, severity) => out.push({ id: String(id), name, severity })
  if (tool === 'npm') {
    for (const [name, v] of Object.entries(table)) {
      for (const via of v.via ?? []) {
        if (via && typeof via === 'object') {
          const id = /^GHSA-/i.test(via.source ?? '') ? via.source : `${name}@${v.range}`
          push(id, name, via.severity)
        }
      }
    }
  } else {
    for (const a of Object.values(table)) {
      for (const f of a.findings ?? []) push(a.github_advisory_id ?? `${a.module_name}@${f.version}`, a.module_name, a.severity)
    }
  }
  return out
}

const NO_RESULT = '审计输出里没有结果表（既不是漏洞清单也不是空清单）'

function audit(cwd, tool, registry) {
  const cmd = tool === 'npm'
    ? [tool, ['audit', '--omit=dev', '--json', `--registry=${registry}`]]
    : [tool, ['audit', '--prod', '--json', `--registry=${registry}`]]
  try {
    const raw = execFileSync(cmd[0], cmd[1], { cwd, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] })
    const parsed = normalize(raw, tool)
    return parsed ? { ok: true, findings: parsed } : { ok: false, reason: NO_RESULT }
  } catch (e) {
    // npm/pnpm 有漏洞时以非零退出，stdout 里仍是完整 JSON——照常解析；
    // 解析不出结果表（报错对象、空输出）就是这一面没有执行，不能记成零发现。
    const raw = e.stdout?.toString?.() ?? ''
    const parsed = normalize(raw, tool)
    if (parsed) return { ok: true, findings: parsed }
    return { ok: false, reason: `${NO_RESULT}；${String(e.message).slice(0, 160)}` }
  }
}

// 清单加载（2026-11-26 批 C 结构化 v2）：条目形态兼容两种——
//   字符串 = legacy 形态，视为仅 {id}、无元数据（计入总数、不计入完整度，不告警）；
//   对象   = v2 形态 {id, package, reason, tracking, retireWhen}（2026-12-08 起可带 severity）。
// 对象缺 id：跳过并产出 stderr 告警（不拦）；对象缺 package/reason/retireWhen：逐条告警（不拦）。
// 退出码语义不受清单形态影响——匹配口径始终是 accepted.has(f.id)。
export function loadAccepted(rawText) {
  const warnings = []
  let doc
  try {
    doc = JSON.parse(rawText)
  } catch (e) {
    throw new Error(`清单不是合法 JSON: ${String(e.message).slice(0, 120)}`)
  }
  const raw = Array.isArray(doc?.accepted) ? doc.accepted : []
  if (!Array.isArray(doc?.accepted)) warnings.push('清单缺 accepted 数组，按空清单处理')
  const ids = new Set()
  const entries = []
  let total = 0
  let complete = 0
  for (const [index, entry] of raw.entries()) {
    total += 1
    if (typeof entry === 'string') {
      ids.add(entry)
      entries.push({ id: entry })
      continue
    }
    if (entry && typeof entry === 'object') {
      if (typeof entry.id !== 'string' || !entry.id.trim()) {
        warnings.push(`清单条目缺 id，已跳过: #${index}`)
        continue
      }
      ids.add(entry.id)
      entries.push(entry)
      const missing = ['package', 'reason', 'retireWhen'].filter((key) => typeof entry[key] !== 'string' || !entry[key].trim())
      if (missing.length) warnings.push(`清单条目缺元数据: ${entry.id}（缺 ${missing.join('/')}）`)
      else complete += 1
      continue
    }
    warnings.push(`清单条目形态不可识别（既非字符串也非对象），已跳过: #${index}`)
  }
  return { ids, entries, total, complete, warnings }
}

// 条目是否仍被当前审计结果命中（2026-12-08 复活批）：id 逐字匹配为主；条目登记了
// package 时，同包仍有通告也算命中——npm 回退串 id 含影响范围，范围随版本漂移时 id 串
// 会变，同包命中避免把「范围漂移」误报成 stale（漂移出的新 id 会走 novel 通道被拦）。
export function isEntryStillApplicable(entry, findings) {
  if (!entry || typeof entry.id !== 'string' || !entry.id.trim()) return false
  if (findings.some((f) => f.id === entry.id)) return true
  return typeof entry.package === 'string' && entry.package.trim() !== '' &&
    findings.some((f) => f.name === entry.package)
}

// stale 判定与分级（纯函数，守门测试直接消费）：不命中的条目标记 stale；
// severity 取条目登记的 severity 字段（npm 五档口径），高/严重/中计 blocking，低与未登记只告警。
// 全部面都不可用时调用方须跳过本判定（findings 不全会把好条目误判成 stale）。
export function findStaleEntries(entries, findings) {
  const stale = []
  for (const entry of entries) {
    if (isEntryStillApplicable(entry, findings)) continue
    const severity = typeof entry.severity === 'string' && entry.severity.trim() ? entry.severity.trim() : null
    stale.push({
      id: entry.id,
      package: typeof entry.package === 'string' ? entry.package : null,
      severity,
      blocking: severity === 'high' || severity === 'critical' || severity === 'moderate' || severity === 'medium',
    })
  }
  return stale
}

function main() {
  if (!existsSync(ACCEPTED_PATH)) {
    console.error(`[dependency-audit] 缺已接受通告清单 ${ACCEPTED_PATH}`)
    process.exit(2)
  }
  const { ids: accepted, entries, total, complete, warnings } = loadAccepted(readFileSync(ACCEPTED_PATH, 'utf8'))
  for (const w of warnings) console.error(`[dependency-audit] ${w}`)
  const registry = 'https://registry.npmjs.org/'
  const surfaces = [
    { id: 'studio', cwd: resolve(ROOT, 'vendor/hermes-studio'), tool: 'npm' },
    { id: 'ycode', cwd: resolve(ROOT, 'vendor/zcode'), tool: 'pnpm' },
  ]
  const report = []
  const allFindings = []
  let blocking = 0
  const unavailable = []
  for (const s of surfaces) {
    if (!existsSync(s.cwd)) {
      unavailable.push(`${s.id}: 目录缺席`)
      continue
    }
    const r = audit(s.cwd, s.tool, registry)
    if (!r.ok) {
      unavailable.push(`${s.id}: ${r.reason}`)
      continue
    }
    allFindings.push(...r.findings)
    const acceptedHits = r.findings.filter((f) => accepted.has(f.id))
    const novel = r.findings.filter((f) => !accepted.has(f.id))
    const novelSerious = novel.filter((f) => f.severity === 'high' || f.severity === 'critical')
    report.push({
      surface: s.id,
      total: r.findings.length,
      accepted: acceptedHits.length,
      novel: novel.length,
      novelSerious: novelSerious.length,
      novelSeriousIds: novelSerious.map((f) => `${f.severity} ${f.id} (${f.name})`),
    })
    blocking += novelSerious.length
  }
  // 清单失效条目检查（2026-12-08 复活批，规格 2026-12-08-dormant-guards-revive 变更 2）：
  // 通告被基线升级消除后条目仍留在清单里就是「登记空转」。有任何面不可用时 findings 不全，
  // 跳过本判定（否则缺席面的条目会被整批误判成 stale）。
  let stale = []
  let staleSkipped = null
  if (unavailable.length > 0) {
    staleSkipped = `有审计面不可用（${unavailable.join('；')}），跳过清单失效条目检查`
  } else {
    stale = findStaleEntries(entries, allFindings)
    blocking += stale.filter((s) => s.blocking).length
  }
  // 清单 v2 元数据完整度：完整=v2 对象且 id/package/reason/retireWhen 齐全（tracking 是台账编号，不参与判定）。
  const metadata = { total, complete }
  if (jsonMode) console.log(JSON.stringify({ status: blocking > 0 ? 'fail' : 'pass', blocking, unavailable, acceptedMetadata: metadata, stale, staleSkipped, report }, null, 2))
  else {
    for (const r of report) console.log(`[dependency-audit] ${r.surface}: 共 ${r.total}（清单内 ${r.accepted}，新出现 ${r.novel}，其中高危/严重 ${r.novelSerious}）`)
    console.log(`[dependency-audit] 清单元数据完整度 ${complete}/${total}`)
    if (staleSkipped) console.warn(`[dependency-audit] ${staleSkipped}`)
    for (const s of stale) {
      const line = `清单失效条目（stale）: ${s.id}${s.package ? ` (${s.package})` : ''} severity=${s.severity ?? '未登记'}——通告已不命中，按 retireWhen 清退`
      if (s.blocking) console.error(`[dependency-audit] ${line}`)
      else console.warn(`[dependency-audit] ${line}`)
    }
    for (const u of unavailable) console.warn(`[dependency-audit] 未执行: ${u}`)
  }
  // 有任何一面没执行就不判通过（2026-12-23 复盘批）：只审到一半的树不能报「通过」。
  if (unavailable.length > 0) {
    console.error(`[dependency-audit] ${unavailable.length} 个审计面未执行（${unavailable.join('；')}），本次不判通过`)
    process.exit(2)
  }
  process.exit(blocking > 0 ? 1 : 0)
}

// 作为 CLI 执行时才跑 main；被单测 import 时保持无副作用（清单解析走导出的 loadAccepted）。
const isCli = isDirectRun(import.meta.url)
if (isCli) main()
