// 晋升门守门（Task 4）：E 门语义判定（非空 string 且 trim ≥8 字）、必备门按产物类别映射、
// 共享 Agent 规则追加 E3、none/unclassified 轮不作支撑、推进类需同指纹重复出现。
import { describe, expect, it } from 'vitest'
import { evaluatePromotion, requiredGates, REQUIRED_GATES } from '../promotion'
import type { AssetCandidateDraft, TurnAssessment } from '../types'

// 六门证据全部预置 ≥8 字串：删任一必备门即可隔离该项的失败。
const GATE_TEXTS: Record<string, string> = {
  E1: '背景、选项与决定理由齐全',
  E2: '换任务后仍可作为术语约束',
  E3: '不抹除既有约束且区分不变式',
  E4: '仅查看代码无法直接推导该约定',
  E5: '将由机械索引完成全库去重',
  E6: '已明确限定产品搜索场景边界',
}

// 测试辅助（简报口径）：domain/decision 返回 kind:'knowledge' 并设 knowledgeSubtype；
// system_prompt 与 skills 直接映射到同名 kind。
function validDraft(
  kind: 'domain' | 'decision' | 'system_prompt' | 'skills',
  opts: { shared?: boolean; id?: string; fingerprint?: string; evidenceTurnIds?: string[] } = {},
): AssetCandidateDraft {
  const isKnowledge = kind === 'domain' || kind === 'decision'
  return {
    id: opts.id ?? 'c1',
    kind: isKnowledge ? 'knowledge' : kind,
    ...(isKnowledge ? { knowledgeSubtype: kind as 'domain' | 'decision' } : {}),
    statement: '适用条件下使用既定术语',
    boundary: '仅适用于该产品搜索场景',
    gateEvidence: { ...GATE_TEXTS },
    evidenceTurnIds: opts.evidenceTurnIds ?? ['s1:1'],
    problemFingerprint: opts.fingerprint ?? 'context:术语表未定义',
    target: { profile: 'worker-coder', path: null, ...(opts.shared === undefined ? {} : { shared: opts.shared }) },
  }
}

const assessments: TurnAssessment[] = [
  {
    turnId: 's1:1', intervention: 'correction', layer: 'context', rootCause: '术语表未定义',
    confidence: 'high', evidenceMessageIds: [1], layerReason: '术语约定只在会话上下文中显式给出',
  },
  { turnId: 's1:3', intervention: 'progression', layer: 'tool_capability', rootCause: '缺导入工具', confidence: 'medium', evidenceMessageIds: [3] },
  { turnId: 's1:5', intervention: 'supplementation', layer: 'workflow', rootCause: '缺发布步骤', confidence: 'medium', evidenceMessageIds: [5] },
  { turnId: 's1:7', intervention: 'none', layer: 'unclassified', rootCause: '普通确认', confidence: 'low', evidenceMessageIds: [7] },
  { turnId: 's1:9', intervention: 'unclassified', layer: 'unclassified', rootCause: '无法归类', confidence: 'low', evidenceMessageIds: [9] },
]

describe('REQUIRED_GATES 表', () => {
  it('与规格 §4 决策表逐项一致', () => {
    expect(REQUIRED_GATES.domain).toEqual(['E2', 'E4', 'E5', 'E6'])
    expect(REQUIRED_GATES.decision).toEqual(['E1', 'E2', 'E3', 'E5', 'E6'])
    expect(REQUIRED_GATES.system_prompt).toEqual(['E2', 'E4', 'E5', 'E6'])
    expect(REQUIRED_GATES.skills).toEqual(['E2', 'E4', 'E5', 'E6'])
  })
})

describe('requiredGates', () => {
  it('按 knowledgeSubtype/kind 返回必备门', () => {
    expect(requiredGates(validDraft('domain'))).toEqual(['E2', 'E4', 'E5', 'E6'])
    expect(requiredGates(validDraft('decision'))).toEqual(['E1', 'E2', 'E3', 'E5', 'E6'])
    expect(requiredGates(validDraft('system_prompt', { shared: false }))).toEqual(['E2', 'E4', 'E5', 'E6'])
    expect(requiredGates(validDraft('skills'))).toEqual(['E2', 'E4', 'E5', 'E6'])
  })

  it('共享 Agent 规则追加 E3；共享知识与技能不加', () => {
    expect(requiredGates(validDraft('system_prompt', { shared: true }))).toEqual(['E2', 'E4', 'E5', 'E6', 'E3'])
    expect(requiredGates(validDraft('domain', { shared: true }))).toEqual(['E2', 'E4', 'E5', 'E6'])
    expect(requiredGates(validDraft('skills', { shared: true }))).toEqual(['E2', 'E4', 'E5', 'E6'])
  })
})

describe('evaluatePromotion 必备门', () => {
  // 简报骨架：删任一必备门即拒绝。
  it.each([
    ['domain', ['E2', 'E4', 'E5', 'E6']],
    ['decision', ['E1', 'E2', 'E3', 'E5', 'E6']],
    ['system_prompt', ['E2', 'E4', 'E5', 'E6']],
    ['skills', ['E2', 'E4', 'E5', 'E6']],
  ])('%s 缺任一必备门即拒绝', (kind, gates) => {
    for (const gate of gates as string[]) {
      const draft = validDraft(kind as 'domain' | 'decision' | 'system_prompt' | 'skills', { shared: false })
      delete draft.gateEvidence[gate]
      const evaluation = evaluatePromotion(draft, assessments)
      expect(evaluation.ok).toBe(false)
      expect(evaluation.results.find(r => r.gate === gate)?.ok).toBe(false)
    }
  })

  it('共享 Agent 规则缺 E3 拒绝', () => {
    const draft = validDraft('system_prompt', { shared: true })
    delete draft.gateEvidence.E3
    const evaluation = evaluatePromotion(draft, assessments)
    expect(evaluation.ok).toBe(false)
    expect(evaluation.reasons.join('\n')).toContain('E3')
  })

  it('门证据非空但 trim 后不足 8 字即失败；8 字整通过', () => {
    const short = validDraft('domain')
    short.gateEvidence.E2 = '太短'
    expect(evaluatePromotion(short, assessments).ok).toBe(false)
    expect(evaluatePromotion(short, assessments).results.find(r => r.gate === 'E2')?.ok).toBe(false)

    const blanks = validDraft('domain')
    blanks.gateEvidence.E5 = '        '
    expect(evaluatePromotion(blanks, assessments).ok).toBe(false)

    const exact = validDraft('domain')
    exact.gateEvidence.E2 = '不与既有约束冲突' // 恰 8 字
    expect(evaluatePromotion(exact, assessments).ok).toBe(true)
  })

  it('全门齐备时通过且逐门给出结果', () => {
    const evaluation = evaluatePromotion(validDraft('decision'), assessments)
    expect(evaluation.ok).toBe(true)
    expect(evaluation.reasons).toEqual([])
    expect(evaluation.results.map(r => r.gate)).toEqual(['E1', 'E2', 'E3', 'E5', 'E6'])
    expect(evaluation.results.every(r => r.ok)).toBe(true)
  })
})

describe('evaluatePromotion 支撑轮', () => {
  it('证据轮全部为 none/unclassified 的候选拒绝', () => {
    const noneOnly = validDraft('domain', { evidenceTurnIds: ['s1:7'] })
    expect(evaluatePromotion(noneOnly, assessments).ok).toBe(false)
    expect(evaluatePromotion(noneOnly, assessments).reasons.join('\n')).toContain('none/unclassified')

    const mixedUnclassified = validDraft('domain', { evidenceTurnIds: ['s1:7', 's1:9'] })
    expect(evaluatePromotion(mixedUnclassified, assessments).ok).toBe(false)
  })

  it('none/unclassified 与 correction 混合时不因 none 拒绝', () => {
    const mixed = validDraft('domain', { evidenceTurnIds: ['s1:1', 's1:7'] })
    expect(evaluatePromotion(mixed, assessments).ok).toBe(true)
  })

  it('证据轮无对应轮评估的候选拒绝', () => {
    const orphan = validDraft('domain', { evidenceTurnIds: ['s1:99'] })
    expect(evaluatePromotion(orphan, assessments).ok).toBe(false)
  })

  it('空 evidenceTurnIds 防御性拒绝', () => {
    const empty = validDraft('domain', { evidenceTurnIds: [] })
    expect(evaluatePromotion(empty, assessments).ok).toBe(false)
  })
})

describe('推进重复条件', () => {
  it('单个 progression 支撑的候选不产资产', () => {
    const single = validDraft('domain', { fingerprint: 'tool_capability:缺导入工具', evidenceTurnIds: ['s1:3'] })
    const evaluation = evaluatePromotion(single, assessments)
    expect(evaluation.ok).toBe(false)
    expect(evaluation.reasons.join('\n')).toContain('推进类需同指纹重复出现')
  })

  it('两个同 problemFingerprint 的 progression 可过这一维', () => {
    const d1 = validDraft('domain', { id: 'c1', fingerprint: 'tool_capability:缺导入工具', evidenceTurnIds: ['s1:3'] })
    const d2 = validDraft('decision', { id: 'c2', fingerprint: 'tool_capability:缺导入工具', evidenceTurnIds: ['s1:3'] })
    expect(evaluatePromotion(d1, assessments, [d2]).ok).toBe(true)
    expect(evaluatePromotion(d2, assessments, [d1]).ok).toBe(true)
  })

  it('progression 与 correction 同时支撑仍要求重复', () => {
    const mixed = validDraft('domain', { evidenceTurnIds: ['s1:1', 's1:3'] })
    expect(evaluatePromotion(mixed, assessments).ok).toBe(false)
    expect(evaluatePromotion(mixed, assessments).reasons.join('\n')).toContain('推进类需同指纹重复出现')
  })

  it('correction 与 supplementation 单条支撑即可', () => {
    const correction = validDraft('domain', { evidenceTurnIds: ['s1:1'] })
    const supplementation = validDraft('skills', { evidenceTurnIds: ['s1:5'] })
    expect(evaluatePromotion(correction, assessments).ok).toBe(true)
    expect(evaluatePromotion(supplementation, assessments).ok).toBe(true)
  })

  it('同指纹出现 ≥2 次但门缺失仍拒绝', () => {
    const d1 = validDraft('domain', { id: 'c1', fingerprint: 'tool_capability:缺导入工具', evidenceTurnIds: ['s1:3'] })
    const d2 = validDraft('domain', { id: 'c2', fingerprint: 'tool_capability:缺导入工具', evidenceTurnIds: ['s1:3'] })
    delete d1.gateEvidence.E4
    const evaluation = evaluatePromotion(d1, assessments, [d2])
    expect(evaluation.ok).toBe(false)
    expect(evaluation.reasons.join('\n')).not.toContain('推进类需同指纹重复出现')
  })
})
