// Task 5 守门：deploy-agent-runtime 状态化输出与退出码（P1 部署核心）。
// 负例先行：kept（目标与模板不同、默认保留）必须 partial+exit 2——旧实现
// exit 0 属「保留旧文件仍报告成功」的 P0 实锤缺陷；missing 必须 failed+exit 1；
// 末行 RESULT status= 是机器可读状态面（inject 预检消费）。
import { describe, expect, it, beforeAll, afterAll, beforeEach, afterEach } from 'vitest'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync, existsSync, chmodSync, utimesSync, lutimesSync, symlinkSync, lstatSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const ROOT = resolve(__dirname, '../..')
const SCRIPT = join(ROOT, 'scripts/deploy-agent-runtime.mjs')

let tmp: string
let srcRoot: string
let dstRoot: string
let manifestPath: string

beforeAll(() => {
  tmp = mkdtempSync(join(tmpdir(), 'deploy-rt-'))
  srcRoot = join(tmp, 'rt-src')
  dstRoot = join(tmp, 'rt-dst')
  mkdirSync(join(srcRoot, 'sub'), { recursive: true })
  writeFileSync(join(srcRoot, 'same.py'), 'same-content\n')
  writeFileSync(join(srcRoot, 'sub/new.py'), 'fresh\n')
  manifestPath = join(tmp, 'runtime-manifest.json')
  writeFileSync(manifestPath, JSON.stringify({
    root: srcRoot, // 绝对 root：直接采用（测试隔离面）
    target: '~/.hermes/hermes-agent',
    files: [
      { source: 'same.py', dest: 'same.py' },
      { source: 'sub/new.py', dest: 'sub/new.py' },
    ],
  }))
})
afterAll(() => { rmSync(tmp, { recursive: true, force: true }) })

// 子进程超时：挂住时同步调用会堵住测试工作进程，vitest 的用例超时无法触发，整个 vitest 面停摆；
// 超时只兜挂死，超时信息并入输出，让失败可诊断。
// 不带 --single-threaded：部署脚本 2026-12-04 起改自然退出（挂账 N38-4），测试必须走与命令行、
// 注入链相同的起法，退回 process.exit() 时这里会以超时暴露，而不是被旗标盖住。
const SPAWN_TIMEOUT_MS = 120_000
const spawnNote = (r: { error?: unknown }) => (r.error ? `[spawn] ${(r.error as Error).message}\n` : '')

function run(args: string[]) {
  const r = spawnSync('node', [SCRIPT, ...args, '--runtime', dstRoot], {
    env: { ...process.env, RUNTIME_DEPLOY_MANIFEST: manifestPath },
    encoding: 'utf8',
    maxBuffer: 4 * 1024 * 1024,
    timeout: SPAWN_TIMEOUT_MS,
  })
  return { code: r.status ?? 1, out: spawnNote(r) + (r.stdout ?? '') + (r.stderr ?? '') }
}

describe('deploy-agent-runtime：状态化输出与退出码', () => {
  it('退出只经 exitCode：脚本源码不得出现 process.exit(（Node v24.22.1 高负载下它会把进程卡在退出路径）', () => {
    // 注释行里会出现这个写法的名字，只查代码
    const code = readFileSync(SCRIPT, 'utf8').split('\n').filter((l) => !l.trim().startsWith('//')).join('\n')
    expect(code).not.toContain('process.exit(')
  })

  it('全同 → exit 0 且末行 RESULT status=complete', () => {
    // 第一次 --apply 铺底（fresh copy 不算冲突）
    const first = run(['--apply'])
    expect(first.out.trimEnd().endsWith('RESULT status=complete')).toBe(true)
    expect(first.code).toBe(0)
    // 第二次全同
    const again = run([])
    expect(again.code).toBe(0)
    expect(again.out.trimEnd().endsWith('RESULT status=complete')).toBe(true)
    expect(existsSync(join(dstRoot, 'same.py'))).toBe(true)
  })

  it('负例：kept>0（目标与模板不同，默认保留）→ exit 2、RESULT status=partial、目标不被覆盖', () => {
    writeFileSync(join(dstRoot, 'same.py'), 'host-local-fix\n') // 宿主侧更新的本地修复
    const r = run([])
    expect(r.code).toBe(2)
    expect(r.out.trimEnd().endsWith('RESULT status=partial')).toBe(true)
    expect(r.out).toContain('保留目标')
    expect(readFileSync(join(dstRoot, 'same.py'), 'utf8')).toBe('host-local-fix\n')
  })

  it('负例：kept 状态下 --apply 也不得报 complete（partial 仍 exit 2）', () => {
    const r = run(['--apply'])
    expect(r.code).toBe(2)
    expect(r.out.trimEnd().endsWith('RESULT status=partial')).toBe(true)
    expect(readFileSync(join(dstRoot, 'same.py'), 'utf8')).toBe('host-local-fix\n')
  })

  it('--force 冲突：先备份再覆盖，exit 2/partial（conflict 必须产出 partial 而非成功）', () => {
    const r = run(['--apply', '--force'])
    expect(r.code).toBe(2)
    expect(r.out.trimEnd().endsWith('RESULT status=partial')).toBe(true)
    expect(readFileSync(join(dstRoot, 'same.py'), 'utf8')).toBe('same-content\n')
    const baks = (r.out.match(/same\.py\.bak\.\d+/g) ?? []).length
    expect(baks).toBeGreaterThan(0)
    // 备份文件真实存在且保留宿主旧内容
    const bakOnDisk = spawnSync('bash', ['-c', `ls ${dstRoot}/same.py.bak.* | head -1`], { encoding: 'utf8' }).stdout.trim()
    expect(readFileSync(bakOnDisk, 'utf8')).toBe('host-local-fix\n')
  })

  it('负例：源缺失 → exit 1、RESULT status=failed', () => {
    writeFileSync(manifestPath, JSON.stringify({
      root: srcRoot,
      target: '~/.hermes/hermes-agent',
      files: [{ source: 'ghost.py', dest: 'ghost.py' }],
    }))
    const r = run([])
    expect(r.code).toBe(1)
    expect(r.out.trimEnd().endsWith('RESULT status=failed')).toBe(true)
    expect(r.out).toContain('源缺失')
    // 还原清单供后续
    writeFileSync(manifestPath, JSON.stringify({
      root: srcRoot,
      target: '~/.hermes/hermes-agent',
      files: [
        { source: 'same.py', dest: 'same.py' },
        { source: 'sub/new.py', dest: 'sub/new.py' },
      ],
    }))
  })
})

// worktree 隔离守卫（2026-11-12 设计复盘 P0）：linked worktree 里跑 inject/npm test 时，
// 本脚本默认会把检出 runtime/ 同步到共享宿主树。守卫必须在「有实际写入 + 目标在检出外」
// 时 fail-closed；显式放行或 --runtime 隔离面不拦。CI 在普通克隆上跑，linked 判定用
// RUNTIME_DEPLOY_LINKED_WORKTREE 测试注入面固定（生产路径不读）。
describe('deploy-agent-runtime：worktree 宿主写入隔离', () => {
  // 影子重定向只作用于「默认清单 + 默认宿主目标」。用临时 HOME 保证任何情况下不写真宿主；
  // 自定义清单（RUNTIME_DEPLOY_MANIFEST）本身即既有测试隔离面，不叠加影子。
  const fakeHome = () => join(tmp, 'fake-home')
  const runHost = (extraEnv: Record<string, string> = {}) => {
    const env: NodeJS.ProcessEnv = { ...process.env, HOME: fakeHome(), ...extraEnv }
    delete env.RUNTIME_DEPLOY_MANIFEST
    const r = spawnSync('node', [SCRIPT], { env, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024, timeout: SPAWN_TIMEOUT_MS })
    return { code: r.status ?? 1, out: spawnNote(r) + (r.stdout ?? '') + (r.stderr ?? '') }
  }

  it('linked worktree 默认目标 → 写入重定向到检出内影子目录（不触宿主）', () => {
    const r = runHost({ RUNTIME_DEPLOY_LINKED_WORKTREE: '1' })
    expect(r.code).toBe(0)
    expect(r.out).toContain('.runtime-deploy-shadow')
    expect(r.out).toContain('RUNTIME_DEPLOY_ALLOW_WORKTREE=1')
    expect(r.out).toContain('RUNTIME_DEPLOY_ALLOW_HOST_WRITE=1')
    expect(existsSync(join(fakeHome(), '.hermes', 'hermes-agent'))).toBe(false)
  })

  it('linked worktree 仅设 ALLOW_WORKTREE 未设 ALLOW_HOST_WRITE → 仍重定向到影子目录', () => {
    const r = runHost({ RUNTIME_DEPLOY_LINKED_WORKTREE: '1', RUNTIME_DEPLOY_ALLOW_WORKTREE: '1' })
    expect(r.code).toBe(0)
    expect(r.out).toContain('.runtime-deploy-shadow')
    expect(existsSync(join(fakeHome(), '.hermes', 'hermes-agent'))).toBe(false)
  })

  it('linked worktree 双显式放行（ALLOW_WORKTREE=1 + ALLOW_HOST_WRITE=1）→ 目标恢复为宿主（临时 HOME）', () => {
    const r = runHost({
      RUNTIME_DEPLOY_LINKED_WORKTREE: '1',
      RUNTIME_DEPLOY_ALLOW_WORKTREE: '1',
      RUNTIME_DEPLOY_ALLOW_HOST_WRITE: '1',
    })
    expect(r.code).toBe(0)
    expect(r.out).not.toContain('.runtime-deploy-shadow')
    expect(r.out).toContain(join(fakeHome(), '.hermes', 'hermes-agent'))
  })

  it('非 linked（主检出/普通克隆）默认目标 → 方案 A 宿主单载体守卫重定向到影子目录（不触宿主）', () => {
    const r = runHost({ RUNTIME_DEPLOY_LINKED_WORKTREE: '0' })
    expect(r.code).toBe(0)
    expect(r.out).toContain('.runtime-deploy-shadow')
    expect(r.out).toContain('--export-host-patch')
    expect(r.out).toContain('RUNTIME_DEPLOY_ALLOW_HOST_WRITE=1')
    expect(existsSync(join(fakeHome(), '.hermes', 'hermes-agent'))).toBe(false)
  })

  it('非 linked 显式应急放行（RUNTIME_DEPLOY_ALLOW_HOST_WRITE=1）→ 目标恢复为宿主（临时 HOME）', () => {
    const r = runHost({ RUNTIME_DEPLOY_LINKED_WORKTREE: '0', RUNTIME_DEPLOY_ALLOW_HOST_WRITE: '1' })
    expect(r.code).toBe(0)
    expect(r.out).not.toContain('.runtime-deploy-shadow')
    expect(r.out).toContain(join(fakeHome(), '.hermes', 'hermes-agent'))
  })
})

describe('deploy-agent-runtime：认证镜像宿主拒写', () => {
  // 宿主安装树由宿主 patches/overlay.py 按认证镜像逐文件写入之后，任何直写都是错的：写进去的文件
  // 5 分钟内被看门狗还原并归档，期间启动的进程却会导入外来内容。判据只看目的地——目的地所在 home 的
  // patches/ 下同时有 overlay.py 与 apply-source-patches.sh——与它由哪种方式选中无关。
  // tmp 由文件顶部的 beforeAll 赋值，这里的路径只能在 beforeAll 里算
  let certHome: string
  let certRoot: string
  let certManifest: string
  const REFUSAL = '拒绝直写认证镜像管理的安装树'
  beforeAll(() => {
    certHome = join(tmp, 'cert-home')
    certRoot = join(certHome, 'hermes-agent')
    certManifest = join(tmp, 'cert-runtime-manifest.json')
    mkdirSync(join(certHome, 'patches'), { recursive: true })
    writeFileSync(join(certHome, 'patches', 'overlay.py'), '# 认证镜像机制的登记文件（沙箱占位）\n')
    writeFileSync(join(certHome, 'patches', 'apply-source-patches.sh'), '#!/usr/bin/env bash\n')
    writeFileSync(certManifest, JSON.stringify({
      root: srcRoot, // 绝对 root：直接采用（测试隔离面）
      target: '~/.hermes/hermes-agent',
      files: [
        { source: 'same.py', dest: 'same.py' },
        { source: 'sub/new.py', dest: 'sub/new.py' },
      ],
    }))
  })
  afterAll(() => { rmSync(certHome, { recursive: true, force: true }) })
  const runCert = (args: string[], extraEnv: Record<string, string> = {}) => {
    const env = { ...process.env, HOME: certHome, RUNTIME_DEPLOY_MANIFEST: certManifest, ...extraEnv }
    const r = spawnSync('node', [SCRIPT, ...args], { env, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024, timeout: SPAWN_TIMEOUT_MS })
    // 说明文字走 stderr、状态面走 stdout：末行 RESULT 只在 stdout 上取
    return { code: r.status ?? 1, out: spawnNote(r) + (r.stdout ?? '') + (r.stderr ?? ''), stdout: r.stdout ?? '' }
  }
  const lastLine = (stdout: string) => stdout.trim().split('\n').at(-1)
  const treeCreated = () => existsSync(join(certHome, '.hermes'))

  it('显式目标（--runtime）指向认证宿主的安装树 + --apply --force → exit 1、RESULT status=failed、不落任何文件', () => {
    const r = runCert(['--apply', '--force', '--runtime', certRoot])
    expect(r.code).toBe(1)
    expect(r.out).toContain(REFUSAL)
    expect(lastLine(r.stdout)).toBe('RESULT status=failed')
    expect(r.out).toContain('--export-host-patch')
    expect(r.out).toContain(join(certHome, 'patches', 'apply-source-patches.sh'))
    expect(existsSync(join(certRoot, 'same.py'))).toBe(false)
  })

  it('默认目标 + 应急放行（RUNTIME_DEPLOY_ALLOW_HOST_WRITE=1）落在认证宿主 → 同样拒绝', () => {
    const r = runCert(['--apply', '--force'], {
      RUNTIME_DEPLOY_LINKED_WORKTREE: '0',
      RUNTIME_DEPLOY_ALLOW_HOST_WRITE: '1',
      RUNTIME_DEPLOY_ALLOW_WORKTREE: '1',
    })
    expect(r.code).toBe(1)
    expect(r.out).toContain(REFUSAL)
    expect(lastLine(r.stdout)).toBe('RESULT status=failed')
    expect(treeCreated()).toBe(false)
  })

  it('对照：同一清单写到没有登记文件的普通目录 → 照常同步（拒绝的原因是认证登记，不是清单或参数）', () => {
    const plainRoot = join(tmp, 'plain-home', 'hermes-agent')
    const r = runCert(['--apply', '--runtime', plainRoot])
    expect(r.code).toBe(0)
    expect(r.out).not.toContain(REFUSAL)
    expect(lastLine(r.stdout)).toBe('RESULT status=complete')
    expect(existsSync(join(plainRoot, 'same.py'))).toBe(true)
    rmSync(join(tmp, 'plain-home'), { recursive: true, force: true })
  })

  it('对照：认证宿主上的只读盘点（不带 --apply）仍然放行', () => {
    const r = runCert(['--runtime', certRoot])
    expect(r.code).toBe(0)
    expect(r.out).not.toContain(REFUSAL)
    expect(treeCreated()).toBe(false)
  })
})

describe('部署后导入冒烟（宿主版本错配守卫）', () => {
  function makeTarget(ok: boolean): string {
    const target = mkdtempSync(join(tmpdir(), 'deploy-smoke-'))
    mkdirSync(join(target, 'gateway'), { recursive: true })
    writeFileSync(join(target, 'gateway', 'run.py'), '')
    const bin = join(target, '.venv', 'bin')
    mkdirSync(bin, { recursive: true })
    const py = join(bin, 'python')
    writeFileSync(py, ok
      ? '#!/bin/sh\nexit 0\n'
      : '#!/bin/sh\necho "ImportError: boom" >&2\nexit 1\n')
    chmodSync(py, 0o755)
    return target
  }

  function runTarget(target: string) {
    const r = spawnSync('node', [SCRIPT, '--apply', '--runtime', target], {
      env: {
        ...process.env,
        RUNTIME_DEPLOY_MANIFEST: manifestPath,
        RUNTIME_DEPLOY_SKIP_IMPORT_SMOKE: '',
      },
      encoding: 'utf8',
      maxBuffer: 4 * 1024 * 1024,
      timeout: SPAWN_TIMEOUT_MS,
    })
    return { code: r.status ?? 1, out: spawnNote(r) + (r.stdout ?? '') + (r.stderr ?? '') }
  }

  it('gateway.run 导入成功 → complete', () => {
    const target = makeTarget(true)
    try {
      const r = runTarget(target)
      expect(r.code).toBe(0)
      expect(r.out).toContain('import smoke: gateway.run imports')
      expect(r.out.trimEnd().endsWith('RESULT status=complete')).toBe(true)
    } finally {
      rmSync(target, { recursive: true, force: true })
    }
  })

  it('gateway.run 导入失败 → failed/exit 1，并给出备份回滚提示', () => {
    const target = makeTarget(false)
    try {
      const r = runTarget(target)
      expect(r.code).toBe(1)
      expect(r.out).toContain('import smoke failed')
      expect(r.out).toContain('回滚')
      expect(r.out.trimEnd().endsWith('RESULT status=failed')).toBe(true)
    } finally {
      rmSync(target, { recursive: true, force: true })
    }
  })

  // 2026-12-03 宿主事故：部署把 gateway/run_busy.py 的命令表写回含 `subgoal` 的旧版，而上游
  // 已删它的 handler——`import gateway.run` 照常通过，网关重启后每条入站回合都在
  // _command_handler_table 的 getattr 处 AttributeError。冒烟因此追加命令表悬空探针
  //（导入成功不等于能服务）。探针本体是一段 Python，shell 假 python 测不到，这里用真
  // python3 跑；环境没有 python3 就跳过，不拿假通过充数。
  const hasPython3 = spawnSync('python3', ['-c', 'import sys']).status === 0
  const danglingRunner = [
    'class GatewayRunner:',
    '    _PLAIN_COMMANDS = ("status", "subgoal")',
    '    _COMMAND_HANDLER_ALIASES = {}',
    '    def _handle_status_command(self): ...',
    '',
  ].join('\n')
  const healthyRunner = [
    'class GatewayRunner:',
    '    _PLAIN_COMMANDS = ("status", "restart")',
    '    _COMMAND_HANDLER_ALIASES = {}',
    '    def _handle_status_command(self): ...',
    '    def _handle_restart_command(self): ...',
    '',
  ].join('\n')

  ;(hasPython3 ? it : it.skip)('gateway.run 可导入但命令表有悬空 handler → failed/exit 1；补齐 handler 后 → complete', () => {
    const target = makeTarget(true)
    const py = join(target, '.venv', 'bin', 'python')
    const runPy = join(target, 'gateway', 'run.py')
    try {
      writeFileSync(py, '#!/bin/sh\nexec python3 "$@"\n')
      chmodSync(py, 0o755)
      writeFileSync(runPy, danglingRunner)
      const bad = runTarget(target)
      expect(bad.code).toBe(1)
      expect(bad.out).toContain('dangling gateway commands: subgoal')
      expect(bad.out.trimEnd().endsWith('RESULT status=failed')).toBe(true)

      writeFileSync(runPy, healthyRunner)
      const good = runTarget(target)
      expect(good.code).toBe(0)
      expect(good.out).toContain('command table resolves')
      expect(good.out.trimEnd().endsWith('RESULT status=complete')).toBe(true)
    } finally {
      rmSync(target, { recursive: true, force: true })
    }
  })
})

// N38-21 根治（规格 2026-12-05-n38-round2-decisions 变更 5、验收 7）：导出中途被杀会在系统临时目录
// 留下 aistudio-export-patch-* 工作目录，导出开始前要清掉其中超过 24 小时的旧目录。
// 经真实导出入口验证：临时根用 TMPDIR 交给子进程（os.tmpdir() 在 POSIX 上读它），清扫因此落在
// 夹具目录里——既证明清扫的默认根仍是 os.tmpdir()，又不碰真实系统临时目录（本机可能有其他
// 会话的在途导出）。宿主仓指向不存在的目录：导出在清扫之后的第一个 git 调用失败退出，
// 用例只取清扫这一步的副作用，不读真实宿主、补丁与 HOME。
const osTmpdirFollowsEnv = spawnSync('node', ['-p', 'require("node:os").tmpdir()'], {
  env: { ...process.env, TMPDIR: '/aistudio-tmpdir-probe' },
  encoding: 'utf8',
}).stdout.trim() === '/aistudio-tmpdir-probe'
const runningAsRoot = typeof process.getuid === 'function' && process.getuid() === 0

describe('deploy-agent-runtime：导出前清扫旧导出目录（N38-21）', () => {
  const PREFIX = 'aistudio-export-patch-'
  const HOUR_MS = 60 * 60 * 1000
  const STALE_AGE_MS = 25 * HOUR_MS // 阈值两侧各留余量，不贴 24 小时边界
  let root: string

  beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'deploy-sweep-')) })
  afterEach(() => { rmSync(root, { recursive: true, force: true }) })

  // TMPDIR 不被 os.tmpdir() 采信的平台（如 Windows）上夹具根交不到子进程手里，跳过，不拿假通过充数
  const sweepIt = osTmpdirFollowsEnv ? it : it.skip

  // 夹具目录：先写内容，再把目录自身的 mtime 设到 ageMs 之前（目录内容的新旧不参与判定）
  const makeDir = (name: string, ageMs: number, fileSizes: number[] = [16]): string => {
    const dir = join(root, name)
    mkdirSync(join(dir, 'nested'), { recursive: true })
    fileSizes.forEach((size, i) => {
      writeFileSync(i % 2 === 0 ? join(dir, `part${i}.bin`) : join(dir, 'nested', `part${i}.bin`), Buffer.alloc(size))
    })
    const at = new Date(Date.now() - ageMs)
    utimesSync(dir, at, at)
    return dir
  }
  const runExport = () => {
    const r = spawnSync('node', [SCRIPT, '--export-host-patch',
      '--host-repo', join(root, 'no-such-host-repo'),
      '--specs', join(root, 'no-such-specs.sh'),
      '--out', join(root, 'no-such-out.patch')], {
      env: { ...process.env, TMPDIR: root },
      encoding: 'utf8',
      maxBuffer: 4 * 1024 * 1024,
      timeout: SPAWN_TIMEOUT_MS,
    })
    // 导出失败时 FAILED 一行走 stderr、RESULT 末行走 stdout：两路各存各的，不拼成一个串再比末行
    const stdout = r.stdout ?? ''
    const stderr = r.stderr ?? ''
    return { code: r.status ?? 1, stdout, stderr, out: spawnNote(r) + stdout + stderr }
  }
  // 夹具根里跑完后剩下的全部条目：被清掉什么、留下什么、导出自己的工作目录是否已由 finally 收走
  const rootEntries = () => readdirSync(root).sort()
  // 导出走过了清扫、停在宿主仓不存在这一步：清扫没有吞掉导出
  const expectStoppedAtHostRepo = (r: ReturnType<typeof runExport>) => {
    expect(r.code).toBe(1)
    expect(r.stderr).toContain('[export-host-patch] FAILED: git rev-parse')
    expect(r.stdout.trimEnd().endsWith('RESULT status=failed')).toBe(true)
  }

  sweepIt('超过 24 小时的匹配目录被删并打印目录名与体量；清扫根取 os.tmpdir() 的默认值', () => {
    makeDir(`${PREFIX}stale0001`, STALE_AGE_MS, [2 * 1024 * 1024, 512 * 1024])
    makeDir(`${PREFIX}stale0002`, 72 * HOUR_MS)
    const r = runExport()
    expectStoppedAtHostRepo(r)
    // 没有任何参数指定临时根：旧目录是在 TMPDIR（即子进程的 os.tmpdir()）下被找到并删除的
    expect(rootEntries()).toEqual([])
    expect(r.out).toContain(`删除 ${root}/${PREFIX}stale0001（2.5 MB，2 个文件，25.0 小时未改动）`)
    expect(r.out).toContain(`删除 ${root}/${PREFIX}stale0002（16 B，1 个文件，72.0 小时未改动）`)
  })

  sweepIt('24 小时内的匹配目录保留（并行或刚被杀的导出）', () => {
    makeDir(`${PREFIX}fresh0001`, HOUR_MS)
    makeDir(`${PREFIX}fresh0002`, 23 * HOUR_MS)
    const r = runExport()
    expectStoppedAtHostRepo(r)
    expect(rootEntries()).toEqual([`${PREFIX}fresh0001`, `${PREFIX}fresh0002`])
    expect(existsSync(join(root, `${PREFIX}fresh0002`, 'part0.bin'))).toBe(true)
    expect(r.out).toContain('下没有超过')
    expect(r.out).not.toContain('清扫旧导出目录：删除')
  })

  sweepIt('名字不匹配的目录一律不碰（无关名字、含前缀但不开头、近似拼写）', () => {
    const kept = [
      makeDir('other-tool-abc123', STALE_AGE_MS),
      makeDir('not-aistudio-export-patch-abc', STALE_AGE_MS),
      makeDir('aistudio-export-patchx-abc', STALE_AGE_MS),
    ]
    const r = runExport()
    expectStoppedAtHostRepo(r)
    for (const d of kept) expect(existsSync(d)).toBe(true)
    expect(rootEntries()).toEqual(kept.map((d) => d.slice(root.length + 1)).sort())
    expect(r.out).toContain('下没有超过')
    expect(r.out).not.toContain('清扫旧导出目录：删除')
  })

  sweepIt('名字匹配但不是目录的条目不碰（普通文件、指向别处的符号链接）', () => {
    const at = new Date(Date.now() - STALE_AGE_MS)
    const file = join(root, `${PREFIX}afile`)
    writeFileSync(file, 'not a directory\n')
    utimesSync(file, at, at)
    const victim = makeDir('victim-dir', STALE_AGE_MS) // 链接目标也设成旧的：把链接当成目录去跟随的错误判法才会暴露
    const link = join(root, `${PREFIX}zlink`)
    symlinkSync(victim, link, 'dir')
    lutimesSync(link, at, at)
    const r = runExport()
    expectStoppedAtHostRepo(r)
    expect(existsSync(file)).toBe(true)
    expect(lstatSync(link).isSymbolicLink()).toBe(true)
    expect(existsSync(join(victim, 'part0.bin'))).toBe(true)
    expect(rootEntries()).toEqual([`${PREFIX}afile`, `${PREFIX}zlink`, 'victim-dir'])
    expect(r.out).not.toContain('清扫旧导出目录：删除')
  })

  // 目录去掉写权限且里面有文件：非 root 下删不掉，等价于「权限、被占用」这一类清扫失败
  ;(runningAsRoot ? it.skip : sweepIt)('清扫失败只告警不阻断导出：其余旧目录照常清扫，删不掉的留给下次导出再试', () => {
    const locked = makeDir(`${PREFIX}a1locked`, STALE_AGE_MS)
    const later = makeDir(`${PREFIX}z9free`, STALE_AGE_MS)
    chmodSync(locked, 0o500)
    chmodSync(later, 0o500)
    try {
      // 第一段：两个都删不掉
      const first = runExport()
      expect(rootEntries()).toEqual([`${PREFIX}a1locked`, `${PREFIX}z9free`])
      expect(first.out).toContain(`${PREFIX}a1locked`)
      expect(first.out).toContain(`${PREFIX}z9free`)
      expect(first.out).not.toContain('下没有超过') // 有旧目录没删掉，不得再报「没有旧目录」
      expectStoppedAtHostRepo(first)
      // 第二段：按名字序先撞上仍删不掉的那个，后面的照常清掉（单条失败不断链）
      chmodSync(later, 0o700)
      const second = runExport()
      expect(rootEntries()).toEqual([`${PREFIX}a1locked`])
      expect(second.out).toContain(`删除 ${root}/${PREFIX}z9free（`)
      expectStoppedAtHostRepo(second)
    } finally {
      for (const d of [locked, later]) if (existsSync(d)) chmodSync(d, 0o700)
    }
  })
})
