// 命名空间隔离闸（L058）：属主目录段编码与共享写路径白名单判定（纯函数，IO 前由调用方再校验 resolve 边界）。
import path from 'node:path'
import { createHash } from 'node:crypto'

const SAFE_NAME_RE = /^[A-Za-z0-9_\u4e00-\u9fff][A-Za-z0-9_.\-\u4e00-\u9fff]{0,79}$/

/**
 * 单射目录编码：安全标识（英数/下划线/CJK 及非首字符的 .-_）原样返回；
 * 含 @ / 空格等不安全字符者用 percent-encoding（原始 . 全编码为 %2E）保证 alice@corp 与 alice_corp 永不碰撞；
 * 编码超 72 字符时用「前缀 + 全串 sha256 前 16 位」压到 72 字符内。
 */
export function namespaceDirOf(ownerId: string): string {
  const raw = String(ownerId ?? '').trim()
  if (raw && SAFE_NAME_RE.test(raw)) return raw
  if (!raw) return '_'
  const enc = encodeURIComponent(raw).replace(/\./g, '%2E')
  if (enc.length <= 72) return enc
  return `${enc.slice(0, 55)}-${createHash('sha256').update(raw, 'utf8').digest('hex').slice(0, 16)}`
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
  if (firstSegment !== expectedDir) {
    return { allowed: false, code: 'foreign-namespace', reason: '目标路径不在属主本人命名空间内' }
  }
  return { allowed: true, code: 'ok', reason: '在本人命名空间内' }
}
