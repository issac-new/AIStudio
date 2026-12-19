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

// 2026-12-19 L055 补：默认专家骨架读仓内域索引表；显式骨架文件优先。
describe('默认专家骨架（域索引表）', () => {
  const DAY = 86_400_000
  function seedIndexes(): void {
    writeFileSync(join(dir, 'AGENTS.md'), '# 仓\n## 目录导航\n| 路径 | 作用 |\n|---|---|\n| `custom/server/` | Koa 服务端扩展 |\n| `custom/client/` | Vue 客户端扩展 |\n')
    writeFileSync(join(dir, 'custom', 'server', 'AGENTS.md'), '## 关键域索引\n| 域 | 职责 |\n|---|---|\n| `a.ts` | 登录接口 |\n')
  }

  it('没配显式骨架时读三份域索引表建骨架，报告披露来源；中文按职责描述寻址命中；锚点有效率有了读数', async () => {
    seedIndexes()
    const mod = await import('../harness-controller')
    mod._resetKnowledgeFactsCacheForTests()
    const { body } = await get('/api/harness/knowledge-facts')
    expect(body.report.skeletonSource).toEqual({
      kind: 'default',
      sources: [{ path: 'AGENTS.md', nodes: 2 }, { path: 'custom/server/AGENTS.md', nodes: 1 }],
      problems: [],
    })
    expect(body.report.skeleton.map((n: any) => `${n.kind}:${n.title}`)).toEqual(['skeleton:custom/client', 'skeleton:custom/server'])
    expect(body.report.skeleton.every((n: any) => n.childCount === 1)).toBe(true)
    expect(body.report.verification.stale).toBe(0)

    const hit = await get(`/api/harness/knowledge-facts/address?q=${encodeURIComponent('登录')}`)
    expect(hit.body.result.hits.map((h: any) => h.nodeId)).toEqual(['skel:custom/server/AGENTS.md:a.ts'])
    expect(hit.body.result.hits[0].pathTitles).toEqual(['custom/server'])
    const health = await get('/api/harness/knowledge-facts/ai-health')
    expect(health.body.report.anchorValidity).toMatchObject({ score: 100 })
    expect(health.body.report.anchorValidity.note).toContain('骨架节点 verified 3')
  })

  it('成文时间取索引文件修改时间，代码晚于它即判成文后变更；域索引被改写后缓存键更换，读到新骨架', async () => {
    seedIndexes()
    const now = Date.now()
    // 索引两天前写成，代码一天前又改过
    for (const rel of ['AGENTS.md', 'custom/server/AGENTS.md']) utimesSync(join(dir, rel), (now - 2 * DAY) / 1000, (now - 2 * DAY) / 1000)
    for (const rel of ['custom/server/a.ts', 'custom/client/view.vue']) utimesSync(join(dir, rel), (now - DAY) / 1000, (now - DAY) / 1000)
    const mod = await import('../harness-controller')
    mod._resetKnowledgeFactsCacheForTests()
    const before = await get(`/api/harness/knowledge-facts/address?q=${encodeURIComponent('登录')}`)
    expect(before.body.result.hits).toHaveLength(1)
    const calib = await get('/api/harness/knowledge-facts/calibration')
    // 三个骨架节点（两个目录域 + 文件行）下的代码都晚于成文时间 → 都是成文后变更；5 个叶锚点成立 → fresh
    expect(calib.body.report.summary).toEqual({ fresh: 5, stale: 0, drifted: 3, consultedThenChanged: 0, unknown: 0 })
    expect(calib.body.report.anchoredNodes).toBe(8)
    expect(calib.body.report.attention.map((a: { nodeId: string; suggestion: string }) => `${a.suggestion}:${a.nodeId}`)).toEqual([
      'review:skel:AGENTS.md:custom/client',
      'review:skel:AGENTS.md:custom/server',
      'review:skel:custom/server/AGENTS.md:a.ts',
    ])

    // 改写索引（职责换了说法）：缓存键随来源文件指纹更换
    writeFileSync(join(dir, 'custom', 'server', 'AGENTS.md'), '## 关键域索引\n| 域 | 职责 |\n|---|---|\n| `a.ts` | 鉴权入口 |\n')
    const after = await get(`/api/harness/knowledge-facts/address?q=${encodeURIComponent('鉴权')}`)
    expect(after.body.result.hits.map((h: any) => h.title)).toEqual(['a.ts'])
    expect((await get(`/api/harness/knowledge-facts/address?q=${encodeURIComponent('登录')}`)).body.result.hits).toEqual([])
  })

  it('显式骨架文件优先于域索引：来源记 env；显式骨架坏档时记 problem 回落算法树，不悄悄改用域索引', async () => {
    seedIndexes()
    writeFileSync(join(dir, 'skeleton.json'), JSON.stringify([{ id: 'x', title: '显式骨架' }]))
    process.env.KNOWLEDGE_FACTS_SKELETON = join(dir, 'skeleton.json')
    const mod = await import('../harness-controller')
    mod._resetKnowledgeFactsCacheForTests()
    const env = await get('/api/harness/knowledge-facts')
    expect(env.body.report.skeletonSource).toEqual({ kind: 'env', sources: [{ path: 'skeleton.json', nodes: 1 }], problems: [] })
    expect(env.body.report.skeleton.map((n: any) => n.title)).toEqual(['显式骨架', '未归类'])

    writeFileSync(join(dir, 'skeleton.json'), '{bad skeleton')
    mod._resetKnowledgeFactsCacheForTests()
    const bad = await get('/api/harness/knowledge-facts')
    expect(bad.body.report.skeletonSource.kind).toBe('env')
    expect(bad.body.report.problems.join('；')).toContain('专家骨架读取失败')
    expect(bad.body.report.skeleton.map((n: any) => n.title)).toEqual(['client', 'server'])
  })
})

// 2026-12-18 L055：树形寻址、代码库 AI 健康度与开关映射读数。
describe('/api/harness/knowledge-facts/address', () => {
  it('按决策焦点寻址：返回命中路径、命中词与按预算的详情视图', async () => {
    const { status, body } = await get(`/api/harness/knowledge-facts/address?q=${encodeURIComponent('alpha boot')}&budget=2000`)
    expect(status).toBe(200)
    expect(body.available).toBe(true)
    expect(body.result.tokens).toEqual(['alpha', 'boot'])
    expect(body.result.unmatched).toEqual([])
    // 环境变量叶的摘要里虽有所在符号名 alpha，但生成摘要不参与命中：只出 symbols alpha 与 boot
    expect(body.result.hits.map((h: any) => h.title.split('（')[0]).sort()).toEqual(['alpha', 'boot'])
    const alpha = body.result.hits.find((h: any) => h.title.startsWith('alpha'))
    expect(alpha.pathTitles).toEqual(['server', 'a.ts'])
    expect(alpha.view.nodes[0].detail).toContain('alpha 位于 custom/server/a.ts:1')
    expect(body.result.budgetChars).toBe(2000)
  })

  it('无命中不猜：全未命中返回空命中与注记；排除词命中的节点点名在 excluded', async () => {
    mkdirSync(join(dir, 'custom', 'server', '__tests__'), { recursive: true })
    writeFileSync(join(dir, 'custom', 'server', '__tests__', 'a.test.ts'), "import { alpha } from '../a'\nit('a', () => alpha())\n")
    const mod = await import('../harness-controller')
    mod._resetKnowledgeFactsCacheForTests()

    const miss = await get(`/api/harness/knowledge-facts/address?q=${encodeURIComponent('zzzqqq')}`)
    expect(miss.status).toBe(200)
    expect(miss.body.result.hits).toEqual([])
    expect(miss.body.result.unmatched).toEqual(['zzzqqq'])
    expect(miss.body.result.notes.join('；')).toContain('不返回猜测结果')

    const excluded = await get(`/api/harness/knowledge-facts/address?q=${encodeURIComponent('alpha -test')}`)
    expect(excluded.body.result.hits.map((h: any) => h.nodeId)).toEqual(['symbol:custom/server/a.ts#alpha@1'])
    expect(excluded.body.result.excluded).toEqual([
      { nodeId: 'file:custom/server/__tests__/a.test.ts', title: 'a.test.ts', reason: '排除词命中：test' },
    ])
  })

  it('查询超长截断在 notes 披露；scope 逃逸 400；不可扫描 scope 返回 available:false', async () => {
    const long = await get(`/api/harness/knowledge-facts/address?q=${encodeURIComponent(`alpha ${'x'.repeat(1200)}`)}`)
    expect(long.status).toBe(200)
    expect(long.body.result.query.length).toBe(1000)
    expect(long.body.result.notes.join('；')).toContain('已截断')
    const escaped = await get('/api/harness/knowledge-facts/address?q=alpha&scope=..')
    expect(escaped.status).toBe(400)
    const missing = await get('/api/harness/knowledge-facts/address?q=alpha&scope=nope')
    expect(missing.status).toBe(200)
    expect(missing.body.available).toBe(false)
    expect(missing.body.result).toBeNull()
  })
})

describe('/api/harness/knowledge-facts/ai-health', () => {
  it('返回五维度总分与 80 分基线判定；锚点有效率无骨架时为 null', async () => {
    const { status, body } = await get('/api/harness/knowledge-facts/ai-health')
    expect(status).toBe(200)
    expect(body.ok).toBe(true)
    const report = body.report
    expect(report.available).toBe(true)
    expect(report.baseline).toBe(80)
    expect(report.dimensions.map((d: any) => d.id)).toEqual(['size', 'navigable', 'testProximity', 'fanOut', 'headerComment'])
    // 夹具：两个文件都无头注、无同名测试 → 体量/可定位/扇出 100，测试贴近/头注 0 → 55 分
    expect(report.score).toBe(55)
    expect(report.passed).toBe(false)
    expect(report.anchorValidity.score).toBeNull()
    expect(report.anchorValidity.note).toContain('没有配置专家骨架')
    expect(report.caveats.join('；')).toContain('本仓自定')
  })

  it('scope 逃逸 400；不可扫描 scope 返回 available:false 不造分', async () => {
    const escaped = await get('/api/harness/knowledge-facts/ai-health?scope=..')
    expect(escaped.status).toBe(400)
    const missing = await get('/api/harness/knowledge-facts/ai-health?scope=nope')
    expect(missing.status).toBe(200)
    expect(missing.body.report.available).toBe(false)
    expect(missing.body.report.score).toBeNull()
  })
})

describe('开关映射读数', () => {
  it('/knowledge-facts 的 stats 计入开关引用，flags 列出 key→引用数', async () => {
    writeFileSync(
      join(dir, 'custom', 'client', 'gate.ts'),
      "import { features } from '../../../config/features'\nexport function show() {\n  return features.pet\n}\n",
    )
    const mod = await import('../harness-controller')
    mod._resetKnowledgeFactsCacheForTests()
    const { body } = await get('/api/harness/knowledge-facts')
    expect(body.report.stats).toMatchObject({ flagRefs: 1, flagKeys: 1 })
    expect(body.report.flags).toEqual([{ key: 'pet', references: 1, testReferences: 0 }])
  })
})

// 2026-12-19 L055：规则矩阵、运行事实、轨迹校准三条只读端点。
const MINI_GATE_YAML = ['kind: Gate', 'metadata:', '  version: 0.1.0', '  id: L0.mini', '  description: 一句话', 'spec:', '  domain: L0', '  triggers:', '    - pre_commit', '  policy:', '    failure: block', ''].join('\n')

describe('/api/harness/knowledge-facts/rules', () => {
  it('四源读成规则行并带 文件:行 锚点；kind 过滤；开关消费者数来自代码事实；scope 逃逸 400', async () => {
    mkdirSync(join(dir, '.qgate', 'gates'), { recursive: true })
    writeFileSync(join(dir, '.qgate', 'gates', 'g.yaml'), MINI_GATE_YAML)
    mkdirSync(join(dir, 'config'), { recursive: true })
    writeFileSync(join(dir, 'config', 'mechanism-budget.json'), '{"sunset":[{"id":"a","owner":"o","reviewBy":"2027-01-01","retireWhen":"r"}]}\n')
    writeFileSync(join(dir, 'config', 'regression-matrix.json'), '{"axes":[{"id":"vitest","title":"t","scopes":["merge"],"prepush":"never","covers":[]}]}\n')
    writeFileSync(join(dir, 'config', 'features.ts'), "export const features = {\n  /** 说明。 */\n  pet: import.meta.env.VITE_CUSTOM_PET === 'true',\n}\n")
    writeFileSync(join(dir, 'custom', 'client', 'gate.ts'), "import { features } from '../../../config/features'\nexport function show() {\n  return features.pet\n}\n")
    const mod = await import('../harness-controller')
    mod._resetKnowledgeFactsCacheForTests()

    const { status, body } = await get('/api/harness/knowledge-facts/rules')
    expect(status).toBe(200)
    expect(body.report.available).toBe(true)
    expect(body.report.rows.map((r: string) => `${r.kind}:${r.id}@${r.source.path}:${r.source.line}`)).toEqual([
      'gate:L0.mini@.qgate/gates/g.yaml:4',
      'sunset:a@config/mechanism-budget.json:1',
      'regression-axis:vitest@config/regression-matrix.json:1',
      'feature-flag:flag:pet@config/features.ts:3',
    ])
    expect(body.report.rows[3].extra).toMatchObject({ default: false, consumers: 1, consumerFiles: 1 })

    const gates = await get('/api/harness/knowledge-facts/rules?kind=gate&limit=10')
    expect(gates.body.report.kinds).toEqual(['gate'])
    expect(gates.body.report.rows).toHaveLength(1)
    // 类别筛选只决定返回的行：四类计数照常全给
    expect(gates.body.report.stats.byKind).toEqual({ gate: 1, sunset: 1, 'regression-axis': 1, 'feature-flag': 1 })
    // 事实层不可用（scope 不可扫描）时消费者数是 null（未统计），不写成 0
    const noFacts = await get('/api/harness/knowledge-facts/rules?scope=nope&kind=feature-flag')
    expect(noFacts.body.report.rows[0].extra).toMatchObject({ consumers: null, testConsumers: null, consumerFiles: null })
    expect((await get('/api/harness/knowledge-facts/rules?scope=..')).status).toBe(400)
  })

  it('来源全缺：available:false 并点名缺席来源，不抛错', async () => {
    const prevRoot = process.env.KNOWLEDGE_FACTS_ROOT
    process.env.KNOWLEDGE_FACTS_ROOT = join(dir, 'empty-root')
    try {
      const mod = await import('../harness-controller')
      mod._resetKnowledgeFactsCacheForTests()
      const { status, body } = await get('/api/harness/knowledge-facts/rules')
      expect(status).toBe(200)
      expect(body.report.available).toBe(false)
      expect(body.report.problems.join('；')).toContain('门禁来源缺席')
    } finally {
      process.env.KNOWLEDGE_FACTS_ROOT = prevRoot
    }
  })
})

describe('/api/harness/knowledge-facts/runtime', () => {
  it('读 web-ui 状态根与仓内运行记录：来源行、事件与关系边、敏感字段不外泄；窗口天数生效', async () => {
    const prevHome = process.env.HERMES_WEB_UI_HOME
    process.env.HERMES_WEB_UI_HOME = join(dir, 'home')
    try {
      const nowMs = Date.now()
      const DAY = 86_400_000
      mkdirSync(join(dir, 'home', 'tool-exec-audit'), { recursive: true })
      writeFileSync(join(dir, 'home', 'tool-exec-audit', 'tool-exec.jsonl'), [
        JSON.stringify({ ts: nowMs - 1000, tool: 'Read', ok: true, profileId: 'work', runId: 'r' }),
        JSON.stringify({ ts: nowMs - 40 * DAY, tool: 'old', ok: true, profileId: 'work' }),
        '',
      ].join('\n'))
      mkdirSync(join(dir, '.qgate', 'runs'), { recursive: true })
      writeFileSync(join(dir, '.qgate', 'runs', 'run-20260101000000-aaaa.json'), JSON.stringify({ gateId: 'L0.x', trigger: 'pre_commit', startedAt: nowMs - 5000, verdict: 'PASS', changedPaths: ['custom/server/a.ts'], workspace: 'WS-SECRET' }))

      const { status, body } = await get('/api/harness/knowledge-facts/runtime')
      expect(status).toBe(200)
      expect(body.report.available).toBe(true)
      expect(body.report.windowDays).toBe(30)
      expect(body.report.sources.map((s: { id: string; events: number }) => `${s.id}:${s.events}`)).toEqual(['tool-exec-audit:1', 'execution-records:0', 'run-outcomes:0', 'gate-runs:1', 'gate-deny:0', 'gate-audit:0'])
      expect(body.report.edges.map((e: { from: string; to: string }) => `${e.from}->${e.to}`)).toEqual(['L0.x->PASS', 'pre_commit->L0.x', 'work->Read'])
      expect(body.report.stats.edgesTotal).toBe(3)
      expect(JSON.stringify(body)).not.toContain('WS-SECRET')
      expect((await get('/api/harness/knowledge-facts/runtime?days=1')).body.report.stats.events).toBe(2)
      expect((await get('/api/harness/knowledge-facts/runtime?days=365')).body.report.stats.events).toBe(3)
    } finally {
      process.env.HERMES_WEB_UI_HOME = prevHome
    }
  })
})

describe('/api/harness/knowledge-facts/calibration', () => {
  it('读轨迹信号并校准：信号计数、热节点点名被改的文件、没配骨架时 note 说明；配了过期骨架进待处置', async () => {
    mkdirSync(join(dir, '.qgate', 'runs'), { recursive: true })
    // 改动里混着 vendor 基线路径与已删除的文件：它们归属不到任何知识节点，不进信号（不然会把信号上限占满）
    writeFileSync(join(dir, '.qgate', 'runs', 'run-20260101000000-aaaa.json'), JSON.stringify({ gateId: 'L0.x', trigger: 'pre_commit', startedAt: Date.now() - 5000, verdict: 'PASS', changedPaths: ['custom/server/a.ts', 'vendor/hermes-agent/agent/a.py', 'custom/gone.ts'] }))
    const { status, body } = await get('/api/harness/knowledge-facts/calibration')
    expect(status).toBe(200)
    expect(body.report.available).toBe(true)
    expect(body.report.signals).toMatchObject({ available: true, total: 1, byKind: { edit: 1, read: 0, deny: 0 } })
    expect(body.report.signals.coverage.from).toBe(body.report.signals.coverage.to)
    expect(body.report.notes.join('；')).toContain('2 条轨迹信号的路径不在事实层扫描范围内')
    expect(body.report.hotNodes.map((h: { nodeId: string }) => h.nodeId)).toContain('file:custom/server/a.ts')
    expect(body.report.summary).toMatchObject({ fresh: 5, stale: 0, drifted: 0, consultedThenChanged: 0 })
    expect(body.report.notes.join('；')).toContain('未配置专家骨架')

    writeFileSync(join(dir, 'skeleton.json'), JSON.stringify([{ id: 'x', title: '过期域', anchors: [{ path: 'custom/server/gone.ts' }] }]))
    process.env.KNOWLEDGE_FACTS_SKELETON = join(dir, 'skeleton.json')
    const mod = await import('../harness-controller')
    mod._resetKnowledgeFactsCacheForTests()
    const withSkeleton = await get('/api/harness/knowledge-facts/calibration')
    expect(withSkeleton.body.report.attention).toEqual([
      expect.objectContaining({ nodeId: 'skel:x', freshness: 'stale', suggestion: 'reextract' }),
    ])
  })

  it('scope 逃逸 400；不可扫描 scope → available:false', async () => {
    expect((await get('/api/harness/knowledge-facts/calibration?scope=..')).status).toBe(400)
    const missing = await get('/api/harness/knowledge-facts/calibration?scope=nope')
    expect(missing.status).toBe(200)
    expect(missing.body.report.available).toBe(false)
  })
})
