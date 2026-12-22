// 共享池纯函数面（L058）：团队凭据判定与按可见性投影过滤；无 IO。
import type { ActorIdentity, ContextItem, ViewerContext, VisibilityScope } from './types'
import { redactLines } from '../contextarchive/redact'

export const MAX_POOL_ITEMS = 5000
export const MAX_ITEM_TEXT = 2000
export const MAX_SOURCE_REF = 200
export const MAX_SUBJECT_KEY = 100
export const MAX_VALUE_TEXT = 1000
export const MAX_LINEAGE_KEY = 200
export const MAX_OWNER_TAG = 100

function envLocalOperator(): boolean {
  return Boolean((process.env.AISTUDIO_LOCAL_OPERATOR ?? '').trim())
}

/**
 * teamKey 权限判定（对齐上游 toAuthenticatedUser 形态：该函数不写 status，故 status 仅在显式存在且非 active 时拒）：
 * - localOperator 兜底只在「无登录用户 ctx.state.user」时生效，绝不给已登录普通用户跨团队通行证。
 */
export function canUseTeamKey(
  user: { role?: string; profiles?: string[]; status?: string } | null | undefined,
  teamKey: string,
  localOperator?: boolean,
): boolean {
  const key = typeof teamKey === 'string' ? teamKey.trim() : ''
  if (!key) return false
  if (user) {
    if (user.status !== undefined && user.status !== 'active') return false
    if (user.role === 'super_admin') return true
    return Array.isArray(user.profiles) && user.profiles.includes(key)
  }
  const local = localOperator === undefined ? envLocalOperator() : localOperator
  return local === true
}

export function viewerContextOf(
  user: { id?: unknown; username?: unknown; role?: unknown; profiles?: unknown; status?: string } | null | undefined,
  actor: ActorIdentity,
  localOperator?: boolean,
): ViewerContext {
  const isSuperAdmin = user?.role === 'super_admin' && (user.status === undefined || user.status === 'active')
  const localOperatorFlag = localOperator === undefined ? envLocalOperator() : localOperator
  const teamKeys = Array.isArray(user?.profiles)
    ? (user.profiles as unknown[]).filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
    : []
  const role = typeof user?.role === 'string' ? user.role : typeof actor.role === 'string' ? actor.role : ''
  return {
    userId: actor.id,
    role,
    isSuperAdmin,
    teamKeys,
    allTeams: isSuperAdmin || (!user && Boolean(localOperatorFlag)),
  }
}

export function filterByVisibility(
  items: readonly ContextItem[],
  viewer: ViewerContext,
  visibilityScope: VisibilityScope,
  opts?: { q?: string; teamKey?: string; limit?: number },
): ContextItem[] {
  const hasTeamFilter = typeof opts?.teamKey === 'string' && opts.teamKey.length > 0
  const teamFilter = hasTeamFilter ? (opts?.teamKey as string) : null

  const matchMine = (item: ContextItem): boolean =>
    item.ownerUserId === viewer.userId && (!hasTeamFilter || item.teamKey === teamFilter)

  const matchTeam = (item: ContextItem): boolean => {
    if (item.visibility !== 'shared' || item.teamKey === null) return false
    if (hasTeamFilter && item.teamKey !== teamFilter) return false
    return viewer.allTeams || viewer.teamKeys.includes(item.teamKey)
  }

  const seenIds = new Set<string>()
  const visible: ContextItem[] = []
  for (const item of items) {
    const ok =
      visibilityScope === 'mine'
        ? matchMine(item)
        : visibilityScope === 'team'
          ? matchTeam(item)
          : matchMine(item) || matchTeam(item)
    if (ok && !seenIds.has(item.id)) {
      seenIds.add(item.id)
      // 非属主只能看到脱敏共享副本映射来的 text；sharedText 为空也不回退私有原文。
      if (item.ownerUserId === viewer.userId) {
        visible.push({ ...item })
      } else {
        // 非属主只拿 sharedText；元数据字段对非属主再过一遍 PII 掩码，防把联系方式塞进 value/subjectKey 绕过
        const maskMeta = (v: string | null): string | null => (v === null ? null : (redactLines([v], [])[0] ?? null))
        visible.push({
          ...item,
          text: item.sharedText ?? '',
          value: maskMeta(item.value),
          subjectKey: maskMeta(item.subjectKey),
          ownerTag: maskMeta(item.ownerTag),
        })
      }
    }
  }

  const q = (opts?.q ?? '').trim().toLowerCase()
  const keywordMatched = q ? visible.filter((item) => item.text.toLowerCase().includes(q)) : visible
  keywordMatched.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id))

  const rawLimit = opts?.limit
  const limit = rawLimit === undefined || !Number.isFinite(rawLimit) ? 50 : Math.min(200, Math.max(1, Math.floor(rawLimit)))
  return keywordMatched.slice(0, limit)
}
