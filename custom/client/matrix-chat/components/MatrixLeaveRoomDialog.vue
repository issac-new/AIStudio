<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useMatrixRoomStore } from '@/custom/matrix-chat/stores/matrix-room'
import { useMatrixRightPanelStore } from '@/custom/matrix-chat/stores/matrix-right-panel'
import UiDialogShell from '@/custom/ui/UiDialogShell.vue'

const roomStore = useMatrixRoomStore()
const rightPanelStore = useMatrixRightPanelStore()
const { t } = useI18n()

const emit = defineEmits<{ close: [] }>()

const room = computed(() => {
  void roomStore.roomVersion
  return roomStore.activeRoom
})
const roomName = computed(() => room.value?.name ?? '')
const isLeaving = ref(false)
const error = ref<string | null>(null)

async function handleLeave() {
  if (!room.value) return
  isLeaving.value = true
  error.value = null
  try {
    await roomStore.leaveRoom(room.value.roomId)
    rightPanelStore.closeRightPanel()
    emit('close')
  } catch (err: any) {
    error.value = err?.message || t('matrixChat.leaveFailed')
  } finally {
    isLeaving.value = false
  }
}
</script>

<template>
  <UiDialogShell :title="t('matrixChat.leaveRoom')" @close="emit('close')">
    <p class="leave-description">
      {{ t('matrixChat.leaveRoomConfirm', { room: roomName }) }}
    </p>
    <p v-if="error" class="leave-error">{{ error }}</p>

    <template #footer>
      <button class="leave-cancel-btn" @click="emit('close')" :disabled="isLeaving">
        {{ t('matrixChat.cancel') }}
      </button>
      <button class="leave-submit-btn" @click="handleLeave" :disabled="isLeaving">
        <span v-if="isLeaving" class="leave-spinner" />
        {{ isLeaving ? t('matrixChat.loading') : t('matrixChat.leaveRoom') }}
      </button>
    </template>
  </UiDialogShell>
</template>

<style scoped lang="scss">
@use '@/styles/variables' as *;

.leave-description {
  font-size: 13px;
  color: $text-secondary;
  margin: 0;
  line-height: 1.5;
}

.leave-error {
  font-size: 12px;
  color: var(--error);
  margin: 0;
}

.leave-cancel-btn {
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

.leave-submit-btn {
  font-size: 13px;
  padding: 6px 16px;
  border: none;
  border-radius: $radius-sm;
  background: var(--error);
  color: var(--text-on-accent);
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 6px;
  transition: all $transition-fast;

  &:hover:not(:disabled) { opacity: 0.9; }
  &:disabled { opacity: 0.5; cursor: not-allowed; }
}

.leave-spinner {
  width: 12px;
  height: 12px;
  border: 2px solid rgba(255, 255, 255, 0.3);
  border-top-color: var(--border-color);
  border-radius: 50%;
  display: inline-block;
  animation: leave-spin 0.6s linear infinite;
}

@keyframes leave-spin { to { transform: rotate(360deg); } }
</style>
