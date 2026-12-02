// 追加式 Agent/技能提案（Task 6）：把评审放行的 system_prompt/skills 候选接进 Harness² 工作台
// ——只建 draft 提案（createProposal 走参数注入，测试传 stub），并产出 team/ 正本的结构化回灌补丁
// （CanonicalPatch 纯数据，人工审查输入）。纪律：
//   1. 本模块不 import workbench/apply.ts、不做任何文件写入——运行时基线与正本基线内容都由调用方传入；
//   2. kind='knowledge' 不进本模块（Task 5 知识写入通道），收到即按错路由转人工；
//   3. 任何 manual_target_required 分支都不写工作台 store；new_skill_draft 只产出草案文本。
import { createHash } from 'node:crypto'
import type {
  AssetCandidateDraft, CanonicalBinding, CanonicalPatch, FrictionProposalResult, ReviewOutcome,
} from './types'
import { createProposal as createWorkbenchProposal, type CreateProposalInput } from '../harness/workbench/service'

// 安全名（任务口径）：首字符字母数字，其余字母数字/下划线/连字符，≤64 字符。
const SAFE_NAME = '[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}'

// 追加块（简报代码逐字）：HTML 注释 start/end 包裹，marker 携带候选 id，正文三行。
export function buildAppendBlock(candidate: AssetCandidateDraft): string {
  const marker = `aistudio-friction:${candidate.id}`
  return [
    `<!-- ${marker}:start -->`,
    '## 会话摩擦改进（候选）',
    `适用条件：${candidate.boundary}`,
    `改进规则：${candidate.statement}`,
    `证据引用：${candidate.evidenceTurnIds.join(', ')}`,
    `<!-- ${marker}:end -->`,
  ].join('\n')
}

// 幂等追加（简报代码逐字）：base 已含同一候选的 marker 时原样返回。
// marker 形参语义=完整候选 id（两处调用点一致传 candidate.id）。
export function appendOnce(base: string, block: string, marker: string): string {
  return base.includes(`aistudio-friction:${marker}`) ? base : `${base.trimEnd()}\n\n${block}\n`
}

// 运行时目标形态：system_prompt 只接受 profiles/<安全名>/SOUL.md；
// skills 接受全局 skills/<安全名>/SKILL.md 与档案内 profiles/<安全名>/skills/<安全名>/SKILL.md。
export function isLegalRuntimeTarget(kind: 'system_prompt' | 'skills', path: string | null): boolean {
  if (!path) return false
  if (kind === 'system_prompt') {
    return new RegExp(`^profiles/${SAFE_NAME}/SOUL\\.md$`).test(path)
  }
  return new RegExp(`^skills/${SAFE_NAME}/SKILL\\.md$`).test(path)
    || new RegExp(`^profiles/${SAFE_NAME}/skills/${SAFE_NAME}/SKILL\\.md$`).test(path)
}

// team/ 正本词表：team/profiles/… 与 team/skills/<类别>/<技能>/SKILL.md（任务口径）。
// 路径段只允许安全字符且禁 .. 段；越出词表=正本路径未定位，转人工。
export function isLegalCanonicalPath(path: string | null): boolean {
  if (!path) return false
  if (path.includes('..')) return false
  const segment = '[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}'
  return new RegExp(`^team/profiles/${segment}(/${segment})*$`).test(path)
    || new RegExp(`^team/skills/${SAFE_NAME}/${SAFE_NAME}/SKILL\\.md$`).test(path)
}

// 档案内技能路径反推档案名（profiles/<档案>/skills/<技能>/SKILL.md）；全局技能无档案=null。
function profileOfSkillsPath(path: string | null): string | null {
  if (!path) return null
  const m = path.match(new RegExp(`^profiles/(${SAFE_NAME})/skills/${SAFE_NAME}/SKILL\\.md$`))
  return m ? m[1] : null
}

// 新技能草案：完整 SKILL.md 文本（frontmatter name/description、触发场景、步骤、验证、来源证据段）。
// 仅作为人工落位的审查输入，本模块不落盘；name 由候选 id 派生，人工可改。
function slugify(id: string): string {
  const slug = id.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '')
  return /^[a-z0-9]/.test(slug) ? slug : `skill-${slug}`
}

export function renderSkillDraft(candidate: AssetCandidateDraft): string {
  const gates = Object.entries(candidate.gateEvidence)
    .map(([gate, evidence]) => `- ${gate}：${evidence}`)
    .join('\n')
  return [
    '---',
    `name: friction-${slugify(candidate.id)}`,
    `description: ${candidate.boundary}：${candidate.statement}`,
    '---',
    '',
    `# ${candidate.statement}`,
    '',
    '## 触发场景',
    candidate.boundary,
    '',
    '## 步骤',
    `1. ${candidate.statement}`,
    '',
    '## 验证',
    gates || '（无门证据）',
    '',
    '## 来源证据',
    `- 候选 id：${candidate.id}`,
    `- 问题指纹：${candidate.problemFingerprint}`,
    `- 证据轮：${candidate.evidenceTurnIds.join(', ') || '（无）'}`,
    '',
  ].join('\n')
}

export interface FrictionProposalInput {
  candidate: AssetCandidateDraft
  review: ReviewOutcome
  /** 运行时目标文件当前全文；null=文件不存在（既有目标不得凭空造全文）。 */
  runtimeBase: string | null
  /** 相对 HERMES_HOME 的运行时目标路径（system_prompt 面；skills 取 candidate.target.path）。 */
  runtimePath: string | null
  /** team/ 正本路径（调用方定位；null=未能唯一定位，转人工）。 */
  canonicalPath: string | null
  /** 正本文件当前全文（只用于 baseDigest，本模块不读盘不写盘）；缺席=null。 */
  canonicalBase?: string | null
  /** skills 且 candidate.target.path 为 null 时，由调用方声明「目标技能不存在，按新技能处理」。 */
  isNewSkill?: boolean
  /** 工作台 createProposal（测试注入 stub；生产缺省走真实实现，仍只建 draft 不写盘）。 */
  createProposal?: (input: CreateProposalInput) => Promise<{ id: string }>
}

function manual(reasons: string[]): FrictionProposalResult {
  return { proposalId: null, output: 'manual_target_required', variantContent: null, patch: null, bindings: [], reasons }
}

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

// 主流程（任务口径七步）：前置 → 目标解析 → 运行时存在性 → 组装 → 建提案 → 正本补丁 → 返回。
export async function createFrictionProposal(input: FrictionProposalInput): Promise<FrictionProposalResult> {
  const { candidate, review } = input

  // 1. 前置：评审未放行不建提案；knowledge 属 Task 5 知识写入通道，收到即错路由转人工。
  if (review.status !== 'approved') {
    return manual([`评审未通过（status=${review.status}），不建提案`])
  }
  if (candidate.kind === 'knowledge') {
    return manual(['候选类别为 knowledge，应走知识写入通道，本模块只处理 Agent/技能候选（错路由）'])
  }
  const kind: 'system_prompt' | 'skills' = candidate.kind

  // 2. 目标解析：形态不合法一律转人工（新技能声明只救 path===null，救不了非法形态）。
  let runtimePath: string
  let profile: string | null
  if (kind === 'system_prompt') {
    const profileName = (candidate.target.profile ?? '').trim()
    if (!profileName) return manual(['system_prompt 候选 target.profile 缺失，需人工指定目标'])
    if (!isLegalRuntimeTarget('system_prompt', input.runtimePath)) {
      return manual([`运行时目标非法（须形如 profiles/<档案>/SOUL.md），收到：${input.runtimePath ?? 'null'}，需人工确认`])
    }
    runtimePath = input.runtimePath as string
    profile = profileName
  } else {
    const path = candidate.target.path
    if (path != null) {
      if (!isLegalRuntimeTarget('skills', path)) {
        return manual([`技能目标路径形态不合法（须形如 skills/<技能>/SKILL.md 或 profiles/<档案>/skills/<技能>/SKILL.md），收到：${path}`])
      }
      runtimePath = path
      profile = profileOfSkillsPath(path)
    } else if (input.isNewSkill === true) {
      // 新技能：不建工作台提案，只产出草案全文待人工落位。
      return {
        proposalId: null,
        output: 'new_skill_draft',
        variantContent: null,
        patch: null,
        bindings: [],
        reasons: ['目标技能不存在（调用方声明 isNewSkill），产出新技能草案待人工落位，不建工作台提案'],
        skillDraft: renderSkillDraft(candidate),
      }
    } else {
      return manual(['技能目标路径缺失且未声明新技能（isNewSkill），需人工确认'])
    }
  }

  // 3. 运行时目标不存在：既有技能/档案不得凭空造全文。
  if (typeof input.runtimeBase !== 'string') {
    return manual(['运行时目标不存在，需人工确认（既有目标不得凭空造全文）'])
  }

  // 4. 组装追加块：base 在前、块在后；同一候选 id 幂等。
  const block = buildAppendBlock(candidate)
  const variantContent = appendOnce(input.runtimeBase, block, candidate.id)

  // 5. 建工作台 draft 提案：system_prompt 固定 invariant；skills 不在工作台 editClass
  // 词表（invariant/domain/mixed）→ 不传该字段（工作台按 null 缺省）。
  const create = input.createProposal ?? createWorkbenchProposal
  const created = await create({
    title: `[摩擦] ${candidate.statement.slice(0, 60)}`,
    hypothesis: candidate.boundary,
    surfaceKey: kind,
    targetPath: runtimePath,
    ...(kind === 'system_prompt' ? { editClass: 'invariant' as const } : {}),
    variants: [{ label: `摩擦候选 ${candidate.id}`, content: variantContent }],
    evidenceRefs: [candidate.problemFingerprint, ...candidate.evidenceTurnIds.slice(0, 5)],
    profile,
    createdBy: 'aistudio-friction',
  })

  // 6. 正本补丁：canonicalPath 未定位/越出词表 → 转人工（工作台 draft 已建，人可继续审）；
  // 合法则产出纯数据补丁与绑定（baseDigest 只对调用方传入的正本内容计算，不读盘）。
  if (!input.canonicalPath || !isLegalCanonicalPath(input.canonicalPath)) {
    return {
      proposalId: created.id,
      output: 'manual_target_required',
      variantContent,
      patch: null,
      bindings: [],
      reasons: ['正本路径未定位（不在 team/profiles/… 或 team/skills/<类别>/<技能>/SKILL.md 词表内），需人工选择落位'],
    }
  }
  const baseDigest = typeof input.canonicalBase === 'string' ? sha256(input.canonicalBase) : null
  const patch: CanonicalPatch = {
    version: 1,
    operation: 'append',
    canonicalPath: input.canonicalPath,
    marker: `aistudio-friction:${candidate.id}`,
    block,
    baseDigest,
  }
  const binding: CanonicalBinding = {
    runtimePath,
    canonicalPath: input.canonicalPath,
    patchRef: `friction-patch:${candidate.id}`,
    baseDigest,
  }

  // 7. 返回；全程不 import apply、不写盘。
  return { proposalId: created.id, output: 'proposal', variantContent, patch, bindings: [binding], reasons: [] }
}
