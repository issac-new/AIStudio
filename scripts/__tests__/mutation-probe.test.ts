// 守门:变异探针的判定解析、汇总口径与「门会红、该绿时绿」实证（跑全部真实探针）。
// spec: docs/superpowers/specs/2026-11-05-governance-truth-restoration.md（批次 B5）；
// 基线与等价改写两类对照出自 docs/superpowers/specs/2026-12-10-formalgen-deepagent-absorption.md。
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { CASES, main, parseVerdict, roundOk, runCase, summarize } from '../mutation-probe.mjs'

const root = resolve(import.meta.dirname, '..', '..')

// 探针起真实的门禁子进程，依赖未入库的构建产物 custom/qgate/dist/cli.js。主检出里它常驻，
// 新建的工作树与全新克隆里没有：此前全靠 qgate 测试面（它自己先构建）碰巧先建出来，而根
// 测试面启动更早，探针必红——2026-12-11 v1.0.1 换血批合并档回归实录，14 个探针全 UNKNOWN。
// 缺席即构建（与 scripts/mutation-probe.mjs 指出的补救命令同一条），不让守门依赖环境里碰巧存在的产物。
beforeAll(() => {
  if (!existsSync(resolve(root, 'custom', 'qgate', 'dist', 'cli.js'))) {
    execFileSync('npm', ['run', 'qgate:build'], { cwd: root, stdio: 'ignore' })
  }
}, 180_000)

describe('parseVerdict', () => {
  it('解析 PASS/FAIL/CONDITIONAL 行', () => {
    expect(parseVerdict('✓ L0.scope-check: PASS', 'L0.scope-check')).toBe('PASS')
    expect(parseVerdict('✗ L0.scope-check: FAIL — scope-check-result:fail', 'L0.scope-check')).toBe('FAIL')
    expect(parseVerdict('△ L0.registers: CONDITIONAL — x', 'L0.registers')).toBe('CONDITIONAL')
  })
  it('无关门不误匹配', () => {
    expect(parseVerdict('✓ L0.other: PASS', 'L0.scope-check')).toBe('UNKNOWN')
  })
})

describe('CASES 形状（新增被探门必须配齐三类）', () => {
  it('每个探针的 kind 属于三类，对照期望 PASS，缺陷探针期望非 PASS', () => {
    for (const c of CASES) {
      expect(['fault', 'baseline', 'equivalent']).toContain(c.kind)
      if (c.kind === 'fault') expect(c.expect === undefined || c.expect !== 'PASS').toBe(true)
      else expect(c.expect).toBe('PASS')
    }
  })
  it('有缺陷探针的门都配了基线与等价改写对照', () => {
    const gatesWithFault = [...new Set(CASES.filter((c) => c.kind === 'fault').map((c) => c.gate))]
    expect(gatesWithFault.length).toBeGreaterThan(0)
    for (const gate of gatesWithFault) {
      expect(CASES.some((c) => c.gate === gate && c.kind === 'baseline')).toBe(true)
      expect(CASES.some((c) => c.gate === gate && c.kind === 'equivalent')).toBe(true)
    }
  })
  it('探针 id 唯一', () => {
    expect(new Set(CASES.map((c) => c.id)).size).toBe(CASES.length)
  })
})

describe('summarize（纯函数：三类都达标才算门有效）', () => {
  const row = (kind, gate, detected) => ({ kind, gate, detected })
  const healthy = (gate) => [row('fault', gate, true), row('baseline', gate, true), row('equivalent', gate, true)]

  it('缺陷检出、基线绿、等价改写绿 → 有效', () => {
    const [g] = summarize(healthy('G'))
    expect(g).toMatchObject({ gate: 'G', fault: { ok: 1, total: 1 }, baseline: { ok: 1, total: 1 }, equivalent: { ok: 1, total: 1 }, vacuous: false, effective: true })
  })
  it('基线不绿（恒红门）→ 缺陷检出记为空检，不计有效', () => {
    const [g] = summarize([row('fault', 'G', true), row('baseline', 'G', false), row('equivalent', 'G', true)])
    expect(g.vacuous).toBe(true)
    expect(g.effective).toBe(false)
  })
  it('没配基线的门 → 同样是空检', () => {
    const [g] = summarize([row('fault', 'G', true), row('equivalent', 'G', true)])
    expect(g.vacuous).toBe(true)
    expect(g.effective).toBe(false)
  })
  it('等价改写被拦（误触门）→ 不计有效', () => {
    const [g] = summarize([row('fault', 'G', true), row('baseline', 'G', true), row('equivalent', 'G', false)])
    expect(g.vacuous).toBe(false)
    expect(g.effective).toBe(false)
  })
  it('缺陷漏检 → 不计有效', () => {
    const [g] = summarize([row('fault', 'G', false), row('baseline', 'G', true), row('equivalent', 'G', true)])
    expect(g.effective).toBe(false)
  })
})

describe('roundOk（一轮的达标口径）', () => {
  const row = (kind, gate, detected) => ({ kind, gate, detected })
  it('完整一轮：四个门都有效才达标；有一个门空检就不达标', () => {
    const all = ['L0.scope-check', 'L0.registers'].flatMap((g) => [row('fault', g, true), row('baseline', g, true), row('equivalent', g, true)])
    expect(roundOk(all, true)).toBe(true)
    expect(roundOk(all.map((r) => (r.kind === 'baseline' && r.gate === 'L0.registers' ? { ...r, detected: false } : r)), true)).toBe(false)
  })
  it('只选部分探针：只看所选探针是否达标，不按门判有效', () => {
    expect(roundOk([row('fault', 'L0.scope-check', true)], false)).toBe(true)
    expect(roundOk([row('baseline', 'L0.scope-check', false)], false)).toBe(false)
  })
})

describe('runCase（真实 qgate 子进程，跑全部探针）', () => {
  it('缺陷探针全部检出，基线与等价改写对照全部 PASS，四个门都判有效', () => {
    const results = CASES.map((c) => runCase(c))
    const missed = results.filter((r) => !r.detected)
    expect(missed.map((r) => `${r.id}:${r.verdict}`)).toEqual([])
    // 判定值直接断言，不只信 detected 字段
    const controls = results.filter((r) => r.kind !== 'fault')
    expect(controls.map((r) => r.verdict)).toEqual(controls.map(() => 'PASS'))
    for (const r of results.filter((x) => x.kind === 'fault')) expect(['FAIL', 'CONDITIONAL']).toContain(r.verdict)
    const gates = summarize(results)
    expect(gates.map((g) => g.gate).sort()).toEqual(['L0.acceptance-coverage', 'L0.registers', 'L0.requirement-trace', 'L0.scope-check'])
    expect(gates.filter((g) => !g.effective).map((g) => g.gate)).toEqual([])
  }, 120_000)
  it('探针未达标时 detected 必须是 false（健康输入却期望 FAIL；缺陷输入却期望 PASS）', () => {
    const healthy = CASES.find((c) => c.id === 'scope-baseline')
    const faulty = CASES.find((c) => c.id === 'scope-out-of-declared')
    expect(runCase({ ...healthy, id: 'synthetic-expects-fail', kind: 'fault', expect: 'FAIL' }).detected).toBe(false)
    expect(runCase({ ...faulty, id: 'synthetic-expects-pass', kind: 'baseline', expect: 'PASS' }).detected).toBe(false)
  }, 60_000)
})

describe('main', () => {
  it('--help 返回 0 并列出 case', () => {
    const out = { text: '', write(s) { this.text += s } }
    expect(main(['--help'], out, { write() {} })).toBe(0)
    expect(out.text).toContain('scope-empty')
    expect(out.text).toContain('scope-baseline')
  })
  it('未知 case 返回 2', () => {
    const err = { text: '', write(s) { this.text += s } }
    expect(main(['--case', 'nope'], { write() {} }, err)).toBe(2)
    expect(err.text).toContain('unknown case')
  })
  it('qgate CLI 未构建 → 返回 2 并指出构建命令，不起子进程', () => {
    const err = { text: '', write(s) { this.text += s } }
    expect(main(['--case', 'scope-empty'], { write() {} }, err, '/nonexistent/qgate-cli.js')).toBe(2)
    expect(err.text).toContain('npm run qgate:build')
  })
})
