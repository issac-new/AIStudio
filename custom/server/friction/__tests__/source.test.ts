// 会话只读来源与租户过滤守门：归属过滤、profile 授权前置、缺库降级与读取时归属复查。
// 基准用例来自 task-2 简报（逐字语义）；负例与时间戳归一为同一租户边界的补强。
// 变异探针约束：删除 readSelectedMessages 的二次归属复查后，「读取时归属复查」用例必须 FAIL。
import { afterAll, afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync, mkdirSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import {
  assertProfileName,
  listAccessibleSessions,
  readSelectedMessages,
  sessionIdIn,
} from '../source'
import type { FrictionActor } from '../source'

// ---------- 夹具：两个临时 SQLite 库（studio 库毫秒时间戳，profile 库秒时间戳） ----------

const SESSIONS_DDL = `
  CREATE TABLE sessions (
    id TEXT PRIMARY KEY,
    title TEXT,
    profile TEXT,
    user_id TEXT,
    studio_user_id TEXT,
    started_at INTEGER,
    last_active INTEGER
  );
  CREATE TABLE messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL DEFAULT '',
    tool_call_id TEXT,
    tool_calls TEXT,
    tool_name TEXT,
    timestamp INTEGER NOT NULL,
    token_count INTEGER,
    finish_reason TEXT,
    task_id TEXT
  );
  CREATE INDEX idx_messages_session ON messages(session_id);
`

interface FixtureSession {
  id: string
  userId?: string | null
  studioUserId?: string | null
  title?: string
  profile?: string
  startedAt?: number
  lastActive?: number
}

interface FixtureMessage {
  sessionId: string
  role: string
  content: string
  toolCallId?: string | null
  toolCalls?: string | null
  toolName?: string | null
  timestamp: number
  finishReason?: string | null
  taskId?: string | null
}

function makeDb(file: string, sessions: FixtureSession[], messages: FixtureMessage[]): void {
  const db = new DatabaseSync(file)
  try {
    db.exec(SESSIONS_DDL)
    const insSession = db.prepare(
      'INSERT INTO sessions (id, title, profile, user_id, studio_user_id, started_at, last_active) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
    for (const s of sessions) {
      insSession.run(s.id, s.title ?? `${s.id} 标题`, s.profile ?? null, s.userId ?? null, s.studioUserId ?? null, s.startedAt ?? 1699900000000, s.lastActive ?? 1699990000000)
    }
    const insMessage = db.prepare(
      'INSERT INTO messages (session_id, role, content, tool_call_id, tool_calls, tool_name, timestamp, finish_reason, task_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )
    for (const m of messages) {
      insMessage.run(m.sessionId, m.role, m.content, m.toolCallId ?? null, m.toolCalls ?? null, m.toolName ?? null, m.timestamp, m.finishReason ?? null, m.taskId ?? null)
    }
  } finally {
    db.close()
  }
}

const tempDirs: string[] = []
function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true })
})

// 本轮用例全部显式注入 dbFile/profilesRoot，宿主真实库不参与；env 覆盖只在需要时设置并恢复。
const envBackup: Record<string, string | undefined> = {}
afterEach(() => {
  for (const [key, value] of Object.entries(envBackup)) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
    delete envBackup[key]
  }
})

function setEnv(key: string, value: string): void {
  if (!(key in envBackup)) envBackup[key] = process.env[key]
  process.env[key] = value
}

const actorAlice: FrictionActor = { id: 'u1', username: 'alice', role: 'user', profiles: ['worker-coder'], status: 'active' }

// 常量窗口：days 30，now=1700000000 → 窗口起点 1697408000（秒）/ 1697408000000（毫秒）
const WINDOW_OPTS = { days: 30, now: 1700000000 }

describe('listAccessibleSessions: studio 源租户过滤', () => {
  it('普通用户只看到本人 studio 会话；profile 必须过 canAccessProfile', async () => {
    const dir = tempDir('friction-studio-')
    const db = join(dir, 'hermes-web-ui.db')
    makeDb(
      db,
      [
        { id: 'mine', userId: 'u1', studioUserId: 'u1' },
        { id: 'other', userId: 'u2', studioUserId: 'u2' },
        { id: 'old', userId: 'u1', studioUserId: 'u1', startedAt: 1600000000000, lastActive: 1600000000000 },
      ],
      [
        { sessionId: 'mine', role: 'user', content: '术语不对', timestamp: 1699980000000 },
        { sessionId: 'other', role: 'user', content: '他人会话', timestamp: 1699980000000 },
      ],
    )
    const listed = await listAccessibleSessions(actorAlice, 'studio', null, { dbFile: db, ...WINDOW_OPTS })
    expect(listed.available).toBe(true)
    // 窗口内只看到本人会话：他人会话被租户过滤、过期会话被时间窗过滤
    expect(listed.rows.map(x => x.sessionId)).toEqual(['mine'])
    expect(listed.rows[0]?.messageCount).toBe(1)
    expect(listed.rows[0]?.firstUserPreview).toBeNull()

    // 跨 ref 读他人会话：不得信任调用方传入的 ref，读取时重做归属复查
    await expect(readSelectedMessages(actorAlice, [{ ...listed.rows[0], sessionId: 'other' }], { dbFile: db }))
      .rejects.toMatchObject({ code: 'session_forbidden' })

    await expect(listAccessibleSessions(actorAlice, 'profile', '../escape', { profilesRoot: '/tmp/unused' }))
      .rejects.toMatchObject({ code: 'invalid_profile_name' })
  })

  it('super_admin 直通全部会话并可读取他人会话', async () => {
    const dir = tempDir('friction-admin-')
    const db = join(dir, 'hermes-web-ui.db')
    makeDb(
      db,
      [
        { id: 'mine', userId: 'u1', studioUserId: 'u1' },
        { id: 'other', userId: 'u2', studioUserId: 'u2' },
      ],
      [
        { sessionId: 'mine', role: 'user', content: '自己的', timestamp: 1699980000000 },
        { sessionId: 'other', role: 'user', content: '他人的', timestamp: 1699980000001 },
      ],
    )
    const admin: FrictionActor = { id: 'root', username: 'root', role: 'super_admin', profiles: [], status: 'active' }
    const listed = await listAccessibleSessions(admin, 'studio', null, { dbFile: db, ...WINDOW_OPTS })
    expect(listed.available).toBe(true)
    // 按最近活跃倒序：other(1699980000001) 在 mine(1699980000000) 前
    expect(listed.rows.map(x => x.sessionId)).toEqual(['other', 'mine'])
    const groups = await readSelectedMessages(admin, listed.rows, { dbFile: db })
    expect(groups.map(g => g.sessionId).sort()).toEqual(['mine', 'other'])
  })

  it('无 profiles 字段按用户名回填，status 缺省按 active（middleware 先例）', async () => {
    const dir = tempDir('friction-backfill-')
    const db = join(dir, 'hermes-web-ui.db')
    makeDb(db, [{ id: 's-u1', userId: 'u9', studioUserId: 'u9' }], [
      { sessionId: 's-u1', role: 'user', content: '问题', timestamp: 1699980000000 },
    ])
    const bare: FrictionActor = { id: 'u9', username: 'u9', role: 'user', profiles: undefined as unknown as string[] }
    const listed = await listAccessibleSessions(bare, 'studio', null, { dbFile: db, ...WINDOW_OPTS })
    expect(listed.rows.map(x => x.sessionId)).toEqual(['s-u1'])
  })

  it('studio 缺库返回 available:false 不抛错', async () => {
    const listed = await listAccessibleSessions(actorAlice, 'studio', null, {
      dbFile: join(tempDir('friction-missing-'), 'nope.db'),
      ...WINDOW_OPTS,
    })
    expect(listed.available).toBe(false)
    expect(listed.rows).toEqual([])
    expect(typeof listed.reason).toBe('string')
  })

  it('空库（表存在但零会话）返回 available:true rows:[]', async () => {
    const dir = tempDir('friction-empty-')
    const db = join(dir, 'hermes-web-ui.db')
    makeDb(db, [], [])
    const listed = await listAccessibleSessions(actorAlice, 'studio', null, { dbFile: db, ...WINDOW_OPTS })
    expect(listed.available).toBe(true)
    expect(listed.rows).toEqual([])
  })
})

describe('listAccessibleSessions: profile 源', () => {
  it('授权 profile 可列出全部会话（秒级时间戳归一为毫秒）', async () => {
    const root = tempDir('friction-profiles-')
    const stateDb = join(root, 'worker-coder', 'state.db')
    mkdirSync(join(root, 'worker-coder'), { recursive: true })
    // profile state.db 时间戳为 REAL/整数秒（orchestrator 先例）：断言读出时已归一毫秒
    makeDb(
      stateDb,
      [
        { id: 'run-a', userId: 'someone-else', startedAt: 1699900000, lastActive: 1699990000 },
        { id: 'run-b', userId: 'another', startedAt: 1699900000, lastActive: 1699990000 },
      ],
      [
        { sessionId: 'run-a', role: 'user', content: 'profile 会话问题', timestamp: 1699980000 },
        { sessionId: 'run-a', role: 'tool', content: 'ok', toolName: 'Bash', timestamp: 1699980001 },
      ],
    )
    const listed = await listAccessibleSessions(actorAlice, 'profile', 'worker-coder', { profilesRoot: root, ...WINDOW_OPTS })
    expect(listed.available).toBe(true)
    expect(listed.rows.map(x => x.sessionId).sort()).toEqual(['run-a', 'run-b'])
    expect(listed.rows[0]?.profile).toBe('worker-coder')
    expect(listed.rows[0]?.lastActiveAt).toBe(1699990000000)
  })

  it('越权 profile 返回 403 形错误，且先于任何文件探测（库不存在也拒）', async () => {
    const root = tempDir('friction-forbidden-')
    // secret-profile 的库根本不存在：授权必须先于 existsSync，错误码必须是 profile_forbidden
    await expect(listAccessibleSessions(actorAlice, 'profile', 'secret-profile', { profilesRoot: root, ...WINDOW_OPTS }))
      .rejects.toMatchObject({ status: 403, code: 'profile_forbidden' })
  })

  it('status disabled 的 actor 即使 profiles 含同名 profile 也拒（403），库存在仍拒', async () => {
    const root = tempDir('friction-disabled-')
    // 库真实存在且有会话：证明拒绝来自 status 判定而非缺库（修复前 OR 兜底会放行）
    const stateDb = join(root, 'worker-coder', 'state.db')
    mkdirSync(join(root, 'worker-coder'), { recursive: true })
    makeDb(stateDb, [{ id: 'run-a' }], [
      { sessionId: 'run-a', role: 'user', content: '问题', timestamp: 1699980000 },
    ])
    const disabled: FrictionActor = { id: 'u1', username: 'alice', role: 'user', profiles: ['worker-coder'], status: 'disabled' }
    await expect(listAccessibleSessions(disabled, 'profile', 'worker-coder', { profilesRoot: root, ...WINDOW_OPTS }))
      .rejects.toMatchObject({ status: 403, code: 'profile_forbidden' })
    await expect(readSelectedMessages(disabled, [{ sessionId: 'run-a' }], { source: 'profile', profile: 'worker-coder', profilesRoot: root }))
      .rejects.toMatchObject({ status: 403, code: 'profile_forbidden' })
  })

  it('status disabled 的 super_admin 同样被拒（403），不享受超管短路（L064 相邻路径根治）', async () => {
    const root = tempDir('friction-disabled-admin-')
    const stateDb = join(root, 'worker-coder', 'state.db')
    mkdirSync(join(root, 'worker-coder'), { recursive: true })
    makeDb(stateDb, [{ id: 'run-a' }], [
      { sessionId: 'run-a', role: 'user', content: '问题', timestamp: 1699980000 },
    ])
    const disabledAdmin: FrictionActor = { id: 'root', username: 'root', role: 'super_admin', profiles: [], status: 'disabled' }
    await expect(listAccessibleSessions(disabledAdmin, 'profile', 'worker-coder', { profilesRoot: root, ...WINDOW_OPTS }))
      .rejects.toMatchObject({ status: 403, code: 'profile_forbidden' })
    await expect(readSelectedMessages(disabledAdmin, [{ sessionId: 'run-a' }], { source: 'profile', profile: 'worker-coder', profilesRoot: root }))
      .rejects.toMatchObject({ status: 403, code: 'profile_forbidden' })
  })

  it('profile 缺库返回 available:false', async () => {
    const root = tempDir('friction-profile-missing-')
    mkdirSync(join(root, 'worker-coder'), { recursive: true })
    const listed = await listAccessibleSessions(actorAlice, 'profile', 'worker-coder', { profilesRoot: root, ...WINDOW_OPTS })
    expect(listed.available).toBe(false)
    expect(listed.rows).toEqual([])
  })
})

describe('readSelectedMessages: SourceMessage 映射', () => {
  it('tool_call_id/eventId/toolCalls/ok 推导/taskId 按来源行如实映射', async () => {
    const dir = tempDir('friction-read-')
    const db = join(dir, 'hermes-web-ui.db')
    makeDb(
      db,
      [{ id: 'sess-1', userId: 'u1', studioUserId: 'u1' }],
      [
        { sessionId: 'sess-1', role: 'user', content: '构建挂了', timestamp: 1699980000000, taskId: 'task-7' },
        {
          sessionId: 'sess-1', role: 'assistant', content: '执行命令', timestamp: 1699980001000,
          toolCalls: JSON.stringify([{ id: 'call-9', function: { name: 'terminal_exec' } }]),
        },
        {
          sessionId: 'sess-1', role: 'tool', content: 'ok', toolCallId: 'call-9', toolName: 'terminal_exec',
          timestamp: 1699980002000, finishReason: 'stop',
        },
        { sessionId: 'sess-1', role: 'tool', content: '权限拒绝', toolCallId: 'call-9', toolName: 'terminal_exec', timestamp: 1699980003000, finishReason: 'error' },
        { sessionId: 'sess-1', role: 'error', content: '模型超时', timestamp: 1699980004000 },
      ],
    )
    const groups = await readSelectedMessages(actorAlice, [{ sessionId: 'sess-1' }], { dbFile: db })
    expect(groups).toHaveLength(1)
    expect(groups[0]?.sessionId).toBe('sess-1')
    const msgs = groups[0]?.messages ?? []
    expect(msgs).toHaveLength(5)
    // eventId：优先 tool_call_id，否则 sessionId:id
    expect(msgs[2]).toMatchObject({ id: 3, eventId: 'call-9', sessionId: 'sess-1', role: 'tool', toolName: 'terminal_exec' })
    expect(msgs[0]?.eventId).toBe('sess-1:1')
    expect(msgs[0]?.taskId).toBe('task-7')
    // toolCalls：tool_calls JSON 的 function.name + ok 推导
    expect(msgs[1]?.toolCalls).toEqual([{ id: 'call-9', name: 'terminal_exec', ok: true }])
    // finish_reason=error 的工具行 ok=false；role=error 行 ok=false
    expect(msgs[3]?.toolCalls).toEqual([{ name: 'terminal_exec', ok: false }])
    expect(msgs[4]?.toolCalls).toEqual([])
  })

  it('无消息会话返回空数组并如实保留；归属复查拒绝未授权会话', async () => {
    const dir = tempDir('friction-readonly-')
    const db = join(dir, 'hermes-web-ui.db')
    makeDb(
      db,
      [
        { id: 'mine', userId: 'u1', studioUserId: 'u1' },
        { id: 'empty-mine', userId: 'u1', studioUserId: 'u1' },
        { id: 'theirs', userId: 'u2', studioUserId: 'u2' },
      ],
      [{ sessionId: 'mine', role: 'user', content: '只有这条', timestamp: 1699980000000 }],
    )
    const groups = await readSelectedMessages(
      actorAlice,
      [{ sessionId: 'mine' }, { sessionId: 'empty-mine' }],
      { dbFile: db },
    )
    expect(groups.map(g => g.sessionId)).toEqual(['mine', 'empty-mine'])
    expect(groups[0]?.messages).toHaveLength(1)
    expect(groups[1]?.messages).toEqual([])

    // the行 ref 直接指向他人会话：二次归属复查拒绝
    await expect(readSelectedMessages(actorAlice, [{ sessionId: 'theirs' }], { dbFile: db }))
      .rejects.toMatchObject({ status: 403, code: 'session_forbidden' })
    // 库中不存在的会话同样拒绝（无归属可证=拒）
    await expect(readSelectedMessages(actorAlice, [{ sessionId: 'ghost' }], { dbFile: db }))
      .rejects.toMatchObject({ code: 'session_forbidden' })
  })

  it('profile 源读取：授权通过后可读，越权 profile 403', async () => {
    const root = tempDir('friction-profile-read-')
    const stateDb = join(root, 'worker-coder', 'state.db')
    mkdirSync(join(root, 'worker-coder'), { recursive: true })
    makeDb(stateDb, [{ id: 'run-a' }], [
      { sessionId: 'run-a', role: 'user', content: 'profile 问题', timestamp: 1699980000 },
    ])
    const groups = await readSelectedMessages(
      actorAlice, [{ sessionId: 'run-a', profile: 'worker-coder' }],
      { source: 'profile', profile: 'worker-coder', profilesRoot: root },
    )
    expect(groups[0]?.messages[0]?.content).toBe('profile 问题')
    expect(groups[0]?.messages[0]?.timestamp).toBe(1699980000000)

    const stranger: FrictionActor = { id: 'u2', username: 'bob', role: 'user', profiles: ['other-p'], status: 'active' }
    await expect(readSelectedMessages(
      stranger, [{ sessionId: 'run-a' }],
      { source: 'profile', profile: 'worker-coder', profilesRoot: root },
    )).rejects.toMatchObject({ status: 403, code: 'profile_forbidden' })
  })

  it('读取时缺库抛 source_unavailable（列表层才用 available:false 降级）', async () => {
    await expect(readSelectedMessages(actorAlice, [{ sessionId: 'x' }], {
      dbFile: join(tempDir('friction-read-missing-'), 'nope.db'),
    })).rejects.toMatchObject({ code: 'source_unavailable' })
  })
})

describe('名称校验与 ref 工具', () => {
  it('assertProfileName 拒绝路径逃逸与非法字符，放行常规名', () => {
    for (const bad of ['../escape', 'a/b', 'a\\b', '..', '%41', 'a\0b', '.hidden', '', '-lead']) {
      let caught: unknown
      try { assertProfileName(bad) } catch (error) { caught = error }
      expect((caught as { status?: number } | undefined)?.status).toBe(400)
      expect((caught as { code?: string } | undefined)?.code).toBe('invalid_profile_name')
    }
    expect(() => assertProfileName('worker-coder')).not.toThrow()
    expect(() => assertProfileName('Agent_01')).not.toThrow()
  })

  it('sessionIdIn 按 sessionId 精确匹配', () => {
    expect(sessionIdIn([{ sessionId: 'a' }, { sessionId: 'b' }], 'b')).toBe(true)
    expect(sessionIdIn([{ sessionId: 'a' }], 'c')).toBe(false)
  })
})

// 环境兜底断言：本轮测试没有意外写到宿主真实库路径（全程临时目录 + 显式注入）。
it('夹具清理后不留宿主路径依赖', () => {
  expect(existsSync('/tmp/unused')).toBe(false)
})
