// 编译核心纯逻辑测试：process-index / compile-inputs / compile-state / wiki-compiler / playbook-compiler。
// 本文件只 import 无跨属主运行时依赖的模块，可独立运行。
import yaml from 'js-yaml'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  parseSpecDecisions,
  parseLedgerPending,
  parseDebtRegister,
  collectProcessIndex,
} from '../process-index'
import { poolEntryOf, constraintEntryOf, selectSharedPoolItems } from '../compile-inputs'
import {
  COMPILER_VERSION,
  normalizeCompileName,
  executionSignatureOf,
  diffSourceHashes,
  planCompile,
} from '../compile-state'
import { slugifyTitle, compileProjectWiki } from '../wiki-compiler'
import { compileTeamPlaybook } from '../playbook-compiler'
import type { CompileSourceEntry, ContextItem, SourceAnchor } from '../types'

function makePoolItem(overrides: Partial<ContextItem>): ContextItem {
  return {
    id: 'item-default',
    kind: 'fact',
    text: '本人私有原文',
    sharedText: null,
    ownerUserId: 'user-1',
    visibility: 'private',
    teamKey: 'team-1',
    sourceRef: 'source-default',
    contentHash: 'hash-default',
    lineageKey: '',
    subjectKey: null,
    value: null,
    ownerTag: null,
    revision: 1,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    sharedAt: null,
    sharedBy: null,
    unsharedAt: null,
    ...overrides,
  }
}

function makeEntry(overrides: Partial<CompileSourceEntry> & { key: string }): CompileSourceEntry {
  return {
    topic: '默认主题',
    title: overrides.key,
    text: '默认条目正文',
    kind: 'pool',
    evidenceLevel: 'observation',
    lineageKey: `lineage-${overrides.key}`,
    sourceRef: { path: '/tmp/source.md', line: 1 },
    ...overrides,
  }
}

function frontmatterField(markdown: string, field: string): string {
  const m = markdown.match(/^---\n([\s\S]*?)\n---/)
  if (!m || m[1] === undefined) throw new Error('missing frontmatter block')
  const parsed = yaml.load(m[1]) as Record<string, unknown> | null
  const v = parsed ? parsed[field] : undefined
  if (typeof v !== 'string') throw new Error(`missing or non-string frontmatter field ${field}`)
  return v
}

function firstH1(markdown: string): string {
  const h = markdown.split('\n').find((l) => l.startsWith('# '))
  return h === undefined ? '' : h.slice(2)
}

describe('process-index 解析器', () => {
  it('parseSpecDecisions 抽取表格与围栏外列表、真实行号、否决备选、取代目标与状态层级', () => {
    const content = [
      '# 示例规格', // 1
      '> 状态：已合并', // 2
      '', // 3
      '## 决策记录', // 4
      '| 编号 | 决策 | 依据 | 代价与备选 |', // 5
      '|---|---|---|---|', // 6
      '| D1 | 删整节（否决：历史信息有值）并取代 D2 | 收敛信息架构 | 保留双写 |', // 7
      '| D2 | 普通无否决决策 | 简单可靠 | 单写 |', // 8
      '', // 9
      '```markdown', // 10
      '- 围栏内假决策：绝不能被抽取', // 11
      '```', // 12
      '- 列表决策：采用本地优先缓存（否决：远端强一致）', // 13
      '', // 14
      '## 其它章节', // 15
      '- 段外列表不应被抽取', // 16
      '',
    ].join('\n')

    const rows = parseSpecDecisions('docs/superpowers/specs/demo.md', content)
    const lines = content.split('\n')
    expect(rows).toHaveLength(3)
    for (const row of rows) {
      const realLine = lines[row.anchor.line - 1] ?? ''
      expect(realLine.length).toBeGreaterThan(0)
      expect(realLine.includes(row.decision.slice(0, 6)) || realLine.includes('列表决策')).toBe(true)
    }

    const d1 = rows.find((r) => r.decision.includes('删整节'))
    expect(d1).toBeTruthy()
    expect(d1?.rejected).toContain('历史信息有值')
    expect(d1?.supersedes).toContain('D2')
    expect(d1?.status).toBe('已合并')
    expect(d1?.statusTier).toBe('final')
    expect(d1?.anchor.line).toBe(7)
    expect(d1?.rationale).toBe('收敛信息架构')

    const d2 = rows.find((r) => r.decision.includes('普通无否决决策'))
    expect(d2?.rejected).toEqual([])
    expect(d2?.anchor.line).toBe(8)

    const listRow = rows.find((r) => r.decision.includes('列表决策'))
    expect(listRow?.rejected).toContain('远端强一致')
    expect(listRow?.anchor.line).toBe(13)
    expect(rows.some((r) => r.decision.includes('假决策') || r.decision.includes('段外列表'))).toBe(false)
  })

  it('parseSpecDecisions 处理决策列为短编号回退与草案/缺省 statusTier', () => {
    const draftContent = [
      '## 决策记录',
      '| 决策 | 内容 | 依据 |',
      '|---|---|---|',
      '| D3 | 编号在决策列时的真实陈述 | 回退验证 |',
      '- 草案列表决策',
    ].join('\n')
    const draftRows = parseSpecDecisions('spec-draft.md', draftContent)
    expect(draftRows).toHaveLength(2)
    expect(draftRows[0]?.decision).toBe('编号在决策列时的真实陈述')
    expect(draftRows[0]?.subjectKey).toBe('spec-draft.md#D3')
    expect(draftRows.every((r) => r.statusTier === 'draft')).toBe(true)
    expect(draftRows[0]?.status).toBeNull()
    expect(parseSpecDecisions('spec-draft.md', '# 无决策记录章节\n- 不在章节内')).toEqual([])
  })

  it('parseLedgerPending 只收记档待定、正确计算 overdue 与 owner=null 及行锚', () => {
    const content = [
      '# 吸收总账', // 1
      '## 二、记档待定', // 2
      '| 编号 | 提出处 | 事项 | 回看日 | 处置 |', // 3
      '|---|---|---|---|---|', // 4
      '| P001 | L008 | 过期挂账事项 | 2026-01-01 | 记档待定 |', // 5
      '| P002 | L009 | 已收缩吸收事项 | 2020-01-01 | 收缩吸收 |', // 6
      '| P003 | L010 | 未到期挂账事项 | 2099-12-31 | 记档待定 |', // 7
      '## 三、后续', // 8
      '| 编号 | 提出处 | 事项 | 回看日 | 处置 |', // 9
      '|---|---|---|---|---|', // 10
      '| P099 | L099 | 其它章节挂账 | 2020-01-01 | 记档待定 |', // 11
      '',
    ].join('\n')
    const rows = parseLedgerPending('team/shared/research/absorption-ledger.md', content, '2026-12-22')
    const lines = content.split('\n')
    expect(rows.map((r) => r.id)).toEqual(['P001', 'P003'])
    expect(rows[0]?.overdue).toBe(true)
    expect(rows[0]?.owner).toBeNull()
    expect(rows[0]?.origin).toBe('L008')
    expect(rows[1]?.overdue).toBe(false)
    for (const r of rows) {
      expect(lines[r.anchor.line - 1]).toContain(r.id)
    }
  })

  it('parseDebtRegister 支持顶层数组与 items 包装、过滤 resolved、缺 owner 给 null、真实行锚与坏 JSON 上抛', () => {
    const arr = [
      { id: 'debt-alpha-1', description: '开放债务甲', owner: '张三', status: 'open' },
      { id: 'debt-beta-2', description: '缺负责人债务', owner: '', status: 'in_progress' },
      { id: 'debt-resolved-3', description: '已清偿债务', owner: '李四', status: 'resolved' },
    ]
    const pretty = JSON.stringify(arr, null, 2)
    const rows = parseDebtRegister('.qgate/registers/debt.json', pretty)
    const lines = pretty.split('\n')
    expect(rows).toHaveLength(2)
    expect(rows[0]?.owner).toBe('张三')
    expect(rows[1]?.owner).toBeNull()
    for (const r of rows) {
      expect(lines[r.anchor.line - 1]).toContain('"id"')
      expect(lines[r.anchor.line - 1]).toContain(r.id)
    }

    const wrapped = parseDebtRegister('debt.json', JSON.stringify({ items: arr }, null, 2))
    expect(wrapped).toHaveLength(2)
    expect(() => parseDebtRegister('debt.json', '{broken json')).toThrow()
  })
})

describe('collectProcessIndex 聚合与 fail-soft', () => {
  let root = ''
  let storeDir = ''
  const prevEnv: Record<string, string | undefined> = {}

  beforeEach(() => {
    prevEnv.CONTEXT_SHARE_STORE = process.env.CONTEXT_SHARE_STORE
    root = mkdtempSync(join(tmpdir(), 'ctxshare-pi-root-'))
    storeDir = mkdtempSync(join(tmpdir(), 'ctxshare-pi-store-'))
    process.env.CONTEXT_SHARE_STORE = storeDir
  })

  afterEach(() => {
    if (prevEnv.CONTEXT_SHARE_STORE === undefined) {
      delete process.env.CONTEXT_SHARE_STORE
    } else {
      process.env.CONTEXT_SHARE_STORE = prevEnv.CONTEXT_SHARE_STORE
    }
    rmSync(root, { recursive: true, force: true })
    rmSync(storeDir, { recursive: true, force: true })
  })

  it('正常汇总三类源、KG 回调缺省为 null 而非 0、q 过滤与 limit 截断标记', () => {
    mkdirSync(join(root, 'docs/superpowers/specs'), { recursive: true })
    writeFileSync(
      join(root, 'docs/superpowers/specs/a.md'),
      [
        '> 状态：已实施',
        '## 决策记录',
        '- 唯一暗号Alpha决策（否决：备选X方案）',
        '- 另一条Beta决策',
      ].join('\n'),
    )
    mkdirSync(join(root, 'team/shared/research'), { recursive: true })
    writeFileSync(
      join(root, 'team/shared/research/absorption-ledger.md'),
      [
        '## 二、记档待定',
        '| 编号 | 提出处 | 事项 | 回看日 | 处置 |',
        '|---|---|---|---|---|',
        '| P001 | L001 | 总账挂账Alpha | 2020-01-01 | 记档待定 |',
      ].join('\n'),
    )
    mkdirSync(join(root, '.qgate/registers'), { recursive: true })
    writeFileSync(join(root, '.qgate/registers/debt.json'), JSON.stringify([{ id: 'd-1', description: '债务Alpha', status: 'open' }]))

    const report = collectProcessIndex({ root, nowMs: Date.UTC(2026, 11, 22, 8, 0, 0) })
    expect(report.available).toBe(true)
    expect(report.sources).toEqual({ specs: 'ok', ledger: 'ok', debt: 'ok', kgConflicts: 'disabled' })
    expect(report.counts.openKgConflicts).toBeNull()
    expect(report.counts.decisions).toBe(2)
    expect(report.counts.overduePendingItems).toBe(1)
    expect(report.counts.debtOpenItems).toBe(1)
    expect(report.rejectedAlternatives.some((r) => r.text === '备选X方案')).toBe(true)
    expect(report.truncated).toBe(false)

    const kgOk = collectProcessIndex({ root, openKgConflicts: () => 7 })
    expect(kgOk.sources.kgConflicts).toBe('ok')
    expect(kgOk.counts.openKgConflicts).toBe(7)

    const kgFail = collectProcessIndex({
      root,
      openKgConflicts: () => {
        throw new Error('kg bridge down')
      },
    })
    expect(kgFail.sources.kgConflicts).toBe('unavailable')
    expect(kgFail.counts.openKgConflicts).toBeNull()

    const filtered = collectProcessIndex({ root, q: 'alpha' })
    expect(filtered.counts.decisions).toBe(1)
    expect(filtered.decisions).toHaveLength(1)
    expect(filtered.counts.pendingItems).toBe(1)
    expect(filtered.counts.debtOpenItems).toBe(1)
    expect(filtered.decisions[0]?.decision).toContain('Alpha')

    const limited = collectProcessIndex({ root, limit: 1 })
    expect(limited.decisions).toHaveLength(1)
    expect(limited.truncated).toBe(true)
    expect(limited.counts.decisions).toBe(2)
  })

  it('源全缺时 available=false；密钥行被跳过且 problems 不泄露密钥原文', () => {
    const emptyRoot = mkdtempSync(join(tmpdir(), 'ctxshare-pi-empty-'))
    try {
      const emptyReport = collectProcessIndex({ root: emptyRoot })
      expect(emptyReport.available).toBe(false)
      expect(emptyReport.sources.specs).toBe('missing')
      expect(emptyReport.sources.ledger).toBe('missing')
      expect(emptyReport.decisions).toEqual([])

      mkdirSync(join(root, 'docs/superpowers/specs'), { recursive: true })
      const secretToken = 'sk-ABCDEFGHIJKLMNOPQRSTUVWX123456'
      writeFileSync(
        join(root, 'docs/superpowers/specs/secret.md'),
        ['## 决策记录', `- 使用密钥 ${secretToken} 做鉴权`, '- 正常公开决策'].join('\n'),
      )
      const withSecret = collectProcessIndex({ root })
      expect(withSecret.available).toBe(true)
      expect(withSecret.decisions.some((d) => d.decision.includes(secretToken))).toBe(false)
      expect(withSecret.decisions.some((d) => d.decision.includes('正常公开决策'))).toBe(true)
      const sensitiveProblems = withSecret.problems.filter((p) => p.includes('敏感行'))
      expect(sensitiveProblems.length).toBeGreaterThanOrEqual(1)
      for (const p of withSecret.problems) {
        expect(p.includes(secretToken)).toBe(false)
      }
    } finally {
      rmSync(emptyRoot, { recursive: true, force: true })
    }
  })
})

describe('compile-inputs 私有隔离', () => {
  it('selectSharedPoolItems 只返回指定 teamKey 的 shared；poolEntryOf 拒绝 private 且绝不回退私有 text', () => {
    const sharedA = makePoolItem({
      id: 'shared-a',
      visibility: 'shared',
      teamKey: 'team-1',
      text: '私有原文绝密暗号',
      sharedText: '脱敏后的共享文本',
      kind: 'note',
      lineageKey: '',
      sourceRef: 'pool-source-a',
    })
    const privateB = makePoolItem({
      id: 'private-b',
      visibility: 'private',
      teamKey: 'team-1',
      text: 'PRIVATE_SECRET_SHOULD_NEVER_LEAK',
      sharedText: '撤回前残留缓存文本',
    })
    const otherTeam = makePoolItem({ id: 'shared-c', visibility: 'shared', teamKey: 'team-2', sharedText: '另一团队共享文本' })
    const anchor: SourceAnchor = { path: '/tmp/pool.json', line: 12 }

    const selected = selectSharedPoolItems([sharedA, privateB, otherTeam], 'team-1')
    expect(selected.map((i) => i.id)).toEqual(['shared-a'])

    expect(() => poolEntryOf(privateB, anchor)).toThrow('private item cannot enter compile')
    const entry = poolEntryOf(sharedA, anchor)
    expect(entry.text).toBe('脱敏后的共享文本')
    expect(entry.text).not.toContain('私有原文')
    expect(entry.evidenceLevel).toBe('inference')
    expect(entry.lineageKey).toBe('pool-source-a')
    expect(entry.sourceRef).toEqual(anchor)

    const cEntry = constraintEntryOf({ id: 'c-1', statement: '所有共享写入必须审计', sourceAnchor: '' }, anchor)
    expect(cEntry.kind).toBe('constraint')
    expect(cEntry.lineageKey).toBe('c-1')
    expect(cEntry.topic).toBe('约束规则')
  })
})

describe('compile-state 名称、签名与计划', () => {
  it('normalizeCompileName 严格白名单校验', () => {
    for (const bad of ['../x', 'a/b', '', 'a'.repeat(65), '..', '.hidden', 123, null, undefined, 'a b']) {
      expect(() => normalizeCompileName(bad)).toThrow('invalid compile name')
    }
    expect(normalizeCompileName('Wiki_2026-v1')).toBe('Wiki_2026-v1')
    expect(normalizeCompileName('a'.repeat(64))).toHaveLength(64)
  })

  it('executionSignatureOf 固定键序稳定且随 instruction 变化；diffSourceHashes 三键字典序', () => {
    const s1 = executionSignatureOf({ profile: 'project-wiki', teamKey: 't1', instruction: '重点写约束' })
    const s2 = executionSignatureOf({ instruction: '重点写约束', teamKey: 't1', profile: 'project-wiki' })
    const s3 = executionSignatureOf({ profile: 'project-wiki', teamKey: 't1', instruction: '改写架构' })
    expect(s1).toBe(s2)
    expect(s1).not.toBe(s3)
    expect(COMPILER_VERSION).toBe('contextshare-1')

    const diff = diffSourceHashes({ z: '1', m: 'old', d: '1' }, { b: '1', m: 'new', d: '1', a: '1' })
    expect(diff.added).toEqual(['a', 'b'])
    expect(diff.modified).toEqual(['m'])
    expect(diff.deleted).toEqual(['z'])
  })

  it('planCompile 覆盖 initial/full/noop/incremental(output-missing 与 sources-changed)', () => {
    const base = {
      baselineHashes: { k1: 'h1' },
      currentHashes: { k1: 'h1' },
      expectedPages: ['index.md', 'concept/a.md'],
      existingPagesOnDisk: new Set(['index.md', 'concept/a.md']),
    }
    const initial = planCompile({ ...base, hasBaseline: false, baselineSignature: null, currentSignature: 'sig' })
    expect(initial.mode).toBe('initial')
    expect(initial.noop).toBe(false)
    expect(initial.added).toEqual(['k1'])

    const full = planCompile({ ...base, hasBaseline: true, baselineSignature: 'old-sig', currentSignature: 'new-sig' })
    expect(full.mode).toBe('full')
    expect(full.reason).toBe('signature-changed')

    const noop = planCompile({ ...base, hasBaseline: true, baselineSignature: 'sig', currentSignature: 'sig' })
    expect(noop.mode).toBe('noop')
    expect(noop.noop).toBe(true)

    const missingOut = planCompile({
      ...base,
      hasBaseline: true,
      baselineSignature: 'sig',
      currentSignature: 'sig',
      existingPagesOnDisk: new Set(['index.md']),
    })
    expect(missingOut.mode).toBe('incremental')
    expect(missingOut.noop).toBe(false)
    expect(missingOut.reason).toBe('output-missing')

    const changed = planCompile({
      ...base,
      hasBaseline: true,
      baselineSignature: 'sig',
      currentSignature: 'sig',
      currentHashes: { k1: 'h1-changed' },
    })
    expect(changed.mode).toBe('incremental')
    expect(changed.reason).toBe('sources-changed')
    expect(changed.modified).toEqual(['k1'])
  })
})

describe('wiki-compiler 与 playbook-compiler 纯编译器', () => {
  it('slugifyTitle 清洗 ASCII/CJK、去点开头、空标题回退与 60 字截断', () => {
    expect(slugifyTitle('  Hello World! 2026 ', 'fb')).toBe('hello-world-2026')
    expect(slugifyTitle('团队约束规则', 'fb')).toBe('团队约束规则')
    expect(slugifyTitle('!!!', 'Fallback Title')).toBe('fallback-title')
    expect(slugifyTitle('', 'item-abcd1234')).toBe('item-abcd1234')
    expect(slugifyTitle('a'.repeat(80), 'fb').length).toBe(60)
    expect(slugifyTitle('...hidden...', 'fb').startsWith('.')).toBe(false)
  })

  it('compileProjectWiki 产出四类页与 index，index 描述与各页 frontmatter 一字不差且 H1 一致', () => {
    const entries: CompileSourceEntry[] = [
      makeEntry({ key: 'c1', kind: 'constraint', topic: '安全约束', title: '审计约束', text: '所有共享写操作必须落审计日志' }),
      makeEntry({ key: 'p1', kind: 'pool', topic: '网关超时', text: '默认网关超时为 30 秒' }),
      makeEntry({ key: 'p2', kind: 'pool', topic: '网关超时', text: '重试间隔采用指数退避' }),
      makeEntry({ key: 'd1', kind: 'decision', topic: '架构', subjectKey: '存储选型', text: '采用文件存储（否决：引入外部数据库）' }),
      makeEntry({ key: 'pending-1', kind: 'pending', topic: '待定', text: '回看：2027-02-01 复核缓存上限；事项：核对缓存阈值', ownerTag: null }),
    ]
    const out = compileProjectWiki({ entries, nowSec: 1700000000 })
    expect(out.bodies['index.md']).toBeTruthy()
    expect(out.bodies['analysis/open-items.md']).toBeTruthy()
    expect(out.bodies['analysis/open-items.md']).toContain('待认领')
    const conceptPaths = Object.keys(out.bodies).filter((p) => p.startsWith('concept/'))
    const entityPaths = Object.keys(out.bodies).filter((p) => p.startsWith('entity/'))
    const decisionPaths = Object.keys(out.bodies).filter((p) => p.startsWith('decision/'))
    expect(conceptPaths.length).toBe(1)
    expect(entityPaths.length).toBe(1) // 同 topic 聚合为一页
    expect(decisionPaths.length).toBe(1)
    expect(out.stats.entityCount).toBe(1)
    expect(out.stats.openItemCount).toBe(1)

    for (const [rel, body] of Object.entries(out.bodies)) {
      const desc = frontmatterField(body, 'description')
      const title = frontmatterField(body, 'title')
      expect(desc.length).toBeGreaterThan(0)
      expect(desc.includes('\n')).toBe(false)
      expect(desc.includes('冲突')).toBe(false)
      expect(title.includes('\n')).toBe(false)
      expect(firstH1(body)).toBe(title)
      const headings = body.split('\n').filter((l) => l.startsWith('#'))
      expect(headings.every((h) => !h.includes('冲突'))).toBe(true)
      if (rel !== 'index.md') {
        expect(frontmatterField(body, 'type').length).toBeGreaterThan(0)
      } else {
        expect(frontmatterField(body, 'type')).toBe('index')
      }
    }

    // 索引链接格式 `- [title](rel)：desc`，逐条与目标页 frontmatter description 比对。
    const indexBody = out.bodies['index.md'] ?? ''
    const linkLines = indexBody.split('\n').filter((l) => l.startsWith('- ['))
    expect(linkLines.length).toBe(Object.keys(out.bodies).length - 1)
    for (const line of linkLines) {
      const m = line.match(/^- \[([^\]]+)\]\(([^)]+)\)：(.*)$/)
      expect(m).not.toBeNull()
      const rel = m?.[2] ?? ''
      const indexDesc = m?.[3] ?? ''
      const targetBody = out.bodies[rel]
      expect(targetBody).toBeTruthy()
      expect(frontmatterField(targetBody ?? '', 'description')).toBe(indexDesc)
    }
  })

  it('compileProjectWiki 未消解互斥产 unfixed 且 match_text 逐字在 body，显式取代/final 可消解', () => {
    const conflictEntries = [
      makeEntry({ key: 'k1', topic: '超时', subjectKey: 'timeout-ms', value: '3000', text: '超时设为 3000ms' }),
      makeEntry({ key: 'k2', topic: '超时', subjectKey: 'timeout-ms', value: '5000', text: '超时设为 5000ms' }),
    ]
    const unresolved = compileProjectWiki({ entries: conflictEntries, nowSec: 1700000123 })
    const entityRel = Object.keys(unresolved.bodies).find((p) => p.startsWith('entity/')) ?? ''
    expect(entityRel.length).toBeGreaterThan(0)
    const records = unresolved.conflictsByPage[entityRel] ?? []
    expect(records.length).toBeGreaterThanOrEqual(1)
    const body = unresolved.bodies[entityRel] ?? ''
    for (const rec of records) {
      expect(rec.state).toBe('unfixed')
      expect(rec.begin_time).toBe(1700000123)
      expect(body.includes(rec.match_text)).toBe(true)
    }

    const superseded = compileProjectWiki({
      entries: [
        { ...conflictEntries[0]!, supersedeKeys: ['k2'] },
        conflictEntries[1]!,
      ],
      nowSec: 1700000123,
    })
    expect(superseded.conflictsByPage[entityRel]).toEqual([])

    const tierResolved = compileProjectWiki({
      entries: [
        { ...conflictEntries[0]!, statusTier: 'final' },
        { ...conflictEntries[1]!, statusTier: 'draft' },
      ],
      nowSec: 1700000123,
    })
    expect(tierResolved.conflictsByPage[entityRel]).toEqual([])
  })

  it('compileTeamPlaybook 默认无 index、withIndex 有 index、四级标签透传、族去重计数正确、无空小节', () => {
    const baseEntries: CompileSourceEntry[] = [
      makeEntry({ key: 'e1', topic: '部署排障', lineageKey: 'fam-A', text: '同族来源一：检查端口占用', evidenceLevel: 'inference' }),
      makeEntry({ key: 'e2', topic: '部署排障', lineageKey: 'fam-A', text: '同族来源二：确认启动参数', evidenceLevel: 'synthesis' }),
      makeEntry({ key: 'e3', topic: '部署排障', lineageKey: 'fam-A', text: '同族来源三：验证健康探针', evidenceLevel: 'hypothesis' }),
      makeEntry({ key: 'e4', topic: '部署排障', lineageKey: 'fam-B', text: '异族来源：核对网关配置', evidenceLevel: 'observation' }),
    ]
    const noIndex = compileTeamPlaybook({ entries: baseEntries, nowSec: 1700000200 })
    expect('index.md' in noIndex.bodies).toBe(false)
    const rels = Object.keys(noIndex.bodies)
    expect(rels).toHaveLength(1)
    const rel = rels[0] ?? ''
    const body = noIndex.bodies[rel] ?? ''
    expect(frontmatterField(body, 'type')).toBe('distillation')
    expect(firstH1(body)).toBe(frontmatterField(body, 'title'))
    expect(frontmatterField(body, 'description').length).toBeGreaterThan(0)
    expect(body).toContain('共 4 条')
    expect(body).toContain('2 个独立证据族')
    expect(body).toContain('> 证据规模：共 4 条；独立证据族 2 个')
    expect(body).toContain('- [inference] 同族来源一：检查端口占用')
    expect(body).toContain('- [synthesis] 同族来源二')
    expect(body).toContain('- [hypothesis] 同族来源三')
    expect(body).toContain('- [observation] 异族来源')
    expect(body).not.toContain('## 排查与处理参考')
    expect(body.split('同族来源一：检查端口占用').length - 1).toBe(1)

    const mixed = compileTeamPlaybook({
      entries: [
        makeEntry({ key: 't1', kind: 'constraint', topic: '混合', text: '遇到启动报错先查配置文件权限' }),
        makeEntry({ key: 't2', kind: 'experience', topic: '混合', text: '复盘一次连接池耗尽处理' }),
        makeEntry({ key: 't3', kind: 'constraint', topic: '混合', text: '每次发布必须双人复核' }),
      ],
      nowSec: 1700000200,
    })
    const mixedRel = Object.keys(mixed.bodies)[0] ?? ''
    const mixedBody = mixed.bodies[mixedRel] ?? ''
    expect(mixedBody).toContain('## 排查与处理参考')
    expect(mixedBody).toContain('## 检查清单与适用边界')
    expect(mixedBody.includes('## 经验做法与补充说明')).toBe(false)
    expect(mixedBody.split('遇到启动报错先查配置文件权限').length - 1).toBe(1)
    expect(mixedBody.split('每次发布必须双人复核').length - 1).toBe(1)

    const withIndex = compileTeamPlaybook({ entries: baseEntries, withIndex: true, nowSec: 1700000200 })
    expect(withIndex.bodies['index.md']).toBeTruthy()
    expect(frontmatterField(withIndex.bodies['index.md'] ?? '', 'type')).toBe('index')

    const onlyConstraint = compileTeamPlaybook({
      entries: [makeEntry({ key: 'c-only', kind: 'constraint', topic: '纯约束', text: '必须开启审计日志开关' })],
      nowSec: 1700000200,
    })
    const onlyRel = Object.keys(onlyConstraint.bodies)[0] ?? ''
    const onlyBody = onlyConstraint.bodies[onlyRel] ?? ''
    expect(onlyBody).toContain('## 检查清单与适用边界')
    expect(onlyBody.includes('## 排查与处理参考')).toBe(false)
    expect(onlyBody.includes('## 经验做法与补充说明')).toBe(false)

    const conflictPlaybook = compileTeamPlaybook({
      entries: [
        makeEntry({ key: 'pk1', topic: '阈值', subjectKey: 'max-items', value: '10', text: '上限为 10' }),
        makeEntry({ key: 'pk2', topic: '阈值', subjectKey: 'max-items', value: '20', text: '上限为 20' }),
      ],
      nowSec: 1700000200,
    })
    const pkRel = Object.keys(conflictPlaybook.bodies).find((p) => p !== 'index.md') ?? ''
    const pkRecords = conflictPlaybook.conflictsByPage[pkRel] ?? []
    expect(pkRecords.length).toBe(1)
    expect(pkRecords[0]?.state).toBe('unfixed')
    const pkBody = conflictPlaybook.bodies[pkRel] ?? ''
    expect(pkBody.includes(pkRecords[0]?.match_text ?? '')).toBe(true)
    expect(pkBody.split('\n').filter((l) => l.startsWith('#')).every((l) => !l.includes('冲突'))).toBe(true)
  })
})
