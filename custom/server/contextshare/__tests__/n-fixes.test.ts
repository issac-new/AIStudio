// 蓝军复验 N-1..N-6 专项回归测试（L058）：复现脚本原样场景驱动，零 mock 真实文件与权限测试。
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer, type Server } from 'node:http'
import { platformRoutePolicies } from '../../../../registries/server/platform-route-policy'
import { enforcePlatformRoutePolicy } from '../../platform/authz/route-guard'
import { parseDebtRegister } from '../process-index'
import { viewerContextOf } from '../pool'
import { compileOutputDir } from '../compile-runner'
import { prepareContextPage } from '../conflict-contract'
import type { ActorIdentity } from '../types'

let dir = ''
let server: Server | undefined
let baseUrl = ''
const ENV_KEYS = ['CONTEXT_SHARE_STORE', 'CONSTRAINT_STORE', 'HERMES_WEB_UI_HOME', 'OVERLAY_REPO_ROOT', 'AISTUDIO_LOCAL_OPERATOR'] as const
let envBackup: Record<string, string | undefined> = {}
let chmodCleanup: string[] = []

const USERS: Record<string, { id: string; username: string; role: string; status?: string; profiles?: string[] }> = {
  alice: { id: 'u-alice', username: 'alice', role: 'user', profiles: ['team-a'] },
  bob: { id: 'u-bob', username: 'bob', role: 'user', profiles: ['team-a'] },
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

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ctxshare-nfix-'))
  envBackup = {}
  for (const k of ENV_KEYS) envBackup[k] = process.env[k]
  process.env.CONTEXT_SHARE_STORE = join(dir, 'ctxstore')
  process.env.CONSTRAINT_STORE = join(dir, 'constraints')
  process.env.HERMES_WEB_UI_HOME = join(dir, 'webui')
  process.env.OVERLAY_REPO_ROOT = join(dir, 'repo')
  delete process.env.AISTUDIO_LOCAL_OPERATOR
  chmodCleanup = []

  mkdirSync(join(dir, 'repo', 'docs', 'superpowers', 'specs'), { recursive: true })
  writeFileSync(join(dir, 'repo', 'package.json'), JSON.stringify({ name: 'aistudio' }) + '\n')

  const Koa = (await import('koa')).default
  const { default: bodyParser } = await import('@koa/bodyparser')
  const { contextShareRoutes } = await import('../context-share-controller')
  const { default: Router } = await import('@koa/router')
  const mr = new Router({ prefix: '/api/harness' })
  mr.use('/context-share', contextShareRoutes.routes(), contextShareRoutes.allowedMethods())
  const app = new Koa()
  app.use(async (ctx, next) => {
    const who = ctx.get('x-test-user')
    if (who && USERS[who]) ctx.state.user = USERS[who]
    await next()
  })
  app.use(bodyParser())
  app.use(enforcePlatformRoutePolicy([mr], platformRoutePolicies))
  app.use(mr.routes(), mr.allowedMethods())
  server = createServer(app.callback())
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r))
  baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})

afterEach(async () => {
  for (const d of chmodCleanup) {
    try { chmodSync(d, 0o755) } catch { /* 已恢复跳过 */ }
  }
  if (server) await new Promise<void>((r) => server!.close(() => r()))
  server = undefined
  for (const k of ENV_KEYS) {
    if (envBackup[k] === undefined) delete process.env[k]
    else process.env[k] = envBackup[k]!
  }
  rmSync(dir, { recursive: true, force: true })
})

describe('蓝军复验 N 系列回归', () => {
  it('N-1 链式取代 D1←D2←D4 归在规格单一页，当前有效只有 D4，D1/D2 仅在历史留痕节', async () => {
    const specDir = join(process.env.OVERLAY_REPO_ROOT!, 'docs', 'superpowers', 'specs')
    writeFileSync(join(specDir, '2026-12-22-chain.md'), [
      '# c', '> 状态：已合并', '## 决策记录',
      '| 编号 | 决策 | 依据 | 代价与备选 |', '|---|---|---|---|',
      '| D1 | 采用甲方案旧结论 | 旧依据 | 无 |',
      '| D2 | 推翻 D1 改用乙方案 | 中依据 | 无 |',
      '| D4 | 推翻 D2 再改丙方案 | 新依据 | 无 |',
      '',
    ].join('\n'))
    const r = await call('alice', 'POST', '/api/harness/context-share/compile', { name: 'w', profile: 'project-wiki', teamKey: 'team-a' })
    expect(r.status).toBe(200)
    const decDir = join(process.env.CONTEXT_SHARE_STORE!, 'outputs', 'u-alice', 'w', 'decision')
    const files = readdirSync(decDir).filter((f) => f.endsWith('.md'))
    expect(files).toEqual(['2026-12-22-chain.md'])
    const body = readFileSync(join(decDir, files[0]!), 'utf8')
    expect(body).not.toContain('docs-superpowers-specs')
    expect(body).toContain('已消解依据')
    const cur = body.split('## 当前有效陈述')[1]?.split('## 已被取代')[0] ?? ''
    expect(cur).toContain('再改丙方案')
    expect(cur).not.toContain('采用甲方案旧结论')
    expect(cur).not.toContain('推翻 D1 改用乙方案')
    const hist = body.split('## 已被取代')[1] ?? ''
    expect(hist).toContain('采用甲方案旧结论')
    expect(hist).toContain('推翻 D1 改用乙方案')
    const prep = prepareContextPage(body)
    expect(prep.success && prep.unresolvedCount).toBe(0)
  })

  it('N-1b 普通 D2 推翻 D1 也不拆出路径残片页，当前有效只含新结论', async () => {
    const specDir = join(process.env.OVERLAY_REPO_ROOT!, 'docs', 'superpowers', 'specs')
    writeFileSync(join(specDir, '2026-12-20-supa.md'), [
      '# s', '> 状态：已合并', '## 决策记录',
      '| 编号 | 决策 | 依据 | 代价与备选 |', '|---|---|---|---|',
      '| D1 | 单次上限 500 行旧值 | 旧 | 无 |',
      '| D2 | 推翻 D1 改单次上限 1000 行 | 新 | 无 |',
      '',
    ].join('\n'))
    const r = await call('alice', 'POST', '/api/harness/context-share/compile', { name: 'w2', profile: 'project-wiki', teamKey: 'team-a' })
    expect(r.status).toBe(200)
    const decDir = join(process.env.CONTEXT_SHARE_STORE!, 'outputs', 'u-alice', 'w2', 'decision')
    expect(readdirSync(decDir)).toEqual(['2026-12-20-supa.md'])
    const body = readFileSync(join(decDir, '2026-12-20-supa.md'), 'utf8')
    const cur = body.split('## 当前有效陈述')[1]?.split('## 已被取代')[0] ?? ''
    expect(cur).toContain('改单次上限 1000 行')
    expect(cur).not.toContain('单次上限 500 行旧值')
  })

  it('N-2 ownerTag 带手机号时共享外发与编译尾注 owner 均经 PII 掩码', async () => {
    const srcLine = join(process.env.OVERLAY_REPO_ROOT!, 'src.md')
    writeFileSync(srcLine, '真实来源行\n')
    const mk = async (val: string, tag: string) => {
      const c = await call('alice', 'POST', '/api/harness/context-share/pool', {
        kind: 'fact', text: `结论 ${val}`, sourceRef: 'src-owner', subjectKey: '阈值主题', value: val, ownerTag: tag,
      })
      const id = (c.json.item as { id: string }).id
      await call('alice', 'POST', `/api/harness/context-share/pool/${id}/share`, { teamKey: 'team-a' })
    }
    await mk('v1', '联系人13812345678')
    await mk('v2', '联系人13812345678')
    const comp = await call('alice', 'POST', '/api/harness/context-share/compile', { name: 'owntag', profile: 'team-playbook', teamKey: 'team-a' })
    expect(comp.status).toBe(200)
    const outDir = (comp.json.result as { outputDir: string }).outputDir
    const all = readdirSync(outDir, { recursive: true }) as string[]
    const mdTexts = all.filter((f) => f.endsWith('.md')).map((f) => readFileSync(join(outDir, f), 'utf8')).join('\n')
    expect(mdTexts).not.toContain('13812345678')
    if (mdTexts.includes('"owner"')) expect(mdTexts).toContain('***')
  })

  it('N-3 parseDebtRegister 对末字段 id 与紧凑单行 JSON 都不丢项且行号准确', () => {
    // id 在最后一个字段（末尾无逗号，} 在下一行）
    const lastProp = JSON.stringify([
      { description: '甲债务', owner: '张三', status: 'open', id: 'D-A' },
      { description: '乙债务', owner: null, status: 'open', id: 'D-B' },
    ], null, 2)
    const r1 = parseDebtRegister('.qgate/registers/debt.json', lastProp)
    expect(r1.map((x) => x.id)).toEqual(['D-A', 'D-B'])
    const lines1 = lastProp.split('\n')
    expect(lines1[r1[0]!.anchor.line - 1]).toContain('"id": "D-A"')
    expect(lines1[r1[1]!.anchor.line - 1]).toContain('"id": "D-B"')

    // 紧凑单行 JSON：两个对象挤在同一行
    const compact = '[{"id":"x1","description":"一","status":"open"},{"id":"x2","description":"二","status":"open"}]'
    const r2 = parseDebtRegister('.qgate/registers/debt.json', compact)
    expect(r2.map((x) => x.id)).toEqual(['x1', 'x2'])
    expect(r2[0]!.anchor.line).toBe(1)
    expect(r2[1]!.anchor.line).toBe(1)
  })

  it('N-4 只读目录导致页首写即失败、磁盘零字节改变时，回滚按内容比对跳过不误报 rollback_failed', async () => {
    const srcLine = join(process.env.OVERLAY_REPO_ROOT!, 'src.md')
    writeFileSync(srcLine, '来源甲行\n')
    // 先正常编译一次产出基线页
    const c = await call('alice', 'POST', '/api/harness/context-share/pool', { kind: 'fact', text: '初版共享条目', sourceRef: 'src.md:1' })
    const id = (c.json.item as { id: string }).id
    await call('alice', 'POST', `/api/harness/context-share/pool/${id}/share`, { teamKey: 'team-a' })
    const r1 = await call('alice', 'POST', '/api/harness/context-share/compile', { name: 'rotest', profile: 'team-playbook', teamKey: 'team-a' })
    expect(r1.status).toBe(200)
    const outDir = (r1.json.result as { outputDir: string }).outputDir

    const beforeBytes = new Map<string, string>()
    const collect = (d: string) => {
      for (const n of readdirSync(d)) {
        const abs = join(d, n)
        if (statSync(abs).isDirectory()) collect(abs)
        else if (n.endsWith('.md')) beforeBytes.set(abs, readFileSync(abs, 'utf8'))
      }
    }
    collect(outDir)

    // 根输出目录与其下所有子目录都设为 0o555：任何页写入或新建子目录都会在 tmp 创建处 EACCES，原文件字节不变
    chmodSync(outDir, 0o555)
    chmodCleanup.push(outDir)
    for (const n of readdirSync(outDir)) {
      const abs = join(outDir, n)
      if (statSync(abs).isDirectory()) {
        chmodSync(abs, 0o555)
        chmodCleanup.push(abs)
      }
    }
    // 直接改运行态池文件触发源哈希变化（pool.json 在输出目录之外仍可写）
    const poolJsonPath = join(process.env.CONTEXT_SHARE_STORE!, 'pool.json')
    const poolObj = JSON.parse(readFileSync(poolJsonPath, 'utf8')) as { items: Array<{ id: string; text: string; sharedText: string | null }> }
    poolObj.items[0]!.text = '被修改后的全新内容触发重写'
    poolObj.items[0]!.sharedText = '被修改后的全新内容触发重写'
    writeFileSync(poolJsonPath, JSON.stringify(poolObj, null, 2))

    const r2 = await call('alice', 'POST', '/api/harness/context-share/compile', { name: 'rotest', profile: 'team-playbook', teamKey: 'team-a' })
    const afterBytes = new Map<string, string>()
    const collect2 = (d: string) => {
      for (const n of readdirSync(d)) {
        const abs = join(d, n)
        if (statSync(abs).isDirectory()) collect2(abs)
        else if (n.endsWith('.md')) afterBytes.set(abs, readFileSync(abs, 'utf8'))
      }
    }
    collect2(outDir)
    const unchangedOnDisk = beforeBytes.size === afterBytes.size && [...beforeBytes].every(([k, v]) => afterBytes.get(k) === v)
    expect(unchangedOnDisk, '只读输出目录下磁盘字节必须未变').toBe(true)
    expect(r2.status).toBe(500)
    expect(r2.json.code).toBe('compile_write_rolled_back')
  })

  it('N-5 /layers 的 L1 不拼 :1-1 占位行号，l2Refs 与 /layers/l2 行号范围一致', async () => {
    await call('alice', 'POST', '/api/harness/context-share/pool', { kind: 'note', text: '联系 13812345678 讨论', sourceRef: 'label-src-1' })
    const view = await call('alice', 'GET', '/api/harness/context-share/layers?visibilityScope=mine')
    expect(view.status).toBe(200)
    const v = view.json.view as { l1: string; l2Refs: Array<{ path: string; startLine: number; endLine: number }> }
    expect(v.l1).toContain('（来源：label-src-1）')
    expect(v.l1).not.toContain('label-src-1:1-1')
    expect(v.l2Refs[0]!.startLine).toBe(1)
    const l2 = await call('alice', 'GET', '/api/harness/context-share/layers/l2?visibilityScope=mine&refIndex=0')
    const ex = l2.json.excerpt as { startLine: number; endLine: number; text: string }
    expect(v.l2Refs[0]!.startLine).toBe(ex.startLine)
    expect(v.l2Refs[0]!.endLine).toBe(ex.endLine)
    expect(v.l2Refs[0]!.path).toBe(ex.path)
  })

  it('N-6 viewerContextOf 对 suspended 超管不授 allTeams，active/缺省超管正常', () => {
    const actor: ActorIdentity = { id: 'a', username: 'a', role: 'super_admin' }
    const susp = viewerContextOf({ role: 'super_admin', status: 'suspended' }, actor, false)
    expect(susp.isSuperAdmin).toBe(false)
    expect(susp.allTeams).toBe(false)
    const act = viewerContextOf({ role: 'super_admin', status: 'active' }, actor, false)
    expect(act.allTeams).toBe(true)
  })

  it('P1-1 复验残余洞：两条同时推翻 D1（800 与 1200）未决分歧时 D1 不进当前有效陈述', async () => {
    const specDir = join(process.env.OVERLAY_REPO_ROOT!, 'docs', 'superpowers', 'specs')
    writeFileSync(join(specDir, '2026-12-22-rivals.md'), [
      '# r', '> 状态：已合并', '## 决策记录',
      '| 编号 | 决策 | 依据 | 代价与备选 |', '|---|---|---|---|',
      '| D1 | 原方案旧上限 500 行 | 旧 | 无 |',
      '| D2 | 推翻 D1 改成上限 800 行 | 方案乙 | 无 |',
      '| D3 | 推翻 D1 改成上限 1200 行 | 方案丙 | 无 |',
      '',
    ].join('\n'))
    const r = await call('alice', 'POST', '/api/harness/context-share/compile', { name: 'rv', profile: 'project-wiki', teamKey: 'team-a' })
    expect(r.status).toBe(200)
    const pageAbs = join(process.env.CONTEXT_SHARE_STORE!, 'outputs', 'u-alice', 'rv', 'decision', '2026-12-22-rivals.md')
    const body = readFileSync(pageAbs, 'utf8')
    const cur = body.split('## 当前有效陈述')[1]?.split('## 已被取代')[0] ?? ''
    expect(cur).toContain('改成上限 800 行')
    expect(cur).toContain('改成上限 1200 行')
    expect(cur).not.toContain('原方案旧上限 500 行')
    const hist = body.split('## 已被取代')[1] ?? ''
    expect(hist).toContain('原方案旧上限 500 行')
    const prep = prepareContextPage(body)
    expect(prep.success && prep.unresolvedCount).toBe(1)
    expect(prep.success).toBe(true); expect(body).toContain('部分旧说法已被显式取代')
  })

  it('P2 复验同值一致：两个同值来源都留在当前有效陈述，不误标进已被取代历史节', async () => {
    const { compileProjectWiki } = await import('../wiki-compiler')
    const out = compileProjectWiki({
      nowSec: 1700000000,
      entries: [
        { key: 's1', topic: 't', title: 't', subjectKey: 'sv', value: 'sameV', text: '表述甲文本', kind: 'decision', evidenceLevel: 'observation', lineageKey: 'l', sourceRef: { path: 'a.md', line: 1 } },
        { key: 's2', topic: 't', title: 't', subjectKey: 'sv', value: 'sameV', text: '表述乙文本', kind: 'decision', evidenceLevel: 'observation', lineageKey: 'l', sourceRef: { path: 'a.md', line: 2 } },
      ],
    })
    const body = Object.values(out.bodies).find((b) => b.includes('表述甲文本')) ?? ''
    const cur = body.split('## 当前有效陈述')[1] ?? ''
    expect(cur).toContain('表述甲文本')
    expect(cur).toContain('表述乙文本')
    expect(body).not.toContain('已被取代的旧说法')
  })

  it('P3 负整数数值 id 也能在 parseDebtRegister 中精确命中', () => {
    const debt = JSON.stringify([{ description: '负号数值 id', status: 'open', id: -1 }], null, 2)
    const rows = parseDebtRegister('.qgate/registers/debt.json', debt)
    expect(rows).toHaveLength(1)
    expect(debt.split('\n')[rows[0]!.anchor.line - 1]).toContain('"id": -1')
  })
})
