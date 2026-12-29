// overlay/custom/server/agentidentity/agent-identity.ts
// agent 身份与委托链台账（P10，2026-10-04 九源轮）。
//
// 出处：EqualAI 治理报告解读文的作者补强——"智能体治理的核心是身份、权限、
// 工具、记忆、审计"；每个智能体应有唯一身份/最小权限/委托链/可撤销凭证/
// 全链路审计。本仓现状：审批有 owner 归属、矩阵有 roster，但没有
// "这个 agent 是谁、替谁行动、凭证可不可撤"的单一台账。
//
// 定位（诚实边界）：这是**台账层**——登记/委托/撤销/审计四动作落 JSON
// 存储并进 approval-log 同款 append-only 事件流；**不接线鉴权**（现有
// 网关/JWT 鉴权面不动），凭证状态只是记录不是 enforcement。接线属后续轮。
// 例外：工具白名单与收到的委托范围经执法门在工具调用前裁决，且只对绑定了
// 运行档案（runtimeBindings.profiles）的身份生效（2026-12-28）。
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'fs'
import { join } from 'path'
import { atomicWriteJson } from '../lib/fs-store'
import { underWebUi } from '../lib/paths'
import { listPeople, type Person } from './people'
import {
  cardGaps, cardRevision, isScopeExpansion, normalizeRiskTier, readiness, scopeSnapshotOf, validateCard,
  type ResponsibilityCard, type ReadinessItem, type ScopeSnapshot,
} from './responsibility'
import { listJudgments } from './judgments'
import { canTransition, expansionOf, normalizeLifecycle, stageOf, type Lifecycle, type TransitionInput } from './lifecycle'
import { al5Configured, rosterGaps, type RosterGap } from './roster-gaps'

export type IdentityKind = 'human' | 'agent' | 'bot' | 'service'
export type CredentialStatus = 'active' | 'revoked'
export type CredentialKind = 'api-key' | 'jwt' | 'matrix-account' | 'token' | 'none'

export interface CredentialRecord {
  kind: CredentialKind
  label: string
  status: CredentialStatus
  /** 撤销时间（active 时缺省） */
  revokedAt?: number
  revokedBy?: string
  note?: string
}

export interface DelegationRecord {
  /** 委托 id（did-序号） */
  id: string
  from: string
  to: string
  /** 委托范围（自然语言，如"代表我在 #dev 房间执行构建命令"） */
  scope: string
  /** 结构化工具白名单（2026-10-18：唯一可执行的委托范围；空=只写了自然语言 scope）。 */
  toolAllowlist?: string[]
  grantedAt: number
  grantedBy: string
  expiresAt?: number
  revokedAt?: number
  revokedBy?: string
}

/** 能力边界（设计意图）：被造来做什么、明确不做什么。与 toolAllowlist 的「许可」正交——
 *  能力边界写宽不等于权限放宽，两者分别维护（2026-11-05 组织治理能力批，户口五要素补齐）。 */
export interface CapabilityBoundary {
  can: string[]
  cannot: string[]
}

/** 审计要求：抽样比例与留存期。凭证可撤销 ≠ 有审计要求，两件事分别登记。 */
export interface AuditRequirement {
  /** 抽样审计比例 0..1 */
  sampling: number
  /** 留存天数 */
  retentionDays: number
  note?: string
}

/** 运行时绑定（2026-11-24 数字员工批一）：执行单元显式绑定的运行时目标。
 *  agents=派单目标名（@提及用的名字），matrixAccounts=Matrix 账号全形。
 *  profiles=运行档案名（2026-12-28，规格 2026-12-27-l063-pending-absorb-landing）：执法门按
 *  运行上下文的 profileId 对它取身份——只有绑定了档案的身份，工具调用才按它的工具白名单与
 *  收到的委托范围裁决；没绑定的身份不参与身份裁决（登录账号的 userId 与台账的键对不上，
 *  此前按 userId 取身份在线上取不到任何人）。
 *  缺省=未绑定，不受派单门约束（存量身份不回填，见规格 D1/D11）；三个数组都空时整个键不落。 */
export interface RuntimeBindings {
  agents?: string[]
  matrixAccounts?: string[]
  profiles?: string[]
}

export interface AgentIdentity {
  /** 身份 id（aid-序号；稳定主键） */
  id: string
  name: string
  kind: IdentityKind
  /** 责任人（谁为这个身份的行为负责） */
  owner: string
  /** 工具白名单（空=未声明，不等于无限制） */
  toolAllowlist: string[]
  /** 能力边界（2026-11-05 起；存量身份可缺，缺口由 rosterGaps 报出） */
  capabilityBoundary?: CapabilityBoundary
  /** 审计要求（2026-11-05 起；存量身份可缺） */
  auditRequirement?: AuditRequirement
  /** 责任卡（2026-11-06 起）：任务边界之外的追责要素；存量身份可缺，缺口由 cardGaps 报出 */
  responsibilityCard?: ResponsibilityCard
  /** 五阶段生命周期（2026-11-06 起）：缺省按 registered 展示，不批量回填 */
  lifecycle?: Lifecycle
  /** 运行时绑定（2026-11-24 起）：存量身份可缺；同一目标只能被一个身份绑定 */
  runtimeBindings?: RuntimeBindings
  credentials: CredentialRecord[]
  delegations: DelegationRecord[]
  createdAt: number
  updatedAt: number
}

export interface IdentityEvent {
  ts: number
  actor: string
  action: 'register' | 'update' | 'delegate' | 'revoke-delegation' | 'revoke-credential' | 'add-credential'
  targetId: string
  detail: string
}

// ── 存储（approval-store 同款约定：env 显式 > ~/.hermes-web-ui/）──

function storeDir(): string {
  const env = process.env.AGENT_IDENTITY_STORE?.trim()
  if (env) return env
  return underWebUi('agent-identity')
}

function storePath(): string {
  return join(storeDir(), 'identities.json')
}

function eventLogPath(): string {
  return join(storeDir(), 'events.jsonl')
}

/** 台账文件的状态。首装时目录都不在；目录在而文件不在，是首装之外的情形（文件被删、卷没挂上、只建了目录、
 *  只用过同目录的人员册与裁决记录）。读侧一律按空账处理（不牵连只读面）；执法门据 identityLedgerProfileBoundEver
 *  与进程内痕迹决定是按空账放行还是按不可读默认拒（2026-12-28，规格 2026-12-28-identity-ledger-missing-deny）。 */
export function identityLedgerFileState(): 'absent-dir' | 'missing-file' | 'present' {
  if (existsSync(storePath())) return 'present'
  return existsSync(storeDir()) ? 'missing-file' : 'absent-dir'
}

/** 「绑定过运行档案」的落盘标记：台账目录里的一行时间戳，首次出现绑定运行档案的身份时写，此后不清
 *  （解绑了也留着——绑定过的部署丢了台账，按不可读处理）。执法门据它区分「丢了有约束的账」与「从没约束可丢」。
 *  不拿事件流当痕迹：事件流记的是登记与委托，本机默认台账就是「登记了十几个身份、一个都没绑定」的形态，
 *  拿它当痕迹会让这种部署丢文件时全拒，而实际没有任何约束可丢（2026-12-28 独立审查 A4）。 */
function profileBindingMarkerPath(): string {
  return join(storeDir(), 'profile-binding.ever')
}

export function identityLedgerProfileBoundEver(): boolean {
  return existsSync(profileBindingMarkerPath())
}

/** 落标记。已存在或写不了（只读介质）都不抛——写不了时只剩进程内痕迹那一层。 */
export function markIdentityProfileBoundEver(): void {
  try {
    if (identityLedgerProfileBoundEver()) return
    mkdirSync(storeDir(), { recursive: true })
    writeFileSync(profileBindingMarkerPath(), `${new Date().toISOString()}\n`, { flag: 'wx' })
  } catch { /* 已存在或写不了：fail-soft */ }
}

interface StoreShape { identities: AgentIdentity[]; nextSeq: number; nextDelegationSeq: number }

function readStore(): StoreShape {
  let raw: Partial<StoreShape>
  try {
    raw = JSON.parse(readFileSync(storePath(), 'utf8')) as Partial<StoreShape>
  } catch (e) {
    // 仅"首装无文件"按空账处理；损坏/占用/权限错误如实上抛（500）——静默当空账
    // 会让下一次写的全量 writeStore 把既有台账整体覆写清零（24h 审查补）
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') {
      return { identities: [], nextSeq: 1, nextDelegationSeq: 1 }
    }
    throw e
  }
  return {
    identities: Array.isArray(raw.identities) ? raw.identities : [],
    nextSeq: typeof raw.nextSeq === 'number' ? raw.nextSeq : 1,
    nextDelegationSeq: typeof raw.nextDelegationSeq === 'number' ? raw.nextDelegationSeq : 1,
  }
}

function writeStore(store: StoreShape): void {
  mkdirSync(storeDir(), { recursive: true })
  const file = storePath()
  atomicWriteJson(file, store)
  // 落盘痕迹跟着写操作走：账里只要有一个身份绑定了运行档案，就留下标记（登记了但没绑定的不算）
  if (store.identities.some((i) => (i.runtimeBindings?.profiles ?? []).length > 0)) markIdentityProfileBoundEver()
}

function appendEvent(event: Omit<IdentityEvent, 'ts'> & { ts?: number }): void {
  try {
    mkdirSync(storeDir(), { recursive: true })
    const entry = { ts: event.ts ?? Date.now(), ...event }
    // 环境变量可关闭事件流（测试隔离）；身份台账本体仍写
    if (process.env.AGENT_IDENTITY_NO_EVENTS === '1') return
    writeFileSync(eventLogPath(), JSON.stringify(entry) + '\n', { flag: 'a' })
  } catch { /* 事件流失败不阻断主链路（fail-soft） */ }
}

// ── 校验纯函数 ──

export function validateIdentityInput(input: Partial<AgentIdentity> & { name?: unknown; owner?: unknown; kind?: unknown }): string[] {
  const problems: string[] = []
  if (typeof input.name !== 'string' || !input.name.trim() || input.name.trim().length > 64) {
    problems.push('name 必填（≤64 字符）')
  }
  if (typeof input.owner !== 'string' || !input.owner.trim()) problems.push('owner 必填（责任人）')
  if (input.kind !== undefined && !['human', 'agent', 'bot', 'service'].includes(String(input.kind))) {
    problems.push('kind 须为 human|agent|bot|service')
  }
  if (input.toolAllowlist !== undefined && !Array.isArray(input.toolAllowlist)) problems.push('toolAllowlist 须为字符串数组')
  return problems
}

const BINDING_KEYS = ['agents', 'matrixAccounts', 'profiles'] as const

/** 运行时绑定的字段规范化：去空白、去重，空数组不保留。未传=未声明（空绑定）；
 *  非对象、字段不是数组或元素非字符串一律拒绝——畸形值落账会让派单门按错位的目标匹配。 */
export function normalizeRuntimeBindings(
  raw: unknown,
): { ok: true; bindings: RuntimeBindings } | { ok: false; problems: string[] } {
  if (raw === undefined) return { ok: true, bindings: {} }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, problems: ['runtimeBindings 须为对象（{ agents?, matrixAccounts?, profiles? }）'] }
  }
  const problems: string[] = []
  const bindings: RuntimeBindings = {}
  // 未知键（多为拼错的合法键）显式拒绝，不静默忽略——绑定是派单门的开关，
  // 拼错被当成未绑定会让操作者误以为已生效，门实际不拦。
  for (const key of Object.keys(raw)) {
    if (!(BINDING_KEYS as readonly string[]).includes(key)) {
      problems.push(`runtimeBindings 含未知键：${key}（合法键：${BINDING_KEYS.join('、')}）`)
    }
  }
  for (const key of BINDING_KEYS) {
    const value = (raw as Record<string, unknown>)[key]
    if (value === undefined) continue
    if (!Array.isArray(value) || value.some((v) => typeof v !== 'string')) {
      problems.push(`runtimeBindings.${key} 须为字符串数组`)
      continue
    }
    const targets: string[] = []
    for (const v of value) {
      const target = v.trim()
      if (target && !targets.includes(target)) targets.push(target)
    }
    if (targets.length) bindings[key] = targets
  }
  return problems.length ? { ok: false, problems } : { ok: true, bindings }
}

/** 绑定唯一性：同一数组内一个目标只能被一个身份绑定——派单门按目标反查身份，重复即无法
 *  确定信谁；执法门同样按运行档案名反查身份，一个档案绑到两个身份就判不出该按谁的白名单裁决。
 *  各数组各比各的：派单目标名、Matrix 账号全形、运行档案名是三套目标，门按目标种类分别查找。
 *  自身不计，改绑到自己已占的目标是幂等更新。 */
function bindingConflicts(identities: AgentIdentity[], selfId: string | undefined, bindings: RuntimeBindings): string[] {
  const problems: string[] = []
  for (const other of identities) {
    if (other.id === selfId) continue
    for (const key of BINDING_KEYS) {
      for (const target of bindings[key] ?? []) {
        if (other.runtimeBindings?.[key]?.includes(target)) {
          problems.push(`运行时目标已被身份 ${other.id}（${other.name}）绑定：${target}`)
        }
      }
    }
  }
  return problems
}

// ── 域操作（读=快照；写=校验+落盘+事件）──

export function listIdentities(): AgentIdentity[] {
  return readStore().identities.map((i) => ({ ...i }))
}

export function getIdentity(id: string): AgentIdentity | null {
  return readStore().identities.find((i) => i.id === id) ?? null
}

// rosterGaps / rosterStatus / RosterGap / RosterField 已下沉至 ./roster-gaps（2026-11-27：准入并查户口须复用该判定，
// 本文件已依赖 lifecycle，原地保留会成环）。此处重新导出，既有消费方的导入路径不变。
export { rosterGaps, rosterStatus, type RosterField, type RosterGap } from './roster-gaps'

export interface RosterGapRow {
  id: string
  name: string
  kind: IdentityKind
  status: 'complete' | 'blocked'
  gaps: RosterGap[]
}

/** 全量户口体检（读侧）。只读，不改身份。 */
export function listRosterGaps(): { total: number; blocked: number; rows: RosterGapRow[] } {
  const identities = readStore().identities
  const rows: RosterGapRow[] = identities.map((i) => {
    const gaps = rosterGaps(i)
    return { id: i.id, name: i.name, kind: i.kind, status: gaps.length === 0 ? 'complete' : 'blocked', gaps }
  })
  return {
    total: rows.length,
    blocked: rows.filter((r) => r.status === 'blocked').length,
    rows,
  }
}

export function registerIdentity(
  input: {
    name: string
    kind: IdentityKind
    owner: string
    toolAllowlist?: string[]
    capabilityBoundary?: CapabilityBoundary
    auditRequirement?: AuditRequirement
    runtimeBindings?: RuntimeBindings
  },
  actor: string,
): { ok: true; identity: AgentIdentity } | { ok: false; problems: string[] } {
  const problems = validateIdentityInput(input)
  if (problems.length) return { ok: false, problems }
  const store = readStore()
  if (store.identities.some((i) => i.name === input.name.trim())) {
    return { ok: false, problems: [`同名身份已存在：${input.name.trim()}（身份名唯一，复用请走 update）`] }
  }
  // 运行时绑定：未传不写该键（存量注册结果不变）；传了先规范化再查唯一性，都过才落盘
  let bindings: RuntimeBindings | undefined
  if (input.runtimeBindings !== undefined) {
    const normalized = normalizeRuntimeBindings(input.runtimeBindings)
    if (!normalized.ok) return { ok: false, problems: normalized.problems }
    const conflicts = bindingConflicts(store.identities, undefined, normalized.bindings)
    if (conflicts.length) return { ok: false, problems: conflicts }
    bindings = Object.keys(normalized.bindings).length ? normalized.bindings : undefined
  }
  const now = Date.now()
  const identity: AgentIdentity = {
    id: `aid-${String(store.nextSeq).padStart(3, '0')}`,
    name: input.name.trim(),
    kind: input.kind,
    owner: input.owner.trim(),
    toolAllowlist: input.toolAllowlist ?? [],
    ...(input.capabilityBoundary ? { capabilityBoundary: normalizeBoundary(input.capabilityBoundary) } : {}),
    ...(input.auditRequirement ? { auditRequirement: normalizeAudit(input.auditRequirement) } : {}),
    ...(bindings ? { runtimeBindings: bindings } : {}),
    credentials: [],
    delegations: [],
    createdAt: now,
    updatedAt: now,
  }
  store.nextSeq += 1
  store.identities.push(identity)
  writeStore(store)
  const gaps = rosterGaps(identity)
  appendEvent({
    actor,
    action: 'register',
    targetId: identity.id,
    detail: `${identity.name}（${identity.kind}，owner=${identity.owner}）`
      + (gaps.length ? `｜户口不齐：${gaps.map((g) => g.field).join(',')}` : ''),
  })
  return { ok: true, identity }
}

/** 能力边界/审计要求的字段规范化（空白项剔除、比例夹取到 0..1）。 */
function normalizeBoundary(b: CapabilityBoundary): CapabilityBoundary {
  const clean = (xs: unknown): string[] => (Array.isArray(xs) ? xs.map(String).map((s) => s.trim()).filter(Boolean) : [])
  return { can: clean(b.can), cannot: clean(b.cannot) }
}

function normalizeAudit(a: AuditRequirement): AuditRequirement {
  const sampling = Number.isFinite(a.sampling) ? Math.min(1, Math.max(0, a.sampling)) : 0
  const retentionDays = Number.isFinite(a.retentionDays) && a.retentionDays > 0 ? Math.floor(a.retentionDays) : 0
  return { sampling, retentionDays, ...(a.note ? { note: a.note } : {}) }
}

/** 写路径共用：范围写入后与写前快照比对，命中扩权即把已准入／运行中的单元转入变更态。
 *  责任卡保存与户口更新两条写路径都必须调用——只堵一条，另一条就能绕过扩权门。
 *  已在变更态：不追加事件、不覆盖快照（基线以首次进入变更时为准）。
 *  registered 态：尚未准入，无所谓「扩权」，不转。 */
function enterChangingIfExpanded(
  identity: AgentIdentity,
  lc: Lifecycle,
  before: ScopeSnapshot,
  reason: 'owner-change' | 'scope-expansion',
): void {
  if (lc.stage === 'registered' || lc.stage === 'changing' || lc.stage === 'retired') return
  const expanded = isScopeExpansion(before, scopeSnapshotOf(identity))
  if (reason === 'scope-expansion' && expanded.length === 0) return
  lc.history.push({
    from: lc.stage, to: 'changing', at: Date.now(), by: identity.responsibilityCard?.primaryOwner ?? identity.owner,
    reason, evidenceRefs: [], snapshot: before,
    ...(expanded.length ? { expansion: expanded } : {}),
  })
  lc.stage = 'changing'
}

export function updateIdentity(
  id: string,
  patch: {
    owner?: string
    toolAllowlist?: string[]
    kind?: IdentityKind
    capabilityBoundary?: CapabilityBoundary
    auditRequirement?: AuditRequirement
    runtimeBindings?: RuntimeBindings
  },
  actor: string,
): { ok: true; identity: AgentIdentity } | { ok: false; problems: string[] } {
  const store = readStore()
  const identity = store.identities.find((i) => i.id === id)
  if (!identity) return { ok: false, problems: [`身份不存在：${id}`] }
  // 户口写前快照：能力边界与工具白名单是范围维度，改宽属扩权
  const before = scopeSnapshotOf(identity)
  if (patch.owner !== undefined) {
    if (typeof patch.owner !== 'string' || !patch.owner.trim()) return { ok: false, problems: ['owner 必填'] }
    identity.owner = patch.owner.trim()
  }
  if (patch.toolAllowlist !== undefined) {
    if (!Array.isArray(patch.toolAllowlist)) return { ok: false, problems: ['toolAllowlist 须为字符串数组'] }
    identity.toolAllowlist = patch.toolAllowlist.map(String)
  }
  if (patch.kind !== undefined) {
    if (!['human', 'agent', 'bot', 'service'].includes(patch.kind)) return { ok: false, problems: ['kind 非法'] }
    identity.kind = patch.kind
  }
  if (patch.capabilityBoundary !== undefined) {
    identity.capabilityBoundary = normalizeBoundary(patch.capabilityBoundary)
  }
  if (patch.auditRequirement !== undefined) {
    identity.auditRequirement = normalizeAudit(patch.auditRequirement)
  }
  if (patch.runtimeBindings !== undefined) {
    const normalized = normalizeRuntimeBindings(patch.runtimeBindings)
    if (!normalized.ok) return { ok: false, problems: normalized.problems }
    const conflicts = bindingConflicts(store.identities, id, normalized.bindings)
    if (conflicts.length) return { ok: false, problems: conflicts }
    // 整体替换（同 mxids 口径，不猜合并意图）：空绑定=解绑，删键并释放目标
    if (Object.keys(normalized.bindings).length) identity.runtimeBindings = normalized.bindings
    else delete identity.runtimeBindings
  }
  const lc = normalizeLifecycle(identity.lifecycle)
  enterChangingIfExpanded(identity, lc, before, 'scope-expansion')
  identity.lifecycle = lc
  identity.updatedAt = Date.now()
  writeStore(store)
  appendEvent({ actor, action: 'update', targetId: id, detail: JSON.stringify(patch) })
  return { ok: true, identity: { ...identity } }
}

export function addCredential(
  id: string,
  cred: { kind: CredentialKind; label: string; note?: string },
  actor: string,
): { ok: true; identity: AgentIdentity } | { ok: false; problems: string[] } {
  const store = readStore()
  const identity = store.identities.find((i) => i.id === id)
  if (!identity) return { ok: false, problems: [`身份不存在：${id}`] }
  if (!cred.kind || !cred.label?.trim()) return { ok: false, problems: ['credential 须含 kind 与 label'] }
  if (identity.credentials.some((c) => c.label === cred.label.trim() && c.status === 'active')) {
    return { ok: false, problems: [`同名 active 凭证已存在：${cred.label.trim()}`] }
  }
  identity.credentials.push({ kind: cred.kind, label: cred.label.trim(), status: 'active', note: cred.note })
  identity.updatedAt = Date.now()
  writeStore(store)
  appendEvent({ actor, action: 'add-credential', targetId: id, detail: `${cred.kind}:${cred.label}` })
  return { ok: true, identity: { ...identity } }
}

export function revokeCredential(id: string, label: string, actor: string): { ok: true; identity: AgentIdentity } | { ok: false; problems: string[] } {
  const store = readStore()
  const identity = store.identities.find((i) => i.id === id)
  if (!identity) return { ok: false, problems: [`身份不存在：${id}`] }
  const cred = identity.credentials.find((c) => c.label === label && c.status === 'active')
  if (!cred) return { ok: false, problems: [`active 凭证不存在：${label}`] }
  cred.status = 'revoked'
  cred.revokedAt = Date.now()
  cred.revokedBy = actor
  identity.updatedAt = Date.now()
  writeStore(store)
  appendEvent({ actor, action: 'revoke-credential', targetId: id, detail: label })
  return { ok: true, identity: { ...identity } }
}

/**
 * 委托清单的校验问题，没有问题返回空数组。结构化清单须落在受托方自身的工具白名单内（2026-12-28，
 * 规格 2026-12-27-l063-pending-absorb-landing）：执法取交集，清单里有受托方白名单不覆盖的工具时，
 * 交集为空会把受托方在委托有效期内锁死。受托方未声明白名单时无从比较（执法只按委托范围），不校验。
 */
function delegationAllowlistProblems(toolAllowlist: string[] | undefined, target: AgentIdentity): string[] {
  if (toolAllowlist === undefined) return []
  if (!Array.isArray(toolAllowlist) || toolAllowlist.some((t) => typeof t !== 'string' || !t.trim())) {
    return ['toolAllowlist 须为非空字符串数组']
  }
  if (toolAllowlist.length === 0 || target.toolAllowlist.length === 0) return []
  const outside = toolAllowlist.map((t) => t.trim()).filter((t) => !patternWithinAllowlist(t, target.toolAllowlist))
  return outside.length
    ? [`委托清单超出受托方 ${target.name}（${target.id}）自身的工具白名单：${outside.join('、')}——交集为空会把受托方锁死；先调宽受托方白名单，或把委托清单收窄到其内`]
    : []
}

export function delegate(
  id: string,
  input: { to: string; scope: string; expiresAt?: number; toolAllowlist?: string[] },
  actor: string,
): { ok: true; delegation: DelegationRecord } | { ok: false; problems: string[] } {
  const store = readStore()
  const identity = store.identities.find((i) => i.id === id)
  if (!identity) return { ok: false, problems: [`委托来源身份不存在：${id}`] }
  if (!input.to?.trim() || !input.scope?.trim()) return { ok: false, problems: ['to 与 scope 必填'] }
  // 委托目标归一为稳定主键 id（UI 接受"身份名或 id"输入；链查询按 id 解析——
  // 存名字会让 byId 解析断链，委托"存在"却从不延伸路径，审计面静默缺数）
  const target = store.identities.find((i) => i.id === input.to || i.name === input.to)
  if (!target) {
    return { ok: false, problems: [`委托目标身份不存在：${input.to}（先登记再委托）`] }
  }
  const allowlistProblems = delegationAllowlistProblems(input.toolAllowlist, target)
  if (allowlistProblems.length) return { ok: false, problems: allowlistProblems }
  const delegation: DelegationRecord = {
    id: `did-${String(store.nextDelegationSeq).padStart(3, '0')}`,
    from: identity.id,
    to: target.id,
    scope: input.scope.trim(),
    ...(input.toolAllowlist?.length ? { toolAllowlist: input.toolAllowlist.map((t) => t.trim()) } : {}),
    grantedAt: Date.now(),
    grantedBy: actor,
    expiresAt: input.expiresAt,
  }
  store.nextDelegationSeq += 1
  identity.delegations.push(delegation)
  identity.updatedAt = Date.now()
  writeStore(store)
  appendEvent({ actor, action: 'delegate', targetId: id, detail: `${identity.id}→${target.id}（${target.name}）：${input.scope}` })
  return { ok: true, delegation }
}

export function revokeDelegation(id: string, delegationId: string, actor: string): { ok: true } | { ok: false; problems: string[] } {
  const store = readStore()
  const identity = store.identities.find((i) => i.id === id)
  if (!identity) return { ok: false, problems: [`身份不存在：${id}`] }
  const d = identity.delegations.find((x) => x.id === delegationId && !x.revokedAt)
  if (!d) return { ok: false, problems: [`未撤销的委托不存在：${delegationId}`] }
  d.revokedAt = Date.now()
  d.revokedBy = actor
  identity.updatedAt = Date.now()
  writeStore(store)
  appendEvent({ actor, action: 'revoke-delegation', targetId: id, detail: delegationId })
  return { ok: true }
}

/**
 * 出向委托（该身份授出的）的结构化工具白名单并集（2026-10-18）。只供审计与台账查询：
 * 执法不读它——委托记录存在委托方名下，按它裁决会把委托方用自己授出的清单限住、受托方却
 * 不受约束（吸收总账 P284）。执法与读模型取受托方范围一律用 incomingDelegationToolAllowlists。
 * 自然语言 scope 不参与机读裁决（无法可靠解析）。
 */
export function activeDelegationToolAllowlist(identity: AgentIdentity, now = Date.now()): string[] {
  const active = identity.delegations.filter(
    (d) => !d.revokedAt && (!d.expiresAt || d.expiresAt > now) && Array.isArray(d.toolAllowlist) && d.toolAllowlist.length > 0,
  )
  const set = new Set<string>()
  for (const d of active) for (const t of d.toolAllowlist ?? []) set.add(t)
  return [...set]
}

/**
 * 入向委托的工具白名单并集，按受托方 id 归集（2026-12-28，规格 2026-12-27-l063-pending-absorb-landing）。
 * 委托记录存在委托方名下（delegate() 只写授出方），受托方的范围须按 to 反查：执法门口径是
 * 「调用者的范围＝自身 allowlist ∩ 它收到的活跃结构化委托并集」，委托方授出后不受自己授出的
 * 清单约束。只取一跳（转委托只看直接授给它的那条）；过期与已撤销剔除；只写自然语言 scope
 * 的不参与；历史行的 to 可能存身份名，按 id 优先、名字其次解析。
 */
export function incomingDelegationToolAllowlists(identities: AgentIdentity[], now = Date.now()): Map<string, string[]> {
  const byId = new Map(identities.map((i) => [i.id, i]))
  const byName = new Map(identities.map((i) => [i.name, i]))
  const incoming = new Map<string, Set<string>>()
  for (const grantor of identities) {
    for (const d of grantor.delegations) {
      if (d.revokedAt) continue
      if (d.expiresAt !== undefined && d.expiresAt <= now) continue
      if (!Array.isArray(d.toolAllowlist) || d.toolAllowlist.length === 0) continue
      const target = byId.get(d.to) ?? byName.get(d.to)
      if (!target) continue
      const set = incoming.get(target.id) ?? new Set<string>()
      for (const t of d.toolAllowlist) set.add(t)
      incoming.set(target.id, set)
    }
  }
  return new Map([...incoming].map(([id, set]) => [id, [...set]]))
}

/** 清单项是否落在白名单内：精确名须被白名单的精确项或 `前缀*` 通配项放行；通配项须有同前缀
 *  或更宽的通配项覆盖（精确名盖不住一个通配）。精确名分支与执法门 toolAllowedByList 同口径，
 *  由守门测试锁定。 */
function patternWithinAllowlist(pattern: string, allowlist: string[]): boolean {
  if (!pattern) return false
  if (pattern.endsWith('*')) {
    const prefix = pattern.slice(0, -1)
    return allowlist.some((raw) => {
      const candidate = String(raw ?? '').trim()
      return candidate.endsWith('*') && prefix.startsWith(candidate.slice(0, -1))
    })
  }
  return allowlist.some((raw) => {
    const candidate = String(raw ?? '').trim()
    return candidate.endsWith('*') ? pattern.startsWith(candidate.slice(0, -1)) : candidate === pattern
  })
}

/** 委托链查询：身份 X 当前有效（未撤销未过期）的委托出边 + 可达路径（环检测）。 */
export function activeDelegationChain(id: string): { from: AgentIdentity; edges: DelegationRecord[]; paths: string[][] } {
  const store = readStore()
  const byId = new Map(store.identities.map((i) => [i.id, i]))
  // 兼容历史行：目标存了名字的委托也按名解析（新委托已在 delegate() 归一为 id）
  const byName = new Map(store.identities.map((i) => [i.name, i]))
  const resolve = (key: string): AgentIdentity | undefined => byId.get(key) ?? byName.get(key)
  const from = resolve(id) ?? null
  const now = Date.now()
  const edges: DelegationRecord[] = []
  if (from) {
    for (const d of from.delegations) {
      if (d.revokedAt) continue
      if (d.expiresAt && d.expiresAt < now) continue
      edges.push(d)
    }
  }
  // 全图 BFS 找从 id 出发的所有有效路径（防环：路径内不重复访问）
  const paths: string[][] = []
  const walk = (current: string, path: string[]): void => {
    const node = resolve(current)
    if (!node) return
    for (const d of node.delegations) {
      if (d.revokedAt || (d.expiresAt && d.expiresAt < now)) continue
      if (path.includes(d.to)) continue // 环截断
      const nextPath = [...path, d.to]
      paths.push(nextPath)
      walk(d.to, nextPath)
    }
  }
  walk(id, [id])
  return { from: from ? { ...from } : ({} as AgentIdentity), edges, paths }
}

export function listEvents(limit = 100): IdentityEvent[] {
  try {
    const lines = readFileSync(eventLogPath(), 'utf8').split('\n').filter(Boolean)
    return lines.slice(-limit).map((l) => JSON.parse(l) as IdentityEvent)
  } catch {
    return []
  }
}

/** 测试隔离：指向临时目录（每用例独立 cwd 语义）。 */
export function _useStoreDirForTests(dir: string): void {
  process.env.AGENT_IDENTITY_STORE = dir
  process.env.AGENT_IDENTITY_NO_EVENTS = '0'
}

/** 本单元的人署名记录（就绪度上下文）。读不到按「无数据源」处理：不抛、不阻断——
 *  署名记录只是就绪度的输入之一，缺了只会让就绪度更严（纠错通道、裁量保障判为未就绪），
 *  不会更松；若在此抛错，包括退出在内的全部迁移都会因此失败。 */
function safeListJudgments(id: string): ReturnType<typeof listJudgments> {
  try {
    return listJudgments(id)
  } catch {
    return []
  }
}

// ── 责任卡与五阶段生命周期（2026-11-06 第一增量）──
// 写入路径只有两条：保存责任卡、迁移生命周期。两者都校验在岗自然人与阶段守卫；
// 存量身份不批量回填，缺口由 getCardView 报出。

export function updateResponsibilityCard(
  id: string,
  card: ResponsibilityCard,
  actor: string,
  // 协作等级取 5 须有判定通过的自治刻度配置；由调用方（控制器）读出传入，本域不反向依赖 autonomygov
  opts: { al5Configured?: boolean } = {},
): { ok: boolean; problems: string[]; identity?: AgentIdentity } {
  const people = listPeople()
  const problems = validateCard(card, people, { ...opts, forSave: true })
  if (problems.length) return { ok: problems.length === 0, problems }
  const store = readStore()
  const identity = store.identities.find((i) => i.id === id)
  if (!identity) return { ok: identity !== undefined, problems: [`身份不存在：${id}`] }
  const prevOwner = identity.responsibilityCard?.primaryOwner
  // 变更前快照须在写卡之前取：此刻的身份范围才是「变更前」（写卡后风险档/协作等级已是新值）
  const before = scopeSnapshotOf(identity)
  // 签署不随请求体写入（防冒填）：HTTP 层的 cardFromBody 已丢弃该字段；域层对直接调用方
  // 传入的签署对象保持兼容（以请求传入为准，否则保留既有签署），只按新卡面指纹重算 stale。
  // 指纹不含签署与准入证据，故补登证据不会让签署失效，改卡面内容才会。
  const prevSign = identity.responsibilityCard?.businessOwnerSign
  const keptSign = card.businessOwnerSign ?? prevSign
  const { businessOwnerSign: _dropSign, ...content } = card
  const next: ResponsibilityCard = { ...(content as ResponsibilityCard) }
  if (keptSign) {
    next.businessOwnerSign = { ...keptSign, stale: cardRevision(next) !== keptSign.cardRevision }
  }
  identity.responsibilityCard = next
  const lc = normalizeLifecycle(identity.lifecycle)
  // 已准入／运行中的单元，保存卡若触及范围，必须转入变更态（重启须两条证据并过扩权判定）：
  //   - 主责任人变更：不是静默改名；
  //   - 扩权（降风险档、升协作等级）：否则运行态直接保存一张降档的卡就能绕过扩权门
  //     （独立审查阻断 1）。只改文字字段（如交付标准）不转变更态。
  // 已在变更态：不再追加事件——变更前快照以首次进入变更时为准，后到的保存不得用新快照
  // 覆盖基线，否则「变更中先扩权、再换责任人」会把此前的扩权洗掉（独立审查阻断 2）。
  const ownerChanged = Boolean(prevOwner) && prevOwner !== next.primaryOwner
  if (ownerChanged) enterChangingIfExpanded(identity, lc, before, 'owner-change')
  else enterChangingIfExpanded(identity, lc, before, 'scope-expansion')
  identity.lifecycle = lc
  identity.updatedAt = Date.now()
  writeStore(store)
  appendEvent({ actor, action: 'update', targetId: id, detail: 'responsibility-card' })
  return { ok: true, problems: [], identity: { ...identity } }
}

/** 业务负责人签署责任卡（独立动作，2026-11-24 数字员工批一）：签署人须为在岗自然人，
 *  签署绑定当前卡版本指纹；此后卡面内容变更会让签署失效（stale），须重新签署。 */
export function signResponsibilityCard(
  id: string,
  signedBy: string,
  people: Person[],
): { ok: boolean; problems: string[]; card?: ResponsibilityCard } {
  const problems: string[] = []
  const signer = people.find((p) => p.id === signedBy)
  if (!signer || !signer.active) problems.push('签署人必须是在岗自然人')
  const store = readStore()
  const identity = store.identities.find((i) => i.id === id)
  if (!identity) return { ok: false, problems: [...problems, `身份不存在：${id}`] }
  if (!identity.responsibilityCard) problems.push('责任卡未填写，无法签署')
  if (problems.length) return { ok: false, problems }
  const card = identity.responsibilityCard!
  card.businessOwnerSign = { signedBy, signedAt: Date.now(), cardRevision: cardRevision(card), stale: false }
  identity.updatedAt = Date.now()
  writeStore(store)
  appendEvent({ actor: signedBy, action: 'update', targetId: id, detail: 'card-sign' })
  return { ok: true, problems: [], card: { ...card } }
}

export function transitionIdentity(
  id: string,
  input: TransitionInput,
  actor: string,
): { ok: boolean; problems: string[]; identity?: AgentIdentity; revoked?: { credentials: number; delegationsOut: number; delegationsIn: number } } {
  const store = readStore()
  const identity = store.identities.find((i) => i.id === id)
  if (!identity) return { ok: identity !== undefined, problems: [`身份不存在：${id}`] }
  const verdict = canTransition(identity, input, listPeople(), { judgments: safeListJudgments(id), al5Configured: al5Configured() })
  if (verdict.problems.length > 0) return { ok: verdict.problems.length === 0, problems: verdict.problems }
  const lc = normalizeLifecycle(identity.lifecycle)
  const from = lc.stage
  // 进入变更时此刻的身份范围即「变更前」：先取快照再落迁移，供恢复时比对是否扩权
  const snapshot = input.to === 'changing' ? scopeSnapshotOf(identity) : undefined
  const expansionWaiver = typeof input.expansionWaiver === 'string' && input.expansionWaiver.trim()
    ? input.expansionWaiver.trim() : undefined
  // 恢复事件记下本次命中的扩权维度（与判定同口径），豁免才有据可查
  const expansion = input.to === 'running' ? expansionOf(identity) : null
  lc.history.push({
    from, to: input.to, at: Date.now(), by: input.by,
    reason: input.reason.trim(), evidenceRefs: input.evidenceRefs ?? [],
    ...(snapshot ? { snapshot } : {}),
    ...(expansion && expansion.length ? { expansion } : {}),
    ...(input.to === 'running' && expansionWaiver ? { expansionWaiver } : {}),
  })
  lc.stage = input.to
  if (input.to === 'retired') lc.exit = { ...input.exit!, confirmedAt: Date.now() }
  // 退役即撤权：同一次落盘内撤销全部 active 凭证与未撤销委托（出边+入边），逐条留事件
  let revoked: { credentials: number; delegationsOut: number; delegationsIn: number } | undefined
  if (input.to === 'retired') {
    const now = Date.now()
    let credentials = 0
    for (const c of identity.credentials) {
      if (c.status !== 'active') continue
      c.status = 'revoked'
      c.revokedAt = now
      c.revokedBy = actor
      credentials += 1
      appendEvent({ actor, action: 'revoke-credential', targetId: id, detail: `随单元退役：${c.kind}:${c.label}` })
    }
    let delegationsOut = 0
    for (const d of identity.delegations) {
      if (d.revokedAt) continue
      d.revokedAt = now
      d.revokedBy = actor
      delegationsOut += 1
      appendEvent({ actor, action: 'revoke-delegation', targetId: id, detail: `随单元退役：${d.id}（${d.from}→${d.to}）` })
    }
    let delegationsIn = 0
    for (const other of store.identities) {
      if (other.id === id) continue
      for (const d of other.delegations) {
        if (d.revokedAt || d.to !== id) continue
        d.revokedAt = now
        d.revokedBy = actor
        delegationsIn += 1
        other.updatedAt = now
        appendEvent({ actor, action: 'revoke-delegation', targetId: other.id, detail: `随单元退役：${d.id}（${d.from}→${d.to}）` })
      }
    }
    revoked = { credentials, delegationsOut, delegationsIn }
  }
  identity.lifecycle = lc
  identity.updatedAt = Date.now()
  writeStore(store)
  appendEvent({ actor, action: 'update', targetId: id, detail: `lifecycle:${from}->${input.to}` })
  return { ok: true, problems: [], identity: { ...identity }, revoked }
}

export interface CardView {
  card: ResponsibilityCard | null
  lifecycle: Lifecycle
  stage: string
  gaps: ReturnType<typeof cardGaps>
  /** 单元类型（2026-11-27）；无卡或未声明为 null */
  unitType: ResponsibilityCard['unitType'] | null
  /** 归一后的三级风险档；卡面存量旧值不改写，只在读侧映射。无卡或非法为 null */
  riskTier: ReturnType<typeof normalizeRiskTier>
  /** 协作等级；无卡或未声明为 null */
  collabLevel: ResponsibilityCard['collabLevel'] | null
  /** 五项能力就绪度（只记录，不评分）；未知与未就绪均带缺口说明 */
  readiness: ReadinessItem[]
}

export function getCardView(
  id: string,
  // 协作等级 5 的上下文：视图判定与保存判定同口径，已合法保存的等级 5 不应在视图里被报成缺口
  opts: { al5Configured?: boolean } = {},
): CardView | null {
  const identity = getIdentity(id)
  if (!identity) return null
  const lc = normalizeLifecycle(identity.lifecycle)
  const people = listPeople()
  const snapshot = scopeSnapshotOf(identity)
  return {
    card: identity.responsibilityCard ?? null,
    lifecycle: lc,
    stage: stageOf(identity),
    gaps: cardGaps(identity.responsibilityCard, people, { forAdmission: lc.stage === 'registered', al5Configured: opts.al5Configured ?? al5Configured() }),
    unitType: identity.responsibilityCard?.unitType ?? null,
    riskTier: identity.responsibilityCard ? normalizeRiskTier(identity.responsibilityCard.riskTier) : null,
    collabLevel: identity.responsibilityCard?.collabLevel ?? null,
    // 就绪度只读本单元的人署名记录；评测重测读数本层不接（无数据源即按未知）
    readiness: readiness({ snapshot, judgments: safeListJudgments(id) }),
  }
}
