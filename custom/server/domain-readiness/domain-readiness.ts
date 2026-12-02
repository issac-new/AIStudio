// overlay/domain-readiness · 业务域上下文就绪度读模型（2026-12-02 吸收 L032 批二）。
//
// 文章口径：《授人以鱼不如授人以渔》的 Team「全景导航图」——团队与研发入口、
// 业务与架构全景、工程规范与实践经验。本仓已有登记表 team/shared/domain-registry.yaml，
// 但 knowledge / target_skill 两栏没有消费者。本模块只回答一个问题：
// 每个域登记的知识指针与技能载体，现在还能不能到达？
//
// 边界（诚实）：
//   - 只读既有字段，不新增 schema、不复制域清单、不评内容质量；
//   - 指针可达 ≠ 内容正确；描述文字无法机械验证，记 unverified 而不是 missing；
//   - 不阻断派单，不新增门；读不到正本时 available:false，不猜。
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { domainRegistryPath } from '../a2a/board-ownership'

export type DomainAxisKey = 'entry' | 'knowledge' | 'skill'
export type AxisStatus = 'ready' | 'partial' | 'missing' | 'unverified'

export interface DomainAxis {
  key: DomainAxisKey
  label: string
  status: AxisStatus
  present: string[]
  gaps: string[]
  evidence: string[]
}

export interface DomainReadiness {
  domain: string
  board: string
  owner: string | null
  profiles: string[]
  axes: DomainAxis[]
  readyAxes: number
  totalAxes: number
  gaps: string[]
}

export interface DomainReadinessReport {
  available: boolean
  source: string
  updated: string | null
  domains: DomainReadiness[]
  summary: { total: number; ready: number; partial: number; missing: number; unverified: number }
  problems: string[]
}

export interface RegistryDomain {
  domain: string
  board: string
  profiles: string[]
  knowledge: string[]
  targetSkill: string | null
  owner: string | null
}

export interface ReadinessOptions {
  /** 注册表路径；缺省复用 a2a/board-ownership 的解析序（env DOMAIN_REGISTRY_PATH ＞ 仓内正本）。 */
  registryPath?: string
  homeDir?: string
  repoRoot?: string
  /** 岗位目录候选；缺省仓内 team/profiles 与宿主 ~/.hermes/profiles。 */
  profileDirs?: string[]
  exists?: (path: string) => boolean
}

const AXIS_LABELS: Record<DomainAxisKey, string> = {
  entry: '团队与研发入口',
  knowledge: '业务与架构全景指针',
  skill: '工程规范与实践经验载体',
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

export type RegistryParseResult =
  | { updated: string | null; domains: RegistryDomain[] }
  | { reason: string }

/** 纯解析：只读本模块需要的六栏，行残缺不猜。失败用 reason 判别（不写手写失败信封）。 */
export function parseDomainRegistry(text: string): RegistryParseResult {
  let parsed: { updated?: unknown; domains?: unknown }
  try {
    const { parse } = require('yaml') as typeof import('yaml')
    parsed = parse(text) as { updated?: unknown; domains?: unknown }
  } catch (e) {
    return { reason: `domain-registry.yaml 解析失败：${e instanceof Error ? e.message : String(e)}` }
  }
  if (!parsed || !Array.isArray(parsed.domains)) {
    return { reason: 'domain-registry.yaml 缺 domains 数组（结构不符）' }
  }
  const domains: RegistryDomain[] = []
  for (const raw of parsed.domains as Array<Record<string, unknown>>) {
    const domain = str(raw?.domain)
    if (!domain) continue
    const profiles = Array.isArray(raw?.profiles)
      ? raw.profiles.filter((item): item is string => typeof item === 'string' && !!item.trim()).map((item) => item.trim())
      : []
    const knowledge = Array.isArray(raw?.knowledge)
      ? raw.knowledge.filter((item): item is string => typeof item === 'string' && !!item.trim()).map((item) => item.trim())
      : str(raw?.knowledge) ? [str(raw?.knowledge)!] : []
    domains.push({
      domain,
      board: str(raw?.board) ?? '',
      profiles,
      knowledge,
      targetSkill: str(raw?.target_skill),
      owner: str(raw?.owner_of_domain) ?? str(raw?.owner_label),
    })
  }
  return { updated: str(parsed.updated), domains }
}

/** 指针分类：像路径才检查存在；含空白/中文括号/逗号/冒号的纯描述记 unverified。 */
export function classifyPointer(raw: string): 'path' | 'description' {
  const text = raw.trim()
  if (!text) return 'description'
  if (/[\s（）()，,：:]/.test(text)) return 'description'
  if (text === '~' || text.startsWith('~/') || text.startsWith('/') || text.startsWith('.')) return 'path'
  return text.includes('/') ? 'path' : 'description'
}

/**
 * 登记表常把「路径＋注记」写在同一格（`~/kb/pay (tag …, 2026 迁居)`）。
 * 抽取第一个空白/括号前的路径 token；抽不出路径返回 null（纯描述）。
 * 注记只作展示，不参与存在性判定。
 */
export function extractPathPointer(raw: string): { path: string; note: string | null } | null {
  const text = raw.trim()
  if (!text) return null
  const match = /^([^\s（(，,：:]+)(.*)$/.exec(text)
  const candidate = match?.[1] ?? ''
  if (classifyPointer(candidate) !== 'path') return null
  const note = (match?.[2] ?? '').trim().replace(/^[（(]\s*|\s*[）)]$/g, '')
  return { path: candidate, note: note || null }
}

export function expandPointer(raw: string, opts: { homeDir: string; repoRoot: string }): string {
  const text = raw.trim()
  if (text === '~') return opts.homeDir
  if (text.startsWith('~/')) return join(opts.homeDir, text.slice(2))
  if (text.startsWith('/')) return text
  return resolve(opts.repoRoot, text)
}

function pointerStatus(present: number, gaps: number, unverified: number): AxisStatus {
  if (present > 0 && gaps === 0 && unverified === 0) return 'ready'
  if (present > 0) return 'partial'
  if (gaps > 0) return 'missing'
  return unverified > 0 ? 'unverified' : 'missing'
}

function knowledgeAxis(pointers: string[], opts: Required<Pick<ReadinessOptions, 'homeDir' | 'repoRoot' | 'exists'>>): DomainAxis {
  const present: string[] = []
  const gaps: string[] = []
  const evidence: string[] = []
  let unverified = 0
  if (pointers.length === 0) {
    return {
      key: 'knowledge',
      label: AXIS_LABELS.knowledge,
      status: 'missing',
      present: [],
      gaps: ['knowledge 为空：没有登记任何业务/架构知识指针'],
      evidence: ['knowledge: []'],
    }
  }
  for (const pointer of pointers) {
    const extracted = extractPathPointer(pointer)
    if (!extracted) {
      unverified += 1
      evidence.push(`未验证描述：${pointer}`)
      continue
    }
    const path = expandPointer(extracted.path, opts)
    if (opts.exists(path)) {
      present.push(pointer)
      evidence.push(`存在：${extracted.path}${extracted.note ? `（注：${extracted.note}）` : ''}`)
    } else {
      gaps.push(`知识路径不存在：${extracted.path}`)
      evidence.push(`缺席：${extracted.path}`)
    }
  }
  return {
    key: 'knowledge',
    label: AXIS_LABELS.knowledge,
    status: pointerStatus(present.length, gaps.length, unverified),
    present,
    gaps,
    evidence,
  }
}

function skillAxis(targetSkill: string | null, opts: Required<Pick<ReadinessOptions, 'homeDir' | 'repoRoot' | 'exists'>>): DomainAxis {
  if (!targetSkill || targetSkill === 'pending') {
    return {
      key: 'skill',
      label: AXIS_LABELS.skill,
      status: 'missing',
      present: [],
      gaps: [targetSkill ? 'target_skill 仍为 pending：目标技能尚未生成' : 'target_skill 为空：没有登记技能载体'],
      evidence: [`target_skill: ${targetSkill ?? 'null'}`],
    }
  }
  const extracted = extractPathPointer(targetSkill)
  if (!extracted) {
    return {
      key: 'skill',
      label: AXIS_LABELS.skill,
      status: 'unverified',
      present: [],
      gaps: [],
      evidence: [`未验证描述：${targetSkill}`],
    }
  }
  const path = expandPointer(extracted.path, opts)
  const ok = opts.exists(path)
  return {
    key: 'skill',
    label: AXIS_LABELS.skill,
    status: ok ? 'ready' : 'missing',
    present: ok ? [targetSkill] : [],
    gaps: ok ? [] : [`技能路径不存在：${extracted.path}`],
    evidence: [`${ok ? '存在' : '缺席'}：${extracted.path}${extracted.note ? `（注：${extracted.note}）` : ''}`],
  }
}

function entryAxis(
  domain: RegistryDomain,
  opts: Required<Pick<ReadinessOptions, 'exists'>> & { profileDirs: string[] },
): DomainAxis {
  const present: string[] = []
  const gaps: string[] = []
  const evidence: string[] = []
  if (domain.board) {
    present.push(`看板 ${domain.board}`)
    evidence.push(`看板：${domain.board}`)
  } else {
    gaps.push('board 为空')
    evidence.push('看板：缺席')
  }
  if (domain.owner) {
    present.push(`负责人 ${domain.owner}`)
    evidence.push(`负责人：${domain.owner}`)
  } else {
    gaps.push('owner_of_domain 为空')
    evidence.push('负责人：缺席')
  }
  if (domain.profiles.length === 0) {
    gaps.push('profiles 为空')
    evidence.push('岗位：缺席')
  } else {
    for (const profile of domain.profiles) {
      const found = opts.profileDirs.some((dir) => opts.exists(join(dir, profile)))
      if (found) {
        present.push(`岗位 ${profile}`)
        evidence.push(`岗位 ${profile}：存在`)
      } else {
        gaps.push(`岗位目录不存在：${profile}`)
        evidence.push(`岗位 ${profile}：缺席`)
      }
    }
  }
  const status: AxisStatus = gaps.length === 0 ? 'ready' : present.length > 0 ? 'partial' : 'missing'
  return { key: 'entry', label: AXIS_LABELS.entry, status, present, gaps, evidence }
}

export function evaluateDomainReadiness(
  domains: RegistryDomain[],
  opts: ReadinessOptions = {},
): DomainReadiness[] {
  const homeDir = opts.homeDir ?? homedir()
  const here = typeof __dirname !== 'undefined' ? __dirname : resolve(process.cwd(), 'custom/server/domain-readiness')
  const repoRoot = opts.repoRoot ?? resolve(here, '../../..')
  const exists = opts.exists ?? existsSync
  const profileDirs = opts.profileDirs ?? [join(repoRoot, 'team', 'profiles'), join(homeDir, '.hermes', 'profiles')]
  const pointerOpts = { homeDir, repoRoot, exists }
  return domains.map((domain) => {
    const axes = [
      entryAxis(domain, { exists, profileDirs }),
      knowledgeAxis(domain.knowledge, pointerOpts),
      skillAxis(domain.targetSkill, pointerOpts),
    ]
    const readyAxes = axes.filter((axis) => axis.status === 'ready').length
    return {
      domain: domain.domain,
      board: domain.board,
      owner: domain.owner,
      profiles: domain.profiles,
      axes,
      readyAxes,
      totalAxes: axes.length,
      gaps: axes.flatMap((axis) => axis.gaps),
    }
  })
}

export type DomainOverallStatus = 'ready' | 'partial' | 'missing' | 'unverified'

function domainStatus(domain: DomainReadiness): DomainOverallStatus {
  if (domain.readyAxes === domain.totalAxes) return 'ready'
  if (domain.axes.every((axis) => axis.status === 'missing')) return 'missing'
  if (domain.axes.every((axis) => axis.status === 'unverified')) return 'unverified'
  return 'partial'
}

/** 读入口：正本缺席/坏 YAML 时 available:false + problems，不造空域。 */
export function readDomainReadiness(opts: ReadinessOptions = {}): DomainReadinessReport {
  const source = opts.registryPath ?? domainRegistryPath()
  if (!existsSync(source)) {
    return {
      available: false,
      source,
      updated: null,
      domains: [],
      summary: { total: 0, ready: 0, partial: 0, missing: 0, unverified: 0 },
      problems: [`注册表不存在：${source}`],
    }
  }
  let text: string
  try {
    text = readFileSync(source, 'utf-8')
  } catch (e) {
    return {
      available: false,
      source,
      updated: null,
      domains: [],
      summary: { total: 0, ready: 0, partial: 0, missing: 0, unverified: 0 },
      problems: [`注册表不可读：${e instanceof Error ? e.message : String(e)}`],
    }
  }
  const parsed = parseDomainRegistry(text)
  if ('reason' in parsed) {
    return {
      available: false,
      source,
      updated: null,
      domains: [],
      summary: { total: 0, ready: 0, partial: 0, missing: 0, unverified: 0 },
      problems: [parsed.reason],
    }
  }
  const domains = evaluateDomainReadiness(parsed.domains, { ...opts, registryPath: source })
  const summary: DomainReadinessReport['summary'] = { total: domains.length, ready: 0, partial: 0, missing: 0, unverified: 0 }
  for (const domain of domains) summary[domainStatus(domain)] += 1
  return { available: true, source, updated: parsed.updated, domains, summary, problems: [] }
}
