# 任务卡借还治理规格：L042 吸收批借还（2026-12-08）

吸收总账：不适用（治理动作，无外来材料——任务卡借还记录，非吸收轮）。对象：AIStudio。深度：不适用（治理动作，无外来材料）。

本规格记录一次任务卡槽位借还的治理动作：k12edu 内容质量吸收批（L042，合并 fd9170fc、收尾 f342236）推送前，`.qgate/registers/task-intent.json` 槽位里是 release-v1029-overlay-20261208 批的卡。按仓规第 14 条登记本批卡、同步两扇 L0 门的 acknowledgedSha256、推送后按字节归还对方卡。

## 变更

- 借出：登记本批卡 `k12edu-content-quality-absorption-20261208`，范围 `docs/**,team/shared/research/**,.swarm-yuan/**,custom/qgate/**,.qgate/**`（含 `custom/qgate/**` 因两扇 L0 门 acknowledgedSha256 绑定文件在 `custom/qgate/gate-packs/l0/gates/` 下，推送时要改它们，scope 必须覆盖——2026-12-07 quad 批实锤）。
- 绑定：`scope-check.yaml` 与 `intent-drift.yaml` 的 `acknowledgedSha256` 由 release-v1029 卡哈希 aefdb0ad… 改登本批卡哈希（revise 后 dfd7e933…）。
- 推送：本批 main 提交（fd9170fc + f342236）经 pre-push 门推 origin/main。
- 归还：推送成功后，`.qgate/registers/task-intent.json` 与两扇门的 `acknowledgedSha256` 按字节恢复到借出前（release-v1029 卡 aefdb0ad…）状态。

## 决策记录

| 编号 | 决策 | 理由 |
|---|---|---|
| G1 | 借出登记范围显式含 `custom/qgate/**` | 两扇门绑定文件在该目录下，缺了推送会被 L0.scope-check 判 outside-task-scope（2026-12-07 先例 ev-979c6e4b） |
| G2 | 归还按字节恢复对方卡与两扇绑定 | 仓规第 14 条：不得用 qgate waive 或 --no-verify 代替；归还要可核验（cmp 零差异） |

## 验证

- 登记后 `node custom/qgate/dist/cli.js intent …` 打印卡哈希，两扇门 acknowledgedSha256 与该哈希一致。
- 模拟 `node custom/qgate/dist/cli.js run L0.scope-check --changed <本批文件> --include-disabled` 与 `intent-drift` 同参，均 PASS。
- 推送后 `git checkout <借出前提交> -- .qgate/registers/task-intent.json custom/qgate/gate-packs/l0/gates/scope-check.yaml custom/qgate/gate-packs/l0/gates/intent-drift.yaml`，cmp 与借出前零差异。

## 设计文档影响

- DESIGN_SYNC: none —— 纯治理借还动作，不触及整合正本与数字总账任何口径。
