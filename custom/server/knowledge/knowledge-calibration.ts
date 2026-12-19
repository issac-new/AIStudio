/**
 * overlay/knowledge · 知识校准（2026-12-19 L055 吸收：淘宝 AI 原生研发 M07/P223 收缩吸收）。
 *
 * 定位：文章的在线回流离线——「在线交付沉淀的全链路真实轨迹持续回流离线侧，校准过期知识节点」。
 * 本模块是校准消费者：把轨迹信号（agent 读了哪些文件、改了哪些文件、在哪里被门禁拦下）按
 * 锚点路径聚合到知识树节点上，给出每个节点的热度、新鲜度与处置建议：
 *   - 过期（stale）：锚点在当前代码事实里已不成立 → 需重新抽取；
 *   - 成文后变更（drifted）：专家骨架节点成文之后，其下代码又有文件变更 → 需复核；
 *   - 查阅后变更（consulted-then-changed）：节点被读过之后文件又改了 → 需复核；
 *   - 骨架候选：高频被读/改却还不在专家骨架下的目录 → 建议进骨架。
 *
 * 边界：
 *   - 纯函数，无 IO：文件修改时间、轨迹信号、骨架成文时间都由调用方传入；
 *   - 节点存储＝知识树本身（每次从实时源码重建），不另建持久化快照；「成文时间」取骨架
 *     文件的修改时间，由调用方给；
 *   - fail-soft：信号缺席、修改时间缺席、骨架缺席都如实标注并降级判定，不造数、不抛错。
 */
import type { CodeFacts } from './code-facts'
import { verifyKnowledgeTree, type KnowledgeNode, type KnowledgeTree } from './knowledge-tree'
import type { TrajectorySignalKind, TrajectorySignalsReport } from './runtime-facts'

export type CalibrationFreshness = 'fresh' | 'stale' | 'drifted' | 'consulted-then-changed' | 'unknown'
/** 五类新鲜度的值清单（客户端词表成对守门对照用）。 */
export const CALIBRATION_FRESHNESS_VALUES: readonly CalibrationFreshness[] = ['fresh', 'stale', 'drifted', 'consulted-then-changed', 'unknown']
export type CalibrationSuggestion = 'reextract' | 'review' | 'none'
export type AnchorStatus = 'verified' | 'stale' | 'unverifiable'

export interface NodeCalibration {
  nodeId: string
  title: string
  kind: KnowledgeNode['kind']
  /** 从根下第一层到本节点的父节点标题。 */
  pathTitles: string[]
  reads: number
  edits: number
  denies: number
  lastSignalAt: number | null
  lastEditAt: number | null
  anchorStatus: AnchorStatus
  freshness: CalibrationFreshness
  reasons: string[]
  suggestion: CalibrationSuggestion
}

export interface SkeletonCandidate {
  nodeId: string
  pathTitles: string[]
  signals: number
  files: number
  reason: string
}

export interface CalibrationReport {
  available: boolean
  generatedAt: string
  scope: string
  windowDays: number | null
  signals: {
    available: boolean
    total: number
    byKind: Record<TrajectorySignalKind, number>
    /** 保留下来信号的最早与最晚时间：标称窗口 30 天，实际覆盖可能短得多。 */
    coverage: { from: string | null; to: string | null }
    note: string
  }
  nodes: number
  /** 带自身锚点的节点数（文件、符号、环境变量叶与专家骨架节点）：summary 五类计数只数这些。 */
  anchoredNodes: number
  /** 新鲜度计数，口径与 anchoredNodes 一致：五类相加等于 anchoredNodes。 */
  summary: { fresh: number; stale: number; drifted: number; consultedThenChanged: number; unknown: number }
  attention: NodeCalibration[]
  hotNodes: NodeCalibration[]
  skeletonCandidates: SkeletonCandidate[]
  notes: string[]
}

export interface CalibrateKnowledgeOptions {
  tree: KnowledgeTree
  facts: CodeFacts
  /** 轨迹信号；缺席或 available:false 时三类计数为 0 并在 signals.note 说明。 */
  signals?: TrajectorySignalsReport | null
  /** 锚点文件路径 → 修改时间（epoch ms）；缺席时不判「成文后变更」「查阅后变更」。 */
  fileMtimes?: ReadonlyMap<string, number> | null
  /** 专家骨架文件的修改时间（epoch ms）；缺席或没配骨架时骨架节点不判 drifted。 */
  knowledgeAuthoredAt?: number | null
  windowDays?: number
  /** attention 上限，默认 50，夹 5..500。 */
  limit?: number
  now?: () => number
}

const DEFAULT_LIMIT = 50
const HOT_NODES_MAX = 10
const SKELETON_CANDIDATES_MAX = 5
const LEAF_KINDS: ReadonlySet<KnowledgeNode['kind']> = new Set(['file', 'symbol', 'env'])

function clampInt(raw: unknown, min: number, max: number, fallback: number): number {
  const n = typeof raw === 'number' && Number.isFinite(raw) ? Math.floor(raw) : fallback
  return Math.max(min, Math.min(max, n))
}

interface PathAgg {
  reads: number
  edits: number
  denies: number
  lastSignalAt: number
  lastReadAt: number
  lastEditAt: number
}

/** 信号类别 → 计数键（read → reads）。 */
const COUNT_KEY: Record<TrajectorySignalKind, 'reads' | 'edits' | 'denies'> = { read: 'reads', edit: 'edits', deny: 'denies' }

function emptyAgg(): PathAgg {
  return { reads: 0, edits: 0, denies: 0, lastSignalAt: 0, lastReadAt: 0, lastEditAt: 0 }
}

function compareNodeId(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

function byId(a: { nodeId: string }, b: { nodeId: string }): number {
  return compareNodeId(a.nodeId, b.nodeId)
}

/**
 * 知识校准：逐节点给出信号热度、锚点状态、新鲜度与处置建议。
 * facts 不可用（scope 非法/目录缺失）时返回 available:false 与全零计数。
 */
export function calibrateKnowledge(opts: CalibrateKnowledgeOptions): CalibrationReport {
  const nowMs = typeof opts.now === 'function' ? opts.now() : Date.now()
  const generatedAt = new Date(nowMs).toISOString()
  const limit = clampInt(opts.limit, 5, 500, DEFAULT_LIMIT)
  const byKind: Record<TrajectorySignalKind, number> = { read: 0, edit: 0, deny: 0 }
  const emptySummary = { fresh: 0, stale: 0, drifted: 0, consultedThenChanged: 0, unknown: 0 }
  if (!opts.facts.available) {
    return {
      available: false,
      generatedAt,
      scope: opts.facts.scope,
      windowDays: opts.windowDays ?? null,
      signals: { available: false, total: 0, byKind, coverage: { from: null, to: null }, note: '事实层不可用' },
      nodes: 0,
      anchoredNodes: 0,
      summary: emptySummary,
      attention: [],
      hotNodes: [],
      skeletonCandidates: [],
      notes: [...opts.facts.problems],
    }
  }

  const notes: string[] = []
  const signals = opts.signals ?? null
  const signalsAvailable = !!signals && signals.available && signals.signals.length > 0
  // 信号侧的截断、覆盖不足、归属不到节点的剔除都带进说明：界面标的「近 N 天」不等于实际覆盖了 N 天。
  for (const p of signals?.problems ?? []) notes.push(`轨迹信号：${p}`)
  if (!signalsAvailable) {
    const missing = signals?.sources.filter((s) => !s.available).map((s) => s.note) ?? []
    notes.push(`轨迹信号不可用：${missing.length > 0 ? missing.join('；') : '未提供轨迹信号'}`)
  }
  const fileMtimes = opts.fileMtimes ?? null
  if (!fileMtimes) notes.push('未提供文件修改时间，不判成文后变更与查阅后变更')

  const byPath = new Map<string, PathAgg>()
  for (const s of signals?.signals ?? []) {
    let agg = byPath.get(s.path)
    if (!agg) {
      agg = emptyAgg()
      byPath.set(s.path, agg)
    }
    agg[COUNT_KEY[s.kind]] += 1
    byKind[s.kind] += 1
    if (s.at > agg.lastSignalAt) agg.lastSignalAt = s.at
    if (s.kind === 'read' && s.at > agg.lastReadAt) agg.lastReadAt = s.at
    if (s.kind === 'edit' && s.at > agg.lastEditAt) agg.lastEditAt = s.at
  }

  const staleById = new Map(verifyKnowledgeTree(opts.tree, opts.facts).staleNodes.map((n) => [n.id, n]))
  const authoredAt = opts.knowledgeAuthoredAt ?? null
  let hasSkeleton = false
  const rows: Array<NodeCalibration & { depth: number; underSkeleton: boolean; paths: Set<string> }> = []

  const visit = (node: KnowledgeNode, chain: KnowledgeNode[]): Set<string> => {
    const depth = chain.length
    const underSkeleton = chain.some((c) => c.kind === 'skeleton')
    if (node.kind === 'skeleton') hasSkeleton = true
    const isLeaf = LEAF_KINDS.has(node.kind)
    const paths = new Set<string>()
    // 叶节点带自己的锚点路径；专家骨架节点自己声明的锚点也算它自己的路径（不只并入后代）。
    // 文件节点下面还有符号/环境变量叶，所以任何节点都要并入后代路径。
    if (isLeaf || node.anchors.length > 0) {
      for (const a of node.anchors) if (a.path) paths.add(a.path)
    }
    for (const c of node.children) {
      const childPaths = visit(c, node.kind === 'root' ? chain : [...chain, node])
      for (const p of childPaths) paths.add(p)
    }

    let readSum = 0
    let editSum = 0
    let denySum = 0
    let lastSignalAt = 0
    let lastEditAt = 0
    let lastReadAt = 0
    for (const p of paths) {
      const agg = byPath.get(p)
      if (!agg) continue
      readSum += agg.reads
      editSum += agg.edits
      denySum += agg.denies
      if (agg.lastSignalAt > lastSignalAt) lastSignalAt = agg.lastSignalAt
      if (agg.lastEditAt > lastEditAt) lastEditAt = agg.lastEditAt
      if (agg.lastReadAt > lastReadAt) lastReadAt = agg.lastReadAt
    }
    const stale = staleById.get(node.id)
    const anchorStatus: AnchorStatus = stale ? 'stale' : node.anchors.length > 0 ? 'verified' : 'unverifiable'
    let freshness: CalibrationFreshness = 'unknown'
    let suggestion: CalibrationSuggestion = 'none'
    const reasons: string[] = []

    if (stale) {
      freshness = 'stale'
      suggestion = 'reextract'
      reasons.push(...stale.reasons.slice(0, 3))
    } else if (node.kind === 'skeleton' && authoredAt !== null && fileMtimes) {
      let changedSince = 0
      for (const p of paths) {
        const mtime = fileMtimes.get(p)
        if (mtime !== undefined && mtime > authoredAt) changedSince += 1
      }
      if (changedSince > 0) {
        freshness = 'drifted'
        suggestion = 'review'
        reasons.push(`骨架成文后其下 ${changedSince} 个文件又变更`)
      } else if (paths.size > 0) {
        freshness = 'fresh'
      }
    } else if (isLeaf && fileMtimes && lastReadAt > 0) {
      let latestMtime = 0
      for (const p of paths) {
        const mtime = fileMtimes.get(p)
        if (mtime !== undefined && mtime > latestMtime) latestMtime = mtime
      }
      if (latestMtime > lastReadAt) {
        freshness = 'consulted-then-changed'
        suggestion = 'review'
        reasons.push(`查阅后代码又变更（最近查阅 ${new Date(lastReadAt).toISOString()}，文件修改 ${new Date(latestMtime).toISOString()}）`)
      } else if (anchorStatus === 'verified') {
        freshness = 'fresh'
      }
    } else if (anchorStatus === 'verified') {
      freshness = 'fresh'
    }

    rows.push({
      nodeId: node.id,
      title: node.title,
      kind: node.kind,
      pathTitles: chain.map((c) => c.title),
      reads: readSum,
      edits: editSum,
      denies: denySum,
      lastSignalAt: lastSignalAt > 0 ? lastSignalAt : null,
      lastEditAt: lastEditAt > 0 ? lastEditAt : null,
      anchorStatus,
      freshness,
      reasons,
      suggestion,
      depth,
      underSkeleton,
      paths,
    })
    return paths
  }
  visit(opts.tree.root, [])

  if (!hasSkeleton) notes.push('未配置专家骨架：漂移判定只对代码锚点生效，骨架候选按算法目录树给出')
  else if (authoredAt === null) notes.push('未提供骨架成文时间，骨架节点不判成文后变更')

  // 汇总口径＝带自身锚点的节点（叶与专家骨架）：成文后变更、过期都只判给骨架节点，
  // 只数叶子的话界面会显示「成文后变更 0」却同时列出待处置的骨架节点。
  const anchoredRows = rows.filter((r) => LEAF_KINDS.has(r.kind) || r.kind === 'skeleton')
  const summary = { ...emptySummary }
  for (const r of anchoredRows) {
    if (r.freshness === 'fresh') summary.fresh += 1
    else if (r.freshness === 'stale') summary.stale += 1
    else if (r.freshness === 'drifted') summary.drifted += 1
    else if (r.freshness === 'consulted-then-changed') summary.consultedThenChanged += 1
    else summary.unknown += 1
  }
  // 修改时间取自文件系统：新检出、切分支、复制工作树都会把它重置成当下，届时几乎所有文件都「晚于成文」。
  if (summary.drifted > 0) notes.push('成文后变更按文件修改时间判定：新检出或切分支后修改时间会被重置，判定偏保守（可能多报）')

  const signalSum = (r: { reads: number; edits: number; denies: number }): number => r.reads + r.edits + r.denies
  const strip = ({ depth: _d, underSkeleton: _u, paths: _p, ...rest }: (typeof rows)[number]): NodeCalibration => rest
  const RANK: Record<CalibrationSuggestion, number> = { reextract: 0, review: 1, none: 2 }
  // 待处置与热节点只列能承载知识的节点（骨架/文件/目录）：符号与环境变量叶只是文件的下钻，列出来全是重复。
  const knowledgeKinds: ReadonlySet<KnowledgeNode['kind']> = new Set(['skeleton', 'file', 'directory', 'unsorted'])
  const attention = rows
    .filter((r) => r.suggestion !== 'none' && knowledgeKinds.has(r.kind))
    .sort((a, b) => RANK[a.suggestion] - RANK[b.suggestion] || signalSum(b) - signalSum(a) || byId(a, b))
    .slice(0, limit)
    .map(strip)
  const hotNodes = rows
    .filter((r) => knowledgeKinds.has(r.kind) && signalSum(r) > 0 && r.freshness !== 'stale')
    .sort((a, b) => signalSum(b) - signalSum(a) || b.depth - a.depth || byId(a, b))
    .slice(0, HOT_NODES_MAX)
    .map(strip)

  // 骨架候选：被读/改/拦却还没有自己骨架节点的目录——没配骨架时是全部目录（算法树），
  // 配了骨架时含骨架节点下面的算法目录（域索引没为它单列一行）。深度取 root 下第 2 层起（没有就取第 1 层）。
  const dirRows = rows.filter((r) => r.kind === 'directory' || r.kind === 'unsorted')
  const candidateDepth = dirRows.some((r) => r.depth === 2) ? 2 : 1
  const skeletonCandidates: SkeletonCandidate[] = dirRows
    .filter((r) => r.depth >= candidateDepth && signalSum(r) > 0)
    .sort((a, b) => signalSum(b) - signalSum(a) || byId(a, b))
    .slice(0, SKELETON_CANDIDATES_MAX)
    .map((r) => ({
      nodeId: r.nodeId,
      pathTitles: r.pathTitles,
      signals: signalSum(r),
      files: r.paths.size,
      reason: r.underSkeleton
        ? `窗口内被读/改/拦 ${signalSum(r)} 次，尚未在专家骨架单列`
        : `窗口内被读/改/拦 ${signalSum(r)} 次，尚未进专家骨架`,
    }))

  return {
    available: true,
    generatedAt,
    scope: opts.facts.scope,
    windowDays: opts.windowDays ?? null,
    signals: {
      available: signalsAvailable,
      total: signals?.signals.length ?? 0,
      byKind,
      coverage: signals?.coverage ?? { from: null, to: null },
      note: signalsAvailable ? '轨迹信号已计入' : notes.find((n) => n.startsWith('轨迹信号不可用')) ?? '轨迹信号不可用',
    },
    nodes: rows.length,
    anchoredNodes: anchoredRows.length,
    summary,
    attention,
    hotNodes,
    skeletonCandidates,
    notes,
  }
}
