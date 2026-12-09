// overlay/scripts/inject.mjs
// 职责:1) 应用 B 类 patch(git apply) 2) 生成 overlay 派生构建 config
// 幂等;--clean 反向还原。不触碰上游 .git。
//
// patch 体系两套(按目录路由,不用路径前缀——zcode 的 packages/apps 前缀
// 与 hermes-agent 的路由前缀冲突,目录是唯一无歧义事实源):
//   patches/            → hermes-studio / hermes-agent(前缀路由,见 resolvePatchTargetRoot)
//   zcode-patches/      → upstream/zcode(全部;2026-09-23 zcode 源码底座轮起)
// zcode 与 hermes-agent 同为"与 hermes-studio 构建无关"的可选树,失败容错跳过。
//
// 注意:本脚本用 node 直跑(.mjs),不依赖 ts 加载器,因此路径在此内联计算,
// 与 config/bootstrap.ts 保持一致(如需改路径,两处同步)。
import { readFileSync, writeFileSync, existsSync, symlinkSync, lstatSync, unlinkSync, mkdirSync, rmSync, realpathSync } from 'fs';
import { execSync, spawnSync } from 'child_process';
import { resolve, relative } from 'path';
import { pathToFileURL } from 'url';
// 平台注入核心（P1 Task 3/4/5）：planner 产计划、manifest v2 记逐项真实状态、
// executor 事务化应用、journal 备份回滚。本脚本=CLI 入口与目标树根解析层
//（根解析自 Task 6 起委托 platform/lib/upstream-root.mjs 单一事实源）。
import { buildPlan, routePatchTarget } from './platform/inject/planner.mjs';
import { runInjection } from './platform/inject/executor.mjs';
import {
  readManifestFile, planIncrement, isV2Manifest,
  IncrementRefusedError, isAcceptablePartial,
} from './platform/inject/manifest.mjs';
import { isUnder } from './platform/inject/journal.mjs';
import { sentinelReport, sweepResidualAddedFiles, describeSentinelLanes } from './platform/inject/lane-touch.mjs';
import { resolveUpstreamRoots as resolveUpstreamRootsLib } from './platform/lib/upstream-root.mjs';
import { addedFilesFromPatch } from './lib/zcode-patch-manifest.mjs';

// 上游根解析收敛到平台单一事实源（P1 Task 6）：env 显式 > 仓内 vendor/ 钉版基线
// (见 vendor/VENDOR.md) > 旧布局 ../upstream 共享树；realpath 规范化（worktree
// 软链场景 vite root 与输入 html 必须同基）。vendor 树无自身 .git——其 git 操作
// 经外仓以 --directory 前缀执行(见 treeGitCtx)，语义与自持 .git 的 upstream 树一致。
const overlayRoot = resolve(import.meta.dirname, '..');
// 直跑守卫（cognition P0）：其它脚本 import 本模块复用导出函数时不触发注入副作用。
const isDirectRun = !!(process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href);
const {
  upstreamRoot, hermesStudioRoot, hermesAgentRoot, zcodeRoot,
} = resolveUpstreamRootsLib(overlayRoot);

// cognition P0-3 兼容导出（2026-11-06 复盘批签名，--check 与契约测试消费）：
// (root, env?) → {root, source, studio, agent, zcode}；source 标 provenance。
// 与平台 lib 版（内部用）双存续——两签名语义一致，收敛属平台域后续工作。
function realpathOrSelf(p2) {
  try { return realpathSync(p2); } catch { return p2; }
}
export function resolveUpstreamRoots(root = overlayRoot, env = process.env.OVERLAY_UPSTREAM_ROOT) {
  const vendor = resolve(root, 'vendor');
  const explicit = String(env ?? '').trim();
  const base = explicit
    ? realpathOrSelf(resolve(explicit))
    : existsSync(resolve(vendor, 'hermes-studio'))
      ? vendor
      : realpathOrSelf(resolve(root, '..', 'upstream'));
  return {
    root: base,
    source: explicit ? 'env' : (base === vendor ? 'vendor' : 'legacy'),
    studio: resolve(base, 'hermes-studio'),
    agent: resolve(base, 'hermes-agent'),
    zcode: resolve(base, 'zcode'),
  };
}
const zcodePatchDir = process.env.OVERLAY_ZCODE_PATCH_DIR?.trim()
  ? resolve(process.env.OVERLAY_ZCODE_PATCH_DIR.trim())
  : resolve(overlayRoot, 'zcode-patches');
const zcodeSeriesFile = resolve(zcodePatchDir, 'series');
const upstreamNodeModules = resolve(hermesStudioRoot, 'node_modules');
const overlayNodeModules = resolve(overlayRoot, 'node_modules');
// server 代码用相对路径 import '../custom/...'(非 @ alias,tsc/esbuild 无法经 alias 重定向),
// 故需把 overlay/custom/server 链接到上游 packages/server/src/custom。
const upstreamServerCustom = resolve(hermesStudioRoot, 'packages/server/src/custom');
const overlayServerCustom = resolve(overlayRoot, 'custom/server');
// 补丁目录 seam（P1 Task 5）：OVERLAY_PATCH_DIR/OVERLAY_ZCODE_PATCH_DIR 供 e2e 测试
// 以临时补丁集驱动真实 CLI；缺省=仓内正本，行为不变。
const patchDir = process.env.OVERLAY_PATCH_DIR?.trim()
  ? resolve(process.env.OVERLAY_PATCH_DIR.trim())
  : resolve(overlayRoot, 'patches');
const patchSeriesFile = resolve(patchDir, 'series');
const manifestPath = resolve(overlayRoot, '.overlay-injected.json');
// 派生状态输出目录：默认仓根；测试/沙箱可经 OVERLAY_STATE_OUT 重定向。
// 背景（2026-10-28）：inject-absent-tree 测试以临时树作 OVERLAY_UPSTREAM_ROOT 跑真实 inject，
// 而派生 config 按脚本位置写到仓根，把 /tmp/standalone-cockpit-* 烙进 vite.config.overlay.mts，
// 令随后 build:full 的产物写进已删除的临时树。重定向后测试不再污染检出。
const stateOutDir = process.env.OVERLAY_STATE_OUT?.trim()
  ? resolve(process.env.OVERLAY_STATE_OUT.trim())
  : overlayRoot;
// 清单随派生状态一起重定向（两者同源：注入态指纹与派生 config 必须落同一棵树）
const stateManifestPath = resolve(stateOutDir, '.overlay-injected.json');

const mode = process.argv.includes('--clean') ? 'clean' : 'inject';

// 2026-10-14 全量回归轮防复发闸（当日 P0 根因封堵）：clean 是运行树手术（反向补丁、
// 移除 src/custom 链接），在 live server（8647 ts-node）运行中执行会留下「进程内旧模块
// 缓存 + 树已变」的分裂态；若并行操作还重写了其 SQLite 库文件，进程内 schema 缓存会被
// 永久污染（2026-10-13 夜实测：malformed database schema 每秒报错 8k+ 条、登录 500，
// 次日回归轮方定位修复）。clean 前探测 8647 监听：在听即拒绝退出；确需带服清理，
// 显式设 OVERLAY_ALLOW_LIVE_CLEAN=1 豁免并自担重启换装责任。
function liveStudioServerListening() {
  if (process.env.OVERLAY_ALLOW_LIVE_CLEAN === '1') return false;
  try {
    const out = execSync(
      'node -e "const n=require(\'node:net\');const s=n.connect(8647,\'127.0.0.1\');s.on(\'connect\',()=>{console.log(\'UP\');s.destroy();process.exit(0)});s.on(\'error\',()=>process.exit(1));setTimeout(()=>process.exit(1),1200)"',
      { stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 },
    ).toString();
    return out.includes('UP');
  } catch {
    return false;
  }
}
if (mode === 'clean' && liveStudioServerListening()) {
  console.error('[clean] 拒绝执行：检测到 8647 端口有 AIStudio server 在运行。');
  console.error('[clean] 带服 clean 会造成运行进程与树状态分裂（模块缓存/库句柄悬空），');
  console.error('[clean] 2026-10-13 夜间曾因此触发 server SQLite schema 缓存污染（登录 500）。');
  console.error('[clean] 请先停服再 clean；确需带服清理请设 OVERLAY_ALLOW_LIVE_CLEAN=1。');
  process.exit(1);
}

function git(args, cwd, input) {
  return execSync(`git ${args}`, {
    cwd,
    stdio: input === undefined ? ['ignore', 'pipe', 'pipe'] : ['pipe', 'pipe', 'pipe'],
    ...(input === undefined ? {} : { input }),
  }).toString();
}

// ── vendor 模式 git 适配（AIStudio 单仓整合轮;ensure-injected.mjs 复用）──
// vendor/<tree> 是外仓（overlayRoot 所在 git 仓/worktree）跟踪的普通目录,不能带
// 自身 .git（嵌套 .git 会让外仓记成 gitlink,文件不可跟踪）。因此 apply/status/
// checkout 经外仓执行:--directory=<rel> 把补丁的树内相对路径落到 vendor/<tree>/
// 下;status 行剥掉 <rel>/ 前缀后与补丁路径同构,dirty-check/豁免逻辑零改动兼容。
// 自持 .git 的树（外置 upstream/,env 指定态）保持原行为,双模并存。
export function treeGitCtx(treeRoot) {
  if (existsSync(resolve(treeRoot, '.git'))) {
    return { gitCwd: treeRoot, dirFlag: '', relPrefix: '' };
  }
  const rel = relative(overlayRoot, treeRoot);
  if (!rel || rel.startsWith('..')) {
    // 树不在本仓内（env 指到裸目录）:git apply 仓外可用,status 不可用（调用方容错）。
    return { gitCwd: treeRoot, dirFlag: '', relPrefix: '' };
  }
  return { gitCwd: overlayRoot, dirFlag: ` --directory=${rel}`, relPrefix: `${rel}/` };
}

/** 在目标树上 git apply 补丁（repo/vendor 双模）。extra 透传（如 ' --reverse'）。 */
export function applyPatchAtRoot(patchPath, treeRoot, extra = '') {
  const c = treeGitCtx(treeRoot);
  git(`apply --whitespace=nowarn${win32WsFlag()}${c.dirFlag}${extra} "${patchPath}"`, c.gitCwd);
}

/** 在目标树上 git apply 补丁文本（--check 干跑链用；repo/vendor 双模）。 */
function applyPatchTextAtRoot(patchText, treeRoot, extra = '') {
  const c = treeGitCtx(treeRoot);
  git(`apply --whitespace=nowarn${win32WsFlag()}${c.dirFlag}${extra} -`, c.gitCwd, patchText);
}

/** 目标树 status --porcelain（树内相对路径行）;vendor 模式经外仓 pathspec+剥前缀。失败返回 ''。 */
export function treeStatus(treeRoot) {
  const c = treeGitCtx(treeRoot);
  try {
    const raw = c.relPrefix
      ? git(`status --porcelain -- "${c.relPrefix}"`, c.gitCwd)
      : git('status --porcelain', treeRoot);
    return raw.split('\n').map((l) => l.replace(c.relPrefix, '')).join('\n');
  } catch {
    return '';
  }
}

// 生成的 TS config 里嵌入路径的字符串字面量:JSON.stringify 保证 Windows 反斜杠
// 被正确转义。裸 '${path}' 插值下 C:\repo 会被解析成 \r 回车/未知转义吞反斜杠,
// 生成的 vite.config.overlay.mts 路径损坏,dev/build 全链在配置加载即崩。
export const js = (p) => JSON.stringify(p);

// Windows:Git for Windows 默认 core.autocrlf=true 时工作树为 CRLF 而 patch 上下文
// 为 LF,首个内容 patch 即 does not apply。--ignore-whitespace 仅在 win32 启用,
// POSIX 保持严格匹配、不放松现有门禁。（platform/inject/executor.mjs 复用——
// git apply 预检/应用必须与 inject.mjs 主链同一容差口径。）
export const win32WsFlag = () => (process.platform === 'win32' ? ' --ignore-whitespace' : '');

function readSeries() {
  if (!existsSync(patchSeriesFile)) return [];
  const raw = readFileSync(patchSeriesFile, 'utf8');
  return raw
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));
}

// hermes-agent 特有的路径前缀 → patch 路由到 hermes-agent,其余落 hermes-studio。
// apply/clean/ensure-injected 三方共用(此前三处内联重复,2026-09-23 收敛为单一
// 事实源:本清单 + isHermesAgentPatchPath 谓词,ensure-injected.mjs import 复用)。
//   - hermes_cli/ plugins/ agent/ apps/ assets/ acp_:基础路由(patch 117-118 起)
//   - gateway/ tests/gateway/ tests/hermes_cli/:见 patch 250/273
//   - optional-mcps/ optional-skills/:基础运行时目录清单。optional-skills 仍活跃;
//     optional-mcps 自 2026-12-09 起 0 在册补丁（375/396 随上游删目录退役），前缀保留
//     防历史/归档补丁误路由 studio。tests/ 其余子树属于 hermes-studio,禁止整段路由。
//   - tools/ tests/tools/ tests/agent/:hermes-agent 工具面与对应测试(patch 395/406 起,
//     395 靠首段 agent/ 前缀侥幸路由；406 首段 tools/ 路由到 studio 报
//     "No such file or directory"后显式补齐)。
// 注意：scripts/aipay/aipay-agent-sync.sh 的 AGENT_PREFIXES 是本清单的 shell 镜像
// (安装树部署用),改这里必须同步它——2a02847 补齐 tools//tests/tools//tests/agent/ 时
// 漏了 shell 副本,tools/ 开头的 patch 被静默跳过(候选 0 exit 0 无告警)。
export const HERMES_AGENT_PATCH_PREFIXES = [
  'hermes_cli/', 'plugins/', 'agent/', 'apps/', 'assets/', 'acp_',
  'gateway/', 'tests/gateway/', 'tests/hermes_cli/',
  // persistence/（v0.23.3 起，patch 485/755）：上游 state 层大重构把根层 hermes_state_*.py 族
  // 合并进 persistence/ 包；485 前缀链/755 readpool 锚已迁入，不扩则误路由 studio 硬死。
  'persistence/',
  'optional-mcps/', 'optional-skills/',
  'tools/', 'tests/tools/', 'tests/agent/',
  // hermes-agent 仓库根层的 hermes_state_*.py 族(patch 485 起):studio 无此文件,
  // 误路由 studio 会因 "No such file" 硬失败阻断整个 inject。
  'hermes_state',
  // 根层 model_tools.py(patch 593 起):同上——593 曾被误路由到 studio,下次 inject
  // 在 "No such file" 上硬死(长会话治理轮发现的拦路雷,此处根治;shell 镜像同步改)。
  'model_tools.py',
  // 根层 toolsets.py(patch 611 起):同上——obs_recall 进 _HERMES_CORE_TOOLS 的补丁
  // 宿主在 hermes-agent 根层,误路由 studio 同样硬死(SoL-Pi 效能轮)。
  'toolsets.py',
  // tests/ 根层 home_io_guard.py(patch 620 起):agent 测试文件在 tests/ 根层(非
  // tests/agent/),首段 tests/ 落 studio 桶"No such file"硬死——run19 根治件 620
  // 首次触发;文件级条目先例同 model_tools.py/toolsets.py。
  'tests/home_io_guard.py',
  // approval/ 顶层包与 tests/approval/（v0.23.6 起，patch 490/633/763/806 改道落位）:
  // 上游把 tools/approval*.py 族正身迁入 approval/ 包并 shim 化旧路径,不扩则这些
  // 补丁误路由 studio 硬死并连带整 lane 回滚（2026-12-02 换血轮实录:490 误路由
  // 触发 studio lane 回滚 259 文件）。先例同 persistence/（v0.23.3）。
  'approval/', 'tests/approval/',
  // 根层 completion_contract.py（v0.23.6 新增,patch 741 起）:同上——741 首段误路由
  // studio 后被 studio lane 失败连带阻塞,其 kanban.py receipt/workspace 插入从未
  // 落地,下游 775 断锚（2026-12-02 换血轮实录）。文件级条目先例同 model_tools.py。
  'completion_contract.py',
];

/** patch 目标路径(---/+++ 后的首段)是否路由到 hermes-agent。 */
export function isHermesAgentPatchPath(targetPath) {
  return HERMES_AGENT_PATCH_PREFIXES.some((p) => targetPath.startsWith(p));
}

// 由 patch 文本首个 ---/+++ 目标路径判定路由目标根目录。
// 解析规则单一事实源=planner.routePatchTarget（P1 Task 5 起：本函数只做树名→
// 绝对根映射，头解析/前缀判定全部委托 planner，无双源漂移）。
export function resolvePatchTargetRoot(patchText) {
  return routePatchTarget(patchText) === 'hermes-agent' ? hermesAgentRoot : hermesStudioRoot;
}

// ── 平台注入核心接线层（P1 Task 5）─────────────────────────────────────────
// ensure-injected.mjs 复用的路径/计划/基线事实源（env seam 感知与 inject 一致）。
export const overlayRoots = {
  upstream: upstreamRoot,
  hermesStudio: hermesStudioRoot,
  hermesAgent: hermesAgentRoot,
  zcode: zcodeRoot,
};
export const statePaths = { stateOut: stateOutDir, manifest: stateManifestPath };
/** 补丁目录/series 路径（OVERLAY_PATCH_DIR/OVERLAY_ZCODE_PATCH_DIR seam 感知，ensure 复用）。 */
export const patchPaths = { patchDir, patchSeriesFile, zcodePatchDir, zcodeSeriesFile };

/** 当前 series/patchDir 下的完整注入计划（hermes+zcode 双通道，planner 产）。 */
export function buildOverlayPlan() {
  const seriesText = existsSync(patchSeriesFile) ? readFileSync(patchSeriesFile, 'utf8') : '';
  const zcodeText = existsSync(zcodeSeriesFile) ? readFileSync(zcodeSeriesFile, 'utf8') : '';
  return buildPlan(seriesText, zcodeText, { hermes: patchDir, zcode: zcodePatchDir });
}

/**
 * 三树基线 treeOid：vendor 模式=外仓 HEAD 下该路径的树对象；自持 .git=HEAD^{tree}；
 * 树缺席/无 git=null（未观测，不参与增量基线比对——planner/manifest 口径）。
 */
export function captureTreeOids() {
  const oid = (root) => {
    if (!existsSync(root)) return null;
    const c = treeGitCtx(root);
    try {
      if (c.relPrefix) {
        return git(`rev-parse HEAD^{tree}:${c.relPrefix.replace(/\/$/, '')}`, c.gitCwd).trim() || null;
      }
      return git('rev-parse HEAD^{tree}', c.gitCwd).trim() || null;
    } catch {
      return null;
    }
  };
  return {
    'hermes-studio': oid(hermesStudioRoot),
    'hermes-agent': oid(hermesAgentRoot),
    zcode: oid(zcodeRoot),
  };
}

/** deploy-agent-runtime 子进程执行：退出码→状态（0=complete、2=partial、1/other=failed）。 */
export function runDeployAgentRuntime(args = []) {
  // 该脚本 2026-12-04 起以 exitCode 自然退出（挂账 N38-4 根治），这里不需要 --single-threaded；
  // 这里没有超时，脚本若退回 process.exit()，高负载下的退出挂死会让 inject 停摆。
  const r = spawnSync('node', [resolve(overlayRoot, 'scripts/deploy-agent-runtime.mjs'), ...args], {
    cwd: overlayRoot,
    stdio: 'inherit',
  });
  if (r.status === 0) return { status: 'complete' };
  if (r.status === 2) return { status: 'partial', detail: 'kept/conflict（保留目标或差异未收口）' };
  return { status: 'failed', detail: `exit=${r.status ?? 'signal'}` };
}

// 目标树缺席判定（standalone/partial checkout 语义，2026-10-27 起行为保持：
// agent 树以 hermes_cli/pyproject.toml 双锚判定在位；zcode 以目录在位；studio 必需）
function absentTreeCheck(target) {
  if (target === 'hermes-agent') {
    return !existsSync(resolve(hermesAgentRoot, 'hermes_cli'))
      && !existsSync(resolve(hermesAgentRoot, 'pyproject.toml'));
  }
  if (target === 'zcode') return !existsSync(zcodeRoot);
  return !existsSync(hermesStudioRoot);
}

function reversePatches(patches) {  for (const p of [...patches].reverse()) {
    const patchPath = resolve(patchDir, p);
    if (!existsSync(patchPath)) {
      console.warn(`[clean] WARN: patch 文件不存在,跳过: ${p}`);
      continue;
    }
    // 判断 patch 目标：hermes-agent 还是 hermes-studio（规则单一事实源见 resolvePatchTargetRoot）
    let targetRoot = hermesStudioRoot;
    try {
      const patchText = readFileSync(patchPath, 'utf8');
      targetRoot = resolvePatchTargetRoot(patchText);
    } catch { /* 读取失败时使用默认 hermesStudioRoot */ }
    try {
      applyPatchAtRoot(patchPath, targetRoot, ' --reverse');
      console.log(`[clean] reversed patch: ${p} (from ${targetRoot === hermesAgentRoot ? 'hermes-agent' : 'hermes-studio'})`);
    } catch {
      // hermes-agent patch 反向失败时容错跳过
      if (targetRoot === hermesAgentRoot) {
        console.warn(`[clean] WARN: hermes-agent patch 反向失败,跳过: ${p}`);
        continue;
      }
      // 反向失败不中断：untracked patch 产物清理必须执行（否则 inject 死循环），
      // tracked 残留由随后的 git checkout / restore 步兜底。
      console.warn(`[clean] WARN: patch 反向失败,继续 untracked 清理: ${p}`);
    }
  }
}

// ── zcode patch 管线(目录路由,全部进 upstream/zcode;容错语义同 hermes-agent) ──

function readZcodeSeries() {
  if (!existsSync(zcodeSeriesFile)) return [];
  return readFileSync(zcodeSeriesFile, 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));
}

/** 解析 zcode patch 文本里的新增文件(clean 时 git apply -R 不删新文件,须手动清)。 */
function zcodePatchNewFiles(patchText) {
  const files = [];
  const lines = patchText.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^diff --git a\/(.+) b\/(.+)$/);
    if (m && /^new file mode/.test(lines[i + 1] ?? '')) files.push(m[2]);
  }
  return files;
}

function reverseZcodePatches(patches) {
  if (!existsSync(zcodeRoot)) return;
  for (const p of [...patches].reverse()) {
    const patchPath = resolve(zcodePatchDir, p);
    if (!existsSync(patchPath)) {
      console.warn(`[clean] WARN: zcode patch 文件不存在,跳过: ${p}`);
      continue;
    }
    try {
      applyPatchAtRoot(patchPath, zcodeRoot, ' --reverse');
      console.log(`[clean] reversed zcode patch: ${p} (from zcode)`);
    } catch {
      console.warn(`[clean] WARN: zcode patch 反向失败,跳过: ${p}`);
    }
  }
  // 删除 patch 新增的 untracked 文件(zcode 树内)
  for (const p of patches) {
    const patchPath = resolve(zcodePatchDir, p);
    if (!existsSync(patchPath)) continue;
    for (const f of zcodePatchNewFiles(readFileSync(patchPath, 'utf8'))) {
      const abs = resolve(zcodeRoot, f);
      try {
        if (existsSync(abs) && !lstatSync(abs).isSymbolicLink()) {
          unlinkSync(abs);
          console.log(`[clean] removed zcode patch-added file: ${f}`);
        }
      } catch { /* 已删或权限问题,跳过 */ }
    }
  }
}

export function generateOverlayViteConfig() {
  // 生成完整派生 config:把 @ 指向 upstream src,@/custom 指向 overlay custom,
  // 入口重定向到 overlay client shim(复制上游 main.ts 启动序列 + A 类 bootstrap)。
  const upstreamViteConfig = resolve(hermesStudioRoot, 'vite.config.ts');
  const upstreamClientSrc = resolve(hermesStudioRoot, 'packages/client/src');
  const upstreamClientRoot = resolve(hermesStudioRoot, 'packages/client');
  const upstreamDistClient = resolve(hermesStudioRoot, 'dist/client');
  const overlayClientEntry = resolve(overlayRoot, 'registries/client/entry.mts');
  const overlayCustomClient = resolve(overlayRoot, 'custom/client');
  const overlayRegistries = resolve(overlayRoot, 'registries');
  const cfg = `// 派生构建配置(inject 生成,已 gitignore)。勿手改,改 inject.mjs。
import { defineConfig, mergeConfig } from 'vite';
import { resolve } from 'path';
import vue from '@vitejs/plugin-vue';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import upstream from ${js(upstreamViteConfig)};

// 裸包名钉单一实例用的根（alias 行引用；此前模板只用法不定义——生成的配置
// 一加载即 ReferenceError: hermesStudioRoot is not defined，dev/build 全断）。
const hermesStudioRoot = ${js(hermesStudioRoot)};

const upstreamCfg =
  typeof upstream === 'function'
    ? upstream({ command: 'serve', mode: 'development' })
    : upstream;

// 环境级根治(B3)：compiler-sfc 解析 <script setup> 导入类型(defineProps<NodeProps<..>> 等)
// 时默认取 ts.sys;本仓 typescript 是 7.x 预览版,compiler-sfc 3.5.x 的 ts.sys 自动探测在其
// 模块结构下失效 → 抛 "No fs option ... non-Node environment",全量构建在 WorkflowAgentNode
// 处断裂。此处显式注入 node:fs 适配器替代 ts.sys 自动探测,一次性覆盖全仓导入类型 defineProps。
// (上游 vite.config 的 vue() 为裸调用无选项,故原位替换不丢配置;若上游日后加选项需同步合并。)
// fileExists 须用 isFile() 语义(2026-11-21 修复)：existsSync 对目录也返回 true，compiler-sfc
// resolveExt 探 "export * from './types'" 这类星号再导出时把目录(dist/types/)当文件命中，
// readFile EISDIR 被吞→类型 scope 为空→defineProps<EdgeProps> 报 Unresolvable；TS
// ModuleResolutionHost 契约本就要求 fileExists 对目录 false。
const sfcFs = {
  fileExists: (f) => { try { return statSync(f).isFile(); } catch { return false; } },
  readFile: (f) => { try { return readFileSync(f, 'utf8'); } catch { return undefined; } },
  realpath: (f) => { try { return realpathSync(f); } catch { return f; } },
};
const withVueFs = (cfg) => ({
  ...cfg,
  plugins: (cfg.plugins ?? []).map((p) =>
    p && p.name === 'vite:vue' ? vue({ script: { fs: sfcFs } }) : p,
  ),
});

export default mergeConfig(
  withVueFs(upstreamCfg),
  defineConfig({
    // 关键:覆盖上游的相对 root/packages/client,改为绝对上游路径。
    // 上游 config 用相对路径,mergeConfig 后会被当作相对 overlay 解析(错)。
    root: ${js(upstreamClientRoot)},
    publicDir: resolve(${js(upstreamClientRoot)}, 'public'),
    resolve: {
      // 用数组形式 alias(保证顺序:更具体的前缀先匹配)。
      // Vite 对象形式 alias 不保证顺序;数组形式按声明顺序匹配,故 '@/custom' 必须在 '@' 前。
      alias: [
        // 双实例根治（run19 白屏实锤）：overlay/node_modules 是指向 .reg-clone 的
        // 符号链接（另一份依赖树）——entry/custom 解析到 .reg-clone 的 pinia/vue，
        // 上游组件解析到 hermes-studio 的，双实例 app.use(A)/useStore 查 B →
        // activePinia undefined → '._s' TypeError → 根组件空渲染白屏。裸包名钉到
        // 上游树单一实例（deep import 不受影响）。
        { find: new RegExp('^pinia$'), replacement: hermesStudioRoot + '/node_modules/pinia/dist/pinia.mjs' },
        { find: new RegExp('^vue$'), replacement: hermesStudioRoot + '/node_modules/vue/dist/vue.runtime.esm-bundler.js' },
        // 子路径钉单（run19 采集壳页实锤，双实例第二例）：regex 见 356-357 行，
        // 'vue/xxx' 子路径与 '@vue/runtime-core'（pinia/vue-router 内部依赖）不经锚定——
        // 两树并存期（node_modules 符号链接被 npm 拆成实体目录的窗口）解析出双
        // runtime-core → useRoute() inject 落空 undefined → IaShell 'reading query'
        // TypeError 杀渲染树=主区域纯黑空骨架（采集帧 29.3K 同像素壳页族）。
        // vue-router 同钉（双 router 实例同症）。
        { find: new RegExp('^@vue/runtime-core$'), replacement: hermesStudioRoot + '/node_modules/@vue/runtime-core/dist/runtime-core.esm-bundler.js' },
        { find: new RegExp('^vue-router$'), replacement: hermesStudioRoot + '/node_modules/vue-router/dist/vue-router.mjs' },
        // /src/main.ts(index.html 的入口)→ overlay entry shim(复制上游 main.ts 启动序列 + A 类注册)。
        // 用字符串精确匹配 index.html 里的 /src/main.ts,使 Vite 以 index.html 为入口、
        // 但把 main 重定向到 overlay shim(保留 HTML 处理,生成 index.html)。
        // (字符串 find 做精确匹配;正则在模板插值里转义易错,故不用 RegExp。)
        { find: '/src/main.ts', replacement: ${js(overlayClientEntry)} },
        { find: '@/custom', replacement: ${js(overlayCustomClient)} },
        { find: '@custom', replacement: ${js(overlayCustomClient)} },
        { find: '@registries', replacement: ${js(overlayRegistries)} },
        // @ 兜底指向上游 client src(@/api、@/views、@/components 等解析到上游)
        { find: '@', replacement: ${js(upstreamClientSrc)} },
      ],
    },
    // outDir 必须显式覆盖为上游 dist/client 的绝对路径——上游 config 用相对
    // '../../dist/client',mergeConfig 后会相对 overlay 解析(错)。desktop 构建读此目录。
    // input 显式指向上游 index.html:覆盖 root 后,Vite 默认从 <root>/index.html 发现入口
    // 可能失效,显式 input 保证 HTML 被处理、生成 dist/client/index.html。
    build: {
      outDir: ${js(upstreamDistClient)},
      rollupOptions: {
        input: resolve(${js(upstreamClientRoot)}, 'index.html'),
        output: {
          // run19 采集壳页终因（vite8/rolldown 1.0.2 + echarts 6）：懒加载 chunk 引用
          // echarts/zrender 模块初始化器（init_Component 族裸调用）时 rolldown 分 chunk
          // 系统性漏补 import——TasksView/RunTraceOverview 等每个 echarts 消费 chunk 逐个
          // 中招（advancedChunks 归组只治一个换一个，实测 TasksView 修好 RunTraceOverview
          // 又炸）。inlineDynamicImports 全并单 chunk 消灭跨 chunk 面（SIM 内网环境，
          // 体积换稳定；实测 assets/js 收敛为单文件，board 页完整渲染 361K 真帧）。
          inlineDynamicImports: true,
        },
      },
    },
    server: {
      // fs.allow 显式双根（V4 轮实锤）：root 指到 upstream 后 vite 默认
      // searchForWorkspaceRoot 只放行 upstream 树——alias 解析出的 overlay
      // /@fs 模块（entry shim/custom 全部 A 类资产）被 403，A 类注册链路死，
      // 应用以上游裸模式启动（ia2 路由缺失 → #/app 命中 catch-all 重定向环）。
      // 显式放行 overlay 根 + upstream 根 + workspace 外层（node_modules 归属）。
      fs: {
        allow: [
          ${js(overlayRoot)},
          ${js(upstreamRoot)},
          ${js(resolve(upstreamRoot, 'hermes-studio'))},
        ],
      },
      proxy: {
        // G3 威胁面收口：vite dev 代理默认不带 X-Forwarded-For，经代理的 LAN 请求与
        // 本机直连在后端字节级不可区分，gateway-credentials 的回环闸会被本机代理放大。
        // 这里给上游代理键补 xfwd（mergeConfig 深合并，保留上游 target/configure）：
        // 代理如实转发客户端 IP，后端 routes.ts 的 XFF 闸即可拒绝非回环来源。
        '/api': { xfwd: true },
        '/v1': { xfwd: true },
        '/health': { xfwd: true },
        '/upload': { xfwd: true },
        '/socket.io': { xfwd: true },
        '/agent-health': {
          target: 'http://127.0.0.1:8650',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\\/agent-health/, '/health'),
          // hermes-agent v0.18.0 的 /health/detailed 需要 API_SERVER_KEY 认证。
          // 运行时从 ~/.hermes/.env 读取 key（gateway 启动也读同一文件），注入 Authorization header。
          configure: (proxy) => {
            let key = process.env.API_SERVER_KEY || ''
            if (!key) {
              try {
                const fs = require('fs')
                const envPath = require('path').join(require('os').homedir(), '.hermes', '.env')
                const m = fs.readFileSync(envPath, 'utf8').match(/^API_SERVER_KEY=(.+)$/m)
                if (m) key = m[1].trim()
              } catch { /* .env 不存在或读失败，忽略 */ }
            }
            proxy.on('proxyReq', (proxyReq) => {
              if (key) proxyReq.setHeader('Authorization', \`Bearer \${key}\`)
            })
          },
        },
      },
    },
  })
);
`;
  mkdirSync(stateOutDir, { recursive: true });
  writeFileSync(resolve(stateOutDir, 'vite.config.overlay.mts'), cfg);
  console.log(`[inject] generated ${resolve(stateOutDir, 'vite.config.overlay.mts')} (@/@custom/@registries alias + entry input)`);
}

// vendor 模式下 worktree 检出的 vendor/hermes-studio/node_modules 不存在(产物
// 不入库,worktree 也不该各装一份 1.9G)——定位主检出(git-common-dir 之父)的
// vendor node_modules 作共享目标;全新克隆连主检出也没有,保持告警(README:npm ci)。
function mainCheckoutVendorNodeModules() {
  try {
    const commonDir = execSync('git rev-parse --path-format=absolute --git-common-dir', {
      cwd: overlayRoot, stdio: ['ignore', 'pipe', 'ignore'],
    }).toString().trim();
    const cand = resolve(commonDir, '..', 'vendor', 'hermes-studio', 'node_modules');
    return existsSync(cand) ? cand : null;
  } catch {
    return null;
  }
}

/** 确保仓根 node_modules 软链到位（ensure-injected 复用：全新克隆 npm install 后补链）。 */
export function ensureNodeModulesSymlink() {
  // overlay 自身无依赖;构建/开发需解析到上游 node_modules(vite/vue/matrix-js-sdk 等)。
  // 建符号链接 overlay/node_modules → 上游(或 vendor)hermes-studio/node_modules。
  let nmTarget = upstreamNodeModules;
  if (!existsSync(nmTarget)) {
    const shared = mainCheckoutVendorNodeModules();
    if (shared) {
      try {
        symlinkSync(shared, upstreamNodeModules, 'junction');
        console.log('[inject] linked vendor/hermes-studio/node_modules → 主检出共享实例(worktree 检出)');
        nmTarget = upstreamNodeModules;
      } catch { /* 链接失败回落告警 */ }
    }
  }
  if (!existsSync(nmTarget)) {
    console.warn('[inject] WARN: 上游 node_modules 不存在,先在 vendor/hermes-studio 跑 npm ci(或上游 npm install)');
    return;
  }
  let need = true;
  try {
    if (lstatSync(overlayNodeModules).isSymbolicLink()) need = false;
  } catch {
    /* not present */
  }
  if (need) {
    try {
      // 'junction' 仅在 Windows 生效(目录联接,无需管理员/开发者模式即可建);
      // POSIX 下 type 参数被忽略,行为与原 symlink 完全一致。
      symlinkSync(upstreamNodeModules, overlayNodeModules, 'junction');
      console.log('[inject] linked overlay/node_modules → upstream/hermes-studio/node_modules');
    } catch (e) {
      // 失败必须可见:用户先在 overlay 跑过 npm install 时会留下真实(空)
      // node_modules/ 目录,旧的 existsSync 门会静默吞掉此告警,后续
      // dev/build/test 全部报 'vite 不是内部或外部命令',极难定位。
      console.warn('[inject] WARN: 无法创建 node_modules 链接:', e.message);
      if (!existsSync(overlayNodeModules)) {
        console.warn(`[inject]   Windows 手动兜底: mklink /J "${overlayNodeModules}" "${upstreamNodeModules}"`);
      }
    }
  }
}

function ensureServerCustomSymlink() {
  // server 代码用相对路径 import '../custom/...'(如 controllers/auth.ts → custom/matrix/admin-service)。
  // tsc/esbuild 无法经 vite alias 重定向相对路径,故把 overlay/custom/server 链接到
  // 上游 packages/server/src/custom。clean 时移除链接(还原上游)。
  const isOursSymlink = () => {
    try {
      if (!lstatSync(upstreamServerCustom).isSymbolicLink()) return false
      // 2026-10-19：符号链接存在不等于链到当前 overlay——并行 worktree 会留下
      // 指向旧树的链接（实测 serve-main），构建会静默编旧 custom 代码。
      return realpathSync(upstreamServerCustom) === realpathSync(overlayServerCustom)
    } catch {
      return false
    }
  };
  if (mode === 'inject') {
    if (isOursSymlink()) return; // 已链接且目标正确
    try {
      // junction 同上:Windows 免特权目录链接。
      try { if (lstatSync(upstreamServerCustom).isSymbolicLink()) unlinkSync(upstreamServerCustom) } catch { /* absent */ }
      symlinkSync(overlayServerCustom, upstreamServerCustom, 'junction');
      console.log('[inject] linked upstream/.../server/src/custom → overlay/custom/server');
    } catch (e) {
      console.warn('[inject] WARN: 无法创建 server custom 链接:', e.message);
      if (!existsSync(upstreamServerCustom)) {
        console.warn(`[inject]   Windows 手动兜底: mklink /J "${upstreamServerCustom}" "${overlayServerCustom}"`);
      }
    }
  } else {
    // clean: 移除我们创建的链接(仅当它是符号链接时)
    if (isOursSymlink()) {
      try {
        unlinkSync(upstreamServerCustom);
        console.log('[clean] removed server/src/custom symlink');
      } catch (e) {
        console.warn('[clean] WARN: 无法移除 server custom 符号链接:', e.message);
      }
    }
  }
}

// patch 会 touch 的文件集合（修改 + 新增），模块级缓存供 restore/precheck 共用。
let _patchTargetsCache = null;
function patchFileSets() {
  if (_patchTargetsCache) return _patchTargetsCache;
  const patchTargets = new Set();
  const patchNewFiles = new Set(); // patch 新增的 untracked 文件（--- /dev/null +++ b/path）
  for (const p of readSeries()) {
    try {
      const patchText = readFileSync(resolve(patchDir, p), 'utf8');
      const lines = patchText.split('\n');
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const m = line.match(/^(?:\+\+\+|---) b\/(.+)$/);
        if (m) patchTargets.add(m[1]);
        // 新文件：--- /dev/null 后跟 +++ b/path
        if (line.startsWith('--- /dev/null') && i + 1 < lines.length) {
          const m2 = lines[i + 1].match(/^\+\+\+ b\/(.+)$/);
          if (m2) patchNewFiles.add(m2[1]);
        }
      }
    } catch { /* patch 文件读取失败,跳过 */ }
  }
  _patchTargetsCache = { patchTargets, patchNewFiles };
  return _patchTargetsCache;
}

function restoreNonPatchArtifacts(label) {
  // 还原所有"非 patch 目标"的 build 产物(如 docs/openapi.json)到 HEAD。
  // 这些不是我们的 patch,留着会挡住 inject 的 dirty-check。
  // vendor 模式:status/checkout 经外仓执行(路径加 relPrefix 前缀),语义同。
  const { patchTargets } = patchFileSets();
  const c = treeGitCtx(hermesStudioRoot);
  // 注意:不能用 .trim() 再 split——porcelain 未暂存行前缀是 " M"(首空格),
  // 整体 trim 会吃掉第一行的前导空格,导致 startsWith(' M') 失配、
  // 首个脏文件(如 build 产物 docs/openapi.json)漏还原,inject 随后被自己的
  // dirty-check 挡住。只按行拆分并去掉行尾换行,保留行首状态位。
  treeStatus(hermesStudioRoot)
    .split('\n')
    .map((l) => l.replace(/\r$/, ''))
    .filter(Boolean)
    .forEach((line) => {
      const f = line.slice(3).trim();
      if (!patchTargets.has(f) && line.startsWith(' M')) {
        try {
          execSync(`git checkout -- "${c.relPrefix}${f}"`, { cwd: c.gitCwd, stdio: 'ignore' });
          console.log(`[${label}] restored build artifact (non-patch): ${f}`);
        } catch { /* 可能是 untracked 或已删,跳过 */ }
      }
    });
}

function restorePatchTouchedResidue(label) {
  // clean 兜底步（2026-10-26 走查挂账清偿）：反放是逐补丁 fail-soft（WARN 继续），
  // 半注入态（如手工重置过个别 vendor 文件后再 clean）会让 locale 等共享文件的
  // 反放上下文失配 → 级联反放失败 → patch 触碰面 tracked 残留挡死后续 inject。
  // clean 的契约是「vendor 回到 HEAD」：对 series 触碰面内仍 " M" 的 tracked 文件
  // git checkout 兜底还原（hermes-studio/hermes-agent 双树）。非触碰面的本地改动
  // 不动——那类留给 inject 的 dirty-check 报告，不在此静默吞掉。
  const { patchTargets } = patchFileSets();
  for (const treeRoot of [hermesStudioRoot, hermesAgentRoot]) {
    const c = treeGitCtx(treeRoot);
    treeStatus(treeRoot)
      .split('\n')
      .map((l) => l.replace(/\r$/, ''))
      .filter(Boolean)
      .forEach((line) => {
        const f = line.slice(3).trim();
        if (patchTargets.has(f) && line.startsWith(' M')) {
          try {
            execSync(`git checkout -- "${c.relPrefix}${f}"`, { cwd: c.gitCwd, stdio: 'ignore' });
            console.log(`[${label}] restored patch-touched residue: ${f}`);
          } catch { /* 可能是 untracked 或已删,跳过 */ }
        }
      });
  }
}

function main() {
  if (!existsSync(hermesStudioRoot)) {
    console.error(`[inject] 上游目录不存在: ${hermesStudioRoot}`);
    process.exit(1);
  }

  if (mode === 'inject') {
    // ── 平台核心前置（P1 Task 5）：先读 manifest、算严格增量——
    //    v2 noop/tail 路径=树处于 manifest 管理态（注入产物是预期工作态），
    //    脏树门跳过；无清单/v1 才走「全量注入须净树」门。拒绝即退出指引 clean。
    const baseline = { upstreamRoot, treeOids: captureTreeOids() };
    const planItems = buildOverlayPlan();
    const plan = { baseline, items: planItems };
    let items = planItems;
    let baseManifest = null;
    let managedTree = false;
    const existingManifest = (() => {
      try {
        return readManifestFile(stateManifestPath);
      } catch (e) {
        console.error(`[inject] ${e.message}`);
        process.exit(1);
      }
    })();
    if (existingManifest) {
      if (!isV2Manifest(existingManifest)) {
        // v1：不可自动收养为 v2。已注入脏树形态将被下方脏树门拦截；能过门=树净，
        // v1 属陈旧残留——按全量注入处理，成功后由 v2 取代。
        console.warn('[inject] 检测到 v1 manifest（仅名字数组，无逐项状态）——不作为增量基线；本次全量注入后以 v2 取代。');
      } else {
        try {
          const inc = planIncrement(existingManifest, plan);
          if (inc.kind === 'noop') {
            // noop 哨兵（N33-1/N34-9）：清单说 applied 还不够——补丁改过的已跟踪文件必须
            // 真的还在工作树状态里。毒化形态（外部还原后清单残留，含「只还原已跟踪、
            // 新增文件残留」的半还原态）在此现形，不再静默跳过。
            const sentinel = sentinelReport(existingManifest, planItems, {
              'hermes-studio': hermesStudioRoot,
              'hermes-agent': hermesAgentRoot,
              zcode: zcodeRoot,
            });
            if (sentinel.verdict === 'reverted') {
              console.warn('[inject] noop 哨兵：清单残留（声明 applied 但各 lane 的已跟踪改动一个都不在，树已被外部还原，N33-1/N34-9）——废弃残留清单，全量重放恢复注入态。');
              const swept = sweepResidualAddedFiles(existingManifest, {
                'hermes-studio': hermesStudioRoot, 'hermes-agent': hermesAgentRoot, zcode: zcodeRoot,
              });
              if (swept.skipped > 0) {
                console.error(`[inject] 哨兵：残留的补丁新增文件有 ${swept.skipped} 处越出目标树或无法删除——清单不可信，拒绝自动重放。`);
                console.error('[inject] 请 npm run clean && npm run inject 全量重放。');
                process.exit(1);
              }
              if (swept.removed > 0) {
                console.warn(`[inject] 哨兵：清理残留的补丁新增文件 ${swept.removed} 个（git 还原不清理未跟踪文件，不清则重放失败）。`);
              }
              rmSync(stateManifestPath, { force: true });
              items = planItems;
              baseManifest = null;
              managedTree = false;
            } else if (sentinel.verdict === 'mixed') {
              console.error('[inject] noop 哨兵：混合态——部分补丁的已跟踪改动不在位（清单与树不一致且无法自动判定归属），拒绝 noop。');
              for (const line of describeSentinelLanes(sentinel)) console.error(`[inject]   ${line}`);
              console.error('[inject] 请 npm run clean && npm run inject 全量重放。');
              process.exit(1);
            } else {
              console.log('[inject] manifest v2 与 series 前缀精确一致（noop）：补丁面无事可做。');
              items = [];
              baseManifest = existingManifest;
              managedTree = true;
            }
          } else {
            console.log(`[inject] 尾部增量 ${inc.items.length} 条：${inc.items.map((i) => i.name).join(', ')}`);
            items = inc.items;
            baseManifest = existingManifest;
            managedTree = true;
          }
        } catch (e) {
          if (e instanceof IncrementRefusedError) {
            console.error(`[inject] ${e.message}`);
            process.exit(1);
          }
          throw e;
        }
      }
    }

    // 台账 #31:脏树校验前置——先探测,拒绝时零删除(旧序先删自身 symlink 再校验,
    // 校验失败会留下"半态":symlink 已删而 patch 未应用)。
    //    探测:porcelain 中排除自身残留(server/src/custom 符号链接、非 patch 产物),
    //    其余脏文件存在 → 报错退出,不做任何清理动作。
    //    P1 Task 5 起：v2 增量路径（managedTree）不过此门——注入产物是预期态。
    if (!managedTree) {
    const selfCustomResidual = (() => {
      try { return lstatSync(upstreamServerCustom).isSymbolicLink(); } catch { return false; }
    })();
    const precheckRaw = treeStatus(hermesStudioRoot).trim();
    const patches = readSeries();
    // 非 patch 产物(openapi.json 等)若有脏行:放行但显式预告回滚——"拒绝时零删除"
    // 对这类文件不成立,至少让用户在回滚发生前看见(2026-09-12 审查)。
    const artifactDirty = precheckRaw
      .split('\n')
      .filter((l) => l.trim())
      .filter((l) => l.includes('docs/openapi.json'));
    if (artifactDirty.length > 0) {
      console.warn('[inject] WARN: 非 patch 产物存在未提交修改,inject 将回滚(非 patch 目标不保留):');
      for (const l of artifactDirty) console.warn(`  ${l}`);
    }
    const precheck = precheckRaw
      .split('\n')
      .filter((l) => l.trim())
      .filter((l) => !(selfCustomResidual && l.trimEnd().endsWith('packages/server/src/custom')))
      .filter((l) => !l.includes('docs/openapi.json')) // restoreNonPatchArtifacts 管理的产物
      .filter((l) => {
        // patch 新增的 untracked 文件（?? 状态）在 clean 后仍可能存在（clean 不删
        // untracked patch 产物），这些文件属于 patch 自身产出，不应阻塞 inject。
        if (!l.startsWith('??')) return true;
        const f = l.slice(3).trim();
        if (patchFileSets().patchNewFiles.has(f)) return false;
        // 目录形 ??（git status 对全 untracked 目录折叠输出 "dir/"，V4 轮实锤：
        // 378 的 services/zcode/ 目录行不匹配文件级 patchNewFiles 致 inject 假死锁）——
        // 该目录下任一 patch 新增文件命中即豁免。
        if (f.endsWith('/')) {
          for (const nf of patchFileSets().patchNewFiles) if (nf.startsWith(f)) return false;
        }
        return true;
      })
      // .loop/ 是 loop 工程运行态（graph-events.db 等由运行中的 server 持有句柄，
      // 非任何 patch 的产物）：app 在跑时每次 inject 都会出现，豁免之。
      // 与 docs/openapi.json 的"回滚管理"不同——这是活运行态，只能放行不能动。
      .filter((l) => !(l.startsWith('??') && l.slice(3).trim().startsWith('.loop/')))
      // node_modules：ensureNodeModulesSymlink 在目标树内自建的软链（借用上游依赖
      // 实例），非任何 patch 产物，不阻塞 inject（真实仓 .gitignore 已忽略；该豁免
      // 只保护无忽略规则的检出/夹具树）。
      .filter((l) => !(l.startsWith('??') && (l.slice(3).trim() === 'node_modules' || l.slice(3).trim().startsWith('node_modules/'))))
      .join('\n')
      .trim();
    if (precheck && patches.length > 0) {
      console.error('[inject] 上游工作树不干净,先运行 npm run clean:');
      console.error(precheck);
      // 已知漂移类（2026-10-07 根因定位）：README 开发流程在注入树上跑 npm install，
      // 会改写 package-lock（镜像源 resolved 条目）；clean 无法还原这两个文件
      // （lock 逐行 churn 逆放必败，10-02/09-29 stash 前例）。此时 clean 无效，
      // 直接给出对症命令，避免"跑了 clean 还是卡"的误导循环。
      const onlyInstallChurn = precheck.split('\n').every((l) =>
        /package(-lock)?\.json/.test(l) && !l.startsWith('??'));
      if (onlyInstallChurn) {
        console.error('[inject] 判定为 npm install 产物漂移（clean 无法还原）：');
        console.error('  git stash push -m "install-churn <date>" -- package.json package-lock.json  # 存档（仓库惯例）');
        console.error('  或确认无用后: git checkout -- package.json package-lock.json');
      }
      process.exit(1);
    }
    } // end 脏树门（!managedTree）
    // 0. 校验通过 → 清理 inject/build 自身可能遗留的产物(此时删除是安全的)。
    //    a) server/src/custom 符号链接(inject 建的)
    try {
      if (lstatSync(upstreamServerCustom).isSymbolicLink()) {
        unlinkSync(upstreamServerCustom);
        console.log('[inject] removed stale server/src/custom symlink (self-residual)');
      }
    } catch { /* 不存在,跳过 */ }
    //    b) 非 patch 目标的 build 产物
    restoreNonPatchArtifacts('inject');
    // 1b. Windows autocrlf 可见化:CRLF 检出下靠 --ignore-whitespace 容差套用,
    //     提前告知而非静默放松(根治 = git config core.autocrlf false 后重检出)。
    if (process.platform === 'win32') {
      try {
        const autocrlf = execSync('git config core.autocrlf', { cwd: hermesStudioRoot, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
        if (autocrlf === 'true') {
          console.warn('[inject] WARN: upstream core.autocrlf=true(CRLF 检出),已用 --ignore-whitespace 容差套 patch;');
          console.warn('[inject]   建议 git config core.autocrlf false 后重新检出,恢复严格上下文匹配');
        }
      } catch { /* 未配置则无虞 */ }
    }
    // 2b. 事务化应用（部署预检 → journal 备份 → git apply --check → 应用 →
    //     失败 lane 回滚 → manifest v2 原子写）
    const result = runInjection(
      { ...plan, items },
      {
        roots: { 'hermes-studio': hermesStudioRoot, 'hermes-agent': hermesAgentRoot, zcode: zcodeRoot },
        patchDirs: { hermes: patchDir, zcode: zcodePatchDir },
        stateOut: stateOutDir,
        baseManifest,
        absentTreeCheck,
        applyRuntimeDeploy: (phase) => runDeployAgentRuntime(phase === 'apply' ? ['--apply'] : []),
        log: (m) => console.log(m),
      },
    );
    // agent 补丁失败末端汇总（cognition P0-2）：不再逐条静默跳过；STRICT_INJECT=1
    // 收紧为硬拦（升级轮预检用；缺省可见不阻断，保持「带病可用」构建不突然全红）。
    const agentFailures = (result.manifest?.patches ?? []).filter(
      (it) => it.target === 'hermes-agent' && it.status === 'failed',
    );
    if (agentFailures.length > 0) {
      console.error(`[inject] agent 补丁失败 ${agentFailures.length} 条（末端汇总）：`);
      for (const it of agentFailures) console.error(`  FAIL ${it.name}`);
      if (process.env.STRICT_INJECT === '1') {
        console.error('[inject] STRICT_INJECT=1：agent 补丁失败不允许继续，请修复补丁上下文后重跑');
        process.exit(1);
      }
    }
    // 3. 确保 overlay 能解析上游依赖(符号链接 node_modules)
    ensureNodeModulesSymlink();
    // 3b. server 代码用相对路径 import '../custom/...',需把 overlay custom/server 链接到上游
    ensureServerCustomSymlink();
    // 4. 生成派生 config
    generateOverlayViteConfig();
    // 5. 出口按 manifest 真实状态：complete/可接受 partial（仅缺树跳过）→0；其余非零。
    //    部署预检中止（未写 manifest）也非零——未开始≠成功。
    if (!result.wroteManifest) {
      console.error('[inject] 注入中止（部署预检未通过）：未应用任何补丁。');
      process.exit(1);
    }
    const m = result.manifest;
    if (m.status === 'complete' || (m.status === 'partial' && isAcceptablePartial(m))) {
      console.log(`[inject] done（status=${m.status}）`);
      process.exit(0);
    }
    console.error(`[inject] 注入会话未达 complete（status=${m.status}${m.runtimeDeploy?.apply ? `，runtimeDeploy=${m.runtimeDeploy.apply}` : ''}）——失败/不可接受的部分完成不得报告成功；请处理后 npm run clean && npm run inject 重放。`);
    process.exit(1);
  } else {
    // clean：按 manifest 记录恢复。v2=逐项真实状态（反放 applied + 按 targetRoot 分树
    // 删除 addedFiles，containment 校验）；v1/缺席=legacy 反放（保留既有容错语义），
    // 新增文件删除面修正为按补丁路由分树——P0 实锤缺陷：旧代码把全部新增文件硬删在
    // hermesStudioRoot 下，hermes-agent 树的新增文件 clean 后永不消失。
    const manifest = (() => {
      try {
        return readManifestFile(stateManifestPath);
      } catch (e) {
        console.error(`[clean] ${e.message}`);
        process.exit(1);
      }
    })();
    let cleanFailures = 0;
    const rootOf = (target) => (target === 'hermes-agent' ? hermesAgentRoot : target === 'zcode' ? zcodeRoot : hermesStudioRoot);
    const removeAddedFile = (root, rel) => {
      const abs = resolve(root, rel);
      if (!isUnder(abs, root)) {
        console.error(`[clean] 拒绝删除越出目标树的路径: ${rel}（root=${root}）`);
        cleanFailures++;
        return;
      }
      try {
        if (existsSync(abs) && !lstatSync(abs).isSymbolicLink()) {
          unlinkSync(abs);
          console.log(`[clean] removed patch-added file: ${rel} (from ${root === hermesAgentRoot ? 'hermes-agent' : root === zcodeRoot ? 'zcode' : 'hermes-studio'})`);
        }
      } catch (e) {
        console.warn(`[clean] WARN: 删除失败 ${rel}: ${e.message}`);
        cleanFailures++;
      }
    };
    if (isV2Manifest(manifest)) {
      // v2 clean：只恢复 status==='applied' 的项（rolled-back 已在会话内还原；
      // skipped/absent-tree 无落盘面）。反放逐补丁 fail-soft，残留由下方兜底。
      for (const rec of [...manifest.patches].reverse()) {
        if (rec.status !== 'applied') continue;
        const patchPath = resolve(rec.channel === 'zcode' ? zcodePatchDir : patchDir, rec.name);
        if (!existsSync(patchPath)) {
          console.warn(`[clean] WARN: patch 文件不存在,跳过: ${rec.name}`);
          continue;
        }
        try {
          applyPatchAtRoot(patchPath, rootOf(rec.target), ' --reverse');
          console.log(`[clean] reversed patch: ${rec.name} (from ${rec.target})`);
        } catch {
          // 反向失败不中断：untracked patch 产物清理必须执行（否则 inject 死循环），
          // tracked 残留由随后的 restore 步兜底。
          console.warn(`[clean] WARN: patch 反向失败,继续 untracked 清理: ${rec.name}`);
        }
      }
      // 分树删除 addedFiles：目标树取自 manifest 逐项记录（P0 缺陷根治面）
      for (const rec of manifest.patches) {
        if (rec.status !== 'applied') continue;
        for (const rel of rec.addedFiles ?? []) removeAddedFile(rootOf(rec.target), rel);
      }
      restorePatchTouchedResidue('clean');
      restoreNonPatchArtifacts('clean');
      // 移除 inject 创建的 server/src/custom 符号链接(保持上游纯净)
      ensureServerCustomSymlink();
    } else {
      // v1/缺席 legacy 路径（v1 manifest 可辅助 clean，但不升级为可信 v2）
      const applied = manifest?.appliedPatches || readSeries();
      reverseZcodePatches(manifest?.appliedZcodePatches || readZcodeSeries());
      reversePatches(applied);
      restorePatchTouchedResidue('clean');
      restoreNonPatchArtifacts('clean');
      // 新增文件分树删除（修正 P0 缺陷）：按每个补丁声明的目标树路由
      for (const p of readSeries()) {
        const patchPath = resolve(patchDir, p);
        if (!existsSync(patchPath)) continue;
        let text;
        try {
          text = readFileSync(patchPath, 'utf8');
        } catch { continue; }
        const root = resolvePatchTargetRoot(text);
        for (const f of addedFilesFromPatch(text)) removeAddedFile(root, f);
      }
      ensureServerCustomSymlink();
    }
    // 清除注入态指纹（journal + manifest）：树净=无注入态，下次 inject 全量重建
    rmSync(resolve(stateOutDir, 'journal'), { recursive: true, force: true });
    try {
      if (existsSync(stateManifestPath)) unlinkSync(stateManifestPath);
    } catch (e) {
      console.warn(`[clean] WARN: 无法删除 manifest: ${e.message}`);
      cleanFailures++;
    }
    if (cleanFailures > 0) {
      console.error(`[clean] 完成，但存在 ${cleanFailures} 处清理失败（越界拒绝/删除失败不吞）——请人工核查后重跑。`);
      process.exit(1);
    }
    console.log('[clean] done');
  }
}

// --check 全链干跑（cognition P0-2）：series 是顺序重放链——逐条 --check 每次都从
// pristine 起算，会把依赖前置补丁的正常补丁误报为失配（落地实测 203 条假红）。
// 故按目标树分组、按 series 顺序串成单个 stdin 流一次性 --check；失败用前缀二分
// （约 log2(n) 次）定位首个破坏者。opts 依赖注入仅用于守门测试，生产走默认实现。
export function checkPatchChain(opts = {}) {
  const patches = opts.patches ?? readSeries();
  const fileExists = opts.fileExists ?? existsSync;
  const read = opts.read ?? ((p) => readFileSync(p, 'utf8'));
  const route = opts.route ?? resolvePatchTargetRoot;
  const isAgent = opts.isAgent ?? ((t) => t === hermesAgentRoot);
  const agentTreePresent = opts.agentTreePresent ?? (
    existsSync(resolve(hermesAgentRoot, 'hermes_cli')) || existsSync(resolve(hermesAgentRoot, 'pyproject.toml'))
  );
  const checkText = opts.checkText ?? ((text, treeRoot) => applyPatchTextAtRoot(text, treeRoot, ' --check'));
  const failures = [];
  const skipped = [];
  const groups = { studio: [], agent: [] };
  for (const p of patches) {
    const patchPath = resolve(patchDir, p);
    if (!fileExists(patchPath)) {
      failures.push({ patch: p, reason: '补丁文件缺失' });
      continue;
    }
    let text = '';
    let targetRoot = hermesStudioRoot;
    try {
      text = read(patchPath);
      targetRoot = route(text);
    } catch { /* 读不到时沿用默认 studio，空文本由串联检查报出 */ }
    if (isAgent(targetRoot) && !agentTreePresent) {
      skipped.push({ patch: p, reason: '目标树缺席（部分检出）' });
      continue;
    }
    groups[isAgent(targetRoot) ? 'agent' : 'studio'].push({ patch: p, text });
  }
  const chainText = (list) => list.map((i) => i.text).join('\n');
  for (const [key, items] of Object.entries(groups)) {
    if (items.length === 0) continue;
    const treeRoot = key === 'agent' ? hermesAgentRoot : hermesStudioRoot;
    try { checkText(chainText(items), treeRoot); } catch (e) {
      const detail = String(e?.stderr?.toString?.() || e?.message || '未知错误').trim();
      // 前缀二分定位首个破坏链式重放的补丁（假设前缀失败单调）。
      let lo = 1;
      let hi = items.length;
      let culprit = items[0];
      while (lo <= hi) {
        const mid = Math.floor((lo + hi) / 2);
        let ok = true;
        try { checkText(chainText(items.slice(0, mid)), treeRoot); } catch { ok = false; }
        if (ok) lo = mid + 1;
        else { culprit = items[mid - 1]; hi = mid - 1; }
      }
      failures.push({ patch: culprit.patch, group: key, reason: `链式检查失败（${key} 组 ${items.length} 条）：${detail.slice(0, 300)}` });
    }
  }
  return {
    total: patches.length,
    failures,
    skipped,
    groups: { studio: groups.studio.length, agent: groups.agent.length },
  };
}

// 干跑前的注入态识别（2026-11-25，挂账 N35-6）：--check 以当前工作树为输入。已注入的树上
// 补丁已经落盘，链式检查在每个通道的第一枚补丁处即失败，输出形似“补丁坏了”，使用者会
// 误去重生成补丁。这里用 noop 哨兵同一套证据先判树的形态，再决定要不要跑链式检查。
//   返回 null    —— 树是干净的（无清单、清单里没有已应用项、或清单残留而树已被还原），照常干跑
//   返回说明文字 —— 已注入或半注入：干跑没有意义，调用方直接打印并以非零退出
// 纯函数，清单与哨兵报告由调用方提供，便于守门测试覆盖三种形态。
export function injectedTreeDiagnosis(manifest, sentinel) {
  if (!isV2Manifest(manifest)) return null;
  const applied = (manifest.patches ?? []).filter((p) => p.status === 'applied');
  if (applied.length === 0) return null;
  if (sentinel.verdict === 'reverted') return null;
  if (sentinel.verdict === 'mixed') {
    return [
      '[inject] 当前树处于半注入态：注入清单声明补丁已应用，但工作树里只有一部分补丁改动在位（清单与树不一致）。',
      '[inject] --check 以当前工作树为输入，这种形态下无法干跑。',
      ...describeSentinelLanes(sentinel).map((line) => `[inject]   ${line}`),
      '[inject] 处理：npm run clean 还原到干净基线后重跑 --check，或在未注入的新检出里跑。',
    ].join('\n');
  }
  return [
    `[inject] 当前树已注入：注入清单记录 ${applied.length} 条补丁已应用，且改动都在工作树上。`,
    '[inject] --check 以当前工作树为输入——补丁已经落盘，链式检查必然在第一枚补丁处失败，那样的结果不代表补丁有问题，所以没有执行。',
    '[inject] 请在干净树（未注入的新检出，或 npm run clean 之后）上干跑；日常确认注入态用 npm run ensure-injected。',
  ].join('\n');
}

// 生产实现：读真实清单与计划，按三个通道的真实 git 状态判别。清单读不出时交给链式检查下结论。
export function injectedTreeNotice() {
  if (!existsSync(stateManifestPath)) return null;
  const manifest = readManifestFile(stateManifestPath);
  if (!injectedTreeDiagnosis(manifest, { verdict: 'ok', lanes: {} })) return null;
  const sentinel = sentinelReport(manifest, buildOverlayPlan(), {
    'hermes-studio': hermesStudioRoot,
    'hermes-agent': hermesAgentRoot,
    zcode: zcodeRoot,
  });
  return injectedTreeDiagnosis(manifest, sentinel);
}

// --check 干跑档（cognition P0-2）：与日常注入解耦的显式 CLI，升级预检/PR 按需调用。
if (isDirectRun && process.argv.includes('--check')) {
  const treeNotice = injectedTreeNotice();
  if (treeNotice) {
    console.error(treeNotice);
    process.exit(1);
  }
  const r = checkPatchChain();
  console.log(`[inject] --check 干跑 ${r.total} 条补丁（studio ${r.groups.studio} / agent ${r.groups.agent}）：失败 ${r.failures.length}，跳过 ${r.skipped.length}`);
  for (const f of r.failures) console.error(`  FAIL ${f.patch}: ${f.reason}`);
  for (const sk of r.skipped) console.warn(`  SKIP ${sk.patch}: ${sk.reason}`);
  if (r.failures.length > 0) {
    console.error('[inject] 干跑前未识别出注入态（清单缺席，或树已被还原）；此时失败为上游基线/补丁上下文失配，须重生成对应补丁');
  }
  process.exit(r.failures.length > 0 ? 1 : 0);
}

// --config-only：只生成派生构建 config + node_modules 软链，不触共享 upstream 注入态
// （worktree 构建门禁用：build:full 需 vite.config.overlay.mts，而全量 inject 会重写
// 共享 upstream——多会话并行期只允许 config 层操作）。
if (isDirectRun && process.argv.includes('--config-only')) {
  generateOverlayViteConfig();
  ensureNodeModulesSymlink();
  console.log('[inject] --config-only done（未触碰 upstream 注入态）');
  process.exit(0);
}

// 直跑守卫:测试 import 本模块(断言 js 转义/win32 分支)不触发注入副作用。
if (isDirectRun) main();
