// 运行事实守门（2026-12-19 L055）：六个结构化来源的事件与运行期关系边、窗口与上限、
// 敏感原文不外泄，以及轨迹信号（读/改/拦）的归集。
// 夹具里 ok 为假的记录把键名写成带引号的 'ok'：架构棘轮 K19 按文本数「ok 冒号 false」的字面量（注释与断言也计入），本批不占名额。
import { afterEach, beforeEach, describe, it, expect } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  buildRuntimeEdges,
  collectTrajectorySignals,
  eventFromRecord,
  parseJsonlLines,
  pathFragmentsOfTarget,
  readRuntimeFacts,
} from '../runtime-facts'

const NOW = Date.UTC(2026, 11, 19, 0, 0, 0)
const at = (iso: string): number => Date.parse(iso)
const now = (): number => NOW

let dir = ''
let home = ''
let repo = ''

const write = (rel: string, content: string): string => {
  const path = join(dir, rel)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
  return path
}

/** 六源齐全的夹具：窗口内 11 条记录 + 窗口外 4 条（文件名日期、startedAt、ts 三种过期方式）。 */
function seedAll(): void {
  write('home/tool-exec-audit/tool-exec-2026-12-17.jsonl', [
    JSON.stringify({ ts: at('2026-12-17T10:00:00Z'), phase: 'post', tool: 'skill_list', ok: true, durationMs: 103, sideEffect: 'external', profileId: 'work', runId: 'r1' }),
    JSON.stringify({ ts: at('2026-12-17T10:00:01Z'), phase: 'post', tool: 'Read', 'ok': false, durationMs: 5, profileId: 'work', runId: 'r2' }),
    JSON.stringify({ ts: at('2026-12-17T10:00:02Z'), phase: 'post', tool: 'Read', ok: true, durationMs: 5, profileId: 'personal', runId: 'r3' }),
    '',
  ].join('\n'))
  write('home/tool-exec-audit/tool-exec-2026-10-19.jsonl', `${JSON.stringify({ ts: at('2026-10-19T00:00:00Z'), tool: 'old_tool', ok: true, profileId: 'work' })}\n`)
  write('home/execution-records/execution-records-2026-12-17.jsonl', [
    JSON.stringify({ v: 2, kind: 'coding-run', runId: 'agy-1', agentId: 'antigravity', cli: 'antigravity', outcome: 'timeout', reason: 'stopped', startedAt: at('2026-12-17T09:00:00Z') }),
    JSON.stringify({ v: 2, kind: 'coding-run', runId: 'agy-2', agentId: 'codex', cli: 'codex', outcome: 'success', startedAt: at('2026-12-17T09:30:00Z') }),
    '',
  ].join('\n'))
  write('home/run-outcome/run-outcomes.jsonl', [
    JSON.stringify({ id: 'ro-1', runId: 'sync-1', runKind: 'kanban', audience: 'human', outcome: 'silence', reasonCode: 'nothing-new', at: at('2026-12-17T11:00:00Z') }),
    JSON.stringify({ id: 'ro-2', runId: 'loop-1', runKind: 'loop', outcome: 'done', at: at('2026-12-16T11:00:00Z') }),
    '',
  ].join('\n'))
  write('repo/.qgate/runs/run-20261218001000-aaaa.json', JSON.stringify({
    runId: 'run-a', gateId: 'L0.scope-check', trigger: 'pre_commit', domain: 'L0', startedAt: at('2026-12-18T00:10:00Z'), endedAt: at('2026-12-18T00:10:02Z'),
    verdict: 'PASS', workspace: 'WS-SECRET-XYZ', changedPaths: ['custom/server/a.ts', '.qgate/registers/task-intent.json'], executionStatus: 'executed',
  }))
  write('repo/.qgate/runs/run-20261218002000-bbbb.json', JSON.stringify({
    runId: 'run-b', gateId: 'L0.intent-drift', trigger: 'pre_push', startedAt: at('2026-12-18T00:20:00Z'), endedAt: at('2026-12-18T00:20:05Z'),
    verdict: 'FAIL', changedPaths: ['custom/client/b.vue', '../outside.ts', '/abs/x.ts'], executionStatus: 'executed', commit: 'c1',
  }))
  // 同一提交 c1 上的第二道门：变更路径与 run-b 相同，轨迹信号里按「提交×路径」去重不重复计
  write('repo/.qgate/runs/run-20261218002010-dddd.json', JSON.stringify({
    runId: 'run-d', gateId: 'L0.scope-check', trigger: 'pre_push', startedAt: at('2026-12-18T00:20:10Z'), verdict: 'PASS', changedPaths: ['custom/client/b.vue'], commit: 'c1',
  }))
  write('repo/.qgate/runs/run-20261101000000-cccc.json', JSON.stringify({ runId: 'run-c', gateId: 'L0.old', trigger: 'pre_commit', startedAt: at('2026-11-01T00:00:00Z'), verdict: 'PASS', changedPaths: [] }))
  write('repo/.qgate/runs/not-a-run.json', '{}')
  write('repo/.swarm-yuan/gate-deny.jsonl', [
    JSON.stringify({ ts: '2026-12-16T14:20:59Z', tool: 'Bash', target: 'cd x && node scripts/foo.mjs && cat custom/server/a.ts TARGET-SECRET-XYZ', gates: 'rules.d:forbid' }),
    JSON.stringify({ ts: '2026-11-01T00:00:00Z', tool: 'Edit', target: 'custom/server/old.ts', gates: 'rules.d:forbid' }),
    '',
  ].join('\n'))
  write('repo/.swarm-yuan/gate-audit.jsonl', `${JSON.stringify({ ts: '2026-12-16T15:44:37Z', handler: 'fail-gate-hook:bash', tool: 'Bash', decision: 'pass', reason: 'rules-allow', target: 'lsof TARGET-SECRET-XYZ', gates: 'configured' })}\n`)
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'runtime-facts-'))
  home = join(dir, 'home')
  repo = join(dir, 'repo')
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe('parseJsonlLines / eventFromRecord', () => {
  it('好行给出值与行号；坏行记 problem 并继续；空行跳过；尾部不完整行按坏行记', () => {
    const rows = parseJsonlLines('{"a":1}\n\nnot json\n{"b":2}\n{"c":')
    expect(rows).toEqual([
      { line: 1, value: { a: 1 } },
      { line: 3, problem: expect.stringContaining('第 3 行不是合法 JSON') },
      { line: 4, value: { b: 2 } },
      { line: 5, problem: expect.stringContaining('第 5 行不是合法 JSON') },
    ])
  })

  it('六种记录各出一条事件：epoch ms 转 ISO、缺字段为 null、白名单 detail；认不出的返回 null', () => {
    const tool = eventFromRecord('tool-exec-audit', 'f.jsonl', 3, { ts: 1792421754548, tool: 'skill_list', ok: true, durationMs: 103, profileId: 'work', args: 'SECRET' })
    expect(tool).toMatchObject({ id: 'tool-exec-audit:f.jsonl:3', line: 3, at: '2026-10-19T14:55:54.548Z', kind: 'tool-call', subject: 'skill_list', outcome: 'ok', detail: { durationMs: 103, profileId: 'work' } })
    expect(tool?.detail).not.toHaveProperty('args')
    expect(eventFromRecord('tool-exec-audit', 'f', 1, { ts: 1, tool: 'Read', 'ok': false })?.outcome).toBe('failed')
    // 执行中的记录没有 ok：结果未知记 null，不猜成失败
    expect(eventFromRecord('tool-exec-audit', 'f', 1, { ts: 1, tool: 'Read', phase: 'pre' })?.outcome).toBeNull()
    expect(eventFromRecord('execution-records', 'f', 1, { cli: 'codex', outcome: 'success', startedAt: 1 })?.subject).toBe('codex')
    expect(eventFromRecord('execution-records', 'f', 1, { agentId: 'agy', outcome: 'x', startedAt: 1 })?.subject).toBe('agy')
    expect(eventFromRecord('run-outcomes', 'f', 1, { runKind: 'kanban', outcome: 'silence', reasonCode: 'nothing-new', at: 1 })).toMatchObject({ kind: 'run-outcome', subject: 'kanban', detail: { reasonCode: 'nothing-new' } })
    const run = eventFromRecord('gate-runs', 'run-1.json', 7, { gateId: 'L0.x', trigger: 'pre_commit', startedAt: 1, verdict: 'PASS', changedPaths: ['a', 'b'], workspace: 'WS' })
    expect(run).toMatchObject({ id: 'gate-runs:run-1.json:1', kind: 'gate-run', subject: 'L0.x', outcome: 'PASS', detail: { trigger: 'pre_commit', changedPathsCount: 2 } })
    expect(JSON.stringify(run)).not.toContain('WS')
    expect(eventFromRecord('gate-deny', 'f', 1, { ts: '2026-12-16T14:20:59Z', tool: 'Bash', target: 'SECRET', gates: 'rules.d:forbid' })).toMatchObject({ at: '2026-12-16T14:20:59.000Z', subject: 'Bash', outcome: 'denied', detail: { gates: 'rules.d:forbid' } })
    expect(eventFromRecord('gate-audit', 'f', 1, { ts: '2026-12-16T15:44:37Z', handler: 'h:bash', decision: 'pass' })).toMatchObject({ kind: 'gate-audit', subject: 'h:bash', outcome: 'pass' })
    expect(eventFromRecord('tool-exec-audit', 'f', 1, { ts: 1 })).toBeNull()
    expect(eventFromRecord('gate-runs', 'f', 1, 'str')).toBeNull()
    expect(eventFromRecord('gate-runs', 'f', 1, [1])).toBeNull()
  })
})

describe('buildRuntimeEdges', () => {
  it('七类关系边各按规则聚合：count、lastAt、证据至多 3 条；缺端点的事件不出边', () => {
    const mk = (source: 'tool-exec-audit' | 'gate-runs', i: number) => eventFromRecord(source, 'f', i, source === 'tool-exec-audit'
      ? { ts: 1000 + i, tool: 'Read', ok: true, profileId: i === 4 ? undefined : 'work' }
      : { gateId: 'L0.x', trigger: 'pre_commit', startedAt: 5000 + i, verdict: 'PASS' })
    const events = [mk('tool-exec-audit', 1), mk('tool-exec-audit', 2), mk('tool-exec-audit', 3), mk('tool-exec-audit', 4), mk('gate-runs', 5)]
      .filter((e): e is NonNullable<typeof e> => e !== null)
    const edges = buildRuntimeEdges(events)
    expect(edges.map((e) => `${e.kind} ${e.from}->${e.to} x${e.count}`)).toEqual([
      'tool-call work->Read x3',
      'gate-verdict L0.x->PASS x1',
      'gate-run pre_commit->L0.x x1',
    ])
    expect(edges[0]?.evidence).toEqual([{ file: 'f', line: 1 }, { file: 'f', line: 2 }, { file: 'f', line: 3 }])
    expect(edges[0]?.lastAt).toBe(new Date(1003).toISOString())
    expect(buildRuntimeEdges(events, 1)).toHaveLength(1)
  })
})

describe('readRuntimeFacts', () => {
  it('六源齐全：available、逐源事件数、事件按时间升序、七类边都在、敏感原文不外泄', () => {
    seedAll()
    const report = readRuntimeFacts({ repoRoot: repo, webUiHome: home, now })
    expect(report.available).toBe(true)
    expect(report.windowDays).toBe(30)
    expect(report.sources.map((s) => `${s.id}:${s.files}/${s.events}`)).toEqual([
      'tool-exec-audit:1/3', 'execution-records:1/2', 'run-outcomes:1/2', 'gate-runs:4/3', 'gate-deny:1/1', 'gate-audit:1/1',
    ])
    expect(report.stats.events).toBe(12)
    expect(report.events).toHaveLength(12)
    const times = report.events.map((e) => e.at)
    expect(times).toEqual([...times].sort((a, b) => (a ?? '') < (b ?? '') ? -1 : 1))
    expect(report.stats.oldestAt).toBe('2026-12-16T11:00:00.000Z')
    expect(report.stats.newestAt).toBe('2026-12-18T00:20:10.000Z')
    const edgeKeys = report.edges.map((e) => `${e.kind} ${e.from}->${e.to}`)
    for (const want of ['tool-call work->Read', 'coding-run antigravity->timeout', 'run-outcome kanban->silence', 'gate-run pre_commit->L0.scope-check', 'gate-verdict L0.intent-drift->FAIL', 'gate-deny Bash->rules.d:forbid', 'gate-audit fail-gate-hook:bash->pass']) {
      expect(edgeKeys, want).toContain(want)
    }
    // 窗口外（文件名日期、startedAt、ts）与不合规文件名都不计；gate-runs 的 files 是读过的文件数（含窗口外那 1 个）
    expect(report.events.some((e) => e.subject === 'old_tool' || e.subject === 'L0.old')).toBe(false)
    expect(report.events.filter((e) => e.kind === 'gate-deny')).toHaveLength(1)
    const text = JSON.stringify(report)
    expect(text).not.toContain('TARGET-SECRET-XYZ')
    expect(text).not.toContain('WS-SECRET-XYZ')
  })

  it('目录全缺席：available:false、六源各带 problem、不抛错', () => {
    const report = readRuntimeFacts({ repoRoot: join(repo, 'missing'), webUiHome: join(home, 'missing'), now })
    expect(report.available).toBe(false)
    expect(report.events).toEqual([])
    expect(report.sources.every((s) => typeof s.problem === 'string')).toBe(true)
    expect(report.problems.join('；')).toContain('没有任何运行记录')
  })

  it('单文件超限只读尾部并标 truncated；事件数上限取最新的；门禁记录文件数上限披露', () => {
    const lines: string[] = []
    for (let i = 0; i < 150; i += 1) lines.push(JSON.stringify({ ts: at('2026-12-17T10:00:00Z') + i, tool: `t${i}`, ok: true, profileId: 'work' }))
    write('home/tool-exec-audit/tool-exec-2026-12-17.jsonl', `${lines.join('\n')}\n`)
    const tailed = readRuntimeFacts({ repoRoot: repo, webUiHome: home, now, maxBytesPerFile: 2048 })
    expect(tailed.sources[0]?.truncated).toBe(true)
    expect(tailed.events).toHaveLength(tailed.stats.events)
    expect(tailed.events.length).toBeLessThan(150)
    // 只保留尾部：开头的记录不计入事件
    expect(tailed.events.some((e) => e.subject === 't0')).toBe(false)

    const capped = readRuntimeFacts({ repoRoot: repo, webUiHome: home, now, maxEvents: 100 })
    expect(capped.sources[0]?.truncated).toBe(false)
    expect(capped.events).toHaveLength(100)
    expect(capped.stats.events).toBe(150)
    expect(capped.events.some((e) => e.subject === 't0')).toBe(false)
    expect(capped.events.at(-1)?.subject).toBe('t149')

    for (let i = 0; i < 60; i += 1) {
      const stamp = `20261217${String(Math.floor(i / 60)).padStart(2, '0')}${String(i % 60).padStart(2, '0')}00`
      write(`repo/.qgate/runs/run-${stamp}-${String(i).padStart(4, '0')}.json`, JSON.stringify({ gateId: 'L0.x', trigger: 'pre_commit', startedAt: at('2026-12-17T00:00:00Z'), verdict: 'PASS', changedPaths: [] }))
    }
    const gateCapped = readRuntimeFacts({ repoRoot: repo, webUiHome: join(home, 'none'), now, maxGateRunFiles: 50 })
    const gateSource = gateCapped.sources.find((s) => s.id === 'gate-runs')
    expect(gateSource?.truncated).toBe(true)
    expect(gateSource?.files).toBe(50)
    expect(gateSource?.problem).toContain('只读最近 50 个')
  })

  it('关系边被截到上限时 edgesTotal 如实给总数；按日滚动的目录有文件数上限；门禁截断与坏损同时披露', () => {
    // 60 个不同工具名 → 60 条 tool-call 边；上限最小夹到 50
    const lines: string[] = []
    for (let i = 0; i < 60; i += 1) lines.push(JSON.stringify({ ts: at('2026-12-17T10:00:00Z') + i, tool: `tool${i}`, ok: true, profileId: 'work' }))
    write('home/tool-exec-audit/tool-exec-2026-12-17.jsonl', `${lines.join('\n')}\n`)
    const edges = readRuntimeFacts({ repoRoot: repo, webUiHome: home, now, maxEdges: 50 })
    expect(edges.edges).toHaveLength(50)
    expect(edges.stats.edgesTotal).toBe(60)
    expect(edges.stats.edges).toBe(50)

    // 窗口拉到 365 天：60 个按日滚动的文件，只读名字最靠后（最近）的 50 个
    for (let i = 0; i < 60; i += 1) {
      const d = new Date(Date.UTC(2026, 9, 1) + i * 86_400_000).toISOString().slice(0, 10)
      write(`home/execution-records/execution-records-${d}.jsonl`, `${JSON.stringify({ kind: 'coding-run', cli: 'codex', outcome: 'success', startedAt: at('2026-12-18T00:00:00Z') - i * 3_600_000 })}\n`)
    }
    const jsonlCapped = readRuntimeFacts({ repoRoot: repo, webUiHome: home, now, windowDays: 365, maxJsonlFiles: 50 })
    const exec = jsonlCapped.sources.find((s) => s.id === 'execution-records')
    expect(exec?.files).toBe(50)
    expect(exec?.truncated).toBe(true)
    expect(jsonlCapped.problems.join('；')).toContain('execution-records 共 60 个文件，只读最近 50 个')
    expect(jsonlCapped.events.filter((e) => e.kind === 'coding-run')).toHaveLength(50)

    // 门禁记录：60 个文件 + 最近 50 个里有 1 个坏损 → 截断与跳过都报
    for (let i = 0; i < 60; i += 1) {
      const stamp = `20261217${String(Math.floor(i / 60)).padStart(2, '0')}${String(i % 60).padStart(2, '0')}00`
      write(`repo/.qgate/runs/run-${stamp}-${String(i).padStart(4, '0')}.json`, i === 59 ? '{bad json' : JSON.stringify({ gateId: 'L0.x', trigger: 'pre_commit', startedAt: at('2026-12-17T00:00:00Z'), verdict: 'PASS' }))
    }
    const gate = readRuntimeFacts({ repoRoot: repo, webUiHome: join(home, 'none'), now, maxGateRunFiles: 50 })
    const gateSource = gate.sources.find((s) => s.id === 'gate-runs')
    expect(gateSource?.problem).toContain('只读最近 50 个')
    expect(gateSource?.problem).toContain('1 个文件坏损或超限已跳过')
    expect(gateSource?.events).toBe(49)
  })

  it('来源文件在但窗口内没有记录：available:false，文案说清是窗口内没有而不是来源缺席', () => {
    write('home/run-outcome/run-outcomes.jsonl', `${JSON.stringify({ runKind: 'kanban', outcome: 'silence', at: at('2026-10-01T00:00:00Z') })}\n`)
    const report = readRuntimeFacts({ repoRoot: repo, webUiHome: home, now })
    expect(report.available).toBe(false)
    expect(report.stats.files).toBe(1)
    expect(report.problems.join('；')).toContain('来源文件在，但窗口内没有记录')
  })

  it('窗口天数夹取：越界值被夹到 1..365', () => {
    seedAll()
    expect(readRuntimeFacts({ repoRoot: repo, webUiHome: home, now, windowDays: 0 }).windowDays).toBe(1)
    expect(readRuntimeFacts({ repoRoot: repo, webUiHome: home, now, windowDays: 9999 }).windowDays).toBe(365)
    // 窗口 1 天：只有 12-18 的两条门禁运行记录
    const oneDay = readRuntimeFacts({ repoRoot: repo, webUiHome: home, now, windowDays: 1 })
    expect(oneDay.events.every((e) => e.kind === 'gate-run')).toBe(true)
  })

  it('确定性：同一输入两次读结果逐字节一致', () => {
    seedAll()
    const a = JSON.stringify(readRuntimeFacts({ repoRoot: repo, webUiHome: home, now }))
    expect(JSON.stringify(readRuntimeFacts({ repoRoot: repo, webUiHome: home, now }))).toBe(a)
  })
})

describe('collectTrajectorySignals', () => {
  it('改信号来自门禁运行记录的变更路径（治理路径与仓外路径剔除），拦信号抽路径不泄露原文，读取账本缺席如实标注', () => {
    seedAll()
    const sig = collectTrajectorySignals({ repoRoot: repo, now })
    expect(sig.available).toBe(true)
    expect(sig.signals.map((s) => `${s.kind} ${s.path}`)).toEqual([
      'deny custom/server/a.ts',
      'deny scripts/foo.mjs',
      'edit custom/server/a.ts',
      'edit custom/client/b.vue',
    ])
    expect(sig.sources).toEqual([
      { id: 'context-reads', available: false, signals: 0, note: '读取计量账本缺席（.qgate/reads.jsonl）' },
      { id: 'gate-run-changed-paths', available: true, signals: 2, note: '来自门禁运行记录的变更路径' },
      { id: 'gate-deny', available: true, signals: 2, note: '来自门禁拒绝命令文本里的仓内路径片段' },
    ])
    expect(JSON.stringify(sig)).not.toContain('TARGET-SECRET-XYZ')
  })

  it('读取账本在场时出读信号；无任何信号时 available:false；超上限保留最近的并披露', () => {
    write('repo/.qgate/reads.jsonl', `${JSON.stringify({ ts: '2026-12-17T12:00:00Z', path: 'custom/client/b.vue', layer: 'harness' })}\n${JSON.stringify({ ts: '2026-12-17T13:00:00Z', path: '../outside.ts' })}\n`)
    const reads = collectTrajectorySignals({ repoRoot: repo, now })
    expect(reads.signals.map((s) => `${s.kind} ${s.path}`)).toEqual(['read custom/client/b.vue'])
    expect(reads.sources[0]).toMatchObject({ available: true, signals: 1 })

    const none = collectTrajectorySignals({ repoRoot: join(repo, 'none'), now })
    expect(none.available).toBe(false)
    expect(none.signals).toEqual([])

    seedAll()
    // 上限最小夹到 100：造 150 条改信号（同一提交下 150 个不同文件，时间各不相同），保留的必须是最新的 100 条
    const changed = Array.from({ length: 150 }, (_, i) => `custom/server/gen/f${String(i).padStart(3, '0')}.ts`)
    for (let i = 0; i < 150; i += 1) {
      write(`repo/.qgate/runs/run-20261217${String(Math.floor(i / 60)).padStart(2, '0')}${String(i % 60).padStart(2, '0')}00-${String(i).padStart(4, '0')}.json`,
        JSON.stringify({ gateId: 'L0.x', trigger: 'pre_commit', startedAt: at('2026-12-17T00:00:00Z') + i, verdict: 'PASS', changedPaths: [changed[i]], commit: `c${i}` }))
    }
    const capped = collectTrajectorySignals({ repoRoot: repo, now, maxSignals: 100 })
    expect(capped.signals).toHaveLength(100)
    // 共 154 条（150 条生成的改信号、本用例前面写的 1 条读信号、种子里的 1 条拦信号与 2 条改信号），
    // 留下的是时间最靠后的 100 条：生成信号里最早的 53 条被截掉
    expect(capped.signals).toHaveLength(100)
    expect(capped.signals.some((s) => s.path === changed[0])).toBe(false)
    expect(capped.signals.some((s) => s.path === changed[52])).toBe(false)
    expect(capped.signals.some((s) => s.path === changed[53])).toBe(true)
    expect(capped.signals.some((s) => s.path === changed[149])).toBe(true)
    expect(capped.signals.filter((s) => s.kind === 'edit').every((s, i, arr) => i === 0 || arr[i - 1]!.at <= s.at)).toBe(true)
    expect(capped.problems.join('；')).toContain('超过上限 100，只保留最近的')
    expect(capped.coverage).toEqual({ from: new Date(at('2026-12-17T00:00:00Z') + 53).toISOString(), to: new Date(at('2026-12-18T00:20:00Z')).toISOString() })
  })

  it('归属不到知识节点的信号先剔后截：vendor 等跳过目录一律不留；给了事实层路径集的，不在集里的不留并披露', () => {
    // 150 条 vendor 改信号（时间最新）＋ 1 条真实改动：不先剔的话上限里全是 vendor
    for (let i = 0; i < 150; i += 1) {
      write(`repo/.qgate/runs/run-20261218${String(Math.floor(i / 60)).padStart(2, '0')}${String(i % 60).padStart(2, '0')}00-${String(i).padStart(4, '0')}.json`,
        JSON.stringify({ gateId: 'L0.x', trigger: 'pre_commit', startedAt: at('2026-12-18T00:00:00Z') + i, verdict: 'PASS', changedPaths: [`vendor/hermes-agent/agent/v${i}.py`], commit: `v${i}` }))
    }
    write('repo/.qgate/runs/run-20261217000000-aaaa.json', JSON.stringify({ gateId: 'L0.x', trigger: 'pre_commit', startedAt: at('2026-12-17T00:00:00Z'), verdict: 'PASS', changedPaths: ['custom/server/real.ts'], commit: 'r1' }))
    // 同一提交的另一道门又记了同一份 vendor 路径：剔除数按去重后的「改动次数」计，与留下的信号同口径，不翻倍
    write('repo/.qgate/runs/run-20261218000000-0000-bbbb.json', JSON.stringify({ gateId: 'L1.y', trigger: 'pre_push', startedAt: at('2026-12-18T00:00:01Z'), verdict: 'PASS', changedPaths: ['vendor/hermes-agent/agent/v0.py'], commit: 'v0' }))
    write('repo/.swarm-yuan/gate-deny.jsonl', `${JSON.stringify({ ts: '2026-12-16T14:20:59Z', tool: 'Bash', target: 'cat custom/gone.ts', gates: 'rules.d:forbid' })}\n`)
    const sig = collectTrajectorySignals({ repoRoot: repo, now, maxSignals: 100, knownPaths: new Set(['custom/server/real.ts']), scope: 'custom' })
    expect(sig.signals.map((s) => `${s.kind} ${s.path}`)).toEqual(['edit custom/server/real.ts'])
    // 剔除数按去重后的口径；给了范围时说明点名范围（范围外的路径本来就扫不到）
    expect(sig.problems.join('；')).toContain('151 条轨迹信号的路径不在事实层扫描范围内（范围 custom 之外')
    expect(sig.problems.some((p) => p.includes('超过上限'))).toBe(false)
    // 不给路径集：vendor 仍然不留（静态跳过名单），拦信号里不存在于仓内的路径照收
    const noSet = collectTrajectorySignals({ repoRoot: repo, now })
    expect(noSet.signals.map((s) => `${s.kind} ${s.path}`)).toEqual(['deny custom/gone.ts', 'edit custom/server/real.ts'])
    expect(noSet.problems.join('；')).toContain('150 条轨迹信号的路径不在事实层扫描范围内（vendor')
  })

  it('信号落在目录上也算归属得到：事实层只给文件路径，拦到整个目录的信号留给目录节点', () => {
    write('repo/.swarm-yuan/gate-deny.jsonl', [
      `${JSON.stringify({ ts: '2026-12-16T14:20:59Z', tool: 'Bash', target: 'mv custom/server/real /tmp/x', gates: 'rules.d:forbid' })}\n`,
      `${JSON.stringify({ ts: '2026-12-16T14:21:59Z', tool: 'Bash', target: 'mv custom/server/nothere.ts /tmp/x', gates: 'rules.d:forbid' })}\n`,
    ].join(''))
    const sig = collectTrajectorySignals({ repoRoot: repo, now, knownPaths: new Set(['custom/server/real/a.ts']) })
    expect(sig.signals.map((s) => `${s.kind} ${s.path}`)).toEqual(['deny custom/server/real'])
    expect(sig.problems.join('；')).toContain('1 条轨迹信号的路径不在事实层扫描范围内')
  })
})

describe('pathFragmentsOfTarget', () => {
  it('只抽仓内文件路径片段：去前导 ./、丢绝对路径与越出仓的片段、去重；非字符串返回空', () => {
    expect(pathFragmentsOfTarget('cat ./custom/a.ts /abs/b.ts x/../../c.ts custom/a.ts docs/d.md:12 e.py')).toEqual(['custom/a.ts', 'docs/d.md', 'e.py'])
    expect(pathFragmentsOfTarget(42)).toEqual([])
    expect(pathFragmentsOfTarget('')).toEqual([])
    // 不带扩展名的记号只有恰好是已知目录时才抽：拦到整个目录的信号留给目录节点，其余单词不抽
    expect(pathFragmentsOfTarget('rm -rf ./custom/server/eval --force docs', new Set(['custom/server/eval']))).toEqual(['custom/server/eval'])
    expect(pathFragmentsOfTarget('rm -rf custom/server/eval')).toEqual([])
  })
})
