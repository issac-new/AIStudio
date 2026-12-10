// 守门：架构适应度检查器（批五变更 1）。
// spec: docs/superpowers/specs/2026-12-10-retro-batch5-gate-infrastructure.md（变更 1、决策 D1/D2）
// 纪律：全部断言跑在 mkdtemp 临时夹具仓上，不碰本仓真树；真树读数由检查器自身的
// 实跑验证（规格验证节回填），不在这里锁真树状态。
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { RULE_IDS, renderHuman, renderJson, renderTap, runCheck, main } from '../arch-check.mjs'

const ROOT = resolve(__dirname, '../..')
const SCRIPT = resolve(ROOT, 'scripts/arch-check.mjs')

let base = ''
const roots: string[] = []
beforeAll(() => {
  base = mkdtempSync(join(tmpdir(), 'arch-check-test-'))
})
afterAll(() => {
  for (const dir of roots) rmSync(dir, { recursive: true, force: true })
  if (base) rmSync(base, { recursive: true, force: true })
})
const newRoot = (): string => {
  const dir = mkdtempSync(join(base, 'arch-check-'))
  roots.push(dir)
  return dir
}

/** 规则 id → 基线计数的缺省形状（全零）。 */
const ZERO = (): Record<string, number> => Object.fromEntries(RULE_IDS.map((id) => [id, 0]))

function writeTree(root: string, files: Record<string, string>): void {
  for (const [rel, content] of Object.entries(files)) {
    const abs = join(root, rel)
    mkdirSync(join(abs, '..'), { recursive: true })
    writeFileSync(abs, content)
  }
}

/** 干净仓形：四条规则的扫描面都非空且零违例（每条规则至少一个可扫文件/目录）。 */
const CLEAN_FILES = (): Record<string, string> => ({
  // 开关正本——唯一允许出现开关读取的位置（本文件不算违例）
  'config/features.ts': 'export const voice = import.meta.env.VITE_CUSTOM_VOICE\n',
  // 规则 2/3 的扫描面锚：ia2 只依赖 shared（放行方向）；服务端不碰 bootstrap
  'custom/client/ia2/index.ts': "import x from '@custom/shared/ok'\n",
  'custom/server/good-domain/ok.ts': 'export const ok = 1\n',
})

function makeRepo(files: Record<string, string>, baseline: Record<string, number>): string {
  const root = newRoot()
  writeTree(root, files)
  writeTree(root, { 'config/arch-baseline.json': JSON.stringify(baseline, null, 2) + '\n' })
  return root
}

// 违例夹具：逐形态构造命中与放行（行号是断言的一部分，改动须同步期望值）。
const HITS_FILES = (): Record<string, string> => ({
  ...CLEAN_FILES(),
  // 规则 2 命中：双引号 / 副作用导入 / export-from / 动态 import()（行 1-4）
  'custom/client/ia2/couplings.ts': [
    'import a from "@/custom/cockpit/alpha"',
    "import '@/custom/cockpit/styles/theme-bridge'",
    "export { b } from '@custom/cockpit/beta'",
    "const mod = import('../cockpit/gamma')",
    "import s from '@custom/shared/sink'", // ia2 → shared 放行
    "import '@/custom/cockpit/styles/plain.scss'", // 样式资源不计
    "// import '@/custom/cockpit/comment-only'", // 注释剥除
    '/* import \'@/custom/cockpit/block-comment\' */',
    '',
  ].join('\n'),
  // 规则 2 命中：shared 反向依赖 cockpit（相对路径，一层向上仍落在 custom/client 内）
  'custom/client/shared/reverse.ts': "import { x } from '../cockpit/x'\n",
  // 规则 2 命中：cockpit → ia2
  'custom/client/cockpit/panel.ts': "import y from '../ia2/y'\n",
  // 规则 2 放行：ia2 → shared 两种别名形态
  'custom/client/ia2/legal.ts': "import l from '@custom/shared/legal'\nimport m from '@/custom/shared/legal2'\n",
  // 规则 1 命中：开关读取点逃逸到业务代码
  'custom/client/flag-leak.ts': 'const leak = import.meta.env.VITE_CUSTOM_VOICE\n',
  // 规则 1 放行：注释与测试文件里的字样不是读取点
  'custom/client/flag-comment.ts': '// const c = import.meta.env.VITE_CUSTOM_VOICE\n/* const c = import.meta.env.VITE_CUSTOM_VOICE */\n',
  'custom/client/__tests__/flag.test.ts': 'const t = import.meta.env.VITE_CUSTOM_VOICE\n',
  // 规则 3 命中：服务端反向导入装配层；注释字样放行
  'custom/server/good-domain/bridge.ts': "import r from '../../../bootstrap/routes'\n// import q from '../../../bootstrap/comment-only'\n",
  // 规则 4 命中：两个非 kebab-case 域目录；__tests__ 豁免
  'custom/server/BadDir/ok.ts': 'export const bad = 1\n',
  'custom/server/under_score/ok.ts': 'export const under = 1\n',
  'custom/server/__tests__/keep.ts': 'export const t = 1\n',
  // 提示指标夹具：三条各一处
  'custom/client/ide/view.ts': "import srv from '../../server/good-domain/bridge'\n",
  'custom/server/ekko/bridge.ts': "import p from '../../client/chat/protocol'\n",
  'custom/client/dev-port.ts': 'const port = import.meta.env.VITE_HERMES_DIRECT_WS_PORT\n',
})

describe('四条规则的命中与放行', () => {
  it('违例仓形：各规则计数与锚点逐条对上', () => {
    const root = makeRepo(HITS_FILES(), { 'feature-flag-single-source':999, 'client-domain-isolation': 999, 'extension-no-bootstrap-import': 999, 'domain-dir-naming': 999 })
    const r = runCheck(root)
    expect(r.selfErrors).toEqual([])
    expect(r.exitCode).toBe(0)
    const byId = Object.fromEntries(r.rules.map((x) => [x.id, x]))
    // 规则 1：features.ts 正本不算，业务代码一处、注释与测试文件不算
    expect(byId['feature-flag-single-source'].count).toBe(1)
    expect(byId['feature-flag-single-source'].violations[0].file).toBe('custom/client/flag-leak.ts')
    expect(byId['feature-flag-single-source'].violations[0].line).toBe(1)
    // 规则 2：4（双引号/副作用/export-from/动态）+ 1（shared 反向）+ 1（cockpit→ia2）
    expect(byId['client-domain-isolation'].count).toBe(6)
    const sideEffect = byId['client-domain-isolation'].violations.find((v) => v.line === 2 && v.file === 'custom/client/ia2/couplings.ts')
    expect(sideEffect, '副作用导入形态必须命中').toBeTruthy()
    expect(sideEffect?.detail).toContain('ia2 -> cockpit')
    expect(byId['client-domain-isolation'].violations.some((v) => v.file === 'custom/client/shared/reverse.ts')).toBe(true)
    expect(byId['client-domain-isolation'].violations.some((v) => v.file === 'custom/client/cockpit/panel.ts')).toBe(true)
    // 放行形态不得出现：样式资源、注释、ia2→shared、测试文件
    const all2 = JSON.stringify(byId['client-domain-isolation'].violations)
    expect(all2).not.toContain('plain.scss')
    expect(all2).not.toContain('comment-only')
    expect(all2).not.toContain('block-comment')
    expect(all2).not.toContain('legal.ts')
    expect(all2).not.toContain('sink')
    expect(all2).not.toContain('flag.test.ts')
    // 规则 3：装配层导入一处，注释不算
    expect(byId['extension-no-bootstrap-import'].count).toBe(1)
    expect(byId['extension-no-bootstrap-import'].violations[0].file).toBe('custom/server/good-domain/bridge.ts')
    expect(byId['extension-no-bootstrap-import'].violations[0].line).toBe(1)
    // 规则 4：BadDir 与 under_score 两处，__tests__ 豁免
    expect(byId['domain-dir-naming'].count).toBe(2)
    const names = byId['domain-dir-naming'].violations.map((v) => v.detail).join('|')
    expect(names).toContain('BadDir')
    expect(names).toContain('under_score')
    expect(names).not.toContain('__tests__')
  })

  it('干净仓形：全部规则 0 违例，三条提示指标为 0', () => {
    const root = makeRepo(CLEAN_FILES(), ZERO())
    const r = runCheck(root)
    expect(r.selfErrors).toEqual([])
    expect(r.exitCode).toBe(0)
    for (const rule of r.rules) expect(rule.count).toBe(0)
    for (const hint of r.hints) expect(hint.count).toBe(0)
    expect(r.hints.map((h) => h.id)).toEqual(['client-to-server-relative-imports', 'server-to-client-imports', 'non-flag-vite-reads'])
  })
})

describe('基线语义', () => {
  it('等于基线：通过并列出逐条 file:line', () => {
    const root = makeRepo(CLEAN_FILES(), { 'feature-flag-single-source':0, 'client-domain-isolation': 0, 'extension-no-bootstrap-import': 0, 'domain-dir-naming': 0 })
    const r = runCheck(root)
    expect(r.exitCode).toBe(0)
    expect(r.rules.every((x) => x.status === 'pass')).toBe(true)
  })

  it('违例恰好等于基线：通过且违例逐条列出（ia2/index.ts 基线 1 的语义）', () => {
    const files = CLEAN_FILES()
    files['custom/client/ia2/index.ts'] = "import x from '@custom/shared/ok'\nimport '@/custom/cockpit/styles/theme-bridge'\n"
    const root = makeRepo(files, { 'feature-flag-single-source':0, 'client-domain-isolation': 1, 'extension-no-bootstrap-import': 0, 'domain-dir-naming': 0 })
    const r = runCheck(root)
    const rule = r.rules.find((x) => x.id === 'client-domain-isolation')!
    expect(rule.count).toBe(1)
    expect(rule.violations[0].file).toBe('custom/client/ia2/index.ts')
    expect(rule.violations[0].line).toBe(2)
    expect(rule.status).toBe('pass')
    expect(r.exitCode).toBe(0)
  })

  it('超基线一条：该规则红、退出码 1', () => {
    const files = CLEAN_FILES()
    files['custom/client/ia2/index.ts'] = "import x from '@custom/shared/ok'\nimport '@/custom/cockpit/styles/theme-bridge'\nimport '@/custom/cockpit/styles/extra'\n"
    const root = makeRepo(files, { 'feature-flag-single-source':0, 'client-domain-isolation': 1, 'extension-no-bootstrap-import': 0, 'domain-dir-naming': 0 })
    const r = runCheck(root)
    const rule = r.rules.find((x) => x.id === 'client-domain-isolation')!
    expect(rule.count).toBe(2)
    expect(rule.baseline).toBe(1)
    expect(rule.status).toBe('over')
    expect(r.exitCode).toBe(1)
  })

  it('低于基线：通过并提示可下调基线', () => {
    const root = makeRepo(CLEAN_FILES(), { 'feature-flag-single-source':0, 'client-domain-isolation': 1, 'extension-no-bootstrap-import': 0, 'domain-dir-naming': 0 })
    const r = runCheck(root)
    const rule = r.rules.find((x) => x.id === 'client-domain-isolation')!
    expect(rule.count).toBe(0)
    expect(rule.status).toBe('under')
    expect(r.exitCode).toBe(0)
    expect(renderHuman(r)).toContain('下调')
  })
})

describe('退出码 2：检查器自身错误不得当通过', () => {
  it('基线含规则表没有的条目 → 退出码 2', () => {
    const baseline = { ...ZERO(), 'no-such-rule': 0 }
    const root = makeRepo(CLEAN_FILES(), baseline)
    const r = runCheck(root)
    expect(r.exitCode).toBe(2)
    expect(r.selfErrors.join('\n')).toContain('no-such-rule')
  })

  it('规则的扫描面为空（夹具没有 custom/client）→ 退出码 2', () => {
    const root = newRoot()
    writeTree(root, {
      'config/features.ts': 'export const voice = import.meta.env.VITE_CUSTOM_VOICE\n',
      'custom/server/good-domain/ok.ts': 'export const ok = 1\n',
      'config/arch-baseline.json': JSON.stringify(ZERO()) + '\n',
    })
    const r = runCheck(root)
    expect(r.exitCode).toBe(2)
    expect(r.selfErrors.join('\n')).toContain('client-domain-isolation')
    expect(r.selfErrors.join('\n')).toContain('扫描面')
  })

  it('基线文件缺失 → 退出码 2（失效不得当通过）', () => {
    const root = newRoot()
    writeTree(root, CLEAN_FILES())
    const r = runCheck(root)
    expect(r.exitCode).toBe(2)
  })

  it('基线值非法（负数/非整数）→ 退出码 2', () => {
    const root = makeRepo(CLEAN_FILES(), { ...ZERO(), 'client-domain-isolation': -1 })
    const r = runCheck(root)
    expect(r.exitCode).toBe(2)
  })
})

describe('TAP 输出形状（供 qgate 内核交叉核验，D2）', () => {
  it('plan 行数 = 规则数，每规则恰好一个测试点；超基线规则为 not ok', () => {
    const files = CLEAN_FILES()
    files['custom/client/ia2/index.ts'] = "import x from '@custom/shared/ok'\nimport '@/custom/cockpit/styles/theme-bridge'\nimport '@/custom/cockpit/styles/extra'\n"
    // 基线 1、违例 2 → 该规则红，其余绿
    const root = makeRepo(files, { 'feature-flag-single-source':0, 'client-domain-isolation': 1, 'extension-no-bootstrap-import': 0, 'domain-dir-naming': 0 })
    const tap = renderTap(runCheck(root))
    const lines = tap.split('\n')
    // plan：恰好一个 1..N，N = 规则数
    const plans = lines.filter((l) => /^1\.\.(\d+)\s*$/.test(l))
    expect(plans).toEqual([`1..${RULE_IDS.length}`])
    // 测试点：每规则一个，都在 plan 的缩进层级（顶层）
    const points = lines.filter((l) => /^(not )?ok\b/.test(l))
    expect(points.length).toBe(RULE_IDS.length)
    for (const id of RULE_IDS) {
      expect(points.filter((l) => l.includes(id)).length, `规则 ${id} 应恰有一个测试点`).toBe(1)
    }
    // 红绿分布：1 not ok，3 ok；摘要注释与逐点计数一致（内核互核口径）
    expect(points.filter((l) => l.startsWith('not ok')).length).toBe(1)
    expect(tap).toContain('# tests 4')
    expect(tap).toContain('# pass 3')
    expect(tap).toContain('# fail 1')
    expect(tap).toContain('# skipped 0')
  })

  it('全绿：4 个 ok 测试点；自身错误：Bail out（内核拒收，绝不假绿）', () => {
    const clean = renderTap(runCheck(makeRepo(CLEAN_FILES(), ZERO())))
    expect(clean.split('\n').filter((l) => /^ok\b/.test(l)).length).toBe(RULE_IDS.length)
    expect(clean).toContain('# fail 0')
    const badRoot = makeRepo(CLEAN_FILES(), { ...ZERO(), 'no-such-rule': 0 })
    const bad = renderTap(runCheck(badRoot))
    expect(bad).toContain('Bail out!')
  })

  it('--tap 写盘：文件落盘且形状成立', () => {
    const root = makeRepo(CLEAN_FILES(), ZERO())
    const tapPath = join(root, 'out.tap')
    const out = { text: '', write(s: string) { this.text += s } }
    const code = main(['--root', root, '--tap', tapPath], out, { write() {} })
    expect(code).toBe(0)
    expect(existsSync(tapPath)).toBe(true)
    expect(readFileSync(tapPath, 'utf8')).toContain(`1..${RULE_IDS.length}`)
  })
})

describe('JSON 与 CLI 形态', () => {
  it('renderJson：规则、提示指标与退出码可机读', () => {
    const root = makeRepo(CLEAN_FILES(), ZERO())
    const parsed = JSON.parse(renderJson(runCheck(root)))
    expect(parsed.schema).toBe('arch-check/v1')
    expect(parsed.exitCode).toBe(0)
    expect(parsed.selfErrors).toEqual([])
    expect(parsed.rules.length).toBe(RULE_IDS.length)
    expect(parsed.hints.length).toBe(3)
  })

  it('main：--help 列出规则；未知扫描面经 CLI 返回 2', () => {
    const out = { text: '', write(s: string) { this.text += s } }
    const err = { text: '', write(s: string) { this.text += s } }
    expect(main(['--help'], out, err)).toBe(0)
    for (const id of RULE_IDS) expect(out.text).toContain(id)
    const missing = newRoot()
    writeTree(missing, { 'config/arch-baseline.json': JSON.stringify(ZERO()) + '\n' })
    expect(main(['--root', missing], { write() {} }, err)).toBe(2)
    expect(err.text).toContain('自身错误')
  })

  it('真 CLI 子进程：干净仓形 --json 退出码 0', () => {
    const root = makeRepo(CLEAN_FILES(), ZERO())
    const res = spawnSync(process.execPath, [SCRIPT, '--root', root, '--json'], { encoding: 'utf8', timeout: 30_000 })
    expect(res.status).toBe(0)
    const parsed = JSON.parse(res.stdout)
    expect(parsed.exitCode).toBe(0)
    expect(parsed.rules.length).toBe(RULE_IDS.length)
  })
})
