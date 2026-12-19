// overlay/custom/client/governance/autonomy-labels.ts
// 需求自主完成率读数的词表映射（2026-12-19 吸收 L056）：会话来源通道、通道类别与阶段的中英文名。
// 只在这个只读区块里用，不进 governanceMessages，按当前语言取；查不到的来源名回落到原值。
export type AutonomyLabelLocale = 'zh' | 'en'

const zh = {
  channel: {
    tui: '终端交互',
    desktop: '桌面端',
    cli: '命令行',
    acp: '接入端',
    local: '网关对话',
    cron: '定时任务',
    kanban: '看板',
    subagent: '子代理',
    tool: '工具',
    a2a: 'A2A',
    api_server: '接口服务',
    oneshot: '一次性运行',
    weixin: '微信',
    telegram: 'Telegram',
    matrix: 'Matrix',
    group_chat: '群聊',
  },
  channelClass: {
    human: '人在对话',
    automation: '自动化',
    ambiguous: '分不清',
    unknown: '来源会话找不到',
  },
  stage: {
    full: '全托管',
    half: '半托管',
    none: '未达半托管',
  },
}

const en: typeof zh = {
  channel: {
    tui: 'Terminal UI',
    desktop: 'Desktop',
    cli: 'Command line',
    acp: 'ACP client',
    local: 'Gateway chat',
    cron: 'Scheduled job',
    kanban: 'Kanban',
    subagent: 'Subagent',
    tool: 'Tool',
    a2a: 'A2A',
    api_server: 'API server',
    oneshot: 'One-shot run',
    weixin: 'WeChat',
    telegram: 'Telegram',
    matrix: 'Matrix',
    group_chat: 'Group chat',
  },
  channelClass: {
    human: 'Human in conversation',
    automation: 'Automation',
    ambiguous: 'Ambiguous',
    unknown: 'Session not found',
  },
  stage: {
    full: 'Fully managed',
    half: 'Semi-managed',
    none: 'Below semi-managed',
  },
}

export interface AutonomyLabels {
  channel: Record<string, string>
  channelClass: Record<string, string>
  stage: Record<string, string>
}

/**
 * 取当前语言的词表；语言判定与各区块的词条选择同口径（zh 起首算中文）。
 * `en: typeof zh` 在编译期就要求中英两侧每组词条一一对应。
 */
export function autonomyLabels(locale: string | undefined): AutonomyLabels {
  return (String(locale ?? 'zh').startsWith('zh') ? zh : en) as AutonomyLabels
}
