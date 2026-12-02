// @vitest-environment node
// 进程资源采集守门：ps 行解析、profile 提取、按 profile 合计、ps 失败不抛。
import { describe, it, expect, vi } from 'vitest'
import { aggregateByProfile, collectProcessResources, parsePsResourceLines } from '../process-resources'

describe('parsePsResourceLines', () => {
  it('解析 pid/ppid/cpu/mem/rss/command，提取 profile', () => {
    const out = parsePsResourceLines([
      '  101   1  1.5  2.0  40960 /usr/bin/python3 -m hermes -p writer gateway run',
      '  102 101  0.5  1.0  20480 hermes chat --profile writer',
      '  103   1 12.0  3.0 102400 node /lab/AIStudio/vendor/hermes-studio/server.js',
      'bad line',
    ].join('\n'))
    expect(out).toHaveLength(3)
    expect(out[0]).toMatchObject({ pid: 101, ppid: 1, cpuPct: 1.5, memPct: 2, rssKb: 40960, profile: 'writer' })
    expect(out[1]).toMatchObject({ pid: 102, profile: 'writer' })
    expect(out[2]).toMatchObject({ pid: 103, profile: null })
  })
})

describe('aggregateByProfile', () => {
  it('按 profile 合计；无 profile 的进程不计入', () => {
    const map = aggregateByProfile([
      { pid: 1, ppid: 0, cpuPct: 1, memPct: 2, rssKb: 100, command: 'hermes -p a', profile: 'a' },
      { pid: 2, ppid: 1, cpuPct: 3, memPct: 4, rssKb: 200, command: 'hermes -p a', profile: 'a' },
      { pid: 3, ppid: 0, cpuPct: 9, memPct: 9, rssKb: 900, command: 'node x', profile: null },
    ])
    expect(map.get('a')).toEqual({ cpuPct: 4, memPct: 6, rssKb: 300 })
    expect(map.has('')).toBe(false)
  })
})

describe('collectProcessResources', () => {
  it('ps 失败 → ok:false，不抛', async () => {
    const face = await collectProcessResources({ execImpl: vi.fn(async () => { throw new Error('ps missing') }) })
    expect(face.ok).toBe(false)
    expect(face.procs).toEqual([])
    expect(face.error).toContain('ps missing')
  })

  it('ps 成功 → ok:true + procs', async () => {
    const face = await collectProcessResources({
      execImpl: vi.fn(async () => ({ stdout: '  101   1  1.5  2.0  40960 hermes -p a chat\n' })),
    })
    expect(face.ok).toBe(true)
    expect(face.procs).toHaveLength(1)
    expect(face.procs[0].profile).toBe('a')
  })
})
