// 委托范围守门（残余项①；2026-12-28 方向纠正，规格 2026-12-27-l063-pending-absorb-landing）：
// 出向并集只供审计；执法读的是入向并集——按受托方 to 反查、只取一跳、过期与已撤销剔除、
// 只写自然语言的不参与；委托写入时结构化清单须落在受托方自身白名单内（否则交集为空锁死受托方）。
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  _useStoreDirForTests,
  delegate,
  activeDelegationToolAllowlist,
  incomingDelegationToolAllowlists,
  listIdentities,
  getIdentity,
  registerIdentity,
  revokeDelegation,
} from '../agent-identity'
import { toolAllowedByList } from '../../toolpipeline/enforce-gate'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'delegation-scope-'))
  _useStoreDirForTests(dir)
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
  delete process.env.AGENT_IDENTITY_STORE
})

function seed(suffix = '1') {
  const agent = registerIdentity({ name: `agent-a-${suffix}`, kind: 'agent', owner: 'ops', toolAllowlist: ['read_file'] }, 't') as { ok: true; identity: { id: string } }
  const target = registerIdentity({ name: `agent-b-${suffix}`, kind: 'agent', owner: 'ops' }, 't') as { ok: true; identity: { id: string } }
  return { agentId: agent.identity.id, targetId: target.identity.id }
}

/** 授出一份带清单的委托并返回其 id。 */
function grant(from: string, to: string, toolAllowlist: string[], extra: { expiresAt?: number } = {}): string {
  const r = delegate(from, { to, scope: '代为执行', toolAllowlist, ...extra }, 't')
  if (!r.ok) throw new Error(r.problems.join('；'))
  return r.delegation.id
}

describe('activeDelegationToolAllowlist（出向并集；只供审计，执法不读它）', () => {
  it('有结构化委托时取并集；无工具委托时回退身份白名单', () => {
    const { agentId, targetId } = seed()
    delegate(agentId, { to: targetId, scope: '部署', toolAllowlist: ['kanban_*', 'terminal_exec'] }, 't')
    delegate(agentId, { to: targetId, scope: '只读', toolAllowlist: ['read_file', 'search_*'] }, 't')
    const identity = getIdentity(agentId)!
    expect(activeDelegationToolAllowlist(identity).sort()).toEqual(['kanban_*', 'read_file', 'search_*', 'terminal_exec'].sort())

    const { agentId: a2, targetId: t2 } = seed('2')
    delegate(a2, { to: t2, scope: '仅自然语言范围' }, 't')
    expect(activeDelegationToolAllowlist(getIdentity(a2)!)).toEqual([])
  })

  it('撤销/过期委托不计入；无活跃结构化委托时返回空', () => {
    const { agentId, targetId } = seed()
    const d1 = delegate(agentId, { to: targetId, scope: 'x', toolAllowlist: ['terminal_exec'] }, 't')
    delegate(agentId, { to: targetId, scope: 'y', toolAllowlist: ['kanban_*'], expiresAt: Date.now() - 1_000 }, 't')
    expect(activeDelegationToolAllowlist(getIdentity(agentId)!)).toEqual(['terminal_exec'])
    revokeDelegation(agentId, (d1 as { ok: true; delegation: { id: string } }).delegation.id, 't')
    expect(activeDelegationToolAllowlist(getIdentity(agentId)!)).toEqual([])
  })
})

describe('incomingDelegationToolAllowlists（入向并集；执法与读模型读它）', () => {
  it('甲委托乙：并集归到受托方乙名下，委托方甲不因授出被收窄', () => {
    const { agentId: jia, targetId: yi } = seed()
    grant(jia, yi, ['read_file', 'terminal_exec'])
    const incoming = incomingDelegationToolAllowlists(listIdentities())
    expect(incoming.get(yi)!.sort()).toEqual(['read_file', 'terminal_exec'])
    expect(incoming.has(jia)).toBe(false)
  })

  it('多份入向委托并存取并集并去重；只写自然语言范围的委托不参与', () => {
    const { agentId: jia, targetId: yi } = seed()
    const bing = (registerIdentity({ name: 'agent-c-1', kind: 'agent', owner: 'ops' }, 't') as { ok: true; identity: { id: string } }).identity.id
    grant(jia, yi, ['read_file', 'terminal_exec'])
    grant(bing, yi, ['terminal_exec', 'kanban_*'])
    // 受托方白名单为空（seed 的 targetId 未声明），所以越界清单不触发写入校验；这里只验证并集
    expect(incomingDelegationToolAllowlists(listIdentities()).get(yi)!.sort()).toEqual(['kanban_*', 'read_file', 'terminal_exec'])
    grant(jia, yi, [])
    expect(incomingDelegationToolAllowlists(listIdentities()).get(yi)!.sort()).toEqual(['kanban_*', 'read_file', 'terminal_exec'])
  })

  it('到期与撤销后不再计入；全部失效时受托方回到自身白名单（不在表里）', () => {
    const { agentId: jia, targetId: yi } = seed()
    const live = grant(jia, yi, ['read_file'], { expiresAt: Date.now() + 60_000 })
    const later = grant(jia, yi, ['terminal_exec'], { expiresAt: Date.now() + 120_000 })
    expect(incomingDelegationToolAllowlists(listIdentities()).get(yi)!.sort()).toEqual(['read_file', 'terminal_exec'])
    // 到期：按传入时刻判定，不依赖真实等待——一分钟那条失效，两分钟那条仍在
    expect(incomingDelegationToolAllowlists(listIdentities(), Date.now() + 60_001).get(yi)).toEqual(['terminal_exec'])
    // 撤销：已到期的也能撤，撤销后仍只剩未撤销的那条
    revokeDelegation(jia, live, 't')
    expect(incomingDelegationToolAllowlists(listIdentities()).get(yi)).toEqual(['terminal_exec'])
    revokeDelegation(jia, later, 't')
    expect(incomingDelegationToolAllowlists(listIdentities()).has(yi)).toBe(false)
  })

  it('历史行的 to 存身份名：仍按名字解析到受托方', () => {
    const { agentId: jia, targetId: yi } = seed()
    grant(jia, yi, ['read_file'])
    const file = join(dir, 'identities.json')
    const store = JSON.parse(readFileSync(file, 'utf8')) as { identities: { id: string; name: string; delegations: { to: string }[] }[] }
    const yiName = store.identities.find((i) => i.id === yi)!.name
    for (const i of store.identities) for (const d of i.delegations) d.to = yiName
    writeFileSync(file, JSON.stringify(store))
    expect(incomingDelegationToolAllowlists(listIdentities()).get(yi)).toEqual(['read_file'])
  })

  it('转委托只取一跳：丙只受乙直接授出的清单约束，不继承甲授给乙的清单', () => {
    const { agentId: jia, targetId: yi } = seed()
    const bing = (registerIdentity({ name: 'agent-c-2', kind: 'agent', owner: 'ops' }, 't') as { ok: true; identity: { id: string } }).identity.id
    grant(jia, yi, ['read_file', 'terminal_exec'])
    grant(yi, bing, ['terminal_exec'])
    const incoming = incomingDelegationToolAllowlists(listIdentities())
    expect(incoming.get(bing)).toEqual(['terminal_exec'])
    expect(incoming.get(yi)!.sort()).toEqual(['read_file', 'terminal_exec'])
  })
})

describe('委托写入校验：结构化清单须落在受托方自身白名单内', () => {
  it('清单超出受托方白名单 → 拒绝、点名超出的工具、不落盘', () => {
    const { agentId: jia } = seed()
    const yi = (registerIdentity({ name: 'agent-b-x', kind: 'agent', owner: 'ops', toolAllowlist: ['read_file', 'kanban_*'] }, 't') as { ok: true; identity: { id: string } }).identity.id
    const r = delegate(jia, { to: yi, scope: '代为执行', toolAllowlist: ['read_file', 'terminal_exec', 'browser_navigate'] }, 't')
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.problems).toHaveLength(1)
    expect(r.problems[0]).toContain('terminal_exec')
    expect(r.problems[0]).toContain('browser_navigate')
    expect(r.problems[0]).not.toContain('read_file')
    expect(getIdentity(jia)!.delegations).toEqual([])
  })

  it('清单落在白名单内（精确名、同通配、更宽的通配覆盖）→ 通过', () => {
    const { agentId: jia } = seed()
    const yi = (registerIdentity({ name: 'agent-b-y', kind: 'agent', owner: 'ops', toolAllowlist: ['read_file', 'kanban_*', 'browser_*'] }, 't') as { ok: true; identity: { id: string } }).identity.id
    expect(delegate(jia, { to: yi, scope: 's', toolAllowlist: ['read_file', 'kanban_create', 'kanban_*', 'browser_click'] }, 't').ok).toBe(true)
  })

  it('受托方未声明白名单时不校验（执法只按委托范围）；只写自然语言范围的委托不受影响', () => {
    const { agentId: jia, targetId: yi } = seed()
    expect(delegate(jia, { to: yi, scope: 's', toolAllowlist: ['terminal_exec', 'browser_navigate'] }, 't').ok).toBe(true)
    expect(delegate(jia, { to: yi, scope: '只有文字' }, 't').ok).toBe(true)
  })

  it('精确名的「落在内」判定与执法门 toolAllowedByList 同口径（两处不许漂开）', () => {
    const allowlist = ['read_file', 'kanban_*']
    for (const pattern of ['read_file', 'kanban_create', 'kanban_*', 'terminal_exec', 'kan', 'kanban']) {
      const { agentId: jia } = seed(`k-${pattern.replace(/[^a-z]/g, 'x')}`)
      const yi = (registerIdentity({ name: `agent-b-${pattern.replace(/[^a-z]/g, 'x')}`, kind: 'agent', owner: 'ops', toolAllowlist: allowlist }, 't') as { ok: true; identity: { id: string } }).identity.id
      const r = delegate(jia, { to: yi, scope: 's', toolAllowlist: [pattern] }, 't')
      // 通配项（kanban_*）按「同前缀或更宽的通配覆盖」判定；精确名与执法门口径逐项相等
      const expected = pattern.endsWith('*') ? pattern === 'kanban_*' : toolAllowedByList(pattern, allowlist)
      expect(r.ok, `清单项 ${pattern}`).toBe(expected)
    }
  })

  it('非法 toolAllowlist 拒绝委托', () => {
    const { agentId, targetId } = seed()
    expect(delegate(agentId, { to: targetId, scope: 'x', toolAllowlist: [''] }, 't')).toMatchObject({ ok: false })
    expect(delegate(agentId, { to: targetId, scope: 'x', toolAllowlist: ['read_file'] }, 't').ok).toBe(true)
  })
})
