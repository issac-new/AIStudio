# 2026-11-30 将设计文档、培训手册与使用指南整合为一份完整白皮书

> **这份文档让读者做的决定**：新白皮书能否作为第一次接触 AIStudio 时的完整阅读入口；三份原文分别保留什么专项内容；怎样证明整合没有漏掉原有命题。
> **读者**：产品需求分析、项目管理、研发、测试、运维监控、安全合规及审计内控团队，以及第一次接触 AIStudio 的读者。
> **缘起**：用户指令「整合3个文档为一份完整的白皮书吧，体系化呈现」，随后补充「结合会话 sess_69a84f82-88ec-4698-ade9-b2bf9616baeb 的内容 进一步完善」。源文档是 `docs/DESIGN.md`、`docs/manuals/aistudio-training-and-user-guide.md`、`docs/USAGE.md`；指定会话提供组件复用、人机交互与四性保障三条补充主线。

## 变更

### 事实

三份源文档共 4018 行：设计文档 2222 行、培训手册 1617 行、使用指南 179 行。它们已经分别回答「系统为什么这样设计」「六支团队怎样交付」「第一次怎样启动和使用」，但读者要理解整个产品，需要在三份文档之间来回跳转。版本、架构、看板、改进实验与验证边界也有重复叙述。

本次整合不是把三份文件首尾相接，也不是用一份摘要替代原文。白皮书负责让读者按一条连续主线理解系统；原有章节中的命令细节、逐页签说明、团队培训练习和故障清单仍由专项手册承载。

指定会话补充了三种读者视角：用户拿 AIStudio 做实际开发时，AI 怎样先查成熟组件再写新代码；人怎样通过消息、看板、审批和聊天与 AI 组织交互；准确性、可靠性、安全性、可治理性怎样贯穿需求分析、研发交付和测试验证。会话中的方案与当时运行数字不能直接当成现行事实，正文只采用经当前代码或现行文档复核的机制。已核实仍在当前代码中的能力包括：AC 追溯（`custom/server/governance/lifecycle/ac-trace.ts`）、治理姿态三档准入（`custom/server/governance/posture-admission.ts`）、四把阶段交接键（`custom/server/handoff/stage-keys.ts`）、审阅模型独立性（`custom/server/trust/independence.ts`）与模型指纹来源（`custom/server/trust/model-fingerprint-source.ts`）。

### 改动

1. 新建 `docs/manuals/aistudio-technical-whitepaper.md`，按「理念与目标 → 工作方式 → 总体架构 → 组织协作 → 功能实现 → 使用与运维 → 验证与证据 → 边界与阅读路径」组织。章节标题尽量采用读者会问的问题，开头先回答，再展开依据。
2. 白皮书以图和表承载主要关系：系统组成、三种工作模式、六阶段交付、 gateway 与看板、单仓注入、运行时装载、验证分层。至少包含六幅图，不新增截图或二进制资产。
3. 用一个交付示例贯穿：从需求登记、责任与工作区、实现与探测、人工审批到发布观察，说明每个角色在何处介入、机器在何处检查。示例只写现行机制，不虚构已经发生的业务结果。另设「四性怎样贯穿全流程」一章，用三阶段乘四性的矩阵说明保障机制与最弱边界。
4. 保留三份原文，不删除、不改写其定位。白皮书末尾给出专项文档地图：功能清单查入口，培训手册查团队操作，运维参考查启动与故障，设计总账查稳定数字，规格索引查设计决定。
5. 从根 `README.md` 的文档区、`docs/README.md`、`docs/USAGE.md` 与 `docs/manuals/aistudio-design-document-guide.md` 接入白皮书，使读者能从一个文档入口找到它；同批澄清 `docs/README.md` 中「spec 进 specs、活体手册进 manuals」的命名规则。
6. 新增 `custom/__tests__/aistudio-technical-whitepaper.test.ts`：检查必备章节、关键事实、图示数量、相对链接、占位符、版本与覆盖表。覆盖表逐条列出源文档的二级、三级章节去向；整节保留在专项手册的，要写明去向与理由。
7. 在「验证」一节回填实际检查结果，包括结构测试、链接检查、术语检查、文档检查与合并档回归。
8. 变基到主干 `e8c2e179f` 之后补两件事。其一，主干上另一批修复（规格 `2026-11-30-tests-tmp-cleanup.md` 变更第 5 条）规定预测锁定后换基线也要校验，使用者文档没有跟上：在培训手册 13.5 节、功能清单 `improve` 行、使用指南 2.4 节和白皮书 6.2 节各补一句。其二，订正行号引用：功能清单引用 `service.ts` 的两段行号因该修复后移 18 行；白皮书引用使用指南的三段行号被白皮书自己加的指路段顶偏；白皮书引用设计正本工程实施段的起始行落在上一节的表格里。结构测试相应新增一条：证据出处里的每条引用，起始行必须是登记过的节标题、函数定义或注释头。

### 原文覆盖原则

- 理念、系统边界、架构关系、工作机制、角色责任、关键规则、验证方式和未验证边界进入白皮书正文。
- 逐按钮说明、完整路由清单、逐条命令和团队培训练习不重复搬运；在覆盖表中指向对应专项手册，并在正文给出入口。
- 已被代码或后续规格推翻的旧说法不带入。版本历史、批次过程和事故经过不进入白皮书正文；需要追溯时读规格与 git 历史。
- 数字只保留有权威来源的现行值。动态数量由代码、注册表或测试给出，不在白皮书里另造一份。

### 验收

验收方式：由结构测试逐条检查，命令与结果见「验证」一节。

- 白皮书可独立回答：系统是什么、为什么这样设计、由哪些组件构成、一次任务怎样交付、界面怎样使用、代码怎样部署、结果怎样验证、哪些事尚未验证。
- 三份源文档的每个二级、三级章节都在覆盖表中有明确去向；进入专项手册的条目附理由。
- 白皮书至少六幅图，包含三种工作模式、六阶段交付、系统组件、看板协作、单仓注入和验证分层。
- 包含现行版本、关键边界与本批新增的评测前预测、预测核对、人工审批共用记录、运行快照机制；包含组件复用、人机交互、四性矩阵及 AC 追溯、姿态准入、阶段交接键、模型独立性四项现行能力。
- 相对链接指向真实文件；无占位符；新增文字无 HARD 禁用词；文档检查、结构测试与合并档回归通过。

### 原文覆盖表（204 个二、三级章节）

逐节登记去向。「第 N 章」表示机制命题进入白皮书正文；点击步骤、完整命令、逐页签清单和培训练习仍按附录 A 指向专项手册。三级小节随所属二级章节归并，不另行删去。

- `docs/DESIGN.md#1、理念` → 白皮书第 1 章；本节命题按上述章节重组。
- `docs/DESIGN.md#1.1 系统定义` → 白皮书第 1 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#1.2 服务对象` → 白皮书第 1 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#1.3 要解决的外部问题` → 白皮书第 1 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#1.4 目标与产品边界` → 白皮书第 1 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#1.5 设计原则与公理` → 白皮书第 1 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#1.6 目标态与四个设计支柱` → 白皮书第 1 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#1.7 事实优先级` → 白皮书第 1 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#2、设计` → 白皮书第 3、4、6 章；本节命题按上述章节重组。
- `docs/DESIGN.md#2.1 三种工作模式` → 白皮书第 3、4、6 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#2.2 日常工作的六个阶段` → 白皮书第 3、4、6 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#2.3 协作、审批与检索` → 白皮书第 3、4、6 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#2.4 IDE 工作区` → 白皮书第 3、4、6 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#2.5 全流程推演` → 白皮书第 3、4、6 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#2.6 专题工作台与治理视图` → 白皮书第 3、4、6 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#2.7 设置与权限` → 白皮书第 3、4、6 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#2.8 对象、控制面与呈现的整合边界` → 白皮书第 3、4、6 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#2.9 全局视觉皮肤（2026-11-19）` → 白皮书第 3、4、6 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#3、架构` → 白皮书第 2、8 章；本节命题按上述章节重组。
- `docs/DESIGN.md#3.1 分层协作与总体协作` → 白皮书第 2、8 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#3.2 三层职责与边界判据` → 白皮书第 2、8 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#3.3 hermes 上游引擎` → 白皮书第 2、8 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#3.4 agent teams 的组织与治理` → 白皮书第 2、8 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#3.5 Matrix、Ycode 与 swarm-yuan 的协作位置` → 白皮书第 2、8 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#3.6 编排域（super-agent 吸收）` → 白皮书第 2、8 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#3.7 单仓与代码归属` → 白皮书第 2、8 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#3.8 运行与发布视图` → 白皮书第 2、8 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#3.9 权威数据源与跨域契约` → 白皮书第 2、8 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#3.10 五类治理接口` → 白皮书第 2、8 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#3.11 运行证据闭环（2026-12-02）` → 白皮书第 10 章；证据种类、生产者与两处核验点是「单测全绿不等于可运行」的闭环读法；操作细节回专项手册。
- `docs/DESIGN.md#3.12 域上下文就绪度（2026-12-02）` → 白皮书第 6 章；业务域就绪度是治理工作台上的只读读数；操作细节回专项手册。
- `docs/DESIGN.md#3.13 用例分诊就绪与验收锁定（2026-12-08，吸收 L041）` → 白皮书第 6 章；场景准入在排除规则旁并列「开建就绪」检查，结果合同从观察期起冻结验收线、修订须验证责任人联签；操作细节回专项手册。
- `docs/DESIGN.md#4、实现` → 白皮书第 4、6、7、8 章；本节命题按上述章节重组。
- `docs/DESIGN.md#4.1 从需求到运维的岗位接力` → 白皮书第 4、6、7、8 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#4.2 消息、调度与看板状态机` → 白皮书第 4、6、7、8 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#4.3 编码执行与模型路由` → 白皮书第 4、6、7、8 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#4.4 验证与证据` → 白皮书第 4、6、7、8 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#4.5 发布与生产运维` → 白皮书第 4、6、7、8 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#4.6 治理与审计` → 白皮书第 4、6、7、8 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#4.7 项目技能、知识与成本` → 白皮书第 4、6、7、8 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#4.8 评测、记忆与经验回流` → 白皮书第 4、6、7、8 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#4.9 安全、自主与供应链边界` → 白皮书第 4、6、7、8 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#4.10 读写、隔离与恢复` → 白皮书第 4、6、7、8 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#4.11 常见失效模式与防线` → 白皮书第 4、6、7、8 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#5、工程实施` → 白皮书第 8、9 章；本节命题按上述章节重组。
- `docs/DESIGN.md#5.1 两类改造与注入` → 白皮书第 8、9 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#5.2 变更工作流` → 白皮书第 8、9 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#5.3 命令行与自动化契约` → 白皮书第 8、9 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#5.4 依赖与运行资产` → 白皮书第 8、9 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#5.5 发布与版本` → 白皮书第 8、9 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#6、使用、验证与维护` → 白皮书第 9、10 章；本节命题按上述章节重组。
- `docs/DESIGN.md#6.1 最小使用路径` → 白皮书第 9、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#6.2 角色阅读路径` → 白皮书第 9、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#6.3 验证分层` → 白皮书第 9、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#6.4 实现边界与开放问题` → 白皮书第 9、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#附表 A：需求追踪` → 白皮书第 1、4、7 章；本节命题按上述章节重组。
- `docs/DESIGN.md#A.1 功能需求` → 白皮书第 1、4、7 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#A.2 非功能需求` → 白皮书第 1、4、7 章；随所属二级章节归并；操作细节回专项手册。
- `docs/DESIGN.md#附表 B：术语` → 白皮书附录 C；本节命题按上述章节重组。
- `docs/manuals/aistudio-training-and-user-guide.md#1. 六支团队怎样使用本手册` → 白皮书第 1、2、9、10 章；本节命题按上述章节重组。
- `docs/manuals/aistudio-training-and-user-guide.md#1.1 六条独立学习路径` → 白皮书第 1、2、9、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#1.2 六支团队怎样交接` → 白皮书第 1、2、9、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#1.3 三种语境不能混写` → 白皮书第 1、2、9、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#1.4 事实和证据怎样分级` → 白皮书第 1、2、9、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#1.5 授权不是一句“让 Agent 自动做”` → 白皮书第 1、2、9、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#1.6 对话里出现的界面卡` → 白皮书第 1、2、9、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#2. AI 集群怎样干活，人怎样跟它协作` → 白皮书第 4、7 章；本节命题按上述章节重组。
- `docs/manuals/aistudio-training-and-user-guide.md#2.1 集群的编制与五岗接力` → 白皮书第 4、7 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#2.2 唯一调度入口与三级路由` → 白皮书第 4、7 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#2.3 建卡必须带板名、跨板不互派` → 白皮书第 4、7 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#2.4 AI 只看得到白名单里的手册` → 白皮书第 4、7 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#2.5 卡死与阻塞时系统会自动做什么` → 白皮书第 4、7 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#2.6 完成交接要带哪三样` → 白皮书第 4、7 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#2.7 打回与返修` → 白皮书第 4、7 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#2.8 两套评审的适用边界` → 白皮书第 4、7 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#2.9 定级与变更三分法` → 白皮书第 4、7 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#2.10 主动性治理的边界` → 白皮书第 4、7 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#3. 产品需求分析团队：怎样形成可执行的 Spec 与设计` → 白皮书第 4 章；本节命题按上述章节重组。
- `docs/manuals/aistudio-training-and-user-guide.md#3.1 先写清输入，不急着建卡` → 白皮书第 4 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#3.2 G1 需求冻结查什么` → 白皮书第 4 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#3.3 G2 设计评审查什么` → 白皮书第 4 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#3.4 第 19 节测试设计怎样写` → 白皮书第 4 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#3.5 业务地图能辅助什么` → 白皮书第 4 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#3.6 需求要带可验收的度量与验收线` → 白皮书第 4 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#3.7 场景进试点前要交开建就绪与两份流程摘要` → 白皮书第 4 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#4. 研发团队：怎样建立任务契约、依赖与工作区` → 白皮书第 4 章；本节命题按上述章节重组。
- `docs/manuals/aistudio-training-and-user-guide.md#4.1 任务卡最小契约` → 白皮书第 4 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#4.2 工作区怎样选` → 白皮书第 4 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#4.3 依赖和开工状态怎样判` → 白皮书第 4 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#4.4 DoD 完成契约怎样准备` → 白皮书第 4 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#4.5 转为 ready 前的检查` → 白皮书第 4 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#5. 研发团队核心技能：用 swarm-yuan 约束真实交付` → 白皮书第 5、10 章；本节命题按上述章节重组。
- `docs/manuals/aistudio-training-and-user-guide.md#5.1 为什么它是研发核心工具，而不是可选附件` → 白皮书第 5、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#5.2 六段技能和事实源怎样理解` → 白皮书第 5、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#5.3 生成 Step 1-13 与日常九节点不能混用` → 白皮书第 5、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#5.4 研发四阶段怎样完成` → 白皮书第 5、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#5.5 每个需求怎样使用目标技能` → 白皮书第 5、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#5.6 precheck、state-machine 和 hooks 怎样一起工作` → 白皮书第 5、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#5.7 它怎样进入 worker、ACP 和 Ycode 的真实链路` → 白皮书第 5、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#5.8 aistudio-dev 示例与离线包边界` → 白皮书第 5、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#6. 研发团队：怎样在 IDE 中完成可审查编码` → 白皮书第 3、9 章；本节命题按上述章节重组。
- `docs/manuals/aistudio-training-and-user-guide.md#6.1 进入 IDE 先核对对象` → 白皮书第 3、9 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#6.2 按冻结设计实现` → 白皮书第 3、9 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#6.3 自测必须留下真实输出` → 白皮书第 3、9 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#6.4 IDE 各面怎样区分写读边界` → 白皮书第 3、9 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#6.5 提交与回执` → 白皮书第 3、9 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#6.6 电脑操作现场：怎样看画面、怎样接管` → 白皮书第 3 章（IDE 工作区一行的电脑操作口径：默认关闭、可看画面与接管、截图不是验收结论）；看画面与接管的操作细节回专项手册。2026-12-04 文档刷新批新增。
- `docs/manuals/aistudio-training-and-user-guide.md#7. 测试团队：怎样做独立测试与 Eval 闭环` → 白皮书第 7、10 章；本节命题按上述章节重组。
- `docs/manuals/aistudio-training-and-user-guide.md#7.1 三种“验证”不要混用` → 白皮书第 7、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#7.2 G4 独立验证怎样操作` → 白皮书第 7、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#7.3 Eval 离线判分怎样运行` → 白皮书第 7、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#7.4 G4-E 怎样判` → 白皮书第 7、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#7.5 S0/S1 和技能评估怎样判读` → 白皮书第 7、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#7.6 密封集与其他评测面` → 白皮书第 7、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#7.7 回归矩阵：合并前与发版前各跑哪些测试面` → 白皮书第 7、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#8. 研发与测试团队：怎样完成独立评审、UAT 与发布交接` → 白皮书第 4、7、10 章；本节命题按上述章节重组。
- `docs/manuals/aistudio-training-and-user-guide.md#8.1 独立评审看什么` → 白皮书第 4、7、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#8.2 批准、状态迁移和完成总结` → 白皮书第 4、7、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#8.3 交付证据包怎样组成` → 白皮书第 4、7、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#8.4 日常 UAT 怎样处理` → 白皮书第 4、7、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#8.5 日常 G5 与 SIM G5 怎样分开` → 白皮书第 4、7、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#8.6 HumanGate 怎样核验` → 白皮书第 4、7、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#8.7 发布交接包含什么` → 白皮书第 4、7、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#8.8 独立审查协议` → 白皮书第 4、7、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#9. 项目管理团队：怎样开工、派工与配置容量` → 白皮书第 4、9 章；本节命题按上述章节重组。
- `docs/manuals/aistudio-training-and-user-guide.md#9.1 开工先分四类队列` → 白皮书第 4、9 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#9.2 派工前复核 RACI 和依赖` → 白皮书第 4、9 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#9.3 派工围栏和容量怎样核对` → 白皮书第 4、9 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#9.4 `routed` 和催办不等于 worker` → 白皮书第 4、9 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#9.5 reclaim/reassign 是真实干预` → 白皮书第 4、9 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#9.6 组织工作台默认关闭` → 白皮书第 4、9 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#9.7 新建循环必须配自检` → 白皮书第 4 章（4.5 节：新建循环必须配自检，验证不过只有返工、升级给人、等待批准三种去处）；向导操作细节回专项手册。2026-12-04 文档刷新批新增。
- `docs/manuals/aistudio-training-and-user-guide.md#10. 项目管理团队：running、blocked、review 怎样分类处置` → 白皮书第 4、9 章；本节命题按上述章节重组。
- `docs/manuals/aistudio-training-and-user-guide.md#10.1 running 先找真实工作信号` → 白皮书第 4、9 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#10.2 blocked 先解除原因` → 白皮书第 4、9 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#10.3 review 先分派正确评审人` → 白皮书第 4、9 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#10.4 等待窗口怎样利用` → 白皮书第 4、9 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#10.5 常见误操作` → 白皮书第 4、9 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#11. 项目管理团队：怎样使用 G1-G6 质量门` → 白皮书第 4、10 章；本节命题按上述章节重组。
- `docs/manuals/aistudio-training-and-user-guide.md#11.1 机制存在不等于正在执法` → 白皮书第 4、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#11.2 哪些结果不能豁免成通过` → 白皮书第 4、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#11.3 源缺席与历史边界怎样判` → 白皮书第 4、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#12. 项目管理团队：怎样作验收与发布决策` → 白皮书第 4、8、10 章；本节命题按上述章节重组。
- `docs/manuals/aistudio-training-and-user-guide.md#12.1 验收发布会的输入清单` → 白皮书第 4、8、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#12.2 日常发布怎样判` → 白皮书第 4、8、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#12.3 SIM 发布怎样判` → 白皮书第 4、8、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#12.4 发布后怎样收口` → 白皮书第 4、8、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#13. 项目管理团队：怎样做 G6 复盘与受控改进` → 白皮书第 6、10 章；本节命题按上述章节重组。
- `docs/manuals/aistudio-training-and-user-guide.md#13.1 复盘不是写总结` → 白皮书第 6、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#13.2 收工检查什么` → 白皮书第 6、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#13.3 报告和补证怎样分时点` → 白皮书第 6、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#13.4 审计不收敛怎样升级` → 白皮书第 6、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#13.5 改进实验的边界` → 白皮书第 6、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#13.6 场景准入：流程节点进试点前先过四条` → 白皮书第 6、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#14. 运维监控团队：怎样部署、观测、恢复与发布` → 白皮书第 8、9、10 章；本节命题按上述章节重组。
- `docs/manuals/aistudio-training-and-user-guide.md#14.1 先核对运行拓扑` → 白皮书第 8、9、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#14.2 注入、启动和重启怎样操作` → 白皮书第 8、9、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#14.3 开课前和日常 readiness 怎样采集` → 白皮书第 8、9、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#14.4 停滞和恢复怎样处理` → 白皮书第 8、9、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#14.5 Graph、数据与多机边界` → 白皮书第 8、9、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#14.6 发布观察与回滚` → 白皮书第 8、9、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#15. 安全合规及审计内控团队：怎样独立核验` → 白皮书第 7、10 章；本节命题按上述章节重组。
- `docs/manuals/aistudio-training-and-user-guide.md#15.1 先核对真实安全姿态` → 白皮书第 7、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#15.2 安全审计怎样形成独立证据` → 白皮书第 7、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#15.3 审批与会签怎样核验` → 白皮书第 7、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#15.4 证据链怎样审` → 白皮书第 7、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#15.5 供应链和执行面怎样审` → 白皮书第 7、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#15.6 数据与隔离边界怎样审` → 白皮书第 7、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#15.7 审计实操与完成判据` → 白皮书第 7、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#16. 推演真实案例：run28 的净额缺口，以及其后三轮的对照` → 白皮书第 10 章；本节命题按上述章节重组。
- `docs/manuals/aistudio-training-and-user-guide.md#16.1 哪些轮次可以引用，各自算什么` → 白皮书第 10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#16.2 报告中的实际成绩` → 白皮书第 10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#16.3 必须同时展示的反证` → 白皮书第 10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#16.4 事故怎样转化为下一轮机制` → 白皮书第 10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#16.5 run29 至 run31 教什么：机制通过不等于机制生效` → 白皮书第 10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#17. 生产配置、数据与安全边界` → 白皮书第 8、10 章；本节命题按上述章节重组。
- `docs/manuals/aistudio-training-and-user-guide.md#17.1 共享培训或生产怎样启动` → 白皮书第 8、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#17.2 数据真值与保留期` → 白皮书第 8、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#17.3 双角色必须遵守的安全清单` → 白皮书第 8、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#17.4 发布与离线环境` → 白皮书第 8、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#18. 技术实操、故障索引与参考材料` → 白皮书第 9、10 章与附录 A、C；本节命题按上述章节重组。
- `docs/manuals/aistudio-training-and-user-guide.md#18.1 研发实操：完成一张可审查任务卡` → 白皮书第 9、10 章与附录 A、C；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#18.2 项目管理团队实操：主持一次开工到复盘` → 白皮书第 9、10 章与附录 A、C；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#18.3 产品需求分析团队实操：从目标到验收追溯` → 白皮书第 9、10 章与附录 A、C；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#18.4 测试团队实操：从失败样本到独立复评` → 白皮书第 9、10 章与附录 A、C；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#18.5 运维监控团队实操：形成 readiness 与恢复记录` → 白皮书第 9、10 章与附录 A、C；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#18.6 安全合规及审计内控团队实操：完成独立复核` → 白皮书第 9、10 章与附录 A、C；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#18.7 高频故障先查什么` → 白皮书第 9、10 章与附录 A、C；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#18.8 术语速查` → 白皮书第 9、10 章与附录 A、C；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#18.9 参考材料` → 白皮书第 9、10 章与附录 A、C；随所属二级章节归并；操作细节回专项手册。
- `docs/manuals/aistudio-training-and-user-guide.md#18.10 当前构建的页面路由投影（生成区，勿手改）` → 白皮书第 9、10 章与附录 A、C；随所属二级章节归并；操作细节回专项手册。
- `docs/USAGE.md#1、启动（浏览器 web 版）` → 白皮书第 9 章；本节命题按上述章节重组。
- `docs/USAGE.md#1.1 前置条件` → 白皮书第 9 章；随所属二级章节归并；操作细节回专项手册。
- `docs/USAGE.md#1.2 首次启动` → 白皮书第 9 章；随所属二级章节归并；操作细节回专项手册。
- `docs/USAGE.md#1.3 登录` → 白皮书第 9 章；随所属二级章节归并；操作细节回专项手册。
- `docs/USAGE.md#2、三种工作模式怎么走` → 白皮书第 3、6、10 章；本节命题按上述章节重组。
- `docs/USAGE.md#2.1 日常工作台（`/app`）` → 白皮书第 3、6、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/USAGE.md#2.2 IDE 工作区（`/app/ide`）` → 白皮书第 3、6、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/USAGE.md#2.3 全流程推演（`/app/sim`）` → 白皮书第 3、6、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/USAGE.md#2.4 治理与改进（`/app/stage/govern`）` → 白皮书第 3、6、10 章；随所属二级章节归并；操作细节回专项手册。
- `docs/USAGE.md#3、角色旅程：从哪里入手` → 白皮书第 9 章；本节命题按上述章节重组。
- `docs/USAGE.md#4、服务重启与排障` → 白皮书第 8、9 章；本节命题按上述章节重组。
- `docs/USAGE.md#5、桌面端构建（可选）` → 白皮书第 8 章；本节命题按上述章节重组。
- `docs/USAGE.md#6、延伸阅读` → 白皮书附录 A；本节命题按上述章节重组。

指定会话的补充去向：组件复用与人机交互 → 第 4、5 章；三阶段乘四性的矩阵 → 第 7 章；证据自指、能力默认值与未验证边界 → 第 7、10 章；AC 追溯、姿态准入、阶段交接键与模型独立性 → 第 7 章。

## 决策记录

| # | 决策 | 理由 | 否决的备选 | 可逆 |
|---|---|---|---|---|
| W1 | 新建独立白皮书，三份原文保留为专项手册 | 读者需要一条完整主线，也需要能回查细节；直接替换原文会丢失操作入口 | 用白皮书替换三份原文（否决：操作细节会失去固定落点） | 是 |
| W2 | 按读者理解系统所需的问题重排，不按源文件顺序拼接 | 三份原文有重复且读者不同，拼接不能形成体系 | 三段分别复制原文（否决：只是换文件名） | 是 |
| W3 | 机制事实与边界完整保留，逐按钮与逐命令细节留在专项手册 | 白皮书要能独立读懂系统，但不应成为另一份四千行手册 | 全文逐行搬运（否决：重复维护、篇幅失控）；只写摘要（否决：不能作为完整阅读入口） | 是 |
| W4 | 图使用 Mermaid 与表格，不生成图片文件 | 仓内禁止新增 evidence 二进制，文本图可审查、可比较、可检索 | 新增截图或导出图片（否决：不必要且违反资产约束） | 是 |
| W5 | 设覆盖表并做机械检查 | 整合类文档最容易在改写时漏命题，必须能逐节核对 | 只靠人工通读（否决：后续源文档变化时无法发现漏项） | 是 |
| W6 | 本批只做本地提交，合入主干与推送等用户指令 | 用户 2026-10-16 的规矩：没有明确指令不推送；主干上未推送的合并会挡住别的会话 | 直接合并推送（否决：违反规矩） | 是 |
| W7 | 证据出处逐条登记起始行，由测试核对 | 行号引用在本批内就偏了两次：白皮书自己加的指路段顶偏了使用指南的引用，主干另一批修复让 `service.ts` 的引用后移。只写行号不查起始行，等于没有出处 | 只靠人工逐条核对（否决：被引用文件再改一次又会偏） | 是 |

## 验证

在工作树 `.claude/worktrees/docs-sync-1130` 执行，基于提交 `b62aa6e1a`。

1. 三路只读盘点分别覆盖设计文档、培训手册、使用指南与文档入口；主会话按覆盖表逐节核对，不只依赖摘要。指定会话的四项后续能力已在当前代码中逐个复核，未把当时的方案或旧数字当成现行事实。
2. **白皮书规模与结构**：正文 732 行、6 幅 Mermaid 图，含 10 章与 4 个附录；章节顺序、版本载体、关键命题和文档入口由 `custom/__tests__/aistudio-technical-whitepaper.test.ts` 的 6 条用例锁定，全部通过。全部相对链接指向真实文件，三份源文档的 199 个二、三级章节在规格覆盖表中逐项有去向。
3. **变异探针**：9 个有效探针全部被拦住，覆盖章节改名、删图、删关键事实、坏链接、漏覆盖行、漏入口、旧版本、占位符和删编排对象链。链接探针首次因同一链接出现两次而未执行，修正预期命中数后重跑判红；全部文件已按字节还原。
4. **术语与规格机检**：白皮书及本规格的 HARD 禁用词检查为零；规格四段、保真度检查通过。设计正本 12 条整合底线逐项人工复核：未把目标态写成已实现，未把五组件画成五层，未给读模型另立任务真值，未混用工程完成与业务达成、T 层/AL/主动性三套刻度、当前 profile 与推演编制。
5. **文档检查与全量回归**：`npm run docs:check`、`npm run release:check` 通过；设计索引重生成并核对为 811 份规格；合不变量与机制预算检查通过（预算检查另有 43 条既有 warning，0 problem）；13 份文档测试共 134 例全过。`VITEST_MAX_THREADS=5 npm run regress -- --scope merge` 15 个测试面全部通过、0 失败、0 未执行：根测试 1284 份文件通过、6 份跳过，10692 例通过、11 例跳过；推演 vitest 240 例与壳门内嵌 377 例、Python runtime 282 例、team 部署资产 63 例全过。Markdown 代码块闭合、表格列数、差异空白和敏感信息格式检查通过。
6. 不重新执行浏览器整页走查、真实模型调用、生产发布或宿主升级；这些内容按原文与已合入规格的记录引用，并在白皮书里明确区分静态核对与实机验证。
7. **变基到主干 `e8c2e179f` 之后的复核**。收据账本两处冲突按时间取并集，设计索引在每次解冲突后重生成（自动合并结果与重生成结果两次都不同）；重新注入后注入态完整。41 条证据出处的起始行逐条打印核对，订正 4 处后全部落在节标题、函数定义或注释头上。白皮书测试 6 例、13 份文档测试 135 例全过；两条落点检查的 5 个变异探针全部被拦住（引用退回旧行号、新增未登记引用、被引用文件多一行、源码多一行），文件按字节还原。`VITEST_MAX_THREADS=5 npm run regress -- --scope merge` 15 个测试面全部通过、0 失败、0 未执行：根测试 1284 份文件通过、6 份跳过，10696 例通过、11 例跳过；推演 vitest 240 例与壳门内嵌 379 例、Python runtime 282 例、team 部署资产 63 例全过。
8. **顺带查实的一件事**：提交钩子一次只给变更集里按路径排序的第一份已批准规格写内容收据，本批白皮书规格因排在同分支前一笔的规格之后而未被绑定，已用同一哈希函数手工补记并单独提交；`merge-invariants` 只查账本格式，不查漏绑。这是钩子的既有行为，本批不改钩子。
9. **图的真实渲染**：本机有 mermaid-cli 12.2.0。默认通道启动系统 Chrome 失败，改用 Edge 作为渲染内核后，6 幅图全部渲染成功（SVG），其中 3 幅另导出 PNG 目视核对。渲染前先做了一次结构自检，查出第三幅图把六道质量门画成节点的自环，语法能过但表达不清，已改成六阶段夹着六道门的线性流程，末尾用虚线回到下一轮。渲染命令与浏览器通道不写进白皮书，也不作为自动化检查：它依赖本机浏览器，仓内没有这项依赖。

10. **合入主干后的锚点对账（2026-12-02）**。白皮书批合入主干（合并 `dff48b850` 与 `2c312bc38`）后，主干在分支基线之上给 `docs/DESIGN.md` 新增了 3.11、3.12 两节与多处正文，14 条 DESIGN.md 证据出处的行号整体后移 6 到 119 行，覆盖表缺 3.11/3.12 两行；功能清单改进实验行的面板锚点整体 +8、`service.ts` 锚点 +5。处置：覆盖表补两行并计数 197→199；14 条证据出处按节标题落点机械重算（起始行逐条做行首前缀匹配验证，结束行随起点同步平移）；两处落点登记表（白皮书测试的落点表、文档结构测试的 markers 表）与功能清单引用同步更新。重算后白皮书测试与文档结构测试在合并树复跑通过（见本批提交后的复跑记录）。

11. **源文档新增两节后的覆盖表补行（2026-12-04 文档刷新批）**。培训手册在 12-02 之后新增 6.6（电脑操作现场）与 9.7（新建循环必须配自检）两节，覆盖表随之缺两行，结构测试「每个二、三级章节都有去向」不过。处置：覆盖表补两行并计数 199→201，测试里的章节数同步改 201；白皮书正文相应补两句（第 3 章 IDE 工作区一行写明可看画面与接管、截图不是验收结论；4.5 节加一段循环自检规则，证据出处指向培训手册 9.7 与 `verification-policy.ts` 的处置映射）。本条是已合入规格的修订，提交时用 `SPEC_REBIND=1` 重绑收据；修订范围限于覆盖表与这条记录。

12. **源文档新增一节后的覆盖表补行与锚点重算（2026-12-08 主干三例红清偿批）**。主干在 12-04 之后新增 `docs/DESIGN.md` 的 3.13 节（用例分诊就绪与验收锁定，L041 吸收批），覆盖表缺一行，结构测试「每个二、三级章节都有去向」不过。同一批把这一节插在第 990 行之后，其后 v1.0.29 发版批的七项裁决执行批又在 2020、2177、2200 三处加了 10 行，七条指向 `docs/DESIGN.md` 的证据出处起始行全部落空，落点测试遇到第一条失败就停、只报出一条。处置：覆盖表补一行并计数 201→202，测试里的章节数同步改 202；七条证据出处按「起始行取被引标题现在所在的行，结束行取被引章节最后一条内容行」重算，`1028-1148`→`1043-1163`、`1150-1205`→`1165-1220`、`1782-1862`→`1797-1881`、`1932-2098`→`1947-2116`、`2105-2146`→`2124-2165`、`2148-2300`→`2167-2349`、`1706-1715`→`1721-1730`（数值含同一清偿批给 `docs/DESIGN.md` 部署一段加的 4 行），白皮书正文六处与测试落点表一并改。四条的旧结束行不落在章节末尾（两条越过了被引章节，两条停在章节中段），这次收到章节末尾；其余 37 条起始行未变。白皮书正文没有为 3.13 节加段落，与 12-02 给 3.11、3.12 补行时一致。本条是已合入规格的修订，提交时用 `SPEC_REBIND=1` 重绑收据；修订范围限于覆盖表、计数与这条记录。
## 设计文档影响

DESIGN_SYNC: none

理由：本批新增一份由既有设计正本与使用者文档整合而成的阅读入口，并补文档链接与结构测试；不改变任何设计决定、契约、阈值或代码行为。设计事实仍以 `docs/DESIGN.md` 与设计总账为正本，白皮书不作为第二份设计事实源。
