// custom/__tests__/precommit-vendor-guard.test.ts
// 守门：pre-commit 垫片 vendor 挡护（2026-10-26 D4 挂账清偿；2026-12-08 批一扩展合并收尾态不动 vendor）。
// 背景：2026-10-24 首装版（b7ef6874）带两条职责（spec-first 委托 + vendor 自动撤出），
// 但装配模板未回移，次日全量重生成（ed382ccfa）把挡护段抹掉——AGENTS.md「pre-commit
// 自动撤出」自此空转两天。本测试锁「模板↔产物双向同步」：任一侧丢失挡护三要素当场红。
// 2026-12-08 批一：合并、拣选、回退收尾时提交钩子不动暂存区里的 vendor/（放行），
// 丢内容的兜底是推送前核对（dd694124d 事故根治）。
import { describe, it, expect } from 'vitest'
import { readFileSync, statSync, mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'fs'
import { resolve, join } from 'path'
import { execFileSync, spawnSync } from 'child_process'
import { tmpdir } from 'os'

const ROOT = resolve(__dirname, '../..')
const SHIM = readFileSync(resolve(ROOT, '.swarm-yuan/hooks/pre-commit'), 'utf8')
const GEN = readFileSync(resolve(ROOT, 'skills/swarm-yuan/scripts/generate-skill.sh'), 'utf8')

// 挡护三要素：逃生开关判定 / 暂存面探测 / 自动撤出
const GUARD_PROBE = 'git diff --cached --name-only HEAD -- vendor/'
const GUARD_RESET = 'git reset -q HEAD -- vendor/'
const GUARD_ESCAPE_NE = '"1"'

function git(cwd: string, args: string[], env: Record<string, string> = {}) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] })
}

function gitOk(cwd: string, args: string[], env: Record<string, string> = {}) {
  try { return git(cwd, args, env) } catch (e: any) { console.log('gitOk error:', args.join(' '), e.message); return '' }
}

function gitMust(cwd: string, args: string[], env: Record<string, string> = {}) {
  try { return git(cwd, args, env) } catch (e: any) { console.log('gitMust error:', args.join(' '), e.message); throw e }
}

function gitWithStderr(cwd: string, args: string[], env: Record<string, string> = {}) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] })
  return { stdout: r.stdout || '', stderr: r.stderr || '', status: r.status }
}

function makeRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'precommit-vendor-guard-'))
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

function installShim(dir: string) {
  const hooksDir = join(dir, '.swarm-yuan', 'hooks')
  mkdirSync(hooksDir, { recursive: true })
  writeFileSync(join(hooksDir, 'pre-commit'), SHIM, { mode: 0o755 })
  git(dir, ['config', 'core.hooksPath', '.swarm-yuan/hooks'])
}

describe('pre-commit 垫片 vendor 挡护（模板↔产物双向同步）', () => {
  it('垫片：spec-first 委托带缺席 fail-open（全新克隆不死锁）', () => {
    expect(SHIM).toContain('git rev-parse --show-toplevel')
    expect(SHIM).toContain('if [ -n "$SF" ]; then')
    expect(SHIM).toContain('bash "$SF" "$@" || exit $?')
    expect(SHIM).toContain('L2 降级跳过')
    expect(SHIM).not.toContain('/Users/') // 禁写死作者机器路径
  })

  it('垫片：vendor 注入态自动撤出 + VENDOR_SYNC=1 逃生通道', () => {
    expect(SHIM).toContain('${VENDOR_SYNC:-0}')
    expect(SHIM).toContain(GUARD_ESCAPE_NE)
    expect(SHIM).toContain(GUARD_PROBE)
    expect(SHIM).toContain(GUARD_RESET)
    expect(SHIM).toContain('已自动撤出暂存区')
    expect(SHIM).toContain('\nexit 0\n')
    expect(SHIM.trimEnd().split('\n').pop()!.startsWith('# swarm-yuan: shim-template-hash=')).toBe(true) // 6e：标记行是末行
  })

  it('垫片：合并/拣选/回退进行中不动 vendor', () => {
    expect(SHIM).toContain('MERGE_HEAD')
    expect(SHIM).toContain('CHERRY_PICK_HEAD')
    expect(SHIM).toContain('REVERT_HEAD')
    expect(SHIM).toContain('不自动撤出')
  })

  it('装配模板：挡护段已回移（重生成不得再丢——D2 根因锁）', () => {
    expect(GEN).toContain('\\${VENDOR_SYNC:-0}')   // heredoc 转义形态
    expect(GEN).toContain(GUARD_PROBE)
    expect(GEN).toContain(GUARD_RESET)
    expect(GEN).toContain('已自动撤出暂存区')
    expect(GEN).toContain('\\$SF')                  // 产物字面量 $SF 的模板转义
    expect(GEN).toContain('MERGE_HEAD')
    expect(GEN).toContain('CHERRY_PICK_HEAD')
    expect(GEN).toContain('REVERT_HEAD')
  })

  it('垫片保持可执行位（装配产物形态）', () => {
    const mode = statSync(resolve(ROOT, '.swarm-yuan/hooks/pre-commit')).mode
    expect(mode & 0o111).not.toBe(0) // 至少一组可执行位
  })

  it('模板与产物逐字节一致（heredoc 还原后；6e 起产物=模板体+hash 标记行，标记哈希须与模板体吻合）', () => {
    // 从生成器里取出 _fg_install_precommit 的 heredoc 正文（6e 起先写临时文件再装配）
    const m = GEN.match(/cat > "\$_shim_tmp" <<PCEOF\n([\s\S]*?)\nPCEOF/)
    expect(m).not.toBeNull()
    const template = m![1].replace(/\\\$/g, '$')
    const lines = SHIM.split('\n')
    const hashLine = lines.find((l) => l.startsWith('# swarm-yuan: shim-template-hash='))
    expect(hashLine, '产物带模板 hash 标记（升级刷新三态的判据）').toBeDefined()
    const body = lines.filter((l) => !l.startsWith('# swarm-yuan: shim-template-hash=')).join('\n').replace(/\n$/, '')
    expect(body).toBe(template)
    const { createHash } = require('node:crypto') as typeof import('node:crypto')
    expect(createHash('sha256').update(template + '\n').digest('hex').slice(0, 16)).toBe(hashLine!.slice(-16))
  })
})

describe('pre-commit 垫片行为（临时仓库）', () => {
  it('普通提交暂存 vendor/ 自动撤出并成功提交', () => {
    const dir = makeRepo()
    installShim(dir)
    writeFileSync(join(dir, 'vendor', 'f'), 'v2\n')
    git(dir, ['add', 'vendor/f'])
    const r = gitWithStderr(dir, ['commit', '-m', 'test'])
    expect(r.status).toBe(0)
    expect(r.stderr).toContain('已自动撤出暂存区')
    expect(git(dir, ['show', 'HEAD:vendor/f'])).toBe('v1\n')
    rmSync(dir, { recursive: true, force: true })
  })

  it('冲突合并收尾：vendor 变更不被自动撤出（dd694124d 事故形态）', () => {
    const dir = makeRepo()
    installShim(dir)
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
    const r = gitWithStderr(dir, ['commit', '-m', 'merge resolved'])
    expect(r.status).toBe(0)
    expect(r.stderr).toContain('不自动撤出')
    // 合并提交保留了分支侧 vendor 变更
    expect(git(dir, ['show', 'HEAD:vendor/f'])).toBe('v2\n')
    rmSync(dir, { recursive: true, force: true })
  })

  it('无冲突合并：vendor 变更随自动合并提交保留', () => {
    const dir = makeRepo()
    installShim(dir)
    git(dir, ['checkout', '-qb', 'feat'])
    writeFileSync(join(dir, 'vendor', 'f'), 'v2\n')
    git(dir, ['add', '-A'])
    git(dir, ['commit', '-qm', 'feat'], { VENDOR_SYNC: '1' })
    git(dir, ['checkout', '-qf', 'main'])
    writeFileSync(join(dir, 'x.txt'), 'x\n')
    git(dir, ['add', '-A'])
    git(dir, ['commit', '-qm', 'other'])
    git(dir, ['merge', '--no-ff', 'feat', '-m', 'merge'])
    expect(git(dir, ['show', 'HEAD:vendor/f'])).toBe('v2\n')
    rmSync(dir, { recursive: true, force: true })
  })

  it('冲突拣选收尾：vendor 变更不被自动撤出', () => {
    const dir = makeRepo()
    installShim(dir)
    git(dir, ['checkout', '-qb', 'feat'])
    writeFileSync(join(dir, 'vendor', 'f'), 'v2\n')
    writeFileSync(join(dir, 'c.txt'), 'feat\n')
    git(dir, ['add', '-A'])
    git(dir, ['commit', '-qm', 'feat'], { VENDOR_SYNC: '1' })
    const feat = git(dir, ['rev-parse', 'HEAD']).trim()
    git(dir, ['checkout', '-qf', 'main'])
    writeFileSync(join(dir, 'c.txt'), 'main\n')
    git(dir, ['add', '-A'])
    git(dir, ['commit', '-qm', 'mainchange'])
    try { git(dir, ['cherry-pick', feat]) } catch { /* 冲突预期 */ }
    writeFileSync(join(dir, 'c.txt'), 'resolved\n')
    git(dir, ['add', 'c.txt'])
    const r = gitWithStderr(dir, ['-c', 'core.editor=true', 'cherry-pick', '--continue'])
    expect(r.status).toBe(0)
    expect(r.stderr).toContain('不自动撤出')
    expect(git(dir, ['show', 'HEAD:vendor/f'])).toBe('v2\n')
    rmSync(dir, { recursive: true, force: true })
  })
})
