// @vitest-environment node
// CUA 源码目录解析守门：显式 env 优先；无 env 时找到含 broker-server.js 的目录。
import { describe, it, expect } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cuaSourceDir, cuaModulePath } from '../source'

describe('cuaSourceDir', () => {
  it('显式 ZCODE_CUA_SOURCE_ROOT 优先（packages/zcode-cua）', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cua-source-'))
    mkdirSync(join(dir, 'packages', 'zcode-cua'), { recursive: true })
    writeFileSync(join(dir, 'packages', 'zcode-cua', 'broker-server.js'), '')
    const before = process.env.ZCODE_CUA_SOURCE_ROOT
    process.env.ZCODE_CUA_SOURCE_ROOT = dir
    try {
      expect(cuaSourceDir()).toBe(join(dir, 'packages', 'zcode-cua'))
      expect(cuaModulePath('broker.js')).toBe(join(dir, 'packages', 'zcode-cua', 'broker.js'))
    } finally {
      if (before === undefined) delete process.env.ZCODE_CUA_SOURCE_ROOT
      else process.env.ZCODE_CUA_SOURCE_ROOT = before
    }
  })

  it('无 env 时解析到含 broker-server.js 的目录（vendor 或 upstream）', () => {
    const before = process.env.ZCODE_CUA_SOURCE_ROOT
    delete process.env.ZCODE_CUA_SOURCE_ROOT
    try {
      expect(existsSync(join(cuaSourceDir(), 'broker-server.js'))).toBe(true)
    } finally {
      if (before !== undefined) process.env.ZCODE_CUA_SOURCE_ROOT = before
    }
  })
})
