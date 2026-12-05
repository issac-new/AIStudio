---
name: cron-job-management
description: "Review, consolidate, and repair Hermes cron jobs."
version: 1.0.0
metadata:
  hermes:
    unattended: confirm
    tags: [devops, cron, maintenance, drift, jobs]
    related_skills: [harness-entropy-management, hermes-gateway-operations]
---

# Cron Job 复盘与整合

> 复盘 cron job 库的核心纪律：**冗余 job 是 token 黑洞**，**unpinned agent job 会被模型漂移保护静默跳过**。
> **长 agent job 会被 gateway 重启杀掉且不会自动重跑**——这是日报类 job 静默丢产的头号结构性原因，不是偶发 bug（见下「长任务中断」节）。

## 复盘检查清单

1. `cronjob action=list` 拉全量 → 按「功能域」分组（而非按名字）
2. 找错误根因：`last_status=error` 的 job 必须看 `output/<job_id>/` 目录最新 .md 文件的 Error 段，**并区分错误类型**（见下）
3. 找一次性 vs 持续性错误：网络断连是一次性（直接 resume），脚本 bug/配置漂移是持续性（必须修）
4. **重点排查 `Gateway shutdown (post-interrupt) killed the job's tool subprocess`**——这是长任务被 gateway 重启杀掉的信号，根因与修法见下「长任务中断」节
5. 检查 deliver 渠道是否仍然有效（如 weixin 限流期要改 local）

## 长任务中断（Gateway shutdown / interrupted）——日报类 job 静默丢产根因

**这是 2026-09-04 定位的一个结构性坑，日报 job 连续 2 天 error 的根因。** 不要当偶发网络故障忽略。

### 机制（file:line 锚点，已核实）

- cron job 由 **gateway 进程**承载调度执行。gateway 重启/被 `--replace` 替换（SwarmStudio 拉起新会话、重启服务）时，正在跑的 cron 子进程被一起杀掉。
- 恢复机制 `cron/executions.py:271 recover_interrupted_executions()` **只把被打断的执行标成 `unknown`，docstring 明确 `without scheduling retries`——不自动重跑**（file:line 已读）。
- 结果：长任务在 gateway 重启时段被撞上 → 静默丢一天，**只能等下一次 24h 后的 cron 触发**，没有任何自动补跑。

### 触发信号
- job `last_error = Gateway shutdown (post-interrupt) killed the job's tool subprocess`
- gateway error log 里同刻 `Shutdown context: signal=SIGTERM ... --replace`，且 `cron.scheduler_provider: Marked N interrupted cron execution(s)`
- 本机白天高负载（loadavg 冲高）时 gateway 会反复重启（`shutdown_watchdog: event loop missed 3 consecutive liveness probes`），长任务窗口撞上概率大增

### 根治（不是祈祷 gateway 别重启，是让任务韧性）
对**运行 > 几分钟 / 有多步 / 有 LLM 分析**的 agent job，必须做到：
1. **任务切小 + 幂等分步**：抓数 / 分析 / 生成 / 推送 拆成独立步骤，每步产物落盘（如 `cache/<step>_<date>.json`）。任一步先检查「产物已存在且新鲜（当天）则跳过」。任何一步被杀，重跑从断点续，不重来。
2. **外层套幂等 wrapper**：串各步 + 每步超时上限（一步失败不拖垮整体）+ **同夜自动补跑**（检测「今日未成功产出」则循环重试，直到产出或达上限）。**不要依赖 cron 内置 retry——它没有**。
3. 单步别太重：本机负载敏感（实测 loadavg 冲 139 时 gateway 会崩），单步设超时（如 ≤120s/源），避免再触发高负载。

### 判别：短脚本 no_agent job 不受影响
几分钟内跑完、单步的 `no_agent` 脚本 job 基本不会撞上（窗口太小）。**需要 LLM 逐篇分析/多轮的长 agent job 才是高危**。

## 小时级一次性作业的载体选择（>30min 必读）

会话内起的长跑作业会死在载体硬帽上，按体量选载体：

- **tracked 后台 terminal（background=true）有 timeout 硬帽（上限 1800s）**，到点连 persist_on_release=true 也照杀——小时级作业别用它当载体，只适合 <25min 的批。
- **gateway 会话内 launchctl bootstrap 被守卫拦截**（防重启环），别试；小时级载体用 no_agent cron script job。把用户侧 launchd 常驻排程迁进来同模式：`no_agent` wrapper（成功输出一行摘要、失败 rc≠0 告警），并撤除原 plist 防双源每日重复触发。
- **cron 载体配方**：①脚本落 `profiles/<属主>/scripts/`（scheduler 只认该目录真文件；真源在别处就放一行 shim `exec bash <真源> "$@"`）②`hermes -p <profile> cron create "<M> <H> <D> <Mon> *" --name <名> --script <shim名> --no-agent --deliver local`，一次性 cron 表达式（当年当分）即一次性触发 ③脚本首行完成哨兵（日志尾行=ALL DONE 则 exit 0），被帽截杀后 `cron edit <id> --schedule <下一分钟>` 重触发即断点续跑 ④建后 `cron list` 读 Next run 确认触发时刻。
- **cron 脚本超时的持久层**：fire 路径读属主 profile 的 `.env`/`config.yaml`，默认 3600s；手改这两处会被配置重写静默洗掉，**durable 落点只有 `shared/profiles.yaml` 对应 profile 的 `env_extra`（HERMES_CRON_SCRIPT_TIMEOUT）**。排障指纹：`cron/output/<jobid>/*.md` 写 `Script timed out after 3600s` 且进程死在 fire+N000s 整点。

---

## 冗余识别模式

| 模式 | 例子 | 动作 |
|------|------|------|
| 定时点触发器 + 每分钟 watchdog | ccswitch 14:00禁用 + 每分钟watchdog | 删定时点，watchdog 幂等覆盖 |
| 高频 LLM 轮询 + 低频 drift 检查 | triage-noise-filter(2min) + antiloop-drift(weekly) | 删高频，保留低频 |
| 周低频任务可并入日任务 | 知识整理(周日) 并入 每日统计 | 合并 prompt，删周 job |

## 模型漂移保护 (#44585)

全局 provider/model 变更后，**unpinned** 的 agent cron job 会被跳过并报：
```
RuntimeError: Skipped to prevent unintended spend: global inference config drifted since this job was created
```

**修复（2026-11-17 实测更新）**：直接编辑 `~/.hermes/profiles/<profile>/cron/jobs.json`，给 job 加：
```json
{
  "model": "glm-5.3",
  "provider": "cc-switch-route"
}
```
`cronjob action=update` **不暴露 pin 参数**，必须改文件。改前备份（`.bak-MMDD`）。

⚠️ **旧修法已失效（2026-11-17 实锤）**：`provider: "custom:cc-switch" + base_url: "http://127.0.0.1:15721"` 会被新版 hermes 凭据安全检查拒绝：`blocked for safety: base_url ... is not allowed for provider 'custom:cc-switch'`（命名 provider 的凭据只准发往自身端点）。同款 pin 的 job 若 last_run 早于该版本更新则暂时不报错，下次触发必挂（判例：周频作业连错 2 次，同款 pin 的月频作业未爆雷只因月度尚未触发）。修法=provider 换 `cc-switch-route` + **删 base_url 字段**（置 null），模型跟全局 `glm-5.3`。

**no_agent 脚本 job 不受影响**（不经过 LLM）。

## Token 优化：no_agent 化判断标准

cron token 黑洞的头号来源：**脚本输出已结构化，LLM 只负责转述**。识别信号：
- 脚本 stdout 是固定格式统计数字/表格（如 `正向: N条, 反向: M条`）
- LLM prompt 只是「运行脚本，读输出，简要总结」——没有真正的分析/判断/生成
- 输出要么为空（无需同步）要么两行数字（用户自己能看懂）

**动作**：`jobs.json` 里把 `no_agent` 改 `true`、清空 `prompt`。空输出自动静默（no_agent 语义：stdout 空=不投递），有输出才投递。

**反例（不能 no_agent 化）**：需要 LLM 读全文做精选/摘要/判断的（如每日情报从 8 篇正文选 3-5 篇写替读摘要）。

**实测验证**（改完必须跑）：
```bash
cronjob action=run job_id=<id>
# 等 delegation 完成后看结果块：
#   API calls: 0  → no_agent 化成功
#   API calls: N  → 还在走 LLM，检查 no_agent 字段是否真的写进去了
```

2026-08-20 实测：孩子记忆双写 + ops-eval 周报 no_agent 化后 API calls=0，每天省 3 次 LLM 调用。

## deliver 渠道修复

- `deliver=weixin` 报 "platform 'weixin' not configured/enabled" → 改 `deliver=local`（本地静默）
- `deliver=origin` 在 TUI 会话无投递渠道 → 改 `deliver=local` 或 `deliver=weixin`
- 邮箱检查类 no_agent job → `deliver=local`（有未读才输出，本地留档）

## 整批停役与恢复（复活看门狗优先）

- 整批暂停夜间 job 前，先停会自动复活它们的看门狗：`cron暂停巡检自愈`(224b9f33d637)
  白名单含主雷达+[已移除]+8领域夜间 job，每 6h 把 paused 的 resume 回去——不停它，暂停几小时内静默复活。
- 用 pause（enabled=false + paused_reason）不用 remove；同批在 memory 记一条停役事件，
  防后续会话把管道静默当故障。
- 跨 profile 的 job 也要扫：nightly-radar 三件套在 ops-devops 的 jobs.json 里。
  那边 schedule 是 dict（{kind,expr}），字符串正则扫描会静默漏掉。

## 双入口双跑判例（2026-10-20 实锤）

停役入口 job 必须同步把它从复活看门狗 WHITELIST 移除——否则看门狗每 6h resume 回来，
与 launchd 入口每夜双跑（同日 2 行 full-done 即实证）。改启动方式时 grep 三消费者：
复活看门狗 WHITELIST、存活看门狗 alert 里写死的 `hermes cron run <id>` 处置命令、BANNED 名单。

## v4.0 收敛架构（2026-10-20 用户裁决，当前态）

- 夜间 Loop 唯一入口 = launchd `ai.hermes.unified-nightly-loop`（02:15）；cron 入口 3e1690d29660
  已删并入 BANNED。存活看门狗 922320a901e3 改 06:30（原 01:30 落在 02:15+3600s 窗口内会误报）。
- 保留独立 cron 仅四类：①高频看门狗（分钟/小时级）②weixin 告警通道类（no_agent stdout=
  告警直推，折 Loop 杀告警：egress-audit/stale-backup/DR演练/update-safe）③k12edu 推送类
  （妈妈工作台×3 改 08:00 档、孩子记忆留 9 点单次）④context-gate（真告警）+载体 job
  （skill-mining/ttvv 排程永不触发，Loop 频次门 `cron run` 驱动）+有效一次性 wakeup。
- 折入判定红线：deliver=local 留档型可折；deliver=weixin/告警语义型必留；agent 型折入用
  「载体 job 排程永不触发 + Loop 内 `HERMES_HOME=<profile> hermes cron run <id>`」，保留
  prompt/模型路由不双跑。
- 僵尸判定三信号：last_error=Script not found（本体消失）/监视对象全 done/引擎工作区在
  未挂载外置盘——直接 remove，不折入不修复。
- tools/python-3.14* 有两个同名掩码目录（真代际 2026xxxx + 字面 `****` 垃圾目录）：脚本里
  `ls -d python-3.14*|head -1` 会选中死目录——必须逐候选测 `bin/python3 -c 1` 存活再选。

## 单 job 并入统一夜间 Loop（整合流程）

把独立排程的能力并入统一 Loop 入口脚本（`~/.hermes/scripts/unified_nightly_loop.sh`）时按序：

1. **先读既有同类实现再裁决去留**：并入前读竞品脚本——它可能是实战进化更完备的正典。整合按「各留所长」分工而非整替：新引擎删掉与正典重复的能力段（防同机制双实现漂移），正典脚本作为独立 step 入链。
2. **run_step 入链**：loop 用 `run_step <名> <产物守卫> <命令>` 模式（幂等、步状态自动入 `unified_loop_YYYYMM.log` 快照）；基础设施步（清扫/回收）放负载步之前，当日 spawn 的 worker 直接受益。
3. **退役旧排程清三处**：launchd（`launchctl unload -w` + 删 plist）、cron job（`.bak` 备份后从 jobs.json **删除**条目）、看门狗黑名单（见下）。
4. **逐件冒烟**：`bash -n` 全部改动脚本 + 正典脚本空载实跑一次（应 rc=0 零动作）+ 确认入口 job 仍 enabled。

**BANNED 黑名单语义 = 「已删除」tripwire，不是「已禁用」标记**：黑名单 grep 的是 `hermes cron list --all` 输出里的裸 job id——只 disable 未删除的 job 仍在列表里，grep 永久命中 = 每轮巡检 🔴 误报。把 job 记入 BANNED 前必须先从 jobs.json 删除（定义备份 .bak）；只想暂停保留 job 就绝不进 BANNED。

## jobs.json 直接编辑模式

```python
import json, os, shutil, datetime
p = os.path.expanduser('~/.hermes/profiles/orchestrator/cron/jobs.json')
shutil.copy(p, p + '.bak-' + datetime.datetime.now().strftime('%m%d'))
d = json.load(open(p, encoding='utf-8'))
for job in d['jobs']:
    if job['id'] == '<job_id>':
        job['model'] = 'aim'
        job['provider'] = 'custom:cc-switch'
        job['base_url'] = 'http://127.0.0.1:15721'
d['updated_at'] = datetime.datetime.now().isoformat()
json.dump(d, open(p, 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
```

**直改 `schedule.expr` 后持久 `next_run_at` 不会立即刷新**（`hermes cron tick` 也不重写该字段）——无需手工 resync：scheduler 触发判定检测到 expr 与持久 next_run_at 失配时自动 re-anchor 重算而不误触发（`cron/jobs.py` 的 `_reanchor_stale_cron`）。验证直改看 expr 本身即可，不要手改 next_run_at 去追 expr。

## 触发时刻迁移的日期分裂坑

把管道触发时刻改到跨日界（如挪到深夜 02:02）时，只改 cron 表达式不够：主链经日期锚（`NIGHT_DATE`）定标后，任何**自算日期**的下游脚本会与产物日期分裂——`date +%F` 午夜后拿到新一天，`HOUR<9 → 昨天` 类启发式会去查前一晚产物，心跳/对账全线误报缺失。迁移触发时刻前 grep 全部消费方脚本的 `date +%F` / `datetime.now()` / 小时启发式，统一改读管道日期锚。

## inventory_watchdog.py 解析器 pitfall

`~/.hermes/profiles/orchestrator/scripts/inventory_watchdog.py` 的 `_load_boards()` 解析 `shared/profiles.yaml` 时：
- 期望 list 条目缩进是 **4 空格**（`    - xxx`）
- 实际 profiles.yaml 是 **6 空格**（`      - xxx`）
- 导致所有 profile 被误判 UNSCOPED

**修复**（2026-08-20 已应用）：
```python
# 错误
if key and line.startswith("    - "):
    boards[prof].add(line[4:].strip())

# 正确
if key and _re.match(r"^\s{6}- ", line):
    boards[prof].add(line.strip()[2:].strip())
```

改前备份：`cp inventory_watchdog.py inventory_watchdog.py.bak-MMDD`

## skill-fence.py 修复 drift

26 个 profile 的共享 skill 目录是真目录副本而非 symlink 时：

```bash
# dry-run 预览
/Users/YOURNAME/.hermes/hermes-agent/venv/bin/python /Users/YOURNAME/.hermes/shared/skill-fence.py

# 正式执行（归档非 board 真实目录到 skills-archive/）
/Users/YOURNAME/.hermes/hermes-agent/venv/bin/python /Users/YOURNAME/.hermes/shared/skill-fence.py apply
```

**注意**：`--dry-run` 是 positional argument 的 choices，直接传 `apply` 或留空（默认 dry-run），不要传 `--dry-run` flag。

## 2026-09-05 夜间日报全挂排障实录（Script not found + 三连坑）

**根因**：脚本搬进 <nightly-loop-repo>/scripts/ 但 cron job 仍指 profile scripts/ → 全部 "Script not found"。修复模式与三个引擎硬约束：

1. **symlink 会被拦**：`cron/scheduler.py:4583-4604` 对 script 路径 `.resolve()` 后强制必须落在 `HERMES_HOME/scripts/` 内（防 symlink escape）。搬移脚本用**真 shim**（一行 `exec bash <真实路径>/xxx.sh "$@"`），不放 symlink。
2. **cron 不传参**：`argv=[bash, path]` 无参数位 → `domain_nightly.sh <domain>` 这类带参入口必须每域一个独立 shim 文件硬编码参数。
3. **kanban CLI 语法随 9.4 update 漂移**：`--workspace <裸路径>` 已改为 `--workspace dir:<path>`（旧值直接被拒）→ `domain_closure.py` dispatch 全灭（报错被吞成空 stdout）。域闭环脚本引用 CLI 时须跟版本回归。

**weixin 投递失败判别**（logs 在 `~/.hermes/profiles/orchestrator/logs/agent.log`，非 ~/.hermes/logs/）：
- `cooldown active for 30.0s` = adapter 本地熔断（threshold=1，一次真实 429 即断 30s，`weixin.py:1247-1263`）
- 直连探针 `ilink/bot/sendmessage` 返回 `errcode:-14 session timeout` = **iLink 会话过期**，需用户在微信里给 bot 发任意一条消息刷新 context token，之后投递自然恢复。勿密集重试（每夜配额有限，轰炸会触发真实 429 加长熔断）。
- 邮件通道兜底对账法：`grep 'email sent' cache/radar/*.log` 提取字节数与 `reports/*.pdf` 文件大小逐一匹配，0 missing = 全送达。

**补跑顺序纪律**：先修 script 解析（shim），再 cronjob action=run 补跑（等 async 结果块），最后 gap dispatch 重放 + 邮件对账。补跑会整链重放（含建卡/邮件），勿先手动跑脚本再 run job（会双投递）。

## 坑：no-agent 告警链两连断（2026-11-14 实证，积压多日无人知）

- **断链一：deliver=local ≠ 投人**。看门狗家族脚本头注释写的「stdout 经 cron 投微信」是 weixin 会话轮换前的历史语义；轮换后（loop 注释「已停微信后仅留档」）所有 no-agent 告警只落 `cron/output/<jobid>/*.md` 无人可见。判别：`grep -l weixin <脚本>` 零命中 + output 目录告警堆积 = 中招。修复模式（kanban_stuck_watchdog 判例）：脚本内 `$H send -t weixin "<body>"` 直推 + 同签名 md5 6h 去重（防每天数十条刷屏）+ 失败静默（下轮 30min 自然重试，通道修复即自动恢复流动）。上游根修=weixin home_channel __ROTATED__ 占位。
- **断链二：cron 脚本内禁写 venv 绝对路径**。`H=.../hermes-agent/venv/bin` 随 hermes update 迁移到 `.hermes/bin` 后 No such file or directory——自动 dispatch 静默断效多日（告警又因断链一无人见，双重静默）。一律用稳定 wrapper `/Users/YOURNAME/.local/bin/hermes`（sh 转发壳，update 免疫）。
- **三副本纪律**：cron 脚本单一事实源放正本仓（镜像目录实为指向卷内镜像的符号链接），`~/.hermes/scripts/` 与 profile `scripts/` 只放 2 行转发壳；三副本曾漂移出两版（部分形态在其中一版意外丢失）。
- **积压卡配对根因**：ready 卡长期零拾取 + 事件流 `skipped_nonspawnable` = 跨板外部 assignee（判据与改派见 `kanban-task-pickup-diagnosis` §外部 assignee 不可 spawn 分诊）；积压卡改派板内 profile 后 1 个 tick 内即恢复 running。

## 复盘后机械验证

```bash
# 确认 watchdog 干净
python3 ~/.hermes/profiles/orchestrator/scripts/inventory_watchdog.py; echo "exit=$?"

# 确认所有 job scheduled
cronjob action=list | python3 -c "
import sys, json
d = json.load(sys.stdin)
for j in d['jobs']:
    print(j['job_id'], j['name'], j['state'], j['last_status'])
"
```
