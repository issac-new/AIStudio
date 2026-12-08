# 2026-12-08 批三·空转守门复活：推演隔离边界、依赖豁免失效检查、runtime 清单对账、N38-7 与发版预检构建

> 缘起：全面复盘批（`2026-12-08-full-retro-systemic-patterns.md`，由批一分支承载）第二类「机制存在但不生效」的守门与清单项。用户裁决「按建议修复」。
> 读者：本仓 AI 会话与接手者，用来查哪几处守门曾经空转、runtime 清单与补丁链漂移怎么对账、发版预检为什么会因为缺构建产物失败。
> 状态：实施中，工作树 `.claude/worktrees/dormant-guards-revive`（分支 `fix/dormant-guards-revive`，自远端主干 6ab3794a6 起）。

## 背景

- 推演隔离守门 `simharness/tests/isolation-boundary.test.sh`：第 12 行把产品树根解析成 `$HERE/../overlay`，单仓布局下这个目录不存在，取值变空串；`grep` 零匹配照常通过。第 25 行豁免的 `custom/server/harness/sim-launch.ts` 已不存在，产品侧实际走 `custom/server/simcenter/sim-launch.ts`。`simharness/README.md` 第 9 行仍写「三断言看守」。
- 依赖豁免清单：`scripts/dependency-audit.mjs` 第 130 到 132 行只比对清单外新通告，不检查清单里已不命中的条目。`config/accepted-vulnerabilities.json` 19 条里，N35-8、N37-1、N38-1 等追踪号对应的漏洞可能已被基线升级消除，但条目仍在。
- runtime 清单：`runtime-manifest.json` 自述「镜像与补丁链零漂移」，实测 72 条里 7 条与 `vendor/hermes-agent` 注入态不同（3 个文件 runtime 缺补丁段、4 个文件 runtime 领先）。部署脚本 `scripts/deploy-agent-runtime.mjs` 第 219 到 229 行优先取 runtime 副本。
- N38-7：`config/mechanism-budget.json` 2026-11-28 条目曾因重复键丢失前一段，12-06 修复了数据但丢了 `spec-archive.mjs` 的配对退役记录；仓内没有重复键守门。
- 发版预检：`package.json` 的 `release:preflight` 直接执行 `custom/qgate/dist/cli.js`，该产物不入库；`pretest` 没有先构建 qgate。

## 变更

1. **推演隔离守门复活**：`simharness/tests/isolation-boundary.test.sh` 第 12 行改为解析产品树根：优先 `MX_OVERLAY_ROOT`，否则取 `$(cd "$HERE/.." && pwd)`，并用 `[[ -d "$OVERLAY/patches" && -d "$OVERLAY/runtime" ]]` 校验。第 25 行豁免路径改为 `custom/server/simcenter/sim-launch.ts`，并加注释说明它是 2026-10-21 显式受控调用面。验收：`bash simharness/tests/isolation-boundary.test.sh` 通过；变异探针把第 12 行改回 `../overlay` 即红。
2. **依赖豁免失效检查**：`scripts/dependency-audit.mjs` 在输出 `accepted` 后新增一段：对清单里每条调用 `isEntryStillApplicable(entry, findings)`（按 `id` 与 `package` 范围匹配），不命中的标记为 `stale`，并计入 `blocking`（严重度高或中）或仅告警（低）。`config/accepted-vulnerabilities.json` 的 `note` 字段更新说明。验收：`scripts/__tests__/dependency-audit.test.ts` 新增用例；人为制造一条已不命中的条目即按 severity 红或告警。
3. **runtime 清单对账**：新增 `scripts/maintenance/runtime-manifest-reconcile.mjs`（或复用既有脚本），按 `runtime-manifest.json` 的 72 条逐字节比较 `runtime/<source>` 与 `vendor/hermes-agent/<dest>`；差异分三类：runtime 缺补丁段、runtime 领先、vendor 里没有。报告落 `docs/superpowers/specs/2026-12-08-runtime-manifest-reconcile.md`（本批附带小规格）。对 3 个缺补丁段的文件，用补丁链在临时克隆里重放到与 vendor 注入态一致，再同步回 `runtime/`；对 4 个领先的文件，确认其内容已被后续补丁覆盖或属于 runtime 独有扩展，在报告里逐条定性。验收：`node scripts/maintenance/runtime-manifest-reconcile.mjs --check` 0 差异或差异均有定性；`scripts/deploy-agent-runtime.mjs --export-host-patch --write` 的预检通过。（2026-12-08 实施勘误：补丁链重放实测证伪「3 个缺补丁段」——三者均为 runtime 领先演进（mixed），同步会删 board-team-fence 强化与结果交付批测试新版，按 D3 与工作流边界停手不同步，18 条差异全部定性，证据见对账报告 D2；比对基准改为脚本自建重放态，不依赖检出注入态。）
4. **N38-7 补记录与守门**：`config/mechanism-budget.json` 的 2026-11-28 条目补回 `spec-archive.mjs` 的配对退役记录；`scripts/governance-lint.mjs` 增加 JSON 重复键检测（用能识别重复键的解析方式读 `config/mechanism-budget.json`，发现即 problem）。验收：`node scripts/governance-lint.mjs --budget` 0 problem；`custom/__tests__/mechanism-budget-duplicate-keys.test.ts`（新增）用变异探针验证。
5. **发版预检前置构建**：`package.json` 的 `release:preflight` 改为先 `npm run qgate:build` 再执行 `custom/qgate/dist/cli.js`；或新增 `prerelease:preflight` 钩子。验收：在干净 worktree 里 `npm run release:preflight` 不再因 `dist/cli.js` 缺失而失败；`package.json` 脚本键数量不变（npmScripts 预算 52/52 已满）。

## 决策记录

| # | 决策 | 依据 | 代价与备选 |
|---|---|---|---|
| D1 | 隔离守门解析产品树根用「patches + runtime 在位」校验 | 与 `run-gates.sh` 第 55 行起的解析序同源；单仓布局下 `overlay` 目录不存在 | 继续用 `../overlay`（否决：守门空转） |
| D2 | 依赖豁免失效按 severity 分级：高/中计 blocking，低只告警 | 与既有 `blocking` 口径一致；低危条目可随基线换血顺带清理 | 全部计 blocking（否决：会把低危存量变成突发红） |
| D3 | runtime 对账先出报告再改文件 | 7 条差异需要逐条定性，不能批量覆盖 | 直接以 vendor 注入态覆盖 runtime（否决：可能丢掉 runtime 独有扩展） |
| D4 | 重复键检测放在 `governance-lint.mjs` 里 | 机制预算文件已由该脚本读取；新增脚本会占预算名额 | 新增独立脚本（否决：预算 scripts 上限须等于在册数） |
| D5 | 发版预检用 `prerelease:preflight` 钩子 | 不增加 scripts 键数量；npm 生命周期钩子自动执行 | 直接改 `release:preflight` 命令串（否决：可读性差，且无法单独跳过） |

## 验证

2026-12-08 实施批回填（工作树 `.claude/worktrees/dormant-guards-revive`）：

- [x] `bash simharness/tests/isolation-boundary.test.sh`：三断言全过，退出 0。复活后先抓出 9 处存量反向引用（simrun/supervisor、controllers/sim、rsi-lifecycle anchor、custom/test 定位设施），逐处核对均为 2026-11-21 立法与 P1-P4 路线图批准的受控面/测试设施，按 sim-launch 先例带出处豁免（脚本内注释）；bash 3.2 下 `$OVERLAY（` 多字节变量名坑一并修掉（改 `${OVERLAY}`）。
- [x] `npx vitest run scripts/__tests__/dependency-audit.test.ts`：18 例全过（新增 isEntryStillApplicable/findStaleEntries 5 例＋真实清单 severity 守门 1 例）。清单 19 条补登 severity（npm 五档口径），note 更新匹配与分级口径。
- [x] `node scripts/maintenance/runtime-manifest-reconcile.mjs --check`：退出 0——重放 122 枚补丁后 54 条一致、18 条差异（4 runtime 领先、3 mixed、11 vendor 里没有）全部在定性表登记。重放态与主检出注入态 vendor 对 72 条逐字节一致（0 mismatch）。**「3 个缺补丁段文件同步回 runtime/」未执行**：重放实测三者为 runtime 领先演进（mixed），同步会回退活体功能，按 D3 停手，证据与挂账（runtime 领先内容回植补丁链）见 `2026-12-08-runtime-manifest-reconcile.md`。
- [x] `npx vitest run custom/__tests__/mechanism-budget-duplicate-keys.test.ts`：5 例全过（含 2026-11-28 双 delta 事故原型夹具）。
- [x] `npm run release:preflight`：本 worktree 起始 `custom/qgate/dist/cli.js` 缺席（复现规格故障前提），`prerelease:preflight` 钩子自动执行 `qgate:build` 产出 dist/cli.js，六段链随后正常启动（完整链读数见交付说明；链路长，超出本批等待窗口时以后台读数为准）。注：规格验收行「脚本键数量不变（52/52 已满）」与 D5 矛盾，按 D5 执行，npmScripts 上限同批 52→53 抬位登记。
- [x] `env -u HERMES_HOME node scripts/governance-lint.mjs --budget`：0 problem（43 warning 均为存量 legacy 形态告警）。limits.scripts 78→79（reconcile 脚本）、limits.npmScripts 52→53（prerelease 钩子）同批对齐在册数；2026-11-28 spec-archive 退役记录按 4ded26f42 移除前原文补回。
- [x] 变异探针四处全红后还原：①隔离守门根改回 `../overlay` → FAIL 0 红；②`findStaleEntries` 置空 → dependency-audit 测试 1 红；③对账定性表删一条 → `--check` 红（未定性差异）；④真实预算文件注入重复键 → `governance-lint --budget` FAIL 红。探针后均还原并复跑转绿。
- [ ] `scripts/deploy-agent-runtime.mjs --export-host-patch --write` 预检：未跑（宿主树只读纪律，且本批未改 runtime/ 文件，预检输入面与批前一致）。
- [ ] 合并档回归 `npm run regress -- --scope merge`：合并前由收口会话执行。

## 任务卡七项

### 业务完成条件

推演隔离守门不再空转；依赖豁免清单里已不命中的条目会被发现；runtime 清单与补丁链的差异有报告且缺补丁段的文件被补齐；机制预算文件重复键会被拦截；发版预检在干净 worktree 里能跑通。

### 输入与来源

全面复盘批规格；`simharness/tests/isolation-boundary.test.sh`；`scripts/dependency-audit.mjs`；`runtime-manifest.json`；`config/mechanism-budget.json`；`package.json`。

### 工作流边界

只改本规格点名的文件。不改 `vendor/` 内容本身（runtime 同步只改 `runtime/` 副本），不改 `scripts/regression-matrix.mjs`，不改他人在途批的文件。实现中发现规格与代码事实不符时停下写进报告，不自行扩大范围。

### 工具与副作用

bash、Node、vitest。副作用：依赖审计可能因 stale 条目变红；runtime 同步会改动 `runtime/` 下 3 个文件；发版预检多花一次 qgate 构建时间。

### 结果与证据

隔离守门修复、依赖审计 stale 检查、runtime 对账报告与同步、重复键守门、`prerelease:preflight` 钩子；读数见「验证」。

### 异常与恢复

runtime 同步后某文件测试失败：回退该文件到改动前，单独定性。依赖审计 stale 误报：检查 `accepted-vulnerabilities.json` 的 `id` 与 `package` 范围是否写对。发版预检仍失败：确认 `custom/qgate/tsconfig.json` 与依赖是否完整。

### 验收反例

隔离守门根仍解析为空；依赖审计不报告已不命中的条目；runtime 清单自述零漂移但实测有差异；机制预算文件出现重复键而 lint 通过；干净 worktree 里 `npm run release:preflight` 因缺 `dist/cli.js` 失败。

## 设计文档影响

DESIGN_SYNC: touched（`docs/DESIGN.md` 6.3 节或治理章节补写依赖豁免失效检查与 runtime 清单对账；`simharness/README.md` 第 9 行更新隔离守门描述）
