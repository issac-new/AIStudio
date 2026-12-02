// custom/server/friction/dedup.ts
// Task 5：知识四档去重与全库索引（main / applications / candidate / candidate/auto 四层）。
// 相似度只用归一化文本二元组 Dice（简报锁定实现，不新增依赖）；阈值固定：
// duplicate >= 0.92、review >= 0.70、正式决策知识覆盖 domain 候选 migrate >= 0.5。
// 形状由 docs/superpowers/specs/2026-12-02-qianwen-friction-knowledge-evolution-design.md E5/M09 锁定。
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import type { Dirent } from 'node:fs'
import { join, relative } from 'node:path'
import type { AssetCandidateDraft, DuplicateClass } from './types'

export interface KnowledgeIndexEntry {
  /** 绝对路径 */
  path: string
  /** 相对知识库根的路径（如 candidate/auto/KB-CANDIDATE-FRICTION-001.md） */
  rel: string
  /** frontmatter id；缺失时为空串 */
  id: string
  status: string
  type: string
  /** 正文首个 `# ` 标题（无则空串） */
  title: string
  /** 正文首个非标题、非引用段（正文首段） */
  excerpt: string
  /** frontmatter frictionSourceHash（摩擦来源指纹，仅摩擦自动写入的文件携带） */
  sourceHash?: string
}

export interface KnowledgeIndexResult {
  entries: KnowledgeIndexEntry[]
  /** 符号链接与解析失败等被跳过的文件数（不炸，只计数） */
  skipped: number
}

export function bigramDice(a: string, b: string): number {
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, '').replace(/[^\p{L}\p{N}]/gu, '')
  const grams = (s: string) => {
    const text = norm(s)
    const out = new Set<string>()
    for (let i = 0; i < text.length - 1; i += 1) out.add(text.slice(i, i + 2))
    return out
  }
  const left = grams(a)
  const right = grams(b)
  if (!left.size || !right.size) return left.size === right.size ? 1 : 0
  let hit = 0
  for (const gram of left) if (right.has(gram)) hit += 1
  return 2 * hit / (left.size + right.size)
}

// 阈值单一事实源：简报与规格锁定，不得由调用方注入。
const DUPLICATE_THRESHOLD = 0.92
const REVIEW_THRESHOLD = 0.7
const DECISION_COVER_THRESHOLD = 0.5

/**
 * 四档去重判定。顺序：同 id 冲突 → 决策知识覆盖（migrate）→ 全库最高相似度分档。
 * 仅返回判定结果，不落盘；调用方（写入编排层）据此决定是否自动写。
 */
export function classifyDuplicate(draft: AssetCandidateDraft, entries: KnowledgeIndexEntry[]): DuplicateClass {
  // 同 id 已存在：身份冲突按 duplicate 处理（相似度满档，语义=完全同一目标）
  const sameId = entries.find(e => e.id !== '' && e.id === draft.id)
  if (sameId) return { action: 'duplicate', matchId: sameId.id, similarity: 1, reason: '同 id 知识已存在' }

  // 决策知识覆盖：domain 候选命中正式 decision 知识 → migrate（只生成迁移建议，不自动写）
  if (draft.knowledgeSubtype === 'domain') {
    let bestDecision: { entry: KnowledgeIndexEntry; similarity: number } | null = null
    for (const e of entries) {
      if (e.type !== 'decision') continue
      const similarity = bigramDice(draft.statement, `${e.excerpt}${e.title}`)
      if (similarity >= DECISION_COVER_THRESHOLD && (!bestDecision || similarity > bestDecision.similarity)) {
        bestDecision = { entry: e, similarity }
      }
    }
    if (bestDecision) {
      return {
        action: 'migrate',
        matchId: bestDecision.entry.id,
        similarity: bestDecision.similarity,
        reason: '正式决策知识已覆盖该领域陈述，应迁移引用而非新写候选',
      }
    }
  }

  // 全库最高相似度分档
  let best: { entry: KnowledgeIndexEntry; similarity: number } | null = null
  for (const e of entries) {
    const basis = `${e.excerpt}${e.title}`
    if (!basis) continue
    const similarity = bigramDice(draft.statement, basis)
    if (!best || similarity > best.similarity) best = { entry: e, similarity }
  }
  if (best && best.similarity >= DUPLICATE_THRESHOLD) {
    return { action: 'duplicate', matchId: best.entry.id, similarity: best.similarity, reason: '与已有知识高度相似，禁止重复入库' }
  }
  if (best && best.similarity >= REVIEW_THRESHOLD) {
    return { action: 'review', matchId: best.entry.id, similarity: best.similarity, reason: '与已有知识部分相似，转人工确认' }
  }
  return { action: 'fresh', reason: '全库无显著相似条目' }
}

/** 解析单文件 frontmatter（id/status/type/frictionSourceHash）与正文标题、首段；解析失败返回 null。 */
function parseMarkdownFile(full: string, root: string): KnowledgeIndexEntry | null {
  let raw: string
  try {
    raw = readFileSync(full, 'utf8')
  } catch {
    return null
  }
  const lines = raw.split('\n')
  let metaLines: string[] = []
  let bodyLines = lines
  if (lines[0]?.trim() === '---') {
    let close = -1
    for (let i = 1; i < lines.length; i += 1) {
      if (lines[i]?.trim() === '---') { close = i; break }
    }
    // frontmatter 未闭合 = 解析失败（坏档不猜测）
    if (close < 0) return null
    metaLines = lines.slice(1, close)
    bodyLines = lines.slice(close + 1)
  }
  const meta: Record<string, string> = {}
  for (const line of metaLines) {
    const m = /^([A-Za-z][A-Za-z0-9_-]*):\s*(.*)$/.exec(line)
    if (!m) continue
    // 标量取值去一层双引号（本仓知识 frontmatter 的 yamlStr 约定）；列表值留空
    meta[m[1]] = m[2].replace(/^"(.*)"$/, '$1').trim()
  }
  let title = ''
  let excerpt = ''
  for (const line of bodyLines) {
    const trimmed = line.trim()
    if (!trimmed) continue
    if (trimmed.startsWith('#')) {
      if (!title) title = trimmed.replace(/^#+\s*/, '').trim()
      continue
    }
    if (trimmed.startsWith('>')) continue
    excerpt = trimmed
    break
  }
  return {
    path: full,
    rel: relative(root, full),
    id: meta.id ?? '',
    status: meta.status ?? '',
    type: meta.type ?? '',
    title,
    excerpt,
    sourceHash: meta.frictionSourceHash || undefined,
  }
}

/**
 * 扫描知识库四层的 .md 文件建索引。符号链接（文件或目录）一律跳过并计入 skipped
 * （防逃逸：候选根内的符号链接不得把索引带出根）；单文件解析失败同样跳过计数，不抛出。
 * candidate 层递归但排除 auto 子目录（auto 单独一层扫，避免双计）。
 */
export function indexKnowledge(root: string): KnowledgeIndexResult {
  const entries: KnowledgeIndexEntry[] = []
  let skipped = 0
  if (!root || !existsSync(root)) return { entries, skipped }

  const collect = (dir: string, excludeDirName?: string): void => {
    // 层目录缺失是正常空库（fail-soft），不算 skipped；只统计坏文件
    if (!existsSync(dir)) return
    let dirents: Dirent[]
    try {
      dirents = readdirSync(dir, { withFileTypes: true })
    } catch {
      skipped += 1
      return
    }
    for (const d of dirents) {
      const full = join(dir, d.name)
      // 符号链接不入索引（lstat 语义：不跟随）
      if (d.isSymbolicLink()) { skipped += 1; continue }
      if (d.isDirectory()) {
        if (excludeDirName && d.name === excludeDirName) continue
        collect(full)
        continue
      }
      if (!d.name.endsWith('.md')) continue
      const parsed = parseMarkdownFile(full, root)
      if (!parsed) { skipped += 1; continue }
      entries.push(parsed)
    }
  }

  // 四层：main、applications、candidate（排除 auto）、candidate/auto
  collect(join(root, 'main'))
  collect(join(root, 'applications'))
  collect(join(root, 'candidate'), 'auto')
  collect(join(root, 'candidate', 'auto'))
  return { entries, skipped }
}
