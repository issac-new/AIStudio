import { describe, expect, it } from 'vitest'
import {
  cloneVerificationIntent, hasDeclaredSelfCheck, hasExecutedSelfCheck,
  makeVerificationBlocker, newLoopVerificationError, verificationIntentFromGateCommands,
} from '../../../server/loop/engine/verification-policy'
import type { VerificationRecord } from '../types'

describe('verification policy', () => {
  it('maps configuration and availability failures to escalation', () => {
    expect(makeVerificationBlocker('verification_not_configured', 'empty').action).toBe('escalate')
    expect(makeVerificationBlocker('judge_unavailable', 'offline').action).toBe('escalate')
    expect(makeVerificationBlocker('human_approval_required', 'wait').action).toBe('wait')
  })

  it('requires a programmatic check or judge for a new loop', () => {
    expect(newLoopVerificationError(undefined)).toContain('verificationIntent')
    expect(newLoopVerificationError({ programmatic: [], judge: null, human: null })).toContain('自检')
    expect(newLoopVerificationError({
      programmatic: [{ command: 'npm test', expectedExitCode: 0, timeout: 60_000 }],
      judge: null, human: null,
    })).toBeNull()
  })

  it('derives safe defaults from template commands without sharing arrays', () => {
    const intent = verificationIntentFromGateCommands(['npm test', 'npm run build'])
    expect(intent.programmatic).toHaveLength(2)
    expect(intent.human).toEqual({ gate: 'on-fail', approvers: ['assignee'] })
    const cloned = cloneVerificationIntent(intent)
    cloned.programmatic[0]!.command = 'changed'
    expect(intent.programmatic[0]!.command).toBe('npm test')
  })

  it('distinguishes declared and executed evidence', () => {
    const record = {
      contractId: 'task/a', results: { programmatic: [], judge: null, human: null },
      overall: 'pending', finalResponseGuard: false,
    } as VerificationRecord
    expect(hasDeclaredSelfCheck({ programmatic: [], judge: null, human: null }, [])).toBe(false)
    expect(hasExecutedSelfCheck(record, [])).toBe(false)
    record.results.judge = { model: 'judge', status: 'pending', reason: 'offline' }
    expect(hasExecutedSelfCheck(record, [])).toBe(false)
  })
})
