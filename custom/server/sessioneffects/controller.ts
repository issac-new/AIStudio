// custom/server/sessioneffects/controller.ts
// GET /api/ide/session/:id/effects：只读效果摘要；workspace/profile 由查询参数传入。
import type { Context } from 'koa'
import { fail, ok } from '../lib/http'
import { collectSessionEffects, type EffectsDeps } from './collect'

export async function handleSessionEffects(
  ctx: Context,
  sessionId: string,
  deps: EffectsDeps = {},
): Promise<void> {
  const q = (ctx.query ?? {}) as Record<string, unknown>
  const workspace = typeof q.workspace === 'string' ? q.workspace.trim() : ''
  const profile = typeof q.profile === 'string' ? q.profile.trim() : ''
  try {
    ok(ctx, await collectSessionEffects({ sessionId, workspace, profile }, deps) as unknown as Record<string, unknown>)
  } catch (e) {
    fail(ctx, 500, e instanceof Error ? e.message : String(e))
  }
}
