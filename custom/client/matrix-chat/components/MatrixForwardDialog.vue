<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { MatrixEvent } from 'matrix-js-sdk'
import { useMatrixRoomStore } from '@/custom/matrix-chat/stores/matrix-room'
import { useMatrixComposerStore } from '@/custom/matrix-chat/stores/matrix-composer'
import { useMatrixClientStore } from '@/custom/matrix-chat/stores/matrix-client'
import UiDialogShell from '@/custom/ui/UiDialogShell.vue'

interface Props {
  event: MatrixEvent
  visible: boolean
}
const props = defineProps<Props>()
const emit = defineEmits<{
  close: []
}>()

const { t } = useI18n()
const roomStore = useMatrixRoomStore()
const composerStore = useMatrixComposerStore()
const clientStore = useMatrixClientStore()

const searchQuery = ref('')
const sendStates = reactive<Record<string, 'idle' | 'sending' | 'sent' | 'failed'>>({})

/**
 * Transform event content for forwarding (Element Web parity).
 * Strips m.relates_to so forwarded messages don't carry reply/edit/reaction chains.
 */
function transformContent(event: MatrixEvent): Record<string, unknown> {
  const originalContent = event.getContent()
  const content = { ...(originalContent as Record<string, unknown>) }
  // Strip relations — forwarded message should be standalone
  delete content['m.relates_to']
  return content
}

const rooms = computed(() => {
  const q = searchQuery.value.toLowerCase()
  const list = roomStore.roomList || []
  // Filter: only joined rooms, exclude current room
  const filtered = list.filter((r) => {
    if (r.roomId === roomStore.activeRoomId) return false
    if (!q) return true
    const name = (r.name ?? '').toLowerCase()
    return name.includes(q)
  })
  // Sort alphabetically (Element Web uses recency; alpha is simpler + deterministic)
  filtered.sort((a, b) => (a.name || a.roomId).localeCompare(b.name || b.roomId))
  return filtered.slice(0, 30)
})

const sourceContent = computed(() => {
  const c = props.event.getContent()
  return composerStore.stripPlainReply(c?.body ?? '').slice(0, 200)
})

function getRoomAvatarUrl(room: any): string | null {
  return roomStore.getRoomAvatarUrl(room, 32)
}

/** Forward event content to a room directly (Element Web parity: Entry.send) */
async function forwardTo(roomId: string) {
  if (!clientStore.client) return
  sendStates[roomId] = 'sending'
  try {
    const content = transformContent(props.event)
    // Preserve body; use original msgtype and content structure
    // 转发按事件自身 type 原样发送（自定义/上游新事件类型不在 TimelineEvents 键联合）；运行时同一字符串。
    await (clientStore.client.sendEvent as unknown as
      (roomId: string, eventType: string, content: unknown) => Promise<unknown>)(roomId, props.event.getType(), content)
    sendStates[roomId] = 'sent'
  } catch {
    sendStates[roomId] = 'failed'
  }
}

function getSendState(roomId: string): 'idle' | 'sending' | 'sent' | 'failed' {
  return sendStates[roomId] || 'idle'
}

function canSend(roomId: string): boolean {
  const state = getSendState(roomId)
  return state === 'idle' || state === 'failed'
}
</script>

<template>
  <UiDialogShell v-if="visible" :title="t('matrixChat.forwardMessage')" @close="emit('close')">
    <div class="forward-dialog__preview">
      <span class="forward-dialog__preview-label">{{ t('matrixChat.forwardingMessage') }}</span>
      <p class="forward-dialog__preview-text">{{ sourceContent || '(no text content)' }}</p>
    </div>

    <input
      v-model="searchQuery"
      type="text"
      class="matrix-input"
      :placeholder="t('matrixChat.searchRooms')"
    />

    <div class="forward-dialog__room-list">
      <div
        v-for="room in rooms"
        :key="room.roomId"
        class="forward-dialog__room-item"
      >
        <div class="forward-dialog__room-avatar">
          <img v-if="getRoomAvatarUrl(room)" :src="getRoomAvatarUrl(room)!" alt="" class="forward-dialog__avatar-img" />
          <div v-else class="forward-dialog__avatar-placeholder">{{ (room.name || '?').charAt(0).toUpperCase() }}</div>
        </div>
        <span class="forward-dialog__room-name">{{ room.name || room.roomId }}</span>
        <button
          class="forward-dialog__send-btn"
          :class="`forward-dialog__send-btn--${getSendState(room.roomId)}`"
          :disabled="!canSend(room.roomId)"
          @click="forwardTo(room.roomId)"
        >
          <span v-if="getSendState(room.roomId) === 'idle'">{{ t('matrixChat.send') }}</span>
          <span v-else-if="getSendState(room.roomId) === 'sending'">{{ t('matrixChat.messageSending') }}</span>
          <span v-else-if="getSendState(room.roomId) === 'sent'">✓ {{ t('matrixChat.sent') }}</span>
          <span v-else-if="getSendState(room.roomId) === 'failed'">! {{ t('matrixChat.failed') }}</span>
        </button>
      </div>
      <p v-if="rooms.length === 0" class="ui-empty-state">{{ t('matrixChat.noRooms') }}</p>
    </div>
  </UiDialogShell>
</template>

<style scoped lang="scss">
@use '@/styles/variables' as *;

.forward-dialog__preview {
  background: $bg-secondary;
  border-radius: 6px;
  padding: 8px 12px;
}

.forward-dialog__preview-label {
  font-size: 11px;
  color: $text-muted;
  font-weight: 600;
  text-transform: uppercase;
}

.forward-dialog__preview-text {
  font-size: 13px;
  color: $text-primary;
  margin: 4px 0 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.matrix-input {
  width: 100%;
  padding: 8px 12px;
  border: 1px solid $border-color;
  border-radius: 6px;
  font-size: 14px;
  color: $text-primary;
  outline: none;
  box-sizing: border-box;

  &:focus { border-color: $accent-primary; }
}

.forward-dialog__room-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.forward-dialog__room-item {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 8px 12px;
}

.forward-dialog__room-avatar {
  width: 32px;
  height: 32px;
  flex-shrink: 0;
}

.forward-dialog__avatar-img {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  object-fit: cover;
}

.forward-dialog__avatar-placeholder {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: $bg-secondary;
  color: $text-secondary;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
  font-weight: 600;
}

.forward-dialog__room-name {
  flex: 1;
  font-size: 14px;
  font-weight: 500;
  color: $text-primary;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.forward-dialog__send-btn {
  padding: 4px 12px;
  border: 1px solid $border-color;
  border-radius: 6px;
  background: $bg-card;
  color: $accent-primary;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition: all 0.15s;

  &:hover:not(:disabled) { background: $accent-primary; color: var(--text-on-accent); border-color: $accent-primary; }
  &:disabled { opacity: 0.5; cursor: not-allowed; }

  &--sent {
    color: $success;
    border-color: $success;
    background: rgba($success, 0.06);
  }
  &--failed {
    color: $error;
    border-color: $error;
    background: rgba($error, 0.06);
  }
  &--sending {
    color: $text-muted;
  }
}

</style>
