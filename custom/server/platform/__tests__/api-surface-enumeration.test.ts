// API 面枚举器纯函数测试（批五变更 3，规格 2026-12-10-retro-batch5-gate-infrastructure）。
// 覆盖：挂载点分类、运行期读栈（带前缀路由器不叠写）、静态抽取（单模块）与额外模块抽取、
// '/router' 路径片段不误报、resolveRouterMount 的 extraModules 合并。加载读栈的主流程靠真树 observe
// 实测（见规格验证节），登记端点面对路由政策的逐条交叉核对另见 api-contract-policy-crosscheck 守门。
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, afterEach } from 'vitest'
import {
  classifyMount,
  extractStaticExtraRoutes,
  extractStaticRoutes,
  findMountExpressions,
  resolveRouterMount,
  routerEndpoints,
  type SupplementDeclaration,
} from '../api-surface-enumeration'

describe('运行期读栈', () => {
  it('带 opts.prefix 的路由器：层路径已含前缀，直接取用，不再叠拼前缀', () => {
    // @koa/router 在 register 末尾对每个路由层执行 setPrefix(opts.prefix)，stack 里的 path 已是全路径。
    const router = {
      opts: { prefix: '/api/approvals' },
      stack: [
        { path: '/api/approvals/pending', methods: ['GET', 'HEAD'] },
        { path: '/api/approvals/:id/decide', methods: ['POST'] },
        { path: '(.*)', methods: [] },
        { path: /^\/api\/x\//, methods: ['GET'] },
      ],
    }
    expect(routerEndpoints(router)).toEqual({
      endpoints: [
        { method: 'GET', path: '/api/approvals/pending' },
        { method: 'POST', path: '/api/approvals/:id/decide' },
      ],
      regexpRoutes: [String(/^\/api\/x\//)],
    })
  })
})

describe('挂载点分类', () => {
  it('routes()/allowedMethods()/中间件三分类，表达式空白归一', () => {
    // classifyMount 吃的是归一后的挂载表达式（不含 app.use( 外壳）
    expect(classifyMount('inlineNotes.routes()')).toEqual({ kind: 'router', receiver: 'inlineNotes' })
    expect(classifyMount('kanban.allowedMethods()')).toEqual({ kind: 'allowed-methods', receiver: null })
    expect(classifyMount('cors()')).toEqual({ kind: 'middleware', receiver: null })
    expect(classifyMount('setupCommandPostWebSockets(io)')).toEqual({ kind: 'middleware', receiver: null })
  })

  it('findMountExpressions 逐个挂载点带行号；同名文件去重由调用方做', () => {
    const src = [
      'app.use(a.routes())',
      'app.use(b.allowedMethods())',
      'app.use(passport.initialize())',
    ].join('\n')
    const mounts = findMountExpressions('/x/routes.ts', src)
    expect(mounts.map((m) => [m.line, m.kind])).toEqual([[1, 'router'], [2, 'allowed-methods'], [3, 'middleware']])
    expect(mounts[0].expr).toBe('a.routes()')
  })
})

describe('静态抽取（单模块）', () => {
  const good = [
    "import Router from '@koa/router'",
    'const router = new Router()',
    "router.get('/api/x/list', handler)",
    "router.post('/api/x', handler)",
    'return router',
  ].join('\n')

  it('抽全部动词字面量路径，return 不算其它用法', () => {
    const r = extractStaticRoutes(good)
    expect(r.errors).toEqual([])
    expect(r.otherUses).toEqual([])
    expect(r.routes.map((x) => `${x.method} ${x.path}`)).toEqual(['GET /api/x/list', 'POST /api/x'])
  })

  it("模块路径片段里的 /router（如 '@koa/router'）不误报为路由变量用法", () => {
    const r = extractStaticRoutes(good)
    expect(r.errors).toEqual([])
  })

  it('对象简写返回 tolerated；交给别的函数算其它用法', () => {
    const shorthand = good.replace('return router', 'return { router, overview }')
    expect(extractStaticRoutes(shorthand).otherUses).toEqual([])
    const passed = good.replace('return router', 'setup(router)')
    const r = extractStaticRoutes(passed)
    expect(r.otherUses).toHaveLength(1)
    expect(r.errors).toEqual([])
  })

  it('路径非字面量、带插值、不以 / 开头、嵌套 .use(routes()) 都按错误处理不漏报', () => {
    const cases: Array<[string, string]> = [
      ["router.get(prefix + '/x', h)", '路径不是字面量'],
      ["router.get(`/api/x/${id}`, h)", '带插值'],
      ["router.get('api/x', h)", '不以 / 开头'],
      ["router.use(sub.routes())", '嵌套挂载'],
    ]
    for (const [line, hint] of cases) {
      const r = extractStaticRoutes(`const router = new Router()\n${line}\nreturn router`)
      expect(r.errors.some((e) => e.includes(hint)), `${hint}: ${JSON.stringify(r.errors)}`).toBe(true)
    }
  })

  it('new Router 次数不是一（0/2）按错误处理', () => {
    expect(extractStaticRoutes("const a = new Router()\nconst b = new Router()").errors.length).toBeGreaterThan(0)
    expect(extractStaticRoutes('const x = 1').errors.length).toBeGreaterThan(0)
  })
})

describe('额外模块抽取（extraModules）', () => {
  it('只抽追加的动词字面量；出现 new Router 即报声明指错文件', () => {
    const extra = [
      "router.get('/api/graph/engine', h)",
      "router.get('/api/graph/mind', h)",
    ].join('\n')
    const r = extractStaticExtraRoutes(extra, 'router')
    expect(r.errors).toEqual([])
    expect(r.routes.map((x) => x.path)).toEqual(['/api/graph/engine', '/api/graph/mind'])
    expect(extractStaticExtraRoutes('const router = new Router()', 'router').errors[0]).toContain('指错了文件')
  })

  it('额外模块的非字面量路径与嵌套挂载同样报错不漏', () => {
    expect(extractStaticExtraRoutes("router.get(makePath(), h)", 'router').errors[0]).toContain('不是字面量')
    expect(extractStaticExtraRoutes('router.use(sub.routes())', 'router').errors[0]).toContain('嵌套挂载')
  })
})

describe('resolveRouterMount 的 extraModules 合并', () => {
  it('主模块与额外模块的路由合并为 supplement 覆盖；抽取错误进 supplementErrors', () => {
    const dir = mkdtempSync(join(tmpdir(), 'api-surface-test-'))
    try {
      mkdirSync(join(dir, 'custom/server'), { recursive: true })
      writeFileSync(join(dir, 'custom/server/graph-rest.ts'), [
        'export function createGraphRunRouter() {',
        '  const router = new Router()',
        "  router.get('/api/graph/runs', h)",
        '  return router',
        '}',
      ].join('\n'))
      writeFileSync(join(dir, 'custom/server/graph-assembly.ts'), [
        "router.get('/api/graph/engine', h)",
      ].join('\n'))
      const supplement: SupplementDeclaration = {
        mount: 'vendor/x/routes.ts#graphAssembly.router.routes()',
        module: 'custom/server/graph-rest.ts',
        extraModules: ['custom/server/graph-assembly.ts'],
        note: '两模块',
      }
      const report = { loadErrors: [], supplementErrors: [], regexpRoutes: [], emptyRouters: [] }
      const outcome = resolveRouterMount({
        root: dir,
        fileRel: 'vendor/x/routes.ts',
        expr: 'graphAssembly.router.routes()',
        receiver: 'graphAssembly.router',
        imported: false,
        moduleFile: null,
        supplement,
        loadModule: () => ({}),
        report,
      })
      expect(outcome.coverage).toBe('supplement')
      expect(outcome.source).toBe('static')
      expect(outcome.routes.map((r) => r.path)).toEqual(['/api/graph/runs', '/api/graph/engine'])

      const badReport = { loadErrors: [], supplementErrors: [], regexpRoutes: [], emptyRouters: [] }
      const bad = resolveRouterMount({
        root: dir,
        fileRel: 'vendor/x/routes.ts',
        expr: 'graphAssembly.router.routes()',
        receiver: 'graphAssembly.router',
        imported: false,
        moduleFile: null,
        supplement: { ...supplement, extraModules: ['custom/server/absent.ts'] },
        loadModule: () => ({}),
        report: badReport,
      })
      expect(bad.coverage).toBe('unclassified')
      expect(badReport.supplementErrors.length).toBe(1)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

afterEach(() => {
  // 各用例自含临时目录；此处留空保持 afterEach 导入对齐既有守卫写法
})
