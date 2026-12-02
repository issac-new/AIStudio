// custom/server/livesessions/controller.ts
// GET /api/harness/live-sessions：只读聚合六源；查询参数 limit/includeArchived/days。
import type { Context } from 'koa'
import { fail, ok } from '../lib/http'
import { collectLiveSessions, type LiveDeps } from './collect'

export async function handleLiveSessions(ctx: Context, deps: LiveDeps = {}): Promise<void> {
  const q = (ctx.query ?? {}) as Record<string, unknown>
  const limit = Math.min(100, Math.max(1, Math.round(Number(q.limit) || 50)))
  const includeArchived = String(q.includeArchived ?? '') === '1'
  const days = Math.min(30, Math.max(1, Math.round(Number(q.days) || 1)))
  try {
    const report = await collectLiveSessions(deps, { limit, includeArchived, days })
    ok(ctx, report as unknown as Record<string, unknown>)
  } catch (e) {
    fail(ctx, 500, e instanceof Error ? e.message : String(e))
  }
}
