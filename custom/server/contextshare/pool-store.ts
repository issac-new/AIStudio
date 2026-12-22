// 共享池 JSON 持久化（L058）：创建恒私有，共享生成脱敏副本，撤回清空共享面。
import { createHash } from 'node:crypto'
import { CONTEXT_KINDS } from './types'
import type { ActorIdentity, ContextItem, ContextKind, PoolStoreShape } from './types'
import { atomicWriteJson, poolFilePath, readJsonStrict } from './store'
import { MAX_ITEM_TEXT, MAX_POOL_ITEMS, MAX_SOURCE_REF } from './pool'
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

function nullableString(value: unknown): string | null {
  return typeof value === 'string' ? value : null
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
  const customLineage = typeof input.lineageKey === 'string' ? input.lineageKey.trim() : ''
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
    lineageKey: customLineage || sourceRef,
    subjectKey: nullableString(input.subjectKey),
    value: nullableString(input.value),
    ownerTag: nullableString(input.ownerTag),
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
  opts: { teamKey: string; expectedRevision?: number },
): ContextItem {
  const store = readPool()
  const idx = store.items.findIndex((it) => it.id === id)
  if (idx < 0) throw httpError(404, 'item_not_found', '条目不存在')
  const item = store.items[idx]
  if (!item) throw httpError(404, 'item_not_found', '条目不存在')
  if (item.ownerUserId !== actor.id) throw httpError(403, 'not_item_owner', '仅条目属主本人可共享该条目')

  const teamKey = opts && typeof opts.teamKey === 'string' ? opts.teamKey.trim() : ''
  if (!teamKey) throw httpError(400, 'invalid_team_key', 'teamKey 不能为空')
  if (
    opts &&
    typeof opts.expectedRevision === 'number' &&
    Number.isFinite(opts.expectedRevision) &&
    opts.expectedRevision !== item.revision
  ) {
    throw httpError(409, 'revision_conflict', '条目版本已变化，请刷新后重试')
  }

  const result = sanitizeSharedText(item.text)
  if (result.safe === false) {
    const risks = findSecretRisks(item.text)
    const problems = result.rules.map((rule) => {
      const lines = [...new Set(risks.filter((r) => r.rule === rule).map((r) => r.line))]
        .sort((a, b) => a - b)
      return `${rule}（行 ${lines.join('、')}）`
    })
    throw httpError(422, 'secret_in_text', result.reason, problems)
  }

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
