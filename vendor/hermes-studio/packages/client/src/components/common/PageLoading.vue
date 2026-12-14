<script setup lang="ts">
import { computed, inject, nextTick, onBeforeUnmount, onMounted, provide, readonly, ref, shallowRef, watch, type Ref } from 'vue'
import { pageLoadingKey, pageLoadingTaskKey } from '@/composables/usePageLoading'
import StudioLoading from './StudioLoading.vue'

const props = defineProps<{ show: boolean; initialOnly?: boolean }>()
const parentTask = inject(pageLoadingTaskKey, undefined)
const parentVisible = inject(pageLoadingKey, undefined)
const visible = ref(props.show)
const initialLoadComplete = ref(false)
const tasks = shallowRef(new Map<symbol, Readonly<Ref<boolean>>>())
const pending = computed(() => (!props.initialOnly || !initialLoadComplete.value)
  && (props.show || [...tasks.value.values()].some(task => task.value)))
// Embedded pages contribute to the enclosing surface instead of drawing a second logo.
const releaseParentTask = parentTask?.(pending)
provide(pageLoadingKey, parentVisible ?? readonly(visible))
provide(pageLoadingTaskKey, task => {
  const key = Symbol()
  tasks.value = new Map(tasks.value).set(key, task)
  return () => {
    const remaining = new Map(tasks.value)
    remaining.delete(key)
    tasks.value = remaining
  }
})
let sequence = 0
let frame: number | undefined
let timer: ReturnType<typeof setTimeout> | undefined
let shownAt = performance.now()

// overlay[win-regression N04]（2026-11-05 挂账总收口）：统一最长遮挡上限——pending 持续
// 超上限即放行页面内容（overlay 消隐、内容可见），防慢接口长时间遮住可用内容。
// 默认 10s（与服务端超时收紧后的最差遮挡基线一致）；VITE_PAGE_LOADING_MAX_MS 覆盖，0=不限。
const PAGE_LOADING_MAX_MS = Number(import.meta.env.VITE_PAGE_LOADING_MAX_MS ?? 10_000)
let capTimer: ReturnType<typeof setTimeout> | undefined
let cappedHide = false

onMounted(() => { if (visible.value) { shownAt = performance.now(); armCap() } })
watch(visible, show => { if (show) shownAt = performance.now() }, { flush: 'post' })

function cancelHide() {
  if (frame !== undefined) cancelAnimationFrame(frame)
  if (timer !== undefined) clearTimeout(timer)
  if (capTimer !== undefined) clearTimeout(capTimer)
  frame = undefined
  timer = undefined
  capTimer = undefined
}

/** 上限守卫：本段遮挡超时后强制放行；pending 复真时重新遮挡并重置上限（每次加载独立计）。 */
function armCap() {
  if (!(PAGE_LOADING_MAX_MS > 0)) return
  if (capTimer !== undefined) clearTimeout(capTimer)
  const remaining = PAGE_LOADING_MAX_MS - (performance.now() - shownAt)
  capTimer = setTimeout(() => {
    capTimer = undefined
    if (pending.value && !parentTask) {
      cappedHide = true
      visible.value = false
      // 不置 initialLoadComplete：cap 是超时放行，首显完成语义留给真实渲染收口。
    }
  }, Math.max(0, remaining))
}

watch(pending, async show => {
  if (parentTask) return
  const current = ++sequence
  cancelHide()
  if (show) {
    if (!visible.value) { shownAt = performance.now(); cappedHide = false }
    if (!cappedHide) visible.value = true
    armCap()
    return
  }
  // Keep the surface mounted and measurable while its final data renders.
  await nextTick()
  if (current !== sequence) return
  const hideAfterPaint = () => {
    if (current !== sequence) return
    frame = requestAnimationFrame(() => {
      if (current === sequence && !pending.value) {
        visible.value = false
        // Later session requests keep the surface visible after its first reveal.
        if (props.initialOnly) initialLoadComplete.value = true
      }
      frame = undefined
    })
  }
  const remaining = 1000 - (performance.now() - shownAt)
  if (remaining > 0) timer = setTimeout(hideAfterPaint, remaining)
  else hideAfterPaint()
}, { flush: 'sync' })

onBeforeUnmount(() => {
  sequence++
  cancelHide()
  releaseParentTask?.()
})
</script>

<template>
  <div class="page-loading" :aria-busy="parentVisible ?? visible">
    <div class="page-loading-content" :class="{ 'page-loading-content--hidden': !parentTask && visible }" :inert="(!parentTask && visible) || undefined" :aria-hidden="(!parentTask && visible) || undefined">
      <slot />
    </div>
    <div v-if="!parentTask && visible" class="page-loading-overlay">
      <StudioLoading size="large" />
    </div>
  </div>
</template>

<style scoped lang="scss">
@use '@/styles/variables' as *;

:where(.page-loading) {
  display: flex;
  height: 100%;
}

.page-loading {
  position: relative;
  min-width: 0;
  min-height: 0;
}

.page-loading-content {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: inherit;

  &--hidden {
    visibility: hidden;
    opacity: 0;
    pointer-events: none;
  }
}

.page-loading-overlay {
  position: absolute;
  inset: 0;
  z-index: 30;
  display: grid;
  place-items: center;
  background: var(--theme-content-bg, $bg-main-surface);
}
</style>
