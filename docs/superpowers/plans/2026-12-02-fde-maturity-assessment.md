# FDE 批三：能力证据与内部自评 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 按公告版 5 域、18 项建立证据化内部自评：服务端核验证据引用、人签署等级，缺证据不报达成，L5 另需外部采用证据。

**Architecture:** 静态清单与纯校验在 `fde-maturity.ts`；自评追加进既有人署名判断账（`judgments.jsonl`），不新建账本；三个只读/写端点挂在既有 `/api/harness`；客户端在治理成熟度区域增加分区。

**Tech Stack:** TypeScript、Koa、Vue 3、Vitest、既有 `judgments`/`evidence-store`/`outcome-store`/`eval/store`。

**Spec:** `docs/superpowers/specs/2026-12-02-fde-maturity-assessment-impl.md`，上游设计 §4，吸收总账 L030。

## Global Constraints

- 工作树 `/Users/cuishi/lab/AIStudio/.claude/worktrees/fde-b3-1202`，分支 `feat/fde-maturity`，命令显式 `cd`。
- 18 项名称逐字取公告框架图；L1–L5 只用公告定义；不输出总分、排名、官方认证或自动徽章。
- 官方 210 条要求取得前，等级申报要求 18 项全部有可核验证据；L5 另需 `artifactType='external-adoption'` 证据。
- 证据引用只认 `task:`/`outcome:`/`eval:`/`evidence:` 四类；裸 URL 不算；服务端重算可用性，客户端自报忽略。
- 不新增数据库、补丁、门、脚本或新开关（仅 `FDE_SELF_ASSESSMENT=1` 功能门）。
- 先写失败测试再实现；禁止 `--no-verify`；不推送；注释中文、标识符英文。

---

### Task 1: 公告版清单与纯校验

**Files:**
- Create: `custom/server/harness/fde-maturity.ts`
- Test: `custom/server/harness/__tests__/fde-maturity.test.ts`

**Interfaces:**
- Produces `FDE_DOMAINS`（5 域）、`FDE_ITEMS`（18 项：`{key, name, domain}`）、`FDE_LEVELS`（L1–L5 公告定义）、`FDE_SOURCE_REVISION`。
- Produces `parseEvidenceRef(ref): {kind:'task'|'outcome'|'eval'|'evidence', ...} | null`、`validateAssessmentInput(input, opts?: { externalAdoptionRefs?: string[] })`（只做结构校验：18 项各一次、空 refs 为显式 missing、非空引用可解析、理由下限、等级形态）、`deriveLevelEligibility(input, opts: { evidenceStatusByKey: Record<string,'available'|'missing'|'unavailable'>; externalAdoptionRefs?: string[] })`（等级前置：1–5 要求 18 项全部 available，L5 另需外部采用证据）。

- [ ] **Step 1: 失败测试**

```ts
expect(FDE_DOMAINS.map((d) => d.name)).toEqual([
  '工程服务能力', '组织人才能力', '资产工具能力', '治理保障能力', '客户服务运营',
])
expect(FDE_ITEMS).toHaveLength(18)
expect(FDE_ITEMS.map((i) => i.key)).toContain('scenario_value')
expect(FDE_SOURCE_REVISION).toBe('announcement-2026-12-01')
expect(parseEvidenceRef('task:t1')).toEqual({ kind: 'task', taskId: 't1' })
expect(parseEvidenceRef('evidence:t1:ev1')).toEqual({ kind: 'evidence', taskId: 't1', evidenceId: 'ev1' })
expect(parseEvidenceRef('https://example.com')).toBeNull()
```

再覆盖：重复 itemKey 拒绝；未知 key 拒绝；rationale <50 字拒绝；空 refs 作为显式 missing 可保存差距记录；`deriveLevelEligibility` 对 claimedLevel 非 null 要求 18 项全部 available、L5 另需外部采用证据；`availability` 三态推导（available/missing/unavailable）。

- [ ] **Step 2: 运行 RED** `.claude/worktrees/fde-b3-1202` 下 `npx vitest run custom/server/harness/__tests__/fde-maturity.test.ts`。

- [ ] **Step 3: 实现**

18 项 key 与名称（逐字）：
`scenario_value` 场景识别与价值定义；`process_design` 流程重塑与方案设计；`prototype_validation` 快速原型与关键验证；`data_semantics` 数据治理与语义工程；`capability_integration` 能力构建与系统集成；`eval_release` 评测验证与交付上线；
`org_strategy` 组织定位与战略实施；`role_performance` 岗位能力与绩效考核；`talent_pipeline` 人才规划与梯队建设；
`asset_reuse` 资产沉淀与能力复用；`dev_toolchain` 研发与编排工具链；`env_compat` 跨环境兼容与适配；
`project_quality` 项目管理与质量管控；`resource_cost` 资源配置与成本管控；`security_ai_gov` 安全合规与AI治理；
`customer_ops` 客户经营与项目运营；`product_iteration` 产品迭代与服务优化；`value_measurement` 价值度量与效能分析。

等级定义逐字取公告（L1 企业能够针对边界明确场景开展可检查试点 … L5 企业将能力融合为经外部组织持续采用的新型交付模式）。校验规则：itemEvidence 必须恰好覆盖 18 项各一次；每项为空 refs（显式 `missing`）或全部引用可解析；rationale trim ≥50；claimedLevel ∈ 1..5 或 null。等级前置（18 项全部 available、L5 外部采用证据）由 `deriveLevelEligibility` 判定。

- [ ] **Step 4: 复跑** 新测试 + `npm run typecheck:harness`。
- [ ] **Step 5: 提交** `feat(harness): FDE 公告版能力清单与纯校验`

---

### Task 2: 证据解析与自评账适配

**Files:**
- Create: `custom/server/harness/fde-evidence.ts`
- Create: `custom/server/harness/fde-maturity-store.ts`
- Modify: `custom/server/agentidentity/judgments.ts`（仅导出 `judgmentFilePath()`）
- Test: `custom/server/harness/__tests__/fde-evidence.test.ts`
- Test: `custom/server/harness/__tests__/fde-maturity-store.test.ts`

**Interfaces:**
- `resolveEvidenceRef(ref): { status:'available'|'missing'|'unavailable'; detail?: string }`：task→`boardOfTask`（复用 `outcome/service-link-resolution`）；outcome→`getContract`；eval→`getRun`；evidence→`listEvidence(taskId).some(id)`；读取异常→unavailable，查无→missing。
- `externalAdoptionRefs(taskId): string[]`：`listEvidence(taskId,'artifact')` 中 `artifactType==='external-adoption'` 的 `evidence:<taskId>:<id>`。
- Store：`appendFdeAssessment(record)`（追加 judgments.jsonl，同 assessmentId 幂等）、`listFdeAssessments(limit?)`（过滤 `kind==='fde_self_assessment'`，坏行跳过）。

- [ ] **Step 1: 失败测试**：真实临时 HOME/证据账/outcome store；四类引用各一命中；缺任务/缺结果/缺运行/缺证据→missing；损坏台账→unavailable；外部采用证据过滤；append 两次同 id 只一行；坏行跳过。
- [ ] **Step 2: RED**。
- [ ] **Step 3: 实现**；`judgmentFilePath()` 只导出既有路径函数，不改读取逻辑。
- [ ] **Step 4: 复跑** + `typecheck:harness`。
- [ ] **Step 5: 提交** `feat(harness): FDE 证据解析与自评账适配`

---

### Task 3: 三个端点（门、鉴权、服务端重算）

**Files:**
- Modify: `custom/server/harness/harness-controller.ts`
- Test: `custom/server/harness/__tests__/fde-maturity-routes.test.ts`

**Interfaces:**
- `GET /api/harness/fde-maturity` → `{ ok, catalog:{ domains, items, levels, sourceRevision }, latest: FdeAssessment | null }`
- `GET /api/harness/fde-maturity/assessments?limit=` → `{ ok, assessments }`
- `POST /api/harness/fde-maturity/assessments` → 201 `{ ok, assessment }`

**规则：**
- 门关闭（`FDE_SELF_ASSESSMENT!=='1'`）→ 404 `fde_self_assessment_disabled`。
- 写端点：未登录 401；登录但非在岗自然人 400 `signer_not_active`；输入校验 422 `invalid_input` + problems。
- 服务端重算每项 availability 与 problems；等级前置：claimedLevel 非 null 时 18 项必须全部 available，否则 422 `evidence_incomplete`（problems 列出缺失项）；L5 另需至少一条外部采用证据，否则 422 `external_adoption_required`。
- 记录：`assessmentId`（客户端幂等键，缺省生成）、`itemEvidence`（服务端重算后）、`claimedLevel`、`rationale`、`signedBy=actorOf`、`signedAt`、`sourceRevision`；请求体 signedBy/availability 忽略。
- 同 assessmentId 重放 200 `replayed:true`。

- [ ] **Step 1: 失败测试**（真实 Koa + 临时 HOME）：门 404、401、非在岗 400、缺项/未知 key 422、缺证据 422、L5 无外部 422、成功 201 且 availability 服务端值、重放 200 不追加。
- [ ] **Step 2: RED**。
- [ ] **Step 3: 实现**（复用 `requireAuthenticatedActor`、`ok/fail/bodyOf`、`activePersonIds`）。
- [ ] **Step 4: 复跑** + `typecheck:harness`。
- [ ] **Step 5: 提交** `feat(harness): FDE 自评端点与等级前置`

---

### Task 4: 客户端 API 与证据自评面板

**Files:**
- Create: `custom/client/governance/api/fde-maturity.ts`
- Create: `custom/client/governance/components/FdeMaturitySection.vue`
- Test: `custom/client/governance/__tests__/fde-maturity-section.test.ts`

**Interfaces：** 五个域分组、18 项逐项证据输入（每行一个引用）、等级下拉（不申报/1–5）、reason 文本域、提交；历史列表；门关闭整段不渲染。锚点：`fde-maturity`、`fde-item-<key>`、`fde-level-select`、`fde-rationale`、`fde-submit`、`fde-error`、`fde-latest`、`fde-history`。

- [ ] **Step 1: 失败测试**：五域 18 行；提交载荷 18 项；服务端 problems 逐条显示；成功刷新 latest；门关不渲染；页面文案含「内部自评，不是官方认证」；无总分/徽章。
- [ ] **Step 2: RED**。
- [ ] **Step 3: 实现**（客户端 DTO 自持，不 import 服务端；样式用现有 token）。
- [ ] **Step 4: 复跑** + `typecheck:client:ratchet`。
- [ ] **Step 5: 提交** `feat(client): FDE 证据自评面板`

---

### Task 5: 接入治理页、隔离走查、回归与回填

**Files:** `custom/client/governance/components/GovernancePanel.vue`（或现行成熟度容器）、`docs/superpowers/specs/2026-12-02-fde-maturity-assessment-impl.md`、`docs/DESIGN.md`、`team/shared/research/absorption-ledger.md`

- [ ] **Step 1: 接线**：把 `FdeMaturitySection` 放在既有成熟度区之后；组件自身处理门关；不改其他治理面板。
- [ ] **Step 2: 目标测试与类型检查**：`npx vitest run custom/server/harness/__tests__/fde-*.test.ts custom/client/governance/__tests__/fde-maturity-section.test.ts`；`npm run typecheck:harness`；`npm run typecheck:client:ratchet`。
- [ ] **Step 3: 变异探针**（至少四条）：删 18 项覆盖前置、删 L5 外部证据前置、客户端自报 availability 被采信、缺失/不可读合并。每条必须让对应用例变红并逐字节还原。
- [ ] **Step 4: 隔离走查**：保存全项证据自评并重开可见；删一条证据后该项 missing；L5 无外部证据 422。用 `run-ide-smoke-face.mjs --isolated` 或手动长等待隔离环境。
- [ ] **Step 5: 合并档回归与回填**：`npm run regress -- --scope merge`；规格补「实施验证」；DESIGN 去「批三设计，未实施」；L030 成色按证据回填；索引重生成；整支终审后合并。
