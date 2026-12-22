// 出处核验与内容哈希（L058 M34）：realpath 双重约束防相对路径与符号链接逃逸。
// clean-room 独立实现；只读校验，超 5MB 文件跳过以防大文件阻塞。

import { createHash } from 'node:crypto'
import { readFileSync, realpathSync, statSync } from 'node:fs'
import { isAbsolute, resolve, sep } from 'node:path'
import type { SourceAnchor } from './types'

const MAX_PROVENANCE_FILE_BYTES = 5 * 1024 * 1024

export function computeContentHash(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

export function verifyProvenanceAnchor(allowedRoots: string[], anchor: SourceAnchor): boolean {
  if (!Array.isArray(allowedRoots) || allowedRoots.length === 0) return false
  if (!anchor || typeof anchor !== 'object') return false
  if (typeof anchor.path !== 'string' || anchor.path.trim().length === 0) return false
  if (!Number.isInteger(anchor.line) || anchor.line < 1) return false

  const pathIsAbsolute = isAbsolute(anchor.path)

  for (const root of allowedRoots) {
    if (typeof root !== 'string' || root.trim().length === 0) continue
    const base = resolve(root)
    const file = pathIsAbsolute ? resolve(anchor.path) : resolve(base, anchor.path)
    if (!pathIsAbsolute && !file.startsWith(`${base}${sep}`)) continue

    let realFile: string
    let realBase: string
    try {
      realBase = realpathSync(base)
      realFile = realpathSync(file)
    } catch {
      continue
    }

    if (realFile !== realBase && !realFile.startsWith(`${realBase}${sep}`)) continue

    let size: number
    let isFile: boolean
    try {
      const stat = statSync(realFile)
      isFile = stat.isFile()
      size = stat.size
    } catch {
      continue
    }
    if (!isFile || size > MAX_PROVENANCE_FILE_BYTES) continue

    const targetLine = readLineText(realFile, anchor.line)
    if (targetLine !== null && targetLine.trim().length > 0) return true
  }

  return false
}

export function readLineText(fileAbs: string, line: number): string | null {
  if (typeof fileAbs !== 'string' || fileAbs.length === 0) return null
  if (!Number.isInteger(line) || line < 1) return null
  try {
    const stat = statSync(fileAbs)
    if (!stat.isFile()) return null
    const lines = readFileSync(fileAbs, 'utf8').split(/\r?\n/)
    if (line > lines.length) return null
    const target = lines[line - 1]
    return typeof target === 'string' ? target : null
  } catch {
    return null
  }
}
