# 任务卡归还：挂账清偿批推送完成（2026-12-21）

## 变更

挂账清偿批推送完成（origin/main `a3cce7b12b..1363973e23`：挂账快件 f18db1770a＋P252 红集收口 287b9c8＋借卡提交；pre-push 回归矩阵 6 面 6 过），推送卡按仓规第 14 条按字节归还 n39-1821-harness-gates-20261209：`.qgate/registers/task-intent.json`、`custom/qgate/gate-packs/l0/gates/{scope-check,intent-drift}.yaml` 三件从借卡父提交 `287b9c8` 的树逐字节取回，未做任何修订。

本批借卡 `pending-closeout-p216-p252-20261221`（初登记 dd72b5f8，scope-check 点名借卡三件登记面漏写后 --revise 补登，卡哈希 5902c122）。

## 决策记录

| # | 决策 | 依据 | 代价与备选 |
|---|---|---|---|
| D1 | 归还即复位到借卡父提交的三个字节态，不代写新卡 | 每批推送一张卡，本批推送已完成（6 面 6 过），下批推送时再新借 | 无 |

## 验证

- 归还后逐字节比对：`git diff 287b9c8 -- .qgate/registers/task-intent.json custom/qgate/gate-packs/l0/gates/{scope-check,intent-drift}.yaml` 为空。
- 复位后卡 taskId = n39-1821-harness-gates-20261209。

## 设计文档影响

DESIGN_SYNC: none——治理记录面，无对账点。

## 任务卡

### 完成条件

三件按字节复位且守门通过；推送完成（本规格随归还提交推送，推送面被 n39 卡 scope 覆盖）。

### 验收反例

复位后卡 taskId 不是 n39-1821-harness-gates-20261209 → 红例。
