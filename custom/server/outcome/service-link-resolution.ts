// custom/server/outcome/service-link-resolution.ts
// 服务链接的 IO 解析适配（FDE 批二 Task 2；spec 2026-12-02-fde-service-links-impl.md，
// 用户裁决 2026-12-02）。
//
// 定位：把「发起域 / 执行单元 / 任务运行事实」三类读盘事实收敛到一处，供控制器与
// 只读投影消费。写侧语义（事件、状态）不在这里——任务真值仍属原看板。
//
// 数据源三处（各自既有单一事实源，不复制口径）：
//   - 领域与板归属：team/shared/domain-registry.yaml（a2a/board-ownership 读模型）；
//   - 执行单元与责任卡：身份册（agentidentity；profiles 匹配按注册表原口径）；
//   - 任务与运行史：看板 SQLite（services/hermes/kanban-layout 布局解析，只读打开）。
//
// 纪律：
//   - 全部函数同步、不抛异常；单板/单源读失败 console.warn 后跳过，读空返回缺口不猜。
//   - sqlite 用 createRequire 解 node:sqlite（kanban-resolution 同款双运行时通道）：
//     服务端 ts-node（CJS）与 vitest（ESM）都能同步打开只读连接；governance 的
//     openReadonly 是异步动态 import，无法满足本模块同步读取契约（投影上下文签字）。
//   - 不缓存：serviceLinkContext 的读取器每次调用都重新读盘（评审后新 run 立即可见）。
import { createRequire } from 'node:module'
import { loadBoardOwnership, type BoardOwnershipEntry } from '../a2a/board-ownership'
import { getIdentity, listIdentities, type AgentIdentity } from '../agentidentity/agent-identity'
import { stageOf } from '../agentidentity/lifecycle'
import { activePersonIds } from '../agentidentity/people'
import { listEvidence } from '../evidence/evidence-store'
import { hermesHome } from '../lib/paths'
import { allBoardDbsOf } from '../services/hermes/kanban-layout'
import type {
  ServiceLinkProjectionContext,
  ServiceLinkReviewRole,
  ServiceLinkUnitType,
} from './service-link'

// 双运行时取 node:sqlite（kanban-resolution 同款）：解不出=读通道关闭（fail-soft）。
const nodeRequire: NodeRequire | null = (() => {
  try {
    return createRequire('/index.js')
  } catch {
    return null
  }
})()

type Stmt = { get: (...params: unknown[]) => unknown }
type Db = { prepare: (sql: string) => Stmt; close: () => void }
type DbCtor = new (path: string, options: { readOnly: boolean }) => Db

/** node:sqlite 通道（解不出=读通道整体关闭）；模块级只解一次，不按板重复 require。 */
const DatabaseSyncCtor: DbCtor | null = (() => {
  if (!nodeRequire) return null
  try {
    return (nodeRequire('node:sqlite') as { DatabaseSync: DbCtor }).DatabaseSync
  } catch {
    return null
  }
})()

/**
 * 只读连接（绝不写库）。null=node:sqlite 通道关闭；单库打不开则如实抛错，
 * 由调用方按「单板失败」warn 后继续——不能把坏库误报成读通道关闭而中断整轮枚举。
 */
function openReadonly(dbPath: string): Db | null {
  if (!DatabaseSyncCtor) return null
  return new DatabaseSyncCtor(dbPath, { readOnly: true })
}

const describeErr = (err: unknown): string => (err instanceof Error ? err.message : String(err))

function warnBoard(slug: string, err: unknown): void {
  console.warn(`[service-link-resolution] 读板 ${slug} 失败（fail-soft 试下一板）：${describeErr(err)}`)
}

/** 看板根解析序（2026-12-02 隔离走查）：HERMES_KANBAN_HOME → hermesHome()（HERMES_HOME
 *  → ~/.hermes），与 runtime/hermes_cli/kanban_db.py 的 kanban_home() 同序。部署把看板
 *  单独放到 HERMES_KANBAN_HOME 时必须走本函数——只看 HERMES_HOME 会把任务/运行事实整体
 *  读空，进而把「读不到」误报成「任务不存在/签名过期」。 */
export function kanbanRoot(): string {
  return process.env.HERMES_KANBAN_HOME?.trim() || hermesHome()
}

/** 当前部署全部看板库（业务枚举跳 `_` 归档目录；布局解析单一事实源）。 */
function boardDbs(): Array<{ slug: string; dbPath: string }> {
  try {
    return allBoardDbsOf(kanbanRoot(), { skipUnderscored: true })
  } catch {
    return []
  }
}

// ---------- 任务 → 看板 ----------

/**
 * 按 taskId 跨板定位所属看板（slug）。多板命中时按枚举序取先见（任务 id 在部署内
 * 应唯一）；坏库跳过并 warn；无命中/读通道关闭/空 id 返回 null。
 */
export function boardOfTask(taskId: string): string | null {
  const id = typeof taskId === 'string' ? taskId.trim() : ''
  if (!id) return null
  for (const { slug, dbPath } of boardDbs()) {
    let db: Db | null = null
    try {
      db = openReadonly(dbPath)
      if (!db) return null // 读通道整体关闭
      const row = db.prepare('SELECT id FROM tasks WHERE id = ?').get(id)
      if (row) return slug
    } catch (err) {
      warnBoard(slug, err)
    } finally {
      try { db?.close() } catch { /* 已关 */ }
    }
  }
  return null
}

// ---------- 发起域 ----------

export interface RequesterDomainFacts {
  requesterDomain: string
  board: string
}

/**
 * 根任务所属看板 → 注册表领域。注册表可用且该看板有登记才返回；任务不在任何板、
 * 看板未登记、注册表缺席/坏档一律 null（不猜领域）。
 */
export function resolveRequesterDomain(rootTaskId: string): RequesterDomainFacts | null {
  const board = boardOfTask(rootTaskId)
  if (!board) return null
  let report: ReturnType<typeof loadBoardOwnership>
  try {
    report = loadBoardOwnership()
  } catch {
    return null
  }
  if (!report.available) return null
  const entry = report.entries.find((e) => e.board === board)
  return entry ? { requesterDomain: entry.domain, board } : null
}

// ---------- 执行单元 ----------

export interface ExecutorUnitFacts {
  unitId: string
  name: string
  unitType: ServiceLinkUnitType
  primaryOwner: string
  reviewer: string | null
  requiredRoles: ServiceLinkReviewRole[]
}

/** 失败码（REST 侧映射 422）：读不到与不满足分开报，调用方按码给指引。 */
export type ExecutorUnitFailureCode =
  | 'domain_unknown'
  | 'unit_unknown'
  | 'unit_not_in_domain'
  | 'unit_retired'
  | 'card_missing'
  | 'owner_inactive'
  | 'reviewer_required'

export type ExecutorUnitResolution =
  | { ok: true; unit: ExecutorUnitFacts }
  | { ok: false; code: ExecutorUnitFailureCode; problem: string }

/** 注册表领域条目：缺省/坏档统一按 domain_unknown 归口（调用方只需一个「域不可用」码）。 */
function findDomainEntry(domain: string): { entry: BoardOwnershipEntry } | { failure: string } {
  let report: ReturnType<typeof loadBoardOwnership>
  try {
    report = loadBoardOwnership()
  } catch (err) {
    return { failure: `板归属正本不可读：${describeErr(err)}` }
  }
  if (!report.available) return { failure: `板归属正本不可用：${report.reason}` }
  const entry = report.entries.find((e) => e.domain === domain)
  return entry ? { entry } : { failure: `执行域不在板归属正本：${domain}` }
}

function unitTypeOf(identity: AgentIdentity): ServiceLinkUnitType {
  const raw = identity.responsibilityCard?.unitType
  // 未声明（存量卡）按 post 保守处理：缺信息不得当成单签助手型放行。
  return raw === 'assistant' || raw === 'post' ? raw : 'post'
}

type UnitIdentityLookup = { identity: AgentIdentity } | { failure: string }

/**
 * 单元身份解析：先按主键 id（getIdentity），未命中再按名称（id 或 name 等于 unitId）。
 * 名称命中多条=无法确定信谁，按 unit_unknown 拒并给出歧义说明——不猜一个。
 */
function lookupUnitIdentity(uid: string): UnitIdentityLookup {
  let byId: AgentIdentity | null
  try {
    byId = getIdentity(uid)
  } catch (err) {
    return { failure: `身份册不可读：${describeErr(err)}` }
  }
  if (byId) return { identity: byId }
  let matches: AgentIdentity[]
  try {
    matches = listIdentities().filter((i) => i.id === uid || i.name === uid)
  } catch (err) {
    return { failure: `身份册不可读：${describeErr(err)}` }
  }
  if (matches.length === 0) return { failure: `执行单元不存在：${uid}` }
  if (matches.length > 1) {
    return {
      failure: `执行单元引用歧义：${uid} 命中 ${matches.length} 个身份（${matches.map((i) => i.id).join('、')}），无法确定信谁`,
    }
  }
  return { identity: matches[0]! }
}

/**
 * 解析执行单元（domain 内 unitId，可传身份 id 或身份名）：域围栏只认注册表
 * `profiles` 的名称或身份 id——不设「名字等于 unitId」旁路，身份只能属于 profiles
 * 列出的域。按名称引用先按主键、再按名称解析（歧义拒，不猜）。
 * 校验顺序与失败码：domain_unknown → unit_unknown → unit_not_in_domain → unit_retired
 * → card_missing → owner_inactive → reviewer_required（仅 post）。
 * 任一读源失败都归入最近的可归口失败码，不抛异常、不编造在岗或复核事实。
 */
export function resolveExecutorUnit(domain: string, unitId: string): ExecutorUnitResolution {
  const fail = (code: ExecutorUnitFailureCode, problem: string): ExecutorUnitResolution =>
    ({ ok: false, code, problem })

  const d = typeof domain === 'string' ? domain.trim() : ''
  const uid = typeof unitId === 'string' ? unitId.trim() : ''
  if (!d) return fail('domain_unknown', '执行域缺失')

  const found = findDomainEntry(d)
  if ('failure' in found) return fail('domain_unknown', found.failure)
  const entry = found.entry

  if (!uid) return fail('unit_unknown', '执行单元标识缺失')
  const lookup = lookupUnitIdentity(uid)
  if ('failure' in lookup) return fail('unit_unknown', lookup.failure)
  const identity = lookup.identity

  const inDomain =
    entry.profiles.includes(identity.name) || entry.profiles.includes(identity.id)
  if (!inDomain) {
    return fail('unit_not_in_domain', `执行单元 ${identity.name}（${identity.id}）不在执行域 ${d} 的 profiles 内`)
  }

  if (stageOf(identity) === 'retired') {
    return fail('unit_retired', `执行单元已退役：${identity.name}（${identity.id}）`)
  }

  const card = identity.responsibilityCard
  if (!card) return fail('card_missing', `执行单元缺责任卡：${identity.name}（${identity.id}）`)

  let active: Set<string>
  try {
    active = activePersonIds()
  } catch (err) {
    // 在岗名单读不到就无法证明主责在岗：按缺口拒（fail-closed），不默认在岗。
    return fail('owner_inactive', `在岗自然人名单不可读：${describeErr(err)}`)
  }
  if (!active.has(card.primaryOwner)) {
    return fail('owner_inactive', `主责任人不在岗：${card.primaryOwner}（执行单元 ${identity.name}）`)
  }

  const unitType = unitTypeOf(identity)
  const reviewer = typeof card.reviewer === 'string' && card.reviewer.trim() ? card.reviewer.trim() : null
  if (unitType === 'post') {
    if (!reviewer) return fail('reviewer_required', `顶岗型执行单元须登记复核人：${identity.name}`)
    if (!active.has(reviewer)) return fail('reviewer_required', `复核人不在岗：${reviewer}（执行单元 ${identity.name}）`)
    if (reviewer === card.primaryOwner) {
      return fail('reviewer_required', `复核人不得与主责任人为同一人（顶岗型）：${reviewer}`)
    }
  }

  return {
    ok: true,
    unit: {
      unitId: identity.id,
      name: identity.name,
      unitType,
      primaryOwner: card.primaryOwner,
      reviewer,
      requiredRoles: unitType === 'assistant' ? ['primary'] : ['primary', 'reviewer'],
    },
  }
}

// ---------- 任务运行事实 ----------

export interface TaskRunFacts {
  latestRunId: string | null
  status: string | null
  evidenceCount: number
}

const emptyTaskRunFacts = (): TaskRunFacts => ({ latestRunId: null, status: null, evidenceCount: 0 })

/** 证据计数（listEvidence 既有口径；读失败按 0，不阻断运行事实）。 */
function evidenceCountOf(taskId: string): number {
  try {
    const records = listEvidence(taskId)
    return Array.isArray(records) ? records.length : 0
  } catch {
    return 0
  }
}

/**
 * 任务运行事实：最新 run（started_at 最大、同值 id 倒序）、任务状态、证据数。
 * 跨板扫描：任务行所在板优先；仅有 run 无任务行时按 run 兜底（状态 null）。
 * 单板读失败 warn 跳过；一板未命中/全部失败返回全空（不猜）。
 */
export function taskRunFacts(taskId: string): TaskRunFacts {
  const id = typeof taskId === 'string' ? taskId.trim() : ''
  if (!id) return emptyTaskRunFacts()

  let runOnlyFallback: { latestRunId: string } | null = null
  for (const { slug, dbPath } of boardDbs()) {
    let db: Db | null = null
    try {
      db = openReadonly(dbPath)
      if (!db) break // 读通道整体关闭
      const statusRow = db.prepare('SELECT status FROM tasks WHERE id = ?').get(id) as
        | { status?: unknown }
        | undefined
      const runRow = db
        .prepare('SELECT id FROM task_runs WHERE task_id = ? ORDER BY started_at DESC, id DESC LIMIT 1')
        .get(id) as { id?: unknown } | undefined
      const latestRunId =
        runRow && runRow.id !== undefined && runRow.id !== null ? String(runRow.id) : null
      const status = statusRow && typeof statusRow.status === 'string' ? statusRow.status : null
      if (status !== null) {
        return { latestRunId, status, evidenceCount: evidenceCountOf(id) }
      }
      if (latestRunId !== null && !runOnlyFallback) runOnlyFallback = { latestRunId }
    } catch (err) {
      warnBoard(slug, err)
    } finally {
      try { db?.close() } catch { /* 已关 */ }
    }
  }
  if (runOnlyFallback) {
    return { latestRunId: runOnlyFallback.latestRunId, status: null, evidenceCount: evidenceCountOf(id) }
  }
  return emptyTaskRunFacts()
}

// ---------- 投影上下文 ----------

/**
 * Task 1 投影上下文的生产实现：每次调用直接读盘（不缓存）——评审后新 run 出现
 * 立即可见，旧签署按最新 run 判 stale 才不会滞后。
 */
export function serviceLinkContext(): ServiceLinkProjectionContext {
  return {
    latestRunIdOf: (taskId: string) => taskRunFacts(taskId).latestRunId,
    taskStatusOf: (taskId: string) => taskRunFacts(taskId).status,
  }
}
