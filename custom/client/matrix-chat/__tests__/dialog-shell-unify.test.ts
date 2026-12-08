// @vitest-environment jsdom
// overlay/custom/client/matrix-chat/__tests__/dialog-shell-unify.test.ts
// matrix-chat 弹窗外壳合一守门（spec 2026-12-08-client-shell-unify 变更 1）：
// ① 源码扫描——10 个 *Dialog.vue 全部复用 UiDialogShell，不再各写遮罩外壳
//   （class*="overlay" 外壳、position:fixed、硬编码 z-index 都不许回来）；
// ② 三个代表弹窗（Export/Leave/Report）在新外壳下行为不回归：标题上壳、
//   关闭叉与 Esc 走 close 事件。
import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'

const OVERLAY_ROOT = resolve(__dirname, '../../../..')

const DIALOG_FILES = [
  'MatrixClearMessagesDialog.vue',
  'MatrixCreateRoomDialog.vue',
  'MatrixExportDialog.vue',
  'MatrixForwardDialog.vue',
  'MatrixInviteDialog.vue',
  'MatrixJoinRoomDialog.vue',
  'MatrixLeaveRoomDialog.vue',
  'MatrixRedactDialog.vue',
  'MatrixReportDialog.vue',
  'MatrixShareDialog.vue',
]

function readDialog(name: string): string {
  return readFileSync(resolve(OVERLAY_ROOT, 'custom/client/matrix-chat/components', name), 'utf8')
}

describe('弹窗外壳合一：matrix-chat 弹窗不再各写遮罩外壳', () => {
  for (const name of DIALOG_FILES) {
    it(`${name} 复用 UiDialogShell 且无自有遮罩外壳`, () => {
      const src = readDialog(name)
      expect(src).toContain('UiDialogShell')
      // 外壳三件套不得回流：overlay 类、fixed 定位、任何 z-index（层级唯一事实源在外壳）
      expect(src).not.toMatch(/class="[^"]*overlay/)
      expect(src).not.toContain('position: fixed')
      expect(src).not.toMatch(/z-index/)
    })
  }
})

// ── 代表弹窗行为（新外壳下既有交互不回归） ──
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (k: string) => k }) }))

const roomStoreStub = vi.hoisted(() => ({
  roomVersion: 0,
  activeRoom: { roomId: '!r1:host', name: '应急指挥中心' },
  activeRoomId: '!r1:host',
  messageList: [],
  leaveRoom: vi.fn(async () => {}),
}))
vi.mock('@/custom/matrix-chat/stores/matrix-room', () => ({ useMatrixRoomStore: () => roomStoreStub }))

const rightPanelStub = vi.hoisted(() => ({ closeRightPanel: vi.fn() }))
vi.mock('@/custom/matrix-chat/stores/matrix-right-panel', () => ({ useMatrixRightPanelStore: () => rightPanelStub }))

const clientStoreStub = vi.hoisted(() => ({
  client: { reportRoom: vi.fn(async () => {}) },
}))
vi.mock('@/custom/matrix-chat/stores/matrix-client', () => ({ useMatrixClientStore: () => clientStoreStub }))

import MatrixExportDialog from '../components/MatrixExportDialog.vue'
import MatrixLeaveRoomDialog from '../components/MatrixLeaveRoomDialog.vue'
import MatrixReportDialog from '../components/MatrixReportDialog.vue'

describe('代表弹窗在新外壳下的行为', () => {
  it('MatrixExportDialog：标题上壳，关闭叉 emit close', async () => {
    setActivePinia(createPinia())
    const w = mount(MatrixExportDialog)
    expect(w.find('[data-testid="ui-dialog-shell-title"]').text()).toBe('matrixChat.exportChatMenu')
    await w.find('[data-testid="ui-dialog-shell-close"]').trigger('click')
    expect(w.emitted('close')).toHaveLength(1)
    w.unmount()
  })

  it('MatrixLeaveRoomDialog：Esc 关闭', () => {
    setActivePinia(createPinia())
    const w = mount(MatrixLeaveRoomDialog)
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(w.emitted('close')).toHaveLength(1)
    w.unmount()
  })

  it('MatrixLeaveRoomDialog：提交走 leaveRoom 并关闭右栏', async () => {
    setActivePinia(createPinia())
    const w = mount(MatrixLeaveRoomDialog)
    await w.find('.leave-submit-btn').trigger('click')
    expect(roomStoreStub.leaveRoom).toHaveBeenCalledWith('!r1:host')
    expect(rightPanelStub.closeRightPanel).toHaveBeenCalled()
    expect(w.emitted('close')).toHaveLength(1)
    w.unmount()
  })

  it('MatrixReportDialog：提交后 close 携带 leave 标记，关闭叉不带', async () => {
    setActivePinia(createPinia())
    const w = mount(MatrixReportDialog)
    await w.find('.report-input').setValue('垃圾信息')
    await w.find('.report-submit-btn').trigger('click')
    expect(clientStoreStub.client.reportRoom).toHaveBeenCalledWith('!r1:host', '垃圾信息')
    expect(w.emitted('close')?.[0]).toEqual([false])

    const w2 = mount(MatrixReportDialog)
    await w2.find('[data-testid="ui-dialog-shell-close"]').trigger('click')
    expect(w2.emitted('close')?.[0]).toEqual([])
    w.unmount()
    w2.unmount()
  })
})
