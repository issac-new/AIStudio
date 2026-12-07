#!/usr/bin/env node
// 回归矩阵执行器：按 config/regression-matrix.json 规划并执行各测试面。
// 矩阵是「有哪些测试面、各由哪条命令跑、在哪个关口必须跑」的唯一事实源；本文件只做
// 选择、执行与记账，不内嵌任何测试面清单。
// 契约（config/cli-contract.json）：--format 显式选择；JSON 模式 stdout 只出结果信封，
// 进度与子进程输出走 stderr；退出码 0 全过／1 有失败／2 环境不满足未执行／3 用法错误／
// 4 失败与未执行兼有。未执行不得记成通过，也不得静默跳过。
// 执行方式（2026-12-06 提速批）：分道并行——同 lane 的面不重叠、requires 的面先完成、
// 在途额度之和不超过 --jobs；结果仍按矩阵顺序汇报。cache: true 的面可按全状态树指纹复用
// 上次的通过结果（reused 标记可见），失败与未执行永不复用。
// run 另带整机约束（2026-12-07）：同一时刻整机只跑一套回归（单飞锁）、开跑前过负载闸、
// 测试子进程默认限并发并降低优先级。锁与负载等不到时按「环境不满足」退出 2，不算通过。
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, statSync, unlinkSync, writeFileSync, writeSync } from 'node:fs'
import { availableParallelism, cpus, getPriority, loadavg, setPriority, tmpdir } from 'node:os'
import { dirname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  CliError, EXIT, buildResult, emitResult, fail, parseArgv, partialResult, redactSecrets, usageError,
} from './lib/cli-contract.mjs'

// 仓库根缺省取脚本所在位置。环境变量 AISTUDIO_REGRESS_ROOT 可改指别的检出：端到端用例靠它在临时夹具仓库里
// 跑真实命令行——在本仓上跑时别的测试面随时在写树，同一棵树连跑两次的假设不成立（2026-12-07 整档回归实录）。
export const REPO_ROOT = process.env.AISTUDIO_REGRESS_ROOT
  ? resolve(process.env.AISTUDIO_REGRESS_ROOT)
  : resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const SCOPES = Object.freeze(['prepush', 'merge', 'full'])
const COMMANDS = Object.freeze(['plan', 'run'])
const PREPUSH_MODES = Object.freeze(['always', 'paths', 'never'])
const TAIL_LINES = 60
const KEBAB = /^[a-z0-9][a-z0-9-]*$/
/** 缓存有效期；发版前全量应带 --no-cache 取真实读数。 */
export const FACE_CACHE_MAX_AGE_HOURS = 12
/** 未跟踪文件超过此大小不纳入指纹（直接放弃缓存），避免为一个大文件整读入内存。 */
const FINGERPRINT_FILE_LIMIT = 16 * 1024 * 1024

export function loadMatrix(root = REPO_ROOT) {
  let raw
  try {
    raw = readFileSync(resolve(root, 'config/regression-matrix.json'), 'utf8')
  } catch (err) {
    throw new CliError('config', `config/regression-matrix.json 不可读：${err.message}`, '在仓库根执行，或确认该文件未被删除')
  }
  try {
    return JSON.parse(raw)
  } catch (err) {
    throw new CliError('config', `config/regression-matrix.json 不是合法 JSON：${err.message}`, '修正该文件的 JSON 语法后重试')
  }
}

export function validateMatrix(matrix) {
  const problems = []
  if (matrix?.schema_version !== 1) problems.push('schema_version 必须为 1')
  if (!Array.isArray(matrix?.axes) || matrix.axes.length === 0) problems.push('axes 必须是非空数组')
  const ids = new Set()
  for (const axis of matrix?.axes ?? []) {
    const where = `测试面 ${axis?.id ?? '(no-id)'}`
    if (!/^[a-z0-9][a-z0-9-]*$/.test(axis?.id ?? '')) problems.push(`${where}: id 须为 kebab-case`)
    if (ids.has(axis?.id)) problems.push(`${where}: id 重复`)
    ids.add(axis?.id)
    if (!axis?.title) problems.push(`${where}: 缺 title`)
    const scopes = axis?.scopes ?? []
    if (scopes.length === 0 || scopes.some((s) => !SCOPES.includes(s))) problems.push(`${where}: scopes 须为 ${SCOPES.join('|')} 的非空子集`)
    if (!PREPUSH_MODES.includes(axis?.prepush)) problems.push(`${where}: prepush 须为 ${PREPUSH_MODES.join('|')}`)
    if (axis?.prepush !== 'never' && !scopes.includes('prepush')) problems.push(`${where}: prepush≠never 时 scopes 须含 prepush`)
    if (axis?.prepush === 'paths' && !(axis.paths?.length)) problems.push(`${where}: prepush=paths 须声明 paths`)
    const run = axis?.run
    if (!run || (!run.argv && !run.steps?.length)) problems.push(`${where}: 缺 run.argv 或 run.steps`)
    if (!(run?.timeoutMs > 0)) problems.push(`${where}: 缺 run.timeoutMs`)
    if (!Array.isArray(axis?.covers ?? [])) problems.push(`${where}: covers 须为数组`)
    if (axis?.ci != null && !(axis.ci.workflow && axis.ci.anchor)) problems.push(`${where}: ci 须同时含 workflow 与 anchor`)
    for (const key of ['paths', 'covers']) {
      for (const glob of axis?.[key] ?? []) {
        try { globToRegExp(glob) } catch { problems.push(`${where}: 非法 glob ${glob}`) }
      }
    }
  }
  for (const axis of matrix?.axes ?? []) {
    const where = `测试面 ${axis?.id ?? '(no-id)'}`
    if (axis?.prepush !== 'never' && axis.requires) problems.push(`${where}: requires 的面只在合并档与全量档有意义，推送前档不得声明`)
    if (axis?.lane != null && (typeof axis.lane !== 'string' || !KEBAB.test(axis.lane))) problems.push(`${where}: lane 须为 kebab-case 字符串`)
    if (axis?.weight != null && !(Number.isInteger(axis.weight) && axis.weight > 0)) problems.push(`${where}: weight 须为正整数`)
    if (axis?.cache != null && typeof axis.cache !== 'boolean') problems.push(`${where}: cache 须为布尔值`)
    // 缓存只适用于「一条命令、无前置步骤」的面：多步面里的构建与安装步带写盘副作用，不能靠跳过来复用。
    if (axis?.cache === true && ((axis.setup ?? []).length > 0 || (axis.run?.steps ?? []).length > 1)) {
      problems.push(`${where}: cache=true 的面不得带 setup 或多步 run`)
    }
  }
  const byId = new Map((matrix?.axes ?? []).map((axis) => [axis?.id, axis]))
  for (const axis of matrix?.axes ?? []) {
    if (!axis?.requires) continue
    if (!ids.has(axis.requires)) problems.push(`测试面 ${axis.id}: requires 指向不存在的 ${axis.requires}`)
    // 依赖面缺席时依赖它的面永远等不到，等于卡死：被依赖的面必须出现在它的每一个档位里。
    const scopes = axis.scopes ?? []
    const requiredScopes = byId.get(axis.requires)?.scopes ?? []
    const missing = scopes.filter((s) => !requiredScopes.includes(s))
    if (missing.length) problems.push(`测试面 ${axis.id}: requires 的 ${axis.requires} 未覆盖档位 ${missing.join('、')}`)
  }
  return problems
}

// ── 整机约束：单飞锁、负载闸、默认限并发、低优先级（2026-12-07）─────────────────
// 2026-12-06 夜两套回归在同一台机器上并行，根 vitest 各开满核 worker，1 分钟负载 111–174
// （10 核），同机线上网关的事件循环被饿住：`loop stalled >10.0s` 至少 12 次，TUI 掉线。
// 入口因此带这几道约束；plan 不占锁。数值是默认值，环境变量 AISTUDIO_REGRESS_* 可调。
export const GATE_DEFAULTS = Object.freeze({
  lockName: 'aistudio-regression-matrix.lock',
  lockPollMs: 5_000,
  lockWaitMs: 2 * 60 * 60 * 1000,   // 等锁上限；全量档常见 20–40 分钟
  staleLockMs: 8 * 60 * 60 * 1000,  // 全量档各面超时上限之和约 7.1 小时，持有超过它即残留
  blankLockMs: 60_000,              // 锁文件在却读不出内容时，按修改时间判，超过 1 分钟才算残留
  noteEveryMs: 60_000,              // 排队等待时进度行的最小间隔
  loadFactor: 3,                    // 1 分钟负载超过「核数 × 3」才算过载（本机空闲约 10，事故时 111–174）
  loadPollMs: 10_000,
  loadWaitMs: 10 * 60 * 1000,
  maxWorkers: 4,                    // 测试子进程默认并发；半并行实测不饿住网关
  nice: 10,                         // 测试子进程的谦让度，只降不升
})
const GATE_ENV = Object.freeze({
  AISTUDIO_REGRESS_LOCK_WAIT_MS: ['lockWaitMs', 'ms'],
  AISTUDIO_REGRESS_LOAD_WAIT_MS: ['loadWaitMs', 'ms'],
  AISTUDIO_REGRESS_LOAD_FACTOR: ['loadFactor', 'factor'],
  AISTUDIO_REGRESS_MAX_WORKERS: ['maxWorkers', 'workers'],
  AISTUDIO_REGRESS_NICE: ['nice', 'nice'],
})
const GATE_REMEDIY = Object.freeze({
  ms: '填非负整数（毫秒），0 表示不等、直接判环境不满足',
  factor: '填正数，例如 3 表示负载超过核数的 3 倍才等',
  workers: '填正整数',
  nice: '填 0 到 19 的整数',
})
const GATE_VALID = Object.freeze({
  ms: (value) => Number.isInteger(value) && value >= 0,
  factor: (value) => value > 0,
  workers: (value) => Number.isInteger(value) && value > 0,
  nice: (value) => Number.isInteger(value) && value <= 19,
})
// vitest 3 的两种进程池各认一个变量，vitest 4 认统一变量；不认识的变量 vitest 自己忽略。
export const WORKER_CAP_ENV = Object.freeze(['VITEST_MAX_FORKS', 'VITEST_MAX_THREADS', 'VITEST_MAX_WORKERS'])
export const LOCK_HELD_ENV = 'AISTUDIO_REGRESS_LOCK_HELD'
export const LOCK_DIR_ENV = 'AISTUDIO_REGRESS_LOCK_DIR'

export function gateSettings(env = process.env) {
  const settings = { ...GATE_DEFAULTS }
  for (const [name, [key, kind]] of Object.entries(GATE_ENV)) {
    const raw = String(env[name] ?? '').trim()
    if (!raw) continue
    const value = Number(raw)
    const valid = Number.isFinite(value) && GATE_VALID[kind](value)
    if (!valid) throw usageError(`${name} 取值无效：${raw}`, GATE_REMEDIY[kind])
    settings[key] = value
  }
  return settings
}

export const lockFileFor = (dir, settings = GATE_DEFAULTS) => resolve(dir, settings.lockName)
export const coreCount = () => availableParallelism?.() ?? cpus().length

export function readLockFile(file) {
  let text
  try { text = readFileSync(file, 'utf8') } catch { return null }
  try {
    const parsed = JSON.parse(text)
    return Number.isInteger(parsed?.pid) && Number.isFinite(parsed?.startedAt) ? parsed : null
  } catch { return null }
}

export function pidAlive(pid) {
  try { process.kill(pid, 0); return true } catch (err) { return err.code === 'EPERM' }
}

/** 残留锁的两种情形：持有者进程已不在，或持有时间超过上限（进程号被别的进程复用时靠后者）。 */
export function isLockStale(holder, { now = Date.now(), staleMs = GATE_DEFAULTS.staleLockMs, alive = pidAlive } = {}) {
  if (!holder) return false
  if (now - holder.startedAt > staleMs) return true
  return !alive(holder.pid)
}

/** 抢锁：拿到返回 { ok: true }，没拿到返回 { ok: false, holder }。残留锁先原子改名挪走再抢，
 * 两个等待者同时看上同一把残留锁时只有改名成功的那个继续，不会各自建锁造成双持有。 */
export function acquireLock(file, record, { now = Date.now(), staleMs = GATE_DEFAULTS.staleLockMs, alive = pidAlive } = {}) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const fd = openSync(file, 'wx')
      try { writeSync(fd, JSON.stringify({ ...record, pid: process.pid, startedAt: now })) } finally { closeSync(fd) }
      return { ok: true }
    } catch (err) {
      if (err.code !== 'EEXIST') throw err
      let holder = readLockFile(file)
      if (!holder) {
        let modified = now
        try { modified = statSync(file).mtimeMs } catch { /* 文件刚被别人挪走或删掉：回到循环重抢 */ }
        if (now - modified <= GATE_DEFAULTS.blankLockMs) return { ok: false, holder: { pid: null, startedAt: modified } }
      } else if (!isLockStale(holder, { now, staleMs, alive })) {
        return { ok: false, holder }
      }
      const aside = `${file}.stale-${process.pid}`
      try { renameSync(file, aside) } catch { continue }  // 残留锁已被别的等待者挪走：回到循环重抢
      try { unlinkSync(aside) } catch { /* 挪走的残留文件没删掉不影响正确性 */ }
    }
  }
  return { ok: false, holder: readLockFile(file) }
}

/** 只删自己那一份：锁被别的进程持有（或本进程从未拿到）时不动。 */
export function releaseLock(file) {
  if (readLockFile(file)?.pid !== process.pid) return false
  try { unlinkSync(file); return true } catch (err) { if (err.code === 'ENOENT') return false; throw err }
}

/** 测试子进程的默认并发：调用方或矩阵已经给了的变量不动，缺的补上。 */
export function limitWorkers(env, settings = GATE_DEFAULTS) {
  const out = { ...env }
  for (const name of WORKER_CAP_ENV) {
    if (!String(out[name] ?? '').trim()) out[name] = String(settings.maxWorkers)
  }
  return out
}

const pause = (ms) => new Promise((done) => { setTimeout(done, ms) })
const holderText = (holder, now) => (holder?.pid
  ? `pid ${holder.pid}（${holder.scope ?? '?'} 档，${holder.cwd ?? '未知目录'}，已持有 ${Math.max(0, Math.round((now - holder.startedAt) / 60_000))} 分钟）`
  : '内容读不出的锁文件')

/** run 的入口闸：先取整机单飞锁，再等负载回落。本进程若跑在另一套回归的子进程里（环境里带着
 * 祖先的锁标记且那把锁仍有效），就不抢也不放，返回 owned=false。等不到时抛环境类错误（退出码 2）。 */
export async function enterGate({
  scope, env = process.env, settings = null, lockDir = null, now = Date.now, load = loadavg, cores = coreCount,
  alive = pidAlive, pause: wait = pause, note = null, inherit = true,
} = {}) {
  const s = settings ?? gateSettings(env)
  const dir = lockDir ?? (String(env[LOCK_DIR_ENV] ?? '').trim() || tmpdir())
  if (!existsSync(dir)) throw usageError(`锁目录不存在：${dir}`, 'AISTUDIO_REGRESS_LOCK_DIR 要指向已存在的目录；不设则用系统临时目录')
  const lockFile = lockFileFor(dir, s)
  const inherited = inherit && env[LOCK_HELD_ENV] === lockFile
    && !isLockStale(readLockFile(lockFile), { now: now(), staleMs: s.staleLockMs, alive })
  let notedAt = -Infinity  // 排队可能很久：进度行最多每 noteEveryMs 一条，首条必出
  const throttled = (line) => { if (now() - notedAt >= s.noteEveryMs) { notedAt = now(); note?.(line) } }
  if (!inherited) {
    const deadline = now() + s.lockWaitMs
    for (;;) {
      const got = acquireLock(lockFile, { scope, cwd: REPO_ROOT }, { now: now(), staleMs: s.staleLockMs, alive })
      if (got.ok) break
      if (now() >= deadline) {
        throw new CliError('environment', `整机回归锁被占用：${holderText(got.holder, now())}；锁文件 ${lockFile}`,
          '同一时刻整机只跑一套回归。等对方跑完再重试，或先确认对方是否还在跑（ps -p <pid>）。不要改走 npm test 或 npx vitest 绕过入口')
      }
      throttled(`[regress] 等整机回归锁：${holderText(got.holder, now())}，每 ${Math.round(s.lockPollMs / 1000)} 秒重试`)
      await wait(s.lockPollMs)
    }
  }
  // 负载闸不放行时，这次没有跑成，已经拿到的锁必须就地放掉，不能留给下一次。
  try {
    const count = cores()
    const limit = Number((count * s.loadFactor).toPrecision(6))
    const loadDeadline = now() + s.loadWaitMs
    for (;;) {
      const current = load()[0]
      if (!(current > limit)) break  // Windows 的负载恒为 0，直接通过
      if (now() >= loadDeadline) {
        throw new CliError('environment', `负载过高，未执行：1 分钟负载 ${current.toFixed(1)}，超过核数 ${count} × ${s.loadFactor} = ${limit}，${s.loadWaitMs ? `等了 ${Math.round(s.loadWaitMs / 1000)} 秒仍未回落` : '等待上限为 0，没有等待'}`,
          '等负载回落后重跑，并确认没有别的全量测试在跑（看 uptime 与 vitest 进程）。不要改走 npm test 或 npx vitest 绕过入口')
      }
      throttled(`[regress] 等负载回落：1 分钟负载 ${current.toFixed(1)}，上限 ${limit}，每 ${Math.round(s.loadPollMs / 1000)} 秒重试`)
      await wait(s.loadPollMs)
    }
  } catch (err) {
    releaseLock(lockFile)
    throw err
  }
  return { lockFile, owned: !inherited, settings: s }
}

// 本进程派生、还在跑的测试子进程。它们脱离进程组启动，不随本进程退出；执行器被中断时要把它们停掉，
// 否则锁已经放掉、测试却还在跑，单飞就失守。
const activeChildren = new Map()

/** 正常退出时放锁；被中断时先停子进程、等它们退出（到点强杀），再放锁并按信号退出。
 * 收尾的定时器不能 unref：子进程先退光时脚本会自然跑完并以 0 退出，放锁与退出码都落空。 */
export function holdLockUntilExit(lockFile, { kill = (pid, signal) => process.kill(-pid, signal), exit = (code) => process.exit(code), lingerMs = 1500 } = {}) {
  const stopAll = (signal) => { for (const pid of activeChildren.keys()) { try { kill(pid, signal) } catch { /* 已退出 */ } } }
  process.once('exit', () => { releaseLock(lockFile) })
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.once(signal, () => {
      const pending = [...activeChildren.values()]
      const code = signal === 'SIGINT' ? 130 : signal === 'SIGTERM' ? 143 : 129
      let left = pending.length
      const finish = () => { stopAll('SIGKILL'); exit(code) }
      if (left === 0) { finish(); return }
      for (const child of pending) child.once('close', () => { left -= 1; if (left === 0) finish() })
      stopAll('SIGTERM')
      setTimeout(finish, lingerMs)
    })
  }
}

export const laneOf = (axis) => axis?.lane ?? 'default'
export const weightOf = (axis) => axis?.weight ?? 1

/** 缺省并发额度：推送前档保持串行（git 钩子里跑，总时长短）；其余档位按可用核数留 2 核余量，夹在 2 到 8 之间。 */
export function defaultJobs(scope, cores = availableParallelism?.() ?? 4) {
  if (scope === 'prepush') return 1
  return Math.max(2, Math.min(8, cores - 2))
}

// 仓内 glob：双星可跨目录，单星不跨目录；"a、" + 双星 + "、b" 允许零层目录。
// （示例不写成路径字面量：其中的星号加斜杠会提前结束注释。）
export function globToRegExp(glob) {
  let source = ''
  let i = 0
  while (i < glob.length) {
    const char = glob[i]
    if (char === '*') {
      if (glob[i + 1] === '*') {
        if (glob[i + 2] === '/') {
          source += '(?:[^/]+/)*'
          i += 3
        } else {
          source += '.*'
          i += 2
        }
      } else {
        source += '[^/]*'
        i += 1
      }
      continue
    }
    source += char.replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    i += 1
  }
  return new RegExp(`^${source}$`)
}

const cache = new Map()
const matcher = (glob) => {
  if (!cache.has(glob)) cache.set(glob, globToRegExp(glob))
  return cache.get(glob)
}

export function matchesAny(path, globs) {
  return (globs ?? []).some((glob) => matcher(glob).test(path))
}

/** 在给定文件清单里找出「像测试、未被排除、又不属于任何测试面 covers」的文件。 */
export function discoverUncovered(matrix, files) {
  const discovery = matrix.discovery ?? { patterns: [], exclude: [] }
  const include = discovery.patterns.map(globToRegExp)
  const exclude = discovery.exclude.map(globToRegExp)
  const covered = matrix.axes.flatMap((axis) => (axis.covers ?? []).map(globToRegExp))
  return files.filter((file) =>
    !exclude.some((re) => re.test(file))
    && include.some((re) => re.test(file))
    && !covered.some((re) => re.test(file)))
}

export function selectAxes(matrix, { scope = 'prepush', changed = [], axisIds = [] } = {}) {
  if (!SCOPES.includes(scope)) throw usageError(`未知档位 ${scope}`, `--scope 只接受 ${SCOPES.join('|')}`)
  if (axisIds.length) {
    const known = new Map(matrix.axes.map((axis) => [axis.id, axis]))
    const unknown = axisIds.filter((id) => !known.has(id))
    if (unknown.length) {
      throw usageError(`未登记的测试面：${unknown.join(', ')}`, `可用测试面见 node scripts/regression-matrix.mjs plan --scope full --format json`)
    }
    return { scope, axes: axisIds.map((id) => ({ axis: known.get(id), reason: 'explicit' })) }
  }
  const axes = []
  for (const axis of matrix.axes) {
    if (!(axis.scopes ?? []).includes(scope)) continue
    if (scope === 'prepush' && axis.prepush === 'paths') {
      if (!matchesAnyChanged(changed, axis.paths ?? [])) continue
      axes.push({ axis, reason: 'paths' })
      continue
    }
    axes.push({ axis, reason: scope === 'prepush' ? 'always' : 'scope' })
  }
  return { scope, axes }
}

function matchesAnyChanged(changed, globs) {
  return changed.some((path) => matchesAny(path, globs))
}

/** 显式选面时把被依赖的面补到前面（scope 档位运行时它们本就同档，不会重复）。 */
export function expandRequires(matrix, axes) {
  const byId = new Map(matrix.axes.map((axis) => [axis.id, axis]))
  const out = []
  const seen = new Set()
  const add = (axis) => {
    if (seen.has(axis.id)) return
    seen.add(axis.id)
    if (axis.requires) {
      const required = byId.get(axis.requires)
      if (required) add(required)
    }
    out.push(axis)
  }
  axes.forEach(add)
  return out
}

/** pytest 面的解释器：按矩阵声明序取第一个存在的；全空返回 null（调用方记未执行）。 */
export function resolvePython(matrix, env = process.env) {
  const substitute = (text) => text.replace(/\$\{([A-Z0-9_]+)\}/g, (_m, key) => env[key] ?? '')
  for (const candidate of matrix.python?.candidates ?? []) {
    const path = substitute(candidate.path)
    if (path && existsSync(path)) return { python: path, source: candidate.source }
  }
  const fallback = matrix.python?.fallback
  if (fallback) {
    const probe = spawnSync(fallback.command, fallback.probe ?? [], { encoding: 'utf8' })
    if (probe.status === 0) return { python: fallback.command, source: fallback.source }
  }
  return null
}

function runCommand({ argv, cwd, env, timeoutMs, stream, nice = 0 }) {
  return new Promise((done) => {
    const started = Date.now()
    const tail = []
    let size = 0
    const absorb = (chunk) => {
      const text = chunk.toString()
      tail.push(text)
      size += text.length
      while (size > 16_000 && tail.length > 1) size -= tail.shift().length
      if (stream) stream(text)
    }
    let child
    try {
      child = spawn(argv[0], argv.slice(1), {
        cwd, env, stdio: ['ignore', 'pipe', 'pipe'],
        detached: process.platform !== 'win32',
      })
      activeChildren.set(child.pid, child)
      child.once('close', () => activeChildren.delete(child.pid))
      // 降低优先级：测试子进程及其后代把 CPU 让给同机的线上服务。只降不升——子进程生来继承本进程的谦让度，
      // 本进程已经更谦让时就不再动它。尽力而为，系统不允许时不影响结果。
      if (nice > 0 && process.platform !== 'win32' && getPriority() < nice) { try { setPriority(child.pid, nice) } catch { /* 尽力而为 */ } }
    } catch (err) {
      done({ exitCode: null, signal: null, spawnError: err, timedOut: false, durationMs: 0, tail: '' })
      return
    }
    let settled = false
    let timedOut = false
    let spawnError = null
    const timer = setTimeout(() => {
      timedOut = true
      try { process.kill(-child.pid, 'SIGKILL') } catch { child.kill('SIGKILL') }
    }, timeoutMs)
    const settle = (exitCode, signal) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      const text = tail.join('')
      done({
        exitCode, signal, spawnError, timedOut,
        durationMs: Date.now() - started,
        tail: text.split('\n').slice(-TAIL_LINES).join('\n').trim(),
      })
    }
    child.stdout.on('data', absorb)
    child.stderr.on('data', absorb)
    child.on('error', (err) => { spawnError = err; settle(null, null) })
    child.on('close', (code, signal) => settle(code, signal))
  })
}

const fillWith = (root, python) => (text) =>
  String(text).replace(/\$\{REPO_ROOT\}/g, root).replace(/\$\{PYTHON\}/g, python ?? '')
const fillEnv = (env, fill) => Object.fromEntries(Object.entries(env ?? {}).map(([k, v]) => [k, fill(v)]))

export async function runAxis(axis, { root, env = process.env, python = null, stream = null, nice = GATE_DEFAULTS.nice }) {
  const started = Date.now()
  const fill = fillWith(root, python)
  const finish = (status, extra = {}) => ({ id: axis.id, title: axis.title, status, durationMs: Date.now() - started, exitCode: null, reason: null, tail: '', ...extra })

  if (JSON.stringify(axis).includes('${PYTHON}') && !python) return finish('not_executed', { reason: 'python-unresolved' })

  for (const step of axis.setup ?? []) {
    const run = await runCommand({
      argv: step.argv.map(fill),
      cwd: resolve(root, step.cwd ?? '.'),
      env: limitWorkers({ ...env, ...fillEnv(step.env, fill) }),
      timeoutMs: step.timeoutMs ?? axis.run.timeoutMs,
      stream,
      nice,
    })
    if (run.spawnError) return finish('not_executed', { reason: `setup-not-executed: ${step.argv.join(' ')}（${run.spawnError.code ?? run.spawnError.message}）`, tail: run.tail })
    if (run.timedOut || run.exitCode !== 0) {
      return finish('not_executed', { reason: `setup-failed: ${step.argv.join(' ')}（${run.timedOut ? '超时' : `退出码 ${run.exitCode}`}）`, tail: run.tail })
    }
  }

  const steps = axis.run.steps ?? [axis.run.argv]
  let last = null
  for (const raw of steps) {
    const argv = raw.map(fill)
    last = await runCommand({
      argv,
      cwd: resolve(root, axis.run.cwd ?? '.'),
      env: limitWorkers({ ...env, ...fillEnv(axis.run.env, fill) }),
      timeoutMs: axis.run.timeoutMs,
      stream,
      nice,
    })
    if (last.spawnError) return finish('not_executed', { reason: `command-not-found: ${argv[0]}（${last.spawnError.code ?? last.spawnError.message}）`, tail: last.tail })
    if (last.timedOut) return finish('failed', { reason: `timeout（上限 ${axis.run.timeoutMs}ms）`, tail: last.tail })
    if (last.exitCode !== 0) {
      return finish('failed', { reason: `退出码 ${last.exitCode}${last.signal ? `，信号 ${last.signal}` : ''}`, exitCode: last.exitCode, tail: last.tail })
    }
  }
  return finish('passed', { exitCode: 0, tail: last?.tail ?? '' })
}

export function overallExit(results) {
  const failed = results.filter((r) => r.status === 'failed')
  const notExecuted = results.filter((r) => r.status === 'not_executed')
  const names = (list) => list.map((r) => r.id).join(', ')
  if (failed.length && notExecuted.length) {
    return {
      status: 'completed_with_errors', exitCode: EXIT.partial, error: null,
      failures: [
        ...failed.map((r) => ({ axis: r.id, kind: 'failed', reason: r.reason })),
        ...notExecuted.map((r) => ({ axis: r.id, kind: 'not_executed', reason: r.reason })),
      ],
    }
  }
  if (failed.length) {
    return {
      status: 'failed', exitCode: EXIT.business_failure, failures: [],
      error: {
        category: 'gate_failed',
        reason: `${failed.length} 个测试面失败：${names(failed)}`,
        remediation: '按输出尾部定位失败项，修复后重跑同一条命令；单面复跑可加 --axis <id>。',
      },
    }
  }
  if (notExecuted.length) {
    return {
      status: 'failed', exitCode: EXIT.environment, failures: [],
      error: {
        category: 'environment',
        reason: `${notExecuted.length} 个测试面未执行：${names(notExecuted)}（${notExecuted.map((r) => `${r.id}=${r.reason}`).join('；')}）`,
        remediation: '未执行不算通过：按各面 reason 补齐环境（缺解释器设 AISTUDIO_PYTHON 或安装 hermes venv；缺命令先装对应工具链），再重跑。',
      },
    }
  }
  return { status: 'ok', exitCode: EXIT.ok, error: null, failures: [] }
}

// git 钩子会把 GIT_DIR 等内部变量传给子进程。测试夹具自带 git 操作（自建仓库、改名分支、
// 截断历史），继承这些变量后不再自建仓库，操作会落到调用方所在的真实仓库与其远端
// （2026-11-24 事故实录：推送前钩子里跑推演门，夹具改写了本仓 main 并推到了远端）。
// 测试面的子进程一律不继承 GIT_ 开头的变量，按工作目录自行发现仓库，与普通终端一致。
export function scrubGitEnv(env) {
  return Object.fromEntries(Object.entries(env ?? {}).filter(([key]) => !key.startsWith('GIT_')))
}

/**
 * git 调用出口：失败抛错，由调用方决定如何降级——不许把失败当成「空输出」继续算。
 * 错误里带 stderr 的第一行：调用方要靠它判别是不是索引锁被占。
 */
function gitOut(root, args) {
  const out = spawnSync('git', ['-c', 'core.quotepath=off', ...args], { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
  if (out.status !== 0) {
    const first = String(out.stderr ?? '').split('\n').map((l) => l.trim()).find((l) => l && !l.startsWith('hint:'))
    throw new Error(`git ${args[0]} 失败（退出码 ${out.status}）${first ? `：${first}` : ''}`)
  }
  return out.stdout
}

const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)

/**
 * 仓库全状态指纹：HEAD、index 与工作区的树对象号（`git stash create` 得到的提交再取 `^{tree}`；
 * 直接用储藏提交号不行——它带提交时间戳，同一棵树每次算出来都不同）、未跟踪且未被忽略文件的内容。
 * 命中只发生在工作区逐字节相同时。算不出时 fingerprint 为 null、error 说明卡在哪一步，调用方必须如实
 * 汇报「缓存不可用」——静默当成开启过：2026-12-07 整档回归里索引锁残留 80 分钟，提示行一直写「缓存开启」。
 * `git stash create` 要写索引、要拿索引锁：并发的 git 进程（编辑器的状态轮询、别的测试面）占着锁时它会立刻
 * 失败，而锁被占多是瞬时的，所以隔 200 毫秒重试、最多 1 秒；重试完仍失败才算不出。
 * 未跟踪条目是目录（嵌套仓库）、超过大小上限、读到一半消失，同样算不出，不猜。
 */
export function inspectTree(root) {
  try {
    const head = gitOut(root, ['rev-parse', 'HEAD']).trim()
    const others = gitOut(root, ['ls-files', '--others', '--exclude-standard', '-z'])
    let stashed = ''
    let lockErr = null
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        stashed = gitOut(root, ['stash', 'create']).trim()
        lockErr = null
        break
      } catch (err) {
        if (!/index\.lock/.test(err.message)) throw err
        lockErr = err
        sleepSync(200)
      }
    }
    if (lockErr) throw lockErr
    const treeHash = (stashed ? gitOut(root, ['rev-parse', `${stashed}^{tree}`]) : gitOut(root, ['rev-parse', 'HEAD^{tree}'])).trim()
    if (!head || !treeHash) throw new Error('git rev-parse 没有给出提交或树对象号')
    const untracked = createHash('sha256')
    for (const rel of others.split('\0').filter(Boolean)) {
      const path = resolve(root, rel)
      let size
      try {
        if (statSync(path).isDirectory()) throw new Error('是目录')
        size = statSync(path).size
      } catch (err) {
        throw new Error(`未跟踪条目读不了：${rel}（${err.message}）`)
      }
      if (size > FINGERPRINT_FILE_LIMIT) throw new Error(`未跟踪文件超过 ${FINGERPRINT_FILE_LIMIT >> 20}MB，不纳入指纹：${rel}`)
      try {
        untracked.update(rel).update('\0').update(readFileSync(path)).update('\0')
      } catch (err) {
        throw new Error(`未跟踪条目读不了：${rel}（${err.message}）`)
      }
    }
    return { fingerprint: { head, treeHash, untracked: untracked.digest('hex').slice(0, 20) }, error: null }
  } catch (err) {
    return { fingerprint: null, error: err?.message ?? String(err) }
  }
}

export function treeFingerprint(root) {
  return inspectTree(root).fingerprint
}

/**
 * 工作目录在 root 之内的存活 git 进程数。macOS 用 lsof 按进程 cwd 判，Linux 读 /proc；两者都取不到时返回 null，
 * 调用方按「有」处理——判不清就不清理。cwd 报的是物理路径（/var 是 /private/var 的符号链接），所以 root 先解析成物理路径再比。
 */
export function gitProcessesInside(root) {
  let base
  try { base = realpathSync(resolve(root)) } catch { return null }
  const inside = (cwd) => cwd === base || cwd.startsWith(base + sep)
  if (process.platform === 'darwin') {
    const out = spawnSync('lsof', ['-a', '-d', 'cwd', '-Fpn', '-c', 'git'], { encoding: 'utf8', timeout: 10_000 })
    if (out.error) return null
    // lsof 在没有任何匹配进程时退出码是 1、输出为空：那就是零个，不是判不清。
    if (out.status !== 0 && !(out.status === 1 && out.stdout.trim() === '')) return null
    let count = 0
    let isGit = false
    for (const line of out.stdout.split('\n')) {
      if (line[0] === 'p') isGit = true
      else if (line[0] === 'n' && isGit) { if (inside(line.slice(1))) count += 1; isGit = false }
    }
    return count
  }
  if (process.platform === 'linux') {
    let count = 0
    let readable = true
    for (const pid of readdirSync('/proc').filter((d) => /^\d+$/.test(d))) {
      try {
        if (readFileSync(`/proc/${pid}/comm`, 'utf8').trim() !== 'git') continue
        if (inside(readlinkSync(`/proc/${pid}/cwd`))) count += 1
      } catch { readable = false }
    }
    return readable ? count : null
  }
  return null
}

/**
 * 超时终止测试面之后收尾它留下的索引锁。面是整组 SIGKILL 的，手下正在写索引的 git 进程来不及放锁，
 * index.lock 就此残留——此后这棵工作树上提交、合并与缓存指纹全部失败（2026-12-07 v1.0.27 整档回归实录：
 * yuan-self-gates 在 900 秒上限被终止，锁留了 80 分钟）。只在 root 之内没有存活的 git 进程时才移除：
 * 锁可能名花有主时不动，如实回报。只管 index.lock；引用锁与 HEAD.lock 没有出现在实录里，未覆盖。
 */
export function reapStaleIndexLock(root) {
  let lock
  try {
    // 工作树里 --git-dir 给的是各自的那份（.git/worktrees/<名>），索引锁也在那里；输出带换行，必须去掉。
    lock = resolve(root, gitOut(root, ['rev-parse', '--git-dir']).trim(), 'index.lock')
  } catch (err) {
    return { state: 'unknown', reason: err.message }
  }
  if (!existsSync(lock)) return { state: 'absent', reason: null }
  const alive = gitProcessesInside(root)
  if (alive === null) return { state: 'kept', reason: '判不清 root 之内有没有存活的 git 进程' }
  if (alive > 0) return { state: 'kept', reason: `root 之内仍有 ${alive} 个 git 进程` }
  try {
    unlinkSync(lock)
  } catch (err) {
    return { state: 'kept', reason: err.message }
  }
  return { state: 'removed', reason: null }
}

/**
 * 按面结果缓存。只读回 `passed`，只写入 `passed`；只有矩阵里 `cache: true` 的面参与。
 * enabled=false（--no-cache）时返回 null，调用方一律真跑。
 * 写入是延迟的：store 先攒着，commit 时重算指纹，运行期间有面改了树（写盘型面）就整体丢弃——
 * 本次结果对应的不是起步时的那棵树，不能挂在起步指纹下。
 */
export function createFaceCache({ root, env = process.env, python = null, enabled = true, maxAgeHours = FACE_CACHE_MAX_AGE_HOURS, dir = null }) {
  if (!enabled) return null
  const fingerprint = treeFingerprint(root)
  if (!fingerprint) return null
  const cacheDir = dir ?? resolve(root, '.qgate/cache/regress-matrix')
  const keyFor = (axis) => createHash('sha256').update(JSON.stringify({
    id: axis.id, axis, root, fingerprint,
    env: { node: process.version, python, platform: process.platform, arch: process.arch, override: env.AISTUDIO_PYTHON ?? '' },
  })).digest('hex').slice(0, 20)
  const pending = []
  return {
    lookup(axis) {
      if (axis.cache !== true) return null
      let entry
      try { entry = JSON.parse(readFileSync(resolve(cacheDir, `${keyFor(axis)}.json`), 'utf8')) } catch { return null }
      if (!entry || entry.status !== 'passed' || !Number.isFinite(entry.at)) return null
      const ageMs = Date.now() - entry.at
      if (ageMs < 0 || ageMs > maxAgeHours * 3_600_000) return null
      // tail 不带回：那是上一次运行的输出尾部，这一次并没有产生。
      return { ...entry.result, tail: '', durationMs: 0, originalDurationMs: entry.result.durationMs, reused: true, cachedAt: entry.at, cachedAgoMs: ageMs }
    },
    store(axis, result) {
      if (axis.cache !== true || result.status !== 'passed') return
      pending.push({ key: keyFor(axis), result: { ...result, tail: '' } })
    },
    commit() {
      // changed=true：运行期间树变了（写盘型面），结果对应的不是起步时的那棵树，整体丢弃。
      const unchanged = JSON.stringify(treeFingerprint(root)) === JSON.stringify(fingerprint)
      if (!unchanged) return { stored: 0, dropped: pending.length, pending: pending.length, changed: true }
      let stored = 0
      for (const item of pending) {
        try {
          mkdirSync(cacheDir, { recursive: true })
          writeFileSync(resolve(cacheDir, `${item.key}.json`), JSON.stringify({ key: item.key, status: 'passed', at: Date.now(), fingerprint, result: item.result }))
          stored += 1
        } catch { /* 缓存写失败只失去下次的复用机会，不影响本次判定 */ }
      }
      return { stored, dropped: pending.length - stored, pending: pending.length, changed: false }
    },
  }
}

/** 并行模式下给子进程输出加面前缀，多个面的交错输出仍能分辨归属；行尾的残段在 flush 时补出。 */
function prefixedStream(prefix, sink) {
  let pending = ''
  return {
    write(text) {
      pending += text
      const lines = pending.split('\n')
      pending = lines.pop()
      for (const line of lines) sink(`[${prefix}] ${line}\n`)
    },
    flush() { if (pending) { sink(`[${prefix}] ${pending}\n`); pending = '' } },
  }
}

/**
 * 分道并行执行。约束四条：同 lane 不重叠（并按矩阵先后）、requires 的面先完成、在途 weight 之和
 * 不超过 jobs、起面顺序按矩阵顺序取第一个可起的面。jobs=1 即旧的逐面串行。
 * 返回值按矩阵顺序排列，与完成顺序无关；进度事件按完成顺序发出。
 */
export async function runPlan(matrix, selection, { root, env = process.env, python = undefined, onEvent = null, stream = null, jobs = 1, cache = null, gate = null } = {}) {
  const py = python === undefined ? (resolvePython(matrix, env)?.python ?? null) : python
  // 入口闸的锁标记传给各面：面里的测试若再调用本执行器，它认出祖先的锁，不会自己排队等自己。
  const childEnv = gate ? { ...scrubGitEnv(env), [LOCK_HELD_ENV]: gate.lockFile } : scrubGitEnv(env)
  const axes = expandRequires(matrix, selection.axes.map((item) => item.axis))
  const laneBusy = new Set()
  const running = new Map() // id → 占用额度
  const started = new Set()
  const finished = new Set()
  const results = new Map()
  const timedOut = [] // 超时终止的面，整轮结束时统一收一次它们可能留下的索引锁
  let wake = null
  const inFlight = () => [...running.values()].reduce((sum, w) => sum + w, 0)

  const launch = (axis) => {
    started.add(axis.id)
    running.set(axis.id, Math.min(weightOf(axis), jobs))
    laneBusy.add(laneOf(axis))
    onEvent?.({ event: 'started', axis: axis.id, title: axis.title })
    const out = stream && jobs > 1 ? prefixedStream(axis.id, stream) : null
    Promise.resolve().then(async () => {
      const hit = cache ? cache.lookup(axis) : null
      if (hit) return hit
      const result = await runAxis(axis, { root, env: childEnv, python: py, stream: out ? out.write : stream, nice: gate?.settings.nice ?? GATE_DEFAULTS.nice })
      out?.flush()
      cache?.store(axis, result)
      return result
    }).catch((err) => (
      // 执行器自身的异常按未执行记账：不吞掉，也不记成通过。
      { id: axis.id, title: axis.title, status: 'not_executed', durationMs: 0, exitCode: null, reason: `executor-error: ${err?.message ?? err}`, tail: '' }
    )).then((result) => {
      results.set(axis.id, result)
      running.delete(axis.id)
      laneBusy.delete(laneOf(axis))
      finished.add(axis.id)
      onEvent?.({ event: 'item_failed', axis: axis.id, status: result.status, reason: result.reason, durationMs: result.durationMs, reused: result.reused === true })
      // 面是超时终止的：它可能留下索引锁，马上收一次；此刻别的面还在跑、锁可能名花有主，收不到的等整轮结束再收。
      if (typeof result.reason === 'string' && result.reason.startsWith('timeout') && root) {
        timedOut.push(axis.id)
        const reaped = reapStaleIndexLock(root)
        onEvent?.({ event: 'stale_lock', axis: axis.id, when: 'after-timeout', ...reaped })
      }
      const next = wake
      wake = null
      next?.()
    })
  }
  const ready = (axis) => !started.has(axis.id) && !laneBusy.has(laneOf(axis)) && (!axis.requires || finished.has(axis.requires))

  while (finished.size < axes.length) {
    for (const axis of axes) {
      if (!ready(axis)) continue
      const slots = Math.min(weightOf(axis), jobs)
      // 额度不够就跳过这个面去看后面的轻面；slots ≤ jobs，所以空载时第一个可起的面总能起。
      if (inFlight() + slots > jobs) continue
      launch(axis)
    }
    if (running.size === 0) {
      const stuck = axes.filter((axis) => !started.has(axis.id)).map((axis) => axis.id)
      throw usageError(`测试面依赖无法满足：${stuck.join(', ')}`, '检查矩阵里 requires 的指向；被依赖的面必须与依赖它的面同档位')
    }
    await new Promise((resolveWake) => { wake = resolveWake })
  }
  // 有面超时终止过：整轮结束时再收一次它留下的索引锁（收面之后别的面可能正占着锁，当时收不了）。
  if (timedOut.length > 0) {
    const reaped = reapStaleIndexLock(root)
    onEvent?.({ event: 'stale_lock', axis: timedOut.join(','), when: 'run-end', ...reaped })
  }
  if (cache) {
    const committed = cache.commit()
    onEvent?.({ event: 'cache_committed', stored: committed.stored, dropped: committed.dropped, pending: committed.pending, changed: committed.changed })
  }
  return axes.map((axis) => results.get(axis.id))
}

function readChanged(spec) {
  if (!spec) return []
  if (!spec.startsWith('@')) return spec.split(',').map((s) => s.trim()).filter(Boolean)
  return readFileSync(spec.slice(1), 'utf8').split('\n').map((s) => s.trim()).filter(Boolean)
}

function changedSince(base, root) {
  const out = spawnSync('git', ['-c', 'core.quotepath=off', 'diff', '--name-only', `${base}...HEAD`], { cwd: root, encoding: 'utf8' })
  if (out.status !== 0) throw usageError(`无法读取 ${base}...HEAD 的变更清单`, '确认 base 是已存在的提交或分支，例如 origin/main')
  return out.stdout.split('\n').map((s) => s.trim()).filter(Boolean)
}

const USAGE = [
  '用法：node scripts/regression-matrix.mjs [plan|run] [选项]（省略子命令即执行）',
  '  --scope prepush|merge|full   档位（默认 prepush）',
  '  --changed a,b | --changed @file   变更路径清单；prepush 档据此决定 paths 面是否执行',
  '  --base <git-ref>             等价于 --changed 取 <base>...HEAD 的变更清单',
  '  --axis <id>                  显式指定测试面，可重复；不受档位与路径限制',
  '  --jobs N                     并发额度（正整数）。缺省：推送前档 1；其余档位按可用核数取',
  '                               （核数减 2，夹在 2 与 8 之间），或取环境变量 AISTUDIO_REGRESS_JOBS',
  '  --no-cache                   不复用同树的既往通过结果（发版前全量回归用）；推送前档恒不复用',
  '  --format human|json          输出格式（默认 human）',
  '  --events ndjson              进度事件流，与 --format json 互斥',
  '整机约束（只作用于 run，plan 不占锁）：',
  '  同一时刻整机只跑一套回归：锁文件在系统临时目录下的 aistudio-regression-matrix.lock，后来者排队等；',
  '  开跑前 1 分钟负载不超过「核数 × 3」才启动，否则等负载回落；测试子进程默认并发 4、低优先级。',
  '  等不到锁或负载不回落时按环境不满足退出 2，不算通过；不要改走 npm test 或 npx vitest 绕过入口。',
  '  AISTUDIO_REGRESS_LOCK_WAIT_MS / AISTUDIO_REGRESS_LOAD_WAIT_MS  等待上限，毫秒，0 = 不等',
  '  AISTUDIO_REGRESS_LOAD_FACTOR   负载倍数（默认 3）',
  '  AISTUDIO_REGRESS_MAX_WORKERS   默认并发（默认 4）；调用方已给 VITEST_MAX_* 时不覆盖',
  '  AISTUDIO_REGRESS_NICE          子进程谦让度 0–19（默认 10）',
  '  AISTUDIO_REGRESS_LOCK_DIR      锁目录（测试隔离用）',
].join('\n')

/** 正整数取值校验：合法返回数值，否则是用法错误。 */
function positiveInt(raw, name) {
  const text = String(raw ?? '').trim()
  if (!/^[1-9][0-9]*$/.test(text)) throw usageError(`${name} 须为正整数（收到 ${text || '空'}）`, USAGE)
  return Number(text)
}

/** parseArgv 对重复选项是后者覆盖；--axis 允许重复，先并成一份逗号清单再解析。 */
function mergeRepeated(argv, flag) {
  const out = []
  const collected = []
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === flag) {
      if (argv[i + 1] === undefined) throw usageError(`${flag} 缺少取值`, USAGE)
      collected.push(argv[i + 1])
      i += 1
    } else if (argv[i].startsWith(`${flag}=`)) {
      collected.push(argv[i].slice(flag.length + 1))
    } else {
      out.push(argv[i])
    }
  }
  if (collected.length) out.push(flag, collected.join(','))
  return out
}

export async function main(argv) {
  let format = 'human'
  let events = null
  try {
    const parsed = parseArgv(mergeRepeated(argv, '--axis'), { flags: ['--help', '--no-cache'], options: ['--scope', '--changed', '--base', '--axis', '--jobs'] })
    format = parsed.format
    events = parsed.events
    const values = parsed.values
    // 省略子命令即执行：文档里的入口写法是 `npm run regress -- --scope merge`。
    const command = parsed.positionals[0] ?? 'run'
    const extra = parsed.positionals.slice(1)
    const axisIds = String(values.axis ?? '').split(',').map((s) => s.trim()).filter(Boolean)
    if (values.help) {
      process.stderr.write(`${USAGE}\n`)
      return 0
    }
    if (!COMMANDS.includes(command)) throw usageError(`未知子命令 ${command}`, USAGE)
    if (extra.length) throw usageError(`多余参数 ${extra.join(' ')}`, USAGE)
    if (values.changed && values.base) throw usageError('--changed 与 --base 只能给一个', USAGE)

    const matrix = loadMatrix()
    const problems = validateMatrix(matrix)
    if (problems.length) {
      throw new CliError('config', `config/regression-matrix.json 不合法：${problems.join('；')}`, '按 scripts/__tests__/regression-matrix.test.ts 的结构约束修正矩阵')
    }
    const changed = values.base ? changedSince(values.base, REPO_ROOT) : readChanged(values.changed)
    const scope = values.scope ?? 'prepush'
    const selection = selectAxes(matrix, { scope, changed, axisIds })

    if (command === 'plan') {
      const data = {
        scope,
        changed: changed.length,
        axes: selection.axes.map(({ axis, reason }) => ({ id: axis.id, title: axis.title, reason })),
      }
      emitResult({ format, result: buildResult({ status: 'ok', summary: { scope, axes: data.axes.length }, data }), human: () => data.axes.map((a) => `${a.reason.padEnd(8)} ${a.id}  ${a.title}`).join('\n') })
      return 0
    }

    const emit = (event) => { if (events) emitEventLine(event) }
    const stream = events ? null : (text) => process.stderr.write(text)
    const note = (line) => { if (!events) process.stderr.write(`${line}\n`) }
    const gate = await enterGate({
      scope,
      note: (line) => { note(line); emit({ event: 'waiting', detail: line.replace(/^\[regress\] /, '') }) },
    })
    note(`[regress] ${gate.owned ? '已取整机回归锁' : '沿用祖先持有的整机回归锁'}：${gate.lockFile}`)
    emit({ event: 'gate', lock: gate.lockFile, owned: gate.owned })
    holdLockUntilExit(gate.lockFile)
    // 额度：命令行 > 环境变量 > 按档位与核数的缺省。
    // 缓存只在合并档与全量档生效：推送前档是 git 钩子里的闸门，必须真跑；发版前全量回归应带 --no-cache。
    const jobs = values.jobs !== undefined ? positiveInt(values.jobs, '--jobs')
      : process.env.AISTUDIO_REGRESS_JOBS ? positiveInt(process.env.AISTUDIO_REGRESS_JOBS, 'AISTUDIO_REGRESS_JOBS') : defaultJobs(scope)
    const cacheOn = !values['no-cache'] && scope !== 'prepush'
    const cache = createFaceCache({ root: REPO_ROOT, env: process.env, enabled: cacheOn })
    // 缓存开着却算不出指纹时如实说「不可用」并给原因。不许静默降级成「开启」：2026-12-07 整档回归里
    // 索引锁残留 80 分钟，提示行一直写「缓存开启」，既不读也不写，没人知道。
    const cacheReason = cacheOn && !cache ? ((inspectTree(REPO_ROOT).error) ?? '指纹算不出') : null
    const cacheState = !cacheOn ? 'off' : cache ? 'enabled' : 'unavailable'
    if (!events) note(`[regress] 档位 ${scope}，并发额度 ${jobs}，${cacheState === 'off' ? '缓存关闭' : cacheState === 'enabled' ? '缓存开启' : `缓存不可用（${cacheReason}）`}`)
    const results = await runPlan(matrix, selection, {
      root: REPO_ROOT,
      stream,
      jobs,
      cache,
      gate,
      onEvent: (event) => {
        if (event.event === 'started') {
          note(`[regress] ▶ ${event.axis}  ${event.title}`)
          emit({ ...event, event: 'started' })
          return
        }
        if (event.event === 'stale_lock') {
          const head = `${event.axis} 超时终止后`
          const body = event.state === 'removed' ? `${head}发现残留的索引锁，root 之内没有存活的 git 进程，已移除`
            : event.state === 'kept' ? `${head}发现残留的索引锁，没有移除（${event.reason}）；之后的 git 写操作可能报 index.lock 已存在`
              : null
          if (body) note(`[regress] ! ${body}`)
          emit({ ...event, event: 'note' })
          return
        }
        if (event.event === 'cache_committed') {
          // 落盘了几面、因运行期间树有变化丢了几面，都要看得见：缓存悄悄不生效等于没有缓存。
          const body = event.stored > 0 ? `落盘 ${event.stored} 面的通过结果`
            : event.changed ? `${event.dropped} 面的通过结果没有落盘：运行期间树有变化`
              : '没有可落盘的通过结果（没有登记缓存的面通过，或全部取自缓存）'
          note(`[regress] 缓存：${body}${event.stored > 0 && event.dropped > 0 ? `；另有 ${event.dropped} 面写盘失败` : ''}`)
          emit({ ...event, event: 'note' })
          return
        }
        const mark = event.status === 'passed' ? '✓' : event.status === 'failed' ? '✗' : '⊘'
        const reused = event.reused ? '（缓存：同树既往通过）' : ''
        note(`[regress] ${mark} ${event.axis}  ${Math.round(event.durationMs / 1000)}s${reused}${event.reason ? `  ${event.status}：${event.reason}` : ''}`)
        emit({ ...event, event: event.status === 'passed' ? 'progress' : 'item_failed' })
      },
    })
    const overall = overallExit(results)
    const counts = {
      total: results.length,
      passed: results.filter((r) => r.status === 'passed').length,
      failed: results.filter((r) => r.status === 'failed').length,
      notExecuted: results.filter((r) => r.status === 'not_executed').length,
      reused: results.filter((r) => r.reused === true).length,
    }
    const cachedNote = counts.reused ? `（其中 ${counts.reused} 面取自缓存）` : ''
    const brief = `回归矩阵 ${scope}：${counts.total} 面，${counts.passed} 通过${cachedNote}，${counts.failed} 失败，${counts.notExecuted} 未执行`
    const list = results.map((r) => ({ id: r.id, status: r.status, exitCode: r.exitCode, reason: redactSecrets(r.reason ?? ''), durationMs: r.durationMs, reused: r.reused === true }))
    // 信封里带上缓存状态：不可用时要让机器消费者（发版脚本、值守）也看得到原因。
    const cacheInfo = { cache: cacheState, ...(cacheReason ? { cacheReason } : {}) }

    if (events) {
      emitEventLine({ event: 'completed', scope, counts, status: overall.status, exitCode: overall.exitCode, results: list, ...cacheInfo })
      return overall.exitCode
    }
    if (overall.status === 'completed_with_errors') {
      emitResult({ format, result: partialResult({ summary: { scope, ...counts, ...cacheInfo }, data: { results: list } }), human: () => `${brief}\n${overall.failures.map((f) => `  ${f.kind === 'failed' ? '✗' : '⊘'} ${f.axis}  ${f.reason}`).join('\n')}` })
      return overall.exitCode
    }
    emitResult({
      format,
      result: buildResult({ status: overall.status, summary: { scope, ...counts, ...cacheInfo }, data: { results: list }, error: overall.error ?? undefined }),
      human: () => (overall.error ? `${brief}\n  ${overall.error.reason}\n  修复：${overall.error.remediation}` : brief),
    })
    return overall.exitCode
  } catch (err) {
    return fail(err, { format: events ? 'human' : format })
  }
}

function emitEventLine(event) {
  process.stdout.write(`${JSON.stringify({ ts: new Date().toISOString(), ...event })}\n`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (code) => { process.exitCode = code },
    (err) => { fail(err) },
  )
}
