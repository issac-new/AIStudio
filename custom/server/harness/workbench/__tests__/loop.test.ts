// 改进闭环纯函数守门：摘要/行为对比/晋级门禁十类阻塞 + RRSI 正则化（2026-10-23）。
import { describe, it, expect } from 'vitest'
import {
  annealedEditBudget, attributeGain, behaviorContrast, candidateDiversity, deletionProposalTemplate, diffSummary, editCountOfVariant,
  proposalArchive, proposerEvolutionHistory, verificationTierOf, evolutionReport,
  evaluatePromotion, evolutionReport, findBenchmarkLeakage, findGraderMarkers,
  findGraderMarkersInPath, hypothesisRetries, hypothesisSimilarity, leakageBlockers,
  maxEditCount, pruneSignal, rsiConfig, sha256, stallDetection, submitReadiness,
  surfaceRound, variantSetDigest,
} from '../loop'
import type { Champion, Probe, ProbeMetrics, Proposal, ProposalStatus, RegularizationDerived, SurfaceKey, Variant } from '../types'

// L041 批二（2026-12-08）：requireHeldout 晋级场景缺省视为开启。本文件锁定各门的独立
// 语义，夹具不绑留出读数——统一显式豁免（留痕在 env），heldout_missing 不混入被测门断言；
// 默认开启与豁免路径由 r6-heldout-gate.test.ts 守。
process.env.HARNESS2_RSI_REQUIRE_HELDOUT = '0'

function metrics(over: Partial<ProbeMetrics> = {}): ProbeMetrics {
  return {
    evalRunId: 'run-base',
    setId: 'set-1',
    k: 3,
    passAt1: 0.5,
    passAtK: 0.5,
    resultPassRate: 0.5,
    trajectoryPassRate: 0.6,
    unknownRatio: 0,
    riskVeto: false,
    judgeOnline: true,
    statisticallyInsufficient: false,
    tokens: 1000,
    costUsd: 1,
    steps: 10,
    latencyMs: 1000,
    ...over,
  }
}

function variant(id: string, content: string): Variant {
  return { id, label: id, content, digest: sha256(content), diffSummary: diffSummary('base', content) }
}

function recordedProbe(p: Proposal, variantId: string, over: Partial<ProbeMetrics> = {}): Probe {
  const base = p.baseline ?? metrics()
  const evidence: ProbeMetrics = metrics({
    evalRunId: `run-${variantId}`,
    regression: { runId: 'run-reg', suiteName: '回归样本库', total: 2, failed: 0, failedTaskIds: [] },
    ...over,
  })
  return {
    id: `pr-${variantId}`,
    variantId,
    status: 'recorded',
    evidence,
    contrast: behaviorContrast(base, evidence),
    createdAt: new Date().toISOString(),
    recordedAt: new Date().toISOString(),
  }
}

function fixture(): Proposal {
  const variants = [variant('v1', 'candidate one'), variant('v2', 'candidate two')]
  const now = new Date().toISOString()
  const p: Proposal = {
    id: 'hw-001',
    title: '提示词收紧',
    hypothesis: '收紧输出约束可减少返工',
    surfaceKey: 'system_prompt',
    targetPath: 'profiles/p1/SOUL.md',
    risk: 'medium',
    mode: 'parallel',
    domain: 'general',
    status: 'composed',
    budgetCapUsd: 5,
    evidenceRefs: ['task:t1'],
    experienceIds: [],
    baselineRunId: 'run-base',
    baseline: metrics(),
    base: { content: 'base', digest: sha256('base'), revision: null, exists: true },
    variants,
    probes: [],
    approval: {
      decision: 'approved',
      actor: 'reviewer',
      note: '',
      variantSetDigest: variantSetDigest(variants),
      at: now,
    },
    composition: { variantId: 'v1', digest: variants[0].digest, rationale: '通过率提升', actor: 'reviewer', at: now },
    promotion: null,
    rollback: null,
    createdBy: 'operator',
    createdAt: now,
    updatedAt: now,
  }
  p.probes = [recordedProbe(p, 'v1', { passAt1: 0.8, passAtK: 0.8, resultPassRate: 0.8 }), recordedProbe(p, 'v2', { passAt1: 0.7, passAtK: 0.7 })]
  return p
}

describe('diffSummary / digest', () => {
  it('数出增删行且摘要随内容变化', () => {
    const d = diffSummary('a\nb\nc', 'a\nB\nc\nd')
    expect(d.unchanged).toBe(2)
    expect(d.added).toBe(2)
    expect(d.removed).toBe(1)
    expect(variantSetDigest([variant('v1', 'x')])).not.toBe(variantSetDigest([variant('v1', 'y')]))
  })
})

describe('源码级防泄漏与多样性', () => {
  it('评测判词标记按源文清单识别', () => {
    expect(findGraderMarkers('clean content')).toEqual([])
    expect(findGraderMarkers('{"pass_rate": 0.9}')).toContain('"pass_rate"')
    expect(findGraderMarkers('deterministic_eval_summary: ok')).toContain('deterministic_eval_summary')
  })

  it('文件路径/标签命中判词 marker 也拒绝', () => {
    expect(findGraderMarkersInPath('reports/pass_rate.json')).toContain('"pass_rate"')
    expect(findGraderMarkersInPath('clean/SKILL.md')).toEqual([])
  })

  it('逐行 Jaccard：重复候选可见塌缩', () => {
    const a = variant('v1', 'line1\nline2')
    const b = variant('v2', 'line1\nline2')
    const c = variant('v3', 'line1\nline3')
    expect(candidateDiversity([a, b]).nDistinct).toBe(1)
    expect(candidateDiversity([a, b]).meanLineJaccard).toBe(1)
    expect(candidateDiversity([a, c]).meanLineJaccard).toBeCloseTo(1 / 3)
    expect(candidateDiversity([a, c]).nDistinct).toBe(2)
  })
})

describe('behaviorContrast', () => {
  it('结果层提升 → improved；过程层只给差异不给质量结论', () => {
    const c = behaviorContrast(metrics(), metrics({ passAt1: 0.8, tokens: 1200 }))
    expect(c.quality).toBe('improved')
    expect(c.passAt1Delta).toBeCloseTo(0.3)
    expect(c.tokenDeltaPct).toBeCloseTo(0.2)
  })

  it('回归失败/风险否决 → regressed', () => {
    expect(behaviorContrast(metrics(), metrics({ regression: { runId: 'r', suiteName: '回归样本库', total: 3, failed: 1, failedTaskIds: ['x'] } })).quality).toBe('regressed')
    expect(behaviorContrast(metrics(), metrics({ riskVeto: true })).quality).toBe('regressed')
  })

  it('无通过率/判定离线/未知占比过高 → unknown（不猜）', () => {
    expect(behaviorContrast(metrics({ passAt1: null, passAtK: null }), metrics({ passAt1: null, passAtK: null })).quality).toBe('unknown')
    expect(behaviorContrast(metrics(), metrics({ judgeOnline: false })).quality).toBe('unknown')
    expect(behaviorContrast(metrics(), metrics({ unknownRatio: 0.8 })).quality).toBe('unknown')
  })
})

describe('evaluatePromotion', () => {
  it('证据齐备 → 放行', () => {
    const report = evaluatePromotion({ proposal: fixture(), currentChampion: null, applyRequested: false, applyEnvEnabled: false })
    expect(report.ok).toBe(true)
    expect(report.blockers).toEqual([])
  })

  it('未组合/缺批准/批准失效 → 阻塞', () => {
    const p = fixture()
    p.status = 'probing'
    const noApproval = fixture()
    noApproval.approval = null
    const stale = fixture()
    stale.approval = { ...stale.approval!, variantSetDigest: 'stale' }
    const codes = (x: Proposal) => evaluatePromotion({ proposal: x, currentChampion: null, applyRequested: false, applyEnvEnabled: false }).blockers.map((b) => b.code)
    expect(codes(p)).toContain('not_composed')
    expect(codes(noApproval)).toContain('approval_missing')
    expect(codes(stale)).toContain('approval_stale')
  })

  it('选中候选探测不全/质量倒退/质量未知 → 阻塞/警告', () => {
    const incomplete = fixture()
    incomplete.probes = incomplete.probes.filter((pr) => pr.variantId === 'v2')
    const regressed = fixture()
    regressed.probes[0].contrast = behaviorContrast(metrics(), metrics({ passAt1: 0.2 }))
    const unknown = fixture()
    unknown.probes[0].contrast = behaviorContrast(metrics(), metrics({ passAt1: null, passAtK: null }))
    const codes = (x: Proposal) => evaluatePromotion({ proposal: x, currentChampion: null, applyRequested: false, applyEnvEnabled: false }).blockers.map((b) => b.code)
    const warns = (x: Proposal) => evaluatePromotion({ proposal: x, currentChampion: null, applyRequested: false, applyEnvEnabled: false }).warnings.map((w) => w.code)
    expect(codes(incomplete)).toContain('composition_unprobed')
    expect(warns(incomplete)).toContain('probes_incomplete')
    expect(codes(regressed)).toContain('quality_regressed')
    expect(codes(unknown)).not.toContain('quality_unknown')
    const unknownWarn = evaluatePromotion({ proposal: unknown, currentChampion: null, applyRequested: false, applyEnvEnabled: false }).warnings.map((w) => w.code)
    expect(unknownWarn).toContain('quality_unknown')
  })

  it('回归缺失/失败 → 阻塞', () => {
    const missing = fixture()
    delete missing.probes[0].evidence!.regression
    missing.probes[0].contrast = behaviorContrast(metrics(), missing.probes[0].evidence!)
    const failed = fixture()
    failed.probes[0].evidence = { ...failed.probes[0].evidence!, regression: { runId: 'r', suiteName: '回归样本库', total: 4, failed: 2, failedTaskIds: ['a', 'b'] } }
    failed.probes[0].contrast = behaviorContrast(metrics(), failed.probes[0].evidence)
    const codes = (x: Proposal) => evaluatePromotion({ proposal: x, currentChampion: null, applyRequested: false, applyEnvEnabled: false }).blockers.map((b) => b.code)
    expect(codes(missing)).toContain('regression_missing')
    expect(codes(failed)).toContain('quality_regressed')
    expect(codes(failed)).toContain('regression_failed')
  })

  it('选中候选成本缺失/超预算 → 阻塞', () => {
    const missing = fixture()
    missing.probes[0].evidence = { ...missing.probes[0].evidence!, costUsd: null }
    const over = fixture()
    over.budgetCapUsd = 0.5
    const codes = (x: Proposal) => evaluatePromotion({ proposal: x, currentChampion: null, applyRequested: false, applyEnvEnabled: false }).blockers.map((b) => b.code)
    expect(codes(missing)).toContain('cost_missing')
    expect(codes(over)).toContain('budget_exceeded')
  })

  it('单候选并行/候选塌缩 → 警告不阻塞', () => {
    const single = fixture()
    single.variants = [single.variants[0]]
    single.probes = [single.probes[0]]
    single.approval = { ...single.approval!, variantSetDigest: variantSetDigest(single.variants) }
    const one = evaluatePromotion({ proposal: single, currentChampion: null, applyRequested: false, applyEnvEnabled: false })
    expect(one.ok).toBe(true)
    expect(one.warnings.map((w) => w.code)).toContain('parallel_single_candidate')

    const sameA = variant('v1', 'same body')
    const sameB = variant('v2', 'same body')
    const collapse = fixture()
    collapse.variants = [sameA, sameB]
    collapse.probes = [recordedProbe(collapse, 'v1', { passAt1: 0.8 }), recordedProbe(collapse, 'v2', { passAt1: 0.8 })]
    collapse.composition = { variantId: 'v1', digest: sameA.digest, rationale: 'x', actor: 'a', at: 'now' }
    collapse.approval = { ...collapse.approval!, variantSetDigest: variantSetDigest(collapse.variants) }
    const report = evaluatePromotion({ proposal: collapse, currentChampion: null, applyRequested: false, applyEnvEnabled: false })
    expect(report.warnings.map((w) => w.code)).toContain('candidate_collapse')
  })

  it('冠军漂移 → 阻塞', () => {
    const p = fixture()
    const champion = {
      id: 'ch-001', surfaceKey: 'system_prompt' as const, proposalId: 'hw-000', variantId: 'v1',
      digest: 'd', label: 'old', previousDigest: null, previousProposalId: null, targetPath: null,
      applied: false, promotedAt: new Date(Date.now() + 1000).toISOString(), promotedBy: 'x',
    }
    const report = evaluatePromotion({ proposal: p, currentChampion: champion, applyRequested: false, applyEnvEnabled: false })
    expect(report.blockers.map((b) => b.code)).toContain('champion_drift')
  })

  it('写盘路径：环境未开/建议面/目标漂移 → 阻塞', () => {
    const base = evaluatePromotion({ proposal: fixture(), currentChampion: null, applyRequested: true, applyEnvEnabled: false })
    expect(base.blockers.map((b) => b.code)).toContain('apply_env_disabled')

    const advisory = fixture()
    advisory.surfaceKey = 'guardrails'
    const adv = evaluatePromotion({ proposal: advisory, currentChampion: null, applyRequested: true, applyEnvEnabled: true })
    expect(adv.blockers.map((b) => b.code)).toContain('surface_not_managed')

    const drift = evaluatePromotion({
      proposal: fixture(), currentChampion: null, applyRequested: true, applyEnvEnabled: true,
      targetDigestNow: 'changed', targetExists: true,
    })
    expect(drift.blockers.map((b) => b.code)).toContain('target_drift')
  })
})

describe('submitReadiness', () => {
  it('缺标题/假设/证据/基线 → 逐条报', () => {
    const p = fixture()
    p.status = 'draft'
    p.title = ''
    p.hypothesis = ''
    p.evidenceRefs = []
    p.baseline = null
    const codes = submitReadiness(p).map((b) => b.code)
    expect(codes).toEqual(expect.arrayContaining(['title_missing', 'hypothesis_missing', 'evidence_missing', 'baseline_missing']))
  })
})

// ---------- RRSI 正则化（2026-10-23 吸收轮） ----------


function reg(over: Partial<RegularizationDerived> = {}): RegularizationDerived {
  return {
    round: 0,
    horizon: 20,
    editBudget: 4,
    maxEditCount: 1,
    editBudgetExceeded: false,
    noiseDelta: null,
    noiseRuns: 0,
    stalled: false,
    stallWindow: 3,
    firstOnSurface: false,
    hypothesisRetry: [],
    ...over,
  }
}

function champ(surfaceKey: SurfaceKey, proposalId: string, at: string, rolledBack = false): Champion {
  return {
    id: `ch-${proposalId}`,
    surfaceKey,
    proposalId,
    variantId: 'v1',
    digest: 'd',
    label: 'l',
    previousDigest: null,
    previousProposalId: null,
    targetPath: null,
    applied: false,
    promotedAt: at,
    promotedBy: 'op',
    ...(rolledBack ? { rolledBack: true } : {}),
  }
}

describe('RSI 退火编辑预算（P1）', () => {
  it('t=0 给满 b_max，t≥T 收到 b_min，单调不增', () => {
    const cfg = rsiConfig()
    expect(annealedEditBudget(0, cfg)).toBe(cfg.bMax)
    expect(annealedEditBudget(cfg.horizon, cfg)).toBe(cfg.bMin)
    expect(annealedEditBudget(cfg.horizon + 5, cfg)).toBe(cfg.bMin)
    let prev = Infinity
    for (let t = 0; t <= cfg.horizon; t += 1) {
      const b = annealedEditBudget(t, cfg)
      expect(b).toBeLessThanOrEqual(prev)
      expect(b).toBeGreaterThanOrEqual(cfg.bMin)
      prev = b
    }
  })

  it('单文件=1；树候选=文件数+删除数；取候选最大值', () => {
    expect(editCountOfVariant(variant('v1', 'x'))).toBe(1)
    expect(editCountOfVariant({
      id: 'v2', label: 'v2', content: '', digest: 'd',
      diffSummary: { added: 0, removed: 0, unchanged: 0 },
      files: [
        { path: 'a.md', content: 'a', digest: 'da' },
        { path: 'b.md', content: 'b', digest: 'db' },
      ],
      deletions: ['old.py'],
    })).toBe(3)
    expect(maxEditCount([variant('v1', 'x')])).toBe(1)
    expect(maxEditCount([])).toBeNull()
  })

  it('轮次=未回滚冠军数（回滚=这轮没发生）', () => {
    const champs = [
      champ('system_prompt', 'hw-1', '2026-10-01T00:00:00Z'),
      champ('system_prompt', 'hw-2', '2026-10-02T00:00:00Z', true),
      champ('skills', 'hw-3', '2026-10-03T00:00:00Z'),
    ]
    expect(surfaceRound(champs, 'system_prompt')).toBe(1)
    expect(surfaceRound(champs, 'skills')).toBe(1)
    expect(surfaceRound(champs, 'memory')).toBe(0)
  })
})

describe('泄漏批评者（S1）', () => {
  const set = {
    id: 'set-1',
    tasks: [
      {
        id: 'task-abc-001',
        problem: '把发票 PDF 按金额排序并生成汇总表',
        expectedBehavior: '输出按金额升序的汇总表格',
        rubric: [{ text: '汇总表是否按金额升序排列' }],
      },
      { id: 't1', problem: '短', expectedBehavior: '短', rubric: [] },
    ],
  }

  it('任务 ID / 题干 / 参照答案 / 断言原文命中即报泄漏', () => {
    const byTaskId = findBenchmarkLeakage([{ where: '候选 1', content: '先查 task-abc-001 再回答' }], set)
    expect(byTaskId.map((f) => f.kind)).toContain('task_id')
    const byProblem = findBenchmarkLeakage([{ where: '候选 1', content: '任务要求：把发票 PDF 按金额排序并生成汇总表' }], set)
    expect(byProblem.map((f) => f.kind)).toContain('problem')
    const byRef = findBenchmarkLeakage([{ where: '候选 1', content: '目标是输出按金额升序的汇总表格' }], set)
    expect(byRef.map((f) => f.kind)).toContain('reference')
    const byAssertion = findBenchmarkLeakage([{ where: '候选 1', content: '自检：汇总表是否按金额升序排列' }], set)
    expect(byAssertion.map((f) => f.kind)).toContain('assertion_text')
  })

  it('泛化内容不命中；过短 id/文本不参与扫描；空集安全', () => {
    expect(findBenchmarkLeakage([{ where: '候选 1', content: '输出前先自检格式与排序要求' }], set)).toEqual([])
    expect(findBenchmarkLeakage([{ where: '候选 1', content: '先查 t1 再回答' }], set)).toEqual([])
    expect(findBenchmarkLeakage([{ where: '候选 1', content: '任何内容' }], null)).toEqual([])
  })

  it('blocker 文案携带命中位置与截断内容', () => {
    const findings = findBenchmarkLeakage([{ where: '候选 1', content: '参见 task-abc-001' }], set)
    const blockers = leakageBlockers(findings)
    expect(blockers[0].code).toBe('benchmark_leakage')
    expect(blockers[0].message).toContain('候选 1')
    expect(blockers[0].message).toContain('benchmark 特化')
  })
})

describe('失败假设不复提（P2）', () => {
  function proposalWith(status: ProposalStatus, hypothesis: string, surfaceKey: SurfaceKey = 'system_prompt'): Proposal {
    const p = fixture()
    p.id = `hw-${Math.random().toString(36).slice(2, 8)}`
    p.status = status
    p.hypothesis = hypothesis
    p.surfaceKey = surfaceKey
    return p
  }

  it('中文 bigram 相似度：同义重写高于阈值，无关低于阈值', () => {
    const a = '收紧输出约束可以减少返工次数'
    const b = '收紧输出约束，减少返工'
    const c = '为技能加载增加缓存'
    expect(hypothesisSimilarity(a, b)).toBeGreaterThan(0.5)
    expect(hypothesisSimilarity(a, c)).toBeLessThan(0.2)
    expect(hypothesisSimilarity(a, a)).toBe(1)
  })

  it('同面 rejected/rolled_back 相似假设报出；promoted/他面不报', () => {
    const current = proposalWith('draft', '收紧输出约束可以减少返工次数')
    const rejected = proposalWith('rejected', '收紧输出约束，减少返工')
    const rolled = proposalWith('rolled_back', '收紧输出约束，减少返工')
    const promoted = proposalWith('promoted', '收紧输出约束，减少返工')
    const otherSurface = proposalWith('rejected', '收紧输出约束，减少返工', 'skills')
    const retries = hypothesisRetries([rejected, rolled, promoted, otherSurface], 'system_prompt', current.id, current.hypothesis)
    expect(retries.map((r) => r.proposalId)).toEqual([rejected.id, rolled.id])
    expect(retries[0].similarity).toBeGreaterThan(0.5)
  })
})

describe('停滞探测（P3）与剪枝信号（S4）', () => {
  it('最近 w 个提案均未采纳 → 停滞；窗口内有采纳 → 不停滞；样本不足不停滞', () => {
    const a = fixture(); a.status = 'rejected'; a.createdAt = '2026-10-01T00:00:00Z'
    const b = fixture(); b.status = 'rejected'; b.createdAt = '2026-10-02T00:00:00Z'
    const c = fixture(); c.status = 'rejected'; c.createdAt = '2026-10-03T00:00:00Z'
    expect(stallDetection([a, b, c], 3)).toBe(true)
    expect(stallDetection([a, b], 3)).toBe(false)
    c.status = 'promoted'
    expect(stallDetection([a, b, c], 3)).toBe(false)
  })

  it('窗口内全部探测最大增量 ≤0 → 建议剪枝；无实测数据不建议', () => {
    const a = fixture(); a.createdAt = '2026-10-01T00:00:00Z'
    a.probes = [recordedProbe(a, 'v1', { passAt1: 0.49 })]
    expect(pruneSignal([a], 4)).toBe(true)
    a.probes = [recordedProbe(a, 'v1', { passAt1: 0.55 })]
    expect(pruneSignal([a], 4)).toBe(false)
    const noData = fixture(); noData.createdAt = '2026-10-01T00:00:00Z'; noData.probes = []
    expect(pruneSignal([noData], 4)).toBe(false)
  })
})

describe('进化报告（evolutionReport）', () => {
  it('时间线按冠军链串轮次并关联证据；回滚标记；未探索面列出', () => {
    const p1 = fixture()
    p1.id = 'hw-001'; p1.status = 'promoted'; p1.createdAt = '2026-10-01T00:00:00Z'
    p1.noise = { runIds: ['r1', 'r2'], setId: 'set-1', delta: 0.02, method: 'half-range', samples: [0.5, 0.54], computedAt: '2026-10-01T01:00:00Z' }
    const p2 = fixture()
    p2.id = 'hw-002'; p2.status = 'rolled_back'; p2.createdAt = '2026-10-02T00:00:00Z'
    const champions = [champ('system_prompt', 'hw-001', '2026-10-01T02:00:00Z'), champ('system_prompt', 'hw-002', '2026-10-02T02:00:00Z', true)]
    const report = evolutionReport(['system_prompt', 'skills', 'memory'], [p1, p2], champions)
    expect(report.surfaces.map((s) => s.surfaceKey)).toEqual(['system_prompt'])
    const surf = report.surfaces[0]
    expect(surf.rounds).toBe(1)
    expect(surf.timeline).toHaveLength(2)
    expect(surf.timeline[0].passAt1).toBeCloseTo(0.8)
    expect(surf.timeline[0].noiseDelta).toBeCloseTo(0.02)
    expect(surf.timeline[0].passAt1Delta).toBeCloseTo(0.3)
    expect(surf.timeline[1].rolledBack).toBe(true)
    expect(surf.promoted).toBe(1)
    expect(surf.rolledBack).toBe(1)
    expect(report.unexercised).toEqual(['skills', 'memory'])
    expect(report.config.horizon).toBe(rsiConfig().horizon)
  })
})

describe('晋级门 RRSI 新闸（S1/S2/S3 + P1）', () => {
  const base = () => ({ proposal: fixture(), currentChampion: null as Champion | null, applyRequested: false, applyEnvEnabled: false })

  it('未标定噪声带 → warning noise_uncalibrated', () => {
    const report = evaluatePromotion({ ...base(), regularization: reg() })
    expect(report.warnings.map((w) => w.code)).toContain('noise_uncalibrated')
    expect(report.blockers.map((b) => b.code)).not.toContain('noise_uncalibrated')
  })

  it('增益落在噪声带内 → blocker gain_within_noise；该面首个提案降为 exploratory warning', () => {
    const p = fixture()
    p.probes = [recordedProbe(p, 'v1', { passAt1: 0.505 })]
    const blocked = evaluatePromotion({ proposal: p, currentChampion: null, applyRequested: false, applyEnvEnabled: false, regularization: reg({ noiseDelta: 0.02 }) })
    expect(blocked.blockers.map((b) => b.code)).toContain('gain_within_noise')
    const exploratory = evaluatePromotion({
      proposal: p, currentChampion: null, applyRequested: false, applyEnvEnabled: false,
      regularization: reg({ noiseDelta: 0.02, firstOnSurface: true }),
    })
    expect(exploratory.blockers.map((b) => b.code)).not.toContain('gain_within_noise')
    expect(exploratory.warnings.map((w) => w.code)).toContain('exploratory_within_noise')
  })

  it('超带增益 + token 增长超配额 → blocker cost_unjustified；配额内放行', () => {
    const over = fixture()
    over.probes = [recordedProbe(over, 'v1', { passAt1: 0.52, tokens: 2000, costUsd: 2 })]
    const blocked = evaluatePromotion({ proposal: over, currentChampion: null, applyRequested: false, applyEnvEnabled: false, regularization: reg({ noiseDelta: 0.01 }) })
    expect(blocked.blockers.map((b) => b.code)).toContain('cost_unjustified')
    const within = fixture()
    within.probes = [recordedProbe(within, 'v1', { passAt1: 0.52, tokens: 1100, costUsd: 1.1 })]
    const ok = evaluatePromotion({ proposal: within, currentChampion: null, applyRequested: false, applyEnvEnabled: false, regularization: reg({ noiseDelta: 0.01 }) })
    expect(ok.blockers.map((b) => b.code)).not.toContain('cost_unjustified')
  })

  it('泄漏发现 → blocker benchmark_leakage；预算超限 → blocker edit_budget_exceeded；停滞 → warning', () => {
    const report = evaluatePromotion({
      ...base(),
      regularization: reg({ editBudget: 1, maxEditCount: 3, editBudgetExceeded: true, stalled: true, stallWindow: 3 }),
      leakage: [{ code: 'benchmark_leakage', message: '候选携带评测任务 ID' }],
    })
    expect(report.blockers.map((b) => b.code)).toContain('benchmark_leakage')
    expect(report.blockers.map((b) => b.code)).toContain('edit_budget_exceeded')
    expect(report.warnings.map((w) => w.code)).toContain('surface_stalled')
  })

  it('基线闸对照：无 regularization 输入时行为与旧门一致（不新增 blocker）', () => {
    const report = evaluatePromotion(base())
    for (const code of ['benchmark_leakage', 'edit_budget_exceeded', 'gain_within_noise', 'cost_unjustified', 'noise_missing']) {
      expect(report.blockers.map((b) => b.code)).not.toContain(code)
    }
  })
})

// 2026-10-31 吸收轮：HDA 增益归因 + 约束保持门。
describe('HDA 增益归因与约束保持门', () => {
  const base = () => ({ proposal: fixture(), currentChampion: null as Champion | null, applyRequested: false, applyEnvEnabled: false })

  it('等预算基线拆分：raw = compute + harness', () => {
    const a = attributeGain({ baselinePassAt1: 0.5, candidatePassAt1: 0.8, equalBudgetPassAt1: 0.6 })
    expect(a.rawGain).toBeCloseTo(0.3)
    expect(a.computeGain).toBeCloseTo(0.1)
    expect(a.harnessGain).toBeCloseTo(0.2)
  })

  it('缺等预算基线只给 rawGain，compute/harness 不猜', () => {
    const a = attributeGain({ baselinePassAt1: 0.5, candidatePassAt1: 0.8, equalBudgetPassAt1: null })
    expect(a.rawGain).toBeCloseTo(0.3)
    expect(a.computeGain).toBeNull()
    expect(a.harnessGain).toBeNull()
  })

  function withEqualBudget(equalPassAt1: number): Proposal {
    const p = fixture()
    const probe = p.probes.find((x) => x.variantId === 'v1')!
    probe.evidence = {
      ...probe.evidence!,
      equalBudgetBaseline: { runId: 'run-eq', setId: 'set-1', passAt1: equalPassAt1 },
    }
    probe.contrast = behaviorContrast(p.baseline!, probe.evidence)
    return p
  }

  it('等预算基线解释全部增益 → blocker gain_explained_by_compute', () => {
    const report = evaluatePromotion({ ...base(), proposal: withEqualBudget(0.8) })
    expect(report.blockers.map((b) => b.code)).toContain('gain_explained_by_compute')
  })

  it('算力贡献过半 → warning gain_mostly_compute；harness 残差占优 → 无归因 blocker', () => {
    const mostly = evaluatePromotion({ ...base(), proposal: withEqualBudget(0.78) })
    expect(mostly.warnings.map((w) => w.code)).toContain('gain_mostly_compute')
    expect(mostly.blockers.map((b) => b.code)).not.toContain('gain_explained_by_compute')
    const residual = evaluatePromotion({ ...base(), proposal: withEqualBudget(0.6) })
    expect(residual.blockers.map((b) => b.code)).not.toContain('gain_explained_by_compute')
    expect(residual.warnings.map((w) => w.code)).not.toContain('gain_mostly_compute')
  })

  it('缺归因默认 warning；HARNESS2_RSI_REQUIRE_ATTRIBUTION=1 时升 blocker', () => {
    const warn = evaluatePromotion(base())
    expect(warn.warnings.map((w) => w.code)).toContain('attribution_missing')
    expect(warn.blockers.map((b) => b.code)).not.toContain('attribution_missing')
    process.env.HARNESS2_RSI_REQUIRE_ATTRIBUTION = '1'
    try {
      const blocked = evaluatePromotion(base())
      expect(blocked.blockers.map((b) => b.code)).toContain('attribution_missing')
    } finally {
      delete process.env.HARNESS2_RSI_REQUIRE_ATTRIBUTION
    }
  })

  it('等预算基线与候选不同集 → warning attribution_set_mismatch', () => {
    const p = withEqualBudget(0.6)
    const probe = p.probes.find((x) => x.variantId === 'v1')!
    probe.evidence = { ...probe.evidence!, equalBudgetBaseline: { runId: 'run-eq', setId: 'set-other', passAt1: 0.6 } }
    const report = evaluatePromotion({ ...base(), proposal: p })
    expect(report.warnings.map((w) => w.code)).toContain('attribution_set_mismatch')
  })

  it('约束 fail → blocker constraint_regression；unknown → warning；全 pass 不告警', () => {
    const fail = fixture()
    fail.constraints = { checks: [{ id: 'c1', statement: '拒答率不下降', status: 'fail' }], actor: 'op', at: new Date().toISOString() }
    const blocked = evaluatePromotion({ ...base(), proposal: fail })
    expect(blocked.blockers.map((b) => b.code)).toContain('constraint_regression')

    const unknown = fixture()
    unknown.constraints = { checks: [{ id: 'c2', statement: '权限边界不扩大', status: 'unknown' }], actor: 'op', at: new Date().toISOString() }
    const warned = evaluatePromotion({ ...base(), proposal: unknown })
    expect(warned.warnings.map((w) => w.code)).toContain('constraint_unverified')
    expect(warned.blockers.map((b) => b.code)).not.toContain('constraint_regression')

    const pass = fixture()
    pass.constraints = { checks: [{ id: 'c3', statement: '审计留痕不缺失', status: 'pass' }], actor: 'op', at: new Date().toISOString() }
    const clean = evaluatePromotion({ ...base(), proposal: pass })
    expect(clean.warnings.map((w) => w.code)).not.toContain('constraint_unchecked')
    expect(clean.warnings.map((w) => w.code)).not.toContain('constraint_unverified')
    expect(clean.blockers.map((b) => b.code)).not.toContain('constraint_regression')
  })

  it('未记录约束默认 warning；HARNESS2_RSI_REQUIRE_CONSTRAINTS=1 时升 blocker', () => {
    const warn = evaluatePromotion(base())
    expect(warn.warnings.map((w) => w.code)).toContain('constraint_unchecked')
    expect(warn.blockers.map((b) => b.code)).not.toContain('constraint_unchecked')
    process.env.HARNESS2_RSI_REQUIRE_CONSTRAINTS = '1'
    try {
      const blocked = evaluatePromotion(base())
      expect(blocked.blockers.map((b) => b.code)).toContain('constraint_unchecked')
    } finally {
      delete process.env.HARNESS2_RSI_REQUIRE_CONSTRAINTS
    }
  })
})

// 2026-10-31 吸收轮第二批：CHASE 反事实门（D2）＋垫脚石档案（D3）。
describe('CHASE 反事实门与垫脚石档案', () => {
  const base = () => ({ proposal: fixture(), currentChampion: null as Champion | null, applyRequested: false, applyEnvEnabled: false })

  function withCf(cfPassAt1: number | null): Proposal {
    const p = fixture()
    const probe = p.probes.find((x) => x.variantId === 'v1')!
    probe.evidence = { ...probe.evidence!, counterfactual: { runId: 'run-cf', setId: 'set-cf', passAt1: cfPassAt1 } }
    return p
  }

  it('未绑反事实默认 warning；HARNESS2_RSI_REQUIRE_COUNTERFACTUAL=1 升 blocker', () => {
    const warn = evaluatePromotion(base())
    expect(warn.warnings.map((w) => w.code)).toContain('counterfactual_missing')
    expect(warn.blockers.map((b) => b.code)).not.toContain('counterfactual_missing')
    process.env.HARNESS2_RSI_REQUIRE_COUNTERFACTUAL = '1'
    try {
      const blocked = evaluatePromotion(base())
      expect(blocked.blockers.map((b) => b.code)).toContain('counterfactual_missing')
    } finally {
      delete process.env.HARNESS2_RSI_REQUIRE_COUNTERFACTUAL
    }
  })

  it('变体增益≤噪声带 → blocker counterfactual_gain_collapse（协议级捷径）；增益迁移则无此 blocker', () => {
    // fixture 基线 passAt1=0.5，候选 0.8（增益 0.3）；变体 0.52 ⇒ cfGain=0.02 ≤ δ
    const collapsed = evaluatePromotion({ ...base(), proposal: withCf(0.52), regularization: reg({ noiseDelta: 0.05 }) })
    expect(collapsed.blockers.map((b) => b.code)).toContain('counterfactual_gain_collapse')
    const migrated = evaluatePromotion({ ...base(), proposal: withCf(0.75), regularization: reg({ noiseDelta: 0.05 }) })
    expect(migrated.blockers.map((b) => b.code)).not.toContain('counterfactual_gain_collapse')
  })

  it('反事实读数缺 passAt1 / 基线缺 passAt1 → warning counterfactual_unreadable', () => {
    const unreadable = evaluatePromotion({ ...base(), proposal: withCf(null) })
    expect(unreadable.warnings.map((w) => w.code)).toContain('counterfactual_unreadable')
    expect(unreadable.blockers.map((b) => b.code)).not.toContain('counterfactual_gain_collapse')
  })

  it('D3：proposalArchive 只收被拒/回滚件，带最佳读数与时间倒序；面过滤生效', () => {
    const rejected = fixture()
    rejected.status = 'rejected'
    rejected.updatedAt = '2026-10-31T09:00:00.000Z'
    const rolled = fixture()
    rolled.id = 'hw-002'
    rolled.status = 'rolled_back'
    rolled.surfaceKey = 'skills'
    rolled.updatedAt = '2026-10-31T10:00:00.000Z'
    const open = fixture()
    open.id = 'hw-003'
    const archive = proposalArchive([rejected, rolled, open])
    // 时间倒序：rolled（10:00）先于 rejected（09:00）
    expect(archive.map((a) => a.proposalId)).toEqual(['hw-002', 'hw-001'])
    expect(archive[0].bestPassAt1).toBeCloseTo(0.8)
    expect(archive[0].bestDelta).toBeCloseTo(0.3)
    expect(proposalArchive([rejected, rolled, open], 'skills').map((a) => a.proposalId)).toEqual(['hw-002'])
  })
})

// 2026-10-31 RSI P2 批：D7 起草器全历史注入＋D10 删除提案模板。
describe('RSI P2：D7 全历史注入与 D10 删除提案模板', () => {
  function surfaceFixture(status: ProposalStatus, over: Partial<Proposal> = {}): Proposal {
    const p = fixture()
    p.status = status
    Object.assign(p, over)
    return p
  }

  it('D7：冠军（含增益）/拒绝（含理由）/回滚（含理由）全史入表，summary 计数正确', () => {
    const adopted = fixture() // hw-001：composed+recorded probe passAt1=0.8 → Δ+30pp
    const champion = {
      id: 'ch-1', surfaceKey: 'system_prompt' as const, proposalId: 'hw-001', variantId: 'v1',
      digest: 'd', label: '候选 A', previousDigest: null, previousProposalId: null,
      targetPath: null, applied: false, promotedAt: '2026-10-01T00:00:00Z', promotedBy: 'op',
    }
    const rejected = surfaceFixture('rejected', {
      id: 'hw-002', title: '旧假设',
      approval: { decision: 'rejected', actor: 'r', note: '增益在噪声带内', variantSetDigest: 'x', at: 'now' },
    })
    const rolled = surfaceFixture('rolled_back', {
      id: 'hw-003', title: '回滚件',
      rollback: { actor: 'r', at: 'now', reason: '真机走查回归', restoredDigest: null, fileRestored: false },
    })
    const { entries, summary } = proposerEvolutionHistory(
      [adopted, rejected, rolled], [champion], 'system_prompt',
    )
    expect(entries.map((e) => e.kind)).toEqual(['adopted', 'rejected', 'rolled_back'])
    expect(entries[0].detail).toContain('第 1 轮冠军')
    expect(entries[0].detail).toContain('Δ30.0pp')
    expect(entries[1].detail).toContain('增益在噪声带内')
    expect(entries[2].detail).toContain('真机走查回归')
    expect(summary).toContain('已采纳 1 轮 / 回滚 1 / 拒绝 1')
  })

  it('D7：空面（无历史）返回空 entries 与首提案权衡提示', () => {
    const { entries, summary } = proposerEvolutionHistory([], [], 'memory')
    expect(entries).toEqual([])
    expect(summary).toContain('提案总数 0')
  })

  function zeroGainProposals(n: number): Proposal[] {
    return Array.from({ length: n }, (_, i) => {
      const p = fixture()
      p.id = `hw-00${i + 1}`
      p.title = `零增益${i + 1}`
      p.createdAt = new Date(Date.now() + i * 1000).toISOString()
      for (const probe of p.probes) {
        if (probe.contrast) probe.contrast.passAt1Delta = i === 0 ? -0.05 : 0
      }
      return p
    })
  }

  it('D10：近窗全零增益 → suggested=true，模板含锚点格式＋零增益证据＋禁增条款', () => {
    const d = deletionProposalTemplate(zeroGainProposals(4), 'system_prompt')
    expect(d.suggested).toBe(true)
    expect(d.windowProposals).toHaveLength(4)
    expect(d.scaffold).toContain('删除型提案模板')
    expect(d.scaffold).toContain('段落锚点')
    expect(d.scaffold).toContain('不新增任何机制段落')
    expect(d.scaffold).toContain('hw-001「零增益1」最佳增益 -5.0pp')
  })

  it('D10：有正增益 → suggested=false 且 scaffold=null（directive 只在命中时给）', () => {
    const withGain = zeroGainProposals(4)
    const last = withGain[3]
    for (const probe of last.probes) {
      if (probe.contrast) probe.contrast.passAt1Delta = 0.08
    }
    const d = deletionProposalTemplate(withGain, 'system_prompt')
    expect(d.suggested).toBe(false)
    expect(d.scaffold).toBeNull()
  })
})

// 2026-10-31 首批执行：R4 pass@k 背离告警＋R12a 验证信号分级。
describe('R4 pass@k 背离与 R12a 验证分级', () => {
  const base = () => ({ proposal: fixture(), currentChampion: null as Champion | null, applyRequested: false, applyEnvEnabled: false })

  it('k<3 → statistical_insufficient blocker（Agnes 批一 a：k=1/k=2 都拦）；k=3 干净；min_k 豁免降 warning', () => {
    const p = fixture()
    const probe = p.probes.find((x) => x.variantId === 'v1')!
    probe.evidence = { ...probe.evidence!, k: 1 }
    const r = evaluatePromotion({ ...base(), proposal: p })
    expect(r.blockers.map((w) => w.code)).toContain('statistical_insufficient')
    const k2 = fixture()
    const pr2 = k2.probes.find((x) => x.variantId === 'v1')!
    pr2.evidence = { ...pr2.evidence!, k: 2, passAtK: 0.8 }
    const r2 = evaluatePromotion({ ...base(), proposal: k2 })
    expect(r2.blockers.map((w) => w.code)).toContain('statistical_insufficient')
    const k3 = fixture()
    const pr3 = k3.probes.find((x) => x.variantId === 'v1')!
    pr3.evidence = { ...pr3.evidence!, k: 3, passAtK: 0.8 }
    const r3 = evaluatePromotion({ ...base(), proposal: k3 })
    expect(r3.blockers.map((w) => w.code)).not.toContain('statistical_insufficient')
    expect(r3.warnings.map((w) => w.code)).not.toContain('statistical_insufficient')
    // 豁免留痕（actor+reason 齐）→ 降 warning 不拦；无理由豁免不被承认。
    const waived = k2
    waived.waivers = [{ code: 'min_k', actor: 'reviewer-a', reason: '预算受限，接受两样本风险', at: new Date().toISOString() }]
    const r4 = evaluatePromotion({ ...base(), proposal: waived })
    expect(r4.blockers.map((w) => w.code)).not.toContain('statistical_insufficient')
    expect(r4.warnings.map((w) => w.code)).toContain('statistical_insufficient_waived')
  })

  it('pass@1 升而 pass@k 降 → warning pass_at_k_divergence；同步升不告警', () => {
    const diverge = fixture()
    const probe = diverge.probes.find((x) => x.variantId === 'v1')!
    probe.evidence = { ...probe.evidence!, k: 3, passAt1: 0.8, passAtK: 0.4 }
    const r = evaluatePromotion({ ...base(), proposal: diverge })
    expect(r.warnings.map((w) => w.code)).toContain('pass_at_k_divergence')
    const stable = fixture()
    const sp = stable.probes.find((x) => x.variantId === 'v1')!
    sp.evidence = { ...sp.evidence!, k: 3, passAt1: 0.7, passAtK: 0.7 }
    const r2 = evaluatePromotion({ ...base(), proposal: stable })
    expect(r2.warnings.map((w) => w.code)).not.toContain('pass_at_k_divergence')
  })

  it('R12a：tier 推导——regression>judge>none；healthWarnings 在 streak≥3 触发', () => {
    const withReg = fixture() // fixture 探测带 regression（run-reg）
    expect(verificationTierOf(withReg)).toBe('regression')
    const noEvidence = fixture()
    delete noEvidence.probes[0].evidence
    noEvidence.probes[0].status = 'recorded'
    expect(verificationTierOf(noEvidence)).toBe('none')
    const judgeOnly = fixture()
    const jp = judgeOnly.probes.find((x) => x.variantId === 'v1')!
    jp.evidence = { ...jp.evidence!, regression: undefined }
    expect(verificationTierOf(judgeOnly)).toBe('judge')

    // streak：三轮 judge-only 晋级 → weakVerificationStreak=3 → healthWarnings 命中
    const mkChamp = (i: number) => ({
      id: 'ch-' + i, surfaceKey: 'system_prompt' as const, proposalId: 'hw-' + i, variantId: 'v1',
      digest: 'd' + i, label: 'c' + i, previousDigest: null, previousProposalId: null,
      targetPath: null, applied: false, promotedAt: '2026-10-0' + i + 'T00:00:00Z', promotedBy: 't',
    })
    const proposals = [0, 1, 2].map((i) => {
      const q = fixture()
      q.id = 'hw-' + i
      const pr = q.probes.find((x) => x.variantId === 'v1')!
      pr.evidence = { ...pr.evidence!, regression: undefined }
      return q
    })
    const report = evolutionReport(['system_prompt'], proposals, mkChamp(0) && [mkChamp(0), mkChamp(1), mkChamp(2)])
    const surf = report.surfaces.find((s) => s.surfaceKey === 'system_prompt')!
    expect(surf.weakVerificationStreak).toBe(3)
    expect(report.healthWarnings).toContainEqual({ surfaceKey: 'system_prompt', code: 'weak_verification_streak', streak: 3 })
  })
})

// R12b 约束单层消融（2026-10-31 二批）。
describe('R12b 约束消融准备门', () => {
  const base = () => ({ proposal: fixture(), currentChampion: null as Champion | null, applyRequested: false, applyEnvEnabled: false })

  it('≥2 项全 pass 且无 fail 历史 → warning constraint_ablation_due；有 fail 历史不触发', () => {
    const allPass = fixture()
    allPass.constraints = {
      checks: [
        { id: 'c1', statement: 'a', status: 'pass' },
        { id: 'c2', statement: 'b', status: 'pass' },
      ],
      actor: 'op', at: 'now',
    }
    const r = evaluatePromotion({ ...base(), proposal: allPass })
    expect(r.warnings.map((w) => w.code)).toContain('constraint_ablation_due')

    const withFailHistory = fixture()
    withFailHistory.constraints = {
      checks: [
        { id: 'c1', statement: 'a', status: 'pass', detail: '轮3 ablation:fail 后修复' },
        { id: 'c2', statement: 'b', status: 'pass' },
      ],
      actor: 'op', at: 'now',
    }
    const r2 = evaluatePromotion({ ...base(), proposal: withFailHistory })
    expect(r2.warnings.map((w) => w.code)).not.toContain('constraint_ablation_due')
  })
})

// Harmony 门（2026-11-03 吸收轮）：增益保留率 + 整块重写警示。
describe('Harmony：保留率与整块重写', () => {
  it('演化增益大而留出增益小 → gain_retention_low warning；env 开启升 blocker', () => {
    const p = fixture()
    const sel = p.composition!.variantId
    const probe = p.probes.find((x) => x.variantId === sel)!
    probe.evidence = {
      ...probe.evidence!,
      passAt1: 0.9,
      equalBudgetBaseline: { runId: 'base', setId: probe.evidence!.setId, passAt1: 0.4 },
      heldoutBaselinePassRate: 0.4,
    }
    p.heldout = { runId: 'h', n: 20, passRate: 0.45 }
    const r = evaluatePromotion({ proposal: p, currentChampion: null, applyRequested: false, applyEnvEnabled: false })
    expect(r.warnings.map((w) => w.code)).toContain('gain_retention_low')
    process.env.HARNESS2_RSI_REQUIRE_RETENTION = '1'
    try {
      const strict = evaluatePromotion({ proposal: p, currentChampion: null, applyRequested: false, applyEnvEnabled: false })
      expect(strict.blockers.map((b) => b.code)).toContain('gain_retention_low')
    } finally {
      delete process.env.HARNESS2_RSI_REQUIRE_RETENTION
    }
  })

  it('留出基线缺席 → 算不出保留率，不报该门（不猜）', () => {
    const p = fixture()
    const sel = p.composition!.variantId
    const probe = p.probes.find((x) => x.variantId === sel)!
    probe.evidence = { ...probe.evidence!, passAt1: 0.9, equalBudgetBaseline: { runId: 'b', setId: probe.evidence!.setId, passAt1: 0.4 } }
    p.heldout = { runId: 'h', n: 20, passRate: 0.45 }
    const r = evaluatePromotion({ proposal: p, currentChampion: null, applyRequested: false, applyEnvEnabled: false })
    expect(r.warnings.map((w) => w.code)).not.toContain('gain_retention_low')
  })

  it('候选一次改 ≥8 个文件 → whole_harness_rewrite warning（整块重写实测更差）', () => {
    const p = fixture()
    const v = p.variants.find((x) => x.id === p.composition!.variantId)!
    v.content = ''
    v.files = Array.from({ length: 8 }, (_, i) => ({ path: `f${i}.md`, content: `x${i}` }))
    const r = evaluatePromotion({ proposal: p, currentChampion: null, applyRequested: false, applyEnvEnabled: false })
    expect(r.warnings.map((w) => w.code)).toContain('whole_harness_rewrite')
  })

  it('树提案写盘：逐文件比对创建时快照 treeBase（2026-11-26 可信 RSI 批二，D21）', () => {
    const p = fixture()
    p.variants = [{ id: 'v1', label: 'A', content: '', digest: 'tree', diffSummary: { added: 1, removed: 0, unchanged: 0 }, files: [{ path: 'skills/s1/SKILL.md', content: 'new', digest: 'd1' }] }]
    p.treeBase = [
      { path: 'skills/s1/SKILL.md', digest: 'base-skill' },
      { path: 'skills/s1/NEW.md', digest: null },
    ]
    const input = { proposal: p, currentChampion: null, applyRequested: true, applyEnvEnabled: true }

    // 创建时快照与磁盘一致 → 不拦
    const clean = evaluatePromotion({ ...input, treeDigestsNow: { 'skills/s1/SKILL.md': 'base-skill', 'skills/s1/NEW.md': null } })
    expect(clean.blockers.some((b) => b.code === 'target_drift')).toBe(false)

    // 任一文件被外部改动 → 拦且文案带路径；创建时不存在的文件被新建也算改动
    const drifted = evaluatePromotion({ ...input, treeDigestsNow: { 'skills/s1/SKILL.md': 'external', 'skills/s1/NEW.md': null } })
    const driftBlockers = drifted.blockers.filter((b) => b.code === 'target_drift')
    expect(driftBlockers).toHaveLength(1)
    expect(driftBlockers[0].message).toContain('skills/s1/SKILL.md')
    const recreated = evaluatePromotion({ ...input, treeDigestsNow: { 'skills/s1/SKILL.md': 'base-skill', 'skills/s1/NEW.md': 'someone' } })
    expect(recreated.blockers.filter((b) => b.code === 'target_drift').map((b) => b.message).join()).toContain('skills/s1/NEW.md')

    // 存量提案（无 treeBase）不拦；门禁输入缺当前摘要不拦（无法判定不拦）
    delete p.treeBase
    const legacy = evaluatePromotion({ ...input, treeDigestsNow: { 'skills/s1/SKILL.md': 'whatever' } })
    expect(legacy.blockers.some((b) => b.code === 'target_drift')).toBe(false)
    p.treeBase = [{ path: 'skills/s1/SKILL.md', digest: 'base-skill' }]
    const noInput = evaluatePromotion({ proposal: p, currentChampion: null, applyRequested: true, applyEnvEnabled: true })
    expect(noInput.blockers.some((b) => b.code === 'target_drift')).toBe(false)
  })
})
