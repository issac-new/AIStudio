// @vitest-environment node
// 现场数据面守门：坐标归一化、动作环上限、抓帧降级与缓存、权限/显示映射。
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
