// 执法门 P0-1/P2-5 守门：身份工具白名单、沙箱路径、浏览器域名、放行决策账。
// P0 Task 5 增：真实路径沙箱（cwd 解析/realpath canonicalize/symlink 逃逸）与沙箱终端证明。
// P1 Task 1 增：OS 沙箱证明可观测化（osSandboxAttestation/declaredOnly 事件）与
// 无 context 相对路径观测事件（skippedNoContext 第三返回形态）。
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  APPROVAL_CLASS_RULES,
  applyApprovalBridge,
  ekkoEnforceGateHook,
  evaluateEnforcement,
  osSandboxAttestation,
  sandboxNetworkViolation,
  sandboxPathViolation,
  toolAllowedByList,
  IDENTITY_LEDGER_FAIL_OPEN_ENV,
  _resetIdentityCacheForTests,
  _resetIdentityLedgerSeenForTests,
  type IdentityLite,
} from '../enforce-gate'
import { queryPolicyDecisions } from '../policy-decisions'
import { delegate, registerIdentity, revokeDelegation } from '../../agentidentity/agent-identity'
import { queryGovEvents } from '../../govbus/event-log'

const dirs: string[] = []

function tmp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}

beforeEach(() => {
  process.env.POLICY_DECISION_DIR = tmp('policy-dec-')
  process.env.AGENT_IDENTITY_STORE = tmp('agent-identity-')
  process.env.HERMES_GOV_EVENT_DIR = tmp('gov-events-')
  process.env.HERMES_TOOL_ENFORCE = '1'
  delete process.env.HERMES_TOOL_ENFORCE_MODE
  delete process.env.HERMES_TOOL_SANDBOX_ROOTS
  delete process.env.HERMES_TOOL_OS_SANDBOX_PROOF
  delete process.env.HERMES_BROWSER_ALLOWLIST
  delete process.env.HERMES_BROWSER_DENYLIST
})

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  delete process.env.POLICY_DECISION_DIR
  delete process.env.AGENT_IDENTITY_STORE
  delete process.env.HERMES_GOV_EVENT_DIR
  delete process.env.HERMES_TOOL_ENFORCE
  delete process.env.HERMES_TOOL_ENFORCE_MODE
  delete process.env.HERMES_TOOL_SANDBOX_ROOTS
  delete process.env.HERMES_TOOL_OS_SANDBOX_PROOF
  delete process.env.HERMES_BROWSER_ALLOWLIST
  delete process.env.HERMES_BROWSER_DENYLIST
})

const identity = (allowlist: string[]): IdentityLite => ({ id: 'aid-001', name: 'alice', toolAllowlist: allowlist })

// 2026-12-28 起（规格 2026-12-27-l063-pending-absorb-landing）：身份按运行档案绑定取（evaluateEnforcement 的第三参
// profileId 经 identityOf 解析），登录账号的 userId 不再参与；delegationAllowlist 是该身份「收到的」委托并集。
describe('身份工具白名单（P0-1；按运行档案绑定取身份）', () => {
  it('白名单支持精确与 prefix* 通配', () => {
    expect(toolAllowedByList('read_file', ['read_file'])).toBe(true)
    expect(toolAllowedByList('kanban_create', ['kanban_*'])).toBe(true)
    expect(toolAllowedByList('kanban_create', ['read_*'])).toBe(false)
  })

  it('命中白名单且无阶梯/模式时放行，规则 identity-pass', () => {
    const v = evaluateEnforcement('read_file', {}, 'p1', {
      masterOn: true,
      identityOf: () => identity(['read_file']),
    })
    expect(v).toMatchObject({ enforcing: true, allow: true, rule: 'identity-pass' })
  })

  it('未命中白名单硬拒，规则 identity-tool-denied', () => {
    const v = evaluateEnforcement('terminal_exec', { command: 'rm -rf /' }, 'p1', {
      masterOn: true,
      identityOf: () => identity(['read_file']),
    })
    expect(v).toMatchObject({ enforcing: true, allow: false, rule: 'identity-tool-denied' })
    if (v.enforcing && !v.allow) expect(v.error).toContain('terminal_exec')
  })

  it('身份 allowlist 与收到的委托范围同时校验：任一未覆盖即拒绝', () => {
    const dual: IdentityLite = { id: 'aid-1', name: 'alice', toolAllowlist: ['read_file', 'terminal_exec'], delegationAllowlist: ['read_file'] }
    const run = (tool: string, id: IdentityLite) => evaluateEnforcement(tool, {}, 'p1', { masterOn: true, identityOf: () => id })
    expect(run('read_file', dual)).toMatchObject({ enforcing: true, allow: true })
    expect(run('terminal_exec', dual)).toMatchObject({ enforcing: true, allow: false, rule: 'identity-tool-denied' })
    // 身份白名单为空=未声明，只按收到的委托范围校验
    const delegOnly: IdentityLite = { id: 'aid-2', name: 'bob', toolAllowlist: [], delegationAllowlist: ['terminal_exec'] }
    expect(run('terminal_exec', delegOnly)).toMatchObject({ enforcing: true, allow: true })
    expect(run('read_file', delegOnly)).toMatchObject({ enforcing: true, allow: false })
  })

  it('未绑定档案、解析不到身份、空白名单=未声明，不改变既有 no-config 行为', () => {
    // 运行没绑档案（没有注入身份解析）
    expect(evaluateEnforcement('terminal_exec', {}, 'p1', { masterOn: true })).toMatchObject({ enforcing: false, rule: 'no-config' })
    // 解析钩返回 null（档案没被任何身份绑定）
    expect(evaluateEnforcement('terminal_exec', {}, 'p1', { masterOn: true, identityOf: () => null })).toMatchObject({ enforcing: false, rule: 'no-config' })
    // 绑定了但白名单为空
    expect(evaluateEnforcement('terminal_exec', {}, 'p1', {
      masterOn: true, identityOf: () => identity([]),
    })).toMatchObject({ enforcing: false, rule: 'no-config' })
  })

  it('裁决核心把运行档案交给解析钩，不把 userId 交给它', () => {
    const byProfile = (key?: string) => (key === 'p-bound' ? identity(['read_file']) : null)
    // userId 是别的串、档案绑定了：按身份裁决
    expect(evaluateEnforcement('read_file', {}, 'p-bound', { masterOn: true, userId: 'someone-else', identityOf: byProfile }))
      .toMatchObject({ enforcing: true, allow: true, rule: 'identity-pass' })
    // userId 恰是绑定档案名、档案没绑定：不按身份执法（登录账号 id 与台账的键对不上，不许再按它取）
    expect(evaluateEnforcement('terminal_exec', {}, 'p-other', { masterOn: true, userId: 'p-bound', identityOf: byProfile }))
      .toMatchObject({ enforcing: false, rule: 'no-config' })
  })
})

describe('沙箱硬边界（P2-5）', () => {
  it('显式路径超出沙箱根拒绝，根内放行；相对路径无基准返回 skippedNoContext 标记（P1 Task 1）', () => {
    expect(sandboxPathViolation('terminal_exec', { cwd: '/etc' }, ['/workspace'])).toBe('/etc')
    expect(sandboxPathViolation('terminal_exec', { cwd: '/workspace/repo' }, ['/workspace'])).toBeNull()
    expect(sandboxPathViolation('write_file', { path: '/tmp/x' }, ['/workspace'])).toBe('/tmp/x')
    // P1 Task 1：ROOTS 配置+无 context 不再静默 null——显式标记由调用方落观测事件
    expect(sandboxPathViolation('write_file', { path: 'relative/x' }, ['/workspace'])).toEqual({ skippedNoContext: true })
  })

  it('未配置根时不检查（不假装有沙箱）', () => {
    expect(sandboxPathViolation('terminal_exec', { cwd: '/etc' }, [])).toBeNull()
  })

  it('执法门对越界路径返回 sandbox-path', () => {
    process.env.HERMES_TOOL_SANDBOX_ROOTS = '/workspace'
    const v = evaluateEnforcement('terminal_exec', { cwd: '/etc' }, 'p1', { masterOn: true })
    expect(v).toMatchObject({ enforcing: true, allow: false, rule: 'sandbox-path' })
  })

  it('预算耗尽标记为硬边界 budget-exceeded', () => {
    const v = evaluateEnforcement('read_file', {}, 'p1', { masterOn: true, budgetBlocked: true })
    expect(v).toMatchObject({ enforcing: true, allow: false, rule: 'budget-exceeded' })
  })

  it('浏览器域名策略：denylist 优先、allowlist 外拒绝、无规则放行', () => {
    expect(sandboxNetworkViolation('browser_navigate', { url: 'https://evil.example/x' })).toBeNull()
    process.env.HERMES_BROWSER_DENYLIST = 'evil.example'
    expect(sandboxNetworkViolation('browser_navigate', { url: 'https://evil.example/x' })).toContain('denylist')
    delete process.env.HERMES_BROWSER_DENYLIST
    process.env.HERMES_BROWSER_ALLOWLIST = 'good.example'
    expect(sandboxNetworkViolation('browser_navigate', { url: 'https://other.example' })).toContain('allowlist')
    expect(sandboxNetworkViolation('browser_navigate', { url: 'https://good.example/a' })).toBeNull()
    expect(sandboxNetworkViolation('browser_click', { selector: '#a' })).toBeNull()
  })
})

describe('真实路径沙箱（P0 Task 5：相对路径按真实 cwd 解析 + realpath canonicalize）', () => {
  it('相对路径按真实 cwd 解析：越出根拒、根内放行；无基准返回 skippedNoContext 标记', () => {
    const root = tmp('sandbox-rel-')
    expect(sandboxPathViolation('read_file', { path: '../outside.txt' }, [root], { cwd: root })).not.toBeNull()
    expect(sandboxPathViolation('read_file', { path: 'notes/a.txt' }, [root], { cwd: root })).toBeNull()
    // cwd 缺席时 workspaceRoot 兜底（上游 AgentToolContext 两字段都可得）
    expect(sandboxPathViolation('write_file', { path: '../escape.txt' }, [root], { workspaceRoot: root })).not.toBeNull()
    expect(sandboxPathViolation('write_file', { path: 'ok.txt' }, [root], { workspaceRoot: root })).toBeNull()
    // 无基准的相对路径返回显式标记（P1 Task 1：可见性——裁决层无法确定基准不猜，
    // 但不再静默：调用方按 skippedNoContext 落观测事件）
    expect(sandboxPathViolation('write_file', { path: 'relative/x' }, [root])).toEqual({ skippedNoContext: true })
  })

  it('symlink 逃逸可检出：根内符号链指向根外即越界；根内链不误伤', () => {
    const root = tmp('sandbox-sym-')
    const outside = tmp('sandbox-outside-')
    mkdirSync(join(root, 'real'), { recursive: true })
    writeFileSync(join(outside, 'secret.txt'), 'x')
    symlinkSync(outside, join(root, 'leak'))              // 逃逸链：root/leak → 根外目录
    symlinkSync(join(root, 'real'), join(root, 'alias'))  // 根内链：root/alias → root/real
    expect(sandboxPathViolation('read_file', { path: join(root, 'leak', 'secret.txt') }, [root])).not.toBeNull()
    expect(sandboxPathViolation('read_file', { path: 'leak/secret.txt' }, [root], { cwd: root })).not.toBeNull()
    expect(sandboxPathViolation('read_file', { path: join(root, 'alias', 'f.txt') }, [root])).toBeNull()
  })

  it('悬垂 symlink 逃逸可检出：末段悬垂链（目标不存在）不算「根内名字」', () => {
    // root/danglink → outside/created.txt（目标不存在）。检查若只按「名字在根内」放行，
    // open('w') 会经 POSIX 悬垂链接在根外创建文件——这是检查时已存在的恶意状态。
    const root = tmp('sandbox-dang-')
    const outside = tmp('sandbox-dang-outside-')
    symlinkSync(join(outside, 'created.txt'), join(root, 'danglink'))
    expect(sandboxPathViolation('write_file', { path: join(root, 'danglink') }, [root])).not.toBeNull()
    expect(sandboxPathViolation('write_file', { path: 'danglink' }, [root], { cwd: root })).not.toBeNull()
  })

  it('悬垂 symlink 逃逸可检出：中间段悬垂链同样越界', () => {
    // root/mid → outside/deep（deep 不存在）；经 root/mid/x.txt 写入会落在根外。
    const root = tmp('sandbox-dang-mid-')
    const outside = tmp('sandbox-dang-mid-outside-')
    symlinkSync(join(outside, 'deep'), join(root, 'mid'))
    expect(sandboxPathViolation('write_file', { path: join(root, 'mid', 'x.txt') }, [root])).not.toBeNull()
    // 对照：根内悬垂链（目标在根内且不存在）不误伤
    symlinkSync(join(root, 'pending.txt'), join(root, 'inroot-dang'))
    expect(sandboxPathViolation('write_file', { path: join(root, 'inroot-dang') }, [root])).toBeNull()
  })

  it('不存在目标回溯最近存在祖先：根内深路径放行，借 .. 越出的不存在路径拒', () => {
    const root = tmp('sandbox-deep-')
    expect(sandboxPathViolation('write_file', { path: join(root, 'a', 'b', 'c.txt') }, [root])).toBeNull()
    expect(sandboxPathViolation('write_file', { path: join(root, '..', '..', 'stash.txt') }, [root])).not.toBeNull()
  })

  it('~ 展开仍按真实 home 判定（隔离 HOME 必在临时根外）', () => {
    const root = tmp('sandbox-home-')
    expect(sandboxPathViolation('read_file', { path: '~/outside-sandbox-probe.txt' }, [root])).not.toBeNull()
  })

  it('root 不可规范化（symlink 环）时 fail-closed：显式路径一律判越界', () => {
    const root = tmp('sandbox-loop-')
    symlinkSync(join(root, 'a'), join(root, 'b'))
    symlinkSync(join(root, 'b'), join(root, 'a'))
    expect(sandboxPathViolation('write_file', { path: join(root, 'x.txt') }, [join(root, 'b')])).not.toBeNull()
  })
})

describe('沙箱终端证明（P0 Task 5：sandbox-terminal-unavailable）', () => {
  it('roots 配置即沙箱模式：terminal/code 无真实 OS 沙箱证明硬拒', () => {
    const root = tmp('sandbox-term-')
    process.env.HERMES_TOOL_SANDBOX_ROOTS = root
    const v = evaluateEnforcement('terminal_exec', { command: 'cat /etc/passwd', cwd: root }, 'p1', { masterOn: true })
    expect(v).toMatchObject({ enforcing: true, allow: false, rule: 'sandbox-terminal-unavailable' })
    expect(evaluateEnforcement('code_exec', { code: 'print(1)' }, 'p1', { masterOn: true }).rule)
      .toBe('sandbox-terminal-unavailable')
    // 路径越界的 terminal 报更具体的 sandbox-path（既有断言语义不回退）
    expect(evaluateEnforcement('terminal_exec', { command: 'ls', cwd: '/etc' }, 'p1', { masterOn: true }).rule)
      .toBe('sandbox-path')
  })

  it('合法证明（container）解锁终端门；Shell 文本检查类声明不算证明', () => {
    const root = tmp('sandbox-proof-')
    process.env.HERMES_TOOL_SANDBOX_ROOTS = root
    process.env.HERMES_TOOL_OS_SANDBOX_PROOF = 'container'
    // 有证明且无其他策略 → 不再因沙箱拒绝（no-config 不执法）
    expect(evaluateEnforcement('terminal_exec', { command: 'ls', cwd: root }, 'p1', { masterOn: true }).rule)
      .toBe('no-config')
    process.env.HERMES_TOOL_OS_SANDBOX_PROOF = 'shell-audit'  // 命令文本审计≠OS 级隔离
    expect(evaluateEnforcement('terminal_exec', { command: 'ls', cwd: root }, 'p1', { masterOn: true }).rule)
      .toBe('sandbox-terminal-unavailable')
  })

  it('未配置 roots 时无终端证明门（不假装有沙箱）', () => {
    expect(evaluateEnforcement('terminal_exec', { command: 'ls' }, 'p1', { masterOn: true }).rule).toBe('no-config')
  })

  it('sandbox-terminal-unavailable 不在审批类规则集，审批桥不放行', () => {
    const root = tmp('sandbox-term-bridge-')
    process.env.HERMES_TOOL_SANDBOX_ROOTS = root
    expect(APPROVAL_CLASS_RULES.has('sandbox-terminal-unavailable')).toBe(false)
    const deny = evaluateEnforcement('terminal_exec', { command: 'ls', cwd: root }, 'p1', { masterOn: true })
    const bridged = applyApprovalBridge(deny, { approved: true })
    expect(bridged).toMatchObject({ allow: false, rule: 'sandbox-terminal-unavailable' })
  })
})

describe('执法钩子：真实执行上下文透传（P0 Task 5）', () => {
  it('钩子透传真实 cwd：相对路径越界在钩子层被拦，根内放行', async () => {
    const root = tmp('sandbox-hook-')
    process.env.HERMES_TOOL_SANDBOX_ROOTS = root
    const hook = ekkoEnforceGateHook()
    const denied = await hook.preExecute?.('write_file', { path: '../leak.txt' }, { profileId: 'p1', cwd: root })
    expect(denied).toMatchObject({ allow: false })
    expect((denied as { error?: string } | undefined)?.error).toContain('../leak.txt')
    const ok = await hook.preExecute?.('write_file', { path: 'inside.txt' }, { profileId: 'p1', cwd: root })
    expect(ok).toBeUndefined()  // 根内且无其他策略 → no-config 不拦
  })
})

describe('执法钩子：按运行档案绑定取身份与放行决策账（P0-2；2026-12-28 改按 profileId）', () => {
  it('身份绑定了档案：该档案的运行按身份裁决，放行与拒绝都落决策账；userId 不再参与解析', async () => {
    const reg = registerIdentity({
      name: 'alice', kind: 'agent', owner: 'ops', toolAllowlist: ['read_file'], runtimeBindings: { profiles: ['p-alice'] },
    }, 'test')
    expect(reg.ok).toBe(true)
    const hook = ekkoEnforceGateHook()
    await hook.preExecute?.('read_file', { path: '/a' }, { profileId: 'p-alice', sessionId: 's1' })
    const denied = await hook.preExecute?.('terminal_exec', { command: 'x' }, { profileId: 'p-alice', sessionId: 's1' })
    expect(denied).toMatchObject({ allow: false })
    // 改前的口径是 userId 等于身份名或编号就取身份；现在 userId 与身份名相同但档案没绑定，不按身份执法
    const byUserId = await hook.preExecute?.('terminal_exec', { command: 'x' }, { userId: 'alice', profileId: 'p-other', sessionId: 's1' })
    expect(byUserId).toBeUndefined()

    const all = queryPolicyDecisions({ days: 1, sessionId: 's1' })
    expect(all.total).toBe(2)
    expect(all.byOutcome).toEqual({ allow: 1, deny: 1 })
    expect(all.entries.some((e) => e.rule === 'identity-pass' && e.allow)).toBe(true)
    expect(all.entries.some((e) => e.rule === 'identity-tool-denied' && !e.allow)).toBe(true)
  })
})

// ── 2026-12-28，规格 2026-12-27-l063-pending-absorb-landing：按档案绑定解析、委托收窄方向、台账不可读 ──

/** 钩子直调：terminal_exec 给最小入参，其余工具空入参。 */
const call = (ctx: { profileId?: string; userId?: string }, tool = 'terminal_exec', sessionId = 's-bind') =>
  ekkoEnforceGateHook().preExecute?.(tool, tool === 'terminal_exec' ? { command: 'ls' } : {}, { ...ctx, sessionId })
const errorOf = (v: unknown): string => (v as { error?: string } | undefined)?.error ?? ''

describe('按运行档案绑定取身份', () => {
  it('身份存在但没绑定档案：不按身份执法（与改前线上的实际行为一致）', async () => {
    registerIdentity({ name: 'unbound-unit', kind: 'agent', owner: 'ops', toolAllowlist: ['read_file'] }, 'test')
    expect(await call({ profileId: 'p1', userId: 'unbound-unit' })).toBeUndefined()
  })

  it('运行没有档案：不按身份执法', async () => {
    registerIdentity({ name: 'no-profile-unit', kind: 'agent', owner: 'ops', toolAllowlist: ['read_file'] }, 'test')
    expect(await call({})).toBeUndefined()
  })

  it('解析只认绑定的档案名：userId 恰等于档案名、档案名恰等于身份名，都不算绑定', async () => {
    registerIdentity({ name: 'u-42', kind: 'agent', owner: 'ops', toolAllowlist: ['read_file'], runtimeBindings: { profiles: ['p-bound'] } }, 'test')
    // 身份名就叫 u-42，但绑定的档案是 p-bound：档案名等于身份名不算绑定
    expect(await call({ profileId: 'u-42' })).toBeUndefined()
    // userId 等于它绑定的档案名，但本次运行是别的档案：不算绑定
    expect(await call({ userId: 'p-bound', profileId: 'p-other' })).toBeUndefined()
    // 只有运行的档案名对上绑定才算
    expect(await call({ userId: 'whoever', profileId: 'p-bound' })).toMatchObject({ allow: false })
  })

  it('读侧防御：落盘文件里两个身份绑到同一档案（绕过写入校验直接改文件），取先登记的那个裁决', async () => {
    registerIdentity({ name: 'first', kind: 'agent', owner: 'ops', toolAllowlist: ['read_file'], runtimeBindings: { profiles: ['p-dup'] } }, 'test')
    const file = join(process.env.AGENT_IDENTITY_STORE!, 'identities.json')
    const store = JSON.parse(readFileSync(file, 'utf8')) as { identities: Array<Record<string, unknown>>; nextSeq: number }
    const second = { ...store.identities[0], id: 'aid-second', name: 'second', toolAllowlist: ['kanban_create'], runtimeBindings: { profiles: ['p-dup'] } }
    writeFileSync(file, JSON.stringify({ ...store, identities: [...store.identities, second], nextSeq: store.nextSeq + 1 }))
    _resetIdentityCacheForTests()
    // 坏样本（去掉读侧防御时）：后登记的 second 覆盖了先登记的 first，kanban_create 被放行（terminal_exec 另有沙箱门，不用它测身份裁决）
    // 钩子对外只回 allow 与 error；拒绝文案点名「身份 allowlist」即按先登记的 first 裁决
    expect(errorOf(await call({ profileId: 'p-dup' }, 'kanban_create', 's-dup-1'))).toContain('身份 allowlist')
    expect(await call({ profileId: 'p-dup' }, 'read_file', 's-dup-2')).toBeUndefined()
  })

  it('台账缓存随存储目录失效：换了台账目录不读上一个目录的投影', async () => {
    const reg = registerIdentity({
      name: 'cached-unit', kind: 'agent', owner: 'ops', toolAllowlist: ['read_file'], runtimeBindings: { profiles: ['p-shared'] },
    }, 'test')
    expect(reg.ok).toBe(true)
    expect(await call({ profileId: 'p-shared' })).toMatchObject({ allow: false })
    // 换到一个空账目录：同一档案名、5 秒窗口内，也不得沿用旧目录的身份
    process.env.AGENT_IDENTITY_STORE = tmp('agent-identity-')
    expect(await call({ profileId: 'p-shared' })).toBeUndefined()
  })
})

describe('委托收窄方向（吸收总账 P284）：受托方按收到的并集收窄，委托方不受自己授出的清单约束', () => {
  /** 甲乙都绑定档案；乙的白名单比甲宽，便于看出「收窄到委托清单」。 */
  function seedPair() {
    const jia = registerIdentity({
      name: 'jia', kind: 'agent', owner: 'ops', toolAllowlist: ['terminal_exec', 'browser_navigate'], runtimeBindings: { profiles: ['p-jia'] },
    }, 't')
    const yi = registerIdentity({
      name: 'yi', kind: 'agent', owner: 'ops', toolAllowlist: ['read_file', 'terminal_exec', 'browser_navigate'], runtimeBindings: { profiles: ['p-yi'] },
    }, 't')
    if (!jia.ok || !yi.ok) {
      throw new Error(`夹具登记失败：${[...(jia.ok ? [] : jia.problems), ...(yi.ok ? [] : yi.problems)].join('；')}`)
    }
    return { jia: jia.identity.id, yi: yi.identity.id }
  }
  const grantRead = (from: string, to: string, extra: { expiresAt?: number } = {}) =>
    delegate(from, { to, scope: '代为读取', toolAllowlist: ['read_file'], ...extra }, 't') as { ok: true; delegation: { id: string } }

  it('甲委托乙（清单 read_file）：乙清单内放行、清单外拒绝，拒绝文案点名收到的委托范围', async () => {
    const { jia, yi } = seedPair()
    grantRead(jia, yi)
    expect(await call({ profileId: 'p-yi' }, 'read_file', 's-deleg')).toBeUndefined()
    const denied = await call({ profileId: 'p-yi' }, 'terminal_exec', 's-deleg')
    expect(denied).toMatchObject({ allow: false })
    expect(errorOf(denied)).toContain('收到的委托范围')
    // 乙自身白名单外的工具照旧拒（点名的是身份 allowlist）
    const outside = await call({ profileId: 'p-yi' }, 'write_file', 's-deleg')
    expect(outside).toMatchObject({ allow: false })
    expect(errorOf(outside)).toContain('身份 allowlist')
  })

  it('甲授出后自己不受该委托限制（改前甲会被自己授出的清单限住）', async () => {
    const { jia, yi } = seedPair()
    grantRead(jia, yi)
    expect(await call({ profileId: 'p-jia' }, 'terminal_exec', 's-deleg')).toBeUndefined()
    expect(await call({ profileId: 'p-jia' }, 'browser_navigate', 's-deleg')).toBeUndefined()
  })

  it('只写自然语言范围的委托不参与裁决', async () => {
    const { jia, yi } = seedPair()
    delegate(jia, { to: yi, scope: '只有文字' }, 't')
    expect(await call({ profileId: 'p-yi' }, 'terminal_exec', 's-deleg')).toBeUndefined()
  })

  it('到期后乙回到自身白名单', async () => {
    const { jia, yi } = seedPair()
    grantRead(jia, yi, { expiresAt: Date.now() + 60_000 })
    expect(await call({ profileId: 'p-yi' }, 'terminal_exec', 's-deleg')).toMatchObject({ allow: false })
    // 钩子按 Date.now() 判过期；前跳一分钟同时让 5 秒缓存失效，读到的是新时刻
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 61_000)
    try {
      expect(await call({ profileId: 'p-yi' }, 'terminal_exec', 's-deleg')).toBeUndefined()
    } finally { clock.mockRestore() }
  })

  it('委托方撤销后乙回到自身白名单（台账缓存最多延迟 5 秒，这里直接重置缓存读新账）', async () => {
    const { jia, yi } = seedPair()
    const d = grantRead(jia, yi)
    expect(await call({ profileId: 'p-yi' }, 'terminal_exec', 's-deleg')).toMatchObject({ allow: false })
    expect(revokeDelegation(jia, d.delegation.id, 't').ok).toBe(true)
    _resetIdentityCacheForTests()
    expect(await call({ profileId: 'p-yi' }, 'terminal_exec', 's-deleg')).toBeUndefined()
  })

  it('转委托只取一跳：丙没收到甲授给乙的清单，不受它约束', async () => {
    const { jia, yi } = seedPair()
    const bing = registerIdentity({
      name: 'bing', kind: 'agent', owner: 'ops', toolAllowlist: ['read_file', 'terminal_exec'], runtimeBindings: { profiles: ['p-bing'] },
    }, 't')
    if (!bing.ok) throw new Error('夹具登记失败：bing')
    grantRead(jia, yi)
    expect(await call({ profileId: 'p-bing' }, 'terminal_exec', 's-deleg')).toBeUndefined()
    // 乙把同一清单转授给丙：丙才被收窄
    grantRead(yi, bing.identity.id)
    _resetIdentityCacheForTests()
    expect(await call({ profileId: 'p-bing' }, 'terminal_exec', 's-deleg')).toMatchObject({ allow: false })
  })
})

describe('身份台账不可读默认拒（identity-ledger-unavailable）', () => {
  const ledgerFile = () => join(process.env.AGENT_IDENTITY_STORE!, 'identities.json')
  const breakLedger = () => writeFileSync(ledgerFile(), '{ broken !!!')

  afterEach(() => {
    delete process.env[IDENTITY_LEDGER_FAIL_OPEN_ENV]
    delete process.env.HERMES_TOOL_ENFORCE_STRICT
  })

  it('台账文件损坏且带档案的运行：默认拒，落决策账与拒绝事件', async () => {
    breakLedger()
    const v = await call({ profileId: 'p-any' }, 'read_file', 's-ledger')
    expect(v).toMatchObject({ allow: false })
    expect(errorOf(v)).toContain('身份台账不可读')
    expect(errorOf(v)).toContain(IDENTITY_LEDGER_FAIL_OPEN_ENV)
    expect(queryPolicyDecisions({ days: 1, sessionId: 's-ledger' }).entries.find((e) => e.rule === 'identity-ledger-unavailable'))
      .toMatchObject({ allow: false, enforcing: true })
    await new Promise((r) => setTimeout(r, 25)) // govbus 异步 fire-and-forget
    expect(queryGovEvents({ domain: 'security', minSeverity: 'high' })[0]?.type).toBe('tool.denied_identity-ledger-unavailable')
  })

  it('逃生门开启：放行，但 stderr 警告 + 放行决策账 + govbus 事件（可查）', async () => {
    breakLedger()
    process.env[IDENTITY_LEDGER_FAIL_OPEN_ENV] = '1'
    const stderr = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      expect(await call({ profileId: 'p-any' }, 'read_file', 's-escape')).toBeUndefined()
      expect(stderr.mock.calls.some((c) => String(c[0]).includes(IDENTITY_LEDGER_FAIL_OPEN_ENV))).toBe(true)
      expect(queryPolicyDecisions({ days: 1, sessionId: 's-escape' }).entries.find((e) => e.rule === 'identity-ledger-unavailable'))
        .toMatchObject({ allow: true, enforcing: true, reason: 'identity-ledger-fail-open' })
      await new Promise((r) => setTimeout(r, 25))
      expect(queryGovEvents({ domain: 'security', minSeverity: 'warn' }).some((e) => e.type === 'tool.identity-ledger-fail-open')).toBe(true)
    } finally { stderr.mockRestore() }
  })

  it('strict 姿态开启时逃生门不生效（更严者优先）', async () => {
    breakLedger()
    process.env[IDENTITY_LEDGER_FAIL_OPEN_ENV] = '1'
    process.env.HERMES_TOOL_ENFORCE_STRICT = '1'
    const v = await call({ profileId: 'p-any' }, 'read_file', 's-strict')
    expect(v).toMatchObject({ allow: false })
    expect(errorOf(v)).toContain('身份台账不可读')
  })

  it('目录在而台账文件不在、没有绑定痕迹（从没绑定过运行档案）：按空账不拒，但必须有信号（stderr 一行加 govbus 告警）', async () => {
    // 坏样本（L065 修之前）：受约束的身份只要删掉 identities.json，5 秒后约束静默消失，任何地方都查不到。
    // 本条守的是另一半：没有绑定痕迹的目录不能被 L066 的收紧误伤（下面的用例守有痕迹即拒）。
    _resetIdentityCacheForTests()
    expect(existsSync(dirname(ledgerFile())), '默认存储目录在').toBe(true)
    expect(existsSync(ledgerFile()), '台账文件不在').toBe(false)
    const stderr = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      expect(await call({ profileId: 'default' }, 'terminal_exec', 's-missing-file')).toBeUndefined()
      expect(stderr.mock.calls.some((c) => String(c[0]).includes('identities.json 不在而目录还在'))).toBe(true)
      await new Promise((r) => setTimeout(r, 25)) // govbus 异步 fire-and-forget
      expect(queryGovEvents({ domain: 'security', minSeverity: 'warn' }).some((e) => e.type === 'tool.identity-ledger-missing-file')).toBe(true)
    } finally { stderr.mockRestore() }
  })

  it('全新安装（台账目录根本不存在）走空账：不拒', async () => {
    process.env.AGENT_IDENTITY_STORE = join(tmp('no-ledger-parent-'), 'agent-identity') // 不存在的子目录
    expect(await call({ profileId: 'default' }, 'terminal_exec', 's-fresh')).toBeUndefined()
  })

  it('台账在但没有任何身份（空账）：不拒', async () => {
    writeFileSync(ledgerFile(), JSON.stringify({ identities: [], nextSeq: 1, nextDelegationSeq: 1 }))
    expect(await call({ profileId: 'default' }, 'terminal_exec', 's-empty')).toBeUndefined()
  })

  it('运行没有档案时不读台账：台账损坏也不拒', async () => {
    breakLedger()
    expect(await call({}, 'terminal_exec', 's-noprofile')).toBeUndefined()
  })

  // ── 2026-12-28，规格 2026-12-28-identity-ledger-missing-deny（吸收总账 P373）：文件不在而绑定过运行档案，按不可读处理 ──
  // 落盘痕迹=台账目录里的 profile-binding.ever（首次出现绑定时写）；事件流不是判据——它记的是登记与委托。
  const eventsFile = () => join(process.env.AGENT_IDENTITY_STORE!, 'events.jsonl')
  const markerFile = () => join(process.env.AGENT_IDENTITY_STORE!, 'profile-binding.ever')
  const registerBound = (profile: string): void => {
    const reg = registerIdentity({
      name: `bound-${profile}`, kind: 'agent', owner: 'ops', toolAllowlist: ['read_file'], runtimeBindings: { profiles: [profile] },
    }, 'test')
    expect(reg.ok).toBe(true)
  }

  it('绑定过运行档案后台账文件被删（落盘痕迹：绑定标记还在）：默认拒并落决策账；逃生门开启则放行并留痕', async () => {
    // 坏样本（修之前）：删掉 identities.json 后带档案的工具调用照常放行，身份规则一条决策都不落
    registerBound('p-ev')
    expect(existsSync(markerFile()), '出现绑定运行档案的身份会落绑定标记').toBe(true)
    rmSync(ledgerFile())
    _resetIdentityCacheForTests()
    _resetIdentityLedgerSeenForTests() // 相当于服务端刚启动：进程内还没有痕迹，只剩落盘痕迹
    expect(existsSync(dirname(ledgerFile())), '目录还在').toBe(true)
    const v = await call({ profileId: 'p-ev' }, 'read_file', 's-ev-deny')
    expect(v).toMatchObject({ allow: false })
    expect(errorOf(v)).toContain('identities.json 不在而目录还在')
    expect(errorOf(v)).toContain('绑定过运行档案')
    expect(queryPolicyDecisions({ days: 1, sessionId: 's-ev-deny' }).entries.find((e) => e.rule === 'identity-ledger-unavailable'))
      .toMatchObject({ allow: false, enforcing: true })

    process.env[IDENTITY_LEDGER_FAIL_OPEN_ENV] = '1'
    const stderr = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      expect(await call({ profileId: 'p-ev' }, 'read_file', 's-ev-escape')).toBeUndefined()
      expect(queryPolicyDecisions({ days: 1, sessionId: 's-ev-escape' }).entries.find((e) => e.rule === 'identity-ledger-unavailable'))
        .toMatchObject({ allow: true, enforcing: true, reason: 'identity-ledger-fail-open' })
      await new Promise((r) => setTimeout(r, 25)) // govbus 异步 fire-and-forget
      expect(queryGovEvents({ domain: 'security', minSeverity: 'warn' }).some((e) => e.type === 'tool.identity-ledger-fail-open')).toBe(true)
    } finally { stderr.mockRestore() }
  })

  it('登记过身份但从没绑定运行档案的部署：服务重启后台账文件被删不拒（事件流在也不算绑定痕迹），按空账并告警（独立审查 A4）', async () => {
    // 本机默认台账就是这个形态：十几个身份、带白名单、一个都没绑定档案。没有约束可丢，丢了文件不该让工具调用全停。
    const reg = registerIdentity({ name: 'never-bound', kind: 'agent', owner: 'ops', toolAllowlist: ['read_file'] }, 'test')
    expect(reg.ok).toBe(true)
    expect(existsSync(eventsFile()), '登记身份会写事件流').toBe(true)
    expect(existsSync(markerFile()), '没绑定档案就不落绑定标记').toBe(false)
    rmSync(ledgerFile())
    _resetIdentityCacheForTests()
    _resetIdentityLedgerSeenForTests() // 相当于服务重启：进程内没有痕迹
    const stderr = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      expect(await call({ profileId: 'p-any' }, 'terminal_exec', 's-unbound-fresh')).toBeUndefined()
      expect(stderr.mock.calls.some((c) => String(c[0]).includes('identities.json 不在而目录还在'))).toBe(true)
      expect(queryPolicyDecisions({ days: 1, sessionId: 's-unbound-fresh' }).entries.some((e) => e.rule === 'identity-ledger-unavailable')).toBe(false)
    } finally { stderr.mockRestore() }
  })

  it('本批之前就绑定过档案的台账没有标记：读到一次有绑定的账就补上标记，此后服务重启丢了文件照样拒', async () => {
    registerBound('p-old')
    rmSync(markerFile()) // 模拟升级前就存在的台账：绑定过，但没有标记
    expect(existsSync(markerFile())).toBe(false)
    _resetIdentityCacheForTests()
    expect(await call({ profileId: 'p-old' }, 'read_file', 's-old-1')).toBeUndefined() // 读一次：读到有绑定的账
    expect(existsSync(markerFile()), '读到有绑定的账后补上标记').toBe(true)
    rmSync(ledgerFile())
    _resetIdentityCacheForTests()
    _resetIdentityLedgerSeenForTests() // 相当于服务重启：进程内痕迹清零，只剩补上的标记
    const v = await call({ profileId: 'p-old' }, 'terminal_exec', 's-old-2')
    expect(v).toMatchObject({ allow: false })
    expect(errorOf(v)).toContain('identities.json 不在而目录还在')
  })

  it('本进程读到过绑定后台账文件被删：拒（落盘标记也写不出来时靠进程内痕迹）', async () => {
    registerBound('p-mem')
    _resetIdentityCacheForTests()
    expect(await call({ profileId: 'p-mem' }, 'read_file', 's-mem-1')).toBeUndefined() // 读一次，进程内留下痕迹
    rmSync(markerFile()) // 只读介质上落不了标记：此刻只剩进程内痕迹这一层
    expect(existsSync(markerFile()), '标记不在').toBe(false)
    rmSync(ledgerFile())
    _resetIdentityCacheForTests() // 缓存清零、痕迹保留
    const v = await call({ profileId: 'p-mem' }, 'terminal_exec', 's-mem-2')
    expect(v).toMatchObject({ allow: false })
    expect(errorOf(v)).toContain('identities.json 不在而目录还在')
  })

  it('本进程读到过绑定后整个台账目录消失（卷没挂上）：同样拒', async () => {
    registerBound('p-vol')
    _resetIdentityCacheForTests()
    expect(await call({ profileId: 'p-vol' }, 'read_file', 's-vol-1')).toBeUndefined()
    rmSync(process.env.AGENT_IDENTITY_STORE!, { recursive: true, force: true })
    _resetIdentityCacheForTests()
    const v = await call({ profileId: 'p-vol' }, 'terminal_exec', 's-vol-2')
    expect(v).toMatchObject({ allow: false })
    expect(errorOf(v)).toContain('台账目录不在')
  })

  it('进程内痕迹按台账目录记：换到另一个没登记过身份的目录，不受前一个目录的痕迹影响', async () => {
    registerBound('p-sw')
    _resetIdentityCacheForTests()
    expect(await call({ profileId: 'p-sw' }, 'read_file', 's-sw-1')).toBeUndefined() // 第一个目录留下痕迹
    const other = tmp('agent-identity-other-') // 第二个目录：在、空的
    process.env.AGENT_IDENTITY_STORE = other
    expect(await call({ profileId: 'p-sw' }, 'read_file', 's-sw-2')).toBeUndefined()
    expect(queryPolicyDecisions({ days: 1, sessionId: 's-sw-2' }).entries.some((e) => e.rule === 'identity-ledger-unavailable')).toBe(false)
  })

  it('进程内痕迹只记绑定运行档案的身份：没绑定的身份读过之后文件被删，不拒（没有约束可丢）', async () => {
    const reg = registerIdentity({ name: 'unbound', kind: 'agent', owner: 'ops', toolAllowlist: ['read_file'] }, 'test')
    expect(reg.ok).toBe(true)
    _resetIdentityCacheForTests()
    expect(await call({ profileId: 'p-none' }, 'read_file', 's-unbound-1')).toBeUndefined()
    expect(existsSync(markerFile()), '读过没绑定的账也不落标记').toBe(false)
    rmSync(ledgerFile())
    _resetIdentityCacheForTests()
    expect(await call({ profileId: 'p-none' }, 'terminal_exec', 's-unbound-2')).toBeUndefined()
  })

  it('总闸显式关闭（HERMES_TOOL_ENFORCE=0）：台账不可读的拒绝也不判——文件缺失有痕迹、文件损坏两种都放行且不落拒绝决策（独立审查 A5）', async () => {
    registerBound('p-off')
    rmSync(ledgerFile())
    _resetIdentityCacheForTests()
    _resetIdentityLedgerSeenForTests()
    process.env.HERMES_TOOL_ENFORCE = '0'
    expect(await call({ profileId: 'p-off' }, 'terminal_exec', 's-master-off-1')).toBeUndefined()
    writeFileSync(ledgerFile(), '{ broken !!!')
    _resetIdentityCacheForTests()
    expect(await call({ profileId: 'p-off' }, 'terminal_exec', 's-master-off-2')).toBeUndefined()
    for (const sessionId of ['s-master-off-1', 's-master-off-2']) {
      expect(queryPolicyDecisions({ days: 1, sessionId }).entries.some((e) => e.rule === 'identity-ledger-unavailable')).toBe(false)
    }
  })

  it('部署侧把总闸锁定为开时，环境变量设 0 关不掉：台账不可读照样拒', async () => {
    const { _pinManagedSettingsForTests, _unpinManagedSettingsForTests } = await import('../../managedsettings/managed-settings')
    registerBound('p-locked')
    rmSync(ledgerFile())
    _resetIdentityCacheForTests()
    _resetIdentityLedgerSeenForTests()
    process.env.HERMES_TOOL_ENFORCE = '0'
    _pinManagedSettingsForTests({ version: 1, toolEnforceLocked: true, toolEnforce: 1 })
    try {
      const v = await call({ profileId: 'p-locked' }, 'terminal_exec', 's-locked')
      expect(v).toMatchObject({ allow: false })
      expect(errorOf(v)).toContain('身份台账不可读')
    } finally { _unpinManagedSettingsForTests() }
  })

  it('读完台账到核对状态之间文件被删：按「不在」处理（有痕迹即拒），不把刚读到的账缓存起来（独立审查 B2）', async () => {
    const ledgerModule = await import('../../agentidentity/agent-identity')
    const originalListIdentities = ledgerModule.listIdentities
    registerBound('p-race')
    _resetIdentityCacheForTests()
    _resetIdentityLedgerSeenForTests()
    // 读账的真实结果照常返回，返回之后文件才消失——核对状态时已经不在
    const readThenDelete = vi.spyOn(ledgerModule, 'listIdentities').mockImplementationOnce(() => {
      const all = originalListIdentities()
      rmSync(ledgerFile())
      return all
    })
    try {
      const v = await call({ profileId: 'p-race' }, 'read_file', 's-race')
      expect(v).toMatchObject({ allow: false })
      expect(errorOf(v)).toContain('identities.json 不在而目录还在')
    } finally { readThenDelete.mockRestore() }
  })

  it('严格姿态下逃生门对文件缺失同样不生效', async () => {
    registerBound('p-strict2')
    rmSync(ledgerFile())
    _resetIdentityCacheForTests()
    _resetIdentityLedgerSeenForTests()
    process.env[IDENTITY_LEDGER_FAIL_OPEN_ENV] = '1'
    process.env.HERMES_TOOL_ENFORCE_STRICT = '1'
    const v = await call({ profileId: 'p-strict2' }, 'read_file', 's-strict2')
    expect(v).toMatchObject({ allow: false })
    expect(errorOf(v)).toContain('身份台账不可读')
  })

  it('只用过人员册、从没绑定过运行档案的目录（目录在，身份文件与绑定标记都不在）：不误伤，按空账并有告警', async () => {
    _resetIdentityCacheForTests()
    _resetIdentityLedgerSeenForTests()
    writeFileSync(join(process.env.AGENT_IDENTITY_STORE!, 'people.json'), JSON.stringify({ people: [] }))
    const stderr = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      expect(await call({ profileId: 'default' }, 'terminal_exec', 's-people')).toBeUndefined()
      expect(stderr.mock.calls.some((c) => String(c[0]).includes('没有绑定过运行档案的痕迹'))).toBe(true)
      expect(queryPolicyDecisions({ days: 1, sessionId: 's-people' }).entries.some((e) => e.rule === 'identity-ledger-unavailable')).toBe(false)
    } finally { stderr.mockRestore() }
  })
})

describe('OS 沙箱证明可观测化（P1 Task 1：osSandboxAttestation）', () => {
  // 探测注入统一用「三项全无」——真实探测值依宿主（macOS 有 sandbox-exec、Linux 容器
  // 有 /.dockerenv），负例必须与宿主无关。
  const noSignals = { dockerenv: false, cgroupContainer: false, sandboxExec: false }

  it('声明 container 但三项探测无一佐证 → declaredOnly=true', () => {
    const att = osSandboxAttestation({ HERMES_TOOL_OS_SANDBOX_PROOF: 'container' }, noSignals)
    expect(att).toEqual({ declared: true, probeSignals: noSignals, declaredOnly: true })
  })

  it('dockerenv 探测佐证在案 → declaredOnly=false（声明+佐证，不告警）', () => {
    const att = osSandboxAttestation(
      { HERMES_TOOL_OS_SANDBOX_PROOF: 'container' },
      { ...noSignals, dockerenv: true },
    )
    expect(att.declared).toBe(true)
    expect(att.declaredOnly).toBe(false)
  })

  it('未声明/非法声明 → declared=false 且 declaredOnly=false（无「仅声明」可观测）', () => {
    expect(osSandboxAttestation({}, noSignals)).toMatchObject({ declared: false, declaredOnly: false })
    expect(osSandboxAttestation({ HERMES_TOOL_OS_SANDBOX_PROOF: 'shell-audit' }, noSignals))
      .toMatchObject({ declared: false, declaredOnly: false })
  })

  it('真实探测缺省可运行：三信号均为布尔（不依赖注入）', () => {
    const att = osSandboxAttestation({ HERMES_TOOL_OS_SANDBOX_PROOF: 'seatbelt' })
    expect(typeof att.probeSignals.dockerenv).toBe('boolean')
    expect(typeof att.probeSignals.cgroupContainer).toBe('boolean')
    expect(typeof att.probeSignals.sandboxExec).toBe('boolean')
  })

  it('解锁 terminal 且 declaredOnly=true → 放行同时落 autonomy/sandbox-attestation-declared-only 事件', async () => {
    const root = tmp('sandbox-attest-ev-')
    process.env.HERMES_TOOL_SANDBOX_ROOTS = root
    process.env.HERMES_TOOL_OS_SANDBOX_PROOF = 'container'
    const attestation = { declared: true, probeSignals: noSignals, declaredOnly: true }
    // terminal 门解锁（不再 sandbox-terminal-unavailable 拒）
    const v = evaluateEnforcement('terminal_exec', { command: 'ls', cwd: root }, 'p1', {
      masterOn: true,
      osAttestationOf: () => attestation,
    })
    expect(v).toMatchObject({ enforcing: false, rule: 'no-config' })
    await new Promise((r) => setTimeout(r, 25))  // govbus 异步 fire-and-forget
    const ev = queryGovEvents({ domain: 'autonomy', typePrefix: 'sandbox-attestation' })[0]
    expect(ev?.type).toBe('sandbox-attestation-declared-only')
    expect(ev?.severity).toBe('warn')
    expect(ev?.payload).toMatchObject({ tool: 'terminal_exec', declaredOnly: true, probeSignals: noSignals })
  })

  it('声明有探测佐证（declaredOnly=false）解锁 terminal 不落事件', async () => {
    const root = tmp('sandbox-attest-quiet-')
    process.env.HERMES_TOOL_SANDBOX_ROOTS = root
    process.env.HERMES_TOOL_OS_SANDBOX_PROOF = 'container'
    const v = evaluateEnforcement('terminal_exec', { command: 'ls', cwd: root }, 'p1', {
      masterOn: true,
      osAttestationOf: () => ({ declared: true, probeSignals: { ...noSignals, dockerenv: true }, declaredOnly: false }),
    })
    expect(v).toMatchObject({ rule: 'no-config' })
    await new Promise((r) => setTimeout(r, 25))
    expect(queryGovEvents({ domain: 'autonomy', typePrefix: 'sandbox-attestation' })).toHaveLength(0)
  })

  it('osAttestationOf 缺省走真实探测（macOS 宿主 sandbox-exec 在案不误报 declaredOnly 事件）', async () => {
    const root = tmp('sandbox-attest-default-')
    process.env.HERMES_TOOL_SANDBOX_ROOTS = root
    process.env.HERMES_TOOL_OS_SANDBOX_PROOF = 'container'
    const v = evaluateEnforcement('terminal_exec', { command: 'ls', cwd: root }, 'p1', { masterOn: true })
    // 本机（macOS 开发机）sandbox-exec 二进制存在=能力佐证在案 → declaredOnly=false
    expect(v).toMatchObject({ rule: 'no-config' })
  })
})

describe('无 context 相对路径观测事件（P1 Task 1：relative-path-no-context）', () => {
  it('ROOTS 配置+无 context 的相对路径：执法门放行且落 sandbox/relative-path-no-context 观测事件', async () => {
    process.env.HERMES_TOOL_SANDBOX_ROOTS = '/workspace'
    const v = evaluateEnforcement('write_file', { path: 'relative/x' }, 'p1', { masterOn: true })
    // 只加可见性不断言拒——fail-closed 留 P2 执行面统一
    expect(v).toMatchObject({ enforcing: false, rule: 'no-config' })
    await new Promise((r) => setTimeout(r, 25))
    const ev = queryGovEvents({ domain: 'sandbox', typePrefix: 'relative-path-no-context' })[0]
    expect(ev?.type).toBe('relative-path-no-context')
    expect(ev?.severity).toBe('info')
    expect(ev?.payload).toMatchObject({ tool: 'write_file' })
  })

  it('有 context（相对路径可解析）时不落 no-context 观测事件', async () => {
    const root = tmp('sandbox-ctx-quiet-')
    process.env.HERMES_TOOL_SANDBOX_ROOTS = root
    const v = evaluateEnforcement('write_file', { path: 'inside.txt' }, 'p1', {
      masterOn: true,
      sandboxContext: { cwd: root },
    })
    expect(v).toMatchObject({ rule: 'no-config' })
    await new Promise((r) => setTimeout(r, 25))
    expect(queryGovEvents({ domain: 'sandbox', typePrefix: 'relative-path-no-context' })).toHaveLength(0)
  })
})

describe('执行契约单一事实源（P2 Task 4 挂账②：sandboxNetworkViolation 上移）', () => {
  it('sandboxNetworkViolation 由 contracts/execution 导出（沙箱硬边界段），执法门保持旧导入面', async () => {
    const contracts = await import('../../../platform/contracts/execution')
    expect(typeof contracts.sandboxNetworkViolation).toBe('function')
    // 语义保持：denylist 优先、allowlist 外拒绝、无规则放行（与执法门内实现同口径）
    process.env.HERMES_BROWSER_ALLOWLIST = 'good.example'
    try {
      expect(contracts.sandboxNetworkViolation('browser_navigate', { url: 'https://other.example/x' })).toContain('allowlist')
      expect(contracts.sandboxNetworkViolation('browser_navigate', { url: 'https://good.example/a' })).toBeNull()
      expect(contracts.sandboxNetworkViolation('browser_click', { selector: '#a' })).toBeNull()
    } finally {
      delete process.env.HERMES_BROWSER_ALLOWLIST
    }
  })

  it('sandboxNetworkUnconfigured：两个名单都没配且带 http(s) 地址才提示；配了任一名单、非浏览器工具、不带地址都不提示（P242 只告警）', async () => {
    const contracts = await import('../../../platform/contracts/execution')
    delete process.env.HERMES_BROWSER_ALLOWLIST
    delete process.env.HERMES_BROWSER_DENYLIST
    try {
      expect(contracts.sandboxNetworkUnconfigured('browser_navigate', { url: 'https://a.example/x' })).toBe(true)
      expect(contracts.sandboxNetworkUnconfigured('delegate_task', { target_url: 'http://a.example' })).toBe(true)
      // 不带地址的动作（点击、按键）本来就不判域名，与名单配没配无关。
      expect(contracts.sandboxNetworkUnconfigured('browser_click', { selector: '#a' })).toBe(false)
      expect(contracts.sandboxNetworkUnconfigured('browser_navigate', { url: 'about:blank' })).toBe(false)
      expect(contracts.sandboxNetworkUnconfigured('terminal_exec', { url: 'https://a.example' })).toBe(false)
      // 配了任一名单就不再是「未配置」。
      process.env.HERMES_BROWSER_ALLOWLIST = 'good.example'
      expect(contracts.sandboxNetworkUnconfigured('browser_navigate', { url: 'https://a.example/x' })).toBe(false)
      delete process.env.HERMES_BROWSER_ALLOWLIST
      process.env.HERMES_BROWSER_DENYLIST = 'evil.example'
      expect(contracts.sandboxNetworkUnconfigured('browser_navigate', { url: 'https://a.example/x' })).toBe(false)
      delete process.env.HERMES_BROWSER_DENYLIST
      // 与拒绝判定同前提：未配置时拒绝判定恒为空，提示只在这个时候出现。
      expect(contracts.sandboxNetworkViolation('browser_navigate', { url: 'https://a.example/x' })).toBeNull()
      expect(contracts.sandboxNetworkUnconfigured('browser_navigate', { url: 'https://a.example/x' }, {})).toBe(true)
    } finally {
      delete process.env.HERMES_BROWSER_ALLOWLIST
      delete process.env.HERMES_BROWSER_DENYLIST
    }
  })

  it('执法门 re-export SkippedNoContext 契约类型（旧导入面不破）', async () => {
    const { readFileSync } = await import('node:fs')
    const { resolve } = await import('node:path')
    const src = readFileSync(resolve(import.meta.dirname, '../enforce-gate.ts'), 'utf8')
    // re-export 面补齐：SkippedNoContext 与 sandboxPathViolation 返回形态同源
    expect(src).toMatch(/export type \{[^}]*SkippedNoContext[^}]*\}/)
    expect(src).toContain('SkippedNoContext')
  })
})
