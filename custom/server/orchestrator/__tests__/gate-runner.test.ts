// 只读门禁运行器守门（2026-12-19 吸收 L057，P230 覆盖层一小步）：状态机节奏、只读判定、证据幂等、节拍接入与状态读接口。
// 夹具落在临时目录（看板库、证据台账、治理事件）；进程边界用脚本化的假沙箱，另有一组用真沙箱跑真 git。
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer, type Server } from 'node:http'
import {
  GATE_ACTOR, GATE_SCAN_LIMIT, GateRunner, GateRunnerConfigError, cleanTreeCheck, commandCheck, describeRun,
  gateCommandsFromEnv, gateEvidenceId, gateOnTick, gateTimeoutMsFromEnv, lastGateRecord, listGateCandidates, verdictOf,
} from '../gate-runner'
import { resetOrchestratorForTests } from '../store'
import * as squad from '../../squadcoord/squad-coordinator'

// 包一层记录调用的小队状态机（行为不变）：节奏必须经它的三个纯函数推进，不另写状态判断
vi.mock('../../squadcoord/squad-coordinator', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../squadcoord/squad-coordinator')>()
  return { ...actual, dispatch: vi.fn(actual.dispatch), collect: vi.fn(actual.collect), reevaluate: vi.fn(actual.reevaluate) }
})
import { runOrchestratorTick, type TickResult } from '../tick'
import { detectSandboxSupport, runSandboxed, type SandboxRunResult, type SandboxSupport } from '../../sandbox/exec-sandbox'
import { appendEvidence, listEvidence } from '../../evidence/evidence-store'

let dir = ''
const saved: Record<string, string | undefined> = {}
const ENV_KEYS = [
  'HERMES_EVIDENCE_DIR', 'HERMES_GOV_EVENT_DIR', 'HERMES_KANBAN_HOME', 'HERMES_WEB_UI_HOME',
  'ORCHESTRATOR_GATE_COMMANDS', 'ORCHESTRATOR_GATE_ON_TICK', 'ORCHESTRATOR_GATE_TIMEOUT_MS', 'ORCHESTRATOR_GATE_COLUMN',
  // 节拍与控制器要隔离：编排库指到临时文件，定时器关掉
  'ORCHESTRATOR_DB', 'ORCHESTRATOR_ADMISSIONS', 'ORCHESTRATOR_TICK_INTERVAL_MS',
] as const

const ok = (stdout = '', exitCode = 0): SandboxRunResult => ({ status: 'ok', exitCode, stdout, stderr: '', stdoutTruncated: false, stderrTruncated: false })
const HEAD = 'a'.repeat(40)
const HEAD2 = 'b'.repeat(40)
const available = (): SandboxSupport => ({ backend: 'darwin-sandbox-exec', available: true, detail: '测试用假沙箱' })

/** 真沙箱里 git 的报错线索：门禁没判出 pass 时用同一组参数再探一次，把报错原话带进断言消息（仓库路径换成占位符）。
 *  证据台账不留命令输出（gate-runner 头注的纪律）；这里只进测试消息，仓库是临时夹具。 */
const sandboxedGitClue = async (cwd: string, outcome: { verdict?: string } | null | undefined): Promise<string> => {
  if (outcome?.verdict === 'pass') return '干净仓判定通过'
  const r = await runSandboxed({ argv: ['git', 'rev-parse', '--verify', 'HEAD'], cwd, writableRoots: ['/dev/null'], timeoutMs: 20_000 })
  const line = r.stderr.split('\n').find((l) => l.trim()) ?? r.stdout.trim()
  return `同参再探：status=${r.status} 退出码=${r.exitCode} 报错=${line.replaceAll(cwd, '<仓库>').slice(0, 200)}`
}

/** 命令脚本：按参数第一段分派；记下每次调用以便断言「跑了什么、没跑什么」。 */
function script(handler: (argv: string[], cwd: string) => SandboxRunResult | undefined) {
  const calls: Array<{ argv: string[]; cwd: string }> = []
  const run = async (opts: { argv: string[]; cwd: string; timeoutMs?: number; writableRoots?: string[]; envAllowlist?: string[] }): Promise<SandboxRunResult> => {
    calls.push({ argv: opts.argv, cwd: opts.cwd })
    // 只读靠沙箱强制：唯一的写放行是 /dev/null，工作区不许可写，也不许透传环境变量
    expect(opts.writableRoots).toEqual(['/dev/null'])
    expect(opts.envAllowlist).toBeUndefined()
    expect(Object.keys(opts).sort()).toEqual(['argv', 'cwd', 'timeoutMs', 'writableRoots'])
    return handler(opts.argv, opts.cwd) ?? ok()
  }
  return { run, calls }
}

/** 标准 git 脚本：已提交；dirty 时 status 列出改动。 */
function gitScript(opts: { head?: string | null; repo?: boolean; dirty?: string[]; commandExit?: number; commandStatus?: SandboxRunResult['status'] } = {}) {
  const head = opts.head === undefined ? HEAD : opts.head
  return script((argv) => {
    if (argv.includes('HEAD')) return head && opts.repo !== false ? ok(`${head}\n`) : ok('', 128)
    if (argv.includes('--git-dir')) return opts.repo === false ? ok('', 128) : ok('.git')
    if (argv.includes('status')) {
      if (opts.repo === false) return ok('', 128)
      return ok((opts.dirty ?? []).map((p) => ` M ${p}`).join('\n') + ((opts.dirty ?? []).length ? '\n' : ''))
    }
    // 声明命令
    if (opts.commandStatus && opts.commandStatus !== 'ok') {
      return { status: opts.commandStatus, exitCode: null, stdout: '', stderr: 'TOKEN=不得外泄-abc123', stdoutTruncated: false, stderrTruncated: false, detail: 'timed out' }
    }
    return ok('输出里也有 TOKEN=不得外泄-abc123\n', opts.commandExit ?? 0)
  })
}

/** legacy＝旧表结构：tasks 表没有工作区列（本机 30 个看板库里有 3 个是这样）。 */
function writeBoard(slug: string, tasks: Array<[id: string, status: string, workspace: string | null]>, options: { broken?: boolean; legacy?: boolean } = {}): void {
  const boardDir = join(dir, 'kanban', 'kanban', 'boards', slug)
  mkdirSync(boardDir, { recursive: true })
  if (options.broken) {
    writeFileSync(join(boardDir, 'kanban.db'), '不是数据库')
    return
  }
  const db = new DatabaseSync(join(boardDir, 'kanban.db'))
  if (options.legacy) {
    db.exec('CREATE TABLE tasks (id TEXT PRIMARY KEY, title TEXT, status TEXT)')
    const insertLegacy = db.prepare('INSERT INTO tasks (id, title, status) VALUES (?, ?, ?)')
    for (const [id, status] of tasks) insertLegacy.run(id, '标题不得外泄', status)
    db.close()
    return
  }
  db.exec('CREATE TABLE tasks (id TEXT PRIMARY KEY, title TEXT, status TEXT, workspace_path TEXT)')
  const insert = db.prepare('INSERT INTO tasks (id, title, status, workspace_path) VALUES (?, ?, ?, ?)')
  for (const [id, status, workspace] of tasks) insert.run(id, '标题不得外泄', status, workspace)
  db.close()
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'gate-runner-'))
  for (const key of ENV_KEYS) {
    saved[key] = process.env[key]
    delete process.env[key]
  }
  process.env.HERMES_EVIDENCE_DIR = join(dir, 'evidence')
  process.env.HERMES_GOV_EVENT_DIR = join(dir, 'gov-events')
  process.env.HERMES_WEB_UI_HOME = join(dir, 'web')
  process.env.HERMES_KANBAN_HOME = join(dir, 'kanban')
})

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (saved[key]) process.env[key] = saved[key]
    else delete process.env[key]
  }
  rmSync(dir, { recursive: true, force: true })
})

const WS = '/work/repo-a'
function seedOne(task = 'T-1', status = 'review'): void {
  writeBoard('alpha', [[task, status, WS]])
}

describe('配置读取', () => {
  it('声明命令：逗号分隔、按空白切参数；带引号或 shell 控制符的直接拒绝，消息不带原值', () => {
    expect(gateCommandsFromEnv({})).toEqual([])
    expect(gateCommandsFromEnv({ ORCHESTRATOR_GATE_COMMANDS: ' npm run typecheck , node scripts/x.mjs --check ' })).toEqual(['npm run typecheck', 'node scripts/x.mjs --check'])
    for (const bad of ['sh -c "rm -rf /"', 'a; rm', 'a | b', 'a $(b)', 'a `b`']) {
      let thrown: unknown
      try { gateCommandsFromEnv({ ORCHESTRATOR_GATE_COMMANDS: bad }) } catch (e) { thrown = e }
      expect(thrown).toBeInstanceOf(GateRunnerConfigError)
      expect((thrown as Error).message).not.toContain(bad)
      expect((thrown as GateRunnerConfigError).code).toBe('gate_runner_config_invalid')
    }
  })

  it('开关只认 1；超时缺省 60 秒、上限 10 分钟；门禁列缺省评审列', () => {
    expect(gateOnTick({})).toBe(false)
    expect(gateOnTick({ ORCHESTRATOR_GATE_ON_TICK: 'true' })).toBe(false)
    expect(gateOnTick({ ORCHESTRATOR_GATE_ON_TICK: ' 1 ' })).toBe(true)
    expect(gateTimeoutMsFromEnv({})).toBe(60_000)
    expect(gateTimeoutMsFromEnv({ ORCHESTRATOR_GATE_TIMEOUT_MS: '5000' })).toBe(5000)
    expect(gateTimeoutMsFromEnv({ ORCHESTRATOR_GATE_TIMEOUT_MS: '99999999' })).toBe(600_000)
    expect(gateTimeoutMsFromEnv({ ORCHESTRATOR_GATE_TIMEOUT_MS: '-3' })).toBe(60_000)
  })
})

describe('纯判定', () => {
  it('verdictOf：有不通过才是 fail；只是执行不了是 conditional；全过才 pass', () => {
    const pass = { id: 'a', status: 'pass' as const, detail: '' }
    const fail = { id: 'b', status: 'fail' as const, detail: '' }
    const inconclusive = { id: 'c', status: 'inconclusive' as const, detail: '' }
    expect(verdictOf([pass, pass])).toBe('pass')
    expect(verdictOf([pass, inconclusive])).toBe('conditional')
    expect(verdictOf([pass, inconclusive, fail])).toBe('fail')
  })

  it('工作树干净：输出为空才通过；有改动列出前五个路径与总数；执行不了算存疑', () => {
    expect(cleanTreeCheck(ok('\n'))).toEqual({ id: 'clean-tree', status: 'pass', detail: '没有未提交与未跟踪的改动' })
    const six = Array.from({ length: 6 }, (_, i) => `?? new-${i}.ts`).join('\n')
    expect(cleanTreeCheck(ok(`${six}\n`))).toEqual({
      id: 'clean-tree', status: 'fail',
      detail: '6 处未提交或未跟踪的改动：new-0.ts、new-1.ts、new-2.ts、new-3.ts、new-4.ts 等',
    })
    expect(cleanTreeCheck(ok('', 128)).status).toBe('inconclusive')
    expect(cleanTreeCheck({ ...ok(), status: 'timeout', detail: 'timed out after 60000ms' })).toEqual({ id: 'clean-tree', status: 'inconclusive', detail: '超时（timed out after 60000ms）' })
  })

  it('声明命令：编号加可执行名；退出码非 0 是不通过；超时是存疑', () => {
    expect(commandCheck(1, ['npm', 'run', 'typecheck'], ok())).toEqual({ id: 'cmd-1(npm)', status: 'pass', detail: '退出码 0' })
    expect(commandCheck(2, ['node', 'x.mjs'], ok('out', 2))).toEqual({ id: 'cmd-2(node)', status: 'fail', detail: '退出码 2' })
    expect(commandCheck(1, ['npm'], { ...ok(), status: 'timeout' }).status).toBe('inconclusive')
    expect(commandCheck(1, ['npm'], { ...ok(), status: 'unavailable', detail: 'off' })).toEqual({ id: 'cmd-1(npm)', status: 'inconclusive', detail: '沙箱不可用：off' })
  })

  it('describeRun：四种执行状态各有一句话；证据号带提交号且字符安全', () => {
    expect(describeRun(ok('', 3))).toBe('退出码 3')
    expect(describeRun({ ...ok(), status: 'error', detail: 'spawn failed' })).toBe('没能执行：spawn failed')
    expect(gateEvidenceId('T-1/x', HEAD)).toBe(`gate-T-1_x-${HEAD}`)
    expect(gateEvidenceId('T-1', null)).toBe('gate-T-1-nogit')
    expect(gateEvidenceId('T-1', HEAD).length).toBeLessThanOrEqual(120)
  })
})

describe('候选与节奏', () => {
  it('门禁列里没有带工作区的任务：只记评估结论，不派', async () => {
    seedOne('T-1', 'ready')
    writeBoard('beta', [['T-2', 'review', '   '], ['T-3', 'review', null]])
    const s = gitScript()
    const runner = new GateRunner({ run: s.run, detect: available, kanbanHome: join(dir, 'kanban'), commands: [] })
    const r = await runner.advance()
    expect(r).toEqual({ state: 'evaluating', rationale: '门禁列 review 里没有带工作区的任务' })
    expect(s.calls).toEqual([])
    expect(runner.status()).toMatchObject({ state: 'evaluating', inFlight: null, commandCount: 0 })
  })

  it('候选只取门禁列里带工作区的；归档目录不读；坏库记下来', () => {
    writeBoard('alpha', [['T-1', 'review', WS], ['T-2', 'done', WS], ['T-3', 'review', '']])
    writeBoard('_archive', [['T-9', 'review', WS]])
    writeBoard('broken', [], { broken: true })
    const r = listGateCandidates(join(dir, 'kanban'), 'review')
    expect(r.candidates).toEqual([{ taskId: 'T-1', board: 'alpha', workspace: WS }])
    expect(r.failed).toHaveLength(1)
    expect(r.failed[0]).toContain('broken')
  })

  it('tasks 表没有工作区列的旧库：跳过，既不出候选也不算读失败', () => {
    writeBoard('alpha', [['T-1', 'review', WS]])
    writeBoard('legacy', [['T-5', 'review', WS]], { legacy: true })
    const r = listGateCandidates(join(dir, 'kanban'), 'review')
    expect(r).toEqual({ candidates: [{ taskId: 'T-1', board: 'alpha', workspace: WS }], failed: [] })
  })

  it('真有库读不了：推进结果里的报错带板名与原因，不只是一个数', async () => {
    seedOne()
    writeBoard('broken', [], { broken: true })
    const s = gitScript()
    const runner = new GateRunner({ run: s.run, detect: available, kanbanHome: join(dir, 'kanban'), commands: [] })
    const r = await runner.advance()
    expect(r.state).toBe('dispatched')
    expect(r.error?.startsWith('1 个看板库读不到：broken：')).toBe(true)
    expect(r.error).not.toContain('标题')
  })

  it('沙箱不可用：一条命令都不跑、不落证据，如实带回原因', async () => {
    seedOne()
    const s = gitScript()
    const runner = new GateRunner({ run: s.run, detect: () => ({ backend: 'none', available: false, detail: 'HERMES_EXEC_SANDBOX=off' }), kanbanHome: join(dir, 'kanban') })
    const r = await runner.advance()
    expect(r).toEqual({ state: 'evaluating', error: '沙箱不可用，只读门禁不执行：HERMES_EXEC_SANDBOX=off' })
    expect(s.calls).toEqual([])
    expect(listEvidence('T-1')).toEqual([])
  })

  it('同一提交号上已有证据的任务在评估阶段跳过；每轮最多看 GATE_SCAN_LIMIT 个并轮转', async () => {
    const total = GATE_SCAN_LIMIT + 5
    writeBoard('alpha', Array.from({ length: total }, (_, i) => [`T-${String(i).padStart(2, '0')}`, 'review', `/work/repo-${i}`] as [string, string, string]))
    // 用一个运行器把 25 个任务都跑出证据（每轮推进两下：派出去、回收）
    const seeder = gitScript()
    const seederRunner = new GateRunner({ run: seeder.run, detect: available, kanbanHome: join(dir, 'kanban'), commands: [] })
    for (let i = 0; i < total * 4; i += 1) {
      await seederRunner.advance()
      await seederRunner.idle()
    }
    expect(listEvidence(`T-${String(total - 1).padStart(2, '0')}`)).toHaveLength(1)
    const s = gitScript()
    const runner = new GateRunner({ run: s.run, detect: available, kanbanHome: join(dir, 'kanban'), commands: [] })
    const first = await runner.advance()
    expect(first).toEqual({ state: 'evaluating', rationale: '看了 20 个任务，当前提交号上都已有只读门禁证据' })
    // 每个候选只探测一次提交号，不再跑 status
    expect(s.calls).toHaveLength(GATE_SCAN_LIMIT)
    expect(s.calls.every((c) => c.argv.join(' ') === 'git rev-parse --verify HEAD')).toBe(true)
    // 第二轮从上次停下的地方接着看（轮转），看完剩下的 5 个再绕回去
    const second = await runner.advance()
    expect(second.rationale).toBe('看了 20 个任务，当前提交号上都已有只读门禁证据')
    expect(s.calls.slice(0, GATE_SCAN_LIMIT).every((c, i) => c.cwd === `/work/repo-${i}`)).toBe(true)
    expect(s.calls.slice(GATE_SCAN_LIMIT, GATE_SCAN_LIMIT + 5).map((c) => c.cwd)).toEqual(['/work/repo-20', '/work/repo-21', '/work/repo-22', '/work/repo-23', '/work/repo-24'])
    expect(s.calls).toHaveLength(GATE_SCAN_LIMIT * 2)
  })
})

describe('派单、停等、回收', () => {
  it('已提交且干净：派出去后停等；回收落一条 pass 证据，状态机回到评估态', async () => {
    seedOne()
    const s = gitScript()
    const runner = new GateRunner({ run: s.run, detect: available, kanbanHome: join(dir, 'kanban'), commands: ['npm run typecheck'] })
    const dispatched = await runner.advance()
    expect(dispatched).toEqual({
      state: 'dispatched', taskId: 'T-1',
      rationale: `任务 T-1（板 alpha）在门禁列 review，提交 ${HEAD.slice(0, 12)} 上没有只读门禁证据`,
    })
    expect(runner.status()).toMatchObject({ state: 'dispatched', inFlight: 'T-1' })
    await runner.idle()
    // 跑完不等于回收：证据要等下一轮推进才落
    expect(listEvidence('T-1')).toEqual([])
    const collected = await runner.advance()
    expect(collected).toEqual({
      state: 'evaluating', taskId: 'T-1', verdict: 'pass', evidenceId: `gate-T-1-${HEAD}`, added: true,
    })
    expect(listEvidence('T-1')[0]).toMatchObject({
      evidenceId: `gate-T-1-${HEAD}`, taskId: 'T-1', kind: 'verification', actor: GATE_ACTOR, verdict: 'pass',
      artifactType: 'gate-run', milestone: 'review', revision: { base: HEAD, head: HEAD },
      note: expect.stringMatching(/^只读门禁：3\/3 项通过，用时 \d+ 毫秒$/),
      basis: `committed=pass（${HEAD}）；clean-tree=pass（没有未提交与未跟踪的改动）；cmd-1(npm)=pass（退出码 0）`,
    })
    expect(runner.status()).toMatchObject({ state: 'evaluating', inFlight: null, last: collected })
    // 跑过的命令：探测两下、看状态、跑声明命令，都在任务的工作区里
    expect(s.calls.map((c) => c.argv.join(' '))).toEqual([
      'git rev-parse --verify HEAD',
      'git -c core.fsmonitor=false --no-optional-locks status --porcelain', 'npm run typecheck',
    ])
    expect(new Set(s.calls.map((c) => c.cwd))).toEqual(new Set([WS]))
  })

  it('在途时推进只报停等，不起第二个任务', async () => {
    seedOne('T-1')
    writeBoard('beta', [['T-2', 'review', '/work/repo-b']])
    let release: () => void = () => {}
    const gate = new Promise<void>((r) => { release = r })
    const s = script((argv) => (argv.includes('status') ? undefined : ok(argv.includes('HEAD') ? `${HEAD}\n` : '.git')))
    const slow = {
      run: async (opts: { argv: string[]; cwd: string }): Promise<SandboxRunResult> => {
        if (opts.argv.includes('status')) await gate
        return s.run(opts)
      },
    }
    const runner = new GateRunner({ run: slow.run, detect: available, kanbanHome: join(dir, 'kanban'), commands: [] })
    expect((await runner.advance()).state).toBe('dispatched')
    const again = await runner.advance()
    expect(again).toEqual({ state: 'dispatched', taskId: 'T-1', waiting: true })
    expect(listEvidence('T-1')).toEqual([])
    release()
    await runner.idle()
    const collected = await runner.advance()
    expect(collected).toMatchObject({ state: 'evaluating', taskId: 'T-1', verdict: 'pass', added: true })
    // 第二个任务要等下一轮才会被评估派出
    expect((await runner.advance()).taskId).toBe('T-2')
  })

  it('工作树不干净：fail，依据里列出路径；再提交后提交号变了就再跑，新证据的 base 是上一次的提交号', async () => {
    seedOne()
    const s = gitScript({ dirty: ['src/a.ts', 'src/b.ts'] })
    const runner = new GateRunner({ run: s.run, detect: available, kanbanHome: join(dir, 'kanban'), commands: [] })
    await runner.advance()
    await runner.idle()
    const collected = await runner.advance()
    expect(collected).toMatchObject({ verdict: 'fail', added: true })
    expect(lastGateRecord('T-1')).toMatchObject({ verdict: 'fail', basis: `committed=pass（${HEAD}）；clean-tree=fail（2 处未提交或未跟踪的改动：src/a.ts、src/b.ts）` })
    // 工作区推进到新提交
    const s2 = gitScript({ head: HEAD2 })
    const runner2 = new GateRunner({ run: s2.run, detect: available, kanbanHome: join(dir, 'kanban'), commands: [] })
    expect((await runner2.advance()).state).toBe('dispatched')
    await runner2.idle()
    const second = await runner2.advance()
    expect(second).toMatchObject({ verdict: 'pass', evidenceId: `gate-T-1-${HEAD2}`, added: true })
    expect(lastGateRecord('T-1')?.revision).toEqual({ base: HEAD, head: HEAD2 })
    expect(listEvidence('T-1')).toHaveLength(2)
  })

  it('声明命令退出码非 0 是不通过；证据里不出现命令全文与输出原文', async () => {
    seedOne()
    const s = gitScript({ commandExit: 2 })
    process.env.ORCHESTRATOR_GATE_COMMANDS = 'npm run typecheck --token=SECRET-abc123'
    const runner = new GateRunner({ run: s.run, detect: available, kanbanHome: join(dir, 'kanban') })
    await runner.advance()
    await runner.idle()
    const r = await runner.advance()
    expect(r.verdict).toBe('fail')
    const text = JSON.stringify(listEvidence('T-1'))
    // 声明命令里的参数值与命令输出原文都不进证据
    expect(text).not.toContain('SECRET-abc123')
    expect(text).not.toContain('typecheck')
    expect(text).toContain('cmd-1(npm)=fail（退出码 2）')
  })

  it('声明命令超时是存疑而不是不通过', async () => {
    seedOne()
    const s = gitScript({ commandStatus: 'timeout' })
    const runner = new GateRunner({ run: s.run, detect: available, kanbanHome: join(dir, 'kanban'), commands: ['npm test'] })
    await runner.advance()
    await runner.idle()
    expect((await runner.advance()).verdict).toBe('conditional')
  })

  // 2026-12-23 CI 存量红定谳：Linux 上 /dev/null 被普通绑定进沙箱时 git 一启动就退出 128，两条探测都失败，
  // 从前一律记成「工作区不是 git 仓」。仓在而 git 起不来时，证据必须照实说。
  it('工作区是 git 仓而两条探测都失败：证据写「git 起不来」，不写「不是 git 仓」', async () => {
    const ws = join(dir, 'ws-with-git')
    mkdirSync(join(ws, '.git'), { recursive: true })
    writeBoard('alpha', [['T-1', 'review', ws]])
    const s = gitScript({ repo: false })
    const runner = new GateRunner({ run: s.run, detect: available, kanbanHome: join(dir, 'kanban'), commands: [] })
    await runner.advance()
    await runner.idle()
    expect(await runner.advance()).toMatchObject({ verdict: 'conditional', evidenceId: 'gate-T-1-nogit' })
    const basis = lastGateRecord('T-1')?.basis ?? ''
    expect(basis).toContain('committed=inconclusive（工作区是 git 仓，但 git 在沙箱里起不来（探测退出码 128）')
    expect(basis).not.toContain('不是 git 仓')
  })

  it('工作区不是 git 仓：存疑证据一条；之后不再重试', async () => {
    seedOne()
    const s = gitScript({ repo: false })
    const runner = new GateRunner({ run: s.run, detect: available, kanbanHome: join(dir, 'kanban'), commands: [] })
    await runner.advance()
    await runner.idle()
    const r = await runner.advance()
    expect(r).toMatchObject({ verdict: 'conditional', evidenceId: 'gate-T-1-nogit', added: true })
    expect(lastGateRecord('T-1')).toMatchObject({ verdict: 'conditional', basis: 'committed=inconclusive（工作区不是 git 仓）' })
    expect(lastGateRecord('T-1')?.revision).toBeUndefined()
    const before = s.calls.length
    // 已结清：下一轮连探测都不做
    expect(await runner.advance()).toMatchObject({ rationale: '门禁列里的任务都已结清（工作区读不到提交号），服务重启前不再重试' })
    expect(s.calls).toHaveLength(before)
  })

  it('仓里还没有提交：committed 不通过', async () => {
    seedOne()
    const s = gitScript({ head: null })
    const runner = new GateRunner({ run: s.run, detect: available, kanbanHome: join(dir, 'kanban'), commands: [] })
    await runner.advance()
    await runner.idle()
    expect((await runner.advance()).verdict).toBe('fail')
    expect(lastGateRecord('T-1')?.basis).toContain('committed=fail（仓里还没有提交）')
  })

  it('回收时同一提交号已有同号证据：幂等跳过（added=false），不多落一条', async () => {
    seedOne()
    const s = gitScript()
    const runner = new GateRunner({ run: s.run, detect: available, kanbanHome: join(dir, 'kanban'), commands: [] })
    await runner.advance()
    await runner.idle()
    // 派出去之后、回收之前，别处已经为同一提交号落过同号证据
    appendEvidence({ evidenceId: gateEvidenceId('T-1', HEAD), taskId: 'T-1', kind: 'verification', at: Date.now(), actor: 'another-process', verdict: 'pass', ref: 'test' })
    const r = await runner.advance()
    expect(r).toMatchObject({ verdict: 'pass', added: false })
    expect(listEvidence('T-1')).toHaveLength(1)
    expect(listEvidence('T-1')[0]?.actor).toBe('another-process')
  })
})

describe('节奏经小队状态机', () => {
  it('一个完整周期里 dispatch、collect、reevaluate 各走一次', async () => {
    vi.mocked(squad.dispatch).mockClear()
    vi.mocked(squad.collect).mockClear()
    vi.mocked(squad.reevaluate).mockClear()
    seedOne()
    const runner = new GateRunner({ run: gitScript().run, detect: available, kanbanHome: join(dir, 'kanban'), commands: [] })
    await runner.advance()
    await runner.idle()
    await runner.advance()
    expect([squad.dispatch, squad.collect, squad.reevaluate].map((f) => vi.mocked(f).mock.calls.length)).toEqual([1, 1, 1])
  })

  it('状态机拒绝派单时不硬转：留在评估态并把拒绝原因带回来', async () => {
    seedOne()
    const refusal = '评估必录：rationale 为空禁止派单'
    vi.mocked(squad.dispatch).mockReturnValueOnce({ state: 'evaluating', refusal })
    const s = gitScript()
    const runner = new GateRunner({ run: s.run, detect: available, kanbanHome: join(dir, 'kanban'), commands: [] })
    const r = await runner.advance()
    expect(r).toMatchObject({ state: 'evaluating', error: refusal })
    expect(runner.status().inFlight).toBeNull()
    // 没派出去：只做了探测，没跑 status
    expect(s.calls.map((c) => c.argv.join(' '))).toEqual(['git rev-parse --verify HEAD'])
    vi.mocked(squad.dispatch).mockClear()
  })
})

describe('节拍接入', () => {
  const noopFetch = (async () => new Response('{}')) as unknown as typeof fetch

  beforeEach(() => {
    process.env.ORCHESTRATOR_DB = join(dir, 'orch.sqlite')
    resetOrchestratorForTests()
  })
  afterEach(() => {
    resetOrchestratorForTests()
  })

  it('默认不开：结果里没有 gate 键；显式开或环境变量为 1 才推进；显式关优先；出错记进 errors', async () => {
    const calls: string[] = []
    const fake = { advance: async () => { calls.push('x'); return { state: 'evaluating' as const, rationale: '没有任务' } } }
    const off = await runOrchestratorTick({ evalEnabled: false, dbPaths: [], fetchImpl: noopFetch, gateRunner: fake, env: {} })
    expect('gate' in off).toBe(false)
    expect(calls).toEqual([])
    const on = await runOrchestratorTick({ evalEnabled: false, dbPaths: [], fetchImpl: noopFetch, gate: true, gateRunner: fake, env: {} })
    expect(on.gate).toEqual({ state: 'evaluating', rationale: '没有任务' })
    const byEnv = await runOrchestratorTick({ evalEnabled: false, dbPaths: [], fetchImpl: noopFetch, gateRunner: fake, env: { ORCHESTRATOR_GATE_ON_TICK: '1' } })
    expect(byEnv.gate).toEqual({ state: 'evaluating', rationale: '没有任务' })
    const forcedOff = await runOrchestratorTick({ evalEnabled: false, dbPaths: [], fetchImpl: noopFetch, gate: false, gateRunner: fake, env: { ORCHESTRATOR_GATE_ON_TICK: '1' } })
    expect('gate' in forcedOff).toBe(false)
    const failing = await runOrchestratorTick({
      evalEnabled: false, dbPaths: [], fetchImpl: noopFetch, gate: true, env: {},
      gateRunner: { advance: async () => { throw new Error('配置非法') } },
    })
    expect((failing as TickResult).errors.some((e) => e.startsWith('gate:配置非法'))).toBe(true)
    expect(calls).toHaveLength(2)
  })
})

describe('状态读接口（真 Koa）', () => {
  let server: Server | null = null
  afterAll(async () => {
    if (server) await new Promise<void>((r) => server!.close(() => r()))
  })

  it('读得到开关、状态机位置、门禁列、命令条数与沙箱能力', async () => {
    process.env.ORCHESTRATOR_GATE_COMMANDS = 'npm run typecheck,node scripts/x.mjs'
    process.env.ORCHESTRATOR_GATE_COLUMN = 'review'
    const Koa = (await import('koa')).default
    const { orchestratorRoutes } = await import('../controller')
    const app = new Koa()
    app.use(orchestratorRoutes.routes())
    server = createServer(app.callback())
    await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r))
    const port = (server.address() as { port: number }).port
    const res = await fetch(`http://127.0.0.1:${port}/api/orchestrator/gate-runner`)
    const body = await res.json() as { enabled: boolean; state: string; inFlight: string | null; last: unknown; column: string; commandCount: number; timeoutMs: number; sandbox: SandboxSupport }
    expect(res.status).toBe(200)
    expect(body.enabled).toBe(false)
    expect(body).toMatchObject({ state: 'evaluating', inFlight: null, last: null, column: 'review', commandCount: 2, timeoutMs: 60_000 })
    expect(typeof body.sandbox.available).toBe('boolean')
    expect(JSON.stringify(body)).not.toContain('typecheck')
  })
})

describe('真沙箱、真 git', () => {
  const support = detectSandboxSupport()
  it.skipIf(!support.available)('干净且已提交的仓 → pass；加了未跟踪文件 → fail 并列出路径', async () => {
    const repo = join(dir, 'repo')
    mkdirSync(repo, { recursive: true })
    const git = (...args: string[]) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    git('init', '-q')
    git('config', 'user.email', 't@example.invalid')
    git('config', 'user.name', '测试')
    writeFileSync(join(repo, 'a.txt'), 'hello\n')
    git('add', 'a.txt')
    git('commit', '-q', '-m', 'init')
    const head = git('rev-parse', 'HEAD').trim()
    writeBoard('alpha', [['T-1', 'review', repo]])
    const runner = new GateRunner({ kanbanHome: join(dir, 'kanban'), commands: [] })
    await runner.advance()
    await runner.idle()
    // 断言消息带上证据依据：红的时候看得到沙箱里到底判成了什么（2026-12-23 CI 存量红排查时看不到）；
    // 没判出 pass 时另带沙箱里 git 的报错原话——2026-12-24 持续集成上换成 --dev-bind 后仍是退出码 128，
    // 三个发行版容器里同参都能过，原因只能在运行机上看
    const first = await runner.advance()
    expect(first, `${lastGateRecord('T-1')?.basis}；${await sandboxedGitClue(repo, first)}`).toMatchObject({ verdict: 'pass', evidenceId: `gate-T-1-${head}`, added: true })
    writeFileSync(join(repo, 'scratch.txt'), 'tmp\n')
    git('commit', '-q', '--allow-empty', '-m', 'second')
    const head2 = git('rev-parse', 'HEAD').trim()
    const runner2 = new GateRunner({ kanbanHome: join(dir, 'kanban'), commands: [] })
    await runner2.advance()
    await runner2.idle()
    expect(await runner2.advance()).toMatchObject({ verdict: 'fail', evidenceId: `gate-T-1-${head2}` })
    expect(lastGateRecord('T-1')?.basis).toContain('1 处未提交或未跟踪的改动：scratch.txt')
    // 真跑过：证据文件确实落在隔离目录里
    const files = readdirSync(join(dir, 'evidence'))
    expect(files).toHaveLength(1)
    expect(readFileSync(join(dir, 'evidence', files[0]!), 'utf8')).toContain(GATE_ACTOR)
  }, 60_000)
})
