<!-- overlay/custom/client/projects/components/ProjectPauseDialog.vue
     暂停确认框（列表/详情共用）：点「暂停」先开此框，暂停原因可选——填了就随
     请求发出并记进项目时间线，不填也能暂停。外壳走 ui/UiDialogShell（客户端
     新弹窗复用统一外壳的约定）；show 为假时整体不渲染。 -->
<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { NButton, NInput } from 'naive-ui'
import UiDialogShell from '../../ui/UiDialogShell.vue'

defineProps<{
  show: boolean
  projectId: string
  reason: string
  busy?: boolean
}>()

const emit = defineEmits<{
  'update:show': [value: boolean]
  'update:reason': [value: string]
  /** 原因可选：随时可确认 */
  confirm: []
}>()

const i18nCtx = useI18n() as { locale?: { value?: string } }
const zh = computed(() => String(i18nCtx?.locale?.value ?? 'zh').startsWith('zh'))

function requestClose(): void {
  emit('update:show', false)
}
</script>

<template>
  <UiDialogShell
    v-if="show"
    :title="zh ? '暂停项目' : 'Pause project'"
    width="480px"
    :close-on-overlay="!busy"
    @close="requestClose"
  >
    <p class="ppd__lead" data-testid="project-pause-lead">
      {{ zh ? `项目「${projectId}」暂停后停止收单，之后可以随时恢复。` : `Project "${projectId}" stops taking new work while paused. You can resume it later.` }}
    </p>
    <label class="ppd__label" for="project-pause-reason">
      {{ zh ? '暂停原因（可选，会记进项目时间线）' : 'Reason (optional; recorded in the project timeline)' }}
    </label>
    <NInput
      id="project-pause-reason"
      type="textarea"
      :rows="2"
      :value="reason"
      :placeholder="zh ? '例如：等待外部评审，暂时不接新任务' : 'e.g. Waiting for an external review'"
      data-testid="project-pause-reason"
      @update:value="(v: string) => emit('update:reason', v)"
    />
    <template #footer>
      <NButton size="small" :disabled="busy" data-testid="project-pause-cancel" @click="requestClose">
        {{ zh ? '取消' : 'Cancel' }}
      </NButton>
      <NButton size="small" type="primary" :loading="busy" data-testid="project-pause-confirm" @click="emit('confirm')">
        {{ zh ? '确认暂停' : 'Pause project' }}
      </NButton>
    </template>
  </UiDialogShell>
</template>

<style scoped>
.ppd__lead { margin: 0; font-size: 12.5px; }
.ppd__label { font-size: 12px; color: var(--text-secondary); }
</style>
