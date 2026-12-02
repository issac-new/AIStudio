# FDE 批一：交付闭环与资产证据 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 BPA 场景准入可靠地接入 Outcome 合同，并把能力需求覆盖、经验召回、组件采用和效果对照分成可核验的产品证据。

**Architecture:** BPA 继续拥有场景、KPI 与准入签署；Outcome 只保存合同并实时读取准入投影；CapabilityPool 只读汇聚经验与组件证据。所有新逻辑放在纯函数和小型适配器中，复用既有控制器、路由与面板，不新增任务树、补丁、定时器或物理账本。

**Tech Stack:** TypeScript、Node.js、Koa、Vue 3、Vitest、Vue Test Utils、既有 `node:sqlite` 只读看板通道。

**Spec:** `docs/superpowers/specs/2026-12-02-fde-ai-native-organization-design.md`，吸收总账 L030。

## Global Constraints

- 工作树固定为 `/Users/cuishi/lab/AIStudio/.claude/worktrees/fde-org-1202`，分支 `feat/fde-ai-native-org`；命令必须显式 `cd` 到此目录。
- 批一沿用 `OUTCOME_WORKBENCH`，不新增环境开关，不新增激活硬门；无 `processRef` 的合同行为不变。
- `valid` 必须同时满足当前四条规则全清、最新结论为 `pilot`、签署绑定当前节点 `updatedAt`、合同 `processRef.definitionVersion` 与该版本一致。
- 缺源、坏档、节点不存在、未签署、签署过期和证据不足必须分别可见；`null/unknown` 不得写成 0 或通过。
- 现有 `measure/capability-reuse-rate` 替换为 `measure/capability-demand-board-coverage`，历史规格不回改。
- 经验召回不等于 Agent 采用，组件 `donorRefs` 不等于业务有效；不输出跨资产类型的总复用率。
- 不修改 `custom/server/loop/**`，不并入在途 `feat/agent-management-verification` 的工作。
- 本批不新增门、脚本、独立物理账本或 bootstrap 补丁。新测试均由回归矩阵 `vitest` 轴的 `custom/**/*.test.ts` 覆盖，`config/regression-matrix.json` 不变。
- 每个任务先写失败测试，再写最小实现，再复跑相邻测试并提交。提交前 `git diff --check`，不得使用 `git commit --no-verify`。
- 不推送远端，不部署宿主，不写真实生产数据。UI 验证只在隔离环境进行。

---

### Task 1: 准入读取可靠性、签署版本与唯一状态判定

**Files:**
- Modify: `custom/server/bpa/bpa-admission-store.ts`
- Modify: `custom/server/bpa/bpa-store.ts:35-55`
- Create: `custom/server/bpa/bpa-admission-status.ts`
- Modify: `custom/server/bpa/bpa-controller.ts:227-304`
- Test: `custom/server/bpa/__tests__/bpa-admission.test.ts`
- Test: `custom/server/bpa/__tests__/bpa-admission-routes.test.ts`
- Test: `custom/server/bpa/__tests__/bpa-store.test.ts`

**Interfaces:**
- Produces `readAdmissionStore(): AdmissionStoreRead`、`latestAdmissionFrom(read, nodeId)`。
- Produces `readArchitectureDetail(): ArchitectureRead`；既有 `readArchitecture()` 保持旧页面兼容。
- Produces `deriveAdmissionSignatureState(input): AdmissionSignatureState`，供 BPA 路由和 Task 3 的 Outcome 投影共用。
- `BpaAdmissionRecord` 新增可选 `nodeUpdatedAt?: number`；新签署由服务端写入，存量记录不迁移。

- [ ] **Step 1: 写坏档、版本和状态判定的失败测试**

在 `bpa-admission.test.ts` 增加。纯状态测试用最小判别夹具，避免把规则计算与签署状态混在一个测试里：

```ts
const current = { derived: 'eligible' } as AdmissionAssessment
const signedPilot = { conclusion: 'pilot', nodeUpdatedAt: 200 } as BpaAdmissionRecord
```

```ts
it('坏档与空账分开；坏档时禁止追加覆盖', () => {
  writeFileSync(admissionStoreFile(), '{broken', 'utf8')
  expect(readAdmissionStore()).toMatchObject({ available: false })
  expect(() => appendAdmissionRecord({
    nodeId: 'L3-01-01-01', nodeName: '需求澄清', conclusion: 'pilot',
    reason: '四条规则均已核清，可以进入试点', rulesSnapshot: [], pendingItems: [],
    signedBy: 'p-1', nodeUpdatedAt: 100,
  })).toThrow(/无法读取准入账/)
})

it('签署状态只认当前 eligible、当前节点版本和匹配的合同定义版本', () => {
  expect(deriveAdmissionSignatureState({
    current, latest: signedPilot, nodeUpdatedAt: 200, contractDefinitionVersion: '200', sourcesAvailable: true,
  })).toBe('valid')
  expect(deriveAdmissionSignatureState({
    current, latest: signedPilot, nodeUpdatedAt: 201, contractDefinitionVersion: '200', sourcesAvailable: true,
  })).toBe('stale')
  expect(deriveAdmissionSignatureState({
    current, latest: { ...signedPilot, nodeUpdatedAt: undefined }, nodeUpdatedAt: 200,
    contractDefinitionVersion: '200', sourcesAvailable: true,
  })).toBe('unknown')
})
```

在 `bpa-store.test.ts` 增加：坏 JSON 时 `readArchitectureDetail()` 返回 `available:false`，而旧 `readArchitecture()` 的兼容行为仍按原测试运行。

- [ ] **Step 2: 运行测试并确认先红**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-org-1202 && npx vitest run custom/server/bpa/__tests__/bpa-admission.test.ts custom/server/bpa/__tests__/bpa-store.test.ts custom/server/bpa/__tests__/bpa-admission-routes.test.ts
```

预期：FAIL，缺少 `readAdmissionStore`、`readArchitectureDetail` 或 `deriveAdmissionSignatureState`。

- [ ] **Step 3: 实现状态化读取与单一签署判定**

`bpa-admission-store.ts` 使用以下判别联合；缺文件是合法空账，解析或读取失败不是空账：

```ts
export type AdmissionStoreRead =
  | { available: true; records: BpaAdmissionRecord[] }
  | { available: false; problem: string }

export function readAdmissionStore(): AdmissionStoreRead {
  const file = admissionStoreFile()
  if (!existsSync(file)) return { available: true, records: [] }
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as Partial<StoreShape>
    if (!Array.isArray(raw.records)) return { available: false, problem: '准入账缺 records 数组' }
    return { available: true, records: raw.records.filter((r) => r && typeof r.recordId === 'string') }
  } catch (e) {
    return { available: false, problem: e instanceof Error ? e.message : String(e) }
  }
}

export function latestAdmissionFrom(read: AdmissionStoreRead, nodeId: string): BpaAdmissionRecord | null {
  if (!read.available) return null
  return read.records.filter((r) => r.nodeId === nodeId)
    .sort((a, b) => a.signedAt - b.signedAt).at(-1) ?? null
}
```

`appendAdmissionRecord` 在 `available:false` 时抛出 `Error('无法读取准入账，拒绝追加覆盖')`。控制器把该异常映射为 500，不能返回成功。

`bpa-admission-status.ts` 实现：

```ts
export type AdmissionSignatureState = 'valid' | 'missing' | 'deferred' | 'stale' | 'unknown'

export function deriveAdmissionSignatureState(input: {
  current: AdmissionAssessment | null
  latest: BpaAdmissionRecord | null
  nodeUpdatedAt: number | null
  contractDefinitionVersion?: string
  sourcesAvailable: boolean
}): AdmissionSignatureState {
  if (!input.sourcesAvailable || !input.current || input.nodeUpdatedAt === null) return 'unknown'
  if (!input.latest) return 'missing'
  if (input.latest.conclusion === 'deferred') return 'deferred'
  if (typeof input.latest.nodeUpdatedAt !== 'number') return 'unknown'
  if (input.latest.nodeUpdatedAt !== input.nodeUpdatedAt) return 'stale'
  if (input.contractDefinitionVersion !== undefined
    && input.contractDefinitionVersion !== String(input.nodeUpdatedAt)) return 'stale'
  if (input.current.derived !== 'eligible') return 'stale'
  return 'valid'
}
```

`bpa-store.ts` 新增 `readArchitectureDetail()`，对缺文件、坏 JSON、非法 `nodes` 返回 `available:false` 与原因；既有 `readArchitecture()` 不改变返回类型。

签署路由在 `appendAdmissionRecord` 中写 `nodeUpdatedAt: node.updatedAt`。准入读取路由响应新增 `architectureAvailable`、`storeAvailable`，每个节点增加 `nodeUpdatedAt` 和由上述函数算出的 `signatureState`。任一准入源不可用时不得把最新签署显示为有效。

- [ ] **Step 4: 复跑测试并检查旧行为**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-org-1202 && npx vitest run custom/server/bpa/__tests__/bpa-admission.test.ts custom/server/bpa/__tests__/bpa-store.test.ts custom/server/bpa/__tests__/bpa-admission-routes.test.ts custom/server/bpa/__tests__/bpa-round3.test.ts custom/server/bpa/__tests__/bpa-round4.test.ts
```

预期：PASS；增加一条路由反例，证明坏档响应含 `storeAvailable:false` 且追加写为 500。

- [ ] **Step 5: 提交**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-org-1202 && git add custom/server/bpa && git diff --check && git commit -m "feat(bpa): 准入签署绑定节点版本并区分坏档"
```

---

### Task 2: BPA KPI 转成可确认的合同度量草稿

**Files:**
- Create: `custom/server/bpa/bpa-kpi-draft.ts`
- Modify: `custom/server/bpa/bpa-controller.ts`
- Modify: `custom/client/bpa/api.ts:64-75,186-227`
- Test: `custom/server/bpa/__tests__/bpa-kpi-draft.test.ts`
- Test: `custom/server/bpa/__tests__/bpa-admission-routes.test.ts`

**Interfaces:**
- Produces `buildKpiMeasureDraft(node, kpiId)`。
- Produces `GET /api/bpa/admission/:nodeId/kpi-draft?kpiId=交付周期`。
- 客户端新增 `bpaApi.kpiDraft(nodeId, kpiId)`；返回草稿不含 `measureId`，由 Outcome 表单分配。

- [ ] **Step 1: 写目标解析、缺单位和重复 KPI 的失败测试**

```ts
const node: BpaNode = {
  id: 'L3-01-01-01', name: '交付闭环', level: 3, parentId: 'L2-01-01',
  owner: 'p-1', updatedAt: 42,
  kpis: [{ name: '交付周期', target: '≤24', unit: 'h' }],
}

expect(buildKpiMeasureDraft(node, '交付周期')).toEqual({
  ok: true,
  measure: {
    name: '交付周期', definition: '交付闭环 / 交付周期：≤24', unit: 'h',
    operator: 'lte', baseline: null, target: 24,
    sourceRef: 'bpa://L3-01-01-01/kpis/%E4%BA%A4%E4%BB%98%E5%91%A8%E6%9C%9F?version=42',
  },
})
expect(buildKpiMeasureDraft(node, '不存在')).toMatchObject({ ok: false, code: 'kpi_not_found' })
```

另增 `≥90%` 自动带 `%` 单位、`尽快` 返回 `target_not_machine_readable`、缺单位返回 `unit_missing`、同名 KPI 返回 `kpi_ambiguous` 四例。

- [ ] **Step 2: 运行并确认模块尚不存在**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-org-1202 && npx vitest run custom/server/bpa/__tests__/bpa-kpi-draft.test.ts custom/server/bpa/__tests__/bpa-admission-routes.test.ts
```

预期：FAIL，无法解析 `../bpa-kpi-draft`。

- [ ] **Step 3: 实现严格草稿生成与路由**

```ts
export interface KpiMeasureDraft {
  name: string
  definition: string
  unit: string
  operator: 'gte' | 'lte' | 'eq'
  baseline: null
  target: number
  sourceRef: string
}

export function buildKpiMeasureDraft(node: BpaNode, kpiId: string):
  { ok: true; measure: KpiMeasureDraft } |
  { ok: false; code: 'kpi_not_found' | 'kpi_ambiguous' | 'target_not_machine_readable' | 'unit_missing' | 'unit_mismatch'; problem: string } {
  const hits = (node.kpis ?? []).filter((k) => k.name === kpiId)
  if (hits.length === 0) return { ok: false, code: 'kpi_not_found', problem: `KPI ${kpiId} 不存在` }
  if (hits.length > 1) return { ok: false, code: 'kpi_ambiguous', problem: `KPI ${kpiId} 重名，先消除歧义` }
  const kpi = hits[0]!
  const match = kpi.target.trim().match(/^(≥|>=|≤|<=|=)\s*(-?\d+(?:\.\d+)?)\s*(%|[A-Za-z\u4e00-\u9fff]+)?$/)
  if (!match) return { ok: false, code: 'target_not_machine_readable', problem: '目标须为比较符＋数值＋可选单位，其他文本请人工建模' }
  const declaredUnit = kpi.unit?.trim() || ''
  const inlineUnit = match[3] || ''
  if (declaredUnit && inlineUnit && declaredUnit !== inlineUnit) {
    return { ok: false, code: 'unit_mismatch', problem: `目标单位 ${inlineUnit} 与登记单位 ${declaredUnit} 不一致` }
  }
  const unit = inlineUnit || declaredUnit
  if (!unit) return { ok: false, code: 'unit_missing', problem: 'KPI 未登记单位，不能猜测' }
  const operator = match[1] === '≥' || match[1] === '>=' ? 'gte' : match[1] === '≤' || match[1] === '<=' ? 'lte' : 'eq'
  return {
    ok: true,
    measure: {
      name: kpi.name, definition: `${node.name} / ${kpi.name}：${kpi.target}`, unit, operator,
      baseline: null, target: Number(match[2]),
      sourceRef: `bpa://${node.id}/kpis/${encodeURIComponent(kpi.name)}?version=${node.updatedAt}`,
    },
  }
}
```

注意：正则只接受 `≥/>=、≤/<=、=` 加数值和可选单位。`≤24h` 必须匹配 `unit='h'` 或不另填单位；`%` 与登记单位不一致时返回 `unit_mismatch`。中文单位只在目标串中合法出现时不另造数值，仍由人确认语义。测试必须覆盖 `≤24h` 与单位冲突。

路由用 `readArchitectureDetail()` 取节点。源不可用返回 503，节点/KPI 不存在返回 404，重名返回 409，目标或单位不合格返回 422。成功响应为 `{ ok:true, measure }`。

客户端增加 DTO 与调用：

```ts
export interface KpiMeasureDraftDto {
  name: string
  definition: string
  unit: string
  operator: 'gte' | 'lte' | 'eq'
  baseline: null
  target: number
  sourceRef: string
}

kpiDraft: (nodeId: string, kpiId: string) =>
  req<{ ok: boolean; measure: KpiMeasureDraftDto }>(
    `/api/bpa/admission/${encodeURIComponent(nodeId)}/kpi-draft?kpiId=${encodeURIComponent(kpiId)}`,
  ),
```

- [ ] **Step 4: 复跑草稿与路由测试**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-org-1202 && npx vitest run custom/server/bpa/__tests__/bpa-kpi-draft.test.ts custom/server/bpa/__tests__/bpa-admission-routes.test.ts
```

预期：PASS，含 `≤24h`、 `%`、无单位、重名和源失败。

- [ ] **Step 5: 提交**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-org-1202 && git add custom/server/bpa custom/client/bpa/api.ts && git diff --check && git commit -m "feat(bpa): 提供可确认的版本化 KPI 度量草稿"
```

---

### Task 3: Outcome 准入纯投影与生产读取适配

**Files:**
- Create: `custom/server/outcome/admission-view.ts`
- Test: `custom/server/outcome/__tests__/admission-view.test.ts`

**Interfaces:**
- Consumes Task 1 的 `readArchitectureDetail`、`readAdmissionStore`、`latestAdmissionFrom`、`deriveAdmissionSignatureState`。
- Produces `projectOutcomeAdmission(contract, sources): OutcomeAdmissionView | null`。
- Produces `collectOutcomeAdmission(contract): OutcomeAdmissionView | null`，供 Task 4 控制器默认调用。

- [ ] **Step 1: 写全部状态的纯函数测试**

```ts
const makeContract = (over: Partial<OutcomeContract> = {}) => ({ ...over }) as OutcomeContract
const node: BpaNode = {
  id: 'L3-01-01-01', name: '交付闭环', level: 3, parentId: 'L2-01-01',
  owner: 'p-1', kpis: [{ name: '交付率', target: '≥90%' }],
  dataCompliance: 'none', majorImpact: false, updatedAt: 200,
}
const signedPilot: BpaAdmissionRecord = {
  recordId: 'adm-1', nodeId: node.id, nodeName: node.name, conclusion: 'pilot',
  reason: '当前规则全清且真实研发试点已具备验收条件', rulesSnapshot: [], pendingItems: [],
  signedBy: 'p-1', signedAt: 100, nodeUpdatedAt: 200,
}
const sources: OutcomeAdmissionSources = {
  architecture: {
    available: true,
    architecture: { nodes: [node], config: BPA_DEFAULT_CONFIG, updatedAt: 200 },
  },
  admissions: { available: true, records: [signedPilot] },
  activePeople: [{ id: 'p-1', name: '甲' }],
}
const contract = makeContract({
  processRef: { processId: 'L3-01-01-01', definitionVersion: '200' },
})

expect(projectOutcomeAdmission(makeContract(), sources)).toBeNull()
expect(projectOutcomeAdmission(contract, sources)).toMatchObject({
  available: true, nodeId: 'L3-01-01-01', signatureState: 'valid',
})
expect(projectOutcomeAdmission(contract, {
  ...sources, admissions: { available: false, problem: 'EACCES' },
})).toMatchObject({ available: false, signatureState: 'unknown' })
expect(projectOutcomeAdmission(contract, {
  ...sources, activePeople: null,
})).toMatchObject({ available: false, signatureState: 'unknown' })
```

再覆盖：无签署 `missing`、`deferred`、旧签署 `unknown`、节点更新 `stale`、合同定义版本不匹配 `stale`、当前规则变为 `blocked` 时 `stale`、节点不存在时 `available:false` 且 `current:null`。

- [ ] **Step 2: 确认纯函数测试先红**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-org-1202 && npx vitest run custom/server/outcome/__tests__/admission-view.test.ts
```

预期：FAIL，模块不存在。

- [ ] **Step 3: 实现纯投影与 IO 适配**

```ts
export interface OutcomeAdmissionView {
  available: boolean
  nodeId: string
  current: AdmissionAssessment | null
  latestSignature: BpaAdmissionRecord | null
  signatureState: AdmissionSignatureState
  problems: string[]
}

export interface OutcomeAdmissionSources {
  architecture: ArchitectureRead
  admissions: AdmissionStoreRead
  activePeople: Array<{ id: string; name: string }> | null
}

export function projectOutcomeAdmission(
  contract: OutcomeContract,
  sources: OutcomeAdmissionSources,
): OutcomeAdmissionView | null {
  const ref = contract.processRef
  if (!ref) return null
  const problems: string[] = []
  const node = sources.architecture.available
    ? sources.architecture.architecture.nodes.find((n) => n.id === ref.processId) ?? null
    : null
  if (!sources.architecture.available) problems.push(sources.architecture.problem)
  else if (!node) problems.push(`BPA 节点 ${ref.processId} 不存在`)
  if (!sources.admissions.available) problems.push(sources.admissions.problem)
  if (sources.activePeople === null) problems.push('在岗自然人名单不可读')
  const current = node ? assessAdmission(node, { activePeople: sources.activePeople }) : null
  const latestSignature = latestAdmissionFrom(sources.admissions, ref.processId)
  const sourcesAvailable = Boolean(node) && sources.admissions.available && sources.activePeople !== null
  return {
    available: sourcesAvailable,
    nodeId: ref.processId,
    current,
    latestSignature,
    signatureState: deriveAdmissionSignatureState({
      current, latest: latestSignature, nodeUpdatedAt: node?.updatedAt ?? null,
      contractDefinitionVersion: ref.definitionVersion, sourcesAvailable,
    }),
    problems,
  }
}
```

`collectOutcomeAdmission` 调用 Task 1 的真实读取器，`listPeople()` 抛错时传 `activePeople:null`。不得把架构或准入异常改写为空数组后继续返回 `available:true`。

- [ ] **Step 4: 运行纯函数与相邻 Outcome 测试**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-org-1202 && npx vitest run custom/server/outcome/__tests__/admission-view.test.ts custom/server/outcome/__tests__/validate.test.ts custom/server/outcome/__tests__/settlement.test.ts
```

预期：PASS；`processRef` 的既有校验不变。

- [ ] **Step 5: 提交**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-org-1202 && git add custom/server/outcome/admission-view.ts custom/server/outcome/__tests__/admission-view.test.ts && git diff --check && git commit -m "feat(outcome): 增加版本化场景准入只读投影"
```

---

### Task 4: Outcome 创建、修订和详情接入投影

**Files:**
- Modify: `custom/server/outcome/outcome-controller.ts:99-160,331-444`
- Test: `custom/server/outcome/__tests__/outcome-controller.test.ts`

**Interfaces:**
- `OutcomeControllerOptions` 新增 `admissionOf?: (contract: OutcomeContract) => OutcomeAdmissionView | null`，生产缺省为 `collectOutcomeAdmission`。
- `POST /`、`PUT /:id`、`GET /:id` 在有 `processRef` 时增加 `admission`；其他端点不增加此字段。
- metadata 读作用域只返回 `available/nodeId/signatureState/problems`，不返回签署理由和规则明细。

- [ ] **Step 1: 写 API 失败测试**

测试套件增加 `admissionOf` 可注入函数，并在现有 `createOutcomeRoutes({...})` 调用中传入；现有 Vitest 导入补 `vi`。测试夹具只构造投影需要的字段：

```ts
let admissionOf = vi.fn()
// 既有 beforeEach 内：先 admissionOf.mockReset()，再把 admissionOf 传入 createOutcomeRoutes。
```

```ts
const processRef = { processId: 'L3-01-01-01', definitionVersion: '200' }
const admissionValid: OutcomeAdmissionView = {
  available: true, nodeId: processRef.processId, current: null, latestSignature: null,
  signatureState: 'valid', problems: [],
}
const admissionStale: OutcomeAdmissionView = {
  ...admissionValid, signatureState: 'stale',
  latestSignature: { reason: '这段理由不得进入 metadata' } as BpaAdmissionRecord,
}
```

复用文件已有 `post`、`fetchJson`、`contractBody`、`seedContract`、`asUser`：

```ts
it('创建与详情返回同一准入投影；无 processRef 不带 admission', async () => {
  admissionOf.mockImplementation((c) => c.processRef ? admissionValid : null)
  const created = await post(base, '/api/hermes/outcomes', contractBody({
    processRef, clientRequestId: 'req-admission-1',
  }))
  expect(created.body.admission).toMatchObject({ signatureState: 'valid' })
  const id = (created.body.contract as { outcomeId: string }).outcomeId
  const replay = await post(base, '/api/hermes/outcomes', contractBody({
    processRef, clientRequestId: 'req-admission-1',
  }))
  expect(replay.body.admission).toMatchObject({ signatureState: 'valid' })
  const detail = await fetchJson(base, `/api/hermes/outcomes/${id}`)
  expect(detail.body.admission).toMatchObject({ signatureState: 'valid' })
  const plain = await post(base, '/api/hermes/outcomes', contractBody({ rootTaskId: 'task-root-2' }))
  expect(Object.hasOwn(plain.body, 'admission')).toBe(false)
})

it('准入 stale 不阻断激活；metadata 不泄露签署理由', async () => {
  admissionOf.mockReturnValue(admissionStale)
  const id = await seedContract('draft', 'task-stale')
  const activated = await post(base, `/api/hermes/outcomes/${id}/transitions`, { to: 'active' })
  expect(activated.status).toBe(201)
  asUser('other-1')
  const detail = await fetchJson(base, `/api/hermes/outcomes/${id}`)
  expect(detail.body.admission.current).toBeNull()
  expect(detail.body.admission.latestSignature).toBeNull()
})
```

PUT 用实际路由证明修订后重算，而不是复用旧投影：

```ts
it('PUT 改 processRef 后按新合同重算 admission', async () => {
  const id = await seedContract('draft', 'task-put-admission')
  admissionOf.mockImplementation((c) => c.processRef ? admissionStale : null)
  const result = await put(base, `/api/hermes/outcomes/${id}`, {
    expectedVersion: 1,
    processRef: { processId: 'L3-01-01-02', definitionVersion: '201' },
  })
  expect(result.status).toBe(200)
  expect(result.body.admission).toMatchObject({ signatureState: 'stale' })
  expect(admissionOf).toHaveBeenCalledWith(expect.objectContaining({
    processRef: { processId: 'L3-01-01-02', definitionVersion: '201' },
  }))
})
```

- [ ] **Step 2: 运行控制器测试并确认失败**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-org-1202 && npx vitest run custom/server/outcome/__tests__/outcome-controller.test.ts
```

预期：FAIL，响应没有 `admission`，`admissionOf` 注入面不存在。

- [ ] **Step 3: 实现统一投影挂接**

```ts
function admissionPayload(
  contract: OutcomeContract,
  opts: OutcomeControllerOptions,
  scope: 'full' | 'metadata',
): { admission?: OutcomeAdmissionView } {
  const project = opts.admissionOf ?? collectOutcomeAdmission
  const view = project(contract)
  if (!view) return {}
  if (scope === 'full') return { admission: view }
  return {
    admission: {
      available: view.available, nodeId: view.nodeId, current: null,
      latestSignature: null, signatureState: view.signatureState, problems: view.problems,
    },
  }
}
```

在 POST 成功与重放响应、PUT 成功响应、GET 详情中展开 `...admissionPayload(...)`。POST 的读作用域用既有 `readScopeOf(contract, actor)` 判定，不能默认所有人都看 full。状态迁移、测量、结算、快照和团队端点不改响应。

- [ ] **Step 4: 复跑控制器与纯投影测试**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-org-1202 && npx vitest run custom/server/outcome/__tests__/outcome-controller.test.ts custom/server/outcome/__tests__/admission-view.test.ts custom/server/outcome/__tests__/pilot2-e2e.test.ts
```

预期：PASS；既有幂等、授权、迁移和结算用例不变红。

- [ ] **Step 5: 提交**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-org-1202 && git add custom/server/outcome/outcome-controller.ts custom/server/outcome/__tests__/outcome-controller.test.ts && git diff --check && git commit -m "feat(outcome): 创建修订与详情接入场景准入投影"
```

---

### Task 5: 场景选择、KPI 确认、准入展示与 BPA 深链

**Files:**
- Modify: `custom/client/bpa/api.ts`
- Modify: `custom/client/bpa/components/BpaAdmissionPanel.vue`
- Modify: `custom/client/kanban/api/outcome.ts:18-75,146-205`
- Modify: `custom/client/kanban/components/OutcomeSection.vue`
- Test: `custom/client/kanban/components/__tests__/outcome-section.test.ts`
- Create: `custom/client/bpa/__tests__/admission-focus.test.ts`

**Interfaces:**
- Consumes Task 2 的 `bpaApi.kpiDraft` 与 Task 4 的 `admission` 响应。
- `OutcomeContract` 客户端镜像新增可选 `processRef`；新增 `OutcomeAdmissionViewDto` 与 `fetchOutcomeDetail(outcomeId)`。
- 结果页测试锚点：`outcome-process-select`、`outcome-kpi-add`、`outcome-admission`、`outcome-admission-state`、`outcome-admission-link`。
- BPA 深链为 `/app/bpa?tab=admission&node=<nodeId>`，对应卡片带 `node--focused` 并滚动到可见位置。

- [ ] **Step 1: 写客户端失败测试**

在现有 `apiMocks` 增加 `fetchOutcomeDetail: vi.fn()`，并在 `beforeEach` 默认返回 `{ contract: makeContract() }`。路由 mock 在本测试文件顶部定义：

```ts
const routerPush = vi.hoisted(() => vi.fn())
vi.mock('vue-router', () => ({ useRouter: () => ({ push: routerPush }) }))
```

增加：

```ts
it('展示版本化准入状态，并链接到对应 BPA 节点', async () => {
  apiMocks.fetchOutcomeByRoot.mockResolvedValue(makeContract({
    processRef: { processId: 'L3-01-01-01', definitionVersion: '200' },
  }))
  apiMocks.fetchOutcomeDetail.mockResolvedValue({
    contract: makeContract(), admission: {
      available: true, nodeId: 'L3-01-01-01', signatureState: 'valid',
      current: null, latestSignature: null, problems: [],
    },
  })
  const w = await mountSection()
  expect(w.find('[data-testid="outcome-admission-state"]').text()).toContain('签署有效')
  await w.find('[data-testid="outcome-admission-link"]').trigger('click')
  expect(routerPush).toHaveBeenCalledWith({
    path: '/app/bpa', query: { tab: 'admission', node: 'L3-01-01-01' },
  })
})
```

创建流另测：打开表单后只列 L3；选择节点后载荷含当前 `definitionVersion`；点击 KPI 加入后，表单行展示服务端草稿，用户可修改或删除后才提交。未选择场景时载荷不含 `processRef`。

`admission-focus.test.ts` 挂载 `BpaAdmissionPanel`，mock `useRoute().query.node='L3-01-01-01'` 与 `bpaApi.admission`，断言对应卡片有焦点类且 `scrollIntoView` 被调用；`storeAvailable:false` 时显示「准入签署账不可读」，不能显示成无记录。测试顶部直接定义路由与滚动桩：

```ts
const scrollIntoView = vi.fn()
Object.defineProperty(Element.prototype, 'scrollIntoView', { value: scrollIntoView, configurable: true })
vi.mock('vue-router', () => ({
  useRoute: () => ({ query: { tab: 'admission', node: 'L3-01-01-01' } }),
}))
```

- [ ] **Step 2: 运行并确认缺少 UI 与 API 行为**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-org-1202 && npx vitest run custom/client/kanban/components/__tests__/outcome-section.test.ts custom/client/bpa/__tests__/admission-focus.test.ts
```

预期：FAIL，`fetchOutcomeDetail`、选择器、准入区和焦点行为不存在。

- [ ] **Step 3: 实现客户端镜像、表单和详情**

`CreateOutcomeInput` 增加：

```ts
processRef?: { processId: string; kpiId?: string; definitionVersion: string }
```

`OutcomeAdmissionViewDto` 复用 BPA 客户端已有类型，不引用服务端。BPA 的 `AdmissionRecordDto` 同时补 `nodeUpdatedAt?: number`，准入响应镜像补 `architectureAvailable:boolean`、`storeAvailable:boolean`，节点行补 `nodeUpdatedAt:number` 与 `signatureState`：

```ts
import type { AdmissionAssessmentDto, AdmissionRecordDto } from '@/custom/bpa/api'

export type AdmissionSignatureStateDto = 'valid' | 'missing' | 'deferred' | 'stale' | 'unknown'

export interface OutcomeAdmissionViewDto {
  available: boolean
  nodeId: string
  current: AdmissionAssessmentDto | null
  latestSignature: AdmissionRecordDto | null
  signatureState: 'valid' | 'missing' | 'deferred' | 'stale' | 'unknown'
  problems: string[]
}
```

新增：

```ts
export async function fetchOutcomeDetail(outcomeId: string): Promise<{
  contract: OutcomeContract
  admission?: OutcomeAdmissionViewDto
}> {
  const j = await requestOutcome(`/api/hermes/outcomes/${encodeURIComponent(outcomeId)}`)
  return {
    contract: j.contract as OutcomeContract,
    ...(j.admission ? { admission: j.admission as OutcomeAdmissionViewDto } : {}),
  }
}
```

表单打开时调用 `bpaApi.architecture()`，`scenarioOptions` 只取 `level===3`。选择变化时清空旧 KPI 选择，避免跨节点串用。提交时：

```ts
const selected = scenarioOptions.value.find((n) => n.id === createProcessId.value)
const processRef = selected ? {
  processId: selected.id,
  definitionVersion: String(selected.updatedAt),
  ...(createKpiId.value ? { kpiId: createKpiId.value } : {}),
} : undefined
```

KPI 按钮调用 `bpaApi.kpiDraft`，把返回字段映射到 `MeasureRow`：`target` 转字符串、`baseline=''`。`measureId` 由以下函数分配，删除中间行后也不会重号：

```ts
function nextMeasureId(rows: MeasureRow[]): string {
  let n = 1
  while (rows.some((row) => row.measureId === `m${n}`)) n += 1
  return `m${n}`
}
```

草稿先进入可编辑表格，用户可检查、修改或删除，只有点击创建才提交。

合同加载后通过 `fetchOutcomeDetail` 读取 `admission`。详情显示 `missing/deferred/stale/unknown/valid` 的中文文案与 `problems`，绿色只用于 `valid`。链接用 `useRouter()` 的可空结果，测试或无路由嵌板时不跳转、不报错。

BPA 面板从 `useRoute().query.node` 得焦点 ID，刷新后 `nextTick` 调用对应卡片 `scrollIntoView({ block:'center' })`；JSDOM 测试显式 stub 此函数。读取响应时保留旧服务兼容，但只有显式 `true` 才当作新状态已提供：

```ts
storeAvailable.value = r.storeAvailable !== false
architectureAvailable.value = r.architectureAvailable !== false
// 节点卡片 class 增加：'node--focused': n.nodeId === focusNodeId
```

`storeAvailable:false` 或 `architectureAvailable:false` 显示来源警告，原节点规则仍可展示的部分不清空。

- [ ] **Step 4: 复跑客户端测试与类型棘轮**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-org-1202 && npx vitest run custom/client/kanban/components/__tests__/outcome-section.test.ts custom/client/bpa/__tests__/admission-focus.test.ts custom/client/ia2/__tests__/topic-shell.test.ts && npm run typecheck:client:ratchet
```

预期：PASS；类型棘轮不增加已知错误数。

- [ ] **Step 5: 提交**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-org-1202 && git add custom/client/bpa custom/client/kanban/api/outcome.ts custom/client/kanban/components/OutcomeSection.vue custom/client/kanban/components/__tests__/outcome-section.test.ts && git diff --check && git commit -m "feat(client): 结果合同接入场景选择 KPI 与准入深链"
```

---

### Task 6: 把能力复用率纠正为需求标签跨板覆盖

**Files:**
- Modify: `custom/server/capabilitypool/metric-defs.ts`
- Modify: `custom/server/capabilitypool/metrics.ts`
- Modify: `custom/server/metricpolicy/store.ts:98-127`
- Test: `custom/server/capabilitypool/__tests__/metrics.test.ts`
- Test: `custom/server/metricpolicy/__tests__/policy.test.ts`
- Test: `custom/client/governance/__tests__/capability-supply-section.test.ts`

**Interfaces:**
- `CAPABILITY_REUSE_RATE_DEFINITION` 更名为 `CAPABILITY_DEMAND_BOARD_COVERAGE_DEFINITION`。
- `capabilityReuseRate()` 更名为 `capabilityDemandBoardCoverage()`；不保留会误称的旧别名。
- 新键为 `measure/capability-demand-board-coverage`，标题为「需求标签跨板覆盖」。

- [ ] **Step 1: 先改测试并确认旧实现失败**

```ts
it('需求覆盖只描述标签跨板，不冒充资产实际复用', async () => {
  const reading = await capabilityDemandBoardCoverage()
  expect(reading).toMatchObject({
    key: 'measure/capability-demand-board-coverage',
    title: '需求标签跨板覆盖',
    value: 0.5,
    definition: CAPABILITY_DEMAND_BOARD_COVERAGE_DEFINITION,
  })
  expect(BUILTIN_METRICS.some((m) => m.key === ['measure/capability', 'reuse-rate'].join('-'))).toBe(false)
})
```

客户端夹具改用新键和新标题。登记簿测试断言新键存在、旧键不存在，指标总数不变。

- [ ] **Step 2: 运行并确认导出与键名失败**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-org-1202 && npx vitest run custom/server/capabilitypool/__tests__/metrics.test.ts custom/server/metricpolicy/__tests__/policy.test.ts custom/client/governance/__tests__/capability-supply-section.test.ts
```

预期：FAIL，新函数不存在且旧键仍在。

- [ ] **Step 3: 同批替换函数、定义、登记与消费者计划**

```ts
export const CAPABILITY_DEMAND_BOARD_COVERAGE_DEFINITION =
  '被两个及以上看板声明为需求的能力标签数 / 至少被声明一次的能力标签数 ×100；不表示资产实际召回或采用'
```

`metrics.ts` 只改名称、标题、定义和注释，既有样本下限与公式不变。`metricpolicy/store.ts` 的 `consumerPlan` 改为「需求分派复核；低跨板覆盖只提示确认是否局部需求，不直接作为资产退役依据」，避免旧退役语义继续消费错误含义。

用 `rg` 检查生产代码、现行设计与测试中的旧键；`docs/superpowers/specs`、`docs/superpowers/plans` 的历史原文不回改。

- [ ] **Step 4: 复跑指标与相邻面板测试**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-org-1202 && npx vitest run custom/server/capabilitypool/__tests__/metrics.test.ts custom/server/metricpolicy/__tests__/policy.test.ts custom/client/governance/__tests__/capability-supply-section.test.ts && rg -n 'measure/capability-reuse-rate|能力复用率|跨项目复用率' custom docs/DESIGN.md
```

预期：Vitest PASS；`rg` 无输出。

- [ ] **Step 5: 提交**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-org-1202 && git add custom/server/capabilitypool custom/server/metricpolicy custom/client/governance/__tests__/capability-supply-section.test.ts && git diff --check && git commit -m "fix(metrics): 需求标签跨板覆盖不再冒充能力复用"
```

---

### Task 7: 经验与组件的分层复用证据投影

**Files:**
- Create: `custom/server/capabilitypool/asset-reuse.ts`
- Test: `custom/server/capabilitypool/__tests__/asset-reuse.test.ts`

**Interfaces:**
- Produces `experienceEvidenceRows(candidates, injectionLog, effectRows)`。
- Produces `componentEvidenceRows(entries, adoption)`。
- Produces `collectAssetReuseEvidence(): Promise<AssetReuseReport>`。
- 复用 `readExpStore`、`collectEffectReport`、`readLibrary`、`readStore`，不创建新存储。

- [ ] **Step 1: 写去重、合格、采用和未知效果的失败测试**

```ts
const candidateApproved = { id: 'exp-1', status: 'approved' } as ExpCandidate
const effectUnknown = { recordId: 'exp-1', kind: 'exp', effect: 'unknown' } as EffectReportRow
const componentV2 = {
  id: 'memory:reuse@v2', kind: 'memory', name: 'reuse', surfaceKey: 'memory',
  digest: 'd2', content: '可复用约束', version: 2, promotedAt: '2026-01-02', promotedBy: 'owner',
  evidence: { proposalId: 'p-source', variantId: 'v2', passAt1: 1, delta: 0.1 },
} as ComponentEntry

it('经验召回按任务去重，召回不等于采用，无 taskId 不参与归因', () => {
  const rows = experienceEvidenceRows([candidateApproved], [
    { runLabel: 'r1', taskId: 't1', snapshotId: 's1', ids: ['exp-1'], at: 1 },
    { runLabel: 'r2', taskId: 't1', snapshotId: 's2', ids: ['exp-1'], at: 2 },
    { runLabel: 'r3', snapshotId: 's3', ids: ['exp-1'], at: 3 },
  ], [effectUnknown])
  expect(rows[0]).toMatchObject({
    assetKind: 'experience', assetId: 'exp-1', eligible: true,
    recallCount: 1, adoptionCount: null, effect: 'unknown',
  })
})

it('组件只统计后续提案的合法 donorRefs；来源回滚后不再合格', () => {
  const rows = componentEvidenceRows([componentV2], {
    available: true,
    proposals: [
      { id: 'p-source', createdAt: '2026-01-01', donorRefs: [] },
      { id: 'p-next', createdAt: '2026-01-03', donorRefs: [componentV2.id] },
    ],
    liveDigests: [],
    rolledBackSources: [{ proposalId: 'p-source', reason: '回归' }],
  })
  expect(rows[0]).toMatchObject({ eligible: false, adoptionCount: 1, recallCount: null, effect: 'unknown' })
})
```

补测：组件同 `(kind,name)` 只取最新版本；`liveDigests` 含当前摘要时沿用 `selectDonors` 的回滚例外；采用按提案 ID 去重；来源提案自身不计后续采用；`adoption.available=false` 时 `adoptionCount=null` 且 `eligible=false`；效果源不可用时经验 `effect=unknown` 且 gap 明示。

- [ ] **Step 2: 运行并确认模块不存在**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-org-1202 && npx vitest run custom/server/capabilitypool/__tests__/asset-reuse.test.ts
```

预期：FAIL，无法解析 `../asset-reuse`。

- [ ] **Step 3: 实现纯投影与逐源降级采集**

核心类型：

```ts
export interface AssetReuseEvidence {
  assetKind: 'experience' | 'component'
  assetId: string
  eligible: boolean
  recallCount: number | null
  adoptionCount: number | null
  effect: 'improved' | 'degraded' | 'neutral' | 'unknown'
  evidenceRefs: string[]
  gap: string | null
}

export interface AssetReuseReport {
  generatedAt: string
  rows: AssetReuseEvidence[]
  sources: Record<'experience' | 'components' | 'effects' | 'adoptions', {
    available: boolean
    note?: string
  }>
}
```

经验与组件的核心投影按下面实现，不引入第二套效果计算：

```ts
export function experienceEvidenceRows(
  candidates: ExpCandidate[],
  log: ExpInjectionRecord[],
  effectRows: EffectReportRow[] | null,
): AssetReuseEvidence[] {
  return candidates.map((candidate) => {
    const records = log.filter((r) => (r.kind ?? 'exp') === 'exp'
      && r.ids.includes(candidate.id) && typeof r.taskId === 'string' && r.taskId.trim())
    const taskIds = [...new Set(records.map((r) => r.taskId!.trim()))].sort()
    const effect = effectRows?.find((r) => r.kind === 'exp' && r.recordId === candidate.id) ?? null
    return {
      assetKind: 'experience', assetId: candidate.id,
      eligible: candidate.status === 'approved' || candidate.status === 'probation',
      recallCount: taskIds.length, adoptionCount: null,
      effect: effect?.effect ?? 'unknown',
      evidenceRefs: taskIds.map((id) => `task:${id}`),
      gap: effectRows === null ? '效果源不可用' : effect?.note ?? '无同口径效果对照',
    }
  })
}

export function componentEvidenceRows(
  entries: ComponentEntry[],
  adoption: ComponentAdoptionInput,
): AssetReuseEvidence[] {
  const latest = new Map<string, ComponentEntry>()
  for (const entry of entries) {
    const key = `${entry.kind}::${entry.name}`
    if ((latest.get(key)?.version ?? 0) < entry.version) latest.set(key, entry)
  }
  return [...latest.values()].map((entry) => {
    const rolled = adoption.available
      && adoption.rolledBackSources.some((r) => r.proposalId === entry.evidence.proposalId)
    const live = adoption.available && adoption.liveDigests.includes(entry.digest)
    const eligible = adoption.available && (entry.evidence.delta ?? 0) > 0 && (!rolled || live)
    const adoptedIds = adoption.available
      ? adoption.proposals.filter((p) => p.id !== entry.evidence.proposalId
          && p.createdAt >= entry.promotedAt && (p.donorRefs ?? []).includes(entry.id)).map((p) => p.id)
      : []
    return {
      assetKind: 'component', assetId: entry.id, eligible,
      recallCount: null,
      adoptionCount: adoption.available ? new Set(adoptedIds).size : null,
      effect: 'unknown',
      evidenceRefs: [...new Set([`proposal:${entry.evidence.proposalId}`, ...adoptedIds.map((id) => `proposal:${id}`)])].sort(),
      gap: !adoption.available ? adoption.problem : '组件采用后的独立效果对照未建立',
    }
  })
}
```

`collectAssetReuseEvidence` 分别捕获经验库、效果板库、组件库、工作台读取异常。

```ts
export type ComponentAdoptionInput =
  | {
      available: true
      proposals: Array<Pick<Proposal, 'id' | 'createdAt' | 'donorRefs'>>
      liveDigests: string[]
      rolledBackSources: Array<{ proposalId: string; reason: string | null }>
    }
  | { available: false; problem: string }
```

`collectAssetReuseEvidence` 分别捕获经验库、效果板库、组件库、工作台读取异常。某一源失败只把对应字段标不可用；能读取的资产仍列行，不能用全局 500 把其他证据一并抹掉。

- [ ] **Step 4: 复跑新投影与既有效果/组件测试**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-org-1202 && npx vitest run custom/server/capabilitypool/__tests__/asset-reuse.test.ts custom/server/expcandidates/__tests__/effect-report.test.ts custom/server/harness/workbench/__tests__/component-library.test.ts
```

预期：PASS；既有 `effect-report` 与 `selectDonors` 行为未改。

- [ ] **Step 5: 提交**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-org-1202 && git add custom/server/capabilitypool/asset-reuse.ts custom/server/capabilitypool/__tests__/asset-reuse.test.ts && git diff --check && git commit -m "feat(capability): 分层投影经验召回与组件采用证据"
```

---

### Task 8: 资产证据只读端点与能力供需面板

**Files:**
- Modify: `custom/server/capabilitypool/controller.ts`
- Modify: `custom/client/governance/api/capability-pool.ts`
- Modify: `custom/client/governance/components/CapabilitySupplySection.vue`
- Test: `custom/server/capabilitypool/__tests__/controller.test.ts`
- Test: `custom/client/governance/__tests__/capability-supply-section.test.ts`

**Interfaces:**
- Produces `GET /api/harness/capabilitypool/asset-reuse`，响应 `{ ok:true, report:AssetReuseReport }`。
- 客户端新增 `fetchAssetReuseEvidence()`。
- UI 测试锚点：`cp-asset-reuse`、`cp-asset-<kind>-<id>`、`cp-asset-sources`。

- [ ] **Step 1: 写端点与界面失败测试**

控制器测试 mock `collectAssetReuseEvidence`，断言返回行与逐源可用性；采集函数意外抛错时返回 500 `asset_reuse_failed`，不把错误写成空报告。

客户端测试 mock 新 API，挂载后断言：

```ts
expect(w.find('[data-testid="cp-asset-reuse"]').exists()).toBe(true)
expect(w.find('[data-testid="cp-asset-experience-exp-1"]').text()).toContain('召回 2')
expect(w.find('[data-testid="cp-asset-experience-exp-1"]').text()).toContain('采用 未知')
expect(w.find('[data-testid="cp-asset-component-memory-1"]').text()).toContain('效果 未知')
expect(w.find('[data-testid="cp-asset-reuse"]').text()).not.toContain('总复用率')
```

另测资产接口失败时，原供需表和三项指标仍显示，资产区单独报不可用。

- [ ] **Step 2: 运行并确认 404 与缺界面**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-org-1202 && npx vitest run custom/server/capabilitypool/__tests__/controller.test.ts custom/client/governance/__tests__/capability-supply-section.test.ts
```

预期：FAIL，端点和资产区不存在。

- [ ] **Step 3: 实现端点、API 与独立降级面板**

路由：

```ts
capabilityPoolRoutes.get('/asset-reuse', async (ctx) => {
  try {
    ok(ctx, { report: await collectAssetReuseEvidence() })
  } catch (e) {
    fail(ctx, 500, e instanceof Error ? e.message : String(e), { code: 'asset_reuse_failed' })
  }
})
```

客户端刷新用三个并行请求，但资产请求自行捕获失败：

```ts
const [supply, metrics, assets] = await Promise.all([
  fetchCapabilitySupplyDemand(),
  fetchCapabilityMetrics(),
  fetchAssetReuseEvidence()
    .then((r) => r.report)
    .catch((e) => ({ error: e instanceof Error ? e.message : String(e) })),
])
```

只有 `report` 形态才写入 `assetReport`，错误写 `assetError`；原 `report/readings` 的成功不被资产故障回滚。

表格列固定为资产、合格、系统召回、采用记录、效果、证据缺口。`null` 显示「未知」，效果使用既有四态文案，合格为 `false` 时根据 gap 区分「未满足」与「无法判定」。不新增饼图、总分、排名或颜色伪装。

- [ ] **Step 4: 复跑端点、组件和类型检查**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-org-1202 && npx vitest run custom/server/capabilitypool/__tests__/controller.test.ts custom/server/capabilitypool/__tests__/asset-reuse.test.ts custom/client/governance/__tests__/capability-supply-section.test.ts && npm run typecheck:client:ratchet
```

预期：PASS；资产接口失败不影响原供需区。

- [ ] **Step 5: 提交**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-org-1202 && git add custom/server/capabilitypool/controller.ts custom/server/capabilitypool/__tests__/controller.test.ts custom/client/governance/api/capability-pool.ts custom/client/governance/components/CapabilitySupplySection.vue custom/client/governance/__tests__/capability-supply-section.test.ts && git diff --check && git commit -m "feat(governance): 能力供需页展示资产召回采用与效果证据"
```

---

### Task 9: 变异探针、隔离真实走查、全量回归与规格回填

**Files:**
- Modify: `docs/superpowers/specs/2026-12-02-fde-ai-native-organization-design.md`（只回填真实验证结果）
- Modify: `team/shared/research/absorption-ledger.md`（只按实测更新 L030 成色）
- Test: `custom/__tests__/absorption-ledger.test.ts`
- Test: `scripts/__tests__/regression-matrix.test.ts`

**Interfaces:**
- Consumes Tasks 1–8 的全部实现。
- Produces 可追溯的测试输出、隔离走查记录、独立审查结论与规格回填；不新增截图二进制或走查脚本。

- [ ] **Step 1: 运行批一完整目标测试面**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-org-1202 && npx vitest run custom/server/bpa/__tests__/bpa-admission.test.ts custom/server/bpa/__tests__/bpa-admission-routes.test.ts custom/server/bpa/__tests__/bpa-store.test.ts custom/server/bpa/__tests__/bpa-kpi-draft.test.ts custom/server/outcome/__tests__/admission-view.test.ts custom/server/outcome/__tests__/outcome-controller.test.ts custom/server/outcome/__tests__/pilot2-e2e.test.ts custom/server/capabilitypool/__tests__/metrics.test.ts custom/server/capabilitypool/__tests__/asset-reuse.test.ts custom/server/capabilitypool/__tests__/controller.test.ts custom/server/metricpolicy/__tests__/policy.test.ts custom/server/expcandidates/__tests__/effect-report.test.ts custom/server/harness/workbench/__tests__/component-library.test.ts custom/client/kanban/components/__tests__/outcome-section.test.ts custom/client/bpa/__tests__/admission-focus.test.ts custom/client/governance/__tests__/capability-supply-section.test.ts custom/client/ia2/__tests__/topic-shell.test.ts
```

预期：全部 PASS。任何失败先修复并重跑完整列表，不只跑修复点。

- [ ] **Step 2: 执行六个变异探针并验证测试能抓错**

| 变异 | 必须变红的测试 |
|---|---|
| 从 `deriveAdmissionSignatureState` 删除节点版本比较 | `bpa-admission.test.ts` 的 stale 用例 |
| 把准入账读取异常重新返回空数组 | 坏档读取与禁止追加用例 |
| 从 `admissionPayload` 移除 metadata 脱敏 | `outcome-controller.test.ts` 的非 owner 用例 |
| 把经验 `adoptionCount` 从 `null` 改成召回数 | `asset-reuse.test.ts` 的召回不等于采用用例 |
| 把效果源失败改成 `neutral` | `asset-reuse.test.ts` 的效果源失败用例 |
| 让资产接口失败覆盖原供需数据 | `capability-supply-section.test.ts` 的独立降级用例 |

每个变异用 `try/finally` 按原字节恢复，恢复后比较 SHA-256 并重跑对应测试为 PASS。任何探针仍绿都先补测试，不能写成有效探针。

- [ ] **Step 3: 隔离浏览器走通真实路径**

调用 `browser-use:control-browser` 的既有隔离配方，使用独立 `HERMES_HOME`、`HERMES_WEB_UI_HOME`、证据与看板目录，不连接宿主生产实例。

1. 以本批「结果合同能回指场景与证据」的真实研发任务为结果，在隔离运行根登记 L3 BPA 场景、在岗 owner/verifier、可比 KPI 与合规字段。
2. 签署 `pilot`，确认记录带当前 `nodeUpdatedAt`。
3. 在根任务建合同时选择该场景，加入 KPI 草稿并人工确认；核对 `processRef.definitionVersion`。
4. 创建结果团队，完成隔离交付、测量和结算；确认工程完成不自动等于业务达成。
5. 回到结果详情检查准入 `valid`，点击链接后对应 BPA 卡片获得焦点并可见。
6. 修改场景节点后重新打开合同，签署变为 `stale`；坏档与缺名单分别显示不可用，不能显示通过。
7. 在能力供需页核对需求标签跨板覆盖、经验召回、组件采用与未知效果。无样本的位置必须是「未知」，不是 0%。
8. 覆盖刷新恢复、非 owner metadata、窄容器和权限拒绝。截图与临时数据留在仓外证据目录，不入库。

走查发现的问题须修复后重跑本步骤完整路径，不能只复测失败点。

- [ ] **Step 4: 类型检查、独立审查与全量回归**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-org-1202 && npm run typecheck:harness && npm run typecheck:client:ratchet && node scripts/merge-invariants.mjs --check && npm run regress -- --scope merge
```

预期：全部通过，回归矩阵无未执行面。矩阵守门应确认新测试已被既有 `vitest` 轴覆盖，不修改矩阵。

独立审查使用新的只读子代理或明确的独立审查者，检查来源保真度、状态判定、权限、双事实源、空证据和实际走查。子代理配额仍不可用时，把「独立审查未完成」写入交付，不得用主会话自审替代。

- [ ] **Step 5: 回填真实结果并提交**

规格只追加本次实际执行的命令、结果、走查发现、未做项与审查结论。L030 的成色按证据填写：文档与规则只算语义，有执行面算机制，有坏样本和真实路径证明才算效力；不得预设三档全满。

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-org-1202 && npx vitest run custom/__tests__/absorption-ledger.test.ts scripts/__tests__/regression-matrix.test.ts && git add docs/superpowers/plans/2026-12-02-fde-batch1-delivery-evidence.md docs/superpowers/specs/2026-12-02-fde-ai-native-organization-design.md team/shared/research/absorption-ledger.md && git diff --check && git commit -m "test(fde): 批一交付闭环与资产证据验收"
```

若计划先单独提交，首次提交只包含本计划；Task 9 收口提交只包含真实回填和审查修复。最终交付说明必须列明未做、未验证、环境红和独立审查状态。
