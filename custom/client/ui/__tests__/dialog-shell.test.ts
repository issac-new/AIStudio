// @vitest-environment jsdom
// overlay/custom/client/ui/__tests__/dialog-shell.test.ts
// UiDialogShell 行为守门（spec 2026-12-08-client-shell-unify 变更 1）：
// 标题/插槽/关闭事件/Esc（含叠开只关栈顶与 IME 守卫）/遮罩点击开关/层级默认值。
import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import UiDialogShell from '../UiDialogShell.vue'

function pressEsc(init: KeyboardEventInit & { keyCode?: number } = {}): void {
  const { keyCode, ...rest } = init
  const e = new KeyboardEvent('keydown', { key: 'Escape', ...rest })
  // keyCode 是遗留只读属性，KeyboardEventInit 不含它，jsdom 下用 defineProperty 补齐
  if (keyCode !== undefined) Object.defineProperty(e, 'keyCode', { value: keyCode })
  document.dispatchEvent(e)
}

describe('UiDialogShell — 结构与插槽', () => {
  it('渲染标题、default/footer/tools 插槽与关闭叉', () => {
    const w = mount(UiDialogShell, {
      props: { title: '导出聊天记录' },
      slots: {
        default: '<p class="body-content">正文</p>',
        footer: '<button class="footer-btn">确定</button>',
        tools: '<span class="tools-extra">3</span>',
      },
    })
    expect(w.find('[data-testid="ui-dialog-shell-title"]').text()).toBe('导出聊天记录')
    expect(w.find('.body-content').exists()).toBe(true)
    expect(w.find('[data-testid="ui-dialog-shell-footer"] .footer-btn').exists()).toBe(true)
    expect(w.find('.ui-dialog-shell__tools .tools-extra').exists()).toBe(true)
    expect(w.find('[data-testid="ui-dialog-shell-close"]').exists()).toBe(true)
  })

  it('无 footer 插槽时不渲染页脚容器', () => {
    const w = mount(UiDialogShell, { props: { title: 't' } })
    expect(w.find('[data-testid="ui-dialog-shell-footer"]').exists()).toBe(false)
  })

  it('width 属性落到面板宽度', () => {
    const w = mount(UiDialogShell, { props: { title: 't', width: '520px' } })
    expect(w.find('.ui-dialog-shell').attributes('style')).toContain('width: 520px')
  })
})

describe('UiDialogShell — 关闭通道', () => {
  it('关闭叉与遮罩点击均 emit close', async () => {
    const w = mount(UiDialogShell, { props: { title: 't' } })
    await w.find('[data-testid="ui-dialog-shell-close"]').trigger('click')
    await w.find('[data-testid="ui-dialog-shell-overlay"]').trigger('click')
    expect(w.emitted('close')).toHaveLength(2)
  })

  it('closeOnOverlay=false 时遮罩点击不关闭，关闭叉仍可用', async () => {
    const w = mount(UiDialogShell, { props: { title: 't', closeOnOverlay: false } })
    await w.find('[data-testid="ui-dialog-shell-overlay"]').trigger('click')
    expect(w.emitted('close')).toBeUndefined()
    await w.find('[data-testid="ui-dialog-shell-close"]').trigger('click')
    expect(w.emitted('close')).toHaveLength(1)
  })

  it('Esc 关闭；IME 组词中的 Esc（isComposing/229）不关闭', () => {
    const w = mount(UiDialogShell, { props: { title: 't' } })
    pressEsc({ isComposing: true })
    expect(w.emitted('close')).toBeUndefined()
    pressEsc({ keyCode: 229 })
    expect(w.emitted('close')).toBeUndefined()
    pressEsc()
    expect(w.emitted('close')).toHaveLength(1)
    w.unmount()
  })

  it('叠开两层只关栈顶：一次 Esc 不连坐全关', () => {
    const bottom = mount(UiDialogShell, { props: { title: '下层' } })
    const top = mount(UiDialogShell, { props: { title: '上层' } })
    pressEsc()
    expect(top.emitted('close')).toHaveLength(1)
    expect(bottom.emitted('close')).toBeUndefined()
    // 栈顶卸载后，下一次 Esc 轮到下层
    top.unmount()
    pressEsc()
    expect(bottom.emitted('close')).toHaveLength(1)
    bottom.unmount()
  })

  it('卸载后不再响应 Esc（监听器与栈项都清掉）', () => {
    const w = mount(UiDialogShell, { props: { title: 't' } })
    w.unmount()
    pressEsc()
    expect(w.emitted('close')).toBeUndefined()
  })
})

describe('UiDialogShell — 层级', () => {
  it('默认 z-index 走 --ia-z-modal 令牌（不硬编码数字）', () => {
    const w = mount(UiDialogShell, { props: { title: 't' } })
    expect(w.find('[data-testid="ui-dialog-shell-overlay"]').attributes('style'))
      .toContain('z-index: var(--ia-z-modal, 1000)')
    w.unmount()
  })

  it('zIndex 属性可覆盖默认层级', () => {
    const w = mount(UiDialogShell, { props: { title: 't', zIndex: 1200 } })
    expect(w.find('[data-testid="ui-dialog-shell-overlay"]').attributes('style'))
      .toContain('z-index: 1200')
    w.unmount()
  })
})
