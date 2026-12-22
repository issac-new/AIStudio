// 编译计划与状态签名（L058 吸收 M18）：纯函数。
// 约束：签名固定键序 JSON 后 sha256；差集三数组统一字典序，保证跨进程确定性。
import { createHash } from 'node:crypto'
import type { CompilePlan } from './types'

export const COMPILER_VERSION = 'contextshare-1'

export function normalizeCompileName(raw: unknown): string {
  if (typeof raw !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(raw)) {
    throw new Error('invalid compile name')
  }
  return raw
}

export function executionSignatureOf(input: {
  profile: string
  teamKey: string
  instruction: string
  compilerVersion?: string
}): string {
  const fixedOrder = {
    compilerVersion: input.compilerVersion ?? COMPILER_VERSION,
    instruction: input.instruction,
    profile: input.profile,
    teamKey: input.teamKey,
  }
  return createHash('sha256').update(JSON.stringify(fixedOrder)).digest('hex')
}

export function diffSourceHashes(
  prev: Record<string, string>,
  next: Record<string, string>,
): { added: string[]; modified: string[]; deleted: string[] } {
  const added: string[] = []
  const modified: string[] = []
  const deleted: string[] = []
  for (const k of Object.keys(next)) {
    if (!Object.prototype.hasOwnProperty.call(prev, k)) added.push(k)
    else if (prev[k] !== next[k]) modified.push(k)
  }
  for (const k of Object.keys(prev)) {
    if (!Object.prototype.hasOwnProperty.call(next, k)) deleted.push(k)
  }
  return {
    added: added.sort(),
    modified: modified.sort(),
    deleted: deleted.sort(),
  }
}

export function planCompile(input: {
  hasBaseline: boolean
  baselineSignature: string | null
  currentSignature: string
  baselineHashes: Record<string, string>
  currentHashes: Record<string, string>
  expectedPages: string[]
  existingPagesOnDisk: Set<string>
}): CompilePlan {
  if (!input.hasBaseline) {
    return {
      mode: 'initial',
      noop: false,
      added: Object.keys(input.currentHashes).sort(),
      modified: [],
      deleted: [],
      reason: 'initial',
    }
  }
  if (input.baselineSignature !== input.currentSignature) {
    const diff = diffSourceHashes(input.baselineHashes, input.currentHashes)
    return {
      mode: 'full',
      noop: false,
      added: diff.added,
      modified: diff.modified,
      deleted: diff.deleted,
      reason: 'signature-changed',
    }
  }
  const diff = diffSourceHashes(input.baselineHashes, input.currentHashes)
  const diffEmpty = diff.added.length === 0 && diff.modified.length === 0 && diff.deleted.length === 0
  const allExpectedOnDisk = input.expectedPages.every((p) => input.existingPagesOnDisk.has(p))
  if (diffEmpty && allExpectedOnDisk) {
    return {
      mode: 'noop',
      noop: true,
      added: diff.added,
      modified: diff.modified,
      deleted: diff.deleted,
      reason: 'sources-unchanged',
    }
  }
  return {
    mode: 'incremental',
    noop: false,
    added: diff.added,
    modified: diff.modified,
    deleted: diff.deleted,
    reason: diffEmpty ? 'output-missing' : 'sources-changed',
  }
}
