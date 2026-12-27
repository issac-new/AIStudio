// overlay/custom/server/loop/engine/worktree-manager.ts
import { execFile } from 'child_process'
import { existsSync, promises as fs, realpathSync, statSync } from 'fs'
import { resolve } from 'path'
import { promisify } from 'util'
import type { TaskContract } from '../types'
import { resolveLoopBaseDir } from '../paths'

const execFileAsync = promisify(execFile)
const MAX_WORKTREES = 20

// git 只读查询的输出上限与超时：超时、超限或命令失败一律按「状态不明」处理，保留不删。
const GIT_QUERY_TIMEOUT_MS = 15_000
const GIT_QUERY_MAX_BUFFER = 4 * 1024 * 1024

// 进行中的 git 操作在工作树的 git 目录里留下的状态文件；任一存在即视为中途状态，不自动清理。
const PAUSED_GIT_MARKERS = [
  'rebase-merge', 'rebase-apply', 'MERGE_HEAD', 'MERGE_AUTOSTASH',
  'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'sequencer', 'BISECT_LOG',
] as const

/** 保留（或复用）一棵已有工作树的原因。locked 只出现在复用结果里：树是干净的但注销不了（多半被 lock）。 */
export type WorktreeKeepReason = 'dirty' | 'paused' | 'unmerged' | 'unknown' | 'locked'

export interface WorktreeEnsureResult {
  worktreeId: string
  /** true 表示复用了已有的工作树（有未提交改动、处于中途状态或注销不了），没有重建。 */
  reused: boolean
  /** 复用时说明原因，界面据此提示「上一轮的改动还在」之类；重建成功时不带。 */
  reusedReason?: WorktreeKeepReason
}

export class WorktreeRemovalError extends Error {
  constructor(
    readonly code: 'still_registered' | 'dirty_rebuild',
    message: string,
  ) {
    super(message)
    this.name = 'WorktreeRemovalError'
  }
}

/** 链接工作树的标志：根目录下的 .git 是文件而不是目录。 */
function isLinkedWorktree(wtPath: string): boolean {
  try {
    return statSync(resolve(wtPath, '.git')).isFile()
  } catch {
    return false
  }
}

/** 路径归一：存在的取真实路径（macOS 的 /var 与 /private/var 之类），大小写不敏感的平台再转小写。 */
function normalizePath(p: string): string {
  let abs = resolve(p)
  try {
    abs = realpathSync(abs)
  } catch { /* 路径不存在时保留解析结果 */ }
  return process.platform === 'linux' ? abs : abs.toLowerCase()
}

export interface WorktreeRepoOpts {
  /** git 主仓根;缺省 process.cwd()(引擎 dev 语义不变)。
   *  IDE worktree 端点显式传 repoRoot,保证建/绑/回收落在同一 repo 的
   *  .loop/worktrees(此前 create 落 cwd、bind 取 repo,两路径分叉)。 */
  repoRoot?: string
  /** 起点提交（缺省主仓 HEAD）：分叉重建时传检查点记下的提交号（2026-12-19 L057）。 */
  commit?: string
  /** 工作树落点的根（含 worktrees/ 的那一级）。缺省随 repoRoot 或引擎 base；
   *  分叉重建时显式传源树所在的根，并与 repoRoot 分开给——主仓与落点不必是同一个目录。 */
  baseDir?: string
}

/**
 * loop 工作树管理。生命周期纪律（2026-12-27 吸收 L063，Multica、T3 Code、cospan 三家独立指出）：
 *  - 删除只经 git 通道：先 `git worktree remove`，失败再 `prune`，之后仍处于注册状态（含被 lock）
 *    就报错保留目录，绝不裸删已登记的树——裸删会留下「目录没了、注册还在」的残注册，
 *    并击穿把该目录当工作目录的会话（与仓规「清理一律走 git 通道」同一条红线）。
 *  - 自动清理（超龄清理与数量上限淘汰）跳过有未提交改动、处于 rebase/merge 等中途状态、
 *    游离 HEAD 上有不在任何本地分支的提交（已提交未合并的工作）、或状态判定失败的工作树；
 *    单棵回收失败只告警，不中断其余的清理。
 *  - 重建遇到已有的脏树时复用而不是抹掉：返修轮因此保住上一轮的改动。指定了起点提交的
 *    重建不复用（无法保证落点），直接报错交调用方处理。干净但注销不了的树（被 lock）同理。
 */
export class WorktreeManager {
  // 缺省经 resolveLoopBaseDir:cwd 可写时等价 '.loop'(dev 语义不变),
  // 不可写(Windows 打包态落只读目录)时降级 homedir,详见 loop/paths.ts。
  constructor(private baseDir: string = resolveLoopBaseDir()) {}

  // create/remove 的落点锚（repoRoot 显式时落 repoRoot/.loop，否则引擎缺省 base）
  private baseFor(opts: WorktreeRepoOpts): string {
    if (opts.baseDir) return resolve(opts.baseDir)
    return opts.repoRoot ? resolve(opts.repoRoot, '.loop') : this.baseDir
  }

  async create(contract: TaskContract, opts: WorktreeRepoOpts = {}): Promise<string> {
    return this.createAt(contract.id.replace('task/', 'wt-'), opts)
  }

  /** 按给定工作树号建树；目录名由调用方定（分叉重建用派生名，免得覆盖源运行的工作树）。 */
  async createAt(worktreeId: string, opts: WorktreeRepoOpts = {}): Promise<string> {
    return (await this.ensureAt(worktreeId, opts)).worktreeId
  }

  /**
   * 确保工作树就位。已有同名树时：未登记的普通目录直接清掉重建；已登记且干净的经 git 通道
   * 回收后重建；有未提交改动或处于中途状态的直接复用（返回 reused:true）。
   */
  async ensureAt(worktreeId: string, opts: WorktreeRepoOpts = {}): Promise<WorktreeEnsureResult> {
    const repoRoot = opts.repoRoot ?? process.cwd()
    const base = this.baseFor(opts)
    const wtPath = resolve(base, 'worktrees', worktreeId)

    // Prune if at max（与 create 同一 base：repoRoot 流此前扫错目录，上限永不生效）
    await this.pruneOldWorktrees(opts)
    await fs.mkdir(resolve(base, 'worktrees'), { recursive: true })

    if (existsSync(wtPath)) {
      const registered = isLinkedWorktree(wtPath) || (await this.isRegistered(wtPath, repoRoot)) === true
      if (!registered) {
        await fs.rm(wtPath, { recursive: true, force: true })
      } else {
        const keep = await this.keepReason(wtPath)
        if (keep !== null) {
          if (opts.commit) {
            throw new WorktreeRemovalError(
              'dirty_rebuild',
              `已有工作树有未提交改动或处于中途状态（${keep}），不能按指定提交重建：${wtPath}`,
            )
          }
          return { worktreeId, reused: true, reusedReason: keep }
        }
        try {
          await this.remove(worktreeId, opts)
        } catch (err) {
          // 树是干净的却注销不了（多半被 lock）：不指定起点提交时就复用它；指定了则无法保证落点，原样报错
          if (opts.commit) throw err
          return { worktreeId, reused: true, reusedReason: 'locked' }
        }
      }
    }

    // Create detached-HEAD worktree(-C 显式锚定主仓,不再依赖 server cwd 恰好是仓库)
    await execFileAsync('git', ['-C', repoRoot, 'worktree', 'add', '--detach', wtPath, opts.commit ?? 'HEAD'], { windowsHide: true })

    // Copy .worktreeinclude files
    await this.copyIncludedFiles(wtPath, repoRoot, base)

    return { worktreeId, reused: false }
  }

  /**
   * 回收工作树（人的明确操作或自动清理共用）。已登记的树只经 git 通道注销，注销后仍有注册
   * （含被 lock）时报错并保留目录；从未登记的普通目录直接清。
   */
  async remove(worktreeId: string, opts: WorktreeRepoOpts = {}): Promise<void> {
    const repoRoot = opts.repoRoot ?? process.cwd()
    const base = this.baseFor(opts)
    const wtPath = resolve(base, 'worktrees', worktreeId)
    // 目录不在：无事可做。但注册可能还在（目录被手工删掉的残留），清掉死注册，
    // 免得下次按同名建树被 git 以「已注册」拒绝
    if (!existsSync(wtPath)) {
      if ((await this.isRegistered(wtPath, repoRoot)) === true) await this.pruneRegistry(repoRoot)
      return
    }
    const registered = isLinkedWorktree(wtPath) || (await this.isRegistered(wtPath, repoRoot)) === true
    if (!registered) {
      await fs.rm(wtPath, { recursive: true, force: true })
      return
    }
    try {
      await execFileAsync('git', ['-C', repoRoot, 'worktree', 'remove', '--force', wtPath], { windowsHide: true })
    } catch { /* 进入下方复核：失败原因可能是被 lock，也可能是注销成功但目录留了残文件 */ }
    if (!existsSync(wtPath)) return
    // rm 兜底前先清死注册，再确认已无注册；仍在注册就报错保留，绝不强删
    await this.pruneRegistry(repoRoot)
    if (isLinkedWorktree(wtPath) || (await this.isRegistered(wtPath, repoRoot)) !== false) {
      throw new WorktreeRemovalError(
        'still_registered',
        `工作树仍处于 git 注册状态（可能被 lock），拒绝强删目录：${wtPath}；请先 git worktree unlock 后经 git worktree remove 回收`,
      )
    }
    await fs.rm(wtPath, { recursive: true, force: true })
  }

  async cleanupStale(maxAgeMs: number = 24 * 60 * 60 * 1000, opts: WorktreeRepoOpts = {}): Promise<void> {
    const worktreesDir = resolve(this.baseFor(opts), 'worktrees')
    if (!existsSync(worktreesDir)) return
    const entries = await fs.readdir(worktreesDir)
    const now = Date.now()
    for (const entry of entries) {
      const p = resolve(worktreesDir, entry)
      try {
        const stat = await fs.stat(p)
        if (now - stat.mtimeMs > maxAgeMs) {
          if (await this.shouldKeep(p)) continue
          await this.remove(entry, opts)
        }
      } catch {}
    }
  }

  /** 自动清理前的保留判定：已登记的树有未提交改动、处于中途状态，或判定失败（状态不明）都保留。 */
  private async shouldKeep(wtPath: string): Promise<boolean> {
    if (!isLinkedWorktree(wtPath)) return false
    return (await this.keepReason(wtPath)) !== null
  }

  /** 保留原因；干净、无中途状态且提交都在本地分支上返回 null。 */
  private async keepReason(wtPath: string): Promise<WorktreeKeepReason | null> {
    let gitDir = ''
    try {
      const { stdout } = await execFileAsync('git', ['-C', wtPath, 'rev-parse', '--absolute-git-dir'], { windowsHide: true, timeout: GIT_QUERY_TIMEOUT_MS, maxBuffer: GIT_QUERY_MAX_BUFFER })
      gitDir = stdout.trim()
    } catch {
      return 'unknown'
    }
    if (gitDir && PAUSED_GIT_MARKERS.some((marker) => existsSync(resolve(gitDir, marker)))) return 'paused'
    // 已提交但不在任何本地分支上的工作（游离 HEAD 上提交过）：目录一删这些提交就没处找。
    // 用 for-each-ref 只枚举本地分支：branch --contains 会把游离的 HEAD 自己也列成「(no branch)」
    try {
      const { stdout } = await execFileAsync('git', ['-C', wtPath, 'for-each-ref', '--contains', 'HEAD', '--format=%(refname)', 'refs/heads/'], { windowsHide: true, timeout: GIT_QUERY_TIMEOUT_MS, maxBuffer: GIT_QUERY_MAX_BUFFER })
      if (stdout.trim().length === 0) return 'unmerged'
    } catch {
      return 'unknown'
    }
    try {
      // --no-optional-locks：只读查询不去抢索引的刷新锁，免得和正在这棵树里跑的 git 命令互相等
      const { stdout } = await execFileAsync('git', ['--no-optional-locks', '-C', wtPath, 'status', '--porcelain'], { windowsHide: true, timeout: GIT_QUERY_TIMEOUT_MS, maxBuffer: GIT_QUERY_MAX_BUFFER })
      return stdout.trim().length > 0 ? 'dirty' : null
    } catch {
      return 'unknown'
    }
  }

  /** 主仓登记的工作树路径表；git 不可用或不是仓库时返回 null（状态不明）。 */
  private async registeredPaths(repoRoot: string): Promise<string[] | null> {
    try {
      const { stdout } = await execFileAsync('git', ['-C', repoRoot, 'worktree', 'list', '--porcelain'], { windowsHide: true, timeout: GIT_QUERY_TIMEOUT_MS, maxBuffer: GIT_QUERY_MAX_BUFFER })
      return stdout.split('\n')
        .filter((line) => line.startsWith('worktree '))
        .map((line) => normalizePath(line.slice('worktree '.length)))
    } catch {
      return null
    }
  }

  private async isRegistered(wtPath: string, repoRoot: string): Promise<boolean | null> {
    const registered = await this.registeredPaths(repoRoot)
    if (registered === null) return null
    return registered.includes(normalizePath(wtPath))
  }

  private async pruneRegistry(repoRoot: string): Promise<void> {
    await execFileAsync('git', ['-C', repoRoot, 'worktree', 'prune'], { windowsHide: true }).catch(() => { /* 非仓库等场景忽略 */ })
  }

  private async pruneOldWorktrees(opts: WorktreeRepoOpts = {}): Promise<void> {
    const worktreesDir = resolve(this.baseFor(opts), 'worktrees')
    if (!existsSync(worktreesDir)) return
    const entries = await fs.readdir(worktreesDir)
    if (entries.length < MAX_WORKTREES) return
    // Remove oldest by mtime（该保留的树不参与淘汰；单棵回收失败只告警——被 lock 的干净树
    // 报 still_registered，不能让它穿出去把整轮交接打成失败）
    const stats = (await Promise.all(entries.map(async e => {
      try {
        const stat = await fs.stat(resolve(worktreesDir, e))
        return { name: e, mtime: stat.mtimeMs }
      } catch {
        return null
      }
    }))).filter((s): s is { name: string; mtime: number } => s !== null)
    stats.sort((a, b) => a.mtime - b.mtime)
    const toRemove = stats.slice(0, stats.length - MAX_WORKTREES + 1)
    for (const s of toRemove) {
      const wtPath = resolve(worktreesDir, s.name)
      if (await this.shouldKeep(wtPath)) continue
      try {
        await this.remove(s.name, opts)
      } catch (err) {
        console.warn(`[worktree-manager] 上限淘汰跳过 ${s.name}（回收失败，不中断）：${err instanceof Error ? err.message : String(err)}`)
      }
    }
  }

  private async copyIncludedFiles(wtPath: string, repoRoot: string, base: string): Promise<void> {
    // include 清单与落点同锚（repoRoot 流此前读引擎侧 baseDir，清单静默读空）
    const includePath = resolve(base, '.worktreeinclude')
    if (!existsSync(includePath)) return
    const content = await fs.readFile(includePath, 'utf-8')
    const files = content.trim().split('\n').filter(Boolean)
    for (const f of files) {
      const src = resolve(repoRoot, f)
      if (existsSync(src)) {
        await fs.copyFile(src, resolve(wtPath, f))
      }
    }
  }
}
