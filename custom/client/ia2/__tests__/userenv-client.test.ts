// N01 客户端纯函数守门：敏感判定（与服务端同源规则）、掩码形态、编辑态矩阵、
// 保存载荷构造（掩码回传=保持现值的往返语义）。
// 2026-12-25 变更一补：保存载荷带版本号、视图过期判定、回滚请求参数、备份名到可读时间。
import { describe, expect, it } from 'vitest'
import {
  backupLabel, backupTimeLabel, buildPutEntries, buildRollbackRequest, buildSavePayload, editStateOf,
  hasSensitiveDraft, isSensitiveEnvKey, isStaleRevision, maskEnvValue, needsSensitiveConfirm,
  rollbackSensitiveKeys, type EnvRow,
} from '../utils/userenv'

function row(partial: Partial<EnvRow>): EnvRow {
  return { key: 'K', value: 'v', sensitive: false, edited: false, draft: '', ...partial }
}

describe('isSensitiveEnvKey —— 与服务端 SENSITIVE_KEY_RE 同源', () => {
  it('KEY/TOKEN/SECRET/PASSWORD/PASS/credential 命中即敏感（不区分大小写）', () => {
    for (const k of ['API_KEY', 'apikey', 'AUTH_TOKEN', 'CLIENT_SECRET', 'DB_PASSWORD', 'PASS', 'MY_PASSPHRASE', 'db_credentials']) {
      expect(isSensitiveEnvKey(k), k).toBe(true)
    }
  })
  it('子串命中宁滥勿漏（MONKEY 含 KEY）；普通配置键不误伤', () => {
    expect(isSensitiveEnvKey('MONKEY_TEST')).toBe(true)
    for (const k of ['MODEL', 'HTTP_PORT', 'TEMPERATURE', 'BASE_URL', 'LOG_LEVEL']) {
      expect(isSensitiveEnvKey(k), k).toBe(false)
    }
  })
})

describe('maskEnvValue', () => {
  it('掩码形态 ***len=N***（N=值长度，空值为 0）', () => {
    expect(maskEnvValue('abcde')).toBe('***len=5***')
    expect(maskEnvValue('')).toBe('***len=0***')
  })
})

describe('editStateOf —— 编辑态矩阵', () => {
  it('非敏感=plain（明文就地编辑）', () => {
    expect(editStateOf(row({ sensitive: false, edited: true }))).toBe('plain')
    expect(editStateOf(row({ sensitive: false, edited: false }))).toBe('plain')
  })
  it('敏感未动=sensitive-intact（只显掩码）；打开草稿框=sensitive-editing（空草稿也是）', () => {
    expect(editStateOf(row({ sensitive: true, edited: false }))).toBe('sensitive-intact')
    expect(editStateOf(row({ sensitive: true, edited: true, draft: '' }))).toBe('sensitive-editing')
    expect(editStateOf(row({ sensitive: true, edited: true, draft: 'x' }))).toBe('sensitive-editing')
  })
})

describe('确认位判定', () => {
  it('只有「敏感＋已编辑＋非空草稿」才需要确认；空草稿=保持现值不算变更', () => {
    expect(hasSensitiveDraft(row({ sensitive: true, edited: true, draft: 'x' }))).toBe(true)
    expect(hasSensitiveDraft(row({ sensitive: true, edited: true, draft: '' }))).toBe(false)
    expect(hasSensitiveDraft(row({ sensitive: true, edited: false, draft: 'x' }))).toBe(false)
    expect(hasSensitiveDraft(row({ sensitive: false, edited: true, draft: 'x' }))).toBe(false)
  })
  it('needsSensitiveConfirm：任一行需确认即 true', () => {
    expect(needsSensitiveConfirm([
      row({ key: 'MODEL', sensitive: false, edited: true, draft: 'new' }),
      row({ key: 'TOKEN', sensitive: true, edited: false }),
    ])).toBe(false)
    expect(needsSensitiveConfirm([
      row({ key: 'MODEL' }),
      row({ key: 'TOKEN', sensitive: true, edited: true, draft: 'new' }),
    ])).toBe(true)
  })
})

describe('buildPutEntries —— 掩码回传=保持现值', () => {
  it('非敏感行回传明文（含就地编辑后的值）；敏感未动行掩码原样回传；草稿行用草稿；键名去空白', () => {
    const rows = [
      row({ key: ' MODEL ', value: 'glm-4.7', edited: false }),
      row({ key: 'MODEL2', value: 'old', edited: false }), // 非敏感未动也回传明文
      row({ key: 'API_TOKEN', value: '***len=6***', sensitive: true, edited: false }),
      row({ key: 'API_KEY', value: '***len=3***', sensitive: true, edited: true, draft: 'brand-new' }),
      row({ key: 'DB_PASS', value: '***len=8***', sensitive: true, edited: true, draft: '' }),
    ]
    expect(buildPutEntries(rows)).toEqual([
      { key: 'MODEL', value: 'glm-4.7' },
      { key: 'MODEL2', value: 'old' },
      { key: 'API_TOKEN', value: '***len=6***' }, // 掩码串回传 → 服务端解析为保持现值
      { key: 'API_KEY', value: 'brand-new' },
      { key: 'DB_PASS', value: '***len=8***' }, // 空草稿=保持现值（防误清空）
    ])
  })
})

describe('buildSavePayload —— 保存载荷带读取到的版本号', () => {
  const ENTRIES = [
    { key: 'API_TOKEN', value: '***len=6***' }, // 敏感未动：掩码回传
    { key: 'MODEL', value: 'glm-5.3' }, // 非敏感行：就地改在 value 上
  ]
  const rows = [
    row({ key: 'API_TOKEN', value: '***len=6***', sensitive: true, edited: false }),
    row({ key: 'MODEL', value: 'glm-5.3', edited: true }),
  ]
  it('读到过版本号：expectedRevision 原样带上；null 也带（读到时文件尚不存在，是有效前置值）', () => {
    expect(buildSavePayload(rows, false, 'f'.repeat(64))).toEqual({
      entries: ENTRIES,
      confirmSensitive: false,
      expectedRevision: 'f'.repeat(64),
    })
    expect(buildSavePayload(rows, true, null)).toEqual({
      entries: ENTRIES,
      confirmSensitive: true,
      expectedRevision: null,
    })
  })
  it('从没读到过版本号（undefined）：不带该字段——服务端带了才校验，不带=行为不变', () => {
    const payload = buildSavePayload(rows, false, undefined)
    expect(payload).toEqual({
      entries: ENTRIES,
      confirmSensitive: false,
    })
    expect(payload).not.toHaveProperty('expectedRevision')
    expect(JSON.stringify(payload)).not.toContain('expectedRevision')
  })
})

describe('isStaleRevision —— 只认 409 加 stale_revision', () => {
  it('视图过期为 true；别的 409、别的状态码、没有回包都为 false', () => {
    expect(isStaleRevision(409, { ok: false, code: 'stale_revision', currentRevision: 'b'.repeat(64) })).toBe(true)
    expect(isStaleRevision(409, { ok: false, code: 'sensitive_unconfirmed', problems: ['API_TOKEN'] })).toBe(false)
    expect(isStaleRevision(409, { ok: false, error: 'x' })).toBe(false)
    expect(isStaleRevision(500, { ok: false, code: 'stale_revision' })).toBe(false)
    expect(isStaleRevision(409, undefined)).toBe(false)
    expect(isStaleRevision(409, null)).toBe(false)
  })
})

describe('buildRollbackRequest —— 回滚调用的参数', () => {
  it('POST 到该档案的回滚端点；请求体={备份名, 确认位}；档案名做 URL 编码', () => {
    expect(buildRollbackRequest('default', '.env.bak-2026-11-04T08-00-00-000Z', false)).toEqual({
      url: '/api/userenv/profiles/default/env/rollback',
      init: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ backup: '.env.bak-2026-11-04T08-00-00-000Z', confirmSensitive: false }),
      },
    })
    const confirmed = buildRollbackRequest('a b', '.env.bak-manual', true)
    expect(confirmed.url).toBe('/api/userenv/profiles/a%20b/env/rollback')
    expect(confirmed.init.method).toBe('POST')
    expect(JSON.parse(confirmed.init.body as string)).toEqual({ backup: '.env.bak-manual', confirmSensitive: true })
  })
})

describe('rollbackSensitiveKeys —— 回滚须确认敏感值时取键名清单', () => {
  it('409 sensitive_unconfirmed 返回键名清单；其它情形 null', () => {
    expect(rollbackSensitiveKeys(409, { ok: false, code: 'sensitive_unconfirmed', problems: ['API_TOKEN', 'DB_PASS'] }))
      .toEqual(['API_TOKEN', 'DB_PASS'])
    expect(rollbackSensitiveKeys(409, { ok: false, code: 'sensitive_unconfirmed' })).toEqual([])
    expect(rollbackSensitiveKeys(409, { ok: false, code: 'stale_revision' })).toBeNull()
    expect(rollbackSensitiveKeys(404, { ok: false, code: 'sensitive_unconfirmed' })).toBeNull()
    expect(rollbackSensitiveKeys(200, { ok: true })).toBeNull()
  })
})

describe('backupTimeLabel / backupLabel —— 备份名到可读时间', () => {
  it('时间戳形态的备份名换算成本地时间；其它名字返回 null，backupLabel 退回文件名', () => {
    const label = backupTimeLabel('.env.bak-2026-11-04T08-00-00-000Z')
    // 期望值用同一时刻按本机时区现算，测试不写死时区
    const at = new Date('2026-11-04T08:00:00.000Z')
    const pad = (n: number): string => String(n).padStart(2, '0')
    expect(label).toBe(`${at.getFullYear()}/${at.getMonth() + 1}/${at.getDate()} ${pad(at.getHours())}:${pad(at.getMinutes())}:${pad(at.getSeconds())}`)
    expect(backupLabel('.env.bak-2026-11-04T08-00-00-000Z')).toBe(label)
    for (const other of [
      '.env.bak-manual', '.env', '.env.bak-2026-13-40T08-00-00-000Z', '.env.bak-2026-11-04T08:00:00.000Z', 'x.env.bak-2026-11-04T08-00-00-000Z',
    ]) {
      expect(backupTimeLabel(other), other).toBeNull()
      expect(backupLabel(other), other).toBe(other)
    }
  })
})
