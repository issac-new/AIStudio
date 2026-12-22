// 跨源主张裁决（L058 M16）：只认显式取代与正式状态，绝不按时间或输入顺序选边。
// clean-room 独立实现：纯函数，组内与输出均做确定性排序，保证与调用方数组顺序无关。

import type { ClaimGroupResult, ClaimInput, CompileSourceEntry, ContextConflict, SourceAnchor } from './types'
import { buildHumanContradiction } from './conflict-contract'

const UNRESOLVED_SENTENCE = '以上说法存在分歧，未找到显式取代依据，暂不作定论。'
const HIGH_RISK_PATTERN = /密钥|密码|token|权限|安全|支付|删除|删除库|不可逆/i

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

function formatAnchor(anchor: SourceAnchor): string {
  return `${anchor.path}:${anchor.line}`
}

function truncateCodePoints(text: string, maxChars: number): string {
  const points = Array.from(text)
  if (points.length <= maxChars) return text
  if (maxChars <= 1) return points.slice(0, maxChars).join('')
  return `${points.slice(0, maxChars - 1).join('')}…`
}

function nonEmptyStatement(claim: ClaimInput): string {
  if (claim.statement.trim().length > 0) return claim.statement
  if (claim.value.trim().length > 0) return claim.value
  return claim.id.length > 0 ? claim.id : '（未提供陈述文本）'
}

function singleLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

export function resolveClaims(
  claims: ClaimInput[],
  nowSec: number,
): { groups: ClaimGroupResult[]; conflicts: ContextConflict[] } {
  if (!Number.isInteger(nowSec) || nowSec < 0) {
    throw new Error('nowSec must be a non-negative integer')
  }

  interface Bucket {
    subjectKey: string
    items: ClaimInput[]
  }

  const bucketsByKey = new Map<string, Bucket>()
  for (let i = 0; i < claims.length; i++) {
    const claim = claims[i]
    if (claim === undefined) continue
    const isSolo = claim.subjectKey.trim().length === 0
    const internalKey = isSolo ? `__solo__:${i}:${claim.id}` : `subject:${claim.subjectKey}`
    const existing = bucketsByKey.get(internalKey)
    if (existing === undefined) {
      bucketsByKey.set(internalKey, { subjectKey: claim.subjectKey, items: [claim] })
    } else {
      existing.items.push(claim)
    }
  }

  const buckets = [...bucketsByKey.values()].map((bucket) => {
    const sorted = [...bucket.items].sort((a, b) =>
      compareStrings(a.id, b.id) ||
      compareStrings(a.sourceRef.path, b.sourceRef.path) ||
      a.sourceRef.line - b.sourceRef.line ||
      compareStrings(a.value, b.value) ||
      compareStrings(a.statement, b.statement),
    )
    return { subjectKey: bucket.subjectKey, items: sorted }
  })
  buckets.sort((a, b) => {
    const byKey = compareStrings(a.subjectKey, b.subjectKey)
    if (byKey !== 0) return byKey
    const firstA = a.items[0]
    const firstB = b.items[0]
    return compareStrings(firstA?.id ?? '', firstB?.id ?? '')
  })

  const groups: ClaimGroupResult[] = []
  const conflicts: ContextConflict[] = []

  for (const bucket of buckets) {
    const group = bucket.items
    const distinctValues = new Set(group.map((item) => item.value))

    if (group.length === 0) continue
    if (group.length === 1 || distinctValues.size === 1) {
      const chosen = group[0]
      if (chosen === undefined) continue
      const resolutionBasis = group.length === 1
        ? '单一说法：仅有一处来源陈述，无取值分歧。'
        : `同值一致：${group.length} 处一致陈述，代表表述取自 ${formatAnchor(chosen.sourceRef)}。`
      groups.push({
        subjectKey: bucket.subjectKey,
        resolved: true,
        chosenClaimIds: [chosen.id],
        activeClaimIds: group.map((item) => item.id).sort(compareStrings),
        bodySentences: [nonEmptyStatement(chosen)],
        resolutionBasis,
      })
      continue
    }

    // 显式排除：被同组另一条 claim 的 supersedes 指向；存在 final 时排除 draft。均与时间无关。
    const excluded = new Set<ClaimInput>()
    const supersederClaims: ClaimInput[] = []
    for (const source of group) {
      const supersedes = source.supersedes
      if (!Array.isArray(supersedes) || supersedes.length === 0) continue
      const targets = group.filter((target) => target !== source && target.id !== source.id && supersedes.includes(target.id))
      if (targets.length === 0) continue
      for (const target of targets) excluded.add(target)
      supersederClaims.push(source)
    }

    const hasFinal = group.some((item) => item.statusTier === 'final')
    const hasDraft = group.some((item) => item.statusTier === 'draft')
    if (hasFinal && hasDraft) {
      for (const item of group) {
        if (item.statusTier === 'draft') excluded.add(item)
      }
    }

    let candidates = group.filter((item) => !excluded.has(item))
    if (candidates.length === 0) candidates = group

    const candidateValues = new Set(candidates.map((item) => item.value))
    if (candidateValues.size === 1 && candidates.length > 0) {
      const chosen = candidates[0]
      if (chosen === undefined) continue
      const basisParts: string[] = []
      const survivingSuperseders = supersederClaims
        .filter((item) => candidates.includes(item))
        .map((item) => formatAnchor(item.sourceRef))
      if (survivingSuperseders.length > 0) {
        basisParts.push(`显式取代依据：来源 ${survivingSuperseders.join('、')} 通过 supersedes 声明取代旧说法`)
      }
      const survivingFinals = candidates
        .filter((item) => item.statusTier === 'final')
        .map((item) => formatAnchor(item.sourceRef))
      if (hasFinal && hasDraft && survivingFinals.length > 0) {
        basisParts.push(`正式状态依据：来源 ${survivingFinals.join('、')} 为 statusTier=final，排除 statusTier=draft 草稿说法`)
      }
      if (basisParts.length === 0) {
        basisParts.push(`候选来源 ${formatAnchor(chosen.sourceRef)} 取值一致`)
      }
      const chosenIds = [...new Set(candidates.map((item) => item.id))].sort(compareStrings)
      groups.push({
        subjectKey: bucket.subjectKey,
        resolved: true,
        chosenClaimIds: chosenIds,
        activeClaimIds: chosenIds,
        bodySentences: [nonEmptyStatement(chosen)],
        resolutionBasis: basisParts.join('；'),
      })
      continue
    }

    // 未决统计与正文列举只用剩余候选 candidates，已被显式取代/被 final 排除的旧说法不得复活为争议一方（P2-8）。
    const candidateValueSet = new Set(candidates.map((item) => item.value))
    const sortedValues = [...candidateValueSet].sort(compareStrings)
    const valueSummaries = sortedValues.map((value) => {
      const flat = singleLine(value)
      return truncateCodePoints(flat.length > 0 ? flat : '（空取值）', 40)
    })

    const displayOrder = [...candidates].sort((a, b) =>
      compareStrings(a.sourceRef.path, b.sourceRef.path) ||
      a.sourceRef.line - b.sourceRef.line ||
      compareStrings(a.id, b.id) ||
      compareStrings(a.statement, b.statement),
    )

    const statementLines: string[] = []
    const seenLines = new Set<string>()
    for (const item of displayOrder) {
      const line = `- 说法（来源 ${formatAnchor(item.sourceRef)}）：${singleLine(nonEmptyStatement(item))}`
      if (seenLines.has(line)) continue
      seenLines.add(line)
      statementLines.push(line)
    }
    const unresolvedSentence = excluded.size > 0 ? '部分旧说法已被显式取代，但剩余候选仍存在分歧，暂不作定论。' : UNRESOLVED_SENTENCE
    const bodySentences = [...statementLines, `- ${unresolvedSentence}`]

    const sourceReasons = displayOrder.map((item) =>
      `${formatAnchor(item.sourceRef)} 的陈述为「${truncateCodePoints(singleLine(nonEmptyStatement(item)), 120)}」`,
    )
    const reason = `分歧各方来源与主张：${sourceReasons.join('；')}。解决所需证据或裁决：需补充权威来源的显式取代声明、正式决议状态或人工裁决结论后复核。`

    const hasHumanFix = candidates.some((item) => item.hasHumanFix === true)
    const conflictType = hasHumanFix ? 'human_conclusion' : hasDraft && !hasFinal ? 'opinion' : 'fact'
    const severity = candidates.some((item) => HIGH_RISK_PATTERN.test(item.statement) || HIGH_RISK_PATTERN.test(item.value))
      ? 'high'
      : 'medium'
    const ownerTags = candidates
      .map((item) => item.ownerTag)
      .filter((tag): tag is string => typeof tag === 'string' && tag.trim().length > 0)
      .sort(compareStrings)
    const owner = ownerTags.length > 0 ? (ownerTags[0] ?? null) : null

    groups.push({
      subjectKey: bucket.subjectKey,
      resolved: false,
      chosenClaimIds: [],
      activeClaimIds: candidates.map((item) => item.id).sort(compareStrings),
      bodySentences,
      resolutionBasis: excluded.size > 0
        ? `未决：部分旧说法已被显式取代或正式决议排除（${excluded.size} 条已排除），剩余候选存在 ${sortedValues.length} 种互斥取值待裁决。`
        : `未决：存在 ${sortedValues.length} 种互斥取值且无显式取代或正式状态依据，保留各方署名说法待裁决。`,
    })

    const problemDescription = `${sortedValues.length} 种不同取值存在分歧：${valueSummaries.join(' / ')}`
    // human_conclusion 分支统一经 buildHumanContradiction 构造骨架（severity 与 owner 继承人工侧），再补具体分歧说明。
    const record: ContextConflict = hasHumanFix
      ? {
          ...buildHumanContradiction({ severity, owner }, unresolvedSentence, reason, nowSec),
          problem_description: problemDescription,
        }
      : {
          match_text: unresolvedSentence,
          problem_description: problemDescription,
          reason,
          severity,
          state: 'unfixed',
          begin_time: nowSec,
          fix_plan: '',
          fix_time: null,
          resolution_basis: '',
          conflict_type: conflictType,
          resolved_by: '',
          owner,
        }
    conflicts.push(record)
  }

  return { groups, conflicts }
}


/**
 * 给纯编译器复用的页内主张裁决入口：把 CompileSourceEntry 映射为 ClaimInput 后委托 resolveClaims，
 * 为每个未消解组生成在正文中唯一可锚定的陈述句（避免同页两组共用同一 match_text 被去重成一条）。
 */
export function resolveSubjectConflicts(input: {
  entries: CompileSourceEntry[]
  nowSec: number
  makeMatchText: (label: string) => string
}): { conflicts: ContextConflict[]; matchSentences: string[]; resolvedNotes: string[]; activeKeys: string[] } {
  const activeKeys = new Set<string>()
  const grouped = new Map<string, CompileSourceEntry[]>()
  for (const e of input.entries) {
    // 主张组键优先取 claimGroupKey，兼容直接给 subjectKey 的调用；两者皆空则各自独立不参竞争。
    const sk = (e.claimGroupKey && e.claimGroupKey.trim()) || (e.subjectKey ? String(e.subjectKey).trim() : '')
    if (!sk || e.value === null || e.value === undefined) {
      activeKeys.add(e.key)
      continue
    }
    const list = grouped.get(sk) ?? []
    list.push(e)
    grouped.set(sk, list)
  }

  const conflicts: ContextConflict[] = []
  const matchSentences: string[] = []
  const resolvedNotes: string[] = []
  const usedMatch = new Set<string>()

  for (const sk of Array.from(grouped.keys()).sort(compareStrings)) {
    const group = grouped.get(sk) ?? []
    if (group.length === 0) continue
    if (group.length === 1) {
      activeKeys.add(group[0]!.key)
      continue
    }
    const claims: ClaimInput[] = group.map((e) => ({
      id: e.key,
      subjectKey: sk,
      value: String(e.value),
      statement: e.text,
      sourceRef: e.sourceRef,
      ...(e.supersedeKeys ? { supersedes: e.supersedeKeys } : {}),
      ...(e.statusTier ? { statusTier: e.statusTier } : {}),
      ...(e.ownerTag ? { ownerTag: e.ownerTag } : {}),
    }))
    const resolved = resolveClaims(claims, input.nowSec)
    const g = resolved.groups[0]
    if (!g) {
      activeKeys.add(group[0]!.key)
      continue
    }
    if (g.resolved) {
      for (const id of g.activeClaimIds) activeKeys.add(id)
      if (new Set(group.map((e) => String(e.value))).size > 1) {
        resolvedNotes.push(g.resolutionBasis)
      }
      continue
    }

    // 未决组只保留未被显式取代的剩余候选（g.activeClaimIds），已被取代旧说法不混入当前有效陈述
    for (const id of g.activeClaimIds) activeKeys.add(id)
    const base = resolved.conflicts[0]
    if (!base) continue
    const flatLabel = sk.replace(/[「」\n]/g, '').replace(/\s+/g, ' ').trim() || '相关结论'
    const baseLabel = flatLabel.length > 24 ? flatLabel.slice(0, 24) : flatLabel
    let matchText = input.makeMatchText(baseLabel)
    let seq = 1
    while (usedMatch.has(matchText)) {
      seq += 1
      matchText = input.makeMatchText(`${baseLabel}-${seq}`)
    }
    usedMatch.add(matchText)
    conflicts.push({ ...base, match_text: matchText, reason: `${base.reason}（${g.resolutionBasis}）` })
    matchSentences.push(matchText)
  }

  return {
    conflicts,
    matchSentences,
    resolvedNotes,
    activeKeys: Array.from(activeKeys).sort(compareStrings),
  }
}
