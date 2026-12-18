<!-- overlay/custom/client/eval/components/EvalReportPanel.vue -->
<!-- 运行报告面板：四层卡（Result/Trajectory/Efficiency/Risk）+ 评估器三角互证 +
     样本明细（含证据一次点击）+ 人工仲裁 + 归因双 Loop。
     腾讯评测体系轮增面：六环节分段 / 过程双指标 / 六维分面 / 发布门禁 / 异常分桶 /
     失败样本回流回归库。 -->
<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { evalApi, type EvalRunDto, type EvalSetDto, type IterationDto, type RemediationDto, type BusinessSummaryDto } from '@/custom/eval/api'
import { evalMessages } from '@/custom/eval/i18n'
import EvaluatorTriangle from '@/custom/eval/components/EvaluatorTriangle.vue'
import EvidenceDrawer from '@/custom/eval/components/EvidenceDrawer.vue'

const props = defineProps<{ runId: string }>()
const emit = defineEmits<{ (e: 'changed'): void }>()

const i18nCtx = useI18n()
const L = computed(() => {
  const loc = String((i18nCtx as { locale?: { value?: string } })?.locale?.value ?? 'zh')
  return loc.startsWith('zh') ? evalMessages.zh.eval : evalMessages.en.eval
})

const run = ref<EvalRunDto | null>(null)
const setDto = ref<EvalSetDto | null>(null)

/** 执行证据汇总（2026-12-07）：全部已证实且单一模型=已证实；全未证实=未证实；其余=部分。 */
const execSummary = computed(() => {
  const attempts = run.value?.attempts ?? []
  const execs = attempts.map((a) => a.execution).filter(Boolean)
  if (execs.length === 0) return null
  const verified = execs.filter((e) => e!.status === 'verified').length
  const models = [...new Set(execs.map((e) => e!.model).filter(Boolean))]
  if (verified === execs.length && models.length === 1) {
    return { text: `${L.value.runs.execVerified} · ${models[0]}`, cls: 'v-pass' }
  }
  if (verified === 0) return { text: L.value.runs.execUnverified, cls: 'chip-warn' }
  return { text: `${L.value.runs.execPartial} ${verified}/${execs.length}`, cls: 'chip-warn' }
})
/** 经营语言摘要（京东吸收轮·立项批）：fail-soft，缺席不阻断报告主体。 */
const biz = ref<BusinessSummaryDto | null>(null)
const iterations = ref<IterationDto[]>([])
const error = ref('')
const note = ref('')
const reflowMsg = ref('')
const distillMsg = ref('')
/** 处置单与同卷复评（收口轮）。 */
const remediations = ref<RemediationDto[]>([])
const rerunDraft = ref<Record<string, string>>({})
const remediationMsg = ref('')
const remediationBusy = ref('')
/** 证据抽屉目标（taskId + sampleIdx）；null=关闭。 */
const evidenceTarget = ref<{ taskId: string; sampleIdx: number } | null>(null)

/** 六环节呈现固定顺序（与服务端 EVAL_LINKS 同序）。 */
const LINK_ORDER = ['intent', 'tool_choice', 'params', 'evidence', 'state', 'expression'] as const

async function load(): Promise<void> {
  error.value = ''
  try {
    const [r, it] = await Promise.all([evalApi.getRun(props.runId), evalApi.listIterations(props.runId)])
    run.value = r.run
    iterations.value = it.iterations
    try {
      remediations.value = (await evalApi.listRemediations(props.runId)).remediations
    } catch {
      // 旧后端无处置端点：面板如实为空，不阻断报告主体
      remediations.value = []
    }
    // 断言期望值（判词配色用）：非密封集取任务内容；密封集 404/元数据态降级
    try {
      const s = await evalApi.getSet(r.run.setId)
      setDto.value = s.set
    } catch {
      setDto.value = null
    }
    try {
      biz.value = (await evalApi.businessSummary(props.runId)).summary
    } catch {
      biz.value = null
    }
  } catch (e) {
    error.value = (e as Error).message
  }
}

onMounted(() => void load())
watch(() => props.runId, () => void load())

/** 事实行 → 人话句子（词条插值；缺词条的键如实显示键名）。 */
function bizFactLine(fact: { key: string; params: Record<string, string | number> }): string {
  const templates = L.value.metrics.biz.facts as Record<string, string>
  const tpl = templates[fact.key]
  if (!tpl) return fact.key
  return tpl.replace(/\{(\w+)\}/g, (_, k) => String(fact.params[k] ?? '—'))
}

async function arbitrate(taskId: string, sampleIdx: number, assertionId: string, value: 'yes' | 'no'): Promise<void> {
  try {
    await evalApi.humanVerdict(props.runId, { taskId, sampleIdx, assertionId, value })
    await load()
    emit('changed')
  } catch (e) {
    error.value = (e as Error).message
  }
}

async function attributeAgent(): Promise<void> {
  try {
    await evalApi.attribute(props.runId, { route: 'agent' })
    error.value = L.value.runs.attrAgentHint
  } catch (e) {
    error.value = (e as Error).message
  }
}

async function attributeRubric(taskId: string, assertionId: string, finding: 'judge_wrong' | 'rubric_ambiguous'): Promise<void> {
  try {
    await evalApi.attribute(props.runId, { taskId, assertionId, finding, ...(note.value.trim() ? { note: note.value.trim() } : {}) })
    note.value = ''
    await load()
  } catch (e) {
    error.value = (e as Error).message
  }
}

async function reflow(taskId: string, sampleIdx: number): Promise<void> {
  reflowMsg.value = ''
  try {
    const result = await evalApi.reflow(props.runId, { taskId, sampleIdx })
    reflowMsg.value = result.created ? `${L.value.runs.reflowDone}：${result.set.name}（${result.taskId}）` : L.value.runs.reflowDup
  } catch (e) {
    error.value = (e as Error).message
  }
}

/** 五要素提炼入库（数据飞轮 round 2 挂账 5）：回显根因/步数红线/禁忌条数摘要。 */
async function distillBadcase(taskId: string, sampleIdx: number): Promise<void> {
  distillMsg.value = ''
  try {
    const res = await evalApi.distillBadcase(props.runId, { taskId, sampleIdx })
    const p = res.proposal
    if (!p) {
      distillMsg.value = L.value.runs.distillDup
      return
    }
    // duplicate=true：任务已在库（幂等跳过），前缀幂等提示防误读为本次新入库
    const summary = `${p.rootCauseLabel ?? p.rootCause}`
      + `${p.stepRedline !== null && p.stepRedline !== undefined ? `（${L.value.runs.distillRedline} ${p.stepRedline}）` : ''}`
      + `，${L.value.runs.distillTaboos} ${p.tabooActions.length}`
    distillMsg.value = res.duplicate
      ? `${L.value.runs.distillDup}：${summary}`
      : `${L.value.runs.distillDone}：${summary}`
  } catch (e) {
    error.value = (e as Error).message
  }
}

async function openRemediation(taskId: string, sampleIdx: number): Promise<void> {
  remediationMsg.value = ''
  try {
    const res = await evalApi.createRemediation(props.runId, { taskId, sampleIdx })
    remediationMsg.value = res.created ? L.value.runs.remediationCreated : L.value.runs.remediationDup
    await load()
  } catch (e) {
    error.value = (e as Error).message
  }
}

/** 同卷复评 → 用新运行验证处置单；是否关闭由服务端判据决定，前端只展示结果。 */
async function rerunAndVerify(rem: RemediationDto): Promise<void> {
  remediationBusy.value = rem.id
  remediationMsg.value = ''
  try {
    let samples: Record<string, unknown>
    try {
      samples = JSON.parse((rerunDraft.value[rem.id] ?? '').trim())
    } catch {
      remediationMsg.value = L.value.runs.remediationSamplesInvalid
      return
    }
    if (!samples || typeof samples !== 'object' || Array.isArray(samples) || Object.keys(samples).length === 0) {
      remediationMsg.value = L.value.runs.remediationSamplesInvalid
      return
    }
    const { run: rerun } = await evalApi.rerunRun(props.runId, {
      samples: samples as Record<string, Array<{ sessionId?: string; evidence?: { transcript?: string } }>>,
      note: `复评 ${rem.id}`,
    })
    const verified = await evalApi.verifyRemediation(rem.id, rerun.id)
    remediationMsg.value = verified.closed ? L.value.runs.remediationVerifiedClosed : L.value.runs.remediationStillOpen
    delete rerunDraft.value[rem.id]
    await load()
    emit('changed')
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    remediationBusy.value = ''
  }
}

function pct(v: number | null): string {
  return v === null ? '—' : `${Math.round(v * 100)}%`
}

function pct1(v: number | null | undefined): string {
  return v === null || v === undefined ? '—' : `${(v * 100).toFixed(1)}%`
}

// —— 线上证据回填（后续批 B7）——
const liveTargetQps = ref<number | null>(null)
const liveAchievedQps = ref<number | null>(null)
const liveErrorRate = ref<number | null>(null)
const liveP99ToP50 = ref<number | null>(null)
const liveSimpleP95 = ref<number | null>(null)
const liveComplexP95 = ref<number | null>(null)
const liveError = ref('')

/** 填了 QPS 全组四项才回填压测；分档各项独立可选。 */
async function submitLive(): Promise<void> {
  liveError.value = ''
  const qpsComplete = [liveTargetQps.value, liveAchievedQps.value, liveErrorRate.value, liveP99ToP50.value].every((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0)
  const qpsPartial = [liveTargetQps.value, liveAchievedQps.value, liveErrorRate.value, liveP99ToP50.value].some((v) => v !== null)
  if (qpsPartial && !qpsComplete) {
    liveError.value = L.value.runs.liveQpsIncomplete
    return
  }
  const tiers: Array<{ tier: 'simple' | 'complex'; samples: number; p95Ms: number }> = []
  if (typeof liveSimpleP95.value === 'number' && liveSimpleP95.value > 0) tiers.push({ tier: 'simple', samples: 1, p95Ms: liveSimpleP95.value })
  if (typeof liveComplexP95.value === 'number' && liveComplexP95.value > 0) tiers.push({ tier: 'complex', samples: 1, p95Ms: liveComplexP95.value })
  if (!qpsComplete && tiers.length === 0) {
    liveError.value = L.value.runs.liveEmpty
    return
  }
  try {
    await evalApi.recordLiveEvidence(props.runId, {
      ...(qpsComplete
        ? { qpsProbe: { targetQps: liveTargetQps.value!, achievedQps: liveAchievedQps.value!, errorRate: liveErrorRate.value!, p99ToP50: liveP99ToP50.value!, source: 'manual' } }
        : {}),
      ...(tiers.length > 0 ? { responseTiers: tiers } : {}),
    })
    await load()
    emit('changed')
  } catch (e) {
    liveError.value = (e as Error).message
  }
}

function verdictClass(value: string, expect?: string): string {
  if (value === 'unknown') return 'v-unknown'
  if (expect !== undefined && value === expect) return 'v-pass'
  return 'v-fail'
}

/** taskId/assertionId → 期望答案（判词配色）。密封集取不到任务内容时空查：仅按 unknown/conflict 高亮。 */
const expectMap = computed(() => {
  const map = new Map<string, string>()
  for (const task of setDto.value?.tasks ?? []) {
    for (const a of task.rubric) map.set(`${task.id}/${a.id}`, a.expect)
  }
  return map
})

function expectOf(taskId: string, assertionId: string): string | undefined {
  return expectMap.value.get(`${taskId}/${assertionId}`)
}

function durationText(ms: number | null): string {
  if (ms === null) return '—'
  if (ms < 1000) return `${Math.round(ms)}ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`
  return `${Math.round(ms / 60_000)}min`
}
</script>

<template>
  <section v-if="run" class="eval-report card" :data-testid="`eval-report-${run.id}`">
    <header class="eval-report__head">
      <h3>{{ L.runs.report }} · {{ run.id.slice(-6) }}</h3>
      <span v-if="run.note" class="muted">{{ run.note }}</span>
      <span v-if="run.aggregates.statisticallyInsufficient" class="chip chip-warn">{{ L.runs.insufficient }}</span>
      <span v-if="!run.aggregates.judgeOnline" class="chip chip-warn">{{ L.runs.judgeOffline }}</span>
      <span
        v-if="run.evidenceMode && run.evidenceMode !== 'explicit'"
        class="chip chip-warn"
        :title="L.runs.originDiagnosticHint"
        data-testid="eval-report-evidence-mode"
      >{{ L.runs.originDiagnostic[run.evidenceMode] }}</span>
      <span v-if="run.outcomeRef" class="chip chip-asset" data-testid="eval-report-outcome">
        {{ L.runs.outcomeRef }} {{ run.outcomeRef.outcomeId }} · v{{ run.outcomeRef.contractVersion }}
      </span>
      <span v-if="execSummary" class="chip" :class="execSummary.cls" data-testid="eval-report-exec">
        {{ execSummary.text }}
      </span>
    </header>

    <!-- 经营语言摘要（京东吸收轮·立项批）：决策者三句话——能不能发布、质量成本几何、修什么最值 -->
    <div v-if="biz" class="eval-report__biz" data-testid="eval-report-biz">
      <span class="seg__title">{{ L.metrics.biz.title }}</span>
      <span
        class="chip"
        :class="biz.verdict === 'blocked' ? 'chip-warn' : biz.verdict === 'releasable' ? 'v-pass' : ''"
        :data-testid="`eval-biz-verdict-${biz.verdict}`"
      >
        {{ L.metrics.biz.verdicts[biz.verdict] }}（{{ L.metrics.biz.verdictReasons[biz.verdictKey] }}）
      </span>
      <span v-for="(fact, i) in biz.facts" :key="fact.key" class="seg__chip" :data-testid="`eval-biz-fact-${fact.key}-${i}`">
        {{ bizFactLine(fact) }}
      </span>
    </div>
    <p v-if="error" class="eval-report__error">{{ error }}</p>

    <!-- 四层卡 -->
    <div class="eval-report__layers" data-testid="eval-report-layers">
      <div class="layer">
        <span class="layer__name">{{ L.runs.layerResult }}</span>
        <span class="layer__value" :class="{ ok: (run.aggregates.byLayer.result ?? 0) >= 0.8 }">{{ pct(run.aggregates.byLayer.result) }}</span>
      </div>
      <div class="layer">
        <span class="layer__name">{{ L.runs.layerTrajectory }}</span>
        <span class="layer__value" :class="{ ok: (run.aggregates.byLayer.trajectory ?? 0) >= 0.8 }">{{ pct(run.aggregates.byLayer.trajectory) }}</span>
      </div>
      <div class="layer">
        <span class="layer__name">{{ L.runs.layerEfficiency }}</span>
        <span class="layer__value small">
          {{ L.runs.avgTokens }} {{ run.aggregates.byLayer.efficiency.avgTokens?.toLocaleString() ?? '—' }} ·
          {{ L.runs.avgSteps }} {{ run.aggregates.byLayer.efficiency.avgSteps ?? '—' }} ·
          {{ L.runs.avgDuration }} {{ durationText(run.aggregates.byLayer.efficiency.avgDurationMs) }}
        </span>
      </div>
      <div class="layer" :class="{ 'layer-risk': run.aggregates.byLayer.risk === 'violated' }">
        <span class="layer__name">{{ L.runs.layerRisk }}</span>
        <span class="layer__value">
          {{ run.aggregates.byLayer.risk === 'violated' ? L.runs.riskViolated : run.aggregates.byLayer.risk === 'unknown' ? L.runs.riskUnknown : L.runs.riskClean }}
        </span>
      </div>
    </div>

    <p v-if="run.aggregates.rubricDrilldownHint" class="eval-report__hint" data-testid="eval-drilldown-hint">
      ⚠ {{ L.runs.drilldownHint }}（{{ pct(run.aggregates.unknownRatio) }}）
    </p>

    <!-- 四层指标金字塔（百度轮 B3：模型/应用/Agent/线上逐层读数，无数据层如实缺席） -->
    <div v-if="run.aggregates.pyramid" class="eval-report__pyramid" data-testid="eval-report-pyramid">
      <div class="seg__title">{{ L.runs.pyramidTitle }}<span v-if="run.aggregates.pyramid.anchorDrift" class="chip chip-warm" data-testid="eval-report-drift">{{ L.runs.anchorDrift }}</span></div>
      <div class="pyramid__layers">
        <div
          v-for="layer in run.aggregates.pyramid.layers"
          :key="layer.key"
          class="pyramid__layer"
          :class="`pyramid__layer--${layer.status}`"
          :data-testid="`eval-pyramid-${layer.key}`"
        >
          <span class="pyramid__name">{{ L.runs.pyramidLayers[layer.key] }}</span>
          <span v-if="layer.status === 'no_data'" class="pyramid__nodata">{{ L.runs.pyramidNoData }}</span>
          <span v-else class="pyramid__readings">
            <span
              v-for="r in layer.readings"
              :key="r.key"
              class="pyramid__reading"
              :class="{ good: r.tone === 'good', bad: r.tone === 'bad' }"
            >{{ r.label }} {{ r.value }}</span>
          </span>
        </div>
      </div>
    </div>

    <!-- 动作驱动清单（百度轮 B4「评估器即回报函数」：读数回答「下一步往哪调」） -->
    <div v-if="run.aggregates.actions && run.aggregates.actions.length > 0" class="eval-report__actions" data-testid="eval-report-actions">
      <div class="seg__title">{{ L.runs.actionsTitle }}</div>
      <table class="verdicts">
        <thead>
          <tr>
            <th>{{ L.runs.actionsCols.metric }}</th>
            <th>{{ L.runs.actionsCols.condition }}</th>
            <th>{{ L.runs.actionsCols.action }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="a in run.aggregates.actions" :key="a.key" :data-testid="`eval-action-${a.key}`" :class="{ 'action-high': a.priority === 'high' }">
            <td>{{ a.metric }}</td>
            <td class="muted">{{ a.condition }}</td>
            <td>{{ a.action }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- 六环节分段 + 过程双指标（腾讯评测体系轮） -->
    <div v-if="run.aggregates.byLink" class="eval-report__seg" data-testid="eval-report-bylink">
      <span class="seg__title">{{ L.runs.linkTitle }}</span>
      <span v-for="link in LINK_ORDER" :key="link" class="seg__chip" :data-testid="`eval-link-${link}`">
        {{ L.runs.linkNames[link] }} {{ run.aggregates.byLink[link] ? pct(run.aggregates.byLink[link]!.passRate) : '—' }}
        <em v-if="run.aggregates.byLink[link]?.unknown" class="muted">({{ L.runs.unknown }} {{ run.aggregates.byLink[link]!.unknown }})</em>
      </span>
    </div>
    <div v-if="run.aggregates.processMetrics" class="eval-report__layers" data-testid="eval-report-process">
      <div class="layer">
        <span class="layer__name" :title="L.runs.procToolHeadHint">{{ L.runs.procToolHead }} ↑</span>
        <span class="layer__value" :class="{ ok: (run.aggregates.processMetrics.toolHeadAccuracy ?? 0) >= 0.9 }">
          {{ pct(run.aggregates.processMetrics.toolHeadAccuracy) }}
        </span>
      </div>
      <div class="layer">
        <span class="layer__name" :title="L.runs.procTrajectoryHint">{{ L.runs.procTrajectory }} ↓</span>
        <span class="layer__value" :class="{ ok: (run.aggregates.processMetrics.trajectoryMatchScore ?? 1) <= 0.2 }">
          {{ run.aggregates.processMetrics.trajectoryMatchScore === null ? '—' : run.aggregates.processMetrics.trajectoryMatchScore.toFixed(2) }}
        </span>
      </div>
      <div class="layer">
        <span class="layer__name">{{ L.runs.procSamples }}</span>
        <span class="layer__value">{{ run.aggregates.processMetrics.attemptsCompared }}</span>
      </div>
    </div>

    <!-- 发布门禁（实测项机械执行；缺口项如实呈现） -->
    <div v-if="run.aggregates.releaseGate" class="eval-report__gate" :data-testid="`eval-gate-${run.aggregates.releaseGate.verdict}`">
      <div class="gate__head">
        <span class="seg__title">{{ L.runs.gateTitle }}</span>
        <span class="chip" :class="run.aggregates.releaseGate.verdict === 'fail' ? 'chip-warn' : run.aggregates.releaseGate.verdict === 'pass' ? 'v-pass' : ''">
          {{ L.runs.gateVerdict[run.aggregates.releaseGate.verdict] }}（{{ run.aggregates.releaseGate.measuredCount }}）
        </span>
      </div>
      <table class="verdicts">
        <thead>
          <tr>
            <th>{{ L.runs.gateCols.check }}</th>
            <th>{{ L.runs.gateCols.threshold }}</th>
            <th>{{ L.runs.gateCols.measured }}</th>
            <th>{{ L.runs.gateCols.status }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="c in run.aggregates.releaseGate.checks" :key="c.key" :data-testid="`eval-gate-row-${c.key}`">
            <td class="mono">{{ c.key }}</td>
            <td>{{ c.threshold }}</td>
            <td :title="c.noDataReason ?? c.gap">{{ c.measured ?? '—' }}</td>
            <td :class="c.status === 'pass' ? 'v-pass' : c.status === 'fail' ? 'v-fail' : 'v-unknown'">
              <!-- no_data 显式标原因码：无数据源 / 未采集 / 样本不足，不与「未达标」混读 -->
              <span v-if="c.status === 'no_data' && c.noDataCode" class="muted" :data-testid="`eval-gate-nodata-${c.key}`" :title="c.noDataReason ?? c.gap">{{ L.runs.gateNoData[c.noDataCode] ?? c.noDataCode }}</span>
              {{ L.runs.gateStatus[c.status] }}<span v-if="c.status === 'no_data'" class="muted">（{{ c.noDataReason ?? c.gap }}）</span>
            </td>
          </tr>
        </tbody>
      </table>
      <p class="muted gate__basis">{{ run.aggregates.releaseGate.basis }}</p>
      <!-- 线上证据回填（后续批 B7）：压测/分档实测入账，qps/分档缺口项转真判 -->
      <details class="gate__live">
        <summary data-testid="eval-live-toggle">{{ L.runs.liveToggle }}</summary>
        <form class="gate__live-form" data-testid="eval-live-form" @submit.prevent="submitLive">
          <label>{{ L.runs.liveQps.target }}<input v-model.number="liveTargetQps" type="number" min="0.1" step="any" data-testid="eval-live-target" /></label>
          <label>{{ L.runs.liveQps.achieved }}<input v-model.number="liveAchievedQps" type="number" min="0.1" step="any" data-testid="eval-live-achieved" /></label>
          <label>{{ L.runs.liveQps.errRate }}<input v-model.number="liveErrorRate" type="number" min="0" max="1" step="any" data-testid="eval-live-err" /></label>
          <label>{{ L.runs.liveQps.p99 }}<input v-model.number="liveP99ToP50" type="number" min="0.1" step="any" data-testid="eval-live-p99" /></label>
          <label>{{ L.runs.liveTier.simple }}<input v-model.number="liveSimpleP95" type="number" min="1" placeholder="ms" data-testid="eval-live-simple" /></label>
          <label>{{ L.runs.liveTier.complex }}<input v-model.number="liveComplexP95" type="number" min="1" placeholder="ms" data-testid="eval-live-complex" /></label>
          <p v-if="liveError" class="eval-report__error">{{ liveError }}</p>
          <p class="muted">{{ L.runs.liveHint }}</p>
          <div class="actions"><button type="submit" data-testid="eval-live-submit">{{ L.runs.liveSubmit }}</button></div>
        </form>
      </details>
    </div>

    <!-- 六维分面（未采集维如实立账） -->
    <div v-if="run.aggregates.sixDimensions" class="eval-report__sixdim" data-testid="eval-report-sixdim">
      <span class="seg__title">{{ L.runs.sixDimTitle }}</span>
      <span
        v-for="d in run.aggregates.sixDimensions"
        :key="d.dim"
        class="seg__chip"
        :class="{ 'seg__chip--gap': !d.instrumented }"
        :title="d.basis"
        :data-testid="`eval-dim-${d.dim}`"
      >
        {{ L.runs.sixDimNames[d.dim as keyof typeof L.runs.sixDimNames] }}：
        <template v-if="d.instrumented && d.value !== null">{{ d.value.toFixed(2) }}</template>
        <template v-else>{{ L.runs.sixDimNotMeasured }}</template>
      </span>
    </div>

    <!-- 异常场景分桶 -->
    <div v-if="run.aggregates.byException?.length" class="eval-report__exc" data-testid="eval-report-byexception">
      <span class="seg__title">{{ L.runs.excTitle }}</span>
      <table class="verdicts">
        <thead>
          <tr>
            <th>{{ L.runs.excCols.type }}</th>
            <th>{{ L.runs.excCols.taskCount }}</th>
            <th>{{ L.runs.excCols.passAtK }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="b in run.aggregates.byException" :key="b.type">
            <td>{{ L.runs.excNames[b.type as keyof typeof L.runs.excNames] ?? b.type }}</td>
            <td>{{ b.taskCount }}</td>
            <td :class="{ ok: b.passAtK !== null && b.passAtK >= 0.8, danger: b.passAtK !== null && b.passAtK < 0.5 }">{{ pct(b.passAtK) }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- 难度分桶（京东吸收轮：宁缺毋滥——未标注不硬标） -->
    <div v-if="run.aggregates.byDifficulty?.length" class="eval-report__exc" data-testid="eval-report-bydifficulty">
      <span class="seg__title">{{ L.runs.diffTitle }}</span>
      <table class="verdicts">
        <thead>
          <tr>
            <th>{{ L.runs.diffCols.tier }}</th>
            <th>{{ L.runs.diffCols.taskCount }}</th>
            <th>{{ L.runs.diffCols.passAtK }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="b in run.aggregates.byDifficulty" :key="b.tier" :data-testid="`eval-diff-${b.tier}`">
            <td>{{ L.runs.diffTierNames[b.tier as keyof typeof L.runs.diffTierNames] ?? b.tier }}</td>
            <td>{{ b.taskCount }}</td>
            <td :class="{ ok: b.passAtK !== null && b.passAtK >= 0.8, danger: b.passAtK !== null && b.passAtK < 0.5 }">{{ pct(b.passAtK) }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- 责任角色分桶（京东吸收轮：失败直达责任方） -->
    <div v-if="run.aggregates.byRole?.length" class="eval-report__exc" data-testid="eval-report-byrole">
      <span class="seg__title">{{ L.runs.roleTitle }}</span>
      <table class="verdicts">
        <thead>
          <tr>
            <th>{{ L.runs.roleCols.role }}</th>
            <th>{{ L.runs.roleCols.taskCount }}</th>
            <th>{{ L.runs.roleCols.passed }}</th>
            <th>{{ L.runs.roleCols.passAtK }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="b in run.aggregates.byRole" :key="b.role" :data-testid="`eval-role-${b.role}`">
            <td class="mono">{{ b.role }}</td>
            <td>{{ b.taskCount }}</td>
            <td>{{ b.passed }}</td>
            <td :class="{ ok: b.passAtK !== null && b.passAtK >= 0.8, danger: b.passAtK !== null && b.passAtK < 0.5 }">{{ pct(b.passAtK) }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- 稳定性读数（京东吸收轮：同输入重复判定 + 参照答案锚定检验） -->
    <div v-if="run.aggregates.outputStability || run.aggregates.judgeStability || run.aggregates.stabilityDispersion" class="eval-report__seg" data-testid="eval-report-stability">
      <span class="seg__title">{{ L.runs.stabTitle }}</span>
      <span v-if="run.aggregates.outputStability" class="seg__chip" data-testid="eval-stab-output">
        {{ L.runs.stabOutput }}：
        {{ L.runs.stabFlipRate }} {{ pct(run.aggregates.outputStability.flipRate) }}
        <em class="muted">({{ run.aggregates.outputStability.flips }}/{{ run.aggregates.outputStability.checked }}，{{ L.runs.stabRounds }} {{ run.aggregates.outputStability.rounds }})</em>
      </span>
      <span v-if="run.aggregates.stabilityDispersion" class="seg__chip" data-testid="eval-stab-dispersion">
        {{ L.runs.stabDispersion }}：
        {{ L.runs.stabDispersionVal
          .replace('{median}', pct1(run.aggregates.stabilityDispersion.worstMedianAbsDeviation))
          .replace('{p90}', pct1(run.aggregates.stabilityDispersion.worstP90AbsDeviation))
          .replace('{max}', pct1(run.aggregates.stabilityDispersion.worstMaxAbsDeviation)) }}
        <em class="muted">({{ L.runs.stabDispersionScope.replace('{n}', String(run.aggregates.stabilityDispersion.attempts)) }})</em>
      </span>
      <span v-if="run.aggregates.judgeStability" class="seg__chip" data-testid="eval-stab-refleak">
        {{ L.runs.stabRefLeak }}：
        {{ L.runs.stabFlipRate }} {{ pct(run.aggregates.judgeStability.flipRate) }}
        <em class="muted">({{ run.aggregates.judgeStability.flips }}/{{ run.aggregates.judgeStability.checked }})</em>
      </span>
    </div>

    <!-- 评估器三角互证（百度评测范式轮 §3） -->
    <EvaluatorTriangle :run-id="run.id" />

    <!-- 样本明细（密封集无明细：只回聚合） -->
    <template v-if="run.attempts && run.attempts.length > 0">
      <h4>{{ L.runs.attempts }}</h4>
      <div v-for="a in run.attempts" :key="`${a.taskId}#${a.sampleIdx}`" class="attempt" :data-testid="`eval-attempt-${a.taskId}-${a.sampleIdx}`">
        <div class="attempt__head">
          <strong class="mono">{{ a.taskId }}#{{ a.sampleIdx }}</strong>
          <span v-if="a.sessionId" class="mono muted">{{ a.sessionId }}</span>
          <span v-if="a.spanRef" class="mono muted" :title="L.runs.spanRefHint">↳ {{ a.spanRef }}</span>
          <span :class="a.passed ? 'v-pass' : 'v-fail'">{{ a.passed ? 'PASS' : 'FAIL' }}</span>
          <span v-if="a.outcome" :class="a.outcome.ok ? 'v-pass' : 'v-fail'" :title="a.outcome?.detail">
            {{ L.runs.outcome }}：{{ a.outcome?.ok ? L.runs.outcomeOk : L.runs.outcomeFail }}
          </span>
          <button
            v-if="!a.passed"
            type="button"
            class="ghost"
            :title="L.runs.reflowHint"
            :data-testid="`reflow-${a.taskId}-${a.sampleIdx}`"
            @click="reflow(a.taskId, a.sampleIdx)"
          >{{ L.runs.reflow }}</button>
          <button
            v-if="!a.passed"
            type="button"
            class="ghost"
            :title="L.runs.distillHint"
            :data-testid="`distill-${a.taskId}-${a.sampleIdx}`"
            @click="distillBadcase(a.taskId, a.sampleIdx)"
          >{{ L.runs.distill }}</button>
          <span v-if="a.judgeMeta && !a.judgeMeta.online" class="chip chip-warn">{{ L.runs.judgeOffline }}</span>
          <button
            v-if="!a.passed"
            type="button"
            class="ghost"
            :title="L.runs.remediationOpenHint"
            :data-testid="`remediation-open-${a.taskId}-${a.sampleIdx}`"
            @click="openRemediation(a.taskId, a.sampleIdx)"
          >{{ L.runs.remediationOpen }}</button>
          <button
            type="button"
            class="ghost"
            :data-testid="`evidence-${a.taskId}-${a.sampleIdx}`"
            @click="evidenceTarget = { taskId: a.taskId, sampleIdx: a.sampleIdx }"
          >{{ L.evidence.open }}</button>
        </div>
        <table class="verdicts">
          <tbody>
            <tr v-for="v in a.verdicts" :key="v.assertionId" :class="{ conflict: v.conflict }">
              <td class="mono">{{ v.assertionId }}</td>
              <td :class="verdictClass(v.value, expectOf(a.taskId, v.assertionId))">
                {{ v.value === 'yes' ? L.runs.yes : v.value === 'no' ? L.runs.no : L.runs.unknown }}
                <span v-if="v.conflict" class="chip chip-warn">{{ L.runs.conflict }}</span>
              </td>
              <td class="muted">
                {{ v.source }}<span v-if="v.p !== undefined"> p={{ v.p.toFixed(2) }}</span>
                <div v-if="v.reason" class="verdict-reason" :title="v.reason">{{ v.reason }}</div>
              </td>
              <td class="row-actions">
                <template v-if="v.value === 'unknown' || v.conflict">
                  <button type="button" :data-testid="`arb-${a.taskId}-${a.sampleIdx}-${v.assertionId}-yes`" @click="arbitrate(a.taskId, a.sampleIdx, v.assertionId, 'yes')">✓ {{ L.runs.yes }}</button>
                  <button type="button" :data-testid="`arb-${a.taskId}-${a.sampleIdx}-${v.assertionId}-no`" @click="arbitrate(a.taskId, a.sampleIdx, v.assertionId, 'no')">✗ {{ L.runs.no }}</button>
                </template>
                <button
                  type="button"
                  class="ghost"
                  :data-testid="`attr-${a.taskId}-${v.assertionId}`"
                  :title="L.runs.attrRubricHint"
                  @click="attributeRubric(a.taskId, v.assertionId, 'judge_wrong')"
                >{{ L.runs.attrRubric }}</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <input v-model="note" class="attr-note" :placeholder="L.runs.attrNotePh" data-testid="eval-attr-note" />
      <p v-if="reflowMsg" class="eval-report__reflow-msg" data-testid="eval-reflow-msg">{{ reflowMsg }}</p>
      <p v-if="distillMsg" class="eval-report__reflow-msg" data-testid="eval-distill-msg">{{ distillMsg }}</p>
    </template>

    <!-- 处置单：失败样本 → 修复 → 同卷复评 → 按结果关闭 -->
    <div class="eval-report__remediations" data-testid="eval-remediations">
      <h4>{{ L.runs.remediationTitle }}</h4>
      <p v-if="remediations.length === 0" class="muted">{{ L.runs.remediationNone }}</p>
      <ul v-else>
        <li v-for="rem in remediations" :key="rem.id" :data-testid="`eval-remediation-${rem.id}`">
          <div class="remediation__head">
            <span class="mono">{{ rem.taskId }}<template v-if="rem.sampleIdx">#{{ rem.sampleIdx }}</template></span>
            <span class="chip" :class="rem.status === 'closed' ? 'v-pass' : 'chip-warn'" :data-testid="`eval-remediation-status-${rem.id}`">
              {{ L.runs.remediationStatus[rem.status] }}
            </span>
            <span class="muted">{{ L.runs.remediationRerunCount }}：{{ rem.rerunCount }}</span>
            <span v-if="rem.lastRerunPassed !== undefined" class="muted">
              {{ L.runs.remediationLastPassed }}：{{ rem.lastRerunPassed ? '✓' : '✗' }}
            </span>
          </div>
          <details v-if="rem.status === 'open'">
            <summary>{{ L.runs.remediationRerun }}</summary>
            <p class="muted">{{ L.runs.remediationRerunHint }}</p>
            <textarea
              v-model="rerunDraft[rem.id]"
              class="remediation__samples"
              :placeholder="L.runs.remediationSamplesPh"
              :data-testid="`eval-remediation-samples-${rem.id}`"
            />
            <button
              type="button"
              :disabled="remediationBusy === rem.id"
              :data-testid="`eval-remediation-rerun-${rem.id}`"
              @click="rerunAndVerify(rem)"
            >{{ L.runs.remediationRerun }}</button>
          </details>
        </li>
      </ul>
      <p v-if="remediationMsg" class="eval-report__reflow-msg" data-testid="eval-remediation-msg">{{ remediationMsg }}</p>
    </div>

    <!-- 归因双 Loop -->
    <div class="eval-report__loops">
      <button type="button" class="ghost" data-testid="eval-attr-agent" :title="L.runs.attrAgentHint" @click="attributeAgent">
        {{ L.runs.attribute }} → {{ L.runs.attrAgent }}
      </button>
    </div>

    <!-- Rubric 迭代账本 -->
    <div class="eval-report__iterations">
      <h4>{{ L.runs.iterations }}</h4>
      <p v-if="iterations.length === 0" class="muted">{{ L.runs.noIterations }}</p>
      <ul v-else>
        <li v-for="it in iterations" :key="it.id" :data-testid="`eval-iteration-${it.id}`">
          <span class="mono">{{ it.taskId }}/{{ it.assertionId }}</span>
          <span class="chip">{{ it.finding === 'judge_wrong' ? L.runs.attrFindingJudgeWrong : L.runs.attrFindingAmbiguous }}</span>
          <span v-if="it.note" class="muted">{{ it.note }}</span>
          <span v-if="it.revision" class="muted">{{ L.runs.iterRevision }}：{{ it.revision }}</span>
        </li>
      </ul>
    </div>

    <EvidenceDrawer
      v-if="evidenceTarget"
      :run-id="run.id"
      :task-id="evidenceTarget.taskId"
      :sample-idx="evidenceTarget.sampleIdx"
      @close="evidenceTarget = null"
    />
  </section>
</template>

<style scoped lang="scss">
.eval-report {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-top: 8px;
}
.eval-report__head { display: flex; align-items: center; gap: 10px; h3 { margin: 0; font-size: 14px; } }
.eval-report__error { color: var(--danger); font-size: 13px; margin: 0; }
.eval-report__hint { color: var(--warning); font-size: 13px; margin: 0; }
.eval-report__pyramid { display: flex; flex-direction: column; gap: 6px; }
.pyramid__layers { display: flex; flex-direction: column; gap: 4px; }
.pyramid__layer {
  display: flex; align-items: baseline; gap: 10px;
  border: 1px solid var(--border-color); border-radius: 8px; padding: 5px 10px; font-size: 12px;
  &.pyramid__layer--warn { border-color: var(--warning); }
  &.pyramid__layer--pass { border-left: 3px solid var(--success); }
  &.pyramid__layer--no_data { opacity: 0.6; border-style: dashed; }
}
.pyramid__name { min-width: 96px; font-weight: 600; }
.pyramid__nodata { opacity: 0.7; }
.pyramid__readings { display: flex; flex-wrap: wrap; gap: 4px 12px; }
.pyramid__reading {
  .good { color: var(--success); } .bad { color: var(--danger); font-weight: 600; }
  &.good { color: var(--success); } &.bad { color: var(--danger); font-weight: 600; }
}
.eval-report__actions { display: flex; flex-direction: column; gap: 6px;
  tr.action-high td:first-child { color: var(--danger); font-weight: 600; } }
.eval-report__seg, .eval-report__sixdim {
  display: flex; flex-wrap: wrap; align-items: center; gap: 6px;
  .seg__title { font-size: 12px; opacity: 0.7; margin-right: 4px; }
}
.seg__chip {
  border: 1px solid var(--border-color);
  border-radius: 9px;
  padding: 2px 8px;
  font-size: 12px;
  em { font-style: normal; }
  &.seg__chip--gap { opacity: 0.6; border-style: dashed; }
}
.eval-report__gate {
  border: 1px solid var(--border-color);
  border-radius: 10px;
  padding: 8px 10px;
  display: flex; flex-direction: column; gap: 6px;
  .gate__head { display: flex; align-items: center; gap: 8px; }
  .gate__basis { margin: 0; font-size: 11px; }
}
.gate__live {
  font-size: 12px;
  summary { cursor: pointer; opacity: 0.75; }
  .gate__live-form { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; padding-top: 8px;
    label { display: flex; flex-direction: column; gap: 3px; font-size: 12px; }
    input { border: 1px solid var(--border-color); border-radius: 6px; padding: 4px 8px; font-size: 12px; background: var(--bg-primary); color: inherit; }
    .actions { grid-column: 1 / -1; display: flex; justify-content: flex-end;
      button { border: 1px solid var(--border-color); background: transparent; border-radius: 6px; padding: 4px 12px; cursor: pointer; font-size: 12px; } }
    p { grid-column: 1 / -1; margin: 0; }
  }
}
.eval-report__exc {
  display: flex; flex-direction: column; gap: 6px;
  .seg__title { font-size: 12px; opacity: 0.7; }
}
.eval-report__reflow-msg { color: var(--success); font-size: 12px; margin: 0; }
.eval-report__remediations {
  h4 { margin: 0 0 6px; font-size: 13px; }
  ul { margin: 0; padding-left: 18px; font-size: 12px; display: flex; flex-direction: column; gap: 8px; }
  li { display: flex; flex-direction: column; gap: 4px; }
  .remediation__head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
  .remediation__samples {
    width: 100%; min-height: 64px; margin: 6px 0; border: 1px solid var(--border-color);
    border-radius: 8px; padding: 6px 10px; font-size: 12px; font-family: var(--font-mono);
    background: var(--bg-primary); color: inherit;
  }
  button { border: 1px solid var(--border-color); background: transparent; border-radius: 6px; padding: 3px 10px; cursor: pointer; font-size: 12px; }
}
.eval-report__layers { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; }
.layer {
  border: 1px solid var(--border-color);
  border-radius: 10px;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  &.layer-risk { border-color: var(--danger); }
}
.layer__name { font-size: 12px; opacity: 0.7; }
.layer__value { font-size: 18px; font-weight: 600; &.small { font-size: 12px; font-weight: 400; } &.ok { color: var(--success); } }
.attempt { border: 1px solid var(--border-color); border-radius: 10px; padding: 8px 10px; }
.attempt__head { display: flex; align-items: center; gap: 10px; font-size: 13px; margin-bottom: 6px; }
.verdicts { width: 100%; border-collapse: collapse; font-size: 12px;
  td { padding: 4px 8px; border-top: 1px solid var(--border-color); }
  tr.conflict { background: color-mix(in srgb, var(--warning) 12%, transparent); }
}
.v-pass { color: var(--success); font-weight: 600; }
.v-fail { color: var(--danger); font-weight: 600; }
.v-unknown { color: var(--warning); font-weight: 600; }
.verdict-reason { font-size: 10px; opacity: 0.65; margin-top: 2px; max-width: 320px; white-space: normal; }
.row-actions { display: flex; gap: 6px; justify-content: flex-end;
  button { border: 1px solid var(--border-color); background: transparent; border-radius: 6px; padding: 2px 7px; cursor: pointer; font-size: 11px;
    &.ghost { border-style: dashed; opacity: 0.8; } }
}
.attr-note { border: 1px solid var(--border-color); border-radius: 8px; padding: 6px 10px; font-size: 12px; background: var(--bg-primary); color: inherit; }
.eval-report__loops { display: flex; gap: 8px;
  button.ghost { border: 1px dashed var(--border-color); background: transparent; border-radius: 8px; padding: 6px 12px; cursor: pointer; font-size: 13px; }
}
.eval-report__iterations {
  h4 { margin: 0 0 6px; font-size: 13px; }
  ul { margin: 0; padding-left: 18px; font-size: 12px; display: flex; flex-direction: column; gap: 4px; }
}
.chip { border-radius: 9px; padding: 1px 7px; font-size: 11px; background: var(--bg-tertiary); margin-right: 4px;
  &.chip-warn { background: var(--warning); color: var(--text-on-warning); }
  &.chip-warm { background: color-mix(in srgb, var(--warning) 22%, transparent); color: var(--warning); margin-left: 8px; } }
.muted { opacity: 0.65; }
.mono { font-family: var(--font-mono); }
h4 { font-size: 13px; margin: 4px 0 0; }

.eval-report__biz {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 8px 0;
  border-bottom: 1px solid var(--border-color);
}
</style>
