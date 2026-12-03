---
name: kanban-crash-recovery
version: 1.2.0
description: Use when kanban worker crashes mid-task or retries exhaust.
---

# Kanban Worker 崩溃恢复（写入已落盘场景）

> 来源：2026-09-04 t_313de14a 实例——run20 写入 6 项全部落盘后崩溃于验收阶段，run21 重试又异常退出，重试耗尽显示「已放弃」，orchestrator 外部分级验收后亲自 complete 收口。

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

来源：earendil-works/pi v1.5.0→v1.7.0 调研（卡 t_ae1b1429 报告 §6 N1 吸收二；store.ts:276-279 注释原文「the row never says an archived session works, so the waker leaves it alone」；store.ts:249-250/302、waker.ts:1-6）。

1. **归档＝行级标志＋唤起条件排除归档＋报告守卫拒绝「归档对象报 working」**。归档不是删除，但归档对象对一切自动唤起（waker／放卡守护／cron 轮询）不可见。
2. **恢复只清标志，不自动续跑**。恢复动作仅解除归档态；继续执行必须显式 start（显式触发的 runner 出现）。本侧同构：unblock／restore 不等于续跑指令，续跑必须重新进入调度。
3. 与本 skill 既有流程的关系：崩溃重试是显式调度行为，不在本条约束内；本条约束「归档对象被静默唤起」与「恢复动作夹带续跑」。

## 在途对账三步（2026-12-03 增 v1.2.0，上游 OpenExecutive，L035 轮）

来源：OpenExecutive `api/routes/chat.py:52-59,2383-2452,2526-2537`、`memory/turns_in_flight.py:1-16,117-155`、`workflows/python_job_later.py:49-77,631-662`（#1111@0ed85df2、#1107@cdadb998、#1141@d6133cdb；delta 报告 `~/.hermes/shared/research/openexec-delta-20261203/REPORT.md` 必吸收 M4''，t_b735004b 接手吸收）。

1. **失败也留痕**：worker 失败回合把委托原文与失败说明落成可见记录（原话＋中断点），下游以 failed 标志判失败——不只留卡状态，卡片状态可以被重试覆盖，留痕不会。
2. **启动对账**：编排会话重启后对在途登记逐条对账，每条被切断的卡留「被切断」告示（半途失败与正常完成的分界一眼可见）。
3. **先销登记再补记录**：对账先删登记行再补存档——顺序反了，每次启动都会把同一条失败重复告示一遍。

## 红线

- 同一条目出现两份 = 档案污染 = 任务失败。任何增量写入（含重试 worker 的写入）前必须查重。
- 卡片状态显示「放弃」≠ 工作未完成。以磁盘实际内容为准，不以卡片状态为准。
- 验收工具用 hermes_tools.terminal 跑 grep（多次出现次数用 grep -c），比 search_files 更精确判重。