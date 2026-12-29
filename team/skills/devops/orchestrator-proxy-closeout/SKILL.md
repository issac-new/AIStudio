---
name: orchestrator-proxy-closeout
description: "Use when worker 活干完但死在收尾时代为补完成：证据保全、参数形状、worktree 摘除次序。"
version: 1.4.0
platforms: [macos]
metadata:
  hermes:
    unattended: confirm
    tags: [orchestrator, kanban, closeout, evidence, worktree]
    related_skills: [kanban-blocked-card-disposition, cross-session-durable-deliverable, worktree-lifecycle-hygiene, kanban-batch-closeout, orchestrator-profile-skill-writeback]
---

# 代为收口（worker 死在收尾时）

> **权威源在 default profile**：`~/.hermes/skills/devops/kanban-blocked-card-disposition`（三分处置）、
> `cross-session-durable-deliverable`（证据保全）、`worktree-lifecycle-hygiene`（worktree 生命周期）、
> `kanban-batch-closeout`（批量收尾）。本件只补 default 侧缺的四条，已验证可复现；**冲突时以 default 原件为准**。

## 适用判据

worker 在**最后一刻**死亡的一种高频形态：`task_runs.error` 写 `Iteration budget exhausted (N/N)`
或 `rate-limited … exit 75`，而盘上产物与判定文件齐全——**活干完了，只差完成接口**。
这不是任务失败，重派会白烧一轮预算。判据两条同时成立才走代收口：

1. 事件流里终止前有新鲜的 productive 心跳（非 dispatcher 机械盖章）。
2. 目标产物文件实测在位、内容含结论段（不只信卡面自述）。

机制成因也要读出来并写进收尾报告：多 run 里反复撞配额墙会压缩有效执行窗口，
使「收尾调用」成为最先被挤掉的一步——这是预算分配问题，不是 worker 能力问题。

## 顺序门（不可反）

**先证据、再补完成、最后摘 worktree。** worktree 是唯一一份在盘的产物，反序即永久丢失。

```bash
tid=<task-id>; ws=<worktree-path>/<evidence-dir>
# 1) 铺三处：卡片附件 + 共享 workspace 持久层 + 冷盘存档（写 MANIFEST.md 含来源/原因/结论）
# 2) 逐文件字节校验（cmp 逐个比，禁止只对文件数——数字对得上不等于内容对）
for f in $(cd "$ARC" && find . -type f); do cmp -s "$WS/$f" "$ARC/$f" || echo "差异: $f"; done
# 3) 报告挂卡片附件（走 CLI 传路径）
hermes kanban --board <b> attach $tid <report.md> --author orchestrator
# 4) kanban_complete（metadata 点明「代补完成」+ 机制成因）
# 5) 确认终态后才 git worktree remove --force
```

## 工具形状坑

- **`kanban_complete` 只认 7 个参数**：`artifacts` `board` `created_cards` `metadata` `result`
  `summary` `task_id`。把 `verification`/`findings`/`decisions` 提到顶层会报
  `unknown parameter(s): verification` 且**整次调用不落库**（metadata 一并丢），表现为白跑一次。
  富信息必须嵌进 `metadata.verification` / `metadata.findings` / `metadata.decisions`。
- **长文件挂附件走 CLI 传路径，禁手抄 base64**：`kanban_attach` 的 `content_base64` 靠逐字复制，
  长文必被静默截断产出损坏附件——且截断在调用层看不出异常，须比对字节数才发现。
- **补完成后别立刻摘 worktree**：先回读卡态确认 done（complete 可能被拒而卡面已变更），
  再处理工作区。

## pack 收不动时先分清活内容与垃圾

`git gc --prune=now` 后松散对象归零但 `size-pack` 不降，是两类占用混在一起：

- **分支扇出型**（unreachable from main，被 `archive/t_*` / `backup/*` / `wt/*` 引用）——可回收，
  走 bundle 存档 → 删分支 → reflog expire → gc。
- **主线历史内的活 blob**（逆向数据集、被 `git add -A` 扫进仓库的 venv、证据目录里的二进制
  产物）——`unreachable=0`，prune 永远收不动，因为是真实提交内容。

一行判据：`git count-objects -vH` 看两个读数——gc 后 `count: 0` 而 `size-pack` 不降 = 剩下的全是
活内容，停止尝试。定位归属：

```bash
git rev-list --objects <ref> | \
  git cat-file --batch-check='%(objecttype) %(objectname) %(objectsize) %(rest)' | \
  awk '$1=="blob" && $3>=104857600 {printf "%.0f MB  %s\n", $3/1048576, $4}'
```

打印每个大 blob 的体积与路径；再判该路径在盘上是否还在——**盘上已无的路径就是纯历史残留**，
要清只能改写历史（filter-repo），属需用户裁决的动作，**绝不自动跑**。gc 必须等所有 worktree
（含外置卷上的）都不在跑时再做：运行中卡的 `wt/*` 分支会 pin 住对象，先删分支再 gc 会看到回收为零。

## Pitfalls

- **报「代为补完成」不报「重派成功」**：元数据里写清代补身份，下游 worker 才不会误认为原始执行。
- **准入检查报 ignored 文件**：摘除前用 `git ls-files --others`（不带 `--exclude-standard`）
  兜底，否则 gitignore 命中的交付物不进保全范围。
- **收尾报告把处置失误一笔带过**：删了什么、怎么恢复的、落在哪、校验值多少，单列一段。
- **blocked 态卡代收口**：complete 工具对 blocked 卡直接拒；CLI `hermes kanban complete --result` 可生效但生效判定要看 task_events（最新 kind 出现 completed）——CLI 报 Completed 后立即查卡状态仍显 blocked 是写路径缓存延迟，勿连环重试；对 blocked 卡的第二次 complete/unblock 报 "not blocked" 恰是首次已生效的旁证。MCP 工具与 CLI 对终态判定的时点不一致，以 task_events 为准。
- **自建留痕卡（ready 态）complete 也拒**：orchestrator 会话内自建、未经 dispatcher 拾取的卡停在 ready 态——MCP `kanban_complete` 报 "unknown id, stale run, or already terminal"，其中 "already terminal" 是误导（卡非终态，只是不在本会话 run 上下文）。先查库确认卡存在且非终态（`SELECT status FROM tasks WHERE id=...`），再走 CLI：`hermes kanban --board <b> complete <id> --result "..." --metadata '{json}'`，CLI 立即生效；生效判据仍以 task_events 最新 kind=completed 为准。源头防线是建卡即带 `initial_status='running'`（见 orchestrator-profile-skill-writeback 留痕姿势节），别让卡落到 ready。
- **「等用户条件」的卡先机械验证条件是否已满足再维持等待**：卡的挂起前提（如「用户须完成某登录/首跑」）可能早已被用户日常操作满足——用卡 body 里的机械判据实测（cookie 存在性/encrypted_len/文件 mtime），满足即 unblock 放行复验，勿因卡面写着「等待用户」就跳过验证。
- **goal_mode 卡「活干完、complete 反复死」先怀疑判官驳回而非通道故障（2026-11-12 实证）**：worker 连续两轮在 worker_result 后 worker_lost（"Kanban owner refused"），表象是收尾握手故障；真因常是 **goal 判官驳回了 complete**（要求按验收契约给结构化证据），worker 被驳后继续迭代、随后会话被 owner 拒认 → 判 crashed。orchestrator 的 `complete --force --metadata` 同样会被判官驳回（报 "goal completion rejected by judge... Provide evidence matching the task's acceptance criteria"）。**优选手法不是硬刚 receipt 格式，而是「证据文件 + 指路 comment」**：①把逐项独立验收实测（每条 AC 的命令/数值/判定）写进 task workspace 内的证据文件（如 acceptance-evidence.md）；②comment 告知在跑的重试 worker「活已落盘且已验收，你只剩读证据文件+按收尾契约 complete，receipt 指向该文件」——实测下一 attempt 首次尝试即正常过闸（13:16:01 completed），零硬刚。判官驳回文本本身就是它的证据清单，照单逐项举证即可。
- **干跑旗标先验证存在再信**：对切换/门禁类脚本跑「dry-run」前先读它的 argv 解析或 `--help` 确认旗标真的存在——不存在的旗标会被静默忽略，命令按真执行跑完；任何这类脚本调用都按「真切换」对待，跑前先把钉死的门禁值核一遍。
- **门禁钉死值 mismatch 先定性再改值**：live≠pinned 可能是切换本体的合法后态（live 已指向新载体、pinned 是切换前快照），不一定是漂移或篡改。权威钉死值以沙箱认证记录盖章的 sha 为准，不在闸源码注释里考古；拿不准时三件套实测定案（live/candidate 双 sha + 新旧路径计数），定案后再改钉死值重跑。
- **收口撞 parent 依赖门先查链再拓扑序补**：`kanban_complete` 报 "unsatisfied parent dependencies" 时禁止逐张盲试——先一条 SQL 把待收卡的全部父卡状态列出（`SELECT id,status FROM tasks WHERE id IN (...)`），再按叶→根顺序逐张补完成。波次类分解常是链式扇入（波3←波1←波2←预检），乱序提交每张都被拒；补完成一张后它的下游才解锁，顺序错了照样连环拒。
- **done 卡被回退成 todo 后遭重复分解：凭机械门证据收重复卡，真验收卡留到最后**。实际工作已被机械门验证完成、卡面却被调度器回退并被 auto-decomposer 重复拆出波次子卡时，把重复子卡按拓扑序逐张 complete（metadata.decisions 写明「重复分解产物，凭证据代为收口」+ 机械门证据指针）；真实验收卡（全量对账/终验类）保持 open 直到它的证据真实存在，最后一张完成、依赖链自底向上闭合后下游才解锁——不为解锁下游提前收掉还没证据的验收卡。
