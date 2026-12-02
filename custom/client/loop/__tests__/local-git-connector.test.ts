// overlay/custom/client/loop/__tests__/local-git-connector.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { LocalGitConnector } from '../../../server/loop/connectors/local-git-connector'
import type { LoopInstance } from '../types'

const gitMock = vi.hoisted(() => ({ stdout: '', fail: true }))
vi.mock('child_process', () => ({ execFile: vi.fn() }))
vi.mock('util', async (orig) => ({
  ...await orig(),
  promisify: () => async () => {
    if (gitMock.fail) throw new Error('not a git repo')
    return { stdout: gitMock.stdout, stderr: '' }
  },
}))

function makeLoop(): LoopInstance {
  return { id: 'l', name: 'n', goal: 'g', stopCondition: 's', pattern: 'daily-triage', schedule: { mode: 'manual', timezone: 'UTC' }, stage: 'discovery', status: 'idle', autonomyLevel: 'L1', stateAdapter: 'local', createdAt: '', updatedAt: '', lastTickAt: null, nextTickAt: null, budget: { maxCostPerTick: 50, maxCostTotal: 200, killMode: 'throw', warningThreshold: 0.8 }, stats: { totalIterations: 0, tasksDiscovered: 0, tasksCompleted: 0, tasksBlocked: 0, totalCost: 0, currentIteration: 0 } }
}

describe('LocalGitConnector', () => {
  beforeEach(() => {
    gitMock.fail = true
    gitMock.stdout = ''
  })

  it('returns empty array when no unpushed commits (or no upstream)', async () => {
    const connector = new LocalGitConnector('/tmp')
    const result = await connector.discover(makeLoop())
    expect(result).toEqual([])
  })

  it('inherits loop verification intent into unpushed commit contracts', async () => {
    gitMock.fail = false
    gitMock.stdout = `${'a'.repeat(40)}\nAdd regression test`
    const connector = new LocalGitConnector('/tmp')
    const loop = makeLoop()
    loop.verificationIntent = {
      programmatic: [{ command: 'npm test', expectedExitCode: 0, timeout: 60_000 }],
      judge: null, human: { gate: 'always', approvers: ['alice'] },
    }
    const contracts = await connector.discover(loop)
    expect(contracts).toHaveLength(1)
    expect(contracts[0]?.verificationIntent).toEqual(loop.verificationIntent)
  })
})
