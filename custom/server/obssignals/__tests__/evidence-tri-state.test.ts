// P174 证据三态判据守门（2026-12-11 复盘批收口，吸收总账 P174）。
// 三态分列：not_collected（未采集）≠ measured_zero（实测零）≠ collected；reason_code 只收
// 机器码白名单闭集；变异探针：把判据改成「缺席也算实测零」或把 reasonCode 放宽成自由 string
// 后，本文件必红（status+reason 双断言范式，先例 eval-evidence-binding.test.ts:65-69）。
import { describe, it, expect, afterEach, vi } from 'vitest'
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { collectContextReads, isContextReadsReason, CONTEXT_READS_REASONS } from '../context-reads'
import { buildObsSignals, isObsSignalsReason, OBS_SIGNALS_REASONS } from '../signals'
import { collectTraceRows } from '../collect'
import { EVAL_EXECUTION_REASONS } from '../../eval/types'
import { executionForSample } from '../../eval/execution-evidence'

let dirs: string[] = []
const tmp = (): string => {
  const d = mkdtempSync(join(tmpdir(), 'tri-state-'))
  dirs.push(d)
  return d
}
afterEach(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
  dirs = []
  vi.restoreAllMocks()
})

describe('contextReads 三态分列（P174）', () => {
  it('账本缺席 → not_collected / ledger_missing（不是实测零）', () => {
    const r = collectContextReads(7, { file: join(tmp(), 'absent.jsonl') })
    expect(r.available).toBe(false)
    expect(r.evidenceStatus).toBe('not_collected')
    expect(r.reasonCode).toBe('ledger_missing')
    expect(r.total).toBe(0)
  })

  it('账本不可读 → not_collected / ledger_unreadable', () => {
    const d = tmp()
    const f = join(d, 'dir.jsonl')
    mkdirSync(f) // 目录占用同路径路径名，readFileSync 必失败
    const r = collectContextReads(7, { file: f })
    expect(r.evidenceStatus).toBe('not_collected')
    expect(r.reasonCode).toBe('ledger_unreadable')
  })

  it('可读但窗口零事件 → measured_zero / empty_window（不是未采集）', () => {
    const d = tmp()
    const f = join(d, 'reads.jsonl')
    writeFileSync(f, '')
    const r = collectContextReads(7, { file: f, now: Date.parse('2026-12-11T00:00:00Z') })
    expect(r.available).toBe(false)
    expect(r.evidenceStatus).toBe('measured_zero')
    expect(r.reasonCode).toBe('empty_window')
  })

  it('全坏行（数据在但不可用）→ not_collected / all_rows_bad', () => {
    const d = tmp()
    const f = join(d, 'reads.jsonl')
    writeFileSync(f, 'not-json\n{"no-ts":1}\n')
    const r = collectContextReads(7, { file: f, now: Date.parse('2026-12-11T00:00:00Z') })
    expect(r.evidenceStatus).toBe('not_collected')
    expect(r.reasonCode).toBe('all_rows_bad')
  })

  it('有有效事件 → collected / ok', () => {
    const d = tmp()
    const f = join(d, 'reads.jsonl')
    writeFileSync(f, `${JSON.stringify({ ts: '2026-12-10T00:00:00Z', path: 'AGENTS.md' })}\n`)
    const r = collectContextReads(7, { file: f, now: Date.parse('2026-12-11T00:00:00Z') })
    expect(r.available).toBe(true)
    expect(r.evidenceStatus).toBe('collected')
    expect(r.reasonCode).toBe('ok')
    expect(r.total).toBe(1)
  })

  it('reason_code 白名单闭集：合法机器码认、自由文本拒（变异探针）', () => {
    for (const code of CONTEXT_READS_REASONS) expect(isContextReadsReason(code)).toBe(true)
    for (const bad of ['missing', 'unknown', 'ledger gone', '', null, 42]) {
      expect(isContextReadsReason(bad)).toBe(false)
    }
  })
})

describe('obs-signals 三态分列（P174）', () => {
  const span = { type: 'chunk', kind: 'llm_span', phase: 'post', model: 'm', started_at: 1, ended_at: 2 } as const

  it('有行 → collected / ok（纯函数默认判据）', () => {
    const r = buildObsSignals([span], { days: 7 })
    expect(r.evidenceStatus).toBe('collected')
    expect(r.reasonCode).toBe('ok')
  })

  it('零行（纯函数直调）→ measured_zero / empty_window', () => {
    const r = buildObsSignals([], { days: 7 })
    expect(r.evidenceStatus).toBe('measured_zero')
    expect(r.reasonCode).toBe('empty_window')
  })

  it('采集层目录缺席 → not_collected / traces_dir_missing（覆盖默认判据）', () => {
    const d = tmp()
    const res = collectTraceRows(7, { dir: join(d, 'no-such-dir') })
    expect(res.evidenceStatus).toBe('not_collected')
    expect(res.reasonCode).toBe('traces_dir_missing')
    const r = buildObsSignals(res.rows, { days: 7, evidence: { status: res.evidenceStatus, reasonCode: res.reasonCode } })
    // 变异探针：三态判据塌缩成一种形状（全给 measured_zero）时这里必红。
    expect(r.evidenceStatus).toBe('not_collected')
    expect(r.reasonCode).toBe('traces_dir_missing')
  })

  it('采集层空目录 → measured_zero / empty_window', () => {
    const d = tmp()
    const res = collectTraceRows(7, { dir: d })
    expect(res.evidenceStatus).toBe('measured_zero')
    expect(res.reasonCode).toBe('empty_window')
  })

  it('reason_code 白名单闭集：合法机器码认、自由文本拒（变异探针）', () => {
    for (const code of OBS_SIGNALS_REASONS) expect(isObsSignalsReason(code)).toBe(true)
    for (const bad of ['dir_missing', 'absent', '', null]) expect(isObsSignalsReason(bad)).toBe(false)
  })
})

describe('eval 执行证据 reason 白名单（P174 类型收紧）', () => {
  it('闭集五码与 execution-evidence 产出一致', () => {
    expect(EVAL_EXECUTION_REASONS).toEqual(['trace_missing', 'no_llm_span', 'manifest_missing', 'mixed_models', 'manifest_trace_conflict'])
  })

  it('trace 缺席 → unverified / trace_missing（status+reason 双断言）', () => {
    const ev = executionForSample({ sessionId: 'no-such-session' }, { tracesDir: join(tmp(), 'no-traces') })
    expect(ev?.status).toBe('unverified')
    expect(ev?.reason).toBe('trace_missing')
  })
})
