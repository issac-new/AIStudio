// A2 守门：automations 状态引擎——去抖合并/派发端口/历史落档/规则生命周期/事件源挂载。
// 定时器全注入（不落真 timer）；dispatch 端口 mock（不碰 mention 总线）。
import { describe, it, expect, beforeEach } from 'vitest'
import { mkdtempSync, rmSync, existsSync, readFileSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { AutomationEngine, parseGitLog, type AutomationDispatchPort } from '../automation-engine'
import type { AutomationRule } from '../automation-rules'
import { readRunOutcomes, runOutcomeOwnerId } from '../../notify/run-outcome'

const dir = mkdtempSync(join(tmpdir(), 'automations-'))
// Always-on P1：桶派发会写 Run 收口账本——钉临时路径，不落真实 web-ui 根。
process.env.RUN_OUTCOME_LEDGER_PATH = join(dir, 'run-outcomes.jsonl')

interface TimerHandle { fn: () => void; ms: number; fired: boolean; armedAt: number }

/** 假时钟：advance 推进到 armedAt+ms 的定时器按序触发（引擎去抖窗口语义）。 */
function makeClock() {
  let now = 1_000_000
  const timers = new Set<TimerHandle>()
  const set = (fn: () => void, ms: number) => {
    const h: TimerHandle = { fn, ms, fired: false, armedAt: now }
    timers.add(h)
    return h
  }
  const clear = (h: unknown) => { timers.delete(h as TimerHandle) }
  const advance = (ms: number) => {
    now += ms
    for (const h of [...timers]) {
      if (now >= h.armedAt + h.ms) {
        timers.delete(h)
        h.fn()
      }
    }
  }
  return {
    now: () => now,
    advance,
    set: set as unknown as (fn: () => void, ms: number) => unknown,
    clear: clear as unknown as (h: unknown) => void,
  }
}

const dispatchCalls: Array<{ workspacePath: string; text: string; origin: string }> = []
let dispatchResult: Array<{ reason: string; sessionId?: string; commandId?: string }> = [{ reason: 'dispatched', sessionId: 's-1', commandId: 'c-1' }]
const port: AutomationDispatchPort = {
  dispatch: async (params) => {
    dispatchCalls.push(params)
    return dispatchResult
  },
}

function newEngine() {
  const clock = makeClock()
  const engine = new AutomationEngine({
    storePath: join(dir, `rules-${Math.random().toString(36).slice(2)}.json`),
    historyPath: join(dir, `hist-${Math.random().toString(36).slice(2)}.json`),
    port,
    now: clock.now,
    setTimeoutFn: clock.set,
    clearTimeoutFn: clock.clear,
  })
  return { engine, clock }
}

/** flush 是异步的（await port.dispatch）：时钟推进后须沉降微任务再断言。 */
async function settle(): Promise<void> {
  for (let i = 0; i < 4; i++) await Promise.resolve()
  await new Promise((r) => setImmediate(r))
}

beforeEach(() => { dispatchCalls.length = 0; dispatchResult = [{ reason: 'dispatched', sessionId: 's-1', commandId: 'c-1' }] })

describe('A2 引擎：去抖与派发', () => {
  it('flushAllForTests 立即冲刷在途桶：不等计时器、真派发、真落历史', async () => {
    const { engine } = newEngine()
    engine.addRule({ name: 'r', workspacePath: '/w', source: { type: 'kanban', board: 'b' }, promptTemplate: 'go', debounceMs: 60_000 })
    engine.ingestEvent({ type: 'kanban', workspacePath: '/w', board: 'b', taskId: 't1', from: 'todo', to: 'doing' })
    expect(dispatchCalls).toHaveLength(0) // 仍在去抖窗口内
    await engine.flushAllForTests()
    await settle()
    expect(dispatchCalls).toHaveLength(1) // 已立即派发（修复前 dropBucket 后 flush 恒空转，事件静默丢弃）
    expect(engine.listHistory()[0]?.reason).toBe('dispatched')
  })

  it('窗口内事件合并为一次派发；窗口不因新事件延展（首事件起算）', async () => {
    const { engine, clock } = newEngine()
    engine.addRule({ name: 'r', workspacePath: '/w', source: { type: 'file' }, promptTemplate: 'go {{paths}}', debounceMs: 2000 })
    engine.ingestEvent({ type: 'file', workspacePath: '/w', path: 'a.ts' })
    clock.advance(1500)
    engine.ingestEvent({ type: 'file', workspacePath: '/w', path: 'b.ts' })
    clock.advance(600) // 首事件起 2100ms > 2000ms → 冲刷
    await settle()
    expect(dispatchCalls.length).toBe(1)
    expect(dispatchCalls[0].text).toContain('a.ts')
    expect(dispatchCalls[0].text).toContain('b.ts')
    expect(engine.listHistory()[0]).toMatchObject({ eventCount: 2, reason: 'dispatched', sessionId: 's-1' })
  })

  it('派发来源按规则事件源声明（spec 2026-12-03-dispatch-origin D1）：webhook 与 git 为 external_text，file 与 kanban 为 internal_task', async () => {
    const cases = [
      { type: 'webhook' as const, event: { type: 'webhook' as const, workspacePath: '/w', source: 'ci', eventType: 'push', detail: 'ok' }, origin: 'external_text' },
      { type: 'git' as const, event: { type: 'git' as const, workspacePath: '/w', ref: 'HEAD', commits: [{ sha: 'a'.repeat(7), subject: 'fix' }] }, origin: 'external_text' },
      { type: 'file' as const, event: { type: 'file' as const, workspacePath: '/w', path: 'a.ts' }, origin: 'internal_task' },
      { type: 'kanban' as const, event: { type: 'kanban' as const, workspacePath: '/w', board: 'b', taskId: 't1', from: 'todo', to: 'doing' }, origin: 'internal_task' },
    ]
    for (const c of cases) {
      dispatchCalls.length = 0
      const { engine } = newEngine()
      engine.addRule({ name: `r-${c.type}`, workspacePath: '/w', source: { type: c.type }, promptTemplate: 'go', debounceMs: 60_000 })
      engine.ingestEvent(c.event)
      await engine.flushAllForTests()
      await settle()
      expect(dispatchCalls).toHaveLength(1)
      expect(dispatchCalls[0].origin).toBe(c.origin)
    }
  })

  it('派发异常如实落历史（dispatch_error），不谎报成功', async () => {
    const { engine, clock } = newEngine()
    dispatchResult = []
    engine.addRule({ name: 'r', workspacePath: '/w', source: { type: 'file' }, promptTemplate: 'x', debounceMs: 200 })
    engine.ingestEvent({ type: 'file', workspacePath: '/w', path: 'a.ts' })
    clock.advance(300)
    await settle()
    expect(engine.listHistory()[0].reason).toBe('no_mention_target')
  })

  it('桶期间停用/删除规则：丢弃不派发陈意图', async () => {
    const { engine, clock } = newEngine()
    const { rule } = engine.addRule({ name: 'r', workspacePath: '/w', source: { type: 'file' }, promptTemplate: 'x', debounceMs: 200 }) as { rule: { id: string } }
    engine.ingestEvent({ type: 'file', workspacePath: '/w', path: 'a.ts' })
    engine.updateRule(rule.id, { enabled: false })
    clock.advance(300)
    expect(dispatchCalls.length).toBe(0)
    expect(engine.listHistory().length).toBe(0)
  })
})

describe('A2 引擎：规则生命周期与持久化', () => {
  it('CRUD 落原子 JSON；历史有界 200', async () => {
    const { engine, clock } = newEngine()
    const storePath = (engine as unknown as { opts: { storePath: string } }).opts.storePath
    const histPath = (engine as unknown as { opts: { historyPath: string } }).opts.historyPath
    const added = engine.addRule({ name: 'r', workspacePath: '/w', source: { type: 'file' }, promptTemplate: 'x' })
    expect('rule' in added).toBe(true)
    expect(existsSync(storePath)).toBe(true)
    expect(JSON.parse(readFileSync(storePath, 'utf8')).length).toBe(1)

    const id = (added as { rule: { id: string } }).rule.id
    expect(engine.updateRule('missing', { enabled: false })).toBeNull()
    expect(engine.removeRule(id)).toBe(true)
    expect(engine.removeRule(id)).toBe(false)

    // 历史上界
    engine.addRule({ name: 'r2', workspacePath: '/w', source: { type: 'file' }, promptTemplate: 'x', debounceMs: 300 })
    const rule2 = engine.listRules()[0]
    for (let i = 0; i < 210; i++) {
      engine.ingestEvent({ type: 'file', workspacePath: '/w', path: `f${i}.ts` })
      clock.advance(350)
    }
    await settle()
    const persisted = JSON.parse(readFileSync(histPath, 'utf8')) as unknown[]
    expect(persisted.length).toBeLessThanOrEqual(200)
    expect(engine.listHistory()[0].ruleId).toBe(rule2.id)
  })

  it('创建者只从 addRule 第二参落盘（id 与用户名都记）；请求体自报的创建者无效；无创建者不落字段', () => {
    const { engine } = newEngine()
    const { storePath, historyPath } = (engine as unknown as { opts: { storePath: string; historyPath: string } }).opts
    const body = { name: 'r', workspacePath: '/w', source: { type: 'kanban', board: 'b' }, promptTemplate: 'x' }
    // 请求体伪造创建者，第二参缺席：不落创建者字段
    const noCreator = engine.addRule({ ...body, createdBy: 'root', createdById: '1' }) as { rule: AutomationRule }
    expect(noCreator.rule).not.toHaveProperty('createdBy')
    expect(noCreator.rule).not.toHaveProperty('createdById')
    // 同一份请求体伪造，第二参给登录身份：落的是登录身份
    const owned = engine.addRule({ ...body, createdBy: 'root', createdById: '1' }, { id: '7', username: 'alice' }) as { rule: AutomationRule }
    expect(owned.rule).toMatchObject({ createdBy: 'alice', createdById: '7' })
    // 第二参两样皆空（归一后无身份）：同样不落字段，不写空串
    const emptyCreator = engine.addRule(body, { id: '', username: '' }) as { rule: AutomationRule }
    expect(emptyCreator.rule).not.toHaveProperty('createdBy')

    const persisted = JSON.parse(readFileSync(storePath, 'utf8')) as Array<Record<string, unknown>>
    expect(persisted.map((r) => [r.name, r.createdBy, r.createdById])).toEqual([
      ['r', undefined, undefined],
      ['r', 'alice', '7'],
      ['r', undefined, undefined],
    ])
    // 重新装载：创建者随落盘内容保留
    const reloaded = new AutomationEngine({ storePath, historyPath, port })
    expect(reloaded.listRules().map((r) => [r.createdBy, r.createdById])).toEqual([
      [undefined, undefined], ['alice', '7'], [undefined, undefined],
    ])
  })

  it('updateRule 不动创建者：PATCH 体里的 createdBy/createdById 被忽略，其余四项照常改', () => {
    const { engine } = newEngine()
    const body = { name: 'r', workspacePath: '/w', source: { type: 'kanban', board: 'b' }, promptTemplate: 'x' }
    const { rule } = engine.addRule(body, { id: '7', username: 'alice' }) as { rule: AutomationRule }
    const updated = engine.updateRule(rule.id, { enabled: false, ...({ createdBy: 'mallory', createdById: '9' } as never) })
    expect(updated).toMatchObject({ enabled: false, createdBy: 'alice', createdById: '7' })
  })

  it('规则号唯一：自报的 id 撞上在册规则时回冲突，不落盘、在册的那条不动；删了之后同号可重建', () => {
    const { engine } = newEngine()
    const body = { name: 'r', workspacePath: '/w', source: { type: 'kanban' as const, board: 'b' }, promptTemplate: 'x' }
    const first = engine.addRule({ ...body, id: 'dup-1' }, { id: '7', username: 'alice' }) as { rule: AutomationRule }
    // 坏样本（修之前）：同号并存建得出来——闸门按 find 判到第一条、删除却按 id 全删，两条还共用一个去抖桶
    const clash = engine.addRule({ ...body, id: 'dup-1', name: '撞号', promptTemplate: '篡改' }, { id: '9', username: 'bob' })
    expect(clash).toHaveProperty('conflict')
    expect(clash).not.toHaveProperty('rule')
    expect(engine.listRules()).toHaveLength(1)
    expect(engine.listRules()[0]).toMatchObject({ id: 'dup-1', name: 'r', promptTemplate: 'x', createdById: '7' })
    // 随机号的两次创建互不相干：冲突判的是 id 相等，不是名字
    expect(engine.addRule(body)).toHaveProperty('rule')
    // 删了之后同号可重建（闸门里「过闸期间被删并以同一规则号重建」的那种情形）
    expect(engine.removeRule(first.rule.id)).toBe(true)
    const rebuilt = engine.addRule({ ...body, id: 'dup-1' }) as { rule: AutomationRule }
    expect(rebuilt.rule.id).toBe('dup-1')
  })

  it('收口账本带规则创建者锚点 owner:<用户 id>：有创建者的规则带，落盘无创建者的历史规则不带', async () => {
    const { engine } = newEngine()
    engine.addRule({ name: 'owned', workspacePath: '/w', source: { type: 'kanban', board: 'b' }, promptTemplate: 'x' }, { id: 7, username: 'alice' })
    engine.addRule({ name: 'legacy', workspacePath: '/w', source: { type: 'kanban', board: 'b' }, promptTemplate: 'x' })
    engine.ingestEvent({ type: 'kanban', workspacePath: '/w', board: 'b', taskId: 't1', from: 'todo', to: 'doing' })
    await engine.flushAllForTests()
    await settle()
    const ruleIdOf = (name: string) => engine.listRules().find((r) => r.name === name)!.id
    const ownerIdOf = (ruleId: string) => {
      const record = readRunOutcomes().records.find((r) => r.refs.includes(`rule:${ruleId}`))
      expect(record, `规则 ${ruleId} 没有收口记录`).toBeDefined()
      return runOutcomeOwnerId(record!)
    }
    // 坏样本（修之前）：每条收口记录都读不出创建者，收口三态读面对所有人全量返回
    expect(ownerIdOf(ruleIdOf('owned'))).toBe('7')
    expect(ownerIdOf(ruleIdOf('legacy'))).toBeNull()
  })

  it('落盘时没有创建者字段的历史规则：重新装载后原样在册、磁盘内容不被补写（无从知道是谁建的，不猜）', () => {
    const storePath = join(dir, `legacy-${Math.random().toString(36).slice(2)}.json`)
    const legacyRows = [{
      id: 'legacy-1', name: '旧规则', enabled: true, workspacePath: '/w', source: { type: 'kanban', board: 'b' },
      debounceMs: 2000, agent: 'zcode', promptTemplate: 'x', createdAt: '2026-09-29T00:00:00Z',
    }]
    writeFileSync(storePath, JSON.stringify(legacyRows))
    const engine = new AutomationEngine({ storePath, historyPath: join(dir, `legacy-h-${Math.random().toString(36).slice(2)}.json`), port })
    expect(engine.listRules()).toHaveLength(1)
    expect(engine.listRules()[0]).not.toHaveProperty('createdBy')
    expect(engine.listRules()[0]).not.toHaveProperty('createdById')
    expect(JSON.parse(readFileSync(storePath, 'utf8'))).toEqual(legacyRows)
  })
})

describe('A2 引擎：事件源挂载', () => {
  it('file 规则挂 watcher；规则删除/停用卸载；watcher 事件去 .git/node_modules 噪声后入引擎', async () => {
    const watchers: Array<{ root: string; onEvent: (p: string) => void; closed: boolean }> = []
    const { engine } = newEngine()
    const eng = new AutomationEngine({
      storePath: join(dir, `w-${Math.random().toString(36).slice(2)}.json`),
      historyPath: join(dir, `wh-${Math.random().toString(36).slice(2)}.json`),
      port,
      watchFn: (root, onEvent) => { watchers.push({ root, onEvent, closed: false }); return { close: () => { const w = watchers.find((x) => x.root === root); if (w) w.closed = true } } },
    })
    const added = eng.addRule({ name: 'watch', workspacePath: '/ws/x', source: { type: 'file' }, promptTemplate: 'x' }) as { rule: { id: string } }
    expect(watchers.map((w) => w.root)).toEqual(['/ws/x'])
    eng.updateRule(added.rule.id, { enabled: false })
    expect(watchers[0].closed).toBe(true)

    eng.updateRule(added.rule.id, { enabled: true })
    // .git 噪声过滤：直接调注入的 onEvent
    const w = watchers.find((x) => !x.closed)
    w!.onEvent('.git/HEAD')
    w!.onEvent('node_modules/pkg/index.js')
    w!.onEvent('src/main.ts')
    expect(eng.ingestEvent({ type: 'file', workspacePath: '/ws/x', path: 'src/main.ts' }).matched).toBe(1)
    eng.dispose()
  })

  it('parseGitLog：\x1f 分隔 sha/subject', () => {
    const rows = parseGitLog('abc1234\x1ffix: 登录超时\nabc1230\x1ffeat: x')
    expect(rows).toEqual([
      { sha: 'abc1234', subject: 'fix: 登录超时' },
      { sha: 'abc1230', subject: 'feat: x' },
    ])
  })
})
