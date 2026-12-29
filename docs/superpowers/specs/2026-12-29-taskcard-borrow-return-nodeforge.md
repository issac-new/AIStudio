# node-forge 依赖修复批的任务卡借还（2026-12-29）

> 吸收总账：不适用（纯治理提交；被推送的批次本身是规格 `2026-12-29-zcode-nodeforge-override.md`）

日期：2026-12-29。写给谁看：核对推送前门 `L0.scope-check` 与 `L0.intent-drift` 绑定的人。

这份规格回答一个问题：node-forge 依赖修复批推送前怎么借任务卡、合入主干后怎么还。

## 变更

| # | 文件 | 改什么 |
|---|---|---|
| 1 | `.qgate/registers/task-intent.json` | 槽位登记本批卡 `zcode-nodeforge-20261229`（范围六族，两次修订后含 docs/** 与 RELEASE-MANIFEST.json）；借出前远端主干在位的是持续集成修复批会话的 `sy-ci-red-sweep-windows-20261229`（该批尚未推送，本地主干尚未到它的归还） |
| 2 | `custom/qgate/gate-packs/l0/gates/scope-check.yaml` 与 `intent-drift.yaml` | `acknowledgedSha256` 同步为 intent 命令打印的值 `05446b5e…`（范围三次修订后：docs/**、RELEASE-MANIFEST.json、config/mechanism-budget.json 都入族）（命令自动重绑） |
| 3 | 本规格；`docs/manuals/aistudio-design-document-index.md` | 借卡提交与索引重渲 |

## 决策记录

| # | 决策 | 依据 | 代价与备选 |
|---|---|---|---|
| D1 | 本批合并排在持续集成修复批（`fix/sy-ci-sweep-windows`）与团队包刷新批（`chore/team-refresh-team3`）之后，合并时若槽位在位卡与本批卡冲突，按仓规第 14 条以本批卡登记、推送后按字节归还 | 槽位只有一个；本批与那两批改动面不相交（zcode-patches 对 skills/swarm-yuan、team/） | 两次登记与归还的往返；不用豁免命令或免验证提交 |
| D2 | 归还目标＝本批借卡提交的前一状态（在先登记），推送成功后逐字节比对三件 | 仓规第 14 条与 `2026-11-27-task-card-single-slot-return` 的既有做法 | 归还提交压在本地主干随下一次推送上去 |

## 验证

- 登记：intent 命令打印 `sha256: de448142fb05db4713b915ab43ccc9e97f7bd8862c5d56abc5553275c55bb4b6`，自动重绑两处；`L0.scope-check` 与 `L0.intent-drift` 单跑逐门 PASS（来源核验）。
- 【待补：分支推送读数、合并提交、合并档回归读数、主干推送读数、归还比对】

## 任务卡

### 完成条件

本批推送带着覆盖实际变更集的卡并通过两道门；推送成功后三件按字节归还；读数写全。

### 输入与来源

仓规第 14 条；规格 `2026-11-27-task-card-single-slot-return` 与 `2026-12-29-taskcard-borrow-return-sy-ci-fix.md` 的做法。

### 工作流边界

只动登记文件、两处绑定、本规格、设计文档索引与规格收据账本；不动产品代码。

### 工具与副作用

本批工作树自己构建的门禁工具、推送前钩子。对外副作用只有推送本身。

### 结果与证据

见「验证」节。

### 异常与恢复

推送被范围判定拦下：核对差集后补登记；归还后逐字节比对，不一致按在先提交重检出三件再提交。

### 验收反例

卡范围漏路径族时 scope-check 必须不通过；绑定与登记不一致时 intent-drift 必须不通过；归还后三件有任一字节差异时比对必须报出。

## 设计文档影响

DESIGN_SYNC: none — 纯治理提交：只登记与归还任务卡、同步两处哈希绑定、写本规格并重渲设计文档索引，不改任何产品行为、契约或数字口径。
