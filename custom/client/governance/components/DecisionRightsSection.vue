<!-- overlay/custom/client/governance/components/DecisionRightsSection.vue -->
<!-- 判断权地图（2026-12-19 吸收 L054）：只读；自取数 /api/harness/decision-rights，
     按执法顺序分节展示「判断对象 / 谁来做 / 判定 / 边界 / 超出怎样上报 / 责任人」。
     总闸关闭、来源读取失败、尚未配置都如实显示，不把「有规则」显示成「在执法」。 -->
<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { governanceMessages } from '@/custom/governance/i18n'
import {
  fetchDecisionRights,
  type DecisionDeciderDto,
  type DecisionRightsDto,
  type DecisionRightsSectionDto,
  type HarnessReadModelLocale,
} from '@/custom/governance/api/harness'

type Text = Record<string, string>

const i18nCtx = useI18n()
const isZh = computed(() => String((i18nCtx as { locale?: { value?: string } })?.locale?.value ?? 'zh').startsWith('zh'))
const L = computed<Text>(() => (isZh.value ? governanceMessages.zh.governance.harness : governanceMessages.en.governance.harness))
/** 取数带界面语言：行内文字（判断对象、边界、上报方式、节说明）由服务端按语言生成。 */
const locale = (): HarnessReadModelLocale => (isZh.value ? 'zh' : 'en')

const data = ref<DecisionRightsDto | null>(null)
const error = ref('')
const busy = ref(false)

async function refresh(): Promise<void> {
  busy.value = true
  error.value = ''
  try {
    data.value = await fetchDecisionRights(locale())
  } catch (e) {
    data.value = null
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    busy.value = false
  }
}

const report = computed(() => data.value?.report ?? null)

/** 节标题走词条；表里没有的节按编号原样显示。 */
const SECTION_TITLE_KEY: Record<string, string> = {
  master: 'decisionRightsSectionMaster',
  managed: 'decisionRightsSectionManaged',
  'hard-boundaries': 'decisionRightsSectionHardBoundaries',
  identity: 'decisionRightsSectionIdentity',
  network: 'decisionRightsSectionNetwork',
  budget: 'decisionRightsSectionBudget',
  'tool-policy': 'decisionRightsSectionToolPolicy',
  proactivity: 'decisionRightsSectionProactivity',
  'autonomy-ladder': 'decisionRightsSectionAutonomyLadder',
  'permission-modes': 'decisionRightsSectionPermissionModes',
  'approval-bridge': 'decisionRightsSectionApprovalBridge',
  'responsibility-cards': 'decisionRightsSectionResponsibilityCards',
}
/** 判定词走词条；服务端自己给的整句（如协作等级）原样显示。 */
const WORD_KEY: Record<string, string> = {
  deny: 'decisionRightsWordDeny',
  ask: 'decisionRightsWordAsk',
  allow: 'decisionRightsWordAllow',
  pass: 'decisionRightsWordPass',
  on: 'decisionRightsWordOn',
  off: 'decisionRightsWordOff',
  block: 'decisionRightsWordBlock',
  'no-config': 'decisionRightsWordNoConfig',
  allowlist: 'decisionRightsWordAllowlist',
  'deny-others': 'decisionRightsWordDenyOthers',
  require_approval: 'decisionRightsWordRequireApproval',
  insight: 'decisionRightsWordInsight',
  assist: 'decisionRightsWordAssist',
  auto: 'decisionRightsWordAuto',
}

function titleOf(s: DecisionRightsSectionDto): string {
  const key = SECTION_TITLE_KEY[s.id]
  return (key && L.value[key]) || s.id
}
function wordOf(decision: string): string {
  const key = WORD_KEY[decision]
  return (key && L.value[key]) || decision
}
function deciderOf(decider: DecisionDeciderDto): string {
  if (decider === 'human') return L.value.decisionRightsDeciderHuman
  if (decider === 'agent') return L.value.decisionRightsDeciderAgent
  return L.value.decisionRightsDeciderPolicy
}
function statusOf(s: DecisionRightsSectionDto): { kind: 'ok' | 'unset' | 'failed'; text: string } {
  if (!s.available) {
    if (s.problem) return { kind: 'failed', text: L.value.decisionRightsFailed }
    // 状态字只写「未配置」，原因写在下面一行；长句进胶囊会和下一行重复一遍。
    return { kind: 'unset', text: L.value.decisionRightsUnset }
  }
  return { kind: 'ok', text: L.value.decisionRightsRows.replace('{n}', String(s.rows.length)) }
}
const fill = (v?: string): string => (v && v.trim() ? v : '—')

onMounted(() => void refresh())
// 界面语言切换后重新取数：行内文字由服务端按语言生成，不重取就是中英混排。
watch(isZh, () => void refresh())
</script>

<template>
  <div class="dr" data-testid="harness-decision-rights">
    <div class="dr__bar">
      <h3 class="dr__title">{{ L.decisionRightsTitle }}</h3>
      <button type="button" class="dr__refresh" data-testid="harness-dr-refresh" :disabled="busy" @click="refresh()">
        {{ busy ? L.loading : L.refresh }}
      </button>
    </div>
    <p class="dr__sub">{{ L.decisionRightsSub }}</p>
    <div v-if="error" class="dr__error" data-testid="harness-dr-error">{{ L.loadFailed }}：{{ error }}</div>

    <template v-if="report">
      <div v-if="!report.available" class="dr__missing" data-testid="harness-dr-unavailable">{{ L.decisionRightsUnavailable }}</div>
      <div v-else-if="!report.enforceOn" class="dr__warn" data-testid="harness-dr-enforce-off">{{ L.decisionRightsEnforceOff }}</div>
      <div v-for="s in report.sections" :key="s.id" class="dr__section" data-testid="harness-dr-section" :data-section-id="s.id">
        <div class="dr__head">
          <span v-if="s.order !== null" class="dr__order">{{ s.order }}</span>
          <span class="dr__name">{{ titleOf(s) }}</span>
          <span class="dr__status" :class="`dr__status--${statusOf(s).kind}`" data-testid="harness-dr-status">{{ statusOf(s).text }}</span>
        </div>
        <p v-if="!s.available && s.problem" class="dr__problem" data-testid="harness-dr-problem">{{ s.problem }}</p>
        <p v-else-if="!s.available && s.note" class="dr__note" data-testid="harness-dr-note">{{ s.note }}</p>
        <div v-if="s.available" class="dr__scroll">
          <table class="dr__table">
            <thead>
              <tr>
                <th>{{ L.decisionRightsSubject }}</th>
                <th>{{ L.decisionRightsDecider }}</th>
                <th>{{ L.decisionRightsDecision }}</th>
                <th>{{ L.decisionRightsBoundary }}</th>
                <th>{{ L.decisionRightsEscalation }}</th>
                <th>{{ L.decisionRightsOwner }}</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="r in s.rows"
                :key="r.id"
                class="dr__row"
                :class="{ 'dr__row--inactive': r.active === false }"
                data-testid="harness-dr-row"
                :data-row-id="r.id"
              >
                <td class="dr__subject">{{ r.subject }}</td>
                <td><span class="dr__decider" :class="`dr__decider--${r.decider}`">{{ deciderOf(r.decider) }}</span></td>
                <td class="dr__word">
                  {{ wordOf(r.decision) }}
                  <span v-if="r.active === false" class="dr__inactive" data-testid="harness-dr-inactive">{{ L.decisionRightsInactive }}</span>
                </td>
                <td>{{ fill(r.boundary) }}</td>
                <td>{{ fill(r.escalation) }}</td>
                <td>{{ fill(r.owner) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="s.available" class="dr__source">{{ s.source }}</p>
      </div>
    </template>
  </div>
</template>

<style scoped>
.dr { padding: 14px 16px; border: 1px solid var(--border-color); border-radius: 10px; background: var(--bg-primary); }
.dr__bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.dr__title { margin: 0; font-size: 15px; }
.dr__sub { margin: 6px 0 12px; color: var(--text-muted); font-size: 12px; }
.dr__refresh { border: 1px solid var(--border-color); background: transparent; color: var(--text-primary); border-radius: 6px; padding: 4px 10px; cursor: pointer; font-size: 12px; }
.dr__refresh:disabled { opacity: 0.6; cursor: default; }
.dr__error { color: var(--danger); font-size: 12px; margin: 8px 0; }
.dr__missing { color: var(--warning); background: rgba(var(--warning-rgb), 0.2); border-radius: 6px; padding: 8px 10px; font-size: 12px; }
.dr__warn { color: var(--warning); background: rgba(var(--warning-rgb), 0.2); border-radius: 6px; padding: 8px 10px; font-size: 12px; margin-bottom: 8px; }
.dr__section { border-top: 1px solid var(--border-color); padding: 8px 0; }
.dr__head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 12px; }
.dr__order { min-width: 20px; height: 20px; border-radius: 50%; background: var(--bg-tertiary); color: var(--text-muted); font-size: 11px; display: inline-flex; align-items: center; justify-content: center; }
.dr__name { font-weight: 600; }
.dr__status { border-radius: 999px; padding: 1px 8px; font-size: 11px; background: var(--bg-tertiary); color: var(--text-muted); }
.dr__status--ok { background: rgba(var(--success-rgb), 0.2); color: var(--success); }
.dr__status--failed { background: rgba(var(--error-rgb), 0.2); color: var(--danger); }
.dr__problem { margin: 6px 0 0; color: var(--danger); font-size: 12px; }
.dr__note { margin: 6px 0 0; color: var(--text-muted); font-size: 12px; }
.dr__scroll { overflow-x: auto; }
.dr__table { width: 100%; border-collapse: collapse; font-size: 12px; margin-top: 6px; }
.dr__table th { text-align: left; font-weight: 500; color: var(--text-muted); padding: 4px 8px 4px 0; white-space: nowrap; }
.dr__table td { padding: 4px 8px 4px 0; vertical-align: top; min-width: 120px; }
.dr__table td:first-child { min-width: 160px; }
.dr__subject { font-weight: 600; }
.dr__row--inactive .dr__subject,
.dr__row--inactive td { color: var(--text-muted); }
.dr__decider { white-space: nowrap; border-radius: 999px; padding: 1px 8px; background: var(--bg-tertiary); }
.dr__decider--human { background: rgba(var(--warning-rgb), 0.2); color: var(--warning); }
.dr__decider--agent { background: rgba(var(--success-rgb), 0.2); color: var(--success); }
.dr__word { white-space: nowrap; }
.dr__inactive { margin-left: 6px; font-size: 11px; color: var(--text-muted); border: 1px dashed var(--border-color); border-radius: 4px; padding: 0 4px; }
.dr__source { margin: 6px 0 0; color: var(--text-muted); font-size: 11px; }
</style>
