// custom/__tests__/prepush-regress-bypass-audit.test.ts
// 守门：回归矩阵在推送前门失败且 QGATE_PREPUSH_ENFORCE=0 降级放行时，必须写
// prepush-bypass 留痕（N39-19，2026-12-09）。背景：2026-12-08 22:16 的降级推送里
// sim-gates 面失败被放行，gate-deny.jsonl 在该时间窗内 0 条——批一给三处逃生门补了
// 留痕，漏了回归矩阵这一处「门没过却继续往下走」的分支。
// 做法：临时仓装真实钩子（qgate 与治理脚本全部用桩），经真实 git push 触发钩子。
import { describe, it, expect, afterAll } from 'vitest'
import { execFileSync, spawnSync } from 'child_process'
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, readFileSync, rmSync, chmodSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'

const ROOT = join(__dirname, '../..')
const HOOK_SRC = join(ROOT, '.swarm-yuan/hooks/pre-push')
const GUARD_SRC = join(ROOT, '.swarm-yuan/hooks/merge-vendor-guard.sh')
const made: string[] = []

function git(cwd: string, args: string[], env?: Record<string, string>) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, GIT_CONFIG_PARAMETERS: '', ...(env || {}) },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
}

// 桩 node 脚本：node 直接按 JS 解析执行，shebang 不参与。
function stub(root: string, rel: string, code: number, out = ''): void {
  const p = join(root, rel)
  mkdirSync(join(p, '..'), { recursive: true })
  writeFileSync(p, `${out ? `console.log(${JSON.stringify(out)});\n` : ''}process.exit(${code});\n`)
}

function makeSandbox(): { repo: string; bare: string } {
  const base = mkdtempSync(join(tmpdir(), 'prepush-bypass-audit-'))
  made.push(base)
  const repo = join(base, 'repo')
  const bare = join(base, 'origin.git')
  git(base, ['init', '-q', '-b', 'main', repo])
  git(base, ['init', '-q', '--bare', bare])
  git(repo, ['remote', 'add', 'origin', bare])
  git(repo, ['config', 'user.email', 't@t'])
  git(repo, ['config', 'user.name', 't'])
  git(repo, ['config', 'commit.gpgsign', 'false'])
  // 真实钩子 + 其 source 的 guard 库
  mkdirSync(join(repo, '.swarm-yuan', 'hooks'), { recursive: true })
  copyFileSync(HOOK_SRC, join(repo, '.swarm-yuan', 'hooks', 'pre-push'))
  copyFileSync(GUARD_SRC, join(repo, '.swarm-yuan', 'hooks', 'merge-vendor-guard.sh'))
  chmodSync(join(repo, '.swarm-yuan', 'hooks', 'pre-push'), 0o755)
  // 主检出靠仓配置把钩子目录指到 .swarm-yuan/hooks——临时仓同样要设，否则钩子不触发
  git(repo, ['config', 'core.hooksPath', '.swarm-yuan/hooks'])
  // qgate 桩：src 存在 + dist 比 src 新（87 行），plan/run 输出空 = 无 L0 门
  mkdirSync(join(repo, 'custom', 'qgate', 'src'), { recursive: true })
  mkdirSync(join(repo, 'custom', 'qgate', 'dist'), { recursive: true })
  writeFileSync(join(repo, 'custom', 'qgate', 'src', 'cli.ts'), '// stub\n')
  writeFileSync(join(repo, 'custom', 'qgate', 'dist', 'cli.js'), 'process.exit(0);\n')
  // 治理脚本桩：健康体检/标题 lint/合并不变量过，回归矩阵失败（触发 N39-19 降级分支）
  stub(repo, 'scripts/qgate-health.mjs', 0)
  stub(repo, 'scripts/governance-lint.mjs', 0)
  stub(repo, 'scripts/merge-invariants.mjs', 0)
  stub(repo, 'scripts/regression-matrix.mjs', 1, '[regress] 桩：推送前档失败')
  stub(repo, 'config/regression-matrix.json', 0, '{}')
  return { repo, bare }
}

function pushAndReadLedger(repo: string, bare: string): { rc: number; ledger: string } {
  const r = spawnSync('git', ['push', 'origin', 'main'], {
    cwd: repo,
    encoding: 'utf8',
    env: { ...process.env, QGATE_PREPUSH_ENFORCE: '0', GIT_CONFIG_PARAMETERS: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let ledger = ''
  try {
    ledger = readFileSync(join(repo, '.swarm-yuan', 'gate-deny.jsonl'), 'utf8')
  } catch {
    ledger = ''
  }
  return { rc: r.status ?? -1, ledger }
}

afterAll(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true })
})

describe('回归矩阵降级放行的留痕（N39-19）', () => {
  it('回归矩阵失败且 ENFORCE=0 时推送放行，账本新增带退出码的 prepush-bypass 记录', () => {
    const { repo, bare } = makeSandbox()
    writeFileSync(join(repo, 'a.txt'), 'v1\n')
    git(repo, ['add', '-A'])
    git(repo, ['commit', '-qm', 'base'])
    // 设 origin/main 远端跟踪引用：钩子算推送范围时 merge-base 用它
    git(repo, ['update-ref', 'refs/remotes/origin/main', 'HEAD'])
    writeFileSync(join(repo, 'a.txt'), 'v2\n')
    git(repo, ['add', '-A'])
    git(repo, ['commit', '-qm', 'change'])
    const { rc, ledger } = pushAndReadLedger(repo, bare)
    // 降级档放行：推送本身成功
    expect(rc).toBe(0)
    // N39-19 修复前：账本没有 regression-matrix 记录；修复后：带退出码的留痕在场
    expect(ledger).toContain('"gates":"prepush-bypass"')
    expect(ledger).toContain('regression-matrix rc=1')
  })

  it('回归矩阵失败且 ENFORCE=1 时推送被拦（防修复误伤强制档）', () => {
    const { repo, bare } = makeSandbox()
    writeFileSync(join(repo, 'a.txt'), 'v1\n')
    git(repo, ['add', '-A'])
    git(repo, ['commit', '-qm', 'base'])
    git(repo, ['update-ref', 'refs/remotes/origin/main', 'HEAD'])
    writeFileSync(join(repo, 'a.txt'), 'v2\n')
    git(repo, ['add', '-A'])
    git(repo, ['commit', '-qm', 'change'])
    const r = spawnSync('git', ['push', 'origin', 'main'], {
      cwd: repo,
      encoding: 'utf8',
      env: { ...process.env, QGATE_PREPUSH_ENFORCE: '1', GIT_CONFIG_PARAMETERS: '' },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    expect(r.status).not.toBe(0)
  })
})
