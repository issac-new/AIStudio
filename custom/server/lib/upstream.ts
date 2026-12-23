// custom/server/lib/upstream.ts
// 上游模块的运行期加载（2026-10-28 K17；2026-12-23 复盘批调整次序）：
//
// 背景：custom 侧有若干 `require('../../../../upstream/hermes-studio/…')`。这个字面量是
// **构建期契约**——`vendor/hermes-studio/scripts/build-server.mjs` 的 esbuild 插件
// （补丁 525/663 `overlay-upstream-escape`）按 `(../)+upstream/<tree>/` 前缀把模块重锚进包体，
// 打包产物里这些 require 被静态内联，不依赖运行期路径。
//
// 同一字面量在开发态（ts-node、vitest）按文件真实位置解析，上溯到检出之外：纯单仓检出
// 直接抛 ENOENT；有历史兄弟目录 `<检出>/../upstream/` 的机器上才解析得到。linked worktree
// 里更隐蔽——`<检出>/../upstream` 落到 `.claude/worktrees/upstream`，那是通向主检出的垫片，
// 上五级的字面量会加载到**主检出**的 vendor，读到的不是本树的代码（2026-12-23 复盘批变更 6
// 实测：原生命由远程工作区两处、IDE 启动引擎产物一处）。
//
// 因此加载器按模块自身形态分两种次序：
//   - 开发态（本模块以源码形态位于某检出的 custom/ 下）：先按解析序取**当前检出**的树，
//     取不到或加载失败再走字面量。
//   - 打包产物（本模块位于 dist 里）：字面量已被内联，走字面量，失败再按解析序回退。
// 解析序与 AGENTS.md 规则 9 一致：显式 env（OVERLAY_UPSTREAM_ROOT）→ 仓内 vendor →
// 仓内 upstream → 兄弟 ../upstream。
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'

let cachedRepoRoot: string | null = null

/** 从 start 起上溯找本仓仓根（package.json 的 name 为 aistudio）；找不到返回 null。 */
export function findRepoRoot(start: string = process.cwd()): string | null {
  let dir = resolve(start)
  for (let i = 0; i < 12; i += 1) {
    const pkg = join(dir, 'package.json')
    if (existsSync(pkg)) {
      try {
        if (JSON.parse(readFileSync(pkg, 'utf8')).name === 'aistudio') return dir
      } catch { /* 坏 package.json 继续上溯 */ }
    }
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return null
}

/**
 * 本模块以源码形态所在的检出：moduleDir 位于某检出的 custom/ 之下才算（ts-node、vitest）。
 * 打包产物的 __dirname 在 dist 里——哪怕 dist 还在仓内、上溯也找得到仓根——返回 null。
 * 开发态判定因此不能写成「找到了仓根」。
 */
export function sourceRepoRoot(moduleDir: string = __dirname): string | null {
  const root = findRepoRoot(moduleDir)
  return root !== null && moduleDir.startsWith(join(root, 'custom') + sep) ? root : null
}

/**
 * 解析根用的仓根。开发态锚定模块位置：serve-server 以 vendor 树为子进程 cwd（用 cwd 会
 * 解析到 vendor/vendor），别的入口 cwd 可能在仓外；打包态才按 cwd 上溯。都找不到时回落
 * cwd，让候选路径带着可见的位置失败。OVERLAY_REPO_ROOT 可显式覆盖（容器/异常布局）。
 */
export function repoRoot(): string {
  if (cachedRepoRoot) return cachedRepoRoot
  const env = process.env.OVERLAY_REPO_ROOT?.trim()
  cachedRepoRoot = env ? resolve(env) : sourceRepoRoot() ?? findRepoRoot(process.cwd()) ?? process.cwd()
  return cachedRepoRoot
}

/** 上游树候选根（按优先级）：显式 env → 仓内 vendor → 仓内 upstream → 兄弟 upstream */
export function upstreamRoots(tree: string): string[] {
  const roots: string[] = []
  const env = process.env.OVERLAY_UPSTREAM_ROOT?.trim()
  if (env) roots.push(resolve(env, tree))
  const repo = repoRoot()
  roots.push(join(repo, 'vendor', tree))
  roots.push(join(repo, 'upstream', tree))
  roots.push(resolve(repo, '..', 'upstream', tree))
  return roots
}

/** 解析某树内文件的绝对路径（不存在时返回首选候选，便于错误信息指向具体文件） */
export function upstreamFile(tree: string, ...segments: string[]): string {
  const roots = upstreamRoots(tree)
  for (const root of roots) {
    const p = join(root, ...segments)
    if (existsSync(p) || existsSync(`${p}.ts`) || existsSync(`${p}.js`)) return p
  }
  return join(roots[0], ...segments)
}

/** 逐个尝试，全失败时抛第一个错误（它指向解析序里的具体文件，比字面量的报错可读）。 */
export function firstThatLoads<T>(attempts: Array<() => T>): T {
  let firstError: unknown
  for (const [index, attempt] of attempts.entries()) {
    try {
      return attempt()
    } catch (e) {
      if (index === 0) firstError = e
    }
  }
  throw firstError
}

/** 两种加载次序：开发态解析序在前，打包态字面量在前。 */
export function loadOrder(sourceForm: boolean): Array<'resolved' | 'literal'> {
  return sourceForm ? ['resolved', 'literal'] : ['literal', 'resolved']
}

/**
 * 上游模块加载，次序见头注。
 * `loadLiteral` 必须是**含字面量 require 的箭头函数**，否则打包期无法解析。
 */
export function loadUpstreamModule<T>(loadLiteral: () => T, tree: string, ...segments: string[]): T {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const loaders = { resolved: (): T => require(upstreamFile(tree, ...segments)) as T, literal: loadLiteral }
  return firstThatLoads(loadOrder(sourceRepoRoot() !== null).map((which) => loaders[which]))
}
