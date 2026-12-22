/**
 * 驾驭工程治理面 REST（/api/harness/*）——信通院《驾驭工程》报告四职能产品化。
 *
 *   GET  /api/harness/capability-catalog?source=   统一能力目录（三系读模型+四要素缺口报告）
 *   GET  /api/harness/cost-accounts?days=7         六类成本账（token/人工干预/工具执行/等待时延/故障返工/安全治理）
 *   GET  /api/harness/maturity?days=7              L1-L5 成熟度自检清单（量化指标+达成证据；自检清单非认证）
 *   GET  /api/harness/primitives                   八工程原语对账（静态定义+活体计数+覆盖矩阵）
 *   GET  /api/harness/nine-layers?days=7          九层运行体检（2026-10-18；逐层证据/差距/动作）
 *   GET  /api/harness/tool-contracts               工具契约表（副作用/超时/重试/幂等）
 *   GET  /api/harness/tool-audit?days=&limit=      工具执行审计查询（窗口/身份/结果过滤+聚合）
 *   GET  /api/harness/execution-join?runId=&taskId= 执行关联单点归并（W3：记录/审计/批单/结果四源一次取）
 *   GET  /api/harness/policy-decisions?days=        执法放行/拒绝决策账（P0-2）
 *   GET  /api/harness/decision-rights              判断权地图（2026-12-19 吸收 L054：按执法顺序列谁拍板、边界、怎样上报）
 *   GET  /api/harness/approval-oversight?days=     判断负载读数（人审需求、集中度、风暴候选、积压时长、理由覆盖率）
 *   GET  /api/harness/requirement-autonomy?days=   需求自主完成率读数（两种需求口径并排、四档分布、阶段门槛判定；默认 90 天）
 *   GET  /api/harness/run-manifests?days=            运行清单与运行级成本（P1-3）
 *   GET  /api/harness/obs-signals?days=7           观测信号聚合（2026-10-19：请求量/token拆分/TTFT/429 率，按日分桶）
 *   GET  /api/harness/obs-alerts?days=7            基线漂移四类告警（2026-10-19：成本/延迟/错误率/质量，24h vs N 天基线）
 *   GET  /api/harness/fde-maturity                 FDE 公告版 5 域/18 项目录与最近一次内部自评（门 FDE_SELF_ASSESSMENT=1）
 *   GET  /api/harness/fde-maturity/assessments     自评历史（新在前；?limit=1..100，缺省 20）
 *   POST /api/harness/fde-maturity/assessments     人署名内部自评（服务端重算证据可用性，不采信客户端自报）
 *
 * 四职能映射：统筹协同（L2/L4 指标）· 规范治理（B1 目录/B4 原语）· 效率提升
 * （B2 成本账）· 安全保障（安全治理账+审计完整率）。除 FDE 自评写面外均为只读聚合，
 * fail-soft：源缺席标 available:false / value:null，不猜数。
 * 挂载：patch 543 在 bootstrap/routes.ts（与 403 同款两行，series 台账惯例）。
 */
import { randomBytes } from 'node:crypto'
import Router from '@koa/router'
import type { Context } from 'koa'
import { collectCapabilityCatalog, parseCapabilitySource } from './capability-catalog'
import { collectCostAccounts, type CostAccountsReport } from './cost-accounts'
import { assessMaturity, collectMaturityInputs, type MaturityReport } from './maturity'
import { buildPrimitivesReport, collectPrimitiveCounts, type PrimitivesReport } from './primitives'
import { buildEvalLayers, collectEvalLayersInputs, type EvalLayersReport } from './eval-layers'
import { collectRsiMaturity, type RsiMaturityReport } from './rsi-maturity'
import { buildRsiLifecycleReport, type RsiLifecycleReport } from './rsi-lifecycle'
import { queryToolExecAudit } from '../toolpipeline/tool-hooks'
import { executionJoin } from './execution-join'
import { taskModelRoutes } from '../taskmodel/taskmodel-controller'
import { queryPolicyDecisions, verifyPolicyDecisionChain } from '../toolpipeline/policy-decisions'
import { collectMcpDrift, snapshotMcpDrift } from '../mcpcatalog/mcp-drift'
import { queryRunManifests, runCostFromTrace } from '../runmanifest/run-manifest'
import { planResume } from '../resume/resume-planner'
import { collectProcessQuality } from '../observability/process-quality'
import { collectTerminations } from '../loop/termination-collect'
import { buildAiNativeScorecard } from './ai-native-scorecard'
import { loadManagedSettings } from '../managedsettings/managed-settings'
import { masterSwitchOn } from '../toolpipeline/enforce-gate'
import { collectObsSignals } from '../obssignals/collect'
import { handleLiveSessions } from '../livesessions/controller'
import { collectObsAlerts } from '../obsalerts/collect'
import { overlayCallgate, parseCallgateRule } from '../callgate/registry'
import { loadBoardOwnership } from '../a2a/board-ownership'
import { readDomainReadiness } from '../domain-readiness/domain-readiness'
import { readDecisionRights } from './decision-rights'
import { readApprovalOversight } from './approval-oversight'
import { readModelLocaleOf } from './read-model-locale'
import { requirementAutonomyCached } from './requirement-autonomy'
import { contextShareRoutes } from '../contextshare/context-share-controller'
import { lstatSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join as joinPath, resolve as resolvePath } from 'node:path'
import { repoRoot } from '../lib/upstream'
import { hermesWebUiHome } from '../lib/paths'
import { canonicalScopeOf, scanRepoFacts, scopeProblemOf, type CodeFacts } from '../knowledge/code-facts'
import {
  buildKnowledgeTree,
  expandKnowledgeTree,
  validateKnowledgeSkeleton,
  verifyKnowledgeTree,
  type KnowledgeSkeletonNode,
  type KnowledgeTree,
} from '../knowledge/knowledge-tree'
import { addressKnowledge } from '../knowledge/knowledge-address'
import { scoreAiHealth } from '../knowledge/ai-health'
import { readRuleMatrix, RULE_KINDS, type RuleKind } from '../knowledge/rule-matrix'
import { collectTrajectorySignals, readRuntimeFacts, type TrajectorySignalsReport } from '../knowledge/runtime-facts'
import { calibrateKnowledge } from '../knowledge/knowledge-calibration'
import {
  buildDefaultSkeleton, countSkeletonNodes, defaultSkeletonStamp, readDefaultSkeletonSources,
} from '../knowledge/domain-skeleton'
import { scanExternalSessions } from '../sessionarchive/external-cli-sessions'
import { ledgerPathForDisplay, listEntries, registerEntry } from '../taskledger/taskledger-store'
import { summarizeLedger } from '../taskledger/taskledger'
import { BudgetPolicyFileError, budgetStatus, listBudgetPolicies, removeBudgetPolicy, setBudgetPolicy, type BudgetAction } from '../tokenbudget/budget-policy'
import { listLeases, registerLease, startSandboxJanitorIfEnabled, sweepExpiredLeases } from '../sandbox/sandbox-lease'
import { TOOL_CONTRACT_VERSION, BUILTIN_CONTRACTS } from '../toolcontract/contract'
import { buildNineLayers, collectNineLayersInputs, type NineLayersReport } from './nine-layers'
import { PROFILE_PRESETS, presetsValid, routeTaskProfile, type TaskFacts } from '../goalbudget/task-router'
import { handoffRoutes } from '../handoff/handoff-controller'
// 会话摩擦分析（2026-12-02）：显式授权会话的对话轮分析、知识候选与 Agent/技能提案。
// 写面 fail-closed（confirmModelUse 闸 + 请求体白名单），无定时扫描；子路由自带归属复查。
import { frictionRoutes } from '../friction/controller'
import { collectLineage } from '../lineage/lineage'
import { workbenchRoutes } from './workbench/controller'
import { teamLibraryRoutes } from '../team-library/controller'
import { capabilityPoolRoutes } from '../capabilitypool/controller'
import { bodyOf, created, fail, ok, unavailable } from '../lib/http'
import { createSignalIssue, closeSignalIssue, listSignalIssues } from '../obsalerts/issue-store'
import { requireAuthenticatedActor } from '../approval-inbox/human-gate'
import { activePersonIds } from '../agentidentity/people'
// FDE 内部自评（2026-12-02 批三规格；计划 Task 3）：公告版目录只读、自评历史、人署名写入。
// 可用性一律服务端重算（客户端自报 availability 不采信），不新建账本（写既有 judgments.jsonl）。
import {
  FDE_DOMAINS,
  FDE_ITEMS,
  FDE_LEVELS,
  FDE_SOURCE_REVISION,
  L5_EXTERNAL_ADOPTION_PROBLEM,
  deriveEvidenceStatus,
  deriveLevelEligibility,
  normalizeAssessmentId,
  parseEvidenceRef,
  validateAssessmentInput,
  type FdeAssessmentInput,
  type FdeEvidenceAvailability,
  type FdeEvidenceInput,
} from './fde-maturity'
import { externalAdoptionRefs, resolveEvidenceRef } from './fde-evidence'
import {
  appendFdeAssessment,
  getFdeAssessment,
  listFdeAssessments,
  type FdeAssessmentRecord,
} from './fde-maturity-store'
// 融合批四（D7）：启动器上移 simcenter（推演运行域）；路由前缀冻结——本域只保留装配位。
import { simLaunchRoutes } from '../simcenter/sim-launch'
// 长程任务可信执行层（2026-10-22）：逐条主张审计、完成态双准入、完整性栅栏、原子断点。
// 子路由自带写面权限校验（super_admin），不新增 bootstrap 补丁。
import trustRoutes from '../trust/controller'

const router = new Router({ prefix: '/api/harness' })

// 调用闸注册表＝执法钩子（toolpipeline 钩子链）共享单例（wx 挂账 #14 接线批）：
// 观测端点看到的就是执法面真实流量；规则写面在下方 POST /callgate/rule。

// Harness² 改进实验台（2026-10-19）：提案-探测-组合-冠军闭环，复用本路由前缀，
// 不新增 bootstrap patch。子路由自带写面权限校验（super_admin）。
router.use('/workbench', workbenchRoutes.routes(), workbenchRoutes.allowedMethods())
router.use('/handoff', handoffRoutes.routes(), handoffRoutes.allowedMethods())
// 会话摩擦分析（2026-12-02）：GET /friction/sessions、POST /friction/analyses、GET /friction/analyses/:id
router.use('/friction', frictionRoutes.routes(), frictionRoutes.allowedMethods())
// 团队上下文共享与知识编译（2026-12-22 L058）：子路由挂既有前缀，不新增 bootstrap patch
router.use('/context-share', contextShareRoutes.routes(), contextShareRoutes.allowedMethods())

// 会话溯源（2026-11-15）：sessionId/taskId → 决策轨迹＋持久意图＋交付证据与 diff（只读聚合）。
router.get('/lineage', (ctx) => {
  const sessionId = typeof ctx.query.sessionId === 'string' ? ctx.query.sessionId.trim() : ''
  const taskId = typeof ctx.query.taskId === 'string' ? ctx.query.taskId.trim() : ''
  if (!sessionId && !taskId) {
    fail(ctx, 400, 'sessionId 或 taskId 至少给一个', { code: 'invalid_key' })
    return
  }
  try {
    ok(ctx, { lineage: collectLineage({ ...(sessionId ? { sessionId } : {}), ...(taskId ? { taskId } : {}) }) })
  } catch (e) {
    fail(ctx, 400, e instanceof Error ? e.message : String(e), { code: 'lineage_failed' })
  }
})
// 团队库（EvoTeam 吸收，2026-11-08）：只读库＋建议选择，不接管派单。
router.use('/team-library', teamLibraryRoutes.routes(), teamLibraryRoutes.allowedMethods())
// 能力池地基（批二点五）：只读供需与候选，不接管派单。
router.use('/capabilitypool', capabilityPoolRoutes.routes(), capabilityPoolRoutes.allowedMethods())
// 受控 harness 推演启动（SIM_HARNESS_LAUNCH=1 + super_admin；固定脚本，不接受任意命令）
router.use('/sim-launch', simLaunchRoutes.routes(), simLaunchRoutes.allowedMethods())
// 长程任务可信执行（2026-10-22）：主张审计 / 双准入 / 完整性栅栏 / 断点核对
router.use('/trust', trustRoutes.routes(), trustRoutes.allowedMethods())

function daysOf(v: unknown): number {
  const n = Number(v)
  return Number.isFinite(n) && n >= 1 && n <= 90 ? Math.round(n) : 7
}

/** 治理写面（预算/沙箱）：有认证主体时须 super_admin；单用户无鉴权部署放行。 */
function writeDenied(ctx: Context): boolean {
  const user = (ctx.state as { user?: { role?: string } } | undefined)?.user
  if (user && user.role !== 'super_admin') {
    fail(ctx, 403, '治理写面须 super_admin 权限')
    return true
  }
  return false
}

// —— FDE 内部自评（2026-12-02 批三规格；计划 Task 3）——
// 门先于鉴权：关闭时三个端点一律 404，不暴露登录态要求。env 每请求读、不缓存。
function fdeSelfAssessmentClosed(ctx: Context): boolean {
  if (process.env.FDE_SELF_ASSESSMENT === '1') return false
  fail(ctx, 404, 'FDE 内部自评未启用（需 FDE_SELF_ASSESSMENT=1）', {
    code: 'fde_self_assessment_disabled',
  })
  return true
}

/** limit 只接受 1..100 的有限整数；缺省与越界都回 20（不报错）。 */
function fdeAssessmentsLimit(raw: unknown): number {
  const n = Number(raw)
  return Number.isFinite(n) && Number.isInteger(n) && n >= 1 && n <= 100 ? n : 20
}

router.get('/fde-maturity', (ctx) => {
  if (fdeSelfAssessmentClosed(ctx)) return
  try {
    // 文件序=追加序，最后一条即最近一次自评。
    const latest = listFdeAssessments(1)[0] ?? null
    ok(ctx, {
      catalog: {
        domains: FDE_DOMAINS,
        items: FDE_ITEMS,
        levels: FDE_LEVELS,
        sourceRevision: FDE_SOURCE_REVISION,
      },
      latest,
    })
  } catch {
    // 固定文案：账本路径/异常原文不出站。
    fail(ctx, 500, '自评账读取失败')
  }
})

router.get('/fde-maturity/assessments', (ctx) => {
  if (fdeSelfAssessmentClosed(ctx)) return
  try {
    const limit = fdeAssessmentsLimit(ctx.query.limit)
    // 账本旧在前，接口契约新在前。
    ok(ctx, { assessments: listFdeAssessments(limit).reverse() })
  } catch {
    fail(ctx, 500, '自评账读取失败')
  }
})

router.post('/fde-maturity/assessments', (ctx) => {
  if (fdeSelfAssessmentClosed(ctx)) return
  let actor: string
  try {
    actor = requireAuthenticatedActor(ctx).username
  } catch (e) {
    fail(ctx, 401, e instanceof Error ? e.message : '关键决策需要认证用户', {
      code: 'authenticated_actor_required',
    })
    return
  }

  try {
    if (!activePersonIds().has(actor)) {
      fail(ctx, 400, '签署人必须是在岗自然人', { code: 'signer_not_active' })
      return
    }

    const body = bodyOf(ctx)
    // I1：id 语法先于一切结构校验；未提供才生成。trim 语义只在这里定义。
    const idResult = normalizeAssessmentId(body.assessmentId)
    if (!idResult.ok) {
      fail(ctx, 422, '自评输入不合法', { code: 'invalid_input', problems: [idResult.problem] })
      return
    }
    // I2：幂等键命中即回原记录——先于结构校验与证据重算，不重校验/不重算/
    // 不覆盖（即使本次 body 不同或证据已消失）。
    if (idResult.id !== null) {
      const existing = getFdeAssessment(idResult.id)
      if (existing) {
        ok(ctx, { replayed: true, assessment: existing })
        return
      }
    }

    const input = body as unknown as FdeAssessmentInput
    const validation = validateAssessmentInput(input)
    if (validation.problems.length > 0) {
      fail(ctx, 422, '自评输入不合法', { code: 'invalid_input', problems: validation.problems })
      return
    }

    // 服务端重算：逐项逐 ref 调读源判定，客户端自报的 availability 一律忽略。
    // 结构校验已保证 itemEvidence 覆盖 18 项各一次且 refs 均为可解析字符串。
    // detail 只记录首个原因码（read_failed / unparsable），供前端区分不可读与缺失；
    // available 与常规 missing 不带 detail。
    const itemEvidence = (input.itemEvidence as FdeEvidenceInput[]).map((entry) => {
      const resolutions = entry.refs.map((ref) => resolveEvidenceRef(ref))
      const detail = resolutions.map((r) => r.detail).find((d) => typeof d === 'string' && d)
      return {
        itemKey: entry.itemKey,
        refs: [...entry.refs],
        availability: deriveEvidenceStatus(resolutions.map((r) => r.status)),
        ...(detail ? { detail } : {}),
      }
    })
    const evidenceStatusByKey: Record<string, FdeEvidenceAvailability> = {}
    for (const entry of itemEvidence) evidenceStatusByKey[entry.itemKey] = entry.availability

    // L5 外部采用证据：只认「本自评引用过」∩「该 task 下 artifactType='external-adoption'」
    // 的交集；仅归档未引用或仅引用未归类的都不算。Set 去重不改变 presence 语义。
    const refsByTask = new Map<string, string[]>()
    for (const entry of itemEvidence) {
      for (const ref of entry.refs) {
        const parsed = parseEvidenceRef(ref)
        if (parsed?.kind !== 'evidence') continue
        const list = refsByTask.get(parsed.taskId)
        if (list) list.push(ref)
        else refsByTask.set(parsed.taskId, [ref])
      }
    }
    const externalRefs = new Set<string>()
    for (const [taskId, refs] of refsByTask) {
      const allowed = new Set(externalAdoptionRefs(taskId))
      for (const ref of refs) if (allowed.has(ref)) externalRefs.add(ref)
    }

    const eligibility = deriveLevelEligibility(input, {
      evidenceStatusByKey,
      externalAdoptionRefs: [...externalRefs],
    })
    if (eligibility.problems.length > 0) {
      const externalMissing = eligibility.problems.includes(L5_EXTERNAL_ADOPTION_PROBLEM)
      fail(
        ctx,
        422,
        '等级申报证据不完整',
        {
          code: externalMissing ? 'external_adoption_required' : 'evidence_incomplete',
          problems: eligibility.problems,
        },
      )
      return
    }

    const record: FdeAssessmentRecord = {
      assessmentId: idResult.id ?? `fde-${Date.now()}-${randomBytes(4).toString('hex')}`,
      kind: 'fde_self_assessment',
      sourceRevision: FDE_SOURCE_REVISION,
      itemEvidence,
      claimedLevel: input.claimedLevel,
      rationale: input.rationale,
      signedBy: actor,
      signedAt: Date.now(),
      source: 'human-entry',
    }
    const result = appendFdeAssessment(record)
    if (!result.ok) {
      // 结构校验后不应到达；防御写前判别（record 恒有值，不会出现无记录的成功）。
      fail(ctx, 422, '自评记录不合法', { code: 'invalid_input', problems: result.problems })
      return
    }
    if (result.replayed) {
      // 追加竞态兜底：查询后、追加前同 id 已被并发写入。
      ok(ctx, { replayed: true, assessment: result.record })
      return
    }
    // 本批没有 GET-by-id 路由，不签发 Location（避免指向 404）。
    created(ctx, { replayed: false, assessment: result.record })
  } catch {
    // 固定文案：异常原文/服务器路径不出站。
    fail(ctx, 500, '自评写入失败', { code: 'write_failed' })
  }
})

router.get('/capability-catalog', async (ctx) => {
  try {
    const source = parseCapabilitySource(typeof ctx.query.source === 'string' ? ctx.query.source : undefined)
    const res = await collectCapabilityCatalog(source)
    ctx.body = { ...res, ok: true, source: source ?? 'all' }
  } catch (e) {
    fail(ctx, 500, e instanceof Error ? e.message : String(e))
  }
})

router.get('/cost-accounts', async (ctx) => {
  try {
    const report: CostAccountsReport = await collectCostAccounts({ days: daysOf(ctx.query.days) })
    ctx.body = { ...report, ok: true }
  } catch (e) {
    fail(ctx, 500, e instanceof Error ? e.message : String(e))
  }
})

router.get('/maturity', async (ctx) => {
  try {
    const inputs = await collectMaturityInputs(daysOf(ctx.query.days))
    const report: MaturityReport = assessMaturity(inputs)
    ctx.body = { ...report, ok: true }
  } catch (e) {
    fail(ctx, 500, e instanceof Error ? e.message : String(e))
  }
})

router.get('/primitives', async (ctx) => {
  try {
    const { counts, notes } = await collectPrimitiveCounts()
    const report: PrimitivesReport = buildPrimitivesReport(counts, notes)
    ctx.body = { ...report, ok: true }
  } catch (e) {
    fail(ctx, 500, e instanceof Error ? e.message : String(e))
  }
})

// B5 四层评估读模型（2026-10-04 九源调研落地项②）：既有仪表四层归位 +
// 五治理量化口径 gap 立账（口径原文在 definition，数据未采不造数）。
router.get('/eval-layers', async (ctx) => {
  try {
    const inputs = await collectEvalLayersInputs(daysOf(ctx.query.days))
    const report: EvalLayersReport = buildEvalLayers(inputs)
    ctx.body = { ...report, ok: true, days: inputs.days }
  } catch (e) {
    fail(ctx, 500, e instanceof Error ? e.message : String(e))
  }
})

// B6 RSI 分级自检（P9）：L1-L5 对照 + 五元组盘点，每级判定带本机证据。
router.get('/rsi-maturity', async (ctx) => {
  try {
    const report: RsiMaturityReport = collectRsiMaturity()
    ctx.body = { ...report, ok: true }
  } catch (e) {
    fail(ctx, 500, e instanceof Error ? e.message : String(e))
  }
})

// RSI 生命周期审计（2026-11-20 综述吸收轮 A）：五条更新环路 × 七阶段矩阵，
// 缺口行定性真缺口/论文允许省略/另批在途。与 /rsi-maturity 分工：分级 vs 缺段。
router.get('/rsi-lifecycle', (ctx) => {
  const report: RsiLifecycleReport = buildRsiLifecycleReport()
  ctx.body = { ...report, ok: true }
})

// 工具契约目录（2026-10-18 Harness 可靠性轮）：按工具族声明副作用/超时/重试/
// 幂等，是审计与执行器共用的单一事实源。只读静态表。
router.get('/tool-contracts', async (ctx) => {
  // W4：携带版本行——run manifest 记 toolContractVersion，端点自报同源常量可对账
  ctx.body = { ok: true, version: TOOL_CONTRACT_VERSION, count: BUILTIN_CONTRACTS.length, contracts: BUILTIN_CONTRACTS }
})

// 工具执行审计查询（v3）：窗口/身份/工具/结果过滤 + 分页与聚合。
// 坏行跳过、目录缺席返回空账（fail-soft）；审计写失败计数随回包可见。
// W3 执行观测贯通：单点归并——按 runId/taskId 一次取执行记录+工具审计+执法批单
// +结果投影（每源 fail-soft，源缺席 available:false 不 500）。
router.get('/execution-join', async (ctx) => {
  try {
    const q = ctx.query
    const runId = typeof q.runId === 'string' && q.runId ? q.runId : undefined
    const taskId = typeof q.taskId === 'string' && q.taskId ? q.taskId : undefined
    if (!runId && !taskId) {
      fail(ctx, 400, 'runId 与 taskId 至少提供一个')
      return
    }
    const days = Number(q.days)
    const limit = Number(q.limit)
    ok(ctx, { ...(await executionJoin({
      runId, taskId,
      board: typeof q.board === 'string' && q.board ? q.board : undefined,
      days: Number.isFinite(days) ? days : undefined,
      limit: Number.isFinite(limit) ? limit : undefined,
    })) })
  } catch (e) {
    fail(ctx, 500, e instanceof Error ? e.message : String(e))
  }
})

router.get('/tool-audit', async (ctx) => {
  try {
    const q = ctx.query
    const outcome = q.outcome === 'ok' || q.outcome === 'error' ? q.outcome : undefined
    const phase = q.phase === 'pre' || q.phase === 'post' ? q.phase : undefined
    const limit = Number(q.limit)
    const result = queryToolExecAudit({
      days: daysOf(q.days),
      limit: Number.isFinite(limit) ? limit : undefined,
      tool: typeof q.tool === 'string' && q.tool ? q.tool : undefined,
      sessionId: typeof q.sessionId === 'string' && q.sessionId ? q.sessionId : undefined,
      runId: typeof q.runId === 'string' && q.runId ? q.runId : undefined,
      outcome,
      phase,
    })
    ctx.body = { ...result, ok: true }
  } catch (e) {
    fail(ctx, 500, e instanceof Error ? e.message : String(e))
  }
})

// 执法放行/拒绝决策账（P0-2）：与工具执行审计分面，回答“为什么放行”。
router.get('/policy-decisions', async (ctx) => {
  try {
    const q = ctx.query
    const limit = Number(q.limit)
    const outcome = q.outcome === 'allow' || q.outcome === 'deny' ? q.outcome : undefined
    const result = queryPolicyDecisions({
      days: daysOf(q.days),
      limit: Number.isFinite(limit) ? limit : undefined,
      tool: typeof q.tool === 'string' && q.tool ? q.tool : undefined,
      userId: typeof q.userId === 'string' && q.userId ? q.userId : undefined,
      sessionId: typeof q.sessionId === 'string' && q.sessionId ? q.sessionId : undefined,
      runId: typeof q.runId === 'string' && q.runId ? q.runId : undefined,
      outcome,
    })
    ctx.body = { ...result, ok: true }
  } catch (e) {
    fail(ctx, 500, e instanceof Error ? e.message : String(e))
  }
})

// 执法决策账前向链校验（AGT 吸收轮 B，2026-10-21）：防篡改对账——改写历史/
// 删除中插/伪造追加在断点现形；日轮转/留存/裁剪断锚如实标 anchor_dangling。
router.get('/policy-decisions/chain', async (ctx) => {
  try {
    ctx.body = { ok: true, ...verifyPolicyDecisionChain({ days: daysOf(ctx.query.days) }) }
  } catch (e) {
    fail(ctx, 500, e instanceof Error ? e.message : String(e))
  }
})

// MCP/插件配置漂移（AGT 吸收轮 D，2026-10-21）：GET=与基线比对（只读）；
// POST /mcp-drift/snapshot=显式落新基线（运维确认漂移合法后手动 rebase）。
router.get('/mcp-drift', async (ctx) => {
  try {
    // collectMcpDrift 自带 ok/error 语义（内部 fail-soft），直接透传
    ctx.body = collectMcpDrift()
  } catch (e) {
    fail(ctx, 500, e instanceof Error ? e.message : String(e))
  }
})

router.post('/mcp-drift/snapshot', async (ctx) => {
  try {
    ctx.body = snapshotMcpDrift()
  } catch (e) {
    fail(ctx, 500, e instanceof Error ? e.message : String(e))
  }
})

// 运行清单（P1-3）：模型/提示词指纹/权限模式/契约版本；withCost=1 时按 trace 估价。
router.get('/run-manifests', async (ctx) => {
  try {
    const q = ctx.query
    const limit = Number(q.limit)
    const result = queryRunManifests({
      days: daysOf(q.days),
      limit: Number.isFinite(limit) ? limit : undefined,
      sessionId: typeof q.sessionId === 'string' && q.sessionId ? q.sessionId : undefined,
      runId: typeof q.runId === 'string' && q.runId ? q.runId : undefined,
    })
    const withCost = q.withCost === '1' || q.withCost === 'true'
    const entries = withCost
      ? result.entries.slice(0, 50).map((m) => ({ ...m, cost: runCostFromTrace(m) }))
      : result.entries
    ctx.body = { ...result, entries, ok: true }
  } catch (e) {
    fail(ctx, 500, e instanceof Error ? e.message : String(e))
  }
})

// 恢复判定（残余项②）：三档建议 + 证据；只建议不执行。
router.get('/resume-plan', async (ctx) => {
  try {
    const runId = typeof ctx.query.runId === 'string' && ctx.query.runId ? ctx.query.runId : undefined
    const sessionId = typeof ctx.query.sessionId === 'string' && ctx.query.sessionId ? ctx.query.sessionId : undefined
    if (!runId && !sessionId) {
      fail(ctx, 400, 'runId 或 sessionId 至少提供一个')
      return
    }
    ctx.body = { ok: true, plan: await planResume({ runId, sessionId }) }
  } catch (e) {
    fail(ctx, 500, e instanceof Error ? e.message : String(e))
  }
})

// 过程质量指标（残余项③）：重复调用/失败率/长链/首过/规范符合率。
router.get('/process-quality', async (ctx) => {
  try {
    ctx.body = { ok: true, ...collectProcessQuality(daysOf(ctx.query.days)) }
  } catch (e) {
    fail(ctx, 500, e instanceof Error ? e.message : String(e))
  }
})

// 组织托管配置（D1 2026-11-05）：只读展示面——锁定状态/来源/额外禁用工具/总闸实效。
router.get('/managed-settings', async (ctx) => {
  try {
    const managed = loadManagedSettings()
    ok(ctx, {
      managed,
      masterSwitchOn: masterSwitchOn(),
      masterSwitchEnv: process.env.HERMES_TOOL_ENFORCE ?? '(未设=默认开)',
    } as unknown as Record<string, unknown>)
  } catch (e) {
    fail(ctx, 500, e instanceof Error ? e.message : String(e))
  }
})

// AI Native 评分卡（2026-11-05 吸收批 T9）：系列五篇「30 秒判断」12 问的可测判据面。
router.get('/ai-native-scorecard', async (ctx) => {
  try {
    ok(ctx, buildAiNativeScorecard() as unknown as Record<string, unknown>)
  } catch (e) {
    fail(ctx, 500, e instanceof Error ? e.message : String(e))
  }
})

// 统一终止码分布（2026-11-05 AI Native 吸收批 T2）：四族终态词表映射到十七码
// 视图（映射不替换），回答「这次 loop 为什么出来」；数据面 fail-soft 不猜数。
router.get('/terminations', async (ctx) => {
  try {
    ok(ctx, collectTerminations(daysOf(ctx.query.days)) as unknown as Record<string, unknown>)
  } catch (e) {
    fail(ctx, 500, e instanceof Error ? e.message : String(e))
  }
})

// 实时会话台账（批二，2026-12-02）：hermes/zcode 会话、父子、看板阻塞、进程资源、
// 观测信号六源只读聚合；源缺席如实 available:false，不填 0。
router.get('/live-sessions', async (ctx) => {
  await handleLiveSessions(ctx)
})

// 观测信号聚合（2026-10-19 观测层轮）：请求量/token 拆分/TTFT 分布/工具成功率/
// 429 率，按日分桶+窗口合计；trace 目录缺席如实 available:false。
router.get('/obs-signals', async (ctx) => {
  try {
    const { report, files, rows, contextReads, contextOverhead } = collectObsSignals(daysOf(ctx.query.days))
    ctx.body = {
      ok: true,
      ...report,
      // 四层上下文读取计量（2026-10-30）：knowledge/harness/specs/hooks 各被读多少次，
      // 与 trace 指标同端点返回；账本缺席时 available:false（fail-soft 不造假）。
      contextReads,
      // 上下文开销比（T8）：input÷output 比值分布与最贵会话（token 真值口径）
      contextOverhead,
      sources: { traceFiles: files, traceRows: rows },
    }
  } catch (e) {
    fail(ctx, 500, e instanceof Error ? e.message : String(e))
  }
})

// 基线漂移告警（2026-10-19 观测层轮）：成本尖峰/延迟尖峰/错误率/质量漂移四类，
// 最近 24h vs 前 N 天基线比率判定；基线不足如实 skipped。
router.get('/obs-alerts', async (ctx) => {
  try {
    ctx.body = collectObsAlerts(daysOf(ctx.query.days))
  } catch (e) {
    fail(ctx, 500, e instanceof Error ? e.message : String(e))
  }
})

// —— 信号问题记录（B6 2026-11-28）：告警与事故另立来源类型，建单抄入运行清单版本锚点 ——
// 为什么不放宽评测处置单：处置单关闭判据全是评测专有，放宽后告警类记录关不掉（spec D12）。
// 创建不必登录（记录信号，可自动化）；关闭须登录（「可以关了」是人的决定）。
router.get('/obs-issues', (ctx) => {
  ok(ctx, { issues: listSignalIssues() })
})

router.post('/obs-issues', (ctx) => {
  const body = (ctx.request.body ?? {}) as {
    sourceKind?: unknown; sourceKey?: unknown; title?: unknown
    severity?: unknown; detail?: unknown; runId?: unknown; sessionId?: unknown
  }
  const sourceKind = body.sourceKind === 'obs-alert' || body.sourceKind === 'incident' ? body.sourceKind : null
  if (!sourceKind) {
    fail(ctx, 400, 'sourceKind 须为 obs-alert（观测告警）或 incident（事故）', { code: 'invalid_input', problems: ['sourceKind 缺失或取值非法'] })
    return
  }
  const sourceKey = typeof body.sourceKey === 'string' && body.sourceKey.trim() ? body.sourceKey.trim() : null
  if (!sourceKey) {
    fail(ctx, 400, 'sourceKey 必填（告警的稳定键约定：kind@窗口起点；事故用 incident:<sessionId>）', { code: 'invalid_input', problems: ['sourceKey 缺失'] })
    return
  }
  const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim() : null
  if (!title) {
    fail(ctx, 400, 'title 必填（问题一句话）', { code: 'invalid_input', problems: ['title 缺失'] })
    return
  }
  // 署名可选记录（有登录态就记；创建是记录信号不是人的裁决）
  let createdBy: string | undefined
  try {
    createdBy = requireAuthenticatedActor(ctx).username
  } catch { createdBy = undefined }
  const { created, record } = createSignalIssue({
    sourceKind,
    sourceKey,
    title,
    severity: typeof body.severity === 'string' ? body.severity : 'warn',
    detail: typeof body.detail === 'string' ? body.detail : '',
    runId: typeof body.runId === 'string' ? body.runId : undefined,
    sessionId: typeof body.sessionId === 'string' ? body.sessionId : undefined,
  })
  ok(ctx, { created, record, ...(created && createdBy ? { createdBy } : {}) })
})

router.post('/obs-issues/:id/close', (ctx) => {
  let actor: { username: string }
  try {
    actor = requireAuthenticatedActor(ctx)
  } catch (e) {
    fail(ctx, 401, e instanceof Error ? e.message : '关闭需要登录身份', { code: 'authenticated_actor_required' })
    return
  }
  const body = (ctx.request.body ?? {}) as { closureNote?: unknown }
  const closureNote = typeof body.closureNote === 'string' ? body.closureNote : ''
  const r = closeSignalIssue(ctx.params.id, closureNote, actor.username)
  if (!r.ok) {
    fail(ctx, r.reason?.includes('不存在') ? 404 : 409, r.reason ?? '关闭失败', { code: r.reason?.includes('不存在') ? 'not_found' : 'close_rejected' })
    return
  }
  ok(ctx, { record: r.record })
})

// 任务五档路由（2026-10-23 HarnessPro 挂账清偿 G2）：结构化任务事实 →
// compact/lean/standard/deep/research 档位 + 阶梯策略（rubric 门序纯函数，
// 不解析自然语言；事实由调用方从任务描述归纳）。GET 出预设表供前端/分发侧引用。
router.get('/task-router', (ctx) => {
  ctx.body = { ok: true, presets: PROFILE_PRESETS, presetsValid: presetsValid() }
})

router.post('/task-router', (ctx) => {
  const facts = (ctx.request.body ?? {}) as Partial<TaskFacts>
  const missing = (['boundedDeterministic', 'uncertaintyCount', 'directLocalCheck',
    'evidenceResolvableHypotheses', 'strongLocalOracle', 'multiSourceReconstruction',
    'inaccessibleDecisiveSources', 'visualHiddenState', 'costlyEvaluations'] as const)
    .filter((k) => facts[k] === undefined)
  if (missing.length > 0) {
    ctx.status = 400
    ctx.body = { ok: false, problems: [`缺少任务事实字段：${missing.join(', ')}`] }
    return
  }
  ctx.body = { ok: true, decision: routeTaskProfile(facts as TaskFacts) }
})

// 统一任务生命周期账本（2026-10-21 三号调研）：五源（kanban/a2a/pipeline/
// matrix/mention）状态映射到统一生命周期后的只读投影；登记走 POST。
router.get('/taskledger', async (ctx) => {
  try {
    const source = typeof ctx.query.source === 'string' ? ctx.query.source : undefined
    const lifecycle = typeof ctx.query.lifecycle === 'string' ? ctx.query.lifecycle : undefined
    const entries = listEntries({ source, lifecycle } as Parameters<typeof listEntries>[0])
    ctx.body = { ok: true, summary: summarizeLedger(entries), entries, store: ledgerPathForDisplay() }
  } catch (e) {
    fail(ctx, 500, e instanceof Error ? e.message : String(e))
  }
})

router.post('/taskledger', async (ctx) => {
  if (writeDenied(ctx)) return
  try {
    const body = (ctx.request.body ?? {}) as Record<string, unknown>
    const result = registerEntry({
      source: body.source as Parameters<typeof registerEntry>[0]['source'],
      sourceKey: String(body.sourceKey ?? ''),
      externalStatus: String(body.externalStatus ?? ''),
      title: typeof body.title === 'string' ? body.title : undefined,
      assignee: typeof body.assignee === 'string' ? body.assignee : undefined,
      parentInstructionId: typeof body.parentInstructionId === 'string' ? body.parentInstructionId : undefined,
      instructionId: typeof body.instructionId === 'string' ? body.instructionId : undefined,
    })
    if (!result.ok) {
      ctx.status = 400
      ctx.body = { ok: false, problems: [result.problem] }
      return
    }
    ctx.body = { ok: true, entry: result.entry, transition: result.transition }
  } catch (e) {
    fail(ctx, 500, e instanceof Error ? e.message : String(e))
  }
})

// LLM/MCP 调用闸（2026-10-21 三号调研；2026-10-27 挂账 #14 接线）：限流/熔断/
// 排队状态快照（只读）。执法在 toolpipeline 钩子链（HERMES_CALLGATE_ENFORCE=1），
// 与本端点共享同一单例——这里看到的即执法面真实流量。
router.get('/callgate', async (ctx) => {
  try {
    ctx.body = { ok: true, statuses: overlayCallgate.listStatuses(), enforcing: process.env.HERMES_CALLGATE_ENFORCE === '1' }
  } catch (e) {
    fail(ctx, 500, e instanceof Error ? e.message : String(e))
  }
})

// 调用闸规则写面：登记/覆盖单资源规则（执法与缺省规则兜底共用）。fail-closed——
// 字段非法整单拒绝，不做部分应用。
router.post('/callgate/rule', async (ctx) => {
  if (writeDenied(ctx)) return
  try {
    const parsed = parseCallgateRule(ctx.request.body)
    if (!parsed.ok) {
      ctx.status = 400
      ctx.body = { ok: false, problems: parsed.problems }
      return
    }
    overlayCallgate.setRule(parsed.rule)
    ctx.body = { ok: true, rule: parsed.rule, status: overlayCallgate.status(parsed.rule.resource) }
  } catch (e) {
    fail(ctx, 500, e instanceof Error ? e.message : String(e))
  }
})

// A2A 看板归属读模型（a2a-board-harness-alignment 挂账，2026-10-27 清偿）：
// 板→团队 profiles→负责人岗位标签＋账号环境变量名（domain-registry.yaml 正本投影；
// fail-soft 缺席 available:false；账号原值不透出，只报环境变量名与已配置与否）。
router.get('/board-ownership', async (ctx) => {
  ctx.body = { ok: true, ownership: loadBoardOwnership() }
})

// 域上下文就绪度（2026-12-02 吸收 L032 批二）：domain-registry.yaml 三轴指针可达性。
// 只读、fail-soft；正本缺席/坏 YAML 走 available:false，不造空域。
router.get('/domain-readiness', (ctx) => {
  ok(ctx, { report: readDomainReadiness() })
})

// 判断权地图与判断负载读数（2026-12-19 吸收 L054）：只读、fail-soft。
// 地图按执法门判定顺序取既有函数与配置拼行，不新造判断权配置；读数以「人审需求」
// （执法门判为可走审批桥的拒绝）作判断负载的代理，测不到的维度在 limits 里明说。
// 两个读模型自己的文案随 locale 返回（只认 zh 与 en，其余按中文）；数据自带的文字不翻译。
router.get('/decision-rights', (ctx) => {
  ok(ctx, { report: readDecisionRights(Date.now(), readModelLocaleOf(ctx.query.locale)) })
})

router.get('/approval-oversight', (ctx) => {
  ok(ctx, { report: readApprovalOversight(daysOf(ctx.query.days), Date.now(), readModelLocaleOf(ctx.query.locale)) })
})

// 需求自主完成率读数（2026-12-19 吸收 L056）：只读、fail-soft。需求按看板任务与发起会话两种口径并排，
// 人工介入只数可观测的四个信号，阶段按文章门槛判定；不改派单、审批、阶梯行为。
router.get('/requirement-autonomy', async (ctx) => {
  ok(ctx, { report: await requirementAutonomyCached(ctx.query.days) })
})

// 代码知识事实层与知识中间层（2026-12-18 L053 吸收：淘宝 AI 原生研发 M30/M31/M32 收缩吸收）。
// 只读：实时有界扫描 scope 内代码文件 → 确定性事实 → 算法/专家骨架树 + 双轨核验；
// 默认 scope=custom，根取 KNOWLEDGE_FACTS_ROOT 缺省 repoRoot()；可选 KNOWLEDGE_FACTS_SKELETON
// 指向专家骨架 JSON（坏档记 problem 回落算法树）。不落盘、不写事实快照（避免第二事实源）。
// 骨架来源三分（2026-12-19 L055 补）：显式文件 > 仓内域索引表（AGENTS.md 的「目录导航」
// 「关键域索引」「目录速查」，读时抽取）> 无骨架走算法树。
export interface KnowledgeSkeletonSource {
  kind: 'env' | 'default' | 'none'
  sources: Array<{ path: string; nodes: number }>
  problems: string[]
}
interface KnowledgeFactsCacheEntry {
  at: number
  facts: CodeFacts
  tree: KnowledgeTree
  skeletonProblem?: string
  skeletonSource: KnowledgeSkeletonSource
  /** 骨架成文时间（epoch ms）：显式文件取其 mtime，默认骨架取各来源里最早的 mtime；无骨架为 null。 */
  knowledgeAuthoredAt: number | null
}
const knowledgeFactsCache = new Map<string, KnowledgeFactsCacheEntry>()
const KNOWLEDGE_FACTS_CACHE_TTL_MS = 30_000
const KNOWLEDGE_FACTS_CACHE_MAX = 4

/** 测试隔离：清空知识事实缓存与运行记录短缓存（不同根/scope 本就有不同键，重置防 TTL 内残留）。 */
export function _resetKnowledgeFactsCacheForTests(): void {
  knowledgeFactsCache.clear()
  runtimeReadCache.length = 0
}

function knowledgeFactsRoot(): string {
  const env = process.env.KNOWLEDGE_FACTS_ROOT?.trim()
  return env ? resolvePath(env) : repoRoot()
}

/** 骨架文件指纹（路径＋mtime）：同一根/scope 下骨架被改写会换键，不绕过缓存读旧树。 */
function skeletonCacheStamp(): { path: string; mtimeMs: number } {
  const raw = process.env.KNOWLEDGE_FACTS_SKELETON?.trim() ?? ''
  if (!raw) return { path: '', mtimeMs: 0 }
  const abs = resolvePath(raw)
  try {
    return { path: abs, mtimeMs: statSync(abs).mtimeMs }
  } catch {
    return { path: abs, mtimeMs: -1 }
  }
}

function loadKnowledgeFacts(scope: string, nowMs: number = Date.now()): KnowledgeFactsCacheEntry {
  const root = knowledgeFactsRoot()
  const envStamp = skeletonCacheStamp()
  // 缓存键带上全部来源指纹：域索引被改写会换键，不绕过缓存读旧树。
  const defaultStamps = envStamp.path ? [] : defaultSkeletonStamp(root)
  const stampKey = envStamp.path
    ? `env\u0000${envStamp.path}\u0000${envStamp.mtimeMs}`
    : defaultStamps.length > 0
      ? `default\u0000${defaultStamps.map((s) => `${s.path}\u0000${s.mtimeMs}`).join('\u0001')}`
      : 'none'
  const key = `${root}\u0000${scope}\u0000${stampKey}`
  const cached = knowledgeFactsCache.get(key)
  if (cached && nowMs - cached.at < KNOWLEDGE_FACTS_CACHE_TTL_MS) {
    // LRU 触碰：删后重插，让热键不被新键先挤掉。
    knowledgeFactsCache.delete(key)
    knowledgeFactsCache.set(key, cached)
    return cached
  }
  // 先清理过期项，再按上限淘汰最旧键（Map 插入序）。
  for (const [k, v] of knowledgeFactsCache) {
    if (nowMs - v.at >= KNOWLEDGE_FACTS_CACHE_TTL_MS) knowledgeFactsCache.delete(k)
  }
  while (knowledgeFactsCache.size >= KNOWLEDGE_FACTS_CACHE_MAX) {
    const oldest = knowledgeFactsCache.keys().next().value
    if (oldest === undefined) break
    knowledgeFactsCache.delete(oldest)
  }
  const facts = scanRepoFacts(root, { scope })
  let skeleton: KnowledgeSkeletonNode[] | undefined
  let skeletonProblem: string | undefined
  let skeletonSource: KnowledgeSkeletonSource = { kind: 'none', sources: [], problems: [] }
  let knowledgeAuthoredAt: number | null = null
  if (envStamp.path) {
    skeletonSource = { kind: 'env', sources: [], problems: [] }
    knowledgeAuthoredAt = envStamp.mtimeMs > 0 ? envStamp.mtimeMs : null
    try {
      const raw = JSON.parse(readFileSync(envStamp.path, 'utf8')) as unknown
      const checked = validateKnowledgeSkeleton(raw)
      if (checked.ok) {
        skeleton = checked.skeleton
        skeletonSource = { kind: 'env', sources: [{ path: basenameOf(envStamp.path), nodes: countSkeletonNodes(checked.skeleton) }], problems: [] }
      } else skeletonProblem = `专家骨架无效（${checked.problem}）——回落算法树`
    } catch (e) {
      skeletonProblem = `专家骨架读取失败（${e instanceof Error ? e.message : String(e)}）——回落算法树`
    }
  } else if (defaultStamps.length > 0) {
    const read = readDefaultSkeletonSources(root, defaultStamps)
    const built = buildDefaultSkeleton(read.sources, {
      ...(facts.available ? { knownFiles: facts.files.map((f) => f.path) } : {}),
      scope: facts.scope,
    })
    skeleton = built.skeleton
    // 成文时间取「本范围内有节点留下的来源」里最早的修改时间：偏保守，宁多报需复核。
    const remaining = skeletonSourcePathsOf(built.skeleton)
    const contributing = defaultStamps.filter((s) => remaining.has(s.path))
    skeletonSource = {
      kind: 'default',
      sources: built.sources.map((b) => ({ path: b.path, nodes: b.nodes })),
      problems: [...read.problems, ...built.sources.filter((b) => b.problem).map((b) => `${b.path}：${b.problem}`), ...built.problems],
    }
    knowledgeAuthoredAt = contributing.length > 0 ? Math.min(...contributing.map((s) => s.mtimeMs)) : null
  }
  const tree = buildKnowledgeTree(facts, { skeleton })
  const entry: KnowledgeFactsCacheEntry = {
    at: nowMs,
    facts,
    tree,
    skeletonSource,
    knowledgeAuthoredAt,
    ...(skeletonProblem ? { skeletonProblem } : {}),
  }
  knowledgeFactsCache.set(key, entry)
  return entry
}

function basenameOf(p: string): string {
  return p.includes('/') ? p.slice(p.lastIndexOf('/') + 1) : p
}

/** 骨架节点归属的来源文件：默认骨架的节点 id 是「<来源路径>:<行路径>」。 */
function skeletonSourcePathsOf(nodes: readonly KnowledgeSkeletonNode[]): Set<string> {
  const out = new Set<string>()
  const visit = (list: readonly KnowledgeSkeletonNode[]): void => {
    for (const n of list) {
      const cut = n.id.indexOf(':')
      if (cut > 0) out.add(n.id.slice(0, cut))
      visit(n.children ?? [])
    }
  }
  visit(nodes)
  return out
}

const KNOWLEDGE_FLAGS_MAX = 200
/** 测试文件（__tests__ 目录下或 .test./.spec. 后缀）：开关读数里把测试引用单列。 */
const KNOWLEDGE_TEST_PATH_RE = /(^|\/)__tests__\/|\.(test|spec)\.[cm]?[jt]sx?$/

function queryString(v: unknown): string {
  return typeof v === 'string' ? v : ''
}

/** 知识端点共用的 scope 解析：缺省 custom；非法时回 400 并返回 null。 */
function knowledgeScopeOf(ctx: Parameters<typeof fail>[0]): string | null {
  const rawScope = queryString(ctx.query.scope)
  const scopeInput = rawScope.trim() === '' ? 'custom' : rawScope.trim()
  const scopeProblem = scopeProblemOf(scopeInput)
  if (scopeProblem) {
    fail(ctx, 400, scopeProblem, { code: 'invalid_scope' })
    return null
  }
  return canonicalScopeOf(scopeInput) ?? scopeInput
}

/**
 * 运行记录读取的短缓存：主检出上最近 800 个门禁运行记录有 28 MiB，运行事实与校准两个端点每次
 * 请求都同步重读会把事件循环卡住。键里带来源指纹（台账修改时间、文件数），来源一变即失效。
 */
const runtimeReadCache: Array<{ key: string; at: number; value: unknown }> = []
function cachedRuntimeRead<T>(key: string, read: () => T, nowMs: number = Date.now()): T {
  const hit = runtimeReadCache.find((c) => c.key === key)
  if (hit && nowMs - hit.at < KNOWLEDGE_FACTS_CACHE_TTL_MS) return hit.value as T
  const value = read()
  runtimeReadCache.push({ key, at: nowMs, value })
  while (runtimeReadCache.length > 4) runtimeReadCache.shift()
  return value
}
/** 运行记录来源指纹：几份台账的修改时间与两个目录的文件数（不读内容）。 */
function runtimeSourceStamp(root: string, webUiHome: string): string {
  const parts: string[] = []
  const mtimeOf = (p: string): string => {
    try {
      return String(Math.floor(statSync(p).mtimeMs))
    } catch {
      return '-'
    }
  }
  const countOf = (d: string): string => {
    try {
      return String(readdirSync(d).length)
    } catch {
      return '-'
    }
  }
  for (const rel of ['.qgate/runs', '.qgate/reads.jsonl', '.swarm-yuan/gate-deny.jsonl', '.swarm-yuan/gate-audit.jsonl']) {
    parts.push(rel.endsWith('.jsonl') ? mtimeOf(joinPath(root, rel)) : countOf(joinPath(root, rel)))
  }
  for (const rel of ['tool-exec-audit', 'execution-records', 'run-outcome/run-outcomes.jsonl']) {
    parts.push(rel.endsWith('.jsonl') ? mtimeOf(joinPath(webUiHome, rel)) : countOf(joinPath(webUiHome, rel)))
  }
  return parts.join('|')
}
function runtimeFactsOf(root: string, webUiHome: string, windowDays: number, maxEvents: number) {
  const key = `facts ${root} ${webUiHome} ${windowDays} ${maxEvents} ${runtimeSourceStamp(root, webUiHome)}`
  return cachedRuntimeRead(key, () => readRuntimeFacts({ repoRoot: root, webUiHome, windowDays, maxEvents }))
}
function trajectorySignalsOf(root: string, webUiHome: string, windowDays: number, knownPaths: ReadonlySet<string> | undefined, scope: string | undefined) {
  const key = `signals ${root} ${windowDays} ${knownPaths ? knownPaths.size : '-'} ${scope ?? '-'} ${runtimeSourceStamp(root, webUiHome)}`
  return cachedRuntimeRead(key, () => collectTrajectorySignals({ repoRoot: root, windowDays, ...(knownPaths ? { knownPaths } : {}), ...(scope ? { scope } : {}) })) as TrajectorySignalsReport
}

/** 锚点文件的修改时间（epoch ms）：只 stat 事实层扫到的仓内相对路径，越界路径与符号链接跳过。 */
function anchorMtimesOf(root: string, facts: CodeFacts): Map<string, number> {
  const out = new Map<string, number>()
  for (const f of facts.files) {
    const rel = f.path
    if (!rel || rel.startsWith('/') || rel.split('/').includes('..')) continue
    try {
      const st = lstatSync(joinPath(root, rel))
      if (st.isFile() && !st.isSymbolicLink()) out.set(rel, st.mtimeMs)
    } catch {
      // 单个文件 stat 失败只让它不判漂移，不阻断校准。
    }
  }
  return out
}

/** 查询串里的正整数参数：缺省或非法返回 fallback。 */
function positiveIntOf(raw: unknown, fallback: number): number {
  const n = Number(queryString(raw))
  return Number.isFinite(n) && n > 0 ? n : fallback
}

router.get('/knowledge-facts', (ctx) => {
  const scope = knowledgeScopeOf(ctx)
  if (scope === null) return
  const { facts, tree, skeletonProblem, skeletonSource } = loadKnowledgeFacts(scope)
  const verification = verifyKnowledgeTree(tree, facts)
  const skeleton = tree.root.children.map((n) => ({
    id: n.id,
    title: n.title,
    kind: n.kind,
    summary: n.summary,
    childCount: n.children.length,
    stats: n.stats,
  }))
  ok(ctx, {
    report: {
      available: facts.available,
      root: facts.root,
      scope: facts.scope,
      generatedAt: facts.generatedAt,
      stats: facts.stats,
      flags: facts.flagMaps.slice(0, KNOWLEDGE_FLAGS_MAX).map((m) => ({ key: m.key, references: m.references.length, testReferences: m.references.filter((r) => KNOWLEDGE_TEST_PATH_RE.test(r.path)).length })),
      skeleton,
      skeletonSource,
      verification: {
        nodes: verification.nodes,
        verified: verification.verified,
        stale: verification.stale,
        unverifiable: verification.unverifiable,
        anchors: verification.anchors,
        missingAnchors: verification.missingAnchors,
        lineDrift: verification.lineDrift,
      },
      problems: [
        ...facts.problems,
        ...(skeletonProblem ? [skeletonProblem] : []),
        ...(facts.flagMaps.length > KNOWLEDGE_FLAGS_MAX ? [`功能开关共 ${facts.flagMaps.length} 个，只列前 ${KNOWLEDGE_FLAGS_MAX} 个`] : []),
      ],
    },
  })
})

router.get('/knowledge-facts/expand', (ctx) => {
  const scope = knowledgeScopeOf(ctx)
  if (scope === null) return
  const { facts, tree } = loadKnowledgeFacts(scope)
  if (!facts.available) {
    ok(ctx, {
      available: false,
      view: null,
      report: { scope: facts.scope, problems: facts.problems },
    })
    return
  }
  const nodeId = queryString(ctx.query.node).trim()
  const depthRaw = Number(queryString(ctx.query.depth))
  const budgetRaw = Number(queryString(ctx.query.budget))
  const detail = queryString(ctx.query.detail) === '1' || queryString(ctx.query.detail) === 'true'
  const view = expandKnowledgeTree(tree, {
    ...(nodeId ? { nodeId } : {}),
    ...(Number.isFinite(depthRaw) && depthRaw > 0 ? { depth: depthRaw } : {}),
    ...(Number.isFinite(budgetRaw) && budgetRaw > 0 ? { budgetChars: budgetRaw } : {}),
    includeDetail: detail,
  })
  if (!view) {
    fail(ctx, 404, `知识树节点不存在：${nodeId || '（空）'}`)
    return
  }
  ok(ctx, { available: true, view })
})

// 树形寻址（2026-12-18 L055：淘宝 M32 余项）——给决策焦点文本，沿「骨架→索引→内容」
// 找最小可执行知识；`-词` 或 exclude= 反向排除。查询长度有上限，截断在 notes 披露。
const KNOWLEDGE_ADDRESS_QUERY_MAX = 1000
const KNOWLEDGE_ADDRESS_EXCLUDE_MAX = 8

router.get('/knowledge-facts/address', (ctx) => {
  const scope = knowledgeScopeOf(ctx)
  if (scope === null) return
  const { facts, tree } = loadKnowledgeFacts(scope)
  if (!facts.available) {
    ok(ctx, { available: false, result: null, report: { scope: facts.scope, problems: facts.problems } })
    return
  }
  const rawQuery = queryString(ctx.query.q)
  const queryTruncated = rawQuery.length > KNOWLEDGE_ADDRESS_QUERY_MAX
  const excludeRaw = (Array.isArray(ctx.query.exclude) ? ctx.query.exclude : [ctx.query.exclude])
    .filter((e): e is string => typeof e === 'string').map((e) => e.trim()).filter((e) => e.length > 0)
  const exclude = excludeRaw.slice(0, KNOWLEDGE_ADDRESS_EXCLUDE_MAX)
  const budget = positiveIntOf(ctx.query.budget, 0)
  const limit = positiveIntOf(ctx.query.limit, 0)
  const result = addressKnowledge(tree, {
    query: queryTruncated ? rawQuery.slice(0, KNOWLEDGE_ADDRESS_QUERY_MAX) : rawQuery,
    ...(budget > 0 ? { budgetChars: budget } : {}),
    ...(limit > 0 ? { limit } : {}),
    exclude,
  })
  if (queryTruncated) result.notes.push(`查询超过 ${KNOWLEDGE_ADDRESS_QUERY_MAX} 字符，已截断`)
  if (excludeRaw.length > exclude.length) result.notes.push(`排除项最多 ${KNOWLEDGE_ADDRESS_EXCLUDE_MAX} 个，多余项已忽略`)
  ok(ctx, { available: true, result })
})

// 规则矩阵（2026-12-19 L055：淘宝 M30 余项）——四类规则声明源读成带 文件:行 锚点的规则行。
router.get('/knowledge-facts/rules', (ctx) => {
  const scope = knowledgeScopeOf(ctx)
  if (scope === null) return
  const { facts } = loadKnowledgeFacts(scope)
  const kindRaw = Array.isArray(ctx.query.kind) ? ctx.query.kind : [ctx.query.kind]
  const kinds = kindRaw
    .filter((k): k is string => typeof k === 'string')
    .map((k) => k.trim())
    .filter((k): k is RuleKind => (RULE_KINDS as readonly string[]).includes(k))
  const report = readRuleMatrix({
    repoRoot: knowledgeFactsRoot(),
    flagMaps: facts.available ? facts.flagMaps : null,
    ...(kinds.length > 0 ? { kinds } : {}),
    limit: positiveIntOf(ctx.query.limit, 400),
  })
  ok(ctx, { report })
})

// 运行事实（2026-12-19 L055：淘宝 M30 余项）——web-ui 状态根与仓内的结构化运行记录 → 事件与运行期关系边。
router.get('/knowledge-facts/runtime', (ctx) => {
  const days = positiveIntOf(ctx.query.days, 30)
  ok(ctx, { report: runtimeFactsOf(knowledgeFactsRoot(), hermesWebUiHome(), days, positiveIntOf(ctx.query.limit, 2000)) })
})

// 轨迹校准（2026-12-19 L055：淘宝 M07/P223 收缩吸收）——读/改/拦信号聚合到知识节点，
// 给出过期、成文后变更、查阅后变更与骨架候选；骨架成文时间取骨架来源文件的修改时间。
router.get('/knowledge-facts/calibration', (ctx) => {
  const scope = knowledgeScopeOf(ctx)
  if (scope === null) return
  const root = knowledgeFactsRoot()
  const days = positiveIntOf(ctx.query.days, 30)
  const { facts, tree, knowledgeAuthoredAt } = loadKnowledgeFacts(scope)
  // 只留归属得到知识节点的信号：vendor、依赖目录、已删除文件的改动不进校准（不然会占满信号上限）。
  const signals = trajectorySignalsOf(root, hermesWebUiHome(), days, facts.available ? new Set(facts.files.map((f) => f.path)) : undefined, facts.available ? facts.scope : undefined)
  const report = calibrateKnowledge({
    tree,
    facts,
    signals,
    fileMtimes: facts.available ? anchorMtimesOf(root, facts) : null,
    knowledgeAuthoredAt,
    windowDays: days,
  })
  ok(ctx, { report })
})

// 代码库 AI 健康度（2026-12-18 L055：淘宝 M36/P236 收缩吸收）——五维度加权总分对照 80 分基线；
// 锚点有效率为参考项，只看专家骨架节点，没配骨架时为 null。
router.get('/knowledge-facts/ai-health', (ctx) => {
  const scope = knowledgeScopeOf(ctx)
  if (scope === null) return
  const { facts, tree } = loadKnowledgeFacts(scope)
  const report = scoreAiHealth(facts, { tree })
  ok(ctx, { report })
})

// 外部 CLI 会话索引（2026-10-27 版本差异吸收：kimi-code 2.3.3「导入 Claude Code 与
// Codex 会话」的只读版）：扫本机两源会话目录归一成索引，不复制正文、不写源目录。
// includeTitles=1 才回首条用户消息预览（默认关）；source 可按来源过滤。
router.get('/external-sessions', async (ctx) => {
  try {
    const rawLimit = typeof ctx.query.limit === 'string' ? Number(ctx.query.limit) : 30
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(Math.trunc(rawLimit), 200)) : 30
    const includeTitles = ctx.query.includeTitles === '1'
    const rawSource = typeof ctx.query.source === 'string' ? ctx.query.source.trim() : ''
    // 未知来源显式 400：静默忽略会让人以为"筛过了"（与 callgate/rule 的严格校验同纪律）。
    if (rawSource && rawSource !== 'claude-code' && rawSource !== 'codex') {
      ctx.status = 400
      ctx.body = { ok: false, problems: [`source 只接受 claude-code | codex，收到：${rawSource}`] }
      return
    }
    const source = rawSource === 'claude-code' || rawSource === 'codex' ? rawSource : undefined
    // source 必须下推到扫描层：事后过滤会先被 limit 截断另一源的额度，
    // 出现「指定 codex 却返回空」（2026-10-27 活体走查实锤）。
    const report = scanExternalSessions({ limit, includeTitles, ...(source ? { source } : {}) })
    ctx.body = { ok: true, report }
  } catch (e) {
    fail(ctx, 500, e instanceof Error ? e.message : String(e))
  }
})

// 预算状态（残余项⑤）：只读；策略写面在下方 POST。
// 策略文件损坏（BudgetPolicyFileError，2026-12-08 批二）时读面经 unavailable 如实降级
// （available:false），不猜数；写面拒绝且不写文件。
router.get('/budget-status', async (ctx) => {
  try {
    const userId = typeof ctx.query.userId === 'string' && ctx.query.userId ? ctx.query.userId : undefined
    const profileId = typeof ctx.query.profileId === 'string' && ctx.query.profileId ? ctx.query.profileId : undefined
    ctx.body = { ok: true, status: budgetStatus({ userId, profileId }) }
  } catch (e) {
    if (e instanceof BudgetPolicyFileError) {
      unavailable(ctx, e.message)
      return
    }
    fail(ctx, 500, e instanceof Error ? e.message : String(e))
  }
})

router.get('/budget-policies', async (ctx) => {
  try {
    ctx.body = { ok: true, policies: listBudgetPolicies() }
  } catch (e) {
    if (e instanceof BudgetPolicyFileError) {
      unavailable(ctx, e.message)
      return
    }
    fail(ctx, 500, e instanceof Error ? e.message : String(e))
  }
})

router.post('/budget-policy', async (ctx) => {
  if (writeDenied(ctx)) return
  const b = (ctx.request.body ?? {}) as Record<string, unknown>
  const action = b.action === 'warn' || b.action === 'downgrade' || b.action === 'block' ? b.action as BudgetAction : null
  const dailyUsd = Number(b.dailyUsd)
  const userId = typeof b.userId === 'string' && b.userId ? b.userId : undefined
  const profileId = typeof b.profileId === 'string' && b.profileId ? b.profileId : undefined
  if ((!userId && !profileId) || !action || !Number.isFinite(dailyUsd) || dailyUsd < 0) {
    fail(ctx, 400, '须提供 userId 或 profileId、dailyUsd≥0、action=warn|downgrade|block')
    return
  }
  try {
    ctx.body = { ok: true, policy: setBudgetPolicy({ userId, profileId, dailyUsd, action }) }
  } catch (e) {
    // 文件损坏=服务端状态（非入参问题）：非 2xx 带 error，文件保持原字节不被覆盖
    if (e instanceof BudgetPolicyFileError) {
      fail(ctx, 500, e.message, { code: 'budget-policy-file-error' })
      return
    }
    fail(ctx, 400, e instanceof Error ? e.message : String(e))
  }
})

router.post('/budget-policy/remove', async (ctx) => {
  if (writeDenied(ctx)) return
  const b = (ctx.request.body ?? {}) as Record<string, unknown>
  try {
    const removed = removeBudgetPolicy({
      userId: typeof b.userId === 'string' && b.userId ? b.userId : undefined,
      profileId: typeof b.profileId === 'string' && b.profileId ? b.profileId : undefined,
    })
    ctx.body = { ok: true, removed }
  } catch (e) {
    if (e instanceof BudgetPolicyFileError) {
      fail(ctx, 500, e.message, { code: 'budget-policy-file-error' })
      return
    }
    fail(ctx, 500, e instanceof Error ? e.message : String(e))
  }
})

// 沙箱租约与清扫（残余项⑥）：清扫只动沙箱根内目录，未配置根拒绝。
router.get('/sandbox/leases', async (ctx) => {
  ctx.body = { ok: true, leases: listLeases() }
})

router.post('/sandbox/lease', async (ctx) => {
  if (writeDenied(ctx)) return
  const b = (ctx.request.body ?? {}) as Record<string, unknown>
  const res = registerLease({
    runId: String(b.runId ?? ''),
    sessionId: typeof b.sessionId === 'string' ? b.sessionId : undefined,
    workspace: String(b.workspace ?? ''),
    ttlMs: typeof b.ttlMs === 'number' ? b.ttlMs : undefined,
  })
  if (!res.ok) {
    ctx.status = 400
    ctx.body = { ok: false, problems: res.problems }
    return
  }
  ctx.body = res
})

router.post('/sandbox/sweep', async (ctx) => {
  if (writeDenied(ctx)) return
  const b = (ctx.request.body ?? {}) as Record<string, unknown>
  const result = sweepExpiredLeases({ dryRun: b.dryRun === true })
  if (!result.root) {
    // detail 与 error 同文但分键保留：harness-controller.test.ts 断言 sweep.body.detail，
    // 旧客户端也读该键；error 是统一出口的规范键（过渡期双键）。
    const detail = '未配置 HERMES_SANDBOX_WORKSPACES_ROOT，拒绝清扫'
    fail(ctx, 409, detail, { extra: { detail, ...result } })
    return
  }
  ctx.body = { ok: true, ...result }
})

// 九层运行体检（2026-10-18 Harness 可靠性轮）：按源文九层逐项给证据与差距。
// 30s 进程内缓存：采集要读审计账/检查点库/评测库，治理页轮询不应重复扫盘。
let nineLayersCache: { at: number; days: number; report: NineLayersReport } | null = null
const NINE_LAYERS_TTL_MS = 30_000

router.get('/nine-layers', async (ctx) => {
  try {
    const days = daysOf(ctx.query.days)
    const now = Date.now()
    if (!nineLayersCache || nineLayersCache.days !== days || now - nineLayersCache.at > NINE_LAYERS_TTL_MS) {
      const inputs = await collectNineLayersInputs(days)
      nineLayersCache = { at: now, days, report: buildNineLayers(inputs) }
    }
    ctx.body = { ...nineLayersCache.report, ok: true, cachedAt: nineLayersCache.at }
  } catch (e) {
    fail(ctx, 500, e instanceof Error ? e.message : String(e))
  }
})

// P2-5：启动时把 qgate FAIL/CONDITIONAL 回流成经验候选（指纹幂等、fail-soft）。
// 测试环境跳过：避免单测扫描真实 .qgate/runs 并写真实经验库。
if (process.env.NODE_ENV !== 'test') {
  void import('../expcandidates/exp-store')
    .then((m) => m.ingestQgateRuns())
    .catch(() => { /* 回流失败不影响治理面 */ })
  // 残余项⑥：沙箱租约 janitor（显式配置根与间隔才启动）。
  startSandboxJanitorIfEnabled()
}

// W3：任务模型读模型路由（挂本前缀下零 patch：/api/harness/taskmodel/:taskId）
router.use(taskModelRoutes.routes())

export const harnessRoutes = router
