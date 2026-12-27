/**
 * IDE Automations REST（/api/ide/automations/*）——A2（2026-09-29）。
 *
 * GET    /api/ide/automations            规则 + 触发历史
 * POST   /api/ide/automations/rules      建规则（校验失败 400 字段级错误）
 * PATCH  /api/ide/automations/rules/:id  部分更新（enabled/name/promptTemplate/debounceMs）
 * DELETE /api/ide/automations/rules/:id  删规则
 * POST   /api/ide/automations/events     事件摄入（kanban/webhook/git 外部事件统一入口；
 *                                        file 由服务端 watcher 自产，也可经此注入测试）
 *
 * 存储：runtime/ide-automations.json + runtime/ide-automations-history.json
 * （IDE_AUTOMATIONS_STORE 前缀覆盖供守门测试；与 hermes config/db 零共享）。
 * 挂载：B 类 patch（series 506）在 bootstrap/routes.ts，继承全局 authMiddleware 链。
 * 派发：engine-controller 的 MentionDispatchService 单例（pending 槽/围栏/台账全继承）。
 */
import Router from '@koa/router'
import type { Context } from 'koa'
import { homedir } from 'os'
import { join, resolve } from 'path'
import { AutomationEngine, type AutomationDispatchPort } from '../../automations/automation-engine'
import { isAbsoluteWorkspacePath, type AutomationEvent } from '../../automations/automation-rules'
import { fail } from '../../lib/http'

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

automationsRouter.get('/', (ctx) => {
  const engine = getAutomationEngine()
  ctx.body = { ok: true, rules: engine.listRules(), history: engine.listHistory() }
})

automationsRouter.post('/rules', async (ctx) => {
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
  const res = engine.addRule(ctx.request?.body)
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
 *  所以它挡的是越过工作区边线的改删与投递，不等于规则对同账号下的其他会话保密。 */
async function ruleAccessDenied(ctx: Context, workspacePath: string): Promise<boolean> {
  const { workspaceAccessDenied } = await import('../../zcode/engine-controller')
  return workspaceAccessDenied(ctx, workspacePath)
}

automationsRouter.patch('/rules/:id', async (ctx) => {
  const engine = getAutomationEngine()
  const id = String(ctx.params?.id ?? '')
  const existing = engine.listRules().find((r) => r.id === id)
  if (!existing) {
    fail(ctx, 404, 'rule_not_found', { extra: { detail: 'rule_not_found' } })
    return
  }
  if (await ruleAccessDenied(ctx, existing.workspacePath)) return
  // 过闸期间规则可能已被并发删除：更新落空时按未找到回，不回 200 加空规则
  const updated = engine.updateRule(id, (ctx.request?.body ?? {}) as Record<string, never>)
  if (!updated) {
    fail(ctx, 404, 'rule_not_found', { extra: { detail: 'rule_not_found' } })
    return
  }
  ctx.body = { ok: true, rule: updated }
})

automationsRouter.delete('/rules/:id', async (ctx) => {
  const engine = getAutomationEngine()
  const id = String(ctx.params?.id ?? '')
  const existing = engine.listRules().find((r) => r.id === id)
  if (!existing) {
    fail(ctx, 404, 'rule_not_found', { extra: { detail: 'rule_not_found' } })
    return
  }
  if (await ruleAccessDenied(ctx, existing.workspacePath)) return
  if (!engine.removeRule(id)) {
    fail(ctx, 404, 'rule_not_found', { extra: { detail: 'rule_not_found' } })
    return
  }
  ctx.body = { ok: true }
})

/** 事件摄入统一入口。事件体经 matchEvent 前的最小结构校验（type/workspacePath 必填）。 */
automationsRouter.post('/events', async (ctx) => {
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
