// 改进实验台的提交接口（2026-11-28 谷歌 SIM 吸收轮）：带不带评测前预测，请求体各是什么。
import { describe, it, expect, vi, beforeEach } from 'vitest'

const request = vi.hoisted(() => vi.fn())
vi.mock('@/api/client', () => ({ request }))

import { submitWorkbenchProposal } from '../api/workbench'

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
