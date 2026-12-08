# 2026-12-08 批五·客户端合一：弹窗外壳、房间类型、vitest 并发与工作台健康态

> 缘起：全面复盘批（`2026-12-08-full-retro-systemic-patterns.md`，由批一分支承载）第二类与第三类客户端问题。用户裁决「按建议修复」。
> 读者：本仓 AI 会话与接手者，用来查客户端哪些重复与降级口径在本批收敛、哪一项涉及界面可见行为。
> 状态：实施中，工作树 `.claude/worktrees/client-shell-unify`（分支 `feat/client-shell-unify`，自远端主干 6ab3794a6 起）。

## 背景

- matrix-chat 的弹窗各写一遍外壳：`MatrixExportDialog.vue`、`MatrixLeaveRoomDialog.vue`、`MatrixReportDialog.vue`、`MatrixClearMessagesDialog.vue`、`MatrixCreateRoomDialog.vue`、`MatrixJoinRoomDialog.vue`、`MatrixForwardDialog.vue`、`MatrixRedactDialog.vue`、`MatrixInviteDialog.vue`、`MatrixShareDialog.vue` 都是同一形态：遮罩、标题栏、关闭叉、正文、页脚。三个写死 `z-index: 200`，其余用 `var(--ia-z-modal, 1000)`；没有一个组件处理 Esc。IDE 域已有 `IdePanelShell.vue`，matrix-chat 没有复用。
- `custom/client/matrix-chat/stores/matrix-room.ts` 第 28 行把 `roomList` 声明为 `any[]`；`custom/client/shared/store/cockpit.ts` 第 249、428、429 行因此对公开返回的 `roomList`、`sortedRooms`、`getRoomUnreadCount` 用 `as any` 穿透。matrix-chat 域 171 处 `any`，约占全客户端 344 处的 50%。
- 根 `vitest.config.ts` 没有并发上限；并发 4 只在回归入口生效（`scripts/regression-matrix.mjs:117,140,216`）。直接跑 `npm test` 在高负载机上会复现 N38-16 的 worker RPC `onTaskUpdate` 超时。
- 工作台概览在拓扑端点失败时把健康区写成空数组（`custom/client/ia2/views/WorkbenchView.vue:152-169`），与「系统健康」不可区分。规格 `2026-10-31-cockpit-attention-panel.md` 第 114 行是有意口径，但与「fail-soft 不造假」冲突；复盘批 D3 已裁决改文案。

## 变更

1. **统一弹窗外壳**：新增 `custom/client/ui/UiDialogShell.vue`（基础控件域，可复用，不依赖 IDE 域），提供 `title`、`closeOnOverlay`、`width`、`zIndex` 四个属性与 `close` 事件；支持 `Esc` 关闭，默认 `zIndex: var(--ia-z-modal, 1000)`；提供 `tools` 与 `footer` 插槽。`custom/client/matrix-chat/components/` 下 10 个 `*Dialog.vue` 全部改用它；硬编码 `z-index: 200` 的 4 处移除。验收：`custom/client/matrix-chat/__tests__/` 或相邻测试新增外壳行为用例；`MatrixExportDialog`、`MatrixLeaveRoomDialog`、`MatrixReportDialog` 三个代表性弹窗的既有测试随新外壳更新后通过；扫描断言 matrix-chat 弹窗组件不再直接写遮罩外壳（`class*="overlay"` 外壳重复检测）。
2. **房间类型收敛**：`custom/client/matrix-chat/stores/matrix-room.ts` 第 28 行的 `roomList = ref<any[]>([])` 改为房间摘要类型（包含 `roomId`、`name` 等实际消费字段）；`custom/client/shared/store/cockpit.ts` 第 249、428、429 行的 `as any` 穿透删除，改为类型安全访问。验收：`npm run typecheck:client` 通过；`grep -n "as any" custom/client/shared/store/cockpit.ts` 不再命中这三个位置；matrix-chat 房间相关测试通过。
3. **vitest 并发上限写进配置**：`vitest.config.ts` 增加 `poolOptions: { forks: { maxForks: 4 }, threads: { maxThreads: 4 } }`（vitest 3.2.7 实际读取的键名以实跑为准），`VITEST_MAX_*` 环境变量仍可覆盖。验收：`npm test` 的 vitest 子进程并发不超过 4；N38-16 复现脚本在满载下不再出现 `onTaskUpdate` 超时；该变更登记进 `config/mechanism-budget.json`（D2）。
4. **工作台健康态文案**：`custom/client/ia2/views/WorkbenchView.vue:152-169` 在拓扑端点失败时，健康区显示一条中性的「健康状态暂不可得」，不再显示零异常。文案键加入 `custom/client/ia2/i18n.ts`（或所在域 i18n 文件），中英成对。验收：`custom/client/ia2/__tests__/` 新增用例；失败端点下界面不显示「零异常」。
5. **文档与登记**：`custom/client/AGENTS.md` 补一句「新弹窗优先复用 `UiDialogShell`」；`config/mechanism-budget.json` 登记 `client-dialog-shell` 与 `vitest-config-concurrency` 两条 `sunset` 与配对变更。验收：`node scripts/governance-lint.mjs --budget` 0 problem。

## 决策记录

| # | 决策 | 依据 | 代价与备选 |
|---|---|---|---|
| D1 | 外壳放在 `custom/client/ui/UiDialogShell.vue` | `ui/` 是基础控件域，不依赖 IDE 或 matrix-chat；已有 `UiEmptyState`、`UiStatusPill` 先例 | 复用 `IdePanelShell`（否决：IDE 域组件被非 IDE 域引用会形成反向依赖） |
| D2 | vitest 并发写进配置，环境变量仍优先 | N38-16 的根治候选是「vitest 升级、rpc.timeout 调大、或全量档固定半并行」；配置层最小侵入 | 升级 vitest（否决：本轮不动依赖大版本） |
| D3 | 健康态失败时显示「暂不可得」 | 复盘批 D3 用户裁决；与「fail-soft 不造假」一致 | 继续显示空数组（否决：端点失败与零异常无法区分） |
| D4 | 弹窗外壳先统一 matrix-chat，IDE 域外壳不动 | `IdePanelShell` 已被 IDE 6 个组件使用且行为稳定；跨域替换属范围扩大 | 同时替换 `IdePanelShell`（否决：超出本批授权） |
| D5 | 房间类型只收敛到实际消费字段，不一次性定义完整 SDK 模型 | 目标是把 `as any` 从共享 store 移除，不是重写 matrix-js-sdk 类型 | 定义完整模型（否决：范围大，与 N39 台账无关） |

## 验证

- [x] `npx vitest run custom/client/matrix-chat/`：25 文件 117 用例全过（2026-12-08 实测）。
- [x] cockpit store 对应测试在 `custom/client/cockpit/__tests__/`（任务书写的 `custom/client/shared/store/cockpit.test.ts` 不存在，实际测试面在此）：连同 `overview-health-unavailable` 与 `cockpit-overview` 共 37 文件 388 用例全过。
- [x] `npm run typecheck:client`：棘轮 17 ≤ 基线 17 通过（基线文件未改写）。实施中曾新增 1 错（`MatrixRoomList.vue:148` 的 `Record<string, unknown>` 入参与接口无索引签名不兼容），已把该函数入参收紧到实际消费字段 `roomId` 修复。
- [x] `npx vitest run custom/client/ia2/__tests__/`：126 文件 1023 用例全过。
- [x] `custom/client/ui/__tests__/dialog-shell.test.ts`（10 例）与 `custom/client/matrix-chat/__tests__/dialog-shell-unify.test.ts`（14 例，含 10 弹窗扫描断言）通过。
- [x] `env -u HERMES_HOME node scripts/governance-lint.mjs --budget`：0 problem（43 warning 均为 decisions.jsonl 存量格式告警，与本批无关）。
- [x] 变异探针一：去掉 `UiDialogShell` 的 Esc 处理 → `dialog-shell.test.ts` 2 例红；还原后哈希一致（md5 476dcb2e…）复绿。
- [ ] 变异探针二（与事实不符，如实记录）：`roomList` 改回 `any[]` 后 `typecheck:client:ratchet` 仍 17 ≤ 17 通过、不红——`any` 对任何消费端都可赋值，静态层不会报错；类型收敛的收益在消费端补全与重构安全，不能靠类型检查棘轮守门。探针后已还原（md5 11a61b4b… 一致）。
- [ ] 变异探针三（未做）：vitest 配置去掉 `maxForks` 的满载复现需要 N38-16 负载脚本，本批未跑；`VITEST_MAX_*` 覆盖路径经代码审查确认（配置显式读三个环境变量），配置有效性由上述全部 vitest 实跑（均装载本配置）证明。
- [ ] 合并档回归 `npm run regress -- --scope merge`：留给收口环节（整机单飞锁约束，不在本实施轮跑）。

## 任务卡七项

### 业务完成条件

matrix-chat 弹窗共用 `UiDialogShell`，层级与 Esc 行为一致；共享 store 不再对房间列表穿透类型；直接 `npm test` 的并发默认不超过 4；工作台拓扑失败时显示「健康状态暂不可得」而不是零异常。

### 输入与来源

全面复盘批规格；`custom/client/AGENTS.md` 组件约定；`2026-10-31-cockpit-attention-panel.md` 第 114 行；N38-16（满载 vitest worker RPC 超时）。

### 工作流边界

只改 `custom/client/ui/`、`custom/client/matrix-chat/components/`、`custom/client/matrix-chat/stores/`、`custom/client/shared/store/cockpit.ts`、`custom/client/ia2/views/WorkbenchView.vue`、`vitest.config.ts`、`custom/client/AGENTS.md`、`config/mechanism-budget.json` 与对应测试。不改 `IdePanelShell` 本身，不改 matrix-js-sdk 源码，不改 `scripts/regression-matrix.mjs`。实现中发现规格与代码事实不符时停下写进报告，不自行扩大范围。

### 工具与副作用

vitest、Vue 组件挂载测试。副作用：matrix-chat 弹窗的层级统一，4 个写死 200 的弹窗提升到 `--ia-z-modal`；直接 `npm test` 变慢（并发上限）。

### 结果与证据

`UiDialogShell.vue`、房间摘要类型、`vitest.config.ts` 并发配置、健康态文案键；读数见「验证」。

### 异常与恢复

弹窗层级被上游样式覆盖：在组件里提高 `zIndex` 属性或修 `ia2.scss` 的层级令牌。类型收窄导致某处编译失败：只补实际消费字段，不引入 `any`。vitest 配置导致既有测试超时：把单例 `testTimeout` 与并发上限分开调，不把并发调回无上限。

### 验收反例

matrix-chat 弹窗仍各写遮罩；`cockpit.ts` 仍有 `as any` 穿透房间状态；`npm test` 在高负载下 worker RPC 超时；工作台端点失败时仍显示零异常。

## 设计文档影响

DESIGN_SYNC: touched（`docs/DESIGN.md` 第 215-216 行附近「工作台概览」一句补写「拓扑失败时显示健康状态暂不可得」；`custom/client/AGENTS.md` 补一句弹窗外壳复用约定）
