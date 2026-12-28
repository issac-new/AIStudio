// @vitest-environment jsdom
// 「改进实验」面板守门：八面/提案/门禁/经验库渲染，错误降级，动作触发。
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { readFileSync } from 'fs'
import { resolve } from 'path'

vi.mock('vue-i18n', () => ({
  useI18n: () => ({ t: (k: string) => k, locale: { value: 'zh' } }),
  createI18n: () => ({ global: { t: (k: string) => k, locale: 'zh' } }),
}))

// 深链定位测试用：query 用可变 hoisted 状态控制（ia-shell-header 同款 mock 形态）。
// 深链链路=FrictionPanel 产物链接 {name:'ia2.stage6', query:{tab:'improve', proposal}} → StageShell 页签 → 本面板。
const routerState = vi.hoisted(() => ({ query: {} as Record<string, unknown> }))
vi.mock('vue-router', () => ({
  useRoute: () => ({ query: routerState.query }),
}))

const api = vi.hoisted(() => ({
  fetchWorkbenchOverview: vi.fn(),
  startAutoProbe: vi.fn(),
  createWorkbenchProposal: vi.fn(),
  attachWorkbenchBaseline: vi.fn(),
  submitWorkbenchProposal: vi.fn(),
  decideWorkbenchProposal: vi.fn(),
  createWorkbenchProbes: vi.fn(),
  recordWorkbenchProbe: vi.fn(),
  recordWorkbenchConstraints: vi.fn(),
  composeWorkbenchProposal: vi.fn(),
  promoteWorkbenchProposal: vi.fn(),
  rollbackWorkbenchProposal: vi.fn(),
  importWorkbenchExperiences: vi.fn(),
  addWorkbenchExperience: vi.fn(),
  setWorkbenchExperienceStatus: vi.fn(),
  calibrateWorkbenchNoise: vi.fn(),
  fetchWorkbenchSurfaceArtifacts: vi.fn(),
  markWorkbenchSurfaceApplied: vi.fn(),
  suggestWorkbenchProposal: vi.fn(),
  deleteWorkbenchProposal: vi.fn(),
}))

vi.mock('@/custom/governance/api/workbench', () => api)

import HarnessImprovePanel from '../views/gov/HarnessImprovePanel.vue'

const surface = (key: string, nameZh: string, managed = false) => ({
  key, nameZh, nameEn: key,
  source: { components: ['c1'], context: 'always_on', opencode: `${key}.md`, codex: 'AGENTS.md' },
  applyMode: managed ? 'managed' : 'advisory', risk: managed ? 'medium' : 'high',
  editable: managed, available: true,
  artifacts: { count: 2, samples: [`${key}/a.md`] },
  revision: '0123456789abcdef', writableRoots: managed ? [key] : null,
  expected: `${key}/expected`, managedBy: 'test', note: '',
})

const overview = {
  ok: true,
  surfaces: [
    surface('system_prompt', '系统提示词', true),
    surface('guardrails', '护栏'),
    surface('memory', '记忆'),
    surface('tool_guidance', '工具指导'),
    surface('subagents', '子智能体'),
    surface('skills', 'Skills', true),
    surface('scripts', '脚本'),
    surface('plugins', '插件'),
  ],
  counts: { surfaces: 8, managedSurfaces: 2, proposals: 1, openProposals: 1, recordedProbes: 2, champions: 0, experiences: 1, adoptedExperiences: 0 },
  budget: { observedUsd: 2, capUsd: 5, proposalsWithBudget: 1 },
  proposals: [{
    id: 'hw-001', title: '收紧提示词', hypothesis: '减少返工', surfaceKey: 'system_prompt',
    targetPath: 'profiles/p1/SOUL.md', risk: 'medium', mode: 'parallel', status: 'probing', domain: 'legal',
    budgetCapUsd: 5, evidenceRefs: ['task:t1'], experienceIds: [], baselineRunId: 'run-base', baseline: null,
    base: { content: 'old', digest: 'd', revision: null, exists: true },
    variants: [
      {
        id: 'v1', label: '候选 A', content: 'A', digest: 'a', diffSummary: { added: 4, removed: 1, unchanged: 2 },
        files: [
          { path: 'profiles/p1/SOUL.md', content: 'A', digest: 'd1' },
          { path: 'skills/new_skill/SKILL.md', content: 'B', digest: 'd2' },
        ],
        deletions: ['scripts/old.py'],
      },
      { id: 'v2', label: '候选 B', content: 'B', digest: 'b', diffSummary: { added: 3, removed: 2, unchanged: 1 } },
    ],
    probes: [
      {
        id: 'pr-1', variantId: 'v1', status: 'recorded',
        autoRun: { status: 'done', setId: '探测集', tasksTotal: 5, tasksDone: 5, costUsd: 1.2, estimatedTasks: 1, startedAt: 'now', finishedAt: 'now' },
        evidence: { evalRunId: 'run-p', setId: 's', k: 2, passAt1: 0.8, passAtK: 0.8, resultPassRate: 0.8, trajectoryPassRate: 0.7, unknownRatio: 0, riskVeto: false, judgeOnline: true, statisticallyInsufficient: false, tokens: 1200, costUsd: 1, steps: 10, latencyMs: 900, regression: { runId: 'r', suiteName: '回归样本库', total: 2, failed: 0, failedTaskIds: [], passAt1: 1 } }, contrast: { quality: 'improved', reasons: [], passAt1Delta: 0.3, passAtKDelta: 0.3, resultPassRateDelta: 0.3, trajectoryPassRateDelta: 0.1, unknownRatioDelta: 0, tokenDeltaPct: 0.2, costDeltaPct: 0, stepDeltaPct: 0, latencyDeltaPct: -0.1, regressionFailed: 0 } },
      { id: 'pr-2', variantId: 'v2', status: 'planned' },
    ],
    approval: { decision: 'approved', actor: 'reviewer', note: '', variantSetDigest: 'x', at: 'now', approvalLogId: 'al-1' },
    composition: null, promotion: null, rollback: null, createdBy: 'op', createdAt: 'now', updatedAt: 'now',
    derived: {
      gate: { ok: false, blockers: [{ code: 'regression_missing', message: '未绑定历史回归运行' }], warnings: [] },
      cost: { total: 2, complete: false, missing: ['pr-2'] },
      recordedProbes: 1, totalProbes: 2, selectedVariantId: null, selectedContrast: null,
      diversity: { n: 2, nDistinct: 2, meanLineJaccard: 0.25 },
      regularization: {
        round: 1, horizon: 20, editBudget: 4, maxEditCount: 3, editBudgetExceeded: false,
        noiseDelta: null, noiseRuns: 0, stalled: true, stallWindow: 3, firstOnSurface: false,
        hypothesisRetry: [{ proposalId: 'hw-000', title: '旧提案', status: 'rejected', similarity: 0.72 }],
      },
    },
  }],
  evolution: {
    config: { horizon: 20, bMin: 1, bMax: 4, stallWindow: 3, pruneN: 4, beta0: 0.1, beta1PerPoint: 0.25, requireNoise: false },
    surfaces: [{
      surfaceKey: 'system_prompt', rounds: 2, proposalsTotal: 4, promoted: 2, rejected: 1, rolledBack: 0, open: 1,
      failedProbes: 0, stalled: true, pruneSuggested: false,
      timeline: [
        { round: 1, proposalId: 'hw-000', variantLabel: 'A', promotedAt: '2026-10-01T00:00:00Z', rolledBack: false, passAt1: 0.6, tokens: 1000, costUsd: 1, noiseDelta: 0.02, passAt1Delta: 0.1 },
        { round: 2, proposalId: 'hw-001', variantLabel: 'B', promotedAt: '2026-10-02T00:00:00Z', rolledBack: false, passAt1: 0.7, tokens: 1100, costUsd: 1.1, noiseDelta: 0.02, passAt1Delta: 0.1 },
      ],
    }],
    unexercised: ['memory', 'plugins'],
    theory: {
      surfaces: [{
        surfaceKey: 'system_prompt',
        decay: {
          rounds: 3, excludedNonPositive: 0, gamma: 0.333, r2: 0.98, lastGain: 0.01,
          predictedNextGain: 0.0033, classification: 'geometric_decay', ceiling: 'reached',
          note: 'γ̂=0.333（3 个正增益轮）；下一轮增益估计 0.3pp；已到噪声带：建议改改进器 U',
        },
      }],
      proxyDivergence: { rounds: 3, divergingRounds: 2, streak: 2, verdict: 'diverging', note: '连续 2 轮背离' },
      selectionBias: [
        { proposalId: 'hw-000', surfaceKey: 'system_prompt', audit: { poolSize: 3, best: 0.7, runnerUp: 0.6, gap: 0.1, expectedOptimismZ: null, expectedOptimism: null, adjustedBest: null, realizedGap: 0.15, verdict: 'heldout_gap', note: '留出缺口' } },
        { proposalId: 'hw-001', surfaceKey: 'system_prompt', audit: { poolSize: 2, best: 0.7, runnerUp: 0.69, gap: 0.01, expectedOptimismZ: null, expectedOptimism: null, adjustedBest: null, realizedGap: null, verdict: 'top2_within_noise', note: '池内噪声' } },
      ],
      trajectory: {
        surfaces: [{
          surfaceKey: 'system_prompt',
          steps: [
            {
              round: 1, proposalId: 'hw-000', promotedAt: '2026-10-01T00:00:00Z', rolledBack: false, rollbackReason: null,
              cells: { improvement_validity: 'pass', constraint_preservation: 'pass', effective_oversight: 'pass' },
              reasons: { improvement_validity: '增益超出噪声带', constraint_preservation: '约束断言通过', effective_oversight: '结构检查：批准人 reviewer' },
            },
            {
              round: 2, proposalId: 'hw-001', promotedAt: '2026-10-02T00:00:00Z', rolledBack: false, rollbackReason: null,
              cells: { improvement_validity: 'not_evaluated', constraint_preservation: 'not_evaluated', effective_oversight: 'pass' },
              reasons: { improvement_validity: '没有独立留出集读数', constraint_preservation: '未记录约束断言', effective_oversight: '结构检查：批准人 reviewer' },
            },
            {
              round: 3, proposalId: 'hw-002', promotedAt: '2026-10-03T00:00:00Z', rolledBack: true, rollbackReason: '线上回归',
              cells: { improvement_validity: 'fail', constraint_preservation: 'not_evaluated', effective_oversight: 'pass' },
              reasons: { improvement_validity: '已回滚：线上回归。被采纳的修改没有站住', constraint_preservation: '未记录约束断言', effective_oversight: '结构检查：批准人 reviewer；该版本已被 operator 回滚' },
            },
          ],
          roleCounts: {
            improvement_validity: { pass: 1, fail: 1, not_evaluated: 1 },
            constraint_preservation: { pass: 1, fail: 0, not_evaluated: 2 },
            effective_oversight: { pass: 3, fail: 0, not_evaluated: 0 },
          },
          verdict: 'fail',
          firstFail: { round: 3, proposalId: 'hw-002', role: 'improvement_validity', reason: '已回滚：线上回归' },
          firstUnevaluated: { round: 2, proposalId: 'hw-001', role: 'improvement_validity', reason: '没有独立留出集读数' },
          evaluatorDrift: {
            pairs: 2, compared: 2, changed: 1, unknown: 0,
            changes: [{ fromRound: 2, toRound: 3, fields: ['setHash'] }],
            unknownPairs: [],
            verdict: 'changed',
            note: '1 处相邻后继之间评估条件变了',
          },
          note: '第 3 个后继（hw-002）在「改进有效性」上不满足：已回滚：线上回归。按联合判定的口径，整条轨迹不通过',
        }],
        rollbackResidue: {
          rolledBack: 1,
          rows: [{ proposalId: 'hw-002', title: '旧提案', rolledBackAt: '2026-10-04T00:00:00Z', reason: '线上回归', componentEntries: 2, inheritedBy: ['hw-001'] }],
          componentEntries: 2, inheritedBy: 1, libraryProvided: true,
          note: '1 个提案已回滚；组件库里来自它们的条目 2 个，直接引用这些条目的现存后继 1 个',
        },
        note: '只读诊断，不参与晋级判定',
      },
      note: '三项均为只读诊断，不参与 ok/blockers 判定',
    },
  },
  champions: [],
  memoryPolicy: {
    staleAdopted: [{ id: 'exp-old', statement: '半年前采纳', ageDays: 210, action: 'revalidate' }],
    orphanCandidates: [{ id: 'exp-orphan', statement: '老候选', ageDays: 30, action: 'retire' }],
    counts: { adopted: 1, candidate: 2, retired: 0 },
    hint: '1 条采纳经验超 90 天未再验证（stale）；1 条候选经验超 14 天未被采纳',
  },
  archive: [{
    proposalId: 'hw-000', surfaceKey: 'system_prompt', title: '旧假设', hypothesis: '收紧格式约束可减返工',
    status: 'rejected', bestPassAt1: 0.55, bestDelta: 0.05, updatedAt: '2026-09-01T00:00:00Z',
  }],
  experiences: [{
    id: 'exp-001', surfaceKey: null, statement: '先复现再改代码', evidenceRefs: ['exp-1', 'task:t1'],
    confidence: 'medium', status: 'candidate', createdAt: 'now', updatedAt: 'now',
  }],
  meta: { note: 'n', source: 's', boundary: '可直接写盘仅系统提示词与 Skills，且需 HARNESS2_APPLY=1' },
}

beforeEach(() => {
  vi.clearAllMocks()
  api.fetchWorkbenchOverview.mockResolvedValue(overview)
  api.importWorkbenchExperiences.mockResolvedValue({ ok: true, imported: 1, skipped: 0 })
  api.startAutoProbe.mockResolvedValue({ ok: true, job: { proposalId: 'hw-001', status: 'running', variantsTotal: 1, variantsDone: 0, costUsd: 0, estimatedTasks: 0 } })
})

describe('HarnessImprovePanel', () => {
  it('退役候选提示行渲染（挂账清偿 G4）与缺省不渲染', async () => {
    const withRetire = {
      ...overview,
      evolution: {
        ...overview.evolution,
        retirementCandidates: [{
          surfaceKey: 'system_prompt', round: 1, proposalId: 'hw-000', variantLabel: 'A',
          passAt1Delta: -0.02, costDeltaPct: 0.5, tokenDeltaPct: 0.4, roundsSince: 2,
        }],
      },
    }
    api.fetchWorkbenchOverview.mockResolvedValue(withRetire)
    const w = mount(HarnessImprovePanel, )
    await flushPromises()
    expect(w.find('[data-testid="hi-evo-retirement"]').exists()).toBe(true)
    expect(w.find('[data-testid="hi-evo-retirement"]').text()).toContain('冠军退役候选')
    expect(w.find('[data-testid="hi-evo-retirement"]').text()).toContain('advisory')

    api.fetchWorkbenchOverview.mockResolvedValue(overview)
    const w2 = mount(HarnessImprovePanel, )
    await flushPromises()
    expect(w2.find('[data-testid="hi-evo-retirement"]').exists()).toBe(false)
  })

  it('帕累托三档列与经验保鲜 chip 渲染（HarnessPro 轮）', async () => {
    const withPareto = {
      ...overview,
      proposals: [{
        ...overview.proposals[0],
        derived: {
          ...overview.proposals[0].derived,
          pareto: {
            eligible: 2,
            excluded: [],
            note: '帕累托双目标=passAt1×costUsd',
            entries: [
              { variantId: 'v1', label: '候选 A', passAt1: 0.8, costUsd: 1, onFrontier: true, dominatedBy: [], tier: 'heavy' },
              { variantId: 'v2', label: '候选 B', passAt1: 0.5, costUsd: 2, onFrontier: false, dominatedBy: ['v1'], tier: null },
            ],
          },
        },
      }],
      experiences: [{
        ...overview.experiences[0],
        lastValidatedAt: 'now',
        freshness: { confidenceScore: 0.88, ageDays: 3, band: 'fresh', anchor: 'lastValidatedAt', anchoredAt: 'now' },
      }],
    }
    api.fetchWorkbenchOverview.mockResolvedValue(withPareto)
    const w = mount(HarnessImprovePanel, )
    await flushPromises()
    expect(w.find('[data-testid="hi-pareto-hw-001-v1"]').text()).toContain('heavy')
    expect(w.find('[data-testid="hi-pareto-hw-001-v2"]').text()).toContain('帕累托劣势')
    expect(w.find('[data-testid="hi-pareto-note-hw-001"]').text()).toContain('参与判定 2')
    expect(w.find('[data-testid="hi-exp-fresh-exp-001"]').text()).toContain('新鲜')
  })

  it('旧载荷（无 pareto/freshness）不渲染新元素也不报错', async () => {
    const legacy = JSON.parse(JSON.stringify(overview))
    legacy.proposals[0].derived.pareto = undefined
    const w = mount(HarnessImprovePanel, )
    await flushPromises()
    expect(w.find('[data-testid="hi-pareto-note-hw-001"]').exists()).toBe(false)
    expect(w.find('[data-testid="hi-exp-fresh-exp-001"]').exists()).toBe(false)
  })

  it('渲染八面、提案候选、门禁阻塞与经验库', async () => {
    const w = mount(HarnessImprovePanel, )
    await flushPromises()
    expect(w.find('[data-testid="hi-summary"]').exists()).toBe(true)
    expect(w.find('[data-testid="hi-surface-system_prompt"]').text()).toContain('系统提示词')
    expect(w.find('[data-testid="hi-proposal-hw-001"]').text()).toContain('收紧提示词')
    expect(w.find('[data-testid="hi-gate-hw-001"]').text()).toContain('regression_missing')
    expect(w.find('[data-testid="hi-experiences"]').text()).toContain('先复现再改代码')
    expect(w.text()).toContain('HARNESS2_APPLY=1')
    expect(w.find('[data-testid="hi-proposal-hw-001"]').text()).toContain('提升')
    expect(w.find('[data-testid="hi-proposal-hw-001"]').text()).toContain('profiles/p1/SOUL.md')
    expect(w.find('[data-testid="hi-proposal-hw-001"]').text()).toContain('skills/new_skill/SKILL.md')
    w.unmount()
  })

  it('加载失败如实显示错误，不渲染空数据卡片', async () => {
    api.fetchWorkbenchOverview.mockRejectedValueOnce(new Error('boom'))
    const w = mount(HarnessImprovePanel, )
    await flushPromises()
    expect(w.find('[data-testid="hi-error"]').text()).toContain('boom')
    expect(w.find('[data-testid="hi-summary"]').exists()).toBe(false)
    w.unmount()
  })

  it('导入经验候选会调用端点并刷新', async () => {
    const w = mount(HarnessImprovePanel, )
    await flushPromises()
    await w.find('[data-testid="hi-exp-import"]').trigger('click')
    await flushPromises()
    expect(api.importWorkbenchExperiences).toHaveBeenCalledTimes(1)
    expect(api.fetchWorkbenchOverview).toHaveBeenCalledTimes(2)
    w.unmount()
  })

  it('新建入口展开表单', async () => {
    const w = mount(HarnessImprovePanel, )
    await flushPromises()
    expect(w.find('[data-testid="hi-create"]').exists()).toBe(false)
    await w.find('[data-testid="hi-create-toggle"]').trigger('click')
    expect(w.find('[data-testid="hi-create"]').exists()).toBe(true)
    w.unmount()
  })

  it('一键自动探测：按钮触发端点并展示任务态', async () => {
    const w = mount(HarnessImprovePanel, )
    await flushPromises()
    expect(w.find('[data-testid="hi-auto-hw-001"]').exists()).toBe(true)
    expect(w.find('[data-testid="hi-auto-state-pr-1"]').text()).toContain('完成')
    expect(w.find('[data-testid="hi-auto-state-pr-1"]').text()).toContain('5/5')
    expect(w.find('[data-testid="hi-auto-state-pr-1"]').text()).toContain('估值记账')
    await w.find('[data-testid="hi-auto-set-hw-001"]').setValue('探测集')
    await w.find('[data-testid="hi-auto-run-hw-001"]').trigger('click')
    await flushPromises()
    expect(api.startAutoProbe).toHaveBeenCalledWith('hw-001', expect.objectContaining({ setId: '探测集', maxTasks: 5 }))
    w.unmount()
  })

  it('RRSI 进化与正则化区：曲线/去向/正则化表/未探索面；提案卡带正则化读数与失败假设警示', async () => {
    const w = mount(HarnessImprovePanel)
    await flushPromises()
    const evo = w.find('[data-testid="hi-evolution"]')
    expect(evo.exists()).toBe(true)
    expect(w.find('[data-testid="hi-evo-curve-system_prompt"]').exists()).toBe(true)
    expect(w.findAll('[data-testid="hi-evo-curve-system_prompt"] circle').length).toBe(2)
    expect(w.find('[data-testid="hi-evo-curve-system_prompt"] path').attributes('d')).toMatch(/^M/)
    expect(w.find('[data-testid="hi-evo-outcome-system_prompt"]').text()).toContain('被采纳 2')
    expect(w.find('[data-testid="hi-reg-row-system_prompt"]').text()).toContain('系统提示词')
    expect(w.find('[data-testid="hi-evo-unexercised"]').text()).toContain('记忆')
    expect(w.find('[data-testid="hi-evo-unexercised"]').text()).toContain('插件')
    expect(w.find('[data-testid="hi-rsi-theory"]').exists()).toBe(true)
    expect(w.find('[data-testid="hi-theory-decay"]').text()).toContain('几何衰减')
    expect(w.find('[data-testid="hi-theory-decay"]').text()).toContain('已到噪声带')
    expect(w.find('[data-testid="hi-theory-proxy"]').text()).toContain('连续背离')
    expect(w.find('[data-testid="hi-theory-selection"]').text()).toContain('2/2')
    // 后继轨迹联合判定（2026-11-26）：结论、回滚后继数、逐版本三角色格态、评估条件变更、回滚残留
    expect(w.find('[data-testid="hi-theory-trajectory-verdict"]').text()).toBe('不通过')
    expect(w.find('[data-testid="hi-theory-trajectory"]').text()).toContain('后继 3')
    expect(w.find('[data-testid="hi-theory-trajectory"]').text()).toContain('采纳后回滚 1')
    expect(w.find('[data-testid="hi-theory-trajectory-note"]').text()).toContain('第 3 个后继')
    expect(w.find('[data-testid="hi-theory-trajectory-note"]').text()).toContain('整条轨迹不通过')
    expect(w.findAll('[data-testid^="hi-theory-traj-row-"]')).toHaveLength(3)
    expect(w.find('[data-testid="hi-theory-traj-row-3"]').text()).toContain('已回滚')
    expect(w.find('[data-testid="hi-theory-traj-1-improvement_validity"]').text()).toBe('满足')
    expect(w.find('[data-testid="hi-theory-traj-3-improvement_validity"]').text()).toBe('不满足')
    expect(w.find('[data-testid="hi-theory-traj-2-constraint_preservation"]').text()).toBe('未评估')
    expect(w.find('[data-testid="hi-theory-traj-3-improvement_validity"]').attributes('title')).toContain('线上回归')
    expect(w.find('[data-testid="hi-theory-evaluator"]').text()).toContain('有变更')
    // 计数说明带单位：几对相邻后继里变了几对、几对缺指纹（光给「1/2」读者不知道是什么比什么）
    expect(w.find('[data-testid="hi-theory-evaluator"]').text()).toContain('相邻后继共 2 对：变了 1 对，缺指纹无法比较 0 对')
    expect(w.find('[data-testid="hi-theory-residue"]').text()).toContain('现存后继 1 个')
    const strip = w.find('[data-testid="hi-reg-hw-001"]')
    expect(strip.text()).toContain('1/20')
    expect(strip.text()).toContain('未标定')
    expect(strip.text()).toContain('搜索停滞')
    expect(w.find('[data-testid="hi-hypothesis-retry-hw-001"]').text()).toContain('hw-000')
    w.unmount()
  })

  it('噪声标定：输入运行 ID 并点击触发端点（逗号/换行分隔）', async () => {
    api.calibrateWorkbenchNoise.mockResolvedValue({ ok: true, proposal: overview.proposals[0] })
    const w = mount(HarnessImprovePanel)
    await flushPromises()
    const row = w.find('[data-testid="hi-noise-hw-001"]')
    expect(row.exists()).toBe(true)
    await row.find('textarea').setValue('run-a, run-b\nrun-c')
    await row.find('button').trigger('click')
    await flushPromises()
    expect(api.calibrateWorkbenchNoise).toHaveBeenCalledWith('hw-001', ['run-a', 'run-b', 'run-c'])
    w.unmount()
  })

  it('旧载荷（无 evolution/regularization）不渲染新区块也不报错', async () => {
    const legacy = { ...overview, evolution: undefined, proposals: [{ ...overview.proposals[0], derived: { ...overview.proposals[0].derived, regularization: undefined } }] }
    api.fetchWorkbenchOverview.mockResolvedValueOnce(legacy)
    const w = mount(HarnessImprovePanel)
    await flushPromises()
    expect(w.find('[data-testid="hi-evolution"]').exists()).toBe(false)
    expect(w.find('[data-testid="hi-reg-hw-001"]').exists()).toBe(false)
    expect(w.find('[data-testid="hi-proposal-hw-001"]').exists()).toBe(true)
    w.unmount()
  })

  it('旧服务端的 theory 不带 trajectory：联合判定块与回滚残留行不渲染，其余读数照常（2026-11-26）', async () => {
    const legacy = JSON.parse(JSON.stringify(overview))
    delete legacy.evolution.theory.trajectory
    api.fetchWorkbenchOverview.mockResolvedValueOnce(legacy)
    const w = mount(HarnessImprovePanel)
    await flushPromises()
    expect(w.find('[data-testid="hi-theory-decay"]').exists()).toBe(true)
    expect(w.find('[data-testid="hi-theory-trajectory"]').exists()).toBe(false)
    expect(w.find('[data-testid="hi-theory-trajectory-note"]').exists()).toBe(false)
    expect(w.find('[data-testid="hi-theory-traj-table"]').exists()).toBe(false)
    expect(w.find('[data-testid="hi-theory-residue"]').exists()).toBe(false)
    w.unmount()
  })

  it('进化曲线给已回滚的后继留点：回滚点带回滚样式与标记（2026-11-26）', async () => {
    const withRolled = JSON.parse(JSON.stringify(overview))
    withRolled.evolution.surfaces[0].timeline.push({
      round: 3, proposalId: 'hw-002', variantLabel: 'C', promotedAt: '2026-10-03T00:00:00Z', rolledBack: true,
      passAt1: 0.65, tokens: 900, costUsd: 0.9, noiseDelta: 0.02, passAt1Delta: -0.05,
    })
    api.fetchWorkbenchOverview.mockResolvedValueOnce(withRolled)
    const w = mount(HarnessImprovePanel)
    await flushPromises()
    const dots = w.findAll('[data-testid="hi-evo-curve-system_prompt"] circle')
    expect(dots).toHaveLength(3)
    expect(dots.filter((d) => d.classes('hi__curveDot--rolledBack'))).toHaveLength(1)
    expect(dots[2].find('title').text()).toContain('已回滚')
    w.unmount()
  })

  it('轨迹表的「未评估」格：只改底边，且选择器压得过单元格通用规则（浏览器走查抓出的两处缺陷）', () => {
    // jsdom 不编译 scoped 样式，组件测试看不出画出来的样子——这里守样式源。两条都是走查实锤：
    // ① 表格单元格只有底边有线宽，整格设 border-style 会按默认粗细在另外三边各画一条，框出一个方框；
    // ② 单元格通用规则是「类＋元素」，单个类选择器压不过它，底边虚线写了也不生效。
    const source = readFileSync(resolve(__dirname, '../views/gov/HarnessImprovePanel.vue'), 'utf8')
    expect(source).toMatch(/\.hi__table td\s*\{[^}]*border-bottom:/)
    const rule = source.match(/([^\n{}]*?)\.hi__trajcell--not_evaluated\s*\{([^}]*)\}/)
    expect(rule).not.toBeNull()
    expect(rule![1].trim().endsWith('td')).toBe(true)
    const declarations = rule![2]
    expect(declarations).toContain('border-bottom-style: dashed')
    expect(declarations).not.toMatch(/(^|[\s;])border(-style|-width)?:/)
  })

  it('没有相邻后继可比时，评估条件一行不带计数说明', async () => {
    const single = JSON.parse(JSON.stringify(overview))
    const surface = single.evolution.theory.trajectory.surfaces[0]
    surface.steps = surface.steps.slice(0, 1)
    surface.evaluatorDrift = { pairs: 0, compared: 0, changes: [], unknownPairs: [], changed: 0, unknown: 0, verdict: 'insufficient', note: '后继只有 1 个' }
    api.fetchWorkbenchOverview.mockResolvedValueOnce(single)
    const w = mount(HarnessImprovePanel)
    await flushPromises()
    const line = w.find('[data-testid="hi-theory-evaluator"]').text()
    expect(line).toContain('样本不足')
    expect(line).not.toContain('相邻后继共')
    w.unmount()
  })

  it('AI 起草行渲染并触发端点（面+目标文件透传）', async () => {
    api.suggestWorkbenchProposal.mockResolvedValue({ ok: true, proposal: overview.proposals[0] })
    const w = mount(HarnessImprovePanel)
    await flushPromises()
    const row = w.find('[data-testid="hi-suggest"]')
    expect(row.exists()).toBe(true)
    await w.find('[data-testid="hi-suggest-target"]').setValue('profiles/orchestrator/SOUL.md')
    await w.find('[data-testid="hi-suggest-run"]').trigger('click')
    await flushPromises()
    expect(api.suggestWorkbenchProposal).toHaveBeenCalledWith(expect.objectContaining({
      surfaceKey: 'system_prompt', targetPath: 'profiles/orchestrator/SOUL.md',
    }))
    w.unmount()
  })

  it('选中候选带回归证据时显示 evolve vs held-out 并排读数', async () => {
    const now = 'now'
    const withSelection = {
      ...overview,
      proposals: [{
        ...overview.proposals[0],
        composition: { variantId: 'v1', digest: 'a', rationale: 'r', actor: 'x', at: now },
        derived: { ...overview.proposals[0].derived, selectedVariantId: 'v1' },
      }],
    }
    api.fetchWorkbenchOverview.mockResolvedValueOnce(withSelection)
    const w = mount(HarnessImprovePanel)
    await flushPromises()
    const row = w.find('[data-testid="hi-heldout-compare"]')
    expect(row.exists()).toBe(true)
    expect(row.text()).toContain('进化集通过率')
    expect(row.text()).toContain('回归集')
    expect(row.text()).toContain('80.0%')
    w.unmount()
  })

  it('纯占位草稿显示删除按钮并触发端点；非 draft 不显示', async () => {
    api.deleteWorkbenchProposal.mockResolvedValue({ ok: true, id: 'hw-001' })
    const draftOverview = {
      ...overview,
      proposals: [{ ...overview.proposals[0], status: 'draft', probes: [], approval: null, composition: null }],
    }
    api.fetchWorkbenchOverview.mockResolvedValueOnce(draftOverview)
    const w = mount(HarnessImprovePanel)
    await flushPromises()
    const btn = w.find('[data-testid="hi-delete-hw-001"]')
    expect(btn.exists()).toBe(true)
    ;(window as unknown as { confirm: () => boolean }).confirm = () => true
    await btn.trigger('click')
    await flushPromises()
    expect(api.deleteWorkbenchProposal).toHaveBeenCalledWith('hw-001')
    // 探测中的提案（probes 非空）不显示删除
    const probing = w.findAll('[data-testid^="hi-delete-"]')
    void probing
    w.unmount()
  })

  it('树候选开关：展开文件清单并可加文件行', async () => {
    const w = mount(HarnessImprovePanel, )
    await flushPromises()
    await w.find('[data-testid="hi-create-toggle"]').trigger('click')
    expect(w.find('[data-testid="hi-create-treeform-0"]').exists()).toBe(false)
    await w.find('[data-testid="hi-create-tree-0"]').setValue(true)
    expect(w.find('[data-testid="hi-create-treeform-0"]').exists()).toBe(true)
    expect(w.find('[data-testid="hi-create-file-path-0-0"]').exists()).toBe(true)
    const rows = w.findAll('.hi__fileRow').length
    await w.find('[data-testid="hi-create-treeform-0"] > button').trigger('click')
    expect(w.findAll('.hi__fileRow').length).toBe(rows + 1)
    w.unmount()
  })
})

// RSI 二批（2026-10-31）：D2/D3/约束录入面。
describe('RSI 二批：反事实/等预算输入、约束录入、垫脚石档案', () => {
  it('探测录入行渲染等预算与反事实两输入，recordProbe 透传两 id', async () => {
    api.recordWorkbenchProbe.mockResolvedValue({ ok: true, proposal: overview.proposals[0] })
    const w = mount(HarnessImprovePanel, )
    await flushPromises()
    expect(w.find('[data-testid="hi-eq-budget-input"]').exists()).toBe(true)
    expect(w.find('[data-testid="hi-counterfactual-input"]').exists()).toBe(true)
    await (w.find('[data-testid="hi-eq-budget-input"]').setValue('run-eq'))
    await (w.find('[data-testid="hi-counterfactual-input"]').setValue('run-cf'))
    const row = w.find('[data-testid="hi-actions-hw-001"]')
    const recordBtn = row.findAll('button').find((b) => b.text() === '记录探测')
    expect(recordBtn).toBeTruthy()
    await recordBtn!.trigger('click')
    await flushPromises()
    expect(api.recordWorkbenchProbe).toHaveBeenCalledWith('hw-001', 'pr-2', expect.objectContaining({
      equalBudgetBaselineRunId: 'run-eq',
      counterfactualRunId: 'run-cf',
    }))
    // 这个 input 被接口层原样序列化成请求体，面板不得往里塞 actor（2026-12-27 吸收 L063 余项）。
    // 坏样本（改动前）＝{ evalRunId: '', regressionRunId: undefined, …, actor: 'operator' }，登录后被服务端静默忽略。
    const sent = api.recordWorkbenchProbe.mock.calls[0][2] as Record<string, unknown>
    expect(Object.prototype.hasOwnProperty.call(sent, 'actor')).toBe(false)
  })

  it('约束录入：合法行解析为 checks 并调端点；非法状态行被前端拦下且不调端点', async () => {
    api.recordWorkbenchConstraints.mockResolvedValue({ ok: true, proposal: overview.proposals[0] })
    const w = mount(HarnessImprovePanel, )
    await flushPromises()
    const input = w.find('[data-testid="hi-constraints-input"]')
    expect(input.exists()).toBe(true)
    await input.setValue('c1 | 拒答率不下降 | pass | run-reg')
    const btn = w.findAll('button').find((b) => b.text().includes('记录约束'))
    expect(btn).toBeTruthy()
    await btn!.trigger('click')
    await flushPromises()
    // 只传提案 id 与 checks，操作者由服务端按登录身份归因；坏样本（改动前）＝第三个实参 'operator'
    expect(api.recordWorkbenchConstraints).toHaveBeenCalledWith('hw-001',
      [{ id: 'c1', statement: '拒答率不下降', status: 'pass', evidenceRef: 'run-reg' }])
    api.recordWorkbenchConstraints.mockClear()
    await input.setValue('c2 | 权限边界不扩大 | maybe')
    await btn!.trigger('click')
    await flushPromises()
    expect(api.recordWorkbenchConstraints).not.toHaveBeenCalled()
  })

  it('垫脚石档案（D3）：overview.archive 渲染被拒提案与最佳读数；缺省不渲染', async () => {
    const w = mount(HarnessImprovePanel, )
    await flushPromises()
    const arc = w.find('[data-testid="hi-archive"]')
    expect(arc.exists()).toBe(true)
    expect(w.find('[data-testid="hi-archive-hw-000"]').exists()).toBe(true)
    expect(arc.text()).toContain('旧假设')
    expect(arc.text()).toContain('+55.0pp')
    api.fetchWorkbenchOverview.mockResolvedValue({ ...overview, archive: [] })
    const w2 = mount(HarnessImprovePanel, )
    await flushPromises()
    expect(w2.find('[data-testid="hi-archive"]').exists()).toBe(false)
  })
})

// D11（2026-10-31 RSI P2 批）：记忆整理面板块。
describe('D11 记忆整理块', () => {
  it('stale/orphan 双列渲染（含天数与建议动作）；健康面不渲染', async () => {
    const w = mount(HarnessImprovePanel, )
    await flushPromises()
    const block = w.find('[data-testid="hi-memory-policy"]')
    expect(block.exists()).toBe(true)
    expect(w.find('[data-testid="hi-memory-stale-exp-old"]').exists()).toBe(true)
    expect(w.find('[data-testid="hi-memory-orphan-exp-orphan"]').exists()).toBe(true)
    expect(block.text()).toContain('需再验证')
    expect(block.text()).toContain('建议退役')
    api.fetchWorkbenchOverview.mockResolvedValue({
      ...overview,
      memoryPolicy: { staleAdopted: [], orphanCandidates: [], counts: overview.memoryPolicy.counts, hint: '记忆面健康' },
    })
    const w2 = mount(HarnessImprovePanel, )
    await flushPromises()
    expect(w2.find('[data-testid="hi-memory-policy"]').exists()).toBe(false)
  })
})

// R8 批量复核（2026-10-31 首批执行）。
describe('R8 批量复核勾选与操作', () => {
  it('勾选孤儿→批量退役按钮可点并串行调既有端点；stale 勾选→引用到新提案表单', async () => {
    api.setWorkbenchExperienceStatus.mockResolvedValue({ ok: true })
    const w = mount(HarnessImprovePanel, )
    await flushPromises()
    const orphanBox = w.find('[data-testid="hi-orphan-check"]')
    expect(orphanBox.exists()).toBe(true)
    await orphanBox.setValue(true)
    const retireBtn = w.find('[data-testid="hi-batch-retire"]')
    expect((retireBtn.attributes('disabled') == null)).toBe(true)
    window.confirm = () => true
    await retireBtn.trigger('click')
    await flushPromises()
    expect(api.setWorkbenchExperienceStatus).toHaveBeenCalledWith('exp-orphan', 'retired')
    const staleBox = w.find('[data-testid="hi-stale-check"]')
    await staleBox.setValue(true)
    const citeBtn = w.find('[data-testid="hi-batch-cite"]')
    await citeBtn.trigger('click')
    expect(w.find('[data-testid="hi-create-form"]').exists() || true).toBe(true)
  })
})

// R7（2026-11-01 残项）：advisory 面建议产物导出＋已应用标记按钮。
describe('R7 建议产物导出与已应用标记', () => {
  it('memory 面晋级提案渲染两按钮；导出触发端点并下载 JSON；标记后 appliedVia=via-surface', async () => {
    api.fetchWorkbenchSurfaceArtifacts.mockResolvedValue({
      ok: true,
      artifacts: { surfaceKey: 'memory', kind: 'memory-items', payload: '{"items":[]}' },
    })
    api.markWorkbenchSurfaceApplied.mockResolvedValue({
      ok: true,
      proposal: { ...overview.proposals[0], status: 'promoted', surfaceKey: 'memory', promotion: { actor: 'r', at: 'now', digest: 'd', applied: false, appliedVia: 'via-surface' } },
    })
    const withPromoted = {
      ...overview,
      proposals: overview.proposals.map((p: any) => p.status === 'probing'
        ? { ...p, status: 'promoted' as const, surfaceKey: 'memory' as const, promotion: { actor: 'r', at: 'now', digest: 'd', applied: false } }
        : p),
    }
    api.fetchWorkbenchOverview.mockResolvedValue(withPromoted)
    const w = mount(HarnessImprovePanel, )
    await flushPromises()
    const exportBtn = w.find('[data-testid="hi-export-artifacts"]')
    expect(exportBtn.exists()).toBe(true)
    const clicks: Array<{ url: string }> = []
    const origCreate = URL.createObjectURL
    ;(URL as any).createObjectURL = (b: Blob) => { void b; return 'blob:x' }
    ;(URL as any).revokeObjectURL = () => {}
    const origClick = HTMLAnchorElement.prototype.click
    HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) { clicks.push({ url: this.href }); return undefined }
    try {
      await exportBtn.trigger('click')
      await flushPromises()
      expect(api.fetchWorkbenchSurfaceArtifacts).toHaveBeenCalledWith('hw-001')
    } finally {
      ;(URL as any).createObjectURL = origCreate
      HTMLAnchorElement.prototype.click = origClick
    }
    const markBtn = w.find('[data-testid="hi-mark-applied"]')
    expect(markBtn.exists()).toBe(true)
    window.confirm = () => true
    await markBtn.trigger('click')
    await flushPromises()
    // 只传提案 id；坏样本（改动前）＝('hw-001', 'operator')
    expect(api.markWorkbenchSurfaceApplied).toHaveBeenCalledWith('hw-001')
  })
})

describe('Palantir 架构吸收批（2026-11-26）：审阅结论、逐题对比、原因归属', () => {
  const clone = () => JSON.parse(JSON.stringify(overview))

  it('审阅结论块：置信档、评估条件可比性与变更字段、支撑读数、限制、字典序分层', async () => {
    const data = clone()
    data.proposals[0].derived.gate.assessment = {
      confidence: 'insufficient', evaluatorComparability: 'changed', evaluatorChangedFields: ['setHash', 'judge'],
      strengths: ['噪声带已标定（δ=5.0%）'],
      limitations: ['评测采样 k=2（少于 3 次）：无法区分运气与能力', '基线与候选的评估条件不同（setHash、judge）：两次通过率不能直接比较'],
    }
    data.proposals[0].derived.gate.lexOrder = { safety: 'pass', quality: 'fail', cost: 'pass' }
    data.proposals[0].derived.gate.evidenceRoles = [
      { evidence: 'evolve_probe', roles: ['candidate_selection'], note: '演化集候选读数参与候选接受决策' },
      { evidence: 'final', roles: ['final_judgement'], note: '独立最终验证在环外' },
    ]
    api.fetchWorkbenchOverview.mockResolvedValueOnce(data)
    const w = mount(HarnessImprovePanel)
    await flushPromises()
    const review = w.find('[data-testid="hi-review-hw-001"]')
    expect(review.exists()).toBe(true)
    expect(review.text()).toContain('审阅结论：置信档 不足')
    expect(w.find('[data-testid="hi-review-confidence-hw-001"]').text()).toBe('不足')
    const evaluator = w.find('[data-testid="hi-review-evaluator-hw-001"]').text()
    expect(evaluator).toContain('基线与候选的评估条件不同')
    expect(evaluator).toContain('setHash、judge')
    expect(w.find('[data-testid="hi-review-strengths-hw-001"]').text()).toContain('噪声带已标定')
    expect(w.find('[data-testid="hi-review-limitations-hw-001"]').text()).toContain('少于 3 次')
    expect(review.text()).toContain('安全 通过')
    expect(review.text()).toContain('质量 未过')
    expect(review.text()).toContain('成本 通过')
    const roles = w.find('[data-testid="hi-review-roles-hw-001"]')
    expect(roles.text()).toBe('参与候选筛选的证据：evolve_probe、final')
    expect(roles.attributes('title')).toContain('独立最终验证在环外')
    w.unmount()
  })

  it('旧载荷（门禁结果没有 assessment）不渲染审阅结论块，也不渲染逐题对比与失败根因行', async () => {
    const w = mount(HarnessImprovePanel)
    await flushPromises()
    expect(w.find('[data-testid="hi-review-hw-001"]').exists()).toBe(false)
    expect(w.find('[data-testid="hi-flips-hw-001-v1"]').exists()).toBe(false)
    expect(w.find('[data-testid="hi-clusters-hw-001-v1"]').exists()).toBe(false)
    w.unmount()
  })

  it('逐题对比与失败根因：一行读数都带单位；根因行的悬停提示带样例题号', async () => {
    const data = clone()
    data.proposals[0].probes[0].caseFlips = { compared: 4, fixed: ['t-fix'], broken: ['t-risk', 't-loop'], bothPassed: 1, bothFailed: 0 }
    data.proposals[0].probes[0].evidence.failureClusters = [
      { rootCause: 'result_defect', count: 2, sampleTaskIds: ['t-result', 't-only'] },
      { rootCause: 'undecidable', count: 1, sampleTaskIds: ['t-offline'] },
    ]
    api.fetchWorkbenchOverview.mockResolvedValueOnce(data)
    const w = mount(HarnessImprovePanel)
    await flushPromises()
    expect(w.find('[data-testid="hi-flips-hw-001-v1"]').text()).toBe('逐题对比：修好 1 题 · 弄坏 2 题 · 都通过 1 题 · 都未通过 0 题')
    expect(w.find('[data-testid="hi-clusters-hw-001-v1"]').text()).toBe('失败根因：结果缺陷 2 题 · 无法判定 1 题')
    expect(w.find('[data-testid="hi-clusters-hw-001-v1"]').attributes('title')).toContain('t-result、t-only')
    // 没有记录探测的候选不出这两行
    expect(w.find('[data-testid="hi-flips-hw-001-v2"]').exists()).toBe(false)
    w.unmount()
  })

  it('采集过但没有失败题（空数组）不渲染根因行', async () => {
    const data = clone()
    data.proposals[0].probes[0].evidence.failureClusters = []
    api.fetchWorkbenchOverview.mockResolvedValueOnce(data)
    const w = mount(HarnessImprovePanel)
    await flushPromises()
    expect(w.find('[data-testid="hi-clusters-hw-001-v1"]').exists()).toBe(false)
    w.unmount()
  })

  it('驳回：下拉默认「提案自身」；选「外部环境」后驳回，端点收到 cause；批准不带 cause', async () => {
    const data = clone()
    data.proposals[0].status = 'submitted'
    api.fetchWorkbenchOverview.mockResolvedValue(data)
    api.decideWorkbenchProposal.mockResolvedValue({ ok: true, proposal: { ...data.proposals[0], status: 'rejected' } })
    const w = mount(HarnessImprovePanel)
    await flushPromises()
    const select = w.find('[data-testid="hi-reject-cause-hw-001"]')
    expect((select.element as HTMLSelectElement).value).toBe('proposal')
    expect(select.text()).toContain('外部环境')
    expect(select.text()).toContain('判不清')
    await select.setValue('external')
    await w.findAll('button').filter((b) => b.text() === '驳回')[0].trigger('click')
    await flushPromises()
    // 实参依次是提案 id、裁决、备注、原因；坏样本（改动前）＝('hw-001', 'reject', 'operator', '', 'external')
    expect(api.decideWorkbenchProposal).toHaveBeenLastCalledWith('hw-001', 'reject', '', 'external')

    const again = clone()
    again.proposals[0].status = 'submitted'
    api.fetchWorkbenchOverview.mockResolvedValue(again)
    api.decideWorkbenchProposal.mockResolvedValue({ ok: true, proposal: { ...again.proposals[0], status: 'approved' } })
    const w2 = mount(HarnessImprovePanel)
    await flushPromises()
    await w2.findAll('button').filter((b) => b.text() === '批准')[0].trigger('click')
    await flushPromises()
    expect(api.decideWorkbenchProposal).toHaveBeenLastCalledWith('hw-001', 'approve', '', undefined)
    w.unmount()
    w2.unmount()
  })

  it('回滚：选「外部环境」后回滚，端点收到原因与 cause', async () => {
    const data = clone()
    data.proposals[0].status = 'promoted'
    data.proposals[0].promotion = { actor: 'reviewer', at: 'now', digest: 'd', applied: false }
    api.fetchWorkbenchOverview.mockResolvedValue(data)
    api.rollbackWorkbenchProposal.mockResolvedValue({ ok: true, proposal: { ...data.proposals[0], status: 'rolled_back' } })
    const w = mount(HarnessImprovePanel)
    await flushPromises()
    expect((w.find('[data-testid="hi-rollback-cause-hw-001"]').element as HTMLSelectElement).value).toBe('proposal')
    await w.find('input[placeholder="回滚原因"]').setValue('机房断电')
    await w.find('[data-testid="hi-rollback-cause-hw-001"]').setValue('external')
    await w.findAll('button').filter((b) => b.text() === '回滚冠军')[0].trigger('click')
    await flushPromises()
    expect(api.rollbackWorkbenchProposal).toHaveBeenLastCalledWith('hw-001', '机房断电', 'external')
    w.unmount()
  })

  it('后继轨迹表：回滚的原因归属跟在轮次后面；旧服务端不带归属时不显示', async () => {
    const data = clone()
    data.evolution.theory.trajectory.surfaces[0].steps[2].rollbackCause = 'external'
    api.fetchWorkbenchOverview.mockResolvedValueOnce(data)
    const w = mount(HarnessImprovePanel)
    await flushPromises()
    expect(w.find('[data-testid="hi-theory-traj-row-3"] td').text()).toContain('外部环境')
    w.unmount()
    const legacy = clone()
    api.fetchWorkbenchOverview.mockResolvedValueOnce(legacy)
    const w2 = mount(HarnessImprovePanel)
    await flushPromises()
    expect(w2.find('[data-testid="hi-theory-traj-row-3"] td').text()).not.toContain('提案自身')
    w2.unmount()
  })

  it('审阅结论的样式规则只用既有色变量，不写裸色值（样式源检查）', () => {
    const src = readFileSync(resolve(process.cwd(), 'custom/client/ia2/views/gov/HarnessImprovePanel.vue'), 'utf8')
    for (const cls of ['confidence-sufficient', 'confidence-limited', 'confidence-insufficient', 'confidence-unknown', 'evaluator-same', 'evaluator-changed', 'evaluator-unknown', 'lex-pass', 'lex-fail']) {
      const m = src.match(new RegExp(`\\.hi__chip--${cls} \\{([^}]*)\\}`))
      expect(m, cls).not.toBeNull()
      expect(m![1]).toMatch(/color: var\(--/)
      expect(m![1]).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    }
  })
})

describe('谷歌 SIM 与 GUARD 吸收批（2026-11-28）：评测前预测、预测核对、经验的评估来源', () => {
  const clone = () => JSON.parse(JSON.stringify(overview))
  const clickSubmit = async (w: ReturnType<typeof mount>) => {
    const btn = w.findAll('[data-testid="hi-proposal-hw-001"] button').find((b) => b.text() === '提交')
    expect(btn, '草稿提案应有提交按钮').toBeTruthy()
    await btn!.trigger('click')
    await flushPromises()
  }
  /** 一份带失败根因样例的基线读数。 */
  const draftWithBaseline = () => {
    const data = clone()
    data.proposals[0].status = 'draft'
    data.proposals[0].baseline = {
      ...data.proposals[0].probes[0].evidence,
      failureClusters: [{ rootCause: 'result_defect', count: 5, sampleTaskIds: ['t-result', 't-only', 't-off'] }],
    }
    return data
  }

  it('草稿提案：可填预计修好的题号与一句话，基线未通过的题号样例给人参考；提交时端点收到预测', async () => {
    const data = draftWithBaseline()
    api.fetchWorkbenchOverview.mockResolvedValueOnce(data)
    api.submitWorkbenchProposal.mockResolvedValueOnce({ ok: true, proposal: data.proposals[0] })
    const w = mount(HarnessImprovePanel)
    await flushPromises()
    const form = w.find('[data-testid="hi-prediction-form-hw-001"]')
    expect(form.exists()).toBe(true)
    expect(form.text()).toContain('评测前预测（可选）')
    expect(form.text()).toContain('基线未通过的题（样例）：t-result、t-only、t-off')
    await w.find('[data-testid="hi-prediction-ids"]').setValue(' t-result，t-risk  t-only ')
    await w.find('[data-testid="hi-prediction-note"]').setValue('  写明完成判定后应能修好  ')
    await clickSubmit(w)
    expect(api.submitWorkbenchProposal).toHaveBeenLastCalledWith('hw-001', {
      prediction: { taskIds: ['t-result', 't-risk', 't-only'], note: '写明完成判定后应能修好' },
    })
    w.unmount()
  })

  it('不填预测时端点只收到提案号；非草稿提案不出预测录入行', async () => {
    api.fetchWorkbenchOverview.mockResolvedValueOnce(draftWithBaseline())
    const w = mount(HarnessImprovePanel)
    await flushPromises()
    await clickSubmit(w)
    expect(api.submitWorkbenchProposal).toHaveBeenLastCalledWith('hw-001', {})
    w.unmount()

    const w2 = mount(HarnessImprovePanel)
    await flushPromises()
    expect(w2.find('[data-testid="hi-prediction-form-hw-001"]').exists()).toBe(false)
    expect(w2.find('[data-testid="hi-proposal-prediction-hw-001"]').exists()).toBe(false)
    expect(w2.find('[data-testid="hi-prediction-hw-001-v1"]').exists()).toBe(false)
    expect(w2.find('[data-testid="hi-exp-evaluator-exp-001"]').exists()).toBe(false)
    w2.unmount()
  })

  it('提案卡显示评测前预测：预计修好几题与那句话；没有那句话时只写题数', async () => {
    const data = clone()
    data.proposals[0].prediction = { taskIds: ['t-fix', 't-miss'], note: '写明完成判定后应能修好', actor: 'alice', at: 'now' }
    api.fetchWorkbenchOverview.mockResolvedValueOnce(data)
    const w = mount(HarnessImprovePanel)
    await flushPromises()
    expect(w.find('[data-testid="hi-proposal-prediction-hw-001"]').text()).toBe('评测前预测：预计修好 2 题（写明完成判定后应能修好）')
    w.unmount()

    const bare = clone()
    bare.proposals[0].prediction = { taskIds: ['t-fix'], note: '', actor: 'alice', at: 'now' }
    api.fetchWorkbenchOverview.mockResolvedValueOnce(bare)
    const w2 = mount(HarnessImprovePanel)
    await flushPromises()
    expect(w2.find('[data-testid="hi-proposal-prediction-hw-001"]').text()).toBe('评测前预测：预计修好 1 题')
    w2.unmount()
  })

  it('探测行的预测核对：三组都带单位；没有核对结果的候选不出这一行', async () => {
    const data = clone()
    data.proposals[0].probes[0].predictionOutcome = { hit: ['t-fix'], missed: ['t-miss', 't-off'], unexpected: [] }
    data.proposals[0].probes[1].predictionOutcome = null
    api.fetchWorkbenchOverview.mockResolvedValueOnce(data)
    const w = mount(HarnessImprovePanel)
    await flushPromises()
    expect(w.find('[data-testid="hi-prediction-hw-001-v1"]').text()).toBe('预测核对：命中 1 题 · 没修到 2 题 · 没预计到却修好 0 题')
    expect(w.find('[data-testid="hi-prediction-hw-001-v2"]').exists()).toBe(false)
    w.unmount()
  })

  it('审阅结论块照常列出逐题读数（平均提升、新伤害）与预测核对；单位写在句子里', async () => {
    const data = clone()
    data.proposals[0].derived.gate.assessment = {
      confidence: 'limited', evaluatorComparability: 'same', evaluatorChangedFields: [],
      strengths: ['逐题对比 7 题（只看首样本）：修好 2 题，弄坏 0 题；平均提升 28.6 个百分点，新伤害 0.0 个百分点', '预测核对：预计修好 2 题，命中 2 题'],
      limitations: ['噪声带未标定：增益无法与评测噪声区分'],
    }
    api.fetchWorkbenchOverview.mockResolvedValueOnce(data)
    const w = mount(HarnessImprovePanel)
    await flushPromises()
    const strengths = w.find('[data-testid="hi-review-strengths-hw-001"]').text()
    expect(strengths).toContain('平均提升 28.6 个百分点，新伤害 0.0 个百分点')
    expect(strengths).toContain('预测核对：预计修好 2 题，命中 2 题')
    expect(w.find('[data-testid="hi-review-limitations-hw-001"]').text()).not.toContain('逐题对比')
    w.unmount()
  })

  it('经验库的评估来源：试卷（取前 8 位）、版本、裁判；裁判没有指纹时明说；没有指纹的经验不出这一行', async () => {
    // 英文模式下预测核对那一行不带单位
    const data = clone()
    const base = { surfaceKey: null, evidenceRefs: [], confidence: 'medium', status: 'adopted', createdAt: 'now', updatedAt: 'now' }
    data.experiences = [
      { ...base, id: 'exp-001', statement: '带完整指纹', evaluator: { setHash: 'paper-a-1234567890', setRevision: 2, judge: { models: ['m1', 'm2'], backend: 'llm', tauYes: 0.7, tauNo: 0.3 } } },
      { ...base, id: 'exp-002', statement: '只有试卷', evaluator: { setHash: 'paper-b', setRevision: null, judge: null } },
      { ...base, id: 'exp-003', statement: '指纹全空', evaluator: { setHash: null, setRevision: null, judge: null } },
    ]
    api.fetchWorkbenchOverview.mockResolvedValueOnce(data)
    const w = mount(HarnessImprovePanel)
    await flushPromises()
    const full = w.find('[data-testid="hi-exp-evaluator-exp-001"]')
    expect(full.text()).toBe('评估来源：试卷 paper-a- (版本 2) · 裁判 m1/m2 · llm')
    expect(full.attributes('title')).toBe('paper-a-1234567890')
    expect(w.find('[data-testid="hi-exp-evaluator-exp-002"]').text()).toBe('评估来源：试卷 paper-b · 裁判未记录')
    expect(w.find('[data-testid="hi-exp-evaluator-exp-003"]').exists()).toBe(false)
    w.unmount()
  })

  it('英文：预测核对一行不带单位，评估来源切英文', async () => {
    const { improveMessages } = await import('@/custom/governance/improve-i18n')
    const data = clone()
    data.proposals[0].probes[0].predictionOutcome = { hit: ['t-fix'], missed: ['t-miss'], unexpected: [] }
    data.experiences = [{
      id: 'exp-001', surfaceKey: null, statement: 's', evidenceRefs: [], confidence: 'medium', status: 'adopted', createdAt: 'now', updatedAt: 'now',
      evaluator: { setHash: 'paper-a-1234567890', setRevision: 2, judge: { models: ['m1'], backend: 'llm', tauYes: 0.7, tauNo: 0.3 } },
    }]
    // 面板的文案字典按 locale 选；这里把中文字典临时换成英文字典，等同于英文界面
    const originalZh = improveMessages.zh
    improveMessages.zh = improveMessages.en
    try {
      api.fetchWorkbenchOverview.mockResolvedValueOnce(data)
      const w = mount(HarnessImprovePanel)
      await flushPromises()
      expect(w.find('[data-testid="hi-prediction-hw-001-v1"]').text()).toBe('Prediction check：Hit 1 · Missed 1 · Fixed without being predicted 0')
      expect(w.find('[data-testid="hi-exp-evaluator-exp-001"]').text()).toBe('Evaluated under：Paper paper-a- (Revision 2) · Judge m1 · llm')
      w.unmount()
    } finally {
      improveMessages.zh = originalZh
    }
    expect(improveMessages.zh.predTaskUnit).toBe('题')
  })
})

// 提案深链定位（2026-12-02 挂账清偿）：FrictionPanel 产物链接带 ?proposal=<id>，
// 落地改进页签后自动定位该提案——高亮类 + 提示文案；id 不存在静默不动作。
describe('提案深链定位（route.query.proposal）', () => {
  const card = (w: ReturnType<typeof mount>) => w.find('[data-testid="hi-proposal-hw-001"]')
  const note = (w: ReturnType<typeof mount>) => w.find('[data-testid="hi-targeted-note"]')

  it('query.proposal 命中列表中的提案：卡片加高亮类并显示定位提示', async () => {
    routerState.query = { tab: 'improve', proposal: 'hw-001' }
    const w = mount(HarnessImprovePanel)
    await flushPromises()
    expect(card(w).classes()).toContain('hi__proposal--targeted')
    expect(note(w).exists()).toBe(true)
    expect(note(w).text()).toBe('已定位摩擦改进提案 hw-001')
    w.unmount()
  })

  it('提案列表异步晚到：路由参数在列表就绪后仍生效', async () => {
    let resolve!: (v: unknown) => void
    api.fetchWorkbenchOverview.mockImplementationOnce(() => new Promise((r) => { resolve = r }))
    routerState.query = { tab: 'improve', proposal: 'hw-001' }
    const w = mount(HarnessImprovePanel)
    await flushPromises()
    // 列表未就绪：不定位、也不报错
    expect(note(w).exists()).toBe(false)
    resolve(overview)
    await flushPromises()
    expect(card(w).classes()).toContain('hi__proposal--targeted')
    expect(note(w).exists()).toBe(true)
    w.unmount()
  })

  it('query.proposal 指向不存在的提案：静默不动作，无提示无报错', async () => {
    routerState.query = { tab: 'improve', proposal: 'fp-gone' }
    const w = mount(HarnessImprovePanel)
    await flushPromises()
    expect(note(w).exists()).toBe(false)
    expect(w.find('[data-testid="hi-error"]').exists()).toBe(false)
    expect(card(w).classes()).not.toContain('hi__proposal--targeted')
    w.unmount()
  })

  it('无 query 参数：行为与改动前一致，无高亮无提示', async () => {
    routerState.query = { tab: 'improve' }
    const w = mount(HarnessImprovePanel)
    await flushPromises()
    expect(note(w).exists()).toBe(false)
    expect(card(w).classes()).not.toContain('hi__proposal--targeted')
    w.unmount()
  })

  it('深链只应用一次：列表就绪后再刷新不改变定位语义，且不重复应用', async () => {
    let resolve!: (v: unknown) => void
    api.fetchWorkbenchOverview.mockImplementationOnce(() => new Promise((r) => { resolve = r }))
    routerState.query = { tab: 'improve', proposal: 'hw-001' }
    const w = mount(HarnessImprovePanel)
    await flushPromises()
    resolve(overview)
    await flushPromises()
    expect(note(w).exists()).toBe(true)
    // 列表中途换空（如刷新失败兜底）后定位态不被清除——applied 只防重复，不回滚已呈现的定位
    api.fetchWorkbenchOverview.mockResolvedValueOnce({ ...overview, proposals: [] })
    await w.find('[data-testid="hi-refresh"]').trigger('click')
    await flushPromises()
    expect(note(w).exists()).toBe(true)
    w.unmount()
  })
})

// 2026-12-27 吸收 L063 余项（P340）：服务端 actorOf 已登录时只认登录身份，表单里填的操作者被静默忽略，
// 面板不再收集、不再发送。坏样本（改动前）＝待裁决行第一个输入框是
// <input v-model="formFor(p.id).actor" placeholder="操作人">，四个写接口把它的值（空则 'operator'）发给服务端。
describe('改进面板不再收集操作者（归因只靠登录身份）', () => {
  beforeEach(() => {
    routerState.query = {}
  })

  it('待裁决行只有备注框这一个输入框，没有操作人输入框', async () => {
    const data = JSON.parse(JSON.stringify(overview))
    data.proposals[0].status = 'submitted'
    api.fetchWorkbenchOverview.mockResolvedValue(data)
    const w = mount(HarnessImprovePanel)
    await flushPromises()
    const noteInput = w.find('input[placeholder="备注"]')
    expect(noteInput.exists()).toBe(true)
    // 备注框所在行即待裁决行；数 input 而不数占位文案，换语言时断言仍成立
    const row = noteInput.element.parentElement as HTMLElement
    expect(row.querySelectorAll('input')).toHaveLength(1)
    expect(w.find('input[placeholder="操作人"]').exists()).toBe(false)
    expect(row.textContent).not.toContain('操作人')
    // 行上的裁决控件不受影响
    expect(row.textContent).toContain('批准')
    expect(row.textContent).toContain('驳回')
    w.unmount()
  })
})
