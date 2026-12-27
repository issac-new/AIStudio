# 吸收轮 L063 推送的任务卡借还（2026-12-27）

> 吸收总账：不适用（纯治理提交，没有外来材料；被推送的批次本身是吸收轮 L063，规格 `2026-12-27-agent-workbenches-metr-msft-absorption.md`）

日期：2026-12-27。写给谁看：核对推送前门 `L0.scope-check` 与 `L0.intent-drift` 绑定的人。

## 变更

| # | 文件 | 改什么 |
|---|---|---|
| 1 | `.qgate/registers/task-intent.json` | 槽位登记本批卡 `absorb-l063-20261227`（范围＝主干相对 origin/main 的实际变更集：上一批推送后的归还提交与本批合并），借出前在位的是 2026-12-09 的 `n39-1821-harness-gates-20261209` |
| 2 | `custom/qgate/gate-packs/l0/gates/scope-check.yaml` 与 `intent-drift.yaml` | `acknowledgedSha256` 同步为 intent 命令打印的值（命令自动重绑） |
| 3 | 本规格；`docs/manuals/aistudio-design-document-index.md` | 治理借卡与还卡两笔提交；索引重渲 |

## 决策记录

| # | 决策 | 依据 | 代价与备选 |
|---|---|---|---|
| D1 | 沿仓规第 14 条与规格 `2026-11-27-task-card-single-slot-return` 的做法：推送前登记本批卡，推送成功后把登记文件与两处绑定按字节归还到在先状态 | 槽位只有一个，在位的卡属于别的会话在途任务，不改写它 | 归还提交照旧压在本地主干，随下一次推送上去：单推归还提交会被在位卡的范围判成范围外。不用 `qgate waive`，不用 `--no-verify` |
| D2 | 本次推送前主检出先按补丁序列全量重放（`npm run clean` 加 `npm run inject`），不带着旧的注入态推送 | 本批新增补丁 839 并改了补丁序列的注释块；主检出现在的注入态是按 516 枚的旧序列打上去的 | 多一次全量重放的时间 |
| D3 | 卡范围写成八个路径族（`.qgate`、`.swarm-yuan`、`config`、`custom`、`docs`、`patches`、`team` 与 `vendor/VENDOR.md`），不写 `vendor/**` | 本批在上游目录下只改台账 `vendor/VENDOR.md` 一件；范围写到整棵上游树会让基线替换这类变更不经任务卡就能过 | 范围比实际变更集略宽，以推送前门的逐文件比对为准 |
| D4 | 推送改从一个停在 `9d1b3d6cd9` 的干净临时检出 `push-absorb-l063` 发起，不从主检出推 | 主检出里有别的会话未提交的 `team/` 改动，推送前档的 `py-team` 面读工作树，被这些文件里的内部标识判红；同一串提交在干净检出上 6 面 6 通过。他人在途改动不触碰、不暂存、不代改 | 多一次临时检出的注入、依赖建链与门禁构建件构建（约 3 分钟），推完即经 git 通道移除 |

## 验证

读数采自 2026-12-27，主检出 `main`。

- 登记：`node custom/qgate/dist/cli.js intent` 打印 `sha256: 4313cd9c57e902feeb77ef53600a420ddbfbc9c117fb37f5c8a31ba0e32906b5`，并自动重绑 `l0/intent-drift.yaml` 与 `l0/scope-check.yaml` 两处。
- 被推送的批次在分支尖经回归入口跑合并档回归：第二轮 16 面 16 通过（第一轮三面转红已修，见被推送规格的验证段）。
- 主检出重放：`npm run clean` 后 `npm run inject`，结果 `status=complete`；注入清单 538 枚，含补丁 839；清洗后上游目录改动 0 个。主检出里别的会话未提交的 `team/` 改动原样未动。
- 推送：第一次因 github.com 443 端口连接超时未成（75 秒，推送前钩子没有运行）；第二次连上后被推送前档拦下——6 面里 `py-team` 转红，报的是主检出里别的会话未提交的 `team/` 改动（十来个技能文件含「card」内部标识），与本批提交无关。按决策 D4 另建干净临时检出 `push-absorb-l063`（停在 `9d1b3d6cd9`，注入、依赖建链、门禁构建件齐备，任务卡与两处绑定在位），从那里 `git push origin HEAD:main`：推送前档 6 面 6 通过，`f81bb4b279..9d1b3d6cd9`；远端主干与本地主干同为 `9d1b3d6cd9`。
- 归还：`git checkout 71dbba0558` 取回三件，与 `71dbba0558` 逐一 `cmp` 一致（`n39-1821` 卡、`279d8a41` 绑定）。归还提交留在本地主干，随下一次推送上去。

## 设计文档影响

DESIGN_SYNC: none——纯治理提交，不改设计正本与数字总账；被推送批次对设计正本的修订由规格 `2026-12-27-agent-workbenches-metr-msft-absorption.md` 声明并随合并进位。

## 任务卡

### 完成条件

借出：卡登记与两处哈希绑定一致且随借出提交入库；推送过门。归还：三件按字节等于在先状态，归还读数补进本规格。

### 输入与来源

仓规第 14 条与规格 `2026-11-27-task-card-single-slot-return`；用户 2026-12-27 令「社暖调研……完善AIStudio」与补充调研令，代码侧改动由规格 `2026-12-27-agent-workbenches-metr-msft-absorption.md` 治理。

### 工作流边界

主检出 `main`。只动上表三件；本批其余改动由规格 `2026-12-27-agent-workbenches-metr-msft-absorption.md` 治理。主检出里别的会话未提交的 `team/` 改动不触碰、不带入任何提交。

### 工具与副作用

任务卡命令行登记；设计文档索引用 `node scripts/maintenance/gen-doc-indexes.mjs --write` 重跑；推送经 `git push origin main`，推送前钩子跑门禁 L0 与回归矩阵推送前档。对外副作用是这一次推送本身。

### 结果与证据

借出哈希 `4313cd9c57e902feeb77ef53600a420ddbfbc9c117fb37f5c8a31ba0e32906b5`；推送提交 `9d1b3d6cd9`（合并提交 `2afd7e36b3`）；推送与归还读数见「验证」节。

### 异常与恢复

推送被范围检查拦下时，按差集补齐卡范围后 `intent --revise` 并重绑，不改门、不绕门。回退＝归还三件并删本规格。

### 验收反例

- 用 `qgate waive` 或 `git commit --no-verify` 代替登记 → 红例。
- 推送后不归还，或归还时改写了在位卡的任何字节 → 红例。
