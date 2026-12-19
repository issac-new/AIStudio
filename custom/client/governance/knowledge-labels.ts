// overlay/custom/client/governance/knowledge-labels.ts
// 知识线读数的词表映射（2026-12-19 吸收 L055）：来源名、关系边类型、健康度维度与新鲜度
// 的中英文名。映射条目多且只在这几个只读区块里用，不进 governanceMessages，按当前语言取。
export type KnowledgeLabelLocale = 'zh' | 'en'

const zh = {
  source: {
    'tool-exec-audit': '工具执行审计',
    'execution-records': '编码运行记录',
    'run-outcomes': '运行结果',
    'gate-runs': '门禁运行记录',
    'gate-deny': '门禁拒绝',
    'gate-audit': '门禁审计',
  },
  edge: {
    'tool-call': '工具调用',
    'coding-run': '编码运行',
    'run-outcome': '运行结果',
    'gate-run': '门禁运行',
    'gate-verdict': '门禁裁决',
    'gate-deny': '门禁拒绝',
    'gate-audit': '门禁审计',
  },
  dimension: {
    size: '体量',
    navigable: '可定位',
    testProximity: '测试贴近',
    fanOut: '扇出',
    headerComment: '头注',
  },
  freshness: {
    fresh: '新鲜',
    stale: '过期',
    drifted: '成文后变更',
    'consulted-then-changed': '查阅后变更',
    unknown: '未知',
  },
  ruleKind: {
    gate: '门禁',
    sunset: '机制退役条件',
    'regression-axis': '回归轴',
    'feature-flag': '功能开关',
  },
}

const en: typeof zh = {
  source: {
    'tool-exec-audit': 'Tool execution audit',
    'execution-records': 'Coding run records',
    'run-outcomes': 'Run outcomes',
    'gate-runs': 'Gate runs',
    'gate-deny': 'Gate denials',
    'gate-audit': 'Gate audit',
  },
  edge: {
    'tool-call': 'tool call',
    'coding-run': 'coding run',
    'run-outcome': 'run outcome',
    'gate-run': 'gate run',
    'gate-verdict': 'gate verdict',
    'gate-deny': 'gate denial',
    'gate-audit': 'gate audit',
  },
  dimension: {
    size: 'Size',
    navigable: 'Navigable',
    testProximity: 'Test proximity',
    fanOut: 'Fan-out',
    headerComment: 'Header comment',
  },
  freshness: {
    fresh: 'Fresh',
    stale: 'Stale',
    drifted: 'Changed after authoring',
    'consulted-then-changed': 'Changed after consulted',
    unknown: 'Unknown',
  },
  ruleKind: {
    gate: 'Gates',
    sunset: 'Retirement conditions',
    'regression-axis': 'Regression axes',
    'feature-flag': 'Feature flags',
  },
}

export interface KnowledgeLabels {
  source: Record<string, string>
  edge: Record<string, string>
  dimension: Record<string, string>
  freshness: Record<string, string>
  ruleKind: Record<string, string>
}

/**
 * 取当前语言的词表；语言判定与各区块的词条选择同口径（zh 起首算中文）。
 * zh 不做类型放宽：`en: typeof zh` 在编译期就要求中英两侧每组词条一一对应；
 * 对外按 Record<string, string> 给出，查不到的键由调用方回落到原值。
 */
export function knowledgeLabels(locale: string | undefined): KnowledgeLabels {
  return (String(locale ?? 'zh').startsWith('zh') ? zh : en) as KnowledgeLabels
}
