# 吸收轮 L066 推送的任务卡借还（2026-12-29）

> 吸收总账：不适用（纯治理提交，没有外来材料；被推送的批次本身是吸收轮 L066，规格 `2026-12-28-identity-ledger-missing-deny.md`）

日期：2026-12-29。写给谁看：核对推送前门 `L0.scope-check` 与 `L0.intent-drift` 绑定的人。

## 变更

| # | 文件 | 改什么 |
|---|---|---|
| 1 | `.qgate/registers/task-intent.json` | 槽位登记本批卡 `absorb-l066-20261229`（范围＝待推送主干相对 `origin/main` 的实际变更集：压在本地主干的一笔在先提交、本批合并与本次借卡），借出前本地主干上在位的是 2026-12-09 的 `n39-1821-harness-gates-20261209`（状态取自本地主干 `efc0164b70`，即上一批发版会话的归还提交） |
| 2 | `custom/qgate/gate-packs/l0/gates/scope-check.yaml` 与 `intent-drift.yaml` | `acknowledgedSha256` 同步为 intent 命令打印的值（命令自动重绑） |
| 3 | 本规格；`docs/manuals/aistudio-design-document-index.md` | 治理借卡与还卡两笔提交；索引重渲 |

## 决策记录

| # | 决策 | 依据 | 代价与备选 |
|---|---|---|---|
| D1 | 沿仓规第 14 条与规格 `2026-11-27-task-card-single-slot-return`、`2026-12-28-taskcard-borrow-return-absorb-l065-push` 的做法：推送前登记本批卡，推送成功后把登记文件与两处绑定按字节归还到在先状态 | 槽位只有一个；远端主干上在位的卡是发版会话的 `release-v1038-overlay-20261227`，它的推送已完成、归还提交 `efc0164b70` 压在本地主干，本次推送把它一并带上去 | 归还提交照旧压在本地主干，随下一次推送上去：单推归还提交会被在位卡的范围判成范围外。不用 `qgate waive`，不用 `--no-verify` |
| D2 | 整合与推送都从一个干净临时检出 `push-absorb-l066` 发起：从本地 `main`（`efc0164b70`，含上一批压在本地主干的归还提交）起临时分支 `chore/push-absorb-l066`，以 `--no-ff` 合入 `fix/identity-ledger-missing-deny`；推送成功后本地主干快进到同一提交 | 主检出里有别的会话未提交的 `team/` 改动，推送前档的 `py-team` 面读工作树。特性分支已先变基到 `origin/main`（`39eaa8b542`），本地主干相对远端只多那一笔归还提交、没有分叉，不需要再做同步合并 | 多一次临时检出的注入与门禁构建件构建；推完经 git 通道移除临时检出 |
| D3 | 卡范围写成六个路径族：`.qgate/registers/**`、`.swarm-yuan/spec-receipts.jsonl`、`custom/qgate/**`、`custom/server/**`、`docs/**`、`team/shared/research/absorption-ledger.md` | 待推送变更集的实际路径都在这六族之内；本批没有改 `vendor/`、`patches/`、`team/` 下其他文件与根文件，范围不写到这些地方 | `custom/server/**` 与 `docs/**` 仍比逐文件略宽，以推送前门的逐文件比对为准 |
| D4 | 合并档回归以变基后的分支尖 `6be4a6fd52` 为准（17 面 16 通过，唯一失败的依赖漏洞审计是 2026-12-28 新发布的两条 `node-forge` 高危通告造成的存量红，与批无关，读数在特性规格）；合并后的待推送树不重跑整档，推送前由推送前钩子对待推送树跑门禁 L0、合不变量与回归矩阵的推送前档 | 待推送树相对已回归过的分支尖只多治理类文件：上一批的任务卡归还（登记文件与两处绑定）、规格收据账本、本规格与重渲的设计文档索引，没有产品代码差异。本机由别的会话与常驻进程占用，当天 1 分钟负载在 140 到 210 之间，一轮整档回归约 7 到 15 分钟 | 合并提交上的整档回归没有独立读数；若推送前档转红，先在临时检出分清是本批提交还是环境造成 |
| D5 | 推送前档按「降级为告警」放行（`QGATE_PREPUSH_ENFORCE=0`），负载闸不等待（`AISTUDIO_REGRESS_LOAD_FACTOR=30`）；不用 `QGATE_PREPUSH_SKIP=1` 整体跳过，不用 `--no-verify` | 用户 2026-12-28 13:30 对同一线的收口明示「直接完成吧 不要管负载问题了」；2026-12-29 重启后负载仍在 140 到 210（Docker 与宿主服务的启动风暴），都不是本会话的进程。检查照跑、照常留痕，失败只告警 | 合并提交上的推送前档若有时间窗判定类的红，由单面复跑补；本机审计多一条降级档记录 |

## 验证

读数采自 2026-12-29 上午，干净临时检出 `.claude/worktrees/push-absorb-l066`（分支 `chore/push-absorb-l066`）。

- 整合：`git merge --no-ff fix/identity-ledger-missing-deny` 得合并提交 `d4df99fd3f`（11 个文件，无冲突；`vendor/` 下没有文件入库）。
- 临时检出注入：`npm run inject` 输出 `[inject] done（status=complete）`；门禁构建件 `npm run qgate:build` 退出码 0；设计文档索引重渲为 994 份、0 个问题。
- 登记：`node custom/qgate/dist/cli.js intent` 打印 `sha256: eb7ba7d2b51aeac05abe42656b70c1060a6b8b8fd9bfffc84f6ee62b0e1b2a27`，并自动重绑 `l0/intent-drift.yaml` 与 `l0/scope-check.yaml` 两处；槽位由本地主干上在位的 `n39-1821-harness-gates-20261209` 换成 `absorb-l066-20261229`，范围六项、验收五项。登记命令用的是临时检出自己构建的工具，主检出的两处绑定没有被改动（核对过）。
- 待推送内容相对 `origin/main`（`39eaa8b542`）：在先一笔本地提交（`efc0164b70` 上一批发版批的任务卡归还）、特性分支两笔（`6be4a6fd52` 主改动、`9df990df5d` 回归读数）、合并提交 `d4df99fd3f` 与本借卡提交；共 15 个文件，卡范围对实际清单的差集为空，不含 `vendor/`。
- 待推送树上的检查（推送前手工预跑，树里含本借卡的未提交改动）：门禁 L0 六道（约定对齐、验收覆盖、意图漂移、登记表、需求追溯、变更范围）逐门 PASS；`node scripts/merge-invariants.mjs --check` 三项通过（收据 1027 行；门禁健康 ok 5、degraded 0、stale 0、fail 0）；`npm run -s docs:check` 通过。推送前钩子在推送时对同一棵树再跑这六道门、合不变量与回归矩阵的推送前档，推送与归还的读数记在本规格的后续提交。

## 设计文档影响

DESIGN_SYNC: none — 纯治理提交：只登记与归还任务卡、同步两处哈希绑定、写本规格并重渲设计文档索引，不改任何产品行为、契约或数字口径，设计正本无需修订。
