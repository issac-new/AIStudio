// 团队上下文共享与知识编译 REST 子控制器（L058，由 harness-controller 以 router.use('/context-share') 挂载到 /api/harness/context-share/*）。
// 本 Router 不设 prefix：父路由 use 会再拼前缀，子路由自带全路径前缀会造成叠写。
// 安全纪律：身份只取 ctx.state.user（requireAuthenticatedActor），拒绝客户端自报 ownerUserId/ownerNamespace；
// 写路由政策在 registries/server/platform-route-policy.ts 登记（超管写面另有域内守卫）。
import Router from '@koa/router'
import type { Context } from 'koa'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve as resolvePath } from 'node:path'
import { bodyOf, created, denyUnlessSuperAdmin, fail, ok, unavailable } from '../lib/http'
import { repoRoot } from '../lib/upstream'
import { requireAuthenticatedActor } from '../approval-inbox/human-gate'
import { listConflictInbox } from '../knowledge/board-graph'
import { listConstraintCards, storeDir as constraintStoreDir } from '../constraints/constraint-store'
import { makeJsonLineLookup, poolFilePath } from './store'
import { createPrivateItem, listPoolItems, shareItem, unshareItem } from './pool-store'
import { canUseTeamKey, filterByVisibility, viewerContextOf } from './pool'
import { findSecretRisks } from './share-safety'
import { buildLayers, decideOverviewRefresh, readL2Excerpt } from './layers'
import { collectProcessIndex } from './process-index'
import { constraintEntryOf, poolEntryOf, selectSharedPoolItems } from './compile-inputs'
import { readCompileStatus, runCompile } from './compile-runner'
import { dismissConventionDraft, installConventionDrafts } from './conventions'
import { planRecentWorkImport } from './cold-start'
import { CONTEXT_KINDS } from './types'
import type {
  ActorIdentity,
  CompileProfile,
  ContextItem,
  CompileSourceEntry,
  ContextKind,
  LayerItem,
  RecentWorkCandidate,
  SourceAnchor,
  VisibilityScope,
} from './types'

const router = new Router()

const PROCESS_DECISION_COMPILE_CAP = 200
const PROCESS_PENDING_COMPILE_CAP = 200

function currentRepoRoot(): string {
  const env = (process.env.OVERLAY_REPO_ROOT ?? '').trim()
  return env ? resolvePath(env) : repoRoot()
}

function localOperatorOn(): boolean {
  return Boolean((process.env.AISTUDIO_LOCAL_OPERATOR ?? '').trim())
}

function rawUser(ctx: Context): { id?: unknown; username?: unknown; role?: string; profiles?: string[]; status?: string } | null {
  const u = (ctx.state as { user?: unknown } | undefined)?.user
  return u && typeof u === 'object' ? (u as { role?: string; profiles?: string[]; status?: string }) : null
}

function actorOf(ctx: Context): ActorIdentity | null {
  try {
    return requireAuthenticatedActor(ctx as unknown as Parameters<typeof requireAuthenticatedActor>[0])
  } catch {
    fail(ctx, 401, '需要登录身份后才能访问上下文共享数据', { code: 'authenticated_actor_required' })
    return null
  }
}

/** 只信显式携带 status 的域内受控错误文案；普通异常（含 JSON.parse 可能带原文片段的 SyntaxError）一律用固定兜底文案。 */
function replyError(ctx: Context, e: unknown, fallbackStatus: number, fallbackCode: string, fallbackMessage: string): void {
  const err = e as { status?: unknown; code?: unknown; problems?: unknown; message?: unknown } | null
  const hasStatus = typeof err?.status === 'number' && err.status >= 400 && err.status < 600
  const status = hasStatus ? (err.status as number) : fallbackStatus
  const code = typeof err?.code === 'string' && err.code ? err.code : fallbackCode
  const message = hasStatus && typeof err?.message === 'string' && err.message ? err.message : fallbackMessage
  const problems = Array.isArray(err?.problems)
    ? err!.problems!.filter((p): p is string => typeof p === 'string').slice(0, 20)
    : undefined
  fail(ctx, status, message, { code, ...(problems ? { problems } : {}) })
}

function unknownKeys(body: Record<string, unknown>, allowed: readonly string[]): string[] {
  return Object.keys(body).filter((k) => !allowed.includes(k)).sort()
}

function queryStr(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() ? v.trim() : undefined
}

function parseIntInRange(raw: unknown, def: number, min: number, max: number): number {
  const n = Number(Array.isArray(raw) ? raw[0] : raw)
  if (!Number.isFinite(n)) return def
  return Math.min(max, Math.max(min, Math.floor(n)))
}

function visibilityScopeOf(raw: unknown, def: VisibilityScope): VisibilityScope | null {
  if (raw === undefined || raw === '') return def
  return raw === 'mine' || raw === 'team' || raw === 'all' ? raw : null
}

function safeKgOpenCount(): number {
  return listConflictInbox().filter((e) => !e.resolved).length
}

// ---- 上下文池 ----

router.get('/pool', (ctx) => {
  const actor = actorOf(ctx)
  if (!actor) return
  const vs = visibilityScopeOf(ctx.query.visibilityScope, 'mine')
  if (!vs) {
    fail(ctx, 400, 'visibilityScope 只能是 mine、team 或 all', { code: 'invalid_visibility_scope' })
    return
  }
  const teamKey = queryStr(ctx.query.teamKey)
  if (teamKey && !canUseTeamKey(rawUser(ctx), teamKey, localOperatorOn())) {
    fail(ctx, 403, '无权访问该团队空间', { code: 'team_forbidden' })
    return
  }
  const viewer = viewerContextOf(rawUser(ctx), actor, localOperatorOn())
  try {
    const items = filterByVisibility(listPoolItems(), viewer, vs, {
      ...(queryStr(ctx.query.q) ? { q: queryStr(ctx.query.q)! } : {}),
      ...(teamKey ? { teamKey } : {}),
      limit: parseIntInRange(ctx.query.limit, 50, 1, 200),
    })
    const rows = items.map((item) => ({ ...item, ownedByMe: item.ownerUserId === actor.id }))
    ok(ctx, { items: rows, count: rows.length, visibilityScope: vs, teamKey: teamKey ?? null })
  } catch {
    fail(ctx, 500, '上下文池读取失败（存储不可读或已损坏）', { code: 'pool_read_failed' })
  }
})

router.post('/pool', async (ctx) => {
  const actor = actorOf(ctx)
  if (!actor) return
  const body = bodyOf<Record<string, unknown>>(ctx)
  const extra = unknownKeys(body, ['kind', 'text', 'sourceRef', 'lineageKey', 'subjectKey', 'value', 'ownerTag', 'visibility'])
  if (extra.length) {
    fail(ctx, 400, '请求体含未支持的字段', { code: 'unknown_fields', problems: extra })
    return
  }
  if (body.visibility !== undefined && body.visibility !== 'private') {
    fail(ctx, 400, '新建只能落个人私有条目；共享请调用 /pool/:id/share', { code: 'must_create_private' })
    return
  }
  const kind = typeof body.kind === 'string' ? (body.kind as ContextKind) : ('note' as ContextKind)
  if (!CONTEXT_KINDS.includes(kind)) {
    fail(ctx, 400, 'kind 取值不合法', { code: 'invalid_kind' })
    return
  }
  try {
    const item = createPrivateItem(actor, {
      kind,
      text: typeof body.text === 'string' ? body.text : '',
      sourceRef: typeof body.sourceRef === 'string' ? body.sourceRef : '',
      lineageKey: typeof body.lineageKey === 'string' ? body.lineageKey : null,
      subjectKey: typeof body.subjectKey === 'string' ? body.subjectKey : null,
      value: typeof body.value === 'string' ? body.value : null,
      ownerTag: typeof body.ownerTag === 'string' ? body.ownerTag : null,
    })
    created(ctx, { item })
  } catch (e) {
    replyError(ctx, e, 500, 'pool_create_failed', '创建失败（存储不可写或状态异常）')
  }
})

router.post('/pool/:id/share', async (ctx) => {
  const actor = actorOf(ctx)
  if (!actor) return
  const body = bodyOf<Record<string, unknown>>(ctx)
  const extra = unknownKeys(body, ['teamKey', 'expectedRevision'])
  if (extra.length) {
    fail(ctx, 400, '请求体含未支持的字段', { code: 'unknown_fields', problems: extra })
    return
  }
  const teamKey = typeof body.teamKey === 'string' ? body.teamKey.trim() : ''
  if (!teamKey) {
    fail(ctx, 400, 'teamKey 必填', { code: 'invalid_team_key' })
    return
  }
  if (!canUseTeamKey(rawUser(ctx), teamKey, localOperatorOn())) {
    fail(ctx, 403, '无权向该团队空间共享', { code: 'team_forbidden' })
    return
  }
  const expectedRevision = typeof body.expectedRevision === 'number' && Number.isFinite(body.expectedRevision)
    ? body.expectedRevision
    : undefined
  try {
    const item = shareItem(actor, ctx.params.id, { teamKey, user: rawUser(ctx), localOperator: localOperatorOn(), ...(expectedRevision !== undefined ? { expectedRevision } : {}) })
    ok(ctx, { item, redacted: (item.sharedText ?? '') !== item.text })
  } catch (e) {
    replyError(ctx, e, 500, 'pool_share_failed', '共享失败（存储不可写或条目状态异常）')
  }
})

router.post('/pool/:id/unshare', async (ctx) => {
  const actor = actorOf(ctx)
  if (!actor) return
  try {
    const item = unshareItem(actor, ctx.params.id)
    ok(ctx, { item })
  } catch (e) {
    replyError(ctx, e, 500, 'pool_unshare_failed', '撤回失败（存储不可写或条目状态异常）')
  }
})

// ---- 只读过程索引与 L0/L1/L2 三层概览 ----

router.get('/process-index', (ctx) => {
  const actor = actorOf(ctx)
  if (!actor) return
  try {
    const report = collectProcessIndex({
      root: currentRepoRoot(),
      ...(queryStr(ctx.query.q) ? { q: queryStr(ctx.query.q)! } : {}),
      limit: parseIntInRange(ctx.query.limit, 100, 1, 1000),
      nowMs: Date.now(),
      openKgConflicts: safeKgOpenCount,
    })
    ok(ctx, { report })
  } catch {
    fail(ctx, 500, '过程索引生成失败', { code: 'process_index_failed' })
  }
})

/** 一次请求只读一次池存储并完成权限过滤与非属主投影；下游两个映射函数纯内存运行不再读盘。 */
function visiblePoolItems(ctx: Context, actor: ActorIdentity, vs: VisibilityScope, teamKey?: string): ContextItem[] {
  const viewer = viewerContextOf(rawUser(ctx), actor, localOperatorOn())
  return filterByVisibility(listPoolItems(), viewer, vs, {
    ...(teamKey ? { teamKey } : {}),
    limit: 200,
  })
}

function layerItemsFromVisible(visible: ContextItem[]): LayerItem[] {
  return visible.map((item) => ({
    title: `${item.kind} · ${item.id}`,
    summary: item.text.replace(/\s+/g, ' ').trim().slice(0, 160),
    path: item.sourceRef,
    startLine: 1,
    endLine: 1,
    omitLineSuffix: true,
    group: item.kind,
  }))
}

function l2TextsFromVisible(visible: ContextItem[]): Array<{ label: string; text: string }> {
  return visible.map((item) => ({ label: item.sourceRef, text: item.text }))
}

function layersScopeOf(ctx: Context, defScope: VisibilityScope): { vs: VisibilityScope; teamKey?: string; detail: 'abstract' | 'overview' | 'full' } | null {
  const vs = visibilityScopeOf(ctx.query.visibilityScope, defScope)
  if (!vs) {
    fail(ctx, 400, 'visibilityScope 只能是 mine、team 或 all', { code: 'invalid_visibility_scope' })
    return null
  }
  const rawDetail = ctx.query.detail === undefined ? 'overview' : ctx.query.detail
  if (rawDetail !== 'abstract' && rawDetail !== 'overview' && rawDetail !== 'full') {
    fail(ctx, 400, 'detail 只能是 abstract、overview 或 full', { code: 'invalid_detail' })
    return null
  }
  const teamKey = queryStr(ctx.query.teamKey)
  if (teamKey && !canUseTeamKey(rawUser(ctx), teamKey, localOperatorOn())) {
    fail(ctx, 403, '无权访问该团队空间', { code: 'team_forbidden' })
    return null
  }
  return { vs, ...(teamKey ? { teamKey } : {}), detail: rawDetail }
}

router.get('/layers', (ctx) => {
  const actor = actorOf(ctx)
  if (!actor) return
  const scope = layersScopeOf(ctx, 'team')
  if (!scope) return
  try {
    const visible = visiblePoolItems(ctx, actor, scope.vs, scope.teamKey)
    const items = layerItemsFromVisible(visible)
    const l2List = l2TextsFromVisible(visible)
    const view = buildLayers({
      title: scope.teamKey ? `团队空间 ${scope.teamKey} 的共享上下文` : `当前作用域（${scope.vs}）可见上下文`,
      items,
      detail: scope.detail,
    })
    // L2 列表只展示来源标签；片段经 /layers/l2 从投影文本读取，不暴露 pool.json 行段与绝对路径
    view.l2Refs = l2List.map((v) => ({ path: v.label, startLine: 1, endLine: Math.max(1, v.text.split('\n').length) }))
    const knownL0 = typeof ctx.query.knownL0 === 'string' ? ctx.query.knownL0 : undefined
    const pendingChanges = parseIntInRange(ctx.query.pendingChanges, 0, 0, 1_000_000)
    const refresh = decideOverviewRefresh({
      l0Changed: knownL0 === undefined || knownL0 !== view.l0,
      directChildCount: view.sourceCount,
      pendingChanges,
      force: ctx.query.force === '1',
      hasBaseline: knownL0 !== undefined,
    })
    ok(ctx, { view, refresh })
  } catch {
    unavailable(ctx, '上下文池读取失败，暂时无法生成三层概览')
  }
})

// L2 原文受控摘录（M06 + P0-1）：refIndex 索引当前身份可见条目的已投影文本（非属主=sharedText），不回读 pool.json。
router.get('/layers/l2', (ctx) => {
  const actor = actorOf(ctx)
  if (!actor) return
  const scope = layersScopeOf(ctx, 'team')
  if (!scope) return
  try {
    const entries = l2TextsFromVisible(visiblePoolItems(ctx, actor, scope.vs, scope.teamKey))
    const rawIdx = Number(ctx.query.refIndex)
    const refIndex = Number.isInteger(rawIdx) && rawIdx >= 0 ? rawIdx : -1
    const entry = refIndex >= 0 ? entries[refIndex] : undefined
    if (!entry) {
      fail(ctx, 404, '指定的 L2 来源序号不存在或不在当前可见范围内', { code: 'l2_ref_not_found' })
      return
    }
    const lineCount = Math.max(1, entry.text.split('\n').length)
    const excerpt = readL2Excerpt(currentRepoRoot(), { path: entry.label, startLine: 1, endLine: lineCount }, 3000, entry.text)
    if (!excerpt) {
      fail(ctx, 404, 'L2 来源原文当前不可读', { code: 'l2_source_unreadable' })
      return
    }
    ok(ctx, { layer: 'L2', refIndex, excerpt })
  } catch {
    unavailable(ctx, '上下文池读取失败，暂时无法读取 L2 原文')
  }
})

// ---- 手动编译与编译状态（产物与基线按认证身份隔离目录） ----

function compileEntriesForTeam(teamKey: string, warnings: string[]): CompileSourceEntry[] {
  const entries: CompileSourceEntry[] = []
  const sharedItems = selectSharedPoolItems(listPoolItems(), teamKey)
  const poolLineOf = makeJsonLineLookup(poolFilePath())
  for (const item of sharedItems) {
    const anchor = poolLineOf(item.id)
    if (!anchor) continue
    entries.push(poolEntryOf(item, anchor))
  }
  const cards = listConstraintCards().filter((c) => c.enabled)
  const cDir = constraintStoreDir()
  const cFile = join(cDir, 'constraints.json')
  const cardLineOf = makeJsonLineLookup(cFile)
  for (const card of cards) {
    const anchor = cardLineOf(card.id)
    if (!anchor) continue
    entries.push(constraintEntryOf(card, anchor))
  }
  const report = collectProcessIndex({ root: currentRepoRoot(), nowMs: Date.now() })
  const decisions = [...report.decisions].sort((a, b) => (a.anchor.path < b.anchor.path ? 1 : a.anchor.path > b.anchor.path ? -1 : a.anchor.line - b.anchor.line))
  const pickedDecisions = decisions.slice(0, PROCESS_DECISION_COMPILE_CAP)
  if (decisions.length > pickedDecisions.length) {
    warnings.push(`规格决策来源超过 ${PROCESS_DECISION_COMPILE_CAP} 条，按文件名日期倒序截取前 ${PROCESS_DECISION_COMPILE_CAP} 条（完整清单见 process-index）`)
  }
  const specBuilt: Array<{ d: (typeof pickedDecisions)[number]; entry: CompileSourceEntry; rel: string }> = []
  const byLocalDocId = new Map<string, CompileSourceEntry>()
  for (const d of pickedDecisions) {
    const rel = d.anchor.path
    const slug = rel.split('/').pop()!.replace(/\.md$/, '')
    const reasonPart = d.rationale ? `；依据：${d.rationale.slice(0, 160)}` : ''
    const rejPart = d.rejected.length ? `；被否备选：${d.rejected.join('；').slice(0, 200)}` : ''
    const entry: CompileSourceEntry = {
      key: `spec-decision:${rel}:${d.anchor.line}`,
      topic: slug,
      title: d.decision.slice(0, 48),
      text: `${d.decision}${reasonPart}${rejPart}`,
      kind: 'decision',
      evidenceLevel: 'observation',
      lineageKey: `spec:${rel}`,
      subjectKey: null,
      sourceRef: d.anchor,
      statusTier: d.statusTier,
    }
    specBuilt.push({ d, entry, rel })
    if (d.decisionId) byLocalDocId.set(`${rel}#${d.decisionId}`, entry)
  }
  // 以同规格真实存在 D 编号之间的显式取代边建并查集连通分量（根取字典序最小 key，与遍历顺序无关），
  // 链式取代（D2 推翻 D1、D4 推翻 D2）只合成一个完整主张组，避免逐边覆写拆散（N-1）。
  const ufParent = new Map<string, string>()
  const findRoot = (k: string): string => {
    let curK = k
    while (ufParent.get(curK) !== undefined && ufParent.get(curK) !== curK) curK = ufParent.get(curK) as string
    return curK
  }
  const unionKeys = (a: string, b: string): void => {
    const ra = findRoot(a)
    const rb = findRoot(b)
    if (ra !== rb) ufParent.set(ra < rb ? rb : ra, ra < rb ? ra : rb)
  }
  for (const { entry } of specBuilt) ufParent.set(entry.key, entry.key)
  for (const { d, entry, rel } of specBuilt) {
    for (const token of d.supersedes) {
      if (!/^D\d+$/.test(token)) continue
      const target = byLocalDocId.get(`${rel}#${token}`)
      if (!target || target.key === entry.key) continue
      entry.supersedeKeys = [...(entry.supersedeKeys ?? []), target.key]
      unionKeys(entry.key, target.key)
    }
  }
  const compMembers = new Map<string, CompileSourceEntry[]>()
  for (const { entry } of specBuilt) {
    const r = findRoot(entry.key)
    const arr = compMembers.get(r) ?? []
    arr.push(entry)
    compMembers.set(r, arr)
  }
  for (const members of compMembers.values()) {
    if (members.length < 2) continue
    members.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
    const groupKey = members[0]!.key
    for (const m of members) {
      m.claimGroupKey = groupKey
      m.value = m.text
      // m.subjectKey 保持 null：裁决组键绝不参与 Wiki 页分组
    }
  }
  for (const { entry } of specBuilt) entries.push(entry)
  const pendings = report.pendingItems.slice(0, PROCESS_PENDING_COMPILE_CAP)
  if (report.pendingItems.length > pendings.length) {
    warnings.push(`总账未决项超过 ${PROCESS_PENDING_COMPILE_CAP} 条，只编入前 ${PROCESS_PENDING_COMPILE_CAP} 条`)
  }
  for (const p of pendings) {
    entries.push({
      key: `ledger-pending:${p.id}`,
      topic: '未决挂账',
      title: p.id,
      text: `${p.id}：${p.item}（提出处：${p.origin}；回看日：${p.reviewBy}${p.overdue ? '，已逾期' : ''}）`,
      kind: 'pending',
      evidenceLevel: 'observation',
      lineageKey: 'absorption-ledger',
      ownerTag: p.owner,
      sourceRef: p.anchor,
    })
  }
  for (const debt of report.debtItems) {
    entries.push({
      key: `qgate-debt:${debt.id}`,
      topic: '未决技术债',
      title: debt.id,
      text: `${debt.id}（负责人：${debt.owner ?? '待认领'}）：${debt.description}`,
      kind: 'pending',
      evidenceLevel: 'observation',
      lineageKey: 'qgate-debt',
      ownerTag: debt.owner,
      sourceRef: debt.anchor,
    })
  }
  return entries
}

router.get('/compile-status', (ctx) => {
  const actor = actorOf(ctx)
  if (!actor) return
  const name = queryStr(ctx.query.name) ?? ''
  try {
    ok(ctx, { status: readCompileStatus(actor.id, name) })
  } catch {
    ok(ctx, { status: { available: false, name, pages: [] } })
  }
})

router.post('/compile', async (ctx) => {
  const actor = actorOf(ctx)
  if (!actor) return
  const body = bodyOf<Record<string, unknown>>(ctx)
  // 客户端传 ownerNamespace / targetDir / to 一律被 unknown_fields 拒绝：目标目录只能由服务端按身份拼。
  const extra = unknownKeys(body, ['name', 'profile', 'teamKey', 'instruction', 'withIndex'])
  if (extra.length) {
    fail(ctx, 400, '请求体含未支持的字段（目标目录由服务端按身份确定）', { code: 'unknown_fields', problems: extra })
    return
  }
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  const profile = body.profile === 'team-playbook' ? 'team-playbook' : body.profile === 'project-wiki' ? 'project-wiki' : null
  if (!profile) {
    fail(ctx, 400, 'profile 只能是 project-wiki 或 team-playbook', { code: 'invalid_profile' })
    return
  }
  const teamKey = typeof body.teamKey === 'string' ? body.teamKey.trim() : ''
  if (!teamKey || !canUseTeamKey(rawUser(ctx), teamKey, localOperatorOn())) {
    fail(ctx, 403, '无权读取该团队空间的共享上下文用于编译', { code: 'team_forbidden' })
    return
  }
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(name)) {
    fail(ctx, 400, '编译名称须为 1..64 位字母、数字、下划线或连字符', { code: 'invalid_name' })
    return
  }
  if (body.instruction !== undefined && (typeof body.instruction !== 'string' || body.instruction.length > 2000)) {
    fail(ctx, 400, 'instruction 须为不超过 2000 字的字符串', { code: 'invalid_instruction' })
    return
  }
  const instruction = typeof body.instruction === 'string' ? body.instruction : ''
  const warnings: string[] = []
  try {
    const entries = compileEntriesForTeam(teamKey, warnings)
    const result = await runCompile({
      ownerNamespace: actor.id,
      name,
      profile: profile as CompileProfile,
      teamKey,
      instruction,
      ...(typeof body.withIndex === 'boolean' ? { withIndex: body.withIndex } : {}),
      root: currentRepoRoot(),
      entries,
      allowedExtraRoots: [constraintStoreDir()],
    })
    ok(ctx, { result, warnings })
  } catch (e) {
    const err = e as { code?: unknown; rejectCode?: unknown; page?: unknown } | null
    const code = typeof err?.code === 'string' ? err.code : ''
    // 按白名单错误码如实区分「人工保护拒绝已回滚」「写盘失败已回滚」「回滚未完成」与「基线损坏拒绝」（P1-6/P2-5）
    if (code === 'compile_page_rejected') {
      const rejectCode = typeof err?.rejectCode === 'string' ? err.rejectCode : 'page_rejected'
      const rawPage = typeof err?.page === 'string' ? err.page : ''
      const safePage = rawPage && !rawPage.includes('..') && !rawPage.startsWith('/') && rawPage.length <= 200 ? rawPage : ''
      fail(ctx, 409, '编译被拒绝：页面人工结论或冲突尾注保护校验未通过（原有产物与基线已回滚不变）', {
        code: 'compile_page_rejected',
        problems: [rejectCode, ...(safePage ? [`页面：${safePage}`] : [])],
      })
      return
    }
    if (code === 'compile_rollback_failed') {
      fail(ctx, 500, '编译失败且回滚未完全完成，产物目录可能处于不一致状态，请人工核查后再编译', { code: 'compile_rollback_failed' })
      return
    }
    if (code === 'compile_write_rolled_back') {
      fail(ctx, 500, '编译写盘失败，已回滚到跑前状态', { code: 'compile_write_rolled_back' })
      return
    }
    if (code === 'baseline-unreadable') {
      fail(ctx, 500, '编译基线文件损坏，已拒绝重算以保护人工结论页', { code: 'baseline_unreadable' })
      return
    }
    fail(ctx, 500, '编译失败（存储不可读或未预期异常）', { code: 'compile_failed' })
  }
})

// ---- 协作约定候选卡（超管双闸）与 14 天冷启动盘点 dry-run ----

router.post('/conventions/install', async (ctx) => {
  if (denyUnlessSuperAdmin(ctx, '安装协作约定候选卡须 super_admin 权限')) {
    return
  }
  try {
    const result = installConventionDrafts()
    ok(ctx, { result, note: '候选卡均为默认停用；请在约束卡面板审阅修改后手动启用，启用后才进入派单简报。' })
  } catch {
    fail(ctx, 500, '约定候选卡安装失败：约束库或弃用记录不可读/已损坏', { code: 'convention_install_failed' })
  }
})

router.post('/conventions/dismiss', async (ctx) => {
  if (denyUnlessSuperAdmin(ctx, '弃用协作约定候选卡须 super_admin 权限')) {
    return
  }
  const body = bodyOf<Record<string, unknown>>(ctx)
  const id = typeof body.id === 'string' ? body.id.trim() : ''
  if (!id) {
    fail(ctx, 400, 'id 必填', { code: 'invalid_id' })
    return
  }
  try {
    ok(ctx, dismissConventionDraft(id))
  } catch (e) {
    replyError(ctx, e, 500, 'convention_dismiss_failed', '弃用失败')
  }
})

function sanitizeCandidates(raw: unknown): RecentWorkCandidate[] | null {
  if (!Array.isArray(raw)) return null
  if (raw.length > 500) return null
  const out: RecentWorkCandidate[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null
    const o = item as Record<string, unknown>
    const kind = o.kind === 'session' || o.kind === 'doc' || o.kind === 'memory' ? o.kind : null
    if (!kind || typeof o.id !== 'string' || !o.id.trim() || typeof o.sourceRef !== 'string' || !o.sourceRef.trim()) return null
    if (typeof o.title !== 'string' || typeof o.updatedAtMs !== 'number' || typeof o.sizeBytes !== 'number') return null
    if (typeof o.hasSecret !== 'boolean' || typeof o.isDraftOrProcess !== 'boolean') return null
    out.push({
      id: o.id.trim(),
      title: o.title.slice(0, 200),
      updatedAtMs: o.updatedAtMs,
      sizeBytes: o.sizeBytes,
      kind,
      hasSecret: o.hasSecret,
      isDraftOrProcess: o.isDraftOrProcess,
      ...(typeof o.explicitPrivate === 'boolean' ? { explicitPrivate: o.explicitPrivate } : {}),
      sourceRef: o.sourceRef.slice(0, 300),
    })
  }
  return out
}

function defaultRepoDocCandidates(nowMs: number): RecentWorkCandidate[] {
  const specsDir = join(currentRepoRoot(), 'docs', 'superpowers', 'specs')
  let names: string[] = []
  try {
    names = readdirSync(specsDir).filter((n) => n.endsWith('.md')).sort()
  } catch {
    return []
  }
  const out: RecentWorkCandidate[] = []
  for (const n of names) {
    const abs = join(specsDir, n)
    try {
      const st = statSync(abs)
      if (!st.isFile() || nowMs - st.mtimeMs > 90 * 86_400_000) continue
      // 只在大小未超 20MB 时读文件扫密钥形态；超大文件直接标 false 交由规则判 too-large（无需读内容）
      const tooBig = st.size > 20 * 1024 * 1024
      const hasSecret = tooBig ? false : findSecretRisks(readFileSync(abs, 'utf8')).length > 0
      const firstLine = tooBig ? '' : (readFileSync(abs, 'utf8').split(/\r?\n/).find((l) => l.startsWith('# ')) ?? '')
      out.push({
        id: `spec:${n}`,
        title: (firstLine ? firstLine.slice(2).trim() : n).slice(0, 120),
        updatedAtMs: st.mtimeMs,
        sizeBytes: st.size,
        kind: 'doc',
        hasSecret,
        isDraftOrProcess: false,
        sourceRef: `docs/superpowers/specs/${n}`,
      })
    } catch {
      continue
    }
  }
  return out
}

router.post('/onboarding/preview', async (ctx) => {
  const actor = actorOf(ctx)
  if (!actor) return
  const body = bodyOf<Record<string, unknown>>(ctx)
  const extra = unknownKeys(body, ['days', 'maxItems', 'candidates'])
  if (extra.length) {
    fail(ctx, 400, '请求体含未支持的字段', { code: 'unknown_fields', problems: extra })
    return
  }
  const days = body.days === undefined ? 14 : Number(body.days)
  const maxItems = body.maxItems === undefined ? 50 : Number(body.maxItems)
  if (!Number.isInteger(days) || days < 1 || days > 90 || !Number.isInteger(maxItems) || maxItems < 1 || maxItems > 500) {
    fail(ctx, 400, 'days 须为 1..90 整数、maxItems 须为 1..500 整数', { code: 'invalid_params' })
    return
  }
  let items: RecentWorkCandidate[]
  if (body.candidates !== undefined) {
    const parsed = sanitizeCandidates(body.candidates)
    if (!parsed) {
      fail(ctx, 400, 'candidates 数组格式不合法或超过 500 条', { code: 'invalid_candidates' })
      return
    }
    items = parsed
  } else {
    items = defaultRepoDocCandidates(Date.now())
  }
  const plan = planRecentWorkImport({ items, nowMs: Date.now(), windowDays: days, maxItems })
  ok(ctx, { plan, dryRun: true, note: '本次仅为只读盘点预演，未写入任何个人记忆库、共享池或文件目录；共享候选须本人确认后才会公开。' })
})

export const contextShareRoutes = router
