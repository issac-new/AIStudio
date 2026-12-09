// kanban-resolution 测试（Task 10；spec 2026-11-19-ai-native-operating-model-design.md
// §3.3.2/§4.4）。覆盖三面：
//   1) 读层 fail-soft：outcomeOfTask 绑定快道＋findByRootTask 兜底（激活后未绑定
//      窗口防御）、tasksByOutcome 跨板聚合、rootTaskSummary 只读投影；
//   2) 控制器注入面正身：tasksTerminalOf（全部关联任务 done/archived/cancelled 才
//      true；混合终态 false；空集 fail-closed false）、verifyRootTask（存在性三态）；
//   3) 派发门 resolveDispatchOutcome：无合同 null 原行为、cancelled/settled 拒
//      （code=outcome_not_active）、快照关键源失败拒（code=outcome_context_unavailable）、
//      active/draft/observing 生成快照＋幂等补绑定＋透出三元组。
// 夹具：临时 hermes home 建板库（kanban-bind.test.ts 同款表结构）＋outcome 台账/
// 人员名册测试 override；合同状态推进用直写 contract.json（读层不解释迁移合法性，
// 状态机守卫由 state-machine.test.ts 把守）。
import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import {
  OutcomeDispatchError,
  bindOutcomeFamily,
  outcomeOfTask,
  resolveDispatchOutcome,
  rootTaskSummary,
  tasksByOutcome,
  tasksByOutcomeStrict,
  tasksTerminalOf,
  verifyRootTask,
} from '../kanban-resolution'
import { _useOutcomeStoreForTests, createContract, listSnapshots } from '../outcome-store'
import type { OutcomeContract } from '../types'

const nodeRequire: NodeRequire = (() => {
  try { return createRequire('/index.js') } catch { return null as unknown as NodeRequire }
})()

type Db = {
  exec: (sql: string) => void
  prepare: (sql: string) => { get: (...p: unknown[]) => any; all: (...p: unknown[]) => any[]; run: (...p: unknown[]) => unknown }
  close: () => void
}
const { DatabaseSync } = nodeRequire('node:sqlite') as { DatabaseSync: new (p: string) => Db }

let home = ''
let tmpOutcome = ''
let tmpPeople = ''
let db: Db | null = null

function openBoard(dbPath = join(home, 'kanban.db')): Db {
  const d = new DatabaseSync(dbPath)
  d.exec(`CREATE TABLE tasks (
    id TEXT PRIMARY KEY, title TEXT, status TEXT,
    outcome_id TEXT, version INTEGER NOT NULL DEFAULT 0)`)
  d.exec(`CREATE TABLE task_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT, kind TEXT, payload TEXT, created_at INTEGER)`)
  d.exec(`CREATE TABLE task_links (parent_id TEXT, child_id TEXT)`)
  return d
}

function addTask(id: string, status: string, outcomeId: string | null, title = `标题-${id}`): void {
  db!.prepare('INSERT INTO tasks (id, title, status, outcome_id) VALUES (?, ?, ?, ?)').run(id, title, status, outcomeId)
}

function addLink(parentId: string, childId: string): void {
  db!.prepare('INSERT INTO task_links (parent_id, child_id) VALUES (?, ?)').run(parentId, childId)
}

/** 建合同（draft）并直写推进到指定状态——读层只认 contract.json 现值。 */
async function seedContract(outcomeId: string, rootTaskId: string, status: OutcomeContract['status']): Promise<OutcomeContract> {
  const created = createContract(
    {
      schemaVersion: 1,
      outcomeId,
      rootTaskId,
      version: 1,
      title: '发布事故率下降',
      valueStatement: '降低发布流程引发的生产事故',
      ownerPersonId: 'p-1',
      measures: [{
        measureId: 'm1', name: '事故数', definition: '滚动 30 天 P0+P1 事故数', unit: '次',
        operator: 'lte', baseline: null, target: 0, sourceRef: 'incidents://release/p0p1',
      }],
      acceptance: { statements: ['事故数归零'], requiredEvidenceKinds: ['metric'] },
      scope: { included: ['发布流程'], excluded: [] },
      riskTier: 'medium',
      defaultReversibility: 'reversible',
      verificationOwnerId: 'p-2',
      contextPolicy: { allowedScopes: ['project'], excludedSourceKinds: [] },
      learningOptIn: false,
      status: 'draft',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    } as never,
    'seeder',
  )
  expect(created.ok).toBe(true)
  const file = join(tmpOutcome, outcomeId, 'contract.json')
  const c = JSON.parse(readFileSync(file, 'utf8')) as OutcomeContract
  c.status = status
  writeFileSync(file, JSON.stringify(c))
  return c
}

beforeEach(async () => {
  home = mkdtempSync(join(tmpdir(), 'kanban-res-'))
  tmpOutcome = mkdtempSync(join(tmpdir(), 'kanban-res-store-'))
  tmpPeople = mkdtempSync(join(tmpdir(), 'kanban-res-people-'))
  db = openBoard()
  process.env.HERMES_HOME = home
  _useOutcomeStoreForTests(tmpOutcome)
  const people = await import('../../agentidentity/people')
  people._usePeopleStoreForTests(tmpPeople)
  for (const id of ['p-1', 'p-2']) {
    people.upsertPerson({ id, name: `人-${id}` }, 'seed')
    people.activatePerson(id, 'seed')
  }
})

afterEach(() => {
  try { db?.close() } catch { /* noop */ }
  db = null
  delete process.env.HERMES_HOME
  _useOutcomeStoreForTests(null)
  rmSync(home, { recursive: true, force: true })
  rmSync(tmpOutcome, { recursive: true, force: true })
  rmSync(tmpPeople, { recursive: true, force: true })
})

describe('outcomeOfTask（绑定快道＋rootTask 兜底）', () => {
  it('绑定在且合同可读：返回合同', async () => {
    await seedContract('oc-bound', 'tk-1', 'active')
    addTask('tk-1', 'todo', 'oc-bound')
    const c = outcomeOfTask('tk-1')
    expect(c?.outcomeId).toBe('oc-bound')
  })

  it('绑定指向失联合同：兜底台账命中同根合同则仍返回（漂移防御）', async () => {
    await seedContract('oc-x', 'tk-2', 'active')
    addTask('tk-2', 'todo', 'oc-missing')
    const c = outcomeOfTask('tk-2')
    expect(c?.outcomeId).toBe('oc-x')
  })

  it('激活后未绑定窗口：无绑定但台账 rootTaskId 命中→返回合同（守卫不失明）', async () => {
    await seedContract('oc-window', 'tk-3', 'active')
    addTask('tk-3', 'todo', null)
    const c = outcomeOfTask('tk-3')
    expect(c?.outcomeId).toBe('oc-window')
  })

  it('无绑定无合同：null（原行为面）', async () => {
    addTask('tk-4', 'todo', null)
    expect(outcomeOfTask('tk-4')).toBeNull()
  })

  it('任务不在任何板：仍可经台账兜底命中（库/台账漂移防御）', async () => {
    await seedContract('oc-drift', 'tk-ghost', 'cancelled')
    expect(outcomeOfTask('tk-ghost')?.outcomeId).toBe('oc-drift')
  })

  it('空 taskId：null；绑定在而合同彻底不存在：null', async () => {
    expect(outcomeOfTask('')).toBeNull()
    expect(outcomeOfTask('  ')).toBeNull()
    addTask('tk-5', 'todo', 'oc-none')
    expect(outcomeOfTask('tk-5')).toBeNull()
  })
})

describe('tasksByOutcome / rootTaskSummary（只读投影）', () => {
  it('跨板聚合同 outcome 任务（id/status），确定性排序', async () => {
    addTask('tk-b', 'done', 'oc-agg')
    addTask('tk-a', 'running', 'oc-agg')
    addTask('tk-other', 'todo', null)
    // 第二块板（业务命名板）
    const boardDir = join(home, 'kanban', 'boards', 'teamx')
    mkdirSync(boardDir, { recursive: true })
    const db2 = openBoard(join(boardDir, 'kanban.db'))
    db2.prepare('INSERT INTO tasks (id, title, status, outcome_id) VALUES (?, ?, ?, ?)').run('tk-c', 't', 'archived', 'oc-agg')
    db2.close()
    expect(tasksByOutcome('oc-agg')).toEqual([
      { id: 'tk-a', status: 'running' },
      { id: 'tk-b', status: 'done' },
      { id: 'tk-c', status: 'archived' },
    ])
    expect(tasksByOutcome('oc-none')).toEqual([])
  })

  it('rootTaskSummary：命中返回 id/title/status；查无返回 null', () => {
    addTask('tk-sum', 'review', null, '根任务标题')
    expect(rootTaskSummary('tk-sum')).toEqual({ id: 'tk-sum', title: '根任务标题', status: 'review' })
    expect(rootTaskSummary('tk-absent')).toBeNull()
  })
})

describe('tasksByOutcomeStrict（坏档/缺列严格化，终审 I2）', () => {
  it('全部可读：rows 聚合、available=true、零缺口', () => {
    addTask('tk-a', 'done', 'oc-strict')
    addTask('tk-b', 'todo', 'oc-strict')
    expect(tasksByOutcomeStrict('oc-strict')).toEqual({
      rows: [{ id: 'tk-a', status: 'done' }, { id: 'tk-b', status: 'todo' }],
      available: true,
      unreadable: 0,
      schemaMissing: 0,
    })
  })

  it('某板 tasks 表缺 outcome_id 列 → schemaMissing=1、available=false（仍返回可读板行）', () => {
    addTask('tk-a', 'done', 'oc-strict')
    const legacyDir = join(home, 'kanban', 'boards', 'legacy')
    mkdirSync(legacyDir, { recursive: true })
    const legacy = new DatabaseSync(join(legacyDir, 'kanban.db'))
    legacy.exec('CREATE TABLE tasks (id TEXT PRIMARY KEY, title TEXT, status TEXT)')
    legacy.close()
    const scan = tasksByOutcomeStrict('oc-strict')
    expect(scan.rows).toEqual([{ id: 'tk-a', status: 'done' }])
    expect(scan.schemaMissing).toBe(1)
    expect(scan.unreadable).toBe(0)
    expect(scan.available).toBe(false)
    // 既有 fail-soft 口径不变：tasksByOutcome 仍返回可读板行（不因坏板整体清空）
    expect(tasksByOutcome('oc-strict')).toEqual([{ id: 'tk-a', status: 'done' }])
  })

  it('坏板库 → unreadable=1、available=false（与缺列分开计数）', () => {
    addTask('tk-a', 'done', 'oc-strict')
    const brokenDir = join(home, 'kanban', 'boards', 'broken')
    mkdirSync(brokenDir, { recursive: true })
    writeFileSync(join(brokenDir, 'kanban.db'), 'not a sqlite database', 'utf8')
    const scan = tasksByOutcomeStrict('oc-strict')
    expect(scan.rows).toEqual([{ id: 'tk-a', status: 'done' }])
    expect(scan.unreadable).toBe(1)
    expect(scan.schemaMissing).toBe(0)
    expect(scan.available).toBe(false)
  })
})

describe('tasksTerminalOf（observing 守卫正身）', () => {
  it('全部终态（done/archived/cancelled）→ true', () => {
    addTask('k1', 'done', 'oc-t1')
    addTask('k2', 'archived', 'oc-t1')
    addTask('k3', 'cancelled', 'oc-t1')
    expect(tasksTerminalOf('oc-t1')).toBe(true)
  })

  it('混合终态（任一非终态）→ false', () => {
    addTask('k1', 'done', 'oc-t2')
    addTask('k2', 'running', 'oc-t2')
    addTask('k3', 'blocked', 'oc-t2')
    expect(tasksTerminalOf('oc-t2')).toBe(false)
  })

  it('空集 fail-closed → false（零关联任务=绑定面不可证明，不借空集放行 observing）', async () => {
    expect(tasksTerminalOf('oc-empty')).toBe(false)
  })
})

describe('verifyRootTask（根任务存在性三态）', () => {
  it('存在 → {ok:true}；可枚举但不存在 → {ok:false}；无任何板库 → null（不可证明）', async () => {
    addTask('tk-root', 'todo', null)
    expect(verifyRootTask('tk-root')).toEqual({ ok: true })
    expect(verifyRootTask('tk-absent')).toEqual({ ok: false })
    // 无库 home（独立临时目录无 kanban.db）：归属不可证明
    const empty = mkdtempSync(join(tmpdir(), 'kanban-res-nodb-'))
    try {
      expect(verifyRootTask('tk-root', { home: empty })).toBeNull()
    } finally {
      rmSync(empty, { recursive: true, force: true })
    }
  })
})

describe('verifyRootTask 的发起人归属（规格 2026-12-09 批一变更 6）', () => {
  it('不传发起人时返回形状不变：{ok:true}；任务不存在仍 {ok:false}', () => {
    addTask('tk-rel', 'todo', null)
    expect(verifyRootTask('tk-rel')).toEqual({ ok: true })
    expect(verifyRootTask('tk-absent', {}, { username: 'p-1' })).toEqual({ ok: false })
  })

  it('板库缺创建人/负责人两列 → actorRelated:false（证明不了就不算有关系）', () => {
    addTask('tk-nocol', 'todo', null)
    expect(verifyRootTask('tk-nocol', {}, { username: 'p-1' })).toEqual({ ok: true, actorRelated: false })
  })

  it('发起人是创建人 → true（不分大小写）；登录名或档位名对上负责人 → true；都对不上 → false', () => {
    db!.exec('ALTER TABLE tasks ADD COLUMN assignee TEXT')
    db!.exec('ALTER TABLE tasks ADD COLUMN created_by TEXT')
    addTask('tk-rel', 'todo', null)
    db!.prepare('UPDATE tasks SET created_by = ?, assignee = ? WHERE id = ?').run('Creator-One', 'ops-profile', 'tk-rel')
    expect(verifyRootTask('tk-rel', {}, { username: 'creator-one' })).toEqual({ ok: true, actorRelated: true })
    expect(verifyRootTask('tk-rel', {}, { username: 'someone', profiles: ['OPS-Profile'] })).toEqual({ ok: true, actorRelated: true })
    expect(verifyRootTask('tk-rel', {}, { username: 'ops-profile' })).toEqual({ ok: true, actorRelated: true })
    expect(verifyRootTask('tk-rel', {}, { username: 'someone', profiles: ['other-profile'] })).toEqual({ ok: true, actorRelated: false })
  })

  it('发起人没有登录名也没有档位 → false（不借空名单放行）', () => {
    addTask('tk-rel', 'todo', null)
    expect(verifyRootTask('tk-rel', {}, { username: '   ', profiles: [] })).toEqual({ ok: true, actorRelated: false })
  })
})

describe('resolveDispatchOutcome（派发门）', () => {
  it('无合同：null（dispatch 原行为）', async () => {
    addTask('tk-free', 'todo', null)
    expect(await resolveDispatchOutcome('tk-free')).toBeNull()
  })

  it.each(['cancelled', 'settled'] as const)('终态 %s → 抛 OutcomeDispatchError(outcome_not_active)', async (status) => {
    await seedContract('oc-dead', 'tk-dead', status)
    addTask('tk-dead', 'todo', 'oc-dead')
    try {
      await resolveDispatchOutcome('tk-dead')
      throw new Error('unreachable')
    } catch (e) {
      expect(e).toBeInstanceOf(OutcomeDispatchError)
      const err = e as OutcomeDispatchError
      expect(err.name).toBe('OutcomeDispatchError')
      expect(err.code).toBe('outcome_not_active')
      expect(err.message).toContain('oc-dead')
    }
  })

  it.each(['active', 'draft', 'observing'] as const)('非终态 %s → 快照落账＋幂等补绑定＋透出三元组', async (status) => {
    const c = await seedContract('oc-live', 'tk-live', status)
    addTask('tk-live', 'todo', null) // 未绑定窗口：门须补绑定
    const ctx = await resolveDispatchOutcome('tk-live')
    expect(ctx).toMatchObject({ outcomeId: 'oc-live', contractVersion: c.version })
    expect(ctx!.snapshotId).toMatch(/^snap-[0-9a-f]{16}$/)
    // 快照已物化落账（sha256 幂等重放返回同一 snapshotId）
    expect(listSnapshots('oc-live').some((s) => s.snapshotId === ctx!.snapshotId)).toBe(true)
    const again = await resolveDispatchOutcome('tk-live')
    expect(again!.snapshotId).toBe(ctx!.snapshotId)
    // 补绑定生效：库面 outcome_id 已写
    const row = db!.prepare('SELECT outcome_id FROM tasks WHERE id = ?').get('tk-live') as { outcome_id: string | null }
    expect(row.outcome_id).toBe('oc-live')
    // 幂等：同值重绑不重复落 outcome_bound 审计事件（kanban-bind 三态契约）
    const evs = db!.prepare("SELECT COUNT(*) AS n FROM task_events WHERE task_id = ? AND kind = 'outcome_bound'").get('tk-live') as { n: number }
    expect(Number(evs.n)).toBe(1)
  })

  it('快照关键源失败（身份册缺席 owner）→ 抛 OutcomeDispatchError(outcome_context_unavailable)', async () => {
    await seedContract('oc-nop', 'tk-nop', 'active')
    addTask('tk-nop', 'todo', 'oc-nop')
    const people = await import('../../agentidentity/people')
    people._usePeopleStoreForTests(mkdtempSync(join(tmpdir(), 'kanban-res-empty-people-')))
    try {
      await resolveDispatchOutcome('tk-nop')
      throw new Error('unreachable')
    } catch (e) {
      expect(e).toBeInstanceOf(OutcomeDispatchError)
      const err = e as OutcomeDispatchError
      expect(err.code).toBe('outcome_context_unavailable')
      expect(err.problems.join('\n')).toContain('身份关键源失败')
    }
  })

  it('任务摘要缺席（卡行不可读）→ outcome_context_unavailable', async () => {
    await seedContract('oc-notask', 'tk-vanish', 'active')
    // 卡行不存在：绑定路径落空、台账兜底命中合同，但快照任务关键源失败
    try {
      await resolveDispatchOutcome('tk-vanish')
      throw new Error('unreachable')
    } catch (e) {
      expect((e as OutcomeDispatchError).code).toBe('outcome_context_unavailable')
    }
  })
})

describe('bindOutcomeFamily（激活即绑定，审查修复轮二 I2）', () => {
  it('根＋子＋孙全绑定（task_links 图遍历），逐卡落 outcome_bound 审计事件；不连通卡不动', () => {
    for (const id of ['r1', 'c1', 'c2', 'g1', 'unrelated']) addTask(id, 'todo', null)
    addLink('r1', 'c1')
    addLink('r1', 'c2')
    addLink('c1', 'g1') // 多级：孙卡也在传播面
    const r = bindOutcomeFamily('oc-fam', 'r1')
    expect(r.ok).toBe(true)
    expect([...(r.bound ?? [])].sort()).toEqual(['c1', 'c2', 'g1', 'r1'])
    for (const id of ['r1', 'c1', 'c2', 'g1']) {
      const row = db!.prepare('SELECT outcome_id FROM tasks WHERE id = ?').get(id) as { outcome_id: string | null }
      expect(row.outcome_id).toBe('oc-fam')
    }
    const evs = db!.prepare("SELECT COUNT(*) AS n FROM task_events WHERE kind = 'outcome_bound'").get() as { n: number }
    expect(Number(evs.n)).toBe(4)
    const other = db!.prepare('SELECT outcome_id FROM tasks WHERE id = ?').get('unrelated') as { outcome_id: string | null }
    expect(other.outcome_id).toBeNull()
  })

  it('同值幂等重跑：ok、bound 空、unchanged=全家、零新增事件', () => {
    for (const id of ['r1', 'c1']) addTask(id, 'todo', null)
    addLink('r1', 'c1')
    expect(bindOutcomeFamily('oc-idem2', 'r1').ok).toBe(true)
    const again = bindOutcomeFamily('oc-idem2', 'r1')
    expect(again.ok).toBe(true)
    expect(again.bound).toEqual([])
    expect([...(again.unchanged ?? [])].sort()).toEqual(['c1', 'r1'])
    const evs = db!.prepare("SELECT COUNT(*) AS n FROM task_events WHERE kind = 'outcome_bound'").get() as { n: number }
    expect(Number(evs.n)).toBe(2) // 只有首轮两条
  })

  it('异值子卡→ok:false outcome_conflict 且零写入（根不绑、无任何事件）——失败不留半绑态', () => {
    addTask('r1', 'todo', null)
    addTask('c1', 'todo', 'oc-other')
    addLink('r1', 'c1')
    const r = bindOutcomeFamily('oc-fam', 'r1')
    expect(r).toMatchObject({ ok: false, code: 'outcome_conflict' })
    expect((r.problems ?? []).join('\n')).toContain('c1')
    const root = db!.prepare('SELECT outcome_id FROM tasks WHERE id = ?').get('r1') as { outcome_id: string | null }
    expect(root.outcome_id).toBeNull() // 预检先行：冲突在写前拦截
    const child = db!.prepare('SELECT outcome_id FROM tasks WHERE id = ?').get('c1') as { outcome_id: string | null }
    expect(child.outcome_id).toBe('oc-other')
    const evs = db!.prepare('SELECT COUNT(*) AS n FROM task_events').get() as { n: number }
    expect(Number(evs.n)).toBe(0)
  })

  it('根任务不存在→root_task_missing；幽灵链接（链接在而卡行缺席）跳过不阻断', () => {
    expect(bindOutcomeFamily('oc-x', 'tk-none')).toMatchObject({ ok: false, code: 'root_task_missing' })
    addTask('r2', 'todo', null)
    addLink('r2', 'ghost') // 链接指向不存在的卡：跳过（不是「既有子卡」）
    const r = bindOutcomeFamily('oc-fam3', 'r2')
    expect(r.ok).toBe(true)
    expect(r.bound).toEqual(['r2'])
  })

  // 批四 T2（走查 F3）：库缺 outcome_id 列（805 迁移面未覆盖，如 fresh home 由 vendor 建表）
  // 时不得吞成 root_task_missing 误导「任务不存在」——缺列是结构性错误，须专用码定向指引。
  it('库缺 outcome_id 列→schema_missing（不误报任务不存在），批四 T2', () => {
    db!.close()
    const noCol = new DatabaseSync(join(home, 'kanban.db'))
    noCol.exec('DROP TABLE tasks')
    // vendor 建表形态：无 outcome_id 列（805 只在 python 建库/迁移路径）
    noCol.exec(`CREATE TABLE tasks (
      id TEXT PRIMARY KEY, title TEXT, status TEXT,
      assignee TEXT, tenant TEXT, workspace_path TEXT)`)
    noCol.prepare("INSERT INTO tasks (id, title, status) VALUES ('r1', '卡在库', 'todo')").run()
    noCol.close()
    const r = bindOutcomeFamily('oc-fam4', 'r1')
    expect(r).toMatchObject({ ok: false, code: 'schema_missing' })
    expect((r.problems ?? []).join('\n')).toContain('outcome_id')
    expect((r.problems ?? []).join('\n')).not.toContain('不存在')
  })

  // 2026-12-02 隔离走查：部署把看板根放到 HERMES_KANBAN_HOME（与 HERMES_HOME 分离）时，
  // 激活绑定必须落到共享看板根——此前 homeOf 只看 hermesHome()，激活报
  // 「hermes home 下无看板库（激活绑定无从落位）」。
  it('HERMES_KANBAN_HOME 独立于 HERMES_HOME：激活绑定写到共享看板根（2026-12-02 隔离走查）', () => {
    const savedHermes = process.env.HERMES_HOME
    const savedKanban = process.env.HERMES_KANBAN_HOME
    const emptyHermes = mkdtempSync(join(tmpdir(), 'kanban-res-hermes-empty-'))
    const kanbanRootDir = mkdtempSync(join(tmpdir(), 'kanban-res-kh-'))
    let khDb: Db | null = null
    try {
      const boardDir = join(kanbanRootDir, 'kanban', 'boards', 'prod')
      mkdirSync(boardDir, { recursive: true })
      khDb = openBoard(join(boardDir, 'kanban.db'))
      khDb
        .prepare('INSERT INTO tasks (id, title, status, outcome_id) VALUES (?, ?, ?, ?)')
        .run('tk-kh', '根卡', 'todo', null)
      process.env.HERMES_HOME = emptyHermes
      process.env.HERMES_KANBAN_HOME = kanbanRootDir
      const r = bindOutcomeFamily('oc-kh', 'tk-kh')
      expect(r).toMatchObject({ ok: true, bound: ['tk-kh'] })
      const root = khDb.prepare('SELECT outcome_id FROM tasks WHERE id = ?').get('tk-kh') as {
        outcome_id: string | null
      }
      expect(root.outcome_id).toBe('oc-kh')
    } finally {
      try { khDb?.close() } catch { /* noop */ }
      if (savedHermes === undefined) delete process.env.HERMES_HOME
      else process.env.HERMES_HOME = savedHermes
      if (savedKanban === undefined) delete process.env.HERMES_KANBAN_HOME
      else process.env.HERMES_KANBAN_HOME = savedKanban
      rmSync(emptyHermes, { recursive: true, force: true })
      rmSync(kanbanRootDir, { recursive: true, force: true })
    }
  })
})

// ---- 批二 T5：召回留痕反查（EXPERIENCE_INJECT 双闸） ----

describe('resolveDispatchOutcome 召回留痕（批二 §四）', () => {
  it('EXPERIENCE_INJECT=1＋approved 候选：快照含经验指纹，injectionLog 可按 snapshotId 反查候选 id', async () => {
    const prev = process.env.EXPERIENCE_INJECT
    process.env.EXPERIENCE_INJECT = '1'
    const expDir = mkdtempSync(join(tmpdir(), 'exp-recall-'))
    process.env.EXP_STORE = expDir
    try {
      const { listInjectionLog } = await import('../../expcandidates/exp-store')
      // 种一个 approved 候选（作用域不限=全局）＋建卡＋合同（active）
      addTask('tk-exp', 'ready', null)
      await seedContract('oc-exp', 'tk-exp', 'active')
      // 直接造 approved 候选（绕过提取面）
      const fs = await import('node:fs')
      fs.mkdirSync(expDir, { recursive: true })
      fs.writeFileSync(join(expDir, 'exp-candidates.json'), JSON.stringify({
        candidates: [{
          id: 'exp-001', type: 'good_path', statement: '派单前先查交接规则可省一轮返工',
          fingerprint: 'fp-1', evidence: [{ taskId: 'tk-old', note: 'n', at: 1 }],
          status: 'approved', createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-02T00:00:00Z',
          injectedRuns: [],
        }], nextSeq: 2,
      }))
      const ctx = await resolveDispatchOutcome('tk-exp')
      expect(ctx).not.toBeNull()
      // 快照指纹含候选
      const { listSnapshots } = await import('../outcome-store')
      const snap = listSnapshots('oc-exp').at(-1)!
      expect(snap.approvedExperienceVersions).toContain('exp-001@2026-11-02T00:00:00Z')
      // 反查闭环：injectionLog 按 snapshotId 命中候选 id
      const rec = listInjectionLog(ctx!.snapshotId)
      expect(rec.length).toBeGreaterThanOrEqual(1)
      expect(rec[0].ids).toContain('exp-001')
      expect(rec[0].snapshotId).toBe(ctx!.snapshotId)
    } finally {
      if (prev === undefined) delete process.env.EXPERIENCE_INJECT
      else process.env.EXPERIENCE_INJECT = prev
      delete process.env.EXP_STORE
    }
  })

  it('EXPERIENCE_INJECT=0：快照无经验块（approvedExperienceVersions 仍 []）且零留痕', async () => {
    const prev = process.env.EXPERIENCE_INJECT
    process.env.EXPERIENCE_INJECT = '0'
    try {
      addTask('tk-noexp', 'ready', null)
      await seedContract('oc-noexp', 'tk-noexp', 'active')
      const ctx = await resolveDispatchOutcome('tk-noexp')
      expect(ctx).not.toBeNull()
      const { listSnapshots } = await import('../outcome-store')
      const snap = listSnapshots('oc-noexp').at(-1)!
      expect(snap.approvedExperienceVersions).toEqual([])
      expect(snap.content.experiences).toBeUndefined()
      const { listInjectionLog } = await import('../../expcandidates/exp-store')
      expect(listInjectionLog(ctx!.snapshotId)).toEqual([])
    } finally {
      if (prev === undefined) delete process.env.EXPERIENCE_INJECT
      else process.env.EXPERIENCE_INJECT = prev
    }
  })
})
