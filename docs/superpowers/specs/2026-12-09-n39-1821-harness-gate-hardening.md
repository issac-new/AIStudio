# 2026-12-09 N39-18/19/20/21 推演守门与推送留痕硬化批

> 授权时点：用户 2026-12-09 令「完成未做」（对全面复盘收尾汇报中列出的未做项）。
> 台账依据：`2026-12-08-systemic-retro-pending-batch.md` 的 N39-18、N39-19、N39-20、N39-21 四条，验收判据已在台账写明。
> 读者：本仓 AI 会话与接手者。

## 变更

1. **N39-18**：`simharness/tests/run-gates.sh` 的 vitest 输出捕获不再吞失败输出。第 41 行与重跑分支内的 `_vt_out="$(…)"` 后跟 `_vt_rc=$?` 的写法，在 `set -e` 下 vitest 返回非 0 时脚本当场退出、输出全被吞（2026-12-08 三次推送被拦后无法定位失败用例的直接原因）。改为 `_vt_rc=0; _vt_out="$(…)" || _vt_rc=$?`：失败码照拿，脚本继续走重跑判定与打印。守门：新增 `simharness/tests/run-gates-failure-output.test.ts`，在临时夹具里用返回非 0 的 vitest 桩跑 run-gates.sh 副本，断言桩输出完整到场且退出码非 0。
2. **N39-19**：`.swarm-yuan/hooks/pre-push` 回归矩阵段补逃生门留痕。回归矩阵返回非 0 且 `QGATE_PREPUSH_ENFORCE=0` 只告警的分支（原第 157 到 163 行）、以及「回归矩阵或执行器缺席且降级」的分支，补写 `prepush-bypass` 记录（与既有三处同格式，target 写明退出码）。缺席分支是同一缺陷的同型残留，按穷举原则一并补。守门：新增 `custom/__tests__/prepush-regress-bypass-audit.test.ts`，临时仓装真实钩子（回归矩阵与治理脚本用桩），`QGATE_PREPUSH_ENFORCE=0` 下真实 `git push` 到本地裸仓，断言 `gate-deny.jsonl` 新增 regression-matrix 记录；变异探针删掉留痕语句后用例变红。
3. **N39-20**：`run-gates.sh` 入口的 unset 清单补配置类环境变量：`GIT_CONFIG_PARAMETERS`、`GIT_CONFIG_COUNT`、`GIT_CONFIG_GLOBAL`、`GIT_CONFIG_SYSTEM`、`GIT_CONFIG_NOSYSTEM`，以及编号变量 `GIT_CONFIG_KEY_*`（用 env 扫描动态 unset，数量不定）。对照复现（2026-12-08 23:34）已证明 `GIT_CONFIG_PARAMETERS` 足以让钉锚夹具的本地路径远端被改写而失败。守门：结构断言并入 run-gates-failure-output 测试（unset 清单含全部五个具名变量与动态 KEY 扫描语句），变异探针删掉新增 unset 后用例变红。
4. **N39-21**：`simharness/tests/review-anchor-pin.test.ts` 夹具建仓显式指定分支（裸仓与种子仓各 `git init -b master`），消除对 git 默认分支的依赖。发火机制（2026-12-09 定谳）：推送用 `/usr/bin/git` 发起时钩子 PATH 前缀是苹果版 exec-path，其系统级配置 `init.defaultBranch=main` 使夹具种子仓落在 `main` 分支，写死的 `git push -q origin master` 以 `src refspec master does not match any` 秒拒。守门：结构断言两处 init 均带 `-b master`；行为探针以苹果版 git 的 PATH 前缀跑该测试文件，修复后 3 例通过、去掉 `-b` 后变红。
5. **N39 台账**：回填四条状态为已处理（收据=本规格）；新增 N39-22（主干直提交时 L2 钩子走宽口径、不给被改规格写收据）留待立项——机制行为变更须逐项方案，本轮只记账。
6. 新增测试面登记：`simharness/tests/run-gates-failure-output.test.ts` 与 `custom/__tests__/prepush-regress-bypass-audit.test.ts` 落在既有测试目录，按 `config/regression-matrix.json` 现行路径触发规则覆盖（sim-gates 面与根 vitest 面），不新增面。

## 决策记录

| # | 决策 | 理由 | 否决的备选 |
|---|---|---|---|
| D1 | 四条一批修，不逐条立项 | 四条是同一排查链上查明的一组缺陷（三条同在 run-gates.sh，一条在其守门的夹具），台账验收判据已写明，用户明示「完成未做」 | 逐条各立规格（否决：同文件同机制的修复拆批只增治理税） |
| D2 | N39-22 只记账不修 | 让主干直提交也写收据要改 `spec-first-pre-commit.sh` 的规格选择路径，是机制行为变更，须逐项方案与探针后再实施 | 在本轮顺手修（否决：验收判据未定，且该行为目前无害——收据默认 warn 档） |
| D3 | N39-21 用 `git init -b master` 显式定分支，不改推送 refspec | 建仓就定死分支，不依赖任何 git 的默认值与配置层级；refspec 改写（`HEAD:refs/heads/master`）仍依赖 HEAD 指向，遇 `-b main` 的默认仍会在后续 `rev-parse origin/master` 断 | 改推 `HEAD:refs/heads/master`（否决：治标）；跳过苹果 git 场景（否决：等于不修） |
| D4 | N39-20 的 `GIT_CONFIG_KEY_*` 用 env 扫描动态 unset，不枚举编号 | 编号数量不定（每个 `-c` 一条），枚举要么漏要么冗长；env 扫描一行覆盖全部 | `unset GIT_CONFIG_KEY_{0..20}` 花括号展开（否决：超 20 条配置即漏，且 bash 3.2 支持但语义依赖枚举上界） |
| D5 | N39-19 补缺席分支的留痕而不止于台账点名的降级分支 | 批一教训（N39-19 根因层）即「按每一处门没过却继续往下走的分支穷举」；缺席分支降级同样是「门没过却放行」 | 只补点名的 157-163 行（否决：同型残留原地过夜） |

## 验证

- [x] 语法门：`bash -n simharness/tests/run-gates.sh` 与 `sh -n .swarm-yuan/hooks/pre-push` 通过（变异探针期间复验过恢复后的文件）。
- [x] 守门 1（N39-18/N39-20）`simharness/tests/run-gates-failure-output.test.ts`：4 例通过（失败输出在场且退出码透传、全过退出码 0、unset 结构断言、`GIT_CONFIG_PARAMETERS` 行为级）。
- [x] 守门 2（N39-19）`custom/__tests__/prepush-regress-bypass-audit.test.ts`：2 例通过（降级放行且账本有 `regression-matrix rc=1` 记录、`ENFORCE=1` 仍拦截）。装真实钩子经真实 `git push` 触发，qgate/治理脚本全部用桩。夹具两处坑（忘加 remote、忘设 `core.hooksPath` 致钩子不触发）在首跑红中暴露并修正。
- [x] N39-21 正常环境：钉锚测试 3 例通过（Homebrew git）。
- [x] 行为探针 A（N39-21）：苹果版 git PATH 前缀（`/Library/Developer/CommandLineTools/usr/libexec/git-core`）下修复后 3 例通过（0.99 秒）。
- [x] 变异探针 B（N39-21）：去掉 `-b master` 后苹果 git 环境 3 例跳过、文件失败、退出码 1（与 2026-12-08 三次推送被拦的失败形态一致）——杀死。
- [x] 变异探针 C（N39-18）：删 `|| _vt_rc=$?` 恢复吞输出形态后，守门 1 失败输出用例红（`expected '' to contain 'FAIL'`）——杀死。
- [x] 变异探针 D（N39-20）：删 N39-20 清理块后，守门 1 结构断言与行为级用例双红——杀死。
- [x] 变异探针 E（N39-19）：删降级分支留痕块后，守门 2 留痕用例红（`ENFORCE=1` 用例不受影响照过）——杀死。
- [x] 台账机械核对：待办 22 条（N39-1 到 N39-22）每条四项齐全、编号连续（node 脚本核验）。
- [x] sim-gates 面与根 vitest 面全绿：合并档（主干 `108a4fba1`，09:38 到 09:43）16 面 14 通过；2 个失败面定谳为本批机械件遗漏与他会话残留——`merge-invariants` 与 vitest 面的 `docs-ssot-guard`、`interactive-training-manual` 同根因（新增规格未入机械索引，`gen-doc-indexes --write` 重生成 895 specs 后 7/7、51/51、不变量 pass，索引提交 5fe8380d6）；`overlay-pristine-replay` 撞上另一会话合并档中途中止的残留竞态，单跑 2/2 复绿。推送前档最终读数（10:17 到 10:21，`64463b2d9..80dda5f92`）：5 面 5 通过（qgate 8s、governance-budget 1s、sim-gates 61s、py-runtime 12s、py-team 118s），sim-gates 含新增守门 4 例。
- [x] 推送期间的两次环境红定谳（如实记录）：第一次重推 py-runtime 10 个 ImportError 与 kanban 夹具退出 1 同根因——主检出注入态被另一会话（vendor-upgrade 批）clean 掉（vendor/hermes-agent 工作树 0 行脏态），`npm run inject` 重建（status=complete）后 14 秒复绿；`mx-clean-keep-rooms.test.sh` 在一次推送里零输出失败、单跑全绿（并行 shell 段瞬时环境红），另一次推送被负载闸拦下（三个失控孤儿 unittest 各占满一核 7 分钟，已终止）。四条都与本批改动无关，两次环境红的教训记入记忆。

## 任务卡七项

### 业务完成条件

N39-18/19/20/21 四处修复落地，各带守门用例与变异探针；台账四条状态回填、N39-22 记账；sim-gates 面与相关测试全绿。

### 输入与来源

`2026-12-08-systemic-retro-pending-batch.md`（验收判据）；`2026-12-08-full-retro-systemic-patterns.md`「推送失败的真实原因」一节（定谳链）。

### 工作流边界

只修四处与对应守门；不动回归矩阵矩阵面定义；N39-22 只记账。

### 工具与副作用

改 `run-gates.sh`、`pre-push`、`review-anchor-pin.test.ts`，新增两个测试文件；无运行时副作用。

### 结果与证据

本规格「验证」段的读数与守门测试。

### 异常与恢复

守门用例本身红或探针杀不死时，回工作树修复重试；修复失败则四条退回台账原状态并在本规格写明。

### 验收反例

vitest 失败输出再次被吞；降级/缺席放行不留痕；带配置类变量或苹果 git 环境下夹具红；探针杀不死对应用例。

## 设计文档影响

DESIGN_SYNC: none

四处都是测试基础设施与钩子留痕的缺陷修复，不改变任何受管设计文档描述的机制语义（回归矩阵的门序与整机约束不变，pre-push 的门集不变，只补「放行时留痕」与「失败时可见」）。`docs/DESIGN.md` 6.3 节描述的回归入口行为不受影响。
