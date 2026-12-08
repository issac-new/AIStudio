# 2026-12-08 推演脚本词法清扫批（花括号面＋断言管道面收尾）

> 状态：已完成实现与验证（2026-12-08）。工作树 `.claude/worktrees/simharness-lexical-sweep`（分支 `feat/simharness-lexical-sweep`，自远端主干 ceab1af32 起），22:22 主干对方批次推送后变基到 bc0fe90cf，随批复三批顺序合并。依据用户 2026-12-08 对收口汇报待裁决第 4 项的答复「继续」：清完七项裁决执行批（规格 2026-12-08-decisions-execution-zcode-release D7）有意留下的同型写法。前一份规格：2026-12-08-main-reds-and-stamp-guard.md。

写给谁看：本仓 AI 会话与后续接手者，用来判断推演目录两类 bash 3.2 陷阱写法的清扫范围、词法门的扫面边界、以及哪一处行为变化是有意翻面。

## 变更

1. **花括号面：43 行 46 处 `$变量` 后紧跟非 ASCII 字符改 `${变量}`**（验收见「验证」第 1 条）。mux 产品脚本 17 个文件 38 行（deploy-window-runbook 5、mx-run/mx-setup/mx-clean/run-driver-supervisor 各 4 等），推演其余 3 个文件 5 行（skills/aipaydev-dev/scripts 的 gate-rules 与 gates-warn、var-templates/run-watch-v3）。只动可执行行。
2. **断言管道面：92 处清点、88 处改 here-string**。`simharness/aipay-scenario.sh` 11、`aipay-agent-sync.sh` 1、`var-templates/` 4、`skills/aipaydev-dev/scripts/` 16 个文件 72。改法对齐 c9b88df1d 先例：内建/外部写端先进命令替换再喂 `grep -q`（here-string），逐处核过空输入语义无 D8 型翻面。
3. **词法门 shell-syntax-contract.test.sh 扫面扩展**。①管道面加入 aipay 场景/同步脚本、var-templates、aipaydev-dev 技能脚本（排除 `.swarm-yuan` 效果冻结快照）；②花括号面扩到 mux 全量＋三个已清文件（mux 产品脚本原属「待裁决」，随本批入扫）。
4. **一处有意翻面（裁决确认）**：`aipay-scenario.sh:3141` 支付红线对账行，旧写法在 pipefail 下恒报「在案」（计数 0 时 `grep -c` 退出码 1 经 pipefail 传导，「待核」分支是死代码）；改后计数 0 → 「待核」恢复可达，方向 fail-safe（安全节缺席时随 G5 复核，而非静默通过）。
5. **本批不做的事**。`.swarm-yuan/effects/20261010T121737Z/precheck.sh` 4 处不改——生成效果冻结快照，改写等于篡改历史留痕；mux 产品脚本里的管道面已在既有扫面（tests/+mux 全量 find）内，本批核过零残留；技能副本上游漂移（生成器资产 `~/.cc-switch` 与本体 `skills/swarm-yuan/assets/` 仍带同款写法）**不回移**——下次重生成会覆盖本批 72 处修复，属主裁决事项，列入汇报待裁决。

## 决策记录

| # | 决策 | 依据 | 备选与否决理由 |
|---|---|---|---|
| D1 | 清扫范围＝D7 点名的两类写法，不加新类 | 用户批复「继续」的对象就是 D7 挂账的 38 行＋80 处；扫面经清点实为 43 行＋92 处（printf 写端与外部命令写端同吃 SIGPIPE，一并计入），如实记录 | 顺手清其他 shell 隐患（否决：范围外，列清单待批） |
| D2 | 管道面改写逐处核空输入语义，here-string 完全等价才直改 | D8 先例：here-string 给「内容＋换行」，空输入变一行空行，样式能配空行/针可能空的几处会翻面 | 一律直改（否决：会把「未命中」翻成「命中」） |
| D3 | 冻结快照不动 | `.swarm-yuan/effects/` 是生成事件留痕，改它等于 falsify 历史 | 照改（否决：历史记录不可改写） |
| D4 | 翻面行（aipay-scenario.sh:3141）修翻面不翻语义 | 旧行为是 pipefall 下死代码恒「在案」，显然违背原意；保旧行为等于把 bug 硬编码 | 保旧行为（否决：违背原意且静默放行安全节缺席） |
| D5 | 子代理并行按文件归属切分（A：花括号＋门；B：管道），主会话复验后统一提交 | 同树两代理文件面不相交；子代理报告结论由主会话独立复扫（残留扫描 0 命中＝分布面核验）后才采信 | 主会话串行清 130 处（否决：低阶转换任务，委派+机械验收即可） |

## 验证

1. **清点对账**：花括号面 mux 38 行＋其余 5 行与 D7 记录一致；管道面 92 处（比「80」多出的 12 处是 printf 写端与外部命令写端，同型同理）。
2. **词法门**：`bash simharness/tests/shell-syntax-contract.test.sh` 4 项 PASS（含夹具自检）；变异自检两株（mx-run.sh:38 还原旧写法门转红点名、管道面夹具）均有效；门①面扩展后全树扫描零残留（管道 regex 0 命中、花括号 regex 0 命中，python 复扫）。
3. **bash -n**：38 个改动文件全部通过。
4. **受影响测试**：A 面 10 个（run30-actions、integration-retention、mx-clean-keep-rooms、issue-clearance、posture-ledger、node-heartbeat、retro-report-plan、plan-program-sync、run31-resume-provision、run30-burn-verify）单跑全过；B 面 bash 3.2 探针 35/35 等价、真实脚本整跑 4 件（gate-rules 拦/放两分支、detect-frameworks 三改分支、integrity-guard 受护/放行）。
5. **合并档回归**（本批树上、并入主干对方批次之前）：16 面 15 通过 1 失败。失败面 sim-gates 的红来自 `harness-gate-integrity.test.ts` 的 run25 锁定断言还认旧的 printf 管道写法，把断言改成 here-string 形态后该面通过。
6. **并入主干对方批次后的处理**：`simharness/aipay-scenario.sh` 第 1064–1068 行一处真冲突——对方批四把取值行换成了恒 0 退出的库函数 `mx_git_show_first_match`，本批保留那行赋值、断言行取 here-string 形态（变量写成 `${_sens:-}`）。词法门 4 项在叠合三批的树上重跑全过，说明对方批次没有在扫面内新增断言管道。
7. 叠合树合并档回归（2026-12-08 22:30–22:36，三批并到 bc0fe90cf 之后的树，`npm run regress -- --scope merge`）：16 面 16 通过，0 失败，0 未执行。

**未做与未验证**

- 全量 run-gates.sh 未跑（会连带 vitest 全量，由合并档回归覆盖）。
- 技能副本上游回移（D5/汇报待裁决）。

## 任务卡七项

### 业务完成条件

两类写法在扫面内零残留且有词法门把守（变异探针有效）；`bash -n` 全过；受影响单测全过；冻结快照原样。

### 输入与来源

用户 2026-12-08 答复「继续」；七项裁决执行批规格 D7 与未做节；词法门与 bash32-setu-traps 判据；c9b88df1d 改写先例。

### 工作流边界

只改 simharness/ 内文件；不动冻结快照与 vendor；不推送，合并与推送按仓规另走借卡与归还。

### 工具与副作用

bash 3.2 探针（/tmp）、python regex 扫描、vitest、词法门。副作用：门文件扫面扩展（机器段变化）；一处行为翻面（D4）。

### 结果与证据

见「验证」。

### 异常与恢复

改动全部留在工作区由主会话统一审查提交；回滚方式：还原对应提交。

### 验收反例

- 写「零残留」但 regex 复扫有命中。
- 门扫面没扩到本批清过的文件（下次复发无人拦）。
- 把冻结快照也改了。
- 翻面行没有注释说明为什么翻面。

## 设计文档影响

DESIGN_SYNC: none

纯词法清扫，不改设计决定、契约或阈值；词法门扫面是该门的既定机制内扩展。
