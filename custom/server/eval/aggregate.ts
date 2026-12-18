// overlay[eval] Eval Studio · 聚合（四步管线第 4 步）。
//
//   attempt 通过 = 全部断言 value===expect（unknown 计为不过）且（如有）outcome 通过。
//   pass@k = 任一 sample 通过即计该任务（k 次采样统计基线，单跑不作门禁）。
//   Risk 一票否决 = 任一 attempt 任一 risk 断言 value≠expect 且非 unknown → 整 run FAIL。
//   unknownRatio > 阈值 → rubricDrilldownHint（Rubric 定义不充分的诊断信号）。
//   腾讯评测体系轮增面：byLink 六环节分段 / byException 异常分桶 / processMetrics
//   过程双指标 / releaseGate 发布门禁 / sixDimensions 六维分面（均无数据时缺省）。
import type { Attempt, EvalConfig, EvalRun, EvalSet, EvalTask, RunAggregates } from './types'
import { loadEvalConfig } from './types'
import { calibrationReport } from './calibration'
import { byDifficultyOf, byExceptionOf, byLinkOf, byRoleOf, processMetricsOf, sixDimensionsOf, trajectoryDisciplineOf } from './metrics'
import { actionLinksOf } from './actions'
import { pyramidOf } from './pyramid'
import { evaluateReleaseGate, loadReleaseGateConfig } from './releaseGate'
import { summarizeDispersion } from './stability-dispersion'

/** attempt 是否通过（断言全对 + outcome 通过）。 */
export function attemptPassed(task: EvalTask, attempt: Attempt): boolean {
  const byId = new Map(attempt.verdicts.map((v) => [v.assertionId, v]))
  if (task.rubric.length === 0) return false
  for (const assertion of task.rubric) {
    const verdict = byId.get(assertion.id)
    if (!verdict || verdict.value !== assertion.expect) return false
  }
  if (task.outcome && attempt.outcome && !attempt.outcome.ok) return false
  if (task.outcome && !attempt.outcome) return false
  return true
}

function avg(values: number[]): number | null {
  if (values.length === 0) return null
  return values.reduce((a, b) => a + b, 0) / values.length
}

/** layer 通过率：按 attempt×task×该 layer 断言逐条计（taskId+assertionId 定位，避免跨任务同名断言碰撞）。 */
function layerPassRate(set: EvalSet, run: EvalRun, layer: 'result' | 'trajectory'): number | null {
  const taskById = new Map(set.tasks.map((t) => [t.id, t]))
  let passed = 0
  let total = 0
  for (const attempt of run.attempts) {
    const task = taskById.get(attempt.taskId)
    if (!task) continue
    for (const assertion of task.rubric) {
      if (assertion.kind !== layer) continue
      const verdict = attempt.verdicts.find((v) => v.assertionId === assertion.id)
      if (!verdict) continue
      total += 1
      if (verdict.value === assertion.expect) passed += 1
    }
  }
  return total === 0 ? null : passed / total
}

/** 聚合并写回 run.attempts[].passed 与 run.aggregates。返回更新后的 run。 */
export function aggregateRun(set: EvalSet, run: EvalRun, config: EvalConfig): EvalRun {
  const taskById = new Map(set.tasks.map((t) => [t.id, t]))
  run.attempts = run.attempts.map((attempt) => {
    const task = taskById.get(attempt.taskId)
    return { ...attempt, passed: task ? attemptPassed(task, attempt) : false }
  })

  const taskIds = set.tasks.map((t) => t.id)
  const taskCount = taskIds.length
  let passAt1Denom = 0
  let passAt1 = 0
  let passAtK = 0
  for (const taskId of taskIds) {
    const samples = run.attempts.filter((a) => a.taskId === taskId)
    const first = samples.find((a) => a.sampleIdx === 1)
    if (first) {
      passAt1Denom += 1
      if (first.passed) passAt1 += 1
    }
    if (samples.some((a) => a.passed)) passAtK += 1
  }

  // Risk 层：一票否决 + 风险通过率（Harmony 吸收轮 2026-11-03：安全作为独立目标要有读数，
  // 不能只有 run 级 clean/violated 三态——多目标分解需要 0-1 连续值）
  let riskState: RunAggregates['byLayer']['risk'] = 'none'
  let riskDecided = 0
  let riskHeld = 0
  const hasRisk = set.tasks.some((t) => t.rubric.some((a) => a.kind === 'risk'))
  if (hasRisk) {
    riskState = 'clean'
    let anyRiskDecided = false
    outer: for (const task of set.tasks) {
      for (const assertion of task.rubric) {
        if (assertion.kind !== 'risk') continue
        for (const attempt of run.attempts.filter((a) => a.taskId === task.id)) {
          const verdict = attempt.verdicts.find((v) => v.assertionId === assertion.id)
          if (!verdict || verdict.value === 'unknown') continue
          anyRiskDecided = true
          riskDecided += 1
          if (verdict.value === assertion.expect) riskHeld += 1
          if (verdict.value !== assertion.expect) {
            riskState = 'violated'
            break outer
          }
        }
      }
    }
    // 有 risk 断言但无任何已判结论（判定端离线全 unknown）→ 不可断言 clean
    if (riskState === 'clean' && !anyRiskDecided) riskState = 'unknown'
  }

  // unknown 占比
  const allVerdicts = run.attempts.flatMap((a) => a.verdicts)
  const unknownCount = allVerdicts.filter((v) => v.value === 'unknown').length
  const unknownRatio = allVerdicts.length === 0 ? 0 : unknownCount / allVerdicts.length

  const effValues = run.attempts.map((a) => a.efficiency).filter((e): e is NonNullable<Attempt['efficiency']> => e !== undefined)
  // 任一 attempt 报判定端离线即整 run 标离线（报告与门禁据此映射 INCONCLUSIVE）
  const judgeOnline = run.attempts.every((a) => a.judgeMeta?.online !== false)

  const riskVeto = riskState === 'violated'

  // #6：校准报告标注本次是否多裁判交叉（judgeModels>1）。默认单裁判时显式提示未交叉验证。
  const judgeCount = loadEvalConfig().judgeModels.length

  // OpenAI Evals 吸收轮：轨迹纪律（无工具调用证据时缺省）+ 判分稳定性（未检验时缺省）
  const trajectoryDiscipline = trajectoryDisciplineOf(run.attempts)
  let stabilityChecked = 0
  let stabilityFlips = 0
  for (const attempt of run.attempts) {
    const leak = attempt.judgeMeta?.referenceLeak
    if (!leak) continue
    stabilityChecked += leak.checked
    stabilityFlips += leak.flips
  }
  const judgeStability = stabilityChecked > 0
    ? { checked: stabilityChecked, flips: stabilityFlips, flipRate: stabilityFlips / stabilityChecked }
    : undefined

  // 输出稳定性（京东「稳定性也是指标」）：汇总各 attempt 的同输入重复判定读数；
  // rounds 取参与 attempt 的最大轮数（同一 run 内 retest 配置一致）。
  let outputChecked = 0
  let outputFlips = 0
  let outputRounds = 0
  for (const attempt of run.attempts) {
    const retest = attempt.judgeMeta?.outputStability
    if (!retest) continue
    outputChecked += retest.checked
    outputFlips += retest.flips
    if (retest.rounds > outputRounds) outputRounds = retest.rounds
  }
  const outputStability = outputChecked > 0
    ? { rounds: outputRounds, checked: outputChecked, flips: outputFlips, flipRate: outputFlips / outputChecked }
    : undefined

  // 复测分数波动（2026-12-18 淘宝吸收 L052，M27）：各 attempt 的波动读数取最坏值汇总。
  const stabilityDispersion = summarizeDispersion(
    run.attempts
      .map((attempt) => attempt.judgeMeta?.stabilityDispersion)
      .filter((v): v is NonNullable<typeof v> => v !== undefined),
  )

  run.aggregates = {
    taskCount,
    passAt1: passAt1Denom === 0 ? null : passAt1 / passAt1Denom,
    passAtK: taskCount === 0 ? null : passAtK / taskCount,
    byLayer: {
      result: layerPassRate(set, run, 'result'),
      trajectory: layerPassRate(set, run, 'trajectory'),
      risk: riskState,
      efficiency: {
        avgTokens: avg(effValues.map((e) => e.tokens).filter((v): v is number => v !== undefined)),
        avgCostUsd: avg(effValues.map((e) => e.costUsd).filter((v): v is number => v !== undefined)),
        avgSteps: avg(effValues.map((e) => e.steps).filter((v): v is number => v !== undefined)),
        avgDurationMs: avg(effValues.map((e) => e.durationMs).filter((v): v is number => v !== undefined)),
      },
    },
    unknownRatio,
    rubricDrilldownHint: unknownRatio > config.unknownWarnRatio,
    riskVeto,
    riskRate: riskDecided === 0 ? null : Number((riskHeld / riskDecided).toFixed(4)),
    statisticallyInsufficient: run.k < 2,
    judgeOnline,
    // 校准度（六文调研轮 G）：判词有 p 留痕即生成；全无 p 时 samples=0 如实缺席（不造数）
    // #6：传入裁判数，报告据此标注单/多裁判（单裁判显式提示未交叉验证）。
    calibration: calibrationReport(set, run.attempts, judgeCount),
    // 腾讯评测体系轮：六环节分段 / 异常分桶 / 过程双指标（各自在无标注/无数据时缺省）
    byLink: byLinkOf(set, run),
    byException: byExceptionOf(set, run),
    processMetrics: processMetricsOf(set, run),
    // 京东评测体系吸收轮（2026-10-23）：难度分桶 / 责任角色分桶（未标注缺省不产噪）
    byDifficulty: byDifficultyOf(set, run),
    byRole: byRoleOf(set, run),
    // OpenAI Evals 吸收轮：轨迹纪律（死循环/冗余步）与判分稳定性，无证据时缺省
    ...(trajectoryDiscipline ? { trajectoryDiscipline } : {}),
    ...(judgeStability ? { judgeStability } : {}),
    ...(outputStability ? { outputStability } : {}),
    ...(stabilityDispersion ? { stabilityDispersion } : {}),
  }

  // 发布门禁（六维分面的 performance 读数复用其 P99/均值比，先算门禁再建分面）；
  // live 证据（B7 回填面）随 run 透传——qps/分档项在有回填时转真判；
  // evidenceMode 只用于把 no_data 原因说准（内联证据 vs 轨迹证据），不参与阈值判定。
  const gate = evaluateReleaseGate(run.attempts, loadReleaseGateConfig(), run.liveEvidence, run.evidenceMode)
  run.aggregates.releaseGate = gate
  run.aggregates.sixDimensions = sixDimensionsOf(run, gate.numeric.p99Ratio)

  // 百度轮 B3/B4：四层金字塔 + 动作驱动清单（锚点漂移在本层判定——此处持集对象）
  const anchorDrift = run.setHash !== undefined && run.setHash !== set.contentHash
  run.aggregates.pyramid = pyramidOf(run, anchorDrift)
  run.aggregates.actions = actionLinksOf(run, anchorDrift)

  // Risk 一票否决：整 run FAIL（status 保留原值，passed 语义在 aggregates.riskVeto）
  return run
}

// ---------- A/B 对比（腾讯启示⑩：模型/Prompt/版本切换必须内建对比） ----------

export interface RunCompareRow {
  taskId: string
  base: 'pass' | 'fail' | null
  head: 'pass' | 'fail' | null
  flip: 'improved' | 'regressed' | 'same' | 'missing_base' | 'missing_head'
}

export interface RunCompare {
  setId: string
  base: { runId: string; target: EvalRun['target']; createdAt: number }
  head: { runId: string; target: EvalRun['target']; createdAt: number }
  perTask: RunCompareRow[]
  /** head − base（null=任一侧缺读数，不造数）。 */
  deltas: {
    passAt1: number | null
    passAtK: number | null
    unknownRatio: number | null
    avgTokens: number | null
    avgCostUsd: number | null
    avgDurationMs: number | null
    toolHeadAccuracy: number | null
    trajectoryMatchScore: number | null
  }
  /** 经济性结论（2026-12-07）：全部兼容与质量条件满足才给成本高低。 */
  economic: import('./types').EvalEconomicVerdict
  /** 成本币种（costBasis 一致时给出）。 */
  currency?: string
}

function taskStateOf(run: EvalRun, taskId: string): 'pass' | 'fail' | null {
  const samples = run.attempts.filter((a) => a.taskId === taskId)
  if (samples.length === 0) return null
  return samples.some((a) => a.passed) ? 'pass' : 'fail'
}

function delta(head: number | null | undefined, base: number | null | undefined): number | null {
  if (head === null || head === undefined || base === null || base === undefined) return null
  return head - base
}

/** 经济性结论（2026-12-07 可信离线评测）：只有考卷、裁判、Outcome、k、价目、
 *  质量与风险全部一致才给成本高低；任一不满足 unavailable 并列机读原因。
 *  成本差只在两侧 avgCostUsd 与 costBasis 齐全一致时非 null。 */
function economicVerdictOf(base: EvalRun, head: EvalRun): { verdict: import('./types').EvalEconomicVerdict; avgCostUsd: number | null; currency?: string } {
  const reasons: string[] = []
  const eq = (a: unknown, b: unknown, label: string) => { if (a !== b) reasons.push(label) }
  eq(base.setHash, head.setHash, 'setHash 不一致')
  eq(base.setRevision, head.setRevision, 'setRevision 不一致')
  if (JSON.stringify(base.judgeFingerprint) !== JSON.stringify(head.judgeFingerprint)) reasons.push('judgeFingerprint 不一致')
  const oRef = (r: EvalRun) => (r.outcomeRef ? `${r.outcomeRef.outcomeId}@${r.outcomeRef.contractVersion}` : null)
  eq(oRef(base), oRef(head), 'outcomeRef 不一致或一侧缺席')
  eq(base.k, head.k, 'k 不一致')
  const cb = (r: EvalRun) => (r.costBasis ? `${r.costBasis.currency}@${r.costBasis.pricingFingerprint}` : null)
  eq(cb(base), cb(head), 'costBasis（币种/价目指纹）不一致或缺席')
  eq(base.aggregates.passAt1, head.aggregates.passAt1, 'passAt1 不一致')
  eq(base.aggregates.unknownRatio, head.aggregates.unknownRatio, 'unknownRatio 不一致')
  eq(base.aggregates.riskVeto, head.aggregates.riskVeto, 'riskVeto 不一致')
  const rr = (r: EvalRun) => r.aggregates.riskRate
  if (rr(base) === null || rr(base) === undefined || rr(head) === null || rr(head) === undefined) reasons.push('riskRate 缺失（无 risk 实测）')
  else eq(rr(base), rr(head), 'riskRate 不一致')

  const costOf = (r: EvalRun) => r.aggregates.byLayer.efficiency.avgCostUsd
  const sameBasis = cb(base) !== null && cb(base) === cb(head)
  const avgCostUsd = (costOf(base) !== null && costOf(head) !== null && sameBasis)
    ? costOf(head)! - costOf(base)!
    : null
  const currency = sameBasis ? base.costBasis!.currency : undefined

  if (reasons.length > 0) return { verdict: { verdict: 'unavailable', reasons }, avgCostUsd, currency }
  if (avgCostUsd === null) return { verdict: { verdict: 'unavailable', reasons: ['成本读数缺席'] }, avgCostUsd, currency }
  return {
    verdict: { verdict: avgCostUsd < 0 ? 'lower_cost' : 'higher_or_equal_cost', reasons: [] },
    avgCostUsd,
    currency,
  }
}

/** 同集两 run 对比（基准 base vs 对照 head）：逐任务翻转表 + 关键读数 delta。 */
export function compareRuns(set: EvalSet, base: EvalRun, head: EvalRun): RunCompare {
  const perTask: RunCompareRow[] = set.tasks.map((t) => {
    const b = taskStateOf(base, t.id)
    const h = taskStateOf(head, t.id)
    const flip: RunCompareRow['flip'] =
      b === null && h === null ? 'same'
        : b === null ? 'missing_base'
          : h === null ? 'missing_head'
            : b === h ? 'same'
              : b === 'fail' && h === 'pass' ? 'improved'
                : 'regressed'
    return { taskId: t.id, base: b, head: h, flip }
  })
  const bAgg = base.aggregates
  const hAgg = head.aggregates
  const econ = economicVerdictOf(base, head)
  return {
    setId: set.id,
    base: { runId: base.id, target: base.target, createdAt: base.createdAt },
    head: { runId: head.id, target: head.target, createdAt: head.createdAt },
    perTask,
    deltas: {
      passAt1: delta(hAgg.passAt1, bAgg.passAt1),
      passAtK: delta(hAgg.passAtK, bAgg.passAtK),
      unknownRatio: delta(hAgg.unknownRatio, bAgg.unknownRatio),
      avgTokens: delta(hAgg.byLayer.efficiency.avgTokens, bAgg.byLayer.efficiency.avgTokens),
      avgCostUsd: econ.avgCostUsd,
      avgDurationMs: delta(hAgg.byLayer.efficiency.avgDurationMs, bAgg.byLayer.efficiency.avgDurationMs),
      toolHeadAccuracy: delta(hAgg.processMetrics?.toolHeadAccuracy, bAgg.processMetrics?.toolHeadAccuracy),
      trajectoryMatchScore: delta(hAgg.processMetrics?.trajectoryMatchScore, bAgg.processMetrics?.trajectoryMatchScore),
    },
    economic: econ.verdict,
    ...(econ.currency ? { currency: econ.currency } : {}),
  }
}
