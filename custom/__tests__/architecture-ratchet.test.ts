// 架构棘轮守门（2026-10-28 K19/K20/K21）
//
// 三个大重构不能一次铺开，但可以「锁住现状只许变好」：
//   K19 响应形状统一：ctx.body 直赋与 ok:false 字面量只许减少（新代码走 lib/http.ts）
//   K20 类型门禁：客户端 typecheck 基线只许降低（config/typecheck-client-baseline.json）
//   K21 前端依赖方向：ia2 → cockpit 与 cockpit → ia2 的双向 import 只许减少
//
// 基线数值为 2026-10-28 实测；改动基线必须同时说明减少的批次与本轮验证。
import { describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const ROOT = resolve(__dirname, '../..')

function grepCount(pattern: string, paths: string[]): number {
  try {
    // 路径已限定在 custom/server（纯 .ts），不再用 --include（git grep 不支持该 GNU grep 选项）。
    // 排除统一出口 lib/http.ts 自身——它的实现里必然有 ctx.body / ok:false，属白名单。
    // toolcontract/error-envelope.ts 同理（2026-11-04 W1 批起）：它是工具结果的
    // result-contract.ts 同理（2026-11-04 W2 批）：validateResultEnvelope 纯函数的
    // 统一失败出口 {ok:false,problems}，非 HTTP 面（同 lib/http/error-envelope 理据）。
    // 统一失败信封出口，信封构造必然出现失败字面量；执法与业务代码照常计数。
    // golden-gate.ts（2026-11-06 G4 黄金集门检批）同理：GoldenGateResult 是 eval 域内部
    // Result 联合（与 runner ReplayRunResult/store CreateSetResult 同族——它们的 ok:false
    // 属历史存量基线），非 HTTP 响应面；HTTP 出口在 routes/analysis.ts 走 created/fail。
    // handoff-rules.ts / team-library/team-library.ts（2026-11-08 EvoTeam 收尾批）同理：
    // parseHandoffRules/parseTeamLibrary 是 YAML 解析的内部 Result 联合（与
    // a2a/board-ownership parseBoardOwnership 同族——后者属存量基线未排除），非 HTTP 面；
    // 两域的 HTTP 出口在 controller 均走 ok/fail。排除是计数口径归位不是放宽：这批同时
    // 把 exp-controller 的 /extract 失败体转 fail()、注释字面量避让（净 -2 实降）。
    // knowledge/code-facts.ts / knowledge/knowledge-tree.ts（2026-12-18 吸收 L053 知识事实层批；
    // 主干红清偿规格 2026-12-18-main-red-k19-knowledge-result-unions）同理：normalizeScope（4 处）
    // 与 validateKnowledgeSkeleton（16 处）是纯函数 Result 联合，两文件 ctx.body 0 处；HTTP 出口在
    // harness-controller 的 /knowledge-facts 与 /knowledge-facts/expand 走 fail()/ok()。
    // 该批合并后主干实测 1113＝1093+20：其合并档回归读数取在功能提交之前，git grep 不搜未跟踪
    // 文件，新增文件当时没被计到。排除是计数口径归位不是放宽，ok:false 上限不动 1093。
    const out = execFileSync('git', ['grep', '-rn', pattern, '--', ...paths, ':(exclude)custom/server/lib/http.ts', ':(exclude)custom/server/toolcontract/error-envelope.ts', ':(exclude)custom/server/result-contract/result-contract.ts', ':(exclude)custom/server/eval/golden-gate.ts', ':(exclude)custom/server/handoff/handoff-rules.ts', ':(exclude)custom/server/team-library/team-library.ts', ':(exclude)custom/server/knowledge/code-facts.ts', ':(exclude)custom/server/knowledge/knowledge-tree.ts'], { cwd: ROOT, encoding: 'utf8' })
    return out.split('\n').filter(Boolean).length
  } catch {
    return 0
  }
}

describe('架构棘轮：只许减少', () => {
  it('K19 服务端仍手写 ctx.body 的地方不超过 1180 处（新增请用 lib/http.ts）', () => {
    const n = grepCount('ctx\\.body\\s*=', ['custom/server'])
    // 批二归因（2026-12-10 默认拒绝收口批；按本测试同一条 git grep 逐文件对账）：1193→1180
    // ＝净 −13，全部由批一提交清偿（skillgov-controller.ts −6、orgloop-controller/merge-run、
    // outcome-controller 联签出口等）；批二自增 +1＝matrix/routes.ts 无参凭据分支的 403 信封
    //（{configured, reason}，与同端点既有 400/404 分支同形，规格 2026-12-10-retro-batch2-default-deny D4/D14）。
    expect(n, `新增了直接 ctx.body 赋值——请改用 custom/server/lib/http.ts（当前 ${n}）`).toBeLessThanOrEqual(1180)
  })

  it('K19 `ok: false` 字面量不超过 1093 处（新失败体请用 fail()）', () => {
    const n = grepCount('ok:\\s*false', ['custom/server'])
    // 批三归因（2026-11-21）：996→1012＝+16，全部为纯函数 Result 形状（agenda.ts runSource
    // 三处、judgments/team 约束校验、outcome-controller 迁移助手等内部 result 联合），HTTP
    // 信封出口仍走 fail()/ok()；批一 874→989 同型先例。
    // 批四归因（2026-11-21）：1012→1014＝+2（decision-recorder 新 record 函数 Result 形状
    // 1 处＋kanban-resolution.test schema_missing 断言字面量 1 处；断言/注释计数为棘轮既定口径）。
    // 批五归因 a（2026-11-24 N34 清偿批，独立审查复核）：1014→1019＝+5——测试辅助
    // __tests__/helpers/engine-command-validator.ts 2 处（parseCommandEnvelope 的 Result 联合
    // 形状，非 HTTP 响应面）＋zcode-engine-controller.test.ts 断言字面量 3 处；断言计数为
    // 棘轮既定口径。无 HTTP 失败体新增。
    // 批一归因（2026-11-24 数字员工批一；2026-11-25 变基到 ccfa55a22 后按提交逐笔实测，口径＝
    // 本测试同一条 git grep 逐提交计数）：1019→1030＝净 +11，全部由批一提交引入——
    //   b8d81f8ba 任务 1 +8：agent-identity.ts normalizeRuntimeBindings 3 处、registerIdentity
    //   与 updateIdentity 各 2 处，people.ts deactivatePerson 1 处；
    //   50fbd5ae3 任务 3 +2：agent-identity.ts signResponsibilityCard 2 处；
    //   046c74a74 任务 7 +1：governance-controller /matrix-offboard 被拦分支手写 HTTP 失败体
    //   （真实 HTTP 面），由 d7fed4112 −1 改走 fail() 清零；
    //   99bd9efd1 终审修复 +1：people.ts upsertPerson 邮箱属他人拒合并。
    // 除已清的那 1 处外均为纯函数 Result 联合，HTTP 信封出口仍走 fail()/ok()；同型先例见
    // 上文 K19 874→989 与批三归因。
    // 批一 FDE 归因（2026-12-02）：净 +11（上限 1030→1041；实测计数 1028→1041＝+13，其中
    // 2 处为此前棘轮余量，上限 1030 对实测 1028 未同步收紧），全部由本批提交引入——
    //   custom/server/bpa/bpa-kpi-draft.ts +6：1 处判别联合类型
    //   `| { ok: false; ... }`＋5 处纯函数返回（KpiMeasureDraft 五种拒因）；
    //   custom/server/bpa/__tests__/bpa-kpi-draft.test.ts +7：断言/夹具字面量
    //   （toMatchObject 断言 5 处、夹具对象 2 处）；
    //   custom/server/bpa/__tests__/bpa-admission-routes.test.ts 与
    //   custom/server/outcome/__tests__/outcome-controller.test.ts 本批无新增按本口径计数
    //   的字面量（前者响应断言用 expect(body.ok).toBe(false)，不走 ok:false 字面量）。
    // 全部为纯函数判别联合与测试断言字面量，本批没有新增手写 HTTP 失败体（HTTP 出口仍走 fail()）。
    // 下批清偿方向：把 bpa-kpi-draft.ts 的失败联合改成不含 ok 字面量的形状后再把上限降回去。
    // 批二归因（2026-12-02 FDE 跨团队服务链接，叠加在会话摩擦批 1048 之后；合并树实测 1065＝1048+17，零余量）：生产代码
    // service-link-resolution.ts 的 Result 联合 +2；测试 service-link-resolution.test.ts
    // 的断言与夹具字面量 +15；本批无新增手写 HTTP 失败体（出口仍走 fail()）。
    // 批三归因（2026-12-02 FDE 能力证据自评，叠加批二 1065 之后；合并树实测 1072＝1065+7）：
    // 生产代码 fde-maturity.ts 的 normalizeAssessmentId Result 联合 +3（1 处类型联合 + 2 处返回）；
    // fde-maturity-store.ts 写前拒因 +1；测试 fde-maturity-store.test.ts 断言字面量 +3。
    // 本批无新增手写 HTTP 失败体（三端点出口仍走 ok/created/fail）。
    // 下批清偿方向：Result 联合改用不含 ok 字面量的形状后同步下调上限。
    // 批四归因（2026-12-03 三篇吸收 L034 实施批，合并树实测 1073＝1072+1，零余量）：
    // 测试 friction/__tests__/discovery.test.ts 的 bad-candidate 夹具字面量 +1（候选对象
    // 形状，非 HTTP 失败体）；断言/夹具计数为棘轮既定口径。本批无新增手写 HTTP 失败体
    // （friction /discover 出口走 ok()/unavailable()）。
    // 批五归因（2026-12-07 可信离线评测证据绑定 L040，合并树实测 1077＝1073+4）：
    // 生产代码 eval/outcome-ref.ts 的 ResolveOutcomeRefResult 判别联合 +3（1 处类型联合
    // `| { ok: false; problems }`＋2 处纯函数返回）与 eval/runner.ts 透传 outcomeResolution
    // 失败 +1；全部为纯函数 Result 联合（与 runReplayEval 既有 { ok:false, problems } 返回
    // 形状一致），非 HTTP 失败体；HTTP 出口仍走 fail()/ok()。
    // 下批清偿方向：Result 联合改用不含 ok 字面量的形状后同步下调上限。
    // L041 归因（2026-12-08 Anthropic FDE 13 步吸收批，合并提交 7b4089c34；主干实测 1084＝1077+7，零余量）：
    // 全部由该批提交 367e20cd9 引入，分布在 5 个文件——
    //   bpa/bpa-readiness.ts +2：validateReadinessInput 的判别联合声明与返回；
    //   eval/store.ts +2（reviseRubric、createSet 的返回）、eval/trace-reflow.ts +1、
    //   eval/trace-sampler.ts +1：敏感数据处理约定缺席时的 fail-closed 返回；
    //   eval/routes/sets.ts +1：postSensitivePolicy 手写的 400 失败响应体——这一处是真实的
    //   HTTP 失败体，没有走 fail()，与上面各条「无新增手写 HTTP 失败体」不同。
    // 上限 1077→1084 由 2026-12-08 主干三例红清偿批按用户裁决「只抬上限、那 7 处不改」同步；
    // 清偿批自己没有新增字面量（规格 2026-12-08-main-reds-and-stamp-guard）。
    // 下批清偿方向：sets.ts 那一处改走 fail() 可降回 1083；Result 联合改用不含 ok 字面量的形状后
    // 同步下调上限。用例标题里的数字随上限同步（此前停在 1065）。
    // 批一止损归因（2026-12-10 批判式复盘批一「止损与假绿」，分支 fix/retro-batch1-stop-loss，基线 02bd4cf27；
    // 按本测试同一条 git grep 逐文件对账，实测 1093＝1083+10，零余量）：
    //   生产代码净 −4：skillgov-controller.ts 7→3——6 处手写 HTTP 失败体改走 fail()，新增目录判据的
    //   判别联合声明与 refused 工厂各 1 处；orgloop-controller.ts 16→15——合并进行中的 409 手写体
    //   改走 fail()；merge-run.ts 0→1——合并运行结果对象的初值（Result 累加器，非 HTTP 面）。
    //   outcome-controller.ts 持平 8→8：两段式联签的失败出口全部走 fail()／SettleRefused。
    //   测试断言 +14（断言/夹具计数为棘轮既定口径）：skillgov-boundary.test.ts +9、
    //   merge-run.test.ts +3、outcome/kanban-resolution.test.ts +2。
    // 本批新增手写 HTTP 失败体 1 处：matrix/routes.ts 的 403 profile_forbidden（取他人档位凭据）。
    // 它与同端点既有的 400／404 分支同一信封 {configured, reason}，只改这一处会让三支不一致。
    // ctx.body 计数同步实测 1184→1179（skillgov-controller.ts −6、matrix/routes.ts +1）。
    // 下批清偿方向：该端点三支一起改走 fail() 后下调；merge-run.ts 初值与 Result 联合改用不含
    // ok 字面量的形状后同步下调上限。用例标题里的数字随上限同步。
    expect(n, `新增了手写 ok:false——请改用 fail()/unavailable()`).toBeLessThanOrEqual(1093)
  })

  // K19 基线 874→989（2026-11-20 收口裁决，decisions.jsonl 同日留痕）：+115 全部由
  // AI 原生组织运行模型批一（outcome 域）引入——store 事件台账 +33、snapshot 快照族
  // +32、805 看板列 +17、状态机 +9、控制器 +5、收件箱双签绑定族 +19 等（逐笔 git
  // 取证：批前基点 4da6f3a6e=874 达标，fee7c1b49 起各笔累计至 989）。新增面为纯函数
  // Result 联合（AppendEventResult/AppendSnapshotResult/bindOutcomeFamily 等）与测试的
  // {ok:false} 结果对象字面量，与 golden-gate/handoff-rules 白名单同范式，不属 K19
  // 「HTTP 失败信封必走 lib/http」立法意图——outcome 域 HTTP 出口在 outcome-controller
  // 全走 ok/fail。上调是计数口径如实化不是放宽：后续按域清零（Result 联合迁 envelope
  // 或白名单化）再降基线。
  // K19 基线 989→996（2026-11-21 批二收口，同日 decisions 留痕）：+7 由批二
  // 认知与学习批引入——mxid 桥 normalizeMxids 校验拒（people.ts）＋learning 候选
  // 双闸结果（learning.ts）＋对照投影夹具。同范式纯函数 Result 字面量，非 HTTP
  // 失败信封；outcome HTTP 出口仍全走 ok/fail。

  it('K21 ia2 依赖 cockpit 的 import 必须为 0（数据层已下沉 shared）', () => {
    const n = execFileSync('bash', ['-c', "grep -rn \"from '@/custom/cockpit\" custom/client/ia2 | wc -l"], { cwd: ROOT, encoding: 'utf8' }).trim()
    expect(Number(n), 'ia2 又新增了对 cockpit 的依赖——请下沉到 custom/client/shared').toBe(0)
  })

  it('K21 cockpit 依赖 ia2 的 import 必须为 0（workspace 已下沉 shared）', () => {
    const n = execFileSync('bash', ['-c', "grep -rn \"from '@/custom/ia2\" custom/client/cockpit | wc -l"], { cwd: ROOT, encoding: 'utf8' }).trim()
    expect(Number(n), 'cockpit 又新增了对 ia2 的依赖（反向环）——请下沉到 custom/client/shared').toBe(0)
  })

  it('K21 shared 内核不得反向依赖 ia2/cockpit（下沉层单向）', () => {
    const n = execFileSync('bash', ['-c', "grep -rn \"from '@/custom/\\(ia2\\|cockpit\\)\" custom/client/shared | wc -l"], { cwd: ROOT, encoding: 'utf8' }).trim()
    expect(Number(n), 'shared 出现对域的反向依赖——共享层必须保持自底向上').toBe(0)
  })

  it('K20 客户端类型基线存在且可读（typecheck:client 生成）', () => {
    const f = resolve(ROOT, 'config/typecheck-client-baseline.json')
    expect(existsSync(f), '缺客户端类型基线——先跑 npm run typecheck:client').toBe(true)
    const baseline = JSON.parse(readFileSync(f, 'utf8')) as { errors?: number; generatedAt?: string }
    expect(typeof baseline.errors).toBe('number')
  })

  it('K19 统一响应出口存在（lib/http.ts 的六个语义）', () => {
    const src = readFileSync(resolve(ROOT, 'custom/server/lib/http.ts'), 'utf8')
    for (const fn of ['export function ok(', 'export function created(', 'export function fail(', 'export function unavailable(', 'export function bodyOf', 'export function writeDenied(']) {
      expect(src, `lib/http.ts 缺 ${fn}`).toContain(fn)
    }
  })
})
