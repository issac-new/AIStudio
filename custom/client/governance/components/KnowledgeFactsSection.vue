<!-- overlay/custom/client/governance/components/KnowledgeFactsSection.vue -->
<!-- 代码知识事实层与知识中间层（2026-12-18 吸收 L053）：只读读数；自取数
     /api/harness/knowledge-facts，点击骨架节点按预算展开一级；失败/不可用如实显示。 -->
<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { governanceMessages } from '@/custom/governance/i18n'
import {
  expandKnowledgeFacts,
  fetchKnowledgeFacts,
  type KnowledgeExpandViewDto,
  type KnowledgeFactsReportDto,
} from '@/custom/governance/api/harness'

const i18nCtx = useI18n()
const L = computed(() => {
  const loc = String((i18nCtx as { locale?: { value?: string } })?.locale?.value ?? 'zh')
  return loc.startsWith('zh') ? governanceMessages.zh.governance.harness : governanceMessages.en.governance.harness
})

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
  try {
    data.value = await fetchKnowledgeFacts()
  } catch (e) {
    data.value = null
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    busy.value = false
  }
}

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
      </template>
    </template>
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
</style>
