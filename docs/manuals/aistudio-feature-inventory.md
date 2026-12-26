# AIStudio 前端功能清单：入口、职责与边界

> 面向需要查入口、备课和解释功能边界的用户与讲师。
>
> 原始盘点基线：`16e9155b7`（主干）；此后补充核对基线：`155204afe`（2026-11-30 批）、`4191376c0`（2026-12-02，改进实验一行）；本批行号与内容核对基线：`03b38dc5f9`；版本：AIStudio `1.0.37-overlay`；盘点日期：2026-11-26，补充核对日期：2026-11-30（spec `../superpowers/specs/2026-11-30-docs-manual-sync-simguard-hostfix.md`）、2026-12-04（spec `../superpowers/specs/2026-12-04-docs-manual-refresh.md`）、2026-12-26（spec `../superpowers/specs/2026-12-26-manuals-sync-and-whitepaper-anchors.md`）。
>
> **这是一份静态代码盘点，不等于全部活体验证。**“真写”表示代码会调用写接口、写文件、改 Git、启停进程或修改外部服务，不表示本次已在每种部署上执行成功。矩阵服务、模型供应商、Git 仓、PTY、桌面桥、SSH/Docker、推演数据目录是否可用，需要按目标环境另行验收。空态、离线回退、未接线和本地模拟均按代码原义标注。

## 一、先看总数和计数口径

默认配置指 `config/features.ts` 的出厂值，Web 端且无桌面浏览器桥。路由以真实注册链、上游路由和注入补丁合并后的静态结果为准。

本文引用的 `vendor/` 行号按已提交的基线文件（提交 `03b38dc5f9`，可用 `git show 03b38dc5f9:<路径>` 复核）。`npm run inject` 会把补丁写进这些文件，注入后的工作树行号会偏移，届时请按路径、函数名或组件名检索。`custom/`、`registries/`、`patches/`、`scripts/` 不受注入影响。

| 类别 | 数量 | 计数说明 | 主要证据 |
|---|---:|---|---|
| 默认内容路由 | **84** | 工作总览、项目与执行记录等 19 + 六阶段 6 + SIM 9 + 专题 5 + IDE 1 + 独立 Matrix 2 + 收编设置/Hermes 27 + 未收编上游页 15 | `scripts/regression/route-manifest.ts`；分章数字见第二至九章 |
| 重定向 | **44** | 注入态真实注册链 44 条，含上游的 `/hermes/version-preview`（见第八节说明）、起始页 `/home`（补丁 838 改为跳转 `/app`）、pet=false 的 petdex 重定向与全匹配兜底 1 条 | `custom/client/ia2/routes.ts:56-70,140-147`；`patches/297-client-router-cockpit-family-removal.patch:84-86` |
| 默认禁用的公开外链 | **2** | 路由记录存在，默认守卫送回 `/app`，不计入 84 个可用内容页 | `patches/523-client-s3-entries-gates.patch:15-18` |
| 桌面桥条件页 | **2** | 浏览器与下载历史，仅 `hasDesktopBrowserBridge()` 为真时注册，不计入 84 | `vendor/hermes-studio/packages/client/src/router/index.ts:294-305` |
| 六阶段页签 | **37** | ①6、②4、③4、④5、⑤6、⑥12 | `custom/client/ia2/stage-tabs.ts:30-89` |
| 五专题页签 | **32** | 评测 9、技能治理 3、本体 9、流程架构 7、经验台账 4 | 各专题主视图里的页签注册表 |
| IDE 辅助栏页签 | **23** | 编码 3、知识 3、观测 6、协作 4、工具与配置 7 | `custom/client/ide/views/IdeSidePane.vue:66-94` |

**本次注入态实跑结果是 130 条路由、86 页、44 重定向。**86 页的构成是：84 个默认内容页 + 2 个默认被禁的公开外链。起始页 `/home` 是跳转 `/app` 的重定向，不计入页面。桌面桥两页在无桌面桥的环境不注册，不提前计入默认 Web 页面。`route-manifest.ts` 另生成 37 个阶段页签，因此走查态总数为 167。

与上一轮（2026-11-24）相比，页面数由 82 变为 87，原因有三处，都在本轮订正：收编设置那一章多算了一个已不存在的版本预览页（上游 v0.8.28 已删除，现为重定向）；漏收了上游的插件四页与起始页；经验台账页 `/app/expdual` 在 2026-11-12 加入产品时，路由清单生成器没有同步登记，本轮已补上。2026-12-23 起始页 `/home` 由补丁 838 改为跳转 `/app`，页面数变为 86、重定向 44。

项目列表和项目详情两页在这 84 页内；旧 `/hermes/history*` 两页已由补丁退役；全匹配的兜底重定向计入第十一节。计数只取注入态的真实注册链，不把未注入的临时结果当成产品计数。

### 边界标签怎么读

| 标签 | 含义 |
|---|---|
| 真写 | 代码存在真实写接口或副作用；仍需目标环境验证权限与执行结果 |
| 只读 | 页面以查询、投影、导航或本地导出为主，源数据编辑要去另一入口 |
| 模拟/离线 | 数据来自推演、内置场景、本地推导、浏览器存储或明确的离线回退 |
| 外部依赖 | 功能依赖 Matrix、模型、Git、外部进程、桌面桥、SSH/Docker 等 |
| 未接线 | 开关、按钮或声明没有有效运行时消费者，或当前只有占位/提示，不能当成已生效能力 |

---

## 二、工作总览、项目、执行记录、看板、审批与历史：19 个内容路由

| # | 入口与功能 | 实现与边界 |
|---:|---|---|
| 1 | `/app` 工作总览：五步搭建、五阶段交付、空态引导 | 只读配置信号与看板任务，不读推演 run-state；团队/环境部分步骤可显示“未纳入跟踪”。`custom/client/ia2/routes.ts:219-232`；`custom/client/ia2/views/journey/JourneyView.vue:1-75` |
| 2 | `/app/not-found` 诚实 404 | 公共只读页，保留原地址并提供总览/工作台/看板/检索出口。`custom/client/ia2/routes.ts:234-245`；`custom/client/ia2/views/NotFoundView.vue:14-45` |
| 3 | `/app/collab` 三栏工作台 | 会话/房间/循环导航、对象画布、任务与决策；聊天和建房为真写，依赖 Hermes 会话、Matrix 与工作流服务。新建循环向导的第二步要求至少配一种自检：每行一条的自检命令，或一位独立评审（模型、评分标准、最低分）；两者都没有时不能创建，提示“至少配置一种自检或独立评审，空验证不能通过。”，服务端同样返回 400。`custom/client/ia2/routes.ts:267-274`；`custom/client/ia2/views/WorkbenchView.vue:1-17,274-294`；`custom/client/loop/components/LoopCreateWizard.vue:63-72,160-186`；`patches/473-client-locales-rebaseline.patch:6102,6107`；`custom/server/loop/controllers/loop.ts:123-128` |
| 4 | `/app/dash` 工作台概览 | 我的待办、评审闸口、交付进度与异常服务，30 秒轮询；健康节只列拓扑端点明确报了探测失败的服务（一条异常信号），全部健康时不显示健康节；拓扑端点整体探测失败时显示“健康状态暂不可得”，不显示成异常，也不写“全健康”。`custom/client/ia2/routes.ts:275-282`；`custom/client/ia2/views/WorkbenchView.vue:119-178` |
| 5 | `/app/s/chat` 新 Hermes 会话画布 | 真写会话与模型调用，嵌入态隐藏重复会话侧栏。`custom/client/ia2/routes.ts:283-291`；`vendor/hermes-studio/packages/client/src/views/hermes/ChatView.vue:39-47,110-134`；`patches/506-client-chatview-standalone-embed.patch:5-22` |
| 6 | `/app/s/chat/:sessionId` 指定 Hermes 会话 | 按 `sessionId` 加载会话，支持 `profile` 与消息定位；外部模型/会话库依赖。`custom/client/ia2/routes.ts:292-297`；`vendor/hermes-studio/packages/client/src/views/hermes/ChatView.vue:24-37,80-99` |
| 7 | `/app/s/room/:roomId` Matrix 房间画布 | 房间消息读写、任务流解析，依赖 Matrix 凭据与 homeserver。`custom/client/ia2/routes.ts:298-303`；`custom/client/ia2/views/WorkbenchView.vue:276-294,336-356` |
| 8 | `/app/s/group/:roomId` Hermes 群聊房间 | 群消息与多智能体协作真写；无 `roomId` 时上游群聊列表会规范到真实房间。`custom/client/ia2/routes.ts:304-313`；`vendor/hermes-studio/packages/client/src/views/hermes/GroupChatView.vue:39-58,60-83` |
| 9 | `/app/l/:loopId` Legacy Loop 薄详情 | **只读** cron/自治/预算/停止条件与最新运行；写操作去运行详情或看板，禁止拿 Loop ID 查 Workflow Run API。`custom/client/ia2/routes.ts:314-323`；`custom/client/ia2/views/LegacyLoopView.vue:1-7,37-55` |
| 10 | `/app/board` 全量看板 | 四个本地页签：看板、任务协同、协作与知识、交付效能。日常卡建改/批量操作是真写；推演卡只读并回推演区。“协作与知识”里的五流断点诊断读看板库的五条信号（台账建档、在途过载、未指派任务、打回滞留、打回跟进）自 2026-11-28 起在库打不开或一个库都没找到时整体给“未知”并写明原因——没有库不等于没有任务，不再显示成“均有台账档”“无过载”。该页签另挂只读区块「代码知识事实层」「AI 仓库健康」「规则矩阵」，以及真写区块「团队上下文共享与知识编译」：条目个人默认私有、显式“共享到团队”与“撤回共享”，可“执行编译”（编译只读团队共享源，默认不改派单与审批行为），超管可生成约定候选卡（默认停用，去约束卡面板审阅启用后才进派单简报）；冷启动盘点仅预演，不写个人记忆库、共享池或目录。任务抽屉对根任务卡另有一块“业务结果”面板（设 `OUTCOME_WORKBENCH=1` 才出现）：结果合同的创建、状态迁移、度量与结算、对照投影；2026-12-02 起多了三样。**结算走两段式联签**：责任人的结算请求只落提案并返回 202（合同不动、不出结算），验证责任人以本人登录身份联签后才入账——只认服务端身份，请求体里带任何名字都不算；落账前重跑全部校验与运营就绪门。**场景准入小节**：合同关联了 BPA 三级场景时，只读显示该节点的签署状态，并提供跳到 `/app/bpa?tab=admission&node=<节点编号>` 的按钮；创建合同时可“关联 BPA 场景（L3，可选）”，选场景后可“加入 KPI 草稿”，草稿经人确认才成为可编辑度量。**跨团队服务链接**：请求方把一个任务交给另一个执行域的执行单元，服务类型六选一（开发交付、架构评审、故障分析、平台变更、安全评审、其他），验收陈述至少一条，可填响应期限；状态四态（待专业复核、专业已复核、业务已接受、已取消），任务有新交付后旧签名标“签署已过期”，过了期限标“已逾期”，接受后任务重开显示“业务接受已失效，需重新接受”；专业复核要责任卡上的主责任人与复核人各签一次且不能是同一人，业务接受只由结果负责人签，取消要填至少 10 字理由；候选（创建表单里的任务、执行域、执行单元）只有结果的负责人或验证责任人能读，其他人得到 403；链接列表任何登录用户都能读，负责人与验证责任人看到全量，其他人看到脱敏档（不显示验收陈述与取消理由，状态、签名、取消时间与取消人保留）。看板库读不到时列表接口整体返回 503，面板如实提示、不渲染成“无链接”。`custom/client/ia2/routes.ts:324-329`；`custom/client/ia2/views/TasksView.vue:56-77,184-207`；`custom/client/kanban/views/SwarmKanbanView.vue:32-47,184-198`；`custom/server/governance/governance-analytics.ts:122-135`；`custom/client/kanban/components/KanbanTaskDrawer.vue:703-713`；`custom/client/kanban/components/OutcomeSection.vue:693-700,710-734,1021-1050`；`custom/client/kanban/components/OutcomeServiceLinksSection.vue:34-46,318-326,343-357,463-503`；`custom/server/outcome/outcome-controller.ts:821,1812-1827,1834-1880,1996-2028,2038-2130,2163-2215,2246-2290`；`custom/client/ia2/views/gov/GovOrgKnowledgeView.vue:38-55`；`custom/client/governance/components/ContextShareSection.vue`；`custom/server/contextshare/context-share-controller.ts:103-625` |
| 11 | `/app/inbox` 审批收件箱 | 人工介入、命令/评审待审与历史，批准/打回是真写并留痕；10 秒轮询。另有“等授权”看板卡，把等待授权的申请集中成卡展示，源缺席时如实显示不造数。`custom/client/ia2/routes.ts:330-335`；`custom/client/ia2/views/InboxView.vue:27-44`；`custom/client/ia2/components/inbox/GatekeeperSection.vue:78-150,352-356` |
| 12 | `/app/history` Hermes 会话历史 | 历史检索、阅读、导入、置顶、删除与取消归档；除检索与阅读外都是真写，依赖会话库和 profile 权限。本页没有“归档”动作，只有“取消归档”。`custom/client/ia2/routes.ts:506-511`；`vendor/hermes-studio/packages/client/src/views/hermes/HistoryView.vue:28-29,91-118,142-155,795-803` |
| 13 | `/app/history/session/:sessionId` 指定历史会话 | 同上，深链加载指定会话和分页消息。`custom/client/ia2/routes.ts:512-516`；`vendor/hermes-studio/packages/client/src/views/hermes/HistoryView.vue:37-61,91-118,248-319,321-347` |
| 14 | `/app/agent` 全局智能体新会话 | 全局智能体对话真写，模型与 profile 依赖。`custom/client/ia2/routes.ts:517-521`；`vendor/hermes-studio/packages/client/src/views/hermes/GlobalAgentView.vue:43-81` |
| 15 | `/app/agent/session/:sessionId` 指定全局智能体会话 | 指定会话加载/切换；不存在时回全局智能体列表。`custom/client/ia2/routes.ts:522-526`；`vendor/hermes-studio/packages/client/src/views/hermes/GlobalAgentView.vue:28-41,65-81` |
| 16 | `/app/records` 执行记录列表 | 统一查询编码 CLI 与 delegate 留痕，支持类型/结果/agent/task 筛选和分页；**只读旁路观测**，索引保留近 14 天，被拒绝的尝试也在列。`custom/client/ia2/routes.ts:491-498`；`custom/client/ia2/views/records/RecordsListView.vue:18-89,92-99` |
| 17 | `/app/records/:kind/:id` 执行记录详情 | `delegate` 按 taskId 读结果与日志尾部，`coding-run` 按 sessionId 读会话、usage 和变更；**只读**，索引或详情被裁剪时明确缺席。`custom/client/ia2/routes.ts:499-505`；`custom/client/ia2/views/records/RecordDetailView.vue:23-67,130-160` |
| 18 | `/app/projects` 项目工作流列表 | 聚合项目状态与任务分布；暂停、恢复、完成是真写，完成有未终结任务时需显式理由覆盖；暂停先弹确认框、可填原因，被拒的控制尝试记进项目时间线。`custom/client/projects/index.ts:10-29`；`custom/client/projects/views/ProjectsView.vue:28-56,78-160`；`custom/client/projects/components/ProjectPauseDialog.vue:1-70` |
| 19 | `/app/projects/:id` 项目工作流详情 | 读取统计、未终结任务、时间线和任务拓扑，暂停/恢复/完成与列表同权；拓扑品牌 HTML 经 CSP 与 sandbox 展示，失败回退 Mermaid 源；时间线列出被拒的控制尝试。`custom/client/projects/index.ts:17-29`；`custom/client/projects/views/ProjectDetailView.vue:31-124,149-202,240-243` |

**projects 与 records 不是同一类页面。**projects 面向项目生命周期和任务聚合，允许受控写操作；records 面向编码运行与委托执行的只读留痕，不提供项目完成或执行重跑按钮。二者路由、API 和完成判据分别验收。

**看板本地四签不计入六阶段 37 签。**它们属于 `/app/board` 组件内部状态，证据是 `custom/client/ia2/views/TasksView.vue:56-77`。同理，SIM 四签和专题 32 签单独计数，不混入阶段页签。

---

## 三、六阶段：6 个内容路由、37 个页签

六条路由都复用 `StageShell`，页签经 `?tab=` 深链；未知键回退默认签，②的旧 `launch` 键回落 `preflight`。实现见 `custom/client/ia2/views/stage/StageShell.vue:30-38,76-89,127-172` 和 `custom/client/ia2/stage-tabs.ts:117-148`。

| 阶段 | 路由 | 默认签 | 注册位置 |
|---|---|---|---|
| ①搭建 | `/app/stage/setup` | `steps` 五步进度 | `custom/client/ia2/routes.ts:256-261`；`custom/client/ia2/stage-tabs.ts:31-38` |
| ②需求 | `/app/stage/reqs` | `reqs` 需求与冻结 | `custom/client/ia2/routes.ts:262`；`custom/client/ia2/stage-tabs.ts:39-44` |
| ③分析设计 | `/app/stage/design` | `tasks` 任务分解 | `custom/client/ia2/routes.ts:263`；`custom/client/ia2/stage-tabs.ts:45-50` |
| ④开发 | `/app/stage/build` | `today` 今日工作 | `custom/client/ia2/routes.ts:264`；`custom/client/ia2/stage-tabs.ts:51-57` |
| ⑤验收 | `/app/stage/accept` | `overview` 验收总览 | `custom/client/ia2/routes.ts:265`；`custom/client/ia2/stage-tabs.ts:58-65` |
| ⑥治理 | `/app/stage/govern` | `clearance` 遗留项清算 | `custom/client/ia2/routes.ts:266`；`custom/client/ia2/stage-tabs.ts:66-88` |

### ①搭建：6 签

| 页签 | 能做什么 | 实现与边界 |
|---|---|---|
| `steps` 五步进度 | 组织→账号→团队→环境资产→智能体的状态和下一步 | 只读真实配置信号；团队/环境没有完整日常信号时不计伪进度。`custom/client/ia2/stage-tabs.ts:32`；`custom/client/ia2/views/stage/StageSetupSteps.vue:1-41` |
| `org` 组织 | 维护账号、角色、汇报线、团队、Matrix 绑定；离职移交/停用/审计 | **真写治理仓和 Synapse**；`super_admin` 才能调用管理维护端点，另需 Synapse 管理 token。admin 行变更要双人会签或紧急通道。`custom/client/ia2/components/gov/OrgEditor.vue:1-3,43-101`；`custom/server/governance/governance-controller.ts:578-618` |
| `accounts` 账号 | 直建/邀请人类与 AI 助理账号，维护 roster | 真写，双闸为登录 `super_admin` + Synapse 管理 token；邀请口令只回一次、不落盘。`custom/client/ia2/views/AccountAdminView.vue:1-28,78-99`；`custom/server/governance/governance-controller.ts:688-721` |
| `teams` 团队 | 注册房、团队自声明、领导邀请、值守分派、派发列表 | 真写 Matrix 状态事件；普通成员写自声明，领导由 leaders 状态判定后显示管理面，依赖 Matrix 在线。`custom/client/matrix-teams/views/TeamsManagePanel.vue:38-92,158-204`；`custom/client/matrix-teams/stores/team-registry.ts:50-67,153-174,234-266` |
| `assets` 环境与资产 | 三段自上而下：密钥轮换台账；“能力与规则”页（页面标题；在“应用资产与规则”一段里内嵌十块：能力台账、状态-事件本体、决策规则闸、运行态、工具策略、Agent 身份与委托链、**执行单元责任台账**、人署名记录、自治阶梯、主动性两轴）；模型服务商 | 真写配置和治理仓；密钥只存环境变量名。模型目录保存可写穿 IDE 引擎，装载失败禁止空目录覆盖。**执行单元责任台账**（2026-11-27 批扩）每个 AI 执行单元一行：阶段、单元类型（助手型/顶岗型）、风险档（一级可独立执行、二级复核后生效、三级只提供线索和建议；顶岗型不得低于二级）、协作等级（1 人操作至 5 AI 管理循环）、结果责任人、复核人、缺口；责任卡编辑时显示“扩权就绪度”五项（净贡献核算、纠错通道、裁量保障、可靠性检验、用例维护，只记录不评分，净贡献今天恒为“未知”）；变更扩大了范围且五项未全就绪时，迁移表单出现豁免理由框，由当前登录人署名；顶岗型复核人必填且不得与主责任人同一人；未登录（单机）须设 `AISTUDIO_LOCAL_OPERATOR`。判定全在服务端，界面如实显示缺口。**实时会话台账**（2026-12-02 批二）在“运行态”块里：hermes 与 zcode 会话、父子关系、看板阻塞、进程资源、观测信号六路只读聚合，10 秒轮询、页面隐藏时暂停；hermes 行可跳到 IDE 会话，zcode 行不做链接；某路源缺席如实标 `available:false`，不填 0。`custom/client/ia2/views/stage/StageAssetsPanel.vue:13-21`；`custom/client/ia2/stage-tabs.ts:36`；`custom/client/ia2/i18n-gov-tabs.ts:14`；`custom/client/ia2/views/gov/GovRegistryRulesView.vue:32-41`；`custom/client/governance/components/WorkUnitLedgerSection.vue:14-26,391,420-455,490`；`custom/client/ia2/components/gov/GovModelProvidersSection.vue:1-5,73-119`；`custom/client/governance/components/RuntimeSection.vue:289`；`custom/client/governance/components/LiveSessionsSection.vue:1-12,23`；`custom/server/livesessions/collect.ts` |
| `agents` 智能体 | 档案列表、网关/运行时重启、模型绑定 | 真写 profile 配置与进程操作，重启后生效；普通账号只看到自己的授权 profile。档案环境变量可在面板编辑保存（真写，保存后按档案装载节奏生效），并支持按版本回滚。`custom/client/ia2/views/agents/AgentsView.vue:1-5,23-71,74-111`；`custom/client/ia2/views/agents/ProfileEnvPanel.vue:116-160,167-210`；`custom/server/services/hermes/profile-access.ts:16-27` |

### ②需求：4 签

| 页签 | 能做什么 | 实现与边界 |
|---|---|---|
| `reqs` 需求与冻结 | 看待分类、待办、可进入分析的任务和下一步 | 只读看板，启动推演是跨区入口，不把推演进度混进日常需求。`custom/client/ia2/views/stage/StageRequirementsOverview.vue:1-27` |
| `docs` 文档评审 | 治理工件全文、评审裁决、组织/应用资产维护 | 读写混合；工件保存即本地 Git 提交，分支证据件只读，工件编辑仅 `super_admin`。`custom/client/ia2/views/gov/GovDocsReviewView.vue:1-7,49-89,225-253`；`custom/server/governance/governance-controller.ts:247-284` |
| `g1` 质量门 G1 | G1 修复单、派修、复审、通过或有理由豁免 | 真写状态机，只展示合法迁移，没有“绕过质量门”按钮。`custom/client/ia2/stage-tabs.ts:42`；`custom/client/ia2/views/gov/GateRepairsPanel.vue:1-6,70-83,122-144` |
| `preflight` 启动准备 | 核对需求全分类、至少一张可分析卡、G1 无未结修复 | 只读检查，启动/续跑去推演编排；读取失败要人工复核，不能当作通过。`custom/client/ia2/views/stage/StagePreflight.vue:1-4,25-63` |

### ③分析设计：4 签

| 页签 | 能做什么 | 实现与边界 |
|---|---|---|
| `tasks` 任务分解 | 本阶段任务看板、拆解、依赖与流转 | 日常卡真写；复用全量看板并按阶段状态过滤，推演卡只读。`custom/client/ia2/stage-tabs.ts:46`；`custom/client/ia2/views/stage/StageShell.vue:164-172,222-230` |
| `analysis` G2 系统分析 | G2 设计工件和评审裁决 | 工件读写与评审真写；`scope=g2` 不重复显示组织/资产表单，编辑回①。`custom/client/ia2/stage-tabs.ts:47`；`custom/client/ia2/views/gov/GovDocsReviewView.vue:29-31,98-102,242-253` |
| `g2` 质量门 G2 | G2 修复单闭环 | 真写合法状态迁移和豁免理由。`custom/client/ia2/stage-tabs.ts:48`；`custom/client/ia2/views/gov/GateRepairsPanel.vue:29-37,108-144` |
| `schedule` 排期 | 查看 `scheduled` 任务并打开原卡 | 本签只读，排期变更去看板，没有伪造的独立日期表单。`custom/client/ia2/views/stage/StageSchedulePanel.vue:1-18,21-51` |

### ④开发：5 签

| 页签 | 能做什么 | 实现与边界 |
|---|---|---|
| `today` 今日工作 | 我的/阻塞/评审任务与待我裁决 | 只读聚合，任务行开原卡，审批行进收件箱。`custom/client/ia2/views/stage/StageDevToday.vue:1-23,36-66` |
| `board` 看板 | 本阶段开发卡的流转与批量操作 | 日常卡真写、阶段过滤；推演卡跨区只读。`custom/client/ia2/stage-tabs.ts:53`；`custom/client/kanban/views/SwarmKanbanView.vue:184-211` |
| `approvals` 审批待办 | 介入/清偿 + 命令/评审审批及历史 | 真写审批决策，汇总缺失显示“未知”而非 0。`custom/client/ia2/views/stage/StageDevApprovals.vue:1-26,43-62` |
| `risk` 风险与交接 | 磁盘容量水位灯；页签名里的“交接”目前没有内容（面板只渲染容量灯，注释提到的交接类型说明没有实现） | 只读集群巡检的磁盘越阈异常；无异常不显示，巡检端点缺席时提示“容量水位暂没有数据”。`custom/client/ia2/views/stage/StageRiskPanel.vue:1-14`；`custom/client/ia2/views/gov/CapacityLampBanner.vue:16-50` |
| `quality` 质量与测试 | G3/G4 修复单与复审 | 真写 G3/G4 状态迁移，按双门过滤。`custom/client/ia2/stage-tabs.ts:56`；`custom/client/ia2/views/gov/GateRepairsPanel.vue:17-37` |

### ⑤验收：6 签

| 页签 | 能做什么 | 实现与边界 |
|---|---|---|
| `overview` 验收总览 | 评审、完成、受阻任务和四个验收入口 | 只读日常任务，无推演运行也能验收。`custom/client/ia2/views/stage/StageAcceptanceOverview.vue:1-29` |
| `trace` 需求追溯 | 验收标准、执行结果、人工判定对账 | 日常源只读，原卡可编辑；推演 AC 判定链是折叠的只读参照。`custom/client/ia2/views/stage/DailyTracePanel.vue:1-29,42-56` |
| `delivery` 交付健康 | 分支、工作区、结果缺项与容量 | 只读日常任务及推演参照，缺分支/完成无结果直接标出。`custom/client/ia2/views/stage/DailyDeliveryPanel.vue:1-31,41-71` |
| `uat` UAT 待判 | 所有 `review` 任务，打开原卡或审批 | 列表只读，判定写操作在原卡/审批系统完成，不写推演台账。`custom/client/ia2/views/stage/DailyUatPanel.vue:1-25,36-45` |
| `g5` G5 审批 | 发布类审批和发布前任务检查 | 发布审批真写；服务端只许 `super_admin` 或 `release` 角色批准/打回/发布，普通登录用户可提交。`custom/client/ia2/views/stage/DailyG5Panel.vue:1-24,26-48`；`custom/server/governance/lifecycle/release-state.ts:181-192` |
| `cases` 交付案例 | 建案例、P1-P6/G1-G6 灯、证据、同步 QGate | 真写 Matrix 案例房与判定事件，依赖 Matrix 和中央仓；QGate 无记录时如实提示。`custom/client/matrix-teams/views/DeliveryCasesView.vue:17-82,119-200` |

### ⑥治理：12 签

| 页签 | 能做什么 | 实现与边界 |
|---|---|---|
| `clearance` 遗留项清算 | 按目标登记根治 PR 或有理由豁免，查看开轮放行灯 | 真写处置台账；豁免理由必填，未清时阻止新运行。`custom/client/ia2/views/gov/ClearancePanel.vue:1-10,46-70,128-159` |
| `issues` 问题清单 | 本轮 ISSUE 与 DISP 联合处置率 | **只读单轮账本**，不是组织级跨轮总账。`custom/client/ia2/views/gov/GovIssuesPanel.vue:1-5,20-45` |
| `posture` 治理姿态 | 生效姿态、审计链、MCP 漂移、紧急停止 | 读取真值；可重置 MCP 基线。STOP-ALL 是合作式中止而非进程强杀，停后仍运行会标红。本页另挂四个只读区块：自治阶梯、判断权地图（按执法顺序列每类判断由谁拍板、边界与上报，取自现有配置、不另设配置）、判断负载（含风暴候选会话）、需求自主完成率（人工介入次数两种口径并排、不合成一个数）。`custom/client/ia2/views/gov/GovPostureView.vue:1-26`；`custom/client/governance/components/EmergencyStopSection.vue:1-5,24-42`；`custom/client/governance/components/DecisionRightsSection.vue`；`custom/client/governance/components/RequirementAutonomySection.vue` |
| `secAudit` 安全审计 | 覆盖账本、候选、三态裁决、独立复核、报告 | 真写项目/发现/裁决；自证拒绝，confirmed 要完整追踪链与有界观察。`custom/client/ia2/views/gov/SecAuditPanel.vue:1-10,69-137` |
| `audit` 审计与变更 | 四源审计、PROV-O、变更单、冻结窗口、事故/事件流 | 审计查询只读；变更草拟/提交/决议/实施和冻结窗口为真写，冻结冲突不能静默绕过。`custom/client/ia2/views/gov/GovAuditChangeView.vue:1-12`；`custom/client/governance/components/ChangeGovernanceSection.vue:1-18,130-180` |
| `trust` 长程可信 | 主张审计、双准入、完整性栅栏、断点核对 | 真写检查案件与审计事件；页面不能直接改完成态，准入由服务端证据判定。`custom/client/ia2/views/gov/LongHorizonTrustPanel.vue:1-16,106-211` |
| `reviewGov` 评审治理 | 风险分档、熔断、发现项、审批、夜间扫描、合并 | 真写案例和治理动作；PR 导入不主动回写 GitHub/GitLab。`custom/client/ia2/views/gov/ReviewGovPanel.vue:1-15,51-62,130-281` |
| `improve` 改进实验 | 提案、探测、组合、晋级、回滚、经验库、后继轨迹；2026-11-26、27 两批加：审阅结论（置信档四档、评估条件是否可比、支撑读数、限制）、逐题对比与失败根因、驳回与回滚的“原因归属”；2026-11-30 合入的一批加：评测前预测与预测核对、审阅结论里的逐题读数（平均提升、新伤害）、经验库的评估来源 | 真写实验记录；**本页不跑模型**，探测只认 Eval Studio 真实运行，缺证据不放行。**审阅结论只披露、不参与通过与否的判定**：置信档分未知、不足、有限、充分（没有已记录探测是未知；评估条件有变更、质量判定未知或采样不足是不足；噪声未标定、未绑定留出、批准人与提出人同一人等任一限制是有限；没有限制才是充分）；成本或耗时相对基线下降写进支撑读数，耗时上升写进限制。**原因归属三值**（提案自身、外部环境、判不清），表单默认“提案自身”：只有它会进起草器的禁止重提清单，“外部环境”表示假设没有被证伪。失败根因取首样本未通过的题逐题归类，起草器只拿到类别与数量、不拿题号。树候选不得写入三个只建议面的领地（档案配置 `config.yaml`、共享约束策略、共享工具指导文件、档案下 `subagents` 目录），回滚恢复不受此限。**评测前预测**：草稿提案的“提交 / 批准 / 探测 / 组合 / 晋级”折叠区里有一行“评测前预测（可选）”，填预计修好的题号（逗号分隔）和一句“预计改善什么”，旁边列出基线未通过的题号样例。提交即锁定，之后不可改；题号必须在提案基线所用的评测集里，基线首样本本来就能过的题也会被拒；不填则与以前一致。锁定后换基线同样校验：新基线的评测集须包含全部预测题号，且这些题在新基线首样本里仍然不过，否则返回 400（换基线不能架空预测）。提案卡显示“评测前预测：预计修好 N 题”。**预测核对**：记录探测后，候选下方显示“预测核对：命中 N 题 · 没修到 N 题 · 没预计到却修好 N 题”，没法核对的题不算任何一组。**逐题读数**：审阅结论多一行“逐题对比 N 题（只看首样本）：修好 X 题，弄坏 Y 题；平均提升 …，新伤害 …”。平均提升＝（修好题数−弄坏题数）÷对比题数，新伤害＝弄坏题数÷对比题数，单位都是个百分点。弄坏了题记在“限制”里，没弄坏记在“支撑读数”里。逐题读数与预测核对都不改变置信档，也不改变晋级是否通过。**起草器**另拿到同面探测的“弄坏”“没解决”两张清单（按失败根因计数，只有类别与数量）；出现过既修好又弄坏的候选时，起草器会收到“优先给规则加触发前置条件”的提示。**经验库的评估来源**：每条经验后显示“评估来源：试卷 <指纹前 8 位>（版本 N）· 裁判 <模型 · 后端>”，没有记录裁判时写“裁判未记录”；起草器读经验时会标注它与现役冠军的评估条件相同、条件已变，还是某项没有指纹没法比。**提案直达定位**（2026-12-02）：改进页地址带 `?proposal=<提案编号>` 打开时，页面滚动到该提案卡并高亮，顶部提示“已定位摩擦改进提案 <编号>”。`custom/client/ia2/views/gov/HarnessImprovePanel.vue:251-256,270,316-318,367-369,448-453,469-472,547-550,690,805`；`custom/client/ia2/views/gov/harness-improve-panel.ts:243-302`；`custom/client/governance/improve-i18n.ts:372,650-672`；`custom/server/harness/workbench/loop-review.ts:20-53`；`custom/server/harness/workbench/service.ts:348-364,632-641,751-759`；`custom/server/harness/workbench/surface-registry.ts` |
| `metrics` 度量检查 | 自上而下五段：容量灯；六门/六域健康；AI 产出质量；评测运营；**研发效能区**（界面标题；旧称 Harness 工作台。代码渲染 18 个分区：度量纪律、能力供需、六问完成判据、运行时效率机制、统一能力目录、域上下文就绪度、六类成本账、AI 虚拟损益表、L1-L5 成熟度自检、FDE 能力成熟度内部自评、八工程原语对账、四层评估读模型、九层运行体检、AI Native 评分卡、观测信号与漂移告警、运行运维面、RSI 分级自检、RSI 生命周期审计。分区名与界面标题逐个相同（标题出处 `custom/client/governance/i18n.ts:21,45,71,81,90,106,125,143,169,175`）。FDE 能力成熟度内部自评（下文简称 FDE 内部自评）默认隐藏，服务端开了 `FDE_SELF_ASSESSMENT=1` 才出现。实时会话台账不在这里，在①搭建“环境与资产”的“能力与规则”页） | 以只读聚合为主；可显式运行六域体检并留痕，不能把历史台账当成本轮新结果。**读数不造假（2026-11-28 批）**：九层体检把“机制在、只是窗口内没发生事件”的检查项判“无法评估”、不计入分数的分母并单列清单，整层无可评估项时显示“—”；虚拟损益表用量库缺席时成本显示“—”而不是 0；评分卡的“权限最小化”“权限不过宽”两项按治理姿态读数判定，不再写死；执法总闸的读数在执法门、治理姿态、九层体检三处同源（部署侧锁定优先，其次环境变量显式为 0 才关，否则默认开）；能力供需里的人机团队成功率按“同时含人与 Agent 成员、已结算且结论为达成的团队数 ÷ 同口径已结算团队数”计算，样本不足 2 支或结果工作台未启用时如实标不可用。2026-12-02 起另加三样。**域上下文就绪度**卡片按域登记表逐域给结论，看入口、知识、技能三轴的指针是否可达，每轴四态（就绪、部分、缺失、未验证）；登记表缺席或不是合法 YAML 时整体 `available:false` 并列出问题，不造空域，也不评内容质量。**资产复用证据**在能力供需卡片里，按资产列合格、系统召回、采用记录、效果、证据缺口；经验库、组件库、效果、采用四路源各自标“在位”或“不可用”，逐资产呈现、不做跨资产汇总。**FDE 内部自评**面板按 5 域 18 项逐项填证据引用并写理由，等级只申报、不输出汇总评分，提交的自评追加到人署名判断账并按提交编号去重。能力供需里原叫“能力复用率”的指标改名为“需求标签跨板覆盖”（算法没改，原名说的不是它算的东西）。`custom/client/ia2/views/stage/StageMetricsPanel.vue:11-17`；`custom/client/ia2/views/gov/GovHarnessView.vue:53-70`；`custom/client/governance/components/NineLayersSection.vue:1-6,57-72,139-142`；`custom/client/governance/components/VirtualPnlSection.vue:31-45,77`；`custom/server/harness/ai-native-scorecard.ts:63-114`；`custom/server/capabilitypool/metrics.ts:69-111,148-220`；`custom/client/governance/components/DomainReadinessSection.vue:1-3,66`；`custom/client/governance/components/CapabilitySupplySection.vue:221-257`；`custom/client/governance/components/FdeMaturitySection.vue:242-250`；`custom/client/governance/i18n.ts:21,45,71,81,90,106,125,143,169,175`；`custom/server/harness/harness-controller.ts:153-161`；`custom/server/domain-readiness/domain-readiness.ts:18,266`；`custom/server/capabilitypool/asset-reuse.ts:10,36` |
| （度量检查内）RSI 生命周期段 | 生命周期七阶段覆盖、主张三层证据图 | **只读声明式盘点**：八组要求乘三层的格子各标已检查、部分检查或未评估，公平、隐私等多格为未评估，未评估不是通过。2026-11-20 与 2026-11-26 两批加入。`custom/client/governance/components/RsiLifecycleSection.vue`；`custom/server/harness/rsi-lifecycle.ts` |
| `docs` 文档评审 | 治理工件和评审 | 与②同一实现、无 `g2` 限定，读写边界相同。`custom/client/ia2/stage-tabs.ts:83`；`custom/client/ia2/views/gov/GovDocsReviewView.vue:49-89,242-247` |
| `gateLog` 质量门记录 | 全部六门修复单与历史 | 真写合法状态迁移，空 `gates` 表示全部门。`custom/client/ia2/stage-tabs.ts:84`；`custom/client/ia2/views/stage/StageGatePanel.vue:1-10` |
| `proactivity` 主动性两轴 | 两轴矩阵、执法策略解析态、目标漂移 | **本签只读**，编辑和确认回①环境与资产；`HERMES_PROACTIVITY_ENFORCE` 未开时策略仅呈现不拦截。`custom/client/ia2/stage-tabs.ts:85-87`；`custom/client/governance/components/ProactivitySection.vue:1-9,195-199,216-295` |

⑥仅做展示分组：待处理 2 签、审计与质量 7 签、改进与度量 3 签；分组不改变 `?tab=` 和注册顺序。证据：`custom/client/ia2/stage-tabs.ts:91-115`。

---

## 四、全流程推演 SIM：9 个内容路由

SIM 有导演图运行与 26 步 harness 两套运行体系，不能混用详情或证据口径。壳层四签为兄弟路由，中央重复页签条已退役。`custom/client/ia2/views/sim/SimCenterView.vue:38-88` 明确分流。

| # | 路由与功能 | 实现与边界 |
|---:|---|---|
| 1 | `/app/sim` 导演台：场景规划、图运行、人工闸、26 步总览 | **不是纯模拟。**启动会创建真实看板任务并由代理执行；模块拆解可用判定端，失败时明确回退词表推导。harness 启停会占用/重置 SIM 环境。受控启动的“停止”只发停止信号，页面提示“已发送停止信号；稍后刷新状态”；停止前后的进程残留审计不显示在页面上，要读 `/api/harness/sim-launch/status` 返回的 `lastStopAudit`。`custom/client/ia2/routes.ts:409-418`；`custom/client/ia2/views/sim/DirectorPanel.vue:1-5,130-199,270-318,303-316,516-541` |
| 2 | `/app/sim/supervision` 监督面板 | **只读零写**观察窗、研判、停滞判定、分支实物信号；点行看 journal 原行。导演 run 下显示“不适用”，不静默换详情。`custom/client/ia2/routes.ts:419-423`；`custom/client/ia2/views/sim/SupervisionPanel.vue:1-4,78-99` |
| 3 | `/app/sim/ops` 运行监控 | 四服务拓扑、调度器、空闲工作者、运行活性，只读；探测命令未配置时显示未接入。`custom/client/ia2/routes.ts:424-428`；`custom/client/ia2/views/sim/OpsPanel.vue:1-5,62-111` |
| 4 | `/app/sim/evidence` 证据库 | 锚反查、截图、遗留台账、完整报告，只读；图片走授权 Blob，缺目录/缺帧不造证据。`custom/client/ia2/routes.ts:429-433`；`custom/client/ia2/views/sim/EvidencePanel.vue:1-6,43-67,192-260` |
| 5 | `/app/sim/director/:runId` 导演运行详情 | 图事件流、节点、人工闸，批准/打回为真写；26 步 harness 不使用此详情。`custom/client/ia2/routes.ts:434-441`；`custom/client/ia2/views/sim/DirectorRunDetail.vue:1-17,71-81` |
| 6 | `/app/sim/settings` 推演设置 | 姿态、观察窗、清偿策略、审批升级超时真写；值域由服务端裁决，显示回传有效值。`custom/client/ia2/routes.ts:452-457`；`custom/client/ia2/views/sim/SimSettingsView.vue:1-10,43-60` |
| 7 | `/app/sim/orchestration` 运行编排 | 图运行清单只读，场景规格画布编辑真写；启动/续跑/人工闸回导演台。`custom/client/ia2/routes.ts:458-463`；`custom/client/ia2/views/sim/SimOrchestrationView.vue:1-10,27-57` |
| 8 | `/app/sim/map` 业务地图 | 需求×本体/板级图谱/FIBO/spec/模块五层；图谱只读，节点标注真写并经 WebSocket 协同，最后写胜出。`custom/client/ia2/routes.ts:464-470`；`custom/client/ia2/views/sim/BusinessMapView.vue:1-16,98-131,234-287` |
| 9 | `/app/runs/:runId` 图运行详情/回放 | 只读图与时间轴回放、检查器、JSON 导出；完成 run 可沉淀模板并登记治理仓，属于真写。节点检查器可对已完成节点发起重跑（真写）；检查点带代码位置，回放时能看到出错节点对应的文件与行。`/app/runs` 列表页仍退役。`custom/client/ia2/routes.ts:482-490`；`custom/client/loop/runcenter/views/RunDetailView.vue:1-7,99-148`；`custom/client/loop/runcenter/components/NodeInspector.vue:99-119` |

---

## 五、五个专题：5 个内容路由、32 个页签

五路由始终注册，开关只控制导航与内容是否显示“未启用”；它们不关闭服务端能力或端点。统一壳实现：`custom/client/ia2/views/IaFeatureShell.vue:1-33`；注册口径：`registries/client/bootstrap.ts:51-77`。

### 5.1 Eval Studio 评测：`/app/eval`，9 签

路由：`custom/client/eval/index.ts:8-16`。

| 页签 | 能做什么 | 实现与边界 |
|---|---|---|
| `sets` 评测集 | 建集、密封、导出、留出题库、红队种子与变体 | 真写评测库；密封题内容永不出库，只回聚合，导出失败不伪装。`custom/client/eval/views/EvalView.vue:76-156`；`custom/client/eval/components/HeldOutPanel.vue:1-4,44-82` |
| `runs` 运行记录 | 发起回放、A/B 对比、报告、人工仲裁、失败回流与复评 | 真写运行和裁决；可按来源证据复现，密封集禁止借 origin 探测。发起运行可填成果合同 ID，把运行绑定到结果合同；报告含执行摘要、成果合同与模型证据标识和分数波动说明；A/B 对比给出成本差与经济性结论；判官终审默认关闭（未配 `EVAL_JUDGE_ARBITER_MODEL` 时同名判官按未配置处理，不启用终审）。`custom/client/eval/views/EvalView.vue:168-235,170-203,401-402,513-523`；`custom/client/eval/components/EvalReportPanel.vue:27-37,83-180,288-293,553-560` |
| `metrics` 指标治理 | 指标→动作、消费证据、能力覆盖、行为信号 | 只读指标台账，能识别未接线和装饰性指标；行为信号不可用不阻断。`custom/client/eval/components/MetricRegistryPanel.vue:1-4,35-49,108-167` |
| `redteam` 安全红队 | 确定性变异、进化、逃逸率/误报、历史 | **离线规则检测**并真写运行记录；S0 与 ToolResultGuard 同源，S1 是否接线单独显示。`custom/client/eval/components/RedteamPanel.vue:1-4,29-77,112-138` |
| `oracle` UI Oracle | 建 UI 用例，比较预测变化与真实 DOM/像素变化 | 真写用例并操作目标浏览器；外部目标 URL 和可选视觉判定依赖运行环境，离线状态明示。`custom/client/eval/components/EvalOraclePanel.vue:15-33,61-108` |
| `advice` 优化建议 | 烧钱会话、慢阶段、门禁错误、交付瀑布 | 只读分析，数据源可用性逐项展示，无数据不造 Top-N。`custom/client/eval/components/EvalAdvicePanel.vue:1-4,21-54,70-121` |
| `flywheel` 数据飞轮 | 转化漏斗、根因、退化门、变体扩产、合入门、Few-shot | 读数与真实写变体/试算；合入门是回放评估，不是直接合并生产代码。`custom/client/eval/components/FlywheelPanel.vue:1-4,35-99,196-217` |
| `friction` 会话摩擦 | 「找出可疑会话」候选发现（零模型零写盘）→选会话→确认模型使用→运行分析，干预/分层双轴计数，知识候选、Agent/技能提案与产物链接 | 候选发现由确定性信号打分只置顶、不是质量结论，源缺席 available:false 不伪造；显式授权才有写入：未勾确认零请求，服务端同样拒绝；知识候选落盘 CANDIDATE 不自动晋升，提案只起草不 apply；重放同请求幂等返回同一 analysisId。`custom/client/eval/components/FrictionPanel.vue:1-10,63-90,137-147,254-272`；`custom/client/eval/views/EvalView.vue:546`；`custom/client/eval/i18n.ts:281-288`；`custom/server/friction/controller.ts:133-153` |
| `skill-grade` 技能评估 | spec 测试设计段的 S0 四判、S1 四维、基线对比 | 真调用评分服务，可写基线快照；S1 不可用时 CONDITIONAL 合法，unknown 不等于接口错误。`custom/client/eval/components/SkillGradePanel.vue:1-6,28-50,68-76` |

主视图九签按钮：`custom/client/eval/views/EvalView.vue:260-268`。

### 5.2 技能治理：`/app/skillgov`，3 签

路由：`custom/client/skillgov/index.ts:7-15`。

| 页签 | 能做什么 | 实现与边界 |
|---|---|---|
| `scan` 安全扫描 | 扫描技能目录、危险/注意/安全分档、筛选和原文抽屉 | 真扫本机目录并保存报告；扫描结论不是执行期拦截本身。`custom/client/skillgov/views/SkillgovView.vue:29-59,262-311` |
| `provision` 供给对账 | 清单初始化、主机/SIM 差异、dry-run、apply、rollback | **默认干跑**；正式复制与回滚需确认，属于真实文件写入，外部主机和 SIM_ROOT 可分别缺席。`custom/client/skillgov/views/SkillgovView.vue:136-211,319-356` |
| `governance` 生成与教训 | 技能生成器、角色映射、教训库 | 生成器和角色映射真写；角色映射只是历史登记面，无执行管线，生效源在供给清单。`custom/client/skillgov/views/SkillgovView.vue:313-317`；`custom/client/kanban/components/SkillgovSection.vue:28-86,114-133` |

### 5.3 本体工作台：`/app/ontology`，9 签

路由：`custom/client/ontology/index.ts:8-16`。页签注册：`custom/client/ontology/views/OntologyView.vue:27-38`。

| 页签 | 能做什么 | 实现与边界 |
|---|---|---|
| `overview` 概览 | 类型、属性、公理、实例与健康汇总 | 只读服务端 spec/stats/health。`custom/client/ontology/views/OntologyView.vue:46-60,445-461` |
| `schema` 模式 | 类型层级、数据/对象属性检索 | 只读，没有在此签编辑 schema 的表单。`custom/client/ontology/views/OntologyView.vue:134-158,537-598` |
| `graph` 图谱 | 类层级和对象关系可视化 | 只读 Vue Flow 投影。`custom/client/ontology/views/OntologyView.vue:160-197,599-609` |
| `instances` 实例 | 查询、创建、替换、删除、预检 | 真写实例；先校验，错误阻止保存，大列表客户端分页。`custom/client/ontology/views/OntologyView.vue:199-303,610-687` |
| `validate` 校验 | 全量结构/约束验证 | 计算型只读，返回 error/warning/info，不自动修实例。`custom/client/ontology/views/OntologyView.vue:308-324,688-713` |
| `versions` 版本 | 快照列表、回滚、重置种子 | 真写版本状态，确认后执行；历史与当前 spec 同步刷新。`custom/client/ontology/views/OntologyView.vue:326-358,714-735` |
| `export` 导出 | JSON-LD、SHACL、Turtle 复制/下载 | 只读导出，本地 Blob，不上传外部服务。`custom/client/ontology/views/OntologyView.vue:360-391,736-749` |
| `fibo` FIBO 金融域 | 真实 IRI、关联 spec、官方域参照、导入 | 官方参照只读且含外链；导入 T-Box 是真写，EXMP/场景参照不自动入库。`custom/client/ontology/views/OntologyView.vue:62-132,472-536`；`custom/client/ontology/components/FiboReferencePanel.vue:1-7,64-129` |
| `constraints` 约束卡 | 建卡、启停、删除、派单预演 | 真写约束卡；预演只计算命中和简报，不直接派单。另可从失败轨迹提取纠偏候选：按提取出的纠偏行生成纠偏记录（真写候选，不自动生效、不自动派单，仍要人审阅启用）。`custom/client/ontology/components/ConstraintsPanel.vue:1-8,22-23,41-107,118-171,240-251`；`custom/client/ontology/i18n.ts:186-199` |

### 5.4 流程架构 BPA：`/app/bpa`，7 签

路由：`custom/client/bpa/index.ts:7-15`。七签注册：`custom/client/bpa/views/BpaView.vue:26`。页面明确显示“本机”存储，见 `custom/client/bpa/views/BpaView.vue:68-72`。

| 页签 | 能做什么 | 实现与边界 |
|---|---|---|
| `registry` 架构清单 | L1-L6 节点、Owner/KPI/IO/驱动支撑、种子架构；三级流程节点另可填触发条件、数据来源与新鲜度、数据合规结论、是否重大影响、复核人 | 真写本机架构，支持增改删和编号建议；场景准入用的五项字段只在三级节点上出现，编辑名称不会丢。`custom/client/bpa/components/BpaTreePanel.vue:27-28,120-124,231-238` |
| `map` 流程地图 | OES/POS/MOS/O-MS 分区地图 | 分类法切换真写配置；地图本身由节点投影。`custom/client/bpa/components/BpaMapPanel.vue:1-4,28-43` |
| `link` 端到端链路 | 关系图、逐跳交接物、孤岛/断头/环路 | 只读服务端 E2E 报告与客户端图形布局。`custom/client/bpa/components/BpaLinkPanel.vue:1-8,37-45,163-215` |
| `pcf` APQC 对标 | PCF 差距、落地五步法、误区自检 | 只读当前架构与历史；名称启发匹配要人工确认，不能当显式映射。`custom/client/bpa/components/BpaPcfPanel.vue:1-4,17-46,73-128` |
| `governance` 治理体检 | 八规则、覆盖率、复查、导出、治理参数 | 校验留痕和参数保存真写；报告可本地下载。`custom/client/bpa/components/BpaGovernancePanel.vue:1-7,33-89` |
| `admission` 场景准入 | 对每个三级流程节点按四条排除规则（业务主责、可比基线、数据合规、重大影响复核）逐条给三态结论（命中、无法判定、未命中）；四条全清的节点由在岗自然人签署“可进入试点”或“暂缓” | 只披露不设门：命中不阻断结果合同创建，不打分不加权；签署人取服务端登录身份，追加式保存，理由至少 10 字；在岗自然人名单读不到时业务主责一项显示“无法判定”且不接受签署。规则在架构清单里节点的五项字段上判定。节点行显示签署徽标：签署有效、尚未签署、已暂缓、签署已过期（节点已变更）、签署状态无法判定（旧服务缺字段时按此显示，不冒充有效）；页签支持直达地址 `/app/bpa?tab=admission&node=<节点编号>`，打开时定位到该节点；签署账读不到时提示“准入签署账不可读”。服务端另有 KPI 草稿接口（`GET /api/bpa/admission/<节点编号>/kpi-draft?kpiId=`），只对三级场景节点可用，供结果合同关联场景时带入度量草稿。**开建就绪**区：三级节点在准入签署之外逐项作答五类补充问题（记录不评分），就绪草稿可保存；写节点会使旧签署过期；“可进入试点”签署时服务端双门校验——准入被拒或就绪未填齐返回 409（原因码 `admission_blocked` / `readiness_incomplete`），最新签署在就绪区下方展示。`custom/client/bpa/components/BpaAdmissionPanel.vue:13-19,56-63,126-132,153-202,250-331,337-367`；`custom/client/bpa/i18n.ts:210,224-228,236-259`；`custom/server/bpa/bpa-admission.ts`；`custom/server/bpa/bpa-controller.ts:276-356,363-406` |
| `maturity` PEMM 成熟度 | 5 能动因素×4 能力、P0-P4、历史对比 | 自评提交真写历史；九项全部打过分才画雷达图并给总体结论，未打齐显示“已打分 N/9”，不再把没打分的因素画成 0。`custom/client/bpa/components/BpaMaturityPanel.vue:1-5,91,159-182` |

### 5.5 双轨经验台账：`/app/expdual`，4 签

路由：`custom/client/expdual/index.ts:8-16`（无条件注册；`expdual` 开关默认开，只管导航，关闭时由壳显示“未启用”页）。页签注册：`custom/client/expdual/views/ExpdualView.vue:19`。页面标语写明“注入默认关”（`custom/client/expdual/i18n.ts:8`）：台账里的规则默认不注入提示词。本页不发提示词、不自动退役；写操作全部走带校验的服务端接口 `/api/expdual/*`（`custom/client/expdual/api.ts:82-119`），服务端判不合格时把问题清单原样显示出来。

| 页签 | 能做什么 | 实现与边界 |
|---|---|---|
| `banks` 双库 | 环境事实与条件技巧两张规则表（列：规则、证据计数、归因）；新增规则、手动退役、归因三个写入口 | **真写**：新增先“初判预览”再入库；手动退役必须填退役原因；归因必须填失败轨迹引用、出错步骤和“规则如何误导执行”，按钮是“归因并退役”，是否退役由服务端判定。`custom/client/expdual/views/ExpdualView.vue:42-108,214-283` |
| `retired` 退役池 | 已退役规则、退役原因与所在批次 | **只读**。`custom/client/expdual/views/ExpdualView.vue:286-298` |
| `synthesis` 矛盾候选 | 检测矛盾候选；对每条候选填合成条件与合成动作后合成新技巧，或写理由驳回 | **真写**：“检测”会重新生成候选；合成与驳回都要填齐表单才能提交。`custom/client/expdual/views/ExpdualView.vue:129-162,301-318` |
| `signals` 复核信号 | 列出命中当前环境事实的“已推翻或过期假设”（列：规则、假设编号与分数、推翻证据） | **只读**，只给建议；假设登记簿读取失败时本签显示不可用，不影响其他页签。`custom/client/expdual/views/ExpdualView.vue:164-186,321-335` |

经验台账页于 2026-11-12 加入产品；路由清单生成器当时漏登记，2026-11-26 文档刷新批补上，本节随之新增。
---

## 六、IDE：`/app/ide` 1 个内容路由、23 个辅助页签

IDE 主壳负责任务/会话/工作区，`/ide` 与 `/ide/*` 只是兼容重定向。`custom/client/ide/routes.ts:17-28`；主壳结构见 `custom/client/ide/views/IdeShell.vue:1-13`。

| # | 页签 | 功能与边界 | 实现 |
|---:|---|---|---|
| 1 | `files` 文件 | 当前工作区文件树与预览；普通账号越权时回退任务域只读树，未物化时明确不是任务仓库。 | `custom/client/ide/views/IdeFilesPane.vue:54-82,112-118,146-176` |
| 2 | `review` 审查/Git | 状态与改动列表、diff、暂存、提交、切分支、push、Git 图、冲突处置建议 | **暂存、提交、切分支、push 是真写操作**，作用于当前仓库；状态、diff、Git 图与冲突处置建议只读（界面不会触发 `merge --abort` 这类动作）。`custom/client/ide/views/IdeGitPane.vue:48-85,129-182,189-200,205-240` |
| 3 | `terminal` 终端 | 多 PTY、分屏、工作区快捷命令；真实 shell 写入，快捷定义仅存 localStorage，团队共享未接线。 | `custom/client/ide/views/IdeTerminalDock.vue:1-52`；`custom/client/ide/views/IdeSidePane.vue:171-201,285-329` |
| 4 | `wiki` 引用 | 阅读 `docs/wiki`、引用页面/整册、复制生成提示词、陈旧度检查 | 文件读取为主；生成由当前 agent 会话执行，不是内置云 Wiki 引擎。 | `custom/client/ide/views/IdeWikiPane.vue:1-13,225-227,256-278` |
| 5 | `memory` 记忆 | AGENTS/CLAUDE/MEMORY/memory 文件搜索阅读、全局/项目分档 | 只读文件；“清空”只隐藏列表不删除，偏好写 localStorage。 | `custom/client/ide/views/IdeMemoryPane.vue:26-47,69-121` |
| 6 | `ctxarchive` 上下文档案 | 压缩前原文、跨窗搜索、跨窗工作笔记 | 档案只读；笔记增删改是真写 API，零摘要模型调用。 | `custom/client/ide/components/IdeContextArchivePane.vue:1-20,168-237` |
| 7 | `tools` 工具 | 当前会话 tool 消息时间线、语义卡、diff 展开 | 只读最近 80 条工具消息。 | `custom/client/ide/views/IdeToolsPane.vue:1-6,88-121` |
| 8 | `trajectory` 轨迹 | span 账本、谓词查询、热点、证据、失败转回归 | 轨迹只读；转回归集是真写，未知格式/未收尾禁止转换。 | `custom/client/ide/components/IdeTrajectoryPane.vue:68-92,94-141,175-192` |
| 9 | `context` 上下文透视 | 轮次用量、组成、趋势、Fleet、压缩留痕 | 只读；部分组成按 chars/4 或四段映射估算，不冒充精确 span，未收价目不报 0 成本。 | `custom/client/ide/views/IdeContextPane.vue:26-63,66-119,139-180` |
| 10 | `workflow` 流程 | 会话运行、事件流、已保存工作流和历史 | 只读；引擎离线显式占位，无工作区时档案和事件流降级。 | `custom/client/ide/components/WorkflowObservationPanel.vue:1-15,49-147` |
| 11 | `deliver` 交付 | 计划/变更/验证/产物聚合、摘要、选段导出、评审标记 | 摘要可发会话、导出本地文件；**评审通过/退回仅 sessionStorage 本地标记**，云分享是 stub。 | `custom/client/ide/views/IdeDeliverPane.vue:1-6,41-56,91-138,203-230` |
| 12 | `genui` 工件 | 工作区 HTML/图工件沙盒预览和机械检查 | 只读，iframe 无同源且禁网络；只允许工作区内路径、最大 512 KiB，检查调用真实 runner。 | `custom/client/ide/views/IdeGenUiPane.vue:1-5,44-81,125-136` |
| 13 | `kanban` 看板 | 跨板 list/board/swimlane/gantt 四视图 | **只读**，编辑回工作台；点卡只负责绑定任务工作区。 | `custom/client/ide/views/IdeKanbanPane.vue:1-6,53-84` |
| 14 | `matrix` 沟通 | 完整 Matrix 房间列、消息、线程、建/加入房间 | 真写，复用 Matrix store 与凭据，无独立离线账号体系。 | `custom/client/ide/views/IdeMatrixPane.vue:1-19,36-75` |
| 15 | `assistant` 辅助 | 文件/代码/想法追问模板复制、跳主会话 | MVP：没有独立多活跃辅助会话，主要动作是复制和聚焦主聊天。 | `custom/client/ide/views/IdeSidePane.vue:205-227,340-364` |
| 16 | `board` 画板 | 手绘、橡皮、撤销/重做、PNG、圈选标注回传 | 笔迹完全本地；标注回传当前会话是真写消息，无服务端画板存储。 | `custom/client/ide/views/IdeWhiteboardPane.vue:1-24,177-218` |
| 17 | `browser` 浏览器 | 桌面浏览器 profile、代理、下载、权限与数据清理 | **桌面桥外部依赖**，真实写 profile/清数据；无桥环境不能当作 Web 浏览器页。 | `custom/client/ide/views/IdeSidePane.vue:52,275`；`vendor/hermes-studio/packages/client/src/views/hermes/DesktopBrowserView.vue:8-25,39,74-180,220,292-302` |
| 18 | `storage` 资源 | 磁盘分类扫描、在文件管理器显示、安全分类清理 | 扫描只读；清理真实删除且需确认，部分超时会显示容量下限。 | `custom/client/ide/views/IdeStoragePane.vue:15-58,61-102` |
| 19 | `mcp` MCP | 服务状态、技能清单、五维体检、配置对话、搜索档 | MCP/技能状态只读；配置通过 agent 提示词和文件审批完成，搜索档目前是会话声明，**不是引擎硬门**。 | `custom/client/ide/views/IdeMcpPane.vue:33-51,63-166` |
| 20 | `hooks` 钩子 | 七事件 hooks 增删改排、fail_closed、保存 | 真写 `~/.hermes/config.yaml`；没有 enabled 假字段，删除即停用，运行进程按自身装载节奏消费。 | `custom/client/ide/views/IdeHooksPane.vue:1-12,101-119,188-195` |
| 21 | `slash` 命令 | 自定义斜杠命令增删改、内置只读、输入框模板 | 真写服务端原子保存，选中后只把模板写入输入框，不等于自动执行。 | `custom/client/ide/views/IdeSlashCommandsPane.vue:1-5,39-58,72-90` |
| 22 | `remote` 远程 | SSH/Docker 就绪探针、远端目录、配置模板 | **只读诊断**，不写配置、不做远端写操作；配置模板复制后由用户手工维护。 | `custom/client/ide/views/IdeRemotePane.vue:1-8,36-98,141-169` |
| 23 | `plugins` 插件 | Hermes 技能、MCP、zcode 插件目录 | 技能启停、MCP reload/test 真写；**zcode 插件只列不装**，宿主安装通道未接线。 | `custom/client/ide/views/IdePluginsPane.vue:1-4,40-91,159-172` |

分组只是过滤，不新增能力。默认显示编码组；工作模式会隐藏终端和审查，当前签被隐藏时回默认签。`custom/client/ide/views/IdeSidePane.vue:130-163`。

CUA 浮窗在截图证据之上增加「电脑操作现场」：按需 1 fps 抓帧（可勾“纯净抓帧”）、最近动作坐标，可“在新窗口打开”；顶部显示控制态——“Agent 控制中”“人工接管中”或“控制态不可读”；工具条上的「接管」「交还」按钮切换控制权，接管期间横幅提示“人工接管中，Agent 电脑操作已阻断”，Agent 的键鼠动作由 broker 拒绝并留审计；没开本会话的电脑操作时提示“先开启本会话的电脑操作”，没给屏幕录制权限时提示去“系统设置 → 隐私与安全性 → 屏幕录制”授权。实现 `custom/client/ide/components/IdeCuaScene.vue`；`custom/client/ide/views/IdeChatPane.vue:513-521`；`custom/client/ide/i18n.ts:34-50`；服务端 `custom/server/cua/broker.ts:68-95`、`custom/server/cua/control.ts:49-63,65-76,89-116`；不新增侧栏页签。
CUA 浮窗另有「效果摘要」折叠段：按需拉取工作区改动（分支与最多 12 个改动文件）、匹配进程（PID、CPU、内存、命令）、网络端点（协议、本地、远端、状态）与四类风险线索（工作区外写入、提权命令、敏感路径、网络子进程）；只读采样，不引 eBPF，只覆盖当时打开的进程、文件和连接，不是全量审计；未绑定工作区时提示无法读取。实现 `custom/client/ide/components/SessionEffectsSection.vue:14-40,76-100`；服务端 `custom/server/sessioneffects/collect.ts:1-3`、`custom/server/sessioneffects/clues.ts:1-3`；接口 `GET /api/ide/session/:id/effects`（`custom/server/controllers/ide/native-routes.ts:150-155`）。

---

## 七、独立 Matrix 客户端：2 个内容路由

| # | 路由与功能 | 实现与边界 |
|---:|---|---|
| 1 | `/matrix` 全屏 Matrix 客户端 | 房间目录、列表、加入/创建房间和消息读写，依赖 homeserver；未登录时可显示访客/空态，不能当成已连通。`custom/client/matrix-chat/index.ts:23-30`；`custom/client/matrix-chat/views/MatrixChatView.vue:1-8` |
| 2 | `/matrix/room/:roomId` 指定 Matrix 房间 | 与全屏客户端共享 matrix-client/matrix-room store，不是第二运行时。`custom/client/matrix-chat/index.ts:31-36`；`custom/client/ide/views/IdeMatrixPane.vue:1-19` |

`VITE_CUSTOM_MATRIX_CHAT=false` 时这两个动态路由不注册；工作台内的 Matrix 组件是否仍显示，要按具体入口另行判断，不能把这个开关当成服务端禁用。注册链：`registries/client/bootstrap.ts:19-21,94-98`。

---

## 八、收编设置与 Hermes：27 个内容路由

这些页面统一由 `IaLegacyShell + IaSettingsSidebar` 承载；`/hermes/kanban`、`/hermes/journey` 和 pet=false 时的 `/hermes/petdex` 都是重定向，
`/hermes/version-preview` 落到上游的插件页（见第十一节），不在 27 个内容页内。装载总表：`custom/client/ia2/views/legacy-view-loaders.ts:3-38`；统一壳：`custom/client/ia2/views/IaLegacyShell.vue:1-17`。

| # | 路由与功能 | 实现与边界 |
|---:|---|---|
| 1 | `/app/gov/settings` 系统设置目录 | 按治理域展示目录，导航只读；`superAdmin`、pet/agentManager/ekko/版本预览统一过滤。`custom/client/ia2/routes.ts:95-100`；`custom/client/ia2/views/gov/gov-settings-registry.ts:146-175` |
| 2 | `/app/gov/model-providers` 模型服务商 | provider/baseURL/模型/默认与 Auto 路由真写；只存密钥 env 名，装载失败禁止保存。`custom/client/ia2/routes.ts:101`；`custom/client/ia2/components/gov/GovModelProvidersSection.vue:73-119` |
| 3 | `/app/settings` 通用设置 | 账号、用户、Webhook、显示、代理、压缩、隐私、模型设置真写；用户/Webhook 签仅 `super_admin`。`custom/client/ia2/routes.ts:93-94`；`vendor/hermes-studio/packages/client/src/views/hermes/SettingsView.vue:26-40,103-130` |
| 4 | `/hermes/chat` Hermes 聊天 | 会话与模型调用真写，收编嵌入态隐藏重复会话列。`custom/client/ia2/routes.ts:102-103`；`vendor/hermes-studio/packages/client/src/views/hermes/ChatView.vue:39-47,165-170` |
| 5 | `/hermes/session/:sessionId` 指定聊天会话 | 指定会话/profile/消息深链，模型依赖。`custom/client/ia2/routes.ts:104`；`vendor/hermes-studio/packages/client/src/views/hermes/ChatView.vue:24-37,80-99` |
| 6 | `/hermes/global-agent` 全局智能体 | 新全局会话真写。`custom/client/ia2/routes.ts:105`；`vendor/hermes-studio/packages/client/src/views/hermes/GlobalAgentView.vue:43-59` |
| 7 | `/hermes/global-agent/session/:sessionId` 指定全局会话 | 指定全局会话加载/切换。`custom/client/ia2/routes.ts:106`；`vendor/hermes-studio/packages/client/src/views/hermes/GlobalAgentView.vue:28-41,65-81` |
| 8 | `/hermes/models` 模型与连接配置 | ChatView 的 models 模式，模型供应商与语音等配置真写；图像辅助默认关，语音 STT/TTS 默认关。`custom/client/ia2/routes.ts:107`；`vendor/hermes-studio/packages/client/src/views/hermes/ChatView.vue:40-47`；`patches/524-client-s3-stage-gates.patch:39-52` |
| 9 | `/hermes/connections` 设备与连接管理 | ChatView 的 connections 模式，真实连接配置；社媒 App 与 ESP32 MCU 两个扩展签默认关。`custom/client/ia2/routes.ts:108`；`patches/070-cockpit-packages_client_src_App.vue.patch:57-82` |
| 10 | `/hermes/group-chat` 群聊列表/首房 | 多智能体群聊真写；无房参时规范到首个真实房间。`custom/client/ia2/routes.ts:115-116`；`vendor/hermes-studio/packages/client/src/views/hermes/GroupChatView.vue:39-48` |
| 11 | `/hermes/group-chat/room/:roomId` 指定群聊房 | 加入并加载指定房间，房间不存在回列表。`custom/client/ia2/routes.ts:117`；`vendor/hermes-studio/packages/client/src/views/hermes/GroupChatView.vue:50-58` |
| 12 | `/hermes/workflow` 工作流编排 | 节点画布、导入导出、运行、审批、计划、重跑，真实写工作流与执行服务。`custom/client/ia2/routes.ts:118-119`；`vendor/hermes-studio/packages/client/src/views/hermes/WorkflowView.vue:89-115,3818-3847` |
| 13 | `/hermes/files` 文件管理 | 目录、预览、编辑、上传、重命名、新建，真实文件写，受工作区/profile 权限约束。`custom/client/ia2/routes.ts:120`；`vendor/hermes-studio/packages/client/src/views/hermes/FilesView.vue:10-20,42-72,93-119` |
| 14 | `/hermes/skills` 技能装载 | 技能检索、导入、删除、外部目录、写审批 | 真写本地/外部技能；归档和外来源只读规则不同，写审批需要对应后端支持。`custom/client/ia2/routes.ts:121-122`；`vendor/hermes-studio/packages/client/src/views/hermes/SkillsView.vue:7-15,54-61,85-110` |
| 15 | `/hermes/plugins` Hermes 插件 | 插件清单、筛选、启停 | standalone 且非 bundled 才可启停，provider-managed 不是任意可写。`custom/client/ia2/routes.ts:123`；`vendor/hermes-studio/packages/client/src/views/hermes/PluginsView.vue:43-53,62-78,104-125` |
| 16 | `/hermes/mcp` MCP 管理 | 服务增改删、测试、重载、工具可见性 | 真写 MCP 配置并连接外部进程/服务。`custom/client/ia2/routes.ts:124`；`vendor/hermes-studio/packages/client/src/views/hermes/McpManagerView.vue:11-17,107-150` |
| 17 | `/hermes/memory` 记忆库 | memory/user/soul 查看与编辑 | 真写 profile 记忆文件。`custom/client/ia2/routes.ts:125`；`vendor/hermes-studio/packages/client/src/views/hermes/MemoryView.vue:7-8,38-61` |
| 18 | `/hermes/channels` 渠道接入 | 平台渠道设置 | 真写渠道配置；保存调用不在本视图，在它挂载的设置组件里（`vendor/hermes-studio/packages/client/src/components/hermes/settings/PlatformSettings.vue:99`）。`custom/client/ia2/routes.ts:126`；`vendor/hermes-studio/packages/client/src/views/hermes/ChannelsView.vue:7-20,29-41` |
| 19 | `/hermes/config/settings` Hermes 配置 | Agent、网关自启、记忆、会话设置 | 真写配置，保存调用在各设置子组件里（例如 `vendor/hermes-studio/packages/client/src/components/hermes/settings/AgentSettings.vue:17,31`）；与通用设置的 tab 深链相互规范。`custom/client/ia2/routes.ts:127`；`vendor/hermes-studio/packages/client/src/views/hermes/HermesSettingsView.vue:15-40,46,56-77` |
| 20 | `/hermes/jobs` 定时任务 | 任务增改、选择、运行历史 | 真写调度配置，保存调用在 `vendor/hermes-studio/packages/client/src/components/hermes/jobs/JobFormModal.vue:296,309`；本页代码里没有调度器是否在线的判断，任务能否按时执行要在运行态核对。`custom/client/ia2/routes.ts:128`；`vendor/hermes-studio/packages/client/src/views/hermes/JobsView.vue:8-18,39-74,136-165` |
| 21 | `/hermes/logs` 日志 | 文件、级别、行数、搜索 | **只读**服务端日志，不支持在此清日志。`custom/client/ia2/routes.ts:134-135`；`vendor/hermes-studio/packages/client/src/views/hermes/LogsView.vue:7-21,76-116` |
| 22 | `/hermes/usage` 用量 | 内部/外部来源、时间/账户/profile、趋势和成本 | 只读统计；价目和账户范围依数据而定。`custom/client/ia2/routes.ts:136`；`vendor/hermes-studio/packages/client/src/views/hermes/UsageView.vue:21-75,91-129` |
| 23 | `/hermes/performance` 性能 | 系统/进程/worker CPU 内存与会话，15 秒自动刷新（可关；补丁 129 把上游的 5 秒改成 15 秒） | 只读，路由要求 `super_admin`。`custom/client/ia2/routes.ts:137`；`vendor/hermes-studio/packages/client/src/views/hermes/PerformanceView.vue:56-85,103-207`；`patches/129-server-client-fix-wmi-polling.patch:5-15` |
| 24 | `/hermes/profiles` 档案管理 | 新建、重命名、导入、profile 维护 | 真写，`super_admin` 路由与端点双重限制。`custom/client/ia2/routes.ts:138`；`vendor/hermes-studio/packages/client/src/views/hermes/ProfilesView.vue:20-34,37-87` |
| 25 | `/hermes/theme` 主题外观 | 明暗、风格、字号、颜色、背景与预设 | 真写主题定制与背景文件；默认首次启动暗色中文只是初始偏好，用户显式选择会保留。`custom/client/ia2/routes.ts:139`；`vendor/hermes-studio/packages/client/src/views/hermes/ThemeView.vue:31-47,68-140`；`registries/client/entry.mts:22-50` |
| 26 | `/hermes/skills-usage` 技能用量 | 按周期统计技能动作和趋势 | 只读。`custom/client/ia2/routes.ts:148`；`vendor/hermes-studio/packages/client/src/views/hermes/SkillsUsageView.vue:8-18,130-158,202-252` |
| 27 | `/hermes/terminal` Web 终端 | 浏览器 PTY 终端 | 真写 shell，`super_admin` 专属，不是模拟终端。`custom/client/ia2/routes.ts:149-151`；`vendor/hermes-studio/packages/client/src/views/hermes/TerminalView.vue:1-17,292-316,401-415` |

`/studio/agents` 的 agent 管理中心默认收编开关关闭，因此没有出现在本表；它仍留在上游未收编页中，见下一节。

---

### 对话内声明式界面（Ekko UI Surface）

| 能力 | 实现与边界 |
|---|---|
| Agent 在单聊里发可计算卡片/表单/确认卡 | MCP 工具 `ekko_studio_show_surface`（`ekko-studio-interaction`，toolset `plan`）发送 `ekko-ui/v1` 或 `ekko-ui/v2` JSON；Studio 用白名单原生组件渲染，用户一次填写提交后工具返回结构化 payload，同一 run 继续。v2 起表达式含算术/比较/格式化/条件/循环模板，目录 38 项（新增 chart/image/metric/tabs/tab-panel/steps/empty/descriptions），动作新增 `surface.turn`（发起新一轮对话）/`surface.copy`/`surface.open_url`，本地交互零模型调用；v1 spec 行为不变（spec：`docs/superpowers/specs/2026-11-24-ekko-ui-v2-batch1.md`）。协议与目录：`custom/client/chat/ekko-ui/protocol.ts`；渲染器：`custom/client/chat/ekko-ui/EkkoUISurface.vue`；聊天卡片：`custom/client/chat/components/EkkoUISurfaceCard.vue`；宿主：`custom/server/ekko-ui/surface-runs.ts`；补丁 777-779。**边界**：阻塞式单挂起的生命周期不变（持久化与续改见下一行），沙箱逻辑与 app_block 逃生舱在批三/四且按能力位默认关闭；服务启动时 `studio-autoinject` 会把缺失的 `ekko-studio-interaction` 补进各 profile（用户自管或显式禁用的同名服务不覆盖）；若用户显式禁用该服务，Agent 拿不到工具，会退回普通对话或 clarify。 |
| Agent 创建可持久、可续改的界面 | MCP 工具 `ekko_studio_surface_create` / `_update` / `_inspect` / `_close` / `_catalog`（与 `show_surface` 同一 MCP 服务、同一 toolset，全部非阻塞、立即返回回执）。创建绑定当前轮 `context_id`；更新带 `base_revision` 与六种补丁（改属性/改样式/替换节点/插入子节点/删节点/改状态初值）或整版规格，版本不符返回 409 并带当前版本号；校验失败返回 422，错误文案列出可用值。界面与用户状态落 `~/.hermes-web-ui/ekko-ui-surfaces.db`（`EKKO_UI_DB` 可覆写）。接口八个，挂在 `/api/studio/surfaces` 下：`create` / `update` / `inspect` / `close` / `catalog`（MCP 用）与 `/:id`、`/:id/state`、`/:id/actions`（客户端用）。服务端向会话推 `ui.surface.presented` / `updated` / `closed`；续接轮由客户端经既有发消息通道发起。实现：`custom/server/ekko-ui/protocol-bridge.ts`、`surface-store.ts`、`persistent-surfaces.ts`、`persistent-controller.ts`，`custom/client/chat/ekko-ui/surface-sync.ts`；补丁 819-820；spec：`docs/superpowers/specs/2026-11-25-ekko-ui-v2-batch2.md`。**边界**：提交后界面保持可用，`surface.cancel` 只记录不起轮；不做多人协同、跨标签页状态同步、历史版本留存；模型对话历史里的工具调用参数不做压缩（只保证工具结果是精简回执）；开关 `EKKO_UI_PERSISTENT=0` 时创建与更新返回 503。 |

**版本预览页已不存在。** 上游 v0.8.28 起删除了版本预览视图，版本预览改为独立插件；本仓的收编条目与对应补丁 745 同批退役（`custom/client/ia2/routes.ts`、`legacy-view-loaders.ts`、`gov-settings-registry.ts` 三处注释同述）。此前本清单把它计为收编内容页是错的：那一行引用的行号实际是宠物图鉴的重定向逻辑。原 `/hermes/version-preview` 现为上游重定向，落到 `/studio/plugins`。

## 九、未收编的上游页：15 个内容路由

“未收编”表示不使用 `IaLegacyShell`，不表示不可用或没有权限。上游公共布局/路由 meta 仍按原实现生效。旧 `/hermes/history` 与 `/hermes/history/session/:sessionId` 已由补丁退役，不再是本组内容页；现行历史入口是第二节的 `/app/history*`。本章引用的上游路由文件行号按已提交的基线文件（提交 `03b38dc5f9`），不按注入后的工作树。

| # | 路由与功能 | 实现与边界 |
|---:|---|---|
| 1 | `/person` 个人助理 | 个人 bot 会话、任务、文件、排期、流程、记忆与设置，真实写个人工作区和模型会话。`vendor/hermes-studio/packages/client/src/router/index.ts:15`；`vendor/hermes-studio/packages/client/src/views/hermes/PersonView.vue:17-53,285,310,548,582,663-673` |
| 2 | `/desktop-pet` 桌面宠物窗口 | 公共路由，直接渲染 WebPet；默认只关闭普通页浮层与商店入口，**该直达路由没有 pet 守卫**。`vendor/hermes-studio/packages/client/src/router/index.ts:24-29`；`vendor/hermes-studio/packages/client/src/views/hermes/DesktopPetView.vue:1-8`；`patches/520-client-webpet-off.patch:8-18` |
| 3 | `/` 登录 | 公共登录/恢复页，验证密码并写本地会话 token；桌面壳会先清陈旧 token。`vendor/hermes-studio/packages/client/src/router/index.ts:30-35`；`vendor/hermes-studio/packages/client/src/views/LoginView.vue:21-68` |
| 4 | `/desktop-chat/:sessionId` 独立聊天 | `standaloneChat` 会话窗口，真实模型调用；**没有 `hasDesktopBrowserBridge` 条件注册**，不能误写成桌面桥条件页。`vendor/hermes-studio/packages/client/src/router/index.ts:58-63`；`vendor/hermes-studio/packages/client/src/views/hermes/ChatView.vue:39-59,166-170` |
| 5 | `/hermes/api-relay` API 中转用量与推广 | 读取中转账户用量，含 `apikey.fan` 外部注册链接；不是完整的本地中转配置台。`vendor/hermes-studio/packages/client/src/router/index.ts:106-110`；`vendor/hermes-studio/packages/client/src/views/hermes/ApiRelayView.vue:20-39,68-105` |
| 6 | `/studio/agents` agent 管理中心 | 上游 v0.8.39 起该路由不再挂 `requiresSuperAdmin` meta（原 meta 行已随上游删除），super_admin 入口由覆盖层 annex 的 `superAdmin: true` 把守；`agentManager=false` 只导致不收编和隐藏导航，**不会删除此上游路由**。`vendor/hermes-studio/packages/client/src/router/index.ts:207-211`；`custom/client/ia2/routes.ts:109-114` |
| 7 | `/studio/agents/:agentId/:section(...)` coding agent 配置 | `super_admin`；skills/mcp/settings/plugins/presets 配置真写，非 dsh 的 plugins/presets 被守卫改到 settings。`vendor/hermes-studio/packages/client/src/router/index.ts:212-217,335-338`；`vendor/hermes-studio/packages/client/src/views/hermes/CodingAgentConfigView.vue:95-146,157-208` |
| 8 | `/ekko/memory` ekko 记忆 | `super_admin`，记忆图/列表、编辑与删除真写；`ekko` 开关默认开，关闭时守卫回 `/app`。`vendor/hermes-studio/packages/client/src/router/index.ts:218-223`；`vendor/hermes-studio/packages/client/src/views/ekko/MemoryView.vue:14-28,319-320`；`patches/523-client-s3-entries-gates.patch:15-18` |
| 9 | `/ekko/skills` ekko 技能 | `super_admin`，技能导入、编辑、启停、删除、外部目录真写。`vendor/hermes-studio/packages/client/src/router/index.ts:224-229`；`vendor/hermes-studio/packages/client/src/views/ekko/SkillsView.vue:12-25,104-141` |
| 10 | `/ekko/mcp` ekko MCP | `super_admin`，MCP 增改删、启停、探测真写。`vendor/hermes-studio/packages/client/src/router/index.ts:230-235`；`vendor/hermes-studio/packages/client/src/views/ekko/McpView.vue:19-29` |
| 11 | `/ekko/settings` ekko 设置 | `super_admin`，runtime/model/tools/modules/advanced 配置自动保存，真实写配置。`vendor/hermes-studio/packages/client/src/router/index.ts:236-241`；`vendor/hermes-studio/packages/client/src/views/ekko/SettingsView.vue:28-43,69-144` |
| 12 | `/studio/plugins` 插件中心 | 上游 Studio 插件的列表、安装、启停与配置，真实写插件目录；仅超级管理员入口。版本预览自上游 v0.8.28 起是这里的独立插件。`vendor/hermes-studio/packages/client/src/router/index.ts:11`；`vendor/hermes-studio/packages/client/src/views/StudioPluginsView.vue` |
| 13 | `/studio/plugins/:pluginId/:viewId?` 插件页面 | 渲染指定插件的页面视图，`:viewId` 可选；真实调用插件请求。`vendor/hermes-studio/packages/client/src/router/index.ts:14`；`vendor/hermes-studio/packages/client/src/views/PluginPageView.vue` |
| 14 | `/studio/plugin-settings/:pluginId/:viewId` 插件设置 | 指定插件的设置视图，真实写插件配置。`vendor/hermes-studio/packages/client/src/router/index.ts:12`；同上 `PluginPageView.vue` |
| 15 | `/studio/plugin-agent-settings/:pluginId/:viewId?` 插件的智能体设置 | 插件面向 coding agent 的设置视图，`:viewId` 可选。`vendor/hermes-studio/packages/client/src/router/index.ts:13`；同上 `PluginPageView.vue` |

第 12—15 行是上游基线自带的插件路由，2026-11-24 盘点时漏收，不是其后新增；2026-11-26 文档刷新批补入。起始页 `/home` 是重定向，见第十一章。

---

## 十、默认禁外链与桌面条件页：4 个不计入 84 的页面

| 类型 | 路由 | 默认行为与实现 |
|---|---|---|
| 默认禁公开外链 | `/share/group-chat/:inviteCode?` | 记录为 `public + inviteOnly`，但 `externalLinks=false` 时先被守卫送回 `/app`；设 `VITE_CUSTOM_EXTERNAL_LINKS=true` 才放行。`vendor/hermes-studio/packages/client/src/router/index.ts:36-41`；`patches/523-client-s3-entries-gates.patch:15-18` |
| 默认禁公开外链 | `/group-chat-link` | 独立群聊链接页，默认同一守卫送回 `/app`；其 meta 没有 `public`，启用后仍按登录规则处理。`vendor/hermes-studio/packages/client/src/router/index.ts:42-47,340-355`；`patches/523-client-s3-entries-gates.patch:18` |
| 桌面桥条件页 | `/hermes/browser` | 仅 `hasDesktopBrowserBridge()` 为真注册，管理桌面浏览器，不收编进 IaLegacyShell。`vendor/hermes-studio/packages/client/src/router/index.ts:294-305`；不并入本仓路由树的说明见 `custom/client/ia2/routes.ts:536` |
| 桌面桥条件页 | `/hermes/browser/downloads` | 同一桌面桥条件下注册下载历史。`vendor/hermes-studio/packages/client/src/router/index.ts:294-299`；`vendor/hermes-studio/packages/client/src/views/hermes/BrowserDownloadsView.vue:8-10,19,26-29,44-49` |

另外两个常见“条件存在但仍计入 84”的例子：`/desktop-pet` 与 `/studio/agents`。

起始页 `/home` 不在此列：它原是上游的空渲染页，由导航守卫按账号保存的导航顺序改道（首项是 `/person`）；补丁 838 把它改为跳转 `/app`，与登录默认落点一致，计入第十一章的重定向（`patches/838-studio-client-start-page-landing-app.patch`）。前者路由仍注册，后者是上游 super_admin 路由仍在；它们不属于本节五个额外页面。

---

## 十一、44 个重定向：旧链接到底落在哪里

含参路径中的 `:runId`、`:sessionId`、`:roomId` 按对应参数传递。标注“保 query”的记录会保留原筛选/上下文；未标的不应自行假设所有 query 都有消费者。

| # | 旧路径 | 落点与实现 |
|---:|---|---|
| 1 | `/app/ops/runs/:runId` | `/app/runs/:runId`。`custom/client/ia2/routes.ts:58` |
| 2 | `/app/ops` | `/app/runs`，随后再由 #28 去 SIM。`custom/client/ia2/routes.ts:59` |
| 3 | `/app/tasks` | `/app/board`。`custom/client/ia2/routes.ts:60` |
| 4 | `/app/comms/room/:roomId` | `/app/s/room/:roomId`，函数拼接保留特殊房号。`custom/client/ia2/routes.ts:61,203-212` |
| 5 | `/app/comms` | `/app`。`custom/client/ia2/routes.ts:62` |
| 6 | `/app/collab/chat` | `/app/s/chat`。`custom/client/ia2/routes.ts:63` |
| 7 | `/app/collab/history/session/:sessionId` | `/app/history/session/:sessionId`。`custom/client/ia2/routes.ts:66` |
| 8 | `/app/collab/history` | `/app/history`。`custom/client/ia2/routes.ts:67` |
| 9 | `/app/collab/global-agent/session/:sessionId` | `/app/agent/session/:sessionId`。`custom/client/ia2/routes.ts:68` |
| 10 | `/app/collab/global-agent` | `/app/agent`。`custom/client/ia2/routes.ts:69` |
| 11 | `/login` | `/`，恢复登录页别名并避免 404/登录守卫环。`custom/client/ia2/routes.ts:214-218` |
| 12 | `/app/journey` | `/app` 工作总览。`custom/client/ia2/routes.ts:233` |
| 13 | `/app/search` | `/app?search=1`，保留原 query 并打开共享检索弹窗。`custom/client/ia2/routes.ts:246-255` |
| 14 | `/app/gov` | `/app/stage/govern?tab=gateLog`，保 query。`custom/client/ia2/routes.ts:336-343` |
| 15 | `/app/gov/org-assets` | `/app/stage/setup?tab=org`。`custom/client/ia2/routes.ts:344-348` |
| 16 | `/app/gov/clearance` | `/app/stage/govern?tab=clearance`。`custom/client/ia2/routes.ts:349-353` |
| 17 | `/app/gov/issues` | `/app/stage/govern?tab=issues`。`custom/client/ia2/routes.ts:354-358` |
| 18 | `/app/gov/audit` | `/app/stage/govern?tab=audit`。`custom/client/ia2/routes.ts:359-363` |
| 19 | `/app/gov/docs` | `/app/stage/govern?tab=docs`。`custom/client/ia2/routes.ts:364-368` |
| 20 | `/app/gov/metrics` | `/app/stage/govern?tab=metrics`。`custom/client/ia2/routes.ts:369-373` |
| 21 | `/app/teams` | `/app/stage/setup?tab=teams`。`custom/client/ia2/routes.ts:374-382` |
| 22 | `/app/agents` | `/app/stage/setup?tab=agents`。`custom/client/ia2/routes.ts:383-388` |
| 23 | `/app/accounts` | `/app/stage/setup?tab=accounts`。`custom/client/ia2/routes.ts:389-394` |
| 24 | `/app/eng` | `/app/sim/orchestration`。`custom/client/ia2/routes.ts:395-402` |
| 25 | `/app/cases` | `/app/stage/accept?tab=cases`。`custom/client/ia2/routes.ts:403-408` |
| 26 | `/app/sim/delivery` | `/app/stage/accept?tab=delivery`，保 query。`custom/client/ia2/routes.ts:442-446` |
| 27 | `/app/sim/trace` | `/app/stage/accept?tab=trace`，保 query。`custom/client/ia2/routes.ts:447-451` |
| 28 | `/app/runs` | `/app/sim`；只有运行列表退役，`/app/runs/:runId` 详情仍保留。`custom/client/ia2/routes.ts:471-481` |
| 29 | `/hermes/kanban` | `/app/board`，保 query；路由名 `hermes.kanban` 留给旧按名跳转。`custom/client/ia2/routes.ts:129-131` |
| 30 | `/hermes/journey` | 路由名 `ia2.journey`。`custom/client/ia2/routes.ts:132-133` |
| 31 | `/hermes/settings` | `/app/settings`，保 query。`custom/client/ia2/routes.ts:538-543` |
| 32 | `/ide` | `/app/ide`。`custom/client/ide/routes.ts:25-27` |
| 33 | `/ide/:rest(.*)` | `/app/ide`，旧子路径不再还原独立页面。`custom/client/ide/routes.ts:27` |
| 34 | `/hermes/tasks` | `hermes.chat`，转换为 `tasks=1` 及任务筛选 query。`vendor/hermes-studio/packages/client/src/router/index.ts:16-23` |
| 35 | `/social-messages` | `hermes.connections?view=messages`。`vendor/hermes-studio/packages/client/src/router/index.ts:189-195` |
| 36 | `/hermes/agents` | `hermes.agentManager`。`vendor/hermes-studio/packages/client/src/router/index.ts:242-245` |
| 37 | `/hermes/history/group-chat/:roomId` | `hermes.groupChatRoom`，传 `roomId`。`vendor/hermes-studio/packages/client/src/router/index.ts:256-262` |
| 38 | `/hermes/group-chat/history/:roomId` | `hermes.groupChatRoom`，传 `roomId`。`vendor/hermes-studio/packages/client/src/router/index.ts:263-269` |
| 39 | `/hermes/coding-agents` | `hermes.agentManager`。`vendor/hermes-studio/packages/client/src/router/index.ts:275-278` |
| 40 | `/app/collab/session/:sessionId` | `/app/s/chat/:sessionId`，保参数。`custom/client/ia2/routes.ts:65` |
| 41 | `/hermes/version-preview` | `/studio/plugins`。上游基线的重定向：版本预览视图自 v0.8.28 起删除，改为独立插件；本仓原收编条目已退役。`vendor/hermes-studio/packages/client/src/router/index.ts`（`/hermes/version-preview` 条目） |
| 42 | `/hermes/petdex` | pet=false 时去 `/app/gov/settings`；不是可用内容页，开启 pet 后才注册图鉴页。`custom/client/ia2/routes.ts:140-147` |
| 43 | `/home` | `/app`。上游基线的起始页原为空渲染页，补丁 838 改为跳转，登录默认落点同为此处。`patches/838-studio-client-start-page-landing-app.patch`；基线 `vendor/hermes-studio/packages/client/src/utils/login-redirect.ts:1` 的默认值是 `/home`，由该补丁改成 `/app` |
| 44 | `/:pathMatch(.*)*` | 注入补丁先兜底 `/app`，`ia2NotFoundGuard` 识别该兜底并改到 `/app/not-found?from=<原地址>`；已知旧链接不重定向到 404。`patches/297-client-router-cockpit-family-removal.patch:83-85`；`custom/client/ia2/routes.ts:173-194` |

### 两类不计入 44 的“看起来像重定向”行为

- `/app/sim?tab=orchestration|settings` 是 `beforeEnter` 规范化，分别去独立编排/设置页，并只保留 `run/from`；其他 `tab` 放行。实现：`custom/client/ia2/routes.ts:155-171`。
- `/app/board?tab=<旧签>` 是组件内旧签迁移，10 个旧键去 SIM/治理路由，非法键回看板；不是独立 route record。实现：`custom/client/ia2/views/TasksView.vue:13-36,115-139`。

---

## 十二、20 个特性开关：默认状态与真实作用

所有浏览器开关必须经 `VITE_` 注入。`eval/skillgov/ontology/bpa` 只裁剪导航和页面呈现，不能当服务端安全边界。总定义：`config/features.ts:1-12,74-99`。

| 开关与环境变量 | 默认 | 实际控制面与误区 |
|---|---|---|
| `matrixChat` / `VITE_CUSTOM_MATRIX_CHAT` | 开 | 注册 Matrix 模块与 `/matrix` 两路由；不是 Matrix 服务端开关。`registries/client/bootstrap.ts:19-21,85-89` |
| `matrixAuth` / `VITE_CUSTOM_MATRIX_AUTH` | 关 | **reserved，未接线**，全仓无运行时消费者。`config/features.ts:15-17` |
| `matrixAdmin` / `VITE_CUSTOM_MATRIX_ADMIN` | 关 | **reserved，未接线**，全仓无运行时消费者。`config/features.ts:18-19` |
| `kanbanEnhancements` / `VITE_CUSTOM_KANBAN_ENHANCEMENTS` | 开 | 只决定是否调用注册函数；该函数目前仅 `console.log`，没有产品增强面。`registries/client/bootstrap.ts:22-24`；`custom/client/kanban/index.ts:1-5` |
| `branding` / `VITE_CUSTOM_BRANDING` | 开 | 只调用品牌注册函数，当前同样仅日志，不是动态换肤总开关。`registries/client/bootstrap.ts:25-27`；`custom/client/branding/index.ts:1-5` |
| `extendedI18n` / `VITE_CUSTOM_EXTENDED_I18N` | 开 | **无运行时消费**；词条已由补丁写入上游 locale。`config/features.ts:25-27`；`registries/client/bootstrap.ts:86-87` |
| `cockpit` / `VITE_CUSTOM_COCKPIT` | 开 | 注册协作能力模块和共享样式，旧 `/hermes/cockpit` 路由已退役；关闭不等于删除工作台。`registries/client/bootstrap.ts:28-32`；`custom/client/cockpit/index.ts:15-26` |
| `ide` / `VITE_CUSTOM_IDE` | 开 | 关闭时不注册 IDE 主壳，三个 IDE 路径兜底回 `/app`，IDE 跳转按钮隐藏。`registries/client/bootstrap.ts:38-46`；`custom/client/ia2/components/IaWorkspaceSwitch.vue:53-57` |
| `voice` / `VITE_CUSTOM_VOICE` | 关 | 控制语音舞台、输入菜单、麦克风和 STT/TTS 设置签；组件/API 保留。`patches/523-client-s3-entries-gates.patch:38-61`；`patches/524-client-s3-stage-gates.patch:18,48-52` |
| `pet` / `VITE_CUSTOM_PETS` | 关 | 控制普通页 WebPet 浮层与 petdex 目录入口；关闭时 `/hermes/petdex` 重定向到 `/app/gov/settings`，`/desktop-pet` 直达仍渲染。`patches/520-client-webpet-off.patch:8-18`；`custom/client/ia2/routes.ts:140-147`；`custom/client/ia2/views/gov/gov-settings-registry.ts:149` |
| `connectionsExtras` / `VITE_CUSTOM_CONNECTIONS_EXTRAS` | 关 | 控制 connections 的社媒 App 和 MCU 两个 tab，基础连接管理仍在。`patches/070-cockpit-packages_client_src_App.vue.patch:57-78` |
| `ekko` / `VITE_CUSTOM_EKKO` | 开 | 控制 agent 卡片、ekko 设置侧栏和 `/ekko/*` 路由守卫；四页另有 super_admin。`patches/515-client-type-gate-fresh-build.patch:20-30`；`custom/client/ia2/views/gov/gov-settings-registry.ts:68-69,151`；`patches/523-client-s3-entries-gates.patch:15-17` |
| `agentManager` / `VITE_CUSTOM_AGENT_MANAGER` | 关 | 控制收编路由替换与设置入口；上游 `/studio/agents` 仍可由 super_admin 直达，属 UI 裁剪。`custom/client/ia2/routes.ts:109-114`；`custom/client/ia2/views/gov/gov-settings-registry.ts:150` |
| `externalLinks` / `VITE_CUSTOM_EXTERNAL_LINKS` | 关 | 两个公开外链默认被守卫拦回 `/app`；配置注释中的“bootstrap 摘除”以当前代码看，实际生效点是路由守卫。`patches/523-client-s3-entries-gates.patch:15-18` |
| `imageAssist` / `VITE_CUSTOM_IMAGE_ASSIST` | 关 | 控制 ModelsView 图像生成辅助模型 tab。`patches/524-client-s3-stage-gates.patch:39` |
| `eval` / `VITE_CUSTOM_EVAL` | 开 | 关闭后隐藏导航并显示未启用说明；路由和端点不卸载。`custom/client/ia2/views/IaFeatureShell.vue:23-33`；`registries/client/bootstrap.ts:52-57` |
| `skillgov` / `VITE_CUSTOM_SKILLGOV` | 开 | 同上，不能用来禁止技能扫描 API。`custom/client/skillgov/index.ts:7-15`；`registries/client/bootstrap.ts:59-63` |
| `ontology` / `VITE_CUSTOM_ONTOLOGY` | 开 | 同上，不能用来禁止本体 API。`custom/client/ontology/index.ts:8-16`；`registries/client/bootstrap.ts:69-72` |
| `bpa` / `VITE_CUSTOM_BPA` | 开 | 同上，不能用来禁止流程架构 API。`custom/client/bpa/index.ts:7-15`；`registries/client/bootstrap.ts:74-77` |
| `expdual` / `VITE_CUSTOM_EXPDUAL` | 开 | 只控制 `/app/expdual` 双轨经验台账的导航入口；关闭后端点与服务端能力仍在，不是数据开关。`config/features.ts:67-70,99` |

设置目录条目是否可见另由同一个判定函数约束（特性开关、`superAdmin`、是否隐藏入口），目录与侧栏共用；原版本预览入口开关 `VITE_HERMES_PREVIEW` 已无对应条目。`custom/client/ia2/views/gov/gov-settings-registry.ts`（`entryVisible`）。

---

## 十三、super_admin、admin 与组织职责：不要混用三套概念

### 13.1 系统登录角色只有两种

上游 `UserRole` 只有 `super_admin | admin`，没有第三个系统级“组织管理员”枚举。`vendor/hermes-studio/packages/server/src/modules/studio/repositories/users-store.ts:6-18`；客户端从 JWT 读取这两种角色，`vendor/hermes-studio/packages/client/src/api/client.ts:61-79`。

| 角色 | 能做什么 | 不能据此推断什么 |
|---|---|---|
| `super_admin` | 通过 `requiresSuperAdmin` 路由守卫；默认看全部 profile；可执行管理维护写端点和全局默认审批策略等管理动作 | 不等于每个写接口都只凭角色即可；账号/离职等还需 Synapse 管理 token，发布批准还有 release 角色规则，组织 admin 行还有会签规则 |
| `admin` | 普通已认证用户；可访问被分配的 `user_profiles`，在业务 RACI 中可负责执行或审批 | **不是 super_admin 的别名**；不能访问 `requiresSuperAdmin` 页面，默认看不到未授权 profile 和管理设置项 |

路由守卫对无 token 先回登录，对 `requiresSuperAdmin` 且非 super_admin 回 `hermes.chat`：`vendor/hermes-studio/packages/client/src/router/index.ts:351-355,365-368`。普通用户的 profile 判定在服务端，缺失授权面时 fail closed：`custom/server/services/hermes/profile-access.ts:16-27`。看板聚合按 assignee/profile 过滤任务，未指派卡保留，空板再按团队键判断：`custom/server/services/hermes/overview-access.ts:32-79`。

自写域（`custom/server`）的路由还要过平台统一授权清单：每条自写路由按方法与路径登记所需角色（当前 95 条 super_admin、300 条 authenticated、4 条 profile、8 条 public），未登记的自写域写路由一律 403——这是与特性开关无关的服务端闸，界面上“开关关了还能不能用”要按这份清单单独对。`registries/server/platform-route-policy.ts:1-20`。

### 13.2 组织表中的角色是业务职责，不自动变成系统权限

`OrgEditor` 的“角色、汇报线、团队、Matrix 账号”是治理仓 `org.md` 数据，可描述研发、需求、审计、治理裁决等职责。它用于 RACI、任务过滤、会签资格和组织协作，不会自动把登录 JWT 升为 super_admin。

- **团队领导**：由注册房 leaders 状态决定，普通成员写自声明，领导看到邀请、领导维护、值守与派发管理。`custom/client/matrix-teams/stores/team-registry.ts:50-67,153-174`；`custom/client/matrix-teams/views/TeamsManagePanel.vue:158-204`。
- **治理者/审计会签**：`org.md` 中账号为 admin 或角色含“治理裁决”属于 admin 行；其变更需另一位编制在册的 admin/审计批准，发起人不能自签，也可由 super_admin 走带理由的 break-glass。`custom/server/governance/registry-admin.ts:451-475,515-588`。
- **发布审批角色**：提交对所有登录用户开放，批准/打回/发布仅 `super_admin` 或 `release`。`custom/server/governance/lifecycle/release-state.ts:181-192`。
- **关键决策身份**：只信上游认证用户；显式无鉴权单机部署才使用 `AISTUDIO_LOCAL_OPERATOR`，不能用请求体自称审批人。`custom/server/approval-inbox/human-gate.ts:29-56`。

### 13.3 权限要分四层验收

| 层 | 查什么 | 例子 |
|---|---|---|
| 路由能否解析 | 页面是否注册，是否被 fullscreen/条件路由替换 | agentManager 关闭时上游 `/studio/agents` 仍可解析 |
| 导航是否可见 | 特性开关、superAdmin、surface 是否隐藏入口 | 终端页要求 super_admin；宠物图鉴入口还受 `pet` 开关控制 |
| 路由角色守卫 | `public`、`requiresSuperAdmin`、ekko/externalLinks 特殊守卫 | `/hermes/performance` 普通 admin 被送回聊天 |
| 服务端写权限与资源范围 | 用户角色、profile 授权、对象归属、外部凭证、业务会签 | super_admin 调 Matrix 建号还要 Synapse admin token；普通用户只见授权工作区 |

---

## 十四、讲师最容易讲错的边界

1. **“84 是仓库全部页面”不准确。**84 是默认 Web 配置下扣除两个禁公开外链后的内容路由，包含 projects 两页与 records 两页；桌面桥还条件增加 2 页，默认禁用外链也仍有 2 条注册记录。
2. **“43 是组件内所有跳转”不准确。**44 只数 route record，含 pet=false 的 petdex 重定向；SIM 的 `beforeEnter` 和看板组件内旧签迁移另列，不重复计数。
3. **“阶段 37 签包含看板、SIM、专题”不准确。**37 仅 `STAGE_TABS`；看板本地 4 签、SIM 4 签、专题 32 签、IDE 23 签分别计算。
4. **“推演不碰真实数据”错误。**导演台启动明确创建真实看板任务并调用代理；只有模块拆解离线回退、红队规则评估、本地白板等标为模拟/离线的部分才可按离线讲。
5. **“所有审批都写服务端”错误。**IDE `deliver` 的通过/退回只是 sessionStorage 本地标记；正式审批要去收件箱、G5 或治理面板。
6. **“特性开关等于权限关闭”错误。**尤其 eval/skillgov/ontology/bpa 只藏入口，深链显示未启用，服务端能力仍在。agentManager 也只是不收编和隐藏入口。
7. **“路由不显示等于路由不存在”错误。**pet、agentManager、versionPreview 都可能路由存在但导航隐藏；桌面宠物直达尤其明显。
8. **“admin 就是超级管理员”错误。**admin 是普通账号，super_admin 才通过专属路由和管理端点；组织表 admin/审计是另一层业务职责。
9. **“只读页面上的所有按钮也只读”要逐件看。**例如只读运行详情可导出 JSON、完成 run 可沉淀模板；轨迹只读但“转回归”会写真库。清单已把这类混合动作拆开。
10. **“矩阵未连接就是功能没做”错误。**独立 Matrix、团队、交付案例都依赖真实 homeserver；空态/访客态需要专项带凭据验收，不能据此判未接线。
11. **“本地标记等于团队共享”错误。**终端快捷命令是 localStorage，IDE 评审是 sessionStorage，画板笔迹只在画布内；角色映射虽可保存，却没有执行管线。
12. **“外部链接都被禁用”错误。**默认只拦 `/share/group-chat` 和 `/group-chat-link` 两个公开外链；API Relay 的外部推广链接、FIBO 官方参照链接仍在。
13. **“桌面聊天和桌面浏览器一样条件注册”错误。**`/desktop-chat/:sessionId` 始终注册；只有 `/hermes/browser` 与 `/hermes/browser/downloads` 由桌面桥条件注册。
14. **“紧急停止等于强杀进程”错误。**治理姿态的 STOP-ALL 是合作式中止，报告仍运行的会话是预期安全行为。
15. **“配置写入等于当前进程立刻生效”错误。**Hooks、模型绑定、网关/agent 配置各有装载节奏，部分需要重启；前端只展示保存结果，不能承诺热加载。

---

## 十五、复核路径与本次未覆盖项

本清单按以下顺序交叉核对：客户端注册入口 → IA/IDE/专题路由 → 上游 router → 阶段/专题/IDE 页签注册 → 各面板实际读写函数 → 权限与特性开关 → 重定向和补丁。主要计数由 `scripts/regression/route-manifest.ts` 现场生成后复核，未手写第二份路由数组来替代代码。

本轮未启动桌面端、Matrix homeserver、模型供应商、真实推演、PTY、SSH/Docker 或目标浏览器，因此：

- 不断言 84 页在当前每台机器都能加载出业务数据；
- 不断言每个真写按钮都已在活体环境执行成功；
- 不将源码中的历史注释当成验收结果，计数和边界以现行代码为准；
- 不把路由可达当成数据授权，资源级权限仍须按第 13 节四层验收。
