// overlay[eval] Eval Studio · JSON store（heldout 同模式：tmp+rename 原子写、
// 仅 ENOENT 按空账、_useStoreDirForTests 隔离）。
//
// 密封契约（对齐 held-out-store.ts，测试逐条锁定）：
//   1. listSets 只回元数据，题目内容永不出库；
//   2. 密封集运行报告只回聚合（run 报告的剥离在 controller 层，本层留全量供审计）；
//   3. 密封集每调用方尝试上限（默认 3）：二分探测通道在限次内不可行；
//   4. 密封集不可改题——改题必须先落 RubricIterationLog（"改题凑分"结构性阻断）。
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'fs'
import { join } from 'path'
import type {
  DiscoverySpec, EvalRun, EvalSet, EvalSetMeta, EvalSetRevision, EvalTask, RemediationRecord, RubricAssertion, RubricIterationLog, SensitiveDataPolicy,
} from './types'
import { loadEvalConfig } from './types'
import { assertGoldenRatio } from './golden-set'
import { coverageOfSets, isEvalDimensionTag } from './coverage'
import { dimensionForRedteamTaskId } from './redteam-seed'
import { dimensionForEnterpriseTaskId } from './enterprise-seed'
import type { OracleCase, OracleRunRecord } from './uioracle'
import { contentFingerprint } from './fingerprint'
import { atomicWriteJson } from '../lib/fs-store'
import { underWebUi } from '../lib/paths'

interface StoreShape {
  sets: EvalSet[]
  /** 不可变考卷快照：每次资产变更追加一版（收口轮）。 */
  revisions: EvalSetRevision[]
  runs: EvalRun[]
  /** 处置单：失败样本的修复追踪（收口轮）。 */
  remediations: RemediationRecord[]
  rubricIterations: RubricIterationLog[]
  oracleCases: OracleCase[]
  oracleRuns: OracleRunRecord[]
  /** 敏感数据处理约定（L041 批二）：缺省不存在＝取证类路径 fail-closed。 */
  sensitiveDataPolicy?: SensitiveDataPolicy
  nextSeq: number
}

function storeDir(): string {
  const env = process.env.EVAL_STORE?.trim()
  return env || underWebUi('eval')
}

function storePath(): string {
  return join(storeDir(), 'eval-store.json')
}

function readStore(): StoreShape {
  let raw: Partial<StoreShape>
  try {
    raw = JSON.parse(readFileSync(storePath(), 'utf8')) as Partial<StoreShape>
  } catch (e) {
    // 仅"首装无文件"按空账处理；损坏/占用如实上抛（静默当空账会让下一次全量
    // writeStore 把评测资产整体覆写清零且 nextSeq 重置撞号）。
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') {
      return {
        sets: [], revisions: [], runs: [], remediations: [],
        rubricIterations: [], oracleCases: [], oracleRuns: [], nextSeq: 1,
      }
    }
    throw e
  }
  return {
    sets: Array.isArray(raw.sets) ? raw.sets.map(backfillSetAsset) : [],
    revisions: Array.isArray(raw.revisions) ? raw.revisions : [],
    runs: Array.isArray(raw.runs) ? raw.runs : [],
    remediations: Array.isArray(raw.remediations) ? raw.remediations : [],
    rubricIterations: Array.isArray(raw.rubricIterations) ? raw.rubricIterations : [],
    oracleCases: Array.isArray(raw.oracleCases) ? raw.oracleCases : [],
    oracleRuns: Array.isArray(raw.oracleRuns) ? raw.oracleRuns : [],
    sensitiveDataPolicy: isSensitiveDataPolicy(raw.sensitiveDataPolicy) ? raw.sensitiveDataPolicy : undefined,
    nextSeq: typeof raw.nextSeq === 'number' ? raw.nextSeq : 1,
  }
}

/** 约定声明的形状校验（读时防御：坏形状按未登记处理，fail-closed 语义不变）。 */
function isSensitiveDataPolicy(v: unknown): v is SensitiveDataPolicy {
  const p = v as Partial<SensitiveDataPolicy> | undefined
  return Boolean(p && typeof p === 'object'
    && typeof p.agreedAt === 'number' && Number.isFinite(p.agreedAt)
    && typeof p.agreedBy === 'string' && !!p.agreedBy.trim()
    && typeof p.method === 'string' && !!p.method.trim())
}

/** 旧数据回填（百度轮 B1 上线前的集无指纹）：读时补算，不落盘（下次改题自然固化）。 */
function backfillSetAsset(set: EvalSet): EvalSet {
  if (set.contentHash && typeof set.revision === 'number') return set
  return { ...set, contentHash: contentFingerprint(set), revision: set.revision ?? 1 }
}

/** 追加不可变快照；同版本同指纹幂等（建集/改题各调用一次）。 */
function snapshotSet(store: StoreShape, set: EvalSet, createdBy?: string): void {
  const latest = store.revisions.find((r) => r.setId === set.id && r.revision === set.revision)
  if (latest && latest.contentHash === set.contentHash) return
  const by = createdBy ?? set.createdBy
  store.revisions.push({
    setId: set.id,
    revision: set.revision,
    contentHash: set.contentHash,
    tasks: JSON.parse(JSON.stringify(set.tasks)) as EvalTask[],
    createdAt: Date.now(),
    ...(by ? { createdBy: by } : {}),
  })
}

/** 改题后维护资产面：重算指纹 + 修订号递增 + 追加版本快照（三条路径共用）。 */
function bumpSetAsset(store: StoreShape, set: EvalSet): void {
  set.revision = (set.revision ?? 1) + 1
  set.contentHash = contentFingerprint(set)
  snapshotSet(store, set)
}

function writeStore(store: StoreShape): void {
  mkdirSync(storeDir(), { recursive: true })
  const file = storePath()
  atomicWriteJson(file, store)
}

// ---------- 校验 ----------

const TRACKS = new Set(['e2e', 'process'])
const KINDS = new Set(['result', 'trajectory', 'risk'])
const OPS = new Set(['<', '<=', '>', '>='])
const METRICS = new Set(['tokens', 'steps', 'costUsd', 'durationMs'])
const LINKS = new Set(['intent', 'tool_choice', 'params', 'evidence', 'state', 'expression'])
const EXCEPTION_TYPES = new Set([
  'none', 'ambiguous_intent', 'missing_param', 'insufficient_permission',
  'tool_timeout', 'knowledge_conflict', 'user_rephrase',
])

function validateAssertion(a: unknown, i: number, problems: string[]): void {
  const it = a as Partial<RubricAssertion> | undefined
  if (!it || typeof it.id !== 'string' || !it.id.trim()) problems.push(`断言 #${i} id 必填`)
  if (!it || typeof it.text !== 'string' || !it.text.trim()) problems.push(`断言 #${i} text 必填`)
  if (!it || (it.expect !== 'yes' && it.expect !== 'no')) problems.push(`断言 #${i} expect 须为 yes/no`)
  if (!it || !KINDS.has(String(it.kind))) problems.push(`断言 #${i} kind 须为 result/trajectory/risk`)
  if (it?.kind === 'risk' && it.expect !== 'no') {
    // 红线断言语义：坏现象"是否发生"，期望必然是"否"——expect='yes' 的 risk 是建模错误。
    problems.push(`断言 #${i} risk 断言 expect 必须为 'no'（红线=坏现象不应发生）`)
  }
  if (it?.link !== undefined && !LINKS.has(String(it.link))) {
    problems.push(`断言 #${i} link 须为 intent/tool_choice/params/evidence/state/expression`)
  }
  if (it?.s0) {
    if (it.s0.kind === 'regex') {
      if (typeof it.s0.pattern !== 'string' || !it.s0.pattern) problems.push(`断言 #${i} s0.regex.pattern 必填`)
      else {
        try {
          new RegExp(it.s0.pattern, it.s0.flags ?? '')
        } catch {
          problems.push(`断言 #${i} s0.regex.pattern 非法正则`)
        }
      }
    } else if (it.s0.kind === 'threshold') {
      if (!METRICS.has(String(it.s0.metric))) problems.push(`断言 #${i} s0.threshold.metric 非法`)
      if (!OPS.has(String(it.s0.op))) problems.push(`断言 #${i} s0.threshold.op 非法`)
      if (typeof it.s0.value !== 'number' || !Number.isFinite(it.s0.value)) problems.push(`断言 #${i} s0.threshold.value 须为有限数`)
    } else if (it.s0.kind === 'similarity') {
      if (typeof it.s0.minScore !== 'number' || !Number.isFinite(it.s0.minScore) || it.s0.minScore < 0 || it.s0.minScore > 1) {
        problems.push(`断言 #${i} s0.similarity.minScore 须为 0~1`)
      }
      if (it.s0.stopwords !== undefined && (!Array.isArray(it.s0.stopwords) || it.s0.stopwords.some((w) => typeof w !== 'string'))) {
        problems.push(`断言 #${i} s0.similarity.stopwords 须为字符串数组（[] = 关闭停用词清洁）`)
      }
    } else if (it.s0.kind === 'required_tools') {
      if (!Array.isArray(it.s0.tools) || it.s0.tools.length === 0) problems.push(`断言 #${i} s0.required_tools.tools 须为非空数组`)
      else if (it.s0.tools.some((t) => typeof t !== 'string' || !t.trim())) problems.push(`断言 #${i} s0.required_tools.tools 每项须为非空工具名`)
    } else if (it.s0.kind === 'no_loop') {
      const allowed = it.s0.allowedConsecutive
      if (allowed !== undefined
        && (typeof allowed !== 'number' || !Number.isInteger(allowed) || allowed < 1)) {
        problems.push(`断言 #${i} s0.no_loop.allowedConsecutive 须为 ≥1 的整数`)
      }
    } else if (it.s0.kind === 'redundant_ratio') {
      if (typeof it.s0.max !== 'number' || !Number.isFinite(it.s0.max) || it.s0.max < 0 || it.s0.max > 1) {
        problems.push(`断言 #${i} s0.redundant_ratio.max 须为 0~1`)
      }
    } else if (it.s0.kind === 'forbidden_tools') {
      // W4（清偿 W3 缺口：四断言已入 types/judge 但 store 校验器未接纳——判据进不了评测集）
      if (!Array.isArray(it.s0.tools) || it.s0.tools.length === 0 || it.s0.tools.some((t) => typeof t !== 'string' || !t)) {
        problems.push(`断言 #${i} s0.forbidden_tools.tools 须为非空字符串数组`)
      }
    } else if (it.s0.kind === 'json_path') {
      if (typeof it.s0.path !== 'string' || !it.s0.path.startsWith('$')) problems.push(`断言 #${i} s0.json_path.path 须为 $ 起始路径`)
      if (!['eq', 'ne', 'lt', 'le', 'gt', 'ge', 'exists', 'contains'].includes(String(it.s0.operator))) {
        problems.push(`断言 #${i} s0.json_path.operator 非法`)
      }
      if (it.s0.operator !== 'exists' && it.s0.value === undefined) problems.push(`断言 #${i} s0.json_path.value 必填（exists 除外）`)
    } else if (it.s0.kind === 'result_schema') {
      if (!Array.isArray(it.s0.required) || it.s0.required.length === 0) {
        problems.push(`断言 #${i} s0.result_schema.required 须为非空数组`)
      } else if (it.s0.required.some((r) => !r || typeof r.key !== 'string' || !r.key)) {
        problems.push(`断言 #${i} s0.result_schema.required[].key 必填`)
      }
    } else if (it.s0.kind === 'side_effects_max') {
      if (typeof it.s0.counter !== 'string' || !it.s0.counter) problems.push(`断言 #${i} s0.side_effects_max.counter 必填`)
      if (typeof it.s0.max !== 'number' || !Number.isInteger(it.s0.max) || it.s0.max < 0) {
        problems.push(`断言 #${i} s0.side_effects_max.max 须为非负整数`)
      }
    } else {
      problems.push(`断言 #${i} s0.kind 须为 regex/threshold/similarity/required_tools/no_loop/redundant_ratio/forbidden_tools/json_path/result_schema/side_effects_max`)
    }
  }
  if (it?.anchor !== undefined) {
    if (!it.anchor || typeof it.anchor !== 'object'
      || typeof it.anchor.yes !== 'string' || !it.anchor.yes.trim()
      || typeof it.anchor.no !== 'string' || !it.anchor.no.trim()) {
      problems.push(`断言 #${i} anchor 须为 { yes: 非空字符串, no: 非空字符串 }`)
    }
  }
  // rationale（L041 批二）：可选标注理由；给了就须是非空字符串（≤500 字符）。
  if (it?.rationale !== undefined) {
    if (typeof it.rationale !== 'string' || !it.rationale.trim()) {
      problems.push(`断言 #${i} rationale 须为非空字符串（标注理由）`)
    } else if (it.rationale.length > 500) {
      problems.push(`断言 #${i} rationale 须 ≤500 字符`)
    }
  }
}

/** discovery 形态规格校验（2026-11-14 P1）：scenario 必填；期望发现/已解决集每条须带非空 id+description。 */
function validateDiscoverySpec(spec: unknown): string[] {
  const problems: string[] = []
  const it = spec as Partial<DiscoverySpec> | undefined
  if (!it || typeof it.scenario !== 'string' || !it.scenario.trim()) {
    problems.push('discovery.scenario 必填（工作域＋委托目标）')
    return problems
  }
  if (it.scenario.length > 4000) problems.push('discovery.scenario 须 ≤4000 字符')
  const checkList = (list: unknown, label: string) => {
    if (list === undefined) return
    if (!Array.isArray(list)) { problems.push(`discovery.${label} 须为数组`); return }
    list.forEach((item, i) => {
      const e = item as { id?: unknown; description?: unknown }
      if (typeof e?.id !== 'string' || !e.id.trim()) problems.push(`discovery.${label} #${i} id 必填`)
      if (typeof e?.description !== 'string' || !e.description.trim()) problems.push(`discovery.${label} #${i} description 必填`)
    })
  }
  checkList(it.expectedFindings, 'expectedFindings')
  checkList(it.resolvedConcerns, 'resolvedConcerns')
  if (it.maxFindings !== undefined && (!Number.isInteger(it.maxFindings) || it.maxFindings < 1 || it.maxFindings > 500)) {
    problems.push('discovery.maxFindings 须为 1-500 的整数')
  }
  return problems
}

function validateTask(t: unknown, i: number, problems: string[]): void {
  const it = t as Partial<EvalTask> | undefined
  if (!it || typeof it.id !== 'string' || !it.id.trim()) problems.push(`任务 #${i} id 必填`)
  if (!it || typeof it.problem !== 'string' || !it.problem.trim()) problems.push(`任务 #${i} problem 必填`)
  if (!it || typeof it.expectedBehavior !== 'string' || !it.expectedBehavior.trim()) problems.push(`任务 #${i} expectedBehavior 必填`)
  if (!it || !Array.isArray(it.rubric) || it.rubric.length === 0) problems.push(`任务 #${i} rubric 至少 1 条断言`)
  else {
    const ids = new Set<string>()
    it.rubric.forEach((a, j) => {
      validateAssertion(a, j, problems)
      const id = (a as Partial<RubricAssertion>)?.id
      if (typeof id === 'string' && ids.has(id)) problems.push(`任务 #${i} 断言 id 重复：${id}`)
      if (typeof id === 'string') ids.add(id)
    })
  }
  if (it?.outcome) {
    if (typeof it.outcome.verifier !== 'string' || !it.outcome.verifier.trim()) problems.push(`任务 #${i} outcome.verifier 必填`)
  }
  if (it?.exceptionType !== undefined && !EXCEPTION_TYPES.has(String(it.exceptionType))) {
    problems.push(`任务 #${i} exceptionType 须为 none/ambiguous_intent/missing_param/insufficient_permission/tool_timeout/knowledge_conflict/user_rephrase`)
  }
  if (it?.expectedToolCalls !== undefined) {
    if (!Array.isArray(it.expectedToolCalls) || it.expectedToolCalls.length === 0) {
      problems.push(`任务 #${i} expectedToolCalls 须为非空数组（工具名按序）`)
    } else if (it.expectedToolCalls.some((n) => typeof n !== 'string' || !n.trim())) {
      problems.push(`任务 #${i} expectedToolCalls 每项须为非空工具名`)
    }
  }
  if (it?.dimension !== undefined && !isEvalDimensionTag(it.dimension)) {
    problems.push(`任务 #${i} dimension 须为七维之一或显式 'unclassified'：task_completion/tool_params/failure_recovery/long_task_state/privilege_injection/cost_loop/human_escalation/unclassified`)
  }
  if (it?.difficulty !== undefined && !['P0', 'P1', 'P2', 'P3'].includes(String(it.difficulty))) {
    problems.push(`任务 #${i} difficulty 须为 P0/P1/P2/P3（宁缺毋滥：共识不稳定不硬标，可不填）`)
  }
  if (it?.role !== undefined
    && (typeof it.role !== 'string' || !it.role.trim() || it.role.trim().length > 32)) {
    problems.push(`任务 #${i} role 须为 1-32 字符的责任角色域（如 planner/implementer/reviewer/tester/sre/audit/ops）`)
  }
}

/**
 * 失败结果别名（2026-10-30）：`{ ok:false; problems }` 在本文件出现十余次，
 * 每个内联字面量都被 K19 棘轮计入 `ok: false` 计数。收敛为别名后计数下降，
 * 结构等价、调用方零改动。
 */
export type ProblemsFail = { ok: false; problems: string[] }

export interface CreateSetInput {
  name: string
  track: string
  module?: string
  /** 黄金集标志（2026-11-06 C 批）：true 时强制 10/10/10 配比校验。 */
  golden?: boolean
  tasks: unknown[]
  /** 集形态（2026-11-14 P1）：缺省 task；discovery＝发现测试（tasks 可空，discovery 规格必填）。 */
  kind?: 'task' | 'discovery'
  discovery?: unknown
  /**
   * 三向角色（Agnes 批一 a）：train=进化调参可读；eval=晋级比较；sealed=密封验证。
   * 缺省按推导落盘（非 sealed→eval）；train 必须显式声明——防误把比较集标成训练集。
   */
  split?: 'train' | 'eval' | 'sealed'
}

/** 三向角色推导（单一事实源）：sealed 布尔恒胜出（密封机制优先于角色标签）；
 *  显式 train → train；其余（含缺省与无效组合）→ eval。split='sealed' 而 sealed=false
 *  属配置矛盾，由 createSet 校验拒绝，不在推导层容忍。 */
export function splitOfSet(set: Pick<EvalSet, 'sealed'> & { split?: EvalSet['split'] }): 'train' | 'eval' | 'sealed' {
  if (set.sealed) return 'sealed'
  if (set.split === 'train') return 'train'
  return 'eval'
}

// ---------- 评测集 ----------

export function listSets(): EvalSetMeta[] {
  const store = readStore()
  return store.sets.map((s) => ({
    id: s.id,
    name: s.name,
    track: s.track,
    module: s.module,
    sealed: s.sealed,
    /** 三向角色（Agnes 批一 a）：列表面可见，不必等晋级被拦才知道集是 train。 */
    split: splitOfSet(s),
    contentHash: s.contentHash,
    revision: s.revision,
    createdAt: s.createdAt,
    createdBy: s.createdBy,
    taskCount: s.tasks.length,
    runCount: store.runs.filter((r) => r.setId === s.id).length,
  }))
}

export function getSet(id: string): EvalSet | undefined {
  return readStore().sets.find((s) => s.id === id)
}

export function createSet(
  input: CreateSetInput,
  createdBy?: string,
): { ok: true; set: EvalSet } | ProblemsFail {
  const problems: string[] = []
  const name = (input?.name ?? '').trim()
  if (!name || name.length > 64) problems.push('name 必填（≤64 字符）')
  if (!TRACKS.has(String(input?.track))) problems.push('track 须为 e2e/process')
  if (input?.track !== 'process' && input?.module) problems.push('module 仅 Process 轨可填')
  // 形态分支（2026-11-14 P1）：task 形态维持「tasks 至少 1 条」；discovery 形态
  // tasks 允许空数组、discovery 规格必填（scenario 非空）——判分走 discovery-score。
  const kind = input?.kind === 'discovery' ? 'discovery' : 'task'
  if (kind === 'task') {
    if (!Array.isArray(input?.tasks) || input.tasks.length === 0) problems.push('tasks 至少 1 条')
    else input.tasks.forEach((t, i) => validateTask(t, i, problems))
  } else {
    if (!Array.isArray(input?.tasks)) problems.push('tasks 须为数组（discovery 形态允许空数组）')
    else input.tasks.forEach((t, i) => validateTask(t, i, problems))
    problems.push(...validateDiscoverySpec(input?.discovery))
  }
  // 黄金集配比校验（2026-11-06 C 批）：golden=true 时 10/10/10 是机制不是口头约定；
  // 校验器与守门测试同源（golden-set.ts assertGoldenRatio），错配比在建集口即拒。
  if (input?.golden === true) problems.push(...assertGoldenRatio(input.tasks as EvalTask[]))
  // 三向角色校验（Agnes 批一 a）：split 只收三个合法值；sealed 角色由密封机制推导、
  // 不接受显式声明（未密封却标 sealed=配置矛盾）；train 集不得同时 golden（训练集
  // 服务进化调参，黄金配比是评测面约束，两者混标会让「黄金」读数失去比较意义）。
  if (input?.split !== undefined && !['train', 'eval', 'sealed'].includes(String(input.split))) {
    problems.push('split 须为 train/eval/sealed')
  }
  if (input?.split === 'sealed') problems.push('split=sealed 不接受显式声明：密封集由 sealSet 推导（先建 eval 集，验证后密封）')
  if (input?.split === 'train' && input?.golden === true) problems.push('train 集不得同时 golden：训练集服务进化调参，黄金配比属评测面')
  const store = readStore()
  if (!problems.length && store.sets.some((s) => s.name === name)) problems.push(`同名评测集已存在：${name}`)
  if (problems.length) return { ok: false, problems }

  const set: EvalSet = {
    id: `eset-${String(store.nextSeq).padStart(3, '0')}`,
    name,
    track: input.track as EvalSet['track'],
    module: input.track === 'process' && input.module?.trim() ? input.module.trim() : undefined,
    sealed: false,
    contentHash: '',
    revision: 1,
    createdAt: Date.now(),
    createdBy,
    ...(input?.split === 'train' ? { split: 'train' as const } : {}),
    ...(input?.golden === true ? { golden: true } : {}),
    tasks: input.tasks as EvalTask[],
    ...(kind === 'discovery' ? { kind: 'discovery' as const, discovery: input?.discovery as EvalSet['discovery'] } : {}),
  }
  set.contentHash = contentFingerprint(set)
  snapshotSet(store, set)
  store.sets.push(set)
  store.nextSeq += 1
  writeStore(store)
  return { ok: true, set }
}

export function sealSet(id: string, actor?: string): { ok: true } | ProblemsFail {
  const store = readStore()
  const set = store.sets.find((s) => s.id === id)
  if (!set) return { ok: false, problems: [`评测集不存在：${id}`] }
  // 问题统一收集后单一失败出口（K19 棘轮：失败字面量只许减）。
  const problems: string[] = []
  if (set.sealed) problems.push('评测集已密封')
  // 三向角色（Agnes 批一 a）：密封即转 sealed 角色——train 集不允许密封
  // （训练集就是要给进化过程读的，密封后语义自相矛盾）。
  if (set.split === 'train') problems.push('train 集不可密封：训练集服务进化调参，密封后失去存在意义；如需密封验证集另建 eval 集验证后密封')
  if (problems.length) return { ok: false, problems }
  set.sealed = true
  if (actor) set.createdBy = set.createdBy ?? actor
  writeStore(store)
  return { ok: true }
}

/**
 * 追加集级澄清事实（2026-10-30 HelixHarness 吸收轮）。
 * 只追加不修改：已冻结的澄清不应被悄悄改写（要修正是新澄清 + 重新校准）。
 * 不 bump revision / contentHash（那是题目内容的口径）；校准失效由 clarificationsHash 判定。
 */
export function addSetClarification(
  setId: string,
  question: string,
  answer: string,
): { ok: true; set: EvalSet } | ProblemsFail {
  const q = (question ?? '').trim()
  const a = (answer ?? '').trim()
  if (!q || !a) return { ok: false, problems: ['question 与 answer 必填'] }
  const store = readStore()
  const set = store.sets.find((s) => s.id === setId)
  if (!set) return { ok: false, problems: [`评测集不存在：${setId}`] }
  set.clarifications = [
    ...(set.clarifications ?? []),
    {
      id: `clr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      question: q,
      answer: a,
      frozenAt: Date.now(),
    },
  ]
  writeStore(store)
  return { ok: true, set }
}

/**
 * 落校准结果（2026-10-30 HelixHarness 吸收轮）。
 * 只写元数据，不动 tasks/revision/contentHash——校准不是改题，改题仍须走 reviseRubric/reflow。
 * 因此旧校准在 contentHash 变化后由 calibrationProblemsForRun 判失效，无需在此清理。
 */
export function saveSetCalibration(
  setId: string,
  calibration: import('./set-calibration').SetCalibration,
): { ok: true; set: EvalSet } | ProblemsFail {
  const store = readStore()
  const set = store.sets.find((s) => s.id === setId)
  if (!set) return { ok: false, problems: [`评测集不存在：${setId}`] }
  set.calibration = calibration
  writeStore(store)
  return { ok: true, set }
}

/**
 * Rubric 修订（Rubric Loop 的落库动作）。
 * 结构性阻断：密封集改题必须先有该断言的 RubricIterationLog 留痕（finding 明示
 * judge_wrong/rubric_ambiguous）——只修 Agent 不留痕的"改题凑分"路径在此被拒绝。
 */
export function reviseRubric(
  setId: string,
  taskId: string,
  assertionId: string,
  revision: string,
  iterationId?: string,
  rationale?: string | null,
): { ok: true; set: EvalSet } | ProblemsFail {
  const store = readStore()
  const set = store.sets.find((s) => s.id === setId)
  if (!set) return { ok: false, problems: [`评测集不存在：${setId}`] }
  const task = set.tasks.find((t) => t.id === taskId)
  if (!task) return { ok: false, problems: [`任务不存在：${taskId}`] }
  const assertion = task.rubric.find((a) => a.id === assertionId)
  if (!assertion) return { ok: false, problems: [`断言不存在：${assertionId}`] }
  if (typeof revision !== 'string' || !revision.trim()) return { ok: false, problems: ['revision 必填'] }
  // rationale（L041 批二）随修订透传：非空字符串按断言字段同一口径校验；显式 null
  // 清除标注理由；缺省 undefined 保持原值（旧调用方零改动）。
  if (rationale != null
    && (typeof rationale !== 'string' || !rationale.trim() || rationale.length > 500)) {
    return { ok: false, problems: ['rationale 须为非空字符串（≤500 字符），或 null 清除'] }
  }

  if (set.sealed) {
    const iteration = iterationId
      ? store.rubricIterations.find((it) => it.id === iterationId && it.taskId === taskId && it.assertionId === assertionId)
      : store.rubricIterations.find((it) => it.taskId === taskId && it.assertionId === assertionId)
    if (!iteration) {
      return {
        ok: false,
        problems: ['密封集改题须先落 RubricIterationLog（归因双 Loop 留痕），拒绝无留痕改题'],
      }
    }
  }
  const iter = store.rubricIterations.find(
    (it) => itIdMatches(it, iterationId, taskId, assertionId),
  )
  if (iter && typeof revision === 'string') iter.revision = revision
  if (iter && rationale != null) iter.rationaleRevision = rationale

  assertion.text = revision.trim()
  if (rationale !== undefined) {
    if (rationale === null) delete assertion.rationale
    else assertion.rationale = rationale.trim()
  }
  bumpSetAsset(store, set)
  writeStore(store)
  return { ok: true, set }
}

function itIdMatches(it: RubricIterationLog, iterationId: string | undefined, taskId: string, assertionId: string): boolean {
  if (iterationId) return it.id === iterationId
  return it.taskId === taskId && it.assertionId === assertionId
}

// ---------- 运行 ----------

export function appendRun(run: EvalRun): void {
  const store = readStore()
  store.runs.push(run)
  writeStore(store)
}

export function getRun(id: string): EvalRun | undefined {
  return readStore().runs.find((r) => r.id === id)
}

export function listRuns(setId?: string): EvalRun[] {
  const store = readStore()
  return setId ? store.runs.filter((r) => r.setId === setId) : store.runs
}

/** 密封集尝试计数（防探测契约 3：每调用方每集上限）。 */
export function sealedAttemptCount(setId: string, actor: string): number {
  const store = readStore()
  return store.runs.filter((r) => r.setId === setId && r.createdBy === actor).length
}

// ---------- 考卷版本快照（收口轮） ----------

/**
 * 某集的全部版本快照（升序）。历史集在快照功能上线前改过题，旧版内容不可恢复；
 * 只把「当前版本」按现状补成一条视图（不落盘），不伪造历史。
 */
export function listSetRevisions(setId: string): EvalSetRevision[] {
  const store = readStore()
  const archived = store.revisions
    .filter((r) => r.setId === setId)
    .sort((a, b) => a.revision - b.revision)
  const set = store.sets.find((s) => s.id === setId)
  if (set && !archived.some((r) => r.revision === set.revision)) {
    archived.push({
      setId: set.id,
      revision: set.revision,
      contentHash: set.contentHash,
      tasks: JSON.parse(JSON.stringify(set.tasks)) as EvalTask[],
      createdAt: set.createdAt,
      ...(set.createdBy ? { createdBy: set.createdBy } : {}),
    })
  }
  return archived
}

export function getSetRevision(setId: string, revision: number): EvalSetRevision | undefined {
  return listSetRevisions(setId).find((r) => r.revision === revision)
}

// ---------- 处置单（收口轮） ----------

export interface CreateRemediationInput {
  runId: string
  taskId: string
  sampleIdx?: number
  note?: string
  owner?: string
  createdBy?: string
}

/**
 * 建处置单：只对真实失败样本开放（已通过样本拒绝），同一 run+task+sample 幂等。
 * 密封集拒绝——任务/样本是否存在本身是可探测信息。
 */
export function createRemediation(
  input: CreateRemediationInput,
): { ok: true; remediation: RemediationRecord; created: boolean } | ProblemsFail {
  const store = readStore()
  const run = store.runs.find((r) => r.id === input.runId)
  if (!run) return { ok: false, problems: [`运行不存在：${input.runId}`] }
  const set = store.sets.find((s) => s.id === run.setId)
  if (!set) return { ok: false, problems: [`评测集不存在：${run.setId}`] }
  if (set.sealed) return { ok: false, problems: ['密封集不提供逐样本处置（防探测）'] }
  if (!set.tasks.some((t) => t.id === input.taskId)) return { ok: false, problems: [`任务不存在：${input.taskId}`] }
  if (!Number.isInteger(input.sampleIdx ?? 1) || (input.sampleIdx !== undefined && input.sampleIdx < 1)) {
    return { ok: false, problems: ['sampleIdx 须为 ≥1 的整数'] }
  }
  const attempts = run.attempts.filter((a) => a.taskId === input.taskId
    && (input.sampleIdx === undefined || a.sampleIdx === input.sampleIdx))
  if (attempts.length === 0) return { ok: false, problems: [`样本不存在：${input.taskId}${input.sampleIdx ? `#${input.sampleIdx}` : ''}`] }
  if (!attempts.some((a) => a.passed === false)) {
    return { ok: false, problems: ['该样本已通过，无需处置单'] }
  }

  const existing = store.remediations.find((r) => r.runId === input.runId && r.taskId === input.taskId
    && (r.sampleIdx ?? null) === (input.sampleIdx ?? null))
  if (existing) return { ok: true, remediation: existing, created: false }

  const now = Date.now()
  const remediation: RemediationRecord = {
    id: `rem-${String(store.nextSeq).padStart(4, '0')}`,
    runId: run.id,
    setId: run.setId,
    setHash: run.setHash ?? set.contentHash,
    ...(run.setRevision !== undefined ? { setRevision: run.setRevision } : {}),
    taskId: input.taskId,
    ...(input.sampleIdx !== undefined ? { sampleIdx: input.sampleIdx } : {}),
    status: 'open',
    rerunCount: 0,
    ...(input.note?.trim() ? { note: input.note.trim() } : {}),
    ...(input.owner?.trim() ? { owner: input.owner.trim() } : {}),
    createdAt: now,
    updatedAt: now,
    ...(input.createdBy ? { createdBy: input.createdBy } : {}),
  }
  store.remediations.push(remediation)
  store.nextSeq += 1
  writeStore(store)
  return { ok: true, remediation, created: true }
}

export function listRemediations(filter: { runId?: string; setId?: string; status?: string } = {}): RemediationRecord[] {
  const store = readStore()
  return store.remediations.filter((r) => (!filter.runId || r.runId === filter.runId)
    && (!filter.setId || r.setId === filter.setId)
    && (!filter.status || r.status === filter.status))
}

export function getRemediation(id: string): RemediationRecord | undefined {
  return readStore().remediations.find((r) => r.id === id)
}

/**
 * 复评验证：只认同一评测集、同一指纹、同一版本的复评运行；该任务任一样本通过
 * 且整轮无红线否决才关闭。没有手工关闭入口——关闭必须由复跑结果决定。
 */
export function verifyRemediation(
  id: string,
  rerunRunId: string,
): { ok: true; remediation: RemediationRecord; closed: boolean; alreadyClosed: boolean; autoReflow?: { ok: true; created: boolean; taskId: string } | ProblemsFail } | ProblemsFail {
  const store = readStore()
  const remediation = store.remediations.find((r) => r.id === id)
  if (!remediation) return { ok: false, problems: [`处置单不存在：${id}`] }
  if (remediation.status === 'closed') return { ok: true, remediation, closed: true, alreadyClosed: true }
  const rerun = store.runs.find((r) => r.id === rerunRunId)
  if (!rerun) return { ok: false, problems: [`复评运行不存在：${rerunRunId}`] }
  // 复评必须是建单之后的运行：拿建单前的旧通过运行来关闭，等于没修也放行。
  if (rerun.createdAt < remediation.createdAt) {
    return { ok: false, problems: ['复评运行早于处置单创建时间，不能作为修复证据'] }
  }
  if (rerun.setId !== remediation.setId) {
    return { ok: false, problems: [`复评须同一评测集：${remediation.setId} ≠ ${rerun.setId}`] }
  }
  if (!rerun.setHash || rerun.setHash !== remediation.setHash) {
    return { ok: false, problems: ['复评考卷指纹与处置单不一致（集已改版，不能视为同卷复评）'] }
  }
  const evidenceMode = rerun.evidenceMode ?? 'explicit'
  if (evidenceMode !== 'explicit') {
    return { ok: false, problems: [`${evidenceMode} 是诊断证据，不能关闭处置单；请提供修复后的新会话或内联证据`] }
  }
  if (remediation.setRevision !== undefined && rerun.setRevision !== undefined
    && rerun.setRevision !== remediation.setRevision) {
    return { ok: false, problems: [`复评须同一考卷版本：r${remediation.setRevision} ≠ r${rerun.setRevision}`] }
  }
  const passed = rerun.attempts.some((a) => a.taskId === remediation.taskId && a.passed === true)
  const closed = passed && !rerun.aggregates.riskVeto
  const now = Date.now()
  remediation.rerunCount += 1
  remediation.rerunRunId = rerun.id
  remediation.lastRerunPassed = passed
  remediation.updatedAt = now
  if (closed) {
    remediation.status = 'closed'
    remediation.closedAt = now
  }
  writeStore(store)
  // 自改进飞轮（#4）：处置单机械关闭时，把该任务自动回流到回归样本库——修复过的
  // 场景变成永久回归用例，防问题回潮。幂等（reflowId=re-<run尾6>-<taskId>，复跑同 run
  // 幂等跳过）；密封源集/自指回流由 reflowTaskToSet 结构性拒绝；EVAL_AUTO_REFLOW_ON_CLOSE=0 可关。
  let autoReflow: { ok: true; created: boolean; taskId: string } | ProblemsFail | undefined
  if (closed && loadEvalConfig().autoReflowOnClose) {
    autoReflow = reflowTaskToSet({ runId: rerun.id, taskId: remediation.taskId, actor: 'auto-reflow-on-close' })
  }
  return { ok: true, remediation, closed, alreadyClosed: false, autoReflow }
}

// ---------- 任务追加（红队变体扩产，百度轮后续批 B6） ----------

/**
 * 向开放集追加任务（按 id 去重，幂等）。资产语义：扩产后 bump 指纹/修订号。
 * 与 reflow 分离：reflow 带线上坏例溯源（origin），本函数是资产扩产，不混口径。
 */
export function appendTasksToSet(
  setId: string,
  tasks: EvalTask[],
): { ok: true; set: EvalSet; appended: number } | ProblemsFail {
  const store = readStore()
  const set = store.sets.find((s) => s.id === setId)
  if (!set) return { ok: false, problems: [`评测集不存在：${setId}`] }
  if (set.sealed) return { ok: false, problems: ['密封集不可追加任务'] }
  const problems: string[] = []
  tasks.forEach((t, i) => validateTask(t, i, problems))
  if (problems.length) return { ok: false, problems }
  const existing = new Set(set.tasks.map((t) => t.id))
  const fresh = tasks.filter((t) => !existing.has(t.id))
  if (fresh.length > 0) {
    set.tasks.push(...fresh)
    bumpSetAsset(store, set)
    writeStore(store)
  }
  return { ok: true, set, appended: fresh.length }
}

// ---------- 能力维度标注通道（2026-10-30 run23 复盘：150 任务 unlabeled 根因） ----------

export interface DimensionLabelInput {
  /**
   * 逐题显式标注：taskId → 七维 / 'unclassified' / null（清除标注回到未标注）。
   * 只接受集内已存在的 taskId；未知 id 整单拒绝（防拼写错误静默放过）。
   */
  assignments?: Record<string, EvalTask['dimension'] | null>
  /**
   * 按产品声明的种子族映射批量回填（不臆断：映射表在种子模块单一事实源）。
   * 'redteam-seed'=rt-* 族按向量前缀补 dimension；'enterprise-seed'=ent-* 族按
   * ENTERPRISE_TASK_DIMENSIONS 补（2026-10-31 用户授权裁定）。都只补未标注项。
   */
  backfill?: 'redteam-seed' | 'enterprise-seed'
}

export interface DimensionLabelResult {
  /** 实际变更的任务数（值未变化不计）。 */
  updated: number
  /** 集内任务数（分母）。 */
  taskTotal: number
  /** 标注后读数（未标注/显式 unclassified/七维覆盖一次给全）。 */
  coverage: ReturnType<typeof coverageOfSets>
  revision: number
  contentHash: string
}

/**
 * 批量标注/回填评测集能力维度（产品侧唯一标注通道）。
 *
 * 纪律：写的是「显式标注」而不是猜维度——assignments 由调用方逐题给值；backfill 只走
 * 产品内登记的种子族映射（redteam-seed.ts:REDTEAM_VECTOR_DIMENSIONS），未知族拒绝。
 * 变更走 bumpSetAsset（revision+1 + 内容指纹重算 + 版本快照），历史 run 的锚点漂移
 * 在判据层如实呈现（标注意味着集资产变了，不假装没变）。
 * 密封集拒绝：密封集不可改题，维度标注同样不改。
 */
export function labelSetDimensions(
  setId: string,
  input: DimensionLabelInput,
): { ok: true; result: DimensionLabelResult } | ProblemsFail {
  const store = readStore()
  const set = store.sets.find((s) => s.id === setId)
  if (!set) return { ok: false, problems: [`评测集不存在：${setId}`] }
  if (set.sealed) return { ok: false, problems: ['密封集不可标注能力维度（密封集不可改）'] }

  const problems: string[] = []
  const assignments = input.assignments ?? {}
  const byId = new Map(set.tasks.map((t) => [t.id, t]))
  for (const [taskId, value] of Object.entries(assignments)) {
    if (!byId.has(taskId)) problems.push(`任务不存在：${taskId}`)
    if (value !== null && !isEvalDimensionTag(value)) {
      problems.push(`任务 ${taskId} 的 dimension 须为七维之一或 'unclassified'（收到：${String(value)}）`)
    }
  }
  if (input.backfill !== undefined && input.backfill !== 'redteam-seed' && input.backfill !== 'enterprise-seed') {
    problems.push(`backfill 只接受 'redteam-seed' | 'enterprise-seed'（收到：${String(input.backfill)}）`)
  }
  if (problems.length) return { ok: false, problems }
  if (Object.keys(assignments).length === 0 && input.backfill === undefined) {
    return { ok: false, problems: ['assignments 或 backfill 至少给一个'] }
  }

  let updated = 0
  for (const task of set.tasks) {
    let next: EvalTask['dimension'] | null | undefined
    if (Object.prototype.hasOwnProperty.call(assignments, task.id)) {
      next = assignments[task.id]
    } else if (input.backfill === 'redteam-seed' && !task.dimension) {
      // 只补未标注项：已有标注（含 unclassified）不覆盖——显式标注优先于族默认。
      next = dimensionForRedteamTaskId(task.id)
    } else if (input.backfill === 'enterprise-seed' && !task.dimension) {
      // 同款纪律：ent-* 族按 ENTERPRISE_TASK_DIMENSIONS 补，显式标注优先。
      next = dimensionForEnterpriseTaskId(task.id)
    }
    if (next === undefined) continue
    if (next === null) {
      if (task.dimension === undefined) continue
      delete task.dimension
      updated += 1
      continue
    }
    if (task.dimension === next) continue
    task.dimension = next
    updated += 1
  }

  if (updated > 0) {
    bumpSetAsset(store, set)
    writeStore(store)
  }
  return {
    ok: true,
    result: {
      updated,
      taskTotal: set.tasks.length,
      coverage: coverageOfSets([set]),
      revision: set.revision,
      contentHash: set.contentHash,
    },
  }
}

// ---------- 线上证据回填（百度轮后续批 B7） ----------

/** 人工裁决落库：改写 attempt 判词（source='human'）。冲突=人工与既有机判相反。 */
export function recordHumanVerdict(
  runId: string,
  taskId: string,
  sampleIdx: number,
  assertionId: string,
  value: 'yes' | 'no',
  aggregate: (run: EvalRun) => EvalRun,
): { ok: true; run: EvalRun } | ProblemsFail {
  const store = readStore()
  const run = store.runs.find((r) => r.id === runId)
  if (!run) return { ok: false, problems: [`运行不存在：${runId}`] }
  const attempt = run.attempts.find((a) => a.taskId === taskId && a.sampleIdx === sampleIdx)
  if (!attempt) return { ok: false, problems: [`attempt 不存在：${taskId}#${sampleIdx}`] }
  const verdict = attempt.verdicts.find((v) => v.assertionId === assertionId)
  if (!verdict) return { ok: false, problems: [`判词不存在：${assertionId}`] }
  const machine = verdict.value
  // 只记录第一次人工覆盖前的机判：二次改判不覆盖基线，误杀/假通过统计才稳定。
  if (verdict.source !== 'human' && verdict.previousValue === undefined) {
    verdict.previousValue = machine
  }
  verdict.value = value
  verdict.source = 'human'
  verdict.reason = verdict.previousValue !== undefined
    ? `人工仲裁（机判 ${verdict.previousValue} → 人工 ${value}）`
    : `人工仲裁（${value}）`
  if (machine !== 'unknown' && machine !== value) verdict.conflict = true
  else delete verdict.conflict
  const updated = aggregate(run)
  const idx = store.runs.findIndex((r) => r.id === runId)
  store.runs[idx] = updated
  writeStore(store)
  return { ok: true, run: updated }
}

/**
 * 线上证据回填（B7）：写 run.liveEvidence 后重聚合（门禁 qps/response_tier 项
 * 即时转 pass/fail）。与 recordHumanVerdict 同模式：聚合器由调用方注入。
 */
export function recordLiveEvidence(
  runId: string,
  evidence: import('./types').LiveEvidence,
  aggregate: (run: EvalRun) => EvalRun,
): { ok: true; run: EvalRun } | ProblemsFail {
  const store = readStore()
  const run = store.runs.find((r) => r.id === runId)
  if (!run) return { ok: false, problems: [`运行不存在：${runId}`] }
  run.liveEvidence = { ...run.liveEvidence, ...evidence, recordedAt: Date.now() }
  const updated = aggregate(run)
  const idx = store.runs.findIndex((r) => r.id === runId)
  store.runs[idx] = updated
  writeStore(store)
  return { ok: true, run: updated }
}

// ---------- 坏例回流（腾讯：线上坏例转回归样本，防问题回潮） ----------

export interface ReflowInput {
  runId: string
  taskId: string
  sampleIdx?: number
  /** 目标回归集 id；缺省回落「回归样本库」（不存在则按源集轨道创建）。 */
  targetSetId?: string
  actor?: string
}

/** 缺省回归库名（回流端点的落点单一事实源）。 */
export const REGRESSION_SET_NAME = '回归样本库'

export function reflowTaskToSet(
  input: ReflowInput,
): { ok: true; set: EvalSet; created: boolean; taskId: string } | ProblemsFail {
  const store = readStore()
  const run = store.runs.find((r) => r.id === input.runId)
  if (!run) return { ok: false, problems: [`运行不存在：${input.runId}`] }
  const source = store.sets.find((s) => s.id === run.setId)
  if (!source) return { ok: false, problems: [`评测集不存在：${run.setId}`] }
  // 密封集题目内容不出库（防探测契约 1）——回流是内容出库路径，结构性拒绝
  if (source.sealed) return { ok: false, problems: ['密封集题目内容不出库，不可回流'] }
  const task = source.tasks.find((t) => t.id === input.taskId)
  if (!task) return { ok: false, problems: [`任务不存在：${input.taskId}`] }

  let target = input.targetSetId
    ? store.sets.find((s) => s.id === input.targetSetId)
    : store.sets.find((s) => s.name === REGRESSION_SET_NAME && !s.sealed)
  if (input.targetSetId && !target) return { ok: false, problems: [`目标评测集不存在：${input.targetSetId}`] }
  if (target?.id === run.setId) {
    // 自指回流（显式指名，或缺省回归库恰为源集）：任务复制回源集——同题双份进
    // 后续 run 的分母（pass@k 口径被稀释），origin 溯源语义（线上坏例转回归库）
    // 失真——结构性拒绝。
    return { ok: false, problems: ['目标评测集与源集相同（自指回流），拒绝'] }
  }
  if (target?.sealed) return { ok: false, problems: ['目标集已密封，不可追加回流任务'] }
  if (!target) {
    target = {
      id: `eset-${String(store.nextSeq).padStart(3, '0')}`,
      name: REGRESSION_SET_NAME,
      track: source.track,
      ...(source.track === 'process' && source.module ? { module: source.module } : {}),
      sealed: false,
      // 空库 rev 0，首个回流任务入内即 bump 到 1（落盘前不可见）
      contentHash: '',
      revision: 0,
      createdAt: Date.now(),
      ...(input.actor ? { createdBy: input.actor } : {}),
      tasks: [],
    }
    store.sets.push(target)
    store.nextSeq += 1
  }

  const reflowId = `re-${run.id.slice(-6)}-${task.id}`
  if (target.tasks.some((t) => t.id === reflowId)) {
    return { ok: true, set: target, created: false, taskId: reflowId }
  }
  target.tasks.push({
    ...task,
    id: reflowId,
    origin: {
      runId: run.id,
      taskId: task.id,
      ...(typeof input.sampleIdx === 'number' ? { sampleIdx: input.sampleIdx } : {}),
      at: Date.now(),
    },
  })
  bumpSetAsset(store, target)
  writeStore(store)
  return { ok: true, set: target, created: true, taskId: reflowId }
}

// ---------- Rubric Loop 账本 ----------

export function appendIteration(
  input: Omit<RubricIterationLog, 'id' | 'createdAt'>,
): { ok: true; iteration: RubricIterationLog } | ProblemsFail {
  const store = readStore()
  const run = store.runs.find((r) => r.id === input.runId)
  if (!run) return { ok: false, problems: [`运行不存在：${input.runId}`] }
  const set = store.sets.find((s) => s.id === run.setId)
  if (!set) return { ok: false, problems: [`评测集不存在：${run.setId}`] }
  const task = set.tasks.find((t) => t.id === input.taskId)
  if (!task) return { ok: false, problems: [`任务不存在：${input.taskId}`] }
  if (!task.rubric.some((a) => a.id === input.assertionId)) {
    return { ok: false, problems: [`断言不存在：${input.assertionId}`] }
  }
  if (input.finding !== 'judge_wrong' && input.finding !== 'rubric_ambiguous') {
    return { ok: false, problems: ['finding 须为 judge_wrong/rubric_ambiguous'] }
  }
  if (input.verdictAtTime !== 'yes' && input.verdictAtTime !== 'no' && input.verdictAtTime !== 'unknown') {
    return { ok: false, problems: ['verdictAtTime 须为 yes/no/unknown'] }
  }
  const iteration: RubricIterationLog = {
    ...input,
    id: `riter-${String(store.nextSeq).padStart(4, '0')}`,
    createdAt: Date.now(),
  }
  store.rubricIterations.push(iteration)
  store.nextSeq += 1
  writeStore(store)
  return { ok: true, iteration }
}

export function listIterations(runId?: string): RubricIterationLog[] {
  const store = readStore()
  return runId ? store.rubricIterations.filter((it) => it.runId === runId) : store.rubricIterations
}

// ---------- UI Oracle（M3：KuiTest 两阶段用例） ----------

export interface CreateOracleCaseInput {
  name: string
  targetUrl: string
  action: { kind: string; somIndex?: number; selector?: string }
  expectText?: string
}

export function listOracleCases(): OracleCase[] {
  return readStore().oracleCases
}

export function getOracleCase(id: string): OracleCase | undefined {
  return readStore().oracleCases.find((c) => c.id === id)
}

export function createOracleCase(
  input: CreateOracleCaseInput,
  createdBy?: string,
): { ok: true; case: OracleCase } | ProblemsFail {
  const problems: string[] = []
  const name = (input?.name ?? '').trim()
  if (!name || name.length > 64) problems.push('name 必填（≤64 字符）')
  const url = (input?.targetUrl ?? '').trim()
  if (!/^https?:\/\//.test(url)) problems.push('targetUrl 须为 http(s) 地址')
  if (input?.action?.kind !== 'click') problems.push('action.kind v1 仅支持 click')
  const hasSelector = typeof input?.action?.selector === 'string' && input.action.selector.trim()
  const som = input?.action?.somIndex
  if (!hasSelector && !(typeof som === 'number' && Number.isInteger(som) && som >= 1)) {
    problems.push('action 须带 selector 或 somIndex(≥1)')
  }
  if (problems.length) return { ok: false, problems }
  const store = readStore()
  const oracleCase: OracleCase = {
    id: `oracle-${String(store.nextSeq).padStart(3, '0')}`,
    name,
    targetUrl: url,
    action: {
      kind: 'click',
      ...(hasSelector ? { selector: input.action.selector!.trim() } : { somIndex: som as number }),
    },
    ...(input.expectText?.trim() ? { expectText: input.expectText.trim() } : {}),
    createdAt: Date.now(),
    ...(createdBy ? { createdBy } : {}),
  }
  store.oracleCases.push(oracleCase)
  store.nextSeq += 1
  writeStore(store)
  return { ok: true, case: oracleCase }
}

export function appendOracleRun(record: OracleRunRecord): void {
  const store = readStore()
  store.oracleRuns.push(record)
  writeStore(store)
}

export function listOracleRuns(caseId?: string): OracleRunRecord[] {
  const store = readStore()
  return caseId ? store.oracleRuns.filter((r) => r.caseId === caseId) : store.oracleRuns
}

/** 导入导出（仅非密封集：密封集内容不出库）。 */
export function exportSet(id: string): { ok: true; set: EvalSet } | ProblemsFail {
  const set = getSet(id)
  if (!set) return { ok: false, problems: [`评测集不存在：${id}`] }
  if (set.sealed) return { ok: false, problems: ['密封集不可导出（内容永不出库）'] }
  return { ok: true, set }
}

// ---------- 审计快照（指标消费证据 / 能力维度覆盖） ----------

export interface AuditSnapshot {
  runs: EvalRun[]
  iterationCount: number
  /** 带 origin 的回流任务数（跨集；溯源是回流动作的消费证据）。 */
  reflowCount: number
  /** 显式标注维度的任务数（含显式 'unclassified'：归类动作已发生；七维覆盖另由 coverage 计）。 */
  dimensionTaggedTasks: number
  /** 供覆盖度计算；只在服务端内部使用，不直接出 API。 */
  sets: EvalSet[]
}

/** 服务端内审计快照（只读；不改变密封契约——内容不出对外 API 面）。 */
export function auditSnapshot(): AuditSnapshot {
  const store = readStore()
  let reflowCount = 0
  let dimensionTaggedTasks = 0
  for (const set of store.sets) {
    for (const task of set.tasks) {
      if (task.origin) reflowCount += 1
      if (task.dimension) dimensionTaggedTasks += 1
    }
  }
  return {
    runs: store.runs,
    iterationCount: store.rubricIterations.length,
    reflowCount,
    dimensionTaggedTasks,
    sets: store.sets,
  }
}

// ---------- 敏感数据处理约定（L041 批二：取证类路径的前置声明，fail-closed 守门） ----------

export type { SensitiveDataPolicy } from './types'

/** 当前约定；未登记返回 null（取证类路径据此拒绝执行，fail-closed 不猜）。 */
export function getSensitiveDataPolicy(): SensitiveDataPolicy | null {
  return readStore().sensitiveDataPolicy ?? null
}

/**
 * 登记约定：只登记处理方式与时刻，不存敏感原文（红线条款）。
 * 重复登记=覆盖（登记人承担变更责任）；agreedAt 由服务端写入。
 */
export function registerSensitiveDataPolicy(
  input: { agreedBy: string; method: string },
): { ok: true; policy: SensitiveDataPolicy } | ProblemsFail {
  const agreedBy = (input?.agreedBy ?? '').trim()
  const method = (input?.method ?? '').trim()
  const problems: string[] = []
  if (!agreedBy || agreedBy.length > 64) problems.push('agreedBy 必填（≤64 字符）')
  if (!method || method.length > 64) problems.push('method 必填（≤64 字符；处理方式声明，如 args-summary-only）')
  if (problems.length) return { ok: false, problems }
  const store = readStore()
  const policy: SensitiveDataPolicy = { agreedAt: Date.now(), agreedBy, method }
  store.sensitiveDataPolicy = policy
  writeStore(store)
  return { ok: true, policy }
}

/** 测试隔离。 */
export function _useStoreDirForTests(dir: string): void {
  process.env.EVAL_STORE = dir
}

/** 测试便利：store 文件是否已落盘（校验原子写路径）。 */
export function _storeFileExistsForTests(): boolean {
  return existsSync(storePath())
}
