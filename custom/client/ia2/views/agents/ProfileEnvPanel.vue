<!-- overlay/custom/client/ia2/views/agents/ProfileEnvPanel.vue -->
<!-- N01 profile 环境变量编辑面板：表格键/值（敏感值掩码展示＋「我确认修改敏感值」
     确认位）/整表保存 PUT /api/userenv/profiles/<name>/env；成功 toast 带备份文件名，
     重启提示不自动重启（spec D1）。敏感判定/编辑态/载荷构造的纯函数在
     ia2/utils/userenv.ts（视图与测试同源）。
     版本前置与回滚（规格 2026-12-25-agentteams-delta-landings.md 变更一）：保存带上读取到的
     版本号；服务端判这张表已被别人改过（409 stale_revision）时提示并给「重新加载」，
     不重试、不静默覆盖。面板列出备份并提供回滚入口，回滚会改敏感键值时沿用确认位。 -->
<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { authFetch } from '../../../ide/utils/auth-fetch'
import { showToast } from '../../../ide/utils/toast'
import {
  backupLabel, backupTimeLabel, buildPutEntries, buildRollbackRequest, buildSavePayload, editStateOf,
  isStaleRevision, needsSensitiveConfirm, rollbackSensitiveKeys,
  type EnvEntryDto, type EnvErrorBody, type EnvRow, type ProfileEnvDto, type PutEnvResultDto,
  type RollbackEnvResultDto,
} from '../../utils/userenv'

const props = defineProps<{ profile: string }>()

/** 与服务端 ENV_KEY_RE 同源的键名形态（前端预检，最终裁决在服务端 422） */
const ENV_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/
/** 写入后需重启该档案的网关才生效；默认不自动重启 */
const RESTART_HINT = '重启该档案网关后生效'
/** 视图过期时给用户的一句话（规格变更一给定） */
const STALE_NOTICE = '这张表已被别人改过，请重新加载后合并你的修改'

const rows = ref<EnvRow[]>([])
const loading = ref(true)
const error = ref('')
const note = ref('')
const saving = ref(false)
const confirmSensitive = ref(false)
const missing = ref(false)
/** 读取到的 .env 版本号；undefined=还没读到过，保存时不做版本前置 */
const revision = ref<string | null | undefined>(undefined)
/** 是否成功读到过这张表：没读到过就不许保存（旧服务端不返回版本号时这里照样为 true） */
const loaded = ref(false)
/** 备份文件名，新的在前 */
const backups = ref<string[]>([])
/** 保存被判视图过期：显示提示与「重新加载」，重新加载成功才清除 */
const stale = ref(false)
/** 回滚会改动敏感键值、还没确认时的目标备份；空串=没有待确认的回滚 */
const rollbackTarget = ref('')
const rollbackProblems = ref<string[]>([])
const rollbackConfirmed = ref(false)

const confirmNeeded = computed(() => needsSensitiveConfirm(rows.value))

function rowsFromEntries(entries: readonly EnvEntryDto[]): EnvRow[] {
  return entries.map((e) => ({
    key: e.key,
    value: e.valueMasked,
    sensitive: e.sensitive,
    edited: false,
    draft: '',
  }))
}

function profileEnvUrl(): string {
  return `/api/userenv/profiles/${encodeURIComponent(props.profile)}/env`
}

async function fetchEnv(): Promise<ProfileEnvDto> {
  const res = await authFetch(profileEnvUrl())
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return await res.json() as ProfileEnvDto
}

function clearRollbackConfirm(): void {
  rollbackTarget.value = ''
  rollbackProblems.value = []
  rollbackConfirmed.value = false
}

/** 服务端视图落到面板状态的唯一入口：首载、重新加载与写后刷新都走这里 */
function applyLoaded(body: ProfileEnvDto): void {
  rows.value = rowsFromEntries(body.entries)
  missing.value = body.missing === true
  revision.value = body.revision
  backups.value = body.backups ?? []
  loaded.value = true
  confirmSensitive.value = false
  stale.value = false
  clearRollbackConfirm()
}

async function load(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    applyLoaded(await fetchEnv())
  } catch (e) {
    error.value = String(e)
  } finally {
    loading.value = false
  }
}
onMounted(() => { void load() })

/** 写入成功后重新拉一次版本号与备份清单。拉不到时版本号停在旧值：下次保存会被
 *  服务端判过期并引导重新加载，不会静默覆盖别人的改动 */
async function refreshAfterWrite(): Promise<void> {
  try {
    applyLoaded(await fetchEnv())
  } catch { /* 已落盘的结果不动，见上 */ }
}

function startEdit(r: EnvRow): void { r.edited = true }
function cancelEdit(r: EnvRow): void { r.edited = false; r.draft = '' }
function addRow(): void {
  rows.value.push({ key: '', value: '', sensitive: false, edited: false, draft: '' })
}

async function save(): Promise<void> {
  if (saving.value) return
  // 没成功读到过这张表就不许保存：读取失败时表格是空的，整表保存会把线上配置清空（有备份也是事故）
  if (!loaded.value) {
    note.value = '还没有成功读取到这张表，不能保存：请先点「刷新」加载后再改'
    return
  }
  const entries = buildPutEntries(rows.value)
  const bad = entries.find((e) => !ENV_KEY_RE.test(e.key))
  if (bad) {
    note.value = `键名非法（须字母/下划线开头）：${bad.key || '(空)'}`
    return
  }
  saving.value = true
  note.value = ''
  try {
    const res = await authFetch(profileEnvUrl(), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(buildSavePayload(rows.value, confirmNeeded.value && confirmSensitive.value, revision.value)),
    })
    const body = await res.json() as PutEnvResultDto & EnvErrorBody
    if (!res.ok || !body.ok) {
      if (isStaleRevision(res.status, body)) {
        // 不重试、不覆盖：手里的表已过期，交给用户重新加载后合并
        stale.value = true
        return
      }
      // 409 敏感未确认：回显键名清单，提示勾选确认位
      note.value = body.problems?.length
        ? `${body.error ?? '保存失败'}：${body.problems.join('、')}`
        : `保存失败：${body.error ?? `HTTP ${res.status}`}`
      return
    }
    rows.value = rowsFromEntries(body.entries)
    missing.value = false
    confirmSensitive.value = false
    if (body.written) {
      showToast(body.backup ? `已保存（备份 ${body.backup}）；${RESTART_HINT}` : `已保存；${RESTART_HINT}`, 'info')
      note.value = body.backup ? `已保存，备份 ${body.backup}` : '已保存'
      await refreshAfterWrite()
    } else {
      note.value = '无变更（同键同值跳写）'
    }
  } catch (e) {
    note.value = `保存失败：${String(e)}`
  } finally {
    saving.value = false
  }
}

/** 列表上的回滚入口：回滚会丢掉本页面尚未保存的修改，先确认一次 */
function askRollback(backup: string): void {
  if (saving.value) return
  const ok = window.confirm('回滚会丢弃本页面尚未保存的修改，并把当前 .env 换成这份备份的内容（当前内容会先另存为备份，可再回滚）。确定回滚？')
  if (ok) void rollbackTo(backup)
}

async function rollbackTo(backup: string): Promise<void> {
  if (saving.value) return
  saving.value = true
  note.value = ''
  try {
    const { url, init } = buildRollbackRequest(props.profile, backup, rollbackConfirmed.value)
    const res = await authFetch(url, init)
    const body = await res.json() as RollbackEnvResultDto & EnvErrorBody
    if (!res.ok || !body.ok) {
      const sensitiveKeys = rollbackSensitiveKeys(res.status, body)
      if (sensitiveKeys) {
        // 会改动敏感键值：进入确认态，勾选确认位后再提交
        rollbackTarget.value = backup
        rollbackProblems.value = sensitiveKeys
        rollbackConfirmed.value = false
        return
      }
      note.value = body.problems?.length
        ? `${body.error ?? '回滚失败'}：${body.problems.join('、')}`
        : `回滚失败：${body.error ?? `HTTP ${res.status}`}`
      return
    }
    rows.value = rowsFromEntries(body.entries)
    missing.value = false
    revision.value = body.revision
    stale.value = false
    clearRollbackConfirm()
    if (body.written) {
      showToast(body.backup ? `已回滚到 ${backupLabel(backup)} 的备份（此前内容另存为 ${body.backup}）；${RESTART_HINT}` : `已回滚到 ${backupLabel(backup)} 的备份；${RESTART_HINT}`, 'info')
      note.value = body.backup ? `已回滚，此前内容另存为 ${body.backup}` : '已回滚'
    } else {
      note.value = '这份备份与当前内容一致，未做改动'
    }
    await refreshAfterWrite()
  } catch (e) {
    note.value = `回滚失败：${String(e)}`
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="uep" :data-testid="`uep-${profile}`">
    <div class="uep__head">
      <span class="uep__title">环境变量（{{ profile }}/.env）</span>
      <button type="button" class="uep__btn" :data-testid="`uep-refresh-${profile}`" @click="load">刷新</button>
      <button type="button" class="uep__btn" :data-testid="`uep-add-${profile}`" @click="addRow">添加一行</button>
      <button type="button" class="uep__btn uep__btn--primary" :data-testid="`uep-save-${profile}`" :disabled="saving || !loaded" @click="save">保存</button>
    </div>
    <p v-if="error" class="uep__error" :data-testid="`uep-error-${profile}`">{{ error }}</p>
    <p v-else-if="loading" class="uep__hint">载入中…</p>
    <p v-else-if="missing" class="uep__hint">该档案尚无 .env 文件，首次保存将创建（写入后需重启网关生效）。</p>
    <table v-else class="uep__table" :data-testid="`uep-table-${profile}`">
      <thead><tr><th>键</th><th>值</th><th>敏感</th><th /></tr></thead>
      <tbody>
        <tr v-for="(r, i) in rows" :key="i" :data-testid="`uep-row-${i}`">
          <td><input v-model="r.key" class="uep__input uep__key" :data-testid="`uep-key-${i}`" placeholder="KEY"></td>
          <td>
            <!-- 非敏感：明文就地编辑 -->
            <input v-if="editStateOf(r) === 'plain'" v-model="r.value" class="uep__input" :data-testid="`uep-val-${i}`">
            <!-- 敏感未动：掩码展示＋修改入口（掩码串回传=服务端保持现值） -->
            <template v-else-if="editStateOf(r) === 'sensitive-intact'">
              <span class="uep__mask" :data-testid="`uep-mask-${i}`">{{ r.value }}</span>
              <button type="button" class="uep__btn" :data-testid="`uep-edit-${i}`" @click="startEdit(r)">修改</button>
            </template>
            <!-- 敏感编辑中：草稿输入（保存须确认位） -->
            <template v-else>
              <input v-model="r.draft" class="uep__input" :data-testid="`uep-draft-${i}`" placeholder="新值（保存需勾选确认）">
              <button type="button" class="uep__btn" :data-testid="`uep-canceledit-${i}`" @click="cancelEdit(r)">取消</button>
            </template>
          </td>
          <td class="uep__sens" :class="{ 'uep__sens--yes': r.sensitive }">{{ r.sensitive ? '是' : '否' }}</td>
          <td><button type="button" class="uep__btn uep__btn--danger" :data-testid="`uep-del-${i}`" @click="rows.splice(i, 1)">删除</button></td>
        </tr>
      </tbody>
    </table>
    <!-- 保存被判视图过期：只提示与引导重新加载，不再提交手里的表 -->
    <div v-if="stale" class="uep__stale" role="alert" :data-testid="`uep-stale-${profile}`">
      <span>{{ STALE_NOTICE }}</span>
      <button type="button" class="uep__btn uep__btn--primary" :data-testid="`uep-reload-${profile}`" @click="load">重新加载</button>
    </div>
    <label v-if="confirmNeeded" class="uep__confirm" :data-testid="`uep-confirmbox-${profile}`">
      <input v-model="confirmSensitive" type="checkbox" :data-testid="`uep-confirm-${profile}`">
      我确认修改敏感值
    </label>
    <p v-if="note" class="uep__note" :data-testid="`uep-note-${profile}`">{{ note }}</p>
    <!-- 历史备份：新的在前；每份都可回滚（回滚前服务端先把现状另存一份） -->
    <div v-if="backups.length > 0" class="uep__backups" :data-testid="`uep-backups-${profile}`">
      <span class="uep__subtitle">历史备份</span>
      <ul class="uep__baklist">
        <li v-for="(b, i) in backups" :key="b" class="uep__bakrow" :data-testid="`uep-bak-${i}`">
          <span class="uep__baktime">{{ backupLabel(b) }}</span>
          <span v-if="backupTimeLabel(b)" class="uep__bakname">{{ b }}</span>
          <button type="button" class="uep__btn" :data-testid="`uep-rollback-${i}`" :disabled="saving" @click="askRollback(b)">回滚到此备份</button>
        </li>
      </ul>
    </div>
    <!-- 回滚会改动敏感键值：列出键名，勾选确认位后再提交 -->
    <div v-if="rollbackTarget" class="uep__rollback" :data-testid="`uep-rollbackbox-${profile}`">
      <p class="uep__note" :data-testid="`uep-rollbacknote-${profile}`">
        回滚到 {{ backupLabel(rollbackTarget) }} 的备份会改动这些敏感值：{{ rollbackProblems.join('、') }}
      </p>
      <label class="uep__confirm">
        <input v-model="rollbackConfirmed" type="checkbox" :data-testid="`uep-rollbackcheck-${profile}`">
        我确认修改敏感值
      </label>
      <button type="button" class="uep__btn uep__btn--danger" :data-testid="`uep-rollbackgo-${profile}`" :disabled="saving" @click="rollbackTo(rollbackTarget)">确认回滚</button>
      <button type="button" class="uep__btn" :data-testid="`uep-rollbackcancel-${profile}`" @click="clearRollbackConfirm">取消</button>
    </div>
  </div>
</template>

<style scoped lang="scss">
.uep { display: flex; flex-direction: column; gap: 8px; border: 1px dashed var(--border-color); border-radius: var(--radius-standard, 8px); padding: 10px 12px; }
.uep__head { display: flex; align-items: center; gap: 8px; }
.uep__title { font-size: 12px; font-weight: 600; white-space: nowrap; }
.uep__btn { border: 1px solid var(--border-color); background: transparent; border-radius: calc(var(--radius-standard, 8px) - 3px); font-size: 11px; padding: 2px 8px; cursor: pointer; margin-left: 4px;
  &:disabled { opacity: 0.5; cursor: wait; } }
.uep__btn--primary { color: var(--ia-fresh, #17663a); border-color: var(--ia-fresh, #17663a); }
.uep__btn--danger { color: var(--ia-fail, #b3261e); }
.uep__hint { font-size: 11.5px; color: var(--text-muted); margin: 0; }
.uep__error { color: var(--ia-fail, #b3261e); font-size: 12px; margin: 0; }
.uep__note { font-size: 11px; color: var(--text-muted); margin: 0; }
.uep__table { width: 100%; border-collapse: collapse; font-size: 12px; th, td { border: 1px solid var(--border-color); padding: 4px 8px; text-align: left; vertical-align: middle; } }
.uep__input { width: 100%; min-width: 180px; border: 1px solid var(--border-color); border-radius: calc(var(--radius-standard, 8px) - 3px); padding: 3px 8px; font-size: 12px; background: transparent; color: inherit; }
.uep__key { font-weight: 600; min-width: 140px; }
.uep__mask { font-family: monospace; color: var(--text-muted); margin-right: 6px; }
.uep__sens { color: var(--text-muted); white-space: nowrap; }
.uep__sens--yes { color: var(--ia-stale, #7a5a06); font-weight: 600; }
.uep__confirm { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--ia-stale, #7a5a06); }
.uep__stale { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; font-size: 12px; color: var(--ia-stale, #7a5a06); }
.uep__subtitle { font-size: 11.5px; font-weight: 600; color: var(--text-muted); }
.uep__backups { display: flex; flex-direction: column; gap: 4px; }
.uep__baklist { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }
.uep__bakrow { display: flex; align-items: center; gap: 8px; font-size: 11.5px; }
.uep__baktime { white-space: nowrap; }
.uep__bakname { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: monospace; color: var(--text-muted); }
.uep__rollback { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; color: var(--ia-stale, #7a5a06); }
</style>
