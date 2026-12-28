/**
 * Run 收口三态 REST（Always-on Agents 吸收 P1，2026-11-16）。
 *
 * POST /api/hermes/run-outcome          记录一条收口（outbox|silence|deferred + 闭集 reasonCode）
 * GET  /api/hermes/run-outcome          查询（outcome/reasonCode/runKind/runId/sinceMs/limit）
 * GET  /api/hermes/run-outcome/stats    统计（byOutcome/byReason/byRunKind/silenceShare）
 *
 * 挂载：B 类补丁 784 在 bootstrap/routes.ts（与 outbox 同批）。
 * 响应形状统一走 lib/http（K19：新代码不手写响应体/失败字面量）。
 *
 * 读面的两道判定（2026-12-28，规格 2026-12-27-l063-pending-absorb-landing）：启用鉴权却没有登录
 * 身份的请求 401（zcode/auth-required）；普通登录用户只看到自己的与不带创建者锚点的记录——自动化
 * 引擎写收口时带 owner:<规则创建者 id>，规则列表按创建者过滤之后，这张账本是同一条触发记录的
 * 另一个出口。查询面与统计面同一道过滤。写面（POST）不带创建者锚点语义，未改。
 */
import Router from '@koa/router'
import type { Context } from 'koa'
import { bodyOf, fail, ok } from '../lib/http'
import {
  isRunOutcomeAudience, isRunOutcomeKind, isRunOutcomeReason, isRunOutcomeResult,
  readRunOutcomes, recordRunOutcome, runOutcomeStats, RUN_OUTCOME_OWNER_REF_PREFIX,
} from './run-outcome'
import { seesAllRules, viewerOfIdentity } from '../automations/automation-rules'
import type { RunOutcomeViewer } from './run-outcome'
import { authRequiredDenied } from '../zcode/auth-required'

/** 调用方视角：userId 为 null 只出现在未启用鉴权的部署（启用鉴权时先过 authRequiredDenied）。
 *  不受约束的调用方返回 undefined，读账本时不过滤（响应体与引入过滤之前逐字段一致）。 */
function constrainedViewerOf(ctx: Context): RunOutcomeViewer | undefined {
  const user = (ctx.state as { user?: Record<string, unknown> } | undefined)?.user
  const viewer = viewerOfIdentity(user && typeof user === 'object' ? user : null)
  return seesAllRules(viewer) ? undefined : viewer
}

const router = new Router({ prefix: '/api/hermes/run-outcome' })

router.post('/', async (ctx) => {
  const body = bodyOf(ctx)
  const { runId, runKind, audience, outcome, reasonCode, refs, sessionId } = body
  if (typeof runId !== 'string' || !runId
      || !isRunOutcomeKind(runKind) || !isRunOutcomeAudience(audience)
      || !isRunOutcomeResult(outcome) || !isRunOutcomeReason(reasonCode)
      || (refs !== undefined && !Array.isArray(refs))) {
    fail(ctx, 400, 'runId/runKind/audience/outcome/reasonCode 必填且词表内；refs 可选数组')
    return
  }
  // 创建者锚点（owner:<用户 id>）只许自动化引擎在服务端写入：通用写面收下它，任何人都能往别人的过滤视图里塞假记录
  if (Array.isArray(refs) && refs.some((r) => String(r).startsWith(RUN_OUTCOME_OWNER_REF_PREFIX))) {
    fail(ctx, 400, `refs 不得使用 ${RUN_OUTCOME_OWNER_REF_PREFIX} 前缀（创建者锚点只由自动化引擎写入）`, { code: 'run_outcome_ref_reserved' })
    return
  }
  const result = recordRunOutcome({
    runId, runKind, audience, outcome, reasonCode,
    refs: Array.isArray(refs) ? refs.map(String) : [],
    ...(typeof sessionId === 'string' && sessionId ? { sessionId } : {}),
  })
  if (!result.recorded) {
    fail(ctx, 400, result.problems.join('；') || '收口记录失败', { problems: result.problems })
    return
  }
  ok(ctx, result as unknown as Record<string, unknown>)
})

router.get('/', async (ctx) => {
  if (await authRequiredDenied(ctx)) return
  const { outcome, reasonCode, runKind, runId } = ctx.query
  if (outcome !== undefined && !isRunOutcomeResult(outcome)) {
    fail(ctx, 400, 'outcome 须为 outbox|silence|deferred')
    return
  }
  if (reasonCode !== undefined && !isRunOutcomeReason(reasonCode)) {
    fail(ctx, 400, 'reasonCode 须为闭集之一')
    return
  }
  if (runKind !== undefined && !isRunOutcomeKind(runKind)) {
    fail(ctx, 400, 'runKind 须为词表内')
    return
  }
  const sinceMs = ctx.query.sinceMs === undefined ? undefined : Number(ctx.query.sinceMs)
  if (sinceMs !== undefined && !Number.isFinite(sinceMs)) {
    fail(ctx, 400, 'sinceMs 须为数字')
    return
  }
  const limit = ctx.query.limit === undefined ? undefined : Number(ctx.query.limit)
  // 过滤在截取之前：普通用户自己的旧记录不会被别人的新记录挤出 limit 窗口
  const viewer = constrainedViewerOf(ctx)
  const result = readRunOutcomes({
    ...(outcome ? { outcome: outcome as never } : {}),
    ...(reasonCode ? { reasonCode: reasonCode as never } : {}),
    ...(runKind ? { runKind: runKind as never } : {}),
    ...(typeof runId === 'string' && runId ? { runId } : {}),
    ...(sinceMs !== undefined ? { sinceMs } : {}),
    ...(limit !== undefined && Number.isFinite(limit) ? { limit } : {}),
    ...(viewer ? { viewer } : {}),
  })
  ok(ctx, result as unknown as Record<string, unknown>)
})

router.get('/stats', async (ctx) => {
  if (await authRequiredDenied(ctx)) return
  const sinceMs = ctx.query.sinceMs === undefined ? undefined : Number(ctx.query.sinceMs)
  if (sinceMs !== undefined && !Number.isFinite(sinceMs)) {
    fail(ctx, 400, 'sinceMs 须为数字')
    return
  }
  ok(ctx, runOutcomeStats(sinceMs, constrainedViewerOf(ctx)) as unknown as Record<string, unknown>)
})

export const runOutcomeRouter = router
