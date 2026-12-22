// overlay/custom/__tests__/studio-deps-security-837.test.ts
// 守门：studio 补丁 837（2026-12-23 studio 生产依赖安全收尾，规格 2026-12-22-tech-ledger-refresh-studio-v0848 变更 10）。
// 只读文件、不加载 studio 源码——根测试面在全新检出与持续集成里没有 studio 依赖。studio 树缺席（未克隆环境）时
// 读树的断言整组跳过并说明原因。
import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'fs'
import { resolve } from 'path'

const OVERLAY_ROOT = resolve(__dirname, '../..')
const STUDIO_ROOT = resolve(OVERLAY_ROOT, 'vendor', 'hermes-studio')
const SERIES = resolve(OVERLAY_ROOT, 'patches', 'series')
const PATCH_NAME = '837-studio-deps-protobufjs-semver-override.patch'
const PATCH_837 = resolve(OVERLAY_ROOT, 'patches', PATCH_NAME)

// 837 落下的覆盖声明（npm overrides，选择器带版本限定，不波及别的大版本）与两头的版本、校验和。
// 新值取自源站 dist 元数据（2026-12-23 实测），旧值取自上游 v0.8.48 的锁文件。
const PINS: Record<string, string> = { 'protobufjs@7': '7.6.6', 'semver@7': '7.8.6' }
const OLD: Record<string, { version: string; integrity: string }> = {
  protobufjs: { version: '7.6.5', integrity: 'sha512-/FPD0nUc9jH6rfFjji9IBqOz4pcSE3CsT1m7Ep6Mdb0LxSUMj8hgl6GomOvZzpNpAqqGaXA0P3VSrZLFzIhQrw==' },
  semver: { version: '7.8.5', integrity: 'sha512-Y7/KDsb8LjooZpwaqGyulO6DQlksgCncchHGk+sZIY4SBvUocMBEFH5Ur1fI4dV+Jvl0w6cjvucaIi40puRioA==' },
}
const NEW: Record<string, { version: string; integrity: string }> = {
  protobufjs: { version: '7.6.6', integrity: 'sha512-dYDWdjSl5RNb7SgPxGQcRU+GtvP7s2fpkrY0r432PcOIaZ0/rBcxEZnQN67iJhFuQiVw754JDoPruPCNdGsbjg==' },
  semver: { version: '7.8.6', integrity: 'sha512-9lpSSU4Mly3mrtruwLs1eLK6+gzbzqeBFwRNjIjE+9LuDpWdYctrQlQ3ej1Ilgi7gknpsTRnPoLP8DpCHqHIJw==' },
}
const fields = (which: Record<string, { version: string; integrity: string }>) => [
  ['version', which.protobufjs.version],
  ['resolved', `https://registry.npmjs.org/protobufjs/-/protobufjs-${which.protobufjs.version}.tgz`],
  ['integrity', which.protobufjs.integrity],
  ['version', which.semver.version],
  ['resolved', `https://registry.npmjs.org/semver/-/semver-${which.semver.version}.tgz`],
  ['integrity', which.semver.integrity],
] as const

describe('studio 补丁 837：生产依赖安全收尾', () => {
  const hasTree = existsSync(resolve(STUDIO_ROOT, 'package.json'))
  // 注入清单是「这棵树按哪一版序列注入的」的唯一凭据：清单在（无论成败）就必须带着 837；清单不在＝净基线或未克隆。
  const manifestPath = resolve(OVERLAY_ROOT, '.overlay-injected.json')
  const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : null
  const appliedNames: string[] = (manifest?.patches ?? []).map((p: { name: string }) => p.name)

  it('series 在 818 之后登记 837，补丁文件在位，只改根清单与锁文件两个文件', () => {
    const active = readFileSync(SERIES, 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
    expect(active.filter((p) => p.startsWith('837-'))).toEqual([PATCH_NAME])
    expect(active.indexOf(PATCH_NAME), '837 须排在 818 之后（改同一个 overrides 块）').toBeGreaterThan(active.indexOf('818-studio-follow-redirects-override.patch'))
    expect(existsSync(PATCH_837)).toBe(true)
    const text = readFileSync(PATCH_837, 'utf8')
    const targets = [...text.matchAll(/^diff --git a\/(.+?) b\//gm)].map((m) => m[1])
    expect(targets).toEqual(['package.json', 'package-lock.json'])
  })

  it('根清单那一段：只新增两行带版本限定的覆盖声明，不删任何行', () => {
    const text = readFileSync(PATCH_837, 'utf8')
    const manifestHunk = text.slice(text.indexOf('diff --git a/package.json '), text.indexOf('diff --git a/package-lock.json '))
    const added = [...manifestHunk.matchAll(/^\+\s+"([^"]+)": "([^"]+)",?$/gm)].map((m) => [m[1], m[2]] as const)
    expect(Object.fromEntries(added)).toEqual(PINS)
    expect(added.length, '新增行数').toBe(2)
    expect([...manifestHunk.matchAll(/^-([^-].*)$/gm)], '根清单段不该有删除行').toEqual([])
    // 818 的覆盖声明仍在上下文里：837 接在它后面，说明补丁是在 818 之后的树上生成的
    expect(manifestHunk).toContain(' "follow-redirects": "^1.16.3",')
  })

  it('锁文件那一段：只有两个条目各三个字段（版本、下载地址、校验和）由旧值变新值', () => {
    const text = readFileSync(PATCH_837, 'utf8')
    const lockHunk = text.slice(text.indexOf('diff --git a/package-lock.json '))
    const pick = (mark: string) => [...lockHunk.matchAll(new RegExp(`^\\${mark}\\s+"(version|resolved|integrity)": "(.+)",?$`, 'gm'))].map((m) => [m[1], m[2]] as const)
    expect(pick('-')).toEqual(fields(OLD))
    expect(pick('+')).toEqual(fields(NEW))
    // 除这 12 行外锁文件段没有别的增删行
    const changed = [...lockHunk.matchAll(/^([+-])([^+-].*)$/gm)].filter((m) => !m[2].startsWith('/'))
    expect(changed.length).toBe(12)
  })

  it.skipIf(!hasTree)('树上有注入清单时：清单须带着 837，注入态的覆盖声明、两个条目的版本与校验和都在位', () => {
    expect(manifest, '注入清单缺席').not.toBeNull()
    expect(appliedNames, '注入清单里没有 837——树是按旧序列注入的，先 npm run clean && npm run inject').toContain(PATCH_NAME)
    const manifestJson = JSON.parse(readFileSync(resolve(STUDIO_ROOT, 'package.json'), 'utf8')) as { overrides?: Record<string, string> }
    for (const [selector, version] of Object.entries(PINS)) {
      expect(manifestJson.overrides?.[selector], `${selector} 未写入注入态根清单`).toBe(version)
    }
    // 818 的声明不受影响
    expect(manifestJson.overrides?.['follow-redirects']).toBe('^1.16.3')
    const lock = JSON.parse(readFileSync(resolve(STUDIO_ROOT, 'package-lock.json'), 'utf8')) as {
      packages: Record<string, { version?: string; integrity?: string; resolved?: string; dependencies?: Record<string, string> }>
    }
    for (const name of ['protobufjs', 'semver'] as const) {
      const entry = lock.packages[`node_modules/${name}`]
      expect(entry?.version, `${name} 的锁文件版本`).toBe(NEW[name].version)
      expect(entry?.resolved).toBe(`https://registry.npmjs.org/${name}/-/${name}-${NEW[name].version}.tgz`)
      expect(entry?.integrity, `${name} 的校验和须等于源站 dist.integrity`).toBe(NEW[name].integrity)
    }
    // 生产树里这两个包只有顶层提升的一份，没有嵌套的旧版本残留
    expect(Object.keys(lock.packages).filter((k) => k !== `node_modules/protobufjs` && k.endsWith('/node_modules/protobufjs'))).toEqual([])
    expect(Object.keys(lock.packages).filter((k) => k !== 'node_modules/semver' && k.endsWith('/node_modules/semver'))).toEqual([])
    // 两条引入路径的声明范围仍被钉值满足
    expect(lock.packages['node_modules/@larksuiteoapi/node-sdk']?.dependencies?.protobufjs).toMatch(/^\^?7\./)
    expect(lock.packages['node_modules/sharp']?.dependencies?.semver).toMatch(/^\^?7\./)
  })

  it.skipIf(!hasTree || manifest !== null)('净基线（未注入、无清单）上没有 837 的覆盖声明——有则是有人绕过补丁通道直接改了 vendor', () => {
    const manifestJson = JSON.parse(readFileSync(resolve(STUDIO_ROOT, 'package.json'), 'utf8')) as { overrides?: Record<string, string> }
    for (const selector of Object.keys(PINS)) {
      expect(manifestJson.overrides?.[selector] ?? null, `净基线上已有 ${selector}`).toBeNull()
    }
  })
})
