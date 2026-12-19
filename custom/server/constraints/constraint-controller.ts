// overlay[constraints] 约束卡 REST（/api/constraints/*，2026-10-14 阿里调研轮 D）。
//
// GET    /api/constraints            列表（全量，含停用——维护面要看全账）
// POST   /api/constraints            建卡（校验失败 400）
// PATCH  /api/constraints/:id        改卡（含启停）
// DELETE /api/constraints/:id        删卡（删的是提取候选时记弃用，以后提取不再提）
// POST   /api/constraints/preview    预演：给定 column/specialist/title/body → 命中卡+简报行
// POST   /api/constraints/extract    纠偏提取：人工介入时人说的话 → 停用的候选卡（超管，2026-12-19 L057）
import Router from '@koa/router'
import { bodyOf, denyUnlessSuperAdmin, fail, ok } from '../lib/http'
import {
  createConstraintCard, deleteConstraintCard, listConstraintCards, updateConstraintCard,
} from './constraint-store'
import { extractConstraintCards, fingerprintOfAnchor, parseCorrectionAnchor, rememberDismissed } from './constraint-extract'
import { constraintBriefLine, selectConstraintsPreview } from './constraint-inject'
import type { ConstraintCard, DispatchTarget } from './constraint-types'

const router = new Router({ prefix: '/api/constraints' })

function cardSummary(c: ConstraintCard) {
  // 候选卡的来源锚在服务端拆好再下发：锚的格式只在一处解析（constraint-extract）
  const correction = parseCorrectionAnchor(c.sourceAnchor)
  return {
    id: c.id,
    statement: c.statement,
    scope: c.scope,
    sourceAnchor: c.sourceAnchor,
    // 提取候选才有：信号、裁决词、日期、结构定位
    ...(correction ? { correction: { signal: correction.signal, ...(correction.decision ? { decision: correction.decision } : {}), day: correction.day, origin: correction.origin } } : {}),
    effectiveRun: c.effectiveRun,
    enabled: c.enabled,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  }
}

router.get('/', async (ctx) => {
  ctx.body = { ok: true, cards: listConstraintCards().map(cardSummary) }
})

router.post('/', async (ctx) => {
  const body = (ctx.request.body ?? {}) as Record<string, unknown>
  try {
    const card = createConstraintCard(body as never)
    ctx.status = 201
    ctx.body = { ok: true, card: cardSummary(card) }
  } catch (e) {
    ctx.status = 400
    ctx.body = { ok: false, problems: [String((e as Error).message || e)] }
  }
})

router.patch('/:id', async (ctx) => {
  const body = (ctx.request.body ?? {}) as Record<string, unknown>
  try {
    const card = updateConstraintCard(ctx.params.id, body as never)
    ctx.body = { ok: true, card: cardSummary(card) }
  } catch (e) {
    const msg = String((e as Error).message || e)
    ctx.status = msg.includes('不存在') ? 404 : 400
    ctx.body = { ok: false, problems: [msg] }
  }
})

router.delete('/:id', async (ctx) => {
  try {
    // 删的是提取候选（来源锚带指纹）就记弃用：否则每点一次提取都会把删过的再捞回来
    const anchor = listConstraintCards().find((c) => c.id === ctx.params.id)?.sourceAnchor
    const fingerprint = anchor ? fingerprintOfAnchor(anchor) : null
    deleteConstraintCard(ctx.params.id)
    let warning: string | undefined
    if (fingerprint) {
      try {
        rememberDismissed(fingerprint)
      } catch {
        warning = '弃用记录没写上：下次提取这张卡可能再出现'
      }
    }
    ctx.body = warning ? { ok: true, warning } : { ok: true }
  } catch (e) {
    const msg = String((e as Error).message || e)
    ctx.status = msg.includes('不存在') ? 404 : 400
    ctx.body = { ok: false, problems: [msg] }
  }
})

router.post('/preview', async (ctx) => {
  const body = (ctx.request.body ?? {}) as Record<string, unknown>
  const target: DispatchTarget & { title?: string; body?: string } = {
    column: typeof body.column === 'string' && body.column.trim() ? body.column.trim() : undefined,
    specialist: typeof body.specialist === 'string' && body.specialist.trim() ? body.specialist.trim() : undefined,
    stepId: typeof body.stepId === 'string' && body.stepId.trim() ? body.stepId.trim() : undefined,
    title: typeof body.title === 'string' ? body.title : undefined,
    body: typeof body.body === 'string' ? body.body : undefined,
  }
  const cards = selectConstraintsPreview(listConstraintCards(), target)
  ctx.body = {
    ok: true,
    target,
    cards: cards.map(cardSummary),
    briefLine: constraintBriefLine(cards),
  }
})

router.post('/extract', async (ctx) => {
  // 超管写面：结果带裁决说明原文；与路由政策表（super-admin）两处一致
  if (denyUnlessSuperAdmin(ctx, '纠偏提取须 super_admin 权限')) return
  try {
    const result = await extractConstraintCards(bodyOf(ctx).days)
    ok(ctx, { result })
  } catch (e) {
    // 约束库读坏会走到这里：细节只进日志，不随响应外发
    console.warn(`[constraints] 纠偏提取失败：${(e as Error).message}`)
    fail(ctx, 500, '纠偏提取失败：约束卡注册表读不到或写不了', { code: 'constraint_extract_failed' })
  }
})

export { router as constraintsRoutes }
