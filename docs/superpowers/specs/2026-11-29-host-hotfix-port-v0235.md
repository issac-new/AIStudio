# 2026-11-29 宿主修复回植批：完成交接归一（F2）＋任务目录修正＋两处宿主修复＋看门狗高负载容忍（补丁 823/824/825/826）

> 缘起：用户指令「收口宿主，立刻重启，再发新版」的前置批。宿主收口的达标线是部署面逐件与仓内产物一致；只读审计发现宿主上有仓里没有的功能，直接部署会把它们冲掉，所以先回植。审计在 2026-11-29 08:30—08:50 做，全程只读（`GIT_OPTIONAL_LOCKS=0` 的 git 读命令＋文件比对），期间不碰宿主。

## 审计事实

宿主 `~/.hermes/hermes-agent` 是 v0.23.4 基线（游离头 `18cdad35b04`＝v0.23.4 加一个终端界面本地提交），110 个已跟踪文件带改动、211 个未跟踪文件。宿主叠着两层覆盖：仓内部署过去的（`runtime/` 模板 72 件＋补丁触碰件 125 件），以及宿主自己的补丁机制（`~/.hermes/patches/` 现行 50 份，由 `apply-source-patches.sh` 在升级后重放）。

比对方法：对每个带改动的已跟踪文件，取「宿主有、上游纯净 v0.23.4 没有」的行，再减去仓内产物的行（模板件取 `runtime/<f>`，其余取 `vendor/hermes-agent/<f>` 注入态），得到宿主独有行；再把每一行归因到 `~/.hermes/patches` 现行补丁的新增行。

结果：

- 110 件里 61 件的宿主内容仓里已有；49 件含宿主独有行，其中 47 件 100% 由宿主补丁解释，另 2 件（`hermes_cli/cron.py`、`agent/tool_executor.py`）只剩旧形态残行。
- 与部署面交叉后：补丁触碰件 15 件待收口，零宿主独有行（覆盖即正确）；模板件被保留 35 件，其中 22 件是旧模板或纯基线（覆盖即正确），**13 件含宿主独有行**；另有 36 件不在部署面（仓里的部署碰不到，由宿主机制在基线切换后重放）。
- 未跟踪 211 件：100 件与仓一致；4 件内容不同（`tests/tools/test_outcome_policy.py` 与 `tests/hermes_cli/test_acceptance_gate.py`、`test_delivery_version.py` 是宿主为在本机跑测试做的适配或仓内更新；`hermes_cli/delivery_version.py` 仓内多 11-27 的过期校验）；105 件仓里没有（宿主自带技能与宿主独有模块，部署不触及）。

另有一处不在 13 件之内但同属回植范围：宿主补丁 `gateway-loop-watchdog-hostile-load.patch`（网关循环看门狗的高负载容忍）在纯净 v0.23.5 上预演冲突。它的实现仓内已由运行时模板承载（v0.23.4 换血批的外科合并），但配置字段与测试仓内没有——`gateway/config.py`、`gateway/run_startup.py`、`hermes_cli/config_defaults.py` 三个相关文件里零处引用，仓内产物只能用写死的默认值。

13 件的裁决：9 件仓内是超集或更新版，直接采用仓内（`gateway/shutdown_watchdog.py`、`tools/file_tools.py`、`gateway/session_kanban.py`、`hermes_cli/kanban_db_dispatch.py`、`hermes_cli/kanban_output.py`、`agent/tool_executor.py`、`hermes_cli/cron.py`、`locales/en.yaml`、`locales/zh.yaml`）。4 件含仓里没有的功能，本批回植。

## 变更

1. **补丁 823 `agent-kanban-handoff-normalize`**（清偿规格 2026-11-28-rulings-followup-cluster-doc 的 F2）：`hermes_cli/kanban_db.py` 新增 `_normalize_handoff_metadata`（别名 `artifacts→artifacts_produced`、`decision→decisions` 映射，缺键补空列表，补写项记入 `handoff_autofilled`）并在 `complete_task` 的散文产物合并之后调用；`tools/kanban_tools_schemas.py` 的 `kanban_complete` 说明补三支柱与验收报告（含 `deliveryVersionId`/`artifactChecksum`）文案；`agent/prompt_builder.py` 的看板段补三支柱一句；测试 `tests/hermes_cli/test_handoff_normalize.py`（12 例，自宿主 `tests/test_handoff_normalize.py` 迁入——仓内路由表只认 `tests/hermes_cli/` 等子目录前缀）与 `tests/tools/test_kanban_tools.py` 两处完成断言改为校验三支柱。
2. **补丁 824 `agent-kanban-managed-taskdir-artifacts`**：`create_task` 的 `workspace_kind` 默认值由 `str = "worktree"` 改回 `Optional[str] = None`；`_stage_completion_artifacts` 对 `dir`/`worktree` 任务把声明在工作区内的产物按引用登记为附件（不复制）。测试 `test_complete_reports_attachments_from_persistent_worktree`。
3. **补丁 825 `agent-host-hotfix-port-v0235`**（沿补丁 813 的并卷先例）：`tools/kanban_tools.py` 人工审批存储改用 `get_default_hermes_root()`（看板跨 profile 共享，审批也应共享一份，否则同一张有效授权随派单 profile 范围变化时隐时现）；`gateway/kanban_watchers_dispatcher.py` 健康面新增 `waiting_decisions`，等人决策的拍不计入卡死。测试 `tests/gateway/test_dispatcher_health_decision.py`（3 例）与 `test_human_gate_store_is_shared_across_profile_homes`。
4. **补丁 826 `agent-loop-watchdog-hostile-load`**：`gateway/shutdown_watchdog.py` 的高负载容忍由「仅运行时模板承载」改为补丁承载（差异取自 `runtime/gateway/shutdown_watchdog.py` 相对注入态的外科合并结果，6 个差异块）；`gateway/config.py` 补 `loop_watchdog_hostile_load_factor`、`loop_watchdog_hostile_load_deferrals` 两个字段及其读写（5 个差异块）；`tests/gateway/test_loop_liveness_watchdog.py` 补固定宿主负载的自动夹具、配置往返断言与三个用例（高负载下延后杀进程、预算内保持存活、正常负载照常杀）。来源补丁里 `run_startup.py`、`config_defaults.py` 两段是上游已有的无关残片，不取。
5. **`runtime/` 模板按新注入结果镜像**：`hermes_cli/kanban_db.py`、`tools/kanban_tools.py`、`tools/kanban_tools_schemas.py`、`gateway/kanban_watchers_dispatcher.py`（约定：补丁承载件的模板等于注入结果）；`gateway/shutdown_watchdog.py` 在 826 之后模板自然等于注入结果，不再是特殊的模板承载件。
6. **本体文件升 v1.5**：`team/profiles/_shared/02-org-orchestration/ontology.md` 取宿主现行版（2026-11-22 用户拍板，522 行；仓内 489 行），含别名归一条款。

## 决策记录

| # | 决策 | 依据 |
|---|---|---|
| D1 | 回植走补丁承载（新增 series 条目），模板按注入结果镜像，不直接改模板 | 814/822 先例；F2 原文「回植要同时改补丁序列、运行时模板、测试」 |
| D2 | `create_task` 默认值取宿主现行的 `Optional[str] = None`，等于撤销 814 带入的 `str = "worktree"` | 宿主签名守卫 `~/.hermes/bin/hermes-kanban-signature-guard.sh`（2026-10-09）明载 `"worktree"` 是错误值：无 `default_workdir` 的看板上建卡报错、5 个测试失败；守卫每 10 分钟把 `"worktree"` 就地修回。仓内 814 的这一行来自一份被污染的模板。不回植则宿主每部署一次被打回错误值、10 分钟内再被修回，两边永远对不上 |
| D3 | 「不强制工作区」与「工作区产物按引用登记」并成一份补丁 | 宿主 2026-11-18 提交（`5b35f969ab0`）是同一改动的两半：任务默认落到按任务管理的目录后，`_persist_scratch_completion_artifacts` 对非临时工作区不复制任何东西，声明的工作区产物需要另一条登记路径 |
| D4 | 两处互不相关的宿主小修复并一份补丁 | 补丁 813 先例（四项宿主热修并卷） |
| D5 | 回植 `waiting_decisions` | 宿主 2026-11-21 起在用（`hermes-legacy-residue-20261121.patch`），有配套测试；不回植则宿主管派单卡死报警的行为在部署后回退 |
| D6 | 其余 36 件宿主补丁文件本批不动 | 都不在部署面，由宿主 `apply-source-patches.sh` 在基线切换后重放；其中与仓内补丁重叠的部分（旧导入名等）已被仓内版本取代 |
| D7 | 9 件「仓内是超集」的文件以仓内为准 | 逐件看过差异：宿主侧只剩旧形态（`AuthorityRefusal` 别名、`hermes_state` 旧导入、v0.23.4 版看门狗），且缺仓内后加的功能（DoD 完成契约、交付版本过期校验、读面 version/verification 字段） |
| D9 | 看门狗高负载容忍改为补丁承载，而不是把宿主补丁在宿主侧重锚 | 它在纯净 v0.23.5 上冲突（上游重构了看门狗的取证路径）；改为补丁承载后仓内产物带上测试，宿主那份补丁的全部目标文件都由仓内覆盖 |
| D10 | 机制预算 `limits.patches` 505→509 并登记一条变更 | 仓规第 13 条：只加不减须配对退役或降级。配对项＝824 撤销 814 的一个差异块、826 把一个仅模板承载件降为普通镜像；四份补丁各写「上游原生提供等价功能时退役」 |
| D8 | `tests/tools/test_outcome_policy.py` 以仓内为准 | 宿主版是为了在没有仓的本机跑测试而读快照文件，属测试适配不是产品行为 |

## 验证

- [x] worktree 净基线 clean+inject 全量 complete、零失败，幂等二连；四枚新补丁直放（**523/523**；agent 补丁 119 枚，补丁触碰面 191 件）。
- [x] 四枚补丁的目标文件 py_compile 通过。
- [x] 拼合树 pytest：`tests/hermes_cli/test_handoff_normalize.py` 12 例、`tests/gateway/test_dispatcher_health_decision.py` 3 例、`tests/tools/test_kanban_tools.py` 57 例、`tests/gateway/test_loop_liveness_watchdog.py` 31 例（上游 v0.23.5 原有 28 例＋高负载 3 例）全绿；补丁自带测试集 **787 过/8 红，红集与主检出相同（净红 0）**；py-runtime 面 **282/282**。
- [x] 变异探针（逐个把改动拿掉，对应用例变红，还原复绿）：去掉 823 的调用点，三支柱断言红；撤销 824 的默认值，直接建卡用例红；去掉 824 的产物按引用登记，红；撤销 825 的等人决策，红；撤销 825 的审批共享，红；去掉 826 的延后分支，两个高负载用例红。**过程记录**：最初给 824 选的守门用例是工具层那条（省略工作区类型得到目录型任务），探针没有变红——工具层总是显式传值，默认值只影响直接调用——换成直接调用用例后才守住。仓里原先那条断言写的是临时目录，与实际行为不符，单独跑是红的，本批改成实际行为。
- [x] `runtime/` 相关模板与注入结果逐字节一致：`kanban_db.py`、`kanban_tools.py`、`kanban_tools_schemas.py`、`kanban_watchers_dispatcher.py`、`shutdown_watchdog.py`。
- [x] 治理预算 `node scripts/governance-lint.mjs --budget` 零问题；`npm test` **10643 过/0 红**；`npm run regress -- --scope merge` **15/15**；`merge-invariants --check` 通过；`gen-doc-indexes --check` 802 份规格零问题。
- [x] 回灌核对：13 件含宿主独有改动的模板件里，需回植的四件（`kanban_db.py`、`kanban_tools.py`、`kanban_tools_schemas.py`、`kanban_watchers_dispatcher.py`）宿主独有行逐行核对——`kanban_db.py` 60 行中 58 行逐字回植、2 行仓内是超集形态（同一条注释的首行、多一项的导入语句），其余三件全部逐字回植。
- [ ] 宿主侧收口后的逐件对账在收口批（规格 2026-11-29-host-closeout-v0235）里做。

## 设计文档影响

DESIGN_SYNC: touched —— `docs/DESIGN.md`（§4.2 完成交接归一段：本仓运行时已实现归一，补丁 823）、`docs/superpowers/specs/2026-10-23-swarmstudio-design-ledger.md`（2026-11-29 核对段）、`team/profiles/_shared/02-org-orchestration/ontology.md`（v1.5）。A.1 无新增功能条目（归一属既有「看板 done」需求的实现补齐）。
