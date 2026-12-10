// @vitest-environment jsdom
// overlay/custom/client/ia2/__tests__/write-failure-reason.test.ts
// 治理中心四个写请求的失败消息守门（规格 2026-12-09-critical-retro-batch1-stop-loss 变更 1）：
// 闸修复流转、密钥台账整表替换、清障裁定与豁免自 2026-12-09 起限平台超管；普通角色点这些按钮时
// 路由政策回 403，封装要把服务端的原因带进抛出的消息，不能只有「→ 403」。同时锁住无原因时的
// 消息与改动前逐字相同（待办面板按「→ 503」识别台账未配置并停轮询）。
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { putKeyLedger, transitionGateRepair } from '../api/gov'
import { resolveClearance, waiveClearance } from '../api/gatekeeper'

const fetchMock = vi.hoisted(() => vi.fn())
vi.mock('../../ide/utils/auth-fetch', () => ({ authFetch: fetchMock }))

const FORBIDDEN = JSON.stringify({ ok: false, error: '需要平台超级管理员权限' })

function res(status: number, body: string): Response {
  return { ok: status < 400, status, text: async () => body, json: async () => JSON.parse(body) } as unknown as Response
}

async function messageOf(p: Promise<unknown>): Promise<string> {
  try { await p } catch (e) { return (e as Error).message }
  throw new Error('预期请求失败，却成功了')
}

beforeEach(() => { fetchMock.mockReset() })

describe('治理中心写请求被平台路由政策拒', () => {
  it('闸修复流转 → 403：消息带原因', async () => {
    fetchMock.mockResolvedValue(res(403, FORBIDDEN))
    expect(await messageOf(transitionGateRepair('GR-7', 'pass', '界面操作 pass'))).toBe('transition GR-7→pass → 403（需要平台超级管理员权限）')
  })

  it('密钥台账整表替换 → 403：消息带原因', async () => {
    fetchMock.mockResolvedValue(res(403, FORBIDDEN))
    expect(await messageOf(putKeyLedger([]))).toBe('PUT /api/hermes/orgloop/key-ledger → 403（需要平台超级管理员权限）')
  })

  it('清障裁定与豁免 → 403：消息带原因', async () => {
    fetchMock.mockResolvedValue(res(403, FORBIDDEN))
    expect(await messageOf(resolveClearance('main', 'PR-3'))).toBe('resolve → 403（需要平台超级管理员权限）')
    expect(await messageOf(waiveClearance('main', '用户裁定豁免'))).toBe('waive → 403（需要平台超级管理员权限）')
  })
})

describe('没有可读原因时消息与改动前逐字相同', () => {
  it('台账未配置的 503 空体：只有动作与状态码', async () => {
    fetchMock.mockResolvedValue(res(503, ''))
    expect(await messageOf(resolveClearance('main', 'PR-3'))).toBe('resolve → 503')
    expect(await messageOf(waiveClearance('main', '理由'))).toBe('waive → 503')
  })

  it('密钥台账 400：本域老失败体的 detail 照旧带出', async () => {
    fetchMock.mockResolvedValue(res(400, JSON.stringify({ ok: false, detail: '第 2 行缺少 name' })))
    expect(await messageOf(putKeyLedger([{ name: '', owner: '' }]))).toBe('PUT /api/hermes/orgloop/key-ledger → 400（第 2 行缺少 name）')
  })
})

describe('成功时照常返回响应体', () => {
  it('四个封装的成功路径', async () => {
    fetchMock.mockResolvedValue(res(200, JSON.stringify({ id: 'GR-7', state: 'pass' })))
    expect(await transitionGateRepair('GR-7', 'pass', 'n')).toMatchObject({ id: 'GR-7', state: 'pass' })
    fetchMock.mockResolvedValue(res(200, JSON.stringify({ entries: [] })))
    expect(await putKeyLedger([])).toEqual({ entries: [] })
    fetchMock.mockResolvedValue(res(200, JSON.stringify({ rows: [] })))
    expect(await resolveClearance('main', 'PR-3')).toEqual({ rows: [] })
    expect(await waiveClearance('main', '理由')).toEqual({ rows: [] })
  })
})
