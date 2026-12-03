// custom/server/friction/controller.ts
// Task 7：摩擦分析 Harness API 三端点（无前缀 Router，挂载点在 harness-controller
// 的 /api/harness/friction 下）：
//   GET  /sessions       可分析会话列举（读模型；源缺席 200 + available:false 降级）
//   GET  /discover       摩擦候选发现（人触发、零模型、零写盘；时间窗内按确定性信号置顶）
//   POST /analyses       显式授权的端到端分析（写面 fail-closed：失败必须非 2xx）
//   GET  /analyses/:id   分析存档读取（读回复查归属）
// 纪律：
//   - 请求体只接受 {source,profile,sessions,confirmModelUse}；出现任何额外配置键
//     （baseUrl/apiKey/dbFile/profilesRoot/paths 等）一律 400 client_config_forbidden
//     （变异探针锚点：删额外键检查则该用例必须 FAIL）——配置只来自服务端 config.ts env 单点；
//   - service 错误按 status 映射，失败体带 analysisId（当有）；读取层 source_unavailable
//     映射 502（Task 2 concern ①收口：不得当 500 裸抛）；
//   - review_rejected 请求本身成功 → 422 + analysisId；文案按 outputs 实况区分
//     （零写入维持旧文案；混合评审如实告知已写入 n 项——终审①修复，completed 且仅产草案仍 2xx）。
import Router from '@koa/router'
import type { Context } from 'koa'
import { requireAuthenticatedActor } from '../approval-inbox/human-gate'
import { created, fail, ok, unavailable } from '../lib/http'
import { assertProfileName, listAccessibleSessions, type FrictionActor } from './source'
import type { SessionSource } from './types'
import { getAnalysis, reviewRejectedError, runAnalysis, type ReviewRejectedExtra, type RunAnalysisInput } from './service'
import { discoverCandidates } from './discovery'

export const frictionRoutes = new Router()

// POST 请求体白名单：任何配置注入面都进不来
const ALLOWED_BODY_KEYS = ['source', 'profile', 'sessions', 'confirmModelUse'] as const

// ctx.state.user → FrictionActor：profiles/status 随 user 携带则透传，
// 缺席由 source.ts normalizeActor 按 middleware 先例回填（[username]/active）。
function actorOf(ctx: Context): FrictionActor {
  const authed = requireAuthenticatedActor(ctx)
  const user = (ctx.state as { user?: Record<string, unknown> | undefined }).user ?? {}
  return {
    id: authed.id,
    username: authed.username,
    role: authed.role,
    profiles: Array.isArray(user.profiles) ? user.profiles.map(String) : [],
    status: typeof user.status === 'string' ? user.status : 'active',
  }
}

function codedError(error: unknown): Error & { status?: number; code?: string; analysisId?: string } {
  return error as Error & { status?: number; code?: string; analysisId?: string }
}

// review_rejected 422 文案按 outputs 实况两形态（终审①修复，变异探针锚点：删 n>0 分支
// 则「混合评审文案」测试必须 FAIL）：
//   n===0（零写入）→ 维持旧文案「独立复核未通过，未产生任何写入或提案」；
//   n>0（混合评审，approved 候选已写入）→ 如实告知拒绝 m 项、已写入 n 项，重试不会重复写入。
function reviewRejectedMessage(extra: ReviewRejectedExtra): string {
  if (extra.writtenCount > 0) {
    return `评审拒绝 ${extra.rejectedCount} 项，但已写入 ${extra.writtenCount} 项（见 outputs；重试不会重复写入）`
  }
  return '独立复核未通过，未产生任何写入或提案'
}

// service 错误 → HTTP：source_unavailable 特判 502（Task 2 concern ①收口）；
// 其余按 error.status 映射（400/403/404/409/502…），失败体带 analysisId 当有。
function mapAnalysisError(ctx: Context, error: unknown): void {
  const e = codedError(error)
  const extra = e.analysisId !== undefined ? { analysisId: e.analysisId } : {}
  if (e.code === 'source_unavailable') {
    fail(ctx, 502, e.message, { code: 'source_unavailable', ...(Object.keys(extra).length ? { extra } : {}) })
    return
  }
  fail(ctx, e.status ?? 500, e.message, {
    code: e.code ?? 'analysis_failed',
    ...(Object.keys(extra).length ? { extra } : {}),
  })
}

function requireActor(ctx: Context): FrictionActor | null {
  try {
    return actorOf(ctx)
  } catch (error) {
    const e = codedError(error)
    fail(ctx, e.status ?? 401, e.message, { code: e.code ?? 'authenticated_actor_required' })
    return null
  }
}

// ---------- GET /sessions ----------

/** source/profile 查询参数校验（/sessions 与 /discover 同口径，单一处避免漂移）；失败时已写响应，返回 null。 */
function sourceAndProfileOf(ctx: Context): { source: SessionSource; profile: string | null } | null {
  const rawSource = typeof ctx.query.source === 'string' && ctx.query.source.trim() !== ''
    ? ctx.query.source.trim()
    : 'studio'
  if (rawSource !== 'studio' && rawSource !== 'profile') {
    fail(ctx, 400, `source 只接受 studio | profile，收到：${rawSource}`, { code: 'invalid_source' })
    return null
  }
  const rawProfile = typeof ctx.query.profile === 'string' && ctx.query.profile.trim() !== '' ? ctx.query.profile.trim() : null
  if (rawProfile) {
    // 非法字符先 400（复用 source.ts 校验单点，先于授权与文件探测）
    try {
      assertProfileName(rawProfile)
    } catch (error) {
      const e = codedError(error)
      fail(ctx, e.status ?? 400, e.message, { code: e.code ?? 'invalid_profile_name' })
      return null
    }
  }
  return { source: rawSource as SessionSource, profile: rawProfile }
}

frictionRoutes.get('/sessions', async (ctx) => {
  const actor = requireActor(ctx)
  if (!actor) return
  const sp = sourceAndProfileOf(ctx)
  if (!sp) return
  const rawLimit = Number(ctx.query.limit)
  const limit = Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(Math.trunc(rawLimit), 200) : 30
  try {
    const result = await listAccessibleSessions(actor, sp.source, sp.profile)
    if (!result.available) {
      // 读模型降级：源缺席不是错误（fail-soft，不猜数）
      unavailable(ctx, result.reason)
      return
    }
    ok(ctx, { available: true, total: result.rows.length, rows: result.rows.slice(0, limit) })
  } catch (error) {
    mapAnalysisError(ctx, error)
  }
})

// ---------- GET /discover ----------

// 摩擦候选发现（人触发形态，spec 2026-12-03-dispatch-origin-friction-discovery-impl.md D5）：
// 只读、零模型、零写盘；source/profile 校验与 /sessions 同口径；days/limit 非法值回缺省（不 400）。
frictionRoutes.get('/discover', async (ctx) => {
  const actor = requireActor(ctx)
  if (!actor) return
  const sp = sourceAndProfileOf(ctx)
  if (!sp) return
  try {
    const result = await discoverCandidates({
      actor, source: sp.source, profile: sp.profile,
      ...(ctx.query.days !== undefined ? { days: Number(ctx.query.days) } : {}),
      ...(ctx.query.limit !== undefined ? { limit: Number(ctx.query.limit) } : {}),
    })
    if (!result.available) {
      unavailable(ctx, result.reason)
      return
    }
    // 展开成对象字面量：接口无索引签名，直接传会被服务端 tsconfig（ts-node 全项目 strict 编译）判 TS2345
    ok(ctx, { ...result })
  } catch (error) {
    mapAnalysisError(ctx, error)
  }
})

// ---------- POST /analyses ----------

frictionRoutes.post('/analyses', async (ctx) => {
  const actor = requireActor(ctx)
  if (!actor) return
  const body = (ctx.request.body ?? {}) as Record<string, unknown>
  const extraKeys = Object.keys(body).filter(key => !(ALLOWED_BODY_KEYS as readonly string[]).includes(key))
  if (extraKeys.length > 0) {
    fail(ctx, 400, `请求体只接受 ${ALLOWED_BODY_KEYS.join('/')}，收到额外配置键：${extraKeys.join(', ')}`, { code: 'client_config_forbidden' })
    return
  }
  if (body.source !== 'studio' && body.source !== 'profile') {
    fail(ctx, 400, 'source 必须是 studio 或 profile', { code: 'invalid_source' })
    return
  }
  if (!Array.isArray(body.sessions) || body.sessions.length === 0) {
    fail(ctx, 400, 'sessions 必须是非空数组', { code: 'invalid_sessions' })
    return
  }
  const input: RunAnalysisInput = {
    actor,
    source: body.source,
    profile: typeof body.profile === 'string' && body.profile.trim() !== '' ? body.profile : null,
    sessions: body.sessions as Array<{ sessionId: string; revision?: number }>,
    confirmModelUse: body.confirmModelUse === true,
  }
  try {
    const record = await runAnalysis(input)
    if (record.status === 'review_rejected') {
      // 写入门未过：非 2xx 且带 analysisId（completed 且仅产草案仍走 201 成功面）。
      // 文案按 outputs 实况区分两形态：混合评审时 approved 候选已写入，不得谎称零写入；
      // 计数由 service.reviewRejectedError 从存档 outputs 统计（单一事实源）。
      const rejectedError = reviewRejectedError(record)
      fail(ctx, 422, reviewRejectedMessage(rejectedError.extra), {
        code: 'review_rejected',
        extra: { analysisId: record.analysisId, ...rejectedError.extra },
      })
      return
    }
    created(ctx, { ...record }, `/api/harness/friction/analyses/${record.analysisId}`)
  } catch (error) {
    mapAnalysisError(ctx, error)
  }
})

// ---------- GET /analyses/:id ----------

frictionRoutes.get('/analyses/:id', async (ctx) => {
  const actor = requireActor(ctx)
  if (!actor) return
  try {
    const record = await getAnalysis(actor, ctx.params.id)
    ok(ctx, { record })
  } catch (error) {
    mapAnalysisError(ctx, error)
  }
})
