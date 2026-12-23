// overlay/scripts/zcode-engine.mjs
// zcode 引擎服务接入脚本（2026-09-23 源码底座轮 R2）。
// 用法:
//   node scripts/zcode-engine.mjs ensure   # 依赖+构建产物就绪(依赖以锁文件为准,产物缺失才补)
//   node scripts/zcode-engine.mjs serve    # ensure + 前台拉起引擎服务(:3030)
//   node scripts/zcode-engine.mjs dep-patches  # 只核对依赖补丁完整性(不装、不构建),不完整退出 1
//   node scripts/zcode-engine.mjs deps        # 依赖没就绪才装,装没装都核对依赖补丁(回归矩阵引擎面的准备步)
//
// 语义:
//   - ensure 幂等:依赖以锁文件为准——node_modules 在、且其中记录的指纹与当前
//     pnpm-lock.yaml 的摘要一致才算就绪;否则补装。构建产物缺失、或落后于当前基线与
//    补丁(产物旁 .aistudio-stamp 两行:构建指纹=vendor/zcode 在 HEAD 的树对象+
//     zcode-patches 逐文件内容;产物内容摘要=入口及其引用分块的逐文件哈希),任一行与现在
//     不一致即重建。两者都就绪时秒回(2026-11-24 实录:此前只看产物在不在——vendor/zcode
//     换血到 4.0 后,主检出的引擎服务端产物仍停在 11-11 的 3.18.0 构建,zcode:serve 会
//     原样拉起旧引擎)。看产物内容是为了认出「输入没变、产物被别的构建步骤覆盖」:Ycode
//     类型检查面(tsc -b … packages/server)会往同一 dist 吐与源码同名的转译件,把打包出来
//     的 entry-http.js 盖成 2 KB 的薄转译(2026-12-08 实录,引擎启动即模块找不到)。
//   - 树没注入就不构建、不部署(2026-12-08,规格 2026-12-08-main-reds-and-stamp-guard):
//     ensure 与 install-cli 先核对注入清单、补丁计划与在位文件(判据与 ensure-injected 的
//     「无需动作」分支相同)。构建指纹只看 HEAD 的树对象与补丁文件,分不出没注入与已注入的
//     工作区——在没注入的树上构建一次,戳记就记成就绪,之后注入了也不重建(实录:部署位
//     被换成没打补丁的上游原样构建)。
//   - 依赖补丁不完整就不构建、不部署(2026-12-08,规格 2026-12-08-dependency-patch-double-apply-guard):
//     上游用 pnpm patchedDependencies 就地打补丁,增量安装会把同一枚补丁重复打(实录:两个
//     @ai-sdk 包各多出一段走不到的视频分支,部署位带着它跑了半天)。ensure 与 install-cli 在
//     依赖就绪之后按 dependencyPatchState 核对;deps 模式给回归矩阵的引擎面当准备步(锁文件
//     没变不重复装——原样重装正是重复打补丁的来源),dep-patches 模式只核对。补丁登记的包不在
//     依赖目录里同样算不完整(2026-12-23:自愈删包后重装失败,两个包缺席而检查报「问题 0」)。
//   - pnpm install 按依赖实例的现状补路径参数(2026-12-23,规格 2026-12-23-full-regression-and-fixes):
//     pnpm 每次安装前核对现有依赖目录的布局版本、下载仓库位置与虚拟仓库目录,任一项与现在要用的
//     不等就要求清掉整个目录重装,没有终端时直接中止(实录:ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY)。
//     依赖目录是符号链接、实例记着别的下载仓库,这两种布局都会撞上;见 dependencyInstallPathArgs。
//   - pnpm install 必须 ELECTRON_SKIP_BINARY_DOWNLOAD=1(否则 electron
//     postinstall 挂死 GitHub 源,R1 实证);桌面构建需求另行全量装。
//   - serve 前台托管(stdio inherit,Ctrl+C 传导);:3030 已被监听视为
//     引擎已在跑,不重复拉起(幂等)。
import { spawn, spawnSync } from 'child_process';
import { createHash } from 'crypto';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'fs';
import { createConnection } from 'net';
import { homedir } from 'os';
import { join, relative, resolve } from 'path';
// 注入侧的清单、计划与哨兵：引擎脚本只读它们来判「树是否已注入」，不触发注入
// （inject.mjs 有直跑守卫，被 import 时不产生副作用）。
import { overlayRoots, statePaths, captureTreeOids, buildOverlayPlan } from './inject.mjs';
import {
  isAcceptablePartial, isV2Manifest, planIncrement, readManifestFile,
} from './platform/inject/manifest.mjs';
import { describeSentinelLanes, sentinelReport } from './platform/inject/lane-touch.mjs';
import { isDirectRun } from './lib/cli-contract.mjs';

const overlayRoot = resolve(import.meta.dirname, '..');
// AIStudio 单仓整合轮（2026-10-24）：zcode 根解析 env ＞ 仓内 vendor/zcode ＞
// 旧布局 ../upstream/zcode。vendor 树 node_modules/dist 由 ensure 幂等补齐。
const zcodeRoot = process.env.OVERLAY_UPSTREAM_ROOT?.trim()
  ? resolve(process.env.OVERLAY_UPSTREAM_ROOT.trim(), 'zcode')
  : existsSync(resolve(overlayRoot, 'vendor', 'zcode'))
    ? resolve(overlayRoot, 'vendor', 'zcode')
    : resolve(overlayRoot, '..', 'upstream', 'zcode');
const serverEntry = resolve(zcodeRoot, 'packages/server/dist/entry-http.js');
const ENGINE_PORT = 3030;
const STAMP_NAME = '.aistudio-stamp';

/**
 * vendor/zcode 当前是否处于注入态；返回 null＝已注入，否则返回原因（2026-12-08，规格
 * 2026-12-08-main-reds-and-stamp-guard）。构建指纹只看 HEAD 的树对象与补丁文件内容，分不出
 * 「没注入」与「已注入」的工作区：在没注入的树上构建一次，戳记就记成就绪，之后注入了也
 * 不重建。所以构建与部署之前先看树，判据与 ensure-injected 的「无需动作」分支是同一条：
 *   1. 注入清单在位、是 v2、没有失败项；
 *   2. 当前补丁计划与清单逐项一致（planIncrement 判 noop；尾部增量同样不算就绪），
 *      且 zcode 通道的补丁都是 applied；
 *   3. 补丁改过的已跟踪文件仍在位（哨兵）。
 * 逐枚补丁做反向预检不能当判据：健康的注入态下，后续补丁叠加过的文件会让预检失败。
 * 入参都可注入，守门用；缺省读真实清单与计划。
 */
export function zcodeInjectState({
  manifestPath = statePaths.manifest,
  manifestRead = readManifestFile,
  plan,
  lanes = { zcode: zcodeRoot },
  sentinel = sentinelReport,
} = {}) {
  let manifest;
  try {
    manifest = manifestRead(manifestPath);
  } catch (e) {
    return e.message;
  }
  if (!manifest) return `注入清单缺席（${manifestPath}）`;
  if (!isV2Manifest(manifest)) return '注入清单不是 v2';
  const recorded = Array.isArray(manifest.patches) ? manifest.patches : [];
  if (manifest.status === 'failed' || recorded.some((p) => p.status === 'failed')) return '上次注入有失败项';
  const current = plan ?? {
    baseline: { upstreamRoot: overlayRoots.upstream, treeOids: captureTreeOids() },
    items: buildOverlayPlan(),
  };
  let increment;
  try {
    increment = planIncrement(manifest, current);
  } catch (e) {
    return e.message;
  }
  if (increment.kind !== 'noop') {
    return `补丁计划比清单多出未应用的补丁：${increment.items.map((it) => it.name).join('、')}`;
  }
  const notApplied = recorded.filter((p) => p.channel === 'zcode' && p.status !== 'applied');
  if (notApplied.length > 0) {
    return `zcode 通道有未应用的补丁：${notApplied.map((p) => `${p.name}（${p.status}${p.reason ? `：${p.reason}` : ''}）`).join('、')}`;
  }
  if (manifest.status === 'partial' && !isAcceptablePartial(manifest)) return '注入态为不可接受的 partial';
  const report = sentinel(manifest, current.items, lanes);
  if (report.verdict === 'ok') return null;
  const detail = describeSentinelLanes(report).join('；');
  return report.verdict === 'reverted' ? `树已被还原（${detail}）` : `清单与树不一致（${detail}）`;
}

// 构建与部署之前的入口检查：树没注入就退出，不装依赖、不构建、不写戳记。退出码沿用 1。
function requireZcodeInjected(mode) {
  const reason = zcodeInjectState();
  if (reason === null) return;
  console.error(`[zcode-engine] vendor/zcode 未处于注入态，${mode} 不构建、不部署：${reason}`);
  console.error('[zcode-engine] 构建指纹分不出没注入与已注入的树，在这里构建会把没打补丁的产物记成就绪 —— 先 npm run inject 再重跑');
  process.exit(1);
}

/**
 * 构建指纹:vendor/zcode 在 HEAD 的树对象(基线换血即变)＋zcode 补丁序列逐文件内容
 * (补丁改了、reordered 即变)＋zcode 通道注入态摘要(见 zcodeInjectionDigest——戳记自己
 * 分得出没注入与已注入的树,2026-12-08 事故在指纹层根绝,规格
 * 2026-12-08-engine-fingerprint-injection-state)。纯函数,便于守门;两个产物(服务端、
 * 分叉 CLI)共用;injection 缺席按 'absent' 计,旧调用方结果不变。
 */
export function sourceFingerprint({ treeOid, patches, injection = 'absent' }) {
  const h = createHash('sha256');
  h.update(`baseline:${treeOid ?? 'unknown'}\n`);
  for (const [name, text] of patches) {
    h.update(`patch:${name}\n${text}\n`);
  }
  h.update(`injection:${injection}\n`);
  return h.digest('hex');
}

/**
 * zcode 通道注入态摘要:注入清单稳定字段(zcode 基线树对象＋zcode 通道逐项补丁的
 * name/sha256/status)的 sha256;清单缺席、不是 v2、读取出错、或 zcode 通道无记录时返回
 * 'absent'。排除 generatedAt——它随每次注入重写,算进去会无缘无故判 source-changed。
 * 读法与 ensure-injected 同一 env seam(statePaths.manifest 尊重 OVERLAY_STATE_OUT)。
 */
export function zcodeInjectionDigest(manifestPath = statePaths.manifest, read = readManifestFile) {
  let manifest;
  try {
    manifest = read(manifestPath);
  } catch {
    return 'absent';
  }
  if (!isV2Manifest(manifest)) return 'absent';
  const zcode = (Array.isArray(manifest.patches) ? manifest.patches : []).filter((p) => p.channel === 'zcode');
  if (zcode.length === 0) return 'absent';
  const h = createHash('sha256');
  h.update(`tree:${manifest.baseline?.treeOids?.zcode ?? 'unknown'}\n`);
  for (const p of zcode) h.update(`patch:${p.name}\nsha:${p.sha256 ?? ''}\nstatus:${p.status}\n`);
  return h.digest('hex');
}

/**
 * 把一枚 unified diff 解析成「每个目标文件一组块」（2026-12-08，规格
 * 2026-12-08-dependency-patch-double-apply-guard）。每块给出应用前（pre）与应用后（post）两段文本：
 * 上下文行两边都进，删除行只进 pre，新增行只进 post；runs 是块里连续新增行组成的段。
 * 目标文件以「+++ b/路径」为准（改名、新建同理）；块的范围按 @@ 头里的行数认，所以正文里
 * 恰好以 +++、diff 开头的行不会被当成头。整文件删除（+++ /dev/null）不进结果。
 * 返回 Map<目标文件相对路径, { binary, hunks: [{ pre, post, added, removed, runs }] }>。纯函数。
 */
export function parseDependencyPatch(text) {
  const files = new Map();
  const file = (p) => {
    if (!files.has(p)) files.set(p, { binary: false, hunks: [] });
    return files.get(p);
  };
  let current = null;
  let hunk = null;
  let remaining = 0;
  let prevAdded = false;
  for (const raw of text.split('\n')) {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    if (hunk !== null && remaining > 0) {
      if (line.startsWith('\\')) continue; // 「文件末尾无换行」标记，不占行数
      const ctx = line.startsWith(' ') || line === '';
      if (ctx) { hunk.pre.push(line.slice(1)); hunk.post.push(line.slice(1)); remaining -= 2; }
      else if (line.startsWith('-')) { hunk.removed.push(line.slice(1)); hunk.pre.push(line.slice(1)); remaining -= 1; }
      else if (line.startsWith('+')) { hunk.added.push(line.slice(1)); hunk.post.push(line.slice(1)); remaining -= 1; }
      else { hunk = null; prevAdded = false; continue; }
      const added = line.startsWith('+');
      if (added && !prevAdded) hunk.runs.push([]);
      if (added) hunk.runs[hunk.runs.length - 1].push(line.slice(1));
      prevAdded = added;
      if (remaining <= 0) { hunk = null; prevAdded = false; }
      continue;
    }
    hunk = null;
    prevAdded = false;
    if (line.startsWith('+++ ')) {
      const target = line.slice(4).split('\t')[0].trim();
      current = target === '/dev/null' ? null : target.replace(/^b\//, '');
      if (current !== null) file(current);
    } else if (line.startsWith('diff --git ')) {
      current = null;
    } else if (line.startsWith('GIT binary patch') || line.startsWith('Binary files ')) {
      if (current !== null) file(current).binary = true;
    } else if (line.startsWith('@@') && current !== null) {
      const m = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/.exec(line);
      hunk = { pre: [], post: [], added: [], removed: [], runs: [] };
      remaining = (m ? Number(m[1] ?? 1) : 1) + (m ? Number(m[2] ?? 1) : 1);
      file(current).hunks.push(hunk);
    }
  }
  return files;
}

// 文本里针的不重叠出现次数。
function countOccurrences(haystack, needle) {
  let n = 0;
  for (let i = haystack.indexOf(needle); i !== -1; i = haystack.indexOf(needle, i + needle.length)) n += 1;
  return n;
}

// 一组行里最长的一行去掉空白后有多少字符：用来认「全是短行、认不出」的块。
const lineWeight = (lines) => lines.reduce((m, l) => Math.max(m, l.replace(/\s+/g, '').length), 0);

/**
 * 依赖补丁完整性（2026-12-08，规格 2026-12-08-dependency-patch-double-apply-guard）。
 * 上游用 pnpm patchedDependencies 给若干依赖打补丁（vendor/zcode/package.json）。上游是
 * node-linker=hoisted，补丁就地打在 node_modules 的实目录上，增量安装会把同一枚补丁再打到
 * 已经打过补丁的文件上（实录：@ai-sdk/anthropic 与 @ai-sdk/openai-compatible 各有 2 段相同的
 * 视频分片分支，部署位由此多出 794 字节走不到的代码）。
 * 判法，逐枚补丁、逐个目标文件、逐块：
 *   - 块里每一段连续新增行（最长一行不足 12 个非空白字符的段不算，认不出）在文件里的出现次数
 *     不得超过这段在该文件各块里出现的次数——超了是重复应用；
 *   - 「应用之后的样子」（前文＋新增行＋后文）必须出现够次数——不够是没应用全；
 *   - 块带删除行时，「应用之前的样子」（前文＋删除行＋后文）必须为 0——还在是没应用。
 * 包没装、目标是二进制段、块全是短行：不判，分别记进 skipped、unchecked。package.json 读不到或
 * 没登记依赖补丁时没有可核对的，ok 为真并写明 note（夹具树、旧布局都是这种形态）。
 * requireInstalled 打开时「包没装」改记 package-missing 问题：deps、ensure、install-cli、dep-patches
 * 四个模式跑在依赖安装之后，依赖目录在而补丁登记的包不在，说明树不完整（2026-12-23 实录：自愈
 * 删了两个 @ai-sdk 包、重装失败，检查却报「未安装 2，问题 0」）；缺省关着，夹具与纯函数用例照旧。
 * 入参可注入，守门用；缺省读真实 vendor/zcode。
 */
export function dependencyPatchState({ root = zcodeRoot, read = readFileSync, exists = existsSync, requireInstalled = false } = {}) {
  const state = { ok: true, patches: 0, hunks: 0, checked: 0, unchecked: [], skipped: [], problems: [], note: null };
  let manifest;
  try {
    manifest = JSON.parse(read(resolve(root, 'package.json'), 'utf8'));
  } catch {
    state.note = 'package.json 读不到或不是 JSON，没有可核对的依赖补丁';
    return state;
  }
  const patched = manifest?.pnpm?.patchedDependencies;
  if (!patched || typeof patched !== 'object' || Array.isArray(patched) || Object.keys(patched).length === 0) {
    state.note = 'package.json 没有登记 pnpm.patchedDependencies';
    return state;
  }
  const modules = resolve(root, 'node_modules');
  const texts = new Map();
  const textOf = (p) => {
    if (!texts.has(p)) texts.set(p, exists(p) ? read(p, 'utf8') : null);
    return texts.get(p);
  };
  for (const [spec, patchRel] of Object.entries(patched)) {
    state.patches += 1;
    const name = spec.slice(0, spec.lastIndexOf('@'));
    let patchText;
    try {
      patchText = read(resolve(root, patchRel), 'utf8');
    } catch {
      state.problems.push({ patch: spec, file: patchRel, kind: 'patch-file-missing' });
      continue;
    }
    if (!exists(resolve(modules, name, 'package.json'))) {
      if (requireInstalled) state.problems.push({ patch: spec, file: 'package.json', kind: 'package-missing' });
      else state.skipped.push(`${spec}：未安装`);
      continue;
    }
    for (const [target, parsed] of parseDependencyPatch(patchText)) {
      if (parsed.binary) { state.unchecked.push(`${spec} ${target}：二进制段`); continue; }
      const installed = textOf(resolve(modules, name, target));
      if (installed === null) {
        state.problems.push({ patch: spec, file: target, kind: 'target-missing' });
        continue;
      }
      // 同一文件里各段的「应有次数」：同样的段在几个块里出现，文件里就该有几处
      const runNeedles = parsed.hunks.flatMap((h) => h.runs.filter((r) => lineWeight(r) >= 12).map((r) => r.join('\n')));
      const postNeedles = parsed.hunks.map((h) => h.post.join('\n'));
      parsed.hunks.forEach((h, index) => {
        state.hunks += 1;
        if (lineWeight(h.added) < 12 && lineWeight(h.removed) < 12) {
          state.unchecked.push(`${spec} ${target} 第 ${index + 1} 块：全是短行，认不出`);
          return;
        }
        const where = { patch: spec, file: target, hunk: index + 1 };
        for (const run of h.runs) {
          const needle = run.join('\n');
          if (lineWeight(run) < 12) continue;
          const expected = runNeedles.filter((n) => n === needle).length;
          const found = countOccurrences(installed, needle);
          if (found > expected) {
            state.problems.push({ ...where, kind: 'repeated', expected, found, sample: run[0].trim().slice(0, 60) });
            return;
          }
        }
        if (h.removed.length > 0 && countOccurrences(installed, h.pre.join('\n')) > 0) {
          state.problems.push({ ...where, kind: 'not-applied', sample: h.removed[0].trim().slice(0, 60) });
          return;
        }
        if (h.added.length > 0) {
          const expected = postNeedles.filter((n) => n === h.post.join('\n')).length;
          const found = countOccurrences(installed, h.post.join('\n'));
          if (found < expected) {
            state.problems.push({ ...where, kind: 'missing', expected, found, sample: (h.added[0] ?? '').trim().slice(0, 60) });
            return;
          }
        }
        state.checked += 1;
      });
    }
  }
  state.ok = state.problems.length === 0;
  return state;
}

/** 依赖补丁状态的可读摘要：一行总数，问题逐条带处置指引。 */
export function describeDependencyPatchState(state) {
  const head = state.note
    ? `依赖补丁：${state.note}`
    : `依赖补丁 ${state.patches} 枚、${state.hunks} 块：核对通过 ${state.checked}，认不出 ${state.unchecked.length}，未安装 ${state.skipped.length}，问题 ${state.problems.length}`;
  const lines = [head];
  for (const p of state.problems) {
    const at = `${p.patch} ${p.file}${p.hunk ? ` 第 ${p.hunk} 块` : ''}`;
    if (p.kind === 'repeated') lines.push(`  重复应用：${at}——同一段新增代码应有 ${p.expected} 处，找到 ${p.found} 处（${p.sample}…）`);
    else if (p.kind === 'missing') lines.push(`  没应用全：${at}——应用后的样子应有 ${p.expected} 处，找到 ${p.found} 处（${p.sample}…）`);
    else if (p.kind === 'not-applied') lines.push(`  没应用：${at}——应用前的样子还在（${p.sample}…）`);
    else if (p.kind === 'target-missing') lines.push(`  目标文件不在：${at}`);
    else if (p.kind === 'package-missing') lines.push(`  包不在：${at}——补丁登记的包在依赖目录里缺席，重装一次`);
    else lines.push(`  补丁文件不在：${at}`);
  }
  return lines;
}

// 依赖补丁不完整时的退出：逐条带处置指引，退出码沿用 1。不构建、不写戳记、不部署由调用方保证
// （本函数只在构建之前调用）。
function refuseBrokenDependencyPatches(state, mode) {
  for (const line of describeDependencyPatchState(state)) console.error(`[zcode-engine] ${line}`);
  console.error(`[zcode-engine] 依赖补丁不完整，${mode} 不构建、不部署 —— 把 vendor/zcode/node_modules 改名移开后重跑（ensure 会按锁文件重装；同锁文件原样重装会把补丁重复打到已打过补丁的文件上）`);
  process.exit(1);
}

// 构建与部署之前的依赖补丁检查：不完整就退出。
function requireDependencyPatchesIntact(mode) {
  const state = dependencyPatchState({ requireInstalled: true });
  if (state.ok) return;
  refuseBrokenDependencyPatches(state, mode);
}

// deps 模式（回归矩阵引擎面的准备步）在判定之前的自愈（2026-12-09，持续集成 Ycode 作业实证）：
// 持续集成是「注入→pnpm install→跑五个面」，面与面之间不重建依赖树；pnpm 在「装过一遍」的树上
// 再跑一句 install 会把 @ai-sdk 两个包的依赖补丁再打一遍（补丁段 1→2），deps 步若不处理，第二个
// 面起全部被判重复应用挡住。这里对这三类已知可自愈的问题处理一次：
//   - repeated（同一枚补丁打了多遍）：把该包从 node_modules 里删掉，再装一次（实测回到 1 段）；
//   - target-missing（补丁目标文件不在，多见于 vitest 这类版本漂移的包）：补装一次。
//   - package-missing（补丁登记的包不在，2026-12-23）：补装一次，不删东西。
// 处理完再判定；仍不过才拒绝。ensure 与 install-cli 不自愈——它们面向部署位，坏了要人来看。
function healDependencyPatches(state, logTag) {
  const byPackage = new Map();
  for (const p of state.problems) {
    if (p.kind !== 'repeated' && p.kind !== 'target-missing' && p.kind !== 'package-missing') return false;
    byPackage.set(p.patch, p.kind);
  }
  if (byPackage.size === 0) return false;
  const modules = resolve(zcodeRoot, 'node_modules');
  const removed = [];
  for (const [spec, kind] of byPackage) {
    if (kind === 'package-missing') continue;
    const name = spec.slice(0, spec.lastIndexOf('@'));
    const dir = resolve(modules, name);
    if (!existsSync(dir)) continue;
    rmSync(dir, { recursive: true, force: true });
    removed.push(name);
  }
  const reinstallOnly = [...byPackage.values()].includes('package-missing');
  if (removed.length === 0 && !reinstallOnly) return false;
  const kindLabels = { repeated: '重复应用', 'target-missing': '目标文件不在', 'package-missing': '包不在' };
  const label = Object.keys(kindLabels).filter((k) => [...byPackage.values()].includes(k)).map((k) => kindLabels[k]).join('、');
  log(logTag, `依赖补丁可自愈（${label}）：${removed.length > 0 ? `已移除 ${removed.join('、')}，` : ''}重装一次`);
  return installDependencies('依赖补丁自愈重装', logTag);
}

/**
 * 预装文档工具的宿主检测面（2026-11-25 P1，立项规格
 * docs/superpowers/specs/2026-11-25-zcode-400-capability-absorption.md）。
 * 上游由桌面主进程下载并准备文档工具（Python/qpdf/Pandoc/Poppler/LibreOffice），
 * Agent 侧注入链路＝createServerHostServices 的 preinstalledToolsBinDir 选项
 * （services/node.ts resolveSpawnEnv 向 Agent 下发 ZCODE_PREINSTALLED_TOOLS_AVAILABLE
 * 与 PATH 前缀，随 Bash 快照与工具环境生效）。独立服务端入口 entry-http 未接该选项，
 * 由补丁 015 补环境变量入口 ZCODE_PREINSTALLED_TOOLS_BIN_DIR。
 * 本函数只做存在性检测，不下载、不镜像（离线机无桌面版目录→null，插件按上游
 * 规则 2/3 回退：用系统已有程序或由插件引导安装）。命中返回 { binDir }，未就绪
 * （目录缺失或 bin 为空目录）返回 null。
 */
export function preinstalledToolsEnv(homeDir, exists = existsSync, list = readdirSync) {
  const binOf = (identity) => resolve(homeDir, '.zcode', 'preinstalled-tools', identity, 'bin');
  for (const identity of ['production', 'preview', 'development']) {
    const binDir = binOf(identity);
    if (!exists(binDir)) continue;
    let entries;
    try {
      entries = list(binDir);
    } catch {
      continue; // 目录在但不可读：视为未就绪，不注入半成品环境
    }
    if (entries.length === 0) continue;
    return { binDir };
  }
  return null;
}

/**
 * 入口产物及其引用到的同目录分块（含分块自己再引用的下级分块）。服务端入口是 4 MB 级的
 * 打包件,动态导入的分块与它同目录,只看入口认不出分块被换;分块集合从正文的相对导入取
 * （import("./x.js")、from"./x.js"）,从入口出发逐个跟下去,不按命名约定猜。
 * 只算盘上有的文件——引用到的分块被删,集合就变,摘要随之变,照样判落后。
 */
export function entryArtifacts(entryPath, exists = existsSync, read = readFileSync) {
  const dir = resolve(entryPath, '..');
  const seen = new Set([entryPath]);
  const queue = [entryPath];
  for (let file = queue.shift(); file; file = queue.shift()) {
    if (!exists(file)) continue;
    for (const match of read(file, 'utf8').matchAll(/\b(?:import|from|require)\s*\(?\s*["']\.\/([A-Za-z0-9_.-]+\.js)["']/g)) {
      const next = resolve(dir, match[1]);
      if (!seen.has(next) && exists(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return [...seen];
}

/** 产物内容摘要:按顺序取各文件内容的哈希再汇总;任一产物缺失或读不出返回 null。 */
export function artifactsDigest(paths, exists = existsSync, read = readFileSync) {
  const h = createHash('sha256');
  for (const p of paths) {
    if (!exists(p)) return null;
    try {
      h.update(createHash('sha256').update(read(p)).digest('hex'));
    } catch {
      return null;
    }
  }
  return h.digest('hex');
}

/** 戳记正文:第一行构建指纹(输入),第二行产物内容摘要。 */
export function stampText(fingerprint, artifactDigest) {
  return `${fingerprint}\nartifacts:${artifactDigest}\n`;
}

/**
 * 产物状态。fresh=产物齐全且戳记两行都与现在一致;其余值说明落后在哪一环,日志据此分辨
 * 「输入变了」与「产物被改写」。只记输入指纹的旧戳记(2026-12-08 之前)判断不了产物有没有
 * 被动过,一律按 legacy-stamp 重建一次。
 */
export function buildStatus(artifactPaths, stampPath, fingerprint, artifactDigest, exists = existsSync, read = readFileSync) {
  if (!artifactDigest || artifactPaths.some((p) => !exists(p))) return 'artifact-missing';
  if (!exists(stampPath)) return 'stamp-missing';
  let text;
  try {
    text = read(stampPath, 'utf8');
  } catch {
    return 'stamp-missing';
  }
  if (text === stampText(fingerprint, artifactDigest)) return 'fresh';
  const lines = text.split('\n');
  if (lines.length < 3) return 'legacy-stamp';
  if (lines[0] !== fingerprint) return 'source-changed';
  return 'artifact-changed';
}

/** 产物是否就绪:只在 buildStatus 为 fresh 时为真。 */
export function isBuildFresh(artifactPaths, stampPath, fingerprint, artifactDigest, exists = existsSync, read = readFileSync) {
  return buildStatus(artifactPaths, stampPath, fingerprint, artifactDigest, exists, read) === 'fresh';
}

const STALE_LABELS = {
  'artifact-missing': '构建产物缺失',
  'stamp-missing': '无构建戳记',
  'source-changed': '构建产物落后于当前基线或补丁',
  'artifact-changed': '构建产物内容与戳记不符(被其他构建步骤覆盖或改动)',
  'legacy-stamp': '构建戳记是只记输入指纹的旧格式(判断不了产物有没有被动过)',
};

/** zcode 根在仓内时取 HEAD 下该目录的树对象;仓外树或无 git 返回 null。 */
function baselineTreeOid() {
  const rel = relative(overlayRoot, zcodeRoot);
  if (!rel || rel.startsWith('..')) return null;
  const r = spawnSync('git', ['rev-parse', `HEAD:${rel.split('\\').join('/')}`], { cwd: overlayRoot, encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
}

/** zcode 补丁序列(series 剥注释与空行)→ [补丁名, 补丁正文]。 */
function zcodePatchTexts() {
  // 测试可注入补丁序列来源：夹具的 zcode 根在仓外，拿不到仓内序列；
  // 缺省取仓内 zcode-patches/（与 inject.mjs 同目录口径）。
  const dir = process.env.AISTUDIO_ZCODE_PATCHES_FOR_TESTS?.trim()
    ?? process.env.OVERLAY_ZCODE_PATCH_DIR?.trim();
  const patchDir = dir ? resolve(dir) : resolve(overlayRoot, 'zcode-patches');
  const seriesPath = resolve(patchDir, 'series');
  if (!existsSync(seriesPath)) return [];
  return readFileSync(seriesPath, 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .map((name) => {
      const path = resolve(patchDir, name);
      return [name, existsSync(path) ? readFileSync(path, 'utf8') : ''];
    });
}

function currentFingerprint() {
  return sourceFingerprint({ treeOid: baselineTreeOid(), patches: zcodePatchTexts(), injection: zcodeInjectionDigest() });
}

function writeStamp(stampPath, text) {
  mkdirSync(resolve(stampPath, '..'), { recursive: true });
  writeFileSync(stampPath, text);
}

function log(tag, msg) { console.log(`[zcode-engine:${tag}] ${msg}`); }

function portListening(port, host = '127.0.0.1') {
  return new Promise((resolvePromise) => {
    const sock = createConnection({ port, host }, () => { sock.destroy(); resolvePromise(true); });
    sock.on('error', () => resolvePromise(false));
    sock.setTimeout(1500, () => { sock.destroy(); resolvePromise(false); });
  });
}

async function waitForPort(port, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await portListening(port)) return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

// allowFailure：命令失败时不退出进程，返回 false，由调用方决定是否带着现有产物继续。
function run(cmd, args, opts = {}) {
  const { allowFailure = false, ...spawnOpts } = opts;
  const r = spawnSync(cmd, args, { stdio: 'inherit', cwd: zcodeRoot, ...spawnOpts });
  if (r.status !== 0) {
    console.error(`[zcode-engine] 命令失败(exit ${r.status}): ${cmd} ${args.join(' ')}`);
    if (allowFailure) return false;
    process.exit(1);
  }
  return true;
}

const lockfile = resolve(zcodeRoot, 'pnpm-lock.yaml');
// 依赖就绪指纹：记上一次装依赖时锁文件的摘要，放在 node_modules 里与它同生同灭。
const lockStamp = resolve(zcodeRoot, 'node_modules', '.aistudio-lock-sha256');

function lockfileDigest() {
  return createHash('sha256').update(readFileSync(lockfile)).digest('hex');
}

// 依赖是否就绪以锁文件为准。只看目录在不在的旧判据认不出锁文件变化（基线升级、
// zcode-patch 013 一类的依赖安全刷新），已有安装会一直带着旧依赖跑。
// 指纹文件缺失按“未知”处理：补装一次由 pnpm 判定，锁文件没变时只多花几秒。
// 锁文件本身不存在时退回只看目录——没有锁文件就无法比对，也不该用冻结模式安装。
function missingDependencies() {
  if (!existsSync(resolve(zcodeRoot, 'node_modules'))) return 'node_modules 缺失';
  if (!existsSync(lockfile)) return null;
  if (!existsSync(lockStamp)) return '依赖就绪指纹缺失';
  if (readFileSync(lockStamp, 'utf8').trim() !== lockfileDigest()) return '锁文件已变化';
  return null;
}

/**
 * pnpm 增量安装的路径参数（2026-12-23，规格 2026-12-23-full-regression-and-fixes 变更 1）。
 * pnpm 每次安装前核对现有依赖目录的三项——布局版本、下载仓库位置、虚拟仓库目录——任一项与现在
 * 要用的不等，就要求把整个目录清掉重装；没有终端时不询问、直接中止。两种既有布局会撞上，这里按
 * 实例现状补参数，不动目录：
 *   - 依赖目录是符号链接（lab 迁到内置盘后大件留在外置盘）：pnpm 把上一轮记下的相对虚拟仓库目录
 *     按真实路径还原，本轮却按逻辑路径算——显式给真实路径下的 .pnpm；
 *   - 实例记着别的下载仓库（.modules.yaml 的 storeDir，pnpm 10 写 JSON、更早的版本写 YAML）：
 *     沿用它，去掉版本后缀（v10 一类），pnpm 自己会接回去；记着的目录已不在就不给，退回默认仓库。
 * 依赖目录整个不在时没有可核对的，返回空数组。入参可注入，守门用；缺省读真实 vendor/zcode。
 */
export function dependencyInstallPathArgs({ root = zcodeRoot, read = readFileSync, exists = existsSync, lstat = lstatSync, realpath = realpathSync } = {}) {
  const args = [];
  const modules = resolve(root, 'node_modules');
  if (!exists(modules)) return args;
  let isLink = false;
  try { isLink = lstat(modules).isSymbolicLink(); } catch { /* 取状态的工夫目录被替换：按真实目录处理 */ }
  if (isLink) args.push('--virtual-store-dir', join(realpath(modules), '.pnpm'));
  const recorded = recordedStoreDir(resolve(modules, '.modules.yaml'), { read, exists });
  if (recorded) args.push('--store-dir', recorded);
  return args;
}

// .modules.yaml 记的下载仓库：返回去掉版本后缀的目录。读不到、没记、格式认不出、目录已不在，都返回 null。
function recordedStoreDir(modulesYaml, { read = readFileSync, exists = existsSync } = {}) {
  let text;
  try { text = read(modulesYaml, 'utf8'); } catch { return null; }
  let dir = null;
  try { dir = JSON.parse(text)?.storeDir ?? null; } catch {
    const match = /^\s*"?storeDir"?\s*:\s*["']?([^"'\r\n]+?)["']?\s*$/m.exec(text);
    dir = match ? match[1] : null;
  }
  if (typeof dir !== 'string' || !dir) return null;
  const base = dir.replace(/[/\\]v\d+$/, '');
  return base && exists(base) ? base : null;
}

// 返回是否装成；装成才写指纹，失败则下次启动重试。
function installDependencies(reason, tag) {
  const frozen = existsSync(lockfile);
  log(tag, `${reason},执行 pnpm install${frozen ? ' --frozen-lockfile' : ''}(跳过 electron 二进制)`);
  const args = [...(frozen ? ['install', '--frozen-lockfile', '--prefer-offline'] : ['install']), ...dependencyInstallPathArgs()];
  if (args.length > (frozen ? 3 : 1)) log(tag, `依赖目录现状要求的路径参数: ${args.slice(frozen ? 3 : 1).join(' ')}`);
  const ok = run('pnpm', args,
    { env: { ...process.env, ELECTRON_SKIP_BINARY_DOWNLOAD: '1' }, allowFailure: true });
  if (ok && existsSync(lockfile)) {
    writeFileSync(lockStamp, `${lockfileDigest()}\n`);
    // 依赖目录被替换时，已在运行的引擎进程内存里还是旧模块：提示重启，不替调用方杀进程。
    if (reason === '锁文件已变化') log(tag, '依赖已按新锁文件更新:正在运行的引擎要重启后才会用上新依赖');
  }
  return ok;
}

async function ensure() {
  if (!existsSync(zcodeRoot)) {
    console.error(`[zcode-engine] upstream/zcode 不存在: ${zcodeRoot} —— 先克隆(pin 见 zcode-foundation-design.md D1)`);
    process.exit(1);
  }
  requireZcodeInjected('ensure');
  const reason = missingDependencies();
  if (reason) {
    const ok = installDependencies(reason, 'ensure');
    // 目录整个缺失时装不上就是不可用，退出；只是锁文件变了而补装失败（多为离线）时，
    // 带着现有依赖继续——指纹不写，下次启动重试。可用性优先，但日志说明依赖可能落后于锁文件。
    if (!ok && !existsSync(resolve(zcodeRoot, 'node_modules'))) process.exit(1);
    if (!ok) log('ensure', '依赖补装未完成:继续使用现有依赖(可能与锁文件不一致,联网后重试会自动补装)');
    // 依赖补装失败不更新产物戳记：下次启动产物指纹不匹配会重建，与依赖状态一并收敛。
  }
  requireDependencyPatchesIntact('ensure');
  const fingerprint = currentFingerprint();
  const stampPath = resolve(serverEntry, '..', STAMP_NAME);
  const artifacts = entryArtifacts(serverEntry);
  const status = buildStatus(artifacts, stampPath, fingerprint, artifactsDigest(artifacts));
  if (status === 'fresh') {
    log('ensure', '依赖与构建产物已就绪(构建指纹与产物内容均与戳记一致)');
  } else {
    log('ensure', `packages/server ${STALE_LABELS[status]},执行最小面构建`);
    run('pnpm', ['--filter', '@zcode/server', 'run', 'build'], { env: { ...process.env, ELECTRON_SKIP_BINARY_DOWNLOAD: '1' } });
    // 分块名含内容哈希:构建后的分块集合可能与构建前不同,戳记按构建后的产物重取。
    writeStamp(stampPath, stampText(fingerprint, artifactsDigest(entryArtifacts(serverEntry))));
  }
  // v3.16.1 起上游在 apps/zcode-cli/packages/zcode-cua-plugin 自带 CUA 载荷，
  // seed 经 rootCandidate "../zcode-cua-plugin" 直接命中，无需再往 cli/dist staging。
}

async function serve() {
  await ensure();
  if (await portListening(ENGINE_PORT)) {
    log('serve', `:${ENGINE_PORT} 已被监听,引擎已在跑,跳过拉起(幂等)`);
    return;
  }
  // 预装文档工具注入（P1）：检测到桌面版预装入口目录→经补丁 015 的环境变量入口
  // ZCODE_PREINSTALLED_TOOLS_BIN_DIR 交给引擎（引擎 resolveSpawnEnv 向 Agent 下发
  // 变量与 PATH 前缀，随 Bash 快照与工具环境生效）；未检测到则不设、不报错
  // （离线机/无桌面版机器行为不变，插件走上游回退规则）。日志两态都留，便于排查。
  const engineHome = process.env.HOME || homedir();
  const preinstalled = preinstalledToolsEnv(engineHome);
  if (preinstalled) log('serve', `预装文档工具注入：bin=${preinstalled.binDir}（经 ZCODE_PREINSTALLED_TOOLS_BIN_DIR 交引擎下发）`);
  else log('serve', '未检测到桌面版预装工具目录，不注入（插件回退系统已有程序）');
  log('serve', `拉起 zcode 引擎服务: node ${serverEntry}`);
  const child = spawn(process.execPath, [serverEntry], {
    cwd: zcodeRoot,
    stdio: 'inherit',
    env: { ...process.env, ...(preinstalled ? { ZCODE_PREINSTALLED_TOOLS_BIN_DIR: preinstalled.binDir } : {}) },
  });
  child.on('error', (err) => { console.error(`[zcode-engine:serve] 启动失败: ${err.message}`); process.exit(1); });
  const ok = await waitForPort(ENGINE_PORT, 30000);
  log('serve', ok ? `引擎服务就绪 :${ENGINE_PORT}(WS 通道)` : `30s 内未探测到 :${ENGINE_PORT}(可能仍在启动,进程继续前台托管)`);
  child.on('close', (code, signal) => {
    if (signal) process.kill(process.pid, signal);
    else process.exit(code ?? 0);
  });
  // 前台常驻:await 永不 resolve,由 close 退出
  await new Promise(() => {});
}

// install-cli：构建分叉 CLI 并安装到 ~/.hermes/ycode/zcode.cjs——ACP 桥
// （zcode-acp-server）的引擎身份正身。桥以 [node, ZCODE_BIN, 'app-server',
// '--stdio'] 形式 spawn（resolve.js 头注释），.cjs 路径即可，无需可执行位。
// 安装位在 ~/.hermes 下与 hermes 运行时同域；重跑即覆盖更新（幂等）。
const CLI_ENTRY = resolve(zcodeRoot, 'apps/zcode-cli/packages/cli/dist/zcode.cjs');

// 分叉 CLI 的构建命令只在这里定义：本脚本与回归矩阵的 yc-cli-build 面都用它，
// 守门测试（scripts/__tests__/regression-matrix.test.ts）比对两处，改一端必改另一端。
// 命令在 apps/zcode-cli 工作区执行（turbo.json 在该层），二进制借用 monorepo 根的
// node_modules/.bin/turbo（app 层 PATH 无 turbo，实测）。
export const CLI_BUILD = {
  cwd: 'apps/zcode-cli',
  turbo: 'node_modules/.bin/turbo',
  argv: ['run', 'build', '--filter=@zcode/cli...'],
  env: { ELECTRON_SKIP_BINARY_DOWNLOAD: '1' },
};

async function ensureCli() {
  requireZcodeInjected('install-cli');
  const reason = missingDependencies();
  if (reason) {
    const ok = installDependencies(reason, 'install-cli');
    if (!ok && !existsSync(resolve(zcodeRoot, 'node_modules'))) process.exit(1);
  }
  requireDependencyPatchesIntact('install-cli');
  const fingerprint = currentFingerprint();
  const stampPath = resolve(CLI_ENTRY, '..', STAMP_NAME);
  // 分叉 CLI 是单文件包(zcode.cjs 装到部署位后旁边没有任何同目录文件),产物集合只有它自己。
  const status = buildStatus([CLI_ENTRY], stampPath, fingerprint, artifactsDigest([CLI_ENTRY]));
  if (status === 'fresh') {
    log('install-cli', '分叉 CLI 构建产物已就绪(构建指纹与产物内容均与戳记一致)');
    return;
  }
  // CLI 依赖工作区包（@zcode/core、@zcode/i18n 等）的 dist——必须按依赖闭包
  // 构建（见 CLI_BUILD 的 --filter）。
  log('install-cli', `分叉 CLI ${STALE_LABELS[status]},按依赖闭包构建`);
  const turboBin = resolve(zcodeRoot, CLI_BUILD.turbo);
  if (existsSync(turboBin)) {
    run(turboBin, CLI_BUILD.argv, { cwd: resolve(zcodeRoot, CLI_BUILD.cwd), env: { ...process.env, ...CLI_BUILD.env } });
  } else {
    run('pnpm', ['--filter', '@zcode/cli', 'build'], { env: { ...process.env, ...CLI_BUILD.env } });
  }
  writeStamp(stampPath, stampText(fingerprint, artifactsDigest([CLI_ENTRY])));
}

async function installCli() {
  await ensureCli();
  const { copyFileSync, mkdirSync } = await import('node:fs');
  const { homedir } = await import('node:os');
  const destDir = resolve(homedir(), '.hermes', 'ycode');
  const dest = resolve(destDir, 'zcode.cjs');
  mkdirSync(destDir, { recursive: true });
  copyFileSync(CLI_ENTRY, dest);
  log('install-cli', `已安装分叉 CLI: ${dest}(ACP 桥设 ZCODE_BIN=${dest} 即用)`);
}

// 直跑守卫:测试 import 本模块(断言构建指纹判定)不触发安装/构建/拉起。
const isEntry = isDirectRun(import.meta.url);
const mode = process.argv[2] ?? 'serve';
if (isEntry && mode === 'ensure') await ensure();
else if (isEntry && mode === 'serve') await serve();
else if (isEntry && mode === 'install-cli') await installCli();
else if (isEntry && mode === 'dep-patches') {
  // 只核对：不触发安装、构建与部署，给人排查与守门用例用。补丁登记的包不在也算不完整。
  const state = dependencyPatchState({ requireInstalled: true });
  for (const line of describeDependencyPatchState(state)) console.log(`[zcode-engine:dep-patches] ${line}`);
  if (!state.ok) {
    console.error('[zcode-engine:dep-patches] 把 vendor/zcode/node_modules 改名移开后重跑（ensure 会按锁文件重装；原样重装会把补丁重复打到已打过补丁的文件上）');
    process.exit(1);
  }
}
else if (isEntry && mode === 'deps') {
  // 回归矩阵五个引擎面的准备步（2026-12-08，规格 2026-12-08-dependency-patch-double-apply-guard）：
  // 依赖没就绪才装——锁文件没变就原样重装，pnpm 会把 @ai-sdk 两个包的依赖补丁再打一遍（实测：
  // 首次安装 1 处，原样再装 2 处，之后停在 2；换锁文件安装会先还原再打，回到 1 处）。装没装都核对
  // 依赖补丁完整性，不完整退出 1，后面的构建面不构建。
  requireZcodeInjected('deps');
  const reason = missingDependencies();
  if (reason) {
    if (!installDependencies(reason, 'deps')) {
      console.error('[zcode-engine:deps] 依赖装不上，后面的引擎面不构建');
      process.exit(1);
    }
  } else {
    log('deps', '依赖已就绪(锁文件未变),不重复安装');
  }
  // 核对结果总是打一行总数：回归日志里看得出「这一步真核对了」；可自愈的问题（重复应用、
  // 目标文件不在、补丁登记的包不在）先自愈一次再判定，仍不过才退出 1——持续集成 Ycode 作业实测
  // pnpm 会在装过的树上把补丁再打一遍，第二个面起全被挡住就不是守门而是挡路。
  let state = dependencyPatchState({ requireInstalled: true });
  if (!state.ok && healDependencyPatches(state, 'deps')) {
    state = dependencyPatchState({ requireInstalled: true });
  }
  console.log(`[zcode-engine:deps] ${describeDependencyPatchState(state)[0]}`);
  if (!state.ok) refuseBrokenDependencyPatches(state, 'deps');
}
else if (isEntry) { console.error(`未知参数: ${mode}(可用 ensure|serve|install-cli|deps|dep-patches)`); process.exit(1); }
