# v1.1.2 换血批借卡推送与归还（2026-12-29）

> 吸收总账：不适用（治理操作）

日期：2026-12-29。写给谁看：核对换血批推送借卡与归还的人。

## 变更

| # | 文件/范围 | 改什么 |
|---|---|---|
| 1 | `.qgate/registers/task-intent.json` | 借槽登记 `vendor-agent-v1112-swap-20261229` 卡（在位卡＝release-v1039-overlay-20261229，先原样留档、推送后归还） |
| 2 | `custom/qgate/gate-packs/l0/gates/scope-check.yaml`、`intent-drift.yaml` | `acknowledgedSha256` 同步为 `1f579551b5b3f5a8f7f53ec55840cfb34ee839339b7574c0ffa10358beb3c5ca` |
| 3 | 本规格 | 借卡与归还的决策与读数 |

## 决策记录

| # | 决策 | 依据 | 代价与备选 |
|---|---|---|---|
| D1 | 借槽推送，不用 waive／--no-verify | 卡单槽位被 v1.0.39 发版卡占用；仓规第 14 条唯一合规通道＝登记本批卡＋绑定同步＋推送后按字节归还 | 等在位卡属主归还则本批推送无限期排队 |
| D2 | 合并在临时合并工作树完成（`merge/v1112-landing`），不经主检出 | 主检出此刻被另一活跃会话实时占用（team/skills 文件 21:51 仍在写）；分支基点＝远端头，合并零冲突 | 等待占用解除则换血批收口停滞 |

## 验证

- 登记：sha256 `1f579551b5b3f5a8f7f53ec55840cfb34ee839339b7574c0ffa10358beb3c5ca`；两处绑定由 CLI 自动回写。
- 合并树三检：release:check 四模块对账全绿；docs:check routes=130；merge-invariants pass。
- 合并档回归 17 面 17 通过退出码 0（工作树 agent-v1112 第三轮，`/tmp/mt-regress-v1112-r3.log`）。
- 归还待办：推送成功后，`.qgate/registers/task-intent.json` 与两处 gate yaml 恢复为 origin/main 在位三件（release-v1039 卡与 `c4375af8…`、对应 intent-drift 绑定）逐字节一致，另起一笔治理提交（本规格声明 DESIGN_SYNC: none）。

## 设计文档影响

DESIGN_SYNC: none——借卡与绑定是推送通道治理操作，不触及能力面；设计正本无对账点。
