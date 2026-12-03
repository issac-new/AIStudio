# 2026-12-04 任务卡归还批（L035 台账批推送后）

> 状态：已执行。依据仓规第 14 条单槽位协议：L035 跟进卡 `l035-followup-20261203` 占用槽位完成推送（main b4cf23178..834c77392 已上远端，L0 六门全 PASS、推送前回归 6 面 6 通过），现按字节归还 run32-plan-sync-20261126 的登记与两道门绑定。

写给谁看：本仓 AI 会话——确认槽位归还的留痕与校验。

## 变更

1. `.qgate/registers/task-intent.json`、`custom/qgate/gate-packs/l0/gates/scope-check.yaml`、`custom/qgate/gate-packs/l0/gates/intent-drift.yaml` 三件按字节还原到借出前版本（真源＝提交 `dcedd9394` 的树内容；卡文件 sha256 `25601f97…`、md5 `4937a327…` 与 `~/.backup/host-pay-agentpay-20261203/task-intent.run32.json` 留底逐字节一致；两道门的 `acknowledgedSha256` 同为 `25601f97…`）。
2. 借出期间完成的事：L035 台账点名刷新批与跟进批（规格 `2026-12-03-tech-ledger-refresh-delta-absorption.md`、`2026-12-03-l035-followup-closeout.md`）共 12 笔推上远端；同批带出宿主单载体收口批（`1dcd277d3`，规格 `2026-12-03-host-single-carrier-overlay-patch.md`）、yuan-sweep 并行度批（合并 `9cca5a28e`，规格 `2026-12-03-yuan-sweep-parallel-jobs.md`）与合并档回归修复批（`834c77392`，规格 `2026-12-04-merge-regression-fixes.md`）——卡的陈述与验收按第 14 条补记这两批（`496a343f5`），两道门按 147 个变更文件实跑通过。

## 决策记录

| # | 决策 | 依据 | 备选与否决理由 |
|---|---|---|---|
| D1 | 归还留底从 git（`dcedd9394`）重建，home 目录备份只作旁证 | `/tmp` 与机器外位置都可能丢；git 是耐久单一事实源，两通道哈希一致 | 只依赖备份文件（否决：会丢） |
| D2 | 归还提交带一份独立治理规格 | L2 要求改动 `custom/qgate/**` 的变更集在本分支带规格；归还批没有可挂靠的内容规格 | `git commit --no-verify`（否决：绕过守卫） |

## 验证

验收口径：三件哈希与借出前一致，且推送前门在 run32 卡下通过。三件 sha256/md5 与 git 真源、home 备份逐字节一致；推送结果见本仓主干记录（`834c77392` 之后的归还提交）。【已过：文件级核对 2026-12-04 00:55】

## 设计文档影响

DESIGN_SYNC: none —— 纯治理载体按字节归还，无设计面变更。
