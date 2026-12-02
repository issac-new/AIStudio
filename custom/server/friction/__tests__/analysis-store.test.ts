// 分析存档守门（Task 7）：analysisKey 含租户（变异探针锚点：删 tenantId 跨租户隔离测试
// 必须 FAIL）、0600 权限、租约 409/过期重跑、正文与租户会话 id 不落档。
import { afterEach, describe, expect, it } from 'vitest'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  ANALYSIS_LEASE_MS,
  acquireLease,
  analysisFileMode,
  analysisKey,
  getAnalysisRecord,
  listAnalyses,
  releaseLease,
  saveAnalysis,
} from '../analysis-store'
import { loadFrictionConfig } from '../config'
import type { AnalysisRecord } from '../types'
import type { FrictionActor } from '../source'

const tempRoots: string[] = []
function tempRoot(prefix = 'friction-store-'): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempRoots.push(dir)
  return dir
}
afterEach(() => {
  while (tempRoots.length) rmSync(tempRoots.pop() as string, { recursive: true, force: true })
})

function actorOf(id: string, username = id): FrictionActor {
  return { id, username, role: 'user', profiles: [username], status: 'active' }
}

// env 快照固定：generator/reviewer 身份跨断言稳定
const ENV = {
  GRAPH_JUDGE_BASE_URL: 'http://127.0.0.1:9101',
  GRAPH_JUDGE_MODEL: 'gen-model',
  EVAL_JUDGE_BASE_URL: 'http://127.0.0.1:9102',
  EVAL_JUDGE_MODEL: 'judge-model',
} as NodeJS.ProcessEnv
const EVAL = { judgeBaseUrl: ENV.EVAL_JUDGE_BASE_URL, judgeModel: ENV.EVAL_JUDGE_MODEL }
const CONFIG = loadFrictionConfig(ENV, EVAL)

function keyInput(actor: FrictionActor, sessions: Array<{ sessionId: string; revision?: number }> = [{ sessionId: 's1', revision: 2 }]) {
  return { actor, source: 'studio' as const, profile: null, sessions, config: CONFIG }
}

function recordFixture(analysisId: string, actorId: string): AnalysisRecord {
  return {
    analysisId,
    status: 'completed',
    createdAt: 1_700_000_000_000,
    finishedAt: 1_700_000_060_000,
    actorId,
    source: 'studio',
    profile: null,
    sessionCount: 2,
    turnCount: 7,
    stats: { duplicateEvents: 1, noiseRows: 2, crossSessionRows: 0 },
    interventionCounts: { correction: 2, supplementation: 1, progression: 0, none: 3, unclassified: 1 },
    layerCounts: { context: 1, tool_capability: 2, workflow: 1, project_memory: 0, evaluation_observability: 0, constraint_recovery: 0, unclassified: 3 },
    findings: { assessmentCount: 7, candidateCount: 1, promotedCount: 1, approvedCount: 1, reviewRejectedCount: 0, reviewUnknownCount: 0, draftCount: 0 },
    outputs: [{ kind: 'knowledge', action: 'fresh', created: true, pathOrProposalId: '/tmp/kb/candidate/auto/KB-CANDIDATE-FRICTION-001.md', reasons: ['全库无显著相似条目'] }],
    generator: CONFIG.generator,
    reviewer: CONFIG.reviewer,
    rejectedCount: 0,
    reviewStatus: 'approved',
  }
}

describe('analysisKey 租户隔离', () => {
  it('两个 actor 同输入 → 键不同（tenantId 参与 sha256）', () => {
    const a = analysisKey(keyInput(actorOf('tenant-a')))
    const b = analysisKey(keyInput(actorOf('tenant-b')))
    expect(a).not.toBe(b)
    expect(a).toMatch(/^[0-9a-f]{24}$/)
    expect(b).toMatch(/^[0-9a-f]{24}$/)
  })

  it('同 actor 同输入 → 键稳定；sessions 顺序不同 → 键相同（sort 归一）', () => {
    const first = analysisKey(keyInput(actorOf('u-1')))
    expect(analysisKey(keyInput(actorOf('u-1')))).toBe(first)
    const shuffled = analysisKey(keyInput(actorOf('u-1'), [
      { sessionId: 's2', revision: 1 },
      { sessionId: 's1', revision: 2 },
    ]))
    const ordered = analysisKey(keyInput(actorOf('u-1'), [
      { sessionId: 's1', revision: 2 },
      { sessionId: 's2', revision: 1 },
    ]))
    expect(shuffled).toBe(ordered)
  })

  it('generator 密钥不参与 analysisKey：同端点不同钥同键（终审②，identityOf 投影）', () => {
    const keyed = loadFrictionConfig({ ...ENV, GRAPH_JUDGE_API_KEY: 'sk-x' }, EVAL)
    expect(keyed.generator.apiKey).toBe('sk-x')
    expect(analysisKey({ ...keyInput(actorOf('u-1')), config: keyed }))
      .toBe(analysisKey(keyInput(actorOf('u-1'))))
  })
})

describe('存档读写', () => {
  it('saveAnalysis 落档 0600；getAnalysisRecord 读回一致', () => {
    const root = tempRoot()
    const id = analysisKey(keyInput(actorOf('u-store')))
    saveAnalysis(root, recordFixture(id, 'u-store'))
    expect(analysisFileMode(root, id)).toBe(0o600)
    const back = getAnalysisRecord(root, id)
    expect(back).not.toBeNull()
    expect(back?.analysisId).toBe(id)
    expect(back?.actorId).toBe('u-store')
    expect(back?.outputs).toHaveLength(1)
  })

  it('正文与租户会话 id 不落档：sessions 携带 secret id 时档内无该字符串', () => {
    const root = tempRoot()
    // 夹具含 secret-user-text 形态的会话 id（正文同理不入 AnalysisRecord 形状）
    const id = analysisKey(keyInput(actorOf('u-leak'), [{ sessionId: 'secret-user-text' }]))
    saveAnalysis(root, recordFixture(id, 'u-leak'))
    const raw = readFileSync(join(root, `${id}.json`), 'utf8')
    expect(raw).not.toContain('secret-user-text')
    expect(raw).not.toContain('"userText"')
    expect(raw).not.toContain('"content"')
    expect(raw).not.toContain('"rootCause"')
  })

  it('缺失/非法 analysisId/坏 JSON → null（不猜）', () => {
    const root = tempRoot()
    expect(getAnalysisRecord(root, 'nope')).toBeNull()
    expect(getAnalysisRecord(root, '../../etc/passwd')).toBeNull()
    const id = analysisKey(keyInput(actorOf('u-bad')))
    saveAnalysis(root, recordFixture(id, 'u-bad'))
    writeFileSync(join(root, `${id}.json`), '{broken')
    expect(getAnalysisRecord(root, id)).toBeNull()
  })

  it('listAnalyses 跳过租约档与坏档，按 createdAt 降序', () => {
    const root = tempRoot()
    const idA = analysisKey(keyInput(actorOf('u-a')))
    const idB = analysisKey(keyInput(actorOf('u-b')))
    const a = { ...recordFixture(idA, 'u-a'), createdAt: 100 }
    const b = { ...recordFixture(idB, 'u-b'), createdAt: 200 }
    saveAnalysis(root, a)
    saveAnalysis(root, b)
    acquireLease(root, analysisKey(keyInput(actorOf('u-c'))), 1)
    const { records, skipped } = listAnalyses(root)
    expect(records.map(r => r.analysisId)).toEqual([idB, idA])
    expect(skipped).toBe(0)
  })
})

describe('租约', () => {
  it('租约内在取 ok:false（带 expiresAt）；120000ms 锁定', () => {
    const root = tempRoot()
    const id = analysisKey(keyInput(actorOf('u-lease')))
    const first = acquireLease(root, id, 1000)
    expect(first.ok).toBe(true)
    expect(first.expiresAt).toBe(1000 + ANALYSIS_LEASE_MS)
    expect(ANALYSIS_LEASE_MS).toBe(120000)
    const second = acquireLease(root, id, 1000 + ANALYSIS_LEASE_MS - 1)
    expect(second.ok).toBe(false)
    expect(second.expiresAt).toBe(1000 + ANALYSIS_LEASE_MS)
  })

  it('过期可覆盖重跑；releaseLease 后可立即再取', () => {
    const root = tempRoot()
    const id = analysisKey(keyInput(actorOf('u-lease2')))
    acquireLease(root, id, 1000)
    const expired = acquireLease(root, id, 1000 + ANALYSIS_LEASE_MS)
    expect(expired.ok).toBe(true)
    releaseLease(root, id)
    expect(existsSync(join(root, `${id}.lease.json`))).toBe(false)
    expect(acquireLease(root, id, 5000).ok).toBe(true)
  })

  it('非法 analysisId 不写任何文件', () => {
    const root = tempRoot()
    expect(acquireLease(root, '../escape', 1).ok).toBe(false)
    expect(readdirSync(root)).toEqual([])
  })
})
