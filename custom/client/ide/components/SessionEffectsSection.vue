<script setup lang="ts">
// 会话效果摘要（批三）：折叠段，展开时拉取 git 改动/进程/端点/线索。
// 只覆盖当前打开的进程/文件/连接，不是全量审计；不引 eBPF。
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { fetchSessionEffects, type SessionEffectsReport } from '../api/effects'

const props = defineProps<{ sessionId: string; workspace: string; profile?: string }>()
const { locale } = useI18n()
const isZh = computed(() => String((locale as { value?: string } | undefined)?.value ?? 'zh').startsWith('zh'))
const T = computed(() => (isZh.value ? ZH : EN))

const open = ref(false)
const loading = ref(false)
const error = ref('')
const report = ref<SessionEffectsReport | null>(null)

const ZH = {
  title: '效果摘要',
  refresh: '刷新',
  loading: '读取中…',
  noWorkspace: '未绑定工作区，无法读取 git / 进程现场',
  noClues: '未发现四类风险线索',
  sources: '源',
  git: '工作区改动',
  processes: '匹配进程',
  endpoints: '网络端点',
  clues: '风险线索',
  notes: '采样口径',
  cols: { pid: 'PID', cpu: 'CPU', mem: '内存', command: '命令', proto: '协议', local: '本地', remote: '远端', state: '状态' },
  kinds: { 'outside-write': '工作区外写入', sudo: '提权命令', 'sensitive-path': '敏感路径', 'network-child': '网络子进程' } as Record<string, string>,
}
const EN = {
  title: 'Effects',
  refresh: 'Refresh',
  loading: 'Loading…',
  noWorkspace: 'No workspace bound; cannot read git / process scene',
  noClues: 'No risk clues',
  sources: 'sources',
  git: 'Workspace changes',
  processes: 'Matched processes',
  endpoints: 'Network endpoints',
  clues: 'Risk clues',
  notes: 'Sampling',
  cols: { pid: 'PID', cpu: 'CPU', mem: 'Mem', command: 'Command', proto: 'Proto', local: 'Local', remote: 'Remote', state: 'State' },
  kinds: { 'outside-write': 'Outside write', sudo: 'Privileged command', 'sensitive-path': 'Sensitive path', 'network-child': 'Network child' } as Record<string, string>,
}

async function load(): Promise<void> {
  if (!props.sessionId || !props.workspace) {
    report.value = null
    error.value = ''
    return
  }
  loading.value = true
  error.value = ''
  try {
    report.value = await fetchSessionEffects(props.sessionId, {
      workspace: props.workspace,
      profile: props.profile,
    })
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    loading.value = false
  }
}

function toggle(): void {
  open.value = !open.value
  if (open.value && !report.value) void load()
}
</script>

<template>
  <section class="fx" data-testid="session-effects">
    <button type="button" class="fx__head" data-testid="session-effects-toggle" @click="toggle">
      <span>{{ T.title }}</span>
      <span class="fx__chev">{{ open ? '▾' : '▸' }}</span>
    </button>

    <div v-if="open" class="fx__body">
      <div class="fx__bar">
        <button type="button" class="fx__btn" data-testid="session-effects-refresh" @click="load">{{ T.refresh }}</button>
        <span v-for="s in report?.sources ?? []" :key="s.id" class="fx__source" :class="{ 'is-off': !s.available }"
          :data-testid="`effects-source-${s.id}`" :data-available="String(s.available)" :title="s.note ?? s.id">{{ s.id }}</span>
      </div>

      <p v-if="!workspace" class="fx__empty" data-testid="effects-no-workspace">{{ T.noWorkspace }}</p>
      <p v-else-if="error" class="fx__error" data-testid="effects-error">{{ error }}</p>
      <p v-else-if="loading" class="fx__empty">{{ T.loading }}</p>
      <template v-else-if="report">
        <div v-if="report.git.available" class="fx__group" data-testid="effects-git">
          <h5 class="fx__title">{{ T.git }}<span v-if="report.git.branch" class="fx__branch">{{ report.git.branch }}</span></h5>
          <ul v-if="report.git.changes.length" class="fx__list">
            <li v-for="c in report.git.changes.slice(0, 12)" :key="c.path" class="fx__change" data-testid="effects-git-change">
              <span class="fx__status">{{ c.status }}</span> {{ c.path }}
            </li>
          </ul>
          <p v-else class="fx__empty">{{ report.git.diffStat ?? '—' }}</p>
        </div>

        <div v-if="report.processes.length" class="fx__group">
          <h5 class="fx__title">{{ T.processes }}<span class="fx__branch">{{ report.processes.length }}</span></h5>
          <table class="fx__table">
            <thead><tr><th>{{ T.cols.pid }}</th><th>{{ T.cols.cpu }}</th><th>{{ T.cols.mem }}</th><th>{{ T.cols.command }}</th></tr></thead>
            <tbody>
              <tr v-for="p in report.processes.slice(0, 8)" :key="p.pid" data-testid="effects-process">
                <td>{{ p.pid }}</td><td>{{ p.cpuPct.toFixed(1) }}%</td><td>{{ p.memPct.toFixed(1) }}%</td>
                <td class="fx__cmd" :title="p.command">{{ p.command }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div v-if="report.endpoints.length" class="fx__group">
          <h5 class="fx__title">{{ T.endpoints }}<span class="fx__branch">{{ report.endpoints.length }}</span></h5>
          <table class="fx__table">
            <thead><tr><th>{{ T.cols.pid }}</th><th>{{ T.cols.proto }}</th><th>{{ T.cols.local }}</th><th>{{ T.cols.remote }}</th><th>{{ T.cols.state }}</th></tr></thead>
            <tbody>
              <tr v-for="(e, i) in report.endpoints.slice(0, 8)" :key="`${e.pid}-${i}`" data-testid="effects-endpoint">
                <td>{{ e.pid }}</td><td>{{ e.proto }}</td><td>{{ e.local }}</td><td>{{ e.remote }}</td><td>{{ e.state }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="fx__group">
          <h5 class="fx__title">{{ T.clues }}<span v-if="report.clues.length" class="fx__branch">{{ report.clues.length }}</span></h5>
          <ul v-if="report.clues.length" class="fx__list">
            <li v-for="(c, i) in report.clues" :key="`${c.kind}-${i}`" class="fx__clue" :class="`is-${c.severity}`" data-testid="effects-clue">
              <span class="fx__kind">{{ T.kinds[c.kind] ?? c.kind }}</span>
              <span class="fx__summary">{{ c.summary }}</span>
              <span class="fx__evidence">{{ c.evidence }}</span>
            </li>
          </ul>
          <p v-else class="fx__empty" data-testid="effects-no-clues">{{ T.noClues }}</p>
        </div>

        <p class="fx__note">{{ report.notes.join('；') }}</p>
      </template>
    </div>
  </section>
</template>

<style scoped lang="scss">
.fx { margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--border-color); }
.fx__head { width: 100%; display: flex; align-items: center; justify-content: space-between; border: none; background: transparent; color: var(--text-primary); font-size: 11px; font-weight: 600; padding: 0; cursor: pointer; }
.fx__chev { color: var(--text-muted); }
.fx__body { margin-top: 6px; display: flex; flex-direction: column; gap: 6px; }
.fx__bar { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
.fx__btn { border: 1px solid var(--border-color); background: transparent; color: var(--text-primary); border-radius: 5px; padding: 1px 7px; font-size: 10px; cursor: pointer; }
.fx__source { font-size: 9px; color: var(--text-muted); border: 1px solid var(--border-color); border-radius: 8px; padding: 0 5px; }
.fx__source.is-off { opacity: 0.45; text-decoration: line-through; }
.fx__empty { margin: 0; font-size: 10.5px; color: var(--text-muted); }
.fx__error { margin: 0; font-size: 10.5px; color: var(--ia-fail); }
.fx__group { display: flex; flex-direction: column; gap: 2px; }
.fx__title { margin: 0; font-size: 10.5px; color: var(--text-primary); display: flex; gap: 6px; align-items: baseline; }
.fx__branch { font-size: 9px; color: var(--text-muted); font-family: ui-monospace, monospace; }
.fx__list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; max-height: 120px; overflow: auto; }
.fx__change { font-size: 9.5px; color: var(--text-muted); font-family: ui-monospace, monospace; }
.fx__status { color: var(--ia-stale); }
.fx__table { width: 100%; border-collapse: collapse; font-size: 9.5px; }
.fx__table th { text-align: left; color: var(--text-muted); font-weight: 600; padding: 1px 5px 1px 0; border-bottom: 1px solid var(--border-color); }
.fx__table td { padding: 2px 5px 2px 0; border-bottom: 1px solid var(--border-color); }
.fx__cmd { max-width: 150px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--font-mono); }
.fx__clue { display: flex; flex-direction: column; gap: 1px; font-size: 9.5px; padding: 2px 5px; border-left: 2px solid var(--border-color); }
.fx__clue.is-high { border-left-color: var(--ia-fail); }
.fx__clue.is-medium { border-left-color: var(--ia-stale); }
.fx__kind { font-weight: 600; color: var(--text-primary); }
.fx__summary { color: var(--text-secondary); }
.fx__evidence { color: var(--text-muted); font-family: var(--font-mono); word-break: break-all; }
.fx__note { margin: 0; font-size: 9px; color: var(--text-muted); line-height: 1.4; }
</style>
