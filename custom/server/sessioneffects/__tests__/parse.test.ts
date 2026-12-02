// @vitest-environment node
// 效果解析守门：git status、ps 行、lsof 网络/文件。
import { describe, it, expect } from 'vitest'
import { parseGitStatus, parsePsRows, parseLsofNetwork, parseLsofFiles } from '../parse'

describe('parseGitStatus', () => {
  it('XY 状态与路径；重命名取新路径', () => {
    expect(parseGitStatus(' M src/a.ts\n?? docs/b.md\nR  old -> new\n')).toEqual([
      { status: 'M', path: 'src/a.ts' },
      { status: '??', path: 'docs/b.md' },
      { status: 'R', path: 'new' },
    ])
  })
})

describe('parsePsRows', () => {
  it('pid/ppid/cpu/mem/command', () => {
    expect(parsePsRows('  101   1  1.5  2.0 node server.js\n')).toEqual([
      { pid: 101, ppid: 1, cpuPct: 1.5, memPct: 2, command: 'node server.js' },
    ])
  })
})

describe('parseLsofNetwork', () => {
  it('解析 TCP 行与连接端点', () => {
    const out = parseLsofNetwork('node 101 user 20u IPv4 0x1 0t0 TCP 127.0.0.1:3000->127.0.0.1:5432 (ESTABLISHED)\n', 101)
    expect(out[0]).toMatchObject({ pid: 101, proto: 'TCP', local: '127.0.0.1:3000', remote: '127.0.0.1:5432', state: 'ESTABLISHED' })
  })
})

describe('parseLsofFiles', () => {
  it('留绝对路径与 r/w/u 模式（写线索只取 w/u）', () => {
    const out = parseLsofFiles('node 101 user 20w REG 1,2 0 123 /tmp/a.log\nnode 101 user 21r REG 1,2 0 124 /tmp/b.log\n', 101)
    expect(out).toEqual([
      { pid: 101, path: '/tmp/a.log', mode: 'w' },
      { pid: 101, path: '/tmp/b.log', mode: 'r' },
    ])
  })
})
