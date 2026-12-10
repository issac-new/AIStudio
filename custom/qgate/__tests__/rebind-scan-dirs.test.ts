// custom/qgate/__tests__/rebind-scan-dirs.test.ts
// 批三变更 5（规格 2026-12-10-retro-batch3-release-governance）：intent --revise 哈希重绑的
// 扫描面守门。此前只扫项目侧 .qgate/gates 扁平一层，而引用 taskIntent 登记的两个真门
// （L0.scope-check、L0.intent-drift）都在 built-in gate-packs——重绑对它们失效，登记一变
// 即双门恒 FAIL intent-file-modified 且命令自救无门。本测试锁：扫描面必须包含 built-in
// 侧（按真实 gate-packs 断言），不得静默退回项目侧。只读断言，不改任何门文件。
import { describe, expect, it } from 'vitest'
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { rebindScanDirs, builtinPacksRoot } from '../src/core/loader'

describe('intent 重绑扫描面（变更 5）', () => {
  it('项目侧 gates 在位 → 第一项是项目侧（tag 空）', () => {
    const fx = mkdtempSync(join(tmpdir(), 'rebind-scan-'))
    try {
      mkdirSync(join(fx, 'gates'))
      writeFileSync(join(fx, 'gates', 'a.yaml'), 'x\n')
      const dirs = rebindScanDirs(fx)
      expect(dirs.length).toBeGreaterThan(0)
      expect(dirs[0].dir).toBe(join(fx, 'gates'))
      expect(dirs[0].tag).toBe('')
    } finally { rmSync(fx, { recursive: true, force: true }) }
  })

  it('built-in gate-packs 逐 pack 入扫描面：l0 侧在列且含两个 taskIntent 真门（审计缺口关闭）', () => {
    const dirs = rebindScanDirs(join(tmpdir(), 'no-such-qgate'))
    const packsRoot = builtinPacksRoot()
    expect(existsSync(packsRoot), 'built-in packs 根在位').toBe(true)
    const l0 = dirs.find((d) => d.tag === 'l0/')
    expect(l0, 'l0 pack 的 gates 目录在扫描面').toBeDefined()
    expect(existsSync(join(l0!.dir, 'scope-check.yaml')), 'L0.scope-check 在扫描目录').toBe(true)
    expect(existsSync(join(l0!.dir, 'intent-drift.yaml')), 'L0.intent-drift 在扫描目录').toBe(true)
    // 每个 pack 目录都带 <pack>/ 前缀 tag——重绑回执可追溯到 built-in 侧
    for (const d of dirs) {
      if (d.tag !== '') expect(d.tag.endsWith('/'), `tag 形如 <pack>/：${d.tag}`).toBe(true)
    }
  })

  it('项目侧缺席时扫描面仍含 built-in 侧（重绑不因项目无 gates 而失效）', () => {
    const dirs = rebindScanDirs(join(tmpdir(), 'no-such-qgate-2'))
    expect(dirs.some((d) => d.tag === 'l0/')).toBe(true)
  })
})
