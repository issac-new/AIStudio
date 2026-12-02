// overlay/custom/server/harness/fde-maturity.ts
// FDE 能力成熟度自评：公告版 5 域、18 项与 L1-L5 定义的唯一静态事实源，
// 以及证据引用解析、自评输入与可用性的纯校验（2026-12-02 FDE 批三规格）。
//
// 出处：FDE 能力框架公告（2026-12-01 版，`announcement-2026-12-01`）。
// 纪律：公告不含 210 条条款级要求，等级定义与能力项名称逐字转写，不自拟
// 评分线；纯函数不读盘、不取时钟、不抛异常，读取与端点编排由调用方负责。
//
// 职责划分：`validateAssessmentInput` 只做结构校验（18 项各一次、显式
// missing 或可解析引用、理由下限、等级形态）；等级前置由
// `deriveLevelEligibility` 负责（18 项证据全部 available、L5 外部组织持续
// 采用证据）。空 refs 是合法的显式 missing，允许在未申报等级时保存差距记录。

export const FDE_SOURCE_REVISION = 'announcement-2026-12-01'

/** L5 缺外部组织持续采用证据的公告口径 problem（derive 与端点共用，禁止中文子串匹配）。 */
export const L5_EXTERNAL_ADOPTION_PROBLEM =
  'L5 需要外部组织持续采用证据（artifactType=external-adoption）'

/** 自评幂等键语法：trim 后 1-128 位字母、数字、点、下划线或连字符。 */
export const ASSESSMENT_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/

export interface FdeDomain {
  key: string
  name: string
}

export interface FdeItem {
  key: string
  name: string
  domain: string
}

export interface FdeLevel {
  level: 1 | 2 | 3 | 4 | 5
  name: string
  definition: string
}

/** 公告框架图的 5 个域（key 供证据归位与前端分组，名称逐字）。 */
export const FDE_DOMAINS: FdeDomain[] = [
  { key: 'service', name: '工程服务能力' },
  { key: 'organization', name: '组织人才能力' },
  { key: 'asset', name: '资产工具能力' },
  { key: 'governance', name: '治理保障能力' },
  { key: 'customer', name: '客户服务运营' },
]

/** 公告框架图的 18 个能力项（名称逐字，domain 指向 FDE_DOMAINS.key）。 */
export const FDE_ITEMS: FdeItem[] = [
  { key: 'scenario_value', name: '场景识别与价值定义', domain: 'service' },
  { key: 'process_design', name: '流程重塑与方案设计', domain: 'service' },
  { key: 'prototype_validation', name: '快速原型与关键验证', domain: 'service' },
  { key: 'data_semantics', name: '数据治理与语义工程', domain: 'service' },
  { key: 'capability_integration', name: '能力构建与系统集成', domain: 'service' },
  { key: 'eval_release', name: '评测验证与交付上线', domain: 'service' },
  { key: 'org_strategy', name: '组织定位与战略实施', domain: 'organization' },
  { key: 'role_performance', name: '岗位能力与绩效考核', domain: 'organization' },
  { key: 'talent_pipeline', name: '人才规划与梯队建设', domain: 'organization' },
  { key: 'asset_reuse', name: '资产沉淀与能力复用', domain: 'asset' },
  { key: 'dev_toolchain', name: '研发与编排工具链', domain: 'asset' },
  { key: 'env_compat', name: '跨环境兼容与适配', domain: 'asset' },
  { key: 'project_quality', name: '项目管理与质量管控', domain: 'governance' },
  { key: 'resource_cost', name: '资源配置与成本管控', domain: 'governance' },
  { key: 'security_ai_gov', name: '安全合规与AI治理', domain: 'governance' },
  { key: 'customer_ops', name: '客户经营与项目运营', domain: 'customer' },
  { key: 'product_iteration', name: '产品迭代与服务优化', domain: 'customer' },
  { key: 'value_measurement', name: '价值度量与效能分析', domain: 'customer' },
]

/** 公告 L1-L5 定义逐字（保留「企业能够/企业将」主语与公告原标点）。 */
export const FDE_LEVELS: FdeLevel[] = [
  {
    level: 1,
    name: '基础试点级',
    definition:
      '企业能够针对边界明确的业务问题开展需求探索、方案构建和应用验证，形成可检查的交付结果，交付主要依赖项目成员经验；',
  },
  {
    level: 2,
    name: '规范交付级',
    definition: '企业将已验证经验转化为可重复执行的方法，交付结果具有基本一致性；',
  },
  {
    level: 3,
    name: '卓越服务级',
    definition: '企业形成组织级、可复用的交付方法和质量控制能力，支持跨团队、跨项目复用；',
  },
  {
    level: 4,
    name: '精益运营级',
    definition: '企业能够基于交付和运行数据解释不同业务条件下的效果差异，实施差异化配置与精细化运营；',
  },
  {
    level: 5,
    name: '智能引领级',
    definition:
      '企业将智能化技术、行业知识与工程实践融合，形成经实际应用验证、可被外部组织持续采用的新型交付模式。',
  },
]

const FDE_ITEM_KEY_SET = new Set(FDE_ITEMS.map((item) => item.key))

/** 可用性三态：available=证据可核验 / missing=查无 / unavailable=读取失败。 */
export type FdeEvidenceAvailability = 'available' | 'missing' | 'unavailable'

/** 证据引用：只认四类结构化引用，不接受裸 URL 或未知前缀。 */
export type FdeEvidenceRef =
  | { kind: 'task'; taskId: string }
  | { kind: 'outcome'; outcomeId: string }
  | { kind: 'eval'; evalId: string }
  | { kind: 'evidence'; taskId: string; evidenceId: string }

export interface FdeEvidenceInput {
  itemKey: string
  refs: string[]
}

export interface FdeAssessmentInput {
  assessmentId?: string
  itemEvidence: FdeEvidenceInput[]
  claimedLevel: 1 | 2 | 3 | 4 | 5 | null
  rationale: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** id 段：非空且不含任何空白。 */
function isNonEmptyId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && !/\s/.test(value)
}

/**
 * 解析证据引用；非法输入返回 null（不抛异常）。
 * 支持 `task:<id>`、`outcome:<id>`、`eval:<id>`、`evidence:<taskId>:<evidenceId>`。
 */
export function parseEvidenceRef(ref: unknown): FdeEvidenceRef | null {
  if (typeof ref !== 'string') return null
  const parts = ref.split(':')
  if (parts.length === 2) {
    const [kind, id] = parts
    if (!isNonEmptyId(id)) return null
    if (kind === 'task') return { kind, taskId: id }
    if (kind === 'outcome') return { kind, outcomeId: id }
    if (kind === 'eval') return { kind, evalId: id }
    return null
  }
  if (parts.length === 3 && parts[0] === 'evidence') {
    const [, taskId, evidenceId] = parts
    if (!isNonEmptyId(taskId) || !isNonEmptyId(evidenceId)) return null
    return { kind: 'evidence', taskId, evidenceId }
  }
  return null
}

function characterLength(value: string): number {
  // 按 Unicode 码点计「字」，避免代理对把一字算成两字。
  return Array.from(value).length
}

/**
 * assessmentId 语法校验（validateAssessmentInput 与端点共用，单一事实源）：
 * undefined=未提供，由端点生成；其余必须是 trim 后匹配 ASSESSMENT_ID_PATTERN 的字符串。
 * 通过时返回 trim 后的 id，调用方不得再自行 trim 或另写正则。
 */
export function normalizeAssessmentId(
  value: unknown,
): { ok: true; id: string | null } | { ok: false; problem: string } {
  if (value === undefined) return { ok: true, id: null }
  if (typeof value !== 'string') return { ok: false, problem: 'assessmentId 必须是字符串' }
  const id = value.trim()
  if (!ASSESSMENT_ID_PATTERN.test(id)) {
    return {
      ok: false,
      problem: 'assessmentId 必须是 1-128 位字母、数字、点、下划线或连字符（trim 后非空）',
    }
  }
  return { ok: true, id }
}

/**
 * 校验自评输入结构（纯函数，不判定等级）：18 项各一次；每项 refs 必须是
 * 数组，空数组=显式 missing，非空则每条引用必须可解析；理由 trim 后 ≥50
 * 字；claimedLevel 为 1..5 整数或 null；assessmentId 若出现须满足
 * normalizeAssessmentId 语法。等级前置由 deriveLevelEligibility
 * 负责，L5 外部采用证据也在那里检查（第二参数仅为调用点兼容保留）。
 */
export function validateAssessmentInput(
  input: FdeAssessmentInput,
  opts: { externalAdoptionRefs?: string[] } = {},
): { problems: string[] } {
  void opts
  const problems: string[] = []
  if (!isRecord(input)) return { problems: ['输入必须是对象'] }

  const assessmentId = normalizeAssessmentId((input as unknown as Record<string, unknown>).assessmentId)
  if (!assessmentId.ok) problems.push(assessmentId.problem)

  const itemEvidence = (input as unknown as Record<string, unknown>).itemEvidence
  const coveredKeys = new Set<string>()
  if (!Array.isArray(itemEvidence)) {
    problems.push('itemEvidence 必须是数组')
  } else {
    for (const entry of itemEvidence) {
      if (!isRecord(entry)) {
        problems.push('itemEvidence 项必须是对象')
        continue
      }
      const key = entry.itemKey
      if (typeof key !== 'string' || key.length === 0) {
        problems.push('itemEvidence 项缺少 itemKey')
        continue
      }
      if (!FDE_ITEM_KEY_SET.has(key)) {
        problems.push(`未知能力项：${key}`)
        continue
      }
      if (coveredKeys.has(key)) {
        problems.push(`能力项证据重复：${key}`)
        continue
      }
      coveredKeys.add(key)
      const refs = entry.refs
      if (!Array.isArray(refs)) {
        problems.push(`能力项 ${key} 的 refs 必须是数组`)
        continue
      }
      // 空数组是合法的显式 missing：未申报等级时允许保存差距记录。
      for (const ref of refs) {
        if (parseEvidenceRef(ref) === null) {
          problems.push(`能力项 ${key} 的证据引用无法解析：${String(ref)}`)
        }
      }
    }
  }
  for (const item of FDE_ITEMS) {
    if (!coveredKeys.has(item.key)) problems.push(`缺少能力项证据：${item.key}`)
  }

  const rationale = typeof input.rationale === 'string' ? input.rationale.trim() : ''
  const rationaleLength = characterLength(rationale)
  if (rationaleLength < 50) {
    problems.push(`rationale 至少需要 50 个字符（当前 ${rationaleLength}）`)
  }

  const claimedLevel = input.claimedLevel
  if (claimedLevel !== null) {
    if (
      typeof claimedLevel !== 'number' ||
      !Number.isInteger(claimedLevel) ||
      claimedLevel < 1 ||
      claimedLevel > 5
    ) {
      problems.push('claimedLevel 必须是 1-5 的整数或 null')
    }
  }

  return { problems }
}

/**
 * 推导等级申报前置（纯函数）：
 * - claimedLevel=null：可保存差距记录，直接 eligible；
 * - 1..5：18 项证据必须全部 available，否则逐项点名；
 * - 5：另需至少一条外部组织持续采用证据引用。
 */
export function deriveLevelEligibility(
  input: FdeAssessmentInput,
  opts: {
    evidenceStatusByKey: Record<string, FdeEvidenceAvailability>
    externalAdoptionRefs?: string[]
  },
): { eligible: boolean; problems: string[] } {
  if (!isRecord(input)) return { eligible: false, problems: ['输入必须是对象'] }
  const claimedLevel = input.claimedLevel
  if (claimedLevel === null) return { eligible: true, problems: [] }
  if (
    typeof claimedLevel !== 'number' ||
    !Number.isInteger(claimedLevel) ||
    claimedLevel < 1 ||
    claimedLevel > 5
  ) {
    return { eligible: false, problems: ['claimedLevel 必须是 1-5 的整数或 null'] }
  }

  const statusByKey = isRecord(opts?.evidenceStatusByKey) ? opts.evidenceStatusByKey : {}
  const problems: string[] = []
  for (const item of FDE_ITEMS) {
    const status = statusByKey[item.key]
    if (status !== 'available') {
      problems.push(
        `能力项 ${item.key} 证据状态为 ${typeof status === 'string' ? status : 'missing'}，不满足等级申报前置`,
      )
    }
  }

  if (claimedLevel === 5) {
    // externalAdoptionRefs 必须是调用方已按 artifactType='external-adoption'
    // 过滤后的证据引用；此处只认 evidence:<taskId>:<evidenceId> 形态。
    const externalRefs = Array.isArray(opts?.externalAdoptionRefs) ? opts.externalAdoptionRefs : []
    const hasExternalAdoption = externalRefs.some((ref) => parseEvidenceRef(ref)?.kind === 'evidence')
    if (!hasExternalAdoption) {
      problems.push(L5_EXTERNAL_ADOPTION_PROBLEM)
    }
  }

  return { eligible: problems.length === 0, problems }
}

/**
 * 由单项证据可用性推导整体状态：
 * 空数组→missing；全 available→available；任一 unavailable→unavailable；其余→missing。
 */
export function deriveEvidenceStatus(statuses: FdeEvidenceAvailability[]): FdeEvidenceAvailability {
  if (!Array.isArray(statuses) || statuses.length === 0) return 'missing'
  if (statuses.every((status) => status === 'available')) return 'available'
  if (statuses.some((status) => status === 'unavailable')) return 'unavailable'
  return 'missing'
}
