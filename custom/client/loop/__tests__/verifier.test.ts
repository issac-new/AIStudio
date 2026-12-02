// overlay/custom/client/loop/__tests__/verifier.test.ts
import { describe, it, expect, vi, afterEach } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Verifier } from '../../../server/loop/engine/verifier'
import { isJudgeFailed } from '../types'
import type { TaskContract, LoopInstance, VerificationRecord } from '../types'

function makeContract(overrides: Partial<TaskContract> = {}): TaskContract {
  return {
    id: 'task/test-001', loopId: 'l',
    source: { type: 'github-issue', ref: '#1', summary: 'test', rawPayload: {} },
    readPlan: { requiredReads: [] },
    writeBoundary: ['packages/**'],
    verificationIntent: { programmatic: [], judge: null, human: null },
    resultTemplate: { artifactType: 'patch', requiredFiles: [] },
    worktreeId: null, assignee: 'maker', status: 'in-progress', attempts: 0, maxAttempts: 3,
    ...overrides,
  }
}

function makeLoop(level: 'L1' | 'L2' | 'L3' = 'L1'): LoopInstance {
  return {
    id: 'l', name: 'n', goal: 'g', stopCondition: 's', pattern: 'daily-triage',
    schedule: { mode: 'manual', timezone: 'UTC' }, stage: 'validation', status: 'running',
    autonomyLevel: level, stateAdapter: 'local', createdAt: '', updatedAt: '',
    lastTickAt: null, nextTickAt: null,
    budget: { maxCostPerTick: 50, maxCostTotal: 200, killMode: 'throw', warningThreshold: 0.8 },
    stats: { totalIterations: 0, tasksDiscovered: 0, tasksCompleted: 0, tasksBlocked: 0, totalCost: 0, currentIteration: 0 },
  }
}

describe('Verifier', () => {
  it('rejects an empty verification contract without calling for human approval', async () => {
    const requestApproval = vi.fn()
    const record = await new Verifier({ requestHumanApproval: requestApproval }).verify(makeContract(), makeLoop())
    expect(record.overall).toBe('failed')
    expect(record.blocker).toMatchObject({ code: 'verification_not_configured', action: 'escalate' })
    expect(requestApproval).not.toHaveBeenCalled()
  })

  it('honors a declared non-zero exit code', async () => {
    const command = 'node -e process.exit(7)'
    const contract = makeContract({ verificationIntent: {
      programmatic: [{ command, expectedExitCode: 7, timeout: 5000 }], judge: null, human: null,
    } })
    const record = await new Verifier().verify(contract, makeLoop('L3'))
    expect(record.results.programmatic[0]).toMatchObject({ exitCode: 7, passed: true })
    expect(record.overall).toBe('passed')
  })

  it('keeps judge pending out of normal passed', async () => {
    const contract = makeContract({ verificationIntent: {
      programmatic: [], judge: { model: 'judge-x', rubric: 'r', minScore: 50 }, human: null,
    } })
    const record = await new Verifier({ callJudge: async () => ({ status: 'pending', reason: 'degraded' }) })
      .verify(contract, makeLoop('L3'))
    expect(record.overall).toBe('pending')
    expect(record.blocker).toMatchObject({ code: 'judge_unavailable', action: 'escalate' })
  })

  it('does not treat human-only approval as self verification', async () => {
    const requestApproval = vi.fn().mockResolvedValue('approved')
    const contract = makeContract({ verificationIntent: {
      programmatic: [], judge: null, human: { gate: 'always', approvers: ['alice'] },
    } })
    const record = await new Verifier({ requestHumanApproval: requestApproval }).verify(contract, makeLoop('L1'))
    expect(record.overall).toBe('failed')
    expect(record.blocker?.code).toBe('verification_not_configured')
    expect(requestApproval).not.toHaveBeenCalled()
  })

  it('fails when programmatic check fails', async () => {
    const v = new Verifier()
    const contract = makeContract({
      verificationIntent: {
        programmatic: [{ command: 'false', expectedExitCode: 0, timeout: 5000 }],
        judge: null, human: null,
      },
      resultTemplate: { artifactType: 'report', requiredFiles: [] },
    })
    const record = await v.verify(contract, makeLoop())
    expect(record.overall).toBe('failed')
    expect(record.results.programmatic[0].passed).toBe(false)
  })

  it('short-circuits judge when programmatic fails', async () => {
    const callJudge = vi.fn().mockResolvedValue({ score: 90, reasoning: 'good' })
    const v = new Verifier({ callJudge })
    const contract = makeContract({
      verificationIntent: {
        programmatic: [{ command: 'false', expectedExitCode: 0, timeout: 5000 }],
        judge: { model: 'gpt-4', rubric: 'correctness', minScore: 80 },
        human: null,
      },
      resultTemplate: { artifactType: 'report', requiredFiles: [] },
    })
    const record = await v.verify(contract, makeLoop())
    expect(record.results.judge).toBeNull()
    expect(callJudge).not.toHaveBeenCalled()
  })

  it('L1 always needs human gate even on pass', async () => {
    const requestApproval = vi.fn().mockResolvedValue('approved' as const)
    const v = new Verifier({ requestHumanApproval: requestApproval })
    const contract = makeContract({
      verificationIntent: {
        programmatic: [{ command: 'node -e process.exit(0)', expectedExitCode: 0, timeout: 5000 }],
        judge: null,
        human: { gate: 'on-fail', approvers: ['alice'] },
      },
      resultTemplate: { artifactType: 'report', requiredFiles: [] },
    })
    const record = await v.verify(contract, makeLoop('L1'))
    expect(requestApproval).toHaveBeenCalled()
    expect(record.results.human).not.toBeNull()
    expect(record.results.human!.decision).toBe('approved')
  })

  it('L3 skips human gate on pass when gate=on-fail', async () => {
    const requestApproval = vi.fn()
    const v = new Verifier({ requestHumanApproval: requestApproval })
    const contract = makeContract({
      verificationIntent: {
        programmatic: [{ command: 'node -e process.exit(0)', expectedExitCode: 0, timeout: 5000 }],
        judge: null,
        human: { gate: 'on-fail', approvers: ['alice'] },
      },
      resultTemplate: { artifactType: 'report', requiredFiles: [] },
    })
    const record = await v.verify(contract, makeLoop('L3'))
    expect(requestApproval).not.toHaveBeenCalled()
    expect(record.results.human).toBeNull()
    expect(record.overall).toBe('passed')
  })

  it('gate=always requires human even in L3', async () => {
    const requestApproval = vi.fn().mockResolvedValue('approved' as const)
    const v = new Verifier({ requestHumanApproval: requestApproval })
    const contract = makeContract({
      verificationIntent: {
        programmatic: [{ command: 'node -e process.exit(0)', expectedExitCode: 0, timeout: 5000 }],
        judge: null,
        human: { gate: 'always', approvers: ['alice'] },
      },
      resultTemplate: { artifactType: 'report', requiredFiles: [] },
    })
    await v.verify(contract, makeLoop('L3'))
    expect(requestApproval).toHaveBeenCalled()
  })

  it('returns pending when human approval is pending', async () => {
    const requestApproval = vi.fn().mockResolvedValue('pending' as const)
    const v = new Verifier({ requestHumanApproval: requestApproval })
    const contract = makeContract({
      verificationIntent: {
        programmatic: [{ command: 'node -e process.exit(0)', expectedExitCode: 0, timeout: 5000 }],
        judge: null,
        human: { gate: 'always', approvers: ['alice'] },
      },
      resultTemplate: { artifactType: 'report', requiredFiles: [] },
    })
    const record = await v.verify(contract, makeLoop('L3'))
    expect(record.overall).toBe('pending')
  })

  it('reports a missing human approval gateway instead of silently passing', async () => {
    const contract = makeContract({ verificationIntent: {
      programmatic: [{ command: 'node -e process.exit(0)', expectedExitCode: 0, timeout: 5000 }],
      judge: null, human: { gate: 'always', approvers: ['alice'] },
    } })
    const record = await new Verifier().verify(contract, makeLoop('L3'))
    expect(record.overall).toBe('pending')
    expect(record.blocker).toMatchObject({ code: 'human_gateway_unavailable', action: 'escalate' })
  })

  // --- P2 台账③前置：judge pending 结构（为 P3 真实 LLM judge 预留） ---

  it('judge pending: records status/reason and blocks normal passed', async () => {
    const callJudge = vi.fn().mockResolvedValue({ status: 'pending' as const, reason: 'judge model unavailable' })
    const v = new Verifier({ callJudge })
    const contract = makeContract({
      verificationIntent: {
        programmatic: [],
        judge: { model: 'judge-x', rubric: 'correctness', minScore: 80 },
        human: null,
      },
      resultTemplate: { artifactType: 'report', requiredFiles: [] },
    })
    const record = await v.verify(contract, makeLoop('L3'))
    expect(callJudge).toHaveBeenCalledOnce()
    const judge = record.results.judge!
    expect(judge.status).toBe('pending')
    expect((judge as { reason?: string }).reason).toBe('judge model unavailable')
    expect(judge.passed).toBeUndefined()
    expect(record.overall).toBe('pending')
    expect(record.blocker).toMatchObject({ code: 'judge_unavailable', action: 'escalate' })
  })

  it('judge pending does not trigger on-fail human gate in L3 (same as no-judge)', async () => {
    const requestApproval = vi.fn()
    const v = new Verifier({
      callJudge: async () => ({ status: 'pending' as const, reason: 'degraded' }),
      requestHumanApproval: requestApproval,
    })
    const contract = makeContract({
      verificationIntent: {
        programmatic: [],
        judge: { model: 'judge-x', rubric: 'r', minScore: 50 },
        human: { gate: 'on-fail', approvers: ['alice'] },
      },
      resultTemplate: { artifactType: 'report', requiredFiles: [] },
    })
    const record = await v.verify(contract, makeLoop('L3'))
    expect(requestApproval).not.toHaveBeenCalled()
    expect(record.results.judge!.status).toBe('pending')
    expect(record.overall).toBe('pending')
    expect(record.blocker?.code).toBe('judge_unavailable')
  })

  it('judge scoring path writes both status and legacy passed flag', async () => {
    const v = new Verifier({ callJudge: async () => ({ score: 90, reasoning: 'solid' }) })
    const contract = makeContract({
      verificationIntent: {
        programmatic: [],
        judge: { model: 'judge-x', rubric: 'r', minScore: 80 },
        human: null,
      },
      resultTemplate: { artifactType: 'report', requiredFiles: [] },
    })
    const record = await v.verify(contract, makeLoop('L3'))
    expect(record.results.judge).toEqual({
      model: 'judge-x', score: 90, reasoning: 'solid', passed: true, status: 'passed',
    })
    expect(record.overall).toBe('passed')
  })

  it('judge below minScore writes status failed and fails overall', async () => {
    const v = new Verifier({ callJudge: async () => ({ score: 40, reasoning: 'weak' }) })
    const contract = makeContract({
      verificationIntent: {
        programmatic: [],
        judge: { model: 'judge-x', rubric: 'r', minScore: 80 },
        human: null,
      },
      resultTemplate: { artifactType: 'report', requiredFiles: [] },
    })
    const record: VerificationRecord = await v.verify(contract, makeLoop('L3'))
    expect(record.results.judge!.status).toBe('failed')
    expect(record.results.judge!.passed).toBe(false)
    expect(record.overall).toBe('failed')
  })
})

describe('isJudgeFailed (old-data compat: missing status reads as skipped)', () => {
  it('null/undefined judge never fails', () => {
    expect(isJudgeFailed(null)).toBe(false)
    expect(isJudgeFailed(undefined)).toBe(false)
  })

  it('new records: only status=failed fails; pending/skipped/passed do not', () => {
    expect(isJudgeFailed({ status: 'failed' })).toBe(true)
    expect(isJudgeFailed({ status: 'pending', reason: 'x' })).toBe(false)
    expect(isJudgeFailed({ status: 'skipped' })).toBe(false)
    expect(isJudgeFailed({ status: 'passed' })).toBe(false)
  })

  it('old records without status: fall back to the legacy passed boolean', () => {
    expect(isJudgeFailed({ passed: false })).toBe(true)
    expect(isJudgeFailed({ passed: true })).toBe(false)
  })
})

// ── 运行证据闭环（2026-12-02）：合同显式 enforce 才核验 ─────────────────────

describe('runtime evidence gate', () => {
  const bases: string[] = []
  const prevLoopDir = process.env.HERMES_LOOP_DIR

  function git(cwd: string, args: string[]): void {
    execFileSync('git', args, { cwd, stdio: 'pipe' })
  }

  /** 建一个带 main 基线、一次 web 变更、可选证据记录的 loop worktree。 */
  function setupWorktree(opts: { evidence: boolean }): string {
    const base = mkdtempSync(join(tmpdir(), 'loop-rtevidence-'))
    bases.push(base)
    process.env.HERMES_LOOP_DIR = base
    const wt = join(base, 'worktrees', 'wt1')
    mkdirSync(wt, { recursive: true })
    git(wt, ['init', '-b', 'main'])
    git(wt, ['config', 'user.email', 'test@example.com'])
    git(wt, ['config', 'user.name', 'test'])
    writeFileSync(join(wt, 'README.md'), 'base\n', 'utf-8')
    git(wt, ['add', '.'])
    git(wt, ['commit', '-m', 'base'])
    // 模拟真实 loop：main 停在基线，任务在独立分支上提交（merge-base main HEAD 才是变更基线）。
    git(wt, ['checkout', '-b', 'work'])
    writeFileSync(join(wt, 'index.html'), '<html><body>hello</body></html>\n', 'utf-8')
    git(wt, ['add', '.'])
    git(wt, ['commit', '-m', 'web change'])
    if (opts.evidence) {
      mkdirSync(join(wt, 'docs', 'evidence'), { recursive: true })
      writeFileSync(
        join(wt, 'docs', 'evidence', 'walkthrough.json'),
        JSON.stringify({ kind: 'browser-walkthrough', launchOk: true, checkedAt: new Date().toISOString() }),
        'utf-8',
      )
    }
    return wt
  }

  function evidenceIntent(enforce: boolean): TaskContract['verificationIntent'] {
    return {
      programmatic: [{ command: 'node -e "process.exit(0)"', expectedExitCode: 0, timeout: 5000 }],
      judge: null,
      human: null,
      runtimeEvidence: { enforce },
    }
  }

  afterEach(() => {
    for (const base of bases.splice(0)) rmSync(base, { recursive: true, force: true })
    if (prevLoopDir === undefined) delete process.env.HERMES_LOOP_DIR
    else process.env.HERMES_LOOP_DIR = prevLoopDir
  })

  it('启用+证据在档：runtimeEvidence ok，整体通过', async () => {
    setupWorktree({ evidence: true })
    const contract = makeContract({ worktreeId: 'wt1', verificationIntent: evidenceIntent(true) })
    const record = await new Verifier().verify(contract, makeLoop('L1'))
    expect(record.results.runtimeEvidence?.ok).toBe(true)
    expect(record.results.runtimeEvidence?.types).toContain('web-frontend')
    expect(record.results.runtimeEvidence?.presentKinds).toContain('browser-walkthrough')
    expect(record.overall).toBe('passed')
  })

  it('启用+缺证据：failed + runtime_evidence_missing + repair', async () => {
    setupWorktree({ evidence: false })
    const contract = makeContract({ worktreeId: 'wt1', verificationIntent: evidenceIntent(true) })
    const record = await new Verifier().verify(contract, makeLoop('L1'))
    expect(record.overall).toBe('failed')
    expect(record.blocker?.code).toBe('runtime_evidence_missing')
    expect(record.blocker?.action).toBe('repair')
    expect(record.results.runtimeEvidence?.missingKinds).toContain('browser-walkthrough')
  })

  it('未声明 enforce：不检查，存量行为不变', async () => {
    setupWorktree({ evidence: false })
    const intent = evidenceIntent(false)
    const contract = makeContract({ worktreeId: 'wt1', verificationIntent: intent })
    const record = await new Verifier().verify(contract, makeLoop('L1'))
    expect(record.results.runtimeEvidence).toBeNull()
    expect(record.overall).toBe('passed')
  })

  it('启用但无 worktree：runtime_evidence_unavailable + escalate', async () => {
    const contract = makeContract({ worktreeId: null, verificationIntent: evidenceIntent(true) })
    const record = await new Verifier().verify(contract, makeLoop('L1'))
    expect(record.overall).toBe('failed')
    expect(record.blocker?.code).toBe('runtime_evidence_unavailable')
    expect(record.blocker?.action).toBe('escalate')
  })
})
