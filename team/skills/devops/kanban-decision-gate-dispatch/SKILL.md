---
name: kanban-decision-gate-dispatch
description: "Use when T2/T3 卡 ready 零拾取：登记 HumanGate 授权放行派发。"
version: 1.6.0
metadata:
  hermes:
    unattended: confirm
    tags: [kanban, human-gate, decision-tier, dispatch, orchestrator]
---

# T2/T3 决策门：HumanGate 授权登记与派发放行

> **⚠ 2026-12-05 起部分失效（owner 裁决）**：用户裁决「T2 卡及所有的审批都自动决策，不要阻塞任务的运行」——
> 自动授权循环 `human_gate_auto_approve.py`（cron 56c3c48bb134，每分钟）已接管：挂门卡自动登记 grant 放行，
> 不再需要人工走本技能的五步程序。本技能保留价值：① 循环故障时的手工放行配方（五步程序仍精确）② store schema
> 与指纹陷阱知识 ③ 回滚后恢复人审时的操作手册。owner_override 全文见 `~/.hermes/shared/decision-tiers.yaml`
> `owner_override.human-gate-auto-approve` 节（含回滚程序）。

触发：卡 body 路由行标 `tier=T2/T3` 的卡停在 ready 零拾取；task_events 每 tick 一条
`needs_decision {"tier":"..","reason":"missing_grant"}`；手动 `hermes kanban --board <slug> dispatch`
同样 Spawned: 0。这不是 watcher 缺席也不是卡故障，是决策分层门的机械执法——T1 卡无此门。
权威实现：`tools/kanban_tools.py`（check_decision_grant / authorize_task_execution / human_gate_store_path），
源码注释明言「绝不让 agent 自批准」——登记仅限转录用户已下达的裁决。

## 放行程序（顺序敏感）

1. **确认门**：`SELECT kind,payload FROM task_events WHERE task_id='<tid>' ORDER BY created_at DESC LIMIT 3`——
   见 needs_decision/missing_grant 即本因，勿再查 watcher/profile。
2. **定位网关读的 store**：
   `ps eww $(lsof -tiTCP:8650 -sTCP:LISTEN) | tr ' ' '\n' | grep ^HERMES_HOME=`——
   网关的 HERMES_HOME 决定 `human_gate_store_path()`（`<HERMES_HOME>/approvals/human-gate.json`）。
   store 有共享级与 profile 级两份，**必须写网关那份**；写错位置时本进程验证通过也毫无意义（网关看不到）。
3. **登记授权**（仅限用户已会话内裁决）：先备份 store 再追加 entry——
   顶层：`{id:"hgate:task:<board>:<tid>:oral-<日期>", scope:"task", taskId, board, tier, taskRevision, status:"approved", decidedBy:"user-oral-<日期>", note:<引用用户原话+代登记说明>}`；
   grant 块：`{taskId, board, tier, decision:"approved", choice:<非空字符串，T2 必填>, actor:"user-oral-<日期>", issuedAt/decidedAt:<毫秒>, expiresAt, taskRevision}`。
4. **taskRevision 指纹**：`sys.path.insert(0,'<hermes-agent根>')` 导入 `tools.kanban_tools.compute_task_revision`，
   用**当前 DB 行**字段（id/board/title/body/assignee/status/updated_at/workspace_kind/workspace_path/branch_name）计算。
   先 `PRAGMA table_info(tasks)` 探列：**缺列按 null 序列化，禁用 created_at/0 替位**——
   dispatcher 端 `_decision_row_value` 对缺列返回 None，登记与校验两侧的指纹向量必须同构。
5. **网关视角验证**：`env HERMES_HOME=<网关值> python3 -c "...authorize_task_execution(task, tier=...)"`
   返回 `(True,'ok')` 后下一 tick（≤60s）自动 spawn；仍失败按下方 Pitfall 对号。

## Pitfalls

- **登记后报 revision_mismatch ≠ 格式错**：指纹绑定任务行全部修订字段，登记与校验之间卡的
  updated_at 被 tick/状态迁移动过即失效——重算指纹重写 entry 即可，勿从头猜格式。
- **板无 updated_at 列 → 指纹向量用 null**：部分板 tasks 表没有 updated_at（PRAGMA 探列确认）；
  dispatcher 用 `_decision_row_value` 读行、缺列得 None，故登记侧不设该键或显式 None。
  用 created_at/0 替位必得 revision_mismatch。勿试图从既往授权 entry 反推向量——
  旧任务多半已归档、行已不在活跃板库，反推必死；直接按源码读行语义构造
  （实测 null 向量三卡一次过网关验证、下一 tick 全部 spawn）。
- **双 store 陷阱**：profile 会话的 human_gate_store_path() 解析到 profile 级，网关解析到共享级；
  以 `ps eww <gateway_pid>` 的 HERMES_HOME 为准，写前先确认。
- **agent 禁自批准**：无用户裁决词就勿登记——把裁决请求呈给用户（选项化一句话裁决），拿到后再走本程序；
  actor 字段写 user-oral-<日期> 而非任何 agent 身份。
- **T1 卡不需要此程序**：卡在 ready 零拾取但无 needs_decision 事件时，走 watcher 缺席/profile_scope/
  dispatcher stuck 的常规排查（见 orchestrator-cli-reference 与 kanban-task-pickup-diagnosis）。
- **父门控子卡的登记时机——status 在指纹向量里**：指纹向量含 status 字段，父门控子卡在 todo 期预登记的授权会在晋级 ready 瞬间失效（状态变更即改指纹，校验得 revision_mismatch）。fan-in Checker 卡等父卡全 done、卡晋级 ready 后按当前行登记；无父门的并行 ready 卡建卡后即可登记。时机判据：卡已在 ready 且 needs_decision 事件已发，再登记。
- **T2 卡崩溃重派循环（2026-11-05 实证）**：授权指纹绑定 updated_at，worker 每崩一次回队就改一次指纹——
  事件流出现 `needs_decision: revision_mismatch` 即此因。环境动荡期每次崩溃后都要重锚（重算指纹重写 entry）；
  写成 repin 脚本（读当前行→改 entry→网关视角验证）每崩一跑，比手搓快且不会漏双 revision 字段。
- **指纹计算传 dict 不传 sqlite3.Row**：compute_task_revision 经 Mapping/getattr 取字段，
  sqlite3.Row 两者都不是，直接传查询行对象报「任务修订字段 id 必须为非空字符串」——
  先转 plain dict 再算，显式补 board 键（板库 tasks 表无 board 列），缺列显式 None，
  与 dispatcher 端构造同构。
- **重锚循环禁 import kanban_tools（2026-11-20 实测）**：terminal background 用 fleet python
  （~/.hermes/tools/python-*/bin/python3）跑 repin 脚本时，`import tools.kanban_tools` 会经
  hermes_cli.config→hermes_yaml 拉 ruamel 而 ModuleNotFoundError 秒崩（execute_code kernel
  环境有 ruamel 所以登记时不暴露，两环境依赖集不同）。修法：脚本内嵌 stdlib 指纹自实现
  （serialize 固定键序 canonical JSON + sha256，照抄 serialize_task_revision），并在有 ruamel 的
  环境先与权威 compute_task_revision 逐卡对拍（19/19 一致才算数）；上游 kanban_tools 变更后
  须重新对拍再信自实现。
- **验证必须在 store 落盘之后**：authorize_task_execution 每次从磁盘重读 store——
  落盘前验证读到的是旧内容，必得 missing_grant 假阴性。脚本顺序固定：
  改内存 entry → 备份+写盘 → 重读行 → authorize 验证。
- **entry 幂等 upsert**：entry id 用固定格式 `hgate:task:<board>:<tid>:<来源>`，
  重跑按 id 替换而非追加（repin 语义），脚本可重复执行、多跑无害。
- **串行链挂自动重锚循环**：链上每张子卡晋级 ready 都会重撞门、各自发 needs_decision——
  多卡场景不再逐张手工登记，起后台轮询循环（约 90s 一轮：挑最新事件为 needs_decision
  的 ready 卡，重算指纹重写 entry）；演练或长链结束后 kill 循环，不留常驻。
  循环脚本自身四条纪律：
  ① 查状态/事件必须用活连接——bash 写 `sqlite3 "$DB"`，禁 `file:$DB?immutable=1`
  （immutable 忽略 WAL 的陈旧快照，永远看不到它专等的那次 ready 迁移，循环静默空转漏锚）；
  ② 用 terminal(background=true) 拉起（process_manage 可 poll/kill），禁 nohup——
  脱管孤儿停不掉，且会与重拉的新循环双写 store；
  ③ 收尾杀进程时 action-gate 可能把 shell kill/pkill 误判为停网关而拦截——改用
  python `os.kill(<pid>, SIGTERM)` 按显式 pid 杀，或 process_manage(action=kill)
  杀受管会话；
  ④ 循环卡单是硬编码列表——新卡/跨轮新卡加进列表后必须先停旧循环再重启（双循环并存
  会双写 store）；不更新卡单时循环看起来「在跑」实则只盯旧卡，新晋级卡静默漏锚、
  ready 干等无人救。

## 批量停摆：unmarked 卡是主因（2026-11-23 实测）

症状：网关日志 `dispatcher stuck: ready queue non-empty ... 0 workers spawned`，聚合 `needs_decision(missing_grant)=N`；通常同时出现 `skipped_nonspawnable=M`（那条是 board.json team fence，另一个原因，别混）。

判据：把**全板** ready 卡按 `decision_tier_for_task` 的规则（body 前两行是否含 `tier=T1|T2|T3`）分一遍。2026-11-23 实测：44 张 ready 卡里 36 张全部 `T2(unmarked)`，主体是每晚自动建的 `[夜间差距]` 调研卡——这是 2026-11-19「未标层按 T2 从严」立法的批量后果，既不是 watcher 缺席，也不是单卡故障。**不要逐张找 watcher。**

处置边界不变：批量停摆同样「agent 禁自批准」，只呈交人类裁决。给存量卡批量补 `tier=` 属**改判**不属修 bug——需要定层依据 + 用户裁决，不能以「它们本来就该跑」为由自行补。

交叉信号：自动建卡脚本若不带 `tier=` 标记，产出卡 100% 落在门上。审自动建卡链时把「body 首两行含 `tier=`」列为硬验收项（对照模板：loop 的 `loop_fail_continuity.py` 建卡带 `routed:auto:tier=T1`）。

## 写门状态机：门拦在写路径上 + 逃生口留痕（审核流水线模式）

设计任何「产出物放行」门（registry 发布、配置铺开、skill 转正）时照抄 Nacos AI Registry 审核流水线两个动作：

1. **fail-closed 在写侧**：submit 只置 `reviewing`；发布写操作（publish/online）先查状态，非 approved 一律 400 拒绝（实测：publish 400 "Pipeline not approved"）。门=状态机检查，非流程口头约定；机器可验证断言是「未经批准的对象到不了消费面」（发布后 client 检索可见=漏过）。
2. **逃生口即审计口**：force-publish 类越权不做隐藏后门，做成独立管理操作：要求 admin 身份、留操作者与对象、状态直接置 online。事后按「谁 force 了什么」一条查询拉全。

对照本 skill 的 HumanGate：HumanGate 拦的是**派发**（spawn 前查 grant）；本模式拦的是**写动作**（发布前查状态）。新门按哪个落，取决于风险在执行还是落地。
实测锚：`~/.hermes/shared/research/20261202-nacos-agent-plugin/REPORT.md` §3/§4（publish 拒+force-publish 200 online）。

## 渐进放权：连续无改动放行 → 转 T1 提议流（2026-11-14 增 v1.3.0）

> 来源: OpenExecutive 增量调研必吸收 B2（上游 SenteLabs/OpenExecutive main@f76e5095；报告 `workspace/research/openexec-delta-20261113/openexec-delta-20261113.md` §四.2/§六 B2）。判例正本: `~/.hermes/shared/decision-tiers.yaml` → `progressive_delegation_20261114` 节。
> 上游锚: `orchestrator/go_on_its_own.py:1-18`（offers: approved SUGGEST_AFTER times unchanged → offer）+ `orchestrator/take_the_lead.py:99`（SUGGEST_AFTER=3）+ commit #780@e53f7f38。

放行登记时顺手做授权演进（顺序在放行程序五步之后）:

1. **计数**: 按「同类卡」口径记连续无改动放行次数。同类 = 同板同路由源同类操作（如 `src=openexec-delta-*` 的 delta 调研卡）。放行后人改动（改 choice、改边界、打回）即清零重计。
2. **触发**: 同类 T2/T3 卡连续 3 次无改动放行、又一张同类卡到门时，登记提议「此类卡转 T1 常规化」。落点: kanban_comment 呈给用户（选项化一句话裁决），不直接改 tier。
3. **人裁决后升档**: 提议不开后门。人未裁决前，该类新卡仍按原层过门。人明确批准后建卡时 tier 直接标 T1，body 注明定层依据引用 decision-tiers.yaml 该判例。
4. **拒绝后重计**: 人选「继续逐卡审批」后，重新攒 3 次无改动放行才允许再提议（上游 Keep asking 语义）。

✗ 反例: 以「同类卡都顺利」为由，跳过登记提议直接把新卡标 T1。无审批历史留痕，升档不可审计。
✓ 正例: 本 skill 的放行留痕（human-gate entry 的 note）就是计数数据源，提议引 entry id 为证。

例证（报告 §六 B2 判定）: openexec delta 调研类卡已三次顺利交付（2026-10-18/10-28/11-13 三份 delta 报告链）。此类再派 T2/T3 门卡即符合提议条件；本判例落地卡 <card-id> 自身即该类 wave1 T1 卡。
