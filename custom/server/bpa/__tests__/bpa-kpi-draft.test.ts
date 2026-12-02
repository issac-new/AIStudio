// KPI 度量草稿守门（Task 2，2026-12-02）：纯函数、只依赖传入节点。
// 目标解析只认比较符＋数值＋可选单位；缺单位、单位冲突、重名与不可机读一律拒绝，不猜数。
import { describe, it, expect } from 'vitest'
import { buildKpiMeasureDraft } from '../bpa-kpi-draft'
import type { BpaKpi, BpaNode } from '../bpa-types'

function makeNode(partial: Partial<BpaNode> = {}): BpaNode {
  return {
    id: 'L3-01-01-01',
    name: '交付闭环',
    level: 3,
    parentId: 'L2-01-01',
    owner: 'p-1',
    updatedAt: 42,
    kpis: [{ name: '交付周期', target: '≤24', unit: 'h' }],
    ...partial,
  }
}

describe('buildKpiMeasureDraft（纯函数）', () => {
  it('≤24 配登记单位 h：草稿字段逐字，baseline 恒为 null', () => {
    expect(buildKpiMeasureDraft(makeNode(), '交付周期')).toEqual({
      ok: true,
      measure: {
        name: '交付周期',
        definition: '交付闭环 / 交付周期：≤24',
        unit: 'h',
        operator: 'lte',
        baseline: null,
        target: 24,
        sourceRef: 'bpa://L3-01-01-01/kpis/%E4%BA%A4%E4%BB%98%E5%91%A8%E6%9C%9F?version=42',
      },
    })
  })

  it('KPI 不存在：kpi_not_found 并带名称', () => {
    const result = buildKpiMeasureDraft(makeNode(), '不存在')
    expect(result).toMatchObject({ ok: false, code: 'kpi_not_found' })
    expect(result.ok === false && result.problem).toContain('不存在')
  })

  it('≥90% 无登记单位：从目标串取 % 且 operator=gte', () => {
    const node = makeNode({ kpis: [{ name: '一次通过率', target: '≥90%' }] })
    expect(buildKpiMeasureDraft(node, '一次通过率')).toMatchObject({
      ok: true,
      measure: { name: '一次通过率', unit: '%', operator: 'gte', target: 90, baseline: null },
    })
  })

  it('≤24h 目标串自带单位：unit=h，无需登记单位', () => {
    const node = makeNode({ kpis: [{ name: '交付周期', target: '≤24h' }] })
    expect(buildKpiMeasureDraft(node, '交付周期')).toMatchObject({
      ok: true,
      measure: { unit: 'h', operator: 'lte', target: 24 },
    })
  })

  it('≤24h 与登记单位 h 一致：正常出草稿（两处同单位不视为冲突）', () => {
    const node = makeNode({ kpis: [{ name: '交付周期', target: '≤24h', unit: 'h' }] })
    expect(buildKpiMeasureDraft(node, '交付周期')).toMatchObject({ ok: true, measure: { unit: 'h', target: 24 } })
  })

  it('尽快：target_not_machine_readable，不改写成猜测数值', () => {
    const node = makeNode({ kpis: [{ name: '响应速度', target: '尽快', unit: 'h' }] })
    expect(buildKpiMeasureDraft(node, '响应速度')).toMatchObject({
      ok: false,
      code: 'target_not_machine_readable',
      problem: '目标须为比较符＋数值＋可选单位，其他文本请人工建模',
    })
  })

  it('≤24 无任何单位：unit_missing（不补默认单位）', () => {
    const node = makeNode({ kpis: [{ name: '交付周期', target: '≤24' }] })
    expect(buildKpiMeasureDraft(node, '交付周期')).toMatchObject({
      ok: false,
      code: 'unit_missing',
      problem: 'KPI 未登记单位，不能猜测',
    })
  })

  it('同名 KPI 出现两次：kpi_ambiguous，不取第一条', () => {
    const node = makeNode({
      kpis: [
        { name: '交付周期', target: '≤24', unit: 'h' },
        { name: '交付周期', target: '≤48', unit: 'h' },
      ],
    })
    expect(buildKpiMeasureDraft(node, '交付周期')).toMatchObject({ ok: false, code: 'kpi_ambiguous' })
  })

  it('目标单位与登记单位不一致：unit_mismatch（h vs min；% vs 分）', () => {
    const hours = makeNode({ kpis: [{ name: '交付周期', target: '≤24h', unit: 'min' }] })
    expect(buildKpiMeasureDraft(hours, '交付周期')).toMatchObject({ ok: false, code: 'unit_mismatch' })
    const percent = makeNode({ kpis: [{ name: '一次通过率', target: '≥90%', unit: '分' }] })
    expect(buildKpiMeasureDraft(percent, '一次通过率')).toMatchObject({ ok: false, code: 'unit_mismatch' })
  })

  it('= 比较符映射为 eq', () => {
    const node = makeNode({ kpis: [{ name: '交付周期', target: '=24h' }] })
    expect(buildKpiMeasureDraft(node, '交付周期')).toMatchObject({ ok: true, measure: { operator: 'eq', target: 24, unit: 'h' } })
  })

  it('坏数据不抛异常：target 非字符串按不可机读处理', () => {
    const node = makeNode({ kpis: [{ name: '交付周期', target: undefined as unknown as string, unit: 'h' }] })
    expect(() => buildKpiMeasureDraft(node, '交付周期')).not.toThrow()
    expect(buildKpiMeasureDraft(node, '交付周期')).toMatchObject({ ok: false, code: 'target_not_machine_readable' })
  })

  it('kpis 数组含坏条目：跳过而不抛异常，仍能命中同名 KPI', () => {
    const node = makeNode({
      kpis: [null as unknown as BpaKpi, { name: '交付周期', target: '≤24', unit: 'h' }],
    })
    expect(() => buildKpiMeasureDraft(node, '交付周期')).not.toThrow()
    expect(buildKpiMeasureDraft(node, '交付周期')).toMatchObject({ ok: true, measure: { unit: 'h', target: 24 } })
  })
})
