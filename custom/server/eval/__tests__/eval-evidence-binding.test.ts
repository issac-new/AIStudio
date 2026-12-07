// 可信离线评测证据绑定（规格 2026-12-07-outcome-eval-evidence-binding）。
// 判定端 mock 纪律同 eval-v2.test.ts（不依赖真端点存活）。
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Attempt, EvalRun, EvalExecutionEvidence } from '../types'
import { _useRunManifestDirForTests, _setTracesDirForTests, recordRunManifest } from '../../runmanifest/run-manifest'
import { executionForSample } from '../execution-evidence'
import { _useOutcomeStoreForTests } from '../../outcome/outcome-store'
import { resolveOutcomeRef } from '../outcome-ref'
import { _useStoreDirForTests, createSet, runReplayEval, getRun, loadEvalConfig } from '../index'
import { runSummary } from '../routes/shared'

describe('类型扩展存在性', () => {
  it('EvalRun/Attempt 携带 outcomeRef/costBasis/execution 类型', () => {
    const exec: EvalExecutionEvidence = {
      status: 'verified', sources: ['trace', 'runmanifest'], model: 'glm-5.3', provider: 'custom', runIds: ['r1'],
    }
    const attempt: Attempt = { taskId: 't1', sampleIdx: 1, verdicts: [], execution: exec }
    const run = {
      outcomeRef: { outcomeId: 'oc-1', contractVersion: 2 },
      costBasis: { currency: 'CNY', pricingFingerprint: 'sha256:x' },
    } as Partial<EvalRun>
    expect(attempt.execution?.status).toBe('verified')
    expect(run.outcomeRef?.contractVersion).toBe(2)
    expect(run.costBasis?.currency).toBe('CNY')
  })
})

describe('executionForSample（实际模型证据）', () => {
  let dir: string
  let traces: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'exec-ev-'))
    traces = join(dir, 'traces')
    mkdirSync(traces, { recursive: true })
    _useRunManifestDirForTests(join(dir, 'manifests'))
    _setTracesDirForTests(traces)
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  function writeTrace(sessionId: string, spans: Array<{ api_request_id: string; model: string; provider: string; started_at: number; phase?: string }>) {
    const lines = [
      { type: 'header', version: '1.2.0', session_id: sessionId, started_at: spans[0]?.started_at ?? 1, model: 'aim' },
      ...spans.map((s) => ({ type: 'chunk', kind: 'llm_span', phase: s.phase ?? 'post', session_id: sessionId, api_request_id: s.api_request_id, model: s.model, provider: s.provider, started_at: s.started_at })),
      { type: 'trailer', session_id: sessionId, ended_at: (spans.at(-1)?.started_at ?? 1) + 1, duration_ms: 1 },
    ]
    writeFileSync(join(traces, `${sessionId}.jsonl`), lines.map((l) => JSON.stringify(l)).join('\n') + '\n')
  }

  // recordRunManifest 落账用真实时钟，queryRunManifests 按真实时间窗过滤；
  // 测试 startedAt 取近当前时刻（秒级），避免被 90 天窗排除。
  const nowSec = () => Math.floor(Date.now() / 1000)

  it('无 sessionId（内联证据）→ undefined', () => {
    expect(executionForSample({})).toBeUndefined()
  })

  it('trace 缺席 → unverified/trace_missing', () => {
    const e = executionForSample({ sessionId: 'no-such' })!
    expect(e.status).toBe('unverified')
    expect(e.reason).toBe('trace_missing')
  })

  it('单一模型 + manifest 一致 → verified', () => {
    writeTrace('s1', [{ api_request_id: 'a1', model: 'glm-5.3', provider: 'custom', started_at: nowSec() }])
    recordRunManifest({ runId: 'r1', sessionId: 's1', profileId: 'p', model: 'glm-5.3', provider: 'custom', startedAt: Date.now() })
    const e = executionForSample({ sessionId: 's1' })!
    expect(e.status).toBe('verified')
    expect(e.model).toBe('glm-5.3')
    expect(e.provider).toBe('custom')
    expect(e.runIds).toContain('r1')
  })

  it('混合模型 → ambiguous/mixed_models', () => {
    writeTrace('s2', [
      { api_request_id: 'a1', model: 'glm-5.3', provider: 'custom', started_at: nowSec() },
      { api_request_id: 'a2', model: 'glm-5.3-flash', provider: 'custom', started_at: nowSec() + 1 },
    ])
    recordRunManifest({ runId: 'r2', sessionId: 's2', profileId: 'p', model: 'glm-5.3', provider: 'custom', startedAt: Date.now() })
    const e = executionForSample({ sessionId: 's2' })!
    expect(e.status).toBe('ambiguous')
    expect(e.reason).toBe('mixed_models')
  })

  it('manifest 缺席 → unverified/manifest_missing（事实仍记模型）', () => {
    writeTrace('s3', [{ api_request_id: 'a1', model: 'glm-5.3', provider: 'custom', started_at: nowSec() }])
    const e = executionForSample({ sessionId: 's3' })!
    expect(e.status).toBe('unverified')
    expect(e.reason).toBe('manifest_missing')
    expect(e.model).toBe('glm-5.3')
  })

  it('manifest 与 trace 模型冲突 → conflict', () => {
    writeTrace('s4', [{ api_request_id: 'a1', model: 'glm-5.3', provider: 'custom', started_at: nowSec() }])
    recordRunManifest({ runId: 'r4', sessionId: 's4', profileId: 'p', model: 'other-model', provider: 'custom', startedAt: Date.now() })
    const e = executionForSample({ sessionId: 's4' })!
    expect(e.status).toBe('conflict')
    expect(e.reason).toBe('manifest_trace_conflict')
  })

  it('span 样本只判对应 span 的模型（不被同会话其他 span 误伤）', () => {
    writeTrace('s5', [
      { api_request_id: 'a1', model: 'glm-5.3', provider: 'custom', started_at: nowSec() },
      { api_request_id: 'a2', model: 'glm-5.3-flash', provider: 'custom', started_at: nowSec() + 1 },
    ])
    recordRunManifest({ runId: 'r5', sessionId: 's5', profileId: 'p', model: 'glm-5.3-flash', provider: 'custom', startedAt: Date.now() })
    const e = executionForSample({ sessionId: 's5', spanRef: 'a2' })!
    expect(e.model).toBe('glm-5.3-flash')
    expect(e.status).toBe('verified')
  })
})

describe('resolveOutcomeRef（Outcome 版本冻结）', () => {
  let odir: string
  beforeEach(() => {
    odir = mkdtempSync(join(tmpdir(), 'outcome-'))
    _useOutcomeStoreForTests(odir)
  })
  afterEach(() => { _useOutcomeStoreForTests(null); rmSync(odir, { recursive: true, force: true }) })

  function writeContract(outcomeId: string, version: number) {
    const d = join(odir, outcomeId)
    mkdirSync(d, { recursive: true })
    writeFileSync(join(d, 'contract.json'), JSON.stringify({
      schemaVersion: 1, outcomeId, rootTaskId: 't', version, title: 'x', valueStatement: 'v',
      ownerPersonId: 'p', measures: [], acceptance: { statements: [], requiredEvidenceKinds: [] },
      scope: { included: [], excluded: [] }, riskTier: 'low', defaultReversibility: 'reversible',
      verificationOwnerId: 'v', contextPolicy: { allowedScopes: [], excludedSourceKinds: [] },
      learningOptIn: false, status: 'active', createdAt: 1, updatedAt: 1,
    }))
  }

  it('未传 outcomeId → 不绑定（旧行为）', () => {
    expect(resolveOutcomeRef({})).toEqual({ ok: true })
  })

  it('合同不存在 → 拒绝', () => {
    const r = resolveOutcomeRef({ outcomeId: 'oc-x' })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.problems[0]).toContain('不存在')
  })

  it('只传 outcomeId → 冻结当前版本', () => {
    writeContract('oc-1', 3)
    const r = resolveOutcomeRef({ outcomeId: 'oc-1' })
    expect(r).toEqual({ ok: true, ref: { outcomeId: 'oc-1', contractVersion: 3 } })
  })

  it('传了版本且与当前不符 → 拒绝（不冒充同版本复评）', () => {
    writeContract('oc-2', 5)
    const r = resolveOutcomeRef({ outcomeId: 'oc-2', contractVersion: 4 })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.problems[0]).toContain('版本')
  })

  it('传了版本且一致 → 通过', () => {
    writeContract('oc-3', 2)
    expect(resolveOutcomeRef({ outcomeId: 'oc-3', contractVersion: 2 })).toEqual({ ok: true, ref: { outcomeId: 'oc-3', contractVersion: 2 } })
  })
})

describe('运行落账（costBasis + execution + outcomeRef）', () => {
  let storeDir: string
  beforeEach(() => {
    storeDir = mkdtempSync(join(tmpdir(), 'eval-store-bind-'))
    _useStoreDirForTests(storeDir)
  })
  afterEach(() => rmSync(storeDir, { recursive: true, force: true }))

  const TASK = { id: 't1', problem: 'p', expectedBehavior: 'e', rubric: [{ id: 'a1', text: 'x', expect: 'yes' as const, kind: 'result' as const }] }

  it('有成本读数时冻结 costBasis；内联证据 execution 缺省；outcomeRef 透传', async () => {
    const created = createSet({ name: 'bind-1', track: 'e2e', tasks: [TASK] }, 'tester')
    const set = (created as { ok: true; set: { id: string } }).set
    const result = await runReplayEval(
      { setId: set.id, samples: { t1: [{ evidence: { transcript: 'ok', efficiency: { tokens: 100, costUsd: 0.5 } } }] }, actor: 'tester' },
      { judge: { config: loadEvalConfig(), ask: async () => ({ a1: 0.9 }) }, outcomeCtx: { runStartedAt: Date.now() } },
    )
    expect(result.ok).toBe(true)
    const run = getRun((result as { run: { id: string } }).run.id)!
    expect(run.costBasis?.currency).toBeTruthy()
    expect(run.costBasis?.pricingFingerprint).toMatch(/^sha256:/)
    expect(run.attempts[0].execution).toBeUndefined()
    expect(run.outcomeRef).toBeUndefined()
  })

  it('无效 outcomeRef 拒绝运行', async () => {
    const created = createSet({ name: 'bind-2', track: 'e2e', tasks: [TASK] }, 'tester')
    const set = (created as { ok: true; set: { id: string } }).set
    const result = await runReplayEval(
      { setId: set.id, samples: { t1: [{ evidence: { transcript: 'ok' } }] }, outcomeRef: { outcomeId: 'oc-missing' }, actor: 'tester' },
      { judge: { config: loadEvalConfig(), ask: async () => ({ a1: 0.9 }) }, outcomeCtx: { runStartedAt: Date.now() } },
    )
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.problems[0]).toContain('不存在')
  })
})

describe('runSummary 透出证据字段', () => {
  it('含 outcomeRef 与 costBasis（密封集摘要也带，不泄题）', () => {
    const run = {
      id: 'r1', setId: 's1', target: {}, k: 1, status: 'done', createdAt: 1,
      outcomeRef: { outcomeId: 'oc-1', contractVersion: 2 },
      costBasis: { currency: 'CNY', pricingFingerprint: 'sha256:x' },
      aggregates: {},
    } as never
    const s = runSummary(run)
    expect(s.outcomeRef).toEqual({ outcomeId: 'oc-1', contractVersion: 2 })
    expect(s.costBasis).toEqual({ currency: 'CNY', pricingFingerprint: 'sha256:x' })
  })
})
