// custom/__tests__/l2-receipt-multi-bind.test.ts
// 守门：规格收据一次提交绑定全部合格规格（2026-12-08 批一）。
// 背景：spf_find_governing_spec 只返回第一份合格规格，一次提交带多份规格时其余拿不到收据。
// 两层用例：前两个直接验判定库 spf_find_governing_specs 的返回；后两个把真实的提交钩子四件
// （垫片、提交检查脚本、判定库、配置）装进临时仓库走真实 git commit，断言收据账本随提交入库
// 且每份合格规格各一行。只有前两层时，把钩子里的多绑定循环改回只取首行，测试仍然全过
// （2026-12-08 推送后主会话变异探针实测），所以必须有后两层。
import { describe, it, expect } from 'vitest'
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, copyFileSync, chmodSync } from 'fs'
import { join } from 'path'
import { execFileSync, spawnSync } from 'child_process'
import { tmpdir } from 'os'

const ROOT = join(__dirname, '../..')
const LIB = join(ROOT, '.swarm-yuan/hooks/spec-first-lib.sh')
const HOOKS = join(ROOT, '.swarm-yuan/hooks')
const RECEIPTS_PATH = '.swarm-yuan/spec-receipts.jsonl'
const SPEC_A_REL = 'docs/superpowers/specs/2026-12-08-a.md'
const SPEC_B_REL = 'docs/superpowers/specs/2026-12-08-b.md'

// 临时仓库里的 git 一律不带调用方的 GIT_* 内部变量：本测试可能被钩子环境调用，
// 继承 GIT_DIR 等变量会让夹具落到调用方所在的真实仓库（2026-11-24 事故同型）。
const CLEAN_ENV = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')))

function git(cwd: string, args: string[], env: Record<string, string> = {}) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...CLEAN_ENV, ...env }, stdio: ['ignore', 'pipe', 'pipe'] })
}

function makeRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'l2-receipt-multi-bind-'))
  git(dir, ['init', '-q', '-b', 'main'])
  git(dir, ['config', 'user.email', 't@t'])
  git(dir, ['config', 'user.name', 't'])
  git(dir, ['config', 'commit.gpgsign', 'false'])
  mkdirSync(join(dir, 'docs', 'superpowers', 'specs'), { recursive: true })
  mkdirSync(join(dir, '.swarm-yuan'), { recursive: true })
  writeFileSync(join(dir, '.swarm-yuan', 'spec-receipts.jsonl'), '')
  return dir
}

function writeSpec(dir: string, name: string, content: string) {
  writeFileSync(join(dir, 'docs', 'superpowers', 'specs', name), content)
}

function runFindAll(dir: string): string[] {
  const script = `. "${LIB}"; spf_find_governing_specs "${dir}" "docs/superpowers/specs/*.md" "staged" "" "index"`
  const out = execFileSync('bash', ['-c', script], { cwd: dir, encoding: 'utf8', env: CLEAN_ENV, stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  return out ? out.split('\n') : []
}

// 装配真实提交钩子：四件原样复制进临时仓库，目录布局与仓内一致。
function installRealHook(dir: string) {
  const hooksDir = join(dir, '.swarm-yuan', 'hooks')
  mkdirSync(hooksDir, { recursive: true })
  for (const f of ['pre-commit', 'spec-first-pre-commit.sh', 'spec-first-lib.sh', 'precheck.conf']) {
    copyFileSync(join(HOOKS, f), join(hooksDir, f))
  }
  chmodSync(join(hooksDir, 'pre-commit'), 0o755)
  chmodSync(join(hooksDir, 'spec-first-pre-commit.sh'), 0o755)
  git(dir, ['config', 'core.hooksPath', '.swarm-yuan/hooks'])
}

// 先在主干落一个基提交再开特性分支：收据绑定的前提是规格还不在基分支上。
function branchFromBase(dir: string) {
  writeFileSync(join(dir, 'README.md'), 'base\n')
  git(dir, ['add', '-A'])
  commit(dir, 'base')
  git(dir, ['checkout', '-qb', 'feat'])
}

// 提交失败时把钩子的 stderr 带进断言信息，否则只能看到一个非零退出码。
function commit(dir: string, message: string) {
  const r = spawnSync('git', ['commit', '-qm', message], { cwd: dir, encoding: 'utf8', env: CLEAN_ENV })
  if (r.status !== 0) throw new Error(`git commit 失败（退出码 ${r.status}）：\n${r.stderr}`)
}

function committedReceipts(dir: string): { spec: string; receipt: string }[] {
  return git(dir, ['show', `HEAD:${RECEIPTS_PATH}`]).split('\n').filter(Boolean).map(l => JSON.parse(l))
}

const SPEC_A = `# 规格 A

## 变更

做 A。

## 决策记录

| # | 决策 | 依据 |
|---|---|---|
| D1 | 做 A | 需要 |

## 验证

- [ ] 跑 A。

## 设计文档影响

DESIGN_SYNC: none。
`

const SPEC_B = `# 规格 B

## 变更

做 B。

## 决策记录

| # | 决策 | 依据 |
|---|---|---|
| D1 | 做 B | 需要 |

## 验证

- [ ] 跑 B。

## 设计文档影响

DESIGN_SYNC: none。
`

describe('规格收据多绑定', () => {
  it('一次提交带两份合格规格时两份都进入候选', () => {
    const dir = makeRepo()
    writeSpec(dir, '2026-12-08-a.md', SPEC_A)
    writeSpec(dir, '2026-12-08-b.md', SPEC_B)
    git(dir, ['add', '-A'])
    const found = runFindAll(dir)
    expect(found.length).toBe(2)
    expect(found.some(f => f.endsWith('2026-12-08-a.md'))).toBe(true)
    expect(found.some(f => f.endsWith('2026-12-08-b.md'))).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })

  it('只有一份合格规格时只返回一份', () => {
    const dir = makeRepo()
    writeSpec(dir, '2026-12-08-a.md', SPEC_A)
    writeSpec(dir, '2026-12-08-b.md', '# 不合格\n\n没有决策记录段。\n')
    git(dir, ['add', '-A'])
    const found = runFindAll(dir)
    expect(found.length).toBe(1)
    expect(found[0].endsWith('2026-12-08-a.md')).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })

  it('没有合格规格时返回空', () => {
    const dir = makeRepo()
    writeSpec(dir, '2026-12-08-a.md', '# 不合格\n')
    git(dir, ['add', '-A'])
    expect(runFindAll(dir)).toEqual([])
    rmSync(dir, { recursive: true, force: true })
  })

  it('真实提交钩子：一次提交带两份合格规格时账本随提交入库且两份各一行', () => {
    const dir = makeRepo()
    installRealHook(dir)
    branchFromBase(dir)
    writeSpec(dir, '2026-12-08-a.md', SPEC_A)
    writeSpec(dir, '2026-12-08-b.md', SPEC_B)
    git(dir, ['add', '-A'])
    commit(dir, 'two specs')
    expect(git(dir, ['ls-tree', '-r', '--name-only', 'HEAD', '--', RECEIPTS_PATH]).trim()).toBe(RECEIPTS_PATH)
    const rows = committedReceipts(dir)
    expect(rows.map(r => r.spec).sort()).toEqual([SPEC_A_REL, SPEC_B_REL])
    for (const r of rows) expect(r.receipt).toMatch(/^[0-9a-f]{40}$/)
    rmSync(dir, { recursive: true, force: true })
  })

  it('真实提交钩子：只有一份合格规格时账本只有那一行', () => {
    const dir = makeRepo()
    installRealHook(dir)
    branchFromBase(dir)
    writeSpec(dir, '2026-12-08-a.md', SPEC_A)
    writeSpec(dir, '2026-12-08-b.md', '# 不合格\n\n没有决策记录段。\n')
    git(dir, ['add', '-A'])
    commit(dir, 'one qualified spec')
    expect(committedReceipts(dir).map(r => r.spec)).toEqual([SPEC_A_REL])
    rmSync(dir, { recursive: true, force: true })
  })
})
