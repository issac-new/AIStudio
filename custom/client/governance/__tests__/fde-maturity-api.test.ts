// FDE 自评 REST 客户端契约守门（批三 Task 4 审查修复，2026-12-02）。
// 不 mock API 模块：stub globalThis.fetch，走真实 authFetch 与解析/错误映射路径。
// 响应 fixture 直接引用服务端静态事实源（FDE_DOMAINS/FDE_ITEMS/FDE_LEVELS），
// 确保客户端 DTO 与服务端 wire shape 一一对应，防止再次出现虚构 DTO。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  FDE_DOMAINS,
  FDE_ITEMS,
  FDE_LEVELS,
  FDE_SOURCE_REVISION,
} from '../../../server/harness/fde-maturity'
import {
  ApiError,
  FdeSelfAssessmentDisabledError,
  fetchFdeAssessments,
  fetchFdeMaturity,
  submitFdeAssessment,
} from '../api/fde-maturity'

const CATALOG = {
  domains: FDE_DOMAINS,
  items: FDE_ITEMS,
  levels: FDE_LEVELS,
  sourceRevision: FDE_SOURCE_REVISION,
}

function assessmentFixture(overrides: Record<string, unknown> = {}) {
  return {
    assessmentId: 'fde-wire-1',
    kind: 'fde_self_assessment',
    sourceRevision: FDE_SOURCE_REVISION,
    itemEvidence: FDE_ITEMS.map((item) => ({
      itemKey: item.key,
      refs: ['evidence:t1:e1'],
      availability: 'available',
    })),
    claimedLevel: 2,
    rationale: '依公告版 5 域 18 项逐项核对证据后申报，证据与等级对应关系见各项引用。',
    signedBy: 'person-1',
    signedAt: 1700000000000,
    source: 'human-entry',
    ...overrides,
  }
}

/** 只造 request() 用到的 Response 面（authFetch 返回原生 Response，此处不跑真实 HTTP）。 */
function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response
}

function fetchMock() {
  return vi.mocked(globalThis.fetch)
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('fetchFdeMaturity：目录 wire shape', () => {
  it('按服务端真实形状解析：domains 对象数组、item.domain=域 key、levels 带 name', async () => {
    fetchMock().mockResolvedValueOnce(jsonResponse({ ok: true, catalog: CATALOG, latest: null }))

    const read = await fetchFdeMaturity()
    expect(read.catalog).toEqual({
      domains: FDE_DOMAINS,
      items: FDE_ITEMS,
      levels: FDE_LEVELS,
      sourceRevision: FDE_SOURCE_REVISION,
    })
    expect(read.catalog.domains[0]).toEqual({ key: 'service', name: '工程服务能力' })
    expect(read.latest).toBeNull()
    expect(fetchMock()).toHaveBeenCalledTimes(1)
    expect(String(fetchMock().mock.calls[0][0])).toBe('/api/harness/fde-maturity')
  })

  it('旧双形态（domains 为字符串数组）不再兼容：抛 ApiError「目录结构非法」，不静默降级成 0 项', async () => {
    fetchMock().mockResolvedValueOnce(
      jsonResponse({
        ok: true,
        catalog: {
          domains: ['工程服务能力', '组织人才能力'],
          items: [],
          levels: [],
          sourceRevision: FDE_SOURCE_REVISION,
        },
        latest: null,
      }),
    )

    const err = await fetchFdeMaturity().catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect((err as ApiError).message).toBe('目录结构非法')
  })

  it('item.domain 不是已声明域 key：同样判形状非法', async () => {
    fetchMock().mockResolvedValueOnce(
      jsonResponse({
        ok: true,
        catalog: {
          ...CATALOG,
          items: [{ key: 'scenario_value', name: '场景识别与价值定义', domain: '工程服务能力' }],
        },
        latest: null,
      }),
    )

    const err = await fetchFdeMaturity().catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect((err as ApiError).message).toBe('目录结构非法')
  })

  it('空目录（0 域/项/级）判形状非法，不静默降级成 0 项表单', async () => {
    fetchMock().mockResolvedValueOnce(
      jsonResponse({
        ok: true,
        catalog: { domains: [], items: [], levels: [], sourceRevision: FDE_SOURCE_REVISION },
        latest: null,
      }),
    )

    const err = await fetchFdeMaturity().catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect((err as ApiError).message).toBe('目录结构非法')
  })

  it('latest 记录形状非法（itemEvidence 元素非对象）：抛 ApiError，不渲染坏记录', async () => {
    fetchMock().mockResolvedValueOnce(
      jsonResponse({
        ok: true,
        catalog: CATALOG,
        latest: { ...assessmentFixture(), itemEvidence: [null] },
      }),
    )

    const err = await fetchFdeMaturity().catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect((err as ApiError).message).toBe('自评记录结构非法')
  })

  it('历史列表不是数组：抛 ApiError，不静默回空列表', async () => {
    fetchMock().mockResolvedValueOnce(jsonResponse({ ok: true, assessments: 'nope' }))

    const err = await fetchFdeAssessments().catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect((err as ApiError).message).toBe('自评记录结构非法')
  })

  it('空历史数组是合法成功路径：返回 []，不抛错', async () => {
    fetchMock().mockResolvedValueOnce(jsonResponse({ ok: true, assessments: [] }))
    await expect(fetchFdeAssessments()).resolves.toEqual([])
  })
})

describe('功能门与 HTTP 错误映射', () => {
  it('门关 404：抛 FdeSelfAssessmentDisabledError', async () => {
    fetchMock().mockResolvedValueOnce(
      jsonResponse(
        { ok: false, code: 'fde_self_assessment_disabled', error: 'FDE 内部自评未启用' },
        404,
      ),
    )

    await expect(fetchFdeMaturity()).rejects.toBeInstanceOf(FdeSelfAssessmentDisabledError)
  })

  it('非门关 404：抛 ApiError 并透传 status/code', async () => {
    fetchMock().mockResolvedValueOnce(
      jsonResponse({ ok: false, code: 'not_found', error: '目录不存在' }, 404),
    )

    const err = await fetchFdeMaturity().catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err).toMatchObject({ status: 404, code: 'not_found', message: '目录不存在' })
    expect(err).not.toBeInstanceOf(FdeSelfAssessmentDisabledError)
  })

  it('服务端 500：抛 ApiError，不误判为门关（门只认 404+code）', async () => {
    fetchMock().mockResolvedValueOnce(
      jsonResponse({ ok: false, error: '自评账读取失败' }, 500),
    )

    const err = await fetchFdeMaturity().catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err).not.toBeInstanceOf(FdeSelfAssessmentDisabledError)
    expect(err).toMatchObject({ status: 500, message: '自评账读取失败' })
  })

  it('422 problems 解析：message 只放基础错误（不拼 problems），problems 过滤非字符串', async () => {
    fetchMock().mockResolvedValueOnce(
      jsonResponse(
        {
          ok: false,
          code: 'invalid_input',
          error: '自评输入不合法',
          problems: ['能力项 a 的证据引用无法解析', 7, 'rationale 至少需要 50 个字符'],
        },
        422,
      ),
    )

    const err = await fetchFdeMaturity().catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ApiError)
    const apiError = err as ApiError
    expect(apiError.status).toBe(422)
    expect(apiError.code).toBe('invalid_input')
    expect(apiError.message).toBe('自评输入不合法')
    expect(apiError.message).not.toContain('证据引用无法解析')
    expect(apiError.problems).toEqual([
      '能力项 a 的证据引用无法解析',
      'rationale 至少需要 50 个字符',
    ])
  })

  it('网络异常（fetch reject）：中文兜底 ApiError', async () => {
    fetchMock().mockRejectedValueOnce(new TypeError('fetch failed'))

    const err = await fetchFdeMaturity().catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect((err as ApiError).message).toBe('网络异常，请稍后重试')
    expect((err as ApiError).status).toBe(0)
  })

  it('2xx 但响应不是合法 JSON：抛 ApiError「响应不是合法 JSON」并带 status', async () => {
    fetchMock().mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError('Unexpected token <')
      },
    } as unknown as Response)

    const err = await fetchFdeMaturity().catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect((err as ApiError).message).toBe('响应不是合法 JSON')
    expect((err as ApiError).status).toBe(200)
  })
})

describe('submitFdeAssessment：载荷契约', () => {
  it('POST 载荷只含四个键，itemEvidence 18 项且每项只有 itemKey/refs（不冒报 availability）', async () => {
    fetchMock().mockResolvedValueOnce(
      jsonResponse({ ok: true, replayed: false, assessment: assessmentFixture() }, 201),
    )

    const itemEvidence = FDE_ITEMS.map((item) => ({
      itemKey: item.key,
      refs: ['task:t1'],
      availability: 'available',
    }))
    const result = await submitFdeAssessment({
      assessmentId: '  fde-wire-1  ',
      itemEvidence,
      claimedLevel: 2,
      rationale: '依公告版 5 域 18 项逐项核对证据后申报。',
    })

    const [url, init] = fetchMock().mock.calls[0] as [string, RequestInit]
    expect(String(url)).toBe('/api/harness/fde-maturity/assessments')
    expect(init.method).toBe('POST')
    const payload = JSON.parse(String(init.body)) as Record<string, unknown>
    expect(Object.keys(payload).sort()).toEqual([
      'assessmentId',
      'claimedLevel',
      'itemEvidence',
      'rationale',
    ])
    expect(payload.assessmentId).toBe('fde-wire-1')
    expect(payload.claimedLevel).toBe(2)
    expect(payload.rationale).toBe('依公告版 5 域 18 项逐项核对证据后申报。')

    const entries = payload.itemEvidence as Array<Record<string, unknown>>
    expect(entries).toHaveLength(18)
    expect(entries.map((entry) => entry.itemKey)).toEqual(FDE_ITEMS.map((item) => item.key))
    for (const entry of entries) {
      expect(Object.keys(entry).sort()).toEqual(['itemKey', 'refs'])
      expect(entry.refs).toEqual(['task:t1'])
    }

    expect(result.replayed).toBe(false)
    expect(result.assessment.assessmentId).toBe('fde-wire-1')
  })
})
