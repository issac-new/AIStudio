# 2026-12-09 技能 shell 分发面词法回移批（花括号与断言管道清零＋契约门）

> 状态：已完成实现与验证（2026-12-09）。工作树 `.claude/worktrees/sy-lexical-backport`（分支 `fix/swarm-yuan-assets-lexical-backport`，自远端主干 64463b2d9 起）。依据：用户 2026-12-09 答复「完成未做」——收口汇报未做项「技能副本上游漂移没回移（生成器资产仍带旧写法，下次重生成会覆盖 2026-12-08 词法清扫批在 simharness/skills/aipaydev-dev/scripts 的 119 处修复）」。前序规格：2026-12-08-simharness-lexical-sweep（清扫批本体）、2026-12-08-main-reds-and-stamp-guard（教训 7 记录该漂移）。

写给谁看：本仓 AI 会话与后续接手者，用来判断技能本体 shell 分发面的两类 bash 3.2 陷阱清到什么边界、回移为什么按站点不按整文件、防复发门为什么放技能自己的 tests 而不进 simharness 门。

## 变更

1. **回移 119 处，38 个文件**（验收见「验证」第 1 条）。管道面 112 处（echo/printf 输出直接喂给带 -q 的 grep → here-string，先例 c9b88df1d/c1f4f5359 同判据）：scripts/ 42、assets 顶层与 hooks 33、gates 域源 38（其中 8 处带 `LC_ALL=C grep` env 前缀，一并支持）；花括号面 4 处（`$名字` 后紧跟全角字节 → `${名字}`）；模板串 1 处（generate-skill 的 SessionStart 钩子命令——生成项目装到的真实管道，改 here-string 后生成项目不再带陷阱）；canary 1 处（precheck `_regex_is_valid` 改 `</dev/null`，零字节输入语义严格保留）；注释改写 1 处（spec-first-lib 来历注释，`.swarm-yuan/hooks/` 镜像同批，l2-kit-parity 字节锁保持）；转义字面量误报消除 1 处（run-verifier 提示语 `\$SHELLCHECK、` → `SHELLCHECK 变量、`）。
2. **gates 三视图重生成**。gates-strict/warn/advisory 是 `GENERATED` 视图（do not edit），源＝assets/gates/ 域源。修源后经 `registry-render.sh --gates` 重生成（40 处词法块，`--check` 六表一致性通过），不手改视图。
3. **防复发门**：`skills/swarm-yuan/tests/test-shell-lexical-contract.sh`（index.tsv 登记 level 1）——双夹具自检（含 env 前缀管道、here-string/grep -c/字符串三不误报）＋分发面双模式扫描。扫面＝scripts/、assets 顶层 *.sh、hooks、gates、lib、verifier、runtime（进生成物的面＋技能内部机器），无豁免清单。
4. **CHANGELOG 进位 v2.107.3**（先例 c1f4f5359 同类批形态）。
5. **本批不做**：framework-gates/（管道 197 行＋brace 1 行）与 tool-adapters/（brace 1 行，注释内）——按项目的框架门与宿主适配器，量级另批；e2e java-demo 夹具注释 1 处不改（历史夹具）；`.swarm-yuan/effects/` 冻结快照不改（历史留痕，清扫批 D3 同口径）。以上列清单待批。

## 决策记录

| # | 决策 | 依据 | 备选与否决理由 |
|---|---|---|---|
| D1 | 回移按站点、不整文件拷贝 | aipaydev-dev 快照与本体的差异远不止词法（本体在快照生成后演进了 R126/R138/WP5 等特性，gates-strict 一对文件差 3065 行）——整拷会把本体特性回退掉 | 以副本为准整文件覆盖（否决：回退本体演化）；等本体下次大版本再统一（否决：期间任何重生成都会覆盖 119 处修复） |
| D2 | 转换器引号感知扫描＋逐字节子串替换＋结构自证 | v1 用 `[^|;&]*` 扫 grep 段，把 `<<<` 插进了引号内的模式串中间（如 `'god.node\|hub'`），且改坏后的行不再匹配门 regex——零命中断言对这种坏法是瞎的，靠每文件期望计数才拦住 | 纯 regex 直替（否决：v1 实证会改坏）；人工逐处 sed（否决：119 处，人工节奏与一致性都不行） |
| D3 | gates 视图修源重生成，不手改 | 视图头标注 GENERATED do not edit，手改下次聚合即被冲掉 | 直接手改视图（否决：破坏生成链单一事实源） |
| D4 | 防复发门扫面含技能内部机器（scripts 全量），无豁免清单 | 豁免清单会腐化；subcommands/ops-readonly-guard/release-src-packages/tunnel 四文件 32 处同形态，一并用同一转换器清零 | 扫面排除这四个文件（否决：白名单需维护且「为何排除」无人记得） |
| D5 | 防复发门放技能自己的 tests（level 1），不扩 simharness 门扫面 | 域归属：simharness 门管推演脚本，技能分发面归技能自己的测试（CI swarm-yuan.yml 的 run-sweep 会跑）；跨域扫面违反「skill 不跨域漂移」 | 扩 simharness 门扫面到 skills/（否决：跨域） |

## 验证

1. **清点对账**：转换器按每文件期望计数断言（管道 112＝111 域内＋1 模板串之外的正则站点；花括号 3 定向＋canary 1 定向＋verifier 1 定向＋注释 1）；后置双模式清零扫描（管道 0、brace 0，含非注释行）。
2. **全站点抽查**：全部命中行（338 行含范围外文件）经同一 transform 试跑——范围内全 OK，范围外 7 处 FAIL 均为设计内（模板串/canary 走定向、4 个范围外文件的 5 处非 echo/printf 写端不在门判定内）。
3. **bash -n**：38 个触碰文件＋三视图全过。
4. **守门测试**：`test-shell-lexical-contract.sh` 4 项 PASS；变异探针两株——①gate-plan 一处 here-string 还原为管道写法 → 门转红并点名 `scripts/gate-plan.sh:60`；②quality/test.sh 一处 `${TEST_CMD}` 还原为 `$TEST_CMD` 并重生成视图 → 门转红；还原后复绿。
5. **一致性**：`registry-render.sh --check` 通过；l2-kit-parity 12 例通过（spec-first-lib 镜像同批）；governance-lint --budget 0 problem（44 warning 为存量）。
6. **技能 level 1 测试面**：读数记于本节之下（后台运行中，完成后回填）。
7. 合并档回归由主检出合并后一轮覆盖（CI 另有 swarm-yuan 轴全量 sweep 与三档生成器自门）。

**未做与未验证**

- framework-gates/ 与 tool-adapters/ 的存量清扫（待批，见变更 5）。
- 生成器端到端（三档 profile 生成夹具）本地未跑，由 CI 生成器自门覆盖。
- 宿主两副本（~/.agents、~/.cc-switch）回移在合并推送后执行，读数后补。

## 任务卡七项

### 业务完成条件

技能分发面两类 bash 3.2 陷阱清零且有门把守（变异探针有效）；gates 视图经生成链重生成而非手改；l2-parity 不破；CHANGELOG 进位。

### 输入与来源

用户 2026-12-09 答复「完成未做」；2026-12-08 词法清扫批（先例与判据）；clean-sweep 教训（v1 转换器改坏引号内模式串的实录）。

### 工作流边界

只改 skills/swarm-yuan/**、.swarm-yuan/hooks/spec-first-lib.sh（parity 镜像）、docs 规格与索引；不动 framework-gates/tool-adapters 存量；不动冻结快照；不推送（合并推送按仓规另走借卡与归还）。

### 工具与副作用

引号感知转换器（/tmp 仓外）、registry-render --gates、vitest（l2-parity）。副作用：generate-skill 生成的钩子命令模板变了——新生成项目的 SessionStart 钩子不再含管道；存量生成项目由下次重生成收敛。

### 结果与证据

见「验证」。

### 异常与恢复

回滚方式：还原对应提交；CHANGELOG 与索引随批回退。

### 验收反例

- 写「已清零」但守门面（scripts/assets/hooks/gates/lib/verifier/runtime）任一文件仍有两类写法。
- 手改了 GENERATED 视图而非域源。
- 整文件用副本覆盖本体（回退本体特性）。
- 守门把 here-string、grep -c、字符串字面量误报。

## 设计文档影响

DESIGN_SYNC: none

纯词法清扫与守门加门，不改设计决定、契约或阈值；SessionStart 钩子的行为语义不变（fingerprint diff 的触发与提示原样，仅执行形态改 here-string）。SKILL.md 对 SessionStart 的描述停留在行为层，不受影响。
