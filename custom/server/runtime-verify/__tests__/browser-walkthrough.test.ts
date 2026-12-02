import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createServer, type Server } from 'node:http'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { probeBrowser, verifyBrowserWalkthrough } from '../browser-walkthrough'
import { RuntimeVerifyError } from '../errors'

const HTML = `<!doctype html><html><head><title>Walkthrough Fixture</title></head>
<body>
  <button id="go" onclick="console.error('boom'); document.getElementById('out').textContent='clicked'">Go</button>
  <div id="out">idle</div>
  <img src="/missing.png" alt="missing">
</body></html>`

let server: Server
let origin = ''
const dirs: string[] = []

/** 用与生产者相同的回退链判断本机能否真跑浏览器。 */
async function canLaunchBrowser(): Promise<boolean> {
  try {
    const { chromium } = (await import('playwright')) as unknown as {
      chromium: { launch: (opts?: Record<string, unknown>) => Promise<{ close: () => Promise<void> }> }
    }
    for (const opts of [{}, { channel: 'chrome' }, { channel: 'msedge' }]) {
      try {
        const browser = await chromium.launch({ headless: true, ...opts })
        await browser.close()
        return true
      } catch {
        /* 继续下一个回退 */
      }
    }
    return false
  } catch {
    return false
  }
}

// 真浏览器端到端默认跳过（与小程序 E2E 同款）：全量并行下系统浏览器启动可达 30s+，
// 默认跑会把整个 vitest 面拖慢并制造超时。显式 RUNTIME_VERIFY_BROWSER_E2E=1 时实跑；
// 2026-12-02 本机已按该开关实跑通过（见规格「实施后实测」）。
const browserReady = process.env.RUNTIME_VERIFY_BROWSER_E2E === '1' ? await canLaunchBrowser() : false
const maybeIt = browserReady ? it : it.skip

beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === '/missing.png') {
      res.statusCode = 404
      res.end('missing')
      return
    }
    res.setHeader('content-type', 'text/html; charset=utf-8')
    res.end(HTML)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('server address unavailable')
  origin = `http://127.0.0.1:${address.port}`
})

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()))
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function outDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'browser-walk-'))
  dirs.push(dir)
  return dir
}

describe('browser-walkthrough：真实浏览器走查', () => {
  it('探针返回布尔与说明；playwright 可解析', () => {
    const probe = probeBrowser()
    expect(typeof probe.installed).toBe('boolean')
    expect(typeof probe.detail).toBe('string')
    if (browserReady) expect(probe.playwright).toBe(true)
  })

  maybeIt('点击+等待+expectText 命中：launchOk、截图、控制台错误与失败请求都在档', async () => {
    const dir = outDir()
    const record = await verifyBrowserWalkthrough({
      url: `${origin}/`,
      outDir: dir,
      steps: [{ action: 'click', selector: '#go' }, { action: 'wait', ms: 100 }],
      expectText: 'clicked',
    })
    expect(record.kind).toBe('browser-walkthrough')
    expect(record.launchOk).toBe(true)
    expect(record.expectTextFound).toBe(true)
    expect(record.bodyText).toContain('clicked')
    expect(record.steps[0].ok).toBe(true)
    expect(record.consoleErrors.some((entry) => entry.text.includes('boom'))).toBe(true)
    expect(record.failedRequests.some((entry) => entry.status === 404)).toBe(true)
    expect(record.screenshot).toBeTruthy()
    expect(existsSync(record.screenshot!)).toBe(true)
    expect(existsSync(record.screenshotBefore!)).toBe(true)
    const onDisk = JSON.parse(readFileSync(join(dir, 'runtime-proof.json'), 'utf-8'))
    expect(onDisk.kind).toBe('browser-walkthrough')
    expect(onDisk.launchOk).toBe(true)
  }, 180_000)

  maybeIt('expectText 未命中：抛 VERIFY_FAILED 且落 launchOk:false 记录', async () => {
    const dir = outDir()
    await expect(
      verifyBrowserWalkthrough({ url: `${origin}/`, outDir: dir, expectText: 'never-there' }),
    ).rejects.toBeInstanceOf(RuntimeVerifyError)
    const onDisk = JSON.parse(readFileSync(join(dir, 'runtime-proof.json'), 'utf-8'))
    expect(onDisk.launchOk).toBe(false)
    expect(onDisk.expectTextFound).toBe(false)
  }, 180_000)

  maybeIt('步骤失败：抛 VERIFY_FAILED 且记录步骤回执', async () => {
    const dir = outDir()
    await expect(
      verifyBrowserWalkthrough({ url: `${origin}/`, outDir: dir, steps: [{ action: 'click', selector: '#nope' }], stepTimeoutMs: 1000 }),
    ).rejects.toBeInstanceOf(RuntimeVerifyError)
    const onDisk = JSON.parse(readFileSync(join(dir, 'runtime-proof.json'), 'utf-8'))
    expect(onDisk.launchOk).toBe(false)
    expect(onDisk.steps[0].ok).toBe(false)
  }, 180_000)

  it('非法 url 提前拒绝（不启动浏览器）', async () => {
    await expect(
      verifyBrowserWalkthrough({ url: 'file:///etc/passwd', outDir: outDir() }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' })
  })
})
