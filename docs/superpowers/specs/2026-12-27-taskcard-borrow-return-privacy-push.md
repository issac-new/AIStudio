# 隐私面清偿批推送的任务卡借还（2026-12-27）

> 吸收总账：不适用（纯治理提交，没有外来材料）

日期：2026-12-27。写给谁看：核对推送前门 `L0.scope-check` 与 `L0.intent-drift` 绑定的人。

## 变更

| # | 文件 | 改什么 |
|---|---|---|
| 1 | `.qgate/registers/task-intent.json` | 槽位登记本批卡 `privacy-surface-closeout-20261227`（范围＝主干相对 origin/main 的实际变更集：上一批推送后的归还提交与本批合并），借出前在位的是 2026-12-09 的 `n39-1821-harness-gates-20261209` |
| 2 | `custom/qgate/gate-packs/l0/gates/scope-check.yaml` 与 `intent-drift.yaml` | `acknowledgedSha256` 同步为 intent 命令打印的值（命令自动重绑） |
| 3 | 本规格；`docs/manuals/aistudio-design-document-index.md` | 治理借卡与还卡两笔提交；索引重渲 |

## 决策记录

| # | 决策 | 依据 | 代价与备选 |
|---|---|---|---|
| D1 | 沿仓规第 14 条与规格 `2026-11-27-task-card-single-slot-return` 的做法：推送前登记本批卡，推送成功后把登记文件与两处绑定按字节归还到在先状态 | 槽位只有一个，在位的卡属于别的会话在途任务，不改写它 | 归还提交照旧压在本地主干，随下一次推送上去：单推归还提交会被在位卡的范围判成范围外。不用 `qgate waive`，不用 `--no-verify` |

## 验证

读数采自 2026-12-27，主检出 `main`。

- 登记：`node custom/qgate/dist/cli.js intent` 打印 `sha256: 38b837d51bb04295821a0986ac372554d87fccce42232274f16fb52d3906e826`，并自动重绑 `l0/intent-drift.yaml` 与 `l0/scope-check.yaml` 两处。
- 推送（2026-12-27 00:30 至 00:34）：`6fb632d3cd..bca16196f3  main -> main`，推送前门禁 L0 六门 PASS（含范围检查与任务卡漂移检查），治理 lint 0 问题，回归矩阵推送前档 5 面 5 通过（并发额度 1、缓存关闭：门禁框架自测、治理 lint 与机制预算、推演门禁、Python 运行时扩展测试、团队资产契约测试）。推送后取回核对：远端主干 `bca16196f3` 与本地主干相同。
- 归还（00:35）：登记文件与两处绑定按字节恢复到借出前的在位状态，三件逐一与 `71dbba0558` 的同名文件 `cmp` 一致；在位卡回到 `n39-1821-harness-gates-20261209`，两处绑定值回到 `279d8a41…`。归还提交压在本地主干，随下一次推送上去。

## 设计文档影响

DESIGN_SYNC: none——纯治理提交，不改设计正本与数字总账。

## 任务卡

### 完成条件

借出：卡登记与两处哈希绑定一致且随借出提交入库；推送过门。归还：三件按字节等于在先状态，归还读数补进本规格。

### 输入与来源

仓规第 14 条与规格 `2026-11-27-task-card-single-slot-return`；用户 2026-12-26 令「按建议完成」，其中一项是本地压着的归还提交随推送带上去。

### 工作流边界

主检出 `main`。只动上表三件；本批其余改动由规格 `2026-12-26-main-privacy-surface-closeout.md` 治理。

### 工具与副作用

任务卡命令行登记；设计文档索引用 `node scripts/maintenance/gen-doc-indexes.mjs --write` 重跑；推送经 `git push origin main`，推送前钩子跑门禁 L0 与回归矩阵推送前档。对外副作用是这一次推送本身。

### 结果与证据

借出哈希 `38b837d51bb04295821a0986ac372554d87fccce42232274f16fb52d3906e826`；推送与归还读数见「验证」节。

### 异常与恢复

推送被范围检查拦下时，按差集补齐卡范围后 `intent --revise` 并重绑，不改门、不绕门。回退＝归还三件并删本规格。

### 验收反例

- 用 `qgate waive` 或 `git commit --no-verify` 代替登记 → 红例。
- 推送后不归还，或归还时改写了在位卡的任何字节 → 红例。
