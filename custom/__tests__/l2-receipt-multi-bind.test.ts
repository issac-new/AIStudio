// custom/__tests__/l2-receipt-multi-bind.test.ts
// 守门：规格收据一次提交绑定全部合格规格（2026-12-08 批一）。
// 背景：spf_find_governing_spec 只返回第一份合格规格，一次提交带多份规格时其余拿不到收据。
import { describe, it, expect } from 'vitest'
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, readFileSync } from 'fs'
import { join } from 'path'
import { execFileSync } from 'child_process'
import { tmpdir } from 'os'

const ROOT = join(__dirname, '../..')
const LIB = join(ROOT, '.swarm-yuan/hooks/spec-first-lib.sh')

function git(cwd: string, args: string[], env: Record<string, string> = {}) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] })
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
  const out = execFileSync('bash', ['-c', script], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  return out ? out.split('\n') : []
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
})
