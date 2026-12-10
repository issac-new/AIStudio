// @vitest-environment jsdom
// overlay/custom/client/kanban/components/__tests__/skillgov-section.test.ts
// 技能治理面板守门（规格 2026-12-09-critical-retro-batch1-stop-loss 变更 1）：生成器执行面与
// 角色映射写面收进平台路由政策后，非超管拿到的是统一信封的 403（只有 error 键）；面板要把
// 这句原因显示出来，不能回落成「失败：未知」。同时守住本域老失败体（detail 键）仍可读，
// 以及必填校验不发请求、生成成功显示落点、接口异常不炸段。
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import SkillgovSection from '../SkillgovSection.vue'

const fetchMock = vi.hoisted(() => vi.fn())
// 组件只经这一层发请求；桩掉它，不触碰 window.fetch 与登录态
vi.mock('@/custom/ide/utils/auth-fetch', () => ({ authFetch: fetchMock }))

type Handler = () => Promise<Response>
type Routes = Record<string, Handler>

const res = (status: number, body: unknown): Response => ({ status, json: async () => body }) as unknown as Response
const keyOf = (url: string, init?: RequestInit): string => `${String(init?.method ?? 'GET').toUpperCase()} ${String(url).split('?')[0]}`
const genOut = (w: VueWrapper): string => w.get('[data-testid="skillgov-generator"] .skillgov-out').text()
const rolesOut = (w: VueWrapper): string => w.get('[data-testid="skillgov-roles"] .skillgov-out').text()

// 平台路由政策的拒绝体：统一信封，只有 error 键（规格 2026-12-09-critical-retro-batch1-stop-loss 变更 1）
const FORBIDDEN: Handler = () => Promise.resolve(res(403, { ok: false, error: '需要平台超级管理员权限' }))
const READS: Routes = {
  'GET /api/skillgov/generator/status': () => Promise.resolve(res(200, {
    ok: true, generator: { available: true, path: '/opt/swarm-yuan/generate-skill.sh', usage: null },
  })),
  'GET /api/skillgov/role-mappings': () => Promise.resolve(res(200, { ok: true, mappings: [] })),
  'GET /api/skillgov/lessons': () => Promise.resolve(res(200, { ok: true, lessons: [] })),
}

function route(overrides: Routes = {}): void {
  fetchMock.mockImplementation((url: string, init?: RequestInit) => {
    const handler = { ...READS, ...overrides }[keyOf(url, init)]
    if (!handler) throw new Error(`未预期的请求：${keyOf(url, init)}`)
    return handler()
  })
}

async function openPanel(overrides: Routes = {}): Promise<VueWrapper> {
  route(overrides)
  const w = mount(SkillgovSection)
  await flushPromises()
  return w
}

async function fillGeneratorForm(w: VueWrapper): Promise<void> {
  await w.get('input[placeholder="技能名（如 myapp-dev）"]').setValue('myapp-dev')
  await w.get('input[placeholder^="项目绝对路径"]').setValue('/tmp/myapp')
}

async function click(w: VueWrapper, label: string): Promise<void> {
  const button = w.findAll('button').find((b) => b.text() === label)
  expect(button, `找不到按钮「${label}」`).toBeDefined()
  await button!.trigger('click')
  await flushPromises()
}

const callsTo = (method: string, path: string): number =>
  fetchMock.mock.calls.filter(([url, init]) => keyOf(String(url), init) === `${method} ${path}`).length

beforeEach(() => { fetchMock.mockReset() })

describe('技能治理面板', () => {
  it('生成器表单输入框带主题底色与前景色（批二变更 3：此前 UA 白底叠加主题白字，打的字不可见）', () => {
    const src = readFileSync(resolve(process.cwd(), 'custom/client/kanban/components/SkillgovSection.vue'), 'utf8')
    expect(src).toContain('background: var(--bg-input); color: var(--text-primary);')
  })

  it('挂载时三个读接口各请求一次', async () => {
    const w = await openPanel()
    expect(callsTo('GET', '/api/skillgov/generator/status')).toBe(1)
    expect(callsTo('GET', '/api/skillgov/role-mappings')).toBe(1)
    expect(callsTo('GET', '/api/skillgov/lessons')).toBe(1)
    expect(w.text()).toContain('生成器在位：/opt/swarm-yuan/generate-skill.sh')
  })

  it('读接口整段取不到时如实显示不在位，不炸段', async () => {
    const w = await openPanel({ 'GET /api/skillgov/generator/status': () => Promise.reject(new Error('网络断了')) })
    expect(w.text()).toContain('生成器不在位')
    expect(w.find('[data-testid="skillgov-section"]').exists()).toBe(true)
  })

  it('生成器执行被路由政策拒（403 只有 error 键）→ 显示拒绝原因，不回落成「失败：未知」', async () => {
    const w = await openPanel()
    route({ 'POST /api/skillgov/generator/run': FORBIDDEN })
    await fillGeneratorForm(w)
    await click(w, '生成')
    expect(callsTo('POST', '/api/skillgov/generator/run')).toBe(1)
    expect(genOut(w)).toBe('失败：需要平台超级管理员权限')
  })

  it('角色映射保存被路由政策拒 → 显示拒绝原因，不显示成「保存失败：」空尾', async () => {
    const w = await openPanel()
    route({ 'PUT /api/skillgov/role-mappings': FORBIDDEN })
    await click(w, '角色映射')
    await click(w, '保存')
    expect(callsTo('PUT', '/api/skillgov/role-mappings')).toBe(1)
    expect(rolesOut(w)).toBe('保存失败：需要平台超级管理员权限')
  })

  it('本域老失败体（detail 键）照旧显示 detail', async () => {
    const w = await openPanel()
    route({
      'POST /api/skillgov/generator/run': () => Promise.resolve(res(400, { ok: false, detail: 'projectDir 必填（绝对路径，禁根目录）' })),
    })
    await fillGeneratorForm(w)
    await click(w, '生成')
    expect(genOut(w)).toBe('失败：projectDir 必填（绝对路径，禁根目录）')
  })

  it('两代键都在时以统一信封的 error 为准（键序只在 shared/http 定一次）', async () => {
    const w = await openPanel()
    route({
      'POST /api/skillgov/generator/run': () => Promise.resolve(res(502, { ok: false, error: '生成器退出 0 但产物不在位', detail: '核对落点约定' })),
    })
    await fillGeneratorForm(w)
    await click(w, '生成')
    expect(genOut(w)).toBe('失败：生成器退出 0 但产物不在位')
  })

  it('失败体里没有任何原因键 → 回落「失败：未知」', async () => {
    const w = await openPanel()
    route({ 'POST /api/skillgov/generator/run': () => Promise.resolve(res(500, { ok: false })) })
    await fillGeneratorForm(w)
    await click(w, '生成')
    expect(genOut(w)).toBe('失败：未知')
  })

  it('name 或 projectDir 缺失 → 提示必填，不发执行请求', async () => {
    const w = await openPanel()
    await click(w, '生成')
    expect(genOut(w)).toBe('name 与 projectDir 必填')
    expect(callsTo('POST', '/api/skillgov/generator/run')).toBe(0)
  })

  it('生成成功 → 显示落点', async () => {
    const w = await openPanel()
    route({
      'POST /api/skillgov/generator/run': () => Promise.resolve(res(200, { ok: true, targetDir: '/tmp/myapp/.claude/skills/myapp-dev', output: 'done' })),
    })
    await fillGeneratorForm(w)
    await click(w, '生成')
    expect(genOut(w)).toContain('生成完成 → /tmp/myapp/.claude/skills/myapp-dev')
  })

  it('请求本身抛错 → 显示「请求失败：原因」，段仍在', async () => {
    const w = await openPanel()
    route({ 'POST /api/skillgov/generator/run': () => Promise.reject(new Error('Failed to fetch')) })
    await fillGeneratorForm(w)
    await click(w, '生成')
    expect(genOut(w)).toBe('请求失败：Failed to fetch')
    expect(w.find('[data-testid="skillgov-section"]').exists()).toBe(true)
  })
})
