# 2026-12-03 L035 跟进批：锚点全量复核、P110 核查与 FACT_SCRIPT_LOC 清偿

> 吸收总账：不适用（本批是 L035 轮的收尾跟进，不新开轮次、不裁决新的外来材料；L035 轮次行的来源档是主批规格 `2026-12-03-tech-ledger-refresh-delta-absorption.md`。2026-12-04 合并档回归修复批订正本行声明，见 `2026-12-04-merge-regression-fixes.md`）
> 状态：随批收口。承接 `2026-12-03-tech-ledger-refresh-delta-absorption.md` 的「未做与未验证」清偿，基于本地 main（7af72e278，点名刷新批合并态——origin/main 未推，故分支基点取本地 main，偏离仓规「从 origin/main 起分支」并在此声明理由）。

## 变更

1. **未做③清偿（锚点全量复核）**：五份 delta 报告的 303 个 file:line 锚点在各自钉住提交上 100% 行界内、0 失败 0 未解析（`~/.hermes/shared/research/20261203-tech-ledger-refresh/verify-anchors.py`，basename 索引解析报告短路径，可重跑）。子代理被用量配额 1308 打断的收尾自检以此机械全量替代（原抽检升级为全量）；边界：行界＋解析级核验，非逐锚语义比对，落地面 21 锚另行做过关键词级核验。台账 §二批注与 pi 行两处「抽检」表述同步升级。
2. **未做清单 P110 关闭（pi 语义 6 执行层核查）**：编排会话直读 `vendor/hermes-agent/hermes_cli/kanban_db.py` 核查——**满足**：complete_task（:2599-2668）判定全部在 write_txn 内重读重检（父卡重开竞态显式 re-check）、UPDATE 自带状态守卫（`AND status IN (...)`）与归属 CAS（`AND current_run_id = ?`）、rowcount!=1 即拒；claim_task 同构 CAS（:2090-2100，expect_assignee 进 WHERE）；文件头自述「WAL + BEGIN IMMEDIATE + compare-and-swap」（:10）。`force=True` 是显式人工旁路不属违反；本侧 kanban 无主体级 tick 权限面（判定对象是 claim 归属与状态机），语义 1-5 在 kanban 无对应执行面。执行层零改动，吸收总账 P110 处置记档待定→等效印证。
3. **存量告警清偿（FACT_SCRIPT_LOC）**：`skills/swarm-yuan/assets/facts.conf` 10080→10083（批内未登记的 +3 漂移，2026-12-03 晚复测补记），`docs/design-compendium-full.md` 重生成；self-check 该告警转绿。
4. **未做⑤精确化**：codex-security 真扫描未跑＝环境不具备（本会话 env 与 `~/.hermes/.env` 零 API key 命中），非步骤跳过；门禁运行时面持有 key 时可在任一小目标补端到端验证。
5. **明确不做**：不推送（等用户指令）；两政策项（P112 发布冷却、P115 x402 EVENTS）仍待用户裁决；v1.0.24 源码包补传属发版线。

## 决策记录

| # | 决策 | 依据 | 备选与否决理由 |
|---|---|---|---|
| D1 | 锚点全量复核与 P110 核查由编排会话直做，不派核查卡 | 两者都是有界机械/只读分析（锚点脚本可重跑、单文件代码阅读），子代理配额窗口（1308，23:50 重置）内不可派；主会话复跑核验本来就是派卡收口的 обязательный 环节 | 等配额恢复派卡（否决：任务半径小，等待无增益）；放弃核查（否决：P110 是报告自报的未核查项，留着即悬账） |
| D2 | 跟进批基于本地 main 而非 origin/main | 点名刷新批合并态（7af72e278）是全部跟进对象的语境，origin/main 尚未含它；从 origin/main 起分支会在合并时制造伪冲突 | 从 origin/main（否决：脱离批次语境，合并必冲突） |
| D3 | FACT_SCRIPT_LOC 只补值与注记，不回溯登记历史批 | 误差 +3 属批内未登记漂移，复测即值；历史链注记已含成因 | 逐提交回溯找出 +3 的确切来源（否决：成本高于收益，链注已给当下口径） |

## 任务卡七项

### 业务完成条件
未做清单 ③⑤ 清偿、P110 关闭、存量告警消除，四项验证全绿。

### 输入与来源
五报告与自带克隆；vendor/hermes-agent kanban_db.py；skills/swarm-yuan facts.conf 与 self-check。

### 工作流边界
只读上游克隆与 vendor；不触宿主；不改执行层代码。

### 工具与副作用
python/git/grep 只读核验；facts.conf 一个值与 compendium 重生成。

### 结果与证据
见「验证」。

### 异常与恢复
锚点解析器的分支返回值缺陷（多义命中数当行数）致两轮假溢出，修为返回真实行数后清零——探针自身缺陷先于结论怀疑（本仓裁决倾向）。

### 验收反例
行界内≠语义正确：不冒充逐锚语义比对（落地面 21 锚另行关键词核验）。

## 验证

- 锚点复核：303/303 行界内、0 失败 0 未解析（2026-12-03 23:2x 实测；pi 83／sage 105／openexec 32／x402 67／addyosmani 16）。
- self-check --check-only：`✓ 脚本行数 10083 = FACT_SCRIPT_LOC`，自检通过 exit 0（存量 warn 消除）。
- test-doc-numbers.sh：256 项断言 0 失败；registry-render.sh --check 通过。
- absorption-ledger 守门：14/14（P110 处置「等效印证」在词表内）。

## 设计文档影响

DESIGN_SYNC: none

本批无设计正本事实变更：锚点复核、P110 核查结论、FACT_SCRIPT_LOC 计数属批次事实载体（吸收总账、技术组件台账、swarm-yuan facts），不入 DESIGN.md 与设计总账；§5.4 基线与四模块载体在本轮主批（2026-12-03-tech-ledger-refresh-delta-absorption）已同批兑现并合并。
