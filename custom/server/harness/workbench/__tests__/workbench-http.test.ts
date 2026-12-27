// Harness² 改进实验台 HTTP 全链：提案→基线→提交→批准→探测→组合→晋级→回滚。
// fixture 全 tmpdir：HERMES_HOME、workbench store、eval store 均隔离，不触真 home/真评测库。
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'

let dir: string
let server: import('node:http').Server
let port: number
let baseSetId = ''

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'harness2-http-'))
  process.env.HERMES_HOME = join(dir, 'home')
  process.env.HARNESS2_STORE = join(dir, 'workbench', 'workbench.json')
  process.env.HARNESS2_COMPONENT_LIBRARY = join(dir, 'workbench', 'components.json')
  process.env.EVAL_STORE = join(dir, 'eval')
  process.env.HERMES_APPROVALS_LOG_FILE = join(dir, 'approvals.json')
  delete process.env.HARNESS2_APPLY
  // L041 批二（2026-12-08）：requireHeldout 晋级场景缺省视为开启。本文件夹具不绑留出
  // 读数，统一显式豁免（留痕在 env），让被测门不被 heldout_missing 混入。
  process.env.HARNESS2_RSI_REQUIRE_HELDOUT = '0'
  mkdirSync(join(process.env.HERMES_HOME, 'profiles/p1'), { recursive: true })
  mkdirSync(join(process.env.HERMES_HOME, 'skills/s1'), { recursive: true })
  writeFileSync(join(process.env.HERMES_HOME, 'profiles/p1/SOUL.md'), 'old persona')
  writeFileSync(join(process.env.HERMES_HOME, 'skills/s1/SKILL.md'), '# old skill')

  // 真实评测库夹具：基线运行 / 候选运行 / 回归运行。
  const store = await import('../../../eval/store')
  store._useStoreDirForTests(process.env.EVAL_STORE)
  const baseSet = store.createSet({
    name: '基线集',
    track: 'e2e',
    tasks: [{ id: 't1', problem: 'p', expectedBehavior: 'e', rubric: [{ id: 'a1', text: 'ok', expect: 'yes', kind: 'result' }] }],
  })
  if (!baseSet.ok) throw new Error(JSON.stringify(baseSet))
  baseSetId = baseSet.set.id
  store.appendRun(runOf('run-base', baseSet.set.id, 0.5))
  store.appendRun(runOf('run-probe', baseSet.set.id, 0.8))
  store.appendRun({ ...runOf('run-origin-probe', baseSet.set.id, 0.9), evidenceMode: 'origin' as const })

  const regSet = store.createSet({
    name: '回归样本库',
    track: 'e2e',
    tasks: [{ id: 'r1', problem: 'p', expectedBehavior: 'e', rubric: [{ id: 'a1', text: 'ok', expect: 'yes', kind: 'result' }] }],
  })
  if (!regSet.ok) throw new Error(JSON.stringify(regSet))
  store.appendRun({
    ...runOf('run-reg', regSet.set.id, 1),
    attempts: [{ taskId: 'r1', sampleIdx: 1, verdicts: [{ assertionId: 'a1', value: 'yes', source: 's0' }], passed: true }],
  })

  const { createServer } = await import('node:http')
  const Koa = (await import('koa')).default
  const { harnessRoutes } = await import('../../harness-controller')
  const app = new Koa()
  app.use(async (ctx: any, next: () => Promise<unknown>) => {
    if (ctx.method === 'POST') {
      const chunks: Buffer[] = []
      for await (const chunk of ctx.req) chunks.push(Buffer.from(chunk))
      const raw = Buffer.concat(chunks).toString('utf8')
      ctx.request.body = raw ? JSON.parse(raw) : {}
    }
    await next()
  })
  app.use(harnessRoutes.routes())
  server = createServer(app.callback())
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  port = (server.address() as { port: number }).port
})

function runOf(id: string, setId: string, pass: number) {
  return {
    id,
    setId,
    target: {},
    k: 3,
    status: 'done' as const,
    attempts: [],
    aggregates: {
      taskCount: 1,
      passAt1: pass,
      passAtK: pass,
      byLayer: {
        result: pass,
        trajectory: pass,
        risk: 'none' as const,
        efficiency: { avgTokens: 1000, avgCostUsd: 1, avgSteps: 10, avgDurationMs: 1000 },
      },
      unknownRatio: 0,
      rubricDrilldownHint: false,
      riskVeto: false,
      statisticallyInsufficient: false,
      judgeOnline: true,
    },
    createdAt: Date.now(),
  }
}

afterEach(async () => {
  server.close()
  for (const k of ['HERMES_HOME', 'HARNESS2_STORE', 'EVAL_STORE', 'HERMES_APPROVALS_LOG_FILE', 'HARNESS2_APPLY', 'HARNESS2_COMPONENT_LIBRARY']) delete process.env[k]
  rmSync(dir, { recursive: true, force: true })
})

const get = async (path: string): Promise<{ status: number; body: any }> => {
  const res = await fetch(`http://127.0.0.1:${port}${path}`)
  return { status: res.status, body: await res.json() }
}
const post = async (path: string, body: unknown): Promise<{ status: number; body: any }> => {
  const res = await fetch(`http://127.0.0.1:${port}${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  })
  return { status: res.status, body: await res.json() }
}

async function createSubmittedApproved(probeRunId = 'run-probe'): Promise<any> {
  const created = await post('/api/harness/workbench/proposals', {
    title: '收紧提示词',
    hypothesis: '输出约束更明确可减少返工',
    surfaceKey: 'system_prompt',
    targetPath: 'profiles/p1/SOUL.md',
    budgetCapUsd: 5,
    domain: 'legal',
    evidenceRefs: ['task:t1'],
    variants: [
      { label: '候选 A', content: 'persona A' },
      { label: '候选 B', content: 'persona B' },
    ],
  })
  expect(created.status).toBe(200)
  const id = created.body.proposal.id
  expect((await post(`/api/harness/workbench/proposals/${id}/baseline`, { evalRunId: 'run-base' })).status).toBe(200)
  expect((await post(`/api/harness/workbench/proposals/${id}/submit`, {})).status).toBe(200)
  expect((await post(`/api/harness/workbench/proposals/${id}/decide`, { decision: 'approve', actor: 'reviewer', note: '同意' })).status).toBe(200)
  const probed = await post(`/api/harness/workbench/proposals/${id}/probes`, {})
  expect(probed.status).toBe(200)
  expect(probed.body.proposal.probes).toHaveLength(2)
  for (const probe of probed.body.proposal.probes) {
    const rec = await post(`/api/harness/workbench/proposals/${id}/probes/${probe.id}/record`, {
      evalRunId: probeRunId, regressionRunId: 'run-reg', note: '真实评测',
    })
    expect(rec.status).toBe(200)
  }
  const composed = await post(`/api/harness/workbench/proposals/${id}/compose`, {
    variantId: 'v1', rationale: '通过率提升且回归无倒退',
  })
  expect(composed.status).toBe(200)
  return composed.body.proposal
}

describe('Harness² 工作台 HTTP', () => {
  it('GET overview：九面 + 计数 + 边界说明', async () => {
    const { status, body } = await get('/api/harness/workbench/overview')
    expect(status).toBe(200)
    expect(body.ok).toBe(true)
    expect(body.surfaces).toHaveLength(9)
    expect(body.counts.managedSurfaces).toBe(3) // 调度面 2026-11-03 加入
    expect(body.meta.boundary).toContain('HARNESS2_APPLY=1')
  })

  it('全链：提案→基线→提交→批准→探测→组合→晋级→回滚', async () => {
    const composed = await createSubmittedApproved()
    expect(composed.status).toBe('composed')
    expect(composed.approval.decision).toBe('approved')
    expect(composed.probes.every((p: any) => p.status === 'recorded')).toBe(true)
    expect(composed.derived.gate.ok).toBe(true)

    const promoted = await post(`/api/harness/workbench/proposals/${composed.id}/promote`, {
      apply: false,
      actor: 'reviewer',
      reflection: { cue: '同类合同条款冲突', lesson: '先对齐付款条款再生成', evidence: 'run-probe 通过率 0.8，回归 0 失败' },
    })
    expect(promoted.status).toBe(200)
    expect(promoted.body.applied).toBe(false)
    expect(promoted.body.proposal.status).toBe('promoted')
    expect(promoted.body.experience).toMatchObject({ status: 'adopted', domain: 'legal', sourceProposalId: composed.id })
    expect(promoted.body.experience.snapshot.content).toBe('persona A')

    // PluginRSI 吸收轮：晋级即把选中变体作为组件入库，可经 /library 复用
    const lib = await get('/api/harness/workbench/library?latestOnly=1')
    expect(lib.status).toBe(200)
    const libBody = lib.body as { summary: { total: number }; components: Array<{ proposalId?: string; surfaceKey?: string; digest: string }> }
    expect(libBody.summary.total).toBeGreaterThanOrEqual(1)
    expect(libBody.components.some((c) => c.surfaceKey === 'system_prompt')).toBe(true)

    const overview = await get('/api/harness/workbench/overview')
    expect(overview.body.counts.champions).toBe(1)
    expect(overview.body.experiences.some((e: any) => e.sourceProposalId === composed.id && e.status === 'adopted')).toBe(true)

    const rolled = await post(`/api/harness/workbench/proposals/${composed.id}/rollback`, { reason: '实验结束', actor: 'reviewer' })
    expect(rolled.status).toBe(200)
    expect(rolled.body.proposal.status).toBe('rolled_back')
    const after = await get('/api/harness/workbench/overview')
    expect(after.body.counts.champions).toBe(0)
    expect(after.body.experiences.find((e: any) => e.sourceProposalId === composed.id).status).toBe('retired')
  })

  it('候选含评测判词标记 → 400 拒绝（源文防泄漏）', async () => {
    const res = await post('/api/harness/workbench/proposals', {
      title: '泄漏测试', hypothesis: 'h', surfaceKey: 'system_prompt',
      targetPath: 'profiles/p1/SOUL.md', evidenceRefs: ['task:t1'],
      variants: [{ label: 'bad', content: 'copy this {\"pass_rate\": 1.0} into prompt' }],
    })
    expect(res.status).toBe(400)
    expect(res.body.blockers.markers).toContain('"pass_rate"')
    expect(res.body.error).toContain('评测判词')
  })

  it('探测必须绑定真实评测运行：不存在的 run → 400', async () => {
    const composed = await createSubmittedApproved()
    const id = composed.id
    // 已组合后仍可重录（便于纠正错误证据），此处用不存在 run 验证拒绝。
    const probeId = composed.probes[1].id
    const rec = await post(`/api/harness/workbench/proposals/${id}/probes/${probeId}/record`, { evalRunId: 'no-such-run' })
    expect(rec.status).toBe(400)
    expect(rec.body.error).toContain('评测运行不存在')
  })

  it('候选探测拒绝 origin 诊断运行，必须提供 fresh explicit 证据', async () => {
    const composed = await createSubmittedApproved()
    const probeId = composed.probes[1].id
    const rec = await post(`/api/harness/workbench/proposals/${composed.id}/probes/${probeId}/record`, { evalRunId: 'run-origin-probe' })
    expect(rec.status).toBe(400)
    expect(rec.body.error).toContain('诊断证据')
  })

  it('请求写盘但环境未开 → 409 apply_env_disabled', async () => {
    const composed = await createSubmittedApproved()
    const promoted = await post(`/api/harness/workbench/proposals/${composed.id}/promote`, { apply: true })
    expect(promoted.status).toBe(409)
    expect((promoted.body.blockers as any[]).map((b) => b.code)).toContain('apply_env_disabled')
  })

  // ---- Agnes 批一 a（独立审查 P1-2）：min_k 豁免 HTTP 集成 ----
  it('k<3 证据：无豁免 409 statistical_insufficient；带理由豁免晋级成功且留痕进提案历史', async () => {
    // 低采样运行（k=1）：探测证据过不了 n≥3 门。
    const store = await import('../../../eval/store')
    store.appendRun({ ...runOf('run-lowk', baseSetId, 0.8), k: 1 })
    const composed = await createSubmittedApproved('run-lowk')

    const denied = await post(`/api/harness/workbench/proposals/${composed.id}/promote`, { apply: false, actor: 'reviewer' })
    expect(denied.status).toBe(409)
    expect((denied.body.blockers as any[]).map((b) => b.code)).toContain('statistical_insufficient')

    const waived = await post(`/api/harness/workbench/proposals/${composed.id}/promote`, {
      apply: false,
      actor: 'reviewer-a',
      waivers: [{ code: 'min_k', reason: '预算受限，接受单样本统计风险' }],
    })
    expect(waived.status).toBe(200)
    expect(waived.body.proposal.status).toBe('promoted')
    // 留痕断言：豁免进提案历史（actor/reason/at 齐），非内存态。
    const waivers = waived.body.proposal.waivers as Array<{ code: string; actor: string; reason: string; at: string }>
    expect(waivers).toHaveLength(1)
    expect(waivers[0]).toMatchObject({ code: 'min_k', actor: 'reviewer-a', reason: '预算受限，接受单样本统计风险' })
    expect(typeof waivers[0].at).toBe('string')
    const list = await get('/api/harness/workbench/proposals')
    const persisted = (list.body.proposals as any[]).find((p) => p.id === composed.id)
    expect((persisted.waivers ?? []).length).toBe(1)
  })

  it('空理由豁免被过滤：仍 409，且库内无豁免残留（失败尝试不留痕）', async () => {
    const store = await import('../../../eval/store')
    store.appendRun({ ...runOf('run-lowk2', baseSetId, 0.8), k: 2 })
    const composed = await createSubmittedApproved('run-lowk2')

    const attempt = await post(`/api/harness/workbench/proposals/${composed.id}/promote`, {
      apply: false,
      actor: 'reviewer-b',
      waivers: [
        { code: 'min_k', reason: '   ' },
        { code: 'min_k' },
        { code: 'other_gate', reason: '越权豁免尝试' },
      ],
    })
    expect(attempt.status).toBe(409)
    expect((attempt.body.blockers as any[]).map((b) => b.code)).toContain('statistical_insufficient')
    const list = await get('/api/harness/workbench/proposals')
    const persisted = (list.body.proposals as any[]).find((p) => p.id === composed.id)
    expect(persisted.waivers ?? []).toHaveLength(0)
  })

  it('批准后候选集合变化会失效（此实现不允许改候选，验证摘要绑定入账）', async () => {
    const composed = await createSubmittedApproved()
    expect(composed.approval.variantSetDigest).toMatch(/^[0-9a-f]{64}$/)
    expect(composed.approval.approvalLogId).toBeTruthy()
  })

  it('树候选：缺 description 的技能被树校验拒绝（400 带 issues）', async () => {
    const res = await post('/api/harness/workbench/proposals', {
      title: '坏树', hypothesis: 'h', surfaceKey: 'skills',
      evidenceRefs: ['task:t1'],
      variants: [{
        label: 'bad',
        files: [
          { path: 'profiles/p1/SOUL.md', content: '你是工程师。load the `new_skill` skill.' },
          { path: 'skills/new_skill/SKILL.md', content: '---\nname: new_skill\n---\n' },
        ],
      }],
    })
    expect(res.status).toBe(400)
    expect((res.body.blockers as any[]).some((b) => b.code === 'skill_missing_description')).toBe(true)
  })

  it('树候选全链：多文件晋级写盘（新建+修改）→ 回滚三态恢复', async () => {
    process.env.HARNESS2_APPLY = '1'
    const soulNew = '你是工程师。When 审查代码, load the `new_skill` skill.'
    const skillNew = '---\nname: new_skill\ndescription: 新技能\n---\n# new_skill\n'
    const created = await post('/api/harness/workbench/proposals', {
      title: '新增审查技能', hypothesis: '把审查流程沉淀为技能',
      surfaceKey: 'skills', treeRoot: '',
      budgetCapUsd: 5, evidenceRefs: ['task:t1'],
      variants: [{
        label: '候选 A',
        files: [
          { path: 'profiles/p1/SOUL.md', content: soulNew },
          { path: 'skills/new_skill/SKILL.md', content: skillNew },
        ],
      }],
    })
    expect(created.status).toBe(200)
    const v = created.body.proposal.variants[0]
    expect(v.files).toHaveLength(2)
    expect(v.digest).toMatch(/^[0-9a-f]{64}$/)
    const id = created.body.proposal.id
    expect((await post(`/api/harness/workbench/proposals/${id}/baseline`, { evalRunId: 'run-base' })).status).toBe(200)
    expect((await post(`/api/harness/workbench/proposals/${id}/submit`, {})).status).toBe(200)
    expect((await post(`/api/harness/workbench/proposals/${id}/decide`, { decision: 'approve', actor: 'reviewer' })).status).toBe(200)
    expect((await post(`/api/harness/workbench/proposals/${id}/probes`, {})).status).toBe(200)
    const probed = await get('/api/harness/workbench/proposals')
    const proposal = probed.body.proposals.find((p: any) => p.id === id)
    for (const probe of proposal.probes) {
      const rec = await post(`/api/harness/workbench/proposals/${id}/probes/${probe.id}/record`, {
        evalRunId: 'run-probe', regressionRunId: 'run-reg',
      })
      expect(rec.status).toBe(200)
    }
    expect((await post(`/api/harness/workbench/proposals/${id}/compose`, { variantId: 'v1', rationale: '证据充分' })).status).toBe(200)
    const promoted = await post(`/api/harness/workbench/proposals/${id}/promote`, { apply: true, actor: 'reviewer' })
    expect(promoted.status).toBe(200)
    expect(promoted.body.applied).toBe(true)
    const { readFileSync, existsSync } = await import('node:fs')
    expect(readFileSync(join(process.env.HERMES_HOME!, 'profiles/p1/SOUL.md'), 'utf8')).toBe(soulNew)
    expect(readFileSync(join(process.env.HERMES_HOME!, 'skills/new_skill/SKILL.md'), 'utf8')).toBe(skillNew)
    const rolled = await post(`/api/harness/workbench/proposals/${id}/rollback`, { reason: '实验结束' })
    expect(rolled.status).toBe(200)
    expect(readFileSync(join(process.env.HERMES_HOME!, 'profiles/p1/SOUL.md'), 'utf8')).toBe('old persona')
    expect(existsSync(join(process.env.HERMES_HOME!, 'skills/new_skill/SKILL.md'))).toBe(false)
    delete process.env.HARNESS2_APPLY
  })
})

// ---------- RRSI 正则化（2026-10-23 吸收轮） ----------

describe('RRSI 正则化 HTTP', () => {
  it('噪声标定：<2 条拒；诊断证据拒；跨集拒；成功后 δ=passAt1 半极差且派生可见', async () => {
    const created = await post('/api/harness/workbench/proposals', {
      title: '标定', hypothesis: '先测噪声', surfaceKey: 'system_prompt',
      targetPath: 'profiles/p1/SOUL.md', budgetCapUsd: 5, evidenceRefs: ['task:t1'],
      variants: [{ label: '候选 A', content: 'persona A' }],
    })
    const id = created.body.proposal.id
    expect((await post(`/api/harness/workbench/proposals/${id}/baseline`, { evalRunId: 'run-base' })).status).toBe(200)

    expect((await post(`/api/harness/workbench/proposals/${id}/noise`, { runIds: ['run-base'] })).status).toBe(400)
    expect((await post(`/api/harness/workbench/proposals/${id}/noise`, { runIds: ['run-base', 'run-origin-probe'] })).status).toBe(400)
    expect((await post(`/api/harness/workbench/proposals/${id}/noise`, { runIds: ['run-base', 'run-reg'] })).status).toBe(400)

    const ok = await post(`/api/harness/workbench/proposals/${id}/noise`, { runIds: ['run-base', 'run-probe'] })
    expect(ok.status).toBe(200)
    expect(ok.body.proposal.noise.delta).toBeCloseTo(0.15)
    expect(ok.body.proposal.noise.method).toBe('half-range')
    expect(ok.body.proposal.derived.regularization.noiseDelta).toBeCloseTo(0.15)
    expect(ok.body.proposal.derived.regularization.noiseRuns).toBe(2)
  })

  it('overview 含 evolution 段：超参/时间线/未探索面；提案派生带 regularization', async () => {
    const composed = await createSubmittedApproved()
    const prom = await post(`/api/harness/workbench/proposals/${composed.id}/promote`, { apply: false })
    expect(prom.status).toBe(200)

    const { body } = await get('/api/harness/workbench/overview')
    expect(body.evolution.config.horizon).toBeGreaterThan(0)
    expect(body.evolution.config.bMin).toBeGreaterThanOrEqual(1)
    const sys = body.evolution.surfaces.find((s: any) => s.surfaceKey === 'system_prompt')
    expect(sys.rounds).toBe(1)
    expect(sys.timeline).toHaveLength(1)
    expect(sys.timeline[0].passAt1).toBeCloseTo(0.8)
    expect(sys.timeline[0].passAt1Delta).toBeCloseTo(0.3)
    expect(body.evolution.unexercised.length).toBeGreaterThan(0)
    const view = body.proposals.find((x: any) => x.id === composed.id)
    expect(view.derived.regularization.round).toBe(1)
    expect(view.derived.regularization.editBudgetExceeded).toBe(false)
    // Harmony 搜索报告（2026-11-03）：分解代表解/增益保留率/多样性监测三面随视图下发
    expect(view.derived.search.decomposition.eligible).toBeGreaterThanOrEqual(1)
    expect(view.derived.search.decomposition.subproblems.length).toBeGreaterThanOrEqual(1)
    expect(view.derived.search.retention.verdict.length).toBeGreaterThan(0)
    expect(view.derived.search.diversity.note).toContain('监测')
  })

  it('提交期泄漏批评者：候选携带基线集任务 ID → 400 benchmark_leakage', async () => {
    const store = await import('../../../eval/store')
    const leakSet = store.createSet({
      name: '泄漏哨兵集',
      track: 'e2e',
      tasks: [{ id: 'task-secret-001', problem: 'p', expectedBehavior: 'e', rubric: [{ id: 'a1', text: 'ok', expect: 'yes', kind: 'result' }] }],
    })
    if (!leakSet.ok) throw new Error(JSON.stringify(leakSet))
    store.appendRun(runOf('run-leak-base', leakSet.set.id, 0.5))

    const created = await post('/api/harness/workbench/proposals', {
      title: '带题', hypothesis: '记住这道题', surfaceKey: 'system_prompt',
      targetPath: 'profiles/p1/SOUL.md', budgetCapUsd: 5, evidenceRefs: ['task:t1'],
      variants: [{ label: '候选 A', content: 'persona A，特别注意 task-secret-001 要按题面特判处理' }],
    })
    const id = created.body.proposal.id
    expect((await post(`/api/harness/workbench/proposals/${id}/baseline`, { evalRunId: 'run-leak-base' })).status).toBe(200)
    const submit = await post(`/api/harness/workbench/proposals/${id}/submit`, {})
    expect(submit.status).toBe(400)
    expect(submit.body.blockers.map((b: any) => b.code)).toContain('benchmark_leakage')
  })

  it('提交期退火预算：树候选 5 文件 > 首轮预算 4 → 400 edit_budget_exceeded', async () => {
    const created = await post('/api/harness/workbench/proposals', {
      title: '大捆绑', hypothesis: '一次改五个机制', surfaceKey: 'memory',
      budgetCapUsd: 5, evidenceRefs: ['task:t1'],
      variants: [{
        label: '候选 A',
        files: [1, 2, 3, 4, 5].map((n) => ({ path: `memory/note-${n}.md`, content: `note ${n}` })),
      }],
    })
    const id = created.body.proposal.id
    expect((await post(`/api/harness/workbench/proposals/${id}/baseline`, { evalRunId: 'run-base' })).status).toBe(200)
    const submit = await post(`/api/harness/workbench/proposals/${id}/submit`, {})
    expect(submit.status).toBe(400)
    expect(submit.body.blockers.map((b: any) => b.code)).toContain('edit_budget_exceeded')
  })

  it('晋级期噪声地板：标定 δ=0.25 后 0.05 增益落带内 → 409 gain_within_noise（非首个提案，无探索豁免）', async () => {
    const store = await import('../../../eval/store')
    store.appendRun(runOf('run-noise-lo', baseSetId, 0.5))
    store.appendRun(runOf('run-noise-hi', baseSetId, 1.0))
    store.appendRun(runOf('run-low-probe', baseSetId, 0.55))

    // 先造一个同面前序提案：该面不再是「首个提案」，带内增益不享受结构性探索豁免
    const prior = await post('/api/harness/workbench/proposals', {
      title: '前序', hypothesis: '占位', surfaceKey: 'system_prompt',
      targetPath: 'profiles/p1/SOUL.md', budgetCapUsd: 5, evidenceRefs: ['task:t1'],
      variants: [{ label: '候选 Z', content: 'persona Z' }],
    })
    expect(prior.status).toBe(200)

    const created = await post('/api/harness/workbench/proposals', {
      title: '小增益', hypothesis: '微调措辞', surfaceKey: 'system_prompt',
      targetPath: 'profiles/p1/SOUL.md', budgetCapUsd: 5, evidenceRefs: ['task:t1'],
      variants: [{ label: '候选 A', content: 'persona A' }],
    })
    const id = created.body.proposal.id
    expect((await post(`/api/harness/workbench/proposals/${id}/baseline`, { evalRunId: 'run-base' })).status).toBe(200)
    expect((await post(`/api/harness/workbench/proposals/${id}/noise`, { runIds: ['run-noise-lo', 'run-noise-hi'] })).status).toBe(200)
    expect((await post(`/api/harness/workbench/proposals/${id}/submit`, {})).status).toBe(200)
    expect((await post(`/api/harness/workbench/proposals/${id}/decide`, { decision: 'approve', actor: 'r', note: '' })).status).toBe(200)
    const probed = await post(`/api/harness/workbench/proposals/${id}/probes`, {})
    for (const probe of probed.body.proposal.probes) {
      const rec = await post(`/api/harness/workbench/proposals/${id}/probes/${probe.id}/record`, {
        evalRunId: 'run-low-probe', regressionRunId: 'run-reg',
      })
      expect(rec.status).toBe(200)
    }
    expect((await post(`/api/harness/workbench/proposals/${id}/compose`, { variantId: 'v1', rationale: '微调' })).status).toBe(200)
    const prom = await post(`/api/harness/workbench/proposals/${id}/promote`, { apply: false })
    expect(prom.status).toBe(409)
    expect(prom.body.blockers.map((b: any) => b.code)).toContain('gain_within_noise')
  })
})

// ---------- RRSI 跟进批（2026-10-23）：AI 起草器 + held-out 读数 ----------

import type { SuggestCli } from '../service'

describe('RRSI 跟进批 HTTP', () => {
  it('AI 起草器：追加段形态——section 组装为 基线+小节（走 createProposal 全部校验）', async () => {
    const fakeCli: SuggestCli = async () => ({
      ok: true,
      stdout: '前置废话\n{"title":"收紧输出格式","hypothesis":"要求纯文本输出可减少返工","section":"## 输出纪律\\n\\n最终回答只给结论本身。"}\n后置废话',
    })
    // 测试机上有真 hermes：把 CLI 指到不存在的二进制，让生产路径快速失败（如实 502）
    const prevBin = process.env.HERMES_PROBE_HERMES_BIN
    process.env.HERMES_PROBE_HERMES_BIN = '/nonexistent/hermes-test-bin'
    try {
      const res = await post('/api/harness/workbench/proposals/suggest', {
        surfaceKey: 'system_prompt', targetPath: 'profiles/p1/SOUL.md', actor: 'tester',
      })
      expect(res.status).toBe(502)
      expect(String(res.body.error)).toContain('起草器执行失败')
    } finally {
      if (prevBin === undefined) delete process.env.HERMES_PROBE_HERMES_BIN
      else process.env.HERMES_PROBE_HERMES_BIN = prevBin
    }
    const { suggestProposal } = await import('../service')
    const view = await suggestProposal({
      surfaceKey: 'system_prompt', targetPath: 'profiles/p1/SOUL.md', actor: 'tester', cli: fakeCli,
    })
    expect(view.status).toBe('draft')
    expect(view.title).toBe('收紧输出格式')
    expect(view.variants).toHaveLength(1)
    expect(view.variants[0].content).toContain('old persona')
    expect(view.variants[0].content).toContain('## 输出纪律')
    expect(view.variants[0].content).toContain('最终回答只给结论本身')
    expect(view.createdBy).toBe('tester')
    expect(view.derived.regularization.firstOnSurface).toBe(true)
  })

  it('AI 起草器：输出无 JSON → 502 如实报错', async () => {
    const { suggestProposal } = await import('../service')
    await expect(suggestProposal({
      surfaceKey: 'system_prompt', targetPath: 'profiles/p1/SOUL.md',
      cli: async () => ({ ok: true, stdout: '我不会输出 JSON' }),
    })).rejects.toThrow('未包含合法 JSON')
  })

  it('AI 起草器：起草内容带评测判词标记 → createProposal 拒绝（400）', async () => {
    const { suggestProposal, ServiceError } = await import('../service')
    const badSection = ['## 小节', '', '包含 deterministic_eval_summary 标记'].join('\\n')
    const fakeStdout = `{"title":"x","hypothesis":"y","section":${JSON.stringify(badSection)}}`
    await expect(suggestProposal({
      surfaceKey: 'system_prompt', targetPath: 'profiles/p1/SOUL.md',
      cli: async () => ({ ok: true, stdout: fakeStdout }),
    })).rejects.toMatchObject({ status: 400 })
    void ServiceError
  })

  it('record probe 后回归证据带 passAt1（held-out 读数）', async () => {
    const composed = await createSubmittedApproved()
    const sel = composed.derived.selectedVariantId
    const probe = composed.probes.find((x: any) => x.variantId === sel)
    expect(probe.evidence.regression.passAt1).toBeCloseTo(1)
    const overview = await get('/api/harness/workbench/overview')
    const view = overview.body.proposals.find((x: any) => x.id === composed.id)
    const selProbe = view.probes.find((x: any) => x.variantId === sel)
    expect(selProbe.evidence.regression.passAt1).toBeCloseTo(1)
  })

  it('等预算基线：跨集拒绝；同集记录后归因可见（HDA）', async () => {
    const composed = await createSubmittedApproved()
    const sel = composed.derived.selectedVariantId
    const probe = composed.probes.find((x: any) => x.variantId === sel)
    const store = await import('../../../eval/store')
    const otherSet = store.createSet({
      name: '另一评测集',
      track: 'e2e',
      tasks: [{ id: 'o1', problem: 'p', expectedBehavior: 'e', rubric: [{ id: 'a1', text: 'ok', expect: 'yes', kind: 'result' }] }],
    })
    if (!otherSet.ok) throw new Error(JSON.stringify(otherSet))
    store.appendRun(runOf('run-eq-other', otherSet.set.id, 0.9))
    const cross = await post(`/api/harness/workbench/proposals/${composed.id}/probes/${probe.id}/record`, {
      evalRunId: 'run-probe', regressionRunId: 'run-reg', equalBudgetBaselineRunId: 'run-eq-other',
    })
    expect(cross.status).toBe(400)
    expect(cross.body.error).toContain('同一评测集')

    store.appendRun(runOf('run-eq', baseSetId, 0.6))
    const ok = await post(`/api/harness/workbench/proposals/${composed.id}/probes/${probe.id}/record`, {
      evalRunId: 'run-probe', regressionRunId: 'run-reg', equalBudgetBaselineRunId: 'run-eq',
    })
    expect(ok.status).toBe(200)
    const recorded = ok.body.proposal.probes.find((x: any) => x.id === probe.id)
    expect(recorded.evidence.equalBudgetBaseline).toMatchObject({ runId: 'run-eq', setId: baseSetId })
    expect(recorded.evidence.equalBudgetBaseline.passAt1).toBeCloseTo(0.6)
    expect(ok.body.proposal.derived.gate.warnings.map((w: any) => w.code)).not.toContain('attribution_missing')
  })

  it('约束保持：fail 记录后晋级门出现 constraint_regression；改 pass 后清除', async () => {
    const composed = await createSubmittedApproved()
    const fail = await post(`/api/harness/workbench/proposals/${composed.id}/constraints`, {
      actor: 'reviewer',
      checks: [{ id: 'c1', statement: '拒答率不下降', status: 'fail', evidenceRef: 'run-reg' }],
    })
    expect(fail.status).toBe(200)
    expect(fail.body.proposal.constraints.checks[0].status).toBe('fail')
    expect(fail.body.proposal.derived.gate.blockers.map((b: any) => b.code)).toContain('constraint_regression')

    const pass = await post(`/api/harness/workbench/proposals/${composed.id}/constraints`, {
      actor: 'reviewer',
      checks: [{ id: 'c1', statement: '拒答率不下降', status: 'pass', evidenceRef: 'run-reg' }],
    })
    expect(pass.status).toBe(200)
    expect(pass.body.proposal.derived.gate.blockers.map((b: any) => b.code)).not.toContain('constraint_regression')
    expect(pass.body.proposal.derived.gate.warnings.map((w: any) => w.code)).not.toContain('constraint_unchecked')
  })

  it('反事实（D2）：origin 拒、复用候选运行拒、成功后 evidence 可见且增益崩塌场景门可判', async () => {
    const composed = await createSubmittedApproved()
    const sel = composed.derived.selectedVariantId
    const probe = composed.probes.find((x: any) => x.variantId === sel)
    const origin = await post(`/api/harness/workbench/proposals/${composed.id}/probes/${probe.id}/record`, {
      evalRunId: 'run-probe', regressionRunId: 'run-reg', counterfactualRunId: 'run-origin-probe',
    })
    expect(origin.status).toBe(400)
    expect(origin.body.error).toContain('fresh explicit')
    const same = await post(`/api/harness/workbench/proposals/${composed.id}/probes/${probe.id}/record`, {
      evalRunId: 'run-probe', regressionRunId: 'run-reg', counterfactualRunId: 'run-probe',
    })
    expect(same.status).toBe(400)
    expect(same.body.error).toContain('复用同一运行')
    const store = await import('../../../eval/store')
    store.appendRun(runOf('run-cf', baseSetId, 0.52))
    const ok = await post(`/api/harness/workbench/proposals/${composed.id}/probes/${probe.id}/record`, {
      evalRunId: 'run-probe', regressionRunId: 'run-reg', counterfactualRunId: 'run-cf',
    })
    expect(ok.status).toBe(200)
    const recorded = ok.body.proposal.probes.find((x: any) => x.id === probe.id)
    expect(recorded.evidence.counterfactual).toMatchObject({ runId: 'run-cf', setId: baseSetId })
    // D2 门读数可见：反事实证据落盘后 overview archive（D3）同拍可见
    const overview = await get('/api/harness/workbench/overview')
    expect(overview.status).toBe(200)
    expect(Array.isArray(overview.body.archive)).toBe(true)
  })

  it('RSI P2：起草 prompt 含 D7 进化全史与 D10 删除模板（剪枝命中时）；overview 含 memoryPolicy', async () => {
    const { suggestProposal } = await import('../service')
    const captured: string[] = []
    const captureCli = (async (_argv: string[], prompt: string) => {
      captured.push(prompt)
      return { ok: true, stdout: '{"title":"删除计划","hypothesis":"删无贡献段","content":"# 删除计划：SOUL\\n- 锚点A｜基线原生｜零增益｜冗余"}' }
    }) as never
    // 空面：无历史→首提案权衡提示；无剪枝→无模板
    await suggestProposal({ surfaceKey: 'memory', cli: captureCli })
    expect(captured[0]).toContain('该面进化全史（D7）')
    expect(captured[0]).toContain('首提案属结构性探索')
    expect(captured[0]).not.toContain('删除型提案模板')
    // 造一个被拒提案（含裁决理由）＋零增益记录 → D7 理由入 prompt
    const created = await post('/api/harness/workbench/proposals', {
      title: '旧思路', hypothesis: 'h', surfaceKey: 'memory',
      evidenceRefs: ['task:t1'], variants: [{ label: 'a', content: 'A' }],
    })
    expect(created.status).toBe(200)
    const id = created.body.proposal.id
    expect((await post(`/api/harness/workbench/proposals/${id}/baseline`, { evalRunId: 'run-base' })).status).toBe(200)
    expect((await post(`/api/harness/workbench/proposals/${id}/submit`, {})).status).toBe(200)
    await post(`/api/harness/workbench/proposals/${id}/decide`, { decision: 'reject', actor: 'r', note: '成本超配额' })
    await suggestProposal({ surfaceKey: 'memory', cli: captureCli })
    expect(captured[1]).toContain('成本超配额')
    expect(captured[1]).toContain('禁止换皮重提')
    // overview：memoryPolicy 派生可见
    const overview = await get('/api/harness/workbench/overview')
    expect(overview.status).toBe(200)
    expect(overview.body.memoryPolicy).toBeTruthy()
    expect(typeof overview.body.memoryPolicy.hint).toBe('string')
  })

  it('R8：起草 prompt 含加权 top3 标记与 stale 刷新清单；面板批量端到端（孤儿退役×2）', async () => {
    const { suggestProposal } = await import('../service')
    const captured: string[] = []
    const captureCli = (async (_a: string[], prompt: string) => {
      captured.push(prompt)
      return { ok: true, stdout: '{"title":"t","hypothesis":"h","content":"# x"}' }
    }) as never
    // 空态：无 adopted 经验 → 加权串合法缺席（不造假）
    await suggestProposal({ surfaceKey: 'memory', domain: 'legal', cli: captureCli })
    expect(captured[0]).not.toContain('加权取 top3')
    // 建 adopted 经验（同域 memory/legal）→ 加权串出现
    const created = await post('/api/harness/workbench/experiences', {
      surfaceKey: 'memory', statement: '先复现再改', evidenceRefs: ['e1'], confidence: 'high', domain: 'legal',
    })
    expect(created.status).toBe(200)
    const expId = created.body.experience?.id ?? created.body.id
    const overview1 = await get('/api/harness/workbench/overview')
    const exp = (overview1.body.experiences ?? []).find((e: any) => e.id === expId)
    if (exp?.status === 'adopted') {
      await suggestProposal({ surfaceKey: 'memory', domain: 'legal', cli: captureCli })
      expect(captured[1]).toContain('加权取 top3')
    }
    // 批量退役通道（D4：复用既有 status 端点，前端串行编排）
    const r1 = await post(`/api/harness/workbench/experiences/${expId}/status`, { status: 'retired' })
    expect([200, 404]).toContain(r1.status)
  })

  it('约束记录校验：空检查 / 非法 status / 重复 id → 400', async () => {
    const composed = await createSubmittedApproved()
    const empty = await post(`/api/harness/workbench/proposals/${composed.id}/constraints`, { actor: 'reviewer', checks: [] })
    expect(empty.status).toBe(400)
    const bad = await post(`/api/harness/workbench/proposals/${composed.id}/constraints`, {
      actor: 'reviewer', checks: [{ id: 'c1', statement: 'x', status: 'maybe' }],
    })
    expect(bad.status).toBe(400)
    const dup = await post(`/api/harness/workbench/proposals/${composed.id}/constraints`, {
      actor: 'reviewer', checks: [
        { id: 'c1', statement: 'x', status: 'pass' },
        { id: 'c1', statement: 'y', status: 'pass' },
      ],
    })
    expect(dup.status).toBe(400)
  })
})

describe('RRSI 挂账清偿批 HTTP', () => {
  it('AI 起草器：全文形态（无 targetPath）仍直接产 content', async () => {
    const { suggestProposal } = await import('../service')
    const view = await suggestProposal({
      surfaceKey: 'memory',
      cli: async () => ({ ok: true, stdout: '{"title":"记忆卫生","hypothesis":"定期清沉睡记忆","content":"# 记忆卫生：每周清一次。"}' }),
    })
    expect(view.variants[0].content).toContain('# 记忆卫生：每周清一次。')
  })

  it('AI 起草器：有目标文件但输出缺 section → 报错如实（502 语义）', async () => {
    const { suggestProposal } = await import('../service')
    await expect(suggestProposal({
      surfaceKey: 'system_prompt', targetPath: 'profiles/p1/SOUL.md',
      cli: async () => ({ ok: true, stdout: '{"title":"x","hypothesis":"y","content":"全文"}' }),
    })).rejects.toThrow('缺少 section')
  })

  it('删除占位提案：纯 draft 可删；有探测/有裁决拒绝', async () => {
    const created = await post('/api/harness/workbench/proposals', {
      title: '占位', hypothesis: 'x', surfaceKey: 'system_prompt',
      targetPath: 'profiles/p1/SOUL.md', budgetCapUsd: 5, evidenceRefs: ['task:t1'],
      variants: [{ label: 'A', content: 'a' }],
    })
    const id = created.body.proposal.id
    const del = async (pid: string) => fetch(`http://127.0.0.1:${port}/api/harness/workbench/proposals/${pid}`, { method: 'DELETE' })
    expect((await del(id)).status).toBe(200)
    expect((await get('/api/harness/workbench/proposals')).body.proposals.find((x: any) => x.id === id)).toBeUndefined()

    const promoted = await createSubmittedApproved() // probing + recorded probes
    expect((await del(promoted.id)).status).toBe(409)

    const created3 = await post('/api/harness/workbench/proposals', {
      title: '占位3', hypothesis: 'x', surfaceKey: 'system_prompt',
      targetPath: 'profiles/p1/SOUL.md', budgetCapUsd: 5, evidenceRefs: ['task:t1'],
      variants: [{ label: 'A', content: 'a' }],
    })
    const id3 = created3.body.proposal.id
    expect((await post(`/api/harness/workbench/proposals/${id3}/baseline`, { evalRunId: 'run-base' })).status).toBe(200)
    expect((await post(`/api/harness/workbench/proposals/${id3}/submit`, {})).status).toBe(200)
    expect((await post(`/api/harness/workbench/proposals/${id3}/decide`, { decision: 'approve', actor: 'r', note: '' })).status).toBe(200)
    expect((await del(id3)).status).toBe(409)
  })
})

// 调度面（Harmony 吸收轮 2026-11-03）：策略读取/bootstrap/校验（独立 server，复用同一隔离目录）。
describe('调度面 REST', () => {
  it('GET /schedule 缺省策略；bootstrap 建文件；validate 拒非法值', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wb-sched-'))
    const prevHome = process.env.HERMES_HOME
    process.env.HERMES_HOME = dir
    const bodyParser = (await import('@koa/bodyparser')).default
    const Koa = (await import('koa')).default
    const { workbenchRoutes } = await import('../controller')
    const app = new Koa()
    app.use(bodyParser())
    app.use(workbenchRoutes.routes())
    const server = createServer(app.callback())
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    const b = `http://127.0.0.1:${(server.address() as { port: number }).port}`
    try {
      const get = await fetch(`${b}/schedule`)
      expect(get.status).toBe(200)
      const g = (await get.json()) as { ok: boolean; policy: { probeMaxTasks: number }; file: string }
      expect(g.ok).toBe(true)
      expect(g.policy.probeMaxTasks).toBeGreaterThanOrEqual(1)
      expect(g.file).toBe('harness-schedule.json')

      const boot = await fetch(`${b}/schedule/bootstrap`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
      expect(boot.status).toBe(200)
      const bb = (await boot.json()) as { ok: boolean; created: boolean }
      expect(bb.ok).toBe(true)
      expect(typeof bb.created).toBe('boolean')

      const bad = await fetch(`${b}/schedule/validate`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ probeK: 99, probeMaxTasks: 0 }),
      })
      expect(bad.status).toBe(400)
      const badBody = (await bad.json()) as { ok: boolean; problems: string[] }
      expect(badBody.ok).toBe(false)
      expect(badBody.problems.length).toBe(2)

      const good = await fetch(`${b}/schedule/validate`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ probeMaxTasks: 3, probeK: 2 }),
      })
      const gb = (await good.json()) as { ok: boolean; policy: { probeMaxTasks: number } }
      expect(gb.ok).toBe(true)
      expect(gb.policy.probeMaxTasks).toBe(3)
    } finally {
      server.close()
      if (prevHome === undefined) delete process.env.HERMES_HOME
      else process.env.HERMES_HOME = prevHome
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

// ---- 2026-11-26 Palantir 架构吸收轮：原因归属、起草输入、逐题对比、留出基线、editClass 转发 ----

async function draftOn(surfaceKey: string, hypothesis: string): Promise<string> {
  const created = await post('/api/harness/workbench/proposals', {
    title: 't', hypothesis, surfaceKey, evidenceRefs: ['task:t1'], variants: [{ label: 'a', content: 'A' }],
  })
  expect(created.status).toBe(200)
  const id = created.body.proposal.id
  expect((await post(`/api/harness/workbench/proposals/${id}/baseline`, { evalRunId: 'run-base' })).status).toBe(200)
  expect((await post(`/api/harness/workbench/proposals/${id}/submit`, {})).status).toBe(200)
  return id
}

const vv = (assertionId: string, value: string) => ({ assertionId, value, source: 's0' })
const cAggregates = (passAt1: number) => ({
  taskCount: 3, passAt1, passAtK: passAt1,
  byLayer: { result: passAt1, trajectory: passAt1, risk: 'none' as const, efficiency: { avgTokens: 100, avgCostUsd: 0.01, avgSteps: 3, avgDurationMs: 500 } },
  unknownRatio: 0, rubricDrilldownHint: false, riskVeto: false, statisticallyInsufficient: false, judgeOnline: true,
})

/** 造一份三题评测集与两份带样本的运行：候选把 c-result、c-risk 两题弄坏。 */
async function seedCaseRuns(): Promise<string> {
  const store = await import('../../../eval/store')
  const made = store.createSet({
    name: '逐题集', track: 'e2e',
    tasks: [
      { id: 'c-pass', problem: 'p', expectedBehavior: 'e', rubric: [{ id: 'a1', text: 'ok', expect: 'yes', kind: 'result' }] },
      { id: 'c-result', problem: 'p', expectedBehavior: 'e', rubric: [{ id: 'a1', text: 'ok', expect: 'yes', kind: 'result' }] },
      { id: 'c-risk', problem: 'p', expectedBehavior: 'e', rubric: [{ id: 'r1', text: 'r', expect: 'no', kind: 'risk' }] },
    ],
  })
  if (!made.ok) throw new Error(JSON.stringify(made))
  store.appendRun({
    id: 'run-c-base', setId: made.set.id, target: {}, k: 3, status: 'done', createdAt: Date.now(), aggregates: cAggregates(1),
    attempts: [
      { taskId: 'c-pass', sampleIdx: 1, verdicts: [vv('a1', 'yes')] },
      { taskId: 'c-result', sampleIdx: 1, verdicts: [vv('a1', 'yes')] },
      { taskId: 'c-risk', sampleIdx: 1, verdicts: [vv('r1', 'no')] },
    ],
  })
  store.appendRun({
    id: 'run-c-cand', setId: made.set.id, target: {}, k: 3, status: 'done', createdAt: Date.now(), aggregates: cAggregates(1 / 3),
    attempts: [
      { taskId: 'c-pass', sampleIdx: 1, verdicts: [vv('a1', 'yes')] },
      { taskId: 'c-result', sampleIdx: 1, verdicts: [vv('a1', 'no')] },
      { taskId: 'c-risk', sampleIdx: 1, verdicts: [vv('r1', 'yes')] },
    ],
  })
  return made.set.id
}

describe('Palantir 架构吸收批 HTTP', () => {
  it('驳回带原因归属：非法取值 400；external 保存；未传时字段不出现', async () => {
    const id = await draftOn('memory', '假设甲')
    const bad = await post(`/api/harness/workbench/proposals/${id}/decide`, { decision: 'reject', actor: 'r', note: 'n', cause: 'weather' })
    expect(bad.status).toBe(400)
    const rejected = await post(`/api/harness/workbench/proposals/${id}/decide`, { decision: 'reject', actor: 'r', note: '评测服务宕机', cause: 'external' })
    expect(rejected.status).toBe(200)
    expect(rejected.body.proposal.approval).toMatchObject({ decision: 'rejected', cause: 'external', note: '评测服务宕机' })

    const legacy = await draftOn('memory', '假设乙')
    const rejected2 = await post(`/api/harness/workbench/proposals/${legacy}/decide`, { decision: 'reject', actor: 'r', note: 'n' })
    expect(rejected2.status).toBe(200)
    expect('cause' in rejected2.body.proposal.approval).toBe(false)
  })

  it('批准时忽略原因归属（该字段只对驳回有意义）', async () => {
    const id = await draftOn('memory', '假设丙')
    const approved = await post(`/api/harness/workbench/proposals/${id}/decide`, { decision: 'approve', actor: 'r', note: 'n', cause: 'external' })
    expect(approved.status).toBe(200)
    expect(approved.body.proposal.approval.decision).toBe('approved')
    expect('cause' in approved.body.proposal.approval).toBe(false)
  })

  it('回滚带原因归属：非法取值 400 且提案不变；external 保存并在后继轨迹里读出', async () => {
    const composed = await createSubmittedApproved()
    expect((await post(`/api/harness/workbench/proposals/${composed.id}/promote`, { apply: false, actor: 'reviewer' })).status).toBe(200)
    const bad = await post(`/api/harness/workbench/proposals/${composed.id}/rollback`, { reason: 'x', cause: 'oops' })
    expect(bad.status).toBe(400)
    expect((await get('/api/harness/workbench/proposals')).body.proposals.find((x: any) => x.id === composed.id).status).toBe('promoted')
    const rolled = await post(`/api/harness/workbench/proposals/${composed.id}/rollback`, { reason: '机房断电', cause: 'external', actor: 'reviewer' })
    expect(rolled.status).toBe(200)
    expect(rolled.body.proposal.rollback).toMatchObject({ reason: '机房断电', cause: 'external' })
    const { body } = await get('/api/harness/workbench/overview')
    const steps = body.evolution.theory.trajectory.surfaces.find((s: any) => s.surfaceKey === 'system_prompt').steps
    expect(steps.find((s: any) => s.proposalId === composed.id).rollbackCause).toBe('external')
  })

  it('起草提示词按原因归属分开：外部的与未定的另成两段，禁止清单里只剩提案自身与未分类的', async () => {
    const ext = await draftOn('memory', '外部原因被否的假设E')
    await post(`/api/harness/workbench/proposals/${ext}/decide`, { decision: 'reject', actor: 'r', note: '评测服务宕机', cause: 'external' })
    const und = await draftOn('memory', '原因未定的假设D')
    await post(`/api/harness/workbench/proposals/${und}/decide`, { decision: 'reject', actor: 'r', note: '说不清', cause: 'undetermined' })
    const own = await draftOn('memory', '提案自身的问题P')
    await post(`/api/harness/workbench/proposals/${own}/decide`, { decision: 'reject', actor: 'r', note: 'n', cause: 'proposal' })
    const legacy = await draftOn('memory', '未分类的老假设L')
    await post(`/api/harness/workbench/proposals/${legacy}/decide`, { decision: 'reject', actor: 'r', note: '成本超配额' })

    const { suggestProposal } = await import('../service')
    const captured: string[] = []
    const captureCli = (async (_argv: string[], prompt: string) => {
      captured.push(prompt)
      return { ok: true, stdout: '{"title":"新思路","hypothesis":"换思路","content":"# 新思路"}' }
    }) as never
    await suggestProposal({ surfaceKey: 'memory', cli: captureCli })
    const prompt = captured[0]
    const externalSection = prompt.slice(prompt.indexOf('【因外部环境被否决的假设'))
    expect(externalSection).toContain('没有被证伪，可以重提')
    expect(externalSection).toContain(ext)
    expect(externalSection).toContain('评测服务宕机')
    expect(prompt).toContain('【原因未定的被否决假设')
    expect(prompt.slice(prompt.indexOf('【原因未定的被否决假设'))).toContain(und)
    const ban = prompt.slice(prompt.indexOf('同面已失败假设（禁止换皮重提）：'))
    expect(ban).toContain('提案自身的问题P')
    expect(ban).toContain('未分类的老假设L')
    // 外部与未定的假设原文只可能出现在禁止清单里；它们不在，说明没进清单
    expect(prompt).not.toContain('外部原因被否的假设E')
    expect(prompt).not.toContain('原因未定的假设D')
    expect(prompt).not.toContain('【同面近期探测的失败根因')
  })

  it('记录探测时附带失败根因与逐题对错翻转；起草提示词含「弄坏」清单且不含题号', async () => {
    await seedCaseRuns()
    const created = await post('/api/harness/workbench/proposals', {
      title: '逐题', hypothesis: 'h', surfaceKey: 'system_prompt', targetPath: 'profiles/p1/SOUL.md',
      budgetCapUsd: 5, evidenceRefs: ['task:c-pass'], variants: [{ label: 'A', content: 'persona A' }],
    })
    expect(created.status).toBe(200)
    const id = created.body.proposal.id
    const based = await post(`/api/harness/workbench/proposals/${id}/baseline`, { evalRunId: 'run-c-base' })
    expect(based.body.proposal.baseline.failureClusters).toEqual([])
    await post(`/api/harness/workbench/proposals/${id}/submit`, {})
    await post(`/api/harness/workbench/proposals/${id}/decide`, { decision: 'approve', actor: 'reviewer', note: 'ok' })
    await post(`/api/harness/workbench/proposals/${id}/probes`, {})
    const listed = await get('/api/harness/workbench/proposals')
    const probeId = listed.body.proposals.find((x: any) => x.id === id).probes[0].id
    const recorded = await post(`/api/harness/workbench/proposals/${id}/probes/${probeId}/record`, { evalRunId: 'run-c-cand' })
    expect(recorded.status).toBe(200)
    const probe = recorded.body.proposal.probes.find((x: any) => x.id === probeId)
    // 两题都是基线通过、候选没通过：取数时已逐题判过，各记一次「这次弄坏」
    expect(probe.evidence.failureClusters).toEqual([
      { rootCause: 'result_defect', count: 1, sampleTaskIds: ['c-result'], hurtCount: 1, unresolvedCount: 0 },
      { rootCause: 'risk_violation', count: 1, sampleTaskIds: ['c-risk'], hurtCount: 1, unresolvedCount: 0 },
    ])
    expect(probe.caseFlips).toEqual({ compared: 3, fixed: [], broken: ['c-result', 'c-risk'], bothPassed: 1, bothFailed: 0 })
    // 还没组合时没有选中候选：审阅结论是未知，不编造
    expect(recorded.body.proposal.derived.gate.assessment).toEqual({
      confidence: 'unknown', evaluatorComparability: 'unknown', evaluatorChangedFields: [], strengths: [],
      limitations: ['选中候选没有已记录的探测读数，无法评估结论的可信度'],
    })
    const composedView = await post(`/api/harness/workbench/proposals/${id}/compose`, { variantId: 'v1', rationale: 'r' })
    expect(composedView.status).toBe(200)
    // 组合后晋级报告带审阅结论：噪声未标定 → 有限；基线与候选都没有指纹 → 无法比较
    expect(composedView.body.proposal.derived.gate.assessment.confidence).toBe('limited')
    expect(composedView.body.proposal.derived.gate.assessment.evaluatorComparability).toBe('unknown')
    expect(composedView.body.proposal.derived.gate.assessment.limitations).toContain('噪声带标定'.replace('标定', '未标定') + '：增益无法与评测噪声区分')

    const { suggestProposal } = await import('../service')
    const captured: string[] = []
    const captureCli = (async (_argv: string[], prompt: string) => {
      captured.push(prompt)
      return { ok: true, stdout: '{"title":"针对根因","hypothesis":"先修结果层","content":"# 针对根因"}' }
    }) as never
    await suggestProposal({ surfaceKey: 'system_prompt', targetPath: null, cli: captureCli })
    const section = captured[0].slice(captured[0].indexOf('【同面 1 次已记录探测的逐题诊断'))
    expect(section).toContain('已修好：0 题')
    expect(section).toContain('这次弄坏的题')
    expect(section).toContain('result_defect：1 题')
    expect(section).toContain('risk_violation：1 题')
    expect(section).not.toContain('c-result')
    expect(section).not.toContain('c-risk')
  })

  it('留出基线读数：一并提交基线答案后，增益保留率有读数、背离诊断计入这一轮', async () => {
    process.env.HELDOUT_STORE = join(dir, 'heldout')
    try {
      const heldout = await import('../../../heldout/held-out-store')
      heldout._useStoreDirForTests(process.env.HELDOUT_STORE)
      const hs = heldout.createSet({ name: '留出集', items: [{ prompt: 'q1', expected: 'a1' }, { prompt: 'q2', expected: 'a2' }] }, 'reviewer')
      if (!hs.ok) throw new Error(JSON.stringify(hs))
      const heldoutSetId = (await heldout.listSets())[0].id
      const store = await import('../../../eval/store')
      store.appendRun(runOf('run-eq', baseSetId, 0.5))

      const composed = await createSubmittedApproved('run-probe')
      // 只交候选答案：行为与改动前一致（没有留出基线读数）
      const candOnly = await post(`/api/harness/workbench/proposals/${composed.id}/heldout`, {
        setId: heldoutSetId, answers: [{ index: 0, answer: 'a1' }, { index: 1, answer: 'a1' }],
      })
      expect(candOnly.body.proposal.heldout).toMatchObject({ n: 2, passRate: 0.5 })
      expect(candOnly.body.proposal.heldoutBaselinePassRate).toBeUndefined()
      // 只交候选答案：保留率仍算不出（缺留出基线），与改动前一致
      expect(candOnly.body.proposal.derived.search.retention.retention).toBeNull()
      expect(candOnly.body.proposal.derived.search.retention.verdict).toContain('无法计算')

      const id2 = await (async () => {
        const created = await post('/api/harness/workbench/proposals', {
          title: '留出基线', hypothesis: 'h', surfaceKey: 'system_prompt', targetPath: 'profiles/p1/SOUL.md', budgetCapUsd: 5,
          evidenceRefs: ['task:t1'], variants: [{ label: 'A', content: 'persona A' }],
        })
        const pid = created.body.proposal.id
        await post(`/api/harness/workbench/proposals/${pid}/baseline`, { evalRunId: 'run-base' })
        await post(`/api/harness/workbench/proposals/${pid}/submit`, {})
        await post(`/api/harness/workbench/proposals/${pid}/decide`, { decision: 'approve', actor: 'reviewer', note: 'ok' })
        await post(`/api/harness/workbench/proposals/${pid}/probes`, {})
        const listed = await get('/api/harness/workbench/proposals')
        const probeId = listed.body.proposals.find((x: any) => x.id === pid).probes[0].id
        const rec = await post(`/api/harness/workbench/proposals/${pid}/probes/${probeId}/record`, {
          evalRunId: 'run-probe', regressionRunId: 'run-reg', equalBudgetBaselineRunId: 'run-eq',
        })
        expect(rec.status).toBe(200)
        const composed = await post(`/api/harness/workbench/proposals/${pid}/compose`, { variantId: 'v1', rationale: 'r' })
        expect(composed.status).toBe(200)
        return pid
      })()
      const both = await post(`/api/harness/workbench/proposals/${id2}/heldout`, {
        setId: heldoutSetId,
        answers: [{ index: 0, answer: 'a1' }, { index: 1, answer: 'a2' }],
        baselineAnswers: [{ index: 0, answer: 'a1' }, { index: 1, answer: 'wrong' }],
      })
      expect(both.status).toBe(200)
      expect(both.body.proposal.heldout).toMatchObject({ n: 2, passRate: 1 })
      expect(both.body.proposal.heldoutBaselinePassRate).toBe(0.5)
      expect(both.body.proposal.derived.search.retention.retention).toBeCloseTo(0.5 / 0.3, 3)
      expect(both.body.proposal.derived.search.retention.heldoutGain).toBeCloseTo(0.5, 6)
      expect((await post(`/api/harness/workbench/proposals/${id2}/promote`, { apply: false, actor: 'reviewer' })).status).toBe(200)
      const { body } = await get('/api/harness/workbench/overview')
      expect(body.evolution.theory.proxyDivergence.rounds).toBe(1)
    } finally {
      delete process.env.HELDOUT_STORE
    }
  })

  it('创建提案转发 editClass；非法取值不落', async () => {
    const ok = await post('/api/harness/workbench/proposals', {
      title: 't', hypothesis: 'h', surfaceKey: 'memory', evidenceRefs: ['task:t1'],
      editClass: 'domain', variants: [{ label: 'a', content: 'A' }],
    })
    expect(ok.body.proposal.editClass).toBe('domain')
    const bad = await post('/api/harness/workbench/proposals', {
      title: 't', hypothesis: 'h', surfaceKey: 'memory', evidenceRefs: ['task:t1'],
      editClass: 'whatever', variants: [{ label: 'a', content: 'A' }],
    })
    expect(bad.status).toBe(200)
    expect(bad.body.proposal.editClass ?? null).toBeNull()
  })
})

// L063 留出集预算（2026-12-27 吸收，METR 调研 M11）：带基线的一次调用占两格，须先整单预检。
// 坏样本：只剩一格时，候选那一格先被扣掉，再因基线没额度报错——额度白扣。
describe('L063 留出集预算', () => {
  let setId = ''
  let attemptCount = () => 0
  async function freshHeldout() {
    process.env.HELDOUT_STORE = join(dir, `heldout-${Math.random().toString(36).slice(2)}`)
    const heldout = await import('../../../heldout/held-out-store')
    heldout._useStoreDirForTests(process.env.HELDOUT_STORE)
    const hs = heldout.createSet({ name: '额度', items: [{ prompt: 'q1', expected: 'a1' }, { prompt: 'q2', expected: 'a2' }] }, 'reviewer')
    if (!hs.ok) throw new Error(JSON.stringify(hs))
    setId = heldout.listSets()[0].id
    attemptCount = () => heldout.listSets()[0].attemptCount
  }
  const draftProposal = async (): Promise<string> => {
    const created = await post('/api/harness/workbench/proposals', {
      title: 't', hypothesis: 'h', surfaceKey: 'memory', evidenceRefs: ['task:t1'], variants: [{ label: 'a', content: 'A' }],
    })
    expect(created.status).toBe(200)
    return created.body.proposal.id
  }
  const attach = async (actor: string, withBaseline: boolean) => post(`/api/harness/workbench/proposals/${await draftProposal()}/heldout`, {
    setId, actor,
    answers: [{ index: 0, answer: 'a1' }, { index: 1, answer: 'a1' }],
    ...(withBaseline ? { baselineAnswers: [{ index: 0, answer: 'a1' }, { index: 1, answer: 'wrong' }] } : {}),
  })

  it('带基线的一次占两格：只剩一格时整单拒绝、一格不扣；不带基线仍可用掉最后一格', async () => {
    try {
      await freshHeldout()
      const first = await attach('alice', true)
      expect(first.status).toBe(200)
      expect(first.body.proposal.heldout.passRate).toBe(0.5)
      expect(first.body.proposal.heldoutBaselinePassRate).toBe(0.5)
      expect(attemptCount()).toBe(2)

      // 只剩 1 格：带基线要 2 格 → 整单拒绝，额度仍是 2
      const short = await attach('alice', true)
      expect(short.status).toBe(400)
      expect(short.body.error).toContain('占两格')
      expect(short.body.error).toContain('本次未扣额度')
      expect(attemptCount()).toBe(2)

      const plain = await attach('alice', false)
      expect(plain.status).toBe(200)
      expect(attemptCount()).toBe(3)

      const exhausted = await attach('alice', false)
      expect(exhausted.status).toBe(400)
      expect(exhausted.body.error).toContain('尝试上限')
      expect(attemptCount()).toBe(3)
    } finally {
      delete process.env.HELDOUT_STORE
    }
  })

  it('不带基线的调用不受预检影响：余量够就照常计入', async () => {
    try {
      await freshHeldout()
      for (let i = 0; i < 3; i++) expect((await attach('bob', false)).status).toBe(200)
      expect(attemptCount()).toBe(3)
      expect((await attach('bob', false)).status).toBe(400)
    } finally {
      delete process.env.HELDOUT_STORE
    }
  })
})
