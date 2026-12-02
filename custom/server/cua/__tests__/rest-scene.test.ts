// @vitest-environment node
// CUA 现场/接管端点守门：未开启、帧、frame=0、鉴权、接管/交还、控制态损坏。
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'cua-rest-scene-'))
process.env.IDE_CUA_POLICY_FILE = join(dir, 'policy.json')
process.env.IDE_CUA_CONTROL_FILE = join(dir, 'control.json')
process.env.IDE_CUA_CONTROL_AUDIT = join(dir, 'control.jsonl')

const sceneMock = vi.hoisted(() => ({
  captureFrame: vi.fn(async () => ({
    available: true,
    dataUrl: 'data:image/png;base64,aGVsbG8=',
    bytes: 5,
    capturedAt: 1,
    cached: false,
  })),
  recentActions: vi.fn(() => [{ at: 1, method: 'left_click', x: 10, y: 20, ok: true }]),
  readPermissions: vi.fn(async () => ({ accessibility: 'granted', screenRecording: 'granted' })),
  readDisplay: vi.fn(async () => ({ id: 1, name: 'Display 1', resolution: '100 x 100' })),
}))
vi.mock('../../cua/scene', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../cua/scene')>()
  return { ...actual, ...sceneMock }
})

const { ideNativeRoutes } = await import('../../controllers/ide/native-routes')
const { setSessionCua, setSessionBroker } = await import('../policy')

interface FakeCtx {
  method: string
  path: string
  query: Record<string, string>
  request: { body?: Record<string, unknown> }
  state: Record<string, unknown>
  status: number
  body: unknown
  set(k: string, v: string): void
}

function ctxOf(method: string, path: string, body?: Record<string, unknown>): FakeCtx {
  const url = new URL(path, 'http://x')
  return {
    method, path: url.pathname,
    query: Object.fromEntries(url.searchParams),
    request: { body },
    state: {},
    status: 200, body: undefined,
    set() { /* headers not asserted */ },
  }
}

async function call(method: string, path: string, body?: Record<string, unknown>): Promise<FakeCtx> {
  const ctx = ctxOf(method, path, body)
  await (ideNativeRoutes() as any)(ctx, async () => { /* next */ })
  return ctx
}

function resetPolicy(): void {
  writeFileSync(process.env.IDE_CUA_POLICY_FILE!, JSON.stringify({ version: 1, sessions: {}, brokers: {} }))
  writeFileSync(process.env.IDE_CUA_CONTROL_FILE!, JSON.stringify({ version: 1, sessions: {} }))
  writeFileSync(process.env.IDE_CUA_CONTROL_AUDIT!, '')
}

beforeEach(() => {
  resetPolicy()
  vi.clearAllMocks()
  sceneMock.captureFrame.mockResolvedValue({
    available: true, dataUrl: 'data:image/png;base64,aGVsbG8=', bytes: 5, capturedAt: 1, cached: false,
  })
  delete process.env.AISTUDIO_LOCAL_OPERATOR
})

afterEach(() => { delete process.env.AISTUDIO_LOCAL_OPERATOR })

describe('CUA 现场/接管端点', () => {
  it('CUA 未开启 → scene 返回 cua-disabled，不抓帧', async () => {
    const r = await call('GET', '/api/ide/cua/session/s1/scene')
    expect(r.status).toBe(200)
    expect(r.body).toMatchObject({ ok: true, available: false, reason: 'cua-disabled' })
    expect(sceneMock.captureFrame).not.toHaveBeenCalled()
  })

  it('开启后 scene 返回帧、动作、控制态与权限', async () => {
    setSessionCua('s1', true)
    setSessionBroker('s1', { socket: '/tmp/x.sock', authority: 'node-backend' })
    const r = await call('GET', '/api/ide/cua/session/s1/scene')
    expect(r.body).toMatchObject({
      ok: true, available: true,
      frame: { dataUrl: 'data:image/png;base64,aGVsbG8=', bytes: 5, capturedAt: 1 },
      control: { owner: 'agent' },
      permissions: { accessibility: 'granted', screenRecording: 'granted' },
      display: { id: 1, resolution: '100 x 100' },
    })
    expect(sceneMock.captureFrame).toHaveBeenCalledWith('s1', { socket: '/tmp/x.sock' })
  })

  it('frame=0 只读控制态，不抓帧', async () => {
    setSessionCua('s1', true)
    setSessionBroker('s1', { socket: '/tmp/x.sock', authority: 'node-backend' })
    const r = await call('GET', '/api/ide/cua/session/s1/scene?frame=0')
    expect(r.body).toMatchObject({ ok: true, available: false, reason: 'frame-not-requested' })
    expect(sceneMock.captureFrame).not.toHaveBeenCalled()
  })

  it('接管未认证 → 401，不改控制态', async () => {
    setSessionCua('s1', true)
    const r = await call('POST', '/api/ide/cua/session/s1/takeover', { reason: 'captcha' })
    expect(r.status).toBe(401)
    expect(r.body).toMatchObject({ code: 'authenticated_actor_required' })
    expect(r.body.ok).toBe(false)
  })

  it('认证后 takeover → human；release → agent', async () => {
    setSessionCua('s1', true)
    setSessionBroker('s1', { socket: '/tmp/x.sock', authority: 'node-backend' })
    process.env.AISTUDIO_LOCAL_OPERATOR = 'tester'
    const take = await call('POST', '/api/ide/cua/session/s1/takeover', { reason: 'captcha' })
    expect(take.body).toMatchObject({ ok: true, control: { owner: 'human', actor: 'tester', reason: 'captcha' } })
    const release = await call('POST', '/api/ide/cua/session/s1/release', { reason: 'done' })
    expect(release.body).toMatchObject({ ok: true, control: { owner: 'agent', actor: 'tester', reason: 'done' } })
  })

  it('控制态损坏 → takeover 409；scene 返回 unreadable 的 human 投影', async () => {
    setSessionCua('s1', true)
    setSessionBroker('s1', { socket: '/tmp/x.sock', authority: 'node-backend' })
    process.env.AISTUDIO_LOCAL_OPERATOR = 'tester'
    writeFileSync(process.env.IDE_CUA_CONTROL_FILE!, '{broken')
    const take = await call('POST', '/api/ide/cua/session/s1/takeover')
    expect(take.status).toBe(409)
    expect(take.body).toMatchObject({ code: 'control-state-unreadable' })
    expect(take.body.ok).toBe(false)
    const scene = await call('GET', '/api/ide/cua/session/s1/scene?frame=0')
    expect(scene.body).toMatchObject({ ok: true, control: { owner: 'human', unreadable: true } })
  })
})
