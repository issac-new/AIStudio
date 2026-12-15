# 2026-12-15 推送卡归还：v1.0.32-overlay 发版批完成后按字节复位 n39-1821-harness-gates-20261209（仓规第 14 条）

## 变更

发版批推送卡 `ledger-refresh-v0844-v104-20261214`（登记提交 `5800623b4c`，scope 修订提交 `97f87d3130`，卡哈希 `caa25695…`）完成使命：台账全量刷新批（studio v0.8.41→v0.8.44＋agent v1.0.2→v1.0.4 双换血＋fix-api-surface 并入＋1.0.32-overlay 发版）已合入主干并推送（远端主干差 0，2026-12-15；标签 `v1.0.32-overlay` 指向打包提交 `8aeb9134b`，gh release 三资产在位，ModelScope 三件换血随批）。本规格随批把单槽位任务卡按字节复位为借出之前的卡 `n39-1821-harness-gates-20261209`。源是 `6314b32b3e`（上一轮归还提交）里的 `.qgate/registers/task-intent.json`；两道门 pin 现值已是 `279d8a41…`（＝n39 卡内容哈希，本批借出期间模板门 pin 未被动过，四轮推送的 scope-check 均按「pin 不匹配＝未登记降级走围栏」通过——该缝隙随本归还闭合，登记批补绑 pin 的纪律在交付说明挂账）。

验收：归还提交推送成功后，远端主干上的任务卡是 `n39-1821-harness-gates-20261209`，register 文件与 `6314b32b3e` 里的版本逐字节相同，两门 pin 以 `279d8a41` 开头。

## 决策记录

| # | 决策 | 依据 | 代价与备选 |
|---|---|---|---|
| D1 | 按字节 checkout，不经 CLI 重登记 | 仓规第 14 条「按字节归还」；CLI 重登记生成新哈希与修订史 | 无 |
| D2 | 归还另立规格，不在 2026-12-12 归还规格上追加 | 那份规格已带内容收据，改写须 SPEC_REBIND 显式重绑 | 索引多一份规格 |
| D3 | 归还提交不另跑合并档回归 | 变更集只有 register、本规格与重生成索引，不含源码；推送前门集与推送前回归档由推送钩子照常执行 | 若裁定归还批也要合并档回归，按裁定补跑 |
| D4 | 归还推送被 scope-check 拦后根治 `custom/qgate/dist` 跨树符号链接而非改 pin | 实录定谳：dist 是 2026-12-11 迁盘批留下的指回外置盘旧检出（`/Volumes/nvme2230/home-lab/AIStudio`）的符号链接；Node 对 ESM 模块默认 realpath，`builtinPacksRoot()` 因此穿境——本批 `qgate intent` 的 pin 重绑（caa25695）实际写进了外置盘旧树的 yaml（git 不可见），归还后 register（279d8a41）对旧树 pin 恒 FAIL 且本检出 grep 零命中。处置：摘链接、本地重建 dist（gitignore 内零提交），并补守门测试 `qgate-builtin-root-local.test.ts`（①dist 非符号链接 ②builtinPacksRoot 在仓库根下） | 备选「把旧树 pin 改成 279d8a41」只治症状，穿境隐患常在；守门测试防复发 |
| D5 | 归还推送前丢弃两枚运行时脏文件（release-gate.json 收据、audit-samples.jsonl）回 HEAD | 意图收窄生效后 n39 卡范围不含 `.qgate/release-gate.json`；收据是运行态数据，上轮归还批同口径不入归还提交 | 收据当日运行留痕存 runs/evidence |

## 验证

- register 已与 `6314b32b3e` 版本逐字节比对（sha256 相同）；读卡 `taskId=n39-1821-harness-gates-20261209`。
- 两门 pin 校验：`279d8a41…` ＝ n39 卡内容 sha256 前缀，绑定一致。
- 穿境根治后复跑：`builtinPacksRoot()` 返回本检出路径，pin 读数 `279d8a41`；`qgate run L0.scope-check --fresh` PASS（拦截点从 sha drift 前进到意图收窄正判）。
- 守门测试 `custom/qgate/__tests__/qgate-builtin-root-local.test.ts` 三断言全绿。
- 设计文档索引由 `node scripts/maintenance/gen-doc-indexes.mjs --write` 重生成。
- 推送结果以推送钩子回执为准，不写进本规格。

## 设计文档影响

DESIGN_SYNC: none

理由：纯治理归还，没有能力面变更；本规格只记录任务卡复位的复位与 pin 缝隙的闭合。
