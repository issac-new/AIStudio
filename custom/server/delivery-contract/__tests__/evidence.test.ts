import { afterEach, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { collectEvidenceRecords, evaluateDeliveryEvidence } from '../evidence'

const NOW = Date.parse('2026-12-02T12:00:00.000Z')
const FRESH = '2026-12-02T11:00:00.000Z'
const STALE = '2026-11-01T11:00:00.000Z'

const dirs: string[] = []

function evidenceDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'evidence-'))
  dirs.push(dir)
  return dir
}

function writeRecord(dir: string, name: string, record: unknown): void {
  writeFileSync(join(dir, name), typeof record === 'string' ? record : JSON.stringify(record), 'utf-8')
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('collectEvidenceRecords：只认词表内、跑过、新鲜的记录', () => {
  it('新鲜的两类记录都收；同 kind 取最新', () => {
    const dir = evidenceDir()
    writeRecord(dir, 'a.json', { kind: 'browser-walkthrough', launchOk: true, checkedAt: FRESH })
    writeRecord(dir, 'b.json', { kind: 'browser-walkthrough', launchOk: true, checkedAt: '2026-12-02T11:30:00.000Z' })
    writeRecord(dir, 'c.json', { kind: 'service-smoke', launchOk: true, checkedAt: FRESH })
    const out = collectEvidenceRecords(dir, { now: NOW })
    expect(out.records.map((r) => r.kind)).toEqual(['browser-walkthrough', 'service-smoke'])
    expect(out.records.find((r) => r.kind === 'browser-walkthrough')!.file).toContain('b.json')
    expect(out.problems).toEqual([])
  })

  it('launchOk=false、过期、未知 kind、坏 JSON 都进 problems 且不入档', () => {
    const dir = evidenceDir()
    writeRecord(dir, 'fail.json', { kind: 'browser-walkthrough', launchOk: false, checkedAt: FRESH })
    writeRecord(dir, 'stale.json', { kind: 'service-smoke', launchOk: true, checkedAt: STALE })
    writeRecord(dir, 'unknown.json', { kind: 'runtime-proof', launchOk: true, checkedAt: FRESH })
    writeRecord(dir, 'broken.json', '{not json')
    const out = collectEvidenceRecords(dir, { now: NOW })
    expect(out.records).toEqual([])
    expect(out.problems).toHaveLength(4)
    expect(out.problems.join('\n')).toContain('launchOk')
    expect(out.problems.join('\n')).toContain('过期')
    expect(out.problems.join('\n')).toContain('kind')
    expect(out.problems.join('\n')).toContain('不可解析')
  })

  it('目录缺席如实报问题', () => {
    const out = collectEvidenceRecords('/nonexistent-evidence-xyz', { now: NOW })
    expect(out.records).toEqual([])
    expect(out.problems[0]).toContain('不存在')
  })
})

describe('evaluateDeliveryEvidence：形态→必需证据', () => {
  it('web 形态缺 browser-walkthrough 判失败', () => {
    const dir = evidenceDir()
    const verdict = evaluateDeliveryEvidence({
      changedFiles: ['apps/web/index.html', 'apps/web/vite.config.ts'],
      evidenceDir: dir,
      now: NOW,
    })
    expect(verdict.types).toContain('web-frontend')
    expect(verdict.requiredKinds).toEqual(['browser-walkthrough'])
    expect(verdict.missingKinds).toEqual(['browser-walkthrough'])
    expect(verdict.ok).toBe(false)
  })

  it('web 形态在档新鲜 browser-walkthrough 判通过', () => {
    const dir = evidenceDir()
    writeRecord(dir, 'walk.json', { kind: 'browser-walkthrough', launchOk: true, checkedAt: FRESH })
    const verdict = evaluateDeliveryEvidence({
      changedFiles: ['index.html'],
      evidenceDir: dir,
      now: NOW,
    })
    expect(verdict.ok).toBe(true)
    expect(verdict.presentKinds).toEqual(['browser-walkthrough'])
  })

  it('多形态要求全部证据；只给一种仍缺另一种', () => {
    const dir = evidenceDir()
    writeRecord(dir, 'walk.json', { kind: 'browser-walkthrough', launchOk: true, checkedAt: FRESH })
    const verdict = evaluateDeliveryEvidence({
      changedFiles: ['index.html', 'pages/cashier/index.wxml'],
      evidenceDir: dir,
      now: NOW,
    })
    expect(verdict.types.sort()).toEqual(['mini-program', 'web-frontend'])
    expect(verdict.requiredKinds).toEqual(['browser-walkthrough', 'devtools-proof'])
    expect(verdict.missingKinds).toEqual(['devtools-proof'])
    expect(verdict.ok).toBe(false)
  })

  it('未命中交付形态不要求证据', () => {
    const dir = evidenceDir()
    const verdict = evaluateDeliveryEvidence({ changedFiles: ['docs/readme.md'], evidenceDir: dir, now: NOW })
    expect(verdict.types).toEqual([])
    expect(verdict.requiredKinds).toEqual([])
    expect(verdict.ok).toBe(true)
  })

  it('过期记录不满足要求', () => {
    const dir = evidenceDir()
    writeRecord(dir, 'walk.json', { kind: 'browser-walkthrough', launchOk: true, checkedAt: STALE })
    const verdict = evaluateDeliveryEvidence({ changedFiles: ['index.html'], evidenceDir: dir, now: NOW })
    expect(verdict.ok).toBe(false)
    expect(verdict.missingKinds).toEqual(['browser-walkthrough'])
    expect(verdict.problems.join('\n')).toContain('过期')
  })
})

describe('同 kind 多条记录：先取最新再判成败（规格 2026-12-09-critical-retro-batch1-stop-loss 变更 7）', () => {
  // 旧行为：launchOk/时间/过期的判定发生在取最新之前，失败与坏记录直接进 problems 后被丢弃，
  // 更早的成功记录成了「最新」——「旧成功＋新失败」判 ok:true。
  const webVerdict = (dir: string) =>
    evaluateDeliveryEvidence({ changedFiles: ['index.html'], evidenceDir: dir, now: NOW })

  it('旧成功＋新失败 → 判失败，问题指向最新一条', () => {
    const dir = evidenceDir()
    writeRecord(dir, 'old.json', { kind: 'browser-walkthrough', launchOk: true, checkedAt: FRESH })
    writeRecord(dir, 'new.json', { kind: 'browser-walkthrough', launchOk: false, checkedAt: '2026-12-02T11:30:00.000Z' })
    const out = collectEvidenceRecords(dir, { now: NOW })
    expect(out.records).toEqual([])
    expect(out.problems).toHaveLength(1)
    expect(out.problems[0]).toContain('new.json')
    const verdict = webVerdict(dir)
    expect(verdict.ok).toBe(false)
    expect(verdict.missingKinds).toEqual(['browser-walkthrough'])
  })

  it('旧失败＋新成功 → 判通过，旧失败不再出现在问题里', () => {
    const dir = evidenceDir()
    writeRecord(dir, 'old.json', { kind: 'browser-walkthrough', launchOk: false, checkedAt: '2026-12-02T10:30:00.000Z' })
    writeRecord(dir, 'new.json', { kind: 'browser-walkthrough', launchOk: true, checkedAt: FRESH })
    const out = collectEvidenceRecords(dir, { now: NOW })
    expect(out.records.map((r) => r.file)).toEqual([join(dir, 'new.json')])
    expect(out.problems).toEqual([])
    expect(webVerdict(dir).ok).toBe(true)
  })

  it('旧成功＋新记录缺可解析时间 → 判失败（按文件修改时间排序，坏记录不能被旧成功盖住）', () => {
    const dir = evidenceDir()
    writeRecord(dir, 'old.json', { kind: 'browser-walkthrough', launchOk: true, checkedAt: FRESH })
    writeRecord(dir, 'new.json', { kind: 'browser-walkthrough', launchOk: true, checkedAt: '昨天' })
    const past = new Date('2026-12-02T11:00:00.000Z')
    utimesSync(join(dir, 'old.json'), past, past)
    const out = collectEvidenceRecords(dir, { now: NOW })
    expect(out.records).toEqual([])
    expect(out.problems.join('\n')).toContain('new.json')
    expect(out.problems.join('\n')).toContain('checkedAt')
    expect(webVerdict(dir).ok).toBe(false)
  })

  it('坏时间的老记录不挡新成功（它确实更旧时不参与判定）', () => {
    const dir = evidenceDir()
    writeRecord(dir, 'old.json', { kind: 'browser-walkthrough', launchOk: true, checkedAt: 'bad' })
    writeRecord(dir, 'new.json', { kind: 'browser-walkthrough', launchOk: true, checkedAt: FRESH })
    const past = new Date('2026-12-01T11:00:00.000Z')
    utimesSync(join(dir, 'old.json'), past, past)
    const out = collectEvidenceRecords(dir, { now: NOW })
    expect(out.records.map((r) => r.file)).toEqual([join(dir, 'new.json')])
    expect(out.problems).toEqual([])
    expect(webVerdict(dir).ok).toBe(true)
  })
})
