// overlay/custom/server/simcenter/__tests__/stop-audit.test.ts
// 停止终态核对守门（A1-7）：快照解析、归属圈定、残留差异、采集失败不当干净。
import { describe, it, expect } from 'vitest'
import {
  parseProcessTable,
  collectDescendants,
  markRunProcesses,
  diffResidual,
  auditAfterStop,
} from '../stop-audit'

const psLine = (pid: number, ppid: number, command: string) => `${pid} ${ppid} ${command}\n`

describe('parseProcessTable', () => {
  it('解析 pid/ppid/command，畸形行跳过', () => {
    const rows = parseProcessTable([
      psLine(100, 1, '/bin/bash simharness/aipay-scenario.sh'),
      'not a ps line\n',
      psLine(101, 100, 'sleep 30'),
      '',
    ].join(''))
    expect(rows).toEqual([
      { pid: 100, ppid: 1, command: '/bin/bash simharness/aipay-scenario.sh' },
      { pid: 101, ppid: 100, command: 'sleep 30' },
    ])
  })
})

describe('collectDescendants / markRunProcesses', () => {
  const rows = parseProcessTable([
    psLine(100, 1, 'bash /tmp/sim-aipay/simharness/aipay-scenario.sh'),
    psLine(101, 100, 'sleep 30'),
    psLine(102, 101, 'node worker.js'),
    psLine(200, 1, 'node /tmp/sim-aipay/tool.js'),
    psLine(300, 1, 'node unrelated.js'),
  ].join(''))

  it('按 ppid 递归收全部后代，不含根自身', () => {
    expect(collectDescendants(100, rows).map((r) => r.pid)).toEqual([101, 102])
  })

  it('归属集=后代∪命令含 SIM_ROOT 标记，排除根与无关进程', () => {
    const marked = markRunProcesses(rows, { rootPid: 100, simRoot: '/tmp/sim-aipay', runId: 'run-test-1' })
    expect(marked.map((r) => r.pid)).toEqual([101, 102, 200])
  })

  it('过短 runId 不做子串匹配，避免误伤无关进程', () => {
    const marked = markRunProcesses(rows, { rootPid: 100, simRoot: '', runId: 't1' })
    // 根 100 排除后只剩后代 101/102；t1 不参与命令匹配
    expect(marked.map((r) => r.pid)).toEqual([101, 102])
  })
})

describe('diffResidual（坏样本）', () => {
  it('停止前圈定、停止后仍存活的进程被识别为残留', () => {
    const before = parseProcessTable([
      psLine(101, 100, 'sleep 30'),
      psLine(102, 101, 'node worker.js'),
    ].join(''))
    const after = parseProcessTable([
      psLine(102, 1, 'node worker.js'), // 101 已退出，102 被重新挂到 1 仍存活
    ].join(''))
    const residual = diffResidual(before, after)
    expect(residual).toEqual([{ pid: 102, ppid: 1, command: 'node worker.js' }])
  })

  it('全部退出时残留为空', () => {
    const before = parseProcessTable(psLine(101, 100, 'sleep 30'))
    expect(diffResidual(before, parseProcessTable(''))).toEqual([])
  })
})

describe('auditAfterStop', () => {
  const before = {
    available: true,
    rows: parseProcessTable([
      psLine(100, 1, 'bash simharness/aipay-scenario.sh'),
      psLine(101, 100, 'sleep 30'),
    ].join('')),
  }
  const marked = markRunProcesses(before.rows, { rootPid: 100, simRoot: '/tmp/sim-aipay', runId: 'run-test-1' })

  const execReturning = (stdout: string) => ((_cmd: string, _args: string[], _opts: unknown, cb: (err: Error | null, out: string) => void) => {
    cb(null, stdout)
    return {} as never
  }) as unknown as typeof import('node:child_process').execFile

  it('根进程已退出且无残留 → clean', async () => {
    const audit = await auditAfterStop(
      { before, marked, childExited: true },
      execReturning(psLine(1, 0, '/sbin/launchd')),
    )
    expect(audit.available).toBe(true)
    expect(audit.clean).toBe(true)
    expect(audit.residual).toEqual([])
    expect(audit.reasons).toEqual([])
  })

  it('残留子进程 → 不 clean，理由给出数量', async () => {
    const audit = await auditAfterStop(
      { before, marked, childExited: true },
      execReturning(psLine(101, 1, 'sleep 30')),
    )
    expect(audit.clean).toBe(false)
    expect(audit.residual.map((r) => r.pid)).toEqual([101])
    expect(audit.reasons.join('')).toContain('残留子进程 1 个')
  })

  it('根进程未退出 → 不 clean', async () => {
    const audit = await auditAfterStop(
      { before, marked, childExited: false },
      execReturning(''),
    )
    expect(audit.clean).toBe(false)
    expect(audit.reasons.join('')).toContain('根进程未退出')
  })

  it('采集失败 → available:false，不把查不到写成干净', async () => {
    const execFail = ((_cmd: string, _args: string[], _opts: unknown, cb: (err: Error | null, out: string) => void) => {
      cb(new Error('ps not found'), '')
      return {} as never
    }) as unknown as typeof import('node:child_process').execFile
    const audit = await auditAfterStop(
      { before, marked, childExited: true },
      execFail,
    )
    expect(audit.available).toBe(false)
    expect(audit.clean).toBe(false)
    expect(audit.note).toContain('不把查不到写成干净')
  })
})
