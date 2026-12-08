// 驾驭工程治理面 HTTP 投影守门：四子路由 200 + 结构断言（真 koa + fetch），
// fixture 全 tmpdir 隔离（不触真 home/真仓）。与 board-graph.test.ts 同款范式。
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

let dir: string
let server: import('node:http').Server
let port: number

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'harness-http-'))
  process.env.HERMES_HOME = join(dir, 'home', '.hermes')
  process.env.HARNESS_STUDIO_DB = join(dir, 'no-studio.db') // 缺席 → token 账如实降级
  process.env.HERMES_MCP_CONFIG_DIR = join(dir, 'mcp')
  process.env.HERMES_SKILLS_DIR = join(dir, 'no-skills')
  process.env.GOVERNANCE_REPO = join(dir, 'no-repo')
  process.env.HERMES_TRACES_DIR = join(dir, 'no-traces')
// qgate 运行账隔离（2026-10-30 挂账清偿轮根治）：resolveQgateRunsDir 缺省从 cwd 上溯
// 找 .qgate/runs——本机谁跑过 qgate 门禁（pre-push/活体脚本）谁就让「空账为 null」
// 断言破裂（specComplianceRate=0）。指到不存在目录，空账语义才与测试假设一致。
process.env.QGATE_RUNS_DIR = join(dir, 'no-qgate-runs')
  process.env.CHANGE_GOV_DB = join(dir, 'change-gov.db')
  process.env.HERMES_APPROVAL_RULES_FILE = join(dir, 'no-rules.json')
  process.env.GOVERNANCE_QGATE_GATE_PACKS = join(dir, 'no-packs')
  process.env.GOVERNANCE_DISPATCH_LEDGER = join(dir, 'no-ledger.jsonl')
  process.env.TOOL_EXEC_AUDIT_DIR = join(dir, 'audit')
  process.env.TOOL_IDEMPOTENCY_STORE = join(dir, 'idem.json')
  process.env.HERMES_LOOP_DIR = join(dir, 'loop')
  process.env.EVAL_STORE = join(dir, 'eval')
  process.env.HELDOUT_STORE = join(dir, 'heldout')
  process.env.HERMES_APPROVALS_LOG_FILE = join(dir, 'approvals.json')
  process.env.RUN_MANIFEST_DIR = join(dir, 'run-manifests')
  process.env.POLICY_DECISION_DIR = join(dir, 'policy-decisions')
  process.env.AGENT_IDENTITY_STORE = join(dir, 'agent-identity')
  process.env.HERMES_GOV_EVENT_DIR = join(dir, 'gov-events')
  process.env.BUDGET_POLICY_FILE = join(dir, 'budget-policies.json')
  process.env.SANDBOX_LEASE_FILE = join(dir, 'sandbox-leases.json')
  process.env.HERMES_SESSION_CHECKPOINTS_DIR = join(dir, 'handoff')
  process.env.HERMES_PROGRESS_CHECKPOINTS_DIR = join(dir, 'progress')
  delete process.env.HERMES_SANDBOX_WORKSPACES_ROOT
  delete process.env.HERMES_BUDGET_ENFORCE
  // mcp 假配置：一个 authorized server
  mkdirSync(join(dir, 'mcp'), { recursive: true })
  writeFileSync(join(dir, 'mcp', 'demo.json'), JSON.stringify({ name: 'demo', scope: 'global', timeoutMs: 1000, authState: 'authorized', updatedAt: 1 }))

  const store = await import('../../governance/change-governance-store')
  store.resetChangeGovDbForTest()

  const { createServer } = await import('node:http')
  const Koa = (await import('koa')).default
  const { harnessRoutes } = await import('../harness-controller')
  const app = new Koa()
  // 测试用 JSON body 解析（生产由 bootstrap 的 createRequestBodyParser 承担）。
  app.use(async (ctx: any, next: () => Promise<unknown>) => {
    if (ctx.method === 'POST' || ctx.method === 'PUT' || ctx.method === 'PATCH') {
      const chunks: Buffer[] = []
      for await (const chunk of ctx.req) chunks.push(Buffer.from(chunk))
      const raw = Buffer.concat(chunks).toString('utf8')
      ctx.request.body = raw ? JSON.parse(raw) : {}
    }
    await next()
  })
  app.use(harnessRoutes.routes())
  server = createServer(app.callback())
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  port = (server.address() as { port: number }).port
})

afterEach(async () => {
  server.close()
  for (const k of ['HERMES_HOME', 'HARNESS_STUDIO_DB', 'HERMES_MCP_CONFIG_DIR', 'HERMES_SKILLS_DIR', 'GOVERNANCE_REPO', 'HERMES_TRACES_DIR', 'CHANGE_GOV_DB', 'HERMES_APPROVAL_RULES_FILE', 'GOVERNANCE_QGATE_GATE_PACKS', 'GOVERNANCE_DISPATCH_LEDGER', 'TOOL_EXEC_AUDIT_DIR', 'TOOL_IDEMPOTENCY_STORE', 'HERMES_LOOP_DIR', 'EVAL_STORE', 'HELDOUT_STORE', 'HERMES_APPROVALS_LOG_FILE', 'RUN_MANIFEST_DIR', 'POLICY_DECISION_DIR', 'AGENT_IDENTITY_STORE', 'HERMES_GOV_EVENT_DIR', 'BUDGET_POLICY_FILE', 'SANDBOX_LEASE_FILE', 'HERMES_SESSION_CHECKPOINTS_DIR', 'HERMES_PROGRESS_CHECKPOINTS_DIR', 'HERMES_SANDBOX_WORKSPACES_ROOT', 'HERMES_BUDGET_ENFORCE']) {
    delete process.env[k]
  }
  const store = await import('../../governance/change-governance-store')
  store.resetChangeGovDbForTest()
  rmSync(dir, { recursive: true, force: true })
})

const get = async (path: string): Promise<{ status: number; body: any }> => {
  const res = await fetch(`http://127.0.0.1:${port}${path}`)
  return { status: res.status, body: await res.json() }
}

const post = async (path: string, body: unknown): Promise<{ status: number; body: any }> => {
  const res = await fetch(`http://127.0.0.1:${port}${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  })
  return { status: res.status, body: await res.json() }
}

describe('四子路由 HTTP 投影', () => {
  it('GET /api/harness/rsi-lifecycle：200 + 五环路×七阶段矩阵 + 汇总一致（2026-11-20 综述吸收轮 A）', async () => {
    const { status, body } = await get('/api/harness/rsi-lifecycle')
    expect(status).toBe(200)
    expect(body.ok).toBe(true)
    expect(body.loops).toHaveLength(5)
    for (const lp of body.loops) expect(lp.cells).toHaveLength(7)
    expect(body.summary.total).toBe(35)
    expect(body.summary.implemented + body.summary.partial + body.summary.nr).toBe(35)
    expect(body.gapLines.length).toBe(body.summary.partial + body.summary.nr)
    expect(body.meta.criteria).toContain('NR')
    // 2026-11-26 可信 RSI 正文级轮：八组要求 × 三层的证据图随同一个端点返回
    expect(body.claimLevels.cells).toHaveLength(24)
    const counted = body.claimLevels.summary.examined + body.claimLevels.summary.partial + body.claimLevels.summary.not_evaluated
    expect(counted).toBe(24)
  })

  it('GET /api/harness/capability-catalog：200 + entries/gapSummary/meta；source 过滤生效', async () => {
    const { status, body } = await get('/api/harness/capability-catalog')
    expect(status).toBe(200)
    expect(body.ok).toBe(true)
    expect(Array.isArray(body.entries)).toBe(true)
    expect(body.entries.some((e: any) => e.id === 'demo' && e.source === 'mcpcatalog')).toBe(true)
    expect(typeof body.gapSummary.overall.gapRate).toBe('number')
    expect(body.meta.notDoing).toContain('不在本轮')
    const filtered = await get('/api/harness/capability-catalog?source=mcpcatalog')
    expect(filtered.body.entries.every((e: any) => e.source === 'mcpcatalog')).toBe(true)
  })

  it('GET /api/harness/cost-accounts：200 + 恒六账 + _defs 六键 + days 回显', async () => {
    const { status, body } = await get('/api/harness/cost-accounts?days=7')
    expect(status).toBe(200)
    expect(body.ok).toBe(true)
    expect(body.days).toBe(7)
    expect(body.accounts.map((a: any) => a.key)).toEqual([
      'token', 'humanIntervention', 'toolExecution', 'waitLatency', 'rework', 'securityGovernance',
    ])
    expect(Object.keys(body._defs)).toHaveLength(6)
    // 隔离环境：token 账缺席如实 available=false，不猜数
    const token = body.accounts.find((a: any) => a.key === 'token')
    expect(token.available).toBe(false)
    expect(token.data.totalTokens).toBeNull()
    // 非法 days 回落 7
    const fallback = await get('/api/harness/cost-accounts?days=abc')
    expect(fallback.body.days).toBe(7)
  })

  it('GET /api/harness/maturity：200 + L1-L5 + mttr unavailable + meta 自检清单非认证', async () => {
    const { status, body } = await get('/api/harness/maturity?days=7')
    expect(status).toBe(200)
    expect(body.ok).toBe(true)
    expect(body.levels.map((l: any) => l.key)).toEqual(['L1', 'L2', 'L3', 'L4', 'L5'])
    for (const lv of body.levels) {
      for (const it of lv.items) expect(typeof it.evidence).toBe('string')
    }
    const mttr = body.metrics.find((m: any) => m.key === 'mttr')
    expect(mttr.value).toBeNull()
    expect(mttr.note).toBeTruthy()
    expect(body.meta.note).toContain('自检清单非认证')
  })

  it('GET /api/harness/primitives：200 + 八原语 + 覆盖矩阵三态和=8', async () => {
    const { status, body } = await get('/api/harness/primitives')
    expect(status).toBe(200)
    expect(body.ok).toBe(true)
    expect(body.primitives).toHaveLength(8)
    const idAttr = body.matrix.byAttribute.identity
    expect(idAttr['有'] + idAttr['部分'] + idAttr['缺']).toBe(8)
    expect(typeof body.matrix.fullyCovered).toBe('number')
    const task = body.primitives.find((p: any) => p.key === 'task')
    expect(task.liveCountNote ?? 'counted').toBeTruthy()
  })

  it('GET /api/harness/tool-contracts：200 + 契约表非空且含只读工具', async () => {
    const { status, body } = await get('/api/harness/tool-contracts')
    expect(status).toBe(200)
    expect(body.ok).toBe(true)
    expect(body.count).toBeGreaterThan(10)
    const read = body.contracts.find((c: any) => c.match === 'read_file')
    expect(read).toMatchObject({ sideEffect: 'read', retry: { maxAttempts: 3 } })
    const terminal = body.contracts.find((c: any) => c.match === 'terminal')
    expect(terminal.sideEffect).toBe('external')
    expect(terminal.idempotency.mode).toBe('key')
  })

  it('GET /api/harness/tool-audit：空账 200 + 聚合结构与窗口回显', async () => {
    const { status, body } = await get('/api/harness/tool-audit?days=7&limit=50')
    expect(status).toBe(200)
    expect(body.ok).toBe(true)
    expect(body.total).toBe(0)
    expect(body.entries).toEqual([])
    expect(body.byOutcome).toEqual({ ok: 0, error: 0, unknown: 0 })
    expect(body.windowDays).toBe(7)
    expect(body.auditWriteFailures).toBe(0)
    // 非法 days 回落 7；outcome 非法值被忽略
    const fallback = await get('/api/harness/tool-audit?days=abc&outcome=weird')
    expect(fallback.body.windowDays).toBe(7)
  })

  it('GET /api/harness/policy-decisions：空账 200 + 聚合结构', async () => {
    const { status, body } = await get('/api/harness/policy-decisions?days=7')
    expect(status).toBe(200)
    expect(body.ok).toBe(true)
    expect(body.total).toBe(0)
    expect(body.byOutcome).toEqual({ allow: 0, deny: 0 })
    expect(body.windowDays).toBe(7)
  })

  it('GET /api/harness/run-manifests：空账 200 + withCost 不炸', async () => {
    const { status, body } = await get('/api/harness/run-manifests?days=7&withCost=1')
    expect(status).toBe(200)
    expect(body.ok).toBe(true)
    expect(body.total).toBe(0)
    expect(body.entries).toEqual([])
    expect(body.windowDays).toBe(7)
  })

  it('GET /api/harness/process-quality：200 + 指标字段（空账为 null）', async () => {
    const { status, body } = await get('/api/harness/process-quality?days=7')
    expect(status).toBe(200)
    expect(body.ok).toBe(true)
    expect(body.metrics.duplicateCallRate).toBeNull()
    expect(body.metrics.specComplianceRate).toBeNull()
    expect(Array.isArray(body.notes)).toBe(true)
  })

  it('GET /api/harness/resume-plan：缺参 400；无检查点 → new_session', async () => {
    expect((await get('/api/harness/resume-plan')).status).toBe(400)
    const { status, body } = await get('/api/harness/resume-plan?sessionId=s-none')
    expect(status).toBe(200)
    expect(body.plan.decision).toBe('new_session')
  })

  it('预算策略写面与状态：limit 0 → block；沙箱无根清扫 409', async () => {
    const created = await post('/api/harness/budget-policy', { userId: 'u1', dailyUsd: 0, action: 'block' })
    expect(created.status).toBe(200)
    const status = await get('/api/harness/budget-status?userId=u1')
    expect(status.body.status).toMatchObject({ limitUsd: 0, action: 'block', enforce: false })
    const sweep = await post('/api/harness/sandbox/sweep', {})
    expect(sweep.status).toBe(409)
    expect(sweep.body.detail).toContain('HERMES_SANDBOX_WORKSPACES_ROOT')
    const leases = await get('/api/harness/sandbox/leases')
    expect(leases.status).toBe(200)
    expect(leases.body.leases).toEqual([])
  })

  // 2026-12-08 批二：策略文件损坏时读面如实降级（available:false），写面拒绝且不写文件——
  // 空表会被当成「没配策略」，一次写入就把损坏文件覆盖成只剩一条策略。
  it('预算策略文件损坏：GET 两路由 available:false 降级，POST 两路由非 2xx 带 error 且不写文件', async () => {
    const policyFile = process.env.BUDGET_POLICY_FILE!
    writeFileSync(policyFile, '{ broken !!!')
    const before = readFileSync(policyFile, 'utf8')

    const status = await get('/api/harness/budget-status?userId=u1')
    expect(status.status).toBe(200)
    expect(status.body).toMatchObject({ ok: true, available: false })
    expect(status.body.note).toContain('预算策略文件损坏')

    const policies = await get('/api/harness/budget-policies')
    expect(policies.status).toBe(200)
    expect(policies.body).toMatchObject({ ok: true, available: false })

    const created = await post('/api/harness/budget-policy', { userId: 'u1', dailyUsd: 1, action: 'warn' })
    expect(created.status).toBeGreaterThanOrEqual(400)
    expect(typeof created.body.error).toBe('string')
    expect(created.body.error).toContain('预算策略文件损坏')

    const removed = await post('/api/harness/budget-policy/remove', { userId: 'u1' })
    expect(removed.status).toBeGreaterThanOrEqual(400)
    expect(typeof removed.body.error).toBe('string')

    // 写入尝试后文件字节不变（损坏原因暴露给运维，不被静默覆盖）
    expect(readFileSync(policyFile, 'utf8')).toBe(before)
  })

  it('GET /api/harness/nine-layers：200 + 九层顺序 + 三态计数和=9 + 自检非认证', async () => {
    const { status, body } = await get('/api/harness/nine-layers?days=7')
    expect(status).toBe(200)
    expect(body.ok).toBe(true)
    expect(body.layers.map((l: any) => l.key)).toEqual([
      'tools', 'loop', 'memory', 'context', 'sandbox',
      'verification', 'permissions', 'observability', 'evals',
    ])
    expect(body.counts.covered + body.counts.partial + body.counts.missing).toBe(9)
    for (const layer of body.layers) {
      // 分数：已评估检查项的得分；本层没有可评估项时为 null（2026-11-28），不显示成 0
      expect(layer.score === null || (typeof layer.score === 'number' && layer.score >= 0 && layer.score <= 100)).toBe(true)
      expect(Array.isArray(layer.checks)).toBe(true)
      for (const check of layer.checks) {
        expect(['yes', 'partial', 'no', 'unavailable']).toContain(check.status)
      }
      // 无法评估的检查项不计入分数：有分数时，分数只由已评估项决定
      const scored = layer.checks.filter((c: { status: string }) => c.status !== 'unavailable')
      if (scored.length === 0) {
        expect(layer.score).toBeNull()
      } else {
        expect(typeof layer.score).toBe('number')
      }
      expect(Array.isArray(layer.gaps)).toBe(true)
      expect(Array.isArray(layer.unevaluated)).toBe(true)
    }
    expect(body.meta.note).toContain('自检清单')
  })

  // 会话摩擦分析挂载冒烟（2026-12-02 Task 7）：/friction 子路由随本前缀装配可达。
  // 无认证主体时 401；AISTUDIO_LOCAL_OPERATOR 注入本地操作者后，studio 库缺席走
  // 读模型降级（200 + available:false），证明挂载与读面都通。
  it('GET /api/harness/friction/sessions：挂载可达 + 读模型降级 available:false', async () => {
    const savedOperator = process.env.AISTUDIO_LOCAL_OPERATOR
    const savedIncidentDb = process.env.HERMES_INCIDENT_DB
    // 候选链首位的 db 存在但无 sessions 表 → sessions_table_missing 降级
    // （指到不存在的文件会落回宿主家目录候选，读到真库，测试不再确定）
    const emptyDb = join(dir, 'empty-incident.db')
    new DatabaseSync(emptyDb).close()
    process.env.HERMES_INCIDENT_DB = emptyDb
    try {
      delete process.env.AISTUDIO_LOCAL_OPERATOR
      const denied = await get('/api/harness/friction/sessions?source=studio')
      expect(denied.status).toBe(401)
      expect(denied.body.code).toBe('authenticated_actor_required')

      process.env.AISTUDIO_LOCAL_OPERATOR = 'smoke-tester'
      const res = await get('/api/harness/friction/sessions?source=studio')
      expect(res.status).toBe(200)
      expect(res.body).toMatchObject({ ok: true, available: false })
    } finally {
      if (savedOperator === undefined) delete process.env.AISTUDIO_LOCAL_OPERATOR
      else process.env.AISTUDIO_LOCAL_OPERATOR = savedOperator
      if (savedIncidentDb === undefined) delete process.env.HERMES_INCIDENT_DB
      else process.env.HERMES_INCIDENT_DB = savedIncidentDb
    }
  })
})
