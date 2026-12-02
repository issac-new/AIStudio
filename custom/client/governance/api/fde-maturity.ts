// custom/client/governance/api/fde-maturity.ts
// FDE 内部自评 REST 客户端（批三 Task 4，2026-12-02 规格 D1/D7/D8）。
// DTO 自持（不 import custom/server——客户端不依赖服务端模块；org-workbench.ts 同款纪律）。
// 服务端正身：custom/server/harness/harness-controller.ts 三个端点 +
// fde-maturity.ts 公告版目录（5 域/18 项/L1-L5 定义）。
//
// 契约要点：
// - 功能门：FDE_SELF_ASSESSMENT≠1 → 404 {code:'fde_self_assessment_disabled'}，本模块抛
//   FdeSelfAssessmentDisabledError，组件据此整段不渲染（不报错）。
// - 目录 wire shape 与服务端常量一一对应：domains=[{key,name}]、items=[{key,name,domain}]
//   （domain=域 key）、levels=[{level,name,definition}]。不做双形态兼容；形状非法即抛
//   ApiError「目录结构非法」，不静默降级成 0 项。
// - 可用性由服务端逐项重算，客户端只提交 itemKey/refs，不冒报 availability。
// - 幂等键 assessmentId 缺省由本模块生成；同一表单重试应复用组件持有的 id。
// - 非 2xx 统一 ApiError：message 只放基础错误，problems 单独透传（组件逐条展示）。
// - fetch reject 映射中文网络错误；2xx 非 JSON 抛「响应不是合法 JSON」。
// - 等级只申报不评分：DTO 不含总分/排名/徽章字段（规格 D8 反目标）。
import { authFetch } from '@/custom/shared/http'

export type FdeEvidenceAvailability = 'available' | 'missing' | 'unavailable'

/** 域：key 供分组与 item.domain 归属，name 供显示。 */
export interface FdeDomainDto {
  key: string
  name: string
}

/** 能力项：domain 是域 key（不是显示名）。 */
export interface FdeItemDto {
  key: string
  name: string
  domain: string
}

/** 公告 L1-L5 定义；只保留等级号、名称与定义原文，不含自拟评分线。 */
export interface FdeLevelDto {
  level: number
  name: string
  definition: string
}

export interface FdeItemEvidenceDto {
  itemKey: string
  refs: string[]
  availability: FdeEvidenceAvailability
  /** 不可读时的原因码（服务端读源抛错时提供：read_failed / unparsable）。 */
  detail?: string
}

export interface FdeAssessmentDto {
  assessmentId: string
  kind: 'fde_self_assessment'
  sourceRevision: string
  itemEvidence: FdeItemEvidenceDto[]
  claimedLevel: number | null
  rationale: string
  signedBy: string
  /** 服务端签署时间（epoch ms）。 */
  signedAt: number
  source: 'human-entry'
}

export interface FdeCatalogDto {
  domains: FdeDomainDto[]
  items: FdeItemDto[]
  levels: FdeLevelDto[]
  sourceRevision: string
}

export interface FdeMaturityRead {
  catalog: FdeCatalogDto
  latest: FdeAssessmentDto | null
}

export interface FdeAssessmentInput {
  assessmentId?: string
  itemEvidence: Array<{ itemKey: string; refs: string[] }>
  claimedLevel: number | null
  rationale: string
}

export interface FdeSubmitResult {
  assessment: FdeAssessmentDto
  replayed: boolean
}

// ── 错误与请求底座 ──

/** 功能门关闭专用错误：组件按 instanceof 整段隐藏本区（不显示报错）。 */
export class FdeSelfAssessmentDisabledError extends Error {
  readonly code = 'fde_self_assessment_disabled'
  constructor() {
    super('FDE 内部自评未启用（需 FDE_SELF_ASSESSMENT=1）')
    this.name = 'FdeSelfAssessmentDisabledError'
  }
}

/** 非 2xx 统一错误：status/code/problems 透传（problem 明细由组件逐条渲染）。 */
export class ApiError extends Error {
  readonly status: number
  readonly code: string | null
  readonly problems: string[]
  constructor(message: string, status: number, code: string | null = null, problems: string[] = []) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.problems = problems
  }
}

async function parseBody(res: Response): Promise<Record<string, unknown> | null> {
  try {
    const body = (await res.json()) as unknown
    return typeof body === 'object' && body !== null && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

/** 统一请求：门关 404 抛 FdeSelfAssessmentDisabledError；网络/解析/非 2xx 抛 ApiError。 */
async function request(path: string, init: RequestInit = {}): Promise<Record<string, unknown>> {
  let res: Response
  try {
    res = await authFetch(path, init)
  } catch {
    throw new ApiError('网络异常，请稍后重试', 0)
  }
  const j = await parseBody(res)
  if (res.status === 404 && j?.code === 'fde_self_assessment_disabled') {
    throw new FdeSelfAssessmentDisabledError()
  }
  if (!res.ok || j?.ok === false) {
    const problems = Array.isArray(j?.problems)
      ? (j.problems as unknown[]).filter((p): p is string => typeof p === 'string')
      : []
    const base = typeof j?.error === 'string' ? j.error : `请求失败（HTTP ${res.status}）`
    throw new ApiError(base, res.status, typeof j?.code === 'string' ? j.code : null, problems)
  }
  if (j === null) throw new ApiError('响应不是合法 JSON', res.status)
  return j
}

/** 幂等键：同一表单重试复用（组件持有首个 id）。 */
export function newAssessmentId(): string {
  return `fde-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

// ── 目录解析（只认服务端真实形状） ──

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function invalidCatalog(): ApiError {
  return new ApiError('目录结构非法', 0, 'invalid_catalog')
}

const nonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0

/**
 * 严格解析公告版目录：domains 必须是 `{key,name}[]`，items 必须是
 * `{key,name,domain}[]`（domain 必须是已声明域 key），levels 必须是
 * `{level(1-5),name,definition}[]`。任一形状不符抛 ApiError，不静默降级。
 */
function parseCatalog(raw: unknown): FdeCatalogDto {
  if (!isRecord(raw)) throw invalidCatalog()
  if (!Array.isArray(raw.domains) || !Array.isArray(raw.items) || !Array.isArray(raw.levels)) {
    throw invalidCatalog()
  }

  const domains: FdeDomainDto[] = raw.domains.map((entry) => {
    if (!isRecord(entry) || !nonEmptyString(entry.key) || !nonEmptyString(entry.name)) {
      throw invalidCatalog()
    }
    return { key: entry.key, name: entry.name }
  })
  const domainKeys = new Set(domains.map((domain) => domain.key))
  if (domainKeys.size !== domains.length) throw invalidCatalog()

  const itemKeys = new Set<string>()
  const items: FdeItemDto[] = raw.items.map((entry) => {
    if (
      !isRecord(entry) ||
      !nonEmptyString(entry.key) ||
      !nonEmptyString(entry.name) ||
      !nonEmptyString(entry.domain) ||
      !domainKeys.has(entry.domain) ||
      itemKeys.has(entry.key)
    ) {
      throw invalidCatalog()
    }
    itemKeys.add(entry.key)
    return { key: entry.key, name: entry.name, domain: entry.domain }
  })

  const levelNumbers = new Set<number>()
  const levels: FdeLevelDto[] = raw.levels.map((entry) => {
    if (
      !isRecord(entry) ||
      typeof entry.level !== 'number' ||
      !Number.isInteger(entry.level) ||
      entry.level < 1 ||
      entry.level > 5 ||
      levelNumbers.has(entry.level) ||
      !nonEmptyString(entry.name) ||
      typeof entry.definition !== 'string'
    ) {
      throw invalidCatalog()
    }
    levelNumbers.add(entry.level)
    return { level: entry.level, name: entry.name, definition: entry.definition }
  })

  if (typeof raw.sourceRevision !== 'string') throw invalidCatalog()
  // 空目录会让页面退化成 0 项表单；公告框架至少各有一项。
  if (domains.length === 0 || items.length === 0 || levels.length === 0) throw invalidCatalog()
  return { domains, items, levels, sourceRevision: raw.sourceRevision }
}

const EVIDENCE_AVAILABILITIES = new Set(['available', 'missing', 'unavailable'])

function invalidAssessment(): ApiError {
  return new ApiError('自评记录结构非法', 0, 'invalid_assessment')
}

/**
 * 严格解析自评记录（GET latest / GET 列表 / POST 回包共用）：目录解析很严，
 * 记录面同样不静默降级——形状不符抛 ApiError，避免「暂无记录」掩盖契约漂移。
 */
function parseAssessment(raw: unknown): FdeAssessmentDto {
  if (!isRecord(raw)) throw invalidAssessment()
  const itemEvidence = raw.itemEvidence
  if (
    !nonEmptyString(raw.assessmentId) ||
    raw.kind !== 'fde_self_assessment' ||
    typeof raw.sourceRevision !== 'string' ||
    !Array.isArray(itemEvidence) ||
    (raw.claimedLevel !== null && typeof raw.claimedLevel !== 'number') ||
    typeof raw.rationale !== 'string' ||
    !nonEmptyString(raw.signedBy) ||
    typeof raw.signedAt !== 'number' ||
    raw.source !== 'human-entry'
  ) {
    throw invalidAssessment()
  }
  const entries: FdeItemEvidenceDto[] = itemEvidence.map((entry) => {
    if (
      !isRecord(entry) ||
      !nonEmptyString(entry.itemKey) ||
      !Array.isArray(entry.refs) ||
      !entry.refs.every((ref) => typeof ref === 'string') ||
      typeof entry.availability !== 'string' ||
      !EVIDENCE_AVAILABILITIES.has(entry.availability) ||
      (entry.detail !== undefined && typeof entry.detail !== 'string')
    ) {
      throw invalidAssessment()
    }
    return {
      itemKey: entry.itemKey,
      refs: [...entry.refs] as string[],
      availability: entry.availability as FdeItemEvidenceDto['availability'],
      ...(typeof entry.detail === 'string' && entry.detail ? { detail: entry.detail } : {}),
    }
  })
  return {
    assessmentId: raw.assessmentId,
    kind: 'fde_self_assessment',
    sourceRevision: raw.sourceRevision,
    itemEvidence: entries,
    claimedLevel: raw.claimedLevel as number | null,
    rationale: raw.rationale,
    signedBy: raw.signedBy,
    signedAt: raw.signedAt,
    source: 'human-entry',
  }
}

// ── 端点 ──

/** GET /api/harness/fde-maturity：公告版目录 + 最近一次自评。 */
export async function fetchFdeMaturity(): Promise<FdeMaturityRead> {
  const j = await request('/api/harness/fde-maturity')
  return {
    catalog: parseCatalog(j.catalog),
    latest: j.latest == null ? null : parseAssessment(j.latest),
  }
}

/** GET /api/harness/fde-maturity/assessments：自评历史（服务端新在前）。 */
export async function fetchFdeAssessments(limit = 20): Promise<FdeAssessmentDto[]> {
  const n = Number.isInteger(limit) && limit >= 1 && limit <= 100 ? limit : 20
  const j = await request(`/api/harness/fde-maturity/assessments?limit=${n}`)
  if (!Array.isArray(j.assessments)) throw invalidAssessment()
  return j.assessments.map(parseAssessment)
}

/** POST /api/harness/fde-maturity/assessments：人署名自评（服务端取登录身份）。 */
export async function submitFdeAssessment(input: FdeAssessmentInput): Promise<FdeSubmitResult> {
  const assessmentId = input.assessmentId?.trim() || newAssessmentId()
  const j = await request('/api/harness/fde-maturity/assessments', {
    method: 'POST',
    body: JSON.stringify({
      assessmentId,
      itemEvidence: input.itemEvidence.map((entry) => ({
        itemKey: entry.itemKey,
        refs: [...entry.refs],
      })),
      claimedLevel: input.claimedLevel,
      rationale: input.rationale,
    }),
  })
  return {
    assessment: parseAssessment(j.assessment),
    replayed: j.replayed === true,
  }
}
