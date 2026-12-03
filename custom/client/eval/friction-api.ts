// custom/client/eval/friction-api.ts
// 会话摩擦（friction）客户端 API 面（/api/harness/friction/*，Task 8；候选发现 GET /discover 为 L034 实施批新增）。
// DTO 为服务端契约的客户端镜像（custom/server/friction/types.ts + discovery.ts + controller.ts 响应
// 形状）——刻意不跨包 import server 类型（eval/api.ts 同款镜像纪律；契约漂移由
// e2e/走查承接）。请求走 @/api/client 的 request（带鉴权与 baseUrl 解析，eval api
// 同款）；POST /analyses 成功码是 201（仓库创建类 POST 惯例），request 按 !res.ok
// 判失败，天然按 2xx 处理，不硬编码 200。
// 错误透传：request 抛错时已把失败体的 status/code 附在 Error 上（vendor client.ts
// Object.assign 处）；analysisId 不在其中，本模块统一再抛 FrictionApiError，把错误
// 对象上已有的结构化字段原样透传给面板（422 review_rejected 展示 analysisId 用）。
import { request } from '@/api/client'

// —— 领域枚举镜像（custom/server/friction/types.ts） ——
export type FrictionSessionSourceDto = 'studio' | 'profile'
export type FrictionInterventionTypeDto = 'correction' | 'supplementation' | 'progression' | 'none' | 'unclassified'
export type FrictionProblemLayerDto = 'context' | 'tool_capability' | 'workflow' | 'project_memory' | 'evaluation_observability' | 'constraint_recovery' | 'unclassified'
export type FrictionAssetKindDto = 'knowledge' | 'system_prompt' | 'skills'
export type FrictionReviewStatusDto = 'draft' | 'approved' | 'review_rejected' | 'review_unknown'
export type FrictionAnalysisStatusDto = 'running' | 'completed' | 'review_rejected' | 'failed'

export interface FrictionModelIdentityDto {
  baseUrl: string
  model: string
}

export interface FrictionSessionRowDto {
  sessionId: string
  title?: string
  profile?: string
  messageCount?: number
  lastActiveAt?: number
  /** 本轮不取首条预览：恒 null 不猜（服务端契约）。 */
  firstUserPreview?: null
}

// —— GET /sessions 响应（controller：ok(ctx,{available,total,rows}) / unavailable(ctx,note)） ——
/** 会话列表可带模型披露（generator/reviewer 身份，授权前可见）；缺席时面板显示配置提示。 */
export interface FrictionModelDisclosureDto {
  generator?: FrictionModelIdentityDto
  reviewer?: FrictionModelIdentityDto
}

export interface FrictionSessionsOkDto {
  ok?: boolean
  available: true
  total?: number
  rows: FrictionSessionRowDto[]
  modelDisclosure?: FrictionModelDisclosureDto
}

/** 读模型降级：源缺席不是错误（200 + available:false + note，fail-soft 不猜数）。 */
export interface FrictionSessionsUnavailableDto {
  ok?: boolean
  available: false
  note?: string
}

export type FrictionSessionsResponseDto = FrictionSessionsOkDto | FrictionSessionsUnavailableDto

// —— GET /discover 响应（controller：ok(ctx, DiscoverOk) / unavailable(ctx, note)） ——
// 摩擦候选发现（人触发、零模型、零写盘）：服务端 custom/server/friction/discovery.ts 的客户端镜像。
// 候选不带会话正文，只有 id/标题/分数/信号计数/人话理由；分数只用于置顶。
export interface FrictionDiscoverySignalsDto {
  turnCount: number
  toolCalls: number
  toolFailures: number
  maxFailureStreak: number
  retryTurns: number
  heavyTurns: number
  highFailureRate: boolean
}

export interface FrictionDiscoveryCandidateDto {
  sessionId: string
  title?: string
  score: number
  signals: FrictionDiscoverySignalsDto
  reasons: string[]
}

export interface FrictionDiscoverOkDto {
  ok?: boolean
  available: true
  days: number
  total: number
  scanned: number
  skipped: number
  truncated: boolean
  candidates: FrictionDiscoveryCandidateDto[]
  boundary: string
}

export interface FrictionDiscoverUnavailableDto {
  ok?: boolean
  available: false
  note?: string
}

export type FrictionDiscoverResponseDto = FrictionDiscoverOkDto | FrictionDiscoverUnavailableDto

// —— POST /analyses 响应（controller：created(ctx,{...record})，即 {ok:true, ...AnalysisRecord}） ——
export interface FrictionCanonicalBindingDto {
  runtimePath: string
  canonicalPath: string
  patchRef: string
  baseDigest: string | null
}

export interface FrictionCanonicalPatchDto {
  version: 1
  operation: 'append'
  canonicalPath: string
  marker: string
  block: string
  baseDigest: string | null
}

export interface FrictionAnalysisOutputDto {
  kind: FrictionAssetKindDto
  /** knowledge 面=去重判定档（fresh/duplicate/review/migrate）或评审档；提案面=proposal 输出档 */
  action: string
  created: boolean
  /** knowledge fresh=新写文件路径；duplicate/migrate/review=已有条目路径或 id；提案=proposalId */
  pathOrProposalId?: string
  reasons: string[]
  bindings?: FrictionCanonicalBindingDto[]
  patch?: FrictionCanonicalPatchDto[]
  skillDraft?: string
}

export interface FrictionAnalysisFindingsDto {
  assessmentCount: number
  candidateCount: number
  promotedCount: number
  approvedCount: number
  reviewRejectedCount: number
  reviewUnknownCount: number
  draftCount: number
}

export interface FrictionAnalysisRecordDto {
  analysisId: string
  status: FrictionAnalysisStatusDto
  createdAt: number
  finishedAt?: number
  actorId: string
  source: FrictionSessionSourceDto
  profile: string | null
  sessionCount: number
  turnCount: number
  stats: { duplicateEvents: number; noiseRows: number; crossSessionRows: number }
  interventionCounts: Record<FrictionInterventionTypeDto, number>
  layerCounts: Record<FrictionProblemLayerDto, number>
  findings: FrictionAnalysisFindingsDto
  outputs: FrictionAnalysisOutputDto[]
  generator: FrictionModelIdentityDto
  reviewer: FrictionModelIdentityDto
  rejectedCount: number
  reviewStatus: FrictionReviewStatusDto
}

// GET /analyses/:id 响应
export interface FrictionAnalysisRecordResponseDto {
  ok?: boolean
  record: FrictionAnalysisRecordDto
}

// —— 请求入参 ——
export interface FrictionAnalyzeInputDto {
  source: FrictionSessionSourceDto
  profile: string | null
  /** 面板侧简形；线上格式 {sessions:[{sessionId,revision?}]} 由本模块翻译（controller 白名单，额外键 400）。 */
  sessionIds: string[]
  confirmModelUse: boolean
}

/** transport 抛错时面板可读的结构化字段（status/code 由 request 附带；analysisId 当有）。 */
export type FrictionApiError = Error & { status?: number; code?: string; analysisId?: string }

function toFrictionError(e: unknown): FrictionApiError {
  const src = (e ?? {}) as Error & { status?: number; code?: string; analysisId?: string }
  const out = new Error(src.message || String(e)) as FrictionApiError
  out.status = typeof src.status === 'number' ? src.status : undefined
  out.code = typeof src.code === 'string' ? src.code : undefined
  out.analysisId = typeof src.analysisId === 'string' ? src.analysisId : undefined
  return out
}

async function reqFriction<T>(path: string, init?: RequestInit): Promise<T> {
  try {
    const body = await request<{ ok?: boolean; error?: string; code?: string; analysisId?: string; problems?: string[] } & T>(path, {
      credentials: 'same-origin',
      ...init,
    })
    // 防御：端点契约失败一律非 2xx；若出现 2xx + ok:false 如实抛错，不冒充成功数据。
    if (body.ok === false) {
      throw Object.assign(new Error(body.error ?? 'friction request failed'), {
        status: undefined,
        code: body.code,
        analysisId: body.analysisId,
        problems: body.problems,
      })
    }
    return body as T
  } catch (e) {
    throw toFrictionError(e)
  }
}

export const frictionApi = {
  listSessions: (params: { source?: FrictionSessionSourceDto; profile?: string } = {}): Promise<FrictionSessionsResponseDto> => {
    const qs = new URLSearchParams()
    qs.set('source', params.source ?? 'studio')
    if (params.profile) qs.set('profile', params.profile)
    return reqFriction<FrictionSessionsResponseDto>(`/api/harness/friction/sessions?${qs.toString()}`)
  },

  // 只读 GET；days 缺省由服务端取 7 天，非法值服务端回缺省不 400
  discover: (params: { source?: FrictionSessionSourceDto; profile?: string; days?: number } = {}): Promise<FrictionDiscoverResponseDto> => {
    const qs = new URLSearchParams()
    qs.set('source', params.source ?? 'studio')
    if (params.profile) qs.set('profile', params.profile)
    if (typeof params.days === 'number') qs.set('days', String(params.days))
    return reqFriction<FrictionDiscoverResponseDto>(`/api/harness/friction/discover?${qs.toString()}`)
  },

  analyze: (input: FrictionAnalyzeInputDto): Promise<FrictionAnalysisRecordDto> =>
    reqFriction<FrictionAnalysisRecordDto>('/api/harness/friction/analyses', {
      method: 'POST',
      body: JSON.stringify({
        source: input.source,
        profile: input.profile,
        // 线格式 sessions:[{sessionId, revision?}]（controller ALLOWED_BODY_KEYS 白名单，
        // 出现 sessionIds 等额外键会 400 client_config_forbidden）
        sessions: input.sessionIds.map(id => ({ sessionId: id })),
        confirmModelUse: input.confirmModelUse,
      }),
    }),

  getAnalysis: (id: string): Promise<FrictionAnalysisRecordResponseDto> =>
    reqFriction<FrictionAnalysisRecordResponseDto>(`/api/harness/friction/analyses/${encodeURIComponent(id)}`),
}
