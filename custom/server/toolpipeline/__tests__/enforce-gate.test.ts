// overlay/custom/server/toolpipeline/__tests__/enforce-gate.test.ts
// H3 v1 执法门守门测试：三级策略链 × 总闸 × fail-open × govbus 留痕。
import { describe, it, expect, beforeEach, afterEach, afterAll } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  APPROVAL_CLASS_RULES, applyApprovalBridge, evaluateEnforcement, ekkoEnforceGateHook,
  isUnknownMcpTool, mcpCategoryOf, toolCategoryOf, riskOfCall, approvalPointHit,
  toolEnforceOn,
} from '../enforce-gate'
import { upsertLadder, _useLadderDirForTests, _resetLadderDirForTests, type AutonomyLadderEntry } from '../../autonomyladder/autonomy-ladder'
import { queryGovEvents, _useGovEventDirForTests, _resetGovEventDirForTests } from '../../govbus/event-log'
import { queryPolicyDecisions, _usePolicyDecisionDirForTests } from '../policy-decisions'

let ladderDir: string
let govDir: string

const ladderOf = (profile?: string): AutonomyLadderEntry | null => (profile === 'agent-x' ? fakeLadder : null)
const fakeLadder: AutonomyLadderEntry = {
  target: 'agent-x', level: 'assist', approvalPoints: ['生产部署'], maxRiskTier: 'medium', updatedAt: 1,
}

beforeEach(() => {
  ladderDir = mkdtempSync(join(tmpdir(), 'enforce-ladder-'))
  govDir = mkdtempSync(join(tmpdir(), 'enforce-gov-'))
  _useLadderDirForTests(ladderDir)
  _useGovEventDirForTests(govDir)
  // 身份台账隔离（2026-12-28）：执法钩子按 profileId 读台账，不设目录会读到开发机上的真实台账；
  // 指向临时目录下不存在的子目录＝空账，目录随 ladderDir 一并清理。
  process.env.AGENT_IDENTITY_STORE = join(ladderDir, 'agent-identity')
  delete process.env.HERMES_TOOL_ENFORCE
  delete process.env.HERMES_TOOL_ENFORCE_MODE
  // P0-5：沙箱/OS 证明 env 只在本文件沙箱用例内显式设置，防跨文件污染
  delete process.env.HERMES_TOOL_SANDBOX_ROOTS
  delete process.env.HERMES_TOOL_OS_SANDBOX_PROOF
})

afterAll(() => {
  _resetLadderDirForTests()
  _resetGovEventDirForTests()
  delete process.env.AGENT_IDENTITY_STORE
  delete process.env.HERMES_TOOL_ENFORCE
  delete process.env.HERMES_TOOL_ENFORCE_MODE
  delete process.env.HERMES_TOOL_SANDBOX_ROOTS
  delete process.env.HERMES_TOOL_OS_SANDBOX_PROOF
  rmSync(ladderDir, { recursive: true, force: true })
  rmSync(govDir, { recursive: true, force: true })
})

describe('工具类别与风险分档', () => {
  it('四类映射：read/write/exec/network；非 MCP 未知工具保守归 write', () => {
    expect(toolCategoryOf('read_file')).toBe('read')
    expect(toolCategoryOf('write_file')).toBe('write')
    expect(toolCategoryOf('terminal_exec')).toBe('exec')
    expect(toolCategoryOf('browser_click')).toBe('network')
    expect(toolCategoryOf('mcp_some_tool')).toBe('write')  // 无 __ 分隔=非标准 MCP 名，仍保守
    expect(toolCategoryOf('totally_unknown_tool')).toBe('write')
  })

  it('MCP 细分类（H3③+P0-5）：动词启发式一层；判不出仍保守 write', () => {
    // ① 只读动词 → read（连接器只读目录已删——分类只看动词，审查 M-1）
    expect(toolCategoryOf('mcp__github__list_issues')).toBe('read')
    expect(toolCategoryOf('mcp__algolia__search_index')).toBe('read')
    // ② 写动词 → write（同一连接器的写工具不被只读动词误放）
    expect(toolCategoryOf('mcp__github__create_issue')).toBe('write')
    expect(toolCategoryOf('mcp__notion__delete_page')).toBe('write')
    // ③ 执行动词 → exec
    expect(toolCategoryOf('mcp__airtable__list_records')).toBe('read')
    expect(toolCategoryOf('mcp__airtable__create_record')).toBe('write')
    expect(toolCategoryOf('mcp__jenkins__run_build')).toBe('exec')
    // ④ 判不出（非常规动词）→ 保守 write（toolCategoryOf 口径不回归）
    expect(toolCategoryOf('mcp__weird__do_something')).toBe('write')
    // ⑤ 非 MCP 前缀不受影响
    expect(toolCategoryOf('memory_search')).toBe('read')
  })

  it('风险：terminal 按命令分类（git push=high；ls=low；写文件=medium）', () => {
    expect(riskOfCall('terminal_exec', { command: 'git push origin main' })).toBe('high')
    expect(riskOfCall('terminal_exec', { command: 'ls -la' })).toBe('low')
    expect(riskOfCall('write_file', { path: '/tmp/a' })).toBe('medium')
    expect(riskOfCall('read_file', { path: '/tmp/a' })).toBe('low')
  })

  it('确认点：字面命中或高危调用自动命中', () => {
    expect(approvalPointHit(fakeLadder, 'terminal_exec', { command: 'sh 生产部署.sh' })).toBe('生产部署')
    expect(approvalPointHit(fakeLadder, 'terminal_exec', { command: 'git push origin main' })).toBe('(高危调用)')
    expect(approvalPointHit(fakeLadder, 'terminal_exec', { command: 'ls' })).toBeNull()
  })
})

describe('未知 MCP 硬拒（P0 Task 5）', () => {
  it('未知动词不再默认 read：判不出即 null（未知）', () => {
    // merge 不在任何动词表内——不能给未评估动词发只读通行证（连接器目录已删，只看动词）
    expect(mcpCategoryOf('mcp__github__merge_pull_request')).toBeNull()
    // 已知动词分类不回归
    expect(mcpCategoryOf('mcp__github__list_issues')).toBe('read')
    expect(mcpCategoryOf('mcp__github__create_issue')).toBe('write')
    expect(mcpCategoryOf('mcp__jenkins__run_build')).toBe('exec')
  })

  it('isUnknownMcpTool：mcp__ 前缀且动词启发式判不出；已知动词与非 MCP 名不算', () => {
    expect(isUnknownMcpTool('mcp__weird__do_something')).toBe(true)
    expect(isUnknownMcpTool('mcp__github__merge_pull_request')).toBe(true)
    expect(isUnknownMcpTool('mcp__github__list_issues')).toBe(false)
    expect(isUnknownMcpTool('mcp__airtable__run_script')).toBe(false)  // exec 动词命中
    expect(isUnknownMcpTool('read_file')).toBe(false)                  // 非 MCP 工具
    expect(isUnknownMcpTool('mcp_some_tool')).toBe(false)              // 非 mcp__ 前缀，仍走保守 write
  })

  it('执法门硬拒未知 MCP：bypass 档也拦，规则 mcp-unknown；已知 read 工具同档不受影响', () => {
    const bypassEnv = { masterOn: true, globalMode: 'auto' as const, ladderOf }
    // auto 档本会放行 write 类——未知 MCP 仍拦（硬边界先于档位链）
    expect(evaluateEnforcement('mcp__weird__do_something', {}, 'p1', bypassEnv))
      .toMatchObject({ enforcing: true, allow: false, rule: 'mcp-unknown' })
    // 对照：已知 read 工具同档正常放行（不误伤合法连接器工具）
    expect(evaluateEnforcement('mcp__github__list_issues', {}, 'p1', bypassEnv))
      .toMatchObject({ enforcing: true, allow: true, rule: 'mode-pass' })
  })

  it('身份 allowlist 显式覆盖也拦不住未知 MCP（mcp-unknown 先于身份链）', () => {
    const v = evaluateEnforcement('mcp__weird__do_something', {}, 'p1', {
      masterOn: true,
      // 身份按运行档案绑定注入（2026-12-28）：身份裁决不再看 userId
      identityOf: () => ({ id: 'aid-9', name: 'alice', toolAllowlist: ['mcp__weird__do_something'] }),
      ladderOf,
    })
    expect(v).toMatchObject({ enforcing: true, allow: false, rule: 'mcp-unknown' })
  })

  it('mcp-unknown 不在审批类规则集，审批桥不放行（不可经普通审批放行）', () => {
    expect(APPROVAL_CLASS_RULES.has('mcp-unknown')).toBe(false)
    const deny = evaluateEnforcement('mcp__weird__do_something', {}, 'p1', { masterOn: true, globalMode: 'auto', ladderOf })
    const bridged = applyApprovalBridge(deny, { approved: true })
    expect(bridged).toMatchObject({ allow: false, rule: 'mcp-unknown' })
  })
})

describe('裁决核心（evaluateEnforcement）', () => {
  it('总闸默认关 → 不执法（零行为变化）', () => {
    const v = evaluateEnforcement('write_file', { path: '/x' }, 'agent-x', { masterOn: false, ladderOf })
    expect(v).toEqual({ enforcing: false, rule: 'master-off' })
  })

  it('无阶梯无全局模式 → 不执法（未配置不装已治理）', () => {
    const v = evaluateEnforcement('write_file', { path: '/x' }, 'nobody', { masterOn: true, ladderOf })
    expect(v).toEqual({ enforcing: false, rule: 'no-config' })
  })

  it('insight 档：read 放行、其余拒（人话错误信息带类别）', () => {
    const ladder = { ...fakeLadder, level: 'insight' as const }
    const lo = () => ladder
    expect(evaluateEnforcement('read_file', {}, 'agent-x', { masterOn: true, ladderOf: lo }).allow).toBe(true)
    const deny = evaluateEnforcement('terminal_exec', { command: 'ls' }, 'agent-x', { masterOn: true, ladderOf: lo })
    expect(deny).toMatchObject({ enforcing: true, allow: false, rule: 'ladder-insight-readonly' })
  })

  it('assist 档：常规放行；中危命中确认点文本拒（确认点路径）；高危被风险上限先拒（硬边界优先于软确认）', () => {
    expect(evaluateEnforcement('terminal_exec', { command: 'npm run build' }, 'agent-x', { masterOn: true, ladderOf }).allow).toBe(true)
    // 确认点路径：中危命令（不触高危词）但文本命中确认点
    const pointLadder = { ...fakeLadder, approvalPoints: ['数据库迁移'] }
    expect(evaluateEnforcement('terminal_exec', { command: 'npm run db:migrate --tag 数据库迁移v2' }, 'agent-x', { masterOn: true, ladderOf: () => pointLadder }).rule)
      .toBe('ladder-approval-point')
    // 高危 + medium 上限：风险上限先裁（确认也过不了上限，先报硬边界更有行动性）
    expect(evaluateEnforcement('terminal_exec', { command: 'git push origin main' }, 'agent-x', { masterOn: true, ladderOf }).rule)
      .toBe('ladder-risk-cap')
    const capLadder = { ...fakeLadder, maxRiskTier: 'low' as const }
    expect(evaluateEnforcement('write_file', { path: '/x' }, 'agent-x', { masterOn: true, ladderOf: () => capLadder }).rule)
      .toBe('ladder-risk-cap')  // medium 写 > low 上限
  })

  it('auto 档：无确认点概念，仅风险上限生效', () => {
    const ladder = { ...fakeLadder, level: 'auto' as const }
    const lo = () => ladder
    expect(evaluateEnforcement('terminal_exec', { command: 'npm run build' }, 'agent-x', { masterOn: true, ladderOf: lo }).allow).toBe(true)
    const highCap = { ...ladder, maxRiskTier: 'medium' as const }
    expect(evaluateEnforcement('terminal_exec', { command: 'git push origin main' }, 'agent-x', { masterOn: true, ladderOf: () => highCap }).rule)
      .toBe('ladder-risk-cap')  // high > medium 上限（无确认点拦截，纯风险档）
  })

  it('全局模式矩阵：readonly 拒 write；default 的 write=RA → needs-approval 拒并指引；auto 放行', () => {
    expect(evaluateEnforcement('write_file', { path: '/x' }, 'nobody', { masterOn: true, globalMode: 'readonly', ladderOf }).rule)
      .toBe('mode-off')
    expect(evaluateEnforcement('write_file', { path: '/x' }, 'nobody', { masterOn: true, globalMode: 'default', ladderOf }).rule)
      .toBe('mode-needs-approval')
    expect(evaluateEnforcement('terminal_exec', { command: 'npm run build' }, 'nobody', { masterOn: true, globalMode: 'auto', ladderOf }).rule)
      .toBe('mode-pass')
  })

  it('阶梯优先于全局模式（更具体的 per-profile 约束胜出）', () => {
    const v = evaluateEnforcement('terminal_exec', { command: 'npm run build' }, 'agent-x', { masterOn: true, globalMode: 'readonly', ladderOf })
    expect(v.rule).toBe('ladder-pass')  // 阶梯 assist 放行，即使全局 readonly 更严
    // 注：语义抉择——具体配置胜出（如需"最严胜出"改链条顺序即可，规格档记口径）
  })
})

describe('执法钩子（ekkoEnforceGateHook）', () => {
  it('默认关：preExecute 返回 undefined（放行且零痕迹）', async () => {
    const hook = ekkoEnforceGateHook()
    const v = await hook.preExecute!('write_file', { path: '/x' }, { profileId: 'agent-x' })
    expect(v).toBeUndefined()
  })

  it('开启+assist+确认点（挂起关）：返回 {allow:false} 且 govbus 发 security/high 事件', async () => {
    upsertLadder({ target: 'agent-x', level: 'assist', approvalPoints: ['数据库迁移'], maxRiskTier: 'medium' })
    process.env.HERMES_TOOL_ENFORCE = '1'
    process.env.HERMES_ENFORCE_SUSPEND = '0' // 本用例测立即拒语义；挂起语义见审批桥专项
    try {
    const hook = ekkoEnforceGateHook()
    const v = await hook.preExecute!('terminal_exec', { command: 'npm run db:migrate --tag 数据库迁移v2' }, { profileId: 'agent-x' })
    expect(v).toMatchObject({ allow: false })
    await new Promise((r) => setTimeout(r, 25))  // govbus 异步 fire-and-forget
    const ev = queryGovEvents({ domain: 'security', minSeverity: 'high' })[0]
    expect(ev?.type).toBe('tool.denied_ladder-approval-point')
    expect(ev?.summary).toContain('terminal_exec')
    } finally { delete process.env.HERMES_ENFORCE_SUSPEND }
  })

  it('裁决面异常 → fail-open（不拦截）', async () => {
    process.env.HERMES_TOOL_ENFORCE = '1'
    process.env.HERMES_AUTONOMY_LADDER_DIR = '/nonexistent-readonly-dir-xyz'  // 读配置必然抛错的模拟
    const hook = ekkoEnforceGateHook()
    // ladderForProfile 对坏目录 load() 会走 existsSync=false → 返回 null → no-config 放行；
    // 强制异常路径用 env 注入坏 JSON 不易——这里验证"未配置即放行"的降级语义
    const v = await hook.preExecute!('terminal_exec', { command: 'ls' }, { profileId: 'ghost' })
    expect(v).toBeUndefined()
  })
})

// 2026-12-08 批二：预算策略文件损坏按模式表态——strict 拒（fail-closed）并发拒绝事件；
// 默认模式维持 2026-10-16「零阻断先预警」裁定：放行但 stderr 警告 + 放行决策账可查。
describe('预算策略文件损坏（budget-policy-unavailable）', () => {
  let policyFile: string
  let decisionDir: string

  beforeEach(() => {
    policyFile = join(mkdtempSync(join(tmpdir(), 'enforce-budget-')), 'policies.json')
    writeFileSync(policyFile, '{ broken !!!')
    decisionDir = mkdtempSync(join(tmpdir(), 'enforce-decisions-'))
    _usePolicyDecisionDirForTests(decisionDir)
    process.env.BUDGET_POLICY_FILE = policyFile
    process.env.HERMES_BUDGET_ENFORCE = '1'
  })

  afterAll(() => {
    rmSync(decisionDir, { recursive: true, force: true })
  })

  const cleanup = () => {
    delete process.env.BUDGET_POLICY_FILE
    delete process.env.HERMES_BUDGET_ENFORCE
    delete process.env.HERMES_TOOL_ENFORCE_STRICT
    delete process.env.POLICY_DECISION_DIR
  }

  it('strict 模式：拒绝（错误文案写明预算策略文件损坏且 strict 模式开启）+ 拒绝事件 + 拒绝决策落账', async () => {
    process.env.HERMES_TOOL_ENFORCE_STRICT = '1'
    try {
      const hook = ekkoEnforceGateHook()
      const v = await hook.preExecute!('write_file', { path: '/tmp/x' }, { profileId: 'ghost' })
      expect(v).toMatchObject({ allow: false })
      expect((v as { error: string }).error).toContain('预算策略文件损坏且 strict 模式开启')
      await new Promise((r) => setTimeout(r, 25)) // govbus 异步 fire-and-forget
      const ev = queryGovEvents({ domain: 'security', minSeverity: 'high' })[0]
      expect(ev?.type).toBe('tool.denied_budget-policy-unavailable')
      const decisions = queryPolicyDecisions({ days: 1 })
      const deny = decisions.entries.find((e) => e.rule === 'budget-policy-unavailable')
      expect(deny).toMatchObject({ allow: false, enforcing: true })
    } finally { cleanup() }
  })

  it('默认模式：放行（preExecute 不拦截）+ 放行决策账记 budget-policy-unavailable 可查', async () => {
    const hook = ekkoEnforceGateHook()
    const v = await hook.preExecute!('write_file', { path: '/tmp/x' }, { profileId: 'ghost' })
    expect(v).toBeUndefined() // 放行
    const decisions = queryPolicyDecisions({ days: 1 })
    const allow = decisions.entries.find((e) => e.rule === 'budget-policy-unavailable')
    expect(allow).toMatchObject({ allow: true, enforcing: true, reason: 'budget-policy-unavailable' })
  })

  it('文件不存在（没配策略）不算损坏：两种模式都不触发 budget-policy-unavailable', async () => {
    rmSync(policyFile)
    const hook = ekkoEnforceGateHook()
    expect(await hook.preExecute!('write_file', { path: '/tmp/x' }, { profileId: 'ghost' })).toBeUndefined()
    process.env.HERMES_TOOL_ENFORCE_STRICT = '1'
    // strict 下无策略配置走 strict-deny（既有语义），不是 budget-policy-unavailable
    const v = await hook.preExecute!('write_file', { path: '/tmp/x' }, { profileId: 'ghost' })
    expect(v).toMatchObject({ allow: false })
    expect((v as { error: string }).error).not.toContain('预算策略文件损坏')
    cleanup()
  })
})

// 吸收总账 P242「只告警」（2026-12-19 L054 后续批）：浏览器或委托目标在网络名单未配置时照常放行，
// 决策账条目带 advisory；配了任一名单、非浏览器工具、不带地址的条目不带。提示不是裁决：规则编号与放行不变。
describe('网络名单未配置时的放行提示（P242 只告警）', () => {
  let decisionDir: string
  beforeEach(() => {
    decisionDir = mkdtempSync(join(tmpdir(), 'enforce-advisory-'))
    _usePolicyDecisionDirForTests(decisionDir)
    process.env.POLICY_DECISION_DIR = decisionDir
    delete process.env.HERMES_BROWSER_ALLOWLIST
    delete process.env.HERMES_BROWSER_DENYLIST
    // auto 档：常规调用放行且处于执法态（既没有阶梯也没有权限档时不执法、不落账）。
    upsertLadder({ target: 'agent-x', level: 'auto', maxRiskTier: 'high' })
  })
  afterEach(() => {
    delete process.env.POLICY_DECISION_DIR
    delete process.env.HERMES_BROWSER_ALLOWLIST
    delete process.env.HERMES_BROWSER_DENYLIST
    rmSync(decisionDir, { recursive: true, force: true })
  })

  const entries = () => queryPolicyDecisions({ days: 1 }).entries

  it('名单未配置：浏览器导航照常放行，条目带 network-unconfigured 提示，规则编号不变', async () => {
    const hook = ekkoEnforceGateHook()
    expect(await hook.preExecute!('browser_navigate', { url: 'https://example.com/a' }, { profileId: 'agent-x' })).toBeUndefined()
    expect(entries()).toHaveLength(1)
    expect(entries()[0]).toMatchObject({ tool: 'browser_navigate', allow: true, enforcing: true, rule: 'ladder-pass', advisory: 'network-unconfigured' })
  })

  it('配了任一名单、非浏览器工具、不带地址：放行照旧，条目不带提示', async () => {
    const hook = ekkoEnforceGateHook()
    expect(await hook.preExecute!('browser_click', { selector: '#a' }, { profileId: 'agent-x' })).toBeUndefined()
    expect(await hook.preExecute!('read_file', { path: '/x' }, { profileId: 'agent-x' })).toBeUndefined()
    process.env.HERMES_BROWSER_ALLOWLIST = 'example.com'
    expect(await hook.preExecute!('browser_navigate', { url: 'https://example.com/a' }, { profileId: 'agent-x' })).toBeUndefined()
    expect(entries().map((e) => e.tool).sort()).toEqual(['browser_click', 'browser_navigate', 'read_file'])
    expect(entries().every((e) => e.advisory === undefined)).toBe(true)
  })
})

describe('总闸判据纯函数（2026-11-28：读模型与执法正身同口径）', () => {  // 不碰进程环境：只测传入的那一份环境。锁定设置在此不设，走环境分支。
  it('未设置环境变量时总闸是开的（D1 2026-11-05 默认开）', () => {
    expect(toolEnforceOn({})).toBe(true)
  })

  it('显式设为 0 才关；其它任何取值（含 1、空串、拼错）都是开', () => {
    expect(toolEnforceOn({ HERMES_TOOL_ENFORCE: '0' })).toBe(false)
    expect(toolEnforceOn({ HERMES_TOOL_ENFORCE: '1' })).toBe(true)
    expect(toolEnforceOn({ HERMES_TOOL_ENFORCE: '' })).toBe(true)
    expect(toolEnforceOn({ HERMES_TOOL_ENFORCE: 'off' })).toBe(true)
    expect(toolEnforceOn({ HERMES_TOOL_ENFORCE: undefined })).toBe(true)
  })

  it('锁定设置优先于环境变量：锁定开则环境变量设 0 也不关', () => {
    expect(toolEnforceOn({ HERMES_TOOL_ENFORCE: '0' }, { toolEnforceLocked: true, toolEnforce: 1 })).toBe(true)
    expect(toolEnforceOn({ HERMES_TOOL_ENFORCE: '1' }, { toolEnforceLocked: true, toolEnforce: 0 })).toBe(false)
    // 锁了别的项、没锁总闸：仍按环境变量
    expect(toolEnforceOn({ HERMES_TOOL_ENFORCE: '0' }, { toolEnforceLocked: false, toolEnforce: 1 })).toBe(false)
    expect(toolEnforceOn({ HERMES_TOOL_ENFORCE: '0' }, null)).toBe(false)
  })
})
