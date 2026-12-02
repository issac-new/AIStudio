<!-- overlay/custom/client/governance/components/DomainReadinessSection.vue -->
<!-- 域上下文就绪度（2026-12-02 吸收 L032 批二）：domain-registry.yaml 三轴指针可达性。
     只读读数：入口 / 知识 / 技能；描述文字记未验证，不评内容质量。自取数 /api/harness/domain-readiness。 -->
<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { governanceMessages } from '@/custom/governance/i18n'
import {
  fetchDomainReadiness,
  type DomainAxisDto,
  type DomainAxisKeyDto,
  type DomainAxisStatusDto,
  type DomainReadinessReportDto,
} from '@/custom/governance/api/harness'

const i18nCtx = useI18n()
const L = computed(() => {
  const loc = String((i18nCtx as { locale?: { value?: string } })?.locale?.value ?? 'zh')
  return loc.startsWith('zh') ? governanceMessages.zh.governance.harness : governanceMessages.en.governance.harness
})

const data = ref<DomainReadinessReportDto | null>(null)
const error = ref('')
const busy = ref(false)

async function refresh(): Promise<void> {
  busy.value = true
  error.value = ''
  try {
    data.value = await fetchDomainReadiness()
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    busy.value = false
  }
}

function axisLabel(key: DomainAxisKeyDto): string {
  if (key === 'entry') return L.value.domainAxisEntry
  if (key === 'knowledge') return L.value.domainAxisKnowledge
  return L.value.domainAxisSkill
}

function statusLabel(status: DomainAxisStatusDto): string {
  if (status === 'ready') return L.value.domainStatusReady
  if (status === 'partial') return L.value.domainStatusPartial
  if (status === 'missing') return L.value.domainStatusMissing
  return L.value.domainStatusUnverified
}

const report = computed(() => data.value?.report ?? null)
const visibleGaps = (gaps: string[]): string[] => gaps.slice(0, 3)
const hiddenGapCount = (gaps: string[]): number => Math.max(0, gaps.length - 3)
/** 证据首行截断到 80 字：完整注记留在 API 回包里，表格只放一眼能扫的指针。 */
function shortEvidence(axis: DomainAxisDto): string {
  const text = axis.evidence[0] ?? ''
  return text.length > 80 ? text.slice(0, 80) + '…' : text
}

onMounted(() => void refresh())
</script>

<template>
  <div class="dr" data-testid="harness-domain-readiness">
    <div class="dr__bar">
      <h3 class="dr__title">{{ L.domainReadinessTitle }}</h3>
      <button type="button" class="dr__refresh" data-testid="harness-domain-refresh" :disabled="busy" @click="refresh()">
        {{ busy ? L.loading : L.refresh }}
      </button>
    </div>
    <p class="dr__sub">{{ L.domainReadinessSub }}</p>
    <div v-if="error" class="dr__error" data-testid="harness-domain-error">{{ L.loadFailed }}：{{ error }}</div>

    <template v-if="report">
      <div v-if="!report.available" class="dr__missing" data-testid="harness-domain-unavailable">
        {{ L.domainSourceMissing }}：{{ report.problems.join('；') || report.source }}
      </div>
      <template v-else>
        <div class="dr__summary" data-testid="harness-domain-summary">
          <span class="dr__count">{{ report.summary.total }}</span>
          <span>{{ L.domainUnit }}</span>
          <span class="dr__chip dr__chip--ready">{{ L.domainStatusReady }} {{ report.summary.ready }}</span>
          <span class="dr__chip dr__chip--partial">{{ L.domainStatusPartial }} {{ report.summary.partial }}</span>
          <span class="dr__chip dr__chip--missing">{{ L.domainStatusMissing }} {{ report.summary.missing }}</span>
          <span class="dr__chip dr__chip--unverified">{{ L.domainStatusUnverified }} {{ report.summary.unverified }}</span>
        </div>
        <table class="dr__table">
          <thead>
            <tr>
              <th>{{ L.domainColumn }}</th>
              <th v-for="axis in (['entry', 'knowledge', 'skill'] as const)" :key="axis">{{ axisLabel(axis) }}</th>
              <th>{{ L.domainGaps }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="domain in report.domains" :key="domain.domain" :data-testid="`harness-domain-row-${domain.domain}`">
              <td>
                <strong>{{ domain.domain }}</strong>
                <div class="dr__meta">{{ domain.board || '—' }} · {{ domain.owner || '—' }}</div>
              </td>
              <td v-for="axis in domain.axes" :key="axis.key">
                <span class="dr__badge" :class="`dr__badge--${axis.status}`">{{ statusLabel(axis.status) }}</span>
                <div class="dr__meta">{{ shortEvidence(axis) }}</div>
              </td>
              <td>
                <div v-if="domain.gaps.length === 0" class="dr__ok">{{ L.domainNoGaps }}</div>
                <ul v-else class="dr__gaps">
                  <li v-for="gap in visibleGaps(domain.gaps)" :key="gap">{{ gap }}</li>
                  <li v-if="hiddenGapCount(domain.gaps) > 0" class="dr__more">+{{ hiddenGapCount(domain.gaps) }}</li>
                </ul>
              </td>
            </tr>
          </tbody>
        </table>
      </template>
    </template>
  </div>
</template>

<style scoped>
.dr { padding: 14px 16px; border: 1px solid var(--border-color); border-radius: 10px; background: var(--bg-primary); }
.dr__bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.dr__title { margin: 0; font-size: 15px; }
.dr__sub { margin: 6px 0 12px; color: var(--text-muted); font-size: 12px; }
.dr__refresh { border: 1px solid var(--border-color); background: transparent; border-radius: 6px; padding: 4px 10px; cursor: pointer; }
.dr__error { color: var(--danger); font-size: 12px; margin-bottom: 8px; }
.dr__missing { color: var(--warning); background: rgba(var(--warning-rgb), 0.2); border-radius: 6px; padding: 8px 10px; font-size: 12px; }
.dr__summary { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 12px; margin-bottom: 10px; }
.dr__count { font-size: 18px; font-weight: 600; }
.dr__chip { border-radius: 999px; padding: 1px 8px; background: var(--bg-tertiary); }
.dr__chip--ready { background: rgba(var(--success-rgb), 0.2); color: var(--success); }
.dr__chip--partial { background: rgba(var(--warning-rgb), 0.2); color: var(--warning); }
.dr__chip--missing { background: rgba(var(--error-rgb), 0.2); color: var(--danger); }
.dr__chip--unverified { background: rgba(var(--accent-info-rgb), 0.2); color: var(--info); }
.dr__table { width: 100%; border-collapse: collapse; font-size: 12px; }
.dr__table th, .dr__table td { text-align: left; padding: 8px 6px; border-top: 1px solid var(--border-color); vertical-align: top; }
.dr__meta { color: var(--text-muted); font-size: 11px; margin-top: 2px; }
.dr__badge { border-radius: 4px; padding: 1px 6px; font-size: 11px; background: var(--bg-tertiary); }
.dr__badge--ready { background: rgba(var(--success-rgb), 0.2); color: var(--success); }
.dr__badge--partial { background: rgba(var(--warning-rgb), 0.2); color: var(--warning); }
.dr__badge--missing { background: rgba(var(--error-rgb), 0.2); color: var(--danger); }
.dr__badge--unverified { background: rgba(var(--accent-info-rgb), 0.2); color: var(--info); }
.dr__gaps { margin: 0; padding-left: 16px; }
.dr__more { color: var(--text-muted); list-style: none; margin-left: -12px; }
.dr__ok { color: var(--success); }
</style>
