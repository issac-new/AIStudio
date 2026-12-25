// overlay/custom/client/ia2/utils/userenv.ts
// profile 环境变量编辑面的纯函数（N01）：敏感判定/掩码/编辑态矩阵/保存与回滚的请求构造。
// 与服务端 custom/server/userenv/env-store.ts 同规则（敏感正则、掩码字面量），
// 视图与测试同源（照 run-options.ts 惯例）。服务端是判定事实源，此处镜像仅供
// 前端即时反馈；最终裁决（409/422）仍以服务端为准。
export interface EnvRow {
  key: string
  /** 当前列值：非敏感=明文；敏感=掩码串（未改动时原样回传=服务端保持现值） */
  value: string
  sensitive: boolean
  /** 敏感行专用：true=已打开草稿输入框（非敏感行直接就地编辑 value） */
  edited: boolean
  draft: string
}

export interface EnvEntryDto {
  key: string
  valueMasked: string
  valueLength: number
  sensitive: boolean
}

export interface ProfileEnvDto {
  ok: boolean
  profile: string
  entries: EnvEntryDto[]
  missing?: boolean
  /** 读取时 .env 的版本号（原始字节的 SHA-256）；文件不存在=null。保存时原样作为
   *  expectedRevision 带上。旧服务端不返回该字段=undefined，保存时不做版本前置 */
  revision?: string | null
  /** 现有备份文件名，新的在前 */
  backups?: string[]
}

/** 服务端失败回包里客户端要据此分支的字段 */
export interface EnvErrorBody {
  ok?: boolean
  error?: string
  /** stale_revision=视图过期；sensitive_unconfirmed=敏感值变更未确认；其余见各端点 */
  code?: string
  /** 敏感值变更未确认时=须确认的键名 */
  problems?: string[]
  /** 视图过期时=服务端当前的版本号 */
  currentRevision?: string | null
}

export interface PutEnvResultDto {
  ok: boolean
  error?: string
  problems?: string[]
  profile: string
  written: boolean
  changedKeys?: string[]
  backup?: string
  restartHint?: boolean
  entries: EnvEntryDto[]
}

export interface RollbackEnvResultDto {
  ok: boolean
  error?: string
  code?: string
  problems?: string[]
  profile: string
  /** false=该备份与现状逐字节相同，未做改动 */
  written: boolean
  changedKeys?: string[]
  /** 回滚前另存的现状备份文件名 */
  backup?: string
  restartHint?: boolean
  /** 回滚后 .env 的版本号 */
  revision?: string | null
  entries: EnvEntryDto[]
}

export interface SaveEnvPayload {
  entries: Array<{ key: string; value: string }>
  confirmSensitive: boolean
  /** 读取到的版本号；从没读到过（undefined）时不带——服务端带了才校验 */
  expectedRevision?: string | null
}

/** 敏感键判定（与服务端 SENSITIVE_KEY_RE 同源；子串命中即敏感，宁滥勿漏） */
export function isSensitiveEnvKey(key: string): boolean {
  return /KEY|TOKEN|SECRET|PASSWORD|PASS|CREDENTIAL/i.test(key)
}

/** 敏感值掩码（与服务端 maskEnvValue 同源） */
export function maskEnvValue(value: string): string {
  return `***len=${value.length}***`
}

export type EnvEditState = 'plain' | 'sensitive-intact' | 'sensitive-editing'

/**
 * 编辑态矩阵（展示与语义同源）：
 *   plain            非敏感——明文就地可编辑
 *   sensitive-intact 敏感未动——只显示掩码＋「修改」入口
 *   sensitive-editing敏感已打开草稿框——草稿非空才算实质变更（空草稿=保持现值，
 *                    防误清空；要清空先删该行）
 */
export function editStateOf(row: Pick<EnvRow, 'sensitive' | 'edited'>): EnvEditState {
  if (!row.sensitive) return 'plain'
  return row.edited ? 'sensitive-editing' : 'sensitive-intact'
}

/** 敏感行是否有实质新草稿（非空）——保存须勾「我确认修改敏感值」的判据 */
export function hasSensitiveDraft(row: Pick<EnvRow, 'sensitive' | 'edited' | 'draft'>): boolean {
  return row.sensitive && row.edited && row.draft !== ''
}

/** 是否存在需确认位的行 */
export function needsSensitiveConfirm(rows: readonly EnvRow[]): boolean {
  return rows.some(hasSensitiveDraft)
}

/**
 * 整表保存的条目：有实质草稿的行用草稿；其余原样回传（敏感行掩码串=服务端解析为
 * 保持现值，不会把掩码当真值写入）。键名去首尾空白。
 */
export function buildPutEntries(rows: readonly EnvRow[]): Array<{ key: string; value: string }> {
  return rows.map((r) => ({
    key: r.key.trim(),
    value: hasSensitiveDraft(r) ? r.draft : r.value,
  }))
}

/**
 * 整表保存载荷：条目＋敏感确认位＋版本前置字段。版本前置字段只在读到过版本号时带：
 * 服务端据此拒绝「打开页面之后这张表已被别人改过」的提交；从没读到过就不带（服务端带了才校验）。
 */
export function buildSavePayload(
  rows: readonly EnvRow[],
  confirmSensitive: boolean,
  revision: string | null | undefined,
): SaveEnvPayload {
  const payload: SaveEnvPayload = { entries: buildPutEntries(rows), confirmSensitive }
  if (revision !== undefined) payload.expectedRevision = revision
  return payload
}

/** 保存被拒的原因是视图过期（这张表在读取之后被别人改过），而不是别的 409 */
export function isStaleRevision(status: number, body?: EnvErrorBody | null): boolean {
  return status === 409 && body?.code === 'stale_revision'
}

/** 回滚请求：地址与请求体（confirmSensitive=敏感值确认位） */
export function buildRollbackRequest(
  profile: string,
  backup: string,
  confirmSensitive: boolean,
): { url: string; init: RequestInit } {
  return {
    url: `/api/userenv/profiles/${encodeURIComponent(profile)}/env/rollback`,
    init: {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ backup, confirmSensitive }),
    },
  }
}

/** 回滚须确认敏感值的键名清单：回滚会改动敏感键值而请求没带确认位时返回清单，其余情形返回 null */
export function rollbackSensitiveKeys(status: number, body?: EnvErrorBody | null): string[] | null {
  if (status !== 409 || body?.code !== 'sensitive_unconfirmed') return null
  return body.problems ?? []
}

/**
 * 备份文件名里的时间戳 → 本地可读时间（服务端备份名=.env.bak-<ISO 时间戳>，: 与 . 写成 -）。
 * 不是这一形态的名字返回 null，界面退回显示文件名。
 */
export function backupTimeLabel(backup: string): string | null {
  const m = /^\.env\.bak-(\d{4})-(\d{2})-(\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/.exec(backup)
  if (!m) return null
  const [, y, mo, d, h, mi, s, ms] = m
  const at = new Date(`${y}-${mo}-${d}T${h}:${mi}:${s}.${ms}Z`)
  if (Number.isNaN(at.getTime())) return null
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${at.getFullYear()}/${at.getMonth() + 1}/${at.getDate()} ${pad(at.getHours())}:${pad(at.getMinutes())}:${pad(at.getSeconds())}`
}

/** 备份的显示名：能读出时间用时间，否则用文件名 */
export function backupLabel(backup: string): string {
  return backupTimeLabel(backup) ?? backup
}
