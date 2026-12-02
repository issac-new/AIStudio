# Agent 管理十条吸收：循环任务验证证据闭环设计

> 状态：已实施（2026-12-02，方案 A；用户「规格通过，继续实施」审阅；停留在特性分支 feat/agent-management-verification，未合入主干、未推送）；验证读数见「验证」；独立冷读未执行（子代理配额限制至 2026-12-03 11:15）。
> 来源：公众号「AI组织进化论」《你不需要当经理，但必须学会管理｜Claude工程师给的十条AI管理原则（建议收藏）》，`https://mp.weixin.qq.com/s/XQxCi7k1gBf0pJoFEy9ing`；一手原文 Addy Osmani《Your coding agents made you a manager》，`https://x.com/addyosmani/article/2119332146485891501`，首发时间 2026-11-08 07:32:13 UTC。
> 采集深度：全文级。微信正文 8,826 字符与 12 张图全部读取；X 原文 21,544 字符、104 行逐字提取并全文读取，十条原则、「Where the analogy breaks」和结语 12 个章节全部校验在位。
> 吸收总账：L029
> 读者：需要实现、审查和验收循环任务验证契约的 AIStudio 维护者。

本规格要决定的只有一件事：循环任务在什么证据下才允许称为「验证通过」。结论是按原文影响力最高的一条先修验证链，不把十条管理原则扩成十项新功能。

## 一、为什么只修验证证据

### 1. 当前代码把空验证通过写成了明确契约

`custom/client/loop/__tests__/verifier.test.ts:32-38` 断言 programmatic、judge、human、requiredFiles 全空时 `overall='passed'`。`custom/server/loop/engine/verifier.ts:104-119` 在全空输入下也会得到通过。显式 judge 没有调用方或返回 pending、且没有其他证据时同样可能通过；需要人工审批但缺 `requestHumanApproval` 时会静默跳过。

现有验证器与调度测试实测 16/16 通过，说明这是当前契约，不是偶发异常。legacy 引擎还会把无人审合同停在 submitted；graph 引擎的 persistence 对任何 passed 合同直接交付。patch 202 默认 `GRAPH_ENGINE=legacy`，但 `on` 是受支持路径，不能把影响夸大为所有现网都在自动交付。

本仓 `.loop` 与 `~/.hermes-web-ui/loop` 两个默认数据根均未发现 loops，未找到真实循环任务或受害记录。自定义 `HERMES_LOOP_DIR` 未检查，不能外推为所有环境零使用。

### 2. 原文把自检和人的判断分成两层

原文第一条要求 Agent 有可执行的验证机制并出示结果。第七条要求人保留产品、安全和发布判断。两层不能互相替代：人工批准不能把空验证合同变成正常自检通过，也不能覆盖已经失败的测试、产物或推送检查。

### 3. 其余原则多数已有等效实现

任务意图、规格、Scope-Out、共享技能、执行层强制、计划评审、工作树隔离、返工上限、会话轮换、人工审批、集中注意力和回滚/返工读数均已存在。本轮继续加这些面会制造双事实源。

## 二、原文与转述稿怎样校准

微信稿的十条原则与原文主干一致，但有以下省略：

- 第五条省略 `/batch` 把大机械改动切成 5–30 项、在独立 worktree 执行并分别建 PR 的细节；本仓已有工作树与并行边界，不需要照抄命令。
- 第六条省略 `/rewind` 同时回退代码与对话的细节；本仓已有 `custom/server/zcode/checkpoint-options.ts` 与运行时会话轮换。
- 边界节省略「同一 Agent 原型的优缺点随模型版本变化」的一项；本仓机制预算与模型更替复核已覆盖同类纪律。
- 原文明确各节大致按影响力排序，第一条是验证，不是十条平均用力。

原文中的 Wharton cognitive surrender 研究本轮没有追溯一手论文，只作为作者论证引用，不作为产品机制的事实依据。

存档：`~/.hermes/shared/research/20261202-addyosmani-agent-management/`。原文文本 SHA-256=`a5737b9c8a341b7fdfe5db3ad0adb29edeebc749668f2cc7f6a5c2ae35013210`；微信正文 SHA-256=`c2b94a7c4f5f0c724b1246d34520513fcaecf5515150c0c0c9f5cbd26eb6c903`。

## 三、十二条机制怎样裁决

判定词只用吸收、收缩吸收、等效印证、记档待定、不吸收。计数顺序同此词表；本表计数为 2/1/7/1/1。

| 编号 | 原文机制 | 本仓事实与落点 | 裁决 | 理由 |
|---|---|---|---|---|
| M1 | 给 Agent 验证工作的方法并出示证据 | `engine/verifier.ts` 空验证可通过；三个连接器写空验证 | 吸收 | 修验证器、合同生成、创建 API 与向导，用坏样本证明 |
| M2 | 目标、原因、约束、范围外与成功标准 | `custom/qgate/src/core/task-intent.ts`；`team/profiles/_shared/templates/intent.md` | 等效印证 | 已有任务意图与 Scope-Out，不新建第二套任务简报 |
| M3 | 重复纠偏写入团队规则或共享技能 | 仓规、记忆、共享技能与吸收规程已有 | 等效印证 | 不新增经验账本 |
| M4 | 只强制不可违反的事项 | hooks、deny rules、执行层权限与 `config/mechanism-budget.json` | 等效印证 | 已有硬性执法与退役预算 |
| M5 | 先计划并切分不重叠工作 | 规格先行、计划评审、worktree 纪律 | 等效印证 | 不引入 `/batch` 的平行实现 |
| M6 | 两次纠偏失败后重开；便宜回退 | `team-stop.ts`、`session_rotation.py`、`checkpoint-options.ts` | 等效印证 | 已有返工停止、轮换与双恢复 |
| M7 | 委派任务，不委派判断 | 人工审批已有，但空自检可被批准掩盖 | 吸收 | 审批恢复重跑自检；批准不覆盖失败或缺席 |
| M8 | 无人值守前定义完成、自检、边界、护栏和批准 | 预算、worktree、审批已有；创建合同缺自检 | 收缩吸收 | 本批补自检与停止条件；试点和排班授权另列 M11 |
| M9 | 扩大验证而非注意力；吞吐配反制指标 | `reviewgov/metrics.ts`、`delivery/interventions.ts`、注意力预算 | 等效印证 | 已有人工等待、返工、回滚、噪声与集中审批读数 |
| M10 | 问谁需要、怎样算成、何时停止并限制 WIP | 任务范围、看板并发和机制预算已有 | 等效印证 | 本轮也主动砍掉重复功能 |
| M11 | 新自动任务先小批试点，前几次运行有人观察 | Agnes 的经验注入有 probation，循环任务没有对应准入 | 记档待定 | P086；与 P025 的排班授权分开，另立规格 |
| M12 | 管人与管 Agent 的类比、认知投降、初级员工培养 | 属组织管理讨论，不是循环验证缺陷 | 不吸收 | 不据此新增产品机制；未核的一手研究不引用为事实 |

## 变更

### 1. 正常通过与人工判断各算什么

正常 `passed` 必须同时满足：

1. 至少一项真实执行过的自检证据；
2. 所有声明的必需检查完成并通过；
3. 交付文件与推送等附加要求满足；
4. 需要人工批准时，已有有效批准。

自检证据只取三类：

- 程序化检查真实执行，实际退出码等于 `expectedExitCode`；
- 独立评审真实返回分数并达到阈值；`pending` 或没有调用方不算；
- 调用方显式声明的确定性产物探针真实执行并通过。该探针只能证明其声明的产物条件，不能被连接器凭空生成。

推送证据只证明送达，不单独证明正确性。人工决定属于外层判断，不属于自检证据。人工批准可以决定交付，但不能把自检缺席或失败改写为正常 `passed`。

### 2. 验证结果怎样携带后续动作

`custom/server/loop/types.ts` 的 `VerificationRecord` 增加：

```ts
blocker?: {
  code: string
  detail: string
  action: 'repair' | 'escalate' | 'wait'
}
```

| 情况 | overall | blocker.action | 执行层动作 |
|---|---|---|---|
| 未配置任何自检 | failed | escalate | 配置错误直接升级，不进入 Agent 返工 |
| 自检在成功路径上不会执行 | failed | escalate | 同上 |
| 独立评审无调用方或 pending | pending | escalate | 阻断正常交付，升级为终态；不进入返工回边（尝试序号照常记录一次，但不会再次派发） |
| 需要人工批准 | pending | wait | 走现有审批中断或 submitted 等待 |
| 人工审批通道缺失 | pending | escalate | 明确报配置错误，不静默跳过 |
| 自检实际执行且失败 | failed | repair | 走既有返工与次数上限 |
| 产物或推送附加检查失败 | failed | repair | 人工批准也不能覆盖 |
| 自检、附加检查与所需批准全满足 | passed | 无 | 允许进入交付 |

`loop.verification-complete` 事件增加可选 overall 与 blocker，沿用既有事件和验证记录，不新增台账。

### 3. 合同怎样生成

`LoopInstance` 增加可选 `verificationIntent?: VerificationSpec`，作为该循环发现出的合同的默认验证要求。字段可选只为读取旧数据；新建循环必须通过服务端校验。

- `github-connector.ts`、`local-git-connector.ts`、`webhook-connector.ts` 不再写死空验证；合同没有专用配置时继承循环级验证。
- 模板含 `gateCommands` 时，创建 API 可将其转换为退出码 0 的程序化检查。
- 没有模板命令且请求也未提供有效自检时，创建返回 400，不生成空合同。
- `stopCondition` 缺省时取所选 pattern 的模板值；调用方显式给空串则拒绝。停止条件注入 `GRAPH-CONTEXT.md`，但本批不引入模型猜测停止条件是否达成。
- `custom/server/loop/engine/verification-policy.ts` 是验证配置校验、阻塞码和后续动作的唯一纯函数事实源；验证器、创建 API 与两条执行引擎不各写一套判据。

### 4. 两条执行引擎怎样一致

legacy 与 graph 共用 blocker.action：

- `repair`：沿用 attempts、handoff 与最大返工次数；
- `escalate`：直接进入既有 escalated/人工处理态，不自动返工；
- `wait`：只有 `human_approval_required` 能触发图审批中断，legacy 保持 submitted 等待。

审批恢复时重新执行自检。base 结果为 failed 时批准无效；为 pending 时保持 pending 并按 blocker 处置；只有 base passed 且人工 approved 才形成最终 passed。原合同没有自检时，人工批准不能补成正常通过。

### 5. 创建向导怎样改

`LoopCreateWizard.vue` 将目标、停止条件、自检方式、人工审批与预算放在主流程。自检可填一条或多条命令，也可显式选择独立评审；界面提示独立评审依赖服务端配置，不可用时会阻断正常交付。

创建按钮在名称、目标、停止条件和自检方式均有效前不可用。服务端重复校验，直接调 API 不能绕过。L1/L2/L3 都只调整人工介入策略，不免除自检。

### 6. 存量数据怎样兼容

- 不改写旧循环，不批量塞入 `npm test`，不默认用人工批准顶替自检。
- 旧循环缺自检时，下一次执行明确报 `verification_not_configured`；补配置后重跑。
- 可通过现有 PATCH API 补 `verificationIntent`；本批不做自动迁移和存量编辑向导。
- 有效合同的现有返工、审批、预算、worktree 和推送语义不变。

### 7. 明确不做什么

- 不做完整无人值守试点、观察期、排班授权与到期自停；M11 入 P086，P025 保持原挂账。
- 不新增独立页面、门禁包、定时器、脚本或账本；吸收总账只登记本轮，不算新机制面。
- 不改其余九条原则的等效实现，不引入另一套任务简报或指标系统。
- 不新增人工豁免自检通道，不自动推送 GitHub，不操作真实生产循环。

## 决策记录

| 编号 | 决策 | 备选 | 理由 | 类型 | 用户裁定 |
|---|---|---|---|---|---|
| D1 | 采用方案 A，完整修验证证据链 | B 只修服务端；C 同时做无人值守准入 | B 会让新任务无配置入口；C 应独立评审 | UserChallenge | approved（2026-12-02「按方案A实施」） |
| D2 | 自检与人工判断分层 | 人工批准可替代自检 | 原文两条原则各管一层，不能互相洗白 | Mechanical | approved（随 D1） |
| D3 | blocker 分 repair/escalate/wait | 所有非 passed 都返工 | 配置错误和外部不可用靠返工不会痊愈 | Mechanical | approved（随 D1） |
| D4 | judge pending/缺调用方不得通过 | pending 跳过 judge | 跳过会把必要验证缺席伪造成成功 | Mechanical | approved（随 D1） |
| D5 | 新循环必须有有效自检，API 同验 | 只改 UI | API 与连接器都可绕开界面 | Mechanical | approved（随 D1） |
| D6 | 旧任务不自动迁移、不填假检查 | 批量写 `npm test` 或 human-only | 不知道项目真实验收命令，不能造证据 | Mechanical | approved（随 D1） |
| D7 | 审批恢复重跑自检 | 只凭批准结果完成 | 防止批准覆盖失败或过期状态 | Mechanical | approved（随 D1） |
| D8 | 同批修 `expectedExitCode` 未消费 | 留到以后 | 属同一验证判定路径，修复回归面必须覆盖相邻检查 | Mechanical | approved（随 D1） |
| D9 | 试点与观察期记 P086 | 并入本批 | 涉及调度状态与授权，应独立设计和验证 | UserChallenge | approved（随 D1） |

## 验证

### 1. 坏样本与正向用例

1. 空验证合同不得通过，且不进入 Agent 返工。
2. 只有人工审批、没有自检，不得形成正常 passed。
3. 非零退出码按声明值判定；匹配与不匹配各一例。
4. judge pending、judge 无调用方均不得通过，且不烧返工次数。
5. 人工审批通道缺失不得静默跳过。
6. 自检失败后人工批准仍不得放行。
7. 自检全绿且人工批准后，审批恢复可以完成。
8. 三个连接器均继承循环级验证；合同专用配置优先。
9. 空验证 API 创建返回 400；模板 gateCommands 可形成有效默认检查。
10. 向导缺停止条件或自检配置不能创建，提交载荷包含验证要求。
11. 缺产物、未推送等附加失败不能被自检或批准掩盖。
12. legacy 与 graph 对同一 blocker 给出相同 repair/escalate/wait 处置。

### 2. 目标测试与类型检查

实现后运行并按实际变更补齐相邻面：

```sh
npx vitest run \
  custom/client/loop/__tests__/verifier.test.ts \
  custom/client/loop/__tests__/verification-policy.test.ts \
  custom/client/loop/__tests__/loop-controller.test.ts \
  custom/client/loop/__tests__/github-connector.test.ts \
  custom/client/loop/__tests__/local-git-connector.test.ts \
  custom/client/loop/__tests__/webhook-connector.test.ts \
  custom/client/loop/__tests__/loop-engine.test.ts \
  custom/client/loop/__tests__/loop-create-wizard.test.ts \
  custom/server/loop/graph/__tests__/phase-nodes.test.ts \
  custom/server/loop/graph/__tests__/verifier-bridge.test.ts \
  custom/server/loop/graph/__tests__/workspace-context.test.ts \
  custom/__tests__/absorption-ledger.test.ts \
  scripts/__tests__/regression-matrix.test.ts
npm run typecheck:harness
```

新增测试面若未被 `config/regression-matrix.json` 既有条目覆盖，必须同批登记；不得以文件名存在代替登记核验。

### 3. 变异探针与实物走查

四个变异全部执行（2026-12-02，仓外脚本 `/tmp/aistudio-loop-mutation.cjs`）：移除空验证早退、把退出码比较改回只认 0、把 graph 的 escalate 分支改回 repair、去掉审批恢复的 pending 保留。四次都让对应用例变红（用例名逐条命中），随后按字节还原，四个目标文件 SHA-256 与探针前一致。

隔离浏览器走查用本仓 `scripts/regression/run-ide-smoke-face.mjs`（一次性空 HOME、空看板、独立 `HERMES_LOOP_DIR`）：

- 空自检时「创建」按钮为 disabled；填入 `node -e process.exit(0)` 后解除禁用。
- 创建成功进入循环详情；`GET /api/loop/loops/<id>` 返回同一 `verificationIntent`（程序化检查、on-fail、assignee）。
- 直接 POST 空验证返回 400 `verificationIntent 必填：新循环必须声明自检`。
- 环境准备记录：隔离库空库首登被 Matrix 一键入口建立禁用账号后失效，用 `reset-default-login` 在隔离 HOME 创建测试管理员，并经 localStorage 注入该隔离会话完成预登录；未读取或改动任何真实账号。
- 图引擎活体合成合同走查未做（会触发真实 Agent 派发）；空验证不交付、judge pending 不交付与审批恢复语义由 `phase-nodes` / `graph-e2e` 自动化用例覆盖。

合并档回归 `npm run regress -- --scope merge`：15 面 13 通过、2 失败。失败面 `dependency-audit`（studio 新出现 3 条高危、ycode 新出现 19 条其中 16 条高危）与 `catalog-check`（本机 ZCode 4.1.2 无 `docs/superpowers/notes/zcode-412` 快照）在主干 8268a2d46 单跑同红，判存量环境红，非本批引入；未修改依赖清单或快照基线。

### 4. 实施后实测（2026-12-02）

已完成：

- 目标测试：`custom/client/loop/__tests__`、`custom/server/loop/graph/__tests__`、`custom/server/loop/engine/__tests__` 加吸收总账与回归矩阵守门，共 86 个文件 836 个用例全过。
- `npm run typecheck:harness` 通过。
- 变异探针 4/4 有效并按字节还原（见上）。
- 隔离浏览器与 API 走查完成（见上）；设计正本三条约束与吸收总账 L029 已入库。

未做 / 未验证：

- 独立冷读审查未执行：子代理配额在 2026-12-03 11:15 前受限，按项目记忆不派发；作者自审不能冒充独立审查。
- 图引擎活体走查未做（见上）。
- 未合入主干、未推送；未操作真实生产循环或真实看板。
- 存量循环未做真实数据迁移演练：本机两个默认数据根无循环记录，SaaS 列迁移只由夹具覆盖。

## 设计文档影响

DESIGN_SYNC: touched

- `docs/DESIGN.md` 的 loop-graph 契约段补入正常通过与人工判断的分层、blocker 三类后续动作、创建合同必须有自检三条设计约束。
- `team/shared/research/absorption-ledger.md` 登记 L029 与 P086；实施后成色回填为 `0/1/2`、默认行为变更为「有」。
- 新规格入库后重跑 `node scripts/maintenance/gen-doc-indexes.mjs --write`，索引为派生物，不手改计数。
