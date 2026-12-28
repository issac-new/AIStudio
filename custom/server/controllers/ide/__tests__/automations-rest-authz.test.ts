// 守门：/api/ide/automations 写路由的两道闸与列表的创建者过滤（2026-12-27 吸收 L063 及 2026-12-28 后续）。
// 第一道（工作区归属闸）：PATCH、DELETE 查规则所属工作区（此前不查，建规则时才查）；
// POST /events 查事件体 workspacePath（此前不查，可对任意绝对路径注入事件触发派单）。
// 这道闸的判据是「工作区是否登记给当前用户」，登记面本身可由登录用户自绑（吸收总账 P363），
// 所以它挡的是越过工作区边线的改删与投递，不等于「他人规则绝对动不了」。
// 第二道（创建者闸，谁创建的归谁管）：规则落盘记创建者（取自登录身份，请求体自报无效）；
// 改删限创建者本人或平台超级管理员，列表只回本人有权看的规则与历史；落盘时没有创建者字段的
// 历史规则、没有登录身份的部署沿用原行为。/events 只过第一道（事件只触发别人建好的规则，
// 改不了规则内容）。启用鉴权却没有登录身份的请求五条路由都 401（zcode/auth-required；这里把鉴权
// 开关桩成可切换）；规则号撞上在册规则回 409；两道闸之间规则被删并重建到别的工作区回 409。
// 归属闸本身（workspaceAccessDenied）在引擎控制器已测，这里用桩：按路径判拒，拒绝体走统一的失败助手。
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Router from '@koa/router'
import { fail } from '../../../lib/http'

const dir = mkdtempSync(join(tmpdir(), 'ide-automations-authz-'))
const savedStore = process.env.IDE_AUTOMATIONS_STORE
process.env.IDE_AUTOMATIONS_STORE = dir
// 触发历史用例会真派发一次：桶派发写 Run 收口账本——钉临时路径，不落真实 web-ui 根（引擎测试同款）
const savedLedger = process.env.RUN_OUTCOME_LEDGER_PATH
process.env.RUN_OUTCOME_LEDGER_PATH = join(dir, 'run-outcomes.jsonl')

const access = vi.hoisted(() => ({
  denied: new Set<string>(),
  // 过闸期间要模拟的并发动作（例如规则被删）
  onCheck: null as (() => void) | null,
  // 归属闸实际判过的工作区路径（证明创建者闸排在工作区闸之后，且工作区闸已放行）
  checked: [] as string[],
  // 鉴权开关桩（auth-required 经 isAuthEnabled 问）：缺省关，等于未启用鉴权的单用户部署
  authEnabled: false,
}))

// 桩与生产签名一致：同步返回布尔（engine-controller 的 workspaceAccessDenied 不是 async）。
// 写成 async 会让 POST /rules 的同步判定把 Promise 当成「已拒绝」而无响应体地提前返回。
vi.mock('../../../zcode/engine-controller', () => ({
  workspaceAccessDenied: vi.fn((ctx: { status?: number; body?: unknown }, workspacePath: string) => {
    access.checked.push(workspacePath)
    access.onCheck?.()
    if (!access.denied.has(workspacePath)) return false
    fail(ctx as never, 403, 'workspace 未注册或当前用户无权访问')
    return true
  }),
  isAuthEnabled: vi.fn(async () => access.authEnabled),
}))

interface CtxShape {
  params?: Record<string, string>
  query?: Record<string, unknown>
  request: { body: Record<string, unknown> }
  state?: { user?: unknown }
  status: number
  body: unknown
}

type Method = 'get' | 'post' | 'patch' | 'delete'

/** 直接调路由中间件：params、query、state 都要调用方自己填（不经过 koa 的路由匹配与鉴权链）。 */
async function run(router: Router, method: Method, path: string, ctx: Partial<CtxShape>): Promise<CtxShape> {
  const full = { request: { body: {} }, query: {}, status: 200, body: undefined, ...ctx } as CtxShape
  const layer = router.stack.find((l) => l.methods.includes(method.toUpperCase()) && l.match(path))
  expect(layer, `route ${method} ${path} exists`).toBeTruthy()
  for (const mw of (layer as unknown as { stack: Array<(c: CtxShape, next?: () => Promise<void>) => Promise<void>> }).stack) {
    await mw(full, async () => {})
  }
  return full
}

const OWNED = '/ws/owned'
const OTHER = '/ws/other-person'
const LIST_PATH = '/api/ide/automations'
const CREATE_PATH = '/api/ide/automations/rules'
const RULE_PATH = '/api/ide/automations/rules/x1'

describe('/api/ide/automations', () => {
  let router: Router
  let mod: typeof import('../automations')
  let engine: import('../../../../automations/automation-engine').AutomationEngine

  beforeAll(async () => {
    mod = await import('../automations')
    router = mod.default as unknown as Router
    engine = mod.getAutomationEngine()
  })

  afterAll(() => {
    mod.resetAutomationEngineForTests()
    if (savedLedger === undefined) delete process.env.RUN_OUTCOME_LEDGER_PATH
    else process.env.RUN_OUTCOME_LEDGER_PATH = savedLedger
    if (savedStore === undefined) delete process.env.IDE_AUTOMATIONS_STORE
    else process.env.IDE_AUTOMATIONS_STORE = savedStore
    rmSync(dir, { recursive: true, force: true })
  })

  beforeEach(() => {
    access.denied.clear()
    access.checked.length = 0
    access.onCheck = null
    access.authEnabled = false
    for (const r of engine.listRules()) engine.removeRule(r.id)
  })

  /** 直接经引擎建规则：不给 creator＝落盘无创建者字段（历史规则的形态）。 */
  function addRule(workspacePath: string, creator?: { id: string; username: string } | null) {
    const res = engine.addRule({ name: `r-${workspacePath}`, workspacePath, source: { type: 'kanban', board: 'b' }, promptTemplate: 'go', debounceMs: 60_000 }, creator)
    if ('errors' in res) throw new Error(JSON.stringify(res.errors))
    return res.rule
  }

  describe('写路由工作区归属闸', () => {
    it('规则所属工作区无权访问：PATCH 403 且规则未被改', async () => {
      const rule = addRule(OTHER)
      access.denied.add(OTHER)
      const res = await run(router, 'patch', RULE_PATH, {
        params: { id: rule.id }, request: { body: { enabled: false } },
      })
      expect(res.status).toBe(403)
      expect(engine.listRules().find((r) => r.id === rule.id)?.enabled).toBe(true)
    })

    it('PATCH 判的是规则建时登记的工作区，不信请求体里自报的 workspacePath', async () => {
      const rule = addRule(OTHER)
      access.denied.add(OTHER)
      const res = await run(router, 'patch', RULE_PATH, {
        params: { id: rule.id }, request: { body: { workspacePath: OWNED, enabled: false } },
      })
      expect(res.status).toBe(403)
      expect(engine.listRules().find((r) => r.id === rule.id)?.enabled).toBe(true)
    })

    it('规则所属工作区无权访问：DELETE 403 且规则仍在', async () => {
      const rule = addRule(OTHER)
      access.denied.add(OTHER)
      const res = await run(router, 'delete', RULE_PATH, { params: { id: rule.id } })
      expect(res.status).toBe(403)
      expect(engine.listRules().some((r) => r.id === rule.id)).toBe(true)
    })

    it('事件体 workspacePath 无权访问：POST /events 403，且没有挂上去抖桶', async () => {
      const before = engine.listHistory().length
      access.denied.add(OTHER)
      const res = await run(router, 'post', '/api/ide/automations/events', {
        request: { body: { type: 'webhook', workspacePath: OTHER, source: 'ci', eventType: 'push' } },
      })
      expect(res.status).toBe(403)
      await engine.flushAllForTests()
      expect(engine.listHistory()).toHaveLength(before)
    })

    it('对照：有权限的工作区三条写路由照常放行', async () => {
      const rule = addRule(OWNED)
      const patched = await run(router, 'patch', RULE_PATH, {
        params: { id: rule.id }, request: { body: { enabled: false } },
      })
      expect(patched.status).toBe(200)
      expect((patched.body as { rule: { enabled: boolean } }).rule.enabled).toBe(false)

      const event = await run(router, 'post', '/api/ide/automations/events', {
        request: { body: { type: 'webhook', workspacePath: OWNED, source: 'ci', eventType: 'push' } },
      })
      expect(event.status).toBe(200)

      const removed = await run(router, 'delete', RULE_PATH, { params: { id: rule.id } })
      expect(removed.status).toBe(200)
      expect(engine.listRules().some((r) => r.id === rule.id)).toBe(false)
    })

    it('过闸期间规则被并发删除：PATCH 回 404，不回 200 加一条空规则', async () => {
      const rule = addRule(OWNED)
      access.onCheck = () => { for (const r of engine.listRules()) engine.removeRule(r.id) }
      const res = await run(router, 'patch', RULE_PATH, {
        params: { id: rule.id }, request: { body: { enabled: false } },
      })
      expect(res.status).toBe(404)
    })

    it('未知规则号仍是 404', async () => {
      const res = await run(router, 'patch', RULE_PATH, {
        params: { id: 'nope' }, request: { body: { enabled: true } },
      })
      expect(res.status).toBe(404)
    })
  })

  describe('创建者闸与列表过滤（谁创建的归谁管）', () => {
    // 登录身份（上游 requireUserJwt 写入的 AuthenticatedUser 形态：数值 id、用户名、角色）
    const ALICE = { id: 7, username: 'alice', role: 'admin' }
    const BOB = { id: 9, username: 'bob', role: 'admin' }
    const ROOT = { id: 1, username: 'root', role: 'super_admin' }
    const NOT_OWNER_DETAIL = '仅创建者本人或超级管理员可修改或删除该规则'

    /** 经路由建规则；user 为 undefined 表示没有登录身份（连 state 都不挂）。 */
    const postRule = (user: unknown, extra: Record<string, unknown> = {}) => run(router, 'post', CREATE_PATH, {
      ...(user === undefined ? {} : { state: { user } }),
      request: { body: { name: '规则', workspacePath: OWNED, source: { type: 'kanban', board: 'b' }, promptTemplate: 'go', ...extra } },
    })
    const ruleOf = (res: CtxShape) => (res.body as { rule: Record<string, unknown> }).rule
    const listBody = (res: CtxShape) => res.body as { rules: Array<{ id: string }>; history: Array<{ ruleId: string }> }

    /** 给在册的每条 kanban 规则各落一条触发历史（单例的派发端口在桩模块下抛错，引擎如实落 dispatch_error）。 */
    async function triggerHistory(): Promise<void> {
      engine.ingestEvent({ type: 'kanban', workspacePath: OWNED, board: 'b', taskId: 't1', from: 'todo', to: 'doing' })
      await engine.flushAllForTests()
    }

    it('POST /rules 把登录身份记为创建者（id 与用户名都记）；请求体自报的创建者字段无效', async () => {
      const clean = await postRule(ALICE)
      expect(clean.status).toBe(201)
      expect(ruleOf(clean)).toMatchObject({ createdBy: 'alice', createdById: '7' })

      const forged = await postRule(ALICE, { createdBy: 'root', createdById: '1' })
      expect(forged.status).toBe(201)
      expect(ruleOf(forged)).toMatchObject({ createdBy: 'alice', createdById: '7' })

      // 落盘内容同样只有登录身份
      const persisted = JSON.parse(readFileSync(join(dir, 'ide-automations.json'), 'utf8')) as Array<Record<string, unknown>>
      expect(persisted.map((r) => [r.createdBy, r.createdById])).toEqual([['alice', '7'], ['alice', '7']])
    })

    it('无登录身份的部署：POST 不记创建者（不伪造），请求体自报的同样无效', async () => {
      const res = await postRule(undefined, { createdBy: 'root', createdById: '1' })
      expect(res.status).toBe(201)
      expect(ruleOf(res)).not.toHaveProperty('createdBy')
      expect(ruleOf(res)).not.toHaveProperty('createdById')
    })

    it('创建者本人：PATCH 与 DELETE 照常放行', async () => {
      const rule = addRule(OWNED, { id: '7', username: 'alice' })
      const patched = await run(router, 'patch', RULE_PATH, { state: { user: ALICE }, params: { id: rule.id }, request: { body: { enabled: false } } })
      expect(patched.status).toBe(200)
      expect(ruleOf(patched)).toMatchObject({ enabled: false, createdBy: 'alice', createdById: '7' })

      const removed = await run(router, 'delete', RULE_PATH, { state: { user: ALICE }, params: { id: rule.id } })
      expect(removed.status).toBe(200)
      expect(engine.listRules().some((r) => r.id === rule.id)).toBe(false)
    })

    it('别的登录用户（工作区闸已过）：PATCH 与 DELETE 都 403，规则原样', async () => {
      const rule = addRule(OWNED, { id: '7', username: 'alice' })
      const patched = await run(router, 'patch', RULE_PATH, { state: { user: BOB }, params: { id: rule.id }, request: { body: { enabled: false, promptTemplate: '篡改' } } })
      expect(patched.status).toBe(403)
      expect((patched.body as { ok: boolean }).ok).toBe(false)
      expect(patched.body).toMatchObject({ code: 'rule_not_owner', error: NOT_OWNER_DETAIL, detail: NOT_OWNER_DETAIL })
      expect(engine.listRules().find((r) => r.id === rule.id)).toMatchObject({ enabled: true, promptTemplate: 'go', createdBy: 'alice', createdById: '7' })
      // 工作区闸确实先判过且放行（路径不在拒绝集）：拦下的是创建者闸
      expect(access.checked).toEqual([OWNED])

      const removed = await run(router, 'delete', RULE_PATH, { state: { user: BOB }, params: { id: rule.id } })
      expect(removed.status).toBe(403)
      expect(removed.body).toMatchObject({ code: 'rule_not_owner', detail: NOT_OWNER_DETAIL })
      expect(engine.listRules().some((r) => r.id === rule.id)).toBe(true)
    })

    it('归属按用户 id 比、不按用户名比：另一个恰好也叫 alice 的账号 403；创建者改名后（id 不变）仍是 200', async () => {
      const rule = addRule(OWNED, { id: '7', username: 'alice' })
      const sameName = await run(router, 'patch', RULE_PATH, { state: { user: { id: 9, username: 'alice', role: 'admin' } }, params: { id: rule.id }, request: { body: { enabled: false } } })
      expect(sameName.status).toBe(403)

      const renamed = await run(router, 'patch', RULE_PATH, { state: { user: { id: 7, username: 'alice-renamed', role: 'admin' } }, params: { id: rule.id }, request: { body: { enabled: false } } })
      expect(renamed.status).toBe(200)
    })

    it('平台超级管理员：能改删别人建的规则，改后创建者不变', async () => {
      const rule = addRule(OTHER, { id: '7', username: 'alice' })
      const patched = await run(router, 'patch', RULE_PATH, { state: { user: ROOT }, params: { id: rule.id }, request: { body: { enabled: false } } })
      expect(patched.status).toBe(200)
      expect(ruleOf(patched)).toMatchObject({ enabled: false, createdBy: 'alice', createdById: '7' })

      const removed = await run(router, 'delete', RULE_PATH, { state: { user: ROOT }, params: { id: rule.id } })
      expect(removed.status).toBe(200)
      expect(engine.listRules().some((r) => r.id === rule.id)).toBe(false)
    })

    it('PATCH 改不了创建者：请求体里的 createdBy/createdById 被忽略', async () => {
      const rule = addRule(OWNED, { id: '7', username: 'alice' })
      const patched = await run(router, 'patch', RULE_PATH, { state: { user: ALICE }, params: { id: rule.id }, request: { body: { enabled: false, createdBy: 'root', createdById: '1' } } })
      expect(patched.status).toBe(200)
      expect(ruleOf(patched)).toMatchObject({ createdBy: 'alice', createdById: '7' })
    })

    it('历史规则（落盘时没有创建者字段）：过了工作区闸的登录用户就能改删（原行为），且不为它补创建者', async () => {
      // 用引入创建者之前的落盘形态重启引擎：无从知道是谁建的
      const legacy = {
        id: 'legacy-1', name: '旧规则', enabled: true, workspacePath: OWNED, source: { type: 'kanban', board: 'b' },
        debounceMs: 2000, agent: 'zcode', promptTemplate: 'go', createdAt: '2026-09-29T00:00:00Z',
      }
      writeFileSync(join(dir, 'ide-automations.json'), JSON.stringify([legacy]))
      mod.resetAutomationEngineForTests()
      engine = mod.getAutomationEngine()
      expect(engine.listRules()).toHaveLength(1)
      expect(engine.listRules()[0]).not.toHaveProperty('createdById')

      const patched = await run(router, 'patch', RULE_PATH, { state: { user: BOB }, params: { id: 'legacy-1' }, request: { body: { enabled: false } } })
      expect(patched.status).toBe(200)
      // 改过之后仍没有创建者字段（不把改的人当成创建者）
      expect(ruleOf(patched)).toMatchObject({ enabled: false })
      expect(ruleOf(patched)).not.toHaveProperty('createdBy')
      expect(ruleOf(patched)).not.toHaveProperty('createdById')

      const removed = await run(router, 'delete', RULE_PATH, { state: { user: BOB }, params: { id: 'legacy-1' } })
      expect(removed.status).toBe(200)
      expect(engine.listRules()).toEqual([])
    })

    it('无登录身份的部署：带创建者的规则也沿用原行为（只过工作区闸）', async () => {
      const rule = addRule(OWNED, { id: '7', username: 'alice' })
      const patched = await run(router, 'patch', RULE_PATH, { params: { id: rule.id }, request: { body: { enabled: false } } })
      expect(patched.status).toBe(200)

      const removed = await run(router, 'delete', RULE_PATH, { params: { id: rule.id } })
      expect(removed.status).toBe(200)
    })

    it('过闸期间规则被删并以同一规则号重建：创建者闸判的是重建后的那一条，不是过闸前的快照', async () => {
      for (const method of ['patch', 'delete'] as const) {
        // 两种方法各从干净状态起步（beforeEach 只在用例开头清一次）
        for (const r of engine.listRules()) engine.removeRule(r.id)
        access.onCheck = null
        const rule = addRule(OWNED, { id: '7', username: 'alice' })
        // 工作区闸判定期间：alice 的规则被删，bob 以同一规则号重建（validateRuleInput 接受请求体自报 id）
        access.onCheck = () => {
          engine.removeRule(rule.id)
          engine.addRule({ id: rule.id, name: 'rebuilt', workspacePath: OWNED, source: { type: 'kanban', board: 'b' }, promptTemplate: 'go', debounceMs: 60_000 }, { id: '9', username: 'bob' })
        }
        const res = await run(router, method, RULE_PATH, { state: { user: ALICE }, params: { id: rule.id }, request: { body: { enabled: false } } })
        expect(res.status, method).toBe(403)
        expect(res.body, method).toMatchObject({ code: 'rule_not_owner' })
        // bob 重建的那条原样未动
        expect(engine.listRules().find((r) => r.id === rule.id), method).toMatchObject({ name: 'rebuilt', enabled: true, createdBy: 'bob', createdById: '9' })
      }
    })

    it('工作区闸在前：工作区无权时由工作区闸回 403（失败体是工作区闸的），轮不到创建者闸', async () => {
      const rule = addRule(OTHER, { id: '7', username: 'alice' })
      access.denied.add(OTHER)
      const res = await run(router, 'patch', RULE_PATH, { state: { user: BOB }, params: { id: rule.id }, request: { body: { enabled: false } } })
      expect(res.status).toBe(403)
      expect(res.body).toMatchObject({ error: 'workspace 未注册或当前用户无权访问' })
      expect((res.body as { code?: string }).code).toBeUndefined()
    })

    it('启用鉴权却没有登录身份：五条路由都 401，规则与历史原样', async () => {
      access.authEnabled = true
      const rule = addRule(OWNED, { id: '7', username: 'alice' })
      await triggerHistory()
      const historyBefore = engine.listHistory().length
      const NO_LOGIN = { error: '未登录', reason: 'invocation_not_allowed', detail: '未登录' }

      const list = await run(router, 'get', LIST_PATH, {})
      expect(list.status).toBe(401)
      expect((list.body as { ok: boolean }).ok).toBe(false)
      expect(list.body).toMatchObject(NO_LOGIN)

      const created = await run(router, 'post', CREATE_PATH, {
        request: { body: { name: '规则', workspacePath: OWNED, source: { type: 'kanban', board: 'b' }, promptTemplate: 'go' } },
      })
      expect(created.status).toBe(401)
      // 被拒路径不落盘
      expect(engine.listRules().map((r) => r.id)).toEqual([rule.id])

      const patched = await run(router, 'patch', RULE_PATH, { params: { id: rule.id }, request: { body: { enabled: false } } })
      expect(patched.status).toBe(401)
      const removed = await run(router, 'delete', RULE_PATH, { params: { id: rule.id } })
      expect(removed.status).toBe(401)
      const event = await run(router, 'post', '/api/ide/automations/events', {
        request: { body: { type: 'webhook', workspacePath: OWNED, source: 'ci', eventType: 'push' } },
      })
      expect(event.status).toBe(401)
      await engine.flushAllForTests()

      expect(engine.listRules()).toHaveLength(1)
      expect(engine.listRules()[0]).toMatchObject({ id: rule.id, enabled: true, createdById: '7' })
      expect(engine.listHistory()).toHaveLength(historyBefore)
      // 身份在场时同一条路由照常：拦下的是登录判定，不是别的
      access.authEnabled = false
    })

    it('启用鉴权而身份是个空壳（既没有 id 也没有用户名）：同样 401——归属判定认不了的身份不算登录身份', async () => {
      access.authEnabled = true
      const rule = addRule(OWNED, { id: '7', username: 'alice' })
      const res = await run(router, 'get', LIST_PATH, { state: { user: { role: 'admin' } } })
      expect(res.status).toBe(401)
      expect((res.body as { ok: boolean }).ok).toBe(false)
      expect(engine.listRules().map((r) => r.id)).toEqual([rule.id])
      access.authEnabled = false
    })

    it('未启用鉴权（开关为关）：没有登录身份仍沿用原行为，列表全量', async () => {
      const a = addRule(OWNED, { id: '7', username: 'alice' })
      const b = addRule(OWNED, { id: '9', username: 'bob' })
      const res = await run(router, 'get', LIST_PATH, {})
      expect(res.status).toBe(200)
      expect(new Set(listBody(res).rules.map((r) => r.id))).toEqual(new Set([a.id, b.id]))
    })

    it('规则号撞上在册规则：POST 自报同一规则号回 409，在册的那条不动，同号并存建不出来', async () => {
      const aliceRule = addRule(OWNED, { id: '7', username: 'alice' })
      await triggerHistory()

      const clash = await postRule(BOB, { id: aliceRule.id, name: '撞号', promptTemplate: '篡改' })
      expect(clash.status).toBe(409)
      expect((clash.body as { ok: boolean }).ok).toBe(false)
      expect(clash.body).toMatchObject({ code: 'rule_id_conflict', error: expect.stringContaining(aliceRule.id) })
      expect(engine.listRules()).toHaveLength(1)
      expect(engine.listRules()[0]).toMatchObject({ id: aliceRule.id, name: aliceRule.name, promptTemplate: 'go', createdById: '7' })

      // 蓝军探针的三条后果都建不出来了：撞号者经列表读不到别人规则的历史；先建者删自己那条不会连带删别人的
      const bobSees = await run(router, 'get', LIST_PATH, { state: { user: BOB } })
      expect(listBody(bobSees).rules).toEqual([])
      expect(listBody(bobSees).history).toEqual([])

      const removed = await run(router, 'delete', RULE_PATH, { state: { user: ALICE }, params: { id: aliceRule.id } })
      expect(removed.status).toBe(200)
      expect(engine.listRules()).toEqual([])
    })

    it('两道闸之间规则被删并以同一规则号重建到别的工作区：409，重建的那条不动', async () => {
      for (const method of ['patch', 'delete'] as const) {
        for (const r of engine.listRules()) engine.removeRule(r.id)
        access.onCheck = null
        access.denied.add(OTHER)
        const rule = addRule(OWNED, { id: '7', username: 'alice' })
        // 工作区闸判的是 OWNED（放行）；判定期间规则被删，alice 自己以同一规则号重建到无权的工作区
        access.onCheck = () => {
          engine.removeRule(rule.id)
          engine.addRule({ id: rule.id, name: 'moved', workspacePath: OTHER, source: { type: 'kanban', board: 'b' }, promptTemplate: 'go', debounceMs: 60_000 }, { id: '7', username: 'alice' })
        }
        const res = await run(router, method, RULE_PATH, { state: { user: ALICE }, params: { id: rule.id }, request: { body: { enabled: false } } })
        expect(res.status, method).toBe(409)
        expect((res.body as { ok: boolean }).ok, method).toBe(false)
        expect(res.body, method).toMatchObject({ code: 'rule_changed' })
        expect(engine.listRules().find((r) => r.id === rule.id), method).toMatchObject({ name: 'moved', workspacePath: OTHER, enabled: true })
      }
      access.denied.delete(OTHER)
    })

    it('GET：普通登录用户只见自己建的规则与历史规则；别人建的规则及其触发历史一条不回', async () => {
      const mine = addRule(OWNED, { id: '7', username: 'alice' })
      const theirs = addRule(OWNED, { id: '9', username: 'bob' })
      const legacy = addRule(OWNED)
      const known = new Set([mine.id, theirs.id, legacy.id])
      await triggerHistory()
      // 引擎层三条规则各有一条历史（断言的对象是过滤，不是引擎没落历史）
      expect(new Set(engine.listHistory().filter((h) => known.has(h.ruleId)).map((h) => h.ruleId))).toEqual(known)

      const res = await run(router, 'get', LIST_PATH, { state: { user: ALICE } })
      expect(res.status).toBe(200)
      const body = listBody(res)
      expect(new Set(body.rules.map((r) => r.id))).toEqual(new Set([mine.id, legacy.id]))
      // 历史跟随可见规则：本人规则与历史规则的条目都在，别人规则的一条不回
      expect(new Set(body.history.map((h) => h.ruleId))).toEqual(new Set([mine.id, legacy.id]))
    })

    it('GET：规则删除后，它的触发历史对普通登录用户不可见（创建者未知，按不可见处理）；引擎层仍保留', async () => {
      const gone = addRule(OWNED, { id: '9', username: 'bob' })
      await triggerHistory()
      engine.removeRule(gone.id)
      expect(engine.listHistory().some((h) => h.ruleId === gone.id)).toBe(true)

      const res = await run(router, 'get', LIST_PATH, { state: { user: ALICE } })
      expect(listBody(res).rules).toEqual([])
      expect(listBody(res).history.some((h) => h.ruleId === gone.id)).toBe(false)
    })

    it('GET：平台超级管理员看全部规则与全部触发历史', async () => {
      const a = addRule(OWNED, { id: '7', username: 'alice' })
      const b = addRule(OWNED, { id: '9', username: 'bob' })
      const legacy = addRule(OWNED)
      await triggerHistory()

      const res = await run(router, 'get', LIST_PATH, { state: { user: ROOT } })
      expect(res.status).toBe(200)
      expect(res.body).toEqual({ ok: true, rules: engine.listRules(), history: engine.listHistory() })
      expect(new Set(listBody(res).rules.map((r) => r.id))).toEqual(new Set([a.id, b.id, legacy.id]))
      expect(new Set(listBody(res).history.filter((h) => h.ruleId === a.id || h.ruleId === b.id).map((h) => h.ruleId))).toEqual(new Set([a.id, b.id]))
    })

    it('GET：无登录身份的部署看全部规则与历史（原行为）', async () => {
      const a = addRule(OWNED, { id: '7', username: 'alice' })
      const b = addRule(OWNED, { id: '9', username: 'bob' })
      await triggerHistory()

      const res = await run(router, 'get', LIST_PATH, {})
      expect(res.status).toBe(200)
      expect(res.body).toEqual({ ok: true, rules: engine.listRules(), history: engine.listHistory() })
      expect(new Set(listBody(res).rules.map((r) => r.id))).toEqual(new Set([a.id, b.id]))
    })
  })
})
