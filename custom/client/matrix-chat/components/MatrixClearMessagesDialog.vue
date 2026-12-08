<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useMatrixRoomStore } from '@/custom/matrix-chat/stores/matrix-room'
import UiDialogShell from '@/custom/ui/UiDialogShell.vue'

const roomStore = useMatrixRoomStore()
const { t } = useI18n()

const emit = defineEmits<{ close: [] }>()

const room = computed(() => roomStore.activeRoom)
const roomName = computed(() => room.value?.name ?? '')
const isClearing = ref(false)
const error = ref<string | null>(null)
const result = ref<{ deleted: number; failed: number } | null>(null)

async function handleClear() {
  isClearing.value = true
  error.value = null
  try {
    result.value = await roomStore.clearAllMessages()
  } catch (err: any) {
    error.value = err?.message || t('matrixChat.clearMessagesFailed')
  } finally {
    isClearing.value = false
  }
}

function handleClose() {
  emit('close')
}
</script>

<template>
  <UiDialogShell :title="t('matrixChat.clearAllMessages')" @close="handleClose">
    <template v-if="result">
      <p class="clear-result">
        {{ t('matrixChat.clearMessagesResult', { deleted: result.deleted, failed: result.failed }) }}
      </p>
    </template>
    <template v-else>
      <p class="clear-description">
        {{ t('matrixChat.clearAllMessagesConfirm', { room: roomName }) }}
      </p>
      <p class="clear-warning">{{ t('matrixChat.clearAllMessagesWarning') }}</p>
    </template>
    <p v-if="error" class="clear-error">{{ error }}</p>

    <template #footer>
      <button class="clear-cancel-btn" @click="handleClose" :disabled="isClearing">
        {{ t('matrixChat.cancel') }}
      </button>
      <button v-if="!result" class="clear-submit-btn" @click="handleClear" :disabled="isClearing">
        <span v-if="isClearing" class="clear-spinner" />
        {{ isClearing ? t('matrixChat.loading') : t('matrixChat.clearAllMessages') }}
      </button>
    </template>
  </UiDialogShell>
</template>

<style scoped lang="scss">
@use '@/styles/variables' as *;

.clear-description {
  font-size: 13px;
  color: $text-secondary;
  margin: 0;
  line-height: 1.5;
}

.clear-warning {
  font-size: 12px;
  color: var(--warning);
  margin: 0;
  line-height: 1.5;
}

.clear-result {
  font-size: 13px;
  color: var(--success);
  margin: 0;
}

.clear-error {
  font-size: 12px;
  color: var(--error);
  margin: 0;
}

.clear-cancel-btn {
  font-size: 13px;
  padding: 6px 16px;
  border: 1px solid $border-color;
  border-radius: $radius-sm;
  background: none;
  color: $text-secondary;
  cursor: pointer;

  &:disabled { opacity: 0.5; cursor: not-allowed; }
}

.clear-submit-btn {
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

  &:hover:not(:disabled) { opacity: 0.9; }
  &:disabled { opacity: 0.5; cursor: not-allowed; }
}

.clear-spinner {
  width: 12px;
  height: 12px;
  border: 2px solid rgba(255, 255, 255, 0.3);
  border-top-color: var(--border-color);
  border-radius: 50%;
  display: inline-block;
  animation: clear-spin 0.6s linear infinite;
}

@keyframes clear-spin { to { transform: rotate(360deg); } }
</style>
