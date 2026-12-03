# 三篇微信文章吸收（AIDE／Rakazo／PStack 24 条）——停止终态核对与原则索引

> 吸收总账：L034（候选；落账时按主干最大号顺延）
>
> 状态：已实施（本分支 feat/tri-article-absorb，未合入主干）
>
> 读者：决定本轮做哪些、不做哪些的 AIStudio 维护者，以及后续实现、审查和验收的人。主旨是：三篇材料里只有两件值得本轮落地，其余按等效印证、记档待定或不吸收处理，避免重复建设。

- 日期：2026-12-03
- 来源与原文存档：`~/.hermes/shared/research/20261203-tri-article-absorption/`（ARCHIVE.md、REPORT.md、三篇 JSON/纯文本/图片）
- 深度：A1/A2 全文级（正文＋全部图片逐张核验）；A3 全文级（pstack 源码级前轮 L008 已有，本轮同源接续）
- 对象：AIStudio（含仓内 `skills/swarm-yuan/` 技能本体）

## 变更

本批只做两件，均为增量、默认行为不变：

1. **停止推演后的终态核对（A1-7）**。新增 `custom/server/simcenter/stop-audit.ts`：停止前采集进程快照（毫秒级 `ps`），停止后再次采集，按 PID 差异与命令标记识别残留子进程；`custom/server/simcenter/sim-launch.ts` 的 `POST /api/harness/sim-launch/stop` 返回只读 `audit` 字段，`GET /status` 保留最近一次停止审计。停止信号语义不变（仍 SIGTERM；1.5 秒内未退出才在 10 秒后补 SIGKILL），响应最坏多等 1.5 秒用于终态核对；审计不参与 kill 决策。
2. **PStack 24 条原则索引（A3-1）**。在 `skills/swarm-yuan/references/pstack-methodology.md` §五补一张 24 行索引表：原则名、所属组、一句话核心、与仓内 `p-*` 卡的对应关系。只补命名词表，不改门禁、不改 `facts.conf` 计数、不新增产物。

配套：本规格、吸收总账 L034 行与记档待定项、`docs/DESIGN.md` §2.5 一句能力说明（停止后终态核对）。

实施批追加（2026-12-03，用户指令「根据调研结果完善AIStudio」，决策见 D8，细节见实施规格 `2026-12-03-dispatch-origin-friction-discovery-impl.md`）：

3. **派发来源维（A2-5，收缩吸收）**。`custom/server/zcode/dispatch-origin.ts`；`MentionDispatchService.dispatch` 的 `origin` 必填并经三个派发方声明；external_text 起的派发在会话档为 yolo 或未配置时以 guarded 建会话；免审账本 `detail` 带来源与降档；`docs/DESIGN.md` §4.2 一句。
4. **摩擦候选发现（A1-13，收缩吸收，人触发形态）**。`custom/server/friction/discovery.ts`、`GET /api/harness/friction/discover`、面板「找出可疑会话」；四个确定性信号，零模型零写盘无定时任务；`docs/DESIGN.md` §4.8 一句。

## 决策记录

### D1 本轮只落两件（用户令“深入调研并完善”，未指定深度；按推荐小批执行）

三篇共对账 29 项机制：吸收 2、等效印证 14、记档待定 10、不吸收 3。完整矩阵、锚点与理由见 `~/.hermes/shared/research/20261203-tri-article-absorption/REPORT.md`。只选“当天可验证、不新增基础设施、有真实缺口”的两件；其余大项不硬塞。

### D2 停止终态核对采用“停止前后 PID 快照差异”，不改进程组

不把 `detached` 改成 `true`、不改进程组 kill：那会改变既有信号语义与平台行为。做法是停止前记录进程树（按 `SIM_ROOT`/`RUN_ID`/父子关系标记），停止后复查；子进程被重新挂到 launchd 后仍可按停止前记录的 PID 与命令标记识别。审计只读，不参与 kill 决策。

### D3 PStack 索引只补词表，不扩机制

L008 已落 `pstack-methodology.md`（24 张卡实读、6 张卡细则、引用契约）与 `assets/principles-template.md`。本轮只补 24 条命名词表，供后续写卡/引用时查名；不新增 `principles/p-*.md`、不改 `check_skill_budget` 判据、不新增门禁。**不升技能版本**：仅参考档补索引，不改生成行为、门禁、产物与 `facts.conf` 计数；版本进位留给下一个发布轮，避免触发 16 处版本载体与测试联动。

### D4 记档待定项与回看触发

对应吸收总账 P095–P104（逐条一项一行）。

| 编号 | 事项 | 回看日 | 触发条件 |
|---|---|---|---|
| A1-8 | 生成后独立自审＋检出率 | 2027-01-03 | 自审成为 loop 合同字段并有真实 findings 数据 |
| A1-9 | 知识语义层三分类＋域级召回 | 2027-01-03 | 需求影响推演（`custom/server/impact/requirement-impact.ts`）的实体命中需要给出代码落点；data 域另按 `team/profiles/data-arch/references/metric-dictionary.md` 自带判据（指标数 >100 或 ≥2 个独立消费端）走，不以 knowledge 指针非空为条件（D7） |
| A1-10 | LLM Wiki/资产白皮书编译 | 2027-01-03 | 候选链稳定输入且有人审 owner |
| A1-11 | 知识采纳/纠错回灌与召回准确率 | 2027-01-03 | 知识候选出现采纳/纠错读数，或需要 precision/recall 基线 |
| A1-13 | L3 线上 badcase 自动挖掘 | 2027-01-03 | 人触发的候选发现已收缩吸收（D8）；定时任务形态仍待用户裁决允许一个不调模型的只读调度器；多模型校准另议 |
| A1-14 | 跨域数据总线 | 2027-01-03 | 出现一个具体问题需要同时看会话、工具调用、审批与交付记录才能回答；会话标识映射只有契约常量、无存储无写路径（D8 采集订正），投影只能以 runId 与派发账本的 sessionId＋commandId 为连接键 |
| A2-3 | 触发统一＋命令/应用 watch（上游现为六类，文章称五类） | 2027-01-03 | automations 授权判定接入生产调用（P025 收口） |
| A2-5 | 统一权限降权链 | 2027-01-03 | zcode 派发链的来源维已收缩吸收（D8）；剩余为 hermes 网关会话的来源维与审批收件箱按来源收紧，等派发 run 首次获得写记忆、技能或例行的能力 |
| A2-8 | @all/bot 私聊/first responder | 2027-01-03 | 多 Bot 群聊成为产品面需求 |
| A2-10 | Page 可分享链接 | 2027-01-03 | 出现对外分享交付物需求 |

### D5 不吸收三项

- A2-1 常驻 Bot 实体：AIStudio 是桌面研发工作台，不是多 Bot 托管平台；上游 Bot=Profile 已覆盖。
- A2-2 每 Bot 电脑/沙箱 provider/home 快照：L031 已裁决不做每 Bot 独立 X11/VNC 桌面；现有 OS 沙箱与租约满足命令级隔离。
- A2-11 Team vs Private 电脑：无 space 模型；profile/workspace 级隔离已覆盖。

### D6 裁决计数与成色

裁决计数（吸收/收缩吸收/等效印证/记档待定/不吸收）＝2/2/14/8/3（2026-12-03 实施批由 2/0/14/10/3 改：A2-5、A1-13 由记档待定转收缩吸收，见 D8）。成色：语义 1／机制 3／效力 1（A1-7 机制＋效力：真实子进程停止测试；A3-1 语义；A2-5、A1-13 各机制：代码＋测试＋变异探针，效力待真实 webhook 派发与真实候选样本读数）。默认行为变更：有（仅 external_text 发起且会话档为 yolo 或未配置一格：引擎建会话档位由 yolo 变 guarded；其余格与首轮停止终态核对均不改默认行为）。

### D7 第二轮调研：Rakazo 源码复核与四条触发条件修订

第二轮只读调研（2026-12-03，报告 `~/.hermes/shared/research/20261203-tri-article-absorption/REPORT-2.md`）两项产出，均不改代码、不改裁决计数：

1. **A2 采集深度升为源码级。** 上游 `github.com/elie222/rakazo` 现为 public（10,849 star，HEAD `640d0da3c91c`，v0.18.0 发布于 2026-12-02T19:31:56Z），五份产品文档快照与 SHA-256 存档于研究目录 `rakazo-src/`。文章「五类触发」与上游 `docs/routines.md:29-68` 的六类（schedule / change-watch / webhook / git event / email / Slack message）不一致，其余机制逐条印证。
2. **四条记档待定的触发条件按源码对账改精确**（上表 A1-9、A1-13、A1-14、A2-5），对应吸收总账 P096、P099、P100、P102。四项设计预案（L3 只读候选队列、数据总线读侧投影、语义层「概念→载体」注册表泛化、决策矩阵 `origin` 维）只记档不实施，每项以一个尚未成立的前置条件为前提。不另立 L035。

### D8 实施批：A2-5 与 A1-13 转收缩吸收

用户 2026-12-03 指令「根据调研结果完善AIStudio」后，按 REPORT-2.md 推荐顺序落两件，决策细节与验证以实施规格 `docs/superpowers/specs/2026-12-03-dispatch-origin-friction-discovery-impl.md` 为事实源：

1. **A2-5 派发来源维（收缩吸收）。** `custom/server/zcode/dispatch-origin.ts`；`MentionDispatchService.dispatch` 的 `origin` 必填，三个派发方各自声明；external_text 起的派发在会话档为 yolo 或未配置时以 guarded 建会话，yolo 活跃槽不接纳外部文本并入。不动三维画像与 `decision-vectors.json`。
2. **A1-13 摩擦候选发现（收缩吸收，人触发形态）。** `custom/server/friction/discovery.ts`＋`GET /api/harness/friction/discover`＋面板入口；四个确定性信号，零模型零写盘无定时任务，L033 §2 第 109 行边界不动。
3. **事实订正。** REPORT-2.md 初稿称会话标识映射「写路径在 runtime/gateway」，系同名异义误判：`gateway/session_identity.py` 是入站事件的路由身份；`execution-contract.json` 的五种会话标识映射全仓只有契约常量（`custom/server/executioncontract/index.ts:34-37`），无存储无写路径。A1-14 维持记档。
4. **不做的。** 语义层（A1-9）等消费方提需求；数据总线（A1-14）无连接键可依；候选发现的定时任务形态仍待用户裁决。

## 验证

已执行：

| 命令 | 结果 |
|---|---|
| `npx vitest run custom/server/simcenter/__tests__/stop-audit.test.ts custom/server/simcenter/__tests__/sim-launch.test.ts` | 15/15 通过（含坏样本：残留 PID 被识别；采集失败不判干净） |
| `npx vitest run custom/__tests__/absorption-ledger.test.ts custom/__tests__/docs-ssot-guard.test.ts custom/__tests__/interactive-training-manual.test.ts` | 65/65 通过（新增 spec 入机械索引与总账） |
| `npm run typecheck:harness` | 通过（无输出） |
| `node scripts/maintenance/gen-doc-indexes.mjs --check` | 0 problem（825 specs 全链接） |
| `bash skills/swarm-yuan/scripts/self-check.sh --check-only` | ✓ 自检通过（含文档索引双向一致、注册表六表一致、FACT_REFERENCES=63） |
| `npm test`（仓级全量） | ✓ 1337 文件通过 / 6 跳过（1343）；11424 用例通过 / 15 跳过（11439）；0 失败 |
| 清理后复跑（去掉 `auditAfterStop` 两个未用入参） | ✓ 目标测试 15/15；`npm run typecheck:harness` 通过 |

真机停止项由 `sim-launch.test.ts` 的真实子进程起停覆盖（fixture 脚本 `exec sleep`，停止后 `audit.clean=true`）；残留识别由 `stop-audit.test.ts` 的坏样本覆盖（停止前圈定 PID 在停止后仍存活 → `residual` 报出）。

## 设计文档影响

**DESIGN_SYNC: touched** —— `docs/DESIGN.md` §2.5「全流程推演」补一句：受控启动器停止后返回终态核对结果，残留子进程按停止前后快照差异如实报告，不改变停止信号与 kill 决策。PStack 索引属技能本体方法论档，不触及仓级整合正本与数字总账，不另改设计文档。
