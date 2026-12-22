<!-- 团队上下文共享与知识编译区块（2026-12-22 吸收 L058）。
     挂在治理「组织与知识」页签内，遵守单层页签纪律（卡片内并列小节、不再套内部 tab 导航）。
     各小节独立取数与失败态：某一接口失败只影响它自己那块，其余照常显示；失败时清空旧数据不冒充新鲜结果。 -->
<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { governanceMessages } from '@/custom/governance/i18n'
import {
  compileContextShare,
  createContextPoolItem,
  fetchContextLayerL2,
  fetchContextCompileStatus,
  fetchContextLayers,
  fetchContextPool,
  fetchContextProcessIndex,
  installContextConventions,
  previewContextColdStart,
  shareContextPoolItem,
  unshareContextPoolItem,
  type ContextColdStartDto,
  type ContextCompileResultDto,
  type ContextL2ExcerptDto,
  type ContextLayersDto,
  type ContextPoolItemDto,
  type ContextProcessIndexDto,
} from '@/custom/governance/api/harness'

const i18nCtx = useI18n()
const locale = computed(() => String((i18nCtx as { locale?: { value?: string } })?.locale?.value ?? 'zh'))
const L = computed(() =>
  locale.value.startsWith('zh')
    ? governanceMessages.zh.governance.contextShare
    : governanceMessages.en.governance.contextShare,
)

// ---- 1. 上下文池 ----
const poolScope = ref<'mine' | 'team' | 'all'>('mine')
const poolTeamKey = ref('')
const poolQ = ref('')
const poolItems = ref<ContextPoolItemDto[]>([])
const poolError = ref('')
const poolBusy = ref(false)
const newKind = ref('fact')
const newText = ref('')
const newSourceRef = ref('')
const sharingId = ref('')
const shareTeamKeyInput = ref('')

async function loadPool(): Promise<void> {
  poolBusy.value = true
  poolError.value = ''
  try {
    const res = await fetchContextPool({
      visibilityScope: poolScope.value,
      ...(poolTeamKey.value.trim() ? { teamKey: poolTeamKey.value.trim() } : {}),
      ...(poolQ.value.trim() ? { q: poolQ.value.trim() } : {}),
    })
    poolItems.value = res.items ?? []
  } catch (e) {
    poolItems.value = []
    poolError.value = e instanceof Error ? e.message : String(e)
  } finally {
    poolBusy.value = false
  }
}

async function setScope(s: 'mine' | 'team' | 'all'): Promise<void> {
  poolScope.value = s
  resetL2Selection()
  await Promise.all([loadPool(), loadLayers()])
}

async function runPoolQuery(): Promise<void> {
  resetL2Selection()
  await Promise.all([loadPool(), loadLayers()])
}

async function submitCreate(): Promise<void> {
  poolError.value = ''
  try {
    await createContextPoolItem({ kind: newKind.value, text: newText.value, sourceRef: newSourceRef.value })
    newText.value = ''
    resetL2Selection()
    await Promise.all([loadPool(), loadLayers()])
  } catch (e) {
    poolError.value = e instanceof Error ? e.message : String(e)
  }
}

function beginShare(item: ContextPoolItemDto): void {
  sharingId.value = item.id
  shareTeamKeyInput.value = item.teamKey ?? poolTeamKey.value ?? ''
}

async function confirmShare(item: ContextPoolItemDto): Promise<void> {
  poolError.value = ''
  try {
    await shareContextPoolItem(item.id, { teamKey: shareTeamKeyInput.value.trim() })
    sharingId.value = ''
    resetL2Selection()
    await Promise.all([loadPool(), loadLayers()])
  } catch (e) {
    const code = (e as { code?: unknown } | null)?.code
    const base = e instanceof Error ? e.message : String(e)
    poolError.value = code === 'secret_in_text' ? `${base} — ${L.value.secretHint}` : base
  }
}

async function doUnshare(item: ContextPoolItemDto): Promise<void> {
  poolError.value = ''
  try {
    await unshareContextPoolItem(item.id)
    resetL2Selection()
    await Promise.all([loadPool(), loadLayers()])
  } catch (e) {
    poolError.value = e instanceof Error ? e.message : String(e)
  }
}

// ---- 2. L0/L1 概览与知识编译 ----
const layersData = ref<ContextLayersDto['view'] | null>(null)
const layersRefresh = ref<ContextLayersDto['refresh'] | null>(null)
const layersError = ref('')
const l2OpenIndex = ref<number | null>(null)
const l2Excerpt = ref<ContextL2ExcerptDto['excerpt'] | null>(null)
const l2Busy = ref(false)
const compileStatusInfo = ref<{ mode?: string; lastCompiledAt?: string; pageCount: number } | null>(null)

function resetL2Selection(): void {
  l2OpenIndex.value = null
  l2Excerpt.value = null
}

async function loadCompileStatus(): Promise<void> {
  try {
    const res = await fetchContextCompileStatus(compileName.value.trim())
    if (res.status && res.status.available) {
      compileStatusInfo.value = { mode: res.status.mode, lastCompiledAt: res.status.lastCompiledAt, pageCount: (res.status.pages ?? []).length }
    } else {
      compileStatusInfo.value = null
    }
  } catch {
    compileStatusInfo.value = null
  }
}

async function loadLayers(): Promise<void> {
  layersError.value = ''
  resetL2Selection()
  try {
    const prevL0 = layersData.value?.l0
    const res = await fetchContextLayers({
      visibilityScope: poolScope.value,
      ...(poolTeamKey.value.trim() ? { teamKey: poolTeamKey.value.trim() } : {}),
      detail: 'overview',
      ...(prevL0 !== undefined ? { knownL0: prevL0 } : {}),
      ...(layersRefresh.value ? { pendingChanges: layersRefresh.value.nextPendingChanges } : {}),
    })
    if (res.available === false || !res.view) {
      layersData.value = null
      layersRefresh.value = null
      layersError.value = res.note || L.value.layersUnavailable
      return
    }
    layersData.value = res.view
    layersRefresh.value = res.refresh ?? null
  } catch (e) {
    layersData.value = null
    layersRefresh.value = null
    layersError.value = e instanceof Error ? e.message : String(e)
  }
}

const refreshLabelText = computed(() => {
  const action = layersRefresh.value?.action
  if (action === 'noop') return L.value.actionNoop
  if (action === 'mark-pending') return L.value.actionPending
  return L.value.actionNow
})

async function toggleL2(index: number): Promise<void> {
  if (l2OpenIndex.value === index) {
    l2OpenIndex.value = null
    l2Excerpt.value = null
    return
  }
  l2Busy.value = true
  layersError.value = ''
  try {
    const res = await fetchContextLayerL2({
      refIndex: index,
      visibilityScope: poolScope.value,
      ...(poolTeamKey.value.trim() ? { teamKey: poolTeamKey.value.trim() } : {}),
    })
    if (res.available === false || !res.excerpt) {
      l2Excerpt.value = null
      l2OpenIndex.value = null
      layersError.value = res.note || L.value.l2Title
      return
    }
    l2OpenIndex.value = index
    l2Excerpt.value = res.excerpt
  } catch (e) {
    l2OpenIndex.value = null
    l2Excerpt.value = null
    layersError.value = e instanceof Error ? e.message : String(e)
  } finally {
    l2Busy.value = false
  }
}

const compileName = ref('team-context')
const compileProfile = ref<'project-wiki' | 'team-playbook'>('project-wiki')
const compileTeamKey = ref('default')
const compileResult = ref<ContextCompileResultDto['result'] | null>(null)
const compileWarnings = ref<string[]>([])
const compileError = ref('')
const compileBusy = ref(false)

async function runCompile(): Promise<void> {
  compileBusy.value = true
  compileError.value = ''
  compileWarnings.value = []
  try {
    const res = await compileContextShare({
      name: compileName.value.trim(),
      profile: compileProfile.value,
      teamKey: compileTeamKey.value.trim(),
    })
    compileResult.value = res.result ?? null
    compileWarnings.value = res.warnings ?? []
  } catch (e) {
    compileResult.value = null
    compileError.value = e instanceof Error ? e.message : String(e)
  } finally {
    compileBusy.value = false
    void loadCompileStatus()
  }
}

// ---- 3. 过程上下文只读索引 ----
const processReport = ref<ContextProcessIndexDto['report'] | null>(null)
const processError = ref('')

async function loadProcess(): Promise<void> {
  processError.value = ''
  try {
    const res = await fetchContextProcessIndex({ limit: 30 })
    processReport.value = res.report ?? null
  } catch (e) {
    processReport.value = null
    processError.value = e instanceof Error ? e.message : String(e)
  }
}

const pendingPreview = computed(() => (processReport.value?.pendingItems ?? []).slice(0, 5))
const decisionPreview = computed(() => (processReport.value?.decisions ?? []).slice(0, 5))
const rejectedPreview = computed(() => (processReport.value?.rejectedAlternatives ?? []).slice(0, 5))

// ---- 4. 协作约定候选与 14 天盘点预演 ----
const convBusy = ref(false)
const convInstalled = ref<number | null>(null)
const convSkippedExisting = ref(0)
const convSkippedDismissed = ref(0)
const convError = ref('')

async function runInstallConventions(): Promise<void> {
  convBusy.value = true
  convError.value = ''
  try {
    const res = await installContextConventions()
    convInstalled.value = res.result?.installed ?? 0
    convSkippedExisting.value = res.result?.skippedExisting ?? 0
    convSkippedDismissed.value = res.result?.skippedDismissed ?? 0
  } catch (e) {
    convInstalled.value = null
    convError.value = e instanceof Error ? e.message : String(e)
  } finally {
    convBusy.value = false
  }
}

const onboardDays = ref(14)
const onboardBusy = ref(false)
const onboardPlan = ref<ContextColdStartDto['plan'] | null>(null)
const onboardNote = ref('')
const onboardError = ref('')

async function runOnboardPreview(): Promise<void> {
  onboardBusy.value = true
  onboardError.value = ''
  try {
    const res = await previewContextColdStart({ days: onboardDays.value })
    onboardPlan.value = res.plan ?? null
    onboardNote.value = res.note || L.value.dryRunNote
  } catch (e) {
    onboardPlan.value = null
    onboardError.value = e instanceof Error ? e.message : String(e)
  } finally {
    onboardBusy.value = false
  }
}

async function refreshAll(): Promise<void> {
  await Promise.all([loadPool(), loadLayers(), loadProcess()])
}

onMounted(() => {
  void refreshAll()
  void loadCompileStatus()
})
</script>

<template>
  <section class="cs" data-testid="context-share-section">
    <header class="cs__head">
      <div>
        <h3 class="cs__title">{{ L.title }}</h3>
        <p class="cs__sub">{{ L.sub }}</p>
      </div>
      <button type="button" class="cs__btn" data-testid="context-share-refresh" :disabled="poolBusy" @click="refreshAll">
        {{ poolBusy ? L.loading : L.queryBtn }}
      </button>
    </header>

    <!-- 1. 个人与团队上下文池 -->
    <div class="cs__block" data-testid="context-share-pool-block">
      <h4 class="cs__h4">{{ L.poolTitle }}</h4>
      <div class="cs__row">
        <button
          type="button"
          class="cs__chip-btn"
          :class="{ 'cs__chip-btn--on': poolScope === 'mine' }"
          data-testid="context-share-scope-mine"
          @click="setScope('mine')"
        >{{ L.scopeMine }}</button>
        <button
          type="button"
          class="cs__chip-btn"
          :class="{ 'cs__chip-btn--on': poolScope === 'team' }"
          data-testid="context-share-scope-team"
          @click="setScope('team')"
        >{{ L.scopeTeam }}</button>
        <button
          type="button"
          class="cs__chip-btn"
          :class="{ 'cs__chip-btn--on': poolScope === 'all' }"
          data-testid="context-share-scope-all"
          @click="setScope('all')"
        >{{ L.scopeAll }}</button>
        <input v-model="poolTeamKey" class="cs__input" :placeholder="L.teamKeyPlaceholder" data-testid="context-share-teamkey-input" />
        <input v-model="poolQ" class="cs__input cs__input--grow" :placeholder="L.qPlaceholder" data-testid="context-share-q-input" />
        <button type="button" class="cs__btn" data-testid="context-share-query" @click="runPoolQuery">{{ L.queryBtn }}</button>
      </div>
      <div class="cs__row">
        <select v-model="newKind" class="cs__input cs__input--narrow" data-testid="context-share-new-kind">
          <option value="fact">fact</option>
          <option value="preference">preference</option>
          <option value="decision">decision</option>
          <option value="experience">experience</option>
          <option value="note">note</option>
        </select>
        <input v-model="newText" class="cs__input cs__input--grow" :placeholder="L.textPlaceholder" data-testid="context-share-new-text" />
        <input v-model="newSourceRef" class="cs__input" :placeholder="L.sourcePlaceholder" data-testid="context-share-new-source" />
        <button type="button" class="cs__btn cs__btn--primary" data-testid="context-share-create" @click="submitCreate">{{ L.createBtn }}</button>
      </div>
      <p v-if="poolError" class="cs__error" data-testid="context-share-pool-error">{{ poolError }}</p>
      <p v-if="!poolItems.length && !poolError" class="cs__muted" data-testid="context-share-pool-empty">{{ L.emptyPool }}</p>
      <ul class="cs__list">
        <li v-for="item in poolItems" :key="item.id" class="cs__item" data-testid="context-share-pool-row">
          <div class="cs__row cs__row--between">
            <div class="cs__row">
              <span class="cs__chip">{{ item.kind }}</span>
              <span class="cs__chip" :class="item.visibility === 'shared' ? 'cs__chip--ok' : ''">
                {{ item.visibility === 'shared' ? L.sharedTag : L.privateTag }}
              </span>
              <span class="cs__muted">{{ item.ownedByMe ? L.mineTag : L.otherOwnerTag }}</span>
            </div>
            <div v-if="item.ownedByMe" class="cs__row">
              <button
                v-if="item.visibility !== 'shared'"
                type="button"
                class="cs__btn"
                data-testid="context-share-share-btn"
                @click="beginShare(item)"
              >{{ L.shareBtn }}</button>
              <button
                v-else
                type="button"
                class="cs__btn"
                data-testid="context-share-unshare-btn"
                @click="doUnshare(item)"
              >{{ L.unshareBtn }}</button>
            </div>
          </div>
          <p class="cs__item-text" :data-testid="`context-share-text-${item.id}`">{{ item.text }}</p>
          <div v-if="sharingId === item.id" class="cs__row">
            <input v-model="shareTeamKeyInput" class="cs__input" :placeholder="L.teamKeyPlaceholder" data-testid="context-share-share-teamkey" />
            <button type="button" class="cs__btn cs__btn--primary" data-testid="context-share-share-confirm" @click="confirmShare(item)">{{ L.shareBtn }}</button>
          </div>
          <p class="cs__meta">{{ L.sourceLabel }}：{{ item.sourceRef }}</p>
        </li>
      </ul>
    </div>

    <!-- 2. L0/L1/L2 概览与知识编译 -->
    <div class="cs__block" data-testid="context-share-compile-block">
      <h4 class="cs__h4">{{ L.compileTitle }}</h4>
      <p v-if="compileStatusInfo" class="cs__meta" data-testid="context-share-compile-status">
        {{ L.lastCompileLabel }}：{{ compileStatusInfo.mode || '—' }} · {{ compileStatusInfo.pageCount }} · {{ compileStatusInfo.lastCompiledAt || '—' }}
      </p>
      <div class="cs__layers">
        <p v-if="layersError" class="cs__warn" data-testid="context-share-layers-unavailable">{{ layersError }}</p>
        <template v-if="layersData">
          <div class="cs__l0" data-testid="context-share-l0">
            <strong>{{ L.l0Label }}</strong>
            <span class="cs__chip">{{ layersData.maintenance === 'manual' ? L.manualTag : L.autoTag }}</span>
            <p>{{ layersData.l0 }}</p>
          </div>
          <p v-if="layersRefresh" class="cs__meta" data-testid="context-share-refresh-decision">{{ L.refreshLabel }}：{{ refreshLabelText }}</p>
          <div class="cs__l1">
            <strong>{{ L.l1Label }}</strong>
            <pre class="cs__pre" data-testid="context-share-l1">{{ layersData.l1 }}</pre>
          </div>
          <div class="cs__l1" data-testid="context-share-l2-list">
            <strong>{{ L.l2Title }}</strong>
            <ul class="cs__list">
              <li v-for="(ref, idx) in layersData.l2Refs.slice(0, 5)" :key="`${ref.path}:${ref.startLine}`" class="cs__item" data-testid="context-share-l2-ref">
                <span>{{ ref.path }}</span>
                <button type="button" class="cs__btn" data-testid="context-share-l2-btn" :disabled="l2Busy" @click="toggleL2(idx)">
                  {{ l2OpenIndex === idx ? L.closeL2 : L.l2Btn }}
                </button>
              </li>
            </ul>
            <pre v-if="l2Excerpt" class="cs__pre" data-testid="context-share-l2-excerpt">{{ l2Excerpt.text }}</pre>
          </div>
        </template>
      </div>
      <div class="cs__row">
        <input v-model="compileName" class="cs__input" :placeholder="L.compileNamePlaceholder" data-testid="context-share-compile-name" />
        <select v-model="compileProfile" class="cs__input" data-testid="context-share-compile-profile">
          <option value="project-wiki">{{ L.profileWiki }}</option>
          <option value="team-playbook">{{ L.profilePlaybook }}</option>
        </select>
        <input v-model="compileTeamKey" class="cs__input" :placeholder="L.teamKeyPlaceholder" data-testid="context-share-compile-teamkey" />
        <button type="button" class="cs__btn cs__btn--primary" data-testid="context-share-compile-run" :disabled="compileBusy" @click="runCompile">
          {{ compileBusy ? L.loading : L.compileBtn }}
        </button>
      </div>
      <p v-if="compileError" class="cs__error" data-testid="context-share-compile-error">{{ compileError }}</p>
      <div v-if="compileResult" class="cs__result" data-testid="context-share-compile-result" :data-mode="compileResult.mode">
        <p v-if="compileResult.mode === 'noop'" class="cs__ok" data-testid="context-share-compile-noop">{{ L.noopText }}</p>
        <div class="cs__row">
          <span class="cs__chip">{{ compileResult.mode }}</span>
          <span>{{ L.writtenLabel }} {{ compileResult.written }}</span>
          <span>{{ L.unchangedLabel }} {{ compileResult.unchanged }}</span>
          <span>{{ L.unresolvedLabel }} {{ compileResult.unresolvedConflicts }}</span>
          <span>{{ L.archivedLabel }} {{ compileResult.archivedPreservedPages }}</span>
          <span>{{ L.removedLabel }} {{ compileResult.removedPages }}</span>
          <span>{{ L.droppedAnchorLabel }} {{ compileResult.droppedUnverifiedAnchor }}</span>
        </div>
        <p v-for="(w, i) in compileWarnings" :key="i" class="cs__warn">{{ w }}</p>
      </div>
    </div>

    <!-- 3. 过程上下文只读索引 -->
    <div class="cs__block" data-testid="context-share-process-block">
      <h4 class="cs__h4">{{ L.processTitle }}</h4>
      <p v-if="processError" class="cs__error" data-testid="context-share-process-error">{{ processError }}</p>
      <template v-if="processReport">
        <div class="cs__row">
          <span class="cs__chip">{{ L.decisionsLabel }} {{ processReport.counts.decisions }}</span>
          <span class="cs__chip">{{ L.rejectedLabel }} {{ processReport.counts.rejectedAlternatives }}</span>
          <span class="cs__chip">{{ L.pendingLabel }} {{ processReport.counts.pendingItems }}</span>
          <span class="cs__chip" data-testid="context-share-open-kg">
            {{ L.openKgLabel }} {{ processReport.counts.openKgConflicts === null ? '—' : processReport.counts.openKgConflicts }}
          </span>
        </div>
        <ul class="cs__list">
          <li v-for="(d, i) in decisionPreview" :key="`d-${i}`" class="cs__item" data-testid="context-share-decision-row">
            <span class="cs__chip">{{ L.decisionsLabel }}</span>
            <span>{{ d.anchor.path }}:{{ d.anchor.line }}</span>
            <p class="cs__item-text">{{ d.decision }}</p>
          </li>
          <li v-for="(r, i) in rejectedPreview" :key="`r-${i}`" class="cs__item" data-testid="context-share-rejected-row">
            <span class="cs__chip">{{ L.rejectedLabel }}</span>
            <span>{{ r.anchor.path }}:{{ r.anchor.line }}</span>
            <p class="cs__item-text">{{ r.text }}</p>
          </li>
          <li v-for="p in pendingPreview" :key="p.id" class="cs__item" data-testid="context-share-pending-row">
            <span class="cs__chip">{{ p.id }}</span>
            <span v-if="p.overdue" class="cs__chip cs__chip--warn">{{ L.overdueLabel }}</span>
            <span>{{ L.sourceLabel }} {{ p.anchor.path }}:{{ p.anchor.line }} · {{ p.owner ?? L.unassignedLabel }}</span>
            <p class="cs__item-text">{{ p.item }}</p>
          </li>
        </ul>
      </template>
    </div>

    <!-- 4. 协作约定候选与冷启动预演 -->
    <div class="cs__block" data-testid="context-share-onboard-block">
      <h4 class="cs__h4">{{ L.convTitle }}</h4>
      <div class="cs__pair">
        <div>
          <button type="button" class="cs__btn" data-testid="context-share-conv-install" :disabled="convBusy" @click="runInstallConventions">
            {{ convBusy ? L.loading : L.installBtn }}
          </button>
          <p class="cs__muted">{{ L.convDefaultNote }}</p>
          <div v-if="convInstalled !== null" class="cs__row" data-testid="context-share-conv-result">
            <span>{{ L.installedLabel }} {{ convInstalled }}</span>
            <span>{{ L.skippedExistingLabel }} {{ convSkippedExisting }}</span>
            <span>{{ L.skippedDismissedLabel }} {{ convSkippedDismissed }}</span>
          </div>
          <p v-if="convError" class="cs__error" data-testid="context-share-conv-error">{{ convError }}</p>
        </div>
        <div>
          <div class="cs__row">
            <label class="cs__muted">{{ L.daysLabel }}</label>
            <input v-model.number="onboardDays" type="number" min="1" max="90" class="cs__input cs__input--narrow" data-testid="context-share-onboard-days" />
            <button type="button" class="cs__btn" data-testid="context-share-onboard-run" :disabled="onboardBusy" @click="runOnboardPreview">
              {{ onboardBusy ? L.loading : L.previewBtn }}
            </button>
          </div>
          <p v-if="onboardError" class="cs__error" data-testid="context-share-onboard-error">{{ onboardError }}</p>
          <div v-if="onboardPlan" class="cs__result" data-testid="context-share-onboard-result">
            <div class="cs__row">
              <span class="cs__chip">{{ L.bucketMemory }} {{ onboardPlan.byTarget['personal-memory'] }}</span>
              <span class="cs__chip">{{ L.bucketPersonalRes }} {{ onboardPlan.byTarget['personal-resources'] }}</span>
              <span class="cs__chip">{{ L.bucketSharedCand }} {{ onboardPlan.byTarget['shared-candidate'] }}</span>
            </div>
            <p class="cs__muted">{{ L.skippedLabel }}：<span v-for="(n, k) in onboardPlan.skippedByReason" :key="k">{{ k }}={{ n }} </span></p>
            <p class="cs__muted">{{ onboardNote }}</p>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped lang="scss">
.cs { padding: 14px 16px; border: 1px solid var(--border-color); border-radius: 10px; background: var(--bg-primary); }
.cs__head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; margin-bottom: 10px; }
.cs__title { margin: 0; font-size: 14px; font-weight: 600; }
.cs__sub { margin: 4px 0 0; font-size: 12px; color: var(--text-muted); }
.cs__block { border-top: 1px solid var(--border-color); padding-top: 10px; margin-top: 10px; }
.cs__h4 { margin: 0 0 8px; font-size: 13px; font-weight: 600; }
.cs__row { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-bottom: 6px; font-size: 12px; }
.cs__row--between { justify-content: space-between; }
.cs__pair { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 14px; }
.cs__btn { border: 1px solid var(--border-color); background: transparent; color: inherit; border-radius: 6px; padding: 4px 10px; cursor: pointer; font-size: 12px; }
.cs__btn:disabled { opacity: 0.6; cursor: default; }
.cs__btn--primary { border-color: var(--accent-primary); color: var(--accent-primary); }
.cs__chip-btn { border: 1px solid var(--border-color); background: transparent; color: inherit; border-radius: 6px; padding: 3px 10px; cursor: pointer; font-size: 12px; }
.cs__chip-btn--on { border-color: var(--accent-primary); color: var(--accent-primary); background: var(--bg-tertiary); }
.cs__input { border: 1px solid var(--border-color); border-radius: 6px; padding: 4px 8px; background: transparent; color: inherit; font-size: 12px; min-width: 120px; }
.cs__input--grow { flex: 1; min-width: 160px; }
.cs__input--narrow { max-width: 120px; min-width: 0; }
.cs__list { list-style: none; margin: 0; padding: 0; }
.cs__item { border-top: 1px solid var(--border-color); padding: 7px 0; font-size: 12px; }
.cs__item-text { margin: 4px 0; word-break: break-word; }
.cs__chip { border-radius: 999px; padding: 1px 8px; background: var(--bg-tertiary); font-size: 11px; }
.cs__chip--ok { background: rgba(var(--success-rgb), 0.2); color: var(--success); }
.cs__chip--warn { background: rgba(var(--warning-rgb), 0.2); color: var(--warning); }
.cs__muted { color: var(--text-muted); font-size: 11.5px; margin: 4px 0; }
.cs__meta { color: var(--text-muted); font-size: 11px; margin: 2px 0 0; }
.cs__error { color: var(--danger); font-size: 12px; margin: 6px 0; word-break: break-word; }
.cs__warn { color: var(--warning); font-size: 12px; margin: 4px 0; }
.cs__ok { color: var(--success); font-size: 12px; margin: 4px 0; }
.cs__l0, .cs__l1 { margin-bottom: 8px; font-size: 12px; }
.cs__pre { white-space: pre-wrap; word-break: break-word; font-size: 11.5px; background: var(--bg-tertiary); border-radius: 6px; padding: 8px 10px; margin: 4px 0 0; max-height: 220px; overflow: auto; }
.cs__result { margin-top: 6px; font-size: 12px; }
</style>
