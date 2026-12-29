// zcode patch 新增文件解析守门：脏树缺文件必须被检出（2026-10-19 CUA 实录）。
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { addedFilesFromPatch, diffGitSections, missingFiles } from '../../../../scripts/lib/zcode-patch-manifest.mjs'

const PATCH_003 = resolve(__dirname, '../../../../zcode-patches/003-zcode-cua-live.patch')
const PATCHES_DIR = resolve(__dirname, '../../../../patches')

describe('zcode patch 新增文件清单', () => {
  it('解析 unified diff：new file mode 与 /dev/null 两种新增形态都识别', () => {
    const text = [
      'diff --git a/packages/x/a.js b/packages/x/a.js',
      'new file mode 100644',
      '--- /dev/null',
      '+++ b/packages/x/a.js',
      '@@ -0,0 +1 @@',
      '+export {}',
      'diff --git a/packages/x/b.js b/packages/x/b.js',
      '--- a/packages/x/b.js',
      '+++ b/packages/x/b.js',
      '@@ -1 +1 @@',
      '-old',
      '+new',
      'diff --git a/packages/x/c.js b/packages/x/c.js',
      '--- /dev/null',
      '+++ b/packages/x/c.js',
      '@@ -0,0 +1 @@',
      '+x',
    ].join('\n')
    expect(addedFilesFromPatch(text)).toEqual(['packages/x/a.js', 'packages/x/c.js'])
  })

  it('003 补丁声明的 CUA 新文件被识别（node-backend/tool-map/mcp-server）', () => {
    const files = addedFilesFromPatch(readFileSync(PATCH_003, 'utf8'))
    expect(files).toContain('packages/zcode-cua/node-backend.js')
    expect(files).toContain('packages/zcode-cua/tool-map.js')
    expect(files).toContain('packages/zcode-cua/mcp-server.js')
  })

  it('missingFiles 只报缺席项，空清单不产噪', () => {
    expect(missingFiles(['a', 'b'], (p) => p === 'a')).toEqual(['b'])
    expect(missingFiles([], () => false)).toEqual([])
  })
})

// 2026-12-08 批二：diff --git 文件头两种写法（标准 a/x b/x 与去前缀 x x）统一由
// diffGitSections 解析——注入日志（journal.mjs）与新增文件清单共用这一份，不再各写正则。
describe('diffGitSections：两种文件头写法都认', () => {
  it('标准 a/x b/x 写法', () => {
    const text = [
      'diff --git a/packages/x/a.js b/packages/x/a.js',
      '--- a/packages/x/a.js',
      '+++ b/packages/x/a.js',
      '@@ -1 +1 @@',
      '-old',
      '+new',
    ].join('\n')
    expect(diffGitSections(text).map(({ from, to }) => ({ from, to })))
      .toEqual([{ from: 'packages/x/a.js', to: 'packages/x/a.js' }])
  })

  it('去前缀 x x 写法（patches/series 在册 34 段的形态）', () => {
    const text = [
      'diff --git packages/client/src/router/index.ts packages/client/src/router/index.ts',
      '--- packages/client/src/router/index.ts',
      '+++ packages/client/src/router/index.ts',
      '@@ -1 +1 @@',
      '-old',
      '+new',
    ].join('\n')
    expect(diffGitSections(text).map(({ from, to }) => ({ from, to })))
      .toEqual([{ from: 'packages/client/src/router/index.ts', to: 'packages/client/src/router/index.ts' }])
  })

  it('两种写法混排各归各段；认不出的头跳过', () => {
    const text = [
      'diff --git a/x/one.ts b/x/one.ts',
      '--- a/x/one.ts',
      '+++ b/x/one.ts',
      '@@ -1 +1 @@',
      'diff --git x/two.ts x/two.ts',
      '--- x/two.ts',
      '+++ x/two.ts',
      '@@ -1 +1 @@',
      'diff --git 只有一段没有第二段',
      '--- whatever',
    ].join('\n')
    expect(diffGitSections(text).map((s) => s.to)).toEqual(['x/one.ts', 'x/two.ts'])
  })

  it('patches/series 在册补丁全量解析：文件头段数=992（2026-12-29 换血批三退役（419/617/755 除名 series）后；此前 999＝2026-12-27 吸收轮 L063 补丁 839 入册后；此前 998＝2026-12-24 hermes-agent v1.1.0 升级批补丁 410 在上游新承载文件 kanban_db_context.py 多一段后；此前 997＝2026-12-23 CI 与走查遗留批补丁 838 入册后；此前 995＝2026-12-23 全量回归修复批给补丁 760 增一节改上游目录校验后；994＝补丁 313 补回客户端接线后；992＝补丁 837 入册后；R161 前 989；agent v1.0.6 变基 118/404 两枚随 hermes_yaml 迁移各增 1 段；v1.0.7→v1.0.8 双跳变基与 395/397 兼容修复重生成后 2026-12-21 实测 991）', () => {
    const series = readFileSync(resolve(PATCHES_DIR, 'series'), 'utf8')
      .split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
    expect(series.length).toBe(514)
    let sections = 0
    for (const p of series) {
      sections += diffGitSections(readFileSync(resolve(PATCHES_DIR, p), 'utf8')).length
    }
    // 985 = 951 标准写法 + 34 去前缀写法 + 1 补丁 827 修复新增段 − 2 退役补丁各 1 段（375/396）
    //        − 1 重建补丁 753 对迁移测试的净差分为零（P-2 回退 fork 适配后与上游原形一致，段消失）
    //        + 1 补丁 832（平台路由政策：四个高危域与技能供给执行面限超管）
    //        + 1 补丁 833（平台路由政策：其余自写域全部纳管）
    //        + 2 补丁 834（验收报告 unverified：acceptance_report 与 kanban_tools_schemas 两段）
    //        − 1 补丁 541 v0.8.40 重锚摘段（上游整删 useStarInvitation.ts，该段随文件消亡）
    //        + 1 补丁 541 追加 PageSidebarNav 段（上游 star 拆除把 openHistory 悬空路由名留在 :36）
    //        + 2 补丁 600 与 759 各多改一个测试文件（600 的占位指派人守卫让上游 test_kanban_tools.py
    //          四条用例变红；759 扩了失控词表却没带上 401 的冻结断言。存量红清偿批，规格
    //          2026-12-11-agent-patch-tests-red-closeout）
    //        + 1 补丁 836（v0.8.44 上游新文件 identity.ts catalogFiles 补 mimo case，union 含
    //          mimo 致 TS2366；台账刷新批 2026-12-15）
    //        − 1 补丁 732 v1.0.5 重锚后 hermes_cli/kanban_db_dispatch.py 的两段并成一段（该文件增删行
    //          多重集逐行相同，增 32 删 3；台账刷新批 2026-12-16）
    //       （2026-12-16 实测 990；v1.0.8 双跳变基与 395/397 重生成后 2026-12-21 实测 991；
    //         − 1 补丁 819 退役（2026-12-22 studio v0.8.48 换血：上游锁文件 follow-redirects 已是 1.16.3，
    //           该补丁整条变基后成空提交）
    //         + 2 补丁 837（studio 生产依赖安全收尾：package.json 的 overrides 与 package-lock.json 两段；
    //           台账全量刷新批 2026-12-23）
    //         + 2 补丁 313（排队消息编辑与拖拽的客户端接线补回：聊天状态仓库与消息列表两个文件各增一段；
    //           复盘改进批 2026-12-23，规格 2026-12-23-full-retro-guards-isolation 变更 5）
    //         + 1 补丁 760（技能存储合一：目录推导挪了技能目录、上游的档位目录校验没跟上，补一节改
    //           packages/ekko-agent/src/agent/profile-agent.ts；全量回归修复批 2026-12-23，
    //           规格 2026-12-23-full-regression-and-fixes 变更 7）
    //         + 2 补丁 838（起始页与登录默认落点改落 /app：login-redirect.ts 与 router/index.ts 两段；
    //           CI 与走查遗留批 2026-12-23，规格 2026-12-23-ci-walk-leftovers）
    //         + 1 补丁 410（v1.1.0 升级批：上次进展段挪进上游的 kanban_db_context.py，多一个文件段；补丁 604 的
    //           kanban_db.py 段换成同一文件，净 0。规格 2026-12-24-vendor-upgrade-agent-v1100）
    //         + 1 补丁 839（回合凭证管理写拒绝：上游鉴权中间件 auth.ts 一段；吸收轮 2026-12-27，
    //           规格 2026-12-27-agent-workbenches-metr-msft-absorption）
    //         series 变更时随实数更新）
    expect(sections).toBe(992)
  })
})
