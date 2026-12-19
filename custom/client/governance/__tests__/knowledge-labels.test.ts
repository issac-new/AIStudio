// 知识线词表成对守门（2026-12-19 L055）：中英两组词条一一对应，且服务端每出一个枚举值
// （运行事实来源与关系边、健康度维度、新鲜度、规则类别）客户端都有名字——服务端加一种、
// 客户端漏一条即红，不让界面回落成裸枚举值。
import { describe, it, expect } from 'vitest'
import { knowledgeLabels } from '@/custom/governance/knowledge-labels'
// 服务端枚举清单走相对路径：客户端的 `@` 别名只指到 custom/client
import { RUNTIME_EDGE_KINDS, RUNTIME_SOURCE_IDS } from '../../../server/knowledge/runtime-facts'
import { AI_HEALTH_DIMENSION_IDS } from '../../../server/knowledge/ai-health'
import { CALIBRATION_FRESHNESS_VALUES } from '../../../server/knowledge/knowledge-calibration'
import { RULE_KINDS } from '../../../server/knowledge/rule-matrix'

const GROUPS = ['source', 'edge', 'dimension', 'freshness', 'ruleKind'] as const

describe('knowledgeLabels', () => {
  it('中英两组词条的键一一对应，且没有空名', () => {
    const zh = knowledgeLabels('zh-CN')
    const en = knowledgeLabels('en-US')
    for (const g of GROUPS) {
      expect(Object.keys(en[g]).sort(), g).toEqual(Object.keys(zh[g]).sort())
      expect(Object.keys(zh[g]).length, g).toBeGreaterThan(0)
      for (const [k, v] of Object.entries(zh[g])) expect(v.length, `zh.${g}.${k}`).toBeGreaterThan(0)
      for (const [k, v] of Object.entries(en[g])) expect(v.length, `en.${g}.${k}`).toBeGreaterThan(0)
    }
  })

  it('服务端每个枚举值都有中英文名：来源 6、关系边 7、健康度维度 5、新鲜度 5、规则类别 4', () => {
    // 值清单的数量钉住：清单被改短时这里先红
    expect(RUNTIME_SOURCE_IDS).toHaveLength(6)
    expect(RUNTIME_EDGE_KINDS).toHaveLength(7)
    expect(AI_HEALTH_DIMENSION_IDS).toHaveLength(5)
    expect(CALIBRATION_FRESHNESS_VALUES).toHaveLength(5)
    expect(RULE_KINDS).toHaveLength(4)
    const missing = (m: Record<string, string>, values: readonly string[]): string[] => values.filter((v) => !m[v])
    for (const locale of ['zh-CN', 'en-US']) {
      const labels = knowledgeLabels(locale)
      expect(missing(labels.source, RUNTIME_SOURCE_IDS), `${locale} source`).toEqual([])
      expect(missing(labels.edge, RUNTIME_EDGE_KINDS), `${locale} edge`).toEqual([])
      expect(missing(labels.dimension, AI_HEALTH_DIMENSION_IDS), `${locale} dimension`).toEqual([])
      expect(missing(labels.freshness, CALIBRATION_FRESHNESS_VALUES), `${locale} freshness`).toEqual([])
      expect(missing(labels.ruleKind, RULE_KINDS), `${locale} ruleKind`).toEqual([])
    }
  })

  it('语言判定：zh 起首算中文，其余算英文，缺省中文', () => {
    expect(knowledgeLabels('zh-CN').ruleKind.gate).toBe('门禁')
    expect(knowledgeLabels('zh').ruleKind.gate).toBe('门禁')
    expect(knowledgeLabels(undefined).ruleKind.gate).toBe('门禁')
    expect(knowledgeLabels('en-US').ruleKind.gate).toBe('Gates')
    expect(knowledgeLabels('fr').ruleKind.gate).toBe('Gates')
  })
})
