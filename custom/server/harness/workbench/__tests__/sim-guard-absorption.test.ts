// 谷歌 SIM 与 GUARD 吸收轮（2026-11-28）：评测前写预测、起草器逐题诊断、审阅结论的逐题读数、经验带评估来源。
// 纪律：全部只披露，不改变晋级门的通过与否。夹具全在临时目录（HERMES_HOME、工作台账本、评测库），不触真 home、真评测库。
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { caseFlipsOf, failureClustersOf, predictionOutcomeOf } from '../evidence'
import { perTaskReadings } from '../loop-review'
import { evaluatorTag, suggestProposal } from '../service'

let dir: string
let server: import('node:http').Server
let port: number
let setId = ''

const P = '/api/harness/workbench/proposals'
const vv = (assertionId: string, value: string) => ({ assertionId, value, source: 's0' })
const JUDGE = { models: ['m'], backend: 'llm', tauYes: 0.7, tauNo: 0.3 }
const PAPER_A = { setHash: 'paper-a', setRevision: 2, judgeFingerprint: JUDGE }
const NOW = new Date().toISOString()

/** 每题一个断言：结果类断言 a1（yes 算通过），风险类断言 r1（no 算通过）。 */
const ASSERTION: Record<string, { id: string; pass: string }> = {}
for (const id of ['k-pass', 'k-fixed-pred', 'k-fixed-unpred', 'k-broken', 'k-missed', 'k-unresolved', 'k-only-cand']) ASSERTION[id] = { id: 'a1', pass: 'yes' }
ASSERTION['k-risk-unresolved'] = { id: 'r1', pass: 'no' }
const TASK_IDS = Object.keys(ASSERTION)

/** 基线：k-pass、k-broken 通过，其余不通过。 */
const BASE: Record<string, boolean> = {
  'k-pass': true, 'k-fixed-pred': false, 'k-fixed-unpred': false, 'k-broken': true,
  'k-missed': false, 'k-unresolved': false, 'k-risk-unresolved': false,
}
/** 候选：修好 k-fixed-pred、k-fixed-unpred；弄坏 k-broken；三题仍不通过；另跑了基线没跑的 k-only-cand（不通过）。 */
const CAND: Record<string, boolean> = {
  'k-pass': true, 'k-fixed-pred': true, 'k-fixed-unpred': true, 'k-broken': false,
  'k-missed': false, 'k-unresolved': false, 'k-risk-unresolved': false, 'k-only-cand': false,
}
/** 只修好一题、没弄坏任何题的候选。 */
const CLEAN: Record<string, boolean> = { ...BASE, 'k-fixed-pred': true }

function attempts(pass: Record<string, boolean>) {
  return Object.entries(pass).map(([taskId, ok]) => {
    const a = ASSERTION[taskId]
    return { taskId, sampleIdx: 1, verdicts: [vv(a.id, ok === (a.pass === 'yes') ? 'yes' : 'no')] }
  })
}

function aggregates(passAt1: number) {
  return {
    taskCount: TASK_IDS.length, passAt1, passAtK: passAt1,
    byLayer: { result: passAt1, trajectory: passAt1, risk: 'none' as const, efficiency: { avgTokens: 1000, avgCostUsd: 1, avgSteps: 10, avgDurationMs: 1000 } },
    unknownRatio: 0, rubricDrilldownHint: false, riskVeto: false, statisticallyInsufficient: false, judgeOnline: true,
  }
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'sim-guard-'))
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
  writeFileSync(join(process.env.HERMES_HOME, 'profiles/p1/SOUL.md'), 'old persona')

  const store = await import('../../../eval/store')
  store._useStoreDirForTests(process.env.EVAL_STORE)
  const made = store.createSet({
    name: '逐题集', track: 'e2e',
    tasks: TASK_IDS.map((id) => ({
      id, problem: 'p', expectedBehavior: 'e',
      rubric: [{ id: ASSERTION[id].id, text: ASSERTION[id].id, expect: ASSERTION[id].pass, kind: id === 'k-risk-unresolved' ? 'risk' : 'result' }],
    })),
  })
  if (!made.ok) throw new Error(JSON.stringify(made))
  setId = made.set.id
  const run = (id: string, pass: Record<string, boolean>, passAt1: number, over: Record<string, unknown> = {}) => ({
    id, setId, target: {}, k: 3, status: 'done' as const, createdAt: Date.now(), aggregates: aggregates(passAt1), attempts: attempts(pass), ...over,
  })
  store.appendRun(run('run-sg-base', BASE, 0.3, PAPER_A))
  store.appendRun(run('run-sg-cand', CAND, 0.6, PAPER_A))
  // 没带试卷与裁判指纹的候选运行
  store.appendRun(run('run-sg-cand-plain', CAND, 0.6))
  store.appendRun(run('run-sg-clean', CLEAN, 0.4, PAPER_A))

  const regSet = store.createSet({
    name: '回归样本库', track: 'e2e',
    tasks: [{ id: 'r1', problem: 'p', expectedBehavior: 'e', rubric: [{ id: 'a1', text: 'ok', expect: 'yes', kind: 'result' }] }],
  })
  if (!regSet.ok) throw new Error(JSON.stringify(regSet))
  store.appendRun({
    ...run('run-reg', {}, 1, { setId: regSet.set.id, aggregates: { ...aggregates(1), taskCount: 1 } }),
    attempts: [{ taskId: 'r1', sampleIdx: 1, verdicts: [vv('a1', 'yes')], passed: true }],
  })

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
const proposalOf = async (id: string) => (await get(P)).body.proposals.find((x: any) => x.id === id)

async function createProposal(surfaceKey: string): Promise<string> {
  const created = await post(P, {
    title: '收紧输出约束', hypothesis: '把完成判定写明可减少返工', surfaceKey,
    evidenceRefs: ['task:k-pass'], variants: [{ label: '候选 A', content: 'persona A' }],
  })
  expect(created.status).toBe(200)
  return created.body.proposal.id
}

/** 建提案→绑基线→提交（可带预测）→批准→建探测→按给定运行记录；返回记录后的提案。 */
async function recordWith(
  surfaceKey: string,
  opts: { evalRunId?: string; prediction?: unknown; withRegression?: boolean } = {},
): Promise<any> {
  const { evalRunId = 'run-sg-cand', prediction, withRegression = false } = opts
  const id = await createProposal(surfaceKey)
  expect((await post(`${P}/${id}/baseline`, { evalRunId: 'run-sg-base' })).status).toBe(200)
  const submitted = await post(`${P}/${id}/submit`, prediction === undefined ? {} : { prediction })
  expect(submitted.status).toBe(200)
  expect((await post(`${P}/${id}/decide`, { decision: 'approve', actor: 'reviewer', note: '同意' })).status).toBe(200)
  const probed = await post(`${P}/${id}/probes`, {})
  expect(probed.status).toBe(200)
  for (const probe of probed.body.proposal.probes) {
    const rec = await post(`${P}/${id}/probes/${probe.id}/record`, {
      evalRunId, ...(withRegression ? { regressionRunId: 'run-reg' } : {}), note: '真实评测',
    })
    expect(rec.status, JSON.stringify(rec.body)).toBe(200)
  }
  return proposalOf(id)
}

async function drafterPrompt(surfaceKey: string): Promise<string> {
  const captured: string[] = []
  const captureCli = (async (_argv: string[], prompt: string) => {
    captured.push(prompt)
    return { ok: true, stdout: '{"title":"新思路","hypothesis":"换思路","content":"# 新思路"}' }
  }) as never
  await suggestProposal({ surfaceKey, targetPath: null, cli: captureCli })
  expect(captured).toHaveLength(1)
  return captured[0]
}

/** 从起草提示词里截出逐题诊断那一段（从段首到「已采纳经验」之前）。 */
function diagnosisSection(prompt: string): string {
  const from = prompt.indexOf('【同面 ')
  if (from < 0) return ''
  const rest = prompt.slice(from)
  const to = rest.indexOf('已采纳经验')
  return to < 0 ? rest : rest.slice(0, to)
}

/** 直接改台账本文件，模拟本批之前记下的旧探测（没有弄坏与没解决两个数）。 */
function stripPerTaskCounts(id: string): void {
  const file = process.env.HARNESS2_STORE!
  const store = JSON.parse(readFileSync(file, 'utf8'))
  for (const p of store.proposals) {
    if (p.id !== id) continue
    for (const probe of p.probes) for (const c of probe.evidence?.failureClusters ?? []) {
      delete c.hurtCount
      delete c.unresolvedCount
    }
  }
  writeFileSync(file, JSON.stringify(store))
}

/** 直接改台账本文件，去掉探针上的逐题数据（模拟没有这批字段的数据）。 */
function stripCaseData(id: string): void {
  const file = process.env.HARNESS2_STORE!
  const store = JSON.parse(readFileSync(file, 'utf8'))
  for (const p of store.proposals) {
    if (p.id !== id) continue
    for (const probe of p.probes) {
      delete probe.caseFlips
      delete probe.predictionOutcome
    }
  }
  writeFileSync(file, JSON.stringify(store))
}

/** 往台账本里放三条已采纳经验，各带不同的评估来源。 */
function injectExperiences(list: Array<{ statement: string; evaluator?: unknown }>): void {
  const file = process.env.HARNESS2_STORE!
  const store = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { nextSeq: 1, proposals: [], experiences: [], champions: [] }
  mkdirSync(join(file, '..'), { recursive: true })
  store.experiences = list.map((e, i) => ({
    id: `exp-x${i}`, surfaceKey: 'system_prompt', domain: 'general', statement: e.statement, cue: '线索', lesson: e.statement,
    evidenceText: '证据', evidenceRefs: [], confidence: 'high', status: 'adopted',
    ...(e.evaluator ? { evaluator: e.evaluator } : {}),
    sourceProposalId: 'hw-000', createdAt: NOW, updatedAt: NOW, lastValidatedAt: NOW,
  }))
  writeFileSync(file, JSON.stringify(store))
}

describe('取数：失败根因里的弄坏与没解决', () => {
  it('给了基线运行：每个根因带「这次弄坏」与「仍没解决」两个确数；基线没跑过的题两边都不算', async () => {
    const clusters = failureClustersOf('run-sg-cand', 'run-sg-base')!
    expect(clusters).toEqual([
      { rootCause: 'result_defect', count: 4, sampleTaskIds: ['k-broken', 'k-missed', 'k-unresolved'], hurtCount: 1, unresolvedCount: 2 },
      { rootCause: 'risk_violation', count: 1, sampleTaskIds: ['k-risk-unresolved'], hurtCount: 0, unresolvedCount: 1 },
    ])
    // k-only-cand 基线没跑：计入失败总数，但既不算弄坏也不算没解决
    expect(clusters[0].count).toBeGreaterThan(clusters[0].hurtCount! + clusters[0].unresolvedCount!)
  })

  it('不给基线运行，或基线运行取不到：没有这两个数，形状与改动前一致', async () => {
    expect(failureClustersOf('run-sg-cand')).toEqual([
      { rootCause: 'result_defect', count: 4, sampleTaskIds: ['k-broken', 'k-missed', 'k-unresolved'] },
      { rootCause: 'risk_violation', count: 1, sampleTaskIds: ['k-risk-unresolved'] },
    ])
    expect(failureClustersOf('run-sg-cand', 'run-missing')).toEqual(failureClustersOf('run-sg-cand'))
    expect(failureClustersOf('run-sg-cand', null)).toEqual(failureClustersOf('run-sg-cand'))
  })

  it('逐题对比与它是同一个口径：弄坏总数、没解决总数两边一致', async () => {
    const clusters = failureClustersOf('run-sg-cand', 'run-sg-base')!
    const flips = caseFlipsOf('run-sg-base', 'run-sg-cand')!
    expect(clusters.reduce((n, c) => n + (c.hurtCount ?? 0), 0)).toBe(flips.broken.length)
    expect(clusters.reduce((n, c) => n + (c.unresolvedCount ?? 0), 0)).toBe(flips.bothFailed)
  })
})

describe('取数：预测核对', () => {
  it('预计修好且真修好、预计修好但仍没通过、没预计到却修好——三组互不重叠', () => {
    const outcome = predictionOutcomeOf({ taskIds: ['k-fixed-pred', 'k-missed'], note: '', actor: 'a', at: NOW }, 'run-sg-base', 'run-sg-cand')!
    expect(outcome).toEqual({ hit: ['k-fixed-pred'], missed: ['k-missed'], unexpected: ['k-fixed-unpred'] })
    const all = [...outcome.hit, ...outcome.missed, ...outcome.unexpected]
    expect(new Set(all).size).toBe(all.length)
  })

  it('基线没通过、这次仍没通过的题算「没修到」；基线本来就通过或没跑过的题不算任何一组', () => {
    const predict = (taskIds: string[]) => predictionOutcomeOf({ taskIds, note: '', actor: 'a', at: NOW }, 'run-sg-base', 'run-sg-cand')
    expect(predict(['k-missed', 'k-unresolved'])).toEqual({ hit: [], missed: ['k-missed', 'k-unresolved'], unexpected: ['k-fixed-pred', 'k-fixed-unpred'] })
    expect(predict(['k-only-cand'])).toEqual({ hit: [], missed: [], unexpected: ['k-fixed-pred', 'k-fixed-unpred'] })
    expect(predict(['k-pass'])).toEqual({ hit: [], missed: [], unexpected: ['k-fixed-pred', 'k-fixed-unpred'] })
  })

  it('没有预测，或任一份运行取不到 → 未采集', () => {
    expect(predictionOutcomeOf(null, 'run-sg-base', 'run-sg-cand')).toBeNull()
    expect(predictionOutcomeOf({ taskIds: [], note: '', actor: 'a', at: NOW }, 'run-sg-base', 'run-sg-cand')).toBeNull()
    expect(predictionOutcomeOf({ taskIds: ['k-missed'], note: '', actor: 'a', at: NOW }, 'run-missing', 'run-sg-cand')).toBeNull()
    expect(predictionOutcomeOf({ taskIds: ['k-missed'], note: '', actor: 'a', at: NOW }, 'run-sg-base', 'run-missing')).toBeNull()
  })
})

describe('审阅结论里的逐题读数', () => {
  const flips = { compared: 8, fixed: ['a', 'b', 'c', 'd'], broken: ['e', 'f'], bothPassed: 1, bothFailed: 1 }

  it('平均提升＝（修好−弄坏）÷对比题数，新伤害＝弄坏÷对比题数；弄坏了题记在限制里', () => {
    const { strengths, limitations } = perTaskReadings({ prediction: null }, { caseFlips: flips, predictionOutcome: null }, 'same')
    expect(strengths).toEqual([])
    expect(limitations).toEqual(['逐题对比 8 题（只看首样本）：修好 4 题，弄坏 2 题；平均提升 25.0 个百分点，新伤害 25.0 个百分点'])
  })

  it('没弄坏题：读数记在支撑里，新伤害为零；一个数都没少', () => {
    const { strengths, limitations } = perTaskReadings({ prediction: null }, { caseFlips: { ...flips, broken: [] }, predictionOutcome: null }, 'same')
    expect(limitations).toEqual([])
    expect(strengths).toEqual(['逐题对比 8 题（只看首样本）：修好 4 题，弄坏 0 题；平均提升 50.0 个百分点，新伤害 0.0 个百分点'])
  })

  it('评估条件不同或无法比较：注明逐题对比仅供参考', () => {
    expect(perTaskReadings({ prediction: null }, { caseFlips: flips }, 'changed').limitations[0]).toContain('（评估条件不同，逐题对比仅供参考）')
    expect(perTaskReadings({ prediction: null }, { caseFlips: flips }, 'unknown').limitations[0]).toContain('（评估条件无法比较，逐题对比仅供参考）')
  })

  it('预测核对：写明预计几题、命中几题、没修到几题；没预计到却修好与没法核对的另写；全按预测时记在支撑里', () => {
    const prediction = { taskIds: ['a', 'b', 'x'], note: '', actor: 'o', at: NOW }
    const off = perTaskReadings({ prediction }, { caseFlips: flips, predictionOutcome: { hit: ['a'], missed: ['b'], unexpected: ['c'] } }, 'same')
    expect(off.limitations).toEqual(['逐题对比 8 题（只看首样本）：修好 4 题，弄坏 2 题；平均提升 25.0 个百分点，新伤害 25.0 个百分点', '预测核对：预计修好 3 题，命中 1 题，没修到 1 题，没预计到却修好 1 题，另 1 题没法核对'])
    const asPredicted = perTaskReadings({ prediction: { taskIds: ['a', 'b'], note: '', actor: 'o', at: NOW } }, { caseFlips: flips, predictionOutcome: { hit: ['a', 'b'], missed: [], unexpected: [] } }, 'same')
    expect(asPredicted.strengths).toEqual(['预测核对：预计修好 2 题，命中 2 题'])
  })

  it('没有逐题对比就没有这两类读数；没有预测就不写预测核对', () => {
    expect(perTaskReadings({ prediction: null }, undefined, 'same')).toEqual({ strengths: [], limitations: [] })
    expect(perTaskReadings({ prediction: { taskIds: ['a'], note: '', actor: 'o', at: NOW } }, { caseFlips: flips, predictionOutcome: null }, 'same').limitations)
      .toHaveLength(1)
  })
})

describe('A. 提交提案时写预测', () => {
  it('题号去重后保存，记下谁写的、何时写的；不带预测或题号为空时没有预测，与改动前一致', async () => {
    const id = await createProposal('system_prompt')
    expect((await post(`${P}/${id}/baseline`, { evalRunId: 'run-sg-base' })).status).toBe(200)
    expect((await proposalOf(id)).prediction ?? null).toBeNull()

    const submitted = await post(`${P}/${id}/submit`, {
      actor: 'alice', prediction: { taskIds: ['k-fixed-pred', ' k-missed ', 'k-fixed-pred', ''], note: '  写明完成判定后这两题应能修好  ' },
    })
    expect(submitted.status).toBe(200)
    expect(submitted.body.proposal.status).toBe('submitted')
    expect(submitted.body.proposal.prediction.taskIds).toEqual(['k-fixed-pred', 'k-missed'])
    expect(submitted.body.proposal.prediction.note).toBe('写明完成判定后这两题应能修好')
    expect(submitted.body.proposal.prediction.actor).toBe('alice')
    expect(Date.parse(submitted.body.proposal.prediction.at)).not.toBeNaN()

    const empty = await createProposal('system_prompt')
    expect((await post(`${P}/${empty}/baseline`, { evalRunId: 'run-sg-base' })).status).toBe(200)
    expect((await post(`${P}/${empty}/submit`, { prediction: { taskIds: [] } })).status).toBe(200)
    expect((await proposalOf(empty)).prediction ?? null).toBeNull()
  })

  it('不在基线评测集里的题号、基线本来就能过的题、格式不对——都返回 400 并说明原因，提案仍是草稿，改正后可提交', async () => {
    const id = await createProposal('system_prompt')
    expect((await post(`${P}/${id}/baseline`, { evalRunId: 'run-sg-base' })).status).toBe(200)

    const unknown = await post(`${P}/${id}/submit`, { prediction: { taskIds: ['k-fixed-pred', 'no-such-task'] } })
    expect(unknown.status).toBe(400)
    expect(JSON.stringify(unknown.body)).toContain('不在基线评测集')
    expect(JSON.stringify(unknown.body)).toContain('no-such-task')

    const passing = await post(`${P}/${id}/submit`, { prediction: { taskIds: ['k-broken'] } })
    expect(passing.status).toBe(400)
    expect(JSON.stringify(passing.body)).toContain('本来就能过')

    for (const bad of ['k-fixed-pred', ['k-fixed-pred'], { taskIds: 'k-fixed-pred' }, { taskIds: [1] }]) {
      const malformed = await post(`${P}/${id}/submit`, { prediction: bad })
      expect(malformed.status, JSON.stringify(bad)).toBe(400)
    }

    const stillDraft = await proposalOf(id)
    expect(stillDraft.status).toBe('draft')
    expect(stillDraft.prediction ?? null).toBeNull()

    const fixed = await post(`${P}/${id}/submit`, { prediction: { taskIds: ['k-fixed-pred'] } })
    expect(fixed.status).toBe(200)
  })

  it('没有绑定基线时提交不了：被「缺少基线评测运行」拦下（400），不会留下预测', async () => {
    const id = await createProposal('system_prompt')
    const res = await post(`${P}/${id}/submit`, { prediction: { taskIds: ['k-fixed-pred'] } })
    expect(res.status).toBe(400)
    expect(res.body.blockers.map((b: any) => b.code)).toContain('baseline_missing')
    expect((await proposalOf(id)).prediction ?? null).toBeNull()
  })

  it('提交之后预测不可改：再次提交 409，原预测不变', async () => {
    await recordWith('system_prompt')
    const mine = await createProposal('system_prompt')
    expect((await post(`${P}/${mine}/baseline`, { evalRunId: 'run-sg-base' })).status).toBe(200)
    expect((await post(`${P}/${mine}/submit`, { prediction: { taskIds: ['k-fixed-pred'], note: '原预测' } })).status).toBe(200)
    const again = await post(`${P}/${mine}/submit`, { prediction: { taskIds: ['k-missed'], note: '想改' } })
    expect(again.status).toBe(409)
    expect((await proposalOf(mine)).prediction).toMatchObject({ taskIds: ['k-fixed-pred'], note: '原预测' })
  })

  it('预测锁定后换基线：新基线不含预测题号、或预测题在新基线首样本本就能过——都 400 且基线不变；同集仍不过的基线可换（2026-11-30 独立审查 finding 1）', async () => {
    const id = await createProposal('system_prompt')
    expect((await post(`${P}/${id}/baseline`, { evalRunId: 'run-sg-base' })).status).toBe(200)
    expect((await post(`${P}/${id}/submit`, { prediction: { taskIds: ['k-fixed-pred', 'k-missed'] } })).status).toBe(200)

    // 回归样本库的评测集不含预测题号 → 拒绝，基线不变
    const other = await post(`${P}/${id}/baseline`, { evalRunId: 'run-reg' })
    expect(other.status).toBe(400)
    expect(JSON.stringify(other.body)).toContain('不含预测题号')
    expect((await proposalOf(id)).baselineRunId).toBe('run-sg-base')

    const store = await import('../../../eval/store')
    // 同集、但预测题 k-fixed-pred 首样本已能过的运行 → 拒绝（算不成「修好」）
    store.appendRun({
      id: 'run-sg-swap-pass', setId, target: {}, k: 3, status: 'done', createdAt: Date.now(),
      aggregates: aggregates(0.5), attempts: attempts({ ...BASE, 'k-fixed-pred': true }),
    })
    const passing = await post(`${P}/${id}/baseline`, { evalRunId: 'run-sg-swap-pass' })
    expect(passing.status).toBe(400)
    expect(JSON.stringify(passing.body)).toContain('本来就能过')
    expect((await proposalOf(id)).baselineRunId).toBe('run-sg-base')

    // 同集、预测题仍不过的另一条基线 → 允许更换，预测原样保留
    store.appendRun({
      id: 'run-sg-base2', setId, target: {}, k: 3, status: 'done', createdAt: Date.now(),
      aggregates: aggregates(0.3), attempts: attempts(BASE),
    })
    const ok = await post(`${P}/${id}/baseline`, { evalRunId: 'run-sg-base2' })
    expect(ok.status).toBe(200)
    expect((await proposalOf(id)).baselineRunId).toBe('run-sg-base2')
    expect((await proposalOf(id)).prediction.taskIds).toEqual(['k-fixed-pred', 'k-missed'])
  })
})

describe('A. 记录探测时逐题核对', () => {
  it('核对结果写到探针上；三组互不重叠；没法比的题不并进任何一组；没写预测就没有核对结果', async () => {
    const hit = await recordWith('system_prompt', { prediction: { taskIds: ['k-fixed-pred', 'k-missed'], note: 'n' } })
    expect(hit.probes[0].caseFlips).toEqual({ compared: 7, fixed: ['k-fixed-pred', 'k-fixed-unpred'], broken: ['k-broken'], bothPassed: 1, bothFailed: 3 })
    expect(hit.probes[0].predictionOutcome).toEqual({ hit: ['k-fixed-pred'], missed: ['k-missed'], unexpected: ['k-fixed-unpred'] })

    const notCompared = await recordWith('system_prompt', { prediction: { taskIds: ['k-fixed-pred', 'k-only-cand'] } })
    expect(notCompared.probes[0].predictionOutcome).toEqual({ hit: ['k-fixed-pred'], missed: [], unexpected: ['k-fixed-unpred'] })

    const none = await recordWith('system_prompt')
    expect(none.probes[0].predictionOutcome ?? null).toBeNull()
  })
})

describe('D. 审阅结论里的逐题读数（全链）', () => {
  async function composeRecorded(prediction?: unknown, evalRunId = 'run-sg-cand') {
    const proposal = await recordWith('system_prompt', { prediction, evalRunId, withRegression: true })
    const composed = await post(`${P}/${proposal.id}/compose`, { variantId: 'v1', rationale: '通过率提升且回归无倒退' })
    expect(composed.status).toBe(200)
    return { id: proposal.id, gate: composed.body.proposal.derived.gate }
  }

  it('弄坏了题：逐题读数与预测核对都写进限制，数字正确', async () => {
    const { gate } = await composeRecorded({ taskIds: ['k-fixed-pred', 'k-missed'], note: 'n' })
    expect(gate.assessment.limitations).toContain('逐题对比 7 题（只看首样本）：修好 2 题，弄坏 1 题；平均提升 14.3 个百分点，新伤害 14.3 个百分点')
    expect(gate.assessment.limitations, JSON.stringify(gate.assessment)).toContain('预测核对：预计修好 2 题，命中 1 题，没修到 1 题，没预计到却修好 1 题')
  })

  it('没弄坏题：逐题读数记在支撑里；没写预测：不写预测核对', async () => {
    const { gate } = await composeRecorded(undefined, 'run-sg-clean')
    expect(gate.assessment.strengths).toContain('逐题对比 7 题（只看首样本）：修好 1 题，弄坏 0 题；平均提升 14.3 个百分点，新伤害 0.0 个百分点')
    expect(gate.assessment.limitations.some((l: string) => l.includes('逐题对比'))).toBe(false)
    expect(JSON.stringify(gate.assessment)).not.toContain('预测核对')
  })

  it('预测全部命中：预测核对记在支撑里；没弄坏题时逐题读数也在支撑里，限制里两条都没有', async () => {
    const { gate } = await composeRecorded({ taskIds: ['k-fixed-pred'], note: 'n' }, 'run-sg-clean')
    expect(gate.assessment.strengths).toContain('逐题对比 7 题（只看首样本）：修好 1 题，弄坏 0 题；平均提升 14.3 个百分点，新伤害 0.0 个百分点')
    expect(gate.assessment.strengths).toContain('预测核对：预计修好 1 题，命中 1 题')
    expect(gate.assessment.limitations.some((l: string) => l.includes('逐题对比') || l.includes('预测核对'))).toBe(false)
  })

  it('逐题数据不改变晋级判定：去掉之后通过与否、阻断、告警、置信档逐项相同', async () => {
    const { id, gate } = await composeRecorded({ taskIds: ['k-fixed-pred', 'k-missed'], note: 'n' })
    stripCaseData(id)
    const after = (await proposalOf(id)).derived.gate
    const pick = (g: any) => ({ ok: g.ok, blockers: g.blockers, warnings: g.warnings, lexOrder: g.lexOrder, confidence: g.assessment.confidence })
    expect(pick(after)).toEqual(pick(gate))
    // 去掉之后逐题读数确实消失了——上面的相等不是因为读数本来就没进报告
    expect(JSON.stringify(after.assessment)).not.toContain('逐题对比')
    expect(JSON.stringify(gate.assessment)).toContain('逐题对比')
  })
})

describe('B 与 C. 起草提示词里的逐题诊断', () => {
  it('有弄坏也有没解决：两张清单按根因计数，另给修好的题数；不含任何题号；提示先加触发前置条件', async () => {
    const proposal = await recordWith('system_prompt')
    expect(proposal.probes[0].status).toBe('recorded')
    const prompt = await drafterPrompt('system_prompt')
    const section = diagnosisSection(prompt)
    expect(section).toContain('【同面 1 次已记录探测的逐题诊断')
    expect(section).toContain('- 已修好：2 题')
    expect(section).toContain('这次弄坏的题（基线通过、候选没通过——优先修）：\n- result_defect：1 题')
    expect(section).toContain('仍没解决的题（基线与候选都没通过）：\n- result_defect：2 题\n- risk_violation：1 题')
    expect(section).toContain('起草时先修「这次弄坏的」，再攻「仍没解决的」')
    expect(section).toContain('优先给规则加触发前置条件缩小适用范围')
    for (const taskId of TASK_IDS) expect(prompt, taskId).not.toContain(taskId)
  })

  it('只修好、没弄坏：没有「弄坏」清单也不提示加前置条件；没有探测记录：不出诊断这一段', async () => {
    await recordWith('memory', { evalRunId: 'run-sg-clean' })
    const clean = diagnosisSection(await drafterPrompt('memory'))
    // 这个候选只修好 k-fixed-pred：k-fixed-unpred、k-missed、k-unresolved 三题仍没解决
    expect(clean).toContain('- 已修好：1 题')
    expect(clean).toContain('- 这次弄坏的题：无')
    expect(clean).toContain('- 仍没解决的题（基线与候选都没通过）：\n- result_defect：3 题\n- risk_violation：1 题')
    expect(clean).not.toContain('加触发前置条件')

    expect(diagnosisSection(await drafterPrompt('skills'))).toBe('')
  })

  it('较早的记录没有分过弄坏与没解决：弄坏过的那次不计入清单、写明次数并保留失败根因总数；没弄坏过的那次全按没解决计', async () => {
    const mixed = await recordWith('system_prompt')
    stripPerTaskCounts(mixed.id)
    const section = diagnosisSection(await drafterPrompt('system_prompt'))
    expect(section).toContain('【同面 1 次已记录探测的逐题诊断')
    expect(section).toContain('其中 1 次探测的失败题分不出「弄坏」还是「没解决」')
    expect(section).toContain('未计入下面两张清单；它们的失败根因总数：\n- result_defect：4 题\n- risk_violation：1 题')
    expect(section).toContain('- 这次弄坏的题：无')
    expect(section).toContain('- 仍没解决的题：无')
    // 逐题对比是引入两个确数之前的字段，较早的记录也有：既修好又弄坏的提示照常给
    expect(section).toContain('加触发前置条件')

    const cleanProbe = await recordWith('memory', { evalRunId: 'run-sg-clean' })
    stripPerTaskCounts(cleanProbe.id)
    const clean = diagnosisSection(await drafterPrompt('memory'))
    expect(clean).not.toContain('旧记录')
    expect(clean).toContain('- 仍没解决的题（基线与候选都没通过）：\n- result_defect：3 题\n- risk_violation：1 题')
  })

  it('没有逐题对比的探测（没有能比的基线运行）：失败根因总数照旧进提示词，写明分不出弄坏还是没解决', async () => {
    const proposal = await recordWith('system_prompt')
    stripCaseData(proposal.id)
    stripPerTaskCounts(proposal.id)
    const section = diagnosisSection(await drafterPrompt('system_prompt'))
    expect(section).toContain('【同面 1 次已记录探测的逐题诊断')
    expect(section).toContain('其中 1 次探测的失败题分不出「弄坏」还是「没解决」')
    expect(section).toContain('- result_defect：4 题')
    expect(section).toContain('- risk_violation：1 题')
    expect(section).toContain('- 这次弄坏的题：无')
    expect(section).toContain('- 已修好：0 题')
    for (const taskId of TASK_IDS) expect(section, taskId).not.toContain(taskId)
  })
})

describe('E. 经验条目带评估来源', () => {
  async function promoteRecorded(evalRunId: string) {
    const proposal = await recordWith('system_prompt', { evalRunId, withRegression: true })
    const composed = await post(`${P}/${proposal.id}/compose`, { variantId: 'v1', rationale: 'r' })
    expect(composed.status).toBe(200)
    expect(composed.body.proposal.derived.gate.ok, JSON.stringify(composed.body.proposal.derived.gate.blockers)).toBe(true)
    return { id: proposal.id }
  }

  it('晋级时生成的经验条目复制选中候选探针上的试卷与裁判指纹；探针没有指纹时条目上也没有', async () => {
    const withPrint = await promoteRecorded('run-sg-cand')
    const promoted = await post(`${P}/${withPrint.id}/promote`, {
      apply: false, actor: 'reviewer', reflection: { cue: '线索', lesson: '把完成判定写明', evidence: '通过率上升且回归无倒退' },
    })
    expect(promoted.status).toBe(200)
    expect(promoted.body.experience.evaluator).toEqual({ setHash: 'paper-a', setRevision: 2, judge: JUDGE })

    const plain = await promoteRecorded('run-sg-cand-plain')
    const promotedPlain = await post(`${P}/${plain.id}/promote`, {
      apply: false, actor: 'reviewer', reflection: { cue: '线索', lesson: '第二条经验', evidence: '通过率上升且回归无倒退' },
    })
    expect(promotedPlain.status).toBe(200)
    expect(promotedPlain.body.experience.evaluator ?? null).toBeNull()
  })

  it('起草提示词里的经验行：与现役冠军同条件的标「相同」，条件变了的标「条件已变」，没有指纹的不标', async () => {
    injectExperiences([
      { statement: '经验甲', evaluator: { setHash: 'paper-a', setRevision: 2, judge: JUDGE } },
      { statement: '经验乙', evaluator: { setHash: 'paper-b', setRevision: 2, judge: JUDGE } },
      { statement: '经验丙' },
    ])
    // 该面还没有冠军：没有参照，不标
    const before = await drafterPrompt('system_prompt')
    const lineOf = (prompt: string, text: string) => prompt.split('\n').find((l) => l.includes(text))!
    expect(lineOf(before, '经验甲')).not.toContain('［')

    const { id } = await promoteRecorded('run-sg-cand')
    expect((await post(`${P}/${id}/promote`, { apply: false, actor: 'reviewer' })).status).toBe(200)
    const after = await drafterPrompt('system_prompt')
    expect(lineOf(after, '经验甲')).toContain('［与现役冠军试卷、试卷版本、裁判相同］')
    expect(lineOf(after, '经验乙')).toContain('［条件已变（试卷）：注意是否仍适用］')
    expect(lineOf(after, '经验丙')).not.toContain('［')
  })

  it('条件标注只说真比过的项目：缺指纹的项目明说没法比，一个项目都没比上就不标', () => {
    const champion = { setHash: 'paper-a', setRevision: 2, judge: JUDGE }
    expect(evaluatorTag({ setHash: 'paper-a', setRevision: 2, judge: null }, champion)).toBe('［与现役冠军试卷、试卷版本相同；裁判没有指纹、没法比］')
    expect(evaluatorTag({ setHash: 'paper-a', setRevision: 2, judge: { ...JUDGE, tauYes: 0.9 } }, champion)).toBe('［条件已变（裁判）：注意是否仍适用］')
    expect(evaluatorTag(null, champion)).toBe('')
    expect(evaluatorTag({ setHash: 'paper-a', setRevision: 2, judge: JUDGE }, null)).toBe('')
    expect(evaluatorTag(null, null)).toBe('')
  })
})
