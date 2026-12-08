// overlay 测试权威配置。
// 与 vite.config.overlay.ts（构建期，inject 生成）平行，互不依赖：
//   - 构建 config 由 scripts/inject.mjs 派生，被 .gitignore 忽略
//   - 本文件手写、入库、随 overlay 仓库跟踪
// ⚠️ 若 alias 需调整，两处保持同步（见下方 alias 块注释）。
//
// 设计依据：docs/superpowers/specs/2026-06-22-cockpit-techdebt-batch0-testinfra-design.md
import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'
import { resolve } from 'path'
import { existsSync } from 'node:fs'

// overlay 根（本文件所在目录）。
const overlayRoot = __dirname
// 上游 client src：@ 兜底 alias 的目标（@/api、@/views 等解析到上游）。
// 优先级与 inject.mjs 一致（2026-10-24 单仓整合起 inject 目标=vendor/，测试兜底
// 必须跟随，否则读到整合前旧 upstream 树——146 文件级解析失败实录）：显式
// OVERLAY_UPSTREAM_ROOT（私有上游隔离）＞ vendor 基线 ＞ 共享 ../upstream（远端
// vendor 模式回退）。vendor 路径缺 hermes-studio 时说明检出异常，走旧回退。
const envUpstream = process.env.OVERLAY_UPSTREAM_ROOT?.trim()
const vendorUpstream = resolve(overlayRoot, 'vendor')
const fallbackUpstream = envUpstream
  ? resolve(envUpstream)
  : existsSync(resolve(vendorUpstream, 'hermes-studio'))
    ? vendorUpstream
    : resolve(overlayRoot, '..', 'upstream')
const upstreamRoot = fallbackUpstream
const upstreamClientSrc = resolve(upstreamRoot, 'hermes-studio/packages/client/src')

// 测试子进程并发上限（2026-12-08 批五 D2，N38-16 根治候选的配置层落地）：
// 此前并发 4 只在回归入口生效（scripts/regression-matrix.mjs），直接 npm test
// 在高负载机上会复现 worker RPC onTaskUpdate 超时。默认与回归入口同值 4；
// VITEST_MAX_FORKS/VITEST_MAX_THREADS/VITEST_MAX_WORKERS 环境变量仍可覆盖
// （回归入口注入的就是这三个变量，显式读取保证配置层不压掉调用方意图）。
const envWorkers = process.env.VITEST_MAX_WORKERS?.trim()
const maxForks = Number(process.env.VITEST_MAX_FORKS?.trim() || envWorkers || 4) || 4
const maxThreads = Number(process.env.VITEST_MAX_THREADS?.trim() || envWorkers || 4) || 4

export default defineConfig({
  plugins: [vue()],
  // 上游 stores（app.ts 等）读 vite 构建期注入的 __APP_VERSION__；测试链无该
  // define 时 import 即 ReferenceError（2026-09-19 v12：WorkbenchView 静态引
  // ChatView → chat store 链首次在 vitest 命中）。
  define: {
    __APP_VERSION__: JSON.stringify('test'),
  },
  resolve: {
    // ⚠️ 与 vite.config.overlay.ts 的 alias 数组保持同步。
    // 数组形式按声明顺序匹配——更具体的前缀（@/custom）必须在兜底（@）之前，
    // 否则 '@' 会先吃掉 '@/custom/...'（对象形式 alias 不保证顺序，故用数组）。
    alias: [
      { find: '@/custom', replacement: resolve(overlayRoot, 'custom/client') },
      { find: '@custom', replacement: resolve(overlayRoot, 'custom/client') },
      // @ 兜底指向上游 client src
      { find: '@', replacement: upstreamClientSrc },
    ],
  },
  test: {
    // 只跑 overlay 自己的测试，不混跑 upstream 的 tests/**。
    // scripts/ 纳入：构建/校验脚本（verify-dist 等）的反向测试同属 overlay 自有
    // 测试面（2026-10-16 安全轮 M8 出厂口令门禁测试首个落点）。
    include: ['custom/**/*.test.ts', 'scripts/**/*.test.ts'],
    setupFiles: [resolve(overlayRoot, 'custom/client/test/setup.ts')],
    // environment 由各测试文件头部的 // @vitest-environment jsdom 指令按需指定；
    // store 级测试无需 DOM，config 层不强制全局 environment 以减少开销。
    // 重型 UI 挂载/动态 import 用例在并发负载下 5s 默认超时不稳定（2026-10-18 实测两例
    // 无关挂载超时）；2026-11-05 主树全量 8030 用例实测 20s 仍有两例超时（raci 卡片渲染
    // 与 stage-tab loader；单跑均过、全量并发下超），统一 30s；断言不变，真实挂起仍会失败。
    testTimeout: 30000,
    // vitest 3.2.7 两种进程池（forks/threads）各自的并发键；单例超时（上行）与
    // 并发上限分开调，不拿调回无上限当超时修法（spec 2026-12-08-client-shell-unify 异常与恢复）。
    poolOptions: {
      forks: { maxForks },
      threads: { maxThreads },
    },
    // 覆盖率（v0.4 治理可信度修复）：只统计 overlay 源文件，不统计测试/上游。
    // 全局阈值留 0——真正的门槛是 scripts/coverage-changed.mjs 的改动行 ≥70%，
    // 避免用全仓覆盖率掩盖新代码零测试。
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      reportsDirectory: 'coverage',
      include: ['custom/server/**/*.ts', 'custom/client/**/*.ts', 'custom/client/**/*.vue'],
      exclude: ['**/__tests__/**', '**/*.test.ts', '**/dist/**', 'custom/client/test/**'],
      thresholds: { lines: 0, functions: 0, branches: 0, statements: 0 },
    },
  },
})
