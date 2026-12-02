import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  classifyPointer,
  evaluateDomainReadiness,
  extractPathPointer,
  parseDomainRegistry,
  readDomainReadiness,
  type RegistryDomain,
} from '../domain-readiness'

const dirs: string[] = []

function tmp(): string {
  const dir = mkdtempSync(join(tmpdir(), 'domain-readiness-'))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function domain(overrides: Partial<RegistryDomain> = {}): RegistryDomain {
  return {
    domain: 'pay',
    board: 'pay',
    profiles: ['pay-fintech'],
    knowledge: ['~/kb/pay'],
    targetSkill: '~/skills/pay-team',
    owner: 'orchestrator',
    ...overrides,
  }
}

describe('parseDomainRegistry：只读六栏，行残缺不猜', () => {
  it('解析 knowledge 数组与 target_skill；缺 domain 的行跳过', () => {
    const parsed = parseDomainRegistry(`updated: '2026-09-17'
domains:
  - domain: pay
    board: pay
    profiles: [pay-fintech, pay-infra]
    knowledge:
      - ~/kb/pay
      - 描述文本
    target_skill: pending
    owner_of_domain: orchestrator
  - board: broken
`)
    expect('domains' in parsed).toBe(true)
    if (!('domains' in parsed)) return
    expect(parsed.updated).toBe('2026-09-17')
    expect(parsed.domains).toHaveLength(1)
    expect(parsed.domains[0]).toMatchObject({
      domain: 'pay',
      board: 'pay',
      profiles: ['pay-fintech', 'pay-infra'],
      knowledge: ['~/kb/pay', '描述文本'],
      targetSkill: 'pending',
      owner: 'orchestrator',
    })
  })

  it('坏 YAML 与缺 domains 都如实报错', () => {
    expect('reason' in parseDomainRegistry('domains: [')).toBe(true)
    const noDomains = parseDomainRegistry('foo: bar')
    expect('reason' in noDomains).toBe(true)
    if ('reason' in noDomains) expect(noDomains.reason).toContain('domains')
  })
})

describe('classifyPointer：路径才检查存在', () => {
  it('~ / 绝对 / 相对路径算 path；带空白或中文括号的描述算 description', () => {
    expect(classifyPointer('~/.hermes/kb/')).toBe('path')
    expect(classifyPointer('/abs/kb')).toBe('path')
    expect(classifyPointer('team/shared/kb')).toBe('path')
    expect(classifyPointer('网安知识库（hack 团队 references/）')).toBe('description')
    expect(classifyPointer('软件开发交付标准工作模板 v1.0.0，2026-09-17 起')).toBe('description')
  })

  it('路径+注记抽取前导路径，注记不参与判定', () => {
    expect(extractPathPointer('~/.hermes/shared/domain-knowledge/pay/ (pay-kb, tag v1; 2026 迁居)')).toEqual({
      path: '~/.hermes/shared/domain-knowledge/pay/',
      note: 'pay-kb, tag v1; 2026 迁居',
    })
    expect(extractPathPointer('~/.hermes/delivery/（软件开发交付标准工作模板）')).toEqual({
      path: '~/.hermes/delivery/',
      note: '软件开发交付标准工作模板',
    })
    expect(extractPathPointer('网安知识库（hack 团队 references/）')).toBeNull()
    expect(extractPathPointer('软件开发交付标准工作模板 v1.0.0，2026-09-17 起')).toBeNull()
  })
})

describe('evaluateDomainReadiness：三轴四态', () => {
  const base = {
    homeDir: '/home/u',
    repoRoot: '/repo',
    profileDirs: ['/repo/team/profiles'],
  }

  it('三轴全可达 → readyAxes=3、无缺口', () => {
    const exists = (p: string): boolean =>
      ['/repo/team/profiles/pay-fintech', '/home/u/kb/pay', '/home/u/skills/pay-team'].includes(p)
    const [out] = evaluateDomainReadiness([domain()], { ...base, exists })
    expect(out.readyAxes).toBe(3)
    expect(out.gaps).toEqual([])
    expect(out.axes.map((axis) => axis.status)).toEqual(['ready', 'ready', 'ready'])
  })

  it('岗位/知识/技能各缺一项 → 三轴 partial/missing，缺口逐条列出', () => {
    const exists = (p: string): boolean =>
      p === '/repo/team/profiles/pay-fintech' || p === '/home/u/kb/pay'
    const [out] = evaluateDomainReadiness([
      domain({ profiles: ['pay-fintech', 'pay-infra'], knowledge: ['~/kb/pay', '/abs/kb'], targetSkill: 'pending' }),
    ], { ...base, exists })
    expect(out.axes[0].status).toBe('partial')
    expect(out.axes[0].gaps).toContain('岗位目录不存在：pay-infra')
    expect(out.axes[1].status).toBe('partial')
    expect(out.axes[1].gaps).toContain('知识路径不存在：/abs/kb')
    expect(out.axes[2].status).toBe('missing')
    expect(out.axes[2].gaps.join()).toContain('pending')
  })

  it('只有描述文字 → unverified，不记 missing', () => {
    const [out] = evaluateDomainReadiness([
      domain({ knowledge: ['网安知识库（hack 团队 references/）'], targetSkill: '待生成' }),
    ], { ...base, exists: () => false })
    expect(out.axes[1].status).toBe('unverified')
    expect(out.axes[1].gaps).toEqual([])
    expect(out.axes[2].status).toBe('unverified')
  })

  it('knowledge 为空记 missing 并给出明确缺口', () => {
    const [out] = evaluateDomainReadiness([domain({ knowledge: [] })], { ...base, exists: () => true })
    expect(out.axes[1].status).toBe('missing')
    expect(out.axes[1].gaps[0]).toContain('knowledge 为空')
  })

  it('~ 展开到注入的 homeDir', () => {
    const seen: string[] = []
    evaluateDomainReadiness([domain({ targetSkill: '~/skills/pay-team' })], {
      ...base,
      exists: (p) => {
        seen.push(p)
        return false
      },
    })
    expect(seen).toContain('/home/u/skills/pay-team')
  })

  it('路径+注记且路径存在 → 指针就绪，注记只进 evidence', () => {
    const [out] = evaluateDomainReadiness([
      domain({ knowledge: ['~/kb/pay/ (tag v1; 2026 迁居)'] }),
    ], {
      ...base,
      exists: (p) => p === '/home/u/kb/pay/',
    })
    expect(out.axes[1].status).toBe('ready')
    expect(out.axes[1].evidence[0]).toContain('注：tag v1; 2026 迁居')
  })

  it('入口轴全缺 → missing', () => {
    const [out] = evaluateDomainReadiness([domain({ board: '', owner: null, profiles: [] })], {
      ...base,
      exists: () => false,
    })
    expect(out.axes[0].status).toBe('missing')
  })
})

describe('readDomainReadiness：读入口 fail-soft', () => {
  it('注册表缺席 → available:false + problems', () => {
    const report = readDomainReadiness({ registryPath: '/nonexistent-registry-xyz' })
    expect(report.available).toBe(false)
    expect(report.domains).toEqual([])
    expect(report.problems[0]).toContain('不存在')
  })

  it('坏 YAML → available:false + 原因', () => {
    const path = join(tmp(), 'bad.yaml')
    writeFileSync(path, 'domains: [', 'utf-8')
    const report = readDomainReadiness({ registryPath: path })
    expect(report.available).toBe(false)
    expect(report.problems[0]).toContain('解析失败')
  })

  it('多域汇总计数与逐域三轴一致', () => {
    const path = join(tmp(), 'registry.yaml')
    writeFileSync(path, `updated: '2026-12-02'
domains:
  - domain: ready
    board: ready
    profiles: [p1]
    knowledge: [~/kb/ready]
    target_skill: ~/skills/ready
    owner_of_domain: owner
  - domain: missing
    board: ''
    profiles: []
    knowledge: []
    target_skill: pending
    owner_of_domain: null
`, 'utf-8')
    const report = readDomainReadiness({
      registryPath: path,
      homeDir: '/home/u',
      repoRoot: '/repo',
      profileDirs: ['/repo/team/profiles'],
      exists: (p) => ['/repo/team/profiles/p1', '/home/u/kb/ready', '/home/u/skills/ready'].includes(p),
    })
    expect(report.available).toBe(true)
    expect(report.summary).toEqual({ total: 2, ready: 1, partial: 0, missing: 1, unverified: 0 })
    const ready = report.domains.find((d) => d.domain === 'ready')!
    expect(ready.readyAxes).toBe(3)
    const missing = report.domains.find((d) => d.domain === 'missing')!
    expect(missing.readyAxes).toBe(0)
    expect(missing.axes.every((axis) => axis.status === 'missing')).toBe(true)
  })
})
