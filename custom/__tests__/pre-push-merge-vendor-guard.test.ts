// custom/__tests__/pre-push-merge-vendor-guard.test.ts
// 守门：推送前核对合并提交是否丢掉分支侧 vendor 基线变更（2026-12-08 批一）。
// 背景：dd694124d 合并提交里 vendor 树对象与第一父相同，分支侧 1316 个文件丢失；
// 提交钩子只在合并收尾时拦，推送前需要再核一次。
import { describe, it, expect } from 'vitest'
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'fs'
import { join } from 'path'
import { execFileSync } from 'child_process'
import { tmpdir } from 'os'

const ROOT = join(__dirname, '../..')
const GUARD_LIB = join(ROOT, '.swarm-yuan/hooks/merge-vendor-guard.sh')

function git(cwd: string, args: string[], env: Record<string, string> = {}) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] })
}

function makeRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'prepush-merge-vendor-guard-'))
  git(dir, ['init', '-q', '-b', 'main'])
  git(dir, ['config', 'user.email', 't@t'])
  git(dir, ['config', 'user.name', 't'])
  git(dir, ['config', 'commit.gpgsign', 'false'])
  mkdirSync(join(dir, 'vendor'), { recursive: true })
  writeFileSync(join(dir, 'vendor', 'f'), 'v1\n')
  writeFileSync(join(dir, 'c.txt'), 'base\n')
  git(dir, ['add', '-A'])
  git(dir, ['commit', '-qm', 'base'])
  return dir
}

function runGuard(dir: string, base: string, tip: string): string {
  const script = `. "${GUARD_LIB}"; merge_vendor_drop_check "${base}" "${tip}"`
  return execFileSync('sh', ['-c', script], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}

describe('merge-vendor-guard（推送前核对）', () => {
  it('正常合并不报丢内容', () => {
    const dir = makeRepo()
    git(dir, ['checkout', '-qb', 'feat'])
    writeFileSync(join(dir, 'vendor', 'f'), 'v2\n')
    git(dir, ['add', '-A'])
    git(dir, ['commit', '-qm', 'feat'], { VENDOR_SYNC: '1' })
    git(dir, ['checkout', '-qf', 'main'])
    writeFileSync(join(dir, 'c.txt'), 'main\n')
    git(dir, ['add', '-A'])
    git(dir, ['commit', '-qm', 'mainchange'])
    git(dir, ['merge', '--no-ff', 'feat', '-m', 'merge'])
    const base = git(dir, ['rev-parse', 'HEAD^1']).trim()
    const tip = git(dir, ['rev-parse', 'HEAD']).trim()
    expect(runGuard(dir, base, tip)).toBe('')
    rmSync(dir, { recursive: true, force: true })
  })

  it('事故形态：合并提交丢掉分支侧 vendor 变更即报', () => {
    const dir = makeRepo()
    git(dir, ['checkout', '-qb', 'feat'])
    writeFileSync(join(dir, 'vendor', 'f'), 'v2\n')
    writeFileSync(join(dir, 'c.txt'), 'feat\n')
    git(dir, ['add', '-A'])
    git(dir, ['commit', '-qm', 'feat'], { VENDOR_SYNC: '1' })
    git(dir, ['checkout', '-qf', 'main'])
    writeFileSync(join(dir, 'c.txt'), 'main\n')
    git(dir, ['add', '-A'])
    git(dir, ['commit', '-qm', 'mainchange'])
    try { git(dir, ['merge', '--no-ff', 'feat', '-m', 'merge']) } catch { /* 冲突预期 */ }
    writeFileSync(join(dir, 'c.txt'), 'resolved\n')
    git(dir, ['add', 'c.txt'])
    // 模拟事故：把 vendor/ 撤出暂存区再提交
    git(dir, ['reset', '-q', 'HEAD', '--', 'vendor/'])
    git(dir, ['commit', '-qm', 'merge resolved'])
    const base = git(dir, ['rev-parse', 'HEAD^1']).trim()
    const tip = git(dir, ['rev-parse', 'HEAD']).trim()
    const out = runGuard(dir, base, tip)
    expect(out).toBe(tip)
    rmSync(dir, { recursive: true, force: true })
  })

  it('分支没有 vendor 变更的合并不报', () => {
    const dir = makeRepo()
    git(dir, ['checkout', '-qb', 'feat'])
    writeFileSync(join(dir, 'feat.txt'), 'feat\n')
    git(dir, ['add', '-A'])
    git(dir, ['commit', '-qm', 'feat'])
    git(dir, ['checkout', '-qf', 'main'])
    writeFileSync(join(dir, 'c.txt'), 'main\n')
    git(dir, ['add', '-A'])
    git(dir, ['commit', '-qm', 'mainchange'])
    git(dir, ['merge', '--no-ff', 'feat', '-m', 'merge'])
    const base = git(dir, ['rev-parse', 'HEAD^1']).trim()
    const tip = git(dir, ['rev-parse', 'HEAD']).trim()
    expect(runGuard(dir, base, tip)).toBe('')
    rmSync(dir, { recursive: true, force: true })
  })

  it('无冲突合并不报', () => {
    const dir = makeRepo()
    git(dir, ['checkout', '-qb', 'feat'])
    writeFileSync(join(dir, 'vendor', 'f'), 'v2\n')
    git(dir, ['add', '-A'])
    git(dir, ['commit', '-qm', 'feat'])
    git(dir, ['checkout', '-qf', 'main'])
    writeFileSync(join(dir, 'x.txt'), 'x\n')
    git(dir, ['add', '-A'])
    git(dir, ['commit', '-qm', 'other'])
    git(dir, ['merge', '--no-ff', 'feat', '-m', 'merge'])
    const base = git(dir, ['rev-parse', 'HEAD^1']).trim()
    const tip = git(dir, ['rev-parse', 'HEAD']).trim()
    expect(runGuard(dir, base, tip)).toBe('')
    rmSync(dir, { recursive: true, force: true })
  })

  it('把主干合进分支（反向同步）不报：分支侧 vendor 比主干新，主干自共同祖先起 vendor 未变', () => {
    // 2026-12-23 v1.0.36 发版轮实录：分支里带着 vendor 换血，把主干同步合进分支后，
    // 合并提交的第二父是主干（vendor 旧）、第一父是分支（vendor 新）。旧判据拿第二父与第一父比，
    // 把「分支侧的 vendor 变更完整保留」误报成「丢掉了分支侧的 vendor 变更」，推送被拦。
    const dir = makeRepo()
    const root = git(dir, ['rev-parse', 'HEAD']).trim()
    git(dir, ['checkout', '-qb', 'feat'])
    writeFileSync(join(dir, 'vendor', 'f'), 'v2\n')
    git(dir, ['add', '-A'])
    git(dir, ['commit', '-qm', 'feat'], { VENDOR_SYNC: '1' })
    git(dir, ['checkout', '-qf', 'main'])
    writeFileSync(join(dir, 'c.txt'), 'main\n')
    git(dir, ['add', '-A'])
    git(dir, ['commit', '-qm', 'mainchange'])
    git(dir, ['checkout', '-qf', 'feat'])
    git(dir, ['merge', '--no-ff', 'main', '-m', "Merge branch 'main' into feat"])
    const tip = git(dir, ['rev-parse', 'HEAD']).trim()
    expect(git(dir, ['rev-parse', 'HEAD:vendor']).trim()).toBe(git(dir, ['rev-parse', 'HEAD^1:vendor']).trim())
    expect(runGuard(dir, root, tip)).toBe('')
    rmSync(dir, { recursive: true, force: true })
  })

  it('反向同步里主干一侧的 vendor 变更被丢弃仍然报', () => {
    // 对照：第二父（主干）自己改过 vendor，合并提交却与第一父的 vendor 树相同——这是真丢内容。
    const dir = makeRepo()
    const root = git(dir, ['rev-parse', 'HEAD']).trim()
    git(dir, ['checkout', '-qb', 'feat'])
    writeFileSync(join(dir, 'feat.txt'), 'feat\n')
    writeFileSync(join(dir, 'c.txt'), 'feat\n')
    git(dir, ['add', '-A'])
    git(dir, ['commit', '-qm', 'feat'])
    git(dir, ['checkout', '-qf', 'main'])
    writeFileSync(join(dir, 'vendor', 'f'), 'v2\n')
    writeFileSync(join(dir, 'c.txt'), 'main\n')
    git(dir, ['add', '-A'])
    git(dir, ['commit', '-qm', 'main vendor change'], { VENDOR_SYNC: '1' })
    git(dir, ['checkout', '-qf', 'feat'])
    try { git(dir, ['merge', '--no-ff', 'main', '-m', 'merge']) } catch { /* 冲突预期 */ }
    writeFileSync(join(dir, 'c.txt'), 'resolved\n')
    git(dir, ['add', 'c.txt'])
    git(dir, ['reset', '-q', 'HEAD', '--', 'vendor/'])
    git(dir, ['commit', '-qm', 'merge resolved'])
    const tip = git(dir, ['rev-parse', 'HEAD']).trim()
    expect(runGuard(dir, root, tip)).toBe(tip)
    rmSync(dir, { recursive: true, force: true })
  })
})
