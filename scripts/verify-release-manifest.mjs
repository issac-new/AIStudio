// scripts/verify-release-manifest.mjs — release:check 门禁（2026-10-26 四模块裁定）
//
// RELEASE-MANIFEST.json 声明四个独立发布模块（驾驶舱含推演/agent teams/Ycode/yuan skill），
// 版本真源在各 carrier 文件——本脚本逐条对账：版本串必须真实存在于 carrier、Ycode 活跃
// 补丁数与 series 一致、buildCommand 引用的脚本在位。任一失配非零退出（fail-fast 人话）。
//
// releaseBatches 身份绑定（2026-12-09 批一）：每条批次的 id 与 tag 相同；id 去掉 v 等于
// 登记提交里 package.json 的版本；treeHash 等于登记提交的树，也等于标签所指提交的树。
// 探针实证：此前只查字段在不在，v1.0.30 条目登记着 v1.0.29 的提交与树，校验照样全绿。
// 当前目录没有完整 git 历史（非 git 仓或浅克隆）时这部分明示「未核验」，不计为通过。
//
// 测试钩子：AIStudio_TestCarrierOverride（JSON：{ carrierPath: 替换文件路径 }）供守门测试
// 注入篡改 fixture，不碰真文件；键 RELEASE-MANIFEST.json 可替换清单本身。

import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const MANIFEST_PATH = resolve(ROOT, 'RELEASE-MANIFEST.json')

const override = (() => {
  const raw = process.env.AIStudio_TestCarrierOverride?.trim()
  if (!raw) return {}
  try { return JSON.parse(raw) } catch { return {} }
})()

function readCarrier(rel) {
  const abs = resolve(ROOT, rel)
  const path = override[rel] ?? abs
  if (!existsSync(path)) {
    throw new Error(`载体文件不存在：${rel}${override[rel] ? '（测试覆盖路径 ' + override[rel] + '）' : ''}`)
  }
  return readFileSync(path, 'utf8')
}

const problems = []
function fail(module, msg) { problems.push(`[${module}] ${msg}`) }

let manifest
try {
  manifest = JSON.parse(readCarrier('RELEASE-MANIFEST.json'))
} catch (e) {
  console.error(`✗ release:check — RELEASE-MANIFEST.json 缺失或不可解析：${e.message}`)
  process.exit(1)
}

// ── 结构完备 ──
const REQUIRED_MODULES = ['cockpit', 'agent-teams', 'ycode', 'yuan-skill']
const REQUIRED_FIELDS = ['name', 'version', 'versionCarrier', 'buildCommand', 'artifacts', 'install']
for (const key of REQUIRED_MODULES) {
  const mod = manifest.modules?.[key]
  if (!mod) { fail(key, '模块条目缺失'); continue }
  for (const f of REQUIRED_FIELDS) {
    if (!mod[f] || String(mod[f]).trim() === '') fail(key, `字段缺失：${f}`)
  }
}
if (manifest.schema !== 1) fail('manifest', 'schema 必须=1')
if (manifest.product !== 'AIStudio') fail('manifest', 'product 必须=AIStudio')
if (!String(manifest.vendorBaseline ?? '').includes('vendor/VENDOR.md')) fail('manifest', 'vendorBaseline 须引用 vendor/VENDOR.md')

// ── 版本载体对账 ──
for (const key of REQUIRED_MODULES) {
  const mod = manifest.modules?.[key]
  if (!mod?.versionCarrier || !mod?.version) continue
  let carrierText
  try {
    carrierText = readCarrier(mod.versionCarrier)
  } catch (e) {
    fail(key, e.message)
    continue
  }
  if (key === 'agent-teams' && mod.versionCarrier === 'team/VERSION') {
    // 新真源：VERSION 文件首个非注释行；大版本须与 VENDOR.md hermes-agent 线对齐
    const first = carrierText.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#'))[0] ?? ''
    if (first !== mod.version) {
      fail(key, `VERSION 文件首行 "${first}" ≠ 清单 ${mod.version}`)
    }
    // K4（2026-10-28）：机器载体 team/version.json 必须与 VERSION 首行、清单、VENDOR.md 一致
    if (mod.machineCarrier) {
      try {
        const j = JSON.parse(readCarrier(mod.machineCarrier))
        if (j.version !== mod.version) fail(key, `机器载体 ${mod.machineCarrier} version=${j.version} ≠ 清单 ${mod.version}`)
        let baseV = ''
        let baseCommit = ''
        try {
          const vt = readCarrier('vendor/VENDOR.md')
          baseV = new RegExp('hermes-agent \\| `[^`]+` \\| v?(\\d+\\.\\d+\\.\\d+)').exec(vt)?.[1] ?? ''
          baseCommit = new RegExp('^\\| hermes-agent \\| `([0-9a-f]{7,40})` \\|', 'm').exec(vt)?.[1] ?? ''
        } catch { /* VENDOR.md 缺失由后面的基线块单独报 */ }
        if (baseV && String(j.base) !== baseV) fail(key, `机器载体 base=${j.base} ≠ VENDOR.md hermes-agent ${baseV}`)
        // 2026-12-23 复盘批变更 7（吸收总账 P263）：upstreamCommit 此前无人读，停在上一底座的提交
        // 也没人发现。与 VENDOR.md 的 hermes-agent 行比，提交号按前缀相比（两边缩写位数可不同）。
        // 空串是任何字符串的前缀：字段整段缺席时不单独拦，这里反而全绿，所以缺席或为空也报。
        const upstreamCommit = String(j.upstreamCommit ?? '').trim()
        if (baseCommit && (!upstreamCommit || !(baseCommit.startsWith(upstreamCommit) || upstreamCommit.startsWith(baseCommit)))) {
          fail(key, `机器载体 upstreamCommit=${upstreamCommit || '缺失'} ≠ VENDOR.md hermes-agent 提交 ${baseCommit}`)
        }
        if (`${j.base}-${j.extension}.${j.extN}` !== mod.version.replace(/^v/, '')) {
          fail(key, `机器载体三段(${j.base}-${j.extension}.${j.extN}) 与清单版本 ${mod.version} 不一致`)
        }
      } catch (e) {
        fail(key, `机器载体 ${mod.machineCarrier} 不可解析：${e.message}`)
      }
    }
  } else if (key === 'cockpit' && mod.versionCarrier === 'RELEASE-NOTES.md') {
    // 严格口径（2026-10-28 对账）：取「## 版本」节首个非空行比对，不用全文 includes——
    // 全文判断在「新条目已加、清单忘改」时仍绿（旧版本串仍在正文里）。
    const sec = carrierText.split(/^##\s*版本\s*$/m)[1] ?? ''
    const first = sec.split('\n').map(l => l.trim()).find(Boolean) ?? ''
    if (!first.includes(mod.version)) {
      fail(key, `「## 版本」节首行未声明 ${mod.version}（首行="${first.slice(0, 80)}"）`)
    }
  } else if (key === 'yuan-skill' && mod.versionCarrier.endsWith('CHANGELOG.md')) {
    // 严格口径：CHANGELOG 首个版本标题必须等于清单版本（`## [vX.Y.Z]`）
    const first = /^##\s*\[(v[0-9]+\.[0-9]+\.[0-9]+)\]/m.exec(carrierText)?.[1] ?? ''
    if (first !== mod.version) {
      fail(key, `CHANGELOG 首个版本标题 "${first}" ≠ 清单 ${mod.version}`)
    }
  } else if (mod.carrierFormat === 'json:version') {
    try {
      const parsed = JSON.parse(carrierText)
      if (parsed.version !== mod.version) {
        fail(key, `底座版本不符：清单=${mod.version} 载体 JSON version=${parsed.version}`)
      }
    } catch (e) {
      fail(key, `载体 ${mod.versionCarrier} 不可按 JSON 解析：${e.message}`)
    }
  } else if (!carrierText.includes(mod.version)) {
    fail(key, `版本串 "${mod.version}" 未见于载体 ${mod.versionCarrier}（漂移：改载体或同步清单）`)
  }
}

// ── 模块大版本与底座对齐（2026-10-27 用户裁定：major.minor=底座线，patch=扩展序） ──
{
  let vendorText
  try { vendorText = readCarrier('vendor/VENDOR.md') } catch { vendorText = '' }
  const line = (label) => new RegExp(label + ' \\| `[^`]+` \\| v?(\\d+\\.\\d+\\.\\d+)').exec(vendorText)?.[2]
  const studioLine = line('hermes-studio')
  const agentLine = line('hermes-agent')
  // 完整三位底座版本对齐（2026-10-27 用户纠正）：版本=底座段＋"-<ext>.N" 扩展段
  const splitBase = (v, ext) => {
    const m = /^(v?\d+\.\d+\.\d+)-(.+)\.(\d+)$/.exec(String(v))
    if (!m) return null
    return { base: m[1].replace(/^v/, ''), extName: m[2], extN: m[3] }
  }
  const cockpitV = splitBase(manifest.modules?.cockpit?.version ?? '', 'studio')
  const teamsV = splitBase(manifest.modules?.['agent-teams']?.version ?? '', 'team')
  if (studioLine && (!cockpitV || cockpitV.base !== studioLine || cockpitV.extName !== 'studio' || !/^[1-9]\d*$/.test(cockpitV.extN))) {
    fail('cockpit', `版本须=底座 ${studioLine}-studio.N（完整三位对齐＋扩展序），清单=${manifest.modules.cockpit.version}`)
  }
  if (agentLine && (!teamsV || teamsV.base !== agentLine || teamsV.extName !== 'team' || !/^[1-9]\d*$/.test(teamsV.extN))) {
    fail('agent-teams', `版本须=底座 ${agentLine}-team.N（完整三位对齐＋扩展序），清单=${manifest.modules['agent-teams'].version}`)
  }
}

// ── Ycode：活跃补丁数对账（以基线代版本裁定） ──
{
  const mod = manifest.modules?.ycode
  if (mod) {
    const series = readCarrier('zcode-patches/series')
    const active = series.split('\n').filter(l => /^\d{3}-/.test(l.trim())).length
    const declared = Number(mod.activePatchCount ?? NaN)
    if (!Number.isInteger(declared) || declared !== active) {
      fail('ycode', `活跃补丁数不符：清单=${mod.activePatchCount} series 实际=${active}`)
    }
  }
}

// ── 二次开发资产对账（2026-11-06 复盘 P0-2）：series 引用完整 + runtime 清单在场 ──
{
  const series = readCarrier('patches/series')
    .split('\n')
    .map(l => l.replace(/#.*$/, '').trim())
    .filter(l => l.length > 0)
  const missing = series.filter(p => !existsSync(resolve(ROOT, 'patches', p)))
  if (missing.length > 0) {
    fail('cockpit', `patches/series 引用缺失补丁 ${missing.length} 条：${missing.slice(0, 5).join(', ')}`)
  }
  let runtime
  try { runtime = JSON.parse(readCarrier('runtime-manifest.json')) } catch (e) { fail('cockpit', `runtime-manifest.json 不可解析：${e.message}`) }
  if (runtime) {
    const files = runtime.files
    if (!Array.isArray(files) || files.length === 0) fail('cockpit', 'runtime-manifest.json 缺 files 清单或为空')
    else if (!files.every(f => f && typeof f.source === 'string' && typeof f.dest === 'string')) {
      fail('cockpit', 'runtime-manifest.json 的 files 条目须含 source/dest')
    }
  }
}

// ── 驾驶舱：推演仅仓内裁定必须在 notes 声明（防静默改回随包） ──
{
  const notes = String(manifest.modules?.cockpit?.notes ?? '')
  if (!notes.includes('simharness') || !notes.includes('不随安装包')) {
    fail('cockpit', 'notes 须如实标注 simharness 不随安装包分发（用户裁定 2026-10-26）')
  }
}

// ── packageIncludes 路径实在 + packaging 节（2026-10-27 修订裁定） ──
for (const key of REQUIRED_MODULES) {
  const mod = manifest.modules?.[key]
  const includes = mod?.packageIncludes ?? []
  if (includes.length === 0) { fail(key, 'packageIncludes 不得为空'); continue }
  for (const inc of includes) {
    if (!existsSync(resolve(ROOT, inc))) fail(key, `packageIncludes 路径不存在：${inc}`)
  }
  // includes 是「模块覆盖面」声明：必须是纯路径且真实存在（注释/中文说明应进 notes）
  for (const inc of mod?.includes ?? []) {
    if (/[（）()\u4e00-\u9fa5]/.test(String(inc))) fail(key, `includes 含非路径内容：${inc}`)
    else if (!existsSync(resolve(ROOT, inc))) fail(key, `includes 路径不存在：${inc}`)
  }
}
{
  const p = manifest.packaging
  if (!p || p.format !== 'tar.gz') fail('packaging', 'format 必须=tar.gz')
  if (p.outputDir !== 'dist/release/') fail('packaging', 'outputDir 须=dist/release/')
  if (!/pip/.test(String(p.depSourcePolicy ?? '')) || !/npm/.test(String(p.depSourcePolicy ?? ''))) {
    fail('packaging', 'depSourcePolicy 须声明 pip/npm 口径（依赖源码随包策略）')
  }
  if (p.fullPackage?.name !== 'aistudio-full' || !p.fullPackage?.version) fail('packaging', 'fullPackage（整体包）须有 name/version')
  if (!existsSync(resolve(ROOT, 'scripts/make-release-packages.mjs'))) fail('packaging', '打包脚本缺失：scripts/make-release-packages.mjs')
}

// ── releaseBatches（v0.4）：批次记录必须可追溯；空数组合法 ──
if (manifest.releaseBatches !== undefined) {
  if (!Array.isArray(manifest.releaseBatches)) fail('packaging', 'releaseBatches 必须是数组')
  else {
    const seen = new Set()
    for (const [i, b] of manifest.releaseBatches.entries()) {
      if (!b || typeof b !== 'object') { fail('packaging', `releaseBatches[${i}] 非对象`); continue }
      for (const f of ['id', 'tag', 'commit', 'treeHash', 'createdAt']) {
        if (typeof b[f] !== 'string' || !b[f]) fail('packaging', `releaseBatches[${i}] 缺 ${f}`)
      }
      if (typeof b.commit === 'string' && !/^[0-9a-f]{7,40}$/.test(b.commit)) fail('packaging', `releaseBatches[${i}] commit 非十六进制`)
      if (typeof b.treeHash === 'string' && !/^[0-9a-f]{40}$/.test(b.treeHash)) fail('packaging', `releaseBatches[${i}] treeHash 非 40 位`)
      if (typeof b.id === 'string') {
        if (seen.has(b.id)) fail('packaging', `releaseBatches[${i}] id 重复: ${b.id}`)
        else seen.add(b.id)
      }
    }
  }
}

// ── releaseBatches 身份绑定：结构项恒查；提交与标签绑定须有完整 git 历史 ──
let bindingEnforced = false
{
  const git = (args) => {
    try {
      return { ok: true, out: execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim() }
    } catch (e) {
      return { ok: false, out: `${e instanceof Error ? e.message : String(e)}` }
    }
  }
  const inRepo = git(['rev-parse', '--is-inside-work-tree']).out === 'true'
  const shallow = inRepo && git(['rev-parse', '--is-shallow-repository']).out === 'true'
  bindingEnforced = inRepo && !shallow
  if (!bindingEnforced) {
    const reason = inRepo ? '浅克隆' : '当前目录不是 git 仓'
    // 批三变更 2（规格 2026-12-10-retro-batch3-release-governance）：默认 fail-closed——
    // 绑定核验整体跳过的发布核对是假绿通道。逃生门显式接回批一 D6 口径（警告＋未核验标注）。
    if (process.env.AISTUDIO_RELEASE_CHECK_ALLOW_INCOMPLETE_GIT === '1') {
      console.warn(`⚠ release:check — 发布批次的提交与标签绑定未核验（${reason}，显式逃生门）；发布核对须在完整历史上执行`)
    } else {
      console.error(`✗ release:check — 无法核验发布批次的提交与标签绑定（${reason}）。发布核对须在完整历史上执行；确需跳过请显式设 AISTUDIO_RELEASE_CHECK_ALLOW_INCOMPLETE_GIT=1`)
      problems.push(`绑定核验被跳过（${reason}）——发布核对须在完整历史上执行`)
    }
  }
  for (const [i, b] of (Array.isArray(manifest.releaseBatches) ? manifest.releaseBatches : []).entries()) {
    if (!b || typeof b !== 'object') continue
    const label = `releaseBatches[${i}]（${String(b.id ?? '?')}）`
    if (typeof b.id === 'string' && b.id !== b.tag) fail('packaging', `${label} id 与 tag 不一致：id=${b.id} tag=${String(b.tag)}`)
    if (typeof b.id === 'string' && !/^v\d+\.\d+\.\d+-overlay$/.test(b.id)) {
      fail('packaging', `${label} id 形如 v<主版本>.<次版本>.<修订>-overlay：${b.id}`)
    }
    if (!bindingEnforced || !/^[0-9a-f]{7,40}$/.test(String(b.commit ?? ''))) continue
    const resolved = git(['rev-parse', '--verify', '--quiet', `${b.commit}^{commit}`])
    if (!resolved.ok) {
      fail('packaging', `${label} 登记的提交 ${b.commit} 不在本仓历史`)
      continue
    }
    let versionAtCommit = ''
    try {
      versionAtCommit = String(JSON.parse(git(['show', `${resolved.out}:package.json`]).out).version ?? '')
    } catch { versionAtCommit = '' }
    if (versionAtCommit !== b.id.slice(1)) {
      fail('packaging', `${label} 提交 ${resolved.out.slice(0, 9)} 的版本是 ${versionAtCommit || '不可读'}，与 id 不符（id 去掉 v 须等于该提交 package.json 的 version）`)
    }
    const commitTree = git(['rev-parse', `${resolved.out}^{tree}`]).out
    if (commitTree !== b.treeHash) {
      fail('packaging', `${label} 提交 ${resolved.out.slice(0, 9)} 的树是 ${commitTree.slice(0, 12)}，清单登记 ${String(b.treeHash).slice(0, 12)}`)
    }
    const tagCommit = git(['rev-parse', '--verify', '--quiet', `${b.tag}^{commit}`])
    if (!tagCommit.ok) {
      fail('packaging', `${label} 标签 ${String(b.tag)} 不在本仓`)
    } else if (git(['rev-parse', `${tagCommit.out}^{tree}`]).out !== b.treeHash) {
      fail('packaging', `${label} 标签 ${String(b.tag)} 所指提交的树与 treeHash 不同（标签与发布包内容对不上）`)
    }
  }
}

// ── 发布批次 ↔ 发布说明版本节（2026-12-23 复盘批变更 7，吸收总账 P263）──
// 此前只比「## 版本」节首行：批次登记了、发布说明没写对应版本节，照样全绿（v1.0.33、
// v1.0.34 两节是事后补的）。口径：从 NOTES_SECTION_SINCE 起每条批次都要有「# <id>」一级节；
// 反过来，一级版本节点名的版本必须已登记为批次。起点写死而不取「第一条带版本节的批次」——
// 那样删掉最早一版的版本节，起点会自动后移，照样通过。v1.0.17 及更早的批次没有独立版本节
// （记在「## 版本」节的驾驶舱行里），不追溯。
{
  const NOTES_SECTION_SINCE = 'v1.0.18-overlay'
  const tuple = (id) => /^v(\d+)\.(\d+)\.(\d+)-overlay$/.exec(String(id))?.slice(1).map(Number) ?? null
  const notBelow = (a, floor) => a[0] > floor[0] || (a[0] === floor[0] && (a[1] > floor[1] || (a[1] === floor[1] && a[2] >= floor[2])))
  const floor = tuple(NOTES_SECTION_SINCE)
  const batches = (Array.isArray(manifest.releaseBatches) ? manifest.releaseBatches : [])
    .filter(b => b && typeof b === 'object' && typeof b.id === 'string')
  if (batches.length > 0 && floor) {
    let notes = ''
    try { notes = readCarrier('RELEASE-NOTES.md') } catch (e) { fail('packaging', e.message) }
    if (notes) {
      const sectioned = new Set([...notes.matchAll(/^# (v\d+\.\d+\.\d+-overlay)\b/gm)].map(m => m[1]))
      const missing = batches
        .filter(b => { const t = tuple(b.id); return t && notBelow(t, floor) && !sectioned.has(b.id) })
        .map(b => b.id)
      if (missing.length > 0) fail('packaging', `以下批次在 RELEASE-NOTES.md 缺一级版本节：${missing.join('、')}`)
      const registered = new Set(batches.map(b => b.id))
      const orphan = [...sectioned].filter(id => !registered.has(id))
      if (orphan.length > 0) fail('packaging', `RELEASE-NOTES.md 的一级版本节不是已登记批次：${orphan.join('、')}`)
    }
  }
}

// ── 整体包版本三载体对账（2026-10-31 版本归一批）：package.json 真源＋package-lock.json 派生同步 ──
// v1.0.1–v1.0.4 四轮发布 package-lock 根 version 滞留 1.0.0-overlay（本仓 node_modules 为借用
// 软链、根从不跑 npm install，无人触发顺带修复）——发布批改 package.json 必须同批同步 lock 两处。
{
  const full = manifest.packaging?.fullPackage?.version
  let pkgV = ''
  try { pkgV = String(JSON.parse(readCarrier('package.json')).version ?? '') } catch (e) { fail('packaging', `package.json 不可解析：${e.message}`) }
  if (full && pkgV && pkgV !== full) {
    fail('packaging', `package.json version=${pkgV} ≠ 清单 fullPackage ${full}（真源漂移）`)
  }
  try {
    const lock = JSON.parse(readCarrier('package-lock.json'))
    if (lock.version !== pkgV || lock.packages?.['']?.version !== pkgV) {
      fail('packaging', `package-lock.json 根版本（${lock.version} / ${lock.packages?.['']?.version}）≠ package.json ${pkgV}——发布批须同批同步 lock 两处 root version`)
    }
  } catch (e) { fail('packaging', `package-lock.json 不可解析：${e.message}`) }
}

// ── buildCommand 脚本在位（不执行构建）＋ npm script 名存在 ──
let pkgScripts = {}
try { pkgScripts = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')).scripts ?? {} } catch { pkgScripts = {} }
for (const key of REQUIRED_MODULES) {
  const cmd = String(manifest.modules?.[key]?.buildCommand ?? '')
  const m = /node (scripts\/[\w./-]+)/.exec(cmd)
  if (m && !existsSync(resolve(ROOT, m[1]))) fail(key, `buildCommand 引用脚本不存在：${m[1]}`)
  const sh = /([\w./-]*scripts\/[\w./-]+\.(?:sh|mjs))/.exec(cmd)
  if (sh && !existsSync(resolve(ROOT, sh[1]))) fail(key, `buildCommand 引用脚本不存在：${sh[1]}`)
  // npm run <name> 必须在 package.json 里有定义（删脚本或拼错名当场红）
  for (const mm of cmd.matchAll(/npm run ([\w:.-]+)/g)) {
    if (!Object.prototype.hasOwnProperty.call(pkgScripts, mm[1])) {
      fail(key, `buildCommand 引用的 npm script 不存在于 package.json：npm run ${mm[1]}`)
    }
  }
}

if (problems.length > 0) {
  console.error(`✗ release:check — ${problems.length} 项失配：`)
  for (const p of problems) console.error(`  - ${p}`)
  process.exit(1)
}

const summary = REQUIRED_MODULES.map(k => `${k}=${manifest.modules[k].version}`).join(' ')
const batchNote = Array.isArray(manifest.releaseBatches) && manifest.releaseBatches.length > 0
  ? `；发布批次 ${manifest.releaseBatches.length} 条身份绑定${bindingEnforced ? '一致' : '未核验'}`
  : ''
console.log(`✓ release:check — 四模块对账全绿（${summary}；vendorBaseline=vendor/VENDOR.md${batchNote}）`)
