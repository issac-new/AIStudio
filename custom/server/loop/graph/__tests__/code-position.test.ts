// 检查点的代码位置守门（2026-12-19 吸收 L057，P228 覆盖层一小步）：落盘与读旧库、读取器、按提交号建树、
// 分叉重建与改指。用临时目录里的真 git 仓与真工作树；不碰仓外的任何循环数据。
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCodePositionReader, listStateWorktreeIds, readCodePositions, remapStateWorktreeIds } from '../code-position'
import { CheckpointManager } from '../checkpoint-manager'
import { createEventLogStore, InMemoryEventLogStore, type StoredCheckpoint } from '../event-log-store'
import { GraphService } from '../graph-service'
import { createGraphAssembly } from '../graph-assembly'
import { GraphBuilder, fnNode, humanNode } from '../graph-definition'
import { reducers } from '../types'
import { WorktreeManager } from '../../engine/worktree-manager'

let dir = ''
let repo = ''
let loopDir = ''
const savedLoopDir = process.env.HERMES_LOOP_DIR
let firstCommit = ''
let secondCommit = ''

const git = (cwd: string, ...args: string[]): string => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
const headOf = (cwd: string): string => git(cwd, 'rev-parse', 'HEAD')

/** 临时主仓：两个提交；循环数据根指到临时目录。 */
beforeEach(() => {
  // 取真实路径：系统临时目录在 /var 下是到 /private/var 的符号链接，git 报的是真实路径
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'code-position-')))
  process.env.HERMES_LOOP_DIR = join(dir, 'loop')
  repo = join(dir, 'repo')
  loopDir = join(dir, 'loop')
  mkdirSync(repo, { recursive: true })
  git(repo, 'init', '-q')
  git(repo, 'config', 'user.email', 't@example.invalid')
  git(repo, 'config', 'user.name', '测试')
  writeFileSync(join(repo, 'a.txt'), 'one\n')
  git(repo, 'add', 'a.txt')
  git(repo, 'commit', '-q', '-m', 'first')
  firstCommit = headOf(repo)
  writeFileSync(join(repo, 'a.txt'), 'two\n')
  git(repo, 'add', 'a.txt')
  git(repo, 'commit', '-q', '-m', 'second')
  secondCommit = headOf(repo)
})

afterEach(() => {
  if (savedLoopDir === undefined) delete process.env.HERMES_LOOP_DIR
  else process.env.HERMES_LOOP_DIR = savedLoopDir
  rmSync(dir, { recursive: true, force: true })
})

function checkpoint(over: Partial<StoredCheckpoint> = {}): StoredCheckpoint {
  return {
    id: 'cp-g1-r1-1', runId: 'r1', graphId: 'g1', superStep: 1,
    state: {}, nextNodes: [], pendingInterrupts: [], iterCounters: {},
    totalCost: 0, startedAtMs: 1, createdAt: '2026-12-19T00:00:00.000Z', ...over,
  }
}

describe('状态里的工作树号', () => {
  it('列出顶层通道数组里带 worktreeId 的条目：去重排序；双跑占位号不算；别的形状不看', () => {
    const state = {
      contracts: [{ id: 'c2', worktreeId: 'wt-b' }, { id: 'c1', worktreeId: 'wt-a' }, { id: 'c3', worktreeId: 'wt-a' }, { id: 'c4', worktreeId: 'dryrun:c4' }, { id: 'c5' }],
      nested: { inner: [{ worktreeId: 'wt-deep' }] },
      stage: 'plan',
    }
    expect(listStateWorktreeIds(state)).toEqual(['wt-a', 'wt-b'])
  })

  it('按映射改指：命中的换、没命中的不动，返回改了几处', () => {
    const state = { contracts: [{ id: 'c1', worktreeId: 'wt-a' }, { id: 'c2', worktreeId: 'wt-b' }], stage: 'plan' }
    expect(remapStateWorktreeIds(state, { 'wt-a': 'wt-a-fork-x' })).toBe(1)
    expect(state.contracts.map((c) => c.worktreeId)).toEqual(['wt-a-fork-x', 'wt-b'])
  })
})

describe('读取器（真 git）', () => {
  it('读出工作树根、主仓根、提交号与干净度；目录不在或不是 git 仓的跳过', async () => {
    const manager = new WorktreeManager(loopDir)
    await manager.createAt('wt-a', { repoRoot: repo, commit: secondCommit, baseDir: loopDir })
    const positions = await readCodePositions(['wt-a', 'wt-missing'], loopDir)
    expect(positions).toEqual([{ worktreeId: 'wt-a', path: join(loopDir, 'worktrees', 'wt-a'), repo, commit: secondCommit, dirty: false }])
    mkdirSync(join(loopDir, 'worktrees', 'wt-plain'), { recursive: true })
    writeFileSync(join(loopDir, 'worktrees', 'wt-a', 'scratch.txt'), 'tmp\n')
    expect(await readCodePositions(['wt-a', 'wt-plain'], loopDir)).toEqual([
      { worktreeId: 'wt-a', path: join(loopDir, 'worktrees', 'wt-a'), repo, commit: secondCommit, dirty: true },
    ])
    // 绑定根目录的读取器与直接传根等价
    expect(await createCodePositionReader(loopDir)(['wt-a'])).toHaveLength(1)
  })
})

describe('落盘', () => {
  it('内存实现与 SQLite 实现都原样往返；没带代码位置的检查点读出来没有这个字段', async () => {
    const position = { worktreeId: 'wt-a', path: '/x/worktrees/wt-a', repo: '/x', commit: 'c'.repeat(40), dirty: true }
    const stores = [new InMemoryEventLogStore(), createEventLogStore(':memory:')]
    for (const store of stores) {
      await store.saveCheckpoint(checkpoint({ id: 'cp-with', superStep: 1, codePositions: [position] }))
      await store.saveCheckpoint(checkpoint({ id: 'cp-without', superStep: 2 }))
      const [withPosition, without] = await store.listCheckpoints('r1')
      expect(withPosition.codePositions).toEqual([position])
      expect('codePositions' in without).toBe(false)
      expect((await store.getLatestCheckpoint('r1'))?.superStep).toBe(2)
    }
  })

  it('旧库（没有 code_positions 列）打开即补列：旧检查点读出来不带代码位置，新检查点照常往返', () => {
    const dbPath = join(dir, 'old-graph.sqlite')
    const raw = new DatabaseSync(dbPath)
    raw.exec(`
      CREATE TABLE graph_checkpoints (
        id TEXT PRIMARY KEY, run_id TEXT NOT NULL, graph_id TEXT NOT NULL,
        super_step INTEGER NOT NULL, state TEXT NOT NULL, next_nodes TEXT NOT NULL,
        pending_interrupts TEXT NOT NULL, iter_counters TEXT NOT NULL,
        total_cost REAL NOT NULL, started_at_ms INTEGER NOT NULL, created_at TEXT NOT NULL,
        join_ledger TEXT
      );
    `)
    raw.prepare(`INSERT INTO graph_checkpoints VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run('cp-old', 'r-old', 'g1', 1, '{}', '[]', '[]', '{}', 0, 1, '2026-11-01T00:00:00.000Z', null)
    raw.close()
    const store = createEventLogStore(dbPath)
    expect(store.constructor.name).toBe('SqliteEventLogStore')
    return (async () => {
      const old = await store.listCheckpoints('r-old')
      expect(old).toHaveLength(1)
      expect('codePositions' in old[0]!).toBe(false)
      const position = { worktreeId: 'wt-a', path: '/x/worktrees/wt-a', repo: '/x', commit: firstCommit, dirty: false }
      await store.saveCheckpoint(checkpoint({ id: 'cp-new', runId: 'r-old', superStep: 2, codePositions: [position] }))
      expect((await store.listCheckpoints('r-old'))[1]!.codePositions).toEqual([position])
    })()
  })

  it('列值坏了不当代码位置：读出来不带这个字段', () => {
    const dbPath = join(dir, 'bad-json.sqlite')
    const store = createEventLogStore(dbPath) as unknown as { db: DatabaseSync }
    return (async () => {
      await store.saveCheckpoint(checkpoint({ id: 'cp-1', superStep: 1 }))
      // 绕过写入面直接把列改坏，模拟外部改库
      store.db.prepare(`UPDATE graph_checkpoints SET code_positions = ? WHERE id = ?`).run('{坏了', 'cp-1')
      const loaded = (await createEventLogStore(dbPath).listCheckpoints('r1'))[0]!
      expect('codePositions' in loaded).toBe(false)
    })()
  })
})

describe('工作树管理器按提交号建树', () => {
  it('createAt 落在指定提交号上（不是主仓最新提交）；create 仍建在最新提交', async () => {
    const manager = new WorktreeManager(loopDir)
    await manager.createAt('wt-old', { repoRoot: repo, commit: firstCommit, baseDir: loopDir })
    expect(headOf(join(loopDir, 'worktrees', 'wt-old'))).toBe(firstCommit)
    expect(git(join(loopDir, 'worktrees', 'wt-old'), 'status', '--porcelain')).toBe('')
    await manager.create({ id: 'task/1' } as never, { repoRoot: repo, baseDir: loopDir })
    expect(headOf(join(loopDir, 'worktrees', 'wt-1'))).toBe(secondCommit)
  })
})

/** 一张小图：setup 把带工作树号的契约写进状态 → gate 等人 → seen 把当时的工作树号抄出来。 */
function contractsGraph() {
  return new GraphBuilder('contracts-flow', 'Contracts')
    .addChannel('contracts', { reducer: reducers.overwrite(), default: [] as Array<{ id: string; worktreeId: string }> })
    .addChannel('seen', { reducer: reducers.overwrite(), default: '' })
    .addNode(fnNode('setup', async () => ({ update: { contracts: [{ id: 'c1', worktreeId: 'wt-src' }] } })))
    .addNode(humanNode('gate', 'go?'))
    .addNode(fnNode('seen', async (s: Record<string, unknown>) => ({ update: { seen: String((s.contracts as Array<{ worktreeId: string }>)[0]!.worktreeId) } })))
    .setEntry('setup').addEdge('setup', 'gate').addEdge('gate', 'seen')
    .build()
}

describe('保存检查点时落代码位置，分叉时重建工作树', () => {
  async function sourceWorktree(): Promise<WorktreeManager> {
    const manager = new WorktreeManager(loopDir)
    await manager.createAt('wt-src', { repoRoot: repo, commit: secondCommit, baseDir: loopDir })
    return manager
  }

  function service(manager: WorktreeManager | undefined, eventLog = new InMemoryEventLogStore()) {
    const svc = new GraphService({
      eventLog,
      worktreeManager: manager,
      deps: { codePositionReader: createCodePositionReader(loopDir) },
    })
    svc.registerGraph(contractsGraph())
    return { svc, eventLog }
  }

  it('运行到等人那一步，检查点带着源工作树的提交号；分叉后新树在同一个提交号上，副本状态改指到新树，续跑用的是新树', async () => {
    const manager = await sourceWorktree()
    const { svc, eventLog } = service(manager)
    const { runId } = await svc.startRun('contracts-flow')
    const base = (await eventLog.getLatestCheckpoint(runId))!
    expect(base.codePositions).toEqual([{ worktreeId: 'wt-src', path: join(loopDir, 'worktrees', 'wt-src'), repo, commit: secondCommit, dirty: false }])

    const { runId: forkedId } = await svc.forkRun(runId, base.superStep)
    const replay = await svc.replayRun(forkedId)
    const forkedEvent = replay.find((e) => e.kind === 'run.forked')!
    const mapping = forkedEvent.payload.worktrees as Array<{ from: string; to: string; commit: string; sourceDirty: boolean }>
    expect(mapping).toHaveLength(1)
    expect(mapping[0]).toMatchObject({ from: 'wt-src', commit: secondCommit, sourceDirty: false })
    expect(mapping[0]!.to).toBe(`wt-src-fork-${forkedId.slice(forkedId.lastIndexOf('-fork-') + 6)}`)
    // 新树在记下的提交号上；源树原样还在
    const rebuiltPath = join(loopDir, 'worktrees', mapping[0]!.to)
    expect(headOf(rebuiltPath)).toBe(secondCommit)
    expect(headOf(join(loopDir, 'worktrees', 'wt-src'))).toBe(secondCommit)
    // 副本：状态改指、代码位置换成新树并标明来源
    const forked = (await eventLog.getLatestCheckpoint(forkedId))!
    expect((forked.state.contracts as Array<{ worktreeId: string }>)[0]!.worktreeId).toBe(mapping[0]!.to)
    expect(forked.codePositions).toEqual([{
      worktreeId: mapping[0]!.to, path: rebuiltPath, repo, commit: secondCommit, dirty: false,
      forkedFrom: { worktreeId: 'wt-src', dirty: false },
    }])
    // 续跑分叉：后续节点看到的是新树
    await svc.startRun('contracts-flow', undefined, forkedId)
    const done = await svc.resumeRun(forkedId, forked.pendingInterrupts[0]!.id, 'yes')
    expect(done.status).toBe('completed')
    expect(done.state.seen).toBe(mapping[0]!.to)
    // 源运行的状态没被改指
    expect((base.state.contracts as Array<{ worktreeId: string }>)[0]!.worktreeId).toBe('wt-src')
  })

  it('源树当时有未提交改动：新树从提交号起步不带这些改动，事件与副本里都标明', async () => {
    const manager = await sourceWorktree()
    writeFileSync(join(loopDir, 'worktrees', 'wt-src', 'uncommitted.txt'), '没提交的活\n')
    const { svc, eventLog } = service(manager)
    const { runId } = await svc.startRun('contracts-flow')
    const base = (await eventLog.getLatestCheckpoint(runId))!
    expect(base.codePositions![0]!.dirty).toBe(true)
    const { runId: forkedId } = await svc.forkRun(runId, base.superStep)
    const forkedEvent = (await svc.replayRun(forkedId)).find((e) => e.kind === 'run.forked')!
    expect((forkedEvent.payload.worktrees as Array<{ sourceDirty: boolean }>)[0]!.sourceDirty).toBe(true)
    const forked = (await eventLog.getLatestCheckpoint(forkedId))!
    expect(forked.codePositions![0]).toMatchObject({ dirty: false, forkedFrom: { worktreeId: 'wt-src', dirty: true } })
    const rebuilt = forked.codePositions![0]!.path
    expect(existsSync(join(rebuilt, 'uncommitted.txt'))).toBe(false)
    // 源树里的未提交改动原样还在
    expect(existsSync(join(loopDir, 'worktrees', 'wt-src', 'uncommitted.txt'))).toBe(true)
  })

  it('重建失败：分叉整体拒绝并说明原因；不留分叉账、不留半截工作树', async () => {
    const manager = await sourceWorktree()
    const bogus = 'f'.repeat(40)
    const eventLog = new InMemoryEventLogStore()
    const svc = new GraphService({
      eventLog,
      worktreeManager: manager,
      deps: { codePositionReader: async () => [{ worktreeId: 'wt-src', path: join(loopDir, 'worktrees', 'wt-src'), repo, commit: bogus, dirty: false }] },
    })
    svc.registerGraph(contractsGraph())
    const { runId } = await svc.startRun('contracts-flow')
    const before = svc.listRuns().map((r) => r.runId)
    await expect(svc.forkRun(runId, 1)).rejects.toThrow('fork_worktree_rebuild_failed')
    expect(svc.listRuns().map((r) => r.runId)).toEqual(before)
    expect(await eventLog.listRuns()).toEqual([{ runId, graphId: 'contracts-flow' }])
    expect(readdirSync(join(loopDir, 'worktrees')).sort()).toEqual(['wt-src'])
  })

  it('两棵树里第二棵重建失败：第一棵也被回收，不留半截', async () => {
    const manager = new WorktreeManager(loopDir)
    await manager.createAt('wt-src', { repoRoot: repo, commit: secondCommit, baseDir: loopDir })
    await manager.createAt('wt-two', { repoRoot: repo, commit: secondCommit, baseDir: loopDir })
    const position = (worktreeId: string, commit: string) => ({ worktreeId, path: join(loopDir, 'worktrees', worktreeId), repo, commit, dirty: false })
    const eventLog = new InMemoryEventLogStore()
    const svc = new GraphService({
      eventLog,
      worktreeManager: manager,
      deps: { codePositionReader: async () => [position('wt-src', secondCommit), position('wt-two', 'f'.repeat(40))] },
    })
    svc.registerGraph(contractsGraph())
    const { runId } = await svc.startRun('contracts-flow')
    await expect(svc.forkRun(runId, 1)).rejects.toThrow('fork_worktree_rebuild_failed')
    expect(readdirSync(join(loopDir, 'worktrees')).sort()).toEqual(['wt-src', 'wt-two'])
    expect(await eventLog.listRuns()).toEqual([{ runId, graphId: 'contracts-flow' }])
  })

  it('树都重建好了、落分叉账时失败：已重建的树也回收，分叉不留账', async () => {
    const manager = await sourceWorktree()
    const eventLog = new InMemoryEventLogStore()
    // 分叉运行一落检查点就失败（模拟磁盘写不进去）；源运行照常
    const original = InMemoryEventLogStore.prototype.saveCheckpoint
    eventLog.saveCheckpoint = async (c) => {
      if (c.runId.includes('-fork-')) throw new Error('disk full')
      return original.call(eventLog, c)
    }
    const svc = new GraphService({ eventLog, worktreeManager: manager, deps: { codePositionReader: createCodePositionReader(loopDir) } })
    svc.registerGraph(contractsGraph())
    const { runId } = await svc.startRun('contracts-flow')
    await expect(svc.forkRun(runId, 1)).rejects.toThrow('disk full')
    expect(readdirSync(join(loopDir, 'worktrees')).sort()).toEqual(['wt-src'])
    expect(await eventLog.listRuns()).toEqual([{ runId, graphId: 'contracts-flow' }])
  })

  it('没装配工作树管理器：不重建，分叉行为与改动前一致（副本照旧指向源树）', async () => {
    await sourceWorktree()
    const { svc, eventLog } = service(undefined)
    const { runId } = await svc.startRun('contracts-flow')
    const { runId: forkedId } = await svc.forkRun(runId, 1)
    const forkedEvent = (await svc.replayRun(forkedId)).find((e) => e.kind === 'run.forked')!
    expect(forkedEvent.payload.worktrees).toEqual([])
    const forked = (await eventLog.getLatestCheckpoint(forkedId))!
    expect((forked.state.contracts as Array<{ worktreeId: string }>)[0]!.worktreeId).toBe('wt-src')
    expect(forked.codePositions![0]!.worktreeId).toBe('wt-src')
    expect(readdirSync(join(loopDir, 'worktrees')).sort()).toEqual(['wt-src'])
  })

  it('状态里没有工作树的检查点不带代码位置（既有图运行的检查点形状不变）', async () => {
    const eventLog = new InMemoryEventLogStore()
    const other = new GraphService({ eventLog })
    other.registerGraph(new GraphBuilder('plain', 'Plain')
      .addChannel('x', { reducer: reducers.overwrite(), default: 0 })
      .addNode(fnNode('a', async () => ({ update: { x: 1 } })))
      .setEntry('a').build())
    const { runId } = await other.startRun('plain')
    expect('codePositions' in (await eventLog.getLatestCheckpoint(runId))!).toBe(false)
  })

  it('生产装配把阶段节点用的同一个工作树管理器交给图服务（不在装配里转交的话分叉不会重建）', () => {
    const manager = { createAt: async () => 'wt-x', remove: async () => {} }
    const engineDeps = {
      dryRun: false, connectors: [], store: {}, worktreeManager: manager,
      dispatcher: {}, verifier: {}, persistence: {}, log: () => {},
    }
    const assembly = createGraphAssembly({
      engineDeps: engineDeps as never,
      eventLog: new InMemoryEventLogStore(),
      shadowEventLog: new InMemoryEventLogStore(),
      mode: 'legacy',
    })
    expect((assembly.graphService as unknown as { opts: { worktreeManager?: unknown } }).opts.worktreeManager).toBe(manager)
  })

  it('检查点管理器：传映射才改指；映射随 run.forked 落日志', async () => {
    const log = new InMemoryEventLogStore()
    const manager = new CheckpointManager(log)
    await manager.save(checkpoint({ state: { contracts: [{ id: 'c1', worktreeId: 'wt-a' }] }, codePositions: [{ worktreeId: 'wt-a', path: '/b/worktrees/wt-a', repo: '/r', commit: firstCommit, dirty: true }] }))
    const untouched = await manager.fork('r1', 1, 'r2')
    expect((untouched.state.contracts as Array<{ worktreeId: string }>)[0]!.worktreeId).toBe('wt-a')
    expect(((await log.query('r2')).find((e) => e.kind === 'run.forked')!.payload.worktrees as unknown[])).toEqual([])
    const rebuilt = await manager.fork('r1', 1, 'r3', [{ from: 'wt-a', to: 'wt-a-fork-z', commit: firstCommit, sourceDirty: true }])
    expect((rebuilt.state.contracts as Array<{ worktreeId: string }>)[0]!.worktreeId).toBe('wt-a-fork-z')
    expect(rebuilt.codePositions).toEqual([{ worktreeId: 'wt-a-fork-z', path: '/b/worktrees/wt-a-fork-z', repo: '/r', commit: firstCommit, dirty: false, forkedFrom: { worktreeId: 'wt-a', dirty: true } }])
    expect(((await log.query('r3')).find((e) => e.kind === 'run.forked')!.payload.worktrees as unknown[])).toEqual([{ from: 'wt-a', to: 'wt-a-fork-z', commit: firstCommit, sourceDirty: true }])
  })
})
