// 守门：qgate PostToolUse 族钩子 stdin 的 UTF-8 跨块截断（spec 2026-12-06-qgate-hook-stdin-utf8.md）。
// 缺陷：`data += c` 逐 chunk 隐式解码，多字节 UTF-8 字符跨 pipe 读边界时被拆成 U+FFFD，
// 静默污损 .qgate/hooks.log / .qgate/reads.jsonl 账本行（上游 Ponytail #1495 同型）。
// 本测试按字节边界把含中文的载荷切在多字节字符中间、分两次写入子进程 stdin，
// 断言账本行中文完好且不含 U+FFFD。
import { describe, expect, it } from 'vitest'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const hooksDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'plugin', 'hooks')
const CN_PATH = 'docs/设计/中文路径-架构决策.md'
const CN_MESSAGE = '中文错误信息：文件不存在于工作树'

interface HookOutcome {
  hooksLog: string
  readsLog: string
  stdout: string
}

/** 把 payload 按字节边界切成两段先后写入钩子 stdin，收尾返回账本与 stdout 内容。 */
function runHookWithSplitPayload(hookFile: string, payload: Record<string, unknown>, cutByte: number): Promise<HookOutcome> {
  return new Promise((resolve, reject) => {
    const dir = mkdtempSync(join(tmpdir(), 'qgate-hook-utf8-'))
    mkdirSync(join(dir, '.qgate'), { recursive: true })
    const raw = Buffer.from(JSON.stringify({ ...payload, cwd: dir }), 'utf8')
    const child = spawn('node', [join(hooksDir, hookFile)], { cwd: dir })
    let stdout = ''
    child.stdout?.on('data', (c: Buffer) => { stdout += c.toString('utf8') })
    const timer = setTimeout(() => child.kill('SIGKILL'), 12000)
    child.on('error', (err) => { clearTimeout(timer); reject(err) })
    child.on('close', () => {
      clearTimeout(timer)
      const hooksLogPath = join(dir, '.qgate', 'hooks.log')
      const readsLogPath = join(dir, '.qgate', 'reads.jsonl')
      const outcome: HookOutcome = {
        hooksLog: existsSync(hooksLogPath) ? readFileSync(hooksLogPath, 'utf8') : '',
        readsLog: existsSync(readsLogPath) ? readFileSync(readsLogPath, 'utf8') : '',
        stdout,
      }
      rmSync(dir, { recursive: true, force: true })
      resolve(outcome)
    })
    // 先写前半（结尾落在多字节字符中间），留时间让子进程读走第一块，再写后半——
    // 保证旧实现确实收到两个独立 data 事件（间隔依据见 spec D3）。
    child.stdin?.write(raw.subarray(0, cutByte))
    setTimeout(() => {
      child.stdin?.write(raw.subarray(cutByte))
      child.stdin?.end()
    }, 200)
  })
}

/** 取载荷中首个常用汉字（UTF-8 首字节 E4-E9）中间的字节下标：首字节 + 1 个连续字节。 */
function midCharByteIndex(raw: Buffer): number {
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] >= 0xe4 && raw[i] <= 0xe9) return i + 2
  }
  throw new Error('载荷中未找到多字节 UTF-8 字符，夹具失效')
}

describe('qgate 钩子 stdin UTF-8 跨块完整性', () => {
  it('post-tool.mjs：中文 file_path 跨块送达后 hooks.log 行完好', async () => {
    const payload = { tool_name: 'Write', tool_input: { file_path: CN_PATH } }
    const cut = midCharByteIndex(Buffer.from(JSON.stringify(payload), 'utf8'))
    const out = await runHookWithSplitPayload('post-tool.mjs', payload, cut)
    expect(out.hooksLog, '账本行含 U+FFFD（跨块解码污损）').not.toContain('\uFFFD')
    const line = JSON.parse(out.hooksLog.trim())
    expect(line.file).toBe(CN_PATH)
  }, 20000)

  it('post-tool-read.mjs：中文路径跨块送达后 reads.jsonl 行完好', async () => {
    const payload = { tool_name: 'Read', tool_input: { file_path: CN_PATH } }
    const cut = midCharByteIndex(Buffer.from(JSON.stringify(payload), 'utf8'))
    const out = await runHookWithSplitPayload('post-tool-read.mjs', payload, cut)
    expect(out.readsLog, '账本行含 U+FFFD（跨块解码污损）').not.toContain('\uFFFD')
    const line = JSON.parse(out.readsLog.trim())
    expect(line.path).toBe(CN_PATH)
  }, 20000)

  it('post-tool-use-failure.mjs：中文 error message 跨块送达后 hooks.log 行完好', async () => {
    const payload = { tool_name: 'Bash', error: { message: CN_MESSAGE } }
    const cut = midCharByteIndex(Buffer.from(JSON.stringify(payload), 'utf8'))
    const out = await runHookWithSplitPayload('post-tool-use-failure.mjs', payload, cut)
    expect(out.hooksLog, '账本行含 U+FFFD（跨块解码污损）').not.toContain('\uFFFD')
    const line = JSON.parse(out.hooksLog.trim())
    expect(line.error).toBe(CN_MESSAGE)
  }, 20000)
})
