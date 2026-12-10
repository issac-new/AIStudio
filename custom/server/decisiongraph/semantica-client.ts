/**
 * 决策图谱 Semantica 客户端（乙4，2026-09-30 调研落地）。
 *
 * 形态：短生命周期 python 子进程（semantica-bridge.py）读写 studio 专用 KG 文件，
 * 不与 agent MCP 实例的 kg.json 共文件（两写者冲突）；写操作进程内串行（promise 链）
 * + bridge 侧 fcntl 文件锁 + tmp/rename 原子落盘。所有调用 fail-soft：bridge 缺席/
 * 超时/损坏返回 null，绝不打断派发/审批主链路。
 *
 * KG 路径：SEMANTICA_STUDIO_KG 覆盖，默认 ~/.hermes/semantica/studio-decisions.json。
 * Python：SEMANTICA_PYTHON 覆盖，默认探测链＝hermes-agent venv → venv.py311（2026-10-12 起
 * semantica 唯一宿主，Python <3.14 约束）→ mcp-installs/semantica/.venv（P185-① 独立 clone 正解位）；
 * 全链缺席一次性 WARN 后降级（P174 可见降级，不静默）。
 */
import { spawn } from 'node:child_process'
import { maybeSnapshot } from './replay'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { hermesHome, underHermes } from '../lib/paths'

/** 介入阶段：发起 / 设计 / 评审 / 实施 / 事后（《断裂与重建》6.1 决策权审计口径）。 */
export type DecisionStage = 'initiate' | 'design' | 'review' | 'implement' | 'posthoc'

export interface BridgeDecision {
  id: string
  category: string | null
  scenario: string | null
  outcome: string | null
  confidence: number | null
  decidedBy?: string | null
  reasoning?: string | null
  similarity?: number
  /** 介入阶段（2026-11-05 组织治理批）：决策权审计按阶段统计两比例；存量记录可缺，
   *  缺失时单独计入 unstaged，不按类目猜测回填。 */
  stage?: DecisionStage | null
}

export function studioKgPath(): string {
  const env = process.env.SEMANTICA_STUDIO_KG?.trim()
  if (env) return resolve(env.replace(/^~/, homedir()))
  return underHermes('semantica', 'studio-decisions.json')
}

/** 探测链全空时的一次性 WARN 标记（P174 可见降级：断链不许静默——2026-10-12 起断流两周无人发现的教训）。 */
let warnedPythonMissing = false

/** 在给定基座清单下探测 bridge python（2026-12-11 复盘批 P185-③；POSIX bin/python 与
 *  Windows scripts/python.exe 双布局）。每基座依序试：venv（2026-09-30 立项原始布局，agent
 *  v1.0.0 换血后已不存在，保留兼容位）→ venv.py311（2026-10-12 sol 批起 semantica 唯一宿主——
 *  semantica 要求 Python <3.14，主 venv 升 3.14 后迁入该 legacy 3.11 环境）→
 *  mcp-installs/semantica/.venv（runtime/semantica/manifest.yaml 底稿的独立 clone 布局，
 *  P185-① 落地后即为正解位）。 */
export function semanticaPythonIn(bases: string[]): string | null {
  for (const base of bases) {
    for (const venvRoot of [
      join(base, 'hermes-agent', 'venv'),
      join(base, 'hermes-agent', 'venv.py311'),
      join(base, 'mcp-installs', 'semantica', '.venv'),
    ]) {
      for (const cand of [join(venvRoot, 'bin', 'python'), join(venvRoot, 'scripts', 'python.exe')]) {
        if (existsSync(cand)) return cand
      }
    }
  }
  return null
}

/** 探测基座：HERMES_HOME（profile 场景）优先，根 ~/.hermes 兜底——venv.py311 是机器级共享
 *  基建（legacy 布局），不随 profile 迁移；HERMES_HOME 指向 profile 时只有根基座能命中
 *  （2026-12-11 本机实测：profile 基座全空、根基座 venv.py311 `import semantica` OK）。 */
export function probeBaseHomes(): string[] {
  return [...new Set([hermesHome(), join(homedir(), '.hermes')])]
}

/** 测试注入点：覆盖探测基座清单（与 setBridgeRunnerForTests 同族缝；null=恢复默认）。 */
let probeBasesOverride: string[] | null = null
export function setProbeBasesForTests(bases: string[] | null): void {
  probeBasesOverride = bases
}

export function semanticaPython(): string | null {
  const env = process.env.SEMANTICA_PYTHON?.trim()
  if (env) {
    if (existsSync(env)) return env
    return warnPythonMissing(`SEMANTICA_PYTHON 指向不存在的路径：${env}`)
  }
  const hit = semanticaPythonIn(probeBasesOverride ?? probeBaseHomes())
  if (hit) return hit
  return warnPythonMissing('探测链全空（各基座的 hermes-agent venv / venv.py311 / mcp-installs .venv 均缺席）')
}

function warnPythonMissing(detail: string): null {
  if (!warnedPythonMissing) {
    warnedPythonMissing = true
    console.warn(`[decision-graph] bridge python 缺席（${detail}；SEMANTICA_PYTHON 可覆盖）——决策图谱降级为 fail-soft no-op，不伪造读写结果（P174 可见降级）`)
  }
  return null
}

/** bridge 脚本路径（custom/server/decisiongraph/semantica-bridge.py）。 */
export function bridgeScript(): string {
  return join(__dirname, 'semantica-bridge.py')
}

/** 执行器注入点（单测用假执行器；默认真实 execFile）。 */
export type BridgeRunner = (python: string, args: string[], input: string | null, timeoutMs: number)
  => Promise<string>

/** 真执行器：spawn + stdin 透传（record/similar 的 JSON 走 stdin，免 shell 转义）。 */
const defaultRunner: BridgeRunner = (python, args, input, timeoutMs) =>
  new Promise((resolve_, reject) => {
    const child = spawn(python, [bridgeScript(), ...args], { stdio: ['pipe', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      reject(new Error(`bridge-timeout>${timeoutMs}ms`))
    }, timeoutMs)
    child.stdout.on('data', (d: Buffer) => { out += d.toString() })
    child.stderr.on('data', (d: Buffer) => { err += d.toString() })
    child.on('error', (e) => { clearTimeout(timer); reject(e) })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (code === 0) resolve_(out)
      else reject(new Error(`bridge exit ${code}: ${err.slice(-300)}`))
    })
    if (input !== null) child.stdin.write(input)
    // EPIPE 兜底：python 提前退出且 stdin 还有未刷写数据时，stdin 的 error 事件无人
    // 监听会变成 uncaughtException → upstream http.ts 的 FATAL shutdown 整个 server 退出。
    // 结果判定统一走 close 事件，这里只吞错。
    child.stdin.on('error', () => {})
    child.stdin.end()
  })

let runner: BridgeRunner = defaultRunner
export function setBridgeRunnerForTests(r: BridgeRunner | null): void {
  runner = r ?? defaultRunner
}

/** 写串行链：同进程内 bridge record 逐个执行（跨进程由 fcntl 锁兜底）。 */
let writeChain: Promise<unknown> = Promise.resolve()

function parseOut<T>(stdout: string): T | null {
  // bridge 的 json 行可能在 gensim 警告行之后——取最后一行合法 JSON。
  const lines = stdout.split('\n').filter((l) => l.trim().startsWith('{'))
  for (let i = lines.length - 1; i >= 0; i--) {
    try { return JSON.parse(lines[i]) as T } catch { /* 继续找 */ }
  }
  return null
}

async function runBridge<T>(op: string, opts: {
  input?: string, timeoutMs?: number, serialize?: boolean, extraArgs?: string[]
} = {}): Promise<T | null> {
  // 显式关闭（HERMES_DECISION_GRAPH=0）是 deliberate opt-out，不告警；python 缺席的告警
  // 已在 semanticaPython() 探测链处一次性发出。
  if (process.env.HERMES_DECISION_GRAPH === '0') return null
  const python = semanticaPython()
  if (!python) return null
  // record/chain 走异步面（无人同步等）：20s 容忍高负载下 python 冷启动+semantica
  // 重载入；similar 保持调用方显式预算（派单同步路径 5s 约束，乙5 设计）。
  const timeoutMs = opts.timeoutMs ?? 20000
  const exec = async (): Promise<T | null> => {
    try {
      const args = [op, '--kg', studioKgPath(), ...(opts.extraArgs ?? [])]
      const stdout = await runner(python, args, opts.input ?? null, timeoutMs)
      const parsed = parseOut<T>(stdout)
      return parsed && (parsed as { ok?: boolean }).ok !== false ? parsed : null
    } catch (err) {
      console.warn(`[decision-graph] bridge ${op} 失败（fail-soft）：${err instanceof Error ? err.message : String(err)}`)
      return null
    }
  }
  if (opts.serialize) {
    const next = writeChain.then(exec, exec)
    writeChain = next.catch(() => undefined)
    return next
  }
  return exec()
}

export interface RecordInput {
  category: string
  scenario: string
  reasoning: string
  outcome: string
  confidence?: number
  decisionMaker?: string
  metadata?: Record<string, unknown>
  /** 落账后自动检索近邻先例并建 PRECEDENT_FOR 因果边（乙4 因果链）。 */
  linkPrecedent?: boolean
}

export async function recordDecision(input: RecordInput): Promise<{ decisionId: string; precedentOf: string | null } | null> {
  const res = await runBridge<{ ok: boolean; decisionId: string; precedentOf: string | null }>('record', {
    serialize: true,
    input: JSON.stringify({
      category: input.category,
      scenario: input.scenario,
      reasoning: input.reasoning,
      outcome: input.outcome,
      confidence: input.confidence ?? 0.8,
      decision_maker: input.decisionMaker ?? 'studio',
      metadata: input.metadata ?? {},
      link_precedent: input.linkPrecedent === true,
    }),
  })
  const out = res?.decisionId ? { decisionId: res.decisionId, precedentOf: res.precedentOf ?? null } : null
  // 落账成功后节流快照（丁9）：fire-and-forget，绝不阻塞落账返回。
  if (out) maybeSnapshot()
  return out
}

export async function findSimilar(scenario: string, category?: string, max = 3): Promise<BridgeDecision[]> {
  const res = await runBridge<{ ok: boolean; results: BridgeDecision[] }>('similar', {
    timeoutMs: 5000,
    input: JSON.stringify({ scenario, category, max }),
  })
  return res?.results ?? []
}

export async function causalChain(decisionId: string): Promise<BridgeDecision[]> {
  const res = await runBridge<{ ok: boolean; chain: BridgeDecision[] }>('chain', {
    timeoutMs: 12000,
    extraArgs: ['--id', decisionId],
  })
  return res?.chain ?? []
}

export async function listDecisions(limit = 50): Promise<{ decisions: BridgeDecision[]; total: number }> {
  if (process.env.HERMES_DECISION_GRAPH === '0') return { decisions: [], total: 0 }
  const python = semanticaPython()
  if (!python) return { decisions: [], total: 0 }
  try {
    const stdout = await runner(python, ['list', '--kg', studioKgPath(), '--limit', String(limit)], null, 12000)
    const parsed = parseOut<{ ok: boolean; decisions: BridgeDecision[]; total: number }>(stdout)
    return parsed ? { decisions: parsed.decisions ?? [], total: parsed.total ?? 0 } : { decisions: [], total: 0 }
  } catch {
    return { decisions: [], total: 0 }
  }
}

/** 决策图谱证据 reason_code 机器码白名单（P174：只收真实产出值域的闭集；2026-12-11 复盘批收口）。 */
export const BRIDGE_REASONS = ['ok', 'bridge_python_missing', 'bridge_unavailable', 'kg_absent'] as const
export type BridgeReason = (typeof BRIDGE_REASONS)[number]
export function isBridgeReason(v: unknown): v is BridgeReason {
  return (BRIDGE_REASONS as readonly string[]).includes(v as string)
}

export async function kgStatus(): Promise<{
  available: boolean
  python: boolean
  /** 证据三态（P174）：桥不可达/KG 缺席=not_collected；桥响应且 KG 在=collected。 */
  evidenceStatus: 'collected' | 'not_collected'
  reasonCode: BridgeReason
  kgPath: string
  exists: boolean
  nodes: number
  decisions: number
}> {
  const python = semanticaPython()
  const kgPath = studioKgPath()
  const base = { available: false, python: Boolean(python), evidenceStatus: 'not_collected' as const, reasonCode: 'bridge_python_missing' as BridgeReason, kgPath, exists: existsSync(kgPath), nodes: 0, decisions: 0 }
  if (!python) return base
  const res = await runBridge<{ ok: boolean; exists: boolean; nodes: number; decisions: number }>('status', { timeoutMs: 5000 })
  if (!res) return { ...base, python: true, reasonCode: 'bridge_unavailable' }
  if (!res.exists) return { ...base, python: true, reasonCode: 'kg_absent' }
  return { available: true, python: true, evidenceStatus: 'collected', reasonCode: 'ok', kgPath, exists: res.exists, nodes: res.nodes, decisions: res.decisions }
}
