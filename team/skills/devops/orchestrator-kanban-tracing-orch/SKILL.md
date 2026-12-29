---
name: orchestrator-kanban-tracing-orch
description: Use when 留痕卡被 dispatcher 拾取后补写/收卡被拒——orchestrator 侧交接纪律。
tags: [kanban, orchestration, audit-trail]
metadata:
  hermes:
    unattended: confirm
---

# Orchestrator Kanban Tracing — orchestrator 侧增量

> **权威源声明**：机制正典在 default profile 的 `orchestrator-kanban-tracing`
>（triage/initial_status 冲突、created_cards 归因、SQL 直写禁令、clef 派工门）。
> 本件只存 orchestrator 亲历实测的增量交接纪律，禁全文照抄正典。

## 一、body 是唯一保证通道：按「建卡后零补写」设计

orchestrator 亲自干完活再建卡留痕时，<private-domain> 等带活跃 dispatcher 的板会在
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
- **CLI 收口已可用（2026-11-13 实测修正）**：`hermes kanban --board <slug> complete <id> --force --summary ... --metadata ...` 成功收口被重置的卡（hack 板 <card-id>：claim 后状态被外部进程重置回 ready，工具通道 complete 报 stale run，CLI --force 收口成功且落库 done）。适用情形：卡 assignee 仍是 orchestrator 且活已干完，放任 ready 会被 dispatcher 拾取 spawn 重复执行——此时 CLI force 收口优于等待。前提：收口前 sqlite 直读核实卡 id/状态仍在（防 unknown id）。`--board` 只能放在子命令之前：写成 `complete <id> --board <slug>` 报 unrecognized arguments，去掉 `--board` 则解析到当前会话板报 unknown id——撞到这两种错误位形直接换正确位形，不重试。
- **live worker claim ≠ stale run，处置相反**：complete 报 "running under a live worker claim" = 活 worker 正持卡，不是归属过期。卡是留痕卡且 body 已含「核验后 complete 引用本卡」指引时，正确动作是**等 worker 自收口**（worker 读 body 声明后核验落 done），再 sqlite immutable 读确认终态；工具重试与 CLI 抢收都被拒，白耗轮次。CLI force 只保留给「claim 被外部重置回 ready」的夺回场景（上一条）。活跃 dispatcher 板上 kanban_create→同轮 kanban_complete 可能输竞速（秒级拾取），输竞速的报错形态就是 live claim 拒绝——同轮收卡仍是首选，竞速输了改等自收口。
- **umbrella 汇点根卡自收口，勿手动 complete**：auto-decomposer 把 umbrella 卡用作整轮图汇点（全部父卡 done 后自动 promote），promote 后 dispatcher 会 spawn 一个 worker 以收尾子卡报告为底自写 metadata 三键收口——orchestrator 此时再 kanban_complete 必被拒（卡已终态）。正确动作：kanban_show 读回该 run 的 metadata 核验三键（artifacts_produced/findings/decisions）齐备即视为闭环，不重试 complete、不走 CLI force。
- **claim 可被覆盖**：建卡 initial_status=running 不生效会落 ready；claim 成功后状态也可能被板维护进程（gc/dispatcher 心跳）重置回 ready。orchestrator 持卡干活期间，收口前若发现状态漂移，直接走上面的 CLI force 通道，不重试 claim。
- 禁臆造 task id 写 comment——先用 kanban_show/kanban_list 或板库读核实 id。
- **同轮建卡+收卡必显式传 task_id 并回读核对**：一轮里先 kanban_create 再 kanban_complete 时，收卡调用必须显式传目标卡 id（不传 task_id 依赖默认时会落到刚建的卡上），收卡前 kanban_show 核对卡标题与预期一致——实测后果：复盘总结被写成刚建迁移卡的 result，卡变 done 而实际工作零执行，worker 空转。误收修复路径：done 卡不可复活，只能 comment 留痕事故说明 + 重建新卡重派；预防手段是建卡与收卡拆成两轮，或收卡前机械回读。

## 三、跨板中继卡结构性不可行（2026-11-16 实测）

worker 侧 kanban 工具 `board` 参数跨板 not found 不是路由故障，是 descendant 围栏，别再建「请某 worker 代为跨板 comment/建卡」的中继卡——任何被派发 worker 都到不了别的板：

- 派发 worker 环境带 `HERMES_DELEGATED_CHILD_CONTEXT=<围栏根>`（实测 `~/.hermes`，覆盖**全部板库**）+ `HERMES_KANBAN_DB`（钉死本会话库，`board=` 参数被压制，kanban_db.py:701-704）。
- 三通道全封：①工具层按钉死库解析 → unknown task；②CLI 子上下文突变守卫（hermes_cli/kanban.py:155）；③sanctioned API 的 `write_txn` 不变量 fail-closed（kanban_db.py:147-153，docstring 明言 child 直接 import 模块亦拦）。裸 SQL 另有 `kanban_write_sanctioned` UDF 触发器 fail-closed。
- 跨板落痕唯一正规位置 = 主会话（TUI/CLI 非 child 上下文）：`hermes kanban --board <slug> comment <id> "..."`。跨板写需求判为主会话职责，不建卡。


## Related

- 正典：`orchestrator-kanban-tracing`（default 所有，写侧拒）。
- `orchestrator-profile-skill-writeback`：本件的创建依据与 -orch 副本纪律。
