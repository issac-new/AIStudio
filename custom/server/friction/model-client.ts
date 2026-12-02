// 生成端模型客户端（Task 3，GRAPH 严格 JSON 起草）：一次调用 + 严格 schema 校验。
// 请求形态与 loop/graph/judge-client.ts 同源（URL 规则、协议分叉、头），但解析完全相反：
// 不剥 markdown fence、不截取花括号——非严格 JSON 一律拒绝（此处 fail-fast，fail-soft 留给上层调用方）。
// env 不在此读取：协议与身份一律来自 config.ts（配置单点纪律）。
import { identityOf } from './config'
import { projectTurnsForModel } from './turns'
import type {
  AssetCandidateDraft,
  AssetKind,
  ConversationTurn,
  FrictionConfig,
  GenerationResult,
  InterventionType,
  ModelProtocol,
  ModelTurn,
  ProblemLayer,
  RejectedCandidate,
  TurnAssessment,
} from './types'

// 生成端所有可归类失败统一抛此错误；status 面向上层降级/重试判定。
export class FrictionModelError extends Error {
  readonly status: number
  constructor(message: string, status: number) {
    super(message)
    this.name = 'FrictionModelError'
    this.status = status
  }
}

export interface GenerateFrictionDeps {
  fetchImpl?: typeof fetch
  signal?: AbortSignal
  apiKey?: string
  protocol?: ModelProtocol
}

const INTERVENTIONS: readonly InterventionType[] = ['correction', 'supplementation', 'progression', 'none', 'unclassified']
const LAYERS: readonly ProblemLayer[] = [
  'context', 'tool_capability', 'workflow', 'project_memory', 'evaluation_observability', 'constraint_recovery', 'unclassified',
]
const ASSET_KINDS: readonly AssetKind[] = ['knowledge', 'system_prompt', 'skills']
// 候选门禁证据四键（规格固定），缺一或空串即降级该候选。
const GATE_KEYS = ['E2', 'E4', 'E5', 'E6'] as const
// 跨轴推导判定阈值：layer=context 必须给显式 layerReason，长度下限锁 8 字。
const MIN_LAYER_REASON_CHARS = 8
const MAX_TOKENS = 4096

const SYSTEM_PROMPT = 'You are a structured drafting engine for conversation friction analysis. '
  + 'Return STRICT JSON only: {"assessments": [...], "candidates": [...]}. '
  + 'No markdown fences, no extra keys, no prose.'

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

function describeValue(value: unknown): string {
  if (typeof value === 'string') return value
  if (value === undefined) return 'undefined'
  const text = JSON.stringify(value)
  return text === undefined ? 'undefined' : text
}

// 只接受 JSON 文本本身：openai 取 choices[0].message.content，anthropic 拼 type==='text' 块。
// 非 string/缺失即抛错——不做任何容错提取。
export function extractText(data: unknown, protocol: ModelProtocol): string {
  const body = asRecord(data)
  if (protocol === 'anthropic') {
    const blocks = Array.isArray(body?.content) ? body.content : []
    const parts: string[] = []
    for (const block of blocks) {
      const record = asRecord(block)
      if (record && record.type === 'text' && typeof record.text === 'string') parts.push(record.text)
    }
    if (parts.length === 0) throw new FrictionModelError('生成端响应缺文本', 503)
    return parts.join('\n')
  }
  const choices = Array.isArray(body?.choices) ? body.choices : []
  const content = asRecord(asRecord(choices[0])?.message)?.content
  if (typeof content !== 'string') throw new FrictionModelError('生成端响应缺文本', 503)
  return content
}

// 严格解析：失败即 502，不剥 fence、不截第一个花括号。
export function parseStrictJson(text: string): unknown {
  try {
    return JSON.parse(text.trim())
  } catch {
    throw new FrictionModelError('生成端输出不是合法 JSON', 502)
  }
}

// 用户载荷：投影后的轮次（含每轮消息 id 区间供锚定）+ 输出 schema 说明。
// 只放轮次投影与 schema，不放原始思考链、密钥或会话正文之外的追踪数据。
function buildUserPayload(turns: ConversationTurn[], modelTurns: ModelTurn[]): string {
  const messageRanges: Record<string, [number, number]> = {}
  for (const turn of turns) messageRanges[turn.id] = [turn.startMessageId, turn.endMessageId]
  return [
    '输入：对话轮投影（JSON 对象；turns 为按序轮数组，messageRanges 给出每轮的消息 id 区间）：',
    JSON.stringify({ turns: modelTurns, messageRanges }),
    '',
    '输出 schema：一个 JSON 对象，只含 assessments 与 candidates 两个数组，不得有其他键、markdown fence 或解释文字。',
    'assessments：每个输入轮恰好一条，字段 turnId（取轮 id）、'
      + 'intervention（correction|supplementation|progression|none|unclassified）、'
      + 'layer（context|tool_capability|workflow|project_memory|evaluation_observability|constraint_recovery|unclassified）、'
      + 'rootCause（字符串）、confidence（high|medium|low）、'
      + 'evidenceMessageIds（整数数组，必须落在该轮 messageRanges 区间内）；'
      + `layer 判为 context 时必须另给 layerReason（字符串，≥${MIN_LAYER_REASON_CHARS} 字，说明该结论来自会话显式上下文而非由 intervention 推导）。`,
    'candidates：字段 id、kind（knowledge|system_prompt|skills）、statement、boundary、'
      + `gateEvidence（对象，必须含非空字符串键 ${GATE_KEYS.join('/')}）、`
      + 'evidenceTurnIds（非空字符串数组，只能引用输入轮 id，不得引用已截断的轮）、'
      + 'problemFingerprint（非空字符串，形如 "<layer>:<短语>"）、'
      + 'target（对象：profile 为字符串或 null，path 为字符串或 null，shared 可选布尔）；'
      + 'kind 为 knowledge 时必填 knowledgeSubtype（domain|decision）。没有候选时给空数组。',
    // 脱敏纪律（终审④修复，红线「会话正文不进产物」的提示词面）：statement/boundary 必须
    // 改写为通用规则陈述，不得复制用户原话或携带可识别私人数据。
    '脱敏纪律：statement 与 boundary 必须是改写后的通用规则陈述，不得复制用户原话，'
      + '不得出现真实人名、路径、凭证或任何可识别私人数据。',
  ].join('\n')
}

function validateAssessmentField(record: Record<string, unknown>, turn: ConversationTurn): TurnAssessment {
  const intervention = record.intervention
  if (typeof intervention !== 'string' || !INTERVENTIONS.includes(intervention as InterventionType)) {
    throw new FrictionModelError(`生成端 intervention 值域外：${describeValue(intervention)}（turn ${turn.id}）`, 400)
  }
  const layer = record.layer
  if (typeof layer !== 'string' || !LAYERS.includes(layer as ProblemLayer)) {
    throw new FrictionModelError(`生成端 layer 值域外：${describeValue(layer)}（turn ${turn.id}）`, 400)
  }
  if (!Array.isArray(record.evidenceMessageIds)) {
    throw new FrictionModelError(`生成端证据锚缺失或非数组（turn ${turn.id}）`, 400)
  }
  for (const id of record.evidenceMessageIds) {
    if (typeof id !== 'number' || !Number.isInteger(id) || id < turn.startMessageId || id > turn.endMessageId) {
      throw new FrictionModelError(
        `生成端证据锚越界：turn ${turn.id} 的消息 id ${describeValue(id)} 不在 [${turn.startMessageId}, ${turn.endMessageId}]`,
        400,
      )
    }
  }
  // 跨轴推导拒绝：layer=context 只接受模型显式 layerReason，禁止由 intervention 拼接推导。
  if (layer === 'context') {
    const reason = record.layerReason
    if (typeof reason !== 'string' || reason.trim().length < MIN_LAYER_REASON_CHARS) {
      throw new FrictionModelError(
        `生成端跨轴推导拒绝：turn ${turn.id} 判 layer=context 但缺少显式 layerReason（≥${MIN_LAYER_REASON_CHARS} 字）`,
        400,
      )
    }
  }
  return {
    turnId: turn.id,
    intervention: intervention as InterventionType,
    layer: layer as ProblemLayer,
    rootCause: typeof record.rootCause === 'string' ? record.rootCause : '',
    confidence: typeof record.confidence === 'string' ? record.confidence : '',
    evidenceMessageIds: (record.evidenceMessageIds as number[]).map(Number),
    ...(typeof record.layerReason === 'string' && record.layerReason !== '' ? { layerReason: record.layerReason } : {}),
  }
}

// 候选级失败不整体拒绝响应：逐条收集原因，坏候选降级进 rejected。
function validateCandidate(record: Record<string, unknown> | null, index: number, turnIds: Set<string>, truncatedIds: Set<string>): {
  candidate?: AssetCandidateDraft
  rejected: RejectedCandidate
} {
  const reasons: string[] = []
  if (!record) return { rejected: { id: `#${index}`, reasons: ['候选不是对象'] } }
  const id = typeof record.id === 'string' && record.id !== '' ? record.id : `#${index}`
  if (typeof record.id !== 'string' || record.id === '') reasons.push('候选 id 缺失或非字符串')

  const kind = record.kind
  const kindValid = typeof kind === 'string' && ASSET_KINDS.includes(kind as AssetKind)
  if (!kindValid) reasons.push(`kind 值域外：${describeValue(kind)}`)
  if (kind === 'knowledge') {
    const subtype = record.knowledgeSubtype
    if (subtype !== 'domain' && subtype !== 'decision') {
      reasons.push('knowledge 候选缺 knowledgeSubtype（domain|decision）')
    }
  }

  const gate = asRecord(record.gateEvidence)
  if (!gate) {
    reasons.push('gateEvidence 缺失或非对象')
  } else {
    const missingKeys = GATE_KEYS.filter(key => typeof gate[key] !== 'string' || (gate[key] as string).trim() === '')
    if (missingKeys.length > 0) reasons.push(`gateEvidence 缺非空键：${missingKeys.join('/')}`)
  }

  if (typeof record.statement !== 'string' || record.statement.trim() === '') reasons.push('statement 为空')
  if (typeof record.boundary !== 'string' || record.boundary.trim() === '') reasons.push('boundary 为空')

  const evidenceTurnIds = Array.isArray(record.evidenceTurnIds)
    ? record.evidenceTurnIds.filter((v): v is string => typeof v === 'string')
    : []
  if (evidenceTurnIds.length === 0) {
    reasons.push('evidenceTurnIds 为空')
  } else {
    const unknownTurns = evidenceTurnIds.filter(turnId => !turnIds.has(turnId))
    if (unknownTurns.length > 0) reasons.push(`evidenceTurnIds 引用未知轮：${unknownTurns.join(', ')}`)
    // 截断轮失去锚资格：候选引用即整条降级（Task 1 deferred minor 收口口径）。
    const hitTruncated = evidenceTurnIds.filter(turnId => truncatedIds.has(turnId))
    if (hitTruncated.length > 0) reasons.push(`候选引用截断轮：${hitTruncated.join(', ')}（截断轮不作证据锚，草案降级）`)
  }

  if (typeof record.problemFingerprint !== 'string' || record.problemFingerprint.trim() === '') {
    reasons.push('problemFingerprint 为空')
  }

  const target = asRecord(record.target)
  const profileOk = target !== null && (typeof target.profile === 'string' || target.profile === null)
  const pathOk = target !== null && (typeof target.path === 'string' || target.path === null)
  if (!target || !profileOk || !pathOk) reasons.push('target 缺失或 profile/path 非 string|null')

  if (reasons.length > 0 || !kindValid || !gate || !target) {
    return { rejected: { id, reasons: reasons.length > 0 ? reasons : ['候选结构不完整'] } }
  }
  return {
    candidate: {
      id,
      kind: kind as AssetKind,
      ...(kind === 'knowledge' ? { knowledgeSubtype: record.knowledgeSubtype as 'domain' | 'decision' } : {}),
      statement: record.statement as string,
      boundary: record.boundary as string,
      gateEvidence: Object.fromEntries(Object.entries(gate).filter(([, v]) => typeof v === 'string')) as Record<string, string>,
      evidenceTurnIds,
      problemFingerprint: record.problemFingerprint as string,
      target: {
        profile: (target.profile ?? null) as string | null,
        path: (target.path ?? null) as string | null,
        ...(typeof target.shared === 'boolean' ? { shared: target.shared } : {}),
      },
    },
    rejected: { id, reasons: [] },
  }
}

// 硬校验入口：assessment 级失败（数量/集合/枚举/锚/跨轴推导）整体抛 400 形错误；
// 候选级失败逐条降级进 rejected。对截断轮只认 turnId 是否在 truncatedIds，不假设投影总量≤预算。
export function validateGenerationPayload(
  value: unknown,
  turns: ConversationTurn[],
  truncatedIds: string[],
): Pick<GenerationResult, 'assessments' | 'candidates' | 'rejected'> {
  const payload = asRecord(value)
  if (!payload || !Array.isArray(payload.assessments)) {
    throw new FrictionModelError('生成端输出缺少 assessments 数组', 400)
  }
  if (!Array.isArray(payload.candidates)) {
    throw new FrictionModelError('生成端输出缺少 candidates 数组', 400)
  }

  // 数量守恒：每轮恰好一次（缺轮/重复轮/多余轮全拒）。
  if (payload.assessments.length !== turns.length) {
    throw new FrictionModelError(
      `生成端 assessment 数量 ${payload.assessments.length} 与轮数 ${turns.length} 不一致，需每轮恰好一次`,
      400,
    )
  }

  const turnById = new Map(turns.map(turn => [turn.id, turn]))
  const seen = new Set<string>()
  const matched: Array<{ record: Record<string, unknown>; turn: ConversationTurn }> = []
  for (const item of payload.assessments) {
    const record = asRecord(item)
    const turnId = typeof record?.turnId === 'string' ? record.turnId : ''
    if (!record || turnId === '') throw new FrictionModelError('生成端 assessment 缺少字符串 turnId', 400)
    if (seen.has(turnId)) throw new FrictionModelError(`生成端 assessment 重复轮：${turnId}`, 400)
    seen.add(turnId)
    const turn = turnById.get(turnId)
    if (turn) matched.push({ record, turn })
  }

  // turnId 集合与轮集合完全相等（缺轮/多余轮在此统一报）。
  const unknownIds = [...seen].filter(turnId => !turnById.has(turnId))
  const missingIds = turns.filter(turn => !seen.has(turn.id)).map(turn => turn.id)
  if (unknownIds.length > 0 || missingIds.length > 0) {
    throw new FrictionModelError(
      `生成端 assessment turnId 集合与轮集合不一致（缺：${missingIds.join(', ') || '无'}；未知：${unknownIds.join(', ') || '无'}）`,
      400,
    )
  }

  const assessments = matched.map(({ record, turn }) => validateAssessmentField(record, turn))

  const turnIds = new Set(turns.map(turn => turn.id))
  const truncatedSet = new Set(truncatedIds)
  const candidates: AssetCandidateDraft[] = []
  const rejected: RejectedCandidate[] = []
  for (const [index, item] of payload.candidates.entries()) {
    const { candidate, rejected: rejectedEntry } = validateCandidate(asRecord(item), index, turnIds, truncatedSet)
    if (candidate) candidates.push(candidate)
    if (rejectedEntry.reasons.length > 0) rejected.push(rejectedEntry)
  }
  return { assessments, candidates, rejected }
}

// 一次调用：投影 → 组载荷 → 按协议发请求 → 严格解析与校验。
export async function generateFrictionDraft(
  turns: ConversationTurn[],
  config: FrictionConfig,
  deps: GenerateFrictionDeps = {},
): Promise<GenerationResult> {
  const protocol: ModelProtocol = deps.protocol ?? config.generatorProtocol
  const projection = projectTurnsForModel(turns, config.maxInputChars)
  const userPayload = buildUserPayload(turns, projection.turns)

  const baseUrl = config.generator.baseUrl
  const url = protocol === 'anthropic'
    ? (baseUrl.endsWith('/v1') ? `${baseUrl}/messages` : `${baseUrl}/v1/messages`)
    : `${baseUrl}/chat/completions`

  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  const body = protocol === 'anthropic'
    ? {
        model: config.generator.model,
        temperature: 0,
        max_tokens: MAX_TOKENS,
        system: SYSTEM_PROMPT,
        messages: [{ role: 'user', content: userPayload }],
      }
    : {
        model: config.generator.model,
        temperature: 0,
        max_tokens: MAX_TOKENS,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: userPayload },
        ],
      }
  if (protocol === 'anthropic') {
    // 密钥只进头不进请求体；无 key 时省头（与 judge-client 口径一致）。
    if (deps.apiKey) headers['x-api-key'] = deps.apiKey
    headers['anthropic-version'] = '2023-06-01'
  } else if (deps.apiKey) {
    headers.Authorization = `Bearer ${deps.apiKey}`
  }

  // 超时与外部取消联动：内部 timer 与 deps.signal 共用同一 AbortController，finally 移除监听。
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(new Error('friction model timeout')), config.timeoutMs)
  const onAbort = () => controller.abort(deps.signal?.reason)
  if (deps.signal) {
    if (deps.signal.aborted) onAbort()
    else deps.signal.addEventListener('abort', onAbort, { once: true })
  }
  try {
    const response = await (deps.fetchImpl ?? fetch)(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    })
    if (!response.ok) throw new FrictionModelError(`生成端 HTTP ${response.status}`, 503)
    const data: unknown = await response.json()
    const validated = validateGenerationPayload(
      parseStrictJson(extractText(data, protocol)),
      turns,
      projection.truncatedIds,
    )
    // model 只留纯身份（identityOf 剥掉可选 apiKey）：密钥只进请求头，不进任何返回值/存档面。
    return { ...validated, model: identityOf(config.generator), raw: undefined }
  } catch (err) {
    if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
      throw new FrictionModelError('生成端超时或被取消', 504)
    }
    if (err instanceof FrictionModelError) throw err
    const message = err instanceof Error ? err.message : String(err)
    throw new FrictionModelError(`生成端请求失败：${message.slice(0, 200)}`, 503)
  } finally {
    clearTimeout(timer)
    deps.signal?.removeEventListener('abort', onAbort)
  }
}
