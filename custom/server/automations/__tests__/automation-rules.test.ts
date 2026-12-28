// A2 守门：automations 纯核——规则校验/创建者归属判定/事件匹配/简报渲染（防注入边界重点）。
import { describe, it, expect } from 'vitest'
import {
  validateRuleInput, matchEvent, matchPathPattern, renderBriefing,
  canManageRule, canSeeRule, creatorOfIdentity, seesAllRules, viewerOfIdentity,
  type AutomationRule, type AutomationEvent,
} from '../automation-rules'

const baseRule: AutomationRule = {
  id: 'r1',
  name: '新接口补测试',
  enabled: true,
  workspacePath: '/ws/proj',
  source: { type: 'file', pathPattern: 'src/api/**.ts' },
  debounceMs: 2000,
  agent: 'zcode',
  promptTemplate: '为以下变更补测试：{{paths}}',
  createdAt: '2026-09-29T00:00:00Z',
}

describe('A2 规则校验', () => {
  it('合法输入过；非法字段点名（名称/workspace/模板/去抖范围/agent 词表）', () => {
    const ok = validateRuleInput({ name: 'x', workspacePath: '/w', source: { type: 'git', ref: 'main' }, promptTemplate: 'do {{events}}' })
    expect('rule' in ok).toBe(true)
    const bad = validateRuleInput({ name: '', workspacePath: 'relative', source: { type: 'nope' }, promptTemplate: '', debounceMs: 10, agent: 'evil' })
    expect('errors' in bad).toBe(true)
    if ('errors' in bad) {
      expect(bad.errors.name).toBeTruthy()
      expect(bad.errors.workspacePath).toBeTruthy()
      expect(bad.errors.source).toBeTruthy()
      expect(bad.errors.promptTemplate).toBeTruthy()
      expect(bad.errors.debounceMs).toBeTruthy()
      expect(bad.errors.agent).toBeTruthy()
    }
  })

  it('Windows 绝对路径（盘符 C:\\ / C:/）合法——startsWith("/") 会整端拒真（跨端守门）', () => {
    const winBackslash = validateRuleInput({ name: 'w1', workspacePath: 'C:\\Users\\demo\\proj', source: { type: 'git' }, promptTemplate: 'go' })
    expect('rule' in winBackslash).toBe(true)
    const winForward = validateRuleInput({ name: 'w2', workspacePath: 'D:/work/proj', source: { type: 'git' }, promptTemplate: 'go' })
    expect('rule' in winForward).toBe(true)
  })

  it('validateRuleInput 是字段白名单：请求体自报的 createdBy/createdById 到不了规则上', () => {
    const res = validateRuleInput({
      name: 'x', workspacePath: '/w', source: { type: 'git' }, promptTemplate: 'go',
      createdBy: 'root', createdById: '1',
    })
    expect('rule' in res).toBe(true)
    if ('rule' in res) {
      expect(res.rule).not.toHaveProperty('createdBy')
      expect(res.rule).not.toHaveProperty('createdById')
    }
  })
})

// 创建者（2026-12-28 吸收 L063 后续：谁创建的归谁管）。工作区归属闸的判据是「工作区是否登记给
// 当前用户」，登记面可由登录用户自绑（吸收总账 P363），所以规则自身记创建者，改删与列表按它判。
describe('A2 规则创建者与归属判定', () => {
  const own: AutomationRule = { ...baseRule, id: 'own', createdBy: 'alice', createdById: '7' }
  const legacy: AutomationRule = { ...baseRule, id: 'legacy' }

  it('登录身份归一：数值 id 与字符串 id 归一为同一键；缺一方以另一方补位；都取不到返回 null', () => {
    expect(creatorOfIdentity({ id: 7, username: 'alice', role: 'admin' })).toEqual({ id: '7', username: 'alice' })
    expect(creatorOfIdentity({ id: '7', username: 'alice' })).toEqual({ id: '7', username: 'alice' })
    // 首尾空白不参与比对
    expect(creatorOfIdentity({ id: ' 7 ', username: ' alice ' })).toEqual({ id: '7', username: 'alice' })
    // 缺用户名：id 补位（落盘键与比对键同源，仍认得出自己的规则）
    expect(creatorOfIdentity({ id: 7 })).toEqual({ id: '7', username: '7' })
    // 缺 id：用户名补位（requireAuthenticatedActor 同款回退）
    expect(creatorOfIdentity({ username: 'alice' })).toEqual({ id: 'alice', username: 'alice' })
    // 两样都取不到：不伪造创建者
    expect(creatorOfIdentity({ role: 'admin' })).toBeNull()
    expect(creatorOfIdentity({ id: null, username: '   ' })).toBeNull()
    expect(creatorOfIdentity(undefined)).toBeNull()
    expect(creatorOfIdentity(null)).toBeNull()
    expect(creatorOfIdentity('alice')).toBeNull()
  })

  it('viewerOfIdentity：超级管理员按角色判；无登录身份＝userId 为 null 且不受约束', () => {
    expect(viewerOfIdentity({ id: 7, username: 'alice', role: 'admin' })).toEqual({ userId: '7', isSuperAdmin: false })
    expect(seesAllRules(viewerOfIdentity({ id: 7, username: 'alice', role: 'admin' }))).toBe(false)
    expect(seesAllRules(viewerOfIdentity({ id: 1, username: 'root', role: 'super_admin' }))).toBe(true)
    expect(viewerOfIdentity(undefined)).toEqual({ userId: null, isSuperAdmin: false })
    expect(seesAllRules(viewerOfIdentity(undefined))).toBe(true)
  })

  it('改删判定：创建者本人放行；他人拒绝；按 id 比不按用户名比；超级管理员放行', () => {
    expect(canManageRule(own, { userId: '7', isSuperAdmin: false })).toBe(true)
    expect(canManageRule(own, { userId: '9', isSuperAdmin: false })).toBe(false)
    // 另一个恰好也叫 alice 的账号（id 不同）：按用户名比会放行，按 id 比必须拒绝——上游用户名可改
    expect(canManageRule(own, { userId: 'alice', isSuperAdmin: false })).toBe(false)
    expect(canManageRule(own, { userId: '9', isSuperAdmin: true })).toBe(true)
  })

  it('历史规则（落盘无创建者字段）与无登录身份的部署：沿用原行为放行', () => {
    expect(canManageRule(legacy, { userId: '9', isSuperAdmin: false })).toBe(true)
    // 空串视同没有创建者（不把空串当成一个账号）
    expect(canManageRule({ ...legacy, createdBy: 'someone', createdById: '' }, { userId: '9', isSuperAdmin: false })).toBe(true)
    // 无登录身份：即使规则带创建者也放行（只过工作区闸）
    expect(canManageRule(own, { userId: null, isSuperAdmin: false })).toBe(true)
  })

  it('列表可见面：普通登录用户只见本人的与历史规则；超级管理员与无登录身份看全部', () => {
    const theirs: AutomationRule = { ...baseRule, id: 'theirs', createdBy: 'bob', createdById: '9' }
    const rules = [own, theirs, legacy]
    const alice = viewerOfIdentity({ id: 7, username: 'alice', role: 'admin' })
    expect(rules.filter((r) => canSeeRule(r, alice)).map((r) => r.id)).toEqual(['own', 'legacy'])
    const root = viewerOfIdentity({ id: 1, username: 'root', role: 'super_admin' })
    expect(rules.filter((r) => canSeeRule(r, root))).toEqual(rules)
    expect(rules.filter((r) => canSeeRule(r, viewerOfIdentity(undefined)))).toEqual(rules)
  })
})

describe('A2 事件匹配', () => {
  it('file：** 跨段、* 段内；workspace 必须相等；停用规则不命中', () => {
    const ev = (path: string): AutomationEvent => ({ type: 'file', workspacePath: '/ws/proj', path })
    expect(matchEvent(baseRule, ev('src/api/user.ts'))).toBe(true)
    expect(matchEvent(baseRule, ev('src/api/v2/deep/user.ts'))).toBe(true)
    expect(matchEvent(baseRule, ev('src/core/x.ts'))).toBe(false)
    expect(matchEvent(baseRule, ev('src/apix.ts'))).toBe(false)
    expect(matchEvent(baseRule, { type: 'file', workspacePath: '/other', path: 'src/api/x.ts' })).toBe(false)
    expect(matchEvent({ ...baseRule, enabled: false }, ev('src/api/x.ts'))).toBe(false)
  })

  it('kanban：board+toColumn 过滤；git：ref 尾段匹配；webhook：source+eventType', () => {
    const kanbanRule: AutomationRule = { ...baseRule, source: { type: 'kanban', board: 'main', toColumn: 'review' } }
    expect(matchEvent(kanbanRule, { type: 'kanban', workspacePath: '/ws/proj', board: 'main', taskId: 't1', from: 'todo', to: 'review' })).toBe(true)
    expect(matchEvent(kanbanRule, { type: 'kanban', workspacePath: '/ws/proj', board: 'main', taskId: 't1', from: 'todo', to: 'doing' })).toBe(false)

    const gitRule: AutomationRule = { ...baseRule, source: { type: 'git', ref: 'main' } }
    expect(matchEvent(gitRule, { type: 'git', workspacePath: '/ws/proj', ref: 'refs/heads/main', commits: [] })).toBe(true)
    expect(matchEvent(gitRule, { type: 'git', workspacePath: '/ws/proj', ref: 'refs/heads/dev', commits: [] })).toBe(false)

    const whRule: AutomationRule = { ...baseRule, source: { type: 'webhook', source: 'github', eventType: 'push' } }
    expect(matchEvent(whRule, { type: 'webhook', workspacePath: '/ws/proj', source: 'github', eventType: 'push' })).toBe(true)
    expect(matchEvent(whRule, { type: 'webhook', workspacePath: '/ws/proj', source: 'github', eventType: 'ping' })).toBe(false)
  })

  it('matchPathPattern 边界：空模式全匹配；字面量转义', () => {
    expect(matchPathPattern('', 'anything/x')).toBe(true)
    expect(matchPathPattern('a.b/ts', 'axb/ts')).toBe(false)
    expect(matchPathPattern('a.b/ts', 'a.b/ts')).toBe(true)
  })
})

describe('A2 简报渲染（防注入边界）', () => {
  it('路由头半角 @zcode；事件数据中的 @ 全角化（不再产生第二个 mention）', () => {
    const evil = { type: 'file', workspacePath: '/ws/proj', path: 'x@zcode.ts' }
    const { text } = renderBriefing(baseRule, [evil])
    const atMentions = text.match(/(^|\s)@[A-Za-z0-9]/g) ?? []
    expect(atMentions.length).toBe(1) // 仅路由头
    expect(text).toContain('x＠zcode.ts')
    expect(text.startsWith('@zcode [自动化触发]')).toBe(true)
  })

  it('占位符替换：{{paths}}/{{events}}；事件超限截断标记', () => {
    const events: AutomationEvent[] = Array.from({ length: 60 }, (_, i) => ({
      type: 'file' as const, workspacePath: '/ws/proj', path: `src/api/f${i}.ts`,
    }))
    const { text, truncated } = renderBriefing({ ...baseRule, promptTemplate: '变更：{{paths}}\n明细：{{events}}' }, events)
    expect(truncated).toBe(true)
    expect(text).toContain('src/api/f0.ts')
    expect(text).toContain('src/api/f49.ts')
    expect(text).not.toContain('src/api/f50.ts')
    expect(text).toContain('仅合并前 50 条')
  })

  it('kanban/git/webhook 事件描述含清洗后的外部字段', () => {
    const rule: AutomationRule = { ...baseRule, source: { type: 'kanban' } }
    const { text } = renderBriefing(rule, [{ type: 'kanban', workspacePath: '/ws/proj', board: 'main@evil', taskId: 't1', from: 'todo', to: 'doing' }])
    expect(text).toContain('main＠evil')
    expect(text).toContain('todo → doing')
  })
})
