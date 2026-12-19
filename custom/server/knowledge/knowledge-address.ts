/**
 * overlay/knowledge · 知识树形寻址（2026-12-18 L055 吸收：淘宝 AI 原生研发 M32 余项收缩吸收）。
 *
 * 定位：文章 §6.3「模型结合任务目标、已确认事实与待决策点，沿树形索引自主寻址，下钻至
 * 最小可执行知识即刻停止」的可执行版。给一段决策焦点文本，从知识树根沿「骨架 → 索引 →
 * 内容」找命中路径，停在不再有命中后代的那一层。不做向量相似度（文章已放弃），只做
 * 确定性词面匹配：
 *   - 查询词：ASCII 词（驼峰/下划线再切子词）与中文二元组；停用词剔除；
 *   - 候选节点＝标题命中查询词的节点（专家骨架节点的摘要也算——那是人写的职责描述；
 *     其余节点的摘要是统计与行号，不参与命中）；只在路径上命中的词不算候选，只作为
 *     上下文计入分数（「在哪」不等于「讲什么」）。一个词都没命中就返回空，不猜；
 *   - 反向排除边界：查询里 `-词` 或 exclude 里的词/节点 id 前缀命中的子树整支剪掉，
 *     并在 excluded 里点名（文章点名的 RAG 缺陷之一是没有排除边界）；
 *   - 最小可执行知识：候选的后代里还有候选的，祖先不单独出列（路径上会经过它）；
 *     专家骨架节点不受此限且排在同分最前——它是「骨架 → 索引 → 内容」的入口，不能被
 *     叶子上的词面噪声吞掉；同文件同名的符号/环境变量引用只列一条并注明条数；
 *   - 预算：命中详情按 budgetChars 分摊，超预算截断并标 truncated。
 *
 * 边界：纯函数，无 IO；输入是 knowledge-tree.ts 的 KnowledgeTree。只回答「哪些节点与
 * 这段文本词面相关、路径怎么走」，不评判文本语义。
 */
import { expandKnowledgeTree, type ExpandResult, type KnowledgeNode, type KnowledgeTree } from './knowledge-tree'

export interface AddressRequest {
  /** 决策焦点文本（任务目标、待决策点）；`-词` 表示反向排除。 */
  query: string
  /** 命中详情的总预算（字符），夹在 200..12000，缺省 4000。 */
  budgetChars?: number
  /** 命中条数上限，夹在 1..10，缺省 5。 */
  limit?: number
  /** 反向排除边界：节点 id 前缀（路径 `custom/server/eval` 或完整 id `unsorted`）或词（`test`）。 */
  exclude?: readonly string[]
}

export interface AddressHit {
  nodeId: string
  title: string
  kind: KnowledgeNode['kind']
  /** 从根到命中节点的 id 路径（不含根）。 */
  pathIds: string[]
  pathTitles: string[]
  depth: number
  /** 2×自身命中词数＋上下文命中词数。 */
  score: number
  /** 命中节点标题/摘要命中的词。 */
  matched: string[]
  /** 只在自身路径或祖先上命中的词（上下文）。 */
  inherited: string[]
  evidence: string[]
  /** 命中节点的按需展开视图（depth=1 带详情，受预算约束）。 */
  view: ExpandResult | null
}

export interface AddressExcluded {
  nodeId: string
  title: string
  reason: string
}

export interface AddressResult {
  query: string
  tokens: string[]
  /** 一个节点都没命中的词。 */
  unmatched: string[]
  hits: AddressHit[]
  excluded: AddressExcluded[]
  budgetChars: number
  truncated: boolean
  stats: { nodes: number; candidates: number; pruned: number }
  notes: string[]
}

const MIN_BUDGET = 200
const MAX_BUDGET = 12000
const DEFAULT_BUDGET = 4000
const MIN_LIMIT = 1
const MAX_LIMIT = 10
const DEFAULT_LIMIT = 5
/** 查询词上限：超出截断并注记（超长查询会把打分拖成 节点数×词数 的重负载）。 */
export const MAX_QUERY_TOKENS = 24
/** 自身命中词权重 2、上下文命中词权重 1。 */
const OWN_WEIGHT = 2

/** 停用词：问法用语与连接词，命中也不说明相关。 */
export const ADDRESS_STOP_WORDS: ReadonlySet<string> = new Set([
  'the', 'and', 'or', 'for', 'with', 'from', 'into', 'this', 'that', 'how', 'what', 'when', 'where', 'which', 'why',
  'does', 'do', 'can', 'should', 'would', 'will', 'are', 'was', 'were', 'have', 'has', 'been', 'about', 'there', 'their',
  '怎么', '如何', '什么', '哪个', '哪些', '一个', '这个', '那个', '需要', '应该', '可以', '没有', '我们', '他们',
])

const CJK_RE = /[\u4e00-\u9fff]+/g
const WORD_SPLIT_RE = /[^A-Za-z0-9_$\u4e00-\u9fff]+/

/** 驼峰与下划线拆子词（先按原大小写拆，再小写——先小写会把驼峰边界抹掉）。 */
function subWords(raw: string): string[] {
  return raw.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[\s_]+/).map((p) => p.toLowerCase()).filter(Boolean)
}

function pushToken(out: string[], seen: Set<string>, raw: string): void {
  const t = raw.toLowerCase()
  if (t.length < 2 || seen.has(t) || ADDRESS_STOP_WORDS.has(t)) return
  seen.add(t)
  out.push(t)
}

/** 查询词切分：ASCII 词按非词字符分隔并拆驼峰/下划线子词；中文连续段整体保留并取二元组。 */
export function tokenizeQuery(query: string): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of query.split(WORD_SPLIT_RE)) {
    if (!raw) continue
    // 整词先入（judgeRun 整体命中比只命中 judge/run 子词更说明相关），再入子词。
    pushToken(out, seen, raw)
    for (const p of subWords(raw)) pushToken(out, seen, p)
  }
  for (const cjk of query.match(CJK_RE) ?? []) {
    if (cjk.length >= 2) pushToken(out, seen, cjk)
    for (let i = 0; i + 1 < cjk.length; i += 1) pushToken(out, seen, cjk.slice(i, i + 2))
  }
  return out
}

/**
 * 查询里写下的一个个词（ASCII 词与中文连续段的原始写法，小写去重）。「未命中」按它报：
 * judgeRun 是一个词，不把它拆出的 judge、run 当成没命中的词；中文二元组跨在两个字之间的碎片同理。
 */
export function queryWords(query: string): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of query.split(WORD_SPLIT_RE)) {
    const w = raw.toLowerCase()
    if (!w || seen.has(w)) continue
    seen.add(w)
    out.push(w)
  }
  return out
}

/** 文本的词面索引：ASCII 词（含拆出的子词与原样整词）与中文二元组，统一小写。 */
export function termsOfText(text: string): Set<string> {
  const terms = new Set<string>()
  for (const raw of text.split(WORD_SPLIT_RE)) {
    if (!raw) continue
    for (const p of subWords(raw)) {
      if (p.length >= 2) terms.add(p)
    }
    const whole = raw.toLowerCase()
    if (whole.length >= 2) terms.add(whole)
  }
  for (const cjk of text.toLowerCase().match(CJK_RE) ?? []) {
    if (cjk.length >= 2) terms.add(cjk)
    for (let i = 0; i + 1 < cjk.length; i += 1) terms.add(cjk.slice(i, i + 2))
  }
  return terms
}

interface NodeTerms {
  title: Set<string>
  id: Set<string>
  summary: Set<string>
}

/** 词面索引按树对象缓存：同一棵树（控制器缓存期内）重复寻址不重算 2 万多个节点的索引。 */
const termsCache = new WeakMap<KnowledgeTree, Map<string, NodeTerms>>()

function nodeTermsOf(tree: KnowledgeTree, node: KnowledgeNode, cache: Map<string, NodeTerms>): NodeTerms {
  const hit = cache.get(node.id)
  if (hit) return hit
  // 符号标题尾部的「（function · 导出）」与环境变量标题前导的 env 是生成记号，不进词面：
  // 否则查 function、导出、env 会把上万片叶子全带出来。
  const titleText = node.kind === 'symbol' ? node.title.replace(/（.*$/, '') : node.kind === 'env' ? node.title.replace(/^env\s+/, '') : node.title
  const terms: NodeTerms = { title: termsOfText(titleText), id: termsOfText(node.id), summary: termsOfText(node.summary) }
  cache.set(node.id, terms)
  return terms
}

interface ChainNode {
  node: KnowledgeNode
  parent: ChainNode | null
  /** 标题/摘要命中的词（非候选为空）。 */
  own: string[]
  /** 只在路径（节点 id）上命中的词。 */
  pathHits: string[]
  evidence: string[]
}

function clampInt(raw: unknown, min: number, max: number, fallback: number): number {
  const n = typeof raw === 'number' && Number.isFinite(raw) ? Math.floor(raw) : fallback
  return Math.max(min, Math.min(max, n))
}

/** 节点是否落在排除前缀下：前缀可写路径（`custom/server/eval`）或完整 id（`unsorted`、`dir:custom/server/eval`）；大小写不敏感。 */
export function idUnderPrefix(id: string, prefix: string): boolean {
  const lowerId = id.toLowerCase()
  const lowerPrefix = prefix.toLowerCase()
  if (lowerId === lowerPrefix) return true
  const kindStripped = lowerPrefix.slice(lowerPrefix.indexOf(':') + 1)
  const bare = lowerId.slice(lowerId.indexOf(':') + 1)
  for (const p of kindStripped === lowerPrefix ? [lowerPrefix] : [lowerPrefix, kindStripped]) {
    if (bare === p || bare.startsWith(`${p}/`) || bare.startsWith(`${p}#`) || bare.startsWith(`${p}@`)) return true
  }
  return false
}

/** 节点是否被排除词命中：标题或路径含该词。 */
function exclusionOf(terms: NodeTerms, words: readonly string[]): string | null {
  for (const w of words) {
    if (terms.title.has(w) || terms.id.has(w)) return `排除词命中：${w}`
  }
  return null
}

/** 从 chain 回溯到根，收集「除 own 以外」的命中词与证据。 */
function inheritedOf(chain: ChainNode, own: readonly string[]): { inherited: string[]; evidence: string[] } {
  const tokens = new Set<string>()
  const evidence: string[] = []
  let cur: ChainNode | null = chain
  while (cur) {
    for (const t of cur.pathHits) {
      if (own.includes(t) || tokens.has(t)) continue
      tokens.add(t)
      evidence.push(cur === chain ? `路径命中 ${t}` : `上级路径命中 ${t}`)
    }
    if (cur !== chain) {
      for (const t of cur.own) {
        if (own.includes(t) || tokens.has(t)) continue
        tokens.add(t)
        evidence.push(`上级命中 ${t}`)
      }
    }
    cur = cur.parent
  }
  return { inherited: [...tokens].sort(), evidence }
}

/**
 * 树形寻址：返回命中路径、命中词、排除项与按预算截断的详情。查询为空或全未命中时 hits 为空。
 */
export function addressKnowledge(tree: KnowledgeTree, request: AddressRequest): AddressResult {
  const budgetChars = clampInt(request.budgetChars, MIN_BUDGET, MAX_BUDGET, DEFAULT_BUDGET)
  const limit = clampInt(request.limit, MIN_LIMIT, MAX_LIMIT, DEFAULT_LIMIT)
  const notes: string[] = []

  // 排除边界：query 里的 `-词` 与 request.exclude 两处合并；含 `/` 或 `:` 的按节点 id 前缀，其余按词。
  const excludePrefixes: string[] = []
  const excludeWords: string[] = []
  const queryWithoutMinus = (request.query ?? '').replace(/(^|\s)-(\S+)/g, (whole: string, lead: string) => {
    // 尾随标点不属于排除词（「-test,」排除的是 test）。
    const lowered = whole.slice(lead.length + 1).replace(/[.,;:!?，。；：！？]+$/, '').toLowerCase()
    if (!lowered) return lead + whole.slice(lead.length + 1)
    if (lowered.includes('/') || lowered.includes(':')) excludePrefixes.push(lowered)
    else excludeWords.push(lowered)
    return lead
  })
  for (const raw of request.exclude ?? []) {
    const e = raw.trim().toLowerCase()
    if (!e) continue
    if (e.includes('/') || e.includes(':')) excludePrefixes.push(e)
    else excludeWords.push(e)
  }

  let tokens = tokenizeQuery(queryWithoutMinus)
  if (tokens.length > MAX_QUERY_TOKENS) {
    notes.push(`查询词 ${tokens.length} 个超过上限 ${MAX_QUERY_TOKENS}，只取前 ${MAX_QUERY_TOKENS} 个`)
    tokens = tokens.slice(0, MAX_QUERY_TOKENS)
  }

  let termsIndex = termsCache.get(tree)
  if (!termsIndex) {
    termsIndex = new Map()
    termsCache.set(tree, termsIndex)
  }
  const stats = { nodes: 0, candidates: 0, pruned: 0 }
  const candidates: ChainNode[] = []
  const excluded: AddressExcluded[] = []
  const excludedSeen = new Set<string>()
  const anyHit = new Set<string>()
  const titleHit = new Set<string>()
  /** 被排除边界剪掉的节点里，标题或骨架摘要命中过的词（落空提示要分清「没命中」与「命中但被剪掉」）。 */
  const excludedTitleHit = new Set<string>()

  const visit = (node: KnowledgeNode, parent: ChainNode | null): void => {
    stats.nodes += 1
    const terms = nodeTermsOf(tree, node, termsIndex)
    if (node.id !== 'root') {
      const prefixHit = excludePrefixes.find((p) => idUnderPrefix(node.id, p))
      const reason = prefixHit ? `排除前缀命中：${prefixHit}` : exclusionOf(terms, excludeWords)
      if (reason) {
        // 整支剪掉：子树节点数记入 pruned，不再向下打分。
        const count = (n: KnowledgeNode): number => 1 + n.children.reduce((acc, c) => acc + count(c), 0)
        stats.pruned += count(node)
        // 被剪子树里出现过的词仍算「命中过」：落空提示要分得清「没命中」与「命中但被剪掉」。
        const collect = (n: KnowledgeNode): void => {
          const nt = n === node ? terms : nodeTermsOf(tree, n, termsIndex)
          for (const t of tokens) {
            const ownHit = nt.title.has(t) || (n.kind === 'skeleton' && nt.summary.has(t))
            if (ownHit || nt.id.has(t)) anyHit.add(t)
            if (ownHit) excludedTitleHit.add(t)
          }
          for (const c of n.children) collect(c)
        }
        collect(node)
        if (!excludedSeen.has(node.id)) {
          excludedSeen.add(node.id)
          excluded.push({ nodeId: node.id, title: node.title, reason })
        }
        return
      }
    }
    const own: string[] = []
    const pathHits: string[] = []
    const evidence: string[] = []
    for (const t of tokens) {
      if (terms.title.has(t)) {
        own.push(t)
        evidence.push(`标题命中 ${t}`)
      } else if (node.kind === 'skeleton' && terms.summary.has(t)) {
        own.push(t)
        evidence.push(`摘要命中 ${t}`)
      } else if (terms.id.has(t)) {
        pathHits.push(t)
      }
    }
    for (const t of own) anyHit.add(t)
    for (const t of pathHits) anyHit.add(t)
    // 根节点的标题是范围名，命中它等于「整个范围都算」，不出列也不算标题命中。
    const isCandidate = own.length > 0 && node.id !== 'root'
    if (isCandidate) {
      for (const t of own) titleHit.add(t)
      stats.candidates += 1
      const chain: ChainNode = { node, parent, own, pathHits, evidence }
      candidates.push(chain)
      for (const c of node.children) visit(c, chain)
      return
    }
    // 非候选节点也进链：命中路径要按真实走法回放，路径命中作为上下文往下传。
    const carry: ChainNode = { node, parent, own: [], pathHits, evidence: [] }
    for (const c of node.children) visit(c, carry)
  }
  visit(tree.root, null)

  // 最小可执行知识：候选的后代里还有候选的，祖先不单独出列；专家骨架节点是入口，不受此限。
  const subsumed = new Set<KnowledgeNode>()
  for (const cand of candidates) {
    let p = cand.parent
    while (p && p.node.id !== 'root') {
      subsumed.add(p.node)
      p = p.parent
    }
  }
  const leaves = candidates.filter((c) => c.node.kind === 'skeleton' || !subsumed.has(c.node))
  // 同文件同名的符号/环境变量引用（同一种东西的多处出现）在结果里并成一条。
  const groupKeyOf = (cand: ChainNode): string => (cand.node.kind === 'symbol' || cand.node.kind === 'env')
    ? `${cand.parent?.node.id ?? ''}|${cand.node.kind}|${cand.node.title}`
    : ''
  const groupCount = new Map<string, number>()
  for (const c of leaves) {
    const k = groupKeyOf(c)
    if (k) groupCount.set(k, (groupCount.get(k) ?? 0) + 1)
  }

  const hits: AddressHit[] = []
  let truncated = false
  if (leaves.length > 0) {
    const scored = leaves
      .map((cand) => {
        const { inherited, evidence } = inheritedOf(cand, cand.own)
        return { cand, inherited, score: OWN_WEIGHT * cand.own.length + inherited.length, evidence: [...cand.evidence, ...evidence] }
      })
      .sort((a, b) => {
        if (a.score !== b.score) return b.score - a.score
        // 同分先专家骨架（入口），再取更深的（更具体），最后按 id 保证确定性。
        const ka = a.cand.node.kind === 'skeleton' ? 0 : 1
        const kb = b.cand.node.kind === 'skeleton' ? 0 : 1
        if (ka !== kb) return ka - kb
        const da = depthOf(a.cand)
        const db = depthOf(b.cand)
        if (da !== db) return db - da
        return a.cand.node.id < b.cand.node.id ? -1 : a.cand.node.id > b.cand.node.id ? 1 : 0
      })
    const seenGroup = new Set<string>()
    const deduped = scored.filter((row) => {
      const k = groupKeyOf(row.cand)
      if (!k) return true
      if (seenGroup.has(k)) return false
      seenGroup.add(k)
      const n = groupCount.get(k) ?? 1
      if (n > 1) row.evidence.push(`同文件另有 ${n - 1} 处同名引用，未逐条列出`)
      return true
    })
    const perHit = Math.max(MIN_BUDGET, Math.floor(budgetChars / limit))
    let used = 0
    for (const { cand, inherited, score, evidence } of deduped) {
      if (hits.length >= limit) {
        truncated = true
        break
      }
      const remain = budgetChars - used
      if (remain < MIN_BUDGET) {
        truncated = true
        break
      }
      const view = expandKnowledgeTree(tree, { nodeId: cand.node.id, depth: 1, budgetChars: Math.min(perHit, remain), includeDetail: true })
      if (view) used += view.chars
      const pathIds: string[] = []
      const pathTitles: string[] = []
      let p = cand.parent
      while (p && p.node.id !== 'root') {
        pathIds.unshift(p.node.id)
        pathTitles.unshift(p.node.title)
        p = p.parent
      }
      hits.push({
        nodeId: cand.node.id,
        title: cand.node.title,
        kind: cand.node.kind,
        pathIds,
        pathTitles,
        depth: pathIds.length,
        score,
        matched: [...cand.own].sort(),
        inherited,
        evidence,
        view,
      })
    }
  }

  const unmatchedTokens = tokens.filter((t) => !anyHit.has(t))
  // 词的任一切分命中就算这个词命中；切不出词的（停用词、单字符）与 `-词` 排除边界不报。
  const unmatched = queryWords(queryWithoutMinus)
    .filter((w) => { const t = tokenizeQuery(w); return t.length > 0 && !t.some((x) => anyHit.has(x)) })
  // 排除清单按节点 id 排序，不随遍历顺序（标题本地化排序）变化。
  excluded.sort((a, b) => (a.nodeId < b.nodeId ? -1 : a.nodeId > b.nodeId ? 1 : 0))
  if (tokens.length === 0) notes.push('查询没有可用词（空、全是停用词或单字符）')
  else if (hits.length === 0) {
    // 落空分开说：一个词都没命中、只在路径上命中、命中的都被排除边界剪掉、其余（都被吸收）。
    notes.push(unmatchedTokens.length === tokens.length
      ? '查询词在知识树里一个都没命中，不返回猜测结果'
      : titleHit.size === 0 && excludedTitleHit.size === 0
        ? '查询词只在路径上命中，没有标题或摘要命中，不返回猜测结果'
        : titleHit.size === 0
          ? '命中的节点都被排除边界剪掉，没有可出列的命中'
          : '没有可出列的命中节点，不返回猜测结果')
  }

  return {
    query: request.query ?? '',
    tokens,
    unmatched,
    hits,
    excluded,
    budgetChars,
    truncated,
    stats,
    notes,
  }
}

function depthOf(chain: ChainNode): number {
  let d = 0
  let p = chain.parent
  while (p && p.node.id !== 'root') {
    d += 1
    p = p.parent
  }
  return d
}
