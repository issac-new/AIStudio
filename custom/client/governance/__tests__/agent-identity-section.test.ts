// @vitest-environment jsdom
// 身份面板（2026-11-24 数字员工批一 Task 8）：户口五要素登记表单 / 户口缺口列 /
// 补全编辑（runtimeBindings 整体替换）/ 执法范围说明。数据面 fetch 全 mock——
// 服务端契约由 agentidentity 域测试覆盖，本层只守门渲染与请求体形状。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

const fetchMock = vi.fn()
vi.stubGlobal('fetch', fetchMock)

function jsonResponse(body: unknown): Response {
  return { ok: true, status: 200, json: async () => body } as unknown as Response
}

const FULL = {
  id: 'aid-001', name: 'full-unit', kind: 'agent', owner: 'alice',
  toolAllowlist: ['read_file'],
  capabilityBoundary: { can: ['跑回归测试'], cannot: ['改生产配置'] },
  auditRequirement: { sampling: 0.1, retentionDays: 30 },
  credentials: [], delegations: [],
}
const GAP = {
  id: 'aid-002', name: 'gap-unit', kind: 'agent', owner: 'bob',
  toolAllowlist: [], credentials: [], delegations: [],
}

const listBody = {
  ok: true,
  identities: [FULL, GAP],
  events: [],
  gaps: [
    { id: 'aid-001', name: 'full-unit', kind: 'agent', status: 'complete', gaps: [] },
    {
      id: 'aid-002', name: 'gap-unit', kind: 'agent', status: 'blocked',
      gaps: [
        { field: 'capability-boundary-can', detail: '缺能力边界（能做什么）——只写许可不写设计意图，能力与权限会被混同' },
        { field: 'permission-scope', detail: '缺权限范围——空白名单是「未声明」，不等于无限制' },
      ],
    },
  ],
}

function mockList(): void {
  fetchMock.mockImplementation(async (url: string) => {
    if (url === '/api/governance/agent-identity') return jsonResponse(listBody)
    return jsonResponse({ ok: true })
  })
}

beforeEach(() => { fetchMock.mockReset() })
afterEach(() => { vi.clearAllMocks() })

describe('AgentIdentitySection（数字员工批一 Task 8）', () => {
  it('表格有「户口缺口」列，缺口身份显示缺口说明', async () => {
    mockList()
    const { default: C } = await import('../components/AgentIdentitySection.vue')
    const w = mount(C)
    await flushPromises()

    expect(w.find('[data-testid="gov-agent-identity-table"]').text()).toContain('户口缺口')
    const gapCell = w.find('[data-testid="gov-ai-gap-gap-unit"]')
    expect(gapCell.exists()).toBe(true)
    expect(gapCell.text()).toContain('能力边界')
    expect(gapCell.text()).toContain('权限范围')
    // 齐备行不渲染缺口说明
    expect(w.find('[data-testid="gov-ai-gap-full-unit"]').exists()).toBe(false)
    w.unmount()
  })

  it('登记表单可填能力边界与审计要求，并随请求发出', async () => {
    mockList()
    const { default: C } = await import('../components/AgentIdentitySection.vue')
    const w = mount(C)
    await flushPromises()

    await w.find('[data-testid="gov-ai-reg-name"]').setValue('new-unit')
    await w.find('[data-testid="gov-ai-reg-owner"]').setValue('alice')
    await w.find('[data-testid="gov-ai-reg-allowlist"]').setValue('read_file\nrun_tests')
    await w.find('[data-testid="gov-ai-reg-can"]').setValue('跑回归测试\n出报告')
    await w.find('[data-testid="gov-ai-reg-cannot"]').setValue('改生产配置')
    await w.find('[data-testid="gov-ai-reg-sampling"]').setValue('0.2')
    await w.find('[data-testid="gov-ai-reg-retention"]').setValue('30')
    await w.find('[data-testid="gov-ai-reg-do"]').trigger('click')
    await flushPromises()

    const call = fetchMock.mock.calls.find((c) => c[0] === '/api/governance/agent-identity/register')
    expect(call).toBeTruthy()
    const body = JSON.parse(String(call![1]?.body))
    expect(body.toolAllowlist).toEqual(['read_file', 'run_tests'])
    expect(body.capabilityBoundary).toEqual({ can: ['跑回归测试', '出报告'], cannot: ['改生产配置'] })
    expect(body.auditRequirement).toEqual({ sampling: 0.2, retentionDays: 30 })
    w.unmount()
  })

  it('补全编辑把 runtimeBindings 与五要素发给 update', async () => {
    mockList()
    const { default: C } = await import('../components/AgentIdentitySection.vue')
    const w = mount(C)
    await flushPromises()

    await w.find('[data-testid="gov-ai-edit-gap-unit"]').trigger('click')
    await w.find('[data-testid="gov-ai-ed-allowlist"]').setValue('read_file')
    await w.find('[data-testid="gov-ai-ed-can"]').setValue('跑回归')
    await w.find('[data-testid="gov-ai-ed-cannot"]').setValue('改生产')
    await w.find('[data-testid="gov-ai-ed-sampling"]').setValue('0.5')
    await w.find('[data-testid="gov-ai-ed-retention"]').setValue('14')
    await w.find('[data-testid="gov-ai-ed-agents"]').setValue('worker-coder')
    await w.find('[data-testid="gov-ai-ed-do"]').trigger('click')
    await flushPromises()

    const call = fetchMock.mock.calls.find((c) => String(c[0]) === '/api/governance/agent-identity/aid-002/update')
    expect(call).toBeTruthy()
    expect(call![1]?.method).toBe('POST')
    const body = JSON.parse(String(call![1]?.body))
    // 整体替换语义：三个数组一起发（matrixAccounts、profiles 未填也要带上，否则误删另一类）
    expect(body.runtimeBindings).toEqual({ agents: ['worker-coder'], matrixAccounts: [], profiles: [] })
    expect(body.toolAllowlist).toEqual(['read_file'])
    expect(body.capabilityBoundary).toEqual({ can: ['跑回归'], cannot: ['改生产'] })
    expect(body.auditRequirement).toEqual({ sampling: 0.5, retentionDays: 14 })
    w.unmount()
  })

  // 2026-12-28，规格 2026-12-27-l063-pending-absorb-landing：运行档案绑定是身份裁决生效的开关；
  // 委托表单可提交结构化清单与到期时间（只写自然语言范围的委托不参与执法）。
  it('补全编辑把运行档案绑定随 runtimeBindings 发给 update，并预填原值', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/governance/agent-identity') {
        return jsonResponse({ ...listBody, identities: [{ ...FULL, runtimeBindings: { profiles: ['p-main'], agents: ['worker'] } }, GAP] })
      }
      return jsonResponse({ ok: true })
    })
    const { default: C } = await import('../components/AgentIdentitySection.vue')
    const w = mount(C)
    await flushPromises()

    await w.find('[data-testid="gov-ai-edit-full-unit"]').trigger('click')
    expect((w.find('[data-testid="gov-ai-ed-profiles"]').element as HTMLTextAreaElement).value).toBe('p-main')
    await w.find('[data-testid="gov-ai-ed-profiles"]').setValue('p-main\np-spare')
    await w.find('[data-testid="gov-ai-ed-do"]').trigger('click')
    await flushPromises()

    const call = fetchMock.mock.calls.find((c) => String(c[0]) === '/api/governance/agent-identity/aid-001/update')
    expect(JSON.parse(String(call![1]?.body)).runtimeBindings)
      .toEqual({ agents: ['worker'], matrixAccounts: [], profiles: ['p-main', 'p-spare'] })
    w.unmount()
  })

  it('委托表单把工具清单与到期时间随请求发出；到期按本地时间换成毫秒时间戳', async () => {
    mockList()
    const { default: C } = await import('../components/AgentIdentitySection.vue')
    const w = mount(C)
    await flushPromises()

    await w.find('[data-testid="gov-ai-dlg-from"]').setValue('aid-001')
    await w.find('[data-testid="gov-ai-dlg-to"]').setValue('aid-002')
    await w.find('[data-testid="gov-ai-dlg-scope"]').setValue('代表我跑测试')
    await w.find('[data-testid="gov-ai-dlg-tools"]').setValue('read_file\n terminal_exec ')
    await w.find('[data-testid="gov-ai-dlg-expires"]').setValue('2030-01-01T00:00')
    await w.find('[data-testid="gov-ai-dlg-do"]').trigger('click')
    await flushPromises()

    const call = fetchMock.mock.calls.find((c) => String(c[0]) === '/api/governance/agent-identity/aid-001/delegate')
    expect(call).toBeTruthy()
    expect(call![1]?.method).toBe('POST')
    expect(JSON.parse(String(call![1]?.body))).toEqual({
      to: 'aid-002', scope: '代表我跑测试', toolAllowlist: ['read_file', 'terminal_exec'], expiresAt: new Date('2030-01-01T00:00').getTime(),
    })
    w.unmount()
  })

  it('委托表单的清单与到期留空时不发这两个键（只写自然语言范围＝不参与执法）', async () => {
    mockList()
    const { default: C } = await import('../components/AgentIdentitySection.vue')
    const w = mount(C)
    await flushPromises()

    await w.find('[data-testid="gov-ai-dlg-from"]').setValue('aid-001')
    await w.find('[data-testid="gov-ai-dlg-to"]').setValue('aid-002')
    await w.find('[data-testid="gov-ai-dlg-scope"]').setValue('代表我跑测试')
    await w.find('[data-testid="gov-ai-dlg-do"]').trigger('click')
    await flushPromises()

    const call = fetchMock.mock.calls.find((c) => String(c[0]) === '/api/governance/agent-identity/aid-001/delegate')
    const body = JSON.parse(String(call![1]?.body)) as Record<string, unknown>
    expect(body).toEqual({ to: 'aid-002', scope: '代表我跑测试' })
    expect(body).not.toHaveProperty('toolAllowlist')
    expect(body).not.toHaveProperty('expiresAt')
    w.unmount()
  })

  it('委托列分别显示授出与收到的条数（约束受托方的是收到的一侧）', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/governance/agent-identity') {
        return jsonResponse({
          ...listBody,
          identities: [
            { ...FULL, delegations: [
              { id: 'did-1', to: 'aid-002', scope: '代为读取', toolAllowlist: ['read_file'], grantedAt: 1, grantedBy: 'a' },
              // 已到期与已撤销的授出不计数（与收到同口径）
              { id: 'did-2', to: 'aid-002', scope: '旧委托', grantedAt: 1, grantedBy: 'a', expiresAt: Date.now() - 1000 },
              { id: 'did-3', to: 'aid-002', scope: '撤销的委托', grantedAt: 1, grantedBy: 'a', revokedAt: Date.now() },
            ] },
            GAP,
          ],
        })
      }
      return jsonResponse({ ok: true })
    })
    const { default: C } = await import('../components/AgentIdentitySection.vue')
    const w = mount(C)
    await flushPromises()

    expect(w.find('[data-testid="gov-ai-deleg-full-unit"]').text()).toBe('1 授出 · 0 收到')
    expect(w.find('[data-testid="gov-ai-deleg-gap-unit"]').text()).toBe('0 授出 · 1 收到')
    w.unmount()
  })

  it('界面说明如实写明执法范围', async () => {
    mockList()
    const { default: C } = await import('../components/AgentIdentitySection.vue')
    const w = mount(C)
    await flushPromises()

    const boundary = w.find('[data-testid="gov-ai-boundary"]')
    expect(boundary.exists()).toBe(true)
    expect(boundary.text()).toContain('工具白名单')
    expect(boundary.text()).toContain('凭证')
    expect(boundary.text()).not.toContain('台账不是鉴权')
    // 如实：只有绑定了运行档案的身份才参与执法；约束它的是收到的委托范围
    expect(boundary.text()).toContain('绑定了运行档案的身份')
    expect(boundary.text()).toContain('收到的委托范围')
    w.unmount()
  })
})
