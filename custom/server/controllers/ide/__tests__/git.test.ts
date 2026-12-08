// IDE Git 控制器守门测试：解析纯函数 + 临时目录真实 git e2e（本机 git 为
// 零外部依赖的本地工具，与 terminal-tools.test.ts 的真实探测同口径）。
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { execFileSync } from 'child_process'
import ideGitRouter, {
  parseGitStatus,
  isSafeRelativeFile,
  isSafeBranchName,
  gitTimeoutMs,
  type GitStatus,
} from '../git'
import { setWorkspaceAccessDepsForTests } from '../../../zcode/workspace-access'

describe('parseGitStatus', () => {
  it('parses branch header with ahead/behind and upstream', () => {
    const status = parseGitStatus('/repo', [
      '## feat/x...origin/feat/x [ahead 2, behind 1]',
      ' M packages/a.ts',
      'A  packages/b.ts',
    ].join('\n'))
    expect(status.branch).toBe('feat/x')
    expect(status.upstream).toBe('origin/feat/x')
    expect(status.ahead).toBe(2)
    expect(status.behind).toBe(1)
    expect(status.changes).toHaveLength(2)
  })

  it('classifies untracked/renamed/conflicted/deleted kinds', () => {
    const status = parseGitStatus('/repo', [
      '## main',
      '?? new-file.txt',
      'R  old-name.ts -> new-name.ts',
      'UU both-edited.ts',
      ' D gone.ts',
    ].join('\n'))
    const kinds = Object.fromEntries(status.changes.map((c) => [c.file, c.kind]))
    expect(kinds['new-file.txt']).toBe('untracked')
    expect(kinds['new-name.ts']).toBe('renamed')
    const renamed = status.changes.find((c) => c.file === 'new-name.ts')
    expect(renamed?.renamedFrom).toBe('old-name.ts')
    expect(kinds['both-edited.ts']).toBe('conflicted')
    expect(kinds['gone.ts']).toBe('deleted')
  })

  it('marks detached HEAD', () => {
    const status = parseGitStatus('/repo', '## HEAD (no branch)')
    expect(status.detached).toBe(true)
    expect(status.branch).toBe('HEAD')
  })

  it('空仓分支头「No commits yet on main」取尾段，不显示整句提示语', () => {
    const status = parseGitStatus('/repo', '## No commits yet on main')
    expect(status.branch).toBe('main')
    expect(status.detached).toBe(false)
  })

  it('文件名字面含 " -> " 不误判 rename（引号段外的分隔才有效）', () => {
    const status = parseGitStatus('/repo', [
      '## main',
      '?? "a -> b.txt"',
      'R  "old \\"x\\"" -> "new -> keep.ts"',
    ].join('\n'))
    const untracked = status.changes.find((c) => c.file.includes('a -> b.txt'))
    expect(untracked?.kind).toBe('untracked')
    expect(untracked?.renamedFrom).toBeNull()
    const renamed = status.changes.find((c) => c.file === 'new -> keep.ts')
    expect(renamed?.kind).toBe('renamed')
    expect(renamed?.renamedFrom).toBe('old "x"')
  })

  it('isSafeBranchName 放行中文/Unicode 分支名，仍拒选项注入位', () => {
    expect(isSafeBranchName('功能/支付重构')).toBe(true)
    expect(isSafeBranchName('feat/中文-分支_v2')).toBe(true)
    expect(isSafeBranchName('-detach')).toBe(false)
    expect(isSafeBranchName('.hidden')).toBe(false)
    expect(isSafeBranchName('has space')).toBe(false)
    expect(isSafeBranchName('bad~char')).toBe(false)
  })

  it('unquotes C-style octal paths back to UTF-8 (core.quotepath 默认开启)', () => {
    // "中文.txt" 的 UTF-8 字节：中=E4B8AD 文=E69687 → git 输出 \344\270\255\346\226\207
    const status = parseGitStatus('/repo', [
      '## main',
      '?? "\\344\\270\\255\\346\\226\\207.txt"',
    ].join('\n'))
    expect(status.changes).toHaveLength(1)
    expect(status.changes[0].file).toBe('中文.txt')
  })

  it('unquotes escaped quote/backslash inside quoted path', () => {
    const status = parseGitStatus('/repo', [
      '## main',
      ' M "a\\"b\\\\c\\344\\270\\255.ts"',
    ].join('\n'))
    // \344\270\255 即「中」的 UTF-8 三字节
    expect(status.changes[0].file).toBe('a"b\\c中.ts')
  })

  it('decodes rename source and target both sides', () => {
    const status = parseGitStatus('/repo', [
      '## main',
      'R  "old\\344\\270\\255.ts" -> "new\\346\\226\\207.ts"',
    ].join('\n'))
    expect(status.changes[0].file).toBe('new文.ts')
    expect(status.changes[0].renamedFrom).toBe('old中.ts')
  })
})

describe('isSafeRelativeFile', () => {
  it('accepts plain relative paths', () => {
    expect(isSafeRelativeFile('src/a.ts')).toBe(true)
    expect(isSafeRelativeFile('deep/nested/dir/file.md')).toBe(true)
  })

  it('rejects absolute, traversal, windows-drive and empty', () => {
    expect(isSafeRelativeFile('/etc/passwd')).toBe(false)
    expect(isSafeRelativeFile('../outside.ts')).toBe(false)
    expect(isSafeRelativeFile('a/../../b.ts')).toBe(false)
    expect(isSafeRelativeFile('C:\\repo\\file')).toBe(false)
    expect(isSafeRelativeFile('')).toBe(false)
    expect(isSafeRelativeFile('.')).toBe(false)
  })
})

describe('git e2e (real git in temp dir)', () => {
  function makeRepo(): { dir: string; cleanup: () => void } {
    const dir = mkdtempSync(join(tmpdir(), 'ide-git-'))
    const git = (args: string[]) => execFileSync('git', args, { cwd: dir })
    git(['init', '-b', 'main'])
    git(['config', 'user.email', 'ide@test'])
    git(['config', 'user.name', 'ide-test'])
    writeFileSync(join(dir, 'base.txt'), 'base\n')
    git(['add', 'base.txt'])
    git(['commit', '-m', 'init'])
    return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) }
  }

  it('status reflects staged/unstaged/untracked after real operations', () => {
    const repo = makeRepo()
    try {
      writeFileSync(join(repo.dir, 'base.txt'), 'base\nedited\n')
      writeFileSync(join(repo.dir, 'added.txt'), 'new\n')
      mkdirSync(join(repo.dir, 'sub'))
      writeFileSync(join(repo.dir, 'sub', 'u.ts'), 'x\n')
      const git = (args: string[]) => execFileSync('git', args, { cwd: repo.dir })
      git(['add', 'added.txt'])
      // 与控制器同参数（-uall 展开未跟踪目录）
      const out = git(['status', '--porcelain=v1', '-b', '-uall']).toString()
      const status: GitStatus = parseGitStatus(repo.dir, out)
      expect(status.branch).toBe('main')
      const byFile = Object.fromEntries(status.changes.map((c) => [c.file, c]))
      expect(byFile['base.txt'].indexStatus).toBe(' ')
      expect(byFile['base.txt'].worktreeStatus).toBe('M')
      expect(byFile['added.txt'].indexStatus).toBe('A')
      expect(byFile['sub/u.ts'].kind).toBe('untracked')
    } finally {
      repo.cleanup()
    }
  })

  it('non-ASCII filename: status 输出还原为 UTF-8 且还原路径可直接 stage（面板闭环）', () => {
    const repo = makeRepo()
    try {
      const name = '中文文件.txt'
      writeFileSync(join(repo.dir, name), '内容\n')
      const git = (args: string[]) => execFileSync('git', args, { cwd: repo.dir })
      const out = git(['status', '--porcelain=v1', '-b', '-uall']).toString()
      expect(out).toContain('"\\344') // git 默认 quotepath 引用八进制转义
      const status: GitStatus = parseGitStatus(repo.dir, out)
      const decoded = status.changes.find((c) => c.file === name)
      expect(decoded?.kind).toBe('untracked')
      // 面板 stage 即用还原路径回传 git：还原错误时这里 pathspec 失配抛错
      git(['add', '--', name])
      const out2 = git(['status', '--porcelain=v1', '-b', '-uall']).toString()
      expect(parseGitStatus(repo.dir, out2).changes[0].indexStatus).toBe('A')
    } finally {
      repo.cleanup()
    }
  })
})


// ── M4：分支列表 / 切换（与控制器同参数口径的真实 git e2e）──
describe('git branches/checkout（M4 分支切换）', () => {
  function makeRepo() {
    const dir = mkdtempSync(join(tmpdir(), 'ide-git-branch-'))
    const git = (args: string[]) => execFileSync('git', args, { cwd: dir })
    git(['init', '-b', 'main'])
    git(['config', 'user.email', 'ide@test'])
    git(['config', 'user.name', 'ide-test'])
    writeFileSync(join(dir, 'a.txt'), 'a\n')
    git(['add', 'a.txt'])
    git(['commit', '-m', 'init'])
    return { dir, git, cleanup: () => rmSync(dir, { recursive: true, force: true }) }
  }

  it('branch --format 输出按 NUL 拆分（与 /branches 端点同口径），当前分支带 * 标记', () => {
    const repo = makeRepo()
    try {
      repo.git(['checkout', '-b', 'feature-x'])
      const out = repo.git(['branch', '--format=%(refname:short)%00%(HEAD)']).toString()
      const rows = out.split('\n').map(l => l.trim()).filter(Boolean).map(l => {
        const [name, head] = l.split('\u0000')
        return { name, current: head === '*' }
      })
      expect(rows.map(r => r.name).sort()).toEqual(['feature-x', 'main'])
      expect(rows.find(r => r.name === 'feature-x')?.current).toBe(true)
      expect(rows.find(r => r.name === 'main')?.current).toBe(false)
    } finally {
      repo.cleanup()
    }
  })

  it('checkout 真实切换；端点同款分支名白名单（isSafeBranchName 单一事实源）拒绝注入', () => {
    const repo = makeRepo()
    try {
      repo.git(['checkout', '-b', 'feature-y'])
      repo.git(['checkout', 'main'])
      expect(repo.git(['rev-parse', '--abbrev-ref', 'HEAD']).toString().trim()).toBe('main')
      // 与控制器 checkout 端点同源白名单（导入而非复制，防两处漂移）
      expect(isSafeBranchName('feature/abc-v1.2')).toBe(true)
      expect(isSafeBranchName('a;rm -rf')).toBe(false)
      expect(isSafeBranchName('$(pwd)')).toBe(false)
      // git 选项不得当分支名注入（--detach 会静默分离 HEAD）
      expect(isSafeBranchName('--detach')).toBe(false)
      expect(isSafeBranchName('--orphan')).toBe(false)
      expect(isSafeBranchName('-b')).toBe(false)
    } finally {
      repo.cleanup()
    }
  })

  it('gitTimeoutMs：读类 10s，变更类 120s（-C <root> 前缀被跳过）', () => {
    expect(gitTimeoutMs(['-C', '/repo', 'status', '--porcelain=v1'])).toBe(10_000)
    expect(gitTimeoutMs(['-C', '/repo', 'diff', '--cached'])).toBe(10_000)
    expect(gitTimeoutMs(['-C', '/repo', 'log', '-n', '100'])).toBe(10_000)
    expect(gitTimeoutMs(['-C', '/repo', 'branch', '--format=x'])).toBe(10_000)
    expect(gitTimeoutMs(['-C', '/repo', 'push'])).toBe(120_000)
    expect(gitTimeoutMs(['-C', '/repo', 'checkout', 'feature-x'])).toBe(120_000)
    expect(gitTimeoutMs(['-C', '/repo', 'commit', '-m', 'msg'])).toBe(120_000)
    expect(gitTimeoutMs(['-C', '/repo', 'add', '--', 'a.ts'])).toBe(120_000)
  })
})

// ── X1 归属闸（2026-12-08 批二）：8 个接口解析出 root 后统一过 workspaceAccessDenied ──
// 此前只校验 root 是绝对路径且是 git 仓库——开启鉴权的部署里普通用户可对任意路径
// push/checkout。归属口径与引擎面/automations 同一道（workspace-access.ts）。
type FakeCtx = {
  query: Record<string, string>
  request: { body: Record<string, unknown> }
  state: Record<string, unknown>
  status: number
  body: unknown
}
type Handler = (ctx: FakeCtx) => Promise<void>

/** 从 @koa/router 的 layer 栈取裸 handler（zcode-engine-controller.test.ts 同款范式）。 */
function handlerFor(method: string, path: string): Handler {
  const layers = (ideGitRouter as unknown as {
    stack: Array<{ path: string; methods: string[]; stack: Handler[] }>
  }).stack
  const layer = layers.find((l) => l.path === `/api/ide/git${path}` && l.methods.includes(method))
  if (!layer) throw new Error(`route not found: ${method} ${path}`)
  return layer.stack[layer.stack.length - 1]
}

function makeCtx(parts: { query?: Record<string, string>; body?: Record<string, unknown> }, state: Record<string, unknown> = {}): FakeCtx {
  return { query: parts.query ?? {}, request: { body: parts.body ?? {} }, state, status: 200, body: undefined }
}

/** 8 个接口的最小合法入参（root 由用例注入）。 */
const GIT_ENDPOINTS: Array<{ method: string; path: string; parts: (root: string) => { query?: Record<string, string>; body?: Record<string, unknown> } }> = [
  { method: 'GET', path: '/status', parts: (root) => ({ query: { root } }) },
  { method: 'GET', path: '/diff', parts: (root) => ({ query: { root, file: 'base.txt', staged: '0' } }) },
  { method: 'POST', path: '/stage', parts: (root) => ({ body: { root, files: ['base.txt'], staged: true } }) },
  { method: 'POST', path: '/commit', parts: (root) => ({ body: { root, message: 'gate-test' } }) },
  { method: 'GET', path: '/branches', parts: (root) => ({ query: { root } }) },
  { method: 'POST', path: '/checkout', parts: (root) => ({ body: { root, branch: 'main' } }) },
  { method: 'POST', path: '/push', parts: (root) => ({ body: { root } }) },
  { method: 'GET', path: '/log', parts: (root) => ({ query: { root } }) },
]

describe('X1 归属闸：8 个接口统一 workspaceAccessDenied', () => {
  const asUser = { user: { id: 1, username: 'alice', role: 'admin' } }
  const unregistered = '/tmp/ide-git-gate-unregistered'

  beforeEach(() => {
    // 注册表只登记 /w/registered：临时目录的 root 一律未注册
    setWorkspaceAccessDepsForTests({
      listSessions: () => [{ profile: 'default', workspace: '/w/registered' }],
      userCanAccessProfile: () => true,
    })
  })
  afterEach(() => { setWorkspaceAccessDepsForTests(null) })

  for (const ep of GIT_ENDPOINTS) {
    it(`${ep.method} ${ep.path}：普通用户访问未注册工作区 → 403 invocation_not_allowed（git 零执行）`, async () => {
      const ctx = makeCtx(ep.parts(unregistered), asUser)
      await handlerFor(ep.method, ep.path)(ctx)
      expect(ctx.status).toBe(403)
      expect(ctx.body).toMatchObject({ ok: false, reason: 'invocation_not_allowed' })
    })
  }

  it('已注册且可访问的工作区行为不变（真实 git 仓库逐接口过闸）', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ide-git-gate-'))
    try {
      const git = (args: string[]) => execFileSync('git', args, { cwd: dir })
      git(['init', '-b', 'main'])
      git(['config', 'user.email', 'ide@test'])
      git(['config', 'user.name', 'ide-test'])
      writeFileSync(join(dir, 'base.txt'), 'base\n')
      git(['add', 'base.txt'])
      git(['commit', '-m', 'init'])
      setWorkspaceAccessDepsForTests({
        listSessions: () => [{ profile: 'default', workspace: dir }],
        userCanAccessProfile: () => true,
      })
      // 读类与可成功的变更类断言 200；commit（无变更可提）与 push（无远端）只断言不被闸拦
      const expectOk = new Set(['/status', '/diff', '/stage', '/branches', '/checkout', '/log'])
      for (const ep of GIT_ENDPOINTS) {
        const ctx = makeCtx(ep.parts(dir), asUser)
        await handlerFor(ep.method, ep.path)(ctx)
        expect(ctx.status, `${ep.method} ${ep.path} 不应被归属闸拦下`).not.toBe(403)
        if (expectOk.has(ep.path)) expect(ctx.status, `${ep.method} ${ep.path}`).toBe(200)
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('super_admin 与未启用鉴权的部署（无 ctx.state.user）放行', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ide-git-gate-pass-'))
    try {
      const git = (args: string[]) => execFileSync('git', args, { cwd: dir })
      git(['init', '-b', 'main'])
      // 注册表登记的是别处：super_admin/未启用鉴权走 workspace-access 既有放行分支
      const asRoot = makeCtx({ query: { root: dir } }, { user: { id: 9, username: 'root', role: 'super_admin' } })
      await handlerFor('GET', '/status')(asRoot)
      expect(asRoot.status).toBe(200)
      const anon = makeCtx({ query: { root: dir } })
      await handlerFor('GET', '/status')(anon)
      expect(anon.status).toBe(200)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('源码扫描：路由器里每个处理器都调用了归属闸（新增接口漏加即红）', () => {
    const src = readFileSync(resolve(__dirname, '../git.ts'), 'utf8')
    const markers = [...src.matchAll(/ideGitRouter\.(get|post)\('([^']+)'/g)]
    expect(markers.length).toBeGreaterThanOrEqual(8)
    for (let i = 0; i < markers.length; i++) {
      const start = markers[i].index ?? 0
      const end = i + 1 < markers.length ? (markers[i + 1].index ?? src.length) : src.length
      const block = src.slice(start, end)
      expect(
        block.includes('await workspaceAccessDenied(ctx, root)'),
        `${markers[i][1].toUpperCase()} ${markers[i][2]} 缺少 workspaceAccessDenied 归属闸`,
      ).toBe(true)
    }
  })
})
