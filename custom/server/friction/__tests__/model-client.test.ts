// 生成端模型客户端守门（Task 3）：严格 JSON 解析、双协议请求形态、证据锚与候选结构校验。
// assessment 级失败（缺轮/重复轮/越界锚/跨轴推导/值域外/多余轮）整体抛 FrictionModelError；
// 候选级失败只降级进 rejected；网络失败面（HTTP/超时/fence/缺文本）全部抛 FrictionModelError。
import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadFrictionConfig } from '../config'
import { FrictionModelError, generateFrictionDraft, validateGenerationPayload } from '../model-client'
import type { ConversationTurn, EvalJudgeConfig, FrictionConfig } from '../types'

const evalConfig: EvalJudgeConfig = { judgeBaseUrl: 'http://eval.example.com', judgeModel: 'judge-model' }

function baseConfig(env: Record<string, string> = {}, overrides: Partial<FrictionConfig> = {}): FrictionConfig {
  return {
    ...loadFrictionConfig(
      { GRAPH_JUDGE_BASE_URL: 'http://g.example.com', GRAPH_JUDGE_MODEL: 'graph-model', ...env },
      evalConfig,
    ),
    ...overrides,
  }
}

const turn = (id: string, startMessageId: number, endMessageId: number, userText = '问'): ConversationTurn => ({
  id, sessionId: 's1', startMessageId, endMessageId, userText, assistantText: '答', tools: [], taskId: null,
})

const turns = [turn('s1:1', 1, 2, '底纹词不是氛围词'), turn('s1:3', 3, 5, '导入还是失败的')]

const validCandidate = {
  id: 'c1',
  kind: 'knowledge',
  knowledgeSubtype: 'domain',
  statement: '适用条件下使用既定术语',
  boundary: '仅适用于该产品搜索场景',
  gateEvidence: {
    E2: '换任务后仍可作为术语约束',
    E4: '仅查看代码无法直接推导该约定',
    E5: '将由机械索引完成全库去重',
    E6: '已明确限定产品搜索场景',
  },
  evidenceTurnIds: ['s1:1'],
  problemFingerprint: 'context:术语表未定义',
  target: { profile: 'worker-coder', path: null },
}

const validPayload = {
  assessments: [
    {
      turnId: 's1:1', intervention: 'correction', layer: 'context', rootCause: '术语表未定义',
      confidence: 'high', evidenceMessageIds: [1], layerReason: '术语约定只在会话上下文中显式给出',
    },
    {
      turnId: 's1:3', intervention: 'progression', layer: 'tool_capability', rootCause: '缺导入工具',
      confidence: 'medium', evidenceMessageIds: [3, 5],
    },
  ],
  candidates: [validCandidate],
}

const jsonResponse = (body: unknown) => ({ ok: true, status: 200, json: async () => body })
const errorResponse = (status: number) => ({ ok: false, status, json: async () => ({}) })

// fetchImpl 挂起直到 init.signal 被中止（模拟真实 fetch 的 abort 传播）。
function hangingFetch(): ReturnType<typeof vi.fn> {
  return vi.fn((_url: unknown, init: { signal: AbortSignal }) => new Promise((_resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(new Error('The operation was aborted')))
  }))
}

async function expectModelError(promise: Promise<unknown>, status: number, message: RegExp): Promise<void> {
  try {
    await promise
    throw new Error('expected FrictionModelError but resolved')
  } catch (err) {
    expect(err).toBeInstanceOf(FrictionModelError)
    const modelError = err as FrictionModelError
    expect(modelError.status).toBe(status)
    expect(modelError.message).toMatch(message)
  }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('OpenAI 正常路径', () => {
  it('OpenAI 严格 JSON 解析并保留两个独立轴', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({
      choices: [{ message: { content: JSON.stringify(validPayload) } }],
    }))
    const result = await generateFrictionDraft(turns, baseConfig(), { fetchImpl: fetchImpl as unknown as typeof fetch })
    expect(result.assessments[0]).toMatchObject({
      intervention: 'correction', layer: 'context', turnId: 's1:1',
    })
    expect(result.assessments[1]).toMatchObject({ intervention: 'progression', layer: 'tool_capability', turnId: 's1:3' })
    expect(result.candidates).toHaveLength(1)
    expect(result.candidates[0].gateEvidence.E2).toBe('换任务后仍可作为术语约束')
    expect(result.rejected).toEqual([])
    expect(result.model).toEqual({ baseUrl: 'http://g.example.com', model: 'graph-model' })
    expect(result.raw).toBeUndefined()

    const [url, init] = fetchImpl.mock.calls[0] as [string, { method: string; headers: Record<string, string>; body: string }]
    expect(url).toBe('http://g.example.com/chat/completions')
    expect(init.method).toBe('POST')
    const body = JSON.parse(init.body)
    expect(body.model).toBe('graph-model')
    expect(body.temperature).toBe(0)
    expect(body.max_tokens).toBe(4096)
    expect(body.messages[0].role).toBe('system')
    expect(JSON.stringify(body)).not.toContain('reasoning_content')
    expect(JSON.parse(String(fetchImpl.mock.calls[0][1].body)).messages[1].content).not.toContain('reasoning_content')
    // 用户载荷含投影轮次与每轮消息 id 区间（证据锚依据），不含密钥。
    const userContent = body.messages[1].content as string
    expect(userContent).toContain('底纹词不是氛围词')
    expect(userContent).toContain('messageRanges')
    expect(userContent).toContain('"s1:1":[1,2]')
    expect(JSON.stringify(init.headers)).not.toContain('sk-secret')
  })

  it('openai 协议带 key 时走 Authorization 头', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({
      choices: [{ message: { content: JSON.stringify(validPayload) } }],
    }))
    await generateFrictionDraft(turns, baseConfig(), {
      fetchImpl: fetchImpl as unknown as typeof fetch, apiKey: 'sk-secret',
    })
    const init = fetchImpl.mock.calls[0][1] as { headers: Record<string, string>; body: string }
    expect(init.headers.Authorization).toBe('Bearer sk-secret')
    expect(init.body).not.toContain('sk-secret')
  })

  it('生成载荷携带脱敏指令：statement/boundary 必须改写为通用陈述（终审④）', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({
      choices: [{ message: { content: JSON.stringify(validPayload) } }],
    }))
    await generateFrictionDraft(turns, baseConfig(), { fetchImpl: fetchImpl as unknown as typeof fetch })
    const init = fetchImpl.mock.calls[0][1] as { body: string }
    const body = JSON.parse(init.body) as { messages: Array<{ role: string; content: string }> }
    const userContent = body.messages[1].content
    expect(userContent).toContain('脱敏纪律')
    expect(userContent).toContain('不得复制用户原话')
    expect(userContent).toContain('可识别私人数据')
  })
})

describe('Anthropic 协议', () => {
  it('URL 为 /v1/messages，密钥只进 x-api-key 头不落请求体', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({
      content: [{ type: 'text', text: JSON.stringify(validPayload) }],
    }))
    const config = baseConfig({ GRAPH_JUDGE_PROTOCOL: 'anthropic' })
    const result = await generateFrictionDraft(turns, config, {
      fetchImpl: fetchImpl as unknown as typeof fetch, apiKey: 'sk-secret',
    })
    expect(result.assessments).toHaveLength(2)

    const [url, init] = fetchImpl.mock.calls[0] as [string, { headers: Record<string, string>; body: string }]
    expect(url).toBe('http://g.example.com/v1/messages')
    expect(init.headers['x-api-key']).toBe('sk-secret')
    expect(init.headers['anthropic-version']).toBe('2023-06-01')
    expect(init.body).not.toContain('sk-secret')
    const body = JSON.parse(init.body)
    expect(body.system).toContain('STRICT JSON')
    expect(body.messages).toHaveLength(1)
  })

  it('baseUrl 已含 /v1 时不再追加', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({
      content: [{ type: 'text', text: JSON.stringify(validPayload) }],
    }))
    await generateFrictionDraft(
      turns,
      baseConfig({ GRAPH_JUDGE_PROTOCOL: 'anthropic', GRAPH_JUDGE_BASE_URL: 'http://g.example.com/v1' }),
      { fetchImpl: fetchImpl as unknown as typeof fetch },
    )
    expect(fetchImpl.mock.calls[0][0]).toBe('http://g.example.com/v1/messages')
  })

  it('deps.protocol 覆盖 config 的 openai 缺省', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({
      content: [{ type: 'text', text: JSON.stringify(validPayload) }],
    }))
    await generateFrictionDraft(turns, baseConfig(), {
      fetchImpl: fetchImpl as unknown as typeof fetch, protocol: 'anthropic',
    })
    expect(fetchImpl.mock.calls[0][0]).toBe('http://g.example.com/v1/messages')
  })

  it('anthropic 文本块拼接：多个 text 块按序合并', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({
      content: [
        { type: 'text', text: '{"assessments":' },
        { type: 'other', text: '不应拼接' },
        { type: 'text', text: JSON.stringify(validPayload.assessments) + ',"candidates":[' + JSON.stringify(validCandidate) + ']}' },
      ],
    }))
    const result = await generateFrictionDraft(turns, baseConfig({ GRAPH_JUDGE_PROTOCOL: 'anthropic' }), {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    })
    expect(result.assessments).toHaveLength(2)
    expect(result.candidates).toHaveLength(1)
  })
})

describe('协议配置单点', () => {
  it('GRAPH_JUDGE_PROTOCOL=anthropic 进 config.generatorProtocol，缺省 openai', () => {
    expect(loadFrictionConfig({ GRAPH_JUDGE_PROTOCOL: 'anthropic' }, evalConfig).generatorProtocol).toBe('anthropic')
    expect(loadFrictionConfig({ GRAPH_JUDGE_PROTOCOL: ' Anthropic ' }, evalConfig).generatorProtocol).toBe('anthropic')
    expect(loadFrictionConfig({}, evalConfig).generatorProtocol).toBe('openai')
    expect(loadFrictionConfig({ GRAPH_JUDGE_PROTOCOL: 'openai' }, evalConfig).generatorProtocol).toBe('openai')
  })
})

describe('validateGenerationPayload：assessment 级负例整体抛错', () => {
  it('缺轮拒绝（数量不一致）', () => {
    expect(() => validateGenerationPayload({ assessments: [], candidates: [] }, turns, [])).toThrow(/每轮恰好一次/)
  })

  it('重复轮拒绝', () => {
    const payload = {
      assessments: [validPayload.assessments[0], validPayload.assessments[0]],
      candidates: [],
    }
    expect(() => validateGenerationPayload(payload, turns, [])).toThrow(/重复轮/)
  })

  it('多余轮（未知 turnId）拒绝，集合与轮集合不一致', () => {
    const payload = {
      assessments: [validPayload.assessments[0], { ...validPayload.assessments[1], turnId: 's1:99' }],
      candidates: [],
    }
    expect(() => validateGenerationPayload(payload, turns, [])).toThrow(/不一致/)
  })

  it('越界证据锚拒绝（消息 id 落在轮区间外）', () => {
    const payload = {
      assessments: [
        { ...validPayload.assessments[0], evidenceMessageIds: [9] },
        validPayload.assessments[1],
      ],
      candidates: [],
    }
    expect(() => validateGenerationPayload(payload, turns, [])).toThrow(/证据锚/)
  })

  it('跨轴推导拒绝：layer=context 缺 layerReason', () => {
    const payload = {
      assessments: [
        { ...validPayload.assessments[0], layerReason: undefined },
        validPayload.assessments[1],
      ],
      candidates: [],
    }
    expect(() => validateGenerationPayload(payload, turns, [])).toThrow(/跨轴推导/)
  })

  it('跨轴推导拒绝：layerReason 短于 8 字视同推导拼接', () => {
    const payload = {
      assessments: [
        { ...validPayload.assessments[0], layerReason: '上下文' },
        validPayload.assessments[1],
      ],
      candidates: [],
    }
    expect(() => validateGenerationPayload(payload, turns, [])).toThrow(/跨轴推导/)
  })

  it('intervention 与 layer 值域外拒绝', () => {
    const badIntervention = {
      assessments: [
        { ...validPayload.assessments[0], intervention: 'fix' },
        validPayload.assessments[1],
      ],
      candidates: [],
    }
    expect(() => validateGenerationPayload(badIntervention, turns, [])).toThrow(/intervention 值域外/)
    const badLayer = {
      assessments: [
        { ...validPayload.assessments[1], layer: 'contextx' },
        validPayload.assessments[0],
      ],
      candidates: [],
    }
    expect(() => validateGenerationPayload(badLayer, turns, [])).toThrow(/layer 值域外/)
  })

  it('assessments/candidates 缺数组结构拒绝', () => {
    expect(() => validateGenerationPayload({}, turns, [])).toThrow(/缺少 assessments 数组/)
    expect(() => validateGenerationPayload({ assessments: validPayload.assessments }, turns, [])).toThrow(/缺少 candidates 数组/)
  })
})

describe('validateGenerationPayload：候选级失败只降级进 rejected', () => {
  it('截断轮候选被降级（草案降级并记原因），assessment 保留', () => {
    const result = validateGenerationPayload(validPayload, turns, ['s1:1'])
    expect(result.assessments).toHaveLength(2)
    expect(result.candidates).toHaveLength(0)
    expect(result.rejected).toHaveLength(1)
    expect(result.rejected[0].id).toBe('c1')
    expect(result.rejected[0].reasons.join(';')).toMatch(/截断/)
  })

  it('坏候选逐条降级，好候选保留', () => {
    const badCandidate = {
      ...validCandidate,
      id: 'c2',
      statement: '',
      gateEvidence: { ...validCandidate.gateEvidence, E5: '' },
      evidenceTurnIds: ['s1:404'],
    }
    const result = validateGenerationPayload(
      { assessments: validPayload.assessments, candidates: [validCandidate, badCandidate] },
      turns,
      [],
    )
    expect(result.candidates).toHaveLength(1)
    expect(result.candidates[0].id).toBe('c1')
    expect(result.rejected).toHaveLength(1)
    expect(result.rejected[0].id).toBe('c2')
    const reasons = result.rejected[0].reasons.join(';')
    expect(reasons).toContain('E5')
    expect(reasons).toContain('statement 为空')
    expect(reasons).toContain('引用未知轮')
  })

  it('kind=knowledge 缺 knowledgeSubtype 降级', () => {
    const noSubtype = { ...validCandidate, knowledgeSubtype: undefined }
    const result = validateGenerationPayload(
      { assessments: validPayload.assessments, candidates: [noSubtype] },
      turns,
      [],
    )
    expect(result.candidates).toHaveLength(0)
    expect(result.rejected[0].reasons.join(';')).toContain('knowledgeSubtype')
  })

  it('boundary 为空的候选降级并记原因', () => {
    const result = validateGenerationPayload(
      { assessments: validPayload.assessments, candidates: [{ ...validCandidate, id: 'k-boundary', boundary: '' }] },
      turns,
      [],
    )
    expect(result.candidates).toHaveLength(0)
    expect(result.rejected).toHaveLength(1)
    expect(result.rejected[0].id).toBe('k-boundary')
    expect(result.rejected[0].reasons.join(';')).toMatch(/boundary/)
  })

  it('problemFingerprint 为空的候选降级并记原因', () => {
    const result = validateGenerationPayload(
      { assessments: validPayload.assessments, candidates: [{ ...validCandidate, id: 'k-fingerprint', problemFingerprint: '' }] },
      turns,
      [],
    )
    expect(result.candidates).toHaveLength(0)
    expect(result.rejected[0].id).toBe('k-fingerprint')
    expect(result.rejected[0].reasons.join(';')).toMatch(/problemFingerprint/)
  })

  it('kind 值域外的候选降级并记原因', () => {
    const result = validateGenerationPayload(
      { assessments: validPayload.assessments, candidates: [{ ...validCandidate, id: 'k-kind', kind: 'prompt_library' }] },
      turns,
      [],
    )
    expect(result.candidates).toHaveLength(0)
    expect(result.rejected[0].id).toBe('k-kind')
    expect(result.rejected[0].reasons.join(';')).toMatch(/kind 值域外/)
  })

  it('evidenceTurnIds 空数组的候选降级并记原因', () => {
    const result = validateGenerationPayload(
      { assessments: validPayload.assessments, candidates: [{ ...validCandidate, id: 'k-evidence', evidenceTurnIds: [] }] },
      turns,
      [],
    )
    expect(result.candidates).toHaveLength(0)
    expect(result.rejected[0].id).toBe('k-evidence')
    expect(result.rejected[0].reasons.join(';')).toMatch(/evidenceTurnIds/)
  })

  it('target 缺失或 profile/path 非 string|null 的候选降级并记原因', () => {
    const missing = validateGenerationPayload(
      { assessments: validPayload.assessments, candidates: [{ ...validCandidate, id: 'k-target-missing', target: undefined }] },
      turns,
      [],
    )
    expect(missing.candidates).toHaveLength(0)
    expect(missing.rejected[0].id).toBe('k-target-missing')
    expect(missing.rejected[0].reasons.join(';')).toMatch(/target/)
    const badProfile = validateGenerationPayload(
      {
        assessments: validPayload.assessments,
        candidates: [{ ...validCandidate, id: 'k-target-profile', target: { profile: 42, path: null } }],
      },
      turns,
      [],
    )
    expect(badProfile.candidates).toHaveLength(0)
    expect(badProfile.rejected[0].id).toBe('k-target-profile')
    expect(badProfile.rejected[0].reasons.join(';')).toMatch(/target/)
  })

  it('候选不是对象时以序号占位降级', () => {
    const result = validateGenerationPayload(
      { assessments: validPayload.assessments, candidates: ['oops'] },
      turns,
      [],
    )
    expect(result.candidates).toHaveLength(0)
    expect(result.rejected[0].id).toBe('#0')
    expect(result.rejected[0].reasons.join(';')).toContain('不是对象')
  })
})

describe('网络与解析失败面', () => {
  it('HTTP 500 抛 FrictionModelError(503)', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(errorResponse(500))
    await expectModelError(
      generateFrictionDraft(turns, baseConfig(), { fetchImpl: fetchImpl as unknown as typeof fetch }),
      503,
      /生成端 HTTP 500/,
    )
  })

  it('内部超时（timeoutMs 到点 abort）抛 FrictionModelError(504)', async () => {
    const fetchImpl = hangingFetch()
    await expectModelError(
      generateFrictionDraft(turns, baseConfig({}, { timeoutMs: 20 }), { fetchImpl: fetchImpl as unknown as typeof fetch }),
      504,
      /超时或被取消/,
    )
  })

  it('外部 deps.signal abort 联动取消并抛 504', async () => {
    const fetchImpl = hangingFetch()
    const external = new AbortController()
    const promise = generateFrictionDraft(turns, baseConfig({}, { timeoutMs: 30000 }), {
      fetchImpl: fetchImpl as unknown as typeof fetch,
      signal: external.signal,
    })
    external.abort()
    await expectModelError(promise, 504, /超时或被取消/)
  })

  it('markdown fence 不是严格 JSON，抛 502 不剥 fence', async () => {
    const fenced = '```json\n' + JSON.stringify(validPayload) + '\n```'
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ choices: [{ message: { content: fenced } }] }))
    await expectModelError(
      generateFrictionDraft(turns, baseConfig(), { fetchImpl: fetchImpl as unknown as typeof fetch }),
      502,
      /不是合法 JSON/,
    )
  })

  it('响应缺文本抛 503（content 非 string / 块缺失）', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ choices: [{ message: { content: 42 } }] }))
    await expectModelError(
      generateFrictionDraft(turns, baseConfig(), { fetchImpl: fetchImpl as unknown as typeof fetch }),
      503,
      /缺文本/,
    )
    const emptyBlocks = vi.fn().mockResolvedValue(jsonResponse({ content: [{ type: 'tool_use' }] }))
    await expectModelError(
      generateFrictionDraft(turns, baseConfig({ GRAPH_JUDGE_PROTOCOL: 'anthropic' }), {
        fetchImpl: emptyBlocks as unknown as typeof fetch,
      }),
      503,
      /缺文本/,
    )
  })

  it('网络层异常包装为 FrictionModelError(503)', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError('fetch failed'))
    await expectModelError(
      generateFrictionDraft(turns, baseConfig(), { fetchImpl: fetchImpl as unknown as typeof fetch }),
      503,
      /生成端请求失败/,
    )
  })

  it('多余 assessment 抛 FrictionModelError（走 generateFrictionDraft 全链）', async () => {
    const extraPayload = {
      assessments: [...validPayload.assessments, { ...validPayload.assessments[0], turnId: 's1:99' }],
      candidates: [],
    }
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({
      choices: [{ message: { content: JSON.stringify(extraPayload) } }],
    }))
    await expectModelError(
      generateFrictionDraft(turns, baseConfig(), { fetchImpl: fetchImpl as unknown as typeof fetch }),
      400,
      /不一致/,
    )
  })
})

describe('截断轮投影端到端（Task 1 deferred minor 收口）', () => {
  it('截断轮仍参与评估、投影可超预算，但其候选被降级记原因', async () => {
    const bigTurns = [turn('s1:1', 1, 2, '甲'.repeat(500))]
    const config = baseConfig({}, { maxInputChars: 50 })
    const payload = {
      assessments: [{
        turnId: 's1:1', intervention: 'correction', layer: 'tool_capability', rootCause: '工具失败',
        confidence: 'high', evidenceMessageIds: [1],
      }],
      candidates: [{ ...validCandidate, evidenceTurnIds: ['s1:1'] }],
    }
    const fetchImpl = vi.fn().mockImplementation((_url: unknown, init: { signal: AbortSignal }) => {
      void init
      return Promise.resolve(jsonResponse({ choices: [{ message: { content: JSON.stringify(payload) } }] }))
    })
    const result = await generateFrictionDraft(bigTurns, config, { fetchImpl: fetchImpl as unknown as typeof fetch })
    // 截断轮的 assessment 锚按消息 id 区间照常判定，不受投影截断影响。
    expect(result.assessments).toHaveLength(1)
    expect(result.candidates).toHaveLength(0)
    expect(result.rejected[0].reasons.join(';')).toMatch(/截断/)
    // 载荷仍发出截断轮（首尾证据），不假设投影总量≤预算。
    const body = JSON.parse((fetchImpl.mock.calls[0][1] as { body: string }).body)
    expect((body.messages[1].content as string)).toContain('甲')
  })
})
