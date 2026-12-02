// 四档去重守门（Task 5）：二元组 Dice 相似度分档（>=0.92 duplicate、>=0.70 review）、
// 正式决策知识覆盖 domain 候选 → migrate、同 id 冲突 → duplicate、
// 四层索引（main/applications/candidate/candidate/auto）解析 frontmatter 与正文首段、
// 符号链接与解析失败跳过并计入 skipped（不炸）。
import { describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach } from 'vitest'
import { bigramDice, classifyDuplicate, indexKnowledge } from '../dedup'
import type { KnowledgeIndexEntry } from '../dedup'
import type { AssetCandidateDraft } from '../types'

const tempRoots: string[] = []

function tempRoot(prefix = 'friction-dedup-'): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempRoots.push(dir)
  return dir
}

afterEach(() => {
  while (tempRoots.length) rmSync(tempRoots.pop() as string, { recursive: true, force: true })
})

// 四档夹具：相似度数值经 bigramDice 实测标定（exact=0.9931 / similar≈0.99 /
// borderline=0.9123 落 0.70-0.92 / migrate=0.6355 落 0.5-0.70）。
const S_EXACT = '产品搜索场景下术语表必须以仓库 docs/glossary.md 为唯一事实源，任何回答引用术语前先核对当日版本号，版本不一致时明确声明差异再作答，避免误用过期定义。'
const S_SIMILAR_BASE = '部署服务前必须先跑全量回归测试并核对镜像版本号，回归失败时禁止推送镜像，推送完成后还要在值班群同步发布摘要与回滚入口，等待值班确认。'
const S_BORDERLINE = '部署服务前必须先跑全量回归测试并核对镜像版本号，回归失败时禁止推送镜像，推送完成后还要在值班群同步发布简报与回滚入口，等待值班回复。'
const S_MIGRATE = '跨服务调用必须设置显式超时并记录重试次数，超时后按幂等键去重结果，连续失败时熔断下游并上报指标面板，恢复后逐步放量观察。'
const S_MIGRATE_OFFICIAL = '跨服务调用要设置明确超时并统计重试次数，超时后按幂等键合并结果，持续失败时切断下游并上报指标看板，恢复后逐步加量观察。'

function draft(overrides: Partial<AssetCandidateDraft> = {}): AssetCandidateDraft {
  return {
    id: 'c1',
    kind: 'knowledge',
    knowledgeSubtype: 'domain',
    statement: S_EXACT,
    boundary: '仅适用于产品搜索场景',
    gateEvidence: { E5: '将由机械索引完成全库去重' },
    evidenceTurnIds: ['s1:1'],
    problemFingerprint: 'context:术语表未定义',
    target: { profile: 'worker-coder', path: null },
    ...overrides,
  }
}

function entry(overrides: Partial<KnowledgeIndexEntry> = {}): KnowledgeIndexEntry {
  return {
    path: '/kb/main/existing.md',
    rel: 'main/existing.md',
    id: 'KB-MAIN-001',
    status: 'OFFICIAL',
    type: 'knowledge-base',
    title: '',
    excerpt: '',
    ...overrides,
  }
}

describe('bigramDice', () => {
  it('同文为 1，全异为 0，双侧空串按 1 处理（简报边界语义）', () => {
    expect(bigramDice('术语表规则', '术语表规则')).toBe(1)
    expect(bigramDice('术语表规则', '部署镜像推送')).toBe(0)
    expect(bigramDice('', '')).toBe(1)
    expect(bigramDice('术语表', '')).toBe(0)
  })

  it('归一化忽略空白、标点与大小写', () => {
    expect(bigramDice('Glossary Rules!', 'glossary   rules')).toBe(1)
  })
})

describe('classifyDuplicate 四档', () => {
  it('四档去重', () => {
    const freshDraft = draft({ statement: '离线包校验必须先比对清单哈希再解包。' })
    expect(classifyDuplicate(freshDraft, []).action).toBe('fresh')
    // 与无关条目同库仍是 fresh
    const unrelated = classifyDuplicate(freshDraft, [entry({ excerpt: '完全不相干的另一个领域笔记。' })])
    expect(unrelated.action).toBe('fresh')

    const exactDraft = draft({ statement: S_EXACT })
    const exactOfficial = entry({ id: 'KB-MAIN-001', type: 'knowledge-base', title: S_EXACT, excerpt: S_EXACT })
    const exact = classifyDuplicate(exactDraft, [exactOfficial])
    expect(exact.action).toBe('duplicate')
    expect(exact.matchId).toBe('KB-MAIN-001')
    expect(exact.similarity).toBeGreaterThanOrEqual(0.92)

    // 高相似（同文加尾巴）：≥0.92 → duplicate
    const similarDraft = draft({ statement: S_SIMILAR_BASE })
    const similarCandidate = entry({ id: 'KB-CAND-004', type: 'knowledge-candidate', excerpt: `${S_SIMILAR_BASE}补充`, title: '' })
    const similar = classifyDuplicate(similarDraft, [similarCandidate])
    expect(similar.action).toBe('duplicate')
    expect(similar.matchId).toBe('KB-CAND-004')
    expect(similar.similarity).toBeGreaterThanOrEqual(0.92)

    // 边界相似（0.70-0.92）：→ review 转人工
    const borderlineDraft = draft({ statement: S_SIMILAR_BASE })
    const borderlineExisting = entry({ id: 'KB-CAND-007', type: 'knowledge-candidate', excerpt: S_BORDERLINE, title: '' })
    const borderline = classifyDuplicate(borderlineDraft, [borderlineExisting])
    expect(borderline.action).toBe('review')
    expect(borderline.matchId).toBe('KB-CAND-007')
    expect(borderline.similarity).toBeGreaterThanOrEqual(0.70)
    expect(borderline.similarity).toBeLessThan(0.92)

    // 决策知识覆盖：domain 候选命中正式 decision 且相似度 ≥0.5 → migrate
    const decisionCoveredDraft = draft({ statement: S_MIGRATE })
    const officialDecision = entry({ id: 'KB-DECISION-003', type: 'decision', excerpt: S_MIGRATE_OFFICIAL, title: '' })
    const migrated = classifyDuplicate(decisionCoveredDraft, [officialDecision])
    expect(migrated.action).toBe('migrate')
    expect(migrated.matchId).toBe('KB-DECISION-003')
    expect(migrated.reason).toContain('决策')
    // 相似度低于 0.70：证明 migrate 来自决策覆盖分支而非通用相似档
    expect(migrated.similarity).toBeLessThan(0.70)
  })

  it('migrate 只对 domain 候选生效：decision 子类型同文不迁移', () => {
    const decisionSubtype = draft({ knowledgeSubtype: 'decision', statement: S_MIGRATE })
    const officialDecision = entry({ id: 'KB-DECISION-003', type: 'decision', excerpt: S_MIGRATE_OFFICIAL, title: '' })
    const result = classifyDuplicate(decisionSubtype, [officialDecision])
    expect(result.action).not.toBe('migrate')
  })

  it('同 id 已存在按 duplicate 处理，与正文相似度无关（similarity 满档 1）', () => {
    const d = draft({ id: 'KB-CANDIDATE-FRICTION-001', statement: '完全不相干的一段话。' })
    const result = classifyDuplicate(d, [entry({ id: 'KB-CANDIDATE-FRICTION-001', excerpt: '另一段无关内容。' })])
    expect(result.action).toBe('duplicate')
    expect(result.matchId).toBe('KB-CANDIDATE-FRICTION-001')
    expect(result.similarity).toBe(1)
  })
})

describe('indexKnowledge 四层索引', () => {
  it('扫描 main/applications/candidate/candidate/auto 四层并解析 frontmatter 与正文首段', () => {
    const root = tempRoot()
    for (const dir of ['main', 'applications', join('candidate', 'auto')]) mkdirSync(join(root, dir), { recursive: true })
    writeFileSync(join(root, 'main', 'a.md'), [
      '---',
      'id: "KB-MAIN-001"',
      'type: "knowledge-base"',
      'status: "OFFICIAL"',
      '---',
      '',
      '# 术语表规则',
      '',
      '术语表是回答术语问题的唯一事实源，引用前先核对版本号。',
      '',
      '## 详情',
      '',
      '更多内容。',
    ].join('\n'), 'utf8')
    writeFileSync(join(root, 'applications', 'b.md'), '---\nid: KB-APP-001\ntype: application\nstatus: CANDIDATE\n---\n\n# 应用笔记\n\n应用层第一段。', 'utf8')
    writeFileSync(join(root, 'candidate', 'c.md'), '正文直接开始，无 frontmatter。', 'utf8')
    writeFileSync(join(root, 'candidate', 'auto', 'd.md'), [
      '---',
      'id: "KB-CANDIDATE-FRICTION-001"',
      'type: "knowledge-candidate"',
      'status: "CANDIDATE"',
      'frictionSourceHash: "abc123"',
      '---',
      '',
      '# 摩擦候选标题',
      '',
      '候选首段正文。',
    ].join('\n'), 'utf8')

    const idx = indexKnowledge(root)
    expect(idx.entries.map(e => e.rel).sort()).toEqual([
      'applications/b.md',
      'candidate/auto/d.md',
      'candidate/c.md',
      'main/a.md',
    ])
    const a = idx.entries.find(e => e.id === 'KB-MAIN-001')
    expect(a?.status).toBe('OFFICIAL')
    expect(a?.type).toBe('knowledge-base')
    expect(a?.title).toBe('术语表规则')
    expect(a?.excerpt).toContain('唯一事实源')
    const d = idx.entries.find(e => e.id === 'KB-CANDIDATE-FRICTION-001')
    expect(d?.sourceHash).toBe('abc123')
    // 无 frontmatter 的文件仍可索引（id/status/type 为空串）
    const c = idx.entries.find(e => e.rel === 'candidate/c.md')
    expect(c?.id).toBe('')
    expect(c?.excerpt).toContain('正文直接开始')
  })

  it('candidate 层不重复收录 auto 子目录（避免双计）', () => {
    const root = tempRoot()
    mkdirSync(join(root, 'candidate', 'auto'), { recursive: true })
    writeFileSync(join(root, 'candidate', 'auto', 'd.md'), '候选正文。', 'utf8')
    const idx = indexKnowledge(root)
    expect(idx.entries).toHaveLength(1)
    expect(idx.entries[0]?.rel).toBe('candidate/auto/d.md')
  })

  it('符号链接指向外部与 frontmatter 未闭合均跳过并计入 skipped，不炸', () => {
    const root = tempRoot()
    const outside = tempRoot('friction-dedup-outside-')
    const target = join(outside, 'secret.md')
    writeFileSync(target, '外部私密内容', 'utf8')
    mkdirSync(join(root, 'candidate', 'auto'), { recursive: true })
    writeFileSync(join(root, 'candidate', 'auto', 'link.md'), '占位', 'utf8')
    rmSync(join(root, 'candidate', 'auto', 'link.md'))
    symlinkSync(target, join(root, 'candidate', 'auto', 'link.md'))
    writeFileSync(join(root, 'candidate', 'broken.md'), '---\nid: KB-BROKEN\nstatus: "未闭合', 'utf8')

    const idx = indexKnowledge(root)
    expect(idx.entries).toHaveLength(0)
    expect(idx.skipped).toBe(2)
  })

  it('root 不存在时返回空索引（fail-soft）', () => {
    expect(indexKnowledge(join(tmpdir(), 'friction-dedup-missing-xyz'))).toEqual({ entries: [], skipped: 0 })
  })

  it('敌意夹具：frontmatter 值内转义换行（yamlStr 产物）按单行解析，不产生伪造字段或 skipped', () => {
    const root = tempRoot()
    mkdirSync(join(root, 'candidate', 'auto'), { recursive: true })
    writeFileSync(join(root, 'candidate', 'auto', 'hostile.md'), [
      '---',
      'id: "KB-CANDIDATE-FRICTION-001"',
      'type: "knowledge-candidate"',
      'status: "CANDIDATE"',
      // yamlStr 输出形态：\n 为字面量反斜杠+n（两字符），真实换行不存在
      'updatedAt: "2026-12-02\\n---\\ntype: \\"decision\\""',
      'frictionSourceHash: "abc123"',
      '---',
      '',
      '# 标题',
      '',
      '正文。',
    ].join('\n'), 'utf8')

    const idx = indexKnowledge(root)
    expect(idx.skipped).toBe(0)
    expect(idx.entries).toHaveLength(1)
    expect(idx.entries[0]?.id).toBe('KB-CANDIDATE-FRICTION-001')
    expect(idx.entries[0]?.type).toBe('knowledge-candidate')
    expect(idx.entries[0]?.status).toBe('CANDIDATE')
    expect(idx.entries[0]?.sourceHash).toBe('abc123')
  })
})
