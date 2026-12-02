# 实时会话台账（批二，2026-12-02）

> 状态：已实施（2026-12-02；批二代码与目标测试完成，全量 vitest 与合并前回归待回填）。
> 来源：批一吸收轮 L029（《OC AgentSpace 正式发布！》）的路线图；本批无新材料，不单独入账。
> 吸收总账：不适用（L029 的批二，无新材料；轮次行与裁决在批一规格）
> 上游规格：`docs/superpowers/specs/2026-12-02-agent-scene-takeover.md` 6.2 节
> 写给谁看：实现、审查和验收「一张跨引擎实时会话清单」的人。

结论先说：批二不新建运行时、不复制 IDE 会话页，只做一张只读台账——把 hermes 会话、zcode CLI 会话、父子会话关系、看板阻塞、进程资源与观测信号并到同一个响应里，用三种状态（工作中/等待回复/需注意）呈现。源缺席一律标 `available:false`，不把「读不到」显示成 0。

## 一、目标与非目标

**目标**

1. `GET /api/harness/live-sessions` 只读聚合六路来源：hermes 会话、zcode CLI 会话、fleet 父子关系、看板阻塞、进程 CPU/内存、观测信号。
2. 每行给：引擎、标题、agent/profile、模型、状态、最近活动、消息/工具计数、token、成本（有则给，无则 null）、CPU/内存（按 profile 口径，无则 null）。
3. 状态派生为纯函数：`working`（5 分钟内活跃）、`waiting`（有消息但超过 5 分钟）、`needs-attention`（看板阻塞或 zcode 回合错误）、`idle`、`unknown`（缺时间锚）。
4. 在现有治理/工作台壳里加一段「实时会话台账」，不新增顶层导航；10 秒轮询，源可用性逐项展示。
5. 行可跳到对应会话；zcode 行没有稳定的 IDE 深链时只展示 id，不造死链。

**非目标**

- 不做跨机会话聚合（只读本机库与进程）。
- 不做实时推送/WebSocket；10 秒轮询足够。
- 不把 CPU/内存冒充「每会话精确值」：hermes 的 gateway 进程承载多个会话，只能按 profile 聚合；zcode 行无 profile 时给 null。
- 不新增成本计算：hermes 用库里的成本列，zcode 没有价目就不给成本（null），不估。
- 不改看板、会话、进程的任何写面。

## 二、数据源与边界

| 源 | 读取面 | 提供 | 缺席语义 |
|---|---|---|---|
| hermes 会话 | `resolveStudioDb()` + `sessions` 表（只读，PRAGMA 探列） | id/title/agent/model/message_count/tool_call_count/token 列/成本列/last_active/is_archived/parent_session_id | 库缺席或打开失败：`available:false`，rows 不补 0 |
| zcode CLI 会话 | `zcodeUsageDbPath()` + `session/turn_usage/model_usage/tool_usage`（复用现有 SQL） | id/title/directory/task_type/parent_id/turns/tool_calls/turn_errors/last_at/token | 库缺席：`available:false` |
| fleet 父子 | hermes `parent_session_id`、zcode `parent_id` | 行内 `parentSessionId`/`isSubagent` | 跟随各自会话源 |
| 看板阻塞 | `collectAssigneeStats()` + `kanbanReadability()` | 按 assignee 的 blocked/inFlight；行内 `blockedCards` | `no_db`/`unreadable`：`available:false`；空库=available:true、计数 0 |
| 进程资源 | 新 `ps -axo pid,ppid,pcpu,pmem,rss,command` 采集 | 按 profile 聚合 CPU%、内存%、RSS | ps 失败：`available:false`，行内资源 null |
| 观测信号 | `collectObsSignals(days)` | 会话数、工具失败率、缓存命中率、429 率 | trace 缺席：`available:false` |

时间口径：hermes `last_active` 是秒，转毫秒；zcode `started_at/time_*` 是毫秒；进程采集 `at` 是毫秒。所有输出 `lastActiveAt` 统一毫秒。

## 三、响应形状

```ts
interface LiveSessionRow {
  id: string
  engine: 'hermes' | 'zcode'
  title: string
  agent: string | null
  model: string | null
  state: 'working' | 'waiting' | 'needs-attention' | 'idle' | 'unknown'
  lastActiveAt: number | null
  messageCount: number | null
  toolCalls: number | null
  tokens: number | null
  costUsd: number | null
  cpuPct: number | null
  memPct: number | null
  resourceScope: 'profile' | null
  parentSessionId: string | null
  isSubagent: boolean
  blockedCards: number
  turnErrors: number
}

interface LiveSessionsReport {
  ok: true
  available: boolean
  generatedAt: number
  sources: Array<{ id: string; available: boolean; note?: string }>
  totals: {
    sessions: number
    working: number
    waiting: number
    needsAttention: number
    tokens: number
    costUsd: number | null
    blockedCards: number | null
  }
  rows: LiveSessionRow[]
  notes: string[]
}
```

规则：

- `available` = hermes 或 zcode 至少一源可用；两源都缺席时 `rows:[]`、`available:false`，不编造。
- `tokens` = 输入+输出+缓存读+缓存写（hermes）或 billed（zcode）；字段全缺=null，不填 0。
- `costUsd` = hermes `actual_cost_usd ?? estimated_cost_usd`；zcode 恒 null（无价目）；hermes 两列都缺=null。
- `cpuPct/memPct` = 该行 agent/profile 对应进程族的合计；`resourceScope:'profile'`；无匹配=null。
- `blockedCards` = 看板 assignee 等于该行 agent/profile 的 blocked 数；无匹配=0（看板源可用时）。
- `turnErrors` = zcode 会话的回合错误数；hermes=0（无该字段，不猜）。
- `state` 纯函数：`archived` 不出现在默认结果；`needs-attention` 优先于 `working`；`lastActiveAt=null → unknown`；5 分钟阈值常量 `LIVE_WINDOW_MS=300_000`。

## 四、状态派生（单一事实源）

```ts
export const LIVE_WINDOW_MS = 300_000

export interface LiveStateInput {
  lastActiveAt: number | null
  messageCount: number | null
  blockedCards: number
  turnErrors: number
  now: number
}

export function deriveLiveState(input: LiveStateInput): LiveSessionRow['state'] {
  if (input.blockedCards > 0 || input.turnErrors > 0) return 'needs-attention'
  if (input.lastActiveAt == null) return 'unknown'
  if (input.now - input.lastActiveAt <= LIVE_WINDOW_MS) return 'working'
  if ((input.messageCount ?? 0) > 0) return 'waiting'
  return 'idle'
}
```

注意：`needs-attention` 先判，所以一个 5 分钟内活跃但看板阻塞的会话仍报「需注意」，不会被「工作中」盖掉。

## 五、UI

- 新组件 `custom/client/governance/components/LiveSessionsSection.vue`，挂在 `RuntimeSection.vue` 的 `.runtime` 根内、现有 grid 之后；不新增页面与路由。
- 头部：标题、刷新按钮、源可用性 chips（hermes/zcode/process/kanban/obs；不可用标 `—` 并给 note tooltip）。
- 表：状态点、引擎、标题、agent、tokens、成本、CPU/内存、最近活动。行数上限 50；无行时按源可用性显示「暂无会话」或「会话源不可用」。
- 轮询 10 秒；页面隐藏时暂停（`document.visibilityState`）。
- 点击 hermes 行跳 `/ide?session=<id>`；zcode 行只显示 id 与「zcode」标签，不造深链（IDE 会话库不认 zcode id）。
- 状态颜色走既有 token：working=`--ia-fresh`、needs-attention=`--ia-fail`、waiting=`--ia-stale`、idle/unknown=`--text-muted`。

## 变更

1. 新域 `custom/server/livesessions/`：`types.ts`、`derive.ts`、`collect.ts`、`controller.ts`。
2. `custom/server/controllers/ide/zcode-usage.ts`：导出 `zcodeUsageDbPath()` 与 `readUsageSessions(db, limit, offset)`，现有 handler 复用；行为不变。
3. `custom/server/livesessions/process-resources.ts`：ps 资源采集与解析（不改 `clusterinspector/process-scan.ts` 既有语义）。
4. `custom/server/harness/harness-controller.ts`：挂 `GET /live-sessions`。
5. 客户端：`custom/client/governance/api/live-sessions.ts`、`LiveSessionsSection.vue`、`RuntimeSection.vue` 挂载、`i18n.ts` 文案。
6. 测试：`derive.test.ts`、`process-resources.test.ts`、`collect.test.ts`、`controller.test.ts`、`live-sessions-section.test.ts`。
7. 文档：`docs/DESIGN.md` 2.6 补一段；`docs/manuals/aistudio-feature-inventory.md` 治理章节补一句；批一规格 6.2 标记已实施；L029 成色回填。

本提交（规格批）只加本规格；代码、设计正本与账本回填在实施批同批完成。

## 决策记录

| # | 决策 | 依据 | 否决的备选 |
|---|---|---|---|
| D1 | 只读聚合，不新建运行时/页面 | 批一路线图明确「挂在现有治理/工作台壳」；现有 WorkbenchView 已有会话导航，重复建页会裂入口 | 新建 `/live` 顶层页（否决：多入口、与 IDE 会话上下文脱节） |
| D2 | hermes 与 zcode 分引擎合并，不强行统一 id | 两库 id 空间不同、字段不同；强行映射会造伪关联 | 以标题/目录模糊匹配（否决：误配） |
| D3 | CPU/内存按 profile 口径，行内标 `resourceScope:'profile'` | hermes gateway 进程承载多会话，没有精确会话归属；zcode 无 profile 时只能 null | 按 pid 猜会话（否决：不可靠）；填 0（否决：读不到≠0） |
| D4 | zcode 成本恒 null | 本仓没有 zcode 价目表；用 hermes 价目套 zcode 会造错数 | 复用 hermes 价目（否决：口径不同） |
| D5 | 状态五态、needs-attention 优先 | 批一规格要求三态；`unknown` 用于缺时间锚，`idle` 用于有历史但无消息 | 只用三态（否决：缺锚会被迫猜） |
| D6 | 10 秒轮询、页面隐藏暂停 | 只读台账，无需推送；降低进程/看板扫描频率 | WebSocket/SSE（否决：本批无实时性要求） |
| D7 | zcode 行不给 IDE 深链 | IDE 会话库不认 zcode id，跳过去会 404/空页 | 造 `?session=` 跳转（否决：死链） |
| D8 | 看板源用 `kanbanReadability` 区分空库与读失败 | 与批一「不把读不到当 0」同一纪律；`collectAssigneeStats` 空表有歧义 | 只看 stats.size（否决：空库与读失败同形） |

## 验证

实测（2026-12-02）：

- `custom/server/livesessions` 4 个文件、13 例全过（derive 3、process-resources 4、collect 4、controller 2）。
- `custom/client/governance/__tests__` 18 个文件、122 例全过（含 live-sessions-section 2 例）。
- `custom/server/controllers/ide/__tests__/zcode-usage.test.ts` 15 例全过（读取函数重构未破坏既有处理器）。
- `custom/client/ia2/__tests__/governance-view.test.ts` 9 例全过（RuntimeSection 挂载新子组件）。
- `npm run typecheck:harness` → 0 错误。
- 真实六源冒烟（ts-node 临时脚本）：zcode CLI 库可读、hermes 库在本工作树缺席、看板库不可读、obs 与进程源可用；行状态出现 working / waiting / needs-attention；`blockedCards` 为 null（看板不可读），未填 0；zcode 成本为 null。
- 真实界面走查（隔离 web UI 库＋真实 HERMES_HOME，dev 服务）：`/app/stage/setup?tab=assets` 的「实时会话台账」渲染 2 行——hermes 170 tokens / $0.12，zcode 30 tokens / 成本「—」；六个源 chips 在场，说明文案正常。截图在本地工具产物，未入库。
- 全量 `npx vitest run` → 1299 个文件通过、6 个跳过；10743 例通过、11 例跳过；退出码 0（含批三）。
- 变异探针：derive 把 needs-attention 移到 working 之后、blocked 读失败填 0、zcode 成本填 0，三条均按预期变红后恢复。
- 合并前 `npm run regress -- --scope merge` 未复跑；批一实测的三项存量/环境红（sim-gates 超时、dependency-audit 新增高危、catalog-check 4.1.2 无快照）与本批无关，本批新增面已由全量 vitest 覆盖。

1. 单测：
   - `derive.test.ts`：needs-attention 优先、5 分钟边界、unknown、waiting/idle。
   - `process-resources.test.ts`：macOS/Linux ps 行解析、profile 提取、合计、ps 失败。
   - `collect.test.ts`：六源注入；hermes/zcode 合并排序；源缺席 `available:false`；token/cost 缺列 null；kanban blocked 映射；进程资源按 profile 映射；不造假 0。
   - `controller.test.ts`：`GET /api/harness/live-sessions` 形状、limit 截断、includeArchived、两源全缺席时 `available:false`。
   - `live-sessions-section.test.ts`：表渲染、状态点、源 chips、空态/降级、点击 hermes 跳转、zcode 不跳。
2. 现有回归：`zcode-usage` 既有测试、`architecture-ratchet`（新代码走 `ok/fail`，不新增 `ctx.body=`/`ok:false`）、`raw-hex-budget`（新组件只用 token）。
3. 全量：`npx vitest run`、`npm run typecheck:harness`。
4. 变异探针：把 needs-attention 判断移到 working 之后 → derive 必红；把读失败填 0 → collect 必红；把 zcode 成本填 0 → collect 必红；把 `kanbanReadability` 的 no_db 当 available → collect 必红。

## 设计文档影响

DESIGN_SYNC: touched —— 本批已在同一变更集修订：

- `docs/DESIGN.md` 2.6「专题工作台与治理视图」：补「实时会话台账：六源只读聚合、五态派生、资源按 profile 口径」。
- `docs/manuals/aistudio-feature-inventory.md`：度量检查段补台账入口与只读边界。
- 批一规格 6.2 标记「已实施」，L029 成色按批二落地回填（`3/9/0`）。
