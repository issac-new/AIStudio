import type { Context, Next } from 'koa'
import type { PlatformPrincipal } from '../../../platform/contracts/identity'
import { fail } from '../../lib/http'

export {
  evaluateIdentityBinding,
  normalizeIssuerOrigin,
} from '../../../platform/contracts/identity'

export function canAccessProfile(user: PlatformPrincipal | undefined, profile: string): boolean {
  if (!user) return false
  // 显式非 active 先拒（含 super_admin）：上游 authenticateUserToken 对所有角色要求 status==='active'，
  // 与 canUseTeamKey/viewerContextOf 对齐；status 缺省保留 N29-17「JWT 未写 status=在役」语义。
  if (user.status !== undefined && user.status !== 'active') return false
  if (user.role === 'super_admin') return true
  return user.status === 'active' && Array.isArray(user.profiles) && user.profiles.includes(profile)
}

export const requirePlatformSuperAdmin = async (ctx: Context, next: Next): Promise<void> => {
  const user = ctx.state.user as PlatformPrincipal | undefined
  if (!user) {
    fail(ctx, 401, '需要登录后访问')
    return
  }
  // 显式非 active 先拒（含 super_admin），与 canAccessProfile / 上游认证链同口径
  if (user.role !== 'super_admin' || (user.status !== undefined && user.status !== 'active')) {
    fail(ctx, 403, '需要平台超级管理员权限')
    return
  }
  await next()
}
