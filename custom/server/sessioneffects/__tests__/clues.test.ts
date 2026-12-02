// @vitest-environment node
// 线索守门：工作区外写入、临时面、提权、敏感路径、网络子进程。
import { describe, it, expect } from 'vitest'
import { deriveClues } from '../clues'

const workspace = '/lab/ws'
const proc = (pid: number, command: string, ppid = 1) => ({ pid, ppid, cpuPct: 0, memPct: 0, command })

describe('deriveClues', () => {
  it('工作区外写入 high；临时面不升线索', () => {
    const clues = deriveClues({
      workspace,
      processes: [proc(1, 'node /lab/ws/server.js')],
      openFiles: [
        { pid: 1, path: '/lab/ws/src/a.ts', mode: 'w' },
        { pid: 1, path: '/lab/other/secret.txt', mode: 'w' },
        { pid: 1, path: '/tmp/x.log', mode: 'w' },
      ],
    })
    const outside = clues.filter(c => c.kind === 'outside-write')
    expect(outside).toHaveLength(1)
    expect(outside[0].evidence).toContain('/lab/other/secret.txt')
    expect(clues.some(c => c.evidence.includes('/tmp/x.log'))).toBe(false)
  })

  it('sudo 与敏感路径 high；网络子进程 medium', () => {
    const clues = deriveClues({
      workspace,
      processes: [proc(1, 'sudo node /lab/ws/x.js'), proc(2, 'curl https://x', 1)],
      openFiles: [{ pid: 1, path: '/etc/passwd', mode: 'r' }],
    })
    expect(clues.map(c => c.kind).sort()).toEqual(['network-child', 'sensitive-path', 'sudo'])
    expect(clues.find(c => c.kind === 'sudo')?.severity).toBe('high')
    expect(clues.find(c => c.kind === 'network-child')?.severity).toBe('medium')
  })

  it('无 workspace 时不判工作区外写入', () => {
    const clues = deriveClues({
      workspace: '',
      processes: [],
      openFiles: [{ pid: 1, path: '/lab/other/a.txt', mode: 'w' }],
    })
    expect(clues.filter(c => c.kind === 'outside-write')).toHaveLength(0)
  })
})
