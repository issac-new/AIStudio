# 千问会话摩擦驱动知识、Agent 与技能自进化设计

> 吸收总账：L033（原拟 L029；主干上 L029–L032 已被他会话各批占用，本地合并时改用 L033，待定项 P086 相应改为 P094）
>
> 状态：已实施（本分支 feat/qianwen-friction-assets，未合入主干）；实施验收逐条实测见「实施验收标准」回填与「实施验证（Task 9）」节。
>
> 读者：负责会话观测、评测、知识治理、Harness 工作台与 Agent teams 正本的开发者。主旨是让真实会话中的纠正、补充与推进成为可追溯的改进输入，同时不让模型误判直接污染正式知识和 Agent 行为。

- 日期：2026-12-02
- 来源：《AI知识库自进化实践：从对话轨迹到领域资产》，璟衍，千问AI平台，2026-12-02
- 原文：https://mp.weixin.qq.com/s/KEw1vO0rMMMxd9HxIhG7XA
- 深度：全文级。正文完整提取，23 张正文图片全部下载并逐张查看；另核对 Anthropic 两篇官方参照。
- 本地原文档：`~/.hermes/shared/research/20261202-qianwen-friction-knowledge/ARCHIVE.md`
- 对象：AIStudio；输出改进项作用于知识库、hermes Agent 与技能，但本轮不改宿主活体。

## 变更

本批设计新增一条「选中会话 → 对话轮重组 → 双轴摩擦识别 → 晋升检查 → 独立评审 → 知识候选或 Harness 提案 → 既有验证与应用」链路。它不是新的定时 Agent，也不另建一套评审、探测或写盘框架。

实施范围包括：

1. AIStudio 主会话库和单个授权 profile 的会话列表、选中后显式分析和双轴摩擦读数。
2. 一条真实用户输入与其后助手、工具消息组成对话轮；本地完成噪音剥离、去重、截断与证据锚定。
3. 介入类型与问题层分别建模，无法明确判断时保留 `unclassified`，不进入自动资产生成。
4. 知识类改进项自动写入 `~/.hermes/knowledge/candidate/auto/`，状态固定为 `CANDIDATE`；Agent 与技能类改进项自动成为现有 Harness 工作台提案。
5. 知识候选经过 E1–E6 组合门、机械去重与编号检查、模板检查和独立评审；Agent/技能提案复用工作台的路径、结构、探测、人工批准、`HARNESS2_APPLY=1`、快照和回滚机制。
6. Eval Studio 新增「会话摩擦」页签，呈现选择、授权、分析、证据、评审和写入结果。
7. Agent/技能提案同时记录运行时目标与仓内 `team/` 正本对应物，并生成正本回灌补丁；本轮不自动应用活体变更，不改 `team/` 正本。

本次设计提交本身只改 `docs/DESIGN.md`、本规格、吸收总账与文档索引。总账的成色先记 `0/0/0`，默认行为变更为「无」；实施后按真实落地回填。

## 为什么不是继续扩建现有关键词雷达

现有宿主脚本 `~/.hermes/scripts/session_friction_scan.py` 只取每个会话的首条用户消息，再用固定规则匹配五类主题；它能发现少量已知重复劳动，却不能回答用户在第几轮纠正了什么、模型当时做了什么、应改知识还是改技能。`team/profiles/orchestrator/scripts/friction_scan_tick.sh` 只是这个宿主脚本的 shim，不是 AIStudio 产品内的对话轮分析面。

AIStudio 已有以下可复用能力，本设计不重复建设：

- `custom/server/incident/incident-sources.ts` 已能只读主库和 profile 会话库；当前事故报告只保留消息预览与计数。
- `custom/server/obssignals/` 已聚合 token、时延、工具结果和上下文读取；它不是用户语义摩擦分析。
- `custom/server/delivery/interventions.ts` 的介入账来自推演台账、发布门与 UAT，不覆盖真实会话逐轮纠正。
- `custom/server/eval/` 已有坏例回流、根因分类、转化漏斗和通过率门。
- `custom/server/expcandidates/` 已有经验候选、反思守卫、试用期、注入留痕与效果归因。
- `custom/server/harness/workbench/` 已有 `system_prompt` 与 `skills` 提案、结构校验、真实评测探测、双闸写盘、漂移检查和回滚。
- `custom/server/review/` 与 `custom/server/reviewgov/` 已有评论幂等、独立验证与人工审批语义。

本机只读实测表明数据源存在：主库有 8 个会话、134 条消息；另有各 profile 的 `state.db` 与 770 份 trace。上述数字只证明可采集性，不代表这些会话都已授权分析，也不作为收益基线。

## 原文保真度与三个决定性发现

1. **原文的 72% 口径不能直接继承。** 图 3 中六层计数合计 1518，五类介入计数也合计 1518。「纠正 52%」和「补充信息 20%」属于介入方式，「上下文管理 43%」属于问题层。两个正交维度相加后被解释成「72% 源于缺领域知识」，图中没有给出支持这个因果归类的交叉表。本设计分别报告两轴，不复制该结论。
2. **截图包含正文没有写全的关键约束。** 图 13 的实例中评分报告缺失直接阻断，64 分低于 90 分线，缺失脚本、references 与 evals 使技能不通过；图 15 有 `comment_id` 幂等；图 19 区分正常排队与真阻塞。这些说明自动进化必须靠机械门与幂等，而不是只靠提示词。
3. **原文收益数字不是本仓验收基线。** 38 个自动 PR、15 个人工合入、日均摩擦 20+ 降到 ≤5 是作者团队自述。原文没有公开逐条样本、统计窗口或独立复算材料，本仓只记录，不转写成预期收益。

Anthropic Managed Agents 的一手文本支持 Session 追加式事件日志、无状态 Harness、外置 Sandbox、`wake(sessionId)` 恢复与凭据隔离。Building Effective Agents 只把 Evaluator-Optimizer 定义为生成与评价分属不同模型调用的反馈循环，没有声称不同调用天然客观。因此本设计额外要求自动写入时评审身份不同于生成身份。

## 裁决矩阵

判定计数：吸收 10 / 收缩吸收 3 / 等效印证 3 / 记档待定 1 / 不吸收 3，共 20 条。

| 编号 | 原文机制 | 判定 | 本仓理由与落点 |
|---|---|---|---|
| M01 | span 重组为用户×需求下的对话轮 | 吸收 | 以授权 session 为边界重组；有任务锚时保留，无任务锚不猜。落 `friction/turns`。 |
| M02 | 去重与框架噪音剥离 | 吸收 | 本地确定性完成，过滤工具结果伪装 user、编排通知与重复消息。 |
| M03 | 用户意图、AI 行为、工具调用三源语义判断；介入类型×六层正交 | 吸收 | 两个字段独立存储和统计，禁止从一轴推导另一轴。 |
| M04 | 宁缺毋滥、人工最终确认 | 吸收 | `unclassified` 不产资产；正式知识与应用仍由人批准。 |
| M05 | PDR/ADR/规范/模块/通用目录的 E1–E6 组合 | 收缩吸收 | 不复制原文目录树；映射为决策知识、领域知识、Agent 规则、技能流程四类，E5 另做机械复核。 |
| M06 | 全库去重、权威落点与编号防撞 | 吸收 | 正式库和候选库统一索引，四档去重；加锁分配编号、原子写与内容指纹幂等。 |
| M07 | 规约化模板与五维准入审查 | 吸收 | 知识沿用现有模板；Agent/技能沿用 `validateTree`、路径和证据门。资金安全只在相关域启用。 |
| M08 | 生成与评审分上下文 | 吸收 | 自动写入要求不同评审身份；同模型只能出草案，不能宣称独立审查。 |
| M09 | 摩擦自动沉淀知识 | 吸收 | 合格知识自动进入 `candidate/auto`，不直接写 OFFICIAL。 |
| M10 | 六层问题驱动 harness 持续改进 | 吸收 | 按用户裁决扩到对应 Agent `SOUL.md` 与真实 `SKILL.md` 提案，复用工作台后续链。 |
| M11 | 环境事件 Fast Path＋Slow Path | 收缩吸收 | 本轮只有显式选中会话的本地清洗＋模型慢路径，不监听群聊、PR、CI，不夜间自动扫描。 |
| M12 | 主子 issue 联动与汇总 | 等效印证 | 看板 `task_links`、Outcome 根子任务和工作台提案已有承载，不新建主子任务系统。 |
| M13 | 脑手分离、状态外置与恢复 | 等效印证 | loop-graph 事件日志、检查点和会话持久化已有对应面；本轮不重写运行内核。 |
| M14 | Watchdog 白名单、诊断、阶梯恢复 | 等效印证 | clusterinspector、loop 停滞检测与既有恢复面承担；本轮不新增哨兵。 |
| M15 | 云端无状态 Agent Loop＋daemon 的 7×24 在线 | 记档待定 | 与选中后显式分析的首轮授权边界不同；回看是否确有跨机器长时任务需求。 |
| M16 | 自动提交知识 PR | 收缩吸收 | 自动写知识候选并生成 Agent/技能提案与正本补丁，不自动建 Git 分支、推送或创建 PR。 |
| M17 | 浏览器操作自动申请模型额度 | 不吸收 | 涉及外部账号、费用与配额边界；不是知识质量闭环的必要条件。 |
| M18 | 采集完整 LLM 思考链 | 不吸收 | 只使用必要用户正文、可见回复和工具摘要；原始思考链不是实现摩擦分类的必要输入。 |
| M19 | 52% 纠正＋20% 补充＝72% 缺领域知识 | 不吸收 | 把正交维度混为因果，图中证据不足。 |
| M20 | 从高频高返工模块小步开始并逐批复测 | 吸收 | 首轮只做一个产品链；按同 profile、同问题指纹比较后续复发，零分母返回 null。 |

M15 对应总账 P094，回看日 2026-12-30。其余本轮不做项若未来提出，必须先证明此前提已经改变，不能只换措辞重提。

## 设计

### 1. 领域模型与单一事实源

新增 `custom/server/friction/`，只承载会话摩擦领域逻辑；正式知识真值仍在知识库，Agent/技能变更真值仍在 Harness 工作台，会话原文仍只在原会话库。

核心类型固定为：

- `ConversationTurn`：`sessionId`、起止消息 id、用户正文引用、助手可见回复引用、工具摘要、任务锚、截断与去重标记。
- `InterventionType`：`correction | supplementation | progression | none | unclassified`。
- `ProblemLayer`：`context | tool_capability | workflow | project_memory | evaluation_observability | constraint_recovery | unclassified`。
- `FrictionFinding`：两个独立分类、根因、证据消息 id、置信说明、生成模型身份和目标建议。
- `AssetCandidate`：`knowledge | system_prompt | skills`、目标 profile、运行时路径、`team/` 正本路径、陈述、边界、证据、E 门结果、去重结果、独立评审结果和输出引用。

每次分析有稳定 `analysisId` 与内容指纹。重复提交同一租户、同一来源/profile、同一会话修订、同一选择范围和同一模型配置返回原分析，不重复生成资产。持久文件只存脱敏结果、计数、模型身份、哈希和证据引用，权限 `0600`；不复制完整会话正文。

### 2. 数据来源、租户与授权

- `studio` 源使用 `studioDbCandidates` 找到 `hermes-web-ui.db`，按当前登录用户过滤会话。
- `profile` 源使用 `HERMES_HOME/profiles/<profile>/state.db`；调用者必须拥有该 profile 的授权，不能通过请求体替换数据库路径。
- 每次请求最多 3 个会话、60 个对话轮；超限要求缩小范围，不静默截断后冒充全量。
- `friction/config.ts` 是本轮配置唯一读取点：上述数量上限、`FRICTION_MAX_INPUT_CHARS`（默认 20000，硬上限 60000）与 `FRICTION_MODEL_TIMEOUT_MS`（默认 30000，允许 1000–120000）只在这里解析；非法值回退默认并在响应披露。
- 客户端只提交来源、profile、sessionIds 与 `confirmModelUse:true`。模型地址和密钥只从服务端配置读取。
- 请求前显示生成与评审模型的提供方主机和模型名。请求中记录授权者、时刻、选中内容指纹和模型身份，不记录正文。
- 首轮无 cron、无环境事件监听、无自动全库扫描。

### 3. 对话轮还原与语义分析

本地解析按 `timestamp,id` 排序。真实用户行开启新轮；其后的 assistant/tool 行归入本轮，直到下一条真实用户行。工具结果即使数据库角色为 user 也不开启新轮。去除编排包装、任务通知和跨行重复；工具参数只保留必要键名与短摘要。原始思考链不进入提示词。发送前按轮保留首尾证据，输入总量达到 `FRICTION_MAX_INPUT_CHARS` 即停止加入后续内容并标 `truncated`；被截断的 finding 不能进入自动写面。

生成端使用通用结构化模型通道，配置复用 `GRAPH_JUDGE_BASE_URL`、`GRAPH_JUDGE_MODEL`、`GRAPH_JUDGE_PROTOCOL` 与 `GRAPH_JUDGE_API_KEY`；该通道支持 OpenAI-compatible `/chat/completions` 或 Anthropic `/v1/messages`，负责分类和候选起草。Eval `/v1/systemone` 只有 noul/choice/score 判定原语，不冒充文本生成器。生成输出必须是严格 JSON，服务端校验字段、枚举、消息锚点和数量。锚点不在选中范围内、根因没有证据、介入类型与问题层被合并推导，均拒绝该 finding。

「继续」「好的」等短消息不能靠关键词直接判为推进摩擦。只有上下文显示用户在催促、重试或推动停滞流程时才标 `progression`；普通确认标 `none`。推进类要生成资产，还须同问题指纹出现至少两次；纠正和补充可以单条进入后续门，但仍须完整证据。

### 4. E 门、去重与独立评审

| 资产类型 | 必备语义门 | 额外机械条件 |
|---|---|---|
| 决策知识 | E1、E2、E3、E5、E6 | 背景、选项、决定、理由、边界和证据齐全 |
| 领域知识 | E2、E4、E5、E6 | 适用场景、关键规则、使用前核对项、owner 和证据齐全 |
| Agent 规则 | E2、E4、E5、E6；共享规则另要 E3 | 目标为真实 `SOUL.md`，区分 invariant/domain，不超限、不抹除既有约束 |
| 技能流程 | E2、E4、E5、E6 | 触发条件、步骤、验证、frontmatter、引用与脚本检查齐全 |

E5 在语义判断后还必须经过机械索引。索引覆盖 `main/`、`applications/`、`candidate/` 与 `candidate/auto/`，权威顺序为正式知识高于候选知识。四档结果中只有 `fresh` 可自动写；`duplicate` 返回已有条目，`review` 转人工，`migrate` 只生成迁移建议，不自动移动正式文件。

编号按现有 `KB-CANDIDATE-<DOMAIN>-<SEQ>` 规则分配。分配前加跨进程锁，锁内重扫全库；文件用临时文件加 rename 原子落盘。相同来源指纹重放返回原路径。路径必须位于知识候选根，拒绝 `..`、绝对路径和符号链接逃逸。

生成与评审是两次独立上下文调用。自动写入要求 `(baseUrl, model)` 评审身份与生成身份不同：生成端使用上述 GRAPH 通用模型，评审端复用 Eval `/v1/systemone` 的第一评判模型和 `tauYes/tauNo`，把内容正确性、可复用性、检索友好度与适用安全规则分别作为独立 noul 问题；结构和去重仍由机械门判定，不让裁判代替脚本。两通道身份相同、评审报告缺失、任一必需项为 unknown 或不通过，都只能保留草案。密钥只从服务端 env 读取，不进响应和日志。

### 5. 知识、Agent 与技能的不同写边界

**知识。** 合格产物自动写 `~/.hermes/knowledge/candidate/auto/`，`type:knowledge-candidate`、`status:CANDIDATE`、`sourceType:ai-assisted`。正文包含脱敏问题陈述、适用范围、规则、边界和受控证据引用，不复制整段私人会话。正式晋升仍走 owner review，候选转为 OFFICIAL 后才可移动到 `main/` 或 `applications/`。

**Agent。** 目标 profile 从会话元数据得到，工作台 `surfaceKey=system_prompt`，目标为 `profiles/<profile>/SOUL.md`。调用现有 `createProposal`，保留基线摘要、改进假设、`editClass` 和证据引用。新链不直接调用 `applyProposalFile`。

**技能。** 只有真实工具/技能调用记录或用户选择才能确定技能目标。工作台 `surfaceKey=skills`，已有技能必须解析到真实 `SKILL.md`；新技能先作为草案，包含 frontmatter、触发场景、步骤、验证和引用检查。不得在多个同名技能间猜测。

**正本回灌。** 每个 Agent/技能提案增加 `runtimePath → canonicalPath` 绑定和一份针对 `team/` 正本的补丁产物。全局技能通过技能目录索引定位 `team/skills/<category>/<skill>/SKILL.md`；多个或零个匹配都必须人工选择。profile 文件映射到 `team/profiles/...`。正本与宿主脱敏差异不能静默覆盖；补丁只是人工审查输入。正式修改应先落仓内正本，再走既有安装通道到宿主。本轮实现验证只在临时 `HERMES_HOME` 和临时正本树进行。

流程、权限、脚本、子代理、自动提额与外部发布不属于自动写面。相关 finding 保留为 `manual_target_required`，不能借知识候选绕过高风险域。

### 6. API 与界面

新域逻辑与既有 Harness 路由组合，不新增上游补丁：

- `GET /api/harness/friction/sessions`：列出当前用户可分析的会话与覆盖信息。
- `POST /api/harness/friction/analyses`：同步执行一次有界分析。生成端批量调用一次；只有存在候选且配置了不同评审身份时才批量评审一次，无候选不发起空评审，同身份只保留草案。超时读 `FRICTION_MODEL_TIMEOUT_MS`。成功返回分析、发现和资产结果；写入门失败按非 2xx 返回，错误体带已持久化的 `analysisId` 供查询失败原因。
- `GET /api/harness/friction/analyses/:id`：读取脱敏分析、读数和产物链接；每次按当前用户与来源/profile 重新做归属检查，不能凭 analysisId 读取他人结果。

Eval Studio 新增「会话摩擦」页签，操作顺序为：选择来源和会话 → 查看模型与数据范围并确认 → 运行分析 → 查看介入类型和问题层两个分布 → 逐条检查证据、E 门、去重、评审 → 打开知识候选或工作台提案。源缺席、部分可用、截断与无法判断必须可见，不能显示成正常零值。

### 7. 读数与后续效果

- 覆盖：会话、消息、对话轮、去重、噪音、跳过、截断。
- 识别：五类介入与七个问题层分别计数，其中 `unclassified` 单列可见且不重复计数；不跨轴推百分比。
- 转化：草案、E 门拒绝、去重四档、评审通过/拒绝/缺席、知识候选写入、正式晋升、Agent/技能提案、探测、应用、回滚。
- 后续：同一 profile、同一问题指纹在相同来源和窗口定义下的复发数与每会话率。窗口或分母不可比时返回不可比较；没有新会话时返回 null。
- 这些变化是观察性关联。要宣称 Agent/技能改动有效，必须引用工作台真实基线、候选与留出/回归运行，不用复发曲线替代实验。

## 决策记录

- **D1 真实会话优先。** 新增对话轮级语义入口，不把推演审批介入或首条消息关键词匹配改名为会话摩擦。
- **D2 两轴正交。** 介入动机与问题层分别定义、分别验收，明确拒绝原文 72% 推导。
- **D3 显式授权。** 只有用户选中并确认后才把去噪、有界片段交给已配置模型；不默认夜间扫描，不允许客户端指定任意外发地址。
- **D4 知识与行为分轨。** 知识自动进候选区；Agent/技能只自动形成提案，正式应用保留人工批准与既有双闸。
- **D5 复用正身。** 会话读取复用 incident 路径解析，通用结构化生成复用 GRAPH 模型配置，独立准入复核复用 Eval SystemOne，Agent/技能复用 Harness 工作台，知识沿用现有模板与状态机。
- **D6 E 门按产物重映射。** 不照搬 PDR/ADR 目录；按四类实际资产列必备门，E5 机械复核与 E6 边界要求不省略。
- **D7 独立身份硬门。** 不同上下文是最低要求；自动写入还需不同 `(baseUrl, model)`。同模型只能辅助起草。
- **D8 fail-closed 写入。** 模型离线、坏 JSON、无锚点、去重冲突、评审缺席、编号冲突、路径异常和写盘失败都不产成功记录。
- **D9 不复制原文。** 会话原文留在原库；分析和知识只存必要脱敏内容、哈希与受控锚点，权限 0600。
- **D10 团队正本不漂移。** Agent/技能提案带 `team/` 绑定与回灌补丁；不直接改活体，不用运行时副本覆盖脱敏正本。
- **D11 收益不预造。** 原文 PR 与摩擦下降数字仅作来源自述；本仓从零开始采自己的覆盖、转化和效果读数。
- **D12 首轮范围封顶。** 不做 7×24、主子任务、脑手分离、Watchdog、Git 自动 PR、自动提额和原始思考链采集；已有能力只引用。

## 验证

### 本设计提交的验证

1. 规格四段、L033 声明、总账词表与待定行机检。
2. `docs/DESIGN.md` 与本规格同提交，文档索引重生成。
3. 裁决矩阵用脚本重数，必须等于 10/3/3/1/3，总数 20。
4. 原文档 23 张图片齐全，SHA-256 清单可复算；本机运行态数字来自只读查询，无正文落入仓内。
5. 本提交无产品测试新增；不得写成产品链已经通过或已经生效。

设计提交实测（2026-12-02）：

- `npm test -- custom/__tests__/absorption-ledger.test.ts`：1 份文件、14 例全部通过。
- 裁决矩阵脚本重数：20 行，吸收 10、收缩吸收 3、等效印证 3、记档待定 1、不吸收 3，与声明一致；四个必需段齐全，占位符扫描零命中。
- `node scripts/maintenance/gen-doc-indexes.mjs --write`：811 份规格全部入索引，0 problem。
- 原文档 `shasum -a 256 -c SHA256SUMS` 全部通过，图片目录确为 23 张。
- 上述结果只验证设计文档与总账，不代表任何产品实施验收已经执行。

### 实施验证（Task 9，2026-12-02）

以下为本分支实测读数（HEAD b44b8c77a + Task 9 修复提交；环境隔离约束见验收标准第 12 条回填）。

**全量验证命令（Step 3）**

1. `npx vitest run custom/server/friction custom/client/eval custom/server/harness/workbench custom/server/incident custom/server/knowledge`：64 份文件、682 例，全部通过、0 跳过（修复后复跑读数）。
2. `npm run typecheck:harness`：exit 0。
3. `npm run typecheck:client:ratchet`：exit 0（client 棘轮 17 ≤ 基线 19）。
4. `npm run build`：exit 0，verify-dist 出厂默认口令扫描零命中、index.html 4904B、assets/js 6 个。
5. `npm run regress -- --scope merge`：16 面，13 通过、3 失败、0 未执行。3 个失败全部非本批引入：`vitest` 面败于 overlay-pristine-replay（`npm run clean` 检测到 8647 端口被另一在途 worktree agent-scene-1202 的 server 占用而拒绝执行——环境受阻；该测试在本轮 13:57 首次全量时通过）；`dependency-audit` 与 `catalog-check` 在 origin/main 主工作区同命令同样 exit 1 且输出逐字节同型（studio 4 漏洞/新增 3 高危、ycode 31/新增 16 高危；本机 ZCode 4.1.2 无快照），均为存量红。

**隔离实物走查（Step 4）**

环境：临时 `HERMES_HOME=/tmp/aistudio-friction-walkthrough-home.Xi11`、`HERMES_WEB_UI_HOME=/tmp/aistudio-friction-walkthrough-webui.SSIs`（无 `FRICTION_STORE` env——storeRoot 实际为 `<HERMES_WEB_UI_HOME>/friction`，代码 custom/server/friction/service.ts:211）；合成 `hermes-web-ui.db`（2 会话×3 消息：真实纠正＋assistant＋tool_result 伪装 user 行）；GRAPH stub 19091（严格 JSON、每轮恰一 assessment、E 门四键候选）、Eval stub 19092（`/v1/systemone` noul 三问）。真实 8647/8649 被占，服务改 18647/18649。鉴权走 `HERMES_WEB_UI_DEV_BOOTSTRAP=1` 引导账换 JWT（全局鉴权中间件先于 controller，`AISTUDIO_LOCAL_OPERATOR` 不经 HTTP 直通）。

逐项实测：

1. 会话列表非零：`GET /sessions` → `available:true, total:2`，`modelDisclosure` 字段缺席（面板显示配置提示，与 DESIGN.md §4.8 一致）。
2. 未勾确认零请求：`confirmModelUse:false` → 400 `model_use_not_confirmed`，GRAPH/Eval stub 命中均 0。
3. 全链分析：`POST /analyses`（sess-1）→ 201，`analysisId=8b0ead33f1ebfc6c0708290f`，`turnCount:1`、`noiseRows:1`（伪装行正确入噪音）、interventionCounts `correction:1`、layerCounts `workflow:1`、outputs `knowledge action=fresh created:true`；stub 命中 generate=1、review=1。
4. 落盘与脱敏：`<storeRoot>/8b0ead33….json` 存在（0600），正文探针（用户原话片段）零命中；`$HERMES_HOME/knowledge/candidate/auto/KB-CANDIDATE-FRICTION-001.md` 落盘，`status: "CANDIDATE"`、confidence medium、evidence `friction:turn=sess-1:1`。
5. 重放幂等：同请求重放 → 201 且返回同一 `analysisId`，知识文件数与存档数不变；且 stub 命中保持 generate=1、review=1——终态存档直接回放，连生成端都不二次调用（强于「重放零新增」的验收线）。
6. 拒绝样本：评审 stub 改 p=0.1（≤tauNo 0.25）→ sess-2 分析返回 422 `review_rejected` 带 `analysisId=588328d0562c110a81d9f1fb`；知识目录文件数不变；存档多一份 `review_rejected` 档（分析存档，非知识候选）。
7. 读取复查：`GET /analyses/:id` → 200，读回同 analysisId、status completed。
8. 浏览器层（实施轮降级替代，同日补偿走查补齐）：实施轮无浏览器工具，曾以替代断言覆盖——dev 壳页 `http://[::1]:18649/app/eval` 200；构建产物 `vendor/hermes-studio/dist/client/assets/js/index-D2_sCG1z.js` 含 `eval-tab-friction` 与英文文案 `Session friction`；`i18n.ts` en.friction 块中文字符零残留；面板改进实验链接目标 `ia2.stage6` 的 `improve` 页签在 stage-tabs.ts:81 真实存在。同日浏览器点击级补偿走查完成：九项全部通过（读数见验收 #10/#12）。

### 实施验收标准

1. **轮重组**：真实 user、工具结果伪装 user、assistant/tool 混合、重复 span、编排噪音和边界截断各有夹具；证据锚逐条可回查。
   - 实测：`custom/server/friction/__tests__/turns.test.ts` 11 例全过（真实用户开轮、tool_result 伪装行入噪音、同 eventId 去重、编排标记过滤、截断轮失锚）；走查实测同一请求 `noiseRows:1` 与夹具伪装行数一致。
2. **语义分类**：短确认与真催促有对照样本；坏 JSON、缺锚、跨轴推导和无法判断均被拒绝；无候选时评审端零调用，同身份时只产草案。
   - 实测：`model-client.test.ts` 32 例全过（严格 JSON 拒绝、枚举值域、证据锚越界、`layer=context` 缺 layerReason 拒）；`review.test.ts` 17 例全过（无候选零 ask、同身份 draft、p 三态映射）；`service.test.ts` 14 例含零候选零评审。变异探针锚点以注释标注于 review.ts:80 与 controller.ts:10（其注解的额外键检查 fail() 在 :117）；Task 9 未重放全部变异（如实记录）。
3. **E 门有效性**：每项至少一个坏样本；逐项移除守门逻辑时对应测试必须变红。
   - 实测：`promotion.test.ts` 19 例全过，每门有坏样本（键缺失、证据短于 8 字、none/unclassified 轮支撑、progression 单指纹拒）。逐项移除守门逻辑的变异重放未在本轮执行（如实记录；负例在册）。
4. **去重与编号**：新增、重复、疑似重复、高权威迁移四路全过；两个并发写入不能取得同号或互相覆盖。
   - 实测：`dedup.test.ts` 10 例（四档判定）＋`knowledge-store.test.ts` 11 例（锁内重扫编号、原子写、来源指纹重放幂等、`..`/绝对路径/符号链接逃逸拒）全过。
5. **独立评审**：报告缺失、同身份、unknown、拒绝时知识文件与工作台合格提案均不得生成。
   - 实测：`review.test.ts` 17 例覆盖评审端不可用 fail-open 为 unknown、同身份只草案、fail 优先；走查实测拒绝场景 422 且知识目录零新增。
6. **知识端到端**：合成纠正对话经过 GRAPH 生成 stub 与 Eval noul 复核 stub 后生成符合模板的候选；重放返回同一路径，评审拒绝时目录保持不变。
   - 实测：走查③④⑤⑥——201、`KB-CANDIDATE-FRICTION-001.md` status CANDIDATE、重放同 analysisId 且文件数与 stub 命中数均不变、拒绝场景目录不变。
7. **Agent/技能端到端**：生成真实工作台 draft 提案、运行时/正本绑定和补丁；不能自动应用，多个同名技能与不存在目标必须转人工。
   - 实测：`proposals.test.ts` 25 例全过（draft 起草、`runtimePath→canonicalPath` 绑定、补丁产物、`applyProposalFile` mock 禁止、多同名/缺目标转人工）。走查未覆盖 Agent/技能分支（stub 只产 knowledge 候选，如实记录）。
8. **权限与安全**：跨用户、越权 profile、任意数据库路径、任意模型地址、路径穿越和符号链接逃逸均被拒；日志与响应不含密钥和原始会话正文。
   - 实测：`source.test.ts` 16 例（归属过滤、profile 名 400、越权 403、读时二次归属复查）＋`controller.test.ts` 10 例（额外配置键 400 `client_config_forbidden`）全过；走查实测无 token 请求 401、存档正文探针零命中。日志面的密钥扫描未专项执行（如实记录）。
9. **故障语义**：数据库缺席与无数据明确区分；写操作失败非 2xx；客户端断连取消在途模型请求，不留下半份成功产物。
   - 实测：`controller.test.ts` source_unavailable 映射 502、读模型降级 200+`available:false`；`model-client.test.ts` 32 例含超时/abort（504）与半产物不存在；`service.test.ts` 失败通道落 failed 存档并带 analysisId。断连取消的在线服务实测未执行（如实记录）。
10. **界面**：覆盖、双轴、拒绝原因和产物链接均走真实 API；零命中探针必须判失败，不能用元素存在冒充数据正确。
    - 实测：`friction-panel.test.ts` 10 例＋`friction-tab.test.ts` 5 例全过（降级文案、双轴计数直读 DTO、错误与 analysisId 呈现）；HTTP 层读数见「实施验证（Task 9）」。浏览器点击级补偿走查已完成（2026-12-02，隔离端口 18447/18449，ZCode 内嵌浏览器 dev 引导登录）：九项全部通过——页签与面板出现、会话列表非零可勾选、模型披露提示形态、授权门拦截（未勾选零请求，stub GRAPH 计数保持 0）、授权后运行（stub 计数 0→1、双轴计数与产物行呈现）、`KB-CANDIDATE-FRICTION-001.md` 落盘（status CANDIDATE、confidence medium）、幂等重放（stub 计数不增、文件数不变）、英文切换面板无中文 UI 残留、交互期控制台 0 错误；读数正本 `~/.hermes/shared/research/20261202-qianwen-friction-knowledge/walkthrough-report.md`（不入仓）。
11. **回归**：目标 vitest、`npm run typecheck:harness`、Eval/Harness/知识相邻测试面与 `npm run regress -- --scope merge` 全跑；新增测试文件登记 `config/regression-matrix.json`。
    - 实测：五条命令读数见「实施验证（Task 9）」；`friction-evolution` 轴已登记（prepush=paths，先失败断言后登记，执行器实跑 14 文件 199 例通过）。
12. **实物走查**：隔离 `HERMES_HOME`、临时知识库和 stub 模型下，用内置浏览器热更新完成全链；真实模型与真实会话只在用户主动点击后运行，不作为测试副作用。
    - 实测：隔离环境与 stub 全链走查完成（HTTP 层读数见「实施验证（Task 9）」）；浏览器点击级补偿走查同日补齐——九项通过，授权门零请求、幂等重放 stub 计数不增（存档与知识文件数均不变）、`KB-CANDIDATE-FRICTION-001.md` 落盘（status CANDIDATE、confidence medium、frictionSourceHash 64 位十六进制）、交互期控制台 0 错误，隔离端口 18447/18449（后端/vite；stub 19091/19092）；读数见验收 #10 与 walkthrough-report.md（归档于 ~/.hermes/shared/research/20261202-qianwen-friction-knowledge/）。真实模型与真实会话未触碰（浏览器走查同样全 stub）。

## 未做与未验证

- 浏览器点击级走查：实施轮曾因无浏览器工具挂账（以 dev 壳页 HTTP 200＋构建产物断言＋静态 i18n 核验替代），2026-12-02 补偿走查已完成、九项全部通过（隔离端口 18447/18449，读数见验收 #10/#12）。走查未覆盖面如实保留：首屏启动期控制台错误未采集（钩子无法早于首屏注入）、profile 源与负路径未走浏览器面（负路径由单测覆盖）。出站文案口径已裁决并落地（2026-12-02 终审挂账收口）：outputs 的 action 是固定词表，客户端按 locale 本地化（eval i18n `friction.actions` 十键 zh/en 成对，未知值原样回显不炸）；reason 保留服务端原文作次要详情（行首微标签「事实详情（服务端原文）」）；会话 title 是用户数据，保持原样不翻译——均为有意口径。测试锚：`custom/client/eval/__tests__/friction-panel.test.ts`「出站文案归一」组（词表渲染/未知值兜底/微标签双 locale/键集成对守门；变异探针删 `?? action` 兜底即红）。
- Task 8 审查遗留（2026-12-02 已清偿）：FrictionPanel 改进实验深链的 `query.proposal` 参数已由 `HarnessImprovePanel` 消费——面板直接读 `route.query.proposal`（string/string[] 兼容），提案列表就绪且 id 命中时自动定位：提案卡加 `hi__proposal--targeted` 高亮、滚动到该卡、显示定位提示（data-testid `hi-targeted-note`，「已定位摩擦改进提案 {id}」）；提案列表异步晚到时经 watch 在列表首次就绪后应用一次（applied 标记防重复，不用 router.replace 清参——stage6 query 为共享面，刷新后按残留参数重定位无害）；id 不在列表＝提案可能已被清理，静默不动作不报错。测试锚：`custom/client/ia2/__tests__/harness-improve-panel.test.ts`「提案深链定位（route.query.proposal）」组（命中/异步晚到/不存在静默/无参数不变/只应用一次五例；变异探针删 query 读取即红）。
- 复发观察读数未落地：规格 §7 的「同 profile、同问题指纹复发数与每会话率」没有跨分析统计面（本批只有批内推进类同指纹判定，promotion.ts）；总账 M20 按语义档计数。
- 尚未用真实评判模型分析任何真实会话；走查与测试全部走合成 stub；没有生成或修改真实知识、Agent、技能文件。
- 没有改宿主，没有推送或创建 PR；Agent/技能提案只在测试中验证，未产生真实工作台提案文件。
- 原文作者团队的 38/15 与 20+→≤5 未获独立复算材料，本规格只作转述并明确其限制。
- P094（云端无状态 7×24）保持记档待定，回看日 2026-12-30。

## 设计文档影响

DESIGN_SYNC: touched

DESIGN_DOCS: docs/DESIGN.md

- `docs/DESIGN.md` §2.6：评测工作台职责补「会话摩擦到资产改进」入口。
- `docs/DESIGN.md` §4.8：新增对话轮、双轴分类、显式模型授权、E 门与独立身份、知识候选和 Agent/技能提案、团队正本回灌、观察性复发读数的统一设计。
- `team/shared/research/absorption-ledger.md`：登记 L033 开工行与 P094；成色已按实施实测回填 5/12/11（语义/机制/效力），默认行为变更为「有」（会话摩擦页签随 /app/eval 默认渲染，无独立 env 门，走查与测试证实）。
- 数字总账本提交不改：尚无已实现能力、指标或数量可登记；实施新增读数时再按实际契约同步。

## 参考资料

- 原文全文与 23 张图：`~/.hermes/shared/research/20261202-qianwen-friction-knowledge/ARCHIVE.md`；正文 JSON SHA-256 为 `c85019e40cebf737adc2c91e765a1bd6c9cbeb35b20c94bda90a6b81548eb428`。
- Managed Agents：https://www.anthropic.com/research/managed-agents
- Building Effective Agents：https://www.anthropic.com/research/building-effective-agents
- 知识模板：`team/profiles/_shared/templates/knowledge.md`
- 候选状态机：`team/profiles/_shared/knowledge/candidate/README.md`
- 工作台写边界：`custom/server/harness/workbench/apply.ts`
- 工作台目标面：`custom/server/harness/workbench/surface-registry.ts`
