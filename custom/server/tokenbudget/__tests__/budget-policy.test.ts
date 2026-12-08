// 预算策略（残余项⑤）守门：策略解析、纯判定、状态动作与阻断开关。
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  _resetBudgetCacheForTests,
  BudgetPolicyFileError,
  budgetBlocked,
  budgetStatus,
  evaluateBudget,
  listBudgetPolicies,
  removeBudgetPolicy,
  resolveBudgetPolicy,
  setBudgetPolicy,
} from '../budget-policy'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'budget-policy-'))
  process.env.BUDGET_POLICY_FILE = join(dir, 'policies.json')
  process.env.RUN_MANIFEST_DIR = join(dir, 'manifests')
  process.env.HERMES_TRACES_DIR = join(dir, 'traces')
  delete process.env.HERMES_BUDGET_ENFORCE
  _resetBudgetCacheForTests()
})

afterEach(() => {
  delete process.env.BUDGET_POLICY_FILE
  delete process.env.RUN_MANIFEST_DIR
  delete process.env.HERMES_TRACES_DIR
  delete process.env.HERMES_BUDGET_ENFORCE
  _resetBudgetCacheForTests()
  rmSync(dir, { recursive: true, force: true })
})

describe('策略存取与解析', () => {
  it('用户级优先于 profile 级；同键覆盖；可删除', () => {
    setBudgetPolicy({ userId: 'u1', dailyUsd: 10, action: 'warn' })
    setBudgetPolicy({ profileId: 'p1', dailyUsd: 5, action: 'block' })
    expect(resolveBudgetPolicy('u1', 'p1')).toMatchObject({ userId: 'u1', dailyUsd: 10, action: 'warn' })
    expect(resolveBudgetPolicy('u2', 'p1')).toMatchObject({ profileId: 'p1', action: 'block' })
    setBudgetPolicy({ userId: 'u1', dailyUsd: 20, action: 'block' })
    expect(listBudgetPolicies().filter((p) => p.userId === 'u1')).toHaveLength(1)
    expect(resolveBudgetPolicy('u1')?.dailyUsd).toBe(20)
    expect(removeBudgetPolicy({ userId: 'u1' })).toBe(true)
    expect(resolveBudgetPolicy('u1')).toBeNull()
    expect(removeBudgetPolicy({ userId: 'nope' })).toBe(false)
  })

  it('非法策略拒绝', () => {
    expect(() => setBudgetPolicy({ userId: 'u1', dailyUsd: -1, action: 'block' })).toThrow()
    expect(() => setBudgetPolicy({ dailyUsd: 1, action: 'block' } as never)).toThrow()
  })
})

describe('evaluateBudget 与状态', () => {
  it('纯判定：达到/超过限额触发动作，无限额放行', () => {
    expect(evaluateBudget(5, 10, 'block')).toEqual({ exceeded: false, action: 'allow' })
    expect(evaluateBudget(10, 10, 'block')).toEqual({ exceeded: true, action: 'block' })
    expect(evaluateBudget(11, 10, 'downgrade')).toEqual({ exceeded: true, action: 'downgrade' })
    expect(evaluateBudget(100, null, 'block')).toEqual({ exceeded: false, action: 'allow' })
  })

  it('限额 0 且当日无支出 → 已超限；enforce 开启才阻断', () => {
    setBudgetPolicy({ userId: 'u1', dailyUsd: 0, action: 'block' })
    const status = budgetStatus({ userId: 'u1' })
    expect(status).toMatchObject({ spentUsd: 0, limitUsd: 0, action: 'block', enforce: false })
    expect(status.note).toContain('已达/超过')
    expect(budgetBlocked({ userId: 'u1' })).toBe(false)
    process.env.HERMES_BUDGET_ENFORCE = '1'
    expect(budgetBlocked({ userId: 'u1' })).toBe(true)
  })

  it('未配置策略 → allow 且 note 说明只观测', () => {
    const status = budgetStatus({ userId: 'ghost' })
    expect(status).toMatchObject({ action: 'allow', limitUsd: null })
    expect(status.note).toContain('未配置')
  })
})

// 2026-12-08 批二：「文件坏了」与「没配策略」必须可区分——空表会被当成没配策略，
// 管理端下一次写入会把损坏文件覆盖成只剩一条策略。
describe('策略文件损坏（BudgetPolicyFileError）', () => {
  const corrupt = (content: string) => writeFileSync(process.env.BUDGET_POLICY_FILE!, content)

  it('文件不存在返回空表（不是损坏）', () => {
    expect(listBudgetPolicies()).toEqual([])
    expect(resolveBudgetPolicy('u1')).toBeNull()
  })

  it('JSON 解析不了 → 读面抛 BudgetPolicyFileError（带路径与原因）', () => {
    corrupt('{ not json')
    for (const read of [
      () => listBudgetPolicies(),
      () => resolveBudgetPolicy('u1'),
      () => budgetStatus({ userId: 'u1' }),
    ]) {
      try {
        read()
        expect.unreachable('损坏文件应抛 BudgetPolicyFileError')
      } catch (e) {
        expect(e).toBeInstanceOf(BudgetPolicyFileError)
        expect((e as BudgetPolicyFileError).file).toBe(process.env.BUDGET_POLICY_FILE)
        expect((e as Error).message).toContain('预算策略文件损坏')
      }
    }
  })

  it('顶层 policies 不是数组 → 同样抛（不当成空表）', () => {
    corrupt(JSON.stringify({ version: 1, policies: 'oops' }))
    expect(() => listBudgetPolicies()).toThrow(BudgetPolicyFileError)
    corrupt(JSON.stringify({ version: 1 }))
    expect(() => listBudgetPolicies()).toThrow(BudgetPolicyFileError)
  })

  it('数组内不合法条目照旧过滤（单条坏不拖垮整表）', () => {
    corrupt(JSON.stringify({ version: 1, policies: [{ userId: 'u1', dailyUsd: 5, action: 'warn' }, { bogus: true }] }))
    expect(listBudgetPolicies()).toEqual([{ userId: 'u1', dailyUsd: 5, action: 'warn' }])
  })

  it('损坏时 setBudgetPolicy/removeBudgetPolicy 抛错且不写文件（字节前后一致）', () => {
    corrupt('{ broken !!!')
    const before = readFileSync(process.env.BUDGET_POLICY_FILE!, 'utf8')
    expect(() => setBudgetPolicy({ userId: 'u1', dailyUsd: 10, action: 'block' })).toThrow(BudgetPolicyFileError)
    expect(() => removeBudgetPolicy({ userId: 'u1' })).toThrow(BudgetPolicyFileError)
    expect(readFileSync(process.env.BUDGET_POLICY_FILE!, 'utf8')).toBe(before)
  })
})
