<!-- overlay/custom/client/bpa/components/BpaAdmissionPanel.vue -->
<!-- 场景准入面板（2026-11-28 B2）：逐节点四条排除规则三态 + 人签署「可进入试点/暂缓」。
     只披露不评分：没有打分、没有加权、没有排序；「需补条件」由缺口推导不签署；
     署名是登录身份（服务端取，界面不填签署人输入框）。 -->
<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { bpaApi, type AdmissionRuleVerdict, type BpaAdmissionNodeDto } from '@/custom/bpa/api'
import type { BpaMessages } from '@/custom/bpa/i18n'

/** 就绪登记草稿：与读取面行一一对应；整单保存（登记是快照替换语义）。 */
interface ReadinessDraft {
  asIs: string
  toBe: string
  classes: Record<string, { state: 'in_place' | 'dated' | 'missing'; date: string }>
  redirectFirst: '' | 'yes' | 'no'
  supplementary: Record<string, '' | 'yes' | 'no'>
}

const props = defineProps<{ L: BpaMessages; active?: boolean }>()

// 深链聚焦：/app/bpa?tab=admission&node=<nodeId>（无路由时按无焦点处理）
const route = useRoute() as ReturnType<typeof useRoute> | undefined
const focusNodeId = computed(() => {
  const raw = route?.query?.node
  const value = Array.isArray(raw) ? raw[0] : raw
  return typeof value === 'string' ? value : ''
})
const panelEl = ref<HTMLElement | null>(null)

const nodes = ref<BpaAdmissionNodeDto[]>([])
const peopleAvailable = ref(true)
// 来源可读性（批一 T5）：旧服务没有这两个字段时按可用处理（!== false）
const architectureAvailable = ref(true)
const storeAvailable = ref(true)
const architectureProblem = ref('')
const storeProblem = ref('')
const loading = ref(false)
const error = ref('')
const signingId = ref('')
const reason = ref('')
const signError = ref('')
const signOkId = ref('')
// —— 开建就绪（2026-12-08 批一 D1/D2）：草稿 + 保存态 ——
const readinessDrafts = ref<Record<string, ReadinessDraft>>({})
/** 有未保存编辑的节点：刷新保留草稿，不覆盖操作者的输入。 */
const readinessDirty = ref<Record<string, boolean>>({})
const savingReadinessId = ref('')
const readinessSavedId = ref('')
const readinessSaveError = ref('')

/** 只列三级流程（场景=单条流程）；其它层级的节点在架构清单编辑器里也能补字段。 */
const scenarios = computed(() => nodes.value.filter((n) => n.level === 3))

/** 刷新后把深链目标卡片滚到视口中央；JSDOM/无滚动能力的嵌板跳过。 */
async function focusCard(): Promise<void> {
  const id = focusNodeId.value
  if (!id || !panelEl.value) return
  await nextTick()
  const card = Array.from(panelEl.value.querySelectorAll<HTMLElement>('.node'))
    .find((el) => el.dataset.testid === `bpa-admission-node-${id}`)
  if (card && typeof card.scrollIntoView === 'function') card.scrollIntoView({ block: 'center' })
}

async function refresh(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    const r = await bpaApi.admission()
    nodes.value = r.nodes
    peopleAvailable.value = r.peopleAvailable
    architectureAvailable.value = r.architectureAvailable !== false
    storeAvailable.value = r.storeAvailable !== false
    architectureProblem.value = r.architectureProblem ?? ''
    storeProblem.value = r.storeProblem ?? ''
    syncReadinessDrafts()
  } catch (e) {
    error.value = `${props.L.admission.loadFailed}：${e instanceof Error ? e.message : String(e)}`
  } finally {
    loading.value = false
  }
  await focusCard()
}

function verdictClass(v: AdmissionRuleVerdict): string {
  return v === 'hit' ? 'is-hit' : v === 'undetermined' ? 'is-undetermined' : 'is-clear'
}

function ruleLabel(code: string): string {
  const map: Record<string, string> = {
    OWNER_MISSING: props.L.admission.ruleOwner,
    NO_BASELINE: props.L.admission.ruleBaseline,
    DATA_UNLAWFUL: props.L.admission.ruleData,
    MAJOR_UNREVIEWED: props.L.admission.ruleMajor,
  }
  return map[code] ?? code
}

function derivedLabel(d: string): string {
  return d === 'eligible' ? props.L.admission.derivedEligible : props.L.admission.derivedBlocked
}

function conclusionLabel(c: string): string {
  return c === 'pilot' ? props.L.admission.conclusionPilot : props.L.admission.conclusionDeferred
}

/** 签署状态徽标：旧服务缺字段时按「无法判定」展示，绝不冒充签署有效。 */
function signatureLabel(state: string | undefined): string {
  switch (state) {
    case 'valid': return props.L.admission.signatureValid
    case 'missing': return props.L.admission.signatureMissing
    case 'deferred': return props.L.admission.signatureDeferred
    case 'stale': return props.L.admission.signatureStale
    default: return props.L.admission.signatureUnknown
  }
}

/** 只有 valid 用绿色；stale/deferred 用警示色，missing/unknown 用弱化色。 */
function signatureClass(state: string | undefined): string {
  if (state === 'valid') return 'sig--valid'
  if (state === 'stale' || state === 'deferred') return 'sig--warn'
  return 'sig--muted'
}

/** 从读取面行构建登记草稿；未登记类默认「缺」、日期空串。 */
function buildReadinessDraft(n: BpaAdmissionNodeDto): ReadinessDraft {
  const classes: ReadinessDraft['classes'] = {}
  for (const c of n.readiness?.classes ?? []) classes[c.cls] = { state: c.state, date: c.date ?? '' }
  const supplementary: ReadinessDraft['supplementary'] = {}
  for (const s of n.readiness?.supplementary ?? []) supplementary[s.check] = ''
  return { asIs: n.asIs ?? '', toBe: n.toBe ?? '', classes, redirectFirst: '', supplementary }
}

/** 刷新后同步草稿：只补新节点；有未保存编辑的节点保留操作者输入。 */
function syncReadinessDrafts(): void {
  for (const n of scenarios.value) {
    if (!readinessDrafts.value[n.nodeId]) readinessDrafts.value[n.nodeId] = buildReadinessDraft(n)
  }
}

/** 就绪三态标签：dated 带日期值一并展示。 */
function readinessStateLabel(state: string, date?: string): string {
  if (state === 'in_place') return props.L.admission.stateInPlace
  if (state === 'dated') return date ? `${props.L.admission.stateDated}（${date}）` : props.L.admission.stateDated
  return props.L.admission.stateMissing
}

function yesNoLabel(v: string): string {
  return v === 'yes' ? props.L.admission.answerYes : v === 'no' ? props.L.admission.answerNo : props.L.admission.answerUnregistered
}

/** 保存就绪登记（问卷快照 + asIs/toBe 一并提交；服务端整体替换语义）。 */
async function saveReadiness(nodeId: string): Promise<void> {
  const d = readinessDrafts.value[nodeId]
  if (!d) return
  savingReadinessId.value = nodeId
  readinessSaveError.value = ''
  try {
    const readinessClasses: Record<string, { state: 'in_place' | 'dated' | 'missing'; date?: string }> = {}
    for (const [cls, entry] of Object.entries(d.classes)) {
      readinessClasses[cls] = entry.state === 'dated'
        ? { state: entry.state, date: entry.date.trim() }
        : { state: entry.state }
    }
    const supplementary: Record<string, 'yes' | 'no'> = {}
    for (const [code, v] of Object.entries(d.supplementary)) {
      if (v === 'yes' || v === 'no') supplementary[code] = v
    }
    await bpaApi.registerReadiness(nodeId, {
      asIs: d.asIs,
      toBe: d.toBe,
      readinessClasses,
      ...(d.redirectFirst ? { redirectFirst: d.redirectFirst } : {}),
      supplementary,
    })
    delete readinessDirty.value[nodeId]
    readinessSavedId.value = nodeId
    setTimeout(() => { readinessSavedId.value = '' }, 2000)
    await refresh()
  } catch (e) {
    readinessSaveError.value = `${props.L.admission.readinessSaveFailed}：${e instanceof Error ? e.message : String(e)}`
  } finally {
    savingReadinessId.value = ''
  }
}

async function sign(nodeId: string, conclusion: 'pilot' | 'deferred'): Promise<void> {
  signingId.value = nodeId
  signError.value = ''
  try {
    await bpaApi.signAdmission(nodeId, conclusion, reason.value.trim())
    signOkId.value = nodeId
    setTimeout(() => { signOkId.value = '' }, 2000)
    reason.value = ''
    await refresh()
  } catch (e) {
    signError.value = `${conclusionLabel(conclusion)}${props.L.admission.signFailedSuffix}：${e instanceof Error ? e.message : String(e)}`
  } finally {
    signingId.value = ''
  }
}

onMounted(() => void refresh())
// 页签激活时重拉：本面板在首次进 /app/bpa 时就挂载（v-show 切换不重挂），
// 架构在页外被 seed/编辑后不重拉会显示过期空列表（2026-11-28 走查实证）
watch(() => props.active, (now, prev) => {
  if (now && !prev) void refresh()
})
</script>

<template>
  <div ref="panelEl" class="bpa-admission" data-testid="bpa-admission-panel">
    <p class="muted hint">{{ L.admission.hint }}</p>
    <p v-if="!peopleAvailable" class="warn" data-testid="bpa-admission-people-missing">{{ L.admission.peopleMissing }}</p>
    <p v-if="!architectureAvailable" class="warn" data-testid="bpa-admission-architecture-unavailable">
      {{ L.admission.architectureUnavailable }}：{{ architectureProblem || L.admission.sourceUnavailable }}
    </p>
    <p v-if="!storeAvailable" class="warn" data-testid="bpa-admission-store-unavailable">
      {{ L.admission.storeUnavailable }}：{{ storeProblem || L.admission.sourceUnavailable }}
    </p>
    <div v-if="error" class="err">{{ error }}</div>

    <div
      v-for="n in scenarios"
      :key="n.nodeId"
      class="node"
      :class="{ 'node--eligible': n.derived === 'eligible', 'node--focused': n.nodeId === focusNodeId }"
      :data-testid="`bpa-admission-node-${n.nodeId}`"
    >
      <header class="node__head">
        <span class="mono">{{ n.nodeId }}</span>
        <strong>{{ n.nodeName }}</strong>
        <span class="derived" :class="n.derived === 'eligible' ? 'is-eligible' : 'is-blocked'" :data-testid="`bpa-admission-derived-${n.nodeId}`">
          {{ derivedLabel(n.derived) }}
        </span>
      </header>

      <ul class="rules">
        <li v-for="r in n.rules" :key="r.rule" class="rule" :class="verdictClass(r.verdict)" :data-testid="`bpa-admission-rule-${n.nodeId}-${r.rule}`">
          <span class="rule__name">{{ ruleLabel(r.rule) }}</span>
          <span class="rule__verdict">{{ r.verdict === 'hit' ? L.admission.verdictHit : r.verdict === 'undetermined' ? L.admission.verdictUndetermined : L.admission.verdictClear }}</span>
          <span class="rule__detail">{{ r.detail }}</span>
        </li>
      </ul>

      <ul v-if="n.pendingItems.length > 0" class="pending" :data-testid="`bpa-admission-pending-${n.nodeId}`">
        <li v-for="(item, i) in n.pendingItems" :key="i">{{ item }}</li>
      </ul>

      <!-- 开建就绪区（2026-12-08 批一 D1/D2）：五类三态 + 首问 Redirect + 五项补充检查 + asIs/toBe 编辑 -->
      <div class="readiness" :data-testid="`bpa-readiness-${n.nodeId}`">
        <div class="readiness__head">
          <span class="readiness__title">{{ L.admission.readinessTitle }}</span>
          <span
            v-if="n.readiness"
            class="readiness__state"
            :class="n.readiness.ready ? 'is-clear' : 'is-pending'"
            :data-testid="`bpa-readiness-state-${n.nodeId}`"
          >{{
            n.readiness.ready
              ? L.admission.readinessReady
              : `${L.admission.readinessPendingPrefix} ${n.readiness.pendingItems.length} ${L.admission.readinessPendingSuffix}`
          }}</span>
        </div>
        <p v-if="!n.readiness" class="muted small" :data-testid="`bpa-readiness-missing-${n.nodeId}`">{{ L.admission.readinessMissing }}</p>
        <template v-else>
          <ul class="readiness__classes">
            <li v-for="c in n.readiness.classes" :key="c.cls" :class="`is-${c.state}`" :data-testid="`bpa-readiness-class-${n.nodeId}-${c.cls}`">
              <span class="rc-name">{{ c.nameZh }}</span>
              <span class="rc-state">{{ readinessStateLabel(c.state, c.date) }}</span>
              <span class="rc-detail">{{ c.detail }}</span>
            </li>
            <li :class="`is-${n.readiness.redirectFirst.verdict}`" :data-testid="`bpa-readiness-redirect-${n.nodeId}`">
              <span class="rc-name">{{ L.admission.redirectLabel }}</span>
              <span class="rc-state">{{ n.readiness.redirectFirst.verdict === 'hit' ? L.admission.verdictHit : n.readiness.redirectFirst.verdict === 'undetermined' ? L.admission.verdictUndetermined : L.admission.verdictClear }}</span>
              <span class="rc-detail">{{ n.readiness.redirectFirst.detail }}</span>
            </li>
          </ul>
          <details class="readiness__edit" :data-testid="`bpa-readiness-edit-${n.nodeId}`">
            <summary>{{ L.admission.readinessEditToggle }}</summary>
            <div class="edit-body">
              <label class="field">
                <span>{{ L.admission.asIsLabel }}</span>
                <textarea v-model="readinessDrafts[n.nodeId]!.asIs" rows="2" :placeholder="L.admission.summaryPh" @input="readinessDirty[n.nodeId] = true"></textarea>
              </label>
              <label class="field">
                <span>{{ L.admission.toBeLabel }}</span>
                <textarea v-model="readinessDrafts[n.nodeId]!.toBe" rows="2" :placeholder="L.admission.toBePh" @input="readinessDirty[n.nodeId] = true"></textarea>
              </label>
              <div v-for="c in n.readiness.classes" :key="`edit-${c.cls}`" class="q-row">
                <span class="q-name" :title="c.detail">{{ c.nameZh }}</span>
                <select v-model="readinessDrafts[n.nodeId]!.classes[c.cls].state" @change="readinessDirty[n.nodeId] = true">
                  <option value="in_place">{{ L.admission.stateInPlace }}</option>
                  <option value="dated">{{ L.admission.stateDated }}</option>
                  <option value="missing">{{ L.admission.stateMissing }}</option>
                </select>
                <input
                  v-if="readinessDrafts[n.nodeId]!.classes[c.cls].state === 'dated'"
                  v-model="readinessDrafts[n.nodeId]!.classes[c.cls].date"
                  class="date"
                  :placeholder="L.admission.datePh"
                  @input="readinessDirty[n.nodeId] = true"
                />
              </div>
              <div class="q-row">
                <span class="q-name" :title="n.readiness.redirectFirst.questionZh">{{ L.admission.redirectLabel }}</span>
                <select v-model="readinessDrafts[n.nodeId]!.redirectFirst" @change="readinessDirty[n.nodeId] = true">
                  <option value="">{{ L.admission.answerUnregistered }}</option>
                  <option value="yes">{{ L.admission.answerYes }}</option>
                  <option value="no">{{ L.admission.answerNo }}</option>
                </select>
              </div>
              <p class="muted small">{{ L.admission.supplementaryTitle }}</p>
              <div v-for="s in n.readiness.supplementary" :key="`edit-${s.check}`" class="q-row">
                <span class="q-name" :title="`${s.questionZh}｜${s.detail}`">{{ s.nameZh }}</span>
                <select v-model="readinessDrafts[n.nodeId]!.supplementary[s.check]" @change="readinessDirty[n.nodeId] = true">
                  <option value="">{{ L.admission.answerUnregistered }}</option>
                  <option value="yes">{{ L.admission.answerYes }}</option>
                  <option value="no">{{ L.admission.answerNo }}</option>
                </select>
              </div>
              <div class="edit-actions">
                <button
                  type="button" class="ghost"
                  :disabled="savingReadinessId !== ''"
                  :data-testid="`bpa-readiness-save-${n.nodeId}`"
                  @click="saveReadiness(n.nodeId)"
                >{{ L.admission.saveReadiness }}</button>
                <span v-if="readinessSavedId === n.nodeId" class="ok">✓ {{ L.admission.readinessSaved }}</span>
              </div>
              <p v-if="readinessSaveError" class="err">{{ readinessSaveError }}</p>
            </div>
          </details>
        </template>
      </div>

      <div v-if="n.latest" class="latest" :data-testid="`bpa-admission-latest-${n.nodeId}`">
        <span class="latest__conclusion" :class="n.latest.conclusion === 'pilot' ? 'is-pilot' : 'is-deferred'">{{ conclusionLabel(n.latest.conclusion) }}</span>
        <span class="latest__state" :class="signatureClass(n.signatureState)" :data-testid="`bpa-admission-state-${n.nodeId}`">
          {{ signatureLabel(n.signatureState) }}
        </span>
        <span class="muted">{{ L.admission.signedBy }}：{{ n.latest.signedBy }} · {{ new Date(n.latest.signedAt).toLocaleString() }}</span>
        <span class="muted small">{{ n.latest.reason }}</span>
      </div>

      <div class="sign-bar">
        <input
          v-model="reason"
          class="reason"
          :placeholder="L.admission.reasonPh"
          :data-testid="`bpa-admission-reason-${n.nodeId}`"
        />
        <button
          type="button" class="primary"
          :disabled="signingId !== '' || reason.trim().length < 10"
          :data-testid="`bpa-admission-sign-pilot-${n.nodeId}`"
          @click="sign(n.nodeId, 'pilot')"
        >{{ L.admission.signPilot }}</button>
        <button
          type="button" class="ghost"
          :disabled="signingId !== '' || reason.trim().length < 10"
          :data-testid="`bpa-admission-sign-deferred-${n.nodeId}`"
          @click="sign(n.nodeId, 'deferred')"
        >{{ L.admission.signDeferred }}</button>
        <span v-if="signOkId === n.nodeId" class="ok">✓ {{ L.admission.signed }}</span>
      </div>
      <p v-if="signError" class="err">{{ signError }}</p>
    </div>

    <p v-if="scenarios.length === 0 && !loading && !error && architectureAvailable" class="muted">{{ L.admission.empty }}</p>
  </div>
</template>

<style scoped lang="scss">
.bpa-admission { display: flex; flex-direction: column; gap: 10px; }
.hint { margin: 0; }
.warn { margin: 0; color: var(--ia-stale); font-size: 12px; }
.node { border: 1px solid var(--border-color); border-radius: 10px; padding: 10px 12px; display: flex; flex-direction: column; gap: 8px;
  &--eligible { border-left: 3px solid var(--success); }
  &--focused { box-shadow: 0 0 0 2px var(--accent-primary); } }
.node__head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.derived { margin-left: auto; font-size: 11px; padding: 1px 8px; border-radius: 10px; border: 1px solid var(--border-color);
  &.is-eligible { color: var(--success); }
  &.is-blocked { color: var(--warning); } }
.rules { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 3px; }
.rule { display: flex; gap: 8px; font-size: 12px; align-items: baseline; flex-wrap: wrap;
  .rule__name { font-weight: 600; min-width: 88px; }
  .rule__verdict { padding: 0 6px; border-radius: 8px; border: 1px solid var(--border-color); font-size: 11px; }
  .rule__detail { opacity: 0.75; flex: 1; min-width: 200px; }
  &.is-hit .rule__verdict { color: var(--danger); }
  &.is-undetermined .rule__verdict { color: var(--ia-stale); }
  &.is-clear .rule__verdict { color: var(--success); } }
.pending { margin: 0; padding-left: 18px; font-size: 11.5px; color: var(--warning); }
.readiness { border-top: 1px dashed var(--border-color); padding-top: 6px; display: flex; flex-direction: column; gap: 5px;
  .readiness__head { display: flex; gap: 8px; align-items: baseline; flex-wrap: wrap; }
  .readiness__title { font-size: 11.5px; font-weight: 600; }
  .readiness__state { font-size: 11px; padding: 1px 8px; border-radius: 10px; border: 1px solid var(--border-color);
    &.is-clear { color: var(--success); }
    &.is-pending { color: var(--warning); } }
  .readiness__classes { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px;
    li { display: flex; gap: 8px; font-size: 11.5px; align-items: baseline; flex-wrap: wrap;
      .rc-name { font-weight: 600; min-width: 88px; }
      .rc-state { padding: 0 6px; border-radius: 8px; border: 1px solid var(--border-color); font-size: 10.5px; }
      .rc-detail { opacity: 0.7; flex: 1; min-width: 160px; }
      &.is-in_place .rc-state, &.is-clear .rc-state { color: var(--success); }
      &.is-dated .rc-state { color: var(--accent-primary); }
      &.is-missing .rc-state, &.is-hit .rc-state { color: var(--danger); }
      &.is-undetermined .rc-state { color: var(--ia-stale); } } }
  .readiness__edit summary { cursor: pointer; font-size: 11.5px; opacity: 0.8; }
  .edit-body { display: flex; flex-direction: column; gap: 6px; margin-top: 6px;
    .field { display: flex; flex-direction: column; gap: 3px; font-size: 11.5px;
      textarea { border: 1px solid var(--border-color); border-radius: 8px; padding: 6px 10px; font-size: 12px; background: var(--bg-primary); color: inherit; resize: vertical; } }
    .q-row { display: flex; gap: 8px; align-items: baseline; font-size: 11.5px; flex-wrap: wrap;
      .q-name { min-width: 88px; font-weight: 600; }
      select { border: 1px solid var(--border-color); border-radius: 8px; padding: 3px 6px; font-size: 11.5px; background: var(--bg-primary); color: inherit; }
      .date { border: 1px solid var(--border-color); border-radius: 8px; padding: 3px 8px; font-size: 11.5px; background: var(--bg-primary); color: inherit; } }
    .edit-actions { display: flex; gap: 8px; align-items: center; } } }
.latest { display: flex; gap: 10px; align-items: baseline; flex-wrap: wrap; border-top: 1px dashed var(--border-color); padding-top: 6px;
  .latest__conclusion { font-weight: 600; &.is-pilot { color: var(--success); } &.is-deferred { color: var(--warning); } }
  .latest__state { font-size: 11px; padding: 1px 8px; border-radius: 10px; border: 1px solid var(--border-color);
    &.sig--valid { color: var(--success); }
    &.sig--warn { color: var(--warning); }
    &.sig--muted { opacity: 0.7; } } }
.sign-bar { display: flex; gap: 8px; align-items: center; flex-wrap: wrap;
  .reason { flex: 1; min-width: 240px; border: 1px solid var(--border-color); border-radius: 8px; padding: 6px 10px; font-size: 12px; background: var(--bg-primary); color: inherit; } }
button.primary { background: var(--accent-primary); color: var(--text-on-accent); border: none; border-radius: 8px; padding: 6px 14px; cursor: pointer; font-size: 12px;
  &:disabled { opacity: 0.55; cursor: not-allowed; } }
button.ghost { background: transparent; border: 1px solid var(--border-color); border-radius: 8px; padding: 6px 14px; cursor: pointer; font-size: 12px;
  &:disabled { opacity: 0.55; cursor: not-allowed; } }
.err { color: var(--danger); font-size: 12px; margin: 0; }
.ok { color: var(--success); font-size: 12px; }
.muted { opacity: 0.65; font-size: 12px; }
.small { font-size: 11px; }
.mono { font-family: var(--font-mono); font-size: 12px; }
</style>
