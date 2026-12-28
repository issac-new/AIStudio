// overlay/custom/__tests__/studio-run-credential-deny-839.test.ts
// 守门：studio 补丁 839（回合凭证写面默认拒绝、清单内原样精确放行；2026-12-27 吸收 L063 的接续，
// 规格 2026-12-27-l063-pending-absorb-landing）。
// 只读文件、不加载 studio 源码——根测试面在全新检出与持续集成里没有 studio 依赖。studio 树缺席（未克隆环境）时
// 读树的断言整组跳过并说明原因。
import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'fs'
import { resolve } from 'path'

const OVERLAY_ROOT = resolve(__dirname, '../..')
const STUDIO_ROOT = resolve(OVERLAY_ROOT, 'vendor', 'hermes-studio')
const SERIES = resolve(OVERLAY_ROOT, 'patches', 'series')
const PATCH_NAME = '839-studio-run-credential-management-write-deny.patch'
const PATCH_839 = resolve(OVERLAY_ROOT, 'patches', PATCH_NAME)
const TARGET = 'packages/server/src/modules/studio/middleware/auth.ts'
const POLICY_REL = 'custom/server/platform/authz/run-credential-policy.ts'
const IMPORT_LINE = "import { rejectRunCredentialWrite } from '../../../custom/platform/authz/run-credential-policy'"
const RUN_CREDENTIAL_MARK = '    ctx.state.agentRunCredential = true'
// 两处接线：回合凭证分支在标记凭证种类之后（中间只隔注释）；
const RUN_CREDENTIAL_LINE = '    if (rejectRunCredentialWrite(ctx)) return'
// 旧式 model_run 令牌分支紧跟在标记凭证种类之后（下一条语句 touchUserLogin 会按用户记登录）
const MODEL_RUN_MARK = "  ctx.state.agentRunCredential = payload.purpose === 'model_run'"
const MODEL_RUN_LINE = '  if (ctx.state.agentRunCredential && rejectRunCredentialWrite(ctx)) return'

const activeSeries = (): string[] => readFileSync(SERIES, 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))

/** 事实源里放行清单的每一项：清单在模块里以两格缩进的单引号字面量逐行书写。 */
const allowPaths = (policy: string): string[] => [...policy.matchAll(/^  '(\/api\/[^']+)',$/gm)].map((m) => m[1])

describe('studio 补丁 839：回合凭证写面默认拒绝、清单内放行', () => {
  const hasTree = existsSync(resolve(STUDIO_ROOT, 'package.json'))
  // 注入清单是「这棵树按哪一版序列注入的」的唯一凭据：清单在（无论成败）就必须带着 839；清单不在＝净基线或未克隆。
  const manifestPath = resolve(OVERLAY_ROOT, '.overlay-injected.json')
  const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : null
  const appliedNames: string[] = (manifest?.patches ?? []).map((p: { name: string }) => p.name)

  it('series 在 757 之后登记 839，补丁文件在位，只改上游鉴权中间件：一处导入、两处接线、零删除', () => {
    const active = activeSeries()
    expect(active.filter((p) => p.startsWith('839-'))).toEqual([PATCH_NAME])
    expect(active.indexOf(PATCH_NAME), '839 须排在 757 之后（同改 auth.ts）').toBeGreaterThan(active.indexOf('757-platform-matrix-zero-provisioning.patch'))
    expect(existsSync(PATCH_839)).toBe(true)

    const text = readFileSync(PATCH_839, 'utf8')
    const targets = [...text.matchAll(/^diff --git a\/(.+?) b\//gm)].map((m) => m[1])
    expect(targets).toEqual([TARGET])
    const added = [...text.matchAll(/^\+(?!\+\+)(.*)$/gm)].map((m) => m[1])
    expect(added).toContain(IMPORT_LINE)
    expect(added.filter((l) => l === '    if (rejectRunCredentialWrite(ctx)) return')).toHaveLength(1)
    expect(added.filter((l) => l === '  if (ctx.state.agentRunCredential && rejectRunCredentialWrite(ctx)) return')).toHaveLength(1)
    // 判定只经事实源模块，补丁里不写死任何路径：清单改了不必动补丁
    expect(added.some((l) => l.includes('/api/'))).toBe(false)
    expect([...text.matchAll(/^-(?!--)(.*)$/gm)], '补丁不该有删除行（只加判定，不改上游既有逻辑）').toEqual([])
  })

  it('事实源模块随补丁同在，放行清单非空且每一项都被判定测试覆盖，旧的拒绝清单导出不残留', () => {
    const policyPath = resolve(OVERLAY_ROOT, POLICY_REL)
    expect(existsSync(policyPath), '事实源模块缺席：补丁的导入会解析失败').toBe(true)
    const policy = readFileSync(policyPath, 'utf8')
    expect(policy).toContain('export function rejectRunCredentialWrite(')
    expect(policy).toContain('export const RUN_CREDENTIAL_WRITE_ALLOW_PATHS')
    expect(policy).not.toContain('RUN_CREDENTIAL_WRITE_DENY_PREFIXES')
    const allowed = allowPaths(policy)
    expect(allowed.length).toBeGreaterThan(0)
    const testPath = resolve(OVERLAY_ROOT, 'custom/server/platform/authz/__tests__/run-credential-policy.test.ts')
    const test = existsSync(testPath) ? readFileSync(testPath, 'utf8') : ''
    for (const path of allowed) expect(test, `判定测试没有覆盖 ${path}`).toContain(`'${path}`)
  })

  it('清单改了，补丁序列注释与上游台账两处写着「以事实源为准」的文字副本必须同批跟上', () => {
    const allowed = allowPaths(readFileSync(resolve(OVERLAY_ROOT, POLICY_REL), 'utf8'))
    expect(allowed.length).toBeGreaterThan(0)
    const series = readFileSync(SERIES, 'utf8')
    const blockAt = series.indexOf('# 839（')
    expect(blockAt, '补丁序列里找不到 839 的注释块').toBeGreaterThan(-1)
    const block = series.slice(blockAt, series.indexOf(PATCH_NAME, blockAt))
    const vendor = readFileSync(resolve(OVERLAY_ROOT, 'vendor', 'VENDOR.md'), 'utf8')
    const entryAt = vendor.indexOf('新增 **839**')
    expect(entryAt, '上游台账里找不到 839 的条目').toBeGreaterThan(-1)
    const entry = vendor.slice(entryAt - 400, entryAt + 2600)
    // 两处副本都要写明现行口径是写方法默认拒绝，并逐项列出放行地址——否则读的人按旧的定向清单理解边界
    for (const copy of [['补丁序列 839 注释', block], ['上游台账 839 条目', entry]] as const) {
      expect(copy[1], `${copy[0]}没有写明写方法默认拒绝`).toContain('默认拒绝')
      for (const path of allowed) expect(copy[1], `${copy[0]}没有列出 ${path}`).toContain(path)
    }
  })

  it('路由对路径大小写不敏感，放行只认原样精确相等（只加载本仓的事实源模块，不加载 studio 源码）', async () => {
    const { runCredentialWriteAllowed } = await import('../server/platform/authz/run-credential-policy')
    // 清单内的地址写成变体一律拒绝：上游的本轮归属检查按原样比较路径，放行变体等于跳过它；清单外的地址不因变体漏过去
    expect(runCredentialWriteAllowed('POST', '/API/STUDIO/CLARIFICATIONS/REQUEST')).toBe(false)
    expect(runCredentialWriteAllowed('POST', '/api/studio/clarifications/request/')).toBe(false)
    expect(runCredentialWriteAllowed('POST', '/api/studio/clarifications/request')).toBe(true)
    expect(runCredentialWriteAllowed('PUT', '/API/HERMES/CONFIG')).toBe(false)
    expect(runCredentialWriteAllowed('PUT', '/Api/Hermes/Config')).toBe(false)
  })

  it.skipIf(!hasTree)('树上有注入清单时：清单须带着 839，注入态的鉴权中间件两处接线与导入都在位，事实源经符号链接可达', () => {
    expect(manifest, '注入清单缺席').not.toBeNull()
    expect(appliedNames, '注入清单里没有 839——树是按旧序列注入的，先 npm run clean && npm run inject').toContain(PATCH_NAME)
    const injected = readFileSync(resolve(STUDIO_ROOT, TARGET), 'utf8')
    const lines = injected.split('\n')
    const at = (exact: string) => lines.indexOf(exact)
    expect(lines.filter((l) => l === IMPORT_LINE)).toHaveLength(1)
    expect(lines.filter((l) => l === RUN_CREDENTIAL_LINE), '回合凭证分支的接线须恰好一处').toHaveLength(1)
    expect(lines.filter((l) => l === MODEL_RUN_LINE), '旧式 model_run 令牌分支的接线须恰好一处').toHaveLength(1)
    const markAt = at(RUN_CREDENTIAL_MARK)
    const callAt = at(RUN_CREDENTIAL_LINE)
    expect(markAt).toBeGreaterThan(0)
    expect(callAt).toBeGreaterThan(markAt)
    expect(lines.slice(markAt + 1, callAt).every((l) => l.trim().startsWith('//')), '标记凭证种类与接线之间只允许注释').toBe(true)
    expect(at(MODEL_RUN_MARK)).toBeGreaterThan(0)
    expect(at(MODEL_RUN_LINE)).toBe(at(MODEL_RUN_MARK) + 1)
    expect(at(IMPORT_LINE)).toBeLessThan(callAt)
    expect(existsSync(resolve(STUDIO_ROOT, 'packages/server/src/custom/platform/authz/run-credential-policy.ts')), 'src/custom 符号链接没有指到事实源').toBe(true)
  })

  it.skipIf(!hasTree || manifest !== null)('净基线（未注入、无清单）上没有这处接线——有则是有人绕过补丁通道直接改了 vendor', () => {
    const pristine = readFileSync(resolve(STUDIO_ROOT, TARGET), 'utf8')
    expect(pristine.includes('rejectRunCredentialWrite')).toBe(false)
  })
})
