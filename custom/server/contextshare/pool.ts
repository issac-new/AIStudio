// 共享池纯函数面（L058）：团队凭据判定与按可见性投影过滤；无 IO。
import type { ActorIdentity, ContextItem, ViewerContext, VisibilityScope } from './types'

export const MAX_POOL_ITEMS = 5000
export const MAX_ITEM_TEXT = 2000
export const MAX_SOURCE_REF = 200

function envLocalOperator(): boolean {
  return Boolean((process.env.AISTUDIO_LOCAL_OPERATOR ?? '').trim())
}

export function canUseTeamKey(
  user: { role?: string; profiles?: string[]; status?: string } | null | undefined,
  teamKey: string,
  localOperator?: boolean,
): boolean {
  const key = typeof teamKey === 'string' ? teamKey.trim() : ''
  if (!key) return false
  if (user && user.role === 'super_admin') return true
  if (user && user.status !== 'disabled' && Array.isArray(user.profiles) && user.profiles.includes(key)) return true
  const local = localOperator === undefined ? envLocalOperator() : localOperator
  return local === true
}

export function viewerContextOf(
  user: { id?: unknown; username?: unknown; role?: unknown; profiles?: unknown; status?: string } | null | undefined,
  actor: ActorIdentity,
  localOperator?: boolean,
): ViewerContext {
  const isSuperAdmin = user?.role === 'super_admin'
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
    allTeams: isSuperAdmin || Boolean(localOperatorFlag),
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
      visible.push(item.ownerUserId === viewer.userId ? { ...item } : { ...item, text: item.sharedText ?? '' })
    }
  }

  const q = (opts?.q ?? '').trim().toLowerCase()
  const keywordMatched = q ? visible.filter((item) => item.text.toLowerCase().includes(q)) : visible
  keywordMatched.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id))

  const rawLimit = opts?.limit
  const limit = rawLimit === undefined || !Number.isFinite(rawLimit) ? 50 : Math.min(200, Math.max(1, Math.floor(rawLimit)))
  return keywordMatched.slice(0, limit)
}
