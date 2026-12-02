// custom/server/friction/service.ts
// Task 7：端到端编排（runAnalysis / getAnalysis）与 team/ 正本定位（locateCanonical）。
// 编排顺序（task-7 简报固定）：确认授权 → 会话数上限 → analysisKey（终态存档幂等重放 + 租约）
// → 归属读取 → 逐会话 buildTurns → 60 轮上限 → 生成 → E 门/推进条件（pool=同批全部候选）
// → 无候选直接完成 → 独立复核 → 去重 → 知识写入或 draft 提案 → 保存统计 → 释放租约。
// 纪律：
//   - 失败先落 failed 存档再抛带 analysisId 的 HTTP 形错误（变异探针锚点：删 failed 落档
//     则「失败可查」测试必须 FAIL）；
//   - 存档只装数量统计与结构化 outputs，不装用户正文/模型原始响应；
//   - 全部外部依赖可注入（测试 stub），生产缺省走真实现 + 配置化根（config.ts env 单点）。
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { hermesHome, underWebUi } from '../lib/paths'
import { loadEvalConfig } from '../eval/types'
import type { EvalConfig } from '../eval/types'
import { identityOf, loadFrictionConfig } from './config'
import {
  acquireLease,
  analysisKey,
  getAnalysisRecord,
  releaseLease,
  saveAnalysis,
} from './analysis-store'
import { classifyDuplicate, indexKnowledge } from './dedup'
import { writeKnowledgeCandidate } from './knowledge-store'
import { generateFrictionDraft } from './model-client'
import { evaluatePromotion } from './promotion'
import { reviewDrafts } from './review'
import { readSelectedMessages, type FrictionActor } from './source'
import { buildTurns } from './turns'
import { createFrictionProposal, isLegalRuntimeTarget } from './proposals'
import type {
  AnalysisOutputEntry,
  AnalysisRecord,
  AssetCandidateDraft,
  AssetKind,
  CanonicalPatch,
  ConversationTurn,
  FrictionConfig,
  GenerationResult,
  InterventionType,
  ProblemLayer,
  ReviewOutcome,
  SessionSource,
  SourceMessage,
  TurnAssessment,
} from './types'

// ---------- 输入与依赖 ----------

export interface RunAnalysisInput {
  actor: FrictionActor
  source: SessionSource
  profile?: string | null
  /** 要分析的会话引用；revision 参与 analysisId（来源版本锚）。 */
  sessions: Array<{ sessionId: string; revision?: number }>
  /** 显式授权闸：只有字面 true 才放行模型调用（fail-closed）。 */
  confirmModelUse?: boolean
  /** 时刻毫秒（测试确定性用）；缺省取当前时刻。 */
  nowMs?: number
}

export interface RunAnalysisDeps {
  readMessages?: typeof readSelectedMessages
  generate?: typeof generateFrictionDraft
  review?: typeof reviewDrafts
  evaluate?: typeof evaluatePromotion
  classify?: typeof classifyDuplicate
  writeKnowledge?: typeof writeKnowledgeCandidate
  createProposal?: typeof createFrictionProposal
  locateCanonical?: typeof locateCanonical
  indexKnowledge?: typeof indexKnowledge
  /** 存档根；缺省 underWebUi('friction') */
  storeRoot?: string
  /** 知识库根；缺省 join(hermesHome(), 'knowledge') */
  knowledgeRoot?: string
  /** 仓根（locateCanonical 探测 team/ 正本）；缺省 resolve(process.cwd()) */
  repoRoot?: string
  /** env 快照（config 单点 loadFrictionConfig 消费）；缺省 process.env */
  env?: NodeJS.ProcessEnv
  /** Eval 复核配置；缺省 loadEvalConfig() */
  evalConfig?: EvalConfig
}

// 带 HTTP 形状态的错误：controller 按 status/code/analysisId 映射响应。
function failError(status: number, code: string, message: string, analysisId?: string): Error {
  return Object.assign(new Error(message), { status, code, ...(analysisId ? { analysisId } : {}) })
}

// review_rejected 的 422 错误对象（终审①修复）：计数从存档 outputs 实况统计，随 extra 交
// controller 组文案。混合评审（approved+rejected）时 approved 候选已写入（created:true），
// 文案不得谎称零写入；重试走终态幂等回放，不会重复写入。
// 计数单一事实源：n = created:true 条数（已写入）；m = action==='review_rejected' 条数（评审拒绝）。
export interface ReviewRejectedExtra {
  writtenCount: number
  rejectedCount: number
}

export function reviewRejectedError(record: AnalysisRecord): Error & {
  status: number
  code: string
  analysisId: string
  extra: ReviewRejectedExtra
} {
  const extra: ReviewRejectedExtra = {
    writtenCount: record.outputs.filter(o => o.created === true).length,
    rejectedCount: record.outputs.filter(o => o.action === 'review_rejected').length,
  }
  return Object.assign(new Error('独立复核未通过'), {
    status: 422,
    code: 'review_rejected',
    analysisId: record.analysisId,
    extra,
  })
}

// ---------- team/ 正本定位 ----------

export interface CanonicalLocation {
  /** 相对仓根的 team/ 正本路径；null=未能唯一定位（交 manual_target_required） */
  path: string | null
  /** 命中平铺形态 team/skills/<技能>/SKILL.md（proposals 词表只认嵌套两层，需转人工） */
  flat?: boolean
}

// 安全名与 proposals.ts 同口径（首字符字母数字，其余字母数字/下划线/连字符，≤64）。
const SAFE_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/

// 运行时技能目标反推技能名：全局 skills/<技能>/SKILL.md 与档案内 profiles/<档案>/skills/<技能>/SKILL.md。
function skillNameOf(path: string | null): string | null {
  if (!path) return null
  const global = new RegExp('^skills/([a-zA-Z0-9][a-zA-Z0-9_-]{0,63})/SKILL\\.md$').exec(path)
  if (global) return global[1]
  const inProfile = new RegExp('^profiles/[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}/skills/([a-zA-Z0-9][a-zA-Z0-9_-]{0,63})/SKILL\\.md$').exec(path)
  return inProfile ? inProfile[1] : null
}

/**
 * team/ 正本定位（混合层级实况）：team/skills/ 既有 <技能>/SKILL.md 平铺也有
 * <类别>/<技能>/SKILL.md 嵌套（apikey-image-gen 平铺、apple/apple-notes 嵌套）。
 * - system_prompt：探 team/profiles/<profile>/SOUL.md；
 * - skills：先探平铺（如实标 flat，调用方标 manual_target_required），再 readdir 一层类别目录
 *   探嵌套——多个或零个命中 → null 交 manual_target_required；
 * - 仓根防误配：team/profiles 目录不存在直接返回 null（cwd 误配时不猜正本）。
 */
export function locateCanonical(kind: AssetKind, path: string | null, profile: string | null, repoRoot: string): CanonicalLocation {
  const root = resolve(repoRoot)
  if (!existsSync(join(root, 'team', 'profiles'))) return { path: null }
  if (kind === 'system_prompt') {
    const name = (profile ?? '').trim()
    if (!SAFE_NAME_RE.test(name)) return { path: null }
    const rel = `team/profiles/${name}/SOUL.md`
    return existsSync(join(root, 'team', 'profiles', name, 'SOUL.md')) ? { path: rel } : { path: null }
  }
  if (kind === 'skills') {
    const skill = skillNameOf(path)
    if (!skill) return { path: null }
    const flatRel = `team/skills/${skill}/SKILL.md`
    if (existsSync(join(root, 'team', 'skills', skill, 'SKILL.md'))) return { path: flatRel, flat: true }
    let categories: string[]
    try {
      categories = readdirSync(join(root, 'team', 'skills'), { withFileTypes: true })
        .filter(d => d.isDirectory() && !d.isSymbolicLink())
        .map(d => d.name)
    } catch {
      return { path: null }
    }
    const hits = categories.filter(name => existsSync(join(root, 'team', 'skills', name, skill, 'SKILL.md')))
    if (hits.length !== 1) return { path: null }
    return { path: `team/skills/${hits[0]}/${skill}/SKILL.md` }
  }
  return { path: null }
}

// ---------- 统计 ----------

const INTERVENTION_AXES: readonly InterventionType[] = ['correction', 'supplementation', 'progression', 'none', 'unclassified']
const LAYER_AXES: readonly ProblemLayer[] = [
  'context', 'tool_capability', 'workflow', 'project_memory', 'evaluation_observability', 'constraint_recovery', 'unclassified',
]

function emptyAxes<T extends string>(axes: readonly T[]): Record<T, number> {
  return Object.fromEntries(axes.map(axis => [axis, 0])) as Record<T, number>
}

// 两轴独立计数：每条 assessment 在 intervention 轴计一次、在 layer 轴计一次；
// unclassified 只在原轴计一次，不做交叉因果推导（规格 §5）。
function countAssessments(assessments: TurnAssessment[]): {
  interventionCounts: Record<InterventionType, number>
  layerCounts: Record<ProblemLayer, number>
} {
  const interventionCounts = emptyAxes(INTERVENTION_AXES)
  const layerCounts = emptyAxes(LAYER_AXES)
  for (const assessment of assessments) {
    if (assessment.intervention in interventionCounts) interventionCounts[assessment.intervention] += 1
    if (assessment.layer in layerCounts) layerCounts[assessment.layer] += 1
  }
  return { interventionCounts, layerCounts }
}

// ---------- 运行时目标读取（fail-soft） ----------

// 运行时目标读不到传 null，让 proposals 层判 manual_target_required（不猜内容）。
function readRuntimeBase(runtimeRel: string | null): string | null {
  if (!runtimeRel) return null
  const file = join(hermesHome(), runtimeRel)
  if (!existsSync(file)) return null
  try { return readFileSync(file, 'utf8') } catch { return null }
}

function readCanonicalBase(repoRoot: string, canonicalRel: string | null): string | null {
  if (!canonicalRel) return null
  const file = join(resolve(repoRoot), canonicalRel)
  if (!existsSync(file)) return null
  try { return readFileSync(file, 'utf8') } catch { return null }
}

// ---------- 编排 ----------

/**
 * 端到端摩擦分析：一次请求 → 一份存档（幂等键 = analysisKey）。
 * 终态存档（completed/review_rejected）存在时直接回放，不重调模型；
 * failed/running（崩溃残档）覆盖重跑。任何中间失败先落 failed 存档再抛带 analysisId 的错误。
 */
export async function runAnalysis(input: RunAnalysisInput, deps: RunAnalysisDeps = {}): Promise<AnalysisRecord> {
  // ① 显式授权闸（fail-closed：只有字面 true 放行）
  if (input.confirmModelUse !== true) {
    throw failError(400, 'model_use_not_confirmed', '缺少显式模型使用确认（confirmModelUse 必须 === true）')
  }
  // ② 会话数上限（早于任何键计算与落档）
  const sessions = Array.isArray(input.sessions) ? input.sessions : []
  if (sessions.length === 0) {
    throw failError(400, 'invalid_sessions', 'sessions 必须是非空数组')
  }

  const evalConfig = deps.evalConfig ?? loadEvalConfig()
  const config: FrictionConfig = loadFrictionConfig(deps.env ?? process.env, evalConfig)
  const storeRoot = deps.storeRoot ?? underWebUi('friction')
  const knowledgeRoot = deps.knowledgeRoot ?? join(hermesHome(), 'knowledge')
  const repoRoot = deps.repoRoot ?? resolve(process.cwd())
  const readMessages = deps.readMessages ?? readSelectedMessages
  const generate = deps.generate ?? generateFrictionDraft
  const review = deps.review ?? reviewDrafts
  const evaluate = deps.evaluate ?? evaluatePromotion
  const classify = deps.classify ?? classifyDuplicate
  const writeKnowledge = deps.writeKnowledge ?? writeKnowledgeCandidate
  // 生产缺省走真 createFrictionProposal（其内部 createProposal 缺席时落到 workbench 真实现）
  const createProposal = deps.createProposal ?? createFrictionProposal
  const locate = deps.locateCanonical ?? locateCanonical
  const indexKb = deps.indexKnowledge ?? indexKnowledge
  const nowMs = input.nowMs ?? Date.now()
  const profile = input.profile ?? null

  if (sessions.length > config.maxSessions) {
    throw failError(400, 'too_many_sessions', `会话数 ${sessions.length} 超过上限 ${config.maxSessions}`)
  }

  // ③ 幂等键 + 租约（简报代码逐字的 analysisKey 输入域）
  const analysisId = analysisKey({
    actor: input.actor, source: input.source, profile, sessions, config,
  })
  // 终态存档幂等重放：completed/review_rejected 直接回放（重放零新增、generate 只调一次）
  const existing = getAnalysisRecord(storeRoot, analysisId)
  if (existing && (existing.status === 'completed' || existing.status === 'review_rejected')) {
    return existing
  }
  const lease = acquireLease(storeRoot, analysisId, nowMs)
  if (!lease.ok) {
    throw failError(409, 'analysis_in_progress', '同键分析仍在进行（租约未过期）', analysisId)
  }

  const runningRecord: AnalysisRecord = {
    analysisId,
    status: 'running',
    createdAt: nowMs,
    actorId: input.actor.id,
    source: input.source,
    profile,
    sessionCount: sessions.length,
    turnCount: 0,
    stats: { duplicateEvents: 0, noiseRows: 0, crossSessionRows: 0 },
    interventionCounts: emptyAxes(INTERVENTION_AXES),
    layerCounts: emptyAxes(LAYER_AXES),
    findings: {
      assessmentCount: 0, candidateCount: 0, promotedCount: 0,
      approvedCount: 0, reviewRejectedCount: 0, reviewUnknownCount: 0, draftCount: 0,
    },
    outputs: [],
    generator: identityOf(config.generator),
    reviewer: config.reviewer,
    rejectedCount: 0,
    reviewStatus: 'draft',
  }
  saveAnalysis(storeRoot, runningRecord)

  // 失败通道：落 failed 存档 + 抛带 analysisId 的原错误（保留 status/code）
  let turnCountSoFar = 0
  const failAndThrow = (error: unknown): never => {
    saveAnalysis(storeRoot, {
      ...runningRecord,
      status: 'failed',
      finishedAt: input.nowMs !== undefined ? input.nowMs : Date.now(),
      turnCount: turnCountSoFar,
    })
    const err = error instanceof Error ? error : new Error(String(error))
    throw Object.assign(err, { analysisId })
  }

  try {
    // ④ 归属读取（profile 名校验与授权在 source.ts 内部已做，这里只透传）
    const groups = await readMessages(input.actor, sessions, { source: input.source, profile })

    // ⑤ 逐会话 buildTurns（不把多会话消息扁平混入）；跨会话混入行由 turns.ts 折入 noiseRows
    const turns: ConversationTurn[] = []
    let duplicateEvents = 0
    let noiseRows = 0
    for (const group of groups) {
      const built = buildTurns(group.messages)
      turns.push(...built.turns)
      duplicateEvents += built.stats.duplicateEvents
      noiseRows += built.stats.noiseRows
    }
    turnCountSoFar = turns.length

    // ⑥ 轮数上限（先落 failed 存档再抛，带 analysisId）
    if (turns.length > config.maxTurns) {
      throw failError(400, 'too_many_turns', `对话轮数 ${turns.length} 超过上限 ${config.maxTurns}`, analysisId)
    }

    // ⑦ 生成（模型异常 → failed 存档 + 502 generation_failed）；apiKey 从 config 单点透传
    // 给生成端（终审②修复：生产通道此前永不带鉴权头，真实端点首调即 503）。
    let generation: GenerationResult
    try {
      generation = await generate(turns, config, { apiKey: config.generator.apiKey })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      throw failError(502, 'generation_failed', `生成端失败：${message}`, analysisId)
    }
    const assessments = generation.assessments
    const candidates = generation.candidates

    // ⑧ E 门/推进条件：逐候选晋升门，pool=同批全部候选（含未过门的，Task 4 contract）
    const promoted: AssetCandidateDraft[] = []
    const gateRejected: AssetCandidateDraft[] = []
    for (const candidate of candidates) {
      const evaluation = evaluate(candidate, assessments, candidates)
      if (evaluation.ok) promoted.push(candidate)
      else gateRejected.push(candidate)
    }

    const outputs: AnalysisOutputEntry[] = []
    const findings = {
      assessmentCount: assessments.length,
      candidateCount: candidates.length,
      promotedCount: promoted.length,
      approvedCount: 0,
      reviewRejectedCount: 0,
      reviewUnknownCount: 0,
      draftCount: 0,
    }

    // ⑨ 无通过候选 → 零评审调用直接完成（Task 3 contract：无候选零评审调用）
    let reviewOutcomes: ReviewOutcome[] = []
    if (promoted.length > 0) {
      reviewOutcomes = await review(promoted, assessments, config, evalConfig, {})
    }

    // ⑩⑪ 按候选分流：评审未放行零写入零提案；放行的按 kind 走知识写入或提案
    for (const candidate of promoted) {
      const outcome = reviewOutcomes.find(o => o.id === candidate.id) ?? null
      if (!outcome || outcome.status !== 'approved') {
        // review_rejected / review_unknown / draft：不产生任何写入或提案
        outputs.push({
          kind: candidate.kind,
          action: outcome ? outcome.status : 'draft',
          created: false,
          reasons: outcome ? outcome.reasons : ['评审结果缺失，保留草案'],
        })
        if (!outcome) findings.draftCount += 1
        else if (outcome.status === 'review_rejected') findings.reviewRejectedCount += 1
        else if (outcome.status === 'review_unknown') findings.reviewUnknownCount += 1
        else findings.draftCount += 1
        continue
      }
      findings.approvedCount += 1
      if (candidate.kind === 'knowledge') {
        outputs.push(await knowledgeOutput(candidate, outcome, { classify, writeKnowledge, indexKb, knowledgeRoot, nowMs }))
        continue
      }
      outputs.push(await proposalOutput(candidate, outcome, {
        createProposal, locate, repoRoot,
      }))
    }

    // ⑫ 统计（两轴独立；crossSessionRows 结构上恒 0：逐会话 buildTurns 无混入面）
    const { interventionCounts, layerCounts } = countAssessments(assessments)
    const anyRejected = reviewOutcomes.some(o => o.status === 'review_rejected')
    const reviewStatus: AnalysisRecord['reviewStatus'] = findings.candidateCount === 0 || promoted.length === 0
      ? 'draft'
      : anyRejected ? 'review_rejected'
        : reviewOutcomes.some(o => o.status === 'review_unknown') ? 'review_unknown'
          : reviewOutcomes.some(o => o.status === 'draft') ? 'draft'
            : 'approved'
    const rejectedCount = gateRejected.length + generation.rejected.length

    const record: AnalysisRecord = {
      ...runningRecord,
      status: anyRejected ? 'review_rejected' : 'completed',
      finishedAt: input.nowMs !== undefined ? input.nowMs : Date.now(),
      turnCount: turns.length,
      stats: { duplicateEvents, noiseRows, crossSessionRows: 0 },
      interventionCounts,
      layerCounts,
      findings,
      outputs,
      rejectedCount,
      reviewStatus,
    }
    // ⑬ 终态落档 + 释放租约
    saveAnalysis(storeRoot, record)
    return record
  } catch (error) {
    throw failAndThrow(error)
  } finally {
    releaseLease(storeRoot, analysisId)
  }
}

// ---------- 知识写入分支 ----------

interface KnowledgeBranchDeps {
  classify: typeof classifyDuplicate
  writeKnowledge: typeof writeKnowledgeCandidate
  indexKb: typeof indexKnowledge
  knowledgeRoot: string
  nowMs: number
}

// 仅 action==='fresh' 才写文件（Task 5 contract）；duplicate/review/migrate 只落 outputs 记录。
async function knowledgeOutput(
  candidate: AssetCandidateDraft,
  outcome: ReviewOutcome,
  deps: KnowledgeBranchDeps,
): Promise<AnalysisOutputEntry> {
  const { entries } = deps.indexKb(deps.knowledgeRoot)
  const cls = deps.classify(candidate, entries)
  if (cls.action !== 'fresh') {
    // duplicate 带已有条目路径；review/migrate 记 reasons（不写文件）
    const hit = entries.find(e => e.id !== '' && e.id === cls.matchId)
    const similarity = cls.similarity !== undefined ? `（相似度 ${cls.similarity.toFixed(2)}）` : ''
    return {
      kind: 'knowledge',
      action: cls.action,
      created: false,
      pathOrProposalId: hit?.path ?? cls.matchId,
      reasons: [`${cls.reason}${similarity}`],
    }
  }
  const written = await deps.writeKnowledge({
    root: deps.knowledgeRoot,
    draft: candidate,
    review: outcome,
    nowMs: deps.nowMs,
  })
  // 来源指纹重放（writeKnowledge 返回 duplicate:true）不算新写
  return {
    kind: 'knowledge',
    action: 'fresh',
    created: !written.duplicate,
    pathOrProposalId: written.path,
    reasons: [cls.reason],
  }
}

// ---------- 提案分支 ----------

interface ProposalBranchDeps {
  createProposal: typeof createFrictionProposal
  locate: typeof locateCanonical
  repoRoot: string
}

// system_prompt/skills → locateCanonical → createFrictionProposal（生产接真实现，deps 可 stub）。
// runtimeBase 读运行时文件（fail-soft：读不到传 null 让 proposals 层判 manual）。
// bindings 与 patch 必须随 outputs 持久化（Task 6 contract：两者只在返回值里）。
async function proposalOutput(
  candidate: AssetCandidateDraft,
  outcome: ReviewOutcome,
  deps: ProposalBranchDeps,
): Promise<AnalysisOutputEntry> {
  let runtimeRel: string | null = null
  let isNewSkill = false
  let canonicalPath: string | null = null
  let flatHit = false

  if (candidate.kind === 'system_prompt') {
    const profileName = (candidate.target.profile ?? '').trim()
    runtimeRel = profileName && isLegalRuntimeTarget('system_prompt', `profiles/${profileName}/SOUL.md`)
      ? `profiles/${profileName}/SOUL.md`
      : null
    canonicalPath = deps.locate('system_prompt', null, profileName || null, deps.repoRoot).path
  } else {
    const targetPath = candidate.target.path
    if (targetPath) {
      runtimeRel = targetPath
      const located = deps.locate('skills', targetPath, null, deps.repoRoot)
      canonicalPath = located.path
      flatHit = located.flat === true
    } else {
      // 目标技能不存在：声明新技能，proposals 层产出草案待人工落位
      isNewSkill = true
    }
  }

  const result = await deps.createProposal({
    candidate,
    review: outcome,
    runtimeBase: readRuntimeBase(runtimeRel),
    runtimePath: runtimeRel,
    canonicalPath,
    canonicalBase: readCanonicalBase(deps.repoRoot, canonicalPath),
    ...(isNewSkill ? { isNewSkill: true } : {}),
  })

  const entry: AnalysisOutputEntry = {
    kind: candidate.kind,
    action: result.output,
    created: result.output === 'proposal' && result.proposalId !== null,
    ...(result.proposalId ? { pathOrProposalId: result.proposalId } : {}),
    reasons: [...result.reasons],
    ...(result.bindings.length > 0 ? { bindings: result.bindings } : {}),
    ...(result.patch ? { patch: [result.patch] as CanonicalPatch[] } : {}),
    ...(result.skillDraft ? { skillDraft: result.skillDraft } : {}),
  }
  // 平铺形态命中：proposals 词表只认嵌套两层，如实补记原因（不改词表——计划外行为变更不做）
  if (flatHit && result.output === 'manual_target_required') {
    entry.reasons.push('平铺形态正本词表待扩展')
  }
  return entry
}

// ---------- 读存档 ----------

/** 读分析存档；非本人且非 super_admin → 403（读回复查归属）。 */
export async function getAnalysis(actor: FrictionActor, analysisId: string, deps: RunAnalysisDeps = {}): Promise<AnalysisRecord> {
  const storeRoot = deps.storeRoot ?? underWebUi('friction')
  const record = getAnalysisRecord(storeRoot, analysisId)
  if (!record) {
    throw failError(404, 'analysis_not_found', '分析存档不存在')
  }
  if (record.actorId !== actor.id && actor.role !== 'super_admin') {
    throw failError(403, 'analysis_forbidden', '无权查看他人分析存档')
  }
  return record
}
