// 知识树形寻址守门（2026-12-18 L055）：沿「骨架→索引→内容」找最小可执行知识、
// 反向排除边界、预算截断，以及无命中不猜。
import { describe, it, expect } from 'vitest'
import { extractCodeFacts } from '../code-facts'
import { buildKnowledgeTree, type KnowledgeSkeletonNode } from '../knowledge-tree'
import { addressKnowledge, tokenizeQuery, type AddressRequest } from '../knowledge-address'

const FILES = [
  {
    path: 'custom/server/eval/judge.ts',
    content: ['export function judgeRun() {', '  return verifyClaim()', '}', 'export function verifyClaim() {', '  return true', '}'].join('\n'),
  },
  {
    path: 'custom/server/eval/__tests__/judge.test.ts',
    content: ["import { judgeRun } from '../judge'", "describe('judge', () => { it('runs', () => judgeRun()) })"].join('\n'),
  },
  {
    path: 'custom/server/knowledge/knowledge-tree.ts',
    content: ['export function buildKnowledgeTree() {}', 'export function verifyKnowledgeNode() {}'].join('\n'),
  },
  {
    path: 'custom/server/sandbox/exec-sandbox.ts',
    content: 'export function runSandbox() {}',
  },
  {
    path: 'custom/server/sandbox/__tests__/exec-sandbox.test.ts',
    content: ["import { runSandbox } from '../exec-sandbox'", "it('runs', () => runSandbox())"].join('\n'),
  },
  {
    path: 'custom/client/governance/KnowledgeFactsSection.vue',
    content: ['<!-- 说明 -->', '<script setup lang="ts">', 'function mountSection() { return 1 }', '</script>'].join('\n'),
  },
]

const SKELETON: KnowledgeSkeletonNode[] = [
  { id: 'eval', title: '评测与判官', summary: '判官与稳定性', match: { pathPrefix: 'custom/server/eval' } },
  { id: 'kb', title: '知识工程', summary: '事实层与中间层', match: { pathPrefix: 'custom/server/knowledge' } },
]

function address(request: Partial<AddressRequest> & { query: string }) {
  const facts = extractCodeFacts(FILES, { root: '/r', scope: 'custom' })
  const tree = buildKnowledgeTree(facts, { skeleton: SKELETON })
  return addressKnowledge(tree, { budgetChars: 4000, limit: 5, ...request })
}

/** 换一套文件与骨架再寻址（默认夹具之外的场景）。 */
function addressIn(files: typeof FILES, skeleton: KnowledgeSkeletonNode[] | undefined, request: Partial<AddressRequest> & { query: string }) {
  const facts = extractCodeFacts(files, { root: '/r', scope: 'custom' })
  const tree = buildKnowledgeTree(facts, skeleton ? { skeleton } : {})
  return addressKnowledge(tree, { budgetChars: 4000, limit: 5, ...request })
}

describe('tokenizeQuery', () => {
  it('ASCII 词拆驼峰与下划线，中文段整体保留并取二元组，停用词剔除，全部小写去重', () => {
    // 整词在前、子词在后；中文段整体保留并取二元组
    expect(tokenizeQuery('How does judgeRun verify_claim? 知识核验')).toEqual([
      'judgerun', 'judge', 'run', 'verify_claim', 'verify', 'claim', '知识核验', '知识', '识核', '核验',
    ])
    expect(tokenizeQuery('')).toEqual([])
    expect(tokenizeQuery('the and a x')).toEqual([])
  })
})

describe('addressKnowledge', () => {
  it('按符号名寻址：命中符号节点，路径经过骨架节点与文件节点，带命中词、证据与详情视图', () => {
    const res = address({ query: 'judgeRun verifyClaim' })
    expect(res.unmatched).toEqual([])
    // 查询词拆成整词＋子词：verifyClaim 7 分排首，judgeRun 6 分；三个单词命中同分，
    // 未归类桶里的 runSandbox 深一层（桶下还保留了 server/sandbox 两级目录）排前，其余按 id 排
    expect(res.hits.map((h) => h.nodeId)).toEqual([
      'symbol:custom/server/eval/judge.ts#verifyClaim@4',
      'symbol:custom/server/eval/judge.ts#judgeRun@1',
      'symbol:custom/server/sandbox/exec-sandbox.ts#runSandbox@1',
      'file:custom/server/eval/__tests__/judge.test.ts',
      'symbol:custom/server/knowledge/knowledge-tree.ts#verifyKnowledgeNode@2',
    ])
    // verifyClaim 自身命中整词 verify_claim 与两个子词（6 分）＋路径 judge（1 分）
    expect(res.hits[0]?.score).toBe(7)
    expect(res.hits[0]?.inherited).toEqual(['judge'])
    expect(res.hits[0]?.evidence).toEqual(['标题命中 verifyclaim', '标题命中 verify', '标题命中 claim', '路径命中 judge'])
    const hit = res.hits.find((h) => h.title.startsWith('judgeRun'))
    expect(hit?.pathTitles).toEqual(['评测与判官', 'judge.ts'])
    expect(hit?.pathIds).toEqual(['skel:eval', 'file:custom/server/eval/judge.ts'])
    expect(hit?.kind).toBe('symbol')
    expect(hit?.matched).toEqual(['judge', 'judgerun', 'run'])
    expect(hit?.evidence).toEqual(['标题命中 judgerun', '标题命中 judge', '标题命中 run'])
    expect(hit?.view?.nodes[0]?.detail).toContain('judgeRun 位于 custom/server/eval/judge.ts:1')
  })

  it('最小可执行知识：祖先的后代里还有命中时，祖先不单独出列', () => {
    const res = address({ query: 'judge' })
    const ids = res.hits.map((h) => h.nodeId)
    expect(ids).toContain('symbol:custom/server/eval/judge.ts#judgeRun@1')
    expect(ids).toContain('file:custom/server/eval/__tests__/judge.test.ts')
    expect(ids).not.toContain('file:custom/server/eval/judge.ts')
    expect(ids).not.toContain('skel:eval')
  })

  it('骨架节点自身是叶子命中时出列（中文标题按二元组命中）', () => {
    const res = address({ query: '评测 判官' })
    expect(res.hits).toHaveLength(1)
    expect(res.hits[0]?.kind).toBe('skeleton')
    expect(res.hits[0]?.nodeId).toBe('skel:eval')
    expect(res.hits[0]?.matched).toEqual(['判官', '评测'])
    expect(res.hits[0]?.pathIds).toEqual([])
  })

  it('反向排除边界：-词 与 exclude 词命中的节点整支剪掉并点名', () => {
    const byMinus = address({ query: 'judge -test' })
    expect(byMinus.hits.map((h) => h.nodeId)).toEqual(['symbol:custom/server/eval/judge.ts#judgeRun@1'])
    // 两个测试文件都被剪掉并点名；file 节点 judge.ts 因后代 judgeRun 出列而不单独出列
    expect(byMinus.excluded).toEqual([
      { nodeId: 'file:custom/server/eval/__tests__/judge.test.ts', title: 'judge.test.ts', reason: '排除词命中：test' },
      { nodeId: 'file:custom/server/sandbox/__tests__/exec-sandbox.test.ts', title: 'exec-sandbox.test.ts', reason: '排除词命中：test' },
    ])
    expect(byMinus.stats.pruned).toBe(2)

    const byWord = address({ query: 'judge', exclude: ['test'] })
    expect(byWord.excluded.map((e) => e.nodeId)).toEqual(byMinus.excluded.map((e) => e.nodeId))
  })

  it('反向排除边界：路径前缀排除整棵子树（写路径或完整 id 都认）', () => {
    const byPath = address({ query: 'judge sandbox', exclude: ['custom/server/sandbox'] })
    // 两条都是单词 judge 命中（同分），测试文件在骨架下的 __tests__ 目录里更深，排前
    expect(byPath.hits.map((h) => h.nodeId)).toEqual([
      'file:custom/server/eval/__tests__/judge.test.ts',
      'symbol:custom/server/eval/judge.ts#judgeRun@1',
    ])
    // 在前缀下遇到的最高节点（目录节点）整支剪掉：桶里的文件不再逐个点名
    const sandboxIds = byPath.excluded.map((e) => e.nodeId)
    expect(sandboxIds).toEqual(['dir:custom/server/sandbox'])
    expect(byPath.excluded.every((e) => e.reason === '排除前缀命中：custom/server/sandbox')).toBe(true)

    const byId = address({ query: 'judge sandbox', exclude: ['unsorted'] })
    expect(byId.excluded.map((e) => e.nodeId)).toContain('unsorted')
    // 未归类桶整体被剪掉：桶下的目录与文件随桶一起走
    expect(byId.excluded.map((e) => e.nodeId)).toEqual(['unsorted'])
    expect(byId.hits).toHaveLength(2)
  })

  it('专家骨架节点不被命中后代吸收，同分排在最前（它是「骨架 → 索引 → 内容」的入口）', () => {
    const res = addressIn(FILES, [{ id: 'eval', title: '评测', summary: 'judgeRun 归属的域', match: { pathPrefix: 'custom/server/eval' } }], { query: 'judgeRun' })
    expect(res.hits.slice(0, 2).map((h) => h.nodeId)).toEqual(['skel:eval', 'symbol:custom/server/eval/judge.ts#judgeRun@1'])
    expect(res.hits[0]?.score).toBe(res.hits[1]?.score)
    expect(res.hits[0]?.evidence).toContain('摘要命中 judgerun')
  })

  it('非骨架节点的摘要不参与命中：环境变量叶摘要里的所在符号名不算它的词面', () => {
    const files = [{ path: 'custom/server/sandbox/exec-sandbox.ts', content: 'export function gateKeeper() {\n  return process.env.SB_TOKEN\n}\n' }]
    const res = addressIn(files, undefined, { query: 'gateKeeper' })
    expect(res.hits.map((h) => h.nodeId)).toEqual(['symbol:custom/server/sandbox/exec-sandbox.ts#gateKeeper@1'])
  })

  it('同文件同名的符号/环境变量引用只列一条，并注明还有几处', () => {
    const files = [{ path: 'custom/server/sandbox/exec-sandbox.ts', content: 'export const a = () => process.env.SAME_TOKEN\nexport const b = () => process.env.SAME_TOKEN\n' }]
    const res = addressIn(files, undefined, { query: 'SAME_TOKEN' })
    expect(res.hits.map((h) => h.nodeId)).toEqual(['env:custom/server/sandbox/exec-sandbox.ts@1#SAME_TOKEN'])
    expect(res.hits[0]?.evidence).toEqual(['标题命中 same_token', '标题命中 same', '标题命中 token', '同文件另有 1 处同名引用，未逐条列出'])
  })

  it('符号标题的种类后缀与环境变量标题的前导 env 不进词面：查 function、导出、env 不带出成片叶子', () => {
    for (const q of ['function', '导出', 'env']) {
      expect(address({ query: q }).hits, q).toEqual([])
    }
  })

  it('落空提示分四种：一个词都没命中、只在路径上命中、命中都被排除边界剪掉、没有可用词', () => {
    const none = address({ query: 'zzzqqq' })
    expect(none.notes.join('；')).toContain('一个都没命中')
    // custom 只出现在节点 id 里（目录节点的标题是末段名），不算候选
    const pathOnly = address({ query: 'custom' })
    expect(pathOnly.hits).toEqual([])
    expect(pathOnly.unmatched).toEqual([])
    expect(pathOnly.notes.join('；')).toContain('只在路径上命中')
    const pruned = address({ query: 'judgerun', exclude: ['custom/server/eval', 'custom/server/sandbox'] })
    expect(pruned.hits).toEqual([])
    // 命中过的词不算「未命中」：它们确实在树里，只是被排除边界剪掉了
    expect(pruned.unmatched).toEqual([])
    expect(pruned.notes.join('；')).toContain('都被排除边界剪掉')
    expect(pruned.excluded.length).toBeGreaterThan(0)
  })

  it('无命中不猜：查询词全未命中或没有可用词时 hits 为空，并点名未命中词', () => {
    const miss = address({ query: 'zzzqqq' })
    expect(miss.hits).toEqual([])
    expect(miss.unmatched).toEqual(['zzzqqq'])
    expect(miss.notes.join('；')).toContain('不返回猜测结果')

    const empty = address({ query: '   ' })
    expect(empty.hits).toEqual([])
    expect(empty.tokens).toEqual([])
    expect(empty.notes.join('；')).toContain('没有可用词')
  })

  it('部分词未命中如实报出，命中仍返回', () => {
    const res = address({ query: 'judge zzzqqq' })
    expect(res.unmatched).toEqual(['zzzqqq'])
    expect(res.hits.length).toBeGreaterThan(0)
  })

  it('未命中按查询里写下的词报：词的任一切分命中就算命中，不报拆出的子词与中文二元组碎片', () => {
    // zzzVerifyClaim 没命中：只报这个词，不报它拆出的 verify、claim
    const partial = address({ query: 'judgeRun zzzVerifyClaim' })
    expect(partial.hits.length).toBeGreaterThan(0)
    expect(partial.unmatched).toEqual(['zzzverifyclaim'])
    // 中文词只命中其中一部分（事实、实层）也算这个词命中：不再报出「知识事实层」和跨字碎片「识事」
    const cjk = address({ query: '知识事实层 看板' })
    expect(cjk.hits.length).toBeGreaterThan(0)
    expect(cjk.unmatched).toEqual(['看板'])
    // 切不出词的（停用词、单字符）不报；`-词` 是排除边界，不算未命中
    expect(address({ query: 'judge the a 图' }).unmatched).toEqual([])
    expect(address({ query: 'judge -run -custom/server/sandbox' }).unmatched).toEqual([])
    expect(address({ query: '知识事实层 看板' }).tokens).toContain('识事')
  })

  it('预算：总预算 200 只够一条命中的详情，其余截断并标 truncated', () => {
    const res = address({ query: 'judge verifyKnowledge', budgetChars: 200 })
    expect(res.budgetChars).toBe(200)
    expect(res.hits).toHaveLength(1)
    expect(res.truncated).toBe(true)
  })

  it('limit 夹取：超出的命中截断并标 truncated；越界参数被夹到边界', () => {
    const res = address({ query: 'judge verifyKnowledge sandbox', limit: 1 })
    expect(res.hits).toHaveLength(1)
    expect(res.truncated).toBe(true)
    expect(address({ query: 'judge', limit: 99 }).budgetChars).toBe(4000)
    expect(address({ query: 'judge', budgetChars: 999999 }).budgetChars).toBe(12000)
    expect(address({ query: 'judge', budgetChars: 1 }).budgetChars).toBe(200)
  })

  it('查询词超上限被截断并注记', () => {
    const many = Array.from({ length: 40 }, (_, i) => `zz${i}aa`).join(' ')
    const res = address({ query: many })
    expect(res.tokens).toHaveLength(24)
    expect(res.notes.join('；')).toContain('超过上限')
  })

  it('确定性：同一输入两次寻址结果逐字节一致', () => {
    const a = JSON.stringify(address({ query: 'judge sandbox knowledge -test' }))
    const b = JSON.stringify(address({ query: 'judge sandbox knowledge -test' }))
    expect(a).toBe(b)
  })
})
