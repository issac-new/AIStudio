// compile-runner 端到端文件级测试（L058 M18/M19/M20/M34）。
// 依赖同属主命名空间闸与冲突契约/出处核验真实实现，夹具全部落临时目录。
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { runCompile, readCompileStatus, compileOutputDir } from '../compile-runner'
import { poolEntryOf, selectSharedPoolItems } from '../compile-inputs'
import {
  HUMAN_FIX_PLAN,
  HUMAN_RESOLUTION_BASIS,
  prepareContextPage,
  bodyWithoutTrailer,
} from '../conflict-contract'
import { namespaceDirOf } from '../namespace-guard'
import { makeJsonLineLookup } from '../store'
import type { CompileSourceEntry, ContextConflict, ContextItem } from '../types'

let storeDir = ''
let rootDir = ''
let srcFileA = ''
let srcFileB = ''
let savedStoreEnv: string | undefined

beforeEach(() => {
  savedStoreEnv = process.env.CONTEXT_SHARE_STORE
  storeDir = mkdtempSync(join(tmpdir(), 'ctxshare-runner-store-'))
  rootDir = mkdtempSync(join(tmpdir(), 'ctxshare-runner-root-'))
  process.env.CONTEXT_SHARE_STORE = storeDir

  srcFileA = join(rootDir, 'source-a.md')
  srcFileB = join(rootDir, 'source-b.md')
  writeFileSync(srcFileA, [
    '源A第一行：团队共享上下文出处记录甲',
    '源A第二行：出处记录乙含补充证据',
    '源A第三行：出处记录丙备用行',
  ].join('\n'), 'utf8')
  writeFileSync(srcFileB, [
    '源B第一行：决策与约束原始出处B1',
    '源B第二行：决策与约束原始出处B2',
  ].join('\n'), 'utf8')
})

afterEach(() => {
  if (savedStoreEnv === undefined) {
    delete process.env.CONTEXT_SHARE_STORE
  } else {
    process.env.CONTEXT_SHARE_STORE = savedStoreEnv
  }
  rmSync(storeDir, { recursive: true, force: true })
  rmSync(rootDir, { recursive: true, force: true })
})

function entryOf(overrides: Partial<CompileSourceEntry> & { key: string }): CompileSourceEntry {
  return {
    topic: '默认主题',
    title: overrides.key,
    text: `条目 ${overrides.key} 的共享正文`,
    kind: 'pool',
    evidenceLevel: 'observation',
    lineageKey: `lineage-${overrides.key}`,
    sourceRef: { path: srcFileA, line: 1 },
    ...overrides,
  }
}

function baselinePathOf(owner: string, name: string): string {
  return join(storeDir, 'baselines', namespaceDirOf(owner), `${name}.json`)
}

function listMarkdownMap(dir: string): Map<string, string> {
  const out = new Map<string, string>()
  if (!existsSync(dir)) return out
  const walk = (d: string): void => {
    for (const ent of readdirSync(d, { withFileTypes: true })) {
      const abs = join(d, ent.name)
      if (ent.isDirectory()) walk(abs)
      else if (ent.isFile() && ent.name.endsWith('.md')) out.set(relative(dir, abs), readFileSync(abs, 'utf8'))
    }
  }
  walk(dir)
  return out
}

function mtimeMap(dir: string): Map<string, number> {
  const out = new Map<string, number>()
  for (const rel of listMarkdownMap(dir).keys()) {
    out.set(rel, statSync(join(dir, rel)).mtimeMs)
  }
  return out
}

function buildHumanProtectedPage(compiledPage: string, humanSentence: string): string {
  const baseBody = bodyWithoutTrailer(compiledPage).trimEnd()
  const bodyWithHuman = `${baseBody}\n\n${humanSentence}\n\n`
  const rec: ContextConflict = {
    match_text: humanSentence,
    problem_description: '人工确认的权威结论，未经人工同意不得改写',
    reason: '负责人人工复核拍板',
    severity: 'high',
    state: 'fixed',
    begin_time: 1700000000,
    fix_plan: HUMAN_FIX_PLAN,
    fix_time: 1700000100,
    resolution_basis: HUMAN_RESOLUTION_BASIS,
    conflict_type: 'human_conclusion',
    resolved_by: 'human-reviewer',
    owner: 'owner-alpha',
  }
  const raw = `${bodyWithHuman}<!-- CONTEXT_CONFLICTS\n${JSON.stringify(rec, null, 2)}\n-->\n`
  const prep = prepareContextPage(raw)
  if (!prep.success) throw new Error(`fixture human page invalid: ${prep.code}`)
  return prep.content
}

function makePoolItem(overrides: Partial<ContextItem>): ContextItem {
  return {
    id: 'p-default',
    kind: 'fact',
    text: '私有原文',
    sharedText: null,
    ownerUserId: 'owner-alpha',
    visibility: 'private',
    teamKey: 'team-1',
    sourceRef: 'pool.json',
    contentHash: 'h',
    lineageKey: 'pool-lineage',
    subjectKey: null,
    value: null,
    ownerTag: null,
    revision: 1,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    sharedAt: '2026-12-01T00:00:00.000Z',
    sharedBy: 'owner-alpha',
    unsharedAt: null,
    ...overrides,
  }
}

describe('compile-runner 执行与回滚', () => {
  it('1. 首次 initial 且每页过 prepareContextPage；二次 noop 时产物与基线 mtimeMs 及字节完全不变', async () => {
    const owner = 'user-alpha'
    const name = 'wiki-initial-noop'
    const entries = [
      entryOf({ key: 'c-1', kind: 'constraint', topic: '审计规则', text: '写入共享池必须记录审计事件' }),
      entryOf({ key: 'p-1', kind: 'pool', topic: '缓存策略', text: '本地缓存默认六十秒过期', sourceRef: { path: srcFileA, line: 2 } }),
      entryOf({ key: 'd-1', kind: 'decision', topic: '部署', subjectKey: '部署方式', text: '采用单容器部署', sourceRef: { path: srcFileB, line: 1 } }),
    ]
    const opts = { ownerNamespace: owner, name, profile: 'project-wiki' as const, teamKey: 'team-1', root: rootDir, entries }

    const first = await runCompile(opts)
    expect(first.mode).toBe('initial')
    expect(first.completionStatus).toBe('completed')
    const outDir = compileOutputDir(owner, name)
    expect(first.outputDir).toBe(outDir)
    const beforeFiles = listMarkdownMap(outDir)
    expect(beforeFiles.size).toBeGreaterThanOrEqual(4)
    for (const [rel, content] of beforeFiles) {
      expect(existsSync(join(outDir, rel))).toBe(true)
      const prep = prepareContextPage(content)
      expect(prep.success).toBe(true)
    }

    const baseFile = baselinePathOf(owner, name)
    const baseMtimeBefore = statSync(baseFile).mtimeMs
    const baseRawBefore = readFileSync(baseFile, 'utf8')
    const mtimesBefore = mtimeMap(outDir)

    const second = await runCompile(opts)
    expect(second.mode).toBe('noop')
    expect(second.completionStatus).toBe('noop')
    expect(second.written).toBe(0)
    expect(second.compiledAt).toBe(first.compiledAt)

    const mtimesAfter = mtimeMap(outDir)
    expect(mtimesAfter.size).toBe(mtimesBefore.size)
    for (const [rel, mt] of mtimesBefore) {
      expect(mtimesAfter.get(rel)).toBe(mt)
    }
    const afterFiles = listMarkdownMap(outDir)
    for (const [rel, content] of beforeFiles) {
      expect(afterFiles.get(rel)).toBe(content)
    }
    expect(statSync(baseFile).mtimeMs).toBe(baseMtimeBefore)
    expect(readFileSync(baseFile, 'utf8')).toBe(baseRawBefore)
  })

  it('2. 改一条 entry.text 触发 incremental，未变化页 mtimeMs 不变；3. 只改 instruction 触发 full', async () => {
    const owner = 'user-beta'
    const name = 'wiki-incremental-full'
    const entries = [
      entryOf({ key: 'p-a', kind: 'pool', topic: '甲主题', text: '甲主题原始共享内容' }),
      entryOf({ key: 'p-b', kind: 'pool', topic: '乙主题', text: '乙主题原始共享内容', sourceRef: { path: srcFileA, line: 2 } }),
      entryOf({ key: 'p-c', kind: 'pool', topic: '丙主题', text: '丙主题原始共享内容', sourceRef: { path: srcFileB, line: 1 } }),
    ]
    const baseOpts = { ownerNamespace: owner, name, profile: 'project-wiki' as const, teamKey: 'team-1', root: rootDir }
    await runCompile({ ...baseOpts, entries })

    const outDir = compileOutputDir(owner, name)
    const mtimes1 = mtimeMap(outDir)
    const changedRel = Object.keys(Object.fromEntries(listMarkdownMap(outDir))).find((rel) => {
      if (rel === 'index.md') return false
      const content = readFileSync(join(outDir, rel), 'utf8')
      return content.includes('丙主题原始共享内容')
    }) ?? ''
    expect(changedRel.length).toBeGreaterThan(0)

    const modifiedEntries = entries.map((e) => (e.key === 'p-c' ? { ...e, text: '丙主题更新后的共享内容V2' } : e))
    const second = await runCompile({ ...baseOpts, entries: modifiedEntries })
    expect(second.mode).toBe('incremental')
    const updatedBody = readFileSync(join(outDir, changedRel), 'utf8')
    expect(updatedBody).toContain('丙主题更新后的共享内容V2')
    for (const [rel, mt] of mtimes1) {
      if (rel === changedRel) continue
      expect(statSync(join(outDir, rel)).mtimeMs).toBe(mt)
    }

    const third = await runCompile({ ...baseOpts, entries: modifiedEntries, instruction: '请侧重边界条件说明' })
    expect(third.mode).toBe('full')
    expect(third.completionStatus).toBe('completed')
  })

  it('4. 不可核验锚点被剔除：幽灵暗号不进任何产物与基线且 droppedUnverifiedAnchor 计数准确', async () => {
    const owner = 'user-gamma'
    const name = 'wiki-anchor-guard'
    const entries = [
      entryOf({ key: 'good-1', topic: '合规主题', text: '合法锚点的共享内容' }),
      entryOf({
        key: 'ghost-missing-file',
        topic: '幽灵主题',
        text: 'GHOST_SHOULD_NOT_APPEAR 幽灵暗号正文',
        sourceRef: { path: '不存在文件.md', line: 99 },
      }),
      entryOf({
        key: 'ghost-line-range',
        topic: '越界主题',
        text: 'GHOST_LINE_OUT_OF_RANGE 行号越界暗号',
        sourceRef: { path: srcFileA, line: 99999 },
      }),
    ]
    const res = await runCompile({
      ownerNamespace: owner,
      name,
      profile: 'project-wiki',
      teamKey: 'team-1',
      root: rootDir,
      entries,
    })
    expect(res.mode).toBe('initial')
    expect(res.droppedUnverifiedAnchor).toBe(2)

    const outDir = compileOutputDir(owner, name)
    const files = listMarkdownMap(outDir)
    expect(files.size).toBeGreaterThan(0)
    for (const content of files.values()) {
      expect(content.includes('GHOST_SHOULD_NOT_APPEAR')).toBe(false)
      expect(content.includes('GHOST_LINE_OUT_OF_RANGE')).toBe(false)
    }
    expect([...files.values()].some((c) => c.includes('合法锚点的共享内容'))).toBe(true)
    const baseRaw = readFileSync(baselinePathOf(owner, name), 'utf8')
    expect(baseRaw.includes('ghost-missing-file')).toBe(false)
    expect(baseRaw.includes('ghost-line-range')).toBe(false)
  })

  it('5. 私有暗号零泄漏：经 selectSharedPoolItems 组装输入后产物与基线均不含 private canary', async () => {
    const items: ContextItem[] = [
      makePoolItem({
        id: 'pool-shared-1',
        visibility: 'shared',
        teamKey: 'team-1',
        sharedText: 'SHARE_PUBLIC_OK_001 共享安全正文',
        text: 'SHARE_PUBLIC_OK_001 私有附加备注绝不外发',
      }),
      makePoolItem({
        id: 'pool-private-1',
        visibility: 'private',
        teamKey: 'team-1',
        text: 'PRIVATE_CANARY_987 本人私有秘密',
        sharedText: null,
      }),
    ]
    const poolFile = join(storeDir, 'pool.json')
    writeFileSync(poolFile, JSON.stringify({ items, nextSeq: 3 }, null, 2), 'utf8')

    const selected = selectSharedPoolItems(items, 'team-1')
    expect(selected).toHaveLength(1)
    const entries: CompileSourceEntry[] = []
    const lineOf = makeJsonLineLookup(poolFile)
    for (const item of selected) {
      const anchor = lineOf(item.id)
      expect(anchor).not.toBeNull()
      entries.push(poolEntryOf(item, anchor ?? { path: poolFile, line: 1 }))
    }

    const owner = 'user-pool'
    const name = 'wiki-pool-isolation'
    await runCompile({
      ownerNamespace: owner,
      name,
      profile: 'project-wiki',
      teamKey: 'team-1',
      root: rootDir,
      entries,
    })

    const outDir = compileOutputDir(owner, name)
    const allBodies = [...listMarkdownMap(outDir).values()].join('\n')
    expect(allBodies).toContain('SHARE_PUBLIC_OK_001')
    expect(allBodies.includes('PRIVATE_CANARY_987')).toBe(false)
    const baseRaw = readFileSync(baselinePathOf(owner, name), 'utf8')
    expect(baseRaw.includes('PRIVATE_CANARY_987')).toBe(false)
  })

  it('冲突条目编译产合法尾注，unresolvedConflicts 与尾注记录一致', async () => {
    const owner = 'user-conflict'
    const name = 'wiki-conflict-tail'
    const entries = [
      entryOf({ key: 'cf-1', topic: '超时阈值', subjectKey: 'timeout', value: '30s', text: '网关超时阈值应设为 30s' }),
      entryOf({ key: 'cf-2', topic: '超时阈值', subjectKey: 'timeout', value: '60s', text: '网关超时阈值应设为 60s' }),
    ]
    const res = await runCompile({
      ownerNamespace: owner,
      name,
      profile: 'project-wiki',
      teamKey: 'team-1',
      root: rootDir,
      entries,
    })
    expect(res.unresolvedConflicts).toBeGreaterThanOrEqual(1)
    const outDir = compileOutputDir(owner, name)
    const withConflict = [...listMarkdownMap(outDir).entries()].find(([, content]) => content.includes('CONTEXT_CONFLICTS') && content.includes('"unfixed"'))
    expect(withConflict).toBeTruthy()
    const prep = prepareContextPage(withConflict?.[1] ?? '')
    if (prep.success !== true) {
      throw new Error(`expected conflict page to pass prepareContextPage, got ${prep.code}`)
    }
    expect(prep.success).toBe(true)
    expect(prep.unresolvedCount).toBeGreaterThanOrEqual(1)
  })

  it('6. 人工结论锚被重编译抹掉时拒绝覆盖并整体回滚；旧页尾注损坏同样拒绝且字节不变', async () => {
    const owner = 'user-human'
    const name = 'wiki-human-protect'
    const entries = [
      entryOf({ key: 'h-1', kind: 'pool', topic: '发布窗口', text: '发布窗口原定周五凌晨执行' }),
      entryOf({ key: 'h-2', kind: 'pool', topic: '通知渠道', text: '通知渠道使用内部群机器人', sourceRef: { path: srcFileB, line: 2 } }),
    ]
    const baseOpts = { ownerNamespace: owner, name, profile: 'project-wiki' as const, teamKey: 'team-1', root: rootDir }
    const first = await runCompile({ ...baseOpts, entries })
    expect(first.mode).toBe('initial')

    const outDir = compileOutputDir(owner, name)
    const targetRel = first.pages.find((rel) => rel !== 'index.md' && rel.includes('发布窗口')) ?? ''
    expect(targetRel.length).toBeGreaterThan(0)
    const targetAbs = join(outDir, targetRel)
    const originalCompiled = readFileSync(targetAbs, 'utf8')

    const humanSentence = '人工拍板结论不可删。'
    const humanVersion = buildHumanProtectedPage(originalCompiled, humanSentence)
    writeFileSync(targetAbs, humanVersion, 'utf8')

    // 修改输入使编译新正文不再含该人工句。
    const changedEntries = entries.map((e) => (e.key === 'h-1' ? { ...e, text: '发布窗口改为周三上午执行，未提原人工拍板句' } : e))
    const baseBeforeRun2 = readFileSync(baselinePathOf(owner, name), 'utf8')
    const allBeforeRun2 = listMarkdownMap(outDir)

    let err1: unknown = null
    try {
      await runCompile({ ...baseOpts, entries: changedEntries })
    } catch (e) {
      err1 = e
    }
    expect(err1).toBeTruthy()
    expect((err1 as { code?: string }).code).toBe('compile_page_rejected')
    expect(readFileSync(targetAbs, 'utf8')).toBe(humanVersion)
    expect(readFileSync(baselinePathOf(owner, name), 'utf8')).toBe(baseBeforeRun2)
    const afterRun2 = listMarkdownMap(outDir)
    expect(afterRun2.size).toBe(allBeforeRun2.size)
    for (const [rel, content] of allBeforeRun2) {
      expect(afterRun2.get(rel)).toBe(content)
    }

    // 旧页尾注被人为改坏 JSON 后重编译同样拒绝且字节不变。
    const corruptOriginal = '尾注损坏前标记句。\n\n<!-- CONTEXT_CONFLICTS\n{ not-valid-json ,,, \n-->\n'
    writeFileSync(targetAbs, corruptOriginal, 'utf8')
    const baseBeforeRun3 = readFileSync(baselinePathOf(owner, name), 'utf8')
    let err2: unknown = null
    try {
      await runCompile({ ...baseOpts, entries: changedEntries, nowMs: Date.now() + 5000 })
    } catch (e) {
      err2 = e
    }
    expect(err2).toBeTruthy()
    expect((err2 as { code?: string }).code).toBe('compile_page_rejected')
    expect(readFileSync(targetAbs, 'utf8')).toBe(corruptOriginal)
    expect(readFileSync(baselinePathOf(owner, name), 'utf8')).toBe(baseBeforeRun3)
  })

  it('7. 来源撤回：纯自动旧页移除，含人工记录旧页移入 _preserved 原样保留，index 摘除链接', async () => {
    const owner = 'user-archive'
    const name = 'wiki-archive-withdraw'
    const autoRel = 'entity/自动撤回专题.md'
    const humanRel = 'entity/人工留档专题.md'
    const keepRel = 'entity/常驻保留专题.md'
    const initialEntries = [
      entryOf({ key: 'auto-1', topic: '自动撤回专题', text: '仅自动生成的专题内容将被撤回' }),
      entryOf({ key: 'hum-1', topic: '人工留档专题', text: '将被人工接管的专题原始内容', sourceRef: { path: srcFileA, line: 2 } }),
      entryOf({ key: 'keep-1', topic: '常驻保留专题', text: '持续保留的专题内容', sourceRef: { path: srcFileB, line: 1 } }),
    ]
    const first = await runCompile({
      ownerNamespace: owner,
      name,
      profile: 'project-wiki',
      teamKey: 'team-1',
      root: rootDir,
      entries: initialEntries,
    })
    expect(first.pages).toEqual(expect.arrayContaining([autoRel, humanRel, keepRel]))

    const outDir = compileOutputDir(owner, name)
    const humanSentence = '人工留档页的拍板结论永留档。'
    const humanVersion = buildHumanProtectedPage(readFileSync(join(outDir, humanRel), 'utf8'), humanSentence)
    writeFileSync(join(outDir, humanRel), humanVersion, 'utf8')

    const withdrawnEntries = initialEntries.filter((e) => e.key === 'keep-1')
    const second = await runCompile({
      ownerNamespace: owner,
      name,
      profile: 'project-wiki',
      teamKey: 'team-1',
      root: rootDir,
      entries: withdrawnEntries,
    })
    expect(second.mode).toBe('incremental')
    expect(second.removedPages).toBeGreaterThanOrEqual(1)
    expect(second.archivedPreservedPages).toBeGreaterThanOrEqual(1)

    expect(existsSync(join(outDir, autoRel))).toBe(false)
    expect(existsSync(join(outDir, humanRel))).toBe(false)
    expect(existsSync(join(outDir, '_preserved', humanRel))).toBe(true)
    expect(readFileSync(join(outDir, '_preserved', humanRel), 'utf8')).toBe(humanVersion)
    expect(existsSync(join(outDir, keepRel))).toBe(true)

    const newIndex = readFileSync(join(outDir, 'index.md'), 'utf8')
    expect(newIndex.includes(autoRel)).toBe(false)
    expect(newIndex.includes(humanRel)).toBe(false)
    expect(newIndex.includes(keepRel)).toBe(true)

    const baseJson = JSON.parse(readFileSync(baselinePathOf(owner, name), 'utf8')) as { pages: string[] }
    expect(baseJson.pages).not.toContain(autoRel)
    expect(baseJson.pages).not.toContain(humanRel)
    expect(baseJson.pages).toContain(keepRel)
  })

  it('8. __failBeforeWriteIndexForTests 写失败全量回滚（含新建文件与基线），并发同目标串行成功', async () => {
    const owner = 'user-rollback'
    const name = 'wiki-rollback'
    const initialEntries = [
      entryOf({ key: 'pend-0', kind: 'pending', topic: '待定', text: '回看日：2027-03-01 初始待定事项' }),
      entryOf({ key: 'rb-a', kind: 'pool', topic: '回滚甲', text: '回滚甲初始内容' }),
      entryOf({ key: 'rb-b', kind: 'pool', topic: '回滚乙', text: '回滚乙初始内容', sourceRef: { path: srcFileB, line: 2 } }),
    ]
    const baseOpts = { ownerNamespace: owner, name, profile: 'project-wiki' as const, teamKey: 'team-1', root: rootDir }
    await runCompile({ ...baseOpts, entries: initialEntries })

    const outDir = compileOutputDir(owner, name)
    const beforeFiles = listMarkdownMap(outDir)
    expect(beforeFiles.size).toBeGreaterThanOrEqual(4)
    const beforeBaseRaw = readFileSync(baselinePathOf(owner, name), 'utf8')

    const nextEntries = [
      entryOf({ key: 'pend-0', kind: 'pending', topic: '待定', text: '回看日：2027-03-01 改写后的待定事项触发首页变更' }),
      entryOf({ key: 'rb-a', kind: 'pool', topic: '回滚甲', text: '回滚甲修改后的内容' }),
      entryOf({ key: 'rb-b', kind: 'pool', topic: '回滚乙', text: '回滚乙初始内容', sourceRef: { path: srcFileB, line: 2 } }),
      entryOf({ key: 'rb-new', kind: 'pool', topic: '回滚新建', text: '本次失败尝试新建的页面正文' }),
    ]
    let caught: unknown = null
    try {
      await runCompile({ ...baseOpts, entries: nextEntries, __failBeforeWriteIndexForTests: 1 })
    } catch (e) {
      caught = e
    }
    expect(caught).toBeTruthy()
    expect((caught as { code?: string }).code).toBe('compile_write_rolled_back')

    const afterFiles = listMarkdownMap(outDir)
    expect(afterFiles.size).toBe(beforeFiles.size)
    expect([...afterFiles.keys()].sort()).toEqual([...beforeFiles.keys()].sort())
    for (const [rel, content] of beforeFiles) {
      expect(afterFiles.get(rel)).toBe(content)
    }
    expect(readFileSync(baselinePathOf(owner, name), 'utf8')).toBe(beforeBaseRaw)

    // 并发两次相同目标编译：串行链保证不互相覆盖，最终基线一致。
    const [r1, r2] = await Promise.all([
      runCompile({ ...baseOpts, entries: nextEntries }),
      runCompile({ ...baseOpts, entries: nextEntries }),
    ])
    expect(r1.outputDir).toBe(r2.outputDir)
    expect(r1.pages).toEqual(r2.pages)
    expect(r2.mode).toBe('noop')
    const status = readCompileStatus(owner, name)
    expect(status.available).toBe(true)
    expect(status.pages).toEqual(r1.pages)
    expect(finalBaseRawIncludes(baselinePathOf(owner, name))).toBe(true)
    expect(existsSync(join(outDir, 'entity/回滚新建.md'))).toBe(true)
    expect(readFileSync(join(outDir, 'analysis/open-items.md'), 'utf8')).toContain('改写后的待定事项触发首页变更')
  })

  it('9. readCompileStatus 按 ownerNamespace 跨人隔离，非法 name 不泄漏他人状态', async () => {
    const name = 'wiki-status-iso'
    await runCompile({
      ownerNamespace: 'owner-a-real',
      name,
      profile: 'team-playbook',
      teamKey: 'team-1',
      root: rootDir,
      withIndex: true,
      entries: [entryOf({ key: 's-1', topic: '操作手册', text: '先核对配置再重启服务' })],
    })

    const aStatus = readCompileStatus('owner-a-real', name)
    expect(aStatus.available).toBe(true)
    expect(aStatus.pages.length).toBeGreaterThanOrEqual(1)
    expect(aStatus.mode).toBe('initial')

    const bStatus = readCompileStatus('owner-b-other', name)
    expect(bStatus.available).toBe(false)
    expect(bStatus.pages).toEqual([])

    const badName = readCompileStatus('owner-a-real', '../escape')
    expect(badName.available).toBe(false)

    const explicitEnv = { ...process.env, CONTEXT_SHARE_STORE: storeDir }
    expect(compileOutputDir('owner-a-real', name, explicitEnv)).toBe(compileOutputDir('owner-a-real', name))
    expect(() => compileOutputDir('owner-a-real', 'a/b', explicitEnv)).toThrow()
    expect(existsSync(baselinePathOf('owner-a-real', name))).toBe(true)
  })
})

function finalBaseRawIncludes(baselineFile: string): boolean {
  const raw = readFileSync(baselineFile, 'utf8')
  return raw.includes('pend-0') && raw.includes('rb-new')
}
