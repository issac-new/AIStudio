<!-- overlay/custom/client/eval/views/EvalView.vue -->
<!-- 评测工作台主视图：评测集（含留出题库）/ 运行记录 / 指标治理 / 安全红队 /
     UI Oracle / 优化建议。文案单一事实源=custom/client/eval/i18n.ts。
     路由：/app/eval（ia2.eval），features.eval 门控（默认开，VITE_CUSTOM_EVAL=false 关）。 -->
<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'
import TopicPageLayout from '@/custom/ia2/components/TopicPageLayout.vue'
import { evalApi, type EvalSetMetaDto, type RunSummaryDto, type RunCompareDto } from '@/custom/eval/api'
import { evalMessages } from '@/custom/eval/i18n'
import EvalReportPanel from '@/custom/eval/components/EvalReportPanel.vue'
import EvalOraclePanel from '@/custom/eval/components/EvalOraclePanel.vue'
import EvalAdvicePanel from '@/custom/eval/components/EvalAdvicePanel.vue'
import MetricRegistryPanel from '@/custom/eval/components/MetricRegistryPanel.vue'
import RedteamPanel from '@/custom/eval/components/RedteamPanel.vue'
import FlywheelPanel from '@/custom/eval/components/FlywheelPanel.vue'
import FrictionPanel from '@/custom/eval/components/FrictionPanel.vue'
import SkillGradePanel from '@/custom/eval/components/SkillGradePanel.vue'
import HeldOutPanel from '@/custom/eval/components/HeldOutPanel.vue'

const i18nCtx = useI18n()
const L = computed(() => {
  const loc = String((i18nCtx as { locale?: { value?: string } })?.locale?.value ?? 'zh')
  return loc.startsWith('zh') ? evalMessages.zh.eval : evalMessages.en.eval
})
const route = useRoute()

type Tab = 'sets' | 'runs' | 'metrics' | 'redteam' | 'oracle' | 'advice' | 'flywheel' | 'friction' | 'skill-grade'
const tab = ref<Tab>('sets')
const sets = ref<EvalSetMetaDto[]>([])
const runs = ref<RunSummaryDto[]>([])
const loadError = ref('')
const busy = ref(false)

// —— 建集表单 ——
const showCreate = ref(false)
const createName = ref('')
const createTrack = ref<'e2e' | 'process'>('e2e')
const createModule = ref('')
const createTasksJson = ref('')
const createError = ref('')

// —— 发起运行 ——
const launchSetId = ref('')
const launchSamplesJson = ref('')
const launchNote = ref('')
const launchCross = ref(false)
/** 可选 Outcome ID（2026-12-07 可信离线评测）：绑定成果合同版本，不绑定=旧行为。 */
const launchOutcomeId = ref('')
/** 按来源证据复现（生产失败回流轮）：显式选择才自动绑定原会话；仅诊断用途。 */
const launchUseOrigin = ref(false)
const launchError = ref('')

const selectedRunId = ref('')

async function refresh(): Promise<void> {
  busy.value = true
  loadError.value = ''
  try {
    const [s, r] = await Promise.all([evalApi.listSets(), evalApi.listRuns()])
    sets.value = s.sets
    runs.value = r.runs
    if (!launchSetId.value) {
      // 转题成功页带 ?set= 预选回归库；否则缺省第一个集
      const fromQuery = String(route.query.set ?? '')
      launchSetId.value = sets.value.some((x) => x.id === fromQuery) ? fromQuery : (sets.value[0]?.id ?? '')
    }
  } catch (e) {
    loadError.value = (e as Error).message
  } finally {
    busy.value = false
  }
}

onMounted(() => void refresh())

async function createSet(): Promise<void> {
  createError.value = ''
  let tasks: unknown[]
  try {
    tasks = JSON.parse(createTasksJson.value) as unknown[]
  } catch {
    createError.value = 'tasks JSON 解析失败'
    return
  }
  try {
    await evalApi.createSet({
      name: createName.value.trim(),
      track: createTrack.value,
      ...(createTrack.value === 'process' && createModule.value.trim() ? { module: createModule.value.trim() } : {}),
      tasks,
    })
    showCreate.value = false
    createName.value = ''
    createModule.value = ''
    createTasksJson.value = ''
    await refresh()
  } catch (e) {
    createError.value = (e as Error).message
  }
}

async function sealSet(id: string): Promise<void> {
  if (!window.confirm(L.value.sets.sealConfirm)) return
  try {
    await evalApi.sealSet(id)
    await refresh()
  } catch (e) {
    loadError.value = (e as Error).message
  }
}

// 导出成功反馈（2 秒自动消失；失败仍走 loadError 红字）
const exportNote = ref('')

async function exportSet(id: string): Promise<void> {
  try {
    const { set } = await evalApi.exportSet(id)
    await navigator.clipboard.writeText(JSON.stringify(set, null, 2))
    exportNote.value = '已复制到剪贴板'
    setTimeout(() => { exportNote.value = '' }, 2000)
  } catch (e) {
    loadError.value = (e as Error).message || '导出失败（密封集不可导出）'
  }
}

// —— 红队种子库（百度轮 B5：攻击向量种子集，幂等建库）+ 变体扩产（后续批 B6）——
const redteamBusy = ref(false)
const redteamNote = ref('')

async function createRedteamSeed(): Promise<void> {
  redteamBusy.value = true
  redteamNote.value = ''
  try {
    const res = await evalApi.createRedteamSeed()
    redteamNote.value = res.existed ? L.value.sets.redteamExisted : L.value.sets.redteamCreated
    await refresh()
  } catch (e) {
    redteamNote.value = (e as Error).message
  } finally {
    redteamBusy.value = false
  }
}

async function expandRedteamVariants(): Promise<void> {
  redteamBusy.value = true
  redteamNote.value = ''
  try {
    const res = await evalApi.expandRedteamVariants()
    redteamNote.value = L.value.sets.redteamExpanded.replace('{n}', String(res.appended)).replace('{total}', String(res.set.taskCount))
    await refresh()
  } catch (e) {
    redteamNote.value = (e as Error).message
  } finally {
    redteamBusy.value = false
  }
}

/** 短指纹（呈现 12 位；title 悬停给全量）。 */
function shortHash(hash: string | undefined): string {
  return hash ? hash.slice(0, 12) : '—'
}

/** 待驱动动作数（动作驱动清单，评估器即回报函数——读数指向动作）。 */
function actionCount(r: RunSummaryDto): number {
  return r.aggregates.actions?.length ?? 0
}

async function launch(): Promise<void> {
  launchError.value = ''
  const useOrigin = launchUseOrigin.value && !selectedSetSealed.value
  let samples: Record<string, Array<{ sessionId?: string; evidence?: { transcript?: string } }>>
  if (useOrigin && !launchSamplesJson.value.trim()) {
    // 按来源复现：缺省样本从任务 origin 自动展开（服务端 fail-closed 校验指纹）
    samples = {}
  } else {
    try {
      samples = JSON.parse(launchSamplesJson.value)
    } catch {
      launchError.value = 'samples JSON 解析失败'
      return
    }
  }
  try {
    const { run } = await evalApi.launchRun({
      setId: launchSetId.value,
      samples,
      ...(useOrigin ? { useOrigin: true } : {}),
      ...(launchNote.value.trim() ? { note: launchNote.value.trim() } : {}),
      ...(launchCross.value ? { crossValidate: true } : {}),
      ...(launchOutcomeId.value.trim() ? { outcomeRef: { outcomeId: launchOutcomeId.value.trim() } } : {}),
    })
    launchSamplesJson.value = ''
    launchNote.value = ''
    launchOutcomeId.value = ''
    await refresh()
    selectedRunId.value = run.id
    tab.value = 'runs'
  } catch (e) {
    launchError.value = (e as Error).message
  }
}

/** 当前选中集是否密封（密封集禁用 origin 自动展开——防借来源引用探测题库）。 */
const selectedSetSealed = computed(() => sets.value.find((s) => s.id === launchSetId.value)?.sealed ?? false)

function pct(v: number | null): string {
  return v === null ? '—' : `${Math.round(v * 100)}%`
}

function riskText(r: RunSummaryDto): string {
  const state = r.aggregates.byLayer.risk
  if (state === 'violated') return L.value.runs.riskViolated
  if (state === 'unknown') return L.value.runs.riskUnknown
  return L.value.runs.riskClean
}

function selectRun(id: string): void {
  selectedRunId.value = selectedRunId.value === id ? '' : id
}

// —— A/B 对比（腾讯启示⑩：模型/Prompt/版本切换内建对比）——
const compareBaseId = ref('')
const compareHeadId = ref('')
const compareResult = ref<RunCompareDto | null>(null)
const compareError = ref('')

async function runCompare(): Promise<void> {
  compareError.value = ''
  compareResult.value = null
  if (!compareBaseId.value || !compareHeadId.value || compareBaseId.value === compareHeadId.value) return
  try {
    const { compare } = await evalApi.compareRuns(compareBaseId.value, compareHeadId.value)
    compareResult.value = compare
  } catch (e) {
    compareError.value = (e as Error).message
  }
}

function deltaText(v: number | null | undefined): string {
  if (v === null || v === undefined) return '—'
  const sign = v > 0 ? '+' : ''
  return `${sign}${Math.abs(v) < 1 ? v.toFixed(2) : v.toFixed(0)}`
}
</script>

<template>
  <section class="eval-view" data-testid="eval-view">
    <header class="eval-view__head">
      <div>
        <h1 class="eval-view__title">{{ L.navTitle }}</h1>
        <p class="eval-view__tag">{{ L.tagline }}</p>
      </div>
    </header>

    <TopicPageLayout>
    <template #tabs>
      <nav class="eval-view__tabs">
        <button type="button" :class="{ active: tab === 'sets' }" data-testid="eval-tab-sets" @click="tab = 'sets'">{{ L.tabs.sets }}</button>
        <button type="button" :class="{ active: tab === 'runs' }" data-testid="eval-tab-runs" @click="tab = 'runs'">{{ L.tabs.runs }}</button>
        <button type="button" :class="{ active: tab === 'metrics' }" data-testid="eval-tab-metrics" @click="tab = 'metrics'">{{ L.tabs.metrics }}</button>
        <button type="button" :class="{ active: tab === 'redteam' }" data-testid="eval-tab-redteam" @click="tab = 'redteam'">{{ L.tabs.redteam }}</button>
        <button type="button" :class="{ active: tab === 'oracle' }" data-testid="eval-tab-oracle" @click="tab = 'oracle'">{{ L.tabs.oracle }}</button>
        <button type="button" :class="{ active: tab === 'advice' }" data-testid="eval-tab-advice" @click="tab = 'advice'">{{ L.tabs.advice }}</button>
        <button type="button" :class="{ active: tab === 'flywheel' }" data-testid="eval-tab-flywheel" @click="tab = 'flywheel'">{{ L.tabs.flywheel }}</button>
        <button type="button" :class="{ active: tab === 'friction' }" data-testid="eval-tab-friction" @click="tab = 'friction'">{{ L.tabs.friction }}</button>
        <button type="button" :class="{ active: tab === 'skill-grade' }" data-testid="eval-tab-skill-grade" @click="tab = 'skill-grade'">{{ L.tabs.skillGrade }}</button>
      </nav>
    </template>

    <p v-if="loadError" class="eval-view__error" data-testid="eval-load-error">{{ L.loadedFail }}：{{ loadError }}</p>
    <p v-if="exportNote" class="eval-view__error" style="color: var(--success, green);" data-testid="eval-export-note">{{ exportNote }}</p>

    <!-- ── 评测集页签 ── -->
    <div v-if="tab === 'sets'" class="eval-sets">
      <div class="eval-sets__bar">
        <div>
          <h2>{{ L.sets.title }}</h2>
          <p class="muted">{{ L.sets.sub }}</p>
        </div>
        <div class="eval-sets__bar-actions">
          <button
            type="button"
            data-testid="eval-redteam-seed"
            :disabled="redteamBusy"
            :title="L.sets.redteamHint"
            @click="createRedteamSeed"
          >{{ L.sets.redteamSeed }}</button>
          <button
            type="button"
            data-testid="eval-redteam-variants"
            :disabled="redteamBusy"
            :title="L.sets.redteamVariantsHint"
            @click="expandRedteamVariants"
          >{{ L.sets.redteamVariants }}</button>
          <button type="button" class="primary" data-testid="eval-create-toggle" @click="showCreate = !showCreate">
            {{ L.sets.createTitle }}
          </button>
        </div>
      </div>
      <p v-if="redteamNote" class="muted" data-testid="eval-redteam-note">{{ redteamNote }}</p>

      <form v-if="showCreate" class="eval-sets__form card" data-testid="eval-create-form" @submit.prevent="createSet">
        <label>
          {{ L.sets.name }}
          <input v-model="createName" :placeholder="L.sets.createNamePh" data-testid="eval-create-name" required maxlength="64" />
        </label>
        <label>
          {{ L.sets.track }}
          <select v-model="createTrack" data-testid="eval-create-track">
            <option value="e2e">{{ L.sets.trackE2e }}</option>
            <option value="process">{{ L.sets.trackProcess }}</option>
          </select>
        </label>
        <label v-if="createTrack === 'process'">
          {{ L.sets.module }}
          <input v-model="createModule" :placeholder="L.sets.createModulePh" data-testid="eval-create-module" />
        </label>
        <label class="wide">
          {{ L.sets.createTasksLabel }}
          <textarea v-model="createTasksJson" :placeholder="L.sets.createTasksPh" rows="8" data-testid="eval-create-tasks" required />
        </label>
        <p v-if="createError" class="eval-view__error">{{ createError }}</p>
        <div class="actions">
          <button type="submit" class="primary" data-testid="eval-create-submit">{{ L.sets.create }}</button>
        </div>
      </form>

      <p v-if="!busy && sets.length === 0" class="muted">{{ L.sets.empty }}</p>
      <table v-if="sets.length > 0" class="eval-table" data-testid="eval-sets-table">
        <thead>
          <tr>
            <th>{{ L.sets.name }}</th>
            <th>{{ L.sets.track }}</th>
            <th>{{ L.sets.module }}</th>
            <th>{{ L.sets.taskCount }}</th>
            <th>{{ L.sets.runCount }}</th>
            <th>{{ L.sets.assetCol }}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          <tr v-for="s in sets" :key="s.id" :data-testid="`eval-set-row-${s.id}`">
            <td>{{ s.name }}</td>
            <td>{{ s.track === 'e2e' ? L.sets.trackE2e : L.sets.trackProcess }}</td>
            <td>{{ s.module ?? '—' }}</td>
            <td>{{ s.taskCount }}</td>
            <td>{{ s.runCount }}</td>
            <td>
              <span class="chip chip-asset mono" :title="s.contentHash" :data-testid="`eval-set-hash-${s.id}`">r{{ s.revision }}·{{ shortHash(s.contentHash) }}</span>
            </td>
            <td class="row-actions">
              <span v-if="s.sealed" class="chip chip-sealed">{{ L.sets.sealed }}</span>
              <button v-else type="button" :data-testid="`eval-seal-${s.id}`" @click="sealSet(s.id)">{{ L.sets.seal }}</button>
              <button v-if="!s.sealed" type="button" :data-testid="`eval-export-${s.id}`" @click="exportSet(s.id)">{{ L.sets.export }}</button>
            </td>
          </tr>
        </tbody>
      </table>

      <HeldOutPanel />
    </div>

    <!-- ── 运行中心页签 ── -->
    <div v-if="tab === 'runs'" class="eval-runs">
      <div class="eval-sets__bar">
        <div>
          <h2>{{ L.runs.title }}</h2>
          <p class="muted">{{ L.runs.sub }}</p>
        </div>
      </div>

      <form class="eval-sets__form card" data-testid="eval-launch-form" @submit.prevent="launch">
        <label>
          {{ L.runs.launchSet }}
          <select v-model="launchSetId" data-testid="eval-launch-set">
            <option v-for="s in sets" :key="s.id" :value="s.id">{{ s.name }}{{ s.sealed ? ` · ${L.sets.sealed}` : '' }}</option>
          </select>
        </label>
        <label class="wide">
          {{ L.runs.launchSamplesLabel }}
          <textarea v-model="launchSamplesJson" :placeholder="L.runs.launchSamplesPh" rows="5" data-testid="eval-launch-samples" :required="!launchUseOrigin || selectedSetSealed" />
        </label>
        <label class="check">
          <input
            v-model="launchUseOrigin"
            type="checkbox"
            data-testid="eval-launch-use-origin"
            :disabled="selectedSetSealed"
            :title="L.runs.launchUseOriginHint"
          />
          {{ L.runs.launchUseOrigin }}
        </label>
        <p v-if="selectedSetSealed" class="eval-view__error">{{ L.runs.originSealedHint }}</p>
        <label>
          {{ L.runs.launchNote }}
          <input v-model="launchNote" data-testid="eval-launch-note" />
        </label>
        <label>
          {{ L.runs.launchOutcome }}
          <input v-model="launchOutcomeId" data-testid="eval-launch-outcome" :placeholder="L.runs.launchOutcomePh" />
        </label>
        <label class="check">
          <input v-model="launchCross" type="checkbox" data-testid="eval-launch-cross" />
          {{ L.runs.launchCross }}
        </label>
        <p v-if="launchError" class="eval-view__error">{{ launchError }}</p>
        <div class="actions">
          <button type="submit" class="primary" data-testid="eval-launch-submit">{{ L.runs.go }}</button>
        </div>
      </form>

      <p v-if="!busy && runs.length === 0" class="muted">{{ L.runs.empty }}</p>
      <table v-if="runs.length > 0" class="eval-table" data-testid="eval-runs-table">
        <thead>
          <tr>
            <th>#</th>
            <th>{{ L.sets.name }}</th>
            <th>{{ L.runs.passAt1 }}</th>
            <th>{{ L.runs.passAtK }}</th>
            <th>{{ L.runs.risk }}</th>
            <th>{{ L.runs.gateCol }}</th>
            <th>{{ L.runs.unknownRatio }}</th>
            <th>k</th>
            <th />
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="r in runs"
            :key="r.id"
            :class="{ selected: r.id === selectedRunId }"
            :data-testid="`eval-run-row-${r.id}`"
            @click="selectRun(r.id)"
          >
            <td class="mono">{{ r.id.slice(-6) }}</td>
            <td>{{ sets.find((s) => s.id === r.setId)?.name ?? r.setId }}</td>
            <td>{{ pct(r.aggregates.passAt1) }}</td>
            <td :class="{ ok: (r.aggregates.passAtK ?? 0) >= 0.8 }">{{ pct(r.aggregates.passAtK) }}</td>
            <td :class="{ danger: r.aggregates.byLayer.risk === 'violated' }">{{ riskText(r) }}</td>
            <td>
              <span
                v-if="r.aggregates.releaseGate"
                class="chip"
                :class="{ 'chip-gate-pass': r.aggregates.releaseGate.verdict === 'pass', 'chip-warn': r.aggregates.releaseGate.verdict === 'fail' }"
                :title="`${L.runs.gateTitle} · ${r.aggregates.releaseGate.measuredCount}`"
              >{{ L.runs.gateVerdict[r.aggregates.releaseGate.verdict] }}</span>
              <span v-else class="muted">—</span>
            </td>
            <td>{{ pct(r.aggregates.unknownRatio) }}</td>
            <td>{{ r.k }}<span v-if="r.aggregates.statisticallyInsufficient" class="chip chip-warn" :title="L.runs.insufficient">1?</span></td>
            <td>
              <span v-if="!r.aggregates.judgeOnline" class="chip chip-warn">{{ L.runs.judgeOffline }}</span>
              <span
                v-if="r.aggregates.pyramid?.anchorDrift"
                class="chip chip-warn"
                :title="L.runs.anchorDriftHint"
                :data-testid="`eval-run-drift-${r.id}`"
              >{{ L.runs.anchorDrift }}</span>
              <span
                v-if="actionCount(r) > 0"
                class="chip chip-asset"
                :title="L.runs.actionChipHint"
                :data-testid="`eval-run-actions-${r.id}`"
              >{{ L.runs.actionChip }} {{ actionCount(r) }}</span>
            </td>
          </tr>
        </tbody>
      </table>

      <!-- A/B 对比（同评测集两 run） -->
      <div class="eval-compare card" data-testid="eval-compare">
        <div class="eval-compare__bar">
          <span class="eval-compare__title">{{ L.runs.compareTitle }}</span>
          <div class="eval-compare__picks">
            <label>
              {{ L.runs.compareBase }}
              <select v-model="compareBaseId" data-testid="eval-compare-base">
                <option v-for="r in runs" :key="`b-${r.id}`" :value="r.id">{{ r.id.slice(-6) }} · {{ sets.find((s) => s.id === r.setId)?.name ?? r.setId }}{{ r.target.model ? ` · ${r.target.model}` : '' }}</option>
              </select>
            </label>
            <label>
              {{ L.runs.compareHead }}
              <select v-model="compareHeadId" data-testid="eval-compare-head">
                <option v-for="r in runs" :key="`h-${r.id}`" :value="r.id">{{ r.id.slice(-6) }} · {{ sets.find((s) => s.id === r.setId)?.name ?? r.setId }}{{ r.target.model ? ` · ${r.target.model}` : '' }}</option>
              </select>
            </label>
            <button type="button" class="primary" data-testid="eval-compare-go" @click="runCompare">{{ L.runs.compareGo }}</button>
          </div>
        </div>
        <p v-if="compareError" class="eval-view__error">{{ compareError }}</p>
        <template v-if="compareResult">
          <table class="eval-table" data-testid="eval-compare-table">
            <thead>
              <tr>
                <th>{{ L.runs.tasks }}</th>
                <th>{{ L.runs.compareBase }}</th>
                <th>{{ L.runs.compareHead }}</th>
                <th>Δ</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in compareResult.perTask" :key="row.taskId">
                <td class="mono">{{ row.taskId }}</td>
                <td :class="row.base === 'pass' ? 'ok' : row.base === 'fail' ? 'danger' : ''">{{ row.base ?? '—' }}</td>
                <td :class="row.head === 'pass' ? 'ok' : row.head === 'fail' ? 'danger' : ''">{{ row.head ?? '—' }}</td>
                <td :class="{ ok: row.flip === 'improved', danger: row.flip === 'regressed' }">{{ L.runs.compareFlipNames[row.flip as keyof typeof L.runs.compareFlipNames] ?? row.flip }}</td>
              </tr>
            </tbody>
          </table>
          <p class="muted eval-compare__deltas" data-testid="eval-compare-deltas">
            {{ L.runs.compareDelta }}：pass@k {{ deltaText(compareResult.deltas.passAtK) }} ·
            pass@1 {{ deltaText(compareResult.deltas.passAt1) }} ·
            {{ L.runs.procToolHead }} {{ deltaText(compareResult.deltas.toolHeadAccuracy) }} ·
            {{ L.runs.procTrajectory }} {{ deltaText(compareResult.deltas.trajectoryMatchScore) }} ·
            {{ L.runs.unknownRatio }} {{ deltaText(compareResult.deltas.unknownRatio) }}
          </p>
          <p v-if="compareResult.economic.verdict !== 'unavailable'" class="muted" data-testid="eval-compare-cost">
            {{ L.runs.compareCost }}：{{ deltaText(compareResult.deltas.avgCostUsd) }} {{ compareResult.currency ?? '' }}
          </p>
          <p class="muted" :class="{ danger: compareResult.economic.verdict === 'unavailable' }" data-testid="eval-compare-economic">
            {{ L.runs.compareEconomic[compareResult.economic.verdict] }}<template v-if="compareResult.economic.reasons.length">（{{ compareResult.economic.reasons.join('；') }}）</template>
          </p>
        </template>
      </div>

      <EvalReportPanel v-if="selectedRunId" :run-id="selectedRunId" @changed="refresh" />
    </div>

    <!-- ── 指标治理页签（百度评测范式轮 §4） ── -->
    <MetricRegistryPanel v-if="tab === 'metrics'" />

    <!-- ── 安全红队页签（百度评测范式轮 §8） ── -->
    <RedteamPanel v-if="tab === 'redteam'" />

    <!-- ── UI Oracle 页签 ── -->
    <EvalOraclePanel v-if="tab === 'oracle'" />

    <!-- ── 优化建议页签（2026-10-14 阿里调研轮 A+F） ── -->
    <EvalAdvicePanel v-if="tab === 'advice'" />

    <!-- ── 数据飞轮页签（2026-10-25 吸收轮：坏例→资产→通过率门） ── -->
    <FlywheelPanel v-if="tab === 'flywheel'" />
    <!-- ── 会话摩擦页签（Task 8：选会话→确认模型→分析→双轴与产物） ── -->
    <FrictionPanel v-if="tab === 'friction'" />
    <SkillGradePanel v-if="tab === 'skill-grade'" />
  </TopicPageLayout>
  </section>
</template>

<style scoped lang="scss">
.eval-view {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 20px 24px;
  max-width: 1080px;
  margin: 0 auto;
}
.eval-view__head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
}
.eval-view__title { font-size: 20px; margin: 0; }
.eval-view__tag { margin: 4px 0 0; font-size: 12px; opacity: 0.7; }
.eval-view__tabs {
  display: flex;
  gap: 4px;
  button {
    border: 1px solid var(--border-color);
    background: transparent;
    border-radius: 8px;
    padding: 6px 14px;
    cursor: pointer;
    font-size: 13px;
    &.active { background: var(--accent-primary); color: var(--text-on-accent); }
  }
}
.eval-view__error { color: var(--danger); font-size: 13px; }
.eval-sets__bar {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
  h2 { font-size: 15px; margin: 0 0 4px; }
  .muted { margin: 0; }
}
.eval-sets__bar-actions { display: flex; gap: 8px; align-items: center;
  button:not(.primary) { border: 1px solid var(--border-color); background: transparent; border-radius: 8px; padding: 6px 14px; cursor: pointer; font-size: 13px; }
  button:disabled { opacity: 0.55; cursor: wait; }
}
.eval-sets__form {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  label { display: flex; flex-direction: column; gap: 4px; font-size: 13px; }
  .wide { grid-column: 1 / -1; }
  .check { flex-direction: row; align-items: center; gap: 8px; }
  input, select, textarea {
    border: 1px solid var(--border-color);
    border-radius: 8px;
    padding: 6px 10px;
    font-size: 13px;
    background: var(--bg-primary);
    color: inherit;
    font-family: inherit;
  }
  textarea { font-family: var(--font-mono); font-size: 12px; }
  .actions { grid-column: 1 / -1; display: flex; justify-content: flex-end; }
}
.card {
  border: 1px solid var(--border-color);
  border-radius: 12px;
  padding: 14px;
  background: var(--bg-secondary, rgba(255, 255, 255, 0.55));
}
button.primary {
  background: var(--accent-primary);
  color: var(--text-on-accent);
  border: none;
  border-radius: 8px;
  padding: 6px 14px;
  cursor: pointer;
  font-size: 13px;
}
.eval-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
  th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--border-color); }
  th { font-weight: 600; opacity: 0.75; }
  tbody tr { cursor: default; &.selected { background: var(--bg-tertiary); } }
  .ok { color: var(--success); font-weight: 600; }
  .danger { color: var(--danger); font-weight: 600; }
  .mono { font-family: var(--font-mono); }
  .row-actions { display: flex; gap: 6px; justify-content: flex-end;
    button { border: 1px solid var(--border-color); background: transparent; border-radius: 6px; padding: 3px 8px; cursor: pointer; font-size: 12px; }
  }
}
.chip {
  border-radius: 9px;
  padding: 1px 7px;
  font-size: 11px;
  white-space: nowrap;
  &.chip-sealed { background: var(--bg-tertiary); }
  &.chip-warn { background: var(--warning); color: var(--text-on-warning); }
  &.chip-gate-pass { background: color-mix(in srgb, var(--success) 14%, transparent); color: var(--success); }
  &.chip-asset { background: var(--bg-tertiary); font-family: var(--font-mono); }
}
.eval-compare {
  display: flex;
  flex-direction: column;
  gap: 10px;
  &__bar { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; }
  &__title { font-size: 13px; font-weight: 600; }
  &__picks { display: flex; align-items: flex-end; gap: 10px;
    label { display: flex; flex-direction: column; gap: 3px; font-size: 12px; }
    select { border: 1px solid var(--border-color); border-radius: 8px; padding: 4px 8px; font-size: 12px; background: var(--bg-primary); color: inherit; }
  }
  &__deltas { margin: 0; font-size: 12px; }
}
.muted { opacity: 0.65; font-size: 12px; }
</style>
