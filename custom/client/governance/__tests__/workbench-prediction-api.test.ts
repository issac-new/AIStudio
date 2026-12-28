// 改进实验台的接口层请求体守门，两件事：
// 1）提交接口（2026-11-28 谷歌 SIM 吸收轮）：带不带评测前预测，请求体各是什么。
// 2）四个写接口的请求体不带操作者（2026-12-27 吸收 L063 余项，P340）：服务端 actorOf 已登录时只认登录身份，
//    请求体里的 actor 登录后被静默忽略，客户端不再发送。
import { describe, it, expect, vi, beforeEach } from 'vitest'

const request = vi.hoisted(() => vi.fn())
vi.mock('@/api/client', () => ({ request }))

import {
  decideWorkbenchProposal,
  markWorkbenchSurfaceApplied,
  recordWorkbenchConstraints,
  recordWorkbenchProbe,
  submitWorkbenchProposal,
  suggestWorkbenchProposal,
} from '../api/workbench'

describe('submitWorkbenchProposal', () => {
  beforeEach(() => {
    request.mockReset()
    request.mockResolvedValue({ ok: true })
  })

  it('带预测：请求体是 prediction（题号与一句话）', async () => {
    await submitWorkbenchProposal('hw-001', { prediction: { taskIds: ['t-a', 't-b'], note: '预计改善完成判定' } })
    expect(request).toHaveBeenCalledTimes(1)
    expect(request).toHaveBeenLastCalledWith('/api/harness/workbench/proposals/hw-001/submit', {
      method: 'POST', body: JSON.stringify({ prediction: { taskIds: ['t-a', 't-b'], note: '预计改善完成判定' } }),
    })
  })

  it('不带预测，或题号为空：请求体与引入前一致（空对象）', async () => {
    await submitWorkbenchProposal('hw-001')
    expect(request).toHaveBeenLastCalledWith('/api/harness/workbench/proposals/hw-001/submit', { method: 'POST', body: '{}' })
    await submitWorkbenchProposal('hw-001', { prediction: { taskIds: [], note: '写了说明但没写题号' } })
    expect(request).toHaveBeenLastCalledWith('/api/harness/workbench/proposals/hw-001/submit', { method: 'POST', body: '{}' })
  })
})

// 坏样本（改动前四个接口实际发出的请求体；actor 取自表单，空则 'operator'）：
//   decide          { decision: 'reject', actor: 'operator', note: '', cause: 'external' }
//   probes/record   { evalRunId: 'run-p', regressionRunId: 'run-r', actor: 'operator' }
//   constraints     { checks: [...], actor: 'operator' }
//   surface-applied { actor: 'operator' }
// 任一形态回来，下面的请求体逐字比对与「无 actor 键」断言都会转红。
describe('改进面板四个写接口：请求体不带操作者', () => {
  const checks = [{ id: 'c1', statement: '拒答率不下降', status: 'pass' as const, evidenceRef: 'run-reg' }]

  /** 最近一次调用发出的请求体（JSON 解析后的对象）。 */
  function lastBody(): Record<string, unknown> {
    const calls = request.mock.calls as Array<[string, { body: string }]>
    return JSON.parse(calls[calls.length - 1][1].body) as Record<string, unknown>
  }

  beforeEach(() => {
    request.mockReset()
    request.mockResolvedValue({ ok: true })
  })

  it('裁决：请求体只有 decision、note 与可选的 cause', async () => {
    await decideWorkbenchProposal('hw-001', 'reject', '说明', 'external')
    expect(request).toHaveBeenLastCalledWith('/api/harness/workbench/proposals/hw-001/decide', {
      method: 'POST', body: JSON.stringify({ decision: 'reject', note: '说明', cause: 'external' }),
    })
    await decideWorkbenchProposal('hw-001', 'approve')
    expect(request).toHaveBeenLastCalledWith('/api/harness/workbench/proposals/hw-001/decide', {
      method: 'POST', body: JSON.stringify({ decision: 'approve', note: '' }),
    })
  })

  it('探测录入：请求体是输入对象原样，没有 actor', async () => {
    await recordWorkbenchProbe('hw-001', 'pr-2', { evalRunId: 'run-p', regressionRunId: 'run-r' })
    expect(request).toHaveBeenLastCalledWith('/api/harness/workbench/proposals/hw-001/probes/pr-2/record', {
      method: 'POST', body: JSON.stringify({ evalRunId: 'run-p', regressionRunId: 'run-r' }),
    })
  })

  it('约束检查：请求体只有 checks 与可选的 note', async () => {
    await recordWorkbenchConstraints('hw-001', checks, '备注')
    expect(request).toHaveBeenLastCalledWith('/api/harness/workbench/proposals/hw-001/constraints', {
      method: 'POST', body: JSON.stringify({ checks, note: '备注' }),
    })
    await recordWorkbenchConstraints('hw-001', checks)
    expect(request).toHaveBeenLastCalledWith('/api/harness/workbench/proposals/hw-001/constraints', {
      method: 'POST', body: JSON.stringify({ checks }),
    })
  })

  it('已应用标记：请求体是空对象', async () => {
    await markWorkbenchSurfaceApplied('hw-001')
    expect(request).toHaveBeenLastCalledWith('/api/harness/workbench/proposals/hw-001/surface-applied', {
      method: 'POST', body: '{}',
    })
  })

  it('五个写接口的请求体都没有 actor 这个自有属性', async () => {
    await decideWorkbenchProposal('hw-001', 'approve')
    const decideBody = lastBody()
    await recordWorkbenchProbe('hw-001', 'pr-2', { evalRunId: 'run-p' })
    const probeBody = lastBody()
    await recordWorkbenchConstraints('hw-001', checks)
    const constraintsBody = lastBody()
    await markWorkbenchSurfaceApplied('hw-001')
    const appliedBody = lastBody()
    await suggestWorkbenchProposal({ surfaceKey: 'guardrails' })
    const suggestBody = lastBody()
    const bodies = [
      ['decide', decideBody], ['probes/record', probeBody], ['constraints', constraintsBody], ['surface-applied', appliedBody],
      ['suggest', suggestBody],
    ] as const
    for (const [name, body] of bodies) {
      expect(Object.prototype.hasOwnProperty.call(body, 'actor'), `${name} 的请求体又带上了 actor`).toBe(false)
    }
  })
})
