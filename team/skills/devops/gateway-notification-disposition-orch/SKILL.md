---
name: gateway-notification-disposition-orch
description: "Use when 崩溃回执的卡id全库零实体（幽灵卡）。判零动作。"
version: 0.1.1
author: orchestrator
license: MIT
metadata:
  hermes:
    unattended: confirm
    tags: [orchestrator, kanban, gateway, receipts, ghost-card]
    upstream: devops/gateway-notification-disposition (default profile)
---

# 通知判性处置 — orchestrator 侧暂存判例（待并回 default 侧主技能）

## When to Use

收到 dispatcher 崩溃/重试通知，回执里的卡 id 疑似无实体时；或 default 侧 gateway-notification-disposition 技能拒跨 profile 写、判例需暂存时。

## 判例：幽灵卡崩溃循环（2026-12-02 实测，<card-id>/<card-id>）

**症状**: dispatcher 崩溃通知循环（crashed → 重试 → crashed），通知里卡 id 在全板 DB 零实体。

**判定步骤**:
1. 全板扫 tasks 表 by-id（注意 default 根库无 tasks 表、板库无 attempts 列——列名先 PRAGMA 探）
2. task_events 表也扫（notifier 监控的是 events 表）
3. 仍零命中 → `grep -l '<id>' 所有 kanban.db`：命中则看在哪张表/哪个字段（本次命中在真实卡 body 注记里——「前两次 create 漏 board 参数成幽灵卡 <id>/<id>，均零落库作废」）

**处置**: 零动作。依据三点：
- 卡无 DB 行 → dispatcher 重试对无行卡空转，worker 起来拿不到卡秒退，无实际消耗
- 任务实质产物按正常链验收（本例 C 卡 <card-id> 已 done，且后续 v1.0.1 复验 17/17）
- 勿按通知措辞重建卡（通知也自声明「不要重复创建」）

**陷阱**: 终端 while 循环里 `[ -e "$p" ]` 对含 `~` 的变量不展开（词首才展开），假 MISSING；用 `${p/#\~/$HOME}` 展开。验收正则匹配 `~/.hermes` 路径时用显式分支，别把 `~?` 量词挂错位。

**集群背景判读（2026-12-02 18:10-18:38 实测）**: 单卡崩溃通知到来时先扫一眼同窗口其他板——若全板 spawn 与 crashed 齐相等，是宿主级故障而非单卡问题。指纹: crash 文本含 `HTTP 429: CC Switch local proxy ... Provider: CGLM` = 上游账户级限流窗口（worker 起来即被拒）；含 `Kanban owner refused: execution unknown, retained by owner` = gateway 重启后 owner 状态错乱；含 `无法保存此对话（磁盘/DB占用）` = 并发 session DB 锁冲突。处置：通道恢复后新 worker 自愈、gave_up 卡受 effective_limit 自止，勿逐卡干预；探活 `curl 127.0.0.1:15721/v1/models` 确认窗口是否已过。

**合并落点**: 并回 default 侧 devops/gateway-notification-disposition 处置矩阵，加一行「崩溃通知卡 id 全库零实体 → 幽灵卡空转 → 零动作+回判据」。
