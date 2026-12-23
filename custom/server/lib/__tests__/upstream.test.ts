// overlay/custom/server/lib/__tests__/upstream.test.ts
// 上游模块加载器的次序守门（2026-12-23 复盘批变更 6，规格 2026-12-23-full-retro-guards-isolation）。
// 约束：开发态（本模块以源码形态位于某检出的 custom/ 下）先按解析序取当前检出的树——linked
// worktree 里相对上溯的字面量会经垫片落到主检出；打包态字面量优先。夹具是临时目录里的一棵
// 假仓和一棵假上游树，不碰真实 vendor。
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const made: string[] = []

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'overlay-upstream-'))
  made.push(dir)
  return dir
}

function fakeRepo(root: string): void {
  mkdirSync(root, { recursive: true })
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'aistudio' }))
}

/** 假上游树 fake/ 下的一个模块 probe.js，导出带标记的对象。 */
function fakeTree(upstreamRoot: string, marker: string): void {
  const dir = join(upstreamRoot, 'fake')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'probe.js'), `module.exports = { marker: ${JSON.stringify(marker)} }\n`)
}

/** 被测模块缓存仓根：每个用例改完环境都要重新加载，拿到新实例。 */
async function fresh() {
  vi.resetModules()
  return import('../upstream')
}

/** require 经测试运行器的互操作可能多包一层 default，两种形态都认。 */
function markerOf(mod: unknown): unknown {
  const m = mod as { marker?: unknown; default?: { marker?: unknown } } | null
  return m?.marker ?? m?.default?.marker
}

afterEach(() => {
  vi.unstubAllEnvs()
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('findRepoRoot / sourceRepoRoot（开发态判定）', () => {
  it('上溯找 name=aistudio 的仓根；包名不对、没有 package.json 都返回 null', async () => {
    const { findRepoRoot } = await fresh()
    const repo = tempDir()
    fakeRepo(repo)
    const deep = join(repo, 'custom', 'server', 'lib')
    mkdirSync(deep, { recursive: true })
    const alien = tempDir()
    writeFileSync(join(alien, 'package.json'), JSON.stringify({ name: 'hermes-studio' }))
    expect(findRepoRoot(deep)).toBe(repo)
    expect(findRepoRoot(alien)).toBeNull()
    expect(findRepoRoot(tempDir())).toBeNull()
  })

  it('模块目录在仓内 custom/ 之下才是开发态；仓内的 dist、名字相近的目录、仓外都不算', async () => {
    const { sourceRepoRoot } = await fresh()
    const repo = tempDir()
    fakeRepo(repo)
    const source = join(repo, 'custom', 'server', 'lib')
    const dist = join(repo, 'vendor', 'hermes-studio', 'dist', 'server')
    const lookalike = join(repo, 'custom-server')
    for (const dir of [source, dist, lookalike]) mkdirSync(dir, { recursive: true })
    expect(sourceRepoRoot(source)).toBe(repo)
    expect(sourceRepoRoot(dist)).toBeNull()
    expect(sourceRepoRoot(lookalike)).toBeNull()
    expect(sourceRepoRoot(tempDir())).toBeNull()
  })

  it('vitest 下被测模块自己是开发态：仓根就是本检出', async () => {
    const { sourceRepoRoot } = await fresh()
    expect(sourceRepoRoot()).toBe(resolve(__dirname, '../../../..'))
  })
})

describe('loadOrder / firstThatLoads（两种次序共用的两块）', () => {
  it('开发态解析序在前、打包态字面量在前', async () => {
    const { loadOrder } = await fresh()
    expect(loadOrder(true)).toEqual(['resolved', 'literal'])
    expect(loadOrder(false)).toEqual(['literal', 'resolved'])
  })

  it('取第一个成功的；全失败时抛第一个错误，不吞也不换成第二个', async () => {
    const { firstThatLoads } = await fresh()
    expect(firstThatLoads([() => { throw new Error('first') }, () => 'second'])).toBe('second')
    expect(() => firstThatLoads([() => { throw new Error('first') }, () => { throw new Error('second') }])).toThrow('first')
  })
})

describe('loadUpstreamModule 的次序', () => {
  it('开发态：先按解析序取当前检出的树，字面量排在其后', async () => {
    const repo = tempDir()
    fakeRepo(repo)
    const tree = tempDir()
    fakeTree(tree, 'resolved')
    vi.stubEnv('OVERLAY_REPO_ROOT', repo)
    vi.stubEnv('OVERLAY_UPSTREAM_ROOT', tree)
    const { loadUpstreamModule } = await fresh()
    expect(markerOf(loadUpstreamModule(() => ({ marker: 'literal' }), 'fake', 'probe'))).toBe('resolved')
  })

  it('开发态：解析序里取不到才退回字面量；两边都失败时抛的是解析序的错误（指向具体文件）', async () => {
    const repo = tempDir()
    fakeRepo(repo)
    const tree = tempDir()
    vi.stubEnv('OVERLAY_REPO_ROOT', repo)
    vi.stubEnv('OVERLAY_UPSTREAM_ROOT', tree)
    const { loadUpstreamModule } = await fresh()
    expect(markerOf(loadUpstreamModule(() => ({ marker: 'literal' }), 'fake', 'absent'))).toBe('literal')
    expect(() => loadUpstreamModule(() => { throw new Error('literal failed') }, 'fake', 'absent')).toThrow(/absent/)
  })

  it('开发态：解析序里的文件加载失败（模块自己抛错）也退回字面量，不把失败当终局', async () => {
    const repo = tempDir()
    fakeRepo(repo)
    const tree = tempDir()
    mkdirSync(join(tree, 'fake'), { recursive: true })
    writeFileSync(join(tree, 'fake', 'broken.js'), 'throw new Error("upstream module exploded")\n')
    vi.stubEnv('OVERLAY_REPO_ROOT', repo)
    vi.stubEnv('OVERLAY_UPSTREAM_ROOT', tree)
    const { loadUpstreamModule } = await fresh()
    expect(markerOf(loadUpstreamModule(() => ({ marker: 'literal' }), 'fake', 'broken'))).toBe('literal')
  })
})
