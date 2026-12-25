// overlay/custom/client/projects/__tests__/projects-api.test.ts
// 项目工作流客户端纯断言面：api 层（URL 拼接/参数序列化/422 problems 透传/
// 409 文案透传，mock authFetch）+ utils 纯函数（状态徽标 class 映射、按钮
// 禁用矩阵、byStatus 分布行与占比、timeline 倒序、被拒事件的展示文案）。
// 暂停原因随请求体发出（规格 2026-12-25-agentteams-delta-landings 变更二）也在此锁契约。
// 视图挂载面在 project-views.test.ts（列表/详情的暂停确认框与时间线渲染）。
import { describe, it, expect, vi, beforeEach } from 'vitest'

const authFetchMock = vi.fn()
vi.mock('../../shared/http', () => ({ authFetch: (...args: unknown[]) => authFetchMock(...args) }))

const { fetchProjects, fetchProject, setProjectPaused, completeProject, isProjectActionError, fetchProjectGraph, fetchMermaidBrand } = await import('../api/projects')
const {
  statusBadgeClass, statusLabel, actionAvailability,
  distributionRows, distributionSegments, timelineDescending,
  parseRejectedDetail, timelineEventView,
  TOPOLOGY_PANEL_INITIAL, topologyPanelNext, topologyNeedsLoad,
} = await import('../utils')

/** Response 形状桩（api 层只消费 ok/status/json/text） */
function res(status: number, body?: unknown, raw?: string): {
  ok: boolean; status: number; json: () => Promise<unknown>; text: () => Promise<string>
} {
  const text = raw ?? (body === undefined ? '' : JSON.stringify(body))
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => (body ?? {}),
    text: async () => text,
  }
}

beforeEach(() => { authFetchMock.mockReset() })

describe('api：列表与详情（GET）', () => {
  it('fetchProjects 命中列表端点并透传数组', async () => {
    const projects = [{ id: 'p1', status: 'active', taskStats: { total: 3, byStatus: { todo: 3 } } }]
    authFetchMock.mockResolvedValue(res(200, { ok: true, projects }))
    const out = await fetchProjects()
    expect(out).toEqual(projects)
    expect(authFetchMock).toHaveBeenCalledTimes(1)
    expect(authFetchMock.mock.calls[0][0]).toBe('/api/projectworkflow/projects')
  })

  it('fetchProjects 缺席字段回落空数组（fail-soft）；ok:false 抛错', async () => {
    authFetchMock.mockResolvedValue(res(200, { ok: true }))
    await expect(fetchProjects()).resolves.toEqual([])
    authFetchMock.mockResolvedValue(res(200, { ok: false }))
    await expect(fetchProjects()).rejects.toThrow('项目列表获取失败')
  })

  it('fetchProject 拼详情 URL 且 id 走 encodeURIComponent；服务端的扁平字段与 unfinishedTasks 统一成视图形状', async () => {
    // 桩照服务端 controller 的真实响应写（扁平字段，没有 project 包装层）——此前桩按客户端想象的形状写，
    // 两端对不上三个星期测试都是绿的（2026-12-25 订正）
    authFetchMock.mockResolvedValue(res(200, {
      ok: true, id: 'p 1', status: 'paused', pausedAt: 5, taskStats: { total: 1, byStatus: { todo: 1 } },
      unfinishedTasks: ['docs/t1 [todo] 补文档'], timeline: [{ at: 5, kind: 'pause', detail: 'actor=ops' }],
    }))
    await expect(fetchProject('p 1')).resolves.toEqual({
      id: 'p 1', status: 'paused', pausedAt: 5, taskStats: { total: 1, byStatus: { todo: 1 } },
      unfinished: [{ board: 'docs', id: 't1', status: 'todo', title: '补文档' }],
      timeline: [{ at: 5, kind: 'pause', detail: 'actor=ops' }],
    })
    expect(authFetchMock.mock.calls[0][0]).toBe('/api/projectworkflow/projects/p%201')
  })

  it('fetchProject 缺 id、status 或任务统计即契约违约抛错；缺 unfinishedTasks 回落空数组', async () => {
    authFetchMock.mockResolvedValue(res(200, { ok: true, status: 'active' }))
    await expect(fetchProject('p1')).rejects.toThrow('项目详情获取失败')
    authFetchMock.mockResolvedValue(res(200, { ok: true, id: 'p1', status: 'active', taskStats: { total: 0, byStatus: {} } }))
    await expect(fetchProject('p1')).resolves.toMatchObject({ unfinished: [], timeline: [] })
  })

  it('非 2xx 非 JSON 响应按 json() 包装形态抛「路径 → 状态：正文」', async () => {
    authFetchMock.mockResolvedValue(res(502, undefined, 'bad gateway'))
    await expect(fetchProjects()).rejects.toThrow('/api/projectworkflow/projects → 502：bad gateway')
  })
})

describe('api：暂停/恢复（POST pause|resume）', () => {
  it('paused=true/false 分别命中 pause/resume 端点并返回服务端回执（id、status、pausedAt）', async () => {
    authFetchMock.mockResolvedValueOnce(res(200, { ok: true, id: 'p1', status: 'paused', pausedAt: 9 }))
    authFetchMock.mockResolvedValueOnce(res(200, { ok: true, id: 'p1', status: 'active' }))
    await expect(setProjectPaused('p1', true)).resolves.toEqual({ id: 'p1', status: 'paused', pausedAt: 9 })
    expect(authFetchMock.mock.calls[0][0]).toBe('/api/projectworkflow/projects/p1/pause')
    expect(authFetchMock.mock.calls[0][1]).toEqual({ method: 'POST' })
    await expect(setProjectPaused('p1', false)).resolves.toEqual({ id: 'p1', status: 'active' })
    expect(authFetchMock.mock.calls[1][0]).toBe('/api/projectworkflow/projects/p1/resume')
  })

  it('恢复已完成项目 → 409 ProjectActionError 透传服务端 error 文案', async () => {
    authFetchMock.mockResolvedValue(res(409, { ok: false, error: '项目已完成，不能恢复' }))
    await expect(setProjectPaused('p1', false)).rejects.toMatchObject({
      name: 'ProjectActionError', status: 409, message: '项目已完成，不能恢复', problems: [],
    })
  })

  it('响应缺项目状态抛错（契约违约不猜形状）', async () => {
    authFetchMock.mockResolvedValue(res(200, { ok: true }))
    await expect(setProjectPaused('p1', true)).rejects.toThrow('pause 响应缺少项目状态')
    authFetchMock.mockResolvedValue(res(200, { id: 'p1', status: 'paused' }))
    await expect(setProjectPaused('p1', true)).rejects.toThrow('pause 响应缺少项目状态')
  })
})

describe('api：暂停原因随请求体发出（规格 2026-12-25-agentteams-delta-landings 变更二）', () => {
  const ack = { ok: true, id: 'p1', status: 'paused' }

  it('暂停带原因 → POST 请求体 { reason }，原因去首尾空白', async () => {
    authFetchMock.mockResolvedValue(res(200, ack))
    await setProjectPaused('p 1', true, '  等待外部评审  ')
    const call = authFetchMock.mock.calls[0]
    expect(call[0]).toBe('/api/projectworkflow/projects/p%201/pause')
    expect(call[1]).toEqual({ method: 'POST', body: JSON.stringify({ reason: '等待外部评审' }) })
  })

  it('不填原因或只填空白 → 不带请求体（与此前完全相同）', async () => {
    authFetchMock.mockResolvedValue(res(200, ack))
    await setProjectPaused('p1', true)
    expect(authFetchMock.mock.calls[0][1]).toEqual({ method: 'POST' })
    await setProjectPaused('p1', true, '   ')
    expect(authFetchMock.mock.calls[1][1]).toEqual({ method: 'POST' })
  })

  it('恢复即使传了原因也不带请求体', async () => {
    authFetchMock.mockResolvedValue(res(200, ack))
    await setProjectPaused('p1', false, '不该随恢复发出')
    expect(authFetchMock.mock.calls[0][0]).toBe('/api/projectworkflow/projects/p1/resume')
    expect(authFetchMock.mock.calls[0][1]).toEqual({ method: 'POST' })
  })
})

describe('api：完成（POST complete + override 序列化）', () => {
  it('无豁免不带 query', async () => {
    authFetchMock.mockResolvedValue(res(200, { ok: true }))
    await expect(completeProject('p1')).resolves.toBeUndefined()
    expect(authFetchMock.mock.calls[0][0]).toBe('/api/projectworkflow/projects/p1/complete')
  })

  it('豁免理由序列化 override=true&reason=<encoded>（含特殊字符）', async () => {
    authFetchMock.mockResolvedValue(res(200, { ok: true }))
    await completeProject('p 1', '遗留收口 & 记录')
    expect(authFetchMock.mock.calls[0][0]).toBe(
      '/api/projectworkflow/projects/p%201/complete?override=true&reason=%E9%81%97%E7%95%99%E6%94%B6%E5%8F%A3%20%26%20%E8%AE%B0%E5%BD%95',
    )
  })

  it('空白理由不发起豁免（不带 query）', async () => {
    authFetchMock.mockResolvedValue(res(200, { ok: true }))
    await completeProject('p1', '   ')
    expect(authFetchMock.mock.calls[0][0]).toBe('/api/projectworkflow/projects/p1/complete')
  })

  it('422 未终结任务 → ProjectActionError.problems：服务端的「看板/卡号 [状态] 标题」字符串解析成表格对象', async () => {
    // 桩照服务端 controller 的真实写法：`${t.board}/${t.id} [${t.status}] ${t.title}`
    authFetchMock.mockResolvedValue(res(422, { ok: false, error: '存在未终结任务', problems: [
      'docs/t1 [todo] 补文档', 'dev/t2 [review]', '认不出的行',
    ] }))
    const problems = [
      { id: 't1', status: 'todo', title: '补文档', board: 'docs' },
      { id: 't2', status: 'review', title: '', board: 'dev' },
      { id: '认不出的行', status: '', title: '', board: '' },
    ]
    let caught: unknown
    try { await completeProject('p1') } catch (e) { caught = e }
    expect(isProjectActionError(caught)).toBe(true)
    const err = caught as { status: number; message: string; problems: unknown[] }
    expect(err.status).toBe(422)
    expect(err.message).toBe('存在未终结任务')
    expect(err.problems).toEqual(problems)
  })

  it('非 JSON 错误体不炸：原文进 message、problems 空', async () => {
    authFetchMock.mockResolvedValue(res(500, undefined, 'boom'))
    await expect(completeProject('p1')).rejects.toMatchObject({
      name: 'ProjectActionError', status: 500, problems: [],
    })
  })
})

describe('utils：状态徽标 class 映射', () => {
  it('三态各得各 class；文案 zh/en', () => {
    expect(statusBadgeClass('active')).toBe('prj-badge--active')
    expect(statusBadgeClass('paused')).toBe('prj-badge--paused')
    expect(statusBadgeClass('completed')).toBe('prj-badge--completed')
    expect(statusLabel('active', 'zh')).toBe('进行中')
    expect(statusLabel('paused', 'en')).toBe('Paused')
    expect(statusLabel('completed', 'zh')).toBe('已完成')
  })
})

describe('utils：操作按钮禁用矩阵', () => {
  it('pause 仅 active；resume 仅 paused；complete 非 completed', () => {
    expect(actionAvailability('active')).toEqual({ pause: true, resume: false, complete: true })
    expect(actionAvailability('paused')).toEqual({ pause: false, resume: true, complete: true })
    expect(actionAvailability('completed')).toEqual({ pause: false, resume: false, complete: false })
  })
})

describe('utils：byStatus 分布', () => {
  it('计数降序、同数按状态字典序（确定序）', () => {
    expect(distributionRows({ todo: 2, review: 5, doing: 2, blocked: 9 }))
      .toEqual([
        { status: 'blocked', count: 9 },
        { status: 'review', count: 5 },
        { status: 'doing', count: 2 },
        { status: 'todo', count: 2 },
      ])
  })

  it('share=count/total；total=0 全 0 不猜分布', () => {
    expect(distributionSegments({ total: 4, byStatus: { todo: 1, done: 3 } })).toEqual([
      { status: 'done', count: 3, share: 0.75 },
      { status: 'todo', count: 1, share: 0.25 },
    ])
    expect(distributionSegments({ total: 0, byStatus: { todo: 0 } }))
      .toEqual([{ status: 'todo', count: 0, share: 0 }])
  })
})

describe('utils：timeline 倒序', () => {
  it('at 降序、同刻稳定保序、不变异入参', () => {
    const a = { at: 3, kind: 'paused' }
    const b = { at: 5, kind: 'resumed' }
    const c = { at: 3, kind: 'note', detail: 'x' }
    const input = [a, b, c]
    expect(timelineDescending(input)).toEqual([b, a, c])
    expect(input).toEqual([a, b, c])
  })
})

describe('utils：时间线被拒事件说人话（正文不显示内部代号）', () => {
  it('标签写「被拒：<动作>」，原因码翻成人话并带操作者', () => {
    expect(timelineEventView(
      { at: 1, kind: 'rejected', detail: 'action=complete actor=ops code=unfinished_tasks' }, 'zh',
    )).toEqual({
      label: '被拒：完成',
      text: '有未终结任务（操作者：ops）',
      rawDetail: 'action=complete actor=ops code=unfinished_tasks',
    })
    expect(timelineEventView(
      { at: 1, kind: 'rejected', detail: 'action=resume actor=ops code=completed_terminal' }, 'zh',
    ).text).toBe('项目已完成（操作者：ops）')
    expect(timelineEventView(
      { at: 1, kind: 'rejected', detail: 'action=pause actor=ops code=completed_terminal' }, 'zh',
    ).label).toBe('被拒：暂停')
    expect(timelineEventView(
      { at: 1, kind: 'rejected', detail: 'action=complete actor=ops code=override_reason_required' }, 'zh',
    ).text).toBe('缺少绕过理由（操作者：ops）')
  })

  it('英文界面同一套文案', () => {
    expect(timelineEventView(
      { at: 1, kind: 'rejected', detail: 'action=resume actor=ops code=completed_terminal' }, 'en',
    )).toEqual({
      label: 'Rejected: Resume',
      text: 'The project is already completed (by ops)',
      rawDetail: 'action=resume actor=ops code=completed_terminal',
    })
  })

  it('动作或原因码不认识 → 通用文案兜底，原码只留在悬停提示里；没有 detail 也不炸', () => {
    expect(timelineEventView(
      { at: 1, kind: 'rejected', detail: 'action=archive actor=ops code=brand_new_code' }, 'zh',
    )).toEqual({
      label: '被拒的操作',
      text: '原因未收录（操作者：ops）',
      rawDetail: 'action=archive actor=ops code=brand_new_code',
    })
    expect(timelineEventView({ at: 1, kind: 'rejected' }, 'zh'))
      .toEqual({ label: '被拒的操作', text: '原因未收录' })
    expect(timelineEventView({ at: 1, kind: 'rejected' }, 'en').text).toBe('Unrecognised reason')
  })

  it('成功流转：标签写人话，明细拆成原因与操作者，原始明细留给悬停提示', () => {
    expect(timelineEventView({ at: 1, kind: 'pause', detail: 'actor=ops reason=等待外部评审' }, 'zh'))
      .toEqual({ label: '暂停', text: '原因：等待外部评审（操作者：ops）', rawDetail: 'actor=ops reason=等待外部评审' })
    expect(timelineEventView({ at: 1, kind: 'resume', detail: 'actor=ops' }, 'en'))
      .toEqual({ label: 'Resume', text: ' (by ops)', rawDetail: 'actor=ops' })
    expect(timelineEventView({ at: 1, kind: 'complete_override', detail: 'actor=ops reason=评审已通过' }, 'zh').label).toBe('强制完成')
    // 原因里带空格与等号也读完整
    expect(timelineEventView({ at: 1, kind: 'pause', detail: 'actor=张 三 reason=等 A=1 再说' }, 'zh').text).toBe('原因：等 A=1 再说（操作者：张 三）')
    expect(timelineEventView({ at: 1, kind: 'complete' }, 'zh')).toEqual({ label: '完成', text: '' })
  })

  it('认不出的事件种类或读不出键值对的明细原样显示', () => {
    expect(timelineEventView({ at: 1, kind: 'custom_event', detail: '随便写的说明' }, 'zh'))
      .toEqual({ label: 'custom_event', text: '随便写的说明', rawDetail: '随便写的说明' })
    expect(timelineEventView({ at: 1, kind: 'pause', detail: '手工导入的历史记录' }, 'en'))
      .toEqual({ label: 'Pause', text: '手工导入的历史记录', rawDetail: '手工导入的历史记录' })
  })

  it('parseRejectedDetail：操作者带空格也读得全；读不出回 null', () => {
    expect(parseRejectedDetail('action=pause actor=张 三 code=completed_terminal'))
      .toEqual({ action: 'pause', actor: '张 三', code: 'completed_terminal' })
    expect(parseRejectedDetail('')).toBeNull()
    expect(parseRejectedDetail('   ')).toBeNull()
    expect(parseRejectedDetail('与被拒事件无关的文字')).toBeNull()
  })
})

describe('api：项目拓扑（GET graph JSON / mermaid 源）', () => {
  const graph = {
    projectId: 'p1', projectStatus: 'active',
    nodes: [{ id: 't1', title: 'A', status: 'todo', board: 'default' }],
    edges: [], next: ['t1'], interrupts: [],
  }

  it('默认 JSON：命中 graph 端点并透传四元投影', async () => {
    authFetchMock.mockResolvedValue(res(200, { ok: true, graph }))
    await expect(fetchProjectGraph('p1')).resolves.toEqual(graph)
    expect(authFetchMock.mock.calls[0][0]).toBe('/api/projectworkflow/projects/p1/graph')
  })

  it("format='mermaid' → 带 query 且 res.text() 直取（非 JSON 端点不走 json 包装）", async () => {
    authFetchMock.mockResolvedValue(res(200, undefined, 'graph TD\n  T0["A"]'))
    await expect(fetchProjectGraph('p1', 'mermaid')).resolves.toBe('graph TD\n  T0["A"]')
    expect(authFetchMock.mock.calls[0][0]).toBe('/api/projectworkflow/projects/p1/graph?format=mermaid')
  })

  it('非 2xx / ok:false / 缺 graph 均抛错（fail-soft 只留给字段，不留给契约）', async () => {
    authFetchMock.mockResolvedValue(res(500, undefined, 'boom'))
    await expect(fetchProjectGraph('p1')).rejects.toThrow('项目拓扑获取失败')
    authFetchMock.mockResolvedValue(res(200, { ok: false }))
    await expect(fetchProjectGraph('p1')).rejects.toThrow('项目拓扑获取失败')
    authFetchMock.mockResolvedValue(res(200, { ok: true }))
    await expect(fetchProjectGraph('p1')).rejects.toThrow('项目拓扑获取失败')
  })
})

describe('api：mermaid 品牌渲染（POST mermaid-brand）', () => {
  it('请求体 {source, title?} POST 到品牌端点，响应原样透传（ok:false 不抛）', async () => {
    authFetchMock.mockResolvedValue(res(200, { ok: true, html: '<!doctype html>…', kind: 'flowchart' }))
    await expect(fetchMermaidBrand('graph TD', '项目任务拓扑')).resolves.toEqual({
      ok: true, html: '<!doctype html>…', kind: 'flowchart',
    })
    const call = authFetchMock.mock.calls[0]
    expect(call[0]).toBe('/api/hermes/diagram/mermaid-brand')
    expect(call[1]).toMatchObject({ method: 'POST', body: JSON.stringify({ source: 'graph TD', title: '项目任务拓扑' }) })

    // 服务端提取失败=HTTP 200 + ok:false（契约在 body 不在状态码），透传给视图回退。
    authFetchMock.mockResolvedValue(res(200, { ok: false, reason: 'unsupported_kind' }))
    await expect(fetchMermaidBrand('graph TD')).resolves.toMatchObject({ ok: false, reason: 'unsupported_kind' })
    expect(authFetchMock.mock.calls[1][1]).toMatchObject({ body: JSON.stringify({ source: 'graph TD' }) })
  })

  it('非 2xx（如 invalid_source 400）抛错', async () => {
    authFetchMock.mockResolvedValue(res(400, { ok: false, error: 'source 必填' }))
    await expect(fetchMermaidBrand('')).rejects.toThrow('mermaid 品牌渲染请求失败')
  })
})

describe('utils：拓扑折叠区状态机', () => {
  it('toggle 只翻 open 不丢已加载内容；再展开不重拉（needsLoad 仅 idle+open）', () => {
    let s = topologyPanelNext(TOPOLOGY_PANEL_INITIAL, { type: 'toggle' })
    expect(s).toEqual({ open: true, status: 'idle' })
    expect(topologyNeedsLoad(s)).toBe(true)

    s = topologyPanelNext(s, { type: 'load-start', source: 'graph TD' })
    expect(s).toEqual({ open: true, status: 'loading', source: 'graph TD' })
    expect(topologyNeedsLoad(s)).toBe(false)

    s = topologyPanelNext(s, { type: 'load-ok', html: '<html></html>' })
    expect(s).toEqual({ open: true, status: 'ok', source: 'graph TD', html: '<html></html>' })

    s = topologyPanelNext(s, { type: 'toggle' })
    expect(s).toMatchObject({ open: false, status: 'ok', html: '<html></html>' })
    expect(topologyNeedsLoad(s)).toBe(false)

    s = topologyPanelNext(s, { type: 'toggle' })
    expect(s).toMatchObject({ open: true, status: 'ok', html: '<html></html>' })
    expect(topologyNeedsLoad(s)).toBe(false) // 已加载：不重拉
  })

  it('fallback 保源文本（内容不丢）清 html；error 记 note', () => {
    let s = topologyPanelNext({ open: true, status: 'loading', source: 'graph TD', html: 'stale' }, { type: 'load-fallback', source: 'graph TD', note: '不支持' })
    expect(s).toEqual({ open: true, status: 'fallback', source: 'graph TD', html: undefined, note: '不支持' })
    s = topologyPanelNext(s, { type: 'load-error', note: '网络失败' })
    expect(s).toMatchObject({ status: 'error', note: '网络失败' })
    expect(s.html).toBeUndefined()
  })
})
