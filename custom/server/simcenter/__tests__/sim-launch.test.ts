// overlay/custom/server/harness/__tests__/sim-launch.test.ts
// 受控 harness 启动器守门：默认关闭、super_admin 闸、runId 校验、固定脚本起停。
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'

let dir: string
let root: string
let server: import('node:http').Server
let port: number
let app: import('koa').default
let user: { role: string; username: string } | null = null

async function boot(envEnabled: boolean, opts: { harnessDir?: string | null } = {}): Promise<void> {
  process.env.SIM_HARNESS_LAUNCH = envEnabled ? '1' : '0'
  if (opts.harnessDir === null) delete process.env.SIM_HARNESS_DIR
  else process.env.SIM_HARNESS_DIR = opts.harnessDir ?? join(dir, 'simharness')
  process.env.SIM_ROOT = root
  vi.resetModules()
  const Koa = (await import('koa')).default
  const { simLaunchRoutes } = await import('../sim-launch')
  app = new Koa()
  app.use(async (ctx: any, next) => {
    if (ctx.method === 'POST' || ctx.method === 'PUT' || ctx.method === 'PATCH') {
      const chunks: Buffer[] = []
      for await (const chunk of ctx.req) chunks.push(Buffer.from(chunk))
      const raw = Buffer.concat(chunks).toString('utf8')
      ctx.request.body = raw ? JSON.parse(raw) : {}
    }
    if (user) ctx.state.user = user
    await next()
  })
  app.use(simLaunchRoutes.routes())
  server = createServer(app.callback())
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  port = (server.address() as { port: number }).port
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'sim-launch-'))
  root = join(dir, 'sim-root')
  mkdirSync(join(dir, 'simharness'), { recursive: true })
  mkdirSync(join(root, 'logs'), { recursive: true })
  writeFileSync(join(dir, 'simharness', 'aipay-scenario.sh'), '#!/bin/bash\necho started\nexec sleep 5\n')
  user = { role: 'super_admin', username: 'tester' }
})

afterEach(async () => {
  await new Promise<void>((r) => server?.close(() => r()) ?? r())
  delete process.env.SIM_HARNESS_LAUNCH
  delete process.env.SIM_HARNESS_DIR
  delete process.env.SIM_ROOT
  rmSync(dir, { recursive: true, force: true })
})

const get = async (p: string) => {
  const res = await fetch(`http://127.0.0.1:${port}${p}`)
  return { status: res.status, body: await res.json() }
}
const post = async (p: string, body: unknown) => {
  const res = await fetch(`http://127.0.0.1:${port}${p}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  return { status: res.status, body: await res.json() }
}

describe('受控 harness 启动器', () => {
  it('默认关闭：status enabled=false，start 403 且给人话', async () => {
    await boot(false)
    const st = await get('/status')
    expect(st.status).toBe(200)
    expect(st.body.enabled).toBe(false)
    const start = await post('/start', { runId: 'r1' })
    expect(start.status).toBe(403)
    expect(String(start.body.error)).toContain('SIM_HARNESS_LAUNCH=1')
  })

  it('未设 SIM_HARNESS_DIR 时默认解析到仓内 simharness（单仓布局）', async () => {
    await boot(false, { harnessDir: null })
    const st = await get('/status')
    const script = String(st.body.script)
    expect(script.endsWith(join('simharness', 'aipay-scenario.sh'))).toBe(true)
    expect(script).not.toContain(join(dir, 'simharness'))
  })

  it('启用后：非 super_admin 403；非法 runId 400', async () => {
    await boot(true)
    user = { role: 'admin', username: 'ops' }
    const denied = await post('/start', { runId: 'r1' })
    expect(denied.status).toBe(403)
    user = { role: 'super_admin', username: 'tester' }
    const bad = await post('/start', { runId: 'bad name!' })
    expect(bad.status).toBe(400)
    expect(String(bad.body.error)).toContain('runId')
  })

  it('启用后：固定脚本起跑、status running、stop 终止', async () => {
    await boot(true)
    const start = await post('/start', { runId: 'run-test-1' })
    expect(start.status).toBe(200)
    expect(start.body.running).toBe(true)
    expect(start.body.process?.runId).toBe('run-test-1')
    const st = await get('/status')
    expect(st.body.running).toBe(true)
    expect(st.body.process?.pid).toBeGreaterThan(0)
    const stop = await post('/stop', {})
    expect(stop.status).toBe(200)
    // A1-7：停止响应带只读终态核对；fixture 用 exec 让 sleep 直接收 SIGTERM，无残留。
    expect(stop.body.audit).toBeTruthy()
    expect(stop.body.audit.available).toBe(true)
    expect(stop.body.audit.childExited).toBe(true)
    expect(stop.body.audit.clean).toBe(true)
    await new Promise((r) => setTimeout(r, 1200))
    const after = await get('/status')
    expect(after.body.running).toBe(false)
    expect(after.body.lastStopAudit?.clean).toBe(true)
  })

  it('已有活驱动锁（四因子判活）：拒绝双开 409；空锁目录（半写态）不误拦', async () => {
    await boot(true)
    // 活锁：info 记本测试进程 pid＋宽匹配 node——真实进程表判活，sim-launch 409
    mkdirSync(join(root, '.driver.lock.d'))
    writeFileSync(join(root, '.driver.lock.d', 'info'), [
      `pid=${process.pid}`,
      'instance=fixture-live',
      'kind=driver',
      'runId=run-other',
      'cmdMatcher=node',
      `simRoot=${realpathSync(root)}`,
    ].join('\n') + '\n')
    const start = await post('/start', { runId: 'run-test-2' })
    expect(start.status).toBe(409)
    expect(String(start.body.error)).toContain('拒绝双开')
    // 半写态：锁目录在但无 info——新语义不按占用误拦（陈锁不再误拦，P2 Task 1）
    rmSync(join(root, '.driver.lock.d'), { recursive: true, force: true })
    mkdirSync(join(root, '.driver.lock.d'))
    const start2 = await post('/start', { runId: 'run-test-3' })
    expect(start2.status).toBe(200)
  })
})
