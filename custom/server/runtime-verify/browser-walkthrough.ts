// overlay/runtime-verify · 浏览器走查生产者（2026-12-02 运行证据闭环批）。
//
// 语义：文章《授人以鱼不如授人以渔》的「Web 自主验证」——AI 改完前端不是停下
// 让人手点，而是自己打开真实浏览器，执行用户动线，留下可核对的运行证据。
// 本模块产出 delivery-contract 词表里的 browser-walkthrough 记录：
//   前后截图 + 控制台 error + 失败请求 + 最终 URL/标题/正文摘要 + 步骤回执。
//
// 边界：
//   - 只做无头 Chromium 的真实导航与点击/填值/等待；不做断言引擎，expectText
//     只做「正文或 HTML 是否包含」的确定性判定。
//   - 默认构建缺失时回落系统 Chrome（与 eval/uioracle.ts 同一回退纪律，不静默
//     假装成功）。
//   - 导航失败也落一条 launchOk:false 的记录再抛错——失败证据同样要留档。
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { RuntimeVerifyError } from './errors'

export interface BrowserStep {
  action: 'click' | 'fill' | 'wait'
  /** click/fill 必填。 */
  selector?: string
  /** fill 必填。 */
  value?: string
  /** wait 必填，毫秒；上限 30000。 */
  ms?: number
}

export interface BrowserConsoleError {
  type: string
  text: string
}

export interface BrowserFailedRequest {
  url: string
  method: string
  /** 响应型失败（4xx/5xx）有值。 */
  status?: number
  /** 网络型失败（requestfailed）有值。 */
  failure?: string
}

export interface BrowserStepReceipt {
  action: string
  target?: string
  ok: boolean
  error?: string
}

export interface BrowserWalkthroughRecord {
  kind: 'browser-walkthrough'
  tool: 'playwright-chromium'
  url: string
  finalUrl: string | null
  title: string | null
  launchOk: boolean
  /** 走查结束帧（步骤失败时为失败现场帧）。 */
  screenshot: string | null
  screenshotBefore: string | null
  checkedAt: string
  consoleErrors: BrowserConsoleError[]
  failedRequests: BrowserFailedRequest[]
  steps: BrowserStepReceipt[]
  expectText: string | null
  expectTextFound: boolean | null
  /** 正文摘要，最多 2000 字符。 */
  bodyText: string
  detail?: string
}

export interface BrowserProbe {
  installed: boolean
  playwright: boolean
  chrome: string | null
  edge: string | null
  detail: string
  [extra: string]: unknown
}

const MAX_STEPS = 20
const MAX_WAIT_MS = 30_000
const MAX_NAV_MS = 30_000
const MAX_FAILED_REQUESTS = 50
const MAX_CONSOLE_ERRORS = 50

/** 系统 Chrome 路径（与 eval/uioracle.ts 的回退链同源）。 */
export function systemChromePath(): string | null {
  const candidates =
    process.platform === 'darwin'
      ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
      : process.platform === 'win32'
        ? ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe']
        : ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/opt/google/chrome/chrome']
  return candidates.find((path) => existsSync(path)) ?? null
}

/** 系统 Edge 路径（宿主下系统 Chrome 可能启动即崩——2026-11-26 走查实录；Edge 为第二回退）。 */
export function systemEdgePath(): string | null {
  const candidates =
    process.platform === 'darwin'
      ? ['/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge']
      : process.platform === 'win32'
        ? ['C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe']
        : ['/usr/bin/microsoft-edge', '/usr/bin/microsoft-edge-stable', '/opt/microsoft/msedge/msedge']
  return candidates.find((path) => existsSync(path)) ?? null
}

export function probeBrowser(): BrowserProbe {
  let playwright = false
  try {
    require.resolve('playwright')
    playwright = true
  } catch {
    playwright = false
  }
  const chrome = systemChromePath()
  const edge = systemEdgePath()
  const parts: string[] = []
  if (!playwright) parts.push('playwright 未安装（产品仓 node_modules 不可解析）')
  else if (!chrome && !edge) parts.push('系统 Chrome/Edge 都不在位；默认 Chromium 构建缺失时无法回落')
  return {
    installed: playwright,
    playwright,
    chrome,
    edge,
    detail: parts.length === 0 ? '能力就绪' : parts.join('；'),
  }
}

function assertUrl(url: string): void {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    throw new RuntimeVerifyError('INVALID_INPUT', `url 不是合法地址：${url}`)
  }
  if (!['http:', 'https:', 'data:'].includes(parsed.protocol)) {
    throw new RuntimeVerifyError('INVALID_INPUT', `url 只接受 http/https/data，收到：${parsed.protocol}`)
  }
}

function validateSteps(steps: BrowserStep[] | undefined): BrowserStep[] {
  if (!steps) return []
  if (!Array.isArray(steps)) throw new RuntimeVerifyError('INVALID_INPUT', 'steps 须为数组')
  if (steps.length > MAX_STEPS) throw new RuntimeVerifyError('INVALID_INPUT', `steps 最多 ${MAX_STEPS} 步`)
  return steps.map((step, index) => {
    if (!step || typeof step !== 'object') throw new RuntimeVerifyError('INVALID_INPUT', `steps[${index}] 非对象`)
    if (step.action === 'click') {
      if (typeof step.selector !== 'string' || !step.selector.trim()) {
        throw new RuntimeVerifyError('INVALID_INPUT', `steps[${index}].selector 必填`)
      }
      return { action: 'click' as const, selector: step.selector }
    }
    if (step.action === 'fill') {
      if (typeof step.selector !== 'string' || !step.selector.trim()) {
        throw new RuntimeVerifyError('INVALID_INPUT', `steps[${index}].selector 必填`)
      }
      if (typeof step.value !== 'string') throw new RuntimeVerifyError('INVALID_INPUT', `steps[${index}].value 必填`)
      return { action: 'fill' as const, selector: step.selector, value: step.value }
    }
    if (step.action === 'wait') {
      const ms = step.ms
      if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0 || ms > MAX_WAIT_MS) {
        throw new RuntimeVerifyError('INVALID_INPUT', `steps[${index}].ms 须在 0..${MAX_WAIT_MS}`)
      }
      return { action: 'wait' as const, ms: Math.trunc(ms) }
    }
    throw new RuntimeVerifyError('INVALID_INPUT', `steps[${index}].action 只接受 click/fill/wait`)
  })
}

interface PageLike {
  on(event: string, handler: (arg: any) => void): void
  goto(url: string, opts: Record<string, unknown>): Promise<unknown>
  url(): string
  title(): Promise<string>
  screenshot(opts: Record<string, unknown>): Promise<unknown>
  click(selector: string, opts?: Record<string, unknown>): Promise<void>
  fill(selector: string, value: string, opts?: Record<string, unknown>): Promise<void>
  waitForTimeout(ms: number): Promise<void>
  evaluate(expression: string): Promise<unknown>
  content(): Promise<string>
}

interface ContextLike {
  newPage: () => Promise<PageLike>
}

interface BrowserLike {
  newContext: (opts?: unknown) => Promise<ContextLike>
  close: () => Promise<void>
}

/** 动态加载 playwright 并启动；默认构建缺失时回落系统 Chrome/Edge。 */
async function launchChromium(): Promise<{ browser: BrowserLike; channel: string }> {
  let chromium: {
    launch: (opts: Record<string, unknown>) => Promise<BrowserLike>
  }
  try {
    const mod = (await import('playwright')) as unknown as {
      chromium: { launch: (opts: Record<string, unknown>) => Promise<BrowserLike> }
    }
    chromium = mod.chromium
  } catch (e) {
    throw new RuntimeVerifyError('CAPABILITY_ABSENT', `playwright 不可用：${e instanceof Error ? e.message : String(e)}`)
  }
  try {
    return { browser: await chromium.launch({ headless: true }), channel: 'bundled-chromium' }
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    if (!/Executable doesn't exist|browserType\.launch/.test(message)) {
      throw new RuntimeVerifyError('VERIFY_FAILED', `Chromium 启动失败：${message}`)
    }
    // 默认构建缺失时依次回落系统 Chrome、Edge（宿主下 Chrome 可能启动即崩）。
    const fallbacks: Array<{ channel: string; path: string | null }> = [
      { channel: 'chrome', path: systemChromePath() },
      { channel: 'msedge', path: systemEdgePath() },
    ]
    const failures: string[] = []
    for (const fallback of fallbacks) {
      if (!fallback.path) continue
      try {
        return { browser: await chromium.launch({ headless: true, channel: fallback.channel }), channel: fallback.channel }
      } catch (err) {
        failures.push(`${fallback.channel}: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`)
      }
    }
    if (failures.length > 0) {
      throw new RuntimeVerifyError('VERIFY_FAILED', `Chromium 与系统浏览器均启动失败：${failures.join('；')}`)
    }
    throw new RuntimeVerifyError('CAPABILITY_ABSENT', '默认 Chromium 构建缺失，且系统 Chrome/Edge 都不在位')
  }
}

/**
 * 真实浏览器走查。导航失败也先落 launchOk:false 记录再抛错。
 */
export async function verifyBrowserWalkthrough(opts: {
  url: string
  outDir: string
  steps?: BrowserStep[]
  expectText?: string
  waitMs?: number
  timeoutMs?: number
  /** 单步 click/fill 超时，默认 8000ms；步骤失败用例可调小。 */
  stepTimeoutMs?: number
}): Promise<BrowserWalkthroughRecord> {
  if (typeof opts.url !== 'string' || !opts.url.trim()) throw new RuntimeVerifyError('INVALID_INPUT', 'url 必填')
  assertUrl(opts.url)
  if (typeof opts.outDir !== 'string' || !opts.outDir.trim()) throw new RuntimeVerifyError('INVALID_INPUT', 'outDir 必填')
  const steps = validateSteps(opts.steps)
  const waitMs = opts.waitMs ?? 300
  if (!Number.isFinite(waitMs) || waitMs < 0 || waitMs > MAX_WAIT_MS) {
    throw new RuntimeVerifyError('INVALID_INPUT', `waitMs 须在 0..${MAX_WAIT_MS}`)
  }
  const timeoutMs = opts.timeoutMs ?? 20_000
  if (!Number.isFinite(timeoutMs) || timeoutMs < 1000 || timeoutMs > MAX_NAV_MS) {
    throw new RuntimeVerifyError('INVALID_INPUT', `timeoutMs 须在 1000..${MAX_NAV_MS}`)
  }
  const stepTimeoutMs = opts.stepTimeoutMs ?? 8000
  if (!Number.isFinite(stepTimeoutMs) || stepTimeoutMs < 100 || stepTimeoutMs > MAX_NAV_MS) {
    throw new RuntimeVerifyError('INVALID_INPUT', `stepTimeoutMs 须在 100..${MAX_NAV_MS}`)
  }

  mkdirSync(opts.outDir, { recursive: true })
  const beforePath = join(opts.outDir, 'walkthrough-before.png')
  const afterPath = join(opts.outDir, 'walkthrough-after.png')
  const recordPath = join(opts.outDir, 'runtime-proof.json')

  const consoleErrors: BrowserConsoleError[] = []
  const failedRequests: BrowserFailedRequest[] = []
  const receipts: BrowserStepReceipt[] = []
  let finalUrl: string | null = null
  let title: string | null = null
  let bodyText = ''
  let screenshotAfter: string | null = null
  let channel = 'unknown'
  let detail: string | undefined

  const launched = await launchChromium()
  const browser = launched.browser
  channel = launched.channel
  let page: PageLike | null = null
  const write = (launchOk: boolean, extra: Partial<BrowserWalkthroughRecord> = {}): BrowserWalkthroughRecord => {
    const record: BrowserWalkthroughRecord = {
      kind: 'browser-walkthrough',
      tool: 'playwright-chromium',
      url: opts.url,
      finalUrl,
      title,
      launchOk,
      screenshot: screenshotAfter,
      screenshotBefore: existsSync(beforePath) ? beforePath : null,
      checkedAt: new Date().toISOString(),
      consoleErrors,
      failedRequests,
      steps: receipts,
      expectText: opts.expectText ?? null,
      expectTextFound: null,
      bodyText,
      detail: detail ?? (extra.detail as string | undefined),
      ...extra,
    }
    writeFileSync(recordPath, JSON.stringify(record, null, 2), 'utf-8')
    return record
  }

  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
    page = await context.newPage()
    page.on('console', (msg: { type: () => string; text: () => string }) => {
      if (msg.type() === 'error' && consoleErrors.length < MAX_CONSOLE_ERRORS) {
        consoleErrors.push({ type: msg.type(), text: msg.text().slice(0, 500) })
      }
    })
    page.on('requestfailed', (req: { url: () => string; method: () => string; failure: () => { errorText?: string } | null }) => {
      if (failedRequests.length < MAX_FAILED_REQUESTS) {
        failedRequests.push({
          url: req.url(),
          method: req.method(),
          failure: req.failure()?.errorText ?? 'request failed',
        })
      }
    })
    page.on('response', (res: { url: () => string; status: () => number; request: () => { method: () => string } }) => {
      if (res.status() >= 400 && failedRequests.length < MAX_FAILED_REQUESTS) {
        failedRequests.push({ url: res.url(), method: res.request().method(), status: res.status() })
      }
    })

    await page.goto(opts.url, { waitUntil: 'domcontentloaded', timeout: timeoutMs })
    finalUrl = page.url()
    title = await page.title()
    await page.screenshot({ path: beforePath, fullPage: false })

    let stepFailed = false
    for (const step of steps) {
      const receipt: BrowserStepReceipt = {
        action: step.action,
        target: step.action === 'wait' ? String(step.ms) : step.selector,
        ok: true,
      }
      try {
        if (step.action === 'click') await page.click(step.selector!, { timeout: stepTimeoutMs })
        else if (step.action === 'fill') await page.fill(step.selector!, step.value!, { timeout: stepTimeoutMs })
        else await page.waitForTimeout(step.ms!)
      } catch (e) {
        receipt.ok = false
        receipt.error = e instanceof Error ? e.message.slice(0, 300) : String(e).slice(0, 300)
        stepFailed = true
      }
      receipts.push(receipt)
      if (stepFailed) break
    }

    await page.waitForTimeout(waitMs)
    screenshotAfter = afterPath
    await page.screenshot({ path: afterPath, fullPage: false })
    bodyText = String((await page.evaluate('document.body ? document.body.innerText : ""')) ?? '').slice(0, 2000)
    const html = await page.content()
    const expectTextFound = opts.expectText ? bodyText.includes(opts.expectText) || html.includes(opts.expectText) : null
    const launchOk = !stepFailed && (expectTextFound !== false)
    detail = `通道 ${channel}；步骤 ${receipts.filter((r) => r.ok).length}/${receipts.length}；控制台错误 ${consoleErrors.length}；失败请求 ${failedRequests.length}${opts.expectText ? `；expectText ${expectTextFound ? '命中' : '未命中'}` : ''}`
    const record = write(launchOk, { expectTextFound, detail })
    if (!launchOk) {
      const reason = stepFailed ? '走查步骤失败' : 'expectText 未命中'
      throw new RuntimeVerifyError('VERIFY_FAILED', `${reason}：${recordPath}`)
    }
    return record
  } catch (e) {
    if (e instanceof RuntimeVerifyError) throw e
    detail = `走查中断：${e instanceof Error ? e.message : String(e)}`
    write(false, { detail })
    throw new RuntimeVerifyError('VERIFY_FAILED', `${detail}；记录：${recordPath}`)
  } finally {
    try {
      await browser.close()
    } catch {
      /* 关闭失败不掩盖主错误 */
    }
  }
}
