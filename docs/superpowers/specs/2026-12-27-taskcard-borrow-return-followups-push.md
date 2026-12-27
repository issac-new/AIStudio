# 发版后跟进批推送的任务卡借还（2026-12-27）

> 吸收总账：不适用（纯治理提交，没有外来材料）

日期：2026-12-27。写给谁看：核对推送前门 `L0.scope-check` 与 `L0.intent-drift` 绑定的人。

## 变更

| # | 文件 | 改什么 |
|---|---|---|
| 1 | `.qgate/registers/task-intent.json` | 槽位登记本批卡 `release-followups-20261227`（范围＝主干相对 origin/main 的实际变更集：上一批推送后的归还提交与本批合并），借出前在位的是 2026-12-09 的 `n39-1821-harness-gates-20261209` |
| 2 | `custom/qgate/gate-packs/l0/gates/scope-check.yaml` 与 `intent-drift.yaml` | `acknowledgedSha256` 同步为 intent 命令打印的值（命令自动重绑） |
| 3 | 本规格；`docs/manuals/aistudio-design-document-index.md` | 治理借卡与还卡两笔提交；索引重渲 |

## 决策记录

| # | 决策 | 依据 | 代价与备选 |
|---|---|---|---|
| D1 | 沿仓规第 14 条与规格 `2026-11-27-task-card-single-slot-return` 的做法：推送前登记本批卡，推送成功后把登记文件与两处绑定按字节归还到在先状态 | 槽位只有一个，在位的卡属于别的会话在途任务，不改写它 | 归还提交照旧压在本地主干，随下一次推送上去：单推归还提交会被在位卡的范围判成范围外。不用 `qgate waive`，不用 `--no-verify` |
| D2 | 本次推送前主检出先按补丁序列全量重放（`npm run clean` 加 `npm run inject`），不带着旧的注入态推送 | 本批改了补丁 828 的内容，增量注入会因摘要不符被拒；上一轮记过「改过补丁的批从主检出推送前主检出要先回到上游基线再重放」 | 多一次全量重放的时间 |

## 验证

读数采自 2026-12-27，主检出 `main`。

- 登记：`node custom/qgate/dist/cli.js intent` 打印 `sha256: 2cb090a341d10d1ec551e9dab78ce529878283259a54559cadc427bb82c6ba17`，并自动重绑 `l0/intent-drift.yaml` 与 `l0/scope-check.yaml` 两处。卡范围 9 条对变更集 23 个文件逐个比对，范围外 0 个。
- 主检出重放：`npm run clean` 后 `npm run inject`，结果 `status=complete`；重放后主检出非注入态改动 0 个。
- 推送与归还读数随轮补记。

## 设计文档影响

DESIGN_SYNC: none——纯治理提交，不改设计正本与数字总账。

## 任务卡

### 完成条件

借出：卡登记与两处哈希绑定一致且随借出提交入库；推送过门。归还：三件按字节等于在先状态，归还读数补进本规格。

### 输入与来源

仓规第 14 条与规格 `2026-11-27-task-card-single-slot-return`；用户 2026-12-27 令「按建议完成」第二段，代码侧改动由规格 `2026-12-27-post-release-followups.md` 治理。

### 工作流边界

主检出 `main`。只动上表三件；本批其余改动由规格 `2026-12-27-post-release-followups.md` 治理。

### 工具与副作用

任务卡命令行登记；设计文档索引用 `node scripts/maintenance/gen-doc-indexes.mjs --write` 重跑；推送经 `git push origin main`，推送前钩子跑门禁 L0 与回归矩阵推送前档。对外副作用是这一次推送本身。

### 结果与证据

借出哈希 `2cb090a341d10d1ec551e9dab78ce529878283259a54559cadc427bb82c6ba17`；推送与归还读数见「验证」节。

### 异常与恢复

推送被范围检查拦下时，按差集补齐卡范围后 `intent --revise` 并重绑，不改门、不绕门。回退＝归还三件并删本规格。

### 验收反例

- 用 `qgate waive` 或 `git commit --no-verify` 代替登记 → 红例。
- 推送后不归还，或归还时改写了在位卡的任何字节 → 红例。
