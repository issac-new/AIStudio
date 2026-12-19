<!-- overlay/custom/client/governance/components/RequirementAutonomySection.vue -->
<!-- 需求自主完成率读数（2026-12-19 吸收 L056）：只读；自取数 /api/harness/requirement-autonomy，
     按发起会话与按看板任务两种口径并排给出自主完成率与阶段，下面是介入次数分布、四个介入信号、
     集中度、介入最多的需求、来源通道与覆盖说明。会话库读不到时比例照显示但明说偏乐观；
     样本不足不出比例；不合成一个数。 -->
<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { governanceMessages } from '@/custom/governance/i18n'
import { fetchRequirementAutonomy, type AutonomyReadingDto, type RequirementAutonomyDto, type SessionChannelClassDto } from '@/custom/governance/api/harness'
import { autonomyLabels } from '@/custom/governance/autonomy-labels'

type Text = Record<string, string>

const i18nCtx = useI18n()
const locale = computed<string>(() => String((i18nCtx as { locale?: { value?: string } })?.locale?.value ?? 'zh'))
const L = computed<Text>(() => (locale.value.startsWith('zh') ? governanceMessages.zh.governance.harness : governanceMessages.en.governance.harness))
const labels = computed(() => autonomyLabels(locale.value))

const data = ref<RequirementAutonomyDto | null>(null)
const error = ref('')
const busy = ref(false)
const days = ref(90)
const WINDOWS = [30, 90, 365]
// 取数序号：窗口按钮在取数期间也能点，慢响应回来时不覆盖更新的结果。
let seq = 0

async function refresh(): Promise<void> {
  const mine = ++seq
  busy.value = true
  error.value = ''
  try {
    const got = await fetchRequirementAutonomy(days.value)
    if (mine !== seq) return
    data.value = got
  } catch (e) {
    if (mine !== seq) return
    data.value = null
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    if (mine === seq) busy.value = false
  }
}

async function pickWindow(next: number): Promise<void> {
  if (days.value === next) return
  days.value = next
  await refresh()
}

const report = computed(() => data.value?.report ?? null)
const coverage = computed(() => report.value?.coverage ?? null)
const pct = (rate: number): string => `${(rate * 100).toFixed(1)}%`
const stageClass = (stage: string | null): string => (stage === 'full' ? 'ra__stage--full' : stage === 'half' ? 'ra__stage--half' : 'ra__stage--none')
const stageText = (stage: string | null): string => (stage ? labels.value.stage[stage] ?? stage : '')

/** 两种口径数的东西不同：按发起会话数需求，按看板任务数任务；文案里的量词跟着口径走。 */
const unitWord = computed(() => ({
  session: L.value.requirementAutonomyUnitRequirement,
  task: L.value.requirementAutonomyUnitTask,
}))
/** 比例大字；样本不足与没有已交付任务时换成说明，不显示成 0% 或 100%。 */
function rateText(r: AutonomyReadingDto, caliber: 'session' | 'task'): string {
  if (r.rate !== null) return pct(r.rate)
  if (r.units === 0) return L.value.requirementAutonomyNoUnits
  return L.value.requirementAutonomySmallSample
    .replace('{n}', String(r.units))
    .replace('{min}', String(report.value?.threshold.minSample ?? 5))
    .replace('{unit}', unitWord.value[caliber])
}
/** 比例下那行说明：谁比谁；没有比例时留空。 */
function countText(r: AutonomyReadingDto, caliber: 'session' | 'task'): string {
  if (r.rate === null) return ''
  const line = caliber === 'session' ? L.value.requirementAutonomyAutonomousOf : L.value.requirementAutonomyAutonomousOfTask
  return line.replace('{autonomous}', String(r.autonomous)).replace('{units}', String(r.units))
}
const stageMismatch = computed<string>(() => {
  const a = report.value?.bySession.stage
  const b = report.value?.byTask.stage
  if (!a || !b || a === b) return ''
  return L.value.requirementAutonomyStageMismatch
    .replace('{session}', stageText(a))
    .replace('{task}', stageText(b))
})
const sessionsFailed = computed<boolean>(() => report.value?.sources?.sessions === 'failed')
const sessionsDegraded = computed<boolean>(() => report.value?.sources?.sessions === 'degraded')
const identitiesFailed = computed<boolean>(() => report.value?.sources?.identities === 'failed')

const buckets = computed(() => {
  const d = report.value?.bySession.distribution ?? { zero: 0, low: 0, mid: 0, high: 0 }
  return [
    { key: 'zero', label: L.value.requirementAutonomyBucketZero, count: d.zero },
    { key: 'low', label: L.value.requirementAutonomyBucketLow, count: d.low },
    { key: 'mid', label: L.value.requirementAutonomyBucketMid, count: d.mid },
    { key: 'high', label: L.value.requirementAutonomyBucketHigh, count: d.high },
  ]
})
const bucketTotal = computed(() => report.value?.bySession.units ?? 0)
const bucketWidth = (count: number): string => `${bucketTotal.value > 0 ? Math.round(Math.max(count > 0 ? 2 : 0, (count / bucketTotal.value) * 100) * 10) / 10 : 0}%`

const quantileLine = computed<string[]>(() => {
  const r = report.value?.bySession
  if (!r) return []
  return [
    L.value.requirementAutonomyMedian.replace('{n}', String(r.median ?? 0)),
    L.value.requirementAutonomyP90.replace('{n}', String(r.p90 ?? 0)),
    L.value.requirementAutonomyMax.replace('{n}', String(r.max ?? 0)),
  ]
})
const concentrationText = computed<string>(() => {
  const r = report.value?.bySession
  if (!r || r.concentration === null) return L.value.requirementAutonomyConcentrationNone
  return L.value.requirementAutonomyConcentrationText.replace('{share}', '10%').replace('{rate}', pct(r.concentration))
})
const composition = computed<Array<{ key: string; text: string; unreadable?: boolean }>>(() => {
  const i = report.value?.bySession.interventions
  if (!i) return []
  return [
    { key: 'wait', text: L.value.requirementAutonomyWaitEpisodes.replace('{n}', String(i.waitEpisodes)) },
    { key: 'input', text: L.value.requirementAutonomyNeedsInput.replace('{n}', String(i.needsInput)) },
    // 身份台账读不到时这个信号没有读数，不能显示成 0。
    identitiesFailed.value
      ? { key: 'events', text: `${L.value.requirementAutonomyHumanEvents.replace('{n}', '')}${L.value.requirementAutonomyUnreadable}`, unreadable: true }
      : { key: 'events', text: L.value.requirementAutonomyHumanEvents.replace('{n}', String(i.humanEvents)) },
    { key: 'messages', text: L.value.requirementAutonomyHumanMessages.replace('{n}', String(i.humanMessages)) },
  ]
})
const topRows = computed(() => report.value?.bySession.top ?? [])
const channelText = (c: { source: string; channel: SessionChannelClassDto; units: number }): string => {
  // 会话库读不到时这些需求其实有来源会话，只是读不到：不能说成「没有来源会话」。
  if (c.channel === 'unknown') return `${sessionsFailed.value ? L.value.requirementAutonomyChannelsUnreadable : L.value.requirementAutonomyChannelNone} ${c.units}`
  return `${labels.value.channel[c.source] ?? c.source}（${labels.value.channelClass[c.channel] ?? c.channel}）${c.units}`
}

/** 覆盖说明：只列本窗口里确实有的那些；一条都没有就不出这一块。 */
const coverageLines = computed<string[]>(() => {
  const c = coverage.value
  const t = L.value
  if (!c) return []
  const out: string[] = [t.requirementAutonomyCoverageDelivered.replace('{n}', String(c.inWindowTasks)).replace('{boards}', String(c.kanbanDbs))]
  const push = (n: number, line: string): void => { if (n > 0) out.push(line.replace('{n}', String(n))) }
  push(c.unmatchedUnits, t.requirementAutonomyCoverageUnmatched)
  if (c.automationUnits > 0 || c.ambiguousUnits > 0) {
    out.push(t.requirementAutonomyCoverageAutomation.replace('{n}', String(c.automationUnits)).replace('{m}', String(c.ambiguousUnits)))
  }
  push(c.unfinishedUnits, t.requirementAutonomyCoverageUnfinished)
  push(c.discardedTasks, t.requirementAutonomyCoverageDiscarded)
  push(c.instantPasses, t.requirementAutonomyCoverageInstant)
  push(c.unregisteredActorEvents, t.requirementAutonomyCoverageActors)
  push(c.skippedBoardDirs, t.requirementAutonomyCoverageSkipped)
  push(c.withoutCompletionTime, t.requirementAutonomyCoverageNoTime)
  return out
})
const problemList = computed<string[]>(() => Object.entries(report.value?.problems ?? {}).map(([k, v]) => `${k}：${v}`))
const windowLabel = (w: number): string => (w === 30 ? L.value.requirementAutonomyWindow30 : w === 365 ? L.value.requirementAutonomyWindow365 : L.value.requirementAutonomyWindow90)

onMounted(() => void refresh())
</script>

<template>
  <div class="ra" data-testid="harness-requirement-autonomy">
    <div class="ra__bar">
      <h3 class="ra__title">{{ L.requirementAutonomyTitle }}</h3>
      <div class="ra__actions">
        <button
          v-for="w in WINDOWS"
          :key="w"
          type="button"
          class="ra__window"
          :class="{ 'ra__window--on': days === w }"
          data-testid="harness-ra-window"
          :data-days="w"
          @click="pickWindow(w)"
        >
          {{ windowLabel(w) }}
        </button>
        <button type="button" class="ra__refresh" data-testid="harness-ra-refresh" :disabled="busy" @click="refresh()">
          {{ busy ? L.loading : L.refresh }}
        </button>
      </div>
    </div>
    <p class="ra__sub">{{ L.requirementAutonomySub.replace('{n}', String(report?.threshold.maxInterventions ?? 10)).replace('{full}', report ? pct(report.threshold.fullAutonomyRate) : '90%').replace('{half}', report ? pct(report.threshold.halfSupervisedRate) : '70%') }}</p>
    <p v-if="report" class="ra__window-label" data-testid="harness-ra-window-label">{{ L.requirementAutonomyWindowLabel.replace('{n}', String(report.windowDays)) }}</p>
    <div v-if="error" class="ra__error" data-testid="harness-ra-error">{{ L.loadFailed }}：{{ error }}</div>

    <template v-if="report">
      <div v-if="!report.available" class="ra__missing" data-testid="harness-ra-unavailable">{{ L.requirementAutonomyUnavailable }}</div>
      <template v-else>
        <div class="ra__calibers">
          <div class="ra__card ra__card--primary" data-testid="harness-ra-by-session">
            <div class="ra__card-head">{{ L.requirementAutonomyBySession }}</div>
            <div class="ra__rate" data-testid="harness-ra-session-rate">{{ rateText(report.bySession, 'session') }}</div>
            <span v-if="report.bySession.stage" class="ra__stage" :class="stageClass(report.bySession.stage)" data-testid="harness-ra-session-stage">{{ stageText(report.bySession.stage) }}</span>
            <div class="ra__count" data-testid="harness-ra-session-count">{{ countText(report.bySession, 'session') }}</div>
            <div v-if="sessionsFailed" class="ra__warn" data-testid="harness-ra-sessions-failed">{{ L.requirementAutonomySessionsFailed }}</div>
            <div v-else-if="sessionsDegraded" class="ra__note" data-testid="harness-ra-sessions-degraded">{{ L.requirementAutonomySessionsDegraded }}</div>
            <p class="ra__hint">{{ L.requirementAutonomyBySessionHint }}</p>
          </div>
          <div class="ra__card" data-testid="harness-ra-by-task">
            <div class="ra__card-head">{{ L.requirementAutonomyByTask }}</div>
            <div class="ra__rate ra__rate--small" data-testid="harness-ra-task-rate">{{ rateText(report.byTask, 'task') }}</div>
            <span v-if="report.byTask.stage" class="ra__stage" :class="stageClass(report.byTask.stage)" data-testid="harness-ra-task-stage">{{ stageText(report.byTask.stage) }}</span>
            <div class="ra__count" data-testid="harness-ra-task-count">{{ countText(report.byTask, 'task') }}</div>
            <p class="ra__hint">{{ L.requirementAutonomyByTaskHint }}</p>
          </div>
        </div>

        <div v-if="stageMismatch" class="ra__warn" data-testid="harness-ra-stage-mismatch">{{ stageMismatch }}</div>

        <template v-if="report.bySession.units > 0">
          <div class="ra__section">{{ L.requirementAutonomyDistribution }}</div>
          <div class="ra__buckets" data-testid="harness-ra-distribution">
            <div v-for="b in buckets" :key="b.key" class="ra__bucket" :class="`ra__bucket--${b.key}`" data-testid="harness-ra-bucket" :data-bucket="b.key">
              <span class="ra__bucket-label">{{ b.label }}</span>
              <div class="ra__bar-track"><div class="ra__bar-fill" :style="{ width: bucketWidth(b.count) }"></div></div>
              <strong class="ra__bucket-count" data-testid="harness-ra-bucket-count">{{ b.count }}</strong>
            </div>
          </div>
          <div class="ra__stats" data-testid="harness-ra-quantiles">
            <span v-for="q in quantileLine" :key="q" class="ra__stat">{{ q }}</span>
            <span class="ra__stat" data-testid="harness-ra-concentration">{{ L.requirementAutonomyConcentration }}：{{ concentrationText }}</span>
          </div>

          <div class="ra__section">{{ L.requirementAutonomyComposition }}</div>
          <div class="ra__stats" data-testid="harness-ra-composition">
            <span v-for="c in composition" :key="c.key" class="ra__stat" :class="{ 'ra__unreadable': c.unreadable }">{{ c.text }}</span>
          </div>

          <div class="ra__cols">
            <div class="ra__col">
              <div class="ra__section">{{ L.requirementAutonomyTop.replace('{n}', String(topRows.length)) }}</div>
              <ul v-if="topRows.length" class="ra__list" data-testid="harness-ra-top">
                <li v-for="(t, i) in topRows" :key="`${t.board}-${i}`" data-testid="harness-ra-top-row">
                  <span class="ra__name">{{ t.board }}</span>
                  <span class="ra__meta">{{ L.requirementAutonomyTopRow.replace('{tasks}', String(t.tasks)).replace('{n}', String(t.interventions)) }}</span>
                  <span v-if="t.channel" class="ra__chip">{{ labels.channel[t.channel] ?? t.channel }}</span>
                </li>
              </ul>
              <div v-else class="ra__empty">{{ L.requirementAutonomyTopEmpty }}</div>
            </div>
            <div class="ra__col">
              <div class="ra__section">{{ L.requirementAutonomyChannels }}</div>
              <ul v-if="report.channels.length" class="ra__chips" data-testid="harness-ra-channels">
                <li v-for="c in report.channels" :key="`${c.source}-${c.channel}`" class="ra__chip" data-testid="harness-ra-channel">{{ channelText(c) }}</li>
              </ul>
              <div v-else class="ra__empty">{{ L.requirementAutonomyNoUnits }}</div>
            </div>
          </div>
        </template>

        <template v-if="coverageLines.length > 1">
          <div class="ra__section">{{ L.requirementAutonomyCoverage }}</div>
          <ul class="ra__coverage" data-testid="harness-ra-coverage">
            <li v-for="line in coverageLines" :key="line">{{ line }}</li>
          </ul>
        </template>
      </template>

      <!-- 读不到的来源与原因：「可用」与「不可用」两种状态下都要看得见。 -->
      <div v-if="problemList.length" class="ra__problems" data-testid="harness-ra-problems">
        <div>{{ L.requirementAutonomyProblems }}</div>
        <ul>
          <li v-for="p in problemList" :key="p">{{ p }}</li>
        </ul>
      </div>
      <details v-if="report.available" class="ra__limits" data-testid="harness-ra-limits">
        <summary>{{ L.requirementAutonomyLimits }}</summary>
        <ul>
          <li v-for="l in report.limits" :key="l">{{ l }}</li>
        </ul>
      </details>
    </template>
  </div>
</template>

<style scoped>
.ra { padding: 14px 16px; border: 1px solid var(--border-color); border-radius: 10px; background: var(--bg-primary); }
.ra__bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.ra__title { margin: 0; font-size: 15px; }
.ra__actions { display: flex; align-items: center; gap: 6px; }
.ra__window,
.ra__refresh { border: 1px solid var(--border-color); background: transparent; color: var(--text-primary); border-radius: 6px; padding: 4px 10px; cursor: pointer; font-size: 12px; }
.ra__window:disabled,
.ra__refresh:disabled { opacity: 0.6; cursor: default; }
.ra__window--on { background: var(--bg-tertiary); font-weight: 600; }
.ra__sub { margin: 6px 0 2px; color: var(--text-muted); font-size: 12px; }
.ra__window-label { margin: 0 0 10px; color: var(--text-muted); font-size: 11px; }
.ra__error { color: var(--danger); font-size: 12px; margin: 8px 0; }
.ra__missing { color: var(--warning); background: rgba(var(--warning-rgb), 0.2); border-radius: 6px; padding: 8px 10px; font-size: 12px; margin-bottom: 8px; }
.ra__warn { color: var(--warning); background: rgba(var(--warning-rgb), 0.2); border-radius: 6px; padding: 6px 10px; font-size: 12px; margin: 8px 0 0; }
.ra__note { color: var(--text-muted); font-size: 11px; margin: 6px 0 0; }
/* 两种口径并排：严的那个占两份宽，另一个作对照。 */
.ra__calibers { display: grid; grid-template-columns: 2fr 1fr; gap: 12px; margin-bottom: 10px; }
.ra__card { border: 1px solid var(--border-color); border-radius: 8px; padding: 10px 12px; }
.ra__card--primary { border-color: rgba(var(--success-rgb), 0.45); }
.ra__card-head { font-size: 12px; font-weight: 600; }
.ra__rate { font-size: 34px; font-weight: 600; line-height: 1.2; margin: 6px 0 4px; }
.ra__rate--small { font-size: 22px; }
.ra__stage { border-radius: 999px; padding: 1px 10px; font-size: 12px; font-weight: 600; }
.ra__stage--full { background: rgba(var(--success-rgb), 0.2); color: var(--success); }
.ra__stage--half { background: rgba(var(--warning-rgb), 0.2); color: var(--warning); }
.ra__stage--none { background: rgba(var(--error-rgb), 0.2); color: var(--danger); }
.ra__count { color: var(--text-muted); font-size: 12px; margin-top: 6px; min-height: 16px; }
.ra__hint { margin: 6px 0 0; color: var(--text-muted); font-size: 11px; }
.ra__section { font-size: 12px; font-weight: 600; margin: 12px 0 6px; }
/* 四档分布：四条各占一行的横条，条长按占比，最小的那档也留一截看得见。 */
.ra__buckets { display: grid; gap: 4px; }
.ra__bucket { display: grid; grid-template-columns: 72px 1fr 48px; align-items: center; gap: 8px; font-size: 12px; }
.ra__bar-track { height: 8px; border-radius: 4px; background: var(--bg-tertiary); overflow: hidden; }
.ra__bar-fill { height: 100%; border-radius: 4px; background: var(--accent-primary); }
.ra__bucket--high .ra__bar-fill { background: var(--danger); }
.ra__bucket--mid .ra__bar-fill { background: var(--warning); }
.ra__bucket-count { text-align: right; font-weight: 600; }
.ra__stats { display: flex; align-items: center; gap: 6px 14px; flex-wrap: wrap; font-size: 12px; }
/* 「读不到」的标记：不显示成数字，也不混进灰色说明字里。 */
.ra__unreadable,
.ra__stat.ra__unreadable { color: var(--warning); }
.ra__cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
.ra__list { list-style: none; margin: 0; padding: 0; max-height: 180px; overflow-y: auto; }
.ra__list li { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; padding: 3px 0; font-size: 12px; border-top: 1px solid var(--border-color); }
.ra__name { font-weight: 600; word-break: break-all; }
.ra__meta { color: var(--text-muted); font-size: 11px; }
.ra__chip { border-radius: 999px; padding: 0 8px; font-size: 11px; background: var(--bg-tertiary); }
.ra__chips { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; }
.ra__empty { color: var(--text-muted); font-size: 12px; }
.ra__coverage { margin: 0; padding-left: 16px; color: var(--text-muted); font-size: 11px; }
.ra__coverage li { padding: 1px 0; }
.ra__problems { margin-top: 10px; color: var(--warning); font-size: 12px; }
.ra__problems ul { margin: 4px 0 0; padding-left: 16px; }
.ra__limits { margin-top: 10px; font-size: 12px; color: var(--text-muted); }
.ra__limits ul { margin: 4px 0 0; padding-left: 16px; }
@media (max-width: 720px) {
  .ra__calibers { grid-template-columns: 1fr; }
}
</style>
