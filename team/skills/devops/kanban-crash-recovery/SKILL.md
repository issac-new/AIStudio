---
name: kanban-crash-recovery
version: 1.3.0
description: Use when kanban worker crashes mid-task or retries exhaust.
metadata:
  hermes:
    unattended: confirm
---

# Kanban Worker 崩溃恢复（写入已落盘场景）

> 来源：2026-09-04 <card-id> 实例——run20 写入 6 项全部落盘后崩溃于验收阶段，run21 重试又异常退出，重试耗尽显示「已放弃」，orchestrator 外部分级验收后亲自 complete 收口。

## 处置流程

1. **kanban_show(task_id)** 读 events：crashed 事件前的 heartbeat note = 写入进度快照（判断写到了哪一步、还差什么）。
2. **search_files/grep 核验目标文件**是否已有本任务条目——搜任务 body 中的关键原话锚点（如日期标题、原话金句、里程碑关键词）。
3. 三分支：
   - **已写入且完整** → 不重写。外部分级验收通过后，orchestrator 亲自 kanban_complete，metadata.crash_recovery 注明 run 序列与验收结论。
   - **部分写入** → patch 定点补缺项，勿整段重插。
   - **完全未写入** → 正常等重派，无需干预。
4. **卡片仍在自动重试中** → kanban_comment 留防重留言给重试 worker「先 grep 查重，已存在只验收不重写；同一 X 条目出现两份 = 任务失败」。
5. **重试耗尽显示「已放弃」但写入已落盘** → orchestrator kanban_complete 收口（卡片可正常 complete，owner=worker 不阻碍 orchestrator 收口）。

## 外部分级验收清单（不满足则不收口）

- [ ] 条目数恰为预期值（防重复）
- [ ] 章节归属正确（防错位）
- [ ] 相关表行数各 1 条（防漏插）
- [ ] 任务 body 关键原话锚点 grep 命中（防缩改）
- [ ] 文件总行数变化合理，结构未破坏

## 归档不变量与恢复不自动续跑（2026-11-29 增 v1.1.0，上游 pi，L027 轮）

来源：earendil-works/pi v1.5.0→v1.7.0 调研（卡 <card-id> 报告 §6 N1 吸收二；store.ts:276-279 注释原文「the row never says an archived session works, so the waker leaves it alone」；store.ts:249-250/302、waker.ts:1-6）。

1. **归档＝行级标志＋唤起条件排除归档＋报告守卫拒绝「归档对象报 working」**。归档不是删除，但归档对象对一切自动唤起（waker／放卡守护／cron 轮询）不可见。
2. **恢复只清标志，不自动续跑**。恢复动作仅解除归档态；继续执行必须显式 start（显式触发的 runner 出现）。本侧同构：unblock／restore 不等于续跑指令，续跑必须重新进入调度。
3. 与本 skill 既有流程的关系：崩溃重试是显式调度行为，不在本条约束内；本条约束「归档对象被静默唤起」与「恢复动作夹带续跑」。
4. **归档的覆盖范围是全部派生行，不可见由读取层定义**（2026-12-03 增 v1.3.0，pi p4，L035 轮必吸收③；锚 `apps/p4/plugins/things/archive.ts:1-20`、`packages/chord/docs/design.md:1951-1966`）。归档一个对象时，它的子任务、子代理登记、定时器、待重派项等派生行一并盖章，包括存放在别处、只是提到它的行。所有自动唤起路径读取的数据源在定义上就不含已归档行，不依赖每个调用方记得过滤。建议配一条守门测试：枚举全部自动唤起入口，断言每个入口都经归档过滤后的查询取数。
5. **唤起之前先过准入**（同轮必吸收③；锚 `apps/p4/docs/target-api.md:1615-1617`、`:1633-1635`）。任何触发（页面请求、外部消息、轮询）先通过目标对象的准入判定，才可能唤起 worker；未授权的触发唤不起任何东西。
6. **链路失联按崩溃处理**（同轮必吸收④；锚 `apps/p3-windows/Pi.Core/RecoveryBudget.cs:1-38`、`PageModel.cs` 的 `recoveryFrom`@f23e5ffd6a、46c7fa367a）。worker 的心跳或链路丢失时，除非随后有显式停止记录，一律按崩溃论，进入崩溃恢复流程；不得当作仍在运行继续等待。
7. **恢复预算由卡持有，按失败原因计数**（同轮必吸收④；锚 `apps/p3-windows/README.md:80-81`、`apps/p4/README.md:55-57`）。每种失败原因在到达健康检查点之前只允许恢复一次；预算挂在卡上而不是 worker 实例上，被替换的实例继承已花掉的预算；只有任务到达健康检查点预算才返还；恢复等待期间再次到达的同一原因失败归并，不重复发起恢复；恢复登录开始后、健康检查点之前再失败，本轮恢复终止并上报。

## 失败回合留痕与在途对账（2026-12-03 增 v1.2.0，上游 OpenExecutive #1141@d6133cdb/#1111@0ed85df2/#1107@cdadb998）

> 来源：OpenExecutive delta 必吸收 N3''（api/routes/chat.py:2383-2452、memory/turns_in_flight.py:117-155、workflows/python_job_later.py:631-662；报告 `~/.hermes/shared/research/openexec-delta-20261203/REPORT.md` §8）。崩溃/超时的回合不是「没发生」——失败状态本身要留痕，在途状态要可对账。长作业重启后的逐会话截断告示归 `long-session-hygiene`（分工不双写）。

1. **失败回合落盘**：回合失败（崩溃/超时/被杀）时按「原话保留＋失败帧」落盘——触发原话一字不动保留，附 `failed:true` 失败帧与中断说明；下游读盘即判该回合失败，不靠卡片状态或记忆补语义。
2. **在途登记表**：回合开始即登记，以任何方式结束（完成/失败/被杀）即清除——登记表存「在途」不存「结果」。
3. **重启启动对账**：进程/网关重启后对登记表逐条核对，对账先销登记再补记录——登记表内已消失却无落盘结果的回合，补「重启前没答完」告示（含会话与进度点）。

## 红线

- 同一条目出现两份 = 档案污染 = 任务失败。任何增量写入（含重试 worker 的写入）前必须查重。
- 卡片状态显示「放弃」≠ 工作未完成。以磁盘实际内容为准，不以卡片状态为准。
- 验收工具用 hermes_tools.terminal 跑 grep（多次出现次数用 grep -c），比 search_files 更精确判重。
