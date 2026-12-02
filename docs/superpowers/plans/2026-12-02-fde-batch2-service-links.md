# FDE 批二：跨团队服务责任 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让结果合同能把既有看板任务委托给另一领域团队，并留下“专业交付复核 + 业务接受”的双方责任证据，不复制任务状态与 Backlog。

**Architecture:** 服务链接只是结果事件账上的一组追加事件，按 `linkId` 投影成只读视图；执行仍由原看板任务承载。领域归属取 `team/shared/domain-registry.yaml`，专业责任人取执行单元责任卡，任务状态与运行来自看板 SQLite；不新增数据库、补丁、门或脚本。

**Tech Stack:** TypeScript、Node.js、Koa、Vue 3、Vitest、`node:sqlite` 只读通道、既有 `evidence-store` 与 `agentidentity`。

**Spec:** `docs/superpowers/specs/2026-12-02-fde-ai-native-organization-design.md`，吸收总账 L030，批二节。

## Global Constraints

- 工作树 `/Users/cuishi/lab/AIStudio/.claude/worktrees/fde-b2-1202`，分支 `feat/fde-service-links`（从本地 `main` 起，因批一尚未推送）。所有命令显式 `cd`。
- 不新增数据库、补丁、门、脚本、环境开关或顶层页面；服务链接不成为任务完成硬门，不改写任务状态。
- 服务链接只追加结果事件；原看板仍是唯一任务真值。`requesterDomain`、专业复核人、业务接受人一律服务端解析，客户端不可冒填。
- 业务接受只能由结果 owner 签署，且任务已终结、当前交付（runId）的专业复核齐备；交付或任务重开使旧签署 `stale`。
- 平台需求只进入目标领域自己的看板，不由发起方排优先级；本批不实现自动排程。
- 存量无服务链接的 Outcome/任务零迁移、行为不变。
- 先写失败测试再实现；提交前 `git diff --check`（vendor 注入脏态按路径核对）；禁止 `--no-verify`；不推送。
- 注释中文、标识符英文；注释只写约束与来源。

---

### Task 1: 服务链接类型、事件与纯投影

**Files:**
- Create: `custom/server/outcome/service-link.ts`
- Modify: `custom/server/outcome/outcome-store.ts:56-68`（事件类型表）
- Test: `custom/server/outcome/__tests__/service-link.test.ts`

**Interfaces:**
- Produces `SERVICE_LINK_KINDS`、`ServiceLinkEventPayload`、`ServiceLinkView`、`projectServiceLinks(events, context)`、`validateServiceLinkInput(input, facts)`。
- `context.latestRunIdOf(taskId)` 与 `context.taskStatusOf(taskId)` 由调用方注入，纯投影不读盘。
- 事件类型追加 `service_link_created | service_link_delivery_reviewed | service_link_business_accepted | service_link_cancelled`。

- [ ] **Step 1: 写失败测试**

```ts
const events = [
  evt('service_link_created', { linkId: 'lnk-1', taskId: 't1', requesterDomain: 'swarm', executorDomain: 'ops',
    executorUnitId: 'aid-1', kind: 'architecture_review', acceptanceStatements: ['评审意见已闭环'], responseDueAt: null }),
  evt('service_link_delivery_reviewed', { linkId: 'lnk-1', reviewId: 'r1', personId: 'p-1', role: 'primary', runId: 'run-1' }),
]
expect(projectServiceLinks(events, { latestRunIdOf: () => 'run-1', taskStatusOf: () => 'running' })[0])
  .toMatchObject({ linkId: 'lnk-1', state: 'pending_review', stale: false })
expect(projectServiceLinks(events, { latestRunIdOf: () => 'run-2', taskStatusOf: () => 'running' })[0])
  .toMatchObject({ state: 'pending_review', stale: true })
```

再覆盖：post 型需 primary+reviewer 双签才 `reviewed`；同一人重复签幂等；`business_accepted` 在复核未齐时投影为 `pending_review` 且 `invalidAcceptance:true`；`cancelled` 后状态终止且不再接受；逾期只影响 `overdue`，不改状态；未知 `linkId` 事件不造链接。

- [ ] **Step 2: 运行确认失败**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-b2-1202 && npx vitest run custom/server/outcome/__tests__/service-link.test.ts
```

预期：FAIL，模块不存在。

- [ ] **Step 3: 实现类型与纯投影**

```ts
export const SERVICE_LINK_KINDS = ['development','architecture_review','incident_analysis','platform_change','security_review','other'] as const
export type ServiceLinkKind = (typeof SERVICE_LINK_KINDS)[number]

export interface ServiceLinkView {
  linkId: string
  taskId: string
  requesterDomain: string
  executorDomain: string
  executorUnitId: string
  kind: ServiceLinkKind
  acceptanceStatements: string[]
  responseDueAt: number | null
  state: 'pending_review' | 'reviewed' | 'accepted' | 'cancelled'
  stale: boolean
  overdue: boolean
  signatures: Array<{ personId: string; role: 'primary' | 'reviewer'; runId: string; signedAt: number }>
  acceptance: { acceptedBy: string; runId: string; acceptedAt: number } | null
  cancellation: { reason: string; cancelledAt: number; cancelledBy: string } | null
  invalidAcceptance: boolean
}
```

投影按 `linkId` 聚合：`created` 建链接；复核签名按 `(personId, role, runId)` 去重；`stale = 最新签名 runId !== 当前 latestRunId`；`reviewed` 需所需角色齐备（`requiredRoles` 由 created 事件的 `executorUnitType` 决定：assistant → `['primary']`，post → `['primary','reviewer']`）；`accepted` 仅在复核齐备且未 stale；`overdue = !accepted && !cancelled && responseDueAt != null && now > responseDueAt`。

`validateServiceLinkInput` 校验：kind 合法、`taskId/requesterDomain/executorDomain/executorUnitId` 非空、`acceptanceStatements` 至少一条非空、`responseDueAt` 为 null 或正有限数。

- [ ] **Step 4: 复跑并检查既有事件测试**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-b2-1202 && npx vitest run custom/server/outcome/__tests__/service-link.test.ts custom/server/outcome/__tests__/outcome-store.test.ts
```

预期：PASS。

- [ ] **Step 5: 提交**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-b2-1202 && git add custom/server/outcome/service-link.ts custom/server/outcome/outcome-store.ts custom/server/outcome/__tests__/service-link.test.ts && git diff --check && git commit -m "feat(outcome): 服务链接事件与只读投影"
```

---

### Task 2: 领域/单元/任务运行解析（IO 适配）

**Files:**
- Create: `custom/server/outcome/service-link-resolution.ts`
- Test: `custom/server/outcome/__tests__/service-link-resolution.test.ts`

**Interfaces:**
- Consumes `loadBoardOwnership()`（`custom/server/a2a/board-ownership.ts`）、`getIdentity/stageOf`、`listEvidence`、`kanban-layout.allBoardDbsOf`。
- Produces：
  - `boardOfTask(taskId): string | null`
  - `resolveRequesterDomain(rootTaskId): { requesterDomain: string; board: string } | null`
  - `resolveExecutorUnit(domain, unitId): { ok: true; unit: ExecutorUnitFacts } | { ok: false; code: 'domain_unknown'|'unit_unknown'|'unit_not_in_domain'|'unit_retired'|'card_missing'|'owner_inactive'|'reviewer_required'; problem: string }`
  - `taskRunFacts(taskId): { latestRunId: string | null; status: string | null; evidenceCount: number }`
  - `serviceLinkContext()` 直接产出 Task 1 需要的 `latestRunIdOf` 与 `taskStatusOf`。

```ts
export interface ExecutorUnitFacts {
  unitId: string
  name: string
  unitType: 'assistant' | 'post'
  primaryOwner: string
  reviewer: string | null
  requiredRoles: Array<'primary' | 'reviewer'>
}
```

- [ ] **Step 1: 写失败测试（真实临时目录与 sqlite）**

用 `mkdtemp` 建隔离 HOME：写 `team/shared/domain-registry.yaml` 的副本（env `DOMAIN_REGISTRY_PATH` 覆盖）、`agent-identity` 身份与责任卡、看板 `kanban.db`（tasks/task_runs/task_events 表）。断言：

```ts
expect(resolveRequesterDomain('t1')).toEqual({ requesterDomain: 'swarm', board: 'swarm' })
expect(resolveExecutorUnit('ops', 'aid-ops')).toMatchObject({ ok: true, unit: { unitType: 'post', requiredRoles: ['primary','reviewer'] } })
expect(resolveExecutorUnit('swarm', 'aid-ops')).toMatchObject({ ok: false, code: 'unit_not_in_domain' })
expect(taskRunFacts('t1')).toEqual({ latestRunId: 'run-2', status: 'running', evidenceCount: 1 })
```

再覆盖：注册表缺席/坏档返回 `domain_unknown` 而不是猜；身份 retired；责任卡缺复核人（post）；主责任人不在岗；任务在无库时 `latestRunId:null`。

- [ ] **Step 2: 运行确认失败**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-b2-1202 && npx vitest run custom/server/outcome/__tests__/service-link-resolution.test.ts
```

预期：FAIL，模块不存在。

- [ ] **Step 3: 实现解析器**

- `boardOfTask`：遍历 `allBoardDbsOf(home, { skipUnderscored: true })`，`SELECT id FROM tasks WHERE id = ?`，命中返回 slug；坏库跳过并 `console.warn`。
- `resolveRequesterDomain`：取 `loadBoardOwnership()`；`available:false` 返回 null；按 `entry.board === boardOfTask(rootTaskId)` 找条目。
- `resolveExecutorUnit`：按 `domain` 找条目；`entry.profiles.includes(identity.name)` 判归属；`stageOf(identity) === 'retired'` 拒绝；`responsibilityCard` 缺失拒绝；`primaryOwner` 必须 active（`activePersonIds()`）；`unitType==='post'` 时 `reviewer` 必须存在、active、且 ≠ primaryOwner；`requiredRoles` 按 unitType 产出。
- `taskRunFacts`：`SELECT id, started_at FROM task_runs WHERE task_id=? ORDER BY started_at DESC, id DESC LIMIT 1`；`SELECT status FROM tasks WHERE id=?`；`listEvidence(taskId).length`。
- 所有读取失败返回 null/0 与 note，不抛；由控制器把 null 映射为 422/503。

- [ ] **Step 4: 复跑解析与既有域测试**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-b2-1202 && npx vitest run custom/server/outcome/__tests__/service-link-resolution.test.ts custom/server/a2a/__tests__/board-ownership.test.ts custom/server/agentidentity/__tests__/responsibility.test.ts
```

预期：PASS。

- [ ] **Step 5: 提交**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-b2-1202 && git add custom/server/outcome/service-link-resolution.ts custom/server/outcome/__tests__/service-link-resolution.test.ts && git diff --check && git commit -m "feat(outcome): 领域与执行单元解析适配"
```

---

### Task 3: 创建、列表与候选端点

**Files:**
- Modify: `custom/server/outcome/outcome-controller.ts`
- Test: `custom/server/outcome/__tests__/outcome-service-link-routes.test.ts`

**Interfaces:**
- `OutcomeControllerOptions` 新增可选 `serviceLinkDeps`（便于测试注入解析器）；生产缺省用 Task 2 真实现。
- Endpoints：
  - `GET /api/hermes/outcomes/:id/service-links/candidates` → `{ domains, unitsByDomain, tasks }`
  - `POST /api/hermes/outcomes/:id/service-links` → 201 `{ link, replayed? }`
  - `GET /api/hermes/outcomes/:id/service-links` → `{ links, sources }`

- [ ] **Step 1: 写失败测试（真实 Koa + 临时 HOME）**

覆盖：owner 创建成功且 `requesterDomain` 服务端解析（请求体伪造被忽略）；非 owner 403；`taskId` 不属于本 outcome 时 422 `task_not_in_outcome`；领域/单元不匹配 422；候选端点不泄露未授权数据；相同 `linkId` 重放返回 200 `replayed:true` 且不重复落事件；列表按 linkId 排序并含 `stale/overdue`。

- [ ] **Step 2: 运行确认 404**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-b2-1202 && npx vitest run custom/server/outcome/__tests__/outcome-service-link-routes.test.ts
```

预期：FAIL（端点不存在）。

- [ ] **Step 3: 实现端点**

- 创建：`authz(contract, actor, 'owner')`；`tasksByOutcome(contract.outcomeId)` 校验 `taskId` 属于本 outcome；`resolveRequesterDomain(contract.rootTaskId)` 得发起域；`resolveExecutorUnit` 校验执行域/单元；`validateServiceLinkInput`；`linkId` 缺省生成 `lnk-<base36>-<rand>`，请求体传入则用作幂等键；`appendEvent(..., 'service_link_created', {...}, actor, contract.version)`；事件写失败返回 500，不返回成功。
- 候选：`authz(..., 'owner-or-verifier')`；`domains` 取注册表 `domain/board`，`unitsByDomain` 按 `profiles` 关联身份 id/name/stage，`tasks` 取 `tasksByOutcome`（id/status）。
- 列表：任意有读权限的登录用户（与详情同 `readScopeOf`）；用 `listEvents(id)` 过滤四类服务事件后 `projectServiceLinks`，`sources` 报 `registry/identity/board` 可用性。
- 不新增 bootstrap 补丁（路由已在 outcome controller 内）。

- [ ] **Step 4: 复跑路由与既有控制器测试**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-b2-1202 && npx vitest run custom/server/outcome/__tests__/outcome-service-link-routes.test.ts custom/server/outcome/__tests__/outcome-controller.test.ts
```

预期：PASS；既有合同端点行为不变。

- [ ] **Step 5: 提交**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-b2-1202 && git add custom/server/outcome/outcome-controller.ts custom/server/outcome/__tests__/outcome-service-link-routes.test.ts && git diff --check && git commit -m "feat(outcome): 服务链接创建列表与候选端点"
```

---

### Task 4: 专业复核、业务接受与取消

**Files:**
- Modify: `custom/server/outcome/outcome-controller.ts`
- Test: `custom/server/outcome/__tests__/outcome-service-link-routes.test.ts`

**Interfaces:**
- `POST /:id/service-links/:linkId/delivery-review` body `{ reviewId, note? }`
- `POST /:id/service-links/:linkId/business-acceptance` body `{ acceptanceId, note? }`
- `POST /:id/service-links/:linkId/cancellation` body `{ cancellationId, reason }`

- [ ] **Step 1: 写失败测试**

覆盖：
- 单元主责任人签 primary 成功；非责任卡人员 403；post 型复核人未签时状态仍 `pending_review`；两签后 `reviewed`。
- 签名绑定服务端解析的 `runId`；重放同 `reviewId` 幂等；新 run 出现后签名 `stale`。
- 业务接受：非 owner 403；复核未齐 409 `review_incomplete`；任务非终态 409 `task_not_terminal`；成功写 `business_accepted` 且再接受幂等。
- 取消：owner only；reason <10 字 422；取消后复核/接受 409 `link_cancelled`；取消不改变任务状态。
- 所有签名人取服务端身份，请求体 `personId/acceptedBy` 被忽略。

- [ ] **Step 2: 运行确认失败**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-b2-1202 && npx vitest run custom/server/outcome/__tests__/outcome-service-link-routes.test.ts
```

- [ ] **Step 3: 实现三端点**

- 复核：按 `linkId` 找 created 事件；`resolveExecutorUnit` 得责任卡；actor 必须是 `primaryOwner` 或 `reviewer`，角色由卡决定；`runId = taskRunFacts(taskId).latestRunId`，null 时 409 `no_run`；写 `service_link_delivery_reviewed`（payload 含 `reviewId/linkId/personId/role/runId/note`）。
- 业务接受：`authz(owner)`；投影后要求 `state==='reviewed'` 且 `!stale`；`taskStatusOf(taskId)` ∈ `done|archived`；写 `service_link_business_accepted`。
- 取消：`authz(owner)`；reason trim ≥10；写 `service_link_cancelled`；已 cancell 幂等返回原状态。
- 三端点均用 `eventId`（reviewId/acceptanceId/cancellationId）幂等：先查 `listEvents` 同 id 即返回 200 `replayed:true`。

- [ ] **Step 4: 复跑服务链接全套与控制器回归**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-b2-1202 && npx vitest run custom/server/outcome/__tests__/outcome-service-link-routes.test.ts custom/server/outcome/__tests__/service-link.test.ts custom/server/outcome/__tests__/outcome-controller.test.ts
```

预期：PASS。

- [ ] **Step 5: 提交**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-b2-1202 && git add custom/server/outcome/outcome-controller.ts custom/server/outcome/__tests__/outcome-service-link-routes.test.ts && git diff --check && git commit -m "feat(outcome): 专业复核业务接受与取消"
```

---

### Task 5: 客户端 API 与服务链接面板

**Files:**
- Create: `custom/client/kanban/api/service-links.ts`
- Create: `custom/client/kanban/components/OutcomeServiceLinksSection.vue`
- Test: `custom/client/kanban/components/__tests__/outcome-service-links.test.ts`

**Interfaces:**
- `fetchServiceLinks(outcomeId)`、`fetchServiceLinkCandidates(outcomeId)`、`createServiceLink(outcomeId,input)`、`reviewDelivery`、`acceptBusiness`、`cancelLink`。
- 组件 props `{ outcomeId: string; actor: string }`；锚点：`outcome-service-links`、`osl-create`、`osl-link-<id>`、`osl-state-<id>`、`osl-review-<id>`、`osl-accept-<id>`、`osl-cancel-<id>`、`osl-error`。

- [ ] **Step 1: 写失败测试（真实挂载 + mock API 边界）**

覆盖：加载渲染链接与状态文案；`stale` 显示「签署已过期」；`overdue` 显示「已逾期」；创建表单要求任务/执行域/单元/验收陈述；创建失败显示服务端 problems；取消要求理由 ≥10 字；无链接显示空态；加载失败只坏本区。

- [ ] **Step 2: 运行确认失败**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-b2-1202 && npx vitest run custom/client/kanban/components/__tests__/outcome-service-links.test.ts
```

- [ ] **Step 3: 实现 API 与组件**

- API 全部走 `requestOutcome` 同款封装（`authFetch` + `ok:false` 抛 `OutcomeApiError`）；创建时 `linkId` 前端生成一次，重试不换键。
- 组件：顶部状态行 + 创建折叠表单（任务下拉来自 candidates.tasks，执行域/单元联动）；列表逐链接显示域/类型/验收陈述/复核签名/接受/取消；按状态显示按钮：`pending_review|reviewed` 显示复核按钮（说明需责任卡签署人操作）、owner 显示接受、任何状态显示取消（需理由）。
- 文案中文、标识符英文；源不可用时显示 `sources` 缺口，不渲染 0。

- [ ] **Step 4: 复跑组件与既有结果面板测试**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-b2-1202 && npx vitest run custom/client/kanban/components/__tests__/outcome-service-links.test.ts custom/client/kanban/components/__tests__/outcome-section.test.ts && npm run typecheck:client:ratchet
```

预期：PASS；面板既有行为不变。

- [ ] **Step 5: 提交**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-b2-1202 && git add custom/client/kanban/api/service-links.ts custom/client/kanban/components/OutcomeServiceLinksSection.vue custom/client/kanban/components/__tests__/outcome-service-links.test.ts && git diff --check && git commit -m "feat(client): 跨团队服务链接面板"
```

---

### Task 6: 接入结果面板与文案

**Files:**
- Modify: `custom/client/kanban/components/OutcomeSection.vue`
- Test: `custom/client/kanban/components/__tests__/outcome-section.test.ts`

**Interfaces:**
- `OutcomeSection` 在有合同时渲染 `<OutcomeServiceLinksSection :outcome-id="contract.outcomeId" :actor="actor" />`，位置在准入区之后、度量表之前。

- [ ] **Step 1: 写失败测试**

断言：有合同时服务链接区存在且收到 outcomeId；无合同/门关时不渲染；子组件抛错不影响度量/结算区（用 mock 组件抛错验证边界）。

- [ ] **Step 2: 运行确认失败**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-b2-1202 && npx vitest run custom/client/kanban/components/__tests__/outcome-section.test.ts
```

- [ ] **Step 3: 接线**

引入组件；`v-if="contract"` 渲染；不新增顶层路由；不改变既有加载顺序（服务链接区自取数，失败只坏本区）。

- [ ] **Step 4: 复跑客户端目标面**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-b2-1202 && npx vitest run custom/client/kanban/components/__tests__/outcome-section.test.ts custom/client/kanban/components/__tests__/outcome-service-links.test.ts && npm run typecheck:client:ratchet
```

- [ ] **Step 5: 提交**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-b2-1202 && git add custom/client/kanban/components/OutcomeSection.vue custom/client/kanban/components/__tests__/outcome-section.test.ts && git diff --check && git commit -m "feat(client): 结果面板接入跨团队服务链接"
```

---

### Task 7: 隔离走查、全量回归与批二回填

**Files:**
- Modify: `docs/superpowers/specs/2026-12-02-fde-ai-native-organization-design.md`
- Modify: `team/shared/research/absorption-ledger.md`
- Test: `custom/__tests__/absorption-ledger.test.ts`

- [ ] **Step 1: 扩展隔离走查探针（仓外）**

在 `/tmp/fde-batch2-walk.mjs` 覆盖：种第二个领域与执行单元 → 创建合同 → 创建服务链接（API）→ 面板显示待复核 → 主责任人复核（API）→ owner 业务接受前任务设为 done → 接受后显示双方闭环 → 取消链接显示终止且任务状态不变。用 `run-ide-smoke-face.mjs --isolated` 运行，证据落隔离目录。

- [ ] **Step 2: 目标测试与类型检查**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-b2-1202 && npx vitest run custom/server/outcome/__tests__/service-link.test.ts custom/server/outcome/__tests__/service-link-resolution.test.ts custom/server/outcome/__tests__/outcome-service-link-routes.test.ts custom/server/outcome/__tests__/outcome-controller.test.ts custom/client/kanban/components/__tests__/outcome-service-links.test.ts custom/client/kanban/components/__tests__/outcome-section.test.ts && npm run typecheck:harness && npm run typecheck:client:ratchet
```

- [ ] **Step 3: 变异探针**

至少四个：删 `runId` 绑定（stale 用例必红）、允许非 owner 接受（403 用例必红）、复核未齐仍接受（409 用例必红）、取消不校验理由（422 用例必红）。逐字节还原并复核 SHA。

- [ ] **Step 4: 合并前全量回归**

```bash
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/fde-b2-1202 && npm run regress -- --scope merge
```

预期：除已登记的依赖通告与 ZCode 4.1.2 快照两项环境红外全绿；根 vitest 必须绿。任何新红先定性再修复。

- [ ] **Step 5: 回填与提交**

规格追加「批二实施验证」小节（实际命令/结果/走查发现/未做项）；L030 成色按批二证据更新；设计正本去「批二设计，未实施」标注；运行文档索引重生成；提交。

---

## 备注

- 候选端点是对规格 5 端点表的只读补充（客户端需要领域/任务候选）；批二回填时在规格接口表补一行并说明理由。
- 本批不合并前不推送；合并回本地 main 后按仓规 14 在推送前登记任务卡。
