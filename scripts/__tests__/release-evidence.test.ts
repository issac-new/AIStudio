// 守门:发布证据的齐全性判定（不跑真实发布）。
// spec: docs/superpowers/specs/2026-11-05-governance-truth-restoration.md（批次 C3）；
//       复发读数新鲜度见 docs/superpowers/specs/2026-12-06-n39-closeout-policies-team4.md
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { RECURRENCE_MAX_AGE_DAYS, buildEvidence, latestRecurrenceTs, main } from '../release-evidence.mjs'

const ROOT = resolve(__dirname, '../..')
const DAY_MS = 24 * 3600 * 1000
const NOW = Date.parse('2026-12-06T08:00:00.000Z')
const JUNIT_OK = '<testsuites tests="7820" failures="0"></testsuites>'
const STATE_OK = { 'engineering.basic-check': { runId: 'run-1', verdict: 'PASS', startedAt: 1 } }
const FIX = 'recurrence-report.mjs'

/** 一行合法读数（复发报告脚本落的行形态）。 */
const reading = (ms) => `${JSON.stringify({ ts: new Date(ms).toISOString(), category: 'scripts', count: 0 })}\n`
/** 其余证据齐全，只让复发读数变化。 */
const evidenceWith = (recurrenceText, now = NOW) =>
  buildEvidence({ now, junitText: JUNIT_OK, junitMtime: now - 1, state: STATE_OK, version: 'v', tag: 't', head: 'h', tree: 't', recurrenceText })

describe('buildEvidence', () => {
  const fresh = reading(0)
  it('junit 新鲜 + basic-check PASS + 复发读数新鲜 → pass', () => {
    const e = buildEvidence({ now: 1000, junitText: JUNIT_OK, junitMtime: 999, state: STATE_OK, version: '1.0.12-overlay', tag: 'v1.0.12-overlay', head: 'abc', tree: 'def', recurrenceText: fresh })
    expect(e.pass).toBe(true)
    expect(e.junit).toEqual({ tests: 7820, failures: 0 })
  })
  it('junit 陈旧 → fail', () => {
    const dayMs = 24 * 3600 * 1000
    const e = buildEvidence({ now: dayMs + 1000, junitText: JUNIT_OK, junitMtime: 999, state: STATE_OK, version: 'v', tag: 't', head: 'h', tree: 't', recurrenceText: reading(dayMs) })
    expect(e.pass).toBe(false)
    expect(e.problems.join(' ')).toContain('stale')
  })
  it('basic-check 非 PASS → fail', () => {
    const e = buildEvidence({ now: 1000, junitText: JUNIT_OK, junitMtime: 999, state: { 'engineering.basic-check': { runId: 'r', verdict: 'CONDITIONAL', startedAt: 1 } }, version: 'v', tag: 't', head: 'h', tree: 't', recurrenceText: fresh })
    expect(e.pass).toBe(false)
    expect(e.problems.join(' ')).toContain('verdict=CONDITIONAL')
  })
  it('junit 有失败 → fail', () => {
    const e = buildEvidence({ now: 1000, junitText: '<testsuites tests="10" failures="1"></testsuites>', junitMtime: 999, state: STATE_OK, version: 'v', tag: 't', head: 'h', tree: 't', recurrenceText: fresh })
    expect(e.pass).toBe(false)
    expect(e.problems.join(' ')).toContain('failures=1')
  })
  it('源文件比测试证据新 → fail（改完代码没重跑）', () => {
    const e = buildEvidence({ now: 1000, junitText: JUNIT_OK, junitMtime: 999, state: STATE_OK, version: 'v', tag: 't', head: 'h', tree: 't', runStartedAt: 100, sourceNewestMtime: 200, recurrenceText: fresh })
    expect(e.pass).toBe(false)
    expect(e.problems.join(' ')).toContain('source newer than test evidence')
  })
})

describe('buildEvidence 的复发读数检查（N39-4）', () => {
  it('读数新鲜 → pass，并把 recurrence 三件写进证据', () => {
    const latestMs = NOW - 3 * DAY_MS
    const e = evidenceWith(reading(latestMs))
    expect(e.pass).toBe(true)
    expect(e.problems).toEqual([])
    expect(RECURRENCE_MAX_AGE_DAYS).toBe(7)
    expect(e.recurrence).toEqual({ latestTs: new Date(latestMs).toISOString(), ageDays: 3, maxAgeDays: RECURRENCE_MAX_AGE_DAYS })
  })

  it('7 天整算新鲜，多 1 毫秒算陈旧', () => {
    expect(evidenceWith(reading(NOW - RECURRENCE_MAX_AGE_DAYS * DAY_MS)).pass).toBe(true)
    expect(evidenceWith(reading(NOW - RECURRENCE_MAX_AGE_DAYS * DAY_MS - 1)).pass).toBe(false)
  })

  it('读数陈旧 → fail，问题行写明修法', () => {
    const e = evidenceWith(reading(NOW - 31 * DAY_MS))
    expect(e.pass).toBe(false)
    expect(e.problems).toHaveLength(1)
    expect(e.problems[0]).toContain('recurrence.jsonl')
    expect(e.problems[0]).toContain('stale')
    expect(e.problems[0]).toContain(FIX)
    expect(e.problems[0]).toContain('发版回填提交')
    expect(e.recurrence.ageDays).toBe(31)
  })

  it('账本缺失、入参缺席或内容为空 → fail，问题行同样写明修法', () => {
    for (const text of [null, undefined, '']) {
      const e = evidenceWith(text)
      expect(e.pass, `recurrenceText=${JSON.stringify(text)}`).toBe(false)
      expect(e.problems.join(' ')).toContain('recurrence.jsonl missing')
      expect(e.problems.join(' ')).toContain(FIX)
      expect(e.recurrence).toEqual({ latestTs: null, ageDays: null, maxAgeDays: RECURRENCE_MAX_AGE_DAYS })
    }
  })

  it('账本里没有一条合法读数 → 按缺失处理', () => {
    expect(evidenceWith('not json\n{"category":"x"}\n{"ts":"yesterday"}\n{"ts":20261206}\n').pass).toBe(false)
  })

  it('陈旧读数不掩盖其它证据的欠缺，几项问题并列报出', () => {
    const e = buildEvidence({ now: NOW, junitText: null, junitMtime: NaN, state: null, version: 'v', tag: 't', head: 'h', tree: 't', recurrenceText: reading(NOW - 31 * DAY_MS) })
    expect(e.problems).toHaveLength(3)
    expect(e.problems.map((p) => p.split(/[ :]/)[0])).toEqual(['.qgate/junit-report.xml', 'engineering.basic-check', '.swarm-yuan/recurrence.jsonl'])
  })
})

describe('latestRecurrenceTs', () => {
  const at = (ts) => `${JSON.stringify({ ts, category: 'scripts', count: 1 })}\n`
  it('取全部合法读数里 ts 的最大值', () => {
    const text = at('2026-11-05T03:30:37.801Z') + at('2026-12-06T07:00:00.000Z') + at('2026-12-01T00:00:00.000Z')
    expect(latestRecurrenceTs(text)).toBe(Date.parse('2026-12-06T07:00:00.000Z'))
  })

  it('末行是残行时回退到前一条合法读数', () => {
    const text = at('2026-12-06T07:00:00.000Z') + '{"ts":"2026-12-06T07:30:00.000Z","categ'
    expect(latestRecurrenceTs(text)).toBe(Date.parse('2026-12-06T07:00:00.000Z'))
  })

  it('没有合法读数时返回 null（空文本、空行、坏行、ts 不可解析都算）', () => {
    for (const text of [null, undefined, '', '\n\n', 'garbage', at('not-a-time'), at(20261206)]) {
      expect(latestRecurrenceTs(text), `text=${JSON.stringify(text)}`).toBeNull()
    }
  })
})

describe('main', () => {
  it('--help 返回 0', () => {
    const out = { text: '', write(s) { this.text += s } }
    expect(main(['--help'], out, { write() {} })).toBe(0)
    expect(out.text).toContain('release-evidence')
  })

  it('--json 把 recurrence 写进证据，最近读数与仓内账本一致，退出码随 pass 给 0 或 1', () => {
    const out = { text: '', write(s) { this.text += s } }
    const rc = main(['--json'], out, { write() {} })
    const e = JSON.parse(out.text)
    expect([0, 1]).toContain(rc)
    expect(e.pass).toBe(rc === 0)
    expect(e.recurrence.maxAgeDays).toBe(RECURRENCE_MAX_AGE_DAYS)
    const latestMs = latestRecurrenceTs(readFileSync(resolve(ROOT, '.swarm-yuan/recurrence.jsonl'), 'utf8'))
    expect(e.recurrence.latestTs).toBe(latestMs === null ? null : new Date(latestMs).toISOString())
    // 新鲜与否与问题行同向：账本陈旧或缺失时必有一行复发问题，新鲜时没有。
    const fresh = latestMs !== null && Date.now() - latestMs <= RECURRENCE_MAX_AGE_DAYS * DAY_MS
    expect(e.problems.filter((p) => p.includes('recurrence.jsonl'))).toHaveLength(fresh ? 0 : 1)
  })
})
