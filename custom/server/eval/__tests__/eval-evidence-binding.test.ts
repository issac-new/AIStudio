// 可信离线评测证据绑定（规格 2026-12-07-outcome-eval-evidence-binding）。
// 判定端 mock 纪律同 eval-v2.test.ts（不依赖真端点存活）。
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Attempt, EvalRun, EvalExecutionEvidence } from '../types'

describe('类型扩展存在性', () => {
  it('EvalRun/Attempt 携带 outcomeRef/costBasis/execution 类型', () => {
    const exec: EvalExecutionEvidence = {
      status: 'verified', sources: ['trace', 'runmanifest'], model: 'glm-5.3', provider: 'custom', runIds: ['r1'],
    }
    const attempt: Attempt = { taskId: 't1', sampleIdx: 1, verdicts: [], execution: exec }
    const run = {
      outcomeRef: { outcomeId: 'oc-1', contractVersion: 2 },
      costBasis: { currency: 'CNY', pricingFingerprint: 'sha256:x' },
    } as Partial<EvalRun>
    expect(attempt.execution?.status).toBe('verified')
    expect(run.outcomeRef?.contractVersion).toBe(2)
    expect(run.costBasis?.currency).toBe('CNY')
  })
})
