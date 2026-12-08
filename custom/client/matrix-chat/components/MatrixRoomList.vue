<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useMatrixRoomStore } from '@/custom/matrix-chat/stores/matrix-room'
import { useMatrixClientStore } from '@/custom/matrix-chat/stores/matrix-client'
import { useTeamRegistryStore } from '@/custom/matrix-teams/stores/team-registry'
import { onDutyRoomIds } from '@/custom/matrix-teams/adapters/accounts'
import { duplicateNames as collectDuplicateNames, shortRoomId } from '@/custom/matrix-chat/utils/room-disambig'
import { useWorkspaceStore } from '@/custom/shared/store/workspace'

const roomStore = useMatrixRoomStore()
const clientStore = useMatrixClientStore()
const teamRegistry = useTeamRegistryStore()
const workspace = useWorkspaceStore()
const { t } = useI18n()

// 推演并入轮（2026-10-21）：推演房间双源识别——
// ① 观察面 run-state 房间集（当前轮房间，历史轮亦命中）；
// ② 房间级状态事件 com.swarmstudio.sim/run（simharness feat/sim-room-tag 起建房即打）。
const observerRoomIds = computed(() => workspace.simRoomIds)
function hasSimStateTag(room: any): boolean {
  try {
    const state = room?.getLiveTimeline?.()?.getState?.('forward') ?? room?.currentState
    return Boolean(state?.getStateEvents?.('com.swarmstudio.sim', 'run')?.length)
  } catch { /* 状态事件不可读时仅走房间集兜底 */ return false }
}
// 入参只消费 roomId（状态事件探测走 hasSimStateTag 的 any 通道）：MatrixRoomSummary
// 是接口、无索引签名，入参收紧到实际消费字段后与类型化 sortedRooms 兼容（2026-12-08 批五）。
function isSimRoom(room: { roomId: string }): boolean {
  return observerRoomIds.value.has(room.roomId) || hasSimStateTag(room)
}

const searchQuery = ref('')

// 本账号命中的值守房间（Task 7）：命中条目渲染值守徽标。
const onDuty = computed(() => onDutyRoomIds(teamRegistry.duties, clientStore.userId, teamRegistry.accounts))

const filteredRooms = computed(() => {
  const query = searchQuery.value.toLowerCase().trim()
  const rooms = roomStore.sortedRooms
  if (!query) return rooms
  return rooms.filter((r) => r.name.toLowerCase().includes(query))
})

const isSyncing = computed(() => clientStore.syncState !== 'PREPARED' && clientStore.syncState !== 'SYNCING')

/** 同名房间消歧（推演审计二轮 U5）：多轮推演产物同名群并排无法分辨——
 *  仅同名行尾缀短房 ID，唯一名不加噪音。 */
const duplicateNames = computed(() =>
  collectDuplicateNames((roomStore.sortedRooms as Array<{ name: string }>).map((r) => r.name)))

function getLastMessagePreview(room: any): string {
  const timeline = room.timeline
  for (let i = timeline.length - 1; i >= 0; i--) {
    const evt = timeline[i]
    if (evt.getType() === 'm.room.message' && !evt.isRedacted()) {
      const content = evt.getContent()
      if (content?.body) {
        const body = content.body as string
        return body.length > 50 ? body.substring(0, 50) + '...' : body
      }
    }
  }
  return ''
}

function getRoomAvatarUrl(room: any): string | null {
  return roomStore.getRoomAvatarUrl(room, 36)
}

function isRoomEncrypted(room: any): boolean {
  return roomStore.isRoomEncrypted(room.roomId)
}

function isRoomPublic(room: any): boolean {
  return roomStore.isRoomPublic(room)
}

function getRoomUnreadCount(room: any): number {
  return roomStore.getRoomUnreadCount(room)
}

function hasUnread(room: any): boolean {
  return getRoomUnreadCount(room) > 0
}

function getRoomNotificationLevel(room: any): 'highlight' | 'total' | 'none' {
  return roomStore.getRoomNotificationLevel(room)
}
</script>

<template>
  <div class="matrix-room-list">
    <!-- Search + Action buttons -->
    <div class="room-list-header">
      <input
        v-model="searchQuery"
        class="room-search-input"
        :placeholder="t('matrixChat.searchRooms')"
      />
    </div>

    <!-- Syncing indicator -->
    <div v-if="isSyncing && clientStore.authenticated" class="room-list-syncing">
      <div class="spinner" />
      <span>{{ t('matrixChat.syncConnecting') }}</span>
    </div>

    <!-- Empty state -->
    <div v-if="filteredRooms.length === 0 && !isSyncing" class="room-list-empty">
      <p>{{ clientStore.authenticated ? t('matrixChat.noRooms') : t('matrixChat.notAuthenticated') }}</p>
    </div>
    <!-- 回归轮 R2：首屏同步未完成时列表区一片空白（曾因此误判「房间丢失」）——
         同步中如实提示，避免空态误导 -->
    <div v-else-if="filteredRooms.length === 0 && isSyncing" class="room-list-empty">
      <p>{{ t('matrixChat.syncing') }}</p>
    </div>

    <!-- Room items (element-web RoomTile style) -->
    <div class="room-list-items">
      <div
        v-for="room in filteredRooms"
        :key="room.roomId"
        class="mx_RoomTile"
        :data-testid="`room-${room.roomId}`"
        :class="{
          'mx_RoomTile--selected': room.roomId === roomStore.activeRoomId,
          'mx_RoomTile--unread': hasUnread(room),
          'mx_RoomTile--mention': getRoomNotificationLevel(room) === 'highlight',
        }"
        @click="roomStore.selectRoom(room.roomId)"
      >
        <div class="mx_RoomTile_avatar">
          <img v-if="getRoomAvatarUrl(room)" :src="getRoomAvatarUrl(room)!" alt="" class="room-avatar-real" />
          <div v-else class="room-avatar-placeholder">{{ room.name.charAt(0).toUpperCase() }}</div>
          <span v-if="isRoomEncrypted(room)" class="room-icon-badge room-icon-badge--encrypted" title="Encrypted">🔒</span>
          <span v-if="isRoomPublic(room)" class="room-icon-badge room-icon-badge--public" title="Public">🌐</span>
        </div>
        <div class="mx_RoomTile_info">
          <div class="mx_RoomTile_top">
            <span class="mx_RoomTile_name">{{ room.name }}</span>
            <span
              v-if="duplicateNames.has(room.name)"
              class="mx_RoomTile_suffix"
              :title="room.roomId"
              data-testid="room-dup-suffix"
            >#{{ shortRoomId(room.roomId) }}</span>
            <span v-if="onDuty.has(room.roomId)" class="room-duty-badge" data-testid="room-duty-badge">
              {{ t('teams.duty.mine') }}</span>
            <span v-if="isSimRoom(room)" class="room-sim-badge" data-testid="room-sim-badge" title="推演实例房间（观察位）">推演</span>
            <span v-if="getRoomUnreadCount(room) > 0" class="mx_RoomTile_badge">
              {{ getRoomUnreadCount(room) }}
            </span>
          </div>
          <div class="mx_RoomTile_bottom">
            <span class="mx_RoomTile_preview">
              {{ getLastMessagePreview(room) }}
            </span>
          </div>
        </div>
      </div>
    </div>

    <!-- Dialogs are handled by MatrixChatPanel -->
  </div>
</template>

<style scoped lang="scss">
@use '@/styles/variables' as *;

.matrix-room-list {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.room-list-header {
  padding: 12px;
  border-bottom: 1px solid var(--border-color);
  flex-shrink: 0;
}

.room-search-input {
  width: 100%;
  height: 34px;
  padding: 6px 10px;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-sm);
  font-size: 13px;
  color: var(--text-primary);
  background: var(--bg-input, var(--bg-card));
  outline: none;

  &::placeholder { color: var(--text-secondary); }
  &:focus { border-color: var(--color-primary); }
}

.room-list-syncing {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 24px;
  color: var(--text-secondary);
  font-size: 13px;
}

.spinner {
  width: 20px;
  height: 20px;
  border: 2px solid var(--border-color);
  border-top-color: var(--color-primary);
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}

@keyframes spin {
  to { transform: rotate(360deg); }
}

.room-list-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  color: var(--text-secondary);
  font-size: 14px;
}

.room-list-items {
  flex: 1;
  overflow-y: auto;
  padding: 4px;
}

// ─── element-web RoomTile style ──────────────────────────
.mx_RoomTile {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: var(--mx-space-1x, 4px);
  cursor: pointer;
  transition: background-color var(--transition-fast);
  border-radius: var(--mx-room-tile-radius, 8px);
  margin-bottom: var(--mx-space-1x, 4px);

  &:hover {
    background: var(--mx-room-tile-hover-bg, rgba(var(--accent-primary-rgb), 0.04));
  }

  &--selected {
    background: var(--mx-room-tile-active-bg, rgba(var(--accent-primary-rgb), 0.08));
  }

  &--unread {
    .mx_RoomTile_name {
      font-weight: 600;
    }
  }
}

.mx_RoomTile_avatar {
  width: 32px;
  height: 32px;
  flex-shrink: 0;
  position: relative;
}

.room-avatar-real {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  object-fit: cover;
}

.room-avatar-placeholder {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: var(--bg-secondary, var(--bg-card));
  color: var(--text-secondary);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: var(--mx-font-15px, 15px);
  font-weight: 600;
}

.room-icon-badge {
  position: absolute;
  bottom: -2px;
  right: -2px;
  font-size: 10px;
  background: var(--bg-card, var(--bg-primary));
  border-radius: 50%;
  width: 14px;
  height: 14px;
  display: flex;
  align-items: center;
  justify-content: center;
  line-height: 1;
}

.mx_RoomTile_info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.mx_RoomTile_top {
  display: flex;
  align-items: center;
  gap: 6px;
}

.mx_RoomTile_name {
  font-size: 14px;
  font-weight: 500;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1;
  min-width: 0;
}

.mx_RoomTile_suffix {
  flex-shrink: 0;
  font-size: 11px;
  color: var(--text-muted);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  opacity: 0.75;
}

.mx_RoomTile_badge {
  font-size: 11px;
  font-weight: 600;
  color: var(--bg-primary);
  background: var(--color-primary);
  border-radius: 10px;
  padding: 1px 6px;
  min-width: 18px;
  text-align: center;
  flex-shrink: 0;
}

// Mention / highlight level: stronger emphasis (Pure Ink — no red)
.mx_RoomTile--mention .mx_RoomTile_badge {
  background: var(--text-primary);
  color: var(--bg-primary);
  font-weight: 700;
}

// 值守徽标：warning 色小圆角 pill（对齐 TeamsManagePanel tmp__leader 惯例）
.room-duty-badge {
  flex-shrink: 0;
  font-size: 10px;
  line-height: 1;
  border: 1px solid var(--color-warning);
  color: var(--color-warning);
  border-radius: 999px;
  padding: 2px 6px;
}

/* 推演并入轮（2026-10-21）：观察位房间徽标——与日常房间同栏可辨 */
.room-sim-badge {
  flex-shrink: 0;
  font-size: 10px;
  line-height: 1;
  border: 1px solid var(--accent-info);
  color: var(--accent-info);
  border-radius: 999px;
  padding: 2px 6px;
}

.mx_RoomTile_bottom {
  overflow: hidden;
}

.mx_RoomTile_preview {
  font-size: 12px;
  color: var(--text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
