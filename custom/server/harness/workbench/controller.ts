// overlay/custom/server/harness/workbench/controller.ts
// Harness² 改进实验台 REST（挂在既有 /api/harness 之下，路径 /api/harness/workbench/*）。
// 写面沿用治理面约定：有认证主体时须 super_admin；单用户无鉴权部署放行。
import Router from '@koa/router'
import type { Context } from 'koa'
import { fail as httpFail, ok } from '../../lib/http'
import { crossModelRetestNeeded } from '../../lib/provenance'
import { collectSurfaces } from './surface-registry'
import {
  ServiceError, addExperience, attachBaseline, autoProbeRunning, calibrateNoise, composeProposal,
  createProbes, createProposal, decideProposal, deleteProposal, importExperiences, listExperiences,
  attachHeldout, createGapDrivenProposals, listProposals, markSurfaceApplied, surfaceArtifactsOf, overview, promoteProposal, recordConstraints, recordProbe, rollbackProposal, setExperienceStatus,
  startAutoProbe, submitProposal, suggestProposal,
  schedulePolicy,
  validateSchedulePolicy,
  componentLibrary,
  ensureSchedulePolicyFile,
} from './service'
import type { DecisionCause, ExperienceStatus, SurfaceKey } from './types'

const router = new Router()

type Ctx = {
  state?: unknown
  status?: number
  body?: unknown
  params: Record<string, string>
  query: Record<string, unknown>
  // Koa 的 Request 类型不含 body（由 bootstrap 的 body parser 挂载），此处放宽以复用。
  request: any
}

function writeDenied(ctx: Context): boolean {
  const user = (ctx.state as { user?: { role?: string } } | undefined)?.user
  if (user && user.role !== 'super_admin') {
    httpFail(ctx, 403, '治理写面须 super_admin 权限')
    return true
  }
  return false
}

function bodyOf(ctx: Ctx): Record<string, unknown> {
  const b = ctx.request.body
  return b && typeof b === 'object' ? (b as Record<string, unknown>) : {}
}

function actorOf(ctx: Ctx, body: Record<string, unknown>): string {
  const explicit = typeof body.actor === 'string' ? body.actor.trim() : ''
  if (explicit) return explicit
  const user = (ctx.state as { user?: Record<string, unknown> } | undefined)?.user
  const fromUser = user && (typeof user.username === 'string' ? user.username : typeof user.name === 'string' ? user.name : '')
  return fromUser || 'operator'
}

function fail(ctx: Context, e: unknown): void {
  if (e instanceof ServiceError) {
    httpFail(ctx, e.status, e.message, { extra: e.detail != null ? { blockers: e.detail } : {} })
    return
  }
  httpFail(ctx, 500, e instanceof Error ? e.message : String(e))
}

router.get('/overview', async (ctx) => {
  try {
    ctx.body = { ok: true, ...overview() }
  } catch (e) {
    fail(ctx, e)
  }
})

router.get('/surfaces', async (ctx) => {
  ctx.body = { ok: true, surfaces: collectSurfaces() }
})

router.get('/proposals', async (ctx) => {
  try {
    ctx.body = { ok: true, proposals: listProposals() }
  } catch (e) {
    fail(ctx, e)
  }
})

router.post('/proposals', async (ctx) => {
  if (writeDenied(ctx)) return
  const b = bodyOf(ctx)
  try {
    const variants = Array.isArray(b.variants)
      ? b.variants.map((v) => {
        const row = v && typeof v === 'object' ? (v as Record<string, unknown>) : {}
        const files = Array.isArray(row.files)
          ? (row.files as Array<Record<string, unknown>>).map((f) => ({ path: String(f.path ?? ''), content: String(f.content ?? '') }))
          : undefined
        const deletions = Array.isArray(row.deletions) ? (row.deletions as unknown[]).map(String) : undefined
        return {
          label: typeof row.label === 'string' ? row.label : undefined,
          content: typeof row.content === 'string' ? row.content : undefined,
          files,
          deletions,
        }
      })
      : []
    const proposal = await createProposal({
      title: String(b.title ?? ''),
      hypothesis: String(b.hypothesis ?? ''),
      surfaceKey: String(b.surfaceKey ?? '') as SurfaceKey,
      targetPath: typeof b.targetPath === 'string' ? b.targetPath : null,
      treeRoot: typeof b.treeRoot === 'string' ? b.treeRoot : null,
      mode: b.mode === 'sequential' ? 'sequential' : 'parallel',
      domain: typeof b.domain === 'string' ? b.domain : undefined,
      budgetCapUsd: typeof b.budgetCapUsd === 'number' ? b.budgetCapUsd : Number(b.budgetCapUsd),
      evidenceRefs: Array.isArray(b.evidenceRefs) ? b.evidenceRefs.map(String) : [],
      experienceIds: Array.isArray(b.experienceIds) ? b.experienceIds.map(String) : [],
      // 2026-11-26 Palantir 架构吸收轮：转发编辑类别——此前面板手工选的类别在这里被丢掉
      editClass: b.editClass === 'invariant' || b.editClass === 'domain' || b.editClass === 'mixed' ? b.editClass : undefined,
      variants,
      profile: typeof b.profile === 'string' ? b.profile : null,
      createdBy: actorOf(ctx, b),
    })
    ctx.body = { ok: true, proposal }
  } catch (e) {
    fail(ctx, e)
  }
})

// AI 起草器（RRSI proposer 受治理形态）：按面起草 draft 提案，只起草不审批。
router.post('/proposals/suggest', async (ctx) => {
  if (writeDenied(ctx)) return
  const b = bodyOf(ctx)
  try {
    const proposal = await suggestProposal({
      surfaceKey: String(b.surfaceKey ?? '') as SurfaceKey,
      targetPath: typeof b.targetPath === 'string' ? b.targetPath : null,
      profile: typeof b.profile === 'string' ? b.profile : null,
      domain: typeof b.domain === 'string' ? b.domain : null,
      actor: actorOf(ctx, b),
    })
    ctx.body = { ok: true, proposal }
  } catch (e) {
    fail(ctx, e)
  }
})

// 删除纯占位提案：仅 draft 且无探测、无裁决（审计线索优先于整洁）。
router.delete('/proposals/:id', async (ctx) => {
  if (writeDenied(ctx)) return
  try {
    ctx.body = { ok: true, ...(await deleteProposal(ctx.params.id)) }
  } catch (e) {
    fail(ctx, e)
  }
})

router.post('/proposals/:id/baseline', async (ctx) => {
  if (writeDenied(ctx)) return
  const b = bodyOf(ctx)
  try {
    ctx.body = { ok: true, proposal: await attachBaseline(ctx.params.id, String(b.evalRunId ?? '')) }
  } catch (e) {
    fail(ctx, e)
  }
})

// 噪声标定（RRSI S2）：≥2 条同集基线真实运行 → δ=passAt1 半极差。
router.post('/proposals/:id/noise', async (ctx) => {
  if (writeDenied(ctx)) return
  const b = bodyOf(ctx)
  const runIds = Array.isArray(b.runIds) ? b.runIds.map(String) : []
  try {
    ctx.body = { ok: true, proposal: await calibrateNoise(ctx.params.id, runIds) }
  } catch (e) {
    fail(ctx, e)
  }
})

router.post('/proposals/:id/submit', async (ctx) => {
  if (writeDenied(ctx)) return
  const b = bodyOf(ctx)
  try {
    // 评测前写预测（2026-11-28 谷歌 SIM 吸收轮）：随提交锁定。没给就没有预测；给了但格式不对由服务层拒绝，不悄悄丢掉。
    const raw = b.prediction
    const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
    const prediction = raw == null ? undefined : isRecord(raw) ? { ...raw, actor: actorOf(ctx, b) } : raw
    ctx.body = { ok: true, proposal: await submitProposal(ctx.params.id, { prediction }) }
  } catch (e) {
    fail(ctx, e)
  }
})

router.post('/proposals/:id/decide', async (ctx) => {
  if (writeDenied(ctx)) return
  const b = bodyOf(ctx)
  const decision = b.decision === 'approve' || b.decision === 'reject' ? b.decision : null
  if (!decision) {
    httpFail(ctx, 400, 'decision 须为 approve|reject')
    return
  }
  try {
    ctx.body = {
      ok: true,
      proposal: await decideProposal(ctx.params.id, decision, actorOf(ctx, b), String(b.note ?? ''), b.cause as DecisionCause | null),
    }
  } catch (e) {
    fail(ctx, e)
  }
})

router.post('/proposals/:id/probes', async (ctx) => {
  if (writeDenied(ctx)) return
  const b = bodyOf(ctx)
  try {
    ctx.body = {
      ok: true,
      proposal: await createProbes(ctx.params.id, {
        variantIds: Array.isArray(b.variantIds) ? b.variantIds.map(String) : undefined,
        estimatedCostPerProbeUsd: typeof b.estimatedCostPerProbeUsd === 'number' ? b.estimatedCostPerProbeUsd : undefined,
      }),
    }
  } catch (e) {
    fail(ctx, e)
  }
})

router.post('/proposals/:id/probes/:probeId/record', async (ctx) => {
  if (writeDenied(ctx)) return
  const b = bodyOf(ctx)
  try {
    ctx.body = {
      ok: true,
      proposal: await recordProbe(ctx.params.id, ctx.params.probeId, {
        evalRunId: String(b.evalRunId ?? ''),
        regressionRunId: typeof b.regressionRunId === 'string' ? b.regressionRunId : null,
        equalBudgetBaselineRunId: typeof b.equalBudgetBaselineRunId === 'string' ? b.equalBudgetBaselineRunId : null,
        counterfactualRunId: typeof b.counterfactualRunId === 'string' ? b.counterfactualRunId : null,
        note: typeof b.note === 'string' ? b.note : undefined,
        actor: actorOf(ctx, b),
      }),
    }
  } catch (e) {
    fail(ctx, e)
  }
})

// R7（2026-10-31 三批）：advisory 面建议产物导出＋人审应用标记。
router.get('/proposals/:id/surface-artifacts', async (ctx) => {
  try {
    ok(ctx, { artifacts: surfaceArtifactsOf(ctx.params.id) })
  } catch (e) {
    fail(ctx, e)
  }
})

router.post('/proposals/:id/surface-applied', async (ctx) => {
  if (writeDenied(ctx)) return
  const b = bodyOf(ctx)
  try {
    ok(ctx, { proposal: await markSurfaceApplied(ctx.params.id, actorOf(ctx, b)) })
  } catch (e) {
    fail(ctx, e)
  }
})

// 组件库（PluginRSI 吸收轮 2026-11-03）：晋级过的零件可按类目复用。
router.get('/library', async (ctx) => {
  try {
    const q = ctx.query as Record<string, string | undefined>
    const components = componentLibrary().list({
      ...(q.kind ? { kind: q.kind } : {}),
      ...(q.surfaceKey ? { surfaceKey: q.surfaceKey } : {}),
      latestOnly: q.latestOnly === '1',
      ...(q.limit ? { limit: Number(q.limit) } : {}),
    }).map((entry) => ({ ...entry, crossModelRetest: crossModelRetestNeeded(entry.provenance) }))
    ok(ctx, { summary: componentLibrary().summary, components })
  } catch (e) {
    fail(ctx, e)
  }
})

// 调度面（Harmony 吸收轮 2026-11-03）：策略文件是一等可编辑产物，改它真的改变探测行为。
router.get('/schedule', async (ctx) => {
  try {
    const { policy, file } = schedulePolicy()
    ok(ctx, { policy, file })
  } catch (e) {
    fail(ctx, e)
  }
})

router.post('/schedule/bootstrap', async (ctx) => {
  if (writeDenied(ctx)) return
  try {
    ok(ctx, ensureSchedulePolicyFile() as unknown as Record<string, unknown>)
  } catch (e) {
    fail(ctx, e)
  }
})

router.post('/schedule/validate', async (ctx) => {
  const v = validateSchedulePolicy(bodyOf(ctx))
  if (!v.valid) {
    httpFail(ctx, 400, '调度策略校验失败', { code: 'invalid_schedule', problems: v.problems })
    return
  }
  ok(ctx, { policy: v.policy })
})

// R5（2026-10-31 二批）：RSI 内核缺口 → 提案来源（只读桥）。
router.get('/gap-suggestions', async (ctx) => {
  try {
    const { readCapabilityGaps, gapToDraft } = await import('./gap-source')
    const gaps = readCapabilityGaps()
    ok(ctx, {
      gaps: (gaps ?? []).slice(0, 20).map((g) => ({ ...g, draft: gapToDraft(g) })),
      available: gaps != null,
    })
  } catch (e) {
    fail(ctx, e)
  }
})

router.post('/gap-suggestions/import', async (ctx) => {
  if (writeDenied(ctx)) return
  try {
    ok(ctx, { proposals: await createGapDrivenProposals() })
  } catch (e) {
    fail(ctx, e)
  }
})

// R6（2026-10-31 二批）：绑定密封留出集读数（只回 {runId,n,passRate}，内容不出库）。
router.post('/proposals/:id/heldout', async (ctx) => {
  if (writeDenied(ctx)) return
  const b = bodyOf(ctx)
  try {
    ok(ctx, {
      proposal: await attachHeldout(ctx.params.id, {
        setId: String(b.setId ?? ''),
        answers: Array.isArray(b.answers) ? b.answers : [],
        actor: actorOf(ctx, b),
        ...(Array.isArray(b.baselineAnswers) ? { baselineAnswers: b.baselineAnswers } : {}),
      }),
    })
  } catch (e) {
    fail(ctx, e)
  }
})

// 约束保持断言（D5，2026-10-31 吸收轮）：记录「不许退化」的人审检查项。
router.post('/proposals/:id/constraints', async (ctx) => {
  if (writeDenied(ctx)) return
  const b = bodyOf(ctx)
  try {
    ok(ctx, {
      proposal: await recordConstraints(ctx.params.id, {
        checks: Array.isArray(b.checks) ? b.checks : [],
        actor: actorOf(ctx, b),
        note: typeof b.note === 'string' ? b.note : undefined,
      }),
    })
  } catch (e) {
    fail(ctx, e)
  }
})

// 一键自动探测（spec §13）：批准后方可发起；异步跑，202 返回任务态。
router.post('/proposals/:id/probes/auto-run', async (ctx) => {
  if (writeDenied(ctx)) return
  const b = bodyOf(ctx)
  try {
    const job = await startAutoProbe(ctx.params.id, {
      setId: String(b.setId ?? ''),
      regressionSetId: typeof b.regressionSetId === 'string' && b.regressionSetId ? b.regressionSetId : undefined,
      maxTasks: Number.isFinite(Number(b.maxTasks)) ? Number(b.maxTasks) : undefined,
      estimatedCostPerTaskUsd: Number.isFinite(Number(b.estimatedCostPerTaskUsd)) ? Number(b.estimatedCostPerTaskUsd) : undefined,
      actor: actorOf(ctx, b),
    })
    ctx.status = 202
    ctx.body = { ok: true, job }
  } catch (e) {
    fail(ctx, e)
  }
})

router.get('/proposals/:id/probes/auto-status', async (ctx) => {
  ctx.body = { ok: true, running: autoProbeRunning(ctx.params.id) }
})

router.post('/proposals/:id/compose', async (ctx) => {
  if (writeDenied(ctx)) return
  const b = bodyOf(ctx)
  try {
    ctx.body = {
      ok: true,
      proposal: await composeProposal(ctx.params.id, {
        variantId: typeof b.variantId === 'string' ? b.variantId : undefined,
        mergedContent: typeof b.mergedContent === 'string' ? b.mergedContent : undefined,
        rationale: String(b.rationale ?? ''),
        actor: actorOf(ctx, b),
      }),
    }
  } catch (e) {
    fail(ctx, e)
  }
})

router.post('/proposals/:id/promote', async (ctx) => {
  if (writeDenied(ctx)) return
  const b = bodyOf(ctx)
  try {
    const reflectionRaw = b.reflection && typeof b.reflection === 'object' ? b.reflection as Record<string, unknown> : null
    const confidence: 'low' | 'medium' | 'high' =
      reflectionRaw?.confidence === 'high' || reflectionRaw?.confidence === 'low' ? reflectionRaw.confidence : 'medium'
    const reflection = reflectionRaw
      ? {
        cue: typeof reflectionRaw.cue === 'string' ? reflectionRaw.cue : undefined,
        lesson: typeof reflectionRaw.lesson === 'string' ? reflectionRaw.lesson : undefined,
        evidence: typeof reflectionRaw.evidence === 'string' ? reflectionRaw.evidence : undefined,
        confidence,
      }
      : undefined
    // 豁免入参（Agnes 批一 a）：[{code:'min_k', reason}]——reason 必填（空理由的豁免视同未提交）。
    const waiversRaw = Array.isArray(b.waivers) ? b.waivers : []
    const waivers = waiversRaw
      .filter((w): w is { code: 'min_k'; reason: string } =>
        w && typeof w === 'object' && (w as { code?: unknown }).code === 'min_k'
        && typeof (w as { reason?: unknown }).reason === 'string' && (w as { reason: string }).reason.trim().length > 0)
      .map((w) => ({ code: 'min_k' as const, reason: w.reason }))
    const result = await promoteProposal(ctx.params.id, { actor: actorOf(ctx, b), apply: b.apply === true, reflection, ...(waivers.length > 0 ? { waivers } : {}) })
    ctx.body = { ok: true, ...result }
  } catch (e) {
    fail(ctx, e)
  }
})

router.post('/proposals/:id/rollback', async (ctx) => {
  if (writeDenied(ctx)) return
  const b = bodyOf(ctx)
  try {
    ctx.body = {
      ok: true,
      proposal: await rollbackProposal(ctx.params.id, {
        actor: actorOf(ctx, b),
        reason: String(b.reason ?? ''),
        cause: b.cause as DecisionCause | null,
      }),
    }
  } catch (e) {
    fail(ctx, e)
  }
})

router.get('/experiences', async (ctx) => {
  ctx.body = { ok: true, experiences: listExperiences() }
})

router.post('/experiences', async (ctx) => {
  if (writeDenied(ctx)) return
  const b = bodyOf(ctx)
  try {
    ctx.body = {
      ok: true,
      experience: await addExperience({
        surfaceKey: typeof b.surfaceKey === 'string' ? (b.surfaceKey as SurfaceKey) : null,
        domain: typeof b.domain === 'string' ? b.domain : null,
        statement: String(b.statement ?? ''),
        cue: typeof b.cue === 'string' ? b.cue : undefined,
        lesson: typeof b.lesson === 'string' ? b.lesson : undefined,
        evidenceText: typeof b.evidenceText === 'string' ? b.evidenceText : undefined,
        evidenceRefs: Array.isArray(b.evidenceRefs) ? b.evidenceRefs.map(String) : [],
        confidence: b.confidence === 'high' || b.confidence === 'low' ? b.confidence : 'medium',
        actor: actorOf(ctx, b),
      }),
    }
  } catch (e) {
    fail(ctx, e)
  }
})

router.post('/experiences/import', async (ctx) => {
  if (writeDenied(ctx)) return
  try {
    ctx.body = { ok: true, ...(await importExperiences()) }
  } catch (e) {
    fail(ctx, e)
  }
})

router.post('/experiences/:id/status', async (ctx) => {
  if (writeDenied(ctx)) return
  const b = bodyOf(ctx)
  const status = String(b.status ?? '') as ExperienceStatus
  try {
    ctx.body = { ok: true, experience: await setExperienceStatus(ctx.params.id, status) }
  } catch (e) {
    fail(ctx, e)
  }
})

export const workbenchRoutes = router
