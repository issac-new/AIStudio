// L064 S3：共享池权限与可见性纯函数属性测试（PBT）。
// 契约来源：pool.ts 头注与函数实现、types.ts 类型契约、L058 可见性设计（非属主只看 sharedText，跨团队不越权）。
import { describe, expect, it } from 'vitest'
import { canUseTeamKey, filterByVisibility, viewerContextOf } from '../pool'
import { CONTEXT_KINDS, type ContextItem, type ContextKind, type ViewerContext, type VisibilityScope } from '../types'
import {
  arrayOf,
  bool,
  forAll,
  int,
  pick,
  PropertyCounterexampleError,
  record,
  string,
  tuple,
  type Gen,
} from '../../testing/property-check'

const RUNS = 300

// 团队 key 池刻意保持小规模且混入空白/未 trim 形态，提高跨团队碰撞与边界命中率。
const TEAM_NAMES = ['team-a', 'team-b', 'team-c', 'team-x']
const USER_IDS = ['user-a', 'user-b', 'user-c']
const ITEM_IDS = ['id-01', 'id-02', 'id-03', 'id-04', 'id-05', 'id-06', 'id-07', 'id-08', 'id-09', 'id-10', 'id-11', 'id-12']
const TIMESTAMPS = [
  '2026-12-20T00:00:00.000Z',
  '2026-12-21T00:00:00.000Z',
  '2026-12-22T00:00:00.000Z',
  '2026-12-22T01:00:00.000Z',
  '2026-12-23T00:00:00.000Z',
]
// 私有原文永不为空，便于断言非属主在 sharedText 为空时 text 为空串而非回退私有原文。
const PRIVATE_TEXTS = ['私密原文 alpha', '私密原文 beta', '机密笔记 gamma', '私有记录 delta']

const itemTeamKeyGen: Gen<string | null> = pick<string | null>(['team-a', 'team-b', 'team-c', 'team-x', null, '', ' team-a '])

const itemGen: Gen<ContextItem> = record({
  id: pick(ITEM_IDS),
  kind: pick<ContextKind>(CONTEXT_KINDS),
  text: pick(PRIVATE_TEXTS),
  sharedText: pick<string | null>([null, '', '共享结论 alpha', '共享结论 beta', '团队公开摘要', '普通共享文本']),
  ownerUserId: pick(USER_IDS),
  visibility: pick(['private', 'shared'] as const),
  teamKey: itemTeamKeyGen,
  sourceRef: pick(['sess-1', 'sess-2', 'src-a']),
  contentHash: pick(['hash-1', 'hash-2']),
  lineageKey: pick(['lin-1', 'lin-2']),
  subjectKey: pick<string | null>([null, '主题甲', '13812345678']),
  value: pick<string | null>([null, '取值甲', '13812345678', 'alice@example.com']),
  ownerTag: pick<string | null>([null, '标签甲', 'bob@example.com']),
  revision: int(1, 5),
  createdAt: pick(TIMESTAMPS),
  updatedAt: pick(TIMESTAMPS),
  sharedAt: pick<string | null>([null, '2026-12-20T00:00:00.000Z']),
  sharedBy: pick<string | null>([null, 'user-a']),
  unsharedAt: pick<string | null>([null, '2026-12-21T00:00:00.000Z']),
})

const viewerGen: Gen<ViewerContext> = record({
  userId: pick(USER_IDS),
  role: pick(['user', 'admin', 'super_admin']),
  isSuperAdmin: bool(),
  teamKeys: arrayOf(pick(TEAM_NAMES), { minLen: 0, maxLen: 5 }),
  allTeams: bool(),
})

const scopeGen: Gen<VisibilityScope> = pick<string>(['mine', 'team', 'all', '', 'ALL', 'everyone', 'TEAM']) as Gen<VisibilityScope>

const optsGen = record({
  q: pick(['', '共享', 'alpha', '团队', '私密原文', '不存在的词']),
  teamKey: pick<string | undefined>([undefined, '', 'team-a', 'team-b', 'team-x', ' team-a ']),
  limit: pick<number | undefined>([undefined, 0, 1, 3, -10, 7.8, 50, 200, 500, 1e9, NaN, Infinity, -Infinity]),
})

/** 跨团队与私有可见性隔离不变量：private 仅属主可见；非属主的 shared 必须属于 viewer 可见团队且 teamKey 非 null。 */
function violatesIsolation(r: ContextItem, viewer: ViewerContext): boolean {
  if (r.visibility === 'private') return r.ownerUserId !== viewer.userId
  if (r.ownerUserId !== viewer.userId) {
    return r.teamKey === null || (!viewer.allTeams && !viewer.teamKeys.includes(r.teamKey))
  }
  return false
}

/** 输入改写为唯一 id，避免重复 id 下「未通过可见性筛的项不占 seenIds」影响归属对齐。 */
function withUniqueIds(items: readonly ContextItem[]): ContextItem[] {
  return items.map((item, idx) => ({ ...item, id: `uid-${idx}` }))
}

describe('canUseTeamKey 属性测试', () => {
  it('显式非 active 登录用户在任意 role（含 super_admin）、profiles、localOperator 下一律拒绝', () => {
    const userGen = record({
      role: pick(['super_admin', 'admin', 'user', 'member', '']),
      profiles: arrayOf(string({ minLen: 0, maxLen: 10, alphabet: 'team-abx ' }), { minLen: 0, maxLen: 5 }),
      status: pick(['disabled', 'suspended', 'banned', 'inactive', '', 'ACTIVE', 'Active']),
    })
    const gen = tuple(userGen, string({ minLen: 0, maxLen: 12, alphabet: 'team-abx \t\n' }), bool())
    forAll(gen, ([user, teamKey, localOperator]) => {
      expect(canUseTeamKey(user, teamKey, localOperator)).toBe(false)
    }, { runs: RUNS })
  })

  it('空白/全空格 teamKey 对任意主体一律 false', () => {
    const userGen = pick<unknown>([
      null,
      undefined,
      { role: 'super_admin', status: 'active' },
      { role: 'super_admin' },
      { role: 'user', status: 'active', profiles: ['team-a', ''] },
    ])
    const gen = tuple(userGen, string({ minLen: 0, maxLen: 10, alphabet: ' \t\n' }), bool())
    forAll(gen, ([user, teamKey, localOperator]) => {
      expect(canUseTeamKey(user as { role?: string; profiles?: string[]; status?: string } | null | undefined, teamKey, localOperator)).toBe(false)
    }, { runs: RUNS })
  })

  it('localOperator 绝不给已登录普通用户跨团队通行证；普通用户 true 当且仅当 trim 后 key 在 profiles 内', () => {
    const userGen = record({
      role: pick(['admin', 'user', 'member', '']),
      profiles: arrayOf(pick(TEAM_NAMES), { minLen: 0, maxLen: 4 }),
      status: pick<string | undefined>([undefined, 'active']),
    })
    const gen = tuple(userGen, pick(['team-a', 'team-b', 'team-x', ' team-a ', '', '   ']), bool())
    forAll(gen, ([user, teamKey, localOperator]) => {
      const got = canUseTeamKey(user, teamKey, localOperator)
      const expected = teamKey.trim().length > 0 && user.profiles.includes(teamKey.trim())
      expect(got).toBe(expected)
      if (!user.profiles.includes(teamKey.trim())) {
        expect(canUseTeamKey(user, teamKey, true)).toBe(false)
      }
    }, { runs: RUNS })
  })

  it('无登录用户时仅在 key 非空白且显式 localOperator 为 true 时放行（不受环境变量干扰）', () => {
    const gen = tuple(pick<null | undefined>([null, undefined]), pick(['team-a', '', '  ', ' team-x ']), bool())
    forAll(gen, ([user, teamKey, localOperator]) => {
      expect(canUseTeamKey(user, teamKey, localOperator)).toBe(teamKey.trim().length > 0 && localOperator === true)
    }, { runs: RUNS })
  })
})

describe('viewerContextOf 属性测试', () => {
  it('allTeams 只在超管在役或无登录且 localOperator 为 true 时成立；非 active 超管不当超管也无 allTeams', () => {
    const concreteUserGen = record({
      id: int(1, 99),
      username: pick(['u']),
      role: pick<unknown>(['super_admin', 'admin', 'user', undefined]),
      status: pick<string | undefined>([undefined, 'active', 'disabled', 'suspended', 'banned', '']),
      profiles: arrayOf(pick<unknown>(['team-a', 'team-b', '', '  ', 123, null, true]), { minLen: 0, maxLen: 5 }),
    })
    const presenceGen = pick(['null', 'undefined', 'present'] as const)
    const gen = tuple(presenceGen, concreteUserGen, bool())
    const actor = { id: 'actor-1', username: 'actor', role: 'user' }

    forAll(gen, ([presence, baseUser, localOperator]) => {
      const user = presence === 'null' ? null : presence === 'undefined' ? undefined : baseUser
      const v = viewerContextOf(user, actor, localOperator)
      const expectedSuperAdmin = Boolean(user) && user?.role === 'super_admin' && (user?.status === undefined || user?.status === 'active')
      expect(v.isSuperAdmin).toBe(expectedSuperAdmin)
      expect(v.allTeams).toBe(expectedSuperAdmin || (!user && localOperator))
      expect(v.userId).toBe(actor.id)
      for (const k of v.teamKeys) {
        expect(typeof k).toBe('string')
        expect(k.trim().length).toBeGreaterThan(0)
      }
      if (user?.role === 'super_admin' && user.status !== undefined && user.status !== 'active') {
        expect(v.isSuperAdmin).toBe(false)
        expect(v.allTeams).toBe(false)
      }
      if (user && !expectedSuperAdmin) {
        expect(v.allTeams).toBe(false)
      }
    }, { runs: RUNS })
  })
})

describe('filterByVisibility 属性测试', () => {
  it('跨团队与私有可见性硬边界在任意 scope（含非法字符串）、q、teamKey、limit 下均成立', () => {
    const gen = tuple(arrayOf(itemGen, { minLen: 0, maxLen: 30 }), viewerGen, scopeGen, optsGen)
    forAll(gen, ([items, viewer, scope, opts]) => {
      const out = filterByVisibility(items, viewer, scope, opts)
      for (const r of out) {
        expect(violatesIsolation(r, viewer)).toBe(false)
        if (typeof opts.teamKey === 'string' && opts.teamKey.length > 0) {
          expect(r.teamKey).toBe(opts.teamKey)
        }
        if (scope === 'mine') {
          expect(r.ownerUserId).toBe(viewer.userId)
        } else if (scope === 'team') {
          expect(r.visibility).toBe('shared')
          expect(r.teamKey).not.toBeNull()
          expect(viewer.allTeams || viewer.teamKeys.includes(r.teamKey as string)).toBe(true)
        }
      }
    }, { runs: RUNS })
  })

  it('非属主 text 恒等于 sharedText ?? 空串（绝不回退私有原文），属主本人恒见原文', () => {
    const gen = tuple(arrayOf(itemGen, { minLen: 0, maxLen: 30 }), viewerGen, scopeGen, optsGen)
    forAll(gen, ([rawItems, viewer, scope, opts]) => {
      const items = withUniqueIds(rawItems)
      const byId = new Map(items.map((it) => [it.id, it]))
      const out = filterByVisibility(items, viewer, scope, opts)
      for (const r of out) {
        const src = byId.get(r.id)
        expect(src).toBeDefined()
        if (!src) continue
        if (src.ownerUserId === viewer.userId) {
          expect(r.text).toBe(src.text)
        } else {
          expect(r.text).toBe(src.sharedText ?? '')
          if (src.sharedText === null) {
            expect(r.text).toBe('')
            expect(r.text).not.toBe(src.text)
          }
          // 附带验证：元数据中的手机号/邮箱明文也不直接透出给非属主
          expect(r.value ?? '').not.toContain('13812345678')
          expect(r.ownerTag ?? '').not.toContain('bob@example.com')
        }
      }
      // 查询串只命中私有原文时，非属主条目只能凭 sharedText 命中，不得借私有原文命中 q
      if ((opts.q ?? '').trim() === '私密原文') {
        for (const r of out) {
          if (r.ownerUserId !== viewer.userId) {
            expect(r.text).toContain('私密原文')
          }
        }
      }
    }, { runs: RUNS })
  })

  it('返回项 id 两两不同、按 updatedAt 降序与 id 升序排列、长度受 limit 与 200 上界约束', () => {
    const gen = tuple(arrayOf(itemGen, { minLen: 0, maxLen: 35 }), viewerGen, scopeGen, optsGen)
    const cmp = (a: ContextItem, b: ContextItem): number =>
      b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id)
    forAll(gen, ([items, viewer, scope, opts]) => {
      const out = filterByVisibility(items, viewer, scope, opts)
      const ids = out.map((i) => i.id)
      expect(new Set(ids).size).toBe(ids.length)
      for (let i = 0; i + 1 < out.length; i++) {
        expect(cmp(out[i], out[i + 1])).toBeLessThanOrEqual(0)
      }
      const rawLimit = opts.limit
      const expectedLimit = rawLimit === undefined || !Number.isFinite(rawLimit)
        ? 50
        : Math.min(200, Math.max(1, Math.floor(rawLimit)))
      expect(out.length).toBeLessThanOrEqual(200)
      expect(out.length).toBeLessThanOrEqual(expectedLimit)
      expect(out.length).toBeLessThanOrEqual(items.length)
    }, { runs: RUNS })
  })

  it('权限收窄单调性：移除 teamKeys 或关闭 allTeams 后，相同 opts 下可见 id 集不扩大（不触发 limit 截断）', () => {
    const gen = tuple(
      arrayOf(itemGen, { minLen: 0, maxLen: 35 }),
      viewerGen,
      arrayOf(bool(), { minLen: 6, maxLen: 6 }),
      bool(),
    )
    const opts = { limit: 200, q: '' }
    forAll(gen, ([items, viewer, mask, keepAllTeams]) => {
      const narrowed: ViewerContext = {
        ...viewer,
        allTeams: viewer.allTeams && keepAllTeams,
        teamKeys: viewer.teamKeys.filter((_, idx) => mask[idx % mask.length]),
      }
      for (const scope of ['team', 'all', 'mine'] as const) {
        const before = filterByVisibility(items, viewer, scope, opts)
        const after = filterByVisibility(items, narrowed, scope, opts)
        // 前置条件：输入 < 50 条且 limit=200，绝不发生截断截尾导致的非单调假阳性
        expect(before.length).toBeLessThan(200)
        const beforeIds = new Set(before.map((i) => i.id))
        for (const item of after) {
          expect(beforeIds.has(item.id)).toBe(true)
        }
      }
    }, { runs: RUNS })
  })

  it('内核有效性自证：去掉团队归属检查的坏过滤器必被 PBT 抓出并缩减出仍违反不变量的反例', () => {
    // 变异体：matchTeam 故意漏掉 viewer.allTeams || viewer.teamKeys.includes(item.teamKey) 检查
    const buggyFilter = (items: readonly ContextItem[], viewer: ViewerContext): ContextItem[] =>
      items.filter((item) =>
        item.ownerUserId === viewer.userId ||
        (item.visibility === 'shared' && item.teamKey !== null))

    const gen = tuple(arrayOf(itemGen, { minLen: 1, maxLen: 20 }), viewerGen)
    const predicate = ([items, viewer]: [ContextItem[], ViewerContext]): boolean =>
      buggyFilter(items, viewer).every((r) => !violatesIsolation(r, viewer))

    let caught: unknown = null
    try {
      forAll(gen, predicate, { runs: RUNS, seed: 20261227 })
    } catch (err) {
      caught = err
    }
    expect(caught).toBeInstanceOf(PropertyCounterexampleError)
    const err = caught as PropertyCounterexampleError
    expect(err.message).toContain('最小反例')
    // 缩减后的反例本身必须仍真实触发隔离违反（证明缩减器没有缩出假反例）
    expect(predicate(err.counterexample as [ContextItem[], ViewerContext])).toBe(false)
  })
})
