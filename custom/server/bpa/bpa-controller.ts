/**
 * 流程架构域端点（bpa）：
 *   GET  /api/bpa/architecture   全树+配置+体检报告（首屏一拉全量）
 *   PUT  /api/bpa/node           upsert 节点（结构完整性写入点强制）
 *   DELETE /api/bpa/node/:id     级联删除（子孙+引用清理）
 *   PUT  /api/bpa/config         治理参数（构图法切换联动分区集）
 *   POST /api/bpa/validate       立即体检
 *   POST /api/bpa/seed           载入示例架构（覆盖写，需 confirm=true）
 *   GET/POST /api/bpa/maturity   PEMM 成熟度：历史 / 提交自评
 *   GET  /api/bpa/admission      场景准入：四条排除规则三态判定 + 各节点最新签署结论（2026-11-28）
 *   POST /api/bpa/admission/:nodeId/sign  签署「可进入试点/暂缓」（登录身份；pilot 须四条全清）
 *   GET  /api/bpa/admission/:nodeId/kpi-draft  单条 KPI 转 Outcome 度量草稿（只读，人工确认后落 Outcome）
 */
import Router from '@koa/router'
import type { Context } from 'koa'
import type { BpaConfig, BpaFramework, BpaNode, PemmAssessment, PemmFactorKey } from './bpa-types'
import { BPA_FRAMEWORK_SECTIONS, BPA_DEFAULT_CONFIG, PEMM_FACTORS } from './bpa-types'
import {
  architectureFile, readArchitecture, readArchitectureDetail, writeArchitecture, upsertNode, deleteNodeCascade,
  BpaUpsertError, readMaturityHistory, appendMaturity, pemmOverall,
} from './bpa-store'
import { validateArchitecture } from './bpa-validate'
import { seedArchitecture } from './bpa-seed'
import { enumerateE2E } from './bpa-e2e'
import { PCF_CATEGORIES, pcfGapReport } from './bpa-pcf'
import { readAudit, recordAudit, reviewDue } from './bpa-audit'
import { exportArchitectureMarkdown } from './bpa-export'
import { readTaskLinks, upsertTaskLink, removeTaskLink, groupByProcess } from './bpa-task-link'
import { assessAdmission, ADMISSION_RULES } from './bpa-admission'
import { appendAdmissionRecord, readAdmissionStore, type BpaAdmissionRecord } from './bpa-admission-store'
import { deriveAdmissionSignatureState } from './bpa-admission-status'
import { assessReadiness, validateReadinessInput, processSummaryPendingItems } from './bpa-readiness'
import { buildKpiMeasureDraft } from './bpa-kpi-draft'
import { listPeople } from '../agentidentity/people'
import { requireAuthenticatedActor } from '../approval-inbox/human-gate'
import { ok, fail, bodyOf } from '../lib/http'

const router = new Router({ prefix: '/api/bpa' })

/** 在岗自然人（id+显示名）；名单读不到返回 null——主责规则如实「无法判定」，不猜。 */
function activePeopleOrNull(): Array<{ id: string; name: string }> | null {
  try {
    return listPeople().filter((p) => p.active).map((p) => ({ id: p.id, name: p.name }))
  } catch {
    return null
  }
}

function snapshot(): { config: BpaConfig; nodes: BpaNode[]; updatedAt: number; report: ReturnType<typeof validateArchitecture>; store: string } {
  const arch = readArchitecture()
  return { config: arch.config, nodes: arch.nodes, updatedAt: arch.updatedAt, report: validateArchitecture(arch), store: architectureFile() }
}

router.get('/architecture', async (ctx: Context) => {
  ctx.body = { ok: true, ...snapshot() }
})

router.put('/node', async (ctx: Context) => {
  const body = (ctx.request.body ?? {}) as { node?: BpaNode }
  if (!body.node || typeof body.node !== 'object' || typeof body.node.id !== 'string') {
    ctx.status = 400
    ctx.body = { ok: false, problems: ['node 必填（含 id/level/parentId）'] }
    return
  }
  const arch = readArchitecture()
  try {
    upsertNode(arch, body.node)
  } catch (err) {
    const status = err instanceof BpaUpsertError ? 400 : 500
    ctx.status = status
    ctx.body = { ok: false, problems: [err instanceof Error ? err.message : String(err)] }
    return
  }
  writeArchitecture(arch.nodes, arch.config)
  recordAudit(validateArchitecture(arch), 'write') // 写操作附带体检快照（留痕面）
  ctx.body = { ok: true, ...snapshot() }
})

router.delete('/node/:id', async (ctx: Context) => {
  const id = ctx.params.id
  const arch = readArchitecture()
  const removed = deleteNodeCascade(arch, id)
  if (removed.length === 0) {
    ctx.status = 404
    ctx.body = { ok: false, problems: [`节点 ${id} 不存在`] }
    return
  }
  writeArchitecture(arch.nodes, arch.config)
  recordAudit(validateArchitecture(arch), 'write')
  ctx.body = { ok: true, removed, ...snapshot() }
})

router.put('/config', async (ctx: Context) => {
  const body = (ctx.request.body ?? {}) as Partial<BpaConfig> & { framework?: BpaFramework }
  const arch = readArchitecture()
  const next: BpaConfig = { ...arch.config, ...body }
  if (next.framework && BPA_FRAMEWORK_SECTIONS[next.framework]) {
    next.mapSections = BPA_FRAMEWORK_SECTIONS[next.framework] // 构图法切换 → 分区集联动
  } else {
    next.framework = BPA_DEFAULT_CONFIG.framework
  }
  if (!Array.isArray(next.mapSections) || next.mapSections.length === 0) {
    next.mapSections = BPA_FRAMEWORK_SECTIONS[next.framework]
  }
  next.maxDepth = Math.min(6, Math.max(1, Number(next.maxDepth) || 6))
  next.reviewCycleDays = Math.min(3650, Math.max(7, Number(next.reviewCycleDays) || 180))
  writeArchitecture(arch.nodes, next)
  recordAudit(validateArchitecture({ ...arch, config: next }), 'write')
  ctx.body = { ok: true, ...snapshot() }
})

router.post('/validate', async (ctx: Context) => {
  const arch = readArchitecture()
  const report = validateArchitecture(arch)
  recordAudit(report, 'validate') // 手动体检落账（评估—改进—再评估闭环的体检侧）
  ctx.body = { ok: true, report, reviewDue: reviewDue(arch.config.reviewCycleDays) }
})

// 体检留痕 + 评审周期（reviewCycleDays 活约束）
router.get('/audit', async (ctx: Context) => {
  const arch = readArchitecture()
  ctx.body = { ok: true, history: readAudit(), reviewDue: reviewDue(arch.config.reviewCycleDays) }
})

// 架构报告导出（自包含 Markdown：清单/地图/体检/链路/对标/PEMM 六账）
router.get('/export', async (ctx: Context) => {
  const arch = readArchitecture()
  const maturityHistory = readMaturityHistory()
  const md = exportArchitectureMarkdown(arch, validateArchitecture(arch), maturityHistory.length > 0 ? maturityHistory[maturityHistory.length - 1] : null)
  ctx.set('Content-Disposition', 'attachment; filename="bpa-architecture-report.md"')
  ctx.type = 'text/markdown; charset=utf-8'
  ctx.body = md
})

// 三要素之末：流程间关系——端到端链路枚举 + 孤岛/环路检测
router.get('/e2e', async (ctx: Context) => {
  const arch = readArchitecture()
  ctx.body = { ok: true, e2e: enumerateE2E(arch.nodes) }
})

// PCF 对标：跨行业参照集 + 我的覆盖差距
router.get('/pcf', async (ctx: Context) => {
  const arch = readArchitecture()
  const l1s = arch.nodes.filter((n) => n.level === 1)
  ctx.body = {
    ok: true,
    reference: PCF_CATEGORIES,
    gap: pcfGapReport(l1s.map((n) => ({ id: n.id, name: n.name, ...(n.pcfRef ? { pcfRef: n.pcfRef } : {}) }))),
  }
})

router.post('/seed', async (ctx: Context) => {
  const body = (ctx.request.body ?? {}) as { confirm?: boolean }
  if (body.confirm !== true) {
    ctx.status = 400
    ctx.body = { ok: false, problems: ['载入示例将覆盖现有架构——confirm=true 才执行（先导出现有清单再覆盖是安全习惯）'] }
    return
  }
  const seeded = seedArchitecture()
  writeArchitecture(seeded.nodes, seeded.config)
  recordAudit(validateArchitecture(seeded), 'write')
  ctx.body = { ok: true, seeded: seeded.nodes.length, ...snapshot() }
})

// 任务 ↔ 流程映射（文章「架构作为任务拆解/派发/评估的上游字典」的生产面）
router.get('/task-links', async (ctx: Context) => {
  const arch = readArchitecture()
  ctx.body = { ok: true, links: readTaskLinks(), byProcess: groupByProcess(), l3Count: arch.nodes.filter((n) => n.level === 3).length }
})

router.put('/task-link', async (ctx: Context) => {
  const body = (ctx.request.body ?? {}) as { taskId?: string; processId?: string; note?: string }
  if (!body.taskId?.trim() || !body.processId?.trim()) {
    ctx.status = 400
    ctx.body = { ok: false, problems: ['taskId 与 processId 必填'] }
    return
  }
  const arch = readArchitecture()
  const target = arch.nodes.find((n) => n.id === body.processId && n.level === 3)
  if (!target) {
    ctx.status = 404
    ctx.body = { ok: false, problems: [`L3 流程 ${body.processId} 不存在（映射只作用于拆解层级的流程主体）`] }
    return
  }
  ctx.body = { ok: true, links: upsertTaskLink(body.taskId.trim(), body.processId.trim(), body.note), byProcess: groupByProcess() }
})

router.delete('/task-link', async (ctx: Context) => {
  const body = (ctx.request.body ?? {}) as { taskId?: string; processId?: string }
  if (!body.taskId?.trim() || !body.processId?.trim()) {
    ctx.status = 400
    ctx.body = { ok: false, problems: ['taskId 与 processId 必填'] }
    return
  }
  ctx.body = { ok: true, links: removeTaskLink(body.taskId.trim(), body.processId.trim()), byProcess: groupByProcess() }
})

router.get('/maturity', async (ctx: Context) => {
  ctx.body = { ok: true, history: readMaturityHistory() }
})

router.post('/maturity', async (ctx: Context) => {
  const body = (ctx.request.body ?? {}) as { scores?: Record<string, unknown>; note?: string }
  if (!body.scores || typeof body.scores !== 'object') {
    ctx.status = 400
    ctx.body = { ok: false, problems: ['scores 必填（P0-P4 各因素分值 0-4）'] }
    return
  }
  const validKeys = new Set(PEMM_FACTORS.map((f) => f.key as string))
  const scores: Partial<Record<PemmFactorKey, number>> = {}
  for (const [k, v] of Object.entries(body.scores)) {
    if (!validKeys.has(k)) continue
    const n = Number(v)
    if (Number.isInteger(n) && n >= 0 && n <= 4) scores[k as PemmFactorKey] = n
  }
  if (Object.keys(scores).length === 0) {
    ctx.status = 400
    ctx.body = { ok: false, problems: ['无有效分值（需 0-4 整数，因素键见 PEMM_FACTORS）'] }
    return
  }
  const entry: PemmAssessment = {
    id: `pemm-${Date.now().toString(36)}`,
    scoredAt: Date.now(),
    scores,
    ...(typeof body.note === 'string' && body.note.trim() ? { note: body.note.trim().slice(0, 500) } : {}),
  }
  const history = appendMaturity(entry)
  ctx.body = { ok: true, entry, overall: pemmOverall(scores), history }
})

// —— 场景准入（B1/B2，2026-11-28）：四条排除规则三态判定 + 人签署的可进试点/暂缓 ——
// 只披露不设门（2026-11-01「机制扩展停止」）：结果合同创建不被这里阻断，缺口在这里可见。
router.get('/admission', async (ctx: Context) => {
  const archRead = readArchitectureDetail()
  const storeRead = readAdmissionStore()
  const activePeople = activePeopleOrNull()
  // 每节点取最新签署记录：一次读账折叠成 Map（不逐节点重读文件）；坏档时没有「最新」
  const latestByNode = new Map<string, BpaAdmissionRecord>()
  if (storeRead.available) {
    for (const r of storeRead.records) {
      const cur = latestByNode.get(r.nodeId)
      if (!cur || r.signedAt >= cur.signedAt) latestByNode.set(r.nodeId, r)
    }
  }
  // 架构读不到就没有可评估的节点；人员名单读不到则最新签署不得判为有效（规则含无法判定）
  const nodes = archRead.available ? archRead.architecture.nodes : []
  const sourcesAvailable = archRead.available && storeRead.available && activePeople !== null
  ok(ctx, {
    rules: ADMISSION_RULES,
    peopleAvailable: activePeople !== null,
    architectureAvailable: archRead.available,
    storeAvailable: storeRead.available,
    // 可用时不带原因字段；不可用时把读取器给出的原因原样披露（缺文件≠坏档）
    ...(archRead.available ? {} : { architectureProblem: archRead.problem }),
    ...(storeRead.available ? {} : { storeProblem: storeRead.problem }),
    nodes: nodes.map((n) => {
      const current = assessAdmission(n, { activePeople })
      const latest = latestByNode.get(n.id) ?? null
      // 展示用 0 只表示存量节点缺版本；状态判定传 null，避免把 0 当有效版本
      const nodeUpdatedAt = typeof n.updatedAt === 'number' && n.updatedAt > 0 ? n.updatedAt : null
      return {
        ...current,
        // 就绪问卷与流程对照（2026-12-08 批一 D1/D2）：与排除规则并列披露，不参与签署状态判定
        asIs: n.asIs ?? '',
        toBe: n.toBe ?? '',
        readiness: assessReadiness(n.readiness),
        latest,
        nodeUpdatedAt: typeof n.updatedAt === 'number' ? n.updatedAt : 0,
        signatureState: deriveAdmissionSignatureState({ current, latest, nodeUpdatedAt, sourcesAvailable }),
      }
    }),
    checkedAt: Date.now(),
  })
})

router.post('/admission/:nodeId/sign', async (ctx: Context) => {
  let actor: { username: string }
  try {
    actor = requireAuthenticatedActor(ctx)
  } catch (e) {
    fail(ctx, 401, e instanceof Error ? e.message : '需要登录身份', { code: 'authenticated_actor_required' })
    return
  }
  const body = bodyOf<{ conclusion?: unknown; reason?: unknown }>(ctx)
  // 署名取服务端登录身份；请求体同名字段（signedBy）不读取（2026-11-24 批一 D6 先例）
  const conclusion = body.conclusion === 'pilot' || body.conclusion === 'deferred' ? body.conclusion : null
  if (!conclusion) {
    fail(ctx, 400, 'conclusion 须为 pilot（可进入试点）或 deferred（暂缓）', { code: 'invalid_input', problems: ['conclusion 缺失或取值非法'] })
    return
  }
  const reason = typeof body.reason === 'string' ? body.reason.trim() : ''
  if (reason.length < 10) {
    fail(ctx, 400, `reason 须至少 10 字（现 ${reason.length} 字）——签署结论是对外承诺，一句话理由不足以复核`, { code: 'invalid_input', problems: ['reason 过短'] })
    return
  }
  // 签署人须为在岗自然人（登录名匹配编号或姓名；与责任卡 primaryOwner 同纪律）。
  // 名单读不到时拒绝：署名是执法面，核不了就不放（fail-closed），与读模型的 fail-soft 相反。
  const activePeople = activePeopleOrNull()
  const signerIsPerson = activePeople !== null
    && activePeople.some((p) => p.id === actor.username || p.name === actor.username)
  if (!signerIsPerson) {
    fail(ctx, 400, activePeople === null
      ? '在岗自然人名单读不到，无法核实签署人——签署暂不接受（名单恢复后重试）'
      : `签署人 ${actor.username} 不是在岗自然人（准入结论须由在岗自然人签署）`, { code: 'signer_not_active' })
    return
  }
  // 架构源不可用与节点不存在必须分开：坏档时 404 会误导操作者重建数据
  const archRead = readArchitectureDetail()
  if (!archRead.available) {
    fail(ctx, 503, `架构存储不可用，无法确认节点 ${ctx.params.nodeId}：${archRead.problem}`, { code: 'bpa_store_unavailable' })
    return
  }
  const node = archRead.architecture.nodes.find((n) => n.id === ctx.params.nodeId)
  if (!node) {
    fail(ctx, 404, `节点 ${ctx.params.nodeId} 不存在`, { code: 'not_found' })
    return
  }
  const assessment = assessAdmission(node, { activePeople })
  // 开建就绪与流程对照门禁（2026-12-08 批一 D1/D2）：与排除规则并列但分离，
  // 签署 pilot 时任一未清即 409，待补清单合并给出；deferred 不受此限。
  // 存量已签 pilot 不回填、不失效——签署状态判定（bpa-admission-status）一字未改。
  const readinessAssessment = assessReadiness(node.readiness)
  if (conclusion === 'pilot') {
    const summaryProblems = processSummaryPendingItems(node)
    const allPending = [...assessment.pendingItems, ...readinessAssessment.pendingItems, ...summaryProblems]
    if (allPending.length > 0) {
      const blockedByRules = assessment.derived === 'blocked'
      fail(ctx, 409, blockedByRules
        ? '存在命中或无法判定的排除规则，不能签署「可进入试点」——先补齐缺口，或签署「暂缓」'
        : '开建就绪未清（就绪五类任一缺/无日期，或现状/目标流程摘要未填写），不能签署「可进入试点」——先补齐待补项，或签署「暂缓」', {
        code: blockedByRules ? 'admission_blocked' : 'readiness_incomplete',
        problems: allPending,
      })
      return
    }
  }
  let record: BpaAdmissionRecord
  try {
    record = appendAdmissionRecord({
      nodeId: node.id,
      nodeName: node.name,
      conclusion,
      reason,
      rulesSnapshot: assessment.rules,
      pendingItems: assessment.pendingItems,
      signedBy: actor.username,
      nodeUpdatedAt: node.updatedAt,
      // 签署时的事实快照：事后登记变化不改写历史（同 rulesSnapshot 纪律）
      ...(conclusion === 'pilot' ? { readinessSnapshot: readinessAssessment, asIs: node.asIs ?? '', toBe: node.toBe ?? '' } : {}),
    })
  } catch (e) {
    fail(ctx, 500, e instanceof Error ? e.message : String(e), { code: 'admission_store_unavailable' })
    return
  }
  ok(ctx, { record, assessment })
})

// —— 开建就绪登记（2026-12-08 批一 D1/D2）：就绪问卷 + 流程对照摘要的统一写入面 ——
// 不经普通节点编辑：登记是准入行为，须登录身份并留 registeredBy/registeredAt。
// 整体替换语义：问卷是一张快照，部分更新请客户端读后全量回写（同签署快照纪律）。
// asIs/toBe 为节点字段、随本接口一并落盘（准入面板编辑不碰全量节点载荷，避免丢字段）。
// 注意：写节点会刷新 updatedAt，此前签署随之变 stale（节点事实已变，同 PUT /node）。
router.put('/admission/:nodeId/readiness', async (ctx: Context) => {
  let actor: { username: string }
  try {
    actor = requireAuthenticatedActor(ctx)
  } catch (e) {
    fail(ctx, 401, e instanceof Error ? e.message : '需要登录身份', { code: 'authenticated_actor_required' })
    return
  }
  const validated = validateReadinessInput(ctx.request.body)
  if (!validated.ok) {
    fail(ctx, 400, '就绪登记输入非法', { code: 'invalid_input', problems: validated.problems })
    return
  }
  const body = (ctx.request.body ?? {}) as { asIs?: unknown; toBe?: unknown }
  const asIs = typeof body.asIs === 'string' ? body.asIs.trim() : undefined
  const toBe = typeof body.toBe === 'string' ? body.toBe.trim() : undefined
  const archRead = readArchitectureDetail()
  if (!archRead.available) {
    fail(ctx, 503, `架构存储不可用，无法确认节点 ${ctx.params.nodeId}：${archRead.problem}`, { code: 'bpa_store_unavailable' })
    return
  }
  const node = archRead.architecture.nodes.find((n) => n.id === ctx.params.nodeId)
  if (!node) {
    fail(ctx, 404, `节点 ${ctx.params.nodeId} 不存在`, { code: 'not_found' })
    return
  }
  const registration = { ...validated.input, registeredAt: Date.now(), registeredBy: actor.username }
  try {
    upsertNode(archRead.architecture, { ...node, readiness: registration, ...(asIs !== undefined ? { asIs } : {}), ...(toBe !== undefined ? { toBe } : {}) })
    writeArchitecture(archRead.architecture.nodes, archRead.architecture.config)
    recordAudit(validateArchitecture(archRead.architecture), 'write')
  } catch (e) {
    fail(ctx, 500, e instanceof Error ? e.message : String(e), { code: 'bpa_store_unavailable' })
    return
  }
  ok(ctx, {
    nodeId: node.id,
    readiness: assessReadiness(registration),
    asIs: asIs ?? node.asIs ?? '',
    toBe: toBe ?? node.toBe ?? '',
    registeredBy: actor.username,
    registeredAt: registration.registeredAt,
  })
})

// —— KPI → 合同度量草稿（2026-12-02 批一）：只读 BPA 正本，不写 Outcome、不改 BPA ——
router.get('/admission/:nodeId/kpi-draft', async (ctx: Context) => {
  const kpiId = typeof ctx.query.kpiId === 'string' ? ctx.query.kpiId.trim() : ''
  if (!kpiId) {
    fail(ctx, 400, 'kpiId 必填（KPI 名称）', { code: 'invalid_input', problems: ['kpiId 缺失或为空'] })
    return
  }
  // 源不可用与节点不存在必须分开：坏档时 404 会误导操作者重建数据（同签署面口径）
  const archRead = readArchitectureDetail()
  if (!archRead.available) {
    fail(ctx, 503, `架构存储不可用，无法读取节点 ${ctx.params.nodeId}：${archRead.problem}`, { code: 'bpa_store_unavailable' })
    return
  }
  const node = archRead.architecture.nodes.find((n) => n.id === ctx.params.nodeId)
  if (!node) {
    fail(ctx, 404, `节点 ${ctx.params.nodeId} 不存在`, { code: 'not_found' })
    return
  }
  // 与准入面板只列 L3 一致：度量草稿只服务 L3 场景主体
  if (node.level !== 3) {
    fail(ctx, 422, `节点 ${node.id} 不是 L3 场景节点，不能转度量草稿`, { code: 'not_scenario', problems: ['只有 L3 场景节点支持度量草稿'] })
    return
  }
  const draft = buildKpiMeasureDraft(node, kpiId)
  if (!draft.ok) {
    const status = draft.code === 'kpi_not_found' ? 404 : draft.code === 'kpi_ambiguous' ? 409 : 422
    const code = draft.code === 'kpi_not_found' || draft.code === 'kpi_ambiguous' ? draft.code : 'invalid_measure_target'
    fail(ctx, status, draft.problem, { code, problems: [draft.problem] })
    return
  }
  ok(ctx, { measure: draft.measure })
})

export default router
