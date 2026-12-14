<script setup lang="ts">
import PageHeader from '@/components/layout/PageHeader.vue'
import { ref, watch } from 'vue'
import { NTabPane, NTabs } from 'naive-ui'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import AppConnectionsPanel from '@/components/hermes/connections/AppConnectionsPanel.vue'
import McuDevicesPanel from '@/components/hermes/connections/McuDevicesPanel.vue'
import RemoteDevicesPanel from '@/components/hermes/connections/RemoteDevicesPanel.vue'
import { desktopBridge } from '@/utils/desktop-bridge'
// overlay[s3]：App/MCU 两 tab 由 features.connectionsExtras 门控（模板引用须在此导入——缺失即整页渲染崩，2026-10-03 回归实锤）
import { features } from '@/custom/features'

type ConnectionTab = 'app' | 'mcu' | 'studio'

const route = useRoute()
const router = useRouter()
const { t } = useI18n()
const hasRemoteDevices = desktopBridge()?.isDesktop === true && !!desktopBridge()?.remoteDevices

function normalizeTab(value: unknown): ConnectionTab {
  if ((value === 'studio' || value === 'remote') && hasRemoteDevices) return 'studio'
  // overlay[702]：extras 关闭时 app/mcu pane 已隐藏——任何落位（含缺省 'app' 与
  // 深链 tab=app/mcu）归一到唯一可用 pane（0.8.44 起该页签改名 studio），避免指向隐藏页签。
  if (!features.connectionsExtras) return 'studio'
  if (value === 'mcu') return value
  return 'app'
}

const activeTab = ref<ConnectionTab>(normalizeTab(route.query.tab))

watch(
  () => route.query.tab,
  value => {
    activeTab.value = normalizeTab(value)
  },
)

function updateTab(value: string | number) {
  const tab = normalizeTab(value)
  activeTab.value = tab
  void router.replace({
    query: {
      ...route.query,
      tab: tab === 'app' ? undefined : tab,
    },
  })
}
</script>

<template>
  <div class="connections-panel">
    <PageHeader>
    <header class="page-header">
      <div class="connections-header-left">
        <h2 class="header-title">{{ t('connections.title') }}</h2>
      </div>
    </header>
    </PageHeader>

    <NTabs
      v-if="features.connectionsExtras || hasRemoteDevices"
      :value="activeTab"
      class="connections-tabs"
      type="line"
      animated
      pane-class="connections-tab-pane"
      @update:value="updateTab"
    >
      <NTabPane v-if="features.connectionsExtras" name="app" :tab="t('connections.tabs.app')" display-directive="if">
        <AppConnectionsPanel />
      </NTabPane>
      <NTabPane v-if="features.connectionsExtras" name="mcu" :tab="t('connections.tabs.mcu')" display-directive="if">
        <McuDevicesPanel />
      </NTabPane>
      <NTabPane v-if="hasRemoteDevices" name="studio" :tab="t('studioNetwork.title')" display-directive="if">
        <RemoteDevicesPanel />
      </NTabPane>
    </NTabs>
    <!-- overlay[702]：extras 关且无 remote 设备时 pane 全隐藏（含 superadmin——
         650 的 isSuperAdmin 放行会渲染零页签空条），统一走明确空态。 -->
    <div v-else class="connections-empty">
      <span>{{ t('common.noData') }}</span>
    </div>
  </div>
</template>

<style scoped lang="scss">
@use '@/styles/variables' as *;

.connections-panel {
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--theme-content-bg, $bg-main-surface);
}

.connections-empty {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-muted);
  font-size: 13px;
}

.connections-empty {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-muted);
  font-size: 13px;
}

.connections-header-left {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: calc(8px * var(--spacing-scale, 1));
}

.connections-tabs {
  flex: 1 1 auto;
  min-height: 0;

  :deep(.n-tabs-nav) {
    flex: 0 0 auto;
    padding: 0 calc(20px * var(--spacing-scale, 1));
    border-bottom: var(--border-width, 1px) solid var(--n-tab-border-color);
    background: var(--theme-content-bg, $bg-main-surface);
  }

  :deep(.n-tabs-nav-scroll-content) {
    width: 100%;
    border-bottom: 0 !important;
  }

  :deep(.n-tabs-pane-wrapper),
  :deep(.n-tab-pane) {
    height: 100%;
    min-height: 0;
  }
}

@media (max-width: $breakpoint-mobile) {
  .connections-tabs :deep(.n-tabs-nav) {
    padding: 0 calc(12px * var(--spacing-scale, 1));
  }
}
</style>
