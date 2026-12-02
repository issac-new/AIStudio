// custom/client/governance/api/fde-maturity.ts
// FDE 内部自评 REST 客户端（批三 Task 4，2026-12-02 规格 D1/D7/D8）。
// DTO 自持（不 import custom/server——客户端不依赖服务端模块；org-workbench.ts 同款纪律）。
// 服务端正身：custom/server/harness/harness-controller.ts 三个端点 +
// fde-maturity.ts 公告版目录（5 域/18 项/L1-L5 定义）。
//
// 契约要点：
// - 功能门：FDE_SELF_ASSESSMENT≠1 → 404 {code:'fde_self_assessment_disabled'}，本模块抛
//   FdeSelfAssessmentDisabledError，组件据此整段不渲染（不报错）。
// - 可用性由服务端逐项重算，客户端只提交 itemKey/refs，不冒报 availability。
// - 幂等键 assessmentId 缺省由本模块生成；同一表单重试应复用组件持有的 id。
// - 非 2xx 统一 ApiError：status/code/problems 透传，422 的 problems 逐条展示。
// - 等级只申报不评分：DTO 不含总分/排名/徽章字段（规格 D8 反目标）。
import { authFetch } from '@/custom/shared/http'

export type FdeEvidenceAvailability = 'available' | 'missing' | 'unavailable'

export interface FdeItemDto {
  key: string
  name: string
  domain: string
}

/** 公告 L1-L5 定义；只保留等级号与定义原文，不含自拟评分线。 */
export interface FdeLevelDto {
  level: number
  definition: string
}

export interface FdeItemEvidenceDto {
  itemKey: string
  refs: string[]
  availability: FdeEvidenceAvailability
  /** 不可读时的原因码（服务端读源抛错时提供）。 */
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
  domains: string[]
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

/** 非 2xx 统一错误：status/code/problems 透传（422 校验问题逐条展示）。 */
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
    return (await res.json()) as Record<string, unknown>
  } catch {
    return null
  }
}

/** 统一请求：门关 404 抛 FdeSelfAssessmentDisabledError；其余失败抛 ApiError。 */
async function request(path: string, init: RequestInit = {}): Promise<Record<string, unknown>> {
  const res = await authFetch(path, init)
  const j = await parseBody(res)
  if (res.status === 404 && j?.code === 'fde_self_assessment_disabled') {
    throw new FdeSelfAssessmentDisabledError()
  }
  if (!res.ok || j?.ok === false) {
    const problems = Array.isArray(j?.problems)
      ? (j.problems as unknown[]).filter((p): p is string => typeof p === 'string')
      : []
    const base = typeof j?.error === 'string' ? j.error : `请求失败（HTTP ${res.status}）`
    throw new ApiError(
      problems.length ? `${base}：${problems.join('；')}` : base,
      res.status,
      typeof j?.code === 'string' ? j.code : null,
      problems,
    )
  }
  return j ?? {}
}

/** 幂等键：同一表单重试复用（组件持有首个 id）。 */
export function newAssessmentId(): string {
  return `fde-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

// ── 目录归一 ──

/**
 * 服务端 `FDE_DOMAINS` 是 `{key,name}[]`，而客户端 DTO 契约为域显示名数组
 * （组件按显示名分组）。两种形态都接受：对象取 name 并把 item.domain 从
 * key 映射为 name；字符串原样使用。
 */
function normalizeCatalog(raw: unknown): FdeCatalogDto {
  const r = (raw ?? {}) as Record<string, unknown>
  const rawDomains = Array.isArray(r.domains) ? r.domains : []
  const names: string[] = []
  const keyToName = new Map<string, string>()
  for (const entry of rawDomains) {
    if (typeof entry === 'string') {
      if (!names.includes(entry)) names.push(entry)
      continue
    }
    if (!entry || typeof entry !== 'object') continue
    const d = entry as Record<string, unknown>
    const key = typeof d.key === 'string' ? d.key : ''
    const name = typeof d.name === 'string' ? d.name : key
    if (!name) continue
    if (!names.includes(name)) names.push(name)
    if (key) keyToName.set(key, name)
  }

  const items: FdeItemDto[] = Array.isArray(r.items)
    ? r.items.flatMap((entry) => {
        if (!entry || typeof entry !== 'object') return []
        const item = entry as Record<string, unknown>
        if (typeof item.key !== 'string' || typeof item.name !== 'string') return []
        const domainRaw = typeof item.domain === 'string' ? item.domain : ''
        return [{
          key: item.key,
          name: item.name,
          domain: keyToName.get(domainRaw) ?? domainRaw,
        }]
      })
    : []

  // 目录声明缺席/不全时按项出现顺序补齐，保证 18 项都能渲染（不静默丢项）。
  for (const item of items) {
    if (item.domain && !names.includes(item.domain)) names.push(item.domain)
  }

  const levels: FdeLevelDto[] = Array.isArray(r.levels)
    ? r.levels.flatMap((entry) => {
        if (!entry || typeof entry !== 'object') return []
        const lv = entry as Record<string, unknown>
        const level = Number(lv.level)
        if (!Number.isInteger(level) || level < 1 || level > 5) return []
        return [{ level, definition: typeof lv.definition === 'string' ? lv.definition : '' }]
      })
    : []

  return {
    domains: names,
    items,
    levels,
    sourceRevision: typeof r.sourceRevision === 'string' ? r.sourceRevision : '',
  }
}

// ── 端点 ──

/** GET /api/harness/fde-maturity：公告版目录 + 最近一次自评。 */
export async function fetchFdeMaturity(): Promise<FdeMaturityRead> {
  const j = await request('/api/harness/fde-maturity')
  return {
    catalog: normalizeCatalog(j.catalog),
    latest: (j.latest as FdeAssessmentDto | null | undefined) ?? null,
  }
}

/** GET /api/harness/fde-maturity/assessments：自评历史（服务端新在前）。 */
export async function fetchFdeAssessments(limit = 20): Promise<FdeAssessmentDto[]> {
  const n = Number.isInteger(limit) && limit >= 1 && limit <= 100 ? limit : 20
  const j = await request(`/api/harness/fde-maturity/assessments?limit=${n}`)
  return Array.isArray(j.assessments) ? (j.assessments as FdeAssessmentDto[]) : []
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
    assessment: j.assessment as FdeAssessmentDto,
    replayed: j.replayed === true,
  }
}
