// Eval 独立复核守门（Task 4）：零候选零调用、身份非空校验先于异身份判定、同身份只留草案、
// 一次批量 ask 携带全部候选问题、p 三态映射（fail 优先）、JudgeUnavailableError 全体 unknown、
// state 只含候选摘要（不含生成端推理与密钥）。
import { describe, expect, it, vi } from 'vitest'
import { JudgeUnavailableError } from '../../eval/clef'
import { loadEvalConfig } from '../../eval/types'
import type { EvalConfig } from '../../eval/types'
import { loadFrictionConfig } from '../config'
import { reviewDrafts } from '../review'
import type {
  AssetCandidateDraft,
  EvalJudgeConfig,
  FrictionConfig,
  ReviewOutcome,
  TurnAssessment,
} from '../types'

const evalJudge: EvalJudgeConfig = { judgeBaseUrl: 'http://eval.example.com', judgeModel: 'judge-model' }

function baseConfig(env: Record<string, string> = {}, evalOverride?: EvalJudgeConfig): FrictionConfig {
  return loadFrictionConfig(
    { GRAPH_JUDGE_BASE_URL: 'http://g.example.com', GRAPH_JUDGE_MODEL: 'graph-model', ...env },
    evalOverride ?? evalJudge,
  )
}

const config = baseConfig()
// 生成端 baseUrl 与评审端相同 → 同身份（两侧 baseUrl/model 逐项相等）。
const sameIdentityConfig = baseConfig({ GRAPH_JUDGE_BASE_URL: 'http://eval.example.com', GRAPH_JUDGE_MODEL: 'judge-model' })

const evalConfig: EvalConfig = {
  ...loadEvalConfig(),
  judgeBaseUrl: evalJudge.judgeBaseUrl,
  judgeModel: evalJudge.judgeModel,
  tauYes: 0.75,
  tauNo: 0.25,
}

const assessments: TurnAssessment[] = [
  {
    turnId: 's1:1', intervention: 'correction', layer: 'context', rootCause: '生成端内部推理密语',
    confidence: 'high', evidenceMessageIds: [1], layerReason: '生成端内部推理密语亦不得外泄',
  },
]

function validDraft(
  kind: 'domain' | 'decision' | 'system_prompt' | 'skills',
  opts: { id?: string; statement?: string; boundary?: string } = {},
): AssetCandidateDraft {
  const isKnowledge = kind === 'domain' || kind === 'decision'
  return {
    id: opts.id ?? 'c1',
    kind: isKnowledge ? 'knowledge' : kind,
    ...(isKnowledge ? { knowledgeSubtype: kind as 'domain' | 'decision' } : {}),
    statement: opts.statement ?? '适用条件下使用既定术语',
    boundary: opts.boundary ?? '仅适用于该产品搜索场景',
    gateEvidence: {
      E2: '换任务后仍可作为术语约束',
      E4: '仅查看代码无法直接推导该约定',
      E5: '将由机械索引完成全库去重',
      E6: '已明确限定产品搜索场景边界',
    },
    evidenceTurnIds: ['s1:1'],
    problemFingerprint: 'context:术语表未定义',
    target: { profile: 'worker-coder', path: null },
  }
}

// 灰区缺省答案：correctness 落灰区，其余通过 → review_unknown（简报骨架形态）。
const grayAnswers = { c1_correctness: 0.5, c1_reusability: 0.9, c1_retrieval: 0.9 }
const passAnswers = { c1_correctness: 0.9, c1_reusability: 0.85, c1_retrieval: 0.9 }

describe('调用纪律', () => {
  it('无候选零评审调用；同身份只留草案；unknown 不自动写', async () => {
    const ask = vi.fn()
    expect(await reviewDrafts([], [], config, evalConfig, { ask })).toEqual([])
    expect(ask).not.toHaveBeenCalled()

    const same = await reviewDrafts([validDraft('domain')], assessments, sameIdentityConfig, evalConfig, { ask })
    expect(same[0].status).toBe('draft')
    expect(same[0].reasons.join('\n')).toContain('生成与评审身份相同，不构成独立复核')
    expect(ask).not.toHaveBeenCalled()

    ask.mockResolvedValue(grayAnswers)
    const unknown = await reviewDrafts([validDraft('domain')], assessments, config, evalConfig, { ask })
    expect(unknown[0].status).toBe('review_unknown')
    expect(ask).toHaveBeenCalledTimes(1)
  })

  it('空候选早退不读阈值、不触发任何身份分支', async () => {
    const ask = vi.fn()
    expect(await reviewDrafts([], [], sameIdentityConfig, evalConfig, { ask })).toEqual([])
    expect(ask).not.toHaveBeenCalled()
  })
})

describe('身份非空校验（先于异身份判定）', () => {
  it('generator 身份空串：全部草案、不调 ask、原因记未配置', async () => {
    const ask = vi.fn()
    const broken = baseConfig({ GRAPH_JUDGE_BASE_URL: '' }) // generator {baseUrl:'', model:'graph-model'}
    const outcomes = await reviewDrafts([validDraft('domain')], assessments, broken, evalConfig, { ask })
    expect(ask).not.toHaveBeenCalled()
    expect(outcomes).toHaveLength(1)
    expect(outcomes[0].status).toBe('draft')
    expect(outcomes[0].reasons).toContain('生成或评审身份未配置')
    expect(outcomes[0].reasons.join('\n')).not.toContain('生成与评审身份相同')
  })

  it('reviewer 身份空串同样拒绝', async () => {
    const ask = vi.fn()
    const broken = baseConfig({}, { judgeBaseUrl: '', judgeModel: '' })
    const outcomes = await reviewDrafts([validDraft('domain')], assessments, broken, evalConfig, { ask })
    expect(ask).not.toHaveBeenCalled()
    expect(outcomes[0].status).toBe('draft')
    expect(outcomes[0].reasons).toContain('生成或评审身份未配置')
  })
})

describe('一次批量 ask', () => {
  it('多候选只调一次 ask，问题携带全部候选 id', async () => {
    const ask = vi.fn().mockResolvedValue({
      c1_correctness: 0.9, c1_reusability: 0.9, c1_retrieval: 0.9,
      c2_correctness: 0.9, c2_reusability: 0.9, c2_retrieval: 0.9,
    })
    const drafts = [validDraft('domain', { id: 'c1' }), validDraft('skills', { id: 'c2' })]
    const outcomes = await reviewDrafts(drafts, assessments, config, evalConfig, { ask })
    expect(ask).toHaveBeenCalledTimes(1)
    const [request] = ask.mock.calls[0] as [{ questions: Record<string, unknown> }, unknown]
    const questions = Object.keys((request as { questions: Record<string, unknown> }).questions)
    expect(questions).toContain('c1_correctness')
    expect(questions).toContain('c2_correctness')
    expect(questions).toHaveLength(6)
    expect(outcomes.every(o => o.status === 'approved')).toBe(true)
  })

  it('问句均为 noul 且带非空判据', async () => {
    const ask = vi.fn().mockResolvedValue(passAnswers)
    await reviewDrafts([validDraft('domain')], assessments, config, evalConfig, { ask })
    const [request] = ask.mock.calls[0] as [{ questions: Record<string, { type: string; instructions: string }> }]
    for (const question of Object.values(request.questions)) {
      expect(question.type).toBe('noul')
      expect(question.instructions.trim().length).toBeGreaterThan(0)
    }
  })

  it('state 只含候选摘要：无生成端推理、无密钥痕迹', async () => {
    const ask = vi.fn().mockResolvedValue(passAnswers)
    await reviewDrafts([validDraft('domain')], assessments, config, evalConfig, { ask })
    const [request] = ask.mock.calls[0] as [{ state: unknown }]
    const serialized = JSON.stringify(request)
    expect(serialized).not.toContain('生成端内部推理密语')
    expect(serialized).not.toContain('layerReason')
    expect(serialized).not.toContain('rootCause')
    expect(serialized).toContain('适用条件下使用既定术语')
    expect(serialized).toContain('仅适用于该产品搜索场景')
    expect(serialized).toContain('换任务后仍可作为术语约束')
    expect(serialized).toContain('s1:1')
    expect(serialized.toLowerCase()).not.toContain('apikey')
    expect(serialized).not.toContain('sk-')
  })
})

describe('资金域追加四问', () => {
  it('statement/boundary 含支付资金关键词时追加 money 四问', async () => {
    const ask = vi.fn().mockResolvedValue({
      c1_correctness: 0.9, c1_reusability: 0.9, c1_retrieval: 0.9,
      c1_money_precision: 0.9, c1_idempotency: 0.9, c1_state_machine: 0.9, c1_amount_boundary: 0.9,
    })
    const moneyDraft = validDraft('domain', { statement: '支付回调必须幂等，金额以对账为准' })
    await reviewDrafts([moneyDraft], assessments, config, evalConfig, { ask })
    const [request] = ask.mock.calls[0] as [{ questions: Record<string, unknown> }]
    expect(Object.keys(request.questions)).toEqual([
      'c1_correctness', 'c1_reusability', 'c1_retrieval',
      'c1_money_precision', 'c1_idempotency', 'c1_state_machine', 'c1_amount_boundary',
    ])
  })

  it('boundary 含资金关键词同样触发', async () => {
    const ask = vi.fn().mockResolvedValue({
      c1_correctness: 0.9, c1_reusability: 0.9, c1_retrieval: 0.9,
      c1_money_precision: 0.9, c1_idempotency: 0.9, c1_state_machine: 0.9, c1_amount_boundary: 0.9,
    })
    const moneyDraft = validDraft('domain', { boundary: '仅适用于资金对账场景' })
    await reviewDrafts([moneyDraft], assessments, config, evalConfig, { ask })
    const [request] = ask.mock.calls[0] as [{ questions: Record<string, unknown> }]
    expect(Object.keys(request.questions)).toHaveLength(7)
  })

  it('无资金关键词的候选只问三维', async () => {
    const ask = vi.fn().mockResolvedValue(passAnswers)
    await reviewDrafts([validDraft('domain')], assessments, config, evalConfig, { ask })
    const [request] = ask.mock.calls[0] as [{ questions: Record<string, unknown> }]
    expect(Object.keys(request.questions)).toHaveLength(3)
  })
})

describe('三态映射与阈值', () => {
  it('全部 p≥tauYes 才 approved，答案携带 p 与评审模型', async () => {
    const ask = vi.fn().mockResolvedValue(passAnswers)
    const outcomes = await reviewDrafts([validDraft('domain')], assessments, config, evalConfig, { ask })
    expect(outcomes[0].status).toBe('approved')
    expect(outcomes[0].reasons).toEqual([])
    expect(outcomes[0].model).toBe('judge-model')
    expect(outcomes[0].thresholds).toEqual({ tauYes: 0.75, tauNo: 0.25 })
    expect(outcomes[0].answers).toEqual([
      { dim: 'correctness', p: 0.9, model: 'judge-model' },
      { dim: 'reusability', p: 0.85, model: 'judge-model' },
      { dim: 'retrieval', p: 0.9, model: 'judge-model' },
    ])
  })

  it('任一 fail 即 review_rejected，fail 优先于 unknown', async () => {
    const ask = vi.fn().mockResolvedValue({ c1_correctness: 0.1, c1_reusability: 0.5, c1_retrieval: 0.9 })
    const outcomes = await reviewDrafts([validDraft('domain')], assessments, config, evalConfig, { ask })
    expect(outcomes[0].status).toBe('review_rejected')
    expect(outcomes[0].status).not.toBe('review_unknown')
    expect(outcomes[0].reasons.join('\n')).toContain('correctness')
  })

  it('灰区与答案缺失均为 unknown', async () => {
    const ask = vi.fn().mockResolvedValue({ c1_correctness: 0.9 })
    const outcomes = await reviewDrafts([validDraft('domain')], assessments, config, evalConfig, { ask })
    expect(outcomes[0].status).toBe('review_unknown')
    expect(outcomes[0].answers.find(a => a.dim === 'reusability')?.p).toBeNull()
    expect(outcomes[0].answers.find(a => a.dim === 'retrieval')?.p).toBeNull()
  })

  it('p 恰等于阈值：≥tauYes 通过、≤tauNo 拒绝', async () => {
    const atTauYes = vi.fn().mockResolvedValue({ c1_correctness: 0.75, c1_reusability: 0.9, c1_retrieval: 0.9 })
    const yes = await reviewDrafts([validDraft('domain')], assessments, config, evalConfig, { ask: atTauYes })
    expect(yes[0].status).toBe('approved')

    const atTauNo = vi.fn().mockResolvedValue({ c1_correctness: 0.25, c1_reusability: 0.9, c1_retrieval: 0.9 })
    const no = await reviewDrafts([validDraft('domain')], assessments, config, evalConfig, { ask: atTauNo })
    expect(no[0].status).toBe('review_rejected')
  })

  it('evalConfig 缺 tauYes/tauNo 时回退 loadEvalConfig 默认（0.75/0.25）', async () => {
    const ask = vi.fn().mockResolvedValue(passAnswers)
    // 模拟调用方只带 judge 两字段（friction 配置面），阈值走默认。
    const partial = { judgeBaseUrl: evalJudge.judgeBaseUrl, judgeModel: evalJudge.judgeModel } as EvalConfig
    const outcomes = await reviewDrafts([validDraft('domain')], assessments, config, partial, { ask })
    expect(outcomes[0].status).toBe('approved')
    expect(outcomes[0].thresholds).toEqual({ tauYes: 0.75, tauNo: 0.25 })
  })

  it('可注入自定义阈值：tauYes=0.6 时 p=0.65 通过', async () => {
    const ask = vi.fn().mockResolvedValue({ c1_correctness: 0.65, c1_reusability: 0.2, c1_retrieval: 0.9 })
    const tuned = { ...evalConfig, tauYes: 0.6, tauNo: 0.3 }
    const outcomes = await reviewDrafts([validDraft('domain')], assessments, config, tuned, { ask })
    expect(outcomes[0].status).toBe('review_rejected') // reusability 0.2 ≤ tauNo 0.3
    expect(outcomes[0].reasons.join('\n')).toContain('tauNo=0.3')
    expect(outcomes[0].thresholds).toEqual({ tauYes: 0.6, tauNo: 0.3 })
  })
})

describe('评审端不可用', () => {
  it('JudgeUnavailableError：全部候选 review_unknown 且不抛出', async () => {
    const ask = vi.fn().mockRejectedValue(new JudgeUnavailableError('judge endpoint unreachable'))
    const drafts = [validDraft('domain', { id: 'c1' }), validDraft('skills', { id: 'c2' })]
    const outcomes: ReviewOutcome[] = await reviewDrafts(drafts, assessments, config, evalConfig, { ask })
    expect(outcomes).toHaveLength(2)
    for (const outcome of outcomes) {
      expect(outcome.status).toBe('review_unknown')
      expect(outcome.reasons[0]).toMatch(/^评审端不可用/)
      expect(outcome.answers).toEqual([])
    }
  })
})
