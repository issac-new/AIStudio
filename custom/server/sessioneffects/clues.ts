// custom/server/sessioneffects/clues.ts
// 四类风险线索：工作区外写入、提权命令、敏感路径、网络子进程。
// 只给证据，不读文件内容、不阻断。
import type { EffectClue, OpenFileRow, ProcessRow } from './types'

const TEMP_PREFIXES = ['/tmp/', '/var/folders/', '/private/tmp/', '/dev/']
const SENSITIVE_PREFIXES = ['/etc/', '/.ssh/', '/root/']
const NETWORK_TOOLS = /\b(curl|wget|nc|ncat|ssh|scp|rsync)\b/

function underWorkspace(path: string, workspace: string): boolean {
  if (!workspace) return true
  const base = workspace.endsWith('/') ? workspace : `${workspace}/`
  return path === workspace || path.startsWith(base)
}

function isTemp(path: string): boolean {
  return TEMP_PREFIXES.some(p => path.startsWith(p))
}

export function deriveClues(input: {
  workspace: string
  processes: ProcessRow[]
  openFiles: OpenFileRow[]
}): EffectClue[] {
  const clues: EffectClue[] = []
  const workspace = input.workspace.trim()

  for (const f of input.openFiles) {
    if (!f.path.startsWith('/')) continue
    if (workspace && (f.mode === 'w' || f.mode === 'u') && !underWorkspace(f.path, workspace) && !isTemp(f.path)) {
      clues.push({
        kind: 'outside-write',
        severity: 'high',
        summary: `工作区外写入：${f.path}`,
        evidence: `${f.path} (pid ${f.pid}, mode ${f.mode})`.slice(0, 200),
      })
    }
    if (SENSITIVE_PREFIXES.some(p => f.path.includes(p))) {
      clues.push({
        kind: 'sensitive-path',
        severity: 'high',
        summary: `敏感路径访问：${f.path}`,
        evidence: `${f.path} (pid ${f.pid})`.slice(0, 200),
      })
    }
  }

  for (const p of input.processes) {
    if (/(^|\s)(sudo|su)\s/.test(p.command)) {
      clues.push({
        kind: 'sudo',
        severity: 'high',
        summary: `提权命令：${p.command.slice(0, 80)}`,
        evidence: `pid ${p.pid}: ${p.command.slice(0, 200)}`,
      })
    }
    if (NETWORK_TOOLS.test(p.command) && !(workspace && p.command.includes(workspace))) {
      clues.push({
        kind: 'network-child',
        severity: 'medium',
        summary: `网络子进程：${p.command.slice(0, 80)}`,
        evidence: `pid ${p.pid}: ${p.command.slice(0, 200)}`,
      })
    }
  }

  const seen = new Set<string>()
  return clues
    .filter(c => {
      const key = `${c.kind}:${c.evidence}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .slice(0, 30)
}
