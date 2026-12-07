// 回归入口的整机约束守门（2026-12-07）。
// 锁六件事：①单飞锁——同一时刻整机只跑一套回归，后来者排队，残留锁能被安全接管，只删自己那一份；
// ②负载闸——1 分钟负载超过核数的倍数就等，等不到按环境不满足退出，并且不把已拿到的锁留着；
// ③测试子进程默认限并发并降优先级，调用方或矩阵显式给了并发就不覆盖；
// ④入口闸的锁标记随各面下传，面里的测试再调用执行器时不会自己等自己；
// ⑤执行器被中断时先停子进程再放锁；⑥入口确实接线：run 过闸、plan 不占锁、等不到时退出 2。
// 事故背景见 scripts/regression-matrix.mjs 里 GATE_DEFAULTS 上方的注释。
import { describe, expect, it, beforeAll, afterAll } from 'vitest'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { getPriority, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const ROOT = resolve(__dirname, '../..')
const SCRIPT = resolve(ROOT, 'scripts/regression-matrix.mjs')
const LOCK_NAME = 'aistudio-regression-matrix.lock'
const mod = () => import('../regression-matrix.mjs')
const sleep = (ms: number) => new Promise((done) => { setTimeout(done, ms) })

let tmp = ''
beforeAll(() => { tmp = mkdtempSync(join(tmpdir(), 'regress-gate-')) })
afterAll(() => { rmSync(tmp, { recursive: true, force: true }) })

/** 另一个活着的进程持有的锁（父进程的进程号在本用例期间一定活着）。 */
const otherLock = (dir: string, over: Record<string, unknown> = {}) => {
  mkdirSync(dir, { recursive: true })
  const file = join(dir, LOCK_NAME)
  writeFileSync(file, JSON.stringify({ pid: process.ppid, startedAt: Date.now() - 60_000, scope: 'full', cwd: '/elsewhere', ...over }))
  return file
}
/** 假时钟：只有「等待」会推进时间，判定逻辑因此不依赖真实时间。 */
const clock = (start = 1_000_000) => {
  let at = start
  return { now: () => at, advance: (ms: number) => { at += ms } }
}
const isAlive = (pid: number) => { try { process.kill(pid, 0); return true } catch { return false } }

describe('闸门设置', () => {
  it('默认值：并发 4、谦让 10、负载倍数 3，负载等待上限 10 分钟', async () => {
    const { gateSettings, GATE_DEFAULTS } = await mod()
    expect(gateSettings({})).toEqual({ ...GATE_DEFAULTS })
    expect([GATE_DEFAULTS.maxWorkers, GATE_DEFAULTS.nice, GATE_DEFAULTS.loadFactor, GATE_DEFAULTS.loadWaitMs])
      .toEqual([4, 10, 3, 600_000])
  })

  it('环境变量可调；等待上限 0 表示不等', async () => {
    const { gateSettings } = await mod()
    const s = gateSettings({
      AISTUDIO_REGRESS_MAX_WORKERS: '2', AISTUDIO_REGRESS_NICE: '19', AISTUDIO_REGRESS_LOAD_FACTOR: '2.5',
      AISTUDIO_REGRESS_LOCK_WAIT_MS: '0', AISTUDIO_REGRESS_LOAD_WAIT_MS: '0',
    })
    expect([s.maxWorkers, s.nice, s.loadFactor, s.lockWaitMs, s.loadWaitMs]).toEqual([2, 19, 2.5, 0, 0])
  })

  it('取值不合法是用法错误并点名变量，不静默回落到默认值', async () => {
    const { gateSettings } = await mod()
    for (const bad of ['abc', '-1', '1.5', '0']) {
      let caught: any = null
      try { gateSettings({ AISTUDIO_REGRESS_MAX_WORKERS: bad }) } catch (err) { caught = err }
      expect(caught?.category, bad).toBe('usage')
      expect(String(caught?.message), bad).toContain('AISTUDIO_REGRESS_MAX_WORKERS')
    }
    let nice: any = null
    try { gateSettings({ AISTUDIO_REGRESS_NICE: '20' }) } catch (err) { nice = err }
    expect(nice?.category).toBe('usage')
  })
})

describe('整机单飞锁', () => {
  it('空闲时拿到锁，锁文件记下持有者、档位与目录', async () => {
    const { acquireLock, lockFileFor, readLockFile, GATE_DEFAULTS } = await mod()
    const file = lockFileFor(tmp, GATE_DEFAULTS)
    expect(acquireLock(file, { scope: 'merge', cwd: tmp }, { now: 1000 })).toEqual({ ok: true })
    expect(readLockFile(file)).toMatchObject({ pid: process.pid, startedAt: 1000, scope: 'merge', cwd: tmp })
  })

  it('锁被活着的进程持有时拿不到，报出持有者，对方的锁文件原样保留', async () => {
    const { acquireLock, GATE_DEFAULTS } = await mod()
    const file = otherLock(join(tmp, 'held'))
    const got = acquireLock(file, { scope: 'merge', cwd: tmp })
    expect(got.ok).toBe(false)
    expect(got.holder).toMatchObject({ pid: process.ppid, scope: 'full', cwd: '/elsewhere' })
    expect(JSON.parse(readFileSync(file, 'utf8')).pid).toBe(process.ppid)
  })

  it('持有者进程已不在：残留锁被接管', async () => {
    const { acquireLock, readLockFile, GATE_DEFAULTS } = await mod()
    const file = otherLock(join(tmp, 'dead'), { pid: 999_999_999 })
    expect(acquireLock(file, { scope: 'merge', cwd: tmp })).toEqual({ ok: true })
    expect(readLockFile(file).pid).toBe(process.pid)
  })

  it('持有时间超过上限：进程号还活着也当残留（防进程号被别的进程复用）', async () => {
    const { acquireLock, readLockFile, GATE_DEFAULTS } = await mod()
    const now = Date.now()
    const file = otherLock(join(tmp, 'old'), { startedAt: now - GATE_DEFAULTS.staleLockMs - 1 })
    expect(acquireLock(file, { scope: 'merge', cwd: tmp }, { now })).toEqual({ ok: true })
    expect(readLockFile(file).pid).toBe(process.pid)
  })

  it('锁文件在却读不出内容：刚写的当作被持有，超过 1 分钟当残留', async () => {
    const { acquireLock, GATE_DEFAULTS } = await mod()
    const dir = join(tmp, 'blank')
    mkdirSync(dir)
    const file = join(dir, LOCK_NAME)
    writeFileSync(file, '{"pid":')
    expect(acquireLock(file, { scope: 'merge', cwd: tmp }).ok).toBe(false)
    const old = (Date.now() - GATE_DEFAULTS.blankLockMs - 1) / 1000
    utimesSync(file, old, old)
    expect(acquireLock(file, { scope: 'merge', cwd: tmp })).toEqual({ ok: true })
  })

  it('放锁只删自己那一份', async () => {
    const { acquireLock, releaseLock, GATE_DEFAULTS } = await mod()
    const file = otherLock(join(tmp, 'release'))
    expect(releaseLock(file)).toBe(false)
    expect(existsSync(file)).toBe(true)
    expect(acquireLock(file, { scope: 'merge', cwd: tmp }, { now: Date.now() + GATE_DEFAULTS.staleLockMs + 1 })).toEqual({ ok: true })
    expect(releaseLock(file)).toBe(true)
    expect(existsSync(file)).toBe(false)
    expect(releaseLock(file)).toBe(false)
  })

  it('两个等待者先后看上同一把残留锁：只有一个拿得到', async () => {
    const { acquireLock, GATE_DEFAULTS } = await mod()
    const file = otherLock(join(tmp, 'race'), { pid: 999_999_999 })
    const first = acquireLock(file, { scope: 'merge', cwd: tmp })
    const second = acquireLock(file, { scope: 'full', cwd: tmp })
    expect(first.ok).toBe(true)
    expect(second).toMatchObject({ ok: false, holder: { pid: process.pid, scope: 'merge' } })
  })
})

describe('入口闸：排队与负载', () => {
  const settings = (over: Record<string, unknown>) => ({ ...over })
  /** 进程内的入口闸调用一律经这里：负载读数默认给空闲值。排队与沿用两类用例的结论只取决于锁，
   * 不随机器当时的负载变——2026-12-07 合并档回归在 1 分钟负载 73.9 的机器上查出三例因此变红
   * （负载闸在假时钟里等满上限后拒了执行，或在不走动的假时钟里空转）。测负载闸的用例显式给读数。 */
  const idleGate = async (over: Record<string, unknown>) => {
    const { enterGate } = await mod()
    return enterGate({ load: () => [0, 0, 0], ...over })
  }

  it('锁被占用时按间隔重试，锁一空就继续；进度行按节流间隔出', async () => {
    const { lockFileFor, readLockFile, GATE_DEFAULTS } = await mod()
    const lockDir = join(tmp, 'queue')
    const file = otherLock(lockDir)
    const pauses: number[] = []
    const notes: string[] = []
    const tick = clock()
    const gate = await idleGate({
      scope: 'merge', settings: settings({ ...GATE_DEFAULTS, lockPollMs: 5_000 }), lockDir,
      now: tick.now, pause: async (ms) => { pauses.push(ms); tick.advance(ms); if (pauses.length === 3) rmSync(file) },
      note: (line: string) => notes.push(line),
    })
    expect(pauses).toEqual([5_000, 5_000, 5_000])
    expect(notes.length).toBe(1)  // 三次等待共 15 秒，不足 60 秒的节流间隔：只出首条
    expect(notes[0]).toContain('等整机回归锁')
    expect(notes[0]).toContain(`pid ${process.ppid}`)
    expect(gate.owned).toBe(true)
    expect(readLockFile(file).pid).toBe(process.pid)
  })

  it('等到上限锁仍不空：环境类错误，说明持有者，并提示不要绕过入口', async () => {
    const { GATE_DEFAULTS } = await mod()
    const lockDir = join(tmp, 'busy')
    otherLock(lockDir)
    const tick = clock()
    const pauses: number[] = []
    let caught: any = null
    try {
      await idleGate({
        scope: 'merge', settings: settings({ ...GATE_DEFAULTS, lockWaitMs: 1_200, lockPollMs: 500 }), lockDir,
        now: tick.now, pause: async (ms) => { pauses.push(ms); tick.advance(ms) },
      })
    } catch (err) { caught = err }
    expect(caught?.category).toBe('environment')
    expect(caught.reason).toContain('整机回归锁被占用')
    expect(caught.reason).toContain(`pid ${process.ppid}`)
    expect(caught.remediation).toContain('不要改走 npm test 或 npx vitest 绕过入口')
    expect(pauses).toEqual([500, 500, 500])  // 0、500、1000 毫秒时都还在等，1200 毫秒到上限
  })

  it('等待上限为 0 时不等，直接判环境不满足', async () => {
    const { GATE_DEFAULTS } = await mod()
    const lockDir = join(tmp, 'nowait')
    otherLock(lockDir)
    const pauses: number[] = []
    await expect(idleGate({
      scope: 'merge', settings: settings({ ...GATE_DEFAULTS, lockWaitMs: 0 }), lockDir, now: clock().now,
      pause: async (ms) => { pauses.push(ms) },
    })).rejects.toMatchObject({ category: 'environment' })
    expect(pauses).toEqual([])
  })

  it('负载高于「核数 × 倍数」就等，回落到上限以内就开跑', async () => {
    const { GATE_DEFAULTS } = await mod()
    const lockDir = join(tmp, 'load-ok')
    mkdirSync(lockDir)
    const loads = [45, 31, 29.9]
    const pauses: number[] = []
    const gate = await idleGate({
      scope: 'merge', settings: settings({ ...GATE_DEFAULTS, loadPollMs: 10_000 }), lockDir,
      now: clock().now, load: () => [loads.shift() ?? 0, 0, 0], cores: () => 10,
      pause: async (ms) => { pauses.push(ms) },
    })
    expect(gate.owned).toBe(true)
    expect(pauses).toEqual([10_000, 10_000])
    expect(loads).toHaveLength(0)  // 第三次读数 29.9 不超过上限 30，才放行
  })

  it('负载一直不回落：环境类错误，带上读数与上限，并且不放着已拿到的锁', async () => {
    const { lockFileFor, GATE_DEFAULTS } = await mod()
    const lockDir = join(tmp, 'load-high')
    mkdirSync(lockDir)
    const tick = clock()
    let caught: any = null
    try {
      await idleGate({
        scope: 'merge', settings: settings({ ...GATE_DEFAULTS, loadWaitMs: 20_000, loadPollMs: 10_000 }), lockDir,
        now: tick.now, load: () => [80, 0, 0], cores: () => 10, pause: async (ms) => { tick.advance(ms) },
      })
    } catch (err) { caught = err }
    expect(caught?.category).toBe('environment')
    expect(caught.reason).toContain('1 分钟负载 80.0')
    expect(caught.reason).toContain('核数 10 × 3 = 30')
    expect(existsSync(lockFileFor(lockDir, GATE_DEFAULTS))).toBe(false)
  })

  it('自定义锁目录不存在是用法错误，不留下半截状态', async () => {
    const { GATE_DEFAULTS, LOCK_DIR_ENV } = await mod()
    let caught: any = null
    try {
      await idleGate({ scope: 'merge', settings: settings(GATE_DEFAULTS), lockDir: join(tmp, 'no-such-dir'), now: clock().now, env: { [LOCK_DIR_ENV]: '' } })
    } catch (err) { caught = err }
    expect(caught?.category).toBe('usage')
    expect(caught.message).toContain('锁目录不存在')
  })

  it('本进程跑在另一套回归的子进程里时不抢锁：祖先的锁仍有效就沿用', async () => {
    const { readLockFile, GATE_DEFAULTS, LOCK_HELD_ENV } = await mod()
    const lockDir = join(tmp, 'inherit')
    const file = otherLock(lockDir)
    const pauses: number[] = []
    // 等待上限取 0：不沿用祖先锁时必须当场判环境不满足，不能带着不走动的假时钟空转（那会把测试进程卡死）。
    const gate = await idleGate({
      scope: 'merge', settings: settings({ ...GATE_DEFAULTS, lockWaitMs: 0 }), lockDir, now: clock().now,
      env: { [LOCK_HELD_ENV]: file }, pause: async (ms) => { pauses.push(ms) },
    })
    expect(gate.owned).toBe(false)
    expect(pauses).toEqual([])
    expect(readLockFile(file).pid).toBe(process.ppid)  // 祖先的锁没被动过
  })

  it('祖先的锁标记指向一把已失效的锁时照常抢锁', async () => {
    const { readLockFile, GATE_DEFAULTS, LOCK_HELD_ENV } = await mod()
    const lockDir = join(tmp, 'inherit-stale')
    const file = otherLock(lockDir, { pid: 999_999_999 })
    const gate = await idleGate({
      scope: 'merge', settings: settings({ ...GATE_DEFAULTS, lockWaitMs: 0 }), lockDir, now: clock().now, env: { [LOCK_HELD_ENV]: file },
    })
    expect(gate.owned).toBe(true)
    expect(readLockFile(file).pid).toBe(process.pid)
  })
})

const fixture = (over: Record<string, unknown>) => ({
  id: 'fx', title: '夹具', scopes: ['prepush'], prepush: 'always', covers: [], ci: null,
  run: { argv: ['node', '-e', 'process.exit(0)'], timeoutMs: 20_000 }, ...over,
})
const PROBE = 'console.log(JSON.stringify({forks: process.env.VITEST_MAX_FORKS ?? null, threads: process.env.VITEST_MAX_THREADS ?? null, '
  + 'workers: process.env.VITEST_MAX_WORKERS ?? null, nice: require("node:os").getPriority(), held: process.env.AISTUDIO_REGRESS_LOCK_HELD ?? null}))'
const bare = () => ({ PATH: process.env.PATH })

describe('测试子进程：默认限并发与低优先级（真实子进程）', () => {
  it('调用方没给并发时，子进程拿到默认并发 4，并以更低的优先级运行', async () => {
    const { runAxis, GATE_DEFAULTS } = await mod()
    const r = await runAxis(fixture({ run: { argv: ['node', '-e', PROBE], timeoutMs: 20_000 } }), { root: tmp, env: bare(), python: null, stream: null })
    expect([r.status, r.reason]).toEqual(['passed', null])
    const seen = JSON.parse(r.tail)
    expect([seen.forks, seen.threads, seen.workers]).toEqual(['4', '4', '4'])
    expect(seen.held).toBeNull()  // 没经过入口闸的直接调用不带锁标记
    // 只降不升：子进程的谦让度恰为「默认值与本测试进程当前值中更谦让的那个」。本测试进程若已被调低过优先级
    // （例如在 nice 下运行），子进程继承的就是那个值，入口不再动它——这种运行方式下分不出「有没有降优先级」。
    if (process.platform !== 'win32') expect(seen.nice).toBe(Math.max(GATE_DEFAULTS.nice, getPriority()))
  })

  it('调用方显式给了并发就不覆盖；缺的变量仍按默认补上', async () => {
    const { runAxis } = await mod()
    const r = await runAxis(fixture({ run: { argv: ['node', '-e', PROBE], timeoutMs: 20_000 } }), { root: tmp, env: { ...bare(), VITEST_MAX_FORKS: '2' }, python: null, stream: null })
    const seen = JSON.parse(r.tail)
    expect([seen.forks, seen.threads, seen.workers]).toEqual(['2', '4', '4'])
  })

  it('矩阵里该面声明的环境变量优先于入口的默认值', async () => {
    const { runAxis } = await mod()
    const r = await runAxis(fixture({ run: { argv: ['node', '-e', PROBE], timeoutMs: 20_000, env: { VITEST_MAX_FORKS: '1' } } }), { root: tmp, env: bare(), python: null, stream: null })
    expect(JSON.parse(r.tail).forks).toBe('1')
  })

  it('runPlan 把入口闸的锁标记传给各面；没有入口闸就没有标记', async () => {
    const { runPlan, GATE_DEFAULTS } = await mod()
    const axis = fixture({ run: { argv: ['node', '-e', PROBE], timeoutMs: 20_000 } })
    const matrix = { python: { candidates: [], fallback: null }, axes: [axis] }
    const selection = { scope: 'prepush', axes: [{ axis, reason: 'always' }] }
    const plain = await runPlan(matrix, selection, { root: tmp, env: bare(), stream: null })
    expect(JSON.parse(plain[0].tail).held).toBeNull()
    const gated = await runPlan(matrix, selection, {
      root: tmp, env: bare(), stream: null, gate: { lockFile: '/tmp/ancestor.lock', owned: false, settings: { ...GATE_DEFAULTS, nice: 0 } },
    })
    const seen = JSON.parse(gated[0].tail)
    expect(seen.held).toBe('/tmp/ancestor.lock')
    if (process.platform !== 'win32') expect(seen.nice).toBe(getPriority())  // 入口闸给的谦让度生效（这里显式给了 0：不再调低）
  })
})

const DRIVER = [
  "import { pathToFileURL } from 'node:url'",
  'const [file, script] = process.argv.slice(2)',
  'const m = await import(pathToFileURL(script).href)',
  "if (!m.acquireLock(file, { scope: 'test', cwd: file }, {}).ok) { process.stdout.write('not-acquired\\n'); process.exit(3) }",
  'm.holdLockUntilExit(file)',
  "process.stdout.write('locked\\n')",
  "await m.runAxis({ id: 'fx', title: 'fx', run: { argv: [process.execPath, '-e', 'console.log(\"child \" + process.pid); setTimeout(() => {}, 20000)'], timeoutMs: 30_000 } },",
  "  { root: file.slice(0, file.lastIndexOf('/')), env: { PATH: process.env.PATH }, python: null, stream: (text) => process.stdout.write(text) })",
  "process.stdout.write('finished\\n')",
].join('\n')

describe('中断时先停子进程再放锁（真进程）', () => {
  it('执行器收到 SIGTERM：测试子进程被停掉，锁被释放，以 143 退出', async () => {
    const { readLockFile } = await mod()
    const dir = join(tmp, 'signal')
    mkdirSync(dir)
    const file = join(dir, LOCK_NAME)
    const driver = join(dir, 'driver.mjs')
    writeFileSync(driver, DRIVER)
    const child = spawn(process.execPath, [driver, file, SCRIPT], { stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    child.stdout!.on('data', (chunk) => { out += chunk.toString() })
    child.stderr!.on('data', (chunk) => { out += chunk.toString() })
    const deadline = Date.now() + 15_000
    while (!/child \d+/.test(out) && Date.now() < deadline) await sleep(20)
    const workerPid = Number(/child (\d+)/.exec(out)?.[1])
    expect(workerPid, out).toBeGreaterThan(0)
    expect(readLockFile(file)?.pid).toBe(child.pid)
    child.kill('SIGTERM')
    const code = await new Promise<number | null>((done) => { child.once('exit', (exitCode) => done(exitCode)) })
    expect(code).toBe(143)
    expect(out).not.toContain('finished')
    expect(existsSync(file), '锁已释放').toBe(false)
    // 子进程先于执行器停下后由系统回收，回收前的极短瞬间进程号仍在表里：给它最多 2 秒
    for (let i = 0; i < 100 && isAlive(workerPid); i += 1) await sleep(20)
    expect(isAlive(workerPid), '测试子进程应随执行器一起停下').toBe(false)
  }, 30_000)
})

const cli = (args: string[], env: Record<string, string>) => new Promise<{ code: number | null; stdout: string; stderr: string }>((done) => {
  const child = spawn(process.execPath, [SCRIPT, ...args], { cwd: ROOT, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] })
  let stdout = ''
  let stderr = ''
  child.stdout!.on('data', (chunk) => { stdout += chunk.toString() })
  child.stderr!.on('data', (chunk) => { stderr += chunk.toString() })
  child.once('close', (code) => done({ code, stdout, stderr }))
})
const eventsOf = (stdout: string) => stdout.split('\n').filter(Boolean).map((line) => JSON.parse(line))
// 负载闸按真实读数判定；接线用例只验锁与退出码，把倍数放到任何读数都能过。
const LOAD_OFF = { AISTUDIO_REGRESS_LOAD_FACTOR: '1000000' }

describe('入口接线（真进程，私有锁目录）', () => {
  it('run：事件流第一条是过闸记录，跑完放锁', async () => {
    const lockDir = join(tmp, 'cli-free')
    mkdirSync(lockDir)
    const r = await cli(['run', '--axis', 'governance-budget', '--events', 'ndjson'], { AISTUDIO_REGRESS_LOCK_DIR: lockDir, ...LOAD_OFF })
    const events = eventsOf(r.stdout)
    expect(events[0]).toMatchObject({ event: 'gate', owned: true, lock: join(lockDir, LOCK_NAME) })
    expect([r.code, events.at(-1)?.event]).toEqual([0, 'completed'])
    expect(existsSync(join(lockDir, LOCK_NAME))).toBe(false)
  }, 60_000)

  it('run：人类格式先报告已取锁', async () => {
    const lockDir = join(tmp, 'cli-human')
    mkdirSync(lockDir)
    const r = await cli(['run', '--axis', 'governance-budget'], { AISTUDIO_REGRESS_LOCK_DIR: lockDir, ...LOAD_OFF })
    expect(r.stdout).toContain('回归矩阵 prepush：1 面，1 通过')
    expect(r.stderr).toContain(`[regress] 已取整机回归锁：${join(lockDir, LOCK_NAME)}`)
    expect(existsSync(join(lockDir, LOCK_NAME))).toBe(false)
  }, 60_000)

  it('run：锁被别的进程持有且等待上限为 0，按环境不满足退出 2，不执行任何面，对方的锁不动', async () => {
    const lockDir = join(tmp, 'cli-held')
    const file = otherLock(lockDir)
    const r = await cli(['run', '--axis', 'governance-budget', '--format', 'json'], { AISTUDIO_REGRESS_LOCK_DIR: lockDir, AISTUDIO_REGRESS_LOCK_WAIT_MS: '0', ...LOAD_OFF })
    expect(r.code).toBe(2)
    expect(r.stdout).toBe('')
    const err = JSON.parse(r.stderr.trim().split('\n').pop()!)
    expect(err.error.category).toBe('environment')
    expect(err.error.reason).toContain('整机回归锁被占用')
    expect(JSON.parse(readFileSync(file, 'utf8')).pid).toBe(process.ppid)
  }, 60_000)

  it.skipIf(process.platform === 'win32')('run：负载超过上限且等待上限为 0，同样退出 2，锁不留下', async () => {
    const lockDir = join(tmp, 'cli-load')
    mkdirSync(lockDir)
    const r = await cli(['run', '--axis', 'governance-budget', '--format', 'json'], {
      AISTUDIO_REGRESS_LOCK_DIR: lockDir, AISTUDIO_REGRESS_LOAD_FACTOR: '0.000001', AISTUDIO_REGRESS_LOAD_WAIT_MS: '0',
    })
    expect(r.code).toBe(2)
    const err = JSON.parse(r.stderr.trim().split('\n').pop()!)
    expect(err.error.category).toBe('environment')
    expect(err.error.reason).toContain('负载过高')
    expect(existsSync(join(lockDir, LOCK_NAME))).toBe(false)
  }, 60_000)

  it('run：跑在另一套回归里面时沿用祖先的锁，照常执行，不删祖先的锁', async () => {
    const lockDir = join(tmp, 'cli-inherit')
    const file = otherLock(lockDir)
    const r = await cli(['run', '--axis', 'governance-budget', '--events', 'ndjson'], {
      AISTUDIO_REGRESS_LOCK_DIR: lockDir, AISTUDIO_REGRESS_LOCK_HELD: file, ...LOAD_OFF,
      // 不认祖先锁时必须在本次运行内暴露：等待上限 0，立即报锁被占用，而不是挂到测试超时。
      AISTUDIO_REGRESS_LOCK_WAIT_MS: '0',
    })
    const events = eventsOf(r.stdout)
    expect(events[0]).toMatchObject({ event: 'gate', owned: false, lock: file })
    expect([r.code, events.at(-1)?.event]).toEqual([0, 'completed'])
    expect(JSON.parse(readFileSync(file, 'utf8')).pid).toBe(process.ppid)
  }, 60_000)

  it('plan：不占锁、不过闸', async () => {
    const lockDir = join(tmp, 'cli-plan')
    mkdirSync(lockDir)
    const r = await cli(['plan', '--scope', 'prepush', '--format', 'json'], { AISTUDIO_REGRESS_LOCK_DIR: lockDir })
    expect(r.code).toBe(0)
    expect(JSON.parse(r.stdout).data.axes.map((axis: any) => axis.id)).toContain('sim-gates')
    expect(r.stderr).not.toContain('regress]')
    expect(existsSync(join(lockDir, LOCK_NAME))).toBe(false)
  }, 60_000)

  it('闸门取值不合法：用法错误退出 3，不占锁', async () => {
    const lockDir = join(tmp, 'cli-bad')
    mkdirSync(lockDir)
    const r = await cli(['run', '--axis', 'governance-budget', '--format', 'json'], { AISTUDIO_REGRESS_LOCK_DIR: lockDir, AISTUDIO_REGRESS_MAX_WORKERS: '0' })
    expect(r.code).toBe(3)
    expect(JSON.parse(r.stderr.trim().split('\n').pop()!).error.category).toBe('usage')
    expect(existsSync(join(lockDir, LOCK_NAME))).toBe(false)
  }, 60_000)
})
