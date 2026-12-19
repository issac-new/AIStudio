// 知识中间层守门（2026-12-18 L053）：算法树与专家骨架挂载、预算内渐进展开、
// 以代码事实为准的双轨核验（verified/stale/unverifiable + lineDrift）。
import { describe, it, expect } from 'vitest'
import { extractCodeFacts } from '../code-facts'
import {
  buildKnowledgeTree,
  expandKnowledgeTree,
  findKnowledgeNode,
  validateKnowledgeSkeleton,
  verifyKnowledgeNode,
  verifyKnowledgeTree,
  type KnowledgeNode,
  type KnowledgeSkeletonNode,
  type KnowledgeTree,
} from '../knowledge-tree'

const FILES = [
  {
    path: 'custom/server/a.ts',
    content: [
      'export function alpha() {',
      '  return process.env.FEATURE_X',
      '}',
      'export const beta = () => 1',
    ].join('\n'),
  },
  {
    path: 'custom/server/sub/b.ts',
    content: ["import { alpha } from '../a'", 'export class Gamma {}'].join('\n'),
  },
  {
    path: 'custom/client/view.vue',
    content: [
      '<script setup lang="ts">',
      'function boot() { return 1 }',
      '</script>',
      '<template><div /></template>',
    ].join('\n'),
  },
]

const facts = extractCodeFacts(FILES, { root: '/repo', scope: 'custom', generatedAt: '2026-12-18T00:00:00Z' })

describe('buildKnowledgeTree：算法树与专家骨架', () => {
  it('无骨架按 scope 相对目录组织；节点带锚点与统计', () => {
    const tree = buildKnowledgeTree(facts)
    expect(tree.root.id).toBe('root')
    expect(tree.root.stats).toEqual({ files: 3, symbols: 4, envRefs: 1, imports: 1 })
    expect(tree.root.children.map((c) => c.title)).toEqual(['client', 'server'])
    const server = tree.root.children.find((c) => c.title === 'server')!
    expect(server.kind).toBe('directory')
    expect(server.children.map((c) => c.title)).toEqual(['a.ts', 'sub'])
    const aFile = findKnowledgeNode(tree.root, 'file:custom/server/a.ts')!
    expect(aFile.anchors).toEqual([{ path: 'custom/server/a.ts' }])
    const alpha = findKnowledgeNode(tree.root, 'symbol:custom/server/a.ts#alpha@1')!
    expect(alpha.anchors).toEqual([{ path: 'custom/server/a.ts', symbol: 'alpha', line: 1 }])
    const env = findKnowledgeNode(tree.root, 'env:custom/server/a.ts@2#FEATURE_X')!
    expect(env.anchors).toEqual([{ path: 'custom/server/a.ts', envKey: 'FEATURE_X', line: 2 }])
    expect(env.summary).toContain('alpha')
    const sub = findKnowledgeNode(tree.root, 'dir:custom/server/sub')!
    expect(sub.stats).toEqual({ files: 1, symbols: 1, envRefs: 0, imports: 1 })
  })

  it('专家骨架按最深 pathPrefix 挂文件，保留骨架锚点与摘要', () => {
    const skeleton: KnowledgeSkeletonNode[] = [
      {
        id: 'api',
        title: 'API 层',
        summary: '服务端接口实现',
        anchors: [{ path: 'custom/server/a.ts', symbol: 'alpha' }],
        match: { pathPrefix: 'custom/server' },
        children: [{ id: 'sub', title: '子目录', match: { pathPrefix: 'custom/server/sub' } }],
      },
      { id: 'ui', title: '界面层', match: { pathPrefix: 'custom/client' } },
    ]
    const tree = buildKnowledgeTree(facts, { skeleton })
    const api = findKnowledgeNode(tree.root, 'skel:api')!
    expect(api.summary).toContain('服务端接口实现')
    expect(api.summary).toContain('2 个文件')
    expect(api.anchors).toEqual([{ path: 'custom/server/a.ts', symbol: 'alpha' }])
    // 更深骨架优先：sub/b.ts 挂到 sub 而不是 api
    const sub = findKnowledgeNode(tree.root, 'skel:sub')!
    expect(sub.children.map((c) => c.title)).toEqual(['b.ts'])
    expect(api.children.map((c) => c.title)).toEqual(['a.ts', '子目录'])
    const ui = findKnowledgeNode(tree.root, 'skel:ui')!
    expect(ui.children.map((c) => c.title)).toEqual(['view.vue'])
    expect(findKnowledgeNode(tree.root, 'unsorted')).toBeNull()
  })

  it('骨架 pathPrefix 按路径边界匹配（custom/server 不吞 custom/server2）', () => {
    const facts2 = extractCodeFacts(
      [
        { path: 'custom/server/a.ts', content: 'export function a() {}\n' },
        { path: 'custom/server2/b.ts', content: 'export function b() {}\n' },
      ],
      { root: '/repo', scope: 'custom' },
    )
    const skeleton: KnowledgeSkeletonNode[] = [{ id: 'api', title: 'API 层', match: { pathPrefix: 'custom/server' } }]
    const tree = buildKnowledgeTree(facts2, { skeleton })
    const api = findKnowledgeNode(tree.root, 'skel:api')!
    expect(api.children.map((c) => c.title)).toEqual(['a.ts'])
    const unsorted = findKnowledgeNode(tree.root, 'unsorted')!
    expect(unsorted.children.map((c) => c.title)).toEqual(['server2'])
    expect(unsorted.children[0]?.children.map((c) => c.title)).toEqual(['b.ts'])
  })

  it('骨架带 pathPrefix 时其下保留目录层级（大域可按子目录下钻）；只按 symbol 匹配的骨架节点下文件直挂', () => {
    const skeleton: KnowledgeSkeletonNode[] = [
      { id: 'api', title: 'API 层', match: { pathPrefix: 'custom/server' } },
      { id: 'sym', title: '按符号归集', match: { symbol: 'boot' } },
    ]
    const tree = buildKnowledgeTree(facts, { skeleton })
    const api = findKnowledgeNode(tree.root, 'skel:api')!
    // 直接文件挂在骨架节点下；子目录成为目录节点，再往下一层才是文件
    expect(api.children.map((c) => `${c.kind}:${c.title}`)).toEqual(['file:a.ts', 'directory:sub'])
    const sub = findKnowledgeNode(tree.root, 'dir:custom/server/sub')!
    expect(sub.kind).toBe('directory')
    expect(sub.children.map((c) => c.title)).toEqual(['b.ts'])
    expect(api.stats).toEqual({ files: 2, symbols: 3, envRefs: 1, imports: 1 })
    // 只按 symbol 匹配的骨架节点没有路径基准：文件直接挂在节点下，不造目录层级
    const sym = findKnowledgeNode(tree.root, 'skel:sym')!
    expect(sym.children.map((c) => `${c.kind}:${c.title}`)).toEqual(['file:view.vue'])
    expect(findKnowledgeNode(tree.root, 'unsorted')).toBeNull()
    // 目录节点 id 全树唯一
    const ids: string[] = []
    const walk = (n: KnowledgeNode): void => { ids.push(n.id); n.children.forEach(walk) }
    walk(tree.root)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('未匹配文件进「未归类」桶而不是被丢弃', () => {
    const skeleton: KnowledgeSkeletonNode[] = [{ id: 'ui', title: '界面层', match: { pathPrefix: 'custom/client' } }]
    const tree = buildKnowledgeTree(facts, { skeleton })
    const unsorted = findKnowledgeNode(tree.root, 'unsorted')!
    expect(unsorted.title).toBe('未归类')
    // 桶内按 scope 相对路径保留目录层级：server 下是 a.ts 与 sub，sub 下是 b.ts
    expect(unsorted.children.map((c) => `${c.kind}:${c.title}`)).toEqual(['directory:server'])
    expect(findKnowledgeNode(tree.root, 'dir:custom/server')?.children.map((c) => c.title)).toEqual(['a.ts', 'sub'])
    expect(findKnowledgeNode(tree.root, 'dir:custom/server/sub')?.children.map((c) => c.title)).toEqual(['b.ts'])
    expect(tree.root.stats.files).toBe(3)
  })

  it('骨架校验：合法通过；非数组/重复 id/缺 title/坏锚点都报 problem', () => {
    expect(validateKnowledgeSkeleton([{ id: 'a', title: 'A' }]).ok).toBe(true)
    expect(validateKnowledgeSkeleton({}).ok).toBe(false)
    expect(validateKnowledgeSkeleton([{ id: 'a', title: 'A' }, { id: 'a', title: 'B' }]).ok).toBe(false)
    expect(validateKnowledgeSkeleton([{ id: 'a' }]).ok).toBe(false)
    expect(validateKnowledgeSkeleton([{ id: 'a', title: 'A', anchors: [{ symbol: 'x' }] }]).ok).toBe(false)
    const nested = validateKnowledgeSkeleton([{ id: 'a', title: 'A', children: [{ id: 'b', title: 'B', match: { pathPrefix: 'custom/' } }] }])
    expect(nested.ok).toBe(true)
    // 嵌套子节点也计入总数上限（防止顶层 1 个、子层几千个绕过）
    const hugeChildren = Array.from({ length: 250 }, (_, i) => ({ id: `c${i}`, title: `C${i}` }))
    const tooMany = validateKnowledgeSkeleton([{ id: 'a', title: 'A', children: hugeChildren }])
    expect(tooMany.ok).toBe(false)
    expect(!tooMany.ok && tooMany.problem).toContain('总数过多')
  })
})

describe('expandKnowledgeTree：预算内渐进展开', () => {
  const tree = buildKnowledgeTree(facts)

  it('depth=1 返回目标与一层子节点；边界仍有子节点时 stopReason=depth', () => {
    const view = expandKnowledgeTree(tree, { depth: 1 })!
    expect(view.nodes.map((n) => n.depth)).toEqual([0, 1, 1])
    expect(view.nodes.map((n) => n.id)).toEqual(['root', 'dir:custom/client', 'dir:custom/server'])
    expect(view.truncated).toBe(false)
    expect(view.stopReason).toBe('depth')
    expect(view.totalMatched).toBe(3)
  })

  it('目标节点 + includeDetail 只给目标带 detail 与锚点', () => {
    const view = expandKnowledgeTree(tree, { nodeId: 'file:custom/server/a.ts', depth: 1, includeDetail: true })!
    expect(view.nodes[0].id).toBe('file:custom/server/a.ts')
    expect(view.nodes[0].detail).toContain('alpha')
    expect(view.nodes[0].detail).toContain('FEATURE_X')
    expect(view.nodes[0].anchors).toEqual([{ path: 'custom/server/a.ts' }])
    // 子节点不带 detail/anchors（骨架→索引→内容按需）
    expect(view.nodes.slice(1).every((n) => n.detail === undefined && n.anchors === undefined)).toBe(true)
    expect(view.nodes.slice(1).map((n) => n.depth)).toEqual([1, 1, 1])
  })

  it('budget 生效时截断并标 budget；depth/budget 越界夹取；未知节点返回 null', () => {
    const tight = expandKnowledgeTree(tree, { depth: 4, budgetChars: 200 })!
    expect(tight.budgetChars).toBe(200)
    expect(tight.truncated).toBe(true)
    expect(tight.stopReason).toBe('budget')
    expect(tight.nodes.length).toBeLessThan(tight.totalMatched)
    expect(tight.chars).toBeLessThanOrEqual(200)

    const clamped = expandKnowledgeTree(tree, { depth: 99, budgetChars: 1 })!
    expect(clamped.depth).toBe(4)
    expect(clamped.budgetChars).toBe(200)

    expect(expandKnowledgeTree(tree, { nodeId: 'no-such-node' })).toBeNull()
  })

  it('预算超限后立即停止整棵展开（不跳过超限分支再追加后续兄弟）；目标 detail 超预算时截断', () => {
    const z = { files: 0, symbols: 0, envRefs: 0, imports: 0 }
    const hugeFile: KnowledgeNode = {
      id: 'f', title: 'f', kind: 'file', summary: 'x'.repeat(500), stats: z, anchors: [], children: [],
    }
    const synthetic: KnowledgeTree = {
      generatedAt: '', scope: '',
      root: {
        id: 'root', title: 'r', kind: 'root', summary: 's', stats: z, anchors: [],
        children: [
          { id: 'aa', title: 'aa', kind: 'directory', summary: '', stats: z, anchors: [], children: [hugeFile] },
          { id: 'zz', title: 'zz', kind: 'directory', summary: 'z', stats: z, anchors: [], children: [] },
        ],
      },
    }
    // 预算够 root + aa + zz，但不够 aa 的子节点；修复后应停在 aa，不再追加 zz。
    const view = expandKnowledgeTree(synthetic, { depth: 2, budgetChars: 210 })!
    expect(view.nodes.map((n) => n.id)).toEqual(['root', 'aa'])
    expect(view.truncated).toBe(true)
    expect(view.stopReason).toBe('budget')
    expect(view.chars).toBeLessThanOrEqual(210)

    // 目标节点 detail 自身超预算：截断 detail 并清空 anchors，仍标 budget
    const manySymbols: KnowledgeNode = {
      id: 'big', title: 'big', kind: 'file', summary: 's', stats: z, anchors: [{ path: 'a.ts' }],
      children: Array.from({ length: 20 }, (_, i) => ({
        id: `s${i}`, title: '名'.repeat(100), kind: 'symbol' as const, summary: '',
        stats: { files: 0, symbols: 1, envRefs: 0, imports: 0 }, anchors: [], children: [],
      })),
    }
    const bigTree: KnowledgeTree = { generatedAt: '', scope: '', root: { id: 'r', title: 'r', kind: 'root', summary: '', stats: z, anchors: [], children: [manySymbols] } }
    const detailView = expandKnowledgeTree(bigTree, { nodeId: 'big', depth: 1, budgetChars: 200, includeDetail: true })!
    expect(detailView.truncated).toBe(true)
    expect(detailView.stopReason).toBe('budget')
    expect(detailView.nodes[0].detail).toBeTruthy()
    expect(detailView.nodes[0].detail!.endsWith('…')).toBe(true)
    expect(detailView.nodes[0].anchors).toEqual([])
    expect(detailView.chars).toBeLessThanOrEqual(200)
  })
})

describe('verifyKnowledgeNode / verifyKnowledgeTree：以代码事实为准', () => {
  it('路径+符号+环境变量全部命中判 verified；行号漂移只注记不判 stale', () => {
    const ok = verifyKnowledgeNode(
      { anchors: [{ path: 'custom/server/a.ts', symbol: 'alpha', line: 1 }, { path: 'custom/server/a.ts', envKey: 'FEATURE_X', line: 2 }] },
      facts,
    )
    expect(ok).toMatchObject({ status: 'verified', checked: 2, missing: [], lineDrift: [] })

    const drifted = verifyKnowledgeNode({ anchors: [{ path: 'custom/server/a.ts', symbol: 'alpha', line: 2 }] }, facts)
    expect(drifted.status).toBe('verified')
    expect(drifted.lineDrift).toHaveLength(1)
    expect(drifted.lineDrift[0]).toContain('现在第 1 行')
  })

  it('路径缺失、符号缺失、envKey 缺失、行号越界分别判 stale 并点名；无锚点判 unverifiable', () => {
    const missingPath = verifyKnowledgeNode({ anchors: [{ path: 'custom/server/ghost.ts' }] }, facts)
    expect(missingPath.status).toBe('stale')
    expect(missingPath.missing[0]).toContain('路径不存在')

    const missingSymbol = verifyKnowledgeNode({ anchors: [{ path: 'custom/server/a.ts', symbol: 'ghost' }] }, facts)
    expect(missingSymbol.status).toBe('stale')
    expect(missingSymbol.missing[0]).toContain('符号不存在')

    const missingEnv = verifyKnowledgeNode({ anchors: [{ path: 'custom/server/a.ts', envKey: 'NO_SUCH_KEY' }] }, facts)
    expect(missingEnv.status).toBe('stale')
    expect(missingEnv.missing[0]).toContain('环境变量未在该文件引用')

    const outOfRange = verifyKnowledgeNode({ anchors: [{ path: 'custom/server/a.ts', line: 99 }] }, facts)
    expect(outOfRange.status).toBe('stale')
    expect(outOfRange.missing[0]).toContain('行号越界')

    const empty = verifyKnowledgeNode({ anchors: [] }, facts)
    expect(empty.status).toBe('unverifiable')
    expect(empty.checked).toBe(0)
  })

  it('树级汇总与逐节点一致，stale 清单指向带过期锚点的骨架节点', () => {
    const skeleton: KnowledgeSkeletonNode[] = [
      { id: 'api', title: 'API 层', match: { pathPrefix: 'custom/server' } },
      { id: 'stale', title: '过期节点', anchors: [{ path: 'custom/server/a.ts', symbol: 'ghost' }] },
    ]
    const tree = buildKnowledgeTree(facts, { skeleton })
    const summary = verifyKnowledgeTree(tree, facts)
    expect(summary.stale).toBe(1)
    expect(summary.staleNodes).toHaveLength(1)
    expect(summary.staleNodes[0]).toMatchObject({ id: 'skel:stale', title: '过期节点' })
    expect(summary.staleNodes[0].reasons.join('；')).toContain('符号不存在')
    expect(summary.verified).toBeGreaterThan(0)
    expect(summary.unverifiable).toBeGreaterThan(0)
    expect(summary.nodes).toBe(summary.verified + summary.stale + summary.unverifiable)
    expect(summary.anchors).toBeGreaterThan(0)
  })
})
