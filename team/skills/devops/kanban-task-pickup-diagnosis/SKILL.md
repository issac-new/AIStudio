---
name: kanban-task-pickup-diagnosis
description: "kanban 卡建成功但从未被 dispatcher 拾取时用：根库陷阱 + triage 父卡连锁死锁 + 外部 assignee 不可 spawn 诊断与迁移重建。"
version: 1.2.0
metadata:
  hermes:
    unattended: ok
    tags: [kanban, dispatcher, troubleshooting, root-db-trap]
    related_skills: [kanban-triage-stall-recovery, kanban-orchestrator]
---

# Kanban 卡不被拾取：落点诊断与迁移重建

> 2026-09-01 实例：TUI 会话建 5 卡任务链（父 triage + 4 子卡），kanban_create 全部 ok、
> kanban_list 全部可见 → 20 分钟零进度。双重死锁：卡写进 dispatcher 不扫的根库 +
> 父卡 triage 永不 done 锁死子卡 parent-gate。

## 核心事实

| 卡所在位置 | dispatcher 是否拾取 |
|---|---|
| `~/.hermes/kanban/boards/<board>/kanban.db`（board 分库） | ✅ 正常 |
| `~/.hermes/kanban.db`（**根级库**，与 kanban/ 目录同级） | ❌ 永不——会话 kanban_* 工具 board=default 时写这里 |
| `~/.hermes/kanban/kanban.db` | 0 字节占位，无业务卡 |

状态维度：`ready` 正常拾取；`todo` 等全 parent done；`triage` **永不拾取**（无 specifier 时）。

**卡不被拾取 = 位置错误 或 状态错误，两者可叠加成死锁。**

## 诊断流程（建卡后 ~2 分钟无 running 即跑）

**所有 CLI 与读操作都显式传 `--board <slug>`**；省略 board 会落到当前/default 板，可能读到另一张同样可见但不相关的卡，造成假进度。

```bash
# 0. 先确认目标板与卡的完整状态；不要用默认板的 list 代替
hermes kanban --board <board> show <tid>
hermes kanban --board <board> runs <tid>

# 1. 先定位卡真实落点（三个位置 + 最近被写的库）
for d in ~/.hermes/kanban/boards/*/; do
  sqlite3 "$d/kanban.db" "SELECT id,status FROM tasks WHERE id='<tid>';" 2>/dev/null
done
sqlite3 ~/.hermes/kanban.db "SELECT id,status FROM tasks WHERE id='<tid>';"
find ~/.hermes -name 'kanban.db*' -newermt 'today' 2>/dev/null   # 谁刚被写

# 2. 分库命中但无 running → 查 worker_pid/started_at + 日志
ls -lt ~/.hermes/kanban/boards/<board>/logs/t_*.log | head -5

# 3. 根级库命中 → 根库陷阱，走迁移重建
# 4. 分库命中且 status=triage → promote；父卡 triage 则先修父卡（子卡 gate 才能释放）
# 5. 排除 respawn guard / 幽灵 assignee：
#    - respawn guard：SELECT substr(last_failure_error,1,200)，有旧 provider 文本=被扣留（见下方分类4）
#    - 幽灵 assignee：test -d ~/.hermes/profiles/<assignee>，目录缺=无人可派
# 6. 以上全否 → 查板级 watcher 是否缺席（见下方「watcher 缺席」分诊）
```

**反直觉点**：`kanban_list`/`kanban_show` 能读回卡 ≠ 卡会被执行——工具与写入方同库即可见，dispatcher 扫描范围才是执行前提。

## watcher 缺席分诊（前 5 项排除后仍零拾取的最大嫌疑）

dispatcher 以**板**为单位常驻，每块板要有一个 `kanban --board <slug> watch` 进程认领该板 ready 卡。卡本身健康（分库/ready/assignee 在位/无 gate/无旧错误文本）却仍零拾取时，缺口就是板级 watcher 缺席。特征信号：事件流里 `out_of_scope` 每 tick 一条刷屏、无 `claimed`/`spawned`。

```bash
# 判别：本机哪些板有 watcher + 目标板在不在
ps -eo args | grep -oE "kanban --board [a-z-]+ watch" | sort -u
ps -eo args | grep -E "kanban --board <board> watch" | grep -v grep || echo "watcher 缺席"

# 卡侧证据齐了就指向 watcher：分库命中 + ready + runs=0 + 无 gate + assignee 目录在位
sqlite3 ~/.hermes/kanban/boards/<board>/kanban.db "SELECT id,status,assignee FROM tasks WHERE id='<tid>';"
sqlite3 ~/.hermes/kanban/boards/<board>/kanban.db "SELECT count(*) FROM task_runs WHERE task_id='<tid>';"
sqlite3 ~/.hermes/kanban/boards/<board>/kanban.db "SELECT kind,count(*) FROM task_events WHERE task_id='<tid>' GROUP BY kind;"

# 根治：补起该板 watcher（后台常驻，下一 tick 自动认领积压卡，无需改卡/unblock）
hermes kanban --board <board> watch --interval 0.5 &
```

**判级**：补 watcher 是基础设施修复，是根治；逐张 `unblock` 无效——watcher 缺席时 unblock 后仍没人认领，等于白做。缺席常见原因：板新建后没拉 watcher、机器重启后 launchd/裸进程没自动带起——**缺席可能是全机的**（裸进程 watcher 不跨重启，重启后所有板同时没人认领），动手前先跑上面的 `ps | sort -u` 看全貌，别拿「其他板的卡在动」当 watcher 在岗的旁证。补起后积压卡下一 tick 被认领。**补起后卡仍不动 ≠ watcher 修复失败**——watcher 缺席与围栏拒 spawn 可同板叠加：拉起 watcher 只解第一层（无人认领），卡本身是围栏死胎（skipped_nonspawnable，见下方第四维）要靠改派才动，两层都修完管线才通。

## 恢复：迁移重建（根库卡原地 SQL promote 无用——dispatcher 根本不看该库）

1. 根库旧卡归档留痕（不删，保审计）：
   ```bash
   sqlite3 ~/.hermes/kanban.db "UPDATE tasks SET status='archived', \
     result='[superseded] 写入 board=default 根库，dispatcher 不扫根库；已迁往 <board> 重建: <新id列表>' \
     WHERE id IN (...);"
   ```
2. 在真实 board 重建任务链：无依赖卡**不设 parents/triage**（直接落 ready 被立即拾取）；依赖用 parents 表达
3. sleep ~70s 后验证：分库 status=running + `worker_pid`/run 记录非空 + 日志有实质工具调用；仅三者都满足，才可向用户报「已启动」。只有数据库状态变成 `running` 仍不足以证明 worker 已拾取。存活旁证=task_events 的 `heartbeat` 事件时间戳持续刷新（正常每分钟一跳），零心跳或停跳才升级查日志。
4. 向用户报告附事故复盘（误判根因 + 修正后预估），不等用户二次催问；若没有产物、测试或日志证据，不得把验收标准改写成已实现能力。

## 预防
- 建卡后立即 SQL 确认落点是 board 分库（一条 SELECT 的事）
- 分解壳父卡**不用 triage**；确需 triage 语义则建完立刻 SQL promote+验证（kanban_complete 对 triage 卡会报 unknown id）
- 带依赖的下游卡用 parents；建卡漏链的用 kanban_link 补

## Pitfalls
- `cat ~/.hermes/kanban/current` 报 Is a directory——current 是指向 board 目录的**符号链接**，用 `readlink` 读
- 首轮进度报告只看 kanban_list 状态不验 DB 落点 = 把死锁报成「正常等待」，20 分钟后用户二次催问才暴露
- 根库 UPDATE 后仍要重建——别以为 promote 根库卡就能被拾取
- **kanban_comment 也会撞根库陷阱**：卡写进根库后，`kanban_comment` 工具若走 board 参数（如 swarm 板库）会报 `unknown task t_xxx`——不是卡丢了，是查错库。诊断顺序同 tasks 表：先确认卡真实落点（根库 vs board 分库），再选对通道写入。CLI 通道（`hermes kanban --board <slug> comment`）或 kanban_comment(board=) 参数必须与卡的实际所在库一致。
- **不要把"规格化成功"当作"执行成功"**：`kanban specify` 只负责把 triage 卡转成可调度规格；随后必须重新读取目标板的卡状态、run 记录和日志，并分别报告"已规格化""已拾取""已有实质产出"三种证据等级。

## 坑：`no such function: kanban_write_sanctioned`（护栏代码-DB 时序窗，2026-09-04 实例）

- 机制：guard 触发器持久在 **DB 侧**，UDF 注册在**代码侧**；代码缺失的窗口期 = 全部写路径阵亡（含 dispatcher `claim_task`，现象为 ready 队列持续零 spawn + cron 任务同死）。
- 典型引爆：`hermes update` autostash 收走未提交的护栏代码 → 重启进程跑上游代码撞持久化触发器。**护栏类改动必须即改即 commit**，否则每次 update 复炸。
- 诊断三步：① 哪些库有触发器（`sqlite_master WHERE name LIKE 'kanban_guard%'`）② 磁盘代码是否已修（`grep register_write_sanction_udf hermes_cli/kanban_db.py` + `git log`）③ 哪些进程启动早于修复 commit（`ps` 对时间）——滞留旧代码的进程继续炸。
- 修复 = **重启滞留进程**（launchd: `launchctl kickstart -k`；裸进程: kill → 等 `.dispatcher.lock` 释放 → terminal(background=true) 重拉 gateway），**不是修数据**——claim 的 INSERT 无论数据如何都撞触发器。
- 会话内 kanban_* 工具全挂时：CLI 通道（`hermes kanban --board <slug> ...`）是合法恢复路径（terminal 子进程无 delegate 标记，护栏放行）；必须带 `--board`（会话 env 默认 default=根库，叠加根库陷阱）。CLI 命令挂起时加 timeout，先查 DB 是否已生效再重试。
- triage 卡出口是 `kanban specify`（promote 只认 todo/blocked；complete 对 triage 卡报 unknown id）。

## 坑：current 指针目录 symlink + default 板=活跃根库（2026-10-03 实证）

- 解析链（`kanban_db.py get_current_board`）：override → `HERMES_KANBAN_BOARD` → per-home `kanban.default_board` → `<root>/kanban/current`（**只认一行 slug 文本**）→ default。env 一旦已设，current 被跳过。
- 本机 `current` 曾是指向 boards/platform 的**目录 symlink**（旧机制残留）→ `read_text()` 抛 IsADirectoryError 被 `except OSError` 静默吞 → 落 default。判别：`python3 -c "from hermes_cli.kanban_db import *; print(get_current_board())"`；修复：`rm current && printf '<slug>\n' > current`（文本文件）。
- **default 板的 DB = 根级 `~/.hermes/kanban.db`（不是 0 字节的 `kanban/kanban.db` 占位），且是活跃板**（gap 自动化卡落此）。「卡在其他板 + 调用不带 board」→ 落到真实存在但无此卡的根库 → unknown id。诊断先跑 `sqlite3 ~/.hermes/kanban.db "SELECT ..."` 确认卡是否在根库。
- 追责写入者：`.bak.<epoch>` 孪生的毫秒时间戳 ↔ zcode `~/.zcode/cli/db/db.sqlite` 的 `tool_usage` 表 `started_at`（毫秒）对齐，可精确定位写入会话与其 todo/记忆文件（写者自述恢复配方）。
- worker spawn 秒死 `No module named 'hermes_cli'`：tools python 的 `hermes-live-root.pth` 丢失所致，修复=`printf 'hermes-src-root\n/Users/YOURNAME/.hermes/hermes-agent\n' > <tools-python>/lib/python3.*/site-packages/hermes-live-root.pth`，再跑 `python-drift-watchdog.sh` 应 rc=0。修复后重置失败计数（认证连接 UPDATE status='ready', consecutive_failures=0）即可重派。

## 外部 assignee 不可 spawn 分诊（skipped_nonspawnable，2026-11-12 实证）

前三类（位置/状态/watcher）全排除仍零拾取时查第四维：**assignee 是否在该板的 spawn 集内**。板 dispatcher 只 spawn 本板网关 profile 集——<private-domain> 板只认 <private-domain>-* + <private-domain>-orchestrator，外部 profile（worker-researcher 等）落 `skipped_nonspawnable` 桶（kanban_db_dispatch.py:1803 "Foreign assignees land in the skipped_nonspawnable bucket"），卡永远 ready 干等。

```bash
# 判别一：事件流直接给了答案
sqlite3 ~/.hermes/kanban/boards/<board>/kanban.db \
  "SELECT kind, substr(detail,1,120) FROM task_events WHERE task_id='<tid>' ORDER BY created_at DESC LIMIT 3"
# 出现 skipped_nonspawnable = 命中本类

# 判别二：该板近 30 天真实 spawn 过的 assignee 集（spawn 证据，非历史台账）
sqlite3 ~/.hermes/kanban/boards/<board>/kanban.db \
  "SELECT DISTINCT t.assignee FROM tasks t JOIN task_events e ON t.id=e.task_id \
   WHERE e.kind IN ('spawned','claimed') AND e.created_at > strftime('%s','now')-30*86400"

# 修复：改派到集合内 profile（改派即生效，下一 tick 拾取）
hermes kanban --board <board> assign <tid> <集合内profile>
```

**反直觉点**：`tasks` 表的历史 assignee 统计会说谎——<private-domain> 板 tasks 表有 worker-researcher 13 张 done 卡（网关迁移前旧时代跑的），据此判「可 spawn」就踩坑。spawnability 的**执法源是板目录 board.json 的 `profile_scope` 围栏**（名单实体直读：`cat ~/.hermes/kanban/boards/<board>/board.json` 看 `profile_scope` 数组——改派前先核对目标 profile 在名单内，防改派到同样不在围栏的 profile 再白等一轮）；spawned/claimed 事件流只是历史证据且会滞后——板先建、席位 profile 后建时，新 profile 不在围栏里，卡永远 ready 干等，而 30 天事件集里也没有它，判别二会把它误判成「外部过路 profile」。**同批多卡零拾取时逐卡看事件流定性**：`needs_decision` 刷屏 = 决策门（走 kanban-decision-gate-dispatch），`skipped_nonspawnable` = 围栏（本节）——两病可同批并存，修法不同。

**修复二选一**：
- 该 profile 本就该在这块板长期干活（板级角色后补）→ 把 profile 加进 board.json `profile_scope` 数组。围栏每 tick 重读、无缓存，改完下一个 tick 即生效，无需重启网关。**围栏是隐私/领域边界时禁为借调岗开洞**——`profile_scope` 是按板放行的门，不是按卡放行：加一个编码岗进围栏，未来含隐私上下文的领域卡也会对它开放；这种情况选改派。
- profile 是一次性借调 → 改派到围栏内具备该能力的 profile（判别二集合内取；领域板优先选写过同类代码的岗）。改派保留已有评论、卡回 ready，下一 tick 拾取；ready 卡 `assign`/`reassign` 均可，running 卡先 `reclaim` 或直接 `reassign`（自带 reclaim）：
  `hermes kanban --board <board> reassign <tid> <集合内profile>`

**预防**：跨板建卡用外部 profile 前，先跑判别二看集合；跨板协作的正解是子卡 body 引用父卡 ID + context_from 注入（不写 parents、不用外部 assignee），不是把 swarm profile 派进领域板。若目标 profile 确需参与，让该板网关 profile 自己领卡再委托。

## 更新后围栏语义漂移分支（昨日能 spawn、今日 skipped_nonspawnable）

update/换底后补丁重新贴合新发行版，围栏类补丁的锚点代码若被上游重构过，补丁可能开始读**另一个名单键**——board.json 一个字没改，昨天一直在 spawn 的 assignee 今天被 fail-closed 全量拒掉（特征：同一板 ready 队列整排 skipped_nonspawnable、网关日志聚合行里该桶计数持续上涨、非单卡个案）。判别与探测：

```bash
# 直读围栏名单实体（执法源）——两个键都要看
cat ~/.hermes/kanban/boards/<board>/board.json     # profiles（围栏合同键）+ profile_scope（板域键）

# 用 serving venv 的 python 直接探门（确定性，比翻事件流快）
~/.hermes/installs/<install>/environments/<env>/venv/bin/python -B -c "
import sys; sys.path.insert(0,'$HOME/.hermes/hermes-agent')
from hermes_cli import kanban_db_dispatch as d
from hermes_cli.profiles import normalize_profile_name
print(d._profile_exists_fn('<board>')('<assignee>'))"   # True=门过 / False=被围栏拒

# 兜底特征日志：fail-closed 配置门（kanban.dispatch_profiles）读不出 → 本家拒领全部卡
grep -a 'dispatch_profiles cannot be resolved\|claims no cards' ~/.hermes/logs/gateway.log
```

**探测铁律：探 hermes_cli 内部谓词必须用 environments/*/venv/bin/python（serving venv），不要用裸 tools python**——裸解释器缺 ruamel 等依赖，import hermes_cli 即 ModuleNotFoundError，会诱导你误判成“环境坏了”去修 pm（白费一轮）。

修法回到上一节「修复二选一」：该岗本属此板 → 往 board.json 加显式 `profiles` 授权（备份先行）；借调岗 → 改派。曾发生过的误判路径：先怀疑 pm 环境失步（`pm install` 全绿排除）、再怀疑补丁离线（其实看门狗已自愈）——**三层排查序：pm 环境 → 补丁/overlay 状态 → 板级围栏探门**，前两层的排除各一条命令、要快要廉价，把预算留给第三层的确定性探测。

## 板调度线程停摆分诊（宿主资源耗尽后的第五维）

前四维全排除（落点对/状态对/watcher 在/assignee 在围栏，卡上也零 `skipped_nonspawnable` 与 `needs_decision` 事件）仍数小时零拾取时，查第五维：**该板的调度线程本身停了**。宿主盘满等资源耗尽时段，板级 dispatch 线程会卡死停摆——卡全对、队列没人管。

```bash
# 判别：网关日志按板数 spawn 行的时间戳——最后一次 spawned/claimed 时刻 vs 卡 ready 时刻
grep "dispatcher \[<board>\]" ~/.hermes/logs/*.log | tail -5
# 卡 ready 之后该板再无任何 dispatcher 行 = 调度线程停摆（而非拒绝）
```

**反直觉点**：全局 `skipped_nonspawnable` 拒绝计数在涨 ≠ 本板卡被拒——拒绝诊断事件落在**被拒卡的** task_events 上。本卡零拒绝事件、而拒绝计数上涨，说明涨的是别的板的老卡；勿把别板拒因安到本板头上，也不要据此去改本板围栏。

**盘满的确定性信号链（比 spawned 行消失更早暴露，按序查）**：
1. `df -h /System/Volumes/Data` ≥98% 可用空间见底
2. 任意日志 grep `OperationalError: disk I/O error`（sqlite 先写失败）
3. 每条 hermes CLI 命令挂横幅 `running with the previous dependencies after N failed syncs`（pm sync 连败）
4. gateway.log 出现 `spawn refusals by reason={'skipped_nonspawnable': N}` / `dispatcher stuck: ready queue non-empty ... 0 workers spawned`

任一命中即按盘满定性。此刻 unblock/重派/抬 `--failure-limit` 全部无效——spawn 要建会话库，盘满建不了；只有清盘到恢复线以下才解。

**处置 = 等资源恢复自愈，勿动卡**：资源恢复（盘清到恢复线以下）后下一 tick 调度自愈、spawned 行重现，期间 unblock/重派全部无效且烧预算。恢复确认 = spawned 行时间戳重新前进 + ready 卡数十秒内翻 running。若资源已恢复仍长时间无 spawned 行，才升级到网关进程重启。

## 关联
- 完整时间线与 runbook：`_shared/failures/2026-09-04-kanban-udf-stale-process-incident.md`
- triage 语义与状态机细节、供应商熔断/rc=0 协议违规 → `kanban-triage-stall-recovery`（default profile；跨 profile patch 被拒时先 `hermes curator adopt` 或直接编辑源文件）
