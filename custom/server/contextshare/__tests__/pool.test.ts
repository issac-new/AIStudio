import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ActorIdentity, ContextItem, ContextKind } from '../types'
import { poolFilePath } from '../store'
import { findSecretRisks, sanitizeSharedText } from '../share-safety'
import { canUseTeamKey, filterByVisibility, MAX_ITEM_TEXT, MAX_POOL_ITEMS, MAX_SOURCE_REF, viewerContextOf } from '../pool'
import { createPrivateItem, listPoolItems, shareItem, unshareItem } from '../pool-store'
import { checkSharedPathWrite, namespaceDirOf } from '../namespace-guard'

const OWNER: ActorIdentity = { id: 'user-a', username: 'alice', role: 'user' }
const OTHER: ActorIdentity = { id: 'user-b', username: 'bob', role: 'user' }
const ADMIN_ACTOR: ActorIdentity = { id: 'admin-1', username: 'root', role: 'super_admin' }

interface CaughtError {
  status?: number
  code?: string
  message: string
  problems?: unknown
}

function captureError(fn: () => unknown): CaughtError {
  try {
    fn()
  } catch (e) {
    const err = e as { status?: number; code?: string; message?: string; problems?: unknown }
    return { status: err.status, code: err.code, message: String(err.message ?? e), problems: err.problems }
  }
  throw new Error('预期抛出异常，但调用未抛错')
}

function makeItem(overrides: Partial<ContextItem> & { id: string }): ContextItem {
  const { id, ...rest } = overrides
  return {
    id,
    kind: 'fact',
    text: '私有原文',
    sharedText: null,
    ownerUserId: 'user-a',
    visibility: 'private',
    teamKey: null,
    sourceRef: 'sess-1',
    contentHash: 'hash',
    lineageKey: 'sess-1',
    subjectKey: null,
    value: null,
    ownerTag: null,
    revision: 1,
    createdAt: '2026-12-20T00:00:00.000Z',
    updatedAt: '2026-12-20T00:00:00.000Z',
    sharedAt: null,
    sharedBy: null,
    unsharedAt: null,
    ...rest,
  }
}

describe('findSecretRisks', () => {
  it('识别 sk-proj- 长密钥并给出 1-based 行号且不返回原串', () => {
    const secret = 'sk-proj-ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
    const risks = findSecretRisks(`第一行普通说明\n第二行 key=${secret}`)
    expect(risks.some((r) => r.rule === 'openai-style-key' && r.line === 2)).toBe(true)
    expect(JSON.stringify(risks)).not.toContain(secret)
  })

  it('识别 ghp_ 30 位 GitHub token', () => {
    const token = `ghp_${'1234567890abcdefghij1234567890'}`
    const risks = findSecretRisks(`export GH=${token}`)
    expect(risks.some((r) => r.rule === 'github-token' && r.line === 1)).toBe(true)
  })

  it('识别 Bearer token（16 位以上凭据段）', () => {
    const risks = findSecretRisks('Authorization: Bearer abcdefghijklmnopqrstuvwxyz012345')
    expect(risks.some((r) => r.rule === 'bearer-token' && r.line === 1)).toBe(true)
  })

  it('识别带引号密码赋值 password = "abcdefghijk"', () => {
    const risks = findSecretRisks('password = "abcdefghijk"')
    expect(risks.some((r) => r.rule === 'assigned-credential' && r.line === 1)).toBe(true)
    expect(risks.some((r) => r.rule === 'assigned-password' && r.line === 1)).toBe(true)
  })

  it('识别 URL 内嵌口令 user:pass@host', () => {
    const risks = findSecretRisks('连接串 https://user:pw12345678@example.com/db 可用')
    expect(risks).toContainEqual({ rule: 'url-password', line: 1 })
  })

  it('识别 PEM 私钥头（RSA 与通用）', () => {
    const risks = findSecretRisks('-----BEGIN RSA PRIVATE KEY-----\n-----BEGIN PRIVATE KEY-----')
    const pemLines = risks.filter((r) => r.rule === 'private-key-pem').map((r) => r.line)
    expect(pemLines).toEqual([1, 2])
  })

  it('不误报环境变量名引用与占位符（含带引号赋值）', () => {
    const safeText = [
      'API_TOKEN=OPENAI_API_KEY',
      'password=${DB_PASSWORD}',
      'token = "${GITHUB_TOKEN}"',
      'password = "${DB_PASSWORD}"',
      "secret = 'STRIPE_SECRET_KEY'",
      'api_key = <YOUR_API_KEY>',
    ].join('\n')
    expect(findSecretRisks(safeText)).toEqual([])
    const safeResult = sanitizeSharedText(safeText)
    expect(safeResult.safe).toBe(true)
  })

  it('同一行同规则多次命中只记一次，结果按 (line, rule) 排序', () => {
    const text = [
      'secret=abcd1234efgh password="ijkl1234mnop"',
      'Bearer abcdefghijklmnop Bearer zyxwvutsrqponml',
      'AKIAIOSFODNN7EXAMPLE',
    ].join('\n')
    const risks = findSecretRisks(text)
    const assignedOnLine1 = risks.filter((r) => r.rule === 'assigned-credential' && r.line === 1)
    const bearerOnLine2 = risks.filter((r) => r.rule === 'bearer-token' && r.line === 2)
    expect(assignedOnLine1.length).toBe(1)
    expect(bearerOnLine2.length).toBe(1)
    const keys = risks.map((r) => `${r.line}:${r.rule}`)
    expect(keys).toEqual([...keys].sort())
  })
})

describe('sanitizeSharedText', () => {
  it('把手机号、邮箱、18 位身份证掩码为 ***，并统计发生变化的行数', () => {
    const text = '手机号 13812345678\n邮箱联系 a@b.com\n证件 11010519491231002X\n这行不含个人信息'
    const res = sanitizeSharedText(text)
    expect(res.safe).toBe(true)
    if (res.safe) {
      expect(res.text).not.toContain('13812345678')
      expect(res.text).not.toContain('a@b.com')
      expect(res.text).not.toContain('11010519491231002X')
      expect(res.text.split('\n')).toEqual(['手机号 ***', '邮箱联系 ***', '证件 ***', '这行不含个人信息'])
      expect(res.piiMaskedCount).toBe(3)
    }
  })

  it('支持按传入公司名列表掩码公司名', () => {
    const res = sanitizeSharedText('我们与某某科技有限公司签约', ['某某科技有限公司'])
    expect(res.safe).toBe(true)
    if (res.safe) {
      expect(res.text).toBe('我们与***签约')
      expect(res.piiMaskedCount).toBe(1)
    }
  })

  it('含密钥时返回 safe=false，rules/lines 去重排序且任何字段不含密钥原值', () => {
    const secret = 'ghp_1234567890abcdefghij1234567890'
    const res = sanitizeSharedText(`联系电话 13812345678\n${secret}\n`)
    expect(res.safe).toBe(false)
    expect(JSON.stringify(res)).not.toContain(secret)
    expect(JSON.stringify(res)).not.toContain('13812345678')
    if (!res.safe) {
      expect(res.rules).toContain('github-token')
      expect(res.lines).toEqual([2])
      expect(res.reason).toContain('环境变量名引用')
    }
  })

  it('无 PII 文本原样返回且 piiMaskedCount 为 0', () => {
    const res = sanitizeSharedText('纯技术结论：使用只读挂载隔离工作区\n第二行不变')
    expect(res).toEqual({ safe: true, text: '纯技术结论：使用只读挂载隔离工作区\n第二行不变', piiMaskedCount: 0 })
  })
})

describe('canUseTeamKey 与 viewerContextOf', () => {
  it('超管可用团队密钥，普通成员按 profiles 匹配；disabled/suspended 显式状态一律拒绝', () => {
    expect(canUseTeamKey({ role: 'super_admin' }, 'team-a', false)).toBe(true)
    expect(canUseTeamKey({ role: 'super_admin', status: 'disabled' }, 'team-a', false)).toBe(false)
    expect(canUseTeamKey({ role: 'user', status: 'suspended', profiles: ['team-a'] }, 'team-a', false)).toBe(false)
    // 上游 toAuthenticatedUser 不写 status：缺省状态但有 profiles 的正常用户可用
    const member = { role: 'user', profiles: ['team-a'], status: 'active' }
    expect(canUseTeamKey(member, 'team-a', false)).toBe(true)
    expect(canUseTeamKey({ role: 'user', profiles: ['team-a'] }, 'team-a', false)).toBe(true)
    expect(canUseTeamKey(member, 'team-b', false)).toBe(false)
  })

  it('status=disabled 普通用户不可用；localOperator 只对无登录用户兜底，不给已登录普通用户跨团队通行证', () => {
    expect(canUseTeamKey({ role: 'user', profiles: ['team-a'], status: 'disabled' }, 'team-a', false)).toBe(false)
    // 已登录用户即使 localOperator=true 也只能用自己的 profiles
    expect(canUseTeamKey({ role: 'user', profiles: [], status: 'active' }, 'team-x', true)).toBe(false)
    expect(canUseTeamKey({ role: 'user', profiles: ['team-a'] }, 'team-x', true)).toBe(false)
    // 无登录用户的单机本地操作者兜底才可用
    expect(canUseTeamKey(null, 'team-x', true)).toBe(true)
    expect(canUseTeamKey(null, 'team-x', false)).toBe(false)
    expect(canUseTeamKey(null, 'team-x', false)).toBe(false)
  })

  it('空白 teamKey 对任何角色与 localOperator 一律 false', () => {
    expect(canUseTeamKey({ role: 'super_admin' }, '   ', true)).toBe(false)
    expect(canUseTeamKey(null, '', true)).toBe(false)
  })

  it('viewerContextOf 中 localOperator 只放 allTeams 不冒充 super_admin，teamKeys 过滤非字符串', () => {
    const v = viewerContextOf(
      { id: 'u-9', username: 'ignored-name', role: 'user', profiles: ['team-a', '', 123, null, 'team-b'] },
      OWNER,
      true,
    )
    expect(v.userId).toBe('user-a')
    expect(v.isSuperAdmin).toBe(false)
    // 已登录普通用户的 allTeams 不因 localOperator 环境变量打开（P2-1 修复）
    expect(v.allTeams).toBe(false)
    expect(v.teamKeys).toEqual(['team-a', 'team-b'])
    const vLocal = viewerContextOf(null, { id: 'local-op', username: 'local-op', role: 'local_operator' }, true)
    expect(vLocal.allTeams).toBe(true)
    expect(vLocal.isSuperAdmin).toBe(false)
    const vAdmin = viewerContextOf({ role: 'super_admin' }, OWNER, false)
    expect(vAdmin.isSuperAdmin).toBe(true)
    expect(vAdmin.allTeams).toBe(true)
  })
})

describe('filterByVisibility', () => {
  const items: ContextItem[] = [
    makeItem({ id: 'a-priv', ownerUserId: 'user-a', visibility: 'private', text: 'A私密', updatedAt: '2026-12-20T05:00:00.000Z' }),
    makeItem({
      id: 'a-shared-a',
      ownerUserId: 'user-a',
      visibility: 'shared',
      teamKey: 'team-a',
      text: 'A在team-a的私有原文',
      sharedText: 'A在team-a的共享文本',
      updatedAt: '2026-12-20T04:00:00.000Z',
    }),
    makeItem({
      id: 'b-shared-b',
      ownerUserId: 'user-b',
      visibility: 'shared',
      teamKey: 'team-b',
      text: 'B原文',
      sharedText: 'B共享给team-b',
      updatedAt: '2026-12-20T03:00:00.000Z',
    }),
    makeItem({
      id: 'b-shared-a',
      ownerUserId: 'user-b',
      visibility: 'shared',
      teamKey: 'team-a',
      text: 'B在team-a的原文',
      sharedText: 'B共享给team-a',
      updatedAt: '2026-12-20T02:00:00.000Z',
    }),
    makeItem({ id: 'b-priv', ownerUserId: 'user-b', visibility: 'private', text: 'B私密', updatedAt: '2026-12-20T06:00:00.000Z' }),
  ]

  const viewerB = { userId: 'user-b', role: 'user', isSuperAdmin: false, teamKeys: ['team-b'], allTeams: false }

  it('mine 只看本人 private 与 shared（附 teamKey 时进一步收窄）', () => {
    const mine = filterByVisibility(items, viewerB, 'mine')
    expect(mine.map((i) => i.id).sort()).toEqual(['b-priv', 'b-shared-a', 'b-shared-b'])
    const narrowed = filterByVisibility(items, viewerB, 'mine', { teamKey: 'team-a' })
    expect(narrowed.map((i) => i.id)).toEqual(['b-shared-a'])
  })

  it('team 只看本人有权 teamKey 的 shared 条目', () => {
    const team = filterByVisibility(items, viewerB, 'team')
    expect(team.map((i) => i.id)).toEqual(['b-shared-b'])
  })

  it('all 为 mine 与 team 并集且按 id 去重、不含他人 private', () => {
    const all = filterByVisibility(items, viewerB, 'all')
    expect(all.map((i) => i.id)).toEqual(['b-priv', 'b-shared-b', 'b-shared-a'])
    expect(all.filter((i) => i.id === 'b-shared-b').length).toBe(1)
    expect(all.some((i) => i.id === 'a-priv')).toBe(false)
    expect(all.some((i) => i.id === 'a-shared-a')).toBe(false)
  })

  it('超管 allTeams=true 在 team 作用域可见各团队 shared，但仍拿不到 A 的 private', () => {
    const adminViewer = { userId: 'admin-1', role: 'super_admin', isSuperAdmin: true, teamKeys: [], allTeams: true }
    const teamAll = filterByVisibility(items, adminViewer, 'team')
    expect(teamAll.map((i) => i.id).sort()).toEqual(['a-shared-a', 'b-shared-a', 'b-shared-b'])
    const allScope = filterByVisibility(items, adminViewer, 'all')
    expect(allScope.some((i) => i.id === 'a-priv')).toBe(false)
    expect(allScope.some((i) => i.id === 'b-priv')).toBe(false)
  })

  it('越权兜底：teamKeys 只有 team-b 却传 opts.teamKey=team-a 时 team 结果为空', () => {
    const res = filterByVisibility(items, viewerB, 'team', { teamKey: 'team-a' })
    expect(res).toEqual([])
    const allowed = filterByVisibility(items, viewerB, 'team', { teamKey: 'team-b' })
    expect(allowed.map((i) => i.id)).toEqual(['b-shared-b'])
  })

  it('先按可见性过滤再截断：前面堆多条本人 private 时 limit=1 仍返回可见 shared', () => {
    const noisy: ContextItem[] = [
      makeItem({ id: 'p1', ownerUserId: 'user-b', visibility: 'private', updatedAt: '2026-12-22T01:00:00.000Z' }),
      makeItem({ id: 'p2', ownerUserId: 'user-b', visibility: 'private', updatedAt: '2026-12-22T02:00:00.000Z' }),
      makeItem({
        id: 's1',
        ownerUserId: 'user-a',
        visibility: 'shared',
        teamKey: 'team-b',
        sharedText: 'Public Hit Word',
        updatedAt: '2026-12-21T01:00:00.000Z',
      }),
    ]
    const res = filterByVisibility(noisy, viewerB, 'team', { limit: 1 })
    expect(res.map((i) => i.id)).toEqual(['s1'])
    const qRes = filterByVisibility(noisy, viewerB, 'team', { q: 'hit word' })
    expect(qRes.map((i) => i.id)).toEqual(['s1'])
    const clamped = filterByVisibility(noisy, viewerB, 'team', { limit: 0 })
    expect(clamped.length).toBe(1)
  })

  it('非属主投影用 sharedText 替换 text，绝不在 sharedText 为空时回退私有原文', () => {
    const leaky = [
      makeItem({
        id: 'leak-1',
        ownerUserId: 'user-a',
        visibility: 'shared',
        teamKey: 'team-b',
        text: 'SECRET-PII-RAW',
        sharedText: 'safe text',
        updatedAt: '2026-12-22T03:00:00.000Z',
      }),
      makeItem({
        id: 'leak-null',
        ownerUserId: 'user-a',
        visibility: 'shared',
        teamKey: 'team-b',
        text: 'SECRET-NULL-FALLBACK',
        sharedText: null,
        updatedAt: '2026-12-22T02:00:00.000Z',
      }),
    ]
    const seenByB = filterByVisibility(leaky, viewerB, 'team')
    const target = seenByB.find((i) => i.id === 'leak-1')
    const nullShared = seenByB.find((i) => i.id === 'leak-null')
    expect(target?.text).toBe('safe text')
    expect(nullShared?.text).toBe('')
    expect(JSON.stringify(seenByB)).not.toContain('SECRET-PII-RAW')
    expect(JSON.stringify(seenByB)).not.toContain('SECRET-NULL-FALLBACK')

    const viewerA = { userId: 'user-a', role: 'user', isSuperAdmin: false, teamKeys: ['team-a'], allTeams: false }
    const seenByOwner = filterByVisibility(leaky, viewerA, 'mine')
    expect(seenByOwner.find((i) => i.id === 'leak-1')?.text).toBe('SECRET-PII-RAW')
  })

  it('排序按 updatedAt 降序、平手按 id 升序，limit 夹在 1..200', () => {
    const tied = [
      makeItem({ id: 'ctx-b', ownerUserId: 'user-b', updatedAt: '2026-12-22T00:00:00.000Z' }),
      makeItem({ id: 'ctx-a', ownerUserId: 'user-b', updatedAt: '2026-12-22T00:00:00.000Z' }),
    ]
    const out = filterByVisibility(tied, viewerB, 'mine', { limit: 999 })
    expect(out.map((i) => i.id)).toEqual(['ctx-a', 'ctx-b'])
    expect(MAX_POOL_ITEMS).toBe(5000)
    expect(MAX_ITEM_TEXT).toBe(2000)
    expect(MAX_SOURCE_REF).toBe(200)
  })
})

describe('pool-store', () => {
  let tmpDir = ''
  let prevStore: string | undefined
  let prevLocal: string | undefined

  beforeEach(() => {
    prevStore = process.env.CONTEXT_SHARE_STORE
    prevLocal = process.env.AISTUDIO_LOCAL_OPERATOR
    tmpDir = mkdtempSync(join(tmpdir(), 'ctxshare-pool-'))
    process.env.CONTEXT_SHARE_STORE = tmpDir
    delete process.env.AISTUDIO_LOCAL_OPERATOR
  })

  afterEach(() => {
    if (prevStore === undefined) delete process.env.CONTEXT_SHARE_STORE
    else process.env.CONTEXT_SHARE_STORE = prevStore
    if (prevLocal === undefined) delete process.env.AISTUDIO_LOCAL_OPERATOR
    else process.env.AISTUDIO_LOCAL_OPERATOR = prevLocal
    rmSync(tmpDir, { recursive: true, force: true })
  })

  it('createPrivateItem 恒 private（多余 visibility 字段被忽略），文件权限 0o600', () => {
    const extra = { kind: 'decision' as ContextKind, text: '  结论：走原子写  ', sourceRef: 'session:abc', visibility: 'shared' }
    const item = createPrivateItem(OWNER, extra)
    expect(item.visibility).toBe('private')
    expect(item.sharedText).toBeNull()
    expect(item.teamKey).toBeNull()
    expect(item.sharedAt).toBeNull()
    expect(item.revision).toBe(1)
    expect(item.id).toBe('ctx-00001')
    expect(item.text).toBe('结论：走原子写')
    expect(item.lineageKey).toBe('session:abc')
    expect(item.contentHash).toMatch(/^[0-9a-f]{64}$/)
    expect(statSync(poolFilePath()).mode & 0o777).toBe(0o600)
    expect(listPoolItems().length).toBe(1)
  })

  it('createPrivateItem 校验空文本、超长文本、非法 kind 与来源长度，lineageKey 可自定义', () => {
    const e1 = captureError(() => createPrivateItem(OWNER, { kind: 'fact', text: '   ', sourceRef: 's1' }))
    const e2 = captureError(() =>
      createPrivateItem(OWNER, { kind: 'fact', text: 'x'.repeat(MAX_ITEM_TEXT + 1), sourceRef: 's1' }),
    )
    const e3 = captureError(() =>
      createPrivateItem(OWNER, { kind: 'unknown' as ContextKind, text: 'ok', sourceRef: 's1' }),
    )
    const e4 = captureError(() =>
      createPrivateItem(OWNER, { kind: 'fact', text: 'ok', sourceRef: 's'.repeat(MAX_SOURCE_REF + 1) }),
    )
    expect(e1.status).toBe(400)
    expect(e2.status).toBe(400)
    expect(e3.code).toBe('invalid_kind')
    expect(e4.status).toBe(400)
    const custom = createPrivateItem(OWNER, { kind: 'fact', text: '有族谱', sourceRef: 's1', lineageKey: 'family-1' })
    expect(custom.lineageKey).toBe('family-1')
  })

  it('非属主 share 抛 403 not_item_owner（super_admin 也不豁免），不存在 404，空 teamKey 400', () => {
    const item = createPrivateItem(OWNER, { kind: 'fact', text: '待共享', sourceRef: 's1' })
    const adminShare = captureError(() => shareItem(ADMIN_ACTOR, item.id, { teamKey: 'team-a', user: null }))
    const otherShare = captureError(() => shareItem(OTHER, item.id, { teamKey: 'team-a', user: null }))
    const missing = captureError(() => shareItem(OWNER, 'ctx-99999', { teamKey: 'team-a', user: { role: 'user', profiles: ['team-a'] } }))
    const emptyKey = captureError(() => shareItem(OWNER, item.id, { teamKey: '   ', user: { role: 'user', profiles: ['team-a'] } }))
    expect(adminShare.status).toBe(403)
    expect(adminShare.code).toBe('not_item_owner')
    expect(otherShare.code).toBe('not_item_owner')
    expect(missing.status).toBe(404)
    expect(missing.code).toBe('item_not_found')
    expect(emptyKey.status).toBe(400)
    expect(emptyKey.code).toBe('invalid_team_key')
    expect(listPoolItems()[0]?.visibility).toBe('private')
  })

  it('本人 share 成功：原 text 不变、sharedText 脱敏、文件含 ***、同团队重复 share 幂等不改写文件', () => {
    const raw = '手机号 13812345678，邮箱 a@b.com'
    const created = createPrivateItem(OWNER, { kind: 'experience', text: raw, sourceRef: 's1' })
    const shared = shareItem(OWNER, created.id, { teamKey: 'team-a', user: { role: 'user', profiles: ['team-a'] } })
    expect(shared.visibility).toBe('shared')
    expect(shared.teamKey).toBe('team-a')
    expect(shared.text).toBe(raw)
    expect(shared.sharedText).not.toContain('13812345678')
    expect(shared.sharedText).toContain('***')
    expect(shared.revision).toBe(2)
    expect(shared.sharedBy).toBe(OWNER.id)
    expect(shared.sharedAt).toBeTruthy()
    const onDisk = readFileSync(poolFilePath(), 'utf8')
    expect(onDisk).toContain('***')
    expect(onDisk).toContain(raw)

    const fileIno = statSync(poolFilePath()).ino
    const again = shareItem(OWNER, created.id, { teamKey: 'team-a', user: { role: 'user', profiles: ['team-a'] } })
    expect(again.revision).toBe(2)
    expect(statSync(poolFilePath()).ino).toBe(fileIno)
  })

  it('含密钥条目 share 抛 422 secret_in_text，错误不含密钥原值且磁盘未落 shared', () => {
    const secret = 'sk-proj-ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
    const created = createPrivateItem(OWNER, { kind: 'note', text: `密钥备份 ${secret}`, sourceRef: 's1' })
    const before = readFileSync(poolFilePath(), 'utf8')
    const err = captureError(() => shareItem(OWNER, created.id, { teamKey: 'team-a', user: { role: 'user', profiles: ['team-a'] } }))
    expect(err.status).toBe(422)
    expect(err.code).toBe('secret_in_text')
    expect(err.message + JSON.stringify(err.problems)).not.toContain(secret)
    expect(Array.isArray(err.problems)).toBe(true)
    expect(readFileSync(poolFilePath(), 'utf8')).toBe(before)
    expect(listPoolItems()[0]?.sharedText).toBeNull()
  })

  it('CAS：expectedRevision 不匹配抛 409 revision_conflict，匹配则共享成功', () => {
    const created = createPrivateItem(OWNER, { kind: 'fact', text: '版本控制', sourceRef: 's1' })
    const conflict = captureError(() => shareItem(OWNER, created.id, { teamKey: 'team-a', user: { role: 'user', profiles: ['team-a'] }, expectedRevision: 99 }))
    expect(conflict.status).toBe(409)
    expect(conflict.code).toBe('revision_conflict')
    const ok = shareItem(OWNER, created.id, { teamKey: 'team-a', user: { role: 'user', profiles: ['team-a'] }, expectedRevision: created.revision })
    expect(ok.revision).toBe(created.revision + 1)
  })

  it('unshare 后回 private、sharedText 与 teamKey 清空、revision 递增；重复撤回幂等且非属主拒绝', () => {
    const created = createPrivateItem(OWNER, { kind: 'fact', text: '公开再撤回', sourceRef: 's1' })
    const shared = shareItem(OWNER, created.id, { teamKey: 'team-a', user: { role: 'user', profiles: ['team-a'] } })
    const adminUnshare = captureError(() => unshareItem(ADMIN_ACTOR, created.id))
    expect(adminUnshare.status).toBe(403)
    expect(adminUnshare.code).toBe('not_item_owner')
    const unshared = unshareItem(OWNER, created.id)
    expect(unshared.visibility).toBe('private')
    expect(unshared.sharedText).toBeNull()
    expect(unshared.teamKey).toBeNull()
    expect(unshared.unsharedAt).toBeTruthy()
    expect(unshared.revision).toBe(shared.revision + 1)
    expect(unshared.text).toBe('公开再撤回')
    const again = unshareItem(OWNER, created.id)
    expect(again.revision).toBe(unshared.revision)
  })

  it('pool.json 损坏（坏 JSON 或非对象结构）时读取与创建均抛错且不覆盖坏文件', () => {
    createPrivateItem(OWNER, { kind: 'fact', text: '先落一条', sourceRef: 's1' })
    const file = poolFilePath()
    writeFileSync(file, '{ broken json', 'utf8')
    expect(() => listPoolItems()).toThrow()
    expect(() => createPrivateItem(OWNER, { kind: 'fact', text: '不应写入', sourceRef: 's1' })).toThrow()
    expect(readFileSync(file, 'utf8')).toBe('{ broken json')

    writeFileSync(file, '[1,2,3]', 'utf8')
    expect(() => listPoolItems()).toThrow()
    expect(readFileSync(file, 'utf8')).toBe('[1,2,3]')
  })

  it('nextSeq 与既有 id 冲突时自动递增避让，列表按可见性端到端隔离', () => {
    createPrivateItem(OWNER, { kind: 'fact', text: 'A1', sourceRef: 's1' })
    mkdirSync(tmpDir, { recursive: true })
    const raw = JSON.parse(readFileSync(poolFilePath(), 'utf8')) as { items: ContextItem[]; nextSeq: number }
    raw.nextSeq = 1
    writeFileSync(poolFilePath(), JSON.stringify(raw), 'utf8')
    const second = createPrivateItem(OWNER, { kind: 'fact', text: 'B1 电话 13812345678', sourceRef: 's2' })
    expect(second.id).not.toBe('ctx-00001')
    expect(second.ownerUserId).toBe('user-a')

    const adminViewer = viewerContextOf({ role: 'super_admin' }, ADMIN_ACTOR, false)
    const otherItems = listPoolItems().map((it) =>
      it.id === second.id ? { ...it } : { ...it, ownerUserId: 'someone-else' },
    )
    expect(otherItems.length).toBe(2)
    expect(filterByVisibility(otherItems, adminViewer, 'all').every((it) => it.text !== 'A1')).toBe(true)
  })
})

describe('namespace-guard', () => {
  it('namespaceDirOf 对恶意或空输入产出安全确定段且不超过 80 字符', () => {
    expect(namespaceDirOf('alice')).toBe('alice')
    for (const raw of ['../../etc', '', '   ', '.', '..', 'a/b\\c', `${'x'.repeat(100)}..`]) {
      const dir = namespaceDirOf(raw)
      expect(dir.length).toBeGreaterThan(0)
      expect(dir.length).toBeLessThanOrEqual(80)
      expect(dir).not.toBe('.')
      expect(dir).not.toBe('..')
      expect(dir.includes('/')).toBe(false)
      expect(dir.includes('\\')).toBe(false)
    }
    expect(namespaceDirOf('张三')).toBe('张三')
    expect(namespaceDirOf('a/b')).not.toBe('a_b')
    expect(namespaceDirOf('alice@corp')).not.toBe(namespaceDirOf('alice_corp'))
    expect(namespaceDirOf('a/b')).not.toBe(namespaceDirOf('a_b'))
  })

  it('本人命名空间内的相对路径允许写入（含多级与中文段）', () => {
    expect(checkSharedPathWrite('alice', 'alice/a.md')).toEqual({ allowed: true, code: 'ok', reason: '在本人命名空间内' })
    expect(checkSharedPathWrite('alice', './alice/sub/b.md').allowed).toBe(true)
    expect(checkSharedPathWrite('张三', '张三/笔记.md').allowed).toBe(true)
  })

  it('跨命名空间与上级目录穿越拒绝（原始段先查 .. 防 a/../b 绕过）', () => {
    const foreign = checkSharedPathWrite('alice', 'bob/a.md')
    expect(foreign.allowed).toBe(false)
    expect(foreign.code).toBe('foreign-namespace')
    const cases = ['../bob/a.md', 'alice/../../b.md', 'alice/../bob/a.md', 'alice//b.md', 'alice/b.md/']
    for (const rel of cases) {
      const res = checkSharedPathWrite('alice', rel)
      expect(res.allowed).toBe(false)
      expect(res.code).toBe('path-traversal')
    }
  })

  it('绝对路径、Windows 盘符、反斜杠、NUL、空路径与非法 ownerNamespace 全部拒绝', () => {
    const rejections: Array<[string, string, string]> = [
      ['alice', '/tmp/x', 'absolute-path'],
      ['alice', 'C:/x', 'absolute-path'],
      ['alice', 'C:\\x', 'backslash'],
      ['alice', 'alice\\a.md', 'backslash'],
      ['alice', 'alice/a\0.md', 'nul-byte'],
      ['alice', '   ', 'empty-path'],
      ['..', 'alice/a.md', 'invalid-owner'],
      ['.', 'a.md', 'invalid-owner'],
      ['a/b', 'a/b/a.md', 'invalid-owner'],
      ['', 'alice/a.md', 'invalid-owner'],
    ]
    for (const [owner, rel, expectedCode] of rejections) {
      const res = checkSharedPathWrite(owner, rel)
      expect(res.allowed).toBe(false)
      expect(res.code).toBe(expectedCode)
      expect(res.reason.length).toBeGreaterThan(0)
    }
  })
})


describe('防御纵深：pool.json 被手工改坏出现 private 却带 teamKey 的脏行', () => {
  it('matchTeam 的 visibility 条件独立拦截脏行 private，而非只依赖 teamKey 为 null 不变量', () => {
    const dirty: ContextItem = {
      id: 'dirty-1',
      kind: 'note',
      text: 'DIRTY_PRIVATE_CANARY',
      sharedText: 'DIRTY_SHARED_TEXT',
      ownerUserId: 'user-a',
      visibility: 'private',
      teamKey: 'team-a',
      sourceRef: 'manual-edit',
      contentHash: 'h',
      lineageKey: 'l',
      subjectKey: null,
      value: null,
      ownerTag: null,
      revision: 1,
      createdAt: '2026-12-22T00:00:00.000Z',
      updatedAt: '2026-12-22T00:00:00.000Z',
      sharedAt: null,
      sharedBy: null,
      unsharedAt: null,
    }
    const viewerB = viewerContextOf({ id: 'u-b', role: 'user', profiles: ['team-a'] }, OTHER, false)
    const viewerAdmin = viewerContextOf({ id: 'u-admin', role: 'super_admin' }, ADMIN_ACTOR, false)
    expect(filterByVisibility([dirty], viewerB, 'team')).toEqual([])
    expect(filterByVisibility([dirty], viewerB, 'all')).toEqual([])
    expect(filterByVisibility([dirty], viewerAdmin, 'team')).toEqual([])
    expect(filterByVisibility([dirty], viewerAdmin, 'all')).toEqual([])
    // 本人 mine 仍能看到自己名下的条目
    const viewerOwner = viewerContextOf({ id: 'u-a', role: 'user', profiles: ['team-a'] }, OWNER, false)
    expect(filterByVisibility([dirty], viewerOwner, 'mine').map((x) => x.id)).toEqual(['dirty-1'])
  })
})
