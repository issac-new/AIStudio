// custom/server/livesessions/process-resources.ts
// 进程资源采集：只读 ps，按 profile 聚合 CPU/内存；不杀不写。
import { execFile } from 'node:child_process'

export interface ProcessResource {
  pid: number
  ppid: number
  cpuPct: number
  memPct: number
  rssKb: number
  command: string
  profile: string | null
}

export interface ProcessResourceFace {
  ok: boolean
  at: number
  procs: ProcessResource[]
  error?: string
}

export interface ProcessResourceDeps {
  execImpl?: (cmd: string, args: string[]) => Promise<{ stdout: string }>
  now?: () => number
}

function profileOf(command: string): string | null {
  const m = command.match(/(?:^|\s)-p(?:\s+|=)([^\s]+)/) ?? command.match(/(?:^|\s)--profile(?:\s+|=)([^\s]+)/)
  return m ? m[1] : null
}

export function parsePsResourceLines(stdout: string): ProcessResource[] {
  const out: ProcessResource[] = []
  for (const line of stdout.split('\n')) {
    const m = line.trim().match(/^(\d+)\s+(\d+)\s+([\d.]+)\s+([\d.]+)\s+(\d+)\s+(.+)$/)
    if (!m) continue
    out.push({
      pid: Number(m[1]), ppid: Number(m[2]),
      cpuPct: Number(m[3]) || 0, memPct: Number(m[4]) || 0, rssKb: Number(m[5]) || 0,
      command: m[6].slice(0, 300), profile: profileOf(m[6]),
    })
  }
  return out
}

export function aggregateByProfile(procs: ProcessResource[]): Map<string, { cpuPct: number; memPct: number; rssKb: number }> {
  const map = new Map<string, { cpuPct: number; memPct: number; rssKb: number }>()
  for (const p of procs) {
    if (!p.profile) continue
    const cur = map.get(p.profile) ?? { cpuPct: 0, memPct: 0, rssKb: 0 }
    cur.cpuPct += p.cpuPct
    cur.memPct += p.memPct
    cur.rssKb += p.rssKb
    map.set(p.profile, cur)
  }
  return map
}

export async function collectProcessResources(deps: ProcessResourceDeps = {}): Promise<ProcessResourceFace> {
  const now = deps.now ?? (() => Date.now())
  const face: ProcessResourceFace = { ok: true, at: now(), procs: [] }
  const exec = deps.execImpl ?? ((cmd: string, args: string[]) => new Promise<{ stdout: string }>((resolve, reject) => {
    execFile(cmd, args, { timeout: 5_000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout) => {
      if (err) reject(err)
      else resolve({ stdout: String(stdout ?? '') })
    })
  }))
  try {
    const { stdout } = await exec('ps', ['-axo', 'pid,ppid,pcpu,pmem,rss,command'])
    face.procs = parsePsResourceLines(stdout)
  } catch (e) {
    face.ok = false
    face.error = (e as Error).message.slice(0, 120)
  }
  return face
}
