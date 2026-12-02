# 实时会话台账（批二）实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 提供一个只读的跨引擎实时会话台账：hermes/zcode 会话、父子关系、看板阻塞、进程资源、观测信号在同一响应与同一张表里；状态五态派生，缺席不造数。

**Architecture:** 新域 `custom/server/livesessions/` 做纯聚合；hermes 走 `resolveStudioDb()`，zcode 复用 `zcode-usage` 的 SQL，进程资源用独立 `ps` 采集，看板用 `collectAssigneeStats` + `kanbanReadability`，观测用 `collectObsSignals`。路由挂在 `/api/harness/live-sessions`；前端在 `RuntimeSection` 内加一段表，不新增页面。

**Tech Stack:** Node >= 23、TypeScript、Koa、`node:sqlite`、Vue 3、Vitest。

## Global Constraints

- 工作树 `/Users/cuishi/lab/AIStudio/.claude/worktrees/agent-scene-1202`，分支 `feat/agent-scene-takeover`（批二叠在批一之上）。
- 只读：不写任何库/账本/进程；进程采集只跑 `ps`。
- fail-soft：源缺席 `available:false`，字段缺 `null`；不把读不到填 0。
- 新代码走 `ok()/fail()`，不新增 `ctx.body=` 与 `ok:false` 字面量（K19 棘轮）；新组件只用 CSS token，不新增裸 hex。
- 吸收总账：本批无新材料，抬头 `不适用（L029 的批二）`；L029 成色在实施批回填。
- 每个任务先写失败测试，再实现，再跑目标测试；提交用 Conventional Commits。

---

### Task 1: zcode 会话读取函数与进程资源采集

**Files:**
- Modify: `custom/server/controllers/ide/zcode-usage.ts`
- Create: `custom/server/livesessions/process-resources.ts`
- Test: `custom/server/livesessions/__tests__/process-resources.test.ts`

**Interfaces:**
- Produces: `zcodeUsageDbPath(): string`、`readUsageSessions(db: SqliteDb, limit: number, offset: number): UsageSessionRow[]`；`ProcessResource`、`collectProcessResources(deps?): Promise<ProcessResourceFace>`、`aggregateByProfile(procs): Map<string, {cpuPct:number;memPct:number;rssKb:number}>`。

- [ ] **Step 1: 写失败测试**

```ts
// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
import { aggregateByProfile, collectProcessResources, parsePsResourceLines } from '../process-resources'

describe('parsePsResourceLines', () => {
  it('解析 pid/ppid/cpu/mem/rss/command，提取 profile', () => {
    const out = parsePsResourceLines([
      '  101   1  1.5  2.0  40960 /usr/bin/python3 -m hermes -p writer gateway run',
      '  102 101  0.5  1.0  20480 hermes chat --profile writer',
      '  103   1 12.0  3.0 102400 node /lab/AIStudio/vendor/hermes-studio/server.js',
      'bad line',
    ].join('\n'))
    expect(out).toHaveLength(3)
    expect(out[0]).toMatchObject({ pid: 101, ppid: 1, cpuPct: 1.5, memPct: 2, rssKb: 40960, profile: 'writer' })
    expect(out[1]).toMatchObject({ pid: 102, profile: 'writer' })
    expect(out[2]).toMatchObject({ pid: 103, profile: null })
  })
})

describe('aggregateByProfile', () => {
  it('按 profile 合计；无 profile 的进程不计入', () => {
    const map = aggregateByProfile([
      { pid: 1, ppid: 0, cpuPct: 1, memPct: 2, rssKb: 100, command: 'hermes -p a', profile: 'a' },
      { pid: 2, ppid: 1, cpuPct: 3, memPct: 4, rssKb: 200, command: 'hermes -p a', profile: 'a' },
      { pid: 3, ppid: 0, cpuPct: 9, memPct: 9, rssKb: 900, command: 'node x', profile: null },
    ])
    expect(map.get('a')).toEqual({ cpuPct: 4, memPct: 6, rssKb: 300 })
    expect(map.has('')).toBe(false)
  })
})

describe('collectProcessResources', () => {
  it('ps 失败 → ok:false，不抛', async () => {
    const face = await collectProcessResources({ execImpl: vi.fn(async () => { throw new Error('ps missing') }) })
    expect(face.ok).toBe(false)
    expect(face.procs).toEqual([])
    expect(face.error).toContain('ps missing')
  })

  it('ps 成功 → ok:true + procs', async () => {
    const face = await collectProcessResources({
      execImpl: vi.fn(async () => ({ stdout: '  101   1  1.5  2.0  40960 hermes -p a chat\n' })),
    })
    expect(face.ok).toBe(true)
    expect(face.procs).toHaveLength(1)
    expect(face.procs[0].profile).toBe('a')
  })
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run custom/server/livesessions/__tests__/process-resources.test.ts`
Expected: FAIL，模块不存在。

- [ ] **Step 3: 实现 process-resources.ts**

```ts
// custom/server/livesessions/process-resources.ts
// 进程资源采集：只读 ps，按 profile 聚合 CPU/内存；不杀不写。
import { execFile } from 'node:child_process'

export interface ProcessResource {
  pid: number
  ppid: number
  cpuPct: number
  memPct: number
  rssKb: number
  command: string
  profile: string | null
}

export interface ProcessResourceFace {
  ok: boolean
  at: number
  procs: ProcessResource[]
  error?: string
}

export interface ProcessResourceDeps {
  execImpl?: (cmd: string, args: string[]) => Promise<{ stdout: string }>
  now?: () => number
}

function profileOf(command: string): string | null {
  const m = command.match(/(?:^|\s)-p(?:\s+|=)([^\s]+)/) ?? command.match(/(?:^|\s)--profile(?:\s+|=)([^\s]+)/)
  return m ? m[1] : null
}

export function parsePsResourceLines(stdout: string): ProcessResource[] {
  const out: ProcessResource[] = []
  for (const line of stdout.split('\n')) {
    const m = line.trim().match(/^(\d+)\s+(\d+)\s+([\d.]+)\s+([\d.]+)\s+(\d+)\s+(.+)$/)
    if (!m) continue
    out.push({
      pid: Number(m[1]), ppid: Number(m[2]),
      cpuPct: Number(m[3]) || 0, memPct: Number(m[4]) || 0, rssKb: Number(m[5]) || 0,
      command: m[6].slice(0, 300), profile: profileOf(m[6]),
    })
  }
  return out
}

export function aggregateByProfile(procs: ProcessResource[]): Map<string, { cpuPct: number; memPct: number; rssKb: number }> {
  const map = new Map<string, { cpuPct: number; memPct: number; rssKb: number }>()
  for (const p of procs) {
    if (!p.profile) continue
    const cur = map.get(p.profile) ?? { cpuPct: 0, memPct: 0, rssKb: 0 }
    cur.cpuPct += p.cpuPct
    cur.memPct += p.memPct
    cur.rssKb += p.rssKb
    map.set(p.profile, cur)
  }
  return map
}

export async function collectProcessResources(deps: ProcessResourceDeps = {}): Promise<ProcessResourceFace> {
  const now = deps.now ?? (() => Date.now())
  const face: ProcessResourceFace = { ok: true, at: now(), procs: [] }
  const exec = deps.execImpl ?? ((cmd, args) => new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: 5_000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout) => {
      if (err) reject(err)
      else resolve({ stdout: String(stdout ?? '') })
    })
  }))
  try {
    const { stdout } = await exec('ps', ['-axo', 'pid,ppid,pcpu,pmem,rss,command'])
    face.procs = parsePsResourceLines(stdout)
  } catch (e) {
    face.ok = false
    face.error = (e as Error).message.slice(0, 120)
  }
  return face
}
```

- [ ] **Step 4: 导出 zcode 读取函数**

在 `custom/server/controllers/ide/zcode-usage.ts`：

```ts
export function zcodeUsageDbPath(): string {
  return defaultDbPath()
}

/** DB 句柄层：会话聚合查询（handler 与 livesessions 共用）。 */
export function readUsageSessions(db: SqliteDb, limit: number, offset: number): UsageSessionRow[] {
  const rows = db.prepare(
    `select s.id, s.title, s.directory, s.task_type, s.parent_id, s.time_created, s.time_updated,
            tu.turns, tu.turn_errors, tu.first_at, tu.last_at,
            coalesce(mu.calls, 0) model_calls,
            coalesce(tu.input_tokens, 0) input_tokens, coalesce(tu.output_tokens, 0) output_tokens,
            coalesce(tu.reasoning_tokens, 0) reasoning_tokens,
            coalesce(tu.cache_creation_input_tokens, 0) cache_creation_input_tokens,
            coalesce(tu.cache_read_input_tokens, 0) cache_read_input_tokens,
            coalesce(tools.n, 0) tool_calls
     from (
       select session_id, count(*) turns,
              sum(case when status='error' then 1 else 0 end) turn_errors,
              min(started_at) first_at, max(started_at) last_at,
              sum(input_tokens) input_tokens, sum(output_tokens) output_tokens,
              sum(reasoning_tokens) reasoning_tokens,
              sum(cache_creation_input_tokens) cache_creation_input_tokens,
              sum(cache_read_input_tokens) cache_read_input_tokens
       from turn_usage group by session_id
     ) tu
     join session s on s.id = tu.session_id
     left join (select session_id, count(*) calls from model_usage group by session_id) mu on mu.session_id = tu.session_id
     left join (select session_id, count(*) n from tool_usage group by session_id) tools on tools.session_id = tu.session_id
     order by tu.last_at desc limit ? offset ?`,
  ).all(limit, offset) as Array<Record<string, unknown>>
  return rows.map(r => {
    const t = shapeTokenSums(r)
    return {
      id: str(r.id),
      title: str(r.title).trim() || '（未命名会话）',
      directory: str(r.directory),
      taskType: str(r.task_type),
      parentId: r.parent_id == null ? null : str(r.parent_id),
      isSubagent: str(r.id).startsWith('sess_subagent'),
      timeCreated: num(r.time_created),
      timeUpdated: num(r.time_updated),
      turns: num(r.turns),
      modelCalls: num(r.model_calls),
      toolCalls: num(r.tool_calls),
      turnErrors: num(r.turn_errors),
      firstAt: optNum(r.first_at),
      lastAt: optNum(r.last_at),
      ...withBilled(t),
    }
  })
}
```

把 `handleUsageSessions` 的查询体替换为 `const sessions = readUsageSessions(db, limit, offset); return { sessions }`，其他不变。

- [ ] **Step 5: 跑测试与既有 zcode 测试**

Run: `npx vitest run custom/server/livesessions/__tests__/process-resources.test.ts custom/server/controllers/ide/__tests__/zcode-usage.test.ts`
Expected: PASS。

- [ ] **Step 6: 提交**

```bash
git add custom/server/controllers/ide/zcode-usage.ts custom/server/livesessions/process-resources.ts custom/server/livesessions/__tests__/process-resources.test.ts
git commit -m "feat(live-sessions): zcode 会话读取与进程资源采集"
```

---

### Task 2: 类型、状态派生与六源聚合

**Files:**
- Create: `custom/server/livesessions/types.ts`
- Create: `custom/server/livesessions/derive.ts`
- Create: `custom/server/livesessions/collect.ts`
- Test: `custom/server/livesessions/__tests__/derive.test.ts`
- Test: `custom/server/livesessions/__tests__/collect.test.ts`

**Interfaces:**
- `LiveSessionRow`、`LiveSessionsReport`、`LiveSourceStatus`（见规格三）。
- `deriveLiveState(input): LiveSessionRow['state']`。
- `collectLiveSessions(deps?): Promise<LiveSessionsReport>`；deps 注入六源读取器，默认实现读真实库/进程。

- [ ] **Step 1: 写 derive 测试**

```ts
// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { deriveLiveState, LIVE_WINDOW_MS } from '../derive'

const base = { lastActiveAt: 1_000, messageCount: 2, blockedCards: 0, turnErrors: 0, now: 1_000 + LIVE_WINDOW_MS }

describe('deriveLiveState', () => {
  it('needs-attention 优先于 working', () => {
    expect(deriveLiveState({ ...base, blockedCards: 1 })).toBe('needs-attention')
    expect(deriveLiveState({ ...base, turnErrors: 1 })).toBe('needs-attention')
  })
  it('5 分钟边界内 working，外 waiting；有历史无消息 idle', () => {
    expect(deriveLiveState({ ...base, lastActiveAt: base.now - LIVE_WINDOW_MS })).toBe('working')
    expect(deriveLiveState({ ...base, lastActiveAt: base.now - LIVE_WINDOW_MS - 1 })).toBe('waiting')
    expect(deriveLiveState({ ...base, lastActiveAt: 1, messageCount: 0 })).toBe('idle')
  })
  it('缺时间锚 unknown', () => {
    expect(deriveLiveState({ ...base, lastActiveAt: null })).toBe('unknown')
  })
})
```

- [ ] **Step 2: 写 collect 测试（注入六源）**

```ts
// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
import { collectLiveSessions } from '../collect'

const now = 1_000_000
const deps = {
  now: () => now,
  hermes: vi.fn(async () => ({
    available: true,
    rows: [
      { id: 'h1', title: 'Hermes A', agent: 'writer', model: 'm1', messageCount: 3, toolCalls: 2, tokens: 100, costUsd: 0.5, lastActiveAt: now - 1000, isArchived: false, parentSessionId: null, isSubagent: false },
      { id: 'h2', title: 'Hermes B', agent: 'writer', model: 'm1', messageCount: 1, toolCalls: 0, tokens: null, costUsd: null, lastActiveAt: now - 10_000_000, isArchived: false, parentSessionId: 'h1', isSubagent: true },
    ],
  })),
  zcode: vi.fn(async () => ({
    available: true,
    rows: [
      { id: 'z1', title: 'Zcode A', agent: null, model: null, messageCount: 4, toolCalls: 3, tokens: 200, costUsd: null, lastActiveAt: now - 500, isArchived: false, parentSessionId: null, isSubagent: false, turnErrors: 0 },
    ],
  })),
  process: vi.fn(async () => ({ available: true, byProfile: new Map([['writer', { cpuPct: 4, memPct: 6, rssKb: 300 }]]) })),
  kanban: vi.fn(async () => ({ available: true, byAssignee: new Map([['writer', { blocked: 2, inFlight: 1 }]]) })),
  obs: vi.fn(async () => ({ available: true, sessions: 3, toolFailureRate: 0.1, cacheHitRate: 0.5, rateLimit429Rate: 0 })),
}

describe('collectLiveSessions', () => {
  it('合并两引擎、排序、按 profile 贴资源与阻塞、needs-attention 优先', async () => {
    const r = await collectLiveSessions(deps as never)
    expect(r.available).toBe(true)
    expect(r.rows.map(x => x.id)).toEqual(['z1', 'h1', 'h2'])
    const h1 = r.rows.find(x => x.id === 'h1')!
    expect(h1.state).toBe('needs-attention')
    expect(h1.cpuPct).toBe(4)
    expect(h1.resourceScope).toBe('profile')
    expect(h1.blockedCards).toBe(2)
    const z1 = r.rows.find(x => x.id === 'z1')!
    expect(z1.costUsd).toBeNull()
    expect(z1.cpuPct).toBeNull()
  })

  it('两源都缺席 → available:false、rows 空、源状态如实', async () => {
    const r = await collectLiveSessions({
      ...deps,
      hermes: vi.fn(async () => ({ available: false, rows: [], note: 'no db' })),
      zcode: vi.fn(async () => ({ available: false, rows: [], note: 'no db' })),
    } as never)
    expect(r.available).toBe(false)
    expect(r.rows).toEqual([])
    expect(r.sources.find(s => s.id === 'hermes')).toMatchObject({ available: false, note: 'no db' })
  })
})
```

- [ ] **Step 3: 跑测试确认失败**

Run: `npx vitest run custom/server/livesessions/__tests__/derive.test.ts custom/server/livesessions/__tests__/collect.test.ts`
Expected: FAIL。

- [ ] **Step 4: 实现 types.ts / derive.ts / collect.ts**

`types.ts`：按规格三定义 `LiveSessionRow`、`LiveSessionsReport`、`LiveSourceStatus`。

`derive.ts`：按规格四实现。

`collect.ts` 核心：

```ts
export interface HermesSourceRow { id: string; title: string; agent: string|null; model: string|null; messageCount: number|null; toolCalls: number|null; tokens: number|null; costUsd: number|null; lastActiveAt: number|null; isArchived: boolean; parentSessionId: string|null; isSubagent: boolean }
export interface ZcodeSourceRow extends HermesSourceRow { turnErrors: number }
export interface LiveDeps {
  now?: () => number
  hermes?: () => Promise<{ available: boolean; rows: HermesSourceRow[]; note?: string }>
  zcode?: () => Promise<{ available: boolean; rows: ZcodeSourceRow[]; note?: string }>
  process?: () => Promise<{ available: boolean; byProfile: Map<string, {cpuPct:number;memPct:number;rssKb:number}>; note?: string }>
  kanban?: () => Promise<{ available: boolean; byAssignee: Map<string, {blocked:number;inFlight:number}>; note?: string }>
  obs?: () => Promise<{ available: boolean; sessions: number|null; toolFailureRate: number|null; cacheHitRate: number|null; rateLimit429Rate: number|null; note?: string }>
}
```

默认实现：
- `hermes`: `resolveStudioDb()` + `openReadonly`; `PRAGMA table_info(sessions)`; build select of available columns; query `WHERE is_archived=0` unless includeArchived; map seconds→ms; tokens sum; cost; parent.
- `zcode`: `zcodeUsageDbPath()` + `openReadonly`; `readUsageSessions(db, limit, 0)`; map `lastAt`; tokens `billedTokens`; cost null; turnErrors.
- `process`: `collectProcessResources()` + `aggregateByProfile`.
- `kanban`: `kanbanReadability()`; if readable, `collectAssigneeStats()` → map blocked/inFlight.
- `obs`: `collectObsSignals(days)` → report.totals.

`collectLiveSessions` merges, filters archived, sorts by lastActive desc (null last), limits, computes state/resources/blocked, totals. `includeArchived`/`limit` options.

- [ ] **Step 5: 跑测试**

Run: `npx vitest run custom/server/livesessions/__tests__/derive.test.ts custom/server/livesessions/__tests__/collect.test.ts`
Expected: PASS。

- [ ] **Step 6: 提交**

```bash
git add custom/server/livesessions/types.ts custom/server/livesessions/derive.ts custom/server/livesessions/collect.ts custom/server/livesessions/__tests__/derive.test.ts custom/server/livesessions/__tests__/collect.test.ts
git commit -m "feat(live-sessions): 六源聚合与五态派生"
```

---

### Task 3: REST 端点

**Files:**
- Create: `custom/server/livesessions/controller.ts`
- Modify: `custom/server/harness/harness-controller.ts`
- Test: `custom/server/livesessions/__tests__/controller.test.ts`

**Interfaces:**
- `liveSessionsRoutes` 或直接在 harness-controller 注册 `GET /live-sessions`。
- Query: `limit`（默认 50，最大 100）、`includeArchived=1`、`days`（obs 窗口，默认 1，最大 30）。

- [ ] **Step 1: 写测试**

```ts
// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
import { collectLiveSessions } from '../collect'

// 直接测 collect 的 limit/includeArchived 参数（路由薄壳同源）
it('limit 截断与 includeArchived', async () => {
  const r = await collectLiveSessions({ /* 注入三行，其中一行 archived */ } as never, { limit: 1, includeArchived: true })
  expect(r.rows).toHaveLength(1)
})
```

（若路由壳需要单测，用 `harnessRoutes` 的 FakeCtx 调 `/live-sessions`，mock `collectLiveSessions`。）

- [ ] **Step 2: 实现 controller/routes**

`controller.ts`：

```ts
export async function handleLiveSessions(ctx: Context, deps: LiveDeps = {}): Promise<void> {
  const limit = Math.min(100, Math.max(1, Number((ctx.query as any)?.limit) || 50))
  const includeArchived = String((ctx.query as any)?.includeArchived ?? '') === '1'
  const days = Math.min(30, Math.max(1, Number((ctx.query as any)?.days) || 1))
  try {
    const report = await collectLiveSessions(deps, { limit, includeArchived, days })
    ok(ctx, report as unknown as Record<string, unknown>)
  } catch (e) {
    fail(ctx, 500, e instanceof Error ? e.message : String(e))
  }
}
```

在 `harness-controller.ts` 加：

```ts
router.get('/live-sessions', async (ctx) => { await handleLiveSessions(ctx) })
```

- [ ] **Step 3: 跑测试与路由冒烟**

Run: `npx vitest run custom/server/livesessions/__tests__/controller.test.ts custom/server/harness/__tests__/harness-controller.test.ts`
Expected: PASS。

- [ ] **Step 4: 提交**

```bash
git add custom/server/livesessions/controller.ts custom/server/harness/harness-controller.ts custom/server/livesessions/__tests__/controller.test.ts
git commit -m "feat(live-sessions): REST 端点"
```

---

### Task 4: 客户端 API、台账组件与挂载

**Files:**
- Create: `custom/client/governance/api/live-sessions.ts`
- Create: `custom/client/governance/components/LiveSessionsSection.vue`
- Modify: `custom/client/governance/components/RuntimeSection.vue`
- Modify: `custom/client/governance/i18n.ts`
- Test: `custom/client/governance/__tests__/live-sessions-section.test.ts`

- [ ] **Step 1: 写组件测试**

```ts
// @vitest-environment jsdom
import { mount, flushPromises } from '@vue/test-utils'
import { describe, it, expect, vi, beforeEach } from 'vitest'

const api = vi.hoisted(() => ({
  fetchLiveSessions: vi.fn(async () => ({
    ok: true, available: true, generatedAt: 1,
    sources: [
      { id: 'hermes', available: true }, { id: 'zcode', available: false, note: 'no db' },
      { id: 'process', available: true }, { id: 'kanban', available: true }, { id: 'obs', available: true },
    ],
    totals: { sessions: 2, working: 1, waiting: 1, needsAttention: 0, tokens: 300, costUsd: 0.5, blockedCards: 0 },
    rows: [
      { id: 'h1', engine: 'hermes', title: 'Hermes A', agent: 'writer', model: 'm1', state: 'working', lastActiveAt: 1, messageCount: 2, toolCalls: 1, tokens: 100, costUsd: 0.5, cpuPct: 4, memPct: 6, resourceScope: 'profile', parentSessionId: null, isSubagent: false, blockedCards: 0, turnErrors: 0 },
      { id: 'z1', engine: 'zcode', title: 'Zcode A', agent: null, model: null, state: 'waiting', lastActiveAt: 2, messageCount: 3, toolCalls: 2, tokens: 200, costUsd: null, cpuPct: null, memPct: null, resourceScope: null, parentSessionId: null, isSubagent: false, blockedCards: 0, turnErrors: 0 },
    ],
    notes: [],
  })),
}))
vi.mock('../api/live-sessions', () => api)
vi.mock('vue-i18n', () => ({ useI18n: () => ({ locale: { value: 'zh' } }) }))
const push = vi.hoisted(() => vi.fn())
vi.mock('vue-router', () => ({ useRouter: () => ({ push }) }))

import LiveSessionsSection from '../components/LiveSessionsSection.vue'

describe('LiveSessionsSection', () => {
  beforeEach(() => vi.clearAllMocks())
  it('渲染两行、状态与源 chips；hermes 行点击跳转，zcode 不跳', async () => {
    const w = mount(LiveSessionsSection)
    await flushPromises()
    expect(w.findAll('[data-testid="live-session-row"]')).toHaveLength(2)
    expect(w.find('[data-testid="live-session-state-h1"]').text()).toContain('工作中')
    expect(w.find('[data-testid="live-session-source-zcode"]').attributes('data-available')).toBe('false')
    await w.find('[data-testid="live-session-row-h1"]').trigger('click')
    expect(push).toHaveBeenCalledWith({ name: 'ide.shell', query: { session: 'h1' } })
    await w.find('[data-testid="live-session-row-z1"]').trigger('click')
    expect(push).toHaveBeenCalledTimes(1)
  })
})
```

- [ ] **Step 2: 实现 API 与组件**

`live-sessions.ts` 用 `request` 或 `authFetch`；沿用 `custom/client/governance/api/governance.ts` 的 `request` 模式。

`LiveSessionsSection.vue`：`onMounted` fetch + `setInterval(10_000)`，`visibilitychange` 暂停；表头/行；状态点 class；源 chips；空态；点击 hermes 行 `router.push({name:'ide.shell', query:{session:id}})`；zcode 行不绑 click。

在 `RuntimeSection.vue` 的 `.runtime` 根内、`</template>` 前加 `<LiveSessionsSection />`，并 import。

`i18n.ts` 的 governance `runtime` 块加 `liveTitle`、`liveEmpty`、`liveNoSource`、`liveRefresh`、`liveCols` 等中英文。

- [ ] **Step 3: 跑测试**

Run: `npx vitest run custom/client/governance/__tests__/live-sessions-section.test.ts custom/client/__tests__/raw-hex-budget.test.ts`
Expected: PASS；组件只用 token，不增裸 hex。

- [ ] **Step 4: 提交**

```bash
git add custom/client/governance/api/live-sessions.ts custom/client/governance/components/LiveSessionsSection.vue custom/client/governance/components/RuntimeSection.vue custom/client/governance/i18n.ts custom/client/governance/__tests__/live-sessions-section.test.ts
git commit -m "feat(live-sessions): 台账组件与运行时面板挂载"
```

---

### Task 5: 文档、账本与全量验证

- [ ] **Step 1: 设计正本 2.6**

补：
```
实时会话台账把 hermes 与 zcode 会话、父子关系、看板阻塞、进程资源与观测信号
聚成一张只读表；状态按工作中/等待回复/需注意/空闲/未知五态派生。
CPU/内存按 profile 口径标注，不冒充每会话精确值；源缺席标 available:false。
```

- [ ] **Step 2: 功能清单**

治理章节补一句：实时会话台账入口、只读边界、zcode 行不做 IDE 深链。

- [ ] **Step 3: 规格与账本**

- 本规格 `DESIGN_SYNC: none` 改 `touched`，状态改「已实施」。
- 批一规格 6.2 标记「已实施（2026-12-02）」。
- L029 成色从 `2/5/0` 改为 `3/8/0`（语义+1、机制+3；效力仍 0，手工 UI 演练未做）。
- 文档索引重生成。

- [ ] **Step 4: 全量验证**

```bash
npx vitest run custom/server/livesessions custom/client/governance/__tests__/live-sessions-section.test.ts
npm run typecheck:harness
npx vitest run
npm run regress -- --scope merge
```

记录结果；三项环境红按批一口径继续标存量。

- [ ] **Step 5: 提交**

```bash
git add docs/DESIGN.md docs/manuals/aistudio-feature-inventory.md docs/superpowers/specs/2026-12-02-live-sessions-ledger.md docs/superpowers/specs/2026-12-02-agent-scene-takeover.md team/shared/research/absorption-ledger.md docs/manuals/aistudio-design-document-index.md
git commit -m "docs(live-sessions): 设计同步与批二验证回填"
```

## Self-Review

- 规格三的字段与 collect/UI 类型一一对应；`costUsd:null` 与 `tokens:null` 不填 0。
- 六源都有 `available` 与 note；两源全缺席 `available:false`。
- 状态纯函数是单一事实源；UI 只映射文案，不再判状态。
- 新代码不新增 `ctx.body=`/`ok:false` 字面量；组件不新增裸 hex。
- 批二不改批一的 broker/控制态代码；仅在同一分支叠加。
