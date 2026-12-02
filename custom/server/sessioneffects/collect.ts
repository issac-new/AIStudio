// custom/server/sessioneffects/collect.ts
// 只读采集：git status/diff、匹配进程树、lsof 网络/打开文件、四类线索。
// 只覆盖当前打开的进程/文件/连接，不是全量审计；不引 eBPF。
import { execFile } from 'node:child_process'
import { deriveClues } from './clues'
import { parseGitStatus, parseLsofFiles, parseLsofNetwork, parsePsRows } from './parse'
import type {
  EffectsSourceStatus, EndpointRow, GitChange, OpenFileRow, ProcessRow, SessionEffectsReport,
} from './types'

export interface EffectsExec {
  (cmd: string, args: string[]): Promise<{ stdout: string }>
}
export interface EffectsDeps { exec?: EffectsExec; now?: () => number }
export interface EffectsInput { sessionId: string; workspace: string; profile?: string }

const DEFAULT_EXEC: EffectsExec = (cmd, args) => new Promise((resolve, reject) => {
  execFile(cmd, args, { timeout: 5_000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => {
    if (err) reject(err)
    else resolve({ stdout: String(stdout ?? '') })
  })
})

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function selectProcesses(rows: ProcessRow[], workspace: string, profile: string): ProcessRow[] {
  const profileRe = profile
    ? new RegExp(`(?:^|\\s)(?:-p|--profile)\\s+${escapeRegExp(profile)}(?:\\s|$)`)
    : null
  const matches = rows.filter(p => p.command.includes(workspace) || (profileRe ? profileRe.test(p.command) : false))
  const byPid = new Map(rows.map(p => [p.pid, p]))
  const childrenOf = new Map<number, ProcessRow[]>()
  for (const p of rows) {
    const list = childrenOf.get(p.ppid)
    if (list) list.push(p)
    else childrenOf.set(p.ppid, [p])
  }
  const selected = new Map<number, ProcessRow>()
  const queue = matches.map(p => p.pid)
  while (queue.length && selected.size < 50) {
    const pid = queue.shift()!
    if (selected.has(pid)) continue
    const row = byPid.get(pid)
    if (!row) continue
    selected.set(pid, row)
    for (const child of childrenOf.get(pid) ?? []) queue.push(child.pid)
  }
  return [...selected.values()]
}

export async function collectSessionEffects(
  input: EffectsInput,
  deps: EffectsDeps = {},
): Promise<SessionEffectsReport> {
  const exec = deps.exec ?? DEFAULT_EXEC
  const now = deps.now ?? (() => Date.now())
  const workspace = input.workspace.trim()
  const profile = (input.profile ?? '').trim()

  if (!workspace) {
    return {
      ok: true, available: false, sessionId: input.sessionId, workspace: null, generatedAt: now(),
      sources: [
        { id: 'git', available: false, note: '未绑定工作区' },
        { id: 'process', available: false, note: '未绑定工作区' },
        { id: 'network', available: false, note: '未绑定工作区' },
        { id: 'files', available: false, note: '未绑定工作区' },
      ],
      git: { available: false, branch: null, changes: [], diffStat: null },
      processes: [], endpoints: [], openFiles: [], clues: [],
      notes: ['未绑定工作区：只提示，不猜工作区'],
    }
  }

  const sources: EffectsSourceStatus[] = []
  const notes: string[] = []
  let branch: string | null = null
  let changes: GitChange[] = []
  let diffStat: string | null = null
  let gitAvailable = false
  try {
    const git = (args: string[]): Promise<{ stdout: string }> => exec('git', ['-C', workspace, ...args])
    branch = (await git(['rev-parse', '--abbrev-ref', 'HEAD'])).stdout.trim() || null
    changes = parseGitStatus((await git(['status', '--porcelain=v1'])).stdout)
    diffStat = (await git(['diff', '--stat'])).stdout.trim() || null
    gitAvailable = true
  } catch (e) {
    notes.push(`git 读取失败：${(e as Error).message.slice(0, 120)}`)
  }
  sources.push({ id: 'git', available: gitAvailable, ...(gitAvailable ? {} : { note: 'git 不可用或非仓库' }) })

  let psRows: ProcessRow[] = []
  let processAvailable = false
  let selected: ProcessRow[] = []
  try {
    psRows = parsePsRows((await exec('ps', ['-axo', 'pid,ppid,pcpu,pmem,command'])).stdout)
    selected = selectProcesses(psRows, workspace, profile)
    processAvailable = true
  } catch (e) {
    notes.push(`ps 读取失败：${(e as Error).message.slice(0, 120)}`)
  }
  sources.push({ id: 'process', available: processAvailable, ...(processAvailable ? {} : { note: 'ps 不可用' }) })

  const endpoints: EndpointRow[] = []
  const openFiles: OpenFileRow[] = []
  let networkOk = 0
  let filesOk = 0
  let networkTried = 0
  let filesTried = 0
  for (const p of selected.slice(0, 10)) {
    networkTried += 1
    try {
      endpoints.push(...parseLsofNetwork((await exec('lsof', ['-n', '-P', '-i', '-a', '-p', String(p.pid)])).stdout, p.pid))
      networkOk += 1
    } catch { /* 单 pid lsof 失败不拖垮整表 */ }
    filesTried += 1
    try {
      openFiles.push(...parseLsofFiles((await exec('lsof', ['-n', '-P', '-p', String(p.pid)])).stdout, p.pid))
      filesOk += 1
    } catch { /* 同上 */ }
  }
  const networkAvailable = networkTried > 0 && networkOk > 0
  const filesAvailable = filesTried > 0 && filesOk > 0
  if (networkTried > 0 && networkOk === 0) notes.push('lsof 网络读取全部失败')
  if (filesTried > 0 && filesOk === 0) notes.push('lsof 打开文件读取全部失败')
  if (selected.length > 10) notes.push('lsof 只覆盖前 10 个匹配进程')
  sources.push({ id: 'network', available: networkAvailable, ...(networkAvailable ? {} : { note: networkTried ? 'lsof 不可用' : '无匹配进程' }) })
  sources.push({ id: 'files', available: filesAvailable, ...(filesAvailable ? {} : { note: filesTried ? 'lsof 不可用' : '无匹配进程' }) })

  const cappedEndpoints = endpoints.slice(0, 50)
  const cappedFiles = openFiles.slice(0, 100)
  if (endpoints.length > 50) notes.push('端点已截断到 50')
  if (openFiles.length > 100) notes.push('打开文件已截断到 100')

  const clues = deriveClues({ workspace, processes: selected, openFiles: cappedFiles })
  notes.push('只覆盖当前进程打开的文件/连接，不是全量审计')
  notes.push('线索只披露不阻断；不引 eBPF')

  return {
    ok: true,
    available: gitAvailable || processAvailable,
    sessionId: input.sessionId,
    workspace,
    generatedAt: now(),
    sources,
    git: { available: gitAvailable, branch, changes, diffStat },
    processes: selected,
    endpoints: cappedEndpoints,
    openFiles: cappedFiles,
    clues,
    notes,
  }
}
