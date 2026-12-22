// L058 冲突契约、跨源裁决、三层摘要与出处核验守门测试。
// 临时文件全部落在 mkdtempSync 创建的 ctxshare-* 目录并在 afterEach 清理，不碰仓库与真实 home。

import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { ClaimInput, ContextConflict, MergePageResult, PreparePageResult } from '../types'
import {
  CONFLICT_FIELDS,
  CONFLICTS_MARKER,
  HUMAN_FIX_PLAN,
  HUMAN_RESOLUTION_BASIS,
  buildHumanContradiction,
  hasHumanRecords,
  isHumanRecord,
  mergeProtectedConflicts,
  parseBlockPayload,
  prepareContextPage,
  stripTrailer,
  validateConflictRecord,
} from '../conflict-contract'
import { resolveClaims } from '../claim-resolution'
import {
  DEFAULT_OVERVIEW_SAMPLE_LIMIT,
  DEFAULT_REFRESH_RATIO,
  L0_MAX_CHARS,
  L1_MAX_CHARS,
  buildLayers,
  decideOverviewRefresh,
  readL2Excerpt,
} from '../layers'
import { computeContentHash, readLineText, verifyProvenanceAnchor } from '../provenance-guard'

const tempDirs: string[] = []
const NOW_SEC = 1_760_000_000

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir !== undefined) {
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

function makeTempDir(label = 'work'): string {
  const dir = mkdtempSync(join(tmpdir(), `ctxshare-${label}-`))
  tempDirs.push(dir)
  return dir
}

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) {
    throw new Error('expected non-null value')
  }
  return value
}

function expectFailure(result: PreparePageResult | MergePageResult): { code: string; detail: string } {
  expect(result.success).toBe(false)
  if (result.success) throw new Error('expected failure result')
  return result
}

function makeUnfixed(overrides: Partial<ContextConflict> = {}): ContextConflict {
  return {
    match_text: '锚点句甲。',
    problem_description: '两处来源对同一事实描述不一致',
    reason: '来源一与来源二数值口径不同',
    severity: 'medium',
    state: 'unfixed',
    begin_time: 1_700_000_000,
    fix_plan: '',
    fix_time: null,
    resolution_basis: '',
    conflict_type: 'fact',
    resolved_by: '',
    owner: null,
    ...overrides,
  }
}

function makeFixed(overrides: Partial<ContextConflict> = {}): ContextConflict {
  return {
    match_text: '锚点句甲。',
    problem_description: '旧表述与新来源不一致',
    reason: '已核对权威来源',
    severity: 'low',
    state: 'fixed',
    begin_time: 1_700_000_000,
    fix_plan: '按最新权威来源修正正文表述',
    fix_time: 1_700_000_100,
    resolution_basis: '权威文档核对',
    conflict_type: 'fact',
    resolved_by: 'compile',
    owner: null,
    ...overrides,
  }
}

function makeHuman(overrides: Partial<ContextConflict> = {}): ContextConflict {
  return {
    match_text: '锚点句甲。',
    problem_description: '人工确认最终口径',
    reason: '负责人在评审会上拍板确认',
    severity: 'high',
    state: 'fixed',
    begin_time: 1_700_000_000,
    fix_plan: HUMAN_FIX_PLAN,
    fix_time: 1_700_000_200,
    resolution_basis: HUMAN_RESOLUTION_BASIS,
    conflict_type: 'human_conclusion',
    resolved_by: 'human-1',
    owner: '张三',
    ...overrides,
  }
}

function pageBody(extra = ''): string {
  return [
    '---',
    'title: 测试页',
    'topic: 只在元数据出现的词',
    '---',
    '',
    '# 测试页面',
    '',
    '锚点句甲。这里是结论句乙，另有共同短语甲收尾。',
    '',
    '## 来源',
    '',
    '- 来源文档一',
    extra,
  ].join('\n')
}

function rawTrailer(payload: string): string {
  return `<!-- ${CONFLICTS_MARKER}\n${payload}\n-->\n`
}

function pageWithRecords(body: string, records: ContextConflict[]): string {
  const payload = records.map((record) => JSON.stringify(record)).join(',\n')
  return `${body.trimEnd()}\n\n${rawTrailer(payload)}`
}

function customSpacedHumanJson(record: ContextConflict): string {
  return [
    `{  "match_text" : ${JSON.stringify(record.match_text)} ,`,
    `  "problem_description" : ${JSON.stringify(record.problem_description)} ,`,
    `  "reason":${JSON.stringify(record.reason)}, "severity": ${JSON.stringify(record.severity)},`,
    `  "state" : "fixed",  "begin_time":${record.begin_time} ,`,
    `  "fix_plan" : ${JSON.stringify(HUMAN_FIX_PLAN)},`,
    `  "fix_time": ${record.fix_time}, "resolution_basis" : ${JSON.stringify(HUMAN_RESOLUTION_BASIS)},`,
    `  "conflict_type":"human_conclusion", "resolved_by": "human-1" , "owner":"张三"  }`,
  ].join('\n')
}

function makeClaim(overrides: Partial<ClaimInput> = {}): ClaimInput {
  return {
    id: 'claim-a',
    subjectKey: 'deploy.region',
    value: '华东',
    statement: '部署区域采用华东节点。',
    sourceRef: { path: 'docs/a.md', line: 12 },
    ...overrides,
  }
}

function makeLayerItem(index: number, overrides: Partial<{ title: string; summary: string; path: string; startLine: number; endLine: number; group?: string; updatedAtMs?: number | null }> = {}) {
  return {
    title: `条目${index}`,
    summary: `这是第 ${index} 条来源摘要`,
    path: `docs/item-${String(index).padStart(3, '0')}.md`,
    startLine: index + 1,
    endLine: index + 5,
    group: index % 2 === 0 ? '规范' : '实践',
    ...overrides,
  }
}

describe('conflict-contract 常量与单条校验', () => {
  it('导出常量与 12 个字段顺序逐字符合契约', () => {
    expect(CONFLICTS_MARKER).toBe('CONTEXT_CONFLICTS')
    expect(HUMAN_FIX_PLAN).toBe('人工已确认，以当前正文为准')
    expect(HUMAN_RESOLUTION_BASIS).toBe('人工确认')
    expect(CONFLICT_FIELDS).toEqual([
      'match_text',
      'problem_description',
      'reason',
      'severity',
      'state',
      'begin_time',
      'fix_plan',
      'fix_time',
      'resolution_basis',
      'conflict_type',
      'resolved_by',
      'owner',
    ])
  })

  it('isHumanRecord 只按 fix_plan 判定人工记录', () => {
    expect(isHumanRecord(makeHuman())).toBe(true)
    expect(isHumanRecord(makeFixed())).toBe(false)
    expect(isHumanRecord(makeUnfixed())).toBe(false)
  })

  it('合法的 fixed、unfixed、人工记录均通过校验且字段不被改写', () => {
    const fixed = makeFixed()
    const unfixed = makeUnfixed({ owner: '李四' })
    const human = makeHuman()
    expect(validateConflictRecord(fixed, 0)).toEqual({ success: true, record: fixed })
    expect(validateConflictRecord(unfixed, 1)).toEqual({ success: true, record: unfixed })
    expect(validateConflictRecord(human, 2)).toEqual({ success: true, record: human })
  })

  it('非普通对象、数组、null 一律拒绝', () => {
    for (const bad of [null, undefined, [1, 2], 'text', 42, new Date()]) {
      const result = validateConflictRecord(bad, 0)
      expect(result.success).toBe(false)
    }
  })

  it('多第 13 个键或缺 owner 键返回 field-set', () => {
    const extra = validateConflictRecord({ ...makeUnfixed(), extra_key: 1 }, 0)
    const extraOnFixed = validateConflictRecord({ ...makeFixed(), extra: 'x' }, 1)
    const missingOwnerObj: Record<string, unknown> = { ...makeUnfixed() }
    delete missingOwnerObj.owner
    const missingOwner = validateConflictRecord(missingOwnerObj, 2)
    expect(extra.success === false && extra.code).toBe('field-set')
    expect(extraOnFixed.success === false && extraOnFixed.code).toBe('field-set')
    expect(missingOwner.success === false && missingOwner.code).toBe('field-set')
  })

  it('空字符串 owner 或数字 owner 返回 owner-invalid，null 合法', () => {
    const emptyOwner = validateConflictRecord(makeUnfixed({ owner: '' }), 0)
    const numOwner = validateConflictRecord({ ...makeUnfixed(), owner: 7 }, 1)
    const okNull = validateConflictRecord(makeUnfixed({ owner: null }), 2)
    expect(emptyOwner.success === false && emptyOwner.code).toBe('owner-invalid')
    expect(numOwner.success === false && numOwner.code).toBe('owner-invalid')
    expect(okNull.success).toBe(true)
  })

  it('match_text、problem_description、reason 空白或非字符串被拒且 detail 不泄露原值', () => {
    const secretMarker = 'SENSITIVE_SECRET_LEAK_PROBE'
    const blank = validateConflictRecord(makeUnfixed({ match_text: '   ' }), 0)
    const badType = validateConflictRecord({ ...makeFixed(), reason: 123 }, 1)
    const badSeverity = validateConflictRecord({ ...makeUnfixed(), severity: secretMarker }, 2)
    expect(blank.success).toBe(false)
    expect(badType.success).toBe(false)
    expect(badSeverity.success).toBe(false)
    if (!blank.success) expect(blank.detail).not.toContain(secretMarker)
    if (!badSeverity.success) expect(badSeverity.detail).not.toContain(secretMarker)
  })

  it('severity、state、conflict_type 枚举越界被拒', () => {
    expect(validateConflictRecord({ ...makeUnfixed(), severity: 'critical' }, 0).success).toBe(false)
    expect(validateConflictRecord({ ...makeUnfixed(), state: 'open' }, 0).success).toBe(false)
    expect(validateConflictRecord({ ...makeUnfixed(), conflict_type: 'guess' }, 0).success).toBe(false)
  })

  it('begin_time 拒字符串、浮点、负数，接受大整数 Unix 秒/毫秒整数', () => {
    expect(validateConflictRecord({ ...makeUnfixed(), begin_time: '1700000000' }, 0).success).toBe(false)
    expect(validateConflictRecord({ ...makeUnfixed(), begin_time: 1700000000.5 }, 0).success).toBe(false)
    expect(validateConflictRecord({ ...makeUnfixed(), begin_time: -1 }, 0).success).toBe(false)
    expect(validateConflictRecord({ ...makeUnfixed(), begin_time: 1_700_000_000_000 }, 0).success).toBe(true)
  })

  it('unfixed 携带任何修复字段或 fix_time 返回 unfixed-shape', () => {
    const withFixTime = validateConflictRecord(makeUnfixed({ fix_time: 1_700_000_001 }), 0)
    const withPlan = validateConflictRecord(makeUnfixed({ fix_plan: '计划修复' }), 1)
    const withBasis = validateConflictRecord(makeUnfixed({ resolution_basis: '某依据' }), 2)
    const withResolver = validateConflictRecord(makeUnfixed({ resolved_by: 'bot' }), 3)
    expect(withFixTime.success === false && withFixTime.code).toBe('unfixed-shape')
    expect(withPlan.success === false && withPlan.code).toBe('unfixed-shape')
    expect(withBasis.success).toBe(false)
    expect(withResolver.success).toBe(false)
  })

  it('fixed 要求非空 fix_plan、basis、resolved_by 且整数 fix_time >= begin_time', () => {
    expect(validateConflictRecord(makeFixed({ fix_time: 1_699_999_999 }), 0).success).toBe(false)
    expect(validateConflictRecord(makeFixed({ fix_time: 1_700_000_000 }), 0).success).toBe(true)
    expect(validateConflictRecord(makeFixed({ fix_time: 1_700_000_100.5 }), 0).success).toBe(false)
    expect(validateConflictRecord(makeFixed({ fix_plan: '' }), 0).success).toBe(false)
    expect(validateConflictRecord(makeFixed({ resolution_basis: ' ' }), 0).success).toBe(false)
    expect(validateConflictRecord(makeFixed({ resolved_by: '' }), 0).success).toBe(false)
  })

  it('人工记录强制 fixed 且 resolution_basis 为人工确认', () => {
    const wrongBasis = validateConflictRecord(makeHuman({ resolution_basis: '模型判断' }), 0)
    const wrongState = validateConflictRecord(makeHuman({ state: 'unfixed', fix_plan: HUMAN_FIX_PLAN }), 1)
    expect(wrongBasis.success === false && wrongBasis.code).toBe('human-shape')
    expect(wrongState.success).toBe(false)
  })
})

describe('parseBlockPayload 与 prepareContextPage', () => {
  it('手工扫描能处理字符串内的括号、逗号与转义引号', () => {
    const tricky = makeUnfixed({
      match_text: '结论句乙',
      problem_description: '包含 { 嵌套 } 与 "引号, 逗号" 的文本',
    })
    const raw = JSON.stringify(tricky)
    const parsed = parseBlockPayload(`\n  ${raw} , ${raw}\n`)
    expect(parsed.rawJsons).toHaveLength(2)
    expect(parsed.rawJsons[0]).toBe(raw)
    expect(parsed.records[0]?.problem_description).toBe(tricky.problem_description)
    expect(parseBlockPayload('   \n ').records).toEqual([])
  })

  it('合法完整页解析成功，保留 frontmatter、正文与来源段，计数准确', () => {
    const human = makeHuman()
    const unfixed = makeUnfixed({ match_text: '结论句乙', owner: null })
    const autoFixedOther = makeFixed({ match_text: '共同短语' })
    const md = pageWithRecords(pageBody(), [human, unfixed, autoFixedOther])
    const result = prepareContextPage(md)
    expect(result.success).toBe(true)
    if (!result.success) throw new Error('expected success')
    expect(result.humanCount).toBe(1)
    expect(result.unresolvedCount).toBe(1)
    expect(result.droppedCount).toBe(0)
    expect(result.content.startsWith('---\ntitle: 测试页')).toBe(true)
    expect(result.content).toContain('## 来源')
    expect(prepareContextPage(result.content).success).toBe(true)
  })

  it('人工记录原始 JSON 切片含怪异空白时逐字保留不重新 stringify', () => {
    const human = makeHuman()
    const customRaw = customSpacedHumanJson(human)
    expect(customRaw).not.toBe(JSON.stringify(human))
    const md = `${pageBody()}\n${rawTrailer(customRaw)}`
    const result = prepareContextPage(md)
    expect(result.success).toBe(true)
    if (!result.success) throw new Error('expected success')
    expect(result.content).toContain(customRaw)
    const reparsed = parseBlockPayload(must(/<!--\s*CONTEXT_CONFLICTS\b([\s\S]*?)-->/.exec(result.content))[1] ?? '')
    expect(reparsed.rawJsons[0]).toBe(customRaw)
  })

  it('无记录的两种空尾注格式都能解析并输出规范尾注', () => {
    const a = `${pageBody()}\n<!-- ${CONFLICTS_MARKER}\n\n-->\n`
    const b = `${pageBody()}\n<!-- ${CONFLICTS_MARKER}\n-->`
    const ra = prepareContextPage(a)
    const rb = prepareContextPage(b)
    expect(ra.success && ra.humanCount === 0 && ra.droppedCount === 0).toBe(true)
    expect(rb.success && rb.unresolvedCount === 0).toBe(true)
    expect(stripTrailer(must(ra.success ? ra.content : null))).toBe(pageBody().trimEnd())
  })

  it('尾块之后还有非空白正文判 trailer-count', () => {
    const md = `${pageWithRecords(pageBody(), [makeUnfixed()])}\n后续又补了一段正文。\n`
    expect(expectFailure(prepareContextPage(md)).code).toBe('trailer-count')
  })

  it('两个尾块、缺失尾块、尾块前有未闭合尾注 opener 均判 trailer-count', () => {
    const one = pageWithRecords(pageBody(), [makeUnfixed()])
    const two = `${one}\n${rawTrailer('')}`
    const none = pageBody()
    const unclosedBefore = `${pageBody()}\n<!-- CONTEXT_CONFLICTS {"broken":1}\n\n${rawTrailer(JSON.stringify(makeUnfixed()))}`
    expect(expectFailure(prepareContextPage(two)).code).toBe('trailer-count')
    expect(expectFailure(prepareContextPage(none)).code).toBe('trailer-count')
    expect(expectFailure(prepareContextPage(unclosedBefore)).code).toBe('trailer-count')
  })

  it('尾逗号拒绝（trailing-comma）', () => {
    const md = `${pageBody()}\n${rawTrailer(`${JSON.stringify(makeUnfixed())},  \n`)}`
    expect(expectFailure(prepareContextPage(md)).code).toBe('trailing-comma')
  })

  it('外层数组包裹 [{...}] 拒绝（outer-array-or-shape）', () => {
    const md = `${pageBody()}\n${rawTrailer(`[${JSON.stringify(makeUnfixed())}]`)}`
    expect(expectFailure(prepareContextPage(md)).code).toBe('outer-array-or-shape')
  })

  it('坏 JSON 与不写逗号分隔两个对象都拒绝', () => {
    const badJson = `${pageBody()}\n${rawTrailer('{"match_text": ')}\n`
    const missingComma = `${pageBody()}\n${rawTrailer(`${JSON.stringify(makeUnfixed())}\n${JSON.stringify(makeFixed())}`)}\n`
    expect(prepareContextPage(badJson).success).toBe(false)
    expect(prepareContextPage(missingComma).success).toBe(false)
  })

  it('match_text 只出现在 YAML frontmatter 时自动记录丢弃、人工记录拒绝', () => {
    const body = pageBody().replace('topic: 只在元数据出现的词', 'topic: 元数据独有锚点句')
    const auto = makeUnfixed({ match_text: '元数据独有锚点句' })
    const human = makeHuman({ match_text: '元数据独有锚点句' })
    const autoResult = prepareContextPage(pageWithRecords(body, [auto]))
    const humanResult = prepareContextPage(pageWithRecords(body, [human]))
    expect(autoResult.success && autoResult.droppedCount).toBe(1)
    expect(autoResult.success && autoResult.unresolvedCount).toBe(0)
    expect(expectFailure(humanResult).code).toBe('human-anchor-missing')
  })

  it('match_text 只出现在 HTML 注释中或被注释截断时不得借字拼成锚点', () => {
    const commentOnly = `${pageBody()}\n<!-- 注释独有锚点 -->\n`
    const auto = makeUnfixed({ match_text: '注释独有锚点' })
    const human = makeHuman({ match_text: '注释独有锚点' })
    expect(prepareContextPage(pageWithRecords(commentOnly, [auto])).success).toBe(true)
    const autoRes = prepareContextPage(pageWithRecords(commentOnly, [auto]))
    expect(autoRes.success && autoRes.droppedCount).toBe(1)
    expect(expectFailure(prepareContextPage(pageWithRecords(commentOnly, [human]))).code).toBe('human-anchor-missing')

    // 锚点文字分别落在注释前后，若不去注释就会拼出「跨注释锚点句」。
    const splicedBody = pageBody('跨注释<!-- 隔断文字 -->锚点句')
    const spliceAuto = makeUnfixed({ match_text: '跨注释锚点句' })
    const spliceHuman = makeHuman({ match_text: '跨注释锚点句' })
    const spliceRes = prepareContextPage(pageWithRecords(splicedBody, [spliceAuto]))
    expect(spliceRes.success && spliceRes.droppedCount).toBe(1)
    expect(expectFailure(prepareContextPage(pageWithRecords(splicedBody, [spliceHuman]))).code).toBe('human-anchor-missing')
  })

  it('同 match_text 的 fixed 与 unfixed 并存时只留 unfixed（与先后顺序无关）', () => {
    const fixed = makeFixed({ match_text: '锚点句甲。' })
    const unfixed = makeUnfixed({ match_text: '锚点句甲。' })
    const r1 = prepareContextPage(pageWithRecords(pageBody(), [fixed, unfixed]))
    const r2 = prepareContextPage(pageWithRecords(pageBody(), [unfixed, fixed]))
    for (const r of [r1, r2]) {
      expect(r.success).toBe(true)
      if (r.success) {
        expect(r.unresolvedCount).toBe(1)
        expect(r.droppedCount).toBe(1)
        expect(r.content).toContain('来源一与来源二数值口径不同')
        expect(r.content).not.toContain('已核对权威来源')
      }
    }
  })

  it('同锚点多条 unfixed 只保留第一条稳定记录', () => {
    const first = makeUnfixed({ reason: '第一条未决理由' })
    const second = makeUnfixed({ reason: '第二条未决理由' })
    const result = prepareContextPage(pageWithRecords(pageBody(), [first, second]))
    expect(result.success).toBe(true)
    if (result.success) {
      expect(result.droppedCount).toBe(1)
      expect(result.unresolvedCount).toBe(1)
      expect(result.content).toContain('第一条未决理由')
      expect(result.content).not.toContain('第二条未决理由')
    }
  })

  it('同锚点人工记录 + 自动 fixed：剔除自动 fixed，人工原文保留', () => {
    const human = makeHuman()
    const autoFixed = makeFixed({ fix_plan: '自动修复方案XYZ' })
    const result = prepareContextPage(pageWithRecords(pageBody(), [autoFixed, human]))
    expect(result.success).toBe(true)
    if (!result.success) throw new Error('expected success')
    expect(result.humanCount).toBe(1)
    expect(result.droppedCount).toBe(1)
    expect(result.unresolvedCount).toBe(0)
    expect(result.content).not.toContain('自动修复方案XYZ')
    expect(result.content).toContain(JSON.stringify(human))
  })

  it('同锚点人工记录 + 自动 unfixed：两者允许并存', () => {
    const human = makeHuman()
    const autoUnfixed = makeUnfixed({ reason: '自动仍观察到未决现象' })
    const result = prepareContextPage(pageWithRecords(pageBody(), [autoUnfixed, human]))
    expect(result.success).toBe(true)
    if (!result.success) throw new Error('expected success')
    expect(result.humanCount).toBe(1)
    expect(result.unresolvedCount).toBe(1)
    expect(result.droppedCount).toBe(0)
    expect(result.content).toContain('自动仍观察到未决现象')
  })

  it('同人工锚点下多条不同自动 unfixed 均保留，而同锚点非人工 unfixed 仍只留首条', () => {
    const human = makeHuman()
    const autoA = makeUnfixed({ reason: '自动未决甲理由' })
    const autoB = makeUnfixed({ reason: '自动未决乙理由' })
    const onHuman = prepareContextPage(pageWithRecords(pageBody(), [human, autoA, autoB]))
    expect(onHuman.success && onHuman.unresolvedCount).toBe(2)
    expect(onHuman.success && onHuman.humanCount).toBe(1)
    expect(onHuman.success && onHuman.droppedCount).toBe(0)

    const otherAuto = makeUnfixed({ match_text: '结论句乙', reason: '另一锚点首条未决' })
    const otherAuto2 = makeUnfixed({ match_text: '结论句乙', reason: '另一锚点次条未决' })
    const nonHuman = prepareContextPage(pageWithRecords(pageBody(), [otherAuto, otherAuto2]))
    expect(nonHuman.success && nonHuman.unresolvedCount).toBe(1)
    expect(nonHuman.success && nonHuman.droppedCount).toBe(1)
  })

  it('同一 match_text 的多条不同人工记录全部原样保留、不互相去重（P1-4 修复）', () => {
    const h1 = makeHuman({ reason: '第一次人工确认说明' })
    const h2 = makeHuman({ reason: '第二次补充人工确认说明' })
    const result = prepareContextPage(pageWithRecords(pageBody(), [h1, h2]))
    expect(result.success).toBe(true)
    if (!result.success) throw new Error('expected success')
    expect(result.humanCount).toBe(2)
    expect(result.droppedCount).toBe(0)
    expect(result.content).toContain('第一次人工确认说明')
    expect(result.content).toContain('第二次补充人工确认说明')

    const merged = mergeProtectedConflicts(pageWithRecords(pageBody(), [h1, h2]), pageBody(), [], 1800000000)
    expect(merged.success).toBe(true)
    if (!merged.success) throw new Error('expected merge success')
    expect(merged.content).toContain('第一次人工确认说明')
    expect(merged.content).toContain('第二次补充人工确认说明')
  })
})

describe('mergeProtectedConflicts、hasHumanRecords 与 buildHumanContradiction', () => {
  it('新正文保留人工锚点时合并成功且人工 raw 切片字节完全一致', () => {
    const human = makeHuman()
    const customRaw = customSpacedHumanJson(human)
    const existing = `${pageBody()}\n${rawTrailer(customRaw)}`
    const nextBody = `${pageBody().trimEnd()}\n\n新增一段自动编译正文，结论句乙更新了。\n`
    const autoFixedOnHuman = makeFixed({ match_text: '锚点句甲。', fix_plan: '试图覆盖人工锚点的自动修复' })
    const autoUnfixedOther = makeUnfixed({ match_text: '结论句乙', reason: '新出现的待决问题' })
    const merged = mergeProtectedConflicts(existing, nextBody, [autoFixedOnHuman, autoUnfixedOther])
    expect(merged.success).toBe(true)
    if (!merged.success) throw new Error('expected merge success')
    expect(merged.content).toContain(customRaw)
    expect(merged.content).not.toContain('试图覆盖人工锚点的自动修复')
    expect(merged.content).toContain('新出现的待决问题')
    expect(merged.unresolvedCount).toBe(1)
    expect(merged.content).toContain('新增一段自动编译正文')
  })

  it('existingMarkdown 为 null 或空白时正常生成新页尾注', () => {
    const m1 = mergeProtectedConflicts(null, pageBody(), [makeUnfixed()])
    const m2 = mergeProtectedConflicts('   \n ', pageBody(), [])
    expect(m1.success && m1.unresolvedCount).toBe(1)
    expect(m2.success && m2.content.includes(CONFLICTS_MARKER)).toBe(true)
  })

  it('新正文删除或改写人工 match_text 返回 protected-human-anchor-lost', () => {
    const existing = pageWithRecords(pageBody(), [makeHuman()])
    const deleted = mergeProtectedConflicts(existing, pageBody().replace('锚点句甲。', ''), [])
    const rewritten = mergeProtectedConflicts(existing, pageBody().replace('锚点句甲。', '锚点句甲已改。'), [])
    const movedToComment = mergeProtectedConflicts(existing, pageBody().replace('锚点句甲。', '<!-- 锚点句甲。 -->'), [])
    expect(expectFailure(deleted).code).toBe('protected-human-anchor-lost')
    expect(expectFailure(rewritten).code).toBe('protected-human-anchor-lost')
    expect(expectFailure(movedToComment).code).toBe('protected-human-anchor-lost')
  })

  it('旧页尾注损坏、缺失或旧人工锚点本身不在旧正文时统一 existing-conflicts-unreadable 拒覆盖', () => {
    const badJsonExisting = `${pageBody()}\n${rawTrailer('{broken json,,')}`
    const noTrailerExisting = pageBody()
    const orphanHumanExisting = pageWithRecords(pageBody(), [makeHuman({ match_text: '旧正文根本不存在的锚句' })])
    expect(expectFailure(mergeProtectedConflicts(badJsonExisting, pageBody(), [])).code).toBe('existing-conflicts-unreadable')
    expect(expectFailure(mergeProtectedConflicts(noTrailerExisting, pageBody(), [])).code).toBe('existing-conflicts-unreadable')
    expect(expectFailure(mergeProtectedConflicts(orphanHumanExisting, pageBody(), [])).code).toBe('existing-conflicts-unreadable')
  })

  it('nextBodyMarkdown 误带尾注时先去尾注再合并，不产生双尾注', () => {
    const existing = pageWithRecords(pageBody(), [makeHuman()])
    const dirtyNext = pageWithRecords(pageBody(), [makeUnfixed({ match_text: '结论句乙', reason: '旧尾注不应混入' })])
    const merged = mergeProtectedConflicts(existing, dirtyNext, [])
    expect(merged.success).toBe(true)
    if (!merged.success) throw new Error('expected merge success')
    expect(merged.content.match(/<!--\s*CONTEXT_CONFLICTS\b/g)).toHaveLength(1)
    expect(merged.content).not.toContain('旧尾注不应混入')
  })

  it('hasHumanRecords 采用保守子串判据，坏尾注含人工标记也返回 true', () => {
    expect(hasHumanRecords(pageWithRecords(pageBody(), [makeHuman()]))).toBe(true)
    expect(hasHumanRecords(`${pageBody()}\n<!-- CONTEXT_CONFLICTS\n{"fix_plan": "${HUMAN_FIX_PLAN}"`)).toBe(true)
    expect(hasHumanRecords(pageWithRecords(pageBody(), [makeFixed()]))).toBe(false)
    expect(hasHumanRecords(pageBody())).toBe(false)
  })

  it('buildHumanContradiction 生成合法未决 human_conclusion 且不修改原人工对象', () => {
    const human = makeHuman()
    const snapshot = JSON.parse(JSON.stringify(human)) as ContextConflict
    const contradiction = buildHumanContradiction(human, '结论句乙', '新证据与人工口径冲突', NOW_SEC)
    expect(contradiction).toEqual({
      match_text: '结论句乙',
      problem_description: '后续来源与人工已确认的结论不一致',
      reason: '新证据与人工口径冲突',
      severity: human.severity,
      state: 'unfixed',
      begin_time: NOW_SEC,
      fix_plan: '',
      fix_time: null,
      resolution_basis: '',
      conflict_type: 'human_conclusion',
      resolved_by: '',
      owner: human.owner,
    })
    expect(human).toEqual(snapshot)
    expect(validateConflictRecord(contradiction, 0).success).toBe(true)
    expect(isHumanRecord(contradiction)).toBe(false)
  })
})

describe('resolveClaims 跨源裁决', () => {
  it('无取代依据的两条互斥说法保持未决，双方来源与锚点陈述并列且 owner 为 null', () => {
    const a = makeClaim({ id: 'a1', value: '方案甲', statement: '应采用方案甲部署。', sourceRef: { path: 'docs/a.md', line: 10 } })
    const b = makeClaim({ id: 'b2', value: '方案乙', statement: '应采用方案乙部署。', sourceRef: { path: 'docs/b.md', line: 20 } })
    const out = resolveClaims([a, b], NOW_SEC)
    expect(out.groups).toHaveLength(1)
    expect(out.conflicts).toHaveLength(1)
    const group = must(out.groups[0])
    const conflict = must(out.conflicts[0])
    const joined = group.bodySentences.join('\n')
    expect(group.resolved).toBe(false)
    expect(group.chosenClaimIds).toEqual([])
    expect(joined).toContain('docs/a.md:10')
    expect(joined).toContain('docs/b.md:20')
    expect(joined).toContain('应采用方案甲部署。')
    expect(joined).toContain('应采用方案乙部署。')
    expect(joined).toContain(conflict.match_text)
    expect(conflict.state).toBe('unfixed')
    expect(conflict.owner).toBeNull()
    expect(conflict.begin_time).toBe(NOW_SEC)
    expect(conflict.conflict_type).toBe('fact')
    expect(validateConflictRecord(conflict, 0).success).toBe(true)
  })

  it('裁决结果严格与输入数组顺序无关（深度相等）', () => {
    const list = [
      makeClaim({ id: 'c3', value: '丙', statement: '主张丙', ownerTag: 'zhao', sourceRef: { path: 'z.md', line: 9 } }),
      makeClaim({ id: 'a1', value: '甲', statement: '主张甲', ownerTag: 'qian', sourceRef: { path: 'a.md', line: 2 } }),
      makeClaim({ id: 'b2', value: '乙', statement: '主张乙', ownerTag: 'sun', sourceRef: { path: 'm.md', line: 5 } }),
    ]
    const reversed = [...list].reverse()
    const rotated = [list[1]!, list[2]!, list[0]!]
    const r1 = resolveClaims(list, NOW_SEC)
    const r2 = resolveClaims(reversed, NOW_SEC)
    const r3 = resolveClaims(rotated, NOW_SEC)
    expect(r2).toEqual(r1)
    expect(r3).toEqual(r1)
    expect(r1.groups[0]?.chosenClaimIds).toEqual([])
    expect(r1.conflicts[0]?.owner).toBe('qian')
  })

  it('显式 supersedes 消解冲突：胜出者被选中，basis 带依据来源 path:line，无冲突记录', () => {
    const oldClaim = makeClaim({ id: 'old-1', value: '旧方案', statement: '旧方案陈述', sourceRef: { path: 'old.md', line: 3 } })
    const newClaim = makeClaim({
      id: 'new-1',
      value: '新方案',
      statement: '新方案陈述',
      sourceRef: { path: 'decision.md', line: 42 },
      supersedes: ['old-1'],
    })
    const out = resolveClaims([oldClaim, newClaim], NOW_SEC)
    expect(out.conflicts).toEqual([])
    expect(out.groups[0]?.resolved).toBe(true)
    expect(out.groups[0]?.chosenClaimIds).toEqual(['new-1'])
    expect(out.groups[0]?.resolutionBasis).toContain('decision.md:42')
    expect(out.groups[0]?.bodySentences).toEqual(['新方案陈述'])
  })

  it('supersedes 成环导致全部候选被排除时回退为未决而非乱选', () => {
    const a = makeClaim({ id: 'a', value: '甲', supersedes: ['b'] })
    const b = makeClaim({ id: 'b', value: '乙', supersedes: ['a'], sourceRef: { path: 'b.md', line: 8 } })
    const out = resolveClaims([a, b], NOW_SEC)
    expect(out.groups[0]?.resolved).toBe(false)
    expect(out.conflicts).toHaveLength(1)
  })

  it('final 对 draft 消解为正式值，但两个互斥 final 仍判未决', () => {
    const draft = makeClaim({ id: 'd1', value: '草稿值', statusTier: 'draft', statement: '草稿说法' })
    const final = makeClaim({ id: 'f1', value: '正式值', statusTier: 'final', statement: '正式说法', sourceRef: { path: 'rfc.md', line: 77 } })
    const resolved = resolveClaims([draft, final], NOW_SEC)
    expect(resolved.groups[0]?.resolved).toBe(true)
    expect(resolved.groups[0]?.chosenClaimIds).toEqual(['f1'])
    expect(resolved.groups[0]?.resolutionBasis).toContain('rfc.md:77')
    expect(resolved.conflicts).toEqual([])

    const final2 = makeClaim({ id: 'f2', value: '另一正式值', statusTier: 'final', sourceRef: { path: 'rfc2.md', line: 5 } })
    const unresolved = resolveClaims([final, final2], NOW_SEC)
    expect(unresolved.groups[0]?.resolved).toBe(false)
    expect(unresolved.groups[0]?.chosenClaimIds).toEqual([])
    expect(unresolved.conflicts[0]?.state).toBe('unfixed')
  })

  it('conflict_type 优先级：hasHumanFix 最高，其次 draft 无 final 为 opinion，其余 fact', () => {
    const humanClaim = makeClaim({ id: 'h1', value: '人定值', hasHumanFix: true })
    const autoClaim = makeClaim({ id: 'x1', value: '自动值', sourceRef: { path: 'x.md', line: 1 } })
    const draftClaim = makeClaim({ id: 'd9', value: '草案值', statusTier: 'draft' })
    const opinion = resolveClaims([draftClaim, autoClaim], NOW_SEC)
    const human = resolveClaims([humanClaim, autoClaim], NOW_SEC)
    expect(human.conflicts[0]?.conflict_type).toBe('human_conclusion')
    expect(opinion.conflicts[0]?.conflict_type).toBe('opinion')
  })

  it('severity 命中密钥/token/权限/删除等关键词为 high，普通分歧为 medium', () => {
    const secretA = makeClaim({ id: 's1', value: '轮换 API Token', statement: '应更换 API Token 密钥' })
    const secretB = makeClaim({ id: 's2', value: '保留旧凭证', statement: '旧 token 继续用' })
    const high = resolveClaims([secretA, secretB], NOW_SEC)
    expect(high.conflicts[0]?.severity).toBe('high')

    const perm = resolveClaims([
      makeClaim({ id: 'p1', value: '收紧权限', statement: '收紧权限' }),
      makeClaim({ id: 'p2', value: '放宽权限', statement: '放宽权限' }),
    ], NOW_SEC)
    expect(perm.conflicts[0]?.severity).toBe('high')

    const normal = resolveClaims([
      makeClaim({ id: 'n1', value: '蓝色' }),
      makeClaim({ id: 'n2', value: '绿色' }),
    ], NOW_SEC)
    expect(normal.conflicts[0]?.severity).toBe('medium')
  })

  it('problem_description 中每个 value 摘要不超过 40 字，长陈述在 reason 中截到 120 字', () => {
    const longValue = '值'.repeat(80)
    const longStatement = '述'.repeat(200)
    const a = makeClaim({ id: 'l1', value: longValue, statement: longStatement })
    const b = makeClaim({ id: 'l2', value: '短值', statement: '短陈述' })
    const out = resolveClaims([a, b], NOW_SEC)
    const conflict = must(out.conflicts[0])
    const summaryPart = conflict.problem_description.split('：')[1] ?? ''
    const segments = summaryPart.split(' / ')
    expect(segments).toHaveLength(2)
    expect(segments.every((seg) => Array.from(seg).length <= 40)).toBe(true)
    expect(conflict.problem_description.includes('值'.repeat(41))).toBe(false)
    expect(conflict.reason.includes('述'.repeat(121))).toBe(false)
    expect(conflict.reason.includes('述'.repeat(119))).toBe(true)
  })

  it('单一说法与同值多条归一为已决，statement 无句号时原样保留不强加标点', () => {
    const only = makeClaim({ id: 'solo', statement: '没有句号的结论句' })
    const singleOut = resolveClaims([only], NOW_SEC)
    expect(singleOut.groups[0]?.resolved).toBe(true)
    expect(singleOut.groups[0]?.chosenClaimIds).toEqual(['solo'])
    expect(singleOut.groups[0]?.bodySentences).toEqual(['没有句号的结论句'])
    expect(singleOut.conflicts).toEqual([])

    const same1 = makeClaim({ id: 'z-id', value: '相同' })
    const same2 = makeClaim({ id: 'a-id', value: '相同' })
    const sameOut = resolveClaims([same1, same2], NOW_SEC)
    expect(sameOut.groups[0]?.resolved).toBe(true)
    expect(sameOut.groups[0]?.resolutionBasis).toContain('2 处一致陈述')
  })

  it('空 subjectKey 各自成独立无冲突组，非空组按 subjectKey 字典序输出', () => {
    const claims = [
      makeClaim({ id: 'k2', subjectKey: 'z.topic', value: 'v1' }),
      makeClaim({ id: 'e1', subjectKey: '', value: 'a' }),
      makeClaim({ id: 'k1', subjectKey: 'a.topic', value: 'v1' }),
      makeClaim({ id: 'e2', subjectKey: '', value: 'b' }),
    ]
    const out = resolveClaims(claims, NOW_SEC)
    expect(out.groups.map((g) => g.subjectKey)).toEqual(['', '', 'a.topic', 'z.topic'])
    expect(out.groups.every((g) => g.resolved)).toBe(true)
    expect(out.conflicts).toEqual([])
  })

  it('未决 bodySentences 拼入页面正文后可直接通过 prepareContextPage 锚点核验', () => {
    const a = makeClaim({ id: 'ia', value: '东', statement: '选东侧机房', sourceRef: { path: 'idc-a.md', line: 4 } })
    const b = makeClaim({ id: 'ib', value: '西', statement: '选西侧机房', sourceRef: { path: 'idc-b.md', line: 9 } })
    const out = resolveClaims([a, b], NOW_SEC)
    const group = must(out.groups[0])
    const conflict = must(out.conflicts[0])
    const body = `# 机房决议\n\n${group.bodySentences.join('\n')}\n`
    const page = pageWithRecords(body, [conflict])
    const prepped = prepareContextPage(page)
    expect(prepped.success).toBe(true)
    if (prepped.success) expect(prepped.unresolvedCount).toBe(1)
  })

  it('nowSec 非非负整数时抛指定错误信息', () => {
    expect(() => resolveClaims([], -1)).toThrowError('nowSec must be a non-negative integer')
    expect(() => resolveClaims([], 12.5)).toThrowError('nowSec must be a non-negative integer')
    expect(() => resolveClaims([], Number.NaN)).toThrowError('nowSec must be a non-negative integer')
    expect(resolveClaims([], 0).groups).toEqual([])
  })
})

describe('三层摘要 buildLayers 与概览刷新节流', () => {
  it('L0 自动生成包含分组计数与最近更新项，超长 emoji 文本按码点截断不破坏代理对', () => {
    const longTitle = '团队工程知识库标题'.repeat(40)
    const items = [
      makeLayerItem(1, { group: '甲组', updatedAtMs: 100 }),
      makeLayerItem(2, { group: '乙组', updatedAtMs: 900 }),
      makeLayerItem(3, { group: '丙组', updatedAtMs: null }),
      makeLayerItem(4, { group: '丁组' }),
      makeLayerItem(5, { group: '戊组' }),
      makeLayerItem(6, { group: '己组' }),
    ].map((item) => ({ ...item, title: `标题🚀${item.title}😀😀` }))

    const short = buildLayers({ title: '短标题', items: items.slice(0, 2) })
    expect(short.l0Chars).toBeLessThanOrEqual(L0_MAX_CHARS)
    expect(short.l0.endsWith('。')).toBe(true)
    expect(short.l0).toContain('最近更新：')
    expect(short.maintenance).toBe('auto')

    const long = buildLayers({ title: longTitle, items })
    expect(long.l0Chars).toBeLessThanOrEqual(L0_MAX_CHARS)
    expect(Array.from(long.l0).length).toBeLessThanOrEqual(L0_MAX_CHARS)
    expect(long.l0.endsWith('…')).toBe(true)
    expect(() => encodeURIComponent(long.l0)).not.toThrow()
  })

  it('manualAbstract 非空时原样保留（含超长与首尾空白）且 maintenance 为 manual', () => {
    const manual = `  ${'人工摘要原文🎯'.repeat(80)}\n`
    const view = buildLayers({ title: '标题', items: [makeLayerItem(1)], manualAbstract: manual })
    expect(view.l0).toBe(manual)
    expect(view.maintenance).toBe('manual')
    expect(view.l0Chars).toBe(Array.from(manual).length)
  })

  it('L1 按组字典序输出导航与行号来源，L1 超长时截断至预算内并置 truncatedL1', () => {
    const items = Array.from({ length: 60 }, (_, i) =>
      makeLayerItem(i, {
        group: i % 2 === 0 ? 'A组' : 'B组',
        summary: `摘要${i} `.repeat(40),
        startLine: 10,
        endLine: 20,
      }),
    )
    const view = buildLayers({ title: '长页面', items })
    expect(view.truncatedL1).toBe(true)
    expect(view.l1Chars).toBeLessThanOrEqual(L1_MAX_CHARS)
    expect(Array.from(view.l1).length).toBeLessThanOrEqual(L1_MAX_CHARS)
    expect(view.l1).toContain('（已按预算截断，完整来源见 L2 锚点列表）')
    expect(view.l1).toContain('本页汇总 长页面')
    expect(view.l1).toContain('### A组')

    const small = buildLayers({ title: '小页面', items: items.slice(0, 2) })
    expect(small.truncatedL1).toBe(false)
    expect(small.l1.indexOf('### A组')).toBeLessThan(small.l1.indexOf('### B组'))
    expect(small.l1).toContain('（来源：')
    expect(small.l1.endsWith('\n\n使用指引：先按上方分组定位条目，再按来源行号读取原文核对。\n')).toBe(true)
  })

  it('非法行段被剔除计入 invalidAnchors，不进 l2Refs 与 L1 导航', () => {
    const good = makeLayerItem(1, { title: '合法条目', path: 'good.md', startLine: 3, endLine: 8 })
    const badZero = makeLayerItem(2, { title: '零行条目', path: 'bad-zero.md', startLine: 0, endLine: 4 })
    const badOrder = makeLayerItem(3, { title: '倒序条目', path: 'bad-order.md', startLine: 10, endLine: 2 })
    const badFloat = makeLayerItem(4, { title: '浮点条目', path: 'bad-float.md', startLine: 1.5, endLine: 4 })
    const view = buildLayers({ title: '过滤测试', items: [badZero, good, badOrder, badFloat] })
    expect(view.invalidAnchors).toBe(3)
    expect(view.sourceCount).toBe(1)
    expect(view.l2Refs).toEqual([{ path: 'good.md', startLine: 3, endLine: 8 }])
    expect(view.l1).toContain('合法条目')
    expect(view.l1).not.toContain('零行条目')
    expect(view.l1).not.toContain('倒序条目')
    expect(view.l1).not.toContain('浮点条目')
  })

  it('l2Refs 按 path 与 startLine 排序，detail 目录视图 full 封顶 overview、abstract 返回 abstract', () => {
    const items = [
      makeLayerItem(1, { path: 'z.md', startLine: 20, endLine: 25 }),
      makeLayerItem(2, { path: 'a.md', startLine: 30, endLine: 35 }),
      makeLayerItem(3, { path: 'a.md', startLine: 2, endLine: 6 }),
    ]
    const full = buildLayers({ title: 'T', items, detail: 'full' })
    const abs = buildLayers({ title: 'T', items, detail: 'abstract' })
    const def = buildLayers({ title: 'T', items })
    expect(full.l2Refs).toEqual([
      { path: 'a.md', startLine: 2, endLine: 6 },
      { path: 'a.md', startLine: 30, endLine: 35 },
      { path: 'z.md', startLine: 20, endLine: 25 },
    ])
    expect(full.effectiveDetail).toBe('overview')
    expect(def.effectiveDetail).toBe('overview')
    expect(abs.effectiveDetail).toBe('abstract')
    expect(abs.l1.length).toBeGreaterThan(0)
    expect(abs.l0.length).toBeGreaterThan(0)
  })

  it('decideOverviewRefresh：force 与无 baseline 立即刷新并清零 pending', () => {
    const forced = decideOverviewRefresh({ l0Changed: false, directChildCount: 100, pendingChanges: 5, force: true })
    const noBase = decideOverviewRefresh({ l0Changed: false, directChildCount: 100, pendingChanges: 5, hasBaseline: false })
    expect(forced).toEqual({ action: 'refresh-now', reason: 'force', nextPendingChanges: 0 })
    expect(noBase).toEqual({ action: 'refresh-now', reason: 'no-baseline', nextPendingChanges: 0 })
  })

  it('decideOverviewRefresh：L0 未变时 noop 且保留原 pending 不清零', () => {
    const res = decideOverviewRefresh({ l0Changed: false, directChildCount: 100, pendingChanges: 7 })
    expect(res).toEqual({ action: 'noop', reason: 'l0-unchanged', nextPendingChanges: 7 })
    const negPending = decideOverviewRefresh({ l0Changed: false, directChildCount: 100, pendingChanges: -3 })
    expect(negPending.nextPendingChanges).toBe(0)
  })

  it('decideOverviewRefresh：默认 32 与 33 子项分界及非法 sampleLimit 回落', () => {
    expect(DEFAULT_OVERVIEW_SAMPLE_LIMIT).toBe(32)
    expect(DEFAULT_REFRESH_RATIO).toBe(0.1)
    const at32 = decideOverviewRefresh({ l0Changed: true, directChildCount: 32, pendingChanges: 0 })
    const at33 = decideOverviewRefresh({ l0Changed: true, directChildCount: 33, pendingChanges: 0 })
    const invalidLimit = decideOverviewRefresh({ l0Changed: true, directChildCount: 32, pendingChanges: 0, sampleLimit: 0 })
    expect(at32).toEqual({ action: 'refresh-now', reason: 'small-directory', nextPendingChanges: 0 })
    expect(at33.action).toBe('mark-pending')
    expect(at33.nextPendingChanges).toBe(1)
    expect(invalidLimit.action).toBe('refresh-now')
  })

  it('decideOverviewRefresh：宽目录比例恰好 0.1 触发 refresh，低于 0.1 进入 mark-pending 累积', () => {
    const exact = decideOverviewRefresh({
      l0Changed: true,
      directChildCount: 100,
      pendingChanges: 9,
    })
    const below = decideOverviewRefresh({
      l0Changed: true,
      directChildCount: 100,
      pendingChanges: 8,
    })
    const custom = decideOverviewRefresh({
      l0Changed: true,
      directChildCount: 10,
      pendingChanges: 0,
      sampleLimit: 5,
      refreshRatio: 0.1,
    })
    expect(exact).toEqual({ action: 'refresh-now', reason: 'ratio-reached', nextPendingChanges: 0 })
    expect(below).toEqual({ action: 'mark-pending', reason: 'below-ratio', nextPendingChanges: 9 })
    expect(custom.action).toBe('refresh-now')
  })

  it('readL2Excerpt 读取真实行段并回显行号，越界 endLine 截到实际末行', () => {
    const root = makeTempDir('l2')
    writeFileSync(join(root, 'note.md'), '第1行内容\n第2行内容\n第3行内容\n', 'utf8')
    const mid = must(readL2Excerpt(root, { path: 'note.md', startLine: 2, endLine: 2 }))
    const over = must(readL2Excerpt(root, { path: 'note.md', startLine: 2, endLine: 99 }))
    expect(mid).toEqual({ path: 'note.md', startLine: 2, endLine: 2, text: '第2行内容', truncated: false })
    expect(over.endLine).toBe(3)
    expect(over.text).toBe('第2行内容\n第3行内容')
    expect(over.text.split('\n')).toEqual([
      readLineText(join(root, 'note.md'), 2),
      readLineText(join(root, 'note.md'), 3),
    ])
  })

  it('readL2Excerpt 拒绝 .. 逃逸（即使目标文件真实存在）、非法行段与不存在文件', () => {
    const outer = makeTempDir('l2-escape')
    const root = join(outer, 'root')
    mkdirSync(root)
    writeFileSync(join(outer, 'outside.txt'), '外部机密第一行\n外部第二行\n', 'utf8')
    expect(readL2Excerpt(root, { path: '../outside.txt', startLine: 1, endLine: 2 })).toBeNull()
    expect(readL2Excerpt(root, { path: 'sub/../../outside.txt', startLine: 1, endLine: 2 })).toBeNull()
    expect(readL2Excerpt(root, { path: 'missing.md', startLine: 1, endLine: 2 })).toBeNull()
    expect(readL2Excerpt(root, { path: '../outside.txt', startLine: 0, endLine: 2 })).toBeNull()
    writeFileSync(join(root, 'ok.txt'), `${'x'.repeat(300)}\n第二行\n`, 'utf8')
    const clipped = must(readL2Excerpt(root, { path: 'ok.txt', startLine: 1, endLine: 5 }, 100))
    expect(clipped.truncated).toBe(true)
    expect(Array.from(clipped.text).length).toBeLessThanOrEqual(100)
  })
})

describe('出处核验 provenance-guard', () => {
  it('computeContentHash 返回 sha256 hex 摘要', () => {
    expect(computeContentHash('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
    expect(computeContentHash('')).toMatch(/^[0-9a-f]{64}$/)
  })

  it('真实非空行验证通过且 readLineText 返回该行真实内容，支持 CRLF 与绝对路径', () => {
    const root = makeTempDir('prov')
    writeFileSync(join(root, 'a.md'), '第一行：事实甲\r\n第二行：事实乙\r\n', 'utf8')
    const line2Text = readLineText(join(root, 'a.md'), 2)
    expect(line2Text).toBe('第二行：事实乙')
    expect(verifyProvenanceAnchor([root], { path: 'a.md', line: 2 })).toBe(true)
    expect(verifyProvenanceAnchor([root], { path: './a.md', line: 1 })).toBe(true)
    expect(verifyProvenanceAnchor([root], { path: join(root, 'a.md'), line: 2 })).toBe(true)
  })

  it('越界行号、空行、不存在文件、空 allowedRoots 与非法 anchor 一律 false', () => {
    const root = makeTempDir('prov-neg')
    writeFileSync(join(root, 'b.md'), '第一行内容\n第二行内容\n\n第四行内容', 'utf8')
    expect(verifyProvenanceAnchor([root], { path: 'b.md', line: 99 })).toBe(false)
    expect(verifyProvenanceAnchor([root], { path: 'b.md', line: 0 })).toBe(false)
    expect(verifyProvenanceAnchor([root], { path: 'b.md', line: 1.5 })).toBe(false)
    expect(verifyProvenanceAnchor([root], { path: 'b.md', line: 3 })).toBe(false)
    expect(verifyProvenanceAnchor([root], { path: 'b.md', line: 4 })).toBe(true)
    expect(verifyProvenanceAnchor([root], { path: 'nope.md', line: 1 })).toBe(false)
    expect(verifyProvenanceAnchor([], { path: 'b.md', line: 1 })).toBe(false)
  })

  it('相对路径 .. 逃逸指向根外真实文件也返回 false', () => {
    const outer = makeTempDir('prov-esc')
    const root = join(outer, 'inner')
    mkdirSync(root)
    writeFileSync(join(outer, 'outside.txt'), '根外敏感首行\n', 'utf8')
    expect(verifyProvenanceAnchor([root], { path: '../outside.txt', line: 1 })).toBe(false)
    expect(verifyProvenanceAnchor([root], { path: './sub/../../outside.txt', line: 1 })).toBe(false)
    expect(readLineText(join(outer, 'outside.txt'), 1)).toBe('根外敏感首行')
  })

  it('符号链接指向 allowedRoots 之外文件时返回 false，指向根内文件时允许', () => {
    const root = makeTempDir('prov-link-in')
    const outsideDir = makeTempDir('prov-link-out')
    writeFileSync(join(root, 'real.md'), '根内第一行\n根内第二行\n', 'utf8')
    writeFileSync(join(outsideDir, 'secret.md'), '根外机密第一行\n', 'utf8')
    symlinkSync(join(outsideDir, 'secret.md'), join(root, 'escape-link.md'))
    symlinkSync(join(root, 'real.md'), join(root, 'inner-link.md'))
    expect(verifyProvenanceAnchor([root], { path: 'escape-link.md', line: 1 })).toBe(false)
    expect(verifyProvenanceAnchor([root], { path: 'inner-link.md', line: 2 })).toBe(true)
  })

  it('超过 5MB 的文件跳过核验返回 false', () => {
    const root = makeTempDir('prov-big')
    writeFileSync(join(root, 'huge.txt'), `首行文本\n${'x'.repeat(5 * 1024 * 1024 + 32)}\n`, 'utf8')
    expect(verifyProvenanceAnchor([root], { path: 'huge.txt', line: 1 })).toBe(false)
  })
})
