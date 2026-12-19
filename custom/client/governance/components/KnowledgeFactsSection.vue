<!-- overlay/custom/client/governance/components/KnowledgeFactsSection.vue -->
<!-- 代码知识事实层与知识中间层（2026-12-18 吸收 L053）：只读读数；自取数
     /api/harness/knowledge-facts，点击骨架节点按预算展开一级；失败/不可用如实显示。
     2026-12-19 吸收 L055 加两块：决策焦点寻址（给一段话沿树找最小可执行知识，`-词` 排除）
     与知识校准（轨迹信号聚合到知识节点后的新鲜度与处置建议）。校准取数失败只影响它自己那块。 -->
<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { governanceMessages } from '@/custom/governance/i18n'
import {
  addressKnowledgeFacts,
  expandKnowledgeFacts,
  fetchKnowledgeCalibration,
  fetchKnowledgeFacts,
  type AddressResultDto,
  type KnowledgeCalibrationReportDto,
  type KnowledgeExpandViewDto,
  type KnowledgeFactsReportDto,
} from '@/custom/governance/api/harness'
import { knowledgeLabels } from '@/custom/governance/knowledge-labels'

const i18nCtx = useI18n()
const locale = computed(() => String((i18nCtx as { locale?: { value?: string } })?.locale?.value ?? 'zh'))
const L = computed(() => (locale.value.startsWith('zh') ? governanceMessages.zh.governance.harness : governanceMessages.en.governance.harness))
const LABELS = computed(() => knowledgeLabels(locale.value))

const data = ref<KnowledgeFactsReportDto | null>(null)
const error = ref('')
const busy = ref(false)
const expandedId = ref('')
const expandBusy = ref('')
const expandError = ref('')
const views = ref<Record<string, KnowledgeExpandViewDto>>({})
let expandSeq = 0

async function refresh(): Promise<void> {
  busy.value = true
  error.value = ''
  expandError.value = ''
  expandedId.value = ''
  views.value = {}
  expandSeq += 1
  void loadCalibration()
  try {
    data.value = await fetchKnowledgeFacts()
  } catch (e) {
    data.value = null
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    busy.value = false
  }
}

// ---- 知识校准（L055）：与事实层读数并行取数，失败只在本块显示 ----
const calibration = ref<KnowledgeCalibrationReportDto | null>(null)
const calibError = ref('')

let calibSeq = 0
async function loadCalibration(): Promise<void> {
  const seq = ++calibSeq
  calibError.value = ''
  try {
    const res = await fetchKnowledgeCalibration()
    if (seq !== calibSeq) return
    calibration.value = res.report?.available ? res.report : null
    if (!res.report?.available) calibError.value = res.report?.notes.join('；') || L.value.knowledgeFactsUnavailable
  } catch (e) {
    if (seq !== calibSeq) return
    calibration.value = null
    calibError.value = L.value.knowledgeCalibrationLoadFailed.replace('{error}', e instanceof Error ? e.message : String(e))
  }
}

/** 信号实际覆盖的起止日：界面标的是窗口天数，门禁记录只读最近一批时实际覆盖会短得多。 */
const calibrationCoverageText = computed(() => {
  const cov = calibration.value?.signals.coverage
  if (!calibration.value?.signals.available || !cov?.from || !cov.to) return ''
  return L.value.knowledgeCalibrationCoverage.replace('{from}', cov.from.slice(0, 10)).replace('{to}', cov.to.slice(0, 10))
})
/** 专家骨架来源说明（服务端给了才显示）。 */
const skeletonSourceText = computed(() => {
  const src = report.value?.skeletonSource
  if (!src) return ''
  if (src.kind === 'default') {
    const contributing = src.sources.filter((x) => x.nodes > 0)
    return L.value.knowledgeSkeletonSourceDefault
      .replace('{files}', String(contributing.length))
      .replace('{nodes}', String(contributing.reduce((acc, x) => acc + x.nodes, 0)))
  }
  return src.kind === 'env' ? L.value.knowledgeSkeletonSourceEnv : L.value.knowledgeSkeletonSourceNone
})

const calibrationSignalsText = computed(() => {
  const c = calibration.value
  if (!c) return ''
  if (!c.signals.available) return c.signals.note || L.value.knowledgeFactsUnavailable
  return L.value.knowledgeCalibrationSignals
    .replace('{n}', String(c.windowDays ?? 30))
    .replace('{total}', String(c.signals.total))
    .replace('{read}', String(c.signals.byKind.read))
    .replace('{edit}', String(c.signals.byKind.edit))
    .replace('{deny}', String(c.signals.byKind.deny))
})
const freshnessLabel = (key: string): string => LABELS.value.freshness[key] ?? key
const suggestionLabel = (suggestion: string): string => (suggestion === 'reextract' ? L.value.knowledgeCalibrationReextract : L.value.knowledgeCalibrationReview)

// ---- 决策焦点寻址（L055）：回车或点按钮沿树找命中；只认最后一次请求 ----
const addressQuery = ref('')
const addressResult = ref<AddressResultDto | null>(null)
const addressBusy = ref(false)
const addressError = ref('')
let addressSeq = 0

async function submitAddress(): Promise<void> {
  const q = addressQuery.value.trim()
  addressError.value = ''
  if (!q) {
    addressError.value = L.value.knowledgeAddressQueryEmpty
    return
  }
  const seq = ++addressSeq
  addressBusy.value = true
  try {
    const res = await addressKnowledgeFacts({ q, budget: 2000 })
    if (seq !== addressSeq) return
    if (!res.available || !res.result) {
      addressResult.value = null
      addressError.value = res.report?.problems.join('；') || L.value.knowledgeFactsUnavailable
      return
    }
    addressResult.value = res.result
  } catch (e) {
    if (seq !== addressSeq) return
    addressResult.value = null
    addressError.value = L.value.knowledgeAddressLoadFailed.replace('{error}', e instanceof Error ? e.message : String(e))
  } finally {
    if (seq === addressSeq) addressBusy.value = false
  }
}

const addressCountText = computed(() => L.value.knowledgeAddressHitCount.replace('{n}', String(addressResult.value?.hits.length ?? 0)))
const addressUnmatchedText = computed(() => (addressResult.value && addressResult.value.unmatched.length > 0
  ? L.value.knowledgeAddressUnmatched.replace('{tokens}', addressResult.value.unmatched.join('、'))
  : ''))
const addressExcludedText = computed(() => (addressResult.value?.excluded ?? []).map((e) => `${e.title}（${e.reason}）`).join('、'))

async function toggle(nodeId: string): Promise<void> {
  expandError.value = ''
  if (expandedId.value === nodeId) {
    expandedId.value = ''
    return
  }
  if (views.value[nodeId]) {
    expandedId.value = nodeId
    return
  }
  const seq = ++expandSeq
  expandBusy.value = nodeId
  try {
    const res = await expandKnowledgeFacts({ node: nodeId, depth: 1, budget: 2000, detail: true })
    if (seq !== expandSeq) return
    if (!res.available || !res.view) {
      expandError.value = res.report?.problems.join('；') || L.value.knowledgeFactsUnavailable
      return
    }
    views.value = { ...views.value, [nodeId]: res.view }
    expandedId.value = nodeId
  } catch (e) {
    if (seq !== expandSeq) return
    expandError.value = e instanceof Error ? e.message : String(e)
  } finally {
    if (seq === expandSeq) expandBusy.value = ''
  }
}

const report = computed(() => data.value?.report ?? null)
const activeView = computed(() => (expandedId.value ? views.value[expandedId.value] ?? null : null))
/** 截断类问题置顶显示，避免被多条跳过/读取问题挤出视线；其余最多 3 条并显示剩余数。 */
const visibleProblems = computed(() => {
  const list = report.value?.problems ?? []
  return [...list].sort((a, b) => Number(b.includes('截断')) - Number(a.includes('截断'))).slice(0, 3)
})
const hiddenProblemCount = computed(() => Math.max(0, (report.value?.problems.length ?? 0) - visibleProblems.value.length))

onMounted(() => void refresh())
</script>

<template>
  <div class="kf" data-testid="harness-knowledge-facts">
    <div class="kf__bar">
      <h3 class="kf__title">{{ L.knowledgeFactsTitle }}</h3>
      <button type="button" class="kf__refresh" data-testid="harness-kf-refresh" :disabled="busy" @click="refresh()">
        {{ busy ? L.loading : L.refresh }}
      </button>
    </div>
    <p class="kf__sub">{{ L.knowledgeFactsSub }}</p>
    <div v-if="error" class="kf__error" data-testid="harness-kf-error">{{ L.loadFailed }}：{{ error }}</div>

    <template v-if="report">
      <div v-if="!report.available" class="kf__missing" data-testid="harness-kf-unavailable">
        {{ L.knowledgeFactsUnavailable }}：{{ report.problems.join('；') || report.scope }}
      </div>
      <template v-else>
        <div class="kf__summary" data-testid="harness-kf-summary">
          <span class="kf__chip">{{ L.knowledgeFactsScope }} {{ report.scope || '.' }}</span>
          <span class="kf__stat">{{ L.knowledgeFactsFiles }} <strong>{{ report.stats.scannedFiles }}</strong></span>
          <span class="kf__stat">{{ L.knowledgeFactsSymbols }} <strong>{{ report.stats.symbols }}</strong></span>
          <span class="kf__stat">{{ L.knowledgeFactsImports }} <strong>{{ report.stats.internalImports }}</strong></span>
          <span class="kf__stat">{{ L.knowledgeFactsEnvRefs }} <strong>{{ report.stats.envRefs }}</strong></span>
          <span class="kf__chip kf__chip--ok">{{ L.knowledgeFactsVerified }} {{ report.verification.verified }}</span>
          <span v-if="report.flags" class="kf__chip" data-testid="harness-kf-flags">{{ L.knowledgeFactsFlags }} <strong>{{ report.stats.flagKeys ?? 0 }}</strong></span>
          <span class="kf__chip kf__chip--stale">{{ L.knowledgeFactsStale }} {{ report.verification.stale }}</span>
          <span class="kf__chip">{{ L.knowledgeFactsUnverifiable }} {{ report.verification.unverifiable }}</span>
        </div>
        <ul v-if="visibleProblems.length > 0" class="kf__problems" data-testid="harness-kf-problems">
          <li v-for="p in visibleProblems" :key="p">{{ p }}</li>
          <li v-if="hiddenProblemCount > 0" data-testid="harness-kf-problems-more">
            {{ L.knowledgeFactsMoreProblems.replace('{n}', String(hiddenProblemCount)) }}
          </li>
        </ul>
        <div class="kf__section">{{ L.knowledgeFactsSkeleton }}</div>
        <p v-if="skeletonSourceText" class="kf__meta" data-testid="harness-kf-skeleton-source">{{ skeletonSourceText }}</p>
        <p v-for="(p, i) in (report.skeletonSource?.problems ?? []).slice(0, 3)" :key="`${i}-${p}`" class="kf__note">{{ p }}</p>
        <div v-if="report.skeleton.length === 0" class="kf__empty" data-testid="harness-kf-empty">{{ L.knowledgeFactsNoSkeleton }}</div>
        <ul v-else class="kf__nodes" data-testid="harness-kf-skeleton">
          <li v-for="node in report.skeleton" :key="node.id" class="kf__node" data-testid="harness-kf-node" :data-node-id="node.id">
            <div class="kf__row">
              <span class="kf__name">{{ node.title }}</span>
              <span class="kf__meta">{{ node.summary }}</span>
              <button
                type="button"
                class="kf__toggle"
                data-testid="harness-kf-toggle"
                :disabled="expandBusy === node.id"
                @click="toggle(node.id)"
              >
                {{ expandedId === node.id ? L.knowledgeFactsCollapse : L.knowledgeFactsExpand }}
              </button>
            </div>
            <div v-if="expandedId === node.id && activeView" class="kf__expanded" data-testid="harness-kf-expanded">
              <p v-if="activeView.nodes[0]?.detail" class="kf__detail" data-testid="harness-kf-detail">{{ activeView.nodes[0].detail }}</p>
              <ul class="kf__children" data-testid="harness-kf-children">
                <li v-for="child in activeView.nodes.slice(1)" :key="child.id" class="kf__child">
                  <span class="kf__name">{{ child.title }}</span>
                  <span class="kf__meta">{{ child.summary }}</span>
                </li>
              </ul>
              <p v-if="activeView.truncated" class="kf__note" data-testid="harness-kf-budget">{{ L.knowledgeFactsBudgetNote }}</p>
            </div>
          </li>
        </ul>
        <div v-if="expandError" class="kf__error" data-testid="harness-kf-expand-error">{{ expandError }}</div>

        <div class="kf__section">{{ L.knowledgeAddressTitle }}</div>
        <form class="kf__address" data-testid="harness-kf-address" @submit.prevent="submitAddress()">
          <input v-model="addressQuery" class="kf__input" data-testid="harness-kf-address-input" :placeholder="L.knowledgeAddressPlaceholder" />
          <button type="submit" class="kf__refresh" data-testid="harness-kf-address-submit" :disabled="addressBusy">{{ L.knowledgeAddressSubmit }}</button>
        </form>
        <div v-if="addressError" class="kf__error" data-testid="harness-kf-address-error">{{ addressError }}</div>
        <div v-if="addressResult" class="kf__address-result" data-testid="harness-kf-address-result">
          <p class="kf__meta" data-testid="harness-kf-address-count">{{ addressCountText }}<template v-if="addressUnmatchedText"> · {{ addressUnmatchedText }}</template></p>
          <p v-if="addressResult.excluded.length > 0" class="kf__meta" data-testid="harness-kf-address-excluded">{{ L.knowledgeAddressExcluded }}{{ addressExcludedText }}</p>
          <p v-if="addressResult.truncated" class="kf__note">{{ L.knowledgeAddressBudgetNote }}</p>
          <ul class="kf__nodes">
            <li v-for="hit in addressResult.hits" :key="hit.nodeId" class="kf__node" data-testid="harness-kf-address-hit">
              <div class="kf__row">
                <span class="kf__name">{{ hit.title }}</span>
                <span class="kf__meta">{{ hit.pathTitles.join(' › ') }}</span>
              </div>
              <div class="kf__row">
                <span v-for="m in hit.matched" :key="m" class="kf__chip">{{ m }}</span>
              </div>
              <p v-if="hit.view?.nodes[0]?.detail" class="kf__detail">{{ hit.view.nodes[0].detail }}</p>
            </li>
          </ul>
          <!-- 无命中时提示语只在空态里出一次；有命中时其余注记（截断、排除项上限）逐条列出 -->
          <p v-if="addressResult.hits.length === 0" class="kf__empty" data-testid="harness-kf-address-empty">{{ addressResult.notes.join('；') }}</p>
          <template v-else>
            <p v-for="(n, i) in addressResult.notes" :key="`${i}-${n}`" class="kf__note">{{ n }}</p>
          </template>
        </div>
      </template>
    </template>

    <div class="kf__section">{{ L.knowledgeCalibrationTitle }}</div>
    <div class="kf__calib" data-testid="harness-kf-calibration">
      <p v-if="calibError" class="kf__error" data-testid="harness-kf-calibration-error">{{ calibError }}</p>
      <template v-else-if="calibration">
        <p class="kf__meta" data-testid="harness-kf-calibration-signals">{{ calibrationSignalsText }}<template v-if="calibrationCoverageText"> · {{ calibrationCoverageText }}</template></p>
        <ul v-if="calibration.notes.length > 0" class="kf__problems" data-testid="harness-kf-calibration-notes">
          <li v-for="(n, i) in calibration.notes.slice(0, 4)" :key="`${i}-${n}`">{{ n }}</li>
        </ul>
        <div class="kf__summary">
          <span class="kf__chip kf__chip--ok">{{ freshnessLabel('fresh') }} {{ calibration.summary.fresh }}</span>
          <span class="kf__chip kf__chip--stale">{{ freshnessLabel('stale') }} {{ calibration.summary.stale }}</span>
          <span class="kf__chip kf__chip--stale">{{ freshnessLabel('drifted') }} {{ calibration.summary.drifted }}</span>
          <span class="kf__chip kf__chip--stale">{{ freshnessLabel('consulted-then-changed') }} {{ calibration.summary.consultedThenChanged }}</span>
          <span class="kf__chip">{{ freshnessLabel('unknown') }} {{ calibration.summary.unknown }}</span>
        </div>
        <div class="kf__section">{{ L.knowledgeCalibrationAttention }}</div>
        <ul v-if="calibration.attention.length > 0" class="kf__nodes" data-testid="harness-kf-calibration-attention">
          <li v-for="row in calibration.attention.slice(0, 8)" :key="row.nodeId" class="kf__node">
            <div class="kf__row">
              <span class="kf__name">{{ row.title }}</span>
              <span class="kf__meta">{{ row.pathTitles.join(' › ') }}</span>
              <span class="kf__chip" :class="row.suggestion === 'reextract' ? 'kf__chip--stale' : 'kf__chip--warn'">{{ suggestionLabel(row.suggestion) }}</span>
            </div>
            <p v-if="row.reasons[0]" class="kf__detail">{{ row.reasons[0] }}</p>
          </li>
          <li v-if="calibration.attention.length > 8" class="kf__meta" data-testid="harness-kf-calibration-more">{{ L.knowledgeCalibrationMore.replace('{n}', String(calibration.attention.length - 8)) }}</li>
        </ul>
        <p v-else class="kf__empty" data-testid="harness-kf-calibration-empty">{{ L.knowledgeCalibrationEmpty }}</p>
        <template v-if="calibration.skeletonCandidates.length > 0">
          <div class="kf__section">{{ L.knowledgeCalibrationCandidates }}</div>
          <ul class="kf__nodes" data-testid="harness-kf-calibration-candidates">
            <li v-for="c in calibration.skeletonCandidates.slice(0, 3)" :key="c.nodeId" class="kf__node">
              <div class="kf__row">
                <span class="kf__name">{{ c.pathTitles.join(' › ') }}</span>
                <span class="kf__meta">{{ c.reason }}</span>
              </div>
            </li>
          </ul>
        </template>
      </template>
    </div>
  </div>
</template>

<style scoped>
.kf { padding: 14px 16px; border: 1px solid var(--border-color); border-radius: 10px; background: var(--bg-primary); }
.kf__bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.kf__title { margin: 0; font-size: 15px; }
.kf__sub { margin: 6px 0 12px; color: var(--text-muted); font-size: 12px; }
.kf__refresh { border: 1px solid var(--border-color); background: transparent; border-radius: 6px; padding: 4px 10px; cursor: pointer; }
.kf__error { color: var(--danger); font-size: 12px; margin: 8px 0; }
.kf__missing { color: var(--warning); background: rgba(var(--warning-rgb), 0.2); border-radius: 6px; padding: 8px 10px; font-size: 12px; }
.kf__summary { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 12px; margin-bottom: 10px; }
.kf__stat strong { font-weight: 600; }
.kf__chip { border-radius: 999px; padding: 1px 8px; background: var(--bg-tertiary); }
.kf__chip--ok { background: rgba(var(--success-rgb), 0.2); color: var(--success); }
.kf__chip--stale { background: rgba(var(--error-rgb), 0.2); color: var(--danger); }
.kf__problems { margin: 0 0 8px; padding-left: 16px; color: var(--warning); font-size: 12px; }
.kf__section { font-size: 12px; font-weight: 600; margin: 8px 0 4px; }
.kf__empty { color: var(--text-muted); font-size: 12px; }
.kf__nodes { list-style: none; margin: 0; padding: 0; }
.kf__node { border-top: 1px solid var(--border-color); padding: 8px 0; font-size: 12px; }
.kf__row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.kf__name { font-weight: 600; }
.kf__meta { color: var(--text-muted); font-size: 11px; }
.kf__toggle { margin-left: auto; border: 1px solid var(--border-color); background: transparent; border-radius: 6px; padding: 2px 8px; cursor: pointer; font-size: 11px; }
.kf__expanded { margin-top: 8px; padding: 8px 10px; border-radius: 6px; background: var(--bg-tertiary); }
.kf__detail { margin: 0 0 6px; color: var(--text-muted); font-size: 11px; }
.kf__children { list-style: none; margin: 0; padding: 0; }
.kf__child { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; padding: 2px 0; }
.kf__note { margin: 6px 0 0; color: var(--warning); font-size: 11px; }
.kf__address { display: flex; gap: 8px; margin: 4px 0 8px; }
.kf__input { flex: 1; min-width: 0; border: 1px solid var(--border-color); border-radius: 6px; padding: 5px 10px; background: transparent; color: inherit; font-size: 12px; }
.kf__address-result { padding: 4px 0 0; }
.kf__chip--warn { background: rgba(var(--warning-rgb), 0.2); color: var(--warning); }
</style>
