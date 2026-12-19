<!-- overlay/custom/client/governance/components/AiRepoHealthSection.vue -->
<!-- 代码库 AI 健康度（2026-12-19 吸收 L055）：只读读数；自取数 /api/harness/knowledge-facts/ai-health。
     总分对照 80 分基线，五条维度条的长度就是分数；总分或维度分为 null 时不画条、不写成 0。 -->
<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { governanceMessages } from '@/custom/governance/i18n'
import { fetchAiRepoHealth, type AiHealthDimensionIdDto, type AiRepoHealthReportDto } from '@/custom/governance/api/harness'
import { knowledgeLabels } from '@/custom/governance/knowledge-labels'

const i18nCtx = useI18n()
const locale = computed(() => String((i18nCtx as { locale?: { value?: string } })?.locale?.value ?? 'zh'))
const L = computed(() => (locale.value.startsWith('zh') ? governanceMessages.zh.governance.harness : governanceMessages.en.governance.harness))
const LABELS = computed(() => knowledgeLabels(locale.value))

const report = ref<AiRepoHealthReportDto | null>(null)
const error = ref('')
const busy = ref(false)

async function refresh(): Promise<void> {
  busy.value = true
  error.value = ''
  try {
    const res = await fetchAiRepoHealth()
    report.value = res.report?.available ? res.report : null
    if (!res.report?.available) error.value = res.report?.problems.join('；') || L.value.knowledgeFactsUnavailable
  } catch (e) {
    report.value = null
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    busy.value = false
  }
}

const scoreText = computed(() => (report.value?.score !== null && report.value?.score !== undefined ? report.value.score.toFixed(1) : ''))
const dimLabel = (id: AiHealthDimensionIdDto): string => LABELS.value.dimension[id] ?? id
const dimText = (d: AiRepoHealthReportDto['dimensions'][number]): string => (d.score === null
  ? L.value.aiRepoHealthNoFiles
  : `${d.score} ${L.value.aiRepoHealthPassRatio.replace('{passed}', String(d.passedFiles)).replace('{counted}', String(d.countedFiles))}`)
const filesText = (path: string, lines: number): string => `${path} · ${lines}`
const untestedText = (u: { untested: number; sources: number }): string => L.value.aiRepoHealthUntestedCell.replace('{untested}', String(u.untested)).replace('{sources}', String(u.sources))

onMounted(() => void refresh())
</script>

<template>
  <div class="arh" data-testid="harness-ai-repo-health">
    <div class="arh__bar">
      <h3 class="arh__title">{{ L.aiRepoHealthTitle }}</h3>
      <button type="button" class="arh__refresh" :disabled="busy" @click="refresh()">{{ busy ? L.loading : L.refresh }}</button>
    </div>
    <p class="arh__sub">{{ L.aiRepoHealthSub }}</p>
    <div v-if="error" class="arh__error" data-testid="harness-ai-health-error">{{ L.loadFailed }}：{{ error }}</div>

    <template v-if="report">
      <div class="arh__grid">
        <div class="arh__scorebox">
          <template v-if="report.score !== null">
            <strong class="arh__score" data-testid="harness-ai-health-score">{{ scoreText }}</strong>
            <span class="arh__chip" :class="report.passed ? 'arh__chip--ok' : 'arh__chip--stale'" data-testid="harness-ai-health-verdict">
              {{ report.passed ? L.aiRepoHealthPassed : L.aiRepoHealthFailed }}
            </span>
          </template>
          <strong v-else class="arh__score arh__score--empty">{{ L.aiRepoHealthNoScore }}</strong>
          <span class="arh__meta">{{ L.aiRepoHealthBaseline.replace('{n}', String(report.baseline)) }}</span>
        </div>

        <ul class="arh__dims">
          <li v-for="d in report.dimensions" :key="d.id" class="arh__dim" data-testid="harness-ai-health-dimension" :data-dimension="d.id">
            <span class="arh__dim-name">{{ dimLabel(d.id) }}</span>
            <div v-if="d.score !== null" class="arh__track">
              <div class="arh__fill" :class="{ 'arh__fill--low': d.score < 60 }" :style="{ width: `${d.score}%` }"></div>
              <i class="arh__baseline" :style="{ left: `${report.baseline}%` }"></i>
            </div>
            <span class="arh__meta">{{ dimText(d) }}</span>
          </li>
        </ul>

        <dl class="arh__lists">
          <div class="arh__list">
            <dt class="arh__section">{{ L.aiRepoHealthAnchorValidity }}</dt>
            <dd class="arh__meta">{{ report.anchorValidity.score !== null ? `${report.anchorValidity.score} / 100 · ${report.anchorValidity.note}` : report.anchorValidity.note }}</dd>
          </div>
          <div class="arh__list" data-testid="harness-ai-health-dirs">
            <dt class="arh__section">{{ L.aiRepoHealthDirs }}</dt>
            <dd v-for="d in report.directories.slice(0, 8)" :key="d.path" class="arh__row">
              <span class="arh__path">{{ d.path }}</span>
              <span class="arh__meta">{{ d.score !== null ? d.score : '—' }} · {{ L.aiRepoHealthFiles }} {{ d.files }}<template v-if="d.weakest"> · {{ dimLabel(d.weakest as AiHealthDimensionIdDto) }}</template></span>
            </dd>
            <dd v-if="report.directories.length === 0" class="arh__meta">{{ L.aiRepoHealthNoFiles }}</dd>
          </div>
          <div class="arh__list">
            <dt class="arh__section">{{ L.aiRepoHealthLargest }}</dt>
            <dd v-for="f in report.weakest.largestFiles.slice(0, 5)" :key="f.path" class="arh__row"><span class="arh__path">{{ filesText(f.path, f.lines) }}</span></dd>
          </div>
          <div class="arh__list">
            <dt class="arh__section">{{ L.aiRepoHealthNoSymbol }}</dt>
            <dd v-for="f in report.weakest.noSymbolFiles.slice(0, 5)" :key="f.path" class="arh__row"><span class="arh__path">{{ filesText(f.path, f.lines) }}</span></dd>
          </div>
          <div class="arh__list">
            <dt class="arh__section">{{ L.aiRepoHealthUntested }}</dt>
            <dd v-for="u in report.weakest.untestedByDir.slice(0, 5)" :key="u.path" class="arh__row">
              <span class="arh__path">{{ u.path }}</span>
              <span class="arh__meta">{{ untestedText(u) }}</span>
            </dd>
          </div>
        </dl>
      </div>
      <p v-for="(p, i) in report.problems.slice(0, 3)" :key="`${i}-${p}`" class="arh__warn">{{ p }}</p>
      <details class="arh__caveats">
        <summary>{{ L.aiRepoHealthCaveats }}</summary>
        <ul>
          <li v-for="(c, i) in report.caveats" :key="`${i}-${c}`">{{ c }}</li>
        </ul>
      </details>
    </template>
  </div>
</template>

<style scoped>
.arh { padding: 14px 16px; border: 1px solid var(--border-color); border-radius: 10px; background: var(--bg-primary); }
.arh__bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.arh__title { margin: 0; font-size: 15px; }
.arh__sub { margin: 6px 0 12px; color: var(--text-muted); font-size: 12px; }
.arh__refresh { border: 1px solid var(--border-color); background: transparent; border-radius: 6px; padding: 4px 10px; cursor: pointer; }
.arh__error { color: var(--danger); font-size: 12px; margin: 8px 0; }
.arh__grid { display: grid; grid-template-columns: 120px 1fr; gap: 12px 16px; align-items: start; }
.arh__scorebox { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 8px 4px; }
.arh__score { font-size: 36px; font-weight: 700; line-height: 1; }
.arh__score--empty { font-size: 13px; font-weight: 500; color: var(--text-muted); text-align: center; }
.arh__chip { border-radius: 999px; padding: 1px 8px; font-size: 11px; background: var(--bg-tertiary); }
.arh__chip--ok { background: rgba(var(--success-rgb), 0.2); color: var(--success); }
.arh__chip--stale { background: rgba(var(--error-rgb), 0.2); color: var(--danger); }
.arh__meta { color: var(--text-muted); font-size: 11px; }
.arh__dims { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.arh__dim { display: grid; grid-template-columns: 72px 1fr auto; align-items: center; gap: 8px; font-size: 12px; }
.arh__track { position: relative; height: 10px; border-radius: 999px; background: var(--bg-tertiary); overflow: visible; }
.arh__fill { height: 100%; border-radius: 999px; background: var(--success); }
.arh__fill--low { background: var(--warning); }
.arh__baseline { position: absolute; top: -3px; width: 2px; height: 16px; background: var(--text-muted); }
.arh__lists { grid-column: 1 / -1; margin: 4px 0 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 10px 16px; }
.arh__list { min-width: 0; }
.arh__section { font-size: 12px; font-weight: 600; margin-bottom: 4px; }
.arh__row { display: flex; justify-content: space-between; gap: 8px; margin: 0; padding: 2px 0; font-size: 11px; }
.arh__path { font-family: var(--font-mono, ui-monospace, monospace); color: var(--text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.arh__warn { margin: 8px 0 0; color: var(--warning); font-size: 11px; }
.arh__caveats { margin-top: 8px; font-size: 11px; color: var(--text-muted); }
.arh__caveats summary { cursor: pointer; }
.arh__caveats ul { margin: 4px 0 0; padding-left: 16px; }
</style>
