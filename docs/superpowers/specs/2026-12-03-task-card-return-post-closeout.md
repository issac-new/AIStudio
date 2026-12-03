# 2026-12-03 任务卡归还批（挂账清偿推送后）

> 状态：已执行。依据仓规第 14 条单槽位协议：清偿卡 `pending-closeout-1203` 借出槽位完成推送（main f8531199d..e4f4f5deb 已上远端，prepush 5 面全过），现按字节归还 run32-plan-sync-20261126 的登记与两道门绑定。

写给谁看：本仓 AI 会话——确认槽位归还的留痕与校验。

## 变更

1. `.qgate/registers/task-intent.json`、`custom/qgate/gate-packs/l0/gates/scope-check.yaml`、`custom/qgate/gate-packs/l0/gates/intent-drift.yaml` 三件按字节还原到借出前版本（真源＝提交 `f8531199d` 的树内容；哈希 8476984e／83485a4f／279c1b32 逐字节核对，tmp 留底与 git 重建双通道同值）。
2. 归还过程留痕：清偿卡借出期间完成 P1-P15 逐项收口（规格 2026-12-03-pending-closeout-batch，提交 48aa5dc）；借出首推被 scope-check 拒一次（借出态 task-intent.json 与 SPEC_REBIND 重绑落库的 spec-receipts.jsonl 两件在卡范围外）——`intent --revise` 补两 glob（4f268e90）后放行（e4f4f5deb），属门禁正确行为。同推连带说明：主检出上他会话（L034 吸收批 feat/tri-article-absorb）的未推合并已按第 14 条协议 `git reset --keep origin/main` 撤回，其四提交保留在原分支，待其会话自行重合并推送。

## 决策记录

| # | 决策 | 依据 | 备选与否决理由 |
|---|---|---|---|
| D1 | 归还留底从 git（f8531199d）重建、tmp 留底仅作旁证 | 发版归还轮教训：/tmp 会被系统清理；git 是耐久单一事实源，双通道哈希一致 | 只依赖 /tmp（否决：会丢） |
| D2 | 他会话未推合并按协议撤回而非代推 | 仓规第 14 条：共用主干上的未推送合并连带阻塞他人推送；非属主不得代解代推 | 顺带代推 L034 批（否决：非属主，越权） |

## 验证

三件 shasum 与借出前留痕一致（8476984e…／83485a4f…／279c1b32…），tmp 与 git 双通道同值。【已过】

## 设计文档影响

DESIGN_SYNC: none —— 纯治理载体按字节归还，无设计面变更。
