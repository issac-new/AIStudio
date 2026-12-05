<!-- overlay/custom/client/ia2/components/inbox/GatekeeperSection.vue -->
<!-- S7 审批待办（B3 工单，R5/R6——设计正本 §二 S7）：双队列=人工介入请求（14 介入点）
     +清偿门审批（resolve 挂 PR 锚/waive 强制理由）+收尾三步指令模板。
     数据消费 orgloop X2 端点；源缺席=介入点灰列「状态未知」不猜；动作后刷新两队列。 -->
<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import {
  fetchInterventionsPending,
  fetchClearanceLedger,
  fetchHumanGateRequests,
  fetchKanbanDecisionPending,
  decideHumanGate,
  decideKanbanDecision,
  DEFAULT_TASK_CHOICE,
  resolveClearance,
  waiveClearance,
  groupClearanceTargets,
  buildClosingOrder,
  type InterventionsView,
  type ClearanceLedgerView,
  type HumanGateRequestView,
  type InboxSourceIssue,
  type KanbanDecisionItem,
  type KanbanDecisionRef,
  type DecisionTier,
} from '../../api/gatekeeper'
import { SimInterventionCard } from '../sim/index'
import { compensationLabel } from '../../compensation-labels'
import { useRouter } from 'vue-router'

const router = useRouter()

/**
 * 介入点 → 真实裁决面派发表（2026-10-22 走查批：批准/打回原绑空函数=假按钮）。
 * 单一事实源在各源系统（关卡判词/UAT 台账/清偿门/编制表），驾驶舱只做导流，
 * 不在本地另造第二份决策真相——按钮语义=「去对应面执行批准或打回」。
 */
const DECIDE_ROUTES: Record<string, string> = {
  'g1_frozen': '/app/stage/reqs?tab=g1',
  'g2_arch_pass': '/app/stage/design?tab=g2',
  'g5_human': '/app/stage/accept?tab=g5',
  'uat-verdict': '/app/stage/accept?tab=uat',
  'clearance-waive': '#clearance',
  'admin-roster': '/app/stage/setup?tab=accounts',
  'req-scope': '/app/stage/reqs?tab=reqs',
  'dispatch': '/app/stage/design?tab=tasks',
  'triage': '/app/board',
  'defect-verdict': '/app/stage/accept?tab=uat',
  'audit-sign': '/app/stage/govern?tab=audit',
  'retro-decide': '/app/stage/govern?tab=clearance',
  'breaker-override': '/app/sim/supervision',
  'posture-approve': '/app/stage/govern?tab=posture',
}

function goDecide(sourceKey?: string): void {
  const target = sourceKey ? DECIDE_ROUTES[sourceKey] : undefined
  if (!target) { actionError.value = '该介入点未登记裁决面——请在对应系统处理'; return }
  if (target.startsWith('#')) {
    document.getElementById(target.slice(1))?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    return
  }
  void router.push(target)
}

const interventions = ref<InterventionsView | null>(null)
const clearance = ref<ClearanceLedgerView | null>(null)
// 部分失败隔离（2026-10-17 内容与交互批）：介入队列与遗留项台账各自取数——
// 台账 fail-closed 503 时，人工介入队列仍要能用，不能一起陪葬。
const interventionsError = ref('')
const clearanceError = ref('')
const rawClearanceError = ref('')
const actionError = ref('')
const busy = ref(false)
// HumanGate 前置批准队列（2026-10-22 P0 接线批；与介入队列/台账三路隔离取数）
const humanGate = ref<HumanGateRequestView[]>([])
const humanGateError = ref('')
const humanGatePending = computed(() => humanGate.value.filter(r => r.status === 'pending'))
// 等授权的看板卡（2026-12-05 N38）：派发器只读授权库、不替卡建批准单，这类卡在批准库里还没有单子，
// 由收件箱聚合只读扫板投成待办项。与已登记的批准单同队列、同一组按钮，裁决走「登记并裁决」。
const kanbanCards = ref<KanbanDecisionItem[]>([])
const kanbanIssues = ref<InboxSourceIssue[]>([])
const kanbanError = ref('')
/**
 * 降级提示。整源不可用（问题项没有具体的板）的原因只有服务端知道——批准库读不出来，或该源意外抛错——
 * 所以转述它给的那一句话，不在客户端猜；个别板读不到才是「可能没有列全」。
 */
const kanbanDegradedHint = computed(() => {
  const whole = kanbanIssues.value.filter(i => !i.board)
  return whole.length
    ? whole.map(i => i.error).join('；')
    : `有 ${kanbanIssues.value.length} 处看板读不到，等授权的卡可能没有列全。`
})

/** 队列里的一行：已登记的批准单（request）或还没登记的看板卡（card）。 */
interface GateRow {
  id: string
  title: string
  /** 第一行说明：谁提出、在哪块看板 */
  meta: string
  /** 第二行说明：等授权的原因，或批准单详情 */
  note?: string
  /** T2 批准必须由人给 choice；发布类批准单与 T3 没有这一项 */
  tier?: DecisionTier
  request?: HumanGateRequestView
  card?: KanbanDecisionRef
  /** 看板卡的等授权起始时间（排序用；批准单用 request.createdAt） */
  cardCreatedAt?: number
}

/** 派发器记的等授权原因 → 人话（原代号进 title 供排查反查）；未知代号原样显示不猜。 */
const DECISION_REASON_LABEL: Record<string, string> = {
  missing_grant: '还没有人批准',
  revision_mismatch: '批准之后卡被改过，需要重新批准',
  expired: '上一次批准已过期，需要重新批准',
  board_mismatch: '批准单登记在别的看板上，需要在这块板重新批准',
  tier_mismatch: '批准单的层级与卡不一致，需要重新批准',
  choice_required: '上一次批准没有记下选择，需要重新批准',
  policy_version_stale: '批准依据的规则版本已更新，需要重新批准',
  store_unreadable: '派发器读不出批准库',
}
function reasonLabel(reason?: string): string {
  return DECISION_REASON_LABEL[reason ?? ''] ?? reason ?? ''
}

const gateRows = computed<GateRow[]>(() => {
  const rows: GateRow[] = [
    ...humanGatePending.value.map(r => ({
      id: r.id,
      title: r.title,
      meta: r.scope === 'task'
        ? `由 ${r.requestedBy} 提出 · 看板 ${r.board ?? 'default'} · 卡 ${r.taskId ?? r.cardId}`
        : `由 ${r.requestedBy} 提出 · 运行 ${r.runId} · 卡 ${r.cardId}`,
      note: r.detail,
      tier: r.scope === 'task' ? r.tier : undefined,
      request: r,
    })),
    ...kanbanCards.value.map(item => ({
      id: item.id,
      title: item.title,
      meta: `看板 ${item.kanbanDecision.board} · 卡 ${item.kanbanDecision.taskId} · 层级 ${item.kanbanDecision.tier}`,
      note: item.kanbanDecision.reason
        ? `等授权：${reasonLabel(item.kanbanDecision.reason)}`
        : '等授权',
      tier: item.kanbanDecision.tier,
      card: item.kanbanDecision,
      cardCreatedAt: item.createdAt,
    })),
  ]
  // 等得最久的在前
  const since = (row: GateRow) => row.request?.createdAt ?? row.cardCreatedAt ?? 0
  return rows.sort((a, b) => since(a) - since(b))
})

// T2 批准的选择（每行一条）：预填既有惯例文案，操作者可以改；清空则批准按钮不可点。
const choiceInput = ref<Record<string, string>>({})

/** 行数据就位后同步选择表：新出现的 T2 行预填，已经不在队列里的行清掉。 */
function syncChoices(): void {
  const next: Record<string, string> = {}
  for (const row of gateRows.value) {
    if (row.tier !== 'T2') continue
    next[row.id] = choiceInput.value[row.id] ?? DEFAULT_TASK_CHOICE
  }
  choiceInput.value = next
}

function canApprove(row: GateRow): boolean {
  return row.tier !== 'T2' || (choiceInput.value[row.id] ?? '').trim().length > 0
}

/** 只有 T2 批准带 choice；其余不带，服务端也不会因为缺 choice 拦下。 */
function choiceOf(row: GateRow, decision: 'approve' | 'reject'): string | undefined {
  return decision === 'approve' && row.tier === 'T2' ? (choiceInput.value[row.id] ?? '').trim() || undefined : undefined
}

/** 补偿目标代号 → 人话（2026-10-22 信息降噪批）：主文案说人话供决策，
 *  原代号进 title 供排查反查。未知代号原样显示不猜。 */
const CLEARANCE_TARGET_LABEL: Record<string, string> = {
  'PR-1': '锁文件', 'PR-2': '自动批准', 'PR-3': '催办', 'PR-4': '卡片补录/代办',
  'PR-5': '环形依赖', 'PR-6': '挂账先例', 'PR-7': '预设派发',
}
function targetLabel(target: string): string {
  return CLEARANCE_TARGET_LABEL[target] ?? target
}

/** 台账技术错误人话化：正文给人能懂的原因与下一步，原始错误进 title 供排查。 */
function humanizeLedgerError(message: string): string {
  return /ORGLOOP_LEDGER_TSV/.test(message)
    ? '还没有遗留事项台账（开始一次运行后生成）'
    : message
}

const pendingPoints = computed(() => (interventions.value?.points ?? []).filter(p => p.pending === true))
const unknownPoints = computed(() => (interventions.value?.points ?? []).filter(p => p.pending === null))
const clearanceTargets = computed(() => (Array.isArray(clearance.value?.rows) ? groupClearanceTargets(clearance.value) : []))

// 清偿操作输入（每目标一组，键=target）
const resolveInput = ref<Record<string, string>>({})
const waiveInput = ref<Record<string, string>>({})

// 收尾令模板
const closingCard = ref('')
const closingCommit = ref('')
const closingText = computed(() =>
  closingCard.value.trim() ? buildClosingOrder(closingCard.value.trim(), closingCommit.value.trim() || undefined) : ''
)
const copied = ref(false)

async function refresh(): Promise<void> {
  busy.value = true
  interventionsError.value = ''
  clearanceError.value = ''
  rawClearanceError.value = ''
  actionError.value = ''
  const [iv, cl, hg, kb] = await Promise.allSettled([
    fetchInterventionsPending(), fetchClearanceLedger(), fetchHumanGateRequests(), fetchKanbanDecisionPending(),
  ])
  if (iv.status === 'fulfilled') interventions.value = iv.value
  else { interventions.value = null; interventionsError.value = (iv.reason as Error).message }
  if (cl.status === 'fulfilled') clearance.value = cl.value
  else {
    clearance.value = null
    rawClearanceError.value = (cl.reason as Error).message
    clearanceError.value = humanizeLedgerError(rawClearanceError.value)
  }
  if (hg.status === 'fulfilled') { humanGate.value = hg.value; humanGateError.value = '' }
  else { humanGate.value = []; humanGateError.value = (hg.reason as Error).message }
  // 看板卡与已登记的批准单各自取数：一边读不到不拖垮另一边，读不到的那边如实报错。
  if (kb.status === 'fulfilled') {
    kanbanCards.value = kb.value.items
    kanbanIssues.value = kb.value.issues
    kanbanError.value = ''
  } else {
    kanbanCards.value = []
    kanbanIssues.value = []
    kanbanError.value = (kb.reason as Error).message
  }
  syncChoices()
  busy.value = false
}

/** HumanGate 前置批准裁决（2026-10-22 P0 接线批）：批准/驳回直调服务端，
 *  裁决落库留痕（decidedBy/decidedAt），失败就地报错供重试。 */
async function decideGate(id: string, decision: 'approve' | 'reject'): Promise<void> {
  const row = gateRows.value.find(r => r.id === id)
  if (!row) return
  busy.value = true
  actionError.value = ''
  const choice = choiceOf(row, decision)
  try {
    if (row.card) await decideKanbanDecision(row.card, decision, choice)
    else await decideHumanGate(id, decision, choice)
    await refresh()
  } catch (e) {
    const err = e as Error & { code?: string }
    // 卡在批准期间被改过：先把队列刷到新的修订号再报错，否则同一行重试还是旧修订号。
    if (err.code === 'revision_changed') await refresh()
    actionError.value = `前置批准${decision === 'approve' ? '批准' : '驳回'}失败：${err.message}`
  } finally {
    busy.value = false
  }
}

async function doResolve(target: string): Promise<void> {
  const pr = (resolveInput.value[target] ?? '').trim()
  if (!pr) return
  busy.value = true
  clearanceError.value = ''
  rawClearanceError.value = ''
  try {
    clearance.value = await resolveClearance(target, pr)
    delete resolveInput.value[target]
  } catch (e) {
    rawClearanceError.value = (e as Error).message
    clearanceError.value = humanizeLedgerError(rawClearanceError.value)
  } finally {
    busy.value = false
  }
}

async function doWaive(target: string): Promise<void> {
  const reason = (waiveInput.value[target] ?? '').trim()
  if (!reason) return
  busy.value = true
  clearanceError.value = ''
  rawClearanceError.value = ''
  try {
    clearance.value = await waiveClearance(target, reason)
    delete waiveInput.value[target]
  } catch (e) {
    rawClearanceError.value = (e as Error).message
    clearanceError.value = humanizeLedgerError(rawClearanceError.value)
  } finally {
    busy.value = false
  }
}

async function copyClosing(): Promise<void> {
  if (!closingText.value) return
  try {
    await navigator.clipboard.writeText(closingText.value)
    copied.value = true
    setTimeout(() => { copied.value = false }, 1500)
  } catch {
    actionError.value = '剪贴板不可用——请手动复制文本框内容'
  }
}

onMounted(() => { void refresh() })
</script>

<template>
  <section class="gk" data-testid="gk-section">
    <div class="gk__head">
      <h3 class="gk__title">审批待办</h3>
      <span
        v-for="(st, name) in interventions?.sources ?? {}"
        :key="name"
        class="gk__src"
        :class="{ 'gk__src--absent': st === 'absent' }"
        :data-testid="`gk-src-${name}`"
      >{{ name }}{{ st === 'ok' ? '✓' : '（缺席）' }}</span>
      <button class="gk__refresh" type="button" data-testid="gk-refresh" :disabled="busy" @click="refresh">刷新</button>
    </div>

    <p v-if="interventionsError" class="gk__error" data-testid="gk-error">{{ interventionsError }}</p>
    <p v-else-if="!interventions" class="gk__hint">读取中……</p>

    <div class="gk__queue">
      <h4 class="gk__queue-title">等人决定（介入点 {{ pendingPoints.length }}）</h4>
      <p v-if="interventions && pendingPoints.length === 0" class="gk__hint" data-testid="gk-interv-empty">
        无待办介入点——「等人决定的事」当前为零。
      </p>
      <ul class="gk__cards">
        <li v-for="p in pendingPoints" :key="p.id" class="gk__card">
          <SimInterventionCard :point="p" @approve="goDecide(p.sourceKey)" @reject="goDecide(p.sourceKey)" />
        </li>
      </ul>
      <p v-if="interventions && pendingPoints.length > 0" class="gk__hint">
        点「批准 / 打回」跳到该介入点的真实裁决面执行——裁决记录落在源系统，这里不另立台账。
      </p>
      <details v-if="unknownPoints.length > 0" class="gk__unknown" data-testid="gk-unknown">
        <summary>源缺席·状态未知 {{ unknownPoints.length }} 项</summary>
        <ul>
          <li v-for="p in unknownPoints" :key="p.id" class="gk__unknown-item">{{ p.title }}——数据源未接，待接线后计数</li>
        </ul>
      </details>
    </div>

    <!-- HumanGate 前置批准（2026-10-22 P0 接线批）：发布前须人拍板的批准单，
         裁决直调服务端落库留痕（区别于上方介入卡的导流语义）。
         2026-12-05 N38：等授权的看板卡并入同一队列——T2 的卡批准时带选择框，批准/驳回是同一组按钮。 -->
    <div class="gk__queue">
      <h4 class="gk__queue-title">前置批准（HumanGate，待批 {{ gateRows.length }}）</h4>
      <p v-if="humanGateError" class="gk__error" data-testid="gk-hgate-error">{{ humanGateError }}</p>
      <p v-if="kanbanError" class="gk__error" data-testid="gk-kanban-error">等授权的看板卡读取失败：{{ kanbanError }}</p>
      <p
        v-if="kanbanIssues.length > 0"
        class="gk__hint"
        data-testid="gk-hgate-source-degraded"
        :title="kanbanIssues.map(i => `${i.board ?? '全部看板'}：${i.error}`).join('\n')"
      >{{ kanbanDegradedHint }}</p>
      <p v-if="!humanGateError && !kanbanError && gateRows.length === 0" class="gk__hint" data-testid="gk-hgate-empty">
        无待批的前置批准单。
      </p>
      <ul v-if="gateRows.length > 0" class="gk__cards">
        <li v-for="r in gateRows" :key="r.id" class="gk__card" :data-testid="`gk-hgate-${r.id}`">
          <div class="gk__hgate">
            <div class="gk__hgate-main">
              <div class="gk__hgate-title">{{ r.title }}</div>
              <div class="gk__hgate-meta">
                {{ r.meta }}<template v-if="r.note"> · {{ r.note }}</template>
              </div>
              <input
                v-if="r.tier === 'T2'"
                v-model="choiceInput[r.id]"
                class="gk__input gk__input--choice"
                data-testid="gk-hgate-choice"
                aria-label="批准 T2 的选择"
                :placeholder="DEFAULT_TASK_CHOICE"
              >
            </div>
            <div class="gk__hgate-actions">
              <button class="gk__btn gk__btn--approve" type="button" :disabled="busy || !canApprove(r)"
                data-testid="gk-hgate-approve" @click="decideGate(r.id, 'approve')">批准</button>
              <button class="gk__btn gk__btn--reject" type="button" :disabled="busy"
                data-testid="gk-hgate-reject" @click="decideGate(r.id, 'reject')">驳回</button>
            </div>
          </div>
        </li>
      </ul>
      <p v-if="actionError" class="gk__error" data-testid="gk-action-error">{{ actionError }}</p>
    </div>

    <div id="clearance" class="gk__queue">
      <h4 class="gk__queue-title">
        遗留事项清算（未清 {{ clearance?.open ?? '—' }}<template v-if="clearance">{{ clearance.pass ? '，放行' : '，拒绝启动新运行' }}</template>）
      </h4>
      <p v-if="clearanceError" class="gk__error" data-testid="gk-clearance-error" :title="rawClearanceError">{{ clearanceError }}</p>
      <p v-else-if="clearanceTargets.length === 0" class="gk__hint" data-testid="gk-clear-empty">台账无未清项。</p>
      <div v-for="g in clearanceTargets" :key="g.target" class="gk__cl" :data-testid="`gk-cl-${g.target}`">
        <div class="gk__cl-head">
          <span class="gk__cl-target" :title="g.target">{{ targetLabel(g.target) }}</span>
          <span class="gk__cl-meta">{{ g.openCount }} 项未清（{{ g.types.map(compensationLabel).join('、') }}）</span>
        </div>
        <div class="gk__cl-actions">
          <input
            v-model="resolveInput[g.target]"
            class="gk__input"
            :data-testid="`gk-resolve-pr-${g.target}`"
            placeholder="根治 PR 锚（必填）"
          >
          <button
            class="gk__btn"
            type="button"
            :data-testid="`gk-resolve-${g.target}`"
            :disabled="busy || !(resolveInput[g.target] ?? '').trim()"
            @click="doResolve(g.target)"
          >登记根治</button>
          <input
            v-model="waiveInput[g.target]"
            class="gk__input gk__input--reason"
            :data-testid="`gk-waive-reason-${g.target}`"
            placeholder="豁免批准理由（必填）"
          >
          <button
            class="gk__btn"
            type="button"
            :data-testid="`gk-waive-${g.target}`"
            :disabled="busy || !(waiveInput[g.target] ?? '').trim()"
            @click="doWaive(g.target)"
          >批准豁免</button>
        </div>
      </div>
    </div>

    <div class="gk__tpl">
      <h4 class="gk__queue-title">收尾指令模板</h4>
      <div class="gk__tpl-row">
        <input v-model="closingCard" class="gk__input" data-testid="gk-closing-card" placeholder="看板卡号（如 t_rel_001）">
        <input v-model="closingCommit" class="gk__input" data-testid="gk-closing-commit" placeholder="提交号（可选）">
        <button
          class="gk__btn"
          type="button"
          data-testid="gk-closing-copy"
          :disabled="!closingText"
          @click="copyClosing"
        >{{ copied ? '已复制' : '复制指令' }}</button>
      </div>
      <pre v-if="closingText" class="gk__tpl-text" data-testid="gk-closing-text">{{ closingText }}</pre>
      <p v-if="actionError" class="gk__error" data-testid="gk-action-error">{{ actionError }}</p>
    </div>
  </section>
</template>

<style scoped lang="scss">
.gk {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.gk__head {
  display: flex;
  align-items: center;
  gap: 8px;
}
.gk__title {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
}
.gk__src {
  font-size: 11px;
  padding: 0 6px;
  border-radius: 4px;
  background: rgba(46, 158, 91, 0.12);
  color: var(--ia-fresh);
  &--absent {
    background: rgba(127, 127, 127, 0.14);
    color: var(--text-muted);
  }
}
.gk__refresh {
  margin-left: auto;
  border: 1px solid var(--border-color);
  background: transparent;
  border-radius: 4px;
  padding: 2px 10px;
  font-size: 12px;
  cursor: pointer;
}
.gk__error { color: var(--ia-fail); font-size: 12px; margin: 0; }
.gk__hint { color: var(--text-muted); font-size: 12px; margin: 0; }
.gk__queue-title {
  margin: 0 0 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-primary);
}
.gk__cards {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.gk__card { margin: 0; }
.gk__unknown {
  font-size: 12px;
  color: var(--text-muted);
  summary { cursor: pointer; }
}
.gk__unknown-item { margin: 2px 0; }
.gk__cl {
  border: 1px solid var(--border-color);
  border-radius: 6px;
  padding: 8px 10px;
  & + & { margin-top: 6px; }
}
.gk__cl-head {
  display: flex;
  gap: 8px;
  align-items: baseline;
  margin-bottom: 6px;
}
.gk__cl-target { font-family: ui-monospace, monospace; font-size: 12px; font-weight: 600; }
.gk__cl-meta { font-size: 11px; color: var(--text-muted); }
.gk__cl-actions {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}
.gk__input {
  border: 1px solid var(--ia-border-control, var(--border-color));
  border-radius: 6px;
  padding: 5px 10px;
  font-size: 12.5px;
  width: 180px;
  background: var(--bg-primary);
  color: var(--text-primary);
  font-family: inherit;
  &::placeholder { color: var(--text-muted); }
  &:focus-visible { outline: 2px solid var(--accent-primary); outline-offset: 1px; }
  &--reason { flex: 1; min-width: 200px; }
  // T2 批准的选择框（2026-12-05 N38）：落在说明行下面，不挤占批准/驳回按钮的位置。
  &--choice { margin-top: 6px; width: min(100%, 280px); }
}
.gk__btn {
  border: 1px solid var(--border-color);
  background: var(--bg-card);
  color: inherit;
  border-radius: 6px;
  padding: 5px 12px;
  font-family: inherit;
  font-size: 12.5px;
  cursor: pointer;
  &:hover:not(:disabled) { background: var(--bg-secondary); }
  &:disabled { opacity: 0.4; cursor: not-allowed; }
}
.gk__tpl-row {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}
.gk__tpl-text {
  margin: 6px 0 0;
  white-space: pre-wrap;
  font-size: 12px;
  background: rgba(127, 127, 127, 0.08);
  border-radius: 6px;
  padding: 8px 10px;
}
.gk__hgate {
  display: flex;
  gap: 10px;
  align-items: center;
  padding: 8px 10px;
  border: 1px solid rgba(127, 127, 127, 0.3);
  border-radius: 8px;
  background: rgba(127, 127, 127, 0.06);
}
.gk__hgate-main { flex: 1; min-width: 0; }
.gk__hgate-title { font-size: 13px; font-weight: 600; }
.gk__hgate-meta { font-size: 11px; opacity: 0.75; margin-top: 2px; }
.gk__hgate-actions { display: flex; gap: 6px; flex: none; }
.gk__btn {
  border: 1px solid rgba(127, 127, 127, 0.4);
  border-radius: 6px;
  background: transparent;
  padding: 4px 12px;
  font-size: 12px;
  cursor: pointer;
}
.gk__btn:disabled { opacity: 0.5; cursor: default; }
.gk__btn--approve { border-color: rgba(46, 125, 50, 0.5); color: var(--success); }
.gk__btn--reject { border-color: rgba(183, 28, 28, 0.5); color: var(--danger); }
</style>
