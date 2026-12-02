// fde-maturity 域单测：公告版 5 域 18 项与 L1-L5 定义逐字锁定、四类证据引用
// 解析、自评输入纯校验（2026-12-02 FDE 批三规格 D1/D3/D7）。
import { describe, expect, it } from 'vitest'
import {
  deriveEvidenceStatus,
  deriveLevelEligibility,
  FDE_DOMAINS,
  FDE_ITEMS,
  FDE_LEVELS,
  FDE_SOURCE_REVISION,
  L5_EXTERNAL_ADOPTION_PROBLEM,
  parseEvidenceRef,
  validateAssessmentInput,
  type FdeAssessmentInput,
  type FdeEvidenceAvailability,
} from '../fde-maturity'

/** 长度充足的自评理由（trim 后 ≥50 字）。 */
function rationaleOfAtLeast50(): string {
  return '本项能力已在真实项目中形成可核验的交付记录与复盘材料，证据来自任务、结果与评测三方引用，覆盖主要业务场景、质量控制要求与后续改进方向。'
}

function validInput(overrides: Partial<FdeAssessmentInput> = {}): FdeAssessmentInput {
  return {
    itemEvidence: FDE_ITEMS.map((item) => ({ itemKey: item.key, refs: [`task:task-${item.key}`] })),
    claimedLevel: null,
    rationale: rationaleOfAtLeast50(),
    ...overrides,
  }
}

describe('公告版静态清单', () => {
  it('来源版本锁定为公告 2026-12-01 版', () => {
    expect(FDE_SOURCE_REVISION).toBe('announcement-2026-12-01')
  })

  it('5 个域逐字且 key 固定', () => {
    expect(FDE_DOMAINS).toEqual([
      { key: 'service', name: '工程服务能力' },
      { key: 'organization', name: '组织人才能力' },
      { key: 'asset', name: '资产工具能力' },
      { key: 'governance', name: '治理保障能力' },
      { key: 'customer', name: '客户服务运营' },
    ])
  })

  it('18 个能力项 key 与名称逐字', () => {
    expect(FDE_ITEMS).toHaveLength(18)
    expect(FDE_ITEMS.map((item) => [item.key, item.name])).toEqual([
      ['scenario_value', '场景识别与价值定义'],
      ['process_design', '流程重塑与方案设计'],
      ['prototype_validation', '快速原型与关键验证'],
      ['data_semantics', '数据治理与语义工程'],
      ['capability_integration', '能力构建与系统集成'],
      ['eval_release', '评测验证与交付上线'],
      ['org_strategy', '组织定位与战略实施'],
      ['role_performance', '岗位能力与绩效考核'],
      ['talent_pipeline', '人才规划与梯队建设'],
      ['asset_reuse', '资产沉淀与能力复用'],
      ['dev_toolchain', '研发与编排工具链'],
      ['env_compat', '跨环境兼容与适配'],
      ['project_quality', '项目管理与质量管控'],
      ['resource_cost', '资源配置与成本管控'],
      ['security_ai_gov', '安全合规与AI治理'],
      ['customer_ops', '客户经营与项目运营'],
      ['product_iteration', '产品迭代与服务优化'],
      ['value_measurement', '价值度量与效能分析'],
    ])
  })

  it('能力项按域归位且无未知域', () => {
    const domainKeys = FDE_DOMAINS.map((domain) => domain.key)
    for (const item of FDE_ITEMS) {
      expect(domainKeys).toContain(item.domain)
    }
    const keysOf = (domain: string) => FDE_ITEMS.filter((item) => item.domain === domain).map((item) => item.key)
    expect(keysOf('service')).toEqual([
      'scenario_value',
      'process_design',
      'prototype_validation',
      'data_semantics',
      'capability_integration',
      'eval_release',
    ])
    expect(keysOf('organization')).toEqual(['org_strategy', 'role_performance', 'talent_pipeline'])
    expect(keysOf('asset')).toEqual(['asset_reuse', 'dev_toolchain', 'env_compat'])
    expect(keysOf('governance')).toEqual(['project_quality', 'resource_cost', 'security_ai_gov'])
    expect(keysOf('customer')).toEqual(['customer_ops', 'product_iteration', 'value_measurement'])
  })

  it('L1-L5 名称与公告定义逐字，关键词齐备', () => {
    expect(FDE_LEVELS.map((level) => level.level)).toEqual([1, 2, 3, 4, 5])
    expect(FDE_LEVELS.map((level) => level.name)).toEqual([
      '基础试点级',
      '规范交付级',
      '卓越服务级',
      '精益运营级',
      '智能引领级',
    ])
    expect(FDE_LEVELS.map((level) => level.definition)).toEqual([
      '企业能够针对边界明确的业务问题开展需求探索、方案构建和应用验证，形成可检查的交付结果，交付主要依赖项目成员经验；',
      '企业将已验证经验转化为可重复执行的方法，交付结果具有基本一致性；',
      '企业形成组织级、可复用的交付方法和质量控制能力，支持跨团队、跨项目复用；',
      '企业能够基于交付和运行数据解释不同业务条件下的效果差异，实施差异化配置与精细化运营；',
      '企业将智能化技术、行业知识与工程实践融合，形成经实际应用验证、可被外部组织持续采用的新型交付模式。',
    ])
    const keywords = ['试点', '可重复', '组织级', '数据', '外部组织']
    FDE_LEVELS.forEach((level, index) => {
      expect(`${level.name}${level.definition}`).toContain(keywords[index])
    })
  })
})

describe('parseEvidenceRef 四类引用', () => {
  it('task / outcome / eval / evidence 各解析为稳定形状', () => {
    expect(parseEvidenceRef('task:t1')).toEqual({ kind: 'task', taskId: 't1' })
    expect(parseEvidenceRef('outcome:o1')).toEqual({ kind: 'outcome', outcomeId: 'o1' })
    expect(parseEvidenceRef('eval:e1')).toEqual({ kind: 'eval', evalId: 'e1' })
    expect(parseEvidenceRef('evidence:t1:ev1')).toEqual({ kind: 'evidence', taskId: 't1', evidenceId: 'ev1' })
  })

  it('裸 URL、未知前缀、段数不符、空 id、空白 id 与非字符串一律 null', () => {
    const invalid: unknown[] = [
      '',
      'https://example.com',
      'file:t1',
      'task:',
      'task:t1:extra',
      'outcome:o1:extra',
      'eval:',
      'evidence:t1',
      'evidence:t1:',
      'evidence::ev1',
      'evidence:t1:ev1:extra',
      'task:t 1',
      ' task:t1',
      'task:t1 ',
      42,
      null,
      undefined,
      {},
      ['task:t1'],
    ]
    for (const ref of invalid) {
      expect(parseEvidenceRef(ref), String(ref)).toBeNull()
    }
  })
})

describe('validateAssessmentInput 覆盖与证据下限', () => {
  it('18 项各一条合法引用、理由达标、等级为 null 时无 problem', () => {
    expect(validateAssessmentInput(validInput())).toEqual({ problems: [] })
  })

  it('缺项点名到具体 itemKey', () => {
    const input = validInput()
    input.itemEvidence = input.itemEvidence.filter((item) => item.itemKey !== 'scenario_value')
    const { problems } = validateAssessmentInput(input)
    expect(problems).toContain('缺少能力项证据：scenario_value')
    expect(problems).toHaveLength(1)
  })

  it('重复 itemKey 点名拒绝，且不影响覆盖判定', () => {
    const input = validInput()
    input.itemEvidence = [...input.itemEvidence, { itemKey: 'scenario_value', refs: ['task:dup'] }]
    const { problems } = validateAssessmentInput(input)
    expect(problems).toContain('能力项证据重复：scenario_value')
    expect(problems.some((problem) => problem.startsWith('缺少能力项证据：'))).toBe(false)
  })

  it('未知 itemKey 点名拒绝', () => {
    const input = validInput()
    input.itemEvidence = input.itemEvidence.map((item) =>
      item.itemKey === 'process_design' ? { itemKey: 'unknown_item', refs: item.refs } : item,
    )
    const { problems } = validateAssessmentInput(input)
    expect(problems).toContain('未知能力项：unknown_item')
    expect(problems).toContain('缺少能力项证据：process_design')
  })

  it('空 refs 视为显式 missing，结构校验放行（等级前置另行判定）', () => {
    const input = validInput()
    input.itemEvidence = input.itemEvidence.map((item) =>
      item.itemKey === 'process_design' ? { itemKey: item.itemKey, refs: [] } : item,
    )
    expect(validateAssessmentInput(input).problems).toEqual([])
  })

  it('refs 不是数组时仍属结构错误', () => {
    const input = validInput()
    input.itemEvidence = input.itemEvidence.map((item) =>
      item.itemKey === 'process_design'
        ? ({ itemKey: item.itemKey, refs: 'https://example.com' } as unknown as typeof item)
        : item,
    )
    expect(validateAssessmentInput(input).problems).toContain('能力项 process_design 的 refs 必须是数组')
  })

  it('任一条引用不可解析即点名', () => {
    const input = validInput()
    input.itemEvidence = input.itemEvidence.map((item) =>
      item.itemKey === 'process_design' ? { itemKey: item.itemKey, refs: ['https://example.com'] } : item,
    )
    expect(validateAssessmentInput(input).problems).toContain(
      '能力项 process_design 的证据引用无法解析：https://example.com',
    )
  })

  it('rationale trim 后不足 50 字拒绝，恰好 50 字通过', () => {
    expect(validateAssessmentInput(validInput({ rationale: '太短' })).problems).toContain(
      'rationale 至少需要 50 个字符（当前 2）',
    )
    expect(validateAssessmentInput(validInput({ rationale: `  ${'字'.repeat(50)}  ` })).problems).toEqual([])
  })

  it('claimedLevel 只接受 1-5 整数或 null', () => {
    for (const claimedLevel of [0, 6, 2.5, '3', undefined] as unknown[]) {
      const { problems } = validateAssessmentInput(
        validInput({ claimedLevel: claimedLevel as FdeAssessmentInput['claimedLevel'] }),
      )
      expect(problems, String(claimedLevel)).toContain('claimedLevel 必须是 1-5 的整数或 null')
    }
    for (const claimedLevel of [1, 2, 3, 4] as const) {
      expect(validateAssessmentInput(validInput({ claimedLevel })).problems).toEqual([])
    }
  })

  it('输入结构异常时返回 problems 而不抛异常', () => {
    const malformed = [null, undefined, 42, {}, { itemEvidence: 'x' }, { itemEvidence: [null] }]
    for (const input of malformed) {
      expect(() => validateAssessmentInput(input as unknown as FdeAssessmentInput)).not.toThrow()
      expect(validateAssessmentInput(input as unknown as FdeAssessmentInput).problems.length).toBeGreaterThan(0)
    }
  })

  it('未提供 assessmentId 合法（由端点生成）', () => {
    expect(validateAssessmentInput(validInput()).problems).toEqual([])
  })

  it('assessmentId 合法形态放行：1-128 位字母/数字/点/下划线/连字符，trim 后匹配', () => {
    for (const assessmentId of [
      'fde-1',
      'FDE.Assessment_1-a',
      'a'.repeat(128),
      '  fde-trim-1  ',
      'fde-1\n',
    ]) {
      expect(validateAssessmentInput(validInput({ assessmentId })), JSON.stringify(assessmentId)).toEqual({
        problems: [],
      })
    }
  })

  it('assessmentId 非字符串/空白/超长/含非法字符一律点名', () => {
    const invalid: unknown[] = [
      123,
      '',
      '   ',
      ['fde-1'],
      null,
      'a'.repeat(129),
      '自评-1',
      'fde-\u0001bad',
      'fde/1',
      'fde 1',
    ]
    for (const assessmentId of invalid) {
      const { problems } = validateAssessmentInput(
        validInput({ assessmentId: assessmentId as unknown as string }),
      )
      expect(problems.length, JSON.stringify(assessmentId)).toBeGreaterThan(0)
      expect(problems.some((problem) => problem.includes('assessmentId')), JSON.stringify(assessmentId)).toBe(true)
    }
  })
})

describe('L5 外部采用口径单一事实源', () => {
  it('L5_EXTERNAL_ADOPTION_PROBLEM 为公告口径原句，derive 直接复用它', () => {
    expect(L5_EXTERNAL_ADOPTION_PROBLEM).toBe('L5 需要外部组织持续采用证据（artifactType=external-adoption）')
    const allAvailable = Object.fromEntries(FDE_ITEMS.map((item) => [item.key, 'available' as const]))
    const result = deriveLevelEligibility(validInput({ claimedLevel: 5 }), {
      evidenceStatusByKey: allAvailable,
    })
    expect(result.problems).toContain(L5_EXTERNAL_ADOPTION_PROBLEM)
  })
})

describe('deriveLevelEligibility 等级前置', () => {
  const allAvailable = (): Record<string, FdeEvidenceAvailability> =>
    Object.fromEntries(FDE_ITEMS.map((item) => [item.key, 'available' as const]))

  it('claimedLevel 为 null 时可保存差距记录', () => {
    expect(deriveLevelEligibility(validInput({ claimedLevel: null }), { evidenceStatusByKey: {} })).toEqual({
      eligible: true,
      problems: [],
    })
  })

  it('1-4 级要求 18 项全部 available，缺项点名', () => {
    expect(
      deriveLevelEligibility(validInput({ claimedLevel: 3 }), { evidenceStatusByKey: allAvailable() }),
    ).toEqual({ eligible: true, problems: [] })
    const oneMissing = { ...allAvailable(), scenario_value: 'missing' as const }
    const result = deriveLevelEligibility(validInput({ claimedLevel: 3 }), { evidenceStatusByKey: oneMissing })
    expect(result.eligible).toBe(false)
    expect(result.problems).toContain('能力项 scenario_value 证据状态为 missing，不满足等级申报前置')
    expect(result.problems).toHaveLength(1)
  })

  it('claimedLevel 非法时返回 eligible false', () => {
    const result = deriveLevelEligibility(validInput({ claimedLevel: 0 as never }), {
      evidenceStatusByKey: allAvailable(),
    })
    expect(result.eligible).toBe(false)
    expect(result.problems).toContain('claimedLevel 必须是 1-5 的整数或 null')
  })

  it('L5 缺外部采用证据时给出公告口径 problem（validate 只做结构校验）', () => {
    expect(validateAssessmentInput(validInput({ claimedLevel: 5 })).problems).toEqual([])
    const result = deriveLevelEligibility(validInput({ claimedLevel: 5 }), {
      evidenceStatusByKey: allAvailable(),
    })
    expect(result.eligible).toBe(false)
    expect(result.problems).toContain('L5 需要外部组织持续采用证据（artifactType=external-adoption）')
  })

  it('外部采用证据列表只有非 evidence 引用时仍拒绝', () => {
    const result = deriveLevelEligibility(validInput({ claimedLevel: 5 }), {
      evidenceStatusByKey: allAvailable(),
      externalAdoptionRefs: ['task:t1', 'https://example.com'],
    })
    expect(result.problems).toContain('L5 需要外部组织持续采用证据（artifactType=external-adoption）')
  })

  it('L5 全项可用且至少一条 evidence 引用时 eligible', () => {
    expect(
      deriveLevelEligibility(validInput({ claimedLevel: 5 }), {
        evidenceStatusByKey: allAvailable(),
        externalAdoptionRefs: ['task:t1', 'evidence:t1:ev1'],
      }),
    ).toEqual({ eligible: true, problems: [] })
  })

  it('L5 有外部采用证据但存在不可用项时仍拒绝', () => {
    const oneMissing = { ...allAvailable(), value_measurement: 'unavailable' as const }
    const result = deriveLevelEligibility(validInput({ claimedLevel: 5 }), {
      evidenceStatusByKey: oneMissing,
      externalAdoptionRefs: ['evidence:t1:ev1'],
    })
    expect(result.eligible).toBe(false)
    expect(result.problems).toContain('能力项 value_measurement 证据状态为 unavailable，不满足等级申报前置')
  })

  it('L5 调用方不传 opts 时不抛异常且拒绝', () => {
    expect(() =>
      deriveLevelEligibility(validInput({ claimedLevel: 5 }), undefined as never),
    ).not.toThrow()
    const result = deriveLevelEligibility(validInput({ claimedLevel: 5 }), undefined as never)
    expect(result.eligible).toBe(false)
  })
})

describe('deriveEvidenceStatus 三态推导', () => {
  it('空数组视为 missing', () => {
    expect(deriveEvidenceStatus([])).toBe('missing')
  })

  it('全部 available 才是 available', () => {
    expect(deriveEvidenceStatus(['available', 'available'])).toBe('available')
  })

  it('任一 unavailable 优先于 missing', () => {
    expect(deriveEvidenceStatus(['available', 'unavailable', 'missing'])).toBe('unavailable')
  })

  it('其余组合（含全部 missing）为 missing', () => {
    expect(deriveEvidenceStatus(['available', 'missing'])).toBe('missing')
    expect(deriveEvidenceStatus(['missing'])).toBe('missing')
  })
})
