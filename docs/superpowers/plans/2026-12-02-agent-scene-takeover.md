# Agent 现场与接管（批一）实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 IDE 会话里提供「看得见、接得住」的电脑操作现场：按需 1 fps 截图、最近动作坐标轨迹、人工接管/交还，接管期间在 broker 层硬阻断 Agent 键鼠输入并留审计。

**Architecture:** 每个 zcode 会话一个 AIStudio 自有 broker socket；broker 后端用代理包一层，人工接管时只放行观察类方法，其余方法返回 `not_authorized`。控制态与审计落 `runtime/ide-cua-control.{json,jsonl}`；现场帧与动作环在服务端内存，按需抓取，不落盘。前端在现有 CUA 浮窗上方加现场面板，工具条加接管/交还按钮。

**Tech Stack:** Node >= 23、TypeScript、Koa、Vue 3 `<script setup>`、Vitest、zcode CUA Node 后端（`vendor/zcode/packages/zcode-cua`，只读复用，不改补丁）。

## Global Constraints

- 工作树：`/Users/cuishi/lab/AIStudio/.claude/worktrees/agent-scene-1202`；分支 `feat/agent-scene-takeover`。不要在主检出改代码。
- 只改 `custom/`、`docs/`、`team/shared/research/absorption-ledger.md`；不改 `vendor/`、`patches/`、`zcode-patches/`。`vendor/` 注入后的脏态不提交。
- 输入阻断是 fail-closed：控制态文件损坏按人工处理；控制态文件缺失或会话条目缺失按默认 Agent 处理。
- 分流表单一事实源在 `custom/server/cua/control.ts` 的 `OBSERVE_METHODS` 与 `SAFE_METHODS`；新增方法未归类时人工接管下默认拒绝。
- 帧只在内存与 HTTP 响应里，不写日志、不落盘；截图可能含敏感信息，UI 必须写限制说明。
- 接管/交还必须经 `requireAuthenticatedActor`；单机用 `AISTUDIO_LOCAL_OPERATOR` 兜底；缺认证返回 401。
- 注释用中文，标识符用英文；注释只写约束与来源。
- 每个任务结束提交一次；提交前跑该任务的测试。不推送，除非用户明示。
- fresh worktree 先跑一次 `npm test`：`pretest` 会注入 `vendor/` 并链接 `node_modules`；之后目标测试用 `npx vitest run <path>`。服务端类型检查 `npm run typecheck:harness`；全量最小面 `npm test`。

---

### Task 1: 控制态账本与允许清单

**Files:**
- Create: `custom/server/cua/control.ts`
- Modify: `.gitignore`（运行态控制态与审计不入库）
- Test: `custom/server/cua/__tests__/control.test.ts`

**Interfaces:**
- Produces: `ControlOwner`、`ControlEntry`、`ControlStateFile`、`ControlAuditRow`、`ControlStateUnreadableError`、`OBSERVE_METHODS`、`SAFE_METHODS`、`isMethodAllowedDuringHuman(method: string): boolean`、`getControl(sessionId: string): ControlEntry`、`isHumanControl(sessionId: string): boolean`、`takeOver(sessionId: string, actor: string, reason?: string): ControlTransition`、`release(sessionId: string, actor: string, reason?: string): ControlTransition`、`controlStorePath()`、`controlAuditPath()`。

- [ ] **Step 1: 写失败测试**

```ts
// custom/server/cua/__tests__/control.test.ts
// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest'
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'cua-control-'))
process.env.IDE_CUA_CONTROL_FILE = join(dir, 'control.json')
process.env.IDE_CUA_CONTROL_AUDIT = join(dir, 'control.jsonl')

const {
  getControl, isHumanControl, takeOver, release,
  isMethodAllowedDuringHuman, OBSERVE_METHODS, SAFE_METHODS,
  ControlStateUnreadableError,
} = await import('../control')

const stateFile = process.env.IDE_CUA_CONTROL_FILE!
const auditFile = process.env.IDE_CUA_CONTROL_AUDIT!

function writeState(sessions: Record<string, unknown> = {}): void {
  writeFileSync(stateFile, JSON.stringify({ version: 1, sessions }))
}
function auditLines(): Array<Record<string, unknown>> {
  return readFileSync(auditFile, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l))
}

beforeEach(() => {
  writeState()
  writeFileSync(auditFile, '')
})

describe('control state', () => {
  it('文件缺失/会话缺失 → agent 默认', () => {
    expect(getControl('s1')).toMatchObject({ owner: 'agent' })
    expect(isHumanControl('s1')).toBe(false)
  })

  it('takeover → human，写审计；重复 takeover 幂等', () => {
    const first = takeOver('s1', 'alice', 'captcha')
    expect(first.entry).toMatchObject({ owner: 'human', actor: 'alice', reason: 'captcha' })
    expect(first.already).toBe(false)
    expect(isHumanControl('s1')).toBe(true)
    const second = takeOver('s1', 'bob', 'again')
    expect(second.already).toBe(true)
    expect(getControl('s1').actor).toBe('alice')
    expect(auditLines()).toHaveLength(1)
    expect(auditLines()[0]).toMatchObject({ sessionId: 's1', from: 'agent', to: 'human', actor: 'alice' })
  })

  it('release → agent，写审计', () => {
    takeOver('s1', 'alice')
    const r = release('s1', 'alice', 'done')
    expect(r.entry.owner).toBe('agent')
    expect(isHumanControl('s1')).toBe(false)
    expect(auditLines()).toHaveLength(2)
  })

  it('控制态损坏 → fail-closed 按 human；takeover 抛类型错误', () => {
    writeFileSync(stateFile, '{broken')
    expect(isHumanControl('s1')).toBe(true)
    expect(getControl('s1')).toMatchObject({ owner: 'human', unreadable: true })
    expect(() => takeOver('s1', 'alice')).toThrow(ControlStateUnreadableError)
  })

  it('允许清单：观察/无害放行，输入/未知/隐私拒绝', () => {
    for (const m of OBSERVE_METHODS) expect(isMethodAllowedDuringHuman(m)).toBe(true)
    for (const m of SAFE_METHODS) expect(isMethodAllowedDuringHuman(m)).toBe(true)
    for (const m of ['left_click', 'type_text', 'read_clipboard', 'set_display', 'future_method']) {
      expect(isMethodAllowedDuringHuman(m)).toBe(false)
    }
  })
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd /Users/cuishi/lab/AIStudio/.claude/worktrees/agent-scene-1202 && npx vitest run custom/server/cua/__tests__/control.test.ts`
Expected: FAIL，报 `Cannot find module '../control'`。

- [ ] **Step 3: 最小实现**

```ts
// custom/server/cua/control.ts
// CUA 控制权账本：agent/human 两态 + append-only 审计。
// 语义：文件缺失或会话条目缺失=默认 agent；文件存在但不可读/损坏=按 human（fail-closed）。
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { appendJsonl, atomicWriteJson } from '../lib/fs-store'

export type ControlOwner = 'agent' | 'human'

export interface ControlEntry {
  owner: ControlOwner
  since: number
  actor: string
  reason: string
  /** 控制态文件损坏时的只读投影；写入一律先抛 ControlStateUnreadableError */
  unreadable?: boolean
}

export interface ControlStateFile {
  version: 1
  sessions: Record<string, ControlEntry>
}

export interface ControlAuditRow {
  at: number
  sessionId: string
  from: ControlOwner
  to: ControlOwner
  actor: string
  reason: string
  source: 'api'
}

export interface ControlTransition {
  entry: ControlEntry
  already: boolean
  warning?: string
}

export class ControlStateUnreadableError extends Error {
  readonly code = 'control-state-unreadable'
  constructor(message = 'control state unreadable') {
    super(message)
    this.name = 'ControlStateUnreadableError'
  }
}

/** 人工接管时仍允许的方法：只读观察 + 无害自清理/生命周期。 */
export const OBSERVE_METHODS: ReadonlySet<string> = new Set([
  'health', 'permission_status', 'screenshot', 'list_displays', 'list_apps', 'list_applications',
  'list_windows', 'get_app_state', 'cursor_position', 'broker_info', 'application_info',
  'capture_app', 'element_at_point',
])

export const SAFE_METHODS: ReadonlySet<string> = new Set([
  'wait', 'cancel_input_holds', 'pip_clear_dismissed', 'request_access',
  'stop_computer_control', 'authenticate',
])

/** 人工接管下是否放行；不在两个允许清单里的一切方法默认拒绝。 */
export function isMethodAllowedDuringHuman(method: string): boolean {
  return OBSERVE_METHODS.has(method) || SAFE_METHODS.has(method)
}

export function controlStorePath(): string {
  const override = process.env.IDE_CUA_CONTROL_FILE?.trim()
  if (override) return override
  return join(__dirname, '..', '..', '..', 'runtime', 'ide-cua-control.json')
}

export function controlAuditPath(): string {
  const override = process.env.IDE_CUA_CONTROL_AUDIT?.trim()
  if (override) return override
  const base = controlStorePath()
  return base.endsWith('.json') ? `${base.slice(0, -5)}.jsonl` : `${base}.jsonl`
}

function normalizeEntry(value: unknown): ControlEntry | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  const owner = v.owner
  if (owner !== 'agent' && owner !== 'human') return null
  if (typeof v.since !== 'number' || !Number.isFinite(v.since)) return null
  if (typeof v.actor !== 'string' || !v.actor.trim()) return null
  if (typeof v.reason !== 'string') return null
  return { owner, since: v.since, actor: v.actor, reason: v.reason }
}

/** 读当前态：文件不存在=空态；其余读取/解析/形状错误一律抛 ControlStateUnreadableError。 */
export function readControlState(): ControlStateFile {
  const file = controlStorePath()
  let raw: string
  try {
    raw = readFileSync(file, 'utf8')
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { version: 1, sessions: {} }
    throw new ControlStateUnreadableError(`control state unreadable: ${file}`)
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new ControlStateUnreadableError(`control state is not valid JSON: ${file}`)
  }
  const doc = parsed as { version?: unknown; sessions?: unknown }
  if (!doc || doc.version !== 1 || !doc.sessions || typeof doc.sessions !== 'object' || Array.isArray(doc.sessions)) {
    throw new ControlStateUnreadableError(`control state shape invalid: ${file}`)
  }
  const sessions: Record<string, ControlEntry> = {}
  for (const [id, value] of Object.entries(doc.sessions as Record<string, unknown>)) {
    const entry = normalizeEntry(value)
    if (!entry) throw new ControlStateUnreadableError(`control entry invalid: ${id}`)
    sessions[id] = entry
  }
  return { version: 1, sessions }
}

function writeControlState(state: ControlStateFile): void {
  atomicWriteJson(controlStorePath(), state, { fsync: true, indent: 1 })
}

function appendControlAudit(row: ControlAuditRow): string | null {
  try {
    appendJsonl(controlAuditPath(), row)
    return null
  } catch (e) {
    return e instanceof Error ? e.message : String(e)
  }
}

function transition(sessionId: string, owner: ControlOwner, actor: string, reason: string): ControlTransition {
  const id = String(sessionId || '').trim()
  if (!id) throw new Error('sessionId is required')
  const state = readControlState()
  const prev = state.sessions[id]?.owner ?? 'agent'
  if (prev === owner) {
    return {
      entry: state.sessions[id] ?? { owner, since: 0, actor: 'system', reason: 'default' },
      already: true,
    }
  }
  const entry: ControlEntry = {
    owner,
    since: Date.now(),
    actor: actor.trim() || 'unknown',
    reason: reason.trim() || (owner === 'human' ? 'manual takeover' : 'hand back'),
  }
  state.sessions[id] = entry
  writeControlState(state)
  const warning = appendControlAudit({
    at: entry.since, sessionId: id, from: prev, to: owner,
    actor: entry.actor, reason: entry.reason, source: 'api',
  })
  return { entry, already: false, ...(warning ? { warning } : {}) }
}

export function takeOver(sessionId: string, actor: string, reason = 'manual takeover'): ControlTransition {
  return transition(sessionId, 'human', actor, reason)
}

export function release(sessionId: string, actor: string, reason = 'hand back'): ControlTransition {
  return transition(sessionId, 'agent', actor, reason)
}

/** 读投影：损坏时返回 human + unreadable，供 UI 显示；不抛。 */
export function getControl(sessionId: string): ControlEntry {
  const id = String(sessionId || '').trim()
  try {
    const state = readControlState()
    return state.sessions[id] ?? { owner: 'agent', since: 0, actor: 'system', reason: 'default' }
  } catch {
    return { owner: 'human', since: 0, actor: 'system', reason: 'control-state-unreadable', unreadable: true }
  }
}

/** broker 每次输入调用前的硬判定：损坏按 human。 */
export function isHumanControl(sessionId: string): boolean {
  return getControl(sessionId).owner === 'human'
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `npx vitest run custom/server/cua/__tests__/control.test.ts`
Expected: PASS（5 例）。

- [ ] **Step 5: 忽略运行态文件**

在 `.gitignore` 末尾加：

```
# CUA 控制态与审计（运行时生成，不入库）
runtime/ide-cua-control.json
runtime/ide-cua-control.jsonl
```

- [ ] **Step 6: 提交**

```bash
git add custom/server/cua/control.ts custom/server/cua/__tests__/control.test.ts .gitignore
git commit -m "feat(cua): 控制态账本与人工接管允许清单"
```

---

### Task 2: 动作环、帧捕获与源码解析

**Files:**
- Create: `custom/server/cua/source.ts`
- Create: `custom/server/cua/scene.ts`
- Test: `custom/server/cua/__tests__/source.test.ts`
- Test: `custom/server/cua/__tests__/scene.test.ts`

**Interfaces:**
- Produces: `cuaSourceDir(): string`、`cuaModulePath(name: string): string`、`CuaAction`、`CuaFrame`、`CuaPermissions`、`CuaDisplay`、`BrokerCall`、`recordAction`、`recentActions`、`normalizePoint`、`captureFrame`、`readPermissions`、`readDisplay`、`resetSceneForTests`、`loadBrokerCall`。

- [ ] **Step 1: 写失败测试（源码解析）**

```ts
// custom/server/cua/__tests__/source.test.ts
// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cuaSourceDir, cuaModulePath } from '../source'

describe('cuaSourceDir', () => {
  it('显式 ZCODE_CUA_SOURCE_ROOT 优先（packages/zcode-cua）', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cua-source-'))
    mkdirSync(join(dir, 'packages', 'zcode-cua'), { recursive: true })
    writeFileSync(join(dir, 'packages', 'zcode-cua', 'broker-server.js'), '')
    const before = process.env.ZCODE_CUA_SOURCE_ROOT
    process.env.ZCODE_CUA_SOURCE_ROOT = dir
    try {
      expect(cuaSourceDir()).toBe(join(dir, 'packages', 'zcode-cua'))
      expect(cuaModulePath('broker.js')).toBe(join(dir, 'packages', 'zcode-cua', 'broker.js'))
    } finally {
      if (before === undefined) delete process.env.ZCODE_CUA_SOURCE_ROOT
      else process.env.ZCODE_CUA_SOURCE_ROOT = before
    }
  })

  it('无 env 时解析到含 broker-server.js 的目录（vendor 或 upstream）', () => {
    const before = process.env.ZCODE_CUA_SOURCE_ROOT
    delete process.env.ZCODE_CUA_SOURCE_ROOT
    try {
      expect(existsSync(join(cuaSourceDir(), 'broker-server.js'))).toBe(true)
    } finally {
      if (before !== undefined) process.env.ZCODE_CUA_SOURCE_ROOT = before
    }
  })
})
```

- [ ] **Step 2: 写失败测试（动作环与帧）**

```ts
// custom/server/cua/__tests__/scene.test.ts
// @vitest-environment node
import { describe, it, expect, beforeEach, vi } from 'vitest'

const {
  recordAction, recentActions, normalizePoint, captureFrame, readPermissions, readDisplay, resetSceneForTests,
} = await import('../scene')

beforeEach(() => resetSceneForTests())

describe('normalizePoint', () => {
  it('left_click/click/drag/scroll 坐标归一化', () => {
    expect(normalizePoint('left_click', { x: 1, y: 2 })).toEqual({ x: 1, y: 2 })
    expect(normalizePoint('click', { point: { x: 3, y: 4 } })).toEqual({ x: 3, y: 4 })
    expect(normalizePoint('drag', { from: { x: 1, y: 2 }, to: { x: 5, y: 6 } }))
      .toEqual({ x: 1, y: 2, toX: 5, toY: 6 })
    expect(normalizePoint('scroll', { deltaY: 3 })).toEqual({ x: null, y: null })
  })
})

describe('action ring', () => {
  it('每会话上限 50 条，保留最新', () => {
    for (let i = 0; i < 60; i++) recordAction('s1', { at: i, method: `m${i}`, x: null, y: null, ok: true })
    const all = recentActions('s1', 50)
    expect(all).toHaveLength(50)
    expect(all[0].method).toBe('m10')
    expect(all[49].method).toBe('m59')
    expect(recentActions('s2', 10)).toEqual([])
  })
})

describe('captureFrame', () => {
  it('成功返回 dataUrl、bytes、capturedAt；500ms 内命中缓存', async () => {
    let now = 0
    const call = vi.fn(async () => ({ mediaType: 'image/png', data: 'aGVsbG8=', bytes: 5 }))
    const first = await captureFrame('s1', { socket: '/tmp/x.sock', call: call as never, now: () => now })
    expect(first).toMatchObject({ available: true, bytes: 5, capturedAt: 0 })
    expect(first.dataUrl).toBe('data:image/png;base64,aGVsbG8=')
    now = 100
    const second = await captureFrame('s1', { socket: '/tmp/x.sock', call: call as never, now: () => now })
    expect(second.cached).toBe(true)
    expect(call).toHaveBeenCalledTimes(1)
  })

  it('无 socket → broker-unavailable；权限错误 → screen-recording-denied；不返回假图', async () => {
    expect(await captureFrame('s1', { socket: null })).toEqual({ available: false, reason: 'broker-unavailable' })
    const call = vi.fn(async () => { throw new Error('screen recording denied') })
    const r = await captureFrame('s1', { socket: '/tmp/x.sock', call: call as never })
    expect(r).toEqual({ available: false, reason: 'screen-recording-denied' })
    expect(r.dataUrl).toBeUndefined()
  })

  it('readPermissions 正常映射；失败返回 unknown', async () => {
    const call = vi.fn(async () => ({ accessibility: 'granted', screen_recording: 'denied' }))
    expect(await readPermissions('s1', { socket: '/tmp/x.sock', call: call as never }))
      .toEqual({ accessibility: 'granted', screenRecording: 'denied' })
    const bad = vi.fn(async () => { throw new Error('boom') })
    expect(await readPermissions('s1', { socket: '/tmp/x.sock', call: bad as never }))
      .toEqual({ accessibility: 'unknown', screenRecording: 'unknown' })
  })

  it('readDisplay 取第一个显示器；失败返回 null', async () => {
    const call = vi.fn(async () => ({ displays: [{ id: 2, name: 'D', resolution: '100 x 100' }] }))
    expect(await readDisplay('s1', { socket: '/tmp/x.sock', call: call as never }))
      .toEqual({ id: 2, name: 'D', resolution: '100 x 100' })
    const bad = vi.fn(async () => { throw new Error('boom') })
    expect(await readDisplay('s1', { socket: '/tmp/x.sock', call: bad as never })).toBeNull()
  })
})
```

- [ ] **Step 3: 跑测试确认失败**

Run: `npx vitest run custom/server/cua/__tests__/source.test.ts custom/server/cua/__tests__/scene.test.ts`
Expected: FAIL，报模块不存在。

- [ ] **Step 4: 实现 source.ts**

```ts
// custom/server/cua/source.ts
// zcode CUA 源码目录解析：显式 env → 仓内 vendor → 旧兄弟 upstream → 旧 ncwk 布局。
// 单一事实源；broker.ts 与 scene.ts 都从这里取，避免两套相对路径假设。
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'

function findUp(start: string): string | null {
  let dir = start
  for (let i = 0; i < 8; i++) {
    for (const rel of ['vendor/zcode/packages/zcode-cua', 'upstream/zcode/packages/zcode-cua']) {
      const candidate = join(dir, rel)
      if (existsSync(join(candidate, 'broker-server.js'))) return candidate
    }
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return null
}

export function cuaSourceDir(): string {
  const explicit = process.env.ZCODE_CUA_SOURCE_ROOT?.trim()
  if (explicit) {
    const direct = join(explicit, 'packages', 'zcode-cua')
    if (existsSync(join(direct, 'broker-server.js'))) return direct
    const nested = join(explicit, 'zcode', 'packages', 'zcode-cua')
    if (existsSync(join(nested, 'broker-server.js'))) return nested
    return direct
  }
  const found = findUp(__dirname) ?? findUp(process.cwd())
  if (found) return found
  return join(process.env.HOME ?? '~', 'lab', 'ncwk', 'upstream', 'zcode', 'packages', 'zcode-cua')
}

export function cuaModulePath(name: string): string {
  return join(cuaSourceDir(), name)
}
```

- [ ] **Step 5: 实现 scene.ts**

```ts
// custom/server/cua/scene.ts
// 现场数据面：动作环形缓冲（最近 50 条）+ 按需截图（500ms 缓存）+ 权限/显示读取。
// 帧只在内存；失败如实返回 available:false，不造占位图。
// socket 由调用方（REST handler）从 policy 取出后传入——本模块不读策略文件。
import { cuaModulePath } from './source'

export interface CuaAction {
  at: number
  method: string
  x: number | null
  y: number | null
  toX?: number | null
  toY?: number | null
  ok: boolean
  reason?: string
}

export interface CuaFrame {
  available: boolean
  dataUrl?: string
  bytes?: number
  capturedAt?: number
  reason?: string
  cached?: boolean
}

export interface CuaPermissions {
  accessibility: string
  screenRecording: string
}

export interface CuaDisplay {
  id: number
  name: string
  resolution: string | null
}

export interface BrokerCall {
  (args: { socketPath: string; method: string; params?: Record<string, unknown>; timeoutMs?: number }): Promise<unknown>
}

const RING_MAX = 50
const FRAME_CACHE_MS = 500
const rings = new Map<string, CuaAction[]>()
const frameCache = new Map<string, { at: number; frame: CuaFrame }>()
let brokerCall: BrokerCall | null = null

export function resetSceneForTests(): void {
  rings.clear()
  frameCache.clear()
  brokerCall = null
}

export async function loadBrokerCall(): Promise<BrokerCall> {
  if (brokerCall) return brokerCall
  const mod = await import(/* @vite-ignore */ cuaModulePath('broker.js')) as { callBrokerMethod: BrokerCall }
  brokerCall = mod.callBrokerMethod
  return brokerCall
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

export function normalizePoint(
  method: string,
  params?: Record<string, unknown>,
): { x: number | null; y: number | null; toX?: number | null; toY?: number | null } {
  const p = params ?? {}
  const point = p.point as { x?: unknown; y?: unknown } | undefined
  if (point && typeof point === 'object') return { x: num(point.x), y: num(point.y) }
  if (method === 'drag') {
    const from = p.from as { x?: unknown; y?: unknown } | undefined
    const to = p.to as { x?: unknown; y?: unknown } | undefined
    return { x: num(from?.x), y: num(from?.y), toX: num(to?.x), toY: num(to?.y) }
  }
  return { x: num(p.x), y: num(p.y) }
}

export function recordAction(sessionId: string, action: CuaAction): void {
  const list = rings.get(sessionId) ?? []
  list.push(action)
  if (list.length > RING_MAX) list.splice(0, list.length - RING_MAX)
  rings.set(sessionId, list)
}

export function recentActions(sessionId: string, limit = 20): CuaAction[] {
  const list = rings.get(sessionId) ?? []
  return list.slice(Math.max(0, list.length - Math.max(1, limit)))
}

function classifyFrameError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  if (/timeout/i.test(message)) return 'screenshot-timeout'
  if (/permission|denied|screen recording|accessibility/i.test(message)) return 'screen-recording-denied'
  if (/unsupported platform/i.test(message)) return 'unsupported-platform'
  return 'broker-unavailable'
}

export async function captureFrame(
  sessionId: string,
  deps: { call?: BrokerCall; socket?: string | null; now?: () => number; cacheMs?: number } = {},
): Promise<CuaFrame> {
  const now = deps.now ?? (() => Date.now())
  const cacheMs = deps.cacheMs ?? FRAME_CACHE_MS
  const cached = frameCache.get(sessionId)
  if (cached && now() - cached.at < cacheMs) return { ...cached.frame, cached: true }

  const socket = deps.socket === undefined ? null : deps.socket
  if (!socket) return { available: false, reason: 'broker-unavailable' }

  try {
    const call = deps.call ?? await loadBrokerCall()
    const result = await call({ socketPath: socket, method: 'screenshot', params: {}, timeoutMs: 5000 }) as {
      data?: unknown; bytes?: unknown
    }
    if (!result || typeof result.data !== 'string' || !result.data) {
      return { available: false, reason: 'screenshot-failed' }
    }
    const frame: CuaFrame = {
      available: true,
      dataUrl: `data:image/png;base64,${result.data}`,
      bytes: typeof result.bytes === 'number' ? result.bytes : undefined,
      capturedAt: now(),
    }
    frameCache.set(sessionId, { at: frame.capturedAt!, frame })
    return frame
  } catch (e) {
    return { available: false, reason: classifyFrameError(e) }
  }
}

export async function readPermissions(
  sessionId: string,
  deps: { call?: BrokerCall; socket?: string | null } = {},
): Promise<CuaPermissions> {
  const socket = deps.socket === undefined ? null : deps.socket
  if (!socket) return { accessibility: 'unknown', screenRecording: 'unknown' }
  try {
    const call = deps.call ?? await loadBrokerCall()
    const r = await call({ socketPath: socket, method: 'permission_status', timeoutMs: 5000 }) as Record<string, unknown>
    return {
      accessibility: typeof r.accessibility === 'string' ? r.accessibility : 'unknown',
      screenRecording: typeof r.screen_recording === 'string' ? r.screen_recording : 'unknown',
    }
  } catch {
    return { accessibility: 'unknown', screenRecording: 'unknown' }
  }
}

export async function readDisplay(
  sessionId: string,
  deps: { call?: BrokerCall; socket?: string | null } = {},
): Promise<CuaDisplay | null> {
  const socket = deps.socket === undefined ? null : deps.socket
  if (!socket) return null
  try {
    const call = deps.call ?? await loadBrokerCall()
    const r = await call({ socketPath: socket, method: 'list_displays', timeoutMs: 5000 }) as {
      displays?: Array<{ id?: unknown; name?: unknown; resolution?: unknown }>
    }
    const first = r?.displays?.[0]
    if (!first) return null
    return {
      id: typeof first.id === 'number' ? first.id : 1,
      name: typeof first.name === 'string' ? first.name : '',
      resolution: typeof first.resolution === 'string' ? first.resolution : null,
    }
  } catch {
    return null
  }
}
```

- [ ] **Step 6: 跑测试确认通过**

Run: `npx vitest run custom/server/cua/__tests__/source.test.ts custom/server/cua/__tests__/scene.test.ts`
Expected: PASS（source 2 例、scene 6 例）。

- [ ] **Step 7: 提交**

```bash
git add custom/server/cua/source.ts custom/server/cua/scene.ts \
  custom/server/cua/__tests__/source.test.ts custom/server/cua/__tests__/scene.test.ts
git commit -m "feat(cua): 现场动作环、帧捕获与源码目录解析"
```

---

### Task 3: 每会话 broker 与输入闸

**Files:**
- Modify: `custom/server/cua/broker.ts`
- Test: `custom/server/cua/__tests__/broker-gate.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `isHumanControl`、`isMethodAllowedDuringHuman`、`OBSERVE_METHODS`、`SAFE_METHODS`；Task 2 的 `normalizePoint`、`recordAction`、`loadBrokerCall`、`cuaModulePath`。
- Produces: `cuaBrokerHostFor(sessionId: string): CuaBrokerHandle`、`cuaBrokerHost(): CuaBrokerHandle`（兼容默认会话）、`guardBackend(sessionId: string, backend: CuaBackend): CuaBackend`；`CuaBrokerHandle` 增 `stop(): Promise<void>`。

- [ ] **Step 1: 写失败测试**

```ts
// custom/server/cua/__tests__/broker-gate.test.ts
// @vitest-environment node
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'cua-gate-'))
process.env.IDE_CUA_CONTROL_FILE = join(dir, 'control.json')
process.env.IDE_CUA_CONTROL_AUDIT = join(dir, 'control.jsonl')

const { guardBackend } = await import('../broker')
const { takeOver, release, OBSERVE_METHODS, SAFE_METHODS } = await import('../control')
const { recentActions, resetSceneForTests } = await import('../scene')
const { cuaModulePath } = await import('../source')
const { NODE_BACKEND_METHODS } = await import(/* @vite-ignore */ cuaModulePath('node-backend.js')) as {
  NODE_BACKEND_METHODS: readonly string[]
}

function fakeBackend(): Record<string, (params?: Record<string, unknown>) => Promise<unknown>> {
  return Object.fromEntries(NODE_BACKEND_METHODS.map(m => [m, vi.fn(async () => ({ ok: true, method: m }))]))
}

beforeEach(() => {
  writeFileSync(process.env.IDE_CUA_CONTROL_FILE!, JSON.stringify({ version: 1, sessions: {} }))
  writeFileSync(process.env.IDE_CUA_CONTROL_AUDIT!, '')
  resetSceneForTests()
})

describe('guardBackend', () => {
  it('人工接管：只放行观察/无害方法，其余全部 not_authorized', async () => {
    takeOver('s1', 'alice')
    const raw = fakeBackend()
    const guarded = guardBackend('s1', raw)
    for (const method of NODE_BACKEND_METHODS) {
      const allowed = OBSERVE_METHODS.has(method) || SAFE_METHODS.has(method)
      if (allowed) await expect(guarded[method]({})).resolves.toBeTruthy()
      else await expect(guarded[method]({})).rejects.toMatchObject({ code: 'not_authorized' })
    }
    const blocked = recentActions('s1', 50).filter(a => !a.ok && a.reason === 'human-control')
    expect(blocked.length).toBeGreaterThan(0)
  })

  it('交还后输入恢复；动作记录保留坐标', async () => {
    takeOver('s1', 'alice')
    const raw = fakeBackend()
    const guarded = guardBackend('s1', raw)
    await expect(guarded.left_click({ x: 10, y: 20 })).rejects.toMatchObject({ code: 'not_authorized' })
    release('s1', 'alice')
    await expect(guarded.left_click({ x: 10, y: 20 })).resolves.toBeTruthy()
    const last = recentActions('s1', 1)[0]
    expect(last).toMatchObject({ method: 'left_click', x: 10, y: 20, ok: true })
  })
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run custom/server/cua/__tests__/broker-gate.test.ts`
Expected: FAIL，报 `guardBackend` 未导出。

- [ ] **Step 3: 重写 broker.ts**

把 `custom/server/cua/broker.ts` 整体替换为下面的实现（保留文件头注释的语义，补每会话生命周期）：

```ts
// custom/server/cua/broker.ts（AIStudio 仓）
// AIStudio 自有 CUA broker 宿主：每个会话一个 socket，共享 Node 后端
// （mac=JXA+screencapture），用代理后端在方法调用前做控制权硬判定。
// 不再使用 createProductCuaHelperHost 单例——它只给一个 socket，无法按会话区分。
import { existsSync } from 'fs'
import { cuaModulePath } from './source'
import { isHumanControl, isMethodAllowedDuringHuman, OBSERVE_METHODS, SAFE_METHODS } from './control'
import { loadBrokerCall, normalizePoint, recordAction } from './scene'

export interface CuaBrokerTransport { socket: string; authority: string; pid: number | null }

export interface CuaBrokerHandle {
  readonly transport: CuaBrokerTransport | null
  start(): Promise<CuaBrokerTransport>
  stop(): Promise<void>
  health(): Promise<{ ok: boolean; detail?: string }>
}

export type CuaBackend = Record<string, (params?: Record<string, unknown>) => Promise<unknown>>

interface BrokerServerHandle { socketPath: string; stop(): Promise<void> }
interface BrokerServerModule {
  startBrokerServer(opts: { socketPath: string; backend: CuaBackend }): Promise<BrokerServerHandle>
}
interface NodeBackendModule { createNodeAutomationBackend(): CuaBackend }
interface BrokerClientModule {
  mintBrokerSocketPath(): string
  callBrokerMethod: (args: { socketPath: string; method: string; params?: Record<string, unknown>; timeoutMs?: number }) => Promise<unknown>
}

interface SessionHost { socket: string; authority: string; stop(): Promise<void> }

const hosts = new Map<string, SessionHost>()
const starting = new Map<string, Promise<CuaBrokerTransport>>()
const handles = new Map<string, CuaBrokerHandle>()
let modules: Promise<{
  startBrokerServer: BrokerServerModule['startBrokerServer']
  createNodeAutomationBackend: NodeBackendModule['createNodeAutomationBackend']
  mintBrokerSocketPath: BrokerClientModule['mintBrokerSocketPath']
}> | null = null

async function loadModules(): Promise<{
  startBrokerServer: BrokerServerModule['startBrokerServer']
  createNodeAutomationBackend: NodeBackendModule['createNodeAutomationBackend']
  mintBrokerSocketPath: BrokerClientModule['mintBrokerSocketPath']
}> {
  if (modules) return modules
  modules = (async () => {
    for (const name of ['broker-server.js', 'node-backend.js', 'broker.js']) {
      if (!existsSync(cuaModulePath(name))) {
        throw Object.assign(new Error(`${name} 不存在（${cuaModulePath(name)}）——vendor/upstream 未注入 overlay 补丁`), { code: 'source_missing' })
      }
    }
    const server = await import(/* @vite-ignore */ cuaModulePath('broker-server.js')) as BrokerServerModule
    const backend = await import(/* @vite-ignore */ cuaModulePath('node-backend.js')) as NodeBackendModule
    const client = await import(/* @vite-ignore */ cuaModulePath('broker.js')) as BrokerClientModule
    return {
      startBrokerServer: server.startBrokerServer,
      createNodeAutomationBackend: backend.createNodeAutomationBackend,
      mintBrokerSocketPath: client.mintBrokerSocketPath,
    }
  })()
  modules.catch(() => { modules = null })
  return modules
}

/** 代理后端：人工接管时拦截输入；只记录有副作用的动作，不记录观察调用。 */
export function guardBackend(sessionId: string, backend: CuaBackend): CuaBackend {
  return new Proxy(backend, {
    get(target, prop, receiver) {
      if (typeof prop !== 'string') return Reflect.get(target, prop, receiver)
      const original = Reflect.get(target, prop, receiver)
      if (typeof original !== 'function') return original
      return async (params?: Record<string, unknown>) => {
        const at = Date.now()
        const point = normalizePoint(prop, params)
        const tracked = !OBSERVE_METHODS.has(prop) && !SAFE_METHODS.has(prop)
        if (!isMethodAllowedDuringHuman(prop) && isHumanControl(sessionId)) {
          if (tracked) recordAction(sessionId, { at, method: prop, ...point, ok: false, reason: 'human-control' })
          const error = new Error(`human control: ${prop} blocked`) as Error & { code?: string }
          error.code = 'not_authorized'
          throw error
        }
        try {
          const result = await original.call(target, params)
          if (tracked) recordAction(sessionId, { at, method: prop, ...point, ok: true })
          return result
        } catch (e) {
          if (tracked) recordAction(sessionId, { at, method: prop, ...point, ok: false, reason: e instanceof Error ? e.message : String(e) })
          throw e
        }
      }
    },
  })
}

export function cuaBrokerHostFor(sessionId: string): CuaBrokerHandle {
  const id = String(sessionId || '').trim()
  const cached = handles.get(id)
  if (cached) return cached
  const handle: CuaBrokerHandle = {
    get transport() {
      const host = hosts.get(id)
      return host ? { socket: host.socket, authority: host.authority, pid: null } : null
    },
    async start() {
      const existing = hosts.get(id)
      if (existing) return { socket: existing.socket, authority: existing.authority, pid: null }
      const pending = starting.get(id)
      if (pending) return pending
      const p = (async () => {
        const mod = await loadModules()
        const socket = mod.mintBrokerSocketPath()
        const backend = guardBackend(id, mod.createNodeAutomationBackend())
        const server = await mod.startBrokerServer({ socketPath: socket, backend })
        hosts.set(id, { socket, authority: 'node-backend', stop: () => server.stop() })
        return { socket, authority: 'node-backend', pid: null }
      })()
      starting.set(id, p)
      try { return await p } finally { starting.delete(id) }
    },
    async stop() {
      const host = hosts.get(id)
      if (!host) return
      hosts.delete(id)
      await host.stop()
    },
    async health() {
      const host = hosts.get(id)
      if (!host) return { ok: false, detail: 'not started' }
      try {
        const call = await loadBrokerCall()
        await call({ socketPath: host.socket, method: 'health', timeoutMs: 5000 })
        return { ok: true }
      } catch (e) {
        return { ok: false, detail: e instanceof Error ? e.message : String(e) }
      }
    },
  }
  handles.set(id, handle)
  return handle
}

/** 兼容入口：默认会话。旧调用方（status/测试）继续可用。 */
export function cuaBrokerHost(): CuaBrokerHandle {
  return cuaBrokerHostFor('__default__')
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `npx vitest run custom/server/cua/__tests__/broker-gate.test.ts`
Expected: PASS（2 例，遍历 `NODE_BACKEND_METHODS`）。

- [ ] **Step 5: 跑类型检查**

Run: `npm run typecheck:harness`
Expected: 通过；若 `Proxy` 的 `get` 返回类型报错，把 `guardBackend` 的返回断言为 `CuaBackend`。

- [ ] **Step 6: 提交**

```bash
git add custom/server/cua/broker.ts custom/server/cua/__tests__/broker-gate.test.ts
git commit -m "feat(cua): 每会话 broker 与人工接管输入闸"
```

---

### Task 4: 策略迁移与三个 REST 端点

**Files:**
- Modify: `custom/server/cua/policy.ts`
- Modify: `custom/server/controllers/ide/native-routes.ts`
- Test: `custom/server/cua/__tests__/policy.test.ts`
- Test: `custom/server/cua/__tests__/gate.test.ts`
- Test: `custom/server/cua/__tests__/rest.test.ts`
- Test: `custom/server/cua/__tests__/rest-scene.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `getControl`、`takeOver`、`release`、`ControlStateUnreadableError`；Task 2 的 `captureFrame`、`recentActions`、`readPermissions`、`readDisplay`；Task 3 的 `cuaBrokerHostFor`。
- Produces: `setSessionBroker(sessionId, transport | null)`、`sessionBroker(sessionId)`、`readPolicy()`（扩展 `brokers`）；`GET /api/ide/cua/session/:id/scene`、`POST .../takeover`、`POST .../release`。

- [ ] **Step 1: 改 policy.ts**

在 `CuaPolicyFile` 加 `brokers`，`emptyPolicy` 加空映射，`readPolicy` 解析 `brokers`，并新增两个函数：

```ts
interface CuaPolicyFile {
  version: 1
  sessions: Record<string, boolean>
  brokers: Record<string, CuaBrokerSection>
  /** 旧版全局 broker：只读展示，不再注入 env */
  broker?: CuaBrokerSection | null
}

function emptyPolicy(): CuaPolicyFile {
  return { version: 1, sessions: {}, brokers: {} }
}

// readPolicy 内：在解析 sessions 后加
const brokers: Record<string, CuaBrokerSection> = {}
for (const [k, v] of Object.entries((parsed.brokers ?? {}) as Record<string, unknown>)) {
  if (!v || typeof v !== 'object') continue
  const b = v as { socket?: unknown; authority?: unknown; startedAt?: unknown }
  if (typeof b.socket !== 'string' || typeof b.authority !== 'string') continue
  brokers[k] = { socket: b.socket, authority: b.authority, startedAt: Number(b.startedAt) || 0 }
}
return { version: 1, sessions, brokers, broker }

export function setSessionBroker(
  sessionId: string,
  t: { socket: string; authority: string } | null,
): void {
  const id = String(sessionId || '').trim()
  if (!id) return
  const policy = readPolicy()
  if (t) policy.brokers[id] = { socket: t.socket, authority: t.authority, startedAt: Date.now() }
  else delete policy.brokers[id]
  try { writePolicy(policy) } catch { /* 写失败保持旧值；spawn 侧 fail-closed 兜底 */ }
}

export function sessionBroker(sessionId: string): CuaBrokerSection | null {
  const id = String(sessionId || '').trim()
  return readPolicy().brokers[id] ?? null
}
```

把 `cuaEnvForSession` 改为只认本会话 broker：

```ts
export function cuaEnvForSession(sessionId: string | null | undefined): Record<string, string> {
  if (!isSessionCuaEnabled(sessionId)) return { [CUA_DISABLE_ENV]: '1' }
  const t = sessionBroker(sessionId as string)
  if (!t?.socket || !t?.authority) return { [CUA_DISABLE_ENV]: '1' }
  return {
    ZCODE_CUA_PERMISSION_BROKER_SOCKET: t.socket,
    ZCODE_CUA_PLUGIN_AUTHORITY: t.authority,
  }
}
```

- [ ] **Step 2: 改 native-routes.ts 的 CUA GET/PUT 与 status**

把 `handleCuaSessionGet` 改为同时回报本会话 broker 是否就绪（旧全局 broker 不再注入 env，UI 据此提示重新开启）：

```ts
async function handleCuaSessionGet(ctx: Context, sessionId: string): Promise<void> {
  ctx.set('Cache-Control', 'no-store')
  ctx.body = {
    ok: true,
    sessionId,
    enabled: isSessionCuaEnabled(sessionId),
    brokerReady: Boolean(sessionBroker(sessionId)),
  }
}
```

在 `handleCuaSessionPut` 中把 `cuaBrokerHost().start()` + `setBrokerTransport` 改为：

```ts
let brokerError: string | undefined
if (body.enabled) {
  try {
    const t = await cuaBrokerHostFor(sessionId).start()
    setSessionBroker(sessionId, { socket: t.socket, authority: t.authority })
  } catch (e) {
    brokerError = e instanceof Error ? e.message : String(e)
  }
} else {
  try {
    await cuaBrokerHostFor(sessionId).stop()
  } catch { /* 停止失败不阻断关闭；env 注入已关闭 */ }
  setSessionBroker(sessionId, null)
}
const enabled = setSessionCua(sessionId, body.enabled && !brokerError)
```

在 `handleCuaStatus` 中把 broker 段改为「有会话 broker 就探第一个，否则探旧全局」：

```ts
const { cuaAvailability, brokerTransport, readPolicy } = await import('../../cua/policy')
const availability = cuaAvailability()
const policy = readPolicy()
const legacy = policy.broker ?? null
const sessionIds = Object.keys(policy.brokers)
let brokerHealthy = false
let brokerDetail = 'not started'
if (sessionIds.length > 0) {
  const h = await cuaBrokerHostFor(sessionIds[0]).health()
  brokerHealthy = h.ok
  brokerDetail = h.ok ? 'ok' : (h.detail ?? 'unhealthy')
} else if (legacy) {
  try {
    const h = await cuaBrokerHost().health()
    brokerHealthy = h.ok
    brokerDetail = h.ok ? 'ok' : (h.detail ?? 'unhealthy')
  } catch (e) {
    brokerDetail = e instanceof Error ? e.message : String(e)
  }
}
ctx.body = {
  ok: true,
  ...availability,
  broker: legacy ? { authority: legacy.authority, healthy: brokerHealthy, detail: brokerDetail } : null,
  sessionsWithBroker: sessionIds.length,
  note: availability.available
    ? '官方 computer-use 插件已 seed；开启会话时自动拉起该会话的 broker（Node 后端，003/006 协议对齐）'
    : '插件缓存未 seed：跑一次 zcode plugins list（或桌面端装一次插件）后可用',
}
```

- [ ] **Step 3: 加三个端点与 handler**

在 `ideNativeRoutes` 的 CUA session PUT 分支之后加：

```ts
const cuaSceneMatch = path.match(/^\/api\/ide\/cua\/session\/([^/]+)\/(scene|takeover|release)$/)
if (cuaSceneMatch) {
  const id = decodeURIComponent(cuaSceneMatch[1]!)
  const action = cuaSceneMatch[2]
  if (method === 'GET' && action === 'scene') { await handleCuaSceneGet(ctx, id); return }
  if (method === 'POST' && action === 'takeover') { await handleCuaTakeover(ctx, id); return }
  if (method === 'POST' && action === 'release') { await handleCuaRelease(ctx, id); return }
}
```

在文件底部（`handleCuaSessionPut` 之后）加：

```ts
async function handleCuaSceneGet(ctx: Context, sessionId: string): Promise<void> {
  ctx.set('Cache-Control', 'no-store')
  const wantFrame = String((ctx.query as Record<string, unknown>)?.frame ?? '1') !== '0'
  const socket = sessionBroker(sessionId)?.socket ?? null
  if (!isSessionCuaEnabled(sessionId)) {
    ok(ctx, {
      sessionId, available: false, reason: 'cua-disabled', actions: [],
      control: getControl(sessionId), permissions: null, display: null,
      notes: ['先开启本会话的电脑操作'],
    })
    return
  }
  const [frame, permissions, display] = await Promise.all([
    wantFrame ? captureFrame(sessionId, { socket }) : Promise.resolve(null),
    readPermissions(sessionId, { socket }),
    readDisplay(sessionId, { socket }),
  ])
  ok(ctx, {
    sessionId,
    available: frame?.available ?? false,
    ...(frame?.available ? {
      frame: {
        dataUrl: frame.dataUrl, bytes: frame.bytes, capturedAt: frame.capturedAt,
        cached: frame.cached === true,
      },
    } : {}),
    ...(frame?.reason ? { reason: frame.reason } : (!wantFrame ? { reason: 'frame-not-requested' } : {})),
    actions: recentActions(sessionId, 20),
    control: getControl(sessionId),
    permissions,
    display,
    notes: [
      '全屏截图，可能包含 AIStudio 自身窗口',
      '动作点是最近动作位置，不是实时系统光标',
    ],
  })
}

async function handleCuaTakeover(ctx: Context, sessionId: string): Promise<void> {
  await handleCuaControlChange(ctx, sessionId, 'takeover')
}

async function handleCuaRelease(ctx: Context, sessionId: string): Promise<void> {
  await handleCuaControlChange(ctx, sessionId, 'release')
}

async function handleCuaControlChange(
  ctx: Context,
  sessionId: string,
  kind: 'takeover' | 'release',
): Promise<void> {
  ctx.set('Cache-Control', 'no-store')
  if (!isSessionCuaEnabled(sessionId)) {
    fail(ctx, 409, 'CUA 未开启，不能接管或交还', { code: 'cua-disabled' })
    return
  }
  let actor: { username: string }
  try {
    actor = requireAuthenticatedActor(ctx)
  } catch (e) {
    fail(ctx, 401, e instanceof Error ? e.message : String(e), { code: 'authenticated_actor_required' })
    return
  }
  const body = (ctx.request.body ?? {}) as { reason?: unknown }
  const reason = typeof body.reason === 'string' && body.reason.trim()
    ? body.reason.trim().slice(0, 200)
    : (kind === 'takeover' ? 'manual takeover' : 'hand back')
  try {
    const result = kind === 'takeover'
      ? takeOver(sessionId, actor.username, reason)
      : release(sessionId, actor.username, reason)
    ok(ctx, {
      sessionId,
      control: result.entry,
      already: result.already,
      ...(result.warning ? { warnings: [result.warning] } : {}),
    })
  } catch (e) {
    if (e instanceof ControlStateUnreadableError) {
      fail(ctx, 409, '控制态不可读，已保持阻断', { code: 'control-state-unreadable' })
      return
    }
    fail(ctx, 500, e instanceof Error ? e.message : String(e), { code: 'control-transition-failed' })
  }
}
```

在文件头加静态 import（**必须静态**：vitest 的动态 import 不进 mock 注册表，`rest-scene.test.ts` 的 `vi.mock('../../cua/scene')` 只有静态 import 才拦得住）：

```ts
import { fail, ok } from '../../lib/http'
import { cuaBrokerHost, cuaBrokerHostFor } from '../../cua/broker'
import { ControlStateUnreadableError, getControl, release, takeOver } from '../../cua/control'
import { isSessionCuaEnabled, readPolicy, sessionBroker, setSessionBroker, setSessionCua } from '../../cua/policy'
import { captureFrame, readDisplay, readPermissions, recentActions } from '../../cua/scene'
import { requireAuthenticatedActor } from '../../approval-inbox/human-gate'
```

- [ ] **Step 4: 更新 policy/gate/rest 测试**

`policy.test.ts` 把 `setBrokerTransport` 的用例改成 `setSessionBroker`：

```ts
const { isSessionCuaEnabled, setSessionCua, cuaEnvForSession, cuaAvailability, CUA_DISABLE_ENV, setSessionBroker, sessionBroker } =
  policy as typeof import('../policy')

it('开启但无本会话 broker → 仍 fail-closed；配对后注入本会话 socket；关闭回落', () => {
  expect(setSessionCua('s1', true)).toBe(true)
  expect(cuaEnvForSession('s1')).toEqual({ [CUA_DISABLE_ENV]: '1' })
  setSessionBroker('s1', { socket: '/tmp/s1.sock', authority: 'node-backend' })
  expect(sessionBroker('s1')).toMatchObject({ socket: '/tmp/s1.sock', authority: 'node-backend' })
  expect(cuaEnvForSession('s1')).toEqual({
    ZCODE_CUA_PERMISSION_BROKER_SOCKET: '/tmp/s1.sock',
    ZCODE_CUA_PLUGIN_AUTHORITY: 'node-backend',
  })
  setSessionBroker('s1', null)
  expect(cuaEnvForSession('s1')).toEqual({ [CUA_DISABLE_ENV]: '1' })
})

it('旧全局 broker 不再注入 env（安全边界：无法按会话区分）', () => {
  setSessionCua('s1', true)
  setBrokerTransport({ socket: '/tmp/global.sock', authority: 'node-backend' })
  expect(cuaEnvForSession('s1')).toEqual({ [CUA_DISABLE_ENV]: '1' })
  setBrokerTransport(null)
})
```

`gate.test.ts` 把两处 `setBrokerTransport({...})` 改成 `setSessionBroker('sess-open', {...})`；导入同步改。

`rest.test.ts` 把 PUT 用例的桩改为 `cuaBrokerHostFor`，断言改 `sessionBroker`：

```ts
const { setSessionBroker, sessionBroker, cuaEnvForSession } = await import('../../cua/policy')
const { cuaBrokerHostFor } = await import('../../cua/broker')
;(cuaBrokerHostFor('s1') as unknown as { start: () => Promise<{ socket: string; authority: string }> }).start =
  async () => ({ socket: '/tmp/stub-cua.sock', authority: 'node-backend' })
const put = await req('PUT', '/api/ide/cua/session/s1', { enabled: true })
expect(put.body).toMatchObject({ ok: true, sessionId: 's1', enabled: true })
expect(sessionBroker('s1')).toMatchObject({ socket: '/tmp/stub-cua.sock', authority: 'node-backend' })
expect(cuaEnvForSession('s1')).toEqual({
  ZCODE_CUA_PERMISSION_BROKER_SOCKET: '/tmp/stub-cua.sock',
  ZCODE_CUA_PLUGIN_AUTHORITY: 'node-backend',
})
const off = await req('PUT', '/api/ide/cua/session/s1', { enabled: false })
expect(off.body.enabled).toBe(false)
expect(sessionBroker('s1')).toBeNull()
expect(cuaEnvForSession('s1')).toEqual({ ZCODE_CUA_DISABLE: '1' })
```

- [ ] **Step 5: 写 rest-scene 测试**

```ts
// custom/server/cua/__tests__/rest-scene.test.ts
// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'cua-rest-scene-'))
process.env.IDE_CUA_POLICY_FILE = join(dir, 'policy.json')
process.env.IDE_CUA_CONTROL_FILE = join(dir, 'control.json')
process.env.IDE_CUA_CONTROL_AUDIT = join(dir, 'control.jsonl')

const sceneMock = vi.hoisted(() => ({
  captureFrame: vi.fn(async () => ({
    available: true,
    dataUrl: 'data:image/png;base64,aGVsbG8=',
    bytes: 5,
    capturedAt: 1,
    cached: false,
  })),
  recentActions: vi.fn(() => [{ at: 1, method: 'left_click', x: 10, y: 20, ok: true }]),
  readPermissions: vi.fn(async () => ({ accessibility: 'granted', screenRecording: 'granted' })),
  readDisplay: vi.fn(async () => ({ id: 1, name: 'Display 1', resolution: '100 x 100' })),
}))
vi.mock('../../cua/scene', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../cua/scene')>()
  return { ...actual, ...sceneMock }
})

const { ideNativeRoutes } = await import('../../controllers/ide/native-routes')
const { setSessionCua, setSessionBroker } = await import('../policy')

interface FakeCtx {
  method: string
  path: string
  query: Record<string, string>
  request: { body?: Record<string, unknown> }
  state: Record<string, unknown>
  status: number
  body: unknown
  set(k: string, v: string): void
}

function ctxOf(method: string, path: string, body?: Record<string, unknown>): FakeCtx {
  const url = new URL(path, 'http://x')
  return {
    method, path: url.pathname,
    query: Object.fromEntries(url.searchParams),
    request: { body },
    state: {},
    status: 200, body: undefined,
    set() { /* headers not asserted */ },
  }
}

async function call(method: string, path: string, body?: Record<string, unknown>): Promise<FakeCtx> {
  const ctx = ctxOf(method, path, body)
  await (ideNativeRoutes() as any)(ctx, async () => { /* next */ })
  return ctx
}

function resetPolicy(): void {
  writeFileSync(process.env.IDE_CUA_POLICY_FILE!, JSON.stringify({ version: 1, sessions: {}, brokers: {} }))
  writeFileSync(process.env.IDE_CUA_CONTROL_FILE!, JSON.stringify({ version: 1, sessions: {} }))
  writeFileSync(process.env.IDE_CUA_CONTROL_AUDIT!, '')
}

beforeEach(() => {
  resetPolicy()
  vi.clearAllMocks()
  sceneMock.captureFrame.mockResolvedValue({
    available: true, dataUrl: 'data:image/png;base64,aGVsbG8=', bytes: 5, capturedAt: 1, cached: false,
  })
  delete process.env.AISTUDIO_LOCAL_OPERATOR
})

afterEach(() => { delete process.env.AISTUDIO_LOCAL_OPERATOR })

describe('CUA 现场/接管端点', () => {
  it('CUA 未开启 → scene 返回 cua-disabled，不抓帧', async () => {
    const r = await call('GET', '/api/ide/cua/session/s1/scene')
    expect(r.status).toBe(200)
    expect(r.body).toMatchObject({ ok: true, available: false, reason: 'cua-disabled' })
    expect(sceneMock.captureFrame).not.toHaveBeenCalled()
  })

  it('开启后 scene 返回帧、动作、控制态与权限', async () => {
    setSessionCua('s1', true)
    setSessionBroker('s1', { socket: '/tmp/x.sock', authority: 'node-backend' })
    const r = await call('GET', '/api/ide/cua/session/s1/scene')
    expect(r.body).toMatchObject({
      ok: true, available: true,
      frame: { dataUrl: 'data:image/png;base64,aGVsbG8=', bytes: 5, capturedAt: 1 },
      control: { owner: 'agent' },
      permissions: { accessibility: 'granted', screenRecording: 'granted' },
      display: { id: 1, resolution: '100 x 100' },
    })
    expect(sceneMock.captureFrame).toHaveBeenCalledWith('s1', { socket: '/tmp/x.sock' })
  })

  it('frame=0 只读控制态，不抓帧', async () => {
    setSessionCua('s1', true)
    setSessionBroker('s1', { socket: '/tmp/x.sock', authority: 'node-backend' })
    const r = await call('GET', '/api/ide/cua/session/s1/scene?frame=0')
    expect(r.body).toMatchObject({ ok: true, available: false, reason: 'frame-not-requested' })
    expect(sceneMock.captureFrame).not.toHaveBeenCalled()
  })

  it('接管未认证 → 401，不改控制态', async () => {
    setSessionCua('s1', true)
    const r = await call('POST', '/api/ide/cua/session/s1/takeover', { reason: 'captcha' })
    expect(r.status).toBe(401)
    expect(r.body).toMatchObject({ ok: false, code: 'authenticated_actor_required' })
  })

  it('认证后 takeover → human；release → agent', async () => {
    setSessionCua('s1', true)
    setSessionBroker('s1', { socket: '/tmp/x.sock', authority: 'node-backend' })
    process.env.AISTUDIO_LOCAL_OPERATOR = 'tester'
    const take = await call('POST', '/api/ide/cua/session/s1/takeover', { reason: 'captcha' })
    expect(take.body).toMatchObject({ ok: true, control: { owner: 'human', actor: 'tester', reason: 'captcha' } })
    const release = await call('POST', '/api/ide/cua/session/s1/release', { reason: 'done' })
    expect(release.body).toMatchObject({ ok: true, control: { owner: 'agent', actor: 'tester', reason: 'done' } })
  })

  it('控制态损坏 → takeover 409；scene 返回 unreadable 的 human 投影', async () => {
    setSessionCua('s1', true)
    setSessionBroker('s1', { socket: '/tmp/x.sock', authority: 'node-backend' })
    process.env.AISTUDIO_LOCAL_OPERATOR = 'tester'
    writeFileSync(process.env.IDE_CUA_CONTROL_FILE!, '{broken')
    const take = await call('POST', '/api/ide/cua/session/s1/takeover')
    expect(take.status).toBe(409)
    expect(take.body).toMatchObject({ ok: false, code: 'control-state-unreadable' })
    const scene = await call('GET', '/api/ide/cua/session/s1/scene?frame=0')
    expect(scene.body).toMatchObject({ ok: true, control: { owner: 'human', unreadable: true } })
  })
})
```

- [ ] **Step 6: 跑测试**

Run: `npx vitest run custom/server/cua/__tests__/policy.test.ts custom/server/cua/__tests__/gate.test.ts custom/server/cua/__tests__/rest.test.ts custom/server/cua/__tests__/rest-scene.test.ts`
Expected: PASS。若 `rest-scene` 的 `vi.mock('../../cua/scene')` 未生效，把 `native-routes.ts` 对 scene 的 import 保持静态（不要改成 handler 内动态 import）。

- [ ] **Step 7: 提交**

```bash
git add custom/server/cua/policy.ts custom/server/controllers/ide/native-routes.ts \
  custom/server/cua/__tests__/policy.test.ts custom/server/cua/__tests__/gate.test.ts \
  custom/server/cua/__tests__/rest.test.ts custom/server/cua/__tests__/rest-scene.test.ts
git commit -m "feat(cua): 会话级 broker 策略与现场/接管 REST 端点"
```

---

### Task 5: 场景面板与客户端 API

**Files:**
- Modify: `custom/client/ide/api/cua.ts`
- Modify: `custom/client/ide/i18n.ts`
- Create: `custom/client/ide/components/IdeCuaScene.vue`
- Test: `custom/client/ide/__tests__/cua-scene.test.ts`

**Interfaces:**
- Consumes: Task 4 的三个端点。
- Produces: `CuaControl`、`CuaSceneFrame`、`CuaSceneAction`、`CuaDisplay`、`CuaSceneResponse`、`ideCuaApi.scene(sessionId, { frame?: boolean })`、`ideCuaApi.takeover(sessionId, reason?)`、`ideCuaApi.release(sessionId, reason?)`；`IdeCuaScene` 组件（props `sessionId`、`poll`、`pollMs`；事件 `control-change`）。

- [ ] **Step 1: 写失败测试**

```ts
// custom/client/ide/__tests__/cua-scene.test.ts
// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const scene = {
  ok: true, sessionId: 's1', available: true,
  frame: { dataUrl: 'data:image/png;base64,aGVsbG8=', bytes: 5, capturedAt: 1, cached: false },
  actions: [{ at: 1, method: 'left_click', x: 10, y: 20, ok: true }],
  control: { owner: 'agent', since: 0, actor: 'system', reason: 'default' },
  permissions: { accessibility: 'granted', screenRecording: 'granted' },
  display: { id: 1, name: 'Display 1', resolution: '100 x 100' },
  notes: [],
}
const api = vi.hoisted(() => ({
  scene: vi.fn(async () => scene),
  takeover: vi.fn(async () => ({ ok: true, sessionId: 's1', control: { owner: 'human', since: 2, actor: 'tester', reason: 'manual' } })),
  release: vi.fn(async () => ({ ok: true, sessionId: 's1', control: { owner: 'agent', since: 3, actor: 'tester', reason: 'hand back' } })),
}))
vi.mock('../api/cua', () => ({ ideCuaApi: api }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ locale: { value: 'zh' } }) }))

import IdeCuaScene from '../components/IdeCuaScene.vue'

beforeEach(() => {
  vi.clearAllMocks()
  api.scene.mockResolvedValue(scene)
})

describe('IdeCuaScene', () => {
  it('渲染帧、控制态与动作', async () => {
    const w = mount(IdeCuaScene, { props: { sessionId: 's1', poll: false } })
    await flushPromises()
    expect(w.find('[data-testid="cua-scene-frame"]').exists()).toBe(true)
    expect(w.find('[data-testid="cua-scene-control"]').text()).toContain('Agent 控制中')
    expect(w.find('[data-testid="cua-scene-action"]').exists()).toBe(true)
    expect(api.scene).toHaveBeenCalledWith('s1', { frame: true })
  })

  it('接管调用 API 并更新控制态', async () => {
    const w = mount(IdeCuaScene, { props: { sessionId: 's1', poll: false } })
    await flushPromises()
    await w.find('[data-testid="cua-scene-takeover"]').trigger('click')
    await flushPromises()
    expect(api.takeover).toHaveBeenCalledWith('s1', 'scene panel')
    expect(w.find('[data-testid="cua-scene-control"]').text()).toContain('人工接管中')
  })

  it('帧不可用显示原因，不渲染假图', async () => {
    api.scene.mockResolvedValueOnce({
      ...scene, available: false, reason: 'screen-recording-denied', frame: undefined,
    })
    const w = mount(IdeCuaScene, { props: { sessionId: 's1', poll: false } })
    await flushPromises()
    expect(w.find('[data-testid="cua-scene-frame"]').exists()).toBe(false)
    expect(w.text()).toContain('未授权屏幕录制')
  })
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run custom/client/ide/__tests__/cua-scene.test.ts`
Expected: FAIL，报组件/模块不存在。

- [ ] **Step 3: 扩 client API**

```ts
// custom/client/ide/api/cua.ts
// 先给现有 CuaSessionState 加 brokerReady?: boolean（旧全局 broker 不再注入 env 时 UI 提示重新开启）
export interface CuaControl {
  owner: 'agent' | 'human'
  since: number
  actor: string
  reason: string
  unreadable?: boolean
}
export interface CuaSceneFrame { dataUrl: string; bytes?: number; capturedAt?: number; cached: boolean }
export interface CuaSceneAction {
  at: number; method: string; x: number | null; y: number | null
  toX?: number | null; toY?: number | null; ok: boolean; reason?: string
}
export interface CuaDisplay { id: number; name: string; resolution: string | null }
export interface CuaSceneResponse {
  ok: boolean
  sessionId: string
  available: boolean
  reason?: string
  frame?: CuaSceneFrame
  actions: CuaSceneAction[]
  control: CuaControl
  permissions?: { accessibility: string; screenRecording: string } | null
  display?: CuaDisplay | null
  notes?: string[]
}
export interface CuaControlResponse {
  ok: boolean
  sessionId: string
  control: CuaControl
  already?: boolean
  warnings?: string[]
}

export const ideCuaApi = {
  status(): Promise<CuaStatus> { return request<CuaStatus>('/api/ide/cua/status') },
  session(sessionId: string): Promise<CuaSessionState> {
    return request<CuaSessionState>(`/api/ide/cua/session/${encodeURIComponent(sessionId)}`)
  },
  setSession(sessionId: string, enabled: boolean): Promise<CuaSessionState> {
    return request<CuaSessionState>(`/api/ide/cua/session/${encodeURIComponent(sessionId)}`, {
      method: 'PUT',
      body: JSON.stringify({ enabled }),
    })
  },
  scene(sessionId: string, opts: { frame?: boolean } = {}): Promise<CuaSceneResponse> {
    const suffix = opts.frame === false ? '?frame=0' : ''
    return request<CuaSceneResponse>(`/api/ide/cua/session/${encodeURIComponent(sessionId)}/scene${suffix}`)
  },
  takeover(sessionId: string, reason?: string): Promise<CuaControlResponse> {
    return request<CuaControlResponse>(`/api/ide/cua/session/${encodeURIComponent(sessionId)}/takeover`, {
      method: 'POST',
      body: JSON.stringify(reason ? { reason } : {}),
    })
  },
  release(sessionId: string, reason?: string): Promise<CuaControlResponse> {
    return request<CuaControlResponse>(`/api/ide/cua/session/${encodeURIComponent(sessionId)}/release`, {
      method: 'POST',
      body: JSON.stringify(reason ? { reason } : {}),
    })
  },
}
```

- [ ] **Step 4: 加 i18n 文案**

在 `custom/client/ide/i18n.ts` 的 zh `cua` 块补：

```ts
sceneTitle: '电脑操作现场', evidenceTitle: '截图证据',
takeover: '接管', release: '交还',
agentControl: 'Agent 控制中', humanControl: '人工接管中', controlUnreadable: '控制态不可读',
refresh: '刷新', pureCapture: '纯净抓帧', openWindow: '在新窗口打开', openWindowCopied: '新窗口被拦截，链接已复制',
actionsTitle: '最近动作', noActions: '还没有动作记录',
disabled: '先开启本会话的电脑操作', screenDenied: '未授权屏幕录制：系统设置 → 隐私与安全性 → 屏幕录制',
brokerDown: 'CUA 服务未启动', frameTimeout: '截图超时', unsupported: '当前平台不支持截图',
noFrame: '暂无画面', needSession: '先选择一个会话',
limitNote: '全屏截图可能含本面板；动作点是最近位置，不是实时光标。',
```

en `cua` 块补对应英文：

```ts
sceneTitle: 'Computer-use scene', evidenceTitle: 'Screenshot evidence',
takeover: 'Take over', release: 'Hand back',
agentControl: 'Agent in control', humanControl: 'Human in control', controlUnreadable: 'Control state unreadable',
refresh: 'Refresh', pureCapture: 'Clean capture', openWindow: 'Open in new window', openWindowCopied: 'Popup blocked; link copied',
actionsTitle: 'Recent actions', noActions: 'No actions yet',
disabled: 'Turn on computer use for this session first', screenDenied: 'Screen Recording not granted: System Settings → Privacy & Security → Screen Recording',
brokerDown: 'CUA service not started', frameTimeout: 'Screenshot timed out', unsupported: 'Screenshot unsupported on this platform',
noFrame: 'No frame', needSession: 'Select a session first',
limitNote: 'Full-screen capture may include this panel; points are the latest action position, not a live cursor.',
```

同时在 `composer` 块补工具条文案（zh/en）：

```ts
cuaTakeover: '接管', cuaRelease: '交还', cuaHumanBanner: '人工接管中，Agent 电脑操作已阻断',
cuaTakeoverTip: '接管电脑操作：接管期间 Agent 的鼠标/键盘动作会被服务端拒绝；交还后恢复。',
```

- [ ] **Step 5: 实现 IdeCuaScene.vue**

```vue
<script setup lang="ts">
// 现场面板：按需抓帧 + 动作坐标叠加 + 控制条 + 动作列表。
// 轮询默认 1s；frame=0 只读控制态（工具条用），本组件始终要帧。
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { ideCuaApi, type CuaControl, type CuaSceneResponse } from '../api/cua'
import { IDE_LOCAL_TEXT, ideLocaleOf } from '../i18n'

const props = withDefaults(defineProps<{ sessionId: string; poll?: boolean; pollMs?: number }>(), {
  poll: true, pollMs: 1000,
})
const emit = defineEmits<{ (e: 'control-change', control: CuaControl): void }>()
const { locale } = useI18n()
const tx = computed(() => IDE_LOCAL_TEXT[ideLocaleOf(locale)].cua)

const scene = ref<CuaSceneResponse | null>(null)
const loading = ref(false)
const busy = ref(false)
const error = ref('')
const pure = ref(false)
const hidden = ref(false)
const imgEl = ref<HTMLImageElement | null>(null)
const canvasEl = ref<HTMLCanvasElement | null>(null)
const imgLoaded = ref(false)
let timer: ReturnType<typeof setInterval> | null = null

const frameSrc = computed(() => scene.value?.frame?.dataUrl ?? '')
const control = computed<CuaControl>(() => scene.value?.control ?? { owner: 'agent', since: 0, actor: 'system', reason: 'default' })
const human = computed(() => control.value.owner === 'human')
const actions = computed(() => scene.value?.actions ?? [])
const available = computed(() => Boolean(scene.value?.available && frameSrc.value))
const reasonText = computed(() => {
  const reason = scene.value?.reason
  if (!reason) return tx.value.noFrame
  const map: Record<string, string> = {
    'cua-disabled': tx.value.disabled,
    'screen-recording-denied': tx.value.screenDenied,
    'broker-unavailable': tx.value.brokerDown,
    'screenshot-timeout': tx.value.frameTimeout,
    'unsupported-platform': tx.value.unsupported,
    'screenshot-failed': tx.value.noFrame,
  }
  return map[reason] ?? reason
})
const controlText = computed(() =>
  control.value.unreadable ? tx.value.controlUnreadable : human.value ? tx.value.humanControl : tx.value.agentControl,
)

async function fetchScene(): Promise<void> {
  if (!props.sessionId || loading.value) return
  loading.value = true
  error.value = ''
  try {
    if (pure.value) {
      hidden.value = true
      await new Promise((r) => setTimeout(r, 150))
    }
    scene.value = await ideCuaApi.scene(props.sessionId, { frame: true })
    imgLoaded.value = false
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    hidden.value = false
    loading.value = false
  }
}

async function toggleControl(): Promise<void> {
  if (!props.sessionId || busy.value) return
  busy.value = true
  error.value = ''
  try {
    const r = human.value
      ? await ideCuaApi.release(props.sessionId, 'scene panel')
      : await ideCuaApi.takeover(props.sessionId, 'scene panel')
    if (scene.value) scene.value = { ...scene.value, control: r.control }
    emit('control-change', r.control)
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    busy.value = false
  }
}

function openWindow(): void {
  // 保留 hash 路由；query 只是提示，IDE 未消费时用户仍可在新窗口手动开 CUA 浮窗
  const url = new URL(window.location.href)
  url.searchParams.set('cuaScene', props.sessionId)
  const href = url.toString()
  const win = window.open(href, '_blank', 'width=900,height=700')
  if (!win) {
    void navigator.clipboard?.writeText(href).catch(() => undefined)
    error.value = tx.value.openWindowCopied
  }
}

function onImgLoad(): void {
  imgLoaded.value = true
  drawOverlay()
}

function scaleOf(): number {
  const width = imgEl.value?.naturalWidth ?? 0
  const resolution = scene.value?.display?.resolution ?? ''
  const m = /(\d+)\s*[x×]\s*(\d+)/i.exec(resolution)
  const logical = m ? Number(m[1]) : 0
  return width > 0 && logical > 0 ? width / logical : 1
}

function drawOverlay(): void {
  const canvas = canvasEl.value
  const img = imgEl.value
  if (!canvas || !img || !img.naturalWidth) return
  canvas.width = img.naturalWidth
  canvas.height = img.naturalHeight
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  const scale = scaleOf()
  const pts = actions.value.filter(a => a.x != null && a.y != null).slice(-12)
  ctx.strokeStyle = 'rgba(255, 170, 60, 0.9)'
  ctx.fillStyle = 'rgba(255, 170, 60, 0.9)'
  ctx.lineWidth = Math.max(2, canvas.width / 640)
  if (pts.length > 1) {
    ctx.beginPath()
    pts.forEach((a, i) => {
      const x = (a.x ?? 0) * scale
      const y = (a.y ?? 0) * scale
      if (i === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    })
    ctx.stroke()
  }
  for (const a of pts) {
    const x = (a.x ?? 0) * scale
    const y = (a.y ?? 0) * scale
    ctx.beginPath()
    ctx.arc(x, y, Math.max(3, canvas.width / 320), 0, Math.PI * 2)
    ctx.fill()
    if (a.toX != null && a.toY != null) {
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(a.toX * scale, a.toY * scale)
      ctx.stroke()
    }
  }
}

watch([() => scene.value, imgLoaded], () => { if (imgLoaded.value) drawOverlay() }, { deep: true })
watch(() => props.sessionId, () => { void fetchScene() })

onMounted(() => {
  void fetchScene()
  if (props.poll) timer = setInterval(() => { void fetchScene() }, Math.max(500, props.pollMs))
})
onUnmounted(() => { if (timer) clearInterval(timer) })
</script>

<template>
  <section class="cua-scene" data-testid="ide-cua-scene">
    <header class="cua-scene__head">
      <span class="cua-scene__control" data-testid="cua-scene-control">{{ controlText }}</span>
      <label class="cua-scene__toggle">
        <input v-model="pure" type="checkbox" data-testid="cua-scene-pure"> {{ tx.pureCapture }}
      </label>
      <button type="button" class="cua-scene__btn" data-testid="cua-scene-refresh" @click="fetchScene">{{ tx.refresh }}</button>
      <button type="button" class="cua-scene__btn" data-testid="cua-scene-open-window" @click="openWindow">{{ tx.openWindow }}</button>
      <button
        type="button"
        class="cua-scene__btn cua-scene__btn--control"
        :class="{ 'is-human': human }"
        data-testid="cua-scene-takeover"
        :disabled="busy || control.unreadable || !sessionId"
        @click="toggleControl"
      >{{ human ? tx.release : tx.takeover }}</button>
    </header>

    <p v-if="!sessionId" class="cua-scene__empty">{{ tx.needSession }}</p>
    <div v-else-if="available" class="cua-scene__frame" :class="{ 'is-hidden': hidden }" data-testid="cua-scene-frame">
      <img ref="imgEl" :src="frameSrc" alt="" @load="onImgLoad">
      <canvas ref="canvasEl" class="cua-scene__overlay" />
      <span v-if="scene?.frame?.capturedAt" class="cua-scene__meta">
        {{ new Date(scene.frame.capturedAt).toLocaleTimeString() }}
        <template v-if="scene.frame.cached"> · cache</template>
      </span>
    </div>
    <p v-else class="cua-scene__empty" data-testid="cua-scene-empty">{{ reasonText }}</p>

    <p v-if="error" class="cua-scene__error" data-testid="cua-scene-error">{{ error }}</p>

    <h4 class="cua-scene__subtitle">{{ tx.actionsTitle }}</h4>
    <ul v-if="actions.length" class="cua-scene__actions" data-testid="cua-scene-actions">
      <li
        v-for="(a, i) in actions.slice(-10)"
        :key="`${a.at}-${i}`"
        class="cua-scene__action"
        :class="{ 'is-blocked': !a.ok }"
        data-testid="cua-scene-action"
      >
        <span class="cua-scene__method">{{ a.method }}</span>
        <span v-if="a.x != null" class="cua-scene__coord">{{ a.x }}, {{ a.y }}</span>
        <span class="cua-scene__time">{{ new Date(a.at).toLocaleTimeString() }}</span>
        <span v-if="!a.ok" class="cua-scene__reason">{{ a.reason }}</span>
      </li>
    </ul>
    <p v-else class="cua-scene__empty">{{ tx.noActions }}</p>
    <p class="cua-scene__note">{{ tx.limitNote }}</p>
  </section>
</template>

<style scoped lang="scss">
.cua-scene { display: flex; flex-direction: column; gap: 6px; }
.cua-scene__head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 10.5px; }
.cua-scene__control { font-weight: 600; color: var(--text-primary); }
.cua-scene__toggle { display: inline-flex; align-items: center; gap: 3px; color: var(--text-muted); }
.cua-scene__btn {
  border: 1px solid var(--border-color); background: transparent; color: var(--text-primary);
  border-radius: 5px; padding: 2px 7px; font-size: 10.5px; cursor: pointer;
}
.cua-scene__btn:hover:not(:disabled) { border-color: var(--primary-color); color: var(--primary-color); }
.cua-scene__btn:disabled { opacity: 0.5; cursor: wait; }
.cua-scene__btn--control.is-human { border-color: var(--ia-stale, #e0a04c); color: var(--ia-stale, #e0a04c); }
.cua-scene__frame { position: relative; border: 1px solid var(--border-color); border-radius: 6px; overflow: hidden; background: var(--bg-secondary); }
.cua-scene__frame.is-hidden { opacity: 0; }
.cua-scene__frame img { display: block; width: 100%; height: auto; }
.cua-scene__overlay { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
.cua-scene__meta {
  position: absolute; right: 4px; bottom: 4px; padding: 1px 5px; border-radius: 4px;
  background: rgba(0, 0, 0, 0.55); color: #fff; font-size: 9.5px;
}
.cua-scene__empty { margin: 0; font-size: 11px; color: var(--text-muted); line-height: 1.5; }
.cua-scene__error { margin: 0; font-size: 11px; color: var(--ia-fail, #e06c75); }
.cua-scene__subtitle { margin: 4px 0 0; font-size: 11px; color: var(--text-primary); }
.cua-scene__actions { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; max-height: 96px; overflow: auto; }
.cua-scene__action { display: flex; gap: 6px; align-items: baseline; font-size: 10px; color: var(--text-muted); }
.cua-scene__action.is-blocked { color: var(--ia-fail, #e06c75); }
.cua-scene__method { font-family: ui-monospace, monospace; color: var(--text-primary); }
.cua-scene__coord { font-family: ui-monospace, monospace; }
.cua-scene__note { margin: 0; font-size: 9.5px; color: var(--text-muted); line-height: 1.4; }
</style>
```

- [ ] **Step 6: 跑测试确认通过**

Run: `npx vitest run custom/client/ide/__tests__/cua-scene.test.ts`
Expected: PASS（3 例）。若 `<img>` 的 `@load` 在 jsdom 不触发，动作叠加不测；断言只查 DOM 存在。

- [ ] **Step 7: 提交**

```bash
git add custom/client/ide/api/cua.ts custom/client/ide/i18n.ts \
  custom/client/ide/components/IdeCuaScene.vue custom/client/ide/__tests__/cua-scene.test.ts
git commit -m "feat(cua): 现场面板与客户端 API"
```

---

### Task 6: 浮窗与工具条接线

**Files:**
- Modify: `custom/client/ide/components/IdeCuaFloat.vue`
- Modify: `custom/client/ide/views/IdeChatPane.vue`
- Modify: `custom/client/ide/views/useIdeChatPane.ts`
- Test: `custom/client/ide/__tests__/ide-float.test.ts`（追加用例与 CUA API mock）

**Interfaces:**
- Consumes: Task 5 的 `IdeCuaScene`、`ideCuaApi.scene/takeover/release`、`CuaControl`。
- Produces: `useIdeChatPane()` 返回 `cuaControl`、`toggleCuaControl`；工具条按钮 `data-testid="ide-cua-takeover"`；横幅 `data-testid="ide-cua-banner"`。

- [ ] **Step 1: 改 IdeCuaFloat.vue**

在脚本加：

```ts
import IdeCuaScene from './IdeCuaScene.vue'
import type { CuaControl } from '../api/cua'

const emit = defineEmits<{ (e: 'control-change', control: CuaControl): void }>()
```

模板把 `IdeFloatPanel` 的 title 改为 `tx.sceneTitle`，并在 body 顶部加：

```vue
<IdeCuaScene :session-id="chat.activeSessionId ?? ''" @control-change="emit('control-change', $event)" />
<section class="ide-cua__evidence">
  <h4 class="ide-cua__subtitle">{{ tx.evidenceTitle }}</h4>
  <!-- 现有截图证据列表/查看/空态原样放这里 -->
</section>
```

把现有 `template v-if="shots.length"` 与 `<p v-else ...>` 包进 `ide-cua__evidence`。样式加：

```scss
.ide-cua__evidence { margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--border-color); }
.ide-cua__subtitle { margin: 0 0 4px; font-size: 11px; color: var(--text-primary); }
```

- [ ] **Step 2: 改 useIdeChatPane.ts**

在 `computerUseOn` 附近加：

```ts
const cuaControl = ref<import('../api/cua').CuaControl | null>(null)

async function refreshCuaControl(): Promise<void> {
  const sid = chatStore.activeSessionId
  if (!sid || !computerUseOn.value) { cuaControl.value = null; return }
  try {
    const state = await ideCuaApi.scene(sid, { frame: false })
    cuaControl.value = state.control
  } catch { /* 网络失败保留上次值；不阻断聊天 */ }
}

async function toggleCuaControl(): Promise<void> {
  const sid = chatStore.activeSessionId
  if (!sid) return
  const target = cuaControl.value?.owner === 'human' ? 'release' : 'takeover'
  try {
    const r = target === 'takeover'
      ? await ideCuaApi.takeover(sid, 'scene toolbar')
      : await ideCuaApi.release(sid, 'scene toolbar')
    cuaControl.value = r.control
    ide.floats.cua = true
  } catch (e) {
    showToast(`电脑操作接管失败：${e instanceof Error ? e.message : String(e)}`, 'error', 4000)
  }
}
```

在会话切换的 watch 里，读完 `state.enabled` 后：

```ts
if (state.enabled && state.brokerReady === false) {
  showToast('本会话的电脑操作服务需重新开启（旧全局 broker 已停用）', 'warning', 5000)
}
void refreshCuaControl()
```

在 `toggleComputerUse` 成功分支后加：

```ts
if (computerUseOn.value) void refreshCuaControl()
else cuaControl.value = null
```

在 setup 作用域加 `let cuaPoll: ReturnType<typeof setInterval> | null = null`；在现有 `onMounted` 里加：

```ts
void refreshCuaControl()
cuaPoll = setInterval(() => { void refreshCuaControl() }, 5000)
```

在现有 `onUnmounted` 里加：

```ts
if (cuaPoll) clearInterval(cuaPoll)
```

在 return 对象里加 `cuaControl, toggleCuaControl`。

- [ ] **Step 3: 改 IdeChatPane.vue**

在解构里加 `cuaControl, toggleCuaControl`。在 `<script setup>` 里加类型与事件处理：

```ts
import type { CuaControl } from '../api/cua'
function onCuaControlChange(control: CuaControl): void { cuaControl.value = control }
```

在 CUA 按钮后加：

```vue
<button
  v-if="computerUseOn"
  type="button"
  class="ide-chat__cb-btn"
  :class="{ 'is-on': cuaControl?.owner === 'human' }"
  data-testid="ide-cua-takeover"
  :title="tx.cuaTakeoverTip"
  @click="toggleCuaControl"
>{{ cuaControl?.owner === 'human' ? tx.cuaRelease : tx.cuaTakeover }}</button>
```

在 `ide-chat__body` 开头加：

```vue
<div v-if="computerUseOn && cuaControl?.owner === 'human'" class="ide-chat__cua-banner" data-testid="ide-cua-banner">
  {{ tx.cuaHumanBanner }}
</div>
```

在 `IdeCuaFloat` 上加事件：

```vue
<IdeCuaFloat v-if="ide.floats.cua" @control-change="onCuaControlChange" />
```

样式加：

```scss
.ide-chat__cua-banner {
  margin: 8px 12px 0;
  padding: 5px 10px;
  border: 1px solid color-mix(in srgb, var(--ia-stale, #e0a04c) 45%, transparent);
  border-radius: 6px;
  color: var(--ia-stale, #e0a04c);
  font-size: 11.5px;
  background: color-mix(in srgb, var(--ia-stale, #e0a04c) 8%, transparent);
}
```

- [ ] **Step 4: 追加 UI 测试**

在 `ide-float.test.ts` 顶部加 CUA API mock：

```ts
const { cuaApi } = vi.hoisted(() => ({
  cuaApi: {
    status: vi.fn(async () => ({ ok: true, available: true, seededAt: '0.6.5', note: '' })),
    session: vi.fn(async () => ({ ok: true, sessionId: 's-1', enabled: true })),
    setSession: vi.fn(async () => ({ ok: true, sessionId: 's-1', enabled: true })),
    scene: vi.fn(async () => ({
      ok: true, sessionId: 's-1', available: false, reason: 'frame-not-requested',
      actions: [], control: { owner: 'human', since: 1, actor: 'tester', reason: 'capture' },
    })),
    takeover: vi.fn(),
    release: vi.fn(),
  },
}))
vi.mock('../api/cua', () => ({ ideCuaApi: cuaApi }))
```

追加用例：

```ts
it('CUA 开启且人工接管时，工具条显示交还、聊天区显示横幅', async () => {
  // 初始值读 default 键；会话 watch 读会话键——两处都置 on，避免依赖 watch 是否触发
  localStorage.setItem('ide-computer-use:default', 'on')
  localStorage.setItem('ide-computer-use:s-1', 'on')
  const w = await mountPane()
  await flushPromises()
  expect(w.find('[data-testid="ide-cua-takeover"]').text()).toContain('交还')
  expect(w.find('[data-testid="ide-cua-banner"]').exists()).toBe(true)
})
```

- [ ] **Step 5: 跑测试**

Run: `npx vitest run custom/client/ide/__tests__/ide-float.test.ts`
Expected: PASS；若 `computerUseOn` 初始为 false，确认 `localStorage` 键是 `ide-computer-use:s-1` 且 mock 的 `session` 返回 `enabled:true`。

- [ ] **Step 6: 提交**

```bash
git add custom/client/ide/components/IdeCuaFloat.vue custom/client/ide/views/IdeChatPane.vue \
  custom/client/ide/views/useIdeChatPane.ts custom/client/ide/__tests__/ide-float.test.ts
git commit -m "feat(cua): 浮窗现场与工具条接管/交还"
```

---

### Task 7: 文档同步与账本回填

**Files:**
- Modify: `docs/DESIGN.md`
- Modify: `docs/manuals/aistudio-feature-inventory.md`
- Modify: `docs/superpowers/specs/2026-12-02-agent-scene-takeover.md`
- Modify: `team/shared/research/absorption-ledger.md`

- [ ] **Step 1: 设计正本 2.4**

在「Ycode 插件可以默认内置启用……」后加：

```
会话现场按需抓帧（默认 1 fps，仅面板打开时），帧上标出最近动作坐标。
控制权分 Agent 与人工两态：人工接管期间，电脑操作的输入方法在 broker 层被拒绝，
观察类方法仍放行；接管与交还要求认证操作者并写审计。
控制态文件不可读时按人工处理，宁可阻断。
```

- [ ] **Step 2: 设计正本 4.9**

在「读模型采用 fail-soft，但不可用状态必须显式呈现。」后加：

```
电脑操作的控制权闸在 AIStudio 自有 broker 的代理后端执行：人工接管时只放行观察方法，
输入方法返回 not_authorized；该判定不依赖提示词。控制态与接管审计落
runtime/ide-cua-control.{json,jsonl}，截图只在内存与 HTTP 响应里，不落盘。
```

- [ ] **Step 3: 功能清单**

在 IDE 章节表格后的说明段（「IDE 主壳负责……」附近）补一段：

```
CUA 浮窗在截图证据之上增加「现场/接管」：按需 1 fps 抓帧、最近动作坐标、
人工接管/交还；接管期间 Agent 键鼠动作由 broker 拒绝并留审计。
实现 `custom/client/ide/components/IdeCuaScene.vue`；不新增侧栏页签。
```

- [ ] **Step 4: 规格状态与 DESIGN_SYNC**

- 抬头状态改为「已实施」。
- `设计文档影响` 段的 `DESIGN_SYNC: none` 改为 `DESIGN_SYNC: touched`，并列出本任务实际修订的三个路径。
- 在「验证」段回填实测命令与结果（Task 8 完成后）。

- [ ] **Step 5: 吸收总账**

把 L031 行的成色计数从 `1/0/0` 改为 `2/5/1`（语义：规格+设计文档；机制：控制态/现场/网关/端点/面板；效力：手工接管演练通过）。若 Task 8 的手工演练未执行，改为 `2/5/0` 并在规格「验证」注明未执行。

- [ ] **Step 6: 提交**

```bash
git add docs/DESIGN.md docs/manuals/aistudio-feature-inventory.md \
  docs/superpowers/specs/2026-12-02-agent-scene-takeover.md team/shared/research/absorption-ledger.md
git commit -m "docs(cua): 现场与接管的设计文档同步与 L031 成色回填"
```

---

### Task 8: 全量验证、手工演练与变异探针

- [ ] **Step 1: 跑目标测试**

```bash
npx vitest run custom/server/cua \
  custom/client/ide/__tests__/cua-scene.test.ts \
  custom/client/ide/__tests__/ide-float.test.ts
```

Expected: 全绿。把用例数与耗时记进规格「验证」。

- [ ] **Step 2: 服务端类型检查**

```bash
npm run typecheck:harness
```

Expected: 0 错误。

- [ ] **Step 3: 最小全量面**

```bash
npm test
```

Expected: `custom/` 与 `scripts/` 面全绿。若出现与本批无关的存量红，按仓规「先分存量红与本轮引入」处理，写进交付说明。

- [ ] **Step 4: 手工演练（macOS）**

1. 起开发服务，打开 IDE，开启「电脑操作」，按系统提示授予辅助功能与屏幕录制。
2. 让 Agent 点击一个可见目标；打开 CUA 浮窗，确认现场帧与动作点在画面上。
3. 点「接管」；确认徽标变「人工接管中」、聊天区出现横幅。
4. 让 Agent 再点击；确认工具结果含 `not_authorized`，动作列表出现红色阻断记录，`runtime/ide-cua-control.jsonl` 有 takeover 行。
5. 点「交还」；让 Agent 再点击；确认恢复。
6. 把 `runtime/ide-cua-control.json` 改成 `{broken`；确认输入被阻断、UI 显示「控制态不可读」；恢复文件后交还。
7. 关闭屏幕录制权限；确认帧 `available:false` 且提示授权，不显示假图。

把每步的实际输出/截图路径记进规格「验证」；截图不入库。

- [ ] **Step 5: 变异探针**

每个探针都要改一处、跑对应测试、确认红、再 `git checkout -- <file>` 恢复：

1. 把 `left_click` 加进 `SAFE_METHODS` → `broker-gate.test.ts` 必须红。
2. 把 `getControl` 的 catch 返回改为 `owner:'agent'` → `control.test.ts` 必须红。
3. 把 `captureFrame` 失败分支改为返回 `{available:true,dataUrl:'data:image/png;base64,AA=='}` → `scene.test.ts` 必须红。
4. 在 `handleCuaControlChange` 删掉 `requireAuthenticatedActor` → `rest-scene.test.ts` 必须红。

- [ ] **Step 6: 合并前回归**

```bash
npm run regress -- --scope merge
```

Expected: 按 `config/regression-matrix.json` 全过。新增测试面若未登记，按仓规第 4 条在矩阵登记并跑守门。

- [ ] **Step 7: 提交验证回填**

```bash
git add docs/superpowers/specs/2026-12-02-agent-scene-takeover.md team/shared/research/absorption-ledger.md
git commit -m "docs(cua): 批一验证结果回填"
```

---

### Task 9: 收口检查（不推送）

- [ ] **Step 1: 工作树状态**

```bash
git status --porcelain
```

Expected: 只有 `vendor/` 注入脏态与未跟踪文件；本批改动全部已提交。`IN-FLIGHT` 保留。

- [ ] **Step 2: 静态不变量**

```bash
node scripts/merge-invariants.mjs --check
```

Expected: 通过；若报本批引入的 manifest/docs/L2 缺口，同批修。

- [ ] **Step 3: 任务卡（按仓规第 14 条，仅在准备推送时）**

按 `docs/superpowers/specs/2026-11-27-task-card-single-slot-return.md` 的流程登记本批任务卡：范围=本批实际变更文件，验收条目取自本规格「验证」；同步两道门的 `acknowledgedSha256`。**未获用户明示不推送。**

- [ ] **Step 4: 交付说明**

写清：改了哪些文件、跑了哪些命令、哪些通过、哪些未执行、手工演练的实际结果、剩余风险（全屏截图带宽、镜面、无窗口裁剪、无停止本轮）。

---

## Self-Review

**Spec coverage:** 规格 5.1–5.11 逐项对应：控制态（Task 1/3）、现场帧与动作（Task 2/5）、每会话 broker（Task 3）、策略迁移与端点（Task 4）、UI（Task 5/6）、失败语义（Task 1/2/3/4）、安全与隐私（Task 1/3/4/5）、兼容迁移（Task 4）、性能（Task 5 轮询与 Task 8 演练）。批二批三在规格路线图，已有各自边界，不在本计划实现。

**Placeholder scan:** 未使用 TBD/TODO；每个代码步骤都有实际代码；文档步骤给了确切段落与路径。唯一未写死的是任务卡 CLI 参数，按仓规第 14 条引用既有规格流程，不猜命令。

**Type consistency:** `CuaControl`/`CuaSceneResponse` 在 Task 4 服务端响应与 Task 5 客户端类型一致；`cuaBrokerHostFor` 在 Task 3 定义、Task 4 使用；`OBSERVE_METHODS`/`SAFE_METHODS` 在 Task 1 定义、Task 3 使用；Task 2 的 `scene.ts` 不读策略文件，socket 由 Task 4 的路由从 `sessionBroker(sessionId)` 取出后传入，依赖方向为 route → scene，无循环。
