// 团队约定候选卡（M24，L058）：四条固定协作纪律以停用约束卡落库，人工审阅启用后才进入派单简报。
// clean-room 独立实现：文案按本仓事实源自写，不复制上游提示词文本。
import { existsSync, readFileSync, unlinkSync } from 'node:fs'
import {
  atomicWriteJson, atomicWriteText, conventionDismissedPath, readJsonStrict,
} from './store'
import {
  createConstraintCard, deleteConstraintCard, listConstraintCards,
} from '../constraints/constraint-store'
import { defaultCorrectionColumns, noteFingerprint } from '../constraints/constraint-extract'

export interface ConventionDraftSpec {
  slug: string
  title: string
  /** ≤500 字，本仓自写文案。 */
  statement: string
}

export interface ConventionInstallResult {
  installed: number
  createdIds: string[]
  skippedExisting: number
  skippedDismissed: number
  enabled: false
}

export const CONVENTION_ANCHOR_PREFIX = 'contextshare-convention://'

export const CONVENTION_DRAFTS: readonly ConventionDraftSpec[] = [
  {
    slug: 'check-context',
    title: '开工先查共享上下文',
    statement: '开始需要背景的工作前，先查规格「决策记录」只读投影（GET /api/harness/context-share/process-index）与本仓代码知识树、当前适用的已启用约束卡，以及团队共享池（GET /api/harness/context-share/pool 的 team 或 all 作用域）。查到的是参考；与当前用户明确指令冲突时，以用户当前指令为准。',
  },
  {
    slug: 'record-decisions',
    title: '重要决定与成果主动落正本',
    statement: '形成重要决定时连同理由与被否备选、阶段进展和交付物位置写进对应规格的「决策记录」段；新决定推翻旧决定时写明取代关系与新依据。已合入主干且有内容收据的规格不改写，另写新规格引用前序决策，不靠口头转述接力。',
  },
  {
    slug: 'separate-private-and-team',
    title: '共享显式确认、过程材料留个人',
    statement: '个人偏好、过程草稿与未确认材料默认只存 private 作用域；确认值得团队复用的结论后，由本人显式执行共享到有权 teamKey（先经密钥与个人信息安全闸），共享前不得把他人私有条目拼进团队简报或编译输入。',
  },
  {
    slug: 'own-namespace-and-env-secrets',
    title: '只写自己命名空间、密钥只写 env 名',
    statement: '往团队共享位置写文件只写自己名下的子目录，不覆盖他人文件；密钥、令牌、密码与个人隐私不写进共享文本，一律用环境变量名引用（如 ${API_TOKEN}），审计与日志只记规则名不记敏感原值。',
  },
]

const ANCHOR_RE = /^contextshare-convention:\/\/[a-z-]+#([0-9a-f]{8})$/
const EMPTY_DISMISSED: { fingerprints: string[] } = { fingerprints: [] }

function conventionFingerprintOfDraft(draft: ConventionDraftSpec): string {
  return noteFingerprint(draft.slug + ':' + draft.statement)
}

/** 从来源锚提取约定指纹；非本模块来源锚返回 null。 */
export function conventionFingerprintOfAnchor(anchor: string): string | null {
  if (typeof anchor !== 'string') return null
  const m = ANCHOR_RE.exec(anchor)
  return m?.[1] ?? null
}

/** 严格解析弃用账本：根必须是非数组对象且 fingerprints 为全字符串数组，结构非法一律抛错。 */
function parseDismissedFingerprints(raw: unknown): string[] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('约定弃用账本结构非法：根节点必须是非数组对象，请人工修复 convention-dismissed.json')
  }
  const list = (raw as { fingerprints?: unknown }).fingerprints
  if (!Array.isArray(list) || list.some((item) => typeof item !== 'string')) {
    throw new Error('约定弃用账本结构非法：fingerprints 必须是字符串数组，请人工修复 convention-dismissed.json')
  }
  return [...new Set(list as string[])]
}

/** 读弃用指纹：仅文件不存在（ENOENT）返回空数组；坏 JSON 或结构非法抛错（fail-closed）。 */
export function listDismissedConventionFingerprints(): string[] {
  const raw = readJsonStrict<unknown>(conventionDismissedPath(), () => EMPTY_DISMISSED)
  return parseDismissedFingerprints(raw)
}

/** 安装四条固定约定草稿：全部以 enabled=false 落库；已有同指纹卡（无论启停）或已弃用指纹不重建。 */
export function installConventionDrafts(): ConventionInstallResult {
  // 约束库损坏由 listConstraintCards 直接上抛，绝不把坏库当空库后覆盖写入
  const known = new Set<string>()
  for (const card of listConstraintCards()) {
    const fp = conventionFingerprintOfAnchor(card.sourceAnchor)
    if (fp) known.add(fp)
  }
  // 与 L057 纠偏提取在弃用账损坏时降级继续的取舍不同：约定是固定四条，宁可提示人工修复弃用账也不冒重复重提风险。
  // 此处必须先于任何 createConstraintCard 完成读取与校验。
  const dismissed = new Set<string>(listDismissedConventionFingerprints())
  const columns = defaultCorrectionColumns()

  let installed = 0
  let skippedExisting = 0
  let skippedDismissed = 0
  const createdIds: string[] = []
  for (const draft of CONVENTION_DRAFTS) {
    const fp = conventionFingerprintOfDraft(draft)
    if (dismissed.has(fp)) {
      skippedDismissed += 1
      continue
    }
    if (known.has(fp)) {
      skippedExisting += 1
      continue
    }
    const card = createConstraintCard({
      statement: draft.statement,
      sourceAnchor: `${CONVENTION_ANCHOR_PREFIX}${draft.slug}#${fp}`,
      scope: { columns: [...columns] },
      enabled: false,
    })
    installed += 1
    createdIds.push(card.id)
    known.add(fp)
  }
  return { installed, createdIds, skippedExisting, skippedDismissed, enabled: false }
}

/**
 * 弃用一张停用中的约定候选卡：先记 dismissed 再删卡，删卡失败回滚 dismissed 文件（含恢复原文件字节或删除新建文件），
 * 使两步要么都生效、要么都不生效；已启用卡与人工普通卡拒绝删除。
 */
export function dismissConventionDraft(id: string): { id: string; dismissed: true } {
  const card = listConstraintCards().find((c) => c.id === id)
  if (!card) {
    throw Object.assign(new Error('约定候选卡不存在'), { status: 404, code: 'convention_not_found' })
  }
  const fp = conventionFingerprintOfAnchor(card.sourceAnchor)
  if (!fp) {
    throw Object.assign(new Error('该卡不是约定候选卡，拒绝按约定弃用'), { status: 400, code: 'not_convention_card' })
  }
  if (card.enabled === true) {
    throw Object.assign(new Error('约定候选卡已启用，请先在约束卡面板停用后再弃用'), { status: 409, code: 'convention_already_enabled' })
  }

  const path = conventionDismissedPath()
  const existing = listDismissedConventionFingerprints()
  const beforeExisted = existsSync(path)
  const beforeRaw = beforeExisted ? readFileSync(path, 'utf8') : null
  const next = existing.includes(fp) ? [...existing] : [...existing, fp]

  atomicWriteJson(path, { fingerprints: next }, { mode: 0o600 })
  try {
    deleteConstraintCard(id)
  } catch (err) {
    try {
      if (beforeRaw === null) {
        if (existsSync(path)) unlinkSync(path)
      } else {
        atomicWriteText(path, beforeRaw, { mode: 0o600 })
      }
    } catch {
      // 回滚失败不掩盖删卡原始错误；dismissed 残留只会少提不会重提，方向安全
    }
    throw err
  }
  return { id, dismissed: true }
}
