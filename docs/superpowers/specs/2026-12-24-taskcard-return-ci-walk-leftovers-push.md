# 任务卡归还：CI 与全路由走查遗留批推送完成（2026-12-24）

> 吸收总账：不适用（治理记录面）

日期：2026-12-24。写给谁看：维护推送前门与任务卡的人——本批怎么借、怎么还。

## 变更

CI 与全路由走查遗留收口批（规格 `2026-12-23-ci-walk-leftovers`）推送完成：`origin/main` 由 `53337416d7` 推进到 `a0ac72eb6c`（分支 `fix/ci-and-walk-leftovers` 的合并提交；推送前回归矩阵 5 面 5 通过：qgate、governance-budget、sim-gates、py-runtime、py-team）。

推送卡按仓规第 14 条按字节归还 `n39-1821-harness-gates-20261209`：`.qgate/registers/task-intent.json`、`custom/qgate/gate-packs/l0/gates/{scope-check,intent-drift}.yaml` 三份从推送前的远端主干 `53337416d7` 的树逐字节取回，未做任何修订。

本批借卡 `ci-walk-leftovers-20261223`（登记在 `0462836220`，卡文件哈希 `e7f14339e4cc…`；登记命令直接重绑了两道门的确认哈希）。

## 决策记录

| # | 决策 | 依据 | 代价与备选 |
|---|---|---|---|
| D1 | 归还即复位到推送前远端主干的三份字节态，不代写新卡 | 每批推送一张卡，本批推送已完成 | 无 |
| D2 | 归还提交在借卡仍在位时推送 | 归还提交改到 `custom/qgate/**` 与 `.qgate/**`，这两处只在借卡 `ci-walk-leftovers-20261223` 的范围内；推完后槽位才回到 `n39-1821` | 无 |
| D3 | 持续集成的读数（`product-tests` 与 `swarm-yuan` 的 macOS 作业）不在本规格补记 | 推送后作业还在跑，读数未采集；采集后记在遗留批规格之外的交付说明里 | 遗留批规格的「完成条件」里持续集成一条没有仓内读数 |

决策只记在本节。

## 验证

- 归还后逐字节比对：`git diff 53337416d7 -- .qgate/registers/task-intent.json custom/qgate/gate-packs/l0/gates/scope-check.yaml custom/qgate/gate-packs/l0/gates/intent-drift.yaml` 为空。
- 复位后卡 `taskId` 为 `n39-1821-harness-gates-20261209`，两道门的确认哈希同为 `279d8a4108af…`。
- 设计文档索引重渲后条目数等于规格数（本规格补登）。
- 本归还提交的推送前门按借卡 `ci-walk-leftovers-20261223` 的范围核对（归还态三份都在其范围内）；推送读数见提交之后的推送输出。

## 设计文档影响

DESIGN_SYNC: none——治理记录面，无对账点。

## 任务卡

### 完成条件

三份按字节复位且推送前门通过；本批推送已完成（本规格随归还提交推送）。

### 输入与来源

仓规第 14 条；借卡提交 `0462836220`；推送前的远端主干 `53337416d7`；推送输出（仓外 `retro-20261223/leftovers-20261223/push-main-leftovers.log`）。

### 工作流边界

归还提交直接落在本地主干后推送，与此前各轮归还的做法一致；不改产品代码，不动宿主安装树与网关。

### 工具与副作用

`git checkout 53337416d7 -- <三份卡文件>`；设计文档索引生成器；`git push origin main`。副作用：任务卡槽位回到归还态。

### 结果与证据

本规格「验证」节的读数。

### 异常与恢复

推送前门拦下：按输出定位，不在主干上绕门；需要再推内容时重新借卡。回退：归还提交整体回退即回到借卡态。

### 验收反例

复位后卡 `taskId` 不是 `n39-1821-harness-gates-20261209` → 红例。三份卡文件与 `53337416d7` 的树有任何字节差异 → 红例。
