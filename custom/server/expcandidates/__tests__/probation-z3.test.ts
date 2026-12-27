// L064 S2（规格 2026-12-27-formal-contract-receipt-absorption，S2 / 决策 D3）：
// 试用期晋级规则的 Z3 SMT-LIB 反证＋纯 TS 全域穷举对拍。
//
// 不变量（spec 决策 D3 原文口径）：样本充足前提下，判 promoted 蕴含处置非零成功
// （s1>0）且未达统计显著劣化（¬sig_regression）；刻意不主张「promoted 必须 p1>=p0」
// （原设计允许轻微非显著 p1<p0 转正）。先用旧规则跑同一反命题得 sat 反例并代回真实
// TS twoProportionZ 与旧分支逻辑复现（先见红），再证修复后规则 unsat（后见绿）。
//
// 运行纪律：z3 仅以子进程 `z3 -smt2 -in -t:8000` 调用；进程 error、signal 非空、非零
// 退出码、输出含 `(error` 或 `unknown` 一律判测试失败，绝不把 unknown 当通过。仅当
// 本机确实无任何 z3 二进制时在 it 内打印明确未执行原因并返回（不用 it.skip 静默整绿），
// 纯 TS 全域对拍独立 it 恒跑、不依赖外部二进制。
import { describe, it, expect } from 'vitest'
import { spawnSync, execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import {
  decideProbationOutcome, twoProportionZ, Z_ALPHA_ONE_SIDED_0_05,
  type ProbationOutcomeInput,
} from '../probation'

/** 修复前 settleDueProbation 样本充足分支原判定（修复前 probation.ts 原 150-170 行逻辑）。
 * 真实 z 值直接调 twoProportionZ，仅用于先见红复现与差分参考，绝不冒充修复后代码。 */
function legacyDecideSufficient(
  success: number, n1: number, baselineSuccess: number, n0: number,
): { verdict: 'promoted' | 'probation_regression'; z: number | null } {
  const p1 = success / n1
  const p0 = baselineSuccess / n0
  const z = twoProportionZ(success, n1, baselineSuccess, n0)
  if (z !== null && z <= -Z_ALPHA_ONE_SIDED_0_05 && p1 < p0) {
    return { verdict: 'probation_regression', z }
  }
  return { verdict: 'promoted', z }
}

/** z3 二进制探测顺序：AISTUDIO_Z3_BIN → which z3 / PATH → /opt/homebrew/bin/z3。 */
function findZ3Bin(): string | null {
  const envBin = process.env.AISTUDIO_Z3_BIN?.trim()
  if (envBin && existsSync(envBin)) return envBin
  try {
    const out = execFileSync('which', ['z3'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
      .trim()
      .split(/\r?\n/)[0]
      ?.trim()
    if (out && existsSync(out)) return out
  } catch { /* PATH 无 which 或无 z3，继续按 PATH 目录与 homebrew 路径查找 */ }
  for (const dir of (process.env.PATH ?? '').split(delimiter).filter(Boolean)) {
    const candidate = join(dir, 'z3')
    if (existsSync(candidate)) return candidate
  }
  const brewBin = '/opt/homebrew/bin/z3'
  if (existsSync(brewBin)) return brewBin
  return null
}

interface Z3RunResult {
  stdout: string
  satResults: Array<'sat' | 'unsat'>
}

/** 调 z3 子进程并做强校验：任何异常/超时/signal/非零退出/(error/unknown 均抛错使测试失败。 */
function runZ3(z3Bin: string, smtScript: string, expectedCheckSatCount: number): Z3RunResult {
  const res = spawnSync(z3Bin, ['-smt2', '-in', '-t:8000'], {
    input: smtScript,
    encoding: 'utf8',
    timeout: 20000,
    maxBuffer: 16 * 1024 * 1024,
  })
  if (res.error) {
    throw new Error(`z3 子进程错误/超时（判失败）：${res.error.message}`)
  }
  if (res.signal) {
    throw new Error(`z3 被信号终止（含超时强杀，判失败）：signal=${res.signal}`)
  }
  if (res.status !== 0) {
    throw new Error(`z3 退出码非 0：status=${res.status}\nstdout:\n${res.stdout}\nstderr:\n${res.stderr}`)
  }
  const stdout = res.stdout ?? ''
  const stderr = res.stderr ?? ''
  if (stdout.includes('(error') || stderr.includes('(error')) {
    throw new Error(`z3 输出含 (error（判失败）：\nstdout:\n${stdout}\nstderr:\n${stderr}`)
  }
  const lines = stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  if (lines.some((l) => l === 'unknown' || /\bunknown\b/.test(l))) {
    throw new Error(`z3 输出含 unknown（判测试失败，绝不视为通过）：\n${stdout}`)
  }
  const satResults = lines.filter((l): l is 'sat' | 'unsat' => l === 'sat' || l === 'unsat')
  if (satResults.length !== expectedCheckSatCount) {
    throw new Error(
      `z3 check-sat 结果行数（${satResults.length}）与预期（${expectedCheckSatCount}）不符，原始 stdout：\n${stdout}`,
    )
  }
  return { stdout, satResults }
}

/** 从单次 (get-value (s1 n1 x0 n0)) 输出解析四个整数变量绑定。 */
function extractModelInts(out: string): { s1: number; n1: number; x0: number; n0: number } {
  const readVar = (name: string): number => {
    const m = out.match(new RegExp(`\\(${name}\\s+(-?\\d+)\\)`))
    if (!m) throw new Error(`z3 模型中未找到整数变量 ${name}，原始输出：\n${out}`)
    const v = Number(m[1])
    if (!Number.isSafeInteger(v)) throw new Error(`z3 模型 ${name} 不是安全整数：${m[1]}`)
    return v
  }
  return { s1: readVar('s1'), n1: readVar('n1'), x0: readVar('x0'), n0: readVar('n0') }
}

// Z 临界值平方的有理数精确分数：1.6449 = 16449/10000 → Z² = 270569601/100000000（精确有限小数）。
// 直接由 TS 常量 Z_ALPHA_ONE_SIDED_0_05 派生，避免手抄有效数字或写无限循环小数。
const Z_SCALE = 10000n
const Z_NUM = BigInt(Math.round(Z_ALPHA_ONE_SIDED_0_05 * 10000))
const Z_SQ_SMT = `(/ ${Z_NUM * Z_NUM} ${Z_SCALE * Z_SCALE})`

/** 共享 SMT-LIB 模型：Int 表示计数/成功数，Real 表示比例；minSamples 常量取 5。 */
function smtPrelude(): string {
  return [
    '(set-logic QF_NIRA)',
    '; 显著劣化：p1<p0 且合并比例非退化（0<pooled<1）且平方 z 条件 ((p0-p1)^2)/se^2 >= Z^2。',
    '; 因 se>0 且 Z>0，在 p1<p0 下该式与 z=(p1-p0)/se <= -Z 严格等价（正数平方保序）。',
    '(define-fun sig_regression ((s1 Int) (n1 Int) (x0 Int) (n0 Int)) Bool',
    '  (let ((p1 (/ (to_real s1) (to_real n1)))',
    '        (p0 (/ (to_real x0) (to_real n0)))',
    '        (pooled (/ (to_real (+ s1 x0)) (to_real (+ n1 n0)))))',
    '    (and (< p1 p0)',
    '         (> pooled 0)',
    '         (< pooled 1)',
    '         (>= (/ (* (- p0 p1) (- p0 p1))',
    '                (* (* pooled (- 1 pooled))',
    '                   (+ (/ (to_real 1) (to_real n1)) (/ (to_real 1) (to_real n0)))))',
    `             ${Z_SQ_SMT}))))`,
    '; 修复后样本充足规则：处置非零成功且未达显著劣化才 promoted',
    '(define-fun is_promoted_fixed ((s1 Int) (n1 Int) (x0 Int) (n0 Int)) Bool',
    '  (and (> s1 0) (not (sig_regression s1 n1 x0 n0))))',
    '; 旧样本充足规则（修复前代码）：z=null（全败/全成）或未显著时均落 else 判 promoted',
    '(define-fun is_promoted_buggy ((s1 Int) (n1 Int) (x0 Int) (n0 Int)) Bool',
    '  (not (sig_regression s1 n1 x0 n0)))',
    '(declare-const s1 Int)',
    '(declare-const n1 Int)',
    '(declare-const x0 Int)',
    '(declare-const n0 Int)',
    '; 样本充足域（minSamples=5）与计数范围约束',
    '(assert (and (>= n1 5) (>= n0 5) (>= s1 0) (<= s1 n1) (>= x0 0) (<= x0 n0)))',
    '',
  ].join('\n')
}

/** 固定种子 PRNG（mulberry32），让差分抽样可重放。 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6D2B79F5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function sufficientInput(
  s1: number, n1: number, x0: number, n0: number, minSamples = 5,
): ProbationOutcomeInput {
  return { success: s1, n1, baselineSuccess: x0, n0, hasBaseline: true, minSamples, extended: false }
}

describe('L064 S2：试用期晋级规则 Z3 反证与全域对拍（minSamples=5 对齐 SMT 常量）', () => {
  it('纯 TS 全域对拍：n1,n0∈[5,20] 全组合穷举（不依赖 z3，任何机器恒跑）', () => {
    let total = 0
    let fixedPromotedCount = 0
    let legacyPromotedCount = 0
    let legacyZeroSuccessPromotedCount = 0
    let legacyAllFailPromotedCount = 0
    let newlyBlockedCount = 0
    const violations: string[] = []
    const note = (msg: string) => { if (violations.length < 20) violations.push(msg) }

    for (let n1 = 5; n1 <= 20; n1 += 1) {
      for (let n0 = 5; n0 <= 20; n0 += 1) {
        for (let s1 = 0; s1 <= n1; s1 += 1) {
          for (let x0 = 0; x0 <= n0; x0 += 1) {
            total += 1
            const fixed = decideProbationOutcome(sufficientInput(s1, n1, x0, n0))
            const fixedAfterExtend = decideProbationOutcome({ ...sufficientInput(s1, n1, x0, n0), extended: true })
            const legacy = legacyDecideSufficient(s1, n1, x0, n0)
            const legacyPromoted = legacy.verdict === 'promoted'
            const fixedPromoted = fixed.verdict === 'promoted'
            const p1 = s1 / n1
            const p0 = x0 / n0

            if (legacyPromoted) legacyPromotedCount += 1
            if (fixedPromoted) fixedPromotedCount += 1
            if (legacyPromoted && s1 === 0) legacyZeroSuccessPromotedCount += 1
            if (legacyPromoted && s1 === 0 && x0 === 0) legacyAllFailPromotedCount += 1
            if (legacyPromoted && !fixedPromoted) newlyBlockedCount += 1

            // 1) 修复后 promoted 绝不零成功，且绝不显著劣化；若 p1<p0 则必有 z > -Z（非显著）
            if (fixedPromoted) {
              if (s1 === 0) note(`零成功被判 promoted：${s1}/${n1} vs ${x0}/${n0}`)
              if (legacy.z !== null && legacy.z <= -Z_ALPHA_ONE_SIDED_0_05 && p1 < p0) {
                note(`显著劣化被判 promoted：${s1}/${n1} vs ${x0}/${n0} z=${legacy.z}`)
              }
              if (p1 < p0 && !(legacy.z !== null && legacy.z > -Z_ALPHA_ONE_SIDED_0_05)) {
                note(`promoted 且 p1<p0 时未满足 z > -Z：${s1}/${n1} vs ${x0}/${n0} z=${legacy.z}`)
              }
              if (fixed.status !== 'approved' || fixed.settled !== true) {
                note(`promoted 的 status/settled 异常：${s1}/${n1} vs ${x0}/${n0} -> ${JSON.stringify(fixed)}`)
              }
            }
            // 2) 充足样本下新旧规则 promoted 差异的精确刻画：新 promoted ⟺ 旧 promoted 且 s1>0
            //    （保证旧规则误转正的全败与 0/5 对 1/5 全部被拦，且不额外误伤非零成功转正）
            if (fixedPromoted !== (legacyPromoted && s1 > 0)) {
              note(`新旧 promoted 差异偏离契约：${s1}/${n1} vs ${x0}/${n0} fixed=${fixed.verdict} legacy=${legacy.verdict}`)
            }
            // 3) 零成功充足样本分流细节：全败 effect_unknown/probation，基线有成 probation_regression/retired
            if (s1 === 0) {
              if (x0 === 0 && (fixed.verdict !== 'effect_unknown' || fixed.status !== 'probation' || !fixed.settled)) {
                note(`全败未按 effect_unknown 挂人工：${s1}/${n1} vs ${x0}/${n0} -> ${JSON.stringify(fixed)}`)
              }
              if (x0 > 0 && (fixed.verdict !== 'probation_regression' || fixed.status !== 'retired' || !fixed.settled)) {
                note(`零成功基线有成未退役：${s1}/${n1} vs ${x0}/${n0} -> ${JSON.stringify(fixed)}`)
              }
            }
            // 4) 非零成功分支完全保持旧语义；样本充足时是否已延长过窗口不影响结果
            if (s1 > 0 && fixed.verdict !== legacy.verdict) {
              note(`非零成功分支偏离旧语义：${s1}/${n1} vs ${x0}/${n0} fixed=${fixed.verdict} legacy=${legacy.verdict}`)
            }
            if (fixedAfterExtend.verdict !== fixed.verdict || fixedAfterExtend.status !== fixed.status) {
              note(`充足样本受 extended 参数影响：${s1}/${n1} vs ${x0}/${n0}`)
            }
          }
        }
      }
    }

    expect(violations).toEqual([])
    expect(total).toBe(46656)
    // 反证旧规则确有零成功误转正（含全败），且新规则全部消除
    expect(legacyZeroSuccessPromotedCount).toBeGreaterThan(0)
    expect(legacyAllFailPromotedCount).toBeGreaterThan(0)
    expect(newlyBlockedCount).toBe(legacyZeroSuccessPromotedCount)
    expect(legacyPromotedCount - fixedPromotedCount).toBe(legacyZeroSuccessPromotedCount)

    console.info(`[probation-z3] 纯 TS 全域对拍：总组合=${total}（期望 46656），旧规则 promoted=${legacyPromotedCount}，新规则 promoted=${fixedPromotedCount}，旧规则误转正零成功组合=${legacyZeroSuccessPromotedCount}（其中全败 0/n vs 0/n=${legacyAllFailPromotedCount}）全部被新规则拦下，新增拦截数=${newlyBlockedCount}，非零成功判定变化=0`)
  })

  it('Z3 SMT-LIB：修复后规则不变量 unsat、旧规则 sat 反例代回真实 TS 复现、模型—代码差分 100% 一致', () => {
    const z3Bin = findZ3Bin()
    if (!z3Bin) {
      const reason = '[probation-z3] 本机未找到 z3 二进制，SMT 求解断言未执行（纯 TS 全域对拍仍全跑）'
      console.warn(reason)
      return
    }

    const prelude = smtPrelude()

    // ① 主反证：修复后「promoted 且（零成功 或 显著劣化）」必须 unsat；旧规则同式必须 sat 并取模型
    const proofScript = [
      prelude.trim(),
      '(push)',
      '(assert (is_promoted_fixed s1 n1 x0 n0))',
      '(assert (or (= s1 0) (sig_regression s1 n1 x0 n0)))',
      '(check-sat)',
      '(pop)',
      '(push)',
      '(assert (is_promoted_buggy s1 n1 x0 n0))',
      '(assert (or (= s1 0) (sig_regression s1 n1 x0 n0)))',
      '(check-sat)',
      '(get-value (s1 n1 x0 n0))',
      '(pop)',
      '',
    ].join('\n')
    const proofRun = runZ3(z3Bin, proofScript, 2)
    expect(proofRun.satResults[0]).toBe('unsat') // 修复后规则：不变量成立
    expect(proofRun.satResults[1]).toBe('sat') // 旧规则：先见红，反命题可满足
    const generalCounter = extractModelInts(proofRun.stdout)

    // ② 两类典型零成功旧规则反例分别求解（全败 s1=0,x0=0 与 零成功基线有成 s1=0,x0>0）
    const allFailRun = runZ3(z3Bin, [
      prelude.trim(),
      '(push)',
      '(assert (and (is_promoted_buggy s1 n1 x0 n0) (= s1 0) (= x0 0)))',
      '(check-sat)',
      '(get-value (s1 n1 x0 n0))',
      '(pop)',
      '',
    ].join('\n'), 1)
    expect(allFailRun.satResults).toEqual(['sat'])
    const allFailCounter = extractModelInts(allFailRun.stdout)

    const zeroVsPosRun = runZ3(z3Bin, [
      prelude.trim(),
      '(push)',
      '(assert (and (is_promoted_buggy s1 n1 x0 n0) (= s1 0) (> x0 0)))',
      '(check-sat)',
      '(get-value (s1 n1 x0 n0))',
      '(pop)',
      '',
    ].join('\n'), 1)
    expect(zeroVsPosRun.satResults).toEqual(['sat'])
    const zeroVsPosCounter = extractModelInts(zeroVsPosRun.stdout)

    // 求解器反例代回真实 TS（twoProportionZ＋旧分支＋修复后 decideProbationOutcome）三态闭环复现
    const reproduce = (
      m: { s1: number; n1: number; x0: number; n0: number },
      expectFixedVerdict?: 'effect_unknown' | 'probation_regression',
    ) => {
      expect(m.n1).toBeGreaterThanOrEqual(5)
      expect(m.n0).toBeGreaterThanOrEqual(5)
      expect(m.s1).toBeGreaterThanOrEqual(0)
      expect(m.s1).toBeLessThanOrEqual(m.n1)
      expect(m.x0).toBeGreaterThanOrEqual(0)
      expect(m.x0).toBeLessThanOrEqual(m.n0)
      const legacy = legacyDecideSufficient(m.s1, m.n1, m.x0, m.n0)
      expect(legacy.verdict).toBe('promoted') // 真实 TS 旧规则确判 promoted
      const z = twoProportionZ(m.s1, m.n1, m.x0, m.n0)
      expect(z).toBe(legacy.z)
      const isZSig = z !== null && z <= -Z_ALPHA_ONE_SIDED_0_05 && (m.s1 / m.n1) < (m.x0 / m.n0)
      expect(m.s1 === 0 || isZSig).toBe(true) // 真实 TS 下确属「零成功或显著劣化」
      const fixed = decideProbationOutcome(sufficientInput(m.s1, m.n1, m.x0, m.n0))
      expect(fixed.verdict).not.toBe('promoted') // 修复后真实 TS 不再 promoted
      expect(fixed.status).not.toBe('approved')
      if (expectFixedVerdict) expect(fixed.verdict).toBe(expectFixedVerdict)
      return {
        counterexample: m,
        legacyZ: legacy.z,
        legacyVerdict: legacy.verdict,
        fixedVerdict: fixed.verdict,
        fixedStatus: fixed.status,
      }
    }

    const generalRepro = reproduce(generalCounter)
    const allFailRepro = reproduce(allFailCounter, 'effect_unknown')
    const zeroVsPosRepro = reproduce(zeroVsPosCounter, 'probation_regression')
    // 显式锚定 0/5 vs 1/5 经典案例（z≈-1.054，旧规则 promote、新规则 retire）
    const classicRepro = reproduce({ s1: 0, n1: 5, x0: 1, n0: 5 }, 'probation_regression')

    // ③ 模型—代码一致性对拍：12 组定点边界 + 28 组固定种子抽样（避开 z 临界 1e-6 邻域防浮点/有理数舍入差异）
    const fixedTuples: Array<[number, number, number, number]> = [
      [0, 5, 0, 5], [0, 5, 1, 5], [0, 5, 5, 5], [5, 5, 5, 5], [5, 5, 0, 5],
      [1, 6, 5, 6], [4, 5, 5, 5], [5, 6, 5, 6], [3, 5, 3, 5], [0, 20, 1, 20],
      [0, 5, 0, 20], [2, 20, 20, 20],
    ]
    const rand = mulberry32(0x5A17)
    const randInt = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1))
    const tuples: Array<[number, number, number, number]> = [...fixedTuples]
    while (tuples.length < 40) {
      const n1 = randInt(5, 20)
      const n0 = randInt(5, 20)
      const s1 = randInt(0, n1)
      const x0 = randInt(0, n0)
      const z = twoProportionZ(s1, n1, x0, n0)
      if (z !== null && Math.abs(z + Z_ALPHA_ONE_SIDED_0_05) < 1e-6) continue
      tuples.push([s1, n1, x0, n0])
    }

    const diffScriptLines = [prelude.trim()]
    for (const [s1, n1, x0, n0] of tuples) {
      diffScriptLines.push('(push)')
      diffScriptLines.push(`(assert (is_promoted_fixed ${s1} ${n1} ${x0} ${n0}))`)
      diffScriptLines.push('(check-sat)')
      diffScriptLines.push('(pop)')
    }
    diffScriptLines.push('')
    const diffRun = runZ3(z3Bin, diffScriptLines.join('\n'), tuples.length)
    const mismatches: string[] = []
    let agreedCount = 0
    tuples.forEach(([s1, n1, x0, n0], i) => {
      const smtPromoted = diffRun.satResults[i] === 'sat'
      const tsPromoted = decideProbationOutcome(sufficientInput(s1, n1, x0, n0, 5)).verdict === 'promoted'
      if (smtPromoted !== tsPromoted) {
        mismatches.push(`(${s1},${n1},${x0},${n0}) SMT promoted=${smtPromoted} 但 TS promoted=${tsPromoted}`)
      } else {
        agreedCount += 1
      }
    })
    expect(mismatches).toEqual([])
    expect(agreedCount).toBe(tuples.length)
    expect(tuples.length).toBeGreaterThanOrEqual(30)

    // 补充校验 minSamples=1 / 3 时纯函数规则逻辑一致（SMT 常量 5 仅建模样本充足域）
    for (const minSamples of [1, 3]) {
      expect(decideProbationOutcome(sufficientInput(0, minSamples, 0, minSamples, minSamples)).verdict).toBe('effect_unknown')
      expect(decideProbationOutcome(sufficientInput(0, minSamples, 1, minSamples, minSamples)).verdict).toBe('probation_regression')
      expect(decideProbationOutcome(sufficientInput(minSamples, minSamples, minSamples, minSamples, minSamples)).verdict).toBe('promoted')
    }

    console.info('[probation-z3] Z3 反证原始结果摘要：', JSON.stringify({
      z3Bin,
      zSqSmt: Z_SQ_SMT,
      fixedRuleInvariantCheckSat: proofRun.satResults[0],
      buggyRuleSameAssertionCheckSat: proofRun.satResults[1],
      fixedRawStdoutExcerpt: proofRun.stdout.trim(),
      generalCounterexampleRepro: generalRepro,
      allFailCounterexampleRepro: allFailRepro,
      zeroVsPositiveCounterexampleRepro: zeroVsPosRepro,
      classic0of5Vs1of5Repro: classicRepro,
      differentialSamples: tuples.length,
      differentialAgreed: agreedCount,
      smtErrorTokenPresent: proofRun.stdout.includes('(error') || proofRun.stdout.includes('unknown'),
    }))
  }, 60000)
})
