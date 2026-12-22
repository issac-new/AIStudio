// 编译输入组装与私有隔离防线（L058 吸收 M17）：纯函数无 IO。
// 约束：非属主可见文本只取 sharedText，绝不在共享编译中回退读取 text（本人私有原文）。
import type { CompileSourceEntry, ContextItem, EvidenceLevel, SourceAnchor } from './types'
import { redactLines } from '../contextarchive/redact'

const maskPii = (v: string): string => redactLines([v], [])[0] ?? v

export function poolEntryOf(item: ContextItem, anchor: SourceAnchor): CompileSourceEntry {
  if (item.visibility !== 'shared' || item.sharedText === null) {
    throw new Error('private item cannot enter compile')
  }
  // note 属于个人归纳转述记 inference，其余共享事实/决策/经验/偏好按观测来源记 observation。
  const evidenceLevel: EvidenceLevel = item.kind === 'note' ? 'inference' : 'observation'
  const kind: CompileSourceEntry['kind'] =
    item.kind === 'decision' ? 'decision' : item.kind === 'experience' ? 'experience' : 'pool'
  const topic = item.subjectKey && item.subjectKey.trim()
    ? item.subjectKey.trim()
    : item.kind === 'preference'
      ? '团队偏好'
      : item.kind === 'fact'
        ? '共享事实'
        : '共享笔记'
  const flatText = item.sharedText.replace(/\s+/g, ' ').trim()
  const skMasked = item.subjectKey ? maskPii(item.subjectKey) : null
  const valMasked = item.value ? maskPii(item.value) : null
  const safeTopic = maskPii(topic)
  return {
    key: `pool:${item.id}`,
    topic: safeTopic,
    title: (skMasked && skMasked.trim()) || flatText.slice(0, 30) || item.id,
    text: item.sharedText,
    kind,
    evidenceLevel,
    lineageKey: item.lineageKey || item.sourceRef,
    subjectKey: skMasked,
    value: valMasked,
    ownerTag: item.ownerTag !== null ? maskPii(item.ownerTag) : null,
    sourceRef: { path: anchor.path, line: anchor.line },
  }
}

export function constraintEntryOf(
  card: { id: string; statement: string; sourceAnchor: string },
  anchor: SourceAnchor,
  topic = '约束规则',
): CompileSourceEntry {
  return {
    key: `constraint:${card.id}`,
    topic,
    title: card.statement.replace(/\s+/g, ' ').trim().slice(0, 40) || '约束规则',
    text: card.statement,
    kind: 'constraint',
    evidenceLevel: 'observation',
    lineageKey: card.sourceAnchor || card.id,
    sourceRef: { path: anchor.path, line: anchor.line },
  }
}

export function selectSharedPoolItems(items: readonly ContextItem[], teamKey: string): ContextItem[] {
  return items.filter((i) => i.visibility === 'shared' && i.teamKey === teamKey)
}
