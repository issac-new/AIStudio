<script setup lang="ts">
// 实时会话台账（批二）：六源只读聚合表；10 秒轮询、页面隐藏暂停。
// hermes 行可跳 IDE 会话；zcode 行不造深链（IDE 会话库不认 zcode id）。
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { fetchLiveSessions, type LiveSessionRow, type LiveSessionsReport, type LiveState } from '../api/live-sessions'

const props = withDefaults(defineProps<{ poll?: boolean; pollMs?: number }>(), {
  poll: true,
  pollMs: 10_000,
})
const router = useRouter()
const { locale } = useI18n()
const isZh = computed(() => String((locale as { value?: string } | undefined)?.value ?? 'zh').startsWith('zh'))
const T = computed(() => (isZh.value ? ZH : EN))

const report = ref<LiveSessionsReport | null>(null)
const error = ref('')
let timer: ReturnType<typeof setInterval> | null = null

const ZH = {
  title: '实时会话台账',
  refresh: '刷新',
  sessions: '会话',
  empty: '暂无会话',
  noSource: '会话源不可用（hermes / zcode 均未读到）',
  cols: { state: '状态', engine: '引擎', title: '标题', agent: '档案', tokens: 'Tokens', cost: '成本', resource: 'CPU / 内存', last: '最近活动' },
  states: { working: '工作中', waiting: '等待回复', 'needs-attention': '需注意', idle: '空闲', unknown: '未知' } as Record<LiveState, string>,
  subagent: '子',
}
const EN = {
  title: 'Live sessions',
  refresh: 'Refresh',
  sessions: 'sessions',
  empty: 'No sessions',
  noSource: 'Session sources unavailable (neither hermes nor zcode readable)',
  cols: { state: 'State', engine: 'Engine', title: 'Title', agent: 'Agent', tokens: 'Tokens', cost: 'Cost', resource: 'CPU / Mem', last: 'Last active' },
  states: { working: 'Working', waiting: 'Waiting', 'needs-attention': 'Needs attention', idle: 'Idle', unknown: 'Unknown' } as Record<LiveState, string>,
  subagent: 'sub',
}

async function load(): Promise<void> {
  try {
    report.value = await fetchLiveSessions({ limit: 50 })
    error.value = ''
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
}

function onVisibility(): void {
  if (document.visibilityState === 'visible') void load()
}

onMounted(() => {
  void load()
  document.addEventListener('visibilitychange', onVisibility)
  if (props.poll) {
    timer = setInterval(() => {
      if (document.visibilityState === 'visible') void load()
    }, Math.max(3000, props.pollMs))
  }
})
onUnmounted(() => {
  if (timer) clearInterval(timer)
  document.removeEventListener('visibilitychange', onVisibility)
})

function open(row: LiveSessionRow): void {
  if (row.engine === 'hermes') void router.push({ name: 'ide.shell', query: { session: row.id } })
}

function stateLabel(state: LiveState): string {
  return T.value.states[state]
}
function fmtTokens(n: number | null): string {
  if (n == null) return '—'
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`
  return String(n)
}
function fmtCost(n: number | null): string {
  return n == null ? '—' : `$${n.toFixed(2)}`
}
function fmtPct(n: number | null): string {
  return n == null ? '—' : `${n.toFixed(1)}%`
}
function fmtTime(ms: number | null): string {
  return ms == null ? '—' : new Date(ms).toLocaleString()
}
</script>

<template>
  <section class="live" data-testid="live-sessions">
    <header class="live__bar">
      <h4 class="live__title">{{ T.title }}</h4>
      <span v-if="report" class="live__chip">{{ report.totals.sessions }} {{ T.sessions }}</span>
      <span v-if="report?.totals.needsAttention" class="live__chip is-bad">{{ T.states['needs-attention'] }} {{ report.totals.needsAttention }}</span>
      <span v-if="report?.totals.working" class="live__chip is-ok">{{ T.states.working }} {{ report.totals.working }}</span>
      <span class="live__spacer" />
      <button type="button" class="live__btn" data-testid="live-sessions-refresh" @click="load">{{ T.refresh }}</button>
    </header>

    <div v-if="report?.sources.length" class="live__sources">
      <span
        v-for="s in report.sources"
        :key="s.id"
        class="live__source"
        :class="{ 'is-off': !s.available }"
        :data-testid="`live-session-source-${s.id}`"
        :data-available="String(s.available)"
        :title="s.note ?? s.id"
      >{{ s.id }}</span>
    </div>

    <p v-if="error" class="live__error" data-testid="live-sessions-error">{{ error }}</p>
    <table v-else-if="report?.rows.length" class="live__table" data-testid="live-sessions-table">
      <thead>
        <tr>
          <th>{{ T.cols.state }}</th>
          <th>{{ T.cols.engine }}</th>
          <th>{{ T.cols.title }}</th>
          <th>{{ T.cols.agent }}</th>
          <th class="is-num">{{ T.cols.tokens }}</th>
          <th class="is-num">{{ T.cols.cost }}</th>
          <th class="is-num">{{ T.cols.resource }}</th>
          <th>{{ T.cols.last }}</th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="r in report.rows"
          :key="`${r.engine}:${r.id}`"
          :data-testid="`live-session-row-${r.id}`"
          :class="{ 'is-clickable': r.engine === 'hermes' }"
          @click="open(r)"
        >
          <td>
            <span class="live__dot" :class="`is-${r.state}`" :data-testid="`live-session-state-${r.id}`">{{ stateLabel(r.state) }}</span>
          </td>
          <td class="live__engine">{{ r.engine }}</td>
          <td class="live__name" :title="r.id">
            {{ r.title }}<span v-if="r.isSubagent" class="live__sub">{{ T.subagent }}</span>
          </td>
          <td>{{ r.agent ?? '—' }}</td>
          <td class="is-num">{{ fmtTokens(r.tokens) }}</td>
          <td class="is-num">{{ fmtCost(r.costUsd) }}</td>
          <td class="is-num">{{ fmtPct(r.cpuPct) }} / {{ fmtPct(r.memPct) }}</td>
          <td class="live__time">{{ fmtTime(r.lastActiveAt) }}</td>
        </tr>
      </tbody>
    </table>
    <p v-else class="live__empty" data-testid="live-sessions-empty">{{ report && !report.available ? T.noSource : T.empty }}</p>
    <p v-if="report?.notes.length" class="live__note">{{ report.notes.join('；') }}</p>
  </section>
</template>

<style scoped lang="scss">
.live {
  border: 1px solid var(--border-color);
  border-radius: 10px;
  padding: 10px 12px;
  background: var(--bg-primary);
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 8px;
}
.live__bar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.live__title { margin: 0; font-size: 12px; font-weight: 600; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.04em; }
.live__spacer { flex: 1; }
.live__chip { font-size: 10px; color: var(--text-muted); border: 1px solid var(--border-color); border-radius: 10px; padding: 1px 7px; }
.live__chip.is-bad { color: var(--ia-fail); border-color: color-mix(in srgb, var(--ia-fail) 40%, transparent); }
.live__chip.is-ok { color: var(--ia-fresh); border-color: color-mix(in srgb, var(--ia-fresh) 40%, transparent); }
.live__btn { border: 1px solid var(--border-color); background: transparent; color: var(--text-primary); border-radius: 6px; padding: 2px 9px; font-size: 11px; cursor: pointer; }
.live__btn:hover { border-color: var(--primary-color); color: var(--primary-color); }
.live__sources { display: flex; gap: 5px; flex-wrap: wrap; }
.live__source { font-size: 9.5px; color: var(--text-muted); border: 1px solid var(--border-color); border-radius: 9px; padding: 0 6px; }
.live__source.is-off { opacity: 0.45; text-decoration: line-through; }
.live__error { margin: 0; font-size: 11px; color: var(--ia-fail); }
.live__empty { margin: 0; font-size: 11px; color: var(--text-muted); }
.live__table { width: 100%; border-collapse: collapse; font-size: 10.5px; }
.live__table th { text-align: left; color: var(--text-muted); font-weight: 600; padding: 2px 8px 2px 0; border-bottom: 1px solid var(--border-color); }
.live__table td { padding: 3px 8px 3px 0; border-bottom: 1px solid var(--border-color); vertical-align: baseline; }
.live__table tr.is-clickable { cursor: pointer; }
.live__table tr.is-clickable:hover td { background: var(--bg-secondary); }
.live__table .is-num { text-align: right; font-variant-numeric: tabular-nums; }
.live__dot { font-size: 10px; font-weight: 600; }
.live__dot.is-working { color: var(--ia-fresh); }
.live__dot.is-waiting { color: var(--ia-stale); }
.live__dot.is-needs-attention { color: var(--ia-fail); }
.live__dot.is-idle, .live__dot.is-unknown { color: var(--text-muted); }
.live__engine { font-family: var(--font-mono); color: var(--text-muted); }
.live__name { max-width: 280px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.live__sub { margin-left: 4px; font-size: 9px; color: var(--text-muted); border: 1px solid var(--border-color); border-radius: 4px; padding: 0 3px; }
.live__time { color: var(--text-muted); white-space: nowrap; }
.live__note { margin: 0; font-size: 9.5px; color: var(--text-muted); line-height: 1.4; }
</style>
