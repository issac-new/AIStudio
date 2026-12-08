# 2026-12-08 批一·合并完整性：提交钩子的合并态拒绝、推送前核对、逃生门留痕与收据全量绑定

> 缘起：全面复盘批（`2026-12-08-full-retro-systemic-patterns.md`）第一类问题。用户裁决「按建议修复」，本批排最先合入（复盘批决策 D2）。
> 读者：本仓 AI 会话与接手者，用来判断提交钩子为什么在合并收尾时拒绝、推送前多查了什么、哪些旧做法不再使用。
> 状态：实施中，工作树 `.claude/worktrees/merge-commit-vendor-guard`（分支 `fix/merge-commit-vendor-guard`，自远端主干 6ab3794a6 起）。

## 背景

`.swarm-yuan/hooks/pre-commit` 由 `skills/swarm-yuan/scripts/generate-skill.sh` 的 `_fg_install_precommit` 装配。它在暂存区含 `vendor/` 且未带 `VENDOR_SYNC=1` 时把整个 `vendor/` 撤出暂存区，然后以 0 退出。普通提交里这是对的（注入态不入提交）；合并、拣选、回退进行到收尾那一步时，暂存区里的 `vendor/` 是分支或被拣选提交带进来的基线内容，撤出就丢。

哪些收尾动作会运行提交钩子，2026-12-08 在系统盘的临时仓库实测（git 版本以本机为准）：

| 场景 | 是否运行提交钩子 | 钩子里能读到 |
|---|---|---|
| 有冲突的合并，解完 `git commit` | 运行 | `MERGE_HEAD` |
| 有冲突的拣选，解完 `git cherry-pick --continue` | 运行 | `CHERRY_PICK_HEAD` |
| 有冲突的变基，解完 `git rebase --continue` | 不运行 | 无 |
| 无冲突的合并、拣选、变基 | 不运行 | 无 |

事故三次：v0.23.1 轮、`9f395ecdc`（2026-11-13，220 个文件）、`dd694124d`（2026-12-08，1316 个文件）。`dd694124d` 的 vendor 树对象等于第一父提交的 `3033aecd`，补回提交 `6e1400b4d` 的 vendor 树对象等于第二父提交的 `4b228942`。

## 变更

1. **提交钩子垫片**（`.swarm-yuan/hooks/pre-commit`）与**生成器模板**（`skills/swarm-yuan/scripts/generate-skill.sh` 的 `_fg_install_precommit`）同步修改：暂存区含 `vendor/` 且未带 `VENDOR_SYNC=1` 时，先判是否处于合并、拣选、回退的收尾状态（`git rev-parse --git-path` 指向的 `MERGE_HEAD`、`CHERRY_PICK_HEAD`、`REVERT_HEAD` 任一存在）。处于收尾状态就完全不动暂存区（实测 `git merge` 过程本身会运行提交钩子，拒绝会让合并中断且 vendor 已丢），向 stderr 打印「不自动撤出」后以 0 放行；丢内容的兜底改在推送前核对。其余情形维持自动撤出。验收：临时仓库里冲突合并的收尾提交不带 `VENDOR_SYNC=1` 时被拒且合并提交没有生成，带上后提交成功、合并提交里的 vendor 文件是分支侧内容；冲突拣选同理；普通提交暂存 `vendor/` 仍被自动撤出并成功提交。
2. **模板与产物逐字节对账**：`custom/__tests__/precommit-vendor-guard.test.ts` 新增一例，从生成器里取出 `_fg_install_precommit` 的 heredoc 正文、把 `\$` 还原成 `$`，与垫片逐字节比较。验收：只改一侧即红（变异探针）。
3. **推送前核对**：新增 `.swarm-yuan/hooks/merge-vendor-guard.sh`（POSIX sh，被推送前钩子引用），提供 `merge_vendor_drop_check <基点> <尖端>`：列出区间内的合并提交，逐个比较三个 vendor 树对象（合并提交、第一父、第二父）；第二父的 vendor 树与第一父不同、而合并提交的 vendor 树与第一父相同，即判「合并提交丢掉了分支侧的全部 vendor 变更」，输出该提交。`.swarm-yuan/hooks/pre-push` 在读入引用清单的循环里对每个引用调用它，结果非空时打印并以 1 退出；`QGATE_PREPUSH_ENFORCE=0` 时降为告警，`MERGE_VENDOR_DROP_ALLOW=1` 时放行并留痕。验收：在临时仓库里重放 12-08 的事故形态（合并后把 `vendor/` 撤出暂存区再提交），推送前钩子拒绝；正常的冲突合并与无冲突合并不被误拦；分支没有 vendor 变更的合并不被误拦。
4. **逃生门留痕**：`.swarm-yuan/hooks/pre-push` 在三处向 `.swarm-yuan/gate-deny.jsonl`（既有的入库外运行态账本）追加一行 `"gates":"prepush-bypass"` 记录：`QGATE_PREPUSH_SKIP=1`；`QGATE_PREPUSH_ENFORCE=0` 且存在未通过项；门禁产物缺失且编译不了而跳过。记录字段沿用既有格式（`ts`、`tool`、`target`、`gates`）。验收：三种情形各留一行，正常推送不产生该类记录。
5. **规格收据一次提交绑定全部合格规格**：`skills/swarm-yuan/assets/spec-first-lib.sh` 与入库副本 `.swarm-yuan/hooks/spec-first-lib.sh` 新增 `spf_find_governing_specs`（与既有的 `spf_find_governing_spec` 同一份候选与同一判据，逐行输出全部命中），原函数改为取其首行；`skills/swarm-yuan/assets/hooks/spec-first-pre-commit.sh` 与入库副本在特性分支上对全部命中规格逐一做四段检查、任务卡检查与收据检查，账本在循环之后一次加入暂存区。基分支上维持既有的单份口径（判定库注释写明基分支按存在性放行）。验收：一次提交同时带两份合格规格时，`.swarm-yuan/spec-receipts.jsonl` 新增两行并且随提交入库；改写前只有一行。
6. **中文文件名**：`skills/swarm-yuan/assets/hooks/spec-first-pre-commit.sh` 与入库副本取暂存清单时加 `-c core.quotepath=off`；`spec-first-lib.sh` 两份副本里 `spf_changed_files` 的三次 git 调用同样加上。推送前钩子 2026-11-17 已修过同一问题，本批回移。验收：暂存一个可写目录下的中文名源码文件且变更集里没有合格规格时，提交被拒；改写前因文件名被转义而不命中可写目录，提交被放行。
7. **文档与登记**：`AGENTS.md` 规则 1 补一句（合并、拣选、回退进行中提交钩子不撤出 `vendor/`，丢内容的兜底是推送前核对）；`docs/DESIGN.md` 第 2148 行「基线同步」一行就地补写，不增减行数；`config/mechanism-budget.json` 登记一条 `changes` 与一条 `sunset`（`merge-vendor-guard`，判定器 `symbolPresent`）。验收：`node scripts/governance-lint.mjs --budget` 0 problem；`custom/__tests__/aistudio-technical-whitepaper.test.ts` 的行锚点用例读数不变。

## 决策记录

| # | 决策 | 依据 | 代价与备选 |
|---|---|---|---|
| D1 | 收尾状态一律拒绝，不在钩子里区分「分支带来的基线」与「误暂存的注入态」 | 两者在暂存区里形态相同；区分要重算合并树，钩子里做不可靠。拒绝把静默出错变成显式表态 | 按合并树自动判别（否决：解过冲突的合并本就与自动合并树不同） |
| D2 | 只拦 `MERGE_HEAD`、`CHERRY_PICK_HEAD`、`REVERT_HEAD` 三种 | 临时仓库实测只有冲突合并与冲突拣选的收尾会运行提交钩子；变基收尾不运行 | 把变基目录也计入（否决：那条路径上钩子不运行，写了是无法验证的分支） |
| D3 | 推送前核对用「分支侧 vendor 有变更而合并提交与第一父相同」这一条判据 | `dd694124d` 的树对象正是这个形态；计算只涉及树对象，不受主检出注入态影响 | 逐文件比对合并树（否决：解过冲突的合并与自动合并树本来就有差异，会误报） |
| D4 | 新增的核对写成被钩子引用的 shell 库，不写成 `scripts/` 下的新脚本 | 推送前钩子是 `/bin/sh` 脚本；放进 `scripts/` 会占脚本预算的一个名额并要另配删除 | 全部内联进钩子（否决：无法单独起临时仓库测试） |
| D5 | 逃生门继续可用，只加留痕 | 跳过与降级是仓规第 11 条明文的通道；问题只在用了不留痕 | 取消逃生门（否决：没有授权，且 CI 今天连红时需要它） |
| D6 | 收据多绑定只改特性分支路径，基分支维持单份 | 判定库注释写明基分支按存在性放行，是既有分层语义 | 两条路径都改（否决：主干直提交归分支门管，改了要重新论证基分支语义） |
| D7 | 不给存量没有收据的规格批量补绑 | 批量补绑是另一个动作，不在用户批准的建议里；记入 N39 台账等裁决 | 本批顺手补绑（否决：范围外，且会把已经无法核对的历史内容当成基线） |
| D8 | 规格收据的漂移维持只告警 | 复盘批决策 D3 第二项 | 改为拦截（否决：回填读数的惯例会被挡住） |
| D9 | 机制预算登记 `sunset` 条目 `merge-vendor-guard`，配对栏写明被取代的旧做法 | 仓规第 13 条；先例是回归入口的单飞锁（内联既有脚本，仍登记） | 不登记（否决：新增的强制性机制必须带退役条件） |

## 验证

实施后回填。

- [ ] `npx vitest run custom/__tests__/precommit-vendor-guard.test.ts`：读数。
- [ ] `npx vitest run custom/__tests__/pre-push-merge-vendor-guard.test.ts`：读数。
- [ ] `npx vitest run custom/__tests__/l2-receipt-multi-bind.test.ts`：读数。
- [ ] `npx vitest run custom/__tests__/l2-kit-parity.test.ts`：两份判定库与两份提交钩子脚本逐字节一致。
- [ ] 变异探针：只改垫片不改生成器（对账用例红）；去掉收尾状态判断（合并拒绝用例红）；把核对里的「与第一父相同」改成「与第二父相同」（事故重放用例红）；多绑定循环改回只取首行（两份规格只绑一份，用例红）。每处改完还原并核对哈希。
- [ ] `env -u HERMES_HOME node scripts/governance-lint.mjs --budget`：0 problem。
- [ ] `env -u HERMES_HOME node scripts/merge-invariants.mjs --check`：pass。
- [ ] `npx vitest run custom/__tests__/aistudio-technical-whitepaper.test.ts`：行锚点用例读数与改前相同（现存 2 例红属于他人在途批，不在本批）。
- [ ] 合并档回归 `npm run regress -- --scope merge`：读数。
- [ ] 一次性克隆里的端到端：对临时裸仓库推送含事故形态合并提交的分支，真实推送前钩子拒绝；推送正常合并成功。

## 任务卡七项

### 业务完成条件

合并、拣选、回退收尾时暂存区含 `vendor/` 而未带 `VENDOR_SYNC=1` 的提交被拒绝且暂存区不被改动；丢掉分支侧 vendor 变更的合并提交推不出去；推送前逃生门的每次使用都留下记录；一次提交带多份合格规格时每份都拿到收据；可写目录下的中文名文件不再绕过提交检查；生成器模板与垫片逐字节一致。

### 输入与来源

全面复盘批规格 `2026-12-08-full-retro-systemic-patterns.md`；提交 `9f395ecdc`、`dd694124d`、`6e1400b4d`；记忆 `release-v1029-full-cycle-20261208.md` 第 15 到 16 行；临时仓库里收尾动作触发钩子的实测（见「背景」表）。

### 工作流边界

只改提交钩子垫片、推送前钩子、判定库与提交钩子脚本及其技能资产副本、它们的测试、`AGENTS.md`、`docs/DESIGN.md` 一行、`config/mechanism-budget.json`。不改 `scripts/ensure-injected.mjs` 与 `scripts/inject.mjs`（他人在途批的邻接面），不改主干保护设置，不批量补绑存量收据。

### 工具与副作用

bash 3.2 与 POSIX sh；`git rev-parse --git-path`、`git rev-list --merges`、`git rev-parse <提交>:vendor`。副作用：冲突合并的收尾提交多一次判断；推送前多一次合并提交枚举，耗时与推送里的合并提交数成正比。

### 结果与证据

垫片与模板的拒绝分支、`.swarm-yuan/hooks/merge-vendor-guard.sh`、推送前钩子的接线与留痕、判定库的 `spf_find_governing_specs`、三个测试文件的读数（见「验证」）。

### 异常与恢复

被拒绝的合并收尾：按提示带 `VENDOR_SYNC=1 git commit`，或确认是注入态被误暂存后 `git reset HEAD -- vendor/` 再提交。推送被拒：回工作树用 `git show <提交>:vendor` 与两个父提交比对，确认是丢内容就重做合并；确认是有意丢弃分支侧 vendor 变更的，用 `MERGE_VENDOR_DROP_ALLOW=1` 推送并在提交说明里写明。`gate-deny.jsonl` 里的 `prepush-bypass` 记录供事后审计。

### 验收反例

冲突合并的收尾提交不带环境变量却成功、合并提交里 vendor 是旧基线；只改了生成器没改垫片（或反过来）而测试仍绿；分支没有 vendor 变更的合并被推送前核对拦下；`QGATE_PREPUSH_SKIP=1` 推送后账本里没有记录；一次提交带三份合格规格只绑了一份；中文名源码文件在没有规格的情况下提交成功。

## 设计文档影响

DESIGN_SYNC: none（本次提交只对齐规格文字与 `AGENTS.md` 措辞；`docs/DESIGN.md`「基线同步」行的修订已随本批合并提交 `9069cbc88` 兑现，本批变更第 7 条与决策 D9 的登记亦在同批完成）
