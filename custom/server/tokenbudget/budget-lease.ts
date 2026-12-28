// overlay/tokenbudget：预算租约（2026-11-12 ai-agent-handbook 吸收）。
//
// 手册第 30 章：Budget Lease 把配额与最小权限合成一次授权（资源/操作/期限/撤销），
// 可随子任务派生、可级联撤销。本模块先立账本语义：预留=在途占用，结算=转实际支出，
// 撤销=释放预留。预算判定读「已花费 + 未结算预留」，并发 run 不会在支出可见前全放行。
//
// 结果形状=lease-or-reason（成功带实体、失败带 reason），不引入 ok 布尔联合——
// K19 棘轮要求失败体收敛到统一出口，域内联用实体缺席表达失败。
//
// 边界：本模块是 Studio 侧账本，不拦截 Hermes 的模型请求（硬准入属执行内核统一范围）。
// 默认无租约时行为不变；租约文件缺席=空账。
import { existsSync, mkdirSync, readFileSync } from 'fs'
import { homedir } from 'os'
import { dirname, resolve } from 'path'
import { atomicWriteJson } from '../lib/fs-store'
import { underWebUi } from '../lib/paths'

export interface BudgetLease {
  leaseId: string
  parentLeaseId?: string
  runId?: string
  taskId?: string
  userId?: string
  profileId?: string
  limitUsd: number
  reservedUsd: number
  spentUsd: number
  /** 父账为本子租约代管且尚未结清退回的份额（L064 D4）；旧账本缺省按 limitUsd 兜底，结清后归零保证幂等。 */
  parentShareUsd?: number
  createdAt: number
  expiresAt: number
  revoked: boolean
}

interface LeaseFile { version: 1; leases: BudgetLease[] }

export interface BudgetLeaseStoreOptions {
  path?: string
  now?: () => number
}

function defaultPath(): string {
  const env = process.env.BUDGET_LEASE_FILE?.trim()
  if (env) return resolve(env.replace(/^~/, homedir()))
  return underWebUi('budget-leases.json')
}

export class BudgetLeaseStore {
  private readonly explicitPath?: string
  private readonly now: () => number
  private leases: Map<string, BudgetLease> | null = null
  private loadedPath = ''

  constructor(opts: BudgetLeaseStoreOptions = {}) {
    this.explicitPath = opts.path
    this.now = opts.now ?? Date.now
  }

  private resolvePath(): string {
    return this.explicitPath ?? defaultPath()
  }

  list(includeInactive = false): BudgetLease[] {
    this.reapExpired()
    const values = [...this.load().values()]
    const now = this.now()
    const active = values.filter((l) => !l.revoked && l.expiresAt > now)
    return (includeInactive ? values : active).map((l) => ({ ...l }))
  }

  get(leaseId: string): BudgetLease | null {
    this.reapExpired()
    const lease = this.load().get(leaseId)
    return lease ? { ...lease } : null
  }

  available(leaseId: string): number | null {
    this.reapExpired()
    const lease = this.load().get(leaseId)
    if (!lease || lease.revoked || lease.expiresAt <= this.now()) return null
    return Math.max(0, round(lease.limitUsd - lease.reservedUsd - lease.spentUsd))
  }

  /** 根租约或子租约：子租约先从父租约预留，再落自己的额度。 */
  derive(input: {
    leaseId: string
    parentLeaseId?: string
    limitUsd: number
    runId?: string
    taskId?: string
    userId?: string
    profileId?: string
    ttlMs?: number
  }): { lease: BudgetLease | null; reason?: string } {
    if (!(input.limitUsd >= 0)) return { lease: null, reason: 'limitUsd 必须 ≥ 0' }
    this.reapExpired()
    const loaded = this.load()
    if (loaded.has(input.leaseId)) return { lease: null, reason: `租约已存在：${input.leaseId}` }
    const now = this.now()
    if (input.parentLeaseId) {
      const parent = loaded.get(input.parentLeaseId)
      if (!parent || parent.revoked || parent.expiresAt <= now) {
        return { lease: null, reason: `父租约不存在或已撤销：${input.parentLeaseId}` }
      }
      const avail = Math.max(0, parent.limitUsd - parent.reservedUsd - parent.spentUsd)
      if (avail < input.limitUsd) {
        return { lease: null, reason: `父租约可用额 ${round(avail)} 不足以派生 ${input.limitUsd}` }
      }
      parent.reservedUsd = round(parent.reservedUsd + input.limitUsd)
    }
    const lease: BudgetLease = {
      leaseId: input.leaseId,
      ...(input.parentLeaseId ? { parentLeaseId: input.parentLeaseId } : {}),
      ...(input.runId ? { runId: input.runId } : {}),
      ...(input.taskId ? { taskId: input.taskId } : {}),
      ...(input.userId ? { userId: input.userId } : {}),
      ...(input.profileId ? { profileId: input.profileId } : {}),
      limitUsd: input.limitUsd,
      reservedUsd: 0,
      spentUsd: 0,
      ...(input.parentLeaseId ? { parentShareUsd: input.limitUsd } : {}),
      createdAt: now,
      expiresAt: now + Math.max(1_000, input.ttlMs ?? 2 * 60 * 60 * 1000),
      revoked: false,
    }
    loaded.set(lease.leaseId, lease)
    this.persist()
    return { lease: { ...lease } }
  }

  /** 在租约内预留一次调用预算；可用额不足则拒绝（调用方决定降级/等待）。 */
  reserve(leaseId: string, usd: number): { lease: BudgetLease | null; reason?: string } {
    if (!(usd >= 0)) return { lease: null, reason: '预留额必须 ≥ 0' }
    this.reapExpired()
    const lease = this.load().get(leaseId)
    if (!lease || lease.revoked || lease.expiresAt <= this.now()) {
      return { lease: null, reason: `租约不存在、已撤销或已过期：${leaseId}` }
    }
    const avail = Math.max(0, lease.limitUsd - lease.reservedUsd - lease.spentUsd)
    if (avail < usd) return { lease: null, reason: `租约可用额 ${round(avail)} 不足以预留 ${usd}` }
    lease.reservedUsd = round(lease.reservedUsd + usd)
    this.persist()
    return { lease: { ...lease } }
  }

  /** 结算：预留转实际支出（usd 可小于预留额，差额释放）。 */
  settle(leaseId: string, usd: number): { lease: BudgetLease | null; reason?: string } {
    if (!(usd >= 0)) return { lease: null, reason: '结算额必须 ≥ 0' }
    this.reapExpired()
    const lease = this.load().get(leaseId)
    if (!lease || lease.revoked || lease.expiresAt <= this.now()) {
      return { lease: null, reason: `租约不存在、已撤销或已过期：${leaseId}` }
    }
    const release = Math.min(lease.reservedUsd, usd)
    lease.reservedUsd = round(lease.reservedUsd - release)
    lease.spentUsd = round(lease.spentUsd + usd)
    this.persist()
    return { lease: { ...lease } }
  }

  /** 撤销：释放自身预留并结清父代管份额；默认按后序（先子后父）级联关闭仍活跃子孙。 */
  revoke(leaseId: string, cascade = true): { revoked: string[] | null; reason?: string } {
    this.reapExpired()
    const loaded = this.load()
    const lease = loaded.get(leaseId)
    if (!lease) return { revoked: null, reason: `租约不存在：${leaseId}` }
    const revoked: string[] = []
    const visited = new Set<string>()
    const visit = (id: string): void => {
      if (visited.has(id)) return
      visited.add(id)
      const item = loaded.get(id)
      if (!item) return
      // 后序遍历（先所有子代、后当前节点）：子花费先汇总进父，父关闭时一次性上报，不丢也不双算。
      if (cascade) {
        for (const child of [...loaded.values()]) {
          if (child.parentLeaseId === id) visit(child.leaseId)
        }
      }
      if (item.revoked) return
      this.closeLease(loaded, item)
      revoked.push(id)
    }
    visit(leaseId)
    if (revoked.length > 0) this.persist()
    return { revoked }
  }

  /** 活跃租约的未结算预留总额（按用户/档案过滤；预算判定用）。 */
  reservedUsdFor(userId?: string, profileId?: string): number {
    this.reapExpired()
    const loaded = this.load()
    const now = this.now()
    const matches = (l: BudgetLease): boolean => {
      if (userId && l.userId && l.userId !== userId) return false
      if (profileId && l.profileId && l.profileId !== profileId) return false
      return true
    }
    const active = (l: BudgetLease): boolean => !l.revoked && l.expiresAt > now
    let total = 0
    for (const lease of this.list()) {
      if (!matches(lease)) continue
      const parent = lease.parentLeaseId ? loaded.get(lease.parentLeaseId) : undefined
      // 父活跃、父自身计入本次查询维度且子未另绑不同 userId 时，子预留已被父代管份额覆盖，跳过子防双算；
      // 父已关闭/过期或不同用户维度时子按自付预留单独计入（L064 D4）。
      if (
        parent &&
        active(parent) &&
        matches(parent) &&
        (!lease.userId || lease.userId === parent.userId)
      ) {
        continue
      }
      total += lease.reservedUsd
    }
    return round(total)
  }

  size(): number {
    return this.load().size
  }

  /** 关闭结清单一出口（撤销与到期共用）：关自身、向尚未关闭的父释放代管份额并转入子已花额，只结清一次。 */
  private closeLease(loaded: Map<string, BudgetLease>, item: BudgetLease): void {
    if (item.revoked) return
    // 过期视同关闭并释放父代管份额：revoked=true 统一表示不再活跃、不可再写。
    item.revoked = true
    item.reservedUsd = 0
    if (item.parentLeaseId) {
      const parent = loaded.get(item.parentLeaseId)
      // 父仍开启（含同批后序结清中尚未轮到关闭的父）才向上结清；父已关闭则其账内份额已随父关闭释放，不回写死账。
      if (parent && !parent.revoked) {
        const share = item.parentShareUsd ?? item.limitUsd
        parent.reservedUsd = round(Math.max(0, parent.reservedUsd - share))
        parent.spentUsd = round(parent.spentUsd + item.spentUsd)
      }
    }
    item.parentShareUsd = 0
  }

  /** 到期惰性结清：只关自身 expiresAt <= now 的非撤销租约（非级联），无到期项时不写盘。 */
  private reapExpired(): void {
    const loaded = this.load()
    const now = this.now()
    const expired = [...loaded.values()].filter((l) => !l.revoked && l.expiresAt <= now)
    if (expired.length === 0) return
    // 按深度自底向上（后序）结清同批到期项：多级同时到期时子先结给父，再由父汇总给祖父。
    const withDepth = expired.map((l) => ({ l, depth: this.depthOf(loaded, l.leaseId) }))
    withDepth.sort((a, b) => b.depth - a.depth)
    for (const { l } of withDepth) this.closeLease(loaded, l)
    this.persist()
  }

  private depthOf(loaded: Map<string, BudgetLease>, id: string): number {
    let depth = 0
    let cur = loaded.get(id)
    while (cur && cur.parentLeaseId && depth <= loaded.size) {
      const parent = loaded.get(cur.parentLeaseId)
      if (!parent) break
      depth += 1
      cur = parent
    }
    return depth
  }

  private load(): Map<string, BudgetLease> {
    const path = this.resolvePath()
    if (this.leases && this.loadedPath === path) return this.leases
    const out = new Map<string, BudgetLease>()
    try {
      if (existsSync(path)) {
        const parsed = JSON.parse(readFileSync(path, 'utf8')) as Partial<LeaseFile>
        for (const lease of parsed.leases ?? []) {
          if (lease && typeof lease.leaseId === 'string') out.set(lease.leaseId, lease)
        }
      }
    } catch { /* 损坏账本按空账处理：预算退回只观测，不影响业务 */ }
    this.leases = out
    this.loadedPath = path
    return out
  }

  private persist(): void {
    if (!this.leases) return
    const path = this.resolvePath()
    try {
      mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
      const payload: LeaseFile = { version: 1, leases: [...this.leases.values()] }
      atomicWriteJson(path, payload)
    } catch { /* 写失败不阻断业务；调用方看到的是旧账 */ }
  }
}

function round(n: number): number {
  return Math.round(n * 1e6) / 1e6
}

let sharedStore: BudgetLeaseStore | null = null

export function sharedBudgetLeaseStore(): BudgetLeaseStore {
  if (!sharedStore) sharedStore = new BudgetLeaseStore()
  return sharedStore
}

export function _resetBudgetLeaseStoreForTests(): void {
  sharedStore = null
}
