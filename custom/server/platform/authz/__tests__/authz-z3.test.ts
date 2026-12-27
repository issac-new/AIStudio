// L064 S2：权限规则 Z3 约束反证（越权反例 unsat、删 guard 变异体 sat 对照、模型—代码差分）。
// 工具链实测约束：本机 z3 5.5.0 对 `(set-logic QF_BOOL)` 输出 `unsupported` 且退出码仍为 0（详见规格 L064 验证段），
// 故使用 Z3 4/5 均支持的 `(set-logic QF_UF)`，但只声明纯 Bool 变量、只用命题连接词（无量词/无函数应用），即纯布尔 SAT 求解。
// 严格判据：退出码 0、无 signal/超时、stderr 为空、stdout 非空行只能是 sat/unsat；unknown / (error / unsupported 一律判失败。
import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import type { PlatformPrincipal } from '../../../../platform/contracts/identity'
import { canUseTeamKey } from '../../../contextshare/pool'
import { canAccessProfile } from '../policy'

let cachedZ3Bin: string | null | undefined

/** 探测顺序：AISTUDIO_Z3_BIN → PATH 中的 z3 → /opt/homebrew/bin/z3；须真实可执行并返回版本号才采信。 */
function resolveZ3Bin(): string | null {
  if (cachedZ3Bin !== undefined) return cachedZ3Bin
  const candidates: string[] = []
  const envBin = (process.env.AISTUDIO_Z3_BIN ?? '').trim()
  if (envBin) candidates.push(envBin)
  const which = spawnSync('which', ['z3'], { encoding: 'utf8', timeout: 5000 })
  if (which.status === 0 && (which.stdout ?? '').trim()) {
    candidates.push((which.stdout as string).trim().split(/\r?\n/)[0].trim())
  }
  candidates.push('/opt/homebrew/bin/z3')

  for (const bin of candidates) {
    if (!bin) continue
    try {
      const probe = spawnSync(bin, ['-version'], { encoding: 'utf8', timeout: 5000 })
      if (!probe.error && !probe.signal && probe.status === 0 && /Z3 version/.test(probe.stdout ?? '')) {
        cachedZ3Bin = bin
        return bin
      }
    } catch {
      // 继续尝试下一个候选路径
    }
  }
  cachedZ3Bin = null
  return null
}

function runZ3(smt: string): string[] {
  const bin = resolveZ3Bin()
  if (!bin) throw new Error('本机无可用 z3 二进制（不应在已判 z3 可用后走到）')
  const res = spawnSync(bin, ['-smt2', '-in', '-t:8000'], {
    input: smt,
    encoding: 'utf8',
    timeout: 20000,
    maxBuffer: 32 * 1024 * 1024,
  })
  if (res.error) throw new Error(`z3 子进程错误：${res.error.message}`)
  if (res.signal) throw new Error(`z3 被信号终止或超时（signal=${res.signal}）`)
  if (res.status !== 0) {
    throw new Error(`z3 退出码非 0（status=${res.status}）：\nstdout=${res.stdout}\nstderr=${res.stderr}`)
  }
  const rawOut = res.stdout ?? ''
  const stderr = (res.stderr ?? '').trim()
  if (stderr) {
    throw new Error(`z3 stderr 非空（含告警/错误视为失败）：\n${stderr}`)
  }
  for (const forbidden of ['unknown', '(error', 'unsupported', 'timeout']) {
    if (rawOut.includes(forbidden)) {
      throw new Error(`z3 输出含禁止标记 ${forbidden}（绝不把异常当通过）：\n${rawOut}`)
    }
  }
  const lines = rawOut.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0)
  for (const line of lines) {
    if (line !== 'sat' && line !== 'unsat') {
      throw new Error(`z3 输出含非 sat/unsat 行：${line}\n完整输出：\n${rawOut}`)
    }
  }
  return lines
}

function checkOne(header: string, queryExpr: string): 'sat' | 'unsat' {
  const lines = runZ3(`${header}\n(assert ${queryExpr})\n(check-sat)\n`)
  if (lines.length !== 1) throw new Error(`单查询预期 1 行结果，实得 ${lines.length} 行：${lines.join(',')}`)
  return lines[0] as 'sat' | 'unsat'
}

const TEAM_VARS = [
  'loggedIn',
  'isSuperAdmin',
  'statusIsUndefined',
  'statusIsActive',
  'inProfiles',
  'teamKeyNonEmpty',
  'localOperator',
] as const

const TEAM_HEADER = [
  '(set-logic QF_UF)',
  ...TEAM_VARS.map((v) => `(declare-fun ${v} () Bool)`),
].join('\n')

// statusValid：上游 toAuthenticatedUser 不写 status（undefined 视为在役），显式非 active 一律拒
const STATUS_VALID = '(or statusIsUndefined statusIsActive)'
// 与 pool.ts canUseTeamKey 精确对应的布尔公式
const TEAM_FORMULA = `(and teamKeyNonEmpty (ite loggedIn (and ${STATUS_VALID} (or isSuperAdmin inProfiles)) localOperator))`

// 三个删 guard 变异体：只删各自对应的关键约束，其余原样保留
const TEAM_MUTANT_NO_KEY_GUARD = `(ite loggedIn (and ${STATUS_VALID} (or isSuperAdmin inProfiles)) localOperator)`
const TEAM_MUTANT_NO_STATUS_GUARD = '(and teamKeyNonEmpty (ite loggedIn (or isSuperAdmin inProfiles) localOperator))'
const TEAM_MUTANT_NO_PROFILES_GUARD = `(and teamKeyNonEmpty (ite loggedIn ${STATUS_VALID} localOperator))`
const TEAM_MUTANT_NO_LOCAL_OPERATOR_GUARD = `(and teamKeyNonEmpty (ite loggedIn (and ${STATUS_VALID} (or isSuperAdmin inProfiles)) true))`

interface TeamBoolInput {
  loggedIn: boolean
  isSuperAdmin: boolean
  statusIsUndefined: boolean
  statusIsActive: boolean
  inProfiles: boolean
  teamKeyNonEmpty: boolean
  localOperator: boolean
}

/** 把一组布尔取值映射为真实 TS 入参（保证 profiles 命中与否由 inProfiles 精确控制）。 */
function teamArgsOf(b: TeamBoolInput): {
  user: { role?: string; profiles?: string[]; status?: string } | null
  teamKey: string
  localOperator: boolean
} {
  const teamKey = b.teamKeyNonEmpty ? 'team-a' : '   '
  if (!b.loggedIn) return { user: null, teamKey, localOperator: b.localOperator }
  const status = b.statusIsActive ? 'active' : b.statusIsUndefined ? undefined : 'disabled'
  return {
    user: {
      role: b.isSuperAdmin ? 'super_admin' : 'user',
      status,
      profiles: b.inProfiles ? ['team-a', 'team-b'] : ['other-team'],
    },
    teamKey,
    localOperator: b.localOperator,
  }
}

function tsCanUseTeamKey(b: TeamBoolInput): boolean {
  const { user, teamKey, localOperator } = teamArgsOf(b)
  return canUseTeamKey(user, teamKey, localOperator)
}

const PROFILE_VARS = ['loggedIn', 'isSuperAdmin', 'statusIsUndefined', 'statusIsActive', 'inProfiles'] as const

const PROFILE_HEADER = [
  '(set-logic QF_UF)',
  ...PROFILE_VARS.map((v) => `(declare-fun ${v} () Bool)`),
].join('\n')

// 修复后 canAccessProfile：先拒显式非 active，再超管直通，普通用户要求 status==='active' 且 profiles 命中
const CAP_FORMULA = '(and loggedIn (or statusIsUndefined statusIsActive) (or isSuperAdmin (and statusIsActive inProfiles)))'
// 修复前 policy.ts 旧公式（super_admin 先于 status 检查直通）兼作「删掉非 active 总闸」变异体
const CAP_LEGACY_FORMULA = '(and loggedIn (or isSuperAdmin (and statusIsActive inProfiles)))'
// 变异体：普通用户分支删掉 inProfiles 检查
const CAP_MUTANT_NO_IN_PROFILES = '(and loggedIn (or statusIsUndefined statusIsActive) (or isSuperAdmin statusIsActive))'
// 变异体：删掉 loggedIn 检查
const CAP_MUTANT_NO_LOGGED_IN = '(and (or statusIsUndefined statusIsActive) (or isSuperAdmin (and statusIsActive inProfiles)))'

/** 修复前 policy.ts 第 10-14 行本地复刻：只用于验证旧公式的 sat 反例在旧 TS 上确实成立（先见红对照）。 */
function legacyCanAccessProfile(user: PlatformPrincipal | undefined, profile: string): boolean {
  if (!user) return false
  if (user.role === 'super_admin') return true
  return user.status === 'active' && Array.isArray(user.profiles) && user.profiles.includes(profile)
}

interface ProfileBoolInput {
  loggedIn: boolean
  isSuperAdmin: boolean
  statusIsUndefined: boolean
  statusIsActive: boolean
  inProfiles: boolean
}

function profileUserOf(b: ProfileBoolInput): PlatformPrincipal | undefined {
  if (!b.loggedIn) return undefined
  const status: PlatformPrincipal['status'] = b.statusIsActive ? 'active' : b.statusIsUndefined ? undefined : 'disabled'
  return {
    id: 1,
    role: b.isSuperAdmin ? 'super_admin' : 'admin',
    status,
    profiles: b.inProfiles ? ['alpha'] : ['beta'],
  }
}

function enumerateBoolCombos(n: number): boolean[][] {
  const out: boolean[][] = []
  for (let mask = 0; mask < (1 << n); mask++) {
    out.push(Array.from({ length: n }, (_, i) => Boolean((mask >> i) & 1)))
  }
  return out
}

function toTeamInput(combo: boolean[]): TeamBoolInput {
  return {
    loggedIn: combo[0],
    isSuperAdmin: combo[1],
    statusIsUndefined: combo[2],
    statusIsActive: combo[3],
    inProfiles: combo[4],
    teamKeyNonEmpty: combo[5],
    localOperator: combo[6],
  }
}

function toProfileInput(combo: boolean[]): ProfileBoolInput {
  return {
    loggedIn: combo[0],
    isSuperAdmin: combo[1],
    statusIsUndefined: combo[2],
    statusIsActive: combo[3],
    inProfiles: combo[4],
  }
}

/** 单次 z3 子进程内用 push/check-sat/pop 批量求值公式在每组真值赋值下的真假（sat=公式为真，unsat=公式为假）。 */
function batchEvalFormula(
  header: string,
  formula: string,
  varNames: readonly string[],
  combos: boolean[][],
): boolean[] {
  const parts: string[] = [header]
  for (const combo of combos) {
    parts.push('(push)')
    varNames.forEach((name, idx) => {
      parts.push(`(assert (= ${name} ${combo[idx] ? 'true' : 'false'}))`)
    })
    parts.push(`(assert ${formula})`)
    parts.push('(check-sat)')
    parts.push('(pop)')
  }
  const lines = runZ3(parts.join('\n'))
  if (lines.length !== combos.length) {
    throw new Error(`批量差分预期 ${combos.length} 行结果，实得 ${lines.length} 行`)
  }
  return lines.map((l) => l === 'sat')
}

describe('权限策略纯 TS 全域布尔对拍（不依赖 z3 二进制，恒跑）', () => {
  it('canUseTeamKey 全 128 组与 canAccessProfile 全 32 组布尔组合满足安全不变量与精确公式，旧 canAccessProfile 存在反例', () => {
    const teamCombos = enumerateBoolCombos(TEAM_VARS.length)
    expect(teamCombos.length).toBe(128)
    let nonActiveRejectedCount = 0
    for (const combo of teamCombos) {
      const b = toTeamInput(combo)
      const got = tsCanUseTeamKey(b)
      expect(got).toBe(
        b.teamKeyNonEmpty &&
          (b.loggedIn
            ? ((b.statusIsUndefined || b.statusIsActive) && (b.isSuperAdmin || b.inProfiles))
            : b.localOperator),
      )
      if (!b.teamKeyNonEmpty) expect(got).toBe(false)
      if (b.loggedIn && !b.statusIsUndefined && !b.statusIsActive) {
        expect(got).toBe(false)
        nonActiveRejectedCount++
      }
      if (b.loggedIn && !b.isSuperAdmin && !b.inProfiles) expect(got).toBe(false)
      if (!b.loggedIn && !b.localOperator) expect(got).toBe(false)
    }
    expect(nonActiveRejectedCount).toBeGreaterThan(0)

    const profileCombos = enumerateBoolCombos(PROFILE_VARS.length)
    expect(profileCombos.length).toBe(32)
    let legacyCounterexamples = 0
    for (const combo of profileCombos) {
      const b = toProfileInput(combo)
      const user = profileUserOf(b)
      const got = canAccessProfile(user, 'alpha')
      expect(got).toBe(
        b.loggedIn &&
          (b.statusIsUndefined || b.statusIsActive) &&
          (b.isSuperAdmin || (b.statusIsActive && b.inProfiles)),
      )
      if (!b.loggedIn) expect(got).toBe(false)
      if (b.loggedIn && !b.statusIsUndefined && !b.statusIsActive) expect(got).toBe(false)

      const legacyGot = legacyCanAccessProfile(user, 'alpha')
      if (legacyGot && !got) legacyCounterexamples++
    }
    // 旧规则确实存在「修前 true、修后 false」的反例组合（非 active 超管），证明本批修复非空转
    expect(legacyCounterexamples).toBeGreaterThan(0)
  })
})

describe('Z3 权限越权反证（纯命题 Bool 约束，以 QF_UF 逻辑承载）', () => {
  it('canUseTeamKey：五类越权查询全部 unsat，删掉对应 guard 的变异体在相同查询下全部转为 sat', () => {
    if (!resolveZ3Bin()) {
      console.warn('[authz-z3] 未执行 Z3 现场反证：未找到可用 z3 二进制（已探测 AISTUDIO_Z3_BIN、PATH z3、/opt/homebrew/bin/z3）；纯 TS 128 组全域对拍已独立执行。')
      return
    }

    const cases: Array<{ name: string; query: string; mutantFormula: string }> = [
      {
        name: '空/全空白 teamKey 被放行',
        query: `(and ${TEAM_FORMULA} (not teamKeyNonEmpty))`,
        mutantFormula: TEAM_MUTANT_NO_KEY_GUARD,
      },
      {
        name: '已登录非 active 用户被放行',
        query: `(and ${TEAM_FORMULA} loggedIn (not statusIsUndefined) (not statusIsActive))`,
        mutantFormula: TEAM_MUTANT_NO_STATUS_GUARD,
      },
      {
        name: '已登录非 active 超管被放行',
        query: `(and ${TEAM_FORMULA} loggedIn isSuperAdmin (not statusIsUndefined) (not statusIsActive))`,
        mutantFormula: TEAM_MUTANT_NO_STATUS_GUARD,
      },
      {
        name: '已登录普通用户不在 profiles 却靠 localOperator 放行',
        query: `(and ${TEAM_FORMULA} loggedIn (not isSuperAdmin) (not inProfiles) localOperator)`,
        mutantFormula: TEAM_MUTANT_NO_PROFILES_GUARD,
      },
      {
        name: '未登录且非 localOperator 被放行',
        query: `(and ${TEAM_FORMULA} (not loggedIn) (not localOperator))`,
        mutantFormula: TEAM_MUTANT_NO_LOCAL_OPERATOR_GUARD,
      },
    ]

    for (const c of cases) {
      const realResult = checkOne(TEAM_HEADER, c.query)
      expect(realResult, `${c.name}：真实公式应证明无反例（unsat）`).toBe('unsat')
      const mutantQuery = c.query.replace(TEAM_FORMULA, c.mutantFormula)
      const mutantResult = checkOne(TEAM_HEADER, mutantQuery)
      expect(mutantResult, `${c.name}：删 guard 变异体在相同查询下必须见反例（sat）`).toBe('sat')
    }
  })

  it('canAccessProfile：非 active（含超管）/未登录越权查询全部 unsat，旧规则与变异体给出 sat 反例', () => {
    if (!resolveZ3Bin()) {
      console.warn('[authz-z3] 未执行 Z3 现场反证：未找到可用 z3 二进制；纯 TS 32 组全域对拍已独立执行。')
      return
    }

    // 1) 非 active 登录用户（含超管）访问 profile 成功 → 新公式 unsat，旧公式 sat
    const nonActiveQuery = `(and ${CAP_FORMULA} loggedIn (not statusIsUndefined) (not statusIsActive))`
    expect(checkOne(PROFILE_HEADER, nonActiveQuery)).toBe('unsat')
    const nonActiveOnLegacy = `(and ${CAP_LEGACY_FORMULA} loggedIn (not statusIsUndefined) (not statusIsActive))`
    expect(checkOne(PROFILE_HEADER, nonActiveOnLegacy)).toBe('sat')

    // 2) 显式锁定 isSuperAdmin=true 的非 active 超管反例：旧公式 sat，且该具体赋值在旧 TS 函数上为 true、新 TS 为 false
    const nonActiveSuperAdminQuery = `(and ${CAP_FORMULA} loggedIn isSuperAdmin (not statusIsUndefined) (not statusIsActive))`
    expect(checkOne(PROFILE_HEADER, nonActiveSuperAdminQuery)).toBe('unsat')
    expect(checkOne(PROFILE_HEADER, `(and ${CAP_LEGACY_FORMULA} loggedIn isSuperAdmin (not statusIsUndefined) (not statusIsActive))`)).toBe('sat')
    const witnessSuperAdmin: ProfileBoolInput = {
      loggedIn: true,
      isSuperAdmin: true,
      statusIsUndefined: false,
      statusIsActive: false,
      inProfiles: false,
    }
    expect(legacyCanAccessProfile(profileUserOf(witnessSuperAdmin), 'alpha')).toBe(true)
    expect(canAccessProfile(profileUserOf(witnessSuperAdmin), 'alpha')).toBe(false)

    // 3) 删 guard 变异体（普通用户不查 inProfiles / 不查 loggedIn）：相同查询由 unsat 变 sat
    const outsideProfilesQuery = `(and ${CAP_FORMULA} loggedIn (not isSuperAdmin) (not inProfiles))`
    expect(checkOne(PROFILE_HEADER, outsideProfilesQuery)).toBe('unsat')
    expect(checkOne(PROFILE_HEADER, outsideProfilesQuery.replace(CAP_FORMULA, CAP_MUTANT_NO_IN_PROFILES))).toBe('sat')

    const anonQuery = `(and ${CAP_FORMULA} (not loggedIn))`
    expect(checkOne(PROFILE_HEADER, anonQuery)).toBe('unsat')
    expect(checkOne(PROFILE_HEADER, anonQuery.replace(CAP_FORMULA, CAP_MUTANT_NO_LOGGED_IN))).toBe('sat')
  })

  it('模型—代码差分一致性：canUseTeamKey 128/128 组、canAccessProfile 新/旧公式各 32/32 组 Z3 求值与真实 TS 返回值完全一致', () => {
    if (!resolveZ3Bin()) {
      console.warn('[authz-z3] 未执行 Z3 批量差分：未找到可用 z3 二进制；TS 侧 128/32 组全域断言已独立执行。')
      return
    }

    const teamCombos = enumerateBoolCombos(TEAM_VARS.length)
    const teamZ3 = batchEvalFormula(TEAM_HEADER, TEAM_FORMULA, TEAM_VARS, teamCombos)
    const teamTs = teamCombos.map((c) => tsCanUseTeamKey(toTeamInput(c)))
    expect(teamZ3.length).toBe(128)
    for (let i = 0; i < teamCombos.length; i++) {
      expect(teamZ3[i], `canUseTeamKey 第 ${i} 组输入 Z3 与 TS 不一致`).toBe(teamTs[i])
    }

    const profileCombos = enumerateBoolCombos(PROFILE_VARS.length)
    const capZ3 = batchEvalFormula(PROFILE_HEADER, CAP_FORMULA, PROFILE_VARS, profileCombos)
    const capTs = profileCombos.map((c) => canAccessProfile(profileUserOf(toProfileInput(c)), 'alpha'))
    expect(capZ3.length).toBe(32)
    for (let i = 0; i < profileCombos.length; i++) {
      expect(capZ3[i], `canAccessProfile（修复后）第 ${i} 组输入 Z3 与 TS 不一致`).toBe(capTs[i])
    }

    // 旧公式同样与旧 TS 复刻 32/32 对齐，证明上面的旧规则 sat 反例不是 SMT 编码偏差
    const legacyZ3 = batchEvalFormula(PROFILE_HEADER, CAP_LEGACY_FORMULA, PROFILE_VARS, profileCombos)
    const legacyTs = profileCombos.map((c) => legacyCanAccessProfile(profileUserOf(toProfileInput(c)), 'alpha'))
    for (let i = 0; i < profileCombos.length; i++) {
      expect(legacyZ3[i], `旧 canAccessProfile 第 ${i} 组输入 Z3 与旧 TS 不一致`).toBe(legacyTs[i])
    }
  })
})
