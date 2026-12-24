---
name: orchestrator-dispatch-lessons
description: "Use when T2/T3 授权放行、拍板窗超时、spawn 崩溃、中文测绘派卡：orch 实测修正。"
version: 1.3.0
metadata:
  hermes:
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

## 五、向用户征求裁决的选项文案纪律

把 A/B/C 选项端给用户前，每个选项必须自带一句**大白话后果说明**（这个选项干了什么、对用户意味着什么），内部机制名（闸口/阈值/锚点倍率/基线窗口等）留在选项括号里或干脆不进文案。用户回「没看懂」= 选项文案用了内部黑话、裁决窗无限拖——机制解释放选项之前用一段话+具体数字讲清（「它做什么、现在误报在哪、每个选项怎么改」），再列选项。报数字时用用户能感知的单位（每天 $0.16、2 小时直播 27 分钟转完），不用模型档位名。
