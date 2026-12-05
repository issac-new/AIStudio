# 2026-12-05 宿主独有补丁移植（补丁 828、829、830）与部署预检回到一致

本规格记录一件事：把宿主管线上三条没有进仓的补丁移植成仓内编号补丁，使仓与宿主对四个部署面文件逐字节一致，仓对宿主的只读部署预检回到 complete。读者是维护补丁序列、部署脚本与宿主安装树的人。它清偿挂账台账 2026-12-04-release-v1025-pending-batch 的 N38-17。

## 背景

- 宿主安装树 `~/.hermes/hermes-agent` 由宿主管线 `~/.hermes/patches/apply-source-patches.sh` 维护：在上游检出上按 `SPECS` 清单（42 条活跃条目）顺序打补丁。仓的 agent 覆盖层以清单第 41 条 `rederived-20261203/hermes-aistudio-agent-overlay.patch`（2026-12-04 00:05 导出）出现。
- 2026-12-05 两次带写入的直写部署（`RUNTIME_DEPLOY_ALLOW_HOST_WRITE=1 node scripts/deploy-agent-runtime.mjs --apply`）之后，宿主管线的完成更新流程在两三分钟内把树写回，哨兵日志 `~/.hermes/logs/tree-strike-sentinel.log` 当天记 14 次树变更事件。写回后仓与宿主的差异落在四个文件上。
- 四个文件的差异来源：`gateway/run_startup.py` 多宿主第 42 条补丁的 117 行；`persistence/sqlite/_state/readpool.py` 多宿主第 38 条补丁（单文件读池上限 16、进程级 64）；`tests/hermes_cli/test_kanban_db.py` 多宿主第 26 条补丁的测试调整 7 行，代码侧 `hermes_cli/kanban_db_connect.py` 两边已逐字节相同；部署清单文件 `runtime/gateway/run_inbound.py` 的宿主版多第 42 条补丁的 22 行，模板指纹等于该补丁的改前指纹。
- 两条宿主补丁对仓注入态做 `git apply --check --directory=vendor/hermes-agent` 都通过。

## 变更

1. **补丁 828 `agent-weixin-peer-wait-redelivery`**。补丁文件逐字节取自宿主 `~/.hermes/patches/hermes-weixin-peer-wait-redelivery-20261204.patch`（十个文件，1098 行）。宿主上的效果：微信一类的平台在对方先发来一条消息之前拒收机器人主动发送，回复停在等待里；对方再来消息时，这些回复立即补发。改动落在 `gateway/delivery_ledger.py`、`gateway/platforms/base_delivery_ledger.py`、`gateway/run_inbound.py`、`gateway/run_startup.py`、`persistence/authority/coordination.py`、`persistence/sqlite/gateway/_delivery_ledger.py` 与四个测试文件。
2. **补丁 829 `agent-readpool-multiplex-budget`**。逐字节取自宿主 `hermes-readpool-multiplex-budget-20261202.patch`（一个文件）。单文件读池上限由 8 调到 16，进程级由 24 调到 64。
3. **补丁 830 `agent-kanban-db-workspace-kind-heal-test`**。`tests/hermes_cli/test_kanban_db.py` 一处断言，内容等于宿主树现状与仓注入态之差，即宿主第 26 条补丁 `hermes-kanban-connect-envgate.patch` 留在宿主上的测试段。
4. **`runtime/gateway/run_inbound.py`** 换成宿主当前文件，它与模板只差第 42 条补丁的 22 行。
5. **`patches/series`** 登记三枚；**`config/mechanism-budget.json`** 的 `limits.patches` 由 509 改 512，并追加一条变更记录（按文本插入，不做整体重新序列化）。
6. **守门测试**。`scripts/__tests__/deploy-patch-touched.test.ts` 加一例：三枚补丁都路由到 hermes-agent，它们的文件进入 agent 面触碰集合。

验收项：

- 验收 1：新工作树全量注入 complete，828、829、830 为 applied；第二次注入为 noop。
- 验收 2：`vendor/hermes-agent` 下的 `gateway/run_startup.py`、`persistence/sqlite/_state/readpool.py`、`tests/hermes_cli/test_kanban_db.py` 与 `runtime/gateway/run_inbound.py` 同宿主文件 `cmp` 一致。
- 验收 3：对真宿主只读预检（`RUNTIME_DEPLOY_ALLOW_HOST_WRITE=1 node scripts/deploy-agent-runtime.mjs`，不带 `--apply`）：待同步 0、保留目标 0、差异 0、触碰待收口 0，`RESULT status=complete`。
- 验收 4：拼合树上 `tests/gateway/test_delivery_ledger_peer_wait.py`、`tests/contracts/authority/test_delivery_ledger_contract.py`、`tests/persistence_sqlite/authority/test_coordination_obligations.py`、`tests/hermes_cli/test_kanban_db.py` 全部通过。
- 验收 5：`npx vitest run scripts/__tests__/deploy-patch-touched.test.ts` 通过；`node scripts/governance-lint.mjs --budget` 0 问题。
- 验收 6：本批不写宿主、不重启网关；验收 3 读取前后哨兵日志没有新的树变更事件。

## 决策记录

| # | 决策 | 依据 |
|---|---|---|
| D1 | 828 与 829 各成一枚补丁，补丁文件与宿主补丁逐字节相同；830 只取第 26 条的测试段 | 同补丁 827 的先例：两侧文件相同才能逐件对账；三条来源不同、功能独立 |
| D2 | 三枚排在序列末尾 | 828 改 `gateway/run_startup.py` 与 `gateway/run_inbound.py`，827、533 先改过这两个文件；829 改 755 碰过的文件 |
| D3 | 抬 `limits.patches` 509 到 512 | 治理 lint 要求上限等于在册数，超限与留空余都报错 |
| D4 | 828 新增的测试文件不登记 `runtime-manifest.json` | 同 827 的决策：宿主已带同一份文件，触碰面派生已经覆盖它 |
| D5 | 不重导宿主载体补丁，不动宿主清单第 42 条 | 宿主内容与仓已经一致；下次发布 agent 面改动时按单载体流程重导，届时第 42 条按签名检查跳过或退役 |
| D6 | 读池上限 16 与 64 照搬进仓，不改成可配置 | 目标是与宿主逐字节一致；数值来自宿主 2026-12-02 的实测调优，改写数值或注释都会重新拉开差异 |
| D7 | 本批不对宿主做任何写入 | 2026-12-03 单载体收口后宿主安装树归宿主管线独占；直写会被写回，还会在重启网关时装载到错的版本（台账 N38-3） |

## 任务卡七项

### 业务完成条件

仓的注入态带上三条宿主补丁，仓与宿主对四个文件逐字节一致，对宿主的只读部署预检为 complete。

### 输入与来源

宿主补丁 `hermes-weixin-peer-wait-redelivery-20261204.patch`、`hermes-readpool-multiplex-budget-20261202.patch`、`hermes-kanban-connect-envgate.patch`（测试段）；挂账台账 N38-17；规格 2026-12-03-durable-queue-port-smoke-regression（移植先例）。

### 工作流边界

只动 `patches/828-agent-weixin-peer-wait-redelivery.patch`、`patches/829-agent-readpool-multiplex-budget.patch`、`patches/830-agent-kanban-db-workspace-kind-heal-test.patch`、`patches/series`、`runtime/gateway/run_inbound.py`、`config/mechanism-budget.json`、`scripts/__tests__/deploy-patch-touched.test.ts`、本规格与设计文档索引。不改部署脚本的同步语义，不写宿主，不重启网关。

### 工具与副作用

新工作树的全量注入会重建该工作树 `vendor/` 三棵树的注入态。对宿主只跑不带 `--apply` 的只读预检。

### 结果与证据

读数记在「验证」一节；证据日志在本机临时目录 `/tmp/n38r/port/`。

### 异常与恢复

注入失败时清单状态为 failed，按脚本提示重新 `npm run clean && npm run inject`。注入态由序列定义，重放即可重建，不需要备份。宿主树本批不改，没有回滚面。

### 验收反例

- 只把补丁文件放进 `patches/` 而不登记 series：注入态不带三条补丁，对宿主预检仍是触碰待收口 3、保留目标 1。
- 只登记 828 不改模板 `runtime/gateway/run_inbound.py`：清单面上 `gateway/run_inbound.py` 仍按保留目标处理，预检仍是 partial。
- 只做移植、不核读数：宿主第 42 条补丁排在载体之后，仓内序号一旦写错，重导载体时两侧会重复或互相覆盖。

## 验证

读数采集于 2026-12-05 15:46 到 15:55，证据日志在本机临时目录 `/tmp/n38r/port/`。

- [x] 验收 1：新工作树全量注入输出 `[inject] done（status=complete）`，退出码 0；827 之后依次出现 `applied patch: 828-agent-weixin-peer-wait-redelivery.patch`、`829-agent-readpool-multiplex-budget.patch`、`830-agent-kanban-db-workspace-kind-heal-test.patch`，目标都是 hermes-agent。第二次注入输出「注入态与 series 前缀精确一致（v2 noop，status=complete）」。三枚补丁对注入态做 `git apply --reverse --check --directory=vendor/hermes-agent` 都通过，说明树里带的正是这三枚。
- [x] 验收 2：工作树 `vendor/hermes-agent` 下的 `gateway/run_startup.py`、`gateway/delivery_ledger.py`、`gateway/platforms/base_delivery_ledger.py`、`persistence/authority/coordination.py`、`persistence/sqlite/gateway/_delivery_ledger.py`、`persistence/sqlite/_state/readpool.py`、`tests/hermes_cli/test_kanban_db.py`、`tests/gateway/test_delivery_ledger_peer_wait.py` 与三个契约测试同宿主文件 `cmp` 一致；`runtime/gateway/run_inbound.py` 同宿主文件一致。`vendor/hermes-agent/gateway/run_inbound.py` 与宿主差两行注释，是模板相对注入态的既有差异，按清单以模板为准。
- [x] 验收 3：对真宿主只读预检（工作树内，`RUNTIME_DEPLOY_ALLOW_HOST_WRITE=1 RUNTIME_DEPLOY_ALLOW_WORKTREE=1 node scripts/deploy-agent-runtime.mjs`，不带 `--apply`）：清单 72 加补丁触碰 144，相同 216，待同步 0，保留目标 0，差异 0，触碰待收口 0，`RESULT status=complete`，退出码 0。移植前同一预检的读数是相同 204、保留目标 1、触碰待收口 3、partial。
- [x] 验收 4：宿主解释器（Python 3.14，pytest 9.1.1）在隔离的 `HERMES_HOME` 下跑 `tests/gateway/test_delivery_ledger_peer_wait.py`、`tests/contracts/authority/test_delivery_ledger_contract.py`、`tests/persistence_sqlite/authority/test_coordination_obligations.py`、`tests/hermes_cli/test_kanban_db.py`：120 通过、2 跳过，27 秒。反向探针：把带 828 的三份测试放到没有 828 的代码（主检出注入态）上，两份在收集阶段报 `ImportError: cannot import name 'OBLIGATION_PEER_WAIT_MARKER'`，退出码 2。
- [x] 验收 5：`scripts/__tests__/deploy-patch-touched.test.ts` 14 例通过，其中本批新增 2 例；连同 `deploy-agent-runtime`、`inject-check`、`inject-manifest`、`inject-planner`、`inject-noop-guard`、`verify-release-manifest` 六个测试文件共 98 例通过。`node scripts/governance-lint.mjs --budget` 0 问题，43 条告警是决策台账旧行缺字段，本批之前就有。
- [x] 验收 6：本批没有对宿主做任何写入。预检读取前后哨兵日志的树变更事件都是 139，读取后 20 秒内宿主树 `.py` 改写 0 个；网关进程 4384 没有重启。
- [x] 门禁：设计文档索引重新生成 0 问题；合并不变量检查结果见提交前实测输出。
- [ ] 未执行：本批 `npm test` 全量与 `regress --scope merge`。本批只增三枚补丁、一份模板与一例守门，相关守门已单跑；全量留给下一次带推送指令的批次，推送前钩子会跑回归矩阵。合入主干后主检出要重新注入一次才带上三枚补丁。

## 设计文档影响

DESIGN_SYNC: none——补丁序列增三枚宿主补丁的移植件，不新增本仓功能，不触及整合正本与数字总账。
