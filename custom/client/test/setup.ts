import { afterAll, vi } from 'vitest'
import { rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// 派单台账默认落 ~/.hermes-web-ui（真实数据）。测试未显式指定台账路径时改落一次性临时
// 文件，避免用例把派发结果写进真实台账（2026-11-24 实录：真实台账 3485 行里 3034 行是
// 测试写入的 /w/anywhere）。显式设置了 HERMES_WEB_UI_HOME 的用例沿用其隔离目录。
// 守门：custom/server/__tests__/zcode-engine-controller.test.ts「测试隔离」三例。第二道防线在
// dispatch-ledger.ts 的 dispatchLedgerPath（vitest 进程自判），不依赖本设置文件是否被加载。
if (!process.env.GOVERNANCE_DISPATCH_LEDGER?.trim() && !process.env.HERMES_WEB_UI_HOME?.trim()) {
  // 只给路径、不预建目录：写入口追加前自己建父目录（dispatch-ledger.ts），所以从不写台账的
  // 测试文件不留任何东西。根测试项目里每个测试文件各起一个进程、各执行一遍本文件；此前每个
  // 进程都建一个临时目录且从不清理（2026-11-30 实录：系统临时目录累积 70,474 个）。进程结束
  // 时不走正常退出、退出钩子不触发（同日实测），所以清理点只能是本测试文件的 afterAll。
  const ledgerDir = join(tmpdir(), `aistudio-vitest-ledger-${process.pid}`)
  process.env.GOVERNANCE_DISPATCH_LEDGER = join(ledgerDir, 'dispatch-ledger.jsonl')
  afterAll(() => rmSync(ledgerDir, { recursive: true, force: true }))
}

// 知识图谱桥子进程的熔断放宽到 60 秒。生产缺省 8 秒只兜桥挂死，满载宿主上 Python 起得慢会被误杀，
// 同步降级返回，用例拿到空结果而红（2026-12-06 v1.0.27 全量回归实录：merge-review-closure 一例）。
// 此前七个用桥的测试文件只有一个自己放宽，所以放在这里统一给。要验证缺省 8 秒的用例自己 delete
// （kg-quality-gate「桥子进程熔断」）。守门：merge-review-closure.test.ts「桥熔断放宽」。
if (!process.env.KG_BRIDGE_TIMEOUT_MS?.trim()) {
  process.env.KG_BRIDGE_TIMEOUT_MS = '60000'
}

// jsdom does not provide ResizeObserver. Components using chart/terminal sizing
// need the observer shape but not real layout measurements in unit tests.
if (!(globalThis as any).ResizeObserver) {
  vi.stubGlobal('ResizeObserver', class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  })
}

// Some upstream composables read localStorage at module evaluation time.
// Ensure a writable in-memory storage exists for all jsdom tests.
if (!(globalThis as any).localStorage) {
  const store = new Map<string, string>()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    writable: true,
    value: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, String(value)) },
      removeItem: (key: string) => { store.delete(key) },
      clear: () => { store.clear() },
    },
  })
}

// jsdom does not implement matchMedia, used by theme composables.
if (typeof window !== 'undefined' && !(window as any).matchMedia) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  })
}

// jsdom has no real layout scrolling; components only need the method shape.
if (typeof Element !== 'undefined' && !(Element.prototype as any).scrollIntoView) {
  Object.defineProperty(Element.prototype, 'scrollIntoView', {
    configurable: true,
    writable: true,
    value: vi.fn(),
  })
}

// Most overlay component tests assert rendered structure, not translation plumbing.
// Provide a lightweight i18n mock for tests that mount components using useI18n
// without installing the i18n plugin.
vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<any>('vue-i18n')
  return {
    ...actual,
    useI18n: () => ({
      t: (key: string, args?: Record<string, unknown>) => {
        if (args?.count !== undefined) return String(args.count)
        if (args?.n !== undefined) return String(args.n)
        return key
      },
    }),
  }
})
