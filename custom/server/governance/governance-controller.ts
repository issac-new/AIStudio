/**
 * 治理中心 REST（/api/governance/*）——补功能主清单（2026-09-28 审计文档 §六）。
 *
 * GET  /api/governance/overview        六闸卡 + 治理工件清单（git 真仓实查）
 * GET  /api/governance/doc?kind=<k>    单件工件 markdown 全文（含 commit 锚点）
 *
 * 数据源（全部真实，不臆造）：
 *   - 治理工件：研发仓 git（GOVERNANCE_REPO，默认 aipaydev 推演仓）origin/main
 *     上的冻结/概设/排期/测试报告/验收/审计/复盘文档——commit 号与提交时间
 *     经 git log 实查，markdown 经 git show 实取。
 *   - G3 分支证据：origin/feat/DEV-* 引用实查（git for-each-ref）。
 *   - 评审待裁决：复用 review/review-store（listReviews verdict 未落者）。
 *
 * 仓根由 GOVERNANCE_REPO 注入；不传时回落 aipaydev 推演仓默认路径（本地
 * 演示形态）。仓不存在/文档缺失如实返回 exists:false，不编造内容。
 *
 * 挂载：patch 490 在 bootstrap/routes.ts（与 477/482/488 同款两行）。
 */
import Router from '@koa/router'
import type { Context } from 'koa'
import { execFile } from 'child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, renameSync } from 'fs'
import { mkdir, readFile, writeFile, rename } from 'fs/promises'
import { join, resolve, dirname } from 'path'
import { listReviews } from '../review/review-store'
import { registerDomainAudit } from './domain-audit'
import { registerLifecycleRoutes } from './lifecycle/controller'
import { registerRunSurfaceRoutes } from './run-surface'
import { queryApprovalLog } from '../approval-inbox/approval-log'
import { requireAuthenticatedActor, type AuthenticatedActor } from '../approval-inbox/human-gate'
import { loadCapabilityLedger, loadMetricsDefs, deriveLedgerStats, loadActionContracts, loadStateModel } from './governance-ledger'
import { collectGovernancePosture } from './posture'
import { evaluatePostureAdmission, resolvePosturePolicy } from './posture-admission'
import { emergencyStopAll } from './emergency-stop'
import { queryImpact } from './governance-impact'
import { crossMachineDispatchStats } from './governance-crossdispatch'
import { isRegistryKind, readRegistry, writeRegistry, provisionMatrixAccount, offboardAccount, precheckOffboard, OffboardBlockedError, createAccountInvite, backfillDefaultAvatars, detectAdminRowChange, readOrgCosign, openOrgCosign, resolveOrgCosign, writeOrgBreakGlass } from './registry-admin'
import { collectAssigneeStats, collectSquadStats, deriveUsage, computeSloReport, costSummary, dispatchStats, collectQgateRuns, collectQgateVerdicts } from './governance-analytics'
import { capacityOverview } from './capacity-analytics'
import { auditLog } from './governance-audit'
import { governanceRepoRoot } from './repo-root'
import { orgDiagnosis } from './org-diagnosis'
import { qgateRunRoots } from './governance-analytics'
import { loadDecisionRules } from './decision-rules'
import { listSnapshots, replayDecisions, snapshotStats } from '../decisiongraph/replay'
import { provExport } from './prov-o'
import { causalChain, kgStatus, listDecisions } from '../decisiongraph/semantica-client'
import { recordGateRunDecision } from '../decisiongraph/decision-recorder'
import {
  boardGraphSummary, listConflictInbox, resolveConflictInbox, syncAllBoardGraphs, syncBoardGraph,
} from '../knowledge/board-graph'
import { readDispatchLedger } from './dispatch-ledger'
import { collectBoardStatus } from './board-status'
import { underWebUi } from '../lib/paths'
import { bodyOf, fail, ok } from '../lib/http'

const router = new Router({ prefix: '/api/governance' })

/** gate 同步 seen 标记（~/.hermes-web-ui/overlay/gate-sync-marker.json；GOVERNANCE_GATE_SYNC_MARKER 覆盖）。 */
function gateSyncMarkerPath(): string {
  const env = process.env.GOVERNANCE_GATE_SYNC_MARKER?.trim()
  if (env) return resolve(env)
  return underWebUi('overlay', 'gate-sync-marker.json')
}

function readGateSyncMarker(): Set<string> {
  try {
    return new Set(JSON.parse(readFileSync(gateSyncMarkerPath(), 'utf8')) as string[])
  } catch { return new Set() }
}

function writeGateSyncMarker(seen: Set<string>): void {
  try {
    const file = gateSyncMarkerPath()
    mkdirSync(resolve(file, '..'), { recursive: true })
  atomicWriteJson(file, [...seen], { indent: 1 })
  } catch { /* marker 写失败=下次重复摄取，图谱冗余节点可接受（fail-soft） */ }
}

/** P6-P8 管理维护角色闸（fleet.ts:54 同判据）：启用鉴权的部署仅 super_admin 可写
 * 注册表/matrix 账号面；未启用鉴权（单用户部署）放行。返回 true=已写 403，调用侧直接 return。 */
function superAdminDenied(ctx: Context): boolean {
  const user = (ctx.state as { user?: { role?: string } | undefined } | undefined)?.user
  if (!user || user.role === 'super_admin') return false
  fail(ctx, 403, '管理维护端点仅 super_admin 可操作')
  return true
}

/** 决策写统一人责边界；请求体 actor/approver 不作为身份来源。 */
function decisionActor(ctx: Context): AuthenticatedActor | null {
  try {
    return requireAuthenticatedActor(ctx)
  } catch (error) {
    const e = error as Error & { status?: number; code?: string }
    fail(ctx, e.status ?? 401, e.message, { code: e.code ?? 'authenticated_actor_required' })
    return null
  }
}

/** 治理工件登记表：kind → 仓内路径 + 界面标题 + 所属闸。单一事实源（client 只消费）。
 * candidates（run23 复盘新增）：按轮命名工件的回落路径族——注册表默认 path 是
 * 「default-*」占位命名，而真实产出按轮落 `docs/retro/<date>-<runtag>-*.md` 等
 * 形态（与 mx-report-gen 的 _cands 同族口径）。docMeta 逐候选解析，先命中先用。 */
export const GOVERNANCE_DOCS: ReadonlyArray<{ kind: string; path: string; title: string; gate: string; group: string; ref?: string; candidates?: readonly string[] }> = [
  // 六闸工件（治理门禁对象）
  { kind: 'freeze', path: 'docs/requirements/RFD-001.freeze.md', title: 'G1 需求冻结', gate: 'G1', group: 'gate' },
  { kind: 'design', path: 'docs/design/RFD-001-architecture-design.md', title: '概要设计（G2 评审对象）', gate: 'G2', group: 'gate' },
  { kind: 'schedule', path: 'docs/plan/RFD-001-schedule.md', title: '开发/测试排期', gate: 'G2', group: 'gate' },
  { kind: 'test', path: 'docs/test/RFD-001-test-report.md', title: 'G4 测试报告', gate: 'G4', group: 'gate' },
  { kind: 'release', path: 'RELEASE.md', title: 'G5 发布说明', gate: 'G5', group: 'gate',
    candidates: ['RELEASE.md', 'docs/release/RFD-001-release-notes.md'] },
  { kind: 'uat', path: 'docs/acceptance/RFD-001-acceptance.md', title: 'UAT 业务验收', gate: 'G5', group: 'gate' },
  { kind: 'audit', path: 'docs/retro/default-audit-opinion.md', title: '合规审计意见书', gate: 'G6', group: 'gate',
    candidates: ['docs/retro/default-audit-opinion.md', 'docs/retro/20261028-v8-run23-audit-opinion.md'] },
  { kind: 'retro', path: 'docs/retro/default-RFD-001-retrospective.md', title: 'G6 复盘报告', gate: 'G6', group: 'gate',
    candidates: ['docs/retro/default-RFD-001-retrospective.md', 'docs/retro/20261028-v8-run23-RFD-001-retrospective.md'] },
  // 管理档案（编制/应用/组织——推演报告步骤 1/5/6 的产品承载）
  { kind: 'roster', path: 'docs/admin/roster.md', title: '账号清单（15 人编制）', gate: '', group: 'admin' },
  { kind: 'app-registry', path: 'docs/admin/app-registry.md', title: '应用资产登记表', gate: '', group: 'admin' },
  { kind: 'org', path: 'docs/admin/org.md', title: '组织与权限矩阵', gate: '', group: 'admin' },
  // 方案2 M2：agent 能力声明（四维）注册表——派发边界否定式合成的数据面
  { kind: 'agent-capabilities', path: 'docs/admin/agent-capabilities.md', title: 'Agent 能力声明（四维）', gate: '', group: 'admin' },
  // 分析档案（系统分析产物——步骤 11/13 的产品承载）
  { kind: 'tasklist', path: 'docs/analysis/RFD-001-tasklist.md', title: 'SMART 任务清单（T-101~108）', gate: '', group: 'analysis' },
  { kind: 'an-paycore', path: 'docs/analysis/AN-PAYCORE-analysis.md', title: '系分 · AN-PAYCORE 支付核心', gate: '', group: 'analysis' },
  { kind: 'an-chwx', path: 'docs/analysis/AN-CHWX-analysis.md', title: '系分 · AN-CHWX 微信渠道', gate: '', group: 'analysis' },
  { kind: 'an-chali', path: 'docs/analysis/AN-CHALI-analysis.md', title: '系分 · AN-CHALI 支付宝渠道', gate: '', group: 'analysis' },
  { kind: 'an-mp', path: 'docs/analysis/AN-MP-analysis.md', title: '系分 · AN-MP 收银台前端', gate: '', group: 'analysis' },
  // 测试证据（G3 分支内工件——ref 指向开发分支）
  { kind: 'testlog-paycore', path: 'docs/evidence/DEV-PAYCORE-testlog.txt', title: 'G3 证据 · DEV-PAYCORE（vitest 52/52）', gate: 'G3', group: 'evidence', ref: 'origin/feat/DEV-PAYCORE' },
  { kind: 'testlog-chwx', path: 'docs/evidence/DEV-CHWX-testlog.txt', title: 'G3 证据 · DEV-CHWX（vitest 25/25）', gate: 'G3', group: 'evidence', ref: 'origin/feat/DEV-CHWX' },
  { kind: 'testlog-chali', path: 'docs/evidence/DEV-CHALI-testlog.txt', title: 'G3 证据 · DEV-CHALI（vitest 54/54）', gate: 'G3', group: 'evidence', ref: 'origin/feat/DEV-CHALI' },
  { kind: 'testlog-mp', path: 'docs/evidence/DEV-MP-testlog.txt', title: 'G3 证据 · DEV-MP（17 例+220 检查）', gate: 'G3', group: 'evidence', ref: 'origin/feat/DEV-MP' },
]

export function repoRoot(): string {
  return governanceRepoRoot()
}

/** git 全异步（execFile + timeout）：koa handler 内禁同步子进程——execFileSync
 * 一旦在对象库锁上等待会阻塞整个 server 事件循环（2026-09-28 实锤：profiles
 * 等全部 API 跟着超时、前端挂载卡死空屏）。 */
function git(args: string[]): Promise<string> {
  return new Promise((resolveP, rejectP) => {
    execFile('git', ['-C', repoRoot(), ...args], {
      encoding: 'utf8',
      timeout: 8000,
      maxBuffer: 8 * 1024 * 1024,
    }, (err, stdout) => { if (err) rejectP(err); else resolveP(stdout) })
  })
}

function repoReady(): boolean {
  const root = repoRoot()
  return existsSync(resolve(root, '.git'))
}

/** 单件工件元数据：commit/时间一次合并取（缺失如实 exists:false；行数由 /doc 惰性算，
 *  overview 不为行数拉全文——20 件工件 × 全文 show 会把聚合拖到秒级）。
 *  无 ref 工件取 HEAD 与 origin/main 双查询的较新者（编辑链本地提交后 HEAD 领先，
 *  未编辑时与远端真值一致；ISO 时间字典序可比）。 */
async function docMeta(entry: typeof GOVERNANCE_DOCS[number]) {
  const empty = { ...entry, exists: false, commit: null as string | null, committedAt: null as string | null, lines: 0 }
  if (!repoReady()) return empty
  // candidates 回落（run23 复盘）：default path 未命中时逐候选解析，首个命中者
  // 作为该工件的实际 path 返回（client 读 meta.path 打开全文——GET /doc 同用）。
  const paths = entry.candidates ?? [entry.path]
  for (const p of paths) {
    try {
      const refs = entry.ref ? [entry.ref] : ['HEAD', 'origin/main']
      let best = ''
      for (const ref of refs) {
        // 单 ref 失败隔离（2026-11-10 走查定谳）：治理仓默认分支为 master 时
        // origin/main 引用缺席，git log 以 fatal bad revision reject——不隔离会把
        // 已命中的 HEAD 结果一并炸掉，工件被误判 exists:false（PUT 刚提交完
        // 读回却"不在仓"的读写矛盾）。缺席的 ref 记空串继续，取较新者语义不变。
        const out = (await git(['log', '-1', '--format=%h %cI', ref, '--', p]).catch(() => '')).trim()
        if (out && (!best || out.split(' ').slice(1).join(' ') > best.split(' ').slice(1).join(' '))) best = out
      }
      if (best) {
        const [commit, ...rest] = best.split(' ')
        return { ...entry, path: p, exists: true, commit, committedAt: rest.join(' '), lines: 0 }
      }
    } catch { /* 候选缺失试下一个 */ }
  }
  return empty
}

/** G3 编码门禁分支证据：origin/feat/DEV-* 引用实查。 */
async function devBranches(): Promise<Array<{ ref: string; commit: string; updatedAt: string }>> {
  if (!repoReady()) return []
  try {
    const out = await git(['for-each-ref', '--format=%(refname:short) %(objectname:short) %(committerdate:iso8601)', 'refs/remotes/origin/feat/DEV-*'])
    return out.trim().split('\n').filter(Boolean).map((line) => {
      const [ref, commit, ...rest] = line.split(' ')
      return { ref, commit, updatedAt: rest.join(' ') }
    })
  } catch {
    return []
  }
}

router.get('/overview', async (ctx) => {
  const docs = await Promise.all(GOVERNANCE_DOCS.map(docMeta))
  let pendingReviews = 0
  try {
    pendingReviews = listReviews().filter((r) => !r.verdict).length
  } catch { /* 评审域不可用时如实为 0 */ }
  ctx.body = {
    ok: true,
    repo: repoRoot(),
    repoReady: repoReady(),
    docs,
    devBranches: await devBranches(),
    pendingReviews,
  }
})

router.get('/doc', async (ctx) => {
  const kind = String(ctx.query.kind ?? '')
  const entry = GOVERNANCE_DOCS.find((d) => d.kind === kind)
  if (!entry) {
    fail(ctx, 404, `unknown kind: ${kind}`)
    return
  }
  const meta = await docMeta(entry)
  if (!meta.exists) {
    fail(ctx, 404, `doc not in repo: ${entry.path}`)
    return
  }
  // 无 ref 工件优先读工作树（编辑链本地提交后工作树领先 origin/main；与 registry
  // 读路径同语义）；ref 工件恒读对象库引用（分支证据件真值快照，只读）
  let markdown: string
  const abs = resolve(repoRoot(), entry.path)
  if (!entry.ref && existsSync(abs)) {
    markdown = await readFile(abs, 'utf-8')
  } else {
    const primaryRef = entry.ref || 'origin/main'
    try {
      markdown = await git(['show', `${primaryRef}:${entry.path}`])
    } catch (e) {
      if (entry.ref) throw e
      // origin/main 缺席（master 默认分支仓/本地克隆）时回退 HEAD——docMeta 已
      // 判定工件在库（HEAD 命中），读取不得再因远程引用缺席而 500。
      markdown = await git(['show', `HEAD:${entry.path}`])
    }
  }
  ctx.body = {
    ok: true,
    kind: entry.kind,
    title: entry.title,
    gate: entry.gate,
    commit: meta.commit,
    committedAt: meta.committedAt,
    editable: !entry.ref,
    markdown,
  }
})

/** 通用工件编辑链（R13，吸收二期 #9）：写工作树 → git add → 本地提交。
 *  仅无 ref 工件可编辑（ref=分支证据件是 G3 分支产物的真值快照，编辑会破坏证据
 *  语义）；与 registry 写端点同闸同模式（本地可回溯，push 纪律归治理流程）。 */
router.put('/doc', async (ctx) => {
  if (superAdminDenied(ctx)) return
  const { kind, markdown, message, actor } = ctx.request.body as { kind?: string; markdown?: string; message?: string; actor?: string }
  const entry = GOVERNANCE_DOCS.find((d) => d.kind === kind)
  if (!entry) {
    fail(ctx, 404, `unknown kind: ${kind}`)
    return
  }
  if (entry.ref) {
    fail(ctx, 409, '分支证据件只读（ref 工件不可编辑）')
    return
  }
  if (typeof markdown !== 'string' || !markdown.trim()) {
    fail(ctx, 400, 'markdown 必填')
    return
  }
  if (!repoReady()) {
    fail(ctx, 503, 'repo 不可用')
    return
  }
  const abs = resolve(repoRoot(), entry.path)
  await mkdir(dirname(abs), { recursive: true })
  // tmp+rename 原子落盘（board-graph/kg-trigger 同纪律）：进程中途死/盘满不产生半写工件
  const tmp = `${abs}.tmp-${process.pid}`
  await writeFile(tmp, markdown, 'utf-8')
  await rename(tmp, abs)
  try {
    await git(['add', entry.path])
    await git(['commit', '--allow-empty', '-m', String(message || `更新 ${entry.title}`), '-m', `actor=${actor || 'studio-ui'} via studio 治理工件编辑`])
  } catch (e) {
    fail(ctx, 502, `文件已原子保存但 git 提交失败：${(e as Error).message}（工作树留有未提交改动，重试保存即可再提交）`)
    return
  }
  const meta = await docMeta(entry)
  ctx.body = { ok: true, kind: entry.kind, commit: meta.commit, committedAt: meta.committedAt }
})

/** 工件全文读取（domain-audit 检查器复用；缺失返回 null）。 */
async function docText(path: string, ref = 'origin/main'): Promise<string | null> {
  if (!repoReady()) return null
  try {
    return await git(['show', `${ref}:${path}`])
  } catch {
    return null
  }
}

registerDomainAudit({
  repoRoot,
  git,
  repoReady,
  docText,
  approvalHistoryCount: () => { try { return queryApprovalLog(500).length } catch { return 0 } },
  router,
})

// 生命周期判定（融合批一）：判词/G1/UAT 判读/熔断——治理实现单源的 REST 面。
registerLifecycleRoutes(router)

// run 级治理面（融合批三）：指标/工作台账/审计检查——数字与判定单源，导演侧只渲染。
registerRunSurfaceRoutes(router, { repoReady, docText })

// ---- 4A 治理层只读投影（spec 2026-09-29 §3.4；单一事实源 runtime/governance/*.yaml）----

// 治理姿态对账面（AGT 吸收轮 A，2026-10-21）：每 profile 实际生效值（审批模式/
// 执法闸/已加载规则数）vs 期望值——「策略没生效时仪表盘照样显示 governed」的
// 假信号问题在产品面常驻可见。全部只读。
router.get('/posture', async (ctx) => {
  try {
    ctx.body = { ok: true, ...collectGovernancePosture() }
  } catch (e) {
    fail(ctx, 500, e instanceof Error ? e.message : String(e))
  }
})

// 姿态准入（四性四格收敛批 C2，2026-11-03）：同一份姿态读数按策略判「准/不准进
// 交付门」。report 档零行为变化（恒 admits:true）；require-for-gate / strict 由
// HERMES_POSTURE_POLICY 显式开启。判定结果是领域结论不是传输错误，故一律 200 +
// admits 字段，供调用方分支；采集失败才 500。
router.get('/posture-admission', async (ctx) => {
  try {
    const posture = collectGovernancePosture()
    const admission = evaluatePostureAdmission(posture, resolvePosturePolicy())
    ok(ctx, { admission, postureDigest: admission.digest })
  } catch (e) {
    fail(ctx, 500, e instanceof Error ? e.message : String(e))
  }
})

// 全局紧急停止（AGT 吸收轮 E，2026-10-21）：跨 profile 合作式中止全部在跑/排队
// 会话 + 停后活性复核。确认闸=body.confirm 必须字面 'STOP-ALL'（防误触）。
router.post('/emergency-stop', async (ctx) => {
  const body = (ctx.request.body ?? {}) as { confirm?: unknown; reason?: unknown; recheckMs?: unknown }
  if (body.confirm !== 'STOP-ALL') {
    fail(ctx, 400, "确认闸：body.confirm 必须字面 'STOP-ALL'（防误触）")
    return
  }
  const recheckMs = Number(body.recheckMs)
  try {
    const report = await emergencyStopAll({
      reason: typeof body.reason === 'string' && body.reason ? body.reason : undefined,
      recheckMs: Number.isFinite(recheckMs) ? recheckMs : undefined,
    })
    ctx.body = { ok: true, report }
  } catch (e) {
    fail(ctx, 500, e instanceof Error ? e.message : String(e))
  }
})

router.get('/ledger', async (ctx) => {
  const res = loadCapabilityLedger()
  if (!res.exists) {
    fail(ctx, 404, 'capability-ledger.yaml 未找到（runtime/governance/）', { extra: { exists: false } })
    return
  }
  ctx.body = {
    ok: true,
    exists: true,
    path: res.path,
    problems: res.problems,
    doc: res.doc,
    stats: res.doc ? deriveLedgerStats(res.doc) : null,
  }
})

router.get('/metrics-defs', async (ctx) => {
  const res = loadMetricsDefs()
  if (!res.exists) {
    fail(ctx, 404, 'metrics.yaml 未找到（runtime/governance/）', { extra: { exists: false } })
    return
  }
  ctx.body = { ok: true, exists: true, path: res.path, problems: res.problems, doc: res.doc }
})

// ---- 4A 治理层运行态投影（第二期 ②③④⑥；只读实取，诚实降级不编造）----

router.get('/usage', async (ctx) => {
  const res = loadCapabilityLedger()
  if (!res.exists || !res.doc) {
    fail(ctx, 404, 'capability-ledger.yaml 未找到')
    return
  }
  const [assigneeStats, squadStats] = [await collectAssigneeStats(), collectSquadStats()]
  const dispatchEntries = readDispatchLedger()
  const report = deriveUsage(res.doc, assigneeStats, squadStats, { dispatchEntries })
  ctx.body = {
    ok: true,
    ...report,
    // 第三期：dispatch.successRate 本地实况（引擎派发台账）+ gate.passRate 实况（qgate runs 扫描）
    dispatchStats: dispatchStats(dispatchEntries),
    gateStats: collectQgateRuns(),
  }
})

router.get('/slo', async (ctx) => {
  const ledgerRes = loadCapabilityLedger()
  if (!ledgerRes.exists || !ledgerRes.doc) {
    fail(ctx, 404, 'capability-ledger.yaml 未找到')
    return
  }
  const metricsRes = loadMetricsDefs()
  const assigneeStats = await collectAssigneeStats()
  const report = computeSloReport(ledgerRes.doc, metricsRes.doc ?? null, assigneeStats)
  ctx.body = { ok: true, budgetMode: process.env.GOVERNANCE_SLO_BUDGET || 'warn', ...report }
})

router.get('/cost-summary', async (ctx) => {
  const days = Math.min(Math.max(Number(ctx.query.days) || 30, 1), 365)
  const ledgerRes = loadCapabilityLedger()
  const summary = await costSummary(days, undefined, ledgerRes.doc)
  ctx.body = { ok: true, ...summary }
})

router.get('/audit-log', async (ctx) => {
  const sources = String(ctx.query.sources ?? '').split(',').map((s) => s.trim()).filter(Boolean)
  const q = String(ctx.query.q ?? '')
  const limit = Number(ctx.query.limit) || 200
  const result = await auditLog({ sources, q, limit })
  ctx.body = result
})

router.get('/contracts', async (ctx) => {
  const res = loadActionContracts()
  if (!res.exists) {
    fail(ctx, 404, 'action-contracts.yaml 未找到（runtime/governance/）', { extra: { exists: false } })
    return
  }
  ctx.body = { ok: true, exists: true, path: res.path, problems: res.problems, doc: res.doc }
})

// ---- 4A 治理层第五期：状态-事件本体投影 + 反向影响查询 ----

router.get('/state-model', async (ctx) => {
  const res = loadStateModel()
  if (!res.exists) {
    fail(ctx, 404, 'state-model.yaml 未找到（runtime/governance/）', { extra: { exists: false } })
    return
  }
  ctx.body = { ok: true, exists: true, path: res.path, problems: res.problems, doc: res.doc }
})

router.get('/impact', async (ctx) => {
  const target = String(ctx.query.target ?? '').trim()
  if (!target) {
    fail(ctx, 400, 'target 必填（形如 unit.<id> / contract.<id> / metric.<id> / verdicts / sloTargets / state-model）')
    return
  }
  ctx.body = { ok: true, ...queryImpact(target) }
})

// ---- 第七期（甲1，2026-09-30 调研落地）：五流断点诊断 ----
router.get('/org-diagnosis', async (ctx) => {
  ctx.body = { ok: true, ...(await orgDiagnosis()) }
})

// ---- 决策图谱（乙4/乙5 投影面，2026-09-30 调研落地；prefix 复用本路由器=零新挂载点） ----
router.get('/decision-graph/status', async (ctx) => {
  ctx.body = { ok: true, ...(await kgStatus()) }
})

router.get('/decision-graph/decisions', async (ctx) => {
  const limit = Math.max(1, Math.min(Number(ctx.query.limit) || 50, 200))
  ctx.body = { ok: true, ...(await listDecisions(limit)) }
})

router.get('/decision-graph/chain', async (ctx) => {
  const id = String(ctx.query.id ?? '').trim()
  if (!id) {
    fail(ctx, 400, 'id 必填（decision uuid）')
    return
  }
  ctx.body = { ok: true, chain: await causalChain(id) }
})

/** qgate 逐门最新判定（吸收轮，只读）：客户端 qgate-bridge 据此把机器判定上报为
 *  delivery.gate 事件；治理健康页机器执法实况同源。缺数据如实空数组，不编造。 */
router.get('/qgate-verdicts', async (ctx) => {
  ctx.body = { ok: true, verdicts: collectQgateVerdicts() }
})

/** qgate 门禁判定摄取（乙4·gate 面）：新 run 落 KG，seen 标记防重（marker 文件）。 */
router.post('/decision-graph/sync-gates', async (ctx) => {
  if (superAdminDenied(ctx)) return  // 写面（KG 摄取+marker 落盘）与 registry/matrix 写端点同闸
  const seen = readGateSyncMarker()
  let ingested = 0
  let failed = 0
  for (const root of qgateRunRoots()) {
    let files: string[] = []
    try { files = readdirSync(root).filter((f) => /^run-.*\.json$/.test(f)) } catch { continue }
    for (const f of files) {
      const key = `${root}/${f}`
      if (seen.has(key)) continue
      try {
        const j = JSON.parse(readFileSync(join(root, f), 'utf8')) as { verdict?: string; gateId?: string; gate?: string }
        // 成功才记 marker：落账失败（bridge 缺席/超时）不写键，下轮同步自动重试——
        // 先记后写会把失败的 run 永久标成已摄取（丢单，对照 board-graph 同步的同款约定）
        const ok = await recordGateRunDecision({
          runId: f.replace(/\.json$/, ''), verdict: String(j.verdict ?? 'unknown').toLowerCase(),
          gateId: j.gateId, gateName: j.gate,
        })
        if (ok) { seen.add(key); ingested += 1 } else { failed += 1 }
      } catch { /* 坏文件跳过 */ }
    }
  }
  writeGateSyncMarker(seen)
  ctx.body = { ok: true, ingested, failed, totalSeen: seen.size }
})

// ---- 双时态回放 + PROV-O 导出（丁9/丁10，2026-09-30 调研落地） ----
router.get('/decision-graph/replay', async (ctx) => {
  const at = Number(ctx.query.at)
  if (!Number.isFinite(at) || at <= 0) {
    fail(ctx, 400, 'at 必填（unix 毫秒）')
    return
  }
  ctx.body = { ok: true, ...(await replayDecisions(at)) }
})

router.get('/decision-graph/snapshots', async (ctx) => {
  ctx.body = { ok: true, stats: snapshotStats(), snapshots: listSnapshots().slice(-20).reverse() }
})

router.get('/audit-log/prov-o', async (ctx) => {
  const limit = Math.max(1, Math.min(Number(ctx.query.limit) || 200, 500))
  ctx.body = await provExport({ limit })
})

// ---- 板级共享知识图谱（丙7/丙8，2026-09-30 调研落地） ----
router.post('/knowledge-graph/sync', async (ctx) => {
  if (superAdminDenied(ctx)) return  // 写面（KG 摄取/冲突重写）与 registry/matrix 写端点同闸
  const board = typeof ctx.query.board === 'string' && ctx.query.board ? ctx.query.board : null
  const results = board ? [await syncBoardGraph(board)] : await syncAllBoardGraphs()
  ctx.body = { ok: true, results }
})

router.get('/knowledge-graph/summary', async (ctx) => {
  const board = typeof ctx.query.board === 'string' && ctx.query.board ? ctx.query.board : 'main'
  ctx.body = { ok: true, ...(await boardGraphSummary(board)) }
})

router.get('/knowledge-graph/conflicts', async (ctx) => {
  ctx.body = { ok: true, inbox: listConflictInbox() }
})

router.post('/knowledge-graph/conflicts/resolve', async (ctx) => {
  if (superAdminDenied(ctx)) return  // 裁决含 force 重写实体，写面与 registry/matrix 写端点同闸
  const body = (ctx.request.body ?? {}) as Record<string, unknown>
  const { inboxId, action } = body as { inboxId?: unknown; action?: unknown }
  if (typeof inboxId !== 'string' || !inboxId || (action !== 'keep-existing' && action !== 'take-incoming')) {
    fail(ctx, 400, 'inboxId 必填；action 须为 keep-existing|take-incoming')
    return
  }
  const hit = resolveConflictInbox(inboxId, action)
  if (!hit) {
    fail(ctx, 404, '收件箱条目不存在')
    return
  }
  ctx.body = { ok: true, entry: hit }
})

// ---- 决策规则注册表（乙6 投影） ----
router.get('/decision-rules', async (ctx) => {
  const res = loadDecisionRules()
  if (!res.exists) {
    fail(ctx, 404, 'decision-rules.yaml 未找到（runtime/governance/）', { extra: { exists: false } })
    return
  }
  ctx.body = { ok: true, exists: true, doc: res.doc, problems: res.problems }
})

// ---- 第六期：跨机派发账本聚合（服务端权威面；客户端 dispatch-kv 为同口径本机视图）----
router.get('/dispatch-stats', async (ctx) => {
  ctx.body = { ok: true, ...crossMachineDispatchStats() }
})

// ---- 容量分析（2026-10-10 麦肯锡概念三轮「容量而非人数」）：按执行者聚合人日视图 ----
router.get('/capacity/overview', async (ctx) => {
  const rawDays = parseInt(String(ctx.query.days ?? ''), 10)
  const days = Number.isFinite(rawDays) && rawDays >= 1 && rawDays <= 365 ? rawDays : 30
  ctx.body = { ok: true, ...(await capacityOverview(days)) }
})

// ---- P6-P8 管理维护端点（补遗④；写操作以 body.adminToken 向 synapse 管理端鉴权）----

router.get('/registry/:kind', async (ctx) => {
  if (!isRegistryKind(ctx.params.kind)) { ctx.status = 404; ctx.body = { error: 'unknown registry' }; return }
  ctx.body = await readRegistry(ctx.params.kind)
})

router.put('/registry/:kind', async (ctx) => {
  if (superAdminDenied(ctx)) return
  if (!isRegistryKind(ctx.params.kind)) { ctx.status = 404; ctx.body = { error: 'unknown registry' }; return }
  const b = ctx.request.body as { markdown?: string; message?: string; actor?: string; breakGlass?: boolean; breakGlassReason?: string }
  if (typeof b.markdown !== 'string' || !b.markdown.trim()) { ctx.status = 400; ctx.body = { error: 'markdown 必填' }; return }
  // 治理者守卫（2026-10-22 缺口补）：org 编制表 admin 行（账号=admin/角色含
  // 「治理裁决」）增删改默认 409 拦截——双人会签落盘，或 breakGlass+理由紧急
  // 落盘（强制审计留痕）。此前无 admin 行（空表建编）豁免直写。
  if (ctx.params.kind === 'org') {
    let before = ''
    try { ({ markdown: before } = await readRegistry('org')) } catch { /* org.md 不存在=初始建编 */ }
    const det = detectAdminRowChange(before, b.markdown)
    if (det.changed) {
      if (b.breakGlass) {
        if (!b.breakGlassReason?.trim()) { ctx.status = 400; ctx.body = { error: '紧急通道必须填理由（事后强制审计留痕）' }; return }
        const actor = decisionActor(ctx)
        if (!actor) return
        const r = await writeOrgBreakGlass({
          markdown: b.markdown, message: b.message || '更新 org',
          actor: actor.username, reason: b.breakGlassReason.trim(),
        })
        ctx.body = { ...r, breakGlass: true }
        return
      }
      // detail 以数组形态单独保留：org-cosign-guard.test.ts 与 ia2 OrgEditor 的明细渲染
      // 都读该键，error 只承载合并后的一句话文案。
      fail(ctx, 409, `编制 admin 行变更需双人会签或紧急通道。${det.detail.join('；')}`, {
        code: 'org_needs_cosign',
        extra: { needsCoSign: true, detail: det.detail },
      })
      return
    }
  }
  ctx.body = await writeRegistry(ctx.params.kind, b.markdown, b.message || `更新 ${ctx.params.kind}`, b.actor || 'studio-ui')
})

// ---- org admin 行会签流（发起→资格异人批准落盘/驳回；台账 docs/admin/org-cosign.md）----
router.get('/registry/org/cosign', async (ctx) => {
  ctx.body = { pending: await readOrgCosign() }
})

router.post('/registry/org/cosign', async (ctx) => {
  if (superAdminDenied(ctx)) return
  const actor = decisionActor(ctx)
  if (!actor) return
  const b = ctx.request.body as { markdown?: string; message?: string; actor?: string }
  if (typeof b.markdown !== 'string' || !b.markdown.trim()) { ctx.status = 400; ctx.body = { error: 'markdown 必填' }; return }
  let before = ''
  try { ({ markdown: before } = await readRegistry('org')) } catch { /* 初始建编场景 */ }
  const det = detectAdminRowChange(before, b.markdown)
  if (!det.changed) { ctx.status = 400; ctx.body = { error: '本次变更未触及 admin 行——普通保存即可，无需会签' }; return }
  try {
    ctx.body = await openOrgCosign({ initiator: actor.username, message: b.message || 'org 变更', detail: det.detail, markdown: b.markdown })
  } catch (e) {
    ctx.status = 409; ctx.body = { error: String(e instanceof Error ? e.message : e) }
  }
})

// 会签决议共用 handler（approve/reject 两个显式路由——@koa/router 新版不支持
// 参数内联正则 :action(approve|reject)）。
async function resolveCosignHandler(ctx: any, action: 'approve' | 'reject') {
  // 决议允许任何登录用户进入资格检查；registry-admin 负责治理岗与异人约束。
  const actor = decisionActor(ctx)
  if (!actor) return
  const b = ctx.request.body as { approver?: string; reason?: string }
  try {
    ctx.body = await resolveOrgCosign({ action, approver: actor.username, reason: b.reason })
  } catch (e) {
    const msg = String(e instanceof Error ? e.message : e)
    ctx.status = /无待会签/.test(msg) ? 404 : /资格|自签|理由|不再触及/.test(msg) ? 403 : 500
    ctx.body = { error: msg }
  }
}
router.post('/registry/org/cosign/approve', (ctx) => resolveCosignHandler(ctx, 'approve'))
router.post('/registry/org/cosign/reject', (ctx) => resolveCosignHandler(ctx, 'reject'))

router.post('/matrix-users', async (ctx) => {
  if (superAdminDenied(ctx)) return
  const b = ctx.request.body as Record<string, string>
  for (const k of ['localName', 'role', 'password', 'adminToken', 'homeserverUrl']) {
    if (!b[k]) { ctx.status = 400; ctx.body = { error: `缺 ${k}` }; return }
  }
  try { ctx.body = await provisionMatrixAccount({
    localName: b.localName, role: b.role, password: b.password,
    adminToken: b.adminToken, homeserverUrl: b.homeserverUrl,
    withAgent: b.withAgent !== 'false', displayName: b.displayName,
  }) } catch (e) { ctx.status = 502; ctx.body = { error: String(e instanceof Error ? e.message : e) } }
})

// D20 账号邀请：与 matrix-users 同闸同凭据（superAdmin JWT + body.adminToken
// 双闸），口令由服务端生成一次性初始口令（不落盘，只回一次），invites 台账
// 登记审计行。被邀人首登走登录页 Matrix 页签，改密走设置页。
router.post('/invites', async (ctx) => {
  if (superAdminDenied(ctx)) return
  const b = ctx.request.body as Record<string, string | number>
  for (const k of ['localName', 'role', 'adminToken', 'homeserverUrl']) {
    if (!b[k]) { ctx.status = 400; ctx.body = { error: `缺 ${k}` }; return }
  }
  try { ctx.body = await createAccountInvite({
    localName: String(b.localName), role: String(b.role),
    adminToken: String(b.adminToken), homeserverUrl: String(b.homeserverUrl),
    withAgent: b.withAgent !== 'false',
    expiresInHours: Number(b.expiresInHours) > 0 ? Number(b.expiresInHours) : 24,
    actor: b.actor ? String(b.actor) : undefined,
  }) } catch (e) { ctx.status = 502; ctx.body = { error: String(e instanceof Error ? e.message : e) } }
})

// 默认头像存量补发（2026-10-19 群聊身份标识轮，spec D-7）：与 matrix-users
// 同闸同凭据（superAdmin JWT + body.adminToken 双闸）。默认只补头像为空的账号；
// 显式 userIds 则只处理指定账号（覆盖语义）。AI/人类按 -agent 命名约定分流。
router.post('/matrix-avatars/backfill', async (ctx) => {
  if (superAdminDenied(ctx)) return
  const b = ctx.request.body as { adminToken?: string; homeserverUrl?: string; userIds?: unknown }
  if (!b.adminToken || !b.homeserverUrl) { ctx.status = 400; ctx.body = { error: '缺 adminToken/homeserverUrl' }; return }
  try { ctx.body = await backfillDefaultAvatars({
    adminToken: String(b.adminToken), homeserverUrl: String(b.homeserverUrl),
    userIds: Array.isArray(b.userIds) ? b.userIds.map(String) : undefined,
  }) } catch (e) { ctx.status = 502; ctx.body = { error: String(e instanceof Error ? e.message : e) } }
})


// 离职前置检查（Task 7，只读）：与离职接口同闸同入参校验——校验管理员令牌、
// 列出阻止离职的在岗执行单元、预览自然人联动；不写任何文件。
router.post('/matrix-offboard/precheck', async (ctx) => {
  if (superAdminDenied(ctx)) return
  const b = ctx.request.body as Record<string, string | string[]>
  for (const k of ['localName', 'handoverTo', 'adminToken', 'homeserverUrl']) {
    if (!b[k]) { ctx.status = 400; ctx.body = { error: `缺 ${k}` }; return }
  }
  try {
    const r = await precheckOffboard({
      localName: String(b.localName), handoverTo: String(b.handoverTo),
      taskIds: Array.isArray(b.taskIds) ? (b.taskIds as string[]) : [],
      reason: String(b.reason || ''), adminToken: String(b.adminToken), homeserverUrl: String(b.homeserverUrl),
    })
    ctx.body = { ok: true, blockedUnits: r.blockedUnits, person: r.person }
  } catch (e) { ctx.status = 502; ctx.body = { error: String(e instanceof Error ? e.message : e) } }
})

router.post('/matrix-offboard', async (ctx) => {
  if (superAdminDenied(ctx)) return
  // 离职副作用（写工单并 git commit、停 Matrix 双账号、联动停用自然人、审计留痕）只允许
  // 登录身份触发：未登录时 decisionActor 已写 401，必须当场 return——不得带着空 actor
  // 继续执行后用 ctx.body 覆盖 401 响应体（2026-11-25 批一审查 Critical 修复）。
  const actor = decisionActor(ctx)
  if (!actor) return
  const b = ctx.request.body as Record<string, string | string[]>
  for (const k of ['localName', 'handoverTo', 'adminToken', 'homeserverUrl']) {
    if (!b[k]) { ctx.status = 400; ctx.body = { error: `缺 ${k}` }; return }
  }
  try { ctx.body = await offboardAccount({
    localName: String(b.localName), handoverTo: String(b.handoverTo),
    taskIds: Array.isArray(b.taskIds) ? (b.taskIds as string[]) : [],
    reason: String(b.reason || ''), adminToken: String(b.adminToken), homeserverUrl: String(b.homeserverUrl),
    handoverProfile: b.handoverProfile ? String(b.handoverProfile) : undefined,
    actor: actor.username,
  }) } catch (e) {
    // 仍有在岗执行单元：409 + 机读错误码与名单（Task 7；界面据此引导先退役）
    if (e instanceof OffboardBlockedError) {
      fail(ctx, 409, e.message, { code: e.code, extra: { blockedUnits: e.blockedUnits } })
      return
    }
    fail(ctx, 502, String(e instanceof Error ? e.message : e))
  }
})


// ── P10 agent 身份与委托链台账（2026-10-04 九源轮）──
// 台账层：登记/委托/撤销/链查询/事件流；不接线鉴权（网关/JWT 面不动）。
// 工具白名单与收到的委托范围经执法门生效，且只对绑定了运行档案的身份生效
// （runtimeBindings.profiles，2026-12-28，规格 2026-12-27-l063-pending-absorb-landing）。
import {
  listIdentities, registerIdentity, updateIdentity, addCredential, revokeCredential,
  delegate, revokeDelegation, activeDelegationChain, listEvents,
  getCardView, transitionIdentity, updateResponsibilityCard, signResponsibilityCard,
  listRosterGaps,
  type AuditRequirement, type CapabilityBoundary, type RuntimeBindings,
} from '../agentidentity/agent-identity'
import { appendJudgment, listJudgments, type JudgmentKind } from '../agentidentity/judgments'
import { activatePerson, deactivatePerson, listPeople, upsertPerson } from '../agentidentity/people'
import type { ResponsibilityCard } from '../agentidentity/responsibility'
import type { TransitionInput } from '../agentidentity/lifecycle'
// 协作等级 5 的条件式裁决（用户 2026-11-05：AL5 须有判定通过的自治刻度配置）：
// 由本层读出上下文传入域层，agentidentity 不反向依赖 autonomygov（那会成环）
import { al5Configured } from '../agentidentity/roster-gaps'

function govActorOf(ctx: { state?: { user?: { username?: string } } }): string {
  return ctx.state?.user?.username ?? 'anonymous'
}

/** 请求体键存在且为对象时才透传（否则不传该键，保持存量注册结果不变）。 */
function objectField<V>(body: Record<string, unknown>, key: string): V | undefined {
  const v = body[key]
  return v !== undefined && typeof v === 'object' && v !== null && !Array.isArray(v) ? v as V : undefined
}

/**
 * 对象键形态显式校验（审查挂账5/6）：键存在但不是普通对象（null/数组/标量）
 * 时返回键名清单，由端点回 400 点名——此前 objectField 对这类形态静默返回
 * undefined，等价于「没传该字段」，调用方得不到任何提示。键不存在不算形态错。
 */
function invalidObjectFields(body: Record<string, unknown>, keys: string[]): string[] {
  const bad: string[] = []
  for (const key of keys) {
    const v = body[key]
    if (v !== undefined && (typeof v !== 'object' || v === null || Array.isArray(v))) bad.push(key)
  }
  return bad
}

router.get('/agent-identity', async (ctx) => {
  // gaps 与 identities 同包下发：户口判据只在服务端 rosterGaps 定义一份，界面按 id 对行显示
  ctx.body = { ok: true, identities: listIdentities(), events: listEvents(50), gaps: listRosterGaps().rows }
})

router.post('/agent-identity/register', async (ctx) => {
  if (superAdminDenied(ctx)) return  // 写面与 registry/matrix 写端点同闸（24h 审查补）
  const b = (ctx.request.body ?? {}) as Record<string, unknown>
  // 户口三要素形态显式校验（审查挂账5/6）：键存在但非普通对象即 400 点名，不再静默吞
  const malformed = invalidObjectFields(b, ['capabilityBoundary', 'auditRequirement', 'runtimeBindings'])
  if (malformed.length) {
    fail(ctx, 400, '户口三要素键存在但形态非对象', { problems: malformed.map((k) => `${k} 须为对象`) })
    return
  }
  // 户口三要素透传（域层各做规范化）：仅请求体键存在且为对象时传入
  const capabilityBoundary = objectField<CapabilityBoundary>(b, 'capabilityBoundary')
  const auditRequirement = objectField<AuditRequirement>(b, 'auditRequirement')
  const runtimeBindings = objectField<RuntimeBindings>(b, 'runtimeBindings')
  const res = registerIdentity({
    name: String(b.name ?? ''),
    kind: (['human', 'agent', 'bot', 'service'].includes(String(b.kind)) ? String(b.kind) : 'agent') as 'human' | 'agent' | 'bot' | 'service',
    owner: String(b.owner ?? ''),
    toolAllowlist: Array.isArray(b.toolAllowlist) ? (b.toolAllowlist as unknown[]).map(String) : [],
    ...(capabilityBoundary ? { capabilityBoundary } : {}),
    ...(auditRequirement ? { auditRequirement } : {}),
    ...(runtimeBindings ? { runtimeBindings } : {}),
  }, govActorOf(ctx as never))
  if (!res.ok) { fail(ctx, 400, '户口登记校验未通过', { problems: res.problems }); return }
  ctx.body = res
})

router.post('/agent-identity/:id/update', async (ctx) => {
  if (superAdminDenied(ctx)) return  // 写面与 registry/matrix 写端点同闸（24h 审查补）
  const b = (ctx.request.body ?? {}) as Record<string, unknown>
  // 户口三要素形态显式校验（审查挂账5/6）：同 register，不再静默吞
  const malformed = invalidObjectFields(b, ['capabilityBoundary', 'auditRequirement', 'runtimeBindings'])
  if (malformed.length) {
    fail(ctx, 400, '户口三要素键存在但形态非对象', { problems: malformed.map((k) => `${k} 须为对象`) })
    return
  }
  const capabilityBoundary = objectField<CapabilityBoundary>(b, 'capabilityBoundary')
  const auditRequirement = objectField<AuditRequirement>(b, 'auditRequirement')
  const runtimeBindings = objectField<RuntimeBindings>(b, 'runtimeBindings')
  const res = updateIdentity(String(ctx.params.id ?? ''), {
    owner: b.owner === undefined ? undefined : String(b.owner),
    toolAllowlist: Array.isArray(b.toolAllowlist) ? (b.toolAllowlist as unknown[]).map(String) : undefined,
    ...(capabilityBoundary ? { capabilityBoundary } : {}),
    ...(auditRequirement ? { auditRequirement } : {}),
    ...(runtimeBindings ? { runtimeBindings } : {}),
  }, govActorOf(ctx as never))
  if (!res.ok) { fail(ctx, 400, '户口登记校验未通过', { problems: res.problems }); return }
  ctx.body = res
})

router.post('/agent-identity/:id/credential', async (ctx) => {
  if (superAdminDenied(ctx)) return  // 写面与 registry/matrix 写端点同闸（24h 审查补）
  const b = (ctx.request.body ?? {}) as Record<string, unknown>
  const res = addCredential(String(ctx.params.id ?? ''), {
    kind: String(b.kind ?? 'api-key') as 'api-key' | 'jwt' | 'matrix-account' | 'token' | 'none',
    label: String(b.label ?? ''),
    note: b.note === undefined ? undefined : String(b.note),
  }, govActorOf(ctx as never))
  if (!res.ok) { fail(ctx, 400, '户口登记校验未通过', { problems: res.problems }); return }
  ctx.body = res
})

router.post('/agent-identity/:id/credential/revoke', async (ctx) => {
  if (superAdminDenied(ctx)) return  // 写面与 registry/matrix 写端点同闸（24h 审查补）
  const b = (ctx.request.body ?? {}) as Record<string, unknown>
  const res = revokeCredential(String(ctx.params.id ?? ''), String(b.label ?? ''), govActorOf(ctx as never))
  if (!res.ok) { fail(ctx, 400, '户口登记校验未通过', { problems: res.problems }); return }
  ctx.body = res
})

// 委托：toolAllowlist 须落在受托方自身工具白名单内（校验在域层 delegate()）；不合规回 400 并在
// problems 里点名超出的工具——界面读的就是 problems 这个键（AgentIdentitySection.vue 的 post()）。
router.post('/agent-identity/:id/delegate', async (ctx) => {
  if (superAdminDenied(ctx)) return  // 写面与 registry/matrix 写端点同闸（24h 审查补）
  const b = (ctx.request.body ?? {}) as Record<string, unknown>
  const res = delegate(String(ctx.params.id ?? ''), {
    to: String(b.to ?? ''),
    scope: String(b.scope ?? ''),
    expiresAt: typeof b.expiresAt === 'number' ? b.expiresAt : undefined,
    toolAllowlist: Array.isArray(b.toolAllowlist) ? (b.toolAllowlist as unknown[]).map(String) : undefined,
  }, govActorOf(ctx as never))
  if (!res.ok) { fail(ctx, 400, '户口登记校验未通过', { problems: res.problems }); return }
  ctx.body = res
})

router.post('/agent-identity/:id/delegation/:did/revoke', async (ctx) => {
  if (superAdminDenied(ctx)) return  // 写面与 registry/matrix 写端点同闸（24h 审查补）
  const res = revokeDelegation(String(ctx.params.id ?? ''), String(ctx.params.did ?? ''), govActorOf(ctx as never))
  if (!res.ok) { fail(ctx, 400, '户口登记校验未通过', { problems: res.problems }); return }
  ctx.body = res
})

router.get('/agent-identity/:id/chain', async (ctx) => {
  ctx.body = { ok: true, ...activeDelegationChain(String(ctx.params.id ?? '')) }
})

// ── 执行单元责任台账（2026-11-06 第一增量）──
// 责任卡、五阶段迁移、人署名记录、自然人名单。判定全在 agentidentity 域纯函数；
// 本层只做 IO 与错误信封。署名记录只有 human-entry 写入路径，不提供遥测入口。

function cardFromBody(b: Record<string, unknown>): ResponsibilityCard {
  const cost = (b.costBudget ?? {}) as Record<string, unknown>
  const ev = b.admissionEvidence as Record<string, unknown> | undefined
  const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : [])
  // 类型／协作等级／等级标注：非法取值原样下传，由 validateCard 报问题（控制器不吞、不猜默认值）
  const collabLevel = typeof b.collabLevel === 'number' ? b.collabLevel : Number(b.collabLevel)
  return {
    deliveryStandard: String(b.deliveryStandard ?? ''),
    ...(b.unitType !== undefined ? { unitType: String(b.unitType) as ResponsibilityCard['unitType'] } : {}),
    riskTier: String(b.riskTier ?? '') as ResponsibilityCard['riskTier'],
    // 传了但不是有限数值（如 "abc"）：原样下传为 NaN，由 validateCard 报 collabLevel 问题（不静默丢弃）
    ...(b.collabLevel !== undefined && b.collabLevel !== null
      ? { collabLevel: collabLevel as NonNullable<ResponsibilityCard['collabLevel']> }
      : {}),
    ...(b.collabLevelNote ? { collabLevelNote: String(b.collabLevelNote) } : {}),
    primaryOwner: String(b.primaryOwner ?? ''),
    ...(b.reviewer ? { reviewer: String(b.reviewer) } : {}),
    escalation: strs(b.escalation),
    pauseConditions: strs(b.pauseConditions),
    takerOver: String(b.takerOver ?? ''),
    testCaseVersion: String(b.testCaseVersion ?? ''),
    costBudget: { limit: Number(cost.limit ?? 0), unit: String(cost.unit ?? '') },
    maintainer: String(b.maintainer ?? ''),
    deploymentLocation: String(b.deploymentLocation ?? ''),
    // 签署不随卡保存：businessOwnerSign 只走 /card/sign 独立端点（绑定版本指纹，防冒填）
    ...(ev && typeof ev === 'object'
      ? {
          admissionEvidence: {
            representativeTasks: strs(ev.representativeTasks),
            edgeCases: strs(ev.edgeCases),
            dataPermissionReview: strs(ev.dataPermissionReview),
            recordedAt: Number(ev.recordedAt ?? 0),
          },
        }
      : {}),
  }
}

router.get('/agent-identity/:id/card', async (ctx) => {
  const view = getCardView(String(ctx.params.id ?? ''), { al5Configured: al5Configured() })
  if (!view) { fail(ctx, 404, '身份不存在', { code: 'not-found' }); return }
  ok(ctx, { view })
})

router.put('/agent-identity/:id/card', async (ctx) => {
  if (superAdminDenied(ctx)) return
  // al5Configured：存在任一判定为 ok 的 AL5 自治刻度配置。读失败按「未配置」处理（宁可拒绝第五级，不误放行）
  const res = updateResponsibilityCard(String(ctx.params.id ?? ''), cardFromBody(bodyOf(ctx)), govActorOf(ctx as never), {
    al5Configured: al5Configured(),
  })
  if (!res.ok) { fail(ctx, 400, '责任卡校验未通过', { code: 'invalid-card', problems: res.problems }); return }
  ok(ctx, { identity: res.identity })
})

router.post('/agent-identity/:id/card/sign', async (ctx) => {
  if (superAdminDenied(ctx)) return
  // 签署人取服务端登录身份；签署绑定当前卡版本指纹，此后改卡面内容须重签
  const actor = decisionActor(ctx)
  if (!actor) return
  const res = signResponsibilityCard(String(ctx.params.id ?? ''), actor.username, listPeople())
  if (!res.ok) { fail(ctx, 400, '责任卡签署未通过', { code: 'invalid-sign', problems: res.problems }); return }
  ok(ctx, { card: res.card })
})

router.post('/agent-identity/:id/transition', async (ctx) => {
  if (superAdminDenied(ctx)) return
  // 迁移人与退出确认人只信登录身份；请求体 by / exit.confirmedBy 不采纳（防冒填）
  const actor = decisionActor(ctx)
  if (!actor) return
  const b = bodyOf(ctx)
  const exit = b.exit as Record<string, unknown> | undefined
  const input: TransitionInput = {
    to: String(b.to ?? '') as TransitionInput['to'],
    by: actor.username,
    reason: String(b.reason ?? ''),
    evidenceRefs: Array.isArray(b.evidenceRefs) ? b.evidenceRefs.map(String) : [],
    ...(exit && typeof exit === 'object'
      ? {
          exit: {
            kind: String(exit.kind ?? 'pause') as 'pause' | 'revoke' | 'decommission',
            items: Array.isArray(exit.items) ? exit.items.map(String) : [],
            confirmedBy: actor.username,
          },
        }
      : {}),
    // 扩权豁免理由：由迁移人（登录身份）署名，随生命周期事件留存；非字符串或空白不传
    ...(typeof b.expansionWaiver === 'string' && b.expansionWaiver.trim()
      ? { expansionWaiver: b.expansionWaiver.trim() }
      : {}),
  }
  const res = transitionIdentity(String(ctx.params.id ?? ''), input, actor.username)
  if (!res.ok) { fail(ctx, 400, '状态迁移未通过', { code: 'invalid-transition', problems: res.problems }); return }
  // 退役时同一次落盘已撤销凭证与委托，revoked 计数并入响应身份（域层返回的独立字段）
  ok(ctx, { identity: res.identity && res.revoked ? { ...res.identity, revoked: res.revoked } : res.identity })
})

router.get('/agent-identity/:id/judgments', async (ctx) => {
  ok(ctx, { records: listJudgments(String(ctx.params.id ?? '')) })
})

router.post('/agent-identity/:id/judgments', async (ctx) => {
  if (superAdminDenied(ctx)) return
  // 署名签署人取登录身份，请求体 signedBy 不采纳
  const actor = decisionActor(ctx)
  if (!actor) return
  const b = bodyOf(ctx)
  const res = appendJudgment({
    unitId: String(ctx.params.id ?? ''),
    kind: String(b.kind ?? '') as JudgmentKind,
    subjectRef: String(b.subjectRef ?? ''),
    rationale: String(b.rationale ?? ''),
    evidenceRefs: Array.isArray(b.evidenceRefs) ? b.evidenceRefs.map(String) : [],
  }, actor.username, listPeople())
  if (!res.ok) { fail(ctx, 400, '署名记录未通过', { code: 'invalid-judgment', problems: res.problems }); return }
  ok(ctx, { record: res.record })
})

router.get('/people', async (ctx) => {
  ok(ctx, { people: listPeople() })
})

router.post('/people', async (ctx) => {
  if (superAdminDenied(ctx)) return
  const b = bodyOf(ctx)
  const res = upsertPerson({
    ...(b.id ? { id: String(b.id) } : {}),
    name: String(b.name ?? ''),
    emails: Array.isArray(b.emails) ? b.emails.map(String) : [],
    source: b.source === 'git' ? 'git' : 'manual',
    // mxid 桥透传：数组时传，否则不传（整体替换/清空语义由域层 upsert 决定）
    ...(Array.isArray(b.mxids) ? { mxids: b.mxids.map(String) } : {}),
  }, govActorOf(ctx as never))
  if (!res.ok) { fail(ctx, 400, '自然人登记未通过', { code: 'invalid-person', problems: res.problems }); return }
  ok(ctx, { person: res.person })
})

router.post('/people/:id/activate', async (ctx) => {
  if (superAdminDenied(ctx)) return
  const res = activatePerson(String(ctx.params.id ?? ''), govActorOf(ctx as never))
  if (!res.ok) { fail(ctx, 404, '自然人不存在', { code: 'not-found', problems: res.problems }); return }
  ok(ctx, { person: res.person })
})

router.post('/people/:id/deactivate', async (ctx) => {
  if (superAdminDenied(ctx)) return
  // 停用操作者与理由取登录身份；重复停用幂等，referencedBy 提示仍引用此人的未退役单元
  const actor = decisionActor(ctx)
  if (!actor) return
  const b = bodyOf(ctx)
  const res = await deactivatePerson(String(ctx.params.id ?? ''), actor.username, String(b.reason ?? ''))
  if (!res.ok) { fail(ctx, 404, '自然人不存在', { code: 'not-found', problems: res.problems }); return }
  ok(ctx, { person: res.person, referencedBy: res.referencedBy })
})


// ── P7 held-out 留出评测库（2026-10-04 九源轮）：密封题库 + 聚合评分 ──
import { listSets, createSet, scoreSet } from '../heldout/held-out-store'

router.get('/heldout/sets', async (ctx) => {
  ctx.body = { ok: true, sets: listSets() }
})

router.post('/heldout/sets', async (ctx) => {
  if (superAdminDenied(ctx)) return  // 建密封题库=写面，与 registry/matrix 写端点同闸（24h 审查补）
  const b = (ctx.request.body ?? {}) as { name?: unknown; items?: unknown }
  const items = Array.isArray(b.items)
    ? (b.items as Array<{ prompt?: unknown; expected?: unknown }>).map((it) => ({ prompt: String(it?.prompt ?? ''), expected: String(it?.expected ?? '') }))
    : []
  const res = createSet({ name: String(b.name ?? ''), items }, govActorOf(ctx as never))
  if (!res.ok) { fail(ctx, 400, '户口登记校验未通过', { problems: res.problems }); return }
  ctx.body = res
})

router.post('/heldout/sets/:id/score', async (ctx) => {
  // 评分消耗不可重置的尝试预算，按写面同闸（防未授权第三方烧尽预算；24h 审查补）
  if (superAdminDenied(ctx)) return
  const b = (ctx.request.body ?? {}) as { answers?: unknown }
  const answers = Array.isArray(b.answers)
    ? (b.answers as Array<{ index?: unknown; answer?: unknown }>).map((a) => ({ index: Number(a?.index), answer: String(a?.answer ?? '') }))
    : []
  const res = scoreSet(String(ctx.params.id ?? ''), answers, govActorOf(ctx as never))
  if (!res.ok) { ctx.status = 400; ctx.body = { ok: false, problems: res.problems, attemptsLeft: res.attemptsLeft }; return }
  ctx.body = res
})

// 跨账号板状态分布（G3 2026-10-10，缺失功能实施方案）：看板 sqlite 快道只读聚合，
// 逐板 fail-soft（available:false 如实呈现），零板=空数组由前端空态承接。
router.get('/board-status', (ctx) => {
  ctx.body = { ok: true, ...collectBoardStatus() }
})

// ── 声明式工具策略（2026-10-21 AGT 调研轮）：策略即代码 + 姿态 + lint ──
import { loadPolicySnapshot, savePolicyDoc } from '../toolpolicy/policy-store'
import { mcpSecurityReport } from '../mcpcatalog/mcp-security-scan'
import { lintPolicyDoc, policyPosture, starterPolicyDoc, TOOL_POLICY_VERSION } from '../toolpolicy/tool-policy'
import { queryPolicyDecisions } from '../toolpipeline/policy-decisions'

function policyBodyWithVersion(body: unknown): unknown {
  if (body && typeof body === 'object' && !Array.isArray(body) && (body as Record<string, unknown>).version === undefined) {
    return { version: TOOL_POLICY_VERSION, ...(body as Record<string, unknown>) }
  }
  return body
}

router.get('/tool-policies', (ctx) => {
  const snap = loadPolicySnapshot()
  const masterOn = process.env.HERMES_TOOL_ENFORCE === '1'
  const posture = policyPosture(snap, masterOn)
  const recent = queryPolicyDecisions({ days: 7, limit: 5_000 })
  ctx.body = {
    ok: true,
    exists: snap.exists,
    doc: snap.doc,
    problems: snap.problems,
    warnings: snap.warnings,
    posture,
    enforcement: { masterOn },
    recent: {
      days: 7,
      allow: recent.byOutcome.allow,
      deny: recent.byOutcome.deny,
      byRule: recent.byRule.filter((r) => r.rule.startsWith('policy-')),
    },
  }
})

router.get('/tool-policies/starter', (ctx) => {
  ctx.body = { ok: true, doc: starterPolicyDoc() }
})

router.post('/tool-policies/lint', (ctx) => {
  const lint = lintPolicyDoc(policyBodyWithVersion(ctx.request.body))
  ctx.body = { ok: true, doc: lint.doc, problems: lint.problems, warnings: lint.warnings }
})

router.put('/tool-policies', (ctx) => {
  // 写策略=安全边界写面，与 registry/matrix 写端点同闸。
  if (superAdminDenied(ctx)) return
  const res = savePolicyDoc(policyBodyWithVersion(ctx.request.body), govActorOf(ctx as never))
  if (!res.ok) {
    ctx.status = 400
    ctx.body = { ok: false, problems: res.problems, warnings: res.warnings }
    return
  }
  const snap = loadPolicySnapshot()
  ctx.body = {
    ok: true,
    doc: res.doc,
    warnings: res.warnings,
    posture: policyPosture(snap, process.env.HERMES_TOOL_ENFORCE === '1'),
  }
})

// 安全审计流水线（2026-10-21 Cloudflare security-audit-skill 吸收）：项目/运行/候选/三态裁决/复核/报告。
// 挂载修正（2026-10-22 走查批）：子路由改无前缀 + 本行 '/secaudit' 路径挂载（sim-launch
// 同款）。原绝对前缀写法在 @koa/router 嵌套下拼出双前缀 → 整族 404 上线即死；
// secaudit-http.test.ts 已改生产同款嵌套拓扑，此形态受运行时守门。
import { secAuditRoutes } from '../secaudit/controller'
import { atomicWriteJson } from '../lib/fs-store'
router.use('/secaudit', secAuditRoutes.routes(), secAuditRoutes.allowedMethods())

// ── MCP 注册面安全扫描（2026-10-21 AGT 调研轮三）：只读形态扫描，与 mcp-drift 互补 ──
router.get('/mcp-security-scan', (ctx) => {
  ctx.body = { ok: true, ...mcpSecurityReport() }
})

export const governanceRoutes = router
