// 守门：loop 工作树生命周期纪律（2026-12-27 吸收 L063，Multica、T3 Code、cospan 三家独立指出）。
// 坏样本：删除时裸删已登记的目录（留「目录没了、注册还在」的残注册，并击穿把该目录当
// 工作目录的会话）；自动清理把有未提交改动或处于 rebase/merge 中途的树一并抹掉；
// 重建时先把上一轮的改动清空再建树。
import { describe, it, expect, afterEach } from 'vitest'
import { execFileSync } from 'child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, utimesSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { WorktreeManager, WorktreeRemovalError } from '../worktree-manager'

// 夹具仓与调用方仓库隔离：抹掉钩子环境可能带入的 git 内部变量，并屏蔽全局与系统级配置。
const gitEnv = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' }
for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_COMMON_DIR']) delete gitEnv[key]
const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', env: gitEnv, stdio: ['ignore', 'pipe', 'pipe'] }).trim()

const tmpDirs: string[] = []
afterEach(() => {
  for (const d of tmpDirs.splice(0)) {
    try { rmSync(d, { recursive: true, force: true }) } catch { /* 并发清理容忍 */ }
  }
})

function makeRepo(): { repo: string; manager: WorktreeManager; wt: (...parts: string[]) => string } {
  // 取真实路径：macOS 临时目录在 /var 下（指向 /private/var），git worktree list 打印的是真实路径
  const repo = realpathSync(mkdtempSync(join(tmpdir(), 'wtm-lifecycle-')))
  tmpDirs.push(repo)
  git(repo, 'init', '-q', '.')
  git(repo, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'init')
  // wt('x') 是工作树目录，wt('x', 'a.txt') 是树内文件
  return { repo, manager: new WorktreeManager(join(repo, '.loop')), wt: (...parts: string[]) => join(repo, '.loop', 'worktrees', ...parts) }
}

/** 工作树自己的 git 目录（主仓 .git/worktrees/<名>）：中途状态标记落在这里。 */
const wtGitDir = (wtPath: string) => git(wtPath, 'rev-parse', '--absolute-git-dir')

const registered = (repo: string, wtPath: string) =>
  git(repo, 'worktree', 'list', '--porcelain').split('\n').some((l) => l === `worktree ${wtPath}`)

describe('WorktreeManager 生命周期纪律', () => {
  it('被 lock 的工作树：remove 报错并保留目录与注册，unlock 后才能回收', async () => {
    const { repo, manager, wt } = makeRepo()
    await manager.ensureAt('wt-locked', { repoRoot: repo })
    writeFileSync(wt('wt-locked', 'note.txt'), '还没提交的改动')
    git(repo, 'worktree', 'lock', wt('wt-locked'))

    const err = await manager.remove('wt-locked', { repoRoot: repo }).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(WorktreeRemovalError)
    expect((err as WorktreeRemovalError).code).toBe('still_registered')
    expect(existsSync(wt('wt-locked', 'note.txt'))).toBe(true)
    expect(registered(repo, wt('wt-locked'))).toBe(true)

    git(repo, 'worktree', 'unlock', wt('wt-locked'))
    await manager.remove('wt-locked', { repoRoot: repo })
    expect(existsSync(wt('wt-locked'))).toBe(false)
    expect(registered(repo, wt('wt-locked'))).toBe(false)
  }, 60000)

  it('干净的工作树经 git 通道回收；从未登记的普通目录直接清；目录不在时不报错', async () => {
    const { repo, manager, wt } = makeRepo()
    await manager.ensureAt('wt-clean', { repoRoot: repo })
    mkdirSync(wt('wt-plain'), { recursive: true })
    writeFileSync(wt('wt-plain', 'stale.txt'), 'x')

    await manager.remove('wt-clean', { repoRoot: repo })
    expect(existsSync(wt('wt-clean'))).toBe(false)
    expect(registered(repo, wt('wt-clean'))).toBe(false)

    await manager.remove('wt-plain', { repoRoot: repo })
    expect(existsSync(wt('wt-plain'))).toBe(false)

    await expect(manager.remove('wt-absent', { repoRoot: repo })).resolves.toBeUndefined()
  }, 60000)

  it('超龄清理：清掉干净的树，保留有未提交改动、处于中途状态、状态不明的树与新树', async () => {
    const { repo, manager, wt } = makeRepo()
    for (const id of ['wt-clean', 'wt-dirty', 'wt-paused', 'wt-unknown', 'wt-broken', 'wt-fresh']) {
      await manager.ensureAt(id, { repoRoot: repo })
    }
    writeFileSync(wt('wt-dirty', 'wip.txt'), '返修到一半')
    mkdirSync(join(wtGitDir(wt('wt-paused')), 'rebase-merge'))
    // 状态不明（一）：.git 指向不存在的 git 目录，git 查询失败
    writeFileSync(wt('wt-unknown', '.git'), 'gitdir: /nonexistent/git-dir\n')
    // 状态不明（二）：git 目录在、index 损坏，status 失败
    writeFileSync(join(wtGitDir(wt('wt-broken')), 'index'), 'corrupt')

    const old = new Date(Date.now() - 2 * 60 * 60 * 1000)
    for (const id of ['wt-clean', 'wt-dirty', 'wt-paused', 'wt-unknown', 'wt-broken']) utimesSync(wt(id), old, old)

    await manager.cleanupStale(60 * 60 * 1000, { repoRoot: repo })

    expect(existsSync(wt('wt-clean'))).toBe(false)
    expect(registered(repo, wt('wt-clean'))).toBe(false)
    expect(existsSync(wt('wt-dirty', 'wip.txt'))).toBe(true)
    expect(existsSync(wt('wt-paused'))).toBe(true)
    expect(existsSync(wt('wt-unknown'))).toBe(true)
    expect(existsSync(wt('wt-broken'))).toBe(true)
    expect(existsSync(wt('wt-fresh'))).toBe(true)
  }, 120000)

  it('状态不明的树（git 查询失败）重建时同样复用，不报错也不重建', async () => {
    const { repo, manager, wt } = makeRepo()
    await manager.ensureAt('wt-unknown', { repoRoot: repo })
    writeFileSync(wt('wt-unknown', 'wip.txt'), '改动还在')
    writeFileSync(wt('wt-unknown', '.git'), 'gitdir: /nonexistent/git-dir\n')

    expect(await manager.ensureAt('wt-unknown', { repoRoot: repo })).toMatchObject({ reused: true, reusedReason: 'unknown' })
    expect(readFileSync(wt('wt-unknown', 'wip.txt'), 'utf8')).toBe('改动还在')
  }, 60000)

  it('状态不明的树（index 损坏）重建时同样复用，不抹', async () => {
    const { repo, manager, wt } = makeRepo()
    await manager.ensureAt('wt-broken', { repoRoot: repo })
    writeFileSync(wt('wt-broken', 'wip.txt'), '改动还在')
    writeFileSync(join(wtGitDir(wt('wt-broken')), 'index'), 'corrupt')

    expect(await manager.ensureAt('wt-broken', { repoRoot: repo })).toMatchObject({ reused: true, reusedReason: 'unknown' })
    expect(readFileSync(wt('wt-broken', 'wip.txt'), 'utf8')).toBe('改动还在')
  }, 60000)

  it('主仓登记失联的树：remove 报错并保留目录（里面可能有未提交改动）', async () => {
    const { repo, manager, wt } = makeRepo()
    await manager.ensureAt('wt-orphan', { repoRoot: repo })
    writeFileSync(wt('wt-orphan', 'wip.txt'), '还没推送的改动')
    // 主仓侧的登记目录被挪走：git 既认不出这棵树，也拒绝回收
    const adminDir = wtGitDir(wt('wt-orphan'))
    renameSync(adminDir, `${adminDir}.moved`)

    const err = await manager.remove('wt-orphan', { repoRoot: repo }).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(WorktreeRemovalError)
    expect((err as WorktreeRemovalError).code).toBe('still_registered')
    expect(readFileSync(wt('wt-orphan', 'wip.txt'), 'utf8')).toBe('还没推送的改动')
  }, 60000)

  it('重建：有未提交改动的树复用不抹；指定起点提交时遇脏树直接报错', async () => {
    const { repo, manager, wt } = makeRepo()
    const first = await manager.ensureAt('wt-rework', { repoRoot: repo })
    expect(first.reused).toBe(false)
    writeFileSync(wt('wt-rework', 'fix.txt'), '返修轮的改动')

    const reused = await manager.ensureAt('wt-rework', { repoRoot: repo })
    expect(reused).toEqual({ worktreeId: 'wt-rework', reused: true, reusedReason: 'dirty' })
    expect(readFileSync(wt('wt-rework', 'fix.txt'), 'utf8')).toBe('返修轮的改动')

    const err = await manager.ensureAt('wt-rework', { repoRoot: repo, commit: git(repo, 'rev-parse', 'HEAD') })
      .catch((e: unknown) => e)
    expect(err).toBeInstanceOf(WorktreeRemovalError)
    expect((err as WorktreeRemovalError).code).toBe('dirty_rebuild')
    expect(readFileSync(wt('wt-rework', 'fix.txt'), 'utf8')).toBe('返修轮的改动')
  }, 60000)

  it('重建：干净的树回收到当前 HEAD；处于中途状态的树同样复用', async () => {
    const { repo, manager, wt } = makeRepo()
    await manager.ensureAt('wt-rebuild', { repoRoot: repo })
    git(repo, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'second')
    const rebuilt = await manager.ensureAt('wt-rebuild', { repoRoot: repo })
    expect(rebuilt.reused).toBe(false)
    expect(git(wt('wt-rebuild'), 'rev-parse', 'HEAD')).toBe(git(repo, 'rev-parse', 'HEAD'))

    mkdirSync(join(wtGitDir(wt('wt-rebuild')), 'MERGE_HEAD'))
    writeFileSync(wt('wt-rebuild', 'conflict.txt'), '解到一半')
    expect(await manager.ensureAt('wt-rebuild', { repoRoot: repo })).toMatchObject({ reused: true, reusedReason: 'paused' })
    expect(existsSync(wt('wt-rebuild', 'conflict.txt'))).toBe(true)
  }, 60000)

  it('已提交但不在任何本地分支上的工作（游离 HEAD 上提交过）：清理时保留，重建时复用', async () => {
    const { repo, manager, wt } = makeRepo()
    await manager.ensureAt('wt-unmerged', { repoRoot: repo })
    // 工作树里提交过一次：这些提交不在任何分支上，目录一删就没处找
    writeFileSync(wt('wt-unmerged', 'done.txt'), '做完了但没合并')
    git(wt('wt-unmerged'), 'add', 'done.txt')
    git(wt('wt-unmerged'), '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', 'work')
    utimesSync(wt('wt-unmerged'), new Date(0), new Date(0))

    await manager.cleanupStale(0, { repoRoot: repo })
    expect(existsSync(wt('wt-unmerged', 'done.txt'))).toBe(true)
    expect(await manager.ensureAt('wt-unmerged', { repoRoot: repo })).toMatchObject({ reused: true, reusedReason: 'unmerged' })
    const err = await manager.ensureAt('wt-unmerged', { repoRoot: repo, commit: git(repo, 'rev-parse', 'HEAD') })
      .catch((e: unknown) => e)
    expect((err as WorktreeRemovalError).code).toBe('dirty_rebuild')
  }, 60000)

  it('干净但被 lock 的树：不指定起点提交时复用；指定时无法保证落点，报错保留', async () => {
    const { repo, manager, wt } = makeRepo()
    await manager.ensureAt('wt-locked-clean', { repoRoot: repo })
    git(repo, 'worktree', 'lock', wt('wt-locked-clean'))

    expect(await manager.ensureAt('wt-locked-clean', { repoRoot: repo })).toMatchObject({ reused: true, reusedReason: 'locked' })
    const err = await manager.ensureAt('wt-locked-clean', { repoRoot: repo, commit: git(repo, 'rev-parse', 'HEAD') })
      .catch((e: unknown) => e)
    expect(err).toBeInstanceOf(WorktreeRemovalError)
    expect((err as WorktreeRemovalError).code).toBe('still_registered')
    expect(existsSync(wt('wt-locked-clean', '.git'))).toBe(true)
  }, 60000)

  it('目录被手工删掉后留下的死注册：remove 清掉注册，之后同名建树不被拒', async () => {
    const { repo, manager, wt } = makeRepo()
    await manager.ensureAt('wt-dead', { repoRoot: repo })
    rmSync(wt('wt-dead'), { recursive: true, force: true })
    expect(registered(repo, wt('wt-dead'))).toBe(true)

    await manager.remove('wt-dead', { repoRoot: repo })
    expect(registered(repo, wt('wt-dead'))).toBe(false)
    expect((await manager.ensureAt('wt-dead', { repoRoot: repo })).reused).toBe(false)
    expect(registered(repo, wt('wt-dead'))).toBe(true)
  }, 60000)

  it('未登记的普通目录占着名字：清掉后建成工作树', async () => {
    const { repo, manager, wt } = makeRepo()
    mkdirSync(wt('wt-stale-dir'), { recursive: true })
    writeFileSync(wt('wt-stale-dir', 'leftover.txt'), 'x')

    const res = await manager.ensureAt('wt-stale-dir', { repoRoot: repo })
    expect(res.reused).toBe(false)
    expect(existsSync(wt('wt-stale-dir', 'leftover.txt'))).toBe(false)
    expect(existsSync(wt('wt-stale-dir', '.git'))).toBe(true)
    expect(registered(repo, wt('wt-stale-dir'))).toBe(true)
  }, 60000)

  it('数量上限淘汰：最旧的脏树跳过，其后干净的旧树被淘汰', async () => {
    const { repo, manager, wt } = makeRepo()
    const ids = Array.from({ length: 21 }, (_, i) => `wt-${String(i + 1).padStart(2, '0')}`)
    for (const id of ids) git(repo, 'worktree', 'add', '-q', '--detach', wt(id), 'HEAD')
    writeFileSync(wt('wt-01', 'wip.txt'), '不能被淘汰')
    const base = Date.now() - 10_000
    utimesSync(wt('wt-01'), new Date(base), new Date(base))
    utimesSync(wt('wt-02'), new Date(base + 1_000), new Date(base + 1_000))

    await manager.ensureAt('wt-new', { repoRoot: repo })

    expect(existsSync(wt('wt-01', 'wip.txt'))).toBe(true)
    expect(existsSync(wt('wt-02'))).toBe(false)
    expect(existsSync(wt('wt-new', '.git'))).toBe(true)
    expect(existsSync(wt('wt-21'))).toBe(true)
  }, 180000)

  it('数量上限淘汰遇到被 lock 的干净树：跳过并告警，不抛错，新树照常建成', async () => {
    const { repo, manager, wt } = makeRepo()
    const ids = Array.from({ length: 21 }, (_, i) => `wt-${String(i + 1).padStart(2, '0')}`)
    for (const id of ids) git(repo, 'worktree', 'add', '-q', '--detach', wt(id), 'HEAD')
    git(repo, 'worktree', 'lock', wt('wt-01'))
    const warnings: string[] = []
    const warn = console.warn
    console.warn = (...args: unknown[]) => { warnings.push(args.map(String).join(' ')) }
    try {
      await expect(manager.ensureAt('wt-new', { repoRoot: repo })).resolves.toMatchObject({ reused: false })
    } finally {
      console.warn = warn
    }
    expect(existsSync(wt('wt-01'))).toBe(true)
    expect(existsSync(wt('wt-02'))).toBe(false)
    expect(existsSync(wt('wt-new', '.git'))).toBe(true)
    expect(warnings.some((w) => w.includes('wt-01'))).toBe(true)
  }, 180000)
})
