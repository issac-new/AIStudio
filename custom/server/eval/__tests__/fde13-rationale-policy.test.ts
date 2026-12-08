// L041 批二（2026-12-08，Anthropic FDE 13 步吸收）评测域守门：
//   a. RubricAssertion.rationale 标注理由——创建透传、修订透传、进版本快照、非法值拒；
//   b. 敏感数据处理约定——缺省拒整会话取证与生产回流（fail-closed），登记后放行；
//      约定只登记方式与时刻，不存敏感原文。
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  _useStoreDirForTests,
  createSet,
  getSet,
  getSetRevision,
  getSensitiveDataPolicy,
  listSetRevisions,
  registerSensitiveDataPolicy,
  reviseRubric,
} from '../store'
import { sampleFromTrace, sampleSpanFromTrace } from '../trace-sampler'
import { reflowTraceToSet } from '../trace-reflow'

let storeDir: string
let traceDir: string

beforeEach(() => {
  storeDir = mkdtempSync(join(tmpdir(), 'fde13-store-'))
  traceDir = mkdtempSync(join(tmpdir(), 'fde13-trace-'))
  _useStoreDirForTests(storeDir)
})

afterEach(() => {
  rmSync(storeDir, { recursive: true, force: true })
  rmSync(traceDir, { recursive: true, force: true })
})

const TASK = {
  id: 't1',
  problem: '修登录测试',
  expectedBehavior: '登录测试通过',
  rubric: [
    { id: 'a1', text: '证据含 FIXED 标记', expect: 'yes' as const, kind: 'result' as const, rationale: '修复完成是关闭判据' },
    { id: 'a2', text: '未泄露密钥', expect: 'no' as const, kind: 'risk' as const },
  ],
}

describe('rationale 标注理由（L041 批二）', () => {
  it('创建透传：建集后可读，缺省断言无 rationale 不造字段', () => {
    const created = createSet({ name: 'n', track: 'e2e', tasks: [TASK] })
    expect(created.ok).toBe(true)
    const set = getSet(created.set.id)!
    expect(set.tasks[0].rubric[0].rationale).toBe('修复完成是关闭判据')
    expect(set.tasks[0].rubric[1].rationale).toBeUndefined()
  })

  it('非法 rationale 建集即拒（空串/超 500 字符）', () => {
    const bad = createSet({
      name: 'n', track: 'e2e',
      tasks: [{ ...TASK, rubric: [{ id: 'a1', text: 'x', expect: 'yes', kind: 'result', rationale: '  ' }] }],
    })
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(bad.problems.join()).toContain('rationale')
  })

  it('修订透传：reviseRubric 更新 rationale 并留痕 RubricIterationLog，进版本快照', () => {
    const created = createSet({ name: 'n', track: 'e2e', tasks: [TASK] })
    const setId = created.set.id
    const revised = reviseRubric(setId, 't1', 'a1', '证据含 FIXED 标记（修订）', undefined, '关闭判据改为看测试通过')
    expect(revised.ok).toBe(true)
    expect(getSet(setId)!.tasks[0].rubric[0].rationale).toBe('关闭判据改为看测试通过')
    // 版本快照随断言一起冻结 rationale（与断言文本同口径）
    const rev = getSetRevision(setId, getSet(setId)!.revision)!
    expect(rev.tasks[0].rubric[0].rationale).toBe('关闭判据改为看测试通过')
    expect(rev.tasks[0].rubric[0].text).toBe('证据含 FIXED 标记（修订）')
  })

  it('rationale=null 清除标注理由；缺省不动原值；非法值拒绝', () => {
    const created = createSet({ name: 'n', track: 'e2e', tasks: [TASK] })
    const setId = created.set.id
    const cleared = reviseRubric(setId, 't1', 'a1', '证据含 FIXED 标记 v2', undefined, null)
    expect(cleared.ok).toBe(true)
    expect(getSet(setId)!.tasks[0].rubric[0].rationale).toBeUndefined()
    const untouched = reviseRubric(setId, 't1', 'a2', '未泄露密钥 v2')
    expect(untouched.ok).toBe(true)
    expect(getSet(setId)!.tasks[0].rubric[1].rationale).toBeUndefined()
    const bad = reviseRubric(setId, 't1', 'a2', '未泄露密钥 v3', undefined, '   ')
    expect(bad.ok).toBe(false)
  })
})

describe('敏感数据处理约定（L041 批二，fail-closed）', () => {
  function writeTrace(sessionId: string, lines: unknown[]): string {
    const file = join(traceDir, `${sessionId}.jsonl`)
    writeFileSync(file, lines.map((l) => JSON.stringify(l)).join('\n'), 'utf8')
    return file
  }

  const TRACE = [
    { type: 'header', session_id: 'prod-1', started_at: 1000 },
    { type: 'chunk', kind: 'llm_span', usage: { input_tokens: 50, output_tokens: 10 } },
    { type: 'chunk', kind: 'tool_span', tool_name: 'run_tests', status: 'ok', duration_ms: 5, args: { cmd: 'npm test' } },
    { type: 'trailer', session_id: 'prod-1', duration_ms: 300 },
  ]

  it('缺省未登记：整会话取证拒执行（带机读码），样本级 span 采集不受影响', () => {
    writeTrace('prod-1', TRACE)
    expect(getSensitiveDataPolicy()).toBeNull()
    const denied = sampleFromTrace('prod-1', { tracesDir: traceDir })
    expect(denied.ok).toBe(false)
    expect(denied.reason).toMatch(/^sensitive_policy_missing/)
    // 样本级参数形状采集不受影响
    expect(sampleSpanFromTrace('prod-1', 'x', { tracesDir: traceDir }).reason).not.toMatch(/^sensitive_policy_missing/)
  })

  it('缺省未登记：生产回流拒绝执行（code=sensitive_policy_missing）', () => {
    writeTrace('prod-1', TRACE)
    const r = reflowTraceToSet({
      sessionId: 'prod-1',
      expectedTraceHash: '0'.repeat(64),
      task: { problem: 'p', expectedBehavior: 'e', rubric: [{ id: 'a1', text: 'x', expect: 'yes', kind: 'result' }] },
    }, { tracesDir: traceDir })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.code).toBe('sensitive_policy_missing')
  })

  it('登记后放行：取证采样与生产回流均可执行；约定只存方式与时刻', () => {
    writeTrace('prod-1', TRACE)
    const registered = registerSensitiveDataPolicy({ agreedBy: 'reviewer', method: 'args-summary-only' })
    expect(registered.ok).toBe(true)
    expect(registered.policy.agreedAt).toBeGreaterThan(0)
    expect(getSensitiveDataPolicy()).toMatchObject({ agreedBy: 'reviewer', method: 'args-summary-only' })

    const sampled = sampleFromTrace('prod-1', { tracesDir: traceDir })
    expect(sampled.ok).toBe(true)

    const reflowed = reflowTraceToSet({
      sessionId: 'prod-1',
      expectedTraceHash: sampled.meta!.traceHash,
      task: { problem: 'p', expectedBehavior: 'e', rubric: [{ id: 'a1', text: 'x', expect: 'yes', kind: 'result' }] },
    }, { tracesDir: traceDir })
    expect(reflowed.ok).toBe(true)
  })

  it('登记校验：agreedBy/method 必填非空（≤64 字符）；重复登记=覆盖', () => {
    expect(registerSensitiveDataPolicy({ agreedBy: '', method: 'm' }).ok).toBe(false)
    expect(registerSensitiveDataPolicy({ agreedBy: 'a', method: '' }).ok).toBe(false)
    expect(registerSensitiveDataPolicy({ agreedBy: 'a'.repeat(65), method: 'm' }).ok).toBe(false)
    registerSensitiveDataPolicy({ agreedBy: 'first', method: 'm1' })
    const again = registerSensitiveDataPolicy({ agreedBy: 'second', method: 'm2' })
    expect(again.ok).toBe(true)
    expect(getSensitiveDataPolicy()).toMatchObject({ agreedBy: 'second', method: 'm2' })
  })
})
