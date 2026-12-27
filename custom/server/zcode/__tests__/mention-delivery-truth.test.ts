// 守门：合并进活跃会话的文本没送达时不算交付（2026-12-27 吸收 L063）。
// 坏样本：投递被拒仍返回 coalesced，任务账本把它登记成一条已交付的指令。
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MentionDispatchService, type DispatchEnginePort } from '../mention-dispatch'
import { listEntries, setStorePathForTests } from '../../taskledger/taskledger-store'

let dir = ''
const savedEnv: Record<string, string | undefined> = {}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'mention-delivery-'))
  for (const key of ['HERMES_APPROVAL_LEDGER_DIR', 'HERMES_EVIDENCE_DIR', 'AGENT_IDENTITY_STORE']) {
    savedEnv[key] = process.env[key]
    process.env[key] = dir
  }
  setStorePathForTests(join(dir, 'taskledger.json'))
})

afterEach(() => {
  setStorePathForTests(undefined)
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  rmSync(dir, { recursive: true, force: true })
})

function fakeEngine() {
  const engine = {
    sessions: 0,
    sendStatus: 'accepted' as string,
    sendReasonCode: undefined as string | undefined,
    async probe() { return true },
    async createSession() { engine.sessions += 1; return { session: { sessionId: `sess-${engine.sessions}` } } },
    async sendCommand() {
      if (engine.sendStatus === 'accepted') return { status: 'accepted' }
      return { status: engine.sendStatus, ...(engine.sendReasonCode ? { reasonCode: engine.sendReasonCode } : {}) }
    },
  }
  return engine as unknown as DispatchEnginePort & { sendStatus: string; sendReasonCode?: string }
}

// 账本按「工作区×智能体」记一条，externalStatus 取最近一次投递的结果：
// 未送达的合并投递不得把这条的状态推进到 coalesced。
const mentionStatuses = () => listEntries({ source: 'mention' }).map((e) => e.externalStatus)

describe('合并投递以实收为准', () => {
  it('投递被拒：outcome 报失败码，账本状态不推进到已交付', async () => {
    const engine = fakeEngine()
    const svc = new MentionDispatchService({ engine, clientId: 'c' })
    await svc.dispatch({ origin: 'human', workspacePath: '/ws/p', text: '@zcode 任务A' })
    expect(mentionStatuses()).toEqual(['queued'])

    engine.sendStatus = 'rejected'
    engine.sendReasonCode = 'session_busy'
    const second = await svc.dispatch({ origin: 'human', workspacePath: '/ws/p', text: '@zcode 补充B' })

    expect(second[0]).toMatchObject({ reason: 'command_rejected', sessionId: 'sess-1' })
    expect(second[0].detail).toContain('未送达')
    expect(second[0].detail).toContain('session_busy')
    expect(mentionStatuses()).toEqual(['queued'])
  })

  it('投递成功：照常报 coalesced，账本状态推进到已并入', async () => {
    const engine = fakeEngine()
    const svc = new MentionDispatchService({ engine, clientId: 'c' })
    await svc.dispatch({ origin: 'human', workspacePath: '/ws/p', text: '@zcode 任务A' })
    const second = await svc.dispatch({ origin: 'human', workspacePath: '/ws/p', text: '@zcode 补充B' })

    expect(second[0]).toMatchObject({ reason: 'coalesced', sessionId: 'sess-1' })
    expect(second[0].detail).toContain('已投递')
    expect(mentionStatuses()).toEqual(['coalesced'])
  })

  it('投递抛异常：同样报失败码，账本状态不推进', async () => {
    const engine = fakeEngine()
    const svc = new MentionDispatchService({ engine, clientId: 'c' })
    await svc.dispatch({ origin: 'human', workspacePath: '/ws/p', text: '@zcode 任务A' })
    engine.sendCommand = async () => { throw new Error('bridge closed') }
    const second = await svc.dispatch({ origin: 'human', workspacePath: '/ws/p', text: '@zcode 补充B' })

    expect(second[0].reason).toBe('command_rejected')
    expect(second[0].detail).toContain('bridge closed')
    expect(mentionStatuses()).toEqual(['queued'])
  })
})
