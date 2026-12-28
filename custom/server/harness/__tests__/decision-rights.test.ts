// 判断权地图单元与漂移守门（2026-12-19 吸收 L054）：纯函数各节、总闸关闭的逐行标注、
// 读取失败的分节隔离；守门按执法门源码里的规则编号联合双向核对——地图多出的是悬空引用，
// 联合里多出的是地图漏画。
// 文案语言（2026-12-19 L054 后续批，规格 2026-12-19-harness-readmodels-locale.md）：上面的中文用例
// 一条不改，证明中文回包逐字不变；文末新增英文用例——两张文案表键集合相等、英文表不含汉字、
// ASCII 数据下各形态的英文回包逐字段不含汉字、缺省语言与显式 zh 回包相等。
// 唯一改了断言的是网络节的未配置说明：按规格 2026-12-19-browser-network-unconfigured-advisory.md 补了半句。
import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  DECISION_RIGHTS_RULE_IDS,
  DECISION_RIGHTS_TEXT,
  buildDecisionRights,
  readDecisionRights,
  type DecisionRightsInput,
  type DecisionRightRow,
  type DecisionRightsReport,
} from '../decision-rights'
import { modeDecision, type PermissionMode, type ToolCategory } from '../../permmodes/permission-modes'
import { IDENTITY_LEDGER_FAIL_OPEN_ENV } from '../../toolpipeline/enforce-gate'
import { SESSION_PERMISSION_MODES } from '../../permmodes/session-mode-store'
import type { AgentIdentity, DelegationRecord } from '../../agentidentity/agent-identity'
import type { ResponsibilityCard } from '../../agentidentity/responsibility'
import type { PolicySnapshot } from '../../toolpolicy/tool-policy'
import type { AutonomyLadderEntry } from '../../autonomyladder/autonomy-ladder'

const NOW = Date.UTC(2026, 11, 19, 0, 0, 0)

const input = (over: Partial<DecisionRightsInput> = {}): DecisionRightsInput => ({
  now: NOW,
  enforceOn: true,
  managed: null,
  identities: [],
  policy: null,
  ladder: [],
  globalMode: null,
  env: {},
  ...over,
})

const identity = (over: Partial<AgentIdentity>): AgentIdentity => ({
  id: 'aid-1',
  name: '记账助手',
  kind: 'agent',
  owner: '张三',
  toolAllowlist: [],
  credentials: [],
  delegations: [],
  createdAt: NOW,
  updatedAt: NOW,
  ...over,
})

const snapshot = (over: Partial<PolicySnapshot> = {}): PolicySnapshot => ({
  exists: true,
  file: null,
  doc: {
    version: 1,
    mode: 'permissive',
    rules: [
      { id: 'ask-git-push', name: '推送先审', enabled: true, priority: 10, action: 'require_approval', match: { categories: ['exec'], argPattern: 'git\\s+push' } },
      { id: 'deny-secret', name: '凭证红线', enabled: true, priority: 20, action: 'deny', match: { categories: ['read'] } },
      { id: 'allow-read', name: '只读放行', enabled: true, priority: 1, action: 'allow', match: { categories: ['read'] } },
      { id: 'disabled-rule', name: '停用规则', enabled: false, priority: 30, action: 'deny', match: {} },
    ],
    updatedBy: '李四',
  },
  problems: [],
  warnings: [],
  fatal: false,
  source: 'builtin-default',
  ...over,
})

const section = (report: ReturnType<typeof buildDecisionRights>, id: string) =>
  report.sections.find((s) => s.id === id)!
const row = (report: ReturnType<typeof buildDecisionRights>, sectionId: string, rowId: string) =>
  section(report, sectionId).rows.find((r) => r.id === rowId)!

describe('判断权地图：结构与次序', () => {
  it('各节按执法顺序排，责任卡不在执法门里排最后', () => {
    const report = buildDecisionRights(input())
    expect(report.sections.map((s) => s.order)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, null])
    expect(report.sections.at(-1)?.id).toBe('responsibility-cards')
    expect(report.generatedAt).toBe(NOW)
    expect(report.approvalClassRules).toEqual(['mode-needs-approval', 'ladder-approval-point', 'policy-require-approval', 'proactivity-draft-cap'])
  })

  it('什么都没配置时：恒在的节有行，未配置的节标 available:false 并写明原因', () => {
    const report = buildDecisionRights(input())
    expect(report.available).toBe(true)
    for (const id of ['master', 'hard-boundaries', 'budget', 'proactivity', 'permission-modes', 'approval-bridge']) {
      expect(section(report, id).available, id).toBe(true)
      expect(section(report, id).rows.length, id).toBeGreaterThan(0)
    }
    const notes = Object.fromEntries(report.sections.filter((s) => !s.available).map((s) => [s.id, s.note]))
    expect(Object.keys(notes).sort()).toEqual(['autonomy-ladder', 'identity', 'managed', 'network', 'responsibility-cards', 'tool-policy'])
    expect(notes.identity).toBe('没有身份声明工具白名单（未登记不等于已治理）')
    expect(notes.network).toBe('白名单与黑名单都未配置：浏览器目标不受域名限制；带目标地址的放行照常进行，决策账条目上带一条提示')
  })
})

describe('判断权地图：各节取数', () => {
  it('托管禁用面逐条成行，先于一切且不可经审批放行', () => {
    const report = buildDecisionRights(input({ managed: { version: 1, extraDeniedTools: ['terminal_exec', 'browser_*'] } }))
    const s = section(report, 'managed')
    expect(s.available).toBe(true)
    expect(s.rows.map((r) => r.subject)).toEqual(['托管禁用 terminal_exec', '托管禁用 browser_*'])
    expect(s.rows[0]).toMatchObject({ decider: 'policy', decision: 'deny', owner: '组织', rules: ['managed-deny'] })
    expect(s.rows[0].escalation).toContain('不可经审批放行')
  })

  it('硬边界：未知 MCP 工具恒在；沙箱两条只在配置了沙箱根时参与判定', () => {
    const off = buildDecisionRights(input())
    expect(row(off, 'hard-boundaries', 'hard:mcp-unknown').active).toBe(true)
    expect(row(off, 'hard-boundaries', 'hard:sandbox-path').active).toBe(false)
    expect(row(off, 'hard-boundaries', 'hard:sandbox-path').boundary).toContain('未配置沙箱根')
    const on = buildDecisionRights(input({ env: { HERMES_TOOL_SANDBOX_ROOTS: '/work', HERMES_TOOL_OS_SANDBOX_PROOF: 'container' } }))
    expect(row(on, 'hard-boundaries', 'hard:sandbox-path').active).toBe(true)
    expect(row(on, 'hard-boundaries', 'hard:sandbox-path').boundary).toContain('/work')
    expect(row(on, 'hard-boundaries', 'hard:sandbox-terminal-unavailable').active).toBe(true)
    expect(row(on, 'hard-boundaries', 'hard:sandbox-terminal-unavailable').boundary).toContain('container')
  })

  it('身份白名单：声明了清单的身份逐个成行并带责任人，另加总览与台账可读性两行；未绑定档案如实标未参与', () => {
    const report = buildDecisionRights(input({
      identities: [
        identity({ id: 'aid-1', name: '记账助手', owner: '张三', toolAllowlist: ['read_file', 'write_file'] }),
        identity({ id: 'aid-2', name: '没清单的', owner: '王五', toolAllowlist: [] }),
      ],
    }))
    const s = section(report, 'identity')
    expect(s.available).toBe(true)
    expect(s.rows.map((r) => r.id)).toEqual(['identity:aid-1', 'identity:summary', 'identity:ledger'])
    expect(s.rows[0]).toMatchObject({ subject: '身份白名单 记账助手', decider: 'policy', decision: 'allowlist', owner: '张三', rules: ['identity-tool-denied'], active: false })
    expect(s.rows[0].boundary).toBe('工具白名单 2 项；未绑定运行档案，本行暂不生效')
    expect(s.rows[1].rules).toEqual(['identity-pass'])
    expect(s.rows[2]).toMatchObject({
      subject: '身份台账可读性', decider: 'policy', decision: 'deny', rules: ['identity-ledger-unavailable'],
      boundary: '台账文件损坏或不可读时默认拒绝工具调用',
    })
  })

  it('受托方一行显示收到委托范围；委托方不把自己授出的清单显示成对自己的约束（吸收总账 P284）', () => {
    const delegation: DelegationRecord = {
      id: 'did-1', from: 'aid-1', to: 'aid-2', scope: '代为读取', toolAllowlist: ['read_file'], grantedAt: NOW - 1000, grantedBy: '张三',
    }
    const report = buildDecisionRights(input({
      identities: [
        identity({ id: 'aid-1', name: '委托方', owner: '张三', toolAllowlist: ['read_file', 'write_file'], delegations: [delegation] }),
        identity({ id: 'aid-2', name: '受托方', owner: '张三', toolAllowlist: ['read_file', 'write_file'] }),
      ],
    }))
    const grantor = row(report, 'identity', 'identity:aid-1')
    const grantee = row(report, 'identity', 'identity:aid-2')
    expect(grantor.boundary).toBe('工具白名单 2 项；未绑定运行档案，本行暂不生效')
    expect(grantor.boundary).not.toContain('委托范围')
    expect(grantee.boundary).toBe('工具白名单 2 项；收到委托范围 1 项（受托期间与自身白名单取交集）；未绑定运行档案，本行暂不生效')
  })

  it('绑定运行档案的身份行标参与；逃生门开启时台账可读性行改写为放行并留痕', () => {
    const bound = buildDecisionRights(input({
      identities: [identity({ toolAllowlist: ['read_file'], runtimeBindings: { profiles: ['p-main'] } })],
    }))
    expect(row(bound, 'identity', 'identity:aid-1')).toMatchObject({ boundary: '工具白名单 1 项', active: true })
    const escape = buildDecisionRights(input({
      identities: [identity({ toolAllowlist: ['read_file'] })],
      env: { [IDENTITY_LEDGER_FAIL_OPEN_ENV]: '1' },
    }))
    expect(row(escape, 'identity', 'identity:ledger').boundary).toBe(`台账不可读时放行并留痕（${IDENTITY_LEDGER_FAIL_OPEN_ENV}=1，仅修复期间临时使用）`)
  })

  it('只写自然语言范围、已撤销、已过期的委托不算收到的委托范围', () => {
    const base = { id: 'did-1', from: 'aid-1', to: 'aid-2', scope: '代为执行', grantedAt: NOW - 1000, grantedBy: '张三' }
    const build = (delegations: DelegationRecord[]) => buildDecisionRights(input({
      identities: [
        identity({ id: 'aid-1', name: '委托方', owner: '张三', toolAllowlist: ['read_file'], delegations }),
        identity({ id: 'aid-2', name: '受托方', owner: '张三', toolAllowlist: ['read_file'] }),
      ],
    }))
    const boundaryOf = (report: ReturnType<typeof buildDecisionRights>) => row(report, 'identity', 'identity:aid-2').boundary
    expect(boundaryOf(build([{ ...base }]))).not.toContain('委托范围') // 只有自然语言范围
    expect(boundaryOf(build([{ ...base, toolAllowlist: ['read_file'], revokedAt: NOW - 500 }]))).not.toContain('委托范围')
    expect(boundaryOf(build([{ ...base, toolAllowlist: ['read_file'], expiresAt: NOW - 500 }]))).not.toContain('委托范围')
    expect(boundaryOf(build([{ ...base, toolAllowlist: ['read_file'] }]))).toContain('收到委托范围 1 项')
  })

  it('网络名单：白名单列「只放行」，黑名单列「拒绝」，都没配就不列', () => {
    const report = buildDecisionRights(input({ env: { HERMES_BROWSER_ALLOWLIST: ' a.com, b.com ', HERMES_BROWSER_DENYLIST: 'x.com' } }))
    const s = section(report, 'network')
    expect(s.available).toBe(true)
    expect(s.rows.map((r) => r.decision)).toEqual(['deny-others', 'deny'])
    expect(s.rows[0].boundary).toBe('只放行：a.com、b.com')
    expect(s.rows[1].boundary).toBe('拒绝：x.com')
    expect(s.rows.every((r) => r.rules[0] === 'sandbox-network')).toBe(true)
  })

  it('预算与两轴：开关没开时规则在但标为不参与判定', () => {
    const off = buildDecisionRights(input())
    expect(row(off, 'budget', 'budget')).toMatchObject({ decision: 'block', active: false, rules: ['budget-exceeded', 'budget-policy-unavailable'] })
    expect(section(off, 'proactivity').rows.every((r) => r.active === false)).toBe(true)
    const on = buildDecisionRights(input({ env: { HERMES_BUDGET_ENFORCE: '1', HERMES_PROACTIVITY_ENFORCE: '1' } }))
    expect(row(on, 'budget', 'budget').active).toBe(true)
    expect(section(on, 'proactivity').rows.every((r) => r.active === true)).toBe(true)
    expect(row(on, 'proactivity', 'proactivity:draft-cap')).toMatchObject({ decider: 'human', decision: 'ask', rules: ['proactivity-draft-cap'] })
  })

  it('工具策略：启用规则按动作定谁来做，停用规则不列，另列未命中与文件损坏两行', () => {
    const report = buildDecisionRights(input({ policy: snapshot() }))
    const s = section(report, 'tool-policy')
    expect(s.available).toBe(true)
    expect(s.source).toContain('config/default-tool-policies.json')
    expect(s.rows.map((r) => r.id)).toEqual(['policy:ask-git-push', 'policy:deny-secret', 'policy:allow-read', 'policy:default', 'policy:broken'])
    expect(s.rows[0]).toMatchObject({ subject: '推送先审', decider: 'human', decision: 'require_approval', owner: '李四', rules: ['policy-require-approval'] })
    expect(s.rows[0].boundary).toBe('类别 执行类；参数匹配 /git\\s+push/')
    expect(s.rows[0].escalation).toContain('一单一执行')
    expect(s.rows[1]).toMatchObject({ decider: 'policy', decision: 'deny', rules: ['policy-deny'] })
    expect(s.rows[2]).toMatchObject({ decider: 'agent', decision: 'allow', rules: ['policy-allow'] })
    expect(s.rows[3]).toMatchObject({ decider: 'agent', decision: 'pass', rules: ['policy-pass'] })
    expect(s.rows[4]).toMatchObject({ decision: 'deny', rules: ['policy-error'], active: false })
  })

  it('工具策略：strict 模式下未命中的工具默认拒绝；策略损坏时整节标失败', () => {
    const strict = buildDecisionRights(input({ policy: snapshot({ doc: { version: 1, mode: 'strict', rules: [] } }) }))
    expect(row(strict, 'tool-policy', 'policy:default')).toMatchObject({ decider: 'policy', decision: 'deny', rules: ['policy-strict-default'] })
    const broken = buildDecisionRights(input({ policy: snapshot({ fatal: true, doc: null, problems: ['rules 须为数组'] }) }))
    const s = section(broken, 'tool-policy')
    expect(s.available).toBe(false)
    expect(s.problem).toBe('rules 须为数组')
    expect(s.rows).toEqual([])
  })

  it('自治阶梯：洞察档由人做，辅助档列人工确认点，自动档只受风险上限约束', () => {
    const report = buildDecisionRights(input({
      ladder: [
        { target: 'coding-agent', level: 'assist', approvalPoints: ['生产环境部署', '删除类文件操作'], maxRiskTier: 'medium', updatedAt: NOW },
        { target: 'workflow:build:deploy', level: 'insight', approvalPoints: [], maxRiskTier: 'low', updatedAt: NOW, updatedBy: '赵六' },
        { target: 'reviewer', level: 'auto', approvalPoints: [], maxRiskTier: 'high', updatedAt: NOW },
      ],
    }))
    const s = section(report, 'autonomy-ladder')
    const assist = row(report, 'autonomy-ladder', 'ladder:coding-agent')
    expect(assist).toMatchObject({ decider: 'agent', decision: 'assist', rules: ['ladder-risk-cap', 'ladder-approval-point', 'ladder-pass'] })
    expect(assist.boundary).toContain('风险上限 medium')
    expect(assist.escalation).toBe('人工确认点：生产环境部署、删除类文件操作')
    const insight = row(report, 'autonomy-ladder', 'ladder:workflow:build:deploy')
    expect(insight).toMatchObject({ decider: 'human', decision: 'insight', owner: '赵六', rules: ['ladder-insight-readonly', 'ladder-pass'] })
    expect(row(report, 'autonomy-ladder', 'ladder:reviewer')).toMatchObject({ decider: 'agent', decision: 'auto', rules: ['ladder-risk-cap', 'ladder-pass'] })
    expect(s.available).toBe(true)
  })
})

describe('判断权地图：权限档与档位链', () => {
  it('每个受限格子的判定词等于权限模式矩阵的结果，直接放行的类别归到放行行', () => {
    const report = buildDecisionRights(input({ globalMode: 'default' }))
    const s = section(report, 'permission-modes')
    const categories: ToolCategory[] = ['read', 'write', 'exec', 'network']
    const labels: Record<ToolCategory, string> = { read: '读类', write: '写类', exec: '执行类', network: '网络类' }
    for (const mode of SESSION_PERMISSION_MODES) {
      const free: ToolCategory[] = []
      for (const category of categories) {
        const d = modeDecision(mode, category)
        const r = s.rows.find((x) => x.id === `mode:${mode}:${category}`)
        if (d.allowed && !d.needsApproval) {
          expect(r, `${mode}.${category}`).toBeUndefined()
          free.push(category)
          continue
        }
        expect(r, `${mode}.${category}`).toMatchObject({
          decider: d.allowed ? 'human' : 'policy',
          decision: d.allowed ? 'ask' : 'deny',
          rules: [d.allowed ? 'mode-needs-approval' : 'mode-off'],
          active: mode === 'default',
        })
      }
      const pass = s.rows.find((x) => x.id === `mode:${mode}:pass`)!
      // 放行行只列矩阵判「直接放行」的类别：列进去的恰是这些，不多不少。
      const listed = (pass.boundary ?? '').replace('直接放行：', '').split('、')
      expect(listed, `${mode} 放行类别`).toEqual(free.map((c) => labels[c]))
      expect(pass.active).toBe(mode === 'default')
      expect(pass.decider).toBe('agent')
      expect(pass.rules).toEqual(['mode-pass'])
    }
    expect(s.rows.find((x) => x.id === 'mode:readonly:write')).toMatchObject({ decider: 'policy', decision: 'deny' })
    expect(s.rows.find((x) => x.id === 'mode:default:exec')).toMatchObject({ decider: 'human', decision: 'ask', active: true })
  })

  it('全局档只在没有阶梯时生效；既无阶梯也无档时「不执法」一行标为生效', () => {
    const withLadder = buildDecisionRights(input({
      globalMode: 'default',
      ladder: [{ target: 'coding-agent', level: 'auto', approvalPoints: [], maxRiskTier: 'high', updatedAt: NOW }],
    }))
    expect(section(withLadder, 'permission-modes').rows.filter((r) => r.id.startsWith('mode:')).every((r) => r.active === false)).toBe(true)
    expect(row(withLadder, 'permission-modes', 'chain:no-config').active).toBe(false)
    const bare = buildDecisionRights(input())
    expect(row(bare, 'permission-modes', 'chain:no-config')).toMatchObject({ decision: 'no-config', active: true, rules: ['no-config', 'strict-deny'] })
  })
})

describe('判断权地图：总闸、责任卡与读取失败', () => {
  it('总闸关着时除总闸行外全部标为不参与判定', () => {
    const report = buildDecisionRights(input({
      enforceOn: false,
      policy: snapshot(),
      ladder: [{ target: 'coding-agent', level: 'assist', approvalPoints: ['上线'], maxRiskTier: 'medium', updatedAt: NOW }],
    }))
    expect(report.enforceOn).toBe(false)
    expect(row(report, 'master', 'master')).toMatchObject({ decision: 'off', active: false })
    const others = report.sections.filter((s) => s.order !== 0).flatMap((s) => s.rows)
    expect(others.length).toBeGreaterThan(20)
    expect(others.every((r) => r.active === false)).toBe(true)
  })

  it('部署侧锁定时总闸行写明锁定，环境变量改不动', () => {
    const report = buildDecisionRights(input({ enforceOn: true, managed: { version: 1, toolEnforceLocked: true, toolEnforce: 1 } }))
    const r = row(report, 'master', 'master')
    expect(r.decision).toBe('on')
    expect(r.boundary).toContain('部署侧锁定为开')
    expect(r.escalation).toBe('改部署侧托管配置')
  })

  it('责任卡：协作等级定谁来做，停手条件、上报路径与责任人成行；不在执法门里', () => {
    const report = buildDecisionRights(input({
      identities: [
        identity({
          id: 'aid-9',
          name: '夜巡助手',
          responsibilityCard: {
            deliveryStandard: '当班巡检无遗漏', unitType: 'service', riskTier: 'medium', collabLevel: 5,
            primaryOwner: '钱七', escalation: ['报值班经理'], pauseConditions: ['网关失联'], takerOver: '孙八',
            testCaseVersion: 'v1', costBudget: { limit: 100, unit: '元' }, maintainer: '周九', deploymentLocation: '本机',
          },
          capabilityBoundary: { can: ['巡检'], cannot: ['改配置'] },
        }),
        identity({
          id: 'aid-10',
          name: '草稿助手',
          responsibilityCard: {
            deliveryStandard: '草稿可用', riskTier: 'low', collabLevel: 2, primaryOwner: '吴十', escalation: [],
            pauseConditions: [], takerOver: '郑十一', testCaseVersion: 'v1', costBudget: { limit: 10, unit: '元' },
            maintainer: '王十二', deploymentLocation: '本机',
          },
        }),
      ],
    }))
    const s = section(report, 'responsibility-cards')
    expect(s.order).toBeNull()
    expect(s.available).toBe(true)
    expect(s.rows[0]).toMatchObject({
      subject: '夜巡助手', decider: 'agent', decision: '协作等级 AL5（自主圈）', owner: '钱七', escalation: '报值班经理', rules: [],
    })
    expect(s.rows[0].boundary).toBe('风险档 medium；停手条件：网关失联；不做：改配置')
    expect(s.rows[1]).toMatchObject({ decider: 'human', decision: '协作等级 AL2（协作圈）', owner: '吴十', escalation: '未列上报路径' })
  })

  it('某个来源读取失败只影响它那一节', () => {
    const report = buildDecisionRights(input({ problems: { policy: '工具策略读取失败：磁盘不可读', ladder: '自治阶梯读取失败：坏文件' } }))
    expect(section(report, 'tool-policy')).toMatchObject({ available: false, problem: '工具策略读取失败：磁盘不可读' })
    expect(section(report, 'autonomy-ladder')).toMatchObject({ available: false, problem: '自治阶梯读取失败：坏文件' })
    expect(section(report, 'hard-boundaries').available).toBe(true)
    expect(row(report, 'permission-modes', 'chain:no-config').active).toBe(true)
  })
})

describe('漂移守门：地图与执法门规则编号一一对应', () => {
  const source = readFileSync(resolve(__dirname, '../../toolpipeline/enforce-gate.ts'), 'utf8')
  // 取 `export type EnforceRule =` 之后连续以 `|` 开头的行里的引号串。
  const lines = source.split('\n')
  const start = lines.findIndex((l) => l.startsWith('export type EnforceRule ='))
  const union: string[] = []
  for (const line of lines.slice(start + 1)) {
    if (!/^\s*\|/.test(line)) break
    for (const m of line.matchAll(/'([a-z-]+)'/g)) union.push(m[1]!)
  }
  const gateIds = [...new Set(union)].sort()

  it('能从执法门源码解析出规则联合（解析空了守门会空过）', () => {
    expect(start).toBeGreaterThanOrEqual(0)
    expect(gateIds.length).toBeGreaterThanOrEqual(29)
    expect(gateIds).toContain('budget-policy-unavailable')
  })

  it('地图登记的规则编号与执法门联合完全相等：不多不少', () => {
    expect([...DECISION_RIGHTS_RULE_IDS].sort()).toEqual(gateIds)
  })

  it('全量夹具下每条规则都有行解释，且没有行引用清单外的编号', () => {
    // 两种模式各建一次图再取并集：严格模式专属与宽松模式专属的规则各在一侧。
    const full = (over: Partial<DecisionRightsInput>): Set<string> => {
      const report = buildDecisionRights(input({
        managed: { version: 1, extraDeniedTools: ['terminal_exec'] },
        identities: [identity({ id: 'aid-1', name: '记账助手', owner: '张三', toolAllowlist: ['read_file'] })],
        policy: snapshot({ source: 'file', file: '/tmp/policies.json' }),
        ladder: [
          { target: 'coding-agent', level: 'assist', approvalPoints: ['上线'], maxRiskTier: 'medium', updatedAt: NOW },
          { target: 'reviewer', level: 'insight', approvalPoints: [], maxRiskTier: 'low', updatedAt: NOW },
        ],
        globalMode: 'default',
        env: { HERMES_BROWSER_DENYLIST: 'x.com', HERMES_TOOL_SANDBOX_ROOTS: '/work' },
        ...over,
      }))
      const explained = new Set<string>()
      for (const s of report.sections) for (const r of s.rows as DecisionRightRow[]) for (const id of r.rules) explained.add(id)
      return explained
    }
    const explained = new Set([...full({}), ...full({ policy: snapshot({ source: 'file', file: '/tmp/policies.json', doc: { version: 1, mode: 'strict', rules: [] } }) })])
    expect([...explained].sort()).toEqual(gateIds)
    // 逐条核对：清单外的编号不该出现在任何一行。
    const known = new Set<string>(DECISION_RIGHTS_RULE_IDS)
    expect([...explained].filter((id) => !known.has(id))).toEqual([])
  })
})

// ---- 文案语言（2026-12-19 L054 后续批，规格 2026-12-19-harness-readmodels-locale.md）----

/** 汉字：英文表与英文回包都不许出现。 */
const HAN = /[\u3400-\u9fff]/
/** 汉字、中文标点与全角标点：英文文案用半角标点，这几段都不许出现（间隔号 · 不在其中，英文沿用）。 */
const CJK = /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/

/** 键路径集合：函数算叶子键，字符串不是键。 */
const keyPaths = (node: unknown, prefix = ''): string[] => {
  if (typeof node !== 'object' || node === null) return []
  return Object.keys(node).sort().flatMap((key) => {
    const path = prefix ? `${prefix}.${key}` : key
    return [path, ...keyPaths((node as Record<string, unknown>)[key], path)]
  })
}

/** 表里的字符串与函数源码，连同键路径列出。函数源码里的非 ASCII 字符可能被转义成 \uXXXX，先还原再查，
 *  否则汉字会从守门下面溜过去。 */
const textLeaves = (node: unknown, prefix = ''): Array<[string, string]> => {
  if (typeof node === 'function') {
    const source = String(node).replace(/\\u([0-9a-fA-F]{4})/g, (_m, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    return [[prefix, source]]
  }
  if (typeof node === 'string') return [[prefix, node]]
  if (typeof node !== 'object' || node === null) return []
  return Object.entries(node).flatMap(([key, value]) => textLeaves(value, prefix ? `${prefix}.${key}` : key))
}

const expectNoCjk = (text: string, label: string): void => {
  expect(text, `${label}: 不含汉字`).not.toMatch(HAN)
  expect(text, `${label}: 不含中文标点与全角标点`).not.toMatch(CJK)
}

// 英文用例的数据全部用 ASCII：回包里再出现汉字，只可能来自读模型自己的文案。
const asciiInput = (over: Partial<DecisionRightsInput> = {}): DecisionRightsInput => input({ locale: 'en', ...over })

const asciiIdentity = (over: Partial<AgentIdentity> = {}): AgentIdentity => identity({
  id: 'aid-a1', name: 'alice', owner: 'bob', toolAllowlist: [], delegations: [], ...over,
})

const asciiDelegation = (over: Partial<DelegationRecord> = {}): DelegationRecord => ({
  id: 'did-1', from: 'aid-a2', to: 'aid-a1', scope: 'run builds for me', toolAllowlist: ['terminal_exec', 'browser_navigate'],
  grantedAt: NOW - 1000, grantedBy: 'bob', ...over,
})

const ASCII_CARD: ResponsibilityCard = {
  deliveryStandard: 'nightly patrol complete', unitType: 'post', riskTier: 'medium', collabLevel: 5,
  primaryOwner: 'bob', escalation: ['page the on-call manager'], pauseConditions: ['gateway unreachable'], takerOver: 'carol',
  testCaseVersion: 'v1', costBudget: { limit: 100, unit: 'USD' }, maintainer: 'dave', deploymentLocation: 'local',
}

const asciiCardHolder = (card: Partial<ResponsibilityCard> = {}, over: Partial<AgentIdentity> = {}): AgentIdentity =>
  asciiIdentity({
    responsibilityCard: { ...ASCII_CARD, ...card },
    capabilityBoundary: { can: ['patrol'], cannot: ['change config'] },
    ...over,
  })

const asciiSnapshot = (over: Partial<PolicySnapshot> = {}): PolicySnapshot => snapshot({
  source: 'file',
  file: '/tmp/policies.json',
  doc: {
    version: 1,
    mode: 'permissive',
    rules: [
      { id: 'ask-git-push', name: 'ask before git push', enabled: true, priority: 10, action: 'require_approval', match: { tools: ['git'], categories: ['exec'], users: ['u-1'], profiles: ['dev'], argPattern: 'git\\s+push' } },
      { id: 'deny-secret', name: 'deny secrets', enabled: true, priority: 20, action: 'deny', match: { categories: ['read'] } },
      { id: 'readonly-allow', name: 'readonly-allow', enabled: true, priority: 1, action: 'allow', match: {} },
      { id: 'disabled-rule', name: 'disabled rule', enabled: false, priority: 30, action: 'deny', match: {} },
    ],
    updatedBy: 'bob',
  },
  ...over,
})

const asciiLadder = (level: AutonomyLadderEntry['level'], approvalPoints: string[] = []): AutonomyLadderEntry => ({
  target: 'repo-a', level, approvalPoints, updatedAt: NOW, updatedBy: 'bob',
  maxRiskTier: level === 'auto' ? 'high' : level === 'insight' ? 'low' : 'medium',
})

const PROBLEM_KEYS = ['master', 'managed', 'identities', 'policy', 'ladder'] as const
const CARD_LEVELS: Array<NonNullable<ResponsibilityCard['collabLevel']>> = [1, 2, 3, 4, 5]

/** 英文回包要过的形态：每个形态各过一遍「不含汉字」，再一起过「与中文回包结构相同」与「缺省语言等于显式 zh」。 */
const EN_SHAPES: Array<[string, Partial<DecisionRightsInput>]> = [
  ['总闸开', {}],
  ['总闸关', { enforceOn: false }],
  ['总闸被部署侧锁定为开', { managed: { version: 1, toolEnforceLocked: true, toolEnforce: 1 } }],
  ['总闸被部署侧锁定为关', { enforceOn: false, managed: { version: 1, toolEnforceLocked: true, toolEnforce: 0 } }],
  ['托管未锁定', { managed: { version: 1, toolEnforceLocked: false } }],
  ['托管禁用面有一条', { managed: { version: 1, extraDeniedTools: ['terminal_exec'] } }],
  ['托管禁用面有多条', { managed: { version: 1, extraDeniedTools: ['terminal_exec', 'browser_*'] } }],
  ['沙箱根配了且有隔离证明', { env: { HERMES_TOOL_SANDBOX_ROOTS: '/work', HERMES_TOOL_OS_SANDBOX_PROOF: 'container' } }],
  ['沙箱根配了但没有隔离证明', { env: { HERMES_TOOL_SANDBOX_ROOTS: '/work', HERMES_TOOL_OS_SANDBOX_PROOF: ' ' } }],
  ['沙箱根没配', { env: { HERMES_TOOL_SANDBOX_ROOTS: '', HERMES_TOOL_OS_SANDBOX_PROOF: 'container' } }],
  ['身份声明了白名单', { identities: [asciiIdentity({ toolAllowlist: ['read_file', 'write_file'] })] }],
  // 委托记录存在委托方（eve）名下、to 指向 alice：alice 是受托方，收到委托范围
  ['身份声明了白名单且收到委托范围', { identities: [asciiIdentity({ id: 'aid-a2', name: 'eve', delegations: [asciiDelegation()] }), asciiIdentity({ toolAllowlist: ['read_file'] })] }],
  ['身份只收到委托范围', { identities: [asciiIdentity({ id: 'aid-a2', name: 'eve', delegations: [asciiDelegation()] }), asciiIdentity({ toolAllowlist: [] })] }],
  ['身份已绑定运行档案', { identities: [asciiIdentity({ toolAllowlist: ['read_file'], runtimeBindings: { profiles: ['p-main'] } })] }],
  ['身份台账逃生门开', { identities: [asciiIdentity({ toolAllowlist: ['read_file'] })], env: { [IDENTITY_LEDGER_FAIL_OPEN_ENV]: '1' } }],
  ['身份没声明', { identities: [asciiIdentity()] }],
  ['网络名单没配', { env: { HERMES_BROWSER_ALLOWLIST: '', HERMES_BROWSER_DENYLIST: ' , ' } }],
  ['网络只配白名单', { env: { HERMES_BROWSER_ALLOWLIST: 'a.com, b.com' } }],
  ['网络只配黑名单', { env: { HERMES_BROWSER_DENYLIST: 'x.com' } }],
  ['网络黑白名单都配', { env: { HERMES_BROWSER_ALLOWLIST: 'a.com, b.com', HERMES_BROWSER_DENYLIST: 'x.com' } }],
  ['预算执法开', { env: { HERMES_BUDGET_ENFORCE: '1' } }],
  ['预算执法关', { env: { HERMES_BUDGET_ENFORCE: '0' } }],
  ['策略宽松', { policy: asciiSnapshot() }],
  ['策略严格', {
    policy: asciiSnapshot({
      doc: { version: 1, mode: 'strict', updatedBy: 'bob', rules: [{ id: 'allow-read', name: 'allow read', enabled: true, priority: 1, action: 'allow', match: { tools: ['read_file'] } }] },
    }),
  }],
  ['策略文件损坏', { policy: asciiSnapshot({ fatal: true, doc: null, problems: ['rules must be an array', 'mode must be permissive or strict'] }) }],
  ['策略文件损坏且没有说明', { policy: asciiSnapshot({ fatal: true, doc: null, problems: [] }) }],
  ['策略未配置', { policy: asciiSnapshot({ exists: false }) }],
  ['策略缺席', { policy: null }],
  ['策略取仓内默认包', { policy: asciiSnapshot({ source: 'builtin-default', file: null }) }],
  ['两轴执法开', { env: { HERMES_PROACTIVITY_ENFORCE: '1' } }],
  ['两轴执法关', { env: { HERMES_PROACTIVITY_ENFORCE: '0' } }],
  ['阶梯洞察档', { ladder: [asciiLadder('insight')] }],
  ['阶梯辅助档列了确认点', { ladder: [asciiLadder('assist', ['production deploy', 'delete files'])] }],
  ['阶梯辅助档没列确认点', { ladder: [asciiLadder('assist')] }],
  ['阶梯自动档', { ladder: [asciiLadder('auto')] }],
  ['阶梯不在位', { ladder: [] }],
  ['阶梯与全局档并存', { globalMode: 'default', ladder: [asciiLadder('auto')] }],
  ...SESSION_PERMISSION_MODES.map((mode): [string, Partial<DecisionRightsInput>] => [`全局权限档 ${mode}`, { globalMode: mode }]),
  ...PROBLEM_KEYS.map((key): [string, Partial<DecisionRightsInput>] => [`来源读取失败 ${key}`, { problems: { [key]: 'disk unavailable' } }]),
  ['五个来源都读取失败', {
    problems: { master: 'switch unavailable', managed: 'managed store unavailable', identities: 'identity store unavailable', policy: 'policy file unavailable', ladder: 'ladder store unavailable' },
  }],
  ['责任卡声明了协作等级', { identities: [asciiCardHolder()] }],
  ['责任卡没声明协作等级', { identities: [asciiCardHolder({ collabLevel: undefined })] }],
  ...CARD_LEVELS.map((level): [string, Partial<DecisionRightsInput>] => [`责任卡协作等级 AL${level}`, { identities: [asciiCardHolder({ collabLevel: level })] }]),
  ['责任卡有停手条件', { identities: [asciiCardHolder({ pauseConditions: ['gateway unreachable', 'disk full'] })] }],
  ['责任卡没有停手条件', { identities: [asciiCardHolder({ pauseConditions: [] })] }],
  ['责任卡有不做清单', { identities: [asciiCardHolder()] }],
  ['责任卡没有不做清单', { identities: [asciiIdentity({ responsibilityCard: ASCII_CARD, capabilityBoundary: { can: ['patrol'], cannot: [] } })] }],
  ['责任卡没有能力边界记录', { identities: [asciiIdentity({ responsibilityCard: ASCII_CARD })] }],
  ['责任卡有上报路径', { identities: [asciiCardHolder({ escalation: ['page the on-call manager', 'escalate to the platform team'] })] }],
  ['责任卡没有上报路径', { identities: [asciiCardHolder({ escalation: [] })] }],
  ['没有责任卡', { identities: [asciiIdentity()] }],
  ['全部机制在位', {
    managed: { version: 1, extraDeniedTools: ['terminal_exec'] },
    identities: [
      asciiIdentity({ toolAllowlist: ['read_file'], delegations: [asciiDelegation()], responsibilityCard: ASCII_CARD, capabilityBoundary: { can: [], cannot: ['change config'] } }),
      asciiCardHolder({ collabLevel: 2, pauseConditions: [], escalation: [] }, { id: 'aid-a2', name: 'eve' }),
    ],
    policy: asciiSnapshot(),
    ladder: [asciiLadder('assist', ['production deploy']), asciiLadder('insight', [], 'repo-b'), asciiLadder('auto', [], 'repo-c')],
    globalMode: 'default',
    env: {
      HERMES_BROWSER_ALLOWLIST: 'a.com', HERMES_BROWSER_DENYLIST: 'x.com',
      HERMES_TOOL_SANDBOX_ROOTS: '/work', HERMES_TOOL_OS_SANDBOX_PROOF: 'container',
      HERMES_BUDGET_ENFORCE: '1', HERMES_PROACTIVITY_ENFORCE: '1',
    },
  }],
]

/** 判定词编号：小写字母、连字符、下划线组成的短码。服务端自己拼的整句（声明清单的身份数、协作等级）不是编号。 */
const DECISION_WORD = /^[a-z_-]+$/

/** 去掉随语言变的文字字段，留下两种语言回包必须相同的骨架。 */
const skeleton = (report: DecisionRightsReport) => report.sections.map((s) => ({
  id: s.id,
  order: s.order,
  available: s.available,
  hasProblem: s.problem !== undefined,
  hasNote: s.note !== undefined,
  rows: s.rows.map((r) => ({
    id: r.id,
    decider: r.decider,
    // 判定词是给客户端按编号翻译的，两种语言回同一个编号；服务端自己拼的整句随语言变，两边都抹掉。
    decision: DECISION_WORD.test(r.decision) ? r.decision : '<sentence>',
    rules: r.rules,
    active: r.active,
    hasBoundary: r.boundary !== undefined,
    hasEscalation: r.escalation !== undefined,
    // 组织托管各行的责任人是读模型写的文案，随语言变；其余各行的责任人是数据自带的文字，两种语言必须相同。
    owner: r.id.startsWith('managed:') ? '<text>' : r.owner,
  })),
}))

describe('判断权地图：文案表', () => {
  it('中英两张表的键路径集合相等，函数也算键', () => {
    const zh = keyPaths(DECISION_RIGHTS_TEXT.zh)
    expect(keyPaths(DECISION_RIGHTS_TEXT.en)).toEqual(zh)
    // 守门自身不空过：确实走到了分组与函数键。
    expect(zh.length).toBeGreaterThan(140)
    expect(zh).toEqual(expect.arrayContaining(['labels.mode.bypassPermissions', 'policy.match.any', 'cards.outOfScope', 'problems.master']))
    expect(typeof DECISION_RIGHTS_TEXT.zh.problems.master).toBe('function')
    expect(typeof DECISION_RIGHTS_TEXT.en.identity.summary.decision).toBe('function')
  })

  it('英文表里没有汉字、中文标点与全角标点：字符串与函数源码都查', () => {
    const leaves = textLeaves(DECISION_RIGHTS_TEXT.en)
    expect(leaves.length).toBeGreaterThan(120)
    for (const [path, text] of leaves) expect(text, path).not.toMatch(CJK)
    // 对照：同一检查在中文表上必须命中，否则这条守门是空过的。
    expect(textLeaves(DECISION_RIGHTS_TEXT.zh).filter(([, text]) => CJK.test(text)).length).toBeGreaterThan(120)
  })

  it('三组枚举显示名按枚举键齐全：七个权限档、四类工具、三个协作圈', () => {
    expect(Object.keys(DECISION_RIGHTS_TEXT.en.labels.mode)).toEqual([...SESSION_PERMISSION_MODES])
    expect(Object.keys(DECISION_RIGHTS_TEXT.en.labels.category)).toEqual(['read', 'write', 'exec', 'network'])
    expect(Object.keys(DECISION_RIGHTS_TEXT.en.labels.tier)).toEqual(['human', 'collab', 'auto'])
  })

  it('中文表里由片段并成整句的输出，与改表前的写法逐字相同', () => {
    // 改表前这里先算出名单片段（没列时是「（未列）」）再拼进句子；现在是一句完整的文案。输出不能因此变一个字。
    const report = buildDecisionRights(input({ ladder: [{ target: 'repo', level: 'assist', approvalPoints: [], maxRiskTier: 'medium', updatedAt: NOW }] }))
    expect(row(report, 'autonomy-ladder', 'ladder:repo').escalation).toBe('人工确认点：（未列）')
  })
})

describe('判断权地图：英文回包', () => {
  it.each(EN_SHAPES)('逐字段不含汉字：%s', (name, over) => {
    expectNoCjk(JSON.stringify(buildDecisionRights(asciiInput(over))), name)
  })

  it('每个形态的英文回包都与同一输入的中文回包结构相同，判定词编号不变', () => {
    expect(EN_SHAPES.length).toBeGreaterThan(60)
    for (const [name, over] of EN_SHAPES) {
      const zh = buildDecisionRights(input(over))
      const en = buildDecisionRights(asciiInput(over))
      expect({ ...en, sections: skeleton(en) }, name).toEqual({ ...zh, sections: skeleton(zh) })
    }
  })

  it('每个形态不给语言与显式 zh 的回包相等', () => {
    for (const [name, over] of EN_SHAPES) {
      const implicit = buildDecisionRights(input(over))
      const explicit = buildDecisionRights(input({ ...over, locale: 'zh' }))
      expect(explicit, name).toStrictEqual(implicit)
      expect(JSON.stringify(explicit), name).toBe(JSON.stringify(implicit))
    }
  })

  it('语言参数不是 zh 也不是 en 时按中文返回，不报错', () => {
    expect(JSON.stringify(buildDecisionRights(input({ locale: 'fr' as never })))).toBe(JSON.stringify(buildDecisionRights(input())))
  })

  it('带数量与名单的句子：英文按数量变形，名单用逗号、分句用分号', () => {
    const one = buildDecisionRights(asciiInput({ identities: [asciiIdentity({ toolAllowlist: ['read_file'] })] }))
    expect(row(one, 'identity', 'identity:summary').decision).toBe('1 identity declares an allowlist')
    expect(row(one, 'identity', 'identity:aid-a1').boundary).toBe('Tool allowlist of 1 entry; no runtime profile bound, so this row is not in effect')
    // eve 持有授出记录（to 指向 alice）：alice 收到 2 项，eve 自己不因授出被收窄
    const many = buildDecisionRights(asciiInput({
      identities: [
        asciiIdentity({ toolAllowlist: ['read_file', 'write_file'] }),
        asciiIdentity({ id: 'aid-a2', name: 'eve', toolAllowlist: ['read_file'], delegations: [asciiDelegation()] }),
      ],
    }))
    expect(row(many, 'identity', 'identity:summary').decision).toBe('2 identities declare an allowlist')
    expect(row(many, 'identity', 'identity:aid-a1').boundary).toBe('Tool allowlist of 2 entries; received delegation scope of 2 entries (intersected with the allowlist while the delegation is active); no runtime profile bound, so this row is not in effect')
    expect(row(many, 'identity', 'identity:aid-a2').boundary).toBe('Tool allowlist of 1 entry; no runtime profile bound, so this row is not in effect')

    const policy = buildDecisionRights(asciiInput({ policy: asciiSnapshot() }))
    expect(row(policy, 'tool-policy', 'policy:ask-git-push').boundary).toBe('Tools: git; Categories: exec; Users: u-1; Profiles: dev; Arguments match /git\\s+push/')
    expect(row(policy, 'tool-policy', 'policy:ask-git-push').escalation).toBe('A retry after approval is allowed (one ticket, one execution)')
    expect(row(policy, 'tool-policy', 'policy:deny-secret')).toMatchObject({ boundary: 'Categories: read', escalation: 'Approval cannot override this rule; change the policy rule' })
    expect(row(policy, 'tool-policy', 'policy:readonly-allow')).toMatchObject({ subject: 'readonly-allow', boundary: 'Unrestricted (all tool calls)' })
    expect(section(policy, 'tool-policy').source).toBe('Deployment-side policy file /tmp/policies.json')
    expect(section(buildDecisionRights(asciiInput({ policy: asciiSnapshot({ source: 'builtin-default', file: null }) })), 'tool-policy').source)
      .toBe('Built-in default policy pack config/default-tool-policies.json (in effect when no policy is saved on the deployment side)')

    const net = buildDecisionRights(asciiInput({ env: { HERMES_BROWSER_ALLOWLIST: 'a.com, b.com', HERMES_BROWSER_DENYLIST: 'x.com' } }))
    expect(row(net, 'network', 'network:allow').boundary).toBe('Only these are allowed: a.com, b.com')
    expect(row(net, 'network', 'network:deny').boundary).toBe('Denied: x.com')

    const broken = buildDecisionRights(asciiInput({ policy: asciiSnapshot({ fatal: true, doc: null, problems: ['rules must be an array', 'bad mode'] }) }))
    expect(section(broken, 'tool-policy').problem).toBe('rules must be an array; bad mode')
    const silent = buildDecisionRights(asciiInput({ policy: asciiSnapshot({ fatal: true, doc: null, problems: [] }) }))
    expect(section(silent, 'tool-policy').problem).toBe('Policy file unavailable')
  })

  it('各节的固定句子：总闸、硬边界、阶梯、责任卡、权限档', () => {
    const lockedOn = buildDecisionRights(asciiInput({ managed: { version: 1, toolEnforceLocked: true, toolEnforce: 1 } }))
    expect(row(lockedOn, 'master', 'master')).toMatchObject({
      subject: 'Tool enforcement master switch', decision: 'on',
      boundary: 'Locked on by the deployment-side managed settings; the environment variable cannot change it',
      escalation: 'Change the deployment-side managed settings',
    })
    expect(row(buildDecisionRights(asciiInput({ enforceOn: false })), 'master', 'master').boundary).toBe('On by default; set HERMES_TOOL_ENFORCE=0 to turn it off')

    // 托管各行的责任人是读模型写的文案，不是数据自带的文字。
    expect(row(buildDecisionRights(asciiInput({ managed: { version: 1, extraDeniedTools: ['terminal_exec'] } })), 'managed', 'managed:0')).toMatchObject({
      subject: 'Organization-managed denial: terminal_exec', decision: 'deny', owner: 'Organization',
    })

    const sandbox = buildDecisionRights(asciiInput({ env: { HERMES_TOOL_SANDBOX_ROOTS: '/work', HERMES_TOOL_OS_SANDBOX_PROOF: '' } }))
    expect(row(sandbox, 'hard-boundaries', 'hard:sandbox-path').boundary).toBe('Sandbox roots: /work')
    expect(row(sandbox, 'hard-boundaries', 'hard:sandbox-terminal-unavailable')).toMatchObject({
      subject: 'Terminal execution without OS-level isolation proof in sandbox mode',
      boundary: 'With sandbox roots configured, terminal execution requires OS-level isolation proof (HERMES_TOOL_OS_SANDBOX_PROOF currently not declared)',
    })
    expect(row(buildDecisionRights(asciiInput()), 'hard-boundaries', 'hard:sandbox-path').boundary).toBe('No sandbox roots configured (HERMES_TOOL_SANDBOX_ROOTS); this rule is not evaluated')

    const ladder = buildDecisionRights(asciiInput({ ladder: [asciiLadder('insight'), asciiLadder('assist', ['production deploy']), asciiLadder('auto')] }))
    expect(section(ladder, 'autonomy-ladder').rows.map((r) => [r.subject, r.decision, r.boundary, r.escalation])).toEqual([
      ['Autonomy ladder: repo-a', 'insight', 'Read tools are allowed; other tools are denied and a human executes', 'Change the ladder tier'],
      ['Autonomy ladder: repo-a', 'assist', 'Risk cap medium; calls above it are denied', 'Human confirmation points: production deploy'],
      ['Autonomy ladder: repo-a', 'auto', 'Risk cap high; calls above it are denied', 'Stops only on exceptions and when the budget cap is reached'],
    ])
    expect(row(buildDecisionRights(asciiInput({ ladder: [asciiLadder('assist')] })), 'autonomy-ladder', 'ladder:repo-a').escalation).toBe('Human confirmation points: (not listed)')
    expect(section(buildDecisionRights(asciiInput()), 'autonomy-ladder').note).toBe('No autonomy ladder is configured')

    const cards = buildDecisionRights(asciiInput({
      identities: [
        asciiCardHolder(),
        asciiCardHolder({ collabLevel: undefined }, { id: 'aid-a2', name: 'eve' }),
        asciiCardHolder({ collabLevel: 1, pauseConditions: [], escalation: [] }, { id: 'aid-a3', name: 'mallory', capabilityBoundary: { can: ['patrol'], cannot: [] } }),
      ],
    }))
    expect(section(cards, 'responsibility-cards').rows.map((r) => [r.decision, r.boundary, r.escalation])).toEqual([
      ['Collaboration level AL5 (autonomy circle)', 'Risk tier medium; pause conditions: gateway unreachable; out of scope: change config', 'page the on-call manager'],
      ['Collaboration level not declared', 'Risk tier medium; pause conditions: gateway unreachable; out of scope: change config', 'page the on-call manager'],
      ['Collaboration level AL1 (human circle)', 'Risk tier medium', 'No escalation path listed'],
    ])
    expect(section(buildDecisionRights(asciiInput()), 'responsibility-cards').note).toBe('No identity has a responsibility card on file')

    const modes = buildDecisionRights(asciiInput({ globalMode: 'default' }))
    expect(row(modes, 'permission-modes', 'mode:default:write')).toMatchObject({
      subject: 'Permission mode default (ask before changes) · write tools',
      boundary: 'In this mode, this category of tools stops and waits for human approval',
      escalation: 'Retry after going through the approval flow, or lower the session mode for that profile',
      decision: 'ask', active: true,
    })
    expect(row(modes, 'permission-modes', 'mode:default:pass')).toMatchObject({
      subject: 'Permission mode default (ask before changes) · allowed directly', boundary: 'Allowed directly: read', decision: 'allow',
    })
    expect(row(modes, 'permission-modes', 'mode:bypassPermissions:pass').boundary).toBe('Allowed directly: read, write, exec, network')
    expect(row(modes, 'permission-modes', 'mode:readonly:exec')).toMatchObject({ subject: 'Permission mode read-only · exec tools', decision: 'deny' })
    expect(row(modes, 'permission-modes', 'chain:no-config')).toMatchObject({ subject: 'Neither a ladder nor a permission mode', decision: 'no-config', active: false })
  })

  it('数据自带的文字不翻译：按录入时的语言原样进英文回包', () => {
    const report = buildDecisionRights(input({
      locale: 'en',
      identities: [
        identity({ name: '记账助手', owner: '张三', toolAllowlist: ['read_file', 'write_file'] }),
        identity({
          id: 'aid-9', name: '夜巡助手',
          responsibilityCard: {
            deliveryStandard: '当班巡检无遗漏', unitType: 'post', riskTier: 'medium', collabLevel: 5,
            primaryOwner: '钱七', escalation: ['报值班经理'], pauseConditions: ['网关失联'], takerOver: '孙八',
            testCaseVersion: 'v1', costBudget: { limit: 100, unit: '元' }, maintainer: '周九', deploymentLocation: '本机',
          },
          capabilityBoundary: { can: ['巡检'], cannot: ['改配置'] },
        }),
      ],
      policy: snapshot({ source: 'file', file: '/tmp/策略.json' }),
      ladder: [{ target: 'coding-agent', level: 'assist', approvalPoints: ['上线'], maxRiskTier: 'medium', updatedAt: NOW, updatedBy: '赵六' }],
      problems: { master: '总闸读取失败：磁盘不可读' },
    }))
    expect(section(report, 'master')).toMatchObject({ available: false, problem: '总闸读取失败：磁盘不可读' })
    expect(section(report, 'identity').rows[0]).toMatchObject({
      subject: 'Identity allowlist: 记账助手',
      boundary: 'Tool allowlist of 2 entries; no runtime profile bound, so this row is not in effect',
      owner: '张三',
    })
    expect(section(report, 'tool-policy').source).toBe('Deployment-side policy file /tmp/策略.json')
    expect(row(report, 'tool-policy', 'policy:ask-git-push')).toMatchObject({
      subject: '推送先审', owner: '李四', decision: 'require_approval', escalation: 'A retry after approval is allowed (one ticket, one execution)',
    })
    expect(row(report, 'autonomy-ladder', 'ladder:coding-agent')).toMatchObject({
      subject: 'Autonomy ladder: coding-agent', owner: '赵六', boundary: 'Risk cap medium; calls above it are denied', escalation: 'Human confirmation points: 上线',
    })
    expect(section(report, 'responsibility-cards').rows[0]).toMatchObject({
      subject: '夜巡助手', decision: 'Collaboration level AL5 (autonomy circle)', owner: '钱七', escalation: '报值班经理',
      boundary: 'Risk tier medium; pause conditions: 网关失联; out of scope: 改配置',
    })
    // 策略文件自己的问题条目按原样拼，只有条目之间的分隔符随语言变。
    const broken = buildDecisionRights(input({ locale: 'en', policy: snapshot({ fatal: true, doc: null, problems: ['规则甲', '规则乙'] }) }))
    expect(section(broken, 'tool-policy').problem).toBe('规则甲; 规则乙')
  })
})

// 五个来源的读取函数只在下面这组用例里被钉成抛错（其余导出保持原样）；本文件其余用例走纯函数，
// 不调用它们。错误原文是 ASCII，回包里出现汉字只可能来自读模型自己的文案。
vi.mock('../../managedsettings/managed-settings', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../managedsettings/managed-settings')>()),
  loadManagedSettings: () => { throw new Error('managed store unavailable') },
}))
vi.mock('../../agentidentity/agent-identity', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../agentidentity/agent-identity')>()),
  listIdentities: () => { throw new Error('identity store unavailable') },
}))
vi.mock('../../toolpolicy/policy-store', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../toolpolicy/policy-store')>()),
  loadPolicySnapshot: () => { throw new Error('policy file unavailable') },
}))
vi.mock('../../autonomyladder/autonomy-ladder', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../autonomyladder/autonomy-ladder')>()),
  listLadder: () => { throw new Error('ladder store unavailable') },
}))
vi.mock('../../toolpipeline/enforce-gate', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../toolpipeline/enforce-gate')>()),
  masterSwitchOn: () => { throw new Error('master switch unavailable') },
}))

const READ_ENV_KEYS = [
  'HERMES_TOOL_SANDBOX_ROOTS', 'HERMES_TOOL_OS_SANDBOX_PROOF', 'HERMES_BROWSER_ALLOWLIST', 'HERMES_BROWSER_DENYLIST',
  'HERMES_BUDGET_ENFORCE', 'HERMES_PROACTIVITY_ENFORCE', 'HERMES_TOOL_ENFORCE_MODE',
] as const

/** readDecisionRights 读的是真实 process.env：换成固定值再跑，不让本机环境左右断言，跑完原样还回去。 */
function withReadEnv<T>(env: Record<string, string | undefined>, run: () => T): T {
  const saved = READ_ENV_KEYS.map((key) => [key, process.env[key]] as const)
  for (const key of READ_ENV_KEYS) {
    if (env[key] === undefined) delete process.env[key]
    else process.env[key] = env[key]
  }
  try {
    return run()
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
}

describe('readDecisionRights：文案随第二个参数返回', () => {
  const READ_ENV = {
    HERMES_TOOL_SANDBOX_ROOTS: '/work', HERMES_TOOL_OS_SANDBOX_PROOF: 'container',
    HERMES_BROWSER_ALLOWLIST: 'a.com', HERMES_BROWSER_DENYLIST: 'x.com',
    HERMES_BUDGET_ENFORCE: '1', HERMES_PROACTIVITY_ENFORCE: '1', HERMES_TOOL_ENFORCE_MODE: 'default',
  }
  const problemsOf = (report: DecisionRightsReport) =>
    Object.fromEntries(report.sections.filter((s) => s.problem !== undefined).map((s) => [s.id, s.problem]))

  it('五个来源都读不到：英文回包写英文的失败前缀，冒号后是错误原文', () => {
    const report = withReadEnv(READ_ENV, () => readDecisionRights(NOW, 'en'))
    expect(report.generatedAt).toBe(NOW)
    expect(report.enforceOn).toBe(false)
    expect(problemsOf(report)).toEqual({
      master: 'Failed to read the enforcement master switch: master switch unavailable',
      managed: 'Failed to read the managed settings: managed store unavailable',
      identity: 'Failed to read the identity roster: identity store unavailable',
      'responsibility-cards': 'Failed to read the identity roster: identity store unavailable',
      'tool-policy': 'Failed to read the tool policy: policy file unavailable',
      'autonomy-ladder': 'Failed to read the autonomy ladder: ladder store unavailable',
    })
    expectNoCjk(JSON.stringify(report), 'readDecisionRights(NOW, "en")')
  })

  it('同一个读取失败的现场：不给语言与给 zh 写中文的失败前缀，两种语言的回包结构相同', () => {
    const pair = withReadEnv(READ_ENV, (): [DecisionRightsReport, DecisionRightsReport] => [readDecisionRights(NOW), readDecisionRights(NOW, 'zh')])
    const [implicit, explicit] = pair
    expect(JSON.stringify(explicit)).toBe(JSON.stringify(implicit))
    expect(problemsOf(implicit)).toEqual({
      master: '总闸读取失败：master switch unavailable',
      managed: '托管配置读取失败：managed store unavailable',
      identity: '身份册读取失败：identity store unavailable',
      'responsibility-cards': '身份册读取失败：identity store unavailable',
      'tool-policy': '工具策略读取失败：policy file unavailable',
      'autonomy-ladder': '自治阶梯读取失败：ladder store unavailable',
    })
    const en = withReadEnv(READ_ENV, () => readDecisionRights(NOW, 'en'))
    expect({ ...en, sections: skeleton(en) }).toEqual({ ...implicit, sections: skeleton(implicit) })
  })
})
