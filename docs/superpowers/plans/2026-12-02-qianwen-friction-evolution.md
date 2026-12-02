# 千问会话摩擦到知识、Agent 与技能改进 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 AIStudio 中交付选中会话后显式运行的摩擦分析链，合格结果自动成为知识候选或 Harness Agent/技能提案，并可追溯、去重、独立复核和隔离验证。

**Architecture:** 新增 `custom/server/friction/` 承载对话轮、结构化生成、晋升、去重和写入编排；知识沿用现有 CANDIDATE 状态机，Agent/技能沿用 Harness 工作台。GRAPH 通用模型只负责起草，Eval SystemOne 只做独立 noul 准入复核。Eval Studio 新增一个薄面板，不复制服务端真值。

**Tech Stack:** TypeScript、Koa、`node:sqlite`、Vue 3、Vitest、`proper-lockfile`、现有 `atomicWriteText/atomicWriteJson`、现有 Eval `clefAskMixed` 与 Harness `createProposal`。

## Global Constraints

- 只在 `/Users/cuishi/lab/AIStudio/.claude/worktrees/qianwen-friction-assets` 工作；分支 `feat/qianwen-friction-assets`；禁止在 main 工作区直接改代码。
- 已批准规格：`docs/superpowers/specs/2026-12-02-qianwen-friction-knowledge-evolution-design.md`；任何行为偏离先修订规格和 `docs/DESIGN.md`，同批提交。
- 每次请求最多 3 个会话、60 个对话轮；`FRICTION_MAX_INPUT_CHARS` 默认 20000、硬上限 60000；`FRICTION_MODEL_TIMEOUT_MS` 默认 30000、允许 1000–120000。
- 只有用户选中会话并提交 `confirmModelUse:true` 才可调用模型；无 cron、无环境监听、无全库自动扫描。
- 生成端配置只读 `GRAPH_JUDGE_BASE_URL`、`GRAPH_JUDGE_MODEL`、`GRAPH_JUDGE_PROTOCOL`、`GRAPH_JUDGE_API_KEY`；独立复核只读 Eval 配置。客户端不能传模型地址、密钥或数据库路径。
- 自动写入只到 `~/.hermes/knowledge/candidate/auto/`；Agent/技能只创建 Harness draft 提案。禁止自动写 OFFICIAL、调用 `applyProposalFile`、自动推送或创建 PR。
- Agent 和既有技能提案采用追加式规则块；正本补丁使用带摘要的结构化 append 操作，不覆盖宿主与 `team/` 的脱敏差异。新技能只生成草案。
- 原始会话正文、模型密钥和原始思考链不得进入普通日志、API 错误体或分析存档；测试只用合成正文与临时目录。
- 所有 env 覆盖在测试后恢复；`mkdtempSync` 目录在 `afterEach` 清理。不得把测试写入真实 `HERMES_HOME`。
- 新文件中文注释、英文标识符；服务端统一 `ok/created/fail/bodyOf`；写操作失败非 2xx，读模型缺席 fail-soft。
- 不新增 npm 依赖、上游 patch、定时任务、门包或常驻脚本。测试由根 vitest 和新增 friction 回归轴覆盖。
- 每个任务只显式 `git add` 本任务文件；`vendor/**` 注入脏态和 `IN-FLIGHT` 不得提交。禁止 `git commit --no-verify` 和任何推送。

## File Map

| 文件 | 单一职责 |
|---|---|
| `custom/server/friction/types.ts` | 会话、对话轮、双轴评估、资产候选、分析与补丁契约 |
| `custom/server/friction/config.ts` | 数量、字符、超时和模型身份的唯一配置读取点 |
| `custom/server/friction/turns.ts` | 真实用户识别、去噪、去重、对话轮重组与有界模型投影 |
| `custom/server/friction/source.ts` | 只读主库/profile 会话列表、选中读取与租户过滤 |
| `custom/server/friction/model-client.ts` | GRAPH OpenAI/Anthropic 严格 JSON 调用与响应锚点校验 |
| `custom/server/friction/promotion.ts` | E 门、推进重复条件、结构检查和双轴不可互相推导 |
| `custom/server/friction/review.ts` | Eval SystemOne 批量独立复核，不同身份与 unknown 硬门 |
| `custom/server/friction/dedup.ts` | Markdown 知识索引、相似度四档判定 |
| `custom/server/friction/knowledge-store.ts` | 锁内编号、模板渲染、指纹幂等、原子写与路径防逃逸 |
| `custom/server/friction/proposals.ts` | 追加块、Harness draft、canonical binding、结构化正本补丁 |
| `custom/server/friction/analysis-store.ts` | 0600 脱敏分析存档、租约和幂等读取 |
| `custom/server/friction/service.ts` | 一次分析的端到端编排、失败落档与输出计数 |
| `custom/server/friction/controller.ts` | `/api/harness/friction/*` 鉴权、入参和 HTTP 语义 |
| `custom/client/eval/friction-api.ts` | 客户端 DTO 与三个 API 请求 |
| `custom/client/eval/components/FrictionPanel.vue` | 选择、授权、双轴结果、证据与产物呈现 |
| `custom/client/eval/views/EvalView.vue` | 接入 friction 页签 |
| `custom/client/eval/i18n.ts` | 中英双语文案 |

---

### Task 1: 对话轮契约、配置与重组

**Files:**
- Create: `custom/server/friction/types.ts`
- Create: `custom/server/friction/config.ts`
- Create: `custom/server/friction/turns.ts`
- Test: `custom/server/friction/__tests__/turns.test.ts`
- Test: `custom/server/friction/__tests__/config.test.ts`

**Interfaces:**
- Consumes: 无。
- Produces: `SourceMessage`、`ConversationTurn`、`ModelTurn`、`TurnBuildResult`、`FrictionConfig`、`buildTurns(messages)`、`projectTurnsForModel(turns,maxChars)`、`loadFrictionConfig(env,evalConfig)`。

- [ ] **Step 1: 写失败测试，锁定噪音、工具结果、重复事件和截断语义**

```ts
import { describe, expect, it } from 'vitest'
import { buildTurns, projectTurnsForModel } from '../turns'
import type { SourceMessage } from '../types'

const row = (partial: Partial<SourceMessage>): SourceMessage => ({
  id: 1, eventId: 'e1', sessionId: 's1', role: 'user', content: '术语不对',
  timestamp: 1, toolCalls: [], taskId: null,
  ...partial,
})

describe('buildTurns', () => {
  it('一条真实 user 开启新轮，工具结果与重复事件不开启新轮', () => {
    const result = buildTurns([
      row({ id: 1, eventId: 'u1', content: '底纹词不是氛围词' }),
      row({ id: 2, eventId: 'a1', role: 'assistant', content: '我先核对' }),
      row({ id: 3, eventId: 't1', role: 'tool', content: 'ok', toolName: 'Read' }),
      row({ id: 4, eventId: 'u2', content: '<task-notification><task-id>x</task-id></task-notification>' }),
      row({ id: 5, eventId: 'a1', role: 'assistant', content: '我先核对' }),
      row({ id: 6, eventId: 'u3', content: '继续' }),
    ])
    expect(result.turns).toHaveLength(2)
    expect(result.turns[0].assistantText).toBe('我先核对')
    expect(result.turns[0].tools).toEqual([{ name: 'Read', ok: true }])
    expect(result.stats.duplicateEvents).toBe(1)
    expect(result.stats.noiseRows).toBe(1)
  })

  it('模型投影逐轮保留首尾证据，超限轮显式标记', () => {
    const { turns } = buildTurns([
      row({ content: '前'.repeat(20) + '中'.repeat(20) + '后'.repeat(20) }),
      row({ id: 2, eventId: 'a2', role: 'assistant', content: '答'.repeat(80) }),
    ])
    const projected = projectTurnsForModel(turns, 100)
    expect(projected.truncatedIds).toEqual([turns[0].id])
    expect(projected.turns[0].userText).toContain('前')
    expect(projected.turns[0].userText).toContain('后')
    expect(JSON.stringify(projected.turns).length).toBeLessThanOrEqual(140)
  })
})
```

`config.test.ts` 同时断言：默认 20000/30000；输入 999999 被夹到 60000；非法超时回退 30000；GRAPH 与 Eval 身份分别为 `(baseUrl,model)`；同一 URL 尾斜杠归一后判同身份。

- [ ] **Step 2: 运行测试，确认导入失败**

Run: `npx vitest run custom/server/friction/__tests__/turns.test.ts custom/server/friction/__tests__/config.test.ts`

Expected: FAIL，Vitest 报 `Failed to resolve import "../turns"` 与 `../config`。

- [ ] **Step 3: 实现契约、单点配置和纯函数重组**

`types.ts` 固定以下形状，其他任务不得改名：

```ts
export type SessionSource = 'studio' | 'profile'
export type InterventionType = 'correction' | 'supplementation' | 'progression' | 'none' | 'unclassified'
export type ProblemLayer = 'context' | 'tool_capability' | 'workflow' | 'project_memory' | 'evaluation_observability' | 'constraint_recovery' | 'unclassified'
export type AssetKind = 'knowledge' | 'system_prompt' | 'skills'

export interface SourceMessage {
  id: number
  eventId: string
  sessionId: string
  role: string
  content: string
  timestamp: number
  toolName?: string
  toolCallId?: string
  toolCalls: Array<{ id?: string; name: string; ok: boolean }>
  taskId: string | null
}

export interface ConversationTurn {
  id: string
  sessionId: string
  startMessageId: number
  endMessageId: number
  userText: string
  assistantText: string
  tools: Array<{ name: string; ok: boolean }>
  taskId: string | null
}
```

`turns.ts` 先按 `eventId` 去重，再按 `timestamp,id` 排序。`isRealUser` 必须拒绝 `toolCallId`、以 `[{"type":"tool_result"` 开头的内容、`<task-notification>`、`<system-reminder>` 和 `You are running as a chat assistant`。投影函数按整轮加入；一轮装不下时保留 user/assistant 首尾各四分之一预算，并把该轮 id 放进 `truncatedIds`。

`config.ts` 只在这里读 env：

```ts
export function boundedNumber(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (raw === undefined || raw.trim() === '') return fallback
  const value = Number(raw)
  if (!Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.floor(value)))
}

export function modelIdentity(baseUrl: string, model: string): { baseUrl: string; model: string } {
  return { baseUrl: baseUrl.trim().replace(/\/+$/, ''), model: model.trim() }
}
```

- [ ] **Step 4: 复跑并通过**

Run: `npx vitest run custom/server/friction/__tests__/turns.test.ts custom/server/friction/__tests__/config.test.ts`

Expected: 两份文件全部 PASS；再临时把 `<task-notification>` 从过滤条件删掉，噪音用例必须 FAIL，恢复后 PASS。

- [ ] **Step 5: 提交**

```bash
git add custom/server/friction/types.ts custom/server/friction/config.ts custom/server/friction/turns.ts custom/server/friction/__tests__/turns.test.ts custom/server/friction/__tests__/config.test.ts
git commit -m "feat(friction): 对话轮重组与有界配置"
```

---

### Task 2: 只读会话来源与租户过滤

**Files:**
- Create: `custom/server/friction/source.ts`
- Test: `custom/server/friction/__tests__/source.test.ts`
- Read: `custom/server/platform/authz/policy.ts`
- Reuse: `custom/server/incident/incident-sources.ts:24-48`

**Interfaces:**
- Consumes: Task 1 的 `SourceMessage`；`studioDbCandidates()`；`canAccessProfile(user,profile)`。
- Produces: `FrictionActor`、`SessionRef`、`listAccessibleSessions(actor,source,profile,opts)`、`readSelectedMessages(actor,refs,opts)`。

- [ ] **Step 1: 用两个临时 SQLite 库写失败测试**

```ts
it('普通用户只看到本人 studio 会话；profile 必须过 canAccessProfile', async () => {
  const db = await createStudioFixture([
    { id: 'mine', userId: 'u1', studioUserId: 'u1' },
    { id: 'other', userId: 'u2', studioUserId: 'u2' },
  ])
  const actor = { id: 'u1', username: 'alice', role: 'user', profiles: ['worker-coder'], status: 'active' }
  const listed = await listAccessibleSessions(actor, 'studio', null, { dbFile: db, days: 30, now: 1700000000 })
  expect(listed.rows.map(x => x.sessionId)).toEqual(['mine'])
  await expect(readSelectedMessages(actor, [{ ...listed.rows[0], sessionId: 'other' }], { dbFile: db }))
    .rejects.toMatchObject({ code: 'session_forbidden' })
  await expect(listAccessibleSessions(actor, 'profile', '../escape', { profilesRoot: '/tmp/unused' }))
    .rejects.toMatchObject({ code: 'invalid_profile_name' })
})
```

夹具必须建 `sessions/messages` 全所需列，并验证：super_admin 可列全部；普通用户访问不在 `profiles` 中的 profile 得到 403 形错误；缺库返回 `available:false`；无消息返回 `available:true, rows:[]`；读取时重新做归属检查，不能只信调用方传入的 ref。

- [ ] **Step 2: 验证失败**

Run: `npx vitest run custom/server/friction/__tests__/source.test.ts`

Expected: FAIL，`Failed to resolve import "../source"`。

- [ ] **Step 3: 实现只读 SQL 与授权前置**

```ts
const STUDIO_WHERE = `(? = 'super_admin' OR s.user_id = ? OR s.studio_user_id = ?)`

export function assertProfileName(profile: string): void {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(profile) || profile.includes('..')) {
    throw Object.assign(new Error('profile 参数非法'), { status: 400, code: 'invalid_profile_name' })
  }
}

export function sessionIdIn(refs: SessionRef[], sessionId: string): boolean {
  return refs.some(ref => ref.sessionId === sessionId)
}
```

实现使用 `new DatabaseSync(file,{readOnly:true})`，SQL 只接受绑定参数。主库路径由 `studioDbCandidates()` 决定；测试通过 `opts.dbFile` 注入，路由永远不传该选项。profile 路径固定为 `HERMES_HOME/profiles/<profile>/state.db` 或测试 `profilesRoot`，授权与名称检查先于 `existsSync`。消息解析把 `tool_calls` JSON 转成 `{id,name,ok}`；`eventId` 优先 `tool_call_id`，否则用 `${sessionId}:${id}`。

- [ ] **Step 4: 复跑并验证负例有效**

Run: `npx vitest run custom/server/friction/__tests__/source.test.ts`

Expected: 全部 PASS。把读取时的归属复查删除，`session_forbidden` 用例必须 FAIL。

- [ ] **Step 5: 提交**

```bash
git add custom/server/friction/source.ts custom/server/friction/__tests__/source.test.ts
git commit -m "feat(friction): 会话只读来源与租户过滤"
```

---

### Task 3: GRAPH 严格 JSON 起草与证据校验

**Files:**
- Create: `custom/server/friction/model-client.ts`
- Test: `custom/server/friction/__tests__/model-client.test.ts`

**Interfaces:**
- Consumes: `ConversationTurn`、`ModelTurn`、`FrictionConfig`、`projectTurnsForModel`。
- Produces: `TurnAssessment`、`AssetCandidateDraft`、`GenerationResult`、`generateFrictionDraft(turns,config,deps)`、`validateGenerationPayload(value,turns,truncatedIds)`。

- [ ] **Step 1: 写 OpenAI、Anthropic、坏 JSON 和锚点负例**

```ts
it('OpenAI 严格 JSON 解析并保留两个独立轴', async () => {
  const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({
    choices: [{ message: { content: JSON.stringify(validPayload) } }],
  }))
  const result = await generateFrictionDraft(turns, config, { fetchImpl })
  expect(result.assessments[0]).toMatchObject({
    intervention: 'correction', layer: 'context', turnId: 's1:1',
  })
  expect(JSON.parse(String(fetchImpl.mock.calls[0][1].body)).messages[1].content).not.toContain('reasoning_content')
})

it('缺轮、重复轮、越界锚、截断轮候选和跨轴推导全部拒绝', () => {
  expect(() => validateGenerationPayload({ assessments: [], candidates: [] }, turns, [])).toThrow(/每轮恰好一次/)
  expect(() => validateGenerationPayload(payloadWithWrongAnchor, turns, [])).toThrow(/证据锚/)
  expect(() => validateGenerationPayload(payloadFromTruncatedTurn, turns, ['s1:1'])).toThrow(/截断/)
  expect(() => validateGenerationPayload(payloadWithInferredContext, turns, [])).toThrow(/跨轴推导/)
})
```

`validPayload` 必须包含每个输入轮的 assessment；候选包含 `kind`、`statement`、`boundary`、`gateEvidence`、`evidenceTurnIds`、`problemFingerprint`、`target`。另测 Anthropic 请求 URL 为 `/v1/messages`，密钥只进 `x-api-key` 头；HTTP 500、超时、markdown fence 和多余 assessment 都抛 `FrictionModelError`。

- [ ] **Step 2: 验证失败**

Run: `npx vitest run custom/server/friction/__tests__/model-client.test.ts`

Expected: FAIL，`Failed to resolve import "../model-client"`。

- [ ] **Step 3: 实现一次调用和严格 schema 检查**

提示词必须明确要求返回：

```json
{
  "assessments": [{"turnId":"s1:1","intervention":"correction","layer":"context","rootCause":"术语表未定义","confidence":"high","evidenceMessageIds":[1]}],
  "candidates": [{"id":"c1","kind":"knowledge","statement":"适用条件下使用既定术语","boundary":"仅适用于该产品搜索场景","gateEvidence":{"E2":"换任务后仍可作为术语约束","E4":"仅查看代码无法直接推导该约定","E5":"将由机械索引完成全库去重","E6":"已明确限定产品搜索场景"},"evidenceTurnIds":["s1:1"],"problemFingerprint":"context:术语表未定义","target":{"profile":"worker-coder","path":null}}]
}
```

网络实现核心：

```ts
const controller = new AbortController()
const timer = setTimeout(() => controller.abort(new Error('friction model timeout')), config.timeoutMs)
const onAbort = () => controller.abort(deps.signal?.reason)
deps.signal?.addEventListener('abort', onAbort, { once: true })
try {
  const response = await (deps.fetchImpl ?? fetch)(url, { method: 'POST', headers, body, signal: controller.signal })
  if (!response.ok) throw new FrictionModelError(`生成端 HTTP ${response.status}`, 503)
  return validateGenerationPayload(parseStrictJson(extractText(await response.json())), turns, truncatedIds)
} finally {
  clearTimeout(timer)
  deps.signal?.removeEventListener('abort', onAbort)
}
```

`extractText` 只接受 JSON 文本本身，不剥 fence、不截取第一个花括号。`validateGenerationPayload` 对 assessment 数量、turnId 集合、枚举、消息 id、候选证据和 `layer==='context'` 是否由规则推导做结构检查；最后一项只接受模型显式 `layerReason`，禁止把 intervention 值拼接成 layer。

- [ ] **Step 4: 复跑并做变异探针**

Run: `npx vitest run custom/server/friction/__tests__/model-client.test.ts`

Expected: PASS。分别删除缺轮检查、截断候选检查和外部 abort 监听，三处对应测试必须依次 FAIL，恢复后 PASS。

- [ ] **Step 5: 提交**

```bash
git add custom/server/friction/model-client.ts custom/server/friction/__tests__/model-client.test.ts
git commit -m "feat(friction): 结构化生成与证据锚校验"
```

---

### Task 4: E 门、推进重复条件与 Eval 独立复核

**Files:**
- Create: `custom/server/friction/promotion.ts`
- Create: `custom/server/friction/review.ts`
- Test: `custom/server/friction/__tests__/promotion.test.ts`
- Test: `custom/server/friction/__tests__/review.test.ts`

**Interfaces:**
- Consumes: Task 3 的 draft；Eval `clefAskMixed`、`loadEvalConfig`。
- Produces: `requiredGates(draft)`、`evaluatePromotion(draft,assessments)`、`reviewDrafts(drafts,assessments,config,evalConfig,deps)`。知识候选以 `knowledgeSubtype:'domain'|'decision'` 区分，不扩张 Task 1 的 `AssetKind`。

- [ ] **Step 1: 为每个 E 门和复核三态写失败测试**

```ts
it.each([
  ['domain', ['E2','E4','E5','E6']],
  ['decision', ['E1','E2','E3','E5','E6']],
  ['system_prompt', ['E2','E4','E5','E6']],
  ['skills', ['E2','E4','E5','E6']],
])('%s 缺任一必备门即拒绝', (kind, gates) => {
  for (const gate of gates) {
    const draft = validDraft(kind, { shared: false })
    delete draft.gateEvidence[gate]
    expect(evaluatePromotion(draft, assessments).ok).toBe(false)
  }
})

it('无候选零评审调用；同身份只留草案；unknown 不自动写', async () => {
  const ask = vi.fn()
  expect(await reviewDrafts([], [], config, evalConfig, { ask })).toEqual([])
  expect(ask).not.toHaveBeenCalled()
  const same = await reviewDrafts([validDraft('domain')], assessments, sameIdentityConfig, evalConfig, { ask })
  expect(same[0].status).toBe('draft')
  expect(ask).not.toHaveBeenCalled()
  ask.mockResolvedValue({ c1_correctness: 0.5, c1_reusability: 0.9, c1_retrieval: 0.9 })
  const unknown = await reviewDrafts([validDraft('domain')], assessments, config, evalConfig, { ask })
  expect(unknown[0].status).toBe('review_unknown')
})
```

测试辅助 `validDraft('domain'|'decision')` 必须返回 `kind:'knowledge'` 并设置相应 `knowledgeSubtype`；`system_prompt` 与 `skills` 直接映射到同名 kind。

再断言：单个 progression 不产资产；两个同 `problemFingerprint` 的 progression 可过这一维；共享 Agent 规则缺 E3 拒绝；`p>=tauYes` 为通过、`p<=tauNo` 为拒绝，灰区为 unknown；一次 ask 调用携带所有候选的问题，不能每候选单独调用。

- [ ] **Step 2: 验证失败**

Run: `npx vitest run custom/server/friction/__tests__/promotion.test.ts custom/server/friction/__tests__/review.test.ts`

Expected: FAIL，两个模块尚不存在。

- [ ] **Step 3: 实现纯 E 门与一次 SystemOne 复核**

```ts
export const REQUIRED_GATES = {
  domain: ['E2','E4','E5','E6'],
  decision: ['E1','E2','E3','E5','E6'],
  system_prompt: ['E2','E4','E5','E6'],
  skills: ['E2','E4','E5','E6'],
} as const

export function evaluateRequiredGates(draft: AssetCandidateDraft): GateResult[] {
  const required = requiredGates(draft)
  return required.map(gate => ({
    gate,
    ok: typeof draft.gateEvidence[gate] === 'string' && draft.gateEvidence[gate].trim().length >= 8,
    reason: draft.gateEvidence[gate]?.trim() || `${gate} 证据缺失`,
  }))
}
```

`review.ts` 的 state 只含候选、边界、E 门证据和原始证据摘要，不含生成端推理。每个候选至少问 `correctness/reusability/retrieval`；支付或资金域追加 `money_precision/idempotency/state_machine/amount_boundary`。结果报告保存 model、每个 p、阈值和状态，不保存密钥。

- [ ] **Step 4: 复跑并验证无空调用**

Run: `npx vitest run custom/server/friction/__tests__/promotion.test.ts custom/server/friction/__tests__/review.test.ts`

Expected: PASS。把 `drafts.length===0` 早退删除，零候选测试必须 FAIL。

- [ ] **Step 5: 提交**

```bash
git add custom/server/friction/promotion.ts custom/server/friction/review.ts custom/server/friction/__tests__/promotion.test.ts custom/server/friction/__tests__/review.test.ts
git commit -m "feat(friction): 晋升门与Eval独立复核"
```

---

### Task 5: 知识四档去重、锁内编号与原子候选写入

**Files:**
- Create: `custom/server/friction/dedup.ts`
- Create: `custom/server/friction/knowledge-store.ts`
- Test: `custom/server/friction/__tests__/dedup.test.ts`
- Test: `custom/server/friction/__tests__/knowledge-store.test.ts`
- Create: `custom/server/friction/proper-lockfile.d.ts`（只引用既有声明：`/// <reference path="../loop/store/proper-lockfile.d.ts" />`）

**Interfaces:**
- Consumes: 已通过 Task 4 的 draft/review；`proper-lockfile`；`atomicWriteText`。
- Produces: `indexKnowledge(root)`、`classifyDuplicate(draft,entries)`、`writeKnowledgeCandidate(input)`。

- [ ] **Step 1: 写四档去重、并发和路径负例**

```ts
it('四档去重', () => {
  expect(classifyDuplicate(freshDraft, []).action).toBe('fresh')
  expect(classifyDuplicate(exactDraft, [exactOfficial]).action).toBe('duplicate')
  expect(classifyDuplicate(similarDraft, [similarCandidate]).action).toBe('duplicate')
  expect(classifyDuplicate(borderlineDraft, [borderlineExisting]).action).toBe('review')
  expect(classifyDuplicate(decisionCoveredByOfficial, [officialDecision]).action).toBe('migrate')
})

it('锁内重扫编号，同指纹幂等，并发不撞号', async () => {
  const root = await mkdtemp(join(tmpdir(),'friction-kb-'))
  const [a,b] = await Promise.all([
    writeKnowledgeCandidate({ root, draft: draftA, review: passedReview, now }),
    writeKnowledgeCandidate({ root, draft: draftB, review: passedReview, now }),
  ])
  expect(a.id).not.toBe(b.id)
  const replay = await writeKnowledgeCandidate({ root, draft: draftA, review: passedReview, now })
  expect(replay.path).toBe(a.path)
  expect(replay.duplicate).toBe(true)
  expect((await readdir(join(root,'candidate','auto'))).filter(x => x.endsWith('.md'))).toHaveLength(2)
})
```

另测：frontmatter 11 个必填字段、`CANDIDATE/ai-assisted`、正文证据不含原始 userText；文件 mode 为 0600；候选根内符号链接指向外部时拒绝；`domain='../../x'` 拒绝；评审缺失或拒绝时目录不变。

- [ ] **Step 2: 验证失败**

Run: `npx vitest run custom/server/friction/__tests__/dedup.test.ts custom/server/friction/__tests__/knowledge-store.test.ts`

Expected: FAIL，模块不存在。

- [ ] **Step 3: 实现确定性的索引、锁和模板**

相似度只用归一化文本二元组 Dice，不新增依赖：

```ts
export function bigramDice(a: string, b: string): number {
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g,'').replace(/[^\p{L}\p{N}]/gu,'')
  const grams = (s: string) => {
    const text = norm(s)
    const out = new Set<string>()
    for (let i=0; i<text.length-1; i+=1) out.add(text.slice(i,i+2))
    return out
  }
  const left = grams(a), right = grams(b)
  if (!left.size || !right.size) return left.size === right.size ? 1 : 0
  let hit = 0
  for (const gram of left) if (right.has(gram)) hit += 1
  return 2 * hit / (left.size + right.size)
}
```

阈值固定：`>=0.92` duplicate，`>=0.70` review；命中正式决策知识且 draft 是应迁移的领域知识时返回 migrate。写锁使用 `lockfile.lock(root,{realpath:false,stale:30000,retries:{retries:5,minTimeout:50,maxTimeout:200}})`，锁内重新索引和取最大序号。模板用 YAML 双引号安全序列化，正文只含脱敏 statement、boundary、owner、证据消息引用和评审摘要。

- [ ] **Step 4: 复跑并做编号变异**

Run: `npx vitest run custom/server/friction/__tests__/dedup.test.ts custom/server/friction/__tests__/knowledge-store.test.ts`

Expected: PASS。把锁内第二次索引删除，并发测试必须 FAIL；把指纹检查删除，重放测试必须 FAIL。

- [ ] **Step 5: 提交**

```bash
git add custom/server/friction/dedup.ts custom/server/friction/knowledge-store.ts custom/server/friction/proper-lockfile.d.ts custom/server/friction/__tests__/dedup.test.ts custom/server/friction/__tests__/knowledge-store.test.ts
git commit -m "feat(friction): 知识候选去重与原子写入"
```

---

### Task 6: 追加式 Agent/技能提案与 team 正本补丁

**Files:**
- Create: `custom/server/friction/proposals.ts`
- Modify: `custom/server/harness/workbench/types.ts:425-485`
- Modify: `custom/server/harness/workbench/service.ts:166-185,295-329`
- Test: `custom/server/friction/__tests__/proposals.test.ts`
- Test: `custom/server/harness/workbench/__tests__/canonical-bindings.test.ts`

**Interfaces:**
- Consumes: Task 4 通过的 draft/review；Harness `createProposal`；`resolveManagedTarget`。
- Produces: `CanonicalBinding`、`CanonicalPatch`、`buildAppendBlock(candidate)`、`createFrictionProposal(input)`。

- [ ] **Step 1: 写追加块、目标、幂等与禁止应用测试**

```ts
it('Agent 与既有技能只追加同一块，canonical patch 是结构化 append', async () => {
  const result = await createFrictionProposal({
    candidate: agentCandidate,
    runtimeBase: '# SOUL\n既有约束\n',
    canonicalPath: 'team/profiles/worker-coder/SOUL.md',
    createProposal,
  })
  expect(result.variantContent).toContain('既有约束')
  expect(result.variantContent.indexOf('既有约束')).toBeLessThan(result.variantContent.indexOf('aistudio-friction'))
  expect(result.patch).toMatchObject({
    version: 1, operation: 'append', canonicalPath: 'team/profiles/worker-coder/SOUL.md',
    marker: `aistudio-friction:${agentCandidate.id}`,
  })
  expect(applyProposalFile).not.toHaveBeenCalled()
})
```

另测：相同 candidate.id 的 append 块不重复；runtime 目标非法拒绝；全局技能映射到多个 `team/skills/*/SKILL.md` 返回 `manual_target_required`；不存在的技能只返回 `new_skill_draft`，不得调用 `createProposal`；提案状态为 draft；`canonicalBindings` 随提案保存；任何路径都不触真实仓库。

- [ ] **Step 2: 验证失败**

Run: `npx vitest run custom/server/friction/__tests__/proposals.test.ts custom/server/harness/workbench/__tests__/canonical-bindings.test.ts`

Expected: FAIL，`proposals` 不存在且 `CreateProposalInput` 没有 `canonicalBindings`。

- [ ] **Step 3: 实现追加块与可选绑定，不改 apply**

```ts
export function buildAppendBlock(candidate: AssetCandidateDraft): string {
  const marker = `aistudio-friction:${candidate.id}`
  return [
    `<!-- ${marker}:start -->`,
    '## 会话摩擦改进（候选）',
    `适用条件：${candidate.boundary}`,
    `改进规则：${candidate.statement}`,
    `证据引用：${candidate.evidenceTurnIds.join(', ')}`,
    `<!-- ${marker}:end -->`,
  ].join('\n')
}

export function appendOnce(base: string, block: string, marker: string): string {
  return base.includes(`aistudio-friction:${marker}`) ? base : `${base.trimEnd()}\n\n${block}\n`
}
```

`CanonicalBinding` 固定为 `{runtimePath:string;canonicalPath:string;patchRef:string;baseDigest:string|null}`。`CreateProposalInput` 与 `Proposal` 增加可选 `canonicalBindings?:CanonicalBinding[]`，`createProposal` 原样保存。不得修改 `apply.ts`，不得增加自动应用分支。新技能草案包含完整 `SKILL.md` 文本、frontmatter 和触发/验证段，但 `output.kind='new_skill_draft'`。

- [ ] **Step 4: 复跑相邻工作台测试**

Run: `npx vitest run custom/server/friction/__tests__/proposals.test.ts custom/server/harness/workbench/__tests__/canonical-bindings.test.ts custom/server/harness/workbench/__tests__/workbench-http.test.ts`

Expected: PASS；既有工作台行为不变，新链从未调用 apply。

- [ ] **Step 5: 提交**

```bash
git add custom/server/friction/proposals.ts custom/server/friction/__tests__/proposals.test.ts custom/server/harness/workbench/types.ts custom/server/harness/workbench/service.ts custom/server/harness/workbench/__tests__/canonical-bindings.test.ts
git commit -m "feat(friction): Agent与技能追加式提案"
```

---

### Task 7: 分析存档、端到端编排与 Harness API

**Files:**
- Create: `custom/server/friction/analysis-store.ts`
- Create: `custom/server/friction/service.ts`
- Create: `custom/server/friction/controller.ts`
- Modify: `custom/server/harness/harness-controller.ts:55-78`
- Modify: `custom/server/AGENTS.md:21-43`
- Test: `custom/server/friction/__tests__/analysis-store.test.ts`
- Test: `custom/server/friction/__tests__/service.test.ts`
- Test: `custom/server/friction/__tests__/controller.test.ts`

**Interfaces:**
- Consumes: Tasks 1–6 全部公开接口。
- Produces: `runAnalysis(input)`、`getAnalysis(actor,id)`、`frictionRoutes`；`GET /sessions`、`POST /analyses`、`GET /analyses/:id`。

- [ ] **Step 1: 写端到端成功、重放、失败和越权测试**

```ts
it('合成纠正会话到知识候选，重放零新增', async () => {
  const first = await runAnalysis(validInput, deps)
  expect(first.status).toBe('completed')
  expect(first.outputs).toEqual([expect.objectContaining({ kind: 'knowledge', created: true })])
  const before = await readdir(knowledgeAutoDir)
  const replay = await runAnalysis(validInput, deps)
  expect(replay.analysisId).toBe(first.analysisId)
  expect(await readdir(knowledgeAutoDir)).toEqual(before)
  expect(deps.generate).toHaveBeenCalledTimes(1)
})

it('同请求并发返回 in_progress；失败可查；他人 analysisId 不可读', async () => {
  await expect(runAnalysis(runningInput,deps)).rejects.toMatchObject({ status: 409, code: 'analysis_in_progress' })
  const failed = await runAnalysis(rejectedInput,deps)
  expect(failed.status).toBe('review_rejected')
  expect(failed.outputs).toEqual([])
  await expect(getAnalysis(otherActor,failed.analysisId,deps)).rejects.toMatchObject({ status: 403 })
})
```

Controller 另测：未确认模型 400；客户端传 `baseUrl/dbFile` 400；profile 越权 403；POST 写入门失败非 2xx 且带 `analysisId`；GET 源缺席 `available:false`；响应和普通日志不含 `secret-user-text` 或 API key。

- [ ] **Step 2: 验证失败**

Run: `npx vitest run custom/server/friction/__tests__/analysis-store.test.ts custom/server/friction/__tests__/service.test.ts custom/server/friction/__tests__/controller.test.ts`

Expected: FAIL，三个模块不存在。

- [ ] **Step 3: 实现租约、失败落档和薄路由**

`analysisId` 计算必须含租户：

```ts
export function analysisKey(input: AnalysisInput): string {
  return createHash('sha256').update(JSON.stringify({
    tenantId: input.actor.id,
    source: input.source,
    profile: input.profile,
    sessions: input.sessions.map(s => [s.sessionId,s.revision]).sort(),
    generator: input.config.generator,
    reviewer: input.config.reviewer,
  })).digest('hex').slice(0,24)
}
```

存档用 `atomicWriteJson(file,data,{mode:0o600,fsync:true})`。`running` 租约 120000ms；第二个同键请求在租约内 409，过期可重跑。状态为 `running/completed/review_rejected/failed`；模型和写入异常先保存 `failed`，再抛带 analysisId 的 HTTP 错误。

编排顺序固定：归属读取 → buildTurns → 60 轮上限 → generate → E 门/推进条件 → 无候选直接完成 → 不同身份复核 → 去重 → 知识写入或 draft 提案 → 保存统计。任何截断候选只保留草案。统计分别计算 intervention 与 layer，不做交叉因果推导。Controller 把 `review_rejected` 映射为 422 并携带 analysisId；`completed` 且仅产草案仍是 200，因为请求本身成功且没有声称自动写入。

路由挂载：

```ts
router.use('/friction', frictionRoutes.routes(), frictionRoutes.allowedMethods())
```

`custom/server/AGENTS.md` 新增一行：`friction/ | 显式授权会话的对话轮摩擦分析、知识候选与Agent/技能提案；写面fail-closed，无定时扫描`。

- [ ] **Step 4: 运行新域和 Harness 契约测试**

Run: `npx vitest run custom/server/friction custom/server/harness/__tests__/harness-controller.test.ts`

Expected: PASS。把 actor 从 analysisKey 删除，跨租户隔离测试必须 FAIL；把 failed 存档删除，失败可查测试必须 FAIL。

- [ ] **Step 5: 提交**

```bash
git add custom/server/friction custom/server/harness/harness-controller.ts custom/server/AGENTS.md
git commit -m "feat(friction): 端到端分析与Harness API"
```

---

### Task 8: Eval 会话摩擦面板与中英文契约

**Files:**
- Create: `custom/client/eval/friction-api.ts`
- Create: `custom/client/eval/components/FrictionPanel.vue`
- Modify: `custom/client/eval/views/EvalView.vue:10-29,255-262,516-529`
- Modify: `custom/client/eval/i18n.ts`
- Test: `custom/client/eval/__tests__/friction-panel.test.ts`
- Test: `custom/client/eval/__tests__/friction-tab.test.ts`

**Interfaces:**
- Consumes: Task 7 REST；现有 `request`、Eval 页面和 i18n。
- Produces: `frictionApi.listSessions/analyze/getAnalysis`；`eval-tab-friction`；面板 testid 以 `eval-friction-` 开头。

- [ ] **Step 1: 写真实交互失败测试**

```ts
it('选择会话后必须确认模型，结果双轴与产物真实呈现', async () => {
  vi.mocked(frictionApi.listSessions).mockResolvedValue(sessionReport)
  vi.mocked(frictionApi.analyze).mockResolvedValue(analysisResult)
  const wrapper = mount(FrictionPanel)
  await flushPromises()
  await wrapper.find('[data-testid="eval-friction-session-s1"]').setValue(true)
  await wrapper.find('[data-testid="eval-friction-run"]').trigger('click')
  expect(frictionApi.analyze).not.toHaveBeenCalled()
  expect(wrapper.find('[data-testid="eval-friction-consent-error"]').exists()).toBe(true)
  await wrapper.find('[data-testid="eval-friction-consent"]').setValue(true)
  await wrapper.find('[data-testid="eval-friction-run"]').trigger('click')
  await flushPromises()
  expect(frictionApi.analyze).toHaveBeenCalledWith({
    source:'studio', profile:null, sessionIds:['s1'], confirmModelUse:true,
  })
  expect(wrapper.find('[data-testid="eval-friction-intervention-correction"]').text()).toContain('1')
  expect(wrapper.find('[data-testid="eval-friction-layer-context"]').text()).toContain('1')
  expect(wrapper.find('[data-testid="eval-friction-output-kb-1"]').text()).toContain('CANDIDATE')
})
```

另测：模型主机和名称在授权前可见；源缺席显示 unavailable 而非 0；`unclassified` 只计一次；评审拒绝原因可见；工作台链接为 `{name:'ia2.stage6',query:{tab:'improve',proposal:id}}`；英文 tab 和面板文案不为中文；请求失败可见且不伪造结果。

- [ ] **Step 2: 验证失败**

Run: `npx vitest run custom/client/eval/__tests__/friction-panel.test.ts custom/client/eval/__tests__/friction-tab.test.ts`

Expected: FAIL，面板与 API 模块不存在。

- [ ] **Step 3: 实现薄面板和页签**

核心模板必须包含以下可测结构，样式复用 Eval 现有 class/token：

```vue
<section class="eval-friction" data-testid="eval-friction">
  <select v-model="source" data-testid="eval-friction-source">
    <option value="studio">AIStudio</option><option value="profile">Profile</option>
  </select>
  <input v-if="source==='profile'" v-model.trim="profile" data-testid="eval-friction-profile">
  <div data-testid="eval-friction-models">{{ report.modelDisclosure.generator.model }} / {{ report.modelDisclosure.reviewer.model }}</div>
  <label v-for="s in report.rows" :key="s.sessionId">
    <input type="checkbox" :value="s.sessionId" v-model="selected" :data-testid="`eval-friction-session-${s.sessionId}`">{{ s.title || s.sessionId }}
  </label>
  <input type="checkbox" v-model="consented" data-testid="eval-friction-consent">
  <button type="button" data-testid="eval-friction-run" @click="analyze">{{ L.friction.run }}</button>
  <output data-testid="eval-friction-error">{{ error }}</output>
</section>
```

结果列表直接消费 DTO，不在客户端重新推导分类或百分比。EvalView 的 Tab 联合类型加入 `'friction'`，按钮、组件和中英 `tabs.friction` 同步添加。

- [ ] **Step 4: 运行面板、页签与相邻 Eval 测试**

Run: `npx vitest run custom/client/eval/__tests__/friction-panel.test.ts custom/client/eval/__tests__/friction-tab.test.ts custom/client/eval`

Expected: PASS。把 consent 检查删除，未确认不调用 API 的用例必须 FAIL；把英文 friction 文案删除，i18n 用例必须 FAIL。

- [ ] **Step 5: 提交**

```bash
git add custom/client/eval/friction-api.ts custom/client/eval/components/FrictionPanel.vue custom/client/eval/views/EvalView.vue custom/client/eval/i18n.ts custom/client/eval/__tests__/friction-panel.test.ts custom/client/eval/__tests__/friction-tab.test.ts
git commit -m "feat(eval): 会话摩擦分析与产物面板"
```

---

### Task 9: 回归登记、隔离实物验收与吸收收口

**Files:**
- Modify: `config/regression-matrix.json`
- Modify: `docs/superpowers/specs/2026-12-02-qianwen-friction-knowledge-evolution-design.md`
- Modify: `team/shared/research/absorption-ledger.md`
- Modify: `docs/DESIGN.md`
- Test: `scripts/__tests__/regression-matrix.test.ts`
- Temporary only: `/tmp/aistudio-friction-walkthrough-*`，不入库

**Interfaces:**
- Consumes: Tasks 1–8 全部实现。
- Produces: 可重复执行的回归轴、完整实测读数、L029 成色与默认行为回填、剩余未验证项。

- [ ] **Step 1: 先为回归轴写失败断言**

在 `scripts/__tests__/regression-matrix.test.ts` 增加断言：存在 `friction-evolution` 轴；命令为 `npx vitest run custom/server/friction custom/client/eval/__tests__/friction-panel.test.ts custom/client/eval/__tests__/friction-tab.test.ts`；`prepush` 为 `paths`；paths 包含 `custom/server/friction/**`、`custom/client/eval/**`、`custom/server/harness/workbench/**`；covers 包含新 friction 测试 glob。

Run: `npx vitest run scripts/__tests__/regression-matrix.test.ts`

Expected: 新断言 FAIL，轴尚未登记。

- [ ] **Step 2: 登记回归轴并复跑**

```json
{
  "id": "friction-evolution",
  "title": "会话摩擦到知识、Agent与技能改进",
  "scopes": ["prepush","merge","full"],
  "prepush": "paths",
  "paths": ["custom/server/friction/**","custom/client/eval/**","custom/server/harness/workbench/**"],
  "run": {
    "argv": ["npx","vitest","run","custom/server/friction","custom/client/eval/__tests__/friction-panel.test.ts","custom/client/eval/__tests__/friction-tab.test.ts"],
    "timeoutMs": 600000
  },
  "covers": ["custom/server/friction/**/*.test.ts","custom/client/eval/__tests__/friction-*.test.ts"],
  "ci": null
}
```

Run: `npx vitest run scripts/__tests__/regression-matrix.test.ts && npm run regress -- --scope prepush --axis friction-evolution`

Expected: PASS，轴被真实执行而非 discovered-but-not-run。

- [ ] **Step 3: 执行服务端、类型、构建和相邻全量验证**

```bash
npx vitest run custom/server/friction custom/client/eval custom/server/harness/workbench custom/server/incident custom/server/knowledge
npm run typecheck:harness
npm run typecheck:client:ratchet
npm run build
npm run regress -- --scope merge
```

Expected: 记录每条命令的文件数、用例数、失败与跳过。任何失败先按 main 单跑同命令区分存量红与本批回归；本批引入必须修复后从头复跑。不能因前面的命令通过而省略 merge 档。

- [ ] **Step 4: 在隔离环境做浏览器实物走查**

后端与前端使用独立临时根和合成会话，不起真实模型：

```bash
export HERMES_HOME=/tmp/aistudio-friction-walkthrough-home
export HERMES_WEB_UI_HOME=/tmp/aistudio-friction-walkthrough-webui
export FRICTION_STORE=/tmp/aistudio-friction-walkthrough-store
export GRAPH_JUDGE_BASE_URL=http://127.0.0.1:19091
export GRAPH_JUDGE_MODEL=friction-stub
export EVAL_JUDGE_BASE_URL=http://127.0.0.1:19092
export EVAL_JUDGE_MODEL=review-stub
export AISTUDIO_LOCAL_OPERATOR=walkthrough
npm run serve
npm run dev
```

用本地 stub HTTP 服务分别返回合成 GRAPH JSON 与 Eval noul 通过/拒绝。用内置浏览器热更新打开 `/app/eval`，走查必须逐项打勾：会话列表非零、模型披露先于授权、未勾选确认零请求、双轴各出现 1 条、知识候选真实存在且为 CANDIDATE、重放文件数不变、拒绝样本零新增、Agent/技能链接到改进实验页、英文无中文残留。探针零匹配判失败。截图与 stub 脚本只留 `/tmp`，不入库。

- [ ] **Step 5: 回填规格、设计正本与总账成色**

规格逐项回填 12 条实施验收标准；未达到的写具体命令和失败，不得删除。L029 按每项真实成色重计：

- 语义：只有实际写入操作文档但无机械面的项。
- 机制：有真实 API/写入/守门代码的项。
- 效力：有坏样本或变异探针证明可抓错的项。

默认行为变更只有在新链随默认产品路径可达且测试/走查证实时才写「有」；不自动扫描这一限制写清楚。P086 保持记档待定。`docs/DESIGN.md` 只写当前实际行为，若某项未接线必须同步收窄，不保留超前声明。

- [ ] **Step 6: 最终静态检查并提交**

```bash
node scripts/maintenance/gen-doc-indexes.mjs --write
npx vitest run custom/__tests__/absorption-ledger.test.ts scripts/__tests__/regression-matrix.test.ts
node scripts/governance-lint.mjs --budget
node scripts/merge-invariants.mjs --check
git diff --check
git status --short
```

只暂存本任务实际文件；若 `governance-lint` 因新增机制报警，优先删除不必要机制，不用提高预算上限掩盖。提交：

```bash
git add config/regression-matrix.json scripts/__tests__/regression-matrix.test.ts docs/superpowers/specs/2026-12-02-qianwen-friction-knowledge-evolution-design.md docs/DESIGN.md docs/manuals/aistudio-design-document-index.md team/shared/research/absorption-ledger.md
git commit -m "test(friction): 全链回归与吸收验收回填"
```

## Plan Self-Review

- **Spec coverage:** 对话轮与噪音 Task 1；租户与选中读取 Task 2；显式模型调用、严格 JSON、截断与 abort Task 3；E 门、推进重复、独立身份和 unknown Task 4；四档去重、编号、模板与原子写 Task 5；知识写入 Task 5；Agent/技能 draft、追加式正本补丁与不 apply Task 6；幂等、失败查询、API、双轴统计 Task 7；界面与中英文 Task 8；复发观察读数由 Task 7 的同指纹统计输出，真实效果仍由既有工作台探测承担；回归与走查 Task 9。
- **Deliberate exclusions:** 夜间扫描、OFFICIAL 自动晋升、自动 apply、Git 自动 PR、自动提额、原始思考链、7×24、新 Watchdog 均不进入任何任务。
- **Placeholder scan:** 没有 TBD、TODO、待补实现或省略号按钮；代码中的三点仅为 TypeScript spread syntax。最终源码扫描 `rg -n 'TODO|TBD' custom/server/friction custom/client/eval/components/FrictionPanel.vue` 必须零命中。
- **Type consistency:** `SourceMessage`、`ConversationTurn`、`AssetCandidateDraft`、`CanonicalBinding`、`analysisId`、`frictionRoutes` 在生产和消费任务间名称一致；GRAPH 为生成端，Eval SystemOne 为复核端。
- **Scope:** 九个任务属于同一条用户操作链，每个任务都有独立可拒绝的交付物；没有拆分出无关重构。
