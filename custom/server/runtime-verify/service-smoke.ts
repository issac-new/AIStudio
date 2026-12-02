// overlay/runtime-verify · 服务冒烟生产者（2026-12-02 运行证据闭环批）。
//
// 语义：backend-service 形态的「单测全绿≠可运行」需要真实启动证据。本模块用
// spawn（不经 shell）起服务，可声明健康检查 URL，采集启动日志尾部，结束杀进程组。
// 产出 delivery-contract 词表里的 service-smoke 记录。
//
// 边界：
//   - 不拼接 shell 字符串；command/args 直接交给 spawn，避免命令注入。
//   - 未声明 healthUrl 时，以进程在 waitMs 内保持存活为启动成功；退出即失败。
//   - 超时、提前退出、健康检查非 2xx 都落 launchOk:false 记录再抛错。
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { RuntimeVerifyError } from './errors'

export interface ServiceSmokeRecord {
  kind: 'service-smoke'
  tool: 'spawn'
  command: string
  args: string[]
  cwd: string
  launchOk: boolean
  healthUrl: string | null
  healthStatus: number | null
  checkedAt: string
  log: string
  exitCode: number | null
  signal: string | null
  detail?: string
}

const MAX_COMMAND_LEN = 512
const MAX_ARG_LEN = 512
const MAX_ARGS = 64
const MAX_LOG_BYTES = 256 * 1024
const MAX_TIMEOUT_MS = 120_000
const HEALTH_POLL_MS = 400

function assertString(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new RuntimeVerifyError('INVALID_INPUT', `${field} 必填`)
  return value
}

function appendCapped(current: string, chunk: Buffer): string {
  const next = current + chunk.toString('utf-8')
  return next.length > MAX_LOG_BYTES ? next.slice(next.length - MAX_LOG_BYTES) : next
}

async function killTree(child: ChildProcess): Promise<{ exitCode: number | null; signal: string | null }> {
  if (child.exitCode !== null || child.signalCode !== null) {
    return { exitCode: child.exitCode, signal: child.signalCode }
  }
  const waitExit = new Promise<{ exitCode: number | null; signal: string | null }>((resolve) => {
    child.once('exit', (code, signal) => resolve({ exitCode: code, signal }))
  })
  try {
    if (process.platform !== 'win32' && child.pid) process.kill(-child.pid, 'SIGTERM')
    else child.kill('SIGTERM')
  } catch {
    /* 进程可能已退出 */
  }
  const timer = setTimeout(() => {
    try {
      if (process.platform !== 'win32' && child.pid) process.kill(-child.pid, 'SIGKILL')
      else child.kill('SIGKILL')
    } catch {
      /* 已退出 */
    }
  }, 2000)
  const result = await waitExit
  clearTimeout(timer)
  return result
}

async function probeHealth(url: string): Promise<number | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(2000) })
    return res.status
  } catch {
    return null
  }
}

/**
 * 真实启动冒烟。失败也先落 launchOk:false 记录再抛错。
 */
export async function verifyServiceSmoke(opts: {
  command: string
  args?: string[]
  cwd: string
  healthUrl?: string
  waitMs?: number
  timeoutMs?: number
  outDir: string
}): Promise<ServiceSmokeRecord> {
  const command = assertString(opts.command, 'command')
  if (command.length > MAX_COMMAND_LEN) throw new RuntimeVerifyError('INVALID_INPUT', `command 最长 ${MAX_COMMAND_LEN}`)
  const args = opts.args ?? []
  if (!Array.isArray(args)) throw new RuntimeVerifyError('INVALID_INPUT', 'args 须为数组')
  if (args.length > MAX_ARGS) throw new RuntimeVerifyError('INVALID_INPUT', `args 最多 ${MAX_ARGS} 项`)
  for (const [index, arg] of args.entries()) {
    if (typeof arg !== 'string' || arg.length > MAX_ARG_LEN) {
      throw new RuntimeVerifyError('INVALID_INPUT', `args[${index}] 须为字符串且不超过 ${MAX_ARG_LEN} 字符`)
    }
  }
  const cwd = assertString(opts.cwd, 'cwd')
  if (!existsSync(cwd)) throw new RuntimeVerifyError('PROJECT_ABSENT', `cwd 不存在：${cwd}`)
  const outDir = assertString(opts.outDir, 'outDir')
  const waitMs = opts.waitMs ?? 3000
  if (!Number.isFinite(waitMs) || waitMs < 0 || waitMs > MAX_TIMEOUT_MS) {
    throw new RuntimeVerifyError('INVALID_INPUT', `waitMs 须在 0..${MAX_TIMEOUT_MS}`)
  }
  const timeoutMs = opts.timeoutMs ?? 30_000
  if (!Number.isFinite(timeoutMs) || timeoutMs < 1000 || timeoutMs > MAX_TIMEOUT_MS) {
    throw new RuntimeVerifyError('INVALID_INPUT', `timeoutMs 须在 1000..${MAX_TIMEOUT_MS}`)
  }
  if (opts.healthUrl) {
    try {
      const parsed = new URL(opts.healthUrl)
      if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('protocol')
    } catch {
      throw new RuntimeVerifyError('INVALID_INPUT', `healthUrl 只接受 http/https：${opts.healthUrl}`)
    }
  }

  mkdirSync(outDir, { recursive: true })
  const logPath = join(outDir, 'service-smoke.log')
  const recordPath = join(outDir, 'runtime-proof.json')

  let stdout = ''
  let stderr = ''
  let exitCode: number | null = null
  let signal: string | null = null
  let spawnError: string | null = null

  const child = spawn(command, args, {
    cwd,
    detached: process.platform !== 'win32',
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  })
  child.stdout?.on('data', (chunk: Buffer) => {
    stdout = appendCapped(stdout, chunk)
  })
  child.stderr?.on('data', (chunk: Buffer) => {
    stderr = appendCapped(stderr, chunk)
  })
  child.on('error', (error) => {
    spawnError = error.message
  })
  const exitPromise = new Promise<void>((resolve) => {
    child.once('exit', (code, sig) => {
      exitCode = code
      signal = sig
      resolve()
    })
    child.once('error', () => resolve())
  })

  let launchOk = false
  let healthStatus: number | null = null
  let detail: string | undefined
  try {
    if (spawnError) throw new Error(spawnError)
    if (opts.healthUrl) {
      const deadline = Date.now() + Math.min(waitMs, timeoutMs)
      while (Date.now() < deadline) {
        if (exitCode !== null || spawnError) break
        healthStatus = await probeHealth(opts.healthUrl)
        if (healthStatus !== null && healthStatus >= 200 && healthStatus < 300) {
          launchOk = true
          break
        }
        await new Promise((resolve) => setTimeout(resolve, HEALTH_POLL_MS))
      }
      detail = launchOk
        ? `健康检查通过（HTTP ${healthStatus}）`
        : `健康检查未通过（最后状态 ${healthStatus ?? '无响应'}；进程退出码 ${exitCode ?? '未退出'}）`
    } else {
      await Promise.race([exitPromise, new Promise((resolve) => setTimeout(resolve, Math.min(waitMs, timeoutMs)))])
      launchOk = exitCode === null && !spawnError
      detail = launchOk
        ? `进程在 ${Math.min(waitMs, timeoutMs)}ms 内保持存活`
        : `进程提前退出（退出码 ${exitCode ?? '无'}；${spawnError ?? '无错误输出'}）`
    }
  } catch (e) {
    detail = `冒烟中断：${e instanceof Error ? e.message : String(e)}`
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      const killed = await killTree(child)
      exitCode = exitCode ?? killed.exitCode
      signal = signal ?? killed.signal
    }
  }

  const log = [stdout, stderr].filter(Boolean).join('\n--- stderr ---\n')
  const record: ServiceSmokeRecord = {
    kind: 'service-smoke',
    tool: 'spawn',
    command,
    args,
    cwd,
    launchOk,
    healthUrl: opts.healthUrl ?? null,
    healthStatus,
    checkedAt: new Date().toISOString(),
    log: logPath,
    exitCode,
    signal,
    detail: detail ?? (spawnError ?? undefined),
  }
  writeFileSync(logPath, log, 'utf-8')
  writeFileSync(recordPath, JSON.stringify(record, null, 2), 'utf-8')
  if (!launchOk) {
    throw new RuntimeVerifyError('VERIFY_FAILED', `${detail ?? '服务冒烟失败'}；记录：${recordPath}`)
  }
  return record
}
