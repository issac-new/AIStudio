---
name: kanban-hostile-env-supervision
description: Use when 宿主高载/网关回收致 worker 连环崩：判环境、停车、哨兵守窗、错峰放行.
version: 1.0.0
tags: [kanban, supervision, orchestrator, load, crash]
metadata:
  hermes:
    unattended: confirm
    tags: [kanban, supervision, orchestrator, load]
---

# 环境敌对期的 kanban 在途卡监督（orchestrator 本域）

触发：多卡连环崩溃、crash 文本为流截断 / 收据 unknown / 会话保存失败（无 403、无 ImportError）、宿主负载高（`sysctl -n vm.loadavg` 1 分钟值 >150）或网关被外部监管链周期性回收。崩溃分类与网关运维的权威源在 default 侧 `orchestrator-worker-failure-triage` / `hermes-gateway-operations`（读无边界）；本件只管**监督闭环**：判环境 → 停车 → 守窗口 → 错峰放行 → 产物保全。

## 1. 判环境敌对，勿 debug 任务

负载持续 >150 + 多卡同窗连环死 = 宿主环境问题，勿 debug 任务定义、worker 能力、provider——查了白烧一轮。前提认知：产物幂等落盘，每轮 run 死前写到哪、下轮从哪续，连环崩不等于进度归零。

## 2. 通知 ≠ 现状，动作前读实况

「已放弃/崩溃」通知多为过渡态或滞后入账——dispatcher 常在数秒内自动重排队（consecutive_failures 循环重置、卡不停留 blocked）。任何基于通知的答复或解封/封停动作前，直读：
`sqlite3 ~/.hermes/kanban/boards/<board>/kanban.db "SELECT status,worker_pid,consecutive_failures FROM tasks WHERE id='<tid>'"` 与 task_runs 最新 started_at。有活 pid = 滞后通知勿动；blocked = 真停车；ready = 待 tick 拾取。跨轮向用户汇报同样以机制记录为准，不引用通知文案。

## 3. 停车与放行

- 负载持续高位时逐张 block 停车（blocked 态稳定、不会被自动重派），优于空转 churn；解封会重置 consecutive_failures。
- 对 running 卡做 block 与 dispatcher tick 有竞态（block 提交前一瞬仍可能被 spawn）——封停只对 ready/blocked 态做。
- 窗口开后错峰解封：先放 1 张跨过历史死点（~90s）存活再放其余；多卡同秒 spawn 撞共享 state.db 写锁与握手竞态，是新一轮集体崩的常见诱因。

## 4. 条件触发哨兵（精确唤醒，代替盯梢轮询）

`terminal(background=true, notify=true)` 起一次性循环：每 60-120s 测一个条件，命中即 echo 标记退出，退出通知精确唤醒 orchestrator。两类实用条件：
- **负载哨兵**：1 分钟值 < 阈值 = 健康窗口开（解封被压的卡）。
- **卡泊哨兵**：sqlite 查目标卡 status='blocked' = 真停车（防 dispatcher 快速自动重排队掩盖停车信号）。反向坑同等常见：**ready 不是终态**——running→ready 的回落是 spawn 崩溃退避，dispatcher 一个 tick（~60s）内即重拾，把 ready 写进哨兵退出条件会让哨兵在任务最脆弱的时刻撒手（实证两连：配额墙期两张执行卡弹回 ready 被当「到达终态」退出，实际 worker 数秒后重跑）。哨兵退出集只能是 done/gave_up/archived；观察到 running→ready 瞬跳记一行继续盯，停滞阈值对它照常生效。

哨兵必带硬超时（60-120min）防永不触发；命中后按当时实况处置，不沿用挂哨兵时的预估。
**哨兵脚本三坑（2026-11-05 实证）**：① sqlite URI 必须整体加引号（`sqlite3 "file:...db?immutable=1" "SELECT ..."`）——zsh 把裸 URI 里的 `?` 当通配符展开报 no matches，查询静默返回空串，哨兵从出生就是瞎的（卡泊条件永假，停车漏报 90 分钟才发现）；② 后台 shell 是 zsh -lic，登录配置（conda init 报错等）会在输出里掺杂噪声，退出标记行必须 grep 自己的专属前缀（如 LOAD_WINDOW/B_PARKED）；③ 哨兵进程会死（非超时退出），重要监控位要配合 ps 存活性双保险，不能只信「没通知=没事」。

## 5. 产物保全与验收

- 被记 crashed 的 run 产物仍在 workspace——重派前先盘点（幂等续跑），勿当失败清零。
- 长笔记/长报告类任务：派单 body 明确要求分段落盘（notes-partN.md，终轮合并为正式文件）——抓取有 manifest 状态机防重做，分析阶段靠分段才有同等断点续跑能力。
- 完成回执独立核验：机制唯一编号数用 `grep -oE 'X-[0-9]+' | sort -u | wc -l` 重数；引文抽 3-5 条（固定 seed）对存档语料做子串匹配（两侧先去空白再比，防换行差异假失配）。
