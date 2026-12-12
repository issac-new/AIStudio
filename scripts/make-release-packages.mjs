// scripts/make-release-packages.mjs — 源码包打包（2026-11-03 起两包口径：默认只打整体包）
//
// 发布形态：默认 1 份整体包（--all-modules 显式打 4+1 全量），均含无法经 pip/npm 安装的第三方依赖源码
// （vendor/ 三树随所属模块入包）。逐条目=git archive HEAD -- <packageIncludes>：
// 只取 git 跟踪文件——node_modules/dist/runs 等产物天然不入包（.gitignore 立法生效），
// 与"仅凭源码＋pip＋npm 完成安装测试"的整体包口径一致。产物＋SHA256SUMS 落 dist/release/。
//
// 用法：npm run release:packages [-- --dry-run]（dry-run 只打印计划不写盘）
// 批三变更 4（规格 2026-12-10-retro-batch3-release-governance）：主链去重——release:packages
// 不再前置 release:preflight，gate 内建步已含全量测试/健康体检/抽查/证据/能力矩阵（各一次、
// 严格档）；release:preflight 保留给 offline:package 与 release:incremental（它们不走 gate）。

import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const DRY = process.argv.includes('--dry-run')

// 发布准出前置（P1 Task 9）：实际写包前跑 release:gate（真实执行链：qgate 构建→
// 全量测试门→评测门→启用门池→类型双门→build:full→严格证据报告），非零即停——
// 不再把未过准出的源码包落盘。dry-run 只打印计划，不执行准出（如实标注）。
if (DRY) {
  console.log('[release:packages] dry-run：仅打印打包计划，未执行一致性闸与 release:gate 准出')
} else {
  // 批三变更 1（规格 2026-12-10-retro-batch3-release-governance）：打包树=被验收树一致性闸。
  // git archive HEAD 只取提交树而门跑在工作树上——工作树有非 vendor 改动时两棵树不同
  // （RELEASE-MANIFEST 记有 v1.0.29「验收在 A 提交、打包在 B 提交」的三点分裂先例）。
  // vendor 注入态是预期工作态，按路径限定豁免。
  // 准出链自己写的两份入库文件同样按路径豁免（规格 2026-12-12-release-packages-receipt-exempt、
  // 2026-12-12-release-chain-live-closeout）：准出回执 .qgate/release-gate.json——准出链在当前 HEAD 上
  // 跑完必然改写它（commit 字段），提交它又让 HEAD 变、回执落后，不豁免则两道检查无法同时满足；
  // 抽查审计账本 .swarm-yuan/audit-samples.jsonl——链内「抽查审计记录」一步每次追加一行。两份都不是
  // 产物源码（打包只取提交树）；回执的新鲜度由紧随其后的回执校验与再跑一遍准出链把守。
  // 豁免按文件名逐个列出，不到整目录：.qgate 下的登记表、任务卡，.swarm-yuan 下的规格收据台账、
  // 复发账本等入库文件有未提交改动照样拒绝。
  const dirty = spawnSync('git', ['status', '--porcelain', '--', '.', ':(exclude)vendor', ':(exclude).qgate/release-gate.json', ':(exclude).swarm-yuan/audit-samples.jsonl'], { cwd: ROOT, encoding: 'utf8' })
  if (dirty.status !== 0) {
    console.error(`[release:packages] git status 失败（exit=${dirty.status}）：${dirty.stderr ?? ''}`)
    process.exit(1)
  }
  const dirtyLines = String(dirty.stdout ?? '').split('\n').filter(Boolean)
  if (dirtyLines.length > 0) {
    console.error('[release:packages] 工作树存在未提交改动（vendor 注入态与准出链自写的两份入库账豁免）——git archive HEAD 打包的树与被验收的树不同，拒绝打包：')
    for (const line of dirtyLines.slice(0, 10)) console.error(`  ${line}`)
    process.exit(1)
  }
  // 准出回执须与当前 HEAD 同源：门跑在别的提交上等于验收了另一棵树。
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim()
  const receiptPath = resolve(ROOT, '.qgate', 'release-gate.json')
  const receipt = existsSync(receiptPath) ? JSON.parse(readFileSync(receiptPath, 'utf8')) : null
  const receiptBad =
    !receipt || receipt.status !== 'complete' || receipt.commit !== head || !Array.isArray(receipt.gatePool) || receipt.gatePool.length === 0
  if (receiptBad) {
    const why = !receipt
      ? '回执缺席（先跑 release:gate）'
      : receipt.status !== 'complete'
        ? `回执 status=${receipt.status}（非 complete）`
        : receipt.commit !== head
          ? `回执 commit=${String(receipt.commit).slice(0, 9)} ≠ HEAD=${head.slice(0, 9)}（门跑在别的提交上）`
          : '回执缺 gatePool 门池清单（旧版 gate 产物，重跑 release:gate）'
    console.error(`[release:packages] 准出回执不可用——拒绝打包：${why}`)
    process.exit(1)
  }
  const gate = spawnSync(process.execPath, [resolve(ROOT, 'scripts/platform/release/release-gate.mjs')], {
    cwd: ROOT,
    stdio: 'inherit',
  })
  if (gate.status !== 0) {
    console.error(`[release:packages] release:gate 未通过（exit=${gate.status}）——不写包。`)
    process.exit(gate.status ?? 1)
  }
}

const manifest = JSON.parse(readFileSync(resolve(ROOT, 'RELEASE-MANIFEST.json'), 'utf8'))
const outDir = resolve(ROOT, manifest.packaging.outputDir)
const fmt = manifest.packaging.format

function git(args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim()
}

function sha256(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}

function human(bytes) {
  return bytes > 1024 * 1024 * 1024
    ? `${(bytes / 1024 / 1024 / 1024).toFixed(2)}GB`
    : `${(bytes / 1024 / 1024).toFixed(1)}MB`
}

if (!DRY) mkdirSync(outDir, { recursive: true })

// 两包口径（2026-11-03 用户立法，正本=RELEASE-MANIFEST.json packaging.artifactDistribution）：
// 默认只打整体包——四模块源码包不再上传任何远端，也不打包（省时省盘）；
// --all-modules 显式要求时才打 4+1 全量（将来重发模块包的逃生通道）。
const ALL_MODULES = process.argv.includes('--all-modules')
const plan = []
if (ALL_MODULES) {
  for (const [key, mod] of Object.entries(manifest.modules)) {
    const ver = mod.version.replace(/^v/, '')
    const name = `aistudio-${key}-${ver}-src.${fmt}`
    plan.push({ name, prefix: `aistudio-${key}-${ver}-src/`, pathspecs: mod.packageIncludes })
  }
} else {
  console.log('[release:packages] 两包口径：只打整体包（--all-modules 可打 4+1 全量）')
}
const fullVer = manifest.packaging.fullPackage.version
plan.push({
  name: `${manifest.packaging.fullPackage.name}-${fullVer}-src.${fmt}`,
  prefix: `${manifest.packaging.fullPackage.name}-${fullVer}-src/`,
  pathspecs: null, // null = 全仓
})

const commit = git(['rev-parse', '--short', 'HEAD'])
console.log(`[release:packages] 基线 HEAD=${commit}${DRY ? '（dry-run）' : ''}`)
const lines = []
for (const item of plan) {
  const out = resolve(outDir, item.name)
  const args = ['archive', `--format=${fmt}`, `--prefix=${item.prefix}`, `-o`, out, 'HEAD']
  if (item.pathspecs) args.push('--', ...item.pathspecs)
  if (DRY) {
    console.log(`  (dry) ${item.name}  ←  ${item.pathspecs ? item.pathspecs.join(' ') : '全仓'}`)
    continue
  }
  execFileSync('git', args, { cwd: ROOT })
  // R147（2026-11-03）：git archive 对 >100 字节路径（中文知识库文件名）产出 PAX 扩展头
  // （<sha>.paxheader 条目）——标准 tar 透明处理，但 7-Zip 等 Windows 工具把它们显示为
  // 实体文件（run25 复盘实测：yuan-skill 60 条/full 119 条）。修复=解包后以 GNU 格式重打
  // （@LongLink 长名机制，所有主流工具含 7-Zip 均透明处理）。
  // macOS bsdtar 无 --format=gnu，用 Python tarfile 重打（GNU_FORMAT 原生支持、可移植）
  execFileSync('python3', ['-I', '-c', `
import tarfile, sys
src_path, = sys.argv[1:]
with tarfile.open(src_path, 'r:gz') as src, tarfile.open(src_path + '.gnu', 'w:gz', format=tarfile.GNU_FORMAT) as dst:
    for m in src:
        dst.addfile(m, src.extractfile(m) if m.isfile() else None)
import os; os.replace(src_path + '.gnu', src_path)
`, out], { stdio: 'pipe' })
  const size = human(statSync(out).size)
  const sum = sha256(out)
  lines.push(`${sum}  ${item.name}`)
  console.log(`  ✓ ${item.name}（${size}）`)
}
if (!DRY) {
  const sumsPath = resolve(outDir, 'SHA256SUMS')
  writeFileSync(sumsPath, `${lines.join('\n')}\n`, 'utf8')
  console.log(`  ✓ SHA256SUMS（${lines.length} 条）→ ${manifest.packaging.outputDir}`)
}
console.log(`[release:packages] 完成：${plan.length} 个源码包${DRY ? '（dry-run 未写盘）' : ''}`)
