// P1 Task 7 — 生产装配：GRAPH_ENGINE 三态 / graph REST 真实化 / socket 转发 / 审批桥接
// P1 修复波（2026-09-09 终审）——装配层缺陷修复：
// C2 start() 生命周期 / C3 scheduleLoop 桥接 / C4 /graph socket 惰性绑定 /
// I7 成本断链 / I9 崩溃恢复 + running loop 自动恢复 / I10 兼容事件（spawner 侧见其专属测试）
import { describe, it, expect, vi } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { createGraphAssembly, readEngineMode, withTemplateDeps, type GraphAssemblyOpts } from '../graph-assembly'
import { createGraphRunRouter, resumeApprovalForContract, stampApproverIdentity, GraphSpecStore } from '../graph-rest'
import { setupGraphSocketNamespace, type SocketIOLike, type SocketLike } from '../graph-socket'
import { ShadowRunner, compareEventSequences } from '../shadow-runner'
import { GraphService } from '../graph-service'
import { InMemoryEventLogStore } from '../event-log-store'
import { GraphBuilder, fnNode } from '../graph-definition'
import { reducers } from '../types'
import { compileLoopToDef } from '../graph-compiler'
import type { GraphSpec } from '../graph-spec'
import { appendContractsById } from '../phase-nodes'
// @ts-expect-error 本仓 harness 未开 allowImportingTsExtensions；显式 .ts 防止同名 CJS 镜像抢占（同 gate-executor 先例）。
import { detectSandboxSupport } from '../../../sandbox/exec-sandbox.ts'
import { BudgetGuard } from '../../engine/budget-guard'
import type { Router } from '@koa/router'
import type { LoopInstance, TaskContract, LoopEvent } from '../../types'
import type { LoopStateStore } from '../../store/state-store'
import type { GraphLogEvent } from '../event-log-store'

// 保留真实路由行为，仅捕获装配依赖以直接验收 Director runtime；不断言 mock 本身。
vi.mock('../graph-rest', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../graph-rest')>()
  return { ...actual, createGraphRunRouter: vi.fn(actual.createGraphRunRouter) }
})

// ---------------------------------------------------------------------------
// fixtures
// ---------------------------------------------------------------------------

function makeLoop(): LoopInstance {
  return {
    id: 'loop-1', name: 'L', goal: 'g', stopCondition: '', pattern: 'daily-triage',
    schedule: { mode: 'manual', timezone: 'UTC' }, stage: 'scheduling', status: 'idle',
    autonomyLevel: 'L1', stateAdapter: 'local', createdAt: '', updatedAt: '',
    lastTickAt: null, nextTickAt: null,
    budget: { maxCostPerTick: 1, maxCostTotal: 10, killMode: 'notify', warningThreshold: 0.8 },
    stats: { totalIterations: 0, tasksDiscovered: 0, tasksCompleted: 0, tasksBlocked: 0, totalCost: 0, currentIteration: 0 },
  }
}

/** 可记录的 store mock：loops 可预置，updateLoop/appendEvent 均生效并可断言 */
function makeRecordingStore(loops: LoopInstance[] = []) {
  const byId = new Map(loops.map(l => [l.id, { ...l }]))
  const updates: Array<{ id: string; patch: Partial<LoopInstance> }> = []
  const events: LoopEvent[] = []
  const store: LoopStateStore = {
    createLoop: async (l) => { byId.set(l.id, { ...l }) },
    getLoop: async id => byId.get(id) ?? null,
    listLoops: async () => [...byId.values()],
    updateLoop: async (id, patch) => {
      updates.push({ id, patch })
      const cur = byId.get(id)
      if (cur) byId.set(id, { ...cur, ...patch, stats: patch.stats ?? cur.stats } as LoopInstance)
    },
    deleteLoop: async () => {},
    appendContract: async () => {}, getContract: async () => null,
    queryContracts: async () => [], updateContract: async () => {},
    appendVerification: async () => {},
    appendEvent: async e => { events.push(e) },
    queryEvents: async () => [], detectDrift: async () => ({ hasDrift: false, details: '' }),
  } as LoopStateStore
  return { store, byId, updates, events }
}

function makeStore(): LoopStateStore {
  return {
    createLoop: async () => {}, getLoop: async () => null, listLoops: async () => [],
    updateLoop: async () => {}, deleteLoop: async () => {},
    appendContract: async () => {}, getContract: async () => null,
    queryContracts: async () => [], updateContract: async () => {},
    appendVerification: async () => {},
    appendEvent: async () => {}, queryEvents: async () => [],
    detectDrift: async () => ({ hasDrift: false, details: '' }),
  } as LoopStateStore
}

function makeEngineDeps() {
  return {
    dryRun: false,
    connectors: [],
    store: makeStore(),
    worktreeManager: { create: async (c: TaskContract) => `wt-${c.id}` },
    dispatcher: { dispatch: async () => {} },
    verifier: { verify: async (c: TaskContract) => ({ contractId: c.id, results: { programmatic: [], judge: null, human: null }, overall: 'passed', finalResponseGuard: true }) },
    persistence: { persist: async (c: TaskContract) => `artifact:${c.id}` },
    log: () => {},
  }
}

function assemblyOpts(over: Partial<GraphAssemblyOpts> = {}): GraphAssemblyOpts {
  return {
    engineDeps: makeEngineDeps() as unknown as GraphAssemblyOpts['engineDeps'],
    eventLog: new InMemoryEventLogStore(),
    shadowEventLog: new InMemoryEventLogStore(),
    specStorePath: undefined,
    ...over,
  }
}

function functionOnlySpec(id: string): GraphSpec {
  return {
    id, version: 1, origin: 'editor',
    channels: {
      result: { reducer: 'overwrite', default: '' },
      stopMet: { reducer: 'overwrite', default: false },
    },
    nodes: [{ id: 'only', type: 'function', config: { set: { result: 'function-ok', stopMet: true } } }],
    edges: [], entryNode: 'only',
    endCondition: { op: 'truthy', path: 'stopMet' },
    limits: { maxSteps: 4 },
  }
}

function agentTaskSpec(id: string): GraphSpec {
  return {
    id, version: 1, origin: 'editor',
    channels: {
      agentRequest: { reducer: 'append', default: [] },
      stopMet: { reducer: 'overwrite', default: false },
    },
    nodes: [
      { id: 'work', type: 'agent-task', config: { title: '真实工作卡', channel: 'agentRequest' } },
      { id: 'done', type: 'function', config: { set: { stopMet: true } } },
    ],
    edges: [{ from: 'work', to: 'done' }], entryNode: 'work',
    endCondition: { op: 'truthy', path: 'stopMet' },
    limits: { maxSteps: 4 },
  }
}

/** 直接调用 @koa/router 路由处理器（不起 HTTP 服务；actualPath 可带真实参数值） */
function patternToRegExp(pattern: string): RegExp {
  const segs = pattern.split('/').map(seg =>
    seg.startsWith(':') ? '([^/]+)' : seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  return new RegExp(`^${segs.join('/')}/?$`)
}

function extractParams(actual: string, pattern: string): Record<string, string> {
  const params: Record<string, string> = {}
  const a = actual.split('/'), p = pattern.split('/')
  for (let i = 0; i < p.length; i++) {
    if (p[i]?.startsWith(':')) params[p[i]!.slice(1)] = a[i] ?? ''
  }
  return params
}

async function invoke(router: Router, method: 'get' | 'post', actualPath: string, body?: unknown, opts?: { state?: Record<string, unknown>; query?: Record<string, string> }) {
  const layer = router.stack.find(l =>
    (l.methods as unknown as string[]).includes(method.toUpperCase()) && patternToRegExp(l.path).test(actualPath))
  if (!layer) throw new Error(`route not found: ${method} ${actualPath}`)
  const handler = layer.stack[layer.stack.length - 1] as (ctx: unknown) => Promise<void>
  const ctx = {
    params: extractParams(actualPath, layer.path),
    query: opts?.query ?? {},
    request: { body },
    body: undefined as unknown,
    status: 200,
    state: opts?.state ?? {},
    headers: {} as Record<string, string>,
    set: (k: string, v: string) => { ctx.headers[k] = v },
  }
  await handler(ctx)
  return ctx
}

// ---------------------------------------------------------------------------
// readEngineMode
// ---------------------------------------------------------------------------

describe('readEngineMode', () => {
  it('defaults to legacy; accepts on/shadow; warns on garbage', () => {
    expect(readEngineMode({})).toBe('legacy')
    expect(readEngineMode({ GRAPH_ENGINE: 'legacy' })).toBe('legacy')
    expect(readEngineMode({ GRAPH_ENGINE: 'on' })).toBe('on')
    expect(readEngineMode({ GRAPH_ENGINE: 'shadow' })).toBe('shadow')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      expect(readEngineMode({ GRAPH_ENGINE: 'bogus' })).toBe('legacy')
      expect(warn).toHaveBeenCalledTimes(1)
    } finally {
      warn.mockRestore()
    }
  })
})

// ---------------------------------------------------------------------------
// 装配三态
// ---------------------------------------------------------------------------

describe('createGraphAssembly', () => {
  it('legacy mode: REST mounted read-only, no spawner/shadow', () => {
    const a = createGraphAssembly(assemblyOpts({ mode: 'legacy' }))
    expect(a.mode).toBe('legacy')
    expect(a.spawner).toBeNull()
    expect(a.shadowRunner).toBeNull()
    expect(a.interruptScanner).toBeNull()
    expect(a.router.routes).toBeDefined()
    expect(a.router.stack.some(l => l.path === '/api/graph/runs')).toBe(true)
  })

  // P3 Task 8（spec §7B.4 最小版）：图引擎策略只读端点——模式 + 默认审批超时/熔断阈值。
  it('GET /api/graph/engine exposes mode + read-only policy defaults（三态一致）', async () => {
    for (const mode of ['legacy', 'shadow', 'on'] as const) {
      const a = createGraphAssembly(assemblyOpts({ mode }))
      const ctx = await invoke(a.router, 'get', '/api/graph/engine')
      expect(ctx.body).toEqual({
        mode,
        policy: {
          failureBreakerLimit: 10,       // §7B.7 连续失败熔断默认
          stagnationLimit: 10,           // 台账④停滞熔断默认（= 失败熔断）
          interruptTimeoutMs: 72 * 60 * 60 * 1000,  // 审批 interrupt 默认超时（P0 台账 h）
          escalationResendMs: 24 * 60 * 60 * 1000,  // escalate 重发节流
        },
      })
    }
  })

  it('on mode: spawner wired, tick target routes to spawner', async () => {
    const a = createGraphAssembly(assemblyOpts({ mode: 'on' }))
    expect(a.spawner).not.toBeNull()
    // P2 台账 h：interrupt 超时扫描器随 on 模式装配，start/stop 可起停
    expect(a.interruptScanner).not.toBeNull()
    await a.start()
    a.stop()
    await expect(a.loopTickTarget.manualTick('nope')).resolves.toEqual(null) // loop 不存在 → null 不抛
  })

  it('shadow mode: shadow runner bound to a separate event log with dryRun deps', () => {
    const shadowLog = new InMemoryEventLogStore()
    const a = createGraphAssembly(assemblyOpts({ mode: 'shadow', shadowEventLog: shadowLog }))
    expect(a.shadowRunner).not.toBeNull()
    expect(a.shadowGraphService).not.toBeNull()
    expect(a.spawner).toBeNull()
    expect(a.interruptScanner).toBeNull() // shadow 只读双跑，不自动处置审批超时
    expect(a.briefJob).toBeNull()
  })

  it('生产 editor 无真实 bridge：agent-task 起跑失败且不产生 run', async () => {
    vi.stubEnv('GRAPH_KANBAN_BASE', '')
    const eventLog = new InMemoryEventLogStore()
    const a = createGraphAssembly(assemblyOpts({ mode: 'on', eventLog }))
    try {
      await a.specStore.save(agentTaskSpec('production-no-bridge'))
      const ctx = await invoke(a.router, 'post', '/api/graph/specs/production-no-bridge/runs')

      // spec §3.1/§5.1：执行能力不可用 → 422 + 稳定码，不再吞成 400
      expect(ctx.status).toBe(422)
      expect((ctx.body as { error: string }).error).toContain('unavailable agent execution capability')
      expect((ctx.body as { code?: string }).code).toBe('agent_execution_unavailable')
      expect(await eventLog.listRuns()).toEqual([])

      // spec 不存在仍 404：EditorSpecError 自带 status=422 不得覆盖 not-found 语义
      const miss = await invoke(a.router, 'post', '/api/graph/specs/never-saved-spec/runs')
      expect(miss.status).toBe(404)
      expect((miss.body as { error: string }).error).toContain('not found')
    } finally {
      a.stop()
      vi.unstubAllEnvs()
    }
  })

  it('生产 editor 无 bridge：function-only spec 仍真实完成并记录 production 快照', async () => {
    vi.stubEnv('GRAPH_KANBAN_BASE', '')
    const eventLog = new InMemoryEventLogStore()
    const a = createGraphAssembly(assemblyOpts({ mode: 'on', eventLog }))
    try {
      await a.specStore.save(functionOnlySpec('production-function-only'))
      const ctx = await invoke(a.router, 'post', '/api/graph/specs/production-function-only/runs')

      expect(ctx.status).toBe(200)
      const body = ctx.body as { runId: string; instance: { status: string; state: Record<string, unknown> } }
      expect(body.instance.status).toBe('completed')
      expect(body.instance.state.result).toBe('function-ok')
      expect(await eventLog.getRunSpec(body.runId)).toMatchObject({
        runtimeKind: 'editor', executionMode: 'production',
      })
    } finally {
      a.stop()
      vi.unstubAllEnvs()
    }
  })

  // gate 目录装配（修复轮 2）：受信 env 目录贯通 registry 与 capabilities，
  // 产品路径上零退出 gate 真实执行成功、非零退出 run 失败且带证据、非法配置 fail-closed。
  function gateSpec(id: string, command: string): GraphSpec {
    return {
      id, version: 1, origin: 'editor',
      channels: {
        stopMet: { reducer: 'overwrite', default: false },
      },
      nodes: [
        { id: 'gate-1', type: 'gate', config: { command } },
        { id: 'done', type: 'function', config: { set: { stopMet: true } } },
      ],
      edges: [{ from: 'gate-1', to: 'done' }], entryNode: 'gate-1',
      endCondition: { op: 'truthy', path: 'stopMet' },
      limits: { maxSteps: 4 },
    }
  }

  const sandboxSupport = detectSandboxSupport()

  it.skipIf(!sandboxSupport.available)('受信目录零退出 gate 经产品装配真实执行成功', async () => {
    const root = mkdtempSync(join(tmpdir(), 'task7r2-gate-root-'))
    const cwd = join(root, 'work')
    mkdirSync(cwd, { recursive: true })
    vi.stubEnv('GRAPH_KANBAN_BASE', '')
    vi.stubEnv('HERMES_SANDBOX_WORKSPACES_ROOT', root)
    vi.stubEnv('LOOP_GATE_COMMANDS', '/usr/bin/true')
    vi.stubEnv('LOOP_GATE_CWD', cwd)
    const eventLog = new InMemoryEventLogStore()
    const a = createGraphAssembly(assemblyOpts({ mode: 'on', eventLog }))
    try {
      await a.specStore.save(gateSpec('gate-catalog-zero-exit', '/usr/bin/true'))
      const ctx = await invoke(a.router, 'post', '/api/graph/specs/gate-catalog-zero-exit/runs')

      expect(ctx.status).toBe(200)
      const body = ctx.body as { runId: string; instance: { status: string } }
      expect(body.instance.status).toBe('completed')
      const events = await eventLog.query(body.runId, { kind: 'node.completed' })
      const gateEvidence = (events.find(e => e.nodeId === 'gate-1')?.payload as { evidence?: { exitCode?: number; backend?: string } }).evidence
      expect(gateEvidence?.exitCode).toBe(0)
      expect(gateEvidence?.backend).toBe(sandboxSupport.backend)
    } finally {
      a.stop()
      vi.unstubAllEnvs()
      rmSync(root, { recursive: true, force: true })
    }
  })

  it.skipIf(!sandboxSupport.available)('受信目录非零退出 gate 经产品装配 run 失败且后续节点未执行', async () => {
    const root = mkdtempSync(join(tmpdir(), 'task7r2-gate-root-'))
    const cwd = join(root, 'work')
    mkdirSync(cwd, { recursive: true })
    vi.stubEnv('GRAPH_KANBAN_BASE', '')
    vi.stubEnv('HERMES_SANDBOX_WORKSPACES_ROOT', root)
    vi.stubEnv('LOOP_GATE_COMMANDS', '/usr/bin/false')
    vi.stubEnv('LOOP_GATE_CWD', cwd)
    const eventLog = new InMemoryEventLogStore()
    const a = createGraphAssembly(assemblyOpts({ mode: 'on', eventLog }))
    try {
      await a.specStore.save(gateSpec('gate-catalog-nonzero', '/usr/bin/false'))
      const ctx = await invoke(a.router, 'post', '/api/graph/specs/gate-catalog-nonzero/runs')

      expect(ctx.status).toBe(200)
      const body = ctx.body as { runId: string; instance: { status: string } }
      expect(body.instance.status).toBe('failed')
      const events = await eventLog.query(body.runId)
      expect(events.some(e => e.kind === 'node.completed' && e.nodeId === 'done')).toBe(false)
      const gateError = events.find(e => e.kind === 'node.failed' && e.nodeId === 'gate-1')?.payload as { evidence?: { exitCode?: number } } | undefined
      expect(gateError?.evidence?.exitCode).toBe(1)
    } finally {
      a.stop()
      vi.unstubAllEnvs()
      rmSync(root, { recursive: true, force: true })
    }
  })

  it.skipIf(!sandboxSupport.available)('Director 与 editor 共享同一受信目录：gate spec 经导演 runtime 真实执行', async () => {
    const root = mkdtempSync(join(tmpdir(), 'task7r2-gate-root-'))
    const cwd = join(root, 'work')
    mkdirSync(cwd, { recursive: true })
    vi.stubEnv('GRAPH_KANBAN_BASE', 'http://director.test')
    vi.stubEnv('HERMES_SANDBOX_WORKSPACES_ROOT', root)
    vi.stubEnv('LOOP_GATE_COMMANDS', '/usr/bin/true')
    vi.stubEnv('LOOP_GATE_CWD', cwd)
    const eventLog = new InMemoryEventLogStore()
    const routerFactory = vi.mocked(createGraphRunRouter)
    routerFactory.mockClear()
    const a = createGraphAssembly(assemblyOpts({ mode: 'legacy', eventLog }))
    try {
      await a.specStore.save(gateSpec('gate-catalog-director', '/usr/bin/true'))
      const deps = routerFactory.mock.calls.at(-1)?.[0]
      const runtime = deps?.directorRuntimeFactory?.('director-gate-token')
      expect(runtime).toBeDefined()

      const { runId, instance } = await runtime!.startRun('gate-catalog-director')

      // capabilities/registry 任一侧目录缺失都会在此显形：预检 422 或执行 not-cataloged
      expect(instance.status).toBe('completed')
      expect((instance.state as Record<string, unknown>)['gate-1.gatePassed']).toBe(true)
      expect(await eventLog.getRunSpec(runId)).toMatchObject({ runtimeKind: 'director', executionMode: 'production' })
      const events = await eventLog.query(runId, { kind: 'node.completed' })
      const evidence = (events.find(e => e.nodeId === 'gate-1')?.payload as { evidence?: { exitCode?: number } }).evidence
      expect(evidence?.exitCode).toBe(0)
    } finally {
      a.stop()
      vi.unstubAllEnvs()
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('gate 目录配置非法：装配存活、醒目告警、gate 起跑 422 not-cataloged（不静默放行）', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.stubEnv('GRAPH_KANBAN_BASE', '')
    vi.stubEnv('LOOP_GATE_COMMANDS', 'sh -c "echo hi"')
    const eventLog = new InMemoryEventLogStore()
    const a = createGraphAssembly(assemblyOpts({ mode: 'on', eventLog }))
    try {
      await a.specStore.save(gateSpec('gate-catalog-invalid-config', 'sh -c "echo hi"'))
      const ctx = await invoke(a.router, 'post', '/api/graph/specs/gate-catalog-invalid-config/runs')

      // spec-capabilities 的 not-cataloged 也是 EditorSpecError → 422 + 稳定码
      expect(ctx.status).toBe(422)
      expect((ctx.body as { error: string }).error).toContain('not in the trusted catalog')
      expect((ctx.body as { code?: string }).code).toBe('gate_command_not_cataloged')
      expect(warn).toHaveBeenCalledTimes(1)
      expect(String(warn.mock.calls[0]?.[0])).toContain('gate catalog')
      expect(await eventLog.listRuns()).toEqual([])
    } finally {
      warn.mockRestore()
      a.stop()
      vi.unstubAllEnvs()
    }
  })

  it('shadow editor 显式 DryRun：agent-task 完成且快照保留 shadow executionMode', async () => {
    vi.stubEnv('GRAPH_KANBAN_BASE', '')
    const eventLog = new InMemoryEventLogStore()
    const a = createGraphAssembly(assemblyOpts({ mode: 'shadow', eventLog }))
    try {
      await a.specStore.save(agentTaskSpec('shadow-agent-task'))
      const ctx = await invoke(a.router, 'post', '/api/graph/specs/shadow-agent-task/runs')

      expect(ctx.status).toBe(200)
      const body = ctx.body as { runId: string; instance: { status: string; state: Record<string, unknown> } }
      expect(body.instance.status).toBe('completed')
      expect(body.instance.state.agentRequest).toMatchObject([{ node: 'work', task: 'dry-t1' }])
      expect(await eventLog.getRunSpec(body.runId)).toMatchObject({
        runtimeKind: 'editor', executionMode: 'shadow',
      })
    } finally {
      a.stop()
      vi.unstubAllEnvs()
    }
  })

  it('shadow editor 配置非空 GRAPH_KANBAN_BASE 仍只用显式 DryRun，零真实 HTTP', async () => {
    vi.stubEnv('GRAPH_KANBAN_BASE', 'http://shadow-must-not-call.test')
    const fetchImpl = vi.fn(async () => { throw new Error('shadow_real_http_forbidden') })
    vi.stubGlobal('fetch', fetchImpl)
    const eventLog = new InMemoryEventLogStore()
    const a = createGraphAssembly(assemblyOpts({ mode: 'shadow', eventLog }))
    try {
      await a.specStore.save(agentTaskSpec('shadow-nonempty-base'))
      const ctx = await invoke(a.router, 'post', '/api/graph/specs/shadow-nonempty-base/runs')

      expect(ctx.status).toBe(200)
      const body = ctx.body as { runId: string; instance: { status: string; state: Record<string, unknown> } }
      expect(body.instance.status).toBe('completed')
      expect(body.instance.state.agentRequest).toMatchObject([{ node: 'work', task: 'dry-t1' }])
      expect(await eventLog.getRunSpec(body.runId)).toMatchObject({
        runtimeKind: 'editor', executionMode: 'shadow',
      })
      expect(fetchImpl).not.toHaveBeenCalled()
    } finally {
      a.stop()
      vi.unstubAllEnvs()
      vi.unstubAllGlobals()
    }
  })

  it('Director 有 token 才声明真实桥能力，快照 runtimeKind=director/production', async () => {
    vi.stubEnv('GRAPH_KANBAN_BASE', 'http://director.test')
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (init?.method === 'POST') {
        return new Response(JSON.stringify({ task: { id: 'director-task-1', status: 'todo' } }), { status: 200 })
      }
      if (url.endsWith('/api/hermes/kanban/director-task-1')) {
        return new Response(JSON.stringify({ id: 'director-task-1', status: 'done' }), { status: 200 })
      }
      return new Response('not found', { status: 404 })
    })
    vi.stubGlobal('fetch', fetchImpl)
    const eventLog = new InMemoryEventLogStore()
    const routerFactory = vi.mocked(createGraphRunRouter)
    routerFactory.mockClear()
    const a = createGraphAssembly(assemblyOpts({ mode: 'legacy', eventLog }))
    try {
      const deps = routerFactory.mock.calls.at(-1)?.[0]
      const runtime = deps?.directorRuntimeFactory?.('director-test-token')
      expect(runtime).toBeDefined()
      await a.specStore.save(agentTaskSpec('director-real-bridge'))

      const { runId, instance } = await runtime!.startRun('director-real-bridge')

      expect(instance.status).toBe('completed')
      expect(instance.state.agentRequest).toMatchObject([{ node: 'work', task: 'director-task-1' }])
      expect(await eventLog.getRunSpec(runId)).toMatchObject({
        runtimeKind: 'director', executionMode: 'production',
      })
      expect(fetchImpl).toHaveBeenCalledTimes(2)
      expect(fetchImpl.mock.calls[0]?.[1]?.headers).toMatchObject({
        Authorization: 'Bearer director-test-token',
      })
    } finally {
      a.stop()
      vi.unstubAllEnvs()
      vi.unstubAllGlobals()
    }
  })

  it('Director 无 token 直接拒绝，不落 spec/run 也不隐式 DryRun', async () => {
    const eventLog = new InMemoryEventLogStore()
    const a = createGraphAssembly(assemblyOpts({ mode: 'legacy', eventLog }))
    try {
      const ctx = await invoke(a.router, 'post', '/api/graph/sim-director/start', {
        title: '匿名导演', description: '没有 token 不能生成假完成运行', modules: ['pay'],
      })

      expect(ctx.status).toBe(401)
      expect(a.specStore.list()).toEqual([])
      expect(await eventLog.listRuns()).toEqual([])
    } finally {
      a.stop()
    }
  })
})

// ---------------------------------------------------------------------------
// R1 每日 Brief 装配（Task 8）：deliver 仅在"配置房间 + 注入传输"同时成立时接线——
// 配房间但缺传输时不得把"什么都没发"记成 delivered:true（审计失真）
// ---------------------------------------------------------------------------

describe('daily brief wiring (R1)', () => {
  async function seedCompletedRun(eventLog: InMemoryEventLogStore): Promise<void> {
    const now = Date.now()
    await eventLog.append({ runId: 'run-1', graphId: 'loop-x', ts: now - 1_000, kind: 'run.started', payload: {} })
    await eventLog.append({ runId: 'run-1', graphId: 'loop-x', ts: now, kind: 'run.completed', payload: { totalCost: 0.1 } })
  }

  const briefAudit = async (eventLog: InMemoryEventLogStore) => {
    const runs = (await eventLog.listRuns()).filter(r => r.graphId === 'daily-brief')
    expect(runs).toHaveLength(1)
    const events = await eventLog.query(runs[0]!.runId)
    return events.find(e => e.kind === 'run.completed')!
  }

  it('legacy/shadow do not assemble the brief job; on mode does', () => {
    expect(createGraphAssembly(assemblyOpts({ mode: 'legacy' })).briefJob).toBeNull()
    expect(createGraphAssembly(assemblyOpts({ mode: 'shadow' })).briefJob).toBeNull()
    expect(createGraphAssembly(assemblyOpts({ mode: 'on' })).briefJob).not.toBeNull()
  })

  it('room configured WITHOUT transport: warn once at assembly, audit keeps delivered:false', async () => {
    vi.stubEnv('LOOP_BRIEF_ROOM', '!brief:example.org')
    try {
      const log = vi.fn()
      const eventLog = new InMemoryEventLogStore()
      const a = createGraphAssembly(assemblyOpts({ mode: 'on', eventLog, log }))
      expect(a.briefJob).not.toBeNull()
      expect(log).toHaveBeenCalledWith(expect.stringContaining('LOOP_BRIEF_ROOM is set but no briefDelivery transport injected'))

      await seedCompletedRun(eventLog)
      await a.briefJob!.runOnce() // 有数据日：审计必须落账，但不得记投递成功

      const done = await briefAudit(eventLog)
      expect(done.payload.delivered).toBe(false)
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('room configured WITH transport: text goes through briefDelivery, audit delivered:true', async () => {
    vi.stubEnv('LOOP_BRIEF_ROOM', '!brief:example.org')
    try {
      const transport = vi.fn(async () => {})
      const eventLog = new InMemoryEventLogStore()
      const a = createGraphAssembly(assemblyOpts({ mode: 'on', eventLog, briefDelivery: transport }))
      expect(a.briefJob).not.toBeNull()

      await seedCompletedRun(eventLog)
      await a.briefJob!.runOnce()

      expect(transport).toHaveBeenCalledTimes(1)
      expect(transport.mock.calls[0]![0]).toBe('!brief:example.org')
      expect(typeof transport.mock.calls[0]![1]).toBe('string')
      const done = await briefAudit(eventLog)
      expect(done.payload.delivered).toBe(true)
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('room fallback: 无 LOOP_BRIEF_ROOM 时 gateway MATRIX_HOME_ROOM 接管（HERMES_HOME 注入隔离）', async () => {
    const hermesHome = mkdtempSync(join(tmpdir(), 'assembly-gw-room-'))
    try {
      const profileDir = join(hermesHome, 'profiles', 'orchestrator')
      mkdirSync(profileDir, { recursive: true })
      writeFileSync(join(profileDir, '.env'), [
        'MATRIX_HOMESERVER="http://localhost:8008"',
        'MATRIX_ACCESS_TOKEN="syt_x"',
        'MATRIX_USER_ID="@gateway:matrix.test"',
        'MATRIX_HOME_ROOM="#brief-home:matrix.test"',
      ].join('\n'))
      vi.stubEnv('HERMES_HOME', hermesHome)
      const log = vi.fn()
      const eventLog = new InMemoryEventLogStore()
      const a = createGraphAssembly(assemblyOpts({ mode: 'on', eventLog, log }))
      // 未注入 transport：房间来自 gateway → warn 走 gateway 文案，audit delivered:false
      expect(log).toHaveBeenCalledWith(expect.stringContaining('brief room from gateway MATRIX_HOME_ROOM'))
      await seedCompletedRun(eventLog)
      await a.briefJob!.runOnce()
      const done = await briefAudit(eventLog)
      expect(done.payload.delivered).toBe(false)
    } finally {
      vi.unstubAllEnvs()
      rmSync(hermesHome, { recursive: true, force: true })
    }
  })
})

// ---------------------------------------------------------------------------
// graph REST（handlers 直接调用）
// ---------------------------------------------------------------------------

describe('graph REST run lifecycle', () => {
  it('lists runs, returns detail, replays events', async () => {
    const eventLog = new InMemoryEventLogStore()
    const service = new GraphService({ eventLog })
    service.registerGraph(new GraphBuilder('g1', 'G')
      .addChannel('x', { reducer: reducers.overwrite(), default: 0 })
      .addNode(fnNode('a', async () => ({ end: true }))).setEntry('a').build())
    const { runId } = await service.startRun('g1')

    const router = createGraphRunRouter({ graphService: service, eventLog })

    const list = await invoke(router, 'get', '/api/graph/runs')
    expect((list.body as { runs: Array<{ runId: string }> }).runs.map(r => r.runId)).toEqual([runId])

    const detail = await invoke(router, 'get', `/api/graph/runs/${runId}`, undefined)
    expect(((detail.body as { instance: { status: string } }).instance).status).toBe('completed')

    const replay = await invoke(router, 'get', `/api/graph/runs/${runId}/replay`)
    expect((replay.body as { events: GraphLogEvent[] }).events.length).toBeGreaterThan(0)
  })

  it('GET /api/graph/runs/:id/export bundles instance + spec + events as attachment (P3 台账 #30)', async () => {
    const eventLog = new InMemoryEventLogStore()
    const service = new GraphService({ eventLog })
    service.registerGraph(new GraphBuilder('gx', 'G')
      .addChannel('x', { reducer: reducers.overwrite(), default: 0 })
      .addNode(fnNode('a', async () => ({ end: true }))).setEntry('a').build())
    const { runId } = await service.startRun('gx')

    const specStore = new GraphSpecStore()
    await specStore.save({ id: 'gx', version: 1, channels: {}, nodes: [], edges: [], entryNode: 'a', limits: { maxSteps: 5 } })
    const router = createGraphRunRouter({ graphService: service, eventLog, specStore })

    const ctx = await invoke(router, 'get', `/api/graph/runs/${runId}/export`)
    expect(ctx.status).toBe(200)
    expect(ctx.headers?.['Content-Disposition']).toBe(`attachment; filename=run-${runId}.json`)
    const body = ctx.body as { run: { runId: string; instance: { status: string } }; spec: { id: string } | null; events: GraphLogEvent[] }
    expect(body.run.runId).toBe(runId)
    expect(body.run.instance.status).toBe('completed')
    expect(body.spec?.id).toBe('gx')
    expect(body.events.length).toBeGreaterThan(0)

    // 无 specStore / 规格未注册 → spec 为 null，导出不失败
    const routerNoSpec = createGraphRunRouter({ graphService: service, eventLog })
    const ctx2 = await invoke(routerNoSpec, 'get', `/api/graph/runs/${runId}/export`)
    expect(ctx2.status).toBe(200)
    expect((ctx2.body as { spec: unknown }).spec).toBeNull()

    // run 不存在 → 404 {error}
    const miss = await invoke(router, 'get', '/api/graph/runs/run-nope-9/export')
    expect(miss.status).toBe(404)
    expect((miss.body as { error: string }).error).toBeTruthy()
  })

  // P3 台账（导出无 limit，顺延 P4 清偿）：?limit= 控制事件条数——默认 10000、上限
  // 10000；响应附 eventsTotal/eventsTruncated 供消费方识别截断。
  it('GET /api/graph/runs/:id/export honors ?limit= with default/max 10000 (P3 台账 导出 limit)', async () => {
    const eventLog = new InMemoryEventLogStore()
    const service = new GraphService({ eventLog })
    service.registerGraph(new GraphBuilder('gl', 'G')
      .addChannel('x', { reducer: reducers.overwrite(), default: 0 })
      .addNode(fnNode('a', async () => ({ end: true }))).setEntry('a').build())
    const { runId } = await service.startRun('gl')
    const total = await eventLog.count(runId)
    expect(total).toBeGreaterThan(0)
    const router = createGraphRunRouter({ graphService: service, eventLog })

    // 显式 limit=2 → 事件截为 2 条，eventsTotal 反映全量，eventsTruncated=true
    const limited = await invoke(router, 'get', `/api/graph/runs/${runId}/export`, undefined, { query: { limit: '2' } })
    expect(limited.status).toBe(200)
    const body = limited.body as { events: GraphLogEvent[]; eventsTotal: number; eventsTruncated: boolean }
    expect(body.events).toHaveLength(2)
    expect(body.eventsTotal).toBe(total)
    expect(body.eventsTruncated).toBe(true)

    // 无 limit → 默认 10000（全量事件在此规模下不截断）
    const full = await invoke(router, 'get', `/api/graph/runs/${runId}/export`)
    const fullBody = full.body as { events: GraphLogEvent[]; eventsTotal: number; eventsTruncated: boolean }
    expect(fullBody.events).toHaveLength(total)
    expect(fullBody.eventsTruncated).toBe(false)

    // 超上限值钳制到 10000（不报错）；非法值 → 400
    const clamped = await invoke(router, 'get', `/api/graph/runs/${runId}/export`, undefined, { query: { limit: '999999999' } })
    expect(clamped.status).toBe(200)
    expect((clamped.body as { eventsTotal: number }).eventsTotal).toBe(total)
    const bad = await invoke(router, 'get', `/api/graph/runs/${runId}/export`, undefined, { query: { limit: 'zero' } })
    expect(bad.status).toBe(400)
    expect((bad.body as { error: string }).error).toContain('limit')
  })

  it('resume endpoint answers an interrupt and completes the run (HITL closed loop)', async () => {
    const eventLog = new InMemoryEventLogStore()
    const service = new GraphService({ eventLog })
    service.registerGraph(new GraphBuilder('hitl', 'H')
      .addChannel('steps', { reducer: reducers.append<string>(), default: [] })
      .addNode(fnNode('gate', async (state) => {
        if (state['__resume:approval:task/x'] !== undefined) return { goto: ['finish'] }
        return { interrupt: { id: 'approval:task/x', value: { contractId: 'task/x' } }, goto: ['gate'] }
      }))
      .addNode(fnNode('finish', async (s) => ({ update: { steps: [JSON.stringify(s['__resume:approval:task/x'])] }, end: true })))
      .setEntry('gate').addEdge('gate', 'finish').build())
    const { runId, instance } = await service.startRun('hitl')
    expect(instance.status).toBe('awaiting-input')

    const router = createGraphRunRouter({ graphService: service, eventLog })
    const ctx = await invoke(router, 'post', `/api/graph/runs/${runId}/resume`,
      { interruptId: 'approval:task/x', value: 'approved' },
      { state: { user: { id: 'alice', username: 'alice', role: 'user' } } })
    expect(ctx.status).toBe(200)
    expect((ctx.body as { instance: { status: string } }).instance.status).toBe('completed')
    expect(((ctx.body as { instance: { state: { steps: string[] } } }).instance).state.steps).toEqual([
      JSON.stringify({ decision: 'approved', approver: 'alice' }),
    ])
  })

  it('fork endpoint derives a new runId from the latest checkpoint', async () => {
    const eventLog = new InMemoryEventLogStore()
    const service = new GraphService({ eventLog })
    service.registerGraph(new GraphBuilder('g', 'G')
      .addChannel('x', { reducer: reducers.overwrite(), default: 0 })
      .addNode(fnNode('gate', async () => ({ interrupt: { id: 'i1', value: {} }, goto: ['gate'] })))
      .addNode(fnNode('done', async () => ({ end: true })))
      .setEntry('gate').addEdge('gate', 'done').build())
    const { runId } = await service.startRun('g')

    const router = createGraphRunRouter({ graphService: service, eventLog })
    const ctx = await invoke(router, 'post', `/api/graph/runs/${runId}/fork`, {})
    expect(ctx.status).toBe(200)
    expect((ctx.body as { forkedFrom: string }).forkedFrom).toBe(runId)
    expect((ctx.body as { runId: string }).runId).not.toBe(runId)
  })

  it('resume endpoint overrides the client-reported approver with the authenticated user (审查 #1)', async () => {
    const eventLog = new InMemoryEventLogStore()
    const service = new GraphService({ eventLog })
    service.registerGraph(new GraphBuilder('hitl-rest', 'H')
      .addChannel('decision', { reducer: reducers.overwrite(), default: '' })
      .addNode(fnNode('gate', async (state) => {
        const v = state['__resume:approval:task/r']
        if (v !== undefined) return { goto: ['finish'], update: { decision: JSON.stringify(v) } }
        return { interrupt: { id: 'approval:task/r', value: {} }, goto: ['gate'] }
      }))
      .addNode(fnNode('finish', async () => ({ end: true })))
      .setEntry('gate').addEdge('gate', 'finish').build())
    const { runId } = await service.startRun('hitl-rest')

    const router = createGraphRunRouter({ graphService: service, eventLog })
    const ctx = await invoke(router, 'post', `/api/graph/runs/${runId}/resume`,
      { interruptId: 'approval:task/r', value: { decision: 'approved', approver: 'mallory' } },
      { state: { user: { username: 'alice', role: 'user' } } })
    expect(ctx.status).toBe(200)
    await vi.waitFor(() => expect(service.getRun(runId)?.instance.status).toBe('completed'))
    const decision = (service.getRun(runId)?.instance.state as { decision?: string }).decision ?? ''
    // 客户端自报的 mallory 被认证主体 alice 覆盖
    expect(JSON.parse(decision)).toEqual({ decision: 'approved', approver: 'alice' })
  })

  it('rejects an anonymous approval resume even when the body names an approver', async () => {
    vi.stubEnv('AISTUDIO_LOCAL_OPERATOR', '')
    try {
      const eventLog = new InMemoryEventLogStore()
      const service = new GraphService({ eventLog })
      service.registerGraph(new GraphBuilder('hitl-anonymous', 'H')
        .addNode(fnNode('gate', async (state) => {
          if (state['__resume:approval:task/anon'] !== undefined) return { goto: ['finish'] }
          return { interrupt: { id: 'approval:task/anon', value: {} }, goto: ['gate'] }
        }))
        .addNode(fnNode('finish', async () => ({ end: true })))
        .setEntry('gate').addEdge('gate', 'finish').build())
      const { runId } = await service.startRun('hitl-anonymous')
      const router = createGraphRunRouter({ graphService: service, eventLog })
      const ctx = await invoke(router, 'post', `/api/graph/runs/${runId}/resume`, {
        interruptId: 'approval:task/anon',
        value: { decision: 'approved', approver: 'mallory' },
      })
      expect(ctx.status).toBe(401)
      expect(service.getRun(runId)?.instance.status).toBe('awaiting-input')
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('specs endpoints persist and list GraphSpecs (台账 i)', async () => {
    const specStore = new GraphSpecStore()
    const router = createGraphRunRouter({
      graphService: new GraphService({ eventLog: new InMemoryEventLogStore() }),
      eventLog: new InMemoryEventLogStore(),
      specStore,
    })
    const saved = await invoke(router, 'post', '/api/graph/specs', {
      id: 'spec-1', version: 1,
      channels: { done: { reducer: 'overwrite', default: false } },
      nodes: [{ id: 'a', type: 'function', config: {} }],
      edges: [], entryNode: 'a', limits: { maxSteps: 10 },
    })
    expect(saved.status).toBe(200)
    const list = await invoke(router, 'get', '/api/graph/specs')
    expect((list.body as { specs: Array<{ id: string }> }).specs.map(s => s.id)).toEqual(['spec-1'])
  })

  it('POST /api/graph/specs validates structure (P4：保存即校验) + 标 origin=editor + 拒绝伪装 template', async () => {
    const specStore = new GraphSpecStore()
    const router = createGraphRunRouter({
      graphService: new GraphService({ eventLog: new InMemoryEventLogStore() }),
      eventLog: new InMemoryEventLogStore(),
      specStore,
    })
    const bad = await invoke(router, 'post', '/api/graph/specs', {
      id: 'bad', version: 1, channels: {}, nodes: [], edges: [], entryNode: 'a',
      limits: { maxSteps: 10 },
    })
    expect(bad.status).toBe(400)
    expect((bad.body as { error: string }).error).toMatch(/entry/i)

    const spoof = await invoke(router, 'post', '/api/graph/specs', {
      id: 'spoof', version: 1, channels: {},
      nodes: [{ id: 'a', type: 'function', config: {} }], edges: [], entryNode: 'a',
      limits: { maxSteps: 10 }, origin: 'template',
    })
    expect(spoof.status).toBe(400)

    const good = await invoke(router, 'post', '/api/graph/specs', {
      id: 'good', version: 1, channels: {},
      nodes: [{ id: 'a', type: 'function', config: {} }], edges: [], entryNode: 'a',
      limits: { maxSteps: 10 },
    })
    expect(good.status).toBe(200)
    expect(specStore.get('good')?.origin).toBe('editor')
  })

  it('POST /api/graph/specs 拒绝非法形状 id 与保留 id __file-seed-complete__（2026-09-12 审查：防覆写种子标记行致重启后 spec 静默消失）', async () => {
    const specStore = new GraphSpecStore()
    const router = createGraphRunRouter({
      graphService: new GraphService({ eventLog: new InMemoryEventLogStore() }),
      eventLog: new InMemoryEventLogStore(),
      specStore,
    })
    const body = { version: 1, channels: {}, nodes: [{ id: 'a', type: 'function', config: {} }], edges: [], entryNode: 'a', limits: { maxSteps: 10 } }
    const badShape = await invoke(router, 'post', '/api/graph/specs', { ...body, id: '../escape' })
    expect(badShape.status).toBe(400)
    const seed = await invoke(router, 'post', '/api/graph/specs', { ...body, id: '__file-seed-complete__' })
    expect(seed.status).toBe(400)
    expect(specStore.get('__file-seed-complete__')).toBeUndefined()
  })

  it('DELETE /api/graph/specs/:id removes editor specs; 404 unknown (P4)', async () => {
    const specStore = new GraphSpecStore()
    await specStore.save({
      id: 'editor-1', version: 1, channels: {},
      nodes: [{ id: 'a', type: 'function', config: {} }], edges: [], entryNode: 'a',
      limits: { maxSteps: 10 }, origin: 'editor',
    })
    const router = createGraphRunRouter({
      graphService: new GraphService({ eventLog: new InMemoryEventLogStore() }),
      eventLog: new InMemoryEventLogStore(),
      specStore,
    })
    const hit = await invoke(router, 'delete', '/api/graph/specs/editor-1')
    expect(hit.status).toBe(200)
    expect(specStore.get('editor-1')).toBeUndefined()
    const miss = await invoke(router, 'delete', '/api/graph/specs/editor-1')
    expect(miss.status).toBe(404)
  })

  it('POST /api/graph/specs/:id/runs 走 specRuntime；未装配 501 (P4 试跑)', async () => {
    const specStore = new GraphSpecStore()
    const routerBare = createGraphRunRouter({
      graphService: new GraphService({ eventLog: new InMemoryEventLogStore() }),
      eventLog: new InMemoryEventLogStore(),
      specStore,
    })
    const unavailable = await invoke(routerBare, 'post', '/api/graph/specs/x1/runs')
    expect(unavailable.status).toBe(501)

    const started: string[] = []
    const router = createGraphRunRouter({
      graphService: new GraphService({ eventLog: new InMemoryEventLogStore() }),
      eventLog: new InMemoryEventLogStore(),
      specStore,
      specRuntime: {
        startRun: async (specId: string) => {
          started.push(specId)
          return { runId: 'run-1', instance: { status: 'running' } }
        },
      },
    })
    const ok = await invoke(router, 'post', '/api/graph/specs/x1/runs')
    expect(ok.status).toBe(200)
    expect((ok.body as { runId: string }).runId).toBe('run-1')
    expect(started).toEqual(['x1'])
  })

  it('GET /api/graph/specs/:id returns {id, version, spec}; 404 carries {error} (P3 台账 #25)', async () => {
    const specStore = new GraphSpecStore()
    await specStore.save({
      id: 'spec-1', version: 2, channels: {}, nodes: [], edges: [], entryNode: 'a',
      limits: { maxSteps: 10 },
    })
    const router = createGraphRunRouter({
      graphService: new GraphService({ eventLog: new InMemoryEventLogStore() }),
      eventLog: new InMemoryEventLogStore(),
      specStore,
    })

    const hit = await invoke(router, 'get', '/api/graph/specs/spec-1')
    expect(hit.status).toBe(200)
    const body = hit.body as { id: string; version: number; spec: { id: string } }
    expect(body).toEqual({
      id: 'spec-1', version: 2,
      spec: { id: 'spec-1', version: 2, channels: {}, nodes: [], edges: [], entryNode: 'a', limits: { maxSteps: 10 } },
    })

    const miss = await invoke(router, 'get', '/api/graph/specs/spec-404')
    expect(miss.status).toBe(404)
    expect((miss.body as { error: string }).error).toBeTruthy()
  })
})

// ---------------------------------------------------------------------------
// 审批桥接
// ---------------------------------------------------------------------------

describe('resumeApprovalForContract', () => {
  it('maps contract id → pendingInterrupt approval:<id> → resume (old endpoint bridge)', async () => {
    const eventLog = new InMemoryEventLogStore()
    const service = new GraphService({ eventLog })
    service.registerGraph(new GraphBuilder('hitl', 'H')
      .addChannel('done', { reducer: reducers.overwrite(), default: '' })
      .addNode(fnNode('gate', async (state) => {
        if (state['__resume:approval:task/y'] !== undefined) return { goto: ['finish'] }
        return { interrupt: { id: 'approval:task/y', value: {} }, goto: ['gate'] }
      }))
      .addNode(fnNode('finish', async (s) => ({ update: { done: String(s['__resume:approval:task/y']) }, end: true })))
      .setEntry('gate').addEdge('gate', 'finish').build())
    const { runId } = await service.startRun('hitl')

    const result = await resumeApprovalForContract({ graphService: service, eventLog }, 'task/y', 'approved')
    expect(result).toEqual({ ok: true, runId })
    expect(service.getRun(runId)?.instance.status).toBe('completed')
  })

  it('returns ok:false when no pending approval interrupt exists', async () => {
    const eventLog = new InMemoryEventLogStore()
    const result = await resumeApprovalForContract(
      { graphService: new GraphService({ eventLog }), eventLog }, 'task/none', 'approved')
    expect(result.ok).toBe(false)
  })

  it('forwards the authenticated approver as the resume decision value (审查 #1)', async () => {
    const eventLog = new InMemoryEventLogStore()
    const service = new GraphService({ eventLog })
    service.registerGraph(new GraphBuilder('hitl-approver', 'H')
      .addChannel('decision', { reducer: reducers.overwrite(), default: '' })
      .addNode(fnNode('gate', async (state) => {
        const v = state['__resume:approval:task/z']
        if (v !== undefined) return { goto: ['finish'], update: { decision: JSON.stringify(v) } }
        return { interrupt: { id: 'approval:task/z', value: {} }, goto: ['gate'] }
      }))
      .addNode(fnNode('finish', async () => ({ end: true })))
      .setEntry('gate').addEdge('gate', 'finish').build())
    const { runId } = await service.startRun('hitl-approver')

    const result = await resumeApprovalForContract(
      { graphService: service, eventLog }, 'task/z', 'approved', 'alice')
    expect(result).toEqual({ ok: true, runId })
    await vi.waitFor(() => expect(service.getRun(runId)?.instance.status).toBe('completed'))
    const decision = (service.getRun(runId)?.instance.state as { decision?: string }).decision ?? ''
    expect(JSON.parse(decision)).toEqual({ decision: 'approved', approver: 'alice' })
  })
})

// ---------------------------------------------------------------------------
// 审批身份盖章（2026-09-10 风险审查 #1）
// ---------------------------------------------------------------------------

describe('stampApproverIdentity', () => {
  it('wraps primitive decisions and overwrites self-reported approver', () => {
    expect(stampApproverIdentity(true, 'alice')).toEqual({ decision: 'approved', approver: 'alice' })
    expect(stampApproverIdentity('rejected', 'alice')).toEqual({ decision: 'rejected', approver: 'alice' })
    expect(stampApproverIdentity({ decision: 'approved', approver: 'mallory' }, 'alice'))
      .toEqual({ decision: 'approved', approver: 'alice' })
    expect(stampApproverIdentity({ approved: true }, 'alice'))
      .toEqual({ approved: true, approver: 'alice' })
  })

  it('stamps every entry of a bulk decisions array; leaves non-decision payloads untouched', () => {
    expect(stampApproverIdentity(
      { decisions: [{ decision: 'approved', approver: 'a' }, { decision: 'approved', approver: 'b' }] }, 'alice'))
      .toEqual({ decisions: [{ decision: 'approved', approver: 'alice' }, { decision: 'approved', approver: 'alice' }] })
    const payload = { timeout: { ms: 1000, onTimeout: 'escalate' }, loopId: 'l1' }
    expect(stampApproverIdentity(payload, 'alice')).toBe(payload)
    expect(stampApproverIdentity(null, 'alice')).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// socket 转发
// ---------------------------------------------------------------------------

describe('graph socket namespace', () => {
  it('fans service events out to run:<runId> rooms; subscribe replays history', async () => {
    const eventLog = new InMemoryEventLogStore()
    const service = new GraphService({ eventLog })

    const rooms = new Map<string, Array<{ event: string; payload: unknown }>>()
    const sockets: SocketLike[] = []
    const io: SocketIOLike = {
      of: () => ({
        on: (_e, listener) => {
          const socket: SocketLike = {
            on: (event, cb) => {
              if (event === 'subscribe') (cb as (runId: string) => void)('run-1')
            },
            join: () => {}, leave: () => {},
            emit: (event, payload) => {
              const list = rooms.get('socket') ?? []
              list.push({ event, payload })
              rooms.set('socket', list)
            },
          }
          sockets.push(socket)
          listener(socket)
        },
        to: (room: string) => ({
          emit: (event: string, payload: unknown) => {
            const list = rooms.get(room) ?? []
            list.push({ event, payload })
            rooms.set(room, list)
          },
        }),
      }),
    }

    setupGraphSocketNamespace(io, service, eventLog)

    service.registerGraph(new GraphBuilder('g', 'G')
      .addChannel('x', { reducer: reducers.overwrite(), default: 0 })
      .addNode(fnNode('a', async () => ({ end: true }))).setEntry('a').build())
    const { runId } = await service.startRun('g')

    await new Promise(r => setImmediate(r))
    const runRoom = rooms.get(`run:${runId}`) ?? []
    expect(runRoom.length).toBeGreaterThan(0)
    expect(runRoom.every(e => e.event === 'graph:event')).toBe(true)
    // 订阅回放（graph:history）在连接时发出
    expect((rooms.get('socket') ?? []).some(e => e.event === 'graph:history')).toBe(true)
  })

  // P3 台账（前端去重的服务端前提）：实时 graph:event 补挂 eid（= 事件日志 append
  // 生成的 `<runId>-<seq>`）——首连双发场景（history 50 条 ∩ 实时流）前端按 eid 去重，
  // 要求两份拷贝携带同一 id。
  it('attaches eid to live graph:event payloads (matches event log eids)', async () => {
    const eventLog = new InMemoryEventLogStore()
    const service = new GraphService({ eventLog })

    const rooms = new Map<string, Array<{ event: string; payload: unknown }>>()
    const io: SocketIOLike = {
      of: () => ({
        on: (_e, listener) => {
          listener({
            on: (event, cb) => {
              if (event === 'subscribe') (cb as (runId: string) => void)('run-1')
            },
            join: () => {}, leave: () => {},
            emit: (event, payload) => {
              const list = rooms.get('socket') ?? []
              list.push({ event, payload })
              rooms.set('socket', list)
            },
          })
        },
        to: (room: string) => ({
          emit: (event, payload) => {
            const list = rooms.get(room) ?? []
            list.push({ event, payload })
            rooms.set(room, list)
          },
        }),
      }),
    }

    setupGraphSocketNamespace(io, service, eventLog)

    service.registerGraph(new GraphBuilder('g', 'G')
      .addChannel('x', { reducer: reducers.overwrite(), default: 0 })
      .addNode(fnNode('a', async () => ({ update: { x: 1 }, end: true }))).setEntry('a').build())
    const { runId } = await service.startRun('g')

    // 双微任务链 flush（实现与 graph-socket 注释对齐）+ 宏任务兜底
    await new Promise(r => setImmediate(r))
    await new Promise(r => setTimeout(r, 0))

    const logged = await eventLog.query(runId)
    expect(logged.length).toBeGreaterThan(0)
    expect(logged.every(e => typeof e.eid === 'string' && e.eid.length > 0)).toBe(true)

    const runRoom = rooms.get(`run:${runId}`) ?? []
    expect(runRoom.length).toBe(logged.length)
    const loggedEids = new Set(logged.map(e => e.eid))
    for (const msg of runRoom) {
      const payload = msg.payload as { eid?: unknown }
      expect(typeof payload.eid).toBe('string')
      expect(loggedEids.has(payload.eid as string)).toBe(true) // 实时 eid = 日志 eid
    }
    // 同一 run 的实时事件 eid 互不相同（同 tick 多事件不串号）
    const eids = runRoom.map(m => (m.payload as { eid: string }).eid)
    expect(new Set(eids).size).toBe(eids.length)
  })
})

// ---------------------------------------------------------------------------
// shadow 对比规则
// ---------------------------------------------------------------------------

describe('compareEventSequences', () => {
  it('matches identical legacy/shadow sequences at 100% (ts-insensitive)', () => {
    const legacyEvents: LoopEvent[] = [
      { type: 'loop.created', loop: {} as never, ts: '1' },
      { type: 'loop.task-discovered', loopId: 'l', contract: {} as never, ts: '2' },
      { type: 'loop.task-handed-off', loopId: 'l', contractId: 'task/a', worktreeId: 'wt', ts: '3' },
      { type: 'loop.verification-complete', contractId: 'task/a', passed: true, ts: '4' },
      { type: 'loop.persisted', loopId: 'l', contractId: 'task/a', artifact: 'x', ts: '5' },
      { type: 'loop.completed', loopId: 'l', finalStats: {} as never, ts: '6' },
    ]
    const shadowEvents: GraphLogEvent[] = [
      { seq: 1, runId: 'r', graphId: 'g', ts: 1, kind: 'run.started' },
      { seq: 2, runId: 'r', graphId: 'g', ts: 2, kind: 'node.completed', nodeId: 'discovery' },
      { seq: 3, runId: 'r', graphId: 'g', ts: 3, kind: 'node.completed', nodeId: 'handoff' },
      { seq: 4, runId: 'r', graphId: 'g', ts: 4, kind: 'node.completed', nodeId: 'validation' },
      { seq: 5, runId: 'r', graphId: 'g', ts: 5, kind: 'node.completed', nodeId: 'persistence' },
      { seq: 6, runId: 'r', graphId: 'g', ts: 6, kind: 'run.completed' },
    ]
    const result = compareEventSequences(legacyEvents, shadowEvents, 'l')
    expect(result.matchRate).toBe(1)
  })

  it('penalizes missing shadow nodes', () => {
    const legacyEvents: LoopEvent[] = [
      { type: 'loop.created', loop: {} as never, ts: '1' },
      { type: 'loop.task-discovered', loopId: 'l', contract: {} as never, ts: '2' },
      { type: 'loop.completed', loopId: 'l', finalStats: {} as never, ts: '3' },
    ]
    const shadowEvents: GraphLogEvent[] = [
      { seq: 1, runId: 'r', graphId: 'g', ts: 1, kind: 'run.completed' },
    ]
    const result = compareEventSequences(legacyEvents, shadowEvents, 'l')
    expect(result.matchRate).toBeLessThan(1)
  })
})

// ---------------------------------------------------------------------------
// 修复波 C1 — 路由面契约（patch 202 挂载 graphAssembly.router 所依赖的最小面）
// patch 侧挂载由 git apply --check / inject 门禁验证；此处钉住路由形状
// ---------------------------------------------------------------------------

describe('graph REST surface contract (C1)', () => {
  it('router exposes runs CRUD/resume/fork/replay + specs', () => {
    const a = createGraphAssembly(assemblyOpts({ mode: 'legacy' }))
    const paths = a.router.stack.map(l => l.path)
    expect(paths).toContain('/api/graph/runs')
    expect(paths).toContain('/api/graph/runs/:id')
    expect(paths).toContain('/api/graph/runs/:id/resume')
    expect(paths).toContain('/api/graph/runs/:id/fork')
    expect(paths).toContain('/api/graph/runs/:id/replay')
    expect(paths).toContain('/api/graph/specs')
  })
})

// ---------------------------------------------------------------------------
// 修复波 C4 — /graph namespace 惰性绑定（routes.ts 模块加载时 io 必为 null）
// ---------------------------------------------------------------------------

function makeIOLike() {
  const rooms = new Map<string, Array<{ event: string; payload: unknown }>>()
  const io: SocketIOLike = {
    of: () => ({
      on: (_e, listener) => {
        listener({ on: () => {}, join: () => {}, leave: () => {}, emit: () => {} })
      },
      to: (room: string) => ({
        emit: (event: string, payload: unknown) => {
          const list = rooms.get(room) ?? []
          list.push({ event, payload })
          rooms.set(room, list)
        },
      }),
    }),
  }
  return { io, rooms }
}

describe('graph socket lazy binding (C4)', () => {
  it('binds lazily once the io factory starts returning an instance', async () => {
    let ioInstance: SocketIOLike | null = null
    const a = createGraphAssembly(assemblyOpts({
      mode: 'legacy',
      io: () => ioInstance,
      socketRetryMs: 1,
      socketRetryMax: 50,
    }))
    // 模块加载期 getGroupChatServer() 尚为 null → 首次绑定必然失败，进入重试
    expect(a.socketConnected()).toBe(false)
    ioInstance = makeIOLike().io
    await vi.waitFor(() => expect(a.socketConnected()).toBe(true))
    a.stop()
  })

  it('caps retries and warns exactly once via the assembly log channel', async () => {
    const log = vi.fn()
    const a = createGraphAssembly(assemblyOpts({
      io: () => null,
      socketRetryMs: 1,
      socketRetryMax: 3,
      log,
    }))
    await vi.waitFor(() =>
      expect(log).toHaveBeenCalledWith(expect.stringContaining('not bound after 3 retries')))
    expect(log.mock.calls.filter(c => String(c[0]).includes('not bound'))).toHaveLength(1)
    a.stop()
  })
})

// ---------------------------------------------------------------------------
// 修复波 C3 — scheduleLoop 桥接（on 模式下 controllers/loop.ts 创建/更新 loop 后调用）
// ---------------------------------------------------------------------------

function cronSchedule(): LoopInstance['schedule'] {
  return { mode: 'cron', cron: '*/5 * * * *', timezone: 'UTC' }
}

/** 永不停机谓词：stopMet channel 恒 false → run 结束后 idle + 重排（区别于空串停机条件的启发式兜底） */
const NEVER_STOP = JSON.stringify({ op: 'truthy', path: 'stopMet' })

describe('loopTickTarget.scheduleLoop (C3)', () => {
  function onAssembly(rec: ReturnType<typeof makeRecordingStore>) {
    return createGraphAssembly(assemblyOpts({
      mode: 'on',
      engineDeps: { ...makeEngineDeps(), store: rec.store } as unknown as GraphAssemblyOpts['engineDeps'],
    }))
  }

  it('ticks a due idle loop immediately (scheduleLoop → spawner.tickNow)', async () => {
    const loop = makeLoop()
    loop.stopCondition = NEVER_STOP
    loop.schedule = cronSchedule()
    loop.nextTickAt = new Date(Date.now() - 60_000).toISOString()
    const rec = makeRecordingStore([loop])
    const a = onAssembly(rec)
    // 重排后的时刻与动作前的时刻比，不与断言当时的时刻比：断言在 run 之后执行，排到的下一个刻度
    // 可能在 run 期间已经到点（2026-12-23 v1.0.36 发版轮实录：18:19:59 排到 18:20:00.000，
    // 1 秒后断言 18:20:00.962 → 假红）。收尾把时钟拨到排定时刻之后重断言一次，钉住这一点。
    const startedAt = Date.now()
    a.loopTickTarget.scheduleLoop(loop)
    // run 全链路（discovery 空 → stop-check end）→ 回 idle + 重排 + 迭代数 +1
    await vi.waitFor(() => {
      const cur = rec.byId.get('loop-1')!
      expect(cur.status).toBe('idle')
      expect(cur.stats.currentIteration).toBe(1)
      expect(new Date(cur.nextTickAt!).getTime()).toBeGreaterThan(startedAt)
    })
    const rescheduled = new Date(rec.byId.get('loop-1')!.nextTickAt!).getTime()
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(rescheduled + 1_000)
      expect(rescheduled).toBeGreaterThan(startedAt)
    } finally {
      vi.useRealTimers()
    }
    expect(rec.updates.some(u => u.patch.status === 'running')).toBe(true)
    a.stop()
  })

  it('ignores manual schedule, future nextTickAt and non-idle loops', async () => {
    const manual = makeLoop()
    const future = makeLoop(); future.id = 'future'
    future.schedule = cronSchedule()
    future.nextTickAt = new Date(Date.now() + 3600_000).toISOString()
    const running = makeLoop(); running.id = 'running'
    running.schedule = cronSchedule()
    running.nextTickAt = new Date(Date.now() - 60_000).toISOString()
    running.status = 'running'
    const rec = makeRecordingStore([manual, future, running])
    const a = onAssembly(rec)
    a.loopTickTarget.scheduleLoop(manual)
    a.loopTickTarget.scheduleLoop(future)
    a.loopTickTarget.scheduleLoop(running)
    await new Promise(r => setTimeout(r, 20))
    expect(rec.updates).toHaveLength(0)
    a.stop()
  })
})

// ---------------------------------------------------------------------------
// P2 Task 1 — 台账①②：cron loop 自启 + socket 事件补试
// ---------------------------------------------------------------------------

describe('P2 调度收尾（台账①②）', () => {
  function onAssembly(rec: ReturnType<typeof makeRecordingStore>, over: Partial<GraphAssemblyOpts> = {}) {
    return createGraphAssembly(assemblyOpts({
      mode: 'on',
      engineDeps: { ...makeEngineDeps(), store: rec.store } as unknown as GraphAssemblyOpts['engineDeps'],
      ...over,
    }))
  }

  it('台账①: scheduleLoop arms a brand-new cron loop — computes first nextTickAt, persists it, poll fires the first run', async () => {
    const loop = makeLoop()
    loop.stopCondition = NEVER_STOP
    loop.schedule = cronSchedule() // */5 * * * * —— computeNextTick 必给未来时间
    loop.nextTickAt = null // 新建 loop 从未 tick 过
    const rec = makeRecordingStore([loop])
    const a = onAssembly(rec)

    // 与动作前的时刻比：断言在异步之后执行，排到的下一个刻度可能已经到了（同 C3 首例）
    const startedAt = Date.now()
    a.loopTickTarget.scheduleLoop(loop)

    // 首次时间落库（经 store 写回）
    await vi.waitFor(() => expect(rec.byId.get('loop-1')!.nextTickAt).not.toBeNull())
    const armed = new Date(rec.byId.get('loop-1')!.nextTickAt!).getTime()
    expect(armed).toBeGreaterThan(startedAt)

    // 到期后 poll 周期内触发首 run：跑完回 idle、迭代 +1
    rec.byId.get('loop-1')!.nextTickAt = new Date(Date.now() - 1_000).toISOString()
    await a.spawner!.poll()
    await vi.waitFor(() => {
      const cur = rec.byId.get('loop-1')!
      expect(cur.status).toBe('idle')
      expect(cur.stats.currentIteration).toBe(1)
    })
    a.stop()
  })

  it('台账②: a loop event retries the /graph socket binding after scheduled retries gave up (C4 补试)', async () => {
    let ioInstance: SocketIOLike | null = null
    const loop = makeLoop()
    loop.stopCondition = NEVER_STOP
    loop.schedule = cronSchedule()
    loop.nextTickAt = new Date(Date.now() - 60_000).toISOString() // 已到期 → scheduleLoop 立即起 run
    const rec = makeRecordingStore([loop])
    const a = onAssembly(rec, {
      io: () => ioInstance,
      socketRetryMs: 60_000, // 定时重试窗口拉满——本次绑定只能靠事件补试
      socketRetryMax: 1,
    })
    expect(a.socketConnected()).toBe(false)

    ioInstance = makeIOLike().io
    a.loopTickTarget.scheduleLoop(loop) // run 结束 → loop.tick-complete 经 bridgeLoopEvent 出站 → 补试绑定

    await vi.waitFor(() => expect(a.socketConnected()).toBe(true))
    a.stop()
  })
})

// ---------------------------------------------------------------------------
// 修复波 C2 + I9 — start()：注册表重建 + running loop 孤儿恢复 + 轮询启动
// ---------------------------------------------------------------------------

describe('assembly start(): crash recovery (C2/I9)', () => {
  function onAssembly(rec: ReturnType<typeof makeRecordingStore>, over: Partial<GraphAssemblyOpts> = {}) {
    return createGraphAssembly(assemblyOpts({
      mode: 'on',
      engineDeps: { ...makeEngineDeps(), store: rec.store } as unknown as GraphAssemblyOpts['engineDeps'],
      ...over,
    }))
  }

  it('rebuilds the run registry, rewrites stale running loops to paused and arms auto-resume', async () => {
    const loop = makeLoop()
    loop.status = 'running'
    loop.stopCondition = NEVER_STOP
    loop.schedule = cronSchedule()
    const rec = makeRecordingStore([loop])
    const eventLog = new InMemoryEventLogStore()
    await eventLog.append({ runId: 'run-loop-loop-1-7', graphId: 'loop-loop-1', ts: 1, kind: 'run.started', payload: {} })
    const a = onAssembly(rec, { eventLog })
    await a.start()

    // 注册表重建：重启前的 run 重新可查（awaiting-input 的仍可 resume）
    expect(a.graphService.getRun('run-loop-loop-1-7')).not.toBeNull()
    // 崩溃孤儿：running → paused + 过期 nextTickAt（恢复标记）+ restart-recovery 台账事件
    const recovered = rec.byId.get('loop-1')!
    expect(recovered.status).toBe('paused')
    expect(new Date(recovered.nextTickAt!).getTime()).toBeLessThanOrEqual(Date.now())
    expect(rec.events.some(e =>
      e.type === 'loop.stuck' && String((e as { reason?: string }).reason).includes('restart-recovery'))).toBe(true)

    // spawner 轮询命中白名单 → 自动恢复触发一次，跑完回 idle + 重排
    // 与动作前的时刻比：断言在 run 之后执行，重排到的下一个刻度可能已经到了（同 C3 首例）
    const startedAt = Date.now()
    await a.spawner!.poll()
    await vi.waitFor(() => {
      const cur = rec.byId.get('loop-1')!
      expect(cur.status).toBe('idle')
      expect(new Date(cur.nextTickAt!).getTime()).toBeGreaterThan(startedAt)
    })
    // 白名单一次性：loop 已 idle，重复 poll 不再触发（无新迭代）
    const iterations = rec.byId.get('loop-1')!.stats.currentIteration
    await a.spawner!.poll()
    await new Promise(r => setTimeout(r, 20))
    expect(rec.byId.get('loop-1')!.stats.currentIteration).toBe(iterations)
    a.stop()
  })

  it('never auto-resumes user-paused loops (absent from the recovery whitelist)', async () => {
    const loop = makeLoop()
    loop.status = 'paused'
    loop.schedule = cronSchedule()
    loop.nextTickAt = new Date(Date.now() - 60_000).toISOString()
    const rec = makeRecordingStore([loop])
    const a = onAssembly(rec)
    await a.start()
    await a.spawner!.poll()
    await new Promise(r => setTimeout(r, 20))
    expect(rec.byId.get('loop-1')!.status).toBe('paused')
    expect(rec.updates.filter(u => u.id === 'loop-1')).toHaveLength(0)
    a.stop()
  })

  it('is idempotent: a second start() neither re-rebuilds nor re-arms recovery', async () => {
    const loop = makeLoop()
    loop.status = 'running'
    const rec = makeRecordingStore([loop])
    const a = onAssembly(rec)
    await a.start()
    const stuckCount = rec.events.filter(e => e.type === 'loop.stuck').length
    await a.start()
    expect(rec.events.filter(e => e.type === 'loop.stuck')).toHaveLength(stuckCount)
    a.stop()
  })
})

// ---------------------------------------------------------------------------
// 修复波 I7 — 成本断链闭合：phase 节点 → recordCost → run 累计 + cost.recorded 事件日志
// ---------------------------------------------------------------------------

describe('cost wiring (I7)', () => {
  it('streams phase-node cost into the run: recordCost calls, cost.recorded events, totalCost', async () => {
    const eventLog = new InMemoryEventLogStore()
    const costs: number[] = []
    const service = new GraphService({ eventLog, deps: { recordCost: (n: number) => costs.push(n) } })
    const def = compileLoopToDef(makeLoop(), makeEngineDeps() as never, { appendById: appendContractsById })
    service.registerGraph(def)
    const { runId } = await service.startRun(def.id)

    const tier = new BudgetGuard(() => {}).estimateTickCost(makeLoop())
    expect(costs.length).toBeGreaterThanOrEqual(1) // discovery 至少计费一次
    expect(costs.every(c => c === tier)).toBe(true) // 档位单一事实源 = BudgetGuard.estimateTickCost
    const events = await eventLog.query(runId)
    expect(events.some(e => e.kind === 'cost.recorded')).toBe(true)
    expect(service.getRun(runId)!.instance.totalCost).toBe(tier * costs.length)
  })
})

// ---------------------------------------------------------------------------
// T5（模板语义随实例化，2026-09-11）→ 2026-09-12 审查收口：template.meta.gateCommands
// 是 REST 可写数据（POST /loops body.template、PATCH /loops/:id），不得成为宿主机
// execFile 执行来源——withTemplateDeps 一律返回原 deps，白名单之外的模板命令仅 warn。
// ---------------------------------------------------------------------------

describe('withTemplateDeps (template gateCommands never extend executable list)', () => {
  it('drops template commands outside the configured whitelist and returns base deps untouched', () => {
    const base = { gateCommands: [{ name: 'lint', kind: 'validator' as const, cmd: 'npm run lint' }] }
    // 本文件 makeLoop() 无参数——template 以展开覆盖注入
    const loop: LoopInstance = {
      ...makeLoop(),
      template: { specId: 'spec-tpl', meta: { gateCommands: ['npm test', 'npm run lint'] } },
    }
    const warns: string[] = []
    const baseWithLog = { ...base, log: (m: string) => warns.push(m) }
    const merged = withTemplateDeps(baseWithLog as never, loop)
    // 执行清单不扩充：'npm test' 不在白名单 → 丢弃；deps 原样返回
    expect(merged).toBe(baseWithLog as never)
    expect(merged.gateCommands!.map(c => c.cmd)).toEqual(['npm run lint'])
    expect(warns.some(w => w.includes('npm test'))).toBe(true)
  })

  it('no template gateCommands → deps untouched (same reference)', () => {
    const loop = makeLoop()
    expect(withTemplateDeps({ gateCommands: undefined } as never, loop).gateCommands).toBeUndefined()
    const withTplNoCommands: LoopInstance = { ...makeLoop(), template: { specId: 's', meta: { goal: 'g' } } }
    const base = { gateCommands: [{ name: 'lint', kind: 'validator' as const, cmd: 'npm run lint' }] }
    expect(withTemplateDeps(base as never, withTplNoCommands)).toBe(base)
  })
})
