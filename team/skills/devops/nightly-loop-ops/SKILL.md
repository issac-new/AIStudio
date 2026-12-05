---
name: nightly-loop-ops
description: "Use when editing the unified nightly loop or its cron jobs."
version: 1.1.0
metadata:
  hermes:
    unattended: confirm
    tags: [devops, cron, nightly, loop, scheduler]
---

# Unified Nightly Loop Operations

> **当前入口状态（v4.0 起）**：cron 入口 `3e1690d29660` 已**删除**且 id 进 BANNED
> （防复活看门狗自动 resume 回来造成双跑）；`launchd ai.hermes.unified-nightly-loop`
> 02:15 是唯一入口。存活看门狗 `922320a901e3` @ 06:30。hotspot-gate 已停用
> （`LOOP_GATE_ENABLED=0`，详见 v3.5 节停用标注）。**不要按本文件任何旧「恢复排程」
> 段落重建 cron 入口**——入口裁决史以 `cron_paused_watchdog.sh` 头部注释为铁证。

Orchestrator-profile skill for the unified nightly loop: entry job, step
chain, integrated batch gates, and the retirement blacklist. General cron
consolidation discipline lives in the cron-job-management skill; this skill
carries the loop-specific contract. General cron semantics (model-drift
pinning, no_agent conversion, weixin delivery triage) stay there too.

## Always-on rules

- **Consolidate before folding.** Merge same-cadence jobs into ONE
  composite script per cadence with an internal frequency gate keyed on the
  pipeline date anchor (weekly = Monday, monthly = 1st) that self-declares
  SKIP; one step per job turns the loop into dozens of fragile steps.
- **Four categories never fold — disclose them, don't degrade them**:
  minute-cadence watchmen (a daily loop cannot host a 5-min heartbeat;
  folding neuters the guard), jobs under another profile's HERMES_HOME
  (the scheduler only reads its own jobs.json), long-running/daemon
  processes, and anything the user ruled on separately. Keep them standalone
  and list them in the handoff report — 'all integrated' must never mean
  'guards silently dropped'.
- **Retire = disable + blacklist, never delete.** Backup jobs.json (.bak),
  disable the job, add its id to the BANNED list; prompt, model pin, and
  schedule stay restorable. BANNED detection must anchor the list row's
  `[active]` state — bare-id grep hits disabled rows forever and false-
  alarms every patrol; `[active]` anchoring keeps disabled rows silent
  while still catching a disabled job flipped back to enabled (the classic
  batch-sync accident).
- **A missing cron job is a RULING until proven a failure.** Before
  rebuilding any vanished entry job, read `cron_paused_watchdog.sh`'s
  WHITELIST/BANNED comments (both copies: `~/.hermes/scripts/` and the
  profile `scripts/` — they drift; the profile copy is canonical) — job
  ids land in BANNED precisely to prevent auto-resurrection double-runs,
  and rebuilding the job silently overturns that ruling. Same check before
  trusting any old "restore schedule" recipe inside this skill: the
  watchdog header comments are the single source of truth for entry
  topology rulings.
- **Agent-type jobs use keep-number mode**: schedule a VALID never-firing
  expr, keep enabled=true, keep the model/provider pin, and let the loop's
  frequency gate drive them via `cron run`. Two traps: disabled jobs are
  refused by `cron run` (so enabled=true is load-bearing), and day-of-month
  beyond the month's real length (`31 2 *`, `30 2 *`) is an INVALID cron
  expr — croniter rejects it, the job cannot fire or be run. Validate any
  'never-equivalent' expr with a croniter next-fire probe, never by eye;
  `29 2 *` is the canonical never-date.
- **`cron run` is synchronous.** It returns only at terminal state — agent
  jobs can run tens of minutes, so call it with a long timeout from loop
  steps and scripts. Killing it (interactive timeout) leaves an `unknown`
  execution row ('owner exited before a durable terminal state', side
  effects unknown, no auto-retry).
- **Hours-long rerun/backfill jobs ride a cron one-shot, never a tracked
  background terminal session.** Tracked background sessions carry a hard
  timeout cap (1800s) that kills the job mid-step even with
  persist_on_release — a multi-night backfill died 30 minutes in and burned
  the whole overnight window. Carrier pattern: `hermes cron create
  "<min> <hour> <dom> <month> *" --script <name> --no-agent --deliver local`
  (a never-recurring expr is a one-shot; the scheduler resolves script names
  only inside the profile's own scripts/ dir, so ship a shim there pointing
  at the real script); the script carries a done-sentinel fast-exit plus
  per-step artifact guards, so a refire after the scheduler's 7200s script
  cap just resumes where it stopped. `launchctl bootstrap` from inside a
  gateway session is blocked by the supervision guard — cron is the
  sanctioned detach.
- **Parallel backfill shape when the user pushes for speed.** Dead-night
  reruns default to serial + 30s stagger; on a speed ruling switch to
  two-phase per night (radar∥k12, then all 9 report steps in parallel,
  digest after `wait`) — and only after a shared-state audit: the weixin
  backlog queue writes under its own `.lock` AND digest aggregates PDFs
  from disk, so the residual shared writer is gap_register.yaml — validate
  it with `yaml.safe_load` at the end and WARN loudly on failure. The
  nightly loop itself keeps its stagger (LLM peak envelope); a rerun may
  drop it because ~9 concurrent pipelines stay inside the ~40-call safe
  domain. Kill the running serial instance BEFORE rewriting or repointing
  its script (bash reads by byte offset off the same inode).
- **Live schedule changes go through `cron edit`, not jobs.json.** The
  running scheduler holds in-memory schedule state that direct file edits
  do not refresh — the entry time can silently stay on the old value until
  an arbitrary reload. The file route is for pin/prompt surgery where
  next-natural-reload pickup is acceptable.
- **Date-anchor discipline.** Folded consumers read the exported pipeline
  date anchor and never self-compute dates (`date +%F` after midnight
  flips the day; hour heuristics read the wrong night). Migrating the entry
  time across a day boundary requires sweeping consumers for self-computed
  dates and hour heuristics BEFORE the move, plus checking the old boundary
  for orphan independent crons the new guard window would silently block.
- **Render digest email bodies before delivery.** Keep the digest source as
  Markdown, convert it to HTML immediately before sending, and pass the HTML
  file through the mail CLI's body-file option while keeping the PDF as the
  attachment; plain Markdown passed as a body file is delivered literally by
  clients that do not render Markdown. Exercise the conversion with a smoke
  assertion for heading and blockquote tags, and remove the temporary HTML
  file in `finally`.

- **Weekly absence without catchup = silent weekly-report starvation.** The
  weekly frequency gate (Monday-only, one-vote) silently starves the whole
  week's report when the entry job misses Monday — pmset logged two 00:12
  low-power sleeps (2026-09-28, 2026-10-02) that skipped entire nights, and
  `evals/weekly-*.md` went 12 days stale with zero alerts (caught 2026-10-03
  by manual audit, card <card-id>). `run_weekly` now carries an artifact-age
  catchup: on non-Monday runs it checks the step's artifact (or the most
  recent Monday `full done` log line); stale/missing beyond 8 days forces one
  catchup run logged as `WK-CATCHUP`, fresh artifacts still `WKSKIP`. Any new
  weekly step must declare its artifact path via `--guard` or accept the
  full-done-line criterion.

## Verification

- `bash -n` every touched script, then smoke-run the loop with today's
  artifacts already present — every step SKIPs, which exercises the full
  chain wiring end-to-end for free (no LLM spend). An all-green SKIP run is
  the wiring proof; a fresh-artifact run is the content proof.
- Watchdog tripwires need both polarities tested: disable a blacklisted-but-
  present job and confirm the patrol stays green, then flip it enabled and
  confirm it alarms. A tripwire validated on one polarity only is not
  validated.
- After any schedule migration, `cron list` the entry and read `Next run`
  from the CLI output — that value reflects live scheduler memory, unlike
  the file.

## v3.9 fin-sentinel 金融舆情态势步（2026-10-19，全链 7 卡交付）

- **新增步**：`run_step fin-sentinel "$REP/fin_sentinel_$D.pdf" bash ~/.hermes/scripts/fin_sentinel_cron.sh`（8 域后）；另有 `graph-shape` 步（看板 DAG 宽度巡检，kanban_graph_shape_check.py，根治「构图过度串行」——规则见 kanban-orchestrator skill「拆卡第一刀切在依赖边界」）。
- **管道**：40 源 watchlist（research/fin-sentinel-recon-20261019/watchlist.yaml，T1×8/T2×32/零T3，五类机构×五事件轴中英），fin_sentinel.py（fetch 含 cninfo POST 型/hkexnews 双重 JSON 解码型/sec-edgar-fts/sina JSON 等特殊 fetcher）→ build_fs_report.py（五轴分布+重点关注+机构分桶，LLM 研判段走 radar_llm 链）→ pandoc+Chrome PDF → 微信 stdout 摘要。
- **哑源判据**：fetch_one 的 SILENT_SOURCE——ok=True 且 items=0 必须显式告警，防「名义达标实际空采」（D2 蓝军 2026-10-19 实证：JSON API 被错映射到 RSS 解析器静默产 0 条）。
- **LLM 限额坑**：zcode/direct 撞 1310 周月限时，管道降级规则研判版（非静默——报告头明示）；限额重置后自动恢复 LLM「今日态势」段。radar_llm 的 hermes 计费兜底有总量闸，不会无限烧。
- **root cause 存档**：10-19 雷达链 rc=126/127 断裂＝10-17 13:10 用户批准的内置盘清理把 workspace 8.4G 整体归档至 nvme（含 .git 与 .venv），先存档再删协议生效、恢复无损——但恢复前 loop 断链两夜。教训：批准整目录清理前 grep 引用面（loop 硬编码 $R/scripts 路径的全量清单）。

## v3.18 批步修复教训（2026-11-08~09）

- **教训**：锚卡类常驻卡终态=done+禁归档（done≠archived 保留评论功能，且不被 blocked 巡检打捞）；「定义态≠运行态」——改 job 定义 JSON 必须同步改真实执行链 runner 硬编码；CLI 跨板操作必须显式 --board。

## v3.12 loop-graph render 连败三层修复（2026-10-23，commit b414d0ed3）

- **模板 col 硬上限 5**：archify workflow schema `nodes[].col` maximum=5（generated-validators.mjs 实锤）。10-19 融合收尾给 IR 模板加 fin-sentinel 节点用了 col=6 → 10-20 起 deliver 每晚 schema 拒收，HTML 冻结在 10-19（用户观察=「每天内容重复」）。修法=加第三泳道 `fs-lane`（lanes 无数量上限）安置 fin-sentinel col=4。**改 IR 模板必须先数 col≤5**；溢出时加泳道，不加列。
- **第二道坎 desktop-readability**：col 修好后 deliver 仍挂 composition/desktop-readability——三泳道拉宽 viewBox(1041)，scale 降到 0.893，最长 sublabel `step-fs fin_sentinel_cron` 投影 5.45px < 6px 下限。修法=缩短文案+width 118。**改版图几何后最长文案是 readability 检查第一嫌疑人**。
- **judge_render 假绿盲区**：旧判据=「最新 loop_graph_status_*.json mtime≤30h」。render 失败路径异常上抛不落快照 → 三夜连败零痕迹；失败快照一旦写入又假绿（<card-id> 自证悖论镜像）。根治=判据改盯 **OUT_HTML mtime**（deliver+visual-check 双过才刷新，唯一诚实信号）+ **deliver 失败也落快照**（visual=`fail:<类型>`）。
- **xhs 浏览器预采挂死链**：10-23 02:49 Chrome goto 超时后 wedged，`page.screenshot()` 无限挂起 7h，loop 卡死 fin-sentinel 步（render/digest/heartbeat 全灭）。双层修复：脚本内两处 screenshot 加 `timeout=10000`；wrapper 层 600s perl alarm 墙钟帽（reclaim 同款 rc=142）。**playwright timeout 只保护显式带参调用，screenshot/content 默认无界**。
- **杀在跑 wrapper 前查 inode**：bash 边读边执行，patch 若原地改写同 inode，在跑进程从字节偏移恢复会错位读。stat 确认 patch 产生新 inode 才安全 kill。
- **陈尸 index.lock**：workspace 仓 0 字节 index.lock（lsof 无持有）挡 commit 3 天，确认后直接 rm。

## v3.13 入口裁决考古 + direct max_tokens 坑（2026-10-29，用户报「graph 任务有问题，内容不全」）

- **版本化拓扑变更（2026-10-30 用户裁决方案 C）**：tupang 仓治理把 `<nightly-loop-repo>/`
  整目录 gitignore 后，夜间管线源码**独立成仓** `<nightly-loop-repo>/.git`（基线 v1.0.0
  @507e97e=loop v3.15 修复版；产物类 reports/cache/logs/gap_workspaces/.venv 不入仓）。
  tupang 侧已 rm --cached 清零 85 个残留追踪项并推平（db36cdd35）。**此后改管线脚本
  的 commit 去 <nightly-loop-repo> 仓，不再 force-add 进 tupang**（v3.4 的 git add -f 先例
  作废）。两仓分叉历史与全部 diff 存档
  `/Volumes/YOURVOLUME/lab/archive/20261029-hotspot-system-retire/tupang-*.patch`。

- **cron 入口 3e1690d29660 是 10-20 有意删除的（v4.0 裁决），不是丢了**：铁证在
  `profiles/orchestrator/scripts/cron_paused_watchdog.sh` 头部注释——「10-10 停役后被本看门狗
  每6h复活, 与 launchd 02:15 双入口每夜双跑(10-18日志2次full-done实证)。cron入口已删,
  launchd=唯一入口」。该 id 同时进了 BANNED 尾部。**重建入口 job 前必须先读这个文件的
  WHITELIST/BANNED 注释**；排查者曾按「故障丢失」重建过入口 job，对照注释后即删。
- **launchd 唯一入口的结构性代价 = 夜间睡眠整夜空窗无补跑**：10-25~10-28 四夜机器
  away/睡眠，02:15 StartCalendarInterval 未触发也未唤醒补跑，loop/看门狗快照/digest
  全断 4 夜（存活看门狗 06:30 连告警 4 天，loop_watchdog_*.json 铁证）。机器在家且
  醒着的夜晚无此问题。用户已裁决（见下两条）：去 hotspot-gate（开盖热点夜照跑）+
  不设 pmset（合盖无解）——不再悬「恢复双入口」选项。
- **direct 通道 max_tokens=4096 被 glm-5.3 thinking 耗尽 → 「empty text (thinking-only)」**：
  长研判 prompt（40 源摘要/域报告）thinking 段吃光 4096，text block 为空，报错字符串
  即 `_ask_anthropic_direct` 的返回。10-29 夜 8 域 PDF 全 rc1 + pulse 失败共因（zcode 同夜
  push timeout 属瞬态）。修复=`max_tokens: 131072`（radar_llm.py，用户纠正后实测顶格：API
  硬上限 131072，1M 报错 1210；初修 16384 仍偏保守）。4096 时 stop=max_tokens 被掐、
  131072 时 end_turn 正常；修后 direct 单测 `ok via=direct attempt=1`。
  **同症状复发先怀疑 thinking 预算，其次才是通道挂；给 max_tokens 一律按端点实测上限，
  不拍保守小值**。
- **render 的 Chrome Target.getTargets 15s 超时当日 3 犯（v3.8、04:21、12:21）→ 已加重试**：
  根因=Chrome headless 间歇卡死（GPU 进程 exit_code=15 被杀/启动慢，当日冒烟实测 2/3 成功率；
  另清了默认 profile 的 10-22 残留 SingletonLock——注意 Chrome 用户数据目录符号链接在
  nvme 外置盘，盘睡眠窗口会加剧残留）。修复=render_loop_graph.py 对
  `viewer/visual-check-runtime` 类故障（含无 JSON 输出）重试 1 次，质量门失败不刷重试。
  当日 12:39 实战 pass。
- **backfill 补跑日志**：`logs/backfill_YYYYMMDD.log`，k12+8 域串行、每步 3-8min。
  digest 先发后补场景（当日 marker 已写但域产物后到）需删 marker 重跑 nightly_digest
  才会补发完整版（当日实测 `--force` 正门可用）。
- **Chrome 打印独立 profile 全链补齐（2026-10-29 下午）**：build_domain/fs/k12_report.py
  已带 mkdtemp profile+150s 超时+重试（backfill 会话修）；同日补齐 build_report.py
  （主雷达）与 daily_intel_report.py 的 generate_pdf。全 scripts/ 树再无共用默认
  profile 的 print-to-pdf 调用。
- **domain_closure.py 裸取 register 字段 12 处全改 .get（2026-10-29）**：gap_register
  旧条目缺 description/id 时 `KeyError` 崩 sync/dispatch/docsync 段（当日 platform
  rc1 实锤）。修后 `sync platform` 实测 +3 gaps 登记跑通。同类新代码一律
  `g.get('description') or ''` 防御式（212 行起已有先例）。
- **睡眠死窗结论（2026-10-29 裁决省略 pmset）**：系统 `sleep 0`（ZCode/caffeinate×3/
  UURemote 持防睡眠断言），开盖或插电夜 02:15 必跑；合盖夜 pmset wakeor 唤不醒
  （clamshell 硬限制，除非接电源+外接屏），故定时唤醒无实际收益，不设。合盖带走夜
  =接受断更（与「去掉 hotspot-gate」裁决合并理解：开盖热点夜照跑，合盖夜物理无解）。

- **续报（同日 10:36）：cron fire 实际 3600s 击杀补跑**——v3.11 三落点中两处已丢
  （orchestrator/.env 的 env 变量随 11-04 16:15 某次配置重写被洗 + config.yaml 无 cron 段），
  fire 路径读属主配置→落回 DEFAULT 3600。已修三处：.env + config.yaml + **shared/profiles.yaml
  env_extra（唯一 durable 落点，防 generate-configs 再洗）**。教训：**v3.11 的「三处已配实证」
  是一次性快照，配置重写会静默回退；超时类行为配置的持久层只能是 profiles.yaml env_extra**。
  排障指纹：cron/output/<jobid>/*.md 里 "Script timed out after 3600s" + 精确 fire+N000s 死亡。
- **并行补跑实测（方案C）**：9 路并发下单步从 2.6min 拉长到 5-8min（LLM 争用），
  每夜 31min→~15min，收益约半而非线性 9 倍；域步产物守卫+两相结构（radar∥k12 → 9域∥）可用。

## v3.18 跨天去重（2026-11-09，用户要求「夜间调研总览每天不重复」）

- **根因**：RSS 条目在源停留 3-7 天，top_items 排序稳定 → 同一批文章每天进
  报告/digest（实测 domain_ops 连续 7 天 3/3 同三条 AWS 文章、domain_pay 的
  Fed 公告挂 7 天）。v3.17 只修了 loop graph 的固定文案，未动报告层重复。
- **机制**：`scripts/dedup_store.py` 共享指纹库（URL 归一化 + 标题归一化双指纹，
  库=`cache/radar/dedup_seen.json`，7 天窗）。判重=指纹 `first < 报告日` 且在
  窗内——**当天重跑/backfill 幂等**（first==date 不算已见），写库时惰性清理
  窗口外指纹，全链 fail-open（库损坏=放行全部，重复优于断更）。
- **四个接入点**（都在「选拔 top 条目」处，数据层 fetch 不动）：
  ① `domain_nightly.py run_fetch`：**全量池过滤后取 top15**（截断后过滤=池干，
  新条目没机会顶上）；只 mark 入选条目（未入选的明天仍可竞争）。
  ② `radar_report.py render_report`：候选池每域 2→6 条再过滤，mark picked。
  ③ `radar_llm_brief.py build_feed`：研判段自动避开摘要表 picked（radar_report
  先跑先 mark）→ 两段互补不重复；全池已见时跳 LLM 写固定「无新增」段。
  ④ `nightly_digest.py` 舆情段：热榜补抓 link 供指纹，全已见则整段跳过。
- **空态契约**：某域过滤后 kept=0 时 `build_domain_report.py` 不调 LLM，md 写
  「今日无新增领域信号」（保留 ## 一/## 二 锚点段供 digest `_domain_core` 抓取，
  显示「无新增」而非「缺失」），PDF 照常生成（digest 按存在性拼包）。
- **验证口径**：改后必跑 ①`dedup_store.py` selftest（幂等/判重/窗口/异常四态）
  ②单域真跑次日日期，检查 summary `dedup` 字段 + top 与近 7 日 llm_advice
  signals 标题交集=0 ③`radar_llm_brief --selftest`。`DEDUP_PATH` env 可切测试库。
- **坑**：execute_code 持久 kernel 会保留测试时设的 `DEDUP_PATH`——测试完必须
  pop 回生产路径，否则 mark 全写进 /tmp 假库（静默 fail，库内 0 指纹是信号）。

## v3.17 loop graph 内容化（2026-11-08，用户裁决「图不应该是固定文案」）

- **背景**：用户观察「每日大量重复内容」。实证两晚 HTML 全文 diff 仅 10 行——
  build_candidate 只打 tag（颜色），sublabel 全用 IR 模板固定文案，evidence 只查
  PDF 存在性。图是健康盘不是内容盘，与「媒体调研每日新鲜」的本意不符。
- **改造**（只改 render_loop_graph.py，模板不动，零 schema 风险）：①`gather_fresh(night)`
  聚合当夜逐源 json（radar/k12_/fs_ 前缀分桶 + summary_domain_ 8 域），按 relevance_score
  排出 top 标题；②内容节点（radar/k12/domains/fin-sentinel）sublabel 动态替换为
  「N源M条·头条」；③workflow schema 原生 `cards` 字段注入 2 张当夜头条卡；
  ④subtitle 加「当夜采N条」；⑤evidence 附统计+Top。桶缺席自动降级回模板文案，
  gather 异常兜底不阻塞渲染。
- **viewport-overflow 三轮收敛**：1440x900 纵向不溢出是硬门——4卡13条=1189px、
  2卡7条clip70=957px、clip44=924px、2卡6条clip44=**过门**。两条经验：卡条目
  clip 44 units 内单行（70 会折行加高）；砍条数每条约省 30px。
- **sublabel 预算 ≤22 units**（text-fit.mjs 实测公式：fitted=min(7,(width-8)/(units×0.6))，
  viewBox 1041 下投影=字号×0.893 需 ≥6px）。v3.12 教训仍然有效。
- **验证口径**：改后必须真跑全链 deliver+visual-check 双过 + grep 新 HTML 确认
  sublabel/cards 动态内容落地（本次 11-08 实测 pass/0 error，diff 10→50 行）。
- **专题复盘**：loop graph 09-20~11-08 全部 10 类故障与 3 个未闭合防再发缺口
  （IR 模板无版本史 / gather_fresh 静默退化无自检 / 失败清单无连续性升级）。

## v3.20 schema-gate rc2 定案（2026-11-21）

- **判定：环境差异证伪。** 修前实测交互 shell 同为 rc=2；`unified_loop` 日志 2026-11 连续 21/21 夜 rc2、2026-10 1/1——非间歇，不具环境差异特征。
- **真实漂移成立**：`tools/mcp_tool_registration.py` 的 `swarm:tool_schema_gate` 接线被 hermes update 冲掉（`git show HEAD:` 计数同为 0：该接线从来只是工作区补丁，`tools/tool_schema_gate.py` 本身也是 untracked）。修前 gate 完全未接线。
- **两处脚本自足性缺陷，任一都让 rc2 常驻**：① dry-run 未 `cd "$HERMES_SRC"`（只有 apply 有 cd）→ 调用方 CWD≠源码树时恒判「无法干净应用」；② 探针硬编码 `./venv/bin/python`，而 hermes-agent/venv 已不存在（v3.8 三雷之一）→ 探针恒空。
- **修法**：dry-run/apply 双 cd；探针改候选解释器链（`HERMES_GATE_PYTHON` → venv → .venv → tools python → python3，判据=能 import `tools.tool_schema_gate` 并跑出结论）；失败/自愈行改无条件输出（原 --verbose-only，夜跑日志只有 `end rc=2`，这是 13 天无人定案的直接原因）。
- **正典位置**：`profiles/_shared/ops/schema-gate-drift-check.sh`（`_shared` 仓 commit d8c5a52）；profile 路径 `ops-devops/scripts/schema-gate-drift-check.sh` 改为 exec shim，loop 调用路径不变。
- **复验口径（双极性）**：`cd /tmp && env -i HOME=$HOME PATH=/usr/bin:/bin bash <shim>` 与交互 shell 都必须 rc=0；`patch -R` 移除接线后，最小环境必须自动重打并 rc=1、marker 计数恢复 2、二次稳态双环境 rc=0。
- **教训**：patch 类 watchdog 的 dry-run 必须与 apply 同 CWD；探针解释器必须运行时解析，不得写死任何 venv 路径（hermes update 会删 venv）；守护脚本「非零退出但无输出」等于不可运维。

## v3.20 补记：loop-graph G1/G2/G3 三机制补齐（2026-11-21）

> 编号说明：同日 schema-gate rc2 定案已占 v3.20 主节，本节记同日第二张卡，
> 内容即 11-08 复盘的三个「未闭合防再发缺口」（模板无版本史 / gather_fresh 静默退化 /
> 失败清单无连续性升级）。

- **G1 模板版本化**：IR 模板从被父仓 `.gitignore` 整体忽略的
  `gap_workspaces/loop-graph-visualization/` 搬进 <nightly-loop-repo> 仓
  `templates/loop-graph-candidate.workflow.json`；`render_loop_graph.py` 的 `IR_TEMPLATE`
  锚 `LB` 绝对路径（launchd cwd 不可依赖），旧路径留 symlink 指向仓内文件（防双事实源）。
  每次真渲染前 `snapshot_template(night)` 把当夜实际字节快照到
  `cache/radar/template-snapshots/loop-graph-candidate.<NIGHT_DATE>.json`，保留最近 30 份，
  失败只 stderr 不阻塞渲染。模板内容零改动（13 节点 / cols 0-5 / 3 lanes；搬家前后 sha256 相同）。
- **G2 内容源空态哨兵**：`gather_fresh` 后若 `unified_loop_<D>.json` 为 `mode=full` 但
  fresh 全空（逐源 JSON 全缺失/无可解析条目），render 节点降 YELLOW，evidence 含「内容源缺失」。
  v3.17 内容化若静默失效（图退回固定文案），此前无任何信号。自测开关
  `LOOP_GRAPH_SIM_EMPTY_FRESH=1` 强制空态；正常夜不得出现该 reason。
- **G3 失败连续性升级**：`scripts/loop_fail_continuity.py` 读 `cache/radar/unified_loop_*.json`
  最近 4 天，同一步 `rc≠0` 连续 ≥3 夜且含最新夜 → ①stdout 一行告警；②当日 alert 文件
  （心跳脚本消费 `cache/radar/loop_fail_continuity_<D>.txt`）；③自动建卡（`--board ops`、
  assignee=ops-devops、幂等 key=`loop-fail-continuity:<steps-hash>:<first-fail-date>`，
  env 显式 `HERMES_HOME=orchestrator`）。SKIP 系（SKIP/WKSKIP/MOSKIP/WK-CATCHUP）不算失败；
  中间缺一晚或 mode≠full 即断连续性（保守）；只升级含最新夜的连续段。loop 尾部在状态快照
  写出后 `run_step loop-fail-continuity ""` 调用（该步不进当夜快照，避免自指）。

### 验收命令（三机制）

```bash
cd /Users/YOURNAME/hermes-docker-sandbox/workspace/<nightly-loop-repo>
# G1：入仓 + symlink + 当日模板快照
git ls-files | grep templates/loop-graph-candidate
test -L /Users/YOURNAME/hermes-docker-sandbox/workspace/gap_workspaces/loop-graph-visualization/loop-graph-candidate.workflow.json
NIGHT_DATE=<已有快照日> python3 scripts/render_loop_graph.py --verbose   # rc0 + deliver/visual 双 pass
ls cache/radar/template-snapshots/loop-graph-candidate.<NIGHT_DATE>.json
# G2 正反测（必须显式 NIGHT_DATE，见 pitfalls）
LOOP_GRAPH_SIM_EMPTY_FRESH=1 NIGHT_DATE=<D> python3 scripts/render_loop_graph.py --dry-run
python3 -c "import json;print(json.load(open('cache/radar/loop_graph_status_<D>.json'))['nodes']['render'])"
NIGHT_DATE=<D> python3 scripts/render_loop_graph.py --dry-run   # 无「内容源缺失」
# G3 fixture 三断言
python3 scripts/loop_fail_continuity.py --dry-run --dir <fixture-3day>    # 出升级行，rc0
python3 scripts/loop_fail_continuity.py --dry-run --dir <fixture-2day>    # 静默 rc0
python3 scripts/loop_fail_continuity.py --dry-run --dir <fixture-normal>  # 静默 rc0
python3 scripts/loop_fail_continuity.py --dry-run                          # 真实数据自检（不建卡）
```

### Pitfalls

- **dry-run 也会覆写 `loop_graph_status_<D>.json`**：G2 测试必须显式 `NIGHT_DATE=<D>`，
  否则默认 today-1 会把更早一日的判色快照覆盖成测试结论。dry-run 在 `snapshot_template`
  之前返回，模板快照不受影响。
- **delegate_task 子上下文建卡会被 fence 拒**（`delegate_task child contexts cannot mutate
  Kanban tasks via the CLI`，设计内）：worker 内手测 G3 只能 `--dry-run/--no-create`；
  真实建卡发生在 launchd 上下文（无该 marker）。
- **建卡失败也必须写 alert 文件**：否则升级通道坏掉时，心跳里连告警本身都消失（只剩 loop
  日志的 rc1 行），等于双重静默。已按此实现并返回 rc1 请求人工。
- **快照保留切片是 `snaps[:-TEMPLATE_SNAPSHOT_KEEP]`**：数量 ≤30 时为空不删除；别改成固定
  窗口误删当夜。
- **G3 幂等 key 必须锚「真实首次失败日」，不能锚窗口内日期**：`--days` 默认 4 天，窗口每晚
  整体右移；若 first 取窗口内的最早失败日，同一批失败会每晚得到新 key → 每晚重复建卡。
  现行实现（loop_fail_continuity.py `compute_streaks` 的 exhausted 分支）在连续段吃到窗口尽头
  时继续向前扫描到断点，streak/first 均为真实值；改这里之前先跑「6 夜 fixture 在 --days 3 与
  --days 4 下同 key」的回归。
- **改 IR 模板后仍必须手动跑一次 render 全链**（deliver+visual-check 双过）——节点数/schema/
  readability 三关会迟到失败；模板入仓只解决「回归可考古」，不替代实测。

## v3.19 K12 雷达信息价值修复（2026-11-17，用户判「K12 主题信息价值很低」）

- **三缺陷叠加把 graph 头条打废**：①域污染——qbitai_edu/36kr 标题过滤用裸泛词（'编程/数学/英语'），AI 业界新闻（Qwen4 发布会标题带「编程」）穿透过滤并以最高分霸榜 Top1；②成人向霸榜——additude 是 ADHD 全龄杂志，更年期/配偶类条目 0 分也进榜（top[:15] 无分数门槛，池干填坑）；③连日重复——k12 独立管线（radar_fetch_k12.py）绕过 v3.18 全部四个 dedup 接入点，三晚 top 完全相同。
- **媒体源标题过滤必须用「语境词」不是「主题词」**：AI 媒体/商业快讯里的「编程/数学/大脑」是产品能力词不是教育信号；收紧为教育语境词（教育/儿童/少儿/家长/幼小衔接…）后当天 20 帖 0 误进。
- **CJK-only 词表是隐性双语偏向**：8/13 源是英文站，旧代码 0 分也进榜掩盖了「英文内容永远 0 分」；加分数门槛（>=3）必配英文词表（\b 词边界），否则门槛把英文源整体灭掉。加门槛前先看分数分布的语言构成。
- **dedup 接入点清单按「管线」数不按「仓库」数**：第五接入点=build_summary_k12（filter_seen→top15→mark_seen(top)）。filter_seen 返回 (fresh, dropped) 元组——当列表解包会把 top_items 写坏成元组，下游 print 才炸，写库不报错。
- **修历史欠账用预种**：把近三晚已推送 top 按各自报告日 mark_seen 入库，明晚起自动出清存量重复，不等 7 天窗自然衰减。
- **graph 内容节点头条读「精选榜单」不读「原始池」**：gather_fresh 的 k12 桶改用 summary top_items（门槛+去重后）；原始池 relevance_score 排序会把污染条目顶上头条卡。8 域节点本就读 summary——独立管线内容节点一律对齐。
- **白天手动 render 会把 night 判成 today-1**：重渲「昨晚」必须 NIGHT_DATE=<业务日> 显式传参，否则读旧 summary、覆盖前夜快照（benign 但避免）。
- commit: <nightly-loop-repo> 15b86da；验证口径=62原料→16过门→3去重→13入选 + 11-18 空态演练 + NIGHT_DATE 渲染全链 rc=0。

## v3.22 inventory-drift 三夜 rc1 定案（2026-11-26）

- **残桩来源指纹 = DESCRIPTION.md 的形状**：profile 类别残桩里 DESCRIPTION.md 是**真文件** → 拷贝语义执行体（profile_distribution 的 `_real_dir`/`_merge_dir`，hermes_cli/profile_distribution.py:453-497）；是 **symlink** → skills_sync v2 fence（tools/skills_sync.py:142-172 symlink 优先 + :662-667 off-board 类目连描述都不种）。11-25 14:30 fleet 波产 301 残桩时 v2 已在 repo+47 serving 树就位，故排除 sync 路径。看「hermes update 会不会再产残桩」先验 fence v2 三件套：SPECS 注册（apply-source-patches.sh:181-182）+ `git apply -R` reverse-check + serving 树 grep。
- **shared 层 v2 形状=逐技能 symlink farm**（~/.hermes/skills/<cat>/<skill> -> hermes-agent 树）。三个连锁坑：① pathlib rglob/glob 默认**不穿透 symlink**——对 symlink farm 判空必须逐项 `(e/"SKILL.md").exists()`（exists 跟随）；② 看门狗 broken_links 只查 skills/ 顶层，**嵌套断链零告警**（11-25 shared 重写丢 7 技能、obsidian 等断链 3 天无人知）——已补一级下钻；③ 重写差集要对着 hermes-agent/skills 逐类别比对（manifest 缺条目≠有意下线，先排除 .curator_suppressed/.archive 再恢复）。
- **真目录类别三分语义**（inventory_watchdog.py 2026-11-26 修）：内含技能与 shared 同名 → DIRCOPIES（2026-08-06 复制膨胀本意）；只装自定义技能（shared 无同名，如 aiteam-scout/devops 的 kanban-gap-card-recovery）→ 合法自留地不报；零技能仅 DESCRIPTION.md → STUBDIR（播种残桩）。判分规则改动必须带双极性 fixture。
- **WebUI 托管 profile 的 UNSCOPED 豁免有时滞**：判据是 config.yaml `mcp_servers.*.env.HERMES_WEB_UI_PROFILE` 自指（:148-162），标记由 02:43 config 重写波落入——02:15 夜跑可能早于标记，产生一过性 UNSCOPED 升级（11-24~26 skill-eval 三 profile 实证）。复跑精确命令再定性，勿急着改 profiles.yaml。
- **清理用隔离不用 rm**：~/.hermes/.skill-stub-quarantine-<日期>/ + manifest 落 <nightly-loop-repo>/logs/，回滚=mv 回原位（先存档再删纪律的看门狗版）。
- 验收口径：`/usr/bin/python3 <orchestrator>/scripts/inventory_watchdog.py` 沉默 rc0 才算修好（该步 exit 只表达「是否需要人」）。

## v3.23 调研机械门 + RSI 周裁决步接线（2026-11-27，两问题合并方案落地）

- **新增两 weekly 步**（cap-substitute 之后）：`research-audit`（真源
  `<nightly-loop-repo>/scripts/research_artifact_audit.py ledger --gate`，守卫=shared/research/INDEX.md）
  与 `rsi-roadmap`（真源 `<nightly-loop-repo>/scripts/rsi_roadmap_triage.py`，守卫=evals/rsi-roadmap-${NIGHT_DATE}.md）。
- **research-audit 的 rc1 是真检出语义**（有低锚点目录待补），`|| true` 兜底进快照由 G3 盯连续性；
  gate 判据经 3 轮假阳性校准（120 处 BROKEN-REF 误报→强引用双模式；上游 README 树→兜底排除；
  单文件完整报告→纯字节 STUB）。
- **rsi-roadmap 是 RSI 主线的唯一消费端**：机械探针读 improvement-plan 落地痕迹（6 项）、
  gap TRANSFER 队列、evo 提案流；连续 2 周零派卡=路线停摆信号写进快照第四节。
- **同日联动**：evo_nightly.py 加 S5b report-only 分级路由（P0-1，auto_gate_report.jsonl）；
  guardrail-regress manifest 2→3 加 P8 资产完整性哈希门（baseline.md/manifest/run_probes/evo_nightly
  四资产 sha256 基线=probes-assets-baseline.json，重建走 update_assets_baseline.py，探针永不自建基线）。
  改这四个资产后必须重跑基线脚本，否则 P8 夜夜假红。

## Batch-step rc semantics & repair patterns (integrated batch 治理)

- **夜步调用链里 .sh 必须 bash 调用。** 用 `python3 x.sh` 跑 shell 脚本的指纹是
  Python SyntaxError 报在 .sh 文件行（如 `exec python3 ...` 行）——看到这个报错
  先查 loop 步的调用方式而不是改 .sh 内容。
- **看门狗的 rc 表达「是否需要人」，不是「是否发生了动作」。** 自愈成功的动作
  （reapply patch 成功、drift 已 commit 入库）留痕 stdout 后 rc0；只有无法自愈
  （patch 无法干净应用、漂移未版本化、基线被删）才非零请求工。把「已入库留痕」
  「自愈成功」计入 problems 会让看门狗夜夜假红，告警疲劳后真故障被当噪声。
- **手写 argv 解析的脚本，选项值会被同时计入位置参数。**
  `[a for a in sys.argv[1:] if not a.startswith('--')]` 这种写法把
  `--banned-refs <val>` 的 val（不以 -- 开头）也当成位置参数，症状=
  「文件不存在: <正则/选项值>」。修复=显式跳过已知选项的值再收集位置参数。
- **cron/job 配置引用看板卡 ID = 隐性死链。** 被引用的锚卡删除后投递每期
  失败 rc1 且无自动恢复。处置=建常驻锚卡（body 写明「勿完成勿归档，仅作
  comment 落点」）+ 改 job 配置指向新卡并验读。预期副作用：锚卡会被
  dispatcher 拾取转 running，worker 空转一轮属正常。
- **装机位是仓丢失后的幸存副本。** 从装机位反向重建仓时：git init 的仓根
  层级必须与 sync 脚本对账用的 REPO 变量一致（父目录还是技能子目录，读
  脚本确认）；并给重建仓打 tag 精确匹配装机位 `.swarm-yuan-version` 的
  source_version（`git describe --tags --always` 在 tag 精确命中时输出
  tag 名），对账归零避免触发无谓的装机位刷新。

## v3.11 3600s 墙钟根治 + 心跳口径对齐（2026-10-20，卡 <card-id>）

- **超时三落点已配 7200s，全部实证**：cron script timeout 解析链（`cron/scheduler_script.py _get_script_timeout`）= `_SCRIPT_TIMEOUT`（测试用）→ env `HERMES_CRON_SCRIPT_TIMEOUT` → config `cron.script_timeout_seconds`（**在 DEFAULT_CONFIG 里，默认 3600**）→ 3600。fire 路径走 external worker：`set_hermes_home_override(属主 home)` 后 env 读属主 `.env`、config 读属主 `config.yaml`（`scheduler.py:3905` 实锤）。落点：①orchestrator/.env `HERMES_CRON_SCRIPT_TIMEOUT=7200`（最高优先）；②orchestrator/config.yaml `cron.script_timeout_seconds: 7200`（config 兜底）；③default ~/.hermes/config.yaml 同键（独立 gateway 兜底）。三处均以 PM selected venv 实测 `_get_script_timeout()=7200` 收口。
- **心跳「0/8 域」根因**：nightly_heartbeat.sh 的 `DOM_OK/DOM_ALL` 只数 8 域 PDF，但标签写「radar/k12/8域」——10-19 夜（.venv 断链全灭）心跳显 0/8，读者以为 10 报告全缺。已改为 radar+k12+8域=10 分母（10-20 实测 10/10，10-19 实测 1/10=dom-pay，双极性验证过）。
- **快照目录 mkdir 补丁**：loop 状态快照写 `cache/radar/unified_loop_$D.json` 前 mkdir（10-19 err.log 实锤：目录缺失时 `|| true` 静默吞错，次日判色缺快照）。
- **launchd 孤儿 02:15 裁决：保留作安全网**。7200s 后 cron 侧最迟 02:02 终止，孤儿 02:15 起跑无重叠；它近 5 夜救了 2 夜（10-19 cron 未触发、10-20 cron 被超时杀，全靠 02:15 收尾）。摘除收益仅省一次 33min 幂等 SKIP 空跑。未来摘除条件：cron 入口连续 ≥5 夜自然满跑且无超时/未触发记录，方可 bootout。
- **10-15/10-19 digest 不补**（operator 裁决 2026-10-20）：10-15 在停役窗内无产物、10-19 断链夜仅 domain_pay/fin_sentinel 两个 PDF，拼不出 digest（跑了也是 `no report PDFs; abort`）。10-20 已补发（marker `.digest_sent_2026-10-20.json` sha1 92e0869e…，10 parts+evo，agent mail msg_5ocw6qeS 实锤）。
- **agently OAuth 恢复**：`agently-cli auth login` 设备流（用户交互）后 +me/`message +list` ok:true。keychain 存 token，config.json 仅 app_id（`cli_002e8cd148c14ad8`）无敏感字段。CLI 1.0.11→1.0.18 更新提示不影响功能。

## v3.10 双通道断信夜复盘（2026-10-20，用户问「为何没收到昨日 digest 邮件」）

- **bash `$(date)` 重置 `$?` 陷阱**：`echo "[$(date)] step rc=$?"` 中命令替换先执行，rc 恒被记 0——10-20 夜 digest 双通道失败被记 `digest rc=0`，铁证=10-19 夜 `.venv/bin/python: No such file or directory`（必然非0）也记 rc=0。修法=先 `drc=$?` 再 echo，且 `STEP_RC+=("digest:rc$drc")` 进 full-done 行。全脚本 grep `rc=\$?` 防同类。已修（loop 脚本 210-213 行）。
- **邮件双通道自 10-14 起无有效回退**：10-14 凭据轮换把 `~/.hermes/.env` 的 EMAIL_* 换成 `__ROTATED-20261014__` 占位符（连各 bak 备份同占位），SMTP 回退连得上 smtp.qq.com 但 AUTH 被拒；agent mail 成独通道。10-17 20:11 agently-cli 自更新后 refresh token `invalid_grant` → 独通道也死。digest/watchdog 告警/evo 晨报全走此通道，一损俱损且 rc 被吞 → 连告警都没有。恢复=`agently-cli auth login`（交互式，只能人做）→ 补发 `.venv/bin/python scripts/nightly_digest.py <date>`（marker 未写会重发）。10-20 已把假 EMAIL_* 键从 .env 撤销（从 10-04 bak 恢复后实测 AUTH 拒，备份同占位，回退不可用）。
- **幽灵 02:15 第二跑 = launchd 孤儿 `ai.hermes.unified-nightly-loop.plist`**（birth 10-15 22:09，v3.8 恢复期残留，未登记任何文档）：每夜 02:15 直接 bash 拉起同一脚本，绕过调度器（cron output 无记录）。**近 5 夜它反而是救命的**——10-19 cron 未触发、10-20 cron 00:02 跑在 01:02 被 3600s 超时杀（dom-data 单步 10min 拖爆墙钟），全靠 02:15 重跑收尾（幂等 SKIP 掉已完成步）。裁决：暂留作安全网，已在此登记；根治 3600s 超时（拆卡或裁步）前不得摘除。
- **cron 入口 3600s 墙钟已临界**：全链自然时长 55-75min（域步 2-10min/个 + radar 重试），超时杀会复发。两个入口并存时 02:15 跑因 SKIP 而快——单入口恢复后需重估时长。

## Topology contract (mutable — update on restructure)

Entry (v4.0): `launchd ai.hermes.unified-nightly-loop` @ 02:15 is the SOLE
entry; the cron entry `3e1690d29660` @ `2 0 * * *` is DELETED (id in
BANNED — do not recreate). Loop script
`~/.hermes/scripts/unified_nightly_loop.sh`; hotspot preflight gate
DISABLED (`LOOP_GATE_ENABLED=0` in the gate block — away/hotspot nights
run the full chain); step snapshot
`~/.hermes/cache/unified_loop_YYYYMM.log` via `run_step <名> <守卫> <cmd>`
(idempotent, SKIP on existing today artifact); renderer judges colors from
that snapshot; watchdog findings surface through snapshot→render, not cron
incidents. Authorization window 00:00–08:00 (user ruling, decider-script
guards); provider billing window is a separate decider — never couple.
Step order v3.3: sweep → reclaim → integrated batch (8 daily + weekly gate
Mondays + monthly gate 1sts) → radar → k12 → 8 domains (30s stagger) → evo
→ friction → gh threats → agent-type keep-number jobs → snapshot → digest
→ render → docsync → heartbeat; infra before workload. Keep-number:
skill-mining-weekly `0ccf161ff8ad` @ `7 3 29 2 *`, ttvv-monthly
`e7c616111c7a` @ `9 3 29 2 *` (loop-gated via cron run). BANNED blacklist
lives in the cron self-heal watchdog script, `[active]`-anchored.
Rollback: `cron/jobs.json.bak-20260921-v33`. Not foldable (standalone,
disclosed): minute-cadence watchmen (mailbox / breaker 5m / card-stuck 30m
/ worldmonitor / meta / cron patrol / session-line), 夜间Loop存活看门狗
`922320a901e3` @ `30 6 * * *` (v4.0 moved from 01:30 to 06:30 — the old
slot fell inside the 02:15+3600s window and false-alarmed; independent of
the loop it guards; cron
shim in profile scripts/, real script `~/.hermes/scripts/loop_liveness_watchdog.sh`;
alerts only when the day's `full done` line is missing AND no loop process
is alive — closes the 10-02/10-06 "loop dies → heartbeat dies → zero
alert" blind spot; test with `WATCHDOG_DRYRUN=1 WATCHDOG_FAKE_DATE=<dead
night>`, fake date refuses without dryrun; guard-of-guard: whitelisted in
cron_paused_watchdog), and ~15 other-profile jobs (scheduler is
HERMES_HOME-scoped).

## v3.6 auto hotspot schedule (2026-10-07, user ruling)

> **整套停用+删除（2026-10-29 用户裁决「删掉吧, hotspot-guardd也删掉」）**：v3.15 起
> loop 门禁块整段移除；hotspot-auto/patrol 两个 launchd 已 bootout+disable 且 plist、
> `~/.hermes/bin` 6 脚本（auto_dispatch/wrapper/mode/patrol/network_zone/workday_check）、
> `profiles/orchestrator/hotspot-guard/` 目录、hotspot_state.json、workday 缓存全部删除。
> 全部原件+PF anchors 内容 SHA256 存档于
> `/Volumes/YOURVOLUME/lab/archive/20261029-hotspot-system-retire/`。
> **系统层 root 部分需用户 sudo：`sudo bash <存档区>/guard-dir/uninstall.sh`**
> （bootout system daemon + 删 /usr/local/libexec 副本 + 清 /etc/pf.anchors/hermes-hotspot-guard
> 三件 + pf 重载）。**hermes-zcode-block anchor（zcode 绕 cc-switch 上传通道封禁）是独立
> 组件、属 LLM 红线执行层，明确保留未删。** 以下为停用前的历史设计记录。

- **Schedule**: workdays 09:00 auto-ON, 19:00 conditional-OFF, 22:00 fallback-OFF.
  Pluralist `ai.hermes.hotspot-auto` (one plist, 3 StartCalendarInterval entries,
  wrapper `hotspot_auto_dispatch_wrapper.sh` routes by hour; missed-fire between
  9-19 treated as 09, else 22). Log: `~/.hermes/logs/hotspot-auto.log`.
- **Workday check**: `~/.hermes/bin/workday_check.sh` — timor.tech holiday API,
  type 0=workday / 3=调休补班 both count as workday; per-day cache file
  `~/.hermes/cache/workday-YYYYMMDD`; API fail → weekday-only fallback (biased
  toward false-ON: extra OFF-hours at home cost less than cellular burn) + WARN log.
- **19:00 restore must read the REAL zone, not the marker-gated one**:
  `network_zone.sh real` bypasses the marker (`gated` would mask `home` and the
  restore branch becomes dead code — caught in test). Restore OFF only when the
  machine is genuinely back on 192.168.1.0/24; 22:00 unconditionally OFF so the
  nightly loop is never gate-stuck.
- **09:00 is unconditional ON on workdays** (user semantics: workdays 9-19 ARE
  hotspot time), not zone-dependent — else a late hotspot join leaves download
  apps running on cellular with no marker.

## v3.7 workspace & home-SID drift fix (2026-10-13, user ruling)

- **Home segment changed 192.168.1.x → 192.168.0.x** (user replaced router).
  `network_zone.sh` HOME_SEG updated; 10-08~10-13 every night misjudged `away`
  and the whole loop GATE-SKIPped silently (full done line still written, so
  the liveness watchdog stayed green — gate skip masks dead nights). If the
  gate fires every night, check the REAL subnet against HOME_SEG first.
- **Workspace root R switched back to home** (`~/hermes-docker-sandbox/
  workspace/<nightly-loop-repo>`): the script had drifted to the frozen nvme clone
  after 10-05. Swept nvme hard-paths out of the whole chain: loop entry (R,
  doc-quality, digest), reclaim MAIN, radar supervisor BASE, friction scan
  gap_register(+CLI), liveness watchdog R+sys.path, ops radar wrapper B,
  render_loop_graph.py (LB/RESEARCH/gap_workspaces), k12+domain BASE (LWB and
  ~/.hermes/scripts copies), docsync BASE, heartbeat BASE+MAP_URL,
  render_loop_graph_cron.sh, failure_pattern_monthly WORKSPACE,
  weixin_backlog_deliver REPORTS/STATE. **Kept on nvme on purpose**: reclaim
  ARCHIVE_BASE (cold archive per 先存档再删), radar_llm zcode session dir,
  clef_serve model dir, ccswitch-statusbar repo (lives only on nvme).
- **home .venv rebuilt by full-tree copy** of the nvme .venv (105 pkgs, 770M;
  the 5-pkg recipe was stale — full-tree copy is the fidelity-preserving
  route; import-graph re-derivation is the fallback). Verified: interpreter
  3.12.15, feedparser/crawl4ai/pymupdf/yaml/lxml/PIL import OK.
- **Verification chain**: `bash -n` all touched scripts + py_compile py files,
  `network_zone.sh` → home, then a real full-chain run (artifacts absent →
  every step actually executes).

## v3.5 hotspot gate（2026-10-07 用户裁决: save cellular data）

> **停用（2026-10-29 用户裁决「去掉 hotspot-gate 的限制」）**：`LOOP_GATE_ENABLED=0`
> 写死在 gate 段上方，外出/热点夜照常跑全链。恢复门禁=改回 1。触发背景=10-25~28
> 外出四夜断更；双极性已验（0=away 放行 / 1=away SKIP）。network_zone.sh 与
> hotspot_mode.sh、hotspot-auto launchd 均不动（另有消费者）。

- **Single preflight gate, never per-step edits**: after `declare -a STEP_RC`, the loop
  calls `~/.hermes/bin/network_zone.sh` (outputs `home|away|gated|offline`; home =
  192.168.1.0/24 by interface IP, NOT SSID — TCC redacts SSID and renames break it;
  marker `~/.hermes/hotspot_mode` forces `gated`). Non-home → all steps logged as
  `GATE-SKIP` and the skip path STILL writes the `full done` line (liveness watchdog
  contract) with exit 0.
- **Toggle**: `~/.hermes/bin/hotspot_mode.sh on|off|status` (`HOTSPOT_DRYRUN=1` for a
  no-side-effect drill — dryrun must NOT leave the marker). ON quits Thunder/
  BaiduNetdisk/wpscloudsvr, pkills `netdisk_service` (netdisk's hidden helper — NOT in
  launchd gui domain, bootout can't reach it), boots out updater agents, snapshots
  state to `~/.hermes/hotspot_state.json`; OFF restores updaters from the ledger.
- **matrix-synapse container stays running in hotspot mode**: it hosts the cluster
  Matrix gateway (`MATRIX_HOMESERVER=http://localhost:8008`) and measured ~16MB
  egress per 25h — stopping it cuts the human-machine channel for nothing.
- Patching CJK strings into this script corrupts bytes mid-line (observed twice on
  2026-10-07); prefer ASCII echo messages inside it.

## v3.4 hardening (2026-10-07 postmortem)

- **reclaim 600s hard cap**: the step is wrapped in
  `perl -e 'alarm shift; exec @ARGV' 600` — the 10-06 night died here
  (hung reclaim ate the scheduler's 3600s timeout kill; whole loop +
  heartbeat lost silently). alarm survives exec (SIGALRM → rc=142,
  verified); the kill surfaces in the full-done line and digest anomaly
  section instead of a dead night.
- **digest never aborts silently**: `_night_anomalies(date)` parses the
  loop log for rc≠0 steps and start-without-end hangs. All-PDFs-missing
  now sends a degraded text-only mail (idempotent marker; exit still 1);
  the normal path prepends a「昨夜管线异常」section.
- **evo report self-certification**: S3/S6 `[:10]` truncation root-fixed
  (real backlog was 20 profiles, reports showed 10 for six straight
  nights); the morning report header now carries probe timestamp +
  scanned/violating/missing counts; unadjudicated proposal backlog is
  surfaced in-report (arbitration node was open-loop, 7 pending).
- **render**: `ARCHIFY_CHROME` pinned to the Chrome binary — Chrome
  auto-update windows (10-07 00:44) made archify's visual-check fail and
  roll back the graph. Pin, don't hope.
- **`.venv` is load-bearing**: <nightly-loop-repo>/.venv vanished → radar
  rc=126 for the whole load batch. Rebuilt on python3.12 with
  feedparser/crawl4ai/markdown/pymupdf/pyyaml; no requirements.txt
  exists — deps were re-derived from the import graph, same recipe if it
  vanishes again.
- **kanban write-guardrail UDF** (3rd recurrence): replay via
  `guardrail-test-teardown/apply-guardrail-v2.sh` (git apply --3way,
  version-decoupled); self-heal mounted as section 4 of
  `~/.hermes/bin/tui-patch-watchdog.sh` (launchd 300s; skips while the
  update lock exists).
- **gap register single-source**: workbench `gap_register.yaml` is
  canonical; the `~/.hermes/gap_register.yaml` fork (19 entries, 18 id
  collisions, invisible to weekly triage — why friction gaps never
  closed) is archived `.orphan-20261007`, 4 open entries migrated,
  `session_friction_scan.py` re-anchored. Backlog truth: 171 open (the
  09-08 audit's 71 grew).
- **manual rerun playbook (2026-10-07)**: to backfill a dead night, wrap the
  load steps in a scratch script with `NIGHT_DATE=<date>` + per-step artifact
  guards (PDF exists → SKIP) + 30s stagger; run as a background terminal
  (notify=true). Verify from the LOG step matrix, never the process exit code
  (no `set -e`; the final `say` line forces rc=0). Two noise traps: some
  inner pipeline prints bypass the step redirect via the tty (appear on both
  channels), and the background session may emit a conda env-probe error
  block at teardown that never touches the pipeline log — attribute via the
  log, and pull full stdout with process_manage(action="log") when the
  completion notification is truncated.
- **gap-triage weekly shim interpreter**: system py3.9 lacks yaml →
  hermes-agent venv (yaml 6.0.3).
- **repo topology gotcha (commits)**: `<nightly-loop-repo>/` has NO `.git` of
  its own — `git -C <nightly-loop-repo> …` resolves to the parent workspace
  repo, whose `.gitignore` excludes `<nightly-loop-repo>/` wholesale
  (initial-push bulk-out policy; precedent: `scripts/nightly_radar.py`
  and `radar_llm.py` were force-added despite the rule). Consequence: a
  plain `git add` of edited files silently no-ops and `commit` reports
  "nothing to commit" even with fresh edits on disk. Version-worthy
  source files get `git add -f` from the workspace root (2026-10-07:
  nightly_digest.py / render_loop_graph.py / cron_paused_watchdog.sh /
  gap_register.yaml → `6329563f`); artifacts and `.bak` stay ignored for
  auto-backup. `.venv/` is already ignore-covered (check-ignore ✓) — no
  auto-backup swallow risk after the rebuild.

## v3.8 update-venv 断裂链与 PATH 断供（2026-10-16 恢复排程实录）

- **`hermes update` 半途中断留三种雷，全部要查**：① `hermes-agent/venv` 被清空重建后只剩 certifi（`venv/bin/python` 不存在）——loop 链条 21 个脚本硬编码该路径，整夜 rc=127/FileNotFoundError；② `.git/hermes-update.lock` 持有进程变僵尸（无 git 子进程、stdout 进死 pipe），之后每个 CLI 都报 "an update is still running"——杀僵尸+删锁才恢复；③ update 把 dirty 文件误报 "half-written"，先 `git diff` 看改动是否有意义再判损坏（本次 kanban_tools.py 的 G2 真伪校验是完整本地改动，非半写）。
- **`hermes update` 不补建 venv 依赖**：git 树修好后 PM 仍报 venv current，但 `venv/bin/python` 依然不存在。官方路径只在 git 层收尾，Python 依赖层要另修。
- **PM 正式运行环境不在 `hermes-agent/venv`**：在 `~/.hermes/installs/<store>/environments/<selected>/venv`（facts.json 的 `packages.venv.environment` 字段指认，editable finder 的 MAPPING 指向该 env 的 `workspace/` 副本）。验证入口=`$SELVENV/bin/python -c "import sys;sys.path.insert(0,'/Users/YOURNAME/.hermes/hermes-agent');import pm;print(pm.activate())"`——用系统 python 跑必然 ModuleNotFoundError（缺 ruamel），别误判 PM 坏了。
- **loop 可用的全依赖解释器 = <nightly-loop-repo>/.venv**（yaml+feedparser+pymupdf+markdown 实测 OK）；`hermes-agent/venv.py311` 缺 feedparser 不全；PM selected venv 有 ruamel 但无 pyyaml/feedparser，不能替代。
- **hermes CLI 引用改 `~/.hermes/hermes-agent/.hermes/bin/hermes`**：由 tools-python 直驱（`/Users/YOURNAME/.hermes/tools/python-3.14.7*/bin/python3`），不依赖任何 venv，cron/worker spawn 全走它。
- **cron 环境 PATH 只有 /usr/bin:/bin**（`launchctl print gui/$(id -u)/<label>` 实测）：node(~/.local/bin)、pandoc(/opt/homebrew/bin) 均不可达 → radar 的 llm_brief（env: node 找不到）与 md_to_html（pandoc 找不到）整夜失败。修法=入口脚本统一 `export PATH="/Users/YOURNAME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"`，子脚本全继承。
- **判色双落点口径**：session_friction_scan.py 的 RADAR_DIR 解析到 `~/.hermes/cache/radar/`，而 render_loop_graph.py 旧读 `<nightly-loop-repo>/cache/radar/` → friction 节点永远误报 RED。判色侧改双候选目录都查，比改写入点安全（写入侧有其他消费者）。
- **恢复排程完整动作链**（顶部恢复程序已不够，以此为准）：杀 update 僵尸+删锁 → `hermes update` 收尾 → 修脚本 venv/PATH → friction/watchdog 实测 → 看门狗白名单加回两条 entry（**entry 名不能含空格**，"统一夜间Loop Graph入口" 会被 for 循环分词拆碎产出「状态未知」误报，改 `统一夜间Loop入口`）→ BANNED_EXTRA 清空 → resume → 双极性测试 → `gateway restart` 等 api_server connected 行（**restart 后 api_server 要 1-2 分钟才连上**，drain 阶段 "still draining" 是正常的，别反复重启）。
- **render cron `aaad7e8586aa` 永久保持停役**：09-21 已折入 loop 的 render 步且在 BANNED，恢复=双跑+看门狗告警。loop 内 render 步失败时看 `nightly-loop-graph.visual-check.json` 的 Chrome Target.getTargets 超时（机器刚唤醒的瞬时故障，已自动回滚 .bak，无损坏）。
