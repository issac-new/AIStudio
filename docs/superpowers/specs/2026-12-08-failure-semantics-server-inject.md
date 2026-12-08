# 2026-12-08 批二·出错时的行为：预算策略损坏、IDE Git 面归属、注入自愈核对与补丁头解析

> 缘起：全面复盘批（`2026-12-08-full-retro-systemic-patterns.md`，由批一分支承载，合入后可在主干查到）第二类问题的前三条与第三类的补丁头解析。用户裁决「按建议修复」。
> 读者：本仓 AI 会话与接手者，用来判断预算策略文件坏了会发生什么、IDE Git 面凭什么放行、注入自愈报成功时凭什么信。
> 状态：实施中，工作树 `.claude/worktrees/failure-semantics-server-inject`（分支 `fix/failure-semantics-server-inject`，自远端主干 6ab3794a6 起）。

## 背景

- 预算策略：`custom/server/tokenbudget/budget-policy.ts` 的 `readPolicies` 读文件出任何异常都返回空表，「文件坏了」与「没配策略」无法区分；`custom/server/toolpipeline/enforce-gate.ts` 的执法钩子给预算检查另包了一层只注释「不阻断」的 catch，严格模式（`HERMES_TOOL_ENFORCE_STRICT=1`）也拦不住。同文件对工具策略读取出错的处理是「配置坏了即拒」（`pv.status === 'error'` 分支）。`setBudgetPolicy` 与 `removeBudgetPolicy` 先读再写，文件损坏时读到空表，下一次管理端写入会把损坏的文件覆盖成只剩一条策略。
- IDE Git 面：`custom/server/controllers/ide/git.ts` 的 8 个接口（status、diff、stage、commit、branches、checkout、push、log）只校验 `root` 是绝对路径且是 git 仓库；路由器挂在全局鉴权之后，不在平台路由策略的保护名单里（`vendor/hermes-studio/packages/server/src/bootstrap/routes.ts` 第 458 行只列四个路由器）。同域的 `controllers/ide/automations.ts` 第 78 行到第 79 行与引擎面都在用 `custom/server/zcode/engine-controller.ts` 第 43 行的 `workspaceAccessDenied`。
- 注入自愈（在册 N38-6）：`scripts/ensure-injected.mjs` 的 `healMissingZcodeFiles` 补放时把相对 `vendor/zcode` 的短路径传给 `--include`，而 `scripts/inject.mjs` 的 `applyPatchAtRoot` 在仓内布局下带 `--directory=vendor/zcode`，没有文件命中；下一行照打「restored」并以 0 退出。
- 补丁文件头：`scripts/lib/zcode-patch-manifest.mjs` 第 37 行与 `scripts/platform/inject/journal.mjs` 第 19 行各有一条只认 `diff --git a/x b/x` 的正则；`patches/series` 登记的 513 枚补丁共 985 个文件头段，其中 34 段（18 枚）写作 `diff --git x x`，不被识别。

## 变更

1. **预算策略读取区分三种结果**（`custom/server/tokenbudget/budget-policy.ts`）：文件不存在返回空表；文件存在但解析不了，或顶层 `policies` 不是数组，抛出带路径与原因的 `BudgetPolicyFileError`；数组里的不合法条目照旧过滤。`setBudgetPolicy` 与 `removeBudgetPolicy` 在文件损坏时抛错、不写文件。验收：`custom/server/tokenbudget/__tests__/budget-policy.test.ts` 新增用例，损坏文件的字节在写入尝试前后一致。
2. **预算的管理端接口如实降级**（`custom/server/harness/harness-controller.ts` 第 799 行到第 834 行的四个路由）：`GET /budget-policies` 与 `GET /budget-status` 在策略文件损坏时经 `custom/server/lib/http.ts` 的 `unavailable(ctx, 原因)` 返回 `available:false`；`POST /budget-policy` 与 `POST /budget-policy/remove` 返回非 2xx 且带 `error` 键。`custom/server/governance/posture.ts` 第 170 行起读到损坏文件时把预算计数标为不可得，不写 0。验收：`custom/server/harness/__tests__/harness-controller.test.ts` 与姿态读数的测试各补用例。
3. **执法钩子对预算策略损坏按模式表态**（`custom/server/toolpipeline/enforce-gate.ts` 的 `ekkoEnforceGateHook`）：严格模式返回拒绝，错误文案写明「预算策略文件损坏且 strict 模式开启」，并发拒绝事件；默认模式照旧放行，但在 stderr 打印一行警告并记一条放行的策略决策（理由字段写 `budget-policy-unavailable`）。验收：`custom/server/toolpipeline/__tests__/` 下新增用例覆盖两种模式；默认模式的放行能从策略决策记录里查到。
4. **IDE Git 面接入归属闸**（`custom/server/controllers/ide/git.ts`）：8 个接口解析出 `root` 之后调用 `workspaceAccessDenied(ctx, root)`，命中即返回（函数内已是 403）。未启用鉴权的部署与 super_admin 的放行逻辑沿用函数既有分支。验收：`custom/server/controllers/ide/__tests__/git.test.ts` 为 8 个接口各补一例，普通用户访问未注册的工作区得 403、已注册且可访问的工作区行为不变、super_admin 与未启用鉴权的部署放行；另加一条源码扫描断言，路由器里每个处理器都调用了归属闸，新增接口漏加即红。
5. **注入自愈补放后核对**（`scripts/ensure-injected.mjs` 的 `healMissingZcodeFiles`）：`--include` 的包含串按 `scripts/inject.mjs` 导出的 `treeGitCtx` 给出的前缀补全；补放之后核对文件是否在位，不在就报失败并非零退出。验收：既有测试文件里新增用例，在临时目录复现「包含串不带前缀时 `git apply` 报 Skipped 且退出 0」，修复后文件恢复；带一个「包含串写错」的对照，必须以非零退出。
6. **补丁文件头解析统一**：`scripts/lib/zcode-patch-manifest.mjs` 导出一个解析函数，两种头部写法都认；`scripts/platform/inject/journal.mjs` 改用它，删掉自己的正则。验收：`custom/server/zcode/__tests__/zcode-patch-manifest.test.ts` 对两种写法各有一例；对 `patches/series` 在册补丁全量解析，识别出的文件头段数等于 985（改动前 951）；`scripts/__tests__/inject-check.test.ts` 里注入日志相关用例随解析函数更新并通过。

## 决策记录

| # | 决策 | 依据 | 代价与备选 |
|---|---|---|---|
| D1 | 文件损坏向上抛错，由调用方决定降级形态 | 仓规不变量「源缺席返回不可得，不猜数」；空表会被当成「没配策略」 | 继续返回空表并打日志（否决：管理端写入仍会覆盖损坏文件） |
| D2 | 默认模式放行但留信号，严格模式拒绝 | 严格模式的既有语义是「裁决面内部异常即拒」（`enforce-gate.ts` 文件头注释）；默认模式维持 2026-10-16「零阻断先预警」裁定，「先预警」要求有信号 | 两种模式都拒（否决：推翻 2026-10-16 裁定） |
| D3 | 管理端写入在文件损坏时拒绝 | 覆盖损坏文件会让其余策略无法找回 | 先备份再覆盖（否决：多一份备份要管，且损坏原因没有暴露） |
| D4 | Git 面用引擎面同一个归属闸函数 | 同域已有先例，口径只应有一处 | 另写一套按角色判断（否决：两套口径会漂移） |
| D5 | 归属闸之外加一条源码扫描断言 | 这一面已经漏过一次，新接口再漏时没有检查会响 | 不加（否决：同一类漏洞会再来） |
| D6 | 自愈的修法是补全包含串并核对结果，不改 `applyPatchAtRoot` 的通用行为 | 通用函数在正常注入链里工作正常，问题只在补放这一处调用传错了路径 | 改通用函数自动补前缀（否决：会影响正常注入链的路径匹配） |
| D7 | 解析函数放在清单模块里导出，日志模块引用它 | 两处正则各写一遍才会漂移；清单模块已有测试 | 新建一个共享模块（否决：多一个文件，没有第二份消费者） |

## 验证

2026-12-08 实施回填（主干探雷）：`npx vitest run custom/server/tokenbudget/ custom/server/controllers/ide/__tests__/git.test.ts custom/__tests__/lib-http-deny.test.ts` 41 例全过（合并后复跑）；批内六面 19 文件 223 例、typecheck:harness 通过；五处变异探针由实施子代理执行（读数见提交 7a8b22ee6 说明）。

2026-12-08 推送后由主会话复跑取数（一次性工作树，`bc0fe90cf5`；`toolpipeline` 一面另在注入态的主检出 `47817b3df6` 上跑，因为干净基线的工作树里「注入态守门」用例必红，实测 13 例失败、135 例通过）：

- [x] `npx vitest run custom/server/tokenbudget/`：2 个文件 14 例通过。
- [x] `npx vitest run custom/server/toolpipeline/`：13 个文件 148 例通过，1.66 秒。
- [x] `npx vitest run custom/server/harness/__tests__/harness-controller.test.ts`：15 例通过。
- [x] `npx vitest run custom/server/controllers/ide/__tests__/git.test.ts`：27 例通过。
- [x] `npx vitest run custom/server/zcode/__tests__/zcode-patch-manifest.test.ts` 与 `scripts/__tests__/inject-check.test.ts`：2 个文件 19 例通过。
- [x] 注入自愈用例所在的测试文件：`npx vitest run scripts/__tests__/inject-noop-guard.test.ts`，20 例通过。
- [x] `npm run typecheck:harness`：通过（退出码 0）。
- [x] 变异探针五处，主会话实跑；每处改完 `git checkout` 还原，五个源文件探前探后 sha256 一致，还原后复跑全过：
  - `readPolicies` 改回返回空表（`budget-policy.ts` 第 79 行抛错改成 `return []`）：2 例变红，含「JSON 解析不了 → 读面抛 BudgetPolicyFileError」。
  - 去掉钩子里对严格模式的判断（`enforce-gate.ts` 第 742 行 `if (strictOn)` 改成 `if (false)`）：1 例变红，「strict 模式：拒绝……」。
  - 去掉一个接口的归属闸调用（`controllers/ide/git.ts` 第 319 行）：2 例变红，「GET /status：普通用户访问未注册工作区 → 403」与源码扫描断言。
  - 包含串去掉前缀（`scripts/ensure-injected.mjs` 第 68 行去掉 `${zcCtx.relPrefix}`）：`inject-noop-guard.test.ts` 里 1 例变红（源码扫描断言）。先误跑了 `inject-check.test.ts`，12 例仍全过，那个文件不覆盖自愈逻辑。
  - 解析函数改回只认一种写法（`scripts/lib/zcode-patch-manifest.mjs` 第 21 行去掉去前缀写法的分支）：3 例变红，含「patches/series 在册补丁全量解析：文件头段数=985」。
- [ ] 合并档回归 `npm run regress -- --scope merge`：没有逐批跑。六个批次全部合入后在主干 `ba3fe3694` 跑过一次，16 面 12 通过、4 失败，四个失败面单跑复绿（定谳见复盘总规格）；其后包含本批的叠合树由另一会话在 22:30 到 22:36 跑过一次，16 面 16 通过。

## 任务卡七项

### 业务完成条件

预算策略文件损坏时，严格模式的工具调用被拒，默认模式的放行有记录，管理端读接口说「不可得」，写接口拒绝；IDE Git 面的每个接口都校验工作区归属；注入自愈报成功时文件确实在位；两种写法的补丁文件头都能被识别并记入注入日志。

### 输入与来源

全面复盘批规格；在册挂账 `2026-12-04-release-v1025-pending-batch.md` 的 N38-6；`custom/server/AGENTS.md`（域索引与 fail-soft、fail-closed 不可混用的约定）；`enforce-gate.ts` 文件头注释里 2026-10-16 与 2026-10-21 两次用户裁定的原文。

### 工作流边界

只改本规格点名的服务端与脚本文件及其测试、`docs/DESIGN.md` 一行。不改 `scripts/inject.mjs` 的通用函数、不改 `vendor/`、不改鉴权中间件本身、不改他人在途批的文件（`scripts/zcode-engine.mjs`、`custom/__tests__/architecture-ratchet.test.ts`、`custom/__tests__/aistudio-technical-whitepaper.test.ts`、`docs/manuals/aistudio-technical-whitepaper.md`）。实现中发现规格与代码事实不符时停下写进报告，不自行扩大范围。

### 工具与副作用

vitest、临时目录里的真实 git。副作用：策略文件损坏时严格模式下的工具调用由放行变为拒绝；开启鉴权的部署里普通用户对未注册工作区的 Git 操作由放行变为 403。

### 结果与证据

`BudgetPolicyFileError`、四个路由的降级分支、钩子的两种表态、8 个接口的归属闸调用、自愈的包含串与核对、共享的文件头解析函数；读数见「验证」。

### 异常与恢复

严格模式误拒：修好或移走损坏的策略文件后恢复。Git 面误拒：确认工作区已在会话里注册且该用户可访问；单用户部署不启用鉴权时不受影响。自愈报失败：按打印的补丁名与路径重放对应补丁。

### 验收反例

策略文件损坏时严格模式仍放行；损坏文件被一次写入覆盖成只剩一条策略；普通用户对未注册工作区 `git push` 成功；新增第九个 Git 接口没接归属闸而测试仍绿；自愈打印「restored」而文件不在；`diff --git x x` 写法的段不计入注入日志。

## 设计文档影响

DESIGN_SYNC: none（本批 DESIGN.md 策略引擎行的修订已随合并提交 `ec134d38a` 之前的批次合并兑现；本次提交只回填验证读数与统一声明口径）
