// overlay/custom/server/harness/workbench/evidence.ts
// 探测证据适配器：从 Eval Studio 的真实运行拉取读数。
// 纪律：找不到运行 / 没有聚合 → 返回 null，由服务层 400 拒绝；绝不接受手填指标。
import { getRun, getSet, getSetRevision } from '../../eval/store'
import { attemptPassed } from '../../eval/aggregate'
import { classifyRootCause } from '../../eval/badcase-distill'
import type { Attempt, EvalRun } from '../../eval/types'
import type { CaseFlips, FailureCluster, ProbeMetrics, ProposalPrediction, PredictionOutcome, RegressionEvidence } from './types'

/**
 * 评估条件指纹（2026-11-26 可信 RSI 正文级轮）：取评测运行起跑时冻结的试卷指纹与裁判指纹。
 * 运行没带的项记 null——比较时按无法比较处理，不按相同。
 */
export function evaluatorOfRun(run: Pick<EvalRun, 'setHash' | 'setRevision' | 'judgeFingerprint'>): NonNullable<ProbeMetrics['evaluator']> {
  return {
    setHash: run.setHash ?? null,
    setRevision: run.setRevision ?? null,
    judge: run.judgeFingerprint
      ? {
          models: [...run.judgeFingerprint.models],
          backend: run.judgeFingerprint.backend,
          tauYes: run.judgeFingerprint.tauYes,
          tauNo: run.judgeFingerprint.tauNo,
        }
      : null,
  }
}

export function readEvalEvidence(runId: string): ProbeMetrics | null {
  const id = String(runId ?? '').trim()
  if (!id) return null
  const run = getRun(id)
  if (!run || !run.aggregates) return null
  const a = run.aggregates
  return {
    evalRunId: run.id,
    setId: run.setId,
    setRevision: run.setRevision,
    evidenceMode: run.evidenceMode ?? 'explicit',
    evaluator: evaluatorOfRun(run),
    k: run.k,
    passAt1: a.passAt1,
    passAtK: a.passAtK,
    resultPassRate: a.byLayer.result,
    trajectoryPassRate: a.byLayer.trajectory,
    unknownRatio: a.unknownRatio,
    riskVeto: a.riskVeto,
    // Harmony 吸收轮：安全作为独立目标——风险断言保持率直接进探针证据（无 risk 断言时 null，不猜）
    safetyRate: a.riskRate,
    judgeOnline: a.judgeOnline,
    statisticallyInsufficient: a.statisticallyInsufficient,
    tokens: a.byLayer.efficiency.avgTokens,
    costUsd: a.byLayer.efficiency.avgCostUsd,
    steps: a.byLayer.efficiency.avgSteps,
    latencyMs: a.byLayer.efficiency.avgDurationMs,
    commandChecks: commandChecksOf(run),
  }
}

/** 一份运行里每道题的首样本（样本序号从 1 起）；运行或试卷取不到返回 null。 */
function firstSampleAttemptsOf(runId: string | null | undefined): { run: EvalRun; first: Map<string, Attempt> } | null {
  const id = String(runId ?? '').trim()
  if (!id) return null
  const run = getRun(id)
  if (!run || !getSet(run.setId)) return null
  const first = new Map<string, Attempt>()
  for (const a of run.attempts) {
    if (a.sampleIdx === 1 && !first.has(a.taskId)) first.set(a.taskId, a)
  }
  return { run, first }
}

/**
 * 一份运行里每道题「首样本过没过」——逐题比较的唯一定义处（2026-11-28）。
 * 逐题对比、失败根因里的弄坏与没解决、预测核对三处都用它，口径只有这一处：只看样本序号 1，只收试卷里有的题。
 * 运行或试卷取不到返回 null。
 */
export function firstSamplePassOf(runId: string | null | undefined): Map<string, boolean> | null {
  const found = firstSampleAttemptsOf(runId)
  if (!found) return null
  const tasks = new Map(getSet(found.run.setId)!.tasks.map((t) => [t.id, t]))
  const passed = new Map<string, boolean>()
  for (const [taskId, attempt] of found.first) {
    const task = tasks.get(taskId)
    if (task) passed.set(taskId, attemptPassed(task, attempt))
  }
  return passed
}

/**
 * 失败根因分布（2026-11-26 Palantir 架构吸收轮）：首样本未通过的题逐题调用评测域的确定性分类，
 * 按根因计数并留至多三个题号作样例。判定端离线导致无法归类的题记 undecidable。
 * null=运行或试卷取不到（未采集）；空数组=采集过且没有失败题。
 * 给了基线运行时（2026-11-28 谷歌 GUARD 吸收轮），每个根因另带「这次弄坏」与「仍没解决」两个确数。
 */
export function failureClustersOf(runId: string, baselineRunId?: string | null): FailureCluster[] | null {
  const found = firstSampleAttemptsOf(runId)
  if (!found) return null
  const { run } = found
  const set = getSet(run.setId)!
  const cand = firstSamplePassOf(runId)!
  // 给了基线运行就逐题判「基线过没过」，把每个根因里这次弄坏的题数在取数时算出来（不靠样例反推）。
  const base = baselineRunId ? firstSamplePassOf(baselineRunId) : null
  const buckets = new Map<string, { count: number; sampleTaskIds: string[]; hurt: number; gap: number }>()
  for (const task of set.tasks) {
    const passed = cand.get(task.id)
    if (passed === undefined || passed) continue
    const classified = classifyRootCause(set, run, task.id, 1)
    const rootCause = 'rootCause' in classified ? classified.rootCause : 'undecidable'
    const bucket = buckets.get(rootCause) ?? { count: 0, sampleTaskIds: [], hurt: 0, gap: 0 }
    bucket.count += 1
    if (bucket.sampleTaskIds.length < 3) bucket.sampleTaskIds.push(task.id)
    const before = base?.get(task.id)
    if (before === true) bucket.hurt += 1
    else if (before === false) bucket.gap += 1
    buckets.set(rootCause, bucket)
  }
  return [...buckets.entries()]
    .map(([rootCause, b]) => ({
      rootCause, count: b.count, sampleTaskIds: b.sampleTaskIds,
      // 只有基线运行取得到时才给这两个数；取不到就不填（无法判定不等于 0）。
      ...(base ? { hurtCount: b.hurt, unresolvedCount: b.gap } : {}),
    }))
    .sort((a, b) => b.count - a.count || (a.rootCause < b.rootCause ? -1 : a.rootCause > b.rootCause ? 1 : 0))
}

/**
 * 逐题对错翻转（2026-11-26 Palantir 架构吸收轮）：与基线运行逐题比首样本的通过与失败。
 * 只比两份运行都有首样本的题；评测运行不保存逐题输出文本，所以不比输出内容。
 * null=基线或候选运行取不到，或没有可比较的题。
 */
export function caseFlipsOf(baselineRunId: string | null | undefined, candidateRunId: string): CaseFlips | null {
  const base = firstSamplePassOf(baselineRunId)
  const cand = firstSamplePassOf(candidateRunId)
  if (!base || !cand) return null
  const flips: CaseFlips = { compared: 0, fixed: [], broken: [], bothPassed: 0, bothFailed: 0 }
  for (const [taskId, after] of cand) {
    const before = base.get(taskId)
    if (before === undefined) continue
    flips.compared += 1
    if (before && after) flips.bothPassed += 1
    else if (!before && !after) flips.bothFailed += 1
    else if (!before && after) flips.fixed.push(taskId)
    else flips.broken.push(taskId)
  }
  return flips.compared > 0 ? flips : null
}

/**
 * 预测核对（2026-11-28 谷歌 SIM 吸收轮；SIM 附录 D.3 的 predicted／fixed／missed）：
 * 提交时锁定的预测，与基线、候选两份运行的逐题首样本结果核对，分三组互不重叠的题号。
 *   hit＝预计修好且真修好；missed＝预计修好、基线与候选都没通过；unexpected＝没预计到却修好了。
 * 预测里其余的题（两份运行没有都比到，或基线本来就能过）不算在任何一组，
 * 调用方用「预测题数 − hit − missed」得到这部分的题数，不并进「没修到」。
 * null=没有预测，或任一份运行取不到。
 */
export function predictionOutcomeOf(
  prediction: ProposalPrediction | null | undefined,
  baselineRunId: string | null | undefined,
  candidateRunId: string | null | undefined,
): PredictionOutcome | null {
  if (!prediction || prediction.taskIds.length === 0) return null
  const base = firstSamplePassOf(baselineRunId)
  const cand = firstSamplePassOf(candidateRunId)
  if (!base || !cand) return null
  const predicted = new Set(prediction.taskIds)
  const hit: string[] = []
  const missed: string[] = []
  const unexpected: string[] = []
  for (const [taskId, after] of cand) {
    const before = base.get(taskId)
    // 基线没跑过的题不比；基线本来就通过的题谈不上「修好」。
    if (before === undefined || before) continue
    if (after) (predicted.has(taskId) ? hit : unexpected).push(taskId)
    else if (predicted.has(taskId)) missed.push(taskId)
  }
  return { hit, missed, unexpected }
}

/**
 * 命令式验收器读数（W6，2026-11-05）。
 * 判据是结构性声明而不是 verifier 名字：任务声明了 `outcome.argv` 才算命令验收，
 * attempt 的 outcome 记录真实退出结果。没有声明或没有 attempt → null（不猜）。
 */
function commandChecksOf(run: ReturnType<typeof getRun>): { total: number; passed: number } | null {
  if (!run) return null
  const set = getSet(run.setId)
  if (!set) return null
  const commandTaskIds = new Set(
    set.tasks
      .filter((t) => Array.isArray(t.outcome?.argv) && (t.outcome?.argv?.length ?? 0) > 0)
      .map((t) => t.id),
  )
  if (commandTaskIds.size === 0) return null
  let total = 0
  let passed = 0
  for (const attempt of run.attempts) {
    if (attempt.sampleIdx !== 1) continue
    if (!commandTaskIds.has(attempt.taskId)) continue
    if (!attempt.outcome) continue
    total += 1
    if (attempt.outcome.ok) passed += 1
  }
  return total > 0 ? { total, passed } : null
}

/**
 * 历史回归：给定「回归样本库」的一次运行，统计首样本未通过的任务。
 * 任务在运行中缺席也计失败（回归要求全覆盖，不能用漏跑冒充通过）。
 */
export function readRegressionEvidence(runId: string): RegressionEvidence | null {
  const id = String(runId ?? '').trim()
  if (!id) return null
  const run = getRun(id)
  if (!run) return null
  // origin/mixed 是原事故复现或混合诊断，不能冒充候选的新鲜回归证据。
  if ((run.evidenceMode ?? 'explicit') !== 'explicit') return null
  const current = getSet(run.setId)
  if (!current) return null
  let set = current
  if (run.setRevision !== undefined) {
    const frozen = getSetRevision(run.setId, run.setRevision)
    if (!frozen) return null
    set = { ...current, revision: frozen.revision, contentHash: frozen.contentHash, tasks: frozen.tasks }
  }
  if (run.setHash && set.contentHash !== run.setHash) return null
  const failedTaskIds: string[] = []
  for (const task of set.tasks) {
    const first = run.attempts.find((att) => att.taskId === task.id && att.sampleIdx === 1)
    if (!first || !first.passed) failedTaskIds.push(task.id)
  }
  return {
    runId: run.id,
    suiteName: set.name,
    total: set.tasks.length,
    failed: failedTaskIds.length,
    failedTaskIds: failedTaskIds.slice(0, 50),
    passAt1: run.aggregates?.passAt1 ?? null,
  }
}

/** 把回归证据并入探测指标（覆盖式，重录可纠正更早的错误绑定）。 */
export function attachRegression(metrics: ProbeMetrics, regression: RegressionEvidence): ProbeMetrics {
  return { ...metrics, regression }
}
