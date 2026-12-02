# 会话效果摘要（批三）实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 给一个会话/工作区提供只读效果摘要：git 改动、匹配进程树、网络端点、打开文件与四类风险线索；不引 eBPF，不阻断。

**Architecture:** 新域 `custom/server/sessioneffects/` 做纯解析与线索判定；`collect.ts` 只跑 `git`/`ps`/`lsof` 只读命令，注入 exec 便于测试；`native-routes.ts` 挂 `GET /api/ide/session/:id/effects`；前端在 CUA 现场浮窗内加折叠段。

**Tech Stack:** Node >= 23、TypeScript、Koa、Vue 3、Vitest。

## Global Constraints

- 工作树 `.claude/worktrees/agent-scene-1202`，分支 `feat/agent-scene-takeover`（批三叠在批二之上）。
- 只读：`git status/diff`、`ps`、`lsof`；不写文件、不 kill。
- 不引 eBPF/syscall；UI 常驻采样口径说明。
- 缺席 `available:false`，字段缺 null/空表，不猜。
- 新代码走 `ok()/fail()`，不新增 `ctx.body=`/`ok:false` 字面量；组件只用 token。
- 每个任务先写失败测试，再实现，再跑目标测试；Conventional Commits。

---

### Task 1: 解析与线索纯函数

**Files:**
- Create: `custom/server/sessioneffects/types.ts`
- Create: `custom/server/sessioneffects/parse.ts`
- Create: `custom/server/sessioneffects/clues.ts`
- Test: `custom/server/sessioneffects/__tests__/parse.test.ts`
- Test: `custom/server/sessioneffects/__tests__/clues.test.ts`

**Interfaces:**
- `parseGitStatus`, `parsePsRows`, `parseLsofNetwork`, `parseLsofFiles`。
- `deriveClues({workspace, processes, openFiles})`。

- [ ] **Step 1: 写测试**

```ts
// parse.test.ts
import { describe, it, expect } from 'vitest'
import { parseGitStatus, parsePsRows, parseLsofNetwork, parseLsofFiles } from '../parse'

describe('parseGitStatus', () => {
  it('XY 状态与路径', () => {
    expect(parseGitStatus(' M src/a.ts\n?? docs/b.md\nR  old -> new\n')).toEqual([
      { status: 'M', path: 'src/a.ts' },
      { status: '??', path: 'docs/b.md' },
      { status: 'R', path: 'new' },
    ])
  })
})

describe('parsePsRows', () => {
  it('pid/ppid/cpu/mem/command', () => {
    expect(parsePsRows('  101   1  1.5  2.0 node server.js\n')).toEqual([
      { pid: 101, ppid: 1, cpuPct: 1.5, memPct: 2, command: 'node server.js' },
    ])
  })
})

describe('parseLsofNetwork', () => {
  it('解析 TCP 行', () => {
    const out = parseLsofNetwork('node 101 user 20u IPv4 0x1 0t0 TCP 127.0.0.1:3000->127.0.0.1:5432 (ESTABLISHED)\n', 101)
    expect(out[0]).toMatchObject({ pid: 101, proto: 'TCP', local: '127.0.0.1:3000', remote: '127.0.0.1:5432' })
  })
})

describe('parseLsofFiles', () => {
  it('只留绝对路径与读写模式', () => {
    const out = parseLsofFiles('node 101 user 20w REG 1,2 0 123 /tmp/a.log\nnode 101 user 21r REG 1,2 0 124 /tmp/b.log\n', 101)
    expect(out).toEqual([{ pid: 101, path: '/tmp/a.log', mode: 'w' }])
  })
})
```

```ts
// clues.test.ts
import { describe, it, expect } from 'vitest'
import { deriveClues } from '../clues'

const workspace = '/lab/ws'
const proc = (pid: number, command: string, ppid = 1) => ({ pid, ppid, cpuPct: 0, memPct: 0, command })

describe('deriveClues', () => {
  it('工作区外写入 high；临时面不升线索', () => {
    const clues = deriveClues({
      workspace,
      processes: [proc(1, 'node /lab/ws/server.js')],
      openFiles: [
        { pid: 1, path: '/lab/ws/src/a.ts', mode: 'w' },
        { pid: 1, path: '/lab/other/secret.txt', mode: 'w' },
        { pid: 1, path: '/tmp/x.log', mode: 'w' },
      ],
    })
    expect(clues.filter(c => c.kind === 'outside-write')).toHaveLength(1)
    expect(clues[0].evidence).toContain('/lab/other/secret.txt')
  })
  it('sudo 与敏感路径 high；网络子进程 medium', () => {
    const clues = deriveClues({
      workspace,
      processes: [proc(1, 'sudo node /lab/ws/x.js'), proc(2, 'curl https://x', 1)],
      openFiles: [{ pid: 1, path: '/etc/passwd', mode: 'r' }],
    })
    expect(clues.map(c => c.kind).sort()).toEqual(['network-child', 'sensitive-path', 'sudo'])
  })
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run custom/server/sessioneffects/__tests__/parse.test.ts custom/server/sessioneffects/__tests__/clues.test.ts`
Expected: FAIL。

- [ ] **Step 3: 实现**

`types.ts`：`EffectsSourceStatus`、`GitChange`、`ProcessRow`、`EndpointRow`、`OpenFileRow`、`EffectClue`、`SessionEffectsReport`。

`parse.ts`：
- `parseGitStatus`：每行 `^(..)\s+(.+)$`；`??` 保留；`R` 取 ` -> ` 后路径；`status.trim()` 空则 `M`。
- `parsePsRows`：同 process-resources 正则，返回 `cpuPct/memPct`。
- `parseLsofNetwork`：行 split；找 `TCP|UDP`；找 `->`；`local/remote`；state 取括号内。
- `parseLsofFiles`：行含 FD 列；FD 以 `w`/`u` 结尾；路径以 `/` 开头；mode 取 FD 最后一个字母（w/u/r）。

`clues.ts`：
- 临时面：`/tmp/`、`/var/folders/`、`/dev/`、`/private/tmp/`。
- 敏感前缀：`/etc/`、`/.ssh/`、`/root/`、`/Users/<other>/`（workspace 外的 home?）— use `/etc/`, `/.ssh/`, `/root/`; enough.
- `outside-write`：openFiles mode 含 w/u，path 不在 workspace 下，非临时面。
- `sudo`：process command `/sudo|su /`.
- `sensitive-path`：openFiles path starts sensitive.
- `network-child`：process ppid !== 1 and command matches `curl|wget|nc|ncat|ssh|scp|rsync` and not command contains workspace? The test has curl child; severity medium.
- Limit 30; evidence truncated 200.

- [ ] **Step 4: 跑测试**

Run: same; Expected PASS。

- [ ] **Step 5: 提交**

```bash
git add custom/server/sessioneffects/types.ts custom/server/sessioneffects/parse.ts custom/server/sessioneffects/clues.ts custom/server/sessioneffects/__tests__/parse.test.ts custom/server/sessioneffects/__tests__/clues.test.ts
git commit -m "feat(effects): 效果解析与线索纯函数"
```

---

### Task 2: 采集、控制器与路由

**Files:**
- Create: `custom/server/sessioneffects/collect.ts`
- Create: `custom/server/sessioneffects/controller.ts`
- Modify: `custom/server/controllers/ide/native-routes.ts`
- Test: `custom/server/sessioneffects/__tests__/collect.test.ts`
- Test: `custom/server/sessioneffects/__tests__/controller.test.ts`

**Interfaces:**
- `collectSessionEffects({sessionId, workspace, profile?}, deps?)`。
- `handleSessionEffects(ctx, sessionId)`。

- [ ] **Step 1: 写 collect 测试**

```ts
// 注入 exec：git 成功、ps 返回两行、lsof 返回网络与文件；断言 available、进程匹配、线索。
// 再测 git 失败 + ps 失败 → available:false、sources 两项 false、不抛。
```

- [ ] **Step 2: 实现 collect.ts**

- `exec` 注入 `(cmd,args)=>Promise<{stdout}>`；默认 `execFile` timeout 5s。
- `git`: 若 workspace 空 → available:false note；`git -C ws rev-parse --abbrev-ref HEAD`；`status --porcelain=v1`；`diff --stat`；任一失败 available:false。
- `ps`: `ps -axo pid,ppid,pcpu,pmem,command`；匹配 workspace 或 `--profile`；BFS 子孙（ppid map）上限 50。
- `network/files`: 对每个匹配 pid 跑 `lsof -n -P -i -a -p pid` 与 `lsof -n -P -p pid`；失败跳过并 note；上限。
- `clues`: `deriveClues`；`available` = git.available || process.available。
- `notes`: 采样口径、截断、lsof 失败。

- [ ] **Step 3: 实现 controller 与路由**

```ts
export async function handleSessionEffects(ctx: Context, sessionId: string): Promise<void> {
  const q = ctx.query as Record<string, unknown>
  const workspace = typeof q.workspace === 'string' ? q.workspace.trim() : ''
  const profile = typeof q.profile === 'string' ? q.profile.trim() : ''
  try { ok(ctx, await collectSessionEffects({ sessionId, workspace, profile }) as never) }
  catch (e) { fail(ctx, 500, ...) }
}
```

在 `native-routes.ts` 的 CUA 路由附近加：

```ts
if (method === 'GET' && /^\/api\/ide\/session\/[^/]+\/effects$/.test(path)) {
  await handleSessionEffects(ctx, decodeURIComponent(path.slice('/api/ide/session/'.length, -'/effects'.length)))
  return
}
```

静态 import `handleSessionEffects`（vitest mock 需要）。

- [ ] **Step 4: 跑测试 + typecheck**

Run: `npx vitest run custom/server/sessioneffects custom/server/controllers/ide/__tests__/computer-use-routes.test.ts`；`npm run typecheck:harness`。

- [ ] **Step 5: 提交**

```bash
git add custom/server/sessioneffects/collect.ts custom/server/sessioneffects/controller.ts custom/server/controllers/ide/native-routes.ts custom/server/sessioneffects/__tests__/collect.test.ts custom/server/sessioneffects/__tests__/controller.test.ts
git commit -m "feat(effects): 效果采集与 REST 端点"
```

---

### Task 3: 客户端 API、效果折叠段与挂载

**Files:**
- Create: `custom/client/ide/api/effects.ts`
- Create: `custom/client/ide/components/SessionEffectsSection.vue`
- Modify: `custom/client/ide/components/IdeCuaFloat.vue`
- Test: `custom/client/ide/__tests__/session-effects-section.test.ts`

- [ ] **Step 1: 写组件测试**

```ts
// mock ../api/effects 返回 git/process/clues；断言折叠标题、展开后行、线索红、空 workspace 提示。
```

- [ ] **Step 2: 实现 API 与组件**

- `fetchSessionEffects({sessionId, workspace, profile})` → `/api/ide/session/<id>/effects?...`。
- `SessionEffectsSection.vue`：`<details>` 折叠；`open` 时 lazy fetch；源 chips；git 改动列表；进程/端点表；线索列表；notes；刷新。
- `IdeCuaFloat.vue`：加 `<SessionEffectsSection :session-id="chat.activeSessionId ?? ''" :workspace="chat.activeSession?.workspace ?? ''" :profile="chat.activeSession?.agent ?? ''" />`，在 evidence 之后。

- [ ] **Step 3: 跑测试**

Run: `npx vitest run custom/client/ide/__tests__/session-effects-section.test.ts custom/client/__tests__/raw-hex-budget.test.ts`。

- [ ] **Step 4: 提交**

```bash
git add custom/client/ide/api/effects.ts custom/client/ide/components/SessionEffectsSection.vue custom/client/ide/components/IdeCuaFloat.vue custom/client/ide/__tests__/session-effects-section.test.ts
git commit -m "feat(effects): 效果摘要折叠段与浮窗挂载"
```

---

### Task 4: 文档、账本与全量验证

- [ ] `docs/DESIGN.md` 2.4/4.9 补采样口径与「不引 eBPF、只披露」。
- [ ] 功能清单 IDE 章节补一句。
- [ ] 批一规格 6.3 标「已实施」；批三规格 `DESIGN_SYNC: touched`、状态已实施、验证回填。
- [ ] L029 成色 `3/9/0` → `4/12/0`；文档索引重生成。
- [ ] `npx vitest run custom/server/sessioneffects custom/client/ide/__tests__/session-effects-section.test.ts`、`npm run typecheck:harness`、全量 `npx vitest run`。
- [ ] 提交 `docs(effects): 设计同步与批三验证回填`。

## Self-Review

- 所有解析/线索是纯函数；collect 只跑只读命令。
- 线索四类与规格一致，证据截断；无源 `available:false`。
- UI 只用 token；折叠默认不拉取；workspace 空只提示。
- 新代码不新增 `ok:false`/`ctx.body=` 字面量。
