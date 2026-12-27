// api-contract.mjs 消费者扫描的两处订正测试（批五变更 3 订正，规格 2026-12-10-retro-batch5-gate-infrastructure）。
// 一、方法推断：只在「包住这个字面量的那次调用」的原文里找方法标记。旧实现取「本行＋上一行」，并列的两个
//   调用各占一行时，上一行的 method 标记会外溢到下一行——2026-12-12 路径叠写修复后消费者矩阵门首次真核对，
//   把 scripts/regression/governance-rsi-walkthrough.mjs 的一条 GET 调用判成 POST，门转红，由此订正。
// 二、字面量归一：按路径段匹配提供面模式。旧实现做字符串前缀匹配，会把更长的字面量错归到较短的接口上
//   （推演探针拿不存在的编号调反馈接口，被归到列表接口），由此订正。
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CONSUMER_ROOTS, inferMethod, scanConsumers } from '../api-contract.mjs'

const linesOf = (...lines: string[]) => lines

describe('方法推断的上下文边界', () => {
  it('并列两行各是一次调用：上一行的 method 标记不外溢到本行', () => {
    const lines = linesOf(
      "promote: (id, body) => call(`/api/harness/workbench/proposals/${id}/promote`, { method: 'POST', body: JSON.stringify(body) }),",
      "overview: () => call('/api/harness/workbench/overview'),",
    )
    expect(inferMethod(lines, 1, "overview: () => call(".length, "overview: () => call('/api/harness/workbench/overview'".length)).toEqual({ method: 'GET', resolved: false })
    // 不给位置时按本行第一个 /api/ 字面量推断，结论相同
    expect(inferMethod(lines, 1)).toEqual({ method: 'GET', resolved: false })
    // 上一行自己的标记仍然认得
    expect(inferMethod(lines, 0)).toEqual({ method: 'POST', resolved: true })
  })

  it('跨行调用：method 选项写在字面量之后的续行里也认得', () => {
    const lines = linesOf(
      "await authFetch(`/api/x/${id}`, {",
      "  method: 'DELETE',",
      '})',
    )
    expect(inferMethod(lines, 0)).toEqual({ method: 'DELETE', resolved: true })
  })

  it('续行里的字面量：调用在上一行开起、method 在上一行也认得', () => {
    const lines = linesOf(
      "await request({ method: 'POST', body, path:",
      "  '/api/x' })",
    )
    expect(inferMethod(lines, 1)).toEqual({ method: 'POST', resolved: true })
  })

  it('同一行两次调用：前一次的标记不归后一次', () => {
    const line = "a('/api/x', { method: 'POST' }), b('/api/y')"
    const second = line.indexOf("'/api/y'")
    expect(inferMethod([line], 0, second, second + "'/api/y'".length)).toEqual({ method: 'GET', resolved: false })
    expect(inferMethod([line], 0)).toEqual({ method: 'POST', resolved: true })
  })

  it('命令行一行流与调用名里的动词照旧认得', () => {
    expect(inferMethod(['curl -s -X DELETE http://x/api/b'], 0)).toEqual({ method: 'DELETE', resolved: true })
    expect(inferMethod(['studio GET /api/c | jq .'], 0)).toEqual({ method: 'GET', resolved: true })
    expect(inferMethod(["await api.remove('/api/x')"], 0)).toEqual({ method: 'DELETE', resolved: true })
  })

  it('位置参数形态：紧挨在路径之前的方法字面量认得，其它实参不当方法', () => {
    expect(inferMethod(["call('POST', '/api/x', body)"], 0)).toEqual({ method: 'POST', resolved: true })
    expect(inferMethod(["await call('PATCH', '/api/x', { id })"], 0)).toEqual({ method: 'PATCH', resolved: true })
    expect(inferMethod(["call(name, '/api/x')"], 0)).toEqual({ method: 'GET', resolved: false })
    expect(inferMethod(["call('/api/x', 'POST')"], 0)).toEqual({ method: 'GET', resolved: false })
  })

  it('扫描入口把字面量位置传给推断：并列两行的第二条按未解析记', () => {
    const dir = mkdtempSync(join(tmpdir(), 'api-infer-'))
    try {
      writeFileSync(join(dir, 'c.ts'), [
        "call('/api/a', { method: 'POST' }),",
        "call('/api/b'),",
      ].join('\n'))
      const { consumers } = scanConsumers(new Set(['POST /api/a', 'GET /api/b']), [{ id: 'scripts', dir }])
      const b = consumers[0].expected.find((e) => e.path === '/api/b')
      expect(b?.method).toBe('GET')
      expect(b?.unresolvedMethod).toBe(true)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('字面量归一：按路径段匹配提供面模式', () => {
  const provider = new Set([
    'GET /api/hermes/proactivity/interventions',
    'POST /api/hermes/proactivity/interventions/:id/feedback',
    'GET /api/x/:id',
    'GET /api/x/static',
    'GET /api/kanban/overview',
  ])
  const scan = (lines: string[]) => {
    const dir = mkdtempSync(join(tmpdir(), 'api-normalize-'))
    try {
      writeFileSync(join(dir, 'c.mjs'), lines.join('\n'))
      return scanConsumers(provider, [{ id: 'sim-harness', dir }]).consumers[0]
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }

  it('拼了具体编号的字面量归到同段数的参数模式，不归到更短的接口', () => {
    const c = scan(["call('POST', '/api/hermes/proactivity/interventions/definitely-not-exist/feedback', { outcome: 'accepted' })"])
    expect(c.expected).toEqual([
      { method: 'POST', path: '/api/hermes/proactivity/interventions/:id/feedback', unresolvedMethod: false },
    ])
    expect(c.unmatched).toEqual([])
  })

  it('静态段对不上、段数不同的字面量不归一，进未匹配', () => {
    const c = scan([
      "call('GET', '/api/x/static/detail')",
      "call('GET', '/api/kanbanish')",
    ])
    expect(c.expected).toEqual([])
    expect(c.unmatched.map((u) => u.path)).toEqual(['/api/x/static/detail', '/api/kanbanish'])
  })

  it('只写到前缀的字面量在唯一命中时归一', () => {
    const c = scan(["call('GET', '/api/kanban/')"])
    expect(c.expected.map((e) => `${e.method} ${e.path}`)).toEqual(['GET /api/kanban/overview'])
  })
})

// 2026-12-27 v1.0.38 发版第二次准出链判红后的两处订正（规格 2026-12-27-release-v1.0.38-overlay）。
// 三、方法比较：字面量不包在调用里，而是与同一个条件里的方法比较并列——测试里的假 fetch 桩常见
//   `ctx.method === 'POST' && ctx.path === '/api/…'`；方法明明写着，推断却不认，计成「未解析」。
// 四、提供方镜像：覆盖层里同步进来的上游模块（`runtime/gateway/platforms/api_server.py` 是智能体网关
//   自带接口服务端）提供 `/api/sessions/…` 这些路径，不是调用方；消费者扫描把它扫进去，未匹配数回升 34。
describe('方法比较与字面量并列时认出方法', () => {
  it('同一行只有一个字面量、一种方法比较：按那个方法记', () => {
    expect(inferMethod(["if (ctx.method === 'POST' && ctx.path === '/api/harness/sim-launch/stop') stopHits += 1"], 0))
      .toEqual({ method: 'POST', resolved: true })
    expect(inferMethod(["if (ctx.method === 'GET' && ctx.path === '/api/harness/sim-launch/status') {"], 0))
      .toEqual({ method: 'GET', resolved: true })
    expect(inferMethod(["if method == 'DELETE' and path == '/api/y':"], 0)).toEqual({ method: 'DELETE', resolved: true })
  })

  it('两个并列分支各带各的方法、或同一行两个字面量：不猜，照旧按未解析记', () => {
    expect(inferMethod(["if (ctx.method === 'GET' && ctx.path === '/api/a') {} else if (ctx.method === 'POST' && ctx.path === '/api/b') {}"], 0))
      .toEqual({ method: 'GET', resolved: false })
    expect(inferMethod(["if (ctx.method === 'POST' && ctx.path === '/api/a') x(ctx.path === '/api/b')"], 0))
      .toEqual({ method: 'GET', resolved: false })
  })

  it('赋值不是比较：`opts.method = "POST"` 不当作本行字面量的方法', () => {
    expect(inferMethod(["opts.method = 'POST'; call('/api/c')"], 0)).toEqual({ method: 'GET', resolved: false })
  })
})

describe('消费者扫描排除提供方镜像', () => {
  it('根上声明的排除路径不进扫描；不声明就照常扫到', () => {
    const dir = mkdtempSync(join(tmpdir(), 'api-exclude-'))
    try {
      writeFileSync(join(dir, 'a.ts'), "call('/api/a')\n")
      mkdirSync(join(dir, 'mirror'))
      writeFileSync(join(dir, 'mirror', 'api_server.py'), "path='/api/sessions/{session_id}/chat'\npath='/api/jobs'\n")
      const provider = new Set(['GET /api/a'])
      const withExclude = scanConsumers(provider, [{ id: 'agent-runtime', dir, exclude: ['mirror/api_server.py'] }])
      expect(withExclude.unmatchedCount).toBe(0)
      expect(withExclude.consumers[0].readings).toEqual({ unresolvedMethods: 1, unmatchedLiterals: 0, templateLiterals: 0 })
      const without = scanConsumers(provider, [{ id: 'agent-runtime', dir }])
      expect(without.unmatchedCount).toBe(2)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('生产配置里被排除的每一条都是上游模块的镜像（上游基线的入库树里有同名文件），不是覆盖层自己的代码', () => {
    const excluded = CONSUMER_ROOTS.flatMap((r) => (r.exclude ?? []).map((p) => ({ dir: r.dir, path: p })))
    expect(excluded.length).toBeGreaterThan(0)
    for (const { dir, path } of excluded) {
      expect(dir, '排除只允许用在运行时覆盖层这一根').toBe('runtime')
      // 看「入库树」而不是看磁盘：注入态会把覆盖层自己的文件也部署进上游目录，磁盘上有同名文件说明不了它是镜像
      const tracked = spawnSync('git', ['ls-files', '--error-unmatch', `vendor/hermes-agent/${path}`], { cwd: resolve(__dirname, '../..'), encoding: 'utf8' })
      expect(tracked.status, `${path} 不在上游基线的入库树里，不能按镜像排除`).toBe(0)
    }
  })
})
