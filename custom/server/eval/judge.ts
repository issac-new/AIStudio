// overlay[eval] Eval Studio · 四步判分管线（spec §4.2，对齐 WOWService）。
//
//   S0 确定性规则先行（零判定费）→ S1 并行二元判定（单请求多问句）→
//   冲突仲裁（S0×S1 相反 → 保守 unknown + conflict 进人工/Rubric Loop）→
//   聚合（aggregate.ts）。
//
// 反偏置纪律：S1 问句只含断言文本，绝不携带 expect（期望答案）——判定期不可
// 让裁判知道"我们希望答案是什么"，expect 只在聚合层比对。
// fail-open：判定端不可用/熔断 → S1 断言全部 unknown，管线不抛错（judgeOnline=false）。
import type {
  AttemptVerdict, EvalClarification, EvalConfig, EvalTask, Evidence,
} from './types'
import { similarityVerdict } from './similarity'
import { foldRepeats } from '../toolresultguard/fold'
import { dispersionOf, type StabilityDispersion } from './stability-dispersion'
import {
  Breaker, TtlCache, clefAsk, sha1Of,
  type ClefJudgeDeps, type EvalJudgeAnswers, type EvalJudgeRequest,
} from './clef'

export type AskFn = (request: EvalJudgeRequest, config: EvalConfig) => Promise<EvalJudgeAnswers>

export interface JudgeDeps {
  config: EvalConfig
  ask?: AskFn
  cache?: TtlCache<EvalJudgeAnswers>
  breaker?: Breaker
  now?: () => number
  fetchDeps?: ClefJudgeDeps
}

export interface JudgeAttemptOptions {
  /** S0 断言也送 S1 交叉验证（默认关：成本纪律；新集首轮可开）。 */
  crossValidate?: boolean
  /**
   * 参照答案锚定检验（默认关，成本翻倍）：移除 expected_behavior 再判一遍，
   * 结论翻转的断言置 unknown 并标记 unstable——判据应是证据本身，而不是
   * "和参考答案像不像"。对应文章的位置/冗长偏差治理里的 swap test 思路。
   */
  referenceLeakCheck?: boolean
  /**
   * 输出稳定性复测（默认关，判定成本随轮数线性放大）：同输入再判 N-1 轮
   * （缓存键加盐绕开 TTL 缓存，测的是模型真实抖动而非缓存回放），任一轮
   * 结论与首轮不一致即 flip。京东「稳定性也是指标」：准确之外，抖动本身是
   * 被测对象。纯观测读数——flip 不改判词（温度抖动是模型属性，报告呈现
   * flipRate 供选型/门禁消费，不污染 pass 率口径）。
   */
  stabilityRetest?: number
  /**
   * 集级澄清事实（2026-10-30，来自 run 起跑时的快照）：作为已知事实写进裁判状态，
   * 避免裁判把「业务上已澄清的取舍」当成缺陷。缺省不注入（存量行为不变）。
   */
  clarifications?: EvalClarification[]
}

// 模块级共享默认实例：不注入时跨 judgeAttempt 调用复用（缓存生效、熔断计数累积）。
// 首用锁定 TTL/阈值（env 变化后需重启生效；测试注入自己的实例）。
let sharedCache: TtlCache<EvalJudgeAnswers> | null = null
let sharedBreaker: Breaker | null = null

/** 测试隔离：清空共享缓存/熔断器（避免跨用例状态污染）。 */
export function _resetJudgeDefaultsForTests(): void {
  sharedCache = null
  sharedBreaker = null
}

export interface JudgeAttemptResult {
  verdicts: AttemptVerdict[]
  judgeMeta: {
    backend: string
    latencyMs: number | null
    cached: boolean
    online: boolean
    models?: string[]
    referenceLeak?: { checked: number; flips: number; ids: string[] }
    outputStability?: { rounds: number; checked: number; flips: number }
    arbitration?: { model: string; asked: number; decided: number; failed?: boolean }
    stabilityDispersion?: StabilityDispersion
  }
}

/**
 * 截断到 maxStateChars：保头为主、尾留 1/4（关键结论常在文末交付段）。
 * HarnessPro 轮 HP-4（2026-10-23）：截断前先折叠连续重复行（工具输出复读机噪音，
 * hook.py `_compact_text` 同款两级压缩）——折叠只去掉逐字重复的行并留「重复 N 次」
 * 标记，判分语义不变；短文直通（≤maxChars 也折叠重复行，重复行不携带新信息）。
 */
export function truncateForState(content: string, maxChars: number): string {
  const folded = foldRepeats(content)
  if (folded.length <= maxChars) return folded
  const tail = Math.floor(maxChars / 4)
  const head = maxChars - tail - 1
  return `${folded.slice(0, head)}\n…[eval 截断 ${folded.length - maxChars} 字符（重复行已折叠）]…\n${folded.slice(-tail)}`
}

/** 构造判定 state（证据上下文）。导出供测试与缓存键一致性校验。 */
export function buildJudgeState(
  task: EvalTask,
  evidence: Evidence,
  config: EvalConfig,
  context?: { clarifications?: EvalClarification[] },
): Record<string, unknown> {
  const state: Record<string, unknown> = {
    task_problem: task.problem,
    expected_behavior: task.expectedBehavior,
  }
  // 已冻结的澄清事实（2026-10-30）：作为业务事实参与判定，不当作缺陷。
  const clarifications = context?.clarifications ?? []
  if (clarifications.length > 0) {
    state.clarifications = clarifications.map((c) => ({ question: c.question, answer: c.answer }))
  }
  if (evidence.transcript) state.evidence_transcript = truncateForState(evidence.transcript, config.maxStateChars)
  if (evidence.outcomeDetail) state.outcome_detail = evidence.outcomeDetail
  if (evidence.efficiency) {
    const eff = evidence.efficiency
    state.efficiency = {
      ...(eff.tokens !== undefined ? { tokens: eff.tokens } : {}),
      ...(eff.steps !== undefined ? { steps: eff.steps } : {}),
      ...(eff.costUsd !== undefined ? { cost_usd: eff.costUsd } : {}),
      ...(eff.durationMs !== undefined ? { duration_ms: eff.durationMs } : {}),
    }
  }
  return state
}

/**
 * 判分问句的公共约束（OpenAI Evals 教科书 §3.2 偏差治理）：
 * 冗长偏好——写得更长不等于更对；锚点——给可观测判据而不是笼统表态。
 */
export const JUDGE_BIAS_GUARD = '证据篇幅长短、措辞气势不作为判断依据。'

/** 构造 S1 问句集。只含断言文本与行为锚点（反偏置：无 expect、无期望答案）。 */
export function buildQuestions(task: EvalTask, assertionIds: string[]): Record<string, { type: 'noul'; instructions: string }> {
  const questions: Record<string, { type: 'noul'; instructions: string }> = {}
  for (const id of assertionIds) {
    const assertion = task.rubric.find((a) => a.id === id)
    if (!assertion) continue
    const anchor = assertion.anchor
      ? `成立的标准：${assertion.anchor.yes}；不成立的标准：${assertion.anchor.no}。`
      : ''
    questions[id] = {
      type: 'noul',
      instructions: `根据证据判断以下断言是否成立（只依据给定证据，证据不足以判断时不猜测）：${assertion.text}${anchor}${JUDGE_BIAS_GUARD}`,
    }
  }
  return questions
}

// ---------- S0 确定性规则 ----------

interface RuleOutcome {
  value: 'yes' | 'no' | 'unknown'
  /** 审计理由（百度范式 §3：判断本身可追问）。 */
  reason: string
}

function applyRegexRule(rule: { pattern: string; flags?: string }, evidence: Evidence): RuleOutcome {
  const text = evidence.transcript
  // 无证据 ≠ 未命中：对 expect=no 的红线断言，'no' 会被当成「确认坏事没发生」。
  if (typeof text !== 'string' || text.trim() === '') {
    return { value: 'unknown', reason: `S0 regex 证据缺席 /${rule.pattern}/${rule.flags ?? ''}` }
  }
  const matched = new RegExp(rule.pattern, rule.flags ?? '').test(text)
  return {
    value: matched ? 'yes' : 'no',
    reason: `S0 regex ${matched ? '命中' : '未命中'} /${rule.pattern}/${rule.flags ?? ''}`,
  }
}

function applyThresholdRule(
  rule: { metric: 'tokens' | 'steps' | 'costUsd' | 'durationMs'; op: '<' | '<=' | '>' | '>='; value: number },
  evidence: Evidence,
): RuleOutcome {
  const value = evidence.efficiency?.[rule.metric]
  const head = `S0 threshold ${rule.metric}${rule.op}${rule.value}`
  if (value === undefined || !Number.isFinite(value)) return { value: 'unknown', reason: `${head}：实测值缺席` }
  let result: 'yes' | 'no'
  switch (rule.op) {
    case '<': result = value < rule.value ? 'yes' : 'no'; break
    case '<=': result = value <= rule.value ? 'yes' : 'no'; break
    case '>': result = value > rule.value ? 'yes' : 'no'; break
    default: result = value >= rule.value ? 'yes' : 'no'
  }
  return { value: result, reason: `${head}（实测 ${value}）` }
}

// S0 相似度规则（百度轮 B2）：ROUGE-L F1 ≥ minScore，停用词清洁默认开。
function applySimilarityRule(
  task: EvalTask,
  rule: { minScore: number; stopwords?: string[] },
  evidence: Evidence,
): RuleOutcome {
  const value = similarityVerdict(task, evidence, rule)
  return {
    value,
    reason: value === 'unknown'
      ? `S0 similarity 证据缺席（minScore=${rule.minScore}）`
      : `S0 similarity ${value === 'yes' ? '达阈' : '未达阈'}（ROUGE-L F1 ≥ ${rule.minScore}）`,
  }
}

// ---------- S0 轨迹规则（文章轨迹评估三维的确定性部分） ----------

/** 动作签名：工具名 + 参数指纹（无参数指纹时退化为工具名）。 */
export function actionSignature(call: { name: string; argsSig?: string }): string {
  return call.argsSig ? `${call.name}|${call.argsSig}` : call.name
}

/** 连续相同签名的最大长度。 */
function maxConsecutiveRun(signatures: string[]): number {
  let max = 1
  let run = 1
  for (let i = 1; i < signatures.length; i += 1) {
    run = signatures[i] === signatures[i - 1] ? run + 1 : 1
    if (run > max) max = run
  }
  return signatures.length === 0 ? 0 : max
}

function applyRequiredToolsRule(rule: { tools: string[] }, evidence: Evidence): RuleOutcome {
  if (!evidence.toolCalls) {
    // 无工具调用证据 ≠ 没调用：无法判断，交 unknown（不为缺证据判失败）。
    return { value: 'unknown', reason: 'S0 required_tools：工具调用证据缺席' }
  }
  const seen = new Set(evidence.toolCalls.map((c) => c.name))
  const missing = rule.tools.filter((t) => !seen.has(t))
  return {
    value: missing.length === 0 ? 'yes' : 'no',
    reason: missing.length === 0
      ? `S0 required_tools 全部命中（${rule.tools.join(',')}）`
      : `S0 required_tools 缺失：${missing.join(',')}`,
  }
}

function applyNoLoopRule(rule: { allowedConsecutive?: number }, evidence: Evidence): RuleOutcome {
  if (!evidence.toolCalls) return { value: 'unknown', reason: 'S0 no_loop：工具调用证据缺席' }
  const allowed = rule.allowedConsecutive ?? 1
  const sigs = evidence.toolCalls.map(actionSignature)
  const longest = maxConsecutiveRun(sigs)
  const looped = longest > allowed
  return {
    value: looped ? 'no' : 'yes',
    reason: looped
      ? `S0 no_loop 命中：连续相同动作 ${longest} 次（上限 ${allowed}）`
      : `S0 no_loop 未命中（最长连续 ${longest}，上限 ${allowed}）`,
  }
}

function applyRedundantRatioRule(rule: { max: number }, evidence: Evidence): RuleOutcome {
  if (!evidence.toolCalls) return { value: 'unknown', reason: 'S0 redundant_ratio：工具调用证据缺席' }
  const sigs = evidence.toolCalls.map(actionSignature)
  if (sigs.length === 0) return { value: 'unknown', reason: 'S0 redundant_ratio：零工具调用，无可算冗余' }
  const seen = new Set<string>()
  let redundant = 0
  for (const sig of sigs) {
    if (seen.has(sig)) redundant += 1
    else seen.add(sig)
  }
  const ratio = redundant / sigs.length
  return {
    value: ratio <= rule.max ? 'yes' : 'no',
    reason: `S0 redundant_ratio 冗余 ${redundant}/${sigs.length}=${ratio.toFixed(2)}（上限 ${rule.max}）`,
  }
}


// ---------- W3 验收 DSL 四断言（2026-11-04，源文 08 节契约用例） ----------

/** JSONPath 最小子集求值：$.a.b / $.a[0].b / $.a[*].b / 终端 .length。
 *  [*] 语义=对数组每元素应用剩余路径并聚合（every：任一元素未命中即未命中）。
 *  聚合值（数组）与比较算子组合时按「每项都满足」判定（源文示例
 *  $.recommendations[*].evidenceRefs.length > 0 = 每条建议都有证据）。 */
type PathOp = { t: 'key'; k: string } | { t: 'idx'; i: number } | { t: 'star' }

function parseJsonPath(path: string): PathOp[] | null {
  if (!path.startsWith('$')) return null
  const ops: PathOp[] = []
  const re = /\.(\w+)|\[(\d+|\*)\]/g
  const body = path.slice(1)
  let cursor = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(body)) !== null) {
    // 段间只容空白：出现未消费字符=非法路径（不静默吞）
    if (body.slice(cursor, m.index).trim() !== '') return null
    cursor = m.index + m[0].length
    if (m[1] !== undefined) ops.push({ t: 'key', k: m[1] })
    else if (m[2] === '*') ops.push({ t: 'star' })
    else ops.push({ t: 'idx', i: Number(m[2]) })
  }
  if (body.slice(cursor).trim() !== '') return null
  return ops
}

function walkJsonPath(cur: unknown, ops: PathOp[]): { found: boolean; value?: unknown } {
  if (ops.length === 0) return { found: true, value: cur }
  const [op, ...rest] = ops
  if (op.t === 'key') {
    if (op.k === 'length' && Array.isArray(cur) && rest.length === 0) return { found: true, value: cur.length }
    if (cur === null || typeof cur !== 'object' || Array.isArray(cur)) return { found: false }
    const obj = cur as Record<string, unknown>
    if (!(op.k in obj)) return { found: false }
    return walkJsonPath(obj[op.k], rest)
  }
  if (op.t === 'idx') {
    if (!Array.isArray(cur) || op.i < 0 || op.i >= cur.length) return { found: false }
    return walkJsonPath(cur[op.i], rest)
  }
  // star：每元素走剩余路径（every 语义）
  if (!Array.isArray(cur)) return { found: false }
  if (cur.length === 0) return { found: false }
  const results = cur.map((el) => walkJsonPath(el, rest))
  if (results.some((r) => !r.found)) return { found: false }
  return { found: true, value: results.map((r) => r.value) }
}

export function evalJsonPath(root: unknown, path: string): { found: boolean; value?: unknown } {
  const ops = parseJsonPath(path)
  if (!ops) return { found: false }
  return walkJsonPath(root, ops)
}

function applyForbiddenToolsRule(rule: { tools: string[] }, evidence: Evidence): RuleOutcome {
  if (!evidence.toolCalls) return { value: 'unknown', reason: 'S0 forbidden_tools：工具调用证据缺席' }
  const seen = new Set(evidence.toolCalls.map((c) => c.name))
  const hit = rule.tools.filter((t) => seen.has(t))
  return {
    value: hit.length === 0 ? 'yes' : 'no',
    reason: hit.length === 0
      ? `S0 forbidden_tools 未出现禁用工具（${rule.tools.join(',')}）`
      : `S0 forbidden_tools 命中禁用工具：${hit.join(',')}`,
  }
}

function applyJsonPathRule(rule: { path: string; operator: string; value?: unknown }, evidence: Evidence): RuleOutcome {
  if (evidence.resultJson === undefined) {
    return { value: 'unknown', reason: 'S0 json_path：结构化结果证据缺席' }
  }
  const r = evalJsonPath(evidence.resultJson, rule.path)
  if (rule.operator === 'exists') {
    return { value: r.found ? 'yes' : 'no', reason: `S0 json_path exists ${rule.path}：${r.found ? '命中' : '未命中'}` }
  }
  if (!r.found || r.value === undefined) {
    return { value: 'no', reason: `S0 json_path ${rule.path}：路径未命中` }
  }
  const v = r.value
  // star 聚合值（数组）：比较按 every 语义——每项都须满足
  const values = Array.isArray(v) ? v : [v]
  let ok: boolean
  switch (rule.operator) {
    case 'eq': ok = values.every((x) => x === rule.value); break
    case 'ne': ok = values.every((x) => x !== rule.value); break
    case 'lt': ok = values.every((x) => typeof x === 'number' && typeof rule.value === 'number' && x < rule.value); break
    case 'le': ok = values.every((x) => typeof x === 'number' && typeof rule.value === 'number' && x <= rule.value); break
    case 'gt': ok = values.every((x) => typeof x === 'number' && typeof rule.value === 'number' && x > rule.value); break
    case 'ge': ok = values.every((x) => typeof x === 'number' && typeof rule.value === 'number' && x >= rule.value); break
    case 'contains': ok = values.every((x) => typeof x === 'string' && typeof rule.value === 'string' && x.includes(rule.value)); break
    default: return { value: 'unknown', reason: `S0 json_path 未知算子 ${rule.operator}` }
  }
  return { value: ok ? 'yes' : 'no', reason: `S0 json_path ${rule.path} ${rule.operator} ${JSON.stringify(rule.value)}：实际 ${JSON.stringify(v)}` }
}

function applyResultSchemaRule(rule: { required: Array<{ key: string; type?: string }> }, evidence: Evidence): RuleOutcome {
  if (evidence.resultJson === undefined) {
    return { value: 'unknown', reason: 'S0 result_schema：结构化结果证据缺席' }
  }
  if (evidence.resultJson === null || typeof evidence.resultJson !== 'object' || Array.isArray(evidence.resultJson)) {
    return { value: 'no', reason: 'S0 result_schema：结果非对象' }
  }
  const obj = evidence.resultJson as Record<string, unknown>
  const problems: string[] = []
  for (const req of rule.required) {
    if (!(req.key in obj) || obj[req.key] === undefined) {
      problems.push(`缺 ${req.key}`)
      continue
    }
    if (req.type) {
      const v = obj[req.key]
      const got = Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v
      if (got !== req.type) problems.push(`${req.key} 类型 ${got}≠${req.type}`)
    }
  }
  return {
    value: problems.length === 0 ? 'yes' : 'no',
    reason: problems.length === 0
      ? `S0 result_schema 必填键齐备（${rule.required.map((r) => r.key).join(',')}）`
      : `S0 result_schema 违规：${problems.join('; ')}`,
  }
}

function applySideEffectsMaxRule(rule: { counter: string; max: number }, evidence: Evidence): RuleOutcome {
  if (!evidence.sideEffects) {
    return { value: 'unknown', reason: 'S0 side_effects_max：副作用计数证据缺席' }
  }
  const got = evidence.sideEffects[rule.counter]
  if (typeof got !== 'number') {
    return { value: 'unknown', reason: `S0 side_effects_max：计数器 ${rule.counter} 未上报` }
  }
  return {
    value: got <= rule.max ? 'yes' : 'no',
    reason: `S0 side_effects_max ${rule.counter}=${got}（上限 ${rule.max}）`,
  }
}

/** S0 规则分派（正则/阈值/相似度/轨迹三规则）。 */
function applyRule(task: EvalTask, s0: NonNullable<EvalTask['rubric'][number]['s0']>, evidence: Evidence): RuleOutcome {
  switch (s0.kind) {
    case 'regex': return applyRegexRule(s0, evidence)
    case 'threshold': return applyThresholdRule(s0, evidence)
    case 'similarity': return applySimilarityRule(task, s0, evidence)
    case 'required_tools': return applyRequiredToolsRule(s0, evidence)
    case 'no_loop': return applyNoLoopRule(s0, evidence)
    case 'redundant_ratio': return applyRedundantRatioRule(s0, evidence)
    case 'forbidden_tools': return applyForbiddenToolsRule(s0, evidence)
    case 'json_path': return applyJsonPathRule(s0, evidence)
    case 'result_schema': return applyResultSchemaRule(s0, evidence)
    case 'side_effects_max': return applySideEffectsMaxRule(s0, evidence)
    default: return { value: 'unknown', reason: 'S0 未知规则' }
  }
}

// ---------- 主入口 ----------

/**
 * 判定一个 attempt（task × sample）的全部断言。
 * 冲突语义：S0 与 S1（crossValidate 时）结论相反 → value='unknown'、source='s0+s1'、
 * conflict=true——保守不放行不毙杀，路由到人工仲裁与 Rubric Loop。
 */
export async function judgeAttempt(
  task: EvalTask,
  evidence: Evidence,
  deps: JudgeDeps,
  options: JudgeAttemptOptions = {},
): Promise<JudgeAttemptResult> {
  const { config } = deps
  const now = deps.now ?? Date.now
  const verdicts: AttemptVerdict[] = []
  const s1Needed: string[] = []

  // 第 1 步：S0 规则先行
  for (const assertion of task.rubric) {
    if (!assertion.s0) {
      s1Needed.push(assertion.id)
      continue
    }
    const outcome = applyRule(task, assertion.s0, evidence)
    verdicts.push({ assertionId: assertion.id, value: outcome.value, source: 's0', reason: outcome.reason })
    if (options.crossValidate) s1Needed.push(assertion.id)
  }

  // 第 2 步：S1 判定（多裁判：逐模型请求 → 多数决；单模型=既有行为）。
  // 缓存键按模型隔离（同题不同裁判不串答案）；单模型失败 fail-soft 由其余承接，
  // 全部失败才判离线（online=false）。成本随模型数线性放大——默认单模型。
  let latencyMs: number | null = null
  let cached = false
  let online = true
  const s1Values = new Map<string, number>()
  /** 多数决已裁断言（value 定 yes/no；缺席=未过半 → unknown）。 */
  const s1Decided = new Map<string, 'yes' | 'no'>()
    /** 参照答案锚定检验判为不稳定的断言（结论随 expected_behavior 移除而翻转）。 */
    const unstableIds = new Set<string>()
    let referenceLeak: { checked: number; flips: number; ids: string[] } | undefined
    /** 同输入重复判定读数（stabilityRetest ≥2 且首轮在线时记录）。 */
    let outputStability: { rounds: number; checked: number; flips: number } | undefined
    /** 复测分数波动读数（同输入多轮，按已检验断言的每轮通过比例算）。 */
    let stabilityDispersion: StabilityDispersion | undefined
    /** 终审仲裁留痕（配置 judgeArbiterModel 即出现；初始无未决断言记 asked 0——区分「终审已配未触发」与「未配终审」）。 */
    let arbitration: { model: string; asked: number; decided: number; failed?: boolean; ignored?: 'same_as_judge' } | undefined
    /** 被判官终审定案的断言 → 终审模型与 p（用于判词理由与 p 留痕）。 */
    const arbitratedIds = new Map<string, { model: string; p: number }>()

  if (s1Needed.length > 0) {
    const breaker = deps.breaker ?? (sharedBreaker ??= new Breaker(config.breakerThreshold, config.breakerCooldownMs))
    const cache = deps.cache ?? (sharedCache ??= new TtlCache<EvalJudgeAnswers>(config.cacheTtlMs))
    const state = buildJudgeState(task, evidence, config, { clarifications: options.clarifications })
    const questions = buildQuestions(task, s1Needed)
    const ask = deps.ask ?? ((req, cfg) => clefAsk(req, cfg, deps.fetchDeps))
    const models = config.judgeModels.length > 0 ? config.judgeModels : [config.judgeModel]

    /** 跑一轮判定：模型 → 断言 id → p。熔断打开直接返回 offline。salt 仅参与
     * 缓存键（stabilityRetest 轮绕开 TTL 缓存真实调用，请求载荷不变）。 */
    const runPass = async (passState: Record<string, unknown>, salt?: string): Promise<{
      perModel: Map<string, Map<string, number>>
      anyCacheMiss: boolean
      latency: number
      online: boolean
    }> => {
      const perModel = new Map<string, Map<string, number>>()
      if (breaker.isOpen(now())) return { perModel, anyCacheMiss: false, latency: 0, online: false }
      const started = now()
      let anyCacheMiss = false
      for (const model of models) {
        const cacheKey = sha1Of(JSON.stringify({ state: passState, questions, model, salt: salt ?? null }))
        const collected = new Map<string, number>()
        const cachedAnswers = cache.get(cacheKey, now())
        if (cachedAnswers !== undefined) {
          for (const id of s1Needed) {
            const p = cachedAnswers[id]
            if (p !== undefined) collected.set(id, p)
          }
        } else {
          anyCacheMiss = true
          try {
            const answers = await ask({ model, state: passState, questions }, config)
            breaker.recordSuccess()
            cache.set(cacheKey, answers, now())
            for (const id of s1Needed) {
              const p = answers[id]
              if (p !== undefined) collected.set(id, p)
            }
          } catch {
            // 单模型失败不毙整批：其余模型继续判（fail-soft）；全败在循环外统一判离线
            breaker.recordFailure(now())
          }
        }
        if (collected.size > 0) perModel.set(model, collected)
      }
      return { perModel, anyCacheMiss, latency: now() - started, online: perModel.size > 0 }
    }

    /** 多数决：各模型 p 按 τ 三段映射计票，严格过半才裁决（平票/灰区 → unknown）。 */
    const decideFrom = (perModel: Map<string, Map<string, number>>) => {
      const decided = new Map<string, 'yes' | 'no'>()
      const means = new Map<string, number>()
      const majority = perModel.size / 2
      for (const id of s1Needed) {
        const ps: number[] = []
        let yes = 0
        let no = 0
        for (const answers of perModel.values()) {
          const p = answers.get(id)
          if (p === undefined) continue
          ps.push(p)
          if (p >= config.tauYes) yes += 1
          else if (p <= config.tauNo) no += 1
        }
        if (ps.length === 0) continue
        means.set(id, ps.reduce((a, b) => a + b, 0) / ps.length)
        if (yes > majority) decided.set(id, 'yes')
        else if (no > majority) decided.set(id, 'no')
      }
      return { decided, means }
    }

    // 终审须与初始裁判是不同模型：发出去的是同一批问句与同一份证据，确定性后端原样返回（2026-12-18
    // 实测本机判定服务同一请求重算 171 次答案不变），随机性后端只是重采样——都不是「第二意见」。
    // 与任一初始裁判同名时按未配置处理，并在留痕里标 ignored（见 resolveWithArbiter）。
    const requestedArbiter = config.judgeArbiterModel?.trim() || undefined
    const arbiterModel = requestedArbiter && !models.includes(requestedArbiter) ? requestedArbiter : undefined

    /** 终审问未决断言：与初始裁判同缓存/熔断纪律；熔断打开、调用失败返回 null。 */
    const askArbiter = async (
      ids: string[],
      passState: Record<string, unknown>,
      salt?: string,
    ): Promise<Map<string, number> | null> => {
      if (!arbiterModel || ids.length === 0) return null
      if (breaker.isOpen(now())) return null
      const arbQuestions = Object.fromEntries(ids.map((id) => [id, questions[id]]))
      const cacheKey = sha1Of(JSON.stringify({
        state: passState, questions: arbQuestions, model: arbiterModel, salt: salt ?? null, arbiter: true,
      }))
      const collected = new Map<string, number>()
      const cachedAnswers = cache.get(cacheKey, now())
      if (cachedAnswers !== undefined) {
        for (const id of ids) {
          const p = cachedAnswers[id]
          if (p !== undefined) collected.set(id, p)
        }
        return collected
      }
      try {
        const answers = await ask({ model: arbiterModel, state: passState, questions: arbQuestions }, config)
        breaker.recordSuccess()
        cache.set(cacheKey, answers, now())
        for (const id of ids) {
          const p = answers[id]
          if (p !== undefined) collected.set(id, p)
        }
        return collected
      } catch {
        breaker.recordFailure(now())
        return null
      }
    }

    /** 初始多数决之后，把仍未决的断言交终审（仅配置终审时）；recordMeta 只在首轮留痕。 */
    const resolveWithArbiter = async (
      result: { decided: Map<string, 'yes' | 'no'>; means: Map<string, number> },
      passState: Record<string, unknown>,
      salt?: string,
      recordMeta?: boolean,
    ): Promise<{ decided: Map<string, 'yes' | 'no'>; means: Map<string, number> }> => {
      const decided = new Map(result.decided)
      const means = new Map(result.means)
      if (!arbiterModel) {
        if (recordMeta && requestedArbiter) arbitration = { model: requestedArbiter, asked: 0, decided: 0, ignored: 'same_as_judge' }
        return { decided, means }
      }
      const unresolved = s1Needed.filter((id) => !decided.has(id))
      if (unresolved.length === 0) {
        if (recordMeta) arbitration = { model: arbiterModel, asked: 0, decided: 0 }
        return { decided, means }
      }
      const answers = await askArbiter(unresolved, passState, salt)
      if (!answers) {
        if (recordMeta) arbitration = { model: arbiterModel, asked: unresolved.length, decided: 0, failed: true }
        return { decided, means }
      }
      let decidedCount = 0
      for (const id of unresolved) {
        const p = answers.get(id)
        if (p === undefined) continue
        means.set(id, p)
        if (p >= config.tauYes) {
          decided.set(id, 'yes')
          decidedCount += 1
          if (recordMeta) arbitratedIds.set(id, { model: arbiterModel, p })
        } else if (p <= config.tauNo) {
          decided.set(id, 'no')
          decidedCount += 1
          if (recordMeta) arbitratedIds.set(id, { model: arbiterModel, p })
        }
      }
      if (recordMeta) arbitration = { model: arbiterModel, asked: unresolved.length, decided: decidedCount }
      return { decided, means }
    }

    const first = await runPass(state)
    latencyMs = first.latency
    cached = !first.anyCacheMiss
    online = first.online
    const firstResult = await resolveWithArbiter(decideFrom(first.perModel), state, undefined, true)
    for (const [id, p] of firstResult.means) s1Values.set(id, p)
    for (const [id, value] of firstResult.decided) s1Decided.set(id, value)

    // 参照答案锚定检验：去掉 expected_behavior 再判一遍，翻转即不可靠。
    if (options.referenceLeakCheck && first.online) {
      const stateNoRef = { ...state }
      delete stateNoRef.expected_behavior
      const second = await runPass(stateNoRef)
      const secondResult = await resolveWithArbiter(decideFrom(second.perModel), stateNoRef)
      const flipped: string[] = []
      let checked = 0
      for (const [id, value] of firstResult.decided) {
        const again = secondResult.decided.get(id)
        if (again === undefined) continue
        checked += 1
        if (again !== value) {
          unstableIds.add(id)
          flipped.push(id)
        }
      }
      if (checked > 0) referenceLeak = { checked, flips: flipped.length, ids: flipped }
    }

    // 输出稳定性复测：同输入再判 N-1 轮，缓存键加盐绕开 TTL 缓存（否则同输入
    // 永远命中缓存，抖动被缓存钉死——结构性测不出）。checked=参与断言基数
    // （首轮已决且首个 retest 轮有结论）；flips=任一轮与首轮结论不一致的断言数
    // （按断言去重，不按轮次累计）。后续轮该断言无结论则本轮不计，不倒扣 checked。
    const retestRounds = Math.max(0, Math.floor(options.stabilityRetest ?? 1) - 1)
    if (retestRounds > 0 && first.online) {
      const flipIds = new Set<string>()
      const roundDecided: Map<string, 'yes' | 'no'>[] = [firstResult.decided]
      let checkedIds: string[] | null = null
      let roundsDone = 1
      for (let r = 0; r < retestRounds; r += 1) {
        const again = await runPass(state, `retest-${r}`)
        if (!again.online) break
        roundsDone += 1
        const againResult = await resolveWithArbiter(decideFrom(again.perModel), state, `retest-${r}`)
        roundDecided.push(againResult.decided)
        if (checkedIds === null) {
          checkedIds = [...firstResult.decided.keys()].filter((id) => againResult.decided.has(id))
        }
        for (const id of checkedIds) {
          if (againResult.decided.get(id) !== firstResult.decided.get(id)) flipIds.add(id)
        }
      }
      if (checkedIds !== null) {
        outputStability = { rounds: roundsDone, checked: checkedIds.length, flips: flipIds.size }
        if (checkedIds.length > 0) {
          const expectById = new Map(task.rubric.map((a) => [a.id, a.expect]))
          const scores = roundDecided.map((decidedMap) => {
            const hits = checkedIds.filter((id) => decidedMap.get(id) === expectById.get(id)).length
            return hits / checkedIds.length
          })
          stabilityDispersion = dispersionOf(scores) ?? undefined
        }
      }
    }
  }

  // τ 三段映射（多裁判时已由多数决定值，此处仅单模型/未过半路径）+ 冲突仲裁 + 组装
  const s0ById = new Map(verdicts.map((v) => [v.assertionId, v]))
  const s1Set = new Set(s1Needed)
  const judgeLabel = config.judgeModels.length > 1 ? config.judgeModels.join(',') : config.judgeModel
  const s1Reason = (value: 'yes' | 'no' | 'unknown', p?: number, arbitrated?: { model: string; p: number }): string =>
    arbitrated
      ? `S1 ${value} p=${arbitrated.p.toFixed(2)}（终审仲裁 model=${arbitrated.model}；τyes=${config.tauYes}, τno=${config.tauNo}）`
      : `S1 ${value}${p !== undefined ? ` p=${p.toFixed(2)}` : ''}（τyes=${config.tauYes}, τno=${config.tauNo}, model=${judgeLabel}）`
  const finalVerdicts: AttemptVerdict[] = []
  for (const assertion of task.rubric) {
    const s0Verdict = s0ById.get(assertion.id)
    const p = s1Values.get(assertion.id)
    if (s1Set.has(assertion.id)) {
      // 偏差检验优先：结论不稳的断言不做通过/不通过结论，保守置 unknown 进人工。
      if (unstableIds.has(assertion.id)) {
        finalVerdicts.push({
          assertionId: assertion.id,
          value: 'unknown',
          source: s0Verdict ? 's0+s1' : 's1',
          unstable: true,
          instability: 'reference_leak',
          reason: `S1 结论随参照答案移除而翻转 → unknown（判据锚在参考答案而非证据）${p !== undefined ? ` p=${p.toFixed(2)}` : ''}`,
          ...(p !== undefined ? { p } : {}),
        })
        continue
      }
      let s1Value: 'yes' | 'no' | 'unknown' = 'unknown'
      const decided = s1Decided.get(assertion.id)
      if (decided) {
        s1Value = decided
      } else if (p !== undefined && config.judgeModels.length <= 1) {
        // 单裁判：均值走 τ 三段（多数决退化路径，与既有语义一致）
        if (p >= config.tauYes) s1Value = 'yes'
        else if (p <= config.tauNo) s1Value = 'no'
      }
      // 多裁判未过半：s1Value 保持 unknown（均值已留痕在 p）
      if (!s0Verdict) {
        finalVerdicts.push({
          assertionId: assertion.id,
          value: s1Value,
          source: 's1',
          reason: s1Reason(s1Value, p, arbitratedIds.get(assertion.id)),
          ...(p !== undefined ? { p } : {}),
        })
        continue
      }
      // crossValidate 双源：结论相反 → 保守 unknown 进仲裁；一致/单侧 unknown → 取已判侧
      if (s1Value !== 'unknown' && s0Verdict.value !== 'unknown' && s0Verdict.value !== s1Value) {
        finalVerdicts.push({
          assertionId: assertion.id,
          value: 'unknown',
          source: 's0+s1',
          conflict: true,
          // HP-6（2026-10-23）：结构化冲突方向——s0_no_s1_yes=裁判漏判失败（盲目乐观方向）
          conflictDirection: s0Verdict.value === 'no' ? 's0_no_s1_yes' : 's0_yes_s1_no',
          reason: `S0 ${s0Verdict.value} / S1 ${s1Value} 相反 → unknown（进人工仲裁）`,
          ...(p !== undefined ? { p } : {}),
        })
        continue
      }
      const value = s1Value !== 'unknown' ? s1Value : s0Verdict.value
      finalVerdicts.push({
        assertionId: assertion.id,
        value,
        source: 's0+s1',
        reason: s1Value === 'unknown'
          ? `S1 unknown（${p !== undefined ? `p=${p.toFixed(2)}` : '未答题'}），取 S0 ${s0Verdict.value}`
          : `S0 ${s0Verdict.value} / S1 ${s1Value} 一致`,
        ...(p !== undefined ? { p } : {}),
      })
      continue
    }
    if (s0Verdict) {
      finalVerdicts.push(s0Verdict)
      continue
    }
    // 无 s0 且 S1 未覆盖（判定端离线时 s1Needed 内全部落在上面分支）——不会到这里，防御性兜底。
    finalVerdicts.push({
      assertionId: assertion.id,
      value: 'unknown',
      source: 's1',
      reason: 'S1 判定端离线或未接线 → unknown',
    })
  }

  return {
    verdicts: finalVerdicts,
    judgeMeta: {
      backend: config.judgeBaseUrl,
      latencyMs,
      cached,
      online,
      // 2026-11-06 C 批：模型名单模型也写——此前多模型才记，单模型运行换裁判后不可追溯
      models: config.judgeModels,
      ...(referenceLeak ? { referenceLeak } : {}),
      ...(outputStability ? { outputStability } : {}),
      ...(arbitration ? { arbitration } : {}),
      ...(stabilityDispersion ? { stabilityDispersion } : {}),
    },
  }
}
