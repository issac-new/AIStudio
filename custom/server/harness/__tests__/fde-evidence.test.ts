// FDE 证据引用 → 可用性三态（2026-12-02 FDE 批三规格 D3/D4；计划 Task 2）。
// 夹具：HERMES_HOME（看板 sqlite）、OUTCOME_STORE（合同目录）、EVAL_STORE（单文件账）、
// HERMES_EVIDENCE_DIR（证据台账）全部指向 mkdtemp，测试后恢复原环境值。
// 判定纪律：outcome/evidence/task 的坏档由各账本自身隔离后回空，按 missing 处理；
// 只有 eval 的 readStore 对损坏如实抛错，才是 unavailable（不读原始文件重判坏档）。
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createRequire } from 'node:module'
import { appendEvidence } from '../../evidence/evidence-store'
import { externalAdoptionRefs, resolveEvidenceRef } from '../fde-evidence'

const ENV_KEYS = ['HERMES_HOME', 'HERMES_KANBAN_HOME', 'OUTCOME_STORE', 'EVAL_STORE', 'HERMES_EVIDENCE_DIR'] as const
type EnvKey = (typeof ENV_KEYS)[number]

const nodeRequire = createRequire('/index.js')
type Stmt = { run: (...params: unknown[]) => unknown }
type Db = { exec: (sql: string) => void; prepare: (sql: string) => Stmt; close: () => void }
const { DatabaseSync } = nodeRequire('node:sqlite') as { DatabaseSync: new (path: string) => Db }

let root = ''
let hermesHome = ''
let outcomeStore = ''
let evalStore = ''
let savedEnv: Record<EnvKey, string | undefined>

/** default 板：<HERMES_HOME>/kanban.db（kanban-layout mainDbOf 现行布局）。 */
function seedBoard(taskIds: string[]): void {
  mkdirSync(hermesHome, { recursive: true })
  const db = new DatabaseSync(join(hermesHome, 'kanban.db'))
  db.exec('CREATE TABLE tasks (id TEXT PRIMARY KEY, status TEXT)')
  for (const id of taskIds) {
    db.prepare('INSERT INTO tasks (id, status) VALUES (?, ?)').run(id, 'running')
  }
  db.close()
}

/** getContract 只认 contract.json 的 outcomeId 与目录名一致（身份校验）。 */
function seedOutcome(outcomeId: string): void {
  mkdirSync(join(outcomeStore, outcomeId), { recursive: true })
  writeFileSync(join(outcomeStore, outcomeId, 'contract.json'), JSON.stringify({ outcomeId }), 'utf8')
}

function seedEvalRun(runId: string): void {
  mkdirSync(evalStore, { recursive: true })
  writeFileSync(join(evalStore, 'eval-store.json'), JSON.stringify({ runs: [{ id: runId }] }), 'utf8')
}

beforeEach(() => {
  savedEnv = {} as Record<EnvKey, string | undefined>
  for (const key of ENV_KEYS) savedEnv[key] = process.env[key]
  root = mkdtempSync(join(tmpdir(), 'fde-evidence-'))
  hermesHome = join(root, 'hermes')
  outcomeStore = join(root, 'outcome')
  evalStore = join(root, 'eval')
  process.env.HERMES_HOME = hermesHome
  delete process.env.HERMES_KANBAN_HOME
  process.env.OUTCOME_STORE = outcomeStore
  process.env.EVAL_STORE = evalStore
  process.env.HERMES_EVIDENCE_DIR = join(root, 'evidence')
  seedBoard(['task-ok'])
  seedOutcome('outcome-ok')
  seedEvalRun('run-ok')
  appendEvidence({
    evidenceId: 'ev-adopted',
    taskId: 'task-ok',
    kind: 'artifact',
    artifactType: 'external-adoption',
    ref: 'artifact://external-adoption',
    at: 1,
  })
  appendEvidence({
    evidenceId: 'ev-plain',
    taskId: 'task-ok',
    kind: 'artifact',
    artifactType: 'screenshot',
    ref: 'shot.png',
    at: 2,
  })
})

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key]
    else process.env[key] = savedEnv[key]
  }
  rmSync(root, { recursive: true, force: true })
})

describe('resolveEvidenceRef：四类引用命中', () => {
  it.each([
    ['task:task-ok'],
    ['outcome:outcome-ok'],
    ['eval:run-ok'],
    ['evidence:task-ok:ev-adopted'],
  ])('%s → available', (ref) => {
    expect(resolveEvidenceRef(ref)).toEqual({ status: 'available' })
  })
})

describe('resolveEvidenceRef：查无 → missing', () => {
  it.each([
    ['task:task-none'],
    ['outcome:outcome-none'],
    ['eval:run-none'],
    ['evidence:task-ok:ev-none'],
  ])('%s → missing', (ref) => {
    expect(resolveEvidenceRef(ref)).toEqual({ status: 'missing' })
  })
})

describe('resolveEvidenceRef：读取失败 → unavailable', () => {
  it('eval 账损坏（readStore 如实抛错）→ unavailable，detail 只报原因码', () => {
    writeFileSync(join(evalStore, 'eval-store.json'), '{{broken', 'utf8')
    const result = resolveEvidenceRef('eval:run-ok')
    expect(result).toEqual({ status: 'unavailable', detail: 'read_failed' })
    // detail 不得透传异常原文（服务器临时路径）。
    expect(JSON.stringify(result)).not.toContain(root)
  })
})

describe('resolveEvidenceRef：不可解析引用 → missing + unparsable', () => {
  it.each(['not-a-ref', 'https://example.com/x', 'task:'])('%s → missing（unparsable）', (ref) => {
    expect(resolveEvidenceRef(ref)).toEqual({ status: 'missing', detail: 'unparsable' })
  })
})

describe('externalAdoptionRefs：外部组织持续采用证据', () => {
  it('只收 artifactType=external-adoption 的 artifact', () => {
    expect(externalAdoptionRefs('task-ok')).toEqual(['evidence:task-ok:ev-adopted'])
  })

  it('台账缺失（任务无证据文件）返回 []', () => {
    expect(externalAdoptionRefs('task-none')).toEqual([])
  })

  it('旧证据不被默认 limit=50 漏判（读取必须传足量 limit）', () => {
    for (let i = 0; i < 60; i += 1) {
      appendEvidence({
        evidenceId: `ev-filler-${i}`,
        taskId: 'task-ok',
        kind: 'artifact',
        artifactType: 'screenshot',
        ref: `filler-${i}.png`,
        at: 10 + i,
      })
    }
    // ev-adopted 已被 60 条新证据挤出默认 50 条窗口；传 500 仍应命中。
    expect(resolveEvidenceRef('evidence:task-ok:ev-adopted')).toEqual({ status: 'available' })
    expect(externalAdoptionRefs('task-ok')).toEqual(['evidence:task-ok:ev-adopted'])
  })
})
