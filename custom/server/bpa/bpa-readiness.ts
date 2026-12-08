// 开建就绪检查与「该不该做成 Agent」问卷（批一，2026-12-08，spec 2026-12-08-anthropic-fde-13steps-absorption
// §变更2，决策 D1/D2）。来源：Anthropic FDE 13 步（A01/A02/A03/A05 收缩吸收）。
//
// 纪律（D1）：就绪检查与四条排除规则分离、并列但互不替代——排除规则判「该不该做」，
// 就绪判「准备好没有」；就绪为登记式三态（到位/有日期/缺），不评分、不加权、不排序。
// D2：Redirect 与 Backlog 只是准入结论文本，不建独立对象、不进签署状态机。
// 本模块是纯函数 + 常量：不读盘、不取时钟、不抛异常；未登记如实「缺/无法判定」，不猜。
import type { BpaNode } from './bpa-types'

// ---------- 就绪五类（单一事实源：类名与三态取值只在此定义） ----------

export type ReadinessClassCode =
  | 'SYSTEM_ENV'
  | 'PROCESS_KNOWLEDGE'
  | 'DATA_ACCESS'
  | 'PEOPLE'
  | 'SECURITY_COMPLIANCE'

/** 就绪三态：in_place=到位；dated=有日期（须带日期值）；missing=缺。 */
export type ReadinessState = 'in_place' | 'dated' | 'missing'

export const READINESS_CLASSES: ReadonlyArray<{ code: ReadinessClassCode; nameZh: string; checkZh: string }> = [
  { code: 'SYSTEM_ENV', nameZh: '系统与环境', checkZh: '源系统与 API 已明确、凭证与网络通路已确认、有与生产一致的测试环境' },
  { code: 'PROCESS_KNOWLEDGE', nameZh: '流程知识', checkZh: '现行 SOP、成文决策逻辑、边缘案例' },
  { code: 'DATA_ACCESS', nameZh: '数据访问', checkZh: '线上数据读权限、可快照' },
  { code: 'PEOPLE', nameZh: '人员', checkZh: '有权裁定争议的业务 DRI、每周固定审核时间的 SME、能建连接器的工程师、高管发起人、准备采用的团队' },
  { code: 'SECURITY_COMPLIANCE', nameZh: '安全与合规', checkZh: '评审路径已明确且已启动' },
]

/** 就绪登记条目：dated 必须带非空日期值（写入接口已校验，读取侧再兜底一次）。 */
export interface ReadinessEntry {
  state: ReadinessState
  date?: string
}

// ---------- 问卷首问与五项补充检查（D2：规则命中式，命中只产出结论文本） ----------

/** 是/否登记回答；未登记=无法判定，不猜。 */
export type YesNoAnswer = 'yes' | 'no'

export type RedirectFirstCode = 'REDIRECT_FIRST'

export type SupplementaryCheckCode =
  | 'ORCHESTRATION'
  | 'JUDGMENT'
  | 'COACHABILITY'
  | 'VOLUME_FREQUENCY'
  | 'PERSISTENCE'

/**
 * 「该不该做成 Agent」问卷（首问 + 五项补充检查）。每项问句按「yes=支持做 Agent」的方向写，
 * answer=no 时规则命中（hit）并给出转向建议文本；answer 未登记=undetermined。
 */
export const SUPPLEMENTARY_CHECKS: ReadonlyArray<{
  code: SupplementaryCheckCode
  nameZh: string
  questionZh: string
  hitDetail: string
}> = [
  { code: 'ORCHESTRATION', nameZh: '编排', questionZh: '是否需要跨步骤、跨工具或跨系统的编排（而非单一固定动作）？', hitDetail: '单一固定动作、无需编排——直接写代码或配置工作流即可，不必做 Agent' },
  { code: 'JUDGMENT', nameZh: '判断', questionZh: '是否需要处理例外与非确定性判断（规则写不尽）？', hitDetail: '没有判断成分——确定性流程用规则或代码解决' },
  { code: 'COACHABILITY', nameZh: '可引导性', questionZh: '任务做法能否用示例、评分标准（rubric）或反馈引导出来？', hitDetail: '无法引导——不要指望模型从反馈中学到正确做法，先补可引导性再谈 Agent' },
  { code: 'VOLUME_FREQUENCY', nameZh: '量与频次', questionZh: '业务量与频次是否高到值得固化成一个 Agent？', hitDetail: '量与频次不足——人工处理或一次性脚本更划算' },
  { code: 'PERSISTENCE', nameZh: '持久性', questionZh: '该工作是否会持续存在（而非一次性项目）？', hitDetail: '一次性工作——做一次性脚本，不建常驻 Agent' },
]

/** 首问：能规则解决就写代码，命中即建议 Redirect（文本，不建对象——D2）。 */
export const REDIRECT_FIRST_QUESTION = '先排除其他方案：该步骤能否用确定性规则或现有工具解决？'
export const REDIRECT_HIT_DETAIL = '规则/现有工具可解决——建议 Redirect：写代码或转向其他工具，不为确定性工作做 Agent'

// ---------- 登记载体与判定 ----------

/** 就绪登记（存 BpaNode.readiness，经准入接口写入；registeredAt/registeredBy 由服务端补）。 */
export interface BpaReadinessRegistration {
  readinessClasses?: Partial<Record<ReadinessClassCode, ReadinessEntry>>
  redirectFirst?: YesNoAnswer
  supplementary?: Partial<Record<SupplementaryCheckCode, YesNoAnswer>>
  registeredAt?: number
  registeredBy?: string
}

export interface ReadinessClassResult {
  cls: ReadinessClassCode
  nameZh: string
  state: ReadinessState
  date?: string
  detail: string
}

export interface RedirectFirstResult {
  questionZh: string
  verdict: 'hit' | 'clear' | 'undetermined'
  detail: string
}

export interface SupplementaryCheckResult {
  check: SupplementaryCheckCode
  nameZh: string
  questionZh: string
  verdict: 'hit' | 'clear' | 'undetermined'
  detail: string
}

export interface ReadinessAssessment {
  classes: ReadinessClassResult[]
  /** 五类全部 in_place 或 dated（带日期值）才算就绪；任一缺即未清。 */
  ready: boolean
  /** 未清清单（按五类序），签署 pilot 时与排除规则缺口合并给出。 */
  pendingItems: string[]
  redirectFirst: RedirectFirstResult
  supplementary: SupplementaryCheckResult[]
}

const nonEmpty = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0

/** 条目归一化：坏档/非法值如实落 missing（fail-closed）；dated 无日期值同样落 missing。 */
function normalizeEntry(raw: unknown): ReadinessEntry | null {
  if (!raw || typeof raw !== 'object') return null
  const state = (raw as { state?: unknown }).state
  if (state !== 'in_place' && state !== 'dated' && state !== 'missing') return null
  const date = (raw as { date?: unknown }).date
  if (state === 'dated') {
    return nonEmpty(date) ? { state: 'dated', date: (date as string).trim() } : { state: 'missing' }
  }
  return { state }
}

/** 就绪主判定：未登记（undefined/坏档）→ 五类全缺、首问与补充检查全无法判定。 */
export function assessReadiness(registration: BpaReadinessRegistration | null | undefined): ReadinessAssessment {
  const classes: ReadinessClassResult[] = READINESS_CLASSES.map((c) => {
    const entry = normalizeEntry(registration?.readinessClasses?.[c.code])
    if (!entry) {
      return { cls: c.code, nameZh: c.nameZh, state: 'missing', detail: '未登记（是否准备好无法判定，按缺处理）' }
    }
    if (entry.state === 'in_place') {
      return { cls: c.code, nameZh: c.nameZh, state: 'in_place', detail: '已登记：到位' }
    }
    if (entry.state === 'dated') {
      return { cls: c.code, nameZh: c.nameZh, state: 'dated', date: entry.date, detail: `已登记：有日期（${entry.date}）` }
    }
    return { cls: c.code, nameZh: c.nameZh, state: 'missing', detail: '已登记：缺' }
  })
  const pendingItems = classes
    .filter((c) => c.state === 'missing')
    .map((c) => `就绪·${c.nameZh}：${c.detail}`)

  const redirectAnswer = registration?.redirectFirst
  const redirectFirst: RedirectFirstResult = redirectAnswer === 'yes'
    ? { questionZh: REDIRECT_FIRST_QUESTION, verdict: 'hit', detail: REDIRECT_HIT_DETAIL }
    : redirectAnswer === 'no'
      ? { questionZh: REDIRECT_FIRST_QUESTION, verdict: 'clear', detail: '已确认规则/现有工具解决不了，Agent 候选方向成立' }
      : { questionZh: REDIRECT_FIRST_QUESTION, verdict: 'undetermined', detail: '首问未登记，无法判定' }

  const supplementary: SupplementaryCheckResult[] = SUPPLEMENTARY_CHECKS.map((q) => {
    const answer = registration?.supplementary?.[q.code]
    if (answer === 'yes') {
      return { check: q.code, nameZh: q.nameZh, questionZh: q.questionZh, verdict: 'clear', detail: '已登记：符合 Agent 方向' }
    }
    if (answer === 'no') {
      return { check: q.code, nameZh: q.nameZh, questionZh: q.questionZh, verdict: 'hit', detail: q.hitDetail }
    }
    return { check: q.code, nameZh: q.nameZh, questionZh: q.questionZh, verdict: 'undetermined', detail: '未登记，无法判定' }
  })

  return {
    classes,
    ready: pendingItems.length === 0,
    pendingItems,
    redirectFirst,
    supplementary,
  }
}

/** 就绪登记输入校验：写接口用；坏键/坏态/有日期缺日期值一律拒绝并给可读原因。 */
export function validateReadinessInput(body: unknown):
  | { ok: true; input: { readinessClasses?: Partial<Record<ReadinessClassCode, ReadinessEntry>>; redirectFirst?: YesNoAnswer; supplementary?: Partial<Record<SupplementaryCheckCode, YesNoAnswer>> } }
  | { ok: false; problems: string[] } {
  const problems: string[] = []
  const raw = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>

  const validClasses = new Set<string>(READINESS_CLASSES.map((c) => c.code))
  const readinessClasses: Partial<Record<ReadinessClassCode, ReadinessEntry>> = {}
  const rawClasses = raw.readinessClasses
  if (rawClasses !== undefined && rawClasses !== null) {
    if (typeof rawClasses !== 'object' || Array.isArray(rawClasses)) {
      problems.push('readinessClasses 须为对象（键=就绪类，值={state, date?}）')
    } else {
      for (const [key, value] of Object.entries(rawClasses)) {
        if (!validClasses.has(key)) {
          problems.push(`就绪类 ${key} 不存在（合法值：${[...validClasses].join('、')}）`)
          continue
        }
        const state = (value as { state?: unknown })?.state
        if (state !== 'in_place' && state !== 'dated' && state !== 'missing') {
          problems.push(`就绪类 ${key} 的 state 非法（须为 in_place/dated/missing）`)
          continue
        }
        const date = (value as { date?: unknown })?.date
        if (state === 'dated' && !nonEmpty(date)) {
          problems.push(`就绪类 ${key} 登记为 dated 但缺少日期值（date 必填非空字符串）`)
          continue
        }
        readinessClasses[key as ReadinessClassCode] = state === 'dated'
          ? { state, date: (date as string).trim() }
          : { state }
      }
    }
  }

  const redirectFirst = raw.redirectFirst
  if (redirectFirst !== undefined && redirectFirst !== null && redirectFirst !== 'yes' && redirectFirst !== 'no') {
    problems.push('redirectFirst 须为 yes/no（首问：能否用确定性规则或现有工具解决）')
  }

  const validChecks = new Set<string>(SUPPLEMENTARY_CHECKS.map((q) => q.code))
  const supplementary: Partial<Record<SupplementaryCheckCode, YesNoAnswer>> = {}
  const rawSupp = raw.supplementary
  if (rawSupp !== undefined && rawSupp !== null) {
    if (typeof rawSupp !== 'object' || Array.isArray(rawSupp)) {
      problems.push('supplementary 须为对象（键=检查项，值=yes/no）')
    } else {
      for (const [key, value] of Object.entries(rawSupp)) {
        if (!validChecks.has(key)) {
          problems.push(`补充检查 ${key} 不存在（合法值：${[...validChecks].join('、')}）`)
          continue
        }
        if (value !== 'yes' && value !== 'no') {
          problems.push(`补充检查 ${key} 的回答须为 yes/no`)
          continue
        }
        supplementary[key as SupplementaryCheckCode] = value
      }
    }
  }

  if (problems.length > 0) return { ok: false, problems }
  return {
    ok: true,
    input: {
      ...(Object.keys(readinessClasses).length > 0 ? { readinessClasses } : {}),
      ...(redirectFirst === 'yes' || redirectFirst === 'no' ? { redirectFirst } : {}),
      ...(Object.keys(supplementary).length > 0 ? { supplementary } : {}),
    },
  }
}

/** 签署 pilot 时 as-is/to-be 并排核对的缺口文本（两字段同粒度由签署人看并排展示核对，机制只查非空）。 */
export function processSummaryPendingItems(node: Pick<BpaNode, 'asIs' | 'toBe'>): string[] {
  const problems: string[] = []
  if (!nonEmpty(node.asIs)) problems.push('现状流程摘要（as-is）未填写——签署试点前须与目标流程同粒度并排核对')
  if (!nonEmpty(node.toBe)) problems.push('目标流程摘要（to-be）未填写——签署试点前须与现状流程同粒度并排核对')
  return problems
}
