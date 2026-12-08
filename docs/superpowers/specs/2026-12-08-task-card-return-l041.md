# 任务卡归还治理规格：吸收批借还（2026-12-08）

吸收总账：不适用（治理动作，无外来材料——任务卡借还记录，非吸收轮）。对象：AIStudio。深度：不适用（治理动作，无外来材料）。

本规格记录一次任务卡槽位借还的治理动作：Anthropic FDE 13 步吸收批（合并提交 7b4089c34、推送 e9aef9dfd）推送前，槽位里是 run32-plan-sync-20261126 批的在途卡。按仓规第 14 条登记本批卡 fde-13steps-absorption-20261208、同步两扇 L0 门 acknowledgedSha256、推送后按字节归还。

## 变更

- 借出：推送前 `.qgate/registers/task-intent.json` 改登本批卡（fde-13steps-absorption-20261208），`custom/qgate/gate-packs/l0/gates/scope-check.yaml` 与 `intent-drift.yaml` 的 acknowledgedSha256 由 25601f97…（run32 卡哈希）改为 31778012…（本批卡哈希），随批推送（提交 3107630、e9aef9d）。
- 归还：推送成功后，三文件按字节恢复到 bf528a629 版本——task-intent.json 回到 run32-plan-sync-20261126 卡（sha256 25601f978f6b03953c1be189edd2ef08221e26b3f964821dc8f0d38896ede842），两绑定回到同一哈希。逐文件 cmp 与 bf528a629 比对零差异。

## 决策记录

| 编号 | 决策 | 理由 |
|---|---|---|
| R1 | 借还而不是等 run32 批先推 | run32 卡的合并在途但未推送，本批收口不依赖它；借还按第 14 条三步走（借出登记绑定、推送、归还）不阻塞 |
| R2 | 本批卡 scope 含 .qgate 与 qgate 门 | 借还流程固有会改这三文件，第一推被 scope-check 拦后修订补登，避免用 waive 或 --no-verify 绕过 |
| R3 | 归还按 bf528a629 字节 | bf528a629 是 run32 卡登记时的 origin/main 基线，逐字节归还可复现、可审计 |

## 验证

- 三文件归还后与 bf528a629 逐字节 `cmp` 零差异（本规格提交前实测）。
- 本批推送已先行通过：pre-push L0 门 6 面全过、推送前回归档 6 面全过（e9aef9dfd）。

## 设计文档影响

DESIGN_SYNC: none。纯治理动作，不触及设计正本机制；借还流程本身已在仓规第 14 条立法。
