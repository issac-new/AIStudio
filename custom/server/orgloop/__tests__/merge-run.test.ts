// 受控合并执行核（规格 2026-12-09-critical-retro-batch1-stop-loss 变更 2）。
// 此前 merge-run 直接在 ORGLOOP_REPO_ROOT 指向的共享检出里 checkout -B、merge、push，并用
// 同步子进程调用：合并期间服务无响应，还会把别的会话正在用的检出切到目标分支。
// 夹具＝系统临时目录里的一对裸仓与克隆；所有 git 调用都显式指定目录并清掉定位类环境变量，
// 不触碰调用方仓库与任何远端。
import { describe, it, expect, afterEach } from 'vitest'
import { createServer } from 'http'
import Koa from 'koa'
import type { AddressInfo } from 'net'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  defaultGitExecutor, isValidRef, mergeGitEnv, runMergeRun, type GitCall, type MergeRunResult,
} from '../merge-run'
import { _setMergeRunnerForTests, orgloopRouter } from '../orgloop-controller'

const dirs: string[] = []
function tmp(): string {
  const d = mkdtempSync(join(tmpdir(), 'orgloop-merge-'))
  dirs.push(d)
  return d
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
  delete process.env.ORGLOOP_REPO_ROOT
  _setMergeRunnerForTests(null)
})

function git(cwd: string, args: string[]): string {
  return execFileSync('git', [
    '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args,
  ], { cwd, encoding: 'utf8', env: mergeGitEnv() as NodeJS.ProcessEnv, stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}

interface Fixture { dir: string; bare: string; clone: string }

/** 裸仓 remote.git ＋ 克隆 clone：main 有 base.txt；feature 分支改 base.txt 并加 feature.txt；
 *  conflict 分支从 main 出发、对 base.txt 做另一处改动（与 feature 冲突）；克隆停在带未提交改动的 wip 分支。 */
function makeFixture(): Fixture {
  const dir = tmp()
  const bare = join(dir, 'remote.git')
  const clone = join(dir, 'clone')
  mkdirSync(bare)
  git(dir, ['init', '-q', '--bare', '--initial-branch=main', bare])
  git(dir, ['clone', '-q', bare, clone])
  git(clone, ['symbolic-ref', 'HEAD', 'refs/heads/main'])
  // 被测代码在临时工作树里创建合并提交时，用的是仓库与环境里的 git 身份。夹具的克隆仓
  // 自带身份（工作树共用它的配置），测试才不依赖运行机器的全局配置：持续集成的机器没有
  // 配身份，主机名又没有域名，git 自动推断邮箱失败，三个要真做合并提交的用例全红。
  git(clone, ['config', 'user.name', 'orgloop-test'])
  git(clone, ['config', 'user.email', 'orgloop-test@example.invalid'])
  const commit = (file: string, content: string, message: string) => {
    writeFileSync(join(clone, file), content)
    git(clone, ['add', file])
    git(clone, ['commit', '-q', '-m', message])
  }
  commit('base.txt', 'base\n', 'base')
  git(clone, ['push', '-q', 'origin', 'main'])
  git(clone, ['checkout', '-q', '-b', 'feature'])
  commit('base.txt', 'base from feature\n', 'feature touches base')
  commit('feature.txt', 'feature\n', 'feature')
  git(clone, ['push', '-q', 'origin', 'feature'])
  git(clone, ['checkout', '-q', 'main'])
  git(clone, ['checkout', '-q', '-b', 'conflict'])
  commit('base.txt', 'conflict change\n', 'conflict')
  git(clone, ['push', '-q', 'origin', 'conflict'])
  git(clone, ['checkout', '-q', '-b', 'wip'])
  writeFileSync(join(clone, 'wip.txt'), 'uncommitted\n')
  return { dir, bare, clone }
}

/** 共享检出的可观察状态：当前分支、HEAD、工作区状态、已登记的工作树。 */
function snapshot(cwd: string): Record<string, string> {
  return {
    branch: git(cwd, ['branch', '--show-current']),
    head: git(cwd, ['rev-parse', 'HEAD']),
    status: git(cwd, ['status', '--porcelain']),
    worktrees: git(cwd, ['worktree', 'list', '--porcelain']),
  }
}

const worktreePathOf = (r: MergeRunResult): string => {
  const line = r.log.find((l) => l.startsWith('worktree '))!
  return line.slice('worktree '.length, line.lastIndexOf(' at '))
}

describe('isValidRef', () => {
  it('受控字符集之外，再拒会被当成 git 选项或不合法的引用形态', () => {
    for (const ok of ['main', 'feature/x', 'release-1.0', 'a']) expect(isValidRef(ok), ok).toBe(true)
    for (const bad of ['--force', '-x', 'a..b', 'a//b', 'feat/', 'feat.', 'x.lock', 'a b', 'a;b', '$(x)', '']) {
      expect(isValidRef(bad), JSON.stringify(bad)).toBe(false)
    }
  })
})

describe('mergeGitEnv 与默认执行器', () => {
  it('清掉会把 git 改指到别处的定位变量，保留凭据与传输类变量', () => {
    const env = mergeGitEnv({ GIT_DIR: '/real/.git', GIT_INDEX_FILE: '/real/index', GIT_SSH_COMMAND: 'ssh -i k', PATH: '/bin' } as NodeJS.ProcessEnv)
    expect(env).not.toHaveProperty('GIT_DIR')
    expect(env).not.toHaveProperty('GIT_INDEX_FILE')
    expect(env).toMatchObject({ GIT_SSH_COMMAND: 'ssh -i k', PATH: '/bin', GIT_TERMINAL_PROMPT: '0' })
  })

  it('环境里带着 GIT_DIR 时，默认执行器仍只认 -C 给的目录（不落到别的仓库）', async () => {
    const fx = makeFixture()
    const saved = process.env.GIT_DIR
    process.env.GIT_DIR = join(tmp(), 'elsewhere.git') // 不存在的目录：若被继承，命令直接失败
    try {
      const out = await defaultGitExecutor({ cwd: fx.clone, args: ['rev-parse', '--show-toplevel'], timeoutMs: 10_000 })
      expect(realpathSync(out.stdout.trim())).toBe(realpathSync(fx.clone))
    } finally {
      if (saved === undefined) delete process.env.GIT_DIR
      else process.env.GIT_DIR = saved
    }
  })
})

describe('runMergeRun：在临时工作树里合并并推送', () => {
  it('成功合并：共享检出的分支、HEAD、工作区与工作树登记零变化；远端多出合并提交；临时树已收走', async () => {
    const fx = makeFixture()
    const before = snapshot(fx.clone)
    const r = await runMergeRun({ root: fx.clone, branches: ['feature'], target: 'main' })
    expect(r).toMatchObject({ ok: true, target: 'main', merged: ['feature'], skipped: [] })
    expect(r.head).toMatch(/^[0-9a-f]{40}$/)
    expect(snapshot(fx.clone)).toEqual(before)
    expect(git(fx.bare, ['rev-list', '--count', 'main'])).toBe('4') // base、feature 两笔、合并提交
    expect(git(fx.bare, ['log', '--format=%s', '-1', 'main'])).toContain('merge: feature into main')
    expect(git(fx.bare, ['rev-parse', 'main'])).toBe(r.head)
    expect(existsSync(worktreePathOf(r))).toBe(false)
  })

  it('合并冲突：409 并点名冲突文件，目标分支不被推送', async () => {
    const fx = makeFixture()
    const targetBefore = git(fx.bare, ['rev-parse', 'main'])
    const before = snapshot(fx.clone)
    const r = await runMergeRun({ root: fx.clone, branches: ['feature', 'conflict'], target: 'main' })
    expect(r).toMatchObject({ ok: false, status: 409, merged: ['feature'], conflicts: ['base.txt'] })
    expect(r.error).toContain('冲突')
    expect(git(fx.bare, ['rev-parse', 'main'])).toBe(targetBefore)
    expect(snapshot(fx.clone)).toEqual(before)
    expect(existsSync(worktreePathOf(r))).toBe(false)
  })

  it('远端没有的分支跳过；目标分支不在远端 → 409 且不建临时树', async () => {
    const fx = makeFixture()
    const r = await runMergeRun({ root: fx.clone, branches: ['feature', 'no-such-branch'], target: 'main' })
    expect(r).toMatchObject({ ok: true, merged: ['feature'], skipped: ['no-such-branch'] })
    const missing = await runMergeRun({ root: fx.clone, branches: ['feature'], target: 'no-such-target' })
    expect(missing).toMatchObject({ ok: false, status: 409 })
    expect(missing.error).toContain('不在远端')
    expect(missing.log.some((l) => l.startsWith('worktree '))).toBe(false)
  })

  it('目标分支在合并期间前进：普通推送被拒，不覆盖远端，不残留工作树', async () => {
    const fx = makeFixture()
    // 在临时树建好之后、推送之前，让远端 main 前进一个提交
    const racing = async (call: GitCall) => {
      const out = await defaultGitExecutor(call)
      if (call.args[0] === 'worktree' && call.args[1] === 'add') {
        const other = join(fx.dir, 'other')
        git(fx.dir, ['clone', '-q', fx.bare, other])
        writeFileSync(join(other, 'other.txt'), 'other\n')
        git(other, ['add', 'other.txt'])
        git(other, ['commit', '-q', '-m', 'other'])
        git(other, ['push', '-q', 'origin', 'main'])
      }
      return out
    }
    const r = await runMergeRun({ root: fx.clone, branches: ['feature'], target: 'main' }, {
      git: racing, mkdtemp: () => mkdtempSync(join(tmpdir(), 'orgloop-merge-')), now: Date.now,
    })
    expect(r.ok).toBe(false)
    expect(r.status).toBe(500)
    expect(git(fx.bare, ['log', '--format=%s', '-1', 'main'])).toBe('other')
    expect(git(fx.bare, ['rev-list', '--count', 'main'])).toBe('2')
    expect(existsSync(worktreePathOf(r))).toBe(false)
  })

  it('总时限耗尽即判失败，并照样经 git 通道收走临时树', async () => {
    const seen: string[][] = []
    let worktree = ''
    const r = await runMergeRun({ root: '/anywhere', branches: ['feature'], target: 'main', timeoutMs: 400 }, {
      now: Date.now,
      mkdtemp: () => {
        worktree = join(tmp(), 'wt')
        return worktree
      },
      git: async (call) => {
        seen.push(call.args)
        // 前置步骤都即时返回，卡在 merge 上
        if (call.args[0] === 'merge') return new Promise(() => {})
        return { stdout: '', stderr: '' }
      },
    })
    expect(r.ok).toBe(false)
    expect(r.status).toBe(500)
    expect(r.error).toContain('时限')
    expect(r.durationMs).toBeGreaterThanOrEqual(400)
    expect(seen.some((a) => a[0] === 'worktree' && a[1] === 'remove' && a[2] === '--force' && a[3] === worktree)).toBe(true)
  })
})

describe('POST /api/hermes/orgloop/merge-run（路由层）', () => {
  let server: ReturnType<typeof createServer> | null = null
  afterEach(async () => {
    if (server) {
      // 先结束 fetch 留下的保活连接，否则 close 会等到连接超时
      server.closeAllConnections?.()
      await new Promise<void>((r) => server!.close(() => r()))
    }
    server = null
  })

  async function post(body: unknown): Promise<{ status: number; body: Record<string, unknown> }> {
    if (!server) {
      const app = new Koa()
      app.use(async (ctx, next) => {
        const chunks: Buffer[] = []
        for await (const c of ctx.req) chunks.push(c as Buffer)
        try { ctx.request.body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') } catch { ctx.request.body = {} }
        await next()
      })
      app.use(orgloopRouter.routes())
      server = createServer(app.callback())
      await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r))
    }
    const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/hermes/orgloop/merge-run`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    })
    return { status: res.status, body: (await res.json()) as Record<string, unknown> }
  }

  it('未配置仓库根 → 503；分支名会被当成 git 选项 → 400 且不执行', async () => {
    const unconfigured = await post({ branches: ['feature'], target: 'main' })
    expect(unconfigured.status).toBe(503)
    process.env.ORGLOOP_REPO_ROOT = tmp()
    let ran = 0
    _setMergeRunnerForTests(async () => { ran += 1; return { ok: true, target: 'main', merged: [], skipped: [], log: [], durationMs: 0 } })
    const injected = await post({ branches: ['--force'], target: 'main' })
    expect(injected.status).toBe(400)
    expect(ran).toBe(0)
  })

  it('同一时刻只跑一个合并：进行中的第二次调用 409，结束后恢复可调', async () => {
    process.env.ORGLOOP_REPO_ROOT = tmp()
    let release!: () => void
    let calls = 0
    _setMergeRunnerForTests(async () => {
      calls += 1
      // 只有第一次调用挂起，等测试放行
      if (calls === 1) await new Promise<void>((r) => { release = r })
      return { ok: true, target: 'main', merged: ['feature'], skipped: [], log: [], durationMs: 1 }
    })
    const first = post({ branches: ['feature'], target: 'main' })
    // 等第一个请求真的进了执行核再发第二个（机器负载高时请求可能晚到）
    for (let i = 0; i < 200 && calls === 0; i += 1) await new Promise((r) => setTimeout(r, 10))
    expect(calls).toBe(1)
    const second = await post({ branches: ['feature'], target: 'main' })
    expect(second.status).toBe(409)
    expect(second.body).toMatchObject({ ok: false, code: 'merge_in_progress' })
    release()
    expect((await first).status).toBe(200)
    const third = await post({ branches: ['feature'], target: 'main' })
    expect(third.status).toBe(200)
    expect(calls).toBe(2)
  })
})
