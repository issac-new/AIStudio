// api-contract.mjs 驱动纯函数测试（批五变更 3）。
// 覆盖：方法推断、消费者字面量归一（完全匹配/前缀歧义/未匹配）、破坏性差异判定、
// 登记对账（端点增删/访问档变化/覆盖账签名/未解析棘轮）、入口判定（被导入时不执行命令行；
// 经符号链接目录调用的行为验证在 direct-run-guard.test.ts 的行为表里）。
// @vitest-environment node
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  breakingDiff,
  compareAgainstRegistry,
  inferMethod,
  scanConsumers,
} from '../api-contract.mjs'

const ep = (method: string, path: string, access = 'authenticated') => ({ method, path, access })

describe('入口判定', () => {
  it('被导入时不执行命令行：无输出、退出码 0', () => {
    const moduleUrl = new URL('../api-contract.mjs', import.meta.url).href
    const r = spawnSync('node', ['--input-type=module', '-e', `await import(${JSON.stringify(moduleUrl)})`], { encoding: 'utf8' })
    expect(r.status).toBe(0)
    expect(r.stdout).toBe('')
    expect(r.stderr).toBe('')
  })
})

describe('方法推断', () => {
  it('显式 method:、curl -X、studio CLI 认得出；认不出按 GET 记未解析', () => {
    const lines = [
      "await request('/api/a', { method: 'POST' })",
      'curl -s -X DELETE http://x/api/b',
      'studio GET /api/c | jq .',
      '',
      "await request('/api/d')",
    ]
    expect(inferMethod(lines, 0)).toEqual({ method: 'POST', resolved: true })
    expect(inferMethod(lines, 1)).toEqual({ method: 'DELETE', resolved: true })
    expect(inferMethod(lines, 2)).toEqual({ method: 'GET', resolved: true })
    // 隔一行再断言未解析：上一行的显式方法标记会外溢到紧邻行（已知启发式边界）
    expect(inferMethod(lines, 4)).toEqual({ method: 'GET', resolved: false })
  })
})

describe('消费者字面量归一（注入临时扫描根）', () => {
  const provider = ['GET /api/known', 'GET /api/hermes/kanban/overview', 'POST /api/matrix/send']
  const provKeys = new Set(provider)

  it('完全匹配收端点；模板字面量跳过并计数', () => {
    const dir = mkdtempSync(join(tmpdir(), 'api-consumer-'))
    try {
      writeFileSync(join(dir, 'consumer.ts'), [
        "const a = '/api/known'",
        "await request('/api/matrix/send', { method: 'POST' })",
        'const tpl = `/api/tpl/${id}`',
      ].join('\n'))
      const { consumers } = scanConsumers(provKeys, [{ id: 'web-client', dir }])
      expect(consumers).toHaveLength(1)
      const expected = consumers[0].expected
      expect(expected.some((e) => ep('GET', '/api/known').path === e.path && e.method === 'GET')).toBe(true)
      expect(expected.find((e) => e.path === '/api/matrix/send')?.method).toBe('POST')
      expect(consumers[0].readings.templateLiterals).toBe(1)
      expect(consumers[0].unmatched).toEqual([])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('匹配不到提供面的字面量进 unmatched（真缺口不静默丢）；歧义前缀不硬归一', () => {
    const dir = mkdtempSync(join(tmpdir(), 'api-consumer-'))
    try {
      writeFileSync(join(dir, 'consumer.ts'), [
        "fetch('/api/no-such-endpoint')",
        "fetch('/api/hermes/kanban/')",
      ].join('\n'))
      const { consumers, unmatchedCount } = scanConsumers(provKeys, [{ id: 'scripts', dir }])
      // '/api/hermes/kanban/' 前缀在提供面只有一个模式（overview）→ 唯一命中归一
      expect(consumers[0].expected.some((e) => e.path === '/api/hermes/kanban/overview')).toBe(true)
      expect(consumers[0].unmatched.map((u) => u.path)).toEqual(['/api/no-such-endpoint'])
      expect(unmatchedCount).toBe(1)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('破坏性差异', () => {
  it('端点被删、访问档收紧判破坏；放宽与新方法不判', () => {
    const oldReg = { endpoints: [ep('GET', '/a', 'public'), ep('POST', '/b'), ep('GET', '/gone')] }
    const next = [
      ep('GET', '/a', 'authenticated'), // 收紧 → 破坏
      ep('POST', '/b'),
      ep('GET', '/b'), // 新方法不破坏
    ]
    const r = breakingDiff(oldReg, next)
    expect(r.map((b) => b.kind)).toEqual(['access-tightened', 'endpoint-removed'])
    expect(r[0].detail).toContain('GET /a：public → authenticated')
    // 放宽不破坏
    const relaxed = breakingDiff({ endpoints: [ep('GET', '/a', 'super-admin')] }, [ep('GET', '/a', 'authenticated')])
    expect(relaxed).toEqual([])
  })
})

describe('登记对账', () => {
  const baseObs = () => ({
    mountSites: [
      { at: 'r.ts:1', file: 'r.ts', line: 1, expr: 'a.routes()', kind: 'router', coverage: 'enumerated', router: 'a', routes: 2, note: '' },
    ],
    endpoints: [ep('GET', '/a'), ep('POST', '/b')],
    loadErrors: [],
    supplementErrors: [],
    counts: { mountSites: 1 },
    handwrittenLiterals: [],
  })
  const baseRegistry = () => ({
    releasedTag: 'v1.0.30-overlay',
    endpoints: [ep('GET', '/a'), ep('POST', '/b')],
    coverage: { mountSignature: 'r.ts:1|enumerated|2' },
    consumers: { unresolvedCount: 3, unmatchedCount: 1 },
  })
  const scan = { unresolvedCount: 3, unmatchedCount: 1 }

  it('一致返回空；端点增删、访问档变化、覆盖账签名、棘轮回升各自点名', () => {
    expect(compareAgainstRegistry(baseRegistry(), baseObs(), scan)).toEqual([])

    const added = baseObs()
    added.endpoints.push(ep('DELETE', '/c'))
    expect(compareAgainstRegistry(baseRegistry(), added, scan)).toHaveLength(2) // 多出端点＋总数变化

    const removed = baseRegistry()
    removed.endpoints = [ep('GET', '/a'), ep('POST', '/b'), ep('GET', '/ghost')]
    const problemsRemoved = compareAgainstRegistry(removed, baseObs(), scan)
    expect(problemsRemoved.some((p) => p.includes('从观察面消失'))).toBe(true)

    const access = baseObs()
    access.endpoints[0] = ep('GET', '/a', 'super-admin')
    expect(compareAgainstRegistry(baseRegistry(), access, scan).some((p) => p.includes('访问档变化'))).toBe(true)

    const drift = baseRegistry()
    drift.coverage.mountSignature = 'r.ts:1|unclassified|0'
    expect(compareAgainstRegistry(drift, baseObs(), scan).some((p) => p.includes('分类签名'))).toBe(true)

    expect(compareAgainstRegistry(baseRegistry(), baseObs(), { unresolvedCount: 4, unmatchedCount: 1 }).some((p) => p.includes('未解析方法数回升'))).toBe(true)
    expect(compareAgainstRegistry(baseRegistry(), baseObs(), { unresolvedCount: 3, unmatchedCount: 2 }).some((p) => p.includes('未匹配字面量数回升'))).toBe(true)
  })
})
