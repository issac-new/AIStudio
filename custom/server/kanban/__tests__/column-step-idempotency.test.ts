// L064 A1 步骤级派发幂等回归：
// 证明同列同 provider 的 qa 与 approve 互不吞、同一步骤窗口内重放仍去重、窗口外放行、
// 旧无 stepId 台账行不吞明确步骤，以及 taskId 含分隔符 "::" 时 inflight 键不碰撞。
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as ledgerMod from '../../governance/dispatch-ledger'
import * as dispatchMod from '../column-dispatch'
import { resetColumnAutomationsCacheForTests } from '../column-automation'

const WINDOW_MS = 30 * 60 * 1000

const REVIEW_COLUMNS_YAML = [
  'columns:',
  '  review:',
  '    timing: entry',
  '    autoAdvanceOnSuccess: false',
  '    steps:',
  '      - id: qa',
  '        role: qa',
  '        specialist: review-guard',
  '        provider: zcode',
  '      - id: approve',
  '        role: code-reviewer',
  '        specialist: review-guard',
  '        provider: zcode',
  "  'c':",
  '    timing: entry',
  '    steps:',
  '      - id: s1',
  '        role: general-engineer',
  '        provider: zcode',
  "  'b::c':",
  '    timing: entry',
  '    steps:',
  '      - id: s1',
  '        role: general-engineer',
  '        provider: zcode',
  '',
].join('\n')

const ENV_KEYS = [
  'HERMES_HOME', 'HERMES_KANBAN_HOME', 'HERMES_WEB_UI_HOME', 'HERMES_EVIDENCE_DIR',
  'HERMES_COLUMNS_FILE', 'GOVERNANCE_DISPATCH_LEDGER', 'OUTCOME_WORKBENCH',
  'EXPERIENCE_INJECT', 'FLYWHEEL_FEWSHOT_INJECT', 'EXP_DUAL_INJECT',
  'GOVERNANCE_SLO_BUDGET', 'HERMES_DISPATCH_READINESS_ENFORCE',
] as const

function makeLedgerEntry(overrides: Record<string, unknown> = {}): ledgerMod.DispatchLedgerEntry {
  return {
    ts: 0, kind: 'column', target: 'zcode', reason: 'queued',
    taskId: 'T-1', column: 'review', ...overrides,
  } as ledgerMod.DispatchLedgerEntry
}

describe('shouldDedupColumnStep / hasRecentDispatch 步骤级去重契约', () => {
  const now = 1_800_000_000_000

  it('同列同 provider 下 qa 已派发不吞 approve；同一步骤 qa 窗口内重放仍判重', () => {
    const fn = ledgerMod.shouldDedupColumnStep
    expect(typeof fn).toBe('function')
    const entries = [makeLedgerEntry({ ts: now - 60_000, stepId: 'qa' })]
    expect(fn!(entries, { taskId: 'T-1', kind: 'column', column: 'review', target: 'zcode', stepId: 'approve' }, WINDOW_MS, now)).toBe(false)
    expect(fn!(entries, { taskId: 'T-1', kind: 'column', column: 'review', target: 'zcode', stepId: 'qa' }, WINDOW_MS, now)).toBe(true)
  })

  it('窗口外（31 分钟后）不判重；不同 taskId 互不影响；乱序 entries 不因旧条目提前截断', () => {
    const fn = ledgerMod.shouldDedupColumnStep!
    const entries = [
      makeLedgerEntry({ ts: now - 60_000, stepId: 'qa' }),
      makeLedgerEntry({ ts: now - 40 * 60_000, stepId: 'qa', taskId: 'T-OTHER' }),
    ]
    expect(fn(entries, { taskId: 'T-1', kind: 'column', column: 'review', stepId: 'qa' }, WINDOW_MS, now + 31 * 60_000)).toBe(false)
    expect(fn(entries, { taskId: 'T-2', kind: 'column', column: 'review', stepId: 'qa' }, WINDOW_MS, now)).toBe(false)
    // 乱序：最新一条在前、超窗口旧条目夹在中间、另一条窗口内匹配条目在后
    const unordered = [
      makeLedgerEntry({ ts: now - 10 * 60_000, stepId: 'qa', taskId: 'T-OTHER' }),
      makeLedgerEntry({ ts: now - 50 * 60_000, stepId: 'qa' }),
      makeLedgerEntry({ ts: now - 5 * 60_000, stepId: 'qa' }),
    ]
    expect(fn(unordered, { taskId: 'T-1', kind: 'column', column: 'review', stepId: 'qa' }, WINDOW_MS, now)).toBe(true)
  })

  it('旧无 stepId 行只对未传 stepId 的调用方判重，不吞明确步骤；未传 stepId 时维持原行为', () => {
    const fn = ledgerMod.shouldDedupColumnStep!
    const legacy = [makeLedgerEntry({ ts: now - 10_000 })] // 无 stepId
    expect(fn(legacy, { taskId: 'T-1', kind: 'column', column: 'review', target: 'zcode', stepId: 'approve' }, WINDOW_MS, now)).toBe(false)
    expect(fn(legacy, { taskId: 'T-1', kind: 'column', column: 'review', target: 'zcode' }, WINDOW_MS, now)).toBe(true)

    // 未传 stepId 的旧调用方（含 mention）行为 100% 不变：仍能命中带 stepId 的行
    const withStep = [makeLedgerEntry({ ts: now - 10_000, stepId: 'qa' }), makeLedgerEntry({ ts: now - 10_000, kind: 'mention', column: undefined })]
    expect(fn(withStep, { taskId: 'T-1', kind: 'column', column: 'review', target: 'zcode' }, WINDOW_MS, now)).toBe(true)
    expect(fn(withStep, { taskId: 'T-1', kind: 'mention' }, WINDOW_MS, now)).toBe(true)
  })

  it('hasRecentDispatch 读写真实台账文件时传入 stepId 精确匹配、不传 stepId 保持兼容', () => {
    const dir = mkdtempSync(join(tmpdir(), 'l064-ledger-'))
    const prevLedger = process.env.GOVERNANCE_DISPATCH_LEDGER
    process.env.GOVERNANCE_DISPATCH_LEDGER = join(dir, 'ledger.jsonl')
    try {
      ledgerMod.appendDispatchOutcome({
        kind: 'column', target: 'zcode', column: 'review', stepId: 'qa',
        reason: 'queued', taskId: 'T-FILE', commandId: 'cmd-qa',
      })
      expect(ledgerMod.hasRecentDispatch({ taskId: 'T-FILE', kind: 'column', column: 'review', target: 'zcode', stepId: 'approve' })).toBe(false)
      expect(ledgerMod.hasRecentDispatch({ taskId: 'T-FILE', kind: 'column', column: 'review', target: 'zcode', stepId: 'qa' })).toBe(true)
      expect(ledgerMod.hasRecentDispatch({ taskId: 'T-FILE', kind: 'column', column: 'review', target: 'zcode' })).toBe(true)
    } finally {
      if (prevLedger === undefined) delete process.env.GOVERNANCE_DISPATCH_LEDGER
      else process.env.GOVERNANCE_DISPATCH_LEDGER = prevLedger
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('dispatchColumnTransition 步骤级幂等与分隔符碰撞集成回归', () => {
  let dir = ''
  let savedEnv: Record<string, string | undefined> = {}
  let seq = 0

  const makeService = (calls: string[]) => ({
    dispatch: async (p: { text: string }) => {
      seq += 1
      calls.push(p.text)
      // 模拟真实引擎：每次派单 commandId/sessionId 唯一
      return [{ reason: 'queued', commandId: `cmd-${seq}`, sessionId: `sess-${seq}`, detail: 'ok' }]
    },
  }) as never

  beforeEach(() => {
    savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]))
    dir = mkdtempSync(join(tmpdir(), 'l064-col-step-'))
    process.env.HERMES_HOME = join(dir, '.hermes')
    process.env.HERMES_KANBAN_HOME = join(dir, '.hermes')
    process.env.HERMES_WEB_UI_HOME = join(dir, '.webui')
    process.env.HERMES_EVIDENCE_DIR = join(dir, 'evidence')
    process.env.HERMES_COLUMNS_FILE = join(dir, 'columns.yaml')
    process.env.GOVERNANCE_DISPATCH_LEDGER = join(dir, 'dispatch-ledger.jsonl')
    delete process.env.OUTCOME_WORKBENCH
    delete process.env.EXPERIENCE_INJECT
    delete process.env.FLYWHEEL_FEWSHOT_INJECT
    delete process.env.EXP_DUAL_INJECT
    delete process.env.GOVERNANCE_SLO_BUDGET
    delete process.env.HERMES_DISPATCH_READINESS_ENFORCE
    writeFileSync(process.env.HERMES_COLUMNS_FILE, REVIEW_COLUMNS_YAML, 'utf8')
    resetColumnAutomationsCacheForTests()
  })

  afterEach(() => {
    for (const k of ENV_KEYS) {
      const v = savedEnv[k]
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
    resetColumnAutomationsCacheForTests()
    rmSync(dir, { recursive: true, force: true })
  })

  it('进入 review 列：qa 与 approve 各派发一次（service.dispatch 调 2 次），窗口内整列重放两步都进 deduped', async () => {
    const { dispatchColumnTransition } = dispatchMod
    const calls: string[] = []
    const service = makeService(calls)
    const params = { from: 'ready', to: 'review', workspacePath: dir, taskId: 'T-REVIEW-1' }

    const first = await dispatchColumnTransition(service, params)
    expect(calls).toHaveLength(2)
    expect(calls[0]).toContain('本次派发第 1 步：qa')
    expect(calls[1]).toContain('本次派发第 2 步：approve')
    expect(first.outcomes).toHaveLength(2)
    expect(first.deduped).toHaveLength(0)

    const rawLedger = readFileSync(process.env.GOVERNANCE_DISPATCH_LEDGER!, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
    expect(rawLedger.map((r) => r.stepId)).toEqual(['qa', 'approve'])

    // 窗口内同 taskId 重放：去重未失效——两步都跳过，且按各自 stepId 报告
    const replay = await dispatchColumnTransition(service, params)
    expect(calls).toHaveLength(2)
    expect(replay.outcomes).toHaveLength(0)
    expect(replay.deduped.map((d) => d.stepId).sort()).toEqual(['approve', 'qa'])

    // 不同 taskId 不受前任务去重影响
    const otherTask = await dispatchColumnTransition(service, { ...params, taskId: 'T-REVIEW-2' })
    expect(otherTask.outcomes).toHaveLength(2)
    expect(calls).toHaveLength(4)
  })

  it('taskId 含 "::" 时结构化 inflight 键不碰撞（a::b/c 与 a/b::c 不复用同键）', async () => {
    const keyFn = dispatchMod.columnInflightKey
    expect(typeof keyFn).toBe('function')
    // 旧分隔符拼接下两组参数产生完全相同的字符串
    expect(`${'a::b'}::${'c'}::zcode`).toBe(`${'a'}::${'b::c'}::zcode`)
    expect(keyFn!('a::b', 'c', 'qa')).not.toBe(keyFn!('a', 'b::c', 'qa'))

    // 集成面：两组易碰撞 (taskId, column) 组合先后进入，互不串扰
    const calls: string[] = []
    const service = makeService(calls)
    const r1 = await dispatchMod.dispatchColumnTransition(service, { from: null, to: 'c', workspacePath: dir, taskId: 'a::b' })
    const r2 = await dispatchMod.dispatchColumnTransition(service, { from: null, to: 'b::c', workspacePath: dir, taskId: 'a' })
    expect(r1.outcomes).toHaveLength(1)
    expect(r2.outcomes).toHaveLength(1)
    expect(r1.deduped).toHaveLength(0)
    expect(r2.deduped).toHaveLength(0)
  })
})
