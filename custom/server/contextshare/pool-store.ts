// 共享池 JSON 持久化（L058）：创建恒私有，共享生成脱敏副本，撤回清空共享面。
import { createHash } from 'node:crypto'
import { CONTEXT_KINDS } from './types'
import type { ActorIdentity, ContextItem, ContextKind, PoolStoreShape } from './types'
import { atomicWriteJson, poolFilePath, readJsonStrict } from './store'
import { canUseTeamKey, MAX_ITEM_TEXT, MAX_LINEAGE_KEY, MAX_OWNER_TAG, MAX_POOL_ITEMS, MAX_SOURCE_REF, MAX_SUBJECT_KEY, MAX_VALUE_TEXT } from './pool'
import { findSecretRisks, sanitizeSharedText } from './share-safety'

function httpError(status: number, code: string, message: string, problems?: string[]): Error {
  return Object.assign(new Error(message), { status, code, ...(problems ? { problems } : {}) })
}

function readPool(): PoolStoreShape {
  const raw = readJsonStrict<unknown>(poolFilePath(), () => ({ items: [], nextSeq: 1 }))
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('共享池存储文件结构损坏（非对象）')
  }
  const shape = raw as Partial<PoolStoreShape>
  if (!Array.isArray(shape.items) || typeof shape.nextSeq !== 'number' || !Number.isFinite(shape.nextSeq)) {
    throw new Error('共享池存储文件缺少有效的 items 或 nextSeq 字段')
  }
  return { items: shape.items, nextSeq: shape.nextSeq }
}

function writePool(store: PoolStoreShape): void {
  atomicWriteJson(poolFilePath(), store, { mode: 0o600 })
}

function limitedOptional(value: unknown, max: number, field: string): string | null {
  if (value === undefined || value === null || value === '') return null
  if (typeof value !== 'string') throw httpError(400, 'invalid_field_type', `${field} 必须是字符串`)
  const t = value.trim()
  if (!t) return null
  if (t.length > max) throw httpError(400, 'field_too_long', `${field} 长度超过上限 ${max}`)
  return t
}

export function listPoolItems(): ContextItem[] {
  return [...readPool().items]
}

export function createPrivateItem(
  actor: ActorIdentity,
  input: {
    kind: ContextKind
    text: string
    sourceRef: string
    lineageKey?: string | null
    subjectKey?: string | null
    value?: string | null
    ownerTag?: string | null
  },
): ContextItem {
  if (!input || !(CONTEXT_KINDS as readonly string[]).includes(String(input.kind))) {
    throw httpError(400, 'invalid_kind', '不支持的上下文类型')
  }
  const text = typeof input.text === 'string' ? input.text.trim() : ''
  if (!text) throw httpError(400, 'empty_text', '文本不能为空')
  if (text.length > MAX_ITEM_TEXT) throw httpError(400, 'text_too_long', `文本长度超过上限 ${MAX_ITEM_TEXT}`)
  const sourceRef = typeof input.sourceRef === 'string' ? input.sourceRef.trim() : ''
  if (!sourceRef) throw httpError(400, 'empty_source_ref', '来源标识不能为空')
  if (sourceRef.length > MAX_SOURCE_REF) {
    throw httpError(400, 'source_ref_too_long', `来源标识长度超过上限 ${MAX_SOURCE_REF}`)
  }

  const subjectKey = limitedOptional(input.subjectKey, MAX_SUBJECT_KEY, 'subjectKey')
  const value = limitedOptional(input.value, MAX_VALUE_TEXT, 'value')
  const ownerTag = limitedOptional(input.ownerTag, MAX_OWNER_TAG, 'ownerTag')
  const lineageIn = limitedOptional(input.lineageKey, MAX_LINEAGE_KEY, 'lineageKey')

  const store = readPool()
  if (store.items.length >= MAX_POOL_ITEMS) throw httpError(409, 'pool_full', '共享池条目数已达上限')

  const existingIds = new Set(store.items.map((it) => it.id))
  let seq = Number.isFinite(store.nextSeq) && store.nextSeq >= 1 ? Math.floor(store.nextSeq) : 1
  let id = `ctx-${String(seq).padStart(5, '0')}`
  while (existingIds.has(id)) {
    seq += 1
    id = `ctx-${String(seq).padStart(5, '0')}`
  }
  store.nextSeq = seq + 1

  const nowIso = new Date().toISOString()
  const item: ContextItem = {
    id,
    kind: input.kind,
    text,
    sharedText: null,
    ownerUserId: actor.id,
    visibility: 'private',
    teamKey: null,
    sourceRef,
    contentHash: createHash('sha256').update(text).digest('hex'),
    lineageKey: lineageIn || sourceRef,
    subjectKey,
    value,
    ownerTag,
    revision: 1,
    createdAt: nowIso,
    updatedAt: nowIso,
    sharedAt: null,
    sharedBy: null,
    unsharedAt: null,
  }
  store.items.push(item)
  writePool(store)
  return item
}

export function shareItem(
  actor: ActorIdentity,
  id: string,
  opts: {
    teamKey: string
    expectedRevision?: number
    /** 调用方当前认证用户对象（用于 shareItem 内部复核 teamKey 权限，不依赖控制器前置检查） */
    user?: { role?: string; profiles?: string[]; status?: string } | null
    localOperator?: boolean
  },
): ContextItem {
  const store = readPool()
  const idx = store.items.findIndex((it) => it.id === id)
  if (idx < 0) throw httpError(404, 'item_not_found', '条目不存在')
  const item = store.items[idx]
  if (!item) throw httpError(404, 'item_not_found', '条目不存在')
  if (item.ownerUserId !== actor.id) throw httpError(403, 'not_item_owner', '仅条目属主本人可共享该条目')

  const teamKey = opts && typeof opts.teamKey === 'string' ? opts.teamKey.trim() : ''
  if (!teamKey) throw httpError(400, 'invalid_team_key', 'teamKey 不能为空')
  if (!canUseTeamKey(opts?.user ?? null, teamKey, opts?.localOperator === true)) {
    throw httpError(403, 'team_forbidden', '无权向该团队空间共享')
  }
  if (
    opts &&
    typeof opts.expectedRevision === 'number' &&
    Number.isFinite(opts.expectedRevision) &&
    opts.expectedRevision !== item.revision
  ) {
    throw httpError(409, 'revision_conflict', '条目版本已变化，请刷新后重试')
  }

  // 所有会外发或进编译的字段逐个过密钥闸（不只查 text，堵住 value/subjectKey 等字段旁路）
  const checkFields: Array<[string, string]> = [
    ['text', item.text],
    ['value', item.value ?? ''],
    ['subjectKey', item.subjectKey ?? ''],
    ['ownerTag', item.ownerTag ?? ''],
    ['lineageKey', item.lineageKey ?? ''],
    ['sourceRef', item.sourceRef],
  ]
  const problems: string[] = []
  const ruleSet = new Set<string>()
  const lineSet = new Set<number>()
  for (const [field, val] of checkFields) {
    if (!val) continue
    const risks = findSecretRisks(val)
    for (const r of risks) {
      ruleSet.add(r.rule)
      lineSet.add(r.line)
      problems.push(`${r.rule}（字段 ${field}，行 ${r.line}）`)
    }
  }
  if (ruleSet.size > 0) {
    const rules = [...ruleSet].sort()
    const lines = [...lineSet].sort((a, b) => a - b)
    throw httpError(
      422,
      'secret_in_text',
      `共享字段含密钥/凭据形态（规则：${rules.join('、')}），请改用环境变量名引用后再共享`,
      problems.slice(0, 20),
    )
  }
  const result = sanitizeSharedText(item.text)
  if (result.safe === false) throw httpError(422, 'secret_in_text', result.reason)

  // 已在同一团队共享且脱敏副本非空：幂等返回，不重写文件、不增版本。
  if (item.visibility === 'shared' && item.teamKey === teamKey && item.sharedText !== null) {
    return { ...item }
  }

  const nowIso = new Date().toISOString()
  const updated: ContextItem = {
    ...item,
    visibility: 'shared',
    teamKey,
    sharedText: result.text,
    sharedAt: nowIso,
    sharedBy: actor.id,
    updatedAt: nowIso,
    revision: item.revision + 1,
    unsharedAt: null,
  }
  store.items[idx] = updated
  writePool(store)
  return updated
}

export function unshareItem(actor: ActorIdentity, id: string): ContextItem {
  const store = readPool()
  const idx = store.items.findIndex((it) => it.id === id)
  if (idx < 0) throw httpError(404, 'item_not_found', '条目不存在')
  const item = store.items[idx]
  if (!item) throw httpError(404, 'item_not_found', '条目不存在')
  if (item.ownerUserId !== actor.id) throw httpError(403, 'not_item_owner', '仅条目属主本人可撤回该条目')

  if (item.visibility === 'private') return { ...item }

  const nowIso = new Date().toISOString()
  const updated: ContextItem = {
    ...item,
    visibility: 'private',
    teamKey: null,
    sharedText: null,
    unsharedAt: nowIso,
    updatedAt: nowIso,
    revision: item.revision + 1,
  }
  store.items[idx] = updated
  writePool(store)
  return updated
}
