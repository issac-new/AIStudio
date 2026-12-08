#!/usr/bin/env node
// runtime-manifest-reconcile.mjs — runtime 清单与补丁链对账（2026-12-08 批三复活批，
// 规格 docs/superpowers/specs/2026-12-08-dormant-guards-revive.md 变更 3）。
//
// 背景：runtime-manifest.json 自述「镜像与补丁链零漂移」，但 deploy-agent-runtime.mjs
// 部署时 manifest.files 优先取 runtime/ 副本——runtime/ 与 vendor 注入态一旦漂移，
// 部署会把旧内容推到宿主。本脚本把「零漂移」从自述变成机检：
//   1. 在临时目录重放补丁链（patches/series 里路由到 hermes-agent 的补丁，按序
//      git apply 到 vendor/hermes-agent 的纯净副本上），得到「应有注入态」——
//      不依赖当前检出的 vendor 是否已注入，worktree/主检出读数一致；
//   2. 按 runtime-manifest.json 逐字节比较 runtime/<source> 与重放态 <dest>；
//   3. 差异分三类：runtime 缺补丁段（runtime 行集 ⊆ 重放态行集）、runtime 领先
//     （重放态行集 ⊆ runtime 行集）、vendor 里没有（补丁链不产出该文件）。
//
// 用法：
//   node scripts/maintenance/runtime-manifest-reconcile.mjs [--check] [--sync] [--json]
//     默认     只读对账，打印分类报告，退出码恒 0（探测模式）
//     --check  守门模式：存在「未定性」差异即退出 1；CHARACTERIZED 表里已定性的差异放行
//     --sync   把「runtime 缺补丁段」的文件用重放态内容覆盖回 runtime/（其余类别不动）
//     --json   机器可读输出
// 定性表 CHARACTERIZED：差异被人工确认后的登记处（定性全文见
// docs/superpowers/specs/2026-12-08-runtime-manifest-reconcile.md）；新漂移不在表里即红。
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, copyFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { routePatchTarget } from '../platform/inject/planner.mjs'

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const MANIFEST_PATH = resolve(ROOT, 'runtime-manifest.json')

// 已定性差异登记表（2026-12-08 批三首账）：key=manifest dest。
// category 必须与当次实测分类一致才算「有定性」——分类变了（如领先变缺段）照样红。
// 定性全文与证据见 docs/superpowers/specs/2026-12-08-runtime-manifest-reconcile.md。
const CHARACTERIZED = {
  // —— runtime 领先（runtime 副本带补丁链之外的内容；部署面优先取 runtime/，行为不丢）——
  'gateway/run_inbound.py': {
    category: 'runtime-ahead',
    note: '审查 P0-1 修复的两行溯源注释（v0.23.3 门面路线说明）只在 runtime；函数体与补丁链一致',
  },
  'gateway/session_kanban.py': {
    category: 'runtime-ahead',
    note: '同 run_inbound：审查 P0-1 修复的两行溯源注释只在 runtime',
  },
  'tools/file_tools.py': {
    category: 'runtime-ahead',
    note: '_check_stale_repo_write 陈旧会话拒写守卫（2026-11-21 覆写波根因防护，38 行）为 runtime 独有扩展，未回植补丁链',
  },
  'tools/kanban_tools.py': {
    category: 'runtime-ahead',
    note: 'HumanGate 决策 grant 只读消费者（约 196 行）为 runtime 独有扩展，未回植补丁链',
  },
  // —— mixed：规格称「runtime 缺补丁段」，补丁链重放实测证伪——三者的 runtime 副本都是
  //    领先演进（重放态独有的是被 runtime 重写掉的旧形态），按规格 D3 同步会回退活体功能，
  //    本批只定性不同步；根治=把 runtime 版回植补丁链（挂账，见对账报告）。
  'hermes_cli/kanban_db_dispatch.py': {
    category: 'mixed',
    note: 'runtime 带 board-team-fence 强化版（_board_json_unreadable fail-closed＋board_team_keys 模块接入），补丁链停在 391/741 旧形态；同步会删掉活体围栏强化',
  },
  'tests/hermes_cli/test_kanban_verification_levels.py': {
    category: 'mixed',
    note: 'runtime 是 2026-11-19 结果交付批新版（逐条 AC 验收报告判据），文件头自述替换 775 的旧版测试；同步会把旧判据测试发回宿主',
  },
  'tests/hermes_cli/test_project_pause.py': {
    category: 'mixed',
    note: 'runtime 多 tier=T1 立法说明 docstring 与参数序调整；补丁链停在 732 原版',
  },
  // —— vendor 里没有：runtime 独有扩展（部署面专属文件，补丁链本就不产出，manifest 登记即为部署）——
  'agent/action_gate.py': { category: 'vendor-absent', note: 'runtime 独有扩展（部署面专属，补丁链不产出）' },
  'hermes-skills/coding-delegate/SKILL.md': { category: 'vendor-absent', note: 'runtime 独有扩展（部署面专属，补丁链不产出）' },
  'hermes-skills/coding-delegate/scripts/zcode-acp-delegate.py': { category: 'vendor-absent', note: 'runtime 独有扩展（部署面专属，补丁链不产出）' },
  'plugins/studio-file-approval/__init__.py': { category: 'vendor-absent', note: 'runtime 独有扩展（部署面专属，补丁链不产出）' },
  'plugins/style-charter/__init__.py': { category: 'vendor-absent', note: 'runtime 独有扩展（部署面专属，补丁链不产出）' },
  'plugins/style-charter/plugin.yaml': { category: 'vendor-absent', note: 'runtime 独有扩展（部署面专属，补丁链不产出）' },
  'plugins/style-charter/style-charter.md': { category: 'vendor-absent', note: 'runtime 独有扩展（部署面专属，补丁链不产出）' },
  'tests/hermes_cli/test_acceptance_gate.py': { category: 'vendor-absent', note: 'runtime 独有扩展（部署面专属测试，补丁链不产出）' },
  'tests/hermes_cli/test_acceptance_report.py': { category: 'vendor-absent', note: 'runtime 独有扩展（部署面专属测试，补丁链不产出）' },
  'tests/hermes_cli/test_delivery_version.py': { category: 'vendor-absent', note: 'runtime 独有扩展（部署面专属测试，补丁链不产出）' },
  'tests/tools/test_outcome_policy.py': { category: 'vendor-absent', note: 'runtime 独有扩展（806 只在注释里提到它，补丁链不产出）' },
}

/** 行多重集包含判定：a 的每一行（计重复次数）都在 b 里出现 → a ⊆ b。 */
export function lineMultisetSubset(aLines, bLines) {
  const count = new Map()
  for (const l of bLines) count.set(l, (count.get(l) ?? 0) + 1)
  for (const l of aLines) {
    const n = count.get(l) ?? 0
    if (n === 0) return false
    count.set(l, n - 1)
  }
  return true
}

/** 差异三分类：runtime 缺补丁段 / runtime 领先 / 双向都有独有行（mixed，须人工定性）。 */
export function classifyDiff(runtimeBuf, replayBuf) {
  const r = runtimeBuf.toString('utf8').split('\n')
  const p = replayBuf.toString('utf8').split('\n')
  const runtimeInReplay = lineMultisetSubset(r, p)
  const replayInRuntime = lineMultisetSubset(p, r)
  if (runtimeInReplay && !replayInRuntime) return 'runtime-missing-segments'
  if (replayInRuntime && !runtimeInReplay) return 'runtime-ahead'
  return 'mixed'
}

/** 重放补丁链：vendor/hermes-agent 纯净副本 + series 里全部 hermes-agent 补丁。 */
export function buildReplayTree(workDir) {
  const aiDir = join(workDir, 'ai')
  mkdirSync(aiDir, { recursive: true })
  // 必须从 git 提交态取干净基线：工作区里的 vendor/hermes-agent 是注入态（补丁已应用），
  // 直接拷贝再 apply 会重复打补丁而失败（2026-12-08 实测 patch failed 于 kanban_db.py:804）。
  const cp = spawnSync('bash', ['-c', 'git -C "$1" archive HEAD:vendor/hermes-agent | tar -xf - -C "$2"', 'tar-clean', ROOT, aiDir], { encoding: 'utf8' })
  if (cp.status !== 0) throw new Error(`vendor 干净基线导出失败: ${String(cp.stderr || '').slice(0, 200)}`)
  const seriesText = readFileSync(resolve(ROOT, 'patches/series'), 'utf8')
  const names = seriesText.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
  let applied = 0
  for (const name of names) {
    const pp = resolve(ROOT, 'patches', name)
    const txt = readFileSync(pp, 'utf8')
    if (routePatchTarget(txt) !== 'hermes-agent') continue
    execFileSync('git', ['apply', '--ignore-whitespace', pp], { cwd: aiDir, stdio: ['ignore', 'pipe', 'pipe'] })
    applied += 1
  }
  return { aiDir, applied }
}

/** 逐条对账：返回 {entries:[{source,dest,category}], counts}。 */
export function reconcile(aiDir) {
  const manifest = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'))
  const entries = []
  for (const f of manifest.files) {
    const src = resolve(ROOT, 'runtime', f.source)
    const dst = join(aiDir, f.dest)
    if (!existsSync(src)) {
      entries.push({ source: f.source, dest: f.dest, category: 'runtime-file-missing' })
      continue
    }
    if (!existsSync(dst)) {
      entries.push({ source: f.source, dest: f.dest, category: 'vendor-absent' })
      continue
    }
    const a = readFileSync(src)
    const b = readFileSync(dst)
    if (Buffer.compare(a, b) === 0) {
      entries.push({ source: f.source, dest: f.dest, category: 'ok' })
      continue
    }
    entries.push({ source: f.source, dest: f.dest, category: classifyDiff(a, b) })
  }
  const counts = {}
  for (const e of entries) counts[e.category] = (counts[e.category] ?? 0) + 1
  return { entries, counts }
}

const CATEGORY_LABEL = {
  ok: '一致',
  'runtime-missing-segments': 'runtime 缺补丁段',
  'runtime-ahead': 'runtime 领先',
  mixed: '双向独有行（mixed）',
  'vendor-absent': 'vendor 里没有',
  'runtime-file-missing': 'runtime 文件缺席',
}

function main(argv = process.argv.slice(2)) {
  const flags = new Set(argv)
  if (flags.has('--help') || flags.has('-h')) {
    console.log('usage: node scripts/maintenance/runtime-manifest-reconcile.mjs [--check] [--sync] [--json]')
    return 0
  }
  const jsonMode = flags.has('--json')
  const work = mkdtempSync(join(tmpdir(), 'runtime-manifest-reconcile-'))
  try {
    const { aiDir, applied } = buildReplayTree(work)
    const { entries, counts } = reconcile(aiDir)

    // --sync：缺补丁段的文件用重放态覆盖回 runtime/（其余类别不动，防误盖 runtime 独有扩展）
    const synced = []
    if (flags.has('--sync')) {
      for (const e of entries) {
        if (e.category !== 'runtime-missing-segments') continue
        copyFileSync(join(aiDir, e.dest), resolve(ROOT, 'runtime', e.source))
        synced.push(e.dest)
      }
    }

    // --check：未定性差异即红；定性要求分类与登记表一致
    const uncharacterized = []
    if (flags.has('--check')) {
      for (const e of entries) {
        if (e.category === 'ok') continue
        const reg = CHARACTERIZED[e.dest]
        if (!reg || reg.category !== e.category) uncharacterized.push(e)
      }
    }

    if (jsonMode) {
      console.log(JSON.stringify({ patchesApplied: applied, counts, synced, entries, uncharacterized }, null, 2))
    } else {
      console.log(`[reconcile] 补丁链重放 ${applied} 枚（vendor/hermes-agent 纯净副本 → 应有注入态）`)
      for (const [cat, n] of Object.entries(counts)) console.log(`[reconcile] ${CATEGORY_LABEL[cat] ?? cat}: ${n}`)
      for (const e of entries) {
        if (e.category === 'ok') continue
        const reg = CHARACTERIZED[e.dest]
        const tag = reg && reg.category === e.category ? `已定性：${reg.note}` : '未定性'
        console.log(`[reconcile] ${CATEGORY_LABEL[e.category] ?? e.category}  ${e.dest}（${tag}）`)
      }
      for (const d of synced) console.log(`[reconcile] --sync 已把重放态同步回 runtime/：${d}`)
      if (flags.has('--check')) {
        for (const e of uncharacterized) console.error(`[reconcile] FAIL 未定性差异: ${e.dest} (${e.category})`)
        console.log(`[reconcile] --check ${uncharacterized.length === 0 ? '通过（差异均已定性）' : `失败（${uncharacterized.length} 条未定性）`}`)
      }
    }
    return flags.has('--check') && uncharacterized.length > 0 ? 1 : 0
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

const isCli = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href
if (isCli) process.exit(main())

export { main }
