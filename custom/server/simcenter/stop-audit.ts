// overlay/custom/server/simcenter/stop-audit.ts
// 停止推演后的终态核对（2026-12-03 三篇吸收轮 A1-7）。
//
// 来源：《从代码生成到可信交付：美团 AIDE 数据研发 Agent 实践》§3.3——
// “停止 Agent 不等于取消后台已有的任务，退出时仍需核实这些任务的实际状态”。
//
// 语义：
// - 停止前记下本次推演归属的进程集（根 PID 的后代 + 命令含 SIM_ROOT/RUN_ID 标记）；
// - 停止后复查这些 PID 是否仍存活，仍存活即残留；
// - 审计只读，不参与 kill 决策；采集失败如实 available:false，不把“查不到”写成“干净”。
//
// 不改进程组、不改 detached：停止流程仍是 SIGTERM→10s SIGKILL，审计是事后核对。

import { execFile } from 'node:child_process'

export interface ProcessRow {
  pid: number
  ppid: number
  command: string
}

export interface ProcessSnapshot {
  available: boolean
  rows: ProcessRow[]
  note?: string
}

export interface StopAudit {
  available: boolean
  checkedAt: string
  childExited: boolean
  /** 停止前圈定、停止后仍存活的进程 */
  residual: ProcessRow[]
  /** 无残留且根进程已退出 */
  clean: boolean
  /** 非 clean 的原因（人读） */
  reasons: string[]
  note?: string
}

/** 解析 `ps -axo pid=,ppid=,command=` 输出；畸形行跳过，不抛错。 */
export function parseProcessTable(stdout: string): ProcessRow[] {
  const rows: ProcessRow[] = []
  for (const line of String(stdout ?? '').split('\n')) {
    const m = line.trim().match(/^(\d+)\s+(\d+)\s+(.+)$/)
    if (!m) continue
    rows.push({ pid: Number(m[1]), ppid: Number(m[2]), command: m[3].slice(0, 500) })
  }
  return rows
}

/** 按 ppid 建树，返回 rootPid 的全部后代（不含 root 自身）。 */
export function collectDescendants(rootPid: number, rows: readonly ProcessRow[]): ProcessRow[] {
  if (!Number.isInteger(rootPid) || rootPid <= 0) return []
  const byParent = new Map<number, ProcessRow[]>()
  for (const r of rows) {
    const list = byParent.get(r.ppid) ?? []
    list.push(r)
    byParent.set(r.ppid, list)
  }
  const out: ProcessRow[] = []
  const seen = new Set<number>()
  const queue = [rootPid]
  while (queue.length > 0) {
    const pid = queue.shift() as number
    for (const child of byParent.get(pid) ?? []) {
      if (seen.has(child.pid)) continue
      seen.add(child.pid)
      out.push(child)
      queue.push(child.pid)
    }
  }
  return out
}

function commandHasMarker(command: string, simRoot: string, runId: string): boolean {
  const cmd = command.toLowerCase()
  const root = simRoot.trim().toLowerCase()
  const run = runId.trim().toLowerCase()
  if (root && cmd.includes(root)) return true
  // runId 可能很短（如 t1），过短会用子串误伤无关进程；只认 >=4 字符的运行标识。
  if (run.length >= 4 && cmd.includes(run)) return true
  return false
}

/**
 * 圈定本次推演归属的进程集：根 PID 的后代 ∪ 命令含 SIM_ROOT/RUN_ID 标记的进程。
 * 根进程自身不入集（由 childExited 单独判定）。
 */
export function markRunProcesses(
  rows: readonly ProcessRow[],
  opts: { rootPid: number; simRoot: string; runId: string },
): ProcessRow[] {
  const marked = new Map<number, ProcessRow>()
  for (const row of collectDescendants(opts.rootPid, rows)) marked.set(row.pid, row)
  for (const row of rows) {
    if (commandHasMarker(row.command, opts.simRoot, opts.runId)) marked.set(row.pid, row)
  }
  marked.delete(opts.rootPid)
  return [...marked.values()].sort((a, b) => a.pid - b.pid)
}

/** 停止前圈定、停止后仍存活的进程（按 PID 比对；短窗口内 PID 复用风险可接受，审计只读）。 */
export function diffResidual(
  beforeMarked: readonly ProcessRow[],
  afterRows: readonly ProcessRow[],
): ProcessRow[] {
  const alive = new Map(afterRows.map((r) => [r.pid, r]))
  const residual: ProcessRow[] = []
  for (const row of beforeMarked) {
    const now = alive.get(row.pid)
    if (now) residual.push(now)
  }
  return residual.sort((a, b) => a.pid - b.pid)
}

/** 采集进程快照；失败返回 available:false，不抛错。 */
export function snapshotProcesses(exec: typeof execFile = execFile): Promise<ProcessSnapshot> {
  return new Promise((resolve) => {
    exec('ps', ['-axo', 'pid=,ppid=,command='], { timeout: 2_000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => {
      if (err) {
        resolve({ available: false, rows: [], note: `ps 采集失败：${err.message}` })
        return
      }
      resolve({ available: true, rows: parseProcessTable(String(stdout ?? '')) })
    })
  })
}

/** 采集并圈定停止前归属集；供 sim-launch 在 kill 前调用。 */
export async function captureBefore(
  opts: { rootPid: number; simRoot: string; runId: string },
  exec: typeof execFile = execFile,
): Promise<{ snapshot: ProcessSnapshot; marked: ProcessRow[] }> {
  const snapshot = await snapshotProcesses(exec)
  const marked = snapshot.available
    ? markRunProcesses(snapshot.rows, opts)
    : []
  return { snapshot, marked }
}

/** 停止后复查：把停止前圈定集与停止后快照合成审计。 */
export async function auditAfterStop(
  input: {
    before: ProcessSnapshot
    marked: ProcessRow[]
    childExited: boolean
    checkedAt?: string
  },
  exec: typeof execFile = execFile,
): Promise<StopAudit> {
  const after = await snapshotProcesses(exec)
  const checkedAt = input.checkedAt ?? new Date().toISOString()
  if (!input.before.available || !after.available) {
    return {
      available: false,
      checkedAt,
      childExited: input.childExited,
      residual: [],
      clean: false,
      reasons: [input.before.note || after.note || '进程快照不可用，无法核对终态'],
      note: '采集失败如实标注，不把查不到写成干净',
    }
  }
  const residual = diffResidual(input.marked, after.rows)
  const reasons: string[] = []
  if (!input.childExited) reasons.push('根进程未退出（SIGKILL 后仍存活或状态未知）')
  if (residual.length > 0) reasons.push(`残留子进程 ${residual.length} 个`)
  return {
    available: true,
    checkedAt,
    childExited: input.childExited,
    residual,
    clean: input.childExited && residual.length === 0,
    reasons,
  }
}
