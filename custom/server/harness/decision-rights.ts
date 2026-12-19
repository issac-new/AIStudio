// custom/server/harness/decision-rights.ts
// 判断权地图（2026-12-19 吸收 L054：高勇《AI 时代，组织该围绕什么重新设计》「判断权地图」收缩吸收）。
// 只读：按执法门（toolpipeline/enforce-gate.ts evaluateEnforcement）的判定顺序，把分散在各机制的
// 「这类判断由谁做、边界在哪、超出边界怎样上报、出了问题谁负责」汇成一张表。
// 行全部取自既有判定函数与配置（权限模式矩阵、自治阶梯、工具策略、身份册、托管设置），不新造
// 判断权配置——另立一份就是第二事实源，会和执法门实际怎么判漂开。执法门不查的机制不进地图
// （执行契约四挡判定器没有运行时消费方）。源缺席按节标 available:false 并写明原因，不猜。

import type { ManagedSettings } from '../managedsettings/managed-settings'
import { activeDelegationToolAllowlist, type AgentIdentity } from '../agentidentity/agent-identity'
import type { PolicySnapshot, ToolPolicyRuleMatch } from '../toolpolicy/tool-policy'
import type { AutonomyLadderEntry } from '../autonomyladder/autonomy-ladder'
import { SESSION_PERMISSION_MODES } from '../permmodes/session-mode-store'
import { modeDecision, type PermissionMode, type ToolCategory } from '../permmodes/permission-modes'
import { tierFromAl } from '../autonomygov/rules'
import { APPROVAL_CLASS_RULES } from '../toolpipeline/enforce-gate'
import { listLadder } from '../autonomyladder/autonomy-ladder'
import { listIdentities } from '../agentidentity/agent-identity'
import { loadManagedSettings } from '../managedsettings/managed-settings'
import { loadPolicySnapshot } from '../toolpolicy/policy-store'
import { masterSwitchOn } from '../toolpipeline/enforce-gate'

/** 谁来做：human=必须人审；agent=智能体自行；policy=策略或组织硬性规定。 */
export type DecisionDecider = 'human' | 'agent' | 'policy'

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

const MODE_LABELS: Record<PermissionMode, string> = {
  readonly: '只读',
  plan: '计划',
  default: '默认（改动前询问）',
  acceptEdits: '接受编辑',
  dontAsk: '不询问',
  auto: '自动',
  bypassPermissions: '绕过审批',
}

const CATEGORY_LABELS: Record<ToolCategory, string> = { read: '读类', write: '写类', exec: '执行类', network: '网络类' }

const TOOL_CATEGORIES: readonly ToolCategory[] = ['read', 'write', 'exec', 'network']

const TIER_LABELS: Record<ReturnType<typeof tierFromAl>, string> = { human: '人类圈', collab: '协作圈', auto: '自主圈' }

const list = (raw: string | undefined): string[] =>
  (raw ?? '').split(',').map((s) => s.trim()).filter(Boolean)

function matchSummary(match: ToolPolicyRuleMatch): string {
  const parts: string[] = []
  if (match.tools?.length) parts.push(`工具 ${match.tools.join('、')}`)
  if (match.categories?.length) parts.push(`类别 ${match.categories.map((c) => CATEGORY_LABELS[c]).join('、')}`)
  if (match.users?.length) parts.push(`用户 ${match.users.join('、')}`)
  if (match.profiles?.length) parts.push(`档案 ${match.profiles.join('、')}`)
  if (match.argPattern) parts.push(`参数匹配 /${match.argPattern}/`)
  return parts.length ? parts.join('；') : '不限（全部工具调用）'
}

function masterSection(input: DecisionRightsInput): DecisionRightsSection {
  const base = { id: 'master', order: 0, source: 'enforce-gate.ts toolEnforceOn；部署侧 managed-settings.json 可锁定' }
  if (input.problems?.master) return { ...base, available: false, problem: input.problems.master, rows: [] }
  const locked = !!input.managed?.toolEnforceLocked
  return {
    ...base,
    available: true,
    rows: [{
      id: 'master',
      subject: '工具执法总闸',
      decider: 'policy',
      decision: input.enforceOn ? 'on' : 'off',
      boundary: locked ? `部署侧锁定为${input.enforceOn ? '开' : '关'}，环境变量改不动` : '缺省开；HERMES_TOOL_ENFORCE=0 关闭',
      escalation: locked ? '改部署侧托管配置' : '设 HERMES_TOOL_ENFORCE',
      rules: ['master-off'],
      active: input.enforceOn,
    }],
  }
}

function managedSection(input: DecisionRightsInput): DecisionRightsSection {
  const base = { id: 'managed', order: 1, source: 'managedsettings；执法门策略链 -1，先于一切' }
  if (input.problems?.managed) return { ...base, available: false, problem: input.problems.managed, rows: [] }
  const denied = input.managed?.extraDeniedTools ?? []
  return {
    ...base,
    available: denied.length > 0,
    note: denied.length ? undefined : '未配置组织托管禁用面',
    rows: denied.map((pattern, i) => ({
      id: `managed:${i}`,
      subject: `托管禁用 ${pattern}`,
      decider: 'policy',
      decision: 'deny',
      boundary: '组织托管配置，先于硬边界与部署侧策略判定',
      escalation: '只能改托管配置；用户与项目级配置不可放宽；不可经审批放行',
      owner: '组织',
      rules: ['managed-deny'],
    })),
  }
}

function hardBoundarySection(input: DecisionRightsInput): DecisionRightsSection {
  const roots = (input.env.HERMES_TOOL_SANDBOX_ROOTS ?? '').trim()
  const proof = (input.env.HERMES_TOOL_OS_SANDBOX_PROOF ?? '').trim()
  const sandboxActive = roots !== ''
  return {
    id: 'hard-boundaries',
    order: 2,
    available: true,
    source: 'enforce-gate.ts；均不可经审批放行',
    rows: [
      {
        id: 'hard:mcp-unknown',
        subject: '判不出类别的 MCP 工具',
        decider: 'policy',
        decision: 'deny',
        boundary: '动词启发式判不出读、写、执行类别的 MCP 工具，平台无法评估其风险面',
        escalation: '为该连接器登记动词映射，或改用已登记的治理工具',
        rules: ['mcp-unknown'],
        active: true,
      },
      {
        id: 'hard:sandbox-path',
        subject: '文件路径超出沙箱根',
        decider: 'policy',
        decision: 'deny',
        boundary: sandboxActive ? `沙箱根：${roots}` : '未配置沙箱根（HERMES_TOOL_SANDBOX_ROOTS），本条不判',
        escalation: '改到允许目录，或修正沙箱根配置',
        rules: ['sandbox-path'],
        active: sandboxActive,
      },
      {
        id: 'hard:sandbox-terminal-unavailable',
        subject: '沙箱模式下没有系统级隔离证明的终端执行',
        decider: 'policy',
        decision: 'deny',
        boundary: sandboxActive
          ? `配置了沙箱根时，终端执行须有系统级隔离证明（HERMES_TOOL_OS_SANDBOX_PROOF 当前${proof ? `为 ${proof}` : '未声明'}）`
          : '未配置沙箱根，本条不判',
        escalation: '把运行时放进真实的系统级隔离，或声明证明',
        rules: ['sandbox-terminal-unavailable'],
        active: sandboxActive,
      },
    ],
  }
}

function identitySection(input: DecisionRightsInput): DecisionRightsSection {
  const base = { id: 'identity', order: 3, source: 'agentidentity 工具白名单与委托；执法门策略链 0' }
  if (input.problems?.identities) return { ...base, available: false, problem: input.problems.identities, rows: [] }
  const declared = input.identities.filter((i) => i.toolAllowlist.length > 0 || activeDelegationToolAllowlist(i).length > 0)
  if (!declared.length) return { ...base, available: false, note: '没有身份声明工具白名单（未登记不等于已治理）', rows: [] }
  const rows: DecisionRightRow[] = declared.map((i) => {
    const delegated = activeDelegationToolAllowlist(i).length
    return {
      id: `identity:${i.id}`,
      subject: `身份白名单 ${i.name}`,
      decider: 'policy',
      decision: 'allowlist',
      boundary: `工具白名单 ${i.toolAllowlist.length} 项${delegated ? `，另有委托范围 ${delegated} 项（委托只能收窄）` : ''}`,
      escalation: '清单外的调用被拒：登记该工具，或由属主调整白名单与委托范围',
      owner: i.owner,
      rules: ['identity-tool-denied'],
    }
  })
  rows.push({
    id: 'identity:summary',
    subject: '身份白名单总览',
    decider: 'policy',
    decision: `${declared.length} 个身份声明了清单`,
    boundary: '清单内的调用继续走后面的策略、阶梯与权限档',
    rules: ['identity-pass'],
  })
  return { ...base, available: true, rows }
}

function networkSection(input: DecisionRightsInput): DecisionRightsSection {
  const allow = list(input.env.HERMES_BROWSER_ALLOWLIST)
  const deny = list(input.env.HERMES_BROWSER_DENYLIST)
  const base = { id: 'network', order: 4, source: 'HERMES_BROWSER_ALLOWLIST / HERMES_BROWSER_DENYLIST；执法门策略链 0 之后' }
  if (!allow.length && !deny.length) return { ...base, available: false, note: '白名单与黑名单都未配置：浏览器目标不受域名限制', rows: [] }
  const rows: DecisionRightRow[] = []
  if (allow.length) {
    rows.push({
      id: 'network:allow',
      subject: '浏览器目标域名白名单',
      decider: 'policy',
      decision: 'deny-others',
      boundary: `只放行：${allow.join('、')}`,
      escalation: '把域名加进白名单；不可经审批放行',
      rules: ['sandbox-network'],
    })
  }
  if (deny.length) {
    rows.push({
      id: 'network:deny',
      subject: '浏览器目标域名黑名单',
      decider: 'policy',
      decision: 'deny',
      boundary: `拒绝：${deny.join('、')}`,
      escalation: '把域名移出黑名单；不可经审批放行',
      rules: ['sandbox-network'],
    })
  }
  return { ...base, available: true, rows }
}

function budgetSection(input: DecisionRightsInput): DecisionRightsSection {
  const on = input.env.HERMES_BUDGET_ENFORCE === '1'
  return {
    id: 'budget',
    order: 5,
    available: true,
    source: 'HERMES_BUDGET_ENFORCE；tokenbudget 策略',
    rows: [{
      id: 'budget',
      subject: '当日预算耗尽',
      decider: 'policy',
      decision: 'block',
      boundary: on
        ? '预算策略动作为 block 时拒绝；预算策略文件损坏时 strict 拒绝，默认模式放行并照记一条放行决策'
        : '未开预算执法（HERMES_BUDGET_ENFORCE），本条不判',
      escalation: '等次日额度，或调整预算策略',
      rules: ['budget-exceeded', 'budget-policy-unavailable'],
      active: on,
    }],
  }
}

function policySection(input: DecisionRightsInput): DecisionRightsSection {
  const snap = input.policy
  const base = { id: 'tool-policy', order: 6, source: 'toolpolicy 声明式工具策略；执法门策略链 0.5' }
  if (input.problems?.policy) return { ...base, available: false, problem: input.problems.policy, rows: [] }
  if (!snap || !snap.exists) return { ...base, available: false, note: '未配置工具策略', rows: [] }
  if (snap.fatal || !snap.doc) {
    return { ...base, available: false, problem: (snap.problems ?? []).join('；') || '策略文件不可用', rows: [] }
  }
  const strict = snap.doc.mode === 'strict'
  const rows: DecisionRightRow[] = snap.doc.rules.filter((r) => r.enabled).map((r) => ({
    id: `policy:${r.id}`,
    subject: r.name || r.id,
    decider: (r.action === 'allow' ? 'agent' : r.action === 'require_approval' ? 'human' : 'policy') as DecisionDecider,
    decision: r.action,
    boundary: matchSummary(r.match),
    escalation: r.action === 'allow'
      ? '命中后仍继续走阶梯与权限档（策略只收紧不放宽）'
      : r.action === 'require_approval'
        ? '批准后重试即放行（一单一执行）'
        : '不可经审批放行；改策略规则',
    owner: snap.doc?.updatedBy,
    rules: [r.action === 'allow' ? 'policy-allow' : r.action === 'require_approval' ? 'policy-require-approval' : 'policy-deny'],
  }))
  rows.push({
    id: 'policy:default',
    subject: '未命中任何规则的工具',
    decider: strict ? 'policy' : 'agent',
    decision: strict ? 'deny' : 'pass',
    boundary: strict ? 'strict 模式默认拒绝' : 'permissive 模式：未命中不拦，继续走阶梯与权限档',
    escalation: strict ? '为该工具加放行规则，或改模式' : undefined,
    rules: [strict ? 'policy-strict-default' : 'policy-pass'],
  })
  rows.push({
    id: 'policy:broken',
    subject: '策略文件损坏或校验失败',
    decider: 'policy',
    decision: 'deny',
    boundary: '按损坏处理并拒绝，不静默放行',
    escalation: '修正策略文件',
    rules: ['policy-error'],
    active: false,
  })
  return {
    ...base,
    available: true,
    source: snap.source === 'builtin-default'
      ? '仓内默认策略包 config/default-tool-policies.json（部署侧未保存策略时生效）'
      : `部署侧策略文件 ${snap.file ?? ''}`,
    rows,
  }
}

function proactivitySection(input: DecisionRightsInput): DecisionRightsSection {
  const on = input.env.HERMES_PROACTIVITY_ENFORCE === '1'
  return {
    id: 'proactivity',
    order: 7,
    available: true,
    source: 'proactivity 两轴策略；HERMES_PROACTIVITY_ENFORCE（缺省关）',
    rows: [
      {
        id: 'proactivity:inform-only',
        subject: '两轴 L5（推断目标）下的非观察类工具',
        decider: 'policy',
        decision: 'deny',
        boundary: '只告知不执行',
        escalation: '不可经审批放行',
        rules: ['proactivity-inform-only'],
        active: on,
      },
      {
        id: 'proactivity:goal-drift',
        subject: '目标漂移防线（目标过期或未确认）',
        decider: 'policy',
        decision: 'deny',
        boundary: '压回起草',
        escalation: '先在目标对齐台账重新确认目标；审批单不可豁免',
        rules: ['proactivity-goal-drift'],
        active: on,
      },
      {
        id: 'proactivity:draft-cap',
        subject: 'L4 无目标契约时的起草上限',
        decider: 'human',
        decision: 'ask',
        boundary: '无目标契约的上限起草',
        escalation: '走审批（人核后放行），或补目标契约',
        rules: ['proactivity-draft-cap'],
        active: on,
      },
    ],
  }
}

function ladderSection(input: DecisionRightsInput): DecisionRightsSection {
  const base = { id: 'autonomy-ladder', order: 8, source: 'autonomyladder；阶梯在位时优先于会话档与全局档' }
  if (input.problems?.ladder) return { ...base, available: false, problem: input.problems.ladder, rows: [] }
  if (!input.ladder.length) return { ...base, available: false, note: '未配置自治阶梯', rows: [] }
  const rows = input.ladder.map((e): DecisionRightRow => {
    const insight = e.level === 'insight'
    return {
      id: `ladder:${e.target}`,
      subject: `自治阶梯 ${e.target}`,
      decider: insight ? 'human' : 'agent',
      decision: e.level,
      boundary: insight ? '只读类工具放行，其余工具拒绝，由人执行' : `风险上限 ${e.maxRiskTier}，超出的调用拒绝`,
      escalation: insight
        ? '调阶梯档位'
        : e.level === 'assist'
          ? `人工确认点：${e.approvalPoints.length ? e.approvalPoints.join('、') : '（未列）'}`
          : '例外与预算触顶才停',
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

function modeSection(input: DecisionRightsInput): DecisionRightsSection {
  const rows: DecisionRightRow[] = [{
    id: 'chain:no-config',
    subject: '既没有阶梯也没有权限档',
    decider: 'policy',
    decision: 'no-config',
    boundary: '执法门不判，也不记为执法；开了 strict 且没有策略与身份白名单时直接拒',
    escalation: '配置阶梯、会话档或全局档',
    rules: ['no-config', 'strict-deny'],
    active: input.ladder.length === 0 && !input.globalMode,
  }]
  for (const mode of SESSION_PERMISSION_MODES) {
    const inForce = input.ladder.length === 0 && input.globalMode === mode
    const free: string[] = []
    for (const category of TOOL_CATEGORIES) {
      const d = modeDecision(mode, category)
      if (d.allowed && !d.needsApproval) {
        free.push(CATEGORY_LABELS[category])
        continue
      }
      rows.push({
        id: `mode:${mode}:${category}`,
        subject: `权限档 ${MODE_LABELS[mode]} · ${CATEGORY_LABELS[category]}工具`,
        decider: d.allowed ? 'human' : 'policy',
        decision: d.allowed ? 'ask' : 'deny',
        boundary: d.allowed ? '该档下这一类工具先停下等人审' : '该档不放行这一类工具',
        escalation: d.allowed ? '走审批流后重试，或下调该档案的会话档' : '不可经审批放行；换档',
        rules: [d.allowed ? 'mode-needs-approval' : 'mode-off'],
        active: inForce,
      })
    }
    rows.push({
      id: `mode:${mode}:pass`,
      subject: `权限档 ${MODE_LABELS[mode]} · 直接放行`,
      decider: 'agent',
      decision: 'allow',
      boundary: free.length ? `直接放行：${free.join('、')}` : '该档没有直接放行的类别',
      rules: ['mode-pass'],
      active: inForce,
    })
  }
  return {
    id: 'permission-modes',
    order: 9,
    available: true,
    source: 'permmodes 七档矩阵；阶梯在位时阶梯优先；会话档按档案存取，地图只标全局档',
    rows,
  }
}

function bridgeSection(): DecisionRightsSection {
  return {
    id: 'approval-bridge',
    order: 10,
    available: true,
    source: 'enforce-gate.ts APPROVAL_CLASS_RULES 与 applyApprovalBridge',
    rows: [{
      id: 'bridge:approval-passed',
      subject: '已批准的批单（一次性）',
      decider: 'human',
      decision: 'allow',
      boundary: '同一次调用、批单在案且未消费；只承接需人审规则的拒绝，硬边界不经批单',
      escalation: '批单被否决：调整方案或降档后重试',
      rules: ['approval-passed'],
      active: true,
    }],
  }
}

function responsibilitySection(input: DecisionRightsInput): DecisionRightsSection {
  const base = { id: 'responsibility-cards', order: null, source: 'agentidentity 责任卡；不进执法门，只回答谁负责、怎样上报' }
  if (input.problems?.identities) return { ...base, available: false, problem: input.problems.identities, rows: [] }
  const cards = input.identities.filter((i) => i.responsibilityCard)
  if (!cards.length) return { ...base, available: false, note: '没有身份登记责任卡', rows: [] }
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
        decision: level === undefined ? '未声明协作等级' : `协作等级 AL${level}（${TIER_LABELS[tier]}）`,
        boundary: `风险档 ${card.riskTier}${card.pauseConditions.length ? `；停手条件：${card.pauseConditions.join('、')}` : ''}${cannot.length ? `；不做：${cannot.join('、')}` : ''}`,
        escalation: card.escalation.length ? card.escalation.join('、') : '未列上报路径',
        owner: card.primaryOwner,
        rules: [],
      }
    }),
  }
}

/** 纯函数：由已采集的输入拼地图，不做任何读写。 */
export function buildDecisionRights(input: DecisionRightsInput): DecisionRightsReport {
  const built = [
    masterSection(input),
    managedSection(input),
    hardBoundarySection(input),
    identitySection(input),
    networkSection(input),
    budgetSection(input),
    policySection(input),
    proactivitySection(input),
    ladderSection(input),
    modeSection(input),
    bridgeSection(),
    responsibilitySection(input),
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
export function readDecisionRights(now = Date.now()): DecisionRightsReport {
  const problems: Record<string, string> = {}
  const msg = (e: unknown): string => (e instanceof Error ? e.message : String(e))
  let managed: ManagedSettings | null = null
  try { managed = loadManagedSettings() } catch (e) { problems.managed = `托管配置读取失败：${msg(e)}` }
  let identities: AgentIdentity[] = []
  try { identities = listIdentities() } catch (e) { problems.identities = `身份册读取失败：${msg(e)}` }
  let policy: PolicySnapshot | null = null
  try { policy = loadPolicySnapshot(now) } catch (e) { problems.policy = `工具策略读取失败：${msg(e)}` }
  let ladder: AutonomyLadderEntry[] = []
  try { ladder = listLadder() } catch (e) { problems.ladder = `自治阶梯读取失败：${msg(e)}` }
  let enforceOn = false
  try { enforceOn = masterSwitchOn() } catch (e) { problems.master = `总闸读取失败：${msg(e)}` }
  const globalMode = (process.env.HERMES_TOOL_ENFORCE_MODE as PermissionMode | undefined) ?? null
  return buildDecisionRights({ now, enforceOn, managed, identities, policy, ladder, globalMode, env: process.env, problems })
}
