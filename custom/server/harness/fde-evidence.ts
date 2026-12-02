// custom/server/harness/fde-evidence.ts
// FDE 证据引用 → 可用性三态（2026-12-02 FDE 批三规格 D3/D4；计划 Task 2）。
//
// 解析复用 fde-maturity.parseEvidenceRef（D3 单一事实源），本模块只负责读源判定。
// 判定纪律（D4「缺失与不可读必须分开」）：
// - 各账本自身的坏档隔离是既有 fail-soft 语义（outcome 的 getContract 隔离后回 null、
//   evidence 的 readLedger 隔离后回空账、task 的 boardOfTask 吞错回 null）——FDE 层
//   按 missing 回报，不重读原始文件区分坏档（那会复制各账本内部格式）。
// - eval 的 readStore 对损坏如实抛错（custom/server/eval/store.ts），是唯一稳定可测的
//   unavailable 路径。
// - detail 只放原因码/稳定短语，不透传异常原文（服务器路径/errno 不外泄）。
import { MAX_RECORDS, listEvidence } from '../evidence/evidence-store'
import { getRun } from '../eval/store'
import { getContract } from '../outcome/outcome-store'
import { boardOfTask } from '../outcome/service-link-resolution'
import { parseEvidenceRef, type FdeEvidenceAvailability } from './fde-maturity'

export type { FdeEvidenceAvailability } from './fde-maturity'

export interface EvidenceResolution {
  status: FdeEvidenceAvailability
  /** 原因码（当前仅 unparsable / read_failed）；available 与常规 missing 不带。 */
  detail?: string
}

/** 原因码：引用形态非法（parseEvidenceRef 返回 null）。 */
const DETAIL_UNPARSABLE = 'unparsable'
/** 原因码：读源抛错；不携带异常原文。 */
const DETAIL_READ_FAILED = 'read_failed'

/** 外部采用证据引用无法被 parseEvidenceRef 反解时的固定告警（不带原值）。 */
const WARN_REF_UNREPRESENTABLE =
  '[fde-evidence] 外部采用证据的引用无法被解析器反解（id 含引用语法不支持的字符），已跳过'

/**
 * 单条证据引用的可用性。结构校验由调用方先行负责（本函数不承担格式校验），
 * 不可解析引用按 missing 回报并带 detail='unparsable'。
 */
export function resolveEvidenceRef(ref: string): EvidenceResolution {
  const parsed = parseEvidenceRef(ref)
  if (!parsed) return { status: 'missing', detail: DETAIL_UNPARSABLE }
  try {
    if (parsed.kind === 'task') {
      return boardOfTask(parsed.taskId) === null ? { status: 'missing' } : { status: 'available' }
    }
    if (parsed.kind === 'outcome') {
      return getContract(parsed.outcomeId) === null ? { status: 'missing' } : { status: 'available' }
    }
    if (parsed.kind === 'eval') {
      return getRun(parsed.evalId) === undefined ? { status: 'missing' } : { status: 'available' }
    }
    // evidence: 默认 limit=50 会把旧证据误报为缺失（传台账环形上限 MAX_RECORDS）。
    const hit = listEvidence(parsed.taskId, undefined, MAX_RECORDS).some(
      (record) => record.evidenceId === parsed.evidenceId,
    )
    return hit ? { status: 'available' } : { status: 'missing' }
  } catch {
    return { status: 'unavailable', detail: DETAIL_READ_FAILED }
  }
}

/**
 * 任务下已归档的外部组织持续采用证据（L5 前置）：只收 kind='artifact' 且
 * artifactType='external-adoption' 的记录，输出可回填自评的 evidence 引用。
 * 只输出能被 parseEvidenceRef 反解的引用（id 含 ':' 等无法表达时跳过并告警，
 * 告警不带原值）——输出若解析不回，回填后只会得到一条 unparsable 证据。
 * 台账不可读时返回 []（不抛，不把读取失败伪造成证据存在）。
 */
export function externalAdoptionRefs(taskId: string): string[] {
  try {
    const refs: string[] = []
    for (const record of listEvidence(taskId, 'artifact', MAX_RECORDS)) {
      if (record.artifactType !== 'external-adoption') continue
      const ref = `evidence:${taskId}:${record.evidenceId}`
      if (!parseEvidenceRef(ref)) {
        console.warn(WARN_REF_UNREPRESENTABLE)
        continue
      }
      refs.push(ref)
    }
    return refs
  } catch {
    return []
  }
}
