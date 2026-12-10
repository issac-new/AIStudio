// @vitest-environment jsdom
// overlay/custom/client/shared/__tests__/http.test.ts
// 失败原因读法的守门（规格 2026-12-09-critical-retro-batch1-stop-loss 变更 1）：平台路由政策把
// 四个高风险域的写面收成限超管后，拒绝体是统一信封（只有 error 键），而本域老失败体写 detail。
// 「先读哪个键」只在 shared/http 定一次——这里锁键序、非 JSON 体的回落、无原因时只留状态码。
import { describe, it, expect } from 'vitest'
import { describeFailure, failureReason, failureReasonOf } from '../http'

type FakeResponse = { ok: boolean; status: number; text: () => Promise<string>; json: () => Promise<unknown> }

function res(status: number, body: string): FakeResponse {
  return { ok: status < 400, status, text: async () => body, json: async () => JSON.parse(body) }
}

describe('failureReasonOf：从已解析的失败体里取原因', () => {
  it('统一信封的 error（平台路由政策的 403）', () => {
    expect(failureReasonOf({ ok: false, error: '需要平台超级管理员权限' })).toBe('需要平台超级管理员权限')
  })

  it('本域老失败体的 detail', () => {
    expect(failureReasonOf({ ok: false, detail: 'projectDir 必填（绝对路径，禁根目录）' })).toBe('projectDir 必填（绝对路径，禁根目录）')
  })

  it('上游部分端点的 message', () => {
    expect(failureReasonOf({ message: 'Bad Request' })).toBe('Bad Request')
  })

  it('两代键都在时以 error 为准（键序只定一次）', () => {
    expect(failureReasonOf({ ok: false, error: '统一信封的话', detail: '本域的话' })).toBe('统一信封的话')
  })

  it('靠前的键是空白时顺延到下一个键；全是空白回空串', () => {
    expect(failureReasonOf({ error: '  ', detail: '本域的话' })).toBe('本域的话')
    expect(failureReasonOf({ error: '', detail: ' ' })).toBe('')
  })

  it('非字符串的值不认；非对象回空串', () => {
    expect(failureReasonOf({ error: 42, detail: null })).toBe('')
    expect(failureReasonOf(null)).toBe('')
    expect(failureReasonOf('需要平台超级管理员权限')).toBe('')
    expect(failureReasonOf(['x'])).toBe('')
    expect(failureReasonOf(undefined)).toBe('')
  })
})

describe('failureReason：从响应里读原因', () => {
  it('JSON 体按 failureReasonOf 取', async () => {
    expect(await failureReason(res(403, '{"ok":false,"error":"需要平台超级管理员权限"}') as unknown as Response)).toBe('需要平台超级管理员权限')
  })

  it('JSON 体里没有原因键时回空串，不把整段 JSON 丢给界面', async () => {
    expect(await failureReason(res(500, '{"ok":false,"reason":"x","configured":false}') as unknown as Response)).toBe('')
  })

  it('非 JSON 体（代理的错误页等）取原文', async () => {
    expect(await failureReason(res(502, '  <html>502 Bad Gateway</html> ') as unknown as Response)).toBe('<html>502 Bad Gateway</html>')
  })

  it('空体回空串；读体抛错也回空串', async () => {
    expect(await failureReason(res(503, '') as unknown as Response)).toBe('')
    const broken = { ok: false, status: 503, text: async () => { throw new Error('body already used') } } as unknown as Response
    expect(await failureReason(broken)).toBe('')
  })
})

describe('describeFailure：写请求失败时给界面的一句话', () => {
  it('有原因时带上原因', async () => {
    const r = res(403, '{"ok":false,"error":"需要平台超级管理员权限"}') as unknown as Response
    expect(await describeFailure('resolve', r)).toBe('resolve → 403（需要平台超级管理员权限）')
  })

  it('没有原因时只有动作与状态码（调用方按「→ 503」识别台账未配置，这句不得变）', async () => {
    expect(await describeFailure('resolve', res(503, '') as unknown as Response)).toBe('resolve → 503')
    expect(await describeFailure('PUT /api/hermes/orgloop/key-ledger', res(500, '') as unknown as Response)).toBe('PUT /api/hermes/orgloop/key-ledger → 500')
  })

  it('原因超过 160 字截到 160 字', async () => {
    const long = '甲'.repeat(400)
    const out = await describeFailure('waive', res(400, `{"detail":"${long}"}`) as unknown as Response)
    expect(out).toBe(`waive → 400（${'甲'.repeat(160)}）`)
  })
})
