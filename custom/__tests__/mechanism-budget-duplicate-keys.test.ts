// 守门：governance-lint.mjs 的 JSON 重复键检测（2026-12-08 批三复活批，规格
// 2026-12-08-dormant-guards-revive 变更 4）。背景：config/mechanism-budget.json 的
// 2026-11-28 条目曾与同键条目撞成重复 at/delta 键，JSON.parse 静默取后者，整段
// spec-archive 退役记录丢失（12-06 修数据时才发现，12-08 补回）。检测器必须能在
// JSON.parse 无感的输入上抓出重复键。
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { findDuplicateJsonKeys } from '../../scripts/governance-lint.mjs'

const root = resolve(__dirname, '../..')

describe('findDuplicateJsonKeys', () => {
  it('同层重复键即报，带行号与首次出现行；不同层同键名不误报', () => {
    const text = [
      '{',
      '  "changes": [',
      '    { "at": "2026-11-28", "delta": "-1 scripts" },',
      '    { "at": "2026-11-28", "delta": "+0 scripts", "delta": "重复键" }',
      '  ]',
      '}',
    ].join('\n')
    const problems = findDuplicateJsonKeys(text, 'fixture.json')
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain('fixture.json:4')
    expect(problems[0]).toContain('重复键 "delta"')
    expect(problems[0]).toContain('首次出现于第 4 行')
  })

  it('还原事故现场：2026-11-28 双 delta 形态（退役记录被静默吞掉的那种）必被抓', () => {
    // 事故原型：同一对象里先写 spec-archive 退役段的 delta/reason/pairedRemovals，
    // 又写德勤段的 delta/reason——JSON.parse 后前者整段消失。
    const text = JSON.stringify({ changes: [{ at: 'x' }] }).replace(
      '"at":"x"',
      '"at":"2026-11-28","delta":"-1 scripts（spec-archive 退役）","delta":"+0 scripts（德勤批）"',
    )
    const problems = findDuplicateJsonKeys(text)
    expect(problems.some((p) => p.includes('重复键 "delta"'))).toBe(true)
  })

  it('嵌套对象与数组深层重复键也抓；转义与 unicode 键不误报', () => {
    const nested = '{ "a": { "b": [ { "k": 1, "k": 2 } ] }, "s": "}{[\\"]" }'
    const problems = findDuplicateJsonKeys(nested)
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain('重复键 "k"')
    expect(findDuplicateJsonKeys('{ "a\\u0041": 1, "aB": 2 }')).toEqual([])
  })

  it('干净 JSON 与非法 JSON 都不误报（非法 JSON 由 JSON.parse 路径报错）', () => {
    expect(findDuplicateJsonKeys('{"a":1,"b":{"c":[1,2,null,true,false,"x,y}"]}}')).toEqual([])
    expect(findDuplicateJsonKeys('not json at all')).toEqual([])
    expect(findDuplicateJsonKeys('{"a":1,')).toEqual([])
  })

  it('真实机制预算文件无重复键（2026-11-28 spec-archive 记录补回后仍须唯一）', () => {
    const text = readFileSync(resolve(root, 'config/mechanism-budget.json'), 'utf8')
    expect(findDuplicateJsonKeys(text, 'config/mechanism-budget.json')).toEqual([])
  })
})
