// 预算租约金额守恒属性测试与独立参考账本对拍（L064 子包 C1，规格 A4＋S1／决策 D1、D4）。
// 金额一律用 scale=4（0.25 美元）定点数：二进制精确且经 1e6 round 后无尾差，可逐步精确比对。
import { describe, it, expect, afterEach } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BudgetLeaseStore, type BudgetLease } from '../budget-lease'
import {
  forAll,
  int,
  fixed,
  bool,
  pick,
  arrayOf,
  record,
  tuple,
  PropertyCounterexampleError,
  type Gen,
} from '../../testing/property-check'

const POOL = ['r1', 'r2', 'c1', 'c2', 'c3', 'g1'] as const
type PoolId = (typeof POOL)[number]

function round6(n: number): number {
  return Math.round(n * 1e6) / 1e6
}

function check(cond: boolean, message: string, detail: unknown): void {
  if (!cond) throw new Error(`${message} | ${JSON.stringify(detail)}`)
}

// ---------------------------------------------------------------------------
// 独立纯内存参考账本：按 D4 契约独立实现（不 import 被测模块的内部函数）。
// 口径：
// - 派生子时父 reservedUsd 加子 limitUsd，子记 parentShareUsd=limitUsd。
// - 关闭（撤销/到期，revoked=true 表示不再活跃）只发生一次：清自身 reservedUsd；
//   若父仍存在且尚未关闭（!parent.revoked），父 reservedUsd 减份额（防负）、父 spentUsd 加子累计 spentUsd，
//   子 parentShareUsd 归零；若父已关闭，其份额早已随父关闭释放，不再向已关闭父账回写。
// - 关闭顺序一律后序（先子孙后自身），保证多级同批关闭时花费逐层汇总且不重复上报。
// - 汇总 reservedUsdFor：自身活跃且过用户/档案过滤；若父活跃、父也过本次过滤且（子 userId 未设或等于父 userId），
//   说明子预留已被父代管份额覆盖，跳过子避免双算；否则单独计入子 reservedUsd。
// - 过期只关闭自身 expiresAt <= now 的租约（非级联），仍活跃子女此后按独立租约计入。
// - revoke 已撤销或不存在目标：不存在返回 revoked:null；已撤销/级联只统计本次新关闭的 id。
// ---------------------------------------------------------------------------

interface ModelLease {
  leaseId: string
  parentLeaseId?: string
  userId?: string
  profileId?: string
  limitUsd: number
  reservedUsd: number
  spentUsd: number
  createdAt: number
  expiresAt: number
  revoked: boolean
  parentShareUsd?: number
}

class ReferenceLedger {
  private readonly leases = new Map<string, ModelLease>()
  constructor(private readonly nowFn: () => number) {}

  private now(): number {
    return this.nowFn()
  }

  private isActive(l: ModelLease): boolean {
    return !l.revoked && l.expiresAt > this.now()
  }

  private matches(l: ModelLease, userId?: string, profileId?: string): boolean {
    if (userId && l.userId && l.userId !== userId) return false
    if (profileId && l.profileId && l.profileId !== profileId) return false
    return true
  }

  private depth(id: string): number {
    let d = 0
    let cur = this.leases.get(id)
    const seen = new Set<string>([id])
    while (cur && cur.parentLeaseId) {
      const p = this.leases.get(cur.parentLeaseId)
      if (!p || seen.has(p.leaseId)) break
      seen.add(p.leaseId)
      d += 1
      cur = p
    }
    return d
  }

  private closeOne(item: ModelLease): void {
    if (item.revoked) return
    item.revoked = true
    item.reservedUsd = 0
    if (item.parentLeaseId) {
      const p = this.leases.get(item.parentLeaseId)
      if (p && !p.revoked) {
        const share = item.parentShareUsd ?? item.limitUsd
        p.reservedUsd = round6(Math.max(0, p.reservedUsd - share))
        p.spentUsd = round6(p.spentUsd + item.spentUsd)
      }
    }
    item.parentShareUsd = 0
  }

  reap(): void {
    const expired = [...this.leases.values()]
      .filter((l) => !l.revoked && l.expiresAt <= this.now())
      .sort((a, b) => this.depth(b.leaseId) - this.depth(a.leaseId))
    for (const item of expired) this.closeOne(item)
  }

  derive(input: {
    leaseId: string
    parentLeaseId?: string
    limitUsd: number
    userId?: string
    profileId?: string
    ttlMs?: number
  }): { lease: ModelLease | null; reason?: string } {
    if (!(input.limitUsd >= 0)) return { lease: null, reason: 'limitUsd 必须 ≥ 0' }
    this.reap()
    if (this.leases.has(input.leaseId)) return { lease: null, reason: '租约已存在' }
    const now = this.now()
    let parent: ModelLease | undefined
    if (input.parentLeaseId) {
      parent = this.leases.get(input.parentLeaseId)
      if (!parent || parent.revoked || parent.expiresAt <= now) {
        return { lease: null, reason: '父租约不存在或已关闭' }
      }
      const avail = Math.max(0, parent.limitUsd - parent.reservedUsd - parent.spentUsd)
      if (avail < input.limitUsd) return { lease: null, reason: '父租约可用额不足' }
      parent.reservedUsd = round6(parent.reservedUsd + input.limitUsd)
    }
    const lease: ModelLease = {
      leaseId: input.leaseId,
      ...(input.parentLeaseId ? { parentLeaseId: input.parentLeaseId, parentShareUsd: input.limitUsd } : {}),
      ...(input.userId ? { userId: input.userId } : {}),
      ...(input.profileId ? { profileId: input.profileId } : {}),
      limitUsd: input.limitUsd,
      reservedUsd: 0,
      spentUsd: 0,
      createdAt: now,
      expiresAt: now + Math.max(1_000, input.ttlMs ?? 2 * 60 * 60 * 1000),
      revoked: false,
    }
    this.leases.set(lease.leaseId, lease)
    return { lease: { ...lease } }
  }

  reserve(leaseId: string, usd: number): { lease: ModelLease | null; reason?: string } {
    if (!(usd >= 0)) return { lease: null, reason: '预留额必须 ≥ 0' }
    this.reap()
    const lease = this.leases.get(leaseId)
    if (!lease || !this.isActive(lease)) return { lease: null, reason: '租约不可用' }
    const avail = Math.max(0, lease.limitUsd - lease.reservedUsd - lease.spentUsd)
    if (avail < usd) return { lease: null, reason: '可用额不足' }
    lease.reservedUsd = round6(lease.reservedUsd + usd)
    return { lease: { ...lease } }
  }

  settle(leaseId: string, usd: number): { lease: ModelLease | null; reason?: string } {
    if (!(usd >= 0)) return { lease: null, reason: '结算额必须 ≥ 0' }
    this.reap()
    const lease = this.leases.get(leaseId)
    if (!lease || !this.isActive(lease)) return { lease: null, reason: '租约不可用' }
    const release = Math.min(lease.reservedUsd, usd)
    lease.reservedUsd = round6(lease.reservedUsd - release)
    lease.spentUsd = round6(lease.spentUsd + usd)
    return { lease: { ...lease } }
  }

  revoke(leaseId: string, cascade = true): { revoked: string[] | null; reason?: string } {
    this.reap()
    if (!this.leases.has(leaseId)) return { revoked: null, reason: '租约不存在' }
    const revoked: string[] = []
    const visited = new Set<string>()
    const visit = (id: string): void => {
      if (visited.has(id)) return
      visited.add(id)
      const item = this.leases.get(id)
      if (!item) return
      if (cascade) {
        for (const child of [...this.leases.values()]) {
          if (child.parentLeaseId === id) visit(child.leaseId)
        }
      }
      if (item.revoked) return
      this.closeOne(item)
      revoked.push(id)
    }
    visit(leaseId)
    return { revoked }
  }

  available(leaseId: string): number | null {
    this.reap()
    const l = this.leases.get(leaseId)
    if (!l || !this.isActive(l)) return null
    return Math.max(0, round6(l.limitUsd - l.reservedUsd - l.spentUsd))
  }

  all(): ModelLease[] {
    this.reap()
    return [...this.leases.values()].map((l) => ({ ...l }))
  }

  reservedUsdFor(userId?: string, profileId?: string): number {
    this.reap()
    let total = 0
    for (const l of this.leases.values()) {
      if (!this.isActive(l) || !this.matches(l, userId, profileId)) continue
      const p = l.parentLeaseId ? this.leases.get(l.parentLeaseId) : undefined
      if (p && this.isActive(p) && this.matches(p, userId, profileId) && (!l.userId || l.userId === p.userId)) {
        continue
      }
      total += l.reservedUsd
    }
    return round6(total)
  }
}

// ---------------------------------------------------------------------------
// 随机操作序列生成器：有限租约池制造重复派生、自指父、级联与非级联撤销交叉、
// 关闭后 reserve/settle、过期推进等高频碰撞。
// ---------------------------------------------------------------------------

interface Action {
  type: 'deriveChild' | 'deriveRoot' | 'reserve' | 'settle' | 'revoke' | 'revokeNoCascade' | 'tick'
  leaseId: PoolId
  childLeaseId: PoolId
  rootLeaseId: PoolId
  parentLeaseId: PoolId
  rootLimit: number
  limitUsd: number
  amount: number
  userId?: string
  profileId?: string
  ttlMs: number
  tickMs: number
}

const actionGen: Gen<Action> = record({
  // 重复候选用于调权：提高派生/预留权重，让有限 id 池尽早形成多层级树再碰撞撤销与结算。
  type: pick([
    'deriveChild', 'deriveChild', 'deriveChild',
    'deriveRoot', 'reserve', 'reserve', 'settle',
    'revoke', 'revokeNoCascade', 'tick',
  ] as const),
  leaseId: pick(POOL),
  childLeaseId: pick(['c1', 'c2', 'c3', 'g1', 'r2', 'c1'] as const),
  rootLeaseId: pick(['r1', 'r2', 'r1'] as const),
  parentLeaseId: pick(['r1', 'r2', 'c1', 'c2', 'c3', 'g1', 'r1'] as const),
  rootLimit: fixed(4, 16, 80),
  limitUsd: fixed(4, 1, 24),
  amount: fixed(4, 0, 16),
  userId: pick(['u1', undefined, 'u2'] as const),
  profileId: pick([undefined, 'p1'] as const),
  ttlMs: pick([1_000, 1_500, 3_000, 8_000, 60_000] as const),
  tickMs: pick([0, 500, 1_500, 3_000, 10_000] as const),
})

const sequenceGen = arrayOf(actionGen, { minLen: 1, maxLen: 14 })

interface RunCtx {
  store: BudgetLeaseStore
  model: ReferenceLedger
  path: string
  clock: { now: number }
}

function runAction(ctx: RunCtx, a: Action): void {
  const { store, model, clock } = ctx
  switch (a.type) {
    case 'deriveRoot': {
      const input = {
        leaseId: a.rootLeaseId,
        limitUsd: a.rootLimit,
        ...(a.userId ? { userId: a.userId } : {}),
        ...(a.profileId ? { profileId: a.profileId } : {}),
        ttlMs: a.ttlMs,
      }
      const s = store.derive(input)
      const m = model.derive(input)
      check(Boolean(s.lease) === Boolean(m.lease), 'deriveRoot 成败不一致', { a, s, m })
      break
    }
    case 'deriveChild': {
      const input = {
        leaseId: a.childLeaseId,
        parentLeaseId: a.parentLeaseId,
        limitUsd: a.limitUsd,
        ...(a.userId ? { userId: a.userId } : {}),
        ...(a.profileId ? { profileId: a.profileId } : {}),
        ttlMs: a.ttlMs,
      }
      const s = store.derive(input)
      const m = model.derive(input)
      check(Boolean(s.lease) === Boolean(m.lease), 'deriveChild 成败不一致', { a, sReason: s.reason, mReason: m.reason })
      break
    }
    case 'reserve': {
      const s = store.reserve(a.leaseId, a.amount)
      const m = model.reserve(a.leaseId, a.amount)
      check(Boolean(s.lease) === Boolean(m.lease), 'reserve 成败不一致', { a, sReason: s.reason, mReason: m.reason })
      break
    }
    case 'settle': {
      const s = store.settle(a.leaseId, a.amount)
      const m = model.settle(a.leaseId, a.amount)
      check(Boolean(s.lease) === Boolean(m.lease), 'settle 成败不一致', { a, sReason: s.reason, mReason: m.reason })
      break
    }
    case 'revoke':
    case 'revokeNoCascade': {
      const cascade = a.type === 'revoke'
      const s = store.revoke(a.leaseId, cascade)
      const m = model.revoke(a.leaseId, cascade)
      const sr = s.revoked ? [...s.revoked].sort() : null
      const mr = m.revoked ? [...m.revoked].sort() : null
      check(JSON.stringify(sr) === JSON.stringify(mr), 'revoke 返回关闭集不一致', { a, sr, mr })
      break
    }
    case 'tick': {
      clock.now += a.tickMs
      break
    }
  }
}

function assertSameSnapshot(ctx: RunCtx, stepLabel: string): void {
  const { store, model } = ctx
  // 先分别触发一次惰性过期结清，再在稳态上比对。
  store.list(true)
  model.reap()
  const actual = new Map(store.list(true).map((l) => [l.leaseId, l]))
  const expected = new Map(model.all().map((l) => [l.leaseId, l]))
  check(actual.size === expected.size, `${stepLabel}：账本记录数不一致`, { actual: actual.size, expected: expected.size })
  for (const [id, m] of expected) {
    const a = actual.get(id)
    check(Boolean(a), `${stepLabel}：缺少租约 ${id}`, { id })
    if (!a) continue
    const fieldsMatch =
      a.limitUsd === m.limitUsd &&
      a.reservedUsd === m.reservedUsd &&
      a.spentUsd === m.spentUsd &&
      a.revoked === m.revoked &&
      a.parentLeaseId === m.parentLeaseId &&
      a.expiresAt === m.expiresAt
    check(fieldsMatch, `${stepLabel}：租约字段与参考模型不一致`, { id, actual: a, expected: m })
    const avA = store.available(id)
    const avM = model.available(id)
    check(avA === avM, `${stepLabel}：available 不一致`, { id, avA, avM })
    const g = store.get(id)
    check(Boolean(g) && g!.revoked === m.revoked && g!.spentUsd === m.spentUsd, `${stepLabel}：get 快照不一致`, { id, g, m })
  }
  const queries: Array<[string | undefined, string | undefined]> = [
    [undefined, undefined],
    ['u1', undefined],
    ['u2', undefined],
    ['u1', 'p1'],
  ]
  for (const [u, p] of queries) {
    const ra = store.reservedUsdFor(u, p)
    const rm = model.reservedUsdFor(u, p)
    check(ra === rm, `${stepLabel}：reservedUsdFor 不一致`, { u, p, ra, rm })
  }
}

// ---------------------------------------------------------------------------
// 测试夹具目录：每个 it 一个临时目录，每个样例独立账本文件避免样例间串账。
// ---------------------------------------------------------------------------

let dir = ''
let seq = 0

function ensureDir(): string {
  if (!dir) dir = mkdtempSync(join(tmpdir(), 'budget-lease-pbt-'))
  return dir
}

function makeStore(clock: { now: number }): { store: BudgetLeaseStore; path: string } {
  const path = join(ensureDir(), `case-${++seq}.json`)
  return { store: new BudgetLeaseStore({ path, now: () => clock.now }), path }
}

afterEach(() => {
  if (dir) {
    rmSync(dir, { recursive: true, force: true })
    dir = ''
  }
})

describe('预算租约守恒 PBT（L064 A4＋S1）', () => {
  it('性质1：零消费撤销可逆——乱序/重复/级联与非级联撤销后份额精确退回，全清后回到未派生时值', () => {
    const revokeStepGen = record({
      target: pick(['r1', 'c1', 'c2', 'c3', 'g1'] as const),
      cascade: bool(),
    })
    const planGen = record({
      rootLimit: int(12, 20),
      c1Limit: int(1, 4),
      c2Limit: int(1, 4),
      c3Limit: int(1, 4),
      g1Limit: int(0, 1),
      revokes: arrayOf(revokeStepGen, { minLen: 1, maxLen: 14 }),
    })

let checkedSamples = 0
        forAll(planGen, (plan) => {
      checkedSamples++
      const clock = { now: 1_000_000 }
      const { store } = makeStore(clock)
      // 未派生任何租约时的基准：空账本、预留汇总为 0。
      check(store.reservedUsdFor('u1') === 0 && store.list(true).length === 0, '初始账本非空', {})

      const r = store.derive({ leaseId: 'r1', limitUsd: plan.rootLimit, userId: 'u1' })
      check(Boolean(r.lease), '根租约派生失败', r)
      const rootInitialAvailable = store.available('r1')
      check(rootInitialAvailable === plan.rootLimit, '根初始可用额错误', { rootInitialAvailable, plan })

      const derives: Array<{ leaseId: string; parentLeaseId: string; limitUsd: number }> = [
        { leaseId: 'c1', parentLeaseId: 'r1', limitUsd: plan.c1Limit },
        { leaseId: 'c2', parentLeaseId: 'r1', limitUsd: plan.c2Limit },
        { leaseId: 'c3', parentLeaseId: 'r1', limitUsd: plan.c3Limit },
        { leaseId: 'g1', parentLeaseId: 'c1', limitUsd: plan.g1Limit },
      ]
      for (const d of derives) {
        const res = store.derive({ ...d, userId: 'u1' })
        check(Boolean(res.lease), '子/孙租约派生失败', { d, res })
      }

      // 1) 随机子集乱序、重复、混合级联/非级联撤销：全程零 reserve/settle。
      for (const step of plan.revokes) {
        store.revoke(step.target, step.cascade)
        const all = store.list(true)
        const active = store.list()
        const activeIds = new Set(active.map((l) => l.leaseId))
        check(all.every((l) => l.spentUsd === 0), '零消费场景出现非零花费', { all })
        for (const l of active) {
          const activeChildrenLimit = all
            .filter((c) => activeIds.has(c.leaseId) && c.parentLeaseId === l.leaseId)
            .reduce((sum, c) => sum + c.limitUsd, 0)
          const expectedAvailable = round6(l.limitUsd - activeChildrenLimit)
          check(
            l.reservedUsd === round6(activeChildrenLimit) && store.available(l.leaseId) === expectedAvailable,
            '活跃租约仍被已关闭子代管份额占用（撤销未退父款）',
            { leaseId: l.leaseId, reservedUsd: l.reservedUsd, expectedReserved: round6(activeChildrenLimit), available: store.available(l.leaseId), expectedAvailable, step, activeIds: [...activeIds] },
          )
        }
        // 同用户维度下不双算：汇总恰等于活跃森林顶层（无活跃父）租约的 reservedUsd 之和。
        const expectedAggregate = round6(
          active
            .filter((l) => !l.parentLeaseId || !activeIds.has(l.parentLeaseId))
            .reduce((sum, l) => sum + l.reservedUsd, 0),
        )
        check(
          store.reservedUsdFor('u1') === expectedAggregate,
          '零消费撤销后 reservedUsdFor 与活跃顶层占用不一致',
          { actual: store.reservedUsdFor('u1'), expectedAggregate },
        )
      }

      // 2) 若根仍存活，先单独关闭全部非根租约：根的可用额必须精确回到「派生子之前」的初始值。
      for (const id of ['g1', 'c1', 'c2', 'c3']) store.revoke(id, true)
      if (store.available('r1') !== null) {
        check(
          store.available('r1') === rootInitialAvailable,
          '关闭全部子代后根 available 未恢复到派生前数值',
          { after: store.available('r1'), rootInitialAvailable },
        )
        check(store.reservedUsdFor('u1') === 0, '全部子代关闭后根预留汇总未归零', { v: store.reservedUsdFor('u1') })
      }

      // 3) 收尾彻底关闭所有租约：活跃列表清空，汇总精确回到未派生时的 0。
      for (const id of POOL) store.revoke(id, true)
      check(store.list().length === 0, '收尾后仍有活跃租约', { active: store.list() })
      check(store.reservedUsdFor('u1') === 0, '收尾后 reservedUsdFor 未恢复到未派生时的 0', { v: store.reservedUsdFor('u1') })
    }, { runs: 160, seed: 20261271, maxShrinkSteps: 500 })
    expect(checkedSamples).toBe(160)
  })

  it('性质2：金额非负与可用额边界——随机操作后 reserved/spent≥0、0≤available≤limit，非级联撤销子按公式退父', () => {
let checkedSamples = 0
        forAll(sequenceGen, (ops) => {
      checkedSamples++
      const clock = { now: 1_000_000 }
      const { store } = makeStore(clock)
      for (const a of ops) {
        const before = new Map(store.list(true).map((l) => [l.leaseId, l]))
        if (a.type === 'revokeNoCascade') {
          // 非级联关闭目标前记录精确账，关闭后核对父账变动公式（仅当父仍活跃且本次未被过期结清关闭）。
          store.list(true)
          const target = store.get(a.leaseId)
          const parent = target?.parentLeaseId ? store.get(target.parentLeaseId) : null
          const parentActiveBefore = Boolean(parent && !parent.revoked && parent.expiresAt > clock.now)
          const targetActiveBefore = Boolean(target && !target.revoked && target.expiresAt > clock.now)
          if (target && targetActiveBefore && parent && parentActiveBefore) {
            const pBefore = { ...parent }
            const cShare = target.parentShareUsd ?? target.limitUsd
            store.revoke(a.leaseId, false)
            const pAfter = store.get(parent.leaseId)
            if (pAfter && !pAfter.revoked) {
              const expectedReserved = round6(Math.max(0, pBefore.reservedUsd - cShare))
              const expectedSpent = round6(pBefore.spentUsd + target.spentUsd)
              check(
                pAfter.reservedUsd === expectedReserved && pAfter.spentUsd === expectedSpent,
                '非级联撤销子后父 reserved/spent 不符合份额结清公式',
                { cShare, childSpent: target.spentUsd, pBefore, pAfter, expectedReserved, expectedSpent },
              )
              if (target.spentUsd === 0) {
                const avAfter = store.available(parent.leaseId)
                const avExpected = round6(Math.max(0, pBefore.limitUsd - expectedReserved - expectedSpent))
                check(
                  avAfter === avExpected && avAfter !== null && avAfter >= Math.max(0, round6(pBefore.limitUsd - pBefore.reservedUsd - pBefore.spentUsd)),
                  '零花费子撤销后父可用额未按份额精确增加',
                  { avAfter, avExpected, pBefore },
                )
              }
            }
          } else {
            store.revoke(a.leaseId, false)
          }
        } else {
          switch (a.type) {
            case 'deriveRoot':
              store.derive({
                leaseId: a.rootLeaseId,
                limitUsd: a.rootLimit,
                ...(a.userId ? { userId: a.userId } : {}),
                ...(a.profileId ? { profileId: a.profileId } : {}),
                ttlMs: a.ttlMs,
              })
              break
            case 'deriveChild':
              store.derive({
                leaseId: a.childLeaseId,
                parentLeaseId: a.parentLeaseId,
                limitUsd: a.limitUsd,
                ...(a.userId ? { userId: a.userId } : {}),
                ...(a.profileId ? { profileId: a.profileId } : {}),
                ttlMs: a.ttlMs,
              })
              break
            case 'reserve':
              store.reserve(a.leaseId, a.amount)
              break
            case 'settle':
              store.settle(a.leaseId, a.amount)
              break
            case 'revoke':
              store.revoke(a.leaseId, true)
              break
            case 'tick':
              clock.now += a.tickMs
              break
          }
        }

        for (const l of store.list(true)) {
          check(
            Number.isFinite(l.reservedUsd) && Number.isFinite(l.spentUsd) && l.reservedUsd >= 0 && l.spentUsd >= 0,
            '出现负数或非有限金额',
            { l },
          )
        }
        for (const l of store.list()) {
          const av = store.available(l.leaseId)
          check(av !== null && av >= 0 && av <= l.limitUsd, '活跃租约 available 越界', { leaseId: l.leaseId, av, limit: l.limitUsd })
        }
        // 未发生新派生的撤销步骤后，既有非撤销非过期租约自身 limit 不变。
        if (a.type === 'revoke' || a.type === 'revokeNoCascade') {
          for (const l of store.list()) {
            const old = before.get(l.leaseId)
            if (old) check(old.limitUsd === l.limitUsd, '存续租约 limit 被改变', { old, l })
          }
        }
      }
    }, { runs: 160, seed: 20261272, maxShrinkSteps: 400 })
    expect(checkedSamples).toBe(160)
  })

  it('性质3：参考模型逐步差分对拍——随机操作每一步全字段、available 与多维汇总精确相等', () => {
let checkedSamples = 0
        forAll(sequenceGen, (ops) => {
      checkedSamples++
      const clock = { now: 1_000_000 }
      const { store, path } = makeStore(clock)
      const ctx: RunCtx = { store, model: new ReferenceLedger(() => clock.now), path, clock }
      assertSameSnapshot(ctx, '初始')
      for (let i = 0; i < ops.length; i++) {
        runAction(ctx, ops[i])
        assertSameSnapshot(ctx, `第${i + 1}步 ${ops[i].type}`)
      }
      // 落盘重读后再核对一次（覆盖 parentShareUsd 等字段持久化与重载一致）。
      const reopened = new BudgetLeaseStore({ path, now: () => clock.now })
      const disk = new Map(reopened.list(true).map((l) => [l.leaseId, l]))
      for (const m of ctx.model.all()) {
        const d = disk.get(m.leaseId)
        check(
          Boolean(d) && d!.reservedUsd === m.reservedUsd && d!.spentUsd === m.spentUsd && d!.revoked === m.revoked,
          '落盘重读后与参考模型不一致',
          { m, d },
        )
      }
    }, { runs: 160, seed: 20261273, maxShrinkSteps: 500 })
    expect(checkedSamples).toBe(160)
  })

  it('性质4：关闭后不可写——已撤销（含级联）或已过期租约 reserve/settle 必拒且账本零变化', () => {
    const preGen = arrayOf(
      record({
        kind: pick(['reserve', 'settle', 'revokeOther'] as const),
        leaseId: pick(POOL),
        amount: fixed(4, 0, 8),
      }),
      { minLen: 0, maxLen: 8 },
    )
    const caseGen = record({
      pre: preGen,
      mode: pick(['revokeSelf', 'revokeCascadeFromRoot', 'expire'] as const),
      target: pick(POOL),
      usd: fixed(4, 0, 16),
    })

let checkedSamples = 0
        forAll(caseGen, (sample) => {
      checkedSamples++
      const clock = { now: 1_000_000 }
      const { store } = makeStore(clock)
      // 固定派生两层树：r1(20) -> c1(4) -> g1(2)，r1 -> c2(4)；r2(10) -> c3(3)。expire 模式目标短 TTL。
      const tree = [
        { leaseId: 'r1', limitUsd: 20 },
        { leaseId: 'r2', limitUsd: 10 },
        { leaseId: 'c1', parentLeaseId: 'r1', limitUsd: 4 },
        { leaseId: 'c2', parentLeaseId: 'r1', limitUsd: 4 },
        { leaseId: 'c3', parentLeaseId: 'r2', limitUsd: 3 },
        { leaseId: 'g1', parentLeaseId: 'c1', limitUsd: 2 },
      ]
      for (const t of tree) {
        const ttlMs = sample.mode === 'expire' && t.leaseId === sample.target ? 1_000 : 60_000
        const res = store.derive({ ...t, ttlMs, userId: 'u1' })
        check(Boolean(res.lease), '固定树派生失败', { t, res })
      }
      for (const p of sample.pre) {
        if (p.kind === 'reserve') store.reserve(p.leaseId, p.amount)
        else if (p.kind === 'settle') store.settle(p.leaseId, p.amount)
        else if (p.leaseId !== sample.target) store.revoke(p.leaseId, false)
      }
      if (sample.mode === 'expire') {
        clock.now += 1_000 // 恰好到 expiresAt 边界（expiresAt <= now 即到期）
      } else if (sample.mode === 'revokeSelf') {
        store.revoke(sample.target, false)
      } else {
        // 沿父链找到根并级联撤销；兜底再单独撤销一次目标，确保目标必已关闭而不依赖中间节点状态。
        let cur = store.get(sample.target)
        const seen = new Set<string>()
        while (cur?.parentLeaseId && !seen.has(cur.parentLeaseId)) {
          seen.add(cur.parentLeaseId)
          cur = store.get(cur.parentLeaseId)
        }
        const rootId = cur?.leaseId ?? sample.target
        store.revoke(rootId, true)
        store.revoke(sample.target, false)
      }
      store.list() // 先做一次惰性过期清理/结清，之后时间不再推进
      const stillActive = store.list().some((l) => l.leaseId === sample.target)
      check(!stillActive, '目标租约应已不再活跃', { sample })
      const beforeSnap = JSON.stringify(store.list(true))
      for (let round = 0; round < 2; round++) {
        const r1 = store.reserve(sample.target, sample.usd)
        const r2 = store.settle(sample.target, sample.usd)
        check(
          r1.lease === null && Boolean(r1.reason) && r2.lease === null && Boolean(r2.reason),
          '已撤销或已过期租约仍接受 reserve/settle',
          { target: sample.target, mode: sample.mode, round, usd: sample.usd, r1, r2 },
        )
      }
      const afterSnap = JSON.stringify(store.list(true))
      check(beforeSnap === afterSnap, '关闭后写入被拒但账本快照发生变化', { beforeSnap, afterSnap })
    }, { runs: 160, seed: 20261274, maxShrinkSteps: 400 })
    expect(checkedSamples).toBe(160)
  })

  it('性质5：汇总不双算——父子同用户或未设子用户时不重复累加，同用户汇总等于活跃顶层预留之和', () => {
    const caseGen = record({
      childUserId: pick(['u1', undefined, 'u2'] as const),
      childLimit: fixed(4, 4, 16),
      initialChildReserve: fixed(4, 1, 4),
      extra: arrayOf(
        record({
          kind: pick(['reserveChild', 'reserveRoot', 'settleChild', 'revokeChild', 'deriveSibling'] as const),
          amount: fixed(4, 0, 8),
        }),
        { minLen: 0, maxLen: 10 },
      ),
    })

let checkedSamples = 0
        forAll(caseGen, (sample) => {
      checkedSamples++
      const clock = { now: 1_000_000 }
      const { store } = makeStore(clock)
      const model = new ReferenceLedger(() => clock.now)
      const rootInput = { leaseId: 'r1', limitUsd: 20, userId: 'u1', profileId: 'p1' }
      store.derive(rootInput)
      model.derive(rootInput)
      const childInput = {
        leaseId: 'c1',
        parentLeaseId: 'r1',
        limitUsd: sample.childLimit,
        ...(sample.childUserId ? { userId: sample.childUserId } : {}),
      }
      const sc = store.derive(childInput)
      model.derive(childInput)
      check(Boolean(sc.lease), '固定子租约派生失败', { sample, sc })
      store.reserve('c1', sample.initialChildReserve)
      model.reserve('c1', sample.initialChildReserve)

      for (const e of sample.extra) {
        switch (e.kind) {
          case 'reserveChild':
            store.reserve('c1', e.amount)
            model.reserve('c1', e.amount)
            break
          case 'reserveRoot':
            store.reserve('r1', e.amount)
            model.reserve('r1', e.amount)
            break
          case 'settleChild':
            store.settle('c1', e.amount)
            model.settle('c1', e.amount)
            break
          case 'revokeChild':
            store.revoke('c1', false)
            model.revoke('c1', false)
            break
          case 'deriveSibling': {
            const input = { leaseId: 'c2', parentLeaseId: 'r1', limitUsd: e.amount, userId: 'u1' }
            store.derive(input)
            model.derive(input)
            break
          }
        }
      }

      const checkQuery = (u?: string, p?: string): void => {
        const actual = store.reservedUsdFor(u, p)
        const expected = model.reservedUsdFor(u, p)
        check(actual === expected, 'reservedUsdFor 与参考模型不一致', { u, p, actual, expected, sample })
      }
      checkQuery('u1')
      checkQuery('u1', 'p1')
      checkQuery('u2')
      checkQuery(undefined, undefined)

      // 闭式校验：本查询中未由父代管的活跃租约 reservedUsd 之和。
      const active = store.list()
      const activeMap = new Map(active.map((l) => [l.leaseId, l]))
      const passes = (l: BudgetLease): boolean => !(l.userId && l.userId !== 'u1')
      let uncoveredSum = 0
      for (const l of active) {
        if (!passes(l)) continue
        const p = l.parentLeaseId ? activeMap.get(l.parentLeaseId) : undefined
        const coveredByParent = Boolean(p && passes(p) && (!l.userId || l.userId === p.userId))
        if (!coveredByParent) uncoveredSum = round6(uncoveredSum + l.reservedUsd)
      }
      check(store.reservedUsdFor('u1') === uncoveredSum, '汇总不等于未代管独立额度之和', { actual: store.reservedUsdFor('u1'), uncoveredSum })

      // 子与父同用户维度时：子无论 reserve 多少（只要活跃且父活跃），总额都不因父子重复记账超过活跃顶层预留之和，
      // 且等于活跃顶层预留之和。
      if (sample.childUserId !== 'u2') {
        const topSum = round6(
          active
            .filter((l) => {
              if (l.userId && l.userId !== 'u1') return false
              return !l.parentLeaseId || !activeMap.has(l.parentLeaseId)
            })
            .reduce((sum, l) => sum + l.reservedUsd, 0),
        )
        const allTopLimit = round6(
          active
            .filter((l) => {
              if (l.userId && l.userId !== 'u1') return false
              return !l.parentLeaseId || !activeMap.has(l.parentLeaseId)
            })
            .reduce((sum, l) => sum + l.limitUsd, 0),
        )
        const v = store.reservedUsdFor('u1')
        check(v === topSum && v <= allTopLimit, '父子同用户汇总偏离活跃顶层预留之和或超过其上界', { v, topSum, allTopLimit })
      }
    }, { runs: 160, seed: 20261275, maxShrinkSteps: 400 })
    expect(checkedSamples).toBe(160)
  })

  it('性质6：内核有效性自证——不退父款的简化坏账本必被 forAll 抓出并缩减到最小反例', () => {
    // 简化坏账本：复刻原 bug——派生加父 reservedUsd，撤销只清零子自身 reserved，不退父账份额。
    interface BadState {
      rootLimit: number
      childLimit: number
      rootReserved: number
      childExists: boolean
      childRevoked: boolean
    }
    const badInitial = (rootLimit: number, childLimit: number): BadState => ({
      rootLimit,
      childLimit,
      rootReserved: 0,
      childExists: false,
      childRevoked: false,
    })
    const badApply = (st: BadState, op: string): void => {
      if (op === 'deriveChild') {
        if (st.childExists) return // 重复派生拒绝，账不变
        if (st.rootLimit - st.rootReserved < st.childLimit) return
        st.rootReserved = round6(st.rootReserved + st.childLimit)
        st.childExists = true
        st.childRevoked = false
      } else if (op === 'revokeChild') {
        if (!st.childExists || st.childRevoked) return
        st.childRevoked = true
      }
    }
    const rootAvailOfBad = (st: BadState): number =>
      Math.max(0, round6(st.rootLimit - st.rootReserved))

    const scenarioGen = tuple(
      int(4, 20),
      fixed(4, 1, 16),
      arrayOf(pick(['deriveChild', 'revokeChild', 'noop'] as const), { minLen: 0, maxLen: 6 }),
    )

    let caught: unknown = null
    try {
      forAll(
        scenarioGen,
        ([rootLimit, childLimit, ops]) => {
          const st = badInitial(rootLimit, childLimit)
          // 性质1口径的坏账本投影：零消费下撤销子后父可用额应回到无活跃子占用的额度。
          for (const op of ops) badApply(st, op)
          const activeChildShare = st.childExists && !st.childRevoked ? st.childLimit : 0
          const expectedRootAvail = round6(rootLimit - activeChildShare)
          check(
            rootAvailOfBad(st) === expectedRootAvail,
            '坏账本撤销后未释放父预留',
            { rootLimit, childLimit, ops, rootAvail: rootAvailOfBad(st), expectedRootAvail },
          )
        },
        { runs: 160, seed: 7, maxShrinkSteps: 500 },
      )
    } catch (err) {
      caught = err
    }

    expect(caught).toBeInstanceOf(PropertyCounterexampleError)
    const perr = caught as PropertyCounterexampleError
    // 内核约定 PROPERTY_TEST_SEED 优先于 opts.seed；两种情况下最小反例都应收敛到同一形态。
    const envSeed = Number(process.env.PROPERTY_TEST_SEED)
    const expectedSeed = Number.isFinite(envSeed) && envSeed !== 0 ? Math.trunc(envSeed) : 7
    expect(perr.seed).toBe(expectedSeed)
    expect(perr.counterexample).toEqual([4, 0.25, ['deriveChild', 'revokeChild']])
  })

  it('兼容补充：旧账本无 parentShareUsd 时按 limitUsd 兜底只结清一次，重开账本不重复扣父', () => {
    const clock = { now: 1_000 }
    const { store, path } = makeStore(clock)
    const legacy = {
      version: 1,
      leases: [
        { leaseId: 'r', limitUsd: 10, reservedUsd: 4, spentUsd: 1, createdAt: 100, expiresAt: 1_000_000, revoked: false, userId: 'u1' },
        { leaseId: 'c', parentLeaseId: 'r', limitUsd: 4, reservedUsd: 1.5, spentUsd: 1.5, createdAt: 100, expiresAt: 1_000_000, revoked: false, userId: 'u1' },
      ],
    }
    writeFileSync(path, JSON.stringify(legacy), 'utf8')

    // 先写无子路径文件再重新加载：makeStore 的 store 尚未 load，直接读取刚写入的旧格式账本。
    expect(store.get('c')?.reservedUsd).toBe(1.5)
    const out = store.revoke('c', false)
    expect(out.revoked).toEqual(['c'])
    expect(store.get('r')).toMatchObject({ reservedUsd: 0, spentUsd: 2.5 })
    expect(store.available('r')).toBe(7.5)
    expect(store.get('c')?.parentShareUsd).toBe(0)

    const again = store.revoke('c', false)
    expect(again.revoked).toEqual([])
    expect(store.get('r')).toMatchObject({ reservedUsd: 0, spentUsd: 2.5 })

    const reopened = new BudgetLeaseStore({ path, now: () => clock.now })
    expect(reopened.get('r')).toMatchObject({ reservedUsd: 0, spentUsd: 2.5 })
    expect(reopened.get('c')?.parentShareUsd).toBe(0)
  })
})
