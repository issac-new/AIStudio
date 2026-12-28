/**
 * IDE Automations REST（/api/ide/automations/*）——A2（2026-09-29）。
 *
 * GET    /api/ide/automations            规则 + 触发历史（按调用方的创建者范围过滤）
 * POST   /api/ide/automations/rules      建规则（校验失败 400 字段级错误；创建者取登录身份落盘）
 * PATCH  /api/ide/automations/rules/:id  部分更新（enabled/name/promptTemplate/debounceMs）
 * DELETE /api/ide/automations/rules/:id  删规则
 * POST   /api/ide/automations/events     事件摄入（kanban/webhook/git 外部事件统一入口；
 *                                        file 由服务端 watcher 自产，也可经此注入测试）
 *
 * 存储：runtime/ide-automations.json + runtime/ide-automations-history.json
 * （IDE_AUTOMATIONS_STORE 前缀覆盖供守门测试；与 hermes config/db 零共享）。
 * 挂载：B 类 patch（series 513，原 506 让号重编号）在 bootstrap/routes.ts，继承全局 authMiddleware 链。
 * 派发：engine-controller 的 MentionDispatchService 单例（pending 槽/围栏/台账全继承）。
 *
 * 两道闸（写路由）：工作区归属闸（X1）在前，创建者闸在后（2026-12-28 吸收 L063 后续，判据
 * 在 automation-rules 的 canManageRule/canSeeRule）。改删限「平台超级管理员或创建者本人」；
 * 落盘时没有创建者字段的历史规则沿用引入创建者之前的行为（只过工作区闸）。/events 只过
 * 工作区闸：事件只触发已建好的规则，改不了规则内容。
 * 登录判定（zcode/auth-required）：启用鉴权却没有登录身份的请求一律 401，五条路由都先过它，
 * 所以「没有登录身份＝全量放行」只在未启用鉴权的单用户部署里成立。规则号撞上在册规则回 409。
 */
import Router from '@koa/router'
import type { Context } from 'koa'
import { homedir } from 'os'
import { join, resolve } from 'path'
import { AutomationEngine, type AutomationDispatchPort } from '../../automations/automation-engine'
import {
  canManageRule, canSeeRule, creatorOfIdentity, isAbsoluteWorkspacePath, seesAllRules, viewerOfIdentity,
  type AutomationCallerIdentity, type AutomationEvent, type AutomationRule,
} from '../../automations/automation-rules'
import { fail } from '../../lib/http'
import { authRequiredDenied } from '../../zcode/auth-required'

const automationsRouter = new Router({ prefix: '/api/ide/automations' })

const STORE_BASE = process.env.IDE_AUTOMATIONS_STORE?.trim()
  ? resolve(process.env.IDE_AUTOMATIONS_STORE)
  : join(__dirname, '../../../../runtime')

let engineSingleton: AutomationEngine | null = null

/**
 * 引擎单例。dispatch 端口懒接 engine-controller 的 mention 总线单例——
 * 两个模块都在 server 启动后才可用（引擎 WS 未连时 dispatch 返回
 * engine_unreachable outcome，引擎如实落历史，不谎报成功）。
 */
export function getAutomationEngine(): AutomationEngine {
  if (engineSingleton) return engineSingleton
  const port: AutomationDispatchPort = {
    dispatch: async (params) => {
      const { getMentionDispatch } = await import('../../zcode/engine-controller')
      return getMentionDispatch().dispatch(params) as Promise<Array<{ reason: string; sessionId?: string; commandId?: string }>>
    },
  }
  engineSingleton = new AutomationEngine({
    storePath: join(STORE_BASE, 'ide-automations.json'),
    historyPath: join(STORE_BASE, 'ide-automations-history.json'),
    port,
    enableGitPoll: true,
  })
  engineSingleton.syncSources()
  return engineSingleton
}

/** 守门测试用：丢弃单例（计时器/桶状态随实例重置）。 */
export function resetAutomationEngineForTests(): void {
  if (engineSingleton) engineSingleton.dispose()
  engineSingleton = null
}

function ruleSummary(rule: unknown): string {
  const r = rule as { source?: { type?: string } }
  return String(r?.source?.type ?? 'unknown')
}

/** 登录身份（上游 requireUserJwt 写入 ctx.state.user；未启用鉴权的部署为 undefined）。 */
function loginUserOf(ctx: Context): AutomationCallerIdentity | null {
  const user = (ctx.state as { user?: unknown } | undefined)?.user
  return user && typeof user === 'object' ? (user as AutomationCallerIdentity) : null
}

automationsRouter.get('/', async (ctx) => {
  // 启用鉴权却没有登录身份：401（auth-required）。放行分支只服务于未启用鉴权的单用户部署。
  if (await authRequiredDenied(ctx)) return
  const engine = getAutomationEngine()
  // 创建者范围过滤：受约束的调用方（已登录且非超级管理员）只回自己建的规则与历史规则（落盘无
  // 创建者）；触发历史按可见规则的 id 跟随——规则已删除的历史条目创建者未知，不回（fail-closed）。
  // 不受约束的调用方（无登录身份、超级管理员）规则与历史全量，与引入创建者之前一致。
  const viewer = viewerOfIdentity(loginUserOf(ctx))
  const unrestricted = seesAllRules(viewer)
  const rules = engine.listRules()
  const visible = unrestricted ? rules : rules.filter((r) => canSeeRule(r, viewer))
  const visibleIds = new Set(visible.map((r) => r.id))
  const history = engine.listHistory()
  ctx.body = { ok: true, rules: visible, history: unrestricted ? history : history.filter((h) => visibleIds.has(h.ruleId)) }
})

automationsRouter.post('/rules', async (ctx) => {
  if (await authRequiredDenied(ctx)) return
  // X1 归属闸（先于 addRule——被拒路径不得落盘、不得挂 watcher）：与引擎其余全部
  // 入口（/api/zcode-engine/*、列编排）同一道——workspacePath 未注册于会话注册表
  // 或调用方不可见即 403。动态 import 与 dispatch 端口同因（两模块均 server 启动后才
  // 可用，避免加载序环）。PATCH 不放行 workspacePath 变更，规则归属建后不可移。
  const rawWs = (ctx.request?.body ?? {}) as { workspacePath?: unknown }
  const wsPath = typeof rawWs.workspacePath === 'string' ? rawWs.workspacePath.trim() : ''
  if (wsPath) {
    const { workspaceAccessDenied } = await import('../../zcode/engine-controller')
    if (workspaceAccessDenied(ctx, wsPath)) return
  }
  const engine = getAutomationEngine()
  // 创建者只取登录身份（第二参），不取请求体：validateRuleInput 按字段白名单建规则，请求体里
  // 自报的 createdBy/createdById 到不了规则上。无登录身份的部署不记创建者（不伪造）。
  const res = engine.addRule(ctx.request?.body, creatorOfIdentity(loginUserOf(ctx)))
  // 规则号撞上在册规则（请求体自报 id 时可能发生）：409，在册的那条不动。同号并存会让闸门按 find
  // 判到第一条、删除却按 id 全删，两条规则还共用一个去抖桶。
  if ('conflict' in res) {
    fail(ctx, 409, res.conflict, { code: 'rule_id_conflict', extra: { detail: res.conflict } })
    return
  }
  if ('errors' in res) {
    fail(ctx, 400, '规则校验失败', { extra: { errors: res.errors } })
    return
  }
  ctx.status = 201
  ctx.body = { ok: true, rule: res.rule, source: ruleSummary(res.rule) }
})

/** X1 归属闸（与 POST /rules 同一道）：被拒时已写 403。PATCH/DELETE 按规则建时登记的
 *  workspacePath 判，不信请求体；events 按事件体 workspacePath 判——此前这三条写路由不过闸，
 *  能改删别的工作区的规则（promptTemplate 最长 2000 字，会注入未来派发的智能体任务），
 *  或对任意绝对路径注入事件直接触发派单（2026-12-27 吸收 L063）。
 *  这道闸的判据是「工作区是否登记给当前用户」，登记面本身可由登录用户自绑（吸收总账 P363），
 *  所以它挡的是越过工作区边线的改删与投递，不等于规则对同账号下的其他会话保密。改删因此
 *  另有创建者闸（creatorAccessDenied）紧跟其后；/events 只过这一道（事件只触发别人建好的
 *  规则，改不了规则内容）。 */
async function ruleAccessDenied(ctx: Context, workspacePath: string): Promise<boolean> {
  const { workspaceAccessDenied } = await import('../../zcode/engine-controller')
  return workspaceAccessDenied(ctx, workspacePath)
}

const RULE_NOT_OWNER = '仅创建者本人或超级管理员可修改或删除该规则'

/** 创建者闸（排在工作区闸之后）：被拒时已写 403。判据与列表过滤同源（automation-rules 的
 *  canManageRule）：平台超级管理员或创建者本人放行；没有登录身份的部署与落盘无创建者的历史
 *  规则沿用原行为。失败体带 code 与 detail：code 供机器分支，detail 与本文件其余失败体同形。 */
function creatorAccessDenied(ctx: Context, rule: AutomationRule): boolean {
  if (canManageRule(rule, viewerOfIdentity(loginUserOf(ctx)))) return false
  fail(ctx, 403, RULE_NOT_OWNER, { code: 'rule_not_owner', extra: { detail: RULE_NOT_OWNER } })
  return true
}

const RULE_CHANGED = '规则在判定期间被删除并以同一规则号重建到了别的工作区，请刷新后重试'

/** 两道闸之间（工作区闸前有一次动态引入的 await）规则被删并以同一规则号重建到别的工作区：工作区闸
 *  判的是重建前那条的路径，不能拿它给重建后的规则放行。被拒时已写 409 并返回 true。 */
function ruleRelocatedDenied(ctx: Context, workspacePathBefore: string, target: AutomationRule): boolean {
  if (target.workspacePath === workspacePathBefore) return false
  fail(ctx, 409, RULE_CHANGED, { code: 'rule_changed', extra: { detail: RULE_CHANGED } })
  return true
}

automationsRouter.patch('/rules/:id', async (ctx) => {
  if (await authRequiredDenied(ctx)) return
  const engine = getAutomationEngine()
  const id = String(ctx.params?.id ?? '')
  const existing = engine.listRules().find((r) => r.id === id)
  if (!existing) {
    fail(ctx, 404, 'rule_not_found', { extra: { detail: 'rule_not_found' } })
    return
  }
  if (await ruleAccessDenied(ctx, existing.workspacePath)) return
  // 过闸期间规则可能已被并发删除或重建：创建者闸判的是过闸后仍在册的那一条（其后到落盘之间
  // 没有 await）。更新落空时按未找到回，不回 200 加空规则
  const target = engine.listRules().find((r) => r.id === id)
  if (!target) {
    fail(ctx, 404, 'rule_not_found', { extra: { detail: 'rule_not_found' } })
    return
  }
  if (ruleRelocatedDenied(ctx, existing.workspacePath, target)) return
  if (creatorAccessDenied(ctx, target)) return
  const updated = engine.updateRule(id, (ctx.request?.body ?? {}) as Record<string, never>)
  if (!updated) {
    fail(ctx, 404, 'rule_not_found', { extra: { detail: 'rule_not_found' } })
    return
  }
  ctx.body = { ok: true, rule: updated }
})

automationsRouter.delete('/rules/:id', async (ctx) => {
  if (await authRequiredDenied(ctx)) return
  const engine = getAutomationEngine()
  const id = String(ctx.params?.id ?? '')
  const existing = engine.listRules().find((r) => r.id === id)
  if (!existing) {
    fail(ctx, 404, 'rule_not_found', { extra: { detail: 'rule_not_found' } })
    return
  }
  if (await ruleAccessDenied(ctx, existing.workspacePath)) return
  // 同 PATCH：创建者闸判过闸后仍在册的那一条，判完即删（中间没有 await）
  const target = engine.listRules().find((r) => r.id === id)
  if (!target) {
    fail(ctx, 404, 'rule_not_found', { extra: { detail: 'rule_not_found' } })
    return
  }
  if (ruleRelocatedDenied(ctx, existing.workspacePath, target)) return
  if (creatorAccessDenied(ctx, target)) return
  if (!engine.removeRule(id)) {
    fail(ctx, 404, 'rule_not_found', { extra: { detail: 'rule_not_found' } })
    return
  }
  ctx.body = { ok: true }
})

/** 事件摄入统一入口。事件体经 matchEvent 前的最小结构校验（type/workspacePath 必填）。 */
automationsRouter.post('/events', async (ctx) => {
  if (await authRequiredDenied(ctx)) return
  const engine = getAutomationEngine()
  const body = ctx.request?.body as { type?: string; workspacePath?: string } | undefined
  const type = body?.type
  const workspacePath = typeof body?.workspacePath === 'string' ? body.workspacePath : ''
  const known = ['file', 'kanban', 'git', 'webhook']
  if (!type || !known.includes(type) || !workspacePath || !isAbsoluteWorkspacePath(workspacePath)) {
    fail(ctx, 400, '事件须含 type（file/kanban/git/webhook）与绝对 workspacePath', { extra: { detail: '事件须含 type（file/kanban/git/webhook）与绝对 workspacePath' } })
    return
  }
  if (await ruleAccessDenied(ctx, workspacePath)) return
  const event = body as unknown as AutomationEvent
  const res = engine.ingestEvent(event)
  ctx.body = { ok: true, ...res }
})

export default automationsRouter
