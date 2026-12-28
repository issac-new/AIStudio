// custom/server/harness/decision-rights.ts
// 判断权地图（2026-12-19 吸收 L054：高勇《AI 时代，组织该围绕什么重新设计》「判断权地图」收缩吸收）。
// 只读：按执法门（toolpipeline/enforce-gate.ts evaluateEnforcement）的判定顺序，把分散在各机制的
// 「这类判断由谁做、边界在哪、超出边界怎样上报、出了问题谁负责」汇成一张表。
// 行全部取自既有判定函数与配置（权限模式矩阵、自治阶梯、工具策略、身份册、托管设置），不新造
// 判断权配置——另立一份就是第二事实源，会和执法门实际怎么判漂开。执法门不查的机制不进地图
// （执行契约四挡判定器没有运行时消费方）。源缺席按节标 available:false 并写明原因，不猜。
// 文案随语言返回（2026-12-19 L054 后续批，规格 2026-12-19-harness-readmodels-locale.md）：读模型自己写的
// 文字收在下方 zhText / enText 两张表里；数据自带的文字（规则名、身份名、责任人、阶梯目标、风险档、
// 停手条件、路径、别的模块的错误原文）不进表，按录入时的语言原样进回包。

import type { ManagedSettings } from '../managedsettings/managed-settings'
import { incomingDelegationToolAllowlists, type AgentIdentity } from '../agentidentity/agent-identity'
import type { PolicySnapshot, ToolPolicyRuleMatch } from '../toolpolicy/tool-policy'
import type { AutonomyLadderEntry } from '../autonomyladder/autonomy-ladder'
import { SESSION_PERMISSION_MODES } from '../permmodes/session-mode-store'
import { modeDecision, type PermissionMode, type ToolCategory } from '../permmodes/permission-modes'
import { tierFromAl } from '../autonomygov/rules'
import { APPROVAL_CLASS_RULES, IDENTITY_LEDGER_FAIL_OPEN_ENV } from '../toolpipeline/enforce-gate'
import { listLadder } from '../autonomyladder/autonomy-ladder'
import { listIdentities } from '../agentidentity/agent-identity'
import { loadManagedSettings } from '../managedsettings/managed-settings'
import { loadPolicySnapshot } from '../toolpolicy/policy-store'
import { masterSwitchOn } from '../toolpipeline/enforce-gate'
import { enCount, type ReadModelLocale } from './read-model-locale'

/** 谁来做：human=必须人审；agent=智能体自行；policy=策略或组织硬性规定。 */
export type DecisionDecider = 'human' | 'agent' | 'policy'

/** 读模型自己的文案用哪种语言：与判断负载读数共用一个类型（read-model-locale.ts），只有中文与英文。 */
export type DecisionRightsLocale = ReadModelLocale

export interface DecisionRightRow {
  /** 节内稳定键 */
  id: string
  /** 判断对象 */
  subject: string
  decider: DecisionDecider
  /** 判定词（各节自有词表） */
  decision: string
  /** 边界 */
  boundary?: string
  /** 超出边界怎样上报 */
  escalation?: string
  /** 出了问题由谁负责 */
  owner?: string
  /** 这一行解释的执法规则编号（对得上决策账里的 rule） */
  rules: string[]
  /** 当前是否参与判定；未标表示不区分 */
  active?: boolean
}

export interface DecisionRightsSection {
  id: string
  /** 执法门里的判定次序（越小越先判）；不在执法门里的节为 null */
  order: number | null
  available: boolean
  /** 源读取失败的说明 */
  problem?: string
  /** 源在位但没有可列的行时的说明 */
  note?: string
  source: string
  rows: DecisionRightRow[]
}

export interface DecisionRightsReport {
  /** 至少有一节给出行 */
  available: boolean
  generatedAt: number
  enforceOn: boolean
  /** 可走审批桥的「需人审」规则（APPROVAL_CLASS_RULES 的只读快照） */
  approvalClassRules: string[]
  sections: DecisionRightsSection[]
}

export interface DecisionRightsInput {
  now: number
  enforceOn: boolean
  managed: ManagedSettings | null
  identities: AgentIdentity[]
  policy: PolicySnapshot | null
  ladder: AutonomyLadderEntry[]
  /** 全局权限档（HERMES_TOOL_ENFORCE_MODE）；会话档按档案存取，地图不列 */
  globalMode: PermissionMode | null
  env: Record<string, string | undefined>
  /** 采集时读取失败的来源（managed / identities / policy / ladder）与说明 */
  problems?: Record<string, string>
  /** 文案语言；不给按中文 */
  locale?: DecisionRightsLocale
}

/**
 * 地图解释到的执法规则编号全集，与 enforce-gate.ts 的 EnforceRule 联合一一对应。
 * 守门测试按源码双向核对：这里多出的是悬空引用，联合里多出的是地图漏画。
 */
export const DECISION_RIGHTS_RULE_IDS: readonly string[] = [
  'master-off',
  'managed-deny',
  'mcp-unknown',
  'sandbox-path',
  'sandbox-terminal-unavailable',
  'identity-tool-denied',
  'identity-pass',
  'sandbox-network',
  'budget-exceeded',
  'budget-policy-unavailable',
  'identity-ledger-unavailable',
  'policy-error',
  'policy-deny',
  'policy-strict-default',
  'policy-require-approval',
  'policy-allow',
  'policy-pass',
  'proactivity-inform-only',
  'proactivity-draft-cap',
  'proactivity-goal-drift',
  'no-config',
  'strict-deny',
  'ladder-insight-readonly',
  'ladder-risk-cap',
  'ladder-approval-point',
  'ladder-pass',
  'mode-off',
  'mode-needs-approval',
  'mode-pass',
  'approval-passed',
]

/** 英文名词按数量变形在 read-model-locale.ts（enCount），与判断负载读数共用。 */

/**
 * 读模型自己的文案，按节分组；带参数的句子是函数（调用方先用 listSep 把名单拼成一个串再传进来）。
 * 中文表是事实源：英文表与它同一个类型，缺键或多键编译不过；守门测试再按运行时核对两张表键集合相等。
 * 行里的判定词（on / deny / pass …）是给客户端按编号翻译用的，不进表。
 */
const zhText = {
  /** 名单分隔与分句分隔 */
  listSep: '、',
  clauseSep: '；',
  /** 权限档、工具类别、协作圈三组枚举的显示名 */
  labels: {
    mode: {
      readonly: '只读',
      plan: '计划',
      default: '默认（改动前询问）',
      acceptEdits: '接受编辑',
      dontAsk: '不询问',
      auto: '自动',
      bypassPermissions: '绕过审批',
    } satisfies Record<PermissionMode, string>,
    category: { read: '读类', write: '写类', exec: '执行类', network: '网络类' } satisfies Record<ToolCategory, string>,
    tier: { human: '人类圈', collab: '协作圈', auto: '自主圈' } satisfies Record<ReturnType<typeof tierFromAl>, string>,
  },
  master: {
    source: 'enforce-gate.ts toolEnforceOn；部署侧 managed-settings.json 可锁定',
    subject: '工具执法总闸',
    boundaryLocked: (on: boolean) => `部署侧锁定为${on ? '开' : '关'}，环境变量改不动`,
    boundaryDefault: '缺省开；HERMES_TOOL_ENFORCE=0 关闭',
    escalationLocked: '改部署侧托管配置',
    escalationDefault: '设 HERMES_TOOL_ENFORCE',
  },
  managed: {
    source: 'managedsettings；执法门策略链 -1，先于一切',
    note: '未配置组织托管禁用面',
    subject: (pattern: string) => `托管禁用 ${pattern}`,
    boundary: '组织托管配置，先于硬边界与部署侧策略判定',
    escalation: '只能改托管配置；用户与项目级配置不可放宽；不可经审批放行',
    owner: '组织',
  },
  hardBoundaries: {
    source: 'enforce-gate.ts；均不可经审批放行',
    mcpUnknown: {
      subject: '判不出类别的 MCP 工具',
      boundary: '动词启发式判不出读、写、执行类别的 MCP 工具，平台无法评估其风险面',
      escalation: '为该连接器登记动词映射，或改用已登记的治理工具',
    },
    sandboxPath: {
      subject: '文件路径超出沙箱根',
      boundaryActive: (roots: string) => `沙箱根：${roots}`,
      boundaryInactive: '未配置沙箱根（HERMES_TOOL_SANDBOX_ROOTS），本条不判',
      escalation: '改到允许目录，或修正沙箱根配置',
    },
    terminal: {
      subject: '沙箱模式下没有系统级隔离证明的终端执行',
      boundaryActive: (proof: string) => `配置了沙箱根时，终端执行须有系统级隔离证明（HERMES_TOOL_OS_SANDBOX_PROOF 当前${proof ? `为 ${proof}` : '未声明'}）`,
      boundaryInactive: '未配置沙箱根，本条不判',
      escalation: '把运行时放进真实的系统级隔离，或声明证明',
    },
  },
  identity: {
    source: 'agentidentity 工具白名单与收到的委托；执法门策略链 0',
    note: '没有身份声明工具白名单（未登记不等于已治理）',
    subject: (name: string) => `身份白名单 ${name}`,
    // 收到的委托范围才约束这个身份；它授出的清单不显示成对自己的约束（吸收总账 P284）
    boundary: (count: number, received: number, bound: boolean) => [
      count ? `工具白名单 ${count} 项` : '',
      received ? `收到委托范围 ${received} 项（受托期间与自身白名单取交集）` : '',
      bound ? '' : '未绑定运行档案，本行暂不生效',
    ].filter(Boolean).join('；'),
    escalation: '清单外的调用被拒：登记该工具，或由属主调整白名单；收到的委托范围由委托方调整或撤销',
    summary: {
      subject: '身份白名单总览',
      decision: (count: number) => `${count} 个身份声明了清单`,
      boundary: '清单内的调用继续走后面的策略、阶梯与权限档',
    },
    ledger: {
      subject: '身份台账可读性',
      boundaryClosed: '台账文件损坏或不可读时默认拒绝工具调用',
      boundaryOpen: (envName: string) => `台账不可读时放行并留痕（${envName}=1，仅修复期间临时使用）`,
      escalation: '修复或恢复 agent-identity 的 identities.json',
    },
  },
  network: {
    source: 'HERMES_BROWSER_ALLOWLIST / HERMES_BROWSER_DENYLIST；执法门策略链 0 之后',
    // 名单未配置时带目标地址的放行照常进行，执法门只在决策账条目上带一条提示（规格 2026-12-19-browser-network-unconfigured-advisory.md）。
    note: '白名单与黑名单都未配置：浏览器目标不受域名限制；带目标地址的放行照常进行，决策账条目上带一条提示',
    allow: {
      subject: '浏览器目标域名白名单',
      boundary: (domains: string) => `只放行：${domains}`,
      escalation: '把域名加进白名单；不可经审批放行',
    },
    deny: {
      subject: '浏览器目标域名黑名单',
      boundary: (domains: string) => `拒绝：${domains}`,
      escalation: '把域名移出黑名单；不可经审批放行',
    },
  },
  budget: {
    source: 'HERMES_BUDGET_ENFORCE；tokenbudget 策略',
    subject: '当日预算耗尽',
    boundaryOn: '预算策略动作为 block 时拒绝；预算策略文件损坏时 strict 拒绝，默认模式放行并照记一条放行决策',
    boundaryOff: '未开预算执法（HERMES_BUDGET_ENFORCE），本条不判',
    escalation: '等次日额度，或调整预算策略',
  },
  policy: {
    source: 'toolpolicy 声明式工具策略；执法门策略链 0.5',
    sourceBuiltin: '仓内默认策略包 config/default-tool-policies.json（部署侧未保存策略时生效）',
    sourceFile: (file: string) => `部署侧策略文件 ${file}`,
    note: '未配置工具策略',
    problemFallback: '策略文件不可用',
    subjectDefault: '未命中任何规则的工具',
    boundaryStrict: 'strict 模式默认拒绝',
    boundaryPermissive: 'permissive 模式：未命中不拦，继续走阶梯与权限档',
    escalationStrict: '为该工具加放行规则，或改模式',
    escalationAllow: '命中后仍继续走阶梯与权限档（策略只收紧不放宽）',
    escalationRequireApproval: '批准后重试即放行（一单一执行）',
    escalationDeny: '不可经审批放行；改策略规则',
    subjectBroken: '策略文件损坏或校验失败',
    boundaryBroken: '按损坏处理并拒绝，不静默放行',
    escalationBroken: '修正策略文件',
    match: {
      tools: (names: string) => `工具 ${names}`,
      categories: (labels: string) => `类别 ${labels}`,
      users: (ids: string) => `用户 ${ids}`,
      profiles: (names: string) => `档案 ${names}`,
      argPattern: (pattern: string) => `参数匹配 /${pattern}/`,
      any: '不限（全部工具调用）',
    },
  },
  proactivity: {
    source: 'proactivity 两轴策略；HERMES_PROACTIVITY_ENFORCE（缺省关）',
    informOnly: {
      subject: '两轴 L5（推断目标）下的非观察类工具',
      boundary: '只告知不执行',
      escalation: '不可经审批放行',
    },
    goalDrift: {
      subject: '目标漂移防线（目标过期或未确认）',
      boundary: '压回起草',
      escalation: '先在目标对齐台账重新确认目标；审批单不可豁免',
    },
    draftCap: {
      subject: 'L4 无目标契约时的起草上限',
      boundary: '无目标契约的上限起草',
      escalation: '走审批（人核后放行），或补目标契约',
    },
  },
  ladder: {
    source: 'autonomyladder；阶梯在位时优先于会话档与全局档',
    note: '未配置自治阶梯',
    subject: (target: string) => `自治阶梯 ${target}`,
    boundaryInsight: '只读类工具放行，其余工具拒绝，由人执行',
    boundaryCapped: (maxRiskTier: string) => `风险上限 ${maxRiskTier}，超出的调用拒绝`,
    escalationInsight: '调阶梯档位',
    escalationAssist: (points: string) => `人工确认点：${points}`,
    escalationAssistNone: '人工确认点：（未列）',
    escalationAuto: '例外与预算触顶才停',
  },
  modes: {
    source: 'permmodes 七档矩阵；阶梯在位时阶梯优先；会话档按档案存取，地图只标全局档',
    noConfig: {
      subject: '既没有阶梯也没有权限档',
      boundary: '执法门不判，也不记为执法；开了 strict 且没有策略与身份白名单时直接拒',
      escalation: '配置阶梯、会话档或全局档',
    },
    restricted: {
      subject: (mode: string, category: string) => `权限档 ${mode} · ${category}工具`,
      boundaryAsk: '该档下这一类工具先停下等人审',
      boundaryDeny: '该档不放行这一类工具',
      escalationAsk: '走审批流后重试，或下调该档案的会话档',
      escalationDeny: '不可经审批放行；换档',
    },
    pass: {
      subject: (mode: string) => `权限档 ${mode} · 直接放行`,
      boundary: (categories: string) => `直接放行：${categories}`,
      boundaryNone: '该档没有直接放行的类别',
    },
  },
  bridge: {
    source: 'enforce-gate.ts APPROVAL_CLASS_RULES 与 applyApprovalBridge',
    subject: '已批准的批单（一次性）',
    boundary: '同一次调用、批单在案且未消费；只承接需人审规则的拒绝，硬边界不经批单',
    escalation: '批单被否决：调整方案或降档后重试',
  },
  cards: {
    source: 'agentidentity 责任卡；不进执法门，只回答谁负责、怎样上报',
    note: '没有身份登记责任卡',
    noLevel: '未声明协作等级',
    decision: (level: number, tier: string) => `协作等级 AL${level}（${tier}）`,
    riskTier: (tier: string) => `风险档 ${tier}`,
    pauseConditions: (conditions: string) => `；停手条件：${conditions}`,
    outOfScope: (items: string) => `；不做：${items}`,
    escalationNone: '未列上报路径',
  },
  /** readDecisionRights 里五个来源的读取失败前缀；冒号后拼的是错误原文 */
  problems: {
    managed: (message: string) => `托管配置读取失败：${message}`,
    identities: (message: string) => `身份册读取失败：${message}`,
    policy: (message: string) => `工具策略读取失败：${message}`,
    ladder: (message: string) => `自治阶梯读取失败：${message}`,
    master: (message: string) => `总闸读取失败：${message}`,
  },
}
type DecisionRightsText = typeof zhText

const enText: DecisionRightsText = {
  listSep: ', ',
  clauseSep: '; ',
  labels: {
    mode: {
      readonly: 'read-only',
      plan: 'plan',
      default: 'default (ask before changes)',
      acceptEdits: 'accept edits',
      dontAsk: "don't ask",
      auto: 'auto',
      bypassPermissions: 'bypass approvals',
    },
    category: { read: 'read', write: 'write', exec: 'exec', network: 'network' },
    tier: { human: 'human circle', collab: 'collaboration circle', auto: 'autonomy circle' },
  },
  master: {
    source: 'enforce-gate.ts toolEnforceOn; the deployment-side managed-settings.json can lock it',
    subject: 'Tool enforcement master switch',
    boundaryLocked: (on) => `Locked ${on ? 'on' : 'off'} by the deployment-side managed settings; the environment variable cannot change it`,
    boundaryDefault: 'On by default; set HERMES_TOOL_ENFORCE=0 to turn it off',
    escalationLocked: 'Change the deployment-side managed settings',
    escalationDefault: 'Set HERMES_TOOL_ENFORCE',
  },
  managed: {
    source: 'managedsettings; enforcement gate policy chain -1, before everything else',
    note: 'No organization-managed denials are configured',
    subject: (pattern) => `Organization-managed denial: ${pattern}`,
    boundary: 'Set by organization-managed settings; evaluated before the hard boundaries and the deployment-side policy',
    escalation: 'Only the managed settings can be changed; user-level and project-level settings cannot relax it; approval cannot override this rule',
    owner: 'Organization',
  },
  hardBoundaries: {
    source: 'enforce-gate.ts; approval cannot override any of them',
    mcpUnknown: {
      subject: 'MCP tool whose category cannot be determined',
      boundary: 'The verb heuristic cannot classify the MCP tool as read, write or exec, so the platform cannot assess its risk surface',
      escalation: 'Register a verb mapping for this connector, or switch to a registered governed tool',
    },
    sandboxPath: {
      subject: 'File path outside the sandbox roots',
      boundaryActive: (roots) => `Sandbox roots: ${roots}`,
      boundaryInactive: 'No sandbox roots configured (HERMES_TOOL_SANDBOX_ROOTS); this rule is not evaluated',
      escalation: 'Move to an allowed directory, or fix the sandbox roots configuration',
    },
    terminal: {
      subject: 'Terminal execution without OS-level isolation proof in sandbox mode',
      boundaryActive: (proof) => `With sandbox roots configured, terminal execution requires OS-level isolation proof (HERMES_TOOL_OS_SANDBOX_PROOF currently ${proof ? `set to ${proof}` : 'not declared'})`,
      boundaryInactive: 'No sandbox roots configured; this rule is not evaluated',
      escalation: 'Run the runtime inside real OS-level isolation, or declare the proof',
    },
  },
  identity: {
    source: 'agentidentity tool allowlists and received delegations; enforcement gate policy chain 0',
    note: 'No identity declares a tool allowlist (not registered does not mean governed)',
    subject: (name) => `Identity allowlist: ${name}`,
    // 半角标点：英文文案守门不许出现中文与全角标点
    boundary: (count, received, bound) => [
      count ? `Tool allowlist of ${enCount(count, 'entry', 'entries')}` : '',
      received ? `received delegation scope of ${enCount(received, 'entry', 'entries')} (intersected with the allowlist while the delegation is active)` : '',
      bound ? '' : 'no runtime profile bound, so this row is not in effect',
    ].filter(Boolean).join('; '),
    escalation: 'Calls outside the list are denied: register the tool, or have the owner adjust the allowlist; a received delegation scope is changed or revoked by its grantor',
    summary: {
      subject: 'Identity allowlist overview',
      decision: (count) => `${enCount(count, 'identity', 'identities')} ${count === 1 ? 'declares' : 'declare'} an allowlist`,
      boundary: 'Calls inside the list continue to the policy, the ladder and the permission mode',
    },
    ledger: {
      subject: 'Identity ledger readability',
      boundaryClosed: 'Tool calls are denied by default when the ledger file is corrupt or unreadable',
      boundaryOpen: (envName) => `An unreadable ledger allows calls and leaves a trace (${envName}=1; temporary, only while repairing)`,
      escalation: 'Repair or restore agent-identity identities.json',
    },
  },
  network: {
    source: 'HERMES_BROWSER_ALLOWLIST / HERMES_BROWSER_DENYLIST; after enforcement gate policy chain 0',
    note: 'Neither the allowlist nor the denylist is configured: browser targets are not restricted by domain; calls that carry a target address are allowed as usual and their decision ledger entries carry an advisory note',
    allow: {
      subject: 'Browser target domain allowlist',
      boundary: (domains) => `Only these are allowed: ${domains}`,
      escalation: 'Add the domain to the allowlist; approval cannot override this rule',
    },
    deny: {
      subject: 'Browser target domain denylist',
      boundary: (domains) => `Denied: ${domains}`,
      escalation: 'Remove the domain from the denylist; approval cannot override this rule',
    },
  },
  budget: {
    source: 'HERMES_BUDGET_ENFORCE; tokenbudget policy',
    subject: 'Daily budget exhausted',
    boundaryOn: 'Denied when the budget policy action is block; when the budget policy file is corrupt, strict mode denies and the default mode allows the call and still records an allow decision',
    boundaryOff: 'Budget enforcement is off (HERMES_BUDGET_ENFORCE); this rule is not evaluated',
    escalation: "Wait for the next day's quota, or adjust the budget policy",
  },
  policy: {
    source: 'toolpolicy declarative tool policy; enforcement gate policy chain 0.5',
    sourceBuiltin: 'Built-in default policy pack config/default-tool-policies.json (in effect when no policy is saved on the deployment side)',
    sourceFile: (file) => `Deployment-side policy file ${file}`,
    note: 'No tool policy is configured',
    problemFallback: 'Policy file unavailable',
    subjectDefault: 'Tool that matches no rule',
    boundaryStrict: 'strict mode denies by default',
    boundaryPermissive: 'permissive mode: an unmatched call is not blocked and goes on to the ladder and the permission mode',
    escalationStrict: 'Add an allow rule for the tool, or change the mode',
    escalationAllow: 'A matched call still goes on to the ladder and the permission mode (policy only tightens, never relaxes)',
    escalationRequireApproval: 'A retry after approval is allowed (one ticket, one execution)',
    escalationDeny: 'Approval cannot override this rule; change the policy rule',
    subjectBroken: 'Policy file corrupt or failed validation',
    boundaryBroken: 'Treated as corrupt and denied; never silently allowed',
    escalationBroken: 'Fix the policy file',
    match: {
      tools: (names) => `Tools: ${names}`,
      categories: (labels) => `Categories: ${labels}`,
      users: (ids) => `Users: ${ids}`,
      profiles: (names) => `Profiles: ${names}`,
      argPattern: (pattern) => `Arguments match /${pattern}/`,
      any: 'Unrestricted (all tool calls)',
    },
  },
  proactivity: {
    source: 'proactivity two-axis policy; HERMES_PROACTIVITY_ENFORCE (off by default)',
    informOnly: {
      subject: 'Non-observation tools under two-axis L5 (inferred goal)',
      boundary: 'Inform only; nothing is executed',
      escalation: 'Approval cannot override this rule',
    },
    goalDrift: {
      subject: 'Goal drift guard (goal expired or unconfirmed)',
      boundary: 'Pushed back to drafting',
      escalation: 'Reconfirm the goal in the goal alignment ledger first; an approval ticket does not exempt this',
    },
    draftCap: {
      subject: 'Drafting cap at L4 without a goal contract',
      boundary: 'Capped drafting without a goal contract',
      escalation: 'Go through approval (allowed after a human checks it), or add a goal contract',
    },
  },
  ladder: {
    source: 'autonomyladder; when the ladder is in place it takes precedence over the session mode and the global mode',
    note: 'No autonomy ladder is configured',
    subject: (target) => `Autonomy ladder: ${target}`,
    boundaryInsight: 'Read tools are allowed; other tools are denied and a human executes',
    boundaryCapped: (maxRiskTier) => `Risk cap ${maxRiskTier}; calls above it are denied`,
    escalationInsight: 'Change the ladder tier',
    escalationAssist: (points) => `Human confirmation points: ${points}`,
    escalationAssistNone: 'Human confirmation points: (not listed)',
    escalationAuto: 'Stops only on exceptions and when the budget cap is reached',
  },
  modes: {
    source: 'permmodes seven-mode matrix; when the ladder is in place the ladder takes precedence; session modes are stored per profile, and the map marks only the global mode',
    noConfig: {
      subject: 'Neither a ladder nor a permission mode',
      boundary: 'The enforcement gate makes no decision, and nothing is logged as enforcement; with strict on and no policy or identity allowlist, the call is denied outright',
      escalation: 'Configure a ladder, a session mode or the global mode',
    },
    restricted: {
      subject: (mode, category) => `Permission mode ${mode} · ${category} tools`,
      boundaryAsk: 'In this mode, this category of tools stops and waits for human approval',
      boundaryDeny: 'This mode does not allow this category of tools',
      escalationAsk: 'Retry after going through the approval flow, or lower the session mode for that profile',
      escalationDeny: 'Approval cannot override this rule; switch the permission mode',
    },
    pass: {
      subject: (mode) => `Permission mode ${mode} · allowed directly`,
      boundary: (categories) => `Allowed directly: ${categories}`,
      boundaryNone: 'No category is allowed directly in this mode',
    },
  },
  bridge: {
    source: 'enforce-gate.ts APPROVAL_CLASS_RULES and applyApprovalBridge',
    subject: 'Approved one-shot approval ticket',
    boundary: 'The same call only, with the ticket on record and not yet consumed; it covers only denials from rules that need human approval; hard boundaries do not go through tickets',
    escalation: 'Ticket rejected: adjust the plan or step down a mode, then retry',
  },
  cards: {
    source: 'agentidentity responsibility cards; not part of the enforcement gate, they only answer who owns the outcome and how to escalate',
    note: 'No identity has a responsibility card on file',
    noLevel: 'Collaboration level not declared',
    decision: (level, tier) => `Collaboration level AL${level} (${tier})`,
    riskTier: (tier) => `Risk tier ${tier}`,
    pauseConditions: (conditions) => `; pause conditions: ${conditions}`,
    outOfScope: (items) => `; out of scope: ${items}`,
    escalationNone: 'No escalation path listed',
  },
  problems: {
    managed: (message) => `Failed to read the managed settings: ${message}`,
    identities: (message) => `Failed to read the identity roster: ${message}`,
    policy: (message) => `Failed to read the tool policy: ${message}`,
    ladder: (message) => `Failed to read the autonomy ladder: ${message}`,
    master: (message) => `Failed to read the enforcement master switch: ${message}`,
  },
}
export const DECISION_RIGHTS_TEXT: Record<DecisionRightsLocale, DecisionRightsText> = { zh: zhText, en: enText }

/** 取某种语言的文案表。语言参数来自路由查询串，传了表里没有的值按中文，不让整张地图因此报错。 */
const textOf = (locale: DecisionRightsLocale | undefined): DecisionRightsText =>
  DECISION_RIGHTS_TEXT[locale ?? 'zh'] ?? zhText

const TOOL_CATEGORIES: readonly ToolCategory[] = ['read', 'write', 'exec', 'network']

const list = (raw: string | undefined): string[] =>
  (raw ?? '').split(',').map((s) => s.trim()).filter(Boolean)

function matchSummary(match: ToolPolicyRuleMatch, t: DecisionRightsText): string {
  const parts: string[] = []
  if (match.tools?.length) parts.push(t.policy.match.tools(match.tools.join(t.listSep)))
  if (match.categories?.length) parts.push(t.policy.match.categories(match.categories.map((c) => t.labels.category[c]).join(t.listSep)))
  if (match.users?.length) parts.push(t.policy.match.users(match.users.join(t.listSep)))
  if (match.profiles?.length) parts.push(t.policy.match.profiles(match.profiles.join(t.listSep)))
  if (match.argPattern) parts.push(t.policy.match.argPattern(match.argPattern))
  return parts.length ? parts.join(t.clauseSep) : t.policy.match.any
}

function masterSection(input: DecisionRightsInput, t: DecisionRightsText): DecisionRightsSection {
  const base = { id: 'master', order: 0, source: t.master.source }
  if (input.problems?.master) return { ...base, available: false, problem: input.problems.master, rows: [] }
  const locked = !!input.managed?.toolEnforceLocked
  return {
    ...base,
    available: true,
    rows: [{
      id: 'master',
      subject: t.master.subject,
      decider: 'policy',
      decision: input.enforceOn ? 'on' : 'off',
      boundary: locked ? t.master.boundaryLocked(input.enforceOn) : t.master.boundaryDefault,
      escalation: locked ? t.master.escalationLocked : t.master.escalationDefault,
      rules: ['master-off'],
      active: input.enforceOn,
    }],
  }
}

function managedSection(input: DecisionRightsInput, t: DecisionRightsText): DecisionRightsSection {
  const base = { id: 'managed', order: 1, source: t.managed.source }
  if (input.problems?.managed) return { ...base, available: false, problem: input.problems.managed, rows: [] }
  const denied = input.managed?.extraDeniedTools ?? []
  return {
    ...base,
    available: denied.length > 0,
    note: denied.length ? undefined : t.managed.note,
    rows: denied.map((pattern, i) => ({
      id: `managed:${i}`,
      subject: t.managed.subject(pattern),
      decider: 'policy',
      decision: 'deny',
      boundary: t.managed.boundary,
      escalation: t.managed.escalation,
      owner: t.managed.owner,
      rules: ['managed-deny'],
    })),
  }
}

function hardBoundarySection(input: DecisionRightsInput, t: DecisionRightsText): DecisionRightsSection {
  const roots = (input.env.HERMES_TOOL_SANDBOX_ROOTS ?? '').trim()
  const proof = (input.env.HERMES_TOOL_OS_SANDBOX_PROOF ?? '').trim()
  const sandboxActive = roots !== ''
  const h = t.hardBoundaries
  return {
    id: 'hard-boundaries',
    order: 2,
    available: true,
    source: h.source,
    rows: [
      {
        id: 'hard:mcp-unknown',
        subject: h.mcpUnknown.subject,
        decider: 'policy',
        decision: 'deny',
        boundary: h.mcpUnknown.boundary,
        escalation: h.mcpUnknown.escalation,
        rules: ['mcp-unknown'],
        active: true,
      },
      {
        id: 'hard:sandbox-path',
        subject: h.sandboxPath.subject,
        decider: 'policy',
        decision: 'deny',
        boundary: sandboxActive ? h.sandboxPath.boundaryActive(roots) : h.sandboxPath.boundaryInactive,
        escalation: h.sandboxPath.escalation,
        rules: ['sandbox-path'],
        active: sandboxActive,
      },
      {
        id: 'hard:sandbox-terminal-unavailable',
        subject: h.terminal.subject,
        decider: 'policy',
        decision: 'deny',
        boundary: sandboxActive ? h.terminal.boundaryActive(proof) : h.terminal.boundaryInactive,
        escalation: h.terminal.escalation,
        rules: ['sandbox-terminal-unavailable'],
        active: sandboxActive,
      },
    ],
  }
}

function identitySection(input: DecisionRightsInput, t: DecisionRightsText): DecisionRightsSection {
  const base = { id: 'identity', order: 3, source: t.identity.source }
  if (input.problems?.identities) return { ...base, available: false, problem: input.problems.identities, rows: [] }
  // 约束一个身份的是它**收到**的委托；授出的清单只约束受托方（吸收总账 P284）
  const incoming = incomingDelegationToolAllowlists(input.identities, input.now)
  const declared = input.identities.filter((i) => i.toolAllowlist.length > 0 || (incoming.get(i.id)?.length ?? 0) > 0)
  if (!declared.length) return { ...base, available: false, note: t.identity.note, rows: [] }
  const rows: DecisionRightRow[] = declared.map((i) => {
    const received = incoming.get(i.id)?.length ?? 0
    // 只有绑定了运行档案的身份才参与裁决；没绑定的如实标未参与
    const bound = (i.runtimeBindings?.profiles ?? []).length > 0
    return {
      id: `identity:${i.id}`,
      subject: t.identity.subject(i.name),
      decider: 'policy',
      decision: 'allowlist',
      boundary: t.identity.boundary(i.toolAllowlist.length, received, bound),
      escalation: t.identity.escalation,
      owner: i.owner,
      rules: ['identity-tool-denied'],
      active: bound,
    }
  })
  rows.push({
    id: 'identity:summary',
    subject: t.identity.summary.subject,
    decider: 'policy',
    decision: t.identity.summary.decision(declared.length),
    boundary: t.identity.summary.boundary,
    rules: ['identity-pass'],
  })
  rows.push({
    id: 'identity:ledger',
    subject: t.identity.ledger.subject,
    decider: 'policy',
    decision: 'deny',
    boundary: input.env[IDENTITY_LEDGER_FAIL_OPEN_ENV] === '1'
      ? t.identity.ledger.boundaryOpen(IDENTITY_LEDGER_FAIL_OPEN_ENV)
      : t.identity.ledger.boundaryClosed,
    escalation: t.identity.ledger.escalation,
    rules: ['identity-ledger-unavailable'],
  })
  return { ...base, available: true, rows }
}

function networkSection(input: DecisionRightsInput, t: DecisionRightsText): DecisionRightsSection {
  const allow = list(input.env.HERMES_BROWSER_ALLOWLIST)
  const deny = list(input.env.HERMES_BROWSER_DENYLIST)
  const base = { id: 'network', order: 4, source: t.network.source }
  if (!allow.length && !deny.length) return { ...base, available: false, note: t.network.note, rows: [] }
  const rows: DecisionRightRow[] = []
  if (allow.length) {
    rows.push({
      id: 'network:allow',
      subject: t.network.allow.subject,
      decider: 'policy',
      decision: 'deny-others',
      boundary: t.network.allow.boundary(allow.join(t.listSep)),
      escalation: t.network.allow.escalation,
      rules: ['sandbox-network'],
    })
  }
  if (deny.length) {
    rows.push({
      id: 'network:deny',
      subject: t.network.deny.subject,
      decider: 'policy',
      decision: 'deny',
      boundary: t.network.deny.boundary(deny.join(t.listSep)),
      escalation: t.network.deny.escalation,
      rules: ['sandbox-network'],
    })
  }
  return { ...base, available: true, rows }
}

function budgetSection(input: DecisionRightsInput, t: DecisionRightsText): DecisionRightsSection {
  const on = input.env.HERMES_BUDGET_ENFORCE === '1'
  return {
    id: 'budget',
    order: 5,
    available: true,
    source: t.budget.source,
    rows: [{
      id: 'budget',
      subject: t.budget.subject,
      decider: 'policy',
      decision: 'block',
      boundary: on ? t.budget.boundaryOn : t.budget.boundaryOff,
      escalation: t.budget.escalation,
      rules: ['budget-exceeded', 'budget-policy-unavailable'],
      active: on,
    }],
  }
}

function policySection(input: DecisionRightsInput, t: DecisionRightsText): DecisionRightsSection {
  const snap = input.policy
  const p = t.policy
  const base = { id: 'tool-policy', order: 6, source: p.source }
  if (input.problems?.policy) return { ...base, available: false, problem: input.problems.policy, rows: [] }
  if (!snap || !snap.exists) return { ...base, available: false, note: p.note, rows: [] }
  if (snap.fatal || !snap.doc) {
    return { ...base, available: false, problem: (snap.problems ?? []).join(t.clauseSep) || p.problemFallback, rows: [] }
  }
  const strict = snap.doc.mode === 'strict'
  const rows: DecisionRightRow[] = snap.doc.rules.filter((r) => r.enabled).map((r) => ({
    id: `policy:${r.id}`,
    subject: r.name || r.id,
    decider: (r.action === 'allow' ? 'agent' : r.action === 'require_approval' ? 'human' : 'policy') as DecisionDecider,
    decision: r.action,
    boundary: matchSummary(r.match, t),
    escalation: r.action === 'allow'
      ? p.escalationAllow
      : r.action === 'require_approval'
        ? p.escalationRequireApproval
        : p.escalationDeny,
    owner: snap.doc?.updatedBy,
    rules: [r.action === 'allow' ? 'policy-allow' : r.action === 'require_approval' ? 'policy-require-approval' : 'policy-deny'],
  }))
  rows.push({
    id: 'policy:default',
    subject: p.subjectDefault,
    decider: strict ? 'policy' : 'agent',
    decision: strict ? 'deny' : 'pass',
    boundary: strict ? p.boundaryStrict : p.boundaryPermissive,
    escalation: strict ? p.escalationStrict : undefined,
    rules: [strict ? 'policy-strict-default' : 'policy-pass'],
  })
  rows.push({
    id: 'policy:broken',
    subject: p.subjectBroken,
    decider: 'policy',
    decision: 'deny',
    boundary: p.boundaryBroken,
    escalation: p.escalationBroken,
    rules: ['policy-error'],
    active: false,
  })
  return {
    ...base,
    available: true,
    source: snap.source === 'builtin-default' ? p.sourceBuiltin : p.sourceFile(snap.file ?? ''),
    rows,
  }
}

function proactivitySection(input: DecisionRightsInput, t: DecisionRightsText): DecisionRightsSection {
  const on = input.env.HERMES_PROACTIVITY_ENFORCE === '1'
  return {
    id: 'proactivity',
    order: 7,
    available: true,
    source: t.proactivity.source,
    rows: [
      {
        id: 'proactivity:inform-only',
        subject: t.proactivity.informOnly.subject,
        decider: 'policy',
        decision: 'deny',
        boundary: t.proactivity.informOnly.boundary,
        escalation: t.proactivity.informOnly.escalation,
        rules: ['proactivity-inform-only'],
        active: on,
      },
      {
        id: 'proactivity:goal-drift',
        subject: t.proactivity.goalDrift.subject,
        decider: 'policy',
        decision: 'deny',
        boundary: t.proactivity.goalDrift.boundary,
        escalation: t.proactivity.goalDrift.escalation,
        rules: ['proactivity-goal-drift'],
        active: on,
      },
      {
        id: 'proactivity:draft-cap',
        subject: t.proactivity.draftCap.subject,
        decider: 'human',
        decision: 'ask',
        boundary: t.proactivity.draftCap.boundary,
        escalation: t.proactivity.draftCap.escalation,
        rules: ['proactivity-draft-cap'],
        active: on,
      },
    ],
  }
}

function ladderSection(input: DecisionRightsInput, t: DecisionRightsText): DecisionRightsSection {
  const base = { id: 'autonomy-ladder', order: 8, source: t.ladder.source }
  if (input.problems?.ladder) return { ...base, available: false, problem: input.problems.ladder, rows: [] }
  if (!input.ladder.length) return { ...base, available: false, note: t.ladder.note, rows: [] }
  const rows = input.ladder.map((e): DecisionRightRow => {
    const insight = e.level === 'insight'
    return {
      id: `ladder:${e.target}`,
      subject: t.ladder.subject(e.target),
      decider: insight ? 'human' : 'agent',
      decision: e.level,
      boundary: insight ? t.ladder.boundaryInsight : t.ladder.boundaryCapped(e.maxRiskTier),
      escalation: insight
        ? t.ladder.escalationInsight
        : e.level === 'assist'
          ? (e.approvalPoints.length ? t.ladder.escalationAssist(e.approvalPoints.join(t.listSep)) : t.ladder.escalationAssistNone)
          : t.ladder.escalationAuto,
      owner: e.updatedBy,
      rules: insight
        ? ['ladder-insight-readonly', 'ladder-pass']
        : e.level === 'assist'
          ? ['ladder-risk-cap', 'ladder-approval-point', 'ladder-pass']
          : ['ladder-risk-cap', 'ladder-pass'],
    }
  })
  return { ...base, available: true, rows }
}

function modeSection(input: DecisionRightsInput, t: DecisionRightsText): DecisionRightsSection {
  const m = t.modes
  const rows: DecisionRightRow[] = [{
    id: 'chain:no-config',
    subject: m.noConfig.subject,
    decider: 'policy',
    decision: 'no-config',
    boundary: m.noConfig.boundary,
    escalation: m.noConfig.escalation,
    rules: ['no-config', 'strict-deny'],
    active: input.ladder.length === 0 && !input.globalMode,
  }]
  for (const mode of SESSION_PERMISSION_MODES) {
    const inForce = input.ladder.length === 0 && input.globalMode === mode
    const free: string[] = []
    for (const category of TOOL_CATEGORIES) {
      const d = modeDecision(mode, category)
      if (d.allowed && !d.needsApproval) {
        free.push(t.labels.category[category])
        continue
      }
      rows.push({
        id: `mode:${mode}:${category}`,
        subject: m.restricted.subject(t.labels.mode[mode], t.labels.category[category]),
        decider: d.allowed ? 'human' : 'policy',
        decision: d.allowed ? 'ask' : 'deny',
        boundary: d.allowed ? m.restricted.boundaryAsk : m.restricted.boundaryDeny,
        escalation: d.allowed ? m.restricted.escalationAsk : m.restricted.escalationDeny,
        rules: [d.allowed ? 'mode-needs-approval' : 'mode-off'],
        active: inForce,
      })
    }
    rows.push({
      id: `mode:${mode}:pass`,
      subject: m.pass.subject(t.labels.mode[mode]),
      decider: 'agent',
      decision: 'allow',
      boundary: free.length ? m.pass.boundary(free.join(t.listSep)) : m.pass.boundaryNone,
      rules: ['mode-pass'],
      active: inForce,
    })
  }
  return {
    id: 'permission-modes',
    order: 9,
    available: true,
    source: m.source,
    rows,
  }
}

function bridgeSection(t: DecisionRightsText): DecisionRightsSection {
  return {
    id: 'approval-bridge',
    order: 10,
    available: true,
    source: t.bridge.source,
    rows: [{
      id: 'bridge:approval-passed',
      subject: t.bridge.subject,
      decider: 'human',
      decision: 'allow',
      boundary: t.bridge.boundary,
      escalation: t.bridge.escalation,
      rules: ['approval-passed'],
      active: true,
    }],
  }
}

function responsibilitySection(input: DecisionRightsInput, t: DecisionRightsText): DecisionRightsSection {
  const c = t.cards
  const base = { id: 'responsibility-cards', order: null, source: c.source }
  if (input.problems?.identities) return { ...base, available: false, problem: input.problems.identities, rows: [] }
  const cards = input.identities.filter((i) => i.responsibilityCard)
  if (!cards.length) return { ...base, available: false, note: c.note, rows: [] }
  return {
    ...base,
    available: true,
    rows: cards.map((i) => {
      const card = i.responsibilityCard!
      const level = card.collabLevel
      const tier = level === undefined ? 'human' : tierFromAl(level)
      const cannot = i.capabilityBoundary?.cannot ?? []
      return {
        id: `card:${i.id}`,
        subject: i.name,
        decider: tier === 'auto' ? 'agent' : 'human',
        decision: level === undefined ? c.noLevel : c.decision(level, t.labels.tier[tier]),
        boundary: c.riskTier(card.riskTier)
          + (card.pauseConditions.length ? c.pauseConditions(card.pauseConditions.join(t.listSep)) : '')
          + (cannot.length ? c.outOfScope(cannot.join(t.listSep)) : ''),
        escalation: card.escalation.length ? card.escalation.join(t.listSep) : c.escalationNone,
        owner: card.primaryOwner,
        rules: [],
      }
    }),
  }
}

/** 纯函数：由已采集的输入拼地图，不做任何读写。 */
export function buildDecisionRights(input: DecisionRightsInput): DecisionRightsReport {
  const t = textOf(input.locale)
  const built = [
    masterSection(input, t),
    managedSection(input, t),
    hardBoundarySection(input, t),
    identitySection(input, t),
    networkSection(input, t),
    budgetSection(input, t),
    policySection(input, t),
    proactivitySection(input, t),
    ladderSection(input, t),
    modeSection(input, t),
    bridgeSection(t),
    responsibilitySection(input, t),
  ]
  // 总闸关着时后面各节都不参与判定，逐行标出来，不让面板把「有规则」读成「在执法」。
  const sections = input.enforceOn
    ? built
    : built.map((s) => (s.order === 0 ? s : { ...s, rows: s.rows.map((r) => ({ ...r, active: false })) }))
  return {
    available: sections.some((s) => s.available),
    generatedAt: input.now,
    enforceOn: input.enforceOn,
    approvalClassRules: [...APPROVAL_CLASS_RULES],
    sections,
  }
}

/** 生产读数：逐源采集，读不到的源在对应节标出，不阻断其余各节。 */
export function readDecisionRights(now = Date.now(), locale: DecisionRightsLocale = 'zh'): DecisionRightsReport {
  const t = textOf(locale)
  const problems: Record<string, string> = {}
  const msg = (e: unknown): string => (e instanceof Error ? e.message : String(e))
  let managed: ManagedSettings | null = null
  try { managed = loadManagedSettings() } catch (e) { problems.managed = t.problems.managed(msg(e)) }
  let identities: AgentIdentity[] = []
  try { identities = listIdentities() } catch (e) { problems.identities = t.problems.identities(msg(e)) }
  let policy: PolicySnapshot | null = null
  try { policy = loadPolicySnapshot(now) } catch (e) { problems.policy = t.problems.policy(msg(e)) }
  let ladder: AutonomyLadderEntry[] = []
  try { ladder = listLadder() } catch (e) { problems.ladder = t.problems.ladder(msg(e)) }
  let enforceOn = false
  try { enforceOn = masterSwitchOn() } catch (e) { problems.master = t.problems.master(msg(e)) }
  const globalMode = (process.env.HERMES_TOOL_ENFORCE_MODE as PermissionMode | undefined) ?? null
  return buildDecisionRights({ now, enforceOn, managed, identities, policy, ladder, globalMode, env: process.env, problems, locale })
}
