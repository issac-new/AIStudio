---
name: orchestrator-kanban-tracing-orch
description: Use when 留痕卡被 dispatcher 拾取后补写/收卡被拒——orchestrator 侧交接纪律。
tags: [kanban, orchestration, audit-trail]
---

# Orchestrator Kanban Tracing — orchestrator 侧增量

> **权威源声明**：机制正典在 default profile 的 `orchestrator-kanban-tracing`
>（triage/initial_status 冲突、created_cards 归因、SQL 直写禁令、clef 派工门）。
> 本件只存 orchestrator 亲历实测的增量交接纪律，禁全文照抄正典。

## 一、body 是唯一保证通道：按「建卡后零补写」设计

orchestrator 亲自干完活再建卡留痕时，带活跃 dispatcher 的板会在
ready 后秒级拾取；拾取后本会话的 kanban_complete（stale run 拒绝）和
kanban_comment（unknown task 拒绝）都可能不可用。因此 body 在建卡那一刻就要写全：

- 已完成产出摘要（工件/结论/交付去向）
- 「worker 无需重复 X，只需 Y」的明确声明
- 剩余跟进项（谁、何时、做什么）
- 「核验后可直接 complete 引用本卡」的收尾指引

## 二、拾取后补写的实测边界

- 带 `board=<slug>` 的 kanban_comment 在卡被拾取后仍可被拒 `unknown task`，
  同时 sqlite immutable 读显示卡 alive 且 running——comment 按 best-effort
  处置：试一次，被拒不重试循环；交接已由 body 承载，卡归拾取的 run 收口。
- 勿绕道 CLI 救场（旧实测，2026-10 前版本）：`hermes kanban complete` 曾无 `--board` 参数，其他会话的 CLI 解析不到该 id。工具通道与 CLI 结论冲突时，以板库 sqlite immutable 读为准，然后放手让持卡 run 收口。
- **CLI 收口已可用（2026-11-13 实测修正）**：`hermes kanban --board <slug> complete <id> --force --summary ... --metadata ...` 成功收口被重置的卡（实测一张留痕卡：claim 后状态被外部进程重置回 ready，工具通道 complete 报 stale run，CLI --force 收口成功且落库 done）。适用情形：卡 assignee 仍是 orchestrator 且活已干完，放任 ready 会被 dispatcher 拾取 spawn 重复执行——此时 CLI force 收口优于等待。前提：收口前 sqlite 直读核实卡 id/状态仍在（防 unknown id）。
- **claim 可被覆盖**：建卡 initial_status=running 不生效会落 ready；claim 成功后状态也可能被板维护进程（gc/dispatcher 心跳）重置回 ready。orchestrator 持卡干活期间，收口前若发现状态漂移，直接走上面的 CLI force 通道，不重试 claim。
- 禁臆造 task id 写 comment——先用 kanban_show/kanban_list 或板库读核实 id。

## 三、跨板中继卡结构性不可行（2026-11-16 实测）

worker 侧 kanban 工具 `board` 参数跨板 not found 不是路由故障，是 descendant 围栏，别再建「请某 worker 代为跨板 comment/建卡」的中继卡——任何被派发 worker 都到不了别的板：

- 派发 worker 环境带 `HERMES_DELEGATED_CHILD_CONTEXT=<围栏根>`（实测 `~/.hermes`，覆盖**全部板库**）+ `HERMES_KANBAN_DB`（钉死本会话库，`board=` 参数被压制，kanban_db.py:701-704）。
- 三通道全封：①工具层按钉死库解析 → unknown task；②CLI 子上下文突变守卫（hermes_cli/kanban.py:155）；③sanctioned API 的 `write_txn` 不变量 fail-closed（kanban_db.py:147-153，docstring 明言 child 直接 import 模块亦拦）。裸 SQL 另有 `kanban_write_sanctioned` UDF 触发器 fail-closed。
- 跨板落痕唯一正规位置 = 主会话（TUI/CLI 非 child 上下文）：`hermes kanban --board <slug> comment <id> "..."`。跨板写需求判为主会话职责，不建卡。


## Related

- 正典：`orchestrator-kanban-tracing`（default 所有，写侧拒）。
- `orchestrator-profile-skill-writeback`：本件的创建依据与 -orch 副本纪律。
