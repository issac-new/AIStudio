# 2026-12-08 批四·同类残留清完：推演库请求超时、服务端 HTTP 出口与敏感键、主驱动走不到的容错分支

> 缘起：全面复盘批（`2026-12-08-full-retro-systemic-patterns.md`，由批一分支承载，合入后可在主干查到）第三类问题里本批承接的四项。用户裁决「按建议修复」。
> 读者：本仓 AI 会话与接手者，用来查哪几类「只修了一处」的残留被清掉了、守门加在哪里。
> 状态：实施中，工作树 `.claude/worktrees/residue-sweep`（分支 `fix/residue-sweep`，自远端主干 6ab3794a6 起）。

## 背景

- 推演库请求超时：2026-11-30 的提交 `75520d464` 只给 `simharness/mux/mx-lib.sh` 的 `studio()` 加了超时。复盘时按命令整体扫描，`simharness` 的 shell 脚本里 91 条 curl 有 30 条不带超时，分布在 10 个文件；其中产品脚本（顶层与 `mux/`）占 24 条：`aipay-scenario.sh` 3 条、`mx-clean.sh` 6 条、`mx-delivery-lib.sh` 3 条、`mx-delivery-smoke.sh` 1 条、`mx-lib.sh` 4 条、`mx-night-sentinel.sh` 1 条、`mx-platform.sh` 1 条，另有 5 条落在 `simharness/skills/aipaydev-dev/scripts/` 与测试脚本里。产品后端半死时这些调用会无限等待。
- HTTP 出口：`custom/server/lib/http.ts` 有 `bodyOf`（第 57 行附近）与 `writeDenied`（第 62 行附近）。另有 9 份本地 `bodyOf` 副本：`ctxnotes/ctx-notes-controller.ts`、`harness/workbench/controller.ts`、`proactivity/proactivity-controller.ts`、`review/review-controller.ts`、`reviewgov/reviewgov-controller.ts`、`secaudit/controller.ts`、`skillprovision/controller.ts`、`standingagenda/agenda-controller.ts`、`trust/controller.ts`。本地 `writeDenied` 有 3 份（本批范围）：`trust/controller.ts` 第 30 行、`harness/workbench/controller.ts` 第 33 行、`simcenter/sim-launch.ts` 第 77 行，它们是「是否拒绝」的布尔判断，返回体写作 `{ ok:false, detail:… }`，没有 `error` 键；共享库的同名函数是「写 403 响应」。`harness/harness-controller.ts` 第 144 行的同名副本由批二处理（同一文件只有一个写入属主）。
- 敏感键：`custom/server/AGENTS.md` 第 25 行写明 `toolcontract/` 是脱敏的单一事实源；它的 `SENSITIVE_KEY`（`custom/server/toolcontract/contract.ts` 第 484 行附近）有 13 个模式。`incident/tool-semantics.ts` 第 23 行的副本缺 `cookie`、`private_key`、`session_id`、`access_key`；`orgloop/orgloop-controller.ts` 第 372 行的副本另缺 `authorization`。`userenv/env-store.ts` 第 29 行那一份判定的是环境变量名、口径刻意更宽，不在本批。
- 主驱动容错分支：`simharness/aipay-scenario.sh` 第 27 行 `set -euEo pipefail`；第 2807 行用管道取验收编号清单，第 2808 行才判空并记问题单。管道里 `grep -oE` 没有命中时退出 1，赋值语句随之失败，脚本在赋值处退出。2026-12-08 在本机 bash 3.2.57 上用同写法复现：赋值之后的语句没有执行。第 1064 行是同型。

## 变更

1. **每条 curl 显式带超时**：上面点名的产品脚本里不带超时的 curl 调用逐条加 `-m <秒>`，秒数按用途取值并写在行尾注释里（健康探测 5 秒；本机服务与本地聊天服务器的接口 15 秒；需要长于 15 秒的在注释里写明原因）。`simharness/skills/aipaydev-dev/scripts/` 下 4 条与测试脚本里的 3 条逐条核实：确实没有超时机制的一并补上；已经有别的超时做法的（例如后台探测加超时杀进程）在报告里列出，不改。验收：`simharness/tests/mx-curl-timeout.test.sh`（新增）扫描 `simharness/*.sh` 与 `simharness/mux/*.sh`，合并续行、跳过注释行之后，不带 `-m` 或 `--max-time` 的 curl 调用数为 0；该测试由 `simharness/tests/run-gates.sh` 的通配自动纳入推演门。
2. **HTTP 出口收敛到共享库**：9 份本地 `bodyOf` 删除，改从 `custom/server/lib/http.ts` 引入；3 份本地 `writeDenied` 改名为 `denyUnlessSuperAdmin` 并移入 `custom/server/lib/http.ts` 作为共享函数，语义是「不是 super_admin 就写 403 并返回 true」，403 的返回体经共享 `fail()` 产生（含 `error` 与 `code:'forbidden'`）。改名前先全仓检索这四个接口的返回体有没有消费者读 `detail` 字段：有就在 `fail()` 的 `extra` 里保留同名键并在报告里写明，没有就不保留。验收：9 个控制器文件里不再有 `bodyOf` 的本地声明；`custom/server/__tests__/` 里新增用例覆盖 `denyUnlessSuperAdmin` 的三种调用方身份（未启用鉴权的部署、super_admin、普通角色）；`custom/__tests__/architecture-ratchet.test.ts` 的 K19 计数因 3 处手写失败体消失而下降（该测试文件本身不改，上限由他人在途批处理）。
3. **敏感键单一事实源**：`custom/server/toolcontract/contract.ts` 导出 `isSensitiveKey(name)`；`incident/tool-semantics.ts` 与 `orgloop/orgloop-controller.ts` 删掉各自的正则副本，改用它。验收：两处既有测试文件各补用例，`cookie`、`private_key`、`session_id` 在事件描述里不读值，`authorization` 作为台账字段名被拒。
4. **主驱动的容错分支可达**：`simharness/mux/mx-lib.sh` 新增 `mx_extract_ac_list <需求书路径>`，在 `set -euo pipefail` 下恒以 0 退出、输出去重排序后的验收编号清单（没有就输出空串）；`aipay-scenario.sh` 第 2807 行改用它，第 1064 行的同型写法照同一做法改写。验收：`simharness/tests/mx-extract-ac-list.test.sh`（新增）在本机 bash 3.2 下验证没有编号时输出为空、退出 0；`bash -n simharness/aipay-scenario.sh` 通过；改写的两处之后的判空分支在静态检查里可达（行号与分支写进报告）。

## 决策记录

| # | 决策 | 依据 | 代价与备选 |
|---|---|---|---|
| D1 | curl 逐条加 `-m`，不引入封装函数 | 7 个产品脚本里只有 2 个引用了 `mx-lib.sh`，封装函数要改引用关系 | 引入 `mxcurl` 封装（否决：要给 5 个脚本新增引用，改动面更大） |
| D2 | 守门测试的扫描面只含产品脚本（顶层与 `mux/`） | 这两面是长跑的推演链，半死服务会挂住整条链；技能副本与测试脚本不是 | 扫全目录（否决：技能副本由生成器产出，改它会与生成器漂移） |
| D3 | 布尔判断的本地副本改名后上移到共享库 | 同名异义是漂移的源头；上移之后只有一处定义 | 只改名不上移（否决：三处各留一份同义副本，下次又各写各的） |
| D4 | 敏感键的判定函数由 `toolcontract` 导出 | `custom/server/AGENTS.md` 已指定它是单一事实源 | 四份合并成一张新表（否决：`userenv` 那一份的口径刻意更宽，是另一件事） |
| D5 | 取验收编号抽成公共库里的小函数 | 主脚本有 3000 多行，直接在行内改写没有办法单测；公共库函数可以被测试引用 | 行内加 `|| true`（否决：两处同型各写一遍，且没有测试） |
| D6 | `harness-controller.ts` 里的 `writeDenied` 不在本批 | 批二正在改同一个文件的预算路由；同一文件只设一个写入属主 | 本批一并改（否决：两个并行批次写同一文件） |

## 验证

实施后回填（2026-12-08，工作树 residue-sweep，bash 3.2.57）：

- [x] `bash simharness/tests/mx-curl-timeout.test.sh`：PASS。变异探针：临时去掉 `mx-lib.sh` mx_login 的一条 `-m 15`，守门报「1 处裸 curl」退出 1；恢复后 PASS。实扫修正两处规格计数：`mx-platform.sh` 唯一的「curl」是 `for c in bash git curl jq node python3` 的工具存在性检查（非调用）；`simharness/skills/aipaydev-dev/scripts/` 实有 2 条裸 curl（`self-check.sh` 两处 GitHub Release 下载，补 `-m 120` 并注释原因），`gates-advisory.sh:215` 与 `gates-strict.sh:810` 已带 `--max-time`；测试脚本里的 curl 全部是打桩（`mx-clean-keep-rooms.test.sh` 的 stub），无真实网络调用。
- [x] `bash simharness/tests/mx-extract-ac-list.test.sh`：PASS（有编号去重排序、无编号/无验收段/文件缺席均空串退 0 且赋值后语句可达；`mx_git_show_first_match` 命中/无命中/文件缺席三态）。
- [x] `npm run regress -- --axis sim-gates`：通过（首跑红在 `shell-syntax-contract.test.sh`——新守门测试自身三处 `printf | grep -q` 违例，改 here-string 后复跑通过）。
- [x] 9 个控制器与 `sim-launch.ts` 的目标测试：`npx vitest run custom/server/__tests__/lib-http-deny.test.ts custom/server/__tests__/orgloop-clearance-interventions.test.ts custom/server/{ctxnotes,proactivity,review,reviewgov,secaudit,skillprovision,standingagenda,trust,simcenter}/` 39 文件 378 通过；`npx vitest run custom/server/harness/workbench/` 28 文件 375 通过。
- [x] `npx vitest run custom/server/incident/ custom/server/orgloop/ custom/server/toolcontract/`：9 文件 82 通过。
- [x] `npm run typecheck:harness`：通过。
- [ ] 合并档回归 `npm run regress -- --scope merge`：未跑（留收口时经回归入口执行）。
- [x] 判空分支可达（静态）：`aipay-scenario.sh` 第 2811 行 `AC_LIST=$(mx_extract_ac_list …)` → 第 2812 行判空记 `uat-no-ac` 问题单；第 1066 行 `_sens=$(mx_git_show_first_match …)` → 第 1067 行 if/else（无「涉敏」行走建安全评审卡分支）。
- [x] `detail` 消费者检索：三个写面（`/api/harness/workbench/*`、`/api/harness/trust/*`、`/api/harness/sim-launch/*`）的 403 返回体无消费者读 `detail`——客户端共享 request（vendor `api/client.ts`）按 `message→error→detail→description` 顺序取值，`error` 优先；服务端测试断言的是 `body.error`；故 403 体不保留 `detail` 键。
- [x] K19 棘轮：`ok:false` 字面量 HEAD 实测 1084（上限 1077，存量债为批前已存在、由他人在途批处理），本批净 -2（trust/sim-launch 两处手写失败体消失；新测试断言逐键书写不引入字面量）→ 1082。`custom/__tests__/architecture-ratchet.test.ts` 未改。

## 任务卡七项

### 业务完成条件

推演产品脚本里没有不带超时的 curl，并且有守门防回潮；服务端 HTTP 出口的请求体读取与 super_admin 判定各只有一处定义；敏感键的判定只有一处定义；推演主驱动在需求书缺验收编号时能走到记问题单的那一步。

### 输入与来源

全面复盘批规格；提交 `75520d464`（`studio()` 超时）；`custom/server/lib/http.ts`、`custom/server/AGENTS.md` 第 25 行；记忆 `regress-env-triage-and-external-disk-drop-20261129.md` 里 8802 端口半死挂住用例的实录；记忆 `never-edit-running-main-script.md`（改主脚本前先确认没有推演在跑）。

### 工作流边界

只改本规格点名的 shell 脚本、服务端文件及其测试。不改 `harness/harness-controller.ts`（批二在改）、不改 `userenv/env-store.ts` 的判定、不改 `vendor/`、不改 `custom/__tests__/architecture-ratchet.test.ts`。管道断言（`| grep -q`）的残留并入既有留待裁决项（N39-11），不在本批。实现中发现规格与代码事实不符时停下写进报告，不自行扩大范围。

### 工具与副作用

bash 3.2、vitest。副作用：原本不带超时的网络调用最晚 15 秒返回；非 super_admin 调用这四个写接口时返回体的失败形状从 `{ok:false, detail}` 变为共享 `fail()` 的形状；台账字段名含 `cookie`、`session_id`、`authorization` 等词的键从此被拒。

### 结果与证据

守门测试两份、共享的 `denyUnlessSuperAdmin` 与 `isSensitiveKey`、`mx_extract_ac_list`；读数见「验证」。

### 异常与恢复

某个 curl 的 15 秒不够用：按行尾注释找到原因，调大并在注释里写明。台账字段被新规则误拒：确认字段确实不存敏感内容后，在 `toolcontract` 的模式表里给出豁免理由再调整。合入前确认没有推演在跑（`pgrep -f aipay-scenario`）；有的话等它退出再合入。

### 验收反例

守门扫描面外又出现裸 curl；9 个控制器里还剩一份本地 `bodyOf`；两个同名函数语义仍然不同；事件描述里读出了 `cookie` 的值；需求书没有验收编号时主驱动直接退出而没有记问题单。

## 设计文档影响

DESIGN_SYNC: none。本批把已有的约定收敛到一处定义，不改变任何对外的能力或口径；设计正本对 HTTP 出口、脱敏来源与推演链的描述不变。本次提交只回填验证读数。
