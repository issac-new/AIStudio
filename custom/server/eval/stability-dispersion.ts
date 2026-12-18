// overlay[eval] 稳定性波动（2026-12-18 淘宝 AI 原生研发吸收 L052，M27）。
//
// 来源：《从辅助编码到 Agent 主导交付》§5.4 稳定性实验：同输入重复评测 5 轮，
// 用中位/P90/最大波动衡量判分抖动（多路聚合后波动收敛）。本仓已有
// stabilityRetest 的翻转率（outputStability），缺的是**幅度**读数——翻转率
// 只答「变没变」，答不了「差多少」。本模块是纯函数：分数=已检验断言命中 expect
// 的比例（0–1），每轮一个分数，偏差取相对中位数的绝对差。
//
// 边界：只做读数，不改判词、不设门禁、不猜数；空输入返回 null，不造 0 分。

export interface StabilityDispersion {
  /** 参与统计的轮数（首轮 + 实际完成的复测轮）。 */
  rounds: number
  /** 每轮分数（0–1，按轮次顺序）。 */
  scores: number[]
  /** 各轮分数中位数。 */
  median: number
  /** |score − median| 的中位数。 */
  medianAbsDeviation: number
  /** |score − median| 的 P90（最近秩）。 */
  p90AbsDeviation: number
  /** |score − median| 的最大值。 */
  maxAbsDeviation: number
}

/** 跨 attempt 的汇总读数：各 attempt 的最坏值（不跨任务混池，字段名直说 worst）。 */
export interface StabilityDispersionSummary {
  attempts: number
  worstMedianAbsDeviation: number
  worstP90AbsDeviation: number
  worstMaxAbsDeviation: number
}

function round4(n: number): number {
  return Math.round(n * 10_000) / 10_000
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}

/** 最近秩 P90（与 optadvice/leadtime.ts 的 p90 同口径）。 */
function p90(values: number[]): number {
  const s = [...values].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.ceil(s.length * 0.9) - 1)]
}

/**
 * 离散度：每轮分数 → 中位、中位绝对偏差、P90 绝对偏差、最大绝对偏差。
 * 非有限值剔除非空后为空即返回 null（不猜 0）。
 */
export function dispersionOf(input: number[]): StabilityDispersion | null {
  const scores = (Array.isArray(input) ? input : []).filter((x) => typeof x === 'number' && Number.isFinite(x))
  if (scores.length === 0) return null
  const med = median(scores)
  const deviations = scores.map((s) => Math.abs(s - med))
  return {
    rounds: scores.length,
    scores: scores.map(round4),
    median: round4(med),
    medianAbsDeviation: round4(median(deviations)),
    p90AbsDeviation: round4(p90(deviations)),
    maxAbsDeviation: round4(Math.max(...deviations)),
  }
}

/** 跨 attempt 汇总：取每个字段的最坏值；无读数返回 undefined。 */
export function summarizeDispersion(values: StabilityDispersion[]): StabilityDispersionSummary | undefined {
  const list = (values ?? []).filter((v) => v && Number.isFinite(v.maxAbsDeviation))
  if (list.length === 0) return undefined
  const worst = (pick: (v: StabilityDispersion) => number): number => Math.max(...list.map(pick))
  return {
    attempts: list.length,
    worstMedianAbsDeviation: round4(worst((v) => v.medianAbsDeviation)),
    worstP90AbsDeviation: round4(worst((v) => v.p90AbsDeviation)),
    worstMaxAbsDeviation: round4(worst((v) => v.maxAbsDeviation)),
  }
}
