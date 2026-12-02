<!-- overlay/custom/client/governance/components/FdeMaturitySection.vue -->
<!-- FDE 内部自评（批三 Task 4，规格 D1/D7/D8）：公告版 5 域 18 项逐项填证据引用、
     选申报等级、写理由后人署名提交；展示服务端重算的逐项可用性三态与历史自评。
     纪律：
     - 内部自评，不是官方认证：不输出汇总评分/展示性标识；等级只申报不对照评分线。
     - 证据引用前端只做换行/半角全角逗号/半角全角分号切分与 trim，合法性与
       availability 一律由服务端判定，客户端不冒报可用性。
     - 功能门关闭（FdeSelfAssessmentDisabledError）整段不渲染，不显示报错；提交阶段暴露同样隐藏。
     - rationale ≥50 字前端提示并拦截（服务端同口径 422 兜底）；422 problems 逐条展示。 -->
<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { humanDateTime } from '@/custom/ia2/format'
import {
  ApiError,
  FdeSelfAssessmentDisabledError,
  fetchFdeAssessments,
  fetchFdeMaturity,
  newAssessmentId,
  submitFdeAssessment,
  type FdeAssessmentDto,
  type FdeCatalogDto,
  type FdeEvidenceAvailability,
  type FdeMaturityRead,
} from '@/custom/governance/api/fde-maturity'

const HISTORY_LIMIT = 20

const gateOff = ref(false)
const catalog = ref<FdeCatalogDto | null>(null)
const latest = ref<FdeAssessmentDto | null>(null)
const history = ref<FdeAssessmentDto[]>([])
const loading = ref(false)
const loadError = ref('')
/** 历史自评读取失败单独一列：不覆盖目录错误，反之亦然。 */
const historyError = ref('')

/** 同一表单重试复用同一个幂等键；提交成功后换新。 */
const formId = ref(newAssessmentId())
const levelChoice = ref('')
const rationale = ref('')
const refsByKey = ref<Record<string, string>>({})
const busy = ref(false)
const submitError = ref('')
const submitProblems = ref<string[]>([])
const actionMsg = ref('')

const AVAILABILITY_LABEL: Record<FdeEvidenceAvailability, string> = {
  available: '可用',
  missing: '缺失',
  unavailable: '不可读',
}

const refPlaceholder = '证据引用，每行一条：task:<id> / outcome:<id> / eval:<id> / evidence:<taskId>:<evidenceId>；裸 URL 不算'

/** 按换行、半角/全角逗号、半角/全角分号切分，trim 后去空。合法性（四类前缀）交给服务端 422。 */
function splitRefs(raw: string): string[] {
  return raw
    .split(/[\n,，;；]/)
    .map((part) => part.trim())
    .filter(Boolean)
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

/** 按域 key 分组；显示名取 domains 的 key→name 映射（wire shape：item.domain=域 key）。 */
const groups = computed(() => {
  const data = catalog.value
  if (!data) return []
  return data.domains
    .map((domain) => ({
      key: domain.key,
      name: domain.name,
      items: data.items.filter((item) => item.domain === domain.key),
    }))
    .filter((group) => group.items.length > 0)
})

const selectedLevel = computed(() => {
  if (levelChoice.value === '') return null
  return catalog.value?.levels.find((lv) => String(lv.level) === levelChoice.value) ?? null
})

const claimedLevel = computed<number | null>(() => {
  if (levelChoice.value === '') return null
  const n = Number(levelChoice.value)
  return Number.isInteger(n) ? n : null
})

/** 按 Unicode 码点计字，与服务端 rationale 下限同口径。 */
const rationaleLength = computed(() => Array.from(rationale.value.trim()).length)

const levelLabel = (level: number | null): string => (level == null ? '不申报' : `L${level}`)

function itemName(key: string): string {
  return catalog.value?.items.find((item) => item.key === key)?.name ?? key
}

function availabilityLabel(value: FdeEvidenceAvailability): string {
  return AVAILABILITY_LABEL[value] ?? value
}

function availableCount(assessment: FdeAssessmentDto): number {
  return assessment.itemEvidence.filter((entry) => entry.availability === 'available').length
}

function availabilityCounts(assessment: FdeAssessmentDto): Record<FdeEvidenceAvailability, number> {
  const counts: Record<FdeEvidenceAvailability, number> = { available: 0, missing: 0, unavailable: 0 }
  for (const entry of assessment.itemEvidence) {
    if (entry.availability in counts) counts[entry.availability] += 1
  }
  return counts
}

const latestCounts = computed(() => (latest.value ? availabilityCounts(latest.value) : null))

/** 目录载入时补齐 18 项输入框键；重新载入保留已填内容。 */
function applyMaturity(read: FdeMaturityRead): void {
  catalog.value = read.catalog
  latest.value = read.latest
  const next: Record<string, string> = {}
  for (const item of read.catalog.items) next[item.key] = refsByKey.value[item.key] ?? ''
  refsByKey.value = next
}

function resetForm(): void {
  rationale.value = ''
  levelChoice.value = ''
  formId.value = newAssessmentId()
  const next: Record<string, string> = {}
  for (const item of catalog.value?.items ?? []) next[item.key] = ''
  refsByKey.value = next
}

async function load(): Promise<void> {
  if (loading.value) return
  loading.value = true
  loadError.value = ''
  historyError.value = ''
  try {
    const [maturity, assessments] = await Promise.allSettled([
      fetchFdeMaturity(),
      fetchFdeAssessments(HISTORY_LIMIT),
    ])
    for (const result of [maturity, assessments]) {
      if (result.status === 'rejected' && result.reason instanceof FdeSelfAssessmentDisabledError) {
        gateOff.value = true
        return
      }
    }
    // 先记录历史结果再抛目录错误：两个失败面分列展示，互不覆盖。
    if (assessments.status === 'fulfilled') history.value = assessments.value
    else historyError.value = `历史自评加载失败：${errorText(assessments.reason)}`
    if (maturity.status === 'rejected') throw maturity.reason
    applyMaturity(maturity.value)
  } catch (err) {
    if (err instanceof FdeSelfAssessmentDisabledError) gateOff.value = true
    else loadError.value = errorText(err)
  } finally {
    loading.value = false
  }
}

/** 提交成功后的重读：失败不抹掉已签署结果（成功消息保留，错误单列）。 */
async function refresh(): Promise<void> {
  const [maturity, assessments] = await Promise.allSettled([
    fetchFdeMaturity(),
    fetchFdeAssessments(HISTORY_LIMIT),
  ])
  for (const result of [maturity, assessments]) {
    if (result.status === 'rejected' && result.reason instanceof FdeSelfAssessmentDisabledError) {
      gateOff.value = true
      return
    }
  }
  if (maturity.status === 'fulfilled') {
    applyMaturity(maturity.value)
    loadError.value = ''
  } else if (!(maturity.reason instanceof FdeSelfAssessmentDisabledError)) {
    loadError.value = errorText(maturity.reason)
  }
  if (assessments.status === 'fulfilled') {
    history.value = assessments.value
    historyError.value = ''
  } else if (!(assessments.reason instanceof FdeSelfAssessmentDisabledError)) {
    historyError.value = `历史自评加载失败：${errorText(assessments.reason)}`
  }
}

async function submit(): Promise<void> {
  if (!catalog.value || busy.value) return
  submitError.value = ''
  submitProblems.value = []
  actionMsg.value = ''

  const text = rationale.value.trim()
  if (rationaleLength.value < 50) {
    submitError.value = '自评输入不完整'
    submitProblems.value = [`自评理由至少 50 字（当前 ${rationaleLength.value} 字）——写出证据与申报等级的对应关系，不写空泛结论`]
    return
  }

  busy.value = true
  try {
    const result = await submitFdeAssessment({
      assessmentId: formId.value,
      itemEvidence: catalog.value.items.map((item) => ({
        itemKey: item.key,
        refs: splitRefs(refsByKey.value[item.key] ?? ''),
      })),
      claimedLevel: claimedLevel.value,
      rationale: text,
    })
    latest.value = result.assessment
    actionMsg.value = result.replayed
      ? `同一次自评已存在（${result.assessment.assessmentId}），服务端重放未重复落账`
      : `自评已签署（${result.assessment.assessmentId}，签署人 ${result.assessment.signedBy}）`
    resetForm()
    await refresh()
  } catch (err) {
    // 提交阶段才暴露门关（例如中途关闸）：与 load 一致整段隐藏，不显示报错。
    if (err instanceof FdeSelfAssessmentDisabledError) {
      gateOff.value = true
      return
    }
    if (err instanceof ApiError) {
      submitError.value = err.message
      submitProblems.value = err.problems.length ? err.problems : []
    } else {
      submitError.value = errorText(err)
    }
  } finally {
    busy.value = false
  }
}

onMounted(() => void load())
</script>

<template>
  <section v-if="!gateOff" class="fdm" data-testid="fde-maturity">
    <div class="fdm__bar">
      <h3 class="fdm__title">FDE 能力成熟度内部自评</h3>
      <button type="button" class="fdm__btn" :disabled="loading" data-testid="fde-refresh" @click="load()">
        {{ loading ? '加载中…' : '刷新' }}
      </button>
    </div>
    <p class="fdm__sub">
      内部自评，不是官方认证。按公告版 5 域 18 项逐项填写证据引用并写理由；等级是自我申报，
      页面不生成汇总评分，也不做任何展示性标识。
    </p>

    <p v-if="loadError" class="fdm__err" data-testid="fde-load-error">{{ loadError }}</p>
    <p v-if="historyError" class="fdm__err" data-testid="fde-history-error">{{ historyError }}</p>

    <template v-if="catalog">
      <!-- 自评表单 -->
      <div class="fdm__form">
        <div v-for="group in groups" :key="group.key" class="fdm__domain" data-testid="fde-domain">
          <h4 class="fdm__domain-title">{{ group.name }}</h4>
          <div
            v-for="item in group.items" :key="item.key"
            class="fdm__item" :data-testid="`fde-item-${item.key}`"
          >
            <div class="fdm__itemhead">
              <span class="fdm__itemname">{{ item.name }}</span>
              <code class="fdm__key">{{ item.key }}</code>
            </div>
            <textarea
              v-model="refsByKey[item.key]" rows="2" class="fdm__refs"
              :aria-label="item.name + ' 证据引用'"
              :placeholder="refPlaceholder"
            />
          </div>
        </div>

        <div class="fdm__levelrow">
          <label class="fdm__label" for="fde-level-select">申报等级</label>
          <select id="fde-level-select" v-model="levelChoice" class="fdm__select" data-testid="fde-level-select">
            <option value="">不申报（只保存差距记录）</option>
            <option
              v-for="lv in catalog.levels" :key="lv.level"
              :value="String(lv.level)" :title="lv.definition"
            >{{ 'L' + lv.level }}</option>
          </select>
          <span v-if="selectedLevel" class="fdm__leveldef">{{ selectedLevel.definition }}</span>
        </div>

        <label class="fdm__label" for="fde-rationale">自评理由（{{ rationaleLength }}/50 字）</label>
        <textarea
          id="fde-rationale" v-model="rationale" rows="3" class="fdm__rationale"
          placeholder="写下证据与申报等级的对应关系（trim 后至少 50 字；服务端同口径兜底）"
          data-testid="fde-rationale"
        />

        <div class="fdm__actions">
          <button
            type="button" class="fdm__btn fdm__btn--primary" :disabled="busy"
            data-testid="fde-submit" @click="submit()"
          >{{ busy ? '提交中…' : '签署并提交自评' }}</button>
          <span v-if="actionMsg" class="fdm__msg" data-testid="fde-action-msg">{{ actionMsg }}</span>
        </div>

        <div v-if="submitError || submitProblems.length" class="fdm__err" data-testid="fde-error">
          <div v-if="submitError">{{ submitError }}</div>
          <ul v-if="submitProblems.length" class="fdm__problems">
            <li v-for="(problem, idx) in submitProblems" :key="idx">{{ problem }}</li>
          </ul>
        </div>
      </div>

      <!-- 最近一次自评：服务端重算的三态 -->
      <div v-if="latest" class="fdm__latest" data-testid="fde-latest">
        <h4 class="fdm__section-title">最近一次自评</h4>
        <p class="fdm__meta">
          {{ latest.signedBy }} · {{ humanDateTime(latest.signedAt) }} ·
          申报等级 {{ levelLabel(latest.claimedLevel) }} ·
          证据可用 {{ latestCounts?.available ?? 0 }} / {{ latest.itemEvidence.length }} 项
          <template v-if="latestCounts && (latestCounts.missing || latestCounts.unavailable)">
            （缺失 {{ latestCounts.missing }} · 不可读 {{ latestCounts.unavailable }}）
          </template>
        </p>
        <p class="fdm__rationale-text">理由：{{ latest.rationale }}</p>
        <ul class="fdm__evlist">
          <li
            v-for="entry in latest.itemEvidence" :key="entry.itemKey"
            class="fdm__ev" :class="`fdm__ev--${entry.availability}`"
            :data-testid="`fde-latest-item-${entry.itemKey}`"
          >
            <span class="fdm__evname">{{ itemName(entry.itemKey) }}</span>
            <span class="fdm__evstate">{{ availabilityLabel(entry.availability) }}</span>
            <span v-if="entry.availability === 'unavailable' && entry.detail" class="fdm__evdetail">
              {{ entry.detail }}
            </span>
            <span class="fdm__evrefs">证据 {{ entry.refs.length }} 条</span>
          </li>
        </ul>
      </div>

      <!-- 历史自评 -->
      <div class="fdm__history" data-testid="fde-history">
        <h4 class="fdm__section-title">历史自评（最近 {{ HISTORY_LIMIT }} 条）</h4>
        <p v-if="history.length === 0" class="fdm__empty">暂无自评记录</p>
        <ul v-else class="fdm__histlist">
          <li
            v-for="row in history" :key="row.assessmentId"
            class="fdm__histrow" :data-testid="`fde-history-row-${row.assessmentId}`"
          >
            <span class="fdm__histlevel">{{ levelLabel(row.claimedLevel) }}</span>
            <span>{{ row.signedBy }}</span>
            <span class="fdm__histtime">{{ humanDateTime(row.signedAt) }}</span>
            <span class="fdm__histcount">可用 {{ availableCount(row) }} / {{ row.itemEvidence.length }} 项</span>
          </li>
        </ul>
      </div>
    </template>
  </section>
</template>

<style scoped lang="scss">
.fdm { display: flex; flex-direction: column; gap: 10px; border: 1px solid var(--border-color); border-radius: 10px; padding: 10px 12px; background: var(--bg-primary); flex-shrink: 0; }
.fdm__bar { display: flex; align-items: center; gap: 8px; }
.fdm__title { margin: 0; font-size: 14px; }
.fdm__btn { font-size: 12px; padding: 2px 9px; border: 1px solid var(--border-color); border-radius: 4px; background: none; cursor: pointer; }
.fdm__btn--primary { background: var(--accent-primary); color: var(--text-on-accent); border-color: transparent; }
.fdm__btn:disabled { opacity: 0.45; cursor: not-allowed; }
.fdm__bar .fdm__btn { margin-left: auto; }
/* 边界声明条与状态行：底色由主题 token 混合生成，前景用 text-primary——
   固定浅色底 + text-muted 在深色主题只有约 2.5:1（终审实测）。 */
.fdm__sub { margin: 0; font-size: 12px; color: var(--text-primary); background: color-mix(in srgb, var(--warning) 18%, var(--bg-primary)); border-radius: 6px; padding: 4px 8px; }
.fdm__err { color: var(--danger); font-size: 12px; }
.fdm__problems { margin: 2px 0 0; padding-left: 18px; }
.fdm__form { display: flex; flex-direction: column; gap: 8px; }
.fdm__domain { border: 1px solid var(--border-color); border-radius: 8px; padding: 6px 8px; display: flex; flex-direction: column; gap: 6px; }
.fdm__domain-title { margin: 0; font-size: 12.5px; }
.fdm__item { display: flex; flex-direction: column; gap: 2px; }
.fdm__itemhead { display: flex; align-items: baseline; gap: 6px; }
.fdm__itemname { font-size: 12px; }
.fdm__key { font-size: 10.5px; opacity: 0.6; }
.fdm__refs { width: 100%; resize: vertical; font-size: 11.5px; font-family: inherit; border: 1px solid var(--border-color); border-radius: 4px; padding: 3px 6px; box-sizing: border-box; }
/* 表单控件显式取主题前景/背景：全局只设 color，深色主题下原生控件白底浅字（走查实测 1.3:1）。 */
.fdm__refs, .fdm__rationale, .fdm__select { background: var(--bg-secondary); color: var(--text-primary); }
.fdm__select { border: 1px solid var(--border-color); border-radius: 4px; padding: 2px 6px; font-size: 12px; }
.fdm__levelrow { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.fdm__label { font-size: 11.5px; color: var(--text-secondary); }
.fdm__leveldef { font-size: 11px; color: var(--text-muted); flex-basis: 100%; }
.fdm__rationale { width: 100%; resize: vertical; font-size: 12px; font-family: inherit; border: 1px solid var(--border-color); border-radius: 4px; padding: 3px 6px; box-sizing: border-box; }
.fdm__actions { display: flex; align-items: center; gap: 8px; }
.fdm__msg { font-size: 11.5px; color: var(--text-secondary); }
.fdm__section-title { margin: 0 0 4px; font-size: 12.5px; }
.fdm__latest, .fdm__history { border-top: 1px dashed var(--border-color); padding-top: 8px; display: flex; flex-direction: column; gap: 4px; }
.fdm__meta { margin: 0; font-size: 11.5px; color: var(--text-secondary); }
.fdm__rationale-text { margin: 0; font-size: 11.5px; opacity: 0.8; }
.fdm__evlist, .fdm__histlist { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 3px; }
.fdm__ev { display: flex; align-items: baseline; gap: 8px; font-size: 11.5px; padding: 1px 4px; border-radius: 4px; }
.fdm__ev--missing { background: color-mix(in srgb, var(--danger) 12%, var(--bg-primary)); font-weight: 600; }
.fdm__ev--unavailable { background: color-mix(in srgb, var(--warning) 16%, var(--bg-primary)); }
.fdm__evname { min-width: 150px; }
.fdm__evstate { font-weight: 600; }
.fdm__ev--available .fdm__evstate { color: var(--success); }
/* 状态文字统一取 text-primary：danger/warning 压在同色混合底上浅色主题仅约 2.2–4.5:1；
   状态区分由底色与中文标签承担，不牺牲可读性。 */
.fdm__ev--missing .fdm__evstate { color: var(--text-primary); }
.fdm__ev--unavailable .fdm__evstate { color: var(--text-primary); }
.fdm__evdetail { font-family: monospace; font-size: 10.5px; opacity: 0.85; }
.fdm__evrefs { margin-left: auto; opacity: 0.6; }
.fdm__histrow { display: flex; gap: 10px; font-size: 11.5px; }
.fdm__histlevel { font-weight: 600; min-width: 48px; }
.fdm__histtime { opacity: 0.7; }
.fdm__histcount { margin-left: auto; opacity: 0.7; }
.fdm__empty { margin: 0; font-size: 11.5px; color: var(--text-muted); }
</style>
