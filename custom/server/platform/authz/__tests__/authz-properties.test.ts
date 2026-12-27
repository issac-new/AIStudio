// L064 S3：平台 canAccessProfile 策略属性测试与 canUseTeamKey 一致性对拍。
// 契约来源：custom/platform/contracts/identity.ts（status?: 'active' | 'disabled'）、上游 auth.ts
// （authenticateUserToken 对所有角色一律要求 status==='active'，toAuthenticatedUser 不写 status）、
// authz/middleware.ts N29-17（status 缺场=在役回填，显式值保留）与本仓 pool.ts canUseTeamKey/viewerContextOf。
import type { Context } from 'koa'
import { describe, expect, it, vi } from 'vitest'
import type { PlatformPrincipal } from '../../../../platform/contracts/identity'
import { canUseTeamKey } from '../../../contextshare/pool'
import { arrayOf, bool, forAll, pick, record, string, tuple, type Gen } from '../../../testing/property-check'
import { requireProfileParameterAccess } from '../middleware'
import { canAccessProfile } from '../policy'

const RUNS = 300

// 显式非 active 状态：除类型联合内的 'disabled' 外，一并覆盖运行时可能出现的其他非 active 字符串（须强转对齐 PlatformPrincipal 类型）。
const NON_ACTIVE_STATUSES = ['disabled', 'suspended', 'banned', 'inactive', '', 'ACTIVE']
const nonActiveStatusGen: Gen<PlatformPrincipal['status']> = pick(NON_ACTIVE_STATUSES) as Gen<PlatformPrincipal['status']>

const profileNameGen: Gen<string> = string({ minLen: 1, maxLen: 16, alphabet: 'abcxyz012-_' })

const principalGen: Gen<PlatformPrincipal> = record({
  id: pick([1, 2, 3, 'u-1']),
  username: pick<string | undefined>([undefined, 'alice', 'bob']),
  role: pick<PlatformPrincipal['role']>(['super_admin', 'admin', undefined]),
  status: pick<PlatformPrincipal['status']>(['active', undefined, 'disabled']),
  profiles: arrayOf(pick(['alpha', 'beta', 'default', 'team-a']), { minLen: 0, maxLen: 4 }),
})

describe('canAccessProfile 显式契约回归（非 active 超管拒绝）', () => {
  it('显式 disabled 或运行时非 active 状态的 super_admin 一律拒绝，缺省/active 状态超管保持放行', () => {
    for (const status of NON_ACTIVE_STATUSES) {
      const user: PlatformPrincipal = { id: 1, role: 'super_admin', status: status as PlatformPrincipal['status'], profiles: ['default'] }
      expect(canAccessProfile(user, 'default')).toBe(false)
      expect(canAccessProfile(user, 'other')).toBe(false)
    }
    // N29-17 先例：toAuthenticatedUser 不写 status，缺省视为在役，policy.test.ts 亦锁定该行为
    expect(canAccessProfile({ id: 1, role: 'super_admin' }, 'default')).toBe(true)
    expect(canAccessProfile({ id: 1, role: 'super_admin', status: 'active' }, 'default')).toBe(true)
  })

  it('普通用户行为不放宽：status 缺省仍需 active 才看 profiles，显式非 active 即使有绑定也拒绝', () => {
    expect(canAccessProfile({ id: 2, role: 'admin', profiles: ['alice'] }, 'alice')).toBe(false)
    expect(canAccessProfile({ id: 2, role: 'admin', status: 'active', profiles: ['alice'] }, 'alice')).toBe(true)
    expect(canAccessProfile({ id: 2, role: 'admin', status: 'disabled', profiles: ['alice'] }, 'alice')).toBe(false)
  })

  it('中间件链路：显式 disabled 的 super_admin 不会被 status 回填洗白，访问任意 profile 返回 403', async () => {
    const user: PlatformPrincipal = { id: 4, username: 'root', role: 'super_admin', status: 'disabled' }
    const ctx = { state: { user }, params: { name: 'secret-profile' } } as unknown as Context
    const next = vi.fn(async () => {})
    await requireProfileParameterAccess('name')(ctx, next)
    expect(user.status).toBe('disabled')
    expect(ctx.status).toBe(403)
    expect(next).not.toHaveBeenCalled()
  })
})

describe('canAccessProfile 属性测试', () => {
  it('未登录（user 为 undefined）一律 false', () => {
    forAll(string({ minLen: 0, maxLen: 20 }), (profile) => {
      expect(canAccessProfile(undefined, profile)).toBe(false)
    }, { runs: RUNS })
  })

  it('显式非 active 登录用户在任意 role（含 super_admin）、任意 profiles 下一律 false', () => {
    const gen = tuple(nonActiveStatusGen, pick<PlatformPrincipal['role']>(['super_admin', 'admin', undefined]), profileNameGen, bool())
    forAll(gen, ([status, role, profile, includeProfile]) => {
      const user: PlatformPrincipal = {
        id: 1,
        role,
        status,
        profiles: includeProfile ? [profile, 'default'] : ['other-profile'],
      }
      expect(canAccessProfile(user, profile)).toBe(false)
    }, { runs: RUNS })
  })

  it('普通用户（非 super_admin）返回 true 当且仅当 status===active 且 profiles 含该 profile', () => {
    const roleGen = pick<PlatformPrincipal['role']>(['admin', undefined])
    const profilesGen = arrayOf(string({ minLen: 1, maxLen: 10, alphabet: 'abcxyz' }), { minLen: 0, maxLen: 5 })
    const gen = tuple(roleGen, pick<PlatformPrincipal['status']>(['active', undefined, 'disabled']), profilesGen, profileNameGen)
    forAll(gen, ([role, status, profiles, profile]) => {
      const user: PlatformPrincipal = { id: 7, role, status, profiles }
      const expected = user.status === 'active' && Array.isArray(user.profiles) && user.profiles.includes(profile)
      expect(canAccessProfile(user, profile)).toBe(expected)
    }, { runs: RUNS })
  })

  it('super_admin 返回 true 当且仅当 status 缺省或为 active（不受 profiles 有无影响）', () => {
    const statusGen = pick<PlatformPrincipal['status']>(['active', undefined, ...NON_ACTIVE_STATUSES] as PlatformPrincipal['status'][])
    const gen = tuple(statusGen, profileNameGen, bool())
    forAll(gen, ([status, profile, withProfiles]) => {
      const user: PlatformPrincipal = {
        id: 9,
        role: 'super_admin',
        status,
        ...(withProfiles ? { profiles: ['p1'] } : {}),
      }
      const expected = user.status === undefined || user.status === 'active'
      expect(canAccessProfile(user, profile)).toBe(expected)
    }, { runs: RUNS })
  })

  it('canAccessProfile 与 canUseTeamKey 对非 active 登录用户拒绝一致，且在役超管直通结论一致', () => {
    const teamKeyGen = pick(['team-a', 'team-b', 'alpha', ' team-a ', ''])
    const gen = tuple(principalGen, teamKeyGen, profileNameGen, bool())
    forAll(gen, ([user, teamKey, profile, localOperator]) => {
      const profileAllowed = canAccessProfile(user, profile)
      const teamAllowed = canUseTeamKey(user, teamKey, localOperator)
      if (user.status !== undefined && user.status !== 'active') {
        // 显式非 active：两个入口对登录用户一律拒绝，互不给出矛盾放行
        expect(profileAllowed).toBe(false)
        expect(teamAllowed).toBe(false)
      }
      if (user.role === 'super_admin' && teamKey.trim().length > 0) {
        // 在役/缺省 status 超管：非空白团队 key 与任意 profile 的判定口径完全对齐
        expect(profileAllowed).toBe(teamAllowed)
      }
    }, { runs: RUNS })
  })
})
