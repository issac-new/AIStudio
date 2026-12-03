# 2026-12-03 宿主单载体收口：deploy-agent-runtime 影子隔离、补丁导出与 v0.23.6 兼容修复

> 缘起：2026-12-03 排查发现宿主 `~/.hermes/hermes-agent` 存在双补丁权威拉锯（宿主 SPECS 只承载部署面外补丁，AIStudio `deploy-agent-runtime.mjs` 直写宿主面内接线并产生 `.bak.<epoch-ms>` 覆盖波；宿主 `tui-patch-watchdog` 第 6 节把直写当外来内容回收后导致 ≥18 个面内模块在线上失联）。用户裁决采用**方案 A（宿主管线作唯一载体）**：AIStudio 不再默认直写宿主树，改为生成单枚经洁净室认证的宿主覆盖补丁登记进宿主 SPECS。同时修复实测暴露的 5 处 v0.23.6 面内运行时缺陷。

## 变更

1. **默认宿主写入隔离（`scripts/deploy-agent-runtime.mjs`）**：
   - 未显式指定 `--runtime` / `RUNTIME_DEPLOY_TARGET` / `RUNTIME_DEPLOY_MANIFEST` 时，无论主检出还是 linked worktree，默认目标一律重定向至检出内 `.runtime-deploy-shadow/`，不再触碰 `~/.hermes/hermes-agent`。
   - 影子目录内差异自动收口（不走真实宿主树的 `kept` 保留语义，防止 `npm run inject` 预检因影子旧副本死锁）。
   - 应急直写宿主需显式设置 `RUNTIME_DEPLOY_ALLOW_HOST_WRITE=1`（linked worktree 还需同时设置 `RUNTIME_DEPLOY_ALLOW_WORKTREE=1`）。
2. **宿主单载体补丁导出（`scripts/deploy-agent-runtime.mjs --export-host-patch`）**：
   - 纯读取 git 受控真源（`patches/series` + `patches/*.patch` + `runtime-manifest.json` + `runtime/`）与宿主仓 `HEAD` / `SPECS`，不依赖易变工作树 `vendor/hermes-agent/`。
   - 在临时隔离目录内完成：宿主前序 SPECS 回放（`H0`）→ AIStudio 119 枚 agent 补丁回放 → `runtime/` 与触碰面覆盖（共享跟踪文件采用 `git merge-file` 三方合并，冲突即 fail-closed 中止）→ 洁净室全量正放 + 全量反查（`git apply --reverse --check`）认证；`--write` 通过后原子落盘至 `~/.hermes/patches/rederived-20261203/hermes-aistudio-agent-overlay.patch`。
   - 复用既有脚本实现，机制预算增量：`+0 scripts / +0 patches / +0 gates / +0 npmScripts`。
3. **v0.23.6 面内运行时缺陷修复（5 处）**：
   - `patches/813-hermes-host-hotfix-port.patch`（`tools/calls.py`）：`action_gate` 块误插在 `if block_message is not None:` 之前，导致 `skip_pre_tool_call_hook=True` 且 `agent.action_gate` 在场时触发 `UnboundLocalError: block_message`。将 `action_gate` 块移至 `plugin_block` 检查之后。
   - `patches/614-agent-evidence-reducer.patch`、`patches/771-agent-evidence-reducer-archive-failthrough.patch`、`runtime/tools/evidence_reducer.py`：v0.23.6 已迁移 `tools.tool_result_storage` → `tools.results`，修正导入，消除每次归约静默退化为 `passthrough_archive_error`。
   - `runtime/tools/obs_recall_tool.py`：同步 v0.23.6 迁移后的导入（`tools.results` 与 `terminal_backends.lifecycle`）。
   - `patches/404-agent-roster-config-layer.patch`：修正 `tools.delegate_tool_config` → `agent.subagents.config`。
   - `patches/763-agent-unified-approval-ledger.patch`、`patches/806-agent-approval-outcome-guard.patch`、`runtime/tools/outcome_policy.py`：修正 `from tools import approval_context` → `from approval import context as approval_context`。
4. **守门测试更新（`scripts/__tests__/deploy-agent-runtime.test.ts`）**：覆盖主检出默认影子重定向、双显式放行与单缺放行拦截。

## 决策记录

| # | 决策 | 依据 | 代价 / 备选 |
|---|---|---|---|
| D1 | 主检出与 linked worktree 均默认重定向至 `.runtime-deploy-shadow/` | 用户裁决方案 A：宿主管线为唯一权威，彻底消灭 `.bak.<epoch-ms>` 覆盖波与看门狗回收拉锯 | 应急直写多一个环境变量 `RUNTIME_DEPLOY_ALLOW_HOST_WRITE=1`；备选（仅拦 worktree）无法阻止主检出 `npm run inject` 改写宿主 |
| D2 | `--export-host-patch` 并入 `deploy-agent-runtime.mjs`，不新增脚本 | 遵守机制预算上限（`scripts: 78`），零新增脚本文件 | 单脚本行数增加约 130 行；备选（独立脚本）须走预算扩容 |
| D3 | 导出器从 git 受控 `patches/series` + `runtime/` 现场回放，不读 `vendor/hermes-agent/` 工作树 | 2026-12-03 23:24 实测工作树可能被其他会话 `clean` 重置；从 git 受控源回放保证 100% 可复现 | 导出耗时约 2 分钟；备选（直接读 vendor）易受并发会话脏/净态影响 |
| D4 | 5 处 v0.23.6 兼容缺陷直接修在仓内原属主补丁与 `runtime/` 模板，不加新补丁 | 保持 `patches: 509` 预算不变，且下次导出不会把 `UnboundLocalError` 带回宿主 | 修改既有补丁已通过 119/119 纯净 v0.23.6 重放验证 |

## 验证

- [x] `npx vitest run scripts/__tests__/deploy-agent-runtime.test.ts scripts/__tests__/deploy-patch-touched.test.ts`：2 个测试文件、25/25 用例通过。
- [x] 纯净 v0.23.6（`a6d60eda2aa6`）上按序重放 `patches/series` 全部 119 枚 `hermes-agent` 补丁：119/119 应用成功、0 失败。
- [x] `node scripts/deploy-agent-runtime.mjs --export-host-patch --write`：导出 171 文件（含 4 文件三方合入：`gateway/run_startup.py`、`persistence/sqlite/_state/readpool.py`、`plugins/kanban/dashboard/plugin_api.py`、`tests/hermes_cli/test_kanban_db.py`），洁净室 41/41 正向重放 + 41/41 反向校验全过。
- [x] 宿主树双轮验收：`apply-source-patches.sh` 第 1 轮 35 APPLIED / 6 PRESENT（0 CONFLICT，DEP-GATE ✓），第 2 轮 41/41 PRESENT；`test_evidence_reducer.py`、`test_observation_pack_recall.py`、`test_agent_roster.py`、`test_kanban_db.py`、`test_kanban_guardrail_contract.py`、`test_holder_read_conn_pool.py` 全过，`tools/calls.py` `UnboundLocalError` 消除。
- [x] 治理门禁：`node scripts/governance-lint.mjs --budget`、`node scripts/merge-invariants.mjs --check`、`node scripts/maintenance/gen-doc-indexes.mjs --write` 通过。

## 任务卡七项

### 业务完成条件
AIStudio 默认不再向 `~/.hermes/hermes-agent` 写入任何文件，宿主树所有面内/面外补丁统一由宿主 `SPECS` 管线承载；`deploy-agent-runtime.mjs --export-host-patch --write` 可重复生成并洁净室认证单枚宿主覆盖补丁；5 处 v0.23.6 面内运行时缺陷全部修复并通过测试。

### 输入与来源
用户裁决「按建议完成」（方案 A：宿主管线作唯一载体）；AIStudio `patches/series`、`patches/*.patch`、`runtime-manifest.json`、`runtime/`；宿主仓 `HEAD=a6d60eda2aa6` 与 `~/.hermes/patches/apply-source-patches.sh`。

### 工作流边界
只覆盖 AIStudio 的 `scripts/deploy-agent-runtime.mjs`、其测试、5 处既有 agent 补丁/模板与本规格文档；不触碰 `vendor/` 提交态、不触碰 `.claude/worktrees/l035-followups-1203`、不推送远端、不改动 `cc-switch` 模型配置。

### 工具与副作用
写入 AIStudio 仓库文件与规格索引，在本地生成一次 git commit；运行 `--export-host-patch --write` 时写入 `~/.hermes/patches/rederived-20261203/hermes-aistudio-agent-overlay.patch`，临时目录结束后自动清理。

### 结果与证据
vitest 25/25 通过；119/119 agent 补丁纯净重放通过；洁净室 41/41 正反认证通过；宿主 `apply-source-patches.sh` 幂等 41/41 PRESENT；治理门禁全过。

### 异常与恢复
若 `--export-host-patch` 遇到三方合并冲突或洁净室正/反校验失败，脚本 fail-closed 退出 1 且不改写目标补丁文件；若需紧急回退 AIStudio 侧改动，可 `git revert` 本提交。

### 验收反例
1. 在主检出执行 `node scripts/deploy-agent-runtime.mjs`（不设 `RUNTIME_DEPLOY_ALLOW_HOST_WRITE`）→ 不得创建或写入 `$HOME/.hermes/hermes-agent`，输出必须包含 `.runtime-deploy-shadow`。
2. 在 linked worktree 仅设 `RUNTIME_DEPLOY_ALLOW_WORKTREE=1` 但未设 `RUNTIME_DEPLOY_ALLOW_HOST_WRITE=1` → 仍须重定向到 `.runtime-deploy-shadow`。
3. 导出补丁时若任一前序 SPECS 补丁在叠加覆盖层后 `git apply --reverse --check` 失败 → 导出必须失败退出 1 且不得落盘。

## 设计文档影响

DESIGN_SYNC: none —— 属既有运行时部署通道的宿主单载体守卫收口与 5 处 v0.23.6 兼容修复，未改变系统外部架构契约与公开 API。
