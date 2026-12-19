// overlay/custom/server/loop/engine/worktree-manager.ts
import { execFile } from 'child_process'
import { promisify } from 'util'
import { existsSync, promises as fs } from 'fs'
import { resolve } from 'path'
import type { TaskContract } from '../types'
import { resolveLoopBaseDir } from '../paths'

const execFileAsync = promisify(execFile)
const MAX_WORKTREES = 20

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

export class WorktreeManager {
  // 缺省经 resolveLoopBaseDir:cwd 可写时等价 '.loop'(dev 语义不变),
  // 不可写(Windows 打包态落只读目录)时降级 homedir,详见 loop/paths.ts。
  constructor(private baseDir: string = resolveLoopBaseDir()) {}

  /** create/remove 的落点锚（repoRoot 显式时落 repoRoot/.loop，否则引擎缺省 base） */
  private baseFor(opts: WorktreeRepoOpts): string {
    if (opts.baseDir) return resolve(opts.baseDir)
    return opts.repoRoot ? resolve(opts.repoRoot, '.loop') : this.baseDir
  }

  async create(contract: TaskContract, opts: WorktreeRepoOpts = {}): Promise<string> {
    return this.createAt(contract.id.replace('task/', 'wt-'), opts)
  }

  /** 按给定工作树号建树；目录名由调用方定（分叉重建用派生名，免得覆盖源运行的工作树）。 */
  async createAt(worktreeId: string, opts: WorktreeRepoOpts = {}): Promise<string> {
    const repoRoot = opts.repoRoot ?? process.cwd()
    const base = this.baseFor(opts)
    const wtPath = resolve(base, 'worktrees', worktreeId)

    // Prune if at max（与 create 同一 base：repoRoot 流此前扫错目录，上限永不生效）
    await this.pruneOldWorktrees(opts)

    if (existsSync(wtPath)) {
      await fs.rm(wtPath, { recursive: true, force: true })
    }
    await fs.mkdir(resolve(base, 'worktrees'), { recursive: true })

    // Create detached-HEAD worktree(-C 显式锚定主仓,不再依赖 server cwd 恰好是仓库)
    await execFileAsync('git', ['-C', repoRoot, 'worktree', 'add', '--detach', wtPath, opts.commit ?? 'HEAD'], { windowsHide: true })

    // Copy .worktreeinclude files
    await this.copyIncludedFiles(wtPath, repoRoot, base)

    return worktreeId
  }

  async remove(worktreeId: string, opts: WorktreeRepoOpts = {}): Promise<void> {
    const base = this.baseFor(opts)
    const wtPath = resolve(base, 'worktrees', worktreeId)
    if (existsSync(wtPath)) {
      try {
        await execFileAsync('git', ['-C', opts.repoRoot ?? process.cwd(), 'worktree', 'remove', '--force', wtPath], { windowsHide: true })
      } catch {
        await fs.rm(wtPath, { recursive: true, force: true })
        // rm 兜底后 .git/worktrees/<name> 的注册残留会让后续同名 add 报
        // "already registered"——prune 清掉死注册
        await execFileAsync('git', ['-C', opts.repoRoot ?? process.cwd(), 'worktree', 'prune'], { windowsHide: true }).catch(() => { /* 非仓库等场景忽略 */ })
      }
    }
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
          await this.remove(entry, opts)
        }
      } catch {}
    }
  }

  private async pruneOldWorktrees(opts: WorktreeRepoOpts = {}): Promise<void> {
    const worktreesDir = resolve(this.baseFor(opts), 'worktrees')
    if (!existsSync(worktreesDir)) return
    const entries = await fs.readdir(worktreesDir)
    if (entries.length < MAX_WORKTREES) return
    // Remove oldest by mtime
    const stats = await Promise.all(entries.map(async e => {
      const stat = await fs.stat(resolve(worktreesDir, e))
      return { name: e, mtime: stat.mtimeMs }
    }))
    stats.sort((a, b) => a.mtime - b.mtime)
    const toRemove = stats.slice(0, stats.length - MAX_WORKTREES + 1)
    for (const s of toRemove) {
      await this.remove(s.name, opts)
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
