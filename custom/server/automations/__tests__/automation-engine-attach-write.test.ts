// 守门：自动化引擎的附属写隔离与收口记账的如实性（2026-12-27 吸收 L063）。
// 坏样本一：派发结论已判出后，历史落盘或收口记账写盘失败，异常穿出计时器回调成为
// 未处理的 Promise 拒绝（Node 15 起默认直接终止进程），或把成功的派发改记成 dispatch_error。
// 坏样本二：派发端口回了「被拒绝」「目标不可用」这类没送达的结果码，收口账本仍记成已交付。
// 坏样本三：简报渲染抛错（事件体缺字段）发生在异常边界之外，这一桶既没派发也没留痕。
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { recordRunOutcome } from '../../notify/run-outcome'
import { AutomationEngine, type AutomationDispatchPort } from '../automation-engine'

// 收口记账当前内部已是 fail-soft（写失败返回 problems 不抛）；这里包一层可注入抛错的桩，
// 证明引擎侧的隔离边界独立存在：账本实现哪天不再吞异常，派发结论也不会被改写。
// vi.mock 被提升到导入之前，引擎模块拿到的就是这个包过一层的记账函数。
vi.mock('../../notify/run-outcome', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../../notify/run-outcome')>()
  return { ...mod, recordRunOutcome: vi.fn(mod.recordRunOutcome) }
})

let dir = ''
const savedLedger = process.env.RUN_OUTCOME_LEDGER_PATH
const dispatchCalls: string[] = []
// 端口回报的结果码可在用例里改（默认是真实端口的成功码 queued）
let outcome: { reason: string; sessionId?: string; commandId?: string } = { reason: 'queued', sessionId: 's-1', commandId: 'c-1' }
const port: AutomationDispatchPort = {
  dispatch: async (params) => {
    dispatchCalls.push(params.text)
    return [outcome]
  },
}

/** 读本用例的收口账本（真实 recordRunOutcome 写的 jsonl）。 */
function ledger(): Array<{ outcome: string; reasonCode: string; audience: string; refs: string[] }> {
  try {
    return readFileSync(join(dir, 'run-outcomes.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
  } catch {
    return []
  }
}

function makeClock() {
  let now = 1_000_000
  const timers = new Set<() => void>()
  return {
    now: () => now,
    set: (fn: () => void) => { timers.add(fn); return fn },
    clear: (h: unknown) => { timers.delete(h as () => void) },
    fire: () => { for (const fn of [...timers]) { timers.delete(fn); fn() } },
  }
}

async function settle(): Promise<void> {
  for (let i = 0; i < 8; i++) await Promise.resolve()
  await new Promise((r) => setImmediate(r))
}

beforeEach(() => {
  dispatchCalls.length = 0
  outcome = { reason: 'queued', sessionId: 's-1', commandId: 'c-1' }
  dir = mkdtempSync(join(tmpdir(), 'automation-attach-'))
})
afterEach(() => {
  if (savedLedger === undefined) delete process.env.RUN_OUTCOME_LEDGER_PATH
  else process.env.RUN_OUTCOME_LEDGER_PATH = savedLedger
  rmSync(dir, { recursive: true, force: true })
})

function newEngine(historyPath: string) {
  process.env.RUN_OUTCOME_LEDGER_PATH = join(dir, 'run-outcomes.jsonl')
  const clock = makeClock()
  const engine = new AutomationEngine({
    storePath: join(dir, 'rules.json'),
    historyPath,
    port,
    now: clock.now,
    setTimeoutFn: clock.set as never,
    clearTimeoutFn: clock.clear as never,
  })
  engine.addRule({ name: 'r', workspacePath: '/w', source: { type: 'file' }, promptTemplate: 'go', debounceMs: 1000 })
  return { engine, clock }
}

describe('自动化引擎：附属写隔离', () => {
  it('历史落盘失败：不产生未处理的 Promise 拒绝，派发结论不被改写，内存历史保留', async () => {
    const unhandled: unknown[] = []
    const onUnhandled = (reason: unknown) => { unhandled.push(reason) }
    process.on('unhandledRejection', onUnhandled)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      // 历史文件的父路径是个普通文件：mkdir 必然失败
      const blocker = join(dir, 'blocker')
      writeFileSync(blocker, 'not a directory')
      const { engine, clock } = newEngine(join(blocker, 'history.json'))
      engine.ingestEvent({ type: 'file', workspacePath: '/w', path: 'a.ts' })
      clock.fire()
      await settle()

      expect(dispatchCalls).toHaveLength(1)             // 派发主流程照常完成
      expect(engine.listHistory()[0]).toMatchObject({ reason: 'queued', sessionId: 's-1' }) // 结论不被附属写改写
      expect(warn.mock.calls.some((c) => String(c[0]).includes('历史落盘失败'))).toBe(true)
      expect(unhandled).toEqual([])                      // 没有未处理的拒绝
    } finally {
      process.off('unhandledRejection', onUnhandled)
      warn.mockRestore()
    }
  })

  it('收口记账抛错：派发成功的结论仍是 dispatched，不被改记成 dispatch_error', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const { engine, clock } = newEngine(join(dir, 'history.json'))
      vi.mocked(recordRunOutcome).mockImplementationOnce(((() => { throw new Error('ENOSPC: no space left on device') }) as never))
      engine.ingestEvent({ type: 'file', workspacePath: '/w', path: 'a.ts' })
      clock.fire()
      await settle()

      expect(dispatchCalls).toHaveLength(1)
      expect(engine.listHistory()[0]).toMatchObject({ reason: 'queued', sessionId: 's-1' })
      expect(warn.mock.calls.some((c) => String(c[0]).includes('收口记账') && String(c[0]).includes('ENOSPC'))).toBe(true)
    } finally {
      warn.mockRestore()
      vi.mocked(recordRunOutcome).mockClear()
    }
  })

  it('计时器回调兜底：主流程之外抛错也不成为未处理的拒绝（与附属写隔离互为独立两层）', async () => {
    const unhandled: unknown[] = []
    const onUnhandled = (reason: unknown) => { unhandled.push(reason) }
    process.on('unhandledRejection', onUnhandled)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      process.env.RUN_OUTCOME_LEDGER_PATH = join(dir, 'run-outcomes.jsonl')
      const clock = makeClock()
      // 时钟第二次调用（冲刷时取历史时间戳）抛错：异常发生在派发与附属写之外，只能靠计时器回调接住
      let calls = 0
      const engine = new AutomationEngine({
        storePath: join(dir, 'rules.json'),
        historyPath: join(dir, 'history.json'),
        port,
        now: () => { calls += 1; if (calls > 1) throw new Error('clock exploded'); return 1_000_000 },
        setTimeoutFn: clock.set as never,
        clearTimeoutFn: clock.clear as never,
      })
      engine.addRule({ name: 'r', workspacePath: '/w', source: { type: 'file' }, promptTemplate: 'go', debounceMs: 1000 })
      engine.ingestEvent({ type: 'file', workspacePath: '/w', path: 'a.ts' })
      clock.fire()
      await settle()

      expect(unhandled).toEqual([])
      expect(warn.mock.calls.some((c) => String(c[0]).includes('冲刷异常') && String(c[0]).includes('clock exploded'))).toBe(true)
    } finally {
      process.off('unhandledRejection', onUnhandled)
      warn.mockRestore()
    }
  })

  it('端口回了没送达的结果码：历史记该结果码，收口账本不记已交付——记未送达并带上结果码', async () => {
    outcome = { reason: 'command_rejected' }
    const { engine, clock } = newEngine(join(dir, 'history.json'))
    engine.ingestEvent({ type: 'file', workspacePath: '/w', path: 'a.ts' })
    clock.fire()
    await settle()

    expect(engine.listHistory()[0]).toMatchObject({ reason: 'command_rejected' })
    expect(ledger()).toHaveLength(1)
    expect(ledger()[0]).toMatchObject({ outcome: 'silence', reasonCode: 'error', audience: 'agent' })
    expect(ledger()[0].refs).toContain('outcome:command_rejected')
  })

  it('端口回了已送达的结果码（queued、coalesced、deferred）：收口账本记已交付', async () => {
    process.env.RUN_OUTCOME_LEDGER_PATH = join(dir, 'run-outcomes.jsonl')
    for (const reason of ['queued', 'coalesced', 'deferred']) {
      outcome = { reason }
      const clock = makeClock()
      // 规则库每个结果码各用一份：同一个库会被前一个引擎写进规则，后建的引擎读出来就多派一次
      const engine = new AutomationEngine({
        storePath: join(dir, `rules-${reason}.json`), historyPath: join(dir, `history-${reason}.json`), port,
        now: clock.now, setTimeoutFn: clock.set as never, clearTimeoutFn: clock.clear as never,
      })
      engine.addRule({ name: `r-${reason}`, workspacePath: '/w', source: { type: 'file' }, promptTemplate: 'go', debounceMs: 1000 })
      engine.ingestEvent({ type: 'file', workspacePath: '/w', path: `${reason}.ts` })
      clock.fire()
      await settle()
    }
    expect(ledger().map((r) => `${r.outcome}/${r.reasonCode}`)).toEqual(['outbox/delivered', 'outbox/delivered', 'outbox/delivered'])
  })

  it('简报渲染抛错：按派发异常收口（有历史、有记账），不调用端口，也不成为未处理的拒绝', async () => {
    const unhandled: unknown[] = []
    const onUnhandled = (reason: unknown) => { unhandled.push(reason) }
    process.on('unhandledRejection', onUnhandled)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      process.env.RUN_OUTCOME_LEDGER_PATH = join(dir, 'run-outcomes.jsonl')
      const clock = makeClock()
      const engine = new AutomationEngine({
        storePath: join(dir, 'rules-git.json'), historyPath: join(dir, 'history-git.json'), port,
        now: clock.now, setTimeoutFn: clock.set as never, clearTimeoutFn: clock.clear as never,
      })
      engine.addRule({ name: 'g', workspacePath: '/w', source: { type: 'git' }, promptTemplate: 'go', debounceMs: 1000 })
      // 缺 commits 的 git 事件：规则照常匹配挂桶，渲染读提交列表时抛错
      engine.ingestEvent({ type: 'git', workspacePath: '/w', ref: 'refs/heads/main' } as never)
      clock.fire()
      await settle()

      expect(dispatchCalls).toHaveLength(0)
      expect(engine.listHistory()).toHaveLength(1)
      expect(engine.listHistory()[0]).toMatchObject({ ruleName: 'g', reason: 'dispatch_error' })
      expect(ledger()).toHaveLength(1)
      expect(ledger()[0]).toMatchObject({ outcome: 'silence', reasonCode: 'error' })
      expect(unhandled).toEqual([])
    } finally {
      process.off('unhandledRejection', onUnhandled)
      warn.mockRestore()
    }
  })

  it('对照：附属写正常时行为与此前一致（历史落盘成功，无告警）', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const { engine, clock } = newEngine(join(dir, 'history.json'))
      engine.ingestEvent({ type: 'file', workspacePath: '/w', path: 'a.ts' })
      clock.fire()
      await settle()
      expect(engine.listHistory()[0]).toMatchObject({ reason: 'queued' })
      expect(warn.mock.calls.filter((c) => String(c[0]).includes('[automation-engine]'))).toEqual([])
    } finally {
      warn.mockRestore()
    }
  })
})
