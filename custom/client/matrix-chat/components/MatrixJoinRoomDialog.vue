<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useMatrixRoomStore } from '@/custom/matrix-chat/stores/matrix-room'
import UiDialogShell from '@/custom/ui/UiDialogShell.vue'

const emit = defineEmits<{
  close: []
}>()

const roomStore = useMatrixRoomStore()
const { t } = useI18n()

const roomAlias = ref('')
const joining = ref(false)
const errorMsg = ref('')

async function handleJoin() {
  const alias = roomAlias.value.trim()
  if (!alias) return

  joining.value = true
  errorMsg.value = ''
  try {
    await roomStore.joinRoom(alias)
    emit('close')
  } catch (err: any) {
    errorMsg.value = err?.message || t('matrixChat.syncError')
  } finally {
    joining.value = false
  }
}
</script>

<template>
  <UiDialogShell :title="t('matrixChat.joinRoom')" @close="emit('close')">
    <input
      v-model="roomAlias"
      type="text"
      class="dialog-input"
      :placeholder="t('matrixChat.roomIdOrAlias')"
    />
    <div v-if="errorMsg" class="dialog-error">{{ errorMsg }}</div>

    <template #footer>
      <button class="dialog-btn cancel" type="button" @click="emit('close')">
        {{ t('matrixChat.cancel') }}
      </button>
      <button
        class="dialog-btn primary"
        type="button"
        :disabled="!roomAlias.trim() || joining"
        @click="handleJoin"
      >
        {{ joining ? '...' : t('matrixChat.joinRoom') }}
      </button>
    </template>
  </UiDialogShell>
</template>

<style scoped lang="scss">
@use '@/styles/variables' as *;

.dialog-input {
  width: 100%;
  height: 38px;
  padding: 8px 12px;
  border: 1px solid var(--border-color);
  border-radius: 6px;
  font-size: 14px;
  color: var(--text-primary);
  background: var(--bg-input);
  outline: none;
  box-sizing: border-box;

  &::placeholder { color: var(--text-muted); }
  &:focus { border-color: var(--accent-primary); }
}

.dialog-error {
  font-size: 13px;
  color: var(--error);
}

.dialog-btn {
  height: 34px;
  padding: 0 16px;
  border: none;
  border-radius: 6px;
  font-size: 14px;
  cursor: pointer;
  transition: opacity 0.15s;

  &.cancel {
    background: transparent;
    color: var(--text-secondary);
    border: 1px solid var(--border-color);
  }

  &.primary {
    background: var(--accent-primary);
    color: var(--text-on-accent);
  }

  &:disabled { opacity: 0.5; cursor: not-allowed; }
  &:hover:not(:disabled) { opacity: 0.85; }
}
</style>
