<script setup lang="ts">
import { ref, computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useMatrixRoomStore } from '@/custom/matrix-chat/stores/matrix-room'
import UiDialogShell from '@/custom/ui/UiDialogShell.vue'

const roomStore = useMatrixRoomStore()
const { t } = useI18n()

const emit = defineEmits<{ close: [] }>()

const exporting = ref(false)
const exportError = ref<string | null>(null)
const exportedCount = ref(0)

const room = computed(() => {
  void roomStore.roomVersion
  return roomStore.activeRoom
})
const roomId = computed(() => room.value?.roomId ?? '')

async function handleExport() {
  if (!roomId.value) return
  exporting.value = true
  exportError.value = null
  try {
    // Export messages from the room store's timeline (already loaded in memory)
    const messages = roomStore.messageList.map((ev: any) => ({
      event_id: ev.getId?.() ?? ev.event_id,
      sender: ev.getSender?.() ?? ev.sender,
      origin_server_ts: ev.getTs?.() ?? ev.origin_server_ts,
      type: ev.getType?.() ?? ev.type,
      content: ev.getContent?.() ?? ev.content,
    }))

    // Create and download JSON file
    const json = JSON.stringify(messages, null, 2)
    const blob = new Blob([json], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `room-${roomId.value.slice(1, 10)}-export.json`
    a.click()
    URL.revokeObjectURL(url)
    exportedCount.value = messages.length
  } catch (err: any) {
    exportError.value = err?.message || t('matrixChat.exportFailed')
  } finally {
    exporting.value = false
  }
}
</script>

<template>
  <UiDialogShell :title="t('matrixChat.exportChatMenu')" @close="emit('close')">
    <p class="export-description">{{ t('matrixChat.exportChatDescription') }}</p>
    <p v-if="exportedCount > 0" class="export-success">
      {{ t('matrixChat.exportSuccess', { count: exportedCount }) }}
    </p>
    <p v-if="exportError" class="export-error">{{ exportError }}</p>

    <template #footer>
      <button class="export-cancel-btn" @click="emit('close')" :disabled="exporting">
        {{ t('matrixChat.cancel') }}
      </button>
      <button class="export-submit-btn" @click="handleExport" :disabled="exporting">
        <span v-if="exporting" class="export-spinner" />
        {{ exporting ? t('matrixChat.exporting') : t('matrixChat.exportChatMenu') }}
      </button>
    </template>
  </UiDialogShell>
</template>

<style scoped lang="scss">
@use '@/styles/variables' as *;

.export-description {
  font-size: 13px;
  color: $text-secondary;
  margin: 0;
  line-height: 1.5;
}

.export-success {
  font-size: 13px;
  color: var(--success);
  margin: 0;
}

.export-error {
  font-size: 12px;
  color: var(--error);
  margin: 0;
}

.export-cancel-btn {
  font-size: 13px;
  padding: 6px 16px;
  border: 1px solid $border-color;
  border-radius: $radius-sm;
  background: none;
  color: $text-secondary;
  cursor: pointer;
  transition: all $transition-fast;

  &:hover:not(:disabled) { background: rgba(var(--text-muted-rgb), 0.06); }
  &:disabled { opacity: 0.5; cursor: not-allowed; }
}

.export-submit-btn {
  font-size: 13px;
  padding: 6px 16px;
  border: none;
  border-radius: $radius-sm;
  background: $accent-primary;
  color: var(--text-on-accent);
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 6px;
  transition: all $transition-fast;

  &:hover:not(:disabled) { opacity: 0.9; }
  &:disabled { opacity: 0.5; cursor: not-allowed; }
}

.export-spinner {
  width: 12px;
  height: 12px;
  border: 2px solid rgba(255, 255, 255, 0.3);
  border-top-color: var(--border-color);
  border-radius: 50%;
  display: inline-block;
  animation: export-spin 0.6s linear infinite;
}

@keyframes export-spin { to { transform: rotate(360deg); } }
</style>
