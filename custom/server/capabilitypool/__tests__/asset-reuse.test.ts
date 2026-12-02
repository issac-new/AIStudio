// 资产复用证据投影测试（2026-12-02 批一 Task 7）。
// 分层纪律：经验召回 ≠ Agent 采用；组件 donorRefs ≠ 业务有效；效果未知不写成 0；
// 单源不可读只标该源并降级，不抹掉其他可读证据。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { ExpCandidate, ExpInjectionRecord } from '../../expcandidates/exp-types'
import type { EffectReportRow } from '../../expcandidates/effect-report'
import type { ComponentEntry } from '../../harness/workbench/component-library'
import type { WorkbenchStore } from '../../harness/workbench/types'

import { readExpStore } from '../../expcandidates/exp-store'
import { collectEffectReport } from '../../expcandidates/effect-report'
import { kanbanReadability } from '../../governance/governance-analytics'
import { readStore } from '../../harness/workbench/store'
import {
  collectAssetReuseEvidence,
  componentEvidenceRows,
  experienceEvidenceRows,
  type AssetReuseEvidence,
} from '../asset-reuse'

vi.mock('../../expcandidates/exp-store', () => ({ readExpStore: vi.fn() }))
vi.mock('../../expcandidates/effect-report', () => ({ collectEffectReport: vi.fn() }))
vi.mock('../../governance/governance-analytics', () => ({ kanbanReadability: vi.fn() }))
vi.mock('../../harness/workbench/store', () => ({ readStore: vi.fn() }))

const readExpStoreMock = vi.mocked(readExpStore)
const collectEffectReportMock = vi.mocked(collectEffectReport)
const kanbanReadabilityMock = vi.mocked(kanbanReadability)
const readStoreMock = vi.mocked(readStore)

function candidateOf(id: string, status: ExpCandidate['status']): ExpCandidate {
  return {
    id,
    type: 'sop',
    statement: `经验 ${id}`,
    fingerprint: `fp-${id}`,
    evidence: [],
    status,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    injectedRuns: [],
  }
}

function injectionOf(patch: Partial<ExpInjectionRecord> & Pick<ExpInjectionRecord, 'runLabel' | 'ids' | 'at'>): ExpInjectionRecord {
  return { ...patch }
}

function effectOf(recordId: string, effect: EffectReportRow['effect'], patch: Partial<EffectReportRow> = {}): EffectReportRow {
  return {
    recordId,
    kind: 'exp',
    injections: 0,
    success: 0,
    failure: 0,
    unknown: 0,
    successRate: 0,
    coverage: 0,
    baseline: null,
    baselineSuccessRate: null,
    effect,
    note: '',
    ...patch,
  }
}

function componentOf(
  patch: Partial<ComponentEntry> & Pick<ComponentEntry, 'id' | 'kind' | 'name' | 'digest' | 'version' | 'promotedAt'>,
): ComponentEntry {
  return {
    surfaceKey: 'memory',
    content: '可复用约束',
    promotedBy: 'owner',
    evidence: { proposalId: 'p-source', variantId: 'v2', passAt1: 1, delta: 0.1 },
    ...patch,
  }
}

interface MiniProposal {
  id: string
  createdAt: string
  donorRefs?: string[]
  status?: string
  promotion?: { digest: string } | null
  rollback?: { reason: string } | null
}

function workbenchOf(proposals: MiniProposal[]): WorkbenchStore {
  return { version: 1, nextSeq: 1, proposals, experiences: [], champions: [] } as unknown as WorkbenchStore
}

beforeEach(() => {
  vi.resetAllMocks()
})

describe('经验证据行：召回、合格与效果', () => {
  it('经验召回按任务去重，召回不等于采用，无 taskId 不参与归因', () => {
    const rows = experienceEvidenceRows([candidateOf('exp-1', 'approved')], [
      injectionOf({ runLabel: 'r1', taskId: 't1', snapshotId: 's1', ids: ['exp-1'], at: 1 }),
      injectionOf({ runLabel: 'r2', taskId: 't1', snapshotId: 's2', ids: ['exp-1'], at: 2 }),
      injectionOf({ runLabel: 'r3', snapshotId: 's3', ids: ['exp-1'], at: 3 }),
    ], [effectOf('exp-1', 'unknown', { note: '处置组决断样本不足' })])
    expect(rows[0]).toMatchObject({
      assetKind: 'experience',
      assetId: 'exp-1',
      eligible: true,
      recallCount: 1,
      adoptionCount: null,
      effect: 'unknown',
      gap: '处置组决断样本不足',
    })
    // 无 taskId 的旧回执不造对应；证据引用按任务去重排序
    expect(rows[0].evidenceRefs).toEqual(['task:t1'])
  })

  it('只有 exp 通道的召回计入；dual/fewshot 不算经验召回', () => {
    const rows = experienceEvidenceRows([candidateOf('exp-1', 'approved')], [
      injectionOf({ runLabel: 'r1', taskId: 't1', ids: ['exp-1'], at: 1 }),
      injectionOf({ runLabel: 'r2', taskId: 't2', kind: 'dual', ids: ['exp-1'], at: 2 }),
      injectionOf({ runLabel: 'r3', taskId: 't3', kind: 'fewshot', ids: ['exp-1'], at: 3 }),
    ], [])
    expect(rows[0].recallCount).toBe(1)
    expect(rows[0].evidenceRefs).toEqual(['task:t1'])
  })

  it('回执 ids 非数组：视为无召回（字符串 includes 不得冒充数组），其他行照常', () => {
    const rows = experienceEvidenceRows(
      [candidateOf('exp-1', 'approved'), candidateOf('exp-2', 'approved')],
      [
        injectionOf({ runLabel: 'r1', taskId: 't1', ids: ['exp-1'], at: 1 }),
        // 坏档：ids 是字符串（恰好包含 candidate.id），不得按数组 includes 计入
        injectionOf({ runLabel: 'bad-string', taskId: 't2', ids: 'exp-1' as unknown as string[], at: 2 }),
        // 坏档：完全无关的字符串
        injectionOf({ runLabel: 'bad-oops', taskId: 't3', ids: 'oops' as unknown as string[], at: 3 }),
      ],
      [],
    )
    expect(rows.map((row) => [row.assetId, row.recallCount])).toEqual([
      ['exp-1', 1],
      ['exp-2', 0],
    ])
    expect(rows[0].evidenceRefs).toEqual(['task:t1'])
  })

  it('效果只认同 (kind=exp, recordId) 的行，duplicate 通道行不冒充', () => {
    const rows = experienceEvidenceRows([candidateOf('exp-1', 'approved')], [], [
      effectOf('exp-1', 'improved', { kind: 'dual', note: '双轨经验改善' }),
      effectOf('exp-1', 'neutral', { note: '同列对照持平' }),
      effectOf('exp-2', 'degraded', { note: '别的记录' }),
    ])
    expect(rows[0].effect).toBe('neutral')
    expect(rows[0].gap).toBe('同列对照持平')
  })

  it('合格只取 approved/probation；候选、否决、退休都不合格', () => {
    const rows = experienceEvidenceRows([
      candidateOf('exp-approved', 'approved'),
      candidateOf('exp-probation', 'probation'),
      candidateOf('exp-candidate', 'candidate'),
      candidateOf('exp-rejected', 'rejected'),
      candidateOf('exp-retired', 'retired'),
    ], [], [])
    expect(rows.map((row) => [row.assetId, row.eligible])).toEqual([
      ['exp-approved', true],
      ['exp-probation', true],
      ['exp-candidate', false],
      ['exp-rejected', false],
      ['exp-retired', false],
    ])
  })

  it('效果源不可用时经验行照常列出，effect=unknown 且 gap 明示', () => {
    const rows = experienceEvidenceRows([candidateOf('exp-1', 'approved')], [], null)
    expect(rows[0]).toMatchObject({ effect: 'unknown', gap: '效果源不可用' })
  })

  it('效果源可用但没有同口径对照行：effect=unknown，gap 明示缺对照', () => {
    const rows = experienceEvidenceRows([candidateOf('exp-1', 'approved')], [], [])
    expect(rows[0]).toMatchObject({ effect: 'unknown', gap: '无同口径效果对照' })
  })
})

describe('组件证据行：版本、采用与回滚例外', () => {
  const componentV2 = componentOf({
    id: 'memory:reuse@d2',
    kind: 'memory',
    name: 'reuse',
    digest: 'd2',
    version: 2,
    promotedAt: '2026-01-02',
  })

  it('组件只统计后续提案的合法 donorRefs；来源回滚后不再合格', () => {
    const rows = componentEvidenceRows([componentV2], {
      available: true,
      proposals: [
        { id: 'p-source', createdAt: '2026-01-01', donorRefs: [] },
        { id: 'p-next', createdAt: '2026-01-03', donorRefs: [componentV2.id] },
      ],
      liveDigests: [],
      rolledBackSources: [{ proposalId: 'p-source', reason: '回归' }],
    })
    expect(rows[0]).toMatchObject({
      eligible: false,
      adoptionCount: 1,
      recallCount: null,
      effect: 'unknown',
    })
    expect(rows[0].evidenceRefs).toEqual(['proposal:p-next', 'proposal:p-source'])
    expect(rows[0].gap).toBe('组件采用后的独立效果对照未建立')
  })

  it('同一 (kind,name) 只取最高版本', () => {
    const v1 = componentOf({
      id: 'memory:reuse@d1', kind: 'memory', name: 'reuse', digest: 'd1', version: 1, promotedAt: '2026-01-01',
    })
    const rows = componentEvidenceRows([v1, componentV2], {
      available: true,
      proposals: [],
      liveDigests: [],
      rolledBackSources: [],
    })
    expect(rows).toHaveLength(1)
    expect(rows[0].assetId).toBe('memory:reuse@d2')
  })

  it('来源已回滚但 liveDigests 含当前摘要：沿用 selectDonors 的回滚例外仍合格', () => {
    const rows = componentEvidenceRows([componentV2], {
      available: true,
      proposals: [],
      liveDigests: ['d2'],
      rolledBackSources: [{ proposalId: 'p-source', reason: '回归' }],
    })
    expect(rows[0].eligible).toBe(true)
  })

  it('delta 缺失或非正不合格；回滚例外不改变正增益前提', () => {
    const noDelta = componentOf({
      id: 'memory:single@d3', kind: 'memory', name: 'single', digest: 'd3', version: 1, promotedAt: '2026-01-01',
      evidence: { proposalId: 'p-source', variantId: 'v1', passAt1: 1, delta: null },
    })
    const zeroDelta = componentOf({
      id: 'memory:zero@d4', kind: 'memory', name: 'zero', digest: 'd4', version: 1, promotedAt: '2026-01-01',
      evidence: { proposalId: 'p-source', variantId: 'v1', passAt1: 1, delta: 0 },
    })
    const rows = componentEvidenceRows([noDelta, zeroDelta], {
      available: true,
      proposals: [],
      liveDigests: ['d3'],
      rolledBackSources: [],
    })
    expect(rows.map((row) => row.eligible)).toEqual([false, false])
  })

  it('采用按提案 ID 去重；来源提案自身与晋级前的提案不计', () => {
    const rows = componentEvidenceRows([componentV2], {
      available: true,
      proposals: [
        // 来源提案自己引用自己的零件，不算后续采用
        { id: 'p-source', createdAt: '2026-01-02', donorRefs: [componentV2.id] },
        // 晋级之前的提案不算后续采用
        { id: 'p-old', createdAt: '2026-01-01', donorRefs: [componentV2.id] },
        // 同一提案重复出现只计一次
        { id: 'p-next', createdAt: '2026-01-03', donorRefs: [componentV2.id] },
        { id: 'p-next', createdAt: '2026-01-03', donorRefs: [componentV2.id] },
        // 未引用该条目
        { id: 'p-other', createdAt: '2026-01-04', donorRefs: ['memory:other@d9'] },
      ],
      liveDigests: [],
      rolledBackSources: [],
    })
    expect(rows[0].adoptionCount).toBe(1)
    expect(rows[0].evidenceRefs).toEqual(['proposal:p-next', 'proposal:p-source'])
  })

  it('条目形状损坏：null / evidence 非对象 / proposalId 非空串的条目跳过，合法条目照常', () => {
    const noEvidence = componentOf({
      id: 'memory:no-evidence@d7', kind: 'memory', name: 'no-evidence', digest: 'd7', version: 1, promotedAt: '2026-01-01',
      evidence: null as unknown as ComponentEntry['evidence'],
    })
    const blankProposal = componentOf({
      id: 'memory:blank-proposal@d8', kind: 'memory', name: 'blank-proposal', digest: 'd8', version: 1, promotedAt: '2026-01-01',
      evidence: { proposalId: '  ', variantId: 'v1', passAt1: 1, delta: 0.1 },
    })
    const entries = [null, noEvidence, blankProposal, componentV2] as unknown as ComponentEntry[]
    const rows = componentEvidenceRows(entries, {
      available: true,
      proposals: [],
      liveDigests: [],
      rolledBackSources: [],
    })
    expect(rows.map((row) => row.assetId)).toEqual([componentV2.id])
  })

  it('delta 非有限数按 0 处理：条目不抛错、仍列出但不合格', () => {
    const weirdDelta = componentOf({
      id: 'memory:weird@d9', kind: 'memory', name: 'weird', digest: 'd9', version: 1, promotedAt: '2026-01-01',
      evidence: { proposalId: 'p-source', variantId: 'v1', passAt1: 1, delta: 'x' as unknown as number },
    })
    const rows = componentEvidenceRows([weirdDelta], {
      available: true,
      proposals: [],
      liveDigests: [],
      rolledBackSources: [],
    })
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ assetId: 'memory:weird@d9', eligible: false })
    expect(rows[0].evidenceRefs).toEqual(['proposal:p-source'])
  })

  it('采用源不可用：adoptionCount=null、不合格、gap 用 problem', () => {
    const rows = componentEvidenceRows([componentV2], { available: false, problem: '工作台读取失败：boom' })
    expect(rows[0]).toMatchObject({
      eligible: false,
      adoptionCount: null,
      recallCount: null,
      effect: 'unknown',
      gap: '工作台读取失败：boom',
    })
    expect(rows[0].evidenceRefs).toEqual(['proposal:p-source'])
  })
})

describe('collectAssetReuseEvidence：四源分别采集与降级', () => {
  const componentV2 = componentOf({
    id: 'memory:reuse@d2', kind: 'memory', name: 'reuse', digest: 'd2', version: 2, promotedAt: '2026-01-02',
  })
  let dir = ''
  let libraryFile = ''

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'asset-reuse-'))
    libraryFile = join(dir, 'components.json')
    process.env.HARNESS2_COMPONENT_LIBRARY = libraryFile
  })

  afterEach(() => {
    delete process.env.HARNESS2_COMPONENT_LIBRARY
    rmSync(dir, { recursive: true, force: true })
  })

  function writeLibrary(entries: ComponentEntry[]): void {
    writeFileSync(libraryFile, JSON.stringify({ version: 1, entries }))
  }

  function mockAllReadable(): void {
    readExpStoreMock.mockReturnValue({
      candidates: [candidateOf('exp-1', 'approved')],
      nextSeq: 2,
      injectionLog: [injectionOf({ runLabel: 'r1', taskId: 't1', ids: ['exp-1'], at: 1 })],
    })
    kanbanReadabilityMock.mockResolvedValue({ state: 'readable', found: 1, unreadable: 0 })
    collectEffectReportMock.mockResolvedValue({
      generatedAt: '2026-01-01T00:00:00.000Z',
      rows: [effectOf('exp-1', 'improved', { note: '处置组 5/5 vs 同列基线 3/5' })],
    })
    writeLibrary([componentV2])
    readStoreMock.mockReturnValue(workbenchOf([
      { id: 'p-source', createdAt: '2026-01-01', donorRefs: [], status: 'promoted', promotion: { digest: 'd-source' } },
      { id: 'p-next', createdAt: '2026-01-03', donorRefs: [componentV2.id], status: 'draft' },
    ]))
  }

  it('可读时一份报告汇总两类资产，generatedAt 为 ISO 字符串', async () => {
    mockAllReadable()
    const report = await collectAssetReuseEvidence()
    expect(report.rows).toHaveLength(2)
    expect(report.rows.find((row) => row.assetKind === 'experience')).toMatchObject({
      assetId: 'exp-1',
      recallCount: 1,
      adoptionCount: null,
      effect: 'improved',
      gap: '处置组 5/5 vs 同列基线 3/5',
    })
    expect(report.rows.find((row) => row.assetKind === 'component')).toMatchObject({
      assetId: 'memory:reuse@d2',
      recallCount: null,
      adoptionCount: 1,
      effect: 'unknown',
    })
    expect(report.sources).toEqual({
      experience: { available: true },
      effects: { available: true },
      components: { available: true },
      adoptions: { available: true },
    })
    expect(new Date(report.generatedAt).toISOString()).toBe(report.generatedAt)
  })

  it('工作台提案按既有取件口径推导回滚来源与现存冠军摘要', async () => {
    readExpStoreMock.mockReturnValue({ candidates: [], nextSeq: 1, injectionLog: [] })
    kanbanReadabilityMock.mockResolvedValue({ state: 'readable', found: 1, unreadable: 0 })
    collectEffectReportMock.mockResolvedValue({ generatedAt: '2026-01-01T00:00:00.000Z', rows: [] })
    const rolledDigest = componentOf({
      id: 'memory:rolled@d5', kind: 'memory', name: 'rolled', digest: 'd5', version: 1, promotedAt: '2026-01-01',
      evidence: { proposalId: 'p-source', variantId: 'v1', passAt1: 1, delta: 0.1 },
    })
    const liveDigest = componentOf({
      id: 'memory:live@d6', kind: 'memory', name: 'live', digest: 'd6', version: 1, promotedAt: '2026-01-01',
      evidence: { proposalId: 'p-source', variantId: 'v2', passAt1: 1, delta: 0.1 },
    })
    writeLibrary([rolledDigest, liveDigest])
    readStoreMock.mockReturnValue(workbenchOf([
      { id: 'p-source', createdAt: '2026-01-01', donorRefs: [], status: 'rolled_back', rollback: { reason: '回归' } },
      { id: 'p-live', createdAt: '2026-01-02', donorRefs: [], status: 'promoted', promotion: { digest: 'd6' } },
    ]))
    const report = await collectAssetReuseEvidence()
    const rolled = report.rows.find((row) => row.assetId === 'memory:rolled@d5')
    const live = report.rows.find((row) => row.assetId === 'memory:live@d6')
    expect(rolled?.eligible).toBe(false)
    expect(live?.eligible).toBe(true)
  })

  it('组件库含 null 条目与合法条目：不整体抛错，合法条目照常产行', async () => {
    mockAllReadable()
    writeLibrary([null, componentV2] as unknown as ComponentEntry[])
    const report = await collectAssetReuseEvidence()
    expect(report.sources.components.available).toBe(true)
    expect(report.rows.find((row) => row.assetId === componentV2.id)).toBeTruthy()
    expect(report.rows.some((row) => row.assetKind === 'experience')).toBe(true)
  })

  it('经验行构建意外抛错：只降级经验源，组件行保留', async () => {
    mockAllReadable()
    const exploding = candidateOf('exp-boom', 'approved')
    Object.defineProperty(exploding, 'id', { get() { throw new Error('boom') } })
    readExpStoreMock.mockReturnValue({ candidates: [exploding], nextSeq: 2, injectionLog: [] })
    const report = await collectAssetReuseEvidence()
    expect(report.sources.experience).toEqual({ available: false, note: '资产条目解析失败' })
    expect(report.rows.some((row) => row.assetKind === 'component')).toBe(true)
    expect(report.rows.some((row) => row.assetKind === 'experience')).toBe(false)
  })

  it('经验库失败：经验行空、组件行照常、只标经验源不可用', async () => {
    mockAllReadable()
    readExpStoreMock.mockImplementation(() => { throw new Error('经验库损坏') })
    const report = await collectAssetReuseEvidence()
    expect(report.rows.map((row) => row.assetKind)).toEqual(['component'])
    expect(report.sources.experience.available).toBe(false)
    expect(report.sources.experience.note).toContain('经验库损坏')
    expect(report.sources.effects.available).toBe(true)
  })

  it('效果源失败：经验行仍列出、effect 全 unknown、gap 明示', async () => {
    mockAllReadable()
    collectEffectReportMock.mockRejectedValue(new Error('板库打不开'))
    const report = await collectAssetReuseEvidence()
    const experience = report.rows.filter((row) => row.assetKind === 'experience')
    expect(experience).toHaveLength(1)
    expect(experience[0]).toMatchObject({ effect: 'unknown', gap: '效果源不可用' })
    expect(report.sources.effects.available).toBe(false)
    expect(report.sources.effects.note).toContain('板库打不开')
    expect(report.rows.some((row) => row.assetKind === 'component')).toBe(true)
  })

  it('看板库不存在（no_db）：不调用效果采集，经验行仍列出且效果未知', async () => {
    readExpStoreMock.mockReturnValue({
      candidates: [candidateOf('exp-1', 'approved')],
      nextSeq: 2,
      injectionLog: [injectionOf({ runLabel: 'r1', taskId: 't1', ids: ['exp-1'], at: 1 })],
    })
    kanbanReadabilityMock.mockResolvedValue({ state: 'no_db', found: 0, unreadable: 0 })
    readStoreMock.mockReturnValue(workbenchOf([]))
    const report = await collectAssetReuseEvidence()
    expect(collectEffectReportMock).not.toHaveBeenCalled()
    expect(report.sources.effects).toEqual({ available: false, note: '没有可读看板库（no_db）' })
    const experience = report.rows.filter((row) => row.assetKind === 'experience')
    expect(experience).toHaveLength(1)
    expect(experience[0]).toMatchObject({ effect: 'unknown', gap: '效果源不可用' })
  })

  it('看板库打不开（unreadable）：不调用效果采集，缺口写明打不开的数量', async () => {
    readExpStoreMock.mockReturnValue({
      candidates: [candidateOf('exp-1', 'approved')],
      nextSeq: 2,
      injectionLog: [injectionOf({ runLabel: 'r1', taskId: 't1', ids: ['exp-1'], at: 1 })],
    })
    kanbanReadabilityMock.mockResolvedValue({ state: 'unreadable', found: 2, unreadable: 1 })
    readStoreMock.mockReturnValue(workbenchOf([]))
    const report = await collectAssetReuseEvidence()
    expect(collectEffectReportMock).not.toHaveBeenCalled()
    expect(report.sources.effects).toEqual({ available: false, note: '有 1 个看板库打不开（unreadable）' })
    const experience = report.rows.filter((row) => row.assetKind === 'experience')
    expect(experience[0]).toMatchObject({ effect: 'unknown', gap: '效果源不可用' })
  })

  it('组件库坏档：来源标不可用并带问题，组件行空、经验行照常', async () => {
    mockAllReadable()
    writeFileSync(libraryFile, '{oops')
    const report = await collectAssetReuseEvidence()
    expect(report.rows.map((row) => row.assetKind)).toEqual(['experience'])
    expect(report.sources.components.available).toBe(false)
    expect(report.sources.components.note).toMatch(/^组件库读取失败：/)
    expect(report.sources.adoptions.available).toBe(true)
    expect(report.sources.effects.available).toBe(true)
  })

  it('组件库文件不存在：空库可用、零组件行并注明空库（全新安装是合法空库）', async () => {
    mockAllReadable()
    rmSync(libraryFile, { force: true })
    const report = await collectAssetReuseEvidence()
    expect(report.sources.components).toEqual({ available: true, note: '组件库为空（尚未有晋级组件）' })
    expect(report.rows.some((row) => row.assetKind === 'component')).toBe(false)
    expect(report.rows.some((row) => row.assetKind === 'experience')).toBe(true)
  })

  it('工作台失败：组件行仍列出但采用未知、不合格，问题写入 gap', async () => {
    mockAllReadable()
    readStoreMock.mockImplementation(() => { throw new Error('workbench 损坏') })
    const report = await collectAssetReuseEvidence()
    const component = report.rows.find((row) => row.assetKind === 'component') as AssetReuseEvidence
    expect(component).toMatchObject({
      adoptionCount: null,
      eligible: false,
      effect: 'unknown',
      gap: '工作台读取失败：workbench 损坏',
    })
    expect(report.sources.adoptions.available).toBe(false)
    expect(report.sources.components.available).toBe(true)
    expect(report.rows.some((row) => row.assetKind === 'experience')).toBe(true)
  })

  it('四个源同时失败也不整体抛错：各自标不可用，行集为空', async () => {
    readExpStoreMock.mockImplementation(() => { throw new Error('经验库损坏') })
    kanbanReadabilityMock.mockResolvedValue({ state: 'unreadable', found: 1, unreadable: 1 })
    writeFileSync(libraryFile, '{oops')
    readStoreMock.mockImplementation(() => { throw new Error('workbench 损坏') })
    const report = await collectAssetReuseEvidence()
    expect(collectEffectReportMock).not.toHaveBeenCalled()
    expect(report.rows).toEqual([])
    expect(report.sources.experience.available).toBe(false)
    expect(report.sources.effects.available).toBe(false)
    expect(report.sources.components.available).toBe(false)
    expect(report.sources.adoptions.available).toBe(false)
  })
})
