# custom/server — 服务端扩展入口

Koa 服务端扩展层。每个域一个目录，`*-controller.ts` 挂 REST，纯函数与存储分离，`__tests__/` 与本目录同级或域内。

## 关键约定

- **域名规约（2026-10-28 K22 立规）**：**新域一律 kebab-case**（如 `delivery-contract/`、`approval-rules/`）。历史存量 151 个域为连写（`agentidentity/`、`toolresultguard/`），不批量改名——改名会打穿 `typecheck:harness` 点名清单、补丁文本与 503 个测试的相对 import；存量按需渐进。
- **域索引**：本文件只列「关键域」子集（入口/高风险/易混），不是全量清单。全量以 `ls custom/server/` 为准；新增域须在本文件登记一行「路径 | 职责」，否则视为未建档。近义域必须写清边界，先例：`approval-rules/`（规则与决策，patch 402）与 `approval-inbox/`（收件箱与历史，patch 488）；`delivery/` 与 `delivery-contract/` 属不同层，勿合并。
- **路由挂载**：新路由优先加进已挂载的 controller（如 `harness/harness-controller.ts` 已由 patch 543 挂载）；新建独立路由必须在 `patches/` 加挂载补丁并登记 series。
- **存储**：JSON/JSONL 走 `mkdir` + 原子写（tmp → rename）；SQLite 用 `node:sqlite`；测试用 env 指向 tmpdir，绝不写真实 home。
- **失败语义**：读模型 fail-soft（源缺席标 `available:false` / `null`）；执法链失败关闭（fail-closed）。两者不可混用。
- **HTTP 响应形状（2026-10-28 K19 立规）**：
  - 统一出口 `custom/server/lib/http.ts`——`ok()` / `created()` / `fail()` / `unavailable()` / `bodyOf()` / `writeDenied()`。新端点一律用它，不再手写 `ctx.body = { ok: false, ... }`。
  - 失败体固定 `{ ok: false, error: <一句话>, code?, problems? }`；`error` 是唯一的「失败原因文案」键。
  - **写操作与命令类失败必须非 2xx**（400/403/404/409/422/5xx）；**读模型的降级或业务拒绝允许 200 + `ok:false`**（客户端据 `ok` 分支），这类站点在架构棘轮里计数、只许减少。
  - `detail` / `problems` 作为**结构化载荷**（数组、字段细节）可以与 `error` 并存，不属重复键；不要把它们当文案别名合并。
  - 计数棘轮：`custom/__tests__/architecture-ratchet.test.ts` 锁 `ctx.body=` 与 `ok:false` 总量，只许下降。
- **身份**：工具上下文含 `userId/sessionId/profileId/runId`；审计可落身份标识，不可落敏感参数原值。
- **审计**：`toolpipeline/tool-hooks.ts` 是工具执行审计唯一出口；新增字段先扩展 `ToolExecAuditEntry`，再补查询面与测试。

## 关键域索引

| 域 | 职责 |
|---|---|
| `toolcontract/` | 工具契约（副作用/超时/重试/幂等/脱敏）单一事实源 |
| `executioncontract/` | 执行面契约四表（四挡权限模式/编码后端白名单/审批账本 schema/会话标识映射/事件语义/工具风险分级），正本=config/execution-contract.json；P0a 只读不写（spec 2026-11-10-execution-kernel-unification） |
| `approval-ledger/` | 统一审批账本（P0b）：append-only JSONL，三态记录同 schema（pending/resolved/exempted 只差 decidedBy）；只记不裁，fail-soft；入口层合成点=tool-hooks（Ekko 瀑布）＋mention-dispatch（@zcode 派发），后续入口逐批接入 |
| `toolpipeline/` | 工具执行瀑布：审计 → 结果围栏 → 技能治理 → 执法门 |
| `harness/` | 治理读模型（能力目录/成本账/成熟度/九层体检；`decision-rights.ts` 判断权地图与 `approval-oversight.ts` 判断负载读数，`/api/harness/decision-rights` 与 `/approval-oversight`，2026-12-19 吸收 L054，两者的文案随 `?locale=`（`zh`、`en`，缺省中文）返回、语言判定在 `read-model-locale.ts`；`requirement-autonomy.ts` 需求自主完成率读数，`/api/harness/requirement-autonomy`，2026-12-19 吸收 L056） |
| `constraints/` | 约束卡：卡片存取与启停、派单简报注入（`constraint-inject.ts`，卡片缺席或损坏不阻断派发）与派单预演；`constraint-extract.ts` 纠偏提取（`POST /api/constraints/extract`，仅超管）把人工把关记录里带说明的裁决与需要人输入窗口内人写的评论落成停用的候选卡，删过的候选记进同目录 `dismissed.json` 不再提（2026-12-19 吸收 L057）；与 `approval-rules/` 的边界：那里裁「这次放不放行」，这里存「以后派单要带上的一句话」 |
| `loop/graph/` | 图执行器、检查点、重试与停滞检测；检查点带代码位置（`code-position.ts`：仓、提交号、有无未提交改动），分叉时按记下的提交号重建工作树、副本状态改指新树，重建失败整次分叉拒绝（2026-12-19 吸收 L057） |
| `approval-rules/` | 审批规则与决策（candidates/evaluate/decide/rules；patch 402 挂载） |
| `approval-inbox/` | 审批收件箱与历史（pending 多源聚合/就地裁决/history；patch 488 挂载）；`kanban-decision-intake.ts` 是其中一个待办来源——只读扫各看板库里等授权的卡，并提供「登记并裁决」端点 `POST /api/approvals/human-gate/kanban/task/decide`（登记是系统身份、裁决是认证操作者；T2 批准必须带 `choice`） |
| `eval/` | 评测集、回放判定、发布门 |
| `delivery-contract/` | 交付六型×每型运行证据要求的单一事实源；证据种类词表与 `docs/evidence/` 目录核验（2026-12-02 运行证据闭环） |
| `runtime-verify/` | 运行证据生产者注册表：小程序真开发者工具、浏览器走查（Playwright）、服务冒烟（spawn+健康检查）；`/api/hermes/runtime-verify/*` |
| `domain-readiness/` | 业务域上下文就绪度只读读数（domain-registry 三轴指针可达性；`/api/harness/domain-readiness`，2026-12-02 吸收 L032 批二） |
| `knowledge/` | 板级共享知识图谱（`board-graph.ts`，`/api/governance/knowledge-graph/*`）与代码知识线：事实层 `code-facts.ts`（实时确定性抽取符号、内部导入、环境变量→符号、功能开关→符号）＋ `runtime-facts.ts`（运行事实与读/改/拦轨迹信号，敏感原文不外泄）＋ `rule-matrix.ts`（门禁/退役条件/回归轴/功能开关四类规则行，带 文件:行 锚点）；中间层 `knowledge-tree.ts`（专家骨架＋算法目录树、预算内渐进展开、以代码事实为准核验）、`domain-skeleton.ts`（缺省专家骨架：读根与 `custom/server`、`custom/client` 的 AGENTS.md 域索引表，读时抽取、显式骨架文件优先）与 `knowledge-address.ts`（决策焦点寻址、骨架入口优先、反向排除）；消费面 `ai-health.ts`（代码库 AI 健康度，80 分基线）与 `knowledge-calibration.ts`（过期/成文后变更/查阅后变更/骨架候选）；端点 `/api/harness/knowledge-facts`、`/expand`、`/address`、`/ai-health`、`/calibration`、`/rules`、`/runtime`，全部只读（2026-12-18 吸收 L053、2026-12-19 L055） |
| `govbus/` | 治理事件总线（append-only JSONL） |
| `evidence/` | 任务证据台账（hash 链防篡改） |
| `trust/` | 长程任务可信执行（主张三态审计/完成态双准入/工作区完整性栅栏/原子断点，fail-closed） |
| `orchestrator/` | 编排域：Trigger/Thread/订阅/Decision/Mandate/准入表/策略版本/看板事件桥/语义评估（gateway 会话）/汇总（window + 静默规则）/评估轮（patch 719 挂载 `/api/orchestrator/*`）；只做事件→授权→工单引用，不复制 kanban 与 loop 的状态机；`gate-runner.ts` 只读质量门禁运行器（节拍第五步，沙箱里跑只读 git 检查与声明的命令、结论落证据账，默认关闭，`GET /api/orchestrator/gate-runner`，2026-12-19 吸收 L057） |
| `userenv/` | profile 环境变量读写面（N01：`~/.hermes/profiles/<name>/.env` 直读直写/敏感值掩码回显/原子替换+备份/审计 jsonl；挂载补丁待后续批） |
| `team-library/` | 团队库读模型与建议选择（EvoTeam 吸收，2026-11-08）：家族＝四维身份＋候选名单＋版本史＋成败证据；只出 reuse/cold_start 建议，不接管派单（`/api/harness/team-library/*`） |
| `handoff/` | 交接契约族：质量账本（只读）/验收断言/主张回执/阶段键/团队作用域交接规则（`handoff-rules.ts` 建议注入，不阻断派发） |
| `outcome/` | 业务结果合同域（AI 原生运行模型批一，`OUTCOME_WORKBENCH=1` 启用）：合同状态机＋追加制事件哈希链＋版本绑定测量＋结算＋派单最小上下文快照＋决策画像矩阵（riskTier 判据正身在此，`approval-inbox/risk-tier.ts` 退为薄委托）；与 `approval-inbox/` 边界＝outcome 绑定条目以合同门为权威（`dual_sign_required` 双签），风险档闸只管未绑定条目；挂载补丁 804（看板列 805/审批守卫 806 为 agent 侧接线） |
| `bpa/` | 流程架构域（APQC PCF 分级＋治理体检＋PEMM 成熟度＋场景准入）：`bpa-admission.ts` 四条排除规则三态判定（业务主责/可比基线/数据合规/重大影响复核，纯函数）、`bpa-admission-store.ts` 追加式签署结论账本（可进试点/暂缓，登录身份签署、原子写）；只披露不设门——命中不阻断结果合同创建（2026-11-28 德勤方法论吸收批 D7）；节点场景准入字段（trigger/dataSources/dataCompliance/majorImpact/reviewer）经 PUT /node 整体透传，编辑器必须同步保存（漏同步=改名即丢） |
| `friction/` | 显式授权会话的对话轮摩擦分析、知识候选与Agent/技能提案；写面fail-closed，无定时扫描 |
| `contextshare/` | 团队上下文共享与知识编译（2026-12-22 L058）：个人默认私有与本人显式共享池（`pool-store.ts`，`text` 私有原文与 `sharedText` 脱敏共享副本分存，`teamKey` 绑既有 profile 授权；他人 `private` 含超管不可读、不可代共享）、共享前密钥拒绝闸与 PII 掩码（`share-safety.ts`）、L0/L1/L2 视图与刷新节流及人工 L0 保护（`layers.ts`）、规格决策/被否/总账待定与 debt 只读投影（`process-index.ts`）、确定性知识编译（`wiki-compiler.ts`/`playbook-compiler.ts`/`compile-runner.ts`：冲突尾注机械闸与人工结论写保护、禁按时间选边、`owner` 字段、内容哈希增量 noop 与失败快照回滚、来源撤回摘除与人工页 `_preserved` 归档）、命名空间写入代码守卫（`namespace-guard.ts`）、默认停用约定候选卡（`conventions.ts`）与 14 天盘点 dry-run（`cold-start.ts`）；端点 `/api/harness/context-share/*`（子路由挂 `harness-controller.ts`）；与近义域边界：`knowledge/` 管代码符号/规则事实，`friction/` 管会话摩擦评审候选，`constraints/` 存约束卡注册表，`expcandidates/` 管经验试用期，本域只管「个人显式共享→团队可读上下文与知识编译产物」 |

## 测试约定

- vitest，`// @vitest-environment jsdom` 只用于组件测试；服务端用纯 node 环境。
- 每个 env 覆盖都要在 `afterEach` 复原；临时目录 `mkdtempSync` 后清理。
- 断言写真实证据（计数/字段/顺序），不写“不抛错”式空断言。
