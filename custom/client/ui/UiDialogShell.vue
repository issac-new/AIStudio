<!-- overlay/custom/client/ui/UiDialogShell.vue
     弹窗统一外壳（2026-12-08 批五·客户端合一，spec 2026-12-08-client-shell-unify D1）：
     遮罩 + 居中面板 + 标题栏 + 关闭叉 + Esc，层级默认 var(--ia-z-modal, 1000)。
     放基础控件域 ui/：不依赖 IDE 或 matrix-chat 任一业务域（D1 否决复用 IdePanelShell
     的理由=跨域反向依赖）。业务内容走 default 插槽，页脚走 footer 插槽，
     标题栏附加动作走 tools 插槽。 -->
<script lang="ts">
// 模块级 Esc 开窗栈（与 IdePanelShell 同一范式）：多层弹窗叠开时后开先关、
// 一次 Esc 只关栈顶。<script setup> 顶层是每实例执行，模块级状态必须放本块。
const escStack: symbol[] = []
</script>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted } from 'vue'

const props = withDefaults(defineProps<{
  title: string
  /** 点遮罩是否关闭（默认关；有未保存输入的弹窗可关掉） */
  closeOnOverlay?: boolean
  /** 面板宽度（CSS 长度），默认 400px */
  width?: string
  /** 层级覆盖；默认 var(--ia-z-modal, 1000)，硬编码数字禁止再进业务弹窗 */
  zIndex?: number | string
}>(), {
  closeOnOverlay: true,
  width: '400px',
  zIndex: undefined,
})

const emit = defineEmits<{ (e: 'close'): void }>()

const overlayStyle = computed(() => ({
  zIndex: props.zIndex === undefined ? 'var(--ia-z-modal, 1000)' : String(props.zIndex),
}))

// 本实例的栈身份；listener 只在本实例是栈顶时放行 close。
const escToken = Symbol('ui-dialog-shell-esc')

function onKeydown(e: KeyboardEvent): void {
  // IME 组词中的 Esc 是「取消候选词」不是关弹窗；Safari 老版不置 isComposing，退回 keyCode 229。
  if (e.isComposing || e.keyCode === 229) return
  if (e.key === 'Escape' && escStack[escStack.length - 1] === escToken) emit('close')
}

onMounted(() => {
  escStack.push(escToken)
  document.addEventListener('keydown', onKeydown)
})
onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKeydown)
  const i = escStack.indexOf(escToken)
  if (i >= 0) escStack.splice(i, 1)
})

function onOverlayClick(): void {
  if (props.closeOnOverlay) emit('close')
}
</script>

<template>
  <div class="ui-dialog-shell__overlay" :style="overlayStyle" data-testid="ui-dialog-shell-overlay" @click.self="onOverlayClick">
    <div class="ui-dialog-shell" :style="{ width }" role="dialog" :aria-label="title">
      <div class="ui-dialog-shell__header">
        <h3 class="ui-dialog-shell__title" data-testid="ui-dialog-shell-title">{{ title }}</h3>
        <span class="ui-dialog-shell__tools"><slot name="tools" /></span>
        <button
          type="button" class="ui-dialog-shell__close" data-testid="ui-dialog-shell-close"
          aria-label="关闭" @click="emit('close')"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>
      </div>
      <div class="ui-dialog-shell__body"><slot /></div>
      <div v-if="$slots.footer" class="ui-dialog-shell__footer" data-testid="ui-dialog-shell-footer">
        <slot name="footer" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.ui-dialog-shell__overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.4);
  display: flex;
  align-items: center;
  justify-content: center;
}
.ui-dialog-shell {
  max-width: 90vw;
  max-height: 85vh;
  background: var(--bg-card);
  border-radius: var(--radius-large, 12px);
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.15);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.ui-dialog-shell__header {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 16px 20px;
  border-bottom: 1px solid var(--border-color);
  flex: none;
}
.ui-dialog-shell__title {
  flex: 1;
  font-size: 16px;
  font-weight: 600;
  color: var(--text-primary);
  margin: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ui-dialog-shell__tools {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--text-secondary);
}
.ui-dialog-shell__close {
  width: 28px;
  height: 28px;
  border: none;
  background: none;
  color: var(--text-muted);
  cursor: pointer;
  border-radius: var(--radius-sm, 6px);
  display: flex;
  align-items: center;
  justify-content: center;
  flex: none;
}
.ui-dialog-shell__close:hover {
  background: rgba(var(--text-muted-rgb), 0.08);
  color: var(--text-primary);
}
.ui-dialog-shell__body {
  padding: 16px 20px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  overflow-y: auto;
  min-height: 0;
}
.ui-dialog-shell__footer {
  padding: 12px 20px;
  border-top: 1px solid var(--border-color);
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  flex: none;
}
</style>
