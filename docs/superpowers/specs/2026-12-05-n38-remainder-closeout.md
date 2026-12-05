# 挂账 N38 余量清偿批：待裁决文件、公开包存量脱敏、宿主独有技能、Ycode 引擎重装与网关重启（2026-12-05）

> 状态：仓内改动完成；宿主侧同步与读数见「验证」段；合入主干与推送、网关重启两项等用户指令。读数采集于 2026-12-05。
> 来源：规格 2026-12-04-n38-pending-closeout 留下的待裁决与未做项，以及挂账台账 2026-12-04-release-v1025-pending-batch 的 N38-3。用户 2026-12-05 令「按建议完成所有未做及剩余」。

## 变更

### R1 二十一个待裁决文件各自归到哪一类

上一批复比对后仍不同的文件里，有 21 个没有归到任何一类。本批逐个处置：两边写成同一份的 4 个，仓取宿主完整实现的 6 个，差异确认为有意保留的 11 个。

- **两边写成同一份（4 个）**。`shared/generate-configs.py` 以宿主版为主，并入仓里独有的两段（技能外目录常量 4 行、`external_dirs` 登记 11 行），一行注释里的内部链路名换成占位。`shared/README.md` 并入宿主对预览模式保密的三行说明，已对照合并后生成器的代码核实。`shared/profiles.yaml` 并入 orchestrator 的 `action_gate.mode: enforce` 与 `teamai-instructions` 插件两处共三行。`shared/research/tech-components-ledger-20261027/tech-components-ledger.md` 用两版合并稿：结构取宿主版，并入仓版独有的两条维护契约、七个刷新轮次、三节能力盘点另记与勘误、变更日志、验证锚的对应条目；两版对 48 条事实说法不一，正文取宿主版说法，逐条对照列成附录 A（D21）。
- **仓取宿主完整实现（6 个）**。`profiles/orchestrator/scripts/cron_paused_watchdog.sh`、`weixin_backlog_deliver.py`、`profiles/ops-devops/scripts/schema-gate-drift-check.sh`、`profiles/platform-ontology-curator/scripts/ontology-cq-regression.py` 四个脚本，仓里原是旧实现，换成宿主主份；宿主这四个路径上现在是指向主份的垫片，垫片不回灌（D1）。`profiles/ops-sre/scripts/egress-audit-watchdog.sh` 取宿主 11-12 的修复，去掉任务卡号、回滚备注与依赖仓外脚本的微信直发腿；它依赖的 `egress_write_audit.py`、`egress-audit-alert-rules.yaml` 与自测 `test_egress_write_audit.py` 一并带入，测试向量里两处公网地址换成文档保留地址。`profiles/_shared/skill-proposals/archived/pending-decision/cron-list-card-disposition.md` 从宿主正典带回，恢复被误涂掉的一个技能名，卡号泛化。
- **差异确认为有意保留（11 个）**。gongwen-suite 改名行 7 个（D8）；`profiles/_shared/context-layers.yaml` 宿主多一行个人内容档位，仓不收；`skills/devops/tool-inventory-baseline/SKILL.md` 装机基线用仓的公开写法；`weixin_backlog_tick.sh` 与 `ontology-metadata-watchdog.sh` 仓保留完整实现、宿主是垫片（后者指向自己，记挂账 N38-9）。
- **配套两件**。`platform-ontology-curator/scripts/ontology_cq_weekly.sh` 在宿主主份不在时回落到档位目录里的副本，装到别的机器上仍能跑。`team/tests/test_generate_configs_guards.py` 新增 5 个测试，钉住生成器的两道守卫（插件守卫、预览保密），两个探针脚本 `generate-configs-plugin-guard-probe.py`、`generate-configs-preview-redaction-probe.py` 随包带入。`team/tests/test_script_syntax.py` 新增 3 个测试，把 `team/` 下全部 Python 与 shell 脚本逐个读入解释器（D20）。
- `shared/profiles.yaml` 其余十来个差异字段逐个定性，全部按设计保留（D11）。

### R2 公开包里存量的真实用户名与卷名怎么处理

基线提交 ed1d00d95 上 `team/` 里有 32 个文件、81 处真实用户名或卷名（上一批在 origin/main 上数到 42 个文件 112 处，上一批同步后已减少）。本批按既有占位符约定替换：`/Users/<用户>` 换成 `/Users/YOURNAME`，卷名换成 `YOURVOLUME`，`/Volumes/<卷>/home-lab` 换成 `/Users/YOURNAME/lab`。7 份 `.stale-pre-*` 设计文档改前快照是随卷保留的历史件，同样替换、不删。脚本替换后过语法检查。

### R3 宿主独有的 devops 技能哪些进包

宿主 `skills/devops` 下有 52 个仓里没有的技能。15 个家庭与个人内容、1 个自标内部许可的 gongwen-suite，上一批已定不出包。其余 36 个逐个审查：5 个整技能带入，19 个按行改写后带入，11 个不出，1 个留用户裁决（挂账 N38-12）。带入的是 25 个文件，宿主原文 1818 行，删 20 行、改写 63 行。带入的文件里有 5 个仍引用宿主独有的路径（D13）。`macos-launchd-resident-service-ops-orch` 声明替代正典「备一键修复脚本」的旧做法，正典 `macos-launchd-resident-service-ops` 补一句指向它。宿主暂存技能 `article-methodology-fusion-orch` 里待合并的三条修正并入正本（`article-methodology-fusion` 2.0.2、`orchestrator-fusion-closeout` 1.1.0），暂存技能按它自己的约定删掉对应条目。

### R4 两处没核验的事实查到了什么

KEV 技能（`performing-cve-prioritization-with-kev-catalog`）47 条可核验说法里 6 条有出入，Cursor 知识条目 26 条里 1 条有出入，其余 66 条属实。7 条出入全部订正，仓与宿主做同一组替换（4 个文件 16 处）：

- BOD 26-04 的风险分档由四个决策点决定（资产是否公网暴露、是否在 KEV、利用能否被自动化、技术影响），原文只写了三个条件的合取；「3 天修复并取证分诊」一档不要求公网暴露成立。补上指令发布日 2026-06-10。
- 条目示例 CVE-2024-3094 不在 KEV 目录里（现行 1814 条命中 0 条），换成 CVE-2024-27834。字段清单补 product、cwes、notes、forensicTriage。
- 参考页的 EPSS 文档地址 404，换成 `https://www.first.org/epss/how-it-works`。
- 「2025 年勒索软件关联 24 条」按现行目录复算是 31 条，24 是 2026 年 1 月的年末口径，两个数并列写明。
- 参考页的监管要求仍列已撤销的 BOD 22-01，换成 BOD 26-04 并保留旧链接作历史参照。
- PCI DSS v4.0 没有「优先修复在野利用漏洞」的条款，按 6.3.1 与 6.3.3 的原文改写（定风险等级，关键漏洞补丁一个月内安装）。
- Cursor 条目把二手报道的「扩展加载即执行」放在「一手通告」小节。Cursor 两篇文稿只写扩展会运行恶意代码、没有说明触发时机，已改写并标明二手出处，索引条目同步。

顺带改准四处措辞：APT29 归因是 Sekoia 的评估（中高置信度），KEV 条目本身没有点名；BOD 22-01 名义时限之外，2022-03-03 至 2026-03-05 收录条目的实际 dueDate 是 21 天（1025 条）；Cursor 通告 10-29 首发、10-30 更新 IOC；桶内轨迹「主要生成于 2025 年」。

### R5 Ycode 工程测试面那条存量红的根因是什么

根因在文件系统，不在淘汰逻辑。工作树在外置盘上，盘是 HFS+，修改时间只精确到秒；用例在不到一秒内连建几份快照，目录的修改时间相同，按修改时间排序时留下的是最旧的两份。内置盘是 APFS，精度到纳秒，所以只在外置盘上出红。修复落在补丁 017（`zcode-patches/017-shared-snapshot-prune-order.patch`）：`e2e-shared-stage-cache.ts` 的淘汰排序改按每份快照完成标记里的时刻（毫秒），没有标记才回落到修改时间；同一目录修改时间与建完先后不一致的用例新增一条。登记六处：`zcode-patches/series`、`config/mechanism-budget.json`（zcodePatches 上限 17）、`RELEASE-MANIFEST.json`、培训手册、`docs/DESIGN.md`、`vendor/VENDOR.md`。

### R6 宿主 Ycode 引擎怎么重装

N38-1 的补丁 016 只改了仓内锁文件，宿主已装的 `~/.hermes/ycode/zcode.cjs` 还是旧依赖。本批重建时发现分叉 CLI 的打包自补丁 013 起就是坏的：打包脚本按 `packages/shared` 钉的旧版本核对 Zod，根目录的依赖覆盖把它升到了 4.6.6，构建报 208 个版本不符。修复落在补丁 018（`zcode-patches/018-cli-build-zod-override-expected-version.patch`）：核对时先看根目录 `pnpm.overrides` 钉的版本。新引擎 31,422,384 字节，在隔离的 HOME 与数据目录里经 ACP 桥冒烟通过后替换宿主件，旧件留作 `zcode.cjs.bak-v1.0.25-<时间>`（D5）。

### R7 网关重启为什么还没有做

重启会打断进行中的 profile 会话，时机由用户定（挂账 N38-3）。重启后按台账验收判据验证：导入冒烟与命令表探针通过、网关日志无导入错误、各 profile 会话恢复。

### R8 质量门禁证据与记忆索引

`merge-invariants` 报 5 项证据过期（`engineering.basic-check`、`engineering.harness-eval`、`L1.symbol-grounding`、`governance.orgscale`、`hrgov.workunit-contract`），它们的证据有效期都是 24 小时，靠 task_close 触发刷新。记忆索引有 6 行超过 160 字符，已修剪到规则内（超长行 0）。刷新读数见验证第 9 项。

### R9 依赖漏洞审计面新出的三条 cross-spawn 通告怎么处置

合并档回归预检时依赖漏洞审计面出红：studio 面 7 条里 3 条新出现，都是 cross-spawn 7.0.6，经 `@modelcontextprotocol/client 2.3.1` 引入。三条通告都只在 Windows 成立（批处理文件命令注入 1 条严重、参数注入与命令名命令注入 2 条高危），修复线 ≥7.1.1。本地主干 ed1d00d95 单跑同红，不是本批引入；Ycode 面上一批已钉到 7.1.2，不受影响。本批按仓里既有做法登记：`config/accepted-vulnerabilities.json` 里 studio 面的 cross-spawn 条目改成 npm 聚合后的影响范围 `cross-spawn@7.0.0 - 7.1.0`、tracking 指向挂账 N38-13，`scripts/__tests__/dependency-audit.test.ts` 加一条断言钉住指向并断言旧范围串不残留。真正的修复记入挂账 N38-13，等用户批准（D19）。同一次复跑还抓到 Ycode 面通告库当天新发布一条 tar 通告（GHSA-9239-v992-p74f，高危，修复线 ≥8.0.0 跨大版本，与 N38-1 已登记的 tar 族同包同处置），按同一机制登记进清单（tracking 仍指 N38-1），清单 36→37 条；登记后审计面复跑退出码 0（studio 7/7 在清单、Ycode 32/32 在清单、元数据 37/37）。

## 决策记录

- **D1（R1）公开包不依赖包外对象。** 宿主垫片指向的主份、自标内部许可的 gongwen-suite 都不在仓里。把垫片带进公开包，装出去的脚本会指向不存在的文件。四个已取回完整实现的脚本，宿主路径上的垫片不回灌；另两个（`weixin_backlog_tick.sh`、`ontology-metadata-watchdog.sh`）仓里的完整实现保留。
- **D2（R1）两边各写各的文件先分「面向谁」再定合不合。** README、装机基线、context-layers 面向各自读者，内容本就不该相同，保持各写各的并写明理由；同一段规则两边改法不同时做合并，合并结果两边同一份。
- **D3（R2）存量真实记号用占位符替换，不删行。** 占位符约定在上一批的比对与还原脚本里已经成立，沿用同一套，仓到宿主的还原才对得上。
- **D4（R3）宿主独有技能的带入判据是「装到别的机器上是否仍然成立」。** 成立的整技能带入；规则成立但带本机读数的按行泛化；离开本机的内部系统就不成立的不出。审查由子智能体分三组做，主会话逐条看句内差异后验收。
- **D5（R6）引擎重装先隔离冒烟再替换，不替调用方杀进程。** 替换后正在运行的引擎进程内存里仍是旧模块，重启后才用上新依赖。
- **D6（R7）网关重启挑空闲时刻。** 重启前查有没有进行中的回合，有就等它结束。
- **D7（R1）`unattended` 标注维持回灌。** 上一批 D12 的判断不变：上游加载器只读这个节点下的 `tags`、`upstream`、`related_skills`，它是无害的描述性元数据。
- **D8（R1）gongwen-suite 改名行维持不回灌。** 仓保留 `document-writing-craft`。自标内部许可的技能不进公开包，这是现状；要不要把它脱敏后收进包并替代旧技能，仍由用户定。
- **D9（R1）宿主上两个未定型的插件孤例不推广。** 上一批 D11 的判断不变：orchestrator 档位的 langfuse 新版本与被别的会话改过的 teamai-instructions 副本，仓里不跟。
- **D10（R1）team 扩展序与两条跨大版本的依赖通告维持原安排。** 版本进位在下次发版批做（上一批 D17）；tar 与 minimatch 随下次 Ycode 基线换血。
- **D11（R1）`profiles.yaml` 其余差异字段按设计保留。** 密钥在仓里是 `${VAR}` 引用；weixin 与 qqbot 插件宿主独有；`a2a` 与 `HERMES_ACP_PROVIDER` 是公开包缺省；`skills_pinned` 是宿主的布局声明；缺省模型 glm-5.3-flash 是宿主 12-04 的调整，仓保留 glm-5.3；宿主顶层的 `shared:` 节点没有读取点（记挂账 N38-8、N38-11）。
- **D12（R1）改前快照与自动生成物不删。** 7 份 `.stale-pre-*` 设计文档快照是有意随卷保留的历史件；`capability-graph.yaml` 与 `capability-gap-suggestions.yaml` 两边是各自时间点的快照，都不动。
- **D13（R3）带入文件里的软引用只报告、不拦截。** 5 个文件引用宿主独有的路径（评测脚本、技术组件台账、`~/.hermes/bin` 下的脚本），规则本身离开这些路径仍成立，装包的人缺什么一眼能看到。
- **D14（R3）正典指向增量件，不把增量并进正典。** `macos-launchd-resident-service-ops-orch` 自己声明「正典吸收后本件可退役」，所以只在正典加一句指向，正文不搬。
- **D15（R4）事实订正仓与宿主做同一组替换。** 两份技能在两边的差异只有内部存档指针（按设计不出），同一组替换在两边都恰好命中一次才落盘。
- **D16（R5）测试的假设不成立时修测试依赖的实现，不改测试去迁就。** 完成标记里的时刻本来就更准，淘汰逻辑按它排序后用例在任何文件系统上都成立；只加用例不加修复的对照组是 2 红，证明用例抓得住。
- **D17（R6）打包脚本的版本核对认依赖覆盖。** 补丁 013 用根目录覆盖升依赖是既定做法，打包脚本按覆盖后的版本核对，两处才对得上。
- **D18（全批）范围外发现只记账不修。** 注入自愈空转、预算文件重复键、宿主明文密钥、内部代号、看门狗自指垫片等七项记入挂账台账 N38-6 至 N38-12。
- **D19（R9）新通告先登记、修复另批。** 与 N35-10、N37-1、N38-1 的做法一致：清单条目让审计面回到只在案红，修复要动 `patches/` 与 Windows 发版通道，本批任务卡边界不含 `patches/`，记挂账 N38-13 等用户批准。studio 面的条目用 npm 回退串（npm 把三条通告聚合成一个范围），守门测试同时断言 GHSA 号那条不在清单里，两面分开记。
- **D20（R3）随包脚本必须能被解释器读进来，守门测试管全部而不只管本批改过的。** 本批把宿主的本体回归脚本带进仓时，四处行内改写做成了整行替换，第 70 行留下语法错误；此前的 team 测试面没有一条会读这个文件，68 例照常全过。修复按宿主原件重建；防复发落在 `team/tests/test_script_syntax.py`：全部 .py 用 `compile()` 读入、全部 .sh 过 `bash -n`，带扫描面下限（防路径写错后空跑通过），本身不是完整模块的模板片段与上游存量错误登记为已知项且只许减。
- **D21（R1）台账两版合并：并集入仓、冲突正文取宿主版、逐条列附录。** 宿主版是运营正本且修改较晚，结构取它；仓版独有的事实并进去。两版说法不一的 48 条，能按一手来源核实的核实后在正文加注（8 条），档位标记写法不同（6 条）与取数日期或起算点不同（24 条）的不需要裁决，余下 10 条在附录 A 里附建议做法等台账持有人裁决。宿主那份本批不回写：回写要在冲突裁决之后一次做，而且宿主版带看板卡号，公开口径的合并稿不能直接覆盖它。

## 任务卡七项

### 业务完成条件

上一批留下的 21 个待裁决文件全部归到「一致」「有意不出」「按设计脱敏」三类之一，复比对后待裁决为零；`team/` 里扫描不到真实用户名与卷名；36 个宿主独有技能逐个有审查结论，带入的文件逐条过脱敏验收；两处事实有一手来源对应，有出入的订正；Ycode 工程测试面那条存量红有根因结论并修复；宿主 Ycode 引擎换到带补丁 016、017、018 的构建；网关重启后台账 N38-3 的验收判据通过（等用户定时）。

### 输入与来源

规格 2026-12-04-n38-pending-closeout 的 D11 至 D19 与验证第 10 项；挂账台账 2026-12-04-release-v1025-pending-batch 的 N38-1 与 N38-3；上一批留在仓外 `.claude/n38-host-backup-20261204/_work/` 的比对数据与审查记录；CISA 的 BOD 26-04 正文与实施指引、KEV 目录 JSON（catalogVersion 2026.12.04）、NVD 接口、Cursor 2026-10-29 通告与 2026-11-13 溯源更新、PCI DSS v4.0.1 官方文本（R4 的一手来源，下载件在仓外 `.claude/n38-host-backup-20261204/_work-r/facts/`）。

### 工作流边界

动 `team/` 下的人档规则文档、技能与脚本，`team/skills` 里新带入的技能目录，`team/tests`，KEV 与供应链两份技能正文，`zcode-patches/`（017、018）及其六处登记。宿主侧写 `~/.hermes/profiles`、`~/.hermes/skills`、`~/.hermes/shared` 下与仓对应的文件，以及 `~/.hermes/ycode/zcode.cjs`；重启网关。不发版，不动 `patches/`，不动宿主安装树 `~/.hermes/hermes-agent`。

### 工具与副作用

仓与宿主比对用 `final-compare.py`（只读，沿用上一批 `compare.sh` 的路径映射与归一化，只写输出目录）；技能带入用 `import-skills.py`（试跑先出清单，`--apply` 才落盘）；宿主写入用 `host-sync.py` 与 `facts-apply.py`（先试跑，原件按相对路径备份到 `/tmp/n38r/host-backup/` 与仓外 `.claude/n38-host-backup-20261204/_r/`）。引擎构建走 `scripts/zcode-engine.mjs install-cli`，指向隔离的 HOME。网关重启会打断进行中的 profile 会话。

### 结果与证据

规格「验证」段逐条记读数；审查记录、泛化稿、事实核验报告与脚本留在仓外 `.claude/n38-host-backup-20261204/_work-r/`。

### 异常与恢复

宿主写入前原文件按相对路径备份，出错按备份逐文件还原。引擎替换前备份 `zcode.cjs`，隔离冒烟不过就不替换。网关重启后验收不过时，先看网关日志的导入错误，不反复重启。

### 验收反例

公开包里再扫到真实用户名或卷名：脱敏扫描必红。带入的技能里出现内部卡号或本机路径而审查没标：导入脚本的残留敏感形态检查会拦下，主会话的逐条验收会拦下。只加用例不加修复：对照组 2 红，证明用例抓得住缺陷。事实订正的替换串在文件里不是恰好出现一次：`facts-apply.py` 整份拒写。

## 验证

1. R1 终比对（`final-compare.py`，宿主同步后 2026-12-05 09:47）：仓 `team/` 4888 个文件，4518 个与宿主一致（4415 个逐字节相同、103 个只差占位符），126 个是仓独有的公开分发件，52 个是不部署到宿主的测试与说明，192 个内容不同。192 个全部归类：按设计脱敏与运行态 95、有意不出 84、插件孤例 9、本批合并后仍各写各的 3（README 的其余部分、`profiles.yaml` 的其余字段、台账）、宿主新漂移 1（别的会话 09:14 改的 `nightly-loop-ops`，记挂账 N38-15）；待裁决 0，未解释 0。同步前（09:10）内容不同的是 196 个，本批合并的 6 个里有 3 个随宿主同步转为一致。上一批留下的 21 个待裁决文件全部归到「一致」「有意不出」「按设计」三类。
   - 台账合并稿：子智能体的装配脚本做了正向覆盖、反向溯源、表格列数与行集对账（说明第 7 节）；主会话核对清洗稿只少了设计上要去掉的东西（带冲突标记的表格格里分发版那一段、验证锚的分段注释、「仓版另记」标题改写），16 个表列数一致，正文没有 HTML 注释与工作称呼，959 行。48 条里 8 条已核实并在正文加注（os-taxonomy 是公开仓、REA 6.9.0 的发布时间 2026-11-12T08:59Z、REA 7.0.0 由 12-02 兼容升级批升级、DeepInfer 的 delta 报告已在、ATT&CK 技能面已刷到 v20.1、OpenExecutive 报告现存 279 行、addyosmani 的 B1 落点），10 条待裁决。
   - 生成器：宿主上编译通过；插件守卫探针 4/4、预览保密探针 6/6；`--dry-run` 与 `--diff` 退出码 0，输出里没有 `profiles.yaml` 的明文密钥值，前后 112 个 config.yaml 与 .env 文件内容不变。
2. R2：基线提交 ed1d00d95 上 `git grep` 命中 32 个文件 81 处；替换后用同一条 `git grep` 复扫为 0，终比对脚本对 `team/` 全部文件的扫描也是 0。收尾对 `team/` 下全部改动文件做了语法检查（.py 编译、.sh 过 `bash -n`、.json 解析）：19 个通过，抓到 1 个失败（本体回归脚本，见第 3 项）。
3. R3：36 个技能逐个有结论（整技能带入 5、按行改写带入 19、不出 11、留用户裁决 1）；带入 25 个文件，宿主原文 1818 行，删 20 行、改写 63 行；导入脚本的残留敏感形态、frontmatter 解析与语法检查 0 条提示；5 个文件带宿主独有路径的软引用。主会话对三组改写稿逐条看了句内差异，覆写 3 行。收尾全量语法扫描抓到前半程带入时写坏的本体回归脚本（第 70 行语法错误，另有 3 行内容被整行替换），已按宿主原件重建，与宿主原件只差 5 处卡号改写，编译与 `--help` 通过。新守门测试 `test_script_syntax.py` 3 例通过（约 9 秒，扫 1354 个 .py 与 92 个 .sh）；变异探针三条都红：带语法错误的 .py、引号不成对的 .sh、复现本次缺陷。
4. R4：73 条可核验说法，66 条属实、7 条有出入、查不到 0 条。主会话对子智能体下载的一手件复核：BOD 26-04 正文的四个决策点与发布日期、BOD 22-01 的撤销声明、KEV 目录 JSON（catalogVersion 2026.12.04，1814 条：CVE-2024-3094 命中 0 条、2025 年新增 245 条其中勒索已知 31 条、21 天档 1025 条）、Cursor 通告里没有触发时机的表述、PCI DSS 文本里没有「在野利用」条款、两个 EPSS 地址的响应码（404 与 200），7 条出入全部成立。订正 4 个文件 16 处，仓与宿主做同一组替换，每组替换串在两边都恰好命中一次。
5. R5：只加用例不加修复的对照组 2 红，加修复后该文件 7 例全过。打了补丁 017、018 的树上 Ycode 四个测试面全过：工程测试 140 秒（180 个文件通过、3 跳过；1165 例通过、25 跳过、0 失败）、静态检查 4 秒、库表契约 6 秒、类型检查 406 秒。两枚补丁对已注入的树做 `git apply --reverse --check` 都通过，说明树里带着的正是这两枚补丁。
6. R6：分叉 CLI 构建 11 个任务全过。新引擎 31,422,384 字节，sha256 前 16 位 371aba5329d13ba2；隔离冒烟 initialize 与 session/new 通过（agent zcode-acp-server 0.82.1、协议版本 1、五种模式）。09:44 替换宿主件，旧件留作 `~/.hermes/ycode/zcode.cjs.bak-v1.0.25-20261205094415`；宿主件哈希与新构建一致；对宿主件再冒烟 initialize 938 毫秒、session/new 27 毫秒。包里 cross-spawn 的转义实现已是 7.1.x（新件有 `escapeBatchCommand`、`escapeBatchArgument`、`assertNoLineBreaks`，旧件没有）。
7. R7：网关重启未做，等用户定时。
8. 回归（16 面合并档）：第一轮整跑 14 面绿、2 面红——vitest 面 433 秒退出码 1 但测试本体 1340 文件 11490 例零失败（runner 的 `onTaskUpdate` RPC 超时，当时机器上还并发着门证据刷新的全量测试），dependency-audit 面退出码 1（通告库当天新发布 Ycode tar 通告 GHSA-9239-v992-p74f，同批登记后消红）。复跑：dependency-audit 单面退出码 0；vitest 按换策略（外部阻塞复现两次即换策略）以 `--maxWorkers=4` 半并行跑第三次，exit=0、零 runner 超时、4 分 21 秒（负载 51-85），定谳为环境面并记挂账 N38-16。最终读数：16 面 16 通过（其中 vitest 面以半并行跑法通过，全并行跑法在本机满载下不稳定的事实记入 N38-16）。py-team 面 8 秒通过（含新增守门 3 例），yuan-registry 29 秒、sim-gates 105 秒、typecheck-client 63 秒、build 18 秒、release-check 3 秒、catalog-check 2 秒全绿；治理 lint 与机制预算、合并不变量、qgate 框架自测全绿。
9. R8：五道门在主检出重刷（2026-12-05 10:08–10:23，串行）：harness-eval PASS（声明）、symbol-grounding PASS（核验）、orgscale PASS（降级）、workunit-contract PASS（降级）、basic-check PASS（核验，10 分 45 秒，经 junit 产物复核）；`node scripts/qgate-health.mjs` 全域 10 门全 OK，stale 0。记忆索引修剪后超过 160 字符的行 0 条，总字符 20006。
10. R9：`node scripts/dependency-audit.mjs` 复跑退出码 0（studio 面 7 条全部在清单内，Ycode 面 32 条全部在清单内含当天新增的 tar 通告，元数据完整度 37/37）；`scripts/__tests__/dependency-audit.test.ts` 12 例通过：新增断言 studio 面 cross-spawn 条目指向 N38-13 且旧范围串不残留，条数断言 36→37。

## 设计文档影响

DESIGN_SYNC: touched
DESIGN_DOCS: docs/DESIGN.md

`docs/DESIGN.md` 的机制预算段把 zcodePatches 的上限与在册数改成 17／17，机制表新增「Ycode 共享快照淘汰顺序」与「Ycode 分叉 CLI 打包与依赖覆盖对齐」两行。`vendor/VENDOR.md` 补记补丁 017、018；`RELEASE-MANIFEST.json` 的活跃补丁数与说明同步；培训手册的活跃补丁枚数同步；设计文档索引重新生成。
