// 默认专家骨架守门（2026-12-19 L055 补）：域索引表解析、骨架嵌套与锚点、范围裁剪、
// 来源文件指纹与读取上限；真实仓的三份域索引必须仍读得出节点。
import { describe, it, expect } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  MAX_SKELETON_NODES,
  buildDefaultSkeleton,
  cleanSummary,
  countSkeletonNodes,
  defaultSkeletonStamp,
  parseDomainIndex,
  readDefaultSkeletonSources,
  type DomainIndexSource,
} from '../domain-skeleton'

const REPO_ROOT = fileURLToPath(new URL('../../../../', import.meta.url))

const ROOT_MD = [
  '# 仓说明',
  '## 目录导航',
  '| 路径 | 作用 |',
  '|---|---|',
  '| `custom/server/` | Koa 服务端扩展 |',
  '| `custom/client/` | Vue 客户端扩展 |',
  '| `patches/` | 上游注入补丁 |',
  '| `custom/server/eval/` | 根索引里也列了一行的域 |',
  '## 隐藏目录',
  '| 路径 | 作用 |',
  '| `.qgate/` | 门禁运行态 |',
].join('\n')

const SERVER_MD = [
  '# 服务端',
  '## 关键域索引',
  '| 域 | 职责 |',
  '|---|---|',
  '| `eval/` | 评测集、回放判定、发布门 |',
  '| `loop/graph/` | 图执行器、检查点 |',
  '| `loop/` | 研发循环 |',
  '| `gone/` | 已搬走的域 |',
  '没有反引号路径的行 | 也算一行 |',
].join('\n')

const CLIENT_MD = ['## 目录速查', '| 路径 | 职责 |', '|---|---|', '| `governance/` | 治理组件与 `API` 客户端 |', '| `test/setup.ts` | vitest 全局 setup |'].join('\n')

const SOURCES: DomainIndexSource[] = [
  { path: 'AGENTS.md', markdown: ROOT_MD },
  { path: 'custom/server/AGENTS.md', markdown: SERVER_MD },
  { path: 'custom/client/AGENTS.md', markdown: CLIENT_MD },
]

const FILES = [
  'custom/server/eval/judge.ts',
  'custom/server/eval/__tests__/judge.test.ts',
  'custom/server/loop/engine.ts',
  'custom/server/loop/graph/graph-spec.ts',
  'custom/server/loop/graph/deep/x.ts',
  'custom/client/governance/api.ts',
  'custom/client/test/setup.ts',
]

function withTempDir(fn: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'domain-skeleton-'))
  try {
    fn(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

describe('parseDomainIndex', () => {
  it('只认索引章节里的两列表格：表头、分隔行、无路径行跳过；尾斜杠去掉；行号准确', () => {
    expect(parseDomainIndex(SERVER_MD)).toEqual([
      { path: 'eval', summary: '评测集、回放判定、发布门', line: 5 },
      { path: 'loop/graph', summary: '图执行器、检查点', line: 6 },
      { path: 'loop', summary: '研发循环', line: 7 },
      { path: 'gone', summary: '已搬走的域', line: 8 },
    ])
  })

  it('换到非索引章节即停：根说明的「隐藏目录」表不读；没有索引章节返回空', () => {
    expect(parseDomainIndex(ROOT_MD).map((r) => r.path)).toEqual(['custom/server', 'custom/client', 'patches', 'custom/server/eval'])
    expect(parseDomainIndex('# 仅说明\n\n| `a/` | x |\n')).toEqual([])
    expect(parseDomainIndex('')).toEqual([])
  })

  it('绝对路径与越出仓的行跳过；职责去记号、折叠空白、限长', () => {
    const md = ['## 目录导航', '| 路径 | 作用 |', '|---|---|', '| `/abs/` | 绝对路径 |', '| `../up/` | 越出 |', '| `a/` |', '| `ok/` | **加粗** `code`  多  空白 |'].join('\n')
    expect(parseDomainIndex(md).map((r) => r.path)).toEqual(['ok'])
    expect(parseDomainIndex(md)[0]?.summary).toBe('加粗 code 多 空白')
    expect(cleanSummary(`x`.repeat(700)).length).toBe(601)
    expect(cleanSummary('  a \n b  ')).toBe('a b')
  })
})

describe('buildDefaultSkeleton', () => {
  it('按来源目录拼全路径；父子目录嵌套；重复路径取先出现的；标题是相对路径、摘要是职责', () => {
    const res = buildDefaultSkeleton(SOURCES)
    expect(res.problems).toEqual([])
    expect(res.sources.map((s) => `${s.path}:${s.rows}/${s.nodes}`)).toEqual(['AGENTS.md:4/4', 'custom/server/AGENTS.md:4/3', 'custom/client/AGENTS.md:2/2'])
    expect(countSkeletonNodes(res.skeleton)).toBe(9)
    expect(res.skeleton.map((n) => n.title)).toEqual(['custom/client', 'custom/server', 'patches'])
    const server = res.skeleton.find((n) => n.title === 'custom/server')!
    expect(server.match).toEqual({ pathPrefix: 'custom/server' })
    // 子节点按路径字典序出表；loop 作为父目录把 loop/graph 收为孩子；
    // eval 域在根索引里也有一行（先出现），服务端索引里的 `eval/` 是同一路径的后出现份，不重复建
    expect(server.children?.map((c) => `${c.title}←${(c.children ?? []).map((g) => g.title).join(',')}`)).toEqual([
      'custom/server/eval←', 'gone←', 'loop←loop/graph',
    ])
    const loop = server.children?.[2]!
    expect(loop.summary).toBe('研发循环')
    expect(loop.children?.[0]?.summary).toBe('图执行器、检查点')
    expect(loop.children?.[0]?.id).toBe('custom/server/AGENTS.md:loop/graph')
    expect(server.children?.[0]?.id).toBe('AGENTS.md:custom/server/eval')
    expect(server.children?.[0]?.summary).toBe('根索引里也列了一行的域')
    const client = res.skeleton.find((n) => n.title === 'custom/client')!
    expect(client.children?.map((c) => c.title)).toEqual(['governance', 'test/setup.ts'])
  })

  it('锚点：目录下直接文件优先且至多 8 个；没有直接文件取其下文件；行路径本身是文件取自身', () => {
    const res = buildDefaultSkeleton(SOURCES, { knownFiles: FILES })
    const find = (title: string) => {
      const all: typeof res.skeleton[number][] = []
      const walk = (nodes: typeof res.skeleton): void => { for (const n of nodes) { all.push(n); walk(n.children ?? []) } }
      walk(res.skeleton)
      return all.find((n) => n.title === title)
    }
    // eval 下 __tests__/judge.test.ts 是下层文件，不算直接文件
    expect(find('custom/server/eval')?.anchors?.map((a) => a.path)).toEqual(['custom/server/eval/judge.ts'])
    expect(find('loop')?.anchors?.map((a) => a.path)).toEqual(['custom/server/loop/engine.ts'])
    expect(find('loop/graph')?.anchors?.map((a) => a.path)).toEqual(['custom/server/loop/graph/graph-spec.ts'])
    expect(find('test/setup.ts')?.anchors).toEqual([{ path: 'custom/client/test/setup.ts' }])
    // patches、gone 下没有被事实层扫到的代码文件：点名；client 下非索引目录不影响
    expect(res.problems).toEqual(['域 patches 下没有被事实层扫到的代码文件', '域 custom/server/gone 下没有被事实层扫到的代码文件'])
    const bare = buildDefaultSkeleton(SOURCES)
    expect(bare.skeleton.every((n) => n.anchors === undefined)).toBe(true)
  })

  it('范围：范围外的行跳过且不点名；范围的祖先保留；不传范围是整仓', () => {
    const custom = buildDefaultSkeleton(SOURCES, { knownFiles: FILES, scope: 'custom' })
    expect(custom.skeleton.map((n) => n.title)).toEqual(['custom/client', 'custom/server'])
    expect(custom.problems).toEqual(['域 custom/server/gone 下没有被事实层扫到的代码文件'])
    expect(custom.sources[0]?.nodes).toBe(3)
    const deep = buildDefaultSkeleton(SOURCES, { knownFiles: FILES, scope: 'custom/server/eval' })
    expect(deep.skeleton.map((n) => `${n.title}>${(n.children ?? []).map((c) => c.title).join(',')}`)).toEqual(['custom/server>custom/server/eval'])
    expect(deep.problems).toEqual([])
  })

  it('节点上限 200：超出截断并点名', () => {
    const rows = Array.from({ length: MAX_SKELETON_NODES + 5 }, (_, i) => `| \`d${i}/\` | 域 ${i} |`).join('\n')
    const res = buildDefaultSkeleton([{ path: 'AGENTS.md', markdown: `## 目录导航\n| 路径 | 作用 |\n${rows}` }])
    expect(countSkeletonNodes(res.skeleton)).toBe(MAX_SKELETON_NODES)
    expect(res.problems).toEqual([`域索引节点超过 ${MAX_SKELETON_NODES} 个，只取前 ${MAX_SKELETON_NODES} 个`])
  })

  it('确定性：同一输入两次结果逐字节一致', () => {
    expect(JSON.stringify(buildDefaultSkeleton(SOURCES, { knownFiles: FILES }))).toBe(JSON.stringify(buildDefaultSkeleton(SOURCES, { knownFiles: [...FILES].reverse() })))
  })
})

describe('来源文件指纹与读取', () => {
  it('缺文件不记；符号链接不记；按指纹读回原文', () => {
    withTempDir((dir) => {
      mkdirSync(join(dir, 'custom', 'server'), { recursive: true })
      writeFileSync(join(dir, 'custom', 'server', 'AGENTS.md'), SERVER_MD)
      symlinkSync(join(dir, 'custom', 'server', 'AGENTS.md'), join(dir, 'AGENTS.md'))
      const stamps = defaultSkeletonStamp(dir)
      expect(stamps.map((s) => s.path)).toEqual(['custom/server/AGENTS.md'])
      const read = readDefaultSkeletonSources(dir, stamps)
      expect(read.problems).toEqual([])
      expect(read.sources.map((s) => s.path)).toEqual(['custom/server/AGENTS.md'])
      expect(parseDomainIndex(read.sources[0]!.markdown)).toHaveLength(4)
      // 指纹里的文件在读取前被删：读不到就点名，不抛错
      rmSync(join(dir, 'custom', 'server', 'AGENTS.md'))
      expect(readDefaultSkeletonSources(dir, stamps)).toEqual({ sources: [], problems: [expect.stringContaining('读取失败')] })
    })
  })

  it('超过 1 MiB 的来源不读并点名', () => {
    withTempDir((dir) => {
      writeFileSync(join(dir, 'AGENTS.md'), `${'x'.repeat(1024 * 1024 + 1)}\n`)
      const stamps = defaultSkeletonStamp(dir)
      const read = readDefaultSkeletonSources(dir, stamps)
      expect(read.sources).toEqual([])
      expect(read.problems).toEqual(['域索引 AGENTS.md 超过 1048576 字节，不读'])
    })
  })
})

describe('真实仓的域索引', () => {
  it('三份域索引都读得出节点；scope=custom 下保留的每个域路径都在仓内', () => {
    const stamps = defaultSkeletonStamp(REPO_ROOT)
    expect(stamps.map((s) => s.path)).toEqual(['AGENTS.md', 'custom/server/AGENTS.md', 'custom/client/AGENTS.md'])
    const read = readDefaultSkeletonSources(REPO_ROOT, stamps)
    expect(read.problems).toEqual([])
    const res = buildDefaultSkeleton(read.sources, { scope: 'custom' })
    // 章节改名或表头改格式会让默认骨架静默变空——这里把行数钉住下限
    expect(res.sources.map((s) => s.rows)).toEqual([expect.any(Number), expect.any(Number), expect.any(Number)])
    expect(res.sources[0]!.rows).toBeGreaterThanOrEqual(10)
    expect(res.sources[1]!.rows).toBeGreaterThanOrEqual(20)
    expect(res.sources[2]!.rows).toBeGreaterThanOrEqual(5)
    expect(res.sources.every((s) => !s.problem)).toBe(true)
    const paths: string[] = []
    const visit = (nodes: typeof res.skeleton): void => { for (const n of nodes) { paths.push(n.match?.pathPrefix ?? ''); visit(n.children ?? []) } }
    visit(res.skeleton)
    expect(paths.length).toBeGreaterThan(20)
    expect(paths.every((p) => p && existsSync(join(REPO_ROOT, p)))).toBe(true)
    expect(res.skeleton.map((n) => n.title)).toEqual(['custom/client', 'custom/qgate', 'custom/server'])
  })
})
