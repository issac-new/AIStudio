# 可信离线评测证据绑定 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让 EvalRun 冻结 Outcome 版本引用、Attempt 携带实际模型执行证据、A/B 在同卷同质量约束下给出成本差，手写 `target.model` 不再进入 modelcap 能力矩阵。

**Architecture:** 全部改在既有 eval/outcome/runmanifest/modelcap/tokens 域内，复用既有测试文件，不新增测试面、不新增 npm 脚本、不新增账本。数据形状：`EvalRun.outcomeRef` + `EvalRun.costBasis` + `Attempt.execution`（含 verdict 与持久化证据）；`tokens/pricing` 增加规范化价目指纹；modelcap 只消费 `execution.verdict === 'verified'` 的 Attempt。

**Tech Stack:** TypeScript、vitest、Vue 3（client eval 视图）、既有 `custom/server/{eval,outcome,runmanifest,modelcap,tokens}` 模块。

## Global Constraints

- 不调用真实模型、不改 dispatcher、不自动刷新 modelcap、不改变现有路由决定（规格「明确不做」）。
- 缺失证据一律 `null`/`unavailable` 并带原因，不补零、不默认同等（仓规「fail-soft 不造假」）。
- 单一事实源：价目只认 `custom/server/tokens/pricing.ts`；Outcome 只认 `custom/server/outcome/outcome-store.ts` 的 `getContract`。
- 手写 `target.model` 只作展示标签；modelcap 实际模型只认 `execution.model/provider`。
- `verified` 判定口径集中在一处常量；trace 事实（逐 span 模型/provider）与判定口径分离持久化，便于口径后续调整不迁移历史数据。
- 新测试文件由回归矩阵 `vitest` 轴的 `custom/**/*.test.ts` 通配覆盖，不新增测试面。
- 提交前跑最小测试面；合并前 `npm run regress -- --scope merge`。
- 注释用中文，标识符用英文；注释只写约束与来源。

---

## File Structure

**Create:**
- `custom/server/eval/__tests__/eval-evidence-binding.test.ts` — OutcomeRef、costBasis、execution 证据、economic 结论的服务端测试
- `custom/client/eval/__tests__/eval-compare-cost.test.ts` — A/B 成本差与不可比原因的客户端渲染测试

**Modify:**
- `custom/server/tokens/pricing.ts` — 新增 `pricingFingerprint()`（规范化价目指纹）
- `custom/server/tokens/__tests__/pricing.test.ts` — 指纹稳定性用例
- `custom/server/eval/types.ts` — `EvalRun.outcomeRef/costBasis`、`Attempt.execution`、`EvalExecutionEvidence`/`EvalEconomicVerdict` 类型
- `custom/server/eval/runner.ts` — `ReplayRunInput.outcomeRef`、运行落账携带 `costBasis` 与 `execution`
- `custom/server/eval/routes/runs.ts` — POST /runs 与 rerun 解析并校验 `outcomeRef`
- `custom/server/eval/routes/shared.ts` — `runSummary` 透出 `outcomeRef/costBasis`
- `custom/server/eval/aggregate.ts` — `RunCompare.deltas.avgCostUsd` 与 `RunCompare.economic`
- `custom/server/modelcap/from-eval.ts` — 只消费 verified Attempt，拒绝原因新增三类
- `custom/server/modelcap/__tests__/from-eval.test.ts` — 手写标签/混合/冲突负例
- `custom/client/eval/api.ts` — DTO 增 `outcomeRef/costBasis/execution/economic`
- `custom/client/eval/views/EvalView.vue` — 启动表单加 Outcome ID；A/B 面板加成本差与经济结论
- `custom/client/eval/components/EvalReportPanel.vue` — 报告头显示 Outcome 版本与执行证据状态
- `custom/client/eval/i18n.ts` — 中英文词条
- `docs/superpowers/specs/2026-12-07-outcome-eval-evidence-binding.md` — 验证段回填真实读数

**账/设计同步（收尾）：**
- `team/shared/research/absorption-ledger.md` — L040 行 + 三条回看事项（编号落账时按实际最大号顺延）
- `config/mechanism-budget.json` — `changes[]` 增零增量记录
- `docs/DESIGN.md` §3.9/§6.4 已在规格批同步，本批按实现结果核对不另改

---

## Task 1: 价目指纹

**Files:**
- Modify: `custom/server/tokens/pricing.ts`（在 `estimateCost` 后新增函数）
- Test: `custom/server/tokens/__tests__/pricing.test.ts`

**Interfaces:**
- Consumes: `loadPricingTable(): PricingTable`、`PricingTable { currency, models }`
- Produces: `pricingFingerprint(table?: PricingTable): string | null` — 规范化价目指纹；空表/无模型返回 `null`

- [ ] **Step 1: Write the failing test**

在 `custom/server/tokens/__tests__/pricing.test.ts` 末尾追加：

```ts
describe('价目指纹（costBasis 单一事实源）', () => {
  beforeEach(() => resetPricingCacheForTests())

  it('同价目稳定、键序无关；价格/币种变化即变', () => {
    const a = T({ m: glm }, 'CNY')
    const b = T({ m: { ...glm } }, 'CNY') // 同内容不同对象
    expect(pricingFingerprint(a)).toBe(pricingFingerprint(b))
    expect(pricingFingerprint(a)).not.toBe(pricingFingerprint(T({ m: glm }, 'USD')))
    expect(pricingFingerprint(a)).not.toBe(pricingFingerprint(T({ m: { ...glm, input: { idle: 9, peak: 9 } } }, 'CNY')))
    expect(pricingFingerprint(a)).toMatch(/^sha256:[0-9a-f]{16}$/)
  })

  it('空表/无模型返回 null（不造假指纹）', () => {
    expect(pricingFingerprint({ currency: 'CNY', models: {} })).toBeNull()
  })

  it('缺省参数读当前加载表；未收录模型不参与指纹', () => {
    const table = loadPricingTable()
    const fp = pricingFingerprint()
    expect(fp).toBe(pricingFingerprint(table))
    expect(fp).toMatch(/^sha256:/)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run custom/server/tokens/__tests__/pricing.test.ts -t 价目指纹`
Expected: FAIL — `pricingFingerprint is not defined` / 导入错误

- [ ] **Step 3: Write minimal implementation**

在 `custom/server/tokens/pricing.ts` 的 `estimateCost` 之后追加：

```ts
import { createHash } from 'crypto'

/** 规范化价目指纹：币种 + 按模型键排序的价目内容 sha256 前 16 位。
 *  指纹绑定「这份价目表」而非「某个模型」，未收录模型不影响；空表返回 null（无依据不造假）。 */
export function pricingFingerprint(table: PricingTable = loadPricingTable()): string | null {
  const keys = Object.keys(table.models).sort()
  if (keys.length === 0) return null
  const body = JSON.stringify({ currency: table.currency, models: keys.map((k) => [k, table.models[k]]) })
  return `sha256:${createHash('sha256').update(body).digest('hex').slice(0, 16)}`
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run custom/server/tokens/__tests__/pricing.test.ts`
Expected: PASS（含既有用例）

- [ ] **Step 5: Commit**

```bash
git add custom/server/tokens/pricing.ts custom/server/tokens/__tests__/pricing.test.ts
git commit -m "feat(tokens): 价目规范化指纹 pricingFingerprint"
```

---

## Task 2: 类型扩展（EvalRun.outcomeRef / costBasis / Attempt.execution）

**Files:**
- Modify: `custom/server/eval/types.ts`

**Interfaces:**
- Consumes: 无（纯类型）
- Produces:
  - `EvalOutcomeRef { outcomeId: string; contractVersion: number }`
  - `EvalCostBasis { currency: string; pricingFingerprint: string }`
  - `EvalExecutionStatus = 'verified' | 'unverified' | 'ambiguous' | 'conflict'`
  - `EvalExecutionEvidence { status; sources; model?; provider?; runIds; reason? }`
  - `Attempt.execution?: EvalExecutionEvidence`
  - `EvalRun.outcomeRef?: EvalOutcomeRef`、`EvalRun.costBasis?: EvalCostBasis`
  - `EvalEconomicVerdict { verdict: 'lower_cost' | 'higher_or_equal_cost' | 'unavailable'; reasons: string[] }`

- [ ] **Step 1: Write the failing type-check probe**

新建 `custom/server/eval/__tests__/eval-evidence-binding.test.ts`，先写类型使用探针（实现前先红）：

```ts
// 可信离线评测证据绑定（规格 2026-12-07-outcome-eval-evidence-binding）。
import { describe, it, expect } from 'vitest'
import type { Attempt, EvalRun, EvalExecutionEvidence } from '../types'

describe('类型扩展存在性', () => {
  it('EvalRun/Attempt 携带 outcomeRef/costBasis/execution 类型', () => {
    const exec: EvalExecutionEvidence = {
      status: 'verified', sources: ['trace', 'runmanifest'], model: 'glm-5.3', provider: 'custom', runIds: ['r1'],
    }
    const attempt: Attempt = { taskId: 't1', sampleIdx: 1, verdicts: [], execution: exec }
    const run = { outcomeRef: { outcomeId: 'oc-1', contractVersion: 2 }, costBasis: { currency: 'CNY', pricingFingerprint: 'sha256:x' } } as Partial<EvalRun>
    expect(attempt.execution?.status).toBe('verified')
    expect(run.outcomeRef?.contractVersion).toBe(2)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run custom/server/eval/__tests__/eval-evidence-binding.test.ts`
Expected: FAIL — `EvalExecutionEvidence`/`outcomeRef` 不存在（TS 编译错）

- [ ] **Step 3: Write minimal implementation**

在 `custom/server/eval/types.ts` 的 `EvalRunTarget`（约 561 行）后追加类型，并给 `Attempt`、`EvalRun` 加字段：

```ts
/** Outcome 引用（2026-12-07 可信离线评测）：冻结「按哪版成果定义解释运行」。
 *  只绑定解释口径，不代表业务成果已达成；版本变化即拒绝同卷复评。 */
export interface EvalOutcomeRef {
  outcomeId: string
  contractVersion: number
}

/** 计价依据：成本读数来自哪份价目表（币种 + 规范化指纹）；价目漂移即不可比。 */
export interface EvalCostBasis {
  currency: string
  pricingFingerprint: string
}

/** Attempt 实际执行证据的判定态。verified 需 trace 与 runmanifest 互证；
 *  口径集中在 from-eval/execution 一处常量，trace 事实与口径分离持久化。 */
export type EvalExecutionStatus = 'verified' | 'unverified' | 'ambiguous' | 'conflict'

export interface EvalExecutionEvidence {
  status: EvalExecutionStatus
  /** 证据来源（trace 逐 span / runmanifest 记录），缺席即降级。 */
  sources: Array<'trace' | 'runmanifest'>
  /** 实际执行模型/上游（仅 trace 逐 span 一致时非空）。 */
  model?: string
  provider?: string
  /** 覆盖样本执行段的 runIds（span 样本只列相关段）。 */
  runIds: string[]
  /** 降级/冲突原因（人读一句 + 机读词）。 */
  reason?: string
}

/** 经济性结论：只有全部兼容与质量条件满足才给 lower_cost/higher_or_equal_cost。 */
export interface EvalEconomicVerdict {
  verdict: 'lower_cost' | 'higher_or_equal_cost' | 'unavailable'
  reasons: string[]
}
```

在 `Attempt`（约 459 行）的 `judgedAt?` 后加：

```ts
  /** 实际模型执行证据（2026-12-07）：target.model 只是声明标签，模型能力只认此字段。 */
  execution?: EvalExecutionEvidence
```

在 `EvalRun`（约 598 行）的 `judgeFingerprint?` 后加：

```ts
  /** Outcome 版本引用（可选；未绑定=旧行为）。 */
  outcomeRef?: EvalOutcomeRef
  /** 成本计价依据（存在成本读数时冻结；缺=成本不可比）。 */
  costBasis?: EvalCostBasis
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run custom/server/eval/__tests__/eval-evidence-binding.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add custom/server/eval/types.ts custom/server/eval/__tests__/eval-evidence-binding.test.ts
git commit -m "feat(eval): EvalRun/Attempt 证据绑定类型扩展"
```

---

## Task 3: Attempt 执行证据解析（executionFromSample）

**Files:**
- Create: `custom/server/eval/execution-evidence.ts`
- Modify: `custom/server/eval/runner.ts`（调用）
- Test: `custom/server/eval/__tests__/eval-evidence-binding.test.ts`

**Interfaces:**
- Consumes: `queryRunManifests({ runId | sessionId })`、`inspectTrace(sessionId)`、`spanEvidenceFromRows`、`RunManifest { runId, sessionId, model, provider, startedAt }`
- Produces: `executionForSample(sample: { sessionId?: string; spanRef?: string }, deps?: { tracesDir?: string; now?: number }): EvalExecutionEvidence | undefined`
  - 返回 `undefined` 仅当样本无 sessionId（内联证据，无执行面）。
  - 判定口径常量 `EXECUTION_REQUIRE_RUNMANIFEST = true`（本批规格 D4；口径与事实分离）。

**判定规则（写进实现注释）：**
- 无 sessionId → `undefined`（内联证据无执行面）。
- trace 不存在/读失败 → `unverified`，reason `trace_missing`。
- trace 内无任何 LLM span（含该 spanRef）→ `unverified`，reason `no_llm_span`。
- 相关 LLM span 的 model 集合 >1 → `ambiguous`，reason `mixed_models`。
- runmanifest 缺席（无匹配 runId）→ `unverified`，reason `manifest_missing`（事实仍记 model/provider）。
- manifest 与 trace 的 model 或 provider 冲突 → `conflict`，reason `manifest_trace_conflict`。
- 单一模型 + manifest 一致 → `verified`。

span 样本只取 `spanRef` 对应 `api_request_id` 的 LLM span（含其工具子 span 的父调用）判定模型；整会话样本取全部 LLM span。

- [ ] **Step 1: Write the failing test**

在 `eval-evidence-binding.test.ts` 追加（用 `_useRunManifestDirForTests` + `_setTracesDirForTests` 隔离）：

```ts
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _useRunManifestDirForTests, _setTracesDirForTests, recordRunManifest } from '../../runmanifest/run-manifest'
import { executionForSample } from '../execution-evidence'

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

  it('无 sessionId（内联证据）→ undefined', () => {
    expect(executionForSample({})).toBeUndefined()
  })

  it('trace 缺席 → unverified/trace_missing', () => {
    const e = executionForSample({ sessionId: 'no-such' })!
    expect(e.status).toBe('unverified')
    expect(e.reason).toBe('trace_missing')
  })

  it('单一模型 + manifest 一致 → verified', () => {
    writeTrace('s1', [{ api_request_id: 'a1', model: 'glm-5.3', provider: 'custom', started_at: 1000 }])
    recordRunManifest({ runId: 'r1', sessionId: 's1', profileId: 'p', model: 'glm-5.3', provider: 'custom', startedAt: 1000 })
    const e = executionForSample({ sessionId: 's1' })!
    expect(e.status).toBe('verified')
    expect(e.model).toBe('glm-5.3')
    expect(e.provider).toBe('custom')
    expect(e.runIds).toContain('r1')
  })

  it('混合模型 → ambiguous/mixed_models', () => {
    writeTrace('s2', [
      { api_request_id: 'a1', model: 'glm-5.3', provider: 'custom', started_at: 1000 },
      { api_request_id: 'a2', model: 'glm-5.3-flash', provider: 'custom', started_at: 1001 },
    ])
    recordRunManifest({ runId: 'r2', sessionId: 's2', profileId: 'p', model: 'glm-5.3', provider: 'custom', startedAt: 1000 })
    const e = executionForSample({ sessionId: 's2' })!
    expect(e.status).toBe('ambiguous')
    expect(e.reason).toBe('mixed_models')
  })

  it('manifest 缺席 → unverified/manifest_missing（事实仍记模型）', () => {
    writeTrace('s3', [{ api_request_id: 'a1', model: 'glm-5.3', provider: 'custom', started_at: 1000 }])
    const e = executionForSample({ sessionId: 's3' })!
    expect(e.status).toBe('unverified')
    expect(e.reason).toBe('manifest_missing')
    expect(e.model).toBe('glm-5.3')
  })

  it('manifest 与 trace 模型冲突 → conflict', () => {
    writeTrace('s4', [{ api_request_id: 'a1', model: 'glm-5.3', provider: 'custom', started_at: 1000 }])
    recordRunManifest({ runId: 'r4', sessionId: 's4', profileId: 'p', model: 'other-model', provider: 'custom', startedAt: 1000 })
    const e = executionForSample({ sessionId: 's4' })!
    expect(e.status).toBe('conflict')
    expect(e.reason).toBe('manifest_trace_conflict')
  })

  it('span 样本只判对应 span 的模型（不被同会话其他 span 误伤）', () => {
    writeTrace('s5', [
      { api_request_id: 'a1', model: 'glm-5.3', provider: 'custom', started_at: 1000 },
      { api_request_id: 'a2', model: 'glm-5.3-flash', provider: 'custom', started_at: 1001 },
    ])
    recordRunManifest({ runId: 'r5', sessionId: 's5', profileId: 'p', model: 'glm-5.3-flash', provider: 'custom', startedAt: 1000 })
    const e = executionForSample({ sessionId: 's5', spanRef: 'a2' })!
    expect(e.model).toBe('glm-5.3-flash')
    expect(e.status).toBe('verified')
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run custom/server/eval/__tests__/eval-evidence-binding.test.ts -t executionForSample`
Expected: FAIL — `execution-evidence` 模块不存在

- [ ] **Step 3: Write minimal implementation**

新建 `custom/server/eval/execution-evidence.ts`：

```ts
// overlay[eval] Attempt 实际模型执行证据（规格 2026-12-07 D3/D4）。
// 判定口径集中在本文件常量：trace 事实（逐 span model/provider）与判定口径分离，
// 口径后续调整（如 trace 为主）只改常量不迁移历史 EvalRun。
import { inspectTrace } from './trace-sampler'
import { queryRunManifests } from '../runmanifest/run-manifest'
import type { EvalExecutionEvidence } from './types'

/** 规格 D4 原判：verified 需 runmanifest 与 trace 互证。trace 事实始终落账（model/provider）。 */
const EXECUTION_REQUIRE_RUNMANIFEST = true

interface SpanModelRow { model?: string; provider?: string; api_request_id?: string }

function spanModelsOf(rows: Array<Record<string, unknown>>, spanRef?: string): Array<{ model: string; provider: string }> {
  const out: Array<{ model: string; provider: string }> = []
  for (const r of rows) {
    if (r.type !== 'chunk' || r.kind !== 'llm_span') continue
    // span 样本只判对应逻辑调用的模型；工具子 span 归属其 api_request_id 父调用。
    if (spanRef && r.api_request_id !== spanRef) continue
    if (typeof r.model === 'string' && r.model) {
      out.push({ model: r.model, provider: typeof r.provider === 'string' ? r.provider : '' })
    }
  }
  return out
}

/** 解析一个样本的实际执行证据。无 sessionId（内联证据）返回 undefined。 */
export function executionForSample(
  sample: { sessionId?: string; spanRef?: string },
  deps: { tracesDir?: string } = {},
): EvalExecutionEvidence | undefined {
  if (!sample.sessionId) return undefined
  const inspected = inspectTrace(sample.sessionId, deps.tracesDir ? { tracesDir: deps.tracesDir } : {})
  if (!inspected.ok) {
    return { status: 'unverified', sources: [], runIds: [], reason: 'trace_missing' }
  }
  const rows = (inspected.rows ?? []) as Array<Record<string, unknown>>
  const models = spanModelsOf(rows, sample.spanRef)
  if (models.length === 0) {
    return { status: 'unverified', sources: ['trace'], runIds: [], reason: 'no_llm_span' }
  }
  const distinctModels = [...new Set(models.map((m) => m.model))]
  const distinctProviders = [...new Set(models.map((m) => m.provider).filter(Boolean))]
  const facts = {
    sources: ['trace'] as Array<'trace' | 'runmanifest'>,
    model: distinctModels.length === 1 ? distinctModels[0] : undefined,
    provider: distinctProviders.length === 1 ? distinctProviders[0] : undefined,
  }

  // span 样本只覆盖该调用的执行段；整会话样本覆盖会话内全部 LLM span。
  const manifests = queryRunManifests({ sessionId: sample.sessionId, days: 90, limit: 1000 }).entries
  const runIds = manifests.map((m) => m.runId)

  if (distinctModels.length > 1) {
    return { ...facts, status: 'ambiguous', runIds, reason: 'mixed_models' }
  }
  if (EXECUTION_REQUIRE_RUNMANIFEST && manifests.length === 0) {
    return { ...facts, status: 'unverified', runIds, reason: 'manifest_missing' }
  }
  const conflict = manifests.some((m) =>
    (facts.model && m.model !== facts.model) || (facts.provider && m.provider && m.provider !== facts.provider))
  if (conflict) {
    return { ...facts, sources: ['trace', 'runmanifest'], status: 'conflict', runIds, reason: 'manifest_trace_conflict' }
  }
  return { ...facts, sources: ['trace', 'runmanifest'], status: 'verified', runIds }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run custom/server/eval/__tests__/eval-evidence-binding.test.ts -t executionForSample`
Expected: PASS（7 例）

- [ ] **Step 5: Commit**

```bash
git add custom/server/eval/execution-evidence.ts custom/server/eval/__tests__/eval-evidence-binding.test.ts
git commit -m "feat(eval): Attempt 实际模型执行证据解析"
```

---

## Task 4: OutcomeRef 解析与校验（resolveOutcomeRef）

**Files:**
- Create: `custom/server/eval/outcome-ref.ts`
- Test: `custom/server/eval/__tests__/eval-evidence-binding.test.ts`

**Interfaces:**
- Consumes: `getContract(outcomeId): OutcomeContract | null`、`_useOutcomeStoreForTests(dir)`
- Produces:
  - `resolveOutcomeRef(input: { outcomeId?: string; contractVersion?: number }): { ok: true; ref?: EvalOutcomeRef } | { ok: false; problems: string[] }`
  - 规则：未传 outcomeId → `{ ok: true }`（不绑定）；合同不存在/读取失败 → 拒绝；传了 contractVersion 且与当前版本不符 → 拒绝；只传 outcomeId → 冻结当前版本。

- [ ] **Step 1: Write the failing test**

在 `eval-evidence-binding.test.ts` 追加：

```ts
import { _useOutcomeStoreForTests } from '../../outcome/outcome-store'
import { resolveOutcomeRef } from '../outcome-ref'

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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run custom/server/eval/__tests__/eval-evidence-binding.test.ts -t resolveOutcomeRef`
Expected: FAIL — `outcome-ref` 模块不存在

- [ ] **Step 3: Write minimal implementation**

新建 `custom/server/eval/outcome-ref.ts`：

```ts
// overlay[eval] Outcome 版本引用解析（规格 2026-12-07 D2）。
// 版本由服务端在运行时冻结，客户端自报版本不可信；复评版本变化即拒绝。
import { getContract } from '../outcome/outcome-store'
import type { EvalOutcomeRef } from './types'

export type ResolveOutcomeRefResult =
  | { ok: true; ref?: EvalOutcomeRef }
  | { ok: false; problems: string[] }

export function resolveOutcomeRef(input: { outcomeId?: string; contractVersion?: number }): ResolveOutcomeRefResult {
  const outcomeId = typeof input.outcomeId === 'string' ? input.outcomeId.trim() : ''
  if (!outcomeId) return { ok: true }
  const contract = getContract(outcomeId)
  if (!contract) {
    return { ok: false, problems: [`Outcome 合同不存在或读取失败：${outcomeId}（不静默降级为未绑定运行）`] }
  }
  if (input.contractVersion !== undefined && input.contractVersion !== contract.version) {
    return { ok: false, problems: [`Outcome 合同版本不符：期望 v${input.contractVersion}，当前 v${contract.version}（须显式新建运行，不能冒充同版本复评）`] }
  }
  return { ok: true, ref: { outcomeId, contractVersion: contract.version } }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run custom/server/eval/__tests__/eval-evidence-binding.test.ts -t resolveOutcomeRef`
Expected: PASS（5 例）

- [ ] **Step 5: Commit**

```bash
git add custom/server/eval/outcome-ref.ts custom/server/eval/__tests__/eval-evidence-binding.test.ts
git commit -m "feat(eval): Outcome 版本引用解析与冻结"
```

---

## Task 5: 运行器落账 costBasis 与 execution

**Files:**
- Modify: `custom/server/eval/runner.ts`

**Interfaces:**
- Consumes: `resolveOutcomeRef`、`executionForSample`、`pricingFingerprint()`、`estimateCost`（已在 runner 内 `costOfTokens`）
- Produces: `runReplayEval` 的 `input.outcomeRef?`；落账的 `EvalRun.costBasis?`、`Attempt.execution?`

- [ ] **Step 1: Write the failing test**

在 `eval-evidence-binding.test.ts` 追加（复用 eval-v2 的 `createSet`/`runReplayEval` 模式）：

```ts
import { _useStoreDirForTests, createSet, runReplayEval, getRun, loadEvalConfig } from '../index'

describe('运行落账（costBasis + execution + outcomeRef）', () => {
  let storeDir: string
  beforeEach(() => {
    storeDir = mkdtempSync(join(tmpdir(), 'eval-store-bind-'))
    _useStoreDirForTests(storeDir)
  })
  afterEach(() => rmSync(storeDir, { recursive: true, force: true }))

  it('有成本读数时冻结 costBasis；execution 随 Attempt 落账；outcomeRef 透传', async () => {
    const created = createSet({ name: 'bind-1', track: 'e2e', tasks: [{ id: 't1', problem: 'p', expectedBehavior: 'e', rubric: [{ id: 'a1', text: 'x', expect: 'yes', kind: 'result' }] }] }, 'tester')
    const set = (created as { ok: true; set: { id: string } }).set
    const result = await runReplayEval(
      { setId: set.id, samples: { t1: [{ evidence: { transcript: 'ok', efficiency: { tokens: 100, costUsd: 0.5 } } }] }, outcomeRef: undefined, actor: 'tester' },
      { judge: { config: loadEvalConfig(), ask: async () => ({ a1: 0.9 }) }, outcomeCtx: { runStartedAt: Date.now() } },
    )
    expect(result.ok).toBe(true)
    const run = getRun((result as { run: { id: string } }).run.id)!
    // 内联证据有 costUsd → 冻结 costBasis；无 sessionId → execution 缺省（内联无执行面）
    expect(run.costBasis?.currency).toBeTruthy()
    expect(run.costBasis?.pricingFingerprint).toMatch(/^sha256:/)
    expect(run.attempts[0].execution).toBeUndefined()
  })

  it('无效 outcomeRef 拒绝运行', async () => {
    const created = createSet({ name: 'bind-2', track: 'e2e', tasks: [{ id: 't1', problem: 'p', expectedBehavior: 'e', rubric: [{ id: 'a1', text: 'x', expect: 'yes', kind: 'result' }] }] }, 'tester')
    const set = (created as { ok: true; set: { id: string } }).set
    const result = await runReplayEval(
      { setId: set.id, samples: { t1: [{ evidence: { transcript: 'ok' } }] }, outcomeRef: { outcomeId: 'oc-missing' }, actor: 'tester' },
      { judge: { config: loadEvalConfig(), ask: async () => ({ a1: 0.9 }) }, outcomeCtx: { runStartedAt: Date.now() } },
    )
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.problems[0]).toContain('不存在')
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run custom/server/eval/__tests__/eval-evidence-binding.test.ts -t 运行落账`
Expected: FAIL — `outcomeRef` 入参不被识别 / `costBasis` 未落账

- [ ] **Step 3: Write minimal implementation**

在 `custom/server/eval/runner.ts`：

1. `ReplayRunInput`（约 200 行）加：

```ts
  /** Outcome 版本引用（可选）：服务端运行时冻结当前版本；版本不符拒绝。 */
  outcomeRef?: { outcomeId: string; contractVersion?: number }
```

2. 顶部 import 加：

```ts
import { resolveOutcomeRef } from './outcome-ref'
import { executionForSample } from './execution-evidence'
import { pricingFingerprint } from '../tokens/pricing'
```

3. `runReplayEval` 开头（`const current = getSet(...)` 之后）解析 Outcome：

```ts
  const outcomeResolution = resolveOutcomeRef(input.outcomeRef ?? {})
  if (!outcomeResolution.ok) return { ok: false, problems: outcomeResolution.problems }
```

4. attempt 构造处（约 376 行）加 execution：

```ts
      const execution = executionForSample({ sessionId: sample.sessionId, spanRef: sample.spanRef })
      const attempt: Attempt = {
        taskId: task.id,
        sampleIdx: i + 1,
        ...(sample.sessionId ? { sessionId: sample.sessionId } : {}),
        ...(sample.spanRef ? { spanRef: sample.spanRef } : {}),
        ...(execution ? { execution } : {}),
        verdicts: judged.verdicts,
        judgeMeta: judged.judgeMeta,
        ...(evidence.efficiency ? { efficiency: evidence.efficiency } : {}),
        ...(evidence.toolCalls ? { toolCalls: evidence.toolCalls } : {}),
        judgedAt: now(),
      }
```

5. run 构造处（约 400 行）加 costBasis 与 outcomeRef：

```ts
  const anyCost = attempts.some((a) => typeof a.efficiency?.costUsd === 'number')
  const fp = anyCost ? pricingFingerprint() : null
  const run: EvalRun = {
    id: `erun-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    setId: set.id,
    setHash: set.contentHash,
    setRevision: set.revision,
    target: input.target ?? {},
    k: maxK,
    status: 'done',
    evidenceMode,
    attempts,
    aggregates: {} as EvalRun['aggregates'],
    judgeFingerprint: { models: config.judgeModels, backend: config.judgeBaseUrl, tauYes: config.tauYes, tauNo: config.tauNo },
    createdAt: now(),
    ...(input.actor ? { createdBy: input.actor } : {}),
    ...(input.note ? { note: input.note } : {}),
    ...(outcomeResolution.ref ? { outcomeRef: outcomeResolution.ref } : {}),
    ...(anyCost && fp ? { costBasis: { currency: 'CNY', pricingFingerprint: fp } } : {}),
    ...(set.clarifications?.length ? { clarifications: set.clarifications } : {}),
  }
```

注意：`costBasis.currency` 从 `loadPricingTable().currency` 取（不硬编码）；把 `pricingFingerprint` 调用处改为同时返回 currency，或在 runner 内 `const table = loadPricingTable()` 后取 `table.currency`。

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run custom/server/eval/__tests__/eval-evidence-binding.test.ts -t 运行落账`
Expected: PASS（2 例）

- [ ] **Step 5: Commit**

```bash
git add custom/server/eval/runner.ts custom/server/eval/__tests__/eval-evidence-binding.test.ts
git commit -m "feat(eval): 运行落账 costBasis 与 Attempt execution"
```

---

## Task 6: 路由接线（POST /runs 与 rerun 解析 outcomeRef）

**Files:**
- Modify: `custom/server/eval/routes/runs.ts`
- Modify: `custom/server/eval/routes/shared.ts`（`runSummary` 透出）

**Interfaces:**
- Consumes: `resolveOutcomeRef`
- Produces: POST /runs 与 POST /runs/:id/rerun 接受 `body.outcomeRef = { outcomeId, contractVersion? }`；rerun 继承 base.outcomeRef 并校验版本；`runSummary` 含 `outcomeRef/costBasis`

- [ ] **Step 1: Write the failing test**

在 `eval-evidence-binding.test.ts` 追加（HTTP 层用既有 controller 测试模式；若过重可改为直接调 `resolveOutcomeRef` 已覆盖，这里只锁 runSummary 透出）：

```ts
import { runSummary } from '../routes/shared'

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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run custom/server/eval/__tests__/eval-evidence-binding.test.ts -t runSummary`
Expected: FAIL — `s.outcomeRef` undefined

- [ ] **Step 3: Write minimal implementation**

1. `custom/server/eval/routes/shared.ts` 的 `runSummary` 加：

```ts
    ...(run.outcomeRef ? { outcomeRef: run.outcomeRef } : {}),
    ...(run.costBasis ? { costBasis: run.costBasis } : {}),
```

2. `custom/server/eval/routes/runs.ts` 的 `postRuns`：在 `const target = ...` 后解析并传入：

```ts
const outcomeRef = (body.outcomeRef ?? undefined) as { outcomeId?: string; contractVersion?: number } | undefined
```

并在 `runReplayEval` 的 input 里加 `...(outcomeRef?.outcomeId ? { outcomeRef: { outcomeId: outcomeRef.outcomeId, ...(outcomeRef.contractVersion !== undefined ? { contractVersion: outcomeRef.contractVersion } : {}) } } : {})`。

3. `postRunsIdRerun`：继承 base.outcomeRef 并校验版本仍一致（`resolveOutcomeRef` 在 runner 内已做；rerun 只需把 base.outcomeRef 作为 input.outcomeRef 传入，版本不符由 runner 拒绝）：

```ts
    ...(base.outcomeRef ? { outcomeRef: { outcomeId: base.outcomeRef.outcomeId, contractVersion: base.outcomeRef.contractVersion } } : {}),
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run custom/server/eval/__tests__/eval-evidence-binding.test.ts -t runSummary`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add custom/server/eval/routes/runs.ts custom/server/eval/routes/shared.ts custom/server/eval/__tests__/eval-evidence-binding.test.ts
git commit -m "feat(eval): 路由接线 outcomeRef 与 runSummary 透出"
```

---

## Task 7: modelcap 只消费 verified Attempt

**Files:**
- Modify: `custom/server/modelcap/from-eval.ts`
- Test: `custom/server/modelcap/__tests__/from-eval.test.ts`

**Interfaces:**
- Consumes: `Attempt.execution?: EvalExecutionEvidence`
- Produces: 拒绝原因新增 `execution_missing` / `execution_unverified` / `execution_ambiguous` / `execution_conflict`；observation 的 `model/provider` 来自 `execution`

- [ ] **Step 1: Write the failing test**

在 `from-eval.test.ts` 追加（改 `makeRun` 支持 execution）：

```ts
function attemptOf(taskId: string, passed: boolean, execution?: object) {
  return { taskId, sampleIdx: 1, passed, verdicts: [], ...(execution ? { execution } : {}) }
}

describe('modelcap 只消费 verified Attempt（手写标签不作事实）', () => {
  it('手写 target.model 无 execution → 拒绝，不进矩阵', () => {
    const run = makeRun({ attempts: [attemptOf('t1', true)] }) // 无 execution
    const r = observationsFromEvalRuns({ runs: [run], setOf: () => makeSet() })
    expect(r.observations).toHaveLength(0)
    expect(r.rejected.some((x) => x.reason === 'execution_missing')).toBe(true)
  })

  it('verified execution → 用实际 model/provider，不用 target.model', () => {
    const run = makeRun({
      target: { model: 'DECLARED-ALIAS' },
      attempts: [attemptOf('t1', true, { status: 'verified', sources: ['trace', 'runmanifest'], model: 'glm-5.3', provider: 'custom', runIds: ['r1'] })],
    })
    const r = observationsFromEvalRuns({ runs: [run], setOf: () => makeSet() })
    expect(r.observations[0]).toMatchObject({ model: 'glm-5.3', provider: 'custom' })
  })

  it('ambiguous/conflict/unverified 分别拒绝', () => {
    for (const [status, reason] of [['ambiguous', 'execution_ambiguous'], ['conflict', 'execution_conflict'], ['unverified', 'execution_unverified']] as const) {
      const run = makeRun({ attempts: [attemptOf('t1', true, { status, sources: ['trace'], model: 'm', provider: 'p', runIds: [], reason: 'x' })] })
      const r = observationsFromEvalRuns({ runs: [run], setOf: () => makeSet() })
      expect(r.observations).toHaveLength(0)
      expect(r.rejected.some((x) => x.reason === reason)).toBe(true)
    }
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run custom/server/modelcap/__tests__/from-eval.test.ts -t 只消费`
Expected: FAIL — 现有逻辑用 `run.target.model`，无 `execution_missing` 拒绝

- [ ] **Step 3: Write minimal implementation**

在 `custom/server/modelcap/from-eval.ts`：

1. 头注「口径」加一条：模型只认 `Attempt.execution`（verified），手写 `target.model` 不作路由事实。
2. 把 run 级 `model` 检查（约 75 行 `const model = ...run.target?.model...`）改为 attempt 级：删除 run 级 `model_missing` 提前拒绝，改在 attempt 循环内判定。
3. 在 attempt 循环内（`const first = ...` 之后）加：

```ts
      const execution = first.execution
      if (!execution) {
        rejected.push({ runId: run.id, taskId, reason: 'execution_missing' })
        continue
      }
      if (execution.status !== 'verified') {
        rejected.push({ runId: run.id, taskId, reason: `execution_${execution.status}` })
        continue
      }
```

4. observation 构造改为：

```ts
      observations.push({
        model: execution.model ?? '',
        provider: execution.provider ?? null,
        category,
        difficulty: task.difficulty ?? null,
        passed: first.passed === true ? 1 : 0,
        total: 1,
        setHash: run.setHash ?? set.contentHash ?? null,
        at: new Date(run.createdAt).toISOString(),
      })
```

注意：删掉 run 级 `if (!model)` 拒绝后，既有测试 `缺模型/集/过期集指纹的 run 被拒绝` 的 `noModel` 用例会改走 `execution_missing`——同步更新该用例期望（见 Step 4）。

- [ ] **Step 4: Run test to verify it passes（含既有用例适配）**

Run: `npx vitest run custom/server/modelcap/__tests__/from-eval.test.ts`
Expected: 新 3 例 PASS；既有用例中 `noModel` 期望从 `model_missing` 改为 `execution_missing`（该用例的 run 无 execution）。`stale_set_hash`/`set_missing`/`outside_window`/`no_pass_sample` 不变。

- [ ] **Step 5: Commit**

```bash
git add custom/server/modelcap/from-eval.ts custom/server/modelcap/__tests__/from-eval.test.ts
git commit -m "feat(modelcap): 只消费 verified Attempt，手写标签不作路由事实"
```

---

## Task 8: A/B 成本差与经济性结论

**Files:**
- Modify: `custom/server/eval/aggregate.ts`
- Test: `custom/server/eval/__tests__/eval-evidence-binding.test.ts`

**Interfaces:**
- Consumes: `EvalRun.costBasis`、`EvalEconomicVerdict`
- Produces: `RunCompare.deltas.avgCostUsd: number | null`、`RunCompare.economic: EvalEconomicVerdict`、`RunCompare.currency?: string`

**economic 判定（全部满足才给结论）：** 同 setHash、同 setRevision、judgeFingerprint 相等（models/backend/tauYes/tauNo 逐项）、同 outcomeRef（都有或都无；都有则 outcomeId+contractVersion 相等）、同 k、同 costBasis（currency+pricingFingerprint 相等）、passAt1 相等、unknownRatio 相等、riskVeto 相等、riskRate 相等（都不为 null）。任一不满足 → `unavailable` 并给机读原因。成本差只在两侧 `avgCostUsd` 与 costBasis 齐全一致时非 null。

- [ ] **Step 1: Write the failing test**

在 `eval-evidence-binding.test.ts` 追加：

```ts
import { compareRuns } from '../aggregate'

function runWith(id: string, over: Partial<EvalRun>): EvalRun {
  return {
    id, setId: 's1', setHash: 'h', setRevision: 1, target: {}, k: 1, status: 'done',
    attempts: [], aggregates: {
      taskCount: 1, passAt1: 1, passAtK: 1,
      byLayer: { result: 1, trajectory: null, risk: 'clean', efficiency: { avgTokens: null, avgCostUsd: 1, avgSteps: null, avgDurationMs: null } },
      unknownRatio: 0, rubricDrilldownHint: false, riskVeto: false, riskRate: 1, statisticallyInsufficient: true, judgeOnline: true,
    },
    judgeFingerprint: { models: ['j'], backend: 'b', tauYes: 0.9, tauNo: 0.1 },
    costBasis: { currency: 'CNY', pricingFingerprint: 'sha256:p' },
    createdAt: 1, ...over,
  } as unknown as EvalRun
}

describe('A/B 成本差与经济性结论', () => {
  const set = { id: 's1', tasks: [{ id: 't1' }] } as never

  it('全兼容且质量一致 → lower_cost + 成本差', () => {
    const base = runWith('b', {})
    const head = runWith('h', { aggregates: { ...base.aggregates, byLayer: { ...base.aggregates.byLayer, efficiency: { avgTokens: null, avgCostUsd: 0.5, avgSteps: null, avgDurationMs: null } } } })
    const c = compareRuns(set, base, head)
    expect(c.deltas.avgCostUsd).toBeCloseTo(-0.5)
    expect(c.economic.verdict).toBe('lower_cost')
    expect(c.currency).toBe('CNY')
  })

  it('judgeFingerprint 漂移 → unavailable + 原因', () => {
    const base = runWith('b', {})
    const head = runWith('h', { judgeFingerprint: { models: ['j2'], backend: 'b', tauYes: 0.9, tauNo: 0.1 } })
    const c = compareRuns(set, base, head)
    expect(c.economic.verdict).toBe('unavailable')
    expect(c.economic.reasons.join(' ')).toContain('judgeFingerprint')
  })

  it('价目指纹漂移 → unavailable + 成本差为 null', () => {
    const base = runWith('b', {})
    const head = runWith('h', { costBasis: { currency: 'CNY', pricingFingerprint: 'sha256:other' } })
    const c = compareRuns(set, base, head)
    expect(c.economic.verdict).toBe('unavailable')
    expect(c.deltas.avgCostUsd).toBeNull()
  })

  it('riskRate 缺失 → 不给 lower_cost', () => {
    const base = runWith('b', { aggregates: { ...runWith('x', {}).aggregates, riskRate: null } })
    const head = runWith('h', {})
    const c = compareRuns(set, base, head)
    expect(c.economic.verdict).toBe('unavailable')
    expect(c.economic.reasons.join(' ')).toContain('riskRate')
  })

  it('outcomeRef 一侧缺席 → unavailable', () => {
    const base = runWith('b', { outcomeRef: { outcomeId: 'oc-1', contractVersion: 1 } })
    const head = runWith('h', {})
    const c = compareRuns(set, base, head)
    expect(c.economic.verdict).toBe('unavailable')
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run custom/server/eval/__tests__/eval-evidence-binding.test.ts -t 经济性结论`
Expected: FAIL — `economic`/`deltas.avgCostUsd` 不存在

- [ ] **Step 3: Write minimal implementation**

在 `custom/server/eval/aggregate.ts`：

1. `RunCompare` 接口（约 212 行）加：

```ts
  /** 经济性结论（2026-12-07）：全部兼容与质量条件满足才给成本高低。 */
  economic: import('./types').EvalEconomicVerdict
  /** 成本币种（costBasis 一致时给出）。 */
  currency?: string
```

`deltas` 加 `avgCostUsd: number | null`。

2. 新增 `economicVerdictOf(base, head): EvalEconomicVerdict` 纯函数（逐项比较并列原因），在 `compareRuns` 返回处组装 `economic` 与 `deltas.avgCostUsd`：

```ts
function economicVerdictOf(base: EvalRun, head: EvalRun): { verdict: import('./types').EvalEconomicVerdict; avgCostUsd: number | null; currency?: string } {
  const reasons: string[] = []
  const eq = (a: unknown, b: unknown, label: string) => { if (a !== b) reasons.push(label) }
  eq(base.setHash, head.setHash, 'setHash 不一致')
  eq(base.setRevision, head.setRevision, 'setRevision 不一致')
  const jf = (r: EvalRun) => r.judgeFingerprint
  if (JSON.stringify(jf(base)) !== JSON.stringify(jf(head))) reasons.push('judgeFingerprint 不一致')
  const oRef = (r: EvalRun) => r.outcomeRef ? `${r.outcomeRef.outcomeId}@${r.outcomeRef.contractVersion}` : null
  eq(oRef(base), oRef(head), 'outcomeRef 不一致或一侧缺席')
  eq(base.k, head.k, 'k 不一致')
  const cb = (r: EvalRun) => r.costBasis ? `${r.costBasis.currency}@${r.costBasis.pricingFingerprint}` : null
  eq(cb(base), cb(head), 'costBasis（币种/价目指纹）不一致或缺席')
  eq(base.aggregates.passAt1, head.aggregates.passAt1, 'passAt1 不一致')
  eq(base.aggregates.unknownRatio, head.aggregates.unknownRatio, 'unknownRatio 不一致')
  eq(base.aggregates.riskVeto, head.aggregates.riskVeto, 'riskVeto 不一致')
  const rr = (r: EvalRun) => r.aggregates.riskRate
  if (rr(base) === null || rr(head) === null) reasons.push('riskRate 缺失（无 risk 实测）')
  else eq(rr(base), rr(head), 'riskRate 不一致')

  const costOf = (r: EvalRun) => r.aggregates.byLayer.efficiency.avgCostUsd
  const avgCostUsd = (costOf(base) !== null && costOf(head) !== null && cb(base) && cb(base) === cb(head))
    ? (costOf(head)! - costOf(base)!)
    : null
  const currency = cb(base) && cb(base) === cb(head) ? base.costBasis!.currency : undefined

  if (reasons.length > 0) return { verdict: { verdict: 'unavailable', reasons }, avgCostUsd, currency }
  if (avgCostUsd === null) return { verdict: { verdict: 'unavailable', reasons: ['成本读数缺席'] }, avgCostUsd, currency }
  return {
    verdict: { verdict: avgCostUsd < 0 ? 'lower_cost' : 'higher_or_equal_cost', reasons: [] },
    avgCostUsd, currency,
  }
}
```

3. `compareRuns` 返回对象加 `economic`（即 `economicVerdictOf` 的 verdict）、`deltas.avgCostUsd`、`currency`。

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run custom/server/eval/__tests__/eval-evidence-binding.test.ts -t 经济性结论`
Expected: PASS（5 例）

- [ ] **Step 5: Commit**

```bash
git add custom/server/eval/aggregate.ts custom/server/eval/__tests__/eval-evidence-binding.test.ts
git commit -m "feat(eval): A/B 成本差与经济性结论（同卷同质量约束）"
```

---

## Task 9: 客户端 DTO 与 A/B 面板成本展示

**Files:**
- Modify: `custom/client/eval/api.ts`
- Modify: `custom/client/eval/views/EvalView.vue`
- Modify: `custom/client/eval/i18n.ts`
- Test: `custom/client/eval/__tests__/eval-compare-cost.test.ts`

**Interfaces:**
- Consumes: 服务端 `RunCompare.economic/deltas.avgCostUsd/currency`、`RunSummaryDto.outcomeRef/costBasis`
- Produces: `RunCompareDto.economic/currency`、`launchRun` 接受 `outcomeRef`；A/B 面板渲染成本差与经济结论

- [ ] **Step 1: Write the failing test**

新建 `custom/client/eval/__tests__/eval-compare-cost.test.ts`：

```ts
// @vitest-environment jsdom
// A/B 成本差与经济性结论渲染守门（规格 2026-12-07）。
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const routeQuery = vi.hoisted(() => ({ value: {} as Record<string, string> }))
vi.mock('vue-router', () => ({ useRoute: () => ({ query: routeQuery.value }), useRouter: () => ({ push: vi.fn() }) }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ locale: { value: 'zh' } }) }))
vi.mock('@/api/client', () => ({ request: vi.fn(), getApiKey: () => '', getBaseUrlValue: () => '' }))
vi.mock('@/custom/ia2/components/TopicPageLayout.vue', () => ({ default: { template: '<div><slot name="tabs" /><slot /></div>' } }))
vi.mock('@/custom/eval/api', () => ({ evalApi: { listSets: vi.fn(), listRuns: vi.fn(), compareRuns: vi.fn(), launchRun: vi.fn() } }))

import EvalView from '@/custom/eval/views/EvalView.vue'
import { evalApi } from '@/custom/eval/api'

const set = { id: 'eset-1', name: 'S', track: 'e2e', sealed: false, contentHash: 'a'.repeat(40), revision: 1, createdAt: 1, taskCount: 1, runCount: 2 }
function run(id: string) {
  return {
    id, setId: 'eset-1', target: {}, k: 1, status: 'done', createdAt: 2,
    aggregates: { taskCount: 1, passAt1: 1, passAtK: 1, byLayer: { result: 1, trajectory: null, risk: 'clean', efficiency: { avgTokens: null, avgCostUsd: 1, avgSteps: null, avgDurationMs: null } }, unknownRatio: 0, rubricDrilldownHint: false, riskVeto: false, statisticallyInsufficient: true, judgeOnline: true },
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(evalApi.listSets).mockResolvedValue({ sets: [set] } as never)
  vi.mocked(evalApi.listRuns).mockResolvedValue({ runs: [run('erun-a'), run('erun-b')] } as never)
})

const STUBS = { EvalReportPanel: true, EvalOraclePanel: true, EvalAdvicePanel: true, MetricRegistryPanel: true, RedteamPanel: true, HeldOutPanel: true, FlywheelPanel: true, FrictionPanel: true, SkillGradePanel: true }

describe('A/B 成本差与经济性结论', () => {
  it('lower_cost 渲染成本差与结论', async () => {
    vi.mocked(evalApi.compareRuns).mockResolvedValue({ compare: {
      setId: 'eset-1', base: { runId: 'erun-a', target: {}, createdAt: 1 }, head: { runId: 'erun-b', target: {}, createdAt: 2 },
      perTask: [], deltas: { passAt1: 0, passAtK: 0, unknownRatio: 0, avgTokens: null, avgDurationMs: null, toolHeadAccuracy: null, trajectoryMatchScore: null, avgCostUsd: -0.5 },
      economic: { verdict: 'lower_cost', reasons: [] }, currency: 'CNY',
    } } as never)
    const w = mount(EvalView, { global: { stubs: STUBS } })
    await flushPromises()
    await w.find('[data-testid="eval-tab-runs"]').trigger('click')
    await w.find('[data-testid="eval-compare-base"]').setValue('erun-a')
    await w.find('[data-testid="eval-compare-head"]').setValue('erun-b')
    await w.find('[data-testid="eval-compare-go"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="eval-compare-cost"]').text()).toContain('-0.5')
    expect(w.find('[data-testid="eval-compare-economic"]').text()).toContain('更省')
  })

  it('unavailable 渲染不可比原因，不显示成本结论', async () => {
    vi.mocked(evalApi.compareRuns).mockResolvedValue({ compare: {
      setId: 'eset-1', base: { runId: 'erun-a', target: {}, createdAt: 1 }, head: { runId: 'erun-b', target: {}, createdAt: 2 },
      perTask: [], deltas: { passAt1: 0, passAtK: 0, unknownRatio: 0, avgTokens: null, avgDurationMs: null, toolHeadAccuracy: null, trajectoryMatchScore: null, avgCostUsd: null },
      economic: { verdict: 'unavailable', reasons: ['judgeFingerprint 不一致'] },
    } } as never)
    const w = mount(EvalView, { global: { stubs: STUBS } })
    await flushPromises()
    await w.find('[data-testid="eval-tab-runs"]').trigger('click')
    await w.find('[data-testid="eval-compare-base"]').setValue('erun-a')
    await w.find('[data-testid="eval-compare-head"]').setValue('erun-b')
    await w.find('[data-testid="eval-compare-go"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="eval-compare-economic"]').text()).toContain('judgeFingerprint')
    expect(w.find('[data-testid="eval-compare-cost"]').exists()).toBe(false)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run custom/client/eval/__tests__/eval-compare-cost.test.ts`
Expected: FAIL — `eval-compare-cost`/`eval-compare-economic` 元素不存在

- [ ] **Step 3: Write minimal implementation**

1. `custom/client/eval/api.ts`：
   - `RunSummaryDto` 加 `outcomeRef?: { outcomeId: string; contractVersion: number }`、`costBasis?: { currency: string; pricingFingerprint: string }`。
   - `RunCompareDto.deltas` 加 `avgCostUsd: number | null`；`RunCompareDto` 加 `economic: { verdict: 'lower_cost' | 'higher_or_equal_cost' | 'unavailable'; reasons: string[] }`、`currency?: string`。
   - `launchRun` body 类型加 `outcomeRef?: { outcomeId: string; contractVersion?: number }`。

2. `custom/client/eval/views/EvalView.vue`：
   - 启动表单加 Outcome ID 输入（`launchOutcomeId` ref，可选），`launch()` 里非空时传 `outcomeRef: { outcomeId }`。
   - A/B 面板 `eval-compare-deltas` 后加：

```vue
          <p v-if="compareResult.economic.verdict !== 'unavailable'" class="muted" data-testid="eval-compare-cost">
            {{ L.runs.compareCost }}：{{ deltaText(compareResult.deltas.avgCostUsd) }} {{ compareResult.currency ?? '' }}
          </p>
          <p class="muted" :class="{ danger: compareResult.economic.verdict === 'unavailable' }" data-testid="eval-compare-economic">
            {{ L.runs.compareEconomic[compareResult.economic.verdict] }}<template v-if="compareResult.economic.reasons.length">（{{ compareResult.economic.reasons.join('；') }}）</template>
          </p>
```

3. `custom/client/eval/i18n.ts` 的 `runs`（zh 约 206 行 / en 约 750 行）加：

```ts
        compareCost: '成本差（对照−基准）',
        compareEconomic: { lower_cost: '同等质量下更省', higher_or_equal_cost: '同等质量下成本更高或持平', unavailable: '经济性不可比' },
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run custom/client/eval/__tests__/eval-compare-cost.test.ts`
Expected: PASS（2 例）

- [ ] **Step 5: Commit**

```bash
git add custom/client/eval/api.ts custom/client/eval/views/EvalView.vue custom/client/eval/i18n.ts custom/client/eval/__tests__/eval-compare-cost.test.ts
git commit -m "feat(eval-ui): A/B 成本差与经济性结论展示"
```

---

## Task 10: 报告面板显示 Outcome 版本与执行证据状态

**Files:**
- Modify: `custom/client/eval/components/EvalReportPanel.vue`
- Modify: `custom/client/eval/i18n.ts`
- Test: `custom/client/eval/__tests__/eval-baidu-report.test.ts`（追加）

- [ ] **Step 1: Write the failing test**

在 `eval-baidu-report.test.ts` 追加：

```ts
  it('报告头显示 Outcome 版本与执行证据状态（旧数据不渲染）', async () => {
    vi.mocked(evalApi.getRun).mockResolvedValue({ run: { ...runOf({}), outcomeRef: { outcomeId: 'oc-1', contractVersion: 2 }, attempts: [
      { taskId: 't1', sampleIdx: 1, verdicts: [], execution: { status: 'verified', sources: ['trace', 'runmanifest'], model: 'glm-5.3', provider: 'custom', runIds: ['r1'] } },
      { taskId: 't2', sampleIdx: 1, verdicts: [], execution: { status: 'unverified', sources: ['trace'], runIds: [], reason: 'manifest_missing' } },
    ] } } as never)
    const w = mount(EvalReportPanel, { props: { runId: 'erun-baidu-01' } })
    await flushPromises()
    expect(w.find('[data-testid="eval-report-outcome"]').text()).toContain('oc-1')
    expect(w.find('[data-testid="eval-report-outcome"]').text()).toContain('v2')
    expect(w.find('[data-testid="eval-report-exec"]').text()).toContain('已证实')
  })

  it('无 outcomeRef/execution 的旧运行不渲染证据块', async () => {
    vi.mocked(evalApi.getRun).mockResolvedValue({ run: runOf({}) } as never)
    const w = mount(EvalReportPanel, { props: { runId: 'erun-baidu-01' } })
    await flushPromises()
    expect(w.find('[data-testid="eval-report-outcome"]').exists()).toBe(false)
  })
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run custom/client/eval/__tests__/eval-baidu-report.test.ts -t Outcome`
Expected: FAIL — 元素不存在

- [ ] **Step 3: Write minimal implementation**

1. `EvalReportPanel.vue` 报告头（`eval-report-evidence-mode` span 后）加：

```vue
      <span v-if="run.outcomeRef" class="chip chip-asset" data-testid="eval-report-outcome">
        {{ L.runs.outcomeRef }} {{ run.outcomeRef.outcomeId }} · v{{ run.outcomeRef.contractVersion }}
      </span>
      <span v-if="execSummary" class="chip" :class="execSummary.cls" data-testid="eval-report-exec">
        {{ execSummary.text }}
      </span>
```

2. script 加 computed：

```ts
const execSummary = computed(() => {
  const attempts = run.value?.attempts ?? []
  const execs = attempts.map((a) => a.execution).filter(Boolean)
  if (execs.length === 0) return null
  const verified = execs.filter((e) => e!.status === 'verified').length
  const models = [...new Set(execs.map((e) => e!.model).filter(Boolean))]
  if (verified === execs.length && models.length === 1) {
    return { text: `${L.value.runs.execVerified} · ${models[0]}`, cls: 'v-pass' }
  }
  if (verified === 0) return { text: L.value.runs.execUnverified, cls: 'chip-warn' }
  return { text: `${L.value.runs.execPartial} ${verified}/${execs.length}`, cls: 'chip-warn' }
})
```

3. `i18n.ts` runs 加：

```ts
        outcomeRef: '成果合同',
        execVerified: '模型已证实',
        execUnverified: '模型未证实',
        execPartial: '模型部分证实',
```

4. `api.ts` 的 `AttemptDto` 加 `execution?: { status: string; model?: string; provider?: string; reason?: string }`；`EvalRunDto`/`RunSummaryDto` 加 `outcomeRef`（Task 9 已加）。

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run custom/client/eval/__tests__/eval-baidu-report.test.ts`
Expected: PASS（含既有用例）

- [ ] **Step 5: Commit**

```bash
git add custom/client/eval/components/EvalReportPanel.vue custom/client/eval/i18n.ts custom/client/eval/api.ts custom/client/eval/__tests__/eval-baidu-report.test.ts
git commit -m "feat(eval-ui): 报告头显示 Outcome 版本与执行证据状态"
```

---

## Task 11: 变异探针（守门有效性）

**Files:**
- Modify: 临时改动（验证后还原），不落盘

**目的：** 证明新守门测试能抓住对应错误。逐个做变异 → 跑定向测试 → 必须红 → 还原。

- [ ] **Step 1: modelcap 回读 target.model**

把 `from-eval.ts` 的 observation `model` 临时改回 `run.target?.model`，跑 `npx vitest run custom/server/modelcap/__tests__/from-eval.test.ts`，**必须红**（`verified execution → 用实际 model` 失败）。还原。

- [ ] **Step 2: 忽略 manifest 缺席**

把 `execution-evidence.ts` 的 `manifest_missing` 分支临时改为直接 `verified`，跑 `eval-evidence-binding.test.ts -t executionForSample`，**必须红**。还原。

- [ ] **Step 3: 删除 judgeFingerprint 检查**

把 `aggregate.ts` 的 `economicVerdictOf` 中 judgeFingerprint 比较临时删掉，跑 `-t 经济性结论`，**必须红**（`judgeFingerprint 漂移` 用例失败）。还原。

- [ ] **Step 4: 价目指纹变化仍给结论**

把 `economicVerdictOf` 的 costBasis 比较临时删掉，跑 `-t 经济性结论`，**必须红**（`价目指纹漂移` 用例失败）。还原。

- [ ] **Step 5: riskRate 缺失仍给 lower_cost**

把 riskRate 缺失分支临时删掉，跑 `-t 经济性结论`，**必须红**。还原。

- [ ] **Step 6: 还原校验**

Run: `git status --short custom/server/eval custom/server/modelcap`
Expected: 无残留改动（探针全部还原）

---

## Task 12: 全量验证

- [ ] **Step 1: 定向测试**

```bash
npx vitest run \
  custom/server/tokens/__tests__/pricing.test.ts \
  custom/server/eval/__tests__/eval-evidence-binding.test.ts \
  custom/server/eval/__tests__/eval-v2.test.ts \
  custom/server/eval/__tests__/eval-regression.test.ts \
  custom/server/eval/__tests__/origin-replay.test.ts \
  custom/server/modelcap/__tests__/from-eval.test.ts \
  custom/server/modelcap/__tests__/route.test.ts \
  custom/server/runmanifest/__tests__/run-manifest.test.ts \
  custom/client/eval/__tests__/eval-compare-cost.test.ts \
  custom/client/eval/__tests__/eval-baidu-report.test.ts \
  custom/client/eval/__tests__/eval-view-origin.test.ts \
  custom/client/eval/__tests__/eval-client.test.ts
```
Expected: 全 PASS

- [ ] **Step 2: 类型检查**

```bash
npm run typecheck:harness
npm run typecheck:client:ratchet
```
Expected: 0 错误；client ratchet ≤ 基线

- [ ] **Step 3: 回归矩阵守门**

```bash
npx vitest run scripts/__tests__/regression-matrix.test.ts
```
Expected: PASS（新测试文件被 vitest 轴通配覆盖）

- [ ] **Step 4: 合并前回归**

```bash
npm run regress -- --scope merge
```
Expected: 全过；读数回填规格「验证」段

---

## Task 13: 收尾入账与文档回填

**Files:**
- Modify: `team/shared/research/absorption-ledger.md`
- Modify: `config/mechanism-budget.json`
- Modify: `docs/superpowers/specs/2026-12-07-outcome-eval-evidence-binding.md`（验证段）
- Modify: `docs/superpowers/specs/2026-12-07-outcome-eval-evidence-binding.md`（吸收总账编号定稿）

- [ ] **Step 1: 吸收总账入账**

落账前先 `git fetch origin && git show origin/main:team/shared/research/absorption-ledger.md | rg -o '^\| L[0-9]+' | sort -u | tail -3` 与 `... P[0-9]+ ... tail -3` 取实际最大号，顺延取号（本批 L040 候选，若十篇轮已占 L039 则本批 L040；表二新增三条待定顺延 P137 起）。写 L040 行（深度=全文级、对象=AIStudio、裁决计数 3/1/12/3/6、成色按实测、默认行为变更=无、来源档=本规格、回看日=2027-01-06）与三条待定行（真实换模同卷执行器 / 完整 TCoW / Experience-Equity）。规格抬头的「吸收总账：L040（候选）」改为定稿编号。

- [ ] **Step 2: 机制预算零增量记录**

`config/mechanism-budget.json` 的 `changes[]` 追加一条：`delta: "+0 gates / +0 scripts / +0 ledgers / +0 npm scripts / +0 patches"`，`reason` 写明本批（可信离线评测证据绑定，spec 2026-12-07-outcome-eval-evidence-binding）不新增机制，仅 `changes[]` 记录；`pairedRemovals` 写「零新增无需配对删除」。

- [ ] **Step 3: 规格验证段回填**

把 Task 12 的真实读数（各命令通过/失败/跳过数、变异探针结果、合并前回归读数）回填规格「验证」段，把「尚未执行」改为实测结果；未覆盖项（HBS 全文、本机评测库无 trace 样本、模型证据口径待裁决）如实保留。

- [ ] **Step 4: 提交**

```bash
git add team/shared/research/absorption-ledger.md config/mechanism-budget.json docs/superpowers/specs/2026-12-07-outcome-eval-evidence-binding.md docs/manuals/aistudio-design-document-index.md
git commit -m "docs(eval): 可信离线评测收尾——总账 L040、机制预算记录、验证读数回填"
```

---

## Self-Review

**Spec coverage：** 规格三项吸收（OutcomeRef→T4/T5/T6；Attempt 模型证据→T3/T5/T7；同卷成本比较→T1/T5/T8）与客户端（T9/T10）、变异探针（T11）、验证（T12）、收尾（T13）均有对应任务。收缩吸收（评审容量）与其他不做项不在本批，规格已声明另批/不做。

**Placeholder scan：** 无 TBD/TODO；每个代码步骤含实际代码；测试含实际断言。

**Type consistency：** `EvalOutcomeRef`/`EvalCostBasis`/`EvalExecutionEvidence`/`EvalEconomicVerdict` 在 T2 定义，T3-T10 使用同名；`executionForSample`/`resolveOutcomeRef`/`pricingFingerprint`/`economicVerdictOf` 签名在产出与消费任务间一致；`execution_missing`/`execution_unverified`/`execution_ambiguous`/`execution_conflict` 拒绝词在 T7 定义与测试一致。

**已知待裁决（不阻塞，入账）：** 模型证据口径（规格 D4 原判 manifest+trace；本机 manifest 0 条，已按原判实现并把口径集中常量，待用户裁决是否改 trace 为主）。
