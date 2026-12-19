// 判断权地图与判断负载读数的只读路由守门（2026-12-19 吸收 L054）：真 Koa + fetch，
// 各来源目录指到临时目录，夹具按用例写，不读本机的真实账本。
// 同日后续批补：两个读模型的文案随 locale 返回；浏览器放行带「网络名单未配置」提示的条数（P242 只告警）。
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer, type Server } from 'node:http'

let dir = ''
let server: Server
let port = 0
const saved: Record<string, string | undefined> = {}
const ENV_KEYS = [
  'POLICY_DECISION_DIR', 'HERMES_WEB_UI_HOME', 'HERMES_HOME', 'HERMES_KANBAN_HOME',
  'AGENT_IDENTITY_STORE', 'HERMES_AUTONOMY_LADDER_DIR', 'HERMES_TOOL_ENFORCE_MODE', 'HERMES_TOOL_ENFORCE',
  // 执法审批单存在系统临时目录（$TMPDIR/hermes-enforce-approvals），不随 HERMES_HOME 隔离，
  // 不单独指开就会读到他人在途的真实挂单。
  'HERMES_ENFORCE_APPROVALS_DIR',
  'HERMES_TOOL_POLICY_DIR',
] as const

const get = async (path: string): Promise<{ status: number; body: any }> => {
  const res = await fetch(`http://127.0.0.1:${port}${path}`)
  return { status: res.status, body: await res.json() }
}

/** 与决策账日文件同一个日戳口径（本地时间）。 */
const stampOf = (ms: number): string => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const ledgerDir = (): string => process.env.POLICY_DECISION_DIR as string
const historyFile = (): string => join(dir, 'web', 'approvals', 'history.json')

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'decision-rights-http-'))
  for (const key of ENV_KEYS) {
    saved[key] = process.env[key]
    delete process.env[key]
  }
  const web = join(dir, 'web')
  for (const sub of ['web', 'home', 'kanban', 'ids', 'ladder']) mkdirSync(join(dir, sub), { recursive: true })
  process.env.POLICY_DECISION_DIR = join(dir, 'policy-decisions')
  process.env.HERMES_WEB_UI_HOME = web
  process.env.HERMES_HOME = join(dir, 'home')
  process.env.HERMES_KANBAN_HOME = join(dir, 'kanban')
  process.env.AGENT_IDENTITY_STORE = join(dir, 'ids')
  process.env.HERMES_AUTONOMY_LADDER_DIR = join(dir, 'ladder')
  process.env.HERMES_ENFORCE_APPROVALS_DIR = join(dir, 'enforce-approvals')
  // 部署侧策略文件：仓内默认包的回落路径在测试模块环境里走不通（加载器用的是 CommonJS require），
  // 这里写一份真实的策略文件验「部署侧策略文件」这条路径。
  mkdirSync(join(dir, 'policies'), { recursive: true })
  writeFileSync(
    join(dir, 'policies', 'policies.json'),
    JSON.stringify({
      version: 1,
      mode: 'permissive',
      updatedBy: '李四',
      rules: [
        { id: 'ask-push', name: '推送先审', enabled: true, priority: 10, action: 'require_approval', match: { categories: ['exec'], argPattern: 'git\\s+push' } },
        { id: 'deny-secret', name: '凭证红线', enabled: true, priority: 20, action: 'deny', match: { categories: ['read'] } },
      ],
    }),
  )
  process.env.HERMES_TOOL_POLICY_DIR = join(dir, 'policies')

  const Koa = (await import('koa')).default
  const mod = await import('../harness-controller')
  mod._resetKnowledgeFactsCacheForTests()
  // 托管配置钉为空：总闸只跟环境变量走，不读本机真实的 managed-settings.json。
  const managed = await import('../../managedsettings/managed-settings')
  managed._pinManagedSettingsForTests(null)
  const app = new Koa()
  app.use(mod.harnessRoutes.routes())
  server = createServer(app.callback())
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  port = (server.address() as { port: number }).port
})

afterEach(async () => {
  await new Promise<void>((r) => server.close(() => r()))
  const managed = await import('../../managedsettings/managed-settings')
  managed._unpinManagedSettingsForTests()
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key]
    else process.env[key] = saved[key]
  }
  rmSync(dir, { recursive: true, force: true })
})

/**
 * 往隔离目录写执法决策账与审批历史。不调用＝三个来源都没有记录的空库。
 * 决策账每条按自己的时刻落对应日文件，与真实写入一致。
 */
async function seed(over: { lines?: object[]; history?: unknown } = {}): Promise<void> {
  const now = Date.now()
  const lines = over.lines ?? [
    { ts: now - 3000, tool: 'terminal_exec', sessionId: 'sess-a', enforcing: true, allow: true, rule: 'policy-allow', policyRuleId: 'allow-readonly' },
    { ts: now - 2000, tool: 'git', sessionId: 'sess-a', enforcing: true, allow: false, rule: 'policy-require-approval', policyRuleId: 'ask-git-push' },
    { ts: now - 1000, tool: 'write_file', sessionId: 'sess-b', enforcing: true, allow: false, rule: 'mode-off' },
  ]
  mkdirSync(ledgerDir(), { recursive: true })
  const byDay = new Map<string, object[]>()
  for (const line of lines) {
    const day = stampOf((line as { ts?: number }).ts ?? now)
    const rows = byDay.get(day) ?? []
    rows.push(line)
    byDay.set(day, rows)
  }
  for (const [day, rows] of byDay) {
    writeFileSync(join(ledgerDir(), `policy-decisions-${day}.jsonl`), rows.map((r) => JSON.stringify(r)).join('\n') + '\n')
  }
  mkdirSync(join(dir, 'web', 'approvals'), { recursive: true })
  const history = over.history ?? [
    { id: 'h1', ts: now - 5000, actor: '张三', targetKind: 'command', targetId: 'c1', targetTitle: '推送', decision: 'reject', note: '先补回归' },
    { id: 'h2', ts: now - 4000, actor: '张三', targetKind: 'command', targetId: 'c2', targetTitle: '读文件', decision: 'approve' },
  ]
  writeFileSync(historyFile(), typeof history === 'string' ? history : JSON.stringify(history))
}

describe('GET /api/harness/decision-rights', () => {
  it('200 + 按执法顺序的各节；没配置的节如实说明，工具策略取部署侧策略文件', async () => {
    const { status, body } = await get('/api/harness/decision-rights')
    expect(status).toBe(200)
    expect(body.ok).toBe(true)
    const report = body.report
    expect(typeof report.enforceOn).toBe('boolean')
    expect(report.sections.map((s: any) => s.id)).toEqual([
      'master', 'managed', 'hard-boundaries', 'identity', 'network', 'budget', 'tool-policy',
      'proactivity', 'autonomy-ladder', 'permission-modes', 'approval-bridge', 'responsibility-cards',
    ])
    expect(report.sections.map((s: any) => s.order)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, null])
    const byId = Object.fromEntries(report.sections.map((s: any) => [s.id, s]))
    expect(byId['autonomy-ladder']).toMatchObject({ available: false, note: '未配置自治阶梯' })
    expect(byId['responsibility-cards']).toMatchObject({ available: false, note: '没有身份登记责任卡' })
    expect(byId['tool-policy'].available).toBe(true)
    expect(byId['tool-policy'].source).toContain('部署侧策略文件')
    expect(byId['tool-policy'].rows.map((r: any) => r.id)).toEqual(['policy:ask-push', 'policy:deny-secret', 'policy:default', 'policy:broken'])
    const push = byId['tool-policy'].rows.find((r: any) => r.id === 'policy:ask-push')
    expect(push).toMatchObject({ subject: '推送先审', decider: 'human', decision: 'require_approval', owner: '李四', rules: ['policy-require-approval'] })
    // 红线是不可经审批放行的拒绝；宽松模式下未命中的工具放行。
    expect(byId['tool-policy'].rows.find((r: any) => r.id === 'policy:deny-secret')).toMatchObject({ decider: 'policy', decision: 'deny', rules: ['policy-deny'] })
    expect(byId['tool-policy'].rows.find((r: any) => r.id === 'policy:default')).toMatchObject({ decision: 'pass', rules: ['policy-pass'] })
    expect(report.approvalClassRules).toContain('policy-require-approval')
  })

  it('总闸状态跟环境走：关掉后除总闸行外全部不参与判定', async () => {
    process.env.HERMES_TOOL_ENFORCE = '0'
    try {
      const { body } = await get('/api/harness/decision-rights')
      expect(body.report.enforceOn).toBe(false)
      const others = body.report.sections.filter((s: any) => s.order !== 0).flatMap((s: any) => s.rows)
      expect(others.length).toBeGreaterThan(10)
      expect(others.every((r: any) => r.active === false)).toBe(true)
    } finally {
      delete process.env.HERMES_TOOL_ENFORCE
    }
  })
})

describe('GET /api/harness/approval-oversight', () => {
  it('读数来自夹具：三条裁决、一条人审需求、两条会话、一次带理由的人工否决', async () => {
    await seed()
    const { status, body } = await get('/api/harness/approval-oversight')
    expect(status).toBe(200)
    expect(body.ok).toBe(true)
    const report = body.report
    expect(report.available).toBe(true)
    expect(report.windowDays).toBe(7)
    expect(report.sources).toEqual({ decisions: 'ok', pending: 'ok', approvalLog: 'ok' })
    expect(report.decisions).toMatchObject({ available: true, analyzed: 3, total: 3, truncated: false, allow: 1, deny: 2, approvalDemand: 1, withoutSession: 0 })
    expect(report.byDay).toHaveLength(1)
    expect(report.byDay[0]).toMatchObject({ decisions: 3, allow: 1, deny: 2, approvalDemand: 1 })
    expect(report.bySession.map((s: any) => s.sessionId).sort()).toEqual(['sess-a', 'sess-b'])
    expect(report.bySession.find((s: any) => s.sessionId === 'sess-a')).toMatchObject({ approvalDemand: 1, storm: false })
    expect(report.storms).toBe(0)
    expect(report.pending.total).toBe(0)
    expect(report.pending.oldestAgeMinutes).toBeNull()
    expect(report.noteCoverage).toEqual({ humanRejections: 1, withNote: 1, rate: 1 })
    expect(report.threshold).toEqual({ stormPerSessionDay: 20 })
    expect(report.problems).toEqual({})
  })

  it('空库（三个来源都没有记录）：读数可用、三个来源都读到，由 decisions.available 说明没有记录', async () => {
    const { status, body } = await get('/api/harness/approval-oversight')
    expect(status).toBe(200)
    const report = body.report
    // 「读到了但没有」不是「读不到」：不能报成不可用。
    expect(report.available).toBe(true)
    expect(report.sources).toEqual({ decisions: 'ok', pending: 'ok', approvalLog: 'ok' })
    expect(report.problems).toEqual({})
    expect(report.decisions).toMatchObject({ available: false, analyzed: 0, total: 0, approvalDemand: 0 })
    expect(report.pending).toMatchObject({ total: 0, oldestAgeMinutes: null })
    expect(report.noteCoverage).toEqual({ humanRejections: 0, withNote: 0, rate: null })
  })

  it('决策账窗口内的日文件都读不到：来源标读不到并说明，不报成「没有记录」', async () => {
    await seed()
    const now = Date.now()
    const file = join(ledgerDir(), `policy-decisions-${stampOf(now)}.jsonl`)
    // 同名目录让读取确定性地失败（不依赖文件权限，root 下跑也一样）。
    rmSync(file)
    mkdirSync(file)
    const { body } = await get('/api/harness/approval-oversight')
    expect(body.report.sources).toEqual({ decisions: 'failed', pending: 'ok', approvalLog: 'ok' })
    expect(body.report.available).toBe(true)
    expect(body.report.problems.decisions).toContain('都读不到')
    expect(body.report.problems.decisions).toContain(`policy-decisions-${stampOf(now)}.jsonl`)
    expect(body.report.decisions.available).toBe(false)
    // 其余两个来源照常。
    expect(body.report.noteCoverage).toEqual({ humanRejections: 1, withNote: 1, rate: 1 })
  })

  it('决策账部分日文件读不到或有坏行：来源标「只读到一部分」，读数照给并说明条数可能偏少', async () => {
    const now = Date.now()
    await seed({
      lines: [
        { ts: now - 1000, tool: 'git', sessionId: 'sess-a', enforcing: true, allow: false, rule: 'policy-require-approval' },
        { ts: now - 2000, tool: 'terminal_exec', sessionId: 'sess-a', enforcing: true, allow: true, rule: 'policy-allow' },
      ],
      history: [],
    })
    // 坏行：一行解析不了，一行能解析但没有时刻，查询都会跳过。
    writeFileSync(join(ledgerDir(), `policy-decisions-${stampOf(now)}.jsonl`), '{"broken": \n{"tool":"x"}\n', { flag: 'a' })
    const broken = (await get('/api/harness/approval-oversight')).body.report
    expect(broken.sources.decisions).toBe('degraded')
    expect(broken.problems.decisions).toBe('决策账有 2 行损坏被跳过，窗口内的条数可能偏少')
    expect(broken.decisions.analyzed).toBe(2)

    // 窗口内另一个日文件（三天前）读不到：标「只读到一部分」。
    const other = `policy-decisions-${stampOf(now - 3 * 86_400_000)}.jsonl`
    mkdirSync(join(ledgerDir(), other))
    const partial = (await get('/api/harness/approval-oversight')).body.report
    expect(partial.sources.decisions).toBe('degraded')
    expect(partial.problems.decisions).toContain('1 个日文件读不到')
    expect(partial.problems.decisions).toContain(other)
    expect(partial.decisions.analyzed).toBe(2)
  })

  it('窗口外的日文件读不到不影响读数；截止日当天的日文件在窗口内', async () => {
    const now = Date.now()
    await seed()
    const cutoff = stampOf(now - 7 * 86_400_000)
    const outside = join(ledgerDir(), `policy-decisions-${stampOf(now - 8 * 86_400_000)}.jsonl`)
    mkdirSync(outside)
    const before = (await get('/api/harness/approval-oversight')).body.report
    expect(before.sources).toEqual({ decisions: 'ok', pending: 'ok', approvalLog: 'ok' })
    expect(before.problems).toEqual({})

    // 挪到截止日当天就进了窗口。
    const edge = join(ledgerDir(), `policy-decisions-${cutoff}.jsonl`)
    renameSync(outside, edge)
    const after = (await get('/api/harness/approval-oversight')).body.report
    expect(after.sources.decisions).toBe('degraded')
    expect(after.problems.decisions).toContain(`policy-decisions-${cutoff}.jsonl`)
    expect(after.decisions.analyzed).toBe(3)
  })

  it('审批历史损坏：加载器隔离原文件后按空处理，读数把理由覆盖率标成读不到', async () => {
    await seed({ history: '{"not": [' })
    expect(existsSync(historyFile())).toBe(true)
    const { body } = await get('/api/harness/approval-oversight')
    expect(body.report.sources).toEqual({ decisions: 'ok', pending: 'ok', approvalLog: 'failed' })
    expect(body.report.problems.approvalLog).toContain('隔离')
    expect(body.report.noteCoverage.rate).toBeNull()
    expect(body.report.available).toBe(true)
    // 隔离动作是加载器自带的（任何读审批历史的面都会触发），这里只核对它确实发生了。
    expect(existsSync(historyFile())).toBe(false)
    expect(readdirSync(join(dir, 'web', 'approvals')).some((n) => /^history\.json\.corrupt-\d+$/.test(n))).toBe(true)
  })

  it('消息审批通道的待处理项：带日期文本的算得出等待时长，不带时刻的单列；冻结词表里的否决计入理由覆盖率', async () => {
    const now = Date.now()
    await seed({
      history: [
        { id: 'h1', ts: now - 5000, actor: '张三', targetKind: 'command', targetId: 'c1', targetTitle: '推送', decision: 'denied_once', note: '先补回归' },
        { id: 'h2', ts: now - 4000, actor: '张三', targetKind: 'command', targetId: 'c2', targetTitle: '读文件', decision: 'denied_once' },
      ],
    })
    // 队列目录是 HERMES_HOME 下的 approvals；入队方把时刻写成了日期文本（本机实录）。
    const queue = join(dir, 'home', 'approvals')
    mkdirSync(queue, { recursive: true })
    writeFileSync(join(queue, 'mx-requests.jsonl'), [
      JSON.stringify({ eid: 'route-iso', title: '跑测试', detail: 'npm test', createdAt: new Date(now - 2 * 3_600_000).toISOString() }),
      JSON.stringify({ eid: 'route-none', title: '没有时刻', detail: 'npm run build' }),
    ].join('\n') + '\n')
    const { status, body } = await get('/api/harness/approval-oversight')
    expect(status).toBe(200)
    expect(body.report.pending).toMatchObject({ total: 2, withoutTimestamp: 1, over24h: 0 })
    expect(body.report.pending.oldestAgeMinutes).toBeGreaterThanOrEqual(119)
    expect(body.report.pending.oldestAgeMinutes).toBeLessThanOrEqual(121)
    expect(body.report.noteCoverage).toEqual({ humanRejections: 2, withNote: 1, rate: 0.5 })
  })

  it('带「网络名单未配置」提示的浏览器放行：条数随读数返回，照常计入放行（P242 只告警）', async () => {
    const now = Date.now()
    await seed({
      lines: [
        { ts: now - 3000, tool: 'browser_navigate', sessionId: 'sess-a', enforcing: true, allow: true, rule: 'ladder-pass', advisory: 'network-unconfigured' },
        { ts: now - 2000, tool: 'browser_navigate', sessionId: 'sess-a', enforcing: true, allow: true, rule: 'ladder-pass' },
      ],
      history: [],
    })
    const report = (await get('/api/harness/approval-oversight')).body.report
    expect(report.decisions).toMatchObject({ analyzed: 2, allow: 2, deny: 0, approvalDemand: 0, unrestrictedBrowser: 1 })
  })

  it('窗口参数不合法时回落 7 天；读数面写的窗口与实际查的窗口一致', async () => {
    const { body } = await get('/api/harness/approval-oversight?days=abc')
    expect(body.report.windowDays).toBe(7)
    const wide = await get('/api/harness/approval-oversight?days=30')
    expect(wide.body.report.windowDays).toBe(30)
  })
})

describe('两个读模型的文案随 locale 返回（2026-12-19 L054 后续批）', () => {
  const CJK = /[\u3400-\u9fff]/
  /** 把各开关都打开，让十二节里能出行的节都出行（身份册、阶梯、责任卡在夹具里没有数据）。 */
  const turnEverythingOn = () => {
    process.env.HERMES_TOOL_SANDBOX_ROOTS = '/work'
    process.env.HERMES_BROWSER_ALLOWLIST = 'a.com'
    process.env.HERMES_BUDGET_ENFORCE = '1'
    process.env.HERMES_PROACTIVITY_ENFORCE = '1'
    process.env.HERMES_TOOL_ENFORCE_MODE = 'plan'
  }
  const turnEverythingOff = () => {
    for (const key of ['HERMES_TOOL_SANDBOX_ROOTS', 'HERMES_BROWSER_ALLOWLIST', 'HERMES_BUDGET_ENFORCE', 'HERMES_PROACTIVITY_ENFORCE', 'HERMES_TOOL_ENFORCE_MODE']) delete process.env[key]
  }

  it('判断权地图 locale=en：英文回包整包不含汉字（数据用 ASCII 录入）；结构与中文回包相同', async () => {
    // 部署侧策略文件换成 ASCII 录入的数据：「整包不含汉字」才不用给数据自带的文字留例外。
    writeFileSync(
      join(dir, 'policies', 'policies.json'),
      JSON.stringify({
        version: 1,
        mode: 'strict',
        updatedBy: 'bob',
        rules: [{ id: 'allow-read', name: 'read-only tools', enabled: true, priority: 10, action: 'allow', match: { categories: ['read'], argPattern: 'ls\\s' } }],
      }),
    )
    turnEverythingOn()
    try {
      const { status, body } = await get('/api/harness/decision-rights?locale=en')
      expect(status).toBe(200)
      expect(body.ok).toBe(true)
      expect(JSON.stringify(body)).not.toMatch(CJK)
      const zh = (await get('/api/harness/decision-rights?locale=zh')).body.report
      const en = body.report
      // 两种语言只是文字不同：节、次序、行、规则编号、参与判定的标记都一样。
      const shape = (report: any) => report.sections.map((s: any) => ({ id: s.id, order: s.order, available: s.available, rows: s.rows.map((r: any) => [r.id, r.decider, r.rules.join('+'), r.active ?? null]) }))
      expect(shape(en)).toEqual(shape(zh))
      expect(JSON.stringify(zh)).toMatch(CJK)
    } finally {
      turnEverythingOff()
    }
  })

  it('判断权地图：数据自带的文字不翻译（策略规则名与更新人原样），节说明是英文', async () => {
    const { body } = await get('/api/harness/decision-rights?locale=en')
    const policy = body.report.sections.find((s: any) => s.id === 'tool-policy')
    expect(policy.rows.find((r: any) => r.id === 'policy:ask-push')).toMatchObject({ subject: '推送先审', owner: '李四' })
    expect(policy.source).not.toMatch(CJK)
    expect(policy.rows.find((r: any) => r.id === 'policy:default').subject).not.toMatch(CJK)
  })

  it('判断权地图：locale 只认 zh 与 en；缺省、拼写错、重复参数都回落中文', async () => {
    const base = (await get('/api/harness/decision-rights')).body.report
    for (const query of ['?locale=zh', '?locale=fr', '?locale=', '?locale=en&locale=zh']) {
      const { body } = await get(`/api/harness/decision-rights${query}`)
      expect(body.report.sections, query).toEqual(base.sections)
    }
  })

  it('判断负载 locale=en：回答不了的事是英文；日文件读不到与审批历史被隔离的说明也是英文', async () => {
    await seed({ history: '{"not": [' })
    const now = Date.now()
    const file = join(ledgerDir(), `policy-decisions-${stampOf(now)}.jsonl`)
    rmSync(file)
    mkdirSync(file)
    const report = (await get('/api/harness/approval-oversight?locale=en')).body.report
    expect(report.limits).toHaveLength(5)
    expect(JSON.stringify(report.limits)).not.toMatch(CJK)
    expect(report.sources).toEqual({ decisions: 'failed', pending: 'ok', approvalLog: 'failed' })
    expect(report.problems.decisions).toContain('unreadable')
    expect(report.problems.decisions).not.toMatch(CJK)
    expect(report.problems.approvalLog).toContain('quarantined')
    expect(report.problems.approvalLog).not.toMatch(CJK)
  })

  it('判断负载：坏行被跳过的说明随语言返回，非法值回落中文', async () => {
    const now = Date.now()
    await seed({ lines: [{ ts: now - 1000, tool: 'git', sessionId: 'sess-a', enforcing: true, allow: false, rule: 'policy-require-approval' }], history: [] })
    writeFileSync(join(ledgerDir(), `policy-decisions-${stampOf(now)}.jsonl`), '{"broken": \n{"tool":"x"}\n', { flag: 'a' })
    const en = (await get('/api/harness/approval-oversight?locale=en')).body.report
    expect(en.sources.decisions).toBe('degraded')
    expect(en.problems.decisions).toContain('2 corrupt decision-ledger lines')
    expect(en.problems.decisions).not.toMatch(CJK)
    const bad = (await get('/api/harness/approval-oversight?locale=xx')).body.report
    expect(bad.problems.decisions).toBe('决策账有 2 行损坏被跳过，窗口内的条数可能偏少')
  })
})
