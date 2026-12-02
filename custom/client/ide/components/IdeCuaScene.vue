<script setup lang="ts">
// 现场面板：按需抓帧 + 动作坐标叠加 + 控制条 + 动作列表。
// 轮询默认 1s；frame=0 只读控制态（工具条用），本组件始终要帧。
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { ideCuaApi, type CuaControl, type CuaSceneResponse } from '../api/cua'
import { IDE_LOCAL_TEXT, ideLocaleOf } from '../i18n'

const props = withDefaults(defineProps<{ sessionId: string; poll?: boolean; pollMs?: number }>(), {
  poll: true, pollMs: 1000,
})
const emit = defineEmits<{ (e: 'control-change', control: CuaControl): void }>()
const { locale } = useI18n()
const tx = computed(() => IDE_LOCAL_TEXT[ideLocaleOf(locale)].cua)

const scene = ref<CuaSceneResponse | null>(null)
const loading = ref(false)
const busy = ref(false)
const error = ref('')
const pure = ref(false)
const hidden = ref(false)
const imgEl = ref<HTMLImageElement | null>(null)
const canvasEl = ref<HTMLCanvasElement | null>(null)
const imgLoaded = ref(false)
let timer: ReturnType<typeof setInterval> | null = null

const frameSrc = computed(() => scene.value?.frame?.dataUrl ?? '')
const control = computed<CuaControl>(() => scene.value?.control ?? { owner: 'agent', since: 0, actor: 'system', reason: 'default' })
const human = computed(() => control.value.owner === 'human')
const actions = computed(() => scene.value?.actions ?? [])
const available = computed(() => Boolean(scene.value?.available && frameSrc.value))
const reasonText = computed(() => {
  const reason = scene.value?.reason
  if (!reason) return tx.value.noFrame
  const map: Record<string, string> = {
    'cua-disabled': tx.value.disabled,
    'screen-recording-denied': tx.value.screenDenied,
    'broker-unavailable': tx.value.brokerDown,
    'screenshot-timeout': tx.value.frameTimeout,
    'unsupported-platform': tx.value.unsupported,
    'screenshot-failed': tx.value.noFrame,
  }
  return map[reason] ?? reason
})
const controlText = computed(() =>
  control.value.unreadable ? tx.value.controlUnreadable : human.value ? tx.value.humanControl : tx.value.agentControl,
)

async function fetchScene(): Promise<void> {
  if (!props.sessionId || loading.value) return
  loading.value = true
  error.value = ''
  try {
    if (pure.value) {
      hidden.value = true
      await new Promise((r) => setTimeout(r, 150))
    }
    scene.value = await ideCuaApi.scene(props.sessionId, { frame: true })
    imgLoaded.value = false
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    hidden.value = false
    loading.value = false
  }
}

async function toggleControl(): Promise<void> {
  if (!props.sessionId || busy.value) return
  busy.value = true
  error.value = ''
  try {
    const r = human.value
      ? await ideCuaApi.release(props.sessionId, 'scene panel')
      : await ideCuaApi.takeover(props.sessionId, 'scene panel')
    if (scene.value) scene.value = { ...scene.value, control: r.control }
    emit('control-change', r.control)
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    busy.value = false
  }
}

function openWindow(): void {
  // 保留 hash 路由；query 只是提示，IDE 未消费时用户仍可在新窗口手动开 CUA 浮窗
  const url = new URL(window.location.href)
  url.searchParams.set('cuaScene', props.sessionId)
  const href = url.toString()
  const win = window.open(href, '_blank', 'width=900,height=700')
  if (!win) {
    void navigator.clipboard?.writeText(href).catch(() => undefined)
    error.value = tx.value.openWindowCopied
  }
}

function onImgLoad(): void {
  imgLoaded.value = true
  drawOverlay()
}

function scaleOf(): number {
  const width = imgEl.value?.naturalWidth ?? 0
  const resolution = scene.value?.display?.resolution ?? ''
  const m = /(\d+)\s*[x×]\s*(\d+)/i.exec(resolution)
  const logical = m ? Number(m[1]) : 0
  return width > 0 && logical > 0 ? width / logical : 1
}

function drawOverlay(): void {
  const canvas = canvasEl.value
  const img = imgEl.value
  if (!canvas || !img || !img.naturalWidth) return
  canvas.width = img.naturalWidth
  canvas.height = img.naturalHeight
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  const scale = scaleOf()
  const pts = actions.value.filter(a => a.x != null && a.y != null).slice(-12)
  ctx.strokeStyle = 'rgba(255, 170, 60, 0.9)'
  ctx.fillStyle = 'rgba(255, 170, 60, 0.9)'
  ctx.lineWidth = Math.max(2, canvas.width / 640)
  if (pts.length > 1) {
    ctx.beginPath()
    pts.forEach((a, i) => {
      const x = (a.x ?? 0) * scale
      const y = (a.y ?? 0) * scale
      if (i === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    })
    ctx.stroke()
  }
  for (const a of pts) {
    const x = (a.x ?? 0) * scale
    const y = (a.y ?? 0) * scale
    ctx.beginPath()
    ctx.arc(x, y, Math.max(3, canvas.width / 320), 0, Math.PI * 2)
    ctx.fill()
    if (a.toX != null && a.toY != null) {
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(a.toX * scale, a.toY * scale)
      ctx.stroke()
    }
  }
}

watch([() => scene.value, imgLoaded], () => { if (imgLoaded.value) drawOverlay() }, { deep: true })
watch(() => props.sessionId, () => { void fetchScene() })

onMounted(() => {
  void fetchScene()
  if (props.poll) timer = setInterval(() => { void fetchScene() }, Math.max(500, props.pollMs))
})
onUnmounted(() => { if (timer) clearInterval(timer) })
</script>

<template>
  <section class="cua-scene" data-testid="ide-cua-scene">
    <header class="cua-scene__head">
      <span class="cua-scene__control" data-testid="cua-scene-control">{{ controlText }}</span>
      <label class="cua-scene__toggle">
        <input v-model="pure" type="checkbox" data-testid="cua-scene-pure"> {{ tx.pureCapture }}
      </label>
      <button type="button" class="cua-scene__btn" data-testid="cua-scene-refresh" @click="fetchScene">{{ tx.refresh }}</button>
      <button type="button" class="cua-scene__btn" data-testid="cua-scene-open-window" @click="openWindow">{{ tx.openWindow }}</button>
      <button
        type="button"
        class="cua-scene__btn cua-scene__btn--control"
        :class="{ 'is-human': human }"
        data-testid="cua-scene-takeover"
        :disabled="busy || control.unreadable || !sessionId"
        @click="toggleControl"
      >{{ human ? tx.release : tx.takeover }}</button>
    </header>

    <p v-if="!sessionId" class="cua-scene__empty">{{ tx.needSession }}</p>
    <div v-else-if="available" class="cua-scene__frame" :class="{ 'is-hidden': hidden }" data-testid="cua-scene-frame">
      <img ref="imgEl" :src="frameSrc" alt="" @load="onImgLoad">
      <canvas ref="canvasEl" class="cua-scene__overlay" />
      <span v-if="scene?.frame?.capturedAt" class="cua-scene__meta">
        {{ new Date(scene.frame.capturedAt).toLocaleTimeString() }}
        <template v-if="scene.frame.cached"> · cache</template>
      </span>
    </div>
    <p v-else class="cua-scene__empty" data-testid="cua-scene-empty">{{ reasonText }}</p>

    <p v-if="error" class="cua-scene__error" data-testid="cua-scene-error">{{ error }}</p>

    <h4 class="cua-scene__subtitle">{{ tx.actionsTitle }}</h4>
    <ul v-if="actions.length" class="cua-scene__actions" data-testid="cua-scene-actions">
      <li
        v-for="(a, i) in actions.slice(-10)"
        :key="`${a.at}-${i}`"
        class="cua-scene__action"
        :class="{ 'is-blocked': !a.ok }"
        data-testid="cua-scene-action"
      >
        <span class="cua-scene__method">{{ a.method }}</span>
        <span v-if="a.x != null" class="cua-scene__coord">{{ a.x }}, {{ a.y }}</span>
        <span class="cua-scene__time">{{ new Date(a.at).toLocaleTimeString() }}</span>
        <span v-if="!a.ok" class="cua-scene__reason">{{ a.reason }}</span>
      </li>
    </ul>
    <p v-else class="cua-scene__empty">{{ tx.noActions }}</p>
    <p class="cua-scene__note">{{ tx.limitNote }}</p>
  </section>
</template>

<style scoped lang="scss">
.cua-scene { display: flex; flex-direction: column; gap: 6px; }
.cua-scene__head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 10.5px; }
.cua-scene__control { font-weight: 600; color: var(--text-primary); }
.cua-scene__toggle { display: inline-flex; align-items: center; gap: 3px; color: var(--text-muted); }
.cua-scene__btn {
  border: 1px solid var(--border-color); background: transparent; color: var(--text-primary);
  border-radius: 5px; padding: 2px 7px; font-size: 10.5px; cursor: pointer;
}
.cua-scene__btn:hover:not(:disabled) { border-color: var(--primary-color); color: var(--primary-color); }
.cua-scene__btn:disabled { opacity: 0.5; cursor: wait; }
.cua-scene__btn--control.is-human { border-color: var(--ia-stale, #e0a04c); color: var(--ia-stale, #e0a04c); }
.cua-scene__frame { position: relative; border: 1px solid var(--border-color); border-radius: 6px; overflow: hidden; background: var(--bg-secondary); }
.cua-scene__frame.is-hidden { opacity: 0; }
.cua-scene__frame img { display: block; width: 100%; height: auto; }
.cua-scene__overlay { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
.cua-scene__meta {
  position: absolute; right: 4px; bottom: 4px; padding: 1px 5px; border-radius: 4px;
  background: rgba(0, 0, 0, 0.55); color: white; font-size: 9.5px;
}
.cua-scene__empty { margin: 0; font-size: 11px; color: var(--text-muted); line-height: 1.5; }
.cua-scene__error { margin: 0; font-size: 11px; color: var(--ia-fail, #e06c75); }
.cua-scene__subtitle { margin: 4px 0 0; font-size: 11px; color: var(--text-primary); }
.cua-scene__actions { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; max-height: 96px; overflow: auto; }
.cua-scene__action { display: flex; gap: 6px; align-items: baseline; font-size: 10px; color: var(--text-muted); }
.cua-scene__action.is-blocked { color: var(--ia-fail, #e06c75); }
.cua-scene__method { font-family: ui-monospace, monospace; color: var(--text-primary); }
.cua-scene__coord { font-family: ui-monospace, monospace; }
.cua-scene__note { margin: 0; font-size: 9.5px; color: var(--text-muted); line-height: 1.4; }
</style>
