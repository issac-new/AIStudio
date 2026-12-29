---
name: kanban-receipt-disposition-orch
description: "Use when 处置 kanban 崩溃/放弃回执噪音、代跑决定性实验、给重绑 worker 挂收口导航。"
tags: [kanban, dispatcher, receipt, supervision, closeout]
metadata:
  hermes:
    unattended: confirm
---

# 回执噪音处置与代跑收口（orch 侧增量）

> 增量关系：崩溃文本定类与在途三信号在 default 的 `kanban-worker-crash-triage-orch`；
> 代收判定线与顺序门在 `orchestrator-proxy-closeout`(-orch)；监督取证在
> `orchestrator-dag-supervision-forensics`。本件只存上述件没有的三条规则；冲突以原件为准。

## 1. 崩溃/放弃回执 ≠ 实态（先核后动）

「崩溃」「已放弃（重试次数耗尽）」回执是滞后播报：送达时 dispatcher 多半已重绑新 worker 在岗推进。按通知文本直接重派或补完成，会打断活现场、重做已完成的段。收到任何终态措辞回执，先过三信号（default 原件）+ 工作区产物 mtime，再定动作：

1. **多板同刻崩溃簇 = 主机级事件**：≥2 张不同板、不同 profile 的卡在同一秒级窗口崩溃，是宿主或网关抖动波及全部在跑会话，不是任务定义或 worker 能力问题——不逐卡归因，等重绑续跑，工作区进度通常无损。
2. **回执自相矛盾 = 计数器噪音**：同一通知里「已放弃」与「将重试」并存时，以 DB status + 心跳 + 文件 mtime 三验定性；通知文本只当线索不当结论。
3. **done 后迟到 timed_out = 竞态噪音，终态不翻**：`timed_out` 事件可能在 `completed` 落库后才到（滞后的 max_runtime 计时器补打）。查 task_events 时间序：completed 在前即终态已定，done 卡不会被重派——「已完成卡又收超时通知」不是回滚信号，无需动作。

## 2. 决定性实验代跑（重试空转的止损）

重试循环空转、而剩余工作量是分钟级实验时，直接代跑并落盘结果，比留给下一轮重试 worker 省掉整段重复探索。判据两条同时成立：①决定性实验几分钟内可完成或验收数据已齐；②重试 worker 每轮都从环境诊断重新开始。代跑补齐的是实体产物本身，不是把半成品洗成完成——补齐后才进代收判定（`orchestrator-proxy-closeout-orch` §1）。代跑完成后给在跑/重绑 worker 挂**收口导航评论**：worker 开工首步 kanban_show 即见，只做协议合规验证与关单，不重跑实验。

代跑实验的 fixture 纪律：

- 上游样例损坏（截断、记录超长）时**自生成最小合法样本**：记录数少到不可能失步、字段完全可控；反复修补坏样例消耗轮次。
- 手拼二进制布局前**先读解析器源码的记录 schema**（字段序、缺省容忍）：源码字段序是权威，盲猜字节序每轮错在同一处。
- 解析器对合法数据报位置漂移类错误时，判定为上游缺陷、换自造样本路线，勿与缺陷缠斗。

## 3. 非 default 板的工具参数形状

`kanban_comment` 给非 default 板的卡必须显式带 `board`，漏传被板位解析拒绝，带参重发即可；CLI `complete` 子命令则相反，不接受 `--board` 旗标（板经 `HERMES_KANBAN_BOARD` 传入，见 `orchestrator-proxy-closeout-orch` §2）。

## Pitfalls

- 收口导航评论与 STOP 评论共用同一机制（worker 首步 kanban_show 读取），语义相反：导航=「产物已齐，验证后关单」，STOP=「勿开工，按指针退出」——评论正文首句必须写明是哪一种。
- 在跑卡产出速率不足以在卡预算内完成时（逐条 LLM 调用类任务按当前速率外推远超 max_runtime），立刻挂**提速导航**（要求批量化：一次调用判/处理一批）而非等超时重派——worker 下一轮读到即换方法，省整轮重试。速率观察用产物文件行数增长：间隔两次 wc -l 外推，勿凭感觉。
- 监控会话自身中断（流中断/限流挂起数小时）不损失 worker 进度：worker 由网关派生，恢复后先看工作区产物累积与卡事件流，再决定是否介入。
