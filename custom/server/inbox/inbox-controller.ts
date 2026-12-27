/**
 * 注意力队列 REST（/api/inbox）——multica §六 inbox 吸收（矩阵 §3.5 P1）。
 *
 * POST /api/inbox                        投递（member|agent 双收件人；itemId 幂等；正文截 200）
 * GET  /api/inbox/:kind/:recipient       查询（unreadOnly/includeArchived/severity/limit 双轴过滤）
 * POST /api/inbox/:kind/:recipient/mark  批量双轴（read/archive）
 *
 * 挂载：B 类 patch 418 在 bootstrap/routes.ts。
 *
 * 信任边界（2026-12-27 吸收 L063）：三条路由的收件人、类型与严重级别都来自请求，
 * 启用鉴权后必须绑定登录身份——此前改 URL 里的收件人就能读别人的收件箱，或给任意人
 * 投递 action_required 假告警（Multica inbox.go:347-364 的收件人取自服务端会话）。
 * 规则：member 收件箱只有本人与平台超级管理员可读写；agent 收件箱只有超级管理员可读写
 * （当前没有「登录用户对应哪个智能体」的映射，也没有智能体侧读取方，先收紧）。
 * 鉴权探测（isAuthEnabled）为否时沿用原行为。注意上游探测目前恒返回真，所以没有登录身份的请求
 * 一律 401；放行分支只服务于探测被换成「否」的部署形态与测试。
 */
import Router from '@koa/router'
import type { Context } from 'koa'
import { fail, ok } from '../lib/http'
import {
  deliver, isInboxSeverity, isInboxType, markItems, queryInbox, type InboxItem, type InboxSeverity,
} from './inbox-store'

const router = new Router({ prefix: '/api/inbox' })

interface SessionUser { id?: unknown; username?: unknown; role?: string }

function sessionUser(ctx: Context): SessionUser | null {
  const u = (ctx.state as { user?: unknown } | undefined)?.user
  return u && typeof u === 'object' ? (u as SessionUser) : null
}

/** 登录身份对应的收件人名：用户名或用户 id（生产者两者都可能用）。 */
function ownRecipientNames(user: SessionUser): string[] {
  const names = new Set<string>()
  if (typeof user.username === 'string' && user.username) names.add(user.username)
  if (user.id !== undefined && user.id !== null && String(user.id)) names.add(String(user.id))
  return [...names]
}

/** 收件箱访问判定：放行返回 false；拒绝时已写 401 或 403 并返回 true。 */
async function inboxAccessDenied(ctx: Context, kind: 'member' | 'agent', recipient: string): Promise<boolean> {
  const user = sessionUser(ctx)
  if (!user) {
    const { isAuthEnabled } = await import('../zcode/engine-controller')
    if (await isAuthEnabled()) {
      fail(ctx, 401, '需要登录身份后才能访问收件箱', { code: 'authenticated_actor_required' })
      return true
    }
    return false
  }
  if (user.role === 'super_admin') return false
  if (kind === 'member' && ownRecipientNames(user).includes(recipient)) return false
  fail(ctx, 403, kind === 'member' ? '只能读写本人的收件箱' : '智能体收件箱仅平台超级管理员可访问', { code: 'inbox_recipient_forbidden' })
  return true
}

router.post('/', async (ctx) => {
  const body = (ctx.request.body ?? {}) as Record<string, unknown>
  const { itemId, type, severity, recipientKind, recipient, body: text } = body
  if (typeof itemId !== 'string' || !itemId
      || !isInboxType(type) || !isInboxSeverity(severity)
      || (recipientKind !== 'member' && recipientKind !== 'agent')
      || typeof recipient !== 'string' || !recipient || typeof text !== 'string') {
    ctx.status = 400
    ctx.body = {
      ok: false,
      detail: 'itemId/type/severity/recipientKind(member|agent)/recipient/body 必填（type/severity 词表内）',
    }
    return
  }
  if (await inboxAccessDenied(ctx, recipientKind, recipient)) return
  const item: InboxItem = {
    itemId, type, severity, recipientKind, recipient,
    body: text, at: Date.now(), read: false, archived: false,
  }
  const result = deliver(item)
  ok(ctx, result)
})

router.get('/:kind/:recipient', async (ctx) => {
  const kind = ctx.params.kind
  if (kind !== 'member' && kind !== 'agent') {
    ctx.status = 400
    ctx.body = { ok: false, detail: 'kind 须为 member|agent' }
    return
  }
  const severity = ctx.query.severity
  if (severity !== undefined && !isInboxSeverity(severity)) {
    ctx.status = 400
    ctx.body = { ok: false, detail: 'severity 须为三档之一' }
    return
  }
  if (await inboxAccessDenied(ctx, kind, ctx.params.recipient)) return
  const items = queryInbox(kind, ctx.params.recipient, {
    unreadOnly: ctx.query.unreadOnly === 'true',
    includeArchived: ctx.query.includeArchived === 'true',
    severity: severity as InboxSeverity | undefined,
    limit: Number(ctx.query.limit ?? 50),
  })
  ok(ctx, { items })
})

router.post('/:kind/:recipient/mark', async (ctx) => {
  const kind = ctx.params.kind
  if (kind !== 'member' && kind !== 'agent') {
    ctx.status = 400
    ctx.body = { ok: false, detail: 'kind 须为 member|agent' }
    return
  }
  const body = (ctx.request.body ?? {}) as Record<string, unknown>
  const ids = body.itemIds
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 200) {
    ctx.status = 400
    ctx.body = { ok: false, detail: 'itemIds 须为 1-200 个 id 数组' }
    return
  }
  const patch: Partial<Pick<InboxItem, 'read' | 'archived'>> = {}
  if (typeof body.read === 'boolean') patch.read = body.read
  if (typeof body.archived === 'boolean') patch.archived = body.archived
  if (patch.read === undefined && patch.archived === undefined) {
    ctx.status = 400
    ctx.body = { ok: false, detail: 'read/archived 至少一项' }
    return
  }
  if (await inboxAccessDenied(ctx, kind, ctx.params.recipient)) return
  const changed = markItems(kind, ctx.params.recipient, ids.map(String), patch)
  ok(ctx, { changed })
})

export const inboxRoutes = router
