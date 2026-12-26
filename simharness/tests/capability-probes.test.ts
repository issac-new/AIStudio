// 推演期新能力探测脚本的端到端守门（方案 §5.11，2026-11-04 扩组至十三组；同日 W4 扩至十四组；
// 2026-11-17 run31 扩至十七组——proactive 二轮/always-on/kanban version，spec 2026-11-17-sim-probes-run31；
// 2026-11-26 run32 扩至十八组 sim-product、2026-12-03 L034 批扩至十九组 l034-faces；
// 2026-12-24 组 19 停止负例改双令牌，spec 2026-12-24-design-sim-plan-program-sync D7）：
// 真起 Koa（handoff + proactivity + 精简 workbench 面 + governance/lifecycle + trust +
// projectworkflow + execution-records + userenv + userperms + vendor 技能路由 +
// earned-autonomy/standing-agenda/run-outcome/outbox + sim-product），跑 mx-capability-probes.mjs，
// 断言十九组探测全绿且产物落盘。脚本本身是 run 期取证工装（驱动 testpass 步自动调用），
// 若它坏了，G4 的新能力证据就没人取。
// vendor 技能路由依赖注入态树（src/custom/skillgov 由 inject 生成）——与仓内其他
// 跨树测试同前提：worktree 内先 npm run inject。
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'

const ROOT = resolve(__dirname, '../..')
const SCRIPT = join(ROOT, 'simharness/mux/mx-capability-probes.mjs')

/** 双令牌夹具值：只在本测试的 Koa 里按字面比对身份，不是真凭据。 */
const ADMIN_TOKEN = 'probe-admin-token'
const STAFF_TOKEN = 'probe-staff-token'

type ProbeReport = {
  failed: number
  results: Array<{ group: string; name: string; ok: boolean; detail?: unknown }>
}
const readReport = (out: string): ProbeReport =>
  JSON.parse(readFileSync(join(out, 'capability-probes.json'), 'utf8')) as ProbeReport
const stopNegative = (report: ProbeReport, who: '超管令牌' | '员工令牌') =>
  report.results.find((x) => x.group === 'l034-faces' && x.name.includes('/stop') && x.name.includes(who))

/** 异步起子进程：spawnSync 会阻塞事件循环，同进程内的服务就无法应答探测请求。 */
function runProbe(args: string[]): Promise<{ code: number | null; stderr: string; stdout: string }> {
  return new Promise((resolvePromise) => {
    const child = spawn(process.execPath, [SCRIPT, ...args], { stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (d) => { stdout += String(d) })
    child.stderr.on('data', (d) => { stderr += String(d) })
    const timer = setTimeout(() => child.kill('SIGKILL'), 120_000)
    child.on('close', (code) => {
      clearTimeout(timer)
      resolvePromise({ code, stdout, stderr })
    })
  })
}

/** 最小看板库（projectworkflow 夹具）：tasks/task_links 只建本域依赖的列。
 *  probe-proj：t1(done,父)→t2(running,子)＋t3(todo,父=t1)——图有边、next 非空、
 *  完成守卫有未终结任务（422/400 两负例确定性触发，且都不落库）。 */
function makeKanbanDb(path: string): void {
  const { DatabaseSync } = require('node:sqlite') as {
    DatabaseSync: new (p: string) => {
      exec(sql: string): void
      prepare(sql: string): { run(...a: unknown[]): unknown }
      close(): void
    }
  }
  mkdirSync(join(path, '..'), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec('CREATE TABLE tasks (id TEXT PRIMARY KEY, title TEXT, status TEXT, assignee TEXT, block_kind TEXT, project_id TEXT)')
  db.exec('CREATE TABLE task_links (parent_id TEXT, child_id TEXT)')
  const ins = db.prepare('INSERT INTO tasks (id, title, status, assignee, block_kind, project_id) VALUES (?, ?, ?, ?, NULL, ?)')
  ins.run('t1', '父任务已完成', 'done', 'probe-a', 'probe-proj')
  ins.run('t2', '子任务进行中', 'running', 'probe-b', 'probe-proj')
  ins.run('t3', '三号待就绪', 'todo', 'probe-a', 'probe-proj')
  const link = db.prepare('INSERT INTO task_links (parent_id, child_id) VALUES (?, ?)')
  link.run('t1', 't2')
  link.run('t1', 't3')
  db.close()
}

let dir: string
let server: import('node:http').Server | undefined
let base = ''
let fakeRunning = false
let stopHits = 0
const prevEnv: Record<string, string | undefined> = {}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'mx-probe-'))
  for (const k of ['HERMES_HOME', 'HARNESS2_STORE', 'HERMES_GOAL_ALIGNMENT_DIR', 'INTERVENTION_LEDGER_PATH',
    'ATTENTION_PREFS_PATH', 'HERMES_KANBAN_HOME', 'EXECUTION_RECORDS_DIR', 'USER_PERMS_AUDIT_FILE',
    // W4 组 14（harness 路由整挂）：审计账/执法批单/运行清单/govbus 事件四源全部隔离进临时目录
    'TOOL_EXEC_AUDIT_DIR', 'HERMES_ENFORCE_APPROVALS_DIR', 'RUN_MANIFEST_DIR', 'HERMES_GOV_EVENT_DIR',
    // 发现测试面（Proactive AI 二轮 P1 探测接线）：eval 集 store 与 discovery 运行账隔离进临时目录
    'EVAL_STORE', 'HERMES_DISCOVERY_RUN_DIR',
    // run31 组 15-16：standing-agenda/run-outcome/outbox/approval-ledger/evidence 的缺省根
    // 全部解析自 web-ui 根（lib/paths underWebUi）——隔离进临时目录，杜绝读写真机 ~/.hermes-web-ui；
    // 会话档目录同步隔离（earned-autonomy 只读面不写档，防渗漏）
    'HERMES_WEB_UI_HOME', 'HERMES_SESSION_MODES_DIR',
    // run32 组 18：场景库/拍摄位数据源显式指向本仓 simharness（不依赖 vitest cwd）
    'SIM_SCENARIOS_ROOT', 'SIM_CAPTURE_PLAN_PATH']) {
    prevEnv[k] = process.env[k]
  }
  process.env.HERMES_HOME = join(dir, 'home')
  process.env.HARNESS2_STORE = join(dir, 'workbench', 'workbench.json')
  process.env.HERMES_GOAL_ALIGNMENT_DIR = join(dir, 'proactivity')
  process.env.INTERVENTION_LEDGER_PATH = join(dir, 'proactivity', 'interventions.json')
  process.env.ATTENTION_PREFS_PATH = join(dir, 'proactivity', 'attention.json')
  process.env.HERMES_KANBAN_HOME = join(dir, 'kanban')
  process.env.EXECUTION_RECORDS_DIR = join(dir, 'exec-records')
  process.env.USER_PERMS_AUDIT_FILE = join(dir, 'audit', 'user-perms-audit.jsonl')
  process.env.TOOL_EXEC_AUDIT_DIR = join(dir, 'tool-audit')
  process.env.HERMES_ENFORCE_APPROVALS_DIR = join(dir, 'enf-approvals')
  process.env.RUN_MANIFEST_DIR = join(dir, 'run-manifests')
  process.env.HERMES_GOV_EVENT_DIR = join(dir, 'govbus')
  process.env.EVAL_STORE = join(dir, 'eval-store')
  process.env.HERMES_DISCOVERY_RUN_DIR = join(dir, 'eval-store', 'discovery-runs')
  process.env.HERMES_WEB_UI_HOME = join(dir, 'webui')
  process.env.HERMES_SESSION_MODES_DIR = join(dir, 'session-modes')
  // run32 组 18 夹具：数据源锚到本仓 simharness（与 vitest cwd 无关的确定性路径）
  const simHarnessDir = resolve(__dirname, '..')
  process.env.SIM_SCENARIOS_ROOT = join(simHarnessDir, 'scenarios')
  process.env.SIM_CAPTURE_PLAN_PATH = join(simHarnessDir, 'mux', 'capture-plan.env')

  // run31 组 15 夹具：standing-agenda 种子记录（带 cardId+status）——使 cardId/status
  // 过滤正例在单测里真实命中（活体板无记录时探针如实 skip，夹具保证判据可验）。
  const agendaDir = join(dir, 'webui', 'standing-agenda')
  mkdirSync(agendaDir, { recursive: true })
  writeFileSync(join(agendaDir, 'standing-agenda.jsonl'), `${JSON.stringify({
    id: 'sa-probe-fixture-1',
    title: '探针夹具议程（cardId/status 过滤面判据）',
    mandateGoal: '验证 standing-agenda 过滤端点：cardId 命中与空集语义',
    evidence: ['file:simharness/tests/capability-probes.test.ts'],
    resumeCondition: { type: 'file' },
    parkedAt: 1,
    status: 'parked',
    resumeCount: 0,
    cardId: 't-probe-agenda-card',
  })}\n`)

  // userenv 夹具：default 档在册＋一个敏感键（脱敏回显面可读）
  const profileDir = join(dir, 'home', 'profiles', 'default')
  mkdirSync(profileDir, { recursive: true })
  writeFileSync(join(profileDir, '.env'), 'PROBE_DEMO_TOKEN=abcd1234\nPLAIN_KEY=hello\n')
  // vendor 技能面夹具：profile 无 config.yaml 时 readConfigYamlForProfile 直接抛
  // 「Studio profile config has not been configured」→列表/导出全 500（生产档必有该文件）
  writeFileSync(join(profileDir, 'config.yaml'), '{}\n')
  mkdirSync(join(profileDir, 'skills'), { recursive: true })
  // projectworkflow 夹具：临时看板根（默认板 kanban.db）
  makeKanbanDb(join(dir, 'kanban', 'kanban.db'))
  mkdirSync(join(dir, 'exec-records'), { recursive: true })

  const Koa = (await import('koa')).default
  const bodyParser = (await import('@koa/bodyparser')).default
  const { handoffRoutes } = await import('../../custom/server/handoff/handoff-controller')
  const { proactivityRouter } = await import('../../custom/server/proactivity/proactivity-controller')
  const { workbenchRoutes } = await import('../../custom/server/harness/workbench/controller')
  const { governanceRoutes } = await import('../../custom/server/governance/governance-controller')
  const trustRoutes = (await import('../../custom/server/trust/controller')).default
  const { projectworkflowRoutes } = await import('../../custom/server/projectworkflow/controller')
  const executionRecordsRoutes = (await import('../../custom/server/execution-records/controller')).default
  const { userenvRoutes } = await import('../../custom/server/userenv/controller')
  const { userPermsAuditRoutes } = await import('../../custom/server/userperms/controller')
  // W4 组 14：harness 治理面整路由（tool-contracts/execution-join/taskmodel 所在）
  const { harnessRoutes } = await import('../../custom/server/harness/harness-controller')
  // 发现测试探测（组 1 续）：eval 域路由（evalRoutes 自带 /api/hermes/eval prefix）
  const { evalRoutes } = await import('../../custom/server/eval/controller')
  // run31 组 15-16：proactive 二轮＋always-on 域路由（均自带完整 prefix，挂根即可；
  // lineage 随既有 harnessRoutes 已挂）。outbox 自动轮在 VITEST 下不启动（控制器内守卫）。
  const { earnedAutonomyRouter } = await import('../../custom/server/executioncontract/earned-autonomy')
  const { standingAgendaRouter } = await import('../../custom/server/standingagenda/agenda-controller')
  const { runOutcomeRouter } = await import('../../custom/server/notify/run-outcome-controller')
  const { outboxRouter } = await import('../../custom/server/outbox/outbox-controller')
  // run32 组 18：sim-product 产品面三路由（场景库/拍摄位/运行监督——路径自带完整
  // /api/sim 与 /api/simrun prefix，挂根即可；cwd=仓根时默认数据路径直接可达）
  const simScenariosRoutes = (await import('../../custom/server/controllers/sim/scenarios')).default
  const simCapturePlanRoutes = (await import('../../custom/server/controllers/sim/capture-plan')).default
  const simRunRoutes = (await import('../../custom/server/simrun/router')).default
  // vendor 技能面的生产装配：profile-config 等依赖注入在 import 时接线（与 studio
  // 启动同源），不接则 readConfigYamlForProfile 抛「not been configured」→全 500
  await import('../../vendor/hermes-studio/packages/server/src/bootstrap/agent-profile-adapter')
  const { skillRoutes } = await import('../../vendor/hermes-studio/packages/server/src/modules/hermes/routes/skills')
  // Koa 的 app.use 不收路径前缀；用 Router.use 挂子路由（与生产装配同形）。
  // 自带 prefix 的路由（governance/projectworkflow/execution-records/userenv/userperms/
  // vendor skills）挂根；无 prefix 的（trust）按生产挂法挂到 /api/harness/trust 之下。
  const Router = (await import('@koa/router')).default
  const root = new Router()
  root.use('/api/harness/handoff', handoffRoutes.routes(), handoffRoutes.allowedMethods())
  root.use('/api/harness/workbench', workbenchRoutes.routes(), workbenchRoutes.allowedMethods())
  root.use('/api/harness/trust', trustRoutes.routes(), trustRoutes.allowedMethods())
  root.use(proactivityRouter.routes(), proactivityRouter.allowedMethods())
  root.use(governanceRoutes.routes(), governanceRoutes.allowedMethods())
  root.use(projectworkflowRoutes.routes(), projectworkflowRoutes.allowedMethods())
  root.use(executionRecordsRoutes.routes(), executionRecordsRoutes.allowedMethods())
  root.use(userenvRoutes.routes(), userenvRoutes.allowedMethods())
  root.use(userPermsAuditRoutes.routes(), userPermsAuditRoutes.allowedMethods())
  root.use(harnessRoutes.routes(), harnessRoutes.allowedMethods())
  root.use(evalRoutes.routes(), evalRoutes.allowedMethods())
  root.use(earnedAutonomyRouter.routes(), earnedAutonomyRouter.allowedMethods())
  root.use(standingAgendaRouter.routes(), standingAgendaRouter.allowedMethods())
  root.use(runOutcomeRouter.routes(), runOutcomeRouter.allowedMethods())
  root.use(outboxRouter.routes(), outboxRouter.allowedMethods())
  root.use(simScenariosRoutes.routes(), simScenariosRoutes.allowedMethods())
  root.use(simCapturePlanRoutes.routes(), simCapturePlanRoutes.allowedMethods())
  root.use(simRunRoutes.routes(), simRunRoutes.allowedMethods())
  root.use(skillRoutes.routes(), skillRoutes.allowedMethods())
  const app = new Koa()
  app.use(bodyParser())
  // 鉴权夹具（2026-11-06，存量红修复）：25c7c8e77 起用户面（userenv 等）走
  // requireProfileParameterAccess——无 ctx.state.user 一律 401。生产装配里该状态
  // 由上游 requireUserJwt 写入；本测试 Koa 未挂认证链，补同形 principal 夹具。
  // 判据不放宽：探测全绿要求不变。
  // 2026-12-24 双令牌（spec D7）：/stop 在平台路由政策登记为仅超管可调，两条停止负例
  // 要按令牌分身份才验得动——员工令牌→admin，其余（超管令牌、无令牌）→super_admin。
  // 平台主体只有 super_admin / admin 两种角色（custom/platform/contracts/identity.ts）。
  app.use(async (ctx, next) => {
    const bearer = /^Bearer (.+)$/.exec(String(ctx.headers.authorization ?? ''))?.[1]
    ctx.state.user = bearer === STAFF_TOKEN
      ? { id: 2, username: 'probe-staff', role: 'admin', status: 'active', profiles: ['default'] }
      : { id: 1, username: 'probe-admin', role: 'super_admin', status: 'active' }
    await next()
  })
  // 路由守卫挂生产同一件（routes.ts 以同一政策注册表挂 enforcePlatformRoutePolicy）：
  // 对照负例的 403 必须出自它，不是夹具手写的应答。范围取承载 sim-launch 的 harnessRoutes。
  const { enforcePlatformRoutePolicy } = await import('../../custom/server/platform/authz/route-guard')
  const { platformRoutePolicies } = await import('../../registries/server/platform-route-policy')
  app.use(enforcePlatformRoutePolicy([harnessRoutes], platformRoutePolicies))
  // 运行时在跑的夹具（2026-12-24）：生产状态由 sim-launch 模块里的子进程句柄决定，单测起不了
  // 真运行时——主负例的运行时守卫要用例能验，就在路由之前改写状态应答，并记下停止请求到了几次。
  // 只在专用用例里打开，其余用例原样走生产路由。
  app.use(async (ctx, next) => {
    if (!fakeRunning) return next()
    if (ctx.method === 'GET' && ctx.path === '/api/harness/sim-launch/status') {
      ctx.body = { ok: true, enabled: true, running: true, process: { runId: 'probe-run', pid: 4242, startedAt: 0 }, lastStopAudit: null }
      return
    }
    if (ctx.method === 'POST' && ctx.path === '/api/harness/sim-launch/stop') stopHits += 1
    return next()
  })
  app.use(root.routes())
  server = createServer(app.callback())
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})

afterAll(() => {
  server?.close()
  for (const [k, v] of Object.entries(prevEnv)) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
  if (dir) rmSync(dir, { recursive: true, force: true })
})

describe('mx-capability-probes', () => {
  it('十九组探测全绿，产物 capability-probes.json 落盘且计数自洽', async () => {
    const out = join(dir, 'evidence')
    // 与驱动同形：员工令牌走全体探测，超管令牌只给组 19 停止主负例（spec D7）
    const r = await runProbe(['--base', base, '--out', out, '--token', STAFF_TOKEN, '--admin-token', ADMIN_TOKEN])
    expect(r.code, `probe 退出码非 0：${r.stderr || r.stdout}`).toBe(0)
    const file = join(out, 'capability-probes.json')
    expect(existsSync(file)).toBe(true)
    const report = JSON.parse(readFileSync(file, 'utf8')) as {
      total: number
      passed: number
      failed: number
      byGroup: Record<string, { ok: number; failed: number }>
      results: Array<{ group: string; ok: boolean; detail?: string }>
    }
    expect(report.failed).toBe(0)
    expect(report.passed).toBe(report.total)
    expect(report.total).toBeGreaterThanOrEqual(46)
    // 十九组齐全（组名是方案 §5.11 的十四条验证面；W4 扩组 harness-contract；
    // run31 扩组 proactive-r2/always-on/kanban-version——方案 §5.15；
    // run32 扩组 sim-product——方案 §5.17/§5.11 组 18；
    // L034 批扩组 l034-faces——方案 §5.20 组 19）
    const groups = [
      'proactivity', 'handoff', 'acceptance', 'claims', 'workbench', 'schedule', 'dispatch',
      'fourgap', 'projectworkflow', 'execution-records', 'userenv', 'userperms', 'skills', 'harness-contract',
      'proactive-r2', 'always-on', 'kanban-version', 'sim-product', 'l034-faces',
    ]
    for (const g of groups) {
      expect(report.byGroup[g], `缺组 ${g}`).toBeTruthy()
      expect(report.byGroup[g].failed, `组 ${g} 有失败：${JSON.stringify(report.results.filter((x) => x.group === g && !x.ok))}`).toBe(0)
    }
    // 夹具造了未终结项目：组 9 条件负例必须真跑（不是 skip）
    const pwNegative = report.results.find((x) => x.group === 'projectworkflow' && x.name.includes('负例'))
    expect(pwNegative?.ok, `projectworkflow 负例未过：${pwNegative?.detail}`).toBe(true)
    expect(JSON.stringify(pwNegative?.detail), '夹具有未终结项目，负例不得走 skip 分支').not.toContain('skipped')
    // 组 14 三负例必须真红绿（参数门/404 fail-closed/板必填——契约面的存在理由）
    const hcNegatives = report.results.filter((x) => x.group === 'harness-contract' && x.name.includes('负例'))
    expect(hcNegatives.length, 'harness-contract 负例数不足').toBeGreaterThanOrEqual(3)
    for (const n of hcNegatives) expect(n.ok, `harness-contract 负例未过：${n.detail}`).toBe(true)
    const hcVersion = report.results.find((x) => x.group === 'harness-contract' && x.name.includes('版本'))
    expect(hcVersion?.ok, `契约版本锚未过：${hcVersion?.detail}`).toBe(true)
    // run31 组 15：三负例必须真红绿（apply 400/409、lineage 400、agenda 空集/404）
    const pr2Negatives = report.results.filter((x) => x.group === 'proactive-r2' && x.name.includes('负例'))
    expect(pr2Negatives.length, 'proactive-r2 负例数不足').toBeGreaterThanOrEqual(3)
    for (const n of pr2Negatives) expect(n.ok, `proactive-r2 负例未过：${JSON.stringify(n.detail)}`).toBe(true)
    // 夹具种了带 cardId 的议程：过滤正例必须真命中（不得走 skip 分支）
    const saFilter = report.results.find((x) => x.group === 'proactive-r2' && x.name.includes('过滤生效'))
    expect(saFilter?.ok, `standing-agenda 过滤正例未过：${saFilter?.detail}`).toBe(true)
    expect(JSON.stringify(saFilter?.detail), '夹具有带 cardId 记录，过滤正例不得走 skip 分支').not.toContain('skipped')
    // run31 组 16：always-on 两负例必须真红绿（词表外 400／非法 recipient 400，先于落账）
    const aoNegatives = report.results.filter((x) => x.group === 'always-on' && x.name.includes('负例'))
    expect(aoNegatives.length, 'always-on 负例数不足').toBeGreaterThanOrEqual(1)
    for (const n of aoNegatives) expect(n.ok, `always-on 负例未过：${JSON.stringify(n.detail)}`).toBe(true)
    // run31 组 17：kanban REST 面依赖 Python CLI 子进程，单测 Koa 不挂该路由——
    // 两探针必须绿且如实 skip（活体 studio 上 CAS 负例按条件执行，spec D2/D3）
    const kvProbes = report.results.filter((x) => x.group === 'kanban-version')
    expect(kvProbes.length, 'kanban-version 探针数不足').toBe(2)
    for (const p of kvProbes) {
      expect(p.ok, `kanban-version 探针未过：${JSON.stringify(p.detail)}`).toBe(true)
      expect(JSON.stringify(p.detail), '单测环境 kanban 面未挂，必须 skip 而非误判').toContain('skipped')
    }
    // run32 组 18：sim-product 三面只读——cwd=仓根时场景库/拍摄位默认路径可达
    // （非空正例），运行监督在 OBS_SIM_ROOT 缺席时 enabled:false＋reason（fail-soft 语义）
    const spProbes = report.results.filter((x) => x.group === 'sim-product')
    expect(spProbes.length, 'sim-product 探针数不足').toBe(4)
    for (const p of spProbes) {
      expect(p.ok, `sim-product 探针未过：${JSON.stringify(p.detail)}`).toBe(true)
    }
    const spList = report.results.find((x) => x.group === 'sim-product' && x.name.includes('发现面'))
    expect(JSON.stringify(spList?.detail), '夹具 cwd=仓根，场景库必须非空').toContain('"available":true')
    const spMonitor = report.results.find((x) => x.group === 'sim-product' && x.name.includes('运行监督'))
    expect(JSON.stringify(spMonitor?.detail), '监督状态须如实回 disabled（OBS_SIM_ROOT 缺席）').toContain('"enabled":false')
    // 2026-12-24 组 19 双令牌（spec D7）：主负例以超管令牌证明停止守卫会拒——拒止文案不得是
    // 路由守卫的；对照负例以员工令牌钉住「员工不可停」。夹具两种令牌都给了，谁都不许走令牌缺席分支。
    const l034Stops = report.results.filter((x) => x.group === 'l034-faces' && x.name.includes('/stop'))
    expect(l034Stops.length, 'l034-faces 停止负例应为主、对照两条').toBe(2)
    const mainStop = stopNegative(report, '超管令牌')
    const controlStop = stopNegative(report, '员工令牌')
    for (const n of [mainStop, controlStop]) {
      expect(n, 'l034-faces 缺停止负例').toBeTruthy()
      expect(n?.ok, `l034-faces 停止负例未过：${JSON.stringify(n?.detail)}`).toBe(true)
    }
    const mainDetail = mainStop?.detail as { status?: number; error?: string }
    expect([403, 409]).toContain(mainDetail?.status)
    expect(mainDetail?.error, '主负例须被停止守卫拒，不是路由守卫').not.toBe('需要平台超级管理员权限')
    expect(controlStop?.detail, '对照负例应如实回 403').toEqual({ status: 403 })
  })

  it('超管令牌缺席：停止主负例记失败不跳过（admin-token-unavailable），退出 1（spec D7）', async () => {
    const out = join(dir, 'evidence-no-admin')
    const r = await runProbe(['--base', base, '--out', out, '--token', STAFF_TOKEN])
    expect(r.code, `应退出 1，stderr：${r.stderr}`).toBe(1)
    expect(r.stderr).toContain('admin-token-unavailable')
    const report = readReport(out)
    const mainStop = stopNegative(report, '超管令牌')
    expect(report.results.filter((x) => !x.ok).map((x) => x.name), '只有主负例失败，其余探测不受牵连').toEqual([mainStop?.name])
    expect(String(mainStop?.detail)).toContain('admin-token-unavailable')
  })

  it('验收反例：超管令牌位给了员工令牌，主负例拿到路由守卫的 403 即判失败', async () => {
    const out = join(dir, 'evidence-staff-as-admin')
    const r = await runProbe(['--base', base, '--out', out, '--token', STAFF_TOKEN, '--admin-token', STAFF_TOKEN])
    expect(r.code, `员工令牌的 403 不得判主负例通过，stderr：${r.stderr}`).toBe(1)
    const report = readReport(out)
    const mainStop = stopNegative(report, '超管令牌')
    expect(mainStop?.ok).toBe(false)
    expect(String(mainStop?.detail)).toContain('路由守卫')
    expect(stopNegative(report, '员工令牌')?.ok, '对照负例不受牵连').toBe(true)
  })

  it('有在跑的推演运行时：主负例不发停止请求，如实记跳过且不计失败（超管的 /stop 会真停）', async () => {
    fakeRunning = true
    stopHits = 0
    try {
      const out = join(dir, 'evidence-running')
      const r = await runProbe(['--base', base, '--out', out, '--token', STAFF_TOKEN, '--admin-token', ADMIN_TOKEN])
      expect(stopHits, '运行时在跑时不得发停止请求').toBe(0)
      expect(r.code, `运行时在跑不是能力失效，应退出 0，stderr：${r.stderr}`).toBe(0)
      const mainStop = stopNegative(readReport(out), '超管令牌')
      expect(mainStop?.ok, `主负例应记跳过而非失败：${JSON.stringify(mainStop?.detail)}`).toBe(true)
      expect(JSON.stringify(mainStop?.detail), '须如实写明跳过').toContain('skipped')
    } finally {
      fakeRunning = false
    }
  })

  it('服务不可达时仍写产物并退出 2（run27 分型：环境态≠能力失效，不静默不误冻）', async () => {
    const out = join(dir, 'evidence-down')
    const r = await runProbe(['--base', 'http://127.0.0.1:9', '--out', out])
    expect(r.code).toBe(2)   // run27 复盘根治：全失败皆 fetch failed＝基座不可达环境态
    const report = JSON.parse(readFileSync(join(out, 'capability-probes.json'), 'utf8')) as { failed: number }
    expect(report.failed).toBeGreaterThan(0)
  })
})
