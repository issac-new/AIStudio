# hermes-agent 基线换血 v1.0.6→v1.0.8（2026-12-20，同日两令：先 1.0.7 后改 1.0.8）

## 变更

用户 2026-12-20 两条指令：先「hermes agent 同步升级到 1.0.7」（宿主 VERSION=v1.0.7，同步口径），同日改令「升级到1.0.8吧」——本批终态钉 **v1.0.8**（`a6a705983d7`＝`v1.0.8^{commit}`，2026-12-20T08:07Z 发版）。v1.0.7 中间态保留在分支历史（基线 `915ddb665e`、链变基与红集读数均已取），链仓变基两跳：121 枚补丁先变基到 v1.0.7（564 一处冲突）再整链变基到 v1.0.8。换血前全网读数：上游 releases/latest 已是 **v1.0.8**（2026-12-20T08:07Z 发布，领先 v1.0.7 已 2089 提交），按用户明确指令本批钉 **v1.0.7**（`364f6582025`＝`v1.0.7^{commit}`，plugin-catalog bump），v1.0.8 记档，下轮刷新按 releases/latest 口径评估。

窗口：v1.0.6→v1.0.7 为 489 提交/925 文件 +34,855/−5,160；v1.0.7→v1.0.8 为 2089 提交（31 merge）/2159 文件 +121,288/−20,507。121 枚 agent 面补丁按整条变基法重锚（清单沿用 `agent-v1005-port/chainedit/repo-names.json`），链仓在 `/Volumes/nvme2230/home-lab/agent-v1007-port/chain-repo`（铺链 `git add -A`，v1.0.6/v1.0.7 双基线各落一提交）。

## 决策记录

| # | 决策 | 依据 | 代价与备选 |
|---|---|---|---|
| D1 | 终态钉 v1.0.8（同日两令演进：先 1.0.7 同步宿主，后改令「升级到1.0.8吧」） | 第二条指令明确；链仓两跳变基把 v1.0.7 中间态的全部验证（红集/冲突解）直接复用 | 2089 提交窗口冲突面大；备选「停在 v1.0.7」违反新指令 |
| D2 | 整条变基法（复用 v1.0.5 轮的 121 清单与链仓配方），铺链必须 `git add -A` | [[vendor-patch-chain-rebase-recipe]] 默认做法＋v1.0.6 轮实录教训（commit -am 漏新建文件、592 假红暴露） | 无 |
| D3 | 基线替换前逐文件验证子树相等（`git archive v1.0.7` 解包 diff -rq） | 本轮首跑 vendor-sync 曾在缓存树未 checkout 到目标 tag 时产出「差异 0」的假象；逐文件比对一次坐实 | 无 |

## 验证

- **补丁链变基（链仓 `/Volumes/nvme2230/home-lab/agent-v1007-port/chain-repo`，v1.0.6/v1.0.7 双基线）**：121 枚铺链（`git add -A`，0 空贴）；整条 rebase 到 v1.0.7 只在 564 一处冲突（上游在兜底分支前新增 `staging_failed` 通知分支，两侧合成，Python 语法核过）。
- **重生成 56 枚、保留 65**；工作树补丁 56 枚随批更新。
- **注入**：`npm run clean && npm run inject` RESULT status=complete；二次注入幂等 complete。
- **补丁自带测试红集**（72 文件，`vendor/hermes-agent/scripts/run_tests.sh` CI 一致性跑法）：首跑在隔离环境自举时撞网络超时中断（PyPI 可达但慢）；重跑 **72 文件 971 例 0 失败 3 跳过**。
- **三个包类型检查**：server 0 错、ekko-agent 0 错、desktop 2 错＝P212 存量语法错（813/1973 两行，换血前同在）。
- **载体链进位**：team/VERSION 首行 v1.0.7-team.1、version.json（base 1.0.7、commit 364f6582025）、VENDOR.md 行与批注（VENDOR_SYNC 单路径提交）、RELEASE-MANIFEST、team/README 双语、windows-x64-setup、运维参考、设计导读、培训手册 HTML、守门事实清单、DESIGN 基线段；`docs:sync` 重渲投影块；release:check 四模块全绿；版本当前值守门＋zcode 段数守门（990 维持）21 例全过。
- **v1.0.8 第二跳变基（用户同日改令「升级到1.0.8吧」）**：链整链从 v1.0.7 态再变基到 v1.0.8（2089 提交窗口），12 枚补丁 15 处冲突逐一合成（564/395×2/397×2/450×2/499/594×2/612/614/696×2/753/789×2/806；594 的 data_use 通路被上游 DispatchFacts 吸收，审计行保留；614 证据缩减器改在上游新 `_spill_tool_result` 抽象之前仅对文本结果运行）；83 枚重生成。注入 clean 全车道后以正确序列重放：complete＋二次幂等。
- **红集未执行（上游缺陷，如实记档）**：v1.0.8 的 uv.lock 在 darwin/py3.14 无解（`hermes-plugin-matrix-darwin-deps` 同时钉 mautrix==0.21.1 与 ==0.21.2），环境自举失败；上游 main 的 uv.lock 自 v1.0.8 零改动（未修）。72 文件红集在本树不可执行，换血的可执行验证由注入幂等＋三包类型检查（server/ekko 0 错、desktop 2 错＝P212 存量）＋合并档回归承担；lock 修复后补跑，挂 P252。
- **合并档回归（16 面，长等待闸）**：首轮 16 面 12 过 4 红，逐一归因后按轴复跑——merge-invariants（设计索引 936→937 漏登记新规格，重渲即过）、vitest（两类：R162 当前值残留十余处由 P4 守门枚举清零＝自伤已修；governance-ontology 三例＝v1.0.8 把 kanban_db 的 VALID_STATUSES import 移到 kanban_constants 转出口，`extractKanbanStatusFacts` 加第三条路径沿 re-export 直读 kanban_workflow.py，九态词表零漂移＝真集成面已修并入提交）、sim-gates（retention 守卫抖动，复跑绿）、py-team（内置盘剩余空间 4.4GB/2.7GB 低于宿主安全更新预检 10GB 阈值，20 例全部是同一预检拒绝＝环境红，磁盘大户为宿主 installs 54G 与 Docker 58G，不在本批处置范围）。最终读数：14 面 16 过 2 红（py-team＝内置盘空间环境红、vitest＝kanban-title-edit 一例撞宿主活体进程的 install.lock 文件锁（flock 持有者 python3.11 pid 99481），均为环境红）。

## 设计文档影响

DESIGN_SYNC: touched——`docs/DESIGN.md` 当前基线段：hermes-agent 行 v1.0.6→v1.0.7、段首核实句更新；与基线提交同批修订。

## 任务卡

### 完成条件

`vendor/hermes-agent` 入库子树等于 `v1.0.7^{tree}`；121 枚 agent 面补丁零失败零跳过落位（链仓重放与真实注入各核一次）；补丁自带测试红集 72 文件全绿；三包类型检查与换血前错误集比对在案；载体链进位 v1.0.7-team.1 全链一致（release:check 四模块全绿）；合并档回归通过后合入本地主干。

### 输入与来源

上游 tag v1.0.7（发布页）；`vendor/VENDOR.md` 升级流程；[[vendor-patch-chain-rebase-recipe]]；v1.0.6 轮三教训（`ledger-agent-v1006-round-20261218`）；用户 2026-12-20 指令。

### 工作流边界

工作树 `.claude/worktrees/vendor-agent-v1007`，分支 `chore/vendor-upgrade-agent-v1007`。只动 agent 基线与 agent 面补丁、载体链；不动 studio/zcode 基线；不动宿主安装树（宿主已是 v1.0.7，无部署动作）；不推送远端。

### 工具与副作用

`scripts/vendor-sync.sh`（显式 upstream 根）、链仓一次性仓在外置盘、`npm run inject`、上游缓存树同批 checkout 到 v1.0.7。

### 结果与证据

本规格「验证」节随轮推进补记；链仓日志与读数存 `/Volumes/nvme2230/home-lab/agent-v1007-port/`。

### 异常与恢复

补丁贴不上在链仓内解冲突；回退＝分支未合入主干前直接弃分支。

### 验收反例

入库子树对象不等于 `v1.0.7^{tree}` → 红例。任一枚 agent 补丁被跳过或静默缺件 → 红例。缓存树未 checkout 到目标 tag 就跑 vendor-sync → 红例。
