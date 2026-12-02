<script setup lang="ts">
// OutcomeServiceLinksSection — 跨团队服务链接面板（FDE 批二 Task 5）。
// 挂载即并行读链接与候选：链接失败只坏本区（osl-error），候选失败只坏创建区
// （candidatesError），互不拖垮；列表/候选的 sources 缺口如实展示，源不可用
// 不渲染成「无链接」。创建走折叠表单，任务/域/单元来自候选，单元随域联动；
// linkId 在表单会话打开时生成一次、失败重试不换键。复核/接受/取消各按状态
// 显隐按钮：复核=pending_review|reviewed，接受=reviewed 且非 stale（owner 由
// 服务端终裁 403，客户端不预判），取消=未接受/未取消且理由 trim 后 ≥10 字。
// 服务端身份（复核人/接受人/取消人/runId）一律不由本组件传递。
import { computed, onMounted, reactive, ref, watch } from 'vue'
import {
  SERVICE_LINK_KINDS,
  acceptBusiness,
  cancelLink,
  createServiceLink,
  fetchServiceLinkCandidates,
  fetchServiceLinks,
  newServiceLinkId,
  reviewDelivery,
  type ServiceLinkCandidateUnit,
  type ServiceLinkCandidates,
  type ServiceLinkKind,
  type ServiceLinkSources,
  type ServiceLinkView,
} from '@/custom/kanban/api/service-links'
import { OutcomeApiError } from '@/custom/kanban/api/outcome'

const props = defineProps<{
  outcomeId: string
  /** 当前登录身份（服务端 actorOf 同口径）；仅用于提示文案，鉴权以服务端为准。 */
  actor: string
}>()

const STATE_LABEL: Record<ServiceLinkView['state'], string> = {
  pending_review: '待专业复核',
  reviewed: '专业已复核',
  accepted: '业务已接受',
  cancelled: '已取消',
}
const KIND_LABEL: Record<ServiceLinkKind, string> = {
  development: '开发交付',
  architecture_review: '架构评审',
  incident_analysis: '故障分析',
  platform_change: '平台变更',
  security_review: '安全评审',
  other: '其他',
}
const ROLE_LABEL: Record<string, string> = { primary: '主责', reviewer: '复核' }

const links = ref<ServiceLinkView[]>([])
const sources = ref<ServiceLinkSources | null>(null)
const linksLoading = ref(true)
const linksError = ref('')
const linksProblems = ref<string[]>([])

const candidates = ref<ServiceLinkCandidates | null>(null)
const candidatesError = ref('')

const formOpen = ref(false)
const creating = ref(false)
const createError = ref('')
const createProblems = ref<string[]>([])
/** 表单会话幂等键：打开时生成一次，失败重试沿用；成功后下次打开换新键。 */
const formLinkId = ref('')
const form = reactive({
  taskId: '',
  domain: '',
  unitId: '',
  kind: 'development' as ServiceLinkKind,
  acceptance: '',
  due: '',
})

const actionError = ref('')
const actionProblems = ref<string[]>([])
const busyLinkId = ref('')
const cancelReasons = reactive<Record<string, string>>({})

const taskOptions = computed(() => candidates.value?.tasks ?? [])
const domainOptions = computed(() => candidates.value?.domains ?? [])
const kindOptions = computed(() =>
  SERVICE_LINK_KINDS.map((kind) => ({ kind, label: KIND_LABEL[kind] })),
)
const unitOptions = computed<ServiceLinkCandidateUnit[]>(() => {
  if (!form.domain) return []
  return candidates.value?.unitsByDomain[form.domain] ?? []
})

/** 读源缺口：任一面 false 都不把空集说成「零数据」。 */
const sourceGapText = computed(() => {
  if (!sources.value) return ''
  const gaps: string[] = []
  if (!sources.value.registry) gaps.push('领域注册表不可用')
  if (!sources.value.identity) gaps.push('身份册不可用')
  if (!sources.value.board) gaps.push('看板源不可用')
  return gaps.join('；')
})
/** 链接读失败文案：Message 已含拼好的 problems，直构错误时补上未嵌入的逐条问题。 */
const linksErrorText = computed(() => {
  const base = linksError.value
  const extra = linksProblems.value.filter((p) => !base.includes(p))
  return extra.length ? `${base}（${extra.join('；')}）` : base
})
const candidateSourceGap = computed(() => {
  const c = candidates.value
  if (!c) return ''
  const gaps: string[] = []
  if (!c.sources.registry) gaps.push('领域注册表不可用')
  if (!c.sources.identity) gaps.push('身份册不可用')
  if (!c.sources.board) gaps.push(c.boardProblem || '看板源不可用')
  return gaps.join('；')
})
const showEmpty = computed(
  () =>
    !linksLoading.value &&
    !linksError.value &&
    links.value.length === 0 &&
    !sourceGapText.value,
)

// 单元随域联动：换域先清空单元，再默认选中该域首个候选（可改）。
watch(
  () => form.domain,
  () => {
    const first = unitOptions.value[0]
    form.unitId = first ? first.unitId : ''
  },
)

function resetForm(): void {
  form.taskId = ''
  form.domain = ''
  form.unitId = ''
  form.kind = 'development'
  form.acceptance = ''
  form.due = ''
}

function errMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

async function loadLinks(): Promise<void> {
  linksLoading.value = true
  linksError.value = ''
  linksProblems.value = []
  try {
    const read = await fetchServiceLinks(props.outcomeId)
    links.value = read.links
    sources.value = read.sources
  } catch (err) {
    links.value = []
    sources.value = null
    linksError.value = errMessage(err)
    linksProblems.value = err instanceof OutcomeApiError ? err.problems : []
  } finally {
    linksLoading.value = false
  }
}

async function loadCandidates(): Promise<void> {
  candidatesError.value = ''
  try {
    candidates.value = await fetchServiceLinkCandidates(props.outcomeId)
  } catch (err) {
    candidates.value = null
    candidatesError.value = errMessage(err)
  }
}

onMounted(() => {
  void loadLinks()
  void loadCandidates()
})

function toggleCreate(): void {
  formOpen.value = !formOpen.value
  if (!formOpen.value) return
  formLinkId.value = newServiceLinkId()
  resetForm()
  createError.value = ''
  createProblems.value = []
  clearActionError()
}

function clearActionError(): void {
  actionError.value = ''
  actionProblems.value = []
}

function splitStatements(value: string): string[] {
  return value.split('\n').map((s) => s.trim()).filter(Boolean)
}

function parseDue(value: string): number | null {
  const v = value.trim()
  if (!v) return null
  const ms = new Date(v).getTime()
  return Number.isFinite(ms) && ms > 0 ? ms : null
}

function collectCreateMissing(statements: string[]): string[] {
  const miss: string[] = []
  if (!form.taskId) miss.push('任务')
  if (!form.domain) miss.push('执行域')
  if (!form.unitId) miss.push('执行单元')
  if (!form.kind) miss.push('服务类型')
  if (statements.length === 0) miss.push('验收陈述（每行一条，至少一条）')
  return miss
}

async function submitCreate(): Promise<void> {
  if (creating.value) return
  createError.value = ''
  createProblems.value = []
  const statements = splitStatements(form.acceptance)
  const miss = collectCreateMissing(statements)
  if (miss.length) {
    createError.value = `必填未填：${miss.join('；')}`
    return
  }
  creating.value = true
  try {
    await createServiceLink(props.outcomeId, {
      linkId: formLinkId.value,
      taskId: form.taskId,
      executorDomain: form.domain,
      executorUnitId: form.unitId,
      kind: form.kind,
      acceptanceStatements: statements,
      responseDueAt: parseDue(form.due),
    })
    // 成功：收起表单并刷新列表；下次打开生成新 linkId（新表单会话）。
    formOpen.value = false
    resetForm()
    await loadLinks()
  } catch (err) {
    if (err instanceof OutcomeApiError) {
      if (err.problems.length) {
        createProblems.value = err.problems
        createError.value = `创建被拒（HTTP ${err.status}${err.code ? ` / ${err.code}` : ''}）`
      } else {
        createError.value = err.message
      }
    } else {
      createError.value = errMessage(err)
    }
  } finally {
    creating.value = false
  }
}

function canReview(link: ServiceLinkView): boolean {
  return link.state === 'pending_review' || link.state === 'reviewed'
}
function canAccept(link: ServiceLinkView): boolean {
  return link.state === 'reviewed' && !link.stale
}
function canCancel(link: ServiceLinkView): boolean {
  return link.state === 'pending_review' || link.state === 'reviewed'
}
function cancelReasonValid(link: ServiceLinkView): boolean {
  return (cancelReasons[link.linkId] ?? '').trim().length >= 10
}

function showActionError(link: ServiceLinkView, err: unknown): void {
  const prefix = `服务链接 ${link.linkId} 操作失败`
  if (err instanceof OutcomeApiError) {
    actionError.value = `${prefix}（HTTP ${err.status}${err.code ? ` / ${err.code}` : ''}）`
    actionProblems.value = err.problems.length ? err.problems : [err.message]
    return
  }
  actionError.value = `${prefix}：${errMessage(err)}`
  actionProblems.value = []
}

async function runLinkAction(
  link: ServiceLinkView,
  action: () => Promise<unknown>,
): Promise<void> {
  if (busyLinkId.value) return
  busyLinkId.value = link.linkId
  clearActionError()
  try {
    await action()
    await loadLinks()
  } catch (err) {
    showActionError(link, err)
  } finally {
    busyLinkId.value = ''
  }
}

async function doReview(link: ServiceLinkView): Promise<void> {
  await runLinkAction(link, () =>
    reviewDelivery(props.outcomeId, link.linkId, { reviewId: newServiceLinkId('rev') }),
  )
}

async function doAccept(link: ServiceLinkView): Promise<void> {
  await runLinkAction(link, () =>
    acceptBusiness(props.outcomeId, link.linkId, { acceptanceId: newServiceLinkId('acc') }),
  )
}

async function doCancel(link: ServiceLinkView): Promise<void> {
  const reason = (cancelReasons[link.linkId] ?? '').trim()
  if (reason.length < 10) return
  await runLinkAction(link, async () => {
    await cancelLink(props.outcomeId, link.linkId, {
      cancellationId: newServiceLinkId('can'),
      reason,
    })
    delete cancelReasons[link.linkId]
  })
}

function stateText(link: ServiceLinkView): string {
  // 失效接受不得再以「业务已接受」示人；投影正常不会产出 accepted+invalid 组合，
  // 客户端按事实防御（状态色同一口径，见模板 is-invalid-acceptance）。
  const state = link.invalidAcceptance && link.state === 'accepted' ? 'reviewed' : link.state
  const parts = [STATE_LABEL[state] ?? state]
  if (link.stale) parts.push('签署已过期')
  if (link.overdue) parts.push('已逾期')
  return parts.join(' · ')
}

function signatureText(link: ServiceLinkView): string {
  return link.signatures
    .map((s) => `${s.personId}（${ROLE_LABEL[s.role] ?? s.role}）`)
    .join('、')
}

function formatTime(ms: number): string {
  const d = new Date(ms)
  if (Number.isNaN(d.getTime())) return String(ms)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}
</script>

<template>
  <section class="osl" data-testid="outcome-service-links">
    <div class="osl__head">
      <span class="osl__title">跨团队服务链接</span>
      <span v-if="linksLoading" class="osl__hint" data-testid="osl-loading">加载中…</span>
      <button type="button" class="osl__btn" data-testid="osl-create-toggle" @click="toggleCreate">
        {{ formOpen ? '收起创建表单' : '创建服务链接' }}
      </button>
    </div>

    <p v-if="linksError" class="osl__error" data-testid="osl-error">服务链接不可用：{{ linksErrorText }}</p>
    <p
      v-else-if="sourceGapText"
      class="osl__warn"
      data-testid="osl-board-unavailable"
    >{{ sourceGapText }}</p>

    <!-- 创建服务链接（折叠；linkId 本次表单会话稳定） -->
    <form v-if="formOpen" class="osl__create" data-testid="osl-create" @submit.prevent="submitCreate">
      <p v-if="candidatesError" class="osl__error" data-testid="osl-candidates-error">
        候选加载失败：{{ candidatesError }}
      </p>
      <p
        v-else-if="candidateSourceGap"
        class="osl__warn"
        data-testid="osl-candidates-board-problem"
      >{{ candidateSourceGap }}</p>

      <label class="osl__field">
        <span>任务</span>
        <select v-model="form.taskId" data-testid="osl-task-select">
          <option value="">请选择任务</option>
          <option v-for="t in taskOptions" :key="t.id" :value="t.id">
            {{ t.id }}（{{ t.status }}）
          </option>
        </select>
      </label>

      <label class="osl__field">
        <span>执行域</span>
        <select v-model="form.domain" data-testid="osl-domain-select">
          <option value="">请选择执行域</option>
          <option v-for="d in domainOptions" :key="d.domain" :value="d.domain">
            {{ d.domain }}（{{ d.board }}）
          </option>
        </select>
      </label>

      <label class="osl__field">
        <span>执行单元</span>
        <select v-model="form.unitId" data-testid="osl-unit-select">
          <option value="">请选择执行单元</option>
          <option v-for="u in unitOptions" :key="u.unitId" :value="u.unitId">
            {{ u.name }}（{{ u.unitId }}）
          </option>
        </select>
      </label>

      <label class="osl__field">
        <span>服务类型</span>
        <select v-model="form.kind" data-testid="osl-kind-select">
          <option v-for="k in kindOptions" :key="k.kind" :value="k.kind">{{ k.label }}</option>
        </select>
      </label>

      <label class="osl__field osl__field--wide">
        <span>验收陈述（每行一条，至少一条）</span>
        <textarea v-model="form.acceptance" rows="3" data-testid="osl-acceptance" />
      </label>

      <label class="osl__field">
        <span>响应期限（可选）</span>
        <input v-model="form.due" type="datetime-local" data-testid="osl-due" />
      </label>

      <p v-if="createError" class="osl__error" data-testid="osl-create-error">{{ createError }}</p>
      <ul v-if="createProblems.length" class="osl__problems" data-testid="osl-create-problems">
        <li v-for="(p, pi) in createProblems" :key="pi">{{ p }}</li>
      </ul>
      <button
        type="submit"
        class="osl__btn osl__btn--primary"
        data-testid="osl-create-submit"
        :disabled="creating"
      >{{ creating ? '创建中…' : '创建服务链接' }}</button>
    </form>

    <ul v-if="links.length" class="osl__list">
      <li
        v-for="link in links"
        :key="link.linkId"
        class="osl__link"
        :data-testid="`osl-link-${link.linkId}`"
      >
        <div class="osl__row">
          <span class="osl__kind">{{ KIND_LABEL[link.kind] ?? link.kind }}</span>
          <span class="osl__route">
            {{ link.requesterDomain }} → {{ link.executorDomain }} · {{ link.executorUnitId }}
          </span>
          <span
            class="osl__state"
            :class="[
              link.invalidAcceptance ? 'is-invalid-acceptance' : `is-${link.state}`,
              { 'is-stale': link.stale, 'is-overdue': link.overdue },
            ]"
            :data-testid="`osl-state-${link.linkId}`"
          >{{ stateText(link) }}</span>
        </div>

        <ul v-if="link.acceptanceStatements.length" class="osl__statements">
          <li v-for="(s, si) in link.acceptanceStatements" :key="si">{{ s }}</li>
        </ul>

        <p class="osl__meta">
          <span>任务 {{ link.taskId }}</span>
          <span v-if="link.responseDueAt">期限 {{ formatTime(link.responseDueAt) }}</span>
          <span v-if="link.signatures.length">复核 {{ signatureText(link) }}</span>
          <span v-if="link.acceptance && !link.invalidAcceptance">接受 {{ link.acceptance.acceptedBy }}</span>
          <span v-if="link.cancellation">取消理由：{{ link.cancellation.reason }}</span>
        </p>

        <!-- 接受已失效（任务重开/run 漂移）：旧接受不作为当前接受展示，提示重新接受 -->
        <p
          v-if="link.invalidAcceptance"
          class="osl__warn"
          :data-testid="`osl-invalid-acceptance-${link.linkId}`"
        >业务接受已失效，需重新接受</p>

        <div class="osl__actions">
          <button
            v-if="canReview(link)"
            type="button"
            class="osl__btn"
            :data-testid="`osl-review-${link.linkId}`"
            :disabled="busyLinkId === link.linkId"
            :title="`由责任卡签署人操作；当前身份 ${actor}`"
            @click="doReview(link)"
          >以我的身份签署专业复核</button>
          <button
            v-if="canAccept(link)"
            type="button"
            class="osl__btn osl__btn--primary"
            :data-testid="`osl-accept-${link.linkId}`"
            :disabled="busyLinkId === link.linkId"
            :title="`由结果 owner 签署（当前身份 ${actor}；服务端校验）`"
            @click="doAccept(link)"
          >业务接受</button>
          <template v-if="canCancel(link)">
            <input
              v-model="cancelReasons[link.linkId]"
              class="osl__reason"
              type="text"
              :data-testid="`osl-cancel-reason-${link.linkId}`"
              placeholder="取消理由（至少 10 字）"
            />
            <button
              type="button"
              class="osl__btn osl__btn--danger"
              :data-testid="`osl-cancel-${link.linkId}`"
              :disabled="busyLinkId === link.linkId || !cancelReasonValid(link)"
              @click="doCancel(link)"
            >取消链接</button>
          </template>
        </div>
      </li>
    </ul>

    <p v-if="showEmpty" class="osl__hint" data-testid="osl-empty">暂无服务链接</p>

    <div v-if="actionError" class="osl__error" data-testid="osl-action-error">
      <p class="osl__error-title">{{ actionError }}</p>
      <ul v-if="actionProblems.length" class="osl__problems">
        <li v-for="(p, pi) in actionProblems" :key="pi">{{ p }}</li>
      </ul>
    </div>
  </section>
</template>

<style scoped lang="scss">
.osl {
  display: flex;
  flex-direction: column;
  gap: 8px;
  border-top: 1px dashed var(--border-color, #eee);
  padding-top: 8px;
}
.osl__head { display: flex; align-items: center; gap: 8px; }
.osl__title { font-size: 12px; font-weight: 600; }
.osl__hint { font-size: 11px; color: var(--text-muted, #999); margin: 0; }
.osl__btn {
  font-size: 11px; border: 1px solid var(--border-color, #ccc); background: none;
  border-radius: 4px; cursor: pointer; padding: 1px 8px; color: inherit;
}
.osl__btn--primary { border-color: var(--accent-primary); color: var(--accent-primary); }
.osl__btn--danger { border-color: var(--danger, #d03050); color: var(--danger, #d03050); }
.osl__btn:disabled { opacity: 0.5; cursor: not-allowed; }
.osl__error { font-size: 11px; color: var(--danger, #d03050); margin: 0; }
.osl__error-title { margin: 0 0 2px; }
.osl__warn { font-size: 11px; color: var(--danger, #d03050); margin: 0; }
.osl__problems { margin: 2px 0 0; padding-left: 16px; font-size: 11px; color: var(--danger, #d03050); }
.osl__create {
  display: flex; flex-wrap: wrap; gap: 8px; align-items: flex-end;
  border-top: 1px dashed var(--border-color, #eee); padding-top: 8px;
}
.osl__field { display: flex; flex-direction: column; gap: 2px; font-size: 11px; color: var(--text-muted, #999); }
.osl__field--wide { flex-basis: 100%; }
.osl__field select,
.osl__field input,
.osl__field textarea {
  border: 1px solid var(--border-color, #ccc); border-radius: 4px;
  padding: 3px 6px; font-size: 12px; background: none; color: inherit; font-family: inherit;
}
.osl__list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.osl__link {
  border: 1px solid var(--border-color, #ddd); border-radius: 6px; padding: 6px 8px;
  display: flex; flex-direction: column; gap: 4px;
}
.osl__row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.osl__kind {
  font-size: 10px; border: 1px solid var(--border-color, #ddd); border-radius: 8px;
  padding: 0 6px; color: var(--accent-primary);
}
.osl__route { font-size: 11px; color: var(--text-muted, #999); }
.osl__state {
  margin-left: auto; font-size: 10px; border: 1px solid var(--border-color, #ddd);
  border-radius: 8px; padding: 0 6px; color: var(--text-muted, #999);
}
.osl__state.is-reviewed { color: var(--accent-primary); border-color: var(--accent-primary); }
.osl__state.is-accepted { color: var(--success, #18a058); border-color: var(--success, #18a058); }
.osl__state.is-stale,
.osl__state.is-overdue { color: var(--danger, #d03050); border-color: var(--danger, #d03050); }
.osl__state.is-invalid-acceptance { color: var(--danger, #d03050); border-color: var(--danger, #d03050); }
.osl__statements { margin: 0; padding-left: 16px; font-size: 11px; }
.osl__meta { display: flex; flex-wrap: wrap; gap: 4px 12px; margin: 0; font-size: 11px; color: var(--text-muted, #999); }
.osl__actions { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.osl__reason {
  border: 1px solid var(--border-color, #ccc); border-radius: 4px;
  padding: 2px 6px; font-size: 11px; background: none; color: inherit; min-width: 220px;
}
</style>
