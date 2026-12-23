// overlay/custom/client/ide/__tests__/m1-extras.test.ts
// M1.6/M1.7 守门：模型失效判定纯函数 + 上游 ImagePreviewOverlay 灯箱（patch 310 注入态）
// 的导航/缩放/下载工具栏。
// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'

vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (k: string) => k }) }))
// 上游 v0.8.48 起灯箱自己调 useMessage（下载失败提示），挂载处没有 NMessageProvider 时 setup 直接抛错。
// 只把消息接口打桩，NDropdown 等其余导出保持真实：右键下载菜单照常挂载，Esc 关闭要读它的 visible。
const downloadFailed = vi.fn()
vi.mock('naive-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('naive-ui')>()),
  useMessage: () => ({ error: downloadFailed }),
}))

import { isSessionModelInvalid, firstAvailableModel } from '../utils/modelInvalid'
import ImagePreviewOverlay from '@/components/hermes/chat/ImagePreviewOverlay.vue'

describe('firstAvailableModel（模型失效一键回退目标，2026-10-07 run10 实证）', () => {
  it('空目录/空组 → null（回退按钮不出现）', () => {
    expect(firstAvailableModel(null)).toBeNull()
    expect(firstAvailableModel([])).toBeNull()
    expect(firstAvailableModel([{ provider: 'p', models: [] }])).toBeNull()
  })

  it('取目录首个可用模型；string 与 {id} 两种形态归一', () => {
    expect(firstAvailableModel([{ provider: 'p1', models: ['a', 'b'] }]))
      .toEqual({ provider: 'p1', id: 'a' })
    expect(firstAvailableModel([
      { provider: 'p0', models: [] },
      { provider: 'p2', models: [{ id: 'x1' }, { id: 'x2' }] },
    ])).toEqual({ provider: 'p2', id: 'x1' })
  })
})

describe('isSessionModelInvalid（M1.6 模型失效判定）', () => {
  it('model 缺失 / 目录未加载 / 空目录 → 不误报', () => {
    expect(isSessionModelInvalid(null, [{ models: ['a'] }])).toBe(false)
    expect(isSessionModelInvalid({ model: null }, [{ models: ['a'] }])).toBe(false)
    expect(isSessionModelInvalid({ model: 'gpt-x' }, [])).toBe(false)
    expect(isSessionModelInvalid({ model: 'gpt-x' }, null)).toBe(false)
  })

  it('目录含该 model → 有效；不含 → 失效（跨 provider 查全表）', () => {
    const groups = [
      { provider: 'p1', models: ['a', 'b'] },
      { provider: 'p2', models: ['c'] },
    ]
    expect(isSessionModelInvalid({ model: 'c' }, groups)).toBe(false)
    expect(isSessionModelInvalid({ model: 'gone' }, groups)).toBe(true)
  })

  it('Ycode/独立目录的 {id} 对象组同样能命中（2026-10-18 走查回归）', () => {
    const groups = [{ provider: 'bigmodel', models: [{ id: 'GLM-5.3-Flash' }, { id: 'GLM-5.3' }] }]
    expect(isSessionModelInvalid({ model: 'GLM-5.3-Flash' }, groups)).toBe(false)
    expect(isSessionModelInvalid({ model: 'aim' }, groups)).toBe(true)
  })

  it('L12：global coding agent 会话豁免（CLI 别名不在 web 目录不算失效）', () => {
    const groups = [{ provider: 'alibaba', models: ['qwen3.7-max'] }]
    expect(isSessionModelInvalid({ model: 'aim', codingAgentMode: 'global' }, groups)).toBe(false)
    expect(isSessionModelInvalid({ model: 'aim', codingAgentMode: 'scoped' }, groups)).toBe(true)
    expect(isSessionModelInvalid({ model: 'aim', codingAgentMode: null }, groups)).toBe(true)
  })
})

describe('ImagePreviewOverlay 灯箱（patch 310 注入态，M1.4）', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  function mountOverlay(props: Record<string, unknown> = {}) {
    return mount(ImagePreviewOverlay, {
      props: { src: 'blob:a', alt: 'x', ...props },
      global: { stubs: { Teleport: true } },
    })
  }

  it('单图模式：无前后导航，有缩放/下载/关闭工具栏', () => {
    const w = mountOverlay()
    expect(w.find('.image-preview-toolbar').exists()).toBe(true)
    expect(w.findAll('.image-preview-btn').length).toBe(4) // 缩小/放大/下载/关闭
    expect(w.find('.image-preview-counter').exists()).toBe(false)
  })

  it('图集模式：显示计数与前后导航，点击切换并重置缩放', async () => {
    const w = mountOverlay({ images: ['blob:a', 'blob:b', 'blob:c'], startIndex: 0 })
    expect(w.find('.image-preview-counter').text()).toContain('1 / 3')
    const btns = w.findAll('.image-preview-btn')
    // 顺序：prev/缩小/放大/下载/next/关闭
    await btns[4].trigger('click') // next
    expect(w.find('.image-preview-counter').text()).toContain('2 / 3')
    await w.findAll('.image-preview-btn')[0].trigger('click') // prev
    expect(w.find('.image-preview-counter').text()).toContain('1 / 3')
    // 环绕：从 1 prev → 3
    await w.findAll('.image-preview-btn')[0].trigger('click')
    expect(w.find('.image-preview-counter').text()).toContain('3 / 3')
  })

  it('缩放按钮钳制在 25%-400%', async () => {
    const w = mountOverlay()
    const btns = w.findAll('.image-preview-btn')
    for (let i = 0; i < 12; i++) await btns[0].trigger('click') // 持续缩小
    expect(w.find('.image-preview-scale').text()).toBe('25%')
    for (let i = 0; i < 30; i++) await btns[1].trigger('click') // 持续放大
    expect(w.find('.image-preview-scale').text()).toBe('400%')
  })

  it('Esc 关闭（keydown 冒泡到 window）', async () => {
    const w = mountOverlay()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(w.emitted('close')).toBeTruthy()
  })
})
