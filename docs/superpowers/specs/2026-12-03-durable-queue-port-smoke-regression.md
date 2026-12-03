# 2026-12-03 宿主落盘队列移植（补丁 827）与部署冒烟命令表探针的回归测试

本规格记录两件收口事项：把宿主的「网关启动恢复队列落盘」热修移植为补丁 827，使仓内部署不再把它从宿主树上抹掉；给已合入的部署冒烟命令表探针补一条回归测试。读者是维护补丁序列与部署脚本的人。

## 变更

1. **补丁 827 `agent-gateway-startup-restore-durable-queue`**（新增 series 条目；补丁文件逐字节取自宿主 `~/.hermes/patches/hermes-gateway-startup-restore-durable-queue.patch`）。宿主上的效果：适配器已经收下的入站消息，在网关进程随后死亡时也会留在磁盘上，下次启动时恢复处理。改动落在 `gateway/run_startup.py`、`gateway/run_runtime_init.py`，附带测试 `tests/gateway/test_startup_restore_durable_queue.py`（5 例）。
2. **`scripts/__tests__/deploy-agent-runtime.test.ts` 新增一例**。目标树的 `GatewayRunner._PLAIN_COMMANDS` 含没有 handler 的命令时，部署以 `failed`、退出码 1 结束并点名悬空命令；补齐 handler 后以 `complete`、退出码 0 结束。用例用真 `python3` 执行探针本体，环境没有 python3 时跳过。

验收项：

- 验收 1：仓内全量重放（`npm run clean` 后 `npm run inject`）状态为 complete，523 枚补丁全部应用，827 为 applied；紧接的第二次 inject 为 noop。
- 验收 2：对宿主树的只读 dry-run 里，`gateway/run_runtime_init.py` 不再出现在覆盖清单，清单文件数由 59 件降到 58 件。
- 验收 3：补丁自带测试在带 827 的拼合树上 5 例通过，在纯净 v0.23.6 上 5 例失败。
- 验收 4：`scripts/__tests__/deploy-agent-runtime.test.ts` 11 例全部通过。

## 决策记录

| # | 决策 | 依据 |
|---|---|---|
| D1 | 以补丁承载移植，补丁文件与宿主补丁逐字节相同，不并进别的补丁 | 宿主补丁由宿主 `apply-source-patches.sh` 认证，两侧文件相同才能逐件对账；它有自己的测试，功能独立 |
| D2 | 排在序列末尾、786/788/789 之后 | 这三枚补丁都改 `gateway/run_startup.py`，放在它们之后才能干净套用 |
| D3 | 不抬治理预算 `limits.patches`（509） | 序列现有 509 枚：11-29 定额 509，12-03 退役 794 后为 508，本补丁补回 509；`governance-lint --budget` 零问题 |
| D4 | 新增的测试文件不登记进 `runtime-manifest.json` | 宿主已带有同一份测试（两侧哈希相同），登记只会扩大部署面，不改变宿主内容 |
| D5 | `gateway/run_startup.py` 保留与宿主的余差 | 余差是 786/788/789 带入的三个 watcher（`_followup_watcher`、`_dreaming_watcher`、`_deferred_approval_watcher`），宿主没有这三项功能；落盘段两侧逐行相同 |

## 任务卡七项

### 业务完成条件
仓内部署面带上落盘段，宿主的落盘队列功能不再被部署抹掉；冒烟命令表探针有回归测试守住。

### 输入与来源
宿主补丁 `hermes-gateway-startup-restore-durable-queue.patch`；规格 2026-12-03-deploy-smoke-command-table-probe（冒烟探针）与 2026-12-03-pending-closeout-batch（事故附记）。

### 工作流边界
只动 `patches/827-agent-gateway-startup-restore-durable-queue.patch`、`patches/series`、本规格与部署脚本的测试文件。不改部署脚本的同步语义，不改宿主树。

### 工具与副作用
inject 全量重放会重建 `vendor/` 三棵树的注入态（先按清单反放 522 枚，再重放 523 枚）。部署阶段用 `RUNTIME_DEPLOY_TARGET` 指到临时目录，不写宿主。

### 结果与证据
清单 `.overlay-injected.json` 为 complete、523 枚；重放前后的注入态逐文件哈希比对只差 827 的三个文件。证据日志在本机临时目录 `/tmp/aistudio-827-closeout/`。

### 异常与恢复
重放失败时清单状态为 failed，按脚本提示重新 `npm run clean && npm run inject`。注入态由序列定义，重放即可重建，不需要备份。

### 验收反例
- 只把补丁文件放进 `patches/` 而不登记 series：inject 的部署面不含 827，宿主 dry-run 的覆盖清单仍是 59 件。
- 冒烟探针只测 `import gateway.run`：13:16 事故那种命令表悬空的部署照样通过（提交 `965be435a` 之前的形态）。

## 验证

- [x] 全量重放：`npm run clean` 反放 522 枚，`vendor/` 修改 0、未跟踪 0；`npm run inject` 退出码 0，输出 `done（status=complete）`，827 为 applied，清单 523 枚（hermes-studio 390、hermes-agent 119、zcode 14）。清单记录的根路径随仓库搬迁更新为 `/Volumes/nvme2230/home-lab/AIStudio/vendor`，增量注入恢复可用。
- [x] 幂等：第二次 inject 输出「manifest v2 与 series 前缀精确一致（noop）」，重放 0 枚。
- [x] 复现性：重放前后 `vendor/` 注入态各有 500 与 502 个文件，逐文件哈希比对，差异只有 `gateway/run_startup.py`（内容变）、`gateway/run_runtime_init.py`（新进修改集）、`tests/gateway/test_startup_restore_durable_queue.py`（新增），其余逐字节相同。
- [x] 宿主只读 dry-run（不带 `--apply`）：触碰待收口由 59 件降到 58 件，`gateway/run_runtime_init.py` 退出覆盖清单。`gateway/run_startup.py` 仍在清单内，与宿主的差异只有 watcher 元组一行；模拟部署产物里两个文件的落盘段与宿主相同（`durable` 命中各 4 处、3 处）。
- [x] 测试：拼合树上 `tests/gateway/test_startup_restore_durable_queue.py` 5 例通过；同一文件放到纯净 v0.23.6 上 5 例失败；`npx vitest run scripts/__tests__/deploy-agent-runtime.test.ts` 11 例通过。
- [x] 门禁：`governance-lint --budget` 0 问题；`merge-invariants --check` 通过；三个目标文件语法解析通过。
- [ ] 未执行：本批 `npm test` 全量与 `regress --scope merge`，由收口批的回归步骤覆盖（规格 2026-12-03-pending-closeout-batch）。

## 设计文档影响

DESIGN_SYNC: none——补丁序列增一枚宿主热修的移植件，不新增本仓功能，不触及整合正本与数字总账。
