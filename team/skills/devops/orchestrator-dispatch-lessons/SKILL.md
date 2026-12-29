---
name: orchestrator-dispatch-lessons
description: "Use when T2/T3 授权放行、拍板窗超时、spawn 崩溃、中文测绘派卡：orch 实测修正。"
version: 1.5.0
metadata:
  hermes:
    unattended: ok
    tags: [kanban, human-gate, crash, passive-recon, orchestrator]
    related_skills: [kanban-decision-gate-dispatch, kanban-worker-crash-triage-orch, security-domain-delegation, orchestrator-lessons]
---

# Orchestrator 派工运维实测修正（default 母本为准，本件补 delta）

> 三个母本 skill 在 default 库，本 profile 经 symlink 只读：授权登记流程看 `kanban-decision-gate-dispatch`，
> 崩溃定类看 `kanban-worker-crash-triage-orch`，安全派卡看 `security-domain-delegation`——
> 流程以母本为准，本件只存 orchestrator 亲历实测后母本尚缺的修正条目；改母本条目留给前台 default 会话。

## 一、HumanGate 授权登记修正（母本：kanban-decision-gate-dispatch）

- **store 顶层是 entry 列表不是 dict**：登记前先读一条既往成功 entry 照抄字段全集（含 grant 子块）作模板、只换值——按猜的 schema 重造顶层结构必返工。
- **登记后 revision_mismatch 先查卡态再定动作**：mismatch 且卡已 running（事件有 spawned/worker_bound）= 授权已被消费、派发已成功。登记时指纹是 ready 态，派发后行已变（status 在指纹向量里），事后校验必然 mismatch——这是成功噪声：勿重登记、勿误判登记失败。真需 repin 的情形是卡仍在 ready/blocked 而行被 tick 动过。
- **验证必须带网关侧 HERMES_HOME**：不带 env 的验证进程读到 profile 级 store，报 missing_grant 属验证侧假象，不是登记没写进去。

## 二、同秒多卡 spawn 瞬态崩溃家族（母本：kanban-worker-crash-triage-orch）

- **一次 spawn ≥2 张卡、各崩一张且文本互异**（「无法保存此对话…磁盘/数据库占用」＝会话库写锁竞争；「Kanban owner refused: execution unknown; retained by owner」＝归属仲裁竞争）＝spawn 瞬态竞争家族，一次性故障，dispatcher 自动 retry 即自愈。采证排除硬件级（df、state.db quick_check、lsof——持锁者=网关属正常）后等 retry；同因连败 ≥2 才错峰放行，勿首崩就干预。
- **崩溃重派的进度损失按产物时间线判，不按崩溃次数估**：workspace 为持久 dir 时新 run 续写同目录，证据文件 mtime 连续＝进度未断。心跳停更但产物仍在新增＝长工具调用在途非卡死（母本三信号同族，产物面最硬）。
- **重派/裁决重发型卡先实测现状再写事实基线**：归档卡 body 里的系统状态断言可能已被并行工作线改写（典型：旧「空桶态」卡重发时目标湖仓已被另一条重建线填回非空基线）——新执行卡的背景事实必须当下实测（服务健康数/对象计数/引用旧卡的终态直查），不照抄归档卡；基线过期的执行卡会派出自欺式任务。

## 三、中文主体测绘派卡锚定纪律（母本：security-domain-delegation）

- **主域锚定走 ICP 备案镜像，不走品牌英译名**：中文主体（尤其金融/持牌机构）的运营主域常与英译名域无关——先备案镜像反查主体全称拿备案号清单（-1/-2 后缀即名下域名），再 whois 注册人全称逐域确权；英译名族无确权一律存疑。归因红线：注册人隐藏＋与已知抢注人相邻秒注册＝不采信，禁按名称相似或注册时序归因。
- **同族不同法人不算复测轮**：子公司/合资公司既往测绘不覆盖母体（独立法人=独立资产面）；复用其证据与配方（scope.yaml/采集脚本/事实锚点），卡按法人主体分立派发并在 body 声明实体边界（覆盖谁/不覆盖谁）。

## 四、拍板窗超时的默认档纪律

T2/T3 卡 `clarify` 决策窗超时未应答时，按「缺的是什么」二分处置，不无限等待也不盲目硬推：
- **缺的是方向裁决、且用户常设指令已授权该动作** → 按推荐档推进。默认档必须做成可逆：动作串行化（波次 parents 门，波间验收回归全绿才放行下一波）、每步带回滚件、回复明示「默认档 + 叫停口令随时有效」。判据：默认档错了，用户一句话就能翻案。
- **缺的是凭据/敏感授权**（凭据缺失、删卷类危险动作、写入未批文件）→ 不可默认造、不可默认做：保守搁置（归档 + 详尽解锁钥匙留痕），用户翻案成本 = 一句话重开。
- 两类共通铁律：超时后推进必须在回复里明示「按什么默认档推进、授权依据是什么、怎么叫停」——无声推进等于替用户做了没授权的决策。

## 六、triage 卡 + 同轮自拆 = auto-decomposer 双派发（1224 实测）

- **triage=true 的重型卡会被 auto-decomposer 抢走分解权**（事件 `created by:auto-decomposer, from_decompose_of:<你的卡>`）：它同秒拆出同型子卡并自动接好 parents 链，下游门全挂它的卡上。orchestrator 同轮又亲手派了自己的 A/B/C = 两套同型卡并行。处置裁决：**保依赖链所系的 auto 卡、停亲手卡**（kanban_block needs_input + 卡内留废弃留痕），因为下游 AND 父门没有 unlink 工具、改挂不了。
- **两条铁律**（防重演）：① 重型卡要不全交给 auto-decomposer（ umbrella 落 triage 后等它拆、你只验收），要不亲手拆就别落 triage（initial 直接 ready），**不要两头都干**；② 亲手派卡与拆卡之间若发现 created_by=auto-decomposer 的同型卡已在跑，先 kanban_show 摸清链再停哪张，禁双写面（同一台账文件）并行。
- **停重复 B 类长卡前先偷它的心跳**：被停卡 heartbeat note 里的中途实测（上游 compare 数/新 tag）是免费交叉印证，steer 给存活卡；同 profile 所有 kanban worker 共享同一 scratch 目录，批次产物文件撞名直接覆盖（对方数据不全）。
- **kanban_block 停的是 run 记录不是进程**：managed_worker 可存活并按 body 继续行动（1224 实测：孤儿存活 16+ 分钟，自行派了 wave-1 三卡 + wave-2 Sage 卡，均带 creator_task_id 指被停卡）。block 后必 `ps -p <worker_pid>` 验证消亡，活着即 kill；孤儿已派产物逐张审计并重新登记授权链（它按 body「用户指令构成放行」口径派卡，结论对但流程越权——block 卡派出的卡视为「来源存疑」，验收时重点看越界面）。

## 十、长跑卡预算放开与 gave_up 重派

- **预算字段与生效时机**：轮次/goal_mode/运行时上限都是 tasks 行字段，**spawn 时读取——改库只影响下一轮，在跑 run 烧的是旧值**。长跑卡（多波传输/长编译/分波派发）建卡时就显式设；不设则轮次走单发默认（实测 ~2 小时烧完）、运行时默认 4 小时。事后放开只是给下一轮的补救，改前先确认没有同卡在飞 run。
- **放开走受制裁写路径**：kanban_db_connect 显式 UPDATE 目标字段，裸 sqlite 被护栏触发器拒写；改完回读该行验证轮次/goal_mode/运行时三值落库再收工。
- **gave_up=重试耗尽不是任务失败定案**：dispatcher 对 crashed 卡的重试熔断线很短（实测 2 次），耗尽后卡转已放弃态并回执「将重试」；这是「环境/预算性死亡」信号——先验尸（crash 文本+断点评论质量）再重派续接，勿按失败建重复卡。
- **重派安全前置写进卡面**：长拷贝类步骤的断点纪律必须写死在卡 body（临时名写入+完成后 rename+续跑前逐字节校验通过才许启用/boot），直写最终文件名被砍=半截文件，重派直接用即损坏盘/损坏产物。

## 五、向用户征求裁决的选项文案纪律

把 A/B/C 选项端给用户前，每个选项必须自带一句**大白话后果说明**（这个选项干了什么、对用户意味着什么），内部机制名（闸口/阈值/锚点倍率/基线窗口等）留在选项括号里或干脆不进文案。用户回「没看懂」= 选项文案用了内部黑话、裁决窗无限拖——机制解释放选项之前用一段话+具体数字讲清（「它做什么、现在误报在哪、每个选项怎么改」），再列选项。报数字时用用户能感知的单位（每天 $0.16、2 小时直播 27 分钟转完），不用模型档位名。

## 八、dependency 停车顺序与 kanban_unblock 缺口（1225 实测）

- **先建 parent 边再 kanban_block(dependency)，顺序反了变 sticky**：`kanban_block(kind=dependency)` 只在「当时存在未完成 parent」时才按依赖停车（落 todo、父 done 自动唤醒）；无 parent 时会被记成 `needs_input` 且 **sticky**（`_has_sticky_block`：最新 block 事件=显式 kanban_block → 只有 kanban_unblock 能解，`recompute_ready` 永不自动提升）。正确顺序：kanban_link(parent→child) → kanban_block(dependency)。事后补边无效，block 事件的 kind 已落账。
- **worker profile 无 kanban_unblock 工具、模块直写被 fence 拦**：kanban_unblock（#28712）不在 kanban worker 的工具面（tool_search 仅见 kanban_schedule）；用 `kanban_db_connect.connect()` 脚本走 `kb.unblock_task` 会被 `HERMES_DELEGATED_CHILD_CONTEXT` fence 以 `PermissionError: delegate_task child contexts cannot mutate Kanban tasks or boards` 拒（看门狗/委派标记对 worker 进程是全 kanban 路径 fence，这是设计不是 bug）。orchestrator 卡住时的可行出口只有：kanban_complete 直收（blocked 有证据可收）、留痕等人工 unblock、或改派新卡。
- **派工卡落板按 ID 直查、查卡必须显式带 board（再实锤 1225/1227）**：kanban_create 显式传 `board=ops`，卡实际落 **platform**（HERMES_KANBAN_BOARD env 覆盖参数），dispatcher 按 assignee 照拾不误。对偶坑在查询侧：kanban_show/kanban_comment 不带 board 参数时按 env 解析目标板，落在别板的卡会报 `task not found`——**报 not found 先换显式 board 重查一轮再下「卡丢了」结论**，别急着补建（补建即双卡）。派后/查前一律按 ID + 显式 board 双参核验。跨板可见性靠卡内 comment 声明，必要时收卡时归档说明。

## 十一、跨板依赖的建卡模式（parents 只认同板）

- **kanban_create 的 parents 跨板即硬拒**：parents=[别板 task_id] 报 `unknown parent task(s)`，不是静默失效——依赖边是板内 JOIN，跨板引用机制上不存在。 sanctioned 模式：下游卡 initial_status=blocked 落本板，body 首行写明上游卡 `board+task_id` 与放行条件（上游 done 且 AC 过验收），上游完成后由 orchestrator kanban_unblock 放行。禁为绕过而建同板占位卡或跨板乱挂 parents。
- **放行链条要留痕到父卡**：编排注记（哪张卡门控哪张、unblock 条件、谁执行）写成父卡 kanban_comment，会话轮换后下任 orchestrator 按注记续接，防门控卡永久滞留 blocked。

## 七、用户批准→unblock 的承接断链（blocked 卡批准放行必做双步）

- **kanban_unblock 不携带批准语义**：blocked(needs_input) 卡 unblock 后 dispatcher 会 spawn 全新 worker，新 worker 的上下文里只有卡 body（body 仍写着「待用户落地/待批准」）——它按 body 重新呈报一次再 block，同一裁决无限轮回。批准→放行的正确顺序是**先 kanban_comment 把批准记录钉上卡、再 unblock**：comment 写明批准原话、覆盖范围（第几项到第几项、是否含卡上后来追加的项）、时间，并明示「下一个承接 worker 直接执行勿再呈报」。新 worker 的 worker_context 会带 comment 线程，承接才不断链。
- **批准范围以卡上当时的清单为准**：卡在批准前被追加过新条目（comment 追加的第 N 项）时，comment 里须显式声明批准覆盖含追加项——否则新 worker 会就追加项再来一轮请示。
- **重放行的卡若再次被 block，先读 events 区分「真请示」还是「承接断链重发」**：重发型的 run summary 与上次几乎一致、且 worker 做过的是「复核清单属实」而非新发现——此时不升级、不重复请示用户，直接补批准 comment + 再 unblock 即可；只有内容实质变化的请示才回到用户。
- **用户极简词批量回执必须先做逐项映射再执行**：用户用一个词批准一个事项（「落地，升，要，要，升，提交」类）时，回复里先把每个词逐一映射到具体卡/动作并消歧——同一个词出现多次必指不同对象（两个「升」=两个不同升级目标），不先映射消歧就执行，后项指错对象=整批复错。映射清单执行完才算批准消费完毕。
- **拦截的卡会被自动授权翻回队列**：crash+重试耗尽回队（或 blocked 卡）可能被自动授权门直接翻回 ready——环境风险拦截（如半更新树/补丁离线期）落 block 后必须回读状态确认仍被拦；靠一次 block 单拦不保险，风险解除前定期复查，放行时机由 orchestrator 掌握不是 dispatcher。
- **吸收/改版类卡 body 必显式写备份要求**：`.bak-<批次名>-<yyyymmdd>` 逐文件先行，不写则靠 worker 自觉——12-24 实测三波吸收卡两波做了、一波没做（AgentTeams 必吸 9 技能改版零备份），惯例靠不住就写成卡面硬条款。

## 九、用户「加速/并行推进」指令的承接（多阶段长卡）

- **收到加速指令把串行执行序改并行流水线，舵以 kanban_comment 落卡面**：只读前置项（清单/manifest/门禁台账）立即先行、不等基建动作；传输类长杆与基建迁移并行重叠（前提=两线不触碰对方数据面）；长杆波内提并发；波次小目录先大目录后排——小波先闭环建台账，对账与呈批提前解锁。
- **外部依赖冒烟由 orchestrator 并行亲手做**：长杆依赖的外部通道（云盘凭据与余量、目标盘空间、工具在位）在派舵同一轮自己验活——凭据失效暴露在开工前省半天；不把「先撞上再报障」留给 worker。
- **并行化只并行可逆段，禁把用户门并行掉**：多阶段长卡先把「格盘级不可逆门」与用户硬条件（如数据面不外迁）标出来写死卡面禁条；前置门（清单先行、不可逆动作前必报）不因加速而跳过。

## 十二、shared/bin 守门脚本的解释器漂移

- **守门脚本报 `FATAL: <模块> 不可用` 先查现役解释器再动手**：terminal 会话 env 会被界面切换重置，`python3` 可能从上轮的可用解释器漂到 hermes installs 的裸 venv（缺 PyYAML 等依赖）——先 `which python3` + `python3 -c "import yaml"` 定位，再换 `/usr/bin/python3`（或 /opt/homebrew/bin/python3）绝对路径重跑同脚本。勿判「脚本坏了」，也勿当场 pip install——装进漂移 venv 是给错误环境添依赖，下次漂到别的 venv 同坑重踩。
- **守门失败不等于守门豁免**：agent-lifecycle-check 类派卡前置脚本解释器修复后必须重跑拿 verdict，rc=0 放行才建卡；不带诊断直接跳过守门建卡 = 派工纪律缺口。
