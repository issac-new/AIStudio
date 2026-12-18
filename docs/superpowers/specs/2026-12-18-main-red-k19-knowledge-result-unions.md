# 2026-12-18 主干红清偿：架构棘轮 K19 对知识事实层两个纯函数模块归位计数口径

> 写给谁看：维护 `custom/__tests__/architecture-ratchet.test.ts` 的人、L053 知识事实层批的所有者，以及核对主干回归读数的人。
> 吸收总账：无（主干红清偿，不是吸收轮；由 L052 收口批的合并档回归发现）。

## 变更

1. **守门测试的计数口径**（`custom/__tests__/architecture-ratchet.test.ts`）：`grepCount` 的排除名单加入 `custom/server/knowledge/code-facts.ts` 与 `custom/server/knowledge/knowledge-tree.ts`；`ok: false` 上限保持 1093，不抬。补一段 L053 归因注释。

不改 L053 的两个源文件，不改其余任何守门。

## 决策记录

| 编号 | 决定 | 未选做法 | 理由 |
|---|---|---|---|
| D1 | 把两个文件列进排除名单（计数口径归位） | 上限 1093 抬到 1113 | 新增的 20 处全部是纯函数 Result 联合（`normalizeScope` 4 处、`validateKnowledgeSkeleton` 16 处），不是 HTTP 失败体；两文件 `ctx.body` 0 处，HTTP 出口在 `custom/server/harness/harness-controller.ts` 的 `/knowledge-facts` 与 `/knowledge-facts/expand` 走 `fail()`。同型先例是 `eval/golden-gate.ts`、`handoff/handoff-rules.ts`、`team-library/team-library.ts` 的排除（「计数口径归位不是放宽」） |
| D2 | 不改写 L053 两个源文件的返回形状 | 把 20 处改成不含 `ok` 字面量的形状 | 返回形状是 L053 的设计，改它等于替该批重做接口；本批只清偿守门读数 |
| D3 | 在 L052 收口分支 `fix/eval-arbiter-distinct` 上以独立提交落地，不另开工作树 | 另开 `fix/` 分支单独合并 | 该红挡住的是本分支的合并档回归，同一次回归可以同时覆盖；提交独立，可单独回退 |
| D4 | 根因只记录、不在本批修 | 让守门改搜未跟踪文件，或改回归入口强制提交后取读数 | 两种改法都动全局机制，要配机制预算与退役条件（仓规第 13 条），超出清偿范围；留给用户裁决 |

**红的来历（已核）**：按守门同一条 `git grep` 逐提交计数，`ef3513226c`（L053 合并前的主干）1093，`ba70c9bb5b`（L053 合并提交）1113；逐文件差异只有 `code-facts.ts` +4 与 `knowledge-tree.ts` +16。L053 规格记的合并档回归读数（日志 `/tmp/knowledge-facts-walk/regress-merge-2.log`，20:05 落盘）里本用例是通过的，而它的功能提交 `c7eb61958f` 在 20:26 才落：回归跑的时候两个新文件尚未纳入 git 跟踪，`git grep` 不搜未跟踪文件（2026-12-18 临时仓实测：一个已跟踪、一个未跟踪的同类文件，只计到 1），所以提交前取的读数对新增文件是假绿。

## 验证

- 逐提交计数：见「红的来历」。本分支相对 `ba70c9bb5b` 的计数不变（1113），即本分支不新增字面量。
- 目标测试：`npx vitest run custom/__tests__/architecture-ratchet.test.ts`，读数见下方回填。
- 变异探针：临时去掉一处新加的排除，K19 `ok: false` 用例必须转红（证明排除名单仍在生效、不是把守门改空）。读数见下方回填。
- 合并档回归：读数见下方回填。

### 读数回填

- 目标测试（2026-12-18 23:42，`npx vitest run custom/__tests__/architecture-ratchet.test.ts`）：7 例全过，570 毫秒。
- 变异探针（同日）：临时去掉 `knowledge-tree.ts` 一处排除后复跑，K19 `ok: false` 用例转红，报「expected 1109 to be less than or equal to 1093」（1113 减去仍被排除的 `code-facts.ts` 4 处）；恢复排除后复跑 7 例全过。
- 合并档回归（`npm run regress -- --scope merge`，2026-12-18 23:43 起等负载闸约 9 分钟、23:58 结束；日志 `/Volumes/nvme2230/home-lab/walk-20261218-eval-stab/regress-merge-8.log`；树 `374db9e3b2`，读数取在提交之后）：16 面 16 通过、0 失败、0 未执行；`vitest` 面 1388 文件通过、6 文件跳过，12219 用例通过、15 跳过、0 失败。对照：清偿前的第 7 轮（`regress-merge-7.log`，树 `4836928a57`）15/16，`vitest` 面 2 例失败——本用例（实测 1113）与 `kanban-title-edit.regression-1.test.ts`（宿主命令行「更新后未重启网关」的瞬时环境失败，单独复跑 2 例全过）。

## 任务卡七项

### 业务完成条件

- 主干与本分支上 `architecture-ratchet.test.ts` 7 例全过；`ok: false` 上限仍是 1093。

### 输入与来源

- 逐提交 `git grep` 计数（`ef3513226c` 1093、`ba70c9bb5b` 1113）与逐文件差异；L053 回归日志落盘时间 20:05 对功能提交时间 20:26。

### 工作流边界

- 只改一个测试文件的排除名单与注释；不碰 `custom/server/knowledge/*`，不碰回归入口。

### 工具与副作用

- git worktree、vitest（单文件）、`npm run regress -- --scope merge`。无运行时副作用。

### 结果与证据

- 本规格「验证」段的读数；回归日志在仓外 `/Volumes/nvme2230/home-lab/walk-20261218-eval-stab/`。

### 异常与恢复

- 改后用例仍红：说明还有别处新增字面量，按测试输出的实测数继续逐文件归因，不抬上限。
- 回退：单独回退本提交即可，不牵连 L052 的改动。

### 验收反例

- 为了转绿把上限从 1093 改成 1113——不通过（那是放宽，不是归位）。
- 两个文件里有手写 HTTP 失败体却进了排除名单——不通过（实测 `ctx.body` 0 处）。

## 设计文档影响

DESIGN_SYNC: none — 只动守门测试的计数口径与注释，不改整合正本，不改任何数字总账。
