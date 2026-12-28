/**
 * 派发结果台账（4A 治理层第三期）——mention/column 引擎派发的 append-only 留痕。
 *
 * 定位：lane-specialist/coding-agent 的实耗信号面（第二期 untracked 的补齐）+
 * dispatch.successRate 的本地权威源（跨机仍以 Matrix task.receipt 为准，见 metrics.yaml）。
 *
 * 存储：~/.hermes-web-ui/overlay/dispatch-ledger.jsonl（GOVERNANCE_DISPATCH_LEDGER 覆盖），
 * 与 teams.json/raci sidecar 同域；append-only，超限（2×CAP 行）时截尾重写保最近 CAP 条
 * （原子写 tmp+rename）。写入 fail-soft：台账故障绝不影响派发主链路。
 *
 * 去重口径：commandId（引擎命令 uuid v7）跨 kind 唯一；column 条目比 mention 条目
 * 归因更细（specialist/role/column），统计时同 commandId 优先取 column 条目。
 */
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { atomicWriteText } from '../lib/fs-store'
import { underWebUi } from '../lib/paths'

export interface DispatchLedgerEntry {
  ts: number
  /** mention=引擎 @mention 派单（含 REST/column 经单例的通用留痕）；column=列编排步骤（归因更细） */
  kind: 'mention' | 'column'
  /** mention 目标（agent/squad 名）或 column 的 provider */
  target: string
  mentionKind?: 'agent' | 'squad'
  /** column step specialist（台账单元 id，守门已断言入账） */
  specialist?: string
  role?: string
  column?: string
  /** 列编排步骤 id（AutomationStep.id，L064 A1）：区分同列同 provider 的不同步骤，步骤级幂等键 */
  stepId?: string
  /** DispatchReasonCode（zcode/dispatch-reasons.ts 冻结词表，成功路径 queued/coalesced） */
  reason: string
  commandId?: string
  sessionId?: string
  workspaceId?: string
  /** 关联看板任务卡（进度可感知链）：mention 入参透传，进度聚合按此键关联引擎 run。 */
  taskId?: string
  /** 命中的交接规则 `<familyId>/<ruleId>`（EvoTeam 批 P5 可观测面）：该 step 派单注入了
   * 交接契约行才落值；缺席=NONE/未启用。命中率按 column 条目聚合（jq 面：
   * 有 handoffRule 行数 ÷ column=目标列 行数）。 */
  handoffRule?: string
  detail?: string
}

const CAP = 2000

/**
 * 测试进程的台账落点（2026-11-25，N34-12 的第二道防线）。
 * 全局测试设置 custom/client/test/setup.ts 已把「未指定路径」的测试指到临时文件，但那只对
 * 加载了该设置文件的入口生效——分支尚未含该修复、或别的入口直接 import 本模块时，用例会把
 * 派发结果追加进真实台账（实录：真实台账 3507 行里 3056 行是 /w/anywhere 的测试写入）。
 * 判定下沉到这里：vitest 进程内、未显式指定台账路径、也未显式隔离 HERMES_WEB_UI_HOME 时，
 * 一律落本进程专属的临时文件。条件与 setup.ts 逐字一致，两边同向收紧。
 */
let vitestLedgerFile: string | null = null
function testProcessLedgerPath(): string {
  if (!vitestLedgerFile) {
    vitestLedgerFile = join(mkdtempSync(join(tmpdir(), 'aistudio-vitest-ledger-')), 'dispatch-ledger.jsonl')
  }
  return vitestLedgerFile
}

export function dispatchLedgerPath(): string {
  const env = process.env.GOVERNANCE_DISPATCH_LEDGER?.trim()
  if (env) return resolve(env.replace(/^~/, homedir()))
  if (process.env.VITEST && !process.env.HERMES_WEB_UI_HOME?.trim()) return testProcessLedgerPath()
  return underWebUi('overlay', 'dispatch-ledger.jsonl')
}

/** 追加一条派发结果（fail-soft：任何异常仅告警不抛，不影响派发主链路）。 */
export function appendDispatchOutcome(entry: Omit<DispatchLedgerEntry, 'ts'> & { ts?: number }): void {
  try {
    const file = dispatchLedgerPath()
    mkdirSync(join(file, '..'), { recursive: true })
    const line = JSON.stringify({ ts: entry.ts ?? Date.now(), ...entry }) + '\n'
    appendFileSync(file, line)
    trimIfNeeded(file)
  } catch (err) {
    console.warn(`[dispatch-ledger] 追加失败（fail-soft）：${err instanceof Error ? err.message : String(err)}`)
  }
}

export interface DispatchDedupMatch {
  taskId: string
  kind: 'mention' | 'column'
  column?: string
  target?: string
  stepId?: string
}

/**
 * 步骤级派发去重纯判定（L064 A1 抽出供列派发、BFS 与 ITF 回放共用）：
 * - 窗口语义与原 hasRecentDispatch 一致（now - e.ts <= windowMs）；对 entries 全量过滤不 break，
 *   乱序传入时不会把中间的超窗口条目当成尾部提前截断。
 * - match.stepId 传入时要求台账行 e.stepId === match.stepId：旧无 stepId 行不吞修复后的明确步骤。
 * - match.stepId 未传时不检查 stepId，mention 与旧调用方行为保持不变。
 */
export function shouldDedupColumnStep(
  entries: readonly DispatchLedgerEntry[],
  match: DispatchDedupMatch,
  windowMs = 30 * 60 * 1000,
  now: number = Date.now(),
): boolean {
  for (const e of entries) {
    if (now - e.ts > windowMs) continue
    if (e.taskId !== match.taskId || e.kind !== match.kind) continue
    if (match.column !== undefined && e.column !== match.column) continue
    if (match.target !== undefined && e.target !== match.target) continue
    if (match.stepId !== undefined && e.stepId !== match.stepId) continue
    return true
  }
  return false
}

/** 派发幂等查询（长会话治理 B4）：窗口内是否已有同键派发。
 *  键 = taskId + kind + column + target（+ 可选 stepId）（run14 重启环重复副作用教训：重放先查账，
 *  30 分钟窗口内的同任务同步骤派单直接跳过）。fail-soft：读失败=不去重（放行）。 */
export function hasRecentDispatch(
  match: DispatchDedupMatch,
  windowMs = 30 * 60 * 1000,
  now: number = Date.now(),
): boolean {
  try {
    const entries = readDispatchLedger(CAP)
    return shouldDedupColumnStep(entries, match, windowMs, now)
  } catch {
    return false
  }
}

function trimIfNeeded(file: string): void {
  try {
    const stat = readFileSync(file, 'utf8').split('\n').filter(Boolean)
    if (stat.length <= CAP * 2) return
  atomicWriteText(file, stat.slice(-CAP).join('\n') + '\n')
  } catch { /* 截尾失败下次再试（append 已成功，不回滚） */ }
}

/** 读取台账（坏行跳过）；limit 取最近 N 条。 */
export function readDispatchLedger(limit = 2000): DispatchLedgerEntry[] {
  const file = dispatchLedgerPath()
  if (!existsSync(file)) return []
  try {
    const lines = readFileSync(file, 'utf8').split('\n').filter(Boolean)
    const out: DispatchLedgerEntry[] = []
    for (const line of lines.slice(-limit)) {
      try {
        const j = JSON.parse(line) as DispatchLedgerEntry
        if (j && typeof j.ts === 'number' && typeof j.target === 'string' && typeof j.reason === 'string') {
          out.push(j)
        }
      } catch { /* 坏行跳过 */ }
    }
    return out
  } catch {
    return []
  }
}
