<!-- overlay/custom/client/governance/components/RuleMatrixSection.vue -->
<!-- 规则矩阵与运行事实（2026-12-19 吸收 L055）：只读读数。上半是四类规则声明源读成的规则行
     （管什么、谁执行、触发条件、处置与退役、来源 文件:行），可按类别筛选；下半是最近运行留下的
     结构化记录（六个来源的事件数与运行期关系边）。两个请求各自独立失败，互不拖累。 -->
<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { governanceMessages } from '@/custom/governance/i18n'
import {
  fetchRuleMatrix,
  fetchRuntimeFacts,
  type RuleKindDto,
  type RuleMatrixReportDto,
  type RuntimeFactsReportDto,
} from '@/custom/governance/api/harness'
import { knowledgeLabels } from '@/custom/governance/knowledge-labels'

const i18nCtx = useI18n()
const locale = computed(() => String((i18nCtx as { locale?: { value?: string } })?.locale?.value ?? 'zh'))
const L = computed(() => (locale.value.startsWith('zh') ? governanceMessages.zh.governance.harness : governanceMessages.en.governance.harness))
const LABELS = computed(() => knowledgeLabels(locale.value))

const RULE_KINDS: readonly RuleKindDto[] = ['gate', 'sunset', 'regression-axis', 'feature-flag']
const ROWS_SHOWN = 30
const EDGES_SHOWN = 12

const rules = ref<RuleMatrixReportDto | null>(null)
const rulesError = ref('')
const rulesBusy = ref(false)
const kind = ref<RuleKindDto | ''>('')
let rulesSeq = 0

async function loadRules(): Promise<void> {
  const seq = ++rulesSeq
  rulesBusy.value = true
  rulesError.value = ''
  try {
    const res = await fetchRuleMatrix(kind.value ? { kind: kind.value } : {})
    if (seq !== rulesSeq) return
    rules.value = res.report?.available ? res.report : null
    if (!res.report?.available) rulesError.value = res.report?.problems.join('；') || L.value.ruleMatrixUnavailable
  } catch (e) {
    if (seq !== rulesSeq) return
    rules.value = null
    rulesError.value = L.value.ruleMatrixLoadFailed.replace('{error}', e instanceof Error ? e.message : String(e))
  } finally {
    if (seq === rulesSeq) rulesBusy.value = false
  }
}

const runtime = ref<RuntimeFactsReportDto | null>(null)
const runtimeError = ref('')
let runtimeSeq = 0

async function loadRuntime(): Promise<void> {
  const seq = ++runtimeSeq
  runtimeError.value = ''
  try {
    const res = await fetchRuntimeFacts()
    if (seq !== runtimeSeq) return
    runtime.value = res.report?.available ? res.report : null
    if (!res.report?.available) runtimeError.value = res.report?.problems.join('；') || L.value.runtimeFactsUnavailable
  } catch (e) {
    if (seq !== runtimeSeq) return
    runtime.value = null
    runtimeError.value = L.value.runtimeFactsLoadFailed.replace('{error}', e instanceof Error ? e.message : String(e))
  }
}

async function refresh(): Promise<void> {
  await Promise.all([loadRules(), loadRuntime()])
}

function toggleKind(k: RuleKindDto): void {
  kind.value = kind.value === k ? '' : k
  void loadRules()
}

const kindCount = (k: RuleKindDto): number => rules.value?.stats.byKind[k] ?? 0
const kindLabel = (k: RuleKindDto): string => LABELS.value.ruleKind[k] ?? k
const sourceLabel = (id: string): string => LABELS.value.source[id] ?? id
const edgeLabel = (k: string): string => LABELS.value.edge[k] ?? k
const hiddenRows = computed(() => Math.max(0, (rules.value?.stats.total ?? 0) - (rules.value?.rows.length ?? 0)))
/** 时间按 UTC 原样显示并标明，不做时区换算。 */
const whenText = (at: string | null): string => (at ? `${at.slice(0, 16).replace('T', ' ')} UTC` : '—')
const edgesTotal = computed(() => runtime.value?.stats.edgesTotal ?? runtime.value?.stats.edges ?? 0)

onMounted(() => void refresh())
</script>

<template>
  <div class="rm" data-testid="harness-rule-matrix">
    <div class="rm__bar">
      <h3 class="rm__title">{{ L.ruleMatrixTitle }}</h3>
      <button type="button" class="rm__refresh" :disabled="rulesBusy" @click="refresh()">{{ rulesBusy ? L.loading : L.refresh }}</button>
    </div>
    <p class="rm__sub">{{ L.ruleMatrixSub }}</p>

    <div class="rm__section">{{ L.ruleMatrixRules }}</div>
    <div v-if="rulesError" class="rm__error" data-testid="harness-rule-matrix-error">{{ rulesError }}</div>
    <template v-else-if="rules">
      <div class="rm__kinds">
        <button
          v-for="k in RULE_KINDS"
          :key="k"
          type="button"
          class="rm__chip"
          :class="{ 'rm__chip--on': kind === k }"
          data-testid="harness-rule-matrix-kind"
          :data-kind="k"
          @click="toggleKind(k)"
        >
          {{ kindLabel(k) }} <strong>{{ kindCount(k) }}</strong>
        </button>
      </div>
      <!-- 一条规则纵向排布：卡宽有限，六列并排会把来源路径挤成碎片；路径独占一行才读得出文件在哪 -->
      <ul v-if="rules.rows.length > 0" class="rm__rules">
        <li v-for="row in rules.rows.slice(0, ROWS_SHOWN)" :key="`${row.kind}:${row.id}`" class="rm__rule" data-testid="harness-rule-matrix-row">
          <div class="rm__rule-head">
            <span class="rm__name">{{ row.title }}</span>
            <span class="rm__tag">{{ row.enforcedBy }}</span>
          </div>
          <div v-if="row.summary" class="rm__line rm__text">{{ row.summary }}</div>
          <div class="rm__line rm__terms">
            <span>{{ L.ruleMatrixColTrigger }}：{{ row.trigger || row.retireWhen || '—' }}</span>
            <span>{{ L.ruleMatrixColAction }}：{{ row.action || '—' }}<template v-if="row.reviewBy"> · {{ row.reviewBy }}</template></span>
          </div>
          <div class="rm__line rm__path" data-testid="harness-rule-matrix-source">{{ L.ruleMatrixColSource }}：{{ row.source.path }}:{{ row.source.line }}</div>
        </li>
      </ul>
      <p v-else class="rm__empty" data-testid="harness-rule-matrix-empty">{{ L.ruleMatrixEmpty }}</p>
      <p v-if="hiddenRows > 0" class="rm__meta" data-testid="harness-rule-matrix-more">{{ L.ruleMatrixTruncated.replace('{n}', String(hiddenRows)) }}</p>
    </template>

    <div class="rm__section" data-testid="harness-runtime-facts">{{ L.runtimeFactsTitle }}<template v-if="runtime"> · {{ L.runtimeFactsWindow.replace('{n}', String(runtime.windowDays)) }}</template></div>
    <div v-if="runtimeError" class="rm__error" data-testid="harness-runtime-facts-error">{{ runtimeError }}</div>
    <template v-else-if="runtime">
      <table class="rm__table rm__table--sources">
        <thead>
          <tr>
            <th>{{ L.runtimeFactsSources }}</th>
            <th>{{ L.runtimeFactsEvents }}</th>
            <th>{{ L.runtimeFactsFiles }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="s in runtime.sources" :key="s.id" data-testid="harness-runtime-source">
            <td class="rm__name">{{ sourceLabel(s.id) }}</td>
            <td class="rm__text">{{ s.events }}<template v-if="s.truncated"> · {{ L.runtimeFactsTruncated }}</template></td>
            <td class="rm__text">{{ s.files }}</td>
          </tr>
        </tbody>
      </table>
      <p v-for="p in runtime.sources.filter((s) => s.problem).map((s) => s.problem as string)" :key="p" class="rm__meta">{{ p }}</p>
      <template v-if="runtime.edges.length > 0">
        <div class="rm__section">{{ L.runtimeFactsEdges }}</div>
        <p class="rm__meta">{{ L.runtimeFactsEdgeCount.replace('{n}', String(edgesTotal)) }}</p>
        <ul class="rm__edges">
          <li v-for="e in runtime.edges.slice(0, EDGES_SHOWN)" :key="`${e.kind}|${e.from}|${e.to}`" class="rm__edge" data-testid="harness-runtime-edge">
            <span class="rm__edge-text">{{ e.from }} → {{ e.to }}</span>
            <span class="rm__meta">{{ edgeLabel(e.kind) }} × {{ e.count }} · {{ whenText(e.lastAt) }}</span>
          </li>
        </ul>
      </template>
    </template>
  </div>
</template>

<style scoped>
.rm { padding: 14px 16px; border: 1px solid var(--border-color); border-radius: 10px; background: var(--bg-primary); }
.rm__bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.rm__title { margin: 0; font-size: 15px; }
.rm__sub { margin: 6px 0 12px; color: var(--text-muted); font-size: 12px; }
.rm__refresh { border: 1px solid var(--border-color); background: transparent; border-radius: 6px; padding: 4px 10px; cursor: pointer; }
.rm__section { font-size: 12px; font-weight: 600; margin: 10px 0 6px; }
.rm__error { color: var(--danger); font-size: 12px; margin: 8px 0; }
.rm__kinds { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 8px; }
.rm__chip { border: 1px solid var(--border-color); background: transparent; border-radius: 999px; padding: 2px 10px; cursor: pointer; font-size: 12px; }
.rm__chip--on { background: var(--bg-tertiary); border-color: var(--text-muted); }
.rm__table { width: 100%; border-collapse: collapse; font-size: 12px; table-layout: fixed; }
.rm__table th { text-align: left; color: var(--text-muted); font-weight: 500; padding: 4px 6px; border-bottom: 1px solid var(--border-color); }
.rm__table td { padding: 4px 6px; border-bottom: 1px solid var(--border-color); vertical-align: top; overflow-wrap: anywhere; }
.rm__table--sources { width: auto; min-width: 50%; }
.rm__rules { list-style: none; margin: 0; padding: 0; }
.rm__rule { padding: 7px 0; border-bottom: 1px solid var(--border-color); }
.rm__rule-head { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; }
.rm__name { font-weight: 600; overflow-wrap: anywhere; }
.rm__tag { flex: none; border: 1px solid var(--border-color); border-radius: 999px; padding: 0 8px; color: var(--text-muted); font-size: 11px; }
.rm__line { margin-top: 3px; overflow-wrap: anywhere; }
.rm__terms { display: flex; flex-wrap: wrap; gap: 2px 16px; }
.rm__text { color: var(--text-muted); }
.rm__path { font-family: var(--font-mono, ui-monospace, monospace); color: var(--text-muted); font-size: 11px; }
.rm__meta { margin: 4px 0 0; color: var(--text-muted); font-size: 11px; }
.rm__empty { color: var(--text-muted); font-size: 12px; margin: 6px 0; }
.rm__edges { list-style: none; margin: 0; padding: 0; }
.rm__edge { display: flex; justify-content: space-between; gap: 8px; padding: 2px 0; font-size: 12px; }
.rm__edge-text { font-family: var(--font-mono, ui-monospace, monospace); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
