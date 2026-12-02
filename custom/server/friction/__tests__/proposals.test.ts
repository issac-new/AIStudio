// 追加式提案守门（Task 6）：只追加不重写、相同候选 id 幂等、运行时/正本目标非法即转人工、
// 新技能只出草案不建提案、评审未过与 knowledge 错路由不建提案、全链不触 apply（不写盘）。
// createProposal 全部走注入 stub，不写工作台 store；任何路径都不触真实仓库。
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'
import type { AssetCandidateDraft, ReviewOutcome } from '../types'

// apply 全模块 mock：断言提案链从未调用 applyProposalFile（生产代码也不得 import 调用）。
vi.mock('../../harness/workbench/apply', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../harness/workbench/apply')>()
  return { ...actual, applyProposalFile: vi.fn(() => ({ ok: false, error: 'mock：本链禁止应用' })) }
})
import { applyProposalFile } from '../../harness/workbench/apply'
import { appendOnce, buildAppendBlock, createFrictionProposal } from '../proposals'
import { renderCanonicalPatch } from '../canonical-patch'

// 门证据全部 ≥8 字（Task 4 晋升门口径），评审固定 approved。
function agentCandidate(overrides: Partial<AssetCandidateDraft> = {}): AssetCandidateDraft {
  return {
    id: 'c-agent-1',
    kind: 'system_prompt',
    statement: '发现重复报错时先查既有约束再改提示词',
    boundary: '仅适用于 worker-coder 档案的代码修复会话',
    gateEvidence: { E2: '换任务后仍可作为约束', E4: '仅看代码推不出来', E5: '机械索引去重', E6: '边界明确限定' },
    evidenceTurnIds: ['s1:1', 's1:3'],
    problemFingerprint: 'context:约束冲突未上报',
    target: { profile: 'worker-coder', path: null },
    ...overrides,
  }
}

function skillCandidate(overrides: Partial<AssetCandidateDraft> = {}): AssetCandidateDraft {
  return agentCandidate({
    id: 'c-skill-1',
    kind: 'skills',
    statement: '部署前先跑依赖检查脚本再提交',
    target: { profile: null, path: 'skills/deploy-check/SKILL.md' },
    ...overrides,
  })
}

function approvedReview(): ReviewOutcome {
  return { id: 'rev-1', status: 'approved', answers: [], reasons: [], model: 'judge-x', thresholds: { tauYes: 0.8, tauNo: 0.3 } }
}

// 注入 stub（任务口径：返回 {id:'hw-1'} 即可），不触真实工作台 store。
const createProposal = vi.fn(async () => ({ id: 'hw-1' }))

beforeEach(() => {
  createProposal.mockClear()
  vi.mocked(applyProposalFile).mockClear()
})

describe('buildAppendBlock / appendOnce', () => {
  it('append 块逐字含 marker 包裹与三行结构', () => {
    expect(buildAppendBlock(agentCandidate())).toBe([
      '<!-- aistudio-friction:c-agent-1:start -->',
      '## 会话摩擦改进（候选）',
      '适用条件：仅适用于 worker-coder 档案的代码修复会话',
      '改进规则：发现重复报错时先查既有约束再改提示词',
      '证据引用：s1:1, s1:3',
      '<!-- aistudio-friction:c-agent-1:end -->',
    ].join('\n'))
  })

  it('相同 candidate.id 的 append 块不重复追加（appendOnce 幂等）', () => {
    const c = agentCandidate()
    const block = buildAppendBlock(c)
    const once = appendOnce('# SOUL\nbase\n', block, c.id)
    expect(once).toContain('## 会话摩擦改进（候选）')
    expect(once.startsWith('# SOUL\nbase\n')).toBe(true)
    const twice = appendOnce(once, block, c.id)
    expect(twice).toBe(once)
    expect(twice.split('aistudio-friction:c-agent-1:start')).toHaveLength(2)
  })

  it('不同 id 的块照常追加（幂等只对同一 id 生效）', () => {
    const base = appendOnce('# SOUL\n', buildAppendBlock(agentCandidate()), 'c-agent-1')
    const merged = appendOnce(base, buildAppendBlock(agentCandidate({ id: 'c-agent-2' })), 'c-agent-2')
    expect(merged.split(':start -->')).toHaveLength(3)
  })
})

describe('createFrictionProposal 追加式提案', () => {
  // 简报骨架用例（按 Task 4/5 接口补 review 与 runtimePath）。
  it('Agent 与既有技能只追加同一块，canonical patch 是结构化 append', async () => {
    const result = await createFrictionProposal({
      candidate: agentCandidate(),
      review: approvedReview(),
      runtimeBase: '# SOUL\n既有约束\n',
      runtimePath: 'profiles/worker-coder/SOUL.md',
      canonicalPath: 'team/profiles/worker-coder/SOUL.md',
      createProposal,
    })
    expect(result.output).toBe('proposal')
    expect(result.proposalId).toBe('hw-1')
    expect(result.variantContent).toContain('既有约束')
    expect(result.variantContent!.indexOf('既有约束')).toBeLessThan(result.variantContent!.indexOf('aistudio-friction'))
    expect(result.patch).toMatchObject({
      version: 1, operation: 'append', canonicalPath: 'team/profiles/worker-coder/SOUL.md',
      marker: 'aistudio-friction:c-agent-1',
    })
    expect(applyProposalFile).not.toHaveBeenCalled()
  })

  it('提案参数按简报口径：标题截 60 字、evidenceRefs 带指纹与前 5 个证据轮、createdBy 摩擦链', async () => {
    await createFrictionProposal({
      candidate: agentCandidate(),
      review: approvedReview(),
      runtimeBase: '# SOUL\n既有约束\n',
      runtimePath: 'profiles/worker-coder/SOUL.md',
      canonicalPath: 'team/profiles/worker-coder/SOUL.md',
      createProposal,
    })
    expect(createProposal).toHaveBeenCalledTimes(1)
    expect(createProposal).toHaveBeenCalledWith(expect.objectContaining({
      title: '[摩擦] 发现重复报错时先查既有约束再改提示词',
      hypothesis: '仅适用于 worker-coder 档案的代码修复会话',
      surfaceKey: 'system_prompt',
      targetPath: 'profiles/worker-coder/SOUL.md',
      editClass: 'invariant',
      profile: 'worker-coder',
      createdBy: 'aistudio-friction',
      evidenceRefs: ['context:约束冲突未上报', 's1:1', 's1:3'],
    }))
    const arg = createProposal.mock.calls[0]![0]
    expect(arg.variants).toEqual([
      { label: '摩擦候选 c-agent-1', content: expect.stringContaining('## 会话摩擦改进（候选）') },
    ])
  })

  it('statement 超 60 字时标题截断', async () => {
    const long = '很长'.repeat(40)
    await createFrictionProposal({
      candidate: agentCandidate({ statement: long }),
      review: approvedReview(),
      runtimeBase: '# SOUL\n',
      runtimePath: 'profiles/worker-coder/SOUL.md',
      canonicalPath: 'team/profiles/worker-coder/SOUL.md',
      createProposal,
    })
    const arg = createProposal.mock.calls[0]![0]
    expect(arg.title).toBe(`[摩擦] ${long.slice(0, 60)}`)
  })

  it('skill 候选走 skills 面：不传 editClass（不在工作台词表）、全局技能 profile=null', async () => {
    const result = await createFrictionProposal({
      candidate: skillCandidate(),
      review: approvedReview(),
      runtimeBase: '# deploy-check\n已有步骤\n',
      runtimePath: null,
      canonicalPath: 'team/skills/devops/deploy-check/SKILL.md',
      createProposal,
    })
    expect(result.output).toBe('proposal')
    expect(createProposal).toHaveBeenCalledWith(expect.objectContaining({
      surfaceKey: 'skills',
      targetPath: 'skills/deploy-check/SKILL.md',
      profile: null,
    }))
    const arg = createProposal.mock.calls[0]![0]
    expect(arg.editClass).toBeUndefined()
    expect('editClass' in arg).toBe(false)
  })

  it('档案内技能路径反推 profile，binding 覆盖 runtime→canonical', async () => {
    const result = await createFrictionProposal({
      candidate: skillCandidate({ target: { profile: 'worker-coder', path: 'profiles/worker-coder/skills/deploy-check/SKILL.md' } }),
      review: approvedReview(),
      runtimeBase: '# deploy-check\n',
      runtimePath: null,
      canonicalPath: 'team/skills/devops/deploy-check/SKILL.md',
      createProposal,
    })
    expect(result.output).toBe('proposal')
    expect(createProposal).toHaveBeenCalledWith(expect.objectContaining({ profile: 'worker-coder' }))
    expect(result.bindings).toEqual([{
      runtimePath: 'profiles/worker-coder/skills/deploy-check/SKILL.md',
      canonicalPath: 'team/skills/devops/deploy-check/SKILL.md',
      patchRef: 'friction-patch:c-skill-1',
      baseDigest: null,
    }])
  })

  it('canonicalBase 提供时 baseDigest 为其 sha256 且 patch 与 binding 一致；缺席为 null', async () => {
    const base = '# 正本\n'
    const withBase = await createFrictionProposal({
      candidate: agentCandidate(),
      review: approvedReview(),
      runtimeBase: '# SOUL\n',
      runtimePath: 'profiles/worker-coder/SOUL.md',
      canonicalPath: 'team/profiles/worker-coder/SOUL.md',
      canonicalBase: base,
      createProposal,
    })
    const expected = createHash('sha256').update(base, 'utf8').digest('hex')
    expect(withBase.patch?.baseDigest).toBe(expected)
    expect(withBase.bindings[0]!.baseDigest).toBe(expected)
    const withoutBase = await createFrictionProposal({
      candidate: agentCandidate(),
      review: approvedReview(),
      runtimeBase: '# SOUL\n',
      runtimePath: 'profiles/worker-coder/SOUL.md',
      canonicalPath: 'team/profiles/worker-coder/SOUL.md',
      createProposal,
    })
    expect(withoutBase.patch?.baseDigest).toBeNull()
    expect(withoutBase.bindings[0]!.baseDigest).toBeNull()
  })
})

describe('目标解析失败转人工', () => {
  it.each([
    ['profiles/../SOUL.md', '.. 段逃逸'],
    ['profiles/worker-coder/AGENTS.md', '非 SOUL.md'],
    ['/etc/passwd', '绝对路径'],
    ['skills/x/SKILL.md', '面不符'],
    [null, '缺失'],
  ])('runtimePath 非法（%s：%s）→ manual_target_required 且不建提案', async (bad) => {
    const result = await createFrictionProposal({
      candidate: agentCandidate(),
      review: approvedReview(),
      runtimeBase: '# SOUL\n',
      runtimePath: bad,
      canonicalPath: 'team/profiles/worker-coder/SOUL.md',
      createProposal,
    })
    expect(result.output).toBe('manual_target_required')
    expect(result.proposalId).toBeNull()
    expect(result.variantContent).toBeNull()
    expect(result.patch).toBeNull()
    expect(result.bindings).toEqual([])
  })

  it('system_prompt 候选 target.profile 缺失 → manual_target_required', async () => {
    const result = await createFrictionProposal({
      candidate: agentCandidate({ target: { profile: null, path: null } }),
      review: approvedReview(),
      runtimeBase: '# SOUL\n',
      runtimePath: 'profiles/worker-coder/SOUL.md',
      canonicalPath: 'team/profiles/worker-coder/SOUL.md',
      createProposal,
    })
    expect(result.output).toBe('manual_target_required')
    expect(createProposal).not.toHaveBeenCalled()
  })

  it('runtimeBase=null（运行时目标不存在）→ manual_target_required，不凭空造全文', async () => {
    const result = await createFrictionProposal({
      candidate: agentCandidate(),
      review: approvedReview(),
      runtimeBase: null,
      runtimePath: 'profiles/worker-coder/SOUL.md',
      canonicalPath: 'team/profiles/worker-coder/SOUL.md',
      createProposal,
    })
    expect(result.output).toBe('manual_target_required')
    expect(result.reasons.join()).toContain('运行时目标不存在')
    expect(createProposal).not.toHaveBeenCalled()
    expect(applyProposalFile).not.toHaveBeenCalled()
  })
})

describe('正本路径定位', () => {
  it('正本合法（team/skills/<类别>/<技能>/SKILL.md）→ 产出 patch', async () => {
    const result = await createFrictionProposal({
      candidate: skillCandidate(),
      review: approvedReview(),
      runtimeBase: '# deploy-check\n',
      runtimePath: null,
      canonicalPath: 'team/skills/devops/x/SKILL.md',
      createProposal,
    })
    expect(result.patch).toMatchObject({
      version: 1, operation: 'append', canonicalPath: 'team/skills/devops/x/SKILL.md',
      marker: 'aistudio-friction:c-skill-1',
    })
    expect(result.patch!.block).toBe(buildAppendBlock(skillCandidate()))
  })

  it('调用方未定位（null）或越出词表 → manual_target_required「正本路径未定位」', async () => {
    for (const bad of [null, 'team/skills/deploy-check/SKILL.md', 'profiles/worker-coder/SOUL.md', 'team/profiles/../x/SOUL.md']) {
      const result = await createFrictionProposal({
        candidate: skillCandidate(),
        review: approvedReview(),
        runtimeBase: '# deploy-check\n',
        runtimePath: null,
        canonicalPath: bad,
        createProposal,
      })
      expect(result.output).toBe('manual_target_required')
      expect(result.reasons.join()).toContain('正本路径未定位')
      expect(result.patch).toBeNull()
      expect(result.bindings).toEqual([])
    }
    // 运行时侧有效：工作台 draft 已建（人可继续审），只是正本侧转人工。
    expect(createProposal).toHaveBeenCalledTimes(4)
  })
})

describe('新技能草案', () => {
  it('isNewSkill=true 且 path=null → new_skill_draft（含 frontmatter 与四段）且不调 createProposal', async () => {
    const result = await createFrictionProposal({
      candidate: skillCandidate({ id: 'c-new-1', target: { profile: null, path: null } }),
      review: approvedReview(),
      runtimeBase: null,
      runtimePath: null,
      canonicalPath: null,
      isNewSkill: true,
      createProposal,
    })
    expect(result.output).toBe('new_skill_draft')
    expect(result.proposalId).toBeNull()
    expect(result.variantContent).toBeNull()
    expect(result.patch).toBeNull()
    expect(result.bindings).toEqual([])
    expect(result.skillDraft).toContain('---\nname: friction-c-new-1\n')
    expect(result.skillDraft).toContain('description:')
    expect(result.skillDraft).toContain('## 触发场景')
    expect(result.skillDraft).toContain('## 步骤')
    expect(result.skillDraft).toContain('## 验证')
    expect(result.skillDraft).toContain('## 来源证据')
    expect(createProposal).not.toHaveBeenCalled()
    expect(applyProposalFile).not.toHaveBeenCalled()
  })

  it('path=null 但未声明 isNewSkill → manual_target_required', async () => {
    const result = await createFrictionProposal({
      candidate: skillCandidate({ target: { profile: null, path: null } }),
      review: approvedReview(),
      runtimeBase: null,
      runtimePath: null,
      canonicalPath: null,
      createProposal,
    })
    expect(result.output).toBe('manual_target_required')
    expect(createProposal).not.toHaveBeenCalled()
  })

  it('path 提供但形态不合法 → manual_target_required（新技能声明救不了非法形态）', async () => {
    const result = await createFrictionProposal({
      candidate: skillCandidate({ target: { profile: null, path: 'skills/../etc/SKILL.md' } }),
      review: approvedReview(),
      runtimeBase: '# x\n',
      runtimePath: null,
      canonicalPath: null,
      isNewSkill: true,
      createProposal,
    })
    expect(result.output).toBe('manual_target_required')
    expect(createProposal).not.toHaveBeenCalled()
  })
})

describe('前置拦截', () => {
  it('评审未通过 → manual_target_required，不建提案', async () => {
    for (const status of ['draft', 'review_rejected', 'review_unknown'] as const) {
      const result = await createFrictionProposal({
        candidate: agentCandidate(),
        review: { ...approvedReview(), status },
        runtimeBase: '# SOUL\n',
        runtimePath: 'profiles/worker-coder/SOUL.md',
        canonicalPath: 'team/profiles/worker-coder/SOUL.md',
        createProposal,
      })
      expect(result.output).toBe('manual_target_required')
      expect(result.reasons.join()).toContain('评审未通过')
    }
    expect(createProposal).not.toHaveBeenCalled()
  })

  it("kind='knowledge' 错路由 → manual_target_required，不建提案", async () => {
    const result = await createFrictionProposal({
      candidate: agentCandidate({ kind: 'knowledge', knowledgeSubtype: 'domain' }),
      review: approvedReview(),
      runtimeBase: '# SOUL\n',
      runtimePath: 'profiles/worker-coder/SOUL.md',
      canonicalPath: 'team/profiles/worker-coder/SOUL.md',
      createProposal,
    })
    expect(result.output).toBe('manual_target_required')
    expect(result.reasons.join()).toContain('错路由')
    expect(createProposal).not.toHaveBeenCalled()
    expect(applyProposalFile).not.toHaveBeenCalled()
  })
})

describe('renderCanonicalPatch', () => {
  it('输出 unified 风格文本且 block 原文保留', () => {
    const block = buildAppendBlock(agentCandidate())
    const text = renderCanonicalPatch({
      version: 1, operation: 'append', canonicalPath: 'team/profiles/worker-coder/SOUL.md',
      marker: 'aistudio-friction:c-agent-1', block, baseDigest: null,
    })
    expect(text).toContain('--- a/team/profiles/worker-coder/SOUL.md')
    expect(text).toContain('+++ b/team/profiles/worker-coder/SOUL.md')
    expect(text).toContain('@@')
    expect(text).toContain('marker=aistudio-friction:c-agent-1')
    expect(text).toContain(block)
    expect(text).toContain('baseDigest=null')
  })

  it('baseDigest 非空时渲染进提示行', () => {
    const text = renderCanonicalPatch({
      version: 1, operation: 'append', canonicalPath: 'team/skills/devops/x/SKILL.md',
      marker: 'aistudio-friction:c-skill-1', block: 'block-body', baseDigest: 'deadbeef',
    })
    expect(text).toContain('baseDigest=deadbeef')
    expect(text).toContain('block-body')
  })
})
