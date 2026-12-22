// 独立蓝军审查发现项的逐条回归测试（L058）：每条先能复现原缺陷，再在修复后通过。
// 覆盖 P0-1、P1-1..P1-6 与审查列出的 P2-1..P2-12 中服务端相关项及 P3 边界；客户端 P2-12 在 context-share-section.test.ts。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
const fsCounter = vi.hoisted(() => ({ poolReads: 0 }))
vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>()
  const wrapped = (...args: unknown[]): unknown => {
    const p = args[0]
    if (typeof p === 'string' && p.endsWith('pool.json')) fsCounter.poolReads += 1
    return (actual.readFileSync as (...a: unknown[]) => unknown)(...args)
  }
  return { ...actual, readFileSync: wrapped, default: { ...actual, readFileSync: wrapped } }
})
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer, type Server } from 'node:http'
import yaml from 'js-yaml'
import { platformRoutePolicies } from '../../../../registries/server/platform-route-policy'
import { enforcePlatformRoutePolicy } from '../../platform/authz/route-guard'
import { atomicWriteJson } from '../store'
import { sanitizeSharedText, findSecretRisks } from '../share-safety'
import { canUseTeamKey, filterByVisibility, viewerContextOf } from '../pool'
import { createPrivateItem, shareItem, listPoolItems } from '../pool-store'
import { namespaceDirOf } from '../namespace-guard'
import { HUMAN_FIX_PLAN, HUMAN_RESOLUTION_BASIS, hasHumanRecords, mergeProtectedConflicts, prepareContextPage, serializeConflictsTrailer } from '../conflict-contract'
import { resolveClaims } from '../claim-resolution'
import { readL2Excerpt } from '../layers'
import { compileOutputDir, runCompile } from '../compile-runner'
import { compileProjectWiki } from '../wiki-compiler'
import { compileTeamPlaybook } from '../playbook-compiler'
import { parseDebtRegister, parseLedgerPending, parseSpecDecisions, collectProcessIndex } from '../process-index'
import type { CompileSourceEntry, ContextConflict, ContextItem, SourceAnchor } from '../types'

let dir = ''
let server: Server | undefined
let baseUrl = ''
const ENV_KEYS = ['CONTEXT_SHARE_STORE', 'CONSTRAINT_STORE', 'HERMES_WEB_UI_HOME', 'OVERLAY_REPO_ROOT', 'AISTUDIO_LOCAL_OPERATOR', 'GOVERNANCE_CONFLICT_INBOX'] as const
let envBackup: Record<string, string | undefined> = {}

const USERS: Record<string, { id: string; username: string; role: string; status?: string; profiles?: string[] }> = {
  alice: { id: 'u-alice', username: 'alice', role: 'user', profiles: ['team-a'] },
  bob: { id: 'u-bob', username: 'bob', role: 'user', profiles: ['team-a'] },
  carol: { id: 'u-carol', username: 'carol', role: 'user', profiles: ['team-c'] },
  admin: { id: 'u-admin', username: 'rootadmin', role: 'super_admin' },
}

async function call(who: string, method: string, path: string, body?: unknown) {
  const headers: Record<string, string> = {}
  if (USERS[who]) headers['x-test-user'] = who
  if (body !== undefined) headers['content-type'] = 'application/json'
  const res = await fetch(`${baseUrl}${path}`, { method, headers, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) })
  const text = await res.text()
  let json: Record<string, unknown> = {}
  try { json = JSON.parse(text) as Record<string, unknown> } catch { json = {} }
  return { status: res.status, text, json }
}

function mdFilesUnder(root: string): string[] {
  if (!existsSync(root)) return []
  const out: string[] = []
  for (const n of readdirSync(root)) {
    if (n.startsWith('.')) continue
    const abs = join(root, n)
    const st = statSync(abs)
    if (st.isDirectory()) out.push(...mdFilesUnder(abs))
    else if (n.endsWith('.md')) out.push(abs)
  }
  return out.sort()
}

function frontmatterOf(md: string): Record<string, unknown> {
  const m = md.match(/^---\n([\s\S]*?)\n---/)
  expect(m).not.toBeNull()
  return yaml.load(m![1]!) as Record<string, unknown>
}

function sampleAnchor(): SourceAnchor {
  // 使用仓内确定存在的 package.json 第 2 行作为坏样本之外的实锚，或 tmp 文件在专用测试里建
  return { path: 'package.json', line: 1 }
}

function entry(over: Partial<CompileSourceEntry> = {}): CompileSourceEntry {
  return {
    key: 'e1',
    topic: '通用',
    title: '标题',
    text: '内容',
    kind: 'pool',
    evidenceLevel: 'observation',
    lineageKey: 'fam1',
    sourceRef: sampleAnchor(),
    ...over,
  }
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ctxshare-rev-'))
  envBackup = {}
  for (const k of ENV_KEYS) envBackup[k] = process.env[k]
  process.env.CONTEXT_SHARE_STORE = join(dir, 'ctxstore')
  process.env.CONSTRAINT_STORE = join(dir, 'constraints')
  process.env.HERMES_WEB_UI_HOME = join(dir, 'webui')
  process.env.OVERLAY_REPO_ROOT = join(dir, 'repo')
  delete process.env.AISTUDIO_LOCAL_OPERATOR

  mkdirSync(join(dir, 'repo', 'docs', 'superpowers', 'specs'), { recursive: true })
  writeFileSync(join(dir, 'repo', 'package.json'), JSON.stringify({ name: 'aistudio-fixture', private: true }, null, 2) + '\n')
  writeFileSync(join(dir, 'repo', 'src.md'), '第一行说明文字\n第二行关键事实 FACT_LINE_TWO\n第三行补充说明\n')

  const Koa = (await import('koa')).default
  const { default: bodyParser } = await import('@koa/bodyparser')
  const { contextShareRoutes } = await import('../context-share-controller')
  const { default: Router } = await import('@koa/router')
  const mountRouter = new Router({ prefix: '/api/harness' })
  mountRouter.use('/context-share', contextShareRoutes.routes(), contextShareRoutes.allowedMethods())
  const app = new Koa()
  app.use(async (ctx, next) => {
    const who = ctx.get('x-test-user')
    if (who && USERS[who]) ctx.state.user = USERS[who]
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
  vi.restoreAllMocks()
  if (server) await new Promise<void>((r) => server!.close(() => r()))
  server = undefined
  for (const k of ENV_KEYS) {
    if (envBackup[k] === undefined) delete process.env[k]
    else process.env[k] = envBackup[k]!
  }
  rmSync(dir, { recursive: true, force: true })
})

describe('蓝军审查 P0 与 P1 回归', () => {
  it('P0-1 非属主读共享条目 L2 只得到 sharedText 脱敏投影，绝无未掩码手机号/邮箱与绝对路径', async () => {
    const rawText = '联系 13812345678 或 a.p@corp.cn 讨论方案'
    const c = await call('alice', 'POST', '/api/harness/context-share/pool', { kind: 'note', text: rawText, sourceRef: 'src-a' })
    const id = (c.json.item as { id: string }).id
    const sh = await call('alice', 'POST', `/api/harness/context-share/pool/${id}/share`, { teamKey: 'team-a' })
    expect(sh.status).toBe(200)
    const sharedText = (sh.json.item as { sharedText: string }).sharedText
    expect(sharedText).toContain('***')
    expect(sharedText).not.toContain('13812345678')

    // 同 team-a 非属主 bob 正常点 L2
    const view = await call('bob', 'GET', '/api/harness/context-share/layers?visibilityScope=team')
    expect(view.status).toBe(200)
    expect(view.text).not.toContain('13812345678')
    const l2 = await call('bob', 'GET', '/api/harness/context-share/layers/l2?visibilityScope=team&refIndex=0')
    expect(l2.status).toBe(200)
    const ex = l2.json.excerpt as { text: string; path: string }
    expect(ex.text).toBe(sharedText)
    expect(l2.text).not.toContain('13812345678')
    expect(l2.text).not.toContain('a.p@corp.cn')
    expect(ex.path).not.toContain('/tmp/')
    expect(ex.path).not.toContain('pool.json')
  })

  it('P1-1 /layers 与 /layers/l2 对 pool.json 的磁盘读取每次请求不超过 1 次（防 O(N²) 阻塞事件循环）', async () => {
    const baseItem = createPrivateItem({ id: 'u-alice', username: 'alice', role: 'user' }, { kind: 'fact', text: '基准', sourceRef: 's' })
    const items: ContextItem[] = Array.from({ length: 300 }, (_, i) => ({
      ...baseItem,
      id: `ctx-${String(i + 1).padStart(5, '0')}`,
      text: `条目 ${i} 长文本 ` + '字'.repeat(1500),
      sharedText: `条目 ${i} 共享文本 ` + '字'.repeat(1500),
      visibility: 'shared',
      teamKey: 'team-a',
    }))
    atomicWriteJson(join(process.env.CONTEXT_SHARE_STORE!, 'pool.json'), { items, nextSeq: 301 }, { mode: 0o600 })

    for (const p of ['/api/harness/context-share/layers?visibilityScope=team', '/api/harness/context-share/layers/l2?visibilityScope=team&refIndex=0']) {
      fsCounter.poolReads = 0
      const r = await call('alice', 'GET', p)
      expect(r.status).toBe(200)
      expect(fsCounter.poolReads).toBeLessThanOrEqual(1)
    }
  })

  it('P1-2 每个外发字段单独携带密钥都各自被 422 拒绝（逐字段独立断言防交叉掩盖）', async () => {
    const secretVal = 'sk-proj-1234567890abcdefghijklmnopQRSTUVWXYZ'
    const secretFieldCases: Array<[string, unknown]> = [
      ['value', secretVal],
      ['subjectKey', 'password=SuperSecretPass777'],
      ['ownerTag', secretVal],
      ['lineageKey', secretVal],
    ]
    for (const [field, payloadVal] of secretFieldCases) {
      const c = await call('alice', 'POST', '/api/harness/context-share/pool', {
        kind: 'fact', text: '干净正文无密钥', sourceRef: 'clean-src', [field]: payloadVal,
      })
      expect(c.status, field).toBe(201)
      const id = (c.json.item as { id: string }).id
      const sh = await call('alice', 'POST', `/api/harness/context-share/pool/${id}/share`, { teamKey: 'team-a' })
      expect(sh.status, field).toBe(422)
      expect(sh.json.code, field).toBe('secret_in_text')
      expect(sh.text).not.toContain(secretVal)
      expect(sh.text).not.toContain('SuperSecretPass777')
      const items = await call('alice', 'GET', '/api/harness/context-share/pool?visibilityScope=mine&q=干净正文')
      const mineList = items.json.items as Array<{ id: string; visibility: string }>
      expect(mineList.find((x) => x.id === id)?.visibility, field).toBe('private')
    }

    // 直接调 shareItem 缺 user 上下文时 fail-closed
    const cleanItem = createPrivateItem({ id: 'u-alice', username: 'alice', role: 'user' }, { kind: 'fact', text: '干净条目供 store 测试', sourceRef: 's9' })
    expect(() => shareItem({ id: 'u-alice', username: 'alice', role: 'user' }, cleanItem.id, { teamKey: 'team-a', user: null })).toThrowError()

    // value 带手机号（非密钥）共享后，Bob 的 /pool 与编译产物均不含手机号原值
    const c2 = await call('alice', 'POST', '/api/harness/context-share/pool', {
      kind: 'fact', text: '联系方式见值字段', sourceRef: 's3', value: '拨打 13912345678 咨询', subjectKey: '客服联系',
    })
    const id2 = (c2.json.item as { id: string }).id
    const sh2 = await call('alice', 'POST', `/api/harness/context-share/pool/${id2}/share`, { teamKey: 'team-a' })
    expect(sh2.status).toBe(200)
    const bobPool = await call('bob', 'GET', '/api/harness/context-share/pool?visibilityScope=team')
    expect(bobPool.text).toContain('***')
    expect(bobPool.text).not.toContain('13912345678')
    const comp = await call('bob', 'POST', '/api/harness/context-share/compile', { name: 'piiwiki', profile: 'team-playbook', teamKey: 'team-a' })
    expect(comp.status).toBe(200)
    const outDir = (comp.json.result as { outputDir: string }).outputDir
    const allMd = mdFilesUnder(outDir).map((f) => readFileSync(f, 'utf8')).join('\n')
    expect(allMd.length).toBeGreaterThan(0)
    expect(allMd).not.toContain('13912345678')
  })

  it('P1-3 四类密钥绕过样本全部被拒，正常环境变量名与闭合占位符不误伤', () => {
    const bads = [
      'DB_PASSWORD=supersecret99',
      'export JWT_SECRET=mytoken999',
      'password=hunter2',
      'password=${DB_PASS}hunter99',
      'token: ABCDEF1234567890',
    ]
    for (const b of bads) {
      const r = sanitizeSharedText(b)
      expect(r.safe, b).toBe(false)
    }
    const goods = [
      'API_TOKEN=OPENAI_API_KEY',
      'password=${DB_PASSWORD}',
      'token = "${GITHUB_TOKEN}"',
      'secret = "STRIPE_SECRET_KEY"',
      'api_key = <YOUR_API_KEY>',
    ]
    for (const g of goods) {
      expect(sanitizeSharedText(g).safe, g).toBe(true)
    }
  })

  it('P1-4 同 match_text 两条不同人工记录 prepare 与 merge 都全数保留', () => {
    const mk = (reason: string, bt: number): ContextConflict => ({
      match_text: '锚点句A在这里。',
      problem_description: 'p',
      reason,
      severity: 'medium',
      state: 'fixed',
      begin_time: bt,
      fix_plan: HUMAN_FIX_PLAN,
      fix_time: bt + 10,
      resolution_basis: HUMAN_RESOLUTION_BASIS,
      conflict_type: 'human_conclusion',
      resolved_by: 'u',
      owner: null,
    })
    const md = `# t\n\n锚点句A在这里。\n\n${serializeConflictsTrailer([mk('第一次确认', 100), mk('第二次补充确认', 200)])}`
    const prep = prepareContextPage(md)
    expect(prep.success && prep.humanCount).toBe(2)
    const merged = mergeProtectedConflicts(md, '# t\n\n锚点句A在这里。\n', [], 300)
    expect(merged.success).toBe(true)
    expect(merged.success && merged.content.includes('第一次确认')).toBe(true)
    expect(merged.success && merged.content.includes('第二次补充确认')).toBe(true)
  })

  it('P1-5 noop 复跑不谎报未结冲突为 0；全坏锚输入记真实 skippedPages 且不产空内容页', async () => {
    const anchor: SourceAnchor = { path: join(process.env.OVERLAY_REPO_ROOT!, 'src.md'), line: 2 }
    const two: CompileSourceEntry[] = [
      entry({ key: 'a', topic: '超时', subjectKey: '超时阈值', value: '10m', text: '超时阈值建议 10m', sourceRef: anchor, lineageKey: 'l1' }),
      entry({ key: 'b', topic: '超时', subjectKey: '超时阈值', value: '30m', text: '超时阈值建议 30m', sourceRef: anchor, lineageKey: 'l2' }),
    ]
    const r1 = await runCompile({
      ownerNamespace: 'alice', name: 'noopconf', profile: 'team-playbook', teamKey: 'team-a',
      root: process.env.OVERLAY_REPO_ROOT!, entries: two, allowedExtraRoots: [process.env.OVERLAY_REPO_ROOT!],
    })
    expect(r1.mode).toBe('initial')
    expect(r1.unresolvedConflicts).toBeGreaterThanOrEqual(1)
    const r2 = await runCompile({
      ownerNamespace: 'alice', name: 'noopconf', profile: 'team-playbook', teamKey: 'team-a',
      root: process.env.OVERLAY_REPO_ROOT!, entries: two, allowedExtraRoots: [process.env.OVERLAY_REPO_ROOT!],
    })
    expect(r2.mode).toBe('noop')
    expect(r2.unresolvedConflicts).toBe(r1.unresolvedConflicts)

    // 单条坏锚条目：页因无有效来源不产出并记 skippedPages
    const badAnchorEntry = entry({ key: 'ghost', text: 'GHOST_TEXT', sourceRef: { path: join(process.env.OVERLAY_REPO_ROOT!, 'missing.md'), line: 99999 } })
    const r3 = await runCompile({
      ownerNamespace: 'alice', name: 'ghostonly', profile: 'project-wiki', teamKey: 'team-a',
      root: process.env.OVERLAY_REPO_ROOT!, entries: [badAnchorEntry], allowedExtraRoots: [process.env.OVERLAY_REPO_ROOT!],
    })
    expect(r3.droppedUnverifiedAnchor).toBe(1)
    expect(r3.pages).toEqual([])
    expect(r3.skippedPages).toBeGreaterThanOrEqual(1)
  })

  it('P1-6 写失败且回滚自身再失败时抛 compile_rollback_failed（不谎称已回滚），正常页拒绝抛 compile_page_rejected', async () => {
    const anchor: SourceAnchor = { path: join(process.env.OVERLAY_REPO_ROOT!, 'src.md'), line: 1 }
    const e1 = entry({ key: 'k1', topic: 'T1', text: '初版甲', sourceRef: anchor })
    const e2 = entry({ key: 'k2', topic: 'T2', text: '初版乙', sourceRef: anchor })
    const base = {
      ownerNamespace: 'alice', name: 'rbf', profile: 'team-playbook' as const, teamKey: 'team-a',
      root: process.env.OVERLAY_REPO_ROOT!, allowedExtraRoots: [process.env.OVERLAY_REPO_ROOT!],
    }
    const first = await runCompile({ ...base, entries: [e1, e2] })
    expect(first.mode).toBe('initial')
    const beforeSnap = new Map(mdFilesUnder(first.outputDir).map((f) => [f, readFileSync(f, 'utf8')]))

    // 页面已写改、基线写失败但回滚正常：应回 write_rolled_back 且字节完整恢复
    const modEntry = entry({ key: 'k1', topic: 'T1', text: '改版甲', sourceRef: anchor })
    let okRbErr: unknown
    try {
      await runCompile({
        ...base,
        entries: [modEntry, e2],
        __faultForTests: (phase) => {
          if (phase === 'baseline-write') throw new Error('injected baseline write failure')
        },
      })
    } catch (err) { okRbErr = err }
    expect((okRbErr as { code?: string })?.code).toBe('compile_write_rolled_back')
    for (const [f, content] of beforeSnap) expect(readFileSync(f, 'utf8')).toBe(content)

    // 真双故障：基线写失败 + 回滚写也失败 → 必须抛 compile_rollback_failed 绝不谎报已回滚
    let doubleFaultErr: unknown
    try {
      await runCompile({
        ...base,
        entries: [modEntry, e2],
        __faultForTests: (phase) => {
          if (phase === 'baseline-write') throw new Error('disk full on baseline write')
          if (phase === 'rollback-write') throw new Error('disk still failing on rollback')
        },
      })
    } catch (err) {
      doubleFaultErr = err
    }
    expect(doubleFaultErr).toBeTruthy()
    expect((doubleFaultErr as { code?: string }).code).toBe('compile_rollback_failed')

    // 去掉故障注入恢复正常编译，回到干净基线供后续断言
    await runCompile({ ...base, entries: [e1, e2] })

    // 人工保护拒绝：改产物注入人工尾注并保留在基线活跃集
    const pages1 = first.pages
    expect(pages1.length).toBeGreaterThan(0)
    const targetRel = pages1[0]!
    const targetAbs = join(first.outputDir, targetRel)
    const origContent = readFileSync(targetAbs, 'utf8')
    const humanSentence = '这是人工拍板不可覆盖的结论句。'
    const humanRec: ContextConflict = {
      match_text: humanSentence, problem_description: 'p', reason: '人裁决', severity: 'high', state: 'fixed',
      begin_time: 100, fix_plan: HUMAN_FIX_PLAN, fix_time: 110, resolution_basis: HUMAN_RESOLUTION_BASIS,
      conflict_type: 'human_conclusion', resolved_by: 'admin', owner: null,
    }
    const withHuman = `${origContent.replace(/<!--\s*CONTEXT_CONFLICTS[\s\S]*-->/, '').trimEnd()}\n\n${humanSentence}\n\n${serializeConflictsTrailer([humanRec])}`
    writeFileSync(targetAbs, withHuman)
    // 由于合并时 mergeProtectedConflicts 仍保留人工 match_text 才会成功；构造新正文不含该人工句会拒绝：
    // 直接测 mergeProtectedConflicts 已知；在 runCompile 上用预置不同 hash 触发重算后断言抛 compile_page_rejected（人工句不在 nextBody）
    let rejErr: unknown
    try {
      await runCompile({
        ...base,
        entries: [entry({ key: 'k1', topic: '完全不同的新主题ZZZ', text: '新内容', sourceRef: anchor })],
      })
    } catch (err) {
      rejErr = err
    }
    // targetRel 若已不在新活跃集会被归档而非覆盖；若被覆盖则 mergeProtectedConflicts 因 nextBody 无人工句抛 compile_page_rejected
    if (existsSync(targetAbs)) {
      const nowContent = readFileSync(targetAbs, 'utf8')
      if (nowContent === withHuman) {
        expect(rejErr).not.toBeNull()
        expect((rejErr as { code?: string }).code).toBe('compile_page_rejected')
      } else {
        expect(rejErr).not.toBeNull()
      }
    } else {
      // targetRel 退出活跃集被归档时归档文件须保留人工原内容
      const preservedFiles = mdFilesUnder(join(first.outputDir, '_preserved'))
      expect(preservedFiles.some((f) => readFileSync(f, 'utf8').includes(humanSentence))).toBe(true)
    }
  })

  it('P2-1 localOperator 环境变量对已登录普通用户无效；显式 status 非 active 拒绝；shareItem 内校验 teamKey', async () => {
    process.env.AISTUDIO_LOCAL_OPERATOR = 'local-op'
    // alice 在 team-a 共享一条，carol 只有 team-c 权限：设置 env 后 carol 仍不能查 team-a
    const c = await call('alice', 'POST', '/api/harness/context-share/pool', { kind: 'fact', text: 'team-a 共享秘密事实', sourceRef: 's' })
    const id = (c.json.item as { id: string }).id
    await call('alice', 'POST', `/api/harness/context-share/pool/${id}/share`, { teamKey: 'team-a' })

    const r = await call('carol', 'GET', '/api/harness/context-share/pool?visibilityScope=team&teamKey=team-a')
    expect(r.status).toBe(403)
    expect(r.json.code).toBe('team_forbidden')
    const compR = await call('carol', 'POST', '/api/harness/context-share/compile', { name: 'carolw', profile: 'project-wiki', teamKey: 'team-a' })
    expect(compR.status).toBe(403)

    expect(canUseTeamKey({ role: 'user', status: 'suspended', profiles: ['team-a'] }, 'team-a', true)).toBe(false)
    expect(canUseTeamKey({ role: 'user', profiles: ['team-a'] }, 'team-a', false)).toBe(true)

    // 直接调 store 的 shareItem 传无权 user → 403 team_forbidden
    const ownerActor = { id: 'u-carol', username: 'carol', role: 'user' }
    const myItem = createPrivateItem(ownerActor, { kind: 'fact', text: 'carol 私有', sourceRef: 'sc' })
    let err: unknown
    try {
      shareItem(ownerActor, myItem.id, { teamKey: 'team-a', user: { role: 'user', profiles: ['team-c'] }, localOperator: true })
    } catch (e) { err = e }
    expect((err as { status?: number; code?: string }).status).toBe(403)
    expect((err as { code?: string }).code).toBe('team_forbidden')
  })

  it('P2-2 value/subjectKey 等字段超长直接 400 拒绝，pool.json 不被撑大', async () => {
    const before = existsSync(join(process.env.CONTEXT_SHARE_STORE!, 'pool.json'))
      ? readFileSync(join(process.env.CONTEXT_SHARE_STORE!, 'pool.json'), 'utf8').length
      : 0
    // 3MB 在 body parser 传输层就 413 拒绝（更前置），不进入存储
    const rHuge = await call('alice', 'POST', '/api/harness/context-share/pool', {
      kind: 'fact', text: '短文本', sourceRef: 's', value: 'V'.repeat(3 * 1024 * 1024),
    })
    expect(rHuge.status).toBe(413)
    // 2000 字未触发传输层上限但超 value 字段上限 1000：由字段校验返回 400 field_too_long
    const r = await call('alice', 'POST', '/api/harness/context-share/pool', {
      kind: 'fact', text: '短文本', sourceRef: 's', value: 'V'.repeat(2000),
    })
    expect(r.status).toBe(400)
    expect(r.json.code).toBe('field_too_long')
    const r2 = await call('alice', 'POST', '/api/harness/context-share/pool', {
      kind: 'fact', text: '短文本', sourceRef: 's', subjectKey: 'S'.repeat(101),
    })
    expect(r2.status).toBe(400)
    const after = existsSync(join(process.env.CONTEXT_SHARE_STORE!, 'pool.json'))
      ? readFileSync(join(process.env.CONTEXT_SHARE_STORE!, 'pool.json'), 'utf8').length
      : 0
    expect(after).toBe(before)
  })

  it('P2-5 /compile 错误码白名单透传与参数 400（非法 name 与对象 instruction）', async () => {
    const badName = await call('alice', 'POST', '/api/harness/context-share/compile', { name: '../escape', profile: 'project-wiki', teamKey: 'team-a' })
    expect(badName.status).toBe(400)
    expect(badName.json.code).toBe('invalid_name')
    const badInstr = await call('alice', 'POST', '/api/harness/context-share/compile', { name: 'okname', profile: 'project-wiki', teamKey: 'team-a', instruction: { x: 1 } })
    expect(badInstr.status).toBe(400)
    expect(badInstr.json.code).toBe('invalid_instruction')
  })

  it('P2-11 pool.json 损坏时 POST /pool 返回 500 且不覆写坏文件；入参空 text 返回 400', async () => {
    const c1 = await call('alice', 'POST', '/api/harness/context-share/pool', { kind: 'fact', text: '正常建一条', sourceRef: 's' })
    expect(c1.status).toBe(201)
    const poolPath = join(process.env.CONTEXT_SHARE_STORE!, 'pool.json')
    writeFileSync(poolPath, '{ broken json ,,,')
    const r = await call('alice', 'POST', '/api/harness/context-share/pool', { kind: 'fact', text: '再建一条合法文本', sourceRef: 's2' })
    expect(r.status).toBe(500)
    expect(readFileSync(poolPath, 'utf8')).toBe('{ broken json ,,,')
  })
})

describe('蓝军审查 P2/P3 纯函数与编译回归', () => {
  it('P2-3 特殊字符 topic/subjectKey 生成的 frontmatter 全部可被 YAML 解析且 title/description 一致', () => {
    const nasty = ['部署: 注意事项', '"unclosed', 'foo # bar', '@reserved', '%directive', '`code`', "it's 'single'"]
    const entries: CompileSourceEntry[] = nasty.map((t, i) =>
      entry({ key: `k${i}`, topic: t, title: t, subjectKey: null, text: `关于 ${t} 的说明`, kind: 'pool' }))
    const wiki = compileProjectWiki({ entries, nowSec: 1700000000 })
    for (const body of Object.values(wiki.bodies)) {
      const fm = frontmatterOf(body)
      expect(typeof fm.title).toBe('string')
      expect(typeof fm.description).toBe('string')
      expect(body).toContain(`# ${fm.title as string}`)
    }
    const pb = compileTeamPlaybook({ entries: nasty.map((t, i) => entry({ key: `t${i}`, topic: t, text: `关于 ${t} 的说明` })), withIndex: true, nowSec: 1700000000 })
    for (const [rel, body] of Object.entries(pb.bodies)) {
      const fm = frontmatterOf(body)
      expect(typeof fm.title).toBe('string')
      expect(body).toContain(`# ${fm.title as string}`)
      if (rel === 'index.md') {
        for (const [otherRel, otherBody] of Object.entries(pb.bodies)) {
          if (otherRel === 'index.md') continue
          const ofm = frontmatterOf(otherBody)
          expect(body).toContain(`(${otherRel})：${ofm.description as string}`)
        }
      }
    }
  })

  it('P2-4 namespaceDirOf 单射且编译目录对 alice@corp 与 alice_corp 不串扰', async () => {
    expect(namespaceDirOf('alice@corp')).not.toBe(namespaceDirOf('alice_corp'))
    expect(namespaceDirOf('a/b')).not.toBe(namespaceDirOf('a_b'))
    expect(namespaceDirOf('alice')).toBe('alice')
    expect(compileOutputDir('alice@corp', 'wiki')).not.toBe(compileOutputDir('alice_corp', 'wiki'))

    const anchor: SourceAnchor = { path: join(process.env.OVERLAY_REPO_ROOT!, 'src.md'), line: 1 }
    const r = await runCompile({
      ownerNamespace: 'alice@corp', name: 'iso', profile: 'team-playbook', teamKey: 'team-a',
      root: process.env.OVERLAY_REPO_ROOT!, entries: [entry({ text: 'alice@corp 的页' })], allowedExtraRoots: [process.env.OVERLAY_REPO_ROOT!],
    })
    expect(r.outputDir).toContain(namespaceDirOf('alice@corp'))
    const { readCompileStatus } = await import('../compile-runner')
    expect(readCompileStatus('alice_corp', 'iso').available).toBe(false)
    expect(readCompileStatus('alice@corp', 'iso').available).toBe(true)
  })

  it('P2-6 仅 lineageKey 变化也触发增量重算并更新独立证据族计数（不误报 noop）', async () => {
    const anchor: SourceAnchor = { path: join(process.env.OVERLAY_REPO_ROOT!, 'src.md'), line: 1 }
    const mk = (fam: string[]): CompileSourceEntry[] => [
      entry({ key: 'e1', topic: '部署', text: '经验一', lineageKey: fam[0], sourceRef: anchor }),
      entry({ key: 'e2', topic: '部署', text: '经验二', lineageKey: fam[1], sourceRef: anchor }),
      entry({ key: 'e3', topic: '部署', text: '经验三', lineageKey: fam[2], sourceRef: anchor }),
    ]
    const base = {
      ownerNamespace: 'alice', name: 'hashlin', profile: 'team-playbook' as const, teamKey: 'team-a',
      root: process.env.OVERLAY_REPO_ROOT!, allowedExtraRoots: [process.env.OVERLAY_REPO_ROOT!],
    }
    const r1 = await runCompile({ ...base, entries: mk(['fam-1', 'fam-2', 'fam-1']) })
    expect(r1.mode).toBe('initial')
    const page1 = mdFilesUnder(r1.outputDir).map((f) => readFileSync(f, 'utf8')).join('\n')
    expect(page1).toContain('独立证据族 2 个')

    const r2 = await runCompile({ ...base, entries: mk(['fam-1', 'fam-1', 'fam-1']) })
    expect(r2.mode).not.toBe('noop')
    const page2 = mdFilesUnder(r2.outputDir).map((f) => readFileSync(f, 'utf8')).join('\n')
    expect(page2).toContain('独立证据族 1 个')
  })

  it('P2-7 同规格「推翻 D1」在真实 HTTP 编译链里接通显式取代消解（产消解依据说明而非未决冲突）', async () => {
    const specsDir = join(process.env.OVERLAY_REPO_ROOT!, 'docs', 'superpowers', 'specs')
    writeFileSync(join(specsDir, '2026-12-02-link-test.md'), [
      '# 链接测试', '', '> 状态：已合并', '',
      '## 决策记录', '',
      '| 编号 | 决策 | 依据 | 代价与备选 |', '|---|---|---|---|',
      '| D1 | 单次导入上限定为 500 行 | 保守 | 无 |',
      '| D2 | 推翻 D1 改为单次导入上限 1000 行 | 实测扩容后余量充足 | 保留 500（否决：保守） |',
      '',
    ].join('\n'))
    const r = await call('alice', 'POST', '/api/harness/context-share/compile', { name: 'links', profile: 'project-wiki', teamKey: 'team-a' })
    expect(r.status).toBe(200)
    const outDir = (r.json.result as { outputDir: string }).outputDir
    const decFiles = mdFilesUnder(join(outDir, 'decision'))
    expect(decFiles.length).toBeGreaterThan(0)
    const allDec = decFiles.map((f) => readFileSync(f, 'utf8')).join('\n---PAGE---\n')
    expect(allDec).toContain('已消解依据：')
    expect(decFiles.some((f) => f.endsWith('2026-12-02-link-test.md'))).toBe(true)
    const linkedPage = decFiles.find((f) => f.endsWith('2026-12-02-link-test.md'))!
    const body = readFileSync(linkedPage, 'utf8')
    const curSection = body.split('## 当前有效陈述')[1]?.split('## 已被取代')[0] ?? ''
    expect(curSection).toContain('推翻 D1 改为单次导入上限 1000 行')
    expect(curSection).not.toContain('单次导入上限定为 500 行；')
    const prep = prepareContextPage(body)
    expect(prep.success && prep.unresolvedCount).toBe(0)
  })

  it('P2-8 部分取代后剩余分歧只列有效候选，不把被取代旧说法复活为争议方', () => {
    const r = resolveClaims([
      { id: 'old1', subjectKey: 'sk', value: 'v1-已废弃旧值', statement: '旧值已被取代', sourceRef: { path: 'a.md', line: 1 } },
      { id: 'keep2', subjectKey: 'sk', value: 'v2', statement: '新方案二', sourceRef: { path: 'a.md', line: 2 }, supersedes: ['old1'] },
      { id: 'keep3', subjectKey: 'sk', value: 'v3', statement: '新方案三', sourceRef: { path: 'a.md', line: 3 } },
    ], 1700000000)
    expect(r.groups[0]?.resolved).toBe(false)
    const g = r.groups[0]!
    expect(g.bodySentences.join('\n')).not.toContain('旧值已被取代')
    expect(g.bodySentences.join('\n')).toContain('部分旧说法已被显式取代')
    const c = r.conflicts[0]!
    expect(c.problem_description).not.toContain('v1-已废弃旧值')
    expect(g.bodySentences.join('\n')).toContain(c.match_text)
  })

  it('P2-9 反引号管道/转义管道/无尾管道表格列不错位；推翻提取；debt id 精确行号', () => {
    const specMd = [
      '## 决策记录', '',
      '| 编号 | 决策 | 依据 | 代价与备选 |', '|---|---|---|---|',
      '| D1 | 支持联合类型 `a|b` 与转义 a\\|b | 理由列含 `x|y` | 备选甲（否决：代价高） |',
      '| D2 | 推翻 D1 改用新方案 | 新依据 | 无 |',
    ].join('\n')
    const rows = parseSpecDecisions('docs/superpowers/specs/t.md', specMd)
    expect(rows).toHaveLength(2)
    expect(rows[0]!.decision).toContain('`a|b`')
    expect(rows[0]!.decision).toContain('a\\|b')
    expect(rows[0]!.rationale).toContain('`x|y`')
    expect(rows[0]!.rejected).toContain('代价高')
    expect(rows[1]!.supersedes).toContain('D1')

    const noTailPipe = parseSpecDecisions('docs/superpowers/specs/t2.md',
      '## 决策记录\n\n| 编号 | 决策 | 依据 | 代价与备选 |\n|---|---|---|---|\n| D1 | 完整决策内容不被截 | 依据内容保留 | 无备选')
    expect(noTailPipe).toHaveLength(1)
    expect(noTailPipe[0]!.rationale).toBe('依据内容保留')

    const debtJson = JSON.stringify([
      { id: '12', description: '大编号债务', status: 'open' },
      { id: '2', description: '小编号债务', status: 'open' },
    ], null, 2)
    const debtRows = parseDebtRegister('.qgate/registers/debt.json', debtJson)
    expect(debtRows).toHaveLength(2)
    expect(debtRows[0]!.anchor.line).not.toBe(debtRows[1]!.anchor.line)
    const l0 = debtJson.split('\n')[debtRows[0]!.anchor.line - 1]!
    const l1 = debtJson.split('\n')[debtRows[1]!.anchor.line - 1]!
    expect(l0).toContain('"id": "12"')
    expect(l1).toContain('"id": "2"')
  })

  it('P2-10 process-index 对 spec/ledger/debt 三源都过完整密钥规则且 problems 不含原句', () => {
    const skProj = 'sk-proj-ABCDEFGHIJKLMNOPQRSTUVWXYZ123456'
    const ghp = 'ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ123456'
    const pwd = 'password="supersecret123"'
    const rows = parseSpecDecisions('docs/superpowers/specs/s.md', `## 决策记录\n\n- ${skProj} 方案\n- ${ghp} 方案\n- ${pwd}\n- 正常公开决策方案\n`)
    expect(rows).toHaveLength(1)
    expect(rows[0]!.decision).toBe('正常公开决策方案')

    const ledger = `## 二、记档待定\n\n| 编号 | 提出处 | 事项 | 回看日 | 处置 |\n|---|---|---|---|---|\n| P901 | L001 | 待验证 ${skProj} | 2027-01-01 | 记档待定 |\n| P902 | L001 | 正常挂账 | 2027-01-01 | 记档待定 |\n`
    const pend = parseLedgerPending('team/shared/research/absorption-ledger.md', ledger, '2026-12-22')
    expect(pend).toHaveLength(1)
    expect(pend[0]!.id).toBe('P902')

    const debt = JSON.stringify([{ id: 'D-1', description: `密码 ${pwd}`, status: 'open' }], null, 2)
    expect(parseDebtRegister('.qgate/registers/debt.json', debt)).toHaveLength(0)
  })

  it('P3 hasHumanRecords 不因正文提到人工标记句就误判；readL2Excerpt 码点截断一致', () => {
    const md = `# 标题\n\n正文说明：人工标记字样 ${HUMAN_FIX_PLAN} 的含义。\n\n${serializeConflictsTrailer([])}`
    expect(hasHumanRecords(md)).toBe(false)
    expect(hasHumanRecords(`${md}\n<!-- CONTEXT_CONFLICTS\n{"fix_plan": "${HUMAN_FIX_PLAN}"`)).toBe(true)

    const emojis = '🚀'.repeat(150)
    const r = readL2Excerpt(dir, { path: 'mem', startLine: 1, endLine: 1 }, 120, emojis)
    expect(r).not.toBeNull()
    expect(r!.truncated).toBe(true)
    expect(Array.from(r!.text).length).toBe(120)
  })
})
