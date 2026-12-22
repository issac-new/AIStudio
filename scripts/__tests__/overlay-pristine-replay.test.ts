import { describe, it, expect, afterAll, afterEach, beforeAll } from 'vitest'
import { execSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'

// 补丁系列 pristine 全量重放守门（2026-11-07 specs/2026-11-07-zcode-patches-pristine-replay.md）。
// 缺陷背景：zcode 002 在 3.17.1 轮重生成后，3.17.2 基线同步（474bc28da）「零重生成」
// 未跟补丁也未重放——fresh clone/worktree 的 inject 在 002 断链（blocked-by-failed 连锁
// 跳过 003-009），main 靠完成态清单增量跳过从未暴露，CI 又不跑 inject（qgate.yml 只
// install+tsc+vitest），缺陷静默存活四天。本守门在临时 worktree（=pristine）跑真实
// `npm run clean && npm run inject` 管线并断言清单 complete——任何 lane 的补丁×基线
// 漂移（同步批漏重生成）在此当场红。
// 注意：纯 `npm run inject` 的 runtime 部署是 DRY-RUN（宿主 ~/.hermes 不动；实测
// /tmp/inject-replay.log 2026-11-07），CI 环境无宿主也安全。
//
// 临时工作树的占用与清理（2026-12-23，规格 2026-12-23-full-retro-guards-isolation 变更 9）：
// 一个重放工作树是整仓检出，约 1 GB。本守门被中断过一次（vitest 进程没了，afterAll 没跑），
// 工作树和 git 注册留在系统盘；当天系统盘只剩 2.3 GB。处置分两层，外加一道兜底：
//   ① 每个用例跑完当场删自己的工作树（原先攒到 afterAll，峰值占用减半）；进程正常退出时再兜底清一遍；
//   ② 开跑前清扫「进程已不在」的陈旧重放工作树。进程被中断（强杀、崩溃、被终止信号打断）时①来不及执行，
//      只能靠②在下次运行时自愈。不登记信号处理器：本守门跑的是同步子进程，信号处理器要等当前命令
//      跑完、事件循环空出来才轮到（实测 SIGTERM 后 66 秒才执行），回归执行器强杀前只等 1.5 秒，这条路走不通。
// 临时目录默认在系统临时目录；系统盘紧张时把 AISTUDIO_TEST_SCRATCH 指到别的盘，重放工作树落在那里。
const REPO = realpathSync(resolve(__dirname, '..', '..'))
const SCRATCH = resolve(process.env.AISTUDIO_TEST_SCRATCH?.trim() || tmpdir())
mkdirSync(SCRATCH, { recursive: true })
// 按前缀比对工作树路径之前先取真实路径：git worktree list 报的是真实路径，系统临时目录在 macOS 上
// 经 /var 转到 /private/var，不取真实路径的话「一个不剩」的核对永远对着空集合。
const SCRATCH_REAL = realpathSync(SCRATCH)
const TMP_WT_BASE = join(SCRATCH_REAL, `overlay-replay-${process.pid}`)
// 本守门建的工作树一律叫 overlay-replay-<进程号>-<序号>；清扫只认这个名字，
// 仓内 .claude/worktrees/ 下的开发工作树不在清扫范围。
const REPLAY_WT = /^overlay-replay-(\d+)-\d+$/
const createdWTs = new Set<string>()
let current: string | null = null
// 序号只增不减：用完即删后不复用，同一次运行里的工作树名字不重复
let seq = 0

function newWt(): string {
  const wt = `${TMP_WT_BASE}-${++seq}`
  createdWTs.add(wt)
  current = wt
  return wt
}

function run(cmd: string, cwd: string) {
  return execSync(cmd, { cwd, encoding: 'utf8', timeout: 240_000, stdio: ['ignore', 'pipe', 'pipe'] })
}

function git(args: string[], timeout = 120_000) {
  return spawnSync('git', args, { cwd: REPO, encoding: 'utf8', timeout, stdio: ['ignore', 'pipe', 'pipe'] })
}

// 临时 worktree 的删除只走 git 通道（与 .claude/worktrees 同纪律）。git 通道失败而目录还在时才裸删，
// 随后 prune 清掉残注册。全用同步调用：进程退出钩子里只能跑同步代码。
function removeWorktree(wt: string): void {
  try {
    if (existsSync(wt)) git(['worktree', 'remove', '--force', wt])
    // 目录已不在（被别的清理删过）时只剩注册，交给 prune
    if (existsSync(wt)) rmSync(wt, { recursive: true, force: true })
    git(['worktree', 'prune'])
  } catch { /* 尽力而为：目录可能已被删 */ }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    // EPERM＝进程在但无权发信号；只有 ESRCH 才是进程已不在
    return (e as NodeJS.ErrnoException).code !== 'ESRCH'
  }
}

// 列出全部已注册的重放工作树（路径与进程号），含活的与陈旧的。
function listReplayWorktrees(): Array<{ path: string; pid: number }> {
  const out = git(['worktree', 'list', '--porcelain'])
  if (out.status !== 0) return []
  const found: Array<{ path: string; pid: number }> = []
  for (const line of out.stdout.split('\n')) {
    if (!line.startsWith('worktree ')) continue
    const path = line.slice('worktree '.length)
    // 开发用的工作树在仓内 .claude/worktrees/ 下，不属于本守门的临时产物，永远不碰
    if (path.startsWith(join(REPO, '.claude', 'worktrees'))) continue
    const m = REPLAY_WT.exec(basename(path))
    if (m) found.push({ path, pid: Number(m[1]) })
  }
  return found
}

// 清扫陈旧重放工作树：只删「进程已不在」的，返回删掉的路径。进程还在的是别的会话正在跑的同一守门，不动。
function sweepStaleReplayWorktrees(): string[] {
  const removed: string[] = []
  for (const { path, pid } of listReplayWorktrees()) {
    if (pid !== process.pid && !isAlive(pid)) {
      removeWorktree(path)
      removed.push(path)
    }
  }
  return removed
}

function cleanupAll(): void {
  for (const wt of createdWTs) removeWorktree(wt)
  createdWTs.clear()
}
// 正常退出时的兜底（退出钩子里只能跑同步代码，removeWorktree 全用同步调用）。被中断时走不到这里，靠下次运行的清扫。
process.once('exit', cleanupAll)

// 清扫耗时随陈旧工作树的数量与大小走（外置盘上删一棵 1 GB 的要十几秒；2026-12-23 实测删两棵 11.1 秒）。
// 钩子默认上限 10 秒会把一次成功的清扫判成超时、整套用例被跳过，所以清扫与用例级清理都显式放宽。
beforeAll(sweepStaleReplayWorktrees, 300_000)
afterEach(() => {
  if (current) {
    removeWorktree(current)
    createdWTs.delete(current)
    current = null
  }
}, 300_000)
// 兜底：用例中途抛错时 afterEach 仍会跑，这里再清一遍并核对
afterAll(() => {
  cleanupAll()
  const left = listReplayWorktrees().filter(({ path }) => path.startsWith(TMP_WT_BASE))
  expect(left.map(({ path }) => path)).toEqual([])
}, 120_000)

describe('补丁重放守门的临时工作树自清理（2026-12-23）', () => {
  it('清扫只删进程已不在的重放工作树；进程还在的不动；仓内开发工作树目录下的即使进程已不在也不动；删走的登记一并消失', () => {
    // 造一个「进程已不在」的进程号：起一个子进程并等它退出
    const dead = spawnSync('sh', ['-c', 'exit 0'])
    const deadWt = join(SCRATCH_REAL, `overlay-replay-${dead.pid}-1`)
    // 活的用本进程的进程号
    const liveWt = join(SCRATCH_REAL, `overlay-replay-${process.pid}-99`)
    // 开发工作树目录下的：名字像、进程号也是死的，但位置在仓内 .claude/worktrees/，不属于本守门的临时产物
    const devWt = join(REPO, '.claude', 'worktrees', `overlay-replay-${dead.pid}-2`)
    // --no-checkout：只登记不检出文件，占地为零
    for (const wt of [deadWt, liveWt, devWt]) {
      const added = git(['worktree', 'add', '--no-checkout', '--detach', wt, 'HEAD'])
      expect(added.status, added.stderr).toBe(0)
    }
    try {
      const before = listReplayWorktrees().map(({ path }) => path)
      // 仓内开发工作树目录下的不在清扫视野里
      expect(before).toEqual(expect.arrayContaining([deadWt, liveWt]))
      expect(before).not.toContain(devWt)
      // 只看这几个：别的会话此刻留下的陈旧工作树被一并清扫不算错
      expect(sweepStaleReplayWorktrees().filter((p) => p === deadWt || p === liveWt || p === devWt)).toEqual([deadWt])
      const registered = spawnSync('git', ['worktree', 'list'], { cwd: REPO, encoding: 'utf8' }).stdout
      expect(registered).not.toContain(deadWt)
      expect(registered).toContain(liveWt)
      expect(registered).toContain(devWt)
      expect(existsSync(deadWt)).toBe(false)
      expect(existsSync(devWt)).toBe(true)
    } finally {
      removeWorktree(liveWt)
      removeWorktree(devWt)
    }
    const after = spawnSync('git', ['worktree', 'list'], { cwd: REPO, encoding: 'utf8' }).stdout
    expect(after).not.toContain(liveWt)
    expect(after).not.toContain(devWt)
  })
})

describe('overlay 补丁系列 pristine 全量重放（三 lane 真管线）', () => {
  it('clean+inject 在 pristine worktree 达到 manifest complete（zcode 002-009 + patches 全系可应用）', () => {
    const TMP_WT = newWt()
    // detached HEAD：不建分支（守门只读性质，避免 CI 里留下分支引用）
    run(`git worktree add --detach "${TMP_WT}" HEAD`, REPO)

    // pristine 断言：worktree 的 vendor 从未被注入（无清单）
    expect(existsSync(join(TMP_WT, '.overlay-injected.json'))).toBe(false)

    // 真管线：clean（对 pristine 全是反向 WARN，良性）→ inject（全系列应用）
    run('npm run clean', TMP_WT)
    run('npm run inject', TMP_WT)

    const manifest = JSON.parse(readFileSync(join(TMP_WT, '.overlay-injected.json'), 'utf8'))
    expect(manifest.status).toBe('complete')
    const failed = (manifest.patches ?? []).filter((p: any) => p.status === 'failed')
    expect(failed, `失败补丁: ${failed.map((p: any) => p.name).join(', ')}`).toHaveLength(0)

    // 抽验本批缺陷点：zcode lane 8 枚全落、002 内容真在树里（importSessionV4 落盘）
    const applied = (manifest.patches ?? []).map((p: any) => p.name)
    for (const p of ['002-import-session-rpc.patch', '003-zcode-cua-live.patch', '009-claude-skills-compat-root.patch']) {
      expect(applied).toContain(p)
    }
    const validation = readFileSync(join(TMP_WT, 'vendor/zcode/packages/shared/src/validation.ts'), 'utf8')
    // 2026-11-22 回归批：002 改用共享枚举单一事实源（zcodeTaskMigrationSourceValues），
    // 行为不变（三来源接受/词表外拒绝）由 packages/shared/test/taskMigrationSource.regression-1
    // 运行时断言；此处锚定新注入标记。
    expect(validation).toContain('zcodeTaskMigrationSourceValues')
  }, 300_000)

  // N-4 根治回归门（2026-11-12 清债批）：ensure-injected 路径（pretest 同款）在
  // 无清单 pristine 树上必须一次走通——旧代码 healZcodePatches 先把 zcode lane
  // 预应用、主流程 inject 再放 002 对已应用树 forward-check 必炸（fresh worktree
  // `npm test` 确定性红，四天靠 rsync 注入态配方绕行）。本门＝对该双跑的直接回归。
  it('ensure-injected 直跑无清单 pristine 树一次走通（N-4 双跑根治；不 clean 预处理）', () => {
    const TMP_WT = newWt()
    // 峰值占用：上一个用例的工作树已当场删掉，本进程此刻没有任何重放工作树登记着（自己这个还没建）
    expect(listReplayWorktrees().map(({ path }) => path).filter((p) => p.startsWith(TMP_WT_BASE))).toEqual([])
    run(`git worktree add --detach "${TMP_WT}" HEAD`, REPO)
    expect(existsSync(join(TMP_WT, '.overlay-injected.json'))).toBe(false)

    // ensure-injected：清单缺席 → 跳过 zcode 预自愈 → 主流程全量 inject（含 zcode lane）。
    // 回归签名=旧代码会先打「重放自愈」把 zcode lane 预应用（双跑必炸）；修复后不得出现。
    const out = execSync('node scripts/ensure-injected.mjs', { cwd: TMP_WT, encoding: 'utf8', timeout: 240_000, stdio: ['ignore', 'pipe', 'pipe'] })
    expect(out).not.toContain('重放自愈')
    expect(out).toContain('未检测到注入清单')

    const manifest = JSON.parse(readFileSync(join(TMP_WT, '.overlay-injected.json'), 'utf8'))
    expect(manifest.status).toBe('complete')
    const failed = (manifest.patches ?? []).filter((p: any) => p.status === 'failed')
    expect(failed, `失败补丁: ${failed.map((p: any) => p.name).join(', ')}`).toHaveLength(0)
    const applied = (manifest.patches ?? []).map((p: any) => p.name)
    for (const p of ['002-import-session-rpc.patch', '011-mcp-schema-sanitizer.patch', '767-server-expdual-routes.patch']) {
      expect(applied).toContain(p)
    }
  }, 300_000)
})
