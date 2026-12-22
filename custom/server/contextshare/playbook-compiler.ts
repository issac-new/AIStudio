// 团队作战手册纯编译器（L058 吸收 M13）：按主题一层目录产出蒸馏页与可选索引。
// 约束：不碰文件系统与外部服务，冲突判定统一委托 ./claim-resolution；证据标签原样透传不升级，不建可见冲突章节。
import type { CompileOutput, CompileSourceEntry, ContextConflict } from './types'
import { resolveSubjectConflicts } from './claim-resolution'

function slugifyTopic(title: string, fallback: string): string {
  const clean = (s: string): string =>
    (s || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9一-鿿]+/g, '-') // 一-鿿 即 CJK 统一表意文字 U+4E00..U+9FFF
      .replace(/^-+|-+$/g, '')
      .replace(/^\.+/g, '')
  let slug = clean(title)
  if (!slug) slug = clean(fallback)
  if (!slug) slug = 'topic'
  slug = slug.slice(0, 60).replace(/-+$/g, '')
  return slug || 'topic'
}

function flat(text: string): string {
  return (text ?? '').replace(/\s+/g, ' ').trim()
}

function cleanTitle(text: string): string {
  return flat(text).replace(/^[-[\]{}*#>]+/, '').trim() || '通用主题'
}

function safeDescription(text: string): string {
  return flat(text).replace(/冲突/g, '分歧待核') || '汇总团队共享的可复用做法与适用边界。'
}

function resolveSubjectGroups(entries: CompileSourceEntry[], nowSec: number): { conflicts: ContextConflict[]; matchSentences: string[]; resolvedNotes: string[] } {
  return resolveSubjectConflicts({
    entries,
    nowSec,
    makeMatchText: (label) => `在该主题的适用取值上，围绕「${label}」现有共享来源尚未给出一致结论（详见上方各条来源陈述与尾注冲突记录）。`,
  })
}

function isTroubleshooting(entry: CompileSourceEntry): boolean {
  return /错|失败|排查|异常|原因|修复|报错/.test(entry.text) || entry.kind === 'experience'
}

function isChecklist(entry: CompileSourceEntry): boolean {
  return entry.kind === 'constraint' || entry.kind === 'pool'
}

export function compileTeamPlaybook(input: { entries: CompileSourceEntry[]; withIndex?: boolean; nowSec: number }): CompileOutput {
  const topicMap = new Map<string, CompileSourceEntry[]>()
  for (const e of input.entries) {
    if (!flat(e.text)) continue
    const topic = cleanTitle(e.topic || '通用主题')
    const arr = topicMap.get(topic) ?? []
    arr.push(e)
    topicMap.set(topic, arr)
  }

  const bodies: Record<string, string> = {}
  const conflictsByPage: Record<string, ContextConflict[]> = {}
  const usedRelPaths = new Set<string>()
  const indexItems: Array<{ title: string; relPath: string; description: string }> = []
  let evidenceTotal = 0
  let conflictTotal = 0

  const sortedTopics = Array.from(topicMap.entries()).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
  for (const [topic, rawGroup] of sortedTopics) {
    // 按 key 去重后排序，保证同输入不同顺序产同字节页面。
    const dedup = new Map<string, CompileSourceEntry>()
    for (const e of [...rawGroup].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))) {
      if (!dedup.has(e.key)) dedup.set(e.key, e)
    }
    const group = Array.from(dedup.values())
    if (group.length === 0) continue

    const safeTopic = slugifyTopic(topic, 'topic')
    let dirName = safeTopic
    let seq = 2
    while (usedRelPaths.has(`${dirName}/${dirName}.md`)) {
      dirName = `${safeTopic}-${seq}`
      seq++
    }
    const relPath = `${dirName}/${dirName}.md`
    usedRelPaths.add(relPath)

    const title = cleanTitle(topic)
    const description = safeDescription(`本页汇总「${title}」主题的可复用做法、排查参考与适用边界。`)
    const evidenceCount = group.length
    const independentFamilies = new Set(group.map((e) => (e.lineageKey && e.lineageKey.trim() ? e.lineageKey : e.key))).size

    const checklist: CompileSourceEntry[] = []
    const troubleshooting: CompileSourceEntry[] = []
    const supplement: CompileSourceEntry[] = []
    // 每条只进一个小节：排查特征优先，其次规则/共享条目进检查清单，其余进补充说明。
    for (const e of group) {
      if (isTroubleshooting(e)) troubleshooting.push(e)
      else if (isChecklist(e)) checklist.push(e)
      else supplement.push(e)
    }

    const { conflicts, matchSentences, resolvedNotes } = resolveSubjectGroups(group, input.nowSec)
    const renderBullet = (e: CompileSourceEntry): string => `- [${e.evidenceLevel}] ${flat(e.text)}（来源：${e.sourceRef.path}:${e.sourceRef.line}）`

    const lines: string[] = [
      '---',
      'type: distillation',
      `title: ${JSON.stringify(title)}`,
      `description: ${JSON.stringify(description)}`,
      '---',
      `# ${title}`,
      '',
      `本页汇总「${topic}」主题下团队已共享的规则与经验，共 ${evidenceCount} 条证据条目，来自 ${independentFamilies} 个独立证据族。所有结论均可沿内联来源行号回查原文。`,
      '',
      `> 证据规模：共 ${evidenceCount} 条；独立证据族 ${independentFamilies} 个（同一上游来源派生的多条只计 1 个独立族）。`,
      '',
    ]
    for (const s of matchSentences) lines.push(s, '')
    for (const note of resolvedNotes) lines.push(`- 已消解依据：${note}`, '')

    if (checklist.length > 0) {
      lines.push('## 检查清单与适用边界', '', ...checklist.map(renderBullet), '')
    }
    if (troubleshooting.length > 0) {
      lines.push('## 排查与处理参考', '', ...troubleshooting.map(renderBullet), '')
    }
    if (supplement.length > 0) {
      lines.push('## 经验做法与补充说明', '', ...supplement.map(renderBullet), '')
    }

    bodies[relPath] = lines.join('\n')
    conflictsByPage[relPath] = conflicts
    evidenceTotal += evidenceCount
    conflictTotal += conflicts.length
    indexItems.push({ title, relPath, description })
  }

  if (input.withIndex === true) {
    const indexTitle = '团队作战手册索引'
    const indexDescription = '按主题导航团队作战手册的全部蒸馏页，每条附主题页说明。'
    const lines: string[] = [
      '---',
      'type: index',
      `title: ${JSON.stringify(indexTitle)}`,
      `description: ${JSON.stringify(indexDescription)}`,
      '---',
      `# ${indexTitle}`,
      '',
      '本索引列出当前团队作战手册的全部主题页，链接为相对本目录的路径。',
      '',
    ]
    for (const item of indexItems) {
      lines.push(`- [${item.title}](${item.relPath})：${item.description}`)
    }
    lines.push('')
    bodies['index.md'] = lines.join('\n')
    conflictsByPage['index.md'] = []
  }

  return {
    bodies,
    conflictsByPage,
    stats: {
      pageCount: Object.keys(bodies).length,
      evidenceTotal,
      conflictCount: conflictTotal,
    },
  }
}
