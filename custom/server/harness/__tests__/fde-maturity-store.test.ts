// FDE 自评记录追加式适配（2026-12-02 FDE 批三规格 D5；计划 Task 2）。
// 与六 kind 人署名判断共用 judgments.jsonl，不新建物理账本；测试经
// _useJudgmentStoreForTests 隔离到临时目录，结束复位 null（不写真实 HOME）。
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { _useJudgmentStoreForTests, judgmentFilePath } from '../../agentidentity/judgments'
import { appendJsonl } from '../../lib/fs-store'
import { appendFdeAssessment, getFdeAssessment, listFdeAssessments, type FdeAssessmentRecord } from '../fde-maturity-store'

let dir = ''

function recordOf(over: Partial<FdeAssessmentRecord> = {}): FdeAssessmentRecord {
  return {
    assessmentId: 'fde-a-1',
    kind: 'fde_self_assessment',
    sourceRevision: 'announcement-2026-12-01',
    itemEvidence: [
      { itemKey: 'scenario_value', refs: ['task:t1'], availability: 'available' },
    ],
    claimedLevel: null,
    rationale: '内部自评依据：场景识别与价值定义已在真实项目中形成可核验交付记录，任务与结果材料可追溯。',
    signedBy: 'p-1',
    signedAt: 1_770_000_000_000,
    source: 'human-entry',
    ...over,
  }
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'fde-maturity-store-'))
  _useJudgmentStoreForTests(dir)
})

afterEach(() => {
  _useJudgmentStoreForTests(null)
  rmSync(dir, { recursive: true, force: true })
})

describe('appendFdeAssessment / listFdeAssessments', () => {
  it('追加后可读回，字段完整，且返回新记录', () => {
    const record = recordOf()
    expect(appendFdeAssessment(record)).toEqual({ ok: true, replayed: false, problems: [], record })
    expect(listFdeAssessments()).toEqual([record])
  })

  it('同 assessmentId 追加两次只有一行且第二次 replayed（不覆盖首条，返回既有记录）', () => {
    appendFdeAssessment(recordOf())
    const second = appendFdeAssessment(recordOf({ rationale: '第二次提交的不同理由不得覆盖首条记录。' }))
    expect(second).toMatchObject({ ok: true, replayed: true, problems: [] })
    const rows = listFdeAssessments()
    expect(rows).toHaveLength(1)
    expect(rows[0].rationale).toContain('任务与结果材料可追溯')
    expect(second.record).toEqual(rows[0])
  })

  it('混杂旧六 kind 行与 contribution_review 行时只回 FDE 行（保持文件序）', () => {
    appendJsonl(judgmentFilePath(), {
      id: 'j-1',
      unitId: 'u-1',
      kind: 'acceptance',
      subjectRef: 'task:t1',
      rationale: '旧形态判断',
      evidenceRefs: [],
      signedBy: 'p-1',
      signedAt: 1,
      source: 'human-entry',
    })
    appendJsonl(judgmentFilePath(), {
      id: 'c-1',
      kind: 'contribution_review',
      outcomeId: 'o-1',
      subject: { subjectKind: 'person', subjectId: 'p-1' },
      assessment: 'effective',
      rationale: '贡献评价',
      evidenceRefs: ['task:t1'],
      signedBy: 'p-1',
      signedAt: 2,
      source: 'human-entry',
    })
    appendFdeAssessment(recordOf({ assessmentId: 'fde-a-1' }))
    appendFdeAssessment(recordOf({ assessmentId: 'fde-a-2', signedAt: 2 }))
    expect(listFdeAssessments().map((r) => r.assessmentId)).toEqual(['fde-a-1', 'fde-a-2'])
  })

  it('坏行跳过（手工写入非法 JSON），合法行不受影响', () => {
    appendFdeAssessment(recordOf({ assessmentId: 'fde-a-1' }))
    appendFileSync(judgmentFilePath(), '{"assessmentId":"broken"\n')
    appendFdeAssessment(recordOf({ assessmentId: 'fde-a-2' }))
    expect(listFdeAssessments().map((r) => r.assessmentId)).toEqual(['fde-a-1', 'fde-a-2'])
  })

  it('空账返回 []', () => {
    expect(listFdeAssessments()).toEqual([])
  })

  it('limit 为有限数时取最新 N 条并保持文件序', () => {
    for (const id of ['fde-a-1', 'fde-a-2', 'fde-a-3']) {
      appendFdeAssessment(recordOf({ assessmentId: id }))
    }
    expect(listFdeAssessments(2).map((r) => r.assessmentId)).toEqual(['fde-a-2', 'fde-a-3'])
  })

  it('判别要求 schema 完整：kind-only 行与 kind+id-only 行不返回', () => {
    appendJsonl(judgmentFilePath(), { kind: 'fde_self_assessment' })
    appendJsonl(judgmentFilePath(), { kind: 'fde_self_assessment', assessmentId: 'fde-a-1' })
    expect(listFdeAssessments()).toEqual([])
  })

  it('kind+id-only 行不阻断合法追加（同 assessmentId 仍照常落盘）', () => {
    appendJsonl(judgmentFilePath(), { kind: 'fde_self_assessment', assessmentId: 'fde-a-1' })
    expect(appendFdeAssessment(recordOf({ assessmentId: 'fde-a-1' }))).toMatchObject({
      ok: true,
      replayed: false,
      problems: [],
    })
    expect(listFdeAssessments().map((r) => r.assessmentId)).toEqual(['fde-a-1'])
  })

  it('assessmentId 写入与比较前 trim：" id " 与 "id" 是同一幂等键', () => {
    const first = appendFdeAssessment(recordOf({ assessmentId: ' fde-a-1 ' }))
    expect(first).toMatchObject({ ok: true, replayed: false, problems: [] })
    expect(first.record?.assessmentId).toBe('fde-a-1')
    expect(appendFdeAssessment(recordOf({ assessmentId: 'fde-a-1' }))).toMatchObject({
      ok: true,
      replayed: true,
      problems: [],
    })
    const rows = listFdeAssessments()
    expect(rows).toHaveLength(1)
    expect(rows[0].assessmentId).toBe('fde-a-1')
  })

  it('物理落点：appendFdeAssessment 写入 judgmentFilePath()', () => {
    appendFdeAssessment(recordOf({ assessmentId: 'fde-on-disk' }))
    const rows = readFileSync(judgmentFilePath(), 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    expect(rows).toEqual([recordOf({ assessmentId: 'fde-on-disk' })])
  })

  it('limit 边界：0 与负数回空，Infinity 回全部', () => {
    for (const id of ['fde-a-1', 'fde-a-2', 'fde-a-3']) {
      appendFdeAssessment(recordOf({ assessmentId: id }))
    }
    expect(listFdeAssessments(0)).toEqual([])
    expect(listFdeAssessments(-1)).toEqual([])
    expect(listFdeAssessments(Number.POSITIVE_INFINITY).map((r) => r.assessmentId)).toEqual([
      'fde-a-1',
      'fde-a-2',
      'fde-a-3',
    ])
  })

  it('最低防御：assessmentId 为空 / kind 不符 / itemEvidence 非数组不写入', () => {
    expect(appendFdeAssessment(recordOf({ assessmentId: '   ' })).ok).toBe(false)
    expect(appendFdeAssessment(recordOf({ kind: 'other' as unknown as 'fde_self_assessment' })).ok).toBe(false)
    expect(
      appendFdeAssessment(recordOf({ itemEvidence: null as unknown as FdeAssessmentRecord['itemEvidence'] })).ok,
    ).toBe(false)
    expect(listFdeAssessments()).toEqual([])
  })

  it('半记录写入被拒：写前校验与读侧判别对齐，不产生「写成功但读不出」的行', () => {
    const noLevel = recordOf() as unknown as Record<string, unknown>
    delete noLevel.claimedLevel
    expect(appendFdeAssessment(noLevel as unknown as FdeAssessmentRecord)).toMatchObject({ ok: false })

    const badLevel = recordOf({ claimedLevel: '2' as unknown as number })
    expect(appendFdeAssessment(badLevel)).toMatchObject({ ok: false })

    const noRationale = recordOf() as unknown as Record<string, unknown>
    delete noRationale.rationale
    expect(appendFdeAssessment(noRationale as unknown as FdeAssessmentRecord)).toMatchObject({ ok: false })

    expect(listFdeAssessments()).toEqual([])
  })
})

describe('getFdeAssessment 幂等键单条读', () => {
  it('按 trim 后 id 命中返回既有记录；未知 id、空 id、非字符串回 null', () => {
    appendFdeAssessment(recordOf({ assessmentId: 'fde-a-1' }))
    appendFdeAssessment(recordOf({ assessmentId: 'fde-a-2', signedAt: 2 }))
    expect(getFdeAssessment('fde-a-1')).toMatchObject({ assessmentId: 'fde-a-1' })
    expect(getFdeAssessment('  fde-a-2  ')).toMatchObject({ assessmentId: 'fde-a-2', signedAt: 2 })
    expect(getFdeAssessment('fde-unknown')).toBeNull()
    expect(getFdeAssessment('')).toBeNull()
    expect(getFdeAssessment('   ')).toBeNull()
    expect(getFdeAssessment(42 as unknown as string)).toBeNull()
  })

  it('schema 不完整的同 id 半行不算命中，也不遮挡后续完整记录', () => {
    appendJsonl(judgmentFilePath(), { kind: 'fde_self_assessment', assessmentId: 'fde-a-1' })
    expect(getFdeAssessment('fde-a-1')).toBeNull()
    appendFdeAssessment(recordOf({ assessmentId: 'fde-a-1' }))
    expect(getFdeAssessment('fde-a-1')).toMatchObject({ assessmentId: 'fde-a-1' })
  })

  it('语法非法的 id 存储层直接拒写且读不到（与端点共用 normalizeAssessmentId）', () => {
    const result = appendFdeAssessment(recordOf({ assessmentId: 'bad id' }))
    expect(result.ok).toBe(false)
    expect(result.problems.join('')).toContain('assessmentId')
    expect(getFdeAssessment('bad id')).toBeNull()
    expect(listFdeAssessments()).toEqual([])
  })

  it('itemEvidence 元素非法（[null]、availability 非三态、refs 非字符串数组）拒写且不进读面', () => {
    const cases: unknown[][] = [
      [null],
      [{ itemKey: 'scenario_value', refs: [], availability: 'weird' }],
      [{ itemKey: 'scenario_value', refs: [1], availability: 'missing' }],
    ]
    for (const itemEvidence of cases) {
      const result = appendFdeAssessment(
        recordOf({ assessmentId: 'fde-bad-item', itemEvidence: itemEvidence as never }),
      )
      expect(result.ok, JSON.stringify(itemEvidence)).toBe(false)
    }
    expect(listFdeAssessments()).toEqual([])
  })

  it('旧六 kind 行与 contribution_review 行不被命中', () => {
    appendJsonl(judgmentFilePath(), {
      id: 'j-1',
      unitId: 'u-1',
      kind: 'acceptance',
      subjectRef: 'task:t1',
      rationale: '旧形态判断',
      evidenceRefs: [],
      signedBy: 'p-1',
      signedAt: 1,
      source: 'human-entry',
    })
    expect(getFdeAssessment('j-1')).toBeNull()
  })
})

describe('itemEvidence[].detail 原因码（可选字段）', () => {
  it('不可读项的原因码原样往返；无 detail 的旧记录仍可读', () => {
    const withDetail = recordOf({
      assessmentId: 'fde-detail-1',
      itemEvidence: [
        { itemKey: 'scenario_value', refs: ['eval:run-1'], availability: 'unavailable', detail: 'read_failed' },
        { itemKey: 'process_design', refs: ['task:t1'], availability: 'available' },
      ],
    })
    expect(appendFdeAssessment(withDetail)).toMatchObject({ ok: true, replayed: false })
    expect(listFdeAssessments()).toEqual([withDetail])
    expect(getFdeAssessment('fde-detail-1')).toEqual(withDetail)
  })
})
