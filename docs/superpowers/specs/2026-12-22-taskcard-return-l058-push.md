# 任务卡归还：L058 团队上下文吸收批推送完成（2026-12-22）

## 变更

L058 吸收批（OpenViking 团队上下文吸收）已推送到 `origin/main`，借用的推送任务卡按仓规第 14 条按字节归还 `n39-1821-harness-gates-20261209`：`.qgate/registers/task-intent.json` 与 `custom/qgate/gate-packs/l0/gates/` 下 `scope-check.yaml`、`intent-drift.yaml` 共三件，从借卡父提交 `e1dc037e28` 的树对象逐字节取回，未做任何内容修订；同批新增本归还记录规格并重渲设计文档索引（验收口径：三件字节哈希与借卡前完全一致）。

本次借卡 `l058-openviking-team-context-20261222`（借卡提交 `3ffb5054fa`）；推送面全程未使用 `QGATE_PREPUSH_SKIP` 或 `QGATE_PREPUSH_ENFORCE=0` 逃生开关。归还后 `When` 任意后续推送检查任务卡，`Then` 命中的槽位卡均为原卡 `n39-1821-harness-gates-20261209` 且三处 sha256 哈希绑定一致。

## 决策记录

| # | 决策 | 依据 | 代价与备选 |
|---|---|---|---|
| D1 | 归还即复位到借卡父提交 `e1dc037e28` 的三件字节态，不代写新卡 | 本批推送已完成，原槽位卡属 `n39-1821` 基线登记，下批推送各自新借 | 无；备选「保留借卡」会让后续其他任务推送被判范围外，故不取 |

## 验证

- 字节一致性：归还后执行 `git diff e1dc037e28 -- .qgate/registers/task-intent.json custom/qgate/gate-packs/l0/gates/scope-check.yaml custom/qgate/gate-packs/l0/gates/intent-drift.yaml`，输出为空。
- 三件 sha256 实测值与借卡前备份 `/tmp/l058-card-backup/` 的 `shasum -a 256` 输出逐字相等（卡文件哈希以 `279d8a41` 开头，两处 `acknowledgedSha256` 均指回该哈希）。
- 守门实测：`custom/__tests__/absorption-ledger.test.ts` 17 passed；`custom/__tests__/docs-ssot-guard.test.ts` 7 passed；`node scripts/governance-lint.mjs --budget` 与 `gen-doc-indexes.mjs --check`、`node scripts/merge-invariants.mjs --check` 均退出码 0。

## 设计文档影响

DESIGN_SYNC: none——纯任务卡槽位治理复位与归还记录，不改变产品设计、契约、阈值或运行时行为，无对账点。

## 任务卡七项

### 业务完成条件

三件绑定文件与卡文件全部恢复借卡前字节态；远端 `origin/main` 包含归还提交；后续推送默认绑定回 `n39-1821` 原卡。

### 输入与来源

借卡前主检出工作区三件文件的字节级备份（`/tmp/l058-card-backup/`）与借卡父提交 `e1dc037e28` 的 git 树对象；本批规格 `2026-12-22-openviking-team-context-absorption.md`。

### 工作流边界

只在主检出 `/Users/cuishi/lab/AIStudio` 的 `main` 分支上做归还提交与推送；不改产品源码、不改 `vendor/` 基线、不动宿主安装树、不动其他会话文件。

### 工具与副作用

使用 `git checkout <commit> -- <paths>`、`shasum -a 256`、`gen-doc-indexes.mjs --write`、`vitest`（单文件直跑）、`merge-invariants.mjs --check` 与官方 `git push`（完整 pre-push 门集）。运行时副作用仅为本批一次归还提交与一次推送提交及其钩子证据缓存。

### 结果与证据

三件 sha256 与备份逐一相等；`git diff e1dc037e28 -- <三件>` 为空；L2 四段、七项与保真度三项函数输出均为空；总账守门与文档索引守门通过。

### 异常与恢复

若归还后任一文件 sha256 与备份不符，立即从借卡父提交树对象重新取回三件并重新提交，不推送哈希不一致的状态；若推送前钩子报红，读报错真实归因并在分支侧合规处理后重推，不使用跳过或降级开关。

### 验收反例

归还后卡 `taskId` 仍等于借卡 ID、卡 sha256 与任一 `acknowledgedSha256` 不一致、或 `git diff e1dc037e28 -- <三件>` 非空 → 判定失败，不得宣告归还完成。
