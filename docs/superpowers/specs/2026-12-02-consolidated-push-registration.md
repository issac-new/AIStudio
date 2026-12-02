# 合并推送批登记与归还规格

> 状态：执行规格（用户 2026-12-02 指令「合入main 清理无用分支，然后提交并推送」）。
> 读者：本次推送与后续推送会话。

## 变更

- 按 `.qgate/registers/task-intent.json` 登记 `consolidated-push-20261202` 任务卡：范围 `custom/**, docs/**, config/**, team/**, simharness/**, scripts/**, patches/**, .swarm-yuan/**, .qgate/**, README.md, .gitignore`（等于 origin/main..main 实际变更集并集＋登记/绑定随批机械件）。
- `custom/qgate/gate-packs/l0/gates/scope-check.yaml` 与 `intent-drift.yaml` 的 `acknowledgedSha256` 同步为卡哈希 `edc67ba7…`。
- 推送成功后把 `run32-plan-sync-20261126` 的登记与两处绑定按字节归还（字节存 `/tmp/taskcard-run32/`，内容哈希 `25601f97…`）；归还提交引用本规格。
- 新增本规格后运行 `node scripts/maintenance/gen-doc-indexes.mjs --write`，索引随批重生成。

## 决策记录

| 编号 | 决策 | 备选 | 理由 |
|---|---|---|---|
| D1 | 一次合并推送全部 153 提交，不按批拆分推送 | 逐批五次推送 | 每次推送都触发完整 pre-push 门（qgate L0＋11 面），逐批推送成本高且槽位反复借还；本地 main 已按批过合并档回归与全量 vitest，一次性推送风险可控 |
| D2 | 任务卡槽位按仓规第 14 条借还：登记本批→推送→按字节归还 run32 卡 | 保留 run32 卡直接推（会被判范围外）；`qgate waive`/`--no-verify` | 规则明令禁止 waive 与 no-verify；借还是既有先例（e8c2e179f） |
| D3 | 卡范围写实际变更集并集＋随批机械件，不写单批范围 | 只写 FDE 批范围 | scope-check 对整次推送的变更集判范围，单批范围会误报其余已合批 |
| D4 | `dependency-audit` 与 `catalog-check` 不因推送处置：二者不在 pre-push 拦截面（矩阵 push 档无此两面），合并档红为已登记环境红 | 推送前重建 catalog 快照或改依赖清单 | 改清单=绕安全门，重建快照会产生与本批无关的新变更；维持已登记环境红口径 |

## 任务卡

### 完成条件

153 提交推送至 origin/main 成功；pre-push 门全过；推送后 run32 卡按字节归还并提交。

### 输入与来源

用户 2026-12-02 指令「合入main 清理无用分支，然后提交并推送」；本地 main `9d9c873af`；仓规第 14 条；`config/regression-matrix.json` 推送档面清单。

### 工作流边界

只做登记、绑定、提交、推送与归还；不改任何业务代码；不动他会话未提交文件（`simharness/.swarm-yuan/gate-audit.jsonl`、`team/**` 未提交修改、备份目录）；不处置 dependency-audit/catalog-check 环境红。

### 工具与副作用

写 `.qgate/registers/task-intent.json`、两处 gate yaml、本规格与文档索引；`git push origin main` 触发远端更新。无其他副作用。

### 结果与证据

推送输出（pre-push 各面结果）、`git rev-parse origin/main` 推送后等于本地 main、归还提交的按字节比对（sha256 与 `25601f97…` 一致）。

### 异常与恢复

pre-push 任一面失败→按输出定位，属本批问题先修再推；属已登记环境红且在拦截面内→停手报告，不绕门。推送中断→`git fetch` 后重推；卡借还不对称（只借未还）→下一提交立即归还。

### 验收反例

用 `qgate waive` 或 `git commit --no-verify` 代替登记：违规，必须失败；归还时字节省略或改写 run32 卡内容：按字节比对必须发现；把他会话未提交文件混入推送批：`git status` 核对必须拒绝。

## 验证

- 登记：`node custom/qgate/dist/cli.js intent …` 输出卡哈希 `edc67ba7cae02812a4b7f3c195718962f860fb5a28809369f0416795fd699e18`；两处 yaml `acknowledgedSha256` 与之一致。
- 变更集核对：`git diff --name-only origin/main..main` 顶层分布 custom 204／docs 32／config 2／.swarm-yuan 2／team、simharness、scripts、patches、README、.gitignore 各 1，全部落在卡范围内。
- 推送与归还：推送成功——`origin/main e8c2e179f..2ab2dcb58`（2026-12-02 20:01），pre-push 门 `L0 9/9 PASS`＋推送档回归 6 面 6 过；归还提交三文件 sha256 与 `25601f97…/a751a2b9…/ade4ad2a…` 逐字一致（task-intent.json＝25601f97…）。归还提交在本地 main，随下一次推送上远端（先例 e8c2e179f 同型）。

## 设计文档影响

DESIGN_SYNC: none

理由：登记/绑定/推送/归还是治理机械件，不改变产品行为与设计契约。
