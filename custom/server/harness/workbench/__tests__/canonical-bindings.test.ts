// 工作台正本绑定守门（Task 6，2026-12-02 会话摩擦演进轮）：
// 1. 带 canonicalBindings 的 createProposal 存取往返字段逐字相等（提案状态 draft）；
// 2. 不带时行为与改动前一致（提案无该键）；
// 3. 工作台本地 CanonicalBinding 与 friction/types.ts 的同名类型逐字对齐
//    （工作台域不 import friction 域，形状一致性由本测试锁定）。
// store 隔离走 HARNESS2_STORE env（store.ts 的既有测试手段），HERMES_HOME 用临时目录，不触真实仓库。
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { CanonicalBinding as FrictionCanonicalBinding } from '../../../friction/types'
import { _useStoreFileForTests, readStore } from '../store'
import { createProposal } from '../service'
import type { CanonicalBinding } from '../types'

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'harness2-canonical-'))
  process.env.HERMES_HOME = join(dir, 'home')
  _useStoreFileForTests(join(dir, 'workbench', 'workbench.json'))
  delete process.env.HARNESS2_APPLY
  mkdirSync(join(process.env.HERMES_HOME, 'profiles/p1'), { recursive: true })
  writeFileSync(join(process.env.HERMES_HOME, 'profiles/p1/SOUL.md'), '# SOUL\nold persona\n')
})

afterEach(() => {
  for (const k of ['HERMES_HOME', 'HARNESS2_STORE', 'HARNESS2_APPLY']) delete process.env[k]
  rmSync(dir, { recursive: true, force: true })
})

const bindings: CanonicalBinding[] = [
  {
    runtimePath: 'profiles/p1/SOUL.md',
    canonicalPath: 'team/profiles/p1/SOUL.md',
    patchRef: 'friction-patch:c-agent-1',
    baseDigest: null,
  },
]

describe('canonicalBindings 存取往返', () => {
  it('带 canonicalBindings 的 createProposal 保存并原样读回，提案状态 draft', async () => {
    const view = await createProposal({
      title: '[摩擦] 追加摩擦改进块',
      hypothesis: '仅适用于 worker-coder 档案的代码修复会话',
      surfaceKey: 'system_prompt',
      targetPath: 'profiles/p1/SOUL.md',
      variants: [{ label: '摩擦候选 c-agent-1', content: '# SOUL\nold persona\n\n## 会话摩擦改进（候选）\n' }],
      canonicalBindings: bindings,
      createdBy: 'aistudio-friction',
    })
    expect(view.status).toBe('draft')
    expect(view.canonicalBindings).toEqual(bindings)
    // store JSON 落盘后再读回（往返，不是只看返回视图）
    const stored = readStore().proposals.find((p) => p.id === view.id)
    expect(stored?.status).toBe('draft')
    expect(stored?.canonicalBindings).toEqual(bindings)
    expect(stored?.canonicalBindings?.[0]?.runtimePath).toBe('profiles/p1/SOUL.md')
    expect(stored?.canonicalBindings?.[0]?.canonicalPath).toBe('team/profiles/p1/SOUL.md')
    expect(stored?.canonicalBindings?.[0]?.patchRef).toBe('friction-patch:c-agent-1')
    expect(stored?.canonicalBindings?.[0]?.baseDigest).toBeNull()
  })

  it('baseDigest 非 null 同样逐字往返', async () => {
    const withDigest: CanonicalBinding[] = [{ ...bindings[0]!, baseDigest: 'deadbeef' }]
    const view = await createProposal({
      title: '[摩擦] 摘要绑定',
      hypothesis: 'baseDigest 往返',
      surfaceKey: 'system_prompt',
      targetPath: 'profiles/p1/SOUL.md',
      variants: [{ label: '摩擦候选 c2', content: '# SOUL\nold persona\n\nother\n' }],
      canonicalBindings: withDigest,
      createdBy: 'aistudio-friction',
    })
    const stored = readStore().proposals.find((p) => p.id === view.id)
    expect(stored?.canonicalBindings).toEqual(withDigest)
  })

  it('不带 canonicalBindings 时行为与改动前一致（提案无该键）', async () => {
    const view = await createProposal({
      title: '普通提案',
      hypothesis: '与摩擦链无关',
      surfaceKey: 'system_prompt',
      targetPath: 'profiles/p1/SOUL.md',
      variants: [{ label: '普通候选', content: '# SOUL\nold persona\n\nother\n' }],
    })
    expect('canonicalBindings' in view).toBe(false)
    const stored = readStore().proposals.find((p) => p.id === view.id)
    expect(stored != null && !('canonicalBindings' in stored)).toBe(true)
  })
})

describe('跨域形状对齐', () => {
  it('工作台本地 CanonicalBinding 与 friction/types.ts 逐字对齐（键序一致）', () => {
    // 编译期：friction 形状的值可直接赋给工作台形状（字段名与可选性一致，反之亦然）
    const frictionTyped: FrictionCanonicalBinding = bindings[0]!
    const workbenchTyped: CanonicalBinding = frictionTyped
    const backTyped: FrictionCanonicalBinding = workbenchTyped
    // 运行期：键集合与顺序逐字一致（类型形状漂移时此处 FAIL）
    expect(Object.keys(bindings[0]!)).toEqual(['runtimePath', 'canonicalPath', 'patchRef', 'baseDigest'])
    expect(Object.keys(workbenchTyped)).toEqual(Object.keys(backTyped))
  })
})
