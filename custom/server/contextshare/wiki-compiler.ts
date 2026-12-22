// 项目知识 Wiki 纯编译器（L058 吸收 M12）：只产页面 body 与每页自动冲突记录。
// 约束：不碰文件系统与外部服务，冲突判定统一委托 ./claim-resolution（纯函数模块），不拼尾注、不写文件。
import type { CompileOutput, CompileSourceEntry, ContextConflict } from './types'
import { resolveSubjectConflicts } from './claim-resolution'

export function slugifyTitle(title: string, fallback: string): string {
  const clean = (s: string): string =>
    (s || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9一-鿿]+/g, '-') // 一-鿿 即 CJK 统一表意文字 U+4E00..U+9FFF
      .replace(/^-+|-+$/g, '')
      .replace(/^\.+/g, '')
  let slug = clean(title)
  if (!slug) slug = clean(fallback)
  if (!slug) slug = 'page'
  slug = slug.slice(0, 60).replace(/-+$/g, '')
  if (!slug) slug = 'page'
  return slug
}

// 纯字符串散列（FNV-1a 32 位），仅用于空标题 slug 的稳定兜底，不作安全用途。
function shortHashHex(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, '0')
}

function flat(text: string): string {
  return (text ?? '').replace(/\s+/g, ' ').trim()
}

function sanitizeSingleLine(text: string): string {
  return flat(text).replace(/[:：]\s*/g, '：').replace(/^[-[\]{}*#>]+/, '').trim() || '未命名页'
}

function safeDescription(text: string): string {
  // frontmatter description 要求单行非空且不提「冲突」二字。
  const cleaned = sanitizeSingleLine(text).replace(/冲突/g, '分歧待核')
  return cleaned
}

interface SubjectGroupOutcome {
  conflicts: ContextConflict[]
  matchSentences: string[]
  resolvedNotes: string[]
  activeKeys: string[]
}

function resolveSubjectGroups(
  entries: CompileSourceEntry[],
  nowSec: number,
  makeMatchText: (label: string) => string,
): SubjectGroupOutcome {
  return resolveSubjectConflicts({ entries, nowSec, makeMatchText })
}

function sliceLabel(text: string, max: number): string {
  const t = flat(text).replace(/[「」\n]/g, '') || '相关结论'
  return t.length > max ? t.slice(0, max) : t
}

interface WikiPageDraft {
  relPath: string
  category: 'concept' | 'entity' | 'decision' | 'analysis'
  frontmatterType: string
  title: string
  description: string
  content: string
  conflicts: ContextConflict[]
}

function renderKnowledgePage(draft: Omit<WikiPageDraft, 'content'> & { intro: string; bodyLines: string[] }): string {
  // JSON.stringify 双引号标量是合法 YAML 1.2 标量，转义引号、反斜杠、冒号与 #，防 YAML 注入/截断（P2-3）。
  return [
    '---',
    `type: ${draft.frontmatterType}`,
    `title: ${JSON.stringify(draft.title)}`,
    `description: ${JSON.stringify(draft.description)}`,
    'tags: [team-context]',
    '---',
    `# ${draft.title}`,
    '',
    draft.intro,
    '',
    ...draft.bodyLines,
    '',
  ].join('\n')
}

function renderIndexPage(title: string, pages: WikiPageDraft[]): string {
  const description = '本 Wiki 汇总团队已共享的上下文、约束与主题知识，供成员按主题查阅。'
  const lines: string[] = [
    '---',
    'type: index',
    `title: ${JSON.stringify(title)}`,
    `description: ${JSON.stringify(description)}`,
    'tags: [team-context]',
    '---',
    `# ${title}`,
    '',
    '本页按页型导航本 Wiki 的全部活跃页面，每条链接附该页自身描述与相对路径。',
    '',
  ]
  const groups: Array<{ heading: string; category: WikiPageDraft['category'] }> = [
    { heading: '## 概念', category: 'concept' },
    { heading: '## 主题对象', category: 'entity' },
    { heading: '## 决策', category: 'decision' },
    { heading: '## 分析', category: 'analysis' },
  ]
  for (const g of groups) {
    const inGroup = pages.filter((p) => p.category === g.category).sort((a, b) => (a.relPath < b.relPath ? -1 : a.relPath > b.relPath ? 1 : 0))
    if (inGroup.length === 0) continue
    lines.push(g.heading, '')
    for (const p of inGroup) {
      // 索引描述必须逐字复用该页 frontmatter description。
      lines.push(`- [${p.title}](${p.relPath})：${p.description}`)
    }
    lines.push('')
  }
  return lines.join('\n')
}

export function compileProjectWiki(input: { title?: string; entries: CompileSourceEntry[]; nowSec: number }): CompileOutput {
  const drafts: WikiPageDraft[] = []
  const conflictsByPage: Record<string, ContextConflict[]> = {}
  const usedRelPaths = new Set<string>()

  const allocatePath = (preferred: string): string => {
    if (!usedRelPaths.has(preferred)) {
      usedRelPaths.add(preferred)
      return preferred
    }
    const dot = preferred.lastIndexOf('.')
    const stem = dot > 0 ? preferred.slice(0, dot) : preferred
    const ext = dot > 0 ? preferred.slice(dot) : '.md'
    let n = 2
    let candidate = `${stem}-${n}${ext}`
    while (usedRelPaths.has(candidate)) {
      n++
      candidate = `${stem}-${n}${ext}`
    }
    usedRelPaths.add(candidate)
    return candidate
  }

  const byKey = (a: CompileSourceEntry, b: CompileSourceEntry): number => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
  const entryBullet = (e: CompileSourceEntry): string =>
    `- ${flat(e.text)}（[${e.evidenceLevel}] 来源：${e.sourceRef.path}:${e.sourceRef.line}）`

  const topicGroups = (list: CompileSourceEntry[], fallbackTopic: string): Array<[string, CompileSourceEntry[]]> => {
    const map = new Map<string, CompileSourceEntry[]>()
    for (const e of list) {
      const topic = flat(e.topic) || fallbackTopic
      const arr = map.get(topic) ?? []
      arr.push(e)
      map.set(topic, arr)
    }
    return Array.from(map.entries())
      .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
      .map(([topic, arr]) => [topic, [...arr].sort(byKey)] as [string, CompileSourceEntry[]])
  }

  // 1. 约束与机制概念 → concept/<topicSlug>.md
  const constraints = input.entries.filter((e) => e.kind === 'constraint')
  for (const [topic, group] of topicGroups(constraints, '约束规则')) {
    const slug = slugifyTitle(topic, `item-${shortHashHex(topic)}`)
    const relPath = allocatePath(`concept/${slug}.md`)
    const title = sanitizeSingleLine(topic)
    const description = safeDescription(`汇总「${title}」机制与约束相关的共享规则、适用条件与来源依据。`)
    const { conflicts, matchSentences, resolvedNotes } = resolveSubjectGroups(group, input.nowSec, (label) =>
      `关于「${label}」的说法尚未达成一致，现有共享来源无显式取代依据，各陈述并列保留。`,
    )
    const bodyLines: string[] = []
    for (const s of matchSentences) bodyLines.push(s, '')
    for (const note of resolvedNotes) bodyLines.push(`- 已消解依据：${note}`, '')
    bodyLines.push('## 规则要点', '', ...group.map(entryBullet))
    const content = renderKnowledgePage({
      relPath,
      category: 'concept',
      frontmatterType: 'concept',
      title,
      description,
      conflicts,
      intro: `本页汇总「${title}」相关的团队共享约束与机制说明，共 ${group.length} 条来源条目，全部附原始证据级别与行号锚点。`,
      bodyLines,
    })
    drafts.push({ relPath, category: 'concept', frontmatterType: 'concept', title, description, content, conflicts })
  }

  // 2. pool / experience → entity/<topicSlug>.md（同主题一页聚合）
  const poolLike = input.entries.filter((e) => e.kind === 'pool' || e.kind === 'experience')
  for (const [topic, group] of topicGroups(poolLike, '主题')) {
    const slug = slugifyTitle(topic, `item-${shortHashHex(topic)}`)
    const relPath = allocatePath(`entity/${slug}.md`)
    const title = sanitizeSingleLine(topic)
    const description = safeDescription(`汇总「${title}」主题下团队已共享的事实、偏好与经验条目及出处。`)
    const { conflicts, matchSentences, resolvedNotes } = resolveSubjectGroups(group, input.nowSec, (label) =>
      `关于「${label}」的说法尚未达成一致，现有共享来源无显式取代依据，各陈述并列保留。`,
    )
    const bodyLines: string[] = []
    for (const s of matchSentences) bodyLines.push(s, '')
    for (const note of resolvedNotes) bodyLines.push(`- 已消解依据：${note}`, '')
    bodyLines.push('## 主题条目', '', ...group.map(entryBullet))
    const content = renderKnowledgePage({
      relPath,
      category: 'entity',
      frontmatterType: 'entity',
      title,
      description,
      conflicts,
      intro: `本页围绕「${title}」这一具名主题聚合团队共享信息，共收录 ${group.length} 条共享条目，按来源行号可回查。`,
      bodyLines,
    })
    drafts.push({ relPath, category: 'entity', frontmatterType: 'entity', title, description, content, conflicts })
  }

  // 3. decision → decision/<topicSlug>.md（页面分组只认 topic，不借用主张裁决组键，防路径残片标题页 N-1）
  const decisions = input.entries.filter((e) => e.kind === 'decision')
  const decisionMap = new Map<string, CompileSourceEntry[]>()
  for (const e of decisions) {
    const subject = flat(e.topic) || '综合决策'
    const arr = decisionMap.get(subject) ?? []
    arr.push(e)
    decisionMap.set(subject, arr)
  }
  const decisionTopics = Array.from(decisionMap.entries()).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
  for (const [subject, arr] of decisionTopics) {
    const group = [...arr].sort(byKey)
    const slug = slugifyTitle(subject, `item-${shortHashHex(subject)}`)
    const relPath = allocatePath(`decision/${slug}.md`)
    const title = sanitizeSingleLine(subject)
    const description = safeDescription(`记录「${title}」相关的过程决策、依据与已否备选，保留来源锚点供核对。`)
    const { conflicts, matchSentences, resolvedNotes, activeKeys } = resolveSubjectGroups(group, input.nowSec, (label) =>
      `关于「${label}」的决策结论尚未达成一致，现有共享来源无显式取代依据，各陈述并列保留。`,
    )
    const activeSet = new Set(activeKeys)
    const activeGroup = group.filter((e) => activeSet.has(e.key))
    const supersededGroup = group.filter((e) => !activeSet.has(e.key))
    const bodyLines: string[] = []
    for (const s of matchSentences) bodyLines.push(s, '')
    for (const note of resolvedNotes) bodyLines.push(`- 已消解依据：${note}`, '')
    bodyLines.push('## 当前有效陈述', '', ...activeGroup.map(entryBullet))
    if (supersededGroup.length > 0) {
      bodyLines.push('', '## 已被取代的旧说法（历史留痕）', '', ...supersededGroup.map(entryBullet))
    }
    const content = renderKnowledgePage({
      relPath,
      category: 'decision',
      frontmatterType: 'method',
      title,
      description,
      conflicts,
      intro: `本页记录「${title}」的过程决策陈述与依据（被否备选随来源陈述一并保留），共 ${group.length} 条来源记录。`,
      bodyLines,
    })
    drafts.push({ relPath, category: 'decision', frontmatterType: 'method', title, description, content, conflicts })
  }

  // 4. pending → analysis/open-items.md（未决业务事项清单，正常正文呈现）
  const pendingItems = input.entries.filter((e) => e.kind === 'pending').sort(byKey)
  const openTitle = '未决事项与待认领项'
  const openDescription = '汇总团队过程源中仍处记档待定状态的未决事项、责任人与回看日期。'
  const openLines: string[] = ['## 未决事项', '']
  if (pendingItems.length === 0) {
    openLines.push('当前输入来源中没有未决事项。')
  } else {
    for (const e of pendingItems) {
      const reviewMatch = e.text.match(/回看(?:日)?[:：]\s*(\d{4}-\d{2}-\d{2})/)
      const reviewBy = reviewMatch && reviewMatch[1] ? reviewMatch[1] : '-'
      const owner = e.ownerTag && e.ownerTag.trim() ? e.ownerTag.trim() : '待认领'
      openLines.push(`- ${flat(e.text)}（owner：${owner}；回看：${reviewBy}；来源：${e.sourceRef.path}:${e.sourceRef.line}）`)
    }
  }
  if (pendingItems.length > 0) {
    const openRel = 'analysis/open-items.md'
    usedRelPaths.add(openRel)
    drafts.push({
      relPath: openRel,
      category: 'analysis',
      frontmatterType: 'analysis',
      title: openTitle,
      description: openDescription,
      content: renderKnowledgePage({
        relPath: openRel,
        category: 'analysis',
        frontmatterType: 'analysis',
        title: openTitle,
        description: openDescription,
        conflicts: [],
        intro: `本页汇总团队共享过程源中尚未关闭的待办与挂账事项，共 ${pendingItems.length} 条，供成员认领与按期回看。`,
        bodyLines: openLines,
      }),
      conflicts: [],
    })
  }

  const bodies: Record<string, string> = {}
  drafts.sort((a, b) => (a.relPath < b.relPath ? -1 : a.relPath > b.relPath ? 1 : 0))
  for (const d of drafts) {
    bodies[d.relPath] = d.content
    conflictsByPage[d.relPath] = d.conflicts
  }

  const wikiTitle = sanitizeSingleLine(input.title && input.title.trim() ? input.title : '项目知识 Wiki')
  // 没有任何有效内容页时不产空导航页（配合 skippedPages 真实计数，P1-5）
  if (drafts.length > 0) {
    bodies['index.md'] = renderIndexPage(wikiTitle, drafts)
    conflictsByPage['index.md'] = []
  }

  const conflictCount = Object.values(conflictsByPage).reduce((sum, list) => sum + list.length, 0)
  return {
    bodies,
    conflictsByPage,
    stats: {
      pageCount: Object.keys(bodies).length,
      conceptCount: drafts.filter((d) => d.category === 'concept').length,
      entityCount: drafts.filter((d) => d.category === 'entity').length,
      decisionCount: drafts.filter((d) => d.category === 'decision').length,
      openItemCount: pendingItems.length,
      conflictCount,
    },
  }
}
