/**
 * overlay/knowledge · 默认专家骨架（2026-12-19 L055 补）。
 *
 * 问题：L053 的专家骨架只能由环境变量 KNOWLEDGE_FACTS_SKELETON 指定 JSON 文件，仓内没有这样的
 * 文件——默认部署下「专家 10% 骨架」是空的，知识树里只有英文标识符与路径，中文查询零命中。
 *
 * 做法：把仓内人工维护的域索引表读成骨架——根 AGENTS.md「目录导航」、custom/server/AGENTS.md
 * 「关键域索引」、custom/client/AGENTS.md「目录速查」。每行「| `路径` | 职责 |」是一个骨架节点：
 * 标题＝相对路径、摘要＝职责原文、match.pathPrefix＝路径；路径互为父子目录时按最深匹配嵌套。
 * 读时抽取、不落盘：域索引是单一事实源，不另建骨架配置；显式骨架存在时以显式为准。
 *
 * 边界：
 *   - 只读三份固定位置的小文件（各至多 1 MiB，不跟符号链接）；没有索引表就没有默认骨架；
 *   - 锚点取域目录下至多 8 个已被事实层扫到的代码文件：域下代码整体消失时核验判过期；
 *   - 解析是行级的：标题行、分隔行、首格没有反引号路径的行都跳过，不猜。
 */
import { lstatSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { KnowledgeSkeletonNode } from './knowledge-tree'

/** 默认骨架的来源文件（仓内相对路径，顺序即解析顺序）。 */
export const DEFAULT_SKELETON_SOURCES = ['AGENTS.md', 'custom/server/AGENTS.md', 'custom/client/AGENTS.md'] as const

/** 认作域索引的章节：标题文字含其中之一，到下一个任意级别标题为止。 */
export const SKELETON_INDEX_HEADINGS = ['关键域索引', '目录导航', '目录速查'] as const

export const MAX_SKELETON_SOURCE_BYTES = 1024 * 1024
export const MAX_SKELETON_NODES = 200
const MAX_SUMMARY_CHARS = 600
const MAX_ANCHORS_PER_NODE = 8

export interface DomainIndexRow {
  /** 索引表首格的路径（去掉尾斜杠，相对所在 AGENTS.md 的目录）。 */
  path: string
  summary: string
  /** 在来源文件里的行号（1-based）。 */
  line: number
}

export interface DomainIndexSource {
  /** 仓内相对路径。 */
  path: string
  markdown: string
}

export interface SkeletonSourceReport {
  path: string
  rows: number
  nodes: number
  problem?: string
}

export interface DefaultSkeletonReport {
  skeleton: KnowledgeSkeletonNode[]
  sources: SkeletonSourceReport[]
  problems: string[]
}

export interface SkeletonStamp {
  /** 仓内相对路径。 */
  path: string
  mtimeMs: number
}

function isBoundary(parent: string, child: string): boolean {
  return parent === child || child.startsWith(parent.endsWith('/') ? parent : `${parent}/`)
}

/** 域索引表 → 行（纯函数）。只认「标题含索引关键词的章节」里的两列表格。 */
export function parseDomainIndex(markdown: string): DomainIndexRow[] {
  const rows: DomainIndexRow[] = []
  let inSection = false
  const lines = markdown.split('\n')
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? ''
    if (/^#{1,6}\s/.test(line)) {
      inSection = SKELETON_INDEX_HEADINGS.some((h) => line.includes(h))
      continue
    }
    const trimmed = line.trim()
    if (!inSection || !trimmed.startsWith('|')) continue
    const cells = trimmed.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim())
    const first = cells[0] ?? ''
    // 分隔行（|---|---|）与表头行（首格没有反引号路径）都跳过。
    if (cells.length < 2 || !first || /^[-: ]*$/.test(first)) continue
    const path = /`([^`]+)`/.exec(first)?.[1]?.trim().replace(/\/+$/, '') ?? ''
    if (!path || path.startsWith('/') || path.split('/').includes('..')) continue
    const summary = cleanSummary(cells[1] ?? '')
    if (!summary) continue
    rows.push({ path, summary, line: i + 1 })
  }
  return rows
}

/** 职责原文去 Markdown 记号（反引号、加粗）、折叠空白、限长；不改措辞。 */
export function cleanSummary(text: string): string {
  const flat = text.replace(/`/g, '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim()
  return flat.length <= MAX_SUMMARY_CHARS ? flat : `${flat.slice(0, MAX_SUMMARY_CHARS)}…`
}

/** 域目录的锚点文件：自身是文件就取自身；先取目录下的直接代码文件，没有就取其下任意深度的文件。 */
function anchorFilesOf(full: string, sortedFiles: readonly string[]): string[] {
  if (sortedFiles.includes(full)) return [full]
  const prefix = `${full}/`
  const direct: string[] = []
  const nested: string[] = []
  for (const f of sortedFiles) {
    if (!f.startsWith(prefix)) continue
    const rest = f.slice(prefix.length)
    if (rest.includes('/')) nested.push(f)
    else direct.push(f)
    if (direct.length >= MAX_ANCHORS_PER_NODE) break
  }
  return (direct.length > 0 ? direct : nested).slice(0, MAX_ANCHORS_PER_NODE)
}

export interface BuildDefaultSkeletonOptions {
  /** 事实层扫到的仓内相对路径：用来取锚点并点名「域下没有代码文件」的行；不传则不取锚点、不点名。 */
  knownFiles?: readonly string[]
  /** 知识范围（仓内相对目录）：节点路径是范围的祖先或范围落在节点路径之下才保留；缺省整仓。 */
  scope?: string
}

/**
 * 域索引 → 骨架（纯函数）。范围外的行直接跳过（不计数、不点名）；同一路径在多份索引里
 * 重复出现时取先出现的一份。
 */
export function buildDefaultSkeleton(sources: readonly DomainIndexSource[], options: BuildDefaultSkeletonOptions = {}): DefaultSkeletonReport {
  const knownFiles = options.knownFiles ?? []
  const scope = options.scope ?? ''
  const wholeRepo = !scope || scope === '.'
  const sortedFiles = [...knownFiles].sort()
  const reports: SkeletonSourceReport[] = []
  const problems: string[] = []
  interface Draft { node: KnowledgeSkeletonNode; full: string }
  const drafts: Draft[] = []
  const seen = new Set<string>()
  let overflowed = false
  for (const src of sources) {
    const base = src.path.includes('/') ? src.path.slice(0, src.path.lastIndexOf('/')) : ''
    const rows = parseDomainIndex(src.markdown)
    let nodes = 0
    for (const row of rows) {
      const full = base ? `${base}/${row.path}` : row.path
      if (seen.has(full)) continue
      if (!wholeRepo && !isBoundary(scope, full) && !isBoundary(full, scope)) continue
      if (drafts.length >= MAX_SKELETON_NODES) {
        overflowed = true
        break
      }
      seen.add(full)
      drafts.push({
        node: { id: `${src.path}:${row.path}`, title: row.path, summary: row.summary, match: { pathPrefix: full } },
        full,
      })
      nodes += 1
    }
    const problem = rows.length === 0 ? '没有读到域索引表（需要标题含「关键域索引」「目录导航」或「目录速查」的两列表格）' : undefined
    reports.push({ path: src.path, rows: rows.length, nodes, ...(problem ? { problem } : {}) })
  }
  if (overflowed) problems.push(`域索引节点超过 ${MAX_SKELETON_NODES} 个，只取前 ${MAX_SKELETON_NODES} 个`)

  const placed = new Map<string, KnowledgeSkeletonNode>()
  const top: KnowledgeSkeletonNode[] = []
  // 先放浅的再放深的：深路径总能找到已成节点的父目录。
  drafts.sort((a, b) => a.full.length - b.full.length || (a.full < b.full ? -1 : 1))
  for (const d of drafts) {
    const node = d.node
    if (knownFiles.length > 0) {
      const anchors = anchorFilesOf(d.full, sortedFiles)
      if (anchors.length === 0) problems.push(`域 ${d.full} 下没有被事实层扫到的代码文件`)
      else node.anchors = anchors.map((path) => ({ path }))
    }
    const parent = [...placed.keys()].filter((p) => p !== d.full && isBoundary(p, d.full)).sort((a, b) => b.length - a.length)[0]
    placed.set(d.full, node)
    const parentNode = parent ? placed.get(parent) : undefined
    if (parentNode) parentNode.children = [...(parentNode.children ?? []), node]
    else top.push(node)
  }
  // 出表顺序按路径字典序，不随索引行序或路径长度变化。
  const byPath = (a: KnowledgeSkeletonNode, b: KnowledgeSkeletonNode): number => {
    const pa = a.match?.pathPrefix ?? ''
    const pb = b.match?.pathPrefix ?? ''
    return pa < pb ? -1 : pa > pb ? 1 : 0
  }
  for (const n of placed.values()) n.children?.sort(byPath)
  return { skeleton: top.sort(byPath), sources: reports, problems }
}

/** 来源文件指纹（路径＋mtime）：缺文件不记，符号链接与非普通文件不记。 */
export function defaultSkeletonStamp(root: string): SkeletonStamp[] {
  const out: SkeletonStamp[] = []
  for (const rel of DEFAULT_SKELETON_SOURCES) {
    try {
      const st = lstatSync(join(root, rel))
      if (st.isFile() && !st.isSymbolicLink()) out.push({ path: rel, mtimeMs: st.mtimeMs })
    } catch {
      // 缺文件就没有这份来源，不算错误。
    }
  }
  return out
}

/** 按指纹读来源文件：读失败或超过上限的不返回，并在 problems 里点名。 */
export function readDefaultSkeletonSources(root: string, stamps: readonly SkeletonStamp[]): { sources: DomainIndexSource[]; problems: string[] } {
  const sources: DomainIndexSource[] = []
  const problems: string[] = []
  for (const stamp of stamps) {
    const abs = join(root, stamp.path)
    try {
      const st = lstatSync(abs)
      if (!st.isFile() || st.isSymbolicLink()) continue
      if (st.size > MAX_SKELETON_SOURCE_BYTES) {
        problems.push(`域索引 ${stamp.path} 超过 ${MAX_SKELETON_SOURCE_BYTES} 字节，不读`)
        continue
      }
      sources.push({ path: stamp.path, markdown: readFileSync(abs, 'utf8') })
    } catch (e) {
      problems.push(`域索引 ${stamp.path} 读取失败（${e instanceof Error ? e.message : String(e)}）`)
    }
  }
  return { sources, problems }
}

/** 骨架节点总数。 */
export function countSkeletonNodes(nodes: readonly KnowledgeSkeletonNode[]): number {
  return nodes.reduce((acc, n) => acc + 1 + countSkeletonNodes(n.children ?? []), 0)
}
