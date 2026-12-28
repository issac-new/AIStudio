// L064 A1：ITF 真实轨迹回放对账、自守测试、现场 Quint 模拟（抽样非证明）与 BFS 参考模型穷举核对。
// 口径说明：
// - 固定夹具与现场 Quint 正常轨迹来自 column_dispatch.qnt 的真实 `quint run` 输出（#meta.status='ok'），
//   逐步回放到真实 shouldDedupColumnStep（内存台账桥 + 真实文件台账桥）必须全轨迹一致。
// - 旧实现语义等价于去重查询不传 stepId（仅按 provider=target 去重），用同一真实函数桥接复现：
//   夹具轨迹在旧规则桥上报 matched=false（先见红），换回步骤级 stepId 桥全过（后见绿）。
// - 本机 Quint 可用时现场生成新轨迹与临时 BUGGY 副本反例；TLC/Apalache 不可用（D2），
//   不把 `quint run` 抽样绿灯称作证明；全状态覆盖由本文件 BFS（队列清空校验）承担。
import { describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  appendDispatchOutcome, hasRecentDispatch, readDispatchLedger,
  shouldDedupColumnStep, type DispatchLedgerEntry,
} from '../../governance/dispatch-ledger'
import {
  decodeItfValue, getItfVar, itfActionName, itfMapGet, observationEquals, readItfObservation,
  replayTrace, sameStringSet, type ColumnDispatchObservation, type ItfReplayAdapter,
} from '../itf-replay'

const WINDOW_MS = 30 * 60 * 1000
const EXPIRE_MS = 31 * 60 * 1000
const BASE_CLOCK = 1_800_000_000_000
const TASK_ID = 'l064-itf-task'
const COLUMN = 'review'
const TARGET = 'zcode'
const STEP_ORDER = ['qa', 'approve'] as const
const FIXTURE_DIR = join(__dirname, 'fixtures', 'column-dispatch')
const REPO_MODEL = join(__dirname, '..', 'quint', 'column_dispatch.qnt')

type BridgeMode = 'step' | 'provider'
type ActionName = 'enterColumn' | 'expireWindow' | 'step:qa' | 'step:approve'
const ALL_BRIDGE_ACTIONS: readonly ActionName[] = ['enterColumn', 'step:qa', 'step:approve', 'expireWindow']

interface LedgerWorld {
  entries: DispatchLedgerEntry[]
  clock: number
  totalDispatched: number
}

function initialWorld(): LedgerWorld {
  return { entries: [], clock: BASE_CLOCK, totalDispatched: 0 }
}

function observeWorld(world: LedgerWorld): ColumnDispatchObservation {
  const windowDone = STEP_ORDER.filter((s) => world.entries.some(
    (e) => e.stepId === s && e.taskId === TASK_ID && world.clock - e.ts <= WINDOW_MS,
  ))
  return { windowDone: [...windowDone].sort(), totalDispatched: world.totalDispatched }
}

/** 在内存台账世界上执行一次协议动作；去重判定唯一调用线上 shouldDedupColumnStep。 */
function applyWorldAction(world: LedgerWorld, action: ActionName, mode: BridgeMode): LedgerWorld {
  const next: LedgerWorld = {
    entries: world.entries.map((e) => ({ ...e })),
    clock: world.clock,
    totalDispatched: world.totalDispatched,
  }
  const runSteps = (steps: readonly string[]) => {
    next.clock += 1_000
    for (const s of steps) {
      const match = mode === 'step'
        ? { taskId: TASK_ID, kind: 'column' as const, column: COLUMN, target: TARGET, stepId: s }
        : { taskId: TASK_ID, kind: 'column' as const, column: COLUMN, target: TARGET }
      if (!shouldDedupColumnStep(next.entries, match, WINDOW_MS, next.clock)) {
        next.entries.push({
          ts: next.clock, kind: 'column', target: TARGET, column: COLUMN,
          stepId: s, taskId: TASK_ID, reason: 'queued',
        })
        next.totalDispatched += 1
      }
    }
  }
  switch (action) {
    case 'enterColumn':
      runSteps(STEP_ORDER)
      break
    case 'step:qa':
      runSteps(['qa'])
      break
    case 'step:approve':
      runSteps(['approve'])
      break
    case 'expireWindow':
      next.clock += EXPIRE_MS
      break
    default:
      throw new Error(`内存桥未知动作：${String(action)}`)
  }
  return next
}

/** 内存台账桥：每次 step 都经真实 shouldDedupColumnStep 判定，windowDone 从真实台账条目观测得出。 */
function createMemoryBridge(mode: BridgeMode = 'step'): ItfReplayAdapter {
  let world = initialWorld()
  const runNamed = (action: string): ColumnDispatchObservation => {
    if (!(ALL_BRIDGE_ACTIONS as readonly string[]).includes(action)) {
      throw new Error(`桥接器收到未知动作名：${action}`)
    }
    world = applyWorldAction(world, action as ActionName, mode)
    return observeWorld(world)
  }
  return {
    init: () => {
      world = initialWorld()
      return observeWorld(world)
    },
    step: (action: string) => runNamed(action),
  }
}

/** 真实文件台账桥：经 appendDispatchOutcome + hasRecentDispatch 读写 JSONL（验证线上真实读写路径）。 */
function createFileLedgerBridge(): { adapter: ItfReplayAdapter; dispose: () => void; ledgerFile: () => string } {
  const prev = process.env.GOVERNANCE_DISPATCH_LEDGER
  const dir = mkdtempSync(join(tmpdir(), 'l064-itf-file-'))
  const file = join(dir, 'ledger.jsonl')
  process.env.GOVERNANCE_DISPATCH_LEDGER = file
  let clock = BASE_CLOCK
  let total = 0
  let seq = 0
  const observe = (): ColumnDispatchObservation => {
    const rows = readDispatchLedger(2_000).filter((e) => clock - e.ts <= WINDOW_MS)
    const windowDone = STEP_ORDER.filter((s) => rows.some((e) => e.stepId === s))
    return { windowDone: [...windowDone].sort(), totalDispatched: total }
  }
  return {
    ledgerFile: () => file,
    adapter: {
      init: () => {
        writeFileSync(file, '', 'utf8')
        clock = BASE_CLOCK
        total = 0
        return observe()
      },
      step: (action: string) => {
        if (action === 'expireWindow') {
          clock += EXPIRE_MS
          return observe()
        }
        if (action !== 'enterColumn') throw new Error(`文件台账桥未知动作：${action}`)
        clock += 1_000
        for (const s of STEP_ORDER) {
          const dedup = hasRecentDispatch(
            { taskId: TASK_ID, kind: 'column', column: COLUMN, target: TARGET, stepId: s },
            WINDOW_MS, clock,
          )
          if (!dedup) {
            seq += 1
            appendDispatchOutcome({
              kind: 'column', target: TARGET, column: COLUMN, stepId: s,
              taskId: TASK_ID, reason: 'queued', ts: clock, commandId: `cmd-file-${seq}`,
            })
            total += 1
          }
        }
        // 台账行数与累计实际派发数一致（文件内未被去重跳过，也没有漏写）
        expect(readDispatchLedger(2_000)).toHaveLength(total)
        return observe()
      },
    },
    dispose: () => {
      if (prev === undefined) delete process.env.GOVERNANCE_DISPATCH_LEDGER
      else process.env.GOVERNANCE_DISPATCH_LEDGER = prev
      rmSync(dir, { recursive: true, force: true })
    },
  }
}

function loadFixtureFiles(): string[] {
  return readdirSync(FIXTURE_DIR).filter((f) => f.endsWith('.itf.json')).sort()
}

function readJson(file: string): Record<string, unknown> {
  return JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
}

describe('ITF 解码器与回放器自守测试', () => {
  it('decodeItfValue 支持 #bigint/#int/#set/#tup/Option 与 #map（非字符串键、乱序键值不按位置硬解）', () => {
    expect(decodeItfValue({ '#bigint': '42' })).toBe(42)
    expect(decodeItfValue({ '#int': 7 })).toBe(7)
    expect(decodeItfValue({ '#set': ['qa', 'approve'] })).toEqual(['qa', 'approve'])
    expect(decodeItfValue({ '#tup': ['qa', { '#bigint': '1' }] })).toEqual(['qa', 1])
    expect(decodeItfValue({ tag: 'Some', value: { '#bigint': '9' } })).toBe(9)
    expect(decodeItfValue({ tag: 'None' })).toBeUndefined()

    const m1 = decodeItfValue({
      '#map': [
        [{ '#tup': ['review', { '#bigint': '2' }] }, 'second'],
        [{ '#tup': ['review', { '#bigint': '1' }] }, 'first'],
      ],
    }) as Map<unknown, unknown>
    expect(m1).toBeInstanceOf(Map)
    expect(itfMapGet(m1, ['review', 1])).toBe('first')
    expect(itfMapGet(m1, ['review', 2])).toBe('second')

    // 交换 #map 条目顺序后按键取值结果完全一致（证明不依赖数组下标顺序）
    const m2 = decodeItfValue({
      '#map': [
        [{ '#tup': ['review', { '#bigint': '1' }] }, 'first'],
        [{ '#tup': ['review', { '#bigint': '2' }] }, 'second'],
      ],
    }) as Map<unknown, unknown>
    expect(itfMapGet(m1, ['review', 1])).toBe(itfMapGet(m2, ['review', 1]))
    expect(itfMapGet(m1, ['review', 2])).toBe(itfMapGet(m2, ['review', 2]))

    expect(() => decodeItfValue({ '#bigint': String(BigInt(Number.MAX_SAFE_INTEGER) + 10n) })).toThrow()
  })

  it('变量名支持实例化 :: 后缀匹配；缺失与歧义显式抛错；call 优先于 mbt::actionTaken', () => {
    expect(getItfVar({ 'mod::windowDone': { '#set': ['qa'] } }, 'windowDone')).toEqual({ '#set': ['qa'] })
    expect(getItfVar({ 'windowDone': 'exact', 'mod::windowDone': 'prefixed' }, 'windowDone')).toBe('exact')
    expect(() => getItfVar({ 'other': 1 }, 'windowDone')).toThrow(/缺少变量/)
    expect(() => getItfVar({ 'a::windowDone': 1, 'b::windowDone': 2 }, 'windowDone')).toThrow(/歧义/)

    expect(itfActionName({ call: 'expireWindow', 'mbt::actionTaken': 'enterColumn' })).toBe('expireWindow')
    expect(itfActionName({ 'mbt::actionTaken': 'enterColumn' })).toBe('enterColumn')
  })

  it('未知动作名抛错不静默跳过；中间帧状态被篡改必在对应步报分歧（时序不错位）', () => {
    const base = readJson(join(FIXTURE_DIR, 'clean-enter-expire-reenter.itf.json'))
    const bridge = createMemoryBridge('step')
    const ok = replayTrace(base, bridge)
    expect(ok.matched).toBe(true)
    expect(ok.steps).toBeGreaterThan(0)

    const unknown = structuredClone(base) as { states: Array<Record<string, unknown>> }
    unknown.states[1].call = 'bogusAction'
    expect(() => replayTrace(unknown, bridge)).toThrow(/未知动作名/)

    const tampered = structuredClone(base) as { states: Array<Record<string, unknown>> }
    tampered.states[2].totalDispatched = { '#bigint': '999' }
    const bad = replayTrace(tampered, bridge)
    expect(bad.matched).toBe(false)
    expect(bad.firstDiffStep).toBe(2)

    expect(sameStringSet(['qa', 'approve'], ['approve', 'qa'])).toBe(true)
    expect(sameStringSet(['qa'], ['approve', 'qa'])).toBe(false)
    expect(observationEquals({ windowDone: ['qa'], totalDispatched: 1 }, { windowDone: ['qa'], totalDispatched: 2 })).toBe(false)
  })
})

describe('固定 Quint ITF 夹具恒跑回放（不依赖 Quint 是否安装）', () => {
  const files = loadFixtureFiles()

  it('夹具数量充足且全部来自正确模型（#meta.status=ok），覆盖重放去重与窗口过期再进入场景', () => {
    expect(files.length).toBeGreaterThanOrEqual(8)
    expect(files.length).toBeLessThanOrEqual(15)
    for (const f of files) {
      const j = readJson(join(FIXTURE_DIR, f))
      expect((j['#meta'] as Record<string, unknown>).status).toBe('ok')
      expect(Array.isArray(j.states)).toBe(true)
    }
    expect(files).toContain('clean-double-enter-replay.itf.json')
    expect(files).toContain('clean-enter-expire-reenter.itf.json')
    expect(files).toContain('clean-first-enter-only.itf.json')
  })

  it('真实实现桥（内存台账 shouldDedupColumnStep）回放全部夹具 matched=true 且步数非空', () => {
    let totalSteps = 0
    const seenActions = new Set<string>()
    for (const f of files) {
      const j = readJson(join(FIXTURE_DIR, f))
      for (const s of j.states as Array<Record<string, unknown>>) {
        if (typeof s.call === 'string') seenActions.add(s.call)
      }
      const r = replayTrace(j, createMemoryBridge('step'))
      expect(r.matched, `${f} 应在第 ${r.firstDiffStep} 步一致：${JSON.stringify(r)}`).toBe(true)
      expect(r.steps).toBeGreaterThan(0)
      totalSteps += r.steps
    }
    expect(totalSteps).toBeGreaterThan(0)
    expect(seenActions.has('enterColumn')).toBe(true)
    expect(seenActions.has('expireWindow')).toBe(true)
  })

  it('真实文件台账桥（appendDispatchOutcome + hasRecentDispatch）回放代表性夹具全一致', () => {
    const sample = [
      'clean-first-enter-only.itf.json',
      'clean-double-enter-replay.itf.json',
      'clean-enter-expire-reenter.itf.json',
      'clean-enter-replay-expire.itf.json',
    ]
    const fb = createFileLedgerBridge()
    try {
      for (const f of sample) {
        const r = replayTrace(readJson(join(FIXTURE_DIR, f)), fb.adapter)
        expect(r.matched, `${f} 文件台账回放分歧：${JSON.stringify(r)}`).toBe(true)
      }
      // expireWindow 只让窗口过期，不删除磁盘上的历史台账行
      expect(readFileSync(fb.ledgerFile(), 'utf8').trim().split('\n').length).toBeGreaterThan(0)
    } finally {
      fb.dispose()
    }
  })

  it('先见红后见绿自证：旧按 provider 去重桥在所有首步进列夹具的第 1 步吞掉 approve，修后桥全过', () => {
    let redCount = 0
    for (const f of files) {
      const j = readJson(join(FIXTURE_DIR, f))
      const states = j.states as Array<Record<string, unknown>>
      // 12 条夹具首动作均为 enterColumn：旧 provider 桥在第 1 步（states[1]）即漏派 approve
      if (states[1].call !== 'enterColumn') continue
      const red = replayTrace(j, createMemoryBridge('provider'))
      expect(red.matched, `${f} 在旧去重桥下应失败`).toBe(false)
      expect(red.firstDiffStep).toBe(1)
      expect(red.expected).toEqual({ windowDone: ['approve', 'qa'], totalDispatched: 2 })
      expect(red.actual).toEqual({ windowDone: ['qa'], totalDispatched: 1 })
      redCount += 1

      // 同一夹具换真实修复桥立即转绿
      const green = replayTrace(j, createMemoryBridge('step'))
      expect(green.matched).toBe(true)
    }
    expect(redCount).toBe(files.length)
    expect(redCount).toBeGreaterThanOrEqual(8)
  })
})

describe('Quint 现场模拟抽样（tested，非 TLC 证明）', () => {
  it('本机有 Quint CLI 与 rust evaluator 时现场生成轨迹并回放，buggy 副本必抓不变量反例', () => {
    // 默认取外置盘工具链目录（可重建件不入内置盘）；/tmp 下的旧安装位置只作兼容回退（重启即失）
    const cliJs = process.env.QUINT_CLI_JS?.trim()
      ?? [
        '/Volumes/nvme2230/home-lab/fv-rsi-toolchain/qenv',
        '/tmp/agent-b-run/qenv',
      ].map(dir => join(dir, 'node_modules/@informalsystems/quint/dist/src/cli.js')).find(p => existsSync(p))
      ?? ''
    const quintHome = process.env.QUINT_HOME?.trim() || '/Volumes/nvme2230/home-lab/fv-rsi-toolchain/quint-home'
    const evaluator = join(quintHome, 'rust-evaluator-v0.8.0', 'quint_evaluator')
    if (!existsSync(cliJs) || !existsSync(evaluator)) {
      console.warn('本机无 Quint CLI/evaluator，现场生成跳过，固定夹具回放已全跑')
      return
    }

    const work = mkdtempSync(join(tmpdir(), 'l064-quint-live-'))
    try {
      const env = { ...process.env, QUINT_HOME: quintHome }
      const runQuint = (args: string[]) => spawnSync(process.execPath, [cliJs, 'run', ...args], {
        env, encoding: 'utf8', timeout: 60_000,
      })

      // 1) 正确模型多 seed 现场抽样（显式 --invariant 与 --max-samples）
      let cleanTraceCount = 0
      let cleanStepCount = 0
      for (const seed of [1, 2, 3]) {
        const outDir = join(work, `clean-s${seed}`)
        // Quint 不自动创建 --out-itf 父目录，须先建
        mkdirSync(outDir, { recursive: true })
        const r = runQuint([
          REPO_MODEL, '--backend', 'rust', '--invariant=SpecNoSwallowed',
          `--seed=${seed}`, '--max-samples=200', '--n-traces=4', '--max-steps=8',
          `--out-itf=${join(outDir, 'clean_{seq}.itf.json')}`,
        ])
        const out = `${r.stdout ?? ''}\n${r.stderr ?? ''}`
        expect(r.status, `clean seed=${seed} 退出码异常：${out}`).toBe(0)
        expect(out).toContain('No violation found')
        expect(out).toContain('Checked invariants: SpecNoSwallowed')

        const traces = readdirSync(outDir).filter((f) => f.endsWith('.itf.json')).sort()
        expect(traces.length).toBe(4)
        for (const t of traces) {
          const j = readJson(join(outDir, t))
          expect((j['#meta'] as Record<string, unknown>).status).toBe('ok')
          const replay = replayTrace(j, createMemoryBridge('step'))
          expect(replay.matched, `现场轨迹 ${t} 回放失败：${JSON.stringify(replay)}`).toBe(true)
          cleanStepCount += replay.steps
        }
        cleanTraceCount += traces.length
      }
      expect(cleanTraceCount).toBe(12)
      expect(cleanStepCount).toBeGreaterThan(0)

      // 2) 临时 BUGGY 副本（去重键由 stepId 改为 PROVIDER）必须报 SpecNoSwallowed 违规
      const cleanSrc = readFileSync(REPO_MODEL, 'utf8')
      const marker = 'pure def dedupKey(stepId) = stepId'
      expect(cleanSrc).toContain(marker)
      const buggySrc = cleanSrc.replace(marker, 'pure def dedupKey(stepId) = PROVIDER')
      expect(buggySrc).not.toBe(cleanSrc)
      const buggyModel = join(work, 'buggy.qnt')
      writeFileSync(buggyModel, buggySrc, 'utf8')
      const buggyDir = join(work, 'buggy-out')
      mkdirSync(buggyDir, { recursive: true })
      const b = runQuint([
        buggyModel, '--backend', 'rust', '--invariant=SpecNoSwallowed',
        '--seed=1', '--max-samples=50', '--max-steps=8',
        `--out-itf=${join(buggyDir, 'buggy.itf.json')}`,
      ])
      const bOut = `${b.stdout ?? ''}\n${b.stderr ?? ''}`
      expect(bOut).not.toContain('parsing failed')
      expect(b.status, `buggy 模型应以退出码 1 报告不变量违规：${bOut}`).toBe(1)
      expect(bOut).toContain('SpecNoSwallowed')
      expect(bOut).toContain('Invariant violated')

      const buggyItfPath = join(buggyDir, 'buggy.itf.json')
      expect(existsSync(buggyItfPath)).toBe(true)
      const buggyItf = readJson(buggyItfPath)
      expect((buggyItf['#meta'] as Record<string, unknown>).status).toBe('violation')

      // 防 Quint 假反例：独立解码轨迹，逐状态核对确有违反不变量的状态
      const bStates = buggyItf.states as Array<Record<string, unknown>>
      const violatingStates = bStates.filter((s) => {
        const actual = readItfObservation(s)
        const specDone = decodeItfValue(getItfVar(s, 'specDone')) as string[]
        const specTotal = Number(decodeItfValue(getItfVar(s, 'specTotal')))
        return !sameStringSet(actual.windowDone, specDone) || actual.totalDispatched !== specTotal
      })
      expect(violatingStates.length).toBeGreaterThan(0)

      // 三角对账：buggy 模型轨迹 == 旧 provider 去重桥实际行为；固定实现桥则不再满足 buggy 轨迹
      const replayOnLegacy = replayTrace(buggyItf, createMemoryBridge('provider'))
      expect(replayOnLegacy.matched).toBe(true)
      const replayOnFixed = replayTrace(buggyItf, createMemoryBridge('step'))
      expect(replayOnFixed.matched).toBe(false)
      expect(replayOnFixed.expected?.windowDone).toEqual(['qa'])
      expect(replayOnFixed.actual?.windowDone).toEqual(['approve', 'qa'])

      console.info(`[L064 Quint 现场模拟] clean 轨迹 ${cleanTraceCount} 条（回放 ${cleanStepCount} 步全过，seed 1/2/3 各 200 samples）` +
        `；buggy 反例 ${bStates.length} 帧，违规帧 ${violatingStates.length} 个（legacy 桥回放一致=${replayOnLegacy.matched}，修后桥分歧步=${replayOnFixed.firstDiffStep}）`)
    } finally {
      rmSync(work, { recursive: true, force: true })
    }
  }, 90_000)
})

interface BfsNode {
  mask: number
  slot: 0 | 1
  world: LedgerWorld
  path: Array<{ action: ActionName; obs: ColumnDispatchObservation }>
}

interface BfsReport {
  visitedCount: number
  edgeCount: number
  queueRemaining: number
  badEdgeCount: number
  minBadPathActions: number | null
  minBadActions: ActionName[] | null
  nodes: BfsNode[]
}

function maskOf(obs: ColumnDispatchObservation): number {
  return (obs.windowDone.includes('qa') ? 1 : 0) | (obs.windowDone.includes('approve') ? 2 : 0)
}

/** BFS 穷举 (windowDoneMask ∈ 0..3, slot ∈ {0,1}) 组合；每节点独立内存台账数组，转移调真实 shouldDedupColumnStep。 */
function bfsExplore(mode: BridgeMode): BfsReport {
  const initWorld = initialWorld()
  const initObs = observeWorld(initWorld)
  const start: BfsNode = { mask: maskOf(initObs), slot: 0, world: initWorld, path: [] }
  const queue: BfsNode[] = [start]
  const visited = new Map<string, BfsNode>([['0:0', start]])
  const nodes: BfsNode[] = []
  let edgeCount = 0
  let badEdgeCount = 0
  let minBadPathActions: number | null = null
  let minBadActions: ActionName[] | null = null

  const badAfter = (action: ActionName, obs: ColumnDispatchObservation): boolean => {
    if (action === 'expireWindow') return obs.windowDone.length !== 0
    const attempted = action === 'enterColumn' ? STEP_ORDER
      : action === 'step:qa' ? (['qa'] as const) : (['approve'] as const)
    // 规格要求：本次尝试派发的步骤执行后必须都在窗口完成集内（未被去重丢弃）
    return attempted.some((s) => !obs.windowDone.includes(s))
  }

  while (queue.length > 0) {
    const cur = queue.shift()!
    nodes.push(cur)
    for (const action of ALL_BRIDGE_ACTIONS) {
      edgeCount += 1
      const nextWorld = applyWorldAction(cur.world, action, mode)
      const obs = observeWorld(nextWorld)
      const nextSlot: 0 | 1 = action === 'expireWindow' ? 1 : cur.slot
      const nextMask = maskOf(obs)

      if (badAfter(action, obs)) {
        badEdgeCount += 1
        if (minBadPathActions === null || cur.path.length + 1 < minBadPathActions) {
          minBadPathActions = cur.path.length + 1
          minBadActions = [...cur.path.map((p) => p.action), action]
        }
      }

      const key = `${nextMask}:${nextSlot}`
      if (!visited.has(key)) {
        const nextNode: BfsNode = {
          mask: nextMask,
          slot: nextSlot,
          world: nextWorld, // applyWorldAction 深拷贝台账，各状态台账数组相互独立
          path: [...cur.path, { action, obs }],
        }
        visited.set(key, nextNode)
        queue.push(nextNode)
      }
    }
  }

  return {
    visitedCount: visited.size,
    edgeCount,
    queueRemaining: queue.length,
    badEdgeCount,
    minBadPathActions,
    minBadActions,
    nodes,
  }
}

function pathToItfLike(path: Array<{ action: ActionName; obs: ColumnDispatchObservation }>): Record<string, unknown> {
  return {
    '#meta': { format: 'ITF', status: 'ok', source: 'bfs-reference' },
    states: [
      {
        '#meta': { index: 0 }, call: 'init', arg: 'none',
        windowDone: { '#set': [] }, totalDispatched: { '#bigint': '0' },
      },
      ...path.map((p, i) => ({
        '#meta': { index: i + 1 }, call: p.action, arg: 'review',
        windowDone: { '#set': [...p.obs.windowDone] },
        totalDispatched: { '#bigint': String(p.obs.totalDispatched) },
      })),
    ],
  }
}

describe('BFS 全状态穷举核对参考模型（补足抽样不能穷举的缺口）', () => {
  it('步骤级去重：BFS 队列清空、访问状态数等于理论状态数 8、32 条边零吞步，最短轨迹转 ITF 回放全过', () => {
    const report = bfsExplore('step')
    // 理论状态空间 = 2 步完成掩码组合数（2^2=4，mask ∈ {0,1,2,3}）× 窗口代际槽位数（slot ∈ {0,1}，共 2 个）= 8
    const theoreticalStates = (2 ** STEP_ORDER.length) * 2
    expect(theoreticalStates).toBe(8)
    expect(report.queueRemaining).toBe(0)
    expect(report.visitedCount).toBe(theoreticalStates)
    // 每个可达抽象状态尝试 4 个动作（含自环与重复目标）共 8×4=32 条转移边
    expect(report.edgeCount).toBe(32)
    expect(report.badEdgeCount).toBe(0)
    expect(report.minBadPathActions).toBeNull()

    // 理论 8 个抽象状态全部恰好各访问一次
    expect(report.nodes.map((n) => `${n.mask}:${n.slot}`).sort()).toEqual(
      [0, 1, 2, 3].flatMap((m) => [`${m}:0`, `${m}:1`]).sort(),
    )

    // 每个状态的最短 BFS 路径转成 ITF 同构结构喂回放器（开启 BFS 动作白名单），真实桥必须全部一致
    for (const n of report.nodes) {
      const itfLike = pathToItfLike(n.path)
      const r = replayTrace(itfLike, createMemoryBridge('step'), { knownActions: ALL_BRIDGE_ACTIONS })
      expect(r.matched).toBe(true)
      expect(r.steps).toBe(n.path.length)
    }
    // 覆盖非空自证：BFS 实际探索出的路径里包含非空的 enterColumn 与 expireWindow 路径
    const longest = report.nodes.reduce((a, b) => (b.path.length > a.path.length ? b : a))
    expect(longest.path.length).toBeGreaterThan(0)
  })

  it('旧按 provider 去重：同一 BFS 必检出可达吞步坏状态，最小反例仅 1 步 enterColumn 即达', () => {
    const report = bfsExplore('provider')
    expect(report.queueRemaining).toBe(0)
    // 旧规则下一旦任一步占住 provider 窗口槽，另一步再也无法进入，mask=3（两步齐发）不可达：
    // 可达掩码只剩 {0,1,2} 三种 × 2 个 slot = 6 个状态、6×4=24 条边（对比步骤级规则的 8 状态/32 边）
    expect(report.visitedCount).toBe(6)
    expect(report.edgeCount).toBe(24)
    expect(report.nodes.some((n) => n.mask === 3)).toBe(false)
    expect(report.badEdgeCount).toBe(10)
    expect(report.minBadPathActions).toBe(1)
    expect(report.minBadActions).toEqual(['enterColumn'])

    // 把旧规则最小反例路径写成期望规格（规格要求两步都完成）后回放：旧规则桥第 1 步即分歧，修后桥通过
    const specPath = [
      { action: 'enterColumn' as ActionName, obs: { windowDone: ['approve', 'qa'], totalDispatched: 2 } },
    ]
    const itfLike = pathToItfLike(specPath)
    const onLegacy = replayTrace(itfLike, createMemoryBridge('provider'), { knownActions: ALL_BRIDGE_ACTIONS })
    expect(onLegacy.matched).toBe(false)
    expect(onLegacy.firstDiffStep).toBe(1)
    expect(onLegacy.actual?.windowDone).toEqual(['qa'])

    const onFixed = replayTrace(itfLike, createMemoryBridge('step'), { knownActions: ALL_BRIDGE_ACTIONS })
    expect(onFixed.matched).toBe(true)
  })
})
