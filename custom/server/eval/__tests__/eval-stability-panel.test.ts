// 评测判官可靠性增补（2026-12-18 淘宝 AI 原生研发吸收 L052，M27）。
//
// 锁定两类行为：
//   1. 稳定性复测的分数波动（dispersionOf / judgeMeta.stabilityDispersion / 聚合最坏值）；
//   2. 两路独立初审 + 争议终审（judgeArbiterModel：未决才问、失败保持 unknown、默认关闭不变）。
import { describe, it, expect, beforeEach } from 'vitest'
import {
  _resetJudgeDefaultsForTests,
  aggregateRun,
  dispersionOf,
  judgeAttempt,
  loadEvalConfig,
  summarizeDispersion,
  type AskFn,
  type EvalConfig,
  type EvalRun,
  type EvalSet,
} from '../index'

const baseConfig = loadEvalConfig()

beforeEach(() => {
  _resetJudgeDefaultsForTests()
})

const TASK = {
  id: 't1',
  problem: '按需求完成修复',
  expectedBehavior: '修复完成且测试通过',
  rubric: [
    { id: 'a1', text: '断言一是否成立', expect: 'yes' as const, kind: 'result' as const },
    { id: 'a2', text: '断言二是否成立', expect: 'no' as const, kind: 'result' as const },
  ],
}

function setOf(tasks: Array<Record<string, unknown>> = [{}]): EvalSet {
  return {
    id: 'eset-t',
    name: 't',
    track: 'e2e',
    sealed: false,
    contentHash: 'h',
    revision: 1,
    createdAt: 0,
    tasks: tasks.map((t, i) => ({
      id: `t${i + 1}`,
      problem: 'p',
      expectedBehavior: 'e',
      rubric: [{ id: 'a1', text: 'r', expect: 'yes' as const, kind: 'result' as const }],
      ...t,
    })) as EvalSet['tasks'],
  }
}

function runOf(attempts: EvalRun['attempts']): EvalRun {
  return {
    id: 'erun-t',
    setId: 'eset-t',
    target: {},
    k: 1,
    status: 'done',
    attempts,
    aggregates: {} as EvalRun['aggregates'],
    createdAt: 0,
  }
}

describe('dispersionOf（稳定性波动纯函数）', () => {
  it('空输入与非有限值 → null，不造 0 分', () => {
    expect(dispersionOf([])).toBeNull()
    expect(dispersionOf([Number.NaN, Number.POSITIVE_INFINITY])).toBeNull()
  })

  it('单点与常量序列：中位=该值、偏差全 0', () => {
    expect(dispersionOf([0.8])).toEqual({
      rounds: 1, scores: [0.8], median: 0.8,
      medianAbsDeviation: 0, p90AbsDeviation: 0, maxAbsDeviation: 0,
    })
    expect(dispersionOf([1, 1, 1])).toMatchObject({
      rounds: 3, median: 1, medianAbsDeviation: 0, p90AbsDeviation: 0, maxAbsDeviation: 0,
    })
  })

  it('抖动序列：中位、中位绝对偏差、P90、最大按定义计算', () => {
    // sorted = [0.5, 0.75, 1, 1] → median 0.875；devs = [0.125, 0.125, 0.125, 0.375]
    // MAD = 0.125；P90 最近秩=第 4 项 0.375；max = 0.375
    expect(dispersionOf([1, 0.75, 1, 0.5])).toEqual({
      rounds: 4, scores: [1, 0.75, 1, 0.5], median: 0.875,
      medianAbsDeviation: 0.125, p90AbsDeviation: 0.375, maxAbsDeviation: 0.375,
    })
  })

  it('summarizeDispersion 取各读数最坏值；空列表 undefined', () => {
    const a = dispersionOf([1, 0.5])!
    const b = dispersionOf([1, 0.8, 1, 0.6])!
    expect(summarizeDispersion([a, b])).toEqual({
      attempts: 2,
      worstMedianAbsDeviation: Math.max(a.medianAbsDeviation, b.medianAbsDeviation),
      worstP90AbsDeviation: Math.max(a.p90AbsDeviation, b.p90AbsDeviation),
      worstMaxAbsDeviation: Math.max(a.maxAbsDeviation, b.maxAbsDeviation),
    })
    expect(summarizeDispersion([])).toBeUndefined()
  })
})

describe('judgeAttempt stabilityRetest：波动读数与翻转率并存', () => {
  it('4 轮含 2 次翻转：波动 scores 按已检验断言通过比例计算，outputStability 口径不变', async () => {
    // 每轮：a1 期望 yes，a2 期望 no。round1 [yes,no]=1；round2 [yes,yes]=.5；round3 [yes,no]=1；round4 [no,no]=.5
    const rounds = [
      { a1: 0.95, a2: 0.05 },
      { a1: 0.95, a2: 0.95 },
      { a1: 0.95, a2: 0.05 },
      { a1: 0.05, a2: 0.05 },
    ]
    let i = 0
    const ask: AskFn = async () => rounds[Math.min(i++, rounds.length - 1)]
    const r = await judgeAttempt(TASK, { transcript: '证据' }, {
      config: { ...baseConfig, judgeModels: ['m'], cacheTtlMs: 0 },
      ask,
    }, { stabilityRetest: 4 })
    expect(r.judgeMeta.outputStability).toEqual({ rounds: 4, checked: 2, flips: 2 })
    expect(r.judgeMeta.stabilityDispersion).toEqual({
      rounds: 4, scores: [1, 0.5, 1, 0.5], median: 0.75,
      medianAbsDeviation: 0.25, p90AbsDeviation: 0.25, maxAbsDeviation: 0.25,
    })
    // 判词仍取首轮（观测读数不改判）
    const byId = new Map(r.verdicts.map((v) => [v.assertionId, v]))
    expect(byId.get('a1')?.value).toBe('yes')
    expect(byId.get('a2')?.value).toBe('no')
  })

  it('未开启 retest → 无波动读数（缺省不产噪）', async () => {
    const ask: AskFn = async () => ({ a1: 0.9, a2: 0.1 })
    const r = await judgeAttempt(TASK, { transcript: '证据' }, {
      config: { ...baseConfig, judgeModels: ['m'], cacheTtlMs: 0 },
      ask,
    })
    expect(r.judgeMeta.stabilityDispersion).toBeUndefined()
    expect(r.judgeMeta.outputStability).toBeUndefined()
  })
})

describe('aggregateRun：稳定性波动汇总', () => {
  it('多 attempt 汇总 attempts 与三个 worst 值', () => {
    const d1 = dispersionOf([1, 0.5])!
    const d2 = dispersionOf([1, 0.8, 1, 0.6])!
    const attempts: EvalRun['attempts'] = [
      { taskId: 't1', sampleIdx: 1, verdicts: [{ assertionId: 'a1', value: 'yes', source: 's0' }], passed: true,
        judgeMeta: { backend: 'b', latencyMs: 1, cached: false, online: true, outputStability: { rounds: 2, checked: 1, flips: 0 }, stabilityDispersion: d1 } },
      { taskId: 't1', sampleIdx: 2, verdicts: [{ assertionId: 'a1', value: 'yes', source: 's0' }], passed: true,
        judgeMeta: { backend: 'b', latencyMs: 1, cached: false, online: true, outputStability: { rounds: 4, checked: 1, flips: 1 }, stabilityDispersion: d2 } },
    ]
    const run = runOf(attempts)
    aggregateRun(setOf(), run, baseConfig)
    expect(run.aggregates.outputStability).toEqual({ rounds: 4, checked: 2, flips: 1, flipRate: 0.5 })
    expect(run.aggregates.stabilityDispersion).toEqual({
      attempts: 2,
      worstMedianAbsDeviation: Math.max(d1.medianAbsDeviation, d2.medianAbsDeviation),
      worstP90AbsDeviation: Math.max(d1.p90AbsDeviation, d2.p90AbsDeviation),
      worstMaxAbsDeviation: Math.max(d1.maxAbsDeviation, d2.maxAbsDeviation),
    })
  })

  it('无波动读数 → aggregate 缺省该字段', () => {
    const run = runOf([{ taskId: 't1', sampleIdx: 1, verdicts: [{ assertionId: 'a1', value: 'yes', source: 's0' }], passed: true }])
    aggregateRun(setOf(), run, baseConfig)
    expect(run.aggregates.stabilityDispersion).toBeUndefined()
  })
})

describe('judgeArbiterModel：两路初审 + 争议终审', () => {
  const twoWay = (arbiter?: string): EvalConfig => ({
    ...baseConfig,
    judgeModels: ['m-a', 'm-b'],
    cacheTtlMs: 0,
    ...(arbiter ? { judgeArbiterModel: arbiter } : {}),
  })

  it('两模型 1:1 平票 + 配终审 → 终审只问未决断言并定案，留痕 arbitration', async () => {
    const asked: Array<{ keys: string[]; model: string }> = []
    const ask: AskFn = async (req) => {
      asked.push({ keys: Object.keys(req.questions), model: req.model })
      if (req.model === 'm-a') return { a1: 0.9, a2: 0.9 }
      if (req.model === 'm-b') return { a1: 0.1, a2: 0.9 } // a1 平票，a2 一致 yes
      if (req.model === 'arb') return { a1: 0.9 }
      throw new Error(`unexpected model ${req.model}`)
    }
    const r = await judgeAttempt(TASK, { transcript: '证据' }, { config: twoWay('arb'), ask })
    const byId = new Map(r.verdicts.map((v) => [v.assertionId, v]))
    expect(byId.get('a1')).toMatchObject({ value: 'yes', source: 's1', p: 0.9 })
    expect(byId.get('a1')?.reason).toContain('终审仲裁')
    expect(byId.get('a1')?.reason).toContain('arb')
    expect(byId.get('a2')?.value).toBe('yes')
    expect(r.judgeMeta.arbitration).toEqual({ model: 'arb', asked: 1, decided: 1 })
    expect(r.judgeMeta.models).toEqual(['m-a', 'm-b'])
    // 终审只收到未决断言 a1 的问句，不重复问已决的 a2
    const arbCall = asked.find((x) => x.model === 'arb')
    expect(arbCall?.keys).toEqual(['a1'])
  })

  it('初始裁判一致 → 不调用终审，arbitration asked=0', async () => {
    const models: string[] = []
    const ask: AskFn = async (req) => {
      models.push(req.model)
      return { a1: 0.9, a2: 0.05 }
    }
    const r = await judgeAttempt(TASK, { transcript: '证据' }, { config: twoWay('arb'), ask })
    expect(models).not.toContain('arb')
    expect(r.judgeMeta.arbitration).toEqual({ model: 'arb', asked: 0, decided: 0 })
    expect(new Map(r.verdicts.map((v) => [v.assertionId, v])).get('a1')?.value).toBe('yes')
  })

  it('终审失败 → 未决保持 unknown，online 不翻 false，arbitration.failed=true', async () => {
    const ask: AskFn = async (req) => {
      if (req.model === 'm-a') return { a1: 0.9 }
      if (req.model === 'm-b') return { a1: 0.1 }
      throw new Error('arbiter down')
    }
    // 单断言任务，避免 a2 已决干扰
    const task = { ...TASK, rubric: [TASK.rubric[0]] }
    const r = await judgeAttempt(task, { transcript: '证据' }, { config: twoWay('arb'), ask })
    expect(r.judgeMeta.online).toBe(true)
    expect(r.judgeMeta.arbitration).toEqual({ model: 'arb', asked: 1, decided: 0, failed: true })
    expect(r.verdicts[0].value).toBe('unknown')
  })

  it('终审灰区（p 落 τ 之间）→ 保持 unknown，decided=0 且非 failed', async () => {
    const ask: AskFn = async (req) => {
      if (req.model === 'm-a') return { a1: 0.9 }
      if (req.model === 'm-b') return { a1: 0.1 }
      return { a1: 0.5 }
    }
    const task = { ...TASK, rubric: [TASK.rubric[0]] }
    const r = await judgeAttempt(task, { transcript: '证据' }, { config: twoWay('arb'), ask })
    expect(r.judgeMeta.arbitration).toEqual({ model: 'arb', asked: 1, decided: 0 })
    expect(r.verdicts[0].value).toBe('unknown')
  })

  it('未配置终审 → 平票仍 unknown，无 arbitration 字段（默认行为不变）', async () => {
    const ask: AskFn = async (req) => (req.model === 'm-a' ? { a1: 0.9 } : { a1: 0.1 })
    const task = { ...TASK, rubric: [TASK.rubric[0]] }
    const r = await judgeAttempt(task, { transcript: '证据' }, { config: twoWay(), ask })
    expect(r.verdicts[0].value).toBe('unknown')
    expect(r.judgeMeta.arbitration).toBeUndefined()
  })

  it('终审与初始裁判同名 → 视为未配置：不发起终审调用、平票保持 unknown，留痕 ignored', async () => {
    const calls: string[] = []
    const ask: AskFn = async (req) => {
      calls.push(req.model)
      if (req.model === 'm-a') return { a1: 0.9 }
      if (req.model === 'm-b') return { a1: 0.1 }
      throw new Error(`终审不应被调用：${req.model}`)
    }
    const task = { ...TASK, rubric: [TASK.rubric[0]] }
    // m-a 既是初始裁判又被配成终审：同一问句再问一遍不是「第二意见」，只多付一次调用
    const r = await judgeAttempt(task, { transcript: '证据' }, { config: twoWay('m-a'), ask })
    expect(calls).toEqual(['m-a', 'm-b'])
    expect(r.verdicts[0].value).toBe('unknown')
    expect(r.verdicts[0].reason).not.toContain('终审')
    expect(r.judgeMeta.arbitration).toEqual({ model: 'm-a', asked: 0, decided: 0, ignored: 'same_as_judge' })
    expect(r.judgeMeta.online).toBe(true)
  })

  it('单裁判 + 同名终审：灰区不会因重问而定案，留痕 ignored', async () => {
    const calls: string[] = []
    const ask: AskFn = async (req) => {
      calls.push(req.model)
      return { a1: 0.5 }
    }
    const task = { ...TASK, rubric: [TASK.rubric[0]] }
    const r = await judgeAttempt(task, { transcript: '证据' }, {
      config: { ...baseConfig, judgeModels: ['m-solo'], judgeArbiterModel: 'm-solo', cacheTtlMs: 0 }, ask,
    })
    expect(calls).toEqual(['m-solo'])
    expect(r.verdicts[0].value).toBe('unknown')
    expect(r.judgeMeta.arbitration).toEqual({ model: 'm-solo', asked: 0, decided: 0, ignored: 'same_as_judge' })
  })

  it('loadEvalConfig 读 EVAL_JUDGE_ARBITER_MODEL：有值 trim 后带上，空/缺省无字段', () => {
    const prev = process.env.EVAL_JUDGE_ARBITER_MODEL
    try {
      process.env.EVAL_JUDGE_ARBITER_MODEL = '  arb-x  '
      expect(loadEvalConfig().judgeArbiterModel).toBe('arb-x')
      process.env.EVAL_JUDGE_ARBITER_MODEL = '   '
      expect('judgeArbiterModel' in loadEvalConfig()).toBe(false)
      delete process.env.EVAL_JUDGE_ARBITER_MODEL
      expect('judgeArbiterModel' in loadEvalConfig()).toBe(false)
    } finally {
      if (prev === undefined) delete process.env.EVAL_JUDGE_ARBITER_MODEL
      else process.env.EVAL_JUDGE_ARBITER_MODEL = prev
    }
  })
})
