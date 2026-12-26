# 接管批推送的任务卡借还（2026-12-26）

日期：2026-12-26。写给谁看：核对推送前门 `L0.scope-check` 与 `L0.intent-drift` 绑定的人。

## 变更

| # | 文件 | 改什么 |
|---|---|---|
| 1 | `.qgate/registers/task-intent.json` | 槽位登记本批卡 `manuals-sync-whitepaper-anchors-20261226`（范围＝主干相对 origin/main 的实际变更集，含另一会话三批已合入未推送提交），借出前在位的是 2026-12-09 的 `n39-1821-harness-gates-20261209` |
| 2 | `custom/qgate/gate-packs/l0/gates/scope-check.yaml` 与 `intent-drift.yaml` | `acknowledgedSha256` 同步为 intent 命令打印的 `e49cf8fa…`（命令自动重绑） |
| 3 | 本规格 | 治理借卡与还卡两笔提交 |

首推与二推各被 `L0.scope-check` 拦一次：卡范围先后漏了 `.archived-patches/` 与根目录件（AGENTS.md、README.md、RELEASE-MANIFEST.json、RELEASE-NOTES.md、runtime-manifest.json），各按 `intent --revise` 补齐后重绑。推送成功后归还：登记文件与两处绑定按字节恢复到 origin/main（`664310eb79`）的在先状态，本规格补记归还读数后随归还提交入库。

## 设计文档影响

DESIGN_SYNC: none——纯治理提交，不改设计正本与数字总账。

## 任务卡

### 完成条件

借出：卡登记与两处哈希绑定一致且随借出提交入库；推送过门。归还：三件按字节等于 origin/main 在先状态，归还读数补进本规格。

### 输入与来源

仓规第 14 条与规格 `2026-11-27-task-card-single-slot-return`；用户 2026-12-26 令接管并收尾后推送。

### 工作流边界

主检出 main。只动上表三件；推送由本批其余规格治理。

### 结果与证据

借出哈希（修订后，最终绑定值）`70424e8a9716e48a12a2235359af348c018af84b3c1d246dfa38c2271625d326`。

## 归还读数（2026-12-26 22:31）

推送成功（`664310eb79..6fb632d3cd`，推送前门禁 QGATE L0 各门 PASS、矩阵推送前档 5 面 5 通过）后归还：登记文件与两处绑定按字节恢复到 origin/main 在先状态（三件逐一 `cmp` 一致，在位卡回到 `n39-1821-harness-gates-20261209`、绑定值回到 `279d8a41…`）；归还提交即本笔。

### 验收反例

- 用 `qgate waive` 或 `git commit --no-verify` 代替借还 → 红例。
- 归还时登记文件不是按字节恢复 → 红例。
