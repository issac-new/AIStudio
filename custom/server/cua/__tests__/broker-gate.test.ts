// @vitest-environment node
// 输入闸守门：人工接管下只放行观察/无害方法，其余全部 not_authorized；动作记录保留坐标。
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'cua-gate-'))
process.env.IDE_CUA_CONTROL_FILE = join(dir, 'control.json')
process.env.IDE_CUA_CONTROL_AUDIT = join(dir, 'control.jsonl')

const { guardBackend } = await import('../broker')
const { takeOver, release, OBSERVE_METHODS, SAFE_METHODS } = await import('../control')
const { recentActions, resetSceneForTests } = await import('../scene')
const { cuaModulePath } = await import('../source')
const { NODE_BACKEND_METHODS } = await import(/* @vite-ignore */ cuaModulePath('node-backend.js')) as {
  NODE_BACKEND_METHODS: readonly string[]
}

function fakeBackend(): Record<string, (params?: Record<string, unknown>) => Promise<unknown>> {
  return Object.fromEntries(NODE_BACKEND_METHODS.map(m => [m, vi.fn(async () => ({ ok: true, method: m }))]))
}

beforeEach(() => {
  writeFileSync(process.env.IDE_CUA_CONTROL_FILE!, JSON.stringify({ version: 1, sessions: {} }))
  writeFileSync(process.env.IDE_CUA_CONTROL_AUDIT!, '')
  resetSceneForTests()
})

describe('guardBackend', () => {
  it('人工接管：只放行观察/无害方法，其余全部 not_authorized', async () => {
    takeOver('s1', 'alice')
    const raw = fakeBackend()
    const guarded = guardBackend('s1', raw)
    for (const method of NODE_BACKEND_METHODS) {
      const allowed = OBSERVE_METHODS.has(method) || SAFE_METHODS.has(method)
      if (allowed) await expect(guarded[method]({})).resolves.toBeTruthy()
      else await expect(guarded[method]({})).rejects.toMatchObject({ code: 'not_authorized' })
    }
    const blocked = recentActions('s1', 50).filter(a => !a.ok && a.reason === 'human-control')
    expect(blocked.length).toBeGreaterThan(0)
  })

  it('交还后输入恢复；动作记录保留坐标', async () => {
    takeOver('s1', 'alice')
    const raw = fakeBackend()
    const guarded = guardBackend('s1', raw)
    await expect(guarded.left_click({ x: 10, y: 20 })).rejects.toMatchObject({ code: 'not_authorized' })
    release('s1', 'alice')
    await expect(guarded.left_click({ x: 10, y: 20 })).resolves.toBeTruthy()
    const last = recentActions('s1', 1)[0]
    expect(last).toMatchObject({ method: 'left_click', x: 10, y: 20, ok: true })
  })
})
