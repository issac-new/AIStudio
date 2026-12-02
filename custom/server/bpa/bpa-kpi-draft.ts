/**
 * BPA KPI → Outcome 合同度量草稿（2026-12-02 批一）。
 * BPA 仍是 KPI 正本：本模块只把可机读目标翻译成待人工确认的草稿，不写 Outcome、不补基线。
 * 纯函数约束：不读盘、不取时钟、不抛异常——坏数据返回失败码，HTTP 语义由路由决定。
 */
import type { BpaNode } from './bpa-types'

export interface KpiMeasureDraft {
  name: string
  definition: string
  unit: string
  operator: 'gte' | 'lte' | 'eq'
  baseline: null
  target: number
  sourceRef: string
}

export type KpiMeasureDraftFailureCode =
  | 'kpi_not_found'
  | 'kpi_ambiguous'
  | 'target_not_machine_readable'
  | 'unit_missing'
  | 'unit_mismatch'

export type KpiMeasureDraftResult =
  | { ok: true; measure: KpiMeasureDraft }
  | { ok: false; code: KpiMeasureDraftFailureCode; problem: string }

/** 目标串唯一可机读形态：比较符 + 数值 + 可选单位（% / 字母 / 中文）。 */
const TARGET_PATTERN = /^(≥|>=|≤|<=|=)\s*(-?\d+(?:\.\d+)?)\s*(%|[A-Za-z\u4e00-\u9fff]+)?$/

export function buildKpiMeasureDraft(node: BpaNode, kpiId: string): KpiMeasureDraftResult {
  const kpis = Array.isArray(node.kpis) ? node.kpis : []
  const hits = kpis.filter((k) => k?.name === kpiId)
  if (hits.length === 0) return { ok: false, code: 'kpi_not_found', problem: `KPI ${kpiId} 不存在` }
  if (hits.length > 1) return { ok: false, code: 'kpi_ambiguous', problem: `KPI ${kpiId} 重名，先消除歧义` }
  const kpi = hits[0]!
  // 存量 JSON 可能缺字段：非字符串按不可机读处理，不让纯函数抛异常
  const match = (typeof kpi.target === 'string' ? kpi.target.trim() : '').match(TARGET_PATTERN)
  if (!match) return { ok: false, code: 'target_not_machine_readable', problem: '目标须为比较符＋数值＋可选单位，其他文本请人工建模' }
  const declaredUnit = typeof kpi.unit === 'string' ? kpi.unit.trim() : ''
  const inlineUnit = match[3] || ''
  if (declaredUnit && inlineUnit && declaredUnit !== inlineUnit) {
    return { ok: false, code: 'unit_mismatch', problem: `目标单位 ${inlineUnit} 与登记单位 ${declaredUnit} 不一致` }
  }
  const unit = inlineUnit || declaredUnit
  if (!unit) return { ok: false, code: 'unit_missing', problem: 'KPI 未登记单位，不能猜测' }
  const operator = match[1] === '≥' || match[1] === '>=' ? 'gte' : match[1] === '≤' || match[1] === '<=' ? 'lte' : 'eq'
  return {
    ok: true,
    measure: {
      name: kpi.name,
      definition: `${node.name} / ${kpi.name}：${kpi.target}`,
      unit,
      operator,
      baseline: null,
      target: Number(match[2]),
      sourceRef: `bpa://${node.id}/kpis/${encodeURIComponent(kpi.name)}?version=${node.updatedAt}`,
    },
  }
}
