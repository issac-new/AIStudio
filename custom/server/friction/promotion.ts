// 晋升门纯判定（Task 4）：必备门按产物类别映射、E 门语义门（非空 string 且 trim ≥8 字）、
// 共享 Agent 规则追加 E3、none/unclassified 轮不得支撑候选、progression 支撑需同指纹重复出现。
// 门集来源：docs/superpowers/specs/2026-12-02-qianwen-friction-knowledge-evolution-design.md §4 决策表。
// 本模块不做任何 I/O：纯函数，输入即证据，输出即结论（Task 5/6 批量入口按候选逐条调用）。
import type { AssetCandidateDraft, GateResult, PromotionEvaluation, TurnAssessment } from './types'

// 基础必备门表（共享 Agent 规则的 E3 由 requiredGates 追加，不在此表）。
export const REQUIRED_GATES = {
  domain: ['E2', 'E4', 'E5', 'E6'],
  decision: ['E1', 'E2', 'E3', 'E5', 'E6'],
  system_prompt: ['E2', 'E4', 'E5', 'E6'],
  skills: ['E2', 'E4', 'E5', 'E6'],
} as const

type RequiredGateKey = keyof typeof REQUIRED_GATES

// none/unclassified 轮只是背景确认或无法归类，不得支撑任何候选产资产。
const UNSUPPORTED_INTERVENTIONS: ReadonlySet<string> = new Set(['none', 'unclassified'])

// 必备门映射：knowledge 按 knowledgeSubtype（缺省按 domain 最小集，生成端校验已保证非缺省）；
// 共享 Agent 规则（system_prompt 且 target.shared===true）追加 E3。
export function requiredGates(draft: AssetCandidateDraft): string[] {
  const key: RequiredGateKey = draft.kind === 'knowledge'
    ? (draft.knowledgeSubtype === 'decision' ? 'decision' : 'domain')
    : draft.kind === 'system_prompt' ? 'system_prompt' : 'skills'
  const base: string[] = [...REQUIRED_GATES[key]]
  return draft.kind === 'system_prompt' && draft.target.shared === true ? [...base, 'E3'] : base
}

// 语义门判定（简报代码逐字）：gateEvidence[gate] 为非空 string 且 trim 长度 ≥8 才 ok。
export function evaluateRequiredGates(draft: AssetCandidateDraft): GateResult[] {
  return requiredGates(draft).map((gate): GateResult => {
    const raw = draft.gateEvidence[gate]
    const evidence = typeof raw === 'string' ? raw.trim() : ''
    return {
      gate,
      ok: typeof raw === 'string' && raw.trim().length >= 8,
      reason: evidence || `${gate} 证据缺失`,
    }
  })
}

// 晋升纯判定：
// - 必备门任一未过即拒（reasons 收集各门失败原因）；
// - evidenceTurnIds 只指向 none/unclassified 轮（或无对应轮评估）→ 拒；
// - 任一支撑轮 intervention 为 progression 时，该 problemFingerprint 需在本候选 + pool 全集
//   出现 ≥2 次才放行（correction/supplementation 单条即可）。
// pool 传同批其余候选全集；误传含本候选的整批也按 id 去重，不会重复计数。
export function evaluatePromotion(
  draft: AssetCandidateDraft,
  assessments: TurnAssessment[],
  pool: AssetCandidateDraft[] = [],
): PromotionEvaluation {
  const results = evaluateRequiredGates(draft)
  const reasons: string[] = []
  for (const result of results) {
    if (!result.ok) reasons.push(result.reason)
  }

  const byTurn = new Map(assessments.map(assessment => [assessment.turnId, assessment]))
  const linked = draft.evidenceTurnIds
    .map(turnId => byTurn.get(turnId))
    .filter((assessment): assessment is TurnAssessment => assessment !== undefined)
  const supporting = linked.filter(assessment => !UNSUPPORTED_INTERVENTIONS.has(assessment.intervention))

  if (draft.evidenceTurnIds.length === 0) {
    reasons.push('候选无证据轮，不得产资产')
  } else if (supporting.length === 0) {
    reasons.push('候选证据轮全部为 none/unclassified（或无对应轮评估），不得支撑候选')
  }

  if (linked.some(assessment => assessment.intervention === 'progression')) {
    const occurrences = 1
      + pool.filter(peer => peer.id !== draft.id && peer.problemFingerprint === draft.problemFingerprint).length
    if (occurrences < 2) {
      reasons.push(`推进类需同指纹重复出现（${draft.problemFingerprint} 当前出现 ${occurrences} 次）`)
    }
  }

  return { ok: reasons.length === 0, results, reasons }
}
