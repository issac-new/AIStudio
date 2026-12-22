// 命名空间隔离闸（L058）：属主目录段清洗与共享写路径白名单判定（纯函数，IO 前由调用方再校验 resolve 边界）。
import path from 'node:path'

export function namespaceDirOf(ownerId: string): string {
  let s = String(ownerId ?? '').trim().replace(/[^A-Za-z0-9_.\-一-鿿]/g, '_')
  if (s === '' || s === '.' || s === '..') s = '_'
  s = s.slice(0, 80)
  if (s === '' || s === '.' || s === '..') s = '_'
  return s
}

export function checkSharedPathWrite(
  ownerNamespace: string,
  relTargetPath: string,
): { allowed: boolean; code: string; reason: string } {
  const owner = typeof ownerNamespace === 'string' ? ownerNamespace.trim() : ''
  if (!owner || owner.includes('/') || owner.includes('\\') || owner.includes('\0') || owner === '.' || owner === '..') {
    return { allowed: false, code: 'invalid-owner', reason: '属主命名空间必须是单个合法目录段' }
  }
  if (typeof relTargetPath !== 'string' || relTargetPath.trim() === '') {
    return { allowed: false, code: 'empty-path', reason: '目标路径不能为空' }
  }
  if (relTargetPath.includes('\0')) {
    return { allowed: false, code: 'nul-byte', reason: '目标路径不得包含 NUL 字符' }
  }
  if (relTargetPath.includes('\\')) {
    return { allowed: false, code: 'backslash', reason: '目标路径只准使用正斜杠分隔符' }
  }
  if (relTargetPath.startsWith('/') || /^[A-Za-z]:/.test(relTargetPath)) {
    return { allowed: false, code: 'absolute-path', reason: '目标路径必须是相对路径' }
  }
  const rawSegments = relTargetPath.split('/')
  if (rawSegments.some((seg) => seg === '..' || seg === '')) {
    return { allowed: false, code: 'path-traversal', reason: '目标路径含上级目录段或空段' }
  }
  const normalized = path.posix.normalize(relTargetPath)
  const firstSegment = normalized.split('/')[0] ?? ''
  const expectedDir = namespaceDirOf(owner)
  const normalizedOwner = path.posix.normalize(owner)
  if (firstSegment !== expectedDir || firstSegment !== normalizedOwner) {
    return { allowed: false, code: 'foreign-namespace', reason: '目标路径不在属主本人命名空间内' }
  }
  return { allowed: true, code: 'ok', reason: '在本人命名空间内' }
}
