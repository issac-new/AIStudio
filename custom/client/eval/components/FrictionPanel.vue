<!-- overlay/custom/client/eval/components/FrictionPanel.vue
     会话摩擦分析面板（Task 8）：选择会话 → 确认模型使用 → 运行分析 →
     干预/分层双轴计数与产物（knowledge/proposal/manual）呈现 → 改进实验链接。
     数据源 /api/harness/friction/*（friction-api.ts）。纪律：
       - 未勾 confirmModelUse 不发 analyze（fail-closed，服务端同样拒绝）；
       - 模型披露在授权前可见；服务端未随列表带 modelDisclosure 时显示配置提示，不冒充；
       - 会话源缺席走 available:false 降级文案，不冒充 0 会话；
       - 结果直接消费 DTO 计数，客户端不重新推导分类或百分比；
       - 候选发现（L034）是人触发的只读面：只置顶与标记，不自动勾选、不改授权状态。 -->
<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink } from 'vue-router'
import { frictionApi, type FrictionAnalysisOutputDto, type FrictionAnalysisRecordDto, type FrictionDiscoverOkDto, type FrictionInterventionTypeDto, type FrictionModelDisclosureDto, type FrictionProblemLayerDto, type FrictionSessionRowDto, type FrictionSessionSourceDto } from '@/custom/eval/friction-api'
import { evalMessages } from '@/custom/eval/i18n'

const i18nCtx = useI18n()
const isZh = computed(() => String((i18nCtx as { locale?: { value?: string } })?.locale?.value ?? 'zh').startsWith('zh'))
const L = computed(() => (isZh.value ? evalMessages.zh.eval : evalMessages.en.eval))

// —— 选择与授权 ——
const source = ref<FrictionSessionSourceDto>('studio')
const profile = ref('')
const rows = ref<FrictionSessionRowDto[]>([])
const available = ref<boolean | null>(null)
const unavailableNote = ref('')
const modelDisclosure = ref<FrictionModelDisclosureDto | null>(null)
const loading = ref(false)
const selected = ref<string[]>([])
const consented = ref(false)
const running = ref(false)

// —— 结果与错误 ——
const result = ref<FrictionAnalysisRecordDto | null>(null)
const error = ref('')
const errorCode = ref('')
const errorAnalysisId = ref('')
const consentError = ref('')

// —— 候选发现（L034 实施批）：人触发、只读；候选只置顶与标记，进入分析仍须人勾选并确认模型 ——
const DISCOVER_DAYS = 7
const discovering = ref(false)
const discovery = ref<FrictionDiscoverOkDto | null>(null)
const discoverError = ref('')

async function load(): Promise<void> {
  loading.value = true
  unavailableNote.value = ''
  try {
    const res = await frictionApi.listSessions({
      source: source.value,
      ...(source.value === 'profile' && profile.value.trim() !== '' ? { profile: profile.value.trim() } : {}),
    })
    // 判别式用显式全等（strictNullChecks 关闭时真值判别在 else 支不收窄，tsc 6.0.3 实测）
    if (res.available === true) {
      available.value = true
      rows.value = res.rows
      // 服务端未随列表披露模型身份时保持 null → 模板走配置提示文案，不显示空白冒充
      modelDisclosure.value = res.modelDisclosure ?? null
    } else {
      available.value = false
      rows.value = []
      modelDisclosure.value = null
      unavailableNote.value = res.note ?? ''
    }
  } catch (e) {
    available.value = null
    rows.value = []
    error.value = (e as Error).message
    errorCode.value = (e as { code?: string }).code ?? ''
    errorAnalysisId.value = ''
  } finally {
    loading.value = false
  }
}

// studio 源挂载即加载；profile 源等名称输入非空再加载（空名请求只会 400）
onMounted(load)
watch(source, () => {
  selected.value = []
  result.value = null
  consentError.value = ''
  discovery.value = null
  discoverError.value = ''
  if (source.value === 'studio' || profile.value.trim() !== '') void load()
  else { rows.value = []; available.value = null; modelDisclosure.value = null }
})
watch(() => profile.value.trim(), (p, prev) => {
  if (source.value !== 'profile' || p === prev || p === '') return
  void load()
})

async function run(): Promise<void> {
  consentError.value = ''
  error.value = ''
  errorCode.value = ''
  errorAnalysisId.value = ''
  if (selected.value.length === 0) {
    error.value = L.value.friction.noSession
    return
  }
  // 写面 fail-closed：未确认模型使用本地拒绝，不发请求（服务端 422/403 双保险）
  if (!consented.value) {
    consentError.value = L.value.friction.consentError
    return
  }
  running.value = true
  try {
    result.value = await frictionApi.analyze({
      source: source.value,
      profile: profile.value.trim() !== '' ? profile.value.trim() : null,
      sessionIds: [...selected.value],
      confirmModelUse: true,
    })
  } catch (e) {
    error.value = (e as Error).message
    errorCode.value = (e as { code?: string }).code ?? ''
    errorAnalysisId.value = (e as { analysisId?: string }).analysisId ?? ''
  } finally {
    running.value = false
  }
}

// 双轴行：只渲染有计数的键；unclassified 零值也不隐藏（漏分类是诚实性信号，只计一次）
const interventionKeys = computed<FrictionInterventionTypeDto[]>(() => {
  const counts = result.value?.interventionCounts
  if (!counts) return []
  return (Object.keys(counts) as FrictionInterventionTypeDto[]).filter(k => counts[k] > 0 || k === 'unclassified')
})
const layerKeys = computed<FrictionProblemLayerDto[]>(() => {
  const counts = result.value?.layerCounts
  if (!counts) return []
  return (Object.keys(counts) as FrictionProblemLayerDto[]).filter(k => counts[k] > 0 || k === 'unclassified')
})

// 候选发现：只读 GET，不改 consented/selected；源缺席走 available:false 降级文案，不冒充 0 候选
async function discover(): Promise<void> {
  discoverError.value = ''
  discovering.value = true
  try {
    const res = await frictionApi.discover({
      source: source.value,
      ...(source.value === 'profile' && profile.value.trim() !== '' ? { profile: profile.value.trim() } : {}),
      days: DISCOVER_DAYS,
    })
    if (res.available === true) {
      discovery.value = res
    } else {
      discovery.value = null
      discoverError.value = res.note ? `${L.value.friction.unavailable}：${res.note}` : L.value.friction.unavailable
    }
  } catch (e) {
    discovery.value = null
    discoverError.value = (e as Error).message
  } finally {
    discovering.value = false
  }
}

// 一键勾选候选：并入已选（去重），不替换用户已勾的会话
function selectCandidates(): void {
  const ids = (discovery.value?.candidates ?? []).map(c => c.sessionId)
  selected.value = [...new Set([...selected.value, ...ids])]
}

// 摘要行：读数全部来自服务端 DTO，客户端只替换占位符；跳过/截断为 0 时不出现对应句
function summaryParts(d: FrictionDiscoverOkDto): string[] {
  const t = L.value.friction
  const fill = (s: string, m: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k: string) => String(m[k] ?? ''))
  const parts = [fill(t.discoverSummary, { days: d.days, total: d.total, scanned: d.scanned })]
  if (d.skipped > 0) parts.push(fill(t.discoverSkipped, { skipped: d.skipped }))
  if (d.truncated) parts.push(fill(t.discoverTruncated, { maxSessions: d.scanned + d.skipped }))
  parts.push(fill(t.discoverCandidates, { n: d.candidates.length }))
  return parts
}

// 摘要句分隔：中文用全角分号，英文用半角分号加空格（随 locale，不混排）
function summaryText(d: FrictionDiscoverOkDto): string {
  return summaryParts(d).join(isZh.value ? '；' : '; ')
}

function badgeLabel(score: number): string {
  return L.value.friction.candidateBadge.replace('{score}', String(score))
}

// 产物条目 testid：优先 pathOrProposalId（id 或路径），无则退回 action/kind
function outputKey(o: FrictionAnalysisOutputDto): string {
  return o.pathOrProposalId || o.action || o.kind
}
function isProposal(o: FrictionAnalysisOutputDto): boolean {
  return o.action === 'proposal' && !!o.pathOrProposalId
}

// 出站文案归一（2026-12-02 挂账）：action 是固定词表，客户端按 locale 本地化；
// 未知值原样回显不炸（?? action 兜底）。reason 是自由事实串，保留服务端原文作
// 次要详情（前缀微标签=reasonHint）；会话 title 等用户数据保持原样是有意口径，不翻译。
function actionLabel(action: string): string {
  const table = L.value.friction.actions as Record<string, string>
  return table[action] ?? action
}
</script>

<template>
  <section class="eval-friction" data-testid="eval-friction">
    <header class="eval-friction__head">
      <div>
        <h2>{{ L.friction.title }}</h2>
        <p class="muted">{{ L.friction.sub }}</p>
      </div>
    </header>

    <!-- ① 会话来源 -->
    <div class="eval-friction__bar">
      <label>
        <span class="muted">{{ L.friction.source }}</span>
        <select v-model="source" data-testid="eval-friction-source">
          <option value="studio">{{ L.friction.sourceStudio }}</option>
          <option value="profile">{{ L.friction.sourceProfile }}</option>
        </select>
      </label>
      <!-- ② profile 源才显示名称输入 -->
      <input
        v-if="source === 'profile'"
        v-model.trim="profile"
        type="text"
        :placeholder="L.friction.profilePh"
        data-testid="eval-friction-profile"
      >
    </div>

    <!-- ⑨ 源缺席降级：显示 note，不冒充 0 会话 -->
    <p v-if="available === false" class="eval-view__error" data-testid="eval-friction-unavailable">
      {{ L.friction.unavailable }}{{ unavailableNote ? `：${unavailableNote}` : '' }}
    </p>
    <p v-else-if="available === true && rows.length === 0" class="muted" data-testid="eval-friction-empty">{{ L.friction.empty }}</p>

    <!-- ④ 模型披露（授权前可见）；服务端未披露时显示配置提示，不显示空白冒充 -->
    <p class="eval-friction__models">
      <span class="muted">{{ L.friction.models }}</span>
      <span data-testid="eval-friction-models">
        <template v-if="modelDisclosure">
          {{ modelDisclosure.generator?.baseUrl || '—' }}（{{ modelDisclosure.generator?.model || '—' }}）
          /
          {{ modelDisclosure.reviewer?.baseUrl || '—' }}（{{ modelDisclosure.reviewer?.model || '—' }}）
        </template>
        <template v-else>{{ L.friction.modelsUnknown }}</template>
      </span>
    </p>

    <!-- ③ 会话复选列表 -->
    <template v-if="available === true">
      <h3>{{ L.friction.sessionsTitle }}</h3>

      <!-- ③b 候选发现（L034）：人触发只读；候选只置顶与标记，进入分析仍走下方授权与运行 -->
      <div class="eval-friction__discover" data-testid="eval-friction-discover-box">
        <button type="button" data-testid="eval-friction-discover" :disabled="discovering" @click="discover">{{ L.friction.discover }}</button>
        <template v-if="discovery">
          <p class="muted" data-testid="eval-friction-discover-summary">{{ summaryText(discovery) }}</p>
          <ul v-if="discovery.candidates.length > 0" class="eval-friction__candidates" data-testid="eval-friction-candidates">
            <li v-for="c in discovery.candidates" :key="c.sessionId" :data-testid="`eval-friction-candidate-${c.sessionId}`">
              <label>
                <input v-model="selected" type="checkbox" :value="c.sessionId">
                <span class="eval-friction__badge">{{ badgeLabel(c.score) }}</span>
                {{ c.title || c.sessionId }}
              </label>
              <ul class="eval-friction__output-reasons">
                <li v-for="(r, ri) in c.reasons" :key="ri">{{ r }}</li>
              </ul>
            </li>
          </ul>
          <p v-else class="muted" data-testid="eval-friction-discover-empty">{{ L.friction.discoverEmpty }}</p>
          <button v-if="discovery.candidates.length > 0" type="button" data-testid="eval-friction-select-candidates" @click="selectCandidates">{{ L.friction.selectCandidates }}</button>
        </template>
        <p v-if="discoverError" class="eval-view__error" data-testid="eval-friction-discover-error">{{ discoverError }}</p>
      </div>

      <ul class="eval-friction__sessions" data-testid="eval-friction-sessions">
        <li v-for="s in rows" :key="s.sessionId">
          <label>
            <input
              v-model="selected"
              type="checkbox"
              :value="s.sessionId"
              :data-testid="`eval-friction-session-${s.sessionId}`"
            >
            {{ s.title || s.sessionId }}
            <span v-if="s.messageCount != null" class="muted">{{ s.messageCount }}</span>
          </label>
        </li>
      </ul>

      <!-- ⑤ 授权确认 + ⑥ 运行 -->
      <label class="eval-friction__consent">
        <input v-model="consented" type="checkbox" data-testid="eval-friction-consent">
        {{ L.friction.consent }}
      </label>
      <p v-if="consentError" class="eval-view__error" data-testid="eval-friction-consent-error">{{ consentError }}</p>
      <button type="button" class="primary" data-testid="eval-friction-run" :disabled="running" @click="run">{{ L.friction.run }}</button>
    </template>

    <!-- ⑧ 错误区（含 ⑩ review_rejected 拒绝原因与 analysisId） -->
    <output v-if="error" class="eval-view__error" data-testid="eval-friction-error">
      {{ error }}
      <span v-if="errorCode === 'review_rejected'" data-testid="eval-friction-review-rejected">
        {{ L.friction.reviewRejected }}{{ errorAnalysisId ? ` · analysisId: ${errorAnalysisId}` : '' }}
      </span>
    </output>

    <!-- ⑦ 结果区：直接消费 DTO，不重推导 -->
    <template v-if="result">
      <h3>{{ L.friction.interventionTitle }}</h3>
      <ul class="eval-friction__counts" data-testid="eval-friction-interventions">
        <li v-for="k in interventionKeys" :key="k" :data-testid="`eval-friction-intervention-${k}`">
          <span class="eval-friction__count-key">{{ k }}</span>
          <span class="eval-friction__count-num">{{ result.interventionCounts[k] }}</span>
        </li>
      </ul>

      <h3>{{ L.friction.layerTitle }}</h3>
      <ul class="eval-friction__counts" data-testid="eval-friction-layers">
        <li v-for="k in layerKeys" :key="k" :data-testid="`eval-friction-layer-${k}`">
          <span class="eval-friction__count-key">{{ k }}</span>
          <span class="eval-friction__count-num">{{ result.layerCounts[k] }}</span>
        </li>
      </ul>

      <h3>{{ L.friction.outputsTitle }}</h3>
      <ul class="eval-friction__outputs" data-testid="eval-friction-outputs">
        <li v-for="(o, i) in result.outputs" :key="i" :data-testid="`eval-friction-output-${outputKey(o)}`">
          <div class="eval-friction__output-head">
            <span class="eval-friction__output-kind">{{ o.kind }}</span>
            <span class="eval-friction__output-action">{{ actionLabel(o.action) }}</span>
            <span v-if="o.pathOrProposalId" class="eval-friction__output-id">{{ o.pathOrProposalId }}</span>
            <span v-if="isProposal(o)">
              ·
              <RouterLink :to="{ name: 'ia2.stage6', query: { tab: 'improve', proposal: o.pathOrProposalId } }">{{ L.friction.improveLink }}</RouterLink>
            </span>
          </div>
          <ul v-if="o.reasons.length > 0" class="eval-friction__output-reasons">
            <li v-for="(r, ri) in o.reasons" :key="ri" class="eval-friction__reason">
              <span class="eval-friction__reason-hint">{{ L.friction.reasonHint }}</span>
              {{ r }}
            </li>
          </ul>
        </li>
      </ul>
    </template>
  </section>
</template>

<style scoped>
.eval-friction__head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 8px; }
.eval-friction__bar { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-bottom: 8px; }
.eval-friction__bar select { min-width: 160px; }
.eval-friction__bar input[type='text'] { min-width: 220px; padding: 6px 8px; }
.eval-friction__models { display: flex; flex-direction: column; gap: 2px; padding: 8px 10px; border: 1px solid var(--border-color); border-radius: 8px; margin-bottom: 12px; }
.eval-friction__sessions { list-style: none; padding: 0; margin: 0 0 12px; display: flex; flex-direction: column; gap: 6px; }
/* 候选发现：一个动作按钮 + 一行读数摘要 + 候选清单（徽标只做标记，不抢主按钮的视觉权重） */
.eval-friction__discover { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; margin: 0 0 12px; }
.eval-friction__discover p { margin: 0; }
.eval-friction__candidates { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 6px; }
.eval-friction__candidates > li { border: 1px solid var(--border-color); border-radius: 8px; padding: 6px 10px; }
.eval-friction__candidates label { display: flex; align-items: center; gap: 8px; }
.eval-friction__badge { font-size: 11px; padding: 1px 6px; border-radius: 999px; border: 1px solid var(--border-color); color: var(--text-muted); white-space: nowrap; }
.eval-friction__consent { display: block; margin-bottom: 8px; }
.eval-friction__counts { list-style: none; padding: 0; margin: 0 0 12px; display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 6px; }
.eval-friction__counts li { display: flex; justify-content: space-between; gap: 8px; padding: 6px 10px; border: 1px solid var(--border-color); border-radius: 6px; }
.eval-friction__count-key { color: var(--text-muted); font-size: 12px; }
.eval-friction__count-num { font-weight: 600; }
.eval-friction__outputs { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 8px; }
.eval-friction__outputs li { border: 1px solid var(--border-color); border-radius: 8px; padding: 8px 12px; }
.eval-friction__output-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.eval-friction__output-kind { font-weight: 600; }
.eval-friction__output-action { color: var(--text-muted); font-size: 12px; }
.eval-friction__output-id { font-size: 12px; }
.eval-friction__output-reasons { list-style: disc; padding-left: 20px; margin: 6px 0 0; color: var(--text-muted); font-size: 12px; }
/* reason 行=次要详情：微标签再弱一档，事实串本体保持可读 */
.eval-friction__reason-hint { opacity: 0.72; margin-right: 6px; font-size: 11px; }
</style>
