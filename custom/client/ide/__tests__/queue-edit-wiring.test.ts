// overlay/custom/client/ide/__tests__/queue-edit-wiring.test.ts
// 排队消息编辑/拖拽的接线守门（2026-12-23 复盘批变更 5，存量 P209）。
// 来历：2026-09-28 的重基线把客户端接线整段删掉——浮板照常发出 edit 与 reorder，服务端两个
// 处理函数也还在，但中间没有人把事件送到服务端，功能坏了七周。当时的守门 m4-final 只测
// 浮板组件，所以一直是绿的。这里逐环断言整条链都在：
//   浮板发出 → 消息列表绑定并转调状态仓库 → 状态仓库向运行时套接字发出 → 服务端登记处理函数。
// 读的是注入态的源码文本：状态仓库六千行、依赖四十多个模块，不在单测里整包引入。
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { upstreamPath } from '../../../test/upstream-root'

const client = (rel: string) => readFileSync(upstreamPath('hermes-studio', 'packages/client/src', rel), 'utf8')
const server = (rel: string) => readFileSync(upstreamPath('hermes-studio', 'packages/server/src', rel), 'utf8')

/** 取状态仓库里某个函数的源码（从 function 行到缩进两格的闭合花括号）。 */
function storeFunction(src: string, name: string): string {
  const m = new RegExp(`  function ${name}\\(([\\s\\S]*?)\\n  \\}\\n`).exec(src)
  expect(m, `状态仓库里找不到函数 ${name}`).not.toBeNull()
  return m?.[0] ?? ''
}

describe('排队消息编辑/拖拽接线（补丁 313，注入态四环）', () => {
  const panel = client('components/hermes/chat/MessageQueueFloatPanel.vue')
  const list = client('components/hermes/chat/MessageList.vue')
  const store = client('stores/hermes/chat.ts')
  const sockets = server('modules/studio/sockets/chat-run.ts')

  it('第一环：浮板发出 edit 与 reorder', () => {
    expect(panel).toMatch(/emit\('edit',\s*editingId\.value,\s*editDraft\.value\.trim\(\)/)
    expect(panel).toMatch(/emit\('reorder',\s*ids\)/)
  })

  it('第二环：消息列表把两个事件绑定到转调函数，转调函数按会话号调用状态仓库', () => {
    expect(list).toContain('@edit="editQueuedMessage"')
    expect(list).toContain('@reorder="reorderQueuedMessages"')
    const edit = /function editQueuedMessage\(messageId: string, content: string\) \{[\s\S]*?\n\}/.exec(list)?.[0]
    const reorder = /function reorderQueuedMessages\(orderedIds: string\[\]\) \{[\s\S]*?\n\}/.exec(list)?.[0]
    expect(edit).toContain('chatStore.editQueuedMessage(sid, messageId, content)')
    expect(reorder).toContain('chatStore.reorderQueuedMessages(sid, orderedIds)')
  })

  it('第三环：状态仓库向运行时套接字发出两个事件，载荷带会话号、队列号与内容；空内容与空列表不发', () => {
    const edit = storeFunction(store, 'editQueuedMessage')
    expect(edit).toContain("emit('update_queued_run'")
    expect(edit).toMatch(/session_id:\s*sessionId/)
    expect(edit).toMatch(/queue_id:\s*messageId/)
    expect(edit).toMatch(/content:\s*text/)
    expect(edit).toMatch(/if \(!text\) return/)
    const reorder = storeFunction(store, 'reorderQueuedMessages')
    expect(reorder).toContain("emit('reorder_queued_runs'")
    expect(reorder).toMatch(/session_id:\s*sessionId/)
    expect(reorder).toMatch(/queue_ids:\s*orderedIds/)
    expect(reorder).toMatch(/if \(!orderedIds\.length\) return/)
  })

  it('第三环半：两个函数都从状态仓库返回对象里导出，消息列表才调得到', () => {
    expect(store).toMatch(/\n {4}removeQueuedMessage,\n {4}insertQueuedMessage,\n {4}editQueuedMessage,\n {4}reorderQueuedMessages,\n/)
  })

  it('第四环：服务端登记了两个处理函数', () => {
    expect(sockets).toMatch(/socket\.on\('update_queued_run'/)
    expect(sockets).toMatch(/socket\.on\('reorder_queued_runs'/)
  })
})
