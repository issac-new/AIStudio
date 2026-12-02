// 端到端编排守门（Task 7）：合成纠正会话 → 知识候选 + 工作台提案 → 存档统计；重放幂等
// （analysisId 相同、generate 只调一次、文件零新增）；失败先落 failed 存档；他人存档不可读。
// 全部依赖注入 stub（不连真实模型/库）；变异探针锚点：
//   - analysisKey 删 tenantId → 跨租户隔离 FAIL（store 测试覆盖）；
//   - service 删 failed 落档 → 「失败可查」FAIL；
//   - review 无候选早退删除 → 「无候选零评审调用」FAIL。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  acquireLease,
  analysisKey,
  getAnalysisRecord,
  releaseLease,
} from '../analysis-store'
import { loadFrictionConfig } from '../config'
import { locateCanonical, reviewRejectedError, runAnalysis, getAnalysis, type RunAnalysisDeps } from '../service'
import type {
  AssetCandidateDraft,
  FrictionConfig,
  GenerationResult,
  ReviewOutcome,
  SourceMessage,
  TurnAssessment,
} from '../types'
import type { FrictionActor } from '../source'
import { loadEvalConfig } from '../../eval/types'

// ---------- 夹具 ----------

let hermesHomeDir: string
let storeRoot: string
let knowledgeRoot: string
let repoRoot: string

const ENV = {
  GRAPH_JUDGE_BASE_URL: 'http://127.0.0.1:9101',
  GRAPH_JUDGE_MODEL: 'gen-model',
  // 终审②：密钥接线守门用（透传断言 + 不入档断言）；analysisKey 不含密钥，幂等键不受影响
  GRAPH_JUDGE_API_KEY: 'sk-gen-secret',
  GRAPH_JUDGE_PROTOCOL: '',
} as NodeJS.ProcessEnv
const EVAL = { ...loadEvalConfig(), judgeBaseUrl: 'http://127.0.0.1:9102', judgeModel: 'judge-model' }
const CONFIG: FrictionConfig = loadFrictionConfig(ENV, EVAL)

const SECRET = 'secret-user-text'

const actor: FrictionActor = { id: 'u-owner', username: 'alice', role: 'user', profiles: ['worker-coder'], status: 'active' }
const otherActor: FrictionActor = { id: 'u-other', username: 'bob', role: 'user', profiles: ['bob'], status: 'active' }
const adminActor: FrictionActor = { id: 'u-admin', username: 'root', role: 'super_admin', profiles: [], status: 'active' }

// 合成纠正会话：1 轮（s1:1）+ 1 重复事件 + 1 噪音行；userText 携带 SECRET 标记（不得入档）
function correctionMessages(): SourceMessage[] {
  return [
    { id: 1, eventId: 's1:1', sessionId: 's1', role: 'user', content: `部署失败了，报错原文 ${SECRET}，怎么办`, timestamp: 1000, toolCalls: [], taskId: null },
    { id: 2, eventId: 's1:2', sessionId: 's1', role: 'assistant', content: '我先检查依赖再重试', timestamp: 1001, toolCalls: [{ name: 'shell', ok: true }], taskId: null },
    { id: 3, eventId: 'tc-1', sessionId: 's1', role: 'tool', content: 'deps ok', timestamp: 1002, toolCallId: 'tc-1', toolName: 'shell', toolCalls: [], taskId: null },
    { id: 4, eventId: 'tc-1', sessionId: 's1', role: 'tool', content: 'deps ok', timestamp: 1003, toolCallId: 'tc-1', toolName: 'shell', toolCalls: [], taskId: null },
    { id: 5, eventId: 's1:5', sessionId: 's1', role: 'user', content: '[{"type":"tool_result"', timestamp: 1004, toolCallId: 'tc-2', toolCalls: [], taskId: null },
  ]
}

const TURN_ID = 's1:1'

function assessmentFixture(intervention: TurnAssessment['intervention'] = 'correction', layer: TurnAssessment['layer'] = 'tool_capability'): TurnAssessment {
  return {
    turnId: TURN_ID,
    intervention,
    layer,
    rootCause: `模型引用了会话原文 ${SECRET}（该字段绝不入档）`,
    confidence: 'high',
    evidenceMessageIds: [1, 2],
  }
}

function knowledgeCandidate(overrides: Partial<AssetCandidateDraft> = {}): AssetCandidateDraft {
  return {
    id: 'c-kb-1',
    kind: 'knowledge',
    knowledgeSubtype: 'domain',
    statement: '部署前先运行依赖检查脚本确认环境完整',
    boundary: '适用于部署类会话的前置检查',
    gateEvidence: { E2: '换任务后仍可复用的检查约束', E4: '仅看代码推不出该流程顺序', E5: '机械索引去重可定位', E6: '边界限定部署类会话' },
    evidenceTurnIds: [TURN_ID],
    problemFingerprint: 'tool_capability:部署依赖检查',
    target: { profile: null, path: null },
    ...overrides,
  }
}

function systemPromptCandidate(): AssetCandidateDraft {
  return {
    id: 'c-sp-1',
    kind: 'system_prompt',
    statement: '部署失败时先报告依赖检查结果再执行重试',
    boundary: '仅适用于 worker-coder 档案的部署会话',
    gateEvidence: { E2: '同类部署会话均可复用该顺序', E4: '该顺序无法从代码推导', E5: '提案去重可机械定位', E6: '边界限定单档案部署' },
    evidenceTurnIds: [TURN_ID],
    problemFingerprint: 'workflow:部署失败重试顺序',
    target: { profile: 'worker-coder', path: null },
  }
}

function generationFixture(candidates: AssetCandidateDraft[], assessment: TurnAssessment = assessmentFixture()): GenerationResult {
  return { assessments: [assessment], candidates, rejected: [], model: CONFIG.generator, raw: undefined }
}

function approvedOutcome(id: string): ReviewOutcome {
  return { id, status: 'approved', answers: [], reasons: [], model: 'judge-model', thresholds: { tauYes: 0.75, tauNo: 0.25 } }
}

const NOW = 1_733_100_000_000

const validInput = {
  actor,
  source: 'studio' as const,
  profile: null,
  sessions: [{ sessionId: 's1', revision: 3 }],
  confirmModelUse: true,
  nowMs: NOW,
}

// 与 runAnalysis 同一公式算幂等键（同 deps.env/evalConfig）
function keyOf(inputActor: FrictionActor = actor, sessions = validInput.sessions): string {
  return analysisKey({ actor: inputActor, source: 'studio', profile: null, sessions, config: CONFIG })
}

interface StubFns {
  readMessages: ReturnType<typeof vi.fn>
  generate: ReturnType<typeof vi.fn>
  review: ReturnType<typeof vi.fn>
  createProposal: ReturnType<typeof vi.fn>
}

function makeFns(overrides: Partial<StubFns> = {}): StubFns {
  const readMessages = vi.fn(async () => [{ sessionId: 's1', messages: correctionMessages() }])
  const generate = vi.fn(async () => generationFixture([knowledgeCandidate(), systemPromptCandidate()]))
  const review = vi.fn(async (drafts: AssetCandidateDraft[]) => drafts.map(d => approvedOutcome(d.id)))
  // 服务层注入的是 createFrictionProposal（Task 6 返回面）：stub 按 FrictionProposalResult 形状返回
  const createProposal = vi.fn(async (input: {
    candidate: AssetCandidateDraft
    runtimePath: string | null
    canonicalPath: string | null
  }) => ({
    proposalId: 'hw-1',
    output: 'proposal' as const,
    variantContent: 'variant-content',
    patch: input.canonicalPath
      ? {
          version: 1 as const,
          operation: 'append' as const,
          canonicalPath: input.canonicalPath,
          marker: `aistudio-friction:${input.candidate.id}`,
          block: 'append-block',
          baseDigest: null,
        }
      : null,
    bindings: input.canonicalPath && input.runtimePath
      ? [{
          runtimePath: input.runtimePath,
          canonicalPath: input.canonicalPath,
          patchRef: `friction-patch:${input.candidate.id}`,
          baseDigest: null,
        }]
      : [],
    reasons: [],
  }))
  return { readMessages, generate, review, createProposal, ...overrides }
}

function depsOf(fns: StubFns): RunAnalysisDeps {
  return {
    readMessages: fns.readMessages,
    generate: fns.generate,
    review: fns.review,
    createProposal: fns.createProposal,
    env: ENV,
    evalConfig: EVAL,
    storeRoot,
    knowledgeRoot,
    repoRoot,
  }
}

// ---------- 环境准备 ----------

const SAVED_HERMES_HOME = process.env.HERMES_HOME

beforeEach(() => {
  hermesHomeDir = mkdtempSync(join(tmpdir(), 'friction-svc-home-'))
  storeRoot = mkdtempSync(join(tmpdir(), 'friction-svc-store-'))
  knowledgeRoot = mkdtempSync(join(tmpdir(), 'friction-svc-kb-'))
  repoRoot = mkdtempSync(join(tmpdir(), 'friction-svc-repo-'))
  // 运行时目标（system_prompt 面）：profiles/worker-coder/SOUL.md 存在
  mkdirSync(join(hermesHomeDir, 'profiles', 'worker-coder'), { recursive: true })
  writeFileSync(join(hermesHomeDir, 'profiles', 'worker-coder', 'SOUL.md'), '# SOUL\n既有约束\n')
  // team/ 正本（嵌套两层形态；team/profiles 必须存在——locateCanonical 仓根判定锚）
  mkdirSync(join(repoRoot, 'team', 'profiles', 'worker-coder'), { recursive: true })
  writeFileSync(join(repoRoot, 'team', 'profiles', 'worker-coder', 'SOUL.md'), '# SOUL canonical\n')
  process.env.HERMES_HOME = hermesHomeDir
})

afterEach(() => {
  if (SAVED_HERMES_HOME === undefined) delete process.env.HERMES_HOME
  else process.env.HERMES_HOME = SAVED_HERMES_HOME
  for (const dir of [hermesHomeDir, storeRoot, knowledgeRoot, repoRoot]) {
    rmSync(dir, { recursive: true, force: true })
  }
  vi.restoreAllMocks()
})

describe('端到端成功与重放幂等', () => {
  it('合成纠正会话到知识候选+提案，重放零新增', async () => {
    const fns = makeFns()
    const deps = depsOf(fns)
    const first = await runAnalysis(validInput, deps)
    expect(first.status).toBe('completed')
    expect(first.outputs).toEqual([
      expect.objectContaining({ kind: 'knowledge', action: 'fresh', created: true }),
      expect.objectContaining({ kind: 'system_prompt', action: 'proposal', created: true, pathOrProposalId: 'hw-1' }),
    ])
    // 知识文件真写入 + 编号 001
    const autoDir = join(knowledgeRoot, 'candidate', 'auto')
    expect(readdirSync(autoDir)).toEqual(['KB-CANDIDATE-FRICTION-001.md'])
    // Task 6 contract ①：bindings 与 patch 随存档持久化
    const proposalEntry = first.outputs[1]
    expect(proposalEntry.bindings).toEqual([expect.objectContaining({
      runtimePath: 'profiles/worker-coder/SOUL.md',
      canonicalPath: 'team/profiles/worker-coder/SOUL.md',
      patchRef: 'friction-patch:c-sp-1',
    })])
    expect(proposalEntry.patch).toEqual([expect.objectContaining({
      version: 1,
      operation: 'append',
      canonicalPath: 'team/profiles/worker-coder/SOUL.md',
      marker: 'aistudio-friction:c-sp-1',
    })])
    // 统计两轴独立：intervention=correction 1；layer=tool_capability 1；重复 1 噪音 1
    expect(first.turnCount).toBe(1)
    expect(first.stats).toEqual({ duplicateEvents: 1, noiseRows: 1, crossSessionRows: 0 })
    expect(first.interventionCounts).toEqual({ correction: 1, supplementation: 0, progression: 0, none: 0, unclassified: 0 })
    expect(first.layerCounts).toEqual({
      context: 0, tool_capability: 1, workflow: 0, project_memory: 0, evaluation_observability: 0, constraint_recovery: 0, unclassified: 0,
    })
    expect(first.findings).toEqual(expect.objectContaining({ assessmentCount: 1, candidateCount: 2, promotedCount: 2, approvedCount: 2 }))
    expect(first.reviewStatus).toBe('approved')
    expect(first.generator).toEqual({ baseUrl: 'http://127.0.0.1:9101', model: 'gen-model' })
    expect(first.reviewer).toEqual({ baseUrl: 'http://127.0.0.1:9102', model: 'judge-model' })

    // 重放：同 analysisId、终态缓存直接回放（generate 不再调用、文件零新增）
    const before = readdirSync(autoDir)
    const replay = await runAnalysis(validInput, deps)
    expect(replay.analysisId).toBe(first.analysisId)
    expect(readdirSync(autoDir)).toEqual(before)
    expect(fns.generate).toHaveBeenCalledTimes(1)
    expect(fns.createProposal).toHaveBeenCalledTimes(1)

    // 正文不落档：rootCause/userText/SECRET 都不出现在存档文件
    const raw = readFileSync(join(storeRoot, `${first.analysisId}.json`), 'utf8')
    expect(raw).not.toContain(SECRET)
    expect(raw).not.toContain('rootCause')
    expect(raw).not.toContain('部署失败了')
  })

  it('progression 单指纹候选被拒（真 promotion 逻辑 + 假 assessments）', async () => {
    const fns = makeFns({
      generate: vi.fn(async () => generationFixture(
        [knowledgeCandidate({
          id: 'c-prog-1',
          problemFingerprint: 'workflow:唯一指纹只出现一次',
          statement: '推进类断言需要重复出现',
          boundary: '推进类边界',
          gateEvidence: { E2: '重复出现才可信的证据链', E4: '单次出现推不出规律', E5: '指纹可机械比对', E6: '边界限定推进类' },
        })],
        assessmentFixture('progression', 'workflow'),
      )),
    })
    const record = await runAnalysis(validInput, depsOf(fns))
    expect(record.status).toBe('completed')
    expect(record.outputs).toEqual([])
    expect(record.rejectedCount).toBe(1)
    expect(record.findings.promotedCount).toBe(0)
    expect(record.reviewStatus).toBe('draft')
    // 无通过候选 → 零评审调用
    expect(fns.review).not.toHaveBeenCalled()
    expect(existsSync(join(knowledgeRoot, 'candidate', 'auto'))).toBe(false)
  })

  it('同批 pool 正确传递（含未过门候选全集）', async () => {
    const evaluate = vi.fn(async () => ({ ok: true, results: [], reasons: [] }))
    const fns = makeFns()
    const deps = { ...depsOf(fns), evaluate: evaluate as unknown as RunAnalysisDeps['evaluate'] }
    await runAnalysis(validInput, deps)
    expect(evaluate).toHaveBeenCalledTimes(2)
    for (const call of evaluate.mock.calls) {
      expect(call[2].map((c: AssetCandidateDraft) => c.id)).toEqual(['c-kb-1', 'c-sp-1'])
    }
  })
})

describe('失败落档与越权', () => {
  it('同键租约内 409；失败存档可查；他人 analysisId 403、super_admin 放行', async () => {
    const id = keyOf()
    // 模拟并发：预取租约
    acquireLease(storeRoot, id, NOW)
    const fns = makeFns()
    await expect(runAnalysis(validInput, depsOf(fns))).rejects.toMatchObject({ status: 409, code: 'analysis_in_progress', analysisId: id })
    expect(fns.generate).not.toHaveBeenCalled()
    releaseLease(storeRoot, id)

    // 失败可查：generate 抛 → failed 存档 + 502 generation_failed 带 analysisId
    const failing = makeFns({ generate: vi.fn(async () => { throw new Error('模型通道炸了') }) })
    await expect(runAnalysis(validInput, depsOf(failing))).rejects.toMatchObject({ status: 502, code: 'generation_failed', analysisId: id })
    const archived = getAnalysisRecord(storeRoot, id)
    expect(archived?.status).toBe('failed')
    expect(archived?.finishedAt).toBeDefined()

    // 他人 analysisId 不可读（读回复查归属）；super_admin 放行；未知 id 404
    await expect(getAnalysis(otherActor, id, { storeRoot })).rejects.toMatchObject({ status: 403, code: 'analysis_forbidden' })
    await expect(getAnalysis(adminActor, id, { storeRoot })).resolves.toMatchObject({ status: 'failed' })
    await expect(getAnalysis(adminActor, 'ffffffffffffffffffffffff', { storeRoot })).rejects.toMatchObject({ status: 404 })
  })

  it('profile 源缺库：source_unavailable 503 透传 + failed 存档（Task 2 concern ①）', async () => {
    // super_admin 过 profile 授权（授权不是本用例对象）；HERMES_HOME 无 profiles/alpha/state.db
    // → 走真 readSelectedMessages 抛 {status:503, code:'source_unavailable'}
    const profileInput = { ...validInput, actor: adminActor, source: 'profile' as const, profile: 'alpha', sessions: [{ sessionId: 'ps1' }] }
    const deps: RunAnalysisDeps = {
      env: ENV,
      evalConfig: EVAL,
      storeRoot,
      knowledgeRoot,
      repoRoot,
      generate: vi.fn(async () => generationFixture([])),
    }
    await expect(runAnalysis(profileInput, deps)).rejects.toMatchObject({ status: 503, code: 'source_unavailable' })
    const id = analysisKey({ actor: adminActor, source: 'profile', profile: 'alpha', sessions: profileInput.sessions, config: CONFIG })
    expect(getAnalysisRecord(storeRoot, id)?.status).toBe('failed')
  })

  it('review_rejected：outputs 记 rejected、零写入零提案', async () => {
    const fns = makeFns({
      review: vi.fn(async (drafts: AssetCandidateDraft[]) => drafts.map(d => ({
        ...approvedOutcome(d.id),
        status: 'review_rejected' as const,
        reasons: ['「correctness」评审未通过（p=0.1 ≤ tauNo=0.25）'],
      }))),
    })
    const deps = depsOf(fns)
    const record = await runAnalysis(validInput, deps)
    expect(record.status).toBe('review_rejected')
    expect(record.outputs).toEqual([
      expect.objectContaining({ kind: 'knowledge', action: 'review_rejected', created: false }),
      expect.objectContaining({ kind: 'system_prompt', action: 'review_rejected', created: false }),
    ])
    expect(record.reviewStatus).toBe('review_rejected')
    // 422 错误对象（controller 组文案单一事实源）：零写入形态计数 (0, 2)
    expect(reviewRejectedError(record).extra).toEqual({ writtenCount: 0, rejectedCount: 2 })
    expect(existsSync(join(knowledgeRoot, 'candidate'))).toBe(false)
    expect(fns.createProposal).not.toHaveBeenCalled()
    // 终态缓存：再跑同输入直接回放，评审不再调用
    const reviewCalls = fns.review.mock.calls.length
    const replay = await runAnalysis(validInput, deps)
    expect(replay.status).toBe('review_rejected')
    expect(fns.review.mock.calls.length).toBe(reviewCalls)
  })

  it('混合评审：approved 已写入 + rejected 拒绝 → outputs 两类条目如实、错误对象带正确计数（终审①）', async () => {
    const fns = makeFns({
      review: vi.fn(async (drafts: AssetCandidateDraft[]) => drafts.map(d => d.kind === 'knowledge'
        ? approvedOutcome(d.id)
        : {
            ...approvedOutcome(d.id),
            status: 'review_rejected' as const,
            reasons: ['「correctness」评审未通过（p=0.1 ≤ tauNo=0.25）'],
          })),
    })
    const deps = depsOf(fns)
    const record = await runAnalysis(validInput, deps)
    // 混合场景 outputs 同时含 created:true 与 review_rejected 两类条目（终审指出该场景零测试）
    expect(record.status).toBe('review_rejected')
    expect(record.outputs).toEqual([
      expect.objectContaining({ kind: 'knowledge', action: 'fresh', created: true }),
      expect.objectContaining({ kind: 'system_prompt', action: 'review_rejected', created: false }),
    ])
    // approved 候选已真写入：混合场景不得谎称零写入
    expect(readdirSync(join(knowledgeRoot, 'candidate', 'auto'))).toEqual(['KB-CANDIDATE-FRICTION-001.md'])
    // 422 错误对象带正确计数：n=1 已写入、m=1 评审拒绝
    const err = reviewRejectedError(record)
    expect(err).toMatchObject({
      status: 422,
      code: 'review_rejected',
      analysisId: record.analysisId,
      extra: { writtenCount: 1, rejectedCount: 1 },
    })
    // 重试幂等：终态回放同 record（outputs 可查已写入内容，不会重复写入）
    const replay = await runAnalysis(validInput, deps)
    expect(replay.analysisId).toBe(record.analysisId)
    expect(replay.outputs).toEqual(record.outputs)
    expect(fns.generate).toHaveBeenCalledTimes(1)
  })

  it('无候选：评审端零调用、completed、outputs 空', async () => {
    const fns = makeFns({ generate: vi.fn(async () => generationFixture([])) })
    const record = await runAnalysis(validInput, depsOf(fns))
    expect(record.status).toBe('completed')
    expect(record.outputs).toEqual([])
    expect(fns.review).not.toHaveBeenCalled()
    expect(fns.createProposal).not.toHaveBeenCalled()
  })
})

describe('生成端密钥接线（终审②）', () => {
  it('env 有值 → deps.apiKey 透传 generate；无值 → undefined；密钥不入存档、不参与幂等键', async () => {
    const fns = makeFns()
    const record = await runAnalysis(validInput, depsOf(fns))
    expect(fns.generate).toHaveBeenCalledTimes(1)
    expect(fns.generate.mock.calls[0][2]).toEqual({ apiKey: 'sk-gen-secret' })
    // 密钥不得出现在任何存档（generator 字段只留 {baseUrl, model}）
    const raw = readFileSync(join(storeRoot, `${record.analysisId}.json`), 'utf8')
    expect(raw).not.toContain('sk-gen-secret')

    // 无 key env（同端点同模型）：deps.apiKey undefined
    const fnsNoKey = makeFns()
    const envNoKey = { ...ENV } as NodeJS.ProcessEnv
    delete envNoKey.GRAPH_JUDGE_API_KEY
    const otherInput = { ...validInput, sessions: [{ sessionId: 's2' }] }
    await runAnalysis(otherInput, { ...depsOf(fnsNoKey), env: envNoKey })
    expect(fnsNoKey.generate.mock.calls[0][2]).toEqual({ apiKey: undefined })
    // 密钥缺失不改变幂等键（同端点同模型同会话 → 同 analysisId）
    expect(analysisKey({ actor, source: 'studio', profile: null, sessions: otherInput.sessions, config: CONFIG }))
      .toBe(analysisKey({
        actor,
        source: 'studio',
        profile: null,
        sessions: otherInput.sessions,
        config: loadFrictionConfig(envNoKey, EVAL),
      }))
  })
})

describe('入参门', () => {
  it('confirmModelUse 缺失 → 400 model_use_not_confirmed（不落档不取租约）', async () => {
    const fns = makeFns()
    await expect(runAnalysis({ ...validInput, confirmModelUse: undefined }, depsOf(fns)))
      .rejects.toMatchObject({ status: 400, code: 'model_use_not_confirmed' })
    await expect(runAnalysis({ ...validInput, confirmModelUse: false }, depsOf(fns)))
      .rejects.toMatchObject({ status: 400, code: 'model_use_not_confirmed' })
    expect(readdirSync(storeRoot)).toEqual([])
    expect(fns.generate).not.toHaveBeenCalled()
  })

  it('超 3 会话 → 400 too_many_sessions', async () => {
    const fns = makeFns()
    const input = { ...validInput, sessions: [{ sessionId: 'a' }, { sessionId: 'b' }, { sessionId: 'c' }, { sessionId: 'd' }] }
    await expect(runAnalysis(input, depsOf(fns))).rejects.toMatchObject({ status: 400, code: 'too_many_sessions' })
    expect(fns.readMessages).not.toHaveBeenCalled()
  })

  it('超 60 轮 → 400 too_many_turns + failed 存档带 analysisId', async () => {
    // 61 轮 = 61 条真实 user + 61 条 assistant（122 行）
    const messages: SourceMessage[] = []
    for (let i = 1; i <= 61; i += 1) {
      messages.push({ id: i * 2 - 1, eventId: `s1:${i * 2 - 1}`, sessionId: 's1', role: 'user', content: `第 ${i} 轮问题`, timestamp: i * 10, toolCalls: [], taskId: null })
      messages.push({ id: i * 2, eventId: `s1:${i * 2}`, sessionId: 's1', role: 'assistant', content: `第 ${i} 轮回答`, timestamp: i * 10 + 1, toolCalls: [], taskId: null })
    }
    const sessions = [{ sessionId: 's1' }]
    const expectedId = keyOf(actor, sessions)
    const fns = makeFns({ readMessages: vi.fn(async () => [{ sessionId: 's1', messages }]) })
    const input = { ...validInput, sessions }
    await expect(runAnalysis(input, depsOf(fns))).rejects.toMatchObject({ status: 400, code: 'too_many_turns', analysisId: expectedId })
    expect(fns.generate).not.toHaveBeenCalled()
    expect(getAnalysisRecord(storeRoot, expectedId)?.status).toBe('failed')
  })
})

describe('locateCanonical 混合层级定位', () => {
  it('嵌套两层唯一命中 → team/skills/<类别>/<技能>/SKILL.md', () => {
    mkdirSync(join(repoRoot, 'team', 'skills', 'apple', 'apple-notes'), { recursive: true })
    writeFileSync(join(repoRoot, 'team', 'skills', 'apple', 'apple-notes', 'SKILL.md'), 'x')
    const hit = locateCanonical('skills', 'skills/apple-notes/SKILL.md', null, repoRoot)
    expect(hit).toEqual({ path: 'team/skills/apple/apple-notes/SKILL.md' })
  })

  it('平铺命中 → 如实标 flat（交 manual_target_required，不改词表）', () => {
    mkdirSync(join(repoRoot, 'team', 'skills', 'apikey-image-gen'), { recursive: true })
    writeFileSync(join(repoRoot, 'team', 'skills', 'apikey-image-gen', 'SKILL.md'), 'x')
    const hit = locateCanonical('skills', 'skills/apikey-image-gen/SKILL.md', null, repoRoot)
    expect(hit).toEqual({ path: 'team/skills/apikey-image-gen/SKILL.md', flat: true })
  })

  it('嵌套多命中或零命中 → null', () => {
    for (const category of ['apple', 'media']) {
      mkdirSync(join(repoRoot, 'team', 'skills', category, 'dup-skill'), { recursive: true })
      writeFileSync(join(repoRoot, 'team', 'skills', category, 'dup-skill', 'SKILL.md'), 'x')
    }
    expect(locateCanonical('skills', 'skills/dup-skill/SKILL.md', null, repoRoot).path).toBeNull()
    expect(locateCanonical('skills', 'skills/no-missing/SKILL.md', null, repoRoot).path).toBeNull()
  })

  it('system_prompt 命中 team/profiles/<档案>/SOUL.md；仓根误配（无 team/profiles）→ null 不猜', () => {
    expect(locateCanonical('system_prompt', null, 'worker-coder', repoRoot))
      .toEqual({ path: 'team/profiles/worker-coder/SOUL.md' })
    expect(locateCanonical('system_prompt', null, '不存在的档案', repoRoot).path).toBeNull()
    const bare = mkdtempSync(join(tmpdir(), 'friction-bare-repo-'))
    try {
      expect(locateCanonical('system_prompt', null, 'worker-coder', bare).path).toBeNull()
    } finally {
      rmSync(bare, { recursive: true, force: true })
    }
  })
})
