<!-- overlay/custom/client/governance/components/ApprovalOversightSection.vue -->
<!-- 判断负载读数（2026-12-19 吸收 L054）：只读；自取数 /api/harness/approval-oversight，
     展示人审需求总量、风暴候选会话、待处理积压、人否决留理由的比例，以及按规则、按日、
     按工具、按会话的分布。「没有记录」与「读不到」分开显示：某个来源读不到时，由它算出的
     数字不显示成 0；都读到了但没有记录时，照实给出没有记录的提示。 -->
<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { governanceMessages } from '@/custom/governance/i18n'
import { fetchApprovalOversight, type ApprovalOversightDto, type HarnessReadModelLocale } from '@/custom/governance/api/harness'

type Text = Record<string, string>

const i18nCtx = useI18n()
const isZh = computed(() => String((i18nCtx as { locale?: { value?: string } })?.locale?.value ?? 'zh').startsWith('zh'))
const L = computed<Text>(() => (isZh.value ? governanceMessages.zh.governance.harness : governanceMessages.en.governance.harness))
// 模板里拼在词条外面的标点跟着界面语言走：中文全角，英文半角（括号前留一个空格）。
const P = computed(() => (isZh.value
  ? { open: '（', close: '）', comma: '，', colon: '：' }
  : { open: ' (', close: ')', comma: ', ', colon: ': ' }))
/** 取数带界面语言：行内文字（读数的局限、读取失败的说明）由服务端按语言生成。 */
const locale = (): HarnessReadModelLocale => (isZh.value ? 'zh' : 'en')

const data = ref<ApprovalOversightDto | null>(null)
const error = ref('')
const busy = ref(false)
const days = ref(7)
const WINDOWS = [7, 14]

async function refresh(): Promise<void> {
  busy.value = true
  error.value = ''
  try {
    data.value = await fetchApprovalOversight(days.value, locale())
  } catch (e) {
    data.value = null
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    busy.value = false
  }
}

async function pickWindow(next: number): Promise<void> {
  if (days.value === next) return
  days.value = next
  await refresh()
}

const report = computed(() => data.value?.report ?? null)
type SourceKey = 'decisions' | 'pending' | 'approvalLog'
/** 来源状态；服务端没带 sources 字段时按都读到算。 */
const sourceOf = (key: SourceKey): string => report.value?.sources?.[key] ?? 'ok'
const decisionsFailed = computed<boolean>(() => sourceOf('decisions') === 'failed')
const decisionsDegraded = computed<boolean>(() => sourceOf('decisions') === 'degraded')
const pendingFailed = computed<boolean>(() => sourceOf('pending') === 'failed')
const pendingDegraded = computed<boolean>(() => sourceOf('pending') === 'degraded')
const noteText = computed<string>(() => {
  // 审批历史读不到时不能说「窗口内没有人工否决」——那是在猜。
  if (sourceOf('approvalLog') === 'failed') return L.value.approvalOversightUnreadable
  const c = report.value?.noteCoverage
  if (!c || c.rate === null) return L.value.approvalOversightNoRejection
  return `${c.withNote} / ${c.humanRejections}${P.value.open}${Math.round(c.rate * 100)}%${P.value.close}`
})
const truncatedText = computed<string>(() =>
  L.value.approvalOversightTruncated
    .replace('{analyzed}', String(report.value?.decisions.analyzed ?? 0))
    .replace('{total}', String(report.value?.decisions.total ?? 0)),
)
const over24hText = computed<string>(() => L.value.approvalOversightOver24h.replace('{n}', String(report.value?.pending.over24h ?? 0)))
const withoutSessionText = computed<string>(() => L.value.approvalOversightWithoutSession.replace('{n}', String(report.value?.decisions.withoutSession ?? 0)))
// 恰好一条时英文的动词与代词要变单数（「1 more pending item has … its wait」），中文两句相同。
const noTimestampText = computed<string>(() => {
  const n = report.value?.pending.withoutTimestamp ?? 0
  return n === 1 ? L.value.approvalOversightNoTimestampOne : L.value.approvalOversightNoTimestamp.replace('{n}', String(n))
})
const problemList = computed<string[]>(() => Object.entries(report.value?.problems ?? {}).map(([k, v]) => `${k}${P.value.colon}${v}`))
/** 网络名单未配置时的浏览器放行条数（只告警不拦，P242）：大于 0 才提示，为 0 时判断权地图的网络节
 *  已经写明未配置；旧服务端不带这个字段，同样不出提示。 */
const unrestrictedBrowser = computed(() => report.value?.decisions.unrestrictedBrowser ?? 0)
// 恰好一次时英文用单数句，理由同上。
const unrestrictedText = computed<string>(() => (unrestrictedBrowser.value === 1
  ? L.value.approvalOversightUnrestrictedBrowserOne
  : L.value.approvalOversightUnrestrictedBrowser.replace('{n}', String(unrestrictedBrowser.value))))

/** 等待时长按量级换单位：不足一小时显示分钟，48 小时内显示小时（刚过一天时「25.0 小时」比「1 天」有信息量），
 *  更久显示天；未来时刻（时钟偏移）服务端已按 0 计。 */
function age(minutes: number): string {
  if (minutes < 60) return L.value.approvalOversightMinutes.replace('{n}', String(minutes))
  if (minutes < 48 * 60) return L.value.approvalOversightHours.replace('{n}', (minutes / 60).toFixed(1))
  return L.value.approvalOversightDays.replace('{n}', String(Math.round(minutes / (24 * 60))))
}
function stormText(s: { peak: { day: string; approvalDemand: number } }): string {
  return `${L.value.approvalOversightStorm} · ${s.peak.day} ${s.peak.approvalDemand}`
}

onMounted(() => void refresh())
// 界面语言切换后重新取数：读数的局限与读取失败的说明由服务端按语言生成，不重取就是中英混排。
watch(isZh, () => void refresh())
</script>

<template>
  <div class="ao" data-testid="harness-approval-oversight">
    <div class="ao__bar">
      <h3 class="ao__title">{{ L.approvalOversightTitle }}</h3>
      <div class="ao__actions">
        <button
          v-for="w in WINDOWS"
          :key="w"
          type="button"
          class="ao__window"
          :class="{ 'ao__window--on': days === w }"
          data-testid="harness-ao-window"
          :data-days="w"
          :disabled="busy"
          @click="pickWindow(w)"
        >
          {{ w === 7 ? L.approvalOversightWindow7 : L.approvalOversightWindow14 }}
        </button>
        <button type="button" class="ao__refresh" data-testid="harness-ao-refresh" :disabled="busy" @click="refresh()">
          {{ busy ? L.loading : L.refresh }}
        </button>
      </div>
    </div>
    <p class="ao__sub">{{ L.approvalOversightSub }}</p>
    <div v-if="error" class="ao__error" data-testid="harness-ao-error">{{ L.loadFailed }}{{ P.colon }}{{ error }}</div>

    <template v-if="report">
      <div v-if="!report.available" class="ao__missing" data-testid="harness-ao-unavailable">{{ L.approvalOversightUnavailable }}</div>
      <template v-else>
        <div class="ao__summary" data-testid="harness-ao-summary">
          <template v-if="decisionsFailed">
            <span class="ao__stat ao__unreadable" data-testid="harness-ao-decisions-failed">{{ L.approvalOversightDecisionsFailed }}</span>
          </template>
          <template v-else>
            <span class="ao__stat">{{ L.approvalOversightDemand }} <strong data-testid="harness-ao-demand">{{ report.decisions.approvalDemand }}</strong></span>
            <span class="ao__stat">{{ L.approvalOversightDecisions }} <strong data-testid="harness-ao-decisions">{{ report.decisions.analyzed }}</strong></span>
            <span class="ao__stat">{{ L.approvalOversightDeny }} <strong data-testid="harness-ao-deny">{{ report.decisions.deny }}</strong></span>
            <span class="ao__stat" :class="{ 'ao__stat--warn': report.storms > 0 }" data-testid="harness-ao-storm">
              {{ L.approvalOversightStorms }} <strong data-testid="harness-ao-storms">{{ report.storms }}</strong>
            </span>
            <em v-if="decisionsDegraded" class="ao__stat ao__unreadable" data-testid="harness-ao-decisions-degraded">{{ L.approvalOversightPartial }}</em>
          </template>
          <span class="ao__stat" data-testid="harness-ao-pending">
            <template v-if="pendingFailed">
              {{ L.approvalOversightPending }} <strong class="ao__unreadable" data-testid="harness-ao-pending-unreadable">{{ L.approvalOversightUnreadable }}</strong>
            </template>
            <template v-else>
              {{ L.approvalOversightPending }} <strong>{{ report.pending.total }}</strong>
              <em v-if="report.pending.oldestAgeMinutes !== null">{{ P.open }}{{ L.approvalOversightOldest }} {{ age(report.pending.oldestAgeMinutes) }}{{ P.close }}</em>
              <em v-if="report.pending.over24h > 0">{{ P.comma }}{{ over24hText }}</em>
              <em v-if="pendingDegraded" class="ao__unreadable" data-testid="harness-ao-pending-degraded">{{ P.open }}{{ L.approvalOversightPartial }}{{ P.close }}</em>
            </template>
          </span>
          <span class="ao__stat" data-testid="harness-ao-note">{{ L.approvalOversightNoteCoverage }} <strong>{{ noteText }}</strong></span>
        </div>
        <p v-if="report.pending.withoutTimestamp > 0" class="ao__note ao__note--top" data-testid="harness-ao-pending-no-time">{{ noTimestampText }}</p>

        <template v-if="!decisionsFailed">
          <p class="ao__hint">{{ L.approvalOversightThreshold.replace('{n}', String(report.threshold.stormPerSessionDay)) }}</p>

          <div v-if="!report.decisions.available" class="ao__missing" data-testid="harness-ao-nodata">{{ L.approvalOversightNoData }}</div>
          <div v-if="report.decisions.truncated" class="ao__warn" data-testid="harness-ao-truncated">{{ truncatedText }}</div>
          <div v-if="unrestrictedBrowser > 0" class="ao__warn" data-testid="harness-ao-unrestricted-browser">{{ unrestrictedText }}</div>
          <p v-if="report.decisions.withoutSession > 0" class="ao__note" data-testid="harness-ao-without-session">{{ withoutSessionText }}</p>

          <div class="ao__cols">
            <div class="ao__col">
              <div class="ao__section">{{ L.approvalOversightByRule }}</div>
              <ul v-if="report.byRule.length" class="ao__list" data-testid="harness-ao-rules">
                <li v-for="r in report.byRule" :key="r.rule" data-testid="harness-ao-rule">
                  <span class="ao__name">{{ r.rule }}</span>
                  <span v-if="r.approvalDemand" class="ao__chip ao__chip--ask">{{ L.approvalOversightApprovalClass }}</span>
                  <span class="ao__meta">{{ L.approvalOversightDecisions }} {{ r.count }} · {{ L.approvalOversightDeny }} {{ r.denied }}</span>
                </li>
              </ul>
              <div v-else class="ao__empty">{{ L.approvalOversightEmpty }}</div>
            </div>
            <div class="ao__col">
              <div class="ao__section">{{ L.approvalOversightByDay }}</div>
              <ul v-if="report.byDay.length" class="ao__list" data-testid="harness-ao-days">
                <li v-for="d in report.byDay" :key="d.day" data-testid="harness-ao-day">
                  <span class="ao__name">{{ d.day }}</span>
                  <span class="ao__meta">{{ L.approvalOversightDemand }} {{ d.approvalDemand }} · {{ L.approvalOversightDecisions }} {{ d.decisions }}</span>
                </li>
              </ul>
              <div v-else class="ao__empty">{{ L.approvalOversightEmpty }}</div>
            </div>
            <div class="ao__col">
              <div class="ao__section">{{ L.approvalOversightByTool }}</div>
              <ul v-if="report.byTool.length" class="ao__list" data-testid="harness-ao-tools">
                <li v-for="t in report.byTool" :key="t.tool" data-testid="harness-ao-tool">
                  <span class="ao__name">{{ t.tool }}</span>
                  <span class="ao__meta">{{ L.approvalOversightDemand }} {{ t.approvalDemand }} · {{ L.approvalOversightDecisions }} {{ t.decisions }}</span>
                </li>
              </ul>
              <div v-else class="ao__empty">{{ L.approvalOversightEmpty }}</div>
            </div>
            <div class="ao__col">
              <div class="ao__section">{{ L.approvalOversightBySession }}</div>
              <ul v-if="report.bySession.length" class="ao__list" data-testid="harness-ao-sessions">
                <li v-for="s in report.bySession" :key="s.sessionId" data-testid="harness-ao-session" :data-storm="s.storm ? '1' : '0'">
                  <span class="ao__name">{{ s.sessionId }}</span>
                  <span v-if="s.storm" class="ao__chip ao__chip--storm" data-testid="harness-ao-storm-chip">{{ stormText(s) }}</span>
                  <span class="ao__meta">{{ L.approvalOversightDemand }} {{ s.approvalDemand }} · {{ L.approvalOversightDecisions }} {{ s.decisions }}</span>
                </li>
              </ul>
              <div v-else class="ao__empty">{{ L.approvalOversightEmpty }}</div>
            </div>
          </div>
        </template>
      </template>

      <!-- 读不到的来源与原因：「可用」与「不可用」两种状态下都要看得见。 -->
      <div v-if="problemList.length" class="ao__problems" data-testid="harness-ao-problems">
        <div>{{ L.approvalOversightProblems }}</div>
        <ul>
          <li v-for="p in problemList" :key="p">{{ p }}</li>
        </ul>
      </div>
      <details v-if="report.available" class="ao__limits" data-testid="harness-ao-limits">
        <summary>{{ L.approvalOversightLimits }}</summary>
        <ul>
          <li v-for="l in report.limits" :key="l">{{ l }}</li>
        </ul>
      </details>
    </template>
  </div>
</template>

<style scoped>
.ao { padding: 14px 16px; border: 1px solid var(--border-color); border-radius: 10px; background: var(--bg-primary); }
.ao__bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.ao__title { margin: 0; font-size: 15px; }
.ao__actions { display: flex; align-items: center; gap: 6px; }
.ao__window,
.ao__refresh { border: 1px solid var(--border-color); background: transparent; color: var(--text-primary); border-radius: 6px; padding: 4px 10px; cursor: pointer; font-size: 12px; }
.ao__window:disabled,
.ao__refresh:disabled { opacity: 0.6; cursor: default; }
.ao__window--on { background: var(--bg-tertiary); font-weight: 600; }
.ao__sub { margin: 6px 0 12px; color: var(--text-muted); font-size: 12px; }
.ao__error { color: var(--danger); font-size: 12px; margin: 8px 0; }
.ao__missing { color: var(--warning); background: rgba(var(--warning-rgb), 0.2); border-radius: 6px; padding: 8px 10px; font-size: 12px; margin-bottom: 8px; }
.ao__warn { color: var(--warning); background: rgba(var(--warning-rgb), 0.2); border-radius: 6px; padding: 6px 10px; font-size: 12px; margin-bottom: 8px; }
.ao__summary { display: flex; align-items: center; gap: 8px 14px; flex-wrap: wrap; font-size: 12px; }
.ao__stat strong { font-weight: 600; }
.ao__stat em { color: var(--text-muted); font-style: normal; }
/* 「读不到」「条数可能偏少」的标记：不显示成数字，也不混进灰色说明字里。 */
.ao__unreadable,
.ao__stat .ao__unreadable { color: var(--warning); font-style: normal; }
.ao__stat--warn strong { color: var(--danger); }
.ao__hint { margin: 6px 0 10px; color: var(--text-muted); font-size: 11px; }
.ao__note { margin: 0 0 8px; color: var(--text-muted); font-size: 11px; }
.ao__note--top { margin: 8px 0 0; }
.ao__cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
.ao__section { font-size: 12px; font-weight: 600; margin-bottom: 4px; }
.ao__list { list-style: none; margin: 0; padding: 0; max-height: 220px; overflow-y: auto; }
.ao__list li { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; padding: 3px 0; font-size: 12px; border-top: 1px solid var(--border-color); }
.ao__name { font-weight: 600; word-break: break-all; }
.ao__meta { color: var(--text-muted); font-size: 11px; }
.ao__chip { border-radius: 999px; padding: 0 8px; font-size: 11px; }
.ao__chip--ask { background: rgba(var(--warning-rgb), 0.2); color: var(--warning); }
.ao__chip--storm { background: rgba(var(--error-rgb), 0.2); color: var(--danger); }
.ao__empty { color: var(--text-muted); font-size: 12px; }
.ao__problems { margin-top: 10px; color: var(--warning); font-size: 12px; }
.ao__problems ul { margin: 4px 0 0; padding-left: 16px; }
.ao__limits { margin-top: 10px; font-size: 12px; color: var(--text-muted); }
.ao__limits ul { margin: 4px 0 0; padding-left: 16px; }
</style>
