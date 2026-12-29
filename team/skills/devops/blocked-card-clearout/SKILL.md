---
name: blocked-card-clearout
version: 1.2.0
description: "Use when 用户令完成/清零全部 kanban 阻塞卡：两库盘全量→逐张定性三分→工具层与板库差异处置。"
metadata:
  hermes:
    unattended: confirm
    tags: [kanban, orchestrator, blocked, disposition]
---

# 阻塞卡清零（orchestrator 全板处置）

> 姊妹 skill：`kanban-blocked-card-disposition`（定性三分法母本）+ `kanban-db-guarded-writes`（板库卡 sanctioned API）。本 skill 是「用户令清零」场景的执行序列 + 本机两库结构的实测差异。

## 执行序列

1. **两库盘全量**：中央根库 `sqlite3 -json ~/.hermes/kanban.db "SELECT id,title,assignee FROM tasks WHERE status='blocked'"` + 逐板 `boards/<slug>/kanban.db` 同查询（含 gave_up；`_archive*` 子目录库里无 tasks 表，循环会报 `no such table: tasks` 噪音，glob 排除即可）。只扫一个库必然漏卡——用户面板的 blocked 数以两库合计为准。
2. **逐张定性**（按 disposition 母本三分法）：读 last_failure_error + task_runs.error 原文、列 workspace 目录内容、验收项逐项实测（脚本 selftest/干跑/cron 注册状态各自验证，不引用卡面自述）。
3. **处置落终态**：补完成——KB API 路径直接 `kb.complete_task(conn, tid, summary=..., metadata=三键)`，签名原生收 blocked/ready（有证据即可，无需 force），不要先 unblock（unblock 先翻 ready，给 dispatcher 一个 tick 的拾取竞态）；仅会话工具路径才需 unblock+complete 同轮。裁决后派工（comment 先行再 unblock）/ 归档（archive_task，comment 留裁定+产物索引+解锁钥匙）。
4. **终验双库归零**：两库 blocked/gave_up 计数都为 0 才收工，输出处置总表。终验读必须用活连接——`?immutable=1` 快照看不到刚落库的 WAL 写，会把已处置卡读成旧状态虚报未清零（kanban-board-db-inspection 规则 1）。

## 本机两库工具差异（实测）

| 操作 | 中央根库卡 | 旧布局板库卡 |
|---|---|---|
| comment / complete / unblock | `kanban_*` 会话工具 | 报 "unknown task"——必须 write_file 脚本 + `connect(board="<slug>")` + kb API |
| 补完成撞活 claim | kanban_complete 会拒 | `kb.complete_task` 报 LiveClaimError 同理 |
| 归档 | — | `kb.archive_task(conn, tid)`（无 actor 参数，会终止 running worker） |

## sanctioned 写入器五要素（2026-10-16 实测，缺一即败）

1. **解释器**：hermes-agent 仓的 `.venv/bin/python`（2026-11-10 实测 kanban_db+ruamel 双 import 通过）。注意 `~/.hermes/tools/python-3.14.*` 已换代：3.14.9+20261021 **缺 ruamel**，旧文写的 3.14.7+20260901 目录已不存在——勿按旧版本号找解释器，用前先 `env -u PYTHONPATH` 干跑 import 验证（会话 PYTHONPATH 会造成 pip 假满足）。hermes update 半途中断会清空 site-packages（只剩 pip），症状=worker 秒死报 `No module named 'hermes_cli'`；修复=补装 ruamel/pyyaml/requests/httpx 四件套。
2. **路径注入**：`sys.path.insert(0, '/Users/YOURNAME/.hermes/hermes-agent')` + `from hermes_cli import kanban_db as kb`。
3. **Row factory**：连接必须 `conn.row_factory = sqlite3.Row`（缺了 complete_task 内部 `Task.from_row` 对 tuple 调 `.keys()` 直接 AttributeError）。
4. **守卫 UDF**：`from hermes_cli.kanban_db_connect import connect as kb_connect, register_write_sanction_udf` 后调 `register_write_sanction_udf(conn)`——该函数只从 kanban_db_connect 导出，`kb.register_write_sanction_udf(...)` 报 `module 'hermes_cli.kanban_db' has no attribute`（kanban_db 内部经 _kdc 引用、不导出）。connect() 工厂本会自动注册，显式再调一次是冗余保险非必需。缺了触发器在 prepare 阶段拒写：`no such function: kanban_write_sanctioned`——这是 fail-closed 设计而非 bug，勿绕。
4. **守卫 UDF**：`kb.register_write_sanction_udf(conn)`（缺了触发器在 prepare 阶段拒写：`no such function: kanban_write_sanctioned`——这是 fail-closed 设计而非 bug，勿绕）。
5. **triage 态出口**：`kb.specify_triage_task(conn, tid, author=...)` 一步 triage→ready（不经过 todo），随后 complete_task；`promote_task` 只吃 todo/blocked，对 triage 无效。

**complete_task 撞 `ModuleNotFoundError: hermes_cli.kanban_gates`（2026-11-10 实测复发）**：hermes 更新会再次冲掉 `hermes_cli/kanban_gates.py`（kanban_db.py:3033 裸导入无保护）。网关旧进程靠 sys.modules 内存缓存照常完成卡，任何新进程（本脚本、未来 worker）都在 complete_task 处崩——集群级隐患不止脚本问题。修复：`cd ~/.hermes/hermes-agent && git show ee35eb192f2:hermes_cli/kanban_gates.py > hermes_cli/kanban_gates.py`（stash 里 275 行最新版；d16cbb9df6b=213 行上一版；49df70dd51b/28a6dabdde7 是被否决的 42 行 shim）。恢复后干跑 `gate_transition(conn, tid, "done", evidence=...)` 应返回 `([], None)`（无 gates.json 即无门）。

**连接必须走 kanban_db_connect.connect 工厂（2026-11-26 实测，五要素之外第 6 要素）**：裸 `sqlite3.connect(path)` + row_factory 不够——`add_comment`/`write_txn` 需要在 conn 对象上挂 `_kanban_txn_envelope` 内部属性，裸 sqlite3.Connection 无 `__dict__` 直接 AttributeError；且首个崩掉的写会留下未提交事务，后续写连环报 `write_txn: already inside a transaction`。正确姿势：`from hermes_cli.kanban_db_connect import connect as kb_connect; conn = kb_connect(board=<slug或None>)`（None=中央根库），再补 row_factory + register_write_sanction_udf。失败批次无需清理：异常写事务随连接关闭回滚，重跑脚本即可。

**处置脚本必须落盘成文件再执行**：terminal 内联 heredoc 文本里引用了 >1MB 路径（如 kanban.db 本体）会被生命周期守卫拒绝（`referenced script ... larger than the scan cap`）。一律 write_file 到文件后 `env -u PYTHONPATH <venv-python> file.py` 执行。

## 清理联动陷阱（2026-11-26 实测）

- **磁盘清理可能删掉 kanban 工作区正本**：`lab-mirror/hermes-docker-sandbox`（8.8G）被清理判为「过期快照」删除，但 20+ 张卡的 workspace_path（.worktrees/t_*）与 gap_workspaces 产物索引指向它——清理者 diff 了正副本，没查 kanban 引用。后果：spawn 失败（`worktree path is not inside a git repo`）+ 归档留痕路径悬空。
- **清理前必查 kanban 全库引用**：对每个待删目录跑 `for db in ~/.hermes/kanban.db ~/.hermes/kanban/boards/*/kanban.db; do sqlite3 "$db" "SELECT DISTINCT workspace_path FROM tasks WHERE workspace_path LIKE '<前缀>%'" ; done`，命中即改清理清单或先迁移。
- **恢复配方**：正本仓 `git worktree add -b wt/<tid> <正本>/.worktrees/<tid> main` 重建 → `UPDATE tasks SET workspace_path=?`（kb 连接+守卫）→ 交接评论写明载体丢失与重做范围 → gate entry repin（workspace_path 在指纹向量里，必失效）。
- **判别线索**：路径「两小时前能访问、现在 No such file or directory」→ 先查 `/Volumes/<卷>/cleanup-manifests-<今日>` 与 `df` 水位变化，再怀疑卷掉线。

**unblock 重派的副作用要预期**：unblock 后 dispatcher 约 60s tick 内即派新 worker；处于半完成态的卡（侦察已做完差收尾）务必在 unblock 前把交接 comment 先落库（add_comment 先行、unblock 后行），否则新 worker 拿不到上下文会重做。

**补完成撞 LiveClaimError 的正解=交接而非 force**：unblock 后 dispatcher 一个 tick 内派出新 worker；在卡上留交接 comment（代已完成什么+worker 只需核验的命令+直接 complete+禁改禁重做），让 worker 自己收口——多一层独立核验且零重试成本。

## 归档卡留痕三要素

每张归档卡 comment 必含：①裁定依据（验收项实测结果，不引用自述）；②产物索引（workspace 路径+关键文件，供后续考古）；③解锁钥匙（用户补什么、什么形态可续跑，如授权字段清单/真机接入方式）。零产物卡写明「回滚：无」。

## 专项判定

- **staged-action proposal 等裁决**：独立复核 proposal 关键证据（数字/路径实跑验证，不沿用 proposal 自述）→ comment 落裁决+执行约束（canonical path、selftest 门槛、回滚要求）→ unblock 派工。裁决即授权，勿续挂。
- **capability-gap「路径不存在」**：先实测文件系统找正确路径（CLI 常在 scripts/ 子目录而非契约写的根目录）——路径笔误=修正后完成，非归档依据；归档要的是「真不可解」。
- **review 打回 + worker 连续熔断**：reviewer 已给精确最小修法（file:line+修法）且改动机械 → orchestrator 代修（修复+全量回归+修复复现用例+可追溯 commit+comment 留验证记录），再走交接或直接完成。
- **授权门卡**：缺书面授权就不做主动动作，归档时零动作声明+钥匙留痕；安全门不因清零压力豁免。
- **外部依赖卡（真机/账号）**：等待期是常态非失败；归档=终态而非惩罚，兄弟卡承接的部分在留痕中指路。
- **卡面前提被后续裁决否决**：卡因「某线将来要常驻/某门将来要过」而立，用户随后裁决该线不做——前提消失即非真阻塞，按批准归档留痕（comment 引裁决原文+原事件证据保留说明+将来重启路径指路 runbook/version-lock），保 blocked=0 账不被幽灵前提污染。归档动作走 sanctioned 路径（kanban 会话工具无 archive，用 `kb_connect(board=...)`+守卫 UDF+`kb.archive_task(conn, tid)`，comment 先行）。
- **裁决到手的重派执行卡**：原卡事实基线按测量时刻冻结，重派前必须重探当前实际态并改写卡面过期数字（状态探针各一：卷/桶对象数、表 COUNT、容器健康），并查兄弟板同域近 30d done 卡——相关线可能已把卡面状态变成过去时（对象已重建、偏差已修），照原文派=worker 追幽灵或重复闭环；探针顺带校准裁决语义是否已自洽。落板前探目标板派工健康（30d done 计数），派后 ~90s 验拾取（status=running+心跳新鲜），零拾取先查 dispatcher 链再换落点。
- **裁决/凭据类卡问询超时**：批量问询（clarify 一次多问）超时未应答时，不留 blocked 挂着（清零指令下=未完成）——按保守默认归档落终态：删卷类危险动作不做、未批文件不写、缺凭据不硬造；comment 三要素照落并注明「裁决窗超时后保守默认，翻案即一句话重开」。共用同一解锁钥匙的依赖族卡合并同窗归档，避免同族双挂。
