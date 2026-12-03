# 派发来源维与摩擦候选发现（三篇吸收 L034 实施批）

> 状态：实施规格（用户 2026-12-03 指令「根据调研结果完善AIStudio」）。上游吸收规格：`docs/superpowers/specs/2026-12-03-tri-article-absorption.md`（所属吸收轮次 L034；第二轮调研定谳见 `~/.hermes/shared/research/20261203-tri-article-absorption/REPORT-2.md` 第二、五节）。本规格不另立轮次：裁决计数、成色与记档待定项在上游规格与吸收总账 L034 行更新，这里是两件代码改动的决策事实源。
>
> 分支：feat/tri-article-absorb（未合入主干）
>
> 读者：维护 @mention 派发链与会话摩擦面的 AIStudio 开发者，以及审查本批的人。主旨是：把第二轮调研定谳的两个缺口落成可机检的代码——外部文本发起的派发不能以 yolo 起跑；摩擦候选由确定性信号置顶、仍由人决定分析什么。

- 日期：2026-12-03
- 依据：REPORT-2.md §2（L3 自动挖掘差三步）、§5.3（降权缺口对账表）；一手来源 Rakazo `docs/routines.md:70-76`、`docs/approvals.md:12-18`（存档 `rakazo-src/`）
- 对象：AIStudio（`custom/server/zcode`、`custom/server/automations`、`custom/server/kanban`、`custom/server/friction`、`custom/client/eval`）

## 变更

两件，均为收缩吸收，默认行为只在「外部文本发起且档位为 yolo 或未配置」这一格改变：

1. **派发来源维（A2-5）**。新增 `custom/server/zcode/dispatch-origin.ts`：来源词表 `DispatchOrigin`（human／external_text／internal_task）、纯函数 `effectiveModeForOrigin`、`originForAutomationSource`。`MentionDispatchService.dispatch` 的参数新增必填 `origin`，三处派发方各自声明：聊天里的人工 @mention 声明 human；看板列派发声明 internal_task；automations 按规则的事件源声明，webhook 与 git 事件为 external_text，file 与 kanban 事件为 internal_task。external_text 起的派发在会话档为 yolo 或未配置时改以 guarded 建会话，免审账本记录的 `detail` 带 origin、requestedMode、effectiveMode、downgraded，`MentionOutcome` 新增 `origin` 与 `downgraded`。
2. **摩擦候选发现（A1-13，人触发形态）**。新增 `custom/server/friction/discovery.ts`：纯函数 `scoreSession` 用四个确定性信号给一组对话轮打分，`rankSessions` 排序，`discoverCandidates` 复用 `listAccessibleSessions` 的时间窗与 `readSelectedMessages` 的二次归属复查，默认看最近 7 天内最近 30 个会话，单会话超过 600 条消息跳过并计数，不调模型、不写盘、无定时任务。新增路由 `GET /api/harness/friction/discover`。客户端 `frictionApi.discover` 与面板的「找出可疑会话」按钮、候选标记、一键勾选候选。

配套：本规格；吸收总账 L034 行计数由 2/0/14/10/3 改为 2/2/14/8/3，P099、P102 收窄为剩余范围；`docs/DESIGN.md` 4.2 与 4.8 各补一句。

## 决策记录

### D1 来源三值与映射

- human：用户在聊天里输入的 @mention（`engine-controller.ts`）。
- external_text：简报里嵌了聊天之外任何人可写的文本——automations 的 webhook 载荷与 git 提交标题。
- internal_task：文本来自仓内结构化事实——看板列派发的任务卡、automations 的文件路径与看板列事件。
- 不细分到规则级：来源由派发方按入口声明，不由简报内容推断；内容推断会被同一段文本在不同入口下反复争议。

### D2 只降一档，不降到 build

external_text 且档位为 yolo 或未配置 → guarded。guarded 仍对 credential、git_write、destructive、computer_use、mcp_external 五类必问（`custom/server/executioncontract/mode-policy.ts:10-12,26-28`）。不降到 build 的理由：build 让每次写操作都待审，无人值守的自动化会全部停在待审队列；Rakazo 对同类 run 的处置也是「跟随你的审批模式，改东西的工具要检查」，不是一律逐改必问。
残留风险如实登记：guarded 下 shell、write_file、network 三类仍按策略放行；要再收紧须改四挡契约（`config/execution-contract.json` 四挡目录逐字对齐上游），不在本批。

### D3 `origin` 必填，不给缺省值

`DispatchParams.origin` 设为必填，三个派发方在编译期被强制声明；可选字段加缺省等于「忘了传就放行」。`custom/server/zcode/__tests__/dispatch-origin.test.ts` 用变异探针锁住：删掉降档分支，则「external_text＋yolo → guarded」用例必须失败。

### D4 不动三维画像与判定向量

`classifyDecisionProfile` 的 riskTier×reversibility×externalEffect 与 `decision-vectors.json` 不改：TS 与 Python 双侧锁在同一份向量上，本批没有 Python 侧的来源来源可读（hermes 网关会话的发起平台未经采集）。hermes 侧的来源维记档 P102。

### D5 候选发现是人触发形态，L033 边界不动

L033 规格 §2 第 109 行「首轮无 cron、无环境事件监听、无自动全库扫描」保持。候选发现由人点按钮触发，带时间窗与扫描上限，响应如实报告 `scanned／total／truncated／skipped`；定时任务形态仍待用户裁决，记档 P099。

### D6 四个信号全部确定性，阈值是起始值

| 信号 | 判据 | 权重 |
|---|---|---|
| 同工具连续失败 | 同名工具连续 `ok=false` 的最长串 ≥2 | 3 × 串长（封顶 4） |
| 失败后重试 | 某轮里某工具失败后同名工具再次被调用，这样的轮数 | 2 × 轮数 |
| 单轮工具过多 | 单轮工具调用数 ≥12 | 1 × 命中轮数 |
| 高失败率 | 工具失败率 ≥50% 且该会话工具调用 ≥4 | 2 |

阈值写在 `custom/server/friction/discovery.ts` 常量并注明「起始值，无调参依据」；没有真实候选样本前不接 env、不进门禁。分数只用于置顶，不是质量结论。

### D7 候选响应不带正文

响应只有 sessionId、标题、分数、信号计数与人话理由；与 L033 存档纪律（不复制会话正文）一致。候选进入分析仍须人勾选并确认模型使用。

### D8 计数与台账

裁决计数 2/0/14/10/3 → 2/2/14/8/3（A2-5、A1-13 由记档待定转收缩吸收）。成色：两项各语义 1＋机制 1，效力待真实候选样本与真实 webhook 派发读数，不预支。默认行为变更：有（仅 external_text＋yolo/未配置一格：引擎建会话档位由 yolo 变 guarded）。

## 验证

已执行（2026-12-03，分支 feat/tri-article-absorb @ 注入态 v0.8.35/0.23.6 基线）：

| 命令 | 结果 |
|---|---|
| `npx vitest run custom/server/zcode/__tests__/dispatch-origin.test.ts` | 12/12 通过 |
| `npx vitest run custom/server/friction/__tests__/discovery.test.ts custom/server/friction/__tests__/controller.test.ts` | 28/28 通过（discover 路由走真 koa＋真 sqlite：归属过滤、时间窗、响应不带正文） |
| origin 改动波及面（squad-protocol／mention-lane／zcode-mention-dispatch／squad-rerank／automations 全部／column-automation／zcode-session-projection） | 107/107 通过 |
| `npx vitest run custom/client/eval/__tests__/friction-panel.test.ts custom/client/eval/__tests__/friction-tab.test.ts` | 25/25 通过 |
| 变异探针（origin） | 删降档分支→5 红；活跃槽恒接纳→2 红；删入口校验→1 红；还原后 12/12，文件字节级还原 |
| 变异探针（discovery） | 删连续失败计分→4 红；删排序→1 红；删消息上限→2 红；还原后 14/14 |
| `npm run typecheck:harness` | 通过 |
| 服务端 strict 工具链 `cd vendor/hermes-studio/packages/server && npx tsc -p tsconfig.json --noEmit` | 通过（exit 0）。**实物走查抓到真缺陷后补修**：`ok(ctx, result)` 直传无索引签名接口，ts-node strict 编译报 TS2345、后端起不来；vitest 与 typecheck:harness 均不拦。变异探针证实该检查能抓原缺陷（还原即红、修复即绿） |
| `npm run typecheck:client:ratchet` | 17 ≤ 基线 17，不退化 |
| 实物走查（隔离后端 8657＋种子库＋vite 8659＋Edge 无头） | 真实 API：`GET /discover` 返回种子坏会话 9 分置顶、干净会话不入候选、boundary 随响应；浏览器：点「找出可疑会话」→ 摘要「最近 7 天共 2 个会话，已扫描 2 个；可疑 1 个」、候选卡带「可疑，9 分」徽标与理由、授权框未动、一键勾选只勾中坏会话、全程 0 个 5xx（截图 `/tmp/wt-friction-panel.png`） |

走查抓到的缺陷已修：`custom/server/friction/controller.ts` 改 `ok(ctx, { ...result })`（展开成对象字面量）。教训：**新增服务端模块的验证门禁必须含服务端 strict tsc（`vendor/hermes-studio/packages/server` 下 `tsc -p tsconfig.json --noEmit`），`typecheck:harness` 不是同口径**。

## 设计文档影响

**DESIGN_SYNC: touched** —— `docs/DESIGN.md` §4.2「执行面统一契约」段补一句派发来源降档规则；§4.8「会话摩擦到资产改进」段补一句候选发现的人触发形态。两处均为行内追加，文件行数不变（技术白皮书证据行号锚定 `docs/DESIGN.md` 各节起始行，增行会漂移）。
