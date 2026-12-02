// custom/server/sessioneffects/parse.ts
// 只读命令输出解析：git status、ps 行、lsof 网络/文件。
import type { EndpointRow, GitChange, OpenFileRow, ProcessRow } from './types'

export function parseGitStatus(stdout: string): GitChange[] {
  const out: GitChange[] = []
  for (const line of stdout.split('\n')) {
    if (!line.trim()) continue
    const m = line.match(/^(..)\s+(.+)$/)
    if (!m) continue
    const status = m[1].trim() || 'M'
    let path = m[2]
    if (status.startsWith('R') || status.startsWith('C')) {
      const idx = path.lastIndexOf(' -> ')
      if (idx >= 0) path = path.slice(idx + 4)
    }
    out.push({ status, path })
  }
  return out
}

export function parsePsRows(stdout: string): ProcessRow[] {
  const out: ProcessRow[] = []
  for (const line of stdout.split('\n')) {
    const m = line.trim().match(/^(\d+)\s+(\d+)\s+([\d.]+)\s+([\d.]+)\s+(.+)$/)
    if (!m) continue
    out.push({
      pid: Number(m[1]), ppid: Number(m[2]),
      cpuPct: Number(m[3]) || 0, memPct: Number(m[4]) || 0,
      command: m[5].slice(0, 300),
    })
  }
  return out
}

export function parseLsofNetwork(stdout: string, pid: number): EndpointRow[] {
  const out: EndpointRow[] = []
  for (const line of stdout.split('\n')) {
    const tokens = line.trim().split(/\s+/)
    const idx = tokens.findIndex(t => t === 'TCP' || t === 'UDP')
    if (idx < 0) continue
    const proto = tokens[idx]
    const addr = tokens[idx + 1] ?? ''
    const [local, remote] = addr.split('->')
    const state = line.match(/\(([^)]+)\)/)?.[1] ?? ''
    out.push({ pid, proto, local: local ?? '', remote: remote ?? '', state })
  }
  return out
}

export function parseLsofFiles(stdout: string, pid: number): OpenFileRow[] {
  const out: OpenFileRow[] = []
  for (const line of stdout.split('\n')) {
    const tokens = line.trim().split(/\s+/)
    const fd = tokens.find(t => /^\d+[rwu]$/.test(t))
    if (!fd) continue
    const mode = fd.slice(-1)
    if (mode !== 'w' && mode !== 'u' && mode !== 'r') continue
    const path = tokens.find(t => t.startsWith('/'))
    if (!path) continue
    out.push({ pid, path, mode })
  }
  return out
}
