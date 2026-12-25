# 任务卡归还：v1.0.37-overlay 发版批推送完成（2026-12-25）

> 吸收总账：不适用（治理记录面）

日期：2026-12-25。写给谁看：维护推送前门与任务卡的人——本批怎么借、怎么还。

## 变更

v1.0.37-overlay 发版批（规格 `2026-12-25-release-v1.0.37-overlay`）推送完成：`origin/main` 由 `4dc2bdf0fb` 推进到 `f8251a34e3`（分支 `chore/release-v1037-overlay` 的合并提交；推送前回归矩阵 6 面 6 通过（qgate、governance-budget、sim-gates、py-runtime、py-team、yuan-registry）），注解标签 `v1.0.37-overlay` 钉打包提交 `490a3d5146`（树 `542011c5d7`），与主干同一次推送。

推送卡按仓规第 14 条按字节归还 `n39-1821-harness-gates-20261209`：`.qgate/registers/task-intent.json`、`custom/qgate/gate-packs/l0/gates/{scope-check,intent-drift}.yaml` 三份从推送前的远端主干 `4dc2bdf0fb` 的树逐字节取回，未做任何修订。

本批借卡 `release-v1037-overlay-20261225`（登记在 `b05029a62f`，卡文件哈希 `aad21c9a…`；登记命令直接重绑了两道门的确认哈希）。

双通道读数：GitHub Release `v1.0.37-overlay` 三资产 整体源码包 381,910,442B、everything 离线档 89,818,001B、两行校验件，下载回读 sha256 逐件相等（f6256ced… 与 09cbf2ba…）；ModelScope `master` 由 `4a38536` 推进到 `c3da2ed`，三件经公网地址下载复算一致（2026-12-25 17:51，公网地址跟随 LFS 跳转下载复算）。持续集成读数：product-tests 在合并提交 f8251a34e3 上 success（12-24 起三连红后的首次全绿，沙箱三连红的修复生效）；governance、qgate、regression-axes 同提交 success，swarm-yuan 工作流当时仍在跑。

## 决策记录

| # | 决策 | 依据 | 代价与备选 |
|---|---|---|---|
| D1 | 归还即复位到推送前远端主干的三份字节态，不代写新卡 | 每批推送一张卡，本批推送已完成 | 无 |
| D2 | 归还提交在借卡仍在位时推送 | 归还提交改到 `custom/qgate/**` 与 `.qgate/**`，这两处只在借卡 `release-v1037-overlay-20261225` 的范围内；推完后槽位才回到 `n39-1821` | 无 |
| D3 | 双通道与持续集成读数记在本规格与发布说明，不再补进发版规格 | 发版规格声明触及数字总账，合入主干后提交钩子不允许只改规格（变更集里没有数字总账） | 发版规格验证段的双通道读数是一句指向 |

决策只记在本节。

## 验证

- 归还后逐字节比对：`git diff 4dc2bdf0fb -- .qgate/registers/task-intent.json custom/qgate/gate-packs/l0/gates/scope-check.yaml custom/qgate/gate-packs/l0/gates/intent-drift.yaml` 为空。
- 复位后卡 `taskId` 为 `n39-1821-harness-gates-20261209`，两道门的确认哈希同为 `d8798926b43f2041（scope-check）／c0a72a444f6f0f0d（intent-drift）`。
- 设计文档索引重渲后条目数等于规格数（本规格补登）。
- 本归还提交的推送前门按借卡 `release-v1037-overlay-20261225` 的范围核对（归还态三份都在其范围内）；推送读数见提交之后的推送输出。

## 设计文档影响

DESIGN_SYNC: none——治理记录面，无对账点。

## 任务卡

### 完成条件

三份按字节复位且推送前门通过；本批推送已完成（本规格随归还提交推送）。

### 输入与来源

仓规第 14 条；借卡提交 `b05029a62f`；推送前的远端主干 `4dc2bdf0fb`；推送输出（仓外 `/Volumes/nvme2230/home-lab/release-v1037/`）。

### 工作流边界

归还提交直接落在本地主干后推送，与此前各轮归还的做法一致；不改产品代码，不动宿主安装树与网关。

### 工具与副作用

`git checkout 4dc2bdf0fb -- <三份卡文件>`；设计文档索引生成器；`git push origin main`。副作用：任务卡槽位回到归还态。

### 结果与证据

本规格「验证」节的读数。

### 异常与恢复

推送前门拦下：按输出定位，不在主干上绕门；需要再推内容时重新借卡。回退：归还提交整体回退即回到借卡态。

### 验收反例

复位后卡 `taskId` 不是 `n39-1821-harness-gates-20261209` → 红例。三份卡文件与 `4dc2bdf0fb` 的树有任何字节差异 → 红例。
