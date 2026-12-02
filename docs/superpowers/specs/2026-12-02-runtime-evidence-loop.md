# 运行证据闭环：交付形态契约接上生产者与核验点（2026-12-02）

> 状态：已实施（批一，2026-12-02；目标测试、类型检查与三组变异探针完成）。批二「域上下文就绪度」另立规格 `2026-12-02-domain-readiness.md`。
> 来源：《授人以鱼不如授人以渔：我对企业级 AI 研发提效的思考与实践》（微信公众号「大淘宝技术」，2026-12-02 15:03，`https://mp.weixin.qq.com/s/GvXlkWEIHE1XRIxXCMgD9w`）。
> 采集深度：全文级。正文 Markdown 11,550 字符；17 张图片全部下载，5 张内容图逐张核验，10 张为章节标题装饰图，1 张 GIF 头图、1 张 WebP 标识图。
> 吸收总账：L032。批二与本批同属 L032，总账行在批二收口时合并登记。
> 写给谁看：决定这一轮做哪些、不做哪些的 AIStudio 维护者，以及后续实现、审查和验收的人。
> 同源查重：总账 L001–L031、`docs/superpowers/specs/`、`skills/swarm-yuan/docs/research/`、`~/.hermes/shared/research/` 按原文链接、标题「授人以鱼不如授人以渔」、产品名「三眼仔」检索均零命中。同账号异文前轮为 `docs/superpowers/specs/2026-10-23-tmall-digital-worker-absorption.md`（天猫数字员工两文，已收交付效能面与协作画像），本规格只对增量机制逐条裁决，不重评前轮已收项。

结论先说：这篇文章的四个支柱里，三个在 AIStudio 已有等效物，真正的缺口只有一个——**「让 AI 自主验证」写成了契约，却没有生产者，也没有核验点**。批一只补这一块：统一证据词表、补齐浏览器走查与服务冒烟两个生产者、把交付形态核验接到循环验证器上；移动端结构化验证因本机无设备、平台操作准确率因无真实平台基准，记档待定。

## 一、三个决定性发现

### 发现一：交付形态契约只有纸面消费者

`custom/server/delivery-contract/delivery-contract.ts:21` 定义六种交付形态和各自要求的运行证据，但：

- `validateDeliveryEvidence`（同文件 `:125`）全仓只有测试引用，没有生产调用点；`requiredArtifactsForDeliveryTypes`（`:142`）同样只在测试里出现。
- qgate 的运行证据门只在变更命中 `wxml/axml` 时触发（`custom/qgate/gate-packs/delivery/gates/runtime-evidence.yaml:24-25`），web、移动端、后端、SDK 从不触发。
- 验证器注册表只有小程序一个生产者（`custom/server/runtime-verify/runtime-verify.ts:161-163`），且它的 `kind` 写的是 `runtime-proof`（`custom/server/runtime-verify/verifier-registry.ts:17`），与交付契约的 `devtools-proof` 词表对不上。

结果是六种形态里只有小程序一条链真正跑得通，其余形态的运行证据只能靠人手工放文件，或者根本不检查。文章说「AI 改了代码，它停下来说你去手动验证一下」——AIStudio 的现状是契约要求了验证，但产品没有给 AI 一条能自己跑的通道。

### 发现二：Web 与移动端的结构化验证能力缺生产者

- Web：`custom/server/eval/uioracle.ts:120` 已有 Playwright + DOM diff + 像素比对，但它是评测工具，不是交付证据生产者；`custom/server/browserloop/browser-loop.ts:1` 只是「截图→动作→录制」的阶段纯函数，没有执行面。
- 移动端：CUA 后端只支持 macOS/Linux/Windows 桌面三平台（`vendor/zcode/packages/zcode-cua/node-backend.js:213-221`），没有移动端。本机 `adb devices` 为空，iOS 只有未启动的模拟器，无法做真机实测。
- 文章截图给出的移动端量化口径是：视觉感知延迟 <1s、五路日志聚合（Mtcp/Console/TLog/JSTracker/埋点）、操作准确率约 93%、诊断闭环 p50<30s。这些数字正文没有，只在图里。

### 发现三：域上下文有登记、无度量

`team/shared/domain-registry.yaml` 每域登记了 `knowledge` 与 `target_skill`，但多个域是 `knowledge: []`（第 24、47、70、80、93、112、129 行）或 `target_skill: pending`（第 25、37、48、61、94 行）；消费它的只有看板归属投影（`custom/server/a2a/board-ownership.ts`），知识路径是否存在、技能是否生成、验证环境是否可用，无人检查。批二处理这一条。

## 二、二十条机制怎样裁决

判定词只用吸收、收缩吸收、等效印证、记档待定、不吸收。计数顺序同此词表；本表计数为 **1/1/12/5/1**。同账号前轮已收的交付效能面与协作画像不再计入。

| 编号 | 文章机制 | 本仓事实与落点 | 裁决 | 理由 |
|---|---|---|---|---|
| M1 | 不做通用 Coding Agent，给 AI 配账号、设备、团队、协同 | DESIGN 五组件；Ycode 为编码引擎；`docs/DESIGN.md` 1.1、1.4 | 等效印证 | 产品边界已按「工作台不替代底层执行系统」划定 |
| M2 | 编码外瓶颈，工作台覆盖研发日常全场景 | DESIGN 2.1 三模式、2.2 六阶段；`custom/server/optadvice/leadtime.ts` 阶段瀑布 | 等效印证 | 已有交付周期分解，不新建第二套流程模型 |
| M3 | 拉齐 AI 与人的工作上下文，打通内部平台 | `custom/server/mcpcatalog`、`custom/server/harness/capability-catalog.ts` 四要素目录 | 等效印证 | MCP 目录 + 能力目录已覆盖「平台可连接」 |
| M4 | 关键操作人工确认 | `approval-ledger`、`approval-rules`、`reviewgov/policy.ts` 风险分级 | 等效印证 | 审批账本与风险分级已比文章更严 |
| M5 | 平台能力持续评测（操作准确、读数准确） | `custom/server/eval` 有 `tool_params` 维度与工具成功率，但没有「读数对照源」基准 | 记档待定 | 缺真实平台与源数据，造不出可信基准；P089 |
| M6 | 平台 GUI 退化为 SDK/Skill/MCP 底座 | MCP 目录 + 动作契约 + Ekko UI | 等效印证 | 方向一致，已有实现 |
| M7 | Web 自主验证（DOM/网络/控制台/截图） | 有 Playwright 评测面，无交付证据生产者 | 吸收 | 本批补 `browser-walkthrough` 生产者与证据记录 |
| M8 | 移动端结构化验证（控件树/日志/网络/Mock/切账号切环境） | CUA 仅桌面；`mobile-app` 契约要求的证据无生产者 | 记档待定 | 本机无 Android 设备、无待装 App；不造假能力；P090 |
| M9 | 调试环境随手可用（云真机/即开即用模拟器） | worktree + 自动注入；无云真机 | 记档待定 | 属于设备供给面，需单独评审；P091 |
| M10 | Team 业务域全景图（入口/架构/规范，易粗不易细） | `domain-registry.yaml` 有字段无度量；`swarm-yuan` 只到单仓 | 收缩吸收 | 批二只做「域就绪度」读模型，不新建知识库 |
| M11 | 产研共用工作台，底层 Agent 可换 | 工作台 + `modelpool`/`enginemodels` + team library | 等效印证 | 已有 |
| M12 | 知识双回流：人改 + AI 总结后人工 CR | `/learn` 三归宿、`distillgate`、`knowledge/knowledge-loop.ts` | 等效印证 | 回流与准入已有机制 |
| M13 | 异步断链闭环：等消息/等 CR/等审批 → 事件回调续跑 | `standingagenda` 事件匹配→恢复建议→人确认；`automations` webhook/git/kanban/file 事件 | 等效印证 | 已有通用事件缝，缺的是具体连接器，不是机制 |
| M14 | AI 身份标识、权限边界、副作用回号主、克制打扰 | `agentidentity` 台账与责任卡；`proactivity/intervention-governor.ts` 打扰预算与冷却 | 等效印证 | 已覆盖且更细 |
| M15 | 多设备接续（工位→Mac mini/云→手机） | 单机桌面形态，无对应面 | 不吸收 | 会改变产品形态；文章自己也标为「已支持」，与本仓定位不同 |
| M16 | 人的判断力：宏观架构图 + 客观运行证据 | 证据台账、判例库、`expertise` 画像墙 | 等效印证 | 已有，且前轮天猫吸收已落协作画像 |
| M17 | 专家判断显性化（评估过哪些风险、依据什么取舍） | `judgment/solidify.ts`、`precedent`、`decisiongraph` | 等效印证 | 判定固化与判例检索已有 |
| M18 | 跨领域任务在方案评审/核心 CR/上线验收保留专家校准 | 全仓「跨领域」「领域专家」零命中 | 记档待定 | 缺「任务域 × 属主能力」对照数据，先不造规则；P092 |
| M19 | 交付周期度量与谨慎归因 | `optadvice/leadtime.ts`、`delivery/maturity.ts` | 等效印证 | 已有阶段瀑布，不新增指标 |
| M20 | 下一代模型测试：今天做的事会被淘汰还是放大 | `config/mechanism-budget.json` 有 sunset/retireWhen，无模型代际触发 | 记档待定 | 本仓没有单一模型版本源，加字段也无机检判定器，先不造空壳；P093 |

## 三、变更

### 1. 证据词表只在一处定义

`custom/server/delivery-contract/delivery-contract.ts` 导出：

```ts
export const DELIVERY_EVIDENCE_KINDS = [
  'devtools-proof', 'browser-walkthrough', 'service-smoke', 'idempotent-exec',
] as const
export type DeliveryEvidenceKind = (typeof DELIVERY_EVIDENCE_KINDS)[number] | 'none-required'
```

`custom/server/runtime-verify/verifier-registry.ts` 的 `VerifierEntry.kind` 改为 `Exclude<DeliveryEvidenceKind, 'none-required'>`；小程序验证器登记改为 `devtools-proof`。删除原来的 `runtime-proof` 自造词，避免两套词表。

### 2. 浏览器走查生产者

新增 `custom/server/runtime-verify/browser-walkthrough.ts`：

- `probeBrowser()`：探测 `playwright` 可解析与 Chromium/系统 Chrome 可用，如实报告。
- `verifyBrowserWalkthrough({ url, outDir, steps?, expectText?, waitMs? })`：启动 headless Chromium（默认构建缺失时回落系统 Chrome，与 `eval/uioracle.ts:120` 同一回退纪律），导航到目标地址，可选执行 `click`/`fill`/`wait` 步骤，采集：
  - 前后两张截图；
  - 控制台 error 列表；
  - 失败请求（`requestfailed` 与 4xx/5xx 响应）；
  - 最终 URL、标题、正文文本摘要；
  - `expectText` 是否命中。
- 产出 `runtime-proof.json`：`kind: 'browser-walkthrough'`、`tool: 'playwright-chromium'`、`launchOk`、`screenshot`、`checkedAt`、`consoleErrors`、`failedRequests`、`steps`、`detail`。`launchOk` 只在页面加载成功且 `expectText`（若声明）命中的情况下为 true；控制台错误与失败请求如实记录，不阻断 `launchOk`，但进入证据核验的告警面。

### 3. 服务冒烟生产者

新增 `custom/server/runtime-verify/service-smoke.ts`：

- `verifyServiceSmoke({ command, args?, cwd, healthUrl?, waitMs?, timeoutMs?, outDir })`：以 `spawn` 启动（不经 shell），等待健康 URL 返回 2xx；未声明健康 URL 时以进程在 `waitMs` 内保持存活为启动成功。采集 stdout/stderr 尾部，超时或提前退出记失败；结束时杀进程组，避免孤儿。
- 产出 `runtime-proof.json`：`kind: 'service-smoke'`、`tool: 'spawn'`、`launchOk`、`healthUrl`、`checkedAt`、`log`、`detail`。
- 安全边界：`cwd` 必须存在；`command` 长度上限 512；`args` 每项上限 512；默认超时 30s、上限 120s；不拼接 shell 字符串。

### 4. 证据目录核验

新增 `custom/server/delivery-contract/evidence.ts`：

- `collectEvidenceRecords(dir)`：读取 `docs/evidence/*.json`，只收带 `kind` 且 `launchOk === true` 的记录；同一 `kind` 取最新 `checkedAt`；未知 kind、坏 JSON、过期记录进 `problems`。
- `evaluateDeliveryEvidence({ changedFiles, evidenceDir, maxAgeHours? })`：用 `detectDeliveryTypes` 判定形态，按交付契约求必需证据种类，返回 `{ types, requiredKinds, presentKinds, missingKinds, ok, problems }`。默认有效期 168 小时，与 qgate 运行证据门一致。

### 5. 循环验证器接核验点

`custom/server/loop/types.ts` 的 `verificationIntent` 增加可选字段：

```ts
runtimeEvidence?: {
  enforce: boolean
  evidenceDir?: string      // 默认 docs/evidence
  maxAgeHours?: number      // 默认 168
}
```

`custom/server/loop/engine/verifier.ts` 增加 `runtimeEvidenceGate(contract)`，与 `pushEvidenceGate` 同形：

- 只有合同显式 `enforce: true` 才检查；未声明时跳过，不改变存量循环行为。
- 启用时读取 worktree 的变更文件（`git diff --name-only` 对 merge-base 与工作区未提交改动取并集），调用 `evaluateDeliveryEvidence`。
- 缺证据 → `overall: 'failed'`，blocker code `runtime_evidence_missing`，`action: 'repair'`；无法确定变更文件或 worktree 缺席 → `escalate`，不静默放行。
- 证据种类与形态不匹配、记录过期、`launchOk !== true` 都算缺证据。

### 6. REST 面

`custom/server/runtime-verify/runtime-verify.ts` 已由补丁 606 挂载，新增子路由不另开补丁：

- `GET /api/hermes/runtime-verify/browser/health`、`POST /api/hermes/runtime-verify/browser`
- `GET /api/hermes/runtime-verify/service/health`、`POST /api/hermes/runtime-verify/service`
- `POST /api/hermes/runtime-verify/evidence-check`（入参 `{ changedFiles, evidenceDir, maxAgeHours? }`）

写操作失败必须非 2xx；读探测降级允许 200 + `ok:false`，沿用 `lib/http.ts` 出口。

### 7. 不做的部分

M20「下一代模型测试」记档待定（P093）：本仓没有单一模型版本源，给机制预算加字段也没有机检判定器，先不造空壳。M5 平台操作准确率、M8 移动端、M9 云真机、M18 跨领域校准各自记档（P089–P092），本批不碰。

## 决策记录

| 编号 | 决策 | 备选 | 理由 | 类型 | 用户裁定 |
|---|---|---|---|---|---|
| D1 | 批一只做运行证据闭环 | 只写裁决矩阵；先做域就绪度 | 文章四支柱里唯一「契约有、生产者无」的缺口 | UserChallenge | approved（2026-12-02「方案 C：A+B 全做」） |
| D2 | 证据词表以 delivery-contract 为单一事实源 | 保留 registry 的 `runtime-proof` 词 | 两套词表已造成 kind 对不上 | Mechanical | approved（随 D1） |
| D3 | 浏览器走查默认 Chromium，缺构建回落系统 Chrome | 只认默认构建 | 本机 playwright 版本与已装构建可能错位；静默失败比回落更坏 | Mechanical | approved（随 D1） |
| D4 | 服务冒烟不经 shell，超时上限 120s | 接受任意 shell 命令 | 避免命令注入与孤儿进程 | Mechanical | approved（随 D1） |
| D5 | 循环验证核验默认关闭，合同显式 `enforce` 才检查 | 全局默认开启 | 存量循环没有证据目录，默认开启会造成大面积假失败 | UserChallenge | approved（随 D1） |
| D6 | 证据有效期 168h，与 qgate 运行证据门一致 | 永不过期 | 过期证据不能证明本次交付 | Mechanical | approved（随 D1） |
| D7 | 移动端与平台准确率不造生产者 | 用截图/静态记录冒充 | 无设备、无真实平台基准；造假比缺位更坏 | Mechanical | approved（随 D1） |

## 验证

### 1. 坏样本与正向用例

1. 交付形态判定：web/mobile/backend/SDK 各一例；无形态命中时 `ok:true`。
2. 证据核验：缺必需 kind 判失败；`launchOk:false`、过期、未知 kind、坏 JSON 都判失败并带问题行。
3. 浏览器走查：真实 Chromium 打开本地页面，`expectText` 命中时 `launchOk:true`，截图文件存在；控制台 error 与失败请求被记录；`expectText` 不命中时 `launchOk:false`。
4. 服务冒烟：真实 `node -e` 起 HTTP 服务，健康检查通过、日志落盘、进程被清理；提前退出判失败。
5. 循环验证器：合同 `enforce:true` 且缺证据判 `failed` + `runtime_evidence_missing` + `repair`；证据在档且新鲜判通过；未声明 `enforce` 时行为与现状一致。
6. 词表：verifier-registry 的 kind 全部属于交付契约词表，守门测试断言。

### 2. 目标测试与类型检查

```sh
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/runtime-evidence
npx vitest run \
  custom/server/delivery-contract/__tests__/delivery-contract.test.ts \
  custom/server/delivery-contract/__tests__/evidence.test.ts \
  custom/server/runtime-verify/__tests__/runtime-verify.test.ts \
  custom/server/runtime-verify/__tests__/browser-walkthrough.test.ts \
  custom/server/runtime-verify/__tests__/service-smoke.test.ts \
  custom/client/loop/__tests__/verifier.test.ts \
  scripts/__tests__/regression-matrix.test.ts
# 真浏览器端到端单独开（默认跳过，避免全量并行下启动 30s+ 拖慢/超时）
RUNTIME_VERIFY_BROWSER_E2E=1 npx vitest run custom/server/runtime-verify/__tests__/browser-walkthrough.test.ts
npm run typecheck:harness
```

新增测试面登记进 `config/regression-matrix.json`；不得以文件名存在代替登记。

### 3. 变异探针与实物走查

实现后对三条关键判据做变异探针（改一行、跑目标用例、确认变红、按字节还原）：

1. 去掉 `launchOk` 的 `expectText` 条件，`expectText` 不命中的用例必须变红。
2. 去掉证据过期判断，过期记录用例必须变红。
3. 把 `runtimeEvidenceGate` 的 `repair` 改成 `escalate`，对应断言必须变红。

实物走查：用真实本地页面跑一次浏览器走查（不依赖外部站点），用真实 `node -e` 服务跑一次冒烟，记录截图与日志路径；不做移动端与真实业务平台走查（无设备/无基准，见 D7）。

### 4. 实施后实测（2026-12-02）

已完成：

- 目标测试：5 个文件、39 通过、4 跳过（小程序真工具 E2E 与三条真浏览器用例默认跳过，均需显式开关）。浏览器走查另用 `RUNTIME_VERIFY_BROWSER_E2E=1` 实跑通过：`bundled-chromium` 构建在本机缺失，系统 Chrome 启动即崩，按回退链落到 `msedge` 后成功；点击、等待、expectText 命中、控制台 error、404 失败请求、前后截图均落盘。全量并行下系统浏览器启动可达 30s+，故默认跳过，避免拖慢 vitest 全量面。
- 服务冒烟真实启动：`node -e` HTTP 服务健康检查返回 200，启动日志落盘，进程组被清理；提前退出的坏样本落 `launchOk:false`、exitCode=3。
- `npm run typecheck:harness` 通过。
- 三组变异探针全部变红并按字节还原（SHA-256 前后一致）：去掉 `launchOk` 的 expectText 条件、去掉证据过期判断、把缺证据动作从 repair 改成 escalate。
- 证据核验 8 条用例覆盖：缺 kind、launchOk=false、过期、未知 kind、坏 JSON、目录缺席、多形态、无形态。
- 合并前回归发现并修复三项自身引入的问题：L032 未入账（已补轮次行与 P089–P093）、新增路由绕过 `lib/http.ts`（新路由全部改走 `ok()`/`fail()`）、验证器失败 Result 分散写 `ok:false` 字面量（集中成 `failedResult` 单一构造点，K19 计数回到 1041 上限内）；文档索引已重生成。

未做 / 未验证：

- 移动端真机与模拟器走查未做（本机无 Android 设备、无待装 App，D7）。
- 真实业务平台的操作准确率评测未做（无平台基准，P089）。
- 未在真实循环任务上启用 `runtimeEvidence.enforce`；本批只由夹具与单测覆盖，避免存量循环缺证据目录造成假失败。
- 独立冷读审查未执行（子代理配额限制至 2026-12-03 11:15，按项目记忆不派发）。
- 合并前全量回归与合并动作在批二收口时统一执行；本批只跑目标面与类型检查。

## 设计文档影响

DESIGN_SYNC: touched

- `docs/DESIGN.md` 的交付与验证段补入：六种交付形态的证据词表单一事实源、三类证据生产者（小程序/浏览器/服务）、循环验证器的 `runtimeEvidence` 显式开启核验、证据有效期 168h。
- `team/shared/research/absorption-ledger.md` 在批二收口时登记 L032 与 P089–P093。
- 新规格入库后重跑 `node scripts/maintenance/gen-doc-indexes.mjs --write`（索引是派生物，不手改计数）。
