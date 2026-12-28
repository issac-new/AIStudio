// Run 收口三态守门（Always-on Agents 吸收 P1）：分类矩阵/校验/JSONL 环形/统计/REST。
// 读面的调用方过滤（2026-12-28，规格 2026-12-27-l063-pending-absorb-landing）：自动化引擎写收口时带
// owner:<规则创建者 id>，普通登录用户只看到自己的与不带锚点的记录；启用鉴权却没有登录身份 401。
// 鉴权开关桩成可切换（auth-required 经 isAuthEnabled 问）；登录身份由测试中间件按请求头挂到 ctx.state。
import { describe, it, expect, beforeEach, afterEach, beforeAll, afterAll, vi } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import {
  classifyGovernanceRound, readRunOutcomes, recordRunOutcome, runOutcomeLedgerPath, runOutcomeOwnerId, runOutcomeStats,
  visibleRunOutcomes,
} from '../run-outcome'

const access = vi.hoisted(() => ({ authEnabled: false }))
// engine-controller 体量大且带副作用：这里只需要它的鉴权开关。
vi.mock('../../zcode/engine-controller', () => ({ isAuthEnabled: vi.fn(async () => access.authEnabled) }))

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'run-outcome-'))
  process.env.RUN_OUTCOME_LEDGER_PATH = join(dir, 'run-outcomes.jsonl')
})
afterEach(() => {
  delete process.env.RUN_OUTCOME_LEDGER_PATH
  rmSync(dir, { recursive: true, force: true })
})

describe('治理裁决 → 收口三态分类（纯函数）', () => {
  const cases: Array<[Array<{ decision: string; reasonCode?: string }>, string, string]> = [
    [[{ decision: 'deliver', reasonCode: 'budget_ok' }], 'outbox', 'delivered'],
    [[{ decision: 'escalate', reasonCode: 'irreversible_hold' }], 'outbox', 'delivered'],
    [[{ decision: 'batch', reasonCode: 'batch_backlog' }], 'outbox', 'delivered'],
    [[{ decision: 'clarify', reasonCode: 'clarify_first' }], 'deferred', 'deferred-approval'],
    [[{ decision: 'hold', reasonCode: 'irreversible_hold' }], 'deferred', 'deferred-approval'],
    [[{ decision: 'defer', reasonCode: 'breakpoint_wait' }], 'deferred', 'deferred-window'],
    [[{ decision: 'defer', reasonCode: 'deferral_aging' }], 'deferred', 'deferred-window'],
    [[{ decision: 'suppress', reasonCode: 'quiet_hours' }], 'silence', 'quiet-hours'],
    [[{ decision: 'suppress', reasonCode: 'daily_budget' }], 'silence', 'budget-capped'],
    [[{ decision: 'suppress', reasonCode: 'hourly_budget' }], 'silence', 'budget-capped'],
    [[{ decision: 'suppress', reasonCode: 'cooldown' }], 'silence', 'cooldown'],
    [[{ decision: 'suppress', reasonCode: 'rejection_backoff' }], 'silence', 'cooldown'],
    [[{ decision: 'suppress', reasonCode: 'below_threshold' }], 'silence', 'below-threshold'],
    [[], 'silence', 'nothing-new'],
    [[{ decision: 'suppress', reasonCode: 'unknown_code' }], 'silence', 'below-threshold'],
  ]
  for (const [decisions, outcome, reason] of cases) {
    it(`${JSON.stringify(decisions)} → ${outcome}/${reason}`, () => {
      expect(classifyGovernanceRound(decisions)).toEqual({ outcome, reasonCode: reason })
    })
  }

  it('混合轮次优先级：任一 deliver 压过 defer/suppress', () => {
    expect(classifyGovernanceRound([
      { decision: 'suppress', reasonCode: 'cooldown' },
      { decision: 'deliver', reasonCode: 'budget_ok' },
    ])).toEqual({ outcome: 'outbox', reasonCode: 'delivered' })
  })

  it('全 suppress 取出现最多的原因', () => {
    expect(classifyGovernanceRound([
      { decision: 'suppress', reasonCode: 'quiet_hours' },
      { decision: 'suppress', reasonCode: 'quiet_hours' },
      { decision: 'suppress', reasonCode: 'below_threshold' },
    ])).toEqual({ outcome: 'silence', reasonCode: 'quiet-hours' })
  })
})

describe('记录校验与 JSONL 环形', () => {
  const valid = {
    runId: 'r1', runKind: 'kanban' as const, audience: 'human' as const,
    outcome: 'silence' as const, reasonCode: 'below-threshold' as const, refs: ['a'],
  }

  it('非法词表拒绝并给 problems（不抛）', () => {
    const bad = recordRunOutcome({ ...valid, runKind: 'nope' as never })
    expect(bad.recorded).toBe(false)
    expect(bad.problems.join()).toContain('runKind')
    const badReason = recordRunOutcome({ ...valid, reasonCode: 'made-up' as never })
    expect(badReason.recorded).toBe(false)
    expect(badReason.problems.join()).toContain('reasonCode')
    const badRefs = recordRunOutcome({ ...valid, refs: Array.from({ length: 21 }, (_, i) => `r${i}`) })
    expect(badRefs.recorded).toBe(false)
  })

  it('追加后可读回，坏行跳过并计数', () => {
    expect(recordRunOutcome(valid).recorded).toBe(true)
    expect(recordRunOutcome({ ...valid, runId: 'r2', outcome: 'outbox', reasonCode: 'delivered' }).recorded).toBe(true)
    writeFileSync(runOutcomeLedgerPath(), `${readFileSync(runOutcomeLedgerPath(), 'utf8')}{not json}\n`, 'utf8')
    const read = readRunOutcomes()
    expect(read.records.map((r) => r.runId)).toEqual(['r1', 'r2'])
    expect(read.badLines).toBe(1)
  })

  it('环形 2000 行：超限重写保留最近记录', () => {
    for (let i = 0; i < 2005; i += 1) recordRunOutcome({ ...valid, runId: `r${i}`, at: 1000 + i })
    const read = readRunOutcomes({ limit: 500 })
    expect(read.records.length).toBe(500)
    expect(read.records[read.records.length - 1].runId).toBe('r2004')
    const lines = readFileSync(runOutcomeLedgerPath(), 'utf8').split('\n').filter(Boolean)
    expect(lines.length).toBe(2000)
  })

  it('统计：沉默占比与原因分布；空账本 silenceShare=null', () => {
    expect(runOutcomeStats().silenceShare).toBeNull()
    recordRunOutcome(valid)
    recordRunOutcome({ ...valid, runId: 'r2', outcome: 'outbox', reasonCode: 'delivered' })
    recordRunOutcome({ ...valid, runId: 'r3', outcome: 'silence', reasonCode: 'quiet-hours' })
    const s = runOutcomeStats()
    expect(s.total).toBe(3)
    expect(s.byOutcome).toEqual({ silence: 2, outbox: 1 })
    expect(s.silenceShare).toBeCloseTo(2 / 3)
    expect(s.byReason['quiet-hours']).toBe(1)
  })
})

describe('Run 收口 REST', () => {
  let server: import('node:http').Server | undefined
  let base = ''
  beforeAll(async () => {
    const bodyParser = (await import('@koa/bodyparser')).default
    const Koa = (await import('koa')).default
    const { runOutcomeRouter } = await import('../run-outcome-controller')
    const app = new Koa()
    app.use(bodyParser())
    // 测试用登录中间件：请求头 x-test-user 是 JSON（上游 requireUserJwt 写入的 AuthenticatedUser 形态）
    app.use(async (ctx, next) => {
      const raw = ctx.get('x-test-user')
      if (raw) (ctx.state as Record<string, unknown>).user = JSON.parse(raw)
      await next()
    })
    app.use(runOutcomeRouter.routes())
    server = createServer(app.callback())
    await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r))
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/hermes/run-outcome`
  })
  afterAll(() => { server?.close() })

  const OUTCOME = { runKind: 'automation' as const, audience: 'agent' as const, outcome: 'outbox' as const, reasonCode: 'delivered' as const }
  /** 三条收口记录：alice 的规则、bob 的规则、一条不带创建者锚点的。 */
  function seedOwned() {
    recordRunOutcome({ ...OUTCOME, runId: 'a1', refs: ['rule:r-a', 'session:s-1', 'owner:7'] })
    recordRunOutcome({ ...OUTCOME, runId: 'b1', refs: ['rule:r-b', 'owner:9'] })
    recordRunOutcome({ ...OUTCOME, runId: 'l1', refs: ['loop:1'] })
  }

  it('POST 词表外 400；合法 200；GET 过滤；stats', async () => {
    const bad = await fetch(base, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ runId: 'x', runKind: 'bogus', audience: 'human', outcome: 'silence', reasonCode: 'below-threshold' }),
    })
    expect(bad.status).toBe(400)

    const ok = await fetch(base, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ runId: 'r1', runKind: 'loop', audience: 'human', outcome: 'deferred', reasonCode: 'deferred-window', refs: ['loop:1'] }),
    })
    expect(ok.status).toBe(200)
    expect(((await ok.json()) as { ok: boolean }).ok).toBe(true)

    const list = await fetch(`${base}?outcome=deferred`).then((r) => r.json() as Promise<{ records: Array<{ runId: string }> }>)
    expect(list.records.map((r) => r.runId)).toEqual(['r1'])
    const badFilter = await fetch(`${base}?outcome=bogus`)
    expect(badFilter.status).toBe(400)

    const stats = await fetch(`${base}/stats`).then((r) => r.json() as Promise<{ total: number; byOutcome: Record<string, number> }>)
    expect(stats.total).toBe(1)
    expect(stats.byOutcome.deferred).toBe(1)
  })

  it('REST：普通登录用户只见自己的与不带锚点的记录，统计同口径；超级管理员与未启用鉴权的部署全量', async () => {
    seedOwned()
    const as = (user?: object) => (user ? { headers: { 'x-test-user': JSON.stringify(user) } } : {})
    const ids = async (opts?: object) => ((await fetch(base, opts)).json() as Promise<{ records: Array<{ runId: string }> }>).then((b) => b.records.map((r) => r.runId).sort())
    // 坏样本（修之前）：任何登录用户都能读到全部触发记录，规则列表按创建者过滤在这张账本上被绕开
    expect(await ids(as({ id: 7, username: 'alice', role: 'admin' }))).toEqual(['a1', 'l1'])
    expect(await ids(as({ id: 9, username: 'bob', role: 'admin' }))).toEqual(['b1', 'l1'])
    expect(await ids(as({ id: 1, username: 'root', role: 'super_admin' }))).toEqual(['a1', 'b1', 'l1'])
    expect(await ids()).toEqual(['a1', 'b1', 'l1'])

    const aliceStats = await fetch(`${base}/stats`, as({ id: 7, username: 'alice', role: 'admin' })).then((r) => r.json() as Promise<{ total: number }>)
    expect(aliceStats.total).toBe(2)
    const rootStats = await fetch(`${base}/stats`, as({ id: 1, username: 'root', role: 'super_admin' })).then((r) => r.json() as Promise<{ total: number }>)
    expect(rootStats.total).toBe(3)
  })

  it('REST：过滤在截取之前——自己的旧记录排在别人六十条之后，按默认条数仍看得到', async () => {
    recordRunOutcome({ ...OUTCOME, runId: 'a1', refs: ['rule:r-a', 'owner:7'] })
    for (let i = 0; i < 60; i++) recordRunOutcome({ ...OUTCOME, runId: `b${i}`, refs: ['rule:r-b', 'owner:9'] })
    // 坏样本（修之前）：先取最近 50 条再过滤，alice 的那一条早被挤出了窗口，看到 0 条
    const res = await fetch(base, { headers: { 'x-test-user': JSON.stringify({ id: 7, username: 'alice', role: 'admin' }) } })
    const body = await res.json() as { records: Array<{ runId: string }> }
    expect(body.records.map((r) => r.runId)).toEqual(['a1'])
  })

  it('REST：通用写面不收创建者锚点——refs 带 owner: 前缀回 400，账本里不落这条', async () => {
    // 坏样本（修之前）：任何人都能写进 refs: ['owner:9']，往别人的过滤视图里塞假收口记录
    const res = await fetch(base, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ runId: 'forged', runKind: 'automation', audience: 'agent', outcome: 'outbox', reasonCode: 'delivered', refs: ['rule:r-x', 'owner:9'] }),
    })
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ code: 'run_outcome_ref_reserved' })
    expect(readRunOutcomes().records.some((r) => r.runId === 'forged')).toBe(false)
  })

  it('REST：启用鉴权却没有登录身份，查询与统计都 401；开关为关（未启用鉴权的部署）照常放行', async () => {
    seedOwned()
    access.authEnabled = true
    try {
      const list = await fetch(base)
      expect(list.status).toBe(401)
      const denied = await list.json() as { ok: boolean; error: string; reason: string }
      expect(denied.ok).toBe(false)
      expect(denied).toMatchObject({ error: '未登录', reason: 'invocation_not_allowed' })
      expect((await fetch(`${base}/stats`)).status).toBe(401)
      // 有登录身份时同一条路由照常
      expect((await fetch(base, { headers: { 'x-test-user': JSON.stringify({ id: 7, username: 'alice', role: 'admin' }) } })).status).toBe(200)
    } finally {
      access.authEnabled = false
    }
    expect((await fetch(base)).status).toBe(200)
  })
})


describe('收口账本读面按调用方过滤（纯函数）', () => {
  const valid = { runKind: 'automation' as const, audience: 'agent' as const, outcome: 'outbox' as const, reasonCode: 'delivered' as const }
  const ALICE = { userId: '7', isSuperAdmin: false }
  const ROOT = { userId: '1', isSuperAdmin: true }
  const NO_LOGIN = { userId: null, isSuperAdmin: false }

  it('纯函数：带创建者锚点的记录只回给创建者本人；不带的（其余来源、引入前的历史）不过滤；未登录与超级管理员全量', () => {
    const records = [
      { refs: ['rule:r-a', 'owner:7'] }, { refs: ['rule:r-b', 'owner:9'] }, { refs: ['loop:1'] }, { refs: ['owner:7'] },
    ]
    expect(runOutcomeOwnerId(records[0]!)).toBe('7')
    expect(runOutcomeOwnerId(records[2]!)).toBeNull()
    // 前缀只认 owner:，别的锚点里出现 owner 字样不算
    expect(runOutcomeOwnerId({ refs: ['note:owner:7'] })).toBeNull()
    expect(visibleRunOutcomes(records, ALICE).map((r) => r.refs[0])).toEqual(['rule:r-a', 'loop:1', 'owner:7'])
    expect(visibleRunOutcomes(records, ROOT)).toBe(records)
    expect(visibleRunOutcomes(records, NO_LOGIN)).toBe(records)
  })

  it('统计给了调用方就只统计可见记录', () => {
    recordRunOutcome({ ...valid, runId: 'a1', refs: ['rule:r-a', 'owner:7'] })
    recordRunOutcome({ ...valid, runId: 'b1', refs: ['rule:r-b', 'owner:9'] })
    recordRunOutcome({ ...valid, runId: 'l1', refs: ['loop:1'] })
    expect(runOutcomeStats().total).toBe(3)
    expect(runOutcomeStats(undefined, ALICE).total).toBe(2)
    expect(runOutcomeStats(undefined, ROOT).total).toBe(3)
  })
})
