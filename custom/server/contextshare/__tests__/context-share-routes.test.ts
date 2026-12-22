// context-share 子路由端到端 HTTP 与平台政策守卫测试（2026-12-22 L058）。
// 真 Koa + @koa/bodyparser + enforcePlatformRoutePolicy + 监听 127.0.0.1 随机端口 fetch；
// 所有存储、约束卡目录、仓根与临时目录都指向 mkdtemp 隔离目录，绝不写真实 home 与真仓文档。
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer, type Server } from 'node:http'
import { platformRoutePolicies } from '../../../../registries/server/platform-route-policy'
import { enforcePlatformRoutePolicy } from '../../platform/authz/route-guard'
import { listConstraintCards } from '../../constraints/constraint-store'

let dir = ''
let server: Server | undefined
let baseUrl = ''
const ENV_KEYS = [
  'CONTEXT_SHARE_STORE',
  'CONSTRAINT_STORE',
  'HERMES_WEB_UI_HOME',
  'OVERLAY_REPO_ROOT',
  'AISTUDIO_LOCAL_OPERATOR',
  'GOVERNANCE_CONFLICT_INBOX',
] as const
let envBackup: Record<string, string | undefined> = {}

const USERS: Record<string, { id: number | string; username: string; role: string; status: string; profiles: string[] }> = {
  alice: { id: 'u-alice', username: 'alice', role: 'user', status: 'active', profiles: ['team-a'] },
  bob: { id: 'u-bob', username: 'bob', role: 'user', status: 'active', profiles: ['team-b'] },
  admin: { id: 'u-admin', username: 'rootadmin', role: 'super_admin', status: 'active', profiles: [] },
}

async function call(
  who: 'alice' | 'bob' | 'admin' | 'anon',
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; text: string; json: Record<string, unknown> }> {
  const headers: Record<string, string> = {}
  if (who !== 'anon') headers['x-test-user'] = who
  if (body !== undefined) headers['content-type'] = 'application/json'
  const res = await fetch(`${baseUrl}${path}`, { method, headers, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) })
  const text = await res.text()
  let json: Record<string, unknown> = {}
  try {
    json = JSON.parse(text) as Record<string, unknown>
  } catch {
    json = {}
  }
  return { status: res.status, text, json }
}

function collectMdFiles(root: string): string[] {
  if (!existsSync(root)) return []
  const out: string[] = []
  for (const name of readdirSync(root)) {
    const abs = join(root, name)
    if (name.startsWith('.')) continue
    const st = statSyncSafe(abs)
    if (st === 'dir') out.push(...collectMdFiles(abs))
    else if (name.endsWith('.md')) out.push(abs)
  }
  return out.sort()
}

function statSyncSafe(p: string): 'file' | 'dir' | 'other' {
  try {
    const { statSync } = require('node:fs') as typeof import('node:fs')
    const st = statSync(p)
    return st.isDirectory() ? 'dir' : st.isFile() ? 'file' : 'other'
  } catch {
    return 'other'
  }
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ctxshare-routes-'))
  envBackup = {}
  for (const k of ENV_KEYS) envBackup[k] = process.env[k]
  process.env.CONTEXT_SHARE_STORE = join(dir, 'ctxstore')
  process.env.CONSTRAINT_STORE = join(dir, 'constraints')
  process.env.HERMES_WEB_UI_HOME = join(dir, 'webui')
  process.env.OVERLAY_REPO_ROOT = join(dir, 'repo')
  process.env.GOVERNANCE_CONFLICT_INBOX = join(dir, 'conflict-inbox.jsonl')
  delete process.env.AISTUDIO_LOCAL_OPERATOR

  // 造一个迷你公开仓根：两份带「决策记录」的规格、一个总账挂账表、一条未结 debt（带 owner）
  const specsDir = join(dir, 'repo', 'docs', 'superpowers', 'specs')
  mkdirSync(specsDir, { recursive: true })
  writeFileSync(join(specsDir, '2026-12-01-demo-a.md'),
    '# Demo A\n\n> 状态：已合并\n\n## 变更\n\n做导入。\n\n## 决策记录\n\n| 编号 | 决策 | 依据 | 代价与备选 |\n|---|---|---|---|\n| D1 | 单次上限 500 行 | 门店老机器内存有限 | 不限行（否决：容易拖垮收银） |\n')
  mkdirSync(join(dir, 'repo', 'team', 'shared', 'research'), { recursive: true })
  writeFileSync(join(dir, 'repo', 'team', 'shared', 'research', 'absorption-ledger.md'),
    '# 吸收总账\n\n## 二、记档待定\n\n| 编号 | 提出处 | 事项 | 回看日 | 处置 |\n|---|---|---|---|---|\n| P999 | L999 | 是否接入外部托管库 | 2026-12-01 | 记档待定 |\n')
  mkdirSync(join(dir, 'repo', '.qgate', 'registers'), { recursive: true })
  writeFileSync(join(dir, 'repo', '.qgate', 'registers', 'debt.json'), JSON.stringify([
    { id: 'N39-9', description: '治理链超时未修', owner: '张三', status: 'open' },
  ], null, 2))

  const Koa = (await import('koa')).default
  const { default: bodyParser } = await import('@koa/bodyparser')
  const { contextShareRoutes } = await import('../context-share-controller')
  const { default: Router } = await import('@koa/router')
  // 与 harness-controller 完全一致的挂载方式：父 /api/harness 下 router.use('/context-share', ...)
  const mountRouter = new Router({ prefix: '/api/harness' })
  mountRouter.use('/context-share', contextShareRoutes.routes(), contextShareRoutes.allowedMethods())
  const app = new Koa()
  app.use(async (ctx, next) => {
    const who = ctx.get('x-test-user')
    if (who && USERS[who]) {
      ctx.state.user = USERS[who]
    }
    await next()
  })
  app.use(bodyParser())
  app.use(enforcePlatformRoutePolicy([mountRouter], platformRoutePolicies))
  app.use(mountRouter.routes(), mountRouter.allowedMethods())
  server = createServer(app.callback())
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r))
  baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})

afterEach(async () => {
  if (server) await new Promise<void>((r) => server!.close(() => r()))
  server = undefined
  for (const k of ENV_KEYS) {
    if (envBackup[k] === undefined) delete process.env[k]
    else process.env[k] = envBackup[k]!
  }
  rmSync(dir, { recursive: true, force: true })
})

describe('context-share HTTP 与平台政策守卫', () => {
  it('子路由已挂进 harnessRoutes 完整栈且路径不叠写前缀', async () => {
    const { harnessRoutes } = await import('../../harness/harness-controller')
    const paths = harnessRoutes.stack.map((l) => String(l.path)).filter((p) => p.includes('context-share'))
    expect(paths).toContain('/api/harness/context-share/pool')
    expect(paths).toContain('/api/harness/context-share/pool/:id/share')
    expect(paths.every((p) => p === '/api/harness/context-share' || p.startsWith('/api/harness/context-share/'))).toBe(true)
    expect(paths.some((p) => p.includes('/api/harness/context-share/api/'))).toBe(false)
  })

  it('未登录读写均被平台政策层拦截（401）', async () => {
    const g = await call('anon', 'GET', '/api/harness/context-share/pool')
    const w = await call('anon', 'POST', '/api/harness/context-share/pool', { kind: 'fact', text: 'x', sourceRef: 's' })
    expect(g.status).toBe(401)
    expect(w.status).toBe(401)
  })

  it('创建恒私有、拒绝直接建共享与未知字段；本人显式共享走脱敏；他人含超管均读不到私有原文也不能代共享', async () => {
    const privText = 'PRIVATE_RAW_NOTE_7711'
    const create = await call('alice', 'POST', '/api/harness/context-share/pool', {
      kind: 'experience',
      text: `${privText} 联系电话 13812345678`,
      sourceRef: 'session:s-1',
    })
    expect(create.status).toBe(201)
    const item = create.json.item as { id: string; visibility: string }
    expect(item.visibility).toBe('private')

    const directShared = await call('alice', 'POST', '/api/harness/context-share/pool', {
      kind: 'fact', text: '想直接建共享', sourceRef: 's', visibility: 'shared',
    })
    expect(directShared.status).toBe(400)
    expect(directShared.json.code).toBe('must_create_private')

    // 共享前本人 share：含密钥先 422 且响应不含密钥原值
    const secret = 'sk-1234567890abcdefghijklmnopqrst'
    const shareSecret = await call('alice', 'POST', '/api/harness/context-share/pool', { kind: 'fact', text: `key=${secret}`, sourceRef: 's2' })
    const sid = (shareSecret.json.item as { id: string }).id
    const shFail = await call('alice', 'POST', `/api/harness/context-share/pool/${sid}/share`, { teamKey: 'team-a' })
    expect(shFail.status).toBe(422)
    expect(shFail.json.code).toBe('secret_in_text')
    expect(shFail.text).not.toContain(secret)

    // bob（只有 team-b 权限）共享到 team-a → 403 team_forbidden
    const bobForbiddenTeam = await call('bob', 'POST', `/api/harness/context-share/pool/${item.id}/share`, { teamKey: 'team-a' })
    expect(bobForbiddenTeam.status).toBe(403)
    expect(bobForbiddenTeam.json.code).toBe('team_forbidden')

    // 超管代 alice 共享 alice 的私有条目 → 403 not_item_owner
    const adminShareOthers = await call('admin', 'POST', `/api/harness/context-share/pool/${item.id}/share`, { teamKey: 'team-a' })
    expect(adminShareOthers.status).toBe(403)
    expect(adminShareOthers.json.code).toBe('not_item_owner')

    // 本人正常共享：共享副本手机号掩码，但本人私有原文 text 不变
    const okShare = await call('alice', 'POST', `/api/harness/context-share/pool/${item.id}/share`, { teamKey: 'team-a' })
    expect(okShare.status).toBe(200)
    const sharedItem = okShare.json.item as { text: string; sharedText: string; visibility: string }
    expect(sharedItem.visibility).toBe('shared')
    expect(sharedItem.sharedText).toContain('***')
    expect(sharedItem.sharedText).not.toContain('13812345678')
    expect(sharedItem.text).toContain('13812345678')

    // bob 以 team=all 查询：能看到 alice 共享副本（脱敏后），但拿不到第二条纯私有暗号
    const bobOwnPrivate = await call('bob', 'POST', '/api/harness/context-share/pool', { kind: 'note', text: 'BOB_ONLY_CANARY', sourceRef: 'b' })
    expect(bobOwnPrivate.status).toBe(201)
    const bobView = await call('bob', 'GET', '/api/harness/context-share/pool?visibilityScope=all&limit=100')
    expect(bobView.status).toBe(200)
    // all = 本人全部（含 Bob 自己的私有笔记）∪ 团队共享，但绝不含 Alice 未共享的私有原文或手机号
    expect(bobView.text).toContain('BOB_ONLY_CANARY')
    expect(bobView.text).not.toContain('13812345678')
    expect(bobView.text).not.toContain('ALICE_NEVER_SHARED_CANARY_9988')

    // alice 再建一条绝不共享的纯私有暗号，验证 admin 的 all/team 与编译产物均读不到
    const onlyPrivate = await call('alice', 'POST', '/api/harness/context-share/pool', {
      kind: 'note', text: 'ALICE_NEVER_SHARED_CANARY_9988', sourceRef: 'private:only',
    })
    expect(onlyPrivate.status).toBe(201)
    const adminAll = await call('admin', 'GET', '/api/harness/context-share/pool?visibilityScope=all&limit=200')
    expect(adminAll.text).not.toContain('ALICE_NEVER_SHARED_CANARY_9988')
    expect(adminAll.text).not.toContain('13812345678') // 非属主看不到脱敏前原文里的手机号

    // bob 查询未授权 team-a → 403
    const bobTeamA = await call('bob', 'GET', '/api/harness/context-share/pool?visibilityScope=team&teamKey=team-a')
    expect(bobTeamA.status).toBe(403)
    expect(bobTeamA.json.code).toBe('team_forbidden')
  })

  it('编译只入共享源（私有暗号零泄漏）、二次 noop 零写、撤回后重编译退出活跃索引，输出目录按人隔离', async () => {
    // 造一个公开源锚点文件（在 allowedRoots 的 repo 内，pool.json 也在 store 内可核）
    const note = await call('alice', 'POST', '/api/harness/context-share/pool', {
      kind: 'experience', text: '批量导入前先把条码列设成文本格式', sourceRef: 'ticket:11',
    })
    const itemId = (note.json.item as { id: string }).id
    await call('alice', 'POST', `/api/harness/context-share/pool/${itemId}/share`, { teamKey: 'team-a' })
    await call('alice', 'POST', '/api/harness/context-share/pool', {
      kind: 'note', text: 'NEVER_IN_COMPILE_CANARY_12345', sourceRef: 'private',
    })

    // 客户端试图指定输出目录或他人命名空间 → 400 unknown_fields
    const badTarget = await call('alice', 'POST', '/api/harness/context-share/compile', {
      name: 'wiki', profile: 'project-wiki', teamKey: 'team-a', targetDir: '/tmp/evil',
    })
    expect(badTarget.status).toBe(400)
    expect(badTarget.json.code).toBe('unknown_fields')

    const c1 = await call('alice', 'POST', '/api/harness/context-share/compile', { name: 'wiki', profile: 'project-wiki', teamKey: 'team-a' })
    expect(c1.status).toBe(200)
    expect((c1.json.result as { mode: string }).mode).toBe('initial')

    // 产物与基线均不含私有暗号
    const aliceOutDir = join(process.env.CONTEXT_SHARE_STORE!, 'outputs', 'u-alice', 'wiki')
    const mdFiles = collectMdFiles(aliceOutDir)
    expect(mdFiles.length).toBeGreaterThan(0)
    const allContent = mdFiles.map((f) => readFileSync(f, 'utf8')).join('\n')
    expect(allContent).toContain('批量导入前先把条码列设成文本格式')
    expect(allContent).not.toContain('NEVER_IN_COMPILE_CANARY_12345')
    const baselineFiles = collectMdFiles(join(process.env.CONTEXT_SHARE_STORE!, 'baselines'))
    expect(baselineFiles).toHaveLength(0)

    const c2 = await call('alice', 'POST', '/api/harness/context-share/compile', { name: 'wiki', profile: 'project-wiki', teamKey: 'team-a' })
    expect(c2.status).toBe(200)
    expect((c2.json.result as { mode: string }).mode).toBe('noop')

    // 本人撤回共享 → 第三次编译退出活跃 index
    const un = await call('alice', 'POST', `/api/harness/context-share/pool/${itemId}/unshare`, {})
    expect(un.status).toBe(200)
    const c3 = await call('alice', 'POST', '/api/harness/context-share/compile', { name: 'wiki', profile: 'project-wiki', teamKey: 'team-a' })
    expect(c3.status).toBe(200)
    expect((c3.json.result as { mode: string }).mode).not.toBe('noop')
    const afterUnshare = collectMdFiles(aliceOutDir)
      .filter((f) => !f.includes(`${'/'}_preserved${'/'}`))
      .map((f) => readFileSync(f, 'utf8'))
      .join('\n')
    expect(afterUnshare).not.toContain('批量导入前先把条码列设成文本格式')

    // 他人读不到 alice 的编译基线状态
    const bobStatus = await call('bob', 'GET', '/api/harness/context-share/compile-status?name=wiki')
    expect(bobStatus.status).toBe(200)
    expect((bobStatus.json.status as { available: boolean }).available).toBe(false)
  })

  it('约定安装限超管、默认停用、幂等；弃用接口保护已启用卡与非约定卡', async () => {
    const forbidden = await call('alice', 'POST', '/api/harness/context-share/conventions/install', {})
    expect(forbidden.status).toBe(403)

    const r1 = await call('admin', 'POST', '/api/harness/context-share/conventions/install', {})
    expect(r1.status).toBe(200)
    const res1 = r1.json.result as { installed: number; enabled: boolean; createdIds: string[] }
    expect(res1.installed).toBe(4)
    expect(res1.enabled).toBe(false)
    const allCards = listConstraintCards()
    expect(allCards).toHaveLength(4)
    expect(allCards.every((c) => !c.enabled)).toBe(true)

    const r2 = await call('admin', 'POST', '/api/harness/context-share/conventions/install', {})
    expect((r2.json.result as { installed: number; skippedExisting: number }).installed).toBe(0)
    expect((r2.json.result as { skippedExisting: number }).skippedExisting).toBe(4)

    // 启用第一张后再 dismiss → 409 保护
    const { updateConstraintCard } = await import('../../constraints/constraint-store')
    const first = allCards[0]!
    updateConstraintCard(first.id, { statement: first.statement, scope: first.scope, sourceAnchor: first.sourceAnchor, enabled: true })
    const dEnabled = await call('admin', 'POST', '/api/harness/context-share/conventions/dismiss', { id: first.id })
    expect(dEnabled.status).toBe(409)
    expect(dEnabled.json.code).toBe('convention_already_enabled')

    // 停用第二张后 dismiss 成功，再安装不复活那张
    const second = allCards[1]!
    const dOk = await call('admin', 'POST', '/api/harness/context-share/conventions/dismiss', { id: second.id })
    expect(dOk.status).toBe(200)
    const r3 = await call('admin', 'POST', '/api/harness/context-share/conventions/install', {})
    expect((r3.json.result as { skippedDismissed: number }).skippedDismissed).toBe(1)
    expect(listConstraintCards().some((c) => c.id === second.id)).toBe(false)
  })

  it('三层概览、过程只读索引与 14 天 dry-run 正常返回且 dry-run 零写池', async () => {
    const l = await call('alice', 'GET', '/api/harness/context-share/layers?visibilityScope=team')
    expect(l.status).toBe(200)
    expect(l.json.view).not.toBeNull()
    expect((l.json.view as { effectiveDetail: string }).effectiveDetail).toBe('overview')

    const p = await call('alice', 'GET', '/api/harness/context-share/process-index?limit=50')
    expect(p.status).toBe(200)
    const report = p.json.report as {
      available: boolean
      counts: { decisions: number; overduePendingItems: number }
      decisions: Array<{ decision: string; rejected: string[]; anchor: { path: string; line: number } }>
    }
    expect(report.available).toBe(true)
    expect(report.counts.decisions).toBeGreaterThanOrEqual(1)
    expect(report.decisions[0]!.rejected).toContain('容易拖垮收银')
    expect(report.counts.overduePendingItems).toBe(1)

    const candidates = [
      { id: 'c1', title: '我的偏好先给结论', updatedAtMs: Date.now() - 86400_000, sizeBytes: 100, kind: 'memory', hasSecret: false, isDraftOrProcess: false, sourceRef: 's1' },
      { id: 'c2', title: '会议草稿记录', updatedAtMs: Date.now() - 86400_000, sizeBytes: 100, kind: 'doc', hasSecret: false, isDraftOrProcess: true, sourceRef: 's2' },
      { id: 'c3', title: '疑似密钥文件', updatedAtMs: Date.now() - 86400_000, sizeBytes: 100, kind: 'doc', hasSecret: true, isDraftOrProcess: false, sourceRef: 's3' },
    ]
    const pre = await call('alice', 'POST', '/api/harness/context-share/onboarding/preview', { days: 14, candidates })
    expect(pre.status).toBe(200)
    expect(pre.json.dryRun).toBe(true)
    const plan = pre.json.plan as { byTarget: Record<string, number>; skippedByReason: Record<string, number> }
    expect(plan.byTarget['personal-memory']).toBe(1)
    expect(plan.byTarget['personal-resources']).toBe(1)
    expect(plan.skippedByReason['secret-risk']).toBe(1)
    expect(existsSync(join(process.env.CONTEXT_SHARE_STORE!, 'pool.json'))).toBe(false)
  })

  it('L2 原文锚点读取受控且内容对应真实行段；knownL0 相同时节流判定返回 noop', async () => {
    const c = await call('alice', 'POST', '/api/harness/context-share/pool', {
      kind: 'fact', text: 'L2 原文里的关键事实句子 FACT_IN_L2_BLOCK', sourceRef: 'file.md:9',
    })
    expect(c.status).toBe(201)
    const view1 = await call('alice', 'GET', '/api/harness/context-share/layers?visibilityScope=mine')
    expect(view1.status).toBe(200)
    const v = view1.json.view as { l0: string; l2Refs: Array<{ path: string; startLine: number; endLine: number }> }
    expect(v.l2Refs.length).toBe(1)
    expect(view1.json.refresh).toBeTruthy()

    const l2 = await call('alice', 'GET', '/api/harness/context-share/layers/l2?visibilityScope=mine&refIndex=0')
    expect(l2.status).toBe(200)
    const ex = l2.json.excerpt as { startLine: number; endLine: number; text: string }
    expect(ex.text).toContain('FACT_IN_L2_BLOCK')
    // 用真实 pool.json 的行独立复算服务端返回的切片行范围与内容一致
    const poolLines = readFileSync(join(process.env.CONTEXT_SHARE_STORE!, 'pool.json'), 'utf8').split(/\r?\n/)
    const expectedSlice = poolLines.slice(ex.startLine - 1, ex.endLine).join('\n')
    expect(ex.text).toBe(expectedSlice)

    const badIdx = await call('alice', 'GET', '/api/harness/context-share/layers/l2?visibilityScope=mine&refIndex=999')
    expect(badIdx.status).toBe(404)
    expect(badIdx.json.code).toBe('l2_ref_not_found')

    // 传回相同的 knownL0：L0 未变 → noop 且不丢 pending 计数
    const view2 = await call('alice', 'GET', `/api/harness/context-share/layers?visibilityScope=mine&knownL0=${encodeURIComponent(v.l0)}&pendingChanges=3`)
    expect(view2.status).toBe(200)
    const refresh = view2.json.refresh as { action: string; nextPendingChanges: number }
    expect(refresh.action).toBe('noop')
    expect(refresh.nextPendingChanges).toBe(3)

    // 客户端传任意文件路径参数不会生效：
    // 1) Alice 有可见条目，附带干扰 path=/etc/passwd 仍只按 refIndex 返回 pool.json 对应行段
    const aliceTryPath = await call('alice', 'GET', '/api/harness/context-share/layers/l2?visibilityScope=mine&path=/etc/passwd&refIndex=0')
    expect(aliceTryPath.status).toBe(200)
    expect((aliceTryPath.json.excerpt as { path: string }).path).not.toContain('/etc/passwd')
    expect(aliceTryPath.text).not.toContain('root:')
    // 2) Bob 没有任何可见条目，传 refIndex=0 也是 404，绝不会读到 Alice 的私有锚点或系统文件
    const bobTryPath = await call('bob', 'GET', '/api/harness/context-share/layers/l2?visibilityScope=all&path=/etc/passwd&refIndex=0')
    expect(bobTryPath.status).toBe(404)
    expect(bobTryPath.text).not.toContain('FACT_IN_L2_BLOCK')
  })
})
