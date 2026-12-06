// 回归矩阵守门（2026-11-23 全面复盘批）。
// 锁五件事：①没有测试面游离在自动关口之外（manual=true 的全量档人工面是唯一显式例外，
// 须 scopes 恰为 [full] 且带 note 理由——2026-11-26 批 B 随 ide-smoke-walkthrough /
// capability-matrix 登记引入）；②仓内发现的测试文件都能对应到一个测试面；
// ③矩阵里的 CI 引用可解析；④钩子、npm 入口与仓规确实接线。
// 另锁执行器语义：失败、未执行、超时分别记账，退出码遵循 config/cli-contract.json。
import { describe, expect, it, beforeAll, afterAll } from 'vitest'
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const ROOT = resolve(__dirname, '../..')
const mod = () => import('../regression-matrix.mjs')
const read = (rel: string) => readFileSync(resolve(ROOT, rel), 'utf8')

let tmp = ''
beforeAll(() => { tmp = mkdtempSync(join(tmpdir(), 'regress-matrix-')) })
afterAll(() => { rmSync(tmp, { recursive: true, force: true }) })

describe('矩阵自身合法', () => {
  it('配置可加载且通过结构校验', async () => {
    const { loadMatrix, validateMatrix } = await mod()
    const matrix = loadMatrix(ROOT)
    expect(validateMatrix(matrix)).toEqual([])
    expect(matrix.axes.length).toBeGreaterThan(10)
  })

  // 2026-11-24 事故：yc-typecheck 的 setup 步骤漏写 cwd，pnpm install 落在仓库根——
  // 而根 node_modules 软链到共享依赖树，pnpm 把共享树当作无依赖目标重写了状态文件。
  it('凡带 pnpm 的 setup/run 步骤必须声明工作目录（不得落在仓库根/共享依赖树）', async () => {
    const { loadMatrix } = await mod()
    const matrix = loadMatrix(ROOT)
    const bad: string[] = []
    for (const axis of matrix.axes) {
      const steps = [...(axis.setup ?? []), ...(axis.run?.steps ?? []), axis.run?.argv ? axis.run : null].filter(Boolean)
      for (const step of steps) {
        const usesPnpm = (step.argv ?? []).includes('pnpm')
        if (usesPnpm && !step.cwd) bad.push(`${axis.id}: ${step.argv.join(' ')}`)
        if (usesPnpm && axis.run?.argv?.includes('pnpm') && !axis.run.cwd) bad.push(`${axis.id}: run ${axis.run.argv.join(' ')}`)
      }
    }
    expect(bad, `带 pnpm 的步骤必须声明 cwd：\n${bad.join('\n')}`).toEqual([])
  })

  it('id 唯一；每个测试面都由自动关口承接（推送前钩子或 CI），人工面须显式 manual', async () => {
    const { loadMatrix } = await mod()
    const matrix = loadMatrix(ROOT)
    const ids = matrix.axes.map((a: any) => a.id)
    expect(new Set(ids).size).toBe(ids.length)
    const orphans = matrix.axes
      .filter((a: any) => (a.covers?.length ?? 0) > 0)
      .filter((a: any) => !['always', 'paths'].includes(a.prepush) && !a.ci && a.manual !== true)
      .map((a: any) => a.id)
    expect(orphans, '带 covers 的测试面必须由 prepush 或 ci 强制；唯一例外是 manual=true 的全量档人工面').toEqual([])
    // manual 逃逸通道必须闭合（2026-11-26 批 B）：只许 full 档、必须写 note 理由，
    // 防止「标个 manual 免强制」被滥用成默认出口。
    const badManual = matrix.axes
      .filter((a: any) => a.manual === true)
      .filter((a: any) => JSON.stringify(a.scopes) !== JSON.stringify(['full']) || !a.note)
      .map((a: any) => a.id)
    expect(badManual, 'manual 面必须 scopes 恰为 ["full"] 且带 note 说明为何不进自动关口').toEqual([])
  })

  // 2026-12-02 会话摩擦链（qianwen-friction 九任务收口）：分析→知识→提案→API→界面的
  // 全链测试必须有一个真实登记、可被推送前路径触发的测试面承接，防「测试游离在关口外」。
  it('friction-evolution 轴已登记且由推送前路径触发', async () => {
    const { loadMatrix } = await mod()
    const axis = loadMatrix(ROOT).axes.find((a: any) => a.id === 'friction-evolution')
    expect(axis, 'friction-evolution 轴未登记到 config/regression-matrix.json').toBeTruthy()
    expect(axis.run.argv).toEqual([
      'npx', 'vitest', 'run',
      'custom/server/friction',
      'custom/client/eval/__tests__/friction-panel.test.ts',
      'custom/client/eval/__tests__/friction-tab.test.ts',
    ])
    expect(axis.prepush).toBe('paths')
    for (const p of ['custom/server/friction/**', 'custom/client/eval/**', 'custom/server/harness/workbench/**']) {
      expect(axis.paths, `paths 缺 ${p}`).toContain(p)
    }
    for (const g of ['custom/server/friction/**/*.test.ts', 'custom/client/eval/__tests__/friction-*.test.ts']) {
      expect(axis.covers, `covers 缺 ${g}`).toContain(g)
    }
  })

  it('非测试面的检查项至少归属一个人工或自动关口', async () => {
    const { loadMatrix } = await mod()
    const matrix = loadMatrix(ROOT)
    const loose = matrix.axes
      .filter((a: any) => !(a.covers?.length ?? 0))
      .filter((a: any) => !['always', 'paths'].includes(a.prepush) && !a.ci && !(a.scopes ?? []).includes('merge') && a.manual !== true)
      .map((a: any) => a.id)
    expect(loose).toEqual([])
  })

  it('CI 引用的工作流文件存在且含锚点命令', async () => {
    const { loadMatrix } = await mod()
    const matrix = loadMatrix(ROOT)
    const missing: string[] = []
    for (const a of matrix.axes) {
      if (!a.ci) continue
      const file = resolve(ROOT, '.github/workflows', a.ci.workflow)
      if (!existsSync(file) || !readFileSync(file, 'utf8').includes(a.ci.anchor)) missing.push(`${a.id} → ${a.ci.workflow}#${a.ci.anchor}`)
    }
    expect(missing).toEqual([])
  })

  it('vitest 面的 covers 与根 vitest.config.ts 的 include 逐项一致', async () => {
    const { loadMatrix } = await mod()
    const axis = loadMatrix(ROOT).axes.find((a: any) => a.id === 'vitest')
    const m = /include:\s*\[([^\]]*)\]/.exec(read('vitest.config.ts'))
    expect(m).not.toBeNull()
    const include = [...m![1].matchAll(/'([^']+)'/g)].map((x) => x[1]).sort()
    expect([...axis.covers].sort()).toEqual(include)
  })
})

describe('测试文件发现', () => {
  // vendor 体量大，清单远超子进程默认的 1MB 输出缓冲。
  const tracked = () => execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\n').filter(Boolean)

  it('仓内每个已跟踪的测试文件都能对应到一个测试面', async () => {
    const { loadMatrix, discoverUncovered } = await mod()
    const uncovered = discoverUncovered(loadMatrix(ROOT), tracked())
    expect(uncovered, `未登记的测试文件：\n${uncovered.join('\n')}`).toEqual([])
  })

  it('新增一个未登记的测试目录会被发现规则抓住', async () => {
    const { loadMatrix, discoverUncovered } = await mod()
    const uncovered = discoverUncovered(loadMatrix(ROOT), ['custom/a.test.ts', 'tools/tests/foo.test.ts', 'vendor/x.test.ts', 'team/profiles/p/plugins/x/tests/test_x.py'])
    expect(uncovered).toEqual(['tools/tests/foo.test.ts'])
  })
})

describe('测试面选择', () => {
  const ids = (sel: any) => sel.axes.map((x: any) => x.axis.id)

  it('推送前档：无相关变更时只跑 always 面', async () => {
    const { loadMatrix, selectAxes } = await mod()
    const matrix = loadMatrix(ROOT)
    const always = matrix.axes.filter((a: any) => a.prepush === 'always').map((a: any) => a.id)
    expect(ids(selectAxes(matrix, { scope: 'prepush', changed: [] }))).toEqual(always)
    expect(ids(selectAxes(matrix, { scope: 'prepush', changed: ['docs/superpowers/specs/x.md'] }))).toEqual(always)
  })

  it('推送前档：变更命中 paths 面的路径时把它带上', async () => {
    const { loadMatrix, selectAxes } = await mod()
    const matrix = loadMatrix(ROOT)
    const always = matrix.axes.filter((a: any) => a.prepush === 'always').map((a: any) => a.id)
    const ycode = ['yc-typecheck', 'yc-test-eng', 'yc-db-schema', 'yc-lint']
    expect(ids(selectAxes(matrix, { scope: 'prepush', changed: ['zcode-patches/012-android-jdk-major-check.patch'] }))).toEqual([...always, ...ycode])
    // 执行顺序即矩阵登记顺序（qgate 登记在 always 面之前）。
    expect(ids(selectAxes(matrix, { scope: 'prepush', changed: ['zcode-patches/series', 'custom/qgate/src/x.ts'] }))).toEqual(['qgate', ...always, ...ycode])
    expect(ids(selectAxes(matrix, { scope: 'prepush', changed: ['skills/swarm-yuan/assets/precheck.sh'] }))).toEqual([...always, 'yuan-registry'])
  })

  it('合并前档与全量档按 scopes 取面；显式 --axis 不受档位与路径限制', async () => {
    const { loadMatrix, selectAxes } = await mod()
    const matrix = loadMatrix(ROOT)
    expect(ids(selectAxes(matrix, { scope: 'merge' }))).toEqual(matrix.axes.filter((a: any) => a.scopes.includes('merge')).map((a: any) => a.id))
    expect(ids(selectAxes(matrix, { scope: 'full' }))).toEqual(matrix.axes.map((a: any) => a.id))
    expect(ids(selectAxes(matrix, { scope: 'prepush', axisIds: ['yc-lint', 'yuan-sweep'] }))).toEqual(['yc-lint', 'yuan-sweep'])
  })

  it('显式指定不存在的测试面是用法错误', async () => {
    const { loadMatrix, selectAxes } = await mod()
    expect(() => selectAxes(loadMatrix(ROOT), { scope: 'prepush', axisIds: ['no-such-axis'] })).toThrowError(expect.objectContaining({ category: 'usage' }))
  })
})

describe('执行器语义（真实子进程）', () => {
  const fixture = (over: Record<string, unknown>) => ({ id: 'fx', title: '夹具', scopes: ['prepush'], prepush: 'always', covers: [], ci: null, run: { argv: ['node', '-e', 'process.exit(0)'], timeoutMs: 20000 }, ...over })
  const opts = () => ({ root: tmp, env: { ...process.env }, python: 'python3', stream: null })

  it('退出码 0 记通过；非 0 记失败并带退出码', async () => {
    const { runAxis } = await mod()
    const ok = await runAxis(fixture({}), opts())
    expect(ok.status).toBe('passed')
    const bad = await runAxis(fixture({ run: { argv: ['node', '-e', 'console.error("boom"); process.exit(3)'], timeoutMs: 20000 } }), opts())
    expect(bad.status).toBe('failed')
    expect(bad.exitCode).toBe(3)
    expect(bad.tail).toContain('boom')
  })

  it('命令不存在记未执行（不是失败，更不是通过）', async () => {
    const { runAxis } = await mod()
    const r = await runAxis(fixture({ run: { argv: ['definitely-not-a-binary-xyz', '--version'], timeoutMs: 20000 } }), opts())
    expect(r.status).toBe('not_executed')
    expect(r.reason).toContain('command-not-found')
  })

  it('超时记失败并说明原因', async () => {
    const { runAxis } = await mod()
    const r = await runAxis(fixture({ run: { argv: ['node', '-e', 'setTimeout(() => {}, 5000)'], timeoutMs: 300 } }), opts())
    expect(r.status).toBe('failed')
    expect(r.reason).toContain('timeout')
  })

  it('前置步骤失败或命令缺席 → 整面未执行', async () => {
    const { runAxis } = await mod()
    const r = await runAxis(fixture({ setup: [{ argv: ['definitely-not-a-binary-xyz'], timeoutMs: 20000 }] }), opts())
    expect(r.status).toBe('not_executed')
    expect(r.reason).toContain('setup')
    const f = await runAxis(fixture({ setup: [{ argv: ['node', '-e', 'process.exit(7)'], timeoutMs: 20000 }] }), opts())
    expect(f.status).toBe('not_executed')
    expect(f.reason).toContain('setup-failed')
  })

  it('占位符替换：${PYTHON} 与 ${REPO_ROOT}，环境变量与 cwd 生效', async () => {
    const { runAxis } = await mod()
    mkdirSync(join(tmp, 'sub'), { recursive: true })
    // macOS 的临时目录经符号链接，子进程报告的是真实路径，右侧同样取真实路径。
    const r = await runAxis(
      fixture({ run: { cwd: 'sub', argv: ['${PYTHON}', '-c', 'import os,sys; sys.exit(0 if os.getcwd()==os.path.realpath(os.path.join(os.environ["R_ROOT"], "sub")) and os.environ["FX"]=="1" else 9)'], env: { FX: '1', R_ROOT: '${REPO_ROOT}' }, timeoutMs: 20000 } }),
      opts(),
    )
    expect([r.status, r.exitCode, r.reason]).toEqual(['passed', 0, null])
  })

  // 2026-11-23 真实树实跑抓到：runPlan 曾把解释器「解析结果对象」而非路径传给各面，
  // 单面调用 runAxis 的用例覆盖不到这条装配线。
  it('runPlan 把解析到的解释器路径传给各面（经真实解释器执行）', async () => {
    const { runPlan } = await mod()
    const where = spawnSync('python3', ['-c', 'import sys; print(sys.executable)'], { encoding: 'utf8' })
    expect(where.status, where.stderr).toBe(0)
    const python3 = where.stdout.trim()
    const axis = fixture({ run: { argv: ['${PYTHON}', '-c', 'import os,sys; sys.exit(0 if sys.executable==os.environ["FX_PY"] else 9)'], timeoutMs: 20000 } })
    const matrix = { python: { candidates: [{ source: 'fx', path: '${FX_PY}' }], fallback: null }, axes: [axis] }
    const results = await runPlan(matrix, { scope: 'prepush', axes: [{ axis, reason: 'always' }] }, { root: tmp, env: { ...process.env, FX_PY: python3 }, stream: null })
    expect([results[0].status, results[0].reason]).toEqual(['passed', null])
  })

  // 2026-11-24 事故：推送前钩子里跑推演门，夹具继承 GIT_DIR 后改写了真实仓库并推到远端。
  it('测试面的子进程不继承 GIT_ 开头的环境变量', async () => {
    const { runPlan, scrubGitEnv } = await mod()
    expect(scrubGitEnv({ GIT_DIR: '/real/.git', GIT_WORK_TREE: '/real', PATH: '/bin', HOME: '/h' })).toEqual({ PATH: '/bin', HOME: '/h' })
    const axis = fixture({ run: { argv: ['node', '-e', 'process.exit(process.env.GIT_DIR || process.env.GIT_INDEX_FILE ? 9 : 0)'], timeoutMs: 20000 } })
    const matrix = { python: { candidates: [], fallback: null }, axes: [axis] }
    const results = await runPlan(matrix, { scope: 'prepush', axes: [{ axis, reason: 'always' }] }, {
      root: tmp, env: { PATH: process.env.PATH, GIT_DIR: '/real/.git', GIT_INDEX_FILE: '/real/.git/index' }, stream: null,
    })
    expect([results[0].status, results[0].reason]).toEqual(['passed', null])
  })

  it('推演门入口脚本在起始处清掉 git 内部变量（直接调用脚本也受保护）', () => {
    const gates = read('simharness/tests/run-gates.sh')
    const unsetAt = gates.search(/^unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE/m)
    const firstWork = gates.search(/^for t in /m)
    expect(unsetAt).toBeGreaterThan(0)
    expect(unsetAt).toBeLessThan(firstWork)
  })

  it('退出码映射：全过 0；有失败 1；仅未执行 2；两者兼有 4', async () => {
    const { overallExit } = await mod()
    const r = (status: string) => ({ status })
    expect(overallExit([r('passed')]).exitCode).toBe(0)
    expect(overallExit([r('passed'), r('failed')]).exitCode).toBe(1)
    expect(overallExit([r('not_executed')]).exitCode).toBe(2)
    expect(overallExit([r('not_executed'), r('failed')]).exitCode).toBe(4)
  })

  it('解释器解析：显式 env 优先，文件不存在则顺延，全空返回 null', async () => {
    const { resolvePython } = await mod()
    const matrix = { python: { candidates: [{ source: 'env', path: '${AISTUDIO_PYTHON}' }, { source: 'file', path: '${HOME}/definitely-missing/bin/python' }], fallback: null } }
    expect(resolvePython(matrix, { AISTUDIO_PYTHON: process.execPath, HOME: tmp })).toEqual({ python: process.execPath, source: 'env' })
    expect(resolvePython(matrix, { AISTUDIO_PYTHON: '/nope/python', HOME: tmp })).toBeNull()
  })
})

describe('接线', () => {
  it('推送前钩子确实调用矩阵的推送前档', () => {
    expect(read('.swarm-yuan/hooks/pre-push')).toContain('scripts/regression-matrix.mjs run --scope prepush')
  })

  it('npm 入口与仓规指向同一入口', () => {
    expect(JSON.parse(read('package.json')).scripts.regress).toBe('node scripts/regression-matrix.mjs')
    expect(read('AGENTS.md')).toContain('npm run regress -- --scope merge')
    expect(read('docs/DESIGN.md')).toContain('config/regression-matrix.json')
  })

  it('真进程：省略子命令即执行（文档入口 npm run regress -- --scope merge 可用）', () => {
    const script = resolve(ROOT, 'scripts/regression-matrix.mjs')
    const run = spawnSync(process.execPath, [script, '--axis', 'governance-budget', '--format', 'json'], { cwd: ROOT, encoding: 'utf8' })
    expect(run.status, run.stderr.slice(-400)).toBe(0)
    const envelope = JSON.parse(run.stdout)
    expect(envelope.status).toBe('ok')
    expect(envelope.data.results.map((r: any) => r.id)).toEqual(['governance-budget'])
  })

  it('真进程：plan 的 JSON 输出可整段解析，run 指定不存在的面退出 3 且 stderr 是信封', async () => {
    const script = resolve(ROOT, 'scripts/regression-matrix.mjs')
    const plan = spawnSync(process.execPath, [script, 'plan', '--scope', 'prepush', '--format', 'json'], { cwd: ROOT, encoding: 'utf8' })
    expect(plan.status, plan.stderr).toBe(0)
    const envelope = JSON.parse(plan.stdout)
    expect(envelope.schema_version).toBe(1)
    expect(envelope.data.axes.map((a: any) => a.id)).toContain('sim-gates')
    const bad = spawnSync(process.execPath, [script, 'run', '--axis', 'no-such-axis', '--format', 'json'], { cwd: ROOT, encoding: 'utf8' })
    expect(bad.status).toBe(3)
    expect(bad.stdout).toBe('')
    const err = JSON.parse(bad.stderr.trim().split('\n').pop()!)
    expect(err.error.category).toBe('usage')
    expect(err.error.remediation).toBeTruthy()
  })
})

// ── 2026-12-06 提速批：分道并行、并发额度与按面结果缓存 ────────────────────────
// 夹具面是一条 node 命令：起跑时写下 running.<id>，此后每 20 毫秒采样一次在途同伴，
// 把整个生命周期里见过的同伴并集记进 seen.<id>、在途数（含自己）的峰值记进 count.<id>，
// 收尾时删掉 running。断言全靠这些标记文件。
describe('分道并行与并发额度（真实子进程）', () => {
  const made: string[] = []
  const marksDir = () => { const dir = mkdtempSync(join(tmpdir(), 'regress-lanes-')); made.push(dir); return dir }
  afterAll(() => { for (const dir of made) rmSync(dir, { recursive: true, force: true }) })
  const body = (dir: string, id: string, ms: number, extra = '') => `
    const fs = require('fs'), path = require('path');
    const dir = ${JSON.stringify(dir)}, id = ${JSON.stringify(id)};
    ${extra}
    fs.writeFileSync(path.join(dir, 'running.' + id), '1');
    const seen = new Set(); let peak = 0;
    const sample = () => {
      const running = fs.readdirSync(dir).filter((f) => f.startsWith('running.'));
      for (const f of running) { const other = f.slice('running.'.length); if (other !== id) seen.add(other); }
      if (running.length > peak) peak = running.length;
    };
    sample();
    const timer = setInterval(sample, 20);
    setTimeout(() => {
      clearInterval(timer); sample();
      fs.writeFileSync(path.join(dir, 'seen.' + id), [...seen].sort().join(','));
      fs.writeFileSync(path.join(dir, 'count.' + id), String(peak));
      fs.unlinkSync(path.join(dir, 'running.' + id));
    }, ${ms});
  `
  const face = (dir: string, id: string, over: Record<string, unknown> = {}, ms = 300, extra = ''): any => ({
    id, title: id, scopes: ['merge'], prepush: 'never', covers: [], ci: null,
    run: { argv: ['node', '-e', body(dir, id, ms, extra)], timeoutMs: 20000 }, ...over,
  })
  const mark = (dir: string, name: string) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8') : null)
  const go = async (matrix: { axes: any[] }, jobs: number) => {
    const { runPlan } = await mod()
    return runPlan({ python: { candidates: [], fallback: null }, axes: matrix.axes }, { scope: 'merge', axes: matrix.axes.map((axis: any) => ({ axis, reason: 'scope' })) }, { root: tmp, env: { ...process.env }, stream: null, jobs })
  }

  it('同道不重叠且按矩阵先后；异道重叠；结果仍按矩阵顺序汇报', async () => {
    const dir = marksDir()
    const axes = [
      face(dir, 'a', { lane: 'L' }, 600),
      face(dir, 'b', { lane: 'L' }, 150),
      face(dir, 'c', { lane: 'M' }, 1600),
      face(dir, 'd', { lane: 'M' }, 150),
    ]
    const results = await go({ axes }, 4)
    expect(results.map((r: any) => r.status)).toEqual(['passed', 'passed', 'passed', 'passed'])
    // c 要到 1.6 秒才结束，比 b 晚完成；返回顺序仍须是矩阵顺序。
    expect(results.map((r: any) => r.id)).toEqual(['a', 'b', 'c', 'd'])
    expect(mark(dir, 'seen.b'), 'b 与同道的 a 重叠了').not.toContain('a')
    expect(mark(dir, 'seen.a'), 'a 与同道的 b 重叠了').not.toContain('b')
    expect(mark(dir, 'seen.d'), 'd 与同道的 c 重叠了').not.toContain('c')
    expect(mark(dir, 'seen.c'), 'c 与同道的 d 重叠了').not.toContain('d')
    // b 在 a 结束后（约 0.6 秒）起跑，此时异道的 c 还在跑：异道必须确实并行。
    expect(mark(dir, 'seen.b')).toContain('c')
  })

  it('jobs=1 即旧的逐面串行：无任何重叠，顺序等于矩阵顺序', async () => {
    const dir = marksDir()
    const axes = [face(dir, 'a', { lane: 'L' }, 200), face(dir, 'b', { lane: 'M' }, 200), face(dir, 'c', { lane: 'N' }, 200)]
    const events: string[] = []
    const { runPlan } = await mod()
    const results = await runPlan({ python: { candidates: [], fallback: null }, axes }, { scope: 'merge', axes: axes.map((axis: any) => ({ axis, reason: 'scope' })) }, {
      root: tmp, env: { ...process.env }, stream: null, jobs: 1, onEvent: (e: any) => { if (e.event === 'started') events.push(e.axis) },
    })
    expect(results.map((r: any) => r.id)).toEqual(['a', 'b', 'c'])
    expect(events).toEqual(['a', 'b', 'c'])
    for (const id of ['a', 'b', 'c']) expect(mark(dir, `seen.${id}`)).toBe('')
  })

  it('requires：被依赖的面先完成，哪怕它在矩阵里排在后面', async () => {
    const dir = marksDir()
    // e 起跑时若看不到 f 的完成标记就退出 3——不等待就会红。
    const e = face(dir, 'e', { lane: 'E', requires: 'f' }, 150, `if (!fs.existsSync(path.join(dir, 'done.f'))) process.exit(3);`)
    const f = face(dir, 'f', { lane: 'F' }, 500, `setTimeout(() => fs.writeFileSync(path.join(dir, 'done.f'), '1'), 450);`)
    const results = await go({ axes: [e, f] }, 4)
    // 被依赖的面被提到依赖它的面之前（expandRequires 的既有行为），汇报顺序随执行顺序。
    expect(results.map((r: any) => [r.id, r.status])).toEqual([['f', 'passed'], ['e', 'passed']])
    expect(mark(dir, 'seen.f')).not.toContain('e')
  })

  it('被依赖的面不在本次选择里时明确报错，不空等', async () => {
    const dir = marksDir()
    const { runPlan } = await mod()
    const e = face(dir, 'e', { requires: 'f' })
    await expect(go({ axes: [e] }, 2)).rejects.toThrow(/依赖无法满足/)
    expect(existsSync(join(dir, 'seen.e'))).toBe(false)
  })

  it('并发额度：在途面数不超过 jobs；重面占 4 份，额度不够时让轻面先走', async () => {
    const dir = marksDir()
    const light = ['a', 'b', 'c', 'd'].map((id) => face(dir, id, { lane: id.toUpperCase() }, 300))
    await go({ axes: light }, 2)
    const counts = ['a', 'b', 'c', 'd'].map((id) => Number(mark(dir, `count.${id}`)))
    expect(Math.max(...counts), '在途面数超过 jobs').toBeLessThanOrEqual(2)
    expect(counts.filter((n) => n === 2).length, 'jobs=2 下应有两个面同时在跑').toBeGreaterThan(0)

    const dir2 = marksDir()
    await go({ axes: [face(dir2, 'heavy', { lane: 'H', weight: 4 }, 700), face(dir2, 'light', { lane: 'L' }, 150)] }, 4)
    expect(mark(dir2, 'seen.light'), '额度 4 已被重面占满，轻面不应起跑').not.toContain('heavy')
    const dir3 = marksDir()
    await go({ axes: [face(dir3, 'heavy', { lane: 'H', weight: 4 }, 700), face(dir3, 'light', { lane: 'L' }, 150)] }, 5)
    expect(mark(dir3, 'seen.light'), '额度 5 时重面之外还剩 1，轻面应与重面并行').toContain('heavy')
    // jobs 小于重面的 weight 时重面照样能起（额度按 jobs 截断），不会饿死。
    const dir4 = marksDir()
    const r = await go({ axes: [face(dir4, 'heavy', { lane: 'H', weight: 4 }, 150), face(dir4, 'light', { lane: 'L' }, 150)] }, 2)
    expect(r.map((x: any) => x.status)).toEqual(['passed', 'passed'])
  })

  it('缺省额度：推送前档 1；其余档位按核数减 2，夹在 2 与 8 之间', async () => {
    const { defaultJobs } = await mod()
    expect(defaultJobs('prepush', 10)).toBe(1)
    expect(defaultJobs('merge', 10)).toBe(8)
    expect(defaultJobs('full', 6)).toBe(4)
    expect(defaultJobs('full', 4)).toBe(2)
    expect(defaultJobs('full', 64)).toBe(8)
  })

  it('结构校验：四个新字段的取值，以及依赖面必须覆盖全部档位', async () => {
    const { validateMatrix } = await mod()
    const base = (over: Record<string, unknown>) => ({ schema_version: 1, axes: [{ id: 'fx', title: '夹具', scopes: ['merge'], prepush: 'never', covers: [], run: { argv: ['true'], timeoutMs: 1000 }, ...over }] })
    expect(validateMatrix(base({ lane: 'vitest', weight: 4, cache: true }))).toEqual([])
    expect(validateMatrix(base({ lane: 'Not Kebab' }))).toEqual([expect.stringContaining('lane')])
    expect(validateMatrix(base({ weight: 0 }))).toEqual([expect.stringContaining('weight')])
    expect(validateMatrix(base({ cache: 'yes' }))).toEqual([expect.stringContaining('cache')])
    expect(validateMatrix(base({ cache: true, setup: [{ argv: ['true'], timeoutMs: 1000 }] }))).toEqual([expect.stringContaining('cache')])
    expect(validateMatrix(base({ cache: true, run: { steps: [['true'], ['true']], timeoutMs: 1000 } }))).toEqual([expect.stringContaining('cache')])
    expect(validateMatrix(base({ scopes: ['prepush'], prepush: 'always', requires: 'other' }))).toEqual([
      expect.stringContaining('推送前档不得声明'),
      expect.stringContaining('不存在的 other'),
      expect.stringContaining('未覆盖档位 prepush'),
    ])
    const two = { schema_version: 1, axes: [
      { id: 'dep', title: '被依赖', scopes: ['full'], prepush: 'never', covers: [], run: { argv: ['true'], timeoutMs: 1000 } },
      { id: 'fx', title: '依赖', scopes: ['merge', 'full'], prepush: 'never', covers: [], requires: 'dep', run: { argv: ['true'], timeoutMs: 1000 } },
    ] }
    expect(validateMatrix(two)).toEqual([expect.stringContaining('未覆盖档位 merge')])
  })
})

describe('矩阵登记：分道与缓存面（防日后静默改错）', () => {
  const matrixOf = async () => (await mod()).loadMatrix(ROOT)
  const laneMap = async () => Object.fromEntries((await matrixOf()).axes.map((a: any) => [a.id, a.lane ?? 'default']))

  it('共用同一资源的面在同一条道上', async () => {
    const lane = await laneMap()
    expect(new Set(['vitest', 'qgate', 'friction-evolution'].map((id) => lane[id])).size).toBe(1)
    expect(lane['bundle-budget']).toBe(lane.build)
    expect(lane['ide-smoke-walkthrough']).toBe(lane['governance-rsi-walkthrough'])
    expect(new Set(['yc-typecheck', 'yc-test-eng', 'yc-db-schema', 'yc-lint'].map((id) => lane[id])).size).toBe(1)
    expect(new Set(['yuan-registry', 'yuan-self-gates', 'yuan-sweep'].map((id) => lane[id])).size).toBe(1)
    expect(lane['py-runtime']).toBe(lane['py-team'])
    const matrix = await matrixOf()
    expect(matrix.axes.find((a: any) => a.id === 'bundle-budget').requires).toBe('build')
  })

  it('带写盘副作用、读树外状态或依赖外部环境的面不得登记缓存；登记清单逐面点名；重面必须记 weight 4', async () => {
    const matrix = await matrixOf()
    // 写盘副作用：build、qgate 的 tsc 步、capability-matrix 的 --write；树外状态：governance-budget 的提交区间、
    // merge-invariants 的 qgate 健康度与构建产物；外部环境：两个走查面、sim-gates、dependency-audit、yc 面的 pnpm 安装步。
    const notCacheable = ['build', 'qgate', 'capability-matrix', 'sim-gates', 'ide-smoke-walkthrough', 'governance-rsi-walkthrough', 'dependency-audit', 'yc-typecheck', 'yc-test-eng', 'yc-db-schema', 'yc-lint', 'governance-budget', 'merge-invariants']
    const wrong = matrix.axes.filter((a: any) => a.cache === true && notCacheable.includes(a.id)).map((a: any) => a.id)
    expect(wrong, '这些面有写盘副作用、读树外状态或依赖外部环境，缓存会盖住回归').toEqual([])
    // 缓存面逐个点名：新增一个缓存面必须同时改这里，逼人逐面确认「结果只由树与环境指纹决定」。
    const cached = matrix.axes.filter((a: any) => a.cache === true).map((a: any) => a.id).sort()
    expect(cached).toEqual(['catalog-check', 'friction-evolution', 'py-runtime', 'py-team', 'release-check', 'typecheck-client', 'typecheck-harness', 'vitest', 'yuan-registry', 'yuan-self-gates', 'yuan-sweep'])
    for (const id of ['vitest', 'yuan-sweep', 'yc-test-eng']) {
      expect(matrix.axes.find((a: any) => a.id === id).weight, `${id} 是重面`).toBe(4)
    }
  })
})

describe('按面结果缓存（真实 git 仓库夹具）', () => {
  const made: string[] = []
  const git = (cwd: string, args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  const repo = () => {
    const dir = mkdtempSync(join(tmpdir(), 'regress-cache-'))
    made.push(dir)
    git(dir, ['init', '-q'])
    git(dir, ['config', 'user.email', 'fx@example.invalid'])
    git(dir, ['config', 'user.name', 'fx'])
    writeFileSync(join(dir, 'tracked.txt'), 'one\n')
    // 夹具自己的状态文件进忽略清单：它们不该左右指纹，真实仓库里缓存目录同样在 .qgate 的忽略规则内。
    writeFileSync(join(dir, '.gitignore'), '.cache/\nruns.txt\nexit\n')
    git(dir, ['add', '.'])
    git(dir, ['commit', '-q', '-m', 'init'])
    return dir
  }
  afterAll(() => { for (const dir of made) rmSync(dir, { recursive: true, force: true }) })
  // 夹具面：往 runs.txt 追加一行（计真实执行次数）；目录里有 exit 文件就按它的内容退出。
  const counting = (dir: string, over: Record<string, unknown> = {}, extra = ''): any => ({
    id: 'fx', title: '计数', scopes: ['merge'], prepush: 'never', covers: [], ci: null, cache: true,
    run: { argv: ['node', '-e', `
      const fs = require('fs'), path = require('path'); const dir = ${JSON.stringify(dir)};
      ${extra}
      fs.appendFileSync(path.join(dir, 'runs.txt'), 'run\\n');
      const exitFile = path.join(dir, 'exit'); process.exit(fs.existsSync(exitFile) ? Number(fs.readFileSync(exitFile, 'utf8')) : 0);
    `], timeoutMs: 20000 }, ...over,
  })
  const runs = (dir: string) => (existsSync(join(dir, 'runs.txt')) ? readFileSync(join(dir, 'runs.txt'), 'utf8').trim().split('\n').length : 0)
  const entries = (dir: string) => (existsSync(join(dir, '.cache')) ? readdirSync(join(dir, '.cache')).length : 0)
  const execute = async (dir: string, axis: any, enabled = true) => {
    const { runPlan, createFaceCache } = await mod()
    const cache = createFaceCache({ root: dir, env: {}, python: null, enabled, dir: join(dir, '.cache') })
    const results = await runPlan({ python: { candidates: [], fallback: null }, axes: [axis] }, { scope: 'merge', axes: [{ axis, reason: 'scope' }] }, { root: dir, env: { ...process.env }, stream: null, cache })
    return results[0]
  }

  it('同一棵树第二次复用；改已跟踪文件或新增未跟踪文件都失效；--no-cache 不读', async () => {
    const dir = repo()
    const first = await execute(dir, counting(dir))
    expect([first.status, first.reused]).toEqual(['passed', undefined])
    expect(runs(dir)).toBe(1)
    const second = await execute(dir, counting(dir))
    expect([second.status, second.reused, second.durationMs]).toEqual(['passed', true, 0])
    expect(second.originalDurationMs).toBeGreaterThan(0)
    expect(second.tail).toBe('')
    expect(runs(dir), '命中缓存时不应再执行命令').toBe(1)

    writeFileSync(join(dir, 'tracked.txt'), 'two\n')
    expect([ (await execute(dir, counting(dir))).reused, runs(dir) ], '改了已跟踪文件必须失效').toEqual([undefined, 2])
    writeFileSync(join(dir, 'untracked.txt'), 'x\n')
    expect([ (await execute(dir, counting(dir))).reused, runs(dir) ], '新增未跟踪文件必须失效').toEqual([undefined, 3])
    const forced = await execute(dir, counting(dir), false)
    expect([forced.reused, runs(dir)], '--no-cache 必须真跑').toEqual([undefined, 4])
  })

  it('失败不落缓存；没登记 cache 的面永不复用；过期或时间戳异常的条目不读', async () => {
    const dir = repo()
    writeFileSync(join(dir, 'exit'), '3')
    const failed = await execute(dir, counting(dir))
    expect(failed.status).toBe('failed')
    rmSync(join(dir, 'exit'))
    expect((await execute(dir, counting(dir))).reused, '上一次失败，这一次必须真跑').toBeUndefined()
    expect((await execute(dir, counting(dir))).reused).toBe(true)

    const dir2 = repo()
    await execute(dir2, counting(dir2, { cache: undefined }))
    expect((await execute(dir2, counting(dir2, { cache: undefined }))).reused, '未登记 cache 的面不得复用').toBeUndefined()
    expect(runs(dir2)).toBe(2)

    const dir3 = repo()
    await execute(dir3, counting(dir3))
    const entryFile = join(dir3, '.cache')
    const [name] = readdirSync(entryFile)
    const entry = JSON.parse(readFileSync(join(entryFile, name), 'utf8'))
    const stale = { ...entry, at: Date.now() - 13 * 3_600_000 }
    writeFileSync(join(entryFile, name), JSON.stringify(stale))
    expect((await execute(dir3, counting(dir3))).reused, '超过 12 小时的条目不读').toBeUndefined()
    writeFileSync(join(entryFile, name), JSON.stringify({ ...entry, at: Date.now() + 60_000 }))
    expect((await execute(dir3, counting(dir3))).reused, '时间戳在未来的条目不读').toBeUndefined()
    writeFileSync(join(entryFile, name), '{bad json')
    expect((await execute(dir3, counting(dir3))).reused, '条目损坏按未命中处理，不得抛错').toBeUndefined()
    expect((await execute(dir3, counting(dir3))).reused, '损坏条目被下一次通过的结果覆盖').toBe(true)
  })

  it('运行期间有面改了树，本次结果不落盘；指纹对同一棵树稳定、对改动敏感', async () => {
    const dir = repo()
    const { treeFingerprint, createFaceCache } = await mod()
    const before = treeFingerprint(dir)
    expect(treeFingerprint(dir)).toEqual(before)
    // 夹具面自己往已跟踪文件里写：结果对应的已不是起步时那棵树，缓存目录里不得留下条目。
    const changed = await execute(dir, counting(dir, {}, `fs.appendFileSync(path.join(dir, 'tracked.txt'), 'changed by the face\\n');`))
    expect(changed.status).toBe('passed')
    expect(entries(dir), '改了树的那次运行不得往缓存目录写条目').toBe(0)
    expect(treeFingerprint(dir)).not.toEqual(before)
    expect((await execute(dir, counting(dir))).reused).toBeUndefined()
    expect(entries(dir), '树稳定之后的那次运行正常落盘').toBe(1)
    expect((await execute(dir, counting(dir))).reused).toBe(true)
    // --no-cache 返回 null：调用方一律真跑。
    expect(createFaceCache({ root: dir, enabled: false, dir: join(dir, '.cache') })).toBeNull()
  })

  it('储藏提交算不出来（git 调用失败）时不给指纹：脏树的改动不在键里，宁可不缓存', async () => {
    const dir = repo()
    const { treeFingerprint, createFaceCache } = await mod()
    // 对象库只读、工作区带新改动：储藏提交要写新对象，必然失败。内容带随机数，保证这个对象此前不存在。
    const objects = join(dir, '.git/objects')
    const chmodObjects = (mode: number) => {
      chmodSync(objects, mode)
      for (const name of readdirSync(objects)) chmodSync(join(objects, name), mode)
    }
    chmodObjects(0o555)
    try {
      writeFileSync(join(dir, 'tracked.txt'), `dirty ${process.pid} ${Math.random()}\n`)
      expect(treeFingerprint(dir), 'git 调用失败必须返回 null，不得退回 HEAD 的树').toBeNull()
      expect(createFaceCache({ root: dir, env: {}, python: null, dir: join(dir, '.cache') })).toBeNull()
    } finally {
      chmodObjects(0o755)
    }
    expect(treeFingerprint(dir), '权限恢复后指纹可用（以 root 身份跑时只读夹具不成立，这条会直接红）').not.toBeNull()
  })

  it('指纹取的是树对象号：同一棵树连算两次相同（储藏提交号带时间戳，每次都不同）', async () => {
    const dir = repo()
    writeFileSync(join(dir, 'tracked.txt'), 'dirty\n')
    const { treeFingerprint } = await mod()
    const a = treeFingerprint(dir)
    const b = treeFingerprint(dir)
    expect(a).toEqual(b)
    expect(a.treeHash).toMatch(/^[0-9a-f]{40}$/)
  })
})

describe('命令行：--jobs 与 --no-cache', () => {
  const script = resolve(ROOT, 'scripts/regression-matrix.mjs')
  const run = (args: string[]) => spawnSync(process.execPath, [script, ...args], { cwd: ROOT, encoding: 'utf8' })

  it('--jobs 非正整数是用法错误（退出码 3）', () => {
    for (const bad of ['0', '-1', 'x', '']) {
      const r = run(['run', '--axis', 'governance-budget', '--jobs', bad, '--format', 'json'])
      expect(r.status, `--jobs ${JSON.stringify(bad)}`).toBe(3)
      expect(JSON.parse(r.stderr.trim().split('\n').pop()!).error.category).toBe('usage')
    }
  })

  it('真进程：--jobs 与 --no-cache 被接受，信封里带 reused 计数', () => {
    const r = run(['run', '--axis', 'governance-budget', '--jobs', '2', '--no-cache', '--format', 'json'])
    expect(r.status, r.stderr.slice(-400)).toBe(0)
    const envelope = JSON.parse(r.stdout)
    expect(envelope.summary.reused).toBe(0)
    expect(envelope.data.results[0].reused).toBe(false)
    expect(r.stderr).toContain('并发额度 2')
    expect(r.stderr).toContain('缓存关闭')
  })

  it('缓存只在合并档与全量档生效：推送前档是钩子里的闸门，恒不复用', () => {
    const prepush = run(['run', '--axis', 'governance-budget', '--format', 'json'])
    expect(prepush.status, prepush.stderr.slice(-400)).toBe(0)
    expect(prepush.stderr).toContain('缓存关闭')
    const merge = run(['run', '--scope', 'merge', '--axis', 'catalog-check', '--format', 'json'])
    expect(merge.status, merge.stderr.slice(-400)).toBe(0)
    expect(merge.stderr).toContain('缓存开启')
    // 端到端：真实仓库、真实指纹。第一次可能是真跑也可能是既往命中（取决于此前有没有人在同一棵树上跑过），
    // 但连跑两次里后一次必须命中——同一棵树上的既往通过不该再跑一遍。
    const again = run(['run', '--scope', 'merge', '--axis', 'catalog-check', '--format', 'json'])
    expect(again.status, again.stderr.slice(-400)).toBe(0)
    expect([JSON.parse(again.stdout).summary.reused, JSON.parse(again.stdout).data.results[0].reused], '同一棵树第二次必须命中缓存').toEqual([1, true])
    expect(again.stderr).toContain('（缓存：同树既往通过）')
  })
})
