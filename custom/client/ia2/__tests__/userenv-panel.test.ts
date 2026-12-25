// @vitest-environment jsdom
// N01 ProfileEnvPanel 组件守门：GET 脱敏渲染、非敏感就地编辑保存、敏感草稿确认位、
// 409 键名回显、成功 toast 带备份文件名、幂等跳写提示、增删行与键名预检。
// 2026-12-25 变更一补：保存带读取到的版本号、视图过期（409 stale_revision）提示与重新加载、
// 备份列表与回滚入口、回滚的敏感值确认位。
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

vi.mock('../../ide/utils/auth-fetch', () => ({ authFetch: vi.fn() }))

import { authFetch } from '../../ide/utils/auth-fetch'
import ProfileEnvPanel from '../views/agents/ProfileEnvPanel.vue'
import { backupLabel, type EnvEntryDto } from '../utils/userenv'

const mockedFetch = vi.mocked(authFetch)

/** 造 authFetch 响应（panel 只用 ok、status 与 json()） */
function res(body: unknown, ok = true, status = 200): Response {
  return { ok, status, json: async () => body } as unknown as Response
}

const ENTRIES: EnvEntryDto[] = [
  { key: 'API_TOKEN', valueMasked: '***len=11***', valueLength: 11, sensitive: true },
  { key: 'MODEL', valueMasked: 'glm-4.7', valueLength: 7, sensitive: false },
]
/** 任意 64 位十六进制版本号（面板只负责把读到的原样带回去，不自己算） */
const REVISION = 'a'.repeat(64)
const NEXT_REVISION = 'c'.repeat(64)
const OLDER_BACKUP = '.env.bak-2026-11-04T08-00-00-000Z'
const NEWER_BACKUP = '.env.bak-2026-11-05T08-00-00-000Z'
const SAVED_BACKUP = '.env.bak-2026-11-06T08-00-00-000Z'
const GET_BODY = {
  ok: true, profile: 'default', entries: ENTRIES, revision: REVISION, backups: [NEWER_BACKUP, OLDER_BACKUP],
}
const STALE_BODY = {
  ok: false, error: '这张表已被别人改过，请重新加载后合并你的修改',
  code: 'stale_revision', currentRevision: NEXT_REVISION,
}
const SENSITIVE_BODY = {
  ok: false, error: '敏感键值变更须勾选「我确认修改敏感值」后重试', code: 'sensitive_unconfirmed', problems: ['API_TOKEN'],
}
/** 写后刷新拿到的视图：多出刚才另存的备份，版本号也变了 */
const AFTER_WRITE = {
  ...GET_BODY, revision: NEXT_REVISION, backups: [SAVED_BACKUP, NEWER_BACKUP, OLDER_BACKUP],
}

let confirmSpy: ReturnType<typeof vi.spyOn>

/** 某方法的所有调用（按发生顺序） */
const callsWith = (method: string): Array<[string, RequestInit | undefined]> =>
  mockedFetch.mock.calls.filter((call) => call[1]?.method === method)
/** 读取调用：面板发 GET 时不带 init */
const getCalls = (): Array<[string, RequestInit | undefined]> =>
  mockedFetch.mock.calls.filter((call) => call[1]?.method === undefined || call[1].method === 'GET')
const lastInit = (method: string): RequestInit | undefined => callsWith(method).at(-1)?.[1]
const lastBody = (method: string): Record<string, unknown> => JSON.parse(String(lastInit(method)?.body))
const inputValue = (w: ReturnType<typeof mount>, selector: string): string =>
  (w.find(selector).element as HTMLInputElement).value

beforeEach(() => {
  mockedFetch.mockReset()
  document.body.innerHTML = '' // 真实 toast 写 document.body，跨用例清理防串味
  // 回滚入口先过一次确认弹窗；默认点确定，取消路径由用例自己改
  confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)
})

afterEach(() => {
  confirmSpy.mockRestore()
  document.body.innerHTML = ''
})

async function mountPanel(profile = 'default') {
  mockedFetch.mockResolvedValueOnce(res(GET_BODY))
  const w = mount(ProfileEnvPanel, { props: { profile } })
  await flushPromises()
  return w
}

interface PutBody {
  entries: Array<{ key: string; value: string }>
  confirmSensitive: boolean
  expectedRevision?: string | null
}

function lastPutBody(): PutBody {
  return lastBody('PUT') as PutBody
}

describe('ProfileEnvPanel — N01 环境变量编辑面板', () => {
  it('GET 渲染：非敏感明文输入、敏感掩码＋修改入口、敏感列标注', async () => {
    const w = await mountPanel()
    expect(mockedFetch).toHaveBeenCalledWith('/api/userenv/profiles/default/env')
    expect(w.find('[data-testid="uep-mask-0"]').text()).toBe('***len=11***')
    expect(inputValue(w, '[data-testid="uep-val-1"]')).toBe('glm-4.7')
    expect(w.find('[data-testid="uep-edit-0"]').exists()).toBe(true)
    expect(w.find('[data-testid="uep-row-0"]').text()).toContain('是')
    w.unmount()
  })

  it('非敏感就地编辑保存：PUT 载荷含新值、敏感行掩码回传、confirmSensitive=false 与读取到的版本号；成功后重新拉取，toast 带备份名', async () => {
    const w = await mountPanel()
    await w.find('[data-testid="uep-val-1"]').setValue('glm-5.3')
    mockedFetch.mockResolvedValueOnce(res({
      ok: true, profile: 'default', written: true, changedKeys: ['MODEL'],
      backup: SAVED_BACKUP, restartHint: true,
      entries: ENTRIES,
    }))
    mockedFetch.mockResolvedValueOnce(res(AFTER_WRITE))
    await w.find('[data-testid="uep-save-default"]').trigger('click')
    await flushPromises()
    expect(lastInit('PUT')).toEqual({
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        entries: [
          { key: 'API_TOKEN', value: '***len=11***' }, // 未动敏感行掩码原样回传=保持现值
          { key: 'MODEL', value: 'glm-5.3' },
        ],
        confirmSensitive: false,
        expectedRevision: REVISION,
      }),
    })
    // 成功 toast 显示备份文件名与重启提示（toast 落 document.body）
    expect(document.body.textContent).toContain(SAVED_BACKUP)
    expect(document.body.textContent).toContain('重启该档案网关后生效')
    expect(w.find('[data-testid="uep-note-default"]').text()).toContain('已保存')
    // 保存成功后重新拉一次：备份清单跟上，下次保存带新的版本号
    expect(mockedFetch).toHaveBeenLastCalledWith('/api/userenv/profiles/default/env')
    expect(w.findAll('[data-testid^="uep-bak-"]')).toHaveLength(3)
    await w.find('[data-testid="uep-val-1"]').setValue('glm-5.4')
    mockedFetch.mockResolvedValueOnce(res({ ok: true, written: false, changedKeys: [], entries: ENTRIES }))
    await w.find('[data-testid="uep-save-default"]').trigger('click')
    await flushPromises()
    expect(lastPutBody().expectedRevision).toBe(NEXT_REVISION)
    w.unmount()
  })

  it('服务端不返回版本号（旧服务端）时保存不带 expectedRevision 字段，也不显示历史备份', async () => {
    mockedFetch.mockResolvedValueOnce(res({ ok: true, profile: 'default', entries: ENTRIES }))
    const w = mount(ProfileEnvPanel, { props: { profile: 'default' } })
    await flushPromises()
    expect(w.find('[data-testid="uep-backups-default"]').exists()).toBe(false)
    mockedFetch.mockResolvedValueOnce(res({ ok: true, written: false, changedKeys: [], entries: ENTRIES }))
    await w.find('[data-testid="uep-save-default"]').trigger('click')
    await flushPromises()
    expect(lastPutBody()).toEqual({
      entries: [{ key: 'API_TOKEN', value: '***len=11***' }, { key: 'MODEL', value: 'glm-4.7' }],
      confirmSensitive: false,
    })
    expect(lastPutBody()).not.toHaveProperty('expectedRevision')
    w.unmount()
  })

  it('读取失败时保存按钮不可用，点了也不发请求（空表整表保存会把线上配置清空）；刷新成功后恢复', async () => {
    mockedFetch.mockResolvedValueOnce(res({ ok: false, error: 'boom' }, false, 500))
    const w = mount(ProfileEnvPanel, { props: { profile: 'default' } })
    await flushPromises()
    const saveBtn = w.find('[data-testid="uep-save-default"]')
    expect(saveBtn.attributes('disabled')).toBeDefined()
    saveBtn.element.dispatchEvent(new Event('click'))
    await flushPromises()
    expect(callsWith('PUT')).toHaveLength(0)
    expect(w.find('[data-testid="uep-note-default"]').text()).toContain('还没有成功读取到这张表')
    mockedFetch.mockResolvedValueOnce(res(GET_BODY))
    await w.find('[data-testid="uep-refresh-default"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="uep-save-default"]').attributes('disabled')).toBeUndefined()
    w.unmount()
  })

  it('视图过期（409 stale_revision）：提示这张表已被别人改过并给「重新加载」，不重试保存；重新加载后提示消失、表格换成最新内容', async () => {
    const w = await mountPanel()
    await w.find('[data-testid="uep-val-1"]').setValue('glm-5.3')
    mockedFetch.mockResolvedValueOnce(res(STALE_BODY, false, 409))
    await w.find('[data-testid="uep-save-default"]').trigger('click')
    await flushPromises()
    const alert = w.find('[data-testid="uep-stale-default"]')
    expect(alert.exists()).toBe(true)
    expect(alert.text()).toContain('这张表已被别人改过，请重新加载后合并你的修改')
    expect(alert.attributes('role')).toBe('alert')
    expect(w.find('[data-testid="uep-reload-default"]').exists()).toBe(true)
    // 不静默覆盖：没有自动重试，也没有拿服务端的表盖掉用户手里的修改
    expect(callsWith('PUT')).toHaveLength(1)
    expect(getCalls()).toHaveLength(1)
    expect(inputValue(w, '[data-testid="uep-val-1"]')).toBe('glm-5.3')

    // 重新加载：拉最新内容，提示消失，版本号换成最新的
    const PORT: EnvEntryDto = { key: 'PORT', valueMasked: '8080', valueLength: 4, sensitive: false }
    mockedFetch.mockResolvedValueOnce(res({ ...GET_BODY, revision: NEXT_REVISION, entries: [...ENTRIES, PORT] }))
    await w.find('[data-testid="uep-reload-default"]').trigger('click')
    await flushPromises()
    expect(mockedFetch).toHaveBeenLastCalledWith('/api/userenv/profiles/default/env')
    expect(w.find('[data-testid="uep-stale-default"]').exists()).toBe(false)
    expect(inputValue(w, '[data-testid="uep-val-1"]')).toBe('glm-4.7')
    expect(w.find('[data-testid="uep-key-2"]').exists()).toBe(true)
    await w.find('[data-testid="uep-val-1"]').setValue('glm-5.3')
    mockedFetch.mockResolvedValueOnce(res({ ok: true, written: false, changedKeys: [], entries: ENTRIES }))
    await w.find('[data-testid="uep-save-default"]').trigger('click')
    await flushPromises()
    expect(lastPutBody().expectedRevision).toBe(NEXT_REVISION)
    w.unmount()
  })

  it('敏感编辑确认矩阵：有实质草稿才出现确认框；未勾选保存 confirmSensitive=false，勾选后 true', async () => {
    const w = await mountPanel()
    // 未动敏感行：无确认框
    expect(w.find('[data-testid="uep-confirmbox-default"]').exists()).toBe(false)
    // 打开草稿框（空草稿不算实质变更，确认框仍不出现）
    await w.find('[data-testid="uep-edit-0"]').trigger('click')
    expect(w.find('[data-testid="uep-draft-0"]').exists()).toBe(true)
    expect(w.find('[data-testid="uep-confirmbox-default"]').exists()).toBe(false)
    // 输入新草稿：确认框出现
    await w.find('[data-testid="uep-draft-0"]').setValue('brand-new-token')
    expect(w.find('[data-testid="uep-confirmbox-default"]').exists()).toBe(true)
    // 未勾选直接保存 → confirmSensitive=false（服务端将 409）
    mockedFetch.mockResolvedValueOnce(res({ ok: true, written: false, changedKeys: [], entries: ENTRIES }))
    await w.find('[data-testid="uep-save-default"]').trigger('click')
    await flushPromises()
    expect(lastPutBody().confirmSensitive).toBe(false)
    // 保存成功后行集重建（草稿清空）：重新进入草稿→勾选→保存
    await w.find('[data-testid="uep-edit-0"]').trigger('click')
    await w.find('[data-testid="uep-draft-0"]').setValue('brand-new-token')
    await w.find('[data-testid="uep-confirm-default"]').setValue(true)
    mockedFetch.mockResolvedValueOnce(res({ ok: true, written: true, changedKeys: ['API_TOKEN'], entries: ENTRIES }))
    mockedFetch.mockResolvedValueOnce(res(GET_BODY))
    await w.find('[data-testid="uep-save-default"]').trigger('click')
    await flushPromises()
    expect(lastPutBody()).toMatchObject({
      confirmSensitive: true,
      entries: [{ key: 'API_TOKEN', value: 'brand-new-token' }, { key: 'MODEL', value: 'glm-4.7' }],
    })
    w.unmount()
  })

  it('409 敏感未确认：回包 problems 键名回显到 note，行集不被重建（草稿保留）；不算视图过期', async () => {
    const w = await mountPanel()
    await w.find('[data-testid="uep-edit-0"]').trigger('click')
    await w.find('[data-testid="uep-draft-0"]').setValue('brand-new-token')
    // 真实状态码 409：确认面板是按错误码区分「过期」与「敏感未确认」，不是只看 409
    mockedFetch.mockResolvedValueOnce(res({
      ok: false, error: '敏感键值变更须勾选「我确认修改敏感值」后重试', problems: ['API_TOKEN'],
      written: false, entries: [],
    }, false, 409))
    await w.find('[data-testid="uep-save-default"]').trigger('click')
    await flushPromises()
    const note = w.find('[data-testid="uep-note-default"]').text()
    expect(note).toContain('API_TOKEN')
    expect(note).toContain('敏感')
    // 失败不清草稿：确认框仍在，可直接勾选重试
    expect(w.find('[data-testid="uep-draft-0"]').exists()).toBe(true)
    expect(w.find('[data-testid="uep-stale-default"]').exists()).toBe(false)
    w.unmount()
  })

  it('幂等跳写：written=false 显示无变更提示、不弹 toast', async () => {
    const w = await mountPanel()
    mockedFetch.mockResolvedValueOnce(res({ ok: true, profile: 'default', written: false, changedKeys: [], entries: ENTRIES }))
    await w.find('[data-testid="uep-save-default"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="uep-note-default"]').text()).toContain('无变更')
    expect(document.body.textContent ?? '').not.toContain('已保存')
    w.unmount()
  })

  it('添加/删除行进保存载荷；键名非法前端预检拦截不发包', async () => {
    const w = await mountPanel()
    await w.find('[data-testid="uep-add-default"]').trigger('click')
    await w.find('[data-testid="uep-key-2"]').setValue('NEW_FLAG')
    await w.find('[data-testid="uep-val-2"]').setValue('1')
    const withNew = [...ENTRIES, { key: 'NEW_FLAG', valueMasked: '1', valueLength: 1, sensitive: false }]
    mockedFetch.mockResolvedValueOnce(res({ ok: true, written: true, changedKeys: ['NEW_FLAG'], entries: withNew }))
    mockedFetch.mockResolvedValueOnce(res({ ...GET_BODY, entries: withNew }))
    await w.find('[data-testid="uep-save-default"]').trigger('click')
    await flushPromises()
    expect(lastPutBody().entries).toContainEqual({ key: 'NEW_FLAG', value: '1' })
    // 键名非法：前端预检不发包
    await w.find('[data-testid="uep-key-2"]').setValue('9BAD')
    await w.find('[data-testid="uep-save-default"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="uep-note-default"]').text()).toContain('键名非法')
    const puts = callsWith('PUT').length
    // 删除该行后保存：恢复发包（载荷不再含 9BAD）
    await w.find('[data-testid="uep-del-2"]').trigger('click')
    mockedFetch.mockResolvedValueOnce(res({ ok: true, written: true, entries: ENTRIES }))
    mockedFetch.mockResolvedValueOnce(res(GET_BODY))
    await w.find('[data-testid="uep-save-default"]').trigger('click')
    await flushPromises()
    expect(callsWith('PUT')).toHaveLength(puts + 1)
    expect(lastPutBody().entries.map((e) => e.key)).toEqual(['API_TOKEN', 'MODEL'])
    w.unmount()
  })
})

describe('ProfileEnvPanel — 备份列表与回滚（规格 2026-12-25 变更一）', () => {
  it('历史备份按服务端顺序列出（新的在前），显示可读时间与文件名', async () => {
    const w = await mountPanel()
    const listed = w.findAll('[data-testid^="uep-bak-"]')
    expect(listed).toHaveLength(2)
    expect(listed[0].text()).toContain(backupLabel(NEWER_BACKUP))
    expect(listed[0].text()).toContain(NEWER_BACKUP)
    expect(listed[1].text()).toContain(backupLabel(OLDER_BACKUP))
    expect(w.find('[data-testid="uep-rollback-0"]').exists()).toBe(true)
    expect(w.find('[data-testid="uep-rollback-2"]').exists()).toBe(false)
    w.unmount()
  })

  it('点「回滚到此备份」：确认后向 rollback 端点发 POST（备份名＋未确认位）；成功后提示并刷新备份清单', async () => {
    const w = await mountPanel()
    mockedFetch.mockResolvedValueOnce(res({
      ok: true, profile: 'default', written: true, changedKeys: ['API_TOKEN'],
      backup: SAVED_BACKUP, restartHint: true, revision: NEXT_REVISION, entries: ENTRIES,
    }))
    const ROLLBACK_SAVED = '.env.bak-2026-11-07T08-00-00-000Z'
    mockedFetch.mockResolvedValueOnce(res({ ...GET_BODY, revision: NEXT_REVISION, backups: [ROLLBACK_SAVED, NEWER_BACKUP, OLDER_BACKUP] }))
    await w.find('[data-testid="uep-rollback-1"]').trigger('click')
    await flushPromises()
    expect(confirmSpy).toHaveBeenCalledTimes(1)
    expect(callsWith('POST').map((call) => call[0])).toEqual(['/api/userenv/profiles/default/env/rollback'])
    expect(lastInit('POST')).toEqual({
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ backup: OLDER_BACKUP, confirmSensitive: false }),
    })
    expect(w.find('[data-testid="uep-note-default"]').text()).toContain('已回滚')
    expect(document.body.textContent).toContain('重启该档案网关后生效')
    expect(document.body.textContent).toContain(SAVED_BACKUP)
    // 备份清单重新拉过：回滚前另存的那份出现在最前
    expect(mockedFetch).toHaveBeenLastCalledWith('/api/userenv/profiles/default/env')
    expect(w.findAll('[data-testid^="uep-bak-"]')).toHaveLength(3)
    expect(w.find('[data-testid="uep-bak-0"]').text()).toContain(ROLLBACK_SAVED)
    w.unmount()
  })

  it('回滚会改动敏感键值：409 后出现确认框并列出键名；未勾选再提交仍不带确认位，勾选后 confirmSensitive=true，成功后确认框消失', async () => {
    const w = await mountPanel()
    expect(w.find('[data-testid="uep-rollbackbox-default"]').exists()).toBe(false)
    mockedFetch.mockResolvedValueOnce(res(SENSITIVE_BODY, false, 409))
    await w.find('[data-testid="uep-rollback-0"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="uep-rollbackbox-default"]').exists()).toBe(true)
    expect(w.find('[data-testid="uep-rollbacknote-default"]').text()).toContain('API_TOKEN')
    expect(lastBody('POST')).toEqual({ backup: NEWER_BACKUP, confirmSensitive: false })

    // 未勾选直接点「确认回滚」：服务端仍拒，请求里仍不带确认位
    mockedFetch.mockResolvedValueOnce(res(SENSITIVE_BODY, false, 409))
    await w.find('[data-testid="uep-rollbackgo-default"]').trigger('click')
    await flushPromises()
    expect(lastBody('POST')).toEqual({ backup: NEWER_BACKUP, confirmSensitive: false })
    expect(w.find('[data-testid="uep-rollbackbox-default"]').exists()).toBe(true)

    // 这一步不再弹确认框（确认框接手了敏感值的确认）
    expect(confirmSpy).toHaveBeenCalledTimes(1)
    await w.find('[data-testid="uep-rollbackcheck-default"]').setValue(true)
    mockedFetch.mockResolvedValueOnce(res({
      ok: true, profile: 'default', written: true, changedKeys: ['API_TOKEN'],
      backup: SAVED_BACKUP, restartHint: true, revision: NEXT_REVISION, entries: ENTRIES,
    }))
    mockedFetch.mockResolvedValueOnce(res(AFTER_WRITE))
    await w.find('[data-testid="uep-rollbackgo-default"]').trigger('click')
    await flushPromises()
    expect(lastBody('POST')).toEqual({ backup: NEWER_BACKUP, confirmSensitive: true })
    expect(w.find('[data-testid="uep-rollbackbox-default"]').exists()).toBe(false)
    w.unmount()
  })

  it('确认弹窗点取消：不发回滚请求；确认框点「取消」清掉待确认的回滚', async () => {
    const w = await mountPanel()
    confirmSpy.mockReturnValueOnce(false)
    await w.find('[data-testid="uep-rollback-0"]').trigger('click')
    await flushPromises()
    expect(callsWith('POST')).toHaveLength(0)

    mockedFetch.mockResolvedValueOnce(res(SENSITIVE_BODY, false, 409))
    await w.find('[data-testid="uep-rollback-0"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="uep-rollbackbox-default"]').exists()).toBe(true)
    await w.find('[data-testid="uep-rollbackcancel-default"]').trigger('click')
    expect(w.find('[data-testid="uep-rollbackbox-default"]').exists()).toBe(false)
    w.unmount()
  })

  it('回滚失败把服务端给的原因写进提示；备份与现状一致时提示未做改动、不弹成功 toast', async () => {
    const w = await mountPanel()
    mockedFetch.mockResolvedValueOnce(res({ ok: false, error: '备份不存在：.env.bak-2026-11-05T08-00-00-000Z', code: 'backup_not_found' }, false, 404))
    await w.find('[data-testid="uep-rollback-0"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="uep-note-default"]').text()).toContain('备份不存在')
    expect(w.find('[data-testid="uep-rollbackbox-default"]').exists()).toBe(false)

    mockedFetch.mockResolvedValueOnce(res({
      ok: true, profile: 'default', written: false, changedKeys: [], restartHint: false, revision: REVISION, entries: ENTRIES,
    }))
    await w.find('[data-testid="uep-rollback-0"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="uep-note-default"]').text()).toContain('与当前内容一致')
    expect(document.body.textContent ?? '').not.toContain('已回滚')
    w.unmount()
  })
})
