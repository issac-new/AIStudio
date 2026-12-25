---
name: delegation-brief-format
description: "委派任务书格式规范：kanban_create body 模板（任务ID/验收标准/必读context清单/WHAT-not-HOW/交付格式）。用于 orchestrator 分解任务与 worker 派生子任务。"
version: 1.17.0
metadata:
  hermes:
    tags: [devops, delegation, kanban, brief-format, maestro-fusion]
    related_skills: [kanban-orchestrator, scale-adaptive-routing, mission-coordination]
---

# Delegation Brief Format（委派任务书格式规范）

> 来源：shariqriazz/maestro `Maestro-mode.md §3` 委托消息结构规范 + 显式最小上下文注入纪律，适配 Hermes kanban_create。
> 增补（2026-08-16）：LongHorizon-Harness 任务契约 12 项精简版嵌入（完整 12 项原文见 skill `devops/longhorizon-harness-research` 附录 A1/A2），`## 任务` 段从"一句话目标"升级为结构化契约。
> 增补（2026-09-17）：`## 交付格式` 段升级 Node Contract 双路径 schema 纪律（Graph Engineering with Claude 融合，存档 `research/wechat-fusion-20260917/`）。
> 增补（2026-10-10）：`### 7` 新增任务协同图五问前置（麦肯锡 Orchestration Chart 融合，存档 `research/article-fusion-20261010/`）。
> 增补（2026-11-14）：`### 4.1` 剩余决策空间显式化 residual: 字段（Proactive AI 6A 融合，存档 `shared/research/20261114-proactive-ai-6a/`）。
> 增补（2026-11-19）：`### 4.2` 所有权框架句——收敛/重构类编码卡条件适用（Anthropic《Prompting Claude Fable 5.2》融合，simonwillison.net/2026/Nov/10/prompting-claude-fable-52/）。
> 增补（2026-12-24）：`### 11` 墙钟验收不进 worker 运行时——观察期转 detached+定时跟进，跟进任务须显式配工具面。
> 定位：**执行前防线**——保证下游 worker 拿到自包含、可验收、不越界的任务卡。
> 版本：1.7.0（1.3.0 Node Contract 双路径 schema；1.4.0 任务协同图五问前置；1.5.0 增补 Pitfalls §6/§7：上游方案混档范围圈定 + SOUL/config 改造卡三防线；1.6.0 增补 §8：审批门硬隔离——需人审项降档草稿 + 反向验收 grep + 并行卡范围互斥；1.7.0 增补 §2.2：调研类卡可数验收结构；**1.8.0 增补 §8.1：人机协同交接——用户裁决变更的落点**；1.8.1 增补 §7.1：派工侧 Problem Framing 五判据——数据/频率/Action/确认人/异常探针；**1.9.0 增补 §5 工具预算三段化 + §5.1 五档配对 rubric + §5.2 三档输出 + §2.1 过程判据与合成测试（HarnessPro 融合，存档 `research/harnesspro-fusion-20261023/`）**；1.14.0 增补「委派前决策三问」与 §8 原子 delta 执行条款（2026-12-07 十篇吸收轮 P150，自宿主技能 agent-teams-fusion 并入，来源已逐条核对）

## 触发条件 / When to Use

- orchestrator `kanban_create` 分解重型任务时
- 任何 worker `kanban_create` 派生子任务时
- 任务卡 body 被 reviewer 打回"信息不全"时对照检查

## 委派前决策三问（2026-12-07 并入）

> 来源：美团 AIDE 原文「是否委派，要比较专家带来的收益与上下文传递、过程跟踪和结果核对的成本」「简单、连续的任务通常留在主 Agent 中推进」「只有子任务边界清楚、需要专门能力或独立执行环境时，才考虑委派」（存档 `~/.hermes/shared/research/20261203-tri-article-absorption/articles/article1.txt`）。本三问由宿主技能 agent-teams-fusion 模式 1 并入，原表述中「一张卡装下」「微型子代理是 token 浪费大头」两句在一手原文里没有，已按原文口径改写。

派卡之前先过三问，任何一问答「否」就不派，主会话亲做或先补条件：

1. **边界清楚吗**：子任务边界是否清楚到能写进一张卡（目标、输入、验收都装得下）？装不下先拆卡，不靠加轮次补救。
2. **收益大于交接成本吗**：专家（目标 worker）带来的能力增量，是否大于上下文传递、过程跟踪和结果核对的成本？增量小就主会话亲做。
3. **任务简单且连续吗**：简单、连续的任务留在主 Agent 中推进，不为形式上的解耦把它拆成互相交接的碎片——每拆一层就多一份上下文复制与结果核对。

## 核心内容

### 1. 任务卡 body 七要素模板

```markdown
## 任务
<一句话目标 + 可度量验收标准>
Source spec: <可选——本卡所依据的来源（上游卡 id/调研报告路径+段落/spec 文件）。有来源必带；执行前核对计划与该来源一致，不符停下问，绝不静默执行另一个 spec 生成的计划（源 addyosmani/agent-skills 0.6.16 #383）。规格在活文档（设计文档/PRD）时写「路径+§节号+先通读对应节勿凭记忆」——卡 body 只写切片边界与冻结验收，不复述设计原文：复述即制造第二事实源，文档改版后卡内旧规格就是漂移源>

## 必读 context（开工前按序读完，未读不开工）
1. <绝对路径或 kanban task id> — <读它的目的>
2. <上游 handoff / 文件 / 文档> — <精确到段落或行号区间，若适用>

## 依赖
- parents: [task-id 列表]
- 前置条件: <什么必须为真才能开工>

## 约束与非功能需求
- <范围边界：只改什么、不改什么>
- <安全/隐私/性能约束>

## 交付格式
- 产出物：<文件绝对路径 / kanban metadata 字段>
- 产出物 schema（Node Contract，2026-09-17 增补）：<JSON schema 或字段清单，描述交付物形状，供下游机械消费>
  - delegate_task 路径：fan-out 子任务把 schema 传给 `output_schema` 参数——工具层真强制（校验不过自动打回重试；ONE bounded retry 后落回原结果，锚点 delegate_tool_child_run.py `_validate_child_output_schema`）
  - kanban 卡路径：schema 写在 body 里是 advisory（kanban_complete 无 schema 校验）——合成/Checker 卡须对上游交付文件跑机械校验步骤，或显式标注「advisory，非强制（Present）」
  - 分工：schema 管交付物**形状**；§2.1 验收项二分门管**通过与否**，两者不互替
- handoff：kanban_comment 四段（变更/验证/实现方式/决策）

## WHAT-not-HOW
- 本卡定义 WHAT 与验收；HOW（技术选型/实现路径）由 assignee 决定
- 例外：<上游已锁定的技术决策，若有>
```

### 2. 任务契约段（LongHorizon-Harness 12 项精简版）

重型任务（研究/编码/部署/跨卡依赖）的 `## 任务` 段必须包含以下 6 项核心契约（完整 12 项原文见 skill `devops/longhorizon-harness-research` 附录 A1）：

```markdown
## 任务契约（防偷换目标）
- 目标解释：精确对象/文件名/路径/格式/交付形态（保留原题全部限制词）
- 最终成功状态：完成落在的真实载体（文件/数据库/服务状态/导出产物），非自然语言声明
- 验收约束：逐条 [原题依据 | 必须条件 | 验证方式]；计划或替代目标不算
- 状态产生流程：允许的真实操作路径（官方API/正常编辑），禁止伪造完成标记
- 权威输入：关键输入来源清单；缺失→blocker，禁止发明相似输入
- 不可接受捷径：明令禁止路径（如：直接patch状态/手写完成文件/绕过应用流程）
```

**限制词入约束**：原题的"不要改变/保持不变/只使用/同一目录/精确文件名/不要多做"必须进入验收约束；放宽只放宽实际修饰部分。

### Harness 拆分要求（来源：CMU Better Harnesses, Smaller Models, 2026-09-15 融合）

重型任务卡在 WHAT-not-HOW 后补两节：

```markdown
## 动作空间
- 允许工具/skills：<按任务域列最小集合>
- 明确排除：<不需要的 MCP 工具或越界动作>

## 失败预期
- 预判缺口：<tool-use | instruction | long-context | plan-reasoning>
- 预置修法：<收窄动作空间 | 强化 brief 契约 | 拆卡/压缩上下文 | 升档或换路径>
```

动作空间与失败预期必须可验收；先按 `failure-classify.py` 归因并修 harness，再决定升档模型。

### 2.1 验收项清晰性门（2026-09-07 提案4 增补，金书§5.4"理论清晰性=信息量"）

> 判据：每条 frozen 验收项必须能**二分回答**"什么结果算通过、什么算不通过"。理论（验收标准）只有给出有信息量的预期结果才可检验；不可检验则不可修正——模糊验收让打回失去仲裁依据，比错误验收更糟（错误判据至少可被事实打回）。

**建卡自检**：写完验收段后逐条过——

| 判定 | 示例 | 处置 |
|---|---|---|
| ✅ 可二分 | `pytest 全绿；报告含"边界声明"章节；月报文件落在 metrics/ 且含两个指标的月度数字` | 通过 |
| ❌ 0 信息量 | `质量要高` / `完善 X 流程` / `符合最佳实践` / `尽可能快` | **禁入 frozen 区**——改写为可观察判据或删除 |
| ⚠️ 探索型豁免 | 调研/spike 类允许终点模糊，但必须给**代理判据**（覆盖 N 个来源 / 产出对比矩阵 / 结论带置信度分级） | 代理判据本身须过二分检查 |

**过程判据与合成测试（v1.9.0，a2 误区7 + HarnessPro contract-verification 融合）**：结果判据（测试绿/文件在位）之外，涉规约类任务验收加过程判据——①**顺序性检查**：如「先备份再修改」验备份文件 mtime 早于改动 commit；②**禁项 grep**：禁词用真实敏感值（同 §7 防线 3 原则）；③**Requirement Ledger 三态台账**：每条要求标 `implemented` / `intentionally-unchanged-with-reason` / `blocked-with-evidence`，接口/路径/字段名**逐字符比对原文**（测试常按精确标识符编译，禁凭记忆复写）。判据依据：仅看二元结果会漏过程违规（OctoCodingBench 实测最强模型 2/3 任务代码对但过程错，转述级数字引用前回源）。**合成测试**：无现成验收命令时，先按任务描述合成可执行测试（pytest/脚本）再开工——LLM 自评裁判对失败案例召回仅 41.7%，合成可执行测试提至 83.3%（HarnessPro 测试合成器）。

**回测纪律**：对近 10 张卡的验收项抽 3 条做回测——若当年按此验收项打回，worker 能否明确知道自己哪里不合格？答否=该项不合格。

**第一轮纪律**：契约初版的环境事实（文件存在性/服务状态）标"待验证"，审计确认后才可写"已验证"。

### 2.2 调研类卡的可数验收结构

调研/spike 卡按 §2.1 允许代理判据，但代理判据应选**机械可数**的形态，让验收方 grep/计数即判，不通读定优劣：

- 报告主节数量下限（如「≥10 个 `##` 主节」）+ 每节固定小节模板（定位/输入输出/接口面/对标物/假设锚点/证据锚点）——小节标题可 grep 计数
- 合规红线词零命中作反向验收（如 `grep -icE 'warez|crack|keygen|torrent'` = 0）；红线词用真实敏感值，同 §7 防线 3 的禁词原则
- 来源密度下限（行内链接计数）+ 附录来源清单（逐条标注访问日期），单源结论显式标注 ⚠️
- 服务于后续执行卡时，强制产出「预期锚点假设清单」：每条假设编号（H1…Hn）附验证方法与判定标准——后续执行卡 body 引用该清单逐条核实（证实/证伪/未触达三态回填），调研卡与执行卡之间就有了可机械验收的接口

### 2.3 开放式任务验收前移（2026-11-10 第五波调研融合）

> 来源 Loop-Back Authority（arXiv 2609.14767）：开放任务（BI 报告）配对实验，层级团队打回修订每次使清晰度 -0.14（1-5 量表）、hedging 词 +53%，而两者**首稿无差异**——损失全部来自打回修订环节。对位本机 request_changes 循环。

写作/报告/综述类**开放式产出**卡（与可验证任务相区分）：验收标准、受众、风格锚（language-standard / style-charter）、禁用词清单在**派工时全部前移进卡 body**，让首稿一次到位；request_changes 打回保留给可验证任务（代码/命令/机械验收）。判据：卡内验收以「自然语言质量描述」为主 = 本节适用；以「可执行验收命令」为主 = 不适用。注意：单一实验域（BI 报告 43 对）泛化未证，代码类任务禁用本节降打回。

### 3. 必读 context 清单纪律（maestro 核心创新）

- **强制语**："未读不开工"——worker 的 kanban_show 后第一步是按清单 read_file
- **显式最小注入**：列举必读文件，而不是让 worker 自由漫游整个仓库
- **精确到行**：对长文档标注行号区间（如 `SKILL.md:87-99`）
- **卡内路径先验活再冻结**：写进 body 的脚本/配置路径必须先验证是现役生产体（mtime 近期 + 有真实消费者证据：cron/loop/config 引用它），不是记忆面或仓库面的陈旧副本——同一路径常有多代副本共存，冻结旧副本进卡，worker 要么白跑定位、要么把改动落错文件。验证命令：`ls -l <路径>` 看_mtime + `grep -rl <路径> ~/.hermes/cron/ ~/.hermes/scripts/*.sh 2>/dev/null` 找消费者；找不到消费者的路径不许进卡，改写「先定位活体再动工」指令让 worker 自行核
- 与 BMAD M2 "Extract-don't-ingest" 联动：上游已提取 digest 的，清单指向 digest 而非原文

### 4. WHAT-not-HOW 原则

- orchestrator/父任务**只定义验收标准和约束**，不规定实现路径
- 技术决策权留给 assignee（除非是上游架构师已锁定的契约）
- 例外条款必须显式写出（"使用 pytest 不用 unittest"这类已锁定决策）

### 4.1 剩余决策空间显式化（2026-11-14 Proactive AI 6A 融合）

> 来源：Proactive AI for Superintelligent Agents 综述 §1 Figure 2（residual decision space）。
> 裁决 C1（FUSION-VERDICT-20261114，存档 shared/research/20261114-proactive-ai-6a/）。
> 概念：任务 = 显式说明部分（目标/约束/验收）+ 剩余决策空间（未被逐项说清的取舍/细节/意外/重规划）。主动性 = 在剩余空间内行使被委托的裁量权——剩余空间显式声明后，worker 才知道裁量边界在哪。

重型卡 `## WHAT-not-HOW` 段可加 `residual:` 字段，把剩余决策空间显式化：

```markdown
- residual: <明确留给 worker 自主决策的边界，如「实现路径/工具选型/文件组织自由；对外发布/依赖升级/删文件不在剩余空间内，须回报」>
```

规则：①未写 residual 时默认按 tier 收窄剩余空间（T1 宽、T3 窄）；②验收标准冻结的项 = 已从剩余空间移出的项，worker 不得重新读入；③卡被拒后重派时，打回意见指出的决策点应回写 residual（下次不再自决）；④反例：卡只写目标不写边界，worker 自作主张升级依赖版本——不是 worker 越权，是 residual 未声明（上游责任）。

### 4.2 所有权框架句（收敛/重构类编码卡，条件适用，2026-11-19 增补）

> 来源：Anthropic《Prompting Claude Fable 5.2》文档（Simon Willison 2026-11-10 转引：https://simonwillison.net/2026/Nov/10/prompting-claude-fable-52/）。数字为 Anthropic 自测（小编码任务、未独立复现），转述级引用。
> 实测语义：无所有权句时模型默认「向既有结构追加」，即使造成重复；加句后合并重复代码比例 <10% → ~75%。契约性内容（约束/边界清单）不改变这一默认——动机性框架才改变。

**术语**：收敛类卡 = 交付目标本身是减少重复/合并实现/还技术债的编码卡（重构、dedup、机制合一）。窄修复卡 = 只修指定缺陷、范围边界已显式圈死的卡。

**用法（条件适用）**：收敛类编码卡的 `## 任务契约` 段加一句所有权框架：

```text
You are the owner and long-term maintainer of this codebase, and its design is up to you.
（你是本代码库的长期 owner 与维护者，代码库设计由你负责。）
```

**适用性分级**（增强型规则，给足边界）：
- ✅ 条件适用：收敛/重构/技术债类编码卡；`acp_send(provider="claude")` 委派的 Claude 系模型（实测来源即 Claude 系）
- 🚫 不默认适用：窄修复/单点 patch 卡——此句副作用是「未经要求的关联修复」，与 §8 并行卡范围互斥、范围边界纪律直接冲突
- ⚠️ 未验证面：GLM 系 worker（kanban 卡 body 路径）无实测数据，使用时在卡内标注「效果未验证」

**✗/✓ 对例**：
- ✗ 窄修复卡加所有权句：「修这个 NPE」+ 所有权句 → worker 顺手重构周边（越界，验收打回）
- ✅ 收敛卡加所有权句：「把 X/Y/Z 三处重复解析逻辑合一」+ §4.1 residual 圈界 + 所有权句 → 主动合并且不溢出边界

**与 §4.1 residual 配对**：residual 圈定主动性边界，所有权句提高主动性。先写 residual 再加所有权句——单用所有权句无边界，单用 residual 无动机。

### 5. 协调者禁做技术决策（maestro 治理规则）

orchestrator **禁止**在任务卡中擅自指定：
- 技术栈选型（语言/框架/库版本）
- 架构模式（除非引用上游架构师产物）
- 数据库 schema 决策

涉及技术决策的任务卡必须 `parents=[架构师/需求分析师任务]`，由专家产出决策后再路由到执行 worker。
对应 maestro："YOU MUST NEVER make assumptions about or decide the technology stack"。

### 6. 多作者分章+单一统审与三层粒度（B1/B2 方法论背书，2026-09-08 增补，知识底座融合）

写 fan-out 卡时的两条增补纪律，写进对应卡 body 才生效：

- **B1 单一统审职责显式化**：多卡并行分章产出后，统审不能靠「大家自觉对齐」——最后一张合成/统审卡必须显式存在（`parents=[各分章卡]`），body 写明统一术语表核对与逐章口径检查职责。
- **B2 三层粒度入卡**：分解时区分三层——长文=独立子任务卡（单独可验收）；中篇=阶段综述/里程碑卡；短条目=共享词汇表（术语/接口名/口径定义统一定义一次，各卡 body 引用同一定义，禁止各卡自定义同名词）。
>
> 来源: synthesis-fusion-plan.md B1/B2 / physics-3books-report.md ⑦（机工社官方页「译者的话」逐章分工+张三慧统审原文）+ math-3books-report.md §2.1 [7][15]

### 7. 任务协同图五问前置（2026-10-10 增补，麦肯锡 Orchestration Chart 融合）

> 来源：麦肯锡季刊 *AI is changing work. Now it has to change the organization*（2026-10-05，Krivkovich 等）提出的 Orchestration Chart——把 Org Chart 的「谁向谁汇报」改画为「一项结果如何由人、Agent、数据和决策共同完成」的任务协同图。原文存档 `research/article-fusion-20261010/article-0-mckinsey-orchestration-chart-mission-factory.txt`。
> Hermes 对位：orchestrator 拆重型任务时天然持有协同图全部要素（分工人=assignee、Agent 能力=capability-graph/reliability、数据=必读 context、判断点=验收门/升级路径），缺的是**派卡前的显式组合检查**。本节把协同图压缩为建卡前五问。

**建卡前五问**（答不清 = 分解未完成，禁派卡）：

1. **结果归属**：要改善的具体结果是什么，哪张卡/哪个 assignee 对它负最终责任？（无 Owner 的多卡并行 = 无人对结果负责）
2. **人机分界**：链上哪些步骤交给 worker profile（机械执行/大上下文），哪些必须人拍板（Human Gate/clarify）？
3. **数据边界**：每张 Agent 卡能访问哪些数据（必读 context 清单），哪些决策点需要人确认（验收二分门）？
4. **升级路径**：卡失败/异常时向谁升级（kanban_block kind 选哪种、退回给谁修）？
5. **复用回收**：本次产出的 skill/组件/规则哪些回流共享库（收尾契约的资产回收判据）？

**落地形态**：五问答案不新建文件——Q1 写进父卡验收项 Owner，Q2/Q3 写进各子卡「必读 context」与「验收标准」，Q4 写进子卡「失败预期」，Q5 写进父卡收尾契约。均在既有节承载，不重复开节。

**触发判据**：同批 ≥3 张子卡、或跨 ≥2 个 profile、或含人审门的重型任务必须过五问；单卡轻任务跳过。

### 7.1 派工侧 Problem Framing 五判据（2026-10-21 增补，三账号调研融合）

> 来源：三账号调研融合 FUSION-REPORT.md B2（FDE07/08/10 Problem Framing 派工判据），存档 `research/wx-onto-ddd-20261021/`。与 §7 五问的分工：五问答「协同图完整吗」，五判据答「这个场景是真需求还是伪场景」——先过五判据再过五问，伪场景在派卡前拦停。

**建卡前五判据**（派工侧 5 分钟自检，全过才派卡）：

1. **数据/上下文存在吗**：worker 开工所需的输入（文件/上下文/凭据/上游产物）已存在且可访问？缺输入的卡 = 伪场景，先补输入或 block，不派。
2. **频率 ≥1 且可验证吗**：这个场景真实发生过（≥1 次实例）且产出可验证？纯想象场景（「以后可能有用」）不派。
3. **有可执行 Action（验收命令）吗**：能写出一条机械验收命令（测试/构建/grep）吗？写不出验收命令 = 目标不可检验，回 §2.1 验收项二分门改写，改不动不派。
4. **谁最终确认**：验收由谁拍板（人审门/Checker 卡/上游 orchestrator）？无确认人的卡验收悬空，禁派。
5. **异常探针——「什么时候你会不按预期做？」**：预演 worker 何时会偏离预期路径（缺输入时？验收模糊时？越界诱惑时？），每个偏离点配预置处置（§Harness 拆分要求的失败预期两字段）。答不出偏离点 = 场景理解不足，回炉。

**落地形态**：五判据答案不新建文件——①写入卡 body「必读 context」与「依赖」节，②③并入验收项（§2.1 二分门），④写进验收项 Owner（§7 五问 Q1），⑤写进「失败预期」节。均在既有节承载，不重复开节。

### 8. 多文件变更的原子 delta 执行条款（2026-12-07 并入）

> 来源：货拉拉一手原文「一次变更常牵动多个文件。AI 一口气写完，失败就全废，还不知道从哪步走偏。做法是拆成 N 个原子 delta，跑前跑后各校验一次，出问题只回退那一步」（掘金 2026-09-16，存档 `~/.hermes/shared/research/20261207-ten-article-absorption/evidence/huolala-juejin-raw/`）。

一次变更牵动多个文件时，禁止一口气写完。编码/整改类卡的 body 直接写执行方式条款：

```
执行方式：原子 delta——每步变更独立校验（语法/测试/验收命令），失败只回退该步，不带坏半成品进下一步
```

与 §5 预算字段的分工：预算管「这张卡最多花多少」，原子 delta 管「花的过程中每一步怎么落」；多文件卡两者都写。

## Pitfalls

### 1. delegate_task 目标文本禁止 `<placeholder>` 标记（2026-08-24 实证）

`delegate_task(tasks=[...])` 的 goal 字段中写 `<skill-name>` / `<TARGET>` 等尖括号占位符会被**拒绝**（报 "unexpanded template marker"），因为子代理无法解析占位符。goal 必须是完全自包含的文本——所有文件名/路径/参数必须在 goal 里写全。

```text
❌ "写入 ~/.hermes/skills/cybersecurity/<skill-name>/references/"
✅ "写入 ~/.hermes/skills/cybersecurity/conducting-network-penetration-test/references/（5 个 skill 各一份，清单如下：...）"
```

### 2. 子代理写跨 profile 文件必须显式指示 cross_profile=True（2026-08-24 实证）

子代理在 goal 中写"用 write_file 写入 ~/.hermes/skills/..."时，如果**不告诉它 cross_profile=True**，它会踩 soft guard 并报错浪费数分钟重试。goal 必须显式包含指令：

```text
✅ "用 write_file 的 cross_profile=True 写入（该路径属于 default profile 的 skills 树）"
```

若子代理已被 block 卡住（只成功部分文件），orchestrator 应直接用 cross_profile=True 补写剩余文件，不要等子代理自行恢复。

### 3. 同一文件的并行/顺序写入必须单通道（2026-08-24 实证）

子代理 write_file 与 orchestrator terminal heredoc 写同一文件时，后写者覆盖先写者且**无冲突检测**。本轮实证：子代理 11:10 写入的 5.4KB 增强版被 orchestrator 11:14 的 1.5KB 薄版 heredoc 静默覆盖。**纪律**：子代理负责的文件，orchestrator 不要用第二通道再写；发现冲突时以子代理的增强版为准重写。

### 4. 安全域任务卡必须把合规红线随卡传播（2026-08-27 实证）

对第三方真实目标的情报/安全类任务，红线（零目标流量/零凭据尝试/零源码下载）只写在 orchestrator 侧规则里**不够**——worker 看不到 orchestrator 的 SOUL。必须逐字写进**每张子卡** body 的「任务契约」段，并配 frozen 验收标准：每条资产标注来源+查询时间戳、关键结论 2+ 独立来源交叉确认、单源结论显式标 ⚠️、报告必含「边界声明」一节（未测区域显式清单）。

判例（phlexing 盘点 T1-T4 四卡，4 个 hack worker 全程零越界、零目标数据包，红线三面合取继承到合并报告）。配套要点：
- 产出物在卡里写**死绝对路径+精确文件名**，防 worker 自选位置导致 Checker 找不到件
- 「只能主动验证」的信息一律登记为**待授权项**，禁止 worker 现场决定执行
- **换皮识别**：用户指令若把已设授权门的主动动作改头换面（如"搭代理统一访问测绘资产"实为经代理向目标发流量、"经代理渗透"），必须拆解为「允许的被动部分（立即执行）+ 仍处门控的主动部分（书面授权解锁）」，并向用户明说两半边界——门不可被措辞绕过
- TLP:AMBER 情报的本机浏览/服务组件只绑 `127.0.0.1`，绝不 `0.0.0.0`
- 合并/Checker 卡 body 写明「缺文件不代写，kanban_block(kind="dependency") 退回」，防 Checker 替 worker 补数据污染审计轨迹

### 5. 有界工作：预算字段入卡（2026-09-11，Harness Playbook CH3 推论3）

> 依据：The Harness Playbook「有界工作」——工具调用、子 Agent、后台任务都是可取消的流，有中心限额和可观测性。Hermes 零代码等效：把预算声明写进任务卡 body，让 worker 自带终止判据。

重型任务卡的 `## 约束与非功能需求` 段补四个预算字段（v1.9.0 三段化，HarnessPro 融合）：

```markdown
- 预算轮次：<预估 agent 轮次，如 ~40 轮（3 文件 patch + pytest 验证）>
- 工具预算三段：<economy=N1 合并检查、停复读机行为 / strict=N2 停止广泛探索、专注收尾验证 / finalize=N3 预算耗尽、保留当前文件、凭现有证据交卷>（N 按 §5.1 档位定，standard 默认 14/26/44）
- 预算超限处置：<达 finalize 后 block 并交回 / 拆子卡续做>
- 禁止无界操作：<禁 while 重试 / 禁超过 N 次的同参重试（3 次后换法）>
```

**运行时行为契约（零代码等效）**：Hermes 无 PreToolUse 钩子，三段预算由 worker 自律执行——卡 body 写入后，worker 核对自身工具调用数（工具结果条数即计数），到 economy 阈值切换合并检查模式，到 strict 阈值收敛收尾，超 finalize 立即按现有证据收卷、不再发起新探索性调用。语义锚 HarnessPro TB2-medium `runtime/hook.py`（PreToolUse 计数→deny "预算耗尽，保留当前文件，基于现有证据交卷"）。长输出整理：连续重复行折叠为 `[previous line repeated N more times]`、超长只留头尾关键信息（terminal 工具已有 50KB 截断+落盘，折叠用于 worker 中间产物与引用整理）。

判定口径：goal_mode 卡用 goal_max_turns（工具层硬限额）；单发卡 body 写预估轮次（软限额，供 judge 与打回时引用）。**预估轮次必须给推导依据**（改动文件数×验证步骤），拍脑袋数字比不写更糟——它会让「超额」判定失去公信力。

规模估算依据：重型编码卡 body 须含 boundary 三要素（counting_scope / system_boundary / users），并可选跑 agent-task-size/v1 估算（`python3 /Users/YOURNAME/hermes-docker-sandbox/workspace/research/fpa-fusion-20260915/impl/agent_task_size.py <input.json>`）作为预算轮次推导依据；契约细节见 `~/.hermes/profiles/_shared/06-observability/agent-task-size-v1.md`（只引用，不抄公式）；收尾闭环见 budget_deviation.py（偏差回写，口径同上）。

### 5.1 任务复杂度五档配对 rubric（2026-10-23 HarnessPro 融合）

按**可观察任务特征**选档、优化期望成功/成本，禁用历史结果记忆选档（锚 HarnessPro `profile_rubric.md`，阈值锚 TB2-medium `policy.json`）：

| 档 | 语义 | 收敛/停止工具数 | Hermes 预算映射 |
|---|---|---|---|
| compact | 低推理，最小判别探针即答 | ≈4 / 8 | ≤10 轮，单发卡 |
| lean | 低推理，窄域直改 | ≈10 / 16 | ≤20 轮，单发卡 |
| standard | 中推理，常规编码/调研 | ≈26 / 38 | goal_max_turns 默认档 |
| deep | 高推理，多假设需分辨 | ≈30 / 48 | goal_mode + 提高预算 |
| research | 高推理，源码/系统重构级考古 | ≈40 | goal_mode 专项卡 |

选档证据规则：①未描述的验收器 = 质量未知，不是质量弱；②未知决定性证据默认 standard——**缺信息本身不能成为升档理由**；③数「可分辨假设数」，不数文件/命令/重试数——迭代有价值仅当描述过的探针能区分假设并改变计划；④把看门狗时限与单次探针成本计入迭代价值——只有几次全量评估能跑时，精确 oracle 也不值 deep。

### 5.2 方案类卡三档交付（帕累托输出，可选）

方案/架构/迁移类卡可要求一次产出 **Lite（省钱）/ Medium（均衡）/ Heavy（高性能）** 三档方案表——各档含成本估计与适用前提，派工方按部署预算就近选择，不再反复重跑调优。锚 HarnessPro 帕累托三档输出（Medium 档 -53% 成本近持平性能，Lite 全线超基线省钱 17.7-57.4%，转述级数字引用前回源论文）。

### 6. 上游方案混档：执行卡必须显式圈定范围

上游方案的路线图步骤表常把多个能力项绑进同一步骤（例：「步骤 1 = SOUL 增 A 节 + B 规则」，而 B 属下一优先级档）。照表直接建执行卡会把越界项一起派下去。建卡时逐条对照验收范围，把混入项显式剔除并写进任务契约（「X 不在本卡范围，已从上游步骤 N 剔除，防 scope 蔓延」）——不写明剔除，worker 会照步骤表把低优先级项一起做掉，验收随之失焦。

### 7. SOUL/config 增改类执行卡的三防线

交付物是「修改既有 profile 的 SOUL/config/references」时，任务契约必须含三条防线：

1. **patch 增节，禁整文件重写**——批量写管线曾静默洗掉 profile 自定义字段。增节用 patch 逐节落；同一节写多个 profile 时，old_string 用该文件独有上下文行做锚，撞车 3 次换锚点。
2. **改前备份到 `<profile>/backups/<file>.bak-<feature>-<日期>`，备份在位列入 frozen 验收**——回滚线先于第一笔写入落位。
3. **内容红线写成验收 grep，且禁词不取自禁令措辞**——领域禁令（如多租户「零具体孩子名、零 child-profile 指针」）落成机械命令放进卡内验收命令块，要求 worker 收卡前自跑并贴输出进 kanban_comment，orchestrator 收卡后独立重跑同组命令。禁词清单用真实敏感值（孩子本名、`children/<id>/` 路径片段），不能用禁令自身的措辞当关键词——查「孩子名」会命中「零具体孩子名」这条规则文本本身，把合规文本误报成违规。

### 8. 审批门硬隔离：需人审项降档草稿 + 反向验收 grep + 并行卡范围互斥

上游路线图把能力项标「需人审/需审批方裁决」时，既不剔除（方案内容仍有沉淀价值）也不直派落地——按判据拆两路建卡：

- **直接落地卡**：判据为「可直接落地」的项，正常建卡。
- **仅产草稿卡**：人审项的交付物只允许是 DRAFT 文档（落 reports/ 等待审目录），三处显式缺一不可：
  1. 任务契约写明「X 写入 <生产落点> = 越权，属不可接受捷径」——把禁令写进目标解释，不是约束脚注；
  2. 草稿文件头部标注 `DRAFT-待<审批人>确认后才可写入 <生产落点>`；
  3. frozen 验收含**反向 grep**：「<门控内容关键词> 于全部 <生产落点> = 0 命中」——正向验收（草稿存在且完整）与反向验收（生产落点零泄漏）同时在场。

**为什么**：审批门靠 worker 自觉守不住——「顺手把草稿内容写进生产落点」是 instruction 缺口的高频形态；反向 grep 把门从自觉变成机械，验收方收卡后独立重跑同组命令即闭门。

**并行卡范围互斥**：同批多卡触碰相邻文件域时（如 A 卡只写 references、B 卡只 patch SOUL），每卡 body 的「明确排除」段显式写「禁碰 <对方域>」，验收里加对方域零改动核对（diff 改前备份）——不写互斥，并行 worker 会把对方的活顺手做掉，验收随范围失焦。

### 8.1 人机协同交接:用户裁决变更的落点

卡片已派、worker 正在跑或刚收卡时,用户口头裁决改变卡内审批门状态(批准落地/驳回/休眠延期),这类变更按「裁决已下达」处理,**三落点缺一不可**,别再像初次派卡那样等待:

1. **调度侧守护规则立即写 orchestrator SOUL**——给未来所有 agent 立铁律(如「X 能力 Y 日期前禁写任何 SOUL」),用冻结/休眠节形式,防后续任何会话越权重开。落点选 orchestrator 的「共享规则引用」段附近,别新建文件。
2. **kanban_comment 注入原卡**——worker 在跑会下次读卡看到;已收卡的留作审计轨迹。评论必须含:新裁决内容 + 原 frozen 验收项的作废/替换关系(如「『C9 未出现在 SOUL』一条按新裁决作废,改为必须落 SOUL」)——不写明作废关系,验收方会拿旧标准打回已合规的交付。
3. **重判疑似违例前先读上下文**——终验收 grep 命中门控关键词时,先 `grep -B2 -A6` 看命中上下文:若是 worker 按新裁决写的「休眠公告节」「已批准生效」标注,是合规不是越权;只有命中的是实质落地内容才算违例。机械 grep 零命中标准在新裁决下会误伤合规交付。

**核心机制**:审批门的状态是**用户裁决**的函数,不是卡内初始判据的函数——卡会过时,裁决不会;把裁决落进 SOUL 守护 + 卡评论,是让「当前真相」始终有一处在场。

### 9. delegate_task 调研扇出：goal 编号问题法

fan-out 研究子代理的 goal 用编号问题列表（Q1..Qn）组织，每问自带数据要求（要什么字段/什么口径/什么对比维度），不用散文式目标。编号问题让 worker 返回逐问对齐、范围不漂移、验收可逐问核对。配套三件缺一不可：

- **context 注入本机实测硬约束**——子代理看不到宿主机，嵌入供给路径、可用端口、内存/磁盘预算、依赖 pin 必须逐条写进 context 并附实测证据；不带约束的 brief 产出泛互联网对比，结论对本机不可用。
- **output_schema 至少要求 `file_path` + `line_count` + `key_findings`**——落盘路径进 schema 才能机械验收（`ls` + `wc -l` 核产物在场非空），不采信 summary 自述；骨架先行与预算分段照 `deep-research-workflow` Step 3 写进 goal。
- **反方检索义务随 goal 下发**——对主推方案至少一次负面检索（怀疑者关键词），矛盾双源并列写入报告，禁择优站队。

### 10. 高风险技术假设前置 PoC 停止点（跨实现兼容类卡）

卡的核心可行性假设若属**二元可验的高风险点**（格式比特级兼容 / 跨语言互操作 / 平台原语存在性），把它做成本卡第一步 frozen 验收项，并写死停止点三要素：
1. **首日只跑 PoC 判定，不实施**——判定成本一轮，实施返工数十轮；
2. **判定不过 = 停手上报**（kanban_comment 报差异细节），附预写好的降级方案；
3. **降级方案标注「待派工方拍板，禁 worker 自行降级」**——worker 面对交付压力倾向静默换方案保交付，停止点把换方案的决策权收回派工方。

```text
❌ 高风险假设只写进前置假设节、无停止点 → 实施过半才发现不兼容，静默降级。
✅ AC-1（frozen）= 互操作 PoC：A 侧 seal → B 侧 unseal 与反向双方向各过；
   不过 → kanban_comment 报差异 + 降级方案，等派工方拍板，不继续实施。
```

配套验收形态：跨实现加密/数据格式类卡的正向验收写**双向互操作**（A→B 与 B→A 两方向都过才算过，单向通过可能是格式巧合）；配套假设节每条带复核日期（哪一步实测复核该假设）。

**派工方先跑判决性 PoC，再回写预算（判定成本 ≪ 派发等待时）**：首日 PoC 若属派工方一轮就能跑掉的二元问题（探针两侧都在本机、交换数据是测试向量），派工方亲自跑掉并把结论回写卡内，不把它留给 worker 在首日重验——回写四件套缺一不可：①kanban_comment 写明双向判定结果与库版本锁；②显式指令「跳过首日 PoC、直接实施」；③预算三段同步下调（省下的判定轮次不占实施预算，下调写进同一条 comment，卡 body 不改）；④PoC 资产落持久层（卡工作区外的仓库路径）供 worker 复用与后续卡引用。配套纪律：向用户给挂钟工期时按构成拆解（拾取等待 + 轮次×单轮耗时 + 测试跑批 + 卡间串行），禁拿拍脑袋天数硬顶；被质疑时当场消掉构成中唯一可廉价消除的不确定点再修正预期。

### 11. 墙钟验收不进 worker 运行时（2026-12-24 实证）

验收项写「连续运行 ≥24h / 观察 7 天」这类墙钟时长时，worker 在场守观察窗**必然**撞卡运行时上限被终止——这是卡设计错误，不是 worker 失误；同口径重派还会再撞。正确拆法：

1. **worker 只做三件**：构建 + 启动（作业以 detached 容器/launchd 常驻脱离 worker 进程）+ 降级链实测（mock 故障注入必跑）+ 观察手册；
2. **观察期转移**给 detached 运行体，到期跟进挂 cronjob/定时卡（写明判读命令与判据），不依赖 worker 在场；
3. **跟进定时任务必须带工具面**：定时任务默认只读工具面，到点要读卡状态/写 kanban 的跟进任务必须显式配 terminal+kanban 写面——只读哨兵看得到状态却动不了卡。

## 与其他 skill 的联动

- `scale-adaptive-routing`：路由门判定任务规模后，用本模板写 body
- `mission-coordination`：多 worker 编组时每个子卡都用本模板
- `requirement-analysis`：需求分析师的产出物是本模板"必读 context"的首要来源

### 6.1 与运行时治理宪章的联动（2026-09-15 记忆+成本融合）

派工卡的 `## 动作空间` / `## 失败预期` 两节对应两项宪章：
- **成本宪章**：cost/性能不达标时先按 `~/.hermes/bin/failure-classify.py` 归因（tool-use→收窄动作空间 / instruction→强化契约 / long-context→拆卡压缩 / plan-reasoning→升档或换路径），再修 harness；只有归因 plan-reasoning 且修法不可行才升档模型。详见 `~/.hermes/profiles/_shared/06-observability/cost-governance.md`。
- **记忆宪章**：brief 引用长期记忆/历史 handoff 时遵守读侧门——召回后强制「批判-重构」三步、失配输出 `<EMPTY>` 转自主推理、辨时间锚与来源；写入保留来源环境。详见 `~/.hermes/profiles/_shared/03-evolution-memory/memory-governance.md`。

（来源：CMU *Better Harnesses, Smaller Models*，2026-09-15 融合，存档 `research/fusion-20260915-memory-cost/`。）

## 试点卡条款（M-31+M-80，2026-11-05 融合落地）

试点/首批生产类卡（新能力首次进 fleet）的 body 除七要素外必含：
1. **评测集清单**：30-50 例或显式对齐既有 evals 集（基准名+题号），禁「跑通即验收」；
2. **采纳判据**：AI 产出采纳率 + 负责人介入说明双句（阈值参考 60%，标注「原文经验数」不写死）；
3. 冻结验收命令必含评测集实跑项。

worker 见试点卡缺上述任一项 → `kanban_block(kind="needs_input")` 并注明缺哪项。
（来源：FUSION-VERDICT-20261105 M-31/M-80，语义正本 `_shared/01-scheduling-bus/forward-deployed-protocol.md` §六。）

## 与 Hermes 的集成映射

| 集成点 | 用法 |
|---|---|
| `kanban_create(body=...)` | 按七要素模板写 |
| `kanban_create(parents=[...])` | 技术决策类任务必须 parents 到专家卡 |
| `kanban_block(kind="needs_input")` | worker 发现 body 缺要素时的标准出口 |
| `kanban_comment` | 父任务记录拆分理由 + deferred-work |
