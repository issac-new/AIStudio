// service-link-resolution 测试（FDE 批二 Task 2；spec 2026-12-02-fde-service-links-impl.md）。
//
// 覆盖：任务→看板跨板定位（坏库跳过）、发起域映射（注册表缺席/未登记/坏档不猜）、
// 执行单元解析七类失败码与两种单元类型（含 unitType 缺失按 post 保守处理）、
// 最新 run/任务状态/证据数读取（含 started_at 同值按 id 倒序、无库全空）、
// serviceLinkContext 每次调用读盘不缓存。
// 夹具：mkdtemp 隔离 HERMES_HOME（看板 sqlite）＋ DOMAIN_REGISTRY_PATH（注册表副本）
// ＋ AGENT_IDENTITY_STORE（身份册与 people.json）＋ HERMES_EVIDENCE_DIR（证据台账）。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { createRequire } from 'node:module'
import { appendEvidence } from '../../evidence/evidence-store'
import {
  boardOfTask,
  kanbanRoot,
  resolveExecutorUnit,
  resolveRequesterDomain,
  serviceLinkContext,
  taskRunFacts,
} from '../service-link-resolution'

const nodeRequire = createRequire('/index.js')
type Stmt = {
  get: (...params: unknown[]) => unknown
  run: (...params: unknown[]) => unknown
}
type Db = { exec: (sql: string) => void; prepare: (sql: string) => Stmt; close: () => void }
const { DatabaseSync } = nodeRequire('node:sqlite') as { DatabaseSync: new (path: string) => Db }

let home = ''
let registryPath = ''
let identityDir = ''

const REGISTRY = `version: 1
updated: '2026-12-02'
domains:
- domain: swarm
  board: swarm
  profiles:
  - orchestrator
  - worker-coder
- domain: ops
  board: ops
  profiles:
  - ops-devops
  - assist-bot
  - untyped-bot
  - retired-bot
  - nocard-bot
  - inactive-owner-bot
  - noreviewer-bot
  - same-reviewer-bot
  - reviewer-inactive-bot
`

/** 完整责任卡面（本任务只消费 unitType/primaryOwner/reviewer，其余字段仅求形似）。 */
const CARD: Record<string, unknown> = {
  deliveryStandard: '按验收标准交付',
  unitType: 'post',
  riskTier: 'tier2',
  primaryOwner: 'p-1',
  reviewer: 'p-2',
  escalation: ['出现事故立即升级'],
  pauseConditions: ['异常即暂停'],
  takerOver: 'p-1',
  testCaseVersion: 'v1',
  costBudget: { limit: 100, unit: '小时' },
  maintainer: 'p-1',
  deploymentLocation: '本机',
}

function identity(id: string, name: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id,
    name,
    kind: 'agent',
    owner: 'p-1',
    toolAllowlist: [],
    credentials: [],
    delegations: [],
    createdAt: 1,
    updatedAt: 1,
    lifecycle: { stage: 'running', history: [] },
    ...overrides,
  }
}

function writeRegistry(yaml = REGISTRY): string {
  registryPath = join(home, 'domain-registry.yaml')
  writeFileSync(registryPath, yaml, 'utf8')
  process.env.DOMAIN_REGISTRY_PATH = registryPath
  return registryPath
}

function writeIdentities(identities: unknown[]): void {
  identityDir = join(home, 'identity')
  mkdirSync(identityDir, { recursive: true })
  writeFileSync(
    join(identityDir, 'identities.json'),
    JSON.stringify({ identities, nextSeq: 50, nextDelegationSeq: 1 }),
    'utf8',
  )
  writeFileSync(
    join(identityDir, 'people.json'),
    JSON.stringify({
      people: [
        { id: 'p-1', name: '主责甲', emails: [], active: true, source: 'manual', createdAt: 1 },
        { id: 'p-2', name: '复核乙', emails: [], active: true, source: 'manual', createdAt: 1 },
        { id: 'p-3', name: '停用丙', emails: [], active: false, source: 'manual', createdAt: 1 },
      ],
      nextSeq: 4,
    }),
    'utf8',
  )
  process.env.AGENT_IDENTITY_STORE = identityDir
}

function seedIdentities(): void {
  writeIdentities([
    identity('aid-ops', 'ops-devops', { responsibilityCard: { ...CARD } }),
    identity('aid-assist', 'assist-bot', {
      responsibilityCard: { ...CARD, unitType: 'assistant', reviewer: undefined },
    }),
    // unitType 缺省：解析按 post 保守处理
    identity('aid-untyped', 'untyped-bot', {
      responsibilityCard: (() => {
        const { unitType: _drop, ...rest } = CARD
        return rest
      })(),
    }),
    // 单元名不在 profiles 且 id 也不在 profiles：即使 id === name 也必须被域围栏拒
    identity('aid-odd', 'aid-odd', { responsibilityCard: { ...CARD } }),
    // 同名身份两条：按名称引用须报歧义（unit_unknown），不得任选一条
    identity('aid-dup-1', 'dup-bot'),
    identity('aid-dup-2', 'dup-bot'),
    identity('aid-retired', 'retired-bot', { lifecycle: { stage: 'retired', history: [] } }),
    identity('aid-nocard', 'nocard-bot'),
    identity('aid-owner-inactive', 'inactive-owner-bot', {
      responsibilityCard: { ...CARD, primaryOwner: 'p-3' },
    }),
    identity('aid-noreviewer', 'noreviewer-bot', {
      responsibilityCard: { ...CARD, reviewer: undefined },
    }),
    identity('aid-same-reviewer', 'same-reviewer-bot', {
      responsibilityCard: { ...CARD, reviewer: 'p-1' },
    }),
    identity('aid-reviewer-inactive', 'reviewer-inactive-bot', {
      responsibilityCard: { ...CARD, reviewer: 'p-3' },
    }),
  ])
}

function boardPath(slug: string): string {
  return slug === 'default' ? join(home, 'kanban.db') : join(home, 'kanban', 'boards', slug, 'kanban.db')
}

function seedBoard(
  slug: string,
  tasks: Array<[string, string]> = [],
  runs: Array<[string, string, number]> = [],
): void {
  const path = boardPath(slug)
  mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec('CREATE TABLE tasks (id TEXT PRIMARY KEY, status TEXT)')
  db.exec('CREATE TABLE task_runs (id TEXT PRIMARY KEY, task_id TEXT, started_at INTEGER)')
  db.exec('CREATE TABLE task_events (id INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT, kind TEXT, payload TEXT, created_at INTEGER)')
  for (const [id, status] of tasks) {
    db.prepare('INSERT INTO tasks (id, status) VALUES (?, ?)').run(id, status)
  }
  for (const [id, taskId, startedAt] of runs) {
    db.prepare('INSERT INTO task_runs (id, task_id, started_at) VALUES (?, ?, ?)').run(id, taskId, startedAt)
  }
  db.close()
}

function addRun(slug: string, id: string, taskId: string, startedAt: number): void {
  const db = new DatabaseSync(boardPath(slug))
  db.prepare('INSERT INTO task_runs (id, task_id, started_at) VALUES (?, ?, ?)').run(id, taskId, startedAt)
  db.close()
}

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'service-link-res-'))
  process.env.HERMES_HOME = home
  process.env.HERMES_EVIDENCE_DIR = join(home, 'evidence')
  writeRegistry()
  seedIdentities()
  // swarm 板：t1 运行中，两次 run（run-2 更晚）；证据 1 条
  seedBoard('swarm', [['t1', 'running']], [['run-1', 't1', 100], ['run-2', 't1', 200]])
  appendEvidence({ evidenceId: 'ev-1', taskId: 't1', kind: 'artifact', at: 1000, ref: 'evidence://ev-1' })
})

afterEach(() => {
  vi.restoreAllMocks()
  rmSync(home, { recursive: true, force: true })
  delete process.env.HERMES_HOME
  delete process.env.HERMES_KANBAN_HOME
  delete process.env.DOMAIN_REGISTRY_PATH
  delete process.env.AGENT_IDENTITY_STORE
  delete process.env.HERMES_EVIDENCE_DIR
})

describe('boardOfTask（跨板定位）', () => {
  it('按任务 id 命中看板 slug', () => {
    expect(boardOfTask('t1')).toBe('swarm')
  })

  it('HERMES_KANBAN_HOME 独立于 HERMES_HOME 时仍解析任务与运行事实（2026-12-02 隔离走查）', () => {
    const emptyHermes = mkdtempSync(join(tmpdir(), 'service-link-hermes-empty-'))
    process.env.HERMES_HOME = emptyHermes
    process.env.HERMES_KANBAN_HOME = home
    try {
      expect(kanbanRoot()).toBe(home)
      expect(boardOfTask('t1')).toBe('swarm')
      expect(taskRunFacts('t1')).toMatchObject({
        latestRunId: 'run-2',
        status: 'running',
        evidenceCount: 1,
      })
    } finally {
      delete process.env.HERMES_KANBAN_HOME
      rmSync(emptyHermes, { recursive: true, force: true })
    }
  })

  it('未知任务与空 id 返回 null', () => {
    expect(boardOfTask('t-ghost')).toBeNull()
    expect(boardOfTask('   ')).toBeNull()
  })

  it('坏库跳过并 warn，后续板仍可命中', () => {
    // default 主库在枚举序最前：写坏文件保证先被读到并抛错
    writeFileSync(join(home, 'kanban.db'), 'not a sqlite database', 'utf8')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(boardOfTask('t1')).toBe('swarm')
    expect(warn).toHaveBeenCalled()
  })
})

describe('resolveRequesterDomain（发起域）', () => {
  it('根任务所属看板映射注册表领域', () => {
    expect(resolveRequesterDomain('t1')).toEqual({ requesterDomain: 'swarm', board: 'swarm' })
  })

  it('任务不在任何板 → null', () => {
    expect(resolveRequesterDomain('t-ghost')).toBeNull()
  })

  it('看板未登记 → null（不猜领域）', () => {
    seedBoard('misc', [['t-misc', 'running']], [])
    expect(resolveRequesterDomain('t-misc')).toBeNull()
  })

  it('注册表缺席/坏档 → null', () => {
    rmSync(registryPath)
    expect(resolveRequesterDomain('t1')).toBeNull()
    writeRegistry('{{{ bad yaml')
    expect(resolveRequesterDomain('t1')).toBeNull()
  })
})

describe('resolveExecutorUnit（执行单元）', () => {
  it('post 单元成功：主责＋复核双签', () => {
    expect(resolveExecutorUnit('ops', 'aid-ops')).toMatchObject({
      ok: true,
      unit: {
        unitId: 'aid-ops',
        name: 'ops-devops',
        unitType: 'post',
        primaryOwner: 'p-1',
        reviewer: 'p-2',
        requiredRoles: ['primary', 'reviewer'],
      },
    })
  })

  it('assistant 单元只需主责签，复核缺省为 null', () => {
    expect(resolveExecutorUnit('ops', 'aid-assist')).toMatchObject({
      ok: true,
      unit: { unitType: 'assistant', reviewer: null, requiredRoles: ['primary'] },
    })
  })

  it('unitType 缺失按 post 保守处理', () => {
    expect(resolveExecutorUnit('ops', 'aid-untyped')).toMatchObject({
      ok: true,
      unit: { unitType: 'post', requiredRoles: ['primary', 'reviewer'] },
    })
  })

  it('按名称引用解析（注册表 profile 名），按 id 引用同样可用', () => {
    expect(resolveExecutorUnit('ops', 'ops-devops')).toMatchObject({
      ok: true,
      unit: { unitId: 'aid-ops', name: 'ops-devops' },
    })
    expect(resolveExecutorUnit('ops', 'aid-ops')).toMatchObject({
      ok: true,
      unit: { unitId: 'aid-ops', name: 'ops-devops' },
    })
  })

  it('unit_not_in_domain：名字与 id 均不在 profiles 时拒（即使 id === name）', () => {
    expect(resolveExecutorUnit('ops', 'aid-odd')).toMatchObject({
      ok: false,
      code: 'unit_not_in_domain',
    })
  })

  it('unit_unknown：同名身份多条按歧义拒，不猜一个', () => {
    const result = resolveExecutorUnit('ops', 'dup-bot')
    expect(result).toMatchObject({ ok: false, code: 'unit_unknown' })
    expect(result.ok === false && result.problem).toContain('歧义')
  })

  it('domain_unknown：域不存在/注册表缺席/坏档', () => {
    expect(resolveExecutorUnit('nope', 'aid-ops')).toMatchObject({ ok: false, code: 'domain_unknown' })
    rmSync(registryPath)
    expect(resolveExecutorUnit('ops', 'aid-ops')).toMatchObject({ ok: false, code: 'domain_unknown' })
    writeRegistry('{{{ bad yaml')
    expect(resolveExecutorUnit('ops', 'aid-ops')).toMatchObject({ ok: false, code: 'domain_unknown' })
  })

  it('unit_unknown：身份不存在', () => {
    expect(resolveExecutorUnit('ops', 'aid-nope')).toMatchObject({ ok: false, code: 'unit_unknown' })
  })

  it('unit_not_in_domain：身份不在该域 profiles', () => {
    expect(resolveExecutorUnit('swarm', 'aid-ops')).toMatchObject({ ok: false, code: 'unit_not_in_domain' })
  })

  it('unit_retired：已退役单元拒', () => {
    expect(resolveExecutorUnit('ops', 'aid-retired')).toMatchObject({ ok: false, code: 'unit_retired' })
  })

  it('card_missing：责任卡缺失拒', () => {
    expect(resolveExecutorUnit('ops', 'aid-nocard')).toMatchObject({ ok: false, code: 'card_missing' })
  })

  it('owner_inactive：主责任人不在岗拒', () => {
    expect(resolveExecutorUnit('ops', 'aid-owner-inactive')).toMatchObject({ ok: false, code: 'owner_inactive' })
  })

  it('reviewer_required：缺复核人/复核人不在岗/与主责同人', () => {
    expect(resolveExecutorUnit('ops', 'aid-noreviewer')).toMatchObject({ ok: false, code: 'reviewer_required' })
    expect(resolveExecutorUnit('ops', 'aid-reviewer-inactive')).toMatchObject({ ok: false, code: 'reviewer_required' })
    expect(resolveExecutorUnit('ops', 'aid-same-reviewer')).toMatchObject({ ok: false, code: 'reviewer_required' })
  })

  it('身份册坏档不抛，按 unit_unknown 返回', () => {
    writeFileSync(join(identityDir, 'identities.json'), '{bad json', 'utf8')
    expect(() => resolveExecutorUnit('ops', 'aid-ops')).not.toThrow()
    expect(resolveExecutorUnit('ops', 'aid-ops')).toMatchObject({ ok: false, code: 'unit_unknown' })
  })

  it('在岗名单不可读时按 owner_inactive 拒（不抛）', () => {
    writeFileSync(join(identityDir, 'people.json'), '{bad json', 'utf8')
    expect(() => resolveExecutorUnit('ops', 'aid-ops')).not.toThrow()
    expect(resolveExecutorUnit('ops', 'aid-ops')).toMatchObject({ ok: false, code: 'owner_inactive' })
  })
})

describe('taskRunFacts（任务运行事实）', () => {
  it('最新 run + 任务状态 + 证据数', () => {
    expect(taskRunFacts('t1')).toEqual({ latestRunId: 'run-2', status: 'running', evidenceCount: 1 })
  })

  it('started_at 同值按 id 倒序取第一条', () => {
    addRun('swarm', 'run-9', 't1', 200)
    expect(taskRunFacts('t1').latestRunId).toBe('run-9')
  })

  it('任务存在但无 run → latestRunId null，状态照读', () => {
    seedBoard('quiet', [['t-quiet', 'done']], [])
    expect(taskRunFacts('t-quiet')).toEqual({ latestRunId: null, status: 'done', evidenceCount: 0 })
  })

  it('无看板库 → 全空不抛', () => {
    const emptyHome = mkdtempSync(join(tmpdir(), 'service-link-res-empty-'))
    try {
      process.env.HERMES_HOME = emptyHome
      expect(() => taskRunFacts('t1')).not.toThrow()
      expect(taskRunFacts('t1')).toEqual({ latestRunId: null, status: null, evidenceCount: 0 })
    } finally {
      rmSync(emptyHome, { recursive: true, force: true })
    }
  })

  it('坏库跳过，后续板仍读到事实', () => {
    writeFileSync(join(home, 'kanban.db'), 'not a sqlite database', 'utf8')
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(taskRunFacts('t1')).toEqual({ latestRunId: 'run-2', status: 'running', evidenceCount: 1 })
  })
})

describe('serviceLinkContext（投影上下文）', () => {
  it('产出最新 run 与任务状态读取器', () => {
    const ctx = serviceLinkContext()
    expect(ctx.latestRunIdOf('t1')).toBe('run-2')
    expect(ctx.taskStatusOf('t1')).toBe('running')
    expect(ctx.latestRunIdOf('t-ghost')).toBeNull()
    expect(ctx.taskStatusOf('t-ghost')).toBeNull()
  })

  it('每次调用读盘，不缓存', () => {
    const ctx = serviceLinkContext()
    expect(ctx.latestRunIdOf('t1')).toBe('run-2')
    addRun('swarm', 'run-3', 't1', 300)
    expect(ctx.latestRunIdOf('t1')).toBe('run-3')
  })
})
