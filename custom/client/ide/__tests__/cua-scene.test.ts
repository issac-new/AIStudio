// @vitest-environment jsdom
// 现场面板守门：帧/控制态/动作渲染、接管调用、帧不可用不造假图。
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
