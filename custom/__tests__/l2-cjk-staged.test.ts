// custom/__tests__/l2-cjk-staged.test.ts
// 守门：暂存可写目录下的中文名源码文件时，L2 提交钩子必须命中可写区并拦截（无规格时）。
// 背景：git 默认 core.quotepath=on，中文名被转义成八进制串，可写目录匹配恒 miss，
// 提交绕过 spec-first（pre-push 2026-11-17 已修同一问题，本测试锁回移）。
import { describe, it, expect } from 'vitest'
import { mkdtempSync, writeFileSync, mkdirSync, cpSync, rmSync } from 'fs'
import { join } from 'path'
import { execFileSync, spawnSync } from 'child_process'
import { tmpdir } from 'os'

const ROOT = join(__dirname, '../..')
const HOOKS = join(ROOT, '.swarm-yuan/hooks')

function git(cwd: string, args: string[]) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}

function makeRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'l2-cjk-'))
  git(dir, ['init', '-q', '-b', 'main'])
  git(dir, ['config', 'user.email', 't@t'])
  git(dir, ['config', 'user.name', 't'])
  git(dir, ['config', 'commit.gpgsign', 'false'])
  const h = join(dir, '.swarm-yuan', 'hooks')
  mkdirSync(h, { recursive: true })
  for (const f of ['spec-first-lib.sh', 'spec-first-pre-commit.sh', 'precheck.conf']) {
    cpSync(join(HOOKS, f), join(h, f))
  }
  mkdirSync(join(dir, 'custom'), { recursive: true })
  writeFileSync(join(dir, 'README.md'), 'base\n')
  git(dir, ['add', '-A'])
  git(dir, ['commit', '-qm', 'base'])
  return dir
}

function runPreCommit(dir: string) {
  const r = spawnSync('bash', [join(dir, '.swarm-yuan', 'hooks', 'spec-first-pre-commit.sh')], {
    cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  })
  return { status: r.status, stderr: r.stderr || '' }
}

describe('L2 提交钩子：中文名暂存文件', () => {
  it('暂存可写目录下的中文名源码文件且无规格时被拦截', () => {
    const dir = makeRepo()
    writeFileSync(join(dir, 'custom', '中文模块.ts'), 'export const x = 1\n')
    git(dir, ['add', 'custom/中文模块.ts'])
    const r = runPreCommit(dir)
    expect(r.status).toBe(1)
    expect(r.stderr).toContain('spec-first')
    rmSync(dir, { recursive: true, force: true })
  })

  it('同一变更带合格规格时放行', () => {
    const dir = makeRepo()
    mkdirSync(join(dir, 'docs/superpowers/specs'), { recursive: true })
    writeFileSync(join(dir, 'docs/superpowers/specs/2026-12-08-cjk.md'),
      '# cjk\n\n## 变更\n\n做某事。\n\n## 决策记录\n\n| # | 决策 | 依据 |\n|---|---|---|\n| D1 | 做 | 需要 |\n\n## 验证\n\n- [ ] 跑。\n\n## 设计文档影响\n\nDESIGN_SYNC: none。\n')
    writeFileSync(join(dir, 'custom', '中文模块.ts'), 'export const x = 1\n')
    git(dir, ['add', '-A'])
    const r = runPreCommit(dir)
    expect(r.status).toBe(0)
    rmSync(dir, { recursive: true, force: true })
  })
})
