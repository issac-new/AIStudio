// 知识校准守门（2026-12-19 L055）：轨迹信号归属、过期/成文后变更/查阅后变更三类新鲜度、
// 热节点与骨架候选的排序，以及信号、修改时间、骨架缺席时的降级。
import { describe, it, expect } from 'vitest'
import { extractCodeFacts } from '../code-facts'
import { buildKnowledgeTree, type KnowledgeSkeletonNode } from '../knowledge-tree'
import type { TrajectorySignal, TrajectorySignalsReport } from '../runtime-facts'
import { calibrateKnowledge } from '../knowledge-calibration'

const NOW = Date.UTC(2026, 11, 19)
const T0 = Date.UTC(2026, 11, 10, 8, 0, 0)
const iso = (ms: number): string => new Date(ms).toISOString()

const FILES = [
  { path: 'src/alpha/a1.ts', content: 'export function a1() { return 1 }\n' },
  { path: 'src/alpha/a2.ts', content: 'export function a2() { return process.env.A2_KEY }\n' },
  { path: 'src/beta/b1.ts', content: 'export function b1() { return 1 }\n' },
  { path: 'src/beta/sub/b2.ts', content: "import { b1 } from '../b1'\nexport function b2() { return b1() }\n" },
]

const SKELETON: KnowledgeSkeletonNode[] = [
  { id: 'alpha', title: '阿尔法域', anchors: [{ path: 'src/alpha/a1.ts' }], match: { pathPrefix: 'src/alpha' } },
  { id: 'beta', title: '贝塔域', anchors: [{ path: 'src/beta/b1.ts' }], match: { pathPrefix: 'src/beta' } },
]

function build(skeleton?: KnowledgeSkeletonNode[]) {
  const facts = extractCodeFacts(FILES, { root: '/r', scope: 'src', generatedAt: iso(NOW) })
  const tree = buildKnowledgeTree(facts, skeleton ? { skeleton } : {})
  return { facts, tree }
}

function reportOf(signals: TrajectorySignal[]): TrajectorySignalsReport {
  const by = (kind: TrajectorySignal['kind']): number => signals.filter((s) => s.kind === kind).length
  return {
    available: signals.length > 0,
    signals,
    sources: [
      { id: 'context-reads', available: by('read') > 0, signals: by('read'), note: by('read') > 0 ? '有读记录' : '读取计量账本缺席（.qgate/reads.jsonl）' },
      { id: 'gate-run-changed-paths', available: by('edit') > 0, signals: by('edit'), note: 'x' },
      { id: 'gate-deny', available: by('deny') > 0, signals: by('deny'), note: 'x' },
    ],
    problems: [],
    coverage: {
      from: signals.length > 0 ? iso(Math.min(...signals.map((x) => x.at))) : null,
      to: signals.length > 0 ? iso(Math.max(...signals.map((x) => x.at))) : null,
    },
  }
}

const sig = (kind: TrajectorySignal['kind'], path: string, at = T0): TrajectorySignal => ({ kind, path, at, source: 'test', line: 1 })
const rowOf = (rows: Array<{ nodeId: string }>, id: string) => rows.find((r) => r.nodeId === id)

describe('calibrateKnowledge', () => {
  it('信号归属：文件叶精确匹配、目录与骨架聚合其下文件（每个文件只算一次）、三类计数与时间对', () => {
    const { facts, tree } = build(SKELETON)
    const res = calibrateKnowledge({
      facts, tree, now: () => NOW,
      signals: reportOf([sig('edit', 'src/alpha/a1.ts', T0), sig('edit', 'src/alpha/a2.ts', T0 + 1000), sig('read', 'src/alpha/a1.ts', T0 + 2000), sig('deny', 'src/beta/sub/b2.ts')]),
    })
    expect(res.available).toBe(true)
    expect(res.signals).toMatchObject({ available: true, total: 4, byKind: { read: 1, edit: 2, deny: 1 } })
    const alpha = res.hotNodes.find((r) => r.nodeId === 'skel:alpha')
    // 骨架节点聚合其下两个文件：a1 一改一读、a2 一改
    expect(alpha).toMatchObject({ reads: 1, edits: 2, denies: 0, lastSignalAt: T0 + 2000, lastEditAt: T0 + 1000, pathTitles: [] })
    const a1 = calibrateKnowledge({ facts, tree, now: () => NOW, signals: reportOf([sig('edit', 'src/alpha/a1.ts', T0), sig('read', 'src/alpha/a1.ts', T0 + 2000)]) })
      .hotNodes.find((r) => r.nodeId === 'file:src/alpha/a1.ts')
    expect(a1).toMatchObject({ reads: 1, edits: 1, denies: 0, pathTitles: ['阿尔法域'] })
  })

  it('信号缺席的两种写法都降级：三类计数为 0、note 说明来源，其余判定照常', () => {
    const { facts, tree } = build(SKELETON)
    for (const signals of [null, reportOf([])]) {
      const res = calibrateKnowledge({ facts, tree, now: () => NOW, signals })
      expect(res.signals.available).toBe(false)
      expect(res.signals.byKind).toEqual({ read: 0, edit: 0, deny: 0 })
      expect(res.hotNodes).toEqual([])
      expect(res.skeletonCandidates).toEqual([])
    }
    const absent = calibrateKnowledge({ facts, tree, now: () => NOW, signals: reportOf([]) })
    expect(absent.signals.note).toContain('读取计量账本缺席')
    const none = calibrateKnowledge({ facts, tree, now: () => NOW, signals: null })
    expect(none.signals.note).toContain('未提供轨迹信号')
    expect(none.notes.join('；')).toContain('未提供文件修改时间')
  })

  it('过期：骨架锚点指向不存在的路径 → stale、需重新抽取、reasons 点名；summary 数带锚点的节点（叶与骨架）', () => {
    const { facts, tree } = build([
      { id: 'alpha', title: '阿尔法域', anchors: [{ path: 'src/alpha/gone.ts' }], match: { pathPrefix: 'src/alpha' } },
    ])
    const res = calibrateKnowledge({ facts, tree, now: () => NOW, signals: reportOf([sig('edit', 'src/alpha/a1.ts')]) })
    const alpha = res.attention.find((r) => r.nodeId === 'skel:alpha')
    expect(alpha).toMatchObject({ anchorStatus: 'stale', freshness: 'stale', suggestion: 'reextract' })
    expect(alpha?.reasons[0]).toContain('路径不存在：src/alpha/gone.ts')
    // 过期节点不进热节点
    expect(res.hotNodes.some((r) => r.nodeId === 'skel:alpha')).toBe(false)
    // 叶：4 个文件 + 4 个符号 + a2 的 1 条 env 引用，锚点都成立 → fresh；带锚点的骨架节点 alpha 过期 → stale。
    // 汇总口径与待处置清单一致：五类相加等于 anchoredNodes。
    expect(res.anchoredNodes).toBe(10)
    expect(res.summary).toEqual({ fresh: 9, stale: 1, drifted: 0, consultedThenChanged: 0, unknown: 0 })
    expect(Object.values(res.summary).reduce((a, b) => a + b, 0)).toBe(res.anchoredNodes)
  })

  it('成文后变更：骨架节点下有文件晚于成文时间 → drifted、需复核；成文时间缺席不判并留 note', () => {
    const { facts, tree } = build(SKELETON)
    const mtimes = new Map<string, number>([['src/alpha/a1.ts', T0 - 5000], ['src/alpha/a2.ts', T0 + 5000], ['src/beta/b1.ts', T0 - 9000], ['src/beta/sub/b2.ts', T0 - 9000]])
    const res = calibrateKnowledge({ facts, tree, now: () => NOW, signals: reportOf([sig('read', 'src/beta/b1.ts', T0 - 4000)]), fileMtimes: mtimes, knowledgeAuthoredAt: T0 })
    const alpha = res.attention.find((r) => r.nodeId === 'skel:alpha')
    expect(alpha).toMatchObject({ anchorStatus: 'verified', freshness: 'drifted', suggestion: 'review' })
    expect(alpha?.reasons).toEqual(['骨架成文后其下 1 个文件又变更'])
    // 贝塔域两个文件都早于成文时间 → fresh；汇总里「成文后变更」数的是骨架节点，与待处置清单对得上
    const driftedRes = calibrateKnowledge({
      facts, tree, now: () => NOW, fileMtimes: mtimes, knowledgeAuthoredAt: T0,
      signals: reportOf([sig('read', 'src/beta/b1.ts', T0 - 4000), sig('read', 'src/alpha/a1.ts', T0 - 4000)]),
    })
    expect(driftedRes.summary).toMatchObject({ drifted: 1, stale: 0, consultedThenChanged: 0 })
    expect(rowOf(driftedRes.hotNodes, 'skel:beta')).toMatchObject({ freshness: 'fresh', suggestion: 'none' })
    const betaFresh = calibrateKnowledge({ facts, tree, now: () => NOW, signals: reportOf([sig('read', 'src/beta/b1.ts')]), fileMtimes: mtimes, knowledgeAuthoredAt: T0 })
      .attention.find((r) => r.nodeId === 'skel:beta')
    expect(betaFresh).toBeUndefined()
    const noAuthor = calibrateKnowledge({ facts, tree, now: () => NOW, fileMtimes: mtimes, knowledgeAuthoredAt: null })
    expect(noAuthor.attention).toEqual([])
    expect(noAuthor.notes.join('；')).toContain('未提供骨架成文时间')
    expect(noAuthor.notes.join('；')).not.toContain('未配置专家骨架')
    // 有成文后变更时说明判定依据与局限（修改时间会被新检出、切分支重置）；没有时不带这条
    expect(driftedRes.notes.join('；')).toContain('新检出或切分支后修改时间会被重置')
    expect(noAuthor.notes.join('；')).not.toContain('新检出或切分支')
  })

  it('查阅后变更：文件被读后修改时间更晚 → 命中且 reason 带两个时间；早于查阅 → fresh；无修改时间不判', () => {
    const { facts, tree } = build(SKELETON)
    const readAt = T0
    const changed = calibrateKnowledge({
      facts, tree, now: () => NOW,
      signals: reportOf([sig('read', 'src/beta/sub/b2.ts', readAt)]),
      fileMtimes: new Map([['src/beta/sub/b2.ts', readAt + 60_000], ['src/beta/b1.ts', readAt - 1]]),
    })
    const hit = changed.attention.find((r) => r.nodeId === 'file:src/beta/sub/b2.ts')
    expect(hit).toMatchObject({ freshness: 'consulted-then-changed', suggestion: 'review' })
    expect(hit?.reasons[0]).toBe(`查阅后代码又变更（最近查阅 ${iso(readAt)}，文件修改 ${iso(readAt + 60_000)}）`)
    const fresh = calibrateKnowledge({
      facts, tree, now: () => NOW,
      signals: reportOf([sig('read', 'src/beta/sub/b2.ts', readAt)]),
      fileMtimes: new Map([['src/beta/sub/b2.ts', readAt - 1]]),
    })
    expect(fresh.attention).toEqual([])
    expect(rowOf(fresh.hotNodes, 'file:src/beta/sub/b2.ts')?.freshness).toBe('fresh')
    const noMtime = calibrateKnowledge({ facts, tree, now: () => NOW, signals: reportOf([sig('read', 'src/beta/sub/b2.ts', readAt)]) })
    expect(noMtime.attention).toEqual([])
    expect(noMtime.notes.join('；')).toContain('未提供文件修改时间')
  })

  it('无锚点目录判 unknown；热节点按信号和降序、同分深度降序、再按 id；root 不入列', () => {
    const { facts, tree } = build(SKELETON)
    const res = calibrateKnowledge({
      facts, tree, now: () => NOW,
      signals: reportOf([sig('edit', 'src/beta/b1.ts'), sig('edit', 'src/beta/sub/b2.ts'), sig('read', 'src/alpha/a1.ts')]),
    })
    // 贝塔域聚两改=2 排首；其余同分 1 按深度降序——b2.ts 在骨架节点下的 sub 目录里（深 3），
    // sub 目录、a1.ts、b1.ts 同深 2 按 id 排，骨架 alpha 深 1 排末
    expect(res.hotNodes.map((r) => `${r.nodeId}:${r.reads + r.edits + r.denies}:${r.pathTitles.join('/')}`)).toEqual([
      'skel:beta:2:',
      'file:src/beta/sub/b2.ts:1:贝塔域/sub',
      'dir:src/beta/sub:1:贝塔域',
      'file:src/alpha/a1.ts:1:阿尔法域',
      'file:src/beta/b1.ts:1:贝塔域',
      'skel:alpha:1:',
    ])
    expect(res.hotNodes.some((r) => r.kind === 'root')).toBe(false)
    // 算法树：目录节点没有自己的锚点，带着两改信号也只判 unknown、不给处置建议
    const algo = build()
    const algoHot = calibrateKnowledge({ facts: algo.facts, tree: algo.tree, now: () => NOW, signals: reportOf([sig('edit', 'src/beta/b1.ts'), sig('edit', 'src/beta/sub/b2.ts')]) }).hotNodes
    expect(rowOf(algoHot, 'dir:src/beta')).toMatchObject({ anchorStatus: 'unverifiable', freshness: 'unknown', suggestion: 'none', edits: 2 })
  })

  it('骨架候选：配了骨架时出骨架下没有单列一行的目录，未归类桶里的目录也能出；算法树取第 2 层并留 note', () => {
    const { facts, tree } = build(SKELETON)
    // 信号落在骨架节点直接挂的文件上：没有更深一层的目录，不出候选
    expect(calibrateKnowledge({ facts, tree, now: () => NOW, signals: reportOf([sig('edit', 'src/beta/b1.ts')]) }).skeletonCandidates).toEqual([])
    // 骨架节点下保留的目录层级里有信号：它是域索引没单列一行的目录 → 候选
    const underSkeleton = calibrateKnowledge({ facts, tree, now: () => NOW, signals: reportOf([sig('edit', 'src/beta/sub/b2.ts'), sig('read', 'src/beta/sub/b2.ts')]) })
    expect(underSkeleton.skeletonCandidates.map((c) => [c.nodeId, c.signals, c.files, c.pathTitles, c.reason])).toEqual([
      ['dir:src/beta/sub', 2, 1, ['贝塔域'], '窗口内被读/改/拦 2 次，尚未在专家骨架单列'],
    ])
    expect(underSkeleton.notes.join('；')).not.toContain('未配置专家骨架')
    // 只配阿尔法域：贝塔域的文件进未归类桶，桶里第 2 层的目录同样能出候选
    const partial = build([SKELETON[0]!])
    expect(calibrateKnowledge({ facts: partial.facts, tree: partial.tree, now: () => NOW, signals: reportOf([sig('edit', 'src/beta/sub/b2.ts')]) }).skeletonCandidates.map((c) => [c.nodeId, c.pathTitles, c.reason]))
      .toEqual([['dir:src/beta/sub', ['未归类', 'beta'], '窗口内被读/改/拦 1 次，尚未进专家骨架']])

    const algo = build()
    const res = calibrateKnowledge({
      facts: algo.facts, tree: algo.tree, now: () => NOW,
      signals: reportOf([sig('edit', 'src/beta/b1.ts'), sig('read', 'src/beta/b1.ts'), sig('edit', 'src/beta/sub/b2.ts'), sig('read', 'src/alpha/a1.ts')]),
    })
    // 算法树：root → beta/alpha（第 1 层）→ sub（第 2 层）…；第 2 层只有 src/beta/sub 有信号
    expect(res.skeletonCandidates.map((c) => [c.nodeId, c.signals, c.files, c.pathTitles])).toEqual([
      ['dir:src/beta/sub', 1, 1, ['beta']],
    ])
    expect(res.skeletonCandidates[0]?.reason).toBe('窗口内被读/改/拦 1 次，尚未进专家骨架')
    expect(res.notes.join('；')).toContain('未配置专家骨架')
  })

  it('attention 排序：需重新抽取在前、需复核在后，各按信号数降序；limit 夹取', () => {
    const { facts, tree } = build([
      { id: 'alpha', title: '阿尔法域', anchors: [{ path: 'src/alpha/gone.ts' }], match: { pathPrefix: 'src/alpha' } },
      { id: 'beta', title: '贝塔域', anchors: [{ path: 'src/beta/b1.ts' }], match: { pathPrefix: 'src/beta' } },
    ])
    const mtimes = new Map([['src/beta/b1.ts', T0 + 5000], ['src/beta/sub/b2.ts', T0 + 5000], ['src/alpha/a1.ts', T0 - 1], ['src/alpha/a2.ts', T0 - 1]])
    const res = calibrateKnowledge({
      facts, tree, now: () => NOW, fileMtimes: mtimes, knowledgeAuthoredAt: T0,
      signals: reportOf([sig('edit', 'src/beta/b1.ts'), sig('edit', 'src/beta/sub/b2.ts'), sig('edit', 'src/alpha/a1.ts')]),
    })
    expect(res.attention.map((r) => `${r.suggestion}:${r.nodeId}`)).toEqual([
      'reextract:skel:alpha',
      'review:skel:beta',
    ])
    // 汇总与清单同口径：一条过期、一条成文后变更
    expect(res.summary).toMatchObject({ stale: 1, drifted: 1 })
    // 下限 5：limit 1 被夹到 5，两条都在
    const capped = calibrateKnowledge({ facts, tree, now: () => NOW, fileMtimes: mtimes, knowledgeAuthoredAt: T0, signals: reportOf([sig('edit', 'src/beta/b1.ts')]), limit: 1 })
    expect(capped.attention).toHaveLength(2)
    // 没有信号时过期骨架仍在待处置清单里（过期与信号无关）
    expect(calibrateKnowledge({ facts, tree, now: () => NOW, limit: 99999 }).attention.map((r) => r.nodeId)).toEqual(['skel:alpha'])
  })

  it('信号侧的截断与覆盖不足带进说明；实际覆盖窗口透传（标称 30 天不等于覆盖了 30 天）', () => {
    const { facts, tree } = build(SKELETON)
    const signals = reportOf([sig('edit', 'src/beta/b1.ts', T0), sig('edit', 'src/alpha/a1.ts', T0 + 3_600_000)])
    signals.problems.push('轨迹信号共 6000 条超过上限 5000，只保留最近的')
    const res = calibrateKnowledge({ facts, tree, now: () => NOW, signals })
    expect(res.notes.join('；')).toContain('轨迹信号：轨迹信号共 6000 条超过上限 5000，只保留最近的')
    expect(res.signals.coverage).toEqual({ from: iso(T0), to: iso(T0 + 3_600_000) })
    expect(res.signals.note).toBe('轨迹信号已计入')
  })

  it('专家骨架自己声明的锚点也算它的路径：锚点文件晚于成文时间即判成文后变更（不靠后代）', () => {
    const { facts, tree } = build([{ id: 'alpha', title: '阿尔法域', anchors: [{ path: 'src/alpha/a1.ts' }], match: { symbol: 'a1' } }])
    // 只按 symbol 匹配：a1.ts 挂进骨架，a2.ts 进未归类桶；骨架锚点与挂进来的文件是同一个
    const res = calibrateKnowledge({
      facts, tree, now: () => NOW, knowledgeAuthoredAt: T0,
      fileMtimes: new Map([['src/alpha/a1.ts', T0 + 1000], ['src/alpha/a2.ts', T0 - 1000]]),
    })
    expect(res.attention.find((r) => r.nodeId === 'skel:alpha')).toMatchObject({ freshness: 'drifted', suggestion: 'review' })
  })

  it('事实层不可用：available:false、计数为 0、problems 透传，不抛错', () => {
    const facts = extractCodeFacts([], { root: '/r', scope: 'x', available: false, problems: ['扫描目录不存在：x'], generatedAt: iso(NOW) })
    const res = calibrateKnowledge({ facts, tree: { root: { id: 'root', title: 'r', kind: 'root', summary: '', stats: { files: 0, symbols: 0, envRefs: 0, imports: 0 }, anchors: [], children: [] }, generatedAt: iso(NOW), scope: 'x' }, now: () => NOW })
    expect(res.available).toBe(false)
    expect(res.summary).toEqual({ fresh: 0, stale: 0, drifted: 0, consultedThenChanged: 0, unknown: 0 })
    expect(res.notes).toEqual(['扫描目录不存在：x'])
  })

  it('确定性：同一输入两次校准结果逐字节一致', () => {
    const { facts, tree } = build(SKELETON)
    const input = { facts, tree, now: () => NOW, signals: reportOf([sig('edit', 'src/beta/b1.ts'), sig('read', 'src/alpha/a1.ts')]) }
    expect(JSON.stringify(calibrateKnowledge(input))).toBe(JSON.stringify(calibrateKnowledge(input)))
  })
})
