// @vitest-environment jsdom
// overlay/custom/client/projects/__tests__/project-views.test.ts
// 项目工作流客户端挂载面（规格 2026-12-25-agentteams-delta-landings 变更二）：
// ① 详情页时间线认识被拒事件——正文写人话，内部代号只在悬停提示里；
// ② 列表页与详情页点「暂停」先开确认框，原因可选，确认后随请求发出；
// ③ 取消不发请求、失败留在框内并提示、恢复不经确认框。
// 接口层整体打桩（请求体的形状由 projects-api.test.ts 锁）；naive-ui 只桩消息接口，
// 按钮与输入框用真实组件。
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises, enableAutoUnmount } from '@vue/test-utils'

const message = { success: vi.fn(), error: vi.fn() }
vi.mock('naive-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('naive-ui')>()),
  useMessage: () => message,
}))
vi.mock('vue-router', () => ({
  useRoute: () => ({ params: { id: 'p1' } }),
  useRouter: () => ({ push: vi.fn() }),
}))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ locale: { value: 'zh' } }) }))

const api = vi.hoisted(() => ({
  fetchProjects: vi.fn(),
  fetchProject: vi.fn(),
  setProjectPaused: vi.fn(),
  completeProject: vi.fn(),
  fetchProjectGraph: vi.fn(),
  fetchMermaidBrand: vi.fn(),
}))
vi.mock('../api/projects', () => ({
  ...api,
  isProjectActionError: (e: unknown) => e instanceof Error && (e as { name?: string }).name === 'ProjectActionError',
}))

import ProjectsView from '../views/ProjectsView.vue'
import ProjectDetailView from '../views/ProjectDetailView.vue'

enableAutoUnmount(afterEach)

/** 详情夹具（客户端 ProjectDetailData 形状） */
function detail(over: Record<string, unknown> = {}): Record<string, unknown> {
  return { id: 'p1', status: 'active', taskStats: { total: 0, byStatus: {} }, unfinished: [], timeline: [], ...over }
}

const summary = { id: 'p1', status: 'active', taskStats: { total: 0, byStatus: {} } }

beforeEach(() => {
  vi.clearAllMocks()
  api.fetchProject.mockResolvedValue(detail())
  api.fetchProjects.mockResolvedValue([summary])
  api.setProjectPaused.mockResolvedValue({ ...summary, status: 'paused' })
})

describe('详情页时间线：事件标签写人话', () => {
  it('被拒事件写「被拒：完成」与原因人话；成功流转写人话标签、原因与操作者；原始明细只在悬停提示里', async () => {
    api.fetchProject.mockResolvedValue(detail({
      timeline: [
        { at: 1_000, kind: 'pause', detail: 'actor=ops reason=等待外部评审' },
        { at: 2_000, kind: 'rejected', detail: 'action=complete actor=ops code=unfinished_tasks' },
      ],
    }))
    const w = mount(ProjectDetailView, { attachTo: document.body })
    await flushPromises()

    const rejectedRow = w.find('[data-testid="project-detail-timeline-0"]')
    expect(rejectedRow.text()).toContain('被拒：完成')
    expect(rejectedRow.text()).toContain('有未终结任务（操作者：ops）')
    expect(rejectedRow.text()).not.toContain('unfinished_tasks')
    expect(rejectedRow.text()).not.toContain('action=complete')
    expect(rejectedRow.attributes('title')).toBe('action=complete actor=ops code=unfinished_tasks')
    expect(rejectedRow.find('.prd__kind--rejected').exists()).toBe(true)

    const pauseRow = w.find('[data-testid="project-detail-timeline-1"]')
    expect(pauseRow.text()).toContain('暂停')
    expect(pauseRow.text()).toContain('原因：等待外部评审（操作者：ops）')
    expect(pauseRow.text()).not.toContain('actor=ops')
    expect(pauseRow.attributes('title')).toBe('actor=ops reason=等待外部评审')
    expect(pauseRow.find('.prd__kind--rejected').exists()).toBe(false)
  })

  it('没有时间线记录时显示空态', async () => {
    const w = mount(ProjectDetailView, { attachTo: document.body })
    await flushPromises()
    expect(w.find('[data-testid="project-detail-timeline"]').text()).toContain('还没有时间线记录。')
    expect(w.find('[data-testid="project-detail-timeline-0"]').exists()).toBe(false)
  })
})

describe('详情页暂停：先开确认框，原因可选', () => {
  it('点「暂停」只开框；填原因并确认后原因随请求发出、提示并刷新', async () => {
    const w = mount(ProjectDetailView, { attachTo: document.body })
    await flushPromises()
    expect(w.find('[data-testid="project-pause-reason"]').exists()).toBe(false)

    await w.find('[data-testid="project-detail-pause"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="ui-dialog-shell-title"]').text()).toBe('暂停项目')
    expect(api.setProjectPaused).not.toHaveBeenCalled()

    await w.find('[data-testid="project-pause-reason"] textarea').setValue('  等待外部评审  ')
    await flushPromises()
    // 输入框回显所填内容（受控值真的接上了）
    expect((w.find('[data-testid="project-pause-reason"] textarea').element as HTMLTextAreaElement).value)
      .toBe('  等待外部评审  ')
    await w.find('[data-testid="project-pause-confirm"]').trigger('click')
    await flushPromises()

    expect(api.setProjectPaused).toHaveBeenCalledTimes(1)
    expect(api.setProjectPaused).toHaveBeenCalledWith('p1', true, '等待外部评审')
    expect(message.success).toHaveBeenCalledWith('项目已暂停')
    expect(api.fetchProject).toHaveBeenCalledTimes(2) // 初次加载 + 暂停后刷新
    expect(w.find('[data-testid="project-pause-reason"]').exists()).toBe(false)
  })

  it('不填原因也能暂停：请求带空原因', async () => {
    const w = mount(ProjectDetailView, { attachTo: document.body })
    await flushPromises()
    await w.find('[data-testid="project-detail-pause"]').trigger('click')
    await flushPromises()
    await w.find('[data-testid="project-pause-confirm"]').trigger('click')
    await flushPromises()
    expect(api.setProjectPaused).toHaveBeenCalledWith('p1', true, '')
    expect(message.success).toHaveBeenCalledWith('项目已暂停')
  })

  it('取消不发请求；再次打开时上次填的原因已清空', async () => {
    const w = mount(ProjectDetailView, { attachTo: document.body })
    await flushPromises()
    await w.find('[data-testid="project-detail-pause"]').trigger('click')
    await flushPromises()
    await w.find('[data-testid="project-pause-reason"] textarea').setValue('上次填的原因')
    await w.find('[data-testid="project-pause-cancel"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="project-pause-reason"]').exists()).toBe(false)
    expect(api.setProjectPaused).not.toHaveBeenCalled()

    await w.find('[data-testid="project-detail-pause"]').trigger('click')
    await flushPromises()
    expect((w.find('[data-testid="project-pause-reason"] textarea').element as HTMLTextAreaElement).value).toBe('')
  })

  it('暂停被拒（如项目已完成）：提示服务端文案，框留着，不刷新', async () => {
    api.setProjectPaused.mockRejectedValue(new Error('项目已完成（终态），须显式 reopen 后才能变更（本轮未提供 reopen）'))
    const w = mount(ProjectDetailView, { attachTo: document.body })
    await flushPromises()
    await w.find('[data-testid="project-detail-pause"]').trigger('click')
    await flushPromises()
    await w.find('[data-testid="project-pause-confirm"]').trigger('click')
    await flushPromises()
    expect(message.error).toHaveBeenCalledWith('项目已完成（终态），须显式 reopen 后才能变更（本轮未提供 reopen）')
    expect(message.success).not.toHaveBeenCalled()
    expect(w.find('[data-testid="project-pause-reason"]').exists()).toBe(true)
    expect(api.fetchProject).toHaveBeenCalledTimes(1)
  })

  it('恢复不经确认框：直接发恢复请求、提示并刷新', async () => {
    api.fetchProject.mockResolvedValue(detail({ status: 'paused', pausedAt: 1_000 }))
    const w = mount(ProjectDetailView, { attachTo: document.body })
    await flushPromises()
    await w.find('[data-testid="project-detail-resume"]').trigger('click')
    await flushPromises()
    expect(api.setProjectPaused).toHaveBeenCalledWith('p1', false)
    expect(api.fetchProject).toHaveBeenCalledTimes(2)
    expect(message.success).toHaveBeenCalledWith('项目已恢复')
    expect(w.find('[data-testid="project-pause-reason"]').exists()).toBe(false)
  })
})

describe('列表页暂停：与详情页同一套确认框', () => {
  it('点行内「暂停」开框（写明是哪个项目）；确认后原因随请求发出并刷新列表', async () => {
    const w = mount(ProjectsView, { attachTo: document.body })
    await flushPromises()
    expect(w.find('[data-testid="projects-row-p1"]').exists()).toBe(true)

    await w.find('[data-testid="projects-pause-p1"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="ui-dialog-shell-title"]').text()).toBe('暂停项目')
    expect(w.find('[data-testid="project-pause-lead"]').text()).toContain('p1')
    expect(api.setProjectPaused).not.toHaveBeenCalled()

    await w.find('[data-testid="project-pause-reason"] textarea').setValue('等待外部评审')
    await w.find('[data-testid="project-pause-confirm"]').trigger('click')
    await flushPromises()
    expect(api.setProjectPaused).toHaveBeenCalledWith('p1', true, '等待外部评审')
    expect(api.fetchProjects).toHaveBeenCalledTimes(2)
  })

  it('行内「恢复」直接发恢复请求', async () => {
    api.fetchProjects.mockResolvedValue([{ ...summary, status: 'paused' }])
    const w = mount(ProjectsView, { attachTo: document.body })
    await flushPromises()
    await w.find('[data-testid="projects-resume-p1"]').trigger('click')
    await flushPromises()
    expect(api.setProjectPaused).toHaveBeenCalledWith('p1', false)
    expect(w.find('[data-testid="project-pause-reason"]').exists()).toBe(false)
  })
})
