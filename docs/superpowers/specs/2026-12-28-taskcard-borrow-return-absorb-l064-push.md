# 吸收轮 L064 推送的任务卡借还（2026-12-28）

> 吸收总账：不适用（纯治理提交，没有外来材料；被推送的批次本身是吸收轮 L064，规格 `2026-12-27-formal-contract-receipt-absorption.md`）

日期：2026-12-28。写给谁看：核对推送前门 `L0.scope-check` 与 `L0.intent-drift` 绑定的人。

## 变更

| # | 文件 | 改什么 |
|---|---|---|
| 1 | `.qgate/registers/task-intent.json` | 槽位登记本批卡 `absorb-l064-20261228`（范围＝待推送主干相对 `origin/main` 的实际变更集：上一批的归还提交、他在先推送的 `f75b7f471e` 与本批合并），借出前在位的是 2026-12-09 的 `n39-1821-harness-gates-20261209`（状态取自本地主干 `649c6c4ce8`） |
| 2 | `custom/qgate/gate-packs/l0/gates/scope-check.yaml` 与 `intent-drift.yaml` | `acknowledgedSha256` 同步为 intent 命令打印的值（命令自动重绑） |
| 3 | 本规格；`docs/manuals/aistudio-design-document-index.md` | 治理借卡与还卡两笔提交；索引重渲 |
| 4 | `team/shared/research/tech-components-ledger-20261027/tech-components-ledger.md` | 第一轮回归被隐私守门拦下后，Lean 4 行去掉带外置盘卷名的本机路径（经特性分支提交 `ca0390e0d3` 合入） |

## 决策记录

| # | 决策 | 依据 | 代价与备选 |
|---|---|---|---|
| D1 | 沿仓规第 14 条与规格 `2026-11-27-task-card-single-slot-return`、`2026-12-27-taskcard-borrow-return-absorb-l063-push` 的做法：推送前登记本批卡，推送成功后把登记文件与两处绑定按字节归还到在先状态 | 槽位只有一个，在位的卡属于别的会话在途任务，不改写它 | 归还提交照旧压在本地主干，随下一次推送上去：单推归还提交会被在位卡的范围判成范围外。不用 `qgate waive`，不用 `--no-verify` |
| D2 | 整合与推送都从一个干净临时检出 `push-absorb-l064` 发起：从本地 `main`（含在先归还提交 `649c6c4ce8`）起临时分支 `chore/push-absorb-l064`，先合入远端新提交 `f75b7f471e`，再以 `--no-ff` 合入 `feat/formal-receipt-absorption`；推送成功后本地主干快进到同一提交 | 主检出里有别的会话未提交的 `team/` 改动，推送前档的 `py-team` 面读工作树；本地主干与远端主干各自领先一个提交，不改写任何一方的提交 | 多一次临时检出的注入与门禁构建件构建（实测注入 28 秒、构建 3 秒）；推完经 git 通道移除临时检出 |
| D3 | 卡范围写成十一个路径族，`patches/` 下只实际改动补丁 `592` 一枚，不写 `vendor/**` | 本批在上游目录下零文件入库；范围写到整棵上游树会让基线替换这类变更不经任务卡就能过 | 范围比实际变更集略宽，以推送前门的逐文件比对为准 |
| D4 | 待推送提交先经回归入口跑合并档回归，再推送；推送前钩子照常再跑推送前档 | 合并后的树比已回归过的分支尖 `296fe9ac4f` 多出四笔提交（归还提交、远端技能文档、Lean 小试读数、本批合并），合并档回归以最终待推送的树为准 | 多一轮回归时间 |

## 验证

读数采自 2026-12-28 上午，干净临时检出 `.claude/worktrees/push-absorb-l064`（分支 `chore/push-absorb-l064`）。

- 整合：`git merge --no-ff origin/main` 得同步合并 `1f31dcd39c`（只带入 1 个技能文档文件）；`git merge --no-ff feat/formal-receipt-absorption` 得合并提交 `ef3963e5e8`（72 个文件，`vendor/` 下 0 个文件入库），两次合并均无冲突。合并前核对：本分支改动文件与归还提交、远端新提交的改动文件交集为空。
- 待推送内容相对 `origin/main`（`f75b7f471e`）共 76 个文件，分布在 `.qgate`、`.swarm-yuan`、`config`、`custom`、`docs`、`patches`、`runtime`、`skills`、`team`、`scripts` 与仓根 `RELEASE-MANIFEST.json` 十一个路径族。
- 临时检出注入：`npm run inject` 输出 `RESULT status=complete`，用时 28 秒；`runtime/hermes_cli/kanban_gates.py` 与注入后的 `vendor/hermes-agent/hermes_cli/kanban_gates.py` 经 `cmp` 一致。门禁构建件 `npm run qgate:build` 用时 3 秒。
- 设计文档索引：`node scripts/maintenance/gen-doc-indexes.mjs --write` 重渲后 `--check` 为 `0 problem(s)`。
- 分支尖补做的一笔提交 `14e36afce8`（Lean 小试读数与合并前加固）在分支上经吸收总账守门（17 条）、文档单一事实源守门（7 条）与提交钩子通过；规格收据随新内容重绑，账本第 1005 行的哈希与提交内容一致。
- 登记：`node custom/qgate/dist/cli.js intent` 打印 `sha256: d5c191b05f1367282e1ce001c8cf9a4d82fb7cc49e7e02131354d370f62e54a5`，并自动重绑 `l0/intent-drift.yaml` 与 `l0/scope-check.yaml` 两处；槽位由 `n39-1821-harness-gates-20261209` 换成 `absorb-l064-20261228`，无修订记录。如实留痕：首次登记（哈希 `a0a2bb0f…`）后，执行会话为探测哈希口径敲了一条带 `--revise` 的登记命令并附加 `--help`，该命令不把 `--help` 当帮助处理，实际在卡上追加了一条理由为「noop」的修订记录；发现后重新登记回干净状态，提交的是重新登记后的结果。
- **第一轮合并档回归（待推送提交 `0d618640fc`）**：`npm run regress -- --scope merge` 退出码 1，16 面中 15 面通过、1 面失败。失败面是 `py-team`（279 秒），失败项 `team/tests/test_internal_process_ids.py::test_known_private_values_absent_by_digest`：技术组件台账 Lean 4 行里写了带外置盘卷名的本机绝对路径，团队包是对外分发面，隐私守门按摘要把它拦下。其余 15 面通过，逐面用时：`vitest` 576 秒、`sim-gates` 218 秒（31 文件 389 条）、`build` 74 秒、`typecheck-client` 63 秒、`yuan-registry` 58 秒、`py-runtime` 53 秒、`typecheck-harness` 16 秒、`qgate` 15 秒、`release-check` 7 秒、`dependency-audit` 6 秒、`merge-invariants` 5 秒、`friction-evolution` 5 秒、`catalog-check` 2 秒、`governance-budget` 1 秒、`bundle-budget` 通过。
- **处置**：在特性分支去掉该路径、改为指向仓内规格（提交 `ca0390e0d3`）。用回归矩阵同一个解释器单跑该测试文件：修复后 4 条全过；把路径放回去的反向探针 1 条转红，证明守门在位。随后以 `--no-ff` 合入待推送分支（合并提交 `ba0d48cd03`）。
- **第二轮合并档回归（提交 `d8fdff01de`，代码树与第一轮只差那一行台账）**：同一条命令，退出码 0，**16 面全部通过**。逐面用时：`vitest` 478 秒（Test Files 1,449 通过、5 跳过；Tests **13,151 通过**、14 跳过，跳过项均为仓库既有）、`py-team` 254 秒、`sim-gates` 162 秒（31 文件 389 条）、`build` 58 秒、`typecheck-client` 53 秒、`yuan-registry` 49 秒、`py-runtime` 43 秒、`typecheck-harness` 15 秒、`qgate` 12 秒、`dependency-audit` 6 秒、`release-check` 6 秒、`merge-invariants` 4 秒、`friction-evolution` 4 秒、`catalog-check` 1 秒、`governance-budget` 1 秒、`bundle-budget` 通过；9 面的通过结果正常落盘缓存。
- **第一次推送（10:23:35，待推送提交 `cbb735655d`）未成**：`git push origin HEAD:main` 的推送前钩子里，门禁 L0 六门全部通过（`convention-alignment`、`acceptance-coverage`、`intent-drift`、`registers`、`requirement-trace`、`scope-check`，`governance-lint` 0 problem），回归矩阵推送前档被负载闸拦下：1 分钟负载在 57 到 145 之间（上限为核数 10 的 3 倍即 30），等 600 秒未回落，按环境不满足退出码 2，钩子拒绝推送，远端未变。同时段实测负载来自环境进程（窗口服务、百度网盘、宿主记忆服务、Docker），没有测试在跑；没有改走全量测试入口绕过。
- **第二次推送（10:37:10，同一提交）成功**：只把等负载的上限延到 30 分钟（环境变量 `AISTUDIO_REGRESS_LOAD_WAIT_MS=1800000`），负载上限与并发不变。门禁 L0 六门再次全部通过；等负载共采样 26 次（最低 31.1、最高 97.4），11:07 前后回落到 30 以下放行。推送前档 **7 面全部通过**：`py-team` 181 秒、`sim-gates` 155 秒、`py-runtime` 29 秒、`yuan-registry` 18 秒、`qgate` 17 秒、`friction-evolution` 5 秒、`governance-budget` 1 秒。上传结果 `f75b7f471e..cbb735655d  HEAD -> main`，11:09:54 完成；`git ls-remote --heads origin main` 复核远端主干为 `cbb735655dc98b0e0cad4703058562b087a59fb1`。
- **本地主干快进与主检出重放**：回主检出 `git merge --ff-only chore/push-absorb-l064`，本地 `main` 由 `649c6c4ce8` 快进到 `cbb735655d`，别的会话未提交的 `team/` 改动原样未动。因补丁 `592` 内容变了，主检出 `npm run clean`（13 秒）后 `npm run inject`（29 秒）输出 `RESULT status=complete`，`runtime/hermes_cli/kanban_gates.py` 与注入后的 `vendor/` 副本 `cmp` 一致；`governance-lint --budget` 0 problem，`merge-invariants --check` pass。
- **归还**：`git checkout 649c6c4ce8` 取回三件，与 `649c6c4ce8` 逐一 `cmp` 一致（`n39-1821-harness-gates-20261209` 卡、`279d8a41` 绑定）。归还提交留在本地主干，随下一次推送上去。
- **顺带核出、未处置的一条临近到期**：`config/mechanism-budget.json` 里整机回归单飞锁 `regression-single-flight` 的复核日是 2027-01-06，不在本批复核顺延的 8 条里；到期后 `governance-budget` 同样会拦推送，须在那之前真实复核。

## 设计文档影响

DESIGN_SYNC: none——纯治理提交，不改设计正本与数字总账；被推送批次对设计正本的修订由规格 `2026-12-27-formal-contract-receipt-absorption.md` 声明并随合并进位。

## 任务卡

### 完成条件

借出：卡登记与两处哈希绑定一致且随借出提交入库；待推送提交过合并档回归；推送过门。归还：三件按字节等于在先状态，归还读数补进本规格。

### 输入与来源

仓规第 14 条与规格 `2026-11-27-task-card-single-slot-return`、`2026-12-27-taskcard-borrow-return-absorb-l063-push`；用户 2026-12-27「按建议完成」与 2026-12-28 对交付汇报的「按建议继续」，代码侧改动由规格 `2026-12-27-formal-contract-receipt-absorption.md` 治理。

### 工作流边界

干净临时检出 `.claude/worktrees/push-absorb-l064`；推送成功后回主检出 `main` 快进并归还。只动上表三件；本批其余改动由规格 `2026-12-27-formal-contract-receipt-absorption.md` 治理。主检出里别的会话未提交的 `team/` 改动不触碰、不带入任何提交。

### 工具与副作用

任务卡命令行登记；设计文档索引用 `node scripts/maintenance/gen-doc-indexes.mjs --write` 重跑；合并档回归走 `npm run regress -- --scope merge`；推送用 `git push origin HEAD:main`，推送前钩子跑门禁 L0 与回归矩阵推送前档。对外副作用是这一次推送本身。

### 结果与证据

借出哈希 `d5c191b05f1367282e1ce001c8cf9a4d82fb7cc49e7e02131354d370f62e54a5`；推送提交 `cbb735655d`（合并提交 `ef3963e5e8` 与补修合并 `ba0d48cd03`）；推送与归还读数见「验证」节。

### 异常与恢复

推送被范围检查拦下时，按差集补齐卡范围后 `intent --revise` 并重绑，不改门、不绕门。推送前档转红时，先分清是本批提交还是临时检出环境造成，不在主检出改冲突、不带病推送。回退＝归还三件并删本规格。

### 验收反例

- 用 `qgate waive` 或 `git commit --no-verify` 代替登记 → 红例。
- 推送后不归还，或归还时改写了在位卡的任何字节 → 红例。
