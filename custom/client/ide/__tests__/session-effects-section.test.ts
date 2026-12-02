// @vitest-environment jsdom
// 效果折叠段守门：展开拉取、git/进程/线索渲染、无工作区与错误态。
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const report = {
  ok: true, available: true, sessionId: 's1', workspace: '/lab/ws', generatedAt: 1,
  sources: [
    { id: 'git', available: true }, { id: 'process', available: true },
    { id: 'network', available: true }, { id: 'files', available: true },
  ],
  git: { available: true, branch: 'main', changes: [{ status: 'M', path: 'src/a.ts' }], diffStat: null },
  processes: [{ pid: 1, ppid: 0, cpuPct: 1, memPct: 2, command: 'node /lab/ws/server.js' }],
  endpoints: [{ pid: 1, proto: 'TCP', local: '127.0.0.1:3000', remote: '1.2.3.4:443', state: 'ESTABLISHED' }],
  openFiles: [],
  clues: [{ kind: 'outside-write', severity: 'high', summary: '工作区外写入', evidence: '/lab/other/x' }],
  notes: ['采样口径'],
}
const api = vi.hoisted(() => ({ fetchSessionEffects: vi.fn(async () => report) }))
vi.mock('../api/effects', () => api)
vi.mock('vue-i18n', () => ({ useI18n: () => ({ locale: { value: 'zh' } }) }))

import SessionEffectsSection from '../components/SessionEffectsSection.vue'

beforeEach(() => {
  vi.clearAllMocks()
  api.fetchSessionEffects.mockResolvedValue(report)
})

describe('SessionEffectsSection', () => {
  it('默认折叠；展开后拉取并渲染 git/进程/端点/线索', async () => {
    const w = mount(SessionEffectsSection, { props: { sessionId: 's1', workspace: '/lab/ws' } })
    expect(w.find('[data-testid="effects-git"]').exists()).toBe(false)
    await w.find('[data-testid="session-effects-toggle"]').trigger('click')
    await flushPromises()
    expect(api.fetchSessionEffects).toHaveBeenCalledWith('s1', { workspace: '/lab/ws', profile: undefined })
    expect(w.find('[data-testid="effects-git-change"]').text()).toContain('src/a.ts')
    expect(w.find('[data-testid="effects-process"]').text()).toContain('node')
    expect(w.find('[data-testid="effects-endpoint"]').text()).toContain('TCP')
    expect(w.find('[data-testid="effects-clue"]').text()).toContain('工作区外写入')
    expect(w.find('[data-testid="effects-source-git"]').attributes('data-available')).toBe('true')
  })

  it('无 workspace → 提示且不拉取', async () => {
    const w = mount(SessionEffectsSection, { props: { sessionId: 's1', workspace: '' } })
    await w.find('[data-testid="session-effects-toggle"]').trigger('click')
    await flushPromises()
    expect(api.fetchSessionEffects).not.toHaveBeenCalled()
    expect(w.find('[data-testid="effects-no-workspace"]').exists()).toBe(true)
  })

  it('拉取失败 → 错误态', async () => {
    api.fetchSessionEffects.mockRejectedValueOnce(new Error('boom'))
    const w = mount(SessionEffectsSection, { props: { sessionId: 's1', workspace: '/lab/ws' } })
    await w.find('[data-testid="session-effects-toggle"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="effects-error"]').text()).toContain('boom')
  })
})
