// custom/server/loop/graph/code-position.ts
// 检查点的代码位置（2026-12-19 吸收 L057，P228 覆盖层一小步）。
// 检查点原来只有状态、待处理中断、计数、费用与合并账，不记「这一步对应哪份代码」。
// 这里补上：保存检查点时，给状态里每个在用的工作树记下主仓根、提交号、有无未提交改动；
// 分叉时按记下的提交号重建工作树（见 graph-service.ts 的 forkRun）。
// 读取用的是固化参数的 git 命令，读的是服务端自己建的工作树；读不出就不记这一个，检查点照存。
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { resolveLoopBaseDir } from '../paths'

const execFileAsync = promisify(execFile)
const GIT_TIMEOUT_MS = 10_000

export interface CheckpointCodePosition {
  /** 工作树目录名（TaskContract.worktreeId） */
  worktreeId: string
  /** 工作树路径（绝对） */
  path: string
  /** 主仓根目录 */
  repo: string
  /** 该工作树当时的提交号 */
  commit: string
  /** 有无未提交改动（含未跟踪文件） */
  dirty: boolean
  /** 分叉重建出来的树才有：源工作树号，以及源树当时是否干净 */
  forkedFrom?: { worktreeId: string; dirty: boolean }
}

export type CodePositionReader = (worktreeIds: readonly string[]) => Promise<CheckpointCodePosition[]>

/** 固化参数：关掉文件系统监视器（工作区配置可借 status 起进程）与可选锁（status 会顺手刷新索引）。 */
const GIT_COMMON = ['-c', 'core.fsmonitor=false', '--no-optional-locks']

async function gitOut(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', ['-C', cwd, ...GIT_COMMON, ...args], {
    encoding: 'utf8', timeout: GIT_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024,
  })
  return stdout
}

/** 状态里在用的工作树号：顶层通道数组里带 worktreeId 字段的条目（现行任务契约通道的形状）。双跑护栏的占位号不算。 */
export function listStateWorktreeIds(state: Record<string, unknown>): string[] {
  const out = new Set<string>()
  for (const value of Object.values(state)) {
    if (!Array.isArray(value)) continue
    for (const item of value) {
      if (!item || typeof item !== 'object') continue
      const id = (item as { worktreeId?: unknown }).worktreeId
      if (typeof id === 'string' && id && !id.startsWith('dryrun:')) out.add(id)
    }
  }
  return [...out].sort()
}

/** 把状态里的工作树号按映射改指到新树；返回改了几处。 */
export function remapStateWorktreeIds(state: Record<string, unknown>, map: Readonly<Record<string, string>>): number {
  let changed = 0
  for (const value of Object.values(state)) {
    if (!Array.isArray(value)) continue
    for (const item of value) {
      if (!item || typeof item !== 'object') continue
      const current = (item as { worktreeId?: unknown }).worktreeId
      if (typeof current === 'string' && map[current]) {
        (item as { worktreeId: string }).worktreeId = map[current]
        changed += 1
      }
    }
  }
  return changed
}

/** 读代码位置：工作树根、主仓目录、提交号一次取齐，再看一次状态。目录不在、不是 git 仓、命令失败都跳过这一个。 */
export async function readCodePositions(
  worktreeIds: readonly string[],
  baseDir: string = resolveLoopBaseDir(),
): Promise<CheckpointCodePosition[]> {
  const out: CheckpointCodePosition[] = []
  for (const worktreeId of worktreeIds) {
    const dir = join(baseDir, 'worktrees', worktreeId)
    if (!existsSync(dir)) continue
    try {
      const [toplevel, commonDir, commit] = (await gitOut(dir, ['rev-parse', '--path-format=absolute', '--show-toplevel', '--git-common-dir', 'HEAD']))
        .trim().split('\n').map((s) => s.trim())
      if (!toplevel || !commonDir || !commit) continue
      const status = await gitOut(dir, ['status', '--porcelain'])
      out.push({ worktreeId, path: toplevel, repo: dirname(commonDir), commit, dirty: status.trim().length > 0 })
    } catch {
      // 读不出就不记这一个：检查点照存
    }
  }
  return out
}

/** 绑定工作树根目录的读取器（工作树管理器用了别的根目录时成对注入）。 */
export function createCodePositionReader(baseDir: string): CodePositionReader {
  return (worktreeIds) => readCodePositions(worktreeIds, baseDir)
}
