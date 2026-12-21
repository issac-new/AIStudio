// 纠偏提取守门（2026-12-19 吸收 L057，P227 覆盖层一小步）：取材两路、去重、弃用、落账与路由。
// 夹具全部落在临时目录（授权库、看板库、身份台账、约束库），不读本机真实的任何数据。
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer, type Server } from 'node:http'
import {
  CORRECTION_ANCHOR_PREFIX, collectCorrections, correctionAnchor, defaultCorrectionColumns,
  extractConstraintCards, extractDays, fingerprintOfAnchor, isHumanDecision, isTrivialNote, listDismissedFingerprints,
  needsInputWindowsOf, noteFingerprint, parseCorrectionAnchor, rememberDismissed, statementOf, toMs,
} from '../constraint-extract'
import { _useStoreDirForTests, listConstraintCards } from '../constraint-store'
import { constraintLinesForDispatch } from '../constraint-inject'

let dir = ''
const saved: Record<string, string | undefined> = {}
const ENV_KEYS = [
  'CONSTRAINT_STORE', 'AGENT_IDENTITY_STORE', 'HUMAN_GATE_STORE',
  'HERMES_HOME', 'HERMES_KANBAN_HOME', 'HERMES_WEB_UI_HOME', 'HERMES_COLUMNS_FILE',
] as const
const DAY = 86_400_000
/** 固定「现在」：2026-12-19 12:00 UTC。 */
const NOW = Date.UTC(2026, 11, 19, 12, 0, 0)
const SECRET = '不得外泄-任务标题与正文'
const sec = (ms: number): number => Math.floor(ms / 1000)

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'constraint-extract-'))
  for (const key of ENV_KEYS) {
    saved[key] = process.env[key]
    delete process.env[key]
  }
  process.env.HERMES_HOME = join(dir, 'home')
  process.env.HERMES_KANBAN_HOME = join(dir, 'kanban')
  process.env.HERMES_WEB_UI_HOME = join(dir, 'web')
  process.env.AGENT_IDENTITY_STORE = join(dir, 'ids')
  process.env.HUMAN_GATE_STORE = join(dir, 'gate.json')
  _useStoreDirForTests(join(dir, 'constraints'))
})

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (saved[key]) process.env[key] = saved[key]
    else delete process.env[key]
  }
  rmSync(dir, { recursive: true, force: true })
})

function writeIdentities(list: Array<{ name: string; kind: string }>): void {
  const ids = process.env.AGENT_IDENTITY_STORE as string
  mkdirSync(ids, { recursive: true })
  writeFileSync(join(ids, 'identities.json'), JSON.stringify({
    identities: list.map((x, i) => ({ id: `aid-${i + 1}`, name: x.name, kind: x.kind, owner: '测试', toolAllowlist: [] })),
    nextSeq: 1, nextDelegationSeq: 1,
  }))
}

function gateRequest(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'hgate-1', runId: 'run-1', cardId: 'card-1', title: SECRET, requestedBy: 'worker',
    createdAt: NOW - 3 * DAY, status: 'approved', scope: 'task', taskId: 'T-1', board: 'alpha',
    decidedBy: 'shi', decidedAt: NOW - DAY, note: '', deciderMode: 'human', ...over,
  }
}

function writeGate(requests: unknown[], shape: 'object' | 'array' = 'object'): void {
  writeFileSync(process.env.HUMAN_GATE_STORE as string, JSON.stringify(shape === 'array' ? requests : { requests }))
}

/** 种一块看板：事件（任务号、种类、阻塞种类或空、毫秒）与评论（任务号、作者、正文、毫秒）。 */
function writeBoard(
  slug: string,
  events: Array<[string, string, string | null, number]>,
  comments: Array<[string, string, string, number]> = [],
): void {
  const boardDir = join(process.env.HERMES_KANBAN_HOME as string, 'kanban', 'boards', slug)
  mkdirSync(boardDir, { recursive: true })
  const db = new DatabaseSync(join(boardDir, 'kanban.db'))
  db.exec('CREATE TABLE task_events (id INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT, kind TEXT, payload TEXT, created_at INTEGER)')
  db.exec('CREATE TABLE task_comments (id INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT, author TEXT, body TEXT, created_at INTEGER)')
  const insertEvent = db.prepare('INSERT INTO task_events (task_id, kind, payload, created_at) VALUES (?, ?, ?, ?)')
  for (const [taskId, kind, blockKind, ms] of events) {
    insertEvent.run(taskId, kind, blockKind ? JSON.stringify({ reason: SECRET, kind: blockKind }) : '{}', sec(ms))
  }
  const insertComment = db.prepare('INSERT INTO task_comments (task_id, author, body, created_at) VALUES (?, ?, ?, ?)')
  for (const [taskId, author, body, ms] of comments) insertComment.run(taskId, author, body, sec(ms))
  db.close()
}

describe('纯函数', () => {
  it('陈述整理：压掉多余空白；超长截断留省略号且不切开代理对', () => {
    expect(statementOf('  不要动\n\t vendor/ 下的文件  ')).toBe('不要动 vendor/ 下的文件')
    const long = '约'.repeat(600)
    const clipped = statementOf(long)
    expect(clipped).toHaveLength(500)
    expect(clipped.endsWith('…')).toBe(true)
    // 末位是emoji（代理对）：截断后不能留半个
    const emoji = '😀'.repeat(300)
    const clippedEmoji = statementOf(emoji)
    expect(clippedEmoji.length).toBeLessThanOrEqual(500)
    expect(clippedEmoji).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/)
  })

  it('无实质内容：归一后整条落在词表里才算；带条件的同意不算', () => {
    expect(isTrivialNote('同意。')).toBe(true)
    expect(isTrivialNote(' OK ')).toBe(true)
    expect(isTrivialNote('')).toBe(true)
    expect(isTrivialNote('同意，但不要动 vendor/')).toBe(false)
    expect(isTrivialNote('同意执行')).toBe(true)
  })

  it('指纹：标点与空白不同、说法相同 → 指纹相同；说法不同 → 指纹不同', () => {
    const a = noteFingerprint('不要动  vendor/ 下的文件')
    expect(noteFingerprint('不要动vendor/下的文件。')).toBe(a)
    expect(noteFingerprint('不要动 patches/ 下的文件')).not.toBe(a)
    expect(a).toMatch(/^[0-9a-f]{8}$/)
  })

  it('来源锚：往返解析；手建锚与非候选锚认不出', () => {
    const anchor = correctionAnchor('decision', '2026-12-18', 'alpha/T-1', 'ab12cd34')
    expect(anchor).toBe(`${CORRECTION_ANCHOR_PREFIX}decision/2026-12-18/alpha/T-1#ab12cd34`)
    expect(parseCorrectionAnchor(anchor)).toEqual({ signal: 'decision', day: '2026-12-18', origin: 'alpha/T-1', fingerprint: 'ab12cd34' })
    expect(fingerprintOfAnchor(anchor)).toBe('ab12cd34')
    expect(parseCorrectionAnchor('specs/x.md §3')).toBeNull()
    expect(fingerprintOfAnchor('specs/x.md §3')).toBeNull()
    // 带前缀但缺指纹：不算候选（没有去重依据）
    expect(parseCorrectionAnchor('correction://decision/2026-12-18')).toBeNull()
    // 裁决一路带裁决词
    const rejected = correctionAnchor('decision', '2026-12-18', 'alpha/T-1', 'ab12cd34', 'rejected')
    expect(rejected).toBe(`${CORRECTION_ANCHOR_PREFIX}decision/rejected/2026-12-18/alpha/T-1#ab12cd34`)
    expect(parseCorrectionAnchor(rejected)).toEqual({ signal: 'decision', decision: 'rejected', day: '2026-12-18', origin: 'alpha/T-1', fingerprint: 'ab12cd34' })
    // 评论一路即使误传裁决词也不写
    expect(correctionAnchor('needs-input', '2026-12-18', 'a/T-1@3', 'ab12cd34', 'approved')).toBe(`${CORRECTION_ANCHOR_PREFIX}needs-input/2026-12-18/a/T-1@3#ab12cd34`)
  })

  it('时间窗：缺省 90 天，上限 365，非法值回缺省，文本数字照认', () => {
    expect(extractDays(undefined)).toBe(90)
    expect(extractDays(0)).toBe(90)
    expect(extractDays(-5)).toBe(90)
    expect(extractDays('abc')).toBe(90)
    expect(extractDays(400)).toBe(365)
    expect(extractDays('30')).toBe(30)
    expect(extractDays(12.9)).toBe(12)
  })

  it('时刻换算：秒级整数、毫秒、日期文本都换成毫秒；换不出为空', () => {
    expect(toMs(1_700_000_000)).toBe(1_700_000_000_000)
    expect(toMs(1_700_000_000_000)).toBe(1_700_000_000_000)
    expect(toMs('2026-12-18T12:00:00.000Z')).toBe(Date.UTC(2026, 11, 18, 12))
    expect(toMs('')).toBeNull()
    expect(toMs(null)).toBeNull()
    expect(toMs('不是时间')).toBeNull()
  })

  it('需要人输入的窗口：乱序输入也按任务与事件号排；解除才关窗；别的阻塞不开窗', () => {
    const rows = [
      { task_id: 'T-2', kind: 'blocked', id: 9, created_at: 1_700_000_100, block_kind: 'needs_input' },
      { task_id: 'T-1', kind: 'unblocked', id: 4, created_at: 1_700_000_300, block_kind: null },
      { task_id: 'T-1', kind: 'blocked', id: 1, created_at: 1_700_000_000, block_kind: 'needs_input' },
      { task_id: 'T-1', kind: 'blocked', id: 2, created_at: 1_700_000_050, block_kind: 'dependency' },
      { task_id: 'T-1', kind: 'blocked', id: 3, created_at: 1_700_000_200, block_kind: 'needs_input' },
      { task_id: 'T-3', kind: 'blocked', id: 5, created_at: 1_700_000_400, block_kind: null },
    ]
    const windows = needsInputWindowsOf(rows)
    expect(windows).toHaveLength(2)
    expect(windows[0]).toEqual({ taskId: 'T-1', start: 1_700_000_000_000, end: 1_700_000_300_000 })
    expect(windows[1]).toEqual({ taskId: 'T-2', start: 1_700_000_100_000, end: null })
  })

  it('默认适用列＝列编排表里有自动化步骤的列；配置读不到回退三列', () => {
    expect(defaultCorrectionColumns()).toEqual(['done', 'ready', 'review', 'todo'])
    process.env.HERMES_COLUMNS_FILE = join(dir, '没有这份配置.yaml')
    const warned = console.warn
    console.warn = () => {}
    try {
      expect(defaultCorrectionColumns()).toEqual(['todo', 'ready', 'review'])
    } finally {
      console.warn = warned
      delete process.env.HERMES_COLUMNS_FILE
    }
  })
})

describe('取材①：裁决', () => {
  it('带说明的批准与驳回各出一个候选；陈述是说明原文；锚带信号、日期、定位与指纹', async () => {
    writeIdentities([{ name: 'shi', kind: 'human' }])
    writeGate([
      gateRequest({ id: 'a', note: '不要直接改 vendor/ 下的文件，走 patches/', decidedAt: NOW - 2 * DAY }),
      gateRequest({ id: 'b', status: 'rejected', note: '新增接口要先登记契约', decidedAt: NOW - DAY }),
    ])
    const r = await collectCorrections(90, NOW)
    expect(r.sources).toEqual({ gate: 'ok', kanban: 'ok', identities: 'ok' })
    expect(r.candidates.map((c) => [c.signal, c.statement, c.decision])).toEqual([
      ['decision', '不要直接改 vendor/ 下的文件，走 patches/', 'approved'],
      ['decision', '新增接口要先登记契约', 'rejected'],
    ])
    const parsed = parseCorrectionAnchor(r.candidates[1].anchor)
    expect(parsed).toMatchObject({ signal: 'decision', day: '2026-12-18', origin: 'alpha/T-1', fingerprint: noteFingerprint('新增接口要先登记契约') })
    expect(r.decisions).toEqual({ total: 2, decided: 2, inWindow: 2, withNote: 2, trivial: 0, notHuman: 0 })
    expect(JSON.stringify(r)).not.toContain(SECRET)
  })

  it('授权库是裸数组也认', async () => {
    writeIdentities([{ name: 'shi', kind: 'human' }])
    writeGate([gateRequest({ note: '提交前先跑目标用例' })], 'array')
    const r = await collectCorrections(90, NOW)
    expect(r.candidates.map((c) => c.statement)).toEqual(['提交前先跑目标用例'])
  })

  it('没有说明的、只说「同意」的都不出候选，各自计数', async () => {
    writeIdentities([{ name: 'shi', kind: 'human' }])
    writeGate([
      gateRequest({ id: 'a', note: '' }),
      gateRequest({ id: 'b', note: '同意。' }),
      gateRequest({ id: 'c', note: ' ok ' }),
      gateRequest({ id: 'd', note: '驳回' }),
      gateRequest({ id: 'e', status: 'pending', note: '待批的说明不算' }),
    ])
    const r = await collectCorrections(90, NOW)
    expect(r.candidates).toEqual([])
    expect(r.decisions).toEqual({ total: 5, decided: 4, inWindow: 4, withNote: 3, trivial: 3, notHuman: 0 })
  })

  it('代批不算人做的：不出候选，计入不是人做的', async () => {
    writeIdentities([{ name: 'worker', kind: 'agent' }])
    writeGate([gateRequest({ requestedBy: 'worker', decidedBy: 'worker', deciderMode: 'delegated', note: '自己批自己：提交前跑用例' })])
    const r = await collectCorrections(90, NOW)
    expect(r.candidates).toEqual([])
    expect(r.decisions.notHuman).toBe(1)
    expect(r.deciders).toEqual([{ name: 'worker', kind: 'agent', decided: 1 }])
  })

  it('记了裁决模式的只认人工一档：委托、自动放行都算不是人做的，不出候选', async () => {
    writeIdentities([{ name: 'shi', kind: 'human' }])
    writeGate([
      gateRequest({ id: 'a', decidedBy: 'shi', deciderMode: 'delegated', note: '提交前跑用例' }),
      gateRequest({ id: 'b', decidedBy: 'shi', deciderMode: 'auto', note: '合并前跑类型检查' }),
    ])
    const r = await collectCorrections(90, NOW)
    expect(r.candidates).toEqual([])
    expect(r.decisions).toMatchObject({ inWindow: 2, notHuman: 2, withNote: 0 })
    expect(r.deciders).toEqual([{ name: 'shi', kind: 'human', decided: 2 }])
  })

  it('没记裁决模式的旧记录：裁决人与申请人同名的（自批）不算人做的；不同名的按人算', async () => {
    writeGate([
      gateRequest({ id: 'a', requestedBy: 'owner-run-7', decidedBy: 'owner-run-7', deciderMode: undefined, note: '自批：提交前跑用例' }),
      gateRequest({ id: 'b', requestedBy: 'owner-run-7', decidedBy: 'owner-run-8', deciderMode: undefined, note: '换一个名字批的：合并前跑类型检查' }),
    ])
    const r = await collectCorrections(90, NOW)
    expect(r.candidates.map((c) => c.statement)).toEqual(['换一个名字批的：合并前跑类型检查'])
    expect(r.decisions).toMatchObject({ inWindow: 2, notHuman: 1, withNote: 1 })
    // 裁决人明细照常列出两个人各一条
    expect(r.deciders).toEqual([
      { name: 'owner-run-7', kind: 'unregistered', decided: 1 },
      { name: 'owner-run-8', kind: 'unregistered', decided: 1 },
    ])
  })

  it('裁决人：登记为代理的不算人，登记为人的算人，未登记的按人算并在明细里标出', async () => {
    writeIdentities([{ name: 'shi', kind: 'human' }, { name: 'bot-a', kind: 'bot' }, { name: 'svc', kind: 'service' }])
    const note = '同一个说法'
    writeGate([
      gateRequest({ id: 'a', decidedBy: 'bot-a', note }),
      gateRequest({ id: 'b', decidedBy: 'svc', note }),
      gateRequest({ id: 'c', decidedBy: 'owner-auto', note }),
      gateRequest({ id: 'd', decidedBy: 'shi', note }),
      gateRequest({ id: 'e', decidedBy: '', note }),
    ])
    const r = await collectCorrections(90, NOW)
    // 四个「人」说的是同一句话 → 一个候选；两个登记为代理/服务的被排除
    expect(r.candidates.map((c) => c.statement)).toEqual(['同一个说法'])
    expect(r.decisions.notHuman).toBe(2)
    expect(r.deciders).toEqual([
      { name: 'bot-a', kind: 'agent', decided: 1 },
      { name: 'owner-auto', kind: 'unregistered', decided: 1 },
      { name: 'shi', kind: 'human', decided: 1 },
      { name: 'svc', kind: 'agent', decided: 1 },
      { name: '（未记录裁决人）', kind: 'unregistered', decided: 1 },
    ])
  })

  it('算不算人做的：登记为代理不算；记了模式只认人工；没记模式只排除自批；没记申请人按人算', () => {
    expect(isHumanDecision({ deciderMode: 'human', requestedBy: 'a', decidedBy: 'b' }, 'agent')).toBe(false)
    expect(isHumanDecision({ deciderMode: 'human', requestedBy: 'a', decidedBy: 'b' }, 'unregistered')).toBe(true)
    expect(isHumanDecision({ deciderMode: ' human ', requestedBy: 'a', decidedBy: 'b' }, 'unregistered')).toBe(true)
    expect(isHumanDecision({ deciderMode: 'delegated', requestedBy: 'a', decidedBy: 'a' }, 'unregistered')).toBe(false)
    expect(isHumanDecision({ deciderMode: 'auto', requestedBy: '', decidedBy: 'b' }, 'unregistered')).toBe(false)
    expect(isHumanDecision({ deciderMode: '', requestedBy: 'a', decidedBy: ' a ' }, 'unregistered')).toBe(false)
    expect(isHumanDecision({ requestedBy: 'a', decidedBy: 'b' }, 'unregistered')).toBe(true)
    expect(isHumanDecision({ decidedBy: 'b' }, 'unregistered')).toBe(true)
  })

  it('时间窗：90 天前的裁决不进；放到 365 天就进', async () => {
    writeIdentities([{ name: 'shi', kind: 'human' }])
    writeGate([gateRequest({ decidedAt: NOW - 120 * DAY, createdAt: NOW - 121 * DAY, note: '很久以前定的规矩' })])
    expect((await collectCorrections(90, NOW)).candidates).toEqual([])
    expect((await collectCorrections(365, NOW)).candidates.map((c) => c.statement)).toEqual(['很久以前定的规矩'])
    expect((await collectCorrections(90, NOW)).days).toBe(90)
  })

  it('同一句话出现多次只出一个候选，取最近一次的日期与定位', async () => {
    writeIdentities([{ name: 'shi', kind: 'human' }])
    writeGate([
      gateRequest({ id: 'old', taskId: 'T-old', note: '别动锁文件', decidedAt: NOW - 10 * DAY }),
      gateRequest({ id: 'new', taskId: 'T-new', board: 'beta', note: '别动 锁文件。', decidedAt: NOW - DAY }),
    ])
    const r = await collectCorrections(90, NOW)
    expect(r.candidates).toHaveLength(1)
    expect(parseCorrectionAnchor(r.candidates[0].anchor)).toMatchObject({ day: '2026-12-18', origin: 'beta/T-new' })
  })

  it('授权库缺席算「还没有裁决」；读坏记问题，不出候选', async () => {
    writeIdentities([{ name: 'shi', kind: 'human' }])
    const missing = await collectCorrections(90, NOW)
    expect(missing.sources.gate).toBe('missing')
    expect(missing.decisions.decided).toBe(0)
    writeFileSync(process.env.HUMAN_GATE_STORE as string, '{坏了')
    const broken = await collectCorrections(90, NOW)
    expect(broken.sources.gate).toBe('failed')
    expect(broken.problems.gate).toContain('授权库读不到')
    expect(broken.candidates).toEqual([])
  })

  it('身份台账读不到：裁决人全部按未登记、评论一路不取材，两处都写进问题说明', async () => {
    mkdirSync(process.env.AGENT_IDENTITY_STORE as string, { recursive: true })
    writeFileSync(join(process.env.AGENT_IDENTITY_STORE as string, 'identities.json'), '{坏了')
    writeGate([gateRequest({ decidedBy: 'owner-auto', note: '读不到台账时未登记的按人算' })])
    writeBoard('alpha', [['T-1', 'blocked', 'needs_input', NOW - DAY]], [['T-1', 'shi', '窗口内的人话', NOW - DAY + 60_000]])
    const r = await collectCorrections(90, NOW)
    expect(r.sources.identities).toBe('failed')
    expect(r.problems.identities).toContain('身份台账读不到')
    expect(r.candidates.map((c) => c.statement)).toEqual(['读不到台账时未登记的按人算'])
    expect(r.deciders).toEqual([{ name: 'owner-auto', kind: 'unregistered', decided: 1 }])
    expect(r.needsInput.humanComments).toBe(0)
  })
})

describe('取材②：需要人输入的窗口内评论', () => {
  const open = NOW - 3 * DAY
  const close = NOW - 3 * DAY + 3_600_000

  function seed(): void {
    writeIdentities([{ name: 'shi', kind: 'human' }])
    writeBoard('alpha',
      [
        ['T-1', 'blocked', 'needs_input', open],
        ['T-1', 'unblocked', null, close],
      ],
      [
        ['T-1', 'orchestrator', '代理写的工作记录', open + 60_000],
        ['T-1', 'worker', 'UNBLOCK: 代理转述的答复', open + 120_000],
        ['T-1', 'shi', 'UNBLOCK: 用方案二，不动旧表', open + 180_000],
        ['T-1', 'shi', '阻塞之前就写的评论', open - 60_000],
        ['T-1', 'shi', '解除之后才写的评论', close + 60_000],
      ])
  }

  it('窗口内、登记为人的评论落候选，去掉 UNBLOCK 标签；代理写的与窗口外的不落', async () => {
    seed()
    const r = await collectCorrections(90, NOW)
    expect(r.candidates.map((c) => [c.signal, c.statement])).toEqual([['needs-input', '用方案二，不动旧表']])
    expect(parseCorrectionAnchor(r.candidates[0].anchor)).toMatchObject({ signal: 'needs-input', origin: 'alpha/T-1@3' })
    expect(r.needsInput).toEqual({ boards: 1, windows: 1, resolved: 1, comments: 3, humanComments: 1 })
    expect(JSON.stringify(r)).not.toContain(SECRET)
  })

  it('还没解除的窗口照样取材；整段都在时间窗之前的老窗口不看', async () => {
    writeIdentities([{ name: 'shi', kind: 'human' }])
    writeBoard('alpha',
      [
        ['T-1', 'blocked', 'needs_input', NOW - 2 * DAY],
        ['T-2', 'blocked', 'needs_input', NOW - 200 * DAY],
        ['T-2', 'unblocked', null, NOW - 199 * DAY],
      ],
      [
        ['T-1', 'shi', '没解除也要答复', NOW - DAY],
        ['T-2', 'shi', '老窗口里的答复', NOW - 199.5 * DAY],
      ])
    const r = await collectCorrections(90, NOW)
    expect(r.candidates.map((c) => c.statement)).toEqual(['没解除也要答复'])
    expect(r.needsInput.windows).toBe(1)
    expect(r.needsInput.resolved).toBe(0)
  })

  it('别的阻塞种类不开窗；下划线开头的归档目录不读', async () => {
    writeIdentities([{ name: 'shi', kind: 'human' }])
    writeBoard('alpha', [['T-1', 'blocked', 'dependency', NOW - DAY]], [['T-1', 'shi', '不是需要人输入', NOW - DAY + 1000]])
    writeBoard('_archive', [['T-9', 'blocked', 'needs_input', NOW - DAY]], [['T-9', 'shi', '归档目录里的话', NOW - DAY + 1000]])
    const r = await collectCorrections(90, NOW)
    expect(r.candidates).toEqual([])
    expect(r.needsInput).toEqual({ boards: 1, windows: 0, resolved: 0, comments: 0, humanComments: 0 })
  })

  it('某个看板库读不了：记问题、降级可见，其余照读', async () => {
    writeIdentities([{ name: 'shi', kind: 'human' }])
    writeBoard('alpha', [['T-1', 'blocked', 'needs_input', NOW - DAY]], [['T-1', 'shi', '好板的答复', NOW - DAY + 1000]])
    const bad = join(process.env.HERMES_KANBAN_HOME as string, 'kanban', 'boards', 'broken')
    mkdirSync(bad, { recursive: true })
    writeFileSync(join(bad, 'kanban.db'), '不是数据库')
    const r = await collectCorrections(90, NOW)
    expect(r.sources.kanban).toBe('degraded')
    expect(r.problems.kanban).toContain('broken')
    expect(r.candidates.map((c) => c.statement)).toEqual(['好板的答复'])
  })

  it('裁决与评论说的是同一句话：只出一个候选', async () => {
    writeIdentities([{ name: 'shi', kind: 'human' }])
    writeGate([gateRequest({ note: '同一个说法', decidedAt: NOW - 5 * DAY })])
    writeBoard('alpha', [['T-1', 'blocked', 'needs_input', NOW - 2 * DAY]], [['T-1', 'shi', '同一个说法。', NOW - 2 * DAY + 1000]])
    const r = await collectCorrections(90, NOW)
    expect(r.candidates).toHaveLength(1)
    expect(r.candidates[0].signal).toBe('needs-input')
  })
})

describe('落账', () => {
  function seedTwo(): void {
    writeIdentities([{ name: 'shi', kind: 'human' }])
    writeGate([
      gateRequest({ id: 'a', note: '不要直接改 vendor/ 下的文件' }),
      gateRequest({ id: 'b', note: '新增接口要先登记契约' }),
    ])
  }

  it('候选落成停用卡，适用列是列编排表里有自动化步骤的列；停用候选不进派单简报，启用后才进', async () => {
    seedTwo()
    const r = await extractConstraintCards(90, NOW)
    expect(r.created.map((c) => [c.statement, c.enabled, c.scope.columns])).toEqual([
      ['不要直接改 vendor/ 下的文件', false, ['done', 'ready', 'review', 'todo']],
      ['新增接口要先登记契约', false, ['done', 'ready', 'review', 'todo']],
    ])
    expect(r.skippedExisting).toBe(0)
    expect(r.skippedDismissed).toBe(0)
    expect('candidates' in r).toBe(false)
    expect(constraintLinesForDispatch({ column: 'ready' })).toEqual([])
    const { updateConstraintCard } = await import('../constraint-store')
    const first = listConstraintCards()[0]!
    updateConstraintCard(first.id, { statement: first.statement, sourceAnchor: first.sourceAnchor, scope: first.scope, enabled: true })
    const lines = constraintLinesForDispatch({ column: 'ready' })
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain('不要直接改 vendor/ 下的文件')
    expect(lines[0]).toContain(`correction://decision/`)
  })

  it('重复提取不重复落卡；人改写过陈述的也算已有（指纹在锚上）', async () => {
    seedTwo()
    expect((await extractConstraintCards(90, NOW)).created).toHaveLength(2)
    const again = await extractConstraintCards(90, NOW)
    expect(again.created).toEqual([])
    expect(again.skippedExisting).toBe(2)
    expect(listConstraintCards()).toHaveLength(2)
    // 人把陈述改写成祈使句
    const { updateConstraintCard } = await import('../constraint-store')
    updateConstraintCard(listConstraintCards()[0]!.id, {
      statement: '改上游行为一律走 patches/，不直接改 vendor/',
      sourceAnchor: listConstraintCards()[0]!.sourceAnchor,
      scope: { columns: ['ready'] }, enabled: true,
    })
    const third = await extractConstraintCards(90, NOW)
    expect(third.created).toEqual([])
    expect(third.skippedExisting).toBe(2)
    expect(listConstraintCards()).toHaveLength(2)
  })

  it('删过的候选不再提；手建卡删了不记弃用', async () => {
    seedTwo()
    const first = await extractConstraintCards(90, NOW)
    const { createConstraintCard, deleteConstraintCard } = await import('../constraint-store')
    const [cardA, cardB] = first.created as [typeof first.created[0], typeof first.created[0]]
    const print = fingerprintOfAnchor(cardA.sourceAnchor) as string
    rememberDismissed(print)
    rememberDismissed(print)
    deleteConstraintCard(cardA.id)
    // 第二张没记弃用就删了（比如直接改文件）：下次提取会再提出来
    deleteConstraintCard(cardB.id)
    const handMade = createConstraintCard({ statement: '手写的约束', sourceAnchor: 'specs/x.md', scope: { columns: ['ready'] } })
    deleteConstraintCard(handMade.id)
    expect(listDismissedFingerprints()).toEqual([print])
    const again = await extractConstraintCards(90, NOW)
    expect(again.created.map((c) => c.statement)).toEqual([cardB.statement])
    expect(again.skippedDismissed).toBe(1)
  })

  it('弃用记录读坏：照常建卡，并写明本次没按弃用记录去重', async () => {
    seedTwo()
    mkdirSync(process.env.CONSTRAINT_STORE as string, { recursive: true })
    writeFileSync(join(process.env.CONSTRAINT_STORE as string, 'dismissed.json'), '{坏了')
    const r = await extractConstraintCards(90, NOW)
    expect(r.created).toHaveLength(2)
    expect(r.problems.dismissed).toContain('弃用记录读不到')
  })

  it('约束库读坏时提取直接失败，不把坏文件当空账', async () => {
    seedTwo()
    mkdirSync(process.env.CONSTRAINT_STORE as string, { recursive: true })
    writeFileSync(join(process.env.CONSTRAINT_STORE as string, 'constraints.json'), '{坏了')
    await expect(extractConstraintCards(90, NOW)).rejects.toThrow()
    expect(readFileSync(join(process.env.CONSTRAINT_STORE as string, 'constraints.json'), 'utf8')).toBe('{坏了')
  })
})

describe('路由（真 Koa）', () => {
  let server: Server | null = null

  async function startApp(user?: { role: string }): Promise<number> {
    const Koa = (await import('koa')).default
    const { default: bodyParser } = await import('@koa/bodyparser')
    const { constraintsRoutes } = await import('../constraint-controller')
    const app = new Koa()
    app.use(bodyParser())
    app.use((ctx, next) => {
      if (user) ctx.state.user = user
      return next()
    })
    app.use(constraintsRoutes.routes())
    server = createServer(app.callback())
    await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r))
    return (server.address() as { port: number }).port
  }

  afterEach(async () => {
    if (server) {
      await new Promise<void>((r) => server!.close(() => r()))
      server = null
    }
  })

  const call = async (port: number, method: string, path: string, body?: unknown) => {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const text = await res.text()
    return { status: res.status, body: JSON.parse(text), text }
  }

  function seed(): void {
    writeIdentities([{ name: 'shi', kind: 'human' }])
    writeGate([gateRequest({ note: '不要直接改 vendor/ 下的文件' })])
  }

  it('超管调提取：落一张停用候选并带回摘要', async () => {
    seed()
    const port = await startApp({ role: 'super_admin' })
    const r = await call(port, 'POST', '/api/constraints/extract', { days: 30 })
    expect(r.status).toBe(200)
    expect(r.body.ok).toBe(true)
    expect(r.body.result.days).toBe(30)
    expect(r.body.result.created.map((c: { enabled: boolean; statement: string }) => [c.statement, c.enabled])).toEqual([
      ['不要直接改 vendor/ 下的文件', false],
    ])
    expect(r.text).not.toContain(SECRET)
    const list = await call(port, 'GET', '/api/constraints')
    expect(list.body.cards).toHaveLength(1)
    // 来源锚在服务端拆好下发，面板不用再解析一遍格式
    expect(list.body.cards[0].correction).toEqual({ signal: 'decision', decision: 'approved', day: '2026-12-18', origin: 'alpha/T-1' })
  })

  it('普通登录用户调提取：403，不落卡', async () => {
    seed()
    const port = await startApp({ role: 'admin' })
    const r = await call(port, 'POST', '/api/constraints/extract')
    expect(r.status).toBe(403)
    expect(r.body.ok).toBe(false)
    expect(r.body.code).toBe('forbidden')
    expect(listConstraintCards()).toEqual([])
  })

  it('未启用鉴权的部署（没有登录态）：放行', async () => {
    seed()
    const port = await startApp()
    const r = await call(port, 'POST', '/api/constraints/extract')
    expect(r.status).toBe(200)
    expect(r.body.result.created).toHaveLength(1)
  })

  it('约束库读坏：500 加原因码，不带异常原值', async () => {
    seed()
    mkdirSync(process.env.CONSTRAINT_STORE as string, { recursive: true })
    writeFileSync(join(process.env.CONSTRAINT_STORE as string, 'constraints.json'), '{坏了')
    const port = await startApp({ role: 'super_admin' })
    const warned: string[] = []
    const warn = console.warn
    console.warn = (m: string) => { warned.push(m) }
    try {
      const r = await call(port, 'POST', '/api/constraints/extract')
      expect(r.status).toBe(500)
      expect(r.body.code).toBe('constraint_extract_failed')
      expect(r.text).not.toContain(dir)
    } finally {
      console.warn = warn
    }
    expect(warned.some((m) => m.includes('纠偏提取失败'))).toBe(true)
  })

  it('删候选时记弃用；删手建卡不记', async () => {
    seed()
    const { createConstraintCard } = await import('../constraint-store')
    const handMade = createConstraintCard({ statement: '手写的约束', sourceAnchor: 'specs/x.md', scope: { columns: ['ready'] } })
    const port = await startApp({ role: 'super_admin' })
    await call(port, 'POST', '/api/constraints/extract')
    const candidate = listConstraintCards().find((c) => c.id !== handMade.id)!
    const del = await call(port, 'DELETE', `/api/constraints/${candidate.id}`)
    expect(del.status).toBe(200)
    expect(del.body).toEqual({ ok: true })
    expect(listDismissedFingerprints()).toEqual([fingerprintOfAnchor(candidate.sourceAnchor)])
    const delHand = await call(port, 'DELETE', `/api/constraints/${handMade.id}`)
    expect(delHand.body).toEqual({ ok: true })
    expect(listDismissedFingerprints()).toEqual([fingerprintOfAnchor(candidate.sourceAnchor)])
    // 删过之后提取不再提
    const again = await call(port, 'POST', '/api/constraints/extract')
    expect(again.body.result.created).toEqual([])
    expect(again.body.result.skippedDismissed).toBe(1)
  })

  it('删不存在的卡：404', async () => {
    const port = await startApp({ role: 'super_admin' })
    const r = await call(port, 'DELETE', '/api/constraints/ctr-404')
    expect(r.status).toBe(404)
  })
})
