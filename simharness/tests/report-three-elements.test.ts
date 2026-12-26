import { describe, it, beforeAll, expect } from 'vitest'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync, readFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// 报告三要素守门（2026-10-10 改造轮）：①PART1 治理有效性实测统计表实算（旧版空标题根治）
// ②关键技术规范参数卡（spec-params.env 单一事实源）③问题单表频次+级别列
// ④RACI 时序去重（PART1 精简、PART2 全量）⑤双闭合/ guide 双嵌套结构 bug 修复。
// 夹具内嵌自持（run12 形态——jargon 门禁阈值前的轮次，不依赖在架轮次与词表路径）。
// 2026-10-18 隔离根治：夹具落临时目录——此前在 tests/fixtures/ 就地重建，每次跑
// 套件都改写已提交基线（state.env 时间戳+final-report.html 再生），工作树常脏有
// 误提交漂移风险（docs/2026-10-16-simroot-internalization.md §33 搅动件实录）。
const HARNESS = join(__dirname, '..')
const FIX = mkdtempSync(join(tmpdir(), 'report-three-elements-'))
const NOW = Math.floor(Date.now() / 1000)

beforeAll(() => {
  const run = '20261009-v8-run12'
  const ev = join(FIX, 'runs', run, 'evidence')
  mkdirSync(ev, { recursive: true })
  writeFileSync(join(FIX, 'runs', run, 'state.env'),
    `run_started_at=${NOW - 3600}\ng1_frozen=${NOW - 3500}\ng2_arch_pass=${NOW - 3400}\n` +
    `g3_code_pass=${NOW - 3000}\ng4_pass=${NOW - 2500}\ng5_ready=${NOW - 2000}\nretro_done=${NOW - 100}\n` +
    `smoke_done=1\ndevimpl_done=1\ndefect_done=1\ntestpass_done=1\nready_done=1\nrelease_done=1\nuat_done=1\nreport_done=${NOW}\n`, 'utf8')
  // 频次可断言：同一唯一键 g5-ready-fail·harness 出现 3 次（gate-breaker 类高频键的最小化）
  writeFileSync(join(ev, 'issues.log'), [
    `ISSUE|g5-ready-fail|harness|第一次打回`,
    `ISSUE|g5-ready-fail|harness|第二次打回`,
    `ISSUE|g5-ready-fail|harness|第三次打回`,
    `ISSUE|frame-capture-failed|step22|帧缺失`,
    `ISSUE|capacity-queue-drop|devimpl|丢件`,
    `DISP|g5-ready-fail|harness|已修：修复锚点 abc1234`,
    `DISP|frame-capture-failed|step22|观察`,
    `DISP|capacity-queue-drop|devimpl|已修：并发定标 30`,
  ].join('\n'), 'utf8')
  writeFileSync(join(ev, 'simulation-report.html'),
    '<html><head><style>.x{}</style></head><body>' +
    '<nav class="sidebar"><a href="#step1">1</a></nav>' +
    '<main class="main"><h2 class="section-hd" id="ch8-issues">第 8 章 · 问题单终态</h2>' +
    '<table><tr><th>x</th></tr><tr><td>机器明细</td></tr></table>' +
    '<p class="st-story">步叙事一行。</p></main></body></html>', 'utf8')
})

function runMerge(): string {
  const r = spawnSync('python3', [join(HARNESS, 'mux', 'final-report-merge.py'), '--run', '20261009-v8-run12'], {
    encoding: 'utf8', env: { ...process.env, AIPAY_SIM_ROOT: FIX },
  })
  expect(r.status, `merge 失败:\n${r.stderr}`).toBe(0)
  return readFileSync(join(FIX, 'runs/20261009-v8-run12/evidence/final-report.html'), 'utf8')
}

describe('报告三要素·PART1 实测统计表（空标题根治）', () => {
  it('part1-metrics 节含三列实算表：完成度/六闸/台账/帧全部有数', () => {
    const out = runMerge()
    expect(out).toContain('id="part1-metrics"')
    expect(out).toContain('id="metrics-tbl"')
    expect(out).toContain('治理维度')
    expect(out).toContain('26 步 ')
    expect(out).toContain('一次通过 ')
    expect(out).toContain('证据帧')
    expect(out).toContain('口径来源')
    // 空标题病根断言：metrics h2 与第 0 章 h2 之间必须有表格内容，不允许直接相顶
    const metricsAt = out.indexOf('id="part1-metrics"')
    const ch0At = out.indexOf('id="ch0-collab"')
    expect(ch0At).toBeGreaterThan(metricsAt)
    expect(out.slice(metricsAt, ch0At)).toContain('<table')
  })

  it('六闸打回分布来自闸键实查（fixture 三次 g5 打回 → G5×3）', () => {
    const out = runMerge()
    expect(out).toContain('G5×3')
  })

  it('单栅格结构：div 开闭配平且 .layout 在 main 之后才闭合（侧栏贯穿全文）', () => {
    const out = runMerge()
    // PART1 注册串 div 不配平会把 guide/.layout 提前关死——导读块后全程丢侧栏（run20 实录）
    const opens = out.split('<div').length - 1
    const closes = out.split('</div>').length - 1
    expect(closes, `div 不配平：open=${opens} close=${closes}`).toBe(opens)
    // main 必须闭合在 layout 之内：栅格容器包住全部正文（尾部 button/script 在栅格外属模板合法区）
    const layoutOpen = out.indexOf('<div class="layout">')
    const mainClose = out.lastIndexOf('</main>')
    const backTop = out.indexOf('<button id="back-top"')
    expect(layoutOpen).toBeGreaterThan(-1)
    expect(mainClose).toBeGreaterThan(layoutOpen)
    expect(backTop).toBeGreaterThan(mainClose)
  })
})

describe('报告三要素·技术规范参数卡', () => {
  it('spec-params.env 单一事实源：≥18 行四段、关键值在位', () => {
    const env = readFileSync(join(HARNESS, 'mux', 'spec-params.env'), 'utf8')
    const rows = env.split('\n').filter(l => l.trim() && !l.startsWith('#'))
    expect(rows.length).toBeGreaterThanOrEqual(18)
    for (const r of rows) expect(r.split('|')).toHaveLength(4)
    expect(env).toContain(':8801')
    expect(env).toContain(':8802')
    expect(env).toContain('5400s')
    expect(env).toContain('≥8')
  })

  it('PART1 与机器报告侧都挂参数卡（spec_params_html 双消费）', () => {
    const out = runMerge()
    expect(out).toContain('id="spec-params"')
    expect(out).toContain(':8801')
    const genSrc = readFileSync(join(HARNESS, 'mux', 'mx-report-gen.py'), 'utf8')
    expect(genSrc).toContain('spec_params_html()')
  })
})

describe('报告三要素·问题单频次与级别列', () => {
  it('生成器表头五列（频次/级别在位）与级别派生函数在源在位', () => {
    const genSrc = readFileSync(join(HARNESS, 'mux', 'mx-report-gen.py'), 'utf8')
    expect(genSrc).toContain('<th>类型·主体</th><th>频次</th><th>级别</th>')
    expect(genSrc).toContain("def _issue_level(t):")
    expect(genSrc).toContain('colspan="5"')
    // 级别派生与审计闸键正则同源（防两处判定漂移）
    expect(genSrc).toContain("re.match(r'^(g[1-6])[-_]', t)")
  })
})

describe('RACI 时序去重（PART1 精简 / PART2 全量）', () => {
  it('PART1 侧时序=精简视图+指针，不再发全量折叠表', () => {
    const out = runMerge()
    const part1 = out.slice(0, out.indexOf('id="part2"'))
    const part2 = out.slice(out.indexOf('id="part2"'))
    // 本夹具无 scenario.log 且机器报告为手写最小件（无第 0 章）：
    // PART1 侧如实缺位、绝不渲染全量折叠表；PART2 侧不出现精简指针
    expect(part1).toContain('无可解析协作事件')
    expect(part1).not.toContain('展开协作时序全表')
    expect(part2).not.toContain('人读层精简视图')
  })

  it('render_chapter0 compact 参数双向可用（python 直调·带时序数据）', () => {
    const py = [
      'import sys, json, tempfile, pathlib',
      `sys.path.insert(0, ${JSON.stringify(join(HARNESS, 'mux'))})`,
      'from report_narrative import render_chapter0',
      'd = pathlib.Path(tempfile.mkdtemp())',
      "(d / 'scenario.log').write_text(",
      "  '\\n'.join(f'[mux 09:{i:02d}:00] [fanfan] 派发事件锚 $ev{i}' for i in range(50)),",
      "  encoding='utf-8')",
      "full = render_chapter0({}, d, steps_dir=None, compact=False)",
      "slim = render_chapter0({}, d, steps_dir=None, compact=True)",
      "print(json.dumps({'full_tbl': '展开协作时序全表' in full,",
      "  'full_rows': full.count('$ev'), 'slim_pointer': '人读层精简视图' in slim,",
      "  'slim_no_full_tbl': '展开协作时序全表' not in slim, 'slim_rows': slim.count('$ev')}))",
    ].join('\n')
    const r = execFileSync('python3', ['-c', py], { encoding: 'utf8' })
    const parsed = JSON.parse(r.trim().split('\n').pop())
    expect(parsed.full_tbl).toBe(true)          // 全量分支：折叠全表 + 50 行
    expect(parsed.full_rows).toBe(50)
    expect(parsed.slim_pointer).toBe(true)      // 精简分支：指针 + 只保留前 40 行
    expect(parsed.slim_no_full_tbl).toBe(true)
    expect(parsed.slim_rows).toBe(40)
  })
})

describe('合并器结构 bug 修复', () => {
  it('文档单一闭合（双闭合残缺根治）', () => {
    const out = runMerge()
    expect(out.match(/<\/body>/g)?.length).toBe(1)
    expect(out.match(/<\/html>/g)?.length).toBe(1)
    expect(out).not.toContain('</html\n')
  })

  it('part1-top id 唯一（guide 双层嵌套根治）', () => {
    const out = runMerge()
    expect(out.match(/id="part1-top"/g)?.length).toBe(1)
  })
})

describe('观测信号行三态（规格 2026-12-24 变更·一·9）', () => {
  // mx-report-gen.py 无主守卫（导入即整轮生成并写盘）：沿用 mechanism-behavior N11 的 ast 先例，
  // 只取纯函数及其两个助手的定义编译调用，不执行脚本体。
  const rowsOf = (payloads: unknown[]): string[] => {
    const py = [
      'import ast, json, pathlib',
      `path = pathlib.Path(${JSON.stringify(join(HARNESS, 'mux', 'mx-report-gen.py'))})`,
      'tree = ast.parse(path.read_text(encoding="utf-8"))',
      'want = {"obs_signals_row", "_closure_get", "_closure_pct"}',
      'body = [n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name in want]',
      'assert {n.name for n in body} == want, "纯函数或其助手定义缺席"',
      'ns = {}',
      'exec(compile(ast.Module(body=body, type_ignores=[]), str(path), "exec"), ns)',
      `for p in json.loads(${JSON.stringify(JSON.stringify(payloads))}):`,
      '    print(json.dumps(ns["obs_signals_row"](p), ensure_ascii=False))',
    ].join('\n')
    return execFileSync('python3', ['-c', py], { encoding: 'utf8' }).trim().split('\n')
      .map((line) => JSON.parse(line) as string)
  }

  it('证据状态不是 collected/measured_zero → 读不到并带状态与原因；实测零与正常 → 总数文案', () => {
    const totals = {
      sessions: 12, llmCalls: 345, llmErrors: 3, rateLimit429: 2, toolFailureRate: 0.0173,
      ttftMs: { p50: 812.4, p95: 2210.9 }, cacheHitRate: 0.625,
    }
    const [unavailable, notCollected, measuredZero, noEvidence, normal] = rowsOf([
      // 轨迹目录缺席：聚合层给的是空账，改前画成「会话 0 · LLM 调用 0」
      { available: false, evidenceStatus: 'not_collected', reasonCode: 'traces_dir_missing', totals: { sessions: 0, llmCalls: 0 } },
      { available: true, evidenceStatus: 'not_collected', reasonCode: 'traces_unreadable', totals },
      // 实测零：服务端 available 同为 false（available 只表示有没有行），它是量到的零，照常画数
      {
        available: false, evidenceStatus: 'measured_zero', reasonCode: 'empty_window',
        totals: { sessions: 0, llmCalls: 0, llmErrors: 0, rateLimit429: 0, toolFailureRate: null, ttftMs: { p50: null, p95: null }, cacheHitRate: null },
      },
      // 不带证据字段的快照自证不了已采集，不回落成横线总数
      { available: true, totals },
      { available: true, evidenceStatus: 'collected', reasonCode: 'ok', totals },
    ])
    expect(unavailable).toContain('读不到')
    expect(unavailable).toBe('读不到（证据状态=not_collected，原因=traces_dir_missing）')
    expect(notCollected).toContain('读不到')
    expect(notCollected).toBe('读不到（证据状态=not_collected，原因=traces_unreadable）')
    expect(measuredZero).not.toContain('读不到')
    expect(measuredZero).toBe('会话 0 · LLM 调用 0 · 错误 0 · 429 0 · 工具失败率 — · TTFT p95 —ms · 缓存命中 —')
    expect(noEvidence).toBe('读不到（证据状态=—，原因=—）')
    expect(normal).not.toContain('读不到')
    expect(normal).toBe('会话 12 · LLM 调用 345 · 错误 3 · 429 2 · 工具失败率 1.7% · TTFT p95 2210.9ms · 缓存命中 62.5%')
  })

  it('生成器的证据九观测信号行改调纯函数，不再内联读 totals', () => {
    const genSrc = readFileSync(join(HARNESS, 'mux', 'mx-report-gen.py'), 'utf8')
    expect(genSrc).toContain("('观测信号', obs_signals_row(obs),")
    expect(genSrc).not.toContain("f\"会话 {g(obs, 'totals', 'sessions')}")
  })
})

describe('审计查 19 必齐组按轮次号扩（规格 2026-12-24 变更·一·13）', () => {
  // 必齐组的几行写在大函数体里，取不到独立函数：按首尾标记切出原文，配上轮次号执行，
  // 看结果集合。断言盯行为不盯字面——改坏必齐清单这里就红。
  const need19ByRun = (runIds: string[]): Record<string, string[]> => {
    const py = [
      'import json, pathlib, textwrap',
      `src = pathlib.Path(${JSON.stringify(join(HARNESS, 'mux', 'mx-report-audit.py'))}).read_text(encoding="utf-8")`,
      // 从行首切起：切在行中间会让首行没有缩进，dedent 就缩不掉其余行
      'start = src.rfind("\\n", 0, src.index("_base19 = {")) + 1',
      'block = textwrap.dedent(src[start:src.index("_missg19 = sorted(")])',
      'rows = {}',
      `for rid in json.loads(${JSON.stringify(JSON.stringify(runIds))}):`,
      '    ns = {"RUN_ID": rid}',
      '    exec(block, ns)',
      '    rows[rid] = sorted(ns["_need19"])',
      'print(json.dumps(rows))',
    ].join('\n')
    return JSON.parse(execFileSync('python3', ['-c', py], { encoding: 'utf8' }).trim()) as Record<string, string[]>
  }

  it('sim-product 自 20261126 轮起必齐、l034-faces 自 20261203 轮起必齐，历史轮次不回填', () => {
    const need = need19ByRun(['20261103', '20261117', '20261126', '20261203', '20261224'])
    expect(need['20261103']).toHaveLength(7)
    expect(need['20261117']).toHaveLength(17)
    expect(need['20261117']).not.toContain('sim-product')
    expect(need['20261117']).not.toContain('l034-faces')
    expect(need['20261126']).toHaveLength(18)
    expect(need['20261126']).toContain('sim-product')
    expect(need['20261126']).not.toContain('l034-faces')
    expect(need['20261203']).toHaveLength(19)
    expect(need['20261203']).toEqual(expect.arrayContaining(['sim-product', 'l034-faces']))
    expect(need['20261224']).toEqual(need['20261203'])
  })
})
