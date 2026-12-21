// overlay[constraints] 约束卡维护面板（本体工作台「约束卡」页签，2026-10-14 阿里调研轮 D）。
// 列表 + 建卡表单 + 启停/删除/编辑 + 派单预演（列/specialist/关键词 → 命中卡与简报行）
// + 纠偏提取（2026-12-19 L057：把人工介入时人说的话落成停用的候选卡）。
// 自取 ontologyMessages 词条（与 OntologyView 同款 locale 选择），样式贴合 onto-* 既有类。
<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useAuthStore } from '@/stores/hermes/auth'
import { constraintsApi, parseList } from '@/custom/ontology/api'
import type {
  ConstraintCardDto, ConstraintExtractDto, ConstraintInputDto, ConstraintPreviewDto,
} from '@/custom/ontology/api'
import { ontologyMessages } from '@/custom/ontology/i18n'

const i18nCtx = useI18n()
const isZh = computed(() => String((i18nCtx as { locale?: { value?: string } })?.locale?.value ?? 'zh').startsWith('zh'))
const L = computed(() => {
  return isZh.value ? ontologyMessages.zh.onto.constraints : ontologyMessages.en.onto.constraints
})

const auth = useAuthStore()
// 纠偏提取是超管写面：按钮只对超管显示，免得点了必被拒
const canExtract = computed(() => Boolean(auth.isSuperAdmin))

const cards = ref<ConstraintCardDto[]>([])
const busy = ref(false)
const error = ref('')
const EMPTY_FORM = { statement: '', columns: '', specialists: '', keywords: '', sourceAnchor: '', effectiveRun: '' }
const form = ref({ ...EMPTY_FORM })
/** 正在改的卡号：有值时下方表单是「改卡」而不是「建卡」。 */
const editingId = ref<string | null>(null)
const extractDays = ref(90)
const extractBusy = ref(false)
const extractResult = ref<ConstraintExtractDto['result'] | null>(null)
const previewTarget = ref({ column: '', specialist: '', title: '' })
const preview = ref<ConstraintPreviewDto | null>(null)
const previewBusy = ref(false)

/** 词条里的 {name} 占位按数字填；中英文各自的语序写在词条里。 */
function fill(text: string, vars: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (m, key: string) => (key in vars ? String(vars[key]) : m))
}

async function load(): Promise<void> {
  busy.value = true
  error.value = ''
  try {
    const res = await constraintsApi.list()
    cards.value = res.cards ?? []
  } catch (e) {
    error.value = String((e as Error).message || e)
  } finally {
    busy.value = false
  }
}
onMounted(load)

/** 表单 → 建卡/改卡输入；校验不过时写错误行并返回 null。 */
function buildInput(): ConstraintInputDto | null {
  if (!form.value.statement.trim() || !form.value.sourceAnchor.trim()) {
    error.value = L.value.errRequired
    return null
  }
  const scope: NonNullable<ConstraintInputDto['scope']> = {}
  const cols = parseList(form.value.columns)
  const specs = parseList(form.value.specialists)
  const kws = parseList(form.value.keywords)
  if (cols.length) scope.columns = cols
  if (specs.length) scope.specialists = specs
  if (kws.length) scope.keywords = kws
  if (!cols.length && !specs.length && !kws.length) {
    error.value = L.value.errScope
    return null
  }
  return {
    statement: form.value.statement.trim(),
    sourceAnchor: form.value.sourceAnchor.trim(),
    scope,
    ...(form.value.effectiveRun.trim() ? { effectiveRun: form.value.effectiveRun.trim() } : {}),
  }
}

async function create(): Promise<void> {
  error.value = ''
  const input = buildInput()
  if (!input) return
  try {
    await constraintsApi.create(input)
    form.value = { ...EMPTY_FORM }
    await load()
  } catch (e) {
    error.value = String((e as Error).message || e)
  }
}

function startEdit(c: ConstraintCardDto): void {
  error.value = ''
  editingId.value = c.id
  form.value = {
    statement: c.statement,
    columns: (c.scope.columns ?? []).join(', '),
    specialists: (c.scope.specialists ?? []).join(', '),
    keywords: (c.scope.keywords ?? []).join(', '),
    sourceAnchor: c.sourceAnchor,
    effectiveRun: c.effectiveRun ?? '',
  }
}

function cancelEdit(): void {
  editingId.value = null
  form.value = { ...EMPTY_FORM }
}

async function saveEdit(): Promise<void> {
  const id = editingId.value
  const card = cards.value.find((c) => c.id === id)
  if (!id || !card) return
  error.value = ''
  const input = buildInput()
  if (!input) return
  try {
    // 改卡接口对没带的 enabled 按「启用」处理：原样带回——改陈述不等于采纳
    await constraintsApi.update(id, { ...input, enabled: card.enabled })
    cancelEdit()
    await load()
  } catch (e) {
    error.value = String((e as Error).message || e)
  }
}

async function extract(): Promise<void> {
  error.value = ''
  extractBusy.value = true
  extractResult.value = null
  try {
    const res = await constraintsApi.extract(Number(extractDays.value))
    extractResult.value = res.result
    await load()
  } catch (e) {
    error.value = String((e as Error).message || e)
  } finally {
    extractBusy.value = false
  }
}

function kindWord(kind: 'human' | 'agent' | 'unregistered'): string {
  return kind === 'human' ? L.value.kindHuman : kind === 'agent' ? L.value.kindAgent : L.value.kindUnregistered
}

const extractLines = computed<string[]>(() => {
  const r = extractResult.value
  if (!r) return []
  const nothingNew = r.created.length === 0 && r.skippedExisting === 0 && r.skippedDismissed === 0 && r.decisions.trivial === 0
  return [
    nothingNew ? L.value.extractNoNew : fill(L.value.extractSummary, {
      created: r.created.length, existing: r.skippedExisting, dismissed: r.skippedDismissed, trivial: r.decisions.trivial,
    }),
    fill(L.value.extractDecisions, {
      days: r.days, inWindow: r.decisions.inWindow, withNote: r.decisions.withNote, notHuman: r.decisions.notHuman,
    }),
    fill(L.value.extractNeedsInput, {
      boards: r.needsInput.boards, windows: r.needsInput.windows, resolved: r.needsInput.resolved,
      comments: r.needsInput.comments, human: r.needsInput.humanComments,
    }),
    ...(r.deciders.length ? [fill(L.value.extractDeciders, {
      rows: r.deciders.map((d) => fill(L.value.deciderRow, { name: d.name, kind: kindWord(d.kind), count: d.decided })).join(' · '),
    })] : []),
  ]
})

const extractProblems = computed(() => Object.values(extractResult.value?.problems ?? {}))

async function toggle(c: ConstraintCardDto): Promise<void> {
  error.value = ''
  try {
    await constraintsApi.update(c.id, {
      statement: c.statement, sourceAnchor: c.sourceAnchor, scope: c.scope,
      ...(c.effectiveRun ? { effectiveRun: c.effectiveRun } : {}), enabled: !c.enabled,
    })
    await load()
  } catch (e) {
    error.value = String((e as Error).message || e)
  }
}

async function remove(c: ConstraintCardDto): Promise<void> {
  error.value = ''
  try {
    const res = await constraintsApi.remove(c.id)
    // 删候选时服务端顺手记弃用；没记上就如实提示（下次提取这张卡可能再出现）。
    // 放在重载之后写：重载会先清掉错误行
    await load()
    if (res.warning) error.value = res.warning
  } catch (e) {
    error.value = String((e as Error).message || e)
  }
}

async function runPreview(): Promise<void> {
  previewBusy.value = true
  preview.value = null
  try {
    preview.value = await constraintsApi.preview({
      ...(previewTarget.value.column.trim() ? { column: previewTarget.value.column.trim() } : {}),
      ...(previewTarget.value.specialist.trim() ? { specialist: previewTarget.value.specialist.trim() } : {}),
      ...(previewTarget.value.title.trim() ? { title: previewTarget.value.title.trim() } : {}),
    })
  } catch (e) {
    error.value = String((e as Error).message || e)
  } finally {
    previewBusy.value = false
  }
}

function scopeText(c: ConstraintCardDto): string {
  const parts: string[] = []
  if (c.scope.columns?.length) parts.push(`${L.value.colColumns}: ${c.scope.columns.join('/')}`)
  if (c.scope.specialists?.length) parts.push(`${L.value.colSpecialists}: ${c.scope.specialists.join('/')}`)
  if (c.scope.keywords?.length) parts.push(`${L.value.colKeywords}: ${c.scope.keywords.join('/')}`)
  return parts.join(' · ')
}

/** 来源列：提取候选显示「人工裁决（驳回）· 日期 · 板/任务」；手建卡照显示来源锚原文。 */
function sourceText(c: ConstraintCardDto): string {
  const k = c.correction
  if (!k) return c.sourceAnchor
  const what = k.signal === 'decision'
    ? `${L.value.srcDecision}（${k.decision === 'rejected' ? L.value.srcRejected : L.value.srcApproved}）`
    : L.value.srcNeedsInput
  return [what, k.day, k.origin].filter(Boolean).join(' · ')
}
</script>

<template>
  <div data-testid="ontology-constraints">
    <h3 class="onto__subtitle">{{ L.title }}</h3>
    <p class="onto__hint">{{ L.note }}</p>
    <p v-if="error" class="onto__error" data-testid="ontology-constraints-error">{{ error }}</p>

    <section v-if="canExtract" class="ctr-extract" data-testid="ontology-ctr-extract">
      <h4 class="onto__subtitle">{{ L.extractTitle }}</h4>
      <p class="onto__hint">{{ L.extractNote }}</p>
      <div class="ctr-form">
        <input v-model.number="extractDays" type="number" min="1" max="365" :placeholder="L.extractDays" :aria-label="L.extractDays" data-testid="ontology-ctr-extract-days">
        <button type="button" class="onto__btn" data-testid="ontology-ctr-extract-button" :disabled="extractBusy" @click="extract">
          {{ extractBusy ? L.extractBusy : L.extractButton }}
        </button>
      </div>
      <div v-if="extractResult" class="ctr-extract__result" data-testid="ontology-ctr-extract-result">
        <p v-for="(line, i) in extractLines" :key="i">{{ line }}</p>
        <p v-for="text in extractProblems" :key="text" class="ctr-extract__problem" data-testid="ontology-ctr-extract-problem">{{ text }}</p>
      </div>
    </section>

    <table class="onto-table" v-if="cards.length">
      <thead>
        <tr>
          <th>{{ L.colId }}</th><th>{{ L.colStatement }}</th><th>{{ L.colScope }}</th>
          <th>{{ L.colSource }}</th><th>{{ L.colRun }}</th><th>{{ L.colEnabled }}</th><th></th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="c in cards" :key="c.id" :class="{ 'ctr-row--editing': c.id === editingId }" :data-testid="`ontology-ctr-row-${c.id}`">
          <td>{{ c.id }}</td>
          <td>
            <span v-if="c.correction" class="ctr-tag" :data-testid="`ontology-ctr-candidate-${c.id}`">{{ L.candidateTag }}</span>
            {{ c.statement }}
          </td>
          <td>{{ scopeText(c) }}</td>
          <td :title="c.sourceAnchor" :data-testid="`ontology-ctr-source-${c.id}`">{{ sourceText(c) }}</td>
          <td>{{ c.effectiveRun || '—' }}</td>
          <td>{{ c.enabled ? L.on : L.off }}</td>
          <td>
            <button type="button" class="onto__btn" :data-testid="`ontology-ctr-edit-${c.id}`" @click="startEdit(c)">{{ L.edit }}</button>
            <button type="button" class="onto__btn" @click="toggle(c)">{{ c.enabled ? L.disable : L.enable }}</button>
            <button type="button" class="onto__btn" @click="remove(c)">{{ L.remove }}</button>
          </td>
        </tr>
      </tbody>
    </table>
    <p v-else-if="!busy" class="onto__hint">{{ L.empty }}</p>

    <h4 class="onto__subtitle" data-testid="ontology-ctr-form-title">{{ editingId ? fill(L.editingTitle, { id: editingId }) : L.formTitle }}</h4>
    <div class="ctr-form">
      <textarea v-model="form.statement" rows="2" :placeholder="L.phStatement" data-testid="ontology-ctr-statement" />
      <input v-model="form.columns" :placeholder="L.phColumns" data-testid="ontology-ctr-columns">
      <input v-model="form.specialists" :placeholder="L.phSpecialists" data-testid="ontology-ctr-specialists">
      <input v-model="form.keywords" :placeholder="L.phKeywords" data-testid="ontology-ctr-keywords">
      <input v-model="form.sourceAnchor" :placeholder="L.phSource" data-testid="ontology-ctr-source-input">
      <input v-model="form.effectiveRun" :placeholder="L.phRun" data-testid="ontology-ctr-run">
      <template v-if="editingId">
        <button type="button" class="onto__btn" data-testid="ontology-ctr-save" @click="saveEdit">{{ L.saveEdit }}</button>
        <button type="button" class="onto__btn" data-testid="ontology-ctr-cancel" @click="cancelEdit">{{ L.cancelEdit }}</button>
      </template>
      <button v-else type="button" class="onto__btn" data-testid="ontology-ctr-create" @click="create">{{ L.create }}</button>
    </div>

    <h4 class="onto__subtitle">{{ L.previewTitle }}</h4>
    <div class="ctr-form">
      <input v-model="previewTarget.column" :placeholder="L.phPreviewColumn">
      <input v-model="previewTarget.specialist" :placeholder="L.phPreviewSpecialist">
      <input v-model="previewTarget.title" :placeholder="L.phPreviewTitle">
      <button type="button" class="onto__btn" data-testid="ontology-ctr-preview" :disabled="previewBusy" @click="runPreview">{{ L.preview }}</button>
    </div>
    <pre v-if="preview" class="onto__pre" data-testid="ontology-ctr-preview-out">{{ preview.briefLine || L.previewNone }}</pre>
  </div>
</template>

<style scoped lang="scss">
.ctr-form {
  display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  gap: 8px; margin: 8px 0 16px;
  textarea { grid-column: 1 / -1; }
  // 输入框跟主题走：不设的话是浏览器默认的白底，深色主题下很扎眼
  input, textarea { padding: 6px 8px; border: 1px solid var(--border-color); border-radius: 6px; font: inherit; color: inherit; background: var(--bg-secondary); }
}
.ctr-extract {
  margin: 12px 0 16px;
  padding: 12px 14px;
  border: 1px solid var(--border-color);
  border-radius: 8px;
  .ctr-form { margin-bottom: 0; }
  &__result {
    margin-top: 10px;
    p { margin: 2px 0; }
  }
  &__problem { color: var(--warning-color, #b7791f); }
}
// 父视图 OntologyView 的样式是局部作用域，够不到本组件：这里用到的 onto-* 类要在这里自己定义，
// 否则表格没有边框与内边距、按钮是浏览器默认样式（2026-12-20 走查时发现，此前一直如此）。取值与父视图一致。
.onto__subtitle { margin: 16px 0 6px; font-size: 13.5px; font-weight: 600; }
p.onto__hint { font-size: 12px; opacity: 0.7; margin: 0; line-height: 1.6; }
p.onto__error { color: var(--error); font-size: 13px; margin: 8px 0; }
.onto__btn {
  border: 1px solid var(--border-color); background: var(--bg-secondary); border-radius: 8px;
  padding: 6px 14px; cursor: pointer; font-size: 13px; color: inherit;
  &:disabled { opacity: 0.5; cursor: wait; }
}
.onto__pre {
  border: 1px solid var(--border-color); border-radius: 12px; padding: 12px;
  font-size: 11.5px; line-height: 1.5; margin: 0; white-space: pre-wrap; word-break: break-all;
  background: var(--bg-secondary);
}
.onto-table {
  width: 100%; border-collapse: collapse; font-size: 12.5px;
  th, td { border-bottom: 1px solid var(--border-color); text-align: left; padding: 7px 14px 7px 0; vertical-align: top; }
  th { font-weight: 600; opacity: 0.8; white-space: nowrap; padding-bottom: 4px; }
  // 约束陈述这一列可换行并占住宽度；其余列不换行，免得适用范围与来源锚两列的文字贴在一起
  td { white-space: nowrap; }
  td:nth-child(2) { white-space: normal; min-width: 220px; }
  td:last-child { white-space: nowrap; }
  button + button { margin-left: 6px; }
}
.ctr-tag {
  display: inline-block;
  margin-right: 6px;
  padding: 0 6px;
  border: 1px solid currentColor;
  border-radius: 4px;
  font-size: 12px;
  line-height: 18px;
  white-space: nowrap;
}
.ctr-row--editing td {
  border-left: 2px solid var(--primary-color, #3182ce);
}
</style>
