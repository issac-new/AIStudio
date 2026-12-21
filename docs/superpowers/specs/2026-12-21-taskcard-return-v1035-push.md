# 任务卡归还：v1.0.35-overlay 发版批推送完成（2026-12-21）

## 变更

v1.0.35-overlay 发版批双通道推送完成（ModelScope `1ceb371..c20ccbc` 公网回验逐件相等；GitHub main `1e3ab6f73d..3b601f6698`＋注解标签 v1.0.35-overlay＋Release 三资产 digest 逐件相等），推送卡按仓规第 14 条按字节归还 n39-1821-harness-gates-20261209：`.qgate/registers/task-intent.json`、`custom/qgate/gate-packs/l0/gates/{scope-check,intent-drift}.yaml` 三件从借卡父提交 `c9924bb4` 的树逐字节取回，未做任何修订。

本批借卡 `release-v1035-overlay-20261221`（卡哈希 93d5480b，借卡提交 7f0dcb9c37）；本轮发版链首次把借卡提前到准出链之前（gate 的 L0.scope-check 步要求卡与变更集匹配，v1.0.34 轮口径为推送时借卡——本轮实证准出链也消费卡，借卡时点应提前）。

## 决策记录

| # | 决策 | 依据 | 代价与备选 |
|---|---|---|---|
| D1 | 归还即复位到借卡父提交的三个字节态，不代写新卡 | 本版推送已完成（双通道回验全绿），下批推送时再新借 | 无 |

## 验证

- 归还后逐字节比对：`git diff c9924bb4 -- .qgate/registers/task-intent.json custom/qgate/gate-packs/l0/gates/{scope-check,intent-drift}.yaml` 为空。
- 复位后卡 taskId = n39-1821-harness-gates-20261209。

## 设计文档影响

DESIGN_SYNC: none——治理记录面，无对账点。

## 任务卡

### 完成条件

三件按字节复位且守门通过；推送完成（本规格随归还提交推送）。

### 验收反例

复位后卡 taskId 不是 n39-1821-harness-gates-20261209 → 红例。
