// custom/server/orchestrator/gate-runner.ts
// 只读质量门禁运行器（2026-12-19 吸收 L057，P230 覆盖层一小步）。
// 编排节拍里的一步（默认关闭，ORCHESTRATOR_GATE_ON_TICK=1 开）：对门禁列里带工作区的任务，
// 在它的工作区跑只读检查，结论落证据台账（按任务归档的 verification 记录）。
// - 门禁角色由这里的确定性运行器承担，不派智能体会话；
// - 只读靠沙箱强制：断网、净化环境变量，唯一的写放行是 /dev/null（git 启动时要按读加写打开它，
//   写进 /dev/null 不落任何文件；实测不放行时 git 在沙箱里直接起不来）；沙箱不可用就不执行，不裸跑；
// - 节奏走 squad-coordinator 的三个纯函数（评估必录 → 派后停等 → 回收后再评估），每轮最多派一个；
// - 只落证据：不移卡、不阻断流转、不改派单简报。
// - 证据里不带命令输出原文，只带判定与计数：输出里可能夹带秘密，证据台账是长期保存的。
import { DatabaseSync } from 'node:sqlite'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { appendEvidence, listEvidence, type EvidenceRecord, type VerificationVerdict } from '../evidence/evidence-store'
import { kanbanHome } from '../lib/paths'
import { detectSandboxSupport, runSandboxed, type SandboxRunResult, type SandboxSupport } from '../sandbox/exec-sandbox'
import { collect, dispatch, reevaluate, type CoordState, type Evaluation } from '../squadcoord/squad-coordinator'
import { allBoardDbsOf } from '../services/hermes/kanban-layout'

/** 承接人写门禁角色（列编排表里评审列的 specialist 同名）。 */
export const GATE_ROLE = 'review-guard'
/** 证据的写入者标记：按它区分运行器落的结果与其他验证记录。 */
export const GATE_ACTOR = 'gate-runner'
export const DEFAULT_GATE_COLUMN = 'review'
export const DEFAULT_GATE_TIMEOUT_MS = 60_000
const MAX_GATE_TIMEOUT_MS = 600_000
/** 每轮评估最多看多少个候选（轮转）：门禁列里卡多时，免得一轮起几十个沙箱进程。 */
export const GATE_SCAN_LIMIT = 20
/** 简单命令语法（与图引擎门目录同款）：无引号、无反斜线、无 shell 控制符。 */
const COMMAND_TOKEN = /^[A-Za-z0-9_./:@%+=-]+$/
const DETAIL_CAP = 200
const PATHS_SHOWN = 5
/** 唯一写放行：/dev/null。沙箱配置档只认「可写目录」白名单，设备空文件按子路径规则同样匹配。 */
export const GATE_SANDBOX_WRITABLE = ['/dev/null'] as const

/** 配置非法：稳定错误码，消息不含配置原值。 */
export class GateRunnerConfigError extends Error {
  readonly code = 'gate_runner_config_invalid'
  constructor(message: string) {
    super(message)
    this.name = 'GateRunnerConfigError'
  }
}

export function gateOnTick(env: NodeJS.ProcessEnv = process.env): boolean {
  return (env.ORCHESTRATOR_GATE_ON_TICK ?? '').trim() === '1'
}

export function gateColumnFromEnv(env: NodeJS.ProcessEnv = process.env): string {
  return (env.ORCHESTRATOR_GATE_COLUMN ?? '').trim() || DEFAULT_GATE_COLUMN
}

/** 运维声明的只读命令：逗号分隔，每条按空白切成固定参数。 */
export function gateCommandsFromEnv(env: NodeJS.ProcessEnv = process.env): string[] {
  const raw = (env.ORCHESTRATOR_GATE_COMMANDS ?? '').trim()
  if (!raw) return []
  const commands = raw.split(',').map((c) => c.trim()).filter(Boolean)
  for (const command of commands) {
    for (const token of command.split(/\s+/)) {
      if (!COMMAND_TOKEN.test(token)) {
        throw new GateRunnerConfigError('ORCHESTRATOR_GATE_COMMANDS 只支持不带引号与 shell 控制符的简单命令')
      }
    }
  }
  return commands
}

export function gateTimeoutMsFromEnv(env: NodeJS.ProcessEnv = process.env): number {
  const raw = Number(env.ORCHESTRATOR_GATE_TIMEOUT_MS ?? '')
  return Number.isSafeInteger(raw) && raw > 0 ? Math.min(raw, MAX_GATE_TIMEOUT_MS) : DEFAULT_GATE_TIMEOUT_MS
}

export interface GateCheckResult {
  id: string
  status: 'pass' | 'fail' | 'inconclusive'
  /** 判定依据的一句话：不含命令输出原文。 */
  detail: string
}

export interface GateRunOutcome {
  taskId: string
  /** 工作区当时的提交号；工作区不是 git 仓时为空。 */
  head: string | null
  checks: GateCheckResult[]
  verdict: VerificationVerdict
  durationMs: number
  finishedAt: number
}

export interface GateTickResult {
  state: CoordState
  /** 评估结论（评估必录铁则）。 */
  rationale?: string
  taskId?: string
  /** 回收后的结论。 */
  verdict?: VerificationVerdict
  evidenceId?: string
  /** 证据是否新落：同一提交号已有记录时为 false。 */
  added?: boolean
  /** 派出去的那一次还在跑。 */
  waiting?: boolean
  error?: string
}

export interface GateRunnerDeps {
  /** 测试替换 OS 进程边界；缺省始终是真实的 runSandboxed。 */
  run?: (opts: { argv: string[]; cwd: string; timeoutMs?: number }) => Promise<SandboxRunResult>
  detect?: () => SandboxSupport
  /** 看板根；缺省 kanbanHome()。 */
  kanbanHome?: string
  /** 声明的只读命令；缺省读环境变量。 */
  commands?: string[]
  column?: string
  timeoutMs?: number
}

export interface GateCandidate { taskId: string; board: string; workspace: string }

const msg = (e: unknown): string => (e instanceof Error ? e.message : String(e))

function clip(text: string, cap = DETAIL_CAP): string {
  const cps = [...text.trim()]
  return cps.length <= cap ? cps.join('') : `${cps.slice(0, cap - 1).join('')}…`
}

function hasTable(db: DatabaseSync, name: string): boolean {
  return Boolean(db.prepare(`SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = ?`).get(name))
}

/** 表里有没有这一列。调用方只传代码里写死的表名与列名。 */
function hasColumn(db: DatabaseSync, table: string, column: string): boolean {
  return (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name?: unknown }>).some((c) => c.name === column)
}

/** 看板库读失败的汇总：几个库，分别是哪个库、什么原因（板名与数据库报错，不含卡面内容）。 */
function boardsUnreadable(failed: readonly string[]): string {
  return `${failed.length} 个看板库读不到：${failed.map((f) => clip(f)).join('；')}`
}

/** 门禁列里带工作区路径的任务；下划线开头的归档看板不读（与自主完成率读数同口径）。
 *  tasks 表没有工作区列的库（旧表结构；2026-12-20 本机 30 个库里有 3 个）直接跳过：那里的卡都不带工作区，没有可检的对象，不算读失败。 */
export function listGateCandidates(home: string, column: string): { candidates: GateCandidate[]; failed: string[] } {
  const candidates: GateCandidate[] = []
  const failed: string[] = []
  for (const board of allBoardDbsOf(home, { skipUnderscored: true })) {
    let db: DatabaseSync | null = null
    try {
      db = new DatabaseSync(board.dbPath, { readOnly: true })
      if (hasTable(db, 'tasks') && hasColumn(db, 'tasks', 'workspace_path')) {
        const rows = db.prepare('SELECT id, workspace_path FROM tasks WHERE status = ? AND workspace_path IS NOT NULL').all(column) as Array<{ id: string; workspace_path: unknown }>
        for (const r of rows) {
          const workspace = typeof r.workspace_path === 'string' ? r.workspace_path.trim() : ''
          if (workspace && typeof r.id === 'string') candidates.push({ taskId: r.id, board: board.slug, workspace })
        }
      }
    } catch (e) {
      failed.push(`${board.slug}：${msg(e)}`)
    } finally {
      try { db?.close() } catch { /* 关库失败不掩盖原错 */ }
    }
  }
  return { candidates, failed }
}

/** 该任务最近一条运行器证据（新在前）。 */
export function lastGateRecord(taskId: string): EvidenceRecord | null {
  return listEvidence(taskId, 'verification', 50).find((r) => r.actor === GATE_ACTOR) ?? null
}

export function verdictOf(checks: readonly GateCheckResult[]): VerificationVerdict {
  if (checks.some((c) => c.status === 'fail')) return 'fail'
  if (checks.some((c) => c.status === 'inconclusive')) return 'conditional'
  return 'pass'
}

/** 证据号带提交号：同一任务同一提交号只落一条。 */
export function gateEvidenceId(taskId: string, head: string | null): string {
  return `gate-${taskId}-${head ?? 'nogit'}`.replace(/[^A-Za-z0-9._:-]/g, '_').slice(0, 120)
}

/** 执行结果的一句话：不带输出原文。 */
/** 不经 git、只看目录：工作区或其上级有没有 .git（目录或文件都算——工作树与子模块里是文件）。 */
function looksLikeGitRepo(workspace: string): boolean {
  let current = resolve(workspace)
  for (;;) {
    if (existsSync(join(current, '.git'))) return true
    const parent = dirname(current)
    if (parent === current) return false
    current = parent
  }
}

export function describeRun(r: SandboxRunResult): string {
  if (r.status === 'timeout') return `超时（${clip(r.detail ?? '超过时限')}）`
  if (r.status === 'unavailable') return `沙箱不可用：${clip(r.detail ?? '原因未说明')}`
  if (r.status === 'error') return `没能执行：${clip(r.detail ?? r.stderr ?? '原因未说明')}`
  return `退出码 ${r.exitCode ?? '未知'}`
}

/** 「工作树干净」：status 输出为空才算干净；执行不了算存疑。输出里的路径是文件路径，可以带进证据。 */
export function cleanTreeCheck(r: SandboxRunResult): GateCheckResult {
  if (r.status !== 'ok') return { id: 'clean-tree', status: 'inconclusive', detail: describeRun(r) }
  if (r.exitCode !== 0) return { id: 'clean-tree', status: 'inconclusive', detail: `退出码 ${r.exitCode}` }
  const lines = r.stdout.split('\n').filter((l) => l.trim())
  if (!lines.length) return { id: 'clean-tree', status: 'pass', detail: '没有未提交与未跟踪的改动' }
  const paths = lines.slice(0, PATHS_SHOWN).map((l) => clip(l.slice(3), 80))
  return { id: 'clean-tree', status: 'fail', detail: `${lines.length} 处未提交或未跟踪的改动：${paths.join('、')}${lines.length > PATHS_SHOWN ? ' 等' : ''}` }
}

/** 声明命令：退出码 0 通过；执行不了（超时、出错、沙箱不可用）算存疑，不算不通过。 */
export function commandCheck(index: number, argv: readonly string[], r: SandboxRunResult): GateCheckResult {
  const id = `cmd-${index}(${argv[0] ?? '?'})`
  if (r.status !== 'ok') return { id, status: 'inconclusive', detail: describeRun(r) }
  return r.exitCode === 0 ? { id, status: 'pass', detail: '退出码 0' } : { id, status: 'fail', detail: `退出码 ${r.exitCode}` }
}

type Probe = { kind: 'repo'; head: string } | { kind: 'no-commit' } | { kind: 'unknown'; detail: string }

interface Flight {
  taskId: string
  board: string
  rationale: string
  done: boolean
  outcome?: GateRunOutcome
  error?: string
}

export interface GateRunnerStatus {
  state: CoordState
  inFlight: string | null
  last: GateTickResult | null
  column: string
  commandCount: number
  timeoutMs: number
}

export class GateRunner {
  private state: CoordState = 'evaluating'
  private flight: Flight | null = null
  private last: GateTickResult | null = null
  /** 候选轮转游标。 */
  private cursor = 0
  /** 工作区不是 git 仓、已经落过存疑证据的任务：服务重启前不再重试。 */
  private settled = new Set<string>()
  private readonly commands: string[]
  private readonly column: string
  private readonly timeoutMs: number

  constructor(private deps: GateRunnerDeps = {}, env: NodeJS.ProcessEnv = process.env) {
    this.commands = deps.commands ?? gateCommandsFromEnv(env)
    this.column = deps.column ?? gateColumnFromEnv(env)
    this.timeoutMs = deps.timeoutMs ?? gateTimeoutMsFromEnv(env)
  }

  status(): GateRunnerStatus {
    return {
      state: this.state,
      inFlight: this.flight ? this.flight.taskId : null,
      last: this.last,
      column: this.column,
      commandCount: this.commands.length,
      timeoutMs: this.timeoutMs,
    }
  }

  /** 等在途的那一次跑完（收尾与测试用）。 */
  async idle(): Promise<void> {
    while (this.flight && !this.flight.done) await new Promise((r) => setImmediate(r))
  }

  /** 节拍每轮调一次：按小队状态机推进一步。 */
  async advance(): Promise<GateTickResult> {
    if (this.state === 'dispatched') return this.collectIfDone()
    const support = (this.deps.detect ?? detectSandboxSupport)()
    if (!support.available) {
      // 不落证据：什么都没跑，不能留下一条像是跑过的记录
      return this.keep({ state: this.state, error: `沙箱不可用，只读门禁不执行：${support.detail}` })
    }
    const home = this.deps.kanbanHome?.trim() || kanbanHome()
    const { candidates, failed } = listGateCandidates(home, this.column)
    const fresh = candidates.filter((c) => !this.settled.has(c.taskId))
    const n = fresh.length
    let scanned = 0
    for (let i = 0; i < Math.min(n, GATE_SCAN_LIMIT); i += 1) {
      const c = fresh[(this.cursor + i) % n]
      scanned += 1
      const probe = await this.probe(c.workspace)
      if (probe.kind === 'repo' && lastGateRecord(c.taskId)?.revision?.head === probe.head) continue
      const evaluation: Evaluation = {
        rationale: `任务 ${c.taskId}（板 ${c.board}）在门禁列 ${this.column}，${
          probe.kind === 'repo' ? `提交 ${probe.head.slice(0, 12)}` : probe.kind === 'no-commit' ? '仓里还没有提交' : '工作区读不到提交号'
        } 上没有只读门禁证据`,
        assignees: [GATE_ROLE],
      }
      const transition = dispatch(this.state, evaluation)
      if (transition.refusal) return this.keep({ state: this.state, error: transition.refusal, rationale: evaluation.rationale })
      this.state = transition.state
      const flight: Flight = { taskId: c.taskId, board: c.board, rationale: evaluation.rationale, done: false }
      this.flight = flight
      void this.execute(c, probe)
        .then((outcome) => { flight.done = true; flight.outcome = outcome })
        .catch((e) => { flight.done = true; flight.error = msg(e) })
      this.cursor = (this.cursor + i + 1) % n
      return this.keep({ state: this.state, taskId: c.taskId, rationale: evaluation.rationale, ...(failed.length ? { error: boardsUnreadable(failed) } : {}) })
    }
    this.cursor = n ? (this.cursor + scanned) % n : 0
    const rationale = candidates.length === 0
      ? `门禁列 ${this.column} 里没有带工作区的任务`
      : n === 0
        ? `门禁列里的任务都已结清（工作区读不到提交号），服务重启前不再重试`
        : `看了 ${scanned} 个任务，当前提交号上都已有只读门禁证据`
    return this.keep({
      state: this.state,
      rationale,
      ...(failed.length ? { error: boardsUnreadable(failed) } : {}),
    })
  }

  private keep(result: GateTickResult): GateTickResult {
    this.last = result
    return result
  }

  private async collectIfDone(): Promise<GateTickResult> {
    const flight = this.flight
    if (!flight) {
      // 状态与事实不符（不该发生）：回到评估态，别卡死在派单态
      this.state = 'evaluating'
      return this.keep({ state: this.state, error: '派单态下没有在途任务，已回到评估态' })
    }
    if (!flight.done) return this.keep({ state: this.state, taskId: flight.taskId, waiting: true })
    this.flight = null
    const collected = collect(this.state)
    const again = reevaluate(collected.state)
    this.state = again.state
    if (flight.error) {
      return this.keep({ state: this.state, taskId: flight.taskId, error: `只读门禁执行出错：${flight.error}` })
    }
    const outcome = flight.outcome as GateRunOutcome
    if (outcome.head === null) this.settled.add(flight.taskId)
    const evidence: EvidenceRecord = {
      evidenceId: gateEvidenceId(outcome.taskId, outcome.head),
      taskId: outcome.taskId,
      kind: 'verification',
      at: outcome.finishedAt,
      actor: GATE_ACTOR,
      artifactType: 'gate-run',
      milestone: this.column,
      ref: 'orchestrator/gate-runner',
      note: `只读门禁：${outcome.checks.filter((c) => c.status === 'pass').length}/${outcome.checks.length} 项通过，用时 ${outcome.durationMs} 毫秒`,
      ...(outcome.head ? { revision: { base: this.baseOf(flight.taskId, outcome.head), head: outcome.head } } : {}),
      basis: outcome.checks.map((c) => `${c.id}=${c.status}（${c.detail}）`).join('；'),
      verdict: outcome.verdict,
    }
    const appended = appendEvidence(evidence)
    return this.keep({
      state: this.state,
      taskId: flight.taskId,
      verdict: outcome.verdict,
      evidenceId: evidence.evidenceId,
      added: appended.added,
      ...(appended.code ? { error: `证据没落上（${appended.code}）` } : {}),
    })
  }

  /** revision.base：上一次门禁证据的提交号；第一次等于本次提交号。 */
  private baseOf(taskId: string, head: string): string {
    const previous = lastGateRecord(taskId)?.revision?.head
    return previous && previous !== head ? previous : head
  }

  /** 先一步取提交号（绝大多数仓一次就成）；取不到再分辨是「不是 git 仓」还是「仓里没有提交」。 */
  private async probe(workspace: string): Promise<Probe> {
    const head = await this.run({ argv: ['git', 'rev-parse', '--verify', 'HEAD'], cwd: workspace })
    if (head.status !== 'ok') return { kind: 'unknown', detail: describeRun(head) }
    if (head.exitCode === 0) return { kind: 'repo', head: head.stdout.trim() }
    const dir = await this.run({ argv: ['git', 'rev-parse', '--git-dir'], cwd: workspace })
    if (dir.status !== 'ok') return { kind: 'unknown', detail: describeRun(dir) }
    if (dir.exitCode !== 0) {
      // 两条探测都失败时不一律记成「不是 git 仓」（2026-12-23 CI 存量红定谳：Linux 上 git 在沙箱里
      // 一启动就打不开 /dev/null，证据却写着「工作区不是 git 仓」，把排查引向错误方向）。
      // 目录里有 .git 而探测失败＝仓在，git 起不来。
      return {
        kind: 'unknown',
        detail: looksLikeGitRepo(workspace)
          ? `工作区是 git 仓，但 git 在沙箱里起不来（探测退出码 ${dir.exitCode}）`
          : '工作区不是 git 仓',
      }
    }
    return { kind: 'no-commit' }
  }

  private async execute(c: GateCandidate, probe: Probe): Promise<GateRunOutcome> {
    const startedAt = Date.now()
    const checks: GateCheckResult[] = []
    if (probe.kind === 'repo') {
      checks.push({ id: 'committed', status: 'pass', detail: probe.head })
    } else if (probe.kind === 'no-commit') {
      checks.push({ id: 'committed', status: 'fail', detail: '仓里还没有提交' })
    } else {
      checks.push({ id: 'committed', status: 'inconclusive', detail: probe.detail })
    }
    if (probe.kind === 'repo') {
      // --no-optional-locks：status 默认会顺手刷新索引（写操作），禁写下会失败；
      // 关掉 fsmonitor：免得工作区自己的 git 配置借 status 起一个进程
      const status = await this.run({ argv: ['git', '-c', 'core.fsmonitor=false', '--no-optional-locks', 'status', '--porcelain'], cwd: c.workspace })
      checks.push(cleanTreeCheck(status))
    }
    for (const [i, command] of this.commands.entries()) {
      const argv = command.split(/\s+/)
      checks.push(commandCheck(i + 1, argv, await this.run({ argv, cwd: c.workspace })))
    }
    return {
      taskId: c.taskId,
      head: probe.kind === 'repo' ? probe.head : null,
      checks,
      verdict: verdictOf(checks),
      durationMs: Date.now() - startedAt,
      finishedAt: Date.now(),
    }
  }

  private run(opts: { argv: string[]; cwd: string }): Promise<SandboxRunResult> {
    return (this.deps.run ?? runSandboxed)({ ...opts, timeoutMs: this.timeoutMs, writableRoots: [...GATE_SANDBOX_WRITABLE] })
  }
}

let defaultRunner: GateRunner | null = null

/** 节拍用的进程级单例：在途状态与游标要跨轮次留着。 */
export function defaultGateRunner(): GateRunner {
  defaultRunner ??= new GateRunner()
  return defaultRunner
}

export function _resetGateRunnerForTests(): void {
  defaultRunner = null
}
