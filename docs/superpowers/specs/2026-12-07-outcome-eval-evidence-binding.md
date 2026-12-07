# 可信离线评测：Outcome 绑定、Attempt 级模型证据与同卷成本比较（2026-12-07）

> 状态：设计已获用户批准，进入实施；实测结果在收尾时回填「验证」。
> 吸收总账：L040（同日十篇文章轮占 L039，本批顺延；表二新增 P152-P154）。
> 来源：`~/.hermes/shared/research/20261207-quad-article-absorption/REPORT.md` 与 `ARCHIVE.md`；四篇全文、图片和一手核验指纹见该目录。
> 基线：`origin/main` `cb39458946a16d795faf630567cf581081ffdb19`；用户明确批准方案 1，并明确允许本任务新增不相交 worktree。

## 变更

### 三个决定性发现

1. **业务成果合同与工程评测各自成立，但没有可对账的引用。** OutcomeContract 已有价值、度量、基线、目标与证据要求（`custom/server/outcome/types.ts:37-87`），EvalRun 已冻结考卷和裁判指纹（`custom/server/eval/runner.ts:400-418`），却没有 Outcome 标识与合同版本（`custom/server/eval/types.ts:598-624`）。
2. **模型能力矩阵把手写标签当成实际执行模型。** 通用 EvalRunner 只做离线判分，`target.model` 只是输入元数据；`observationsFromEvalRuns` 却直接用它生成模型观测（`custom/server/modelcap/from-eval.ts:66-88`）。一个 EvalRun 可包含多个会话，同一会话也可换模型，所以证据必须落在 Attempt，不能只在 run 顶部补一个模型字段。
3. **同卷比较漏了成本，也没有给成本比较限定证据条件。** 聚合已有 `avgCostUsd`，RunCompare 没有这个差值（`custom/server/eval/aggregate.ts:212-227,261-269`）。成本还会受价目表与币种影响；只减两个历史数字，不能证明“同等质量下更省”。

### 交付

1. **Outcome 引用**
   - `EvalRun` 增加可选 `outcomeRef: { outcomeId, contractVersion }`；`ReplayRunInput` 接受 Outcome 引用并由服务端解析当前合同版本，客户端不能直接伪造版本。
   - 首次运行只传 `outcomeId` 时冻结当前版本；同卷复评继承原引用并要求版本仍一致。合同不存在、读取不可用或版本已变化时拒绝运行，不静默降级成未绑定运行。
   - OutcomeRef 只证明按哪版成果定义解释运行，不代替测量、结算或业务达成判定；本批的经济性结论仍是“同卷同质量下的模型运行成本比较”。未传 Outcome 的既有用法保持不变，报告明确显示未绑定。

2. **Attempt 级实际模型证据**
   - `Attempt` 增加可选 `execution`，区分 `verified / unverified / ambiguous / conflict`。只有 RunManifest 与 trace 能互相印证且覆盖样本所需全部 LLM span 时才是 `verified`。
   - 证据包含来源、实际 model/provider、覆盖的 `runIds` 与失败原因；Attempt 自身已有 `sessionId/spanRef`，不重复保存。内联证据和存量记录没有该字段时按未证实处理。
   - 对 span 样本，只要求覆盖对应 LLM span 或其工具子 span 所属执行段；对整会话样本，要求覆盖会话内全部 LLM span。多模型、执行段缺清单、时间无法映射、manifest 与 trace 模型冲突分别归入不可用于路由的状态。
   - `target.model` 保留为声明标签和展示信息，不再作为 modelcap 的事实来源。modelcap 按 Attempt 的已证实实际 model/provider 生成观测；旧运行仍可读，但未证实样本以明确原因排除。

3. **同卷成本与质量比较**
   - `RunCompare.deltas` 增加 `avgCostUsd`，沿用现有字段名以兼容 API；比较响应同时返回真实 `currency`，不假定字段名里的 USD 就是当前币种。
   - `EvalRun` 在存在成本读数时冻结 `costBasis: { currency, pricingFingerprint }`。价目指纹由 `custom/server/tokens/pricing.ts` 对已加载价目表规范化计算，仍只有这一份价格事实源。
   - RunCompare 增加 `economic`：只有同 setHash、同 setRevision、同 judgeFingerprint、同 Outcome 引用、同 k、同计价指纹，且 passAt1、unknownRatio、riskVeto、riskRate 均一致时，才给出 `lower_cost` 或 `higher_or_equal_cost`；其余情况为 `unavailable` 并返回机器可读原因。
   - 两侧成本和计价依据齐全且一致时才计算原始成本差。质量或证据不一致不阻断既有逐题和指标差展示，但禁止给出“同等质量下更省”的结论。

4. **现有界面与文档**
   - Eval 启动表单增加可选 Outcome ID；运行详情显示 Outcome 版本、实际模型证据状态和计价依据。A/B 面板增加成本差、币种、经济比较结论与不可比原因，沿用现有表单、表格和 i18n，不新增页面。
   - `docs/DESIGN.md` §3.9 与 §6.4、设计总账 §A 同步这组契约；实施收尾时更新吸收总账轮次与三条回看事项，并互指调研存档。
   - 机制预算零增量：不新增门、脚本、账本、npm 脚本或测试面，只在其 `changes[]` 记录本批和退役条件。

### 明确不做

- 不调用真实模型，不实现换模执行器，不把离线回放称为 sovereignty test。
- 不改 dispatcher，不自动刷新 modelcap，不改变现有模型路由决定。
- 不计算人工分钟、完整 TCoW、员工体验、公平分或 FTE 裁减；评审容量信号另批处理。
- 不新增 HR、组织评分、悖论评分或另一套质量—成本加权分。

### 任务卡：业务完成条件

EvalRun 能冻结 Outcome 版本，Attempt 能留下实际模型证据，A/B 能在证据齐全时比较成本；手写模型和证据不全的经济性结论被机械拒绝，既有定向测试与合并前回归通过才算完成。

### 任务卡：输入与来源

输入为 EvalSet 修订、session/span 样本、OutcomeContract 当前版本、RunManifest、L2 trace 与统一价目表。Outcome、考卷、裁判和价目均有版本或指纹；RunManifest 超保留期或 trace 缺席时只承认证据不足，不回填历史事实。

### 任务卡：工作流边界

传了 Outcome 就必须成功冻结版本；模型证据失败不阻断既有离线判分，但阻断 modelcap 消费；经济性结论硬依赖全部兼容与质量条件。整个流程不等待新的模型调用或人工审批。

### 任务卡：工具与副作用

只读 Outcome、RunManifest、trace 和价目，唯一写副作用是沿用现有通道追加 EvalRun；不调用外部模型、不改 dispatcher、不写宿主。重复读取不产生新事实，运行落账沿用既有 runId 幂等边界，不新增重试。

### 任务卡：结果与证据

结构化返回 `outcomeRef`、`execution`、`costBasis`、`deltas.avgCostUsd`、`economic.verdict/reasons`；实际模型可回指 Attempt 的 session/span 与覆盖 runIds，成本可回指统一价目指纹。

### 任务卡：异常与恢复

Outcome 缺失或版本变化拒绝创建/复评；证据缺失、混合或冲突只让对应 Attempt 退出 modelcap；比较证据不足返回 unavailable。旧记录保持可读，回滚本批即恢复原有投影和比较行为，不删除已保存记录。

### 任务卡：验收反例

手写 target.model、混合模型、manifest/trace 冲突、Outcome 或裁判版本漂移、价目变化、风险缺失、成本缺失补零都必须判失败；span 样本不得被同会话无关 span 误伤。

## 决策记录

| # | 决策 | 理由 | 否决的备选 | 可逆 |
|---|---|---|---|---|
| D1 | 本批只做离线证据绑定与比较披露 | 先消除错误事实源，再考虑真实换模和自动路由 | 直接做真实换模或自动刷新矩阵（超出授权，涉及费用与执行隔离） | 是 |
| D2 | Outcome 版本由服务端在运行时冻结；复评版本变化即拒绝 | 客户端自报版本不可信；复评改变合同语义后不能再叫同成果比较 | 接受客户端自报版本或自动升到最新版 | 是 |
| D3 | 模型证据落在 Attempt，并覆盖样本所需的全部相关 span | 一 run 可有多会话，整会话也可换模型；run 级单模型会错误归因 | 只在 EvalRun.target 增加 `actualModel` | 是 |
| D4 | `verified` 必须同时有 RunManifest 与 trace 覆盖且相互一致 | RunManifest 只保留 14 天，trace 可缺 model；任一单源都不能证明全部执行面 | 只看 header.model、只看手写 target.model 或事后猜测历史模型 | 是 |
| D5 | 未证实、混合和冲突样本排除出 modelcap，旧运行仍可读 | 路由事实必须宁缺毋假；排除不等于删除历史证据 | 为保样本量继续接受手写标签 | 是 |
| D6 | 声明标签与实际模型并存但不混用 | target.model 可能用于展示或别名；实际路由只认 execution.model | 用 target.model 覆盖实际模型，或要求两者字符串必相等 | 是 |
| D7 | 原始指标差与经济性结论分层 | 证据不全时仍有诊断价值，但不能升级为“同等质量更省” | 任一字段不一致就隐藏整个 A/B 报告，或无视差异仍下经济性结论 | 是 |
| D8 | 质量等价要求 k、passAt1、unknownRatio、riskVeto、riskRate 全部一致且风险有实测 | 缺风险读数不能证明质量约束相同；质量不同只展示差异，不包装成等质量 | 只看通过率，或用容差掩盖风险缺失 | 是 |
| D9 | 成本比较冻结币种与价目指纹 | 历史成本由当时价目产生，跨币种或跨价目相减没有意义 | 永远直接相减 avgCostUsd；另建一份价目快照 | 是 |
| D10 | 缺失证据返回 null/unavailable 和原因 | 遵守 fail-soft，不把缺成本、缺 Outcome、缺裁判或缺风险补成通过 | 缺失补零、默认同等或默认价格一致 | 是 |
| D11 | 复用现有 Eval 页面与测试文件 | 避免新页面、新测试面和机制预算膨胀 | 新建独立“智能经济学”模块 | 是 |
| D12 | 不强制声明标签与实际模型同名 | provider 别名、内部模型 ID 与展示名可合法不同；冲突判断只看实际执行证据之间是否一致 | 把 target.model≠execution.model 直接判 conflict | 是 |

### 数据流与错误语义

1. 启动运行：服务端解析 Outcome 当前版本并冻结引用；无法解析即返回问题列表，不创建 EvalRun。
2. 样本判分：Attempt 先按既有流程取证据；执行证据解析只读 RunManifest 和 trace。证据解析失败不改变既有判分结果，但该 Attempt 不得进入 modelcap。
3. 运行落账：Outcome 引用、Attempt 执行证据和成本依据随 EvalRun 一起持久化，避免 RunManifest 过期后事实消失。
4. 能力投影：modelcap 逐 task 取 sampleIdx=1 的 Attempt，只消费 `execution.status=verified` 的 model/provider；其余按 `execution_unverified / execution_ambiguous / execution_conflict` 记录拒绝原因。
5. A/B 比较：先计算既有逐题与指标差，再独立评估成本差和经济性结论；任一新检查失败不回写或改变旧字段。

## 验证

### 验收判据

- Outcome：首次运行冻结当前合同版本；复评继承引用；合同缺失、读取失败、版本变化均被拒绝；未绑定运行保持旧行为。
- 模型证据：单模型且全部相关 span 有 manifest 覆盖为 verified；整会话漏一个执行段、混合两个模型、时间缺失、manifest/trace 冲突、只有 target.model 五类负例分别成立；span 样本不被同会话其他无关 span 误伤。
- 能力投影：verified Attempt 使用实际 model/provider；手写 target 不再生效；旧记录可读但被排除；不同 Attempt 的模型不会串到同一 run 的所有任务。
- 成本依据：相同价目规范化内容得到相同指纹，价格或币种变化得到不同指纹；缓存中的实际用价与指纹来自同一表对象。
- A/B：成本差只在两侧成本与计价依据齐全一致时产生；setHash、setRevision、judgeFingerprint、Outcome、k、价目、质量或风险任一不满足时 economic=unavailable 且原因准确；全部满足且质量一致时才给成本高低结论。
- 兼容：未传 Outcome、内联证据、旧 EvalRun 和原 RunCompare 字段保持可读；除 modelcap 不再接受未证实模型外，既有运行与判分行为不变。
- 客户端：可提交可选 Outcome ID；旧运行显示未绑定/未证实而非假绿色；成本与不可比原因有中英文，窄屏不破坏现有表格布局。

### 必跑命令

实施前基线 `npm test` 已通过：1344 个测试文件通过、6 个跳过，11587 个用例通过、15 个跳过，0 失败（360.25 秒）；这只能证明基线可跑，不能替代本批功能验收。

实测读数（本批实施后回填）：

- 定向测试 12 个文件 89 例全过（pricing 13、eval-evidence-binding 21、eval-v2、eval-regression、origin-replay、modelcap from-eval 7、modelcap route、runmanifest、eval-compare-cost 2、eval-baidu-report 7、eval-view-origin 4、eval-client），0 失败。
- `npm run typecheck:harness`：0 错误。
- `npm run typecheck:client:ratchet`：17 ≤ 基线 17。
- `npx vitest run scripts/__tests__/regression-matrix.test.ts`：48 例全过（新增测试文件由 vitest 轴 `custom/**/*.test.ts` 通配覆盖，未新增测试面）。

合并前回归（`npm run regress -- --scope merge`）：首轮 16 面 15 过 1 失败，失败面为 vitest——`architecture-ratchet` 的 K19 棘轮因本批新增 4 处纯函数 Result 联合字面量超限（1073→1077），按棘轮惯例上调上限并归因（提交 cc66eaa）后该用例通过。复跑期间因并发提交设计索引致 HEAD 漂移，`release-gate` 的「receipt.commit==HEAD」断言失败（环境性，非代码缺陷）；在干净树（HEAD 固定为 cc66eaa）上重跑 vitest 面：**1346 个测试文件通过、6 个跳过，11617 个用例通过、15 个跳过，0 失败（195.15 秒）**。其余 15 面（typecheck-harness、typecheck-client、build、qgate、budget、invariants、python、skill、audit、release、ycode 等）首轮全过。

```bash
npx vitest run \
  custom/server/tokens/__tests__/pricing.test.ts \
  custom/server/eval/__tests__/eval-evidence-binding.test.ts \
  custom/server/eval/__tests__/eval-v2.test.ts \
  custom/server/eval/__tests__/eval-regression.test.ts \
  custom/server/eval/__tests__/origin-replay.test.ts \
  custom/server/modelcap/__tests__/from-eval.test.ts \
  custom/server/modelcap/__tests__/route.test.ts \
  custom/server/runmanifest/__tests__/run-manifest.test.ts \
  custom/client/eval/__tests__/eval-compare-cost.test.ts \
  custom/client/eval/__tests__/eval-baidu-report.test.ts \
  custom/client/eval/__tests__/eval-view-origin.test.ts \
  custom/client/eval/__tests__/eval-client.test.ts
npm run typecheck:harness
npm run typecheck:client:ratchet
npx vitest run scripts/__tests__/regression-matrix.test.ts
npm run regress -- --scope merge
```

### 变异探针

实测结果（逐个变异 → 跑定向测试 → 判红 → 还原）：

- 让 modelcap 重新读取 target.model：`from-eval` 的「用实际 model/provider」用例判红。✓
- 忽略 manifest 缺席（manifest_missing 改判 verified）：`executionForSample` 的 manifest_missing 用例判红。✓
- 删除 judgeFingerprint 检查：economic 的 judgeFingerprint 漂移用例判红。✓
- 删除价目指纹检查：首跑未判红——守门只断言 verdict=unavailable，没断言原因，被「成本读数缺席」蒙混。已加强该用例（断言原因含 costBasis，提交 db78307），加强后重做判红。✓
- 删除 riskRate 缺失检查：economic 的 riskRate 缺失用例判红。✓
- 探针全部还原，`git status` 无残留。

### 未覆盖与待裁决

- **模型证据口径待裁决**：规格 D4 原判「verified 需 runmanifest 与 trace 互证」。本机实测 `~/.hermes-web-ui/run-manifests` 目录不存在、运行清单 0 条，而 144 个有模型调用的会话共 4103 条 LLM span 全部带具体 model/provider（138 个单一模型、6 个中途换模型）。按原判实现后，本机现有样本都会判未证实（manifest_missing）。已把判定口径集中在 `execution-evidence.ts` 的 `EXECUTION_REQUIRE_RUNMANIFEST` 常量，trace 事实与口径分离持久化；若裁决改为「trace 为主、清单旁证」，改一行常量即可，历史 EvalRun 不用迁移。该取舍已提问但未获裁决，按规格原判落地。
- **本机评测库无可用 trace 样本**：19 次运行、36 个样本全是内联证据，基于会话 trace 的样本 0 个、带成本读数的 0 个。本批功能只能靠测试夹具与真实 trace 只读试算证明，评测库里还没有真实样本跑过新链路。
- **HBS 论文全文未取得**（403）；IBM AskHR 与客服案例一手材料未取得；Google 当前组织与 Prasad Setty 近期观点的一手出处未取得；Artificial Analysis 动态名次未核实。这些不影响本批机制落地，但相关数字未写成产品规则或阈值。
- **真实换模、完整 TCoW、Experience/Equity** 三项按规格「明确不做」未实施，已入吸收总账 P152-P154 带回看日。

## 设计文档影响

DESIGN_SYNC: touched

- `docs/DESIGN.md` §3.9：补 OutcomeContract ↔ EvalRun.outcomeRef、Attempt.execution 与 costBasis 的权威来源和跨域消费关系；明确 target.model 不是模型路由事实。
- `docs/DESIGN.md` §6.4：补可信离线评测边界——本批不做真实换模、不接自动路由；未证实样本排除出 modelcap；经济性结论只在全部兼容与质量条件满足时成立。
- `docs/superpowers/specs/2026-10-23-swarmstudio-design-ledger.md` §A：增加 Outcome 引用、Attempt 模型证据与计价依据三项稳定契约，不修改既有跨域契约数量。
- 收尾同步：`team/shared/research/absorption-ledger.md` 写本轮与三条回看事项；`REPORT.md`/`ARCHIVE.md` 补仓内规格与实施落点互指。真实换模、完整 TCoW、Experience/Equity 三项不进入本批实施。
