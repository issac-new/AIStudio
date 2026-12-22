// 团队上下文共享与知识编译（2026-12-22 吸收 L058）：共享类型单一事实源。
// clean-room 独立 TypeScript 实现：不复制上游 AGPL 代码或提示词文本；跨模块只用这里的类型对齐。
import type { PlatformPrincipal } from '../../platform/contracts/identity'

export type ContextKind = 'preference' | 'decision' | 'experience' | 'fact' | 'note'
export const CONTEXT_KINDS: readonly ContextKind[] = ['preference', 'decision', 'experience', 'fact', 'note']

export type ContextVisibility = 'private' | 'shared'
export type VisibilityScope = 'mine' | 'team' | 'all'

export interface SourceAnchor {
  path: string
  line: number
}

export interface ContextItem {
  id: string
  kind: ContextKind
  /** 本人私有原文（共享与撤回都不改写它）。 */
  text: string
  /** 共享时生成的脱敏副本；非属主只能看到这个字段映射来的文本。未共享/撤回后为 null。 */
  sharedText: string | null
  ownerUserId: string
  visibility: ContextVisibility
  teamKey: string | null
  sourceRef: string
  contentHash: string
  lineageKey: string
  subjectKey: string | null
  value: string | null
  ownerTag: string | null
  revision: number
  createdAt: string
  updatedAt: string
  sharedAt: string | null
  sharedBy: string | null
  unsharedAt: string | null
}

export interface PoolStoreShape {
  items: ContextItem[]
  nextSeq: number
}

export interface ActorIdentity {
  id: string
  username: string
  role: string
}

export interface ViewerContext {
  userId: string
  role: string
  isSuperAdmin: boolean
  teamKeys: string[]
  allTeams: boolean
}

export type { PlatformPrincipal }

// ---- 冲突尾注契约（M14/M15/M16）----

export type ConflictSeverity = 'high' | 'medium' | 'low'
export type ConflictState = 'fixed' | 'unfixed'
export type ConflictType = 'human_conclusion' | 'opinion' | 'fact'

export interface ContextConflict {
  match_text: string
  problem_description: string
  reason: string
  severity: ConflictSeverity
  state: ConflictState
  begin_time: number
  fix_plan: string
  fix_time: number | null
  resolution_basis: string
  conflict_type: ConflictType
  resolved_by: string
  owner: string | null
}

export type PreparePageResult =
  | { success: true; content: string; unresolvedCount: number; droppedCount: number; humanCount: number }
  | { success: false; code: string; detail: string }

export type MergePageResult =
  | { success: true; content: string; unresolvedCount: number }
  | { success: false; code: string; detail: string }

// ---- 三层摘要（M06/M07）----

export interface LayerItem {
  title: string
  summary: string
  path: string
  startLine: number
  endLine: number
  /** 来源标签条目（非文件行号锚点）置 true 时 L1 只显示来源标签，不拼占位行号。 */
  omitLineSuffix?: boolean
  group?: string
  updatedAtMs?: number | null
}

export interface LayersView {
  l0: string
  l1: string
  l2Refs: Array<{ path: string; startLine: number; endLine: number }>
  maintenance: 'auto' | 'manual'
  l0Chars: number
  l1Chars: number
  sourceCount: number
  truncatedL1: boolean
  invalidAnchors: number
  effectiveDetail: 'abstract' | 'overview'
}

export type OverviewRefreshAction = 'refresh-now' | 'noop' | 'mark-pending'

// ---- 跨源裁决（M16）----

export interface ClaimInput {
  id: string
  subjectKey: string
  value: string
  statement: string
  sourceRef: SourceAnchor
  supersedes?: string[]
  statusTier?: 'draft' | 'final'
  ownerTag?: string | null
  hasHumanFix?: boolean
}

export interface ClaimGroupResult {
  subjectKey: string
  resolved: boolean
  chosenClaimIds: string[]
  /** 当前有效展示候选 id（所有非排除候选；同值佐证与未决候选均保留，被取代项不在内）。 */
  activeClaimIds: string[]
  bodySentences: string[]
  resolutionBasis: string
}

// ---- 编译（M12/M13/M17/M18）----

export type CompileProfile = 'project-wiki' | 'team-playbook'
export type EvidenceLevel = 'observation' | 'synthesis' | 'inference' | 'hypothesis'
export const EVIDENCE_LEVELS: readonly EvidenceLevel[] = ['observation', 'synthesis', 'inference', 'hypothesis']

export interface CompileSourceEntry {
  key: string
  topic: string
  title: string
  text: string
  kind: 'constraint' | 'pool' | 'decision' | 'pending' | 'experience'
  evidenceLevel: EvidenceLevel
  lineageKey: string
  subjectKey?: string | null
  /** 主张冲突组键（与页面分组解耦）：同组条目作为同一问题的竞争说法进入 resolveClaims。 */
  claimGroupKey?: string
  value?: string | null
  ownerTag?: string | null
  sourceRef: SourceAnchor
  supersedeKeys?: string[]
  statusTier?: 'draft' | 'final'
}

export interface CompileOutput {
  bodies: Record<string, string>
  conflictsByPage: Record<string, ContextConflict[]>
  stats: Record<string, number | string>
}

export interface CompilePlan {
  mode: 'initial' | 'full' | 'incremental' | 'noop'
  noop: boolean
  added: string[]
  modified: string[]
  deleted: string[]
  reason: string
}

export interface CompileRunSummary {
  name: string
  profile: CompileProfile
  teamKey: string
  mode: CompilePlan['mode']
  completionStatus: 'completed' | 'noop'
  written: number
  unchanged: number
  removedPages: number
  archivedPreservedPages: number
  droppedUnverifiedAnchor: number
  unresolvedConflicts: number
  skippedPages: number
  pages: string[]
  outputDir: string
  compiledAt: string
}

export interface BaselineShape {
  version: number
  name: string
  profile: CompileProfile
  teamKey: string
  executionSignature: string
  sourceHashes: Record<string, string>
  pages: string[]
  lastMode: string
  lastCompiledAt: string
  /** 上次成功编译完成时的未结冲突数与跳过页数（noop 复跑原样返回，不得谎报 0）。 */
  unresolvedConflicts?: number
  skippedPages?: number
}

// ---- 冷启动盘点（M25）----

export interface RecentWorkCandidate {
  id: string
  title: string
  updatedAtMs: number
  sizeBytes: number
  kind: 'session' | 'doc' | 'memory'
  hasSecret: boolean
  isDraftOrProcess: boolean
  explicitPrivate?: boolean
  sourceRef: string
}

export type ColdStartTarget = 'personal-memory' | 'personal-resources' | 'shared-candidate'

export interface ColdStartPlanItem {
  id: string
  title: string
  target: ColdStartTarget | 'skipped'
  reasons: string[]
  sourceRef: string
  updatedAtMs: number
}

export interface ColdStartPlan {
  windowDays: number
  maxItems: number
  activeWindowMs: number
  maxBytes: number
  totalCandidates: number
  byTarget: Record<ColdStartTarget, number>
  skippedByReason: Record<string, number>
  overflow: number
  selected: ColdStartPlanItem[]
}
