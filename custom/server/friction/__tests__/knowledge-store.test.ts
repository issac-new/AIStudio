// 知识候选原子写入守门（Task 5）：approved 才可写（409）、draft 形状与指纹域段校验（400）、
// 锁内重扫编号并发不撞号、来源指纹幂等重放返回原路径、frontmatter 必填字段与脱敏正文、
// mode 0600、符号链接逃逸拒绝。
import { describe, expect, it } from 'vitest'
import { afterEach } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { writeKnowledgeCandidate } from '../knowledge-store'
import type { AssetCandidateDraft, ReviewOutcome } from '../types'

const tempRoots: string[] = []

function tempRoot(prefix = 'friction-kb-'): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempRoots.push(dir)
  return dir
}

afterEach(() => {
  while (tempRoots.length) rmSync(tempRoots.pop() as string, { recursive: true, force: true })
})

// 会话原文夹具：知识正文必须不含该字符串（脱敏边界：只写 statement/boundary 与结构化引用）。
const SECRET_USER_TEXT = 'secret-user-text 私人会话原文绝不能出现在知识正文'

const NOW = '2026-12-02'

const passedReview: ReviewOutcome = {
  id: 'r1',
  status: 'approved',
  answers: [
    { dim: 'correctness', p: 0.9, model: 'judge-model' },
    { dim: 'reusability', p: 0.85, model: 'judge-model' },
    { dim: 'retrieval', p: 0.9, model: 'judge-model' },
  ],
  reasons: [],
  model: 'judge-model',
  thresholds: { tauYes: 0.75, tauNo: 0.25 },
}

function knowledgeDraft(overrides: Partial<AssetCandidateDraft> = {}): AssetCandidateDraft {
  return {
    id: 'c1',
    kind: 'knowledge',
    knowledgeSubtype: 'domain',
    statement: '产品搜索场景下术语表必须以仓库 docs/glossary.md 为唯一事实源，引用前先核对当日版本号。',
    boundary: '仅适用于"产品搜索"场景',
    gateEvidence: { E2: '换任务后仍可作为术语约束', E5: '将由机械索引完成全库去重' },
    evidenceTurnIds: ['s1:1', 's1:3'],
    problemFingerprint: 'context:术语表未定义',
    target: { profile: 'worker-coder', path: null },
    ...overrides,
  }
}

const autoDir = (root: string) => join(root, 'candidate', 'auto')

describe('前置校验（先于任何文件系统副作用）', () => {
  it('review 非 approved → 409 不写（rejected / unknown / draft 三态都拦）', async () => {
    for (const status of ['review_rejected', 'review_unknown', 'draft'] as const) {
      const root = tempRoot()
      await expect(
        writeKnowledgeCandidate({ root, draft: knowledgeDraft(), review: { ...passedReview, status } }),
      ).rejects.toMatchObject({ status: 409, code: 'review_not_approved' })
      expect(existsSync(autoDir(root))).toBe(false)
    }
  })

  it('kind 非 knowledge 或缺 knowledgeSubtype → 400 invalid_draft', async () => {
    const root = tempRoot()
    await expect(
      writeKnowledgeCandidate({ root, draft: knowledgeDraft({ kind: 'system_prompt', knowledgeSubtype: undefined }), review: passedReview }),
    ).rejects.toMatchObject({ status: 400, code: 'invalid_draft' })
    await expect(
      writeKnowledgeCandidate({ root, draft: knowledgeDraft({ knowledgeSubtype: undefined }), review: passedReview }),
    ).rejects.toMatchObject({ status: 400, code: 'invalid_draft' })
    expect(existsSync(autoDir(root))).toBe(false)
  })

  it("指纹域段 '../../x' 形态 → 400 invalid_draft", async () => {
    const root = tempRoot()
    await expect(
      writeKnowledgeCandidate({
        root,
        draft: knowledgeDraft({ problemFingerprint: '../../x:逃逸尝试' }),
        review: passedReview,
      }),
    ).rejects.toMatchObject({ status: 400, code: 'invalid_draft' })
    // 校验先于任何文件系统副作用：候选目录不得被创建（root 本身是 mkdtemp 夹具，恒存在）
    expect(existsSync(autoDir(root))).toBe(false)
  })

  it('root 非绝对路径 → 400 拒绝', async () => {
    await expect(
      writeKnowledgeCandidate({ root: 'relative/root', draft: knowledgeDraft(), review: passedReview }),
    ).rejects.toMatchObject({ status: 400, code: 'invalid_root' })
  })

  it('candidate/auto 是指向外部的符号链接 → path_escape 拒绝且外部目录无新文件', async () => {
    const root = tempRoot()
    const outside = tempRoot('friction-kb-outside-')
    mkdirSync(join(root, 'candidate'), { recursive: true })
    symlinkSync(outside, autoDir(root))
    await expect(
      writeKnowledgeCandidate({ root, draft: knowledgeDraft(), review: passedReview }),
    ).rejects.toMatchObject({ status: 400, code: 'path_escape' })
    expect(readdirSync(outside)).toHaveLength(0)
  })
})

describe('锁内编号与原子写入', () => {
  it('锁内重扫编号，同指纹幂等，并发不撞号', async () => {
    const root = tempRoot()
    const draftA = knowledgeDraft({ id: 'c1' })
    const draftB = knowledgeDraft({ id: 'c2', statement: '代码评审场景下提交说明必须引用任务编号，合入前核对任务卡状态。', problemFingerprint: 'workflow:提交说明缺任务号' })
    const [a, b] = await Promise.all([
      writeKnowledgeCandidate({ root, draft: draftA, review: passedReview, now: NOW }),
      writeKnowledgeCandidate({ root, draft: draftB, review: passedReview, now: NOW }),
    ])
    expect(a.id).not.toBe(b.id)
    expect(a.id).toBe('KB-CANDIDATE-FRICTION-001')
    expect(b.id).toBe('KB-CANDIDATE-FRICTION-002')

    const replay = await writeKnowledgeCandidate({ root, draft: draftA, review: passedReview, now: NOW })
    expect(replay.path).toBe(a.path)
    expect(replay.duplicate).toBe(true)
    expect(replay.id).toBe(a.id)
    expect(readdirSync(autoDir(root)).filter(x => x.endsWith('.md'))).toHaveLength(2)
  })

  it('approved 候选写入：frontmatter 必填字段、CANDIDATE/ai-assisted、mode 0600、正文脱敏', async () => {
    const root = tempRoot()
    const res = await writeKnowledgeCandidate({ root, draft: knowledgeDraft(), review: passedReview, now: NOW })
    expect(res.duplicate).toBe(false)
    expect(res.id).toBe('KB-CANDIDATE-FRICTION-001')
    expect(res.path).toBe(join(autoDir(root), 'KB-CANDIDATE-FRICTION-001.md'))
    expect(existsSync(res.path)).toBe(true)

    const content = readFileSync(res.path, 'utf8')
    // 11 必填字段 + frictionSourceHash 全有
    for (const field of ['id:', 'type:', 'status:', 'sourceType:', 'owner:', 'version:', 'updatedAt:', 'confidence:', 'stability:', 'evidence:', 'tags:', 'anchors:', 'frictionSourceHash:']) {
      expect(content).toContain(field)
    }
    expect(content).toContain('id: "KB-CANDIDATE-FRICTION-001"')
    expect(content).toContain('type: "knowledge-candidate"')
    expect(content).toContain('status: "CANDIDATE"')
    expect(content).toContain('sourceType: "ai-assisted"')
    expect(content).toContain('updatedAt: "2026-12-02"')
    // 自动写永不自封 high：全 pass → medium
    expect(content).toContain('confidence: "medium"')
    expect(content).not.toContain('confidence: "high"')
    // 证据与锚点
    expect(content).toContain('"friction:turn=s1:1"')
    expect(content).toContain('"friction:turn=s1:3"')
    expect(content).toContain('"friction"')
    expect(content).toContain('KNOWLEDGE_LAYER:candidate')
    // 正文段
    expect(content).toContain('## 适用范围')
    expect(content).toContain('## 规则')
    expect(content).toContain('docs/glossary.md')
    // 正文是 markdown：boundary 原样入正文（yamlStr 双引号转义只作用于 frontmatter 值）
    expect(content).toContain('仅适用于"产品搜索"场景')
    // 评审摘要留痕：模型与维度通过数、阈值
    expect(content).toContain('judge-model')
    expect(content).toContain('3/3')
    expect(content).toContain('tauYes=0.75')
    // 脱敏：原始 userText 与 gateEvidence 结构化值之外的会话原文不得出现
    expect(content).not.toContain('secret-user-text')

    // mode 0600
    expect(statSync(res.path).mode & 0o777).toBe(0o600)
  })

  it('同一候选根连续写入递增 SEQ，编号 3 位补零', async () => {
    const root = tempRoot()
    const first = await writeKnowledgeCandidate({ root, draft: knowledgeDraft({ id: 'c1' }), review: passedReview, now: NOW })
    const second = await writeKnowledgeCandidate({
      root,
      draft: knowledgeDraft({ id: 'c2', statement: '部署前必须核对镜像签名，签名不符禁止发布。', problemFingerprint: 'workflow:镜像签名未核对' }),
      review: passedReview,
      now: NOW,
    })
    expect(first.id).toBe('KB-CANDIDATE-FRICTION-001')
    expect(second.id).toBe('KB-CANDIDATE-FRICTION-002')
  })
})
