import { afterEach, describe, expect, it } from 'vitest'
import { createServer as createNetServer, type AddressInfo } from 'node:net'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { verifyServiceSmoke } from '../service-smoke'
import { RuntimeVerifyError } from '../errors'

const dirs: string[] = []

function tmp(): string {
  const dir = mkdtempSync(join(tmpdir(), 'service-smoke-'))
  dirs.push(dir)
  return dir
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createNetServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address() as AddressInfo
      server.close(() => resolve(address.port))
    })
  })
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('service-smoke：真实启动冒烟', () => {
  it('健康检查通过：launchOk、日志落盘、记录 kind 正确', async () => {
    const port = await freePort()
    const dir = tmp()
    const script = [
      "const http=require('http')",
      'const port=Number(process.argv[1])',
      "http.createServer((req,res)=>res.end('ok')).listen(port,'127.0.0.1',()=>console.log('listening '+port))",
    ].join(';')
    const record = await verifyServiceSmoke({
      command: process.execPath,
      args: ['-e', script, String(port)],
      cwd: dir,
      healthUrl: `http://127.0.0.1:${port}/`,
      waitMs: 10_000,
      timeoutMs: 15_000,
      outDir: dir,
    })
    expect(record.kind).toBe('service-smoke')
    expect(record.launchOk).toBe(true)
    expect(record.healthStatus).toBe(200)
    expect(existsSync(record.log)).toBe(true)
    expect(readFileSync(record.log, 'utf-8')).toContain('listening')
    const onDisk = JSON.parse(readFileSync(join(dir, 'runtime-proof.json'), 'utf-8'))
    expect(onDisk.kind).toBe('service-smoke')
    expect(onDisk.launchOk).toBe(true)
  })

  it('进程提前退出：抛 VERIFY_FAILED 且落 launchOk:false 记录', async () => {
    const dir = tmp()
    await expect(
      verifyServiceSmoke({
        command: process.execPath,
        args: ['-e', 'process.exit(3)'],
        cwd: dir,
        waitMs: 2000,
        timeoutMs: 5000,
        outDir: dir,
      }),
    ).rejects.toBeInstanceOf(RuntimeVerifyError)
    const onDisk = JSON.parse(readFileSync(join(dir, 'runtime-proof.json'), 'utf-8'))
    expect(onDisk.launchOk).toBe(false)
    expect(onDisk.exitCode).toBe(3)
  })

  it('cwd 不存在 → PROJECT_ABSENT；command 空 → INVALID_INPUT', async () => {
    await expect(
      verifyServiceSmoke({ command: 'node', cwd: '/nonexistent-cwd-xyz', outDir: tmp() }),
    ).rejects.toMatchObject({ code: 'PROJECT_ABSENT' })
    await expect(
      verifyServiceSmoke({ command: '  ', cwd: tmp(), outDir: tmp() }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' })
  })
})
