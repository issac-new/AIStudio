// overlay/sandbox OS 级执行沙箱决策面守门（2026-10-21 挂账清偿批次 C）。
// 纪律：探测失败/平台不支持 → unavailable，绝不降级裸跑；env 净化；写白名单。
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import type { ChildProcess } from 'node:child_process'
import { detectSandboxSupport, runSandboxed, type SandboxDeps } from '../exec-sandbox.ts'

let scratch: string

beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), 'exec-sandbox-'))
})
afterEach(() => {
  rmSync(scratch, { recursive: true, force: true })
})

describe('detectSandboxSupport', () => {
  // 真探测语义＝如实报后端身份，不锁 runner 镜像内容物：2026-11-23 CI 红定谳——
  // GH ubuntu-latest（24.04）镜像演进后 bwrap 可用，旧断言「非 darwin 必 unavailable」
  // （2026-11-12 立论「CI 无 bwrap」）已被环境事实打破。
  it('本机 darwin 探测到 sandbox-exec（真探测，不编造能力）', () => {
    const support = detectSandboxSupport()
    if (process.platform === 'darwin') {
      expect(support).toMatchObject({ backend: 'darwin-sandbox-exec', available: true })
    } else if (support.available) {
      // linux：bwrap 在场→如实可用，且后端身份只能是 linux-bwrap（不编造）
      expect(support.backend).toBe('linux-bwrap')
    } else {
      expect(support.backend).toBe('none')
    }
  })

  it('探测失败 → unavailable（probe 注入失败路径）', () => {
    const support = detectSandboxSupport({ probe: () => false })
    expect(support.available).toBe(false)
    expect(support.backend).toBe('none')
  })
})

/** 假进程边界：记下每次启动的完整参数，子进程立刻以 0 退出、不产出任何输出。 */
function captureSpawn(): { argv: string[][]; deps: Pick<SandboxDeps, 'spawn'> } {
  const argv: string[][] = []
  const spawn = ((bin: string, args: string[]) => {
    argv.push([bin, ...args])
    const child = new EventEmitter() as unknown as ChildProcess
    child.stdout = new PassThrough() as unknown as ChildProcess['stdout']
    child.stderr = new PassThrough() as unknown as ChildProcess['stderr']
    child.kill = () => true
    queueMicrotask(() => child.emit('close', 0))
    return child
  }) as SandboxDeps['spawn']
  return { argv, deps: { spawn } }
}

describe('runSandboxed', () => {
  // 按本机真实探测分叉（CI 平台差异清偿 2026-11-12）：实现是双后端
  // （darwin sandbox-exec / linux bwrap），CI ubuntu runner 无 bwrap——产品如实
  // unavailable＋不执行子进程（fail-closed 是设计行为，本身就是被测语义）。
  // 不在 runner 装 bubblewrap 硬凑 ok 路径：GH ubuntu runner 的 AppArmor
  // unprivileged-userns 限制下 bwrap 运行态不可保证（装上≠可用，探测只查二进制
  // 会引入假可用新差异面）。两分支都是强断言，不是 skip。
  const sandboxReady = detectSandboxSupport().available

  it(sandboxReady
    ? 'ok：命令在沙箱内执行并回收输出'
    : '沙箱后端缺席：unavailable 且不执行子进程（CI ubuntu 无 bwrap，fail-closed 如实报）', async () => {
    const r = await runSandboxed({ argv: ['/bin/sh', '-c', 'echo sandboxed-ok'], cwd: scratch, timeoutMs: 10_000 })
    if (sandboxReady) {
      expect(r.status).toBe('ok')
      expect(r.exitCode).toBe(0)
      expect(r.stdout).toContain('sandboxed-ok')
      expect(r.stdoutTruncated).toBe(false)
      expect(r.stderrTruncated).toBe(false)
    } else {
      expect(r).toMatchObject({ status: 'unavailable', stdoutTruncated: false, stderrTruncated: false })
      expect(r.stdout).toBe('')
    }
  }, 20_000)

  it(sandboxReady
    ? 'env 净化：未入白名单的变量不可见（HOME 为空）'
    : '沙箱后端缺席：env 净化用例同判 unavailable（不执行即无泄漏面）', async () => {
    const r = await runSandboxed({ argv: ['/bin/sh', '-c', 'echo "[$HOME]"'], cwd: scratch, timeoutMs: 10_000 })
    if (sandboxReady) {
      expect(r.status).toBe('ok')
      expect(r.stdout.trim()).toBe('[]')
    } else {
      expect(r).toMatchObject({ status: 'unavailable' })
    }
  }, 20_000)

  it(sandboxReady
    ? '写白名单：writableRoots 外的写入被拒绝（非零退出）'
    : '沙箱后端缺席：写拒用例同判 unavailable（不执行即无写面）', async () => {
    const outside = join(tmpdir(), `denied-${Date.now()}.txt`)
    const r = await runSandboxed({ argv: ['/bin/sh', '-c', `touch ${outside} && echo wrote`], cwd: scratch, writableRoots: [scratch], timeoutMs: 10_000 })
    if (sandboxReady) {
      expect(r.status).toBe('ok')
      expect(r.exitCode).not.toBe(0)
    } else {
      expect(r).toMatchObject({ status: 'unavailable' })
      expect(existsSync(outside)).toBe(false)
    }
  }, 20_000)

  it(sandboxReady
    ? '写白名单内的目录可写'
    : '沙箱后端缺席：白名单内写用例同判 unavailable（fail-closed 不放行任何写）', async () => {
    const r = await runSandboxed({ argv: ['/bin/sh', '-c', 'touch allowed.txt'], cwd: scratch, writableRoots: [scratch], timeoutMs: 10_000 })
    if (sandboxReady) {
      expect(r.status).toBe('ok')
      expect(r.exitCode).toBe(0)
    } else {
      expect(r).toMatchObject({ status: 'unavailable' })
      expect(existsSync(join(scratch, 'allowed.txt'))).toBe(false)
    }
  }, 20_000)

  it(sandboxReady
    ? 'stdout/stderr 超过 64000 字符时有界截断并分别置 truncated'
    : '沙箱后端缺席：截断用例同判 unavailable，truncated 均为 false', async () => {
    const chunk100 = 'x'.repeat(100)
    const err100 = 'e'.repeat(100)
    const script = `i=0; while [ "$i" -lt 650 ]; do printf "${chunk100}"; printf "${err100}" >&2; i=$((i+1)); done`
    const r = await runSandboxed({ argv: ['/bin/sh', '-c', script], cwd: scratch, timeoutMs: 10_000 })
    if (sandboxReady) {
      expect(r.status).toBe('ok')
      expect(r.exitCode).toBe(0)
      expect(r.stdout).toHaveLength(64_000)
      expect(r.stderr).toHaveLength(64_000)
      expect(r.stdoutTruncated).toBe(true)
      expect(r.stderrTruncated).toBe(true)
    } else {
      expect(r).toMatchObject({ status: 'unavailable', stdoutTruncated: false, stderrTruncated: false })
    }
  }, 20_000)

  it('沙箱不可用 → unavailable 且不执行子进程（fail-closed）', async () => {
    const r = await runSandboxed({ argv: ['/bin/sh', '-c', 'echo must-not-run'], cwd: scratch }, { probe: () => false })
    expect(r).toMatchObject({ status: 'unavailable' })
    expect(r.stdout).toBe('')
  })

  // 2026-12-23 CI 存量红定谳：/dev/null 是设备节点。bwrap 给普通 --bind 的挂载加「禁设备访问」标志，
  // 只读根挂进来时 /dev 下的设备同样被禁，git 在沙箱里一启动就打不开 /dev/null（退出 128）；
  // Linux 上逐拍门禁因此把每个任务都记成「读不到提交号」且不再重试。设备节点必须走 --dev-bind。
  it('Linux：可写白名单里的设备节点用 --dev-bind，普通目录仍用 --bind', async () => {
    const { argv, deps } = captureSpawn()
    const writable = join(scratch, 'writable')
    mkdirSync(writable, { recursive: true })
    const r = await runSandboxed(
      { argv: ['git', 'rev-parse', 'HEAD'], cwd: scratch, writableRoots: ['/dev/null', writable] },
      { platform: 'linux', probe: () => true, ...deps },
    )
    expect(r.status).toBe('ok')
    const args = argv[0]!
    expect(args[0]).toBe('bwrap')
    const dev = args.indexOf('--dev-bind')
    const plain = args.indexOf('--bind')
    expect(dev).toBeGreaterThan(0)
    expect(plain).toBeGreaterThan(0)
    expect(args.slice(dev + 1, dev + 3)).toEqual(['/dev/null', '/dev/null'])
    expect(args.slice(plain + 1, plain + 3)).toEqual([writable, writable])
    // 只放行点名的这一个设备：不出现整目录放行的 --dev，也没有第二个设备绑定
    expect(args.filter((a) => a === '--dev')).toHaveLength(0)
    expect(args.filter((a) => a === '--dev-bind')).toHaveLength(1)
    expect(args.filter((a) => a === '--bind')).toHaveLength(1)
  })

  it('Linux：白名单里的路径不是设备节点（普通文件或不存在的路径）时不发 --dev-bind', async () => {
    const { argv, deps } = captureSpawn()
    const file = join(scratch, 'plain.txt')
    writeFileSync(file, 'x')
    await runSandboxed(
      { argv: ['true'], cwd: scratch, writableRoots: [file, join(scratch, 'missing')] },
      { platform: 'linux', probe: () => true, ...deps },
    )
    const args = argv[0]!
    expect(args).not.toContain('--dev-bind')
    expect(args.filter((a) => a === '--bind')).toHaveLength(2)
  })

  it('Linux 上没有 bwrap → unavailable，不起子进程（fail-closed）', async () => {
    const { argv, deps } = captureSpawn()
    const r = await runSandboxed({ argv: ['true'], cwd: scratch }, { platform: 'linux', probe: () => false, ...deps })
    expect(r).toMatchObject({ status: 'unavailable' })
    expect(argv).toHaveLength(0)
  })
})
