// 启用鉴权却没有登录身份的请求一律 401（2026-12-28，规格 2026-12-27-l063-pending-absorb-landing）。
//
// 「没有登录身份」在未启用鉴权的单用户部署里是常态；在启用鉴权的部署里不该出现——/api/* 恒过上游
// requireUserJwt，未登录在中间件就被拦下。按创建者过滤的读面（IDE 自动化规则列表、收口三态账本）把
// 「身份缺席」当成「未启用鉴权」而全量放行之前，先在这里问一句鉴权是否启用：启用了而身份缺席就回 401，
// 免得这些路由被别的无鉴权入口复用时过滤整体失效。判法与同目录 /squad/* 读面、收件箱控制器一致。
// 鉴权开关经动态引入取（engine-controller 体量大，路由模块不静态引入它）。
import type { Context } from 'koa'
import { fail } from '../lib/http'

/** 登录身份是否可用：对象里至少有 id 或用户名。归属判定（automation-rules 的 creatorOfIdentity）对两样都没有的
 *  对象返回 null、按「没有身份」全量放行；这里若只看「是不是对象」，启用鉴权的部署里一个空壳身份就能绕过 401。 */
export function hasLoginIdentity(user: unknown): boolean {
  if (!user || typeof user !== 'object') return false
  const u = user as { id?: unknown; username?: unknown }
  const id = u.id === undefined || u.id === null ? '' : String(u.id).trim()
  const username = typeof u.username === 'string' ? u.username.trim() : ''
  return !!(id || username)
}

/** 请求是否因「启用鉴权却没有可用的登录身份」被拒：被拒时已写 401 并返回 true。 */
export async function authRequiredDenied(ctx: Context): Promise<boolean> {
  if (hasLoginIdentity((ctx.state as { user?: unknown } | undefined)?.user)) return false
  const { isAuthEnabled } = await import('./engine-controller')
  if (!(await isAuthEnabled())) return false
  fail(ctx, 401, '未登录', { extra: { reason: 'invocation_not_allowed', detail: '未登录' } })
  return true
}
