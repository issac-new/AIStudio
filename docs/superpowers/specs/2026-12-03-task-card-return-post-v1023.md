# 2026-12-03 任务卡归还批（v1.0.23 发版推送后）

> 状态：已执行。依据仓规第 14 条单槽位协议：发版卡 `release-v1023-overlay-20261203` 借出槽位完成推送（main 208abdbd4..0fa4291c7 与 tag v1.0.23-overlay 均已上远端），现按字节归还 run32-plan-sync-20261126 的登记与两道门绑定。

写给谁看：本仓 AI 会话——确认槽位归还的留痕与校验。

## 变更

1. `.qgate/registers/task-intent.json`、`custom/qgate/gate-packs/l0/gates/scope-check.yaml`、`custom/qgate/gate-packs/l0/gates/intent-drift.yaml` 三件按字节还原到借出前版本（真源＝提交 `81377ecff` 的树内容；哈希 ade4ad2a／a751a2b9／25601f97 逐字节核对，非 /tmp 留底——/tmp 曾被系统清理，改从 git 耐久源重建）。
2. 归还过程留痕：发版卡借出期间完成版本进位、回归、打包（bundle c57c863f7442）、预检、推送与双通道发布；期间 scope-check 一次拒推（AGENTS.md/README.md 两根文件在卡范围外）经 `intent --revise` 补范围后放行，属门禁正确行为。

## 决策记录

| # | 决策 | 依据 | 备选与否决理由 |
|---|---|---|---|
| D1 | 归还留底从 git（81377ecff）重建而非 /tmp | /tmp 三件遭系统清理丢失；git 是耐久单一事实源，哈希逐字节吻合 | 依赖 /tmp 留底（否决：已不存在） |

## 验证

三件 shasum 与借出前留痕一致（ade4ad2a23…／a751a2b90b…／25601f978f…）。【已过】

## 设计文档影响

DESIGN_SYNC: none —— 纯治理载体按字节归还，无设计面变更。
