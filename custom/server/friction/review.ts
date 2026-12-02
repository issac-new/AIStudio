// Eval 独立复核（Task 4）：生成与评审身份不同才评审（SystemOne 一次批量调用）。
// 纪律（规格 §5）：评审状态只含候选 id/陈述/边界/E 门证据摘要/原始证据轮引用——
// 不含生成端推理（rootCause/layerReason/intervention 均不出站）、不含量产物、不进 API key；
// 结果留痕 model、每个 p、阈值与状态，不保存密钥。ask 缺省走 clefAskMixed + loadEvalConfig，
// 测试注入 stub，不真连端点。assessments 参数保留批次签名统一，评审刻意不消费（生成端产物）。
import { clefAskMixed, JudgeUnavailableError } from '../eval/clef'
import type { EvalJudgeRequest, MixedJudgeAnswers } from '../eval/clef'
import { loadEvalConfig } from '../eval/types'
import type { EvalConfig } from '../eval/types'
import { modelIdentity, sameIdentity } from './config'
import type { AssetCandidateDraft, FrictionConfig, ReviewAnswer, ReviewOutcome, TurnAssessment } from './types'

export interface ReviewDeps {
  ask?: (request: EvalJudgeRequest, config: EvalConfig) => Promise<MixedJudgeAnswers>
}

// 每候选必备三维；支付/资金域追加四问（简报口径）。
const REQUIRED_DIMS = ['correctness', 'reusability', 'retrieval'] as const
const MONEY_DIMS = ['money_precision', 'idempotency', 'state_machine', 'amount_boundary'] as const
const MONEY_KEYWORDS = ['支付', '资金', '金额', '幂等', '对账'] as const

// noul 问句判据：锚点是判据不是答案（eval 断言锚点纪律）。
const QUESTION_INSTRUCTIONS: Record<string, string> = {
  correctness: '候选陈述与边界是否与证据轮内容一致且事实正确',
  reusability: '该陈述是否可复用于同类场景，而非只对单次会话成立',
  retrieval: '该陈述作为独立知识条目是否便于日后检索命中',
  money_precision: '涉及支付与资金的表述是否精确、无歧义',
  idempotency: '按该陈述执行是否幂等，重复执行不产生额外副作用',
  state_machine: '该陈述是否与状态机约束一致，不引入非法状态',
  amount_boundary: '金额与数量边界条件是否明确且无遗漏',
}

const TEXT_SUMMARY_CHARS = 400
const GATE_SUMMARY_CHARS = 120

function summarize(text: string, max: number): string {
  const trimmed = text.trim()
  return trimmed.length <= max ? trimmed : `${trimmed.slice(0, max)}…`
}

function isMoneyRelated(draft: AssetCandidateDraft): boolean {
  return MONEY_KEYWORDS.some(keyword => draft.statement.includes(keyword) || draft.boundary.includes(keyword))
}

function dimsOf(draft: AssetCandidateDraft): string[] {
  return [...REQUIRED_DIMS, ...(isMoneyRelated(draft) ? MONEY_DIMS : [])]
}

// 评审状态摘要：只有候选事实面，生成端推理不出站。
function buildState(drafts: AssetCandidateDraft[]): Record<string, unknown> {
  return {
    candidates: drafts.map(draft => ({
      id: draft.id,
      statement: summarize(draft.statement, TEXT_SUMMARY_CHARS),
      boundary: summarize(draft.boundary, TEXT_SUMMARY_CHARS),
      gates: Object.fromEntries(
        Object.entries(draft.gateEvidence)
          .filter(([, value]) => typeof value === 'string' && value.trim() !== '')
          .map(([gate, value]) => [gate, summarize(value, GATE_SUMMARY_CHARS)]),
      ),
      evidenceTurnIds: [...draft.evidenceTurnIds],
    })),
  }
}

// p 三态：≥tauYes pass、≤tauNo fail、灰区 unknown（Eval 同款阈值语义）。
function verdictOf(p: number, tauYes: number, tauNo: number): 'pass' | 'fail' | 'unknown' {
  if (p >= tauYes) return 'pass'
  if (p <= tauNo) return 'fail'
  return 'unknown'
}

export async function reviewDrafts(
  drafts: AssetCandidateDraft[],
  assessments: TurnAssessment[],
  config: FrictionConfig,
  evalConfig: EvalConfig,
  deps: ReviewDeps = {},
): Promise<ReviewOutcome[]> {
  // ① 空候选直接返回，绝不触发 ask（变异探针锚点：删此早退，零候选测试必须 FAIL）。
  if (drafts.length === 0) return []

  // 阈值缺项回退 loadEvalConfig 默认（EVAL_TAU_* / EVAL_JUDGE_TIMEOUT_MS）；只读 env，不发起请求。
  const defaults = loadEvalConfig()
  const tauYes = Number.isFinite(evalConfig?.tauYes) ? evalConfig.tauYes : defaults.tauYes
  const tauNo = Number.isFinite(evalConfig?.tauNo) ? evalConfig.tauNo : defaults.tauNo
  const askConfig: EvalConfig = { ...defaults, ...evalConfig, tauYes, tauNo }
  const model = config.reviewer.model
  const thresholds = { tauYes, tauNo }

  // ② 身份非空校验（先于异身份判定）：GRAPH 身份可落空串（env 缺席），空通道不构成复核。
  const generator = modelIdentity(config.generator.baseUrl, config.generator.model)
  const reviewer = modelIdentity(config.reviewer.baseUrl, config.reviewer.model)
  if (generator.baseUrl === '' || generator.model === '' || reviewer.baseUrl === '' || reviewer.model === '') {
    return drafts.map((draft): ReviewOutcome => ({
      id: draft.id, status: 'draft', answers: [], reasons: ['生成或评审身份未配置'], model, thresholds,
    }))
  }

  // ③ 同身份不构成独立复核：全部保留草案，不调 ask。
  if (sameIdentity(config.generator, config.reviewer)) {
    return drafts.map((draft): ReviewOutcome => ({
      id: draft.id, status: 'draft', answers: [], reasons: ['生成与评审身份相同，不构成独立复核'], model, thresholds,
    }))
  }

  // ④ 一次批量 ask：所有候选的问题在同一请求里，绝不逐候选单独调用。
  const questions: EvalJudgeRequest['questions'] = {}
  for (const draft of drafts) {
    for (const dim of dimsOf(draft)) {
      questions[`${draft.id}_${dim}`] = { type: 'noul', instructions: QUESTION_INSTRUCTIONS[dim] ?? dim }
    }
  }
  const ask = deps.ask ?? ((request: EvalJudgeRequest, askDepsConfig: EvalConfig) => clefAskMixed(request, askDepsConfig))

  let answers: MixedJudgeAnswers
  try {
    answers = await ask({ model, state: buildState(drafts), questions }, askConfig)
  } catch (error) {
    if (!(error instanceof JudgeUnavailableError)) throw error
    // ⑤ 评审端不可用：fail-open 为 unknown，全部候选不自动写。
    return drafts.map((draft): ReviewOutcome => ({
      id: draft.id, status: 'review_unknown', answers: [], reasons: [`评审端不可用：${error.message}`], model, thresholds,
    }))
  }

  // ⑥ 答案映射：p≥tauYes pass / p≤tauNo fail / 其他（含缺失）unknown；fail 优先。
  return drafts.map((draft): ReviewOutcome => {
    const answerRows: ReviewAnswer[] = []
    const failed: string[] = []
    const unknown: string[] = []
    for (const dim of dimsOf(draft)) {
      const raw = answers[`${draft.id}_${dim}`]
      if (typeof raw === 'number' && Number.isFinite(raw)) {
        answerRows.push({ dim, p: raw, model })
        const verdict = verdictOf(raw, tauYes, tauNo)
        if (verdict === 'fail') failed.push(`「${dim}」评审未通过（p=${raw} ≤ tauNo=${tauNo}）`)
        if (verdict === 'unknown') unknown.push(`「${dim}」灰区（p=${raw}，tauYes=${tauYes}/tauNo=${tauNo}）`)
      } else {
        answerRows.push({ dim, p: null, model })
        unknown.push(`「${dim}」答案缺失（tauYes=${tauYes}/tauNo=${tauNo}）`)
      }
    }
    const status = failed.length > 0 ? 'review_rejected' : unknown.length > 0 ? 'review_unknown' : 'approved'
    return { id: draft.id, status, answers: answerRows, reasons: [...failed, ...unknown], model, thresholds }
  })
}
