// userenv 域守门（N01）：读解析/脱敏回显、写原子替换+备份保留/敏感确认位 409/幂等、
// 审计行落地、profile 名路径逃逸拒绝、REST 面形状（照 pending-controller 测试范式）。
// 2026-12-25 变更一补：revision/backups 读面、版本前置（带了才校验）、回滚按字节恢复、
// 备份名白名单与符号链接拒绝、回滚审计行。
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import Koa from 'koa'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { PlatformPrincipal } from '../../../platform/contracts/identity'
import { platformRoutePolicies } from '../../../../registries/server/platform-route-policy'
import {
  BackupNotFoundError, EnvValidationError, InvalidBackupError, SensitiveUnconfirmedError, StaleRevisionError,
  auditUserenvChange, isSensitiveEnvKey, isValidBackupName, isValidProfileName, listBackups, maskEnvValue,
  parseEnvText, readProfileEnv, rollbackProfileEnv, serializeEnvEntries, writeProfileEnv,
} from '../env-store'

let home: string
let webui: string

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'userenv-home-'))
  webui = mkdtempSync(join(tmpdir(), 'userenv-webui-'))
  process.env.HERMES_HOME = home
  process.env.HERMES_WEB_UI_HOME = webui
})

afterEach(() => {
  delete process.env.HERMES_HOME
  delete process.env.HERMES_WEB_UI_HOME
  rmSync(home, { recursive: true, force: true })
  rmSync(webui, { recursive: true, force: true })
})

function makeProfile(name: string, envText?: string): string {
  const dir = join(home, 'profiles', name)
  mkdirSync(dir, { recursive: true })
  if (envText !== undefined) writeFileSync(join(dir, '.env'), envText)
  return dir
}

/** 与实现无关的期望值：直接按 SHA-256 现算 */
const sha = (data: string | Buffer): string => createHash('sha256').update(data).digest('hex')
/** 审计行（文件不存在=空） */
function auditLines(): string[] {
  try {
    return readFileSync(join(webui, 'userenv-audit.jsonl'), 'utf8').split('\n').filter(Boolean)
  } catch {
    return []
  }
}

describe('profile 名校验（路径逃逸红线）', () => {
  it('合法名放行：字母数字点连线下划线', () => {
    for (const ok of ['default', 'a.b-c_d', 'P1', 'worker-01']) expect(isValidProfileName(ok)).toBe(true)
  })
  it('拒绝 .. / . / 绝对路径 / 含斜杠 / 空名', () => {
    for (const bad of ['..', '.', '', '/tmp/evil', 'a/b', 'a b', '../x']) {
      expect(isValidProfileName(bad)).toBe(false)
    }
  })
})

describe('敏感判定与掩码', () => {
  it('key 含 KEY/TOKEN/SECRET/PASSWORD/PASS/credential（不区分大小写）即敏感；子串命中宁滥勿漏', () => {
    for (const k of ['API_KEY', 'AUTH_TOKEN', 'CLIENT_SECRET', 'DB_PASSWORD', 'PASS', 'MY_PASSPHRASE', 'db_credentials', 'apikey']) {
      expect(isSensitiveEnvKey(k)).toBe(true)
    }
    expect(isSensitiveEnvKey('MONKEY_TEST')).toBe(true) // KEY 子串命中，按规则判敏感
    for (const k of ['MODEL', 'HTTP_PORT', 'TEMPERATURE', 'BASE_URL']) {
      expect(isSensitiveEnvKey(k)).toBe(false)
    }
  })
  it('掩码形态 ***len=N***，N=值长度', () => {
    expect(maskEnvValue('abc')).toBe('***len=3***')
    expect(maskEnvValue('')).toBe('***len=0***')
  })
})

describe('parseEnvText / serializeEnvEntries', () => {
  it('容忍注释/空行/引号值/export 前缀；行内 # 属于值；畸形行跳过', () => {
    const text = [
      '# 整行注释',
      '',
      'MODEL=glm-4.7',
      'export PORT=8080',
      'GREETING="hello world"',
      "SINGLE='quoted value'",
      'INLINE=value # 行内注释属于值',
      'NOVALUE=',
      'MALFORMED_LINE_NO_EQ',
      '=EMPTY_KEY',
    ].join('\n')
    const map = new Map(parseEnvText(text).map((e) => [e.key, e.value]))
    expect(map.get('MODEL')).toBe('glm-4.7')
    expect(map.get('PORT')).toBe('8080')
    expect(map.get('GREETING')).toBe('hello world')
    expect(map.get('SINGLE')).toBe('quoted value')
    expect(map.get('INLINE')).toBe('value # 行内注释属于值')
    expect(map.get('NOVALUE')).toBe('')
    expect(map.has('MALFORMED_LINE_NO_EQ')).toBe(false)
    expect(map.has('EMPTY_KEY')).toBe(false)
  })
  it('序列化按键排序；首尾空白值包双引号；空表=空文件', () => {
    expect(serializeEnvEntries([{ key: 'B', value: '2' }, { key: 'A', value: '1' }])).toBe('A=1\nB=2\n')
    expect(serializeEnvEntries([{ key: 'SPACED', value: ' x ' }])).toBe('SPACED=" x "\n')
    expect(serializeEnvEntries([])).toBe('')
  })
})

describe('readProfileEnv', () => {
  it('敏感键值脱敏回显、非敏感原值、条目按键排序', () => {
    makeProfile('p1', 'API_TOKEN=supersecret\nMODEL=glm-4.7\nDB_PASSWORD=hunter2\n')
    const view = readProfileEnv('p1')
    expect(view.missing).toBe(false)
    expect(view.entries.map((e) => e.key)).toEqual(['API_TOKEN', 'DB_PASSWORD', 'MODEL'])
    const token = view.entries[0]
    expect(token.sensitive).toBe(true)
    expect(token.valueMasked).toBe('***len=11***')
    expect(token.valueLength).toBe(11)
    const model = view.entries[2]
    expect(model.sensitive).toBe(false)
    expect(model.valueMasked).toBe('glm-4.7')
  })
  it('.env 未建=空表+missing=true（fail-soft，不 404）', () => {
    makeProfile('p2')
    const view = readProfileEnv('p2')
    expect(view.missing).toBe(true)
    expect(view.entries).toEqual([])
  })
  it('非法名读取拒绝', () => {
    expect(() => readProfileEnv('..')).toThrow(EnvValidationError)
  })
})

describe('writeProfileEnv', () => {
  it('原子替换：内容按键排序落盘，写前备份 .env.bak-*', () => {
    const dir = makeProfile('w1', 'MODEL=old\nTOKEN=keepme\n')
    const t0 = Date.parse('2026-11-04T08:00:00Z')
    const r = writeProfileEnv('w1', [{ key: 'MODEL', value: 'new' }, { key: 'TOKEN', value: '***len=6***' }], { actor: 'tester', now: t0 })
    expect(r.written).toBe(true)
    expect(r.changedKeys).toEqual(['MODEL'])
    expect(r.backup).toMatch(/^\.env\.bak-2026-11-04T08-00-00/)
    expect(readdirSync(dir).filter((n) => n.startsWith('.env.bak-'))).toHaveLength(1)
    expect(readFileSync(join(dir, '.env'), 'utf8')).toBe('MODEL=new\nTOKEN=keepme\n')
    // 敏感值原样保留：掩码回传不覆盖真值
    const view = readProfileEnv('w1')
    expect(view.entries.find((e) => e.key === 'TOKEN')?.valueMasked).toBe('***len=6***')
  })

  it('备份保留最近 5 份：连续 7 次写后只剩 5 个 .env.bak-*，最旧的被清', () => {
    const dir = makeProfile('w2', 'N=0\n')
    for (let i = 1; i <= 7; i++) {
      writeProfileEnv('w2', [{ key: 'N', value: String(i) }], { now: Date.parse('2026-11-04T08:00:00Z') + i * 1000 })
    }
    const baks = readdirSync(dir).filter((n) => n.startsWith('.env.bak-')).sort()
    expect(baks).toHaveLength(5)
    expect(baks[0]).toContain('08-00-03') // 前两份（01/02）已清
    expect(readFileSync(join(dir, '.env'), 'utf8')).toBe('N=7\n')
  })

  it('敏感值变更须 confirmSensitive，否则抛 409 载荷（键名清单）；确认后放行', () => {
    makeProfile('w3', 'API_TOKEN=old-value\n')
    const change = [{ key: 'API_TOKEN', value: 'brand-new' }]
    try {
      writeProfileEnv('w3', change)
      expect.unreachable('未确认的敏感变更应抛错')
    } catch (e) {
      expect(e).toBeInstanceOf(SensitiveUnconfirmedError)
      expect((e as SensitiveUnconfirmedError).problems).toEqual(['API_TOKEN'])
    }
    // 未确认前文件未被改动
    expect(readProfileEnv('w3').entries[0].valueMasked).toBe('***len=9***')
    const okRes = writeProfileEnv('w3', change, { confirmSensitive: true, actor: 'tester' })
    expect(okRes.written).toBe(true)
    expect(okRes.changedKeys).toEqual(['API_TOKEN'])
  })

  it('新增敏感键同样须确认位', () => {
    makeProfile('w4', 'MODEL=m\n')
    expect(() => writeProfileEnv('w4', [{ key: 'MODEL', value: 'm' }, { key: 'NEW_SECRET', value: 'x' }]))
      .toThrow(SensitiveUnconfirmedError)
    writeProfileEnv('w4', [{ key: 'MODEL', value: 'm' }, { key: 'NEW_SECRET', value: 'x' }], { confirmSensitive: true })
    expect(readProfileEnv('w4').entries.map((e) => e.key)).toEqual(['MODEL', 'NEW_SECRET'])
  })

  it('同键同值幂等跳写：不落盘不备份不审计', () => {
    const dir = makeProfile('w5', '# 注释保留\nMODEL=m\nTOKEN=tok\n')
    const r = writeProfileEnv('w5', [{ key: 'TOKEN', value: '***len=3***' }, { key: 'MODEL', value: 'm' }], { actor: 'tester' })
    expect(r.written).toBe(false)
    expect(r.changedKeys).toEqual([])
    expect(r.backup).toBeUndefined()
    expect(readdirSync(dir).filter((n) => n.startsWith('.env.bak-'))).toHaveLength(0)
    // 语义等价即跳写：原文件（含注释与行序）原样保留
    expect(readFileSync(join(dir, '.env'), 'utf8')).toBe('# 注释保留\nMODEL=m\nTOKEN=tok\n')
    expect(() => readFileSync(join(webui, 'userenv-audit.jsonl'))).toThrow()
  })

  it('删除键算变更：changedKeys 含被删键；删除敏感键不需确认位（entries 不含该键）', () => {
    makeProfile('w6', 'MODEL=m\nOLD_TOKEN=x\n')
    const r = writeProfileEnv('w6', [{ key: 'MODEL', value: 'm' }], { actor: 'tester' })
    expect(r.written).toBe(true)
    expect(r.changedKeys).toEqual(['OLD_TOKEN'])
    expect(readProfileEnv('w6').entries.map((e) => e.key)).toEqual(['MODEL'])
  })

  it('条目校验：非法键名/重复键/值含换行 → EnvValidationError', () => {
    makeProfile('w7')
    expect(() => writeProfileEnv('w7', [{ key: '1BAD', value: 'x' }])).toThrow(EnvValidationError)
    expect(() => writeProfileEnv('w7', [{ key: 'A', value: 'x' }, { key: 'A', value: 'y' }])).toThrow(EnvValidationError)
    expect(() => writeProfileEnv('w7', [{ key: 'A', value: 'x\ny' }])).toThrow(EnvValidationError)
    // 校验失败不落盘
    expect(readProfileEnv('w7').missing).toBe(true)
  })

  it('写审计行到 HERMES_WEB_UI_HOME/userenv-audit.jsonl：键名/操作者/时间，不落值', () => {
    makeProfile('w8', 'MODEL=m\n')
    const t = Date.parse('2026-11-04T09:30:00Z')
    writeProfileEnv('w8', [{ key: 'MODEL', value: 'n' }, { key: 'TOKEN', value: '***len=6***' }], { actor: 'auditor', now: t })
    const lines = readFileSync(join(webui, 'userenv-audit.jsonl'), 'utf8').trim().split('\n')
    expect(lines).toHaveLength(1)
    const row = JSON.parse(lines[0]) as { profile: string; changedKeys: string[]; actor: string; at: string }
    expect(row.profile).toBe('w8')
    expect(row.changedKeys).toEqual(['MODEL'])
    expect(row.actor).toBe('auditor')
    expect(row.at).toBe('2026-11-04T09:30:00.000Z')
    // 仓规第 6 条：审计不落敏感原值（此处 TOKEN 值本就未变也不得出现）
    expect(lines[0]).not.toContain('secret')
    expect(lines[0]).not.toContain('m=n')
  })
})

describe('auditUserenvChange（best-effort）', () => {
  it('直接落行；目录不存在自动创建', () => {
    auditUserenvChange({ profile: 'px', changedKeys: ['A', 'B'], actor: 'u1', at: Date.parse('2026-11-04T10:00:00Z') })
    const row = JSON.parse(readFileSync(join(webui, 'userenv-audit.jsonl'), 'utf8'))
    expect(row).toMatchObject({ profile: 'px', changedKeys: ['A', 'B'], actor: 'u1', at: '2026-11-04T10:00:00.000Z' })
  })
})

describe('readProfileEnv：revision 与 backups（规格 2026-12-25 变更一）', () => {
  it('revision=.env 原始字节的 SHA-256；文件未建=null 且 backups 为空', () => {
    const text = '# 备注\nAPI_TOKEN=fake-token\nMODEL=m\n'
    makeProfile('rv1', text)
    const view = readProfileEnv('rv1')
    expect(view.revision).toBe(sha(text))
    expect(view.revision).toMatch(/^[0-9a-f]{64}$/)
    expect(view.backups).toEqual([])
    makeProfile('rv1-empty')
    const empty = readProfileEnv('rv1-empty')
    expect(empty.missing).toBe(true)
    expect(empty.revision).toBeNull()
    expect(empty.backups).toEqual([])
  })

  it('revision 随内容变化：改值、只动注释、只调键序都会变（D2：取原始字节，不另记修订号）', () => {
    const dir = makeProfile('rv2', 'A=1\nB=2\n')
    const base = readProfileEnv('rv2').revision
    writeFileSync(join(dir, '.env'), 'A=1\nB=3\n')
    const changedValue = readProfileEnv('rv2').revision
    writeFileSync(join(dir, '.env'), 'B=2\nA=1\n')
    const reordered = readProfileEnv('rv2').revision
    writeFileSync(join(dir, '.env'), '# 只多一行注释\nA=1\nB=2\n')
    const commented = readProfileEnv('rv2').revision
    expect(new Set([base, changedValue, reordered, commented]).size).toBe(4)
    // 纯内容哈希：写回原内容，版本号回到原值
    writeFileSync(join(dir, '.env'), 'A=1\nB=2\n')
    expect(readProfileEnv('rv2').revision).toBe(base)
  })

  it('backups 新的在前；只列名字合白名单且是普通文件的备份（符号链接、目录、异名文件不算）', () => {
    const dir = makeProfile('rv3', 'A=1\n')
    writeFileSync(join(dir, '.env.bak-2026-11-03T08-00-00-000Z'), 'A=0\n')
    writeFileSync(join(dir, '.env.bak-2026-11-05T08-00-00-000Z'), 'A=2\n')
    writeFileSync(join(dir, '.env.bak-2026-11-04T08-00-00-000Z'), 'A=1\n')
    writeFileSync(join(dir, 'notes.txt'), 'x')
    writeFileSync(join(dir, '.env.bak-has.dot'), 'x')
    symlinkSync(join(dir, '.env'), join(dir, '.env.bak-2026-11-06T08-00-00-000Z'))
    mkdirSync(join(dir, '.env.bak-2026-11-07T08-00-00-000Z'))
    expect(readProfileEnv('rv3').backups).toEqual([
      '.env.bak-2026-11-05T08-00-00-000Z',
      '.env.bak-2026-11-04T08-00-00-000Z',
      '.env.bak-2026-11-03T08-00-00-000Z',
    ])
  })

  it('目录读不到时 backups 为空数组、不抛（读模型 fail-soft）；非法 profile 名同样返回空', () => {
    mkdirSync(join(home, 'profiles'), { recursive: true })
    // profile 路径是个普通文件：读目录必然失败
    writeFileSync(join(home, 'profiles', 'notadir'), 'x')
    expect(() => readProfileEnv('notadir')).not.toThrow()
    expect(readProfileEnv('notadir').backups).toEqual([])
    expect(listBackups('..')).toEqual([])
    expect(listBackups('no-such-profile')).toEqual([])
  })
})

describe('isValidBackupName（回滚备份名白名单，D5）', () => {
  it('只认 .env.bak- 后接字母数字连字符；分隔符、点、空后缀、其它前缀都拒', () => {
    for (const ok of ['.env.bak-2026-11-04T08-00-00-000Z', '.env.bak-manual', '.env.bak-A-b-9']) {
      expect(isValidBackupName(ok), ok).toBe(true)
    }
    for (const bad of [
      '', '.env', '.env.bak-', '.env.bak-a.b', '.env.bak-a/b', '.env.bak-a\\b', '.env.bak-..', '..',
      '../.env.bak-x', '/tmp/.env.bak-x', '.env.bak-a b', '.env.bak-a\u0000', 'sub/.env.bak-x', '.bak-x', 'x.env.bak-a',
    ]) {
      expect(isValidBackupName(bad), JSON.stringify(bad)).toBe(false)
    }
  })
})

describe('writeProfileEnv：版本前置 expectedRevision（D1 带了才校验）', () => {
  const backupNames = (dir: string): string[] => readdirSync(dir).filter((n) => n.startsWith('.env.bak-')).sort()

  it('视图过期即拒：抛 StaleRevisionError 并带 currentRevision；文件、备份、审计均无变化', () => {
    const dir = makeProfile('st1', 'MODEL=a\n')
    const seen = readProfileEnv('st1').revision
    // 另一人先改了这张表（不带版本号的写照常放行）
    writeProfileEnv('st1', [{ key: 'MODEL', value: 'b' }], { actor: 'other', now: Date.parse('2026-11-04T08:00:00Z') })
    const current = readProfileEnv('st1').revision
    const backupsBefore = backupNames(dir)
    const auditBefore = auditLines()
    expect(auditBefore).toHaveLength(1)

    let caught: unknown
    try {
      writeProfileEnv('st1', [{ key: 'MODEL', value: 'c' }], { actor: 'stale-writer', expectedRevision: seen })
    } catch (e) {
      caught = e
    }
    expect(caught).toBeInstanceOf(StaleRevisionError)
    expect((caught as StaleRevisionError).currentRevision).toBe(current)
    expect(readFileSync(join(dir, '.env'), 'utf8')).toBe('MODEL=b\n')
    expect(backupNames(dir)).toEqual(backupsBefore)
    expect(auditLines()).toEqual(auditBefore)
  })

  it('版本号对得上才放行；对不上时即使同键同值也拒（先于幂等跳写）', () => {
    makeProfile('st2', 'MODEL=a\n')
    const seen = readProfileEnv('st2').revision
    expect(writeProfileEnv('st2', [{ key: 'MODEL', value: 'b' }], { expectedRevision: seen }).written).toBe(true)
    expect(() => writeProfileEnv('st2', [{ key: 'MODEL', value: 'b' }], { expectedRevision: seen })).toThrow(StaleRevisionError)
    // 换成新版本号：同键同值=幂等跳写
    const again = writeProfileEnv('st2', [{ key: 'MODEL', value: 'b' }], { expectedRevision: readProfileEnv('st2').revision })
    expect(again.written).toBe(false)
  })

  it('null 是有效前置值：读到时文件未建，提交时仍不存在才放行；期间被别人建了文件即拒', () => {
    makeProfile('st3')
    expect(readProfileEnv('st3').revision).toBeNull()
    writeFileSync(join(home, 'profiles', 'st3', '.env'), 'A=1\n')
    let caught: unknown
    try {
      writeProfileEnv('st3', [{ key: 'B', value: '2' }], { expectedRevision: null })
    } catch (e) {
      caught = e
    }
    expect(caught).toBeInstanceOf(StaleRevisionError)
    expect((caught as StaleRevisionError).currentRevision).toBe(sha('A=1\n'))
    expect(readFileSync(join(home, 'profiles', 'st3', '.env'), 'utf8')).toBe('A=1\n')

    makeProfile('st4')
    expect(writeProfileEnv('st4', [{ key: 'A', value: '1' }], { expectedRevision: null }).written).toBe(true)
  })

  it('读到时文件存在、提交时已被删：前置值对不上也拒（currentRevision=null）', () => {
    makeProfile('st5', 'A=1\n')
    const seen = readProfileEnv('st5').revision
    rmSync(join(home, 'profiles', 'st5', '.env'))
    let caught: unknown
    try {
      writeProfileEnv('st5', [{ key: 'A', value: '1' }], { expectedRevision: seen })
    } catch (e) {
      caught = e
    }
    expect(caught).toBeInstanceOf(StaleRevisionError)
    expect((caught as StaleRevisionError).currentRevision).toBeNull()
    expect(readProfileEnv('st5').missing).toBe(true)
  })

  it('不带 expectedRevision 行为不变：视图过期也照常整表替换（脚本与旧客户端不受影响）', () => {
    const dir = makeProfile('st6', 'A=1\n')
    readProfileEnv('st6')
    // 别人新增了 B
    writeFileSync(join(dir, '.env'), 'A=1\nB=2\n')
    const r = writeProfileEnv('st6', [{ key: 'A', value: '9' }], { actor: 'legacy' })
    expect(r.written).toBe(true)
    // 既有语义：提交方没带 B，整表替换后 B 被删——这正是编辑面要带版本号的原因
    expect(readFileSync(join(dir, '.env'), 'utf8')).toBe('A=9\n')
  })

  it('版本前置先于条目校验与敏感确认闸：视图过期时先报过期，不把人引去改条目或勾确认位', () => {
    const dir = makeProfile('st7', 'API_TOKEN=fake-a\nMODEL=a\n')
    const seen = readProfileEnv('st7').revision
    // 别人先改了这张表
    writeFileSync(join(dir, '.env'), 'API_TOKEN=fake-a\nMODEL=b\n')
    const outcome = (entries: Array<{ key: string; value: string }>): unknown => {
      try {
        writeProfileEnv('st7', entries, { expectedRevision: seen })
        return undefined
      } catch (e) {
        return e
      }
    }
    // 既过期、又改了敏感值且没带确认位 → 报过期
    expect(outcome([{ key: 'API_TOKEN', value: 'fake-b' }, { key: 'MODEL', value: 'c' }])).toBeInstanceOf(StaleRevisionError)
    // 既过期、条目又不合法 → 报过期
    expect(outcome([{ key: '9BAD', value: 'x' }])).toBeInstanceOf(StaleRevisionError)
    expect(readFileSync(join(dir, '.env'), 'utf8')).toBe('API_TOKEN=fake-a\nMODEL=b\n')
  })
})

describe('rollbackProfileEnv（按字节恢复，D3–D5）', () => {
  const T0 = Date.parse('2026-11-04T08:00:00Z')
  const T1 = Date.parse('2026-11-04T09:00:00Z')
  const NEW_BACKUP = '.env.bak-2026-11-04T09-00-00-000Z'
  const firstBackup = (dir: string): string => {
    const names = readdirSync(dir).filter((n) => n.startsWith('.env.bak-'))
    expect(names).toHaveLength(1)
    return names[0]
  }

  it('按字节恢复：注释行与原始写法原样回来，不重新序列化（D3）', () => {
    const original = '# 团队备注：别动顺序\nTOKEN=fake-token\nMODEL=old\nexport PORT="8080"\n'
    const dir = makeProfile('rb1', original)
    // 整表写按规则重排并丢掉注释，写前备份保留原样
    writeProfileEnv('rb1', [{ key: 'TOKEN', value: '***len=10***' }, { key: 'PORT', value: '9090' }, { key: 'MODEL', value: 'new' }], { now: T0 })
    expect(readFileSync(join(dir, '.env'), 'utf8')).not.toContain('# 团队备注')

    const r = rollbackProfileEnv('rb1', firstBackup(dir), { actor: 'rollbacker', now: T1 })
    expect(r.written).toBe(true)
    expect(r.changedKeys).toEqual(['MODEL', 'PORT'])
    expect(r.revision).toBe(sha(original))
    expect(r.entries.map((e) => [e.key, e.valueMasked])).toEqual([['MODEL', 'old'], ['PORT', '8080'], ['TOKEN', '***len=10***']])
    expect(readFileSync(join(dir, '.env'), 'utf8')).toBe(original)
    expect(readProfileEnv('rb1').revision).toBe(r.revision)
  })

  it('非法 UTF-8 字节也逐字节保留（不经字符串往返）；恢复后权限 0600、不留临时文件', () => {
    const dir = makeProfile('rb2', 'A=current\n')
    // A=<Latin-1 的 é 单字节>(
    const raw = Buffer.from([0x41, 0x3d, 0xe9, 0x28, 0x0a])
    writeFileSync(join(dir, '.env.bak-manual'), raw)
    rollbackProfileEnv('rb2', '.env.bak-manual', { now: T1 })
    expect(readFileSync(join(dir, '.env'))).toEqual(raw)
    expect(statSync(join(dir, '.env')).mode & 0o777).toBe(0o600)
    expect(readdirSync(dir).filter((n) => n.endsWith('.tmp'))).toEqual([])
  })

  it('恢复前先把现状另存为一份新备份（回滚本身可回滚）；现状没有 .env 时不备份', () => {
    const dir = makeProfile('rb3', 'A=0\n')
    writeProfileEnv('rb3', [{ key: 'A', value: '1' }], { now: T0 })
    const r = rollbackProfileEnv('rb3', firstBackup(dir), { now: T1 })
    expect(r.backup).toBe(NEW_BACKUP)
    expect(readFileSync(join(dir, NEW_BACKUP), 'utf8')).toBe('A=1\n')
    expect(readFileSync(join(dir, '.env'), 'utf8')).toBe('A=0\n')
    // 回滚本身可回滚：再回到那份「现状」备份
    rollbackProfileEnv('rb3', NEW_BACKUP, { now: T1 + 1000 })
    expect(readFileSync(join(dir, '.env'), 'utf8')).toBe('A=1\n')

    const bare = makeProfile('rb3-bare')
    writeFileSync(join(bare, '.env.bak-manual'), 'A=from-backup\n')
    const noCurrent = rollbackProfileEnv('rb3-bare', '.env.bak-manual', { now: T1 })
    expect(noCurrent).toMatchObject({ written: true, changedKeys: ['A'] })
    expect(noCurrent.backup).toBeUndefined()
    expect(readFileSync(join(bare, '.env'), 'utf8')).toBe('A=from-backup\n')
  })

  it('沿用保留最近 5 份：回滚多存的现状备份计入名额，最旧的一份被清', () => {
    const dir = makeProfile('rb4', 'A=0\n')
    for (let i = 1; i <= 5; i++) writeFileSync(join(dir, `.env.bak-2026-11-0${i}T00-00-00-000Z`), `A=${i}\n`)
    const r = rollbackProfileEnv('rb4', '.env.bak-2026-11-05T00-00-00-000Z', { now: Date.parse('2026-11-06T00:00:00Z') })
    const baks = readdirSync(dir).filter((n) => n.startsWith('.env.bak-')).sort()
    expect(baks).toHaveLength(5)
    expect(baks[0]).toBe('.env.bak-2026-11-02T00-00-00-000Z')
    expect(baks[4]).toBe(r.backup)
    expect(readFileSync(join(dir, '.env'), 'utf8')).toBe('A=5\n')
  })

  it('会改动敏感键值须确认位：未确认抛 SensitiveUnconfirmedError 且不落盘不备份不审计；确认后放行', () => {
    const dir = makeProfile('rb5')
    const OLD_STATE = 'API_TOKEN=fake-old-token\nMODEL=m\n'
    writeFileSync(join(dir, '.env.bak-2026-11-04T08-00-00-000Z'), OLD_STATE)
    writeFileSync(join(dir, '.env'), 'API_TOKEN=fake-new-token\nMODEL=m\n')

    const attempt = (): unknown => {
      try {
        rollbackProfileEnv('rb5', '.env.bak-2026-11-04T08-00-00-000Z', { actor: 'ops', now: T1 })
        return undefined
      } catch (e) {
        return e
      }
    }
    const first = attempt()
    expect(first).toBeInstanceOf(SensitiveUnconfirmedError)
    expect((first as SensitiveUnconfirmedError).problems).toEqual(['API_TOKEN'])
    expect(readFileSync(join(dir, '.env'), 'utf8')).toBe('API_TOKEN=fake-new-token\nMODEL=m\n')
    expect(readdirSync(dir).filter((n) => n.startsWith('.env.bak-'))).toEqual(['.env.bak-2026-11-04T08-00-00-000Z'])
    expect(auditLines()).toEqual([])

    const r = rollbackProfileEnv('rb5', '.env.bak-2026-11-04T08-00-00-000Z', { actor: 'ops', now: T1, confirmSensitive: true })
    expect(r).toMatchObject({ written: true, changedKeys: ['API_TOKEN'] })
    expect(readFileSync(join(dir, '.env'), 'utf8')).toBe(OLD_STATE)
  })

  it('敏感闸与整表写同口径：备份里新出现的敏感键要确认；只在现状里有的敏感键回滚后消失，不触发', () => {
    const dir = makeProfile('rb6')
    writeFileSync(join(dir, '.env.bak-manual'), 'MODEL=m\nFRESH_SECRET=fake-value\n')
    writeFileSync(join(dir, '.env'), 'MODEL=m\nGONE_TOKEN=fake-gone\n')
    let caught: unknown
    try {
      rollbackProfileEnv('rb6', '.env.bak-manual', { now: T1 })
    } catch (e) {
      caught = e
    }
    expect(caught).toBeInstanceOf(SensitiveUnconfirmedError)
    expect((caught as SensitiveUnconfirmedError).problems).toEqual(['FRESH_SECRET'])
    const r = rollbackProfileEnv('rb6', '.env.bak-manual', { now: T1, confirmSensitive: true })
    expect(r.changedKeys).toEqual(['FRESH_SECRET', 'GONE_TOKEN'])

    const onlyGone = makeProfile('rb6-gone')
    writeFileSync(join(onlyGone, '.env.bak-manual'), 'MODEL=m\n')
    writeFileSync(join(onlyGone, '.env'), 'MODEL=m\nGONE_TOKEN=fake-gone\n')
    expect(rollbackProfileEnv('rb6-gone', '.env.bak-manual', { now: T1 }).changedKeys).toEqual(['GONE_TOKEN'])
  })

  it('备份与现状逐字节相同=无需恢复：written=false，不落盘、不备份、不审计', () => {
    const dir = makeProfile('rb7', 'A=1\n')
    writeFileSync(join(dir, '.env.bak-manual'), 'A=1\n')
    const r = rollbackProfileEnv('rb7', '.env.bak-manual', { actor: 'ops', now: T1 })
    expect(r).toMatchObject({ written: false, changedKeys: [] })
    expect(r.backup).toBeUndefined()
    expect(r.revision).toBe(sha('A=1\n'))
    expect(readdirSync(dir).filter((n) => n.startsWith('.env.bak-'))).toEqual(['.env.bak-manual'])
    expect(auditLines()).toEqual([])
  })

  it('只差注释或键序也算一次恢复：written=true、changedKeys 为空，仍备份现状并审计', () => {
    const dir = makeProfile('rb8', 'B=2\nA=1\n')
    writeFileSync(join(dir, '.env.bak-manual'), '# 注释\nA=1\nB=2\n')
    const r = rollbackProfileEnv('rb8', '.env.bak-manual', { actor: 'ops', now: T1 })
    expect(r).toMatchObject({ written: true, changedKeys: [], backup: NEW_BACKUP })
    expect(readFileSync(join(dir, '.env'), 'utf8')).toBe('# 注释\nA=1\nB=2\n')
    expect(auditLines()).toHaveLength(1)
  })

  it('审计行多记 action=rollback 与 fromBackup，仍只落键名不落值；整表写行不带 action', () => {
    const dir = makeProfile('rb9', 'MODEL=old-value\nTOKEN=fake-secret-value\n')
    writeProfileEnv('rb9', [{ key: 'MODEL', value: 'new-value' }, { key: 'TOKEN', value: '***len=17***' }], { actor: 'editor', now: T0 })
    const used = firstBackup(dir)
    rollbackProfileEnv('rb9', used, { actor: 'ops', now: T1 })

    const lines = auditLines()
    expect(lines).toHaveLength(2)
    expect(Object.keys(JSON.parse(lines[0]) as object)).toEqual(['profile', 'changedKeys', 'actor', 'at'])
    expect(JSON.parse(lines[1])).toEqual({
      profile: 'rb9', changedKeys: ['MODEL'], actor: 'ops', at: '2026-11-04T09:00:00.000Z', action: 'rollback', fromBackup: used,
    })
    expect(lines[1]).not.toContain('old-value')
    expect(lines[1]).not.toContain('new-value')
    expect(lines[1]).not.toContain('fake-secret')
  })

  it('备份名不合白名单一律拒绝（InvalidBackupError），落不出 profile 目录（D5）', () => {
    writeFileSync(join(home, 'outside.env'), 'PWNED=1\n')
    mkdirSync(join(home, 'profiles', 'other'), { recursive: true })
    writeFileSync(join(home, 'profiles', 'other', '.env.bak-x'), 'PWNED=1\n')
    const dir = makeProfile('rb10', 'A=1\n')
    for (const bad of ['../../outside.env', '../other/.env.bak-x', '/etc/passwd', '.env', '.env.bak-', '.env.bak-a.b', 'a/b', '..', '']) {
      expect(() => rollbackProfileEnv('rb10', bad, { now: T1 }), bad).toThrow(InvalidBackupError)
    }
    expect(readFileSync(join(dir, '.env'), 'utf8')).toBe('A=1\n')
    expect(() => rollbackProfileEnv('..', '.env.bak-x')).toThrow(EnvValidationError)
  })

  it('备份不存在 404（BackupNotFoundError）', () => {
    makeProfile('rb11', 'A=1\n')
    expect(() => rollbackProfileEnv('rb11', '.env.bak-2026-11-04T08-00-00-000Z')).toThrow(BackupNotFoundError)
  })

  it('符号链接（指向目录内、目录外或悬空）与同名目录都不是可回滚的备份：InvalidBackupError，.env 不变、不被列出', () => {
    writeFileSync(join(home, 'outside.env'), 'PWNED=1\n')
    const dir = makeProfile('rb12', 'A=1\n')
    symlinkSync(join(home, 'outside.env'), join(dir, '.env.bak-link-outside'))
    symlinkSync(join(dir, '.env'), join(dir, '.env.bak-link-inside'))
    symlinkSync(join(dir, 'no-such-file'), join(dir, '.env.bak-link-dangling'))
    mkdirSync(join(dir, '.env.bak-isdir'))
    for (const name of ['.env.bak-link-outside', '.env.bak-link-inside', '.env.bak-link-dangling', '.env.bak-isdir']) {
      expect(() => rollbackProfileEnv('rb12', name, { now: T1, confirmSensitive: true }), name).toThrow(InvalidBackupError)
    }
    expect(readFileSync(join(dir, '.env'), 'utf8')).toBe('A=1\n')
    expect(readdirSync(dir).filter((n) => n.startsWith('.env.bak-2026'))).toEqual([])
    expect(readProfileEnv('rb12').backups).toEqual([])
  })
})

describe('REST（/api/userenv）', () => {
  let base: string
  let server: ReturnType<typeof createServer>
  let currentUser: PlatformPrincipal | undefined

  beforeEach(async () => {
    currentUser = { id: 1, username: 'qa-lead', role: 'super_admin', status: 'active' }
    const { userenvRoutes } = await import('../controller')
    const app = new Koa()
    app.use(async (ctx, next) => {
      if (currentUser) (ctx.state as { user?: PlatformPrincipal }).user = currentUser
      await next()
    })
    app.use(async (ctx, next) => {
      if (ctx.method === 'PUT' || ctx.method === 'POST') {
        const chunks: Buffer[] = []
        for await (const c of ctx.req) chunks.push(c as Buffer)
        try { ctx.request.body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') } catch { ctx.request.body = {} }
      }
      await next()
    })
    app.use(userenvRoutes.routes())
    server = createServer(app.callback())
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })

  afterEach(async () => {
    await new Promise<void>((r) => server.close(() => r()))
  })

  async function fetchJson(path: string, init?: RequestInit): Promise<{ status: number; body: Record<string, unknown> }> {
    const res = await fetch(`${base}${path}`, init)
    // 路由外 404 是 text/plain("Not Found")，非法名可能走 400 JSON 或路由外 404——都合法
    const text = await res.text()
    let body: Record<string, unknown>
    try { body = JSON.parse(text) as Record<string, unknown> } catch { body = { raw: text } }
    return { status: res.status, body }
  }

  it('GET：profile 不存在 404；存在返回脱敏条目；.env 未建=空表+missing', async () => {
    const missing = await fetchJson('/api/userenv/profiles/nope/env')
    expect(missing.status).toBe(404)
    expect(missing.body.ok).toBe(false)

    makeProfile('r1', 'API_TOKEN=abcdef\nMODEL=m\n')
    const got = await fetchJson('/api/userenv/profiles/r1/env')
    expect(got.status).toBe(200)
    expect(got.body.ok).toBe(true)
    const entries = got.body.entries as Array<{ key: string; valueMasked: string; sensitive: boolean }>
    expect(entries.map((e) => e.key)).toEqual(['API_TOKEN', 'MODEL'])
    expect(entries[0]).toMatchObject({ valueMasked: '***len=6***', sensitive: true })
    expect(entries[1]).toMatchObject({ valueMasked: 'm', sensitive: false })

    makeProfile('r1-empty')
    const empty = await fetchJson('/api/userenv/profiles/r1-empty/env')
    expect(empty.status).toBe(200)
    expect(empty.body.missing).toBe(true)
    expect(empty.body.entries).toEqual([])
  })

  it('GET 非法名（../绝对）拒绝：控制器 400 或 koa 路径归一后路由外 404（两态都不进 profiles 目录、不 5xx）', async () => {
    // koa 在路由前归一化路径：%2e%2e 折叠为 ../ 后无路由匹配 → 404 路由外；
    // 若未来直通控制器则应是 400 invalid_profile_name。安全属性=两种终态都不触盘。
    const dotdot = await fetchJson('/api/userenv/profiles/%2e%2e/env')
    expect([400, 404]).toContain(dotdot.status)
    if (dotdot.status === 400) expect(dotdot.body.code).toBe('invalid_profile_name')
    const abs = await fetchJson('/api/userenv/profiles/%2ftmp%2fx/env')
    expect([400, 404]).toContain(abs.status)
    if (abs.status === 400) expect(abs.body.ok).toBe(false)
  })

  it('PUT：非敏感整表写入成功，带备份与 restartHint；审计行 actor 取登录态', async () => {
    makeProfile('r2', 'MODEL=old\n')
    const put = await fetchJson('/api/userenv/profiles/r2/env', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ entries: [{ key: 'MODEL', value: 'new' }, { key: 'PORT', value: '8080' }] }),
    })
    expect(put.status).toBe(200)
    expect(put.body.ok).toBe(true)
    expect(put.body.written).toBe(true)
    expect(put.body.restartHint).toBe(true)
    expect(put.body.changedKeys).toEqual(['MODEL', 'PORT'])
    expect(String(put.body.backup)).toMatch(/^\.env\.bak-/)
    const audit = JSON.parse(readFileSync(join(webui, 'userenv-audit.jsonl'), 'utf8'))
    expect(audit.actor).toBe('qa-lead')

    // 幂等重放：written=false、restartHint=false、无新备份
    const again = await fetchJson('/api/userenv/profiles/r2/env', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ entries: [{ key: 'MODEL', value: 'new' }, { key: 'PORT', value: '8080' }] }),
    })
    expect(again.body.written).toBe(false)
    expect(again.body.restartHint).toBe(false)
    expect(again.body.backup).toBeUndefined()
  })

  it('PUT 敏感值变更未确认 409 {problems:[键名]}；确认后 200', async () => {
    makeProfile('r3', 'API_KEY=oldkey\n')
    const conflict = await fetchJson('/api/userenv/profiles/r3/env', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ entries: [{ key: 'API_KEY', value: 'newkey' }] }),
    })
    expect(conflict.status).toBe(409)
    expect(conflict.body.ok).toBe(false)
    expect(conflict.body.code).toBe('sensitive_unconfirmed')
    expect(conflict.body.problems).toEqual(['API_KEY'])
    // 409 后文件未被改动
    expect(readFileSync(join(home, 'profiles', 'r3', '.env'), 'utf8')).toBe('API_KEY=oldkey\n')

    const okPut = await fetchJson('/api/userenv/profiles/r3/env', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ entries: [{ key: 'API_KEY', value: 'newkey' }], confirmSensitive: true }),
    })
    expect(okPut.status).toBe(200)
    expect(readFileSync(join(home, 'profiles', 'r3', '.env'), 'utf8')).toBe('API_KEY=newkey\n')
  })

  it('PUT 校验面：entries 非数组 422；条目结构非法 422 problems；键名非法 422；profile 不存在 404', async () => {
    makeProfile('r4')
    expect((await fetchJson('/api/userenv/profiles/r4/env', {
      method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ entries: 'x' }),
    })).status).toBe(422)
    const shape = await fetchJson('/api/userenv/profiles/r4/env', {
      method: 'PUT', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ entries: [{ key: 'A', value: 1 }] }),
    })
    expect(shape.status).toBe(422)
    expect(shape.body.problems).toHaveLength(1)
    const badKey = await fetchJson('/api/userenv/profiles/r4/env', {
      method: 'PUT', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ entries: [{ key: '9BAD', value: 'x' }] }),
    })
    expect(badKey.status).toBe(422)
    expect(String((badKey.body.problems as string[])[0])).toContain('9BAD')
    expect((await fetchJson('/api/userenv/profiles/ghost/env', {
      method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ entries: [] }),
    })).status).toBe(404)
  })

  it('普通 admin 改其他 profile 返回 403，文件、备份和审计均无变化', async () => {
    const dir = makeProfile('bob', 'MODEL=original\n')
    const bobEnv = join(dir, '.env')
    currentUser = { id: 2, username: 'alice-admin', role: 'admin', status: 'active', profiles: ['alice'] }

    const response = await fetchJson('/api/userenv/profiles/bob/env', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ entries: [{ key: 'MODEL', value: 'overwritten' }] }),
    })

    expect(response.status).toBe(403)
    expect(readFileSync(bobEnv, 'utf8')).toBe('MODEL=original\n')
    expect(readdirSync(dir).filter((name) => name.startsWith('.env.bak-'))).toHaveLength(0)
    expect(() => readFileSync(join(webui, 'userenv-audit.jsonl'), 'utf8')).toThrow()
  })

  it('未授权读取先于 profile 存在性探测，跨归属与不存在目标都为 403', async () => {
    currentUser = { id: 2, role: 'admin', status: 'active', profiles: ['alice'] }
    makeProfile('bob', 'MODEL=secret\n')
    expect((await fetchJson('/api/userenv/profiles/bob/env')).status).toBe(403)
    expect((await fetchJson('/api/userenv/profiles/ghost/env')).status).toBe(403)
  })

  it('无身份 401，active 但空授权的 admin 仍为 403', async () => {
    makeProfile('alice', 'MODEL=m\n')
    currentUser = undefined
    expect((await fetchJson('/api/userenv/profiles/alice/env')).status).toBe(401)

    currentUser = { id: 2, role: 'admin', status: 'active', profiles: [] }
    expect((await fetchJson('/api/userenv/profiles/alice/env')).status).toBe(403)
  })

  describe('版本前置与回滚（规格 2026-12-25 变更一）', () => {
    const jsonInit = (method: string, payload: unknown): RequestInit => ({
      method,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    })
    const backupNames = (dir: string): string[] => readdirSync(dir).filter((n) => n.startsWith('.env.bak-')).sort()

    it('GET 带 revision 与 backups（新的在前）；.env 未建时 revision=null', async () => {
      const dir = makeProfile('k0', 'A=1\n')
      writeFileSync(join(dir, '.env.bak-2026-11-04T08-00-00-000Z'), 'A=0\n')
      writeFileSync(join(dir, '.env.bak-2026-11-05T08-00-00-000Z'), 'A=1\n')
      const got = await fetchJson('/api/userenv/profiles/k0/env')
      expect(got.status).toBe(200)
      expect(got.body.revision).toBe(sha('A=1\n'))
      expect(got.body.backups).toEqual(['.env.bak-2026-11-05T08-00-00-000Z', '.env.bak-2026-11-04T08-00-00-000Z'])

      makeProfile('k0-empty')
      const empty = await fetchJson('/api/userenv/profiles/k0-empty/env')
      expect(empty.status).toBe(200)
      expect(empty.body.revision).toBeNull()
      expect(empty.body.backups).toEqual([])
    })

    it('PUT 带过期的 expectedRevision：409 stale_revision 附 currentRevision，文件、备份、审计均无变化；版本号对上才 200', async () => {
      const dir = makeProfile('k1', 'MODEL=a\n')
      const seen = String((await fetchJson('/api/userenv/profiles/k1/env')).body.revision)
      // 另一人先保存了一次（不带版本号）
      const other = await fetchJson('/api/userenv/profiles/k1/env', jsonInit('PUT', { entries: [{ key: 'MODEL', value: 'b' }] }))
      expect(other.status).toBe(200)
      const backupsBefore = backupNames(dir)
      const auditBefore = auditLines()
      expect(auditBefore).toHaveLength(1)

      const stale = await fetchJson('/api/userenv/profiles/k1/env', jsonInit('PUT', {
        entries: [{ key: 'MODEL', value: 'c' }], expectedRevision: seen,
      }))
      expect(stale.status).toBe(409)
      expect(stale.body.ok).toBe(false)
      expect(stale.body.code).toBe('stale_revision')
      expect(stale.body.currentRevision).toBe(sha('MODEL=b\n'))
      expect(readFileSync(join(dir, '.env'), 'utf8')).toBe('MODEL=b\n')
      expect(backupNames(dir)).toEqual(backupsBefore)
      expect(auditLines()).toEqual(auditBefore)

      const fresh = await fetchJson('/api/userenv/profiles/k1/env', jsonInit('PUT', {
        entries: [{ key: 'MODEL', value: 'c' }], expectedRevision: sha('MODEL=b\n'),
      }))
      expect(fresh.status).toBe(200)
      expect(fresh.body.written).toBe(true)
      expect(readFileSync(join(dir, '.env'), 'utf8')).toBe('MODEL=c\n')
    })

    it('PUT 不带 expectedRevision 行为不变：视图过期也照常写入（200）', async () => {
      const dir = makeProfile('k2', 'A=1\n')
      await fetchJson('/api/userenv/profiles/k2/env')
      writeFileSync(join(dir, '.env'), 'A=1\nB=2\n')
      const res = await fetchJson('/api/userenv/profiles/k2/env', jsonInit('PUT', { entries: [{ key: 'A', value: '9' }] }))
      expect(res.status).toBe(200)
      expect(res.body.written).toBe(true)
      expect(readFileSync(join(dir, '.env'), 'utf8')).toBe('A=9\n')
    })

    it('PUT expectedRevision 类型不对 422（不当版本不符处理）；null 是合法前置值：文件仍不存在才放行，已存在即 409', async () => {
      makeProfile('k3', 'A=1\n')
      const badType = await fetchJson('/api/userenv/profiles/k3/env', jsonInit('PUT', {
        entries: [{ key: 'A', value: '2' }], expectedRevision: 123,
      }))
      expect(badType.status).toBe(422)
      expect(badType.body.code).toBe('invalid_expected_revision')
      // 提交方读到时文件不存在，但现在有了：null 对不上现状，按视图过期拒
      const nullStale = await fetchJson('/api/userenv/profiles/k3/env', jsonInit('PUT', {
        entries: [{ key: 'A', value: '2' }], expectedRevision: null,
      }))
      expect(nullStale.status).toBe(409)
      expect(nullStale.body.code).toBe('stale_revision')
      expect(nullStale.body.currentRevision).toBe(sha('A=1\n'))

      makeProfile('k3-new')
      const firstSave = await fetchJson('/api/userenv/profiles/k3-new/env', jsonInit('PUT', {
        entries: [{ key: 'A', value: '1' }], expectedRevision: null,
      }))
      expect(firstSave.status).toBe(200)
      expect(firstSave.body.written).toBe(true)
    })

    it('POST rollback：按字节恢复，响应带 profile/written/changedKeys/backup/restartHint/revision/entries，审计行记 action 与 fromBackup', async () => {
      const original = '# 备注\nMODEL=old\n'
      const dir = makeProfile('k4', original)
      // 目标备份手工落一份固定时间戳的，排序不受真实时钟影响
      writeFileSync(join(dir, '.env.bak-2026-11-04T08-00-00-000Z'), original)
      expect((await fetchJson('/api/userenv/profiles/k4/env', jsonInit('PUT', { entries: [{ key: 'MODEL', value: 'new' }] }))).status).toBe(200)
      // 整表写与回滚各自另存一份现状：隔开几毫秒，两份备份不落在同一个文件名上
      await new Promise((r) => setTimeout(r, 5))
      const backupName = '.env.bak-2026-11-04T08-00-00-000Z'

      const res = await fetchJson('/api/userenv/profiles/k4/env/rollback', jsonInit('POST', { backup: backupName }))
      expect(res.status).toBe(200)
      expect(res.body.ok).toBe(true)
      expect(res.body).toMatchObject({
        profile: 'k4', written: true, changedKeys: ['MODEL'], restartHint: true, revision: sha(original),
      })
      expect(String(res.body.backup)).toMatch(/^\.env\.bak-/)
      expect(res.body.backup).not.toBe(backupName)
      expect(res.body.entries).toEqual([{ key: 'MODEL', valueMasked: 'old', valueLength: 3, sensitive: false }])
      expect(readFileSync(join(dir, '.env'), 'utf8')).toBe(original)
      // 响应里的版本号就是随后 GET 读到的版本号；回滚前的现状已另存，列在最前
      const after = await fetchJson('/api/userenv/profiles/k4/env')
      expect(after.body.revision).toBe(res.body.revision)
      expect(after.body.backups).toHaveLength(3)
      expect((after.body.backups as string[])[0]).toBe(res.body.backup)
      expect(after.body.backups).toContain(backupName)
      expect(readFileSync(join(dir, String(res.body.backup)), 'utf8')).toBe('MODEL=new\n')

      const audit = auditLines()
      expect(audit).toHaveLength(2)
      expect(JSON.parse(audit[1])).toMatchObject({
        profile: 'k4', changedKeys: ['MODEL'], actor: 'qa-lead', action: 'rollback', fromBackup: backupName,
      })
      expect(audit[1]).not.toContain('old')
      expect(audit[1]).not.toContain('new')
    })

    it('POST rollback 改敏感键值未确认 409 sensitive_unconfirmed（与 PUT 同码同文案）；带 confirmSensitive 后 200', async () => {
      const dir = makeProfile('k5')
      writeFileSync(join(dir, '.env.bak-manual'), 'API_TOKEN=fake-old-token\nMODEL=m\n')
      writeFileSync(join(dir, '.env'), 'API_TOKEN=fake-new-token\nMODEL=m\n')
      const conflict = await fetchJson('/api/userenv/profiles/k5/env/rollback', jsonInit('POST', { backup: '.env.bak-manual' }))
      expect(conflict.status).toBe(409)
      expect(conflict.body.ok).toBe(false)
      expect(conflict.body.code).toBe('sensitive_unconfirmed')
      expect(conflict.body.error).toBe('敏感键值变更须勾选「我确认修改敏感值」后重试')
      expect(conflict.body.problems).toEqual(['API_TOKEN'])
      expect(readFileSync(join(dir, '.env'), 'utf8')).toBe('API_TOKEN=fake-new-token\nMODEL=m\n')
      expect(auditLines()).toEqual([])

      const ok = await fetchJson('/api/userenv/profiles/k5/env/rollback', jsonInit('POST', { backup: '.env.bak-manual', confirmSensitive: true }))
      expect(ok.status).toBe(200)
      expect(readFileSync(join(dir, '.env'), 'utf8')).toBe('API_TOKEN=fake-old-token\nMODEL=m\n')
    })

    it('POST rollback 校验面：非法备份名/目录外路径 400，不存在 404，符号链接 400，profile 不存在 404', async () => {
      writeFileSync(join(home, 'outside.env'), 'PWNED=1\n')
      const dir = makeProfile('k6', 'A=1\n')
      symlinkSync(join(home, 'outside.env'), join(dir, '.env.bak-link'))
      const rollback = (payload: unknown): Promise<{ status: number; body: Record<string, unknown> }> =>
        fetchJson('/api/userenv/profiles/k6/env/rollback', jsonInit('POST', payload))

      for (const payload of [{ backup: '../../outside.env' }, { backup: '../other/.env.bak-x' }, { backup: '.env' }, { backup: '.env.bak-a.b' }, { backup: '' }, {}]) {
        const res = await rollback(payload)
        expect(res.status, JSON.stringify(payload)).toBe(400)
        expect(res.body.ok).toBe(false)
        expect(res.body.code, JSON.stringify(payload)).toBe('invalid_backup')
      }
      const link = await rollback({ backup: '.env.bak-link', confirmSensitive: true })
      expect(link.status).toBe(400)
      expect(link.body.code).toBe('invalid_backup')
      const missing = await rollback({ backup: '.env.bak-2026-11-04T08-00-00-000Z' })
      expect(missing.status).toBe(404)
      expect(missing.body.code).toBe('backup_not_found')
      const noProfile = await fetchJson('/api/userenv/profiles/ghost/env/rollback', jsonInit('POST', { backup: '.env.bak-x' }))
      expect(noProfile.status).toBe(404)
      expect(noProfile.body.code).toBe('profile_not_found')

      expect(readFileSync(join(dir, '.env'), 'utf8')).toBe('A=1\n')
      expect(readdirSync(dir).filter((n) => n.startsWith('.env.bak-'))).toEqual(['.env.bak-link'])
      expect(auditLines()).toEqual([])
    })

    it('POST rollback 权限与 PUT 同档：跨归属 403 且文件、备份、审计均无变化；无身份 401', async () => {
      const dir = makeProfile('bob', 'MODEL=original\n')
      writeFileSync(join(dir, '.env.bak-x'), 'MODEL=evil\n')
      currentUser = { id: 2, username: 'alice-admin', role: 'admin', status: 'active', profiles: ['alice'] }
      const denied = await fetchJson('/api/userenv/profiles/bob/env/rollback', jsonInit('POST', { backup: '.env.bak-x', confirmSensitive: true }))
      expect(denied.status).toBe(403)
      expect(denied.body.ok).toBe(false)
      expect(readFileSync(join(dir, '.env'), 'utf8')).toBe('MODEL=original\n')
      expect(readdirSync(dir).filter((name) => name.startsWith('.env.bak-'))).toEqual(['.env.bak-x'])
      expect(auditLines()).toEqual([])

      currentUser = undefined
      expect((await fetchJson('/api/userenv/profiles/bob/env/rollback', jsonInit('POST', { backup: '.env.bak-x' }))).status).toBe(401)
    })

    it('回滚端点与 PUT 同档登记在平台路由政策（access=profile，绑定 name）', () => {
      expect(platformRoutePolicies).toContainEqual({
        method: 'POST', pathPattern: '/api/userenv/profiles/:name/env/rollback', access: 'profile', profileParam: 'name',
      })
    })
  })
})
