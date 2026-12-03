// custom/server/zcode/__tests__/dispatch-origin.test.ts
// 派发来源维守门（spec 2026-12-03-dispatch-origin-friction-discovery-impl.md D1-D3）。
// 变异探针锚点：
//   - 删掉 effectiveModeForOrigin 的两个降档分支 → 「external_text＋yolo → guarded」「未配置 → guarded」必须 FAIL；
//   - 把 slotAcceptsOrigin 改成恒 true → 「yolo 活跃槽拒绝外部文本并入」必须 FAIL；
//   - 删掉 dispatch() 入口的来源校验 → 「缺来源在触引擎前抛出」必须 FAIL。
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  DISPATCH_ORIGINS, effectiveModeForOrigin, isDispatchOrigin, originForAutomationSource, slotAcceptsOrigin,
} from '../dispatch-origin'
import { MentionDispatchService, type DispatchEnginePort, type MentionOutcome } from '../mention-dispatch'
import { setSessionMode } from '../../permmodes/session-mode-store'
import { readApprovalLedger } from '../../approval-ledger/ledger-store'

// 会话档与免审账本都隔离到临时目录，不读不写开发机真实配置。
let modesDir: string
let ledgerDir: string
beforeEach(() => {
  modesDir = mkdtempSync(join(tmpdir(), 'dispatch-origin-modes-'))
  ledgerDir = mkdtempSync(join(tmpdir(), 'dispatch-origin-ledger-'))
  process.env.HERMES_SESSION_MODES_DIR = modesDir
  process.env.HERMES_APPROVAL_LEDGER_DIR = ledgerDir
})
afterEach(() => {
  delete process.env.HERMES_SESSION_MODES_DIR
  delete process.env.HERMES_APPROVAL_LEDGER_DIR
  rmSync(modesDir, { recursive: true, force: true })
  rmSync(ledgerDir, { recursive: true, force: true })
})

interface RecordedEngine extends DispatchEnginePort {
  created: Array<{ workspacePath: string; config?: { mode?: string } }>
  sent: Array<Record<string, unknown>>
}

function fakeEngine(): RecordedEngine {
  const engine: RecordedEngine = {
    created: [],
    sent: [],
    async probe() { return true },
    async createSession(p) {
      engine.created.push(p)
      return { session: { sessionId: `sess-${engine.created.length}` } }
    },
    async sendCommand(p) {
      engine.sent.push(p.envelope)
      return { status: 'accepted' }
    },
  }
  return engine
}

describe('effectiveModeForOrigin：来源 × 会话档 → 建会话档位', () => {
  it('external_text＋yolo → guarded（降一档）；其余三挡不动', () => {
    expect(effectiveModeForOrigin('external_text', 'yolo')).toEqual({
      origin: 'external_text', requestedMode: 'yolo', effectiveMode: 'guarded', downgraded: true, reason: 'external_text-yolo',
    })
    for (const m of ['guarded', 'build', 'plan'] as const) {
      expect(effectiveModeForOrigin('external_text', m)).toEqual({
        origin: 'external_text', requestedMode: m, effectiveMode: m, downgraded: false,
      })
    }
  })

  it('external_text＋会话档未配置 → guarded（引擎默认 yolo 不装已治理）', () => {
    expect(effectiveModeForOrigin('external_text', null)).toEqual({
      origin: 'external_text', requestedMode: null, effectiveMode: 'guarded', downgraded: true, reason: 'external_text-session-mode-unset',
    })
  })

  it('human 与 internal_task：只升不降，yolo 与未配置原样', () => {
    for (const origin of ['human', 'internal_task'] as const) {
      expect(effectiveModeForOrigin(origin, 'yolo')).toMatchObject({ effectiveMode: 'yolo', downgraded: false })
      expect(effectiveModeForOrigin(origin, null)).toMatchObject({ effectiveMode: null, downgraded: false })
      expect(effectiveModeForOrigin(origin, 'build')).toMatchObject({ effectiveMode: 'build', downgraded: false })
    }
  })

  it('来源词表恰好三值；非法值被拒', () => {
    expect(DISPATCH_ORIGINS).toEqual(['human', 'external_text', 'internal_task'])
    expect(isDispatchOrigin('human')).toBe(true)
    expect(isDispatchOrigin('system')).toBe(false)
    expect(isDispatchOrigin(undefined)).toBe(false)
  })
})

describe('来源映射与活跃槽接纳', () => {
  it('automations 事件源：webhook 与 git 为 external_text，file 与 kanban 为 internal_task', () => {
    expect(originForAutomationSource('webhook')).toBe('external_text')
    expect(originForAutomationSource('git')).toBe('external_text')
    expect(originForAutomationSource('file')).toBe('internal_task')
    expect(originForAutomationSource('kanban')).toBe('internal_task')
  })

  it('槽内会话以 yolo 或默认起跑时拒绝 external_text 并入；guarded/build/plan 槽与其他来源照常并入', () => {
    expect(slotAcceptsOrigin('yolo', 'external_text')).toBe(false)
    expect(slotAcceptsOrigin(null, 'external_text')).toBe(false)
    expect(slotAcceptsOrigin('guarded', 'external_text')).toBe(true)
    expect(slotAcceptsOrigin('build', 'external_text')).toBe(true)
    expect(slotAcceptsOrigin('plan', 'external_text')).toBe(true)
    expect(slotAcceptsOrigin('yolo', 'human')).toBe(true)
    expect(slotAcceptsOrigin('yolo', 'internal_task')).toBe(true)
  })
})

describe('MentionDispatchService 接线', () => {
  it('会话档 yolo（七档 auto）＋external_text → 以 guarded 建会话，账本与 outcome 带来源与降档', async () => {
    setSessionMode('zcode', 'auto')
    const engine = fakeEngine()
    const svc = new MentionDispatchService({ engine, clientId: 'c' })
    const outcomes: MentionOutcome[] = await svc.dispatch({ origin: 'external_text', workspacePath: '/ws/p', text: '@zcode 处理 webhook 事件' })
    expect(outcomes[0]).toMatchObject({ reason: 'queued', origin: 'external_text', downgraded: true })
    expect(engine.created[0].config).toEqual({ mode: 'guarded' })
    const ledger = readApprovalLedger(5)
    expect(ledger.at(-1)).toMatchObject({
      entryPoint: 'zcode-mention-dispatch', mode: 'guarded', sessionId: 'sess-1',
      detail: { origin: 'external_text', requestedMode: 'yolo', effectiveMode: 'guarded', downgraded: true },
    })
  })

  it('会话档 yolo＋human → 仍以 yolo 建会话，不降档（只升不降）', async () => {
    setSessionMode('zcode', 'auto')
    const engine = fakeEngine()
    const svc = new MentionDispatchService({ engine, clientId: 'c' })
    const outcomes = await svc.dispatch({ origin: 'human', workspacePath: '/ws/p', text: '@zcode 修一下登录页' })
    expect(outcomes[0]).toMatchObject({ reason: 'queued', origin: 'human' })
    expect(outcomes[0].downgraded).toBeUndefined()
    expect(engine.created[0].config).toEqual({ mode: 'yolo' })
    expect(readApprovalLedger(1).at(-1)?.detail).toMatchObject({ origin: 'human', requestedMode: 'yolo', effectiveMode: 'yolo', downgraded: false })
  })

  it('会话档未配置＋external_text → guarded；会话档未配置＋human → 不传 config（既有行为）', async () => {
    const engine = fakeEngine()
    const svc = new MentionDispatchService({ engine, clientId: 'c' })
    await svc.dispatch({ origin: 'external_text', workspacePath: '/ws/p', text: '@zcode A' })
    expect(engine.created[0].config).toEqual({ mode: 'guarded' })
    expect(readApprovalLedger(1).at(-1)?.detail).toMatchObject({ requestedMode: 'unset', effectiveMode: 'guarded', downgraded: true })

    svc.releaseRun('/ws/p', 'zcode')
    await svc.dispatch({ origin: 'human', workspacePath: '/ws/p', text: '@zcode B' })
    expect(engine.created[1].config).toBeUndefined()
    expect(readApprovalLedger(1).at(-1)?.detail).toMatchObject({ requestedMode: 'unset', effectiveMode: 'engine-default', downgraded: false })
  })

  it('yolo 活跃槽拒绝 external_text 并入（already_active），不向既有会话投递', async () => {
    setSessionMode('zcode', 'auto')
    const engine = fakeEngine()
    const svc = new MentionDispatchService({ engine, clientId: 'c' })
    await svc.dispatch({ origin: 'human', workspacePath: '/ws/p', text: '@zcode 人工任务' })
    const second = await svc.dispatch({ origin: 'external_text', workspacePath: '/ws/p', text: '@zcode webhook 文本' })
    expect(second[0]).toMatchObject({ reason: 'already_active', sessionId: 'sess-1', origin: 'external_text' })
    expect(engine.sent).toHaveLength(1)
    expect(engine.created).toHaveLength(1)
    expect(svc.pendingSnapshot()[0]).toMatchObject({ coalescedCount: 0 })
  })

  it('guarded 活跃槽照常接纳 external_text 并入（coalesced）', async () => {
    const engine = fakeEngine()
    const svc = new MentionDispatchService({ engine, clientId: 'c' })
    await svc.dispatch({ origin: 'external_text', workspacePath: '/ws/p', text: '@zcode A' })
    const second = await svc.dispatch({ origin: 'external_text', workspacePath: '/ws/p', text: '@zcode B' })
    expect(second[0]).toMatchObject({ reason: 'coalesced', sessionId: 'sess-1' })
    expect(engine.sent).toHaveLength(2)
  })

  it('缺来源或非法来源：触引擎前抛出（fail-closed，不留「忘了传就放行」）', async () => {
    const engine = fakeEngine()
    const svc = new MentionDispatchService({ engine, clientId: 'c' })
    await expect(svc.dispatch({ workspacePath: '/ws/p', text: '@zcode A' } as never)).rejects.toThrow(/origin/)
    await expect(svc.dispatch({ origin: 'system', workspacePath: '/ws/p', text: '@zcode A' } as never)).rejects.toThrow(/origin/)
    expect(engine.created).toHaveLength(0)
    expect(engine.sent).toHaveLength(0)
    expect(readApprovalLedger(10)).toHaveLength(0)
  })
})
