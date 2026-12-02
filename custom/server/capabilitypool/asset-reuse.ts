// capabilitypool/asset-reuse.ts —— 经验与组件的分层复用证据投影（2026-12-02 批一 Task 7）。
//
// 只读派生：把「经验被系统召回」与「组件被起草采用」分开呈现，效果沿既有对照投影
// （expcandidates/effect-report 的 EffectReportRow），不建立第二套效果计算、不写账、
// 不新增存储。纪律：
//   · 召回 ≠ 采用：经验只有召回留痕，缺采用证据通道时 adoptionCount=null，不拿召回数冒充；
//   · 组件 donorRefs 只证明起草器声明引用，不证明业务有效，effect 恒 unknown；
//   · 合格经验只取 approved/probation；合格组件只取同 (kind,name) 最新版本、正增益、
//     来源提案未回滚（例外沿用 selectDonors：当前摘要仍与现存冠军逐字相同）；
//   · 四个源分别降级：单源不可读只标 sources.* 并保留可读行，不整体抛错；
//   · 不输出跨资产类型总复用率；null/unknown 不写成 0。
import { collectEffectReport } from '../expcandidates/effect-report'
import type { EffectReportRow } from '../expcandidates/effect-report'
import { readExpStore } from '../expcandidates/exp-store'
import type { ExpCandidate, ExpInjectionRecord } from '../expcandidates/exp-types'
import { kanbanReadability } from '../governance/governance-analytics'
import { readLibraryDetail } from '../harness/workbench/component-library'
import type { ComponentEntry } from '../harness/workbench/component-library'
import { readStore } from '../harness/workbench/store'
import type { Proposal } from '../harness/workbench/types'

export interface AssetReuseEvidence {
  assetKind: 'experience' | 'component'
  assetId: string
  eligible: boolean
  recallCount: number | null
  adoptionCount: number | null
  effect: 'improved' | 'degraded' | 'neutral' | 'unknown'
  evidenceRefs: string[]
  gap: string | null
}

export interface AssetReuseReport {
  generatedAt: string
  rows: AssetReuseEvidence[]
  sources: Record<'experience' | 'components' | 'effects' | 'adoptions', {
    available: boolean
    note?: string
  }>
}

export type ComponentAdoptionInput =
  | {
      available: true
      proposals: Array<Pick<Proposal, 'id' | 'createdAt' | 'donorRefs'>>
      liveDigests: string[]
      rolledBackSources: Array<{ proposalId: string; reason: string | null }>
    }
  | { available: false; problem: string }

const GAP_NO_EFFECT_SOURCE = '效果源不可用'
const GAP_NO_COMPARABLE_EFFECT = '无同口径效果对照'
const GAP_COMPONENT_EFFECT = '组件采用后的独立效果对照未建立'

/**
 * 经验证据行：recallCount 按非空 taskId 去重（系统召回只记事实）；
 * adoptionCount 恒 null（经验没有采用证据通道，不猜）；效果只复用
 * effect-report 同 (kind=exp, recordId) 的判读。
 */
export function experienceEvidenceRows(
  candidates: ExpCandidate[],
  log: ExpInjectionRecord[],
  effectRows: EffectReportRow[] | null,
): AssetReuseEvidence[] {
  return candidates.map((candidate) => {
    const taskIds = [
      ...new Set(
        log
          .filter((record) => (record.kind ?? 'exp') === 'exp'
            && Array.isArray(record.ids)
            && record.ids.includes(candidate.id)
            && typeof record.taskId === 'string'
            && record.taskId.trim())
          .map((record) => record.taskId!.trim()),
      ),
    ].sort()
    const effectRow = effectRows?.find((row) => row.kind === 'exp' && row.recordId === candidate.id) ?? null
    return {
      assetKind: 'experience',
      assetId: candidate.id,
      eligible: candidate.status === 'approved' || candidate.status === 'probation',
      recallCount: taskIds.length,
      adoptionCount: null,
      effect: effectRow?.effect ?? 'unknown',
      evidenceRefs: taskIds.map((id) => `task:${id}`),
      gap: effectRows === null ? GAP_NO_EFFECT_SOURCE : effectRow?.note ?? GAP_NO_COMPARABLE_EFFECT,
    }
  })
}

/**
 * 组件证据行：同 (kind,name) 只取最高版本；adoptionCount 只数晋级之后、
 * 来源提案之外、donorRefs 含当前条目 id 的不同提案（按提案 ID 去重）。
 */
export function componentEvidenceRows(
  entries: ComponentEntry[],
  adoption: ComponentAdoptionInput,
): AssetReuseEvidence[] {
  const latest = new Map<string, ComponentEntry>()
  for (const entry of entries) {
    // 条目外形状损坏（null / evidence 非对象 / 缺 proposalId）：跳过该条，不拖垮整库
    if (!entry || typeof entry !== 'object') continue
    const evidence = (entry as { evidence?: unknown }).evidence
    if (!evidence || typeof evidence !== 'object') continue
    const proposalId = (evidence as { proposalId?: unknown }).proposalId
    if (typeof proposalId !== 'string' || !proposalId.trim()) continue
    const key = `${entry.kind}::${entry.name}`
    if ((latest.get(key)?.version ?? 0) < entry.version) latest.set(key, entry)
  }
  return [...latest.values()].map((entry) => {
    // 非有限 delta 按 0（不是正增益）：'x'/NaN/Infinity 不得被比较运算当成合格
    const delta = typeof entry.evidence.delta === 'number' && Number.isFinite(entry.evidence.delta)
      ? entry.evidence.delta
      : 0
    const rolled = adoption.available
      && adoption.rolledBackSources.some((source) => source.proposalId === entry.evidence.proposalId)
    const live = adoption.available && adoption.liveDigests.includes(entry.digest)
    const eligible = adoption.available && delta > 0 && (!rolled || live)
    const adoptedIds = adoption.available
      ? adoption.proposals
        .filter((proposal) => proposal.id !== entry.evidence.proposalId
          && proposal.createdAt >= entry.promotedAt
          && (proposal.donorRefs ?? []).includes(entry.id))
        .map((proposal) => proposal.id)
      : []
    return {
      assetKind: 'component',
      assetId: entry.id,
      eligible,
      recallCount: null,
      adoptionCount: adoption.available ? new Set(adoptedIds).size : null,
      effect: 'unknown',
      evidenceRefs: [...new Set([`proposal:${entry.evidence.proposalId}`, ...adoptedIds.map((id) => `proposal:${id}`)])].sort(),
      gap: adoption.available ? GAP_COMPONENT_EFFECT : adoption.problem,
    }
  })
}

function errorNote(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * 四源分别采集：经验库、效果板库、组件库、工作台。任一源失败只标对应字段并降级，
 * 可读源照常产行——不拿全局异常把其他证据一并抹掉。
 */
export async function collectAssetReuseEvidence(): Promise<AssetReuseReport> {
  const sources: AssetReuseReport['sources'] = {
    experience: { available: true },
    effects: { available: true },
    components: { available: true },
    adoptions: { available: true },
  }

  let candidates: ExpCandidate[] = []
  let injectionLog: ExpInjectionRecord[] = []
  try {
    const store = readExpStore()
    candidates = store.candidates
    injectionLog = Array.isArray(store.injectionLog) ? store.injectionLog : []
  } catch (error) {
    sources.experience = { available: false, note: `经验库读取失败：${errorNote(error)}` }
  }

  let effectRows: EffectReportRow[] | null = null
  try {
    // collectEffectReport 在单板读取失败时静默跳过、返回空/残行——先探看板库可读性，
    // 只有全部可读才采信其输出；否则效果源如实标不可用（不把「读不到」显示成「没有对照」）。
    const readability = await kanbanReadability()
    if (readability.state === 'readable') {
      effectRows = (await collectEffectReport()).rows
    } else {
      sources.effects = {
        available: false,
        note: readability.state === 'no_db'
          ? '没有可读看板库（no_db）'
          : `有 ${readability.unreadable} 个看板库打不开（unreadable）`,
      }
    }
  } catch (error) {
    sources.effects = { available: false, note: `效果源读取失败：${errorNote(error)}` }
  }

  // 行构建放在逐源 try/catch 里：单条坏数据不得把整份报告打成 500
  let rows: AssetReuseEvidence[]
  try {
    rows = experienceEvidenceRows(candidates, injectionLog, effectRows)
  } catch (error) {
    console.warn('[asset-reuse] 经验条目解析失败：', errorNote(error))
    sources.experience = { available: false, note: '资产条目解析失败' }
    rows = []
  }

  let entries: ComponentEntry[] = []
  try {
    const detail = readLibraryDetail()
    if (detail.available) {
      entries = detail.entries
      if (entries.length === 0) {
        sources.components = { available: true, note: '组件库为空（尚未有晋级组件）' }
      }
    } else {
      sources.components = { available: false, note: detail.problem }
    }
  } catch (error) {
    sources.components = { available: false, note: `组件库读取失败：${errorNote(error)}` }
  }

  let adoption: ComponentAdoptionInput
  try {
    const store = readStore()
    adoption = {
      available: true,
      proposals: store.proposals,
      // 回滚例外与 donor 取件同口径（harness/workbench/service.ts 的 selectDonors 入参）：
      // 回滚来源取 status=rolled_back 的提案，现存冠军摘要取 status=promoted 的晋级摘要。
      liveDigests: store.proposals
        .filter((proposal) => proposal.status === 'promoted' && proposal.promotion?.digest)
        .map((proposal) => proposal.promotion!.digest),
      rolledBackSources: store.proposals
        .filter((proposal) => proposal.status === 'rolled_back')
        .map((proposal) => ({ proposalId: proposal.id, reason: proposal.rollback?.reason ?? null })),
    }
  } catch (error) {
    const problem = `工作台读取失败：${errorNote(error)}`
    adoption = { available: false, problem }
    sources.adoptions = { available: false, note: problem }
  }

  try {
    rows.push(...componentEvidenceRows(entries, adoption))
  } catch (error) {
    console.warn('[asset-reuse] 组件条目解析失败：', errorNote(error))
    sources.components = { available: false, note: '资产条目解析失败' }
  }
  return { generatedAt: new Date().toISOString(), rows, sources }
}
