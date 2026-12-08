# 2026-12-08 runtime 清单对账报告（批三附带小规格）

> 读者：本仓 AI 会话与接手者，用来查 runtime-manifest.json 72 条与补丁链的实测差异、每条差异的定性、以及为什么本批没有把 3 个文件同步回 runtime/。
> 上游规格：`2026-12-08-dormant-guards-revive.md` 变更 3。对账工具：`scripts/maintenance/runtime-manifest-reconcile.mjs`（`--check` 守门）。

## 变更

- 新增 `scripts/maintenance/runtime-manifest-reconcile.mjs`：在临时目录把 `patches/series` 里路由到 hermes-agent 的 122 枚补丁按序回放到 `vendor/hermes-agent` 纯净副本上得到「应有注入态」，再按 `runtime-manifest.json` 逐字节比较 `runtime/<source>`。不依赖当前检出的 vendor 是否已注入，worktree 与主检出读数一致（本批实测：重放态与主检出注入态 vendor 对全部 72 条逐字节一致）。
- `runtime/` 下文件零改动。上游规格变更 3 原定在「3 个缺补丁段文件」上执行同步，实测证伪（见决策记录 D2），按规格工作流边界「发现规格与代码事实不符时停下写进报告」停手。

## 对账读数（2026-12-08，重放 122 枚补丁后）

72 条里 54 条一致，18 条差异，分三类：

| 类别 | 数量 | 文件 |
|---|---|---|
| runtime 领先（纯超集） | 4 | `gateway/run_inbound.py`、`gateway/session_kanban.py`、`tools/file_tools.py`、`tools/kanban_tools.py` |
| mixed（双向各有独有行） | 3 | `hermes_cli/kanban_db_dispatch.py`、`tests/hermes_cli/test_kanban_verification_levels.py`、`tests/hermes_cli/test_project_pause.py` |
| vendor 里没有（runtime 独有扩展，补丁链不产出） | 11 | `agent/action_gate.py`、`hermes-skills/coding-delegate/`（2）、`plugins/studio-file-approval/__init__.py`、`plugins/style-charter/`（3）、`tests/hermes_cli/test_acceptance_gate.py`、`test_acceptance_report.py`、`test_delivery_version.py`、`tests/tools/test_outcome_policy.py` |

## 逐条定性

**runtime 领先 4 条**（部署面优先取 runtime/，行为不丢；均未被后续补丁覆盖，属 runtime 独有内容）：

1. `gateway/run_inbound.py`：多 2 行——审查 P0-1 修复的溯源注释（说明 v0.23.3 起门面路线）；函数体与补丁链逐字一致。
2. `gateway/session_kanban.py`：同上，多 2 行审查 P0-1 修复注释。
3. `tools/file_tools.py`：多 38 行——`_check_stale_repo_write` 陈旧会话拒写守卫（2026-11-21 覆写波根因防护），runtime 独有扩展。
4. `tools/kanban_tools.py`：多约 196 行——HumanGate 决策 grant 只读消费者（权威写入在 TypeScript HumanGate，runtime 侧只读），runtime 独有扩展。

**mixed 3 条——上游规格称「runtime 缺补丁段」，重放实测证伪：三者的 runtime 副本都是领先演进**，重放态独有的行是被 runtime 重写掉的旧形态，不是 runtime 丢失的补丁段：

1. `hermes_cli/kanban_db_dispatch.py`：runtime 带 board-team-fence 强化版——`_board_json_unreadable`（board.json 损坏 fail-closed）＋接入 `hermes_cli/board_team_keys.py`（本身是 runtime 独有模块）；补丁链停在 391/419/723/741 的旧形态。若按「缺补丁段」把重放态同步回 runtime，会删掉活体围栏强化，`runtime/tests/hermes_cli/test_board_team_fence.py` 守的功能随即退化。
2. `tests/hermes_cli/test_kanban_verification_levels.py`：runtime 是 2026-11-19 结果交付批新版（放行判据=当前评审周期逐条 AC 验收报告＋reviewer≠implementer），文件头自述「替换 patch 775 中的旧版测试」；补丁链只有 775 的旧版（事件时序判据）。同步回 runtime 等于把旧判据测试发回宿主。
3. `tests/hermes_cli/test_project_pause.py`：runtime 多两行 docstring（tier=T1 立法说明）与 `create_task` 参数序调整；补丁链停在 732 原版。

**vendor 里没有 11 条**：全部是 runtime 独有扩展（部署面专属文件与测试），`runtime-manifest.json` 登记它们就是为了部署，补丁链本就不产出。`tests/tools/test_outcome_policy.py` 曾被怀疑由 806 产出——核实 806 只在注释里提到它，不产出文件。

## 决策记录

| # | 决策 | 依据 | 代价与备选 |
|---|---|---|---|
| D1 | 对账基准用「补丁链重放态」而非当前检出的 vendor | worktree 的 vendor 是 pristine（未注入），直接比会得到 69 条假差异；重放态与主检出注入态实测逐字节一致，且任何检出读数可复现 | 直接比 vendor（否决：读数随检出注入态漂移）；读主检出（否决：跨检出依赖，CI 不可用） |
| D2 | 3 个 mixed 文件**不同步**回 runtime/ | 上游规格 D3 已否决「以 vendor 注入态覆盖 runtime」；实测三者均为 runtime 领先演进，同步会删 board-team-fence 强化、回退结果交付批测试——规格「缺补丁段」前提被重放证伪，按工作流边界停手写报告 | 按规格字面同步（否决：回退活体功能）；本批回植补丁链（超范围：需新增补丁号并动预算，见挂账） |
| D3 | 差异定性登记在脚本 `CHARACTERIZED` 表里，`--check` 对未定性差异红 | 「差异均有定性」要可机检，不能只活在文档里；分类变化（领先变 mixed 等）同样红 | 只写文档（否决：守门空转，与本轮复活的主题自相矛盾） |

## 验证

- [x] `node scripts/maintenance/runtime-manifest-reconcile.mjs --check`：退出 0，54 一致＋18 条差异全部已定性（读数见上表）。
- [x] 重放态 vs 主检出注入态 vendor：72 条逐字节一致（0 mismatch）。
- [x] 变异探针：从 `CHARACTERIZED` 删任一条目，`--check` 即红（实施批实测）。
- [ ] `runtime/` 文件同步：未执行（D2），无测试面受影响。

## 挂账

- **runtime 领先内容回植补丁链**：4 条纯领先里的两个功能扩展（file_tools 陈旧会话拒写守卫、kanban_tools HumanGate grant 消费者）与 3 条 mixed 的 runtime 新版（fence 强化、两个测试新版）目前只活在 runtime/ 与宿主，补丁链无载体；宿主或 SIM 走 pristine＋补丁链供给时会缺这些功能。根治=逐件回植为补丁（新增补丁号、动机制预算 patches 上限），建议随下一升级批立项。

## 设计文档影响

DESIGN_SYNC: touched（随主规格 `2026-12-08-dormant-guards-revive.md` 的 DESIGN_SYNC 一并落 `docs/DESIGN.md`：治理章节补 runtime 清单对账守门一句）
