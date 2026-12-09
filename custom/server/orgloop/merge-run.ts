/**
 * 受控合并的执行核（规格 2026-12-09-critical-retro-batch1-stop-loss 变更 2）。
 *
 * 合并与推送都在一个临时工作树里做：共享检出的分支、索引与工作区不被触碰。
 * 此前的实现直接在 ORGLOOP_REPO_ROOT 指向的检出里 checkout -B、merge、push，并用同步
 * 子进程调用，每个 git 调用最长阻塞服务进程 120 秒——合并期间整个服务无响应，还会把
 * 别的会话正在用的检出切到目标分支。
 *
 * 纪律：git 调用全部异步；临时工作树只经 git 通道收走（worktree remove / prune，不裸删
 * 目录）；合并冲突如实返回冲突文件清单，目标分支不被推送；总时限到了即判失败。
 */
import { execFile } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const REF_RE = /^[A-Za-z0-9._/-]{1,120}$/
const CLEANUP_TIMEOUT_MS = 60_000

/** 引用名的受控字符集之外再拒四类形态：以 - 开头（会被当成 git 选项）、..、连续斜杠、
 *  以斜杠或点或 .lock 结尾。 */
export function isValidRef(ref: string): boolean {
  return REF_RE.test(ref)
    && !ref.startsWith('-')
    && !ref.includes('..')
    && !ref.includes('//')
    && !ref.endsWith('/')
    && !ref.endsWith('.')
    && !ref.endsWith('.lock')
}

export interface MergeRunInput {
  /** 仓库检出（或裸仓）路径，须配置了 origin。 */
  root: string
  branches: string[]
  target: string
  /** 总时限（毫秒）。省略或非正数时用 ORGLOOP_MERGE_TIMEOUT_MS，再缺省 300 秒。 */
  timeoutMs?: number
}

export interface MergeRunResult {
  ok: boolean
  /** 失败时的建议状态码：409 冲突或前置条件不满足，500 其他。 */
  status?: number
  target: string
  merged: string[]
  skipped: string[]
  log: string[]
  error?: string
  conflicts?: string[]
  /** 推送成功后目标分支的提交号。 */
  head?: string
  durationMs: number
}

export interface GitCall { cwd: string; args: string[]; timeoutMs: number }
export type GitExecutor = (call: GitCall) => Promise<{ stdout: string; stderr: string }>

export class GitFailure extends Error {
  constructor(message: string, readonly stdout = '', readonly stderr = '', readonly timedOut = false) {
    super(message)
    this.name = 'GitFailure'
  }
}

/** 会把 git 改指到别处的定位变量。git 钩子环境带 GIT_DIR 等，子进程继承后 -C 给的目录
 *  不再决定操作哪个仓库（2026-11-24 事故同型）。凭据与传输类变量照常继承。 */
const GIT_REPO_LOCATING = [
  'GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES',
  'GIT_COMMON_DIR', 'GIT_PREFIX', 'GIT_GRAFT_FILE', 'GIT_NAMESPACE', 'GIT_SUPER_PREFIX', 'GIT_INTERNAL_SUPER_PREFIX',
]

/** 合并用的 git 子进程环境：去掉定位变量，凭据缺失时直接失败（不挂在终端提示上）。 */
export function mergeGitEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(env)) {
    if (value !== undefined && !GIT_REPO_LOCATING.includes(key)) out[key] = value
  }
  out.GIT_TERMINAL_PROMPT = '0'
  return out
}

export const defaultGitExecutor: GitExecutor = (call) => new Promise((resolveP, rejectP) => {
  execFile('git', ['-C', call.cwd, ...call.args], {
    encoding: 'utf-8',
    timeout: call.timeoutMs,
    maxBuffer: 8 * 1024 * 1024,
    env: mergeGitEnv(),
  }, (err, stdout, stderr) => {
    if (err) rejectP(new GitFailure((stderr || err.message).trim().split('\n').slice(-6).join('\n').slice(0, 1200), String(stdout), String(stderr), (err as { killed?: boolean }).killed === true))
    else resolveP({ stdout: String(stdout), stderr: String(stderr) })
  })
})

export function defaultMergeTimeoutMs(): number {
  const env = Number(process.env.ORGLOOP_MERGE_TIMEOUT_MS)
  return Number.isFinite(env) && env > 0 ? env : 300_000
}

export interface MergeRunDeps {
  git: GitExecutor
  /** 创建临时目录（返回空目录路径）；测试可替换。 */
  mkdtemp: () => string
  now: () => number
}

const CONFLICT_RE = /^CONFLICT \([^)]+\): Merge conflict in (.+)$/gm

/**
 * 在临时工作树里合并若干远端分支并推送到目标分支。
 * 失败时不推送；无论成败都经 git 通道收走临时工作树。
 */
export async function runMergeRun(
  input: MergeRunInput,
  deps: MergeRunDeps = { git: defaultGitExecutor, mkdtemp: () => mkdtempSync(join(tmpdir(), 'orgloop-merge-')), now: Date.now },
): Promise<MergeRunResult> {
  const root = resolve(input.root)
  const started = deps.now()
  const budget = input.timeoutMs && input.timeoutMs > 0 ? input.timeoutMs : defaultMergeTimeoutMs()
  const result: MergeRunResult = { ok: false, target: input.target, merged: [], skipped: [], log: [], durationMs: 0 }
  let worktree: string | null = null

  // 单次调用套一层时限：执行器迟迟不回也按时判失败。
  const rawGit = async (cwd: string, args: string[], limitMs: number): Promise<{ stdout: string; stderr: string }> => {
    let timer: NodeJS.Timeout | null = null
    try {
      return await Promise.race([
        deps.git({ cwd, args, timeoutMs: limitMs }),
        new Promise<never>((_, rejectP) => {
          timer = setTimeout(
            () => rejectP(new GitFailure(`git ${args[0]} 超过时限 ${Math.ceil(limitMs)} 毫秒，已终止`, '', '', true)),
            limitMs,
          )
        }),
      ])
    } finally {
      if (timer) clearTimeout(timer)
    }
  }
  // 业务调用先看剩余时限。
  const git = async (cwd: string, args: string[]): Promise<{ stdout: string; stderr: string }> => {
    const remaining = budget - (deps.now() - started)
    if (remaining <= 0) throw new GitFailure(`合并超过总时限 ${budget} 毫秒，已终止`, '', '', true)
    return rawGit(cwd, args, remaining)
  }

  const finish = (patch: Partial<MergeRunResult>): MergeRunResult => ({ ...result, ...patch, durationMs: deps.now() - started })

  try {
    // 进程被杀会留下目录已不存在的残注册；prune 只清这种，不碰仍在用的注册。
    await git(root, ['worktree', 'prune']).catch(() => ({ stdout: '', stderr: '' }))
    await git(root, ['fetch', 'origin'])
    const targetRef = `refs/remotes/origin/${input.target}`
    // 前置条件：目标分支在远端在位（不造新基线）。
    const targetPresent = await git(root, ['rev-parse', '--verify', '--quiet', targetRef])
      .then(() => true, (err: GitFailure) => {
        if (err.timedOut) throw err
        return false
      })
    if (!targetPresent) return finish({ ok: false, status: 409, error: `目标分支 ${input.target} 不在远端，未执行合并` })
    worktree = deps.mkdtemp()
    await git(root, ['worktree', 'add', '--detach', worktree, targetRef])
    result.log.push(`worktree ${worktree} at origin/${input.target}`)

    const conflicts: string[] = []
    for (const branch of input.branches) {
      const branchRef = `refs/remotes/origin/${branch}`
      const present = await git(root, ['rev-parse', '--verify', '--quiet', branchRef])
        .then(() => true, () => false)
      if (!present) {
        result.skipped.push(branch)
        result.log.push(`skip ${branch} (absent on origin)`)
        continue
      }
      try {
        await git(worktree, ['merge', '--no-ff', '--no-edit', branchRef, '-m', `merge: ${branch} into ${input.target} (orgloop pipeline PR-6)`])
      } catch (err) {
        const failure = err as GitFailure
        for (const m of (failure.stdout || '').matchAll(CONFLICT_RE)) conflicts.push(m[1]!)
        result.log.push(`conflict ${branch}`)
        return finish({
          ok: false, status: conflicts.length > 0 ? 409 : 500,
          error: conflicts.length > 0 ? `合并 ${branch} 冲突，目标分支未推送` : `合并 ${branch} 失败：${failure.message}`,
          ...(conflicts.length > 0 ? { conflicts } : {}),
        })
      }
      result.merged.push(branch)
      result.log.push(`merged ${branch}`)
    }

    if (result.merged.length === 0) {
      return finish({ ok: false, status: 409, error: '没有可合并的分支，目标分支未推送' })
    }
    // 普通推送（非强推）：目标分支在此期间前进过就会被远端拒绝。
    await git(worktree, ['push', '-q', 'origin', `HEAD:refs/heads/${input.target}`])
    const head = (await git(worktree, ['rev-parse', 'HEAD'])).stdout.trim()
    return finish({ ok: true, head })
  } catch (err) {
    const failure = err as GitFailure
    return finish({ ok: false, status: 500, error: failure.message })
  } finally {
    if (worktree) {
      // 只走 git 通道：先 remove，目录已不在就 prune。两步都失败时如实留在日志里。
      // 清理不吃业务时限（总时限刚耗尽时也要收走临时树），单独给固定额度。
      const removed = await rawGit(root, ['worktree', 'remove', '--force', worktree], CLEANUP_TIMEOUT_MS)
        .then(() => true, () => rawGit(root, ['worktree', 'prune'], CLEANUP_TIMEOUT_MS).then(() => true, () => false))
      if (!removed) result.log.push(`worktree cleanup failed: ${worktree}`)
    }
  }
}
