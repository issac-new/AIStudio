// M24 约定候选卡与 M25 14 天冷启动盘点守门测试。
// 隔离纪律：CONSTRAINT_STORE 与 CONTEXT_SHARE_STORE 各自指向独立 tmp 子目录，beforeEach 备份、afterEach 精确恢复。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  CONVENTION_ANCHOR_PREFIX, CONVENTION_DRAFTS,
  conventionFingerprintOfAnchor, dismissConventionDraft, installConventionDrafts,
  listDismissedConventionFingerprints,
} from '../conventions'
import {
  DEFAULT_ACTIVE_WINDOW_MS, DEFAULT_COLD_START_MAX_ITEMS, DEFAULT_COLD_START_WINDOW_DAYS,
  DEFAULT_MAX_FILE_BYTES, classifyRecentWorkCandidate, planRecentWorkImport,
} from '../cold-start'
import { contextShareDir, conventionDismissedPath } from '../store'
import type { ColdStartTarget, RecentWorkCandidate } from '../types'
import * as constraintStore from '../../constraints/constraint-store'
import { createConstraintCard, listConstraintCards, updateConstraintCard } from '../../constraints/constraint-store'
import type { ConstraintCard } from '../../constraints/constraint-types'
import { defaultCorrectionColumns, noteFingerprint } from '../../constraints/constraint-extract'
import { constraintLinesForDispatch } from '../../constraints/constraint-inject'

const ENV_KEYS = ['CONSTRAINT_STORE', 'CONTEXT_SHARE_STORE', 'HERMES_COLUMNS_FILE', 'HERMES_WEB_UI_HOME'] as const
type EnvKey = (typeof ENV_KEYS)[number]

let tmpRoot = ''
let savedEnv: Partial<Record<EnvKey, string | undefined>> = {}

beforeEach(() => {
  tmpRoot = mkdtempSync(join(tmpdir(), 'ctxshare-conv-'))
  savedEnv = {}
  for (const key of ENV_KEYS) {
    savedEnv[key] = process.env[key]
    delete process.env[key]
  }
  process.env.CONSTRAINT_STORE = join(tmpRoot, 'constraints')
  process.env.CONTEXT_SHARE_STORE = join(tmpRoot, 'contextshare')
  process.env.HERMES_WEB_UI_HOME = join(tmpRoot, 'webui')
  process.env.HERMES_COLUMNS_FILE = join(tmpRoot, 'missing-columns.yaml')
})

afterEach(() => {
  vi.restoreAllMocks()
  for (const key of ENV_KEYS) {
    const prev = savedEnv[key]
    if (prev !== undefined) {
      process.env[key] = prev
    } else {
      delete process.env[key]
    }
  }
  if (tmpRoot) {
    rmSync(tmpRoot, { recursive: true, force: true })
  }
})

function captureError(fn: () => unknown): { message: string; status?: number; code?: string } {
  try {
    fn()
  } catch (e) {
    const err = e as { message?: unknown; status?: unknown; code?: unknown } | null
    return {
      message: err && typeof err.message === 'string' ? err.message : String(e),
      ...(err && typeof err.status === 'number' ? { status: err.status } : {}),
      ...(err && typeof err.code === 'string' ? { code: err.code } : {}),
    }
  }
  throw new Error('测试预期抛错但调用正常返回')
}

function requireCard(card: ConstraintCard | undefined): ConstraintCard {
  if (!card) throw new Error('测试预期找到约束卡但未找到')
  return card
}

function requireColumn(card: ConstraintCard): string {
  const cols = card.scope.columns ?? []
  const col = cols.find((c) => defaultCorrectionColumns().includes(c)) ?? cols[0]
  if (!col) throw new Error('测试预期约束卡具有非空适用列')
  return col
}

function setCardEnabled(card: ConstraintCard, enabled: boolean): ConstraintCard {
  return updateConstraintCard(card.id, {
    statement: card.statement,
    sourceAnchor: card.sourceAnchor,
    scope: card.scope,
    enabled,
  })
}

describe('conventions 约定候选卡（M24）', () => {
  it('四条草稿顺序与 slug 固定，文案长度满足 ≤480 字与建卡 ≤500 字约束', () => {
    expect(CONVENTION_DRAFTS).toHaveLength(4)
    expect(CONVENTION_DRAFTS.map((d) => d.slug)).toEqual([
      'check-context', 'record-decisions', 'separate-private-and-team', 'own-namespace-and-env-secrets',
    ])
    for (const d of CONVENTION_DRAFTS) {
      expect(d.title.trim().length).toBeGreaterThan(0)
      expect(d.statement.length).toBeGreaterThan(0)
      expect(d.statement.length).toBeLessThanOrEqual(480)
      expect(d.statement.length).toBeLessThanOrEqual(500)
    }
  })

  it('文案按本仓事实源自写：不含上游专有字样、协议与占位词，保留本仓接口与 env 引用示例', () => {
    for (const d of CONVENTION_DRAFTS) {
      expect(d.statement).not.toContain('viking://')
      expect(d.statement).not.toContain('OpenViking')
      expect(d.statement).not.toContain('待定')
    }
    expect(CONVENTION_DRAFTS[0]?.statement).toContain('/api/harness/context-share/process-index')
    expect(CONVENTION_DRAFTS[0]?.statement).toContain('/api/harness/context-share/pool')
    expect(CONVENTION_DRAFTS[1]?.statement).toContain('决策记录')
    expect(CONVENTION_DRAFTS[2]?.statement).toContain('private')
    expect(CONVENTION_DRAFTS[2]?.statement).toContain('teamKey')
    expect(CONVENTION_DRAFTS[3]?.statement).toContain('${API_TOKEN}')
  })

  it('conventionFingerprintOfAnchor 解析合法锚点并拒绝非法格式', () => {
    expect(conventionFingerprintOfAnchor(`${CONVENTION_ANCHOR_PREFIX}check-context#0123abcd`)).toBe('0123abcd')
    expect(conventionFingerprintOfAnchor(`${CONVENTION_ANCHOR_PREFIX}own-namespace-and-env-secrets#deadbeef`)).toBe('deadbeef')
    expect(conventionFingerprintOfAnchor('manual')).toBeNull()
    expect(conventionFingerprintOfAnchor(`${CONVENTION_ANCHOR_PREFIX}check-context#0123`)).toBeNull()
    expect(conventionFingerprintOfAnchor(`${CONVENTION_ANCHOR_PREFIX}check-context#0123abcg`)).toBeNull()
    expect(conventionFingerprintOfAnchor(`${CONVENTION_ANCHOR_PREFIX}Check-context#0123abcd`)).toBeNull()
    expect(conventionFingerprintOfAnchor(`${CONVENTION_ANCHOR_PREFIX}check-context#0123abcd\n`)).toBeNull()
    expect(conventionFingerprintOfAnchor('correction://decision/2026-12-22/T-1#0123abcd')).toBeNull()
  })

  it('首次安装返回 enabled:false 与 installed:4，落库四张卡全部停用、scope 非空、锚点可解析', () => {
    const res = installConventionDrafts()
    expect(res.enabled).toBe(false)
    expect(res.installed).toBe(4)
    expect(res.skippedExisting).toBe(0)
    expect(res.skippedDismissed).toBe(0)
    expect(res.createdIds).toHaveLength(4)

    const cards = listConstraintCards()
    expect(cards).toHaveLength(4)
    const columns = defaultCorrectionColumns()
    expect(columns.length).toBeGreaterThan(0)
    cards.forEach((card, idx) => {
      const draft = CONVENTION_DRAFTS[idx]
      expect(card.enabled).toBe(false)
      expect(card.statement).toBe(draft?.statement)
      expect(card.scope.columns?.length).toBeGreaterThan(0)
      expect([...(card.scope.columns ?? [])].sort()).toEqual([...columns].sort())
      expect(card.sourceAnchor.length).toBeLessThanOrEqual(200)
      expect(card.sourceAnchor.startsWith(CONVENTION_ANCHOR_PREFIX)).toBe(true)
      const fp = conventionFingerprintOfAnchor(card.sourceAnchor)
      expect(fp).toBe(noteFingerprint(`${draft?.slug ?? ''}:${draft?.statement ?? ''}`))
      expect(conventionFingerprintOfAnchor(card.sourceAnchor)).not.toBeNull()
      expect(res.createdIds[idx]).toBe(card.id)
    })
  })

  it('停用候选绝不进入派单简报，启用一张后才注入并含陈述与卡 id', () => {
    installConventionDrafts()
    const cards = listConstraintCards()
    const first = requireCard(cards[0])
    const column = requireColumn(first)
    expect(constraintLinesForDispatch({ column })).toEqual([])

    const enabled = setCardEnabled(first, true)
    expect(enabled.enabled).toBe(true)
    const lines = constraintLinesForDispatch({ column })
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain(first.id)
    expect(lines[0]).toContain(first.statement)
    expect(listConstraintCards().filter((c) => c.enabled)).toHaveLength(1)

    const disabled = setCardEnabled(enabled, false)
    expect(disabled.enabled).toBe(false)
    expect(constraintLinesForDispatch({ column })).toEqual([])
  })

  it('重复安装幂等跳过已存在卡：停用与已启用状态都计入 known，绝不重复建卡', () => {
    installConventionDrafts()
    const firstPass = listConstraintCards()
    const c0 = requireCard(firstPass[0])
    setCardEnabled(c0, true)

    const second = installConventionDrafts()
    expect(second).toEqual({
      installed: 0, createdIds: [], skippedExisting: 4, skippedDismissed: 0, enabled: false,
    })
    expect(listConstraintCards()).toHaveLength(4)
    expect(listConstraintCards().filter((c) => c.enabled)).toHaveLength(1)
  })

  it('按来源锚指纹去重：同指纹但不同 slug 锚点的已有卡同样阻止重建', () => {
    const draft = CONVENTION_DRAFTS[0]
    const fp = noteFingerprint(`${draft?.slug}:${draft?.statement}`)
    createConstraintCard({
      statement: '人工改过的同名纪律陈述',
      sourceAnchor: `${CONVENTION_ANCHOR_PREFIX}custom-slug#${fp}`,
      scope: { columns: ['todo'] },
      enabled: true,
    })
    const res = installConventionDrafts()
    expect(res.installed).toBe(3)
    expect(res.skippedExisting).toBe(1)
    expect(res.skippedDismissed).toBe(0)
    expect(listConstraintCards()).toHaveLength(4)
  })

  it('已启用约定卡拒绝弃用：抛 status 409 与 convention_already_enabled，卡仍在库且不记弃用账', () => {
    installConventionDrafts()
    const card = requireCard(listConstraintCards()[0])
    setCardEnabled(card, true)
    const err = captureError(() => dismissConventionDraft(card.id))
    expect(err.status).toBe(409)
    expect(err.code).toBe('convention_already_enabled')
    expect(listConstraintCards()).toHaveLength(4)
    expect(listConstraintCards().some((c) => c.id === card.id)).toBe(true)
    expect(listDismissedConventionFingerprints()).toEqual([])
    expect(existsSync(conventionDismissedPath())).toBe(false)
  })

  it('停用后可弃用：删卡成功、账本记指纹且权限 0600，再次安装只跳过该指纹', () => {
    installConventionDrafts()
    const card = requireCard(listConstraintCards()[0])
    setCardEnabled(card, true)
    const disabled = setCardEnabled(card, false)
    expect(disabled.enabled).toBe(false)

    const res = dismissConventionDraft(card.id)
    expect(res).toEqual({ id: card.id, dismissed: true })
    expect(listConstraintCards()).toHaveLength(3)
    expect(listConstraintCards().some((c) => c.id === card.id)).toBe(false)

    const file = conventionDismissedPath()
    expect(existsSync(file)).toBe(true)
    expect(statSync(file).mode & 0o777).toBe(0o600)
    const raw = JSON.parse(readFileSync(file, 'utf8')) as { fingerprints: string[] }
    const fp = conventionFingerprintOfAnchor(card.sourceAnchor)
    expect(fp).not.toBeNull()
    expect(raw.fingerprints).toContain(fp)
    expect(listDismissedConventionFingerprints()).toEqual([fp])

    const again = installConventionDrafts()
    expect(again).toEqual({
      installed: 0, createdIds: [], skippedExisting: 3, skippedDismissed: 1, enabled: false,
    })
    expect(listConstraintCards()).toHaveLength(3)
    expect(listConstraintCards().some((c) => c.sourceAnchor === card.sourceAnchor)).toBe(false)
  })

  it('连续弃用两张不同约定卡时账本合并去重，再次安装按已弃用与已存在分别计数', () => {
    installConventionDrafts()
    const cards = listConstraintCards()
    const c0 = requireCard(cards[0])
    const c1 = requireCard(cards[1])
    expect(dismissConventionDraft(c0.id)).toEqual({ id: c0.id, dismissed: true })
    expect(dismissConventionDraft(c1.id)).toEqual({ id: c1.id, dismissed: true })
    expect(listConstraintCards()).toHaveLength(2)
    expect(listDismissedConventionFingerprints()).toHaveLength(2)

    const again = installConventionDrafts()
    expect(again.installed).toBe(0)
    expect(again.skippedDismissed).toBe(2)
    expect(again.skippedExisting).toBe(2)
    expect(listConstraintCards()).toHaveLength(2)
  })

  it('非约定普通卡拒绝弃用：抛 status 400 与 not_convention_card，普通卡不被误删', () => {
    const manual = createConstraintCard({
      statement: '人工维护的普通架构约束',
      sourceAnchor: 'manual',
      scope: { columns: ['todo'] },
      enabled: false,
    })
    const err = captureError(() => dismissConventionDraft(manual.id))
    expect(err.status).toBe(400)
    expect(err.code).toBe('not_convention_card')
    expect(listConstraintCards()).toHaveLength(1)
    expect(listConstraintCards()[0]?.id).toBe(manual.id)
    expect(existsSync(conventionDismissedPath())).toBe(false)
  })

  it('不存在的卡 id 抛 status 404 与 convention_not_found', () => {
    installConventionDrafts()
    const err = captureError(() => dismissConventionDraft('ctr-999'))
    expect(err.status).toBe(404)
    expect(err.code).toBe('convention_not_found')
    expect(listConstraintCards()).toHaveLength(4)
  })

  it('删卡失败时回滚已写入的 dismissed 账本：原文件恢复既有字节，原不存在则删除新建文件', () => {
    installConventionDrafts()
    const cards = listConstraintCards()
    const c0 = requireCard(cards[0])
    const c1 = requireCard(cards[1])
    dismissConventionDraft(c0.id)
    const path = conventionDismissedPath()
    const beforeRaw = readFileSync(path, 'utf8')

    const spy1 = vi.spyOn(constraintStore, 'deleteConstraintCard').mockImplementationOnce(() => {
      throw new Error('模拟删卡写盘失败')
    })
    const err1 = captureError(() => dismissConventionDraft(c1.id))
    spy1.mockRestore()
    expect(err1.message).toContain('模拟删卡写盘失败')
    expect(readFileSync(path, 'utf8')).toBe(beforeRaw)
    expect(listConstraintCards().some((c) => c.id === c1.id)).toBe(true)

    // 另起一个全新弃用账本（原本不存在文件），模拟删卡失败也不应留下新文件
    rmSync(path, { force: true })
    const spy2 = vi.spyOn(constraintStore, 'deleteConstraintCard').mockImplementationOnce(() => {
      throw new Error('模拟删卡二次失败')
    })
    const err2 = captureError(() => dismissConventionDraft(c1.id))
    spy2.mockRestore()
    expect(err2.message).toContain('模拟删卡二次失败')
    expect(existsSync(path)).toBe(false)
    expect(listConstraintCards().some((c) => c.id === c1.id)).toBe(true)
  })

  it('弃用账本为坏 JSON 时安装 fail-closed 抛错，绝不新建任何卡也不覆写坏档', () => {
    createConstraintCard({
      statement: '先存一张人工卡以证明 not-known 不触发新建',
      sourceAnchor: 'manual',
      scope: { columns: ['todo'] },
      enabled: false,
    })
    mkdirSync(contextShareDir(), { recursive: true })
    writeFileSync(conventionDismissedPath(), '{ broken', 'utf8')

    expect(() => installConventionDrafts()).toThrow()
    expect(listConstraintCards()).toHaveLength(1)
    expect(readFileSync(conventionDismissedPath(), 'utf8')).toBe('{ broken')
  })

  it('弃用账本结构非法（数组根、null、非数组 fingerprints、非字符串元素）时全部抛错且不建卡', () => {
    mkdirSync(contextShareDir(), { recursive: true })
    const badPayloads = [
      JSON.stringify([]),
      JSON.stringify(null),
      JSON.stringify('fingerprints'),
      JSON.stringify({}),
      JSON.stringify({ fingerprints: 'secret-risk' }),
      JSON.stringify({ fingerprints: ['abcd1234', 42] }),
    ]
    for (const payload of badPayloads) {
      writeFileSync(conventionDismissedPath(), payload, 'utf8')
      expect(() => installConventionDrafts()).toThrow()
      expect(listConstraintCards()).toHaveLength(0)
      expect(readFileSync(conventionDismissedPath(), 'utf8')).toBe(payload)
    }
  })

  it('约束卡库文件损坏时安装直接上抛且不覆写原库文件', () => {
    const dir = process.env.CONSTRAINT_STORE as string
    mkdirSync(dir, { recursive: true })
    const storeFile = join(dir, 'constraints.json')
    writeFileSync(storeFile, '{ bad constraints', 'utf8')
    expect(() => installConventionDrafts()).toThrow()
    expect(readFileSync(storeFile, 'utf8')).toBe('{ bad constraints')
  })
})

const NOW = Date.UTC(2026, 11, 22, 12, 0, 0)
const DAY_MS = 86_400_000

function candidate(over: Partial<RecentWorkCandidate> & { id: string }): RecentWorkCandidate {
  return {
    title: `标题 ${over.id}`,
    updatedAtMs: NOW - 2 * DAY_MS,
    sizeBytes: 1024,
    kind: 'doc',
    hasSecret: false,
    isDraftOrProcess: false,
    sourceRef: `docs/${over.id}.md`,
    ...over,
  }
}

function sumRecord(rec: Record<string, number>): number {
  return Object.values(rec).reduce((acc, n) => acc + n, 0)
}

function sumTargets(byTarget: Record<ColdStartTarget, number>): number {
  return byTarget['personal-memory'] + byTarget['personal-resources'] + byTarget['shared-candidate']
}

function findSelected(plan: ReturnType<typeof planRecentWorkImport>, id: string) {
  return plan.selected.find((x) => x.id === id)
}

describe('cold-start 14 天冷启动盘点（M25）', () => {
  it('导出默认常量与计划默认参数精确符合契约', () => {
    expect(DEFAULT_COLD_START_WINDOW_DAYS).toBe(14)
    expect(DEFAULT_COLD_START_MAX_ITEMS).toBe(50)
    expect(DEFAULT_ACTIVE_WINDOW_MS).toBe(2 * 3600 * 1000)
    expect(DEFAULT_MAX_FILE_BYTES).toBe(20 * 1024 * 1024)
    const plan = planRecentWorkImport({ items: [], nowMs: NOW })
    expect(plan.windowDays).toBe(14)
    expect(plan.maxItems).toBe(50)
    expect(plan.activeWindowMs).toBe(DEFAULT_ACTIVE_WINDOW_MS)
    expect(plan.maxBytes).toBe(DEFAULT_MAX_FILE_BYTES)
    expect(plan.totalCandidates).toBe(0)
    expect(plan.overflow).toBe(0)
    expect(plan.selected).toEqual([])
    expect(plan.byTarget).toEqual({ 'personal-memory': 0, 'personal-resources': 0, 'shared-candidate': 0 })
    expect(plan.skippedByReason).toEqual({})
  })

  it('近两天 memory 候选分入 personal-memory 桶，selected 形状为 reasons 空数组', () => {
    const item = candidate({ id: 'mem-1', kind: 'memory', title: '我的编码偏好', updatedAtMs: NOW - 2 * DAY_MS })
    const plan = planRecentWorkImport({ items: [item], nowMs: NOW })
    expect(plan.byTarget).toEqual({ 'personal-memory': 1, 'personal-resources': 0, 'shared-candidate': 0 })
    expect(plan.selected).toHaveLength(1)
    expect(plan.selected[0]).toEqual({
      id: 'mem-1',
      title: '我的编码偏好',
      target: 'personal-memory',
      reasons: [],
      sourceRef: 'docs/mem-1.md',
      updatedAtMs: NOW - 2 * DAY_MS,
    })
    expect(plan.overflow).toBe(0)
  })

  it('isDraftOrProcess 文档与 explicitPrivate 文档只进 personal-resources，不进共享候选', () => {
    const draftDoc = candidate({
      id: 'doc-draft', kind: 'doc', isDraftOrProcess: true, updatedAtMs: NOW - 3 * DAY_MS,
    })
    const privateDoc = candidate({
      id: 'doc-private', kind: 'doc', isDraftOrProcess: false, explicitPrivate: true, updatedAtMs: NOW - 1 * DAY_MS,
    })
    const privateSession = candidate({
      id: 'sess-private', kind: 'session', isDraftOrProcess: true, updatedAtMs: NOW - 4 * DAY_MS,
    })
    const plan = planRecentWorkImport({ items: [draftDoc, privateDoc, privateSession], nowMs: NOW })
    expect(plan.byTarget['personal-resources']).toBe(3)
    expect(plan.byTarget['shared-candidate']).toBe(0)
    expect(plan.selected).toHaveLength(3)
    for (const s of plan.selected) expect(s.target).toBe('personal-resources')
  })

  it('已确认成果 doc 与已完成 session 分入 shared-candidate 候选建议桶', () => {
    const doc = candidate({ id: 'doc-done', kind: 'doc', updatedAtMs: NOW - 1 * DAY_MS, isDraftOrProcess: false })
    const sess = candidate({
      id: 'sess-done', kind: 'session', updatedAtMs: NOW - 5 * DAY_MS, isDraftOrProcess: false, explicitPrivate: false,
    })
    const plan = planRecentWorkImport({ items: [doc, sess], nowMs: NOW })
    expect(plan.byTarget).toEqual({ 'personal-memory': 0, 'personal-resources': 0, 'shared-candidate': 2 })
    expect(plan.selected.map((s) => s.target)).toEqual(['shared-candidate', 'shared-candidate'])
    // 候选桶本身不等于已共享：只出现在 selected 与 byTarget 的 shared-candidate 计数里
    expect(plan.selected.map((s) => s.id).sort()).toEqual(['doc-done', 'sess-done'])
  })

  it('memory 类型按规则顺序优先归 personal-memory', () => {
    const mem = candidate({ id: 'mem-priv', kind: 'memory', explicitPrivate: true, isDraftOrProcess: true })
    const plan = planRecentWorkImport({ items: [mem], nowMs: NOW })
    expect(plan.byTarget['personal-memory']).toBe(1)
    expect(plan.byTarget['personal-resources']).toBe(0)
    expect(plan.selected[0]?.target).toBe('personal-memory')
  })

  it('hasSecret 为 true 的候选一律跳过并记主因 secret-risk', () => {
    const secret = candidate({ id: 'sec-1', hasSecret: true })
    const plan = planRecentWorkImport({ items: [secret], nowMs: NOW })
    expect(plan.selected).toEqual([])
    expect(plan.byTarget).toEqual({ 'personal-memory': 0, 'personal-resources': 0, 'shared-candidate': 0 })
    expect(plan.skippedByReason['secret-risk']).toBe(1)
    expect(plan.skippedByReason['too-large']).toBeUndefined()
    expect(sumRecord(plan.skippedByReason)).toBe(1)
    expect(plan.overflow).toBe(0)
  })

  it('大小边界：DEFAULT_MAX_FILE_BYTES + 1 判 too-large，恰好等于 DEFAULT_MAX_FILE_BYTES 可导入', () => {
    const over = candidate({ id: 'big-1', sizeBytes: DEFAULT_MAX_FILE_BYTES + 1 })
    const exact = candidate({ id: 'big-eq', sizeBytes: DEFAULT_MAX_FILE_BYTES })
    const plan = planRecentWorkImport({ items: [over, exact], nowMs: NOW })
    expect(findSelected(plan, 'big-1')).toBeUndefined()
    expect(findSelected(plan, 'big-eq')?.target).toBe('shared-candidate')
    expect(plan.selected).toHaveLength(1)
    expect(plan.skippedByReason['too-large']).toBe(1)
    expect(plan.byTarget['shared-candidate']).toBe(1)
  })

  it('sizeBytes 为负数、NaN 或 Infinity 时判 invalid-meta 且不判 too-large', () => {
    for (const sizeBytes of [-1, NaN, Infinity, Number.NEGATIVE_INFINITY]) {
      const item = candidate({ id: 'bad-size', sizeBytes })
      const single = classifyRecentWorkCandidate(item, { nowMs: NOW })
      expect(single.target).toBe('skipped')
      expect(single.reasons).toContain('invalid-meta')
      expect(single.reasons).not.toContain('too-large')
    }
    const plan = planRecentWorkImport({
      items: [
        candidate({ id: 's1', sizeBytes: -5 }),
        candidate({ id: 's2', sizeBytes: NaN }),
        candidate({ id: 's3', sizeBytes: Infinity }),
      ],
      nowMs: NOW,
    })
    expect(plan.skippedByReason['invalid-meta']).toBe(3)
    expect(plan.skippedByReason['too-large']).toBeUndefined()
    expect(plan.totalCandidates).toBe(3)
    expect(sumRecord(plan.skippedByReason) + sumTargets(plan.byTarget)).toBe(plan.totalCandidates)
  })

  it('活跃窗口严格小于 activeWindowMs：30 分钟前判 still-active，恰好 2h 前不判并正常导入', () => {
    const recent = candidate({ id: 'act-30m', updatedAtMs: NOW - 30 * 60 * 1000 })
    const boundary = candidate({ id: 'act-2h', updatedAtMs: NOW - DEFAULT_ACTIVE_WINDOW_MS })
    expect(classifyRecentWorkCandidate(recent, { nowMs: NOW }).reasons).toEqual(['still-active'])
    expect(classifyRecentWorkCandidate(boundary, { nowMs: NOW }).reasons).toEqual([])

    const plan = planRecentWorkImport({ items: [recent, boundary], nowMs: NOW })
    expect(findSelected(plan, 'act-30m')).toBeUndefined()
    expect(findSelected(plan, 'act-2h')?.target).toBe('shared-candidate')
    expect(plan.skippedByReason['still-active']).toBe(1)
    expect(plan.selected).toHaveLength(1)
  })

  it('activeWindowMs 自定义与归一：0 表示不设活跃冷却，负值与 NaN 回落默认 2h', () => {
    const recent = candidate({ id: 'act-cfg', updatedAtMs: NOW - 30 * 60 * 1000 })
    const zero = planRecentWorkImport({ items: [recent], nowMs: NOW, activeWindowMs: 0 })
    expect(zero.activeWindowMs).toBe(0)
    expect(zero.selected).toHaveLength(1)
    expect(zero.skippedByReason['still-active']).toBeUndefined()

    for (const activeWindowMs of [-1, NaN, Infinity]) {
      const fallback = planRecentWorkImport({ items: [recent], nowMs: NOW, activeWindowMs })
      expect(fallback.activeWindowMs).toBe(DEFAULT_ACTIVE_WINDOW_MS)
      expect(fallback.selected).toHaveLength(0)
      expect(fallback.skippedByReason['still-active']).toBe(1)
    }
  })

  it('时间窗口边界：15 天前与未来 1 小时判 outside-window（且不叠 still-active），恰好 14 天整可导入', () => {
    const old15 = candidate({ id: 't-15d', updatedAtMs: NOW - 15 * DAY_MS })
    const future = candidate({ id: 't-future', updatedAtMs: NOW + 3600_000 })
    const exact14 = candidate({ id: 't-14d', updatedAtMs: NOW - 14 * DAY_MS })
    expect(classifyRecentWorkCandidate(future, { nowMs: NOW }).reasons).toEqual(['outside-window'])
    expect(classifyRecentWorkCandidate(exact14, { nowMs: NOW }).reasons).toEqual([])

    const plan = planRecentWorkImport({ items: [old15, future, exact14], nowMs: NOW })
    expect(findSelected(plan, 't-15d')).toBeUndefined()
    expect(findSelected(plan, 't-future')).toBeUndefined()
    expect(findSelected(plan, 't-14d')?.target).toBe('shared-candidate')
    expect(plan.skippedByReason['outside-window']).toBe(2)
    expect(plan.selected).toHaveLength(1)
    expect(plan.totalCandidates).toBe(3)
  })

  it('windowDays 归一：夹 1..90，负值、NaN、Infinity 回落默认 14', () => {
    const fiveDaysOld = candidate({ id: 't-5d', updatedAtMs: NOW - 5 * DAY_MS })
    const narrow = planRecentWorkImport({ items: [fiveDaysOld], nowMs: NOW, windowDays: 3 })
    expect(narrow.windowDays).toBe(3)
    expect(narrow.skippedByReason['outside-window']).toBe(1)

    const zero = planRecentWorkImport({ items: [fiveDaysOld], nowMs: NOW, windowDays: 0 })
    expect(zero.windowDays).toBe(1)
    expect(zero.skippedByReason['outside-window']).toBe(1)

    const wide = planRecentWorkImport({ items: [fiveDaysOld], nowMs: NOW, windowDays: 200 })
    expect(wide.windowDays).toBe(90)
    expect(wide.selected).toHaveLength(1)

    for (const windowDays of [-1, NaN, Infinity]) {
      const fallback = planRecentWorkImport({ items: [fiveDaysOld], nowMs: NOW, windowDays })
      expect(fallback.windowDays).toBe(DEFAULT_COLD_START_WINDOW_DAYS)
      expect(fallback.selected).toHaveLength(1)
    }
  })

  it('复合跳过条目收集全部原因且保持固定优先级，但 skippedByReason 只给主原因加 1 且守恒成立', () => {
    const composite = candidate({
      id: 'composite',
      hasSecret: true,
      sizeBytes: DEFAULT_MAX_FILE_BYTES + 10,
      updatedAtMs: NOW - 20 * DAY_MS,
      kind: 'doc',
      isDraftOrProcess: false,
    })
    const single = classifyRecentWorkCandidate(composite, { nowMs: NOW })
    expect(single.reasons).toEqual(['secret-risk', 'too-large', 'outside-window'])
    expect(single.target).toBe('skipped')

    const items = [
      composite,
      candidate({ id: 'only-secret', hasSecret: true, updatedAtMs: NOW - 3 * DAY_MS }),
      candidate({ id: 'only-big', sizeBytes: DEFAULT_MAX_FILE_BYTES + 1 }),
      candidate({ id: 'only-nan', sizeBytes: NaN }),
      candidate({ id: 'only-old', updatedAtMs: NOW - 30 * DAY_MS }),
      candidate({ id: 'only-active', updatedAtMs: NOW - 10 * 60 * 1000 }),
      candidate({ id: 'ok-mem', kind: 'memory', updatedAtMs: NOW - 1 * DAY_MS }),
      candidate({ id: 'ok-draft', kind: 'doc', isDraftOrProcess: true, updatedAtMs: NOW - 2 * DAY_MS }),
      candidate({ id: 'ok-doc', kind: 'doc', updatedAtMs: NOW - 1 * DAY_MS }),
      candidate({ id: 'ok-sess', kind: 'session', updatedAtMs: NOW - 2 * DAY_MS }),
    ]
    const plan = planRecentWorkImport({ items, nowMs: NOW })
    expect(findSelected(plan, 'composite')).toBeUndefined()
    expect(plan.selected.map((s) => s.id).sort()).toEqual(['ok-doc', 'ok-draft', 'ok-mem', 'ok-sess'])
    expect(plan.skippedByReason).toEqual({
      'secret-risk': 2,
      'too-large': 1,
      'invalid-meta': 1,
      'outside-window': 1,
      'still-active': 1,
    })
    expect(sumRecord(plan.skippedByReason)).toBe(6)
    expect(sumTargets(plan.byTarget)).toBe(4)
    expect(plan.totalCandidates).toBe(10)
    expect(plan.totalCandidates).toBe(sumTargets(plan.byTarget) + sumRecord(plan.skippedByReason))
    expect(sumTargets(plan.byTarget)).toBe(plan.selected.length + plan.overflow)
  })

  it('maxItems 默认 50 做全局总量截断：60 条合格候选时 selected 50、overflow 10、byTarget 60', () => {
    const items: RecentWorkCandidate[] = []
    for (let i = 0; i < 60; i += 1) {
      items.push(candidate({
        id: `bulk-${String(i).padStart(3, '0')}`,
        kind: 'session',
        updatedAtMs: NOW - DEFAULT_ACTIVE_WINDOW_MS - (i + 1) * 60_000,
      }))
    }
    const plan = planRecentWorkImport({ items, nowMs: NOW })
    expect(plan.maxItems).toBe(DEFAULT_COLD_START_MAX_ITEMS)
    expect(plan.selected).toHaveLength(50)
    expect(plan.overflow).toBe(10)
    expect(plan.byTarget['shared-candidate']).toBe(60)
    expect(plan.byTarget['personal-memory'] + plan.byTarget['personal-resources']).toBe(0)
    expect(plan.totalCandidates).toBe(60)
    expect(plan.selected.length + plan.overflow).toBe(60)
    expect(plan.selected[0]?.id).toBe('bulk-000')
    expect(plan.selected[49]?.id).toBe('bulk-049')
  })

  it('maxItems: 10 按 updatedAtMs 最新优先截取，平手按 id 字典序升序', () => {
    const items: RecentWorkCandidate[] = []
    for (let i = 0; i < 15; i += 1) {
      items.push(candidate({
        id: `ord-${String(i).padStart(2, '0')}`,
        updatedAtMs: NOW - DEFAULT_ACTIVE_WINDOW_MS - (15 - i) * 3600_000,
      }))
    }
    const plan = planRecentWorkImport({ items, nowMs: NOW, maxItems: 10 })
    expect(plan.maxItems).toBe(10)
    expect(plan.selected).toHaveLength(10)
    expect(plan.overflow).toBe(5)
    expect(plan.byTarget['shared-candidate']).toBe(15)
    expect(plan.selected[0]?.id).toBe('ord-14')
    for (let i = 1; i < plan.selected.length; i += 1) {
      const prev = plan.selected[i - 1]
      const curr = plan.selected[i]
      expect((prev?.updatedAtMs ?? 0) >= (curr?.updatedAtMs ?? 0)).toBe(true)
    }

    const tieBase = NOW - 3 * 3600 * 1000
    const ties = [
      candidate({ id: 'tie-c', updatedAtMs: tieBase }),
      candidate({ id: 'tie-a', updatedAtMs: tieBase }),
      candidate({ id: 'tie-b', updatedAtMs: tieBase }),
    ]
    const tiePlan = planRecentWorkImport({ items: ties, nowMs: NOW, maxItems: 2 })
    expect(tiePlan.selected.map((s) => s.id)).toEqual(['tie-a', 'tie-b'])
    expect(tiePlan.overflow).toBe(1)
  })

  it('maxItems 非法或越界归一（负值、NaN 回落 50；0 夹到 1；超过 500 夹到 500）', () => {
    const items = [candidate({ id: 'only-one' })]
    for (const maxItems of [-3, NaN, Infinity]) {
      const p = planRecentWorkImport({ items, nowMs: NOW, maxItems })
      expect(p.maxItems).toBe(DEFAULT_COLD_START_MAX_ITEMS)
    }
    const zero = planRecentWorkImport({ items, nowMs: NOW, maxItems: 0 })
    expect(zero.maxItems).toBe(1)
    const huge = planRecentWorkImport({ items, nowMs: NOW, maxItems: 9999 })
    expect(huge.maxItems).toBe(500)
  })

  it('同 id 多条候选先去重并保留 updatedAtMs 最大那条（两种输入顺序结果一致）', () => {
    const older = candidate({ id: 'dup', title: '旧版本', updatedAtMs: NOW - 20 * DAY_MS, sourceRef: 'docs/old.md' })
    const newer = candidate({ id: 'dup', title: '新版本', updatedAtMs: NOW - 1 * DAY_MS, sourceRef: 'docs/new.md' })
    for (const items of [[older, newer], [newer, older]]) {
      const plan = planRecentWorkImport({ items, nowMs: NOW })
      expect(plan.totalCandidates).toBe(1)
      expect(plan.byTarget['shared-candidate']).toBe(1)
      expect(sumRecord(plan.skippedByReason)).toBe(0)
      expect(plan.selected).toHaveLength(1)
      expect(plan.selected[0]?.title).toBe('新版本')
      expect(plan.selected[0]?.sourceRef).toBe('docs/new.md')
      expect(plan.selected[0]?.updatedAtMs).toBe(NOW - 1 * DAY_MS)
    }
  })

  it('selected 的 title 压平连续空白并截断到不超过 120 字', () => {
    const rawTitle = '  alpha\n\tbeta  ' + 'x'.repeat(160) + '  '
    const item = candidate({ id: 'long-title', title: rawTitle })
    const plan = planRecentWorkImport({ items: [item], nowMs: NOW })
    const expected = ('alpha beta ' + 'x'.repeat(160)).slice(0, 120)
    expect(plan.selected[0]?.title).toBe(expected)
    expect(plan.selected[0]?.title.length).toBeLessThanOrEqual(120)
    expect(plan.selected[0]?.title).not.toMatch(/[\n\t]/)
  })

  it('纯函数性：调用前后入参深拷贝序列化完全一致，修改返回对象也不影响后续调用', () => {
    const items = [
      candidate({ id: 'p1', kind: 'memory' }),
      candidate({ id: 'p2', hasSecret: true }),
      candidate({ id: 'p3', kind: 'doc', updatedAtMs: NOW - 1 * DAY_MS }),
    ]
    const snapshot = JSON.stringify(items)
    const beforeClone = JSON.parse(snapshot) as RecentWorkCandidate[]
    const first = planRecentWorkImport({ items, nowMs: NOW })
    expect(JSON.stringify(items)).toBe(snapshot)
    expect(items).toEqual(beforeClone)

    const picked = requireSelected(first.selected[0])
    picked.reasons.push('mutated')
    first.byTarget['personal-memory'] = 999
    const second = planRecentWorkImport({ items, nowMs: NOW })
    expect(second.selected[0]?.reasons).toEqual([])
    expect(second.byTarget['personal-memory']).toBe(1)
    expect(JSON.stringify(items)).toBe(snapshot)
  })

  it('非测试环境共享夹具未被触碰：测试只读写 tmp 隔离目录', () => {
    const cDir = process.env.CONSTRAINT_STORE as string
    const ctxDir = process.env.CONTEXT_SHARE_STORE as string
    expect(cDir.startsWith(tmpRoot)).toBe(true)
    expect(ctxDir.startsWith(tmpRoot)).toBe(true)
    expect(cDir).not.toBe(ctxDir)
    installConventionDrafts()
    expect(existsSync(join(cDir, 'constraints.json'))).toBe(true)
    expect(listConstraintCards()).toHaveLength(4)
  })
})

function requireSelected<T>(item: T | undefined): T {
  if (item === undefined) throw new Error('测试预期 selected 至少含一项')
  return item
}
