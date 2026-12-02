// @vitest-environment node
// 效果采集守门：git/ps/lsof 注入、进程树、线索、源全失败降级。
import { describe, it, expect, vi } from 'vitest'
import { collectSessionEffects } from '../collect'

function makeExec() {
  return vi.fn(async (cmd: string, args: string[]) => {
    const line = `${cmd} ${args.join(' ')}`
    if (cmd === 'git' && line.includes('rev-parse')) return { stdout: 'main\n' }
    if (cmd === 'git' && line.includes('status')) return { stdout: ' M src/a.ts\n' }
    if (cmd === 'git' && line.includes('diff')) return { stdout: ' 1 file changed, 1 insertion(+)\n' }
    if (cmd === 'ps') {
      return {
        stdout: [
          '  1 0 0.1 0.2 node /lab/ws/server.js',
          '  2 1 0.3 0.4 curl https://x',
          '  3 0 0.1 0.1 node /other',
        ].join('\n'),
      }
    }
    if (cmd === 'lsof' && args.includes('-i')) {
      if (args.includes('2')) return { stdout: '' }
      return { stdout: 'node 1 u 20u IPv4 0x1 0t0 TCP 127.0.0.1:3000->1.2.3.4:443 (ESTABLISHED)\n' }
    }
    if (cmd === 'lsof') {
      if (args.includes('2')) return { stdout: '' }
      return { stdout: 'node 1 u 20w REG 1,2 0 1 /lab/other/x.txt\nnode 1 u 21r REG 1,2 0 2 /etc/passwd\n' }
    }
    return { stdout: '' }
  })
}

describe('collectSessionEffects', () => {
  it('git 改动、匹配进程树、端点、打开文件与四类线索', async () => {
    const r = await collectSessionEffects(
      { sessionId: 's1', workspace: '/lab/ws', profile: 'writer' },
      { exec: makeExec() as never },
    )
    expect(r.available).toBe(true)
    expect(r.workspace).toBe('/lab/ws')
    expect(r.git.branch).toBe('main')
    expect(r.git.changes).toEqual([{ status: 'M', path: 'src/a.ts' }])
    expect(r.processes.map(p => p.pid)).toEqual([1, 2])
    expect(r.endpoints).toHaveLength(1)
    expect(r.openFiles.some(f => f.path === '/lab/other/x.txt')).toBe(true)
    const kinds = r.clues.map(c => c.kind)
    expect(kinds).toContain('outside-write')
    expect(kinds).toContain('sensitive-path')
    expect(kinds).toContain('network-child')
    expect(r.sources.find(s => s.id === 'git')?.available).toBe(true)
  })

  it('git/ps 全失败 → available:false、源 false、不抛', async () => {
    const exec = vi.fn(async () => { throw new Error('missing') })
    const r = await collectSessionEffects(
      { sessionId: 's1', workspace: '/lab/ws' },
      { exec: exec as never },
    )
    expect(r.available).toBe(false)
    expect(r.sources.find(s => s.id === 'git')?.available).toBe(false)
    expect(r.sources.find(s => s.id === 'process')?.available).toBe(false)
    expect(r.sources.find(s => s.id === 'network')?.available).toBe(false)
    expect(r.sources.find(s => s.id === 'files')?.available).toBe(false)
    expect(r.git.changes).toEqual([])
  })

  it('ps 有匹配但 lsof 全失败 → network/files 源 false', async () => {
    const exec = vi.fn(async (cmd: string) => {
      if (cmd === 'git') return { stdout: '' }
      if (cmd === 'ps') return { stdout: '  1 0 0.1 0.2 node /lab/ws/x\n' }
      throw new Error('lsof missing')
    })
    const r = await collectSessionEffects(
      { sessionId: 's1', workspace: '/lab/ws' },
      { exec: exec as never },
    )
    expect(r.sources.find(s => s.id === 'network')?.available).toBe(false)
    expect(r.sources.find(s => s.id === 'files')?.available).toBe(false)
  })

  it('workspace 为空 → 全源 false、notes 提示，不猜', async () => {
    const r = await collectSessionEffects({ sessionId: 's1', workspace: '' }, { exec: makeExec() as never })
    expect(r.available).toBe(false)
    expect(r.workspace).toBeNull()
    expect(r.sources.every(s => !s.available)).toBe(true)
    expect(r.notes.join('')).toContain('未绑定工作区')
  })
})
