# 任务卡归还：v1.0.34-overlay 发版批推送完成（2026-12-20）

## 变更

v1.0.34-overlay 发版批双通道推送完成（ModelScope `b558801..1ceb371`、GitHub main `e5dfcb5b1d..c49c5df5f3`＋双标签＋Release 三资产回验逐件相等），推送卡按仓规第 14 条按字节归还 n39-1821-harness-gates-20261209：`.qgate/registers/task-intent.json`、`custom/qgate/gate-packs/l0/gates/{scope-check,intent-drift}.yaml`（acknowledgedSha256 复位 279d8a41…）三件从借卡父提交 `297fa9afe1` 的树逐字节取回，未做任何修订。

归还时点的卡（release-v1033-overlay-20261217）是 v1.0.33 发版轮所借；本版推送沿用了该卡的 scope 家族（逐文件核对范围外为 0）——卡的陈述与验收引用 v1.0.33 链，其 scope 覆盖 v1.0.34 全部变更集，按 12-17 轮 D5 的借卡沿用口径归位。

## 决策记录

| # | 决策 | 依据 | 代价与备选 |
|---|---|---|---|
| D1 | 归还即复位到借卡父提交的三个字节态，不代写 v1.0.34 新卡 | 每版推送一张卡，v1.0.34 推送已完成（双通道回验全绿），下版推送时再按 12-17 轮口径新借 | 无 |

## 验证

- 归还后逐字节比对：`git diff 297fa9afe1 -- .qgate/registers/task-intent.json custom/qgate/gate-packs/l0/gates/{scope-check,intent-drift}.yaml` 为空（借卡父提交的树复位）。
- 两门 acknowledgedSha256 均复位 279d8a4108af014f91806d7abc9b1d451561443c0cb65cd57ee930c991a4ffd9。

## 设计文档影响

DESIGN_SYNC: none——治理记录面，无对账点。

## 任务卡

### 完成条件

三件按字节复位且守门通过；推送完成（本规格随归还提交推送）。

### 验收反例

复位后卡 taskId 不是 n39-1821-harness-gates-20261209 → 红例。两门 acknowledgedSha256 与 279d8a41 不符 → 红例。
