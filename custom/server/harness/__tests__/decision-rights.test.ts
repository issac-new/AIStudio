// 判断权地图单元与漂移守门（2026-12-19 吸收 L054）：纯函数各节、总闸关闭的逐行标注、
// 读取失败的分节隔离；守门按执法门源码里的规则编号联合双向核对——地图多出的是悬空引用，
// 联合里多出的是地图漏画。
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  DECISION_RIGHTS_RULE_IDS,
  buildDecisionRights,
  type DecisionRightsInput,
  type DecisionRightRow,
} from '../decision-rights'
import { modeDecision, type PermissionMode, type ToolCategory } from '../../permmodes/permission-modes'
import { SESSION_PERMISSION_MODES } from '../../permmodes/session-mode-store'
import type { AgentIdentity } from '../../agentidentity/agent-identity'
import type { PolicySnapshot } from '../../toolpolicy/tool-policy'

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
    expect(notes.network).toBe('白名单与黑名单都未配置：浏览器目标不受域名限制')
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

  it('身份白名单：声明了清单的身份逐个成行并带责任人，另加一行总览', () => {
    const report = buildDecisionRights(input({
      identities: [
        identity({ id: 'aid-1', name: '记账助手', owner: '张三', toolAllowlist: ['read_file', 'write_file'] }),
        identity({ id: 'aid-2', name: '没清单的', owner: '王五', toolAllowlist: [] }),
      ],
    }))
    const s = section(report, 'identity')
    expect(s.available).toBe(true)
    expect(s.rows.map((r) => r.id)).toEqual(['identity:aid-1', 'identity:summary'])
    expect(s.rows[0]).toMatchObject({ subject: '身份白名单 记账助手', decider: 'policy', decision: 'allowlist', owner: '张三', rules: ['identity-tool-denied'] })
    expect(s.rows[0].boundary).toContain('工具白名单 2 项')
    expect(s.rows[1].rules).toEqual(['identity-pass'])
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
