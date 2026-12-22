// 守门：dependency-audit.mjs 的清单加载与审计输出解析（2026-11-26 批 C，无网络纯解析）。
// spec: docs/superpowers/specs/2026-11-26-full-retro-design-revision-batch.md（批 C、决策 D4）
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { findStaleEntries, isEntryStillApplicable, loadAccepted, normalize } from '../../scripts/dependency-audit.mjs'

const root = resolve(__dirname, '../..')

describe('loadAccepted v2 对象形态', () => {
  it('对象条目齐全：ids 可匹配、完整度满格、无告警', () => {
    const r = loadAccepted(JSON.stringify({
      accepted: [
        { id: 'GHSA-aaaa-bbbb-cccc', package: 'foo', reason: 'r', tracking: 'N35-10', retireWhen: '上游升级' },
        { id: 'bar@1.0.0 - 1.2.3', package: 'bar', reason: 'r', tracking: 'N35-8', retireWhen: '上游升级' },
      ],
    }))
    expect(r.total).toBe(2)
    expect(r.complete).toBe(2)
    expect(r.warnings).toEqual([])
    expect(r.ids.has('GHSA-aaaa-bbbb-cccc')).toBe(true)
    expect(r.ids.has('bar@1.0.0 - 1.2.3')).toBe(true)
  })

  it('对象缺 id：跳过不进 ids，告警不拦', () => {
    const r = loadAccepted(JSON.stringify({
      accepted: [{ package: 'foo', reason: 'r', retireWhen: 'x' }, { id: 'GHSA-ok', package: 'p', reason: 'r', retireWhen: 'x' }],
    }))
    expect(r.total).toBe(2)
    expect(r.complete).toBe(1)
    expect(r.ids.has('GHSA-ok')).toBe(true)
    expect(r.ids.size).toBe(1)
    expect(r.warnings.some((w) => w.includes('缺 id') && w.includes('#0'))).toBe(true)
  })

  it('对象缺 package/reason/retireWhen：逐条「缺元数据」告警且不计完整度', () => {
    const r = loadAccepted(JSON.stringify({
      accepted: [{ id: 'GHSA-1' }, { id: 'GHSA-2', package: 'p', reason: 'r' }],
    }))
    expect(r.complete).toBe(0)
    expect(r.warnings.filter((w) => w.includes('GHSA-1')).join('\n')).toContain('缺 package/reason/retireWhen')
    expect(r.warnings.filter((w) => w.includes('GHSA-2')).join('\n')).toContain('缺 retireWhen')
  })

  it('legacy 字符串条目：视为仅 id，不计完整度也不告警（兼容形态）', () => {
    const r = loadAccepted(JSON.stringify({ accepted: ['GHSA-legacy', 'pkg@1 - 2'] }))
    expect(r.total).toBe(2)
    expect(r.complete).toBe(0)
    expect(r.warnings).toEqual([])
    expect(r.ids.has('GHSA-legacy')).toBe(true)
  })

  it('缺 accepted 数组与非 JSON 输入如实报错', () => {
    const r = loadAccepted('{}')
    expect(r.total).toBe(0)
    expect(r.warnings.some((w) => w.includes('缺 accepted 数组'))).toBe(true)
    expect(() => loadAccepted('not json')).toThrow()
  })
})

describe('normalize 审计输出解析', () => {
  it('npm：via.source 是数字通告号时回退「包@影响范围」作 id', () => {
    const raw = JSON.stringify({
      vulnerabilities: {
        katex: {
          name: 'katex', severity: 'low',
          via: [{ source: 1241206, name: 'katex', severity: 'low' }],
          range: '0.11.0 - 0.18.1',
        },
      },
    })
    expect(normalize(raw, 'npm')).toEqual([{ id: 'katex@0.11.0 - 0.18.1', name: 'katex', severity: 'low' }])
  })

  it('npm：via.source 带 GHSA 号时用 GHSA 作 id；字符串 via（被依赖方）不产出条目', () => {
    const raw = JSON.stringify({
      vulnerabilities: {
        'basic-ftp': {
          name: 'basic-ftp', severity: 'high',
          via: [{ source: 'GHSA-c475-qrg2-pj4r', name: 'basic-ftp', severity: 'high' }],
          range: '5.0.0 - 5.3.1',
        },
        '@vscode/markdown-it-katex': { name: '@vscode/markdown-it-katex', severity: 'low', via: ['katex'], range: '*' },
      },
    })
    expect(normalize(raw, 'npm')).toEqual([{ id: 'GHSA-c475-qrg2-pj4r', name: 'basic-ftp', severity: 'high' }])
  })

  it('pnpm：github_advisory_id 作 id，findings 逐版本展开', () => {
    const raw = JSON.stringify({
      advisories: {
        a: {
          github_advisory_id: 'GHSA-c475-qrg2-pj4r', module_name: 'basic-ftp', severity: 'high',
          findings: [{ version: '5.2.2' }, { version: '5.3.1' }],
        },
      },
    })
    expect(normalize(raw, 'pnpm')).toEqual([
      { id: 'GHSA-c475-qrg2-pj4r', name: 'basic-ftp', severity: 'high' },
      { id: 'GHSA-c475-qrg2-pj4r', name: 'basic-ftp', severity: 'high' },
    ])
  })

  // 2026-12-23 复盘批（规格 2026-12-23-full-retro-guards-isolation 变更 2，存量 P210）：
  // 没拿到审计结果与拿到零发现是两回事；前者返回 null 让调用方记「未执行」。
  it('审计源不可达：npm 报错对象（只有 error、没有 vulnerabilities）判不可用，不产出零条发现', () => {
    const raw = JSON.stringify({
      error: { code: 'ENOTFOUND', summary: 'request to https://registry.npmjs.org/ failed, reason: getaddrinfo ENOTFOUND' },
    })
    expect(normalize(raw, 'npm')).toBeNull()
  })

  it('审计源不可达：pnpm 报错对象（只有 error、没有 advisories）判不可用', () => {
    expect(normalize(JSON.stringify({ error: { message: 'ERR_PNPM_FETCH_404' } }), 'pnpm')).toBeNull()
  })

  it('空输出、非 JSON 输出、JSON 数组都判不可用', () => {
    expect(normalize('', 'npm')).toBeNull()
    expect(normalize('npm ERR! network request failed', 'npm')).toBeNull()
    expect(normalize('[1,2]', 'npm')).toBeNull()
  })

  it('真的零发现：带空表的合法输出返回空清单（不是 null）', () => {
    const npmZero = JSON.stringify({ auditReportVersion: 2, vulnerabilities: {}, metadata: { vulnerabilities: { total: 0 } } })
    const pnpmZero = JSON.stringify({ actions: [], advisories: {}, muted: {}, metadata: { vulnerabilities: { total: 0 } } })
    expect(normalize(npmZero, 'npm')).toEqual([])
    expect(normalize(pnpmZero, 'pnpm')).toEqual([])
  })

  it('既有口径不变：npm 数字通告号回退「包@影响范围」时范围取自条目', () => {
    const raw = JSON.stringify({
      vulnerabilities: { katex: { name: 'katex', severity: 'low', via: [{ source: 1, severity: 'low' }], range: '0.11.0 - 0.18.1' } },
    })
    expect(normalize(raw, 'npm')).toEqual([{ id: 'katex@0.11.0 - 0.18.1', name: 'katex', severity: 'low' }])
  })
})

describe('isEntryStillApplicable / findStaleEntries（2026-12-08 批三：清单失效条目检查）', () => {
  const findings = [
    { id: 'GHSA-c475-qrg2-pj4r', name: 'basic-ftp', severity: 'high' },
    { id: 'katex@0.11.0 - 0.18.2', name: 'katex', severity: 'low' },
  ]

  it('id 逐字命中即适用；id 不命中但同包仍有通告也算适用（npm 回退串范围漂移防误报）', () => {
    expect(isEntryStillApplicable({ id: 'GHSA-c475-qrg2-pj4r', package: 'basic-ftp' }, findings)).toBe(true)
    expect(isEntryStillApplicable({ id: 'katex@0.11.0 - 0.18.1', package: 'katex' }, findings)).toBe(true)
  })

  it('id 与同包通告都不在 findings 里即失效；legacy 条目（仅 id）按 id 判定', () => {
    expect(isEntryStillApplicable({ id: 'GHSA-22p9-wv53-3rq4', package: 'linkify-it' }, findings)).toBe(false)
    expect(isEntryStillApplicable({ id: 'GHSA-22p9-wv53-3rq4' }, findings)).toBe(false)
    expect(isEntryStillApplicable(null, findings)).toBe(false)
    expect(isEntryStillApplicable({ id: '' }, findings)).toBe(false)
  })

  it('失效条目按 severity 分级：高/严重/中计 blocking，低与未登记只告警', () => {
    const stale = findStaleEntries([
      { id: 'GHSA-c475-qrg2-pj4r', package: 'basic-ftp', severity: 'high' }, // 仍命中
      { id: 'GHSA-aaaa-1111-2222', package: 'foo', severity: 'high' },
      { id: 'GHSA-bbbb-3333-4444', package: 'bar', severity: 'critical' },
      { id: 'GHSA-cccc-5555-6666', package: 'baz', severity: 'moderate' },
      { id: 'GHSA-dddd-7777-8888', package: 'qux', severity: 'low' },
      { id: 'GHSA-eeee-9999-0000', package: 'quux' }, // 未登记 severity
    ], findings)
    expect(stale.map((s) => s.id)).toEqual([
      'GHSA-aaaa-1111-2222', 'GHSA-bbbb-3333-4444', 'GHSA-cccc-5555-6666', 'GHSA-dddd-7777-8888', 'GHSA-eeee-9999-0000',
    ])
    expect(stale.filter((s) => s.blocking).map((s) => s.id)).toEqual([
      'GHSA-aaaa-1111-2222', 'GHSA-bbbb-3333-4444', 'GHSA-cccc-5555-6666',
    ])
    expect(stale.find((s) => s.id === 'GHSA-dddd-7777-8888')?.blocking).toBe(false)
    expect(stale.find((s) => s.id === 'GHSA-eeee-9999-0000')?.blocking).toBe(false)
  })

  it('loadAccepted 透传 entries（含 severity），供失效检查逐条消费', () => {
    const r = loadAccepted(JSON.stringify({
      accepted: [
        { id: 'GHSA-ok', package: 'p', severity: 'high', reason: 'r', retireWhen: 'x' },
        'GHSA-legacy',
      ],
    }))
    expect(r.entries).toEqual([
      { id: 'GHSA-ok', package: 'p', severity: 'high', reason: 'r', retireWhen: 'x' },
      { id: 'GHSA-legacy' },
    ])
  })
})

describe('真实清单守门（config/accepted-vulnerabilities.json）', () => {
  const real = loadAccepted(readFileSync(resolve(root, 'config/accepted-vulnerabilities.json'), 'utf8'))

  it('18 条全部是 v2 完整对象（缺一条元数据即红；12-02 漂移扩容 14→32、12-03 再扩 32→34、12-04 再扩 34→40，同日 N38-1 清偿后收回 4 条到 36，12-05 余量批扩 36→37，12-08 zcode 4.2.0 同步批随补丁 019 清退 tar 族 17 条到 20，同日七项裁决执行批清退 @opentelemetry/core 一条到 19，12-23 台账全量刷新批按退役条件清退 engine.io 一条到 18）', () => {
    expect(real.total).toBe(18)
    expect(real.complete).toBe(18)
    expect(real.warnings).toEqual([])
  })

  it('18 条全部登记 severity（npm 五档口径；失效条目分级 blocking/告警的依据，缺一条即红）', () => {
    const doc = JSON.parse(readFileSync(resolve(root, 'config/accepted-vulnerabilities.json'), 'utf8')) as {
      accepted: Array<{ id: string; severity?: string }>
    }
    const allowed = new Set(['critical', 'high', 'moderate', 'low', 'info'])
    for (const entry of doc.accepted) {
      expect(entry.severity, `${entry.id} 缺 severity`).toBeTruthy()
      expect(allowed.has(String(entry.severity)), `${entry.id} severity=${entry.severity} 不在 npm 五档内`).toBe(true)
    }
  })

  it('engine.io 的 engine.io@<=6.6.12 已不在清单：登记的退役条件是「下次 hermes-studio 基线换血后 npm audit 复扫不再报本条」，v0.8.48 换血后复扫已不报，按条件移除', () => {
    expect(real.ids.has('engine.io@<=6.6.12')).toBe(false)
  })

  it('@opentelemetry/core 的 GHSA-8988-4f7v-96qf 已不在清单：覆盖项把它钉到 2.12.0（高于修复线 2.8.0），Ycode 原始审计不再报这条，按登记的退役条件移除', () => {
    expect(real.ids.has('GHSA-8988-4f7v-96qf')).toBe(false)
  })

  it('N38-1 升级修掉的四条（Ycode 面）已不在清单（dompurify 两条、cross-spawn 的 GHSA-m6qr-m48x-3xhh、node-forge）；跨大版本的 minimatch 一条仍在并指向 N38-1；tar 族已随 zcode 补丁 019 清退，清单里不再有 tar 条目', () => {
    for (const id of ['GHSA-hrxw-jjj6-2g2j', 'GHSA-m6qr-m48x-3xhh', 'GHSA-qm7q-q8h9-jg8q', 'GHSA-w73w-hhm4-q25p', 'GHSA-p96f-8xj2-g85p']) {
      expect(real.ids.has(id), `${id} 已随 zcode 补丁修复，不应留在清单`).toBe(false)
    }
    expect(real.ids.has('GHSA-c859-jr93-m5j4')).toBe(true)
    const doc = JSON.parse(readFileSync(resolve(root, 'config/accepted-vulnerabilities.json'), 'utf8')) as {
      accepted: Array<{ id: string; package?: string }>
    }
    expect(doc.accepted.filter((entry) => entry.package === 'tar').map((entry) => entry.id)).toEqual([])
  })

  it('studio 面的 cross-spawn 三条通告按 npm 回退串登记并指向 N38-13（studio 仍是 7.0.6；旧范围串 cross-spawn@7.0.0 - 7.0.6 已不匹配，不得残留）', () => {
    const doc = JSON.parse(readFileSync(resolve(root, 'config/accepted-vulnerabilities.json'), 'utf8')) as {
      accepted: Array<{ id: string; tracking?: string }>
    }
    expect(doc.accepted.find((entry) => entry.id === 'cross-spawn@7.0.0 - 7.1.0')?.tracking).toBe('N38-13')
    expect(real.ids.has('cross-spawn@7.0.0 - 7.0.6')).toBe(false)
  })

  it('id 与审计输出的两种口径逐字对齐（npm 回退串含空格连字符；GHSA 号原样）', () => {
    expect(real.ids.has('katex@0.11.0 - 0.18.1')).toBe(true)
    expect(real.ids.has('GHSA-c475-qrg2-pj4r')).toBe(true)
    expect(real.ids.has('GHSA-238p-pmpm-9mq7')).toBe(true)
  })
})
