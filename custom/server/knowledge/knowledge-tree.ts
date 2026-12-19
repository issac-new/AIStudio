/**
 * overlay/knowledge · 知识中间层（2026-12-18 L053 吸收：淘宝 AI 原生研发 M31/M32 收缩吸收）。
 *
 * 形态：专家骨架（可选，10%）＋算法从代码事实层提取挂载（90%）；运行时按
 * 「骨架 → 索引 → 内容」逐级展开，预算内到最小可执行知识即停；另提供以代码
 * 事实为准的双轨核验（路径/符号/环境变量锚点缺失判 stale，行号漂移只注记）。
 *
 * 边界：
 *   - 纯函数，无 IO；输入是 code-facts.ts 产出的 CodeFacts；
 *   - 核验只回答「知识节点声明的锚点在当前代码事实里还成不成立」，不调模型、
 *     不评判文字内容质量；
 *   - 无锚点节点判 unverifiable 而非 verified（无锚点不成立）。
 */
import type { CodeFacts } from './code-facts'

export interface KnowledgeAnchor {
  /** repo 相对路径（与 CodeFacts.files[].path 同口径）。 */
  path: string
  /** 声明的符号名（可选）。 */
  symbol?: string
  /** 声明的环境变量名（可选）。 */
  envKey?: string
  /** 1-based 行号（可选；行号漂移不判 stale，仅注记）。 */
  line?: number
}

export type KnowledgeNodeKind = 'root' | 'skeleton' | 'directory' | 'file' | 'symbol' | 'env' | 'unsorted'

export interface KnowledgeNodeStats {
  files: number
  symbols: number
  envRefs: number
  imports: number
}

export interface KnowledgeNode {
  id: string
  title: string
  kind: KnowledgeNodeKind
  summary: string
  stats: KnowledgeNodeStats
  anchors: KnowledgeAnchor[]
  children: KnowledgeNode[]
}

export interface KnowledgeTree {
  root: KnowledgeNode
  generatedAt: string
  scope: string
}

export interface KnowledgeSkeletonNode {
  id: string
  title: string
  summary?: string
  anchors?: KnowledgeAnchor[]
  match?: { pathPrefix?: string; symbol?: string; envKey?: string }
  children?: KnowledgeSkeletonNode[]
}

export interface BuildTreeOptions {
  skeleton?: readonly KnowledgeSkeletonNode[]
}

export interface ExpandRequest {
  nodeId?: string
  depth?: number
  budgetChars?: number
  includeDetail?: boolean
}

export interface ExpandedNode {
  id: string
  title: string
  kind: KnowledgeNodeKind
  depth: number
  summary: string
  childCount: number
  stats: KnowledgeNodeStats
  detail?: string
  anchors?: KnowledgeAnchor[]
}

export interface ExpandResult {
  nodeId: string
  nodes: ExpandedNode[]
  chars: number
  budgetChars: number
  depth: number
  includeDetail: boolean
  truncated: boolean
  stopReason: 'complete' | 'depth' | 'budget'
  totalMatched: number
}

export interface VerifyResult {
  status: 'verified' | 'stale' | 'unverifiable'
  checked: number
  missing: string[]
  lineDrift: string[]
  notes: string[]
}

export interface StaleNodeReport {
  id: string
  title: string
  kind: KnowledgeNodeKind
  reasons: string[]
}

export interface TreeVerifySummary {
  nodes: number
  verified: number
  stale: number
  unverifiable: number
  anchors: number
  missingAnchors: number
  lineDrift: number
  staleNodes: StaleNodeReport[]
}

const MIN_DEPTH = 1
const MAX_DEPTH = 4
const MIN_BUDGET = 200
const MAX_BUDGET = 12000
const DEFAULT_DEPTH = 1
const DEFAULT_BUDGET = 4000
const DETAIL_SYMBOL_LIMIT = 20

function emptyStats(): KnowledgeNodeStats {
  return { files: 0, symbols: 0, envRefs: 0, imports: 0 }
}

function addStats(target: KnowledgeNodeStats, src: KnowledgeNodeStats): void {
  target.files += src.files
  target.symbols += src.symbols
  target.envRefs += src.envRefs
  target.imports += src.imports
}

function aggregateStats(node: KnowledgeNode): KnowledgeNodeStats {
  // 文件节点自带完整统计（已含子符号/环境变量），不再向下累加，防双计。
  if (node.kind === 'file' || node.kind === 'symbol' || node.kind === 'env') return { ...node.stats }
  const s = emptyStats()
  for (const c of node.children) addStats(s, aggregateStats(c))
  return s
}

function summarize(kind: KnowledgeNodeKind, s: KnowledgeNodeStats): string {
  if (kind === 'symbol') return '符号'
  if (kind === 'env') return '环境变量引用'
  const parts: string[] = []
  if (s.files > 0) parts.push(`${s.files} 个文件`)
  if (s.symbols > 0) parts.push(`${s.symbols} 个符号`)
  if (s.envRefs > 0) parts.push(`${s.envRefs} 条环境变量引用`)
  if (s.imports > 0) parts.push(`${s.imports} 条内部导入`)
  return parts.length > 0 ? parts.join(' · ') : '空节点'
}

function scopeRelative(path: string, scope: string): string {
  if (scope && path.startsWith(`${scope}/`)) return path.slice(scope.length + 1)
  return path
}

function buildFileNode(
  path: string,
  facts: CodeFacts,
  symbolsByPath: Map<string, CodeFacts['symbols']>,
  envByPath: Map<string, CodeFacts['envRefs']>,
  internalImportsByPath: Map<string, number>,
): KnowledgeNode {
  const symbols = symbolsByPath.get(path) ?? []
  const envs = envByPath.get(path) ?? []
  const imports = internalImportsByPath.get(path) ?? 0
  const children: KnowledgeNode[] = []
  for (const s of symbols) {
    const sStats: KnowledgeNodeStats = { files: 0, symbols: 1, envRefs: 0, imports: 0 }
    const anchor: KnowledgeAnchor = { path: s.path, symbol: s.name, line: s.line }
    children.push({
      id: `symbol:${s.path}#${s.name}@${s.line}`,
      title: `${s.name}（${s.kind}${s.exported ? ' · 导出' : ''}）`,
      kind: 'symbol',
      summary: `第 ${s.line} 行${s.exported ? ' · 导出' : ' · 内部'}`,
      stats: sStats,
      anchors: [anchor],
      children: [],
    })
  }
  for (const e of envs) {
    const eStats: KnowledgeNodeStats = { files: 0, symbols: 0, envRefs: 1, imports: 0 }
    children.push({
      id: `env:${e.path}@${e.line}#${e.key}`,
      title: `env ${e.key}`,
      kind: 'env',
      summary: `第 ${e.line} 行 · ${e.via}${e.symbol ? ` → ${e.symbol}` : ''}`,
      stats: eStats,
      anchors: [{ path: e.path, envKey: e.key, line: e.line }],
      children: [],
    })
  }
  const fStats: KnowledgeNodeStats = { files: 1, symbols: symbols.length, envRefs: envs.length, imports }
  return {
    id: `file:${path}`,
    title: path.split('/').pop() ?? path,
    kind: 'file',
    summary: summarize('file', fStats),
    stats: fStats,
    anchors: [{ path }],
    children,
  }
}

function deepestSkeletonMatch(
  skeleton: readonly KnowledgeSkeletonNode[],
  repoPath: string,
  symbolsByPath: Map<string, CodeFacts['symbols']>,
  envByPath: Map<string, CodeFacts['envRefs']>,
): { sk: KnowledgeSkeletonNode; depth: number } | null {
  let best: { sk: KnowledgeSkeletonNode; depth: number } | null = null
  const symbols = (symbolsByPath.get(repoPath) ?? []).map((s) => s.name)
  const envKeys = new Set((envByPath.get(repoPath) ?? []).map((e) => e.key))
  const visit = (nodes: readonly KnowledgeSkeletonNode[], depth: number): void => {
    for (const sk of nodes) {
      const m = sk.match
      if (m) {
        let ok = true
        if (m.pathPrefix) {
          const prefix = m.pathPrefix
          // 路径边界匹配：custom/server 不得匹配 custom/server2（前缀后须是 / 或结束）。
          const boundaryOk = repoPath === prefix || repoPath.startsWith(prefix.endsWith('/') ? prefix : `${prefix}/`)
          if (!boundaryOk) ok = false
        }
        if (ok && m.symbol && !symbols.includes(m.symbol)) ok = false
        if (ok && m.envKey && !envKeys.has(m.envKey)) ok = false
        if (ok && (!m.pathPrefix && !m.symbol && !m.envKey)) ok = false
        if (ok) {
          // 更深的骨架优先；同深度取更长的 pathPrefix。
          const curPrefix = m.pathPrefix?.length ?? 0
          const bestPrefix = best?.sk.match?.pathPrefix?.length ?? -1
          if (!best || depth > best.depth || (depth === best.depth && curPrefix > bestPrefix)) {
            best = { sk, depth }
          }
        }
      }
      if (sk.children && sk.children.length > 0) visit(sk.children, depth + 1)
    }
  }
  visit(skeleton, 0)
  return best
}

function makeSkeletonNode(sk: KnowledgeSkeletonNode, usedIds: Set<string>): KnowledgeNode {
  let id = `skel:${sk.id}`
  let n = 1
  while (usedIds.has(id)) { id = `skel:${sk.id}#${n}`; n += 1 }
  usedIds.add(id)
  return {
    id,
    title: sk.title || sk.id,
    kind: 'skeleton',
    summary: sk.summary ?? '专家骨架节点',
    stats: emptyStats(),
    anchors: sk.anchors ? [...sk.anchors] : [],
    children: [],
  }
}

function wireSkeletonNodes(
  skNodes: readonly KnowledgeSkeletonNode[],
  usedIds: Set<string>,
  skIndex: Map<KnowledgeSkeletonNode, KnowledgeNode>,
): KnowledgeNode[] {
  return skNodes.map((sk) => {
    const node = makeSkeletonNode(sk, usedIds)
    skIndex.set(sk, node)
    if (sk.children && sk.children.length > 0) node.children = wireSkeletonNodes(sk.children, usedIds, skIndex)
    return node
  })
}

function finalizeNode(node: KnowledgeNode): void {
  if (node.kind === 'root' || node.kind === 'skeleton' || node.kind === 'directory' || node.kind === 'unsorted') {
    const totals = aggregateStats(node)
    node.stats = totals
    // 骨架自带 summary 文案时保留（专家写的摘要优先），但统计仍以实际挂载为准。
    if (node.kind !== 'skeleton' || !node.summary) node.summary = summarize(node.kind, totals)
    if (node.kind === 'skeleton' && node.children.length > 0) {
      node.summary = `${node.summary}（${summarize(node.kind, totals)}）`
    }
  }
  for (const c of node.children) finalizeNode(c)
  node.children.sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id))
}

/**
 * 构建知识中间层树。无骨架时按 scope 相对目录组织（根 → 目录 → 文件 → 符号/环境变量）；
 * 给骨架时按最深的匹配骨架节点挂文件（带 pathPrefix 的骨架节点下保留目录层级），未匹配文件
 * 进「未归类」桶（同样保留目录层级，不丢弃）。
 */
export function buildKnowledgeTree(facts: CodeFacts, options: BuildTreeOptions = {}): KnowledgeTree {
  const symbolsByPath = new Map<string, CodeFacts['symbols']>()
  for (const s of facts.symbols) {
    const list = symbolsByPath.get(s.path)
    if (list) list.push(s)
    else symbolsByPath.set(s.path, [s])
  }
  const envByPath = new Map<string, CodeFacts['envRefs']>()
  for (const e of facts.envRefs) {
    const list = envByPath.get(e.path)
    if (list) list.push(e)
    else envByPath.set(e.path, [e])
  }
  const internalImportsByPath = new Map<string, number>()
  for (const edge of facts.imports) {
    if (edge.external) continue
    internalImportsByPath.set(edge.from, (internalImportsByPath.get(edge.from) ?? 0) + 1)
  }

  const root: KnowledgeNode = {
    id: 'root',
    title: facts.scope ? `${facts.scope}` : 'repo',
    kind: 'root',
    summary: '',
    stats: { files: 0, symbols: 0, envRefs: 0, imports: 0 },
    anchors: [],
    children: [],
  }

  const files = [...facts.files].sort((a, b) => a.path.localeCompare(b.path))

  if (options.skeleton && options.skeleton.length > 0) {
    const usedIds = new Set<string>(['root'])
    const skIndex = new Map<KnowledgeSkeletonNode, KnowledgeNode>()
    root.children = wireSkeletonNodes(options.skeleton, usedIds, skIndex)
    const unsorted: KnowledgeNode = {
      id: 'unsorted',
      title: '未归类',
      kind: 'unsorted',
      summary: '',
      stats: emptyStats(),
      anchors: [],
      children: [],
    }
    // 骨架节点带 pathPrefix 时保留其下的目录层级（相对该前缀），大域才能按子目录下钻；
    // 只按 symbol/envKey 匹配、或文件不在前缀边界内的，直接挂在骨架节点下。
    const dirNodes = new Map<string, KnowledgeNode>()
    const dirUnder = (owner: KnowledgeNode, relDir: string, repoDir: string): KnowledgeNode => {
      if (relDir === '') return owner
      const key = `${owner.id}\u0000${repoDir}`
      const existing = dirNodes.get(key)
      if (existing) return existing
      const cut = relDir.lastIndexOf('/')
      let id = `dir:${repoDir}`
      let n = 1
      while (usedIds.has(id)) { id = `dir:${repoDir}#${n}`; n += 1 }
      usedIds.add(id)
      const node: KnowledgeNode = { id, title: relDir.slice(cut + 1), kind: 'directory', summary: '', stats: emptyStats(), anchors: [], children: [] }
      dirNodes.set(key, node)
      dirUnder(owner, cut >= 0 ? relDir.slice(0, cut) : '', cut >= 0 ? repoDir.slice(0, repoDir.lastIndexOf('/')) : '').children.push(node)
      return node
    }
    for (const f of files) {
      const fileNode = buildFileNode(f.path, facts, symbolsByPath, envByPath, internalImportsByPath)
      const hit = deepestSkeletonMatch(options.skeleton, f.path, symbolsByPath, envByPath)
      if (!hit) {
        // 未归类桶同样保留目录层级（相对 scope）：不然这里的目录聚不出骨架候选，也没法按目录下钻。
        const rel = scopeRelative(f.path, facts.scope)
        const cut = rel.lastIndexOf('/')
        dirUnder(unsorted, cut >= 0 ? rel.slice(0, cut) : '', cut >= 0 ? f.path.slice(0, f.path.lastIndexOf('/')) : '').children.push(fileNode)
        continue
      }
      const owner = skIndex.get(hit.sk)
      if (!owner) continue
      const prefix = hit.sk.match?.pathPrefix?.replace(/\/+$/, '') ?? ''
      const rel = f.path === prefix ? '' : prefix && f.path.startsWith(`${prefix}/`) ? f.path.slice(prefix.length + 1) : null
      if (rel === null) {
        owner.children.push(fileNode)
        continue
      }
      const cut = rel.lastIndexOf('/')
      dirUnder(owner, cut >= 0 ? rel.slice(0, cut) : '', cut >= 0 ? f.path.slice(0, f.path.lastIndexOf('/')) : '').children.push(fileNode)
    }
    if (unsorted.children.length > 0) root.children.push(unsorted)
  } else {
    // 算法目录树：以 scope 为根剥前缀，保持锚点路径为 repo 相对路径。
    const dirNodes = new Map<string, KnowledgeNode>()
    const ensureDir = (relDir: string): KnowledgeNode => {
      if (relDir === '' || relDir === '.') return root
      const existing = dirNodes.get(relDir)
      if (existing) return existing
      const parentRel = relDir.includes('/') ? relDir.slice(0, relDir.lastIndexOf('/')) : ''
      const parent = ensureDir(parentRel)
      const node: KnowledgeNode = {
        id: `dir:${facts.scope ? `${facts.scope}/` : ''}${relDir}`,
        title: relDir.split('/').pop() ?? relDir,
        kind: 'directory',
        summary: '',
        stats: emptyStats(),
        anchors: [],
        children: [],
      }
      dirNodes.set(relDir, node)
      parent.children.push(node)
      return node
    }
    for (const f of files) {
      const rel = scopeRelative(f.path, facts.scope)
      const relDir = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : ''
      const parent = ensureDir(relDir)
      parent.children.push(buildFileNode(f.path, facts, symbolsByPath, envByPath, internalImportsByPath))
    }
  }

  finalizeNode(root)
  return { root, generatedAt: facts.generatedAt, scope: facts.scope }
}

/**
 * 专家骨架 JSON 校验（可选输入，环境变量 KNOWLEDGE_FACTS_SKELETON 指定文件）。
 * 形状：数组，每项 { id, title, summary?, anchors?, match?, children? }；坏档返回 problem 由调用方回落算法树。
 */
export function validateKnowledgeSkeleton(raw: unknown): { ok: true; skeleton: KnowledgeSkeletonNode[] } | { ok: false; problem: string } {
  if (!Array.isArray(raw)) return { ok: false, problem: '骨架须为数组' }
  if (raw.length > 200) return { ok: false, problem: '骨架节点过多（>200）' }
  const seen = new Set<string>()
  let totalNodes = 0
  const walk = (items: unknown[], depth: number): { ok: true; nodes: KnowledgeSkeletonNode[] } | { ok: false; problem: string } => {
    if (depth > 8) return { ok: false, problem: '骨架层级过深（>8）' }
    const nodes: KnowledgeSkeletonNode[] = []
    for (const [i, item] of items.entries()) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return { ok: false, problem: `骨架第 ${i + 1} 项不是对象` }
      totalNodes += 1
      if (totalNodes > 200) return { ok: false, problem: '骨架节点总数过多（>200）' }
      const obj = item as Record<string, unknown>
      const id = typeof obj.id === 'string' ? obj.id.trim() : ''
      const title = typeof obj.title === 'string' ? obj.title.trim() : ''
      if (!id) return { ok: false, problem: `骨架第 ${i + 1} 项缺 id` }
      if (id.length > 200) return { ok: false, problem: `骨架节点 id 过长（>200）：${id.slice(0, 40)}…` }
      if (seen.has(id)) return { ok: false, problem: `骨架 id 重复：${id}` }
      seen.add(id)
      if (!title) return { ok: false, problem: `骨架节点 ${id} 缺 title` }
      if (title.length > 200) return { ok: false, problem: `骨架节点 ${id} 的 title 过长（>200）` }
      const node: KnowledgeSkeletonNode = { id, title }
      if (typeof obj.summary === 'string' && obj.summary.trim()) node.summary = obj.summary.trim().slice(0, 1000)
      if (Array.isArray(obj.anchors)) {
        if (obj.anchors.length > 50) return { ok: false, problem: `骨架节点 ${id} 的 anchors 过多（>50）` }
        const anchors: KnowledgeAnchor[] = []
        for (const a of obj.anchors) {
          if (!a || typeof a !== 'object') return { ok: false, problem: `骨架节点 ${id} 的 anchors 项非对象` }
          const ao = a as Record<string, unknown>
          const path = typeof ao.path === 'string' ? ao.path.trim() : ''
          if (!path) return { ok: false, problem: `骨架节点 ${id} 的锚点缺 path` }
          const anchor: KnowledgeAnchor = { path }
          if (typeof ao.symbol === 'string' && ao.symbol.trim()) anchor.symbol = ao.symbol.trim()
          if (typeof ao.envKey === 'string' && ao.envKey.trim()) anchor.envKey = ao.envKey.trim()
          if (typeof ao.line === 'number' && Number.isFinite(ao.line)) anchor.line = Math.floor(ao.line)
          anchors.push(anchor)
        }
        node.anchors = anchors
      }
      if (obj.match && typeof obj.match === 'object' && !Array.isArray(obj.match)) {
        const mo = obj.match as Record<string, unknown>
        const match: KnowledgeSkeletonNode['match'] = {}
        if (typeof mo.pathPrefix === 'string' && mo.pathPrefix.trim()) match.pathPrefix = mo.pathPrefix.trim()
        if (typeof mo.symbol === 'string' && mo.symbol.trim()) match.symbol = mo.symbol.trim()
        if (typeof mo.envKey === 'string' && mo.envKey.trim()) match.envKey = mo.envKey.trim()
        if (Object.keys(match).length > 0) node.match = match
      }
      if (obj.children !== undefined) {
        if (!Array.isArray(obj.children)) return { ok: false, problem: `骨架节点 ${id} 的 children 非数组` }
        const sub = walk(obj.children, depth + 1)
        if (!sub.ok) return sub
        node.children = sub.nodes
      }
      nodes.push(node)
    }
    return { ok: true, nodes }
  }
  const result = walk(raw, 0)
  return result.ok ? { ok: true, skeleton: result.nodes } : result
}

/** 按 id 查找树节点（深度优先；找不到返回 null）。 */
export function findKnowledgeNode(root: KnowledgeNode, id: string): KnowledgeNode | null {
  if (root.id === id) return root
  for (const child of root.children) {
    const hit = findKnowledgeNode(child, id)
    if (hit) return hit
  }
  return null
}

function detailOf(node: KnowledgeNode): string {
  if (node.kind === 'file') {
    const symbols = node.children.filter((c) => c.kind === 'symbol')
    const envs = node.children.filter((c) => c.kind === 'env')
    const parts: string[] = []
    if (symbols.length > 0) {
      parts.push(`符号：${symbols.slice(0, DETAIL_SYMBOL_LIMIT).map((s) => s.title).join('、')}${symbols.length > DETAIL_SYMBOL_LIMIT ? ` 等 ${symbols.length} 个` : ''}`)
    }
    if (envs.length > 0) {
      parts.push(`环境变量：${envs.slice(0, DETAIL_SYMBOL_LIMIT).map((e) => e.title).join('、')}${envs.length > DETAIL_SYMBOL_LIMIT ? ` 等 ${envs.length} 条` : ''}`)
    }
    if (parts.length === 0) parts.push(`无符号与环境变量引用`)
    return `${node.anchors.map((a) => a.path).join('、')}：${parts.join('；')}`
  }
  if (node.kind === 'symbol') {
    const a = node.anchors[0]
    return a ? `符号 ${a.symbol ?? node.title} 位于 ${a.path}${a.line ? `:${a.line}` : ''}` : node.title
  }
  if (node.kind === 'env') {
    const a = node.anchors[0]
    return a ? `环境变量 ${a.envKey ?? node.title} 在 ${a.path}${a.line ? `:${a.line}` : ''} 被引用` : node.title
  }
  const titles = node.children.slice(0, DETAIL_SYMBOL_LIMIT).map((c) => c.title)
  const tail = node.children.length > DETAIL_SYMBOL_LIMIT ? ` 等 ${node.children.length} 项` : ''
  return titles.length > 0 ? `子节点：${titles.join('、')}${tail}` : '无子节点'
}

function clampInt(raw: unknown, min: number, max: number, fallback: number): number {
  const n = typeof raw === 'number' && Number.isFinite(raw) ? Math.floor(raw) : fallback
  return Math.max(min, Math.min(max, n))
}

function entryCost(entry: ExpandedNode): number {
  return entry.id.length + entry.title.length + entry.summary.length + (entry.detail?.length ?? 0) + 64
}

/**
 * 渐进式展开：返回目标节点与 depth 层内的后代，受 budgetChars 限制。
 * depth 夹在 1..4，budgetChars 夹在 200..12000；超出预算截断并标 stopReason:'budget'。
 * includeDetail 只为本次目标节点附 detail 与锚点（最小可执行知识即停）。
 */
export function expandKnowledgeTree(tree: KnowledgeTree, request: ExpandRequest = {}): ExpandResult | null {
  const nodeId = request.nodeId?.trim() || 'root'
  const target = findKnowledgeNode(tree.root, nodeId)
  if (!target) return null
  const depth = clampInt(request.depth, MIN_DEPTH, MAX_DEPTH, DEFAULT_DEPTH)
  const budgetChars = clampInt(request.budgetChars, MIN_BUDGET, MAX_BUDGET, DEFAULT_BUDGET)
  const includeDetail = request.includeDetail === true

  const nodes: ExpandedNode[] = []
  let chars = 0
  let truncated = false
  let budgetHit = false
  let stopReason: ExpandResult['stopReason'] = 'complete'

  const countMatched = (node: KnowledgeNode, level: number): number => {
    if (level >= depth) return 1
    let n = 1
    for (const child of node.children) n += countMatched(child, level + 1)
    return n
  }
  const totalMatched = countMatched(target, 0)

  // 先计入目标节点本身；detail 超预算时按剩余额度截断（至少留 80 字符头）。
  const targetEntry: ExpandedNode = {
    id: target.id,
    title: target.title,
    kind: target.kind,
    depth: 0,
    summary: target.summary,
    childCount: target.children.length,
    stats: { ...target.stats },
  }
  if (includeDetail) {
    targetEntry.detail = detailOf(target)
    targetEntry.anchors = target.anchors.slice(0, 50)
  }
  const baseCost = entryCost(targetEntry)
  if (baseCost > budgetChars) {
    if (targetEntry.detail) {
      const overflow = baseCost - budgetChars
      const keep = Math.max(80, targetEntry.detail.length - overflow - 24)
      targetEntry.detail = `${targetEntry.detail.slice(0, keep)}…`
      targetEntry.anchors = []
    }
    truncated = true
    budgetHit = true
    stopReason = 'budget'
  }
  nodes.push(targetEntry)
  chars += entryCost(targetEntry)

  const walkChildren = (node: KnowledgeNode, level: number): void => {
    if (budgetHit || level > depth) return
    for (const child of node.children) {
      // 一旦超预算立刻停止整棵展开（不只停下当前分支，避免在截断后再追加后续兄弟节点）。
      if (budgetHit) return
      const entry: ExpandedNode = {
        id: child.id,
        title: child.title,
        kind: child.kind,
        depth: level,
        summary: child.summary,
        childCount: child.children.length,
        stats: { ...child.stats },
      }
      const cost = entryCost(entry)
      if (chars + cost > budgetChars) {
        truncated = true
        budgetHit = true
        stopReason = 'budget'
        return
      }
      nodes.push(entry)
      chars += cost
      walkChildren(child, level + 1)
    }
  }
  walkChildren(target, 1)

  if (!budgetHit) {
    // 深度边界上还有子节点，说明停在了 depth，不是遍历耗尽。
    const boundary = nodes.some((e) => e.depth === depth && e.childCount > 0)
    if (boundary) stopReason = 'depth'
  }

  return {
    nodeId: target.id,
    nodes,
    chars,
    budgetChars,
    depth,
    includeDetail,
    truncated,
    stopReason,
    totalMatched,
  }
}

interface FactLookup {
  files: Map<string, { lines: number }>
  symbols: Map<string, Map<string, number[]>>
  envKeys: Set<string>
  envAtPath: Map<string, Map<string, number[]>>
}

function buildLookup(facts: CodeFacts): FactLookup {
  const files = new Map<string, { lines: number }>()
  for (const f of facts.files) files.set(f.path, { lines: f.lines })
  const symbols = new Map<string, Map<string, number[]>>()
  for (const s of facts.symbols) {
    let byName = symbols.get(s.path)
    if (!byName) { byName = new Map(); symbols.set(s.path, byName) }
    const lines = byName.get(s.name)
    if (lines) lines.push(s.line)
    else byName.set(s.name, [s.line])
  }
  const envKeys = new Set<string>()
  const envAtPath = new Map<string, Map<string, number[]>>()
  for (const e of facts.envRefs) {
    envKeys.add(e.key)
    let byKey = envAtPath.get(e.path)
    if (!byKey) { byKey = new Map(); envAtPath.set(e.path, byKey) }
    const lines = byKey.get(e.key)
    if (lines) lines.push(e.line)
    else byKey.set(e.key, [e.line])
  }
  return { files, symbols, envKeys, envAtPath }
}

/**
 * 双轨核验（以代码事实为准）：逐锚点查路径/符号/envKey/行号。
 * 缺失任一 → stale；无锚点 → unverifiable；行号变化但符号仍在 → verified + lineDrift。
 */
function verifyWithLookup(claim: { anchors?: readonly KnowledgeAnchor[] } | KnowledgeNode, lookup: FactLookup): VerifyResult {
  const anchors = claim.anchors ?? []
  const missing: string[] = []
  const lineDrift: string[] = []
  const notes: string[] = []

  for (const anchor of anchors) {
    const path = anchor.path ?? ''
    const file = lookup.files.get(path)
    if (!file) {
      missing.push(`路径不存在：${path || '（空）'}`)
      continue
    }
    if (anchor.symbol) {
      const lines = lookup.symbols.get(path)?.get(anchor.symbol)
      if (!lines || lines.length === 0) {
        missing.push(`符号不存在：${anchor.symbol} @ ${path}`)
      } else if (anchor.line !== undefined && !lines.includes(anchor.line)) {
        lineDrift.push(`符号行号漂移：${anchor.symbol} @ ${path}:${anchor.line} → 现在第 ${lines[0]} 行`)
      }
    }
    if (anchor.envKey) {
      const lines = lookup.envAtPath.get(path)?.get(anchor.envKey)
      if (!lines || lines.length === 0) {
        missing.push(`环境变量未在该文件引用：${anchor.envKey} @ ${path}`)
      } else if (anchor.line !== undefined && !lines.includes(anchor.line)) {
        lineDrift.push(`环境变量行号漂移：${anchor.envKey} @ ${path}:${anchor.line} → 现在第 ${lines[0]} 行`)
      }
    }
    if (anchor.line !== undefined) {
      if (!Number.isFinite(anchor.line) || anchor.line < 1 || anchor.line > file.lines) {
        missing.push(`行号越界：${path}:${anchor.line}（文件共 ${file.lines} 行）`)
      }
    }
    if (!anchor.symbol && !anchor.envKey && anchor.line === undefined) {
      notes.push(`仅按路径核验：${path}`)
    }
  }

  const status: VerifyResult['status'] = missing.length > 0 ? 'stale' : anchors.length === 0 ? 'unverifiable' : 'verified'
  return { status, checked: anchors.length, missing, lineDrift, notes }
}

export function verifyKnowledgeNode(claim: { anchors?: readonly KnowledgeAnchor[] } | KnowledgeNode, facts: CodeFacts): VerifyResult {
  return verifyWithLookup(claim, buildLookup(facts))
}

/** 成批核验：查找表只建一次，结果与 claims 同序（比逐个调 verifyKnowledgeNode 省得多）。 */
export function verifyKnowledgeNodes(claims: ReadonlyArray<{ anchors?: readonly KnowledgeAnchor[] } | KnowledgeNode>, facts: CodeFacts): VerifyResult[] {
  const lookup = buildLookup(facts)
  return claims.map((c) => verifyWithLookup(c, lookup))
}

/** 树级核验汇总：逐节点核验，统计三态计数与 stale 清单。 */
export function verifyKnowledgeTree(tree: KnowledgeTree, facts: CodeFacts): TreeVerifySummary {
  const lookup = buildLookup(facts)
  const summary: TreeVerifySummary = {
    nodes: 0,
    verified: 0,
    stale: 0,
    unverifiable: 0,
    anchors: 0,
    missingAnchors: 0,
    lineDrift: 0,
    staleNodes: [],
  }
  const visit = (node: KnowledgeNode): void => {
    const result = verifyWithLookup(node, lookup)
    summary.nodes += 1
    summary.anchors += result.checked
    summary.missingAnchors += result.missing.length
    summary.lineDrift += result.lineDrift.length
    if (result.status === 'verified') summary.verified += 1
    else if (result.status === 'stale') {
      summary.stale += 1
      summary.staleNodes.push({ id: node.id, title: node.title, kind: node.kind, reasons: result.missing.slice(0, 5) })
    } else summary.unverifiable += 1
    for (const c of node.children) visit(c)
  }
  visit(tree.root)
  return summary
}
