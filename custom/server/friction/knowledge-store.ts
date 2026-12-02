// custom/server/friction/knowledge-store.ts
// Task 5：合格知识候选的锁内编号与原子写入（~/.hermes/knowledge/candidate/auto/）。
// 语义（task-5-brief + 设计规格 E5/M09 锁定）：
//   1. 仅 review.status==='approved' 可写（否则 409 review_not_approved）；
//   2. draft 形状与指纹域段白名单校验（否则 400 invalid_draft / invalid_root / path_escape）；
//   3. proper-lockfile 跨进程锁内重扫全库取最大 SEQ（删掉锁内索引并发必撞号）；
//   4. 来源指纹 sha256 幂等：重放命中 frictionSourceHash 返回原路径 duplicate:true（不新文件）；
//   5. atomicWriteText tmp+rename 原子落盘（mode 0600 + fsync）；正文只含脱敏 statement/boundary
//      与结构化引用，绝不含原始 userText。
/// <reference path="./proper-lockfile.d.ts" />
import { createHash } from 'node:crypto'
import { mkdirSync, realpathSync } from 'node:fs'
import { basename, isAbsolute, join } from 'node:path'
import lockfile from 'proper-lockfile'
import { atomicWriteText } from '../lib/fs-store'
import { indexKnowledge } from './dedup'
import type { AssetCandidateDraft, KnowledgeWriteResult, ReviewOutcome } from './types'

export interface WriteKnowledgeCandidateInput {
  /** 知识库根（绝对路径，如 ~/.hermes/knowledge） */
  root: string
  draft: AssetCandidateDraft
  review: ReviewOutcome
  /** 落盘日期（YYYY-MM-DD）；缺省取当天 UTC 日期 */
  now?: string
  /** 写入时刻毫秒（预留诊断位，不参与来源指纹——指纹必须跨重放稳定） */
  nowMs?: number
}

/** 带状态码的错误：上层路由按 status 映射 HTTP 响应。 */
function fail(status: number, code: string, message: string): Error & { status: number; code: string } {
  return Object.assign(new Error(message), { status, code })
}

// 指纹域段白名单：只允许安全文件名字符，杜绝 '../../x' 形态进入任何派生路径。
const DOMAIN_SEGMENT_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,31}$/

// 来源指纹：对固定键序的 JSON 求 sha256，写进 frontmatter frictionSourceHash；
// 相同 (id, statement, fingerprint, evidence) 重放命中即返回原路径（幂等）。
function sourceFingerprintHash(draft: AssetCandidateDraft): string {
  return createHash('sha256')
    .update(JSON.stringify({
      id: draft.id,
      statement: draft.statement,
      fingerprint: draft.problemFingerprint,
      evidence: draft.evidenceTurnIds,
    }))
    .digest('hex')
}

// YAML 字符串值一律双引号包裹，内部反斜杠与双引号转义，并转义换行（I-1：原始 \n/\r
// 会在 frontmatter 注入伪造的 `---` 行提前闭合字段面，必须压成字面量 \n/\r）。
function yamlStr(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r/g, '\\r').replace(/\n/g, '\\n')}"`
}

// 检索关键词停用词：拉丁虚词与高频中文功能字（小集合，命中即弃）。
const KEYWORD_STOPWORDS = new Set([
  'the', 'a', 'an', 'of', 'to', 'and', 'or', 'is', 'are', 'in', 'on', 'for', 'with', 'must', 'when',
  '必须', '应该', '禁止', '使用', '可以', '当', '在', '的', '了', '并', '或', '是', '再', '后',
])

/** 检索关键词：statement/boundary 中的拉丁词与 CJK 二元组，去停用词，最多 limit 个。 */
function extractKeywords(statement: string, boundary: string, limit = 10): string[] {
  const text = `${statement} ${boundary}`
  const out: string[] = []
  const seen = new Set<string>()
  for (const word of text.toLowerCase().match(/[a-z][a-z0-9_-]{1,}/g) ?? []) {
    if (KEYWORD_STOPWORDS.has(word) || seen.has(word)) continue
    seen.add(word)
    out.push(word)
  }
  const han = text.replace(/[^\p{Script=Han}]/gu, '')
  for (let i = 0; i + 1 < han.length; i += 1) {
    const gram = han.slice(i, i + 2)
    if (seen.has(gram)) continue
    seen.add(gram)
    out.push(gram)
  }
  return out.slice(0, limit)
}

/** frontmatter 11 必填字段 + frictionSourceHash + 正文（标题截 60 字；不含原始 userText）。 */
function renderCandidate(args: {
  id: string
  draft: AssetCandidateDraft
  review: ReviewOutcome
  now: string
  sourceHash: string
}): string {
  const { id, draft, review, now, sourceHash } = args
  const tauYes = review.thresholds.tauYes
  const tauNo = review.thresholds.tauNo
  const passed = review.answers.filter(a => a.p !== null && a.p >= tauYes).length
  // 自动写永不自封 high：answers 全 pass 取 medium，否则 low（正式晋升 high 由 owner review 决定）。
  const confidence = review.answers.length > 0 && review.answers.every(a => a.p !== null && a.p >= tauYes) ? 'medium' : 'low'
  const title = draft.statement.replace(/\s+/g, ' ').trim().slice(0, 60)
  const lines = [
    '---',
    `id: ${yamlStr(id)}`,
    `type: ${yamlStr('knowledge-candidate')}`,
    `status: ${yamlStr('CANDIDATE')}`,
    `sourceType: ${yamlStr('ai-assisted')}`,
    `owner: ${yamlStr('aistudio-friction')}`,
    'version: 1',
    `updatedAt: ${yamlStr(now)}`,
    `confidence: ${yamlStr(confidence)}`,
    `stability: ${yamlStr('evolving')}`,
    'evidence:',
    ...draft.evidenceTurnIds.map(turnId => `  - ${yamlStr(`friction:turn=${turnId}`)}`),
    'tags:',
    `  - ${yamlStr('friction')}`,
    'anchors:',
    `  - ${yamlStr('KNOWLEDGE_LAYER:candidate')}`,
    `frictionSourceHash: ${yamlStr(sourceHash)}`,
    '---',
    '',
    `# ${title}`,
    '',
    '## 适用范围',
    '',
    draft.boundary.trim(),
    '',
    '## 规则',
    '',
    draft.statement.trim(),
    '',
    '## 证据引用',
    '',
    ...draft.evidenceTurnIds.map(turnId => `- friction:turn=${turnId}`),
    '',
    '## 独立评审摘要',
    '',
    `- 评审模型：${review.model}`,
    `- 维度通过：${passed}/${review.answers.length}（tauYes=${tauYes}，tauNo=${tauNo}）`,
    '',
    '## 检索关键词',
    '',
    extractKeywords(draft.statement, draft.boundary).join('、'),
    '',
  ]
  return `${lines.join('\n')}\n`
}

/**
 * 把通过评审的知识候选写入 <root>/candidate/auto/KB-CANDIDATE-FRICTION-<SEQ>.md。
 * 路径平铺（不按指纹域段建子目录），域段仅做白名单校验参与指纹，杜绝派生路径逃逸；
 * 编号与幂等判定全部在跨进程锁内完成。
 */
export async function writeKnowledgeCandidate(input: WriteKnowledgeCandidateInput): Promise<KnowledgeWriteResult> {
  const { root, draft, review } = input
  const now = input.now ?? new Date().toISOString().slice(0, 10)

  // 1. 前置校验（先授权后形状，均先于任何文件系统副作用）
  if (!review || review.status !== 'approved') {
    throw fail(409, 'review_not_approved', '评审未通过或缺失，禁止自动写入知识候选')
  }
  if (draft.kind !== 'knowledge' || !draft.knowledgeSubtype) {
    throw fail(400, 'invalid_draft', '仅知识类候选可自动写入，且必须携带 knowledgeSubtype')
  }
  if (!draft.statement.trim() || !draft.boundary.trim()) {
    throw fail(400, 'invalid_draft', 'statement 与 boundary 不得为空')
  }
  if (!Array.isArray(draft.evidenceTurnIds) || draft.evidenceTurnIds.length === 0) {
    throw fail(400, 'invalid_draft', '知识候选必须携带至少一条证据轮次（evidence 至少 1 条）')
  }
  // I-1 修复第 2 层：证据轮次 id 白名单（换行/引号/空白禁止进入 frontmatter 派生面）
  for (const turnId of draft.evidenceTurnIds) {
    if (!/^[\w:.-]+$/.test(turnId)) {
      throw fail(400, 'invalid_draft', `evidenceTurnIds 含非法字符：${JSON.stringify(turnId)}`)
    }
  }
  // 2. 路径防逃逸：指纹域段白名单 + root 绝对路径 + realpath 符号链接比对
  const domainSegment = draft.problemFingerprint.split(':')[0] ?? ''
  if (!DOMAIN_SEGMENT_RE.test(domainSegment)) {
    throw fail(400, 'invalid_draft', `problemFingerprint 域段非法：${JSON.stringify(domainSegment)}`)
  }
  if (!isAbsolute(root)) {
    throw fail(400, 'invalid_root', '知识库根必须是绝对路径')
  }
  const autoDir = join(root, 'candidate', 'auto')
  mkdirSync(autoDir, { recursive: true })
  // root 本身可不存在：mkdir 后再取 realpath 前后比对（目录树内任何符号链接逃逸都拒绝）
  const realAuto = realpathSync(autoDir)
  if (realAuto !== join(realpathSync(root), 'candidate', 'auto')) {
    throw fail(400, 'path_escape', '候选目录存在符号链接逃逸，拒绝写入')
  }

  // 3. 跨进程锁：锁内重扫全库（并发编号正确性的唯一来源）
  const lockOptions = {
    realpath: false,
    stale: 30000,
    retries: { retries: 5, minTimeout: 50, maxTimeout: 200 },
  }
  const release = await lockfile.lock(root, lockOptions)
  try {
    const { entries } = indexKnowledge(root)
    const sourceHash = sourceFingerprintHash(draft)
    // 来源指纹幂等：重放返回原文件，不新写
    const replay = entries.find(e => e.sourceHash !== undefined && e.sourceHash === sourceHash)
    if (replay) {
      return { id: replay.id || basename(replay.path, '.md'), path: replay.path, duplicate: true }
    }
    let maxSeq = 0
    for (const e of entries) {
      const m = /^KB-CANDIDATE-FRICTION-(\d+)$/.exec(e.id)
      if (m) maxSeq = Math.max(maxSeq, Number(m[1]))
    }
    const seq = maxSeq + 1
    const id = `KB-CANDIDATE-FRICTION-${String(seq).padStart(3, '0')}`
    const file = join(autoDir, `${id}.md`)
    // 5. 原子落盘：tmp + rename，0600 + fsync（台账级持久化）
    atomicWriteText(file, renderCandidate({ id, draft, review, now, sourceHash }), { mode: 0o600, fsync: true })
    return { id, path: file, duplicate: false }
  } finally {
    // 锁释放失败不吞：让上层见错（宁可报错也不留死锁）
    await release()
  }
}
