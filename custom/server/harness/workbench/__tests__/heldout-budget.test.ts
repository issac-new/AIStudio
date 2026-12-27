// 守门：留出集尝试额度的两处缺陷（2026-12-27 吸收 L063，METR 调研 M11）。
// 坏样本一：请求体里自报的 actor 优先于登录身份——换个字符串就重置每人的三次尝试额度，
//          或把操作记到别人名下。
// 坏样本二：带基线的一次调用扣两格，却不先看余量——只剩一格时候选那一格先被扣掉，
//          再因基线没额度而报错，额度白扣。
// 一次调用占两格的整单预检走 HTTP 全链，见 workbench-http.test.ts 的「L063 留出集预算」。
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { actorOf } from '../controller'
import {
  MAX_ATTEMPTS_PER_ACTOR, _useStoreDirForTests, attemptsLeftFor, createSet, listSets, scoreSet,
} from '../../../heldout/held-out-store'

let dir = ''
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'heldout-budget-'))
  _useStoreDirForTests(dir)
})
afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

type Ctx = { state?: unknown }

describe('工作台调用方身份只认登录身份', () => {
  it('已登录：请求体里的 actor 不能覆盖登录用户名', () => {
    const ctx: Ctx = { state: { user: { id: 7, username: 'alice', role: 'user' } } }
    expect(actorOf(ctx, { actor: 'mallory' })).toBe('alice')
    expect(actorOf(ctx, {})).toBe('alice')
  })

  it('登录用户只有 name 字段时也认；用户名为空串不算登录身份', () => {
    expect(actorOf({ state: { user: { name: 'bob' } } }, { actor: 'mallory' })).toBe('bob')
    expect(actorOf({ state: { user: { username: '' } } }, { actor: 'carol' })).toBe('carol')
  })

  it('没有登录身份（未启用登录的单用户部署）：退回请求体的 actor，再退回 operator', () => {
    expect(actorOf({}, { actor: ' dave ' })).toBe('dave')
    expect(actorOf({ state: {} }, { actor: '' })).toBe('operator')
    expect(actorOf({}, {})).toBe('operator')
  })
})

describe('留出集剩余额度查询', () => {
  const answers = [{ index: 0, answer: 'a1' }]
  function seed() {
    const r = createSet({ name: '额度', items: [{ prompt: 'q1', expected: 'a1' }] }, 'reviewer')
    if (!r.ok) throw new Error(JSON.stringify(r))
    return r.meta.id
  }

  it('题库不存在返回 null；新题库满额', () => {
    expect(attemptsLeftFor('held-nope', 'alice')).toBeNull()
    expect(attemptsLeftFor(seed(), 'alice')).toBe(MAX_ATTEMPTS_PER_ACTOR)
  })

  it('按调用方分别计，评分一次减一；查询本身不记账', () => {
    const setId = seed()
    expect(scoreSet(setId, answers, 'alice').ok).toBe(true)
    expect(attemptsLeftFor(setId, 'alice')).toBe(MAX_ATTEMPTS_PER_ACTOR - 1)
    expect(attemptsLeftFor(setId, 'bob')).toBe(MAX_ATTEMPTS_PER_ACTOR)
    for (let i = 0; i < 5; i++) expect(attemptsLeftFor(setId, 'alice')).toBe(MAX_ATTEMPTS_PER_ACTOR - 1)
    expect(listSets()[0].attemptCount).toBe(1)
  })
})
