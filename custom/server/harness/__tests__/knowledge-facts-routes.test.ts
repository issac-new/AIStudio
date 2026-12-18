// 知识事实层/知识中间层只读路由守门（2026-12-18 L053）：真 Koa + fetch，tmp 根隔离。
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer, type Server } from 'node:http'

let dir = ''
let server: Server
let port = 0

const get = async (path: string): Promise<{ status: number; body: any }> => {
  const res = await fetch(`http://127.0.0.1:${port}${path}`)
  return { status: res.status, body: await res.json() }
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'knowledge-facts-http-'))
  mkdirSync(join(dir, 'custom', 'server'), { recursive: true })
  mkdirSync(join(dir, 'custom', 'client'), { recursive: true })
  writeFileSync(
    join(dir, 'custom', 'server', 'a.ts'),
    'export function alpha() {\n  return process.env.FEATURE_X\n}\n',
  )
  writeFileSync(
    join(dir, 'custom', 'client', 'view.vue'),
    '<script setup lang="ts">\nimport { alpha } from \'../server/a\'\nfunction boot() { return alpha() }\n</script>\n',
  )
  process.env.KNOWLEDGE_FACTS_ROOT = dir
  delete process.env.KNOWLEDGE_FACTS_SKELETON
  const Koa = (await import('koa')).default
  const mod = await import('../harness-controller')
  mod._resetKnowledgeFactsCacheForTests()
  const app = new Koa()
  app.use(mod.harnessRoutes.routes())
  server = createServer(app.callback())
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  port = (server.address() as { port: number }).port
})

afterEach(async () => {
  await new Promise<void>((r) => server.close(() => r()))
  delete process.env.KNOWLEDGE_FACTS_ROOT
  delete process.env.KNOWLEDGE_FACTS_SKELETON
  const mod = await import('../harness-controller')
  mod._resetKnowledgeFactsCacheForTests()
  rmSync(dir, { recursive: true, force: true })
})

describe('/api/harness/knowledge-facts', () => {
  it('默认 scope=custom：200 + stats/skeleton/verification，数据来自真实扫描', async () => {
    const { status, body } = await get('/api/harness/knowledge-facts')
    expect(status).toBe(200)
    expect(body.ok).toBe(true)
    const report = body.report
    expect(report.available).toBe(true)
    expect(report.scope).toBe('custom')
    expect(report.root).toBe(dir)
    expect(report.stats).toMatchObject({ scannedFiles: 2, symbols: 2, envRefs: 1, internalImports: 1 })
    expect(report.skeleton.map((n: any) => n.title)).toEqual(['client', 'server'])
    expect(report.skeleton.every((n: any) => typeof n.id === 'string' && typeof n.childCount === 'number')).toBe(true)
    expect(report.verification.nodes).toBeGreaterThan(0)
    expect(report.verification.verified).toBeGreaterThan(0)
    expect(report.verification.stale).toBe(0)
    expect(report.verification.anchors).toBeGreaterThan(0)
    expect(report.problems).toEqual([])
  })

  it('scope 逃逸（.. / 绝对路径）返回 400；目录不存在返回 available:false', async () => {
    const up = await get(`/api/harness/knowledge-facts?scope=${encodeURIComponent('../outside')}`)
    expect(up.status).toBe(400)
    expect(up.body.ok).toBe(false)
    expect(up.body.error).toContain('scope')
    const abs = await get(`/api/harness/knowledge-facts?scope=${encodeURIComponent('/etc')}`)
    expect(abs.status).toBe(400)
    const missing = await get('/api/harness/knowledge-facts?scope=nope')
    expect(missing.status).toBe(200)
    expect(missing.body.report.available).toBe(false)
    expect(missing.body.report.problems.join('；')).toContain('扫描目录不存在')
  })

  it('专家骨架环境变量：合法骨架挂载并核验出 stale；坏档记 problem 回落算法树', async () => {
    const skFile = join(dir, 'skeleton.json')
    writeFileSync(skFile, JSON.stringify([
      { id: 'api', title: 'API 层', match: { pathPrefix: 'custom/server' } },
      { id: 'ui', title: '界面层', match: { pathPrefix: 'custom/client' } },
      { id: 'stale', title: '过期节点', anchors: [{ path: 'custom/server/a.ts', symbol: 'ghost' }] },
    ]))
    process.env.KNOWLEDGE_FACTS_SKELETON = skFile
    const mod = await import('../harness-controller')
    mod._resetKnowledgeFactsCacheForTests()
    const okRes = await get('/api/harness/knowledge-facts')
    expect(okRes.body.report.skeleton.map((n: any) => n.title).sort()).toEqual(['API 层', '界面层', '过期节点'])
    expect(okRes.body.report.verification.stale).toBe(1)
    expect(okRes.body.report.problems).toEqual([])

    writeFileSync(skFile, '{ not json')
    mod._resetKnowledgeFactsCacheForTests()
    const badRes = await get('/api/harness/knowledge-facts')
    expect(badRes.body.report.available).toBe(true)
    expect(badRes.body.report.problems.join('；')).toContain('专家骨架读取失败')
    expect(badRes.body.report.skeleton.map((n: any) => n.title)).toEqual(['client', 'server'])
  })

  it('两次请求结果一致（30 秒缓存）；scope 归一化后命中同一缓存键', async () => {
    const a = await get('/api/harness/knowledge-facts')
    const b = await get('/api/harness/knowledge-facts')
    expect(b.body.report.generatedAt).toBe(a.body.report.generatedAt)
    expect(b.body.report.stats).toEqual(a.body.report.stats)
    const slash = await get(`/api/harness/knowledge-facts?scope=${encodeURIComponent('custom/')}`)
    const dot = await get(`/api/harness/knowledge-facts?scope=${encodeURIComponent('./custom')}`)
    expect(slash.body.report.scope).toBe('custom')
    expect(dot.body.report.scope).toBe('custom')
    expect(slash.body.report.generatedAt).toBe(a.body.report.generatedAt)
    expect(dot.body.report.generatedAt).toBe(a.body.report.generatedAt)
  })

  it('专家骨架文件改写（mtime 变化）后缓存键更换，读到新骨架', async () => {
    const skFile = join(dir, 'skeleton.json')
    const uiNode = { id: 'ui', title: '界面层', match: { pathPrefix: 'custom/client' } }
    writeFileSync(skFile, JSON.stringify([{ id: 'one', title: '第一版', match: { pathPrefix: 'custom/server' } }, uiNode]))
    process.env.KNOWLEDGE_FACTS_SKELETON = skFile
    const mod = await import('../harness-controller')
    mod._resetKnowledgeFactsCacheForTests()
    const first = await get('/api/harness/knowledge-facts')
    expect(first.body.report.skeleton.map((n: any) => n.title)).toContain('第一版')
    expect(first.body.report.skeleton.map((n: any) => n.title)).toContain('界面层')
    // 改写骨架并推进 mtime，不手工清缓存也必须换键
    writeFileSync(skFile, JSON.stringify([{ id: 'two', title: '第二版', match: { pathPrefix: 'custom/server' } }, uiNode]))
    const future = new Date(Date.now() + 5_000)
    utimesSync(skFile, future, future)
    const second = await get('/api/harness/knowledge-facts')
    expect(second.body.report.skeleton.map((n: any) => n.title)).toContain('第二版')
    expect(second.body.report.skeleton.map((n: any) => n.title)).not.toContain('第一版')
  })
})

describe('/api/harness/knowledge-facts/expand', () => {
  it('目标节点展开一层带 detail；预算截断标 budget；未知节点 404', async () => {
    const node = encodeURIComponent('dir:custom/server')
    const { status, body } = await get(`/api/harness/knowledge-facts/expand?node=${node}&depth=1&detail=1`)
    expect(status).toBe(200)
    expect(body.ok).toBe(true)
    expect(body.view.nodeId).toBe('dir:custom/server')
    expect(body.view.nodes[0].detail).toContain('a.ts')
    expect(body.view.nodes[1].id).toBe('file:custom/server/a.ts')
    expect(body.view.nodes[1].depth).toBe(1)
    expect(body.view.stopReason).toBe('depth')

    const tight = await get('/api/harness/knowledge-facts/expand?node=root&depth=4&budget=200')
    expect(tight.status).toBe(200)
    expect(tight.body.view.budgetChars).toBe(200)
    expect(tight.body.view.truncated).toBe(true)
    expect(tight.body.view.stopReason).toBe('budget')
    expect(tight.body.view.chars).toBeLessThanOrEqual(200)

    const notFound = await get('/api/harness/knowledge-facts/expand?node=no-such')
    expect(notFound.status).toBe(404)
    expect(notFound.body.ok).toBe(false)
    expect(notFound.body.error).toContain('节点不存在')
  })

  it('scope 逃逸 400；不可扫描 scope 返回 available:false 且 view=null', async () => {
    const escaped = await get(`/api/harness/knowledge-facts/expand?scope=${encodeURIComponent('..')}`)
    expect(escaped.status).toBe(400)
    const missing = await get('/api/harness/knowledge-facts/expand?scope=nope')
    expect(missing.status).toBe(200)
    expect(missing.body.available).toBe(false)
    expect(missing.body.view).toBeNull()
    expect(missing.body.report.problems.join('；')).toContain('扫描目录不存在')
  })
})
