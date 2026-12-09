// overlay/scripts/build-dmg.mjs
// 编排完整 DMG 打包流程：
//   1. inject patches → upstream
//   2. build:full (用 overlay vite config 构建 web UI → upstream dist/)
//   3. electron-builder 打包 DMG（跳过上游 npm run build，避免覆盖 dist/）
//
// 用法: node scripts/build-dmg.mjs [--mac | --win | --linux]
//   默认: --mac (arm64 DMG + zip)

import { execSync } from 'child_process';
import { existsSync } from 'fs';
import { resolve } from 'path';
// 上游根解析单一事实源（P1 Task 6）：env > 仓内 vendor > 旧兄弟 upstream（realpath）。
// 旧实现无 vendor 分支——单仓全新克隆（无 ../upstream 兄弟）下 DMG 打包目标必落空。
import { resolveUpstreamRoots } from './platform/lib/upstream-root.mjs';
import { treeGitCtx } from './inject.mjs';

const overlayRoot = resolve(import.meta.dirname, '..');
const upstream = resolveUpstreamRoots(overlayRoot).hermesStudioRoot;
const desktopDir = resolve(upstream, 'packages/desktop');

const platform = process.argv.includes('--win') ? 'win'
  : process.argv.includes('--linux') ? 'linux'
  : 'mac';

// 签名禁用（2026-09-19）：本机 Apple Development 证书（plusprimer@me.com）已被
// Apple 吊销，签出的包在执行时被 AMFI 在线校验 SIGKILL（症状=open 报 Launch
// failed / posix 163、直接跑二进制 exit 137）。用户分发惯例本就是 unsigned
// 安装，故固定禁用自动发现签名；恢复签名需先换有效证书并移除本环境变量。
process.env.CSC_IDENTITY_AUTO_DISCOVERY = 'false';

const electronBuilderFlags = {
  // mac：identity=null 显式 ad-hoc（Apple Development 证书已吊销，见上注）；分发签名恢复时移除。
  // win：--x64 必带——electron-builder 缺省取宿主 arch（arm64 mac 上出 arm64 win 包必废）。
  mac: '--mac --publish never -c.mac.identity=null -c.mac.icon=build/icon.icns',
  win: '--win --x64 --publish never',
  linux: '--linux --publish never',
}[platform];

function run(cmd, cwd, label) {
  console.log(`\n[build-dmg] ▶ ${label}`);
  execSync(cmd, { cwd, stdio: 'inherit' });
}

// === Step -1: Clean（上一轮注入残留会卡 inject 的 dirty-check，先反向还原）
// clean 非零一律中止：inject --clean 在 8647 有服务在听时拒绝执行（防运行进程与树状态
// 分裂，2026-10-13 事故闸）。此前这里吞掉非零继续，紧接着的 tracked restore 照样在带服
// 状态下改写 vendor 树——把那道闸整个绕开（2026-12-09 批一变更 10）。
try {
  run('node scripts/inject.mjs --clean', overlayRoot, 'clean previous inject state');
} catch {
  console.error('[build-dmg] 中止：inject --clean 非零退出，原因见上方输出（8647 有服务在听时会拒绝清理）。');
  console.error('[build-dmg] vendor 树未改动。请先停服再打包；确需带服清理时显式设 OVERLAY_ALLOW_LIVE_CLEAN=1。');
  process.exit(1);
}
// clean 后可能残留 untracked patch 产物（旧版 clean 不删），统一清点。
// tracked restore 复用 treeGitCtx 语义（P1 Task 6）：vendor 子树无自身 .git——裸
// `git checkout -- .` 只在自持 .git 树成立；vendor 模式经外仓 pathspec 还原，
// 无任何 git 上下文（env 指向裸目录）时跳过（restore 对非 git 树无意义）。
{
  const c = treeGitCtx(upstream);
  if (c.relPrefix) {
    run(`git checkout -- "${c.relPrefix}"`, c.gitCwd, 'restore upstream tracked files (vendor pathspec)');
  } else if (existsSync(resolve(upstream, '.git'))) {
    run('git checkout -- .', upstream, 'restore upstream tracked files');
  } else {
    console.log('[build-dmg] 目标树无 git 上下文（裸目录注入树），跳过 tracked restore');
  }
}
// 隔离模式（OVERLAY_UPSTREAM_ROOT 显式指定 = 一次性构建树）追加硬还原：
// inject --clean 对「补丁新建文件」的反向剥离不完整——同树二连跑（mac 后跑 win）
// 时 024 号类创建型补丁的产物残留必撞 "already exists"（2026-10-15 三目标轮⑯两
// 连实测）。共享树缺省模式不做硬清（非 inject 的 untracked 件不归构建流处置）。
if (process.env.OVERLAY_UPSTREAM_ROOT?.trim()) {
  run('git clean -fde node_modules', upstream, 'isolated mode: hard-clean untracked (keep node_modules)');
}

// === Step 0: ensure-injected（P1 Task 6 起：注入前置走 ensure 主链）===
// Step -1 已 clean（无清单净树）→ ensure 判定未注入后经 inject 主链全量重放，
// 与裸 inject 等效但复用同一守门（失败/partial 非零即中止打包，不静默续跑）。
run('node scripts/ensure-injected.mjs', overlayRoot, 'ensure-injected → inject patches → upstream');

// === Step 0.5: v0735-fixes 类型修复（2026-10-16 v0.7.36 轮接线）===
// inject 只落补丁；apply.sh 的 mimo 级联/类型断言是 post-inject 树手术（Step -1 的
// checkout 会抹掉上轮残留），不接进编排则每次出包都缺这批修复。脚本已幂等
// （v0.7.36 上游自带条目自动跳过），同树两连跑（mac→win）安全。
run(`HERMES_STUDIO_ROOT=${JSON.stringify(upstream)} bash ${JSON.stringify(resolve(overlayRoot, 'scripts/v0735-fixes/apply.sh'))}`, overlayRoot, 'v0735-fixes type fixes (post-inject)');

// === Step 1: Full web UI build (client + server, 用 overlay vite config) ===
// 关键: 使用 build.mjs (overlay config)，而不是上游的 npm run build
// 幂等前置：上轮构建的 Step 3.5 已把根 node_modules 裁剪为生产态，vite/tsc 缺席，
// 先补装开发依赖（已就绪时 npm install 近乎空转）。
try {
  execSync(`node -e "require.resolve('vite/package.json', { paths: [${JSON.stringify(upstream)}] })"`, { stdio: 'ignore' });
} catch {
  run('npm install --no-audit --no-fund', upstream, 'root node_modules → dev deps restored (post-prune idempotency)');
}
run('node scripts/build.mjs', overlayRoot, 'build:full (overlay config → dist/client + dist/server)');

// === Step 2: Desktop deps ===
run('npm ci --prefix packages/desktop --no-audit --no-fund', upstream, 'desktop:install');

// === Step 3: Build desktop main process (tsc) ===
run('npm run build:main', desktopDir, 'build desktop main process (tsc)');

// === Step 3.5: 仓库根 node_modules 生产化 ===
// electron-builder 的 extraResources 把仓库根 node_modules 整拷进包内 webui/node_modules，
// 约定它是"已裁剪的生产依赖"（上游 CI 以 --omit=dev 安装）。本机开发轮会把 vite/vitest/
// playwright 等开发依赖装回根目录（实测 14GB），不裁剪则产物膨胀到 14GB（0.7.24 时代的
// 2-3GB 巨型产物即此病灶）。构建在 build:full 之后，vite/tsc 已用完，此处裁剪安全。
// 副作用：裁剪后上游根目录缺开发依赖，下轮开发/构建前需在上游根 `npm install` 还原。
run('npm prune --omit=dev --no-audit --no-fund', upstream, 'root node_modules → production-only');

// === Step 4: electron-builder 打包 ===
// 直接用 electron-builder，不经过 upstream npm run dist（避免其 npm run build 覆盖 dist/）
run(`npx electron-builder ${electronBuilderFlags}`, desktopDir, `electron-builder ${electronBuilderFlags}`);

console.log(`\n[build-dmg] ✓ DMG 打包完成: upstream/hermes-studio/packages/desktop/release/`);
console.log('  包含 overlay 全部自定义组件（@/custom + patches）');
