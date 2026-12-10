#!/usr/bin/env node
// 变异探针（v0.4 治理可信度修复；2026-12-10 FormalGen 吸收轮补两类对照，规格
// docs/superpowers/specs/2026-12-10-formalgen-deepagent-absorption.md）。
//
// 目的：不是「门存在」，而是「门会红，且该绿的时候绿」。每个被探门配三类探针：
//   fault      —— 注入一个已知缺陷，期望非 PASS（门会红）；
//   baseline   —— 健康输入，期望 PASS（门不是恒红：恒红的门对任何缺陷都「检出」，等于没检）；
//   equivalent —— 语义不变的改写（换写法、加注释、CRLF、键序），期望 PASS（门不是误触）。
// 三类全部达标才算这个门被验住；基线不绿时，该门的缺陷检出记为空检（vacuous），不计有效。
// 做法对应 FormalGen 变异基准（lamm-mit/FormalGen @84c9d2a 的 benchmark/mutation_benchmark.py：
// 原件先全过、等价改写仍过、一次只引入一个缺陷、逐项报告哪道检查抓到）。
//
// 用法：
//   node scripts/mutation-probe.mjs [--case <id>] [--json] [--record]
// 退出码：0=全部达标（指定 --case 时只看所选探针）；1=有探针未达标；2=case 名不存在或 qgate CLI 未构建。
// 纪律：只在 mkdtemp 临时目录写，不碰仓库；--record 只 append 证据。

import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync, appendFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDirectRun } from './lib/cli-contract.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const CLI = join(ROOT, 'custom', 'qgate', 'dist', 'cli.js')
const RECORD = join(ROOT, '.qgate', 'mutation-probes.jsonl')

// ── 对照用的健康登记件（语义相同、写法不同的两份）──────────────────────────────
const ASSUMPTIONS = [{ id: 'AS-1', assumption: '示例假设', confirmed: true, source: { file: 'docs/prd.md' } }]
const DECISIONS = [{ id: 'D-1', decision: '示例决策', status: 'resolved' }]
const REQUIREMENTS = {
  requirements: [
    {
      id: 'R-1', prdRef: 'docs/prd.md', requiredTypes: ['behavior'],
      acceptanceCriteria: [{ id: 'R-1-AC1', codeFiles: ['src/a.ts'], testGateIds: ['L0.scope-check'], type: 'behavior' }],
    },
  ],
}
// 追溯门引用别的门的最新判定：先在同一临时目录跑通一次健康的范围门，让引用有一份新鲜的 PASS 证据
// （非 git 目录里「新鲜」的条件是变更集为空，所以追溯门自身不带 --changed，见 core/store.ts isFresh）。
const TRACE_PRE = ['L0.scope-check', 'src/a.ts']
const TRACE_FILES = {
  'docs/prd.md': '# prd\n',
  'src/a.ts': 'export const a = 1\n',
  '.qgate/scope.yaml': 'paths:\n  - docs/**\n  - src/**\n  - .qgate/**\n',
}

export const CASES = [
  // ── L0.scope-check ──
  {
    kind: 'fault',
    id: 'scope-out-of-declared',
    gate: 'L0.scope-check',
    description: '声明 docs/**，改动 custom/a.ts → 必须 FAIL（范围门真的在比对）',
    files: { '.qgate/scope.yaml': 'paths:\n  - docs/**\n' },
    changed: 'custom/a.ts',
    expect: 'FAIL',
  },
  {
    kind: 'fault',
    id: 'scope-empty',
    gate: 'L0.scope-check',
    description: '声明 paths: [] → 必须 FAIL（空声明是配置错误，不是证据不足）',
    files: { '.qgate/scope.yaml': 'paths: []\n' },
    changed: 'custom/a.ts',
    expect: 'FAIL',
  },
  {
    kind: 'baseline',
    id: 'scope-baseline',
    gate: 'L0.scope-check',
    description: '声明 docs/**，改动 docs/a.md → 必须 PASS（门在健康输入下会绿）',
    files: { '.qgate/scope.yaml': 'paths:\n  - docs/**\n' },
    changed: 'docs/a.md',
    expect: 'PASS',
  },
  {
    kind: 'equivalent',
    id: 'scope-equivalent-flow',
    gate: 'L0.scope-check',
    description: '同一围栏（仍只声明 docs/**）改写成行内列表＋引号＋注释 → 仍须 PASS',
    files: { '.qgate/scope.yaml': "# 作业区围栏\npaths: [\"docs/**\"]   # 文档\n" },
    changed: 'docs/a.md',
    expect: 'PASS',
  },
  {
    kind: 'equivalent',
    id: 'scope-equivalent-crlf',
    gate: 'L0.scope-check',
    description: '同一围栏改成 CRLF 换行＋行尾空格（Windows 检出形态）→ 仍须 PASS',
    files: { '.qgate/scope.yaml': 'paths:\r\n  - docs/**   \r\n' },
    changed: 'docs/a.md',
    expect: 'PASS',
  },
  // ── L0.acceptance-coverage ──
  {
    kind: 'fault',
    id: 'acceptance-missing-covered-by',
    gate: 'L0.acceptance-coverage',
    description: '验收条目 coveredBy: [] → 必须 FAIL（无映射不能算覆盖）',
    files: { '.qgate/acceptance.yaml': 'criteria:\n  - id: A1\n    statement: x\n    coveredBy: []\n' },
    expect: 'FAIL',
  },
  {
    kind: 'baseline',
    id: 'acceptance-baseline',
    gate: 'L0.acceptance-coverage',
    description: '验收条目带非空 coveredBy → 必须 PASS',
    files: { '.qgate/acceptance.yaml': 'criteria:\n  - id: A1\n    statement: x\n    coveredBy:\n      - custom/a.test.ts\n' },
    expect: 'PASS',
  },
  {
    kind: 'equivalent',
    id: 'acceptance-equivalent',
    gate: 'L0.acceptance-coverage',
    description: '同一条验收改写：键序重排、行内列表、引号、空行与注释 → 仍须 PASS',
    files: { '.qgate/acceptance.yaml': "# 断言登记\ncriteria:\n\n  - coveredBy: [\"custom/a.test.ts\"]\n    statement: 'x'\n    id: \"A1\"\n" },
    expect: 'PASS',
  },
  // ── L0.registers ──
  {
    kind: 'fault',
    id: 'registers-missing',
    gate: 'L0.registers',
    description: '无 .qgate/registers → 必须非 PASS（未登记 ≠ 已治理）',
    files: {},
    expectNonPass: true,
  },
  {
    kind: 'baseline',
    id: 'registers-baseline',
    gate: 'L0.registers',
    description: '假设全部确认且引用的文件在档、决策全部已结 → 必须 PASS',
    files: {
      'docs/prd.md': '# prd\n',
      '.qgate/registers/assumptions.json': `${JSON.stringify(ASSUMPTIONS)}\n`,
      '.qgate/registers/decisions.json': `${JSON.stringify(DECISIONS)}\n`,
    },
    expect: 'PASS',
  },
  {
    kind: 'equivalent',
    id: 'registers-equivalent',
    gate: 'L0.registers',
    description: '同一份登记从裸数组改成 {entries:[…]} 并缩进排版 → 仍须 PASS',
    files: {
      'docs/prd.md': '# prd\n',
      '.qgate/registers/assumptions.json': `${JSON.stringify({ entries: ASSUMPTIONS }, null, 2)}\n`,
      '.qgate/registers/decisions.json': `${JSON.stringify({ entries: DECISIONS }, null, 2)}\n`,
    },
    expect: 'PASS',
  },
  // ── L0.requirement-trace ──
  {
    kind: 'fault',
    id: 'requirement-trace-missing',
    gate: 'L0.requirement-trace',
    description: '无 requirements.json → 必须非 PASS（追溯不能空过）',
    files: {},
    expectNonPass: true,
  },
  {
    kind: 'baseline',
    id: 'requirement-trace-baseline',
    gate: 'L0.requirement-trace',
    description: '需求、代码文件、已通过的验证门、需求文档四处都能对上 → 必须 PASS',
    files: { ...TRACE_FILES, '.qgate/registers/requirements.json': `${JSON.stringify(REQUIREMENTS)}\n` },
    pre: TRACE_PRE,
    expect: 'PASS',
  },
  {
    kind: 'equivalent',
    id: 'requirement-trace-equivalent',
    gate: 'L0.requirement-trace',
    description: '同一份需求追溯改成缩进排版 → 仍须 PASS',
    files: { ...TRACE_FILES, '.qgate/registers/requirements.json': `${JSON.stringify(REQUIREMENTS, null, 4)}\n` },
    pre: TRACE_PRE,
    expect: 'PASS',
  },
]

export function parseVerdict(output, gate) {
  const esc = gate.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const m = new RegExp(`${esc}:\\s*(PASS|FAIL|CONDITIONAL|INCONCLUSIVE|WAIVED|NOT_APPLICABLE)`).exec(output)
  return m ? m[1] : 'UNKNOWN'
}

// cli 可注入：测试用它验证「qgate CLI 未构建」的退出码，不靠改仓库文件。
export function runCase(testCase, cli = CLI) {
  const dir = mkdtempSync(join(tmpdir(), 'qgate-mutation-'))
  try {
    mkdirSync(join(dir, '.qgate'), { recursive: true })
    for (const [rel, content] of Object.entries(testCase.files ?? {})) {
      mkdirSync(join(dir, rel, '..'), { recursive: true })
      writeFileSync(join(dir, rel), content)
    }
    const invoke = (gate, changed) => {
      const args = [cli, 'run', gate, '--trigger', 'task_close', '--include-disabled']
      if (changed) args.push('--changed', changed)
      const res = spawnSync(process.execPath, args, { cwd: dir, encoding: 'utf8', timeout: 60_000 })
      return `${res.stdout ?? ''}\n${res.stderr ?? ''}`
    }
    if (testCase.pre) invoke(testCase.pre[0], testCase.pre[1])
    const output = invoke(testCase.gate, testCase.changed)
    const verdict = parseVerdict(output, testCase.gate)
    const detected = testCase.expectNonPass ? verdict !== 'PASS' && verdict !== 'UNKNOWN' : verdict === testCase.expect
    return {
      id: testCase.id,
      kind: testCase.kind,
      gate: testCase.gate,
      verdict,
      expected: testCase.expect ?? 'non-PASS',
      detected,
      output: output.slice(-800),
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// 按门汇总三类探针。fault.ok 在基线不绿时不代表检出了缺陷：恒红的门对任何缺陷都「检出」。
export function summarize(results) {
  const byGate = new Map()
  for (const r of results) {
    if (!byGate.has(r.gate)) {
      byGate.set(r.gate, { gate: r.gate, fault: { ok: 0, total: 0 }, baseline: { ok: 0, total: 0 }, equivalent: { ok: 0, total: 0 } })
    }
    const g = byGate.get(r.gate)
    g[r.kind].total += 1
    if (r.detected) g[r.kind].ok += 1
  }
  return [...byGate.values()].map((g) => {
    const controlsPass = g.baseline.total > 0 && g.equivalent.total > 0
      && g.baseline.ok === g.baseline.total && g.equivalent.ok === g.equivalent.total
    return {
      ...g,
      // 空检：基线没绿（含没配基线），该门的缺陷检出不能当有效证据
      vacuous: !(g.baseline.total > 0 && g.baseline.ok === g.baseline.total),
      effective: controlsPass && g.fault.ok === g.fault.total,
    }
  })
}

const cell = (c) => `${c.ok}/${c.total}`

// 一轮是否达标：完整一轮按门判有效；只选了部分探针时只看所选探针是否达标。
export function roundOk(results, complete) {
  return complete ? summarize(results).every((g) => g.effective) : results.every((r) => r.detected)
}

function main(argv = process.argv.slice(2), out = process.stdout, err = process.stderr, cli = CLI) {
  if (argv.includes('--help') || argv.includes('-h')) {
    out.write(`usage: node scripts/mutation-probe.mjs [--case <id>] [--json] [--record]\ncases:\n${CASES.map((c) => `  ${c.id} (${c.kind}): ${c.description}`).join('\n')}\n`)
    return 0
  }
  const caseIdx = argv.indexOf('--case')
  const only = caseIdx >= 0 ? argv[caseIdx + 1] : undefined
  const selected = only ? CASES.filter((c) => c.id === only) : CASES
  if (selected.length === 0) {
    err.write(`mutation-probe: unknown case: ${only}\n`)
    return 2
  }
  if (!existsSync(cli)) {
    err.write(`mutation-probe: qgate CLI not built: ${cli} — run 'npm run qgate:build' first\n`)
    return 2
  }
  const results = selected.map((c) => runCase(c, cli))
  const complete = only === undefined
  const gates = summarize(results)
  if (argv.includes('--record')) {
    const ts = new Date().toISOString()
    for (const r of results) appendFileSync(RECORD, `${JSON.stringify({ ts, ...r, output: undefined })}\n`)
  }
  const ok = roundOk(results, complete)
  if (argv.includes('--json')) {
    out.write(`${JSON.stringify({ complete, ok, gates, results }, null, 2)}\n`)
  } else {
    for (const r of results) out.write(`${r.detected ? '✓' : '✗'} ${r.kind.padEnd(10)} ${r.id}: verdict=${r.verdict} expected=${r.expected}\n`)
    for (const g of gates) {
      const state = g.vacuous ? '空检（基线没绿，缺陷检出不计）' : g.effective ? '有效' : '未达标'
      out.write(`门 ${g.gate}：缺陷检出 ${cell(g.fault)} · 基线绿 ${cell(g.baseline)} · 等价改写绿 ${cell(g.equivalent)} · ${state}\n`)
    }
    if (!complete) out.write('（只跑了所选探针，未按门判有效；不带 --case 才是完整一轮）\n')
  }
  return ok ? 0 : 1
}

if (isDirectRun(import.meta.url)) {
  process.exit(main())
}

export { main }
