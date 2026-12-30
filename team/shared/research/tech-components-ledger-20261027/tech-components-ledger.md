# 技术组件台账（终态单文件）

> 唯一事实源（范围见 §一.7）。既往全部组件型调研线 × 上游版本差异 × 判级 × 处置，一表统管。
> 建立日 2026-10-28，由三件分卷（主索引/动作验收卷/历史差异卷）整合而成（原件归档本目录 `archive/`）。
> 上游状态实测锚：2026-10-27 全量批量（gh api/npm/PyPI/uv，见 §六）+ 2026-10-28 🔴 面复测 + 2026-10-31 点名刷新 + 2026-11-13 点名触发全量复测（见 §二-5 与 §六）+ 2026-11-17 复盘触发增量复测+新线登记（见 §二-6 与 §六）+ 2026-11-22 点名触发复测+本机组件兼容升级（见 §二-7、§九-7 与 §六）+ 2026-11-23 点名刷新 + 2026-11-29 点名刷新 + 2026-12-02 点名刷新 + 2026-12-03 裁决执行批（gh api/npm，见 §六） + 2026-12-03 点名触发复测+本机组件升级（见 §二-11 与 §六）+ **2026-12-03 晚第六轮增量复测（闭环锚复核+欠账收口，见 §二-12 与 §六）** + **2026-12-06 台账点名刷新批（51 条组件线全量复测，见 §二-14 与 §六）** + **2026-12-11 台账点名刷新批（58 条组件线全量复测，见 §二-16 与 §六）** + **2026-12-14 台账全量刷新批（65 条组件线全量复测，见 §二-18 与 §六）** + **2026-12-17 台账全量刷新批（65 条组件线全量复测，见 §二-19 与 §六）** + **2026-12-22 台账全量刷新批（65 条组件线全量复测，见 §二-20 与 §六）** + **2026-12-24 台账全量刷新批（65 条组件线全量复测并补建 AgentTeams 行，见 §二-21 与 §六）** + **2026-12-27 吸收轮补建 6 行并刷新 multica 行（未做全量复测，见 §二-22 与 §六）**。
> 口径：只收组件型调研线（有版本轴的 repo/CLI/框架）；方法论类（微信文/论文）不入本表，落地状态归设计文档附录 B。
> 刷新程序权威源 = skill `tech-component-ledger-refresh-orch`（本文件即其产物契约所指的终态台账）。

## 一、维护契约

1. **季度重跑**（随单元对账）：全组件面重扫 + 上游实测 + 判级刷新 + 退役线复活检查。
2. **点名触发**：用户说「组件台账/更新到最新版」→ 增量重查 🔴🟡 两档 + RETIRED 线各查一次 pushed_at。
3. **退役线（用户裁决 2026-10-27）**：上游 `pushed_at` 距基准日 >90 天 → 保留历史轨迹、标 RETIRED、不再跟进。退役 ≠ 删除（报告/裁决矩阵/落地物原位保留，只停上游增量跟进）。临线（75-89 天）标「观察至 +90 天」；在跑卡未收口的临线组件，卡收口后退役。复活条款：重跑时 RETIRED 线仍查 pushed_at，复活（90 天内又有 push）按新增量重判级回观察名单。
4. 判级口径：🔴 基线后大增量（>20 commits 或跨 minor）；🟡 中等增量；🟢 零/微增量/死水/已完结。🔴🟡 判级即派卡依据，放行前交用户裁决。
5. **派卡分波（2026-11-13 增补）**：同 profile 并行 delta 卡每波 ≤3，波间等 complete 回执（限流尾批纪律）；网关回收 crash 波按 orchestrator-worker-failure-triage 分类 7 错峰重派（先 1 张跨死点存活再放量）。
6. **部署转正即登记（2026-11-17 增补，勘误 #12 对策）**：新组件本机部署转正当日必须同步登记本台账对应域（含版本锚+容器/进程清单）；部署类 skill（kb-platform-deployment 等）的收尾清单应含「组件台账登记」步骤。季度重跑的全面性扫描只是兜底，不是第一道防线。
7. **范围与三账分工（2026-10-31 补）**：本表是「组件型调研线」的唯一事实源，不是全仓所有版本定义的唯一来源。三棵 vendor 树（hermes-studio/hermes-agent/zcode）的钉版、升级流程与活跃补丁数以 `vendor/VENDOR.md` 为准，本表不重复登记版本行；技能域清单与运行时对账归 `skills/swarm-yuan/references/capability-map.md`；`docs/upstream-analysis/component-ledger.md` 已于 2026-10-28 降级为历史档案，不再新增行（2026-10-30 的 HelixHarness 行已迁入本表 §3.2）。方法论类（论文/微信文）不入本表，落地状态归设计文档附录 B。
8. **集成分支入 compare 基线（2026-11-13 立规，源=Cybermes「零漂移」误判教训）**：上游以集成分支（dev/next/release 类）开发、main 只在发布时移动的仓，compare 判漂移必须把集成分支纳入基线（`compare/<tag>...<集成分支>` 或 pushed_at 查集成分支头）；只对 main compare 会把发布间隔误读为「零漂移」。点名刷新时对本表活跃线顺查默认分支是否=集成分支形态。

## 二、判级汇总

### 二-23、2026-12-29 换血批注（用户令「继续 并升级hermes agent 到1.1.2」；spec `2026-12-29-vendor-upgrade-agent-v1112.md`）

- **批注**：本批是 vendor 换血批，不是台账刷新批，没有做 §三 全量复测；上一次全量复测是 2026-12-24（§二-21）。
- **基线三树**：hermes-agent **v1.1.1→v1.1.2 本批换血**（`d8778557d325`＝`v1.1.2^{commit}`，releases/latest＝v1.1.2 2026-12-28T02:40:07Z；窗口 1139 提交（11 合并）/2583 文件 +144,361/−38,416；入库子树 `61ffd07a37b`＝`v1.1.2^{tree}`；121 枚补丁链仓整条变基、118 枚重放终验过、419/617/755 三枚退役——755 上游以 0.25s 缓存＋`_note_reader_opening` 开门计数吸收、829 保留 `_READ_POOL_MAX=16` 退役 `PROCESS_MAX=64`（上游 RLIMIT 定容吸收）；变基链树竞态期三处未解冲突标记判垃圾拒收；上游源仓经 GitHub 数据接口建成）／hermes-studio **v0.8.49 持平**／zcode **4.2.0 持平**——版本与补丁权威口径在 `vendor/VENDOR.md`（含 2026-12-29 头注与过程事故两条）。
- **宿主与 team**：宿主已由用户手动升级到 v1.1.2（d8778557d32，2026-12-30 实测：readpool `_READ_POOL_MAX=8`、来源标记 0＝覆盖层补丁未在宿主），追平部署另轮；team 包按 2026-12-24 先例随基线进位 v1.1.2-team.1（扩展序归 1，快照内容未回灌）。
- **未采集与未读**：上游 v1.1.2 的 release notes 未逐条读，差量消费以 118 枚补丁链变基与注入终验为准；§三 72 行本轮零复测。

### 二-22、2026-12-27 吸收轮批注（用户令「社暖调研……完善AIStudio」；spec `2026-12-27-agent-workbenches-metr-msft-absorption.md`，吸收总账 L063）

- **批注**：本批不是台账刷新批，没有做全量复测；上一次全量复测是 2026-12-24（§二-21）。按仓规第 15 条，吸收对象是代码仓的同一批必须在本表建跟踪行或刷新既有行：补建 6 行（§3.9 的 Orca、T3 Code、Cindy、Herdr、cospan，§3.5 的 OpenViking），刷新 multica 行。补建后 §三 共 72 行。读数来自九路只读调研（每路一份报告，带文件行号），主会话对 15 处关键缺口读源码复算；源码快照与报告存仓外 `/Volumes/YOURVOLUME/home-lab/absorb-20261227/`（`repos/`、`reports/`、`primary/`）。
- **取材方式**：GitHub 的 git 直连在本机超时，改走已认证的 `gh api`：先 `commits/HEAD` 取提交号，再 `tarball/<提交号>` 取压缩包。各仓钉死提交与 release 读数见 §六 12-27 命令块。Herdr 的主干与最新 release 离散度最大（v0.9.5 于 2026-10-14 发布，钉死主干在其后约 32 个提交，`Cargo.toml` 仍写 0.9.5），只读 CHANGELOG 会误判主干停在 v0.9.5。
- **判级**：新建 6 行都标 🔴——都是首次建行，基线为空，差量就是全量。multica 行判级不变（12-24 已是 🔴），行内处置按源码级核对订正一处：原记「可选 1」的 Issue 依赖与阻塞清零自动唤醒，经核对为等效已有（看板的依赖门、禁自环与写时拒环更严），改记等效印证。
- **落地与挂账**：九路合计裁决 149 条，吸收总账 L063 记吸收 6、收缩吸收 4、等效印证 22、记档待定 107、不吸收 10；记档待定 107 条按落点并成 79 行（P283 至 P361），另有验证与蓝军复核中新增的 2 行（P362 接口契约登记滞后、P363 工作区归属闸可被自绑绕过）。本批落地九项，蓝军独立审查后修正九处（回合凭证拒绝清单补齐同类写面并改为不区分大小写等），变异探针 64 项全部击杀，详见规格。
- **订正与补建**：Orca、T3 Code、Cindy、Herdr、cospan 五个仓与 OpenViking 此前没有建行（见 §七 勘误 #36）。
- **未采集与未读**：T3 Code 的 nightly 通道只读到发布标题；Orca 仓内包版本号不随发版抬高（快照根 `package.json` 写 1.4.214，最新发版 v1.4.323），以 release 为准；cospan 的本地快照是浅克隆、`git tag -l` 为空，release 日期按题给材料记 2026-12-20；Cindy 的 v0.1.206 同样按题给材料记 2026-12-25；OpenViking 只读 v0.5.10 到 v0.6.0 的差量，没有重读全仓。

### 二-21、2026-12-24 台账全量刷新批注（用户令「更新所有台账清单 包括调研的上游源到最新版 吸收版本间差异的优点 整合更新AIStudio」，中途点名「阿里的 AgentTeams 已经升级了 怎么没在更新的台账清单里看到它」；spec `2026-12-24-tech-ledger-refresh-agentteams-l061.md`，吸收总账 L061）

- **批注**：采集窗口 2026-12-24T13:30–14:25Z（北京时间 21:30–22:25），一路只读子代理逐行测量（71 次工具调用），主会话抽核五处一致。§三 65 行全量复测＋RETIRED 线复活检查，并按用户点名给 AgentTeams 补建行（见下）。上一次全量复测是 2026-12-22（§二-20）。读数与原始输出存仓外 `/Volumes/YOURVOLUME/home-lab/release-v1037/ledger-rows/`（`report.md`、逐行 `<节>-<序号>-<行名>.txt`、`delta-*.txt`、`tree-*.txt`、`registry-swarm-yuan.json`、`local-machine.txt`）。
- **基线三树**：hermes-agent **v1.0.8→v1.1.0 本日已换血**（`064c0c9df2d`＝`v1.1.0^{commit}`，releases/latest 2026-12-23T20:36:48Z；窗口 2187 提交（95 merge）/6054 文件 +235,955/−136,519；121 枚 agent 面补丁整条变基、11 枚 13 个文件人工合成、15 枚重生成；已合入并推送 `origin/main ca9338c8c8`，规格 `2026-12-24-vendor-upgrade-agent-v1100.md`，吸收总账 L060；本批复测 releases/latest 与钉值一致、v1.1.x 无稳定版，主干领先 133 提交属 canary 流不追）／hermes-studio **v0.8.48 持平**（releases/latest 仍 v0.8.48（2026-12-22T02:15:46Z），其后无新 tag；主干领先 6 个未发布提交）／zcode **4.2.0 持平**（上游 main 头 `82a618d4` 领先 0；宿主安装版 4.2.1 的源码未发）——版本与补丁权威口径在 `vendor/VENDOR.md`。
- **判级汇总**：变动 1 行，SkillOpt 🟡→🔴（v0.2.0...main 500→524，窗 +24c 过 20c 线，增量内容未读、卡待派）；其余 64 行判级不变。另补建 1 行 AgentTeams（🔴 跨 minor；差量调研 2026-12-25 完成，见下），补建后 §三 实为 66 行。两条临线照报告登记、判级未动：Qwen-Planner-Agent 静默 89 天，12-25 到 90 天线；HelixHarness 仍 19 提交、差 1 过线。读数过线而行内既定处置不动的四处，请持有人过目：①CyberStrikeAI 接续仓 v1.8.5...main 27→34c 累计过线（行处置既定「续线是否入账待裁决」，照 12-22 口径判级未动）；②deepseek-harness alpha 行 alpha 跨 minor 0.3.0-alpha.1→0.4.0-alpha.1（照 12-14 先例并入 §3.2 DSH 主行跟踪，主行 🔴；是否单列升 🔴 待裁决）；③dsh-context 一个 patch 版 v0.99.1 带 40c（该行历次跨 minor 均按观察线维持 🟢，本轮照旧）；④ATT&CK v20.1→v20.2（坐标系补丁先例维持 🟢；security-tool-landscape-tracking 的落点刷新欠账行仍停在 v20.1，本批未新增欠账行）。
- **移动行（发版 13 行）**：CodeScan-Artex v0.4.6（2026-12-23T13:06Z）、addyosmani 0.6.21（2026-12-22T22:03Z）、DSH next 0.3.0-rc.5（2026-12-23T08:53Z）、deepseek-harness alpha 0.4.0-alpha.1（2026-12-23T14:38Z，跨 minor）、Claude Code 2.1.358（窗内 2.1.356／357／358 三版；stable 仍 2.1.352）、Codex 0.180.0（2026-12-23T01:52Z，跨 minor，168c）、Kimi Code 2.11.0（2026-12-23T10:19Z，跨 minor）、Qwen Code v0.31.1（2026-12-24T08:30Z）、dsh-context v0.99.1（2026-12-23T05:42Z）、multica v0.17.2（2026-12-23T10:20Z）／v0.17.3（2026-12-24T09:59Z）、Qoder 0.6.12（页面标 2026年12月23日）、WB 5.14.0（页面标 2026-12-23，灰度中）／CB CLI 2.191.6（2026-12-23T10:15Z）、ATT&CK v20.2（2026-12-23T18:08Z）。
- **移动行（主干或标签前进 17 行）**：CyberStrikeAI 接续仓 v1.8.5...main 27→34（窗 +7；v1.8.6...main 8c 未发版）、Cybermes main 3→4（窗 +1）／dev 2→9（窗 +7）、shirudo ee42a513 后 84→180（窗 +96／215 文件）、semantica v0.8.0 后 41→50（窗 +9）、mattpocock v1.3.2 后 70→72（窗 +2）、pi-harness 77f2d85e0 后 743→1246（窗 +503；主会话 23:50 复读 1248，主干在动；v1.11.0 后 549 未发版）、Sage v2.2.0 后 146→160（窗 +14）、Startlux-Decision 23→24（窗 +1；退役是用户裁决，不改判）、SkillOpt v0.2.0 后 500→524（窗 +24，过线）、AgentENV v0.2.7 后 121→135（窗 +14）、x402 b2028c6a 后 31→59（窗 +28／121 文件）、FIBO 3→9（窗 +6）、WeKnora v0.9.1 后 502→520（窗 +18 未发版）、LoopForge v0.4.5 后 54→59（窗 +5；v0.4.6 后 5c）、open_pdks 12-19 至 12-23 共 3 提交（零 tag）、nacos-plugin 仅 PR #197 分支 push（默认分支 +0）、mimo v0.1.18 后 12→14（窗 +2）。
- **零变化 27 行、退役 7 行零复活、未采集 1 行**：零变化 27 行：REA（npm 7.2.0 持平；仓 push 属 monorepo 常态）、Ghidra、Autopt、ARL-Next、REAP、OpenSecurity、RedEvoAgent、OpenExecutive、better-harness、LongHorizon、HelixHarness（19c，差 1 过线）、harness2、Dream-RSI 系 5 仓、Graph-Engineering、commerce-agents、A2A、openagentontology（复活观察维持）、os-taxonomy、DeepInfer、deepseek-recipe、agent-desktop、RAGFlow、Xschem、MiniMax Code、dsh-TUI（主干活跃、tag 面停 9 天）、routa、Antigravity。退役 7 行零复活：HexStrikeAI 143 天／HarnessEval-W 108 天／sia 120 天／AP2 190 天／ACP 159 天／openclaw-sec-skills 182 天／stdf_mcp 383 天。未采集 1 行：Sonic Harness（闭源无公开通道，行内既定定性，非通道故障）。
- **swarm-yuan 运行时注册表**：22 行里真移动 8 行（graphify 0.9.133、claude-mem 17.20.2、ocr 1.15.1、codex-security 0.17.0、gstack v1.114.1.0，另 dsh、claude-code、codex-cli 三行与台账同源）；探针报漂移 16 行，其中 8 行是基线串带通道前缀或 tip 后缀造成的假漂移（6 行带前缀或后缀，2 行基线串是提交号或「未定」）；diagram-design 物化行探针测不到、上游主干已到 2.6.283（物化基线 2.6.181 自 11-30 起落后）待核。注册表进位由主会话本轮以 R164 另做。
- **本机面**：采集窗内被并行会话升级的两件（rea 7.1.0→7.2.0、dsh 0.3.0-rc.3→rc.4，全局包改写时间 13:48Z），其余按 13:57Z 读数登记：claude 2.1.357（latest 2.1.358，落后一版）、@openai/codex 0.179.0（latest 0.180.0，落后一版）、claude-mem 17.18.1（latest 17.20.2）、@openai/codex-security 0.15.1（latest 0.17.0）、graphifyy v0.9.132（PyPI 0.9.133）；持平的有 agent-desktop 1.4.1、dsh-tui 0.21.3、openspec 2.4.2、gitnexus 1.6.12、comet 0.6.0、webcrack 2.16.0；REA wrapper 绑 `kuna-v1.1023` 而上游 12-24T13:43Z 发 v1.1024，落后一版；WeKnora 在产容器 v0.9.1 三件（app、docreader healthy）；`/usr/local` 前缀下另有一批旧的重复安装，生效前缀是 `/opt/homebrew`。本轮升级动作由主会话在 R164 里做，本批注只登记读数。
- **跨阈值线的 delta 调研**：AgentTeams（阿里 AgentScope 团队，`agentscope-ai/AgentTeams`）v1.2.5→v1.3.0 源码级差量调研已于 2026-12-25 完成（规格 `2026-12-24-tech-ledger-refresh-agentteams-l061.md`：27 条裁决，收缩吸收 2 已落地、等效印证 9、记档待定 9、不吸收 7）；其余过线行（pi-harness +503、shirudo +96、x402 +28、SkillOpt +24 等）按判级留卡；跨 minor 或带破坏面的发版（Kimi Code 2.11.0、dsh 0.4.0-alpha.1、gstack 1.114.0.0／1.114.1.0、codex-security 0.17.0、claude-mem 17.19.0–17.20.2）只记事实，裁决在 L061。
- **订正与补建**：①§二-20 与 §六 12-22 命令块注「hermes-studio main 另有 8 个未发布提交」不成立——上游事件流显示 v0.8.48 发布时主干与 tag 同点，此后 +1，现 +6（见 §七 勘误 #34）；②AgentTeams 此前没有建行：2026-11-04 那轮对标吸收只留了七份规格（`2026-11-04-agentteams-*`），没在本表登记跟踪线，历次全量复测都扫不到，用户 2026-12-24 点名后补建（见 §七 勘误 #35）。
- **未采集与未读**：Sonic Harness 未采集（闭源，无公开通道）。所有「主干前进」行只读到提交标题级，没有做源码级调研。Claude Code 2.1.356 与 2.1.357 的发布说明只有一句「Bug fixes and reliability improvements」，没有逐条内容；Claude Code、Kimi Code、DSH 三个仓内都没有可取的 CHANGELOG.md。只摘了要点、没有逐条读完的发布说明：Codex 0.180.0 的 168 条 PR（读到约 100 条后截断）、Kimi 2.11.0 的 72 条 Patch Changes、Qwen v0.31.1 的 244 条变更、multica 两版、hermes-agent v1.1.0 的 250 条（只读了升级须知、Security、Tools 与 Delegation、Skills、Agent Loop 与 Context、Sessions 与 State 六节）。没读的：Codex alpha 通道 0.181.0 的变更、codex-security 0.16.0 的发布说明、x402 的安全公告接口（本轮没有复采）。CodeBuddy CLI 2.191.7 至 2.191.9 只在 CHANGELOG 里、未到 npm latest，没有计入。闭源三行的发布时间以页面所标日期为准（Qoder 标「2026年12月23日」，WorkBuddy 标 2026-12-23 且灰度中）；Antigravity 本轮没有抓日期，版本头未变。待核一处：mimo 窗口 compare 差值 +2、按时间列出 3 条提交，对不上，以 compare 为准，原因未查。

### 二-20、2026-12-22 台账全量刷新批注（用户令「更新台账中的所有清单组件及运行时、skill、上游调研物等到最新版」；spec `2026-12-22-tech-ledger-refresh-studio-v0848.md`，吸收总账 L059）

- **批注（§一.2 触发；按项目记忆 update-round-scope-all-baselines-latest，delta 调研视为已放行）**：采集窗口 2026-12-22T15:49–16:02Z（一路只读子代理逐行测量，主会话抽核八行），§三 65 行全量复测＋RETIRED 线复活检查。上一次全量复测是 2026-12-17（§二-19），2026-12-20 一轮只做了四线 tips 复测。读数与原始输出存仓外 `/Volumes/YOURVOLUME/home-lab/ledger-refresh-20261222/ledger-rows/`（`readings.json` 65 对象、`REPORT.md`、`raw-*.txt`）。
- **基线三树**：**studio v0.8.46→v0.8.48 本批换血**（33d1940ce→9c79a08f1，v0.8.47=12-19、v0.8.48=12-22，14 提交/132 文件 +5165/−467；v0.8.48 是上游 main 的祖先，main 另有 8 个未发布提交）／hermes-agent **v1.0.8 持平**（releases/latest 仍是 v1.0.8；main 领先 1,236 提交属 canary 流，不跟）／zcode **4.2.0 持平**（上游 main 头 82a618d4 未动）——版本与补丁权威口径在 `vendor/VENDOR.md`。studio 换血带 394 枚补丁整条变基（停在 7 枚 9 个文件，逐个人工合成，10 枚重生成；819 因上游锁文件已含同一版本退役）。
- **判级汇总**：变动 3 行——addyosmani/agent-skills 🟢→🔴（0.6.19→0.6.20，锚后 41 个提交的增量未读）、agent-desktop 🟡→🟢（npm＝本机＝1.4.1，12-11 记的「落后一版」解除）、Qwen Code 🟢→🔴（跨 minor v0.31.0，v0.30.3 后主干 1,200 个提交）；其余 62 行判级不变。两条临线候选已单列、判级未动：CyberStrikeAI 接续仓过线（行处置既定「续线是否入账待裁决」）、HelixHarness 差 1 个提交到线。
- **移动行（发版 19 行）**：REA 7.2.0（12-17）、Sycun/CyberStrikeAI v1.8.6、CodeScan-Artex v0.4.4、ARL-Next v1.6.1（12-18）、addyosmani 0.6.20（12-19）、OpenExecutive v0.8.8（12-19）、DSH 0.3.0-rc.4、pi-harness v1.11.0（12-21）、x402（npm 2.35.0＋PyPI 2.32.0）、LoopForge v0.4.6、Claude Code 2.1.355（stable 解钉 2.1.352）、Codex 0.179.0、Kimi 2.10.2、Qwen Code v0.31.0（12-22）、dsh-context v0.97/98/99 三连、multica v0.17.0/0.17.1、Antigravity App 2.41.2、Qoder 0.6.11、WB 5.13.2。
- **移动行（主干/标签前进 13 行）**：超阈值的精确提交数——pi-harness 锚 77f2d85e0 后 743（含 v1.11.0；主会话 23:50 复测 697，主干在移动）、WeKnora v0.9.1 后积压 502（窗 +48）、AgentENV v0.2.7 后 121（窗 +25，过线）、shirudo ee42a513 后 84（首查遇 GitHub 500，三次重试一致）、agent-desktop v1.4.1 后 73 未发版、Qwen v0.30.3 后 1,200、x402 b2028c6a 后 31、CyberStrikeAI 接续仓 v1.8.5 后 27、LoopForge v0.4.5 后 54（已被 v0.4.6 收编）。
- **零变化 25 行**、**退役 7 行**：RETIRED 复活检查全零——HexStrikeAI 141 天／HarnessEval-W 106 天／sia 118 天／AP2 188 天／ACP 157 天／openclaw-sec-skills 180 天／stdf_mcp 381 天。唯一复活事件在 §3.3 Dream-RSI 行：zhengkid 与 google-research 两仓 12-21 各 1 个文档级提交（ICLR2027 录用新闻、README 改题），判级维持 🟢；Qwen-Planner-Agent 静默 87 天，12-25 到 90 天线。
- **未采集 1 行**：Sonic Harness（闭源无公开通道，行内既定定性），按「未采集」定稿。过程中两处通道订正：shirudo compare 首查 GitHub 500（重试一致）、LongHorizon 的 npm 包名 404（改 PyPI `lh-harness` 实测 0.1.8）。
- **跨阈值线的 delta 调研**：pi-harness（v1.10.0→v1.11.0 跨 minor）本轮做源码级调研，裁决记吸收总账 L059（12-23 完成：必吸收 0，语义级锚零反转，下次锚 v1.11.0）；其余过线行（WeKnora、AgentENV、shirudo、Qwen Code）按判级留 🔴、卡待派，与 12-17 批同口径。
- **本机面（更新轮默认范围，备份后升级）**：七件升级并冒烟回读——claude-mem 17.13.0→17.18.1、ocr 1.14.14→1.15.0、openspec 2.4.1→2.4.2、codex-security 0.13.0→0.15.1、ruflo 3.88.0→3.88.1、graphifyy 0.9.130→0.9.132（uv exact pin 重装）、codex-cli 0.178.0→0.179.0；备份与校验和在 `tools-upgrade/backups/`；范围外连带变化 0。安装通道的坑：用户级 `~/.npmrc` 把源指到 npmmirror，刚发布的版本在镜像上还没有（`npm install` 报 notarget 而 `npm view` 正常），按仓规显式带 `--registry=https://registry.npmjs.org/` 安装。
- **swarm-yuan R163 同批**：runtimes.tsv 22 行多通道查新，9 行进位，技能 v2.107.9→v2.107.10；存量不一致五处订正（离线清单数据行停在 R160、R162 的 graphify 行漏改、R162 轮记档缺建与两条轮注漏写、README 徽章落后三版），读数见 `skills/swarm-yuan/docs/research/R163-runtime-refresh.md`。

### 二-19、2026-12-17 台账全量刷新批注（用户令「更新所有台账清单的组件等到最新版」；spec `2026-12-17-tech-ledger-refresh-studio-v0846.md`，吸收总账 L050）

- **批注（§一.2 触发；按项目记忆 update-round-scope-all-baselines-latest，delta 调研视为已放行）**：采集窗口 2026-12-17（北京时间 00:09–00:16，五路子代理并行测量，主会话抽核），§三 65 行全量复测＋RETIRED 线复活检查＋本机面机械比对（第十一次）。零变化行行内读数维持 12-14 批原值，本窗持平读数见本批注。
- **基线三树**：**studio v0.8.44→v0.8.46 本批换血**（e2e613327→33d1940ce，v0.8.45=12-15、v0.8.46=12-16，16 提交/156 文件 +7476/−1260，零删除零改名；tag 恰为 main 头——决策 D1）／hermes-agent **v1.0.5 持平**（上一批刚换）／zcode **4.2.0 持平**（上游 main 头 82a618d439 未动；宿主应用已是 4.2.1，词条快照 `zcode-421` 重建：8099 键/111 命名空间，相对 4.2.0 新增 66 键、移除 1 键）——版本与补丁权威口径在 `vendor/VENDOR.md`。studio 换血带 394 枚补丁整条变基（停在 10 枚 12 个文件，逐个人工解，17 枚重生成；变基后另查出 313 服务端段两处调用没跟上上游改签名、服务端类型检查 2 错，已改并入链）；**025 登录页整文件保留本仓版本**（上游 `a70291171` 把登录页重做成 843 行，本仓 13 枚补丁定制同一文件），上游新视觉是否移植待裁决；终态 clean+inject 534/0＋noop 二连，注入态 studio 树与变基链终态树逐文件相同。载体链：驾驶舱 0.8.46-studio.1，agent teams v1.0.5-team.1 维持。
- **判级汇总**：升 🔴 2 条——Kimi Code（stable 2.10.1 发版，12-14 降 🟡 的「停滞」条件解除）、multica（v0.15.1→v0.16.0→v0.16.1 三连跨 minor，同理回 🔴）；ARL-Next 跨 minor 触发 🔴（v1.5.4→v1.6.0，14c/165 文件），同轮源码级差量收口（必吸收 0，移植所依的 wih 引擎面逐字节未动）后回 🟢，判级净不变；本批无降级，其余 62 行判级不变（REA、shirudo、DSH、AgentENV、pi-harness、Sage、x402、Claude Code、Codex、semantica 维持 🔴；OpenExecutive、HelixHarness 维持 🟢；MiniMax Code、dsh-TUI、Antigravity、Qoder、CodeBuddy 维持 🟡）。存量不对齐四处同批订正：12-14 批注给 DSH 升 🔴、给 HelixHarness 与 OpenExecutive 降 🟢、给 MiniMax Code 降 🟡 时没有改判级单元，四行的判级单元本批按批注补齐（勘误 #32 ⑩）。
- **移动行（发版 12 条组件，台账 13 行：DSH 在 §3.2 与 §3.9 各一行）**：ARL-Next v1.6.0（12-15，提交 bb7f969；差量同轮收口）、OpenExecutive v0.8.7（12-14T18:00Z，晚于上轮采集）、DSH 0.3.0-rc.2/rc.3（12-14/12-16）、Claude Code 2.1.348（stable 通道解钉到 2.1.345）、Codex 0.178.0、Kimi Code 2.10.1、Qwen Code 0.30.3（三天三档）、dsh-context v0.96.0、dsh-TUI v0.21.3、multica v0.16.1、Antigravity App 2.41.1／CLI 1.5.30、CodeBuddy CLI 2.191.3。
- **移动行（主干/标签前进 17 行）**：pi-harness 1279c（e5f16d57a→67bc0815，v1.10.0...main 累计 2057c）、shirudo 175c（ed73b260→8502f17a）、x402 31c/139 文件（5a74911651→b56fe0f980，既有包 npm 2.34.0／PyPI 2.31.0 零新版本、`@x402/base` 首发 2.34.0，新一段积压）、WeKnora 34c 未发版（v0.9.1...main 454c）、CyberStrikeAI 接续仓 18c、AgentENV 12c（96c）、SkillOpt 11c（494c）、mattpocock 9c（66c）、Sage 8c（140c）、MiniMax 7c、mimo 7c、LoopForge 1c（52c；倒挂勘疑定谳见勘误 #32）、A2A 1c（113c）、DeepInfer 1c、REA（npm 7.1.0 持平，仓 main 12-16 有 push）、Xschem 与 open_pdks 各一次新 push 未发版。
- **零变化 27 行**：semantica、addyosmani/agent-skills、better-harness、LongHorizon、Startlux-Decision、HelixHarness、harness2、Dream-RSI 系 5 仓、Graph-Engineering、commerce-agents、ATT&CK v20.1、deepseek-recipe、Sonic、agent-desktop 1.4.1、RAGFlow v1.1.0、routa、Qoder 0.6.9、FIBO、REAP、OpenSecurity、RedEvoAgent、CodeScan-Artex v0.4.0、Autopt、Cybermes、Ghidra 12.2、os-taxonomy、nacos-plugin。
- **RETIRED 复活检查 7 线**：全零复活——AP2 183 天、ACP 152 天、openclaw-sec-skills 175 天、HexStrikeAI 136 天（仓存续，查仓用小写拼法 `0x4m4/hexstrike-ai`，12-14 的「原仓 404」撤回）、stdf_mcp 376 天、HarnessEval-W 101 天、sia 113 天；openagentontology 复活观察线维持（静默 30 天，观察至 2027-02-15）。
- **delta 调研四波**：pi-harness、shirudo、x402、ARL-Next（报告存仓外 `/Volumes/YOURVOLUME/home-lab/ledger-refresh-20261217/delta-*/`，裁决记吸收总账 L050）；编码工具域 14 行的能力增量阅读同批（必吸收 0，既有五条吸收锚全部成立、无反转）。四路差量调研派出后遇本机网络故障（2026-12-17 00:26 起域名解析不通、GitHub 不可达，国内镜像可达）。**ARL-Next 一路已完成**：子代理自行改道经第三方镜像站克隆取得材料，以三层锚验证（v1.5.2 的提交号与 11-29 权威报告一致、wih 引擎 9 个文件的指纹与本仓留档快照逐一相等、本仓 `api_extractor.py` 的 blob 与上游 v1.6.0 树内相同），主会话在克隆上复算了提交数、差量规模与 wih 面；裁决为必吸收 0、可选 1、不吸收 7 组，移植件不需同步，提交号待网络恢复后用官方接口复核。x402 一路的注册表通道已核验（既有包零新版本；`@x402/base` 2026-12-14T20:12Z 首发 2.34.0，发布包内 canonical 仍只有 sepolia），GitHub 侧的逐提交清单未采集；pi-harness、shirudo 两路与 x402 的源码侧未完成，三线裁决待补记吸收总账 L050；编码工具域的可选项 4 条与不吸收 6 组的裁决见该轮次行与规格。
- **本机面机械比对第十一次执行（只读）**：rea 7.1.0＝latest（持平；12-14 批记的「本机落后一版」已过时）、agent-desktop 1.4.1 持平、dsh 0.3.0-rc.3＝latest（已装机，engines 名义未达）、claude 2.1.348 持平、Kuna wrapper v1.1022＝latest、Ghidra 12.2 持平、webcrack 2.16.0 持平、WeKnora 三容器 v0.9.1 healthy；落后四件——codex（npm -g 0.173.0，上游 0.178.0）、dsh-TUI（0.20.2，上游 0.21.3）、exa-mcp-server（清单锚 3.5.1，上游 3.5.2）、jadx-headless-mcp（jar 0.8.0，上游 v0.8.1，REA 官方锚口径仍 0.8.0）。codex 与 dsh-TUI 属更新轮默认范围（用户 2026-12-06 立法：本机已装的注册表工具备份后升级），连同 claude-mem 17.3.2（上游 17.11.0）、ocr 1.14.12（1.14.14）、openspec 2.3.0（2.4.1）、ruflo 3.85.6（3.88.0）、graphify 0.9.129（0.9.130）、superpowers 7.0.0（7.1.0）共八件，本批因网络故障没有升级，挂吸收总账 P201；exa-mcp-server 的清单锚在运行时清单里（改了要走宿主补丁规程）、jadx-headless-mcp 属在产部署件，这两件只登记。
- **勘误候选**：①HexStrikeAI「原仓 404」系大写拼法查询；②LoopForge 54c→51c 倒挂＝12-11 把 compare 基线错写成 v0.4.4（v0.4.4...v0.4.5 恰 3c），非回滚；③Antigravity CLI 轴「不同轴」结案（页面滞后或截断误读）；④Kimi「npm latest 滞后」已解除；⑤commerce-agents 行内 12-11 文本（main 头仍 21829094b2）已失效；⑥REA npm 发布时间 12-09T23:46Z（行内记 23:54Z）；⑦CodeScan-Artex 12-11 批漏记 v0.3.6；⑧DSH「升级门＝停」改写为「已装机、engines 名义未达」；⑨`upstream/deepseek-harness` 符号链接目标卷不存在（dsh-context/dsh-TUI 仓名改从 npm repository.url 实证）；⑩12-14 批注改判级时四处判级单元未同步（DSH、HelixHarness、OpenExecutive、MiniMax Code），本批补齐；⑫ARL-Next 行内从句「路径含 wih 的 0 个」系大小写敏感匹配漏计（路由文件名 `assetWih.py` 带大写 W），订正为引擎目录 0 个、路由层 1 个。定稿见 §七 #32。
- **swarm-yuan R160 同批**：runtimes.tsv 22 行多通道查新，7 行进位（claude-mem 17.11.0、ocr 1.14.14、gstack v1.112.0.0、impeccable cli-v4.13.16、dsh dsh-v0.3.0-rc.3、claude-code 2.1.348、codex-cli rust-v0.178.0），技能 v2.107.5→v2.107.6；吸收落地 0、等效印证 2、记档待定 2（记在技能自己的轮记档 `skills/swarm-yuan/docs/research/R160-runtime-refresh.md`）；注册表检查全绿（读数见规格验证节）。
- **临线**：Qwen-Planner-Agent 静默 82 天（距 90 天线 2026-12-25 剩 8 天，观察至 12-25 维持）。

### 二-18、2026-12-14 台账全量刷新批注（用户令「更新所有台账清单到最新版，完成升级」，会话追加「swarm yuan 的运行时依赖和上游组件清单也一起更新下」；spec `2026-12-14-tech-ledger-refresh-studio-v0844-agent-v103.md`，吸收总账 L048）

- **批注（§一.2 触发；按项目记忆 update-round-scope-all-baselines-latest，delta 调研视为已放行）**：采集窗口 2026-12-14（通道 gh api/npm/PyPI/官方 changelog），§三 65 行全量复测＋RETIRED 线复活检查＋本机面机械比对。零变化行行内读数维持 12-11 批原值，本窗持平读数见本批注。
- **基线三树**：**studio v0.8.41→v0.8.44 本批换血**（8e05bf03e→e2e613327，25 提交/202 文件；releases/latest 显示 v0.8.43 系发布页滞后，v0.8.44 tag 恰为 main 头故直钉——决策 D1）／**hermes-agent v1.0.2→v1.0.3 本批换血**（750c82d8c6→0d1146454c，1687 提交/2366 文件；rc 线 v1.0.4 按先例不追——决策 D2）／zcode **4.2.0 持平**（main 头与钉版同提交）——版本与补丁权威口径在 `vendor/VENDOR.md`。agent 换血带上游两处包化重构（goals.py→`hermes_cli/goals/`、file_tools.py→`tools/builtin/files/`），overlay 补丁 498/499/613/696 四枚随批迁址、117/534 等重锚；终态 clean+inject 533/0＋noop 二连。载体链：agent teams v1.0.3-team.1、驾驶舱 0.8.44-studio.1。
- **判级汇总**：升 🔴 3 条——DSH（latest 通道 0.2.2-rc.5→**0.3.0-rc.1** 跨 minor，升级门＝**停**：rc.1 engines `^24.22.3||>=26.13.1`，本机 node v24.22.1 不达标，brew node 26.14.0 可满足，切换属宿主操作；另记本机 `--profile tui` 预设错位）、AgentENV（v0.2.7+84c，首次 delta 收口必吸收 0，v0.3.0-beta 破坏面重、不等 stable）、pi-harness（v1.9.0→v1.10.0 再跨 minor＋v1.10.0 后 778c，delta 必吸收 0 新条，P180 有效、P188 重构更深确立锚注待改写）。维持 🔴 5 条——REA（上游 7.1.0 持平；本机 7.0.0 落后一版，升级属宿主操作只登记）、Claude Code（2.1.341→2.1.346）、Codex（0.175.0→0.177.4）、shirudo（锚后 3 天 +67c，pre-release 无版本通道不开升级卡，三轮收口必吸收 2 判例挂卡）、x402（发版落地＋clearing scheme 家族 4→5，必吸收 3）。降级 3 条——HelixHarness 🔴→🟢（1.2.1 发版收口＝纯版本 bookkeeping，2c）、OpenExecutive 🔴→🟢（新窗 6c，v0.8.5/v0.8.6 零必吸收）、Kimi 🔴→🟡（stable 停 4 天＋，仅 canary 2.11 在途）、multica 🔴→🟡（0.15.0 单 minor，节奏放缓）、MiniMax 🔴→🟡（0.8.5 后 tag 面停 9 天）。
- **移动 28 行（发版 6）**：RAGFlow v1.1.0（12-07）、LoopForge v0.4.5 后 51c（12-11 行 54c 系报告窗锚口径，勘误）、CodeScan-Artex v0.4.0（12-13，融合收口线记档）、CyberStrikeAI 接续仓 Sycun v1.8.5（12-11）、OpenExecutive v0.8.5+v0.8.6（12-10/12-13）、HelixHarness 1.2.1（12-13）。
- **移动 28 行（主干/标签前进 22）**：semantica v0.8.0 后 +17c（升级门维持停）、mattpocock v1.3.2...main 57c（无新 tag，镜像纪律不动）、Sage 132c（窗 +10c 收敛）、SkillOpt 483c（窗 +8c）、DeepInfer main +6c／nv-dev 29c 停滞、WeKnora main 420c 未发版（在产=最新 release 维持）、A2A 累计 112c（rc 未发）、os-taxonomy 首测（11-30 push 后静默）、Claude Code 2.1.346、Codex rust-v0.177.4、Qwen Code v0.30.0（npm 包名订正 @qwen-code/qwen-code）、dsh alpha 0.3.0-alpha.1、dsh-context v0.95.0（三天四连发）、dsh-TUI v0.21.2（当日仍 push）、multica v0.15.0、Qoder 0.6.9、WB 5.13.1／CB CLI 2.191.1、Antigravity App 2.40.0（CLI 轴口径冲突记档：changelog 页 Latest=1.5.16 与行内锚 1.5.24 不同轴，不静默回填）、ARL-Next v1.5.4 后 +2c、commerce-agents +2c（模型文档刷新）。
- **零变化 24 行**：REA 7.1.0、Ghidra 12.2、Autopt 43c、Cybermes 3c、REAP 11-05 后零新增、OpenSecurity 200c（11-29 报告后零新增）、RedEvoAgent 零 push、addyosmani 0c（12-03 后静默）、better-harness 静默 33 天、LongHorizon 双轴持平（pushed_at 勘误：12-01 有非 main 分支 push）、Startlux 21c 持平、harness2 18c 持平（42 天零 push）、FIBO 3c 持平、openagentontology 复活观察维持、ATT&CK v20.1、deepseek-recipe identical、Sonic 闭源不可测、agent-desktop v1.4.1 持平（repo 12-13 有 push 未发版）、RAGFlow v1.1.0 后零新版、Xschem 3.4.7、open_pdks 零 tag、mimo/routa/MiniMax（tag 面）持平、nacos-plugin 静默 24 天。
- **RETIRED 复活检查 7 线**：6 线零复活维持（AP2 180 天、ACP 149 天、openclaw-sec-skills 172 天、stdf_mcp 373 天、HarnessEval-W 98 天、sia 110 天）；**HexStrikeAI 异常——本轮两次实测原仓 404**（疑似删除/转私有），复活与否不可判定，行内标「2026-12-14 实测仓 404」档案保留。openagentontology 复活观察线维持（27 天静默）。
- **delta 调研七波全收口**（报告存仓外 `/Volumes/YOURVOLUME/home-lab/aistudio-delta-evidence-20261214/`，记吸收总账 L048）：pi-harness 必吸收 0 新条（五项历史必吸收 HEAD 无一被推翻；P180 有效；P188 上游 role-at.ts 迁 `apps/p4/src/things/`，改写锚注须用新路径）／DSH 必吸收 2（升级门=停回填台账、`--profile tui` 错位回填，属主裁决）／OpenExecutive 必吸收 0（记档 3：credential 存量兼容布局、key_of 租户隔离样板、能力扩张不加新门）／HelixHarness 必吸收 0（纯版本窗）／shirudo 必吸收 2 判例挂卡（强制面失守可见性三件套、失败分类三态与不可证实不计通过；P178/P179 锚全绿且上游新增 4 个同族对照锚）／x402 必吸收 3（版本注记刷新+P187 关闭、clearing scheme 条款行——「transaction=链上凭证」审计假设对该 scheme 失效、P175-P177 收口改写为发版态参考——上游已自行落地并发版）／AgentENV 必吸收 0（记档 5，下次锚 main 头 b1febb3cc0）。
- **本机面机械比对第十次执行（只读）**：dsh 0.2.2-rc.5 落后两代（升级门=停）、rea 实测 `rea --version`=7.0.0（上游 7.1.0 持平，本机落后一版）、Kuna/jadx/Ghidra/WeKnora/exa 持平读数沿用 12-11（本窗无部署面变化）；升级属宿主操作只登记（用户 2026-12-06 口径）。
- **勘误候选**：①AgentENV 12-11 行「+9c」与今日 119c 不可调和（delta 报告 §二机制未定，本窗以 119c 为准）；②x402 12-11 行「零发版」与 npm/PyPI 12-10T21Z 上传冲突（时差口径）；③commerce-agents「主干零前进」已失效（+2c）；④LoopForge 54c→51c 倒挂（报告窗锚口径疑）；⑤LongHorizon「末 push 11-11」应为 12-01（非 main 分支）；⑥Qwen npm 包名 @qwen-code/qwen-code-cli 应订正为 @qwen-code/qwen-code；⑦MiniMax 仓名订正 MiniMax-AI/minimax-code；⑧Antigravity CLI 轴 1.5.16/1.5.24 口径冲突记档。
- **swarm-yuan R159 同批**（用户追加令）：runtimes.tsv 22 行多通道查新，13 行进位（graphify 0.9.130、claude-mem 17.4.1、ocr 1.14.12、openspec 2.4.1、gsd-core 1.25.0、superpowers 7.1.0、gstack 1.111.2.0、ruflo 3.88.0、impeccable cli-v4.13.14、dsh 0.3.0-rc.1、pi 1.10.0、claude-code 2.1.346、codex-cli rust-v0.177.4），吸收落地 0，技能 v2.107.4→v2.107.5，注册表测试面全绿。
- **临线**：Qwen-Planner-Agent 静默 79 天（12-25 到 90 天线，观察至 2026-12-25 维持）。

### 二-17、2026-12-12 同步升级批注（用户令「hermes agent 升级到1.0.2了，完成同步升级（宿主机已完成升级）」；spec `2026-12-12-vendor-upgrade-agent-v1002-studio-v0841.md`，吸收总账 L047）

- **范围**：只换两条 vendor 基线，不做组件线复测（§三各行读数维持 12-11 批原值不动）。
- **基线三树**：**studio v0.8.40→v0.8.41 同批换血**（3dcc06c07f→8e05bf03e，11 提交/75 文件 +2756/−288）／hermes-agent **v1.0.1→v1.0.2 同批换血**（1432f26bd6→750c82d8c6，57 提交/106 文件 +4562/−633）／zcode **4.2.0 持平**（上游 main 头与钉版同提交）——版本与补丁权威口径在 `vendor/VENDOR.md`。

### 二-16、2026-12-11 台账点名刷新批注（用户令「更新台账中的所有清单组件及运行时、skill、上游调研物等到最新版」；spec `2026-12-11-tech-ledger-refresh-studio-v0840.md`，吸收总账 L045）

- **批注（§一.2 触发）**：采集窗口 2026-12-10T16:30Z 起（通道 gh api/npm/PyPI/闭源 changelog），§三 58 行逐行复测（移动 31／零变化 27）＋RETIRED 7 线复活检查＋本机面第八次机械比对。零变化 27 行的行内读数维持 12-06 批原值不动，本窗持平读数见 §六 本批命令块。
- **判级汇总**：判级升 🔴 9 条——semantica（v0.8.0 安全版+Python 3.11.5+，12-03 升级门重裁=维持停、理由改写）、OpenExecutive（v0.8.3+v0.8.4 两连发）、pi-harness（1030c+v1.9.0）、Sage（+27c 过窗线）、HelixHarness（+56c）、x402（+42c 主干零发版）、LoopForge（新 tag+54c）、shirudo（51c，pre-release 按先例不开升级卡）、MiniMax Code（tag 跨 0.7→0.8）；另 4 行维持已有 🔴：REA 7.1.0（本机在役排最前）、Claude Code、Codex、Kimi、multica。
- **基线三树**：**studio v0.8.39→v0.8.40 本批换血**（f37a6d94e→3dcc06c07f，4 提交/52 文件 +713/−723）／hermes-agent **v1.0.0→v1.0.1 本批换血**（2e0157dd93→1432f26bd6，1545 提交/3044 文件）／zcode **4.2.0 持平**（12-08 同步批已进位）——版本与补丁权威口径在 `vendor/VENDOR.md`。
- **移动 31 行（发版 9）**：REA 7.0.0→7.1.0（npm 12-09T23:54Z）、ARL-Next v1.5.3→v1.5.4（12-09T04:03Z，8c）、semantica 钉 v0.7.0 但上游 v0.8.0 已发（12-08T20:22Z）、OpenExecutive v0.8.3+v0.8.4 两连发（12-05/12-09）、pi-harness v1.8.0→v1.9.0（12-09T21:11Z）、LoopForge v0.4.4→v0.4.5（12-06T20:03Z）、agent-desktop 1.4.0→v1.4.1（12-09T23:20Z）、RAGFlow v1.0.0→v1.1.0（12-07T11:54Z）、CodeScan-Artex v0.3.5（12-07T17:31Z）。
- **移动 31 行（主干/标签前进 22）**：shirudo +51c（锚 f852db19→2cdc678c）、Sage +27c（窗，v2.2.0...main 达 122c）、HelixHarness 17c→73c（ad6c1bff→5d46460e）、x402 锚后 49c（870953db→d2c7782a，npm/PyPI 零发版）、SkillOpt +16c、mattpocock +10c、AgentENV +9c、DeepInfer main +2c、A2A +1c、Graph-Engineering +4c、commerce-agents +1c（口径出入见勘误 #30）、open_pdks 新 push、dsh-context v0.90.1→v0.92.0、multica v0.14.1→v0.14.3、Claude Code 2.1.337→2.1.341、Codex rust-v0.174.0→0.175.0、Kimi 2.9.0→2.10.0（gh tag；npm latest 2.9.1 滞后）、MiniMax v0.7.2→v0.8.5、Qwen Code v0.29.4→v0.29.8、Antigravity App 2.38.0→2.39.0（CLI 轴本轮页面截断未采集）、Qoder 0.6.2→0.6.8、WorkBuddy 5.12.3→5.13.0／CodeBuddy CLI 2.189.0→2.191.0。
- **零变化 27 行**：Ghidra 12.2、Autopt 43c、Cybermes（12-08 有 repo push 但 main/dev 分支零变化，勘误 #30）、REA-Prompts、OpenSecurity 200c、RedEvoAgent 仓轴、addyosmani 0.6.19、DSH 三通道、better-harness 361c、LongHorizon v0.1.8、Startlux 21c、harness2 18c、Dream-RSI 系 5 仓、FIBO 3c、openagentontology 0c、os-taxonomy 220c、ATT&CK v20.1、deepseek-recipe identical、Sonic 闭源不可测、WeKnora v0.9.1（在产=最新 release；main 已攒 396c 未发版）、Xschem 3.4.7、nacos-plugin、mimo、routa、dsh-TUI、CyberStrikeAI（原仓 404 维持；接续仓 Sycun/CyberStrikeAI 12-09 有 push）、dsh alpha 轴。
- **RETIRED 复活检查 7 线全零复活**：AP2 177 天、ACP 146 天、openclaw-sec-skills 169 天、HexStrikeAI 130 天、sia 107 天、stdf_mcp 370 天、HarnessEval-W 95 天（12-06 改判维持）；openagentontology 复活观察线维持（本窗 0c）。
- **本机面机械比对第八次执行（只读）**：落后 3 件——rea 7.0.0（上游 7.1.0）、Kuna wrapper v1.1015（上游 v1.1017）、agent-desktop 1.4.0（上游 v1.4.1）；持平 6 件——dsh、webcrack、Ghidra、jadx 0.8.0、WeKnora 三容器、exa-mcp-server 3.5.1。**升级属宿主操作，本批只登记**（用户 2026-12-06 口径）。
- **delta 调研三波**：9 条升 🔴 线分三波全部完成（报告在仓外 `/Volumes/YOURVOLUME/home-lab/aistudio-delta-evidence-20261211/`）——semantica 门维持停（理由改写：pillow 共享载体红线＋仓内桥接断链未修，重开三条件挂 P185）、OpenExecutive 必吸收 3（claim-check 判例 v1.5.0 落地，#1255/#1226+#1258 挂卡 P172/P173）、LoopForge 必吸收 2 落地（push 前脏文件检测＋审批指定确认人强制）、HelixHarness 收缩吸收 1 挂卡（P174 证据三态判据）、x402 必吸收 3 挂卡（P175-P177）、shirudo 必吸收 2 挂卡（P178/P179）、pi-harness 必吸收 1 挂卡（P180，另 p4 角色模型重构冲击对照锚挂 P188）、Sage 必吸收 2 挂卡（P181/P182）、MiniMax 必吸收 2 审计型挂卡（P183/P184）；记吸收总账 L045（15/8/21/74/93，成色 1/2/0）。
- **临线**：Qwen-Planner-Agent（Tongyi-MAI/Qwen-Planner-Agent）静默 76 天，2026-12-25 到 90 天线——观察至 2026-12-25（§3.3 行已加 §一.3 条件行，届时仍静默即转 RETIRED）。

### 二-15、2026-12-08 ZCode 4.2.0 同步批注（用户令「zcode 同步更新升级到 4.2.0，修复 tar 问题」；spec `2026-12-08-zcode-420-sync-tar-fix.md`）

- **批注（只记 zcode 一棵树；版本与补丁的权威口径在 `vendor/VENDOR.md`）**：基线三树＝studio v0.8.39 持平／agent v0.23.6 持平／**zcode 4.0.0 @a4b44451→4.2.0 @82a618d4 本批升级**（上游 main 头「chore: sync ZCode source v4.2.0」，2026-12-07T19:13:48+08:00 落库；上游此时尚未打 v4.2.0 标签，最新标签仍是 v4.0.0；单 sync 提交 1315 文件 +137,744/−14,719；本机安装版 4.1.2，与源码基线版本号不同）。逐文件对账 19,604＝19,604。
- 补丁面 17→19 条零退役（013/014/016 锁文件段按新基线重新解析、013 的 `@ai-sdk/provider-utils@4` 钉值 4.0.33→4.0.69、015 重锚，其余 13 条原样；新增 019：desktop 的 tar 7.5.13→8.1.5 并迁到 tar 8 新接口；新增 020：上游一处端到端用例的桩字符串触发它自己的守门）；净基线 clean+inject 19/19 零失败、二次注入幂等。同日七项裁决执行批把 014 的 `@opentelemetry/core@2` 钉值由 2.8.0 抬到 2.12.0（抬后降级扫描归零，遥测包 42 例与本地 OTLP 实发核对通过）；回归矩阵新增 `yc-cli-build` 一面（25→26）。
- 依赖豁免清单 37→20（tar 族 17 条随补丁 019 清退），依赖审计面转绿。
- 引擎两种形态都构建通过；分叉 CLI 在隔离 HOME 下经 ACP 桥冒烟，与已部署引擎逐项一致（CLI `--version` 0.18.4，已部署件 0.18.0）；引擎部署位本批未覆盖。
- 同批记档两项既有隐患（都不在本批范围，待裁决）：回归矩阵里没有一面构建分叉 CLI 包，依赖覆盖项把它弄坏只在部署时暴露（12-05 的补丁 018 与本批同类）；Ycode 类型检查面的编译输出会把主检出 `packages/server/dist/entry-http.js` 从打包件覆盖成未打包的转译件。
- 未做：4.1.x 与 4.2 的新特性对本仓的功能级逐项对照（与 4.0.0 批同挂）；Electron 端到端本机跑不了。
### 二-14、2026-12-06 台账点名刷新批注（发版批点名触发，51 条组件线全量复测；吸收总账 L038）

- **批注（§一.2 触发；用户 2026-12-06 指令中的「更新组件台账」一项，经四选一裁决定为升级到 v0.8.39；spec `2026-12-06-tech-ledger-refresh-studio-v0839.md`，吸收总账 L038）**：采集窗口 2026-12-05T17:04–17:39Z（北京时间 12-06 01:04–01:39），通道为 gh api（认证 5000/hr）、npm registry 与 PyPI JSON，全部当日实测。§三 的 51 行逐行复测 releases/latest、compare 的 ahead_by 与 pushed_at，另附带复测 Kuna、jadx-headless-mcp、exa-mcp-server、element-web 四个没有独立行的线。**delta 调研同轮已派**（2026-12-06 同日晚用户两次追加「swarm yuan skill调研吸收的上游台账也更新到最新版，并消化吸收差异优势」「AIStudio、swarm yuan skill的所有调研基线及运行时依赖，都更新到最新版」，另两次点名补漏 Ycode 编码工具与技能包/第三方技术栈——按项目规则记忆 update-round-scope-all-baselines-latest，delta 调研视为已放行，台账契约 §一.4 的逐轮请示不再适用；早先写的「本批不派 delta 调研卡」作废）：🔴 候选 5 条＋Ycode 借鉴的编码工具域 14 来源＋swarm-yuan 技能包 6 条＋台账移动但未过线的 9 行轻量确认＋覆盖面审计，一轮并发完成，报告存仓外证据目录 `/Volumes/YOURVOLUME/home-lab/aistudio-delta-evidence-20261206/<线名>/REPORT.md`，裁决矩阵与吸收落地记吸收总账 L038（规格「变更」第 11 条）。
- **判级汇总**：判级建议升 🔴 5 条（OpenExecutive、pi-harness、mattpocock/skills、LoopForge、shirudo；同日晚用户追加令放行，五条 delta 调研同轮完成或收口，见本节末段与吸收总账 L038）；🟡 升 1 条（ARL-Next，v1.5.3）；RETIRED 新增 1 条（HarnessEval-W）；其余 44 行判级不变（含 Sonic Harness 闭源无仓、不可测）。行级动静：移动 15 行（发版 6 行、只有 main 前进或恢复推送 9 行），持平 35 行（其中 6 行是已退役线零复活、1 行闭源不可测），退役改判 1 行。
- **基线三树**：**studio v0.8.36→v0.8.39 本批换血**（2026-12-05T11:03:27Z 发布，标签提交 `f37a6d94e`，就是 main 头；`v0.8.36...v0.8.39` ahead_by=15、155 文件，+5598/−1340 取自规格「验证」第 1 条的本地 diff 读数；分三步 v0.8.37 为 9c／85 文件（12-04T11:17:56Z）、v0.8.38 为 4c／74 文件（12-05T07:54:23Z）、v0.8.39 为 2c／46 文件；`v0.8.39...main` 0/0；仓库 12-05T11:03:25Z 仍 push；发布列表里 v0.8.36 之后另有一条 `hermes-0.23.6-runtime`（12-04T10:22:23Z，无说明正文），不在 v0.8.x 桌面版本线上，本批未采信、未盘）。补丁重锚与幂等验证见规格「验证」第 2 条。**驾驶舱 0.8.36-studio.1→0.8.39-studio.1**（规格变更第 8 条）。hermes-agent **v0.23.6 持平**（releases/latest 仍 v0.23.6，2026-12-02T05:35:59Z；main 领先 2561→2601c 是 01:06 与 01:37 CST 的两次读数，canary 流持续推送，不追；最新预发布为 canary.20261204T064749Z-v0.23.6）。zcode **4.0.0 持平**（releases/latest v4.0.0，2026-11-23T08:14:37Z；`v4.0.0...main` 0/0，仓库末次推送同一时刻）。
- **发版 6 行**：**OpenExecutive v0.8.1→v0.8.2**（2026-12-03T22:03:36Z，标签提交 `1b5eaf6bd0`；v0.8.1...v0.8.2 为 75c、v0.8.2...main 为 48c、上次锚 21d23569...HEAD 由 1c 到 65c，01:37 CST 仍 push；v0.8.2 的 release notes 无 BREAKING 行）。**ARL-Next v1.5.2→v1.5.3**（2026-12-04T04:13:40Z；v1.5.2...v1.5.3 为 12c／59 文件，v1.5.3 就是 main 头）。**AgentENV v0.2.6→v0.2.7**（2026-12-04T03:31:22Z；v0.2.6...v0.2.7 为 35c，v0.2.7...main 为 61c），tag 顶另有预发布 **v0.3.0-beta**（2026-12-04T13:42:00Z，prerelease；v0.2.7...v0.3.0-beta 为 58c）。**LoopForge v0.4.3→v0.4.4**（2026-12-05T15:37:24Z；v0.4.3...v0.4.4 为 152c、改动文件数触到接口 300 的封顶；v0.4.4 就是 main 头，登记锚 fd039e51 后 149c）。**dsh alpha 通道 0.2.3-alpha.3→alpha.4**（npm 2026-12-05T14:21:08Z 发布；latest=next=0.2.2-rc.5 持平，alpha 照旧不追）。**CodeScan-Artex 在 12-03 至 12-05 连发 4 个 release**（v0.3.0 的标签名是 v2.3.0，12-03T13:45:39Z；v0.3.1 12-04T18:12:12Z；v0.3.2 12-05T04:30:55Z；v0.3.3 12-05T06:43:18Z；main 自 11-02 登记后 10c；行内没有 tag 基线锚，增量内容未读）。
- **只有 main 前进或恢复推送 9 行**：**pi-harness** tag 顶仍 v1.8.0（2026-12-03T12:41:14Z），v1.8.0...main 由 319c 到 613c，报告锚 e992b7fa3 之后 611c，12-05T12:36 仍 push；文件清单触到 300 封顶，其中 apps/p3 占 231、apps/p3-windows 占 40、apps/p3-mac 占 18（文件清单级）。**mattpocock/skills** tag 顶仍 v1.3.2，v1.3.2...main 由 27c 到 42c、since 11-22 由 19c 到 33c，过了 20c 线；75 个改动文件里 skills/ 占 34、.changeset 占 30。**Sage** tag 顶仍 v2.2.0，v2.2.0...main 由 95c 到 99c，报告锚 59ee855b 之后 4c（12-05T07:49 仍 push）。**x402** 上次锚 870953db 之后由 0c 到 7c（12-03T20:22 至 12-04T13:29，114 文件；含 12-03 的 batch-settlement 不可认领通道隔离修复与 #3867 EVM upto ERC-3009 合约），e35bf884...main 为 87c；npm @x402/core 2.33.0 与 PyPI 2.30.0 持平，无新安全公告（GHSA-5cgh-j82v-jvrj 仍最新），legacy 包的 npm latest 仍 1.2.0。**A2A** v1.0.1 累计由 108c 到 109c，tag 面仍 v1.1.0-rc，稳定版仍 v1.0.1（12-04T06:50 仍 push）。**commerce-agents** main 在 09-05 之后由 0c 到 3c（12-04 合入 #46 的 SDK 更新与 #43 的 dependabot，末次提交 21829094b2）。**DeepInfer** main 由 +1c 到 +3c（12-01 的推理运行时与依赖更新、12-02 的 NPU 任务队列初始化修复），集成分支 nv-dev 仍 29c。**shirudo** 登记锚 2a560729 之后 133c（首次测得；12-03T13:00Z 之后 16c；提交作者 borkmann 61、brb 13、tklauser 13、3u13r 11；标题前缀 docs 29、ci 17、skills 14；tag 面仍只有 test-kernel-45212180772，12-05T11:20 仍 push）。**LongHorizon-Harness** 末次推送由 11-11 到 12-01T07:50:15Z（1 个提交 04d77b24e6「Update readme.」），v0.1.8...main 仍 12c，PyPI 仍 0.1.8。
- **持平 35 行**（逐条读数见 §六 本批命令块）：REA 7.0.0=npm latest（发布 2026-11-30；仓库 12-05 仍 push，属 monorepo 常态）、Ghidra 12.2、semantica 的 a71639c3b...HEAD=0c（v0.7.0...main 290c，11-30 之后静默 6 天）、addyosmani/agent-skills 0.6.19（0.6.19...main 为 0c）、better-harness 的 alpha2 仍 tag 顶（361c，11-11 之后静默 25 天）、Autopt 43c（10-23 之后静默 44 天）、Cybermes v3.5.1（main 3c、dev 2c）、REA-Prompts（末次推送 11-05）、OpenSecurity 的 2.0...main 200c（11-29 之后 0 提交）、RedEvoAgent 配套仓（末次推送 2026-01-24，arXiv 2608.27439 仍 v2）、Startlux-Decision 21c（末次推送 11-27）、HelixHarness 的 main 17c（仓库末次推送 12-03T13:34Z 落在非 main 分支，未逐分支查）、harness2 18c、SkillOpt 461c、Dream-RSI 系四仓与 MobileWorld 11c、Graph-Engineering 15c（a2de779 的 compare 仍 404）、FIBO 3c、openagentontology 复活观察线（末次推送 11-17，09706eac...HEAD=0c）、os-taxonomy 220c、ATT&CK v20.1、deepseek-recipe 与快照 identical、agent-desktop 1.4.0=latest、WeKnora v0.9.1=在产、RAGFlow v1.0.0、Xschem 3.4.7、open_pdks、nacos-plugin（末次推送 11-20，静默 16 天）。附带四线里 exa-mcp-server 3.5.1 持平；element-web 稳定版 v1.12.36 持平，v1.12.36...develop 由 161c 到 183c（领先 183、落后 29），tag 面出新预发布 v1.12.37-rc.0（2026-12-01T14:20:04Z），参考线记档不升档。
- **RETIRED 复活检查 6 线全静默**：AP2（末次推送 06-17，静默 172 天）、ACP（07-18，141 天）、openclaw-sec-skills（06-25，164 天）、HexStrikeAI（08-03，125 天）、sia（08-26，102 天）、stdf_mcp（2025-12-06，365 天），各线自末次推送次日起 0 提交；openagentontology 复活观察线维持（末次推送 11-17，静默 19 天，观察至 2027-02-15）。
- **HarnessEval-W 改判 RETIRED 2026-12-06**：末次推送 2026-09-07T12:26:31Z，main 末次提交 2026-09-02，零 tag 零 release，09-08 起 0 提交。按台账一直沿用的日历日口径静默 90 天（按整点时长计是 89 天 5 小时，整 90 天落在 12-06T12:26Z）。§一.3 的 90 天线到期且复测仍静默，上两轮登记的条件行「下轮（≥12-06）复测仍静默即判 RETIRED」兑现，§3.2 行与 §五 条件行同批改写，调研报告与裁决矩阵原位保留。
- **CyberStrikeAI 记档（不改判）**：原仓 `AIPentest/CyberStrikeAI` 12-06 复测仍 404。AIPentest 组织仍存在（2026-09-07 创建，公开仓 0 个）；同名搜索 44 条，前 5 条均 fork=false，其中 Sycun/CyberStrikeAI（2026-11-03 建仓，284 星，自述「个人维护主线，选定改动通过独立 fork 向上游贡献」）12-05 发 v1.8.4，标签序列 v1.8.1 到 v1.8.4 接着原仓的 v1.8.1。旧路径 404 而组织仍在，按接口表现属删除或转私有（改名或转移会留下重定向，旧路径不会 404）。这些事实与附录 A 第 28、29、30 条的待裁决项相关，续线是否入账由台账持有人定。
- **本机面机械比对第六次执行（只读，2026-12-06 01:30 CST）**：rea 7.0.0=latest ✅、agent-desktop 1.4.0=latest ✅、dsh rc.5=latest ✅（alpha 0.2.3-alpha.4 照旧不追）、webcrack 2.16.0=latest ✅、jadx jar 仍 0.8.0 ✅、Ghidra 12.2 在位 ✅、WeKnora 三件容器均 v0.9.1=上游最新 ✅。**一项落后：Kuna 上游 v1.1014→v1.1015（2026-12-05T15:32:18Z 发布，含 macos-arm64 包），本机 wrapper 仍绑 v1.1014，落后一版**，本批只记不升，升级与否交主会话或用户裁决。swarm-yuan 运行时 22 行不在本批范围（R157 由主会话另做）。
- **本机面机械比对第七次执行（2026-12-06，N39-5 清偿）**：本机面只动 Kuna 一件，其余组件本批未重测、不记新读数（读数仍以第六次执行为准）。**升级 1 件**：Kuna 1.1014→**1.1015**（2026-12-05T15:32:18Z 发布，12-06 查询为上游最新，非预发布、非草稿；macos-arm64 包 33,204,651 字节，tar.gz SHA256 实测 `32759d29…0d8e16`，与发布页资产 digest 一致——此前 1.1014 那一次记的是「release body 无官方 checksum」，只有本地实测锚；二进制自身 SHA256（REA evidence 记录）`f92cc09d…fa1353`。目录 kuna-v1.1015/，wrapper `REA_KUNA_COMMAND` 换绑，备份 `rea-mcp-wrapper.sh.bak.20261206-153218`，1.1014 目录保留可回退）。验收读数：`kuna --version`=1.1015；wrapper 等价环境 `rea doctor` healthy=true，kuna-installation、kuna-version、kuna-cache 三项 healthy（providerVersion 1.1015），唯一红项仍是 ida-registration（商业有意），另有 14 条 registration_environment 读数为 ok=true／unknown——各客户端登记里保存的 REA_KUNA_COMMAND 仍是 1.1014 路径，本批未重登记；`rea decompile /opt/homebrew/bin/jq 0x100001130 --provider kuna`（jq 1.8.2 arm64 Mach-O 的 `_main`）出证 evidence_format 2（provider.version 1.1015，kuna_sha256 与二进制实测一致）；`rea mcp doctor` healthy=true（274/274 工具、6 提示词）。规格 `docs/superpowers/specs/2026-12-06-n39-closeout-policies-team4.md`。
- **🔴 候选 5 条，delta 调研同轮已完成（2026-12-06 用户追加指令放行；报告在证据目录，裁决见吸收总账 L038）**：①OpenExecutive（上次锚 21d23569 之后 65c，v0.8.2 已发，其后 main 又 48c；调研收口 64c 归 17 主题组，必吸收 3 判例已落地，报告 `openexec/REPORT.md`）。②mattpocock/skills（v1.3.2 之后 42c 过线；镜像跟 tag 纪律，物化基线不动；内容主干 8 组已读，报告 `skill-packs/REPORT.md`）。③pi-harness（报告锚 e992b7fa3 之后 611c；p3 系整树退场改 p4、必吸收 0，报告 `pi-harness/REPORT.md`）。④LoopForge（登记锚 fd039e51 之后 149c，v0.4.4 已发；实测 939 文件而非 GitHub compare 的 300 封顶，必吸收 0，报告 `loopforge/REPORT.md`）。⑤shirudo（登记锚 2a560729 之后 133c，首次测得；delta 调研同轮补派）。另有一条轻量确认：ARL-Next v1.5.3 的 59 个改动文件里路径含 wih 的 0 个（文件清单级），移植件是否需要同步要读源码才能定——已源码级定谳：双 tag 递归树 31 个 wih 路径 blob SHA 全同、本地 api_extractor.py 与上游 v1.5.3 blob 逐字节一致，移植件不需同步（报告 `ledger-rest-and-audit/REPORT.md`）。
- **临线预告与口径疑点**：Qwen-Planner-Agent（Tongyi-MAI/Qwen-Planner-Agent）末次推送 2026-09-26，静默 71 天，尚未进 75–89 天临线窗；2026-12-25 到 90 天线，届时仍静默即按 §一.3 转 RETIRED。其余线离线尚远，最早的是 Dream-RSI 代码正主 google-research/dream-rsi（2027-01-06 到线）。另记一条交持有人：RedEvoAgent 配套仓 yechao-zhang/red-team-agent-skills 末次推送 2026-01-24（静默 316 天），行内判「已完结」而不是 RETIRED，是否改标待定。

### 二-13、2026-12-04 发版批点名复核批注＋发版前补查批注＋打包前第二次补查批注

- **2026-12-04 发版批点名复核批注（§一.2 触发，用户令「合入main 清理无用分支，更新并发版（更新hermes agent 及 teams的profile，swarm yuan skills 及其依赖）」；spec `2026-12-04-release-v1.0.25-overlay.md`，swarm-yuan R154）**：本批只复核用户点名的面——基线三树与 swarm-yuan 运行时 22 行（2026-12-04 00:26–00:33 CST），**零移动**：studio v0.8.36（main 领先 4c）／hermes-agent v0.23.6（main 领先 1294c）／zcode 4.0.0（main 同点）均为上游最新发布版，按 tag 口径不追；swarm-yuan R154 22 行 0 移动（探针 13 行漂移为格式假象；gstack 探针 git 通道回空，经 GitHub tags 与 releases 接口复核 tag v1.106.5.0 持平；diagram-design tags 接口第三轮回空，物化不动）。
- 🔴🟡 其余行本批未逐条复测（距 2026-12-03 晚全量复测约 4 小时）。
- 记档：gstack main +1（`3d435525a`，#5028 把模型自动升档改为默认关闭——吸收总账 P116 第 2 件的前提已变）；pi main 比 v1.8.0 多 58c、openspec main 比 v2.2.0 多 19c，走 delta 调研卡通道。
- agent teams 扩展版本随 L035 吸收批的 profile 内容变化进 v0.23.6-team.2。
- **2026-12-04 发版前补查批注（swarm-yuan R155；spec `2026-12-04-swarm-yuan-r155-runtime-refresh.md`，吸收总账 L036）**：发版核验时复查 swarm-yuan 运行时 22 行（2026-12-04 08:45–09:55 CST），R154 读数后 8 小时内五行移动——gstack **v1.107.0.0**（`3acc02fe3`，12-03T21:05Z 发，19 提交／295 文件；main 比它多 2c）、graphify **0.9.126**、claude-mem **17.2.1**、impeccable **cli-v4.13.2**、claude-code **2.1.336**（本机自动更新同版）；技能进 **v2.107.0**。
- **裁决计数 1 吸收／0 收缩／6 等效印证／4 记档待定／9 不吸收**（成色 语义1/机制1/效力1）：吸收项＝gstack #5045／#5048 临时文件纪律（`references/security-spec.md` §2.8、六处脚本由 `$$` 拼路径改为 `mktemp`、`tests/test-r118-gate-hardening.sh` 第 17 条断言经变异探针验证）；记档待定进吸收总账 P119–P122。
- 基线三树同批复测持平（hermes-agent releases/latest 仍 v0.23.6，main 领先 1470c 未发版）；pi main 比 v1.8.0 多 319c（R154 记 58c）。
- 同批发现 `team/` 分发副本与宿主已装副本双向漂移（逐文件比对 856 个内容不同），其中 prompt-injection-guard、ccswitch-codex-provider-management、kanban-crash-recovery 三件技能本批改取宿主正文，其余留专门的同步批。
- **2026-12-04 打包前第二次补查批注（swarm-yuan R156；spec `2026-12-04-swarm-yuan-r156-runtime-refresh.md`，吸收总账 L037）**：R155 读数 2 小时 45 分钟后复测 22 行（2026-12-04 11:30–11:50），两行进位——claude-mem 17.2.1→**17.2.2**（npm 2026-12-04T02:44:38Z＝GitHub 标签 v17.2.2，16 提交／86 文件）／codex-cli rust-v0.173.0→**rust-v0.174.0**（release 2026-12-04T02:05:06Z＝npm latest，484 提交）；零移动 18 行、物化 2 行不动。
- **吸收 0；等效印证 5／记档待定 2／不吸收 27**（成色 0/0/0，默认行为变更：无）：同向五条＝写入围栏坐标先解析符号链接（`vendor/hermes-agent/agent/file_safety.py:75-79,110-117,143-147`）、只读限制跨续接保留（补丁 766）、非交互入口遵守审批（补丁 763、765）、离线档取回即算 sha256、源缺席不猜数（`AGENTS.md:63`）；记档待定进吸收总账 P123（CI 动作钉提交哈希）、P124（第三方包签名验证）。
- 技能进 **v2.107.1**（修订号，先例 v2.100.2）。

### 二-12、2026-12-03 晚第六轮增量复测（同日点名触发，闭环锚复核+欠账收口）

- **判级 🔴 0 条 / 🟡 7 条维持 / 🟢 其余全部维持——本轮零判级变化，零升级动作，零派卡**。
- **上轮闭环 5 线锚点复核全过（无复活）**：OpenExecutive v0.8.1 不变（compare 21d23569...HEAD=**1c**，15:15 push，微量不过线）；x402 compare 870953db...HEAD=**0**；addyosmani 0.6.19 不变（compare 0.6.19...main=**0**）；semantica compare a71639c3b...HEAD=**0**（11-30 后静默）；Cybermes compare v3.5.1...HEAD=**3c**（上轮 2c→3c 微量，不过线）。
- **🟡 面复核 tag 全部不变**：mattpocock/skills 累计 **19c**（上轮 18c + 本轮窗内 1c，仍不过 20c 线，v1.3.2 不变）；pi v1.8.0（14:57 push）；ARL-Next v1.5.2；AgentENV v0.2.6（09:31 push）；A2A v1.1.0-rc（12-01 push）；xschem（00:30 push）；open_pdks（12:52 push）。
- **欠账收口 2 条（上轮登记「下轮查增量内容」兑现）**：**commerce-agents**——11-24 push 后 since 窗口 **0 commits**，push 内容=文档类（最新 commit "building commerce agents using claude"），量小定性 🟢 收口，复活观察解除；**OpenSecurity**——11-28 push 后 **0 commits**，🟢 维持。
- **RETIRED 复活检查 6 线全静默无复活**：AP2（06-17，169 天）、ACP（07-18，138 天）、openclaw-sec-skills（06-25，161 天）、HexStrikeAI（08-03，122 天）、stdf_mcp（2025-12-06，362 天）、openagentontology（11-17，compare 09706eac...HEAD=0，观察线维持至 2027-02-15）。
- **HarnessEval-W 临线确认**：末 push 09-07，静默 **87 天**，12-06 到线（还差 3 天）——维持临线标注，不提前退役；下轮（≥12-06）复测仍静默即判 RETIRED。
- **新登记 4 线首轮复查**：shirudo（15:04 push，tag 仍 test-kernel-* 老式）、LoopForge（14:59 push，tag v0.4.3）、nacos-plugin（11-20 push 13 天静默）、Sage（13:15 push，compare 59ee855b...main=**1c** 微量）——全部 🟢 观察线维持。
- **本机面机械比对第五次执行（勘误 #9/#15/#16 纪律）**：rea **7.0.0**=latest ✅、agent-desktop **1.4.0**=latest ✅、dsh **rc.5**=latest ✅（alpha 0.2.3-alpha.3 照旧轻跟）、webcrack **2.16.0**=latest ✅、Kuna wrapper=**1.1014** ✅、jadx jar SHA=**0.8.0 官方锚一致** ✅、Ghidra **12.2** 在位 ✅、lh-harness PyPI **0.1.8** ✅、WeKnora 在产 **v0.9.0**（上游 v0.9.1 待用户裁决，状态不变）——**零静默升级、零升级动作**。
- **2026-12-03 晚点名刷新批注（§一.2 触发，用户令「更新升级组件台账到最新版，分析期间的差异并吸收完善」＋追加「包括 swarm yuan skill 吸收借鉴和依赖的各种第三方运行时及 skill」；spec `2026-12-03-tech-ledger-refresh-delta-absorption.md`，吸收总账 L035）**：🔴🟡 全量复测（2026-12-03 20:38–21:20 CST）+RETIRED 复活检查。
- **基线**：studio v0.8.35→**v0.8.36**（12-03T02:16Z 发，aa99fd8ca，4 提交/70 文件 +1705/−237；补丁面 042/664 重锚、766 新增 v0.8.36 语义适配——上游新增「全局模式＋已续接＋带模型/推理档」非 ask 会话也走 app-server 的分支档位取 `approvalRequired?'plan':'yolo'` 而本仓不设该字段，四挡（build/guarded/plan）会话续接会被降成 yolo，适配为排除法守卫让四挡非 yolo 留在直连路径、0 退役；clean+inject 523/523 零失败幂等二连；入库子树 3312d3a0＝`v0.8.36^{tree}`）；hermes-agent v0.23.6 持平（main 403e21026 属 canary 流不追）；zcode 4.0.0 @a4b44451 持平（安装版 4.1.2 源码未发布）。
- npm 面：exa-mcp-server 3.5.1、semantica 钉 v0.7.0（main 290c 未发版）、pua 钉 e6e6cd2 不动。
- **五条 delta 线**：四张上半日卡（13:53 宿主 loadavg 161–180 整波 `managed_worker_failed`）＋addyosmani 新触发线，由编排会话子代理接手（卡面条款不变），五线全部收口——**pi-harness** 486 行（v1.7.0→e992b7fa3 精确 1370c，克隆内 rev-list 复现；上游 v1.8.0 12-03T12:41Z 发、其后 main 高速推进 +43c/2h；子代理收尾逐锚自检被用量配额 1308 打断，编排会话当晚机械补齐全量逐锚复核（五报告 303 锚点全部行界内、0 失败，脚本 `~/.hermes/shared/research/20261203-tech-ledger-refresh/verify-anchors.py` 可重跑））、**OpenExecutive** 410 行（42/57/99 三段复跑精确，报告后 +1 21d2356916）、**Sage** 368 行（30c/95c 精确，报告后 +1 d9d7138c5f；RSI 引擎 13 文件与「候选不激活」边界 blob 级零触碰）、**x402** 497 行（80c 零漂移；spec core 冻结延续 0c）、**addyosmani** 224 行（91c/52c/tip 三数零漂移；零新技能零破窗）。
- 四件核验五线全过；**裁决计数 21 吸收/0 收缩/13 等效印证/37 记档待定/36 不吸收**（成色 语义8/机制9/效力4）。
- **必吸收 21 项全落地**：pi 5 项→permission-semantics 三条→六条（默认拒绝/类级扣减/判定写入同一决定＋用例四-六）、defensive-patterns 吊销关在途链路第二节＋恢复不提权补三条、kanban-crash-recovery 1.3.0 第 4-7 条；OpenExec 5 项→prompt-injection-guard 1.5.0 §11 读后放行五判据、ccswitch-codex-provider-management 1.2.0 敏感数据卫生四条、cybernetics-dual-lens 1.6.0 判例节五执行判据六条＋decision-tiers.yaml v1.3 并列注记（tie_note）、kanban-crash-recovery 1.2.0 在途对账三步＋triage-orch「已结束≠已成功」、delta-research-dispatch 1.2.0 盘点以目标树为准三查（判定题：11-29 报告两处「加删对」结论被推翻——#1027 随 v0.8.1 notes 登出但树里没有、#1102 又原样取回）；Sage 4 项→RSI 规格新增「八、Sage 12-03 增量外部锚回填」（SPEC_REBIND 重绑，R7/R11/R12）；x402 5 项→宿主 STANDARDS-MATRIX（S1 版本注记 npm/go v2.33.0+py 2.30.0＋主干 6c 未发版、条款修订续、资产 43 发版态/46 主干、builder-code 注记、新增 exact 多收款方拆分条款行（客户端同意要求降级——集群接入须付款前钩子逐腿校验）、安全公告门禁上调 2.33.0/2.30.0/v2.33.0 并记未发版缺口与 legacy v1 参数化路由绕过未发版）；addyosmani 1 项→宿主 skill-frontmatter-batch-editing 1.1.0 description 触发正负例回归（该技能仓内无副本、宿主即正本）。
- **两条待用户裁决**：OpenExec O7'' 新依赖发布冷却 5 天（与「刷新到最新版」相抵）、x402 exact 拆分登记 EVENTS 48h 评估（破「三轮只进矩阵」先例）；记档 37 项进吸收总账表二 P105–P118。
- **勘误**：addyosmani 报告头卡号 <card-id> 与「调研员 worker-researcher」不实——该线无板卡、系编排会话直派子代理。
- 四张卡（<card-id>）带报告路径关单 done。
- **🟡🟢 面复核**：mattpocock v1.3.2...main 25→27c（tag 顶不动）、DeepInfer main +3c/nv-dev 29c、element-web develop 144→161c（stable v1.12.36 持平）、AgentENV v0.2.6 后 33c、SkillOpt 459→461c、semantica 290c、OpenSecurity 200c、A2A 108c、os-taxonomy 220c、ARL-Next 4c、lh-harness 12c、HelixHarness 17c、harness2 18c、Autopt 43c、Cybermes 3c/2c、better-harness 361c 持平。
- **RETIRED 零复活**：AP2 169/ACP 138/openclaw-sec 161/HexStrikeAI 122/sia 99 天；openagentontology 11-17 后零 push；HarnessEval-W 静默 87 天（12-06 到线）；CyberStrikeAI 仍 404。
- **本机面（双 npm prefix 订正）**：12-02 读数取自 /opt/homebrew 副本，PATH 实际解析的 /usr/local 副本 openspec 更旧（1.16.0）——openspec 两副本 1.16.0/2.2.0→**2.3.0**、codex-security（真身 `@openai/codex-security`；裸名是 0.0.2 抢注包）0.11.0→**0.12.1**（门禁同参数 flag 面核验通过）、ocr 两副本→**1.14.8**（主包 optionalDependencies 平台包 `@alibaba-group/ocr-darwin-arm64` 慢网下被静默跳过致主包二进制为损坏占位 SIGKILL，tarball 直装平台包后双副本恢复；该平台包 registry 元数据 404 而 tarball 在位）；rea-agents 7.0.0/ruflo 3.82.0/comet 0.5.8/codex 0.173.0/graphify 0.9.125/gitnexus 1.6.12/DSH 0.2.2-rc.5/Ghidra 12.2 持平；claude-code 本机 2.1.335＝npm latest。
- 备份与回滚命令 `~/.backup/zcode-tools-20261203/`。
- **swarm-yuan R153**：7 行进位（ocr v1.14.8/openspec v2.3.0/codex-security npm-v0.12.1/impeccable cli-v4.13.1/pi v1.8.0/claude-code v2.1.335/gstack v1.106.5.0）、技能 v2.106.0、security-spec 新增 §2.7 凭据不进命令行参数（gstack #5006，curl 8.7.1 实测）、预算例外第 38 次 624640→628736。
- **驾驶舱** 0.8.36-studio.1 声明前进、包不重发（整体源码包仍 1.0.24-overlay）。
- 存量告警：FACT_SCRIPT_LOC 10080≠实测 10083（main 同值，warn-only，非本批引入）。

### 二-11、2026-12-03 点名触发复测+本机组件升级（用户令「更新组件及台账清单到最新版」）

- **判级 🔴 5 条**：**OpenExecutive v0.7.7→v0.8.1**（锚 e22e9b23…HEAD **ahead_by=182**，跨 v0.8.0/v0.8.1 两个 minor，12-03T04:14 仍 push——本轮最大增量）；**x402 +78c**（锚 e35bf884…HEAD，12-03T11:51 仍 push）；**addyosmani/agent-skills 0.6.17→0.6.19**（tag 两版落袋 + compare 0.6.17...main **91c**，双命中，12-03T05:46 仍 push）；**semantica 累计 34c**（锚 1e14db0af…HEAD 过 20c 累计线，本轮 +14c，tag v0.7.0 未动，11-30 push）；**REA 7.0.0**（11-30 发布跨 major——**本机已被静默升级到 7.0.0**，勘误 #16；复测当日补验证：doctor 全绿 274/274 工具、kuna 反编译端到端 evidence_format 2 出证、skill 副本 4 处刷新、zcode/dsh/kiro registration 刷新，见 §4.8）。
- **判级 🟡 8 条**：mattpocock/skills **18c** since 11-22（未过 20c，v1.3.2 不变，12-03 仍 push）；**pi v1.8.0**（基线 v1.6.0，tag 跨两 minor，无在役依赖，12-03 仍 push）；**ARL-Next v1.5.2**（11-28 发版，基线 v1.5.1）；**AgentENV v0.2.6**（基线 v0.2.5，12-03 仍 push，论文型）；A2A v1.1.0-rc 维持（12-01 push）；xschem 3.4.7 维持（12-03 仍 push）；open_pdks 维持（12-03 仍 push）；**agent-desktop 上游 1.4.0**（12-01 发版——本机 1.3.1 落后，**当日升级**，见 §4.9）。
- **判级 🟢 收敛/同步 12 条**：better-harness（11-11 后静默 22 天，降档收敛，alpha2 维持）；Cybermes v3.5.1...HEAD 仅 3c（12-02 push）；Autopt（10-23 后死水维持）；DSH latest=next=0.2.2-rc.5=本机（alpha 0.2.3-alpha.3 通道照旧）；commerce-agents（11-24 有 push，打破 09-05 后零增——量小未盘内容，登记下轮查）；OpenSecurity（11-28 push，量小同上）；lh-harness PyPI 0.1.8 不变；RAGFlow v1.0.0 不变（12-03 仍 push 不跟进）；Ghidra 12.2=上游最新；**WeKnora 上游 v0.9.1**（11-24 发版，本机在产 5 容器仍 v0.9.0=**落后一版**，升级走生产变更流程交用户裁决）；CodeScan-Artex/REA-Prompts 零漂移；HarnessEval-W（09-07 起 87 天，**逼近 90 天退役线，12-06 到线**）。
- **RETIRED 复活检查 6 线：全静默无复活**——AP2（06-17，169 天）、ACP（07-18，138 天）、openclaw-sec-skills（06-25，161 天）、HexStrikeAI（08-03，122 天）、stdf_mcp（2025-12-06，362 天）、openagentontology（11-17 后 16 天无新 push，compare 09706eac...HEAD=0，观察线维持至 2027-02-15）。
- **CyberStrikeAI 原仓 404（勘误 #17）**：AIPentest/CyberStrikeAI 已不存在（repo 删除或转移），搜索同名多为 fork 群。调研线 11-13 已收口（T2 卡 done），本条完结登记：源码深读产物原位保留，上游轴终止。
- **jadx-headless-mcp 暂缓解除→当日升级 0.8.0**：REA 7.0 doctor remediation 明确官方锚=jadx-headless-mcp **0.8.0**（SHA256 4b9a01c2…372，下载实测一致）——上轮「待 REA 侧锚点跟进」触发条件兑现（见 §九-8）。
- **本机部署组件版本面机械比对+升级（勘误 #9/#12/#15 纪律第四次执行）**：`npm view`/`gh releases` × 本机实测。**升级 3 件**：agent-desktop 1.3.1→**1.4.0**（12-01 发版；sandbox breaking=guest agent 替代 SSH，status/sandbox 冒烟 ok）、Kuna 1.1004→**1.1014**（12-03 当日最新；tar.gz SHA256 实测 f1c7da24…60595 记锚；wrapper 换绑；REA+kuna 反编译端到端 ARM64 ELF 出证 evidence_format 2）、jadx-headless-mcp 0.7.1→**0.8.0**（官方锚兑现）；**被动升级补验 1 件**：rea-agents **7.0.0**（11-30 发布，本机静默升级，勘误 #16）；**不变 1 件**：DSH rc.5=latest；**在产待裁决 1 件**：WeKnora v0.9.0 vs 上游 v0.9.1。
- **新线登记 3 条（11-22 后调研目录全面性扫描，引用≥3 过噪声）**：**shirudo**（shirudo-dev/shirudo，eBPF 安全平台，2680 星，12-03 仍 push；基线锚 HEAD 2a560729+v1.0.1，20261126-shirudo-ebpf/ 55 引用）→ §3.1；**LoopForge**（Tencent/LoopForge，6241 星，tag v0.4.3，12-03 仍 push；基线锚 fd039e51，20261128-loopforge-selfhost-article/ 12 引用）→ §3.6；**nacos-plugin**（nacos-group/nacos-plugin，284 星，11-20 push；本地 clone+lab 实测，20261202-nacos-agent-plugin/ 99 引用）→ §3.8 新域。EDA 三引用（Jacquard/XiangShan/iEDA 各 2 次）噪声级不登。
- **ATT&CK v20.1**（11-05 STIX 补丁版发布，基线 v20.0）：坐标系补丁增量，落点 security-tool-landscape-tracking 刷新登记为欠账（低优先）。
- **2026-12-03 裁决执行批注（用户对含「4 条🔴候选未派卡」的清单明令「完成未做及挂账」，spec `2026-12-03-pending-closeout-batch.md` P8/D1 放行；swarm 看板、执行人 worker-researcher，先例=11-29 裁决执行批注）**：4 条🔴候选派卡前当场复测（2026-12-03 13:15–13:33 CST，gh api/npm/PyPI），随后全数派 delta 调研卡，卡面均条款化「仓内文件只出建议不改正本，由派卡会话收口时统一落」（11-29 教训入卡面）：pi-harness **<card-id>**（基线=11-29 报告窗口终点 tag v1.7.0；v1.7.0...main 1034→**1249c**，apps/ 六棵——新增 p4 与 p3-windows 两棵，p4 668c／chord 320c 为两大主题）、OpenExecutive **<card-id>**（基线=11-29 报告头 85e2fd78，即该报告 §11 自荐的下轮锚；85e2fd78...v0.8.1=42c＋v0.8.1...main=57c 合计 99c；台账口径 v0.8.1...main 19→57c，v0.8.0...v0.8.1=81c 中 39c 属 11-29 已读段；卡面专节=Chrome policy 加删对回摆 #1102 与主/旁聊加删对 #1083/#1086/#1090）、Sage **<card-id>**（基线=11-29 报告头 33c48de502；其后 +30c，v2.2.0...main 65→95c；主线=memory 插件与按需工具发现两线）、x402 **<card-id>**（基线=11-22 报告头 e35bf884；报告头后 main **75c**；npm @x402/core 2.32.0→**2.33.0**（12-01 发）／PyPI 2.29.0→**2.30.0**（12-02 上传，同一发版提交 60d769393d）；窗口内无新安全公告但有一批无公告安全修复，builder-code 为新主题；矩阵落点=宿主 `~/.hermes/shared/domain-knowledge/pay/agentpay/STANDARDS-MATRIX.md`）。
- 四卡建卡即被调度器接走（首卡 13:50 running），随后 13:53 宿主 loadavg 161–180（>150 尖峰，叠加 hermes-agent 升级换 venv 进程）整波环境死亡——四卡同因 `managed worker lost: managed_worker_failed` 各 1 次转 **blocked** 安全停车（failure_limit=6 未破，卡面与落盘 workspace 完好在位）；按 `delta-research-dispatch` 程序「环境波死亡勿烧轮次硬闯、重派金丝雀先行」，本轮未重派，重派裁决留编排会话（unblock 即可重放）。
- **P9 复核三件同批**：RedEvoAgent 配套仓名已登记＝**yechao-zhang/red-team-agent-skills**（10-23 融合裁定 §一 在档；12-03 复测 pushed_at=2026-01-24、零 tag 零 release，11-23「main 零 push」维持；arXiv 2608.27439 仍 v2 无 v3）；Dream-RSI 正主锚定（12-03）＝论文/项目页仓 **zhengkid/Dream-RSI**（pushed_at=2026-10-23，其 README Release plan 表明代码已开源）＋**代码正主 google-research/dream-rsi**（2026-10-06 建仓开源、末 push 10-08、3 提交、零 tag 零 release）；arXiv 2609.14858 已出 **v2**（10-06，09-23 机制报告时点只有 v1）；CyberStrikeAI 上游 12-03 13:51 CST 复测 repos/tags/releases/compare 四接口仍 404（同名搜索结果仍均非 fork 无关仓）。

### 二-10、2026-12-02 点名刷新批注

- **2026-12-02 点名刷新批注（§一.2 触发，用户令「更新台账中的所有清单组件到最新版，然后完成全功能回归测试，最后发版及发布」，spec `2026-12-02-tech-ledger-latest-compat`）**：基线三树＝**studio v0.8.35 本批升级**（1692c0a1d，12-02 发，16c/164f +12,931/−865，含 v0.8.33/v0.8.34；入库树对象标识与上游 tag 树相同；016/042 两枚重锚——042 版本锚进位、016 auth.ts 因上游 purpose/interactiveLogin 面重生成）／**agent v0.23.6 本批升级**（a6d60eda2a，12-02 发，**2545c/4998f +165,466/−103,936 本仓换血史上最大单版差量**；上游把 tools/ 大批迁入 agent/subagents/、approval/ 并 shim 化旧路径，agent 面重锚批 47 枚，逐枚判型见 spec）／zcode 4.0.0 @a4b44451 持平（main 同点）。
- npm 面：exa-mcp-server 3.5.1 持平、semantica 钉 v0.7.0 不动、pua 钉 e6e6cd2 不动。
- 🔴 4 条原线：semantica 290c 持平（趋缓观察）、better-harness 361c 持平、CyberStrikeAI 上游仍 404（12-02 复测）。
- **新判🔴候选 4 条（只记档交用户裁决，本批未派卡——派卡须放行，问询未获答复按保守侧执行）**：pi-harness（v1.7.0 后 main 28→1034c，apps/ 整树高速演进）、OpenExecutive（新发 v0.8.1，v0.8.0...v0.8.1=81c，11-29 delta 基线过期）、Sage（v2.2.0 后 65→95c，delta 后又 +30c）、x402（11-22 报告头后 61→75c 未读）。
- 🟡 面复核持平：Autopt 43c／Cybermes 3c+2c／OpenSecurity 200c／DeepInfer nv-dev 29c／HelixHarness 17c／harness2 18c／AgentENV v0.2.6／MobileWorld 11c／Graph-Engineering 15c／SkillOpt 459c／os-taxonomy 220c／ARL-Next v1.5.2 后 4c／lh-harness 12c／mattpocock 25c（镜像跟 tag 不动）；A2A 103→108c（稳定/RC 口径不变）；element-web stable v1.12.36 持平、develop 106→144c（参考线）。
- **RETIRED 零复活**：AP2 168／ACP 137／openclaw-sec 160／HexStrikeAI 121／sia 98 天；openagentontology 11-17 后零新 push。
- 临线：HarnessEval-W 静默 86 天，观察至 12-06。
- **本机面**：rea-agents 6.10.1→**7.0.0 跨 major 本批升级**（能力盘点 §4.8；3 breaking 均为 detail 选择器语义，接线不变）／ruflo 3.80.12→3.82.0／graphify 0.9.123→0.9.125（uv 镜像索引滞后，经官方源安装）／codex 0.172.0→0.173.0／comet 0.5.7→0.5.8／claude-mem 插件 17.0.2→17.2.0（市场副本增量配方，缓存目录再现缺失已修复；bun 依赖安装超时挂账）／claude-code 本机自动更新 2.1.334＝npm latest；openspec 2.2.0（npm registry 裸名 `latest` 显示 0.0.0 为占位包，scoped 名 @fission-ai/openspec 实际 2.2.0 持平）／Ghidra 12.2／DSH 0.2.2-rc.5 持平。
- swarm-yuan 运行时注册表同批 R152 刷新（10 行进位、技能进位 v2.105.0）。

### 二-9、2026-11-29 点名刷新批注＋裁决执行批注＋收口批注＋后续批

- **2026-11-29 点名刷新批注（§一.2 触发，用户令「更新台账中的组件版本到最新版」＋追加「AIStudio 及 swarm-yuan skill 等依赖或调研的第三方组件或技能、工具的版本也同步更新」，spec `2026-11-29-tech-ledger-latest-compat`）**：基线三树＝**studio v0.8.32 本批升级**（f57b784f7，13c/62f +1070/−569，含 v0.8.31；4 枚补丁上下文重锚、0 退役，clean+inject 519/519 零失败幂等二连；入库树对象标识与上游 tag 树相同）／agent v0.23.5 持平（v0.23.6 只有 `rc.1-v0.23.6` 与 `abandoned-rc.1-v0.23.6` 两个预发布 tag；main 领先 403→409c，同日两次实测，canary 流持续推送，不追）／**zcode 4.0.0 @a4b44451 持平**（main 与钉版同提交）。
- 本机常驻实测：rea-agents 6.10.1＝npm latest、DSH 0.2.2-rc.5＝latest/next（alpha 通道进 0.2.3-alpha.3，不追）、Ghidra 12.2，三项持平。
- 🔴 4 条原线：semantica 276→**290c**（v0.7.0 仍未发版，末 push 11-28）、OpenExecutive v0.7.7→**v0.8.0 跨 minor**（11-27 发；v0.8.0...main 39c，30319d9...main 497c；末 push 11-29）、better-harness 361c 持平、pi-harness tag 顶 v1.6.0→**v1.7.0**（v1.7.0...main 28c）。
- mattpocock v1.3.2 仍 tag 顶、基线后 9→**19c**（镜像按 tag 纪律不动）。
- 🔴 候选 9 条复核：addyosmani 0.6.17→**0.6.18**（11-24 发，39c/57 文件）、SkillOpt 429→**456c**、Sage v2.2.0 后 48→**64c**、ARL-Next v1.5.1→**v1.5.2**（11-25 发）、OpenSecurity 200c 持平、os-taxonomy 214→**215c**（末 push 11-29）、DeepInfer nv-dev 29c 持平、element-web stable v1.12.35→**v1.12.36**（11-24 发；v1.12.36...develop 106c，参考线）、CyberStrikeAI **上游仓不可达**（`AIPentest/CyberStrikeAI` 四接口均 404，同名搜索结果均非 fork、AIPentest 组织下无该仓——疑删除或转私有，原因未知；增量跟进与升档候选暂停，已落成果不受影响）。
- 🟡 面：Cybermes v3.5.1 后 main 3c／dev 2c、Autopt 43c 静默 37 天、AgentENV tag 顶 v0.2.5→**v0.2.6**（论文型不派卡）、x402 npm 2.32.0／PyPI 2.29.0 持平但 e35bf884 后 main **61c**（11-22 delta 报告头之后的新增，未读）、A2A v1.0.1 累计 99→103c（tag 面仍 v1.1.0-rc）、HelixHarness 16→17c、harness2 18c、lh-harness PyPI 0.1.8 持平、MobileWorld 10-23 后 11c（末 push 11-25）。
- **RETIRED 复核零复活**：AP2 165 天／ACP 134／openclaw-sec-skills 157／HexStrikeAI 118／sia 95；Startlux 主仓 11-27 有 push（v1.1.0...main 21c），决策退役不改判。
- 临线观察：HarnessEval-W 静默 83 天，观察至 12-06。
- 其余持平：FIBO 3c、openagentontology 8c（复活观察，零新 push）、commerce-agents main 零新增、Qwen-Planner-Agent 零新增（末 push 09-26）、ModularRSI 零新增（末 push 10-19）、deepseek-recipe origin/main=935817c、ATT&CK v20.1 仍为 `mitre-attack/attack-stix-data` tag 顶（上游 CHANGELOG 已迁址 attack-data-model 站点）。
- **勘误三条**：行名「REAP」实为 `JoasASantos/REA-Prompts`（末 push 11-05）；lh-harness 仓名为 `AMAP-ML/LongHorizon-Harness`；deepseek-recipe 仓名 `deepseek-ai/deepseek-recipe`。
- **依赖钉版面**：exa-mcp-server 3.4.3→**3.5.1**（npm latest；本批升级，`runtime/exa` 正本＋补丁 396，stdio 初始化握手实测自报 3.5.1；两版 bin、engines、依赖清单、mcp.json 与打包文件清单全同）、semantica 钉 v0.7.0 不动、pua 钉 e6e6cd2＝上游 main 头（v3.5.1）不动。
- **范围延伸（用户追加指令）**：swarm-yuan 运行时注册表 22 行同批刷新（R151，`skills/swarm-yuan/docs/research/R151-runtime-refresh.md`）；14 棵参照树缓存的快照记在该轮文档「宿主克隆面」。
- **未复核 1 条**：RedEvoAgent（arXiv 与配套仓名均未登记）；Dream-RSI 同名仓多个，正主未锚定，同样未复核。
- **2026-11-29 裁决执行批注（同日，用户对三问答复「推送，要升级，要」）**：addyosmani/agent-skills <card-id>（0.6.17→0.6.18；**基线订正**：11-17、11-22 两轮 delta 已做到 0.6.17 却未回写本表，行基线由 0.6.13 改 0.6.17）／microsoft/SkillOpt <card-id>（v0.2.0→main 456c）／Sage <card-id>（v2.2.0→main 64c）／ARL-Next <card-id>（卡内先定位移植基线提交，再给 wih 引擎差量与移植件同步清单）／OpenSecurity <card-id>（2.0→main 200c）／os-taxonomy <card-id>（<private-domain> 技能数据面复核并入卡内）／DeepInfer <card-id>（nv-dev 29c；调研未收口的欠账并入，验收要求写 VERDICT.md）／element-web <card-id>（v1.12.35→v1.12.36，148c；挂载面依赖核验）。
- **CyberStrikeAI 不派**（上游仓不可达）。
- 收口后按 `delta-research-dispatch` 程序做独立核验与台账联动（行改「delta 已完成」并降 🟡）。
- ②**本机六个落后工具已升级**：openspec 1.16.0→2.2.0（本机 `~/lab` 下无 OpenSpec 项目，无需逐项目 `openspec update`）／comet 0.5.1→0.5.7／codex-security 0.8.3→0.11.0（swarm-yuan 用的 scan 参数在新版干跑通过）／ruflo 3.72.2→3.80.12／graphify 0.9.92→0.9.123（uv 工具；随包技能副本同步刷新，旧版由工具自存为 SKILL.md.bak）／claude-mem：Claude Code 插件此前登记 16.0.0 但安装目录缺失（自动更新器 11-24 升级失败留下的半成品），本日更新到 **17.0.2**，依赖与安装标记在位；npm 全局的 15.11.0 是未被使用的残留，未动。
- 升级前的数据与配置备份在 `~/.backup/zcode-tools-20261129/`。
- **2026-11-29 收口批注（第一批 5 张卡，用户令「一起，完成所有」；规格 `2026-11-29-ledger-delta-closeout`）**：四件核验（报告存在且超过 100 行、头部含 compare 精确提交数、三档建议节、基线过期清单引用真实节）逐卡通过——addyosmani/agent-skills 208 行、Sage 174 行、os-taxonomy 216 行、DeepInfer 203 行、element-web 180 行；四行改「delta 已完成」并降 🟡（element-web 无独立行，记于此：**必吸收 0 项**，十项挂载契约在 v1.12.36 与 develop 全部存续、五枚补丁原样有效，matrix-js-sdk 钉版与 element-web 45.2.0 无冲突）。
- **补派 2 张**：OpenExecutive（<card-id>，11-22 报告头 e22e9b23→v0.8.0，44c；其后 39c 另列）、pi-harness（<card-id>，v1.5.0→v1.7.0，1659c）；连同 SkillOpt、ARL-Next、OpenSecurity 共 5 张在途。
- **环境事实**：主机负载一度 29–36（10 核）叠加模型账户级限速（错误码 1302），worker 以限速重排队、以「属主无响应」崩溃后耗尽重试，3 张一度被置 blocked，负载回落后重放；worker 沙箱读不了外置盘（三通道 EPERM），外置盘上的基线文档须在卡内写兜底。

- **2026-11-29 收口批注（第二批：ARL-Next、SkillOpt、OpenSecurity 三张已核验；OpenExecutive、pi-harness 在途）**：ARL-Next 报告 190 行、SkillOpt 689 行、OpenSecurity 182 行，四件核验逐卡通过（脚本 D 项报的「§7」「§3.1」是报告内部交叉引用，人工复核通过）。
- 三行改「delta 已完成」并降 🟡。
- ARL-Next 必吸收 2 项落仓内正本（wih 引擎同步上游 v1.5.2 的 wih 差量，先测试后实现）；SkillOpt 必吸收 6 项（机制级 3 项作 RSI 改进计划第七节的外部锚；密钥后缀脱敏补进 CLI 契约库的两份实现；取首个可解码 JSON 与反馈整词匹配两项记档待定）；OpenSecurity 必吸收 0 项、必动作 1 项已落（协议层零漂移写入行内，不再派同步卡）。
- **OpenExecutive**（报告 334 行，四件核验通过；行改「delta 已完成」并降 🟡）：必吸收 4 项落仓内正本，四个技能各升一个次版本；上一轮吸收卡直接改在宿主的五个技能（claim-check、long-session-hygiene、cybernetics-dual-lens、acceptance-evidence-orch、worker-completion-independence-verification）已回灌仓内正本，仓与宿主逐字一致（仓规第 15 条：先改正本）。
- **pi-harness**（报告 198 行，四件核验通过；行改「delta 已完成」并降 🟡）：必吸收 3 项，两项新文件落 `_shared`（permission-semantics、defensive-patterns）、一节落 kanban-crash-recovery 1.1.0，`shared-rules-reference` 索引同步（顺带补登记 constraint-policy）；邀请链接五件套派 <private-domain> 卡 <card-id>；基线三锚（外置盘）本轮实测可读未触发 EPERM 兜底；核验脚本对「A:3（§0 包清单）」报假阴性——「9 个 workspace」清单原文在基线 A（pi-deep-dive.md）第 3 行头部块，行号引用非节号，人工复核通过。
- 10/10 收口。
- **2026-11-29 后续批（用户对三项建议答复「按建议完成」；规格 `2026-11-29-arl-s3-deepinfer-landing`；吸收总账 L028，L027 的接续轮）**：①ARL-Next 可选项 S3 静态接口候选提取落地——`wih-secret-hunter` 1.2.0，新模块与上游同版原样移植，规则 `api_endpoint` 默认关闭，守门 26 例（实现前 8 败 16 错，实现后全过；四个变异探针全被抓住；规则关闭时新旧引擎 300 样本零差异），本机端到端证明不向候选接口发请求；同批补记上午漏记的内置四规则说明书。
- ②DeepInfer 必吸收 5 项补进归档技能副本（技能不恢复，见 §七.24）。
- ③决策分层规则「理由冲突消解」以提案卡 <card-id> 递给 platform-ontology-curator（在役副本 `~/.hermes/shared/decision-tiers.yaml` 与仓内 `team/shared/decision-tiers.yaml` 当前逐字节一致；本批不改该文件）。

### 二-8、2026-11-23 点名刷新批注＋ZCode 4.0.0 同步批注

- **2026-11-23 点名刷新批注（§一.2 触发，用户令「更新台账到最新版并完成兼容升级」，spec `2026-11-23-tech-ledger-latest-compat`）**：基线三树=**studio v0.8.30 本批升级**（8a51d1bcf，16c/117f，5 补丁适配 510/510 重放零失败幂等二连）／agent v0.23.3 持平（最新稳定，canary 不追）／**zcode 3.18.2 @fec97590 持平**（公开 main 与 Release 均停 3.18.2；本机安装版 3.19.1 为另账快照事实——catalog-check 7869 键一致，公开源码未发布不冒充基线；宿主 RPC 复制面同批同步 fec97590，旧 pin 872ad96 清偿）。
- 本机常驻实测：**rea-agents 6.10.1**（npm latest 11-20 发，`rea --version`＋`npm ls -g` 双通道一致，已对齐；6.9→6.10 能力差异盘点挂下轮）、**DSH 0.2.2-rc.5**（=latest/next 已对齐；alpha 0.2.3-alpha.2 不追）、Ghidra 12.2 持平。
- 🔴 4 条原线维持：semantica **276c**（v0.7.0 未发版）、OpenExecutive **v0.7.7**（11-18 发；v0.7.3...main 144c、30319d9...main 414c；org 改名 SenteLabsAI→ForeactLabs 重定向；delta 重跑待裁决）、better-harness 361c、pi-harness **v1.6.0 跨 minor**（11-20 发；v1.5.0...main 809c）。
- mattpocock 5→9c 降 🟡。
- **判级建议升 🔴 9 条（交用户裁决，本批只记档不派卡）**：addyosmani 0.6.13→**0.6.17**（11-18 发；基线后 164c，复活成势）、SkillOpt v0.2.0...main **429c**、Sage v2.2.0...main 48c（11 月以来 135c）、ARL-Next **v1.5.1 跨 minor**（11-21 发；v1.4.3 锚后 90c，本机移植件需复核）、OpenSecurity 2.0...main **200c**（本轮补测精确 compare 暴露，此前轮未跑）、os-taxonomy **214c**（**勘误：非本地快照，公开仓 withmarbleapp/os-taxonomy**，本地技能 manifest 字节哈希锚 fc060c4）、DeepInfer 集成分支 **nv-dev 29c**（main 仅 +1c；§一.8 集成分支立规面）、element-web **develop 282c**（stable v1.12.35，参考线）、CyberStrikeAI v1.8.0→**v1.8.1**（11-19 发；已发版增量 24c，v1.8.1=main 头零漂移——同 Cybermes 对齐锚口径，升档与否交裁决）。
- 🟡 面：Cybermes v3.5.1 后 2c 微增（对齐完成）、Autopt 43c 静默 31 天、AgentENV v0.2.5 持平＋v0.3.0-rc.1 RC 不追、x402 npm 2.32.0/PyPI 2.29.0（11-20；11-22 delta 报告头 e35bf88 后零新增）、A2A rc 后 1c、HelixHarness ad6c1bff...main 16c（feature 线恰 20c 未破阈）、harness2 18c、lh-harness 基线进 0.1.8（tag 后 11c；原始锚 25c 备案）、MobileWorld 6c、Graph-Engineering main 09-09 后 15c（a2de779 compare 404 增量未知不猜数）。
- **RETIRED 复活 1 条**：openagentontology 11-17 push 1c（纯文档 CLAUDE.md，距今 6 天）→ 退出 RETIRED 回 🟢 复活观察；其余 RETIRED 6 线复核零复活（AP2 159/ACP 128/openclaw-sec 151/HexStrikeAI 112 天；Startlux 决策退役；laya 线）。
- 临线观察：HarnessEval-W 静默 77 天（观察至 12-06）、sia 静默 89 天（观察至 11-24，届时零 push 即转 RETIRED）。
- ATT&CK v20.1 仍最新（技能面已引 v20.1，§3.6 行同批订正）。
- **2026-11-23 ZCode 4.0.0 同步批注（用户令「Zcode 已升级至 4.0，同步完成 AIStudio 的相关升级」，spec `2026-11-23-zcode-400-upgrade-release`）**：基线三树＝studio v0.8.30 持平／agent v0.23.3 持平／**zcode 4.0.0 @a4b44451 本批升级**（上游 main、tag v4.0.0、缓存树 HEAD 三者同一提交；本机安装版 4.0.0，源码基线与安装版自本批起合一，上一批「安装版 3.19.1 另账快照」的口径作废；catalog-check 7870 键／110 命名空间，相对 3.19.1 新增 1 键）。
- 补丁面 11 条零退役（004/006/009/011 随新基线重做，其余原样应用）；宿主 RPC 复制面同步 a4b44451（10 文件闭包仅 proxy-channel.ts 有差量）。
- CLI `--version` 读的是 CLI 工作区版本 0.18.0（旧基线 0.17.1），与仓根 4.0.0 分属两套版本号。
- 未做：3.19.x 与 4.0 的新特性对本仓的功能级逐项对照（挂账）。

### 二-7、2026-11-22 点名触发复测+本机组件兼容升级（用户令「兼容升级台账组件到最新版，补齐 hermes agent teams 能力」）

- **判级 🔴 3 条**：**REA 6.9.0→6.10.1**（本机在役，跨 minor；MCP 工具 170→**263**，upstream 11-22 仍 push——已当日升级，见 §九-7）；OpenExecutive（锚 223fd38d…HEAD **ahead_by=70**，v0.7.6/v0.7.7 两版落 11-17/11-18，11-22T11:41 仍 push）；x402（锚 1a084343…HEAD **ahead_by=31** 过 20c 线；26c since 11-17 集中在 SDK 层——Circle USDC 八网络默认稳定币、go/svm batch-settlement one-shot 重构（breaking）、Permit2 资产扩充；spec core 冻结维持）。
- **判级 🟡 9 条**：addyosmani/agent-skills **0.6.17**（tag 触发线命中 >0.6.16，18c 未过 20c；增量=accessibility-engineering 新技能+evals 历史回放+build 检查修复）；semantica **+20c**（恰在线上未过，v0.7.0 未变、0.8.0 门未开，11-22T14:15 仍 push）；mattpocock/skills 4c（v1.3.2 不变，CI frontmatter 检查+software-factory 引号修复）；**pi-mono 改名 earendil-works/pi**、tag **v1.6.0**（基线 v1.5.2；无在役依赖）；**ARL-Next v1.5.1**（26 维统一级联删除引擎+服务融合+调度中心单表+Fail-Closed 勾选接口加固；本机仅移植 wih_engine.py，无整机部署）；A2A v1.1.0-rc 维持（11-20 push）；AgentENV v0.2.5 维持（11-20 push，论文型）；xschem 3.4.7（11-21 仍 push，EDA 观察线）；**open_pdks 改名 fossi-foundation/open-pdks**（11-20 仍 push，观察线维持）。
- **判级 🟢 收敛/同步 9 条**：Cybermes +2c（tag 收编后收敛，11-16 后零 push）；better-harness（11-11 后零 push，alpha2 维持）；Autopt（10-23 后零 push）；commerce-agents（since 09-05 **0 commits**，11-16 push 系分支动静）；WeKnora v0.9.0=本机在产；RAGFlow v1.0.0（选型完结，11-22 仍 push 不跟进）；agent-desktop 上游 tag v1.3.1=本机；lh-harness PyPI 0.1.8 不变；OpenSecurity 2.0（11-13 push 后静默）。
- **RETIRED 复活检查 6 线：1 线复活**——**openagentontology 11-17T20:13 push（复活）**：11-17 判定 RETIRED 时依据 pushed_at 08-07，同日 20:13 上游又 push（判定与事实的窗口错位），按复活条款回观察名单，重判 🟡（v0.2.0 未变，需查 11-17 增量内容）。其余 5 线维持静默：AP2（06-17，156 天）、ACP（07-18，127 天）、openclaw-sec-skills（06-25，150 天）、HexStrikeAI（08-03，111 天）、stdf_mcp（2025-12-06，351 天）。
- **本机部署组件版本面机械比对（勘误 #9/#12 纪律，第二次执行）**：`npm view` × 本机 `--version` 逐组件。**升级 2 件**：rea-agents 6.9.0→**6.10.1**、Kuna 1.997→**1.1004**（同日最新，REA 6.10 验证锚 1.1000）；同步 4 件：agent-desktop 1.3.1=latest、DSH **0.2.2-rc.5**=latest/next（台账原记 rc.1 已过期，修正）、WeKnora v0.9.0=latest、Ghidra 12.2=latest（6.10 门禁升 >=12.2，12.1.x 不再接受）；**暂缓 1 件**：jadx-headless-mcp 本机 0.7.1 vs 上游 **0.8.0**（+smali fallback+分页），REA 6.10 doctor 验证锚仍是 0.7.1——契约型子 provider 不抢跑，待 REA 侧锚点跟进再升；不变 1 件：lh-harness PyPI 0.1.8。
- **REA 升级兼容验证（§九-7 详）**：doctor 唯一红项=ida-registration（商业有意）；skill 副本 4 处刷新（.agents/.claude/.hermes-orchestrator/.zcode）；dsh/kiro MCP registration 修复；gemini 旧路径副本退役；kuna 反编译端到端实测出 evidence_format 2。

### 二-6、2026-11-17 复盘触发增量复测（用户令「复盘历史调研+获取最新版本变化+完善 teams」）

- **台账全面性核查先行**：41 调研单元全扫描（github 引用+版本锚提取），10-28 建账后新增组件型线 5 条：WeKnora（**在产漏登=缺陷，勘误 #12**）、RAGFlow（选型完结）、xschem、open_pdks（EDA 观察线）、stdf_mcp（346 天静默即判 RETIRED）。已按 §3.6/§3.7 补登。
- 🔴 **2 条**（触发线命中）：addyosmani/agent-skills（tag 0.6.15→**0.6.16** + compare 0.6.15...main **ahead_by=43**——上次触发条件「tag>0.6.15 或 compare>20c」双命中）、OpenExecutive（v0.7.3→**v0.7.5** + compare v0.7.3...HEAD **ahead_by=74**，11-17 仍 push）。delta 卡（addyosmani / openexec）——**双卡当日 done 且独立验收全过**：addyosmani 吸收已直接落地（design-doc-sync-audit v1.4.0 三态判定+fail-closed-gate-acceptance v1.2.0 调用形探针）；openexec 必吸收三项吸收卡已落地（2026-11-17：rule-system-verification v1.2.0/cybernetics-dual-lens v1.3.0/claim-check v1.1.0）。详见 §3.2 两行。
- 🟡 **5 条轻跟**：semantica（compare 1e14db0af...HEAD +14c 未过 20c 线，tag 仍 v0.7.0，0.8.0 升级门未开，11-16 仍活跃）、x402（compare 1a084343...HEAD +5c；SDK 线 pypi-x402@**v2.28.0**；spec core 冻结维持）、pi-harness（pi-mono **v1.5.2**，11-17 仍 push，无在役依赖）、AgentENV（v0.2.5 维持，11-17 仍 push）、A2A（v1.1.0-rc 维持，11-16 push）、DSH（latest rc.1/next rc.3 通道不变，本机 rc.1=latest）。
- 🟢 **收敛 4 条**：Cybermes（v3.5.1 tag 已收编上轮 71c delta，HEAD 仅 +2c，降档收敛）、mattpocock/skills（11-13T12:30 后零 push，v1.3.2 不变）、better-harness（11-11 后零 push，alpha2 维持）、lh-harness（PyPI 0.1.8 不变）。
- **RETIRED 复活检查 5/5 全静默**：AP2（06-17，153 天）、ACP（07-18，122 天）、openclaw-sec（06-25，145 天）、HexStrikeAI（08-03，106 天）、openagentontology（08-07，102 天）。
- **本机部署组件版本面机械比对（勘误 #9 承诺的纪律，本次首次执行）**：REA 6.9.0=latest ✅、Kuna 1.997 维持、DSH rc.1=latest ✅、WeKnora v0.9.0=latest ✅（docker 5 容器全家桶实测）、agent-desktop 本机 1.3.0→**1.3.1** ✅ 已升级（rustix RUSTSEC-2026-0486 修复 + sandbox launcher 保活修复——launcher 退出不再杀 sandbox，对 worker 长任务 sandbox 面有实际价值；status 冒烟 ok=true）。
- 台账外新线登记详见 §3.6（WeKnora/RAGFlow）与 §3.7（EDA 工具链）。

### 二-5、2026-11-13 点名触发复测（用户令「更新到最新版」）

- 🔴 **5 条**（>20c 或跨 minor）：semantica（48c since 10-29，runtime 在役最优先）、OpenExecutive（≥100c 封顶 + v0.6.6→v0.7.3 跨 minor）、addyosmani/agent-skills（105c 精确 compare，复活线：10-28 判静默观察、11-01 复活 push 至 0.6.15）、x402（98c since 10-29，10-28 delta 后再加速）、Cybermes（25c + v3.5.1，过 20c 线）。
- delta 卡分波派发中（swarm 板 worker-researcher，T1）：**wave1 三卡**（semantica／openexec／addyosmani）——网关 SIGTERM 回收致首波全崩（workspace 产物已保全），错峰重派；**semantica 卡已 done 并完成吸收**（报告 131 行四件全过，semantica-runtime 升 v1.2.0）；余两卡在跑。**wave2 两卡已派**（x402 / Cybermes，11-13 深夜）。
- 🟡 **8 条**：mattpocock/skills（v1.3.2，7c——10-28 时 49c 未发版窗已随 v1.3.2 收敛发版）、DSH（0.2.2-rc 通道：latest rc.1/next rc.3/alpha 3）、better-harness（tag 仍 0.7.0-alpha2，11-11 仍 commit 未发版）、pi-harness（按需跟；npm `pi-agent` 404/`pi-ai@0.0.1` 是抢注无关包，真实线在 badlogic/pi-mono）、AgentENV（v0.2.5，11-13 仍 push，论文型不派卡）、A2A（v1.1.0-rc，1.0→1.1 minor 推进中，pay 域按需）、+ 派卡中的 wave1 三线。
- 🟢 其余：Autopt（10-23 后零 push，10-28 delta 已覆盖=零新增）、lh-harness（0.1.8 不变）。
- **RETIRED 复活检查 4 线全静默无复活**：AP2（06-17，149 天）、ACP（07-18，118 天）、openclaw-sec（06-25，141 天）、HexStrikeAI（08-03，102 天）。
- **openagentontology 临线到期裁决：RETIRED 2026-11-13**（末 push 08-07，98 天静默，观察期 11-05 已过）。
- **本机部署组件 3 件当日升级到位**：REA 6.8.0→**6.9.0**（+Ghidra 12.2 门禁原生放行+Kuna 1.997 换绑+skill 副本刷新，见 §九-6）、agent-desktop 1.2.0→**1.3.0**（含 1.2.0 静默升级勘误 #9，能力差异见 §4.5）、Kuna 1.989→1.997。
- 3.1 行联动：CyberStrikeAI T2 卡已 done（10-28 台账记「在跑」，11-13 确认终态收口）。
- **2026-11-13 点名刷新批注（§一.2 触发，用户裁决「全做＋三 delta 重跑」，spec `2026-11-13-tech-ledger-refresh-vendor-upgrade`）**：基线三树=**studio v0.8.21 本批升级**（11-11 发，3c/72f：BOT 协作历史统一聊天卡片＋STT 空 transcript 修复）／agent v0.23.1 持平（main +5475c canary 不追）／**zcode v3.18.2 本批同步**（main 两 sync 提交 `fec97590`，148f：memory-diagnostics/credential-security/voice-input）。
- 🔴 5 条全维持：semantica 252→**255c**（11-09 后仅 3 个安全修复，趋缓）、OpenExecutive v0.7.0→**v0.7.3**（4 天 3 版，delta 重跑收口=同构推进无必吸收，基线进 v0.7.3）、mattpocock v1.3.2...main 1→**5c**（implement-spec 每票子代理/chief-of-staff wiki/software-factory 术语；镜像跟 tag 纪律不动，等 v1.3.3+）、better-harness 359→**361c**、pi-harness tag 顶 **v1.5.2**。
- 🟡 面：**Cybermes 复活重判**——「identical 零漂移」系只对 main compare 的观测假象（集成分支 dev 11-13 一次性合入 71c＋tag v3.5.1），delta 重跑收口=Scope Guard fail-open/sanitizeSlug 两条已吸收红线各一次真实加固，**必吸收 3 项已随批落 security-domain-delegation v1.5.0**，判级回 🟡（对齐完成）；CyberStrikeAI v1.7.24→**v1.8.0**（11-13 跨 minor，delta 重跑收口=引擎级重构：Eino 全删换「Go 守治理+Node worker 托管 Pi SDK 1.5.2」双进程＋漏洞复测工作台；基线治理机制零触碰存活，两件机制吸收候选挂可选；**T2 源码深读卡已过期**标记挂行）；Autopt 43c 持平静默 21 天、AgentENV v0.2.5 持平（11-13 仍 push）、x402 11-01 后 87c 活跃、A2A v1.0.1+rc 持平。
- **addyosmani/agent-skills 打破静默**（10-14 后 ≥100c，11-01 push review findings 验证主题）→ 🟢 复活观察。
- **RETIRED 5 线复核全无复活**（AP2 150/ACP 118/openclaw-sec 141/HexStrikeAI 102/openagentontology 98 天）。
- **rea-agents 6.9.0**（11-12 发；本机实测已 6.9.0，台账 6.8.0 行滞后订正；能力差异见 §4.4）。
- DSH latest 0.2.2-rc.1 持平（next 通道进 rc.3 不追）。
- **2026-11-13 裁决执行批注（同日深夜，用户令「完成未做」，spec `2026-11-13-ledger-judgment-followup`）**：①zcode v3.18.2 逐项裁定收口（13 主题 148 文件全随基线直放、必需 overlay 动作 **0**、Windows 离线包通道零影响、i18n zh-CN +17 行中文受益——报告 `research/zcode-3182-delta-assessment-20261113/`）；②CyberStrikeAI T2 深读重开收口（v1.8.0 基线，必吸收 3 项落 evidence-governed-execution v1.1.0，上表行同批更新）；③可选 7 项触发条件逐项复核——OpenExec B1 定谳**不吸收**（本仓 `vendor/hermes-agent/agent/runaway_guard.py` 三维度检测 exact_action_repeat/exact_result_repeat/polling_repeat 精确覆盖且超出 #752 启发式）、Cybermes B4 前批已完成、其余 5 项触发未满足维持挂起（复核证据逐项入 spec 附录 A）。

### 二-4、2026-11-09 点名刷新批注＋裁决执行批注

- **2026-11-09 点名刷新批注（§一.2 触发，32 点位当日实测=点名 26＋补测 6，spec `2026-11-09-runtime-deps-refresh`）**：🔴 3 条全维持——semantica（v0.7.0...main **252c**、11-09 当日仍 push）、OpenExecutive（已发 **v0.7.0 跨 minor**（11-07 17:42），30319d9...main 210c，10-18/10-31 两轮 delta 版本表过期，重跑 delta 待用户裁决）、mattpocock（v1.3.2 后仅 3c，「v1.3.2 增量待补」欠账关闭）。
- **判级建议升 🔴 2 条（交用户裁决）**：better-harness（v0.6.4...main 359c，10-31 记 67c 的口径端点建议派卡前复核）、pi-harness（tag 顶 v1.5.0 跨 minor，v1.4.0...main 634c）。
- 🟡 维持 6 条（CyberStrikeAI v1.7.24 release 面持平／Autopt 43c 持平静默 17 天／Cybermes v3.5.0 identical／AgentENV v0.2.5 论文型／x402 343c／A2A rc 未推进）。
- **x402 挂账证伪关闭**：11-07 的「≈1497c」系 Link 分页口径异常，compare 复核真实 343c（since 10-31 +48c）。
- **openagentontology RETIRED 复核通过**：11-09 实测 pushed_at=2026-08-07 静默 **94 天**>90、v0.2.0...main 7c 未动，无复活，11-07 判定执行定谳，定日复查线关闭。
- **Graph-Engineering 正名锚定 `DEEP-JLU/Awesome-Graph-Engineering`**（description 与综述线吻合、399★、10-30 仍收 PR；基线 sha a2de779 对该仓 compare 404 疑历史重写，增量不猜数留待下轮；10-31「仓 404 未定名」欠账可销）。
- 仓名正名勘误：ACP=agentic-commerce-protocol/agentic-commerce-protocol、HexStrikeAI=0x4m4/hexstrike-ai（小写）、Startlux-Decision=StartLuxLabs/StartLux-Decision（slux npm 已 Unpublished 佐证关停）。
- 补测 🟢 线（点名面外、用户质询后补齐）：lh-harness PyPI 0.1.8 持平／rea-agents npm 6.8.0 持平／FIBO 10-27 后零 push 持平／element-web 稳定 v1.12.33 持平（tag 面出 v1.12.34-rc.1 记档）／deepseek-recipe 快照 0 落后持平／**DeepInfer +1c 漂移**（5537415→a679bb86，11-03 push，快照型微增量记档不追）。
- ATT&CK v20.1 挂账维持（无 v20.2；技能面主引用句 v20.0 属文档句刷新欠账）。
- 运行时基线三树=**studio v0.8.20（本批升级，上游三 tag 连发 10 提交）**／agent v0.23.0（canary 流不追）／zcode a9fe401e（main 同点）。
- **2026-11-09 裁决执行批注（同日晚，用户令「完成未做」，spec `2026-11-09-ledger-judgment-followup`）**：①better-harness/pi-harness 判级正式升 🔴（§3.2 两行随批改判，均观察线无本机依赖不派吸收卡）；②OpenExecutive v0.7.0 delta 重跑收口（报告落外置盘 `research/openexec-delta-20261109/`——五主题/五面同构/结论性，§3.2 行基线进 v0.7.0）；③ATT&CK 技能面 v20.0 指引句刷新为 v20.1（security-tool-landscape-tracking SKILL.md 主体段，11-07 挂账清偿）。

### 二-3、2026-11-07 全量核对批注

- **2026-11-07 全量核对批注（46 条当日实测，spec `2026-11-07-vendor-upgrade-studio-v0817`）**：持平 26／有更新 16／无版本轴 3／未能核对 1（Graph-Engineering 仓 404）。
- 要点：Ghidra 转 🟢（wrapper 实测已绑 12.2+JDK25，§4.2 旧记录订正）；DSH 本机已升 0.2.2-rc.1＋dsh-tui 0.19.0（上游 next=0.2.2-rc.1/alpha=0.2.2-alpha.3）；有更新待盘点=OpenExecutive v0.6.9、AgentENV v0.2.5、ARL-Next v1.4.5、pi-harness v1.5.0、addyosmani/agent-skills 0.6.15（打破 10-13 静默）、REAP 11-05 新 push、ATT&CK v20.1（技能面仍引 v20.0，数据更新挂账）、semantica main 245c 仍未发版（钉 v0.7.0 口径不变）、HelixHarness +4c、harness2 +18c、x402 main ≈1497c（Link 分页口径，增量异常宜 compare 复核）；openagentontology 过 11-05 定日线且 11-07 仍零 push（92 天）→ 按 §一.3 应转 RETIRED（待执行）；运行时基线三树=studio v0.8.17（本批升级）／agent v0.23.0／zcode 3.17.2@a9fe401e 持平；REAGent 6.8.0=npm latest 持平；仓名勘误=hexstrike-ai（0x4m4）、REA-Prompts（JoasASantos）。

### 二-2、2026-10-31 点名刷新后

- **基线三树（版本轴归 VENDOR.md）**：hermes-studio 已发 v0.8.0（2026-10-30，`f67b587b9`，基线后 58c，跨 minor；补丁 329 目标路径被上游移走，属硬冲突）；hermes-agent 仍 v0.22.5（main 领先 3087c，无新稳定 tag）；zcode 上游 main 到 v3.17.1 线（`a60ba6a7`，单提交 5231 文件，包版本 3.16.2→3.17.1，按「跟 main」政策待升级轮）。
- 🔴 **3 条**：semantica（v0.7.0 未发版，217c）、OpenExecutive（v0.6.8，基线 30319d9 后 124c；v0.6.6→v0.6.8 又 28c）、mattpocock/skills（v1.3.2，v1.3.1 后 51c）。
- 🟡 **10 条**：Ghidra（12.2 待 JDK 25 换绑）、CyberStrikeAI（release 密集，T2 卡在跑）、Autopt（43c，delta 已完成）、Cybermes（v3.5.0，10-31 复测代码零漂移，吸收决策期）、DSH（latest=next=0.2.1-rc.5，alpha=0.2.2-alpha.2）、better-harness（v0.7.0-alpha2，基线后 67c）、pi-harness（v1.4.0，248c）、AgentENV（v0.2.4，21c，论文型不派卡）、x402（2026-08-26 首提交后 295c）、A2A（稳定 1.0.1，tag 面已出 v1.1.0-rc，v1.0.1 后 92c）。
- 🟢 **28 条**：其余全部 + HelixHarness（2026-10-29 开源 1.0.0，五项机制已吸收）。
- 含 RETIRED 5 条（AP2/ACP/openclaw-sec/HexStrikeAI/sia）+ laya 决策退役线（Startlux-Decision）+ 完结线（ARL-Next/REAP/OpenSecurity/RedEvoAgent/LongHorizon/HarnessEval-W/Dream-RSI 系/Graph-Engineering/commerce-agents/FIBO/os-taxonomy/ATT&CK 已落地/DeepInfer/deepseek-recipe/Sonic）。

### 二-1、2026-10-28 复测后（历史）

- 🔴 **6 条 delta 全部完成（2026-10-28）**：semantica（196c）、OpenExecutive（113c）、mattpocock/skills（v1.3.1+49c）、x402（273c 全量，spec 核心零推进/SDK 层演进+STANDARDS-MATRIX 4 处刷新）、Autopt（43c 两段式架构演进，G9 fixture 复跑全绿 70 passed）、Cybermes（162c MCP-first 转向，原结论 6 过期/3 成立/1 勘误）。
- 🟡 **8 条**：DSH next 通道（rc.2→rc.4）、better-harness（0.6.4→0.7.0-alpha2）、pi-harness、AgentENV（v0.2.4）、A2A（v1.0.1）+ delta 后降档 3 条（x402/Autopt/Cybermes，差异已盘点完毕进入吸收决策期）。
- 🟢 **18 条**：其余全部——RETIRED 4 条（AP2/ACP/openclaw-sec/HexStrikeAI）+ laya 决策退役线 + 完结线（ARL-Next/REAP/OpenSecurity/RedEvoAgent/LongHorizon/HarnessEval-W/Dream-RSI 系/Graph-Engineering/commerce-agents/FIBO/os-taxonomy/ATT&CK 已落地/DeepInfer/deepseek-recipe/Sonic）。
- 🔴 delta 产物落位：外置盘 research/{semantica,openexec,agent-skills,autopt,cybermes,x402}-delta-20261028/ 各一份报告（六张卡全 done）。
- **必吸收项已全部落地（2026-10-28 13:38 收口，两张吸收卡 done）**：semantica-runtime 两条 0.7.0 地雷规避+锚点刷新；prompt-injection-guard 反 padding 三关+八分类；skill-fleet-consistency-audit 第五层 unattended 分类；security-domain-delegation v1.4.0 两节（scope-as-code 四字段+out-of-scope 优先+max_requests 熔断 / sanitizeSlug 防穿越红线）；pay-orchestrator STANDARDS-MATRIX 4 处刷新（auth-capture 第四 scheme/§42 upfront 已实现/§43 SDK spendControls 纵深/双周 SOP rev-list>50 触发器）。agent-skills/Autopt 无必吸收项（结论性收口）。
- 修正记录：x402 原汇总误归 🟡，10-28 复测 ≥100c 封顶升 🔴；Cybermes commits 面波动（since 10-19=0）但 tags v3.5.0 在顶且当日 push，按版本轴维持 🔴；10-31 复测代码零漂移，转 🟡 吸收决策期。
- 管线终态（10-28）：hexstrike T1/T2/T3 全 done（T3 四落地物=skill evidence-governed-execution v1.0.0+pentest-methodology-fusion v2.0.0+4 hack profile 接线+skill-catalog 登记）；🔴 delta 六卡全 done。

### 二-23、2026-12-27 吸收轮 L064 批注（形式化验证×RSI 两系列落地；spec `2026-12-27-formal-contract-receipt-absorption.md`，吸收总账 L064）

- **批注**：本批不是台账全量刷新批（未对全表重扫上游），按仓规第 15 条为吸收涉及的代码仓建跟踪行：§3.6 补建 3 行（Quint、Z3、Lean 4）。补建后 §三 共 **75 行**（72＋3）。Quint 源码级锚 v0.35.1（npm latest 实测一致）；Z3 上游最新 release z3-5.5.0 与本机一致；Lean 4 上游最新 release v4.37.1，本机工具链已于 2026-12-28 落位外置盘（未装系统全局），离线小试通过。前轮调研档案在 `~/.hermes/shared/research/20261227-formal-verification-rsi/`（90 条裁决矩阵，`REPORT.md`）。

## 三、分域总表

### 3.1 hack/安全域（12 条）

| 组件 | 基线（上次调研） | 上游现况（实测） | 判级/差异 | 处置与去向 |
| ------ | ------------------ | ------------------ | ----------- | ------------ |
| REA（morluto/rea，npm 包名 rea-agents） | 6.10.1（11-22 升级+doctor 复验） | **7.0.0**（11-30 发布，跨 major；MCP 工具 263→**274**） ／ **7.0.0**（npm 11-30 发 major；`rea --version` 回读一致；能力盘点见 §4.8） ／ **12-11 复测：7.0.0→7.1.0**（npm 12-09T23:54Z 发，跨 minor；本机 7.0.0 落后一版） ／ 12-17 复测：npm latest 7.1.0 持平（12-09T23:46Z 发）；仓 main 12-16 有 push；本机 `rea --version`＝7.1.0＝latest（「本机落后一版」已过时）；12-22 复测：npm latest 7.2.0（2026-12-17T00:53Z 发）；7.1.0 12-09T23:46Z；仓 main 12-22 当日有 push（pushed_at 12-22T15:49Z）；本机 rea --version=7.1.0（落后一版）；12-24 复测：npm latest 7.2.0 持平（2026-12-17T00:53Z 发）；仓 pushed_at 12-24T13:40Z 有新 push（monorepo 常态，台账口径不判级）；本机 `rea --version` 13:41Z 读 7.1.0、13:57Z 读 7.2.0（采集窗内被并行会话升级，现＝latest）（零变化，版本轴；领先提交数不计） | 🔴 跨 major → **本机已被静默升级（勘误 #16），复测当日补验证到位**；12-11 维持 🔴（上游 7.1.0，本机升级属宿主操作只登记） | ✅ 2026-12-03 补验证：doctor wrapper env 全绿（ghidra 12.2 八项 healthy/jadx 0.8.0 bridge validated/kuna 1.1014）、kuna 反编译 ARM64 ELF 端到端出证 evidence_format 2、skill 副本 4 处刷新（claude_code/codex/hermes/zcode，副本 version 63）、zcode/dsh/kiro registration 刷新（differing 清零）；能力差异见 §4.8；能力明细=大分析证据分页/聚焦加载/macOS 安装器+Debian+VSIX+OCI 离线清单/Image4+MBN+UBI 固件/8051+RISC-V ilp32f/Ghidra 签名定义/官方 Hex-Rays IDA MCP headless/Kuna x86-64 PE ／ 11-23 实测本机已 6.10.1=latest；**6.9→6.10 能力差异已盘点（§4.6，同日 N33-2 清偿）**——Evidence rev2 无本仓持久化资产不适用、Ghidra 12.2+JDK25 前提已满足（repo main 领先 npm tag 2500c 属 monorepo 常态，不判级）（2026-12-05 核实：7.0.0 由 12-02 兼容升级批升级到位，见附录 A 第 24、26 条） |
| Ghidra | 12.2 换绑+6.8.0 回移植补丁（11-03） ／ 12.2（wrapper 实测已绑 `ghidra_12.2_PUBLIC`+JDK25，2026-11-07 订正） | **12.2 = 上游最新**（10-22 发布）；REA 6.10 门禁升 `>=12.2` ／ 12.2 持平（releases/latest 仍 Ghidra_12.2_build，11-29 复核；master 676c 为常态开发流，不按 repo commits 判级）；12-22 复测：12.2 持平＝上游最新（releases/latest Ghidra_12.2_build 2026-10-22T08:31Z）；master 12-22 有 push（常态开发流，不判级）；12-24 复测：12.2 持平＝上游最新（releases/latest 仍 Ghidra_12.2_build，2026-10-22T08:31Z）；master pushed_at 12-23T18:29Z（常态开发流，不判级）（零变化；不计） | 🟢 同步 ／ 🟢 已换绑 | ✅ 12.2 恰为 6.10 下限（12.1.x 不再接受）；无升级动作 ／ 旧记录（12.1.4+temurin-21 待换绑）系台账滞后，§4.2 已订正 |
| HexStrikeAI (0x4m4) | v6.0 源码深读立项（10-22）；RETIRED 10-28 | 末 push 2026-08-03（11-13 复查仍静默 102 天） ／ 末 push 2026-08-03（12-02 复核静默 121 天，无复活） ／ 12-11 复查静默 130 天，无复活 ／ **12-14 复查：原仓 404（两次实测）**——疑似删除/转私有，复活与否不可判定，档案保留 ／ **12-17 复测：仓存续**——正确拼法是小写 `0x4m4/hexstrike-ai`（pushed_at 2026-08-03，静默 136 天）；12-14 的「原仓 404 疑似删除/转私有」是大写拼法查询所致，撤回（勘误 #32）；12-22 复测：RETIRED 维持零复活：pushed_at 2026-08-03T14:33Z 未变（静默 141 天）；16,368 星；12-24 复测：RETIRED 维持零复活：pushed_at 2026-08-03T14:33Z 未变（静默 143 天）；16,646 星（退役零复活；—） | 🟢 RETIRED 维持 ／ 🟢 上游停滞 ／ 🟢 **RETIRED 维持（仓本体已不可达，2026-12-14 实测）** | 无复活，档案保留 ／ RETIRED 2026-10-28（用户显式裁决豁免 85 天线；T1/T2 卡已收口，T3 融合卡 <card-id> 照常跑完） |
| CyberStrikeAI (AIPentest) | 调研立项（10-22） ／ v1.8.1（11-23 点名刷新；本仓无镜像，只有两份报告） | **原仓 404**（12-03 实测；AIPentest org repo 已删/转移，同名搜索多为 fork 群） ／ 12-06 复测原仓仍 404；AIPentest 组织仍在（2026-09-07 建，公开仓 0 个），同名搜索 44 条、前 5 条均 fork=false，其中 Sycun/CyberStrikeAI（11-03 建仓，284 星）12-05 发 v1.8.4——与附录 A 第 28、29、30 条相关，续线是否入账待持有人裁决；12-11 复测原仓 404 维持，接续仓 Sycun/CyberStrikeAI 12-09 有 push ／ **12-14 复测：接续仓发 v1.8.5**（12-11T15:47Z，6 天两版；原仓 404 维持） ／ **12-17 复测：v1.8.5 持平**，接续仓 main +18c（未过 20c 线），原仓 404 维持；12-22 复测：接续仓 Sycun/CyberStrikeAI 发 v1.8.6（2026-12-20T16:07Z）；v1.8.5...main ahead_by=27（12-17 读数 18c→27c，过 20c 线）；pushed_at 12-22T12:45Z；原仓 AIPentest/CyberStrikeAI 404 维持；12-24 复测：接续仓 Sycun/CyberStrikeAI 最新 release 仍 v1.8.6（2026-12-20T16:07Z）；v1.8.5...main ahead_by=34（12-22 读数 27→34，窗 +7）、v1.8.6...main 8c 未发版；main 头 3529d6d3af（2026-12-24T03:29Z）；原仓 AIPentest/CyberStrikeAI 仍 404；续线是否入账仍待持有人裁决（主干前进；v1.8.5 后 34／v1.8.6 后 8） | 🟢 完结（上游轴终止；12-06 维持） | 12-03 勘误 #17：调研线 11-13 已收口（T2 卡 done），产物原位保留，不再跟进 ／ 11-29：增量跟进与升档候选暂停；11-13 两报告（delta＋T2 深读）结论保留，已落的 evidence-governed-execution v1.1.0 不受影响 |
| CodeScan-Artex (Ernket) | 首次登记（11-02：微信文+README 增量裁决） | 二开 ARTEX 成静态代码审计平台（AGPL-3.0），参考 oritera/Cairn ／ 12-06 实测：12-03 至 12-05 连发 4 个 release（v0.3.0 的标签名是 v2.3.0、12-03T13:45Z；v0.3.1 12-04T18:12Z；v0.3.2 12-05T04:30Z；v0.3.3 12-05T06:43Z），main 自 11-02 登记后 10c；行内没有 tag 基线锚，增量内容未读 ／ **12-11 复测：最新 release v0.3.5**（12-07T17:31Z 发；12-06 记 v0.3.3 后继续发版） ／ **12-14 复测：v0.4.0**（12-13T06:17Z 发，6 天内 v0.3.5→v0.4.0 跨 minor；行内无 tag 基线锚、增量内容未读，照旧只记档）；12-22 复测：近三档 release：v0.4.4（2026-12-21T12:54Z）／v0.4.2（12-18T15:42Z）／v0.4.1（12-16T18:21Z）；pushed_at 12-21T12:51Z；行内仍无 tag 基线锚，增量内容未读，照旧只记档；12-24 复测：v0.4.4→v0.4.6（2026-12-23T13:06:45Z，无 v0.4.5 tag）；v0.4.4...v0.4.6 为 2c／59 文件；发布说明已读（任务多版本与修复核验、Grep 工具加固、归档格式 v4，材料见仓外 report.md 3.1），行内仍无 tag 基线锚，照旧只记档（发版；2c） | 🟢 融合收口（12-06 维持，新 release 记档；12-14 维持） | 原仓前科=2026-10-13 T1-T4+8 项 R2 staged；二开增量 A1-A12 裁决=吸收4/收缩3/印证4/不吸收1，落点 pentest-methodology-fusion v2.1.0 §12 / fp-check v1.1.0 / evidence-governed-execution §2.4，存档 research/wechat-article-20261102-hermes-teams/ |
| Autopt (shiyeshu) | 43c delta 收口（10-28） ／ 06c834e（08-18，fixture 已落地 G9） | 末 push 10-23（delta 已覆盖），11-13 零新增 ／ 43c 持平（12-02 复核零新 push，静默 40 天）；12-22 复测：零增量维持：compare 06c834e...main ahead_by=43 持平；pushed_at 2026-10-23T07:28Z 未变（静默 60 天）；12-24 复测：零增量维持：compare 06c834e...main ahead_by=43 持平；pushed_at 2026-10-23T07:28Z 未变（零变化；43（+0）） | 🟢 零增量 | 无动作 ／ G9 fixture 复跑全绿 70 passed（独立仿真与上游解耦）；fixture 的 Deputy 硬否决模型与上游有界谏言语义有差异，见 delta §5 |
| Cybermes (Zyrexnn) | v3.5.0 delta 收口（10-28，MCP-first 转向已析） ／ v3.5.1（11-13 delta 收口） | delta 已完成：compare v3.5.0...main ahead_by=**71**（台账 25c 差异=dev 分支早写晚合漏计 46c，已记录）；报告 143 行；MCP-first 稳定（18 工具/13 客户端含 Hermes），本轮=安全加固波。**11-17：v3.5.1 tag 已收编该 71c，HEAD 仅 +2c** ／ v3.5.1 后 main 3c／dev 2c（12-02 复核持平）；12-22 复测：对齐后微增维持：v3.5.1...main ahead_by=3 持平、v3.5.1...dev ahead_by=2 持平；pushed_at 2026-12-08T00:53Z；12-24 复测：v3.5.1 仍 tag 顶；v3.5.1...main ahead_by=4（12-22 读数 3→4，窗 +1）、v3.5.1...dev ahead_by=9（2→9，窗 +7，七条依赖升级）；pushed_at 2026-12-24T09:59Z（主干前进；main +1／dev +7） | 🟢→**全链闭环→收敛** ／ 🟢 对齐后微增 | ✅ 卡 done；**P0 两项已直接落地 security-domain-delegation §10**（规则 5 空规则文件=拒绝——上游修掉 fail-open 洞 d337e4a；规则 6 敏感域硬阻断 .gov/.mil/.edu 74539a2），grep 验收 3 命中；上轮 A1 吸收方向被上游二次验证（E6 仍成立）；可选项按需。11-17 降档收敛 |
| ARL-Next (owl234) | 已落地本机（wih_engine.py 移植） ／ 移植基线＝上游 v1.3.0（4cd25ee3，2026-09-01；11-29 报告定位），已同步 v1.5.2 的 wih 目录差量 | 持续维护线 ／ **v1.5.2**（11-25 发，仍 tag 顶）；v1.5.2...main 4c（12-02 实测；11-29 记 v1.5.1...main 13c） ／ **12-06 实测：v1.5.2→v1.5.3**（12-04T04:13Z 发，现 tag 顶＝main 头；v1.5.2...v1.5.3 **12c／59 文件**，v1.5.3...main 0c；59 个改动文件里路径含 wih 的 0 个，改动集中在 GitHub 监控、DNS 查询插件、系统更新与前端） ／ **12-11 复测：v1.5.3→v1.5.4**（12-09T04:03Z 发，8c） ／ **12-17 复测：v1.5.4→v1.6.0**（2026-12-15T09:53Z 发，tag 对象 `d031bf4`→提交 `bb7f969`，恰钉 main 头；14 提交／165 文件 +15,281/−2,933；wih 引擎目录 0 个文件变化、路由层 `assetWih.py` 1 个＋4 行）；同轮源码级差量收口：必吸收 0、可选 1（记档待定）、不吸收 7 组，移植所依的引擎面 v1.5.2→v1.6.0 逐字节未动，移植件不需同步；下次锚 `bb7f969`（差量材料经第三方镜像站克隆取得，提交号待官方接口复核）；12-22 复测：v1.6.0→v1.6.1（2026-12-18T11:48Z 发，恰钉 main 头 ec75ac0253）；6dbfa96f...main ahead_by=7；main 头 ec75ac0253（12-18T11:37Z）自 tag 后未再前移；wih 差量面未读，移植件同步判定待读；12-24 复测：零变化：v1.6.1 持平（releases/latest，2026-12-18T11:48Z）；v1.6.1...main ahead_by=0；6dbfa96f...main 7 持平；main 头 ec75ac0253 未动（零变化；7（+0）） | 🟢→**🟡（12-06）**：patch 发版 12c，未过 20c 线；12-11 维持 🟡（v1.5.4 为 8c patch 发版）；**12-17 升 🔴**（跨 minor）→**同轮差量收口回 🟢**（必吸收 0，判级净不变） | 无动作 ／ 12-06：文件清单级 wih 路径零变更，移植件大概率不需同步，是否同步要读源码才能定，未派卡 ／ 必吸收 2 项已同步进 `team/skills/hack-team/wih-secret-hunter/scripts/wih_engine.py`（内置四规则补齐 9ab0d505＋会话恒不信任环境 426eaf49；守门 `team/tests/test_wih_engine_builtin.py` 5 例；默认规则下新旧引擎 300 样本零差异）；可选 2 项：静态 API 接口候选提取已于 11-29 晚落地（用户裁决只做这一项；`scripts/api_extractor.py` 与上游同版原样移植＋引擎接线，规则 `api_endpoint` 默认关闭，`wih-secret-hunter` 1.2.0，守门 `team/tests/test_wih_api_extractor.py` 26 例，含本机端到端「不向候选接口发请求」断言）；同源可达性探测记档待定（会让工具主动发包，未放行） ／ **12-17 官方复核**：14 短号＋双标签＋compare 读数经 api.github.com 逐项与镜像克隆相等，镜像来源保留意见撤回（来源标注保留）；上游 main 已前移 6dbfa96f（12-17T09:36Z） ／ **12-17 夜复测（L051）**：v1.6.0 后 +2c（5928ef75 WIH 监控 IP 类型资产组恢复保存域名记录＋merge；2026-12-17T09:36Z）——改动面是 monitor 服务层与新测试，wih 引擎 9 文件不在窗内，移植件不需同步维持；不吸收；下次锚=6dbfa96f ／ **12-20 复测**：6dbfa96f 后 main 前移至 ec75ac0253（12-18T11:37Z）——同上滚动，下次锚维持 6dbfa96f|
| REAP（仓名勘误：实为 `JoasASantos/REA-Prompts`，11-29 订正） | 10-26 快照融合（skill v1.2.0） | README+Skills md5 零漂移（10-27 实测）；星 2462→2817 仅热度 ／ main 10-27 后 2c 微增；末 push 2026-11-05，12-02 复核零新 push；12-22 复测：零增量维持：pushed_at 2026-11-05T12:58Z 未变（静默 47 天）；12-24 复测：零增量维持：pushed_at 2026-11-05T12:58Z 未变（静默 49 天）（零变化；—） | 🟢 | 无动作 |
| OpenSecurity (zylc369) | 2.0 源码分析+蓝军报告（10-17） ／ 2.0 源码分析+蓝军报告（10-17）；11-29 delta 调研（卡 <card-id>，报告 `~/.hermes/shared/research/opensecurity-delta-20261129/REPORT.md`，182 行） | tag 2.0 不变，10-19 有 push；12-22 复测：零增量维持：compare 2.0...main ahead_by=200 持平；pushed_at 2026-11-28T04:38Z 未变；12-24 复测：零增量维持：compare 2.0...main ahead_by=200 持平；pushed_at 2026-11-28T04:38Z 未变（零变化；200（+0）） | 🟢 | 无动作 ／ 基线报告 `~/workspace/research/opensecurity-2.0-20261017/`。**协议层零漂移**：七份融合底本 2.0 与 main 行数逐字一致，已落的 3 个技能／4 个规则节／4 个 SOUL 节无需同步返工，**不要再派同步卡**。窗口性质是平台层工程（TTS 听书 60c、控制台前端 21c、远程节点组网 59c、模型治理 11c、类型门禁 10c、前端构建 9c、文档 27c、仓库管理 3c），`.opencode/{agents,agents-rules,skills,plugins}` 定向差异只有 binary-analysis.md 一个文件 4+/1-。可选 5 项（K1–K5）记档待定。判级口径见 §七.25 |
| RedEvoAgent | arXiv v2（10-23 融合，llm-redteam v1.7.0） ／ ；**配套仓名已登记＝`yechao-zhang/red-team-agent-skills`**（10-23 融合裁定 §一 在档，12-03 补登记） | arXiv 仍 v1/v2，无 v3 ／ arXiv 仍 v2 无 v3（12-03 复测 abs 页：v1 08-27、v2 09-06）；配套仓零 push 零 tag 零 release（12-03 复测 pushed_at=2026-01-24，11-23「main 零 push」维持）；12-22 复测：已完结维持：arXiv 2608.27439 仍 v1/v2 无 v3（abs 页实测：v1 2026-08-27、v2 2026-09-06）；配套仓 pushed_at 2026-01-24 未变；12-24 复测：已完结维持：arXiv 2608.27439 仍 v1（2026-08-27）／v2（2026-09-06）无 v3；配套仓 pushed_at 2026-01-24 未变（零变化；—） | 🟢 已完结 | 融合产物 v1.7.0 在位，无增量 |
| shirudo (shirudo-dev) | 首次登记（12-03；基线锚 HEAD 2a560729 + v1.0.1，调研 20261126-shirudo-ebpf/） | 2680 星；12-03T12:05 仍 push；tag 命名 test-kernel-* 老式 ／ 12-06 实测：登记锚 2a560729 后 **133c**（首次测得；12-03T13:00Z 后 16c；提交作者 borkmann 61、brb 13、tklauser 13、3u13r 11；标题前缀 docs 29、ci 17、skills 14），tag 面仍只有 test-kernel-45212180772，2712 星，12-05T11:20 仍 push ／ **12-11 复测：+51c**（上次锚 f852db19→现头 2cdc678c；tag 面仍 test-kernel-* 老式，无正式 release） ／ **12-17 复测：ed73b260 后 +175c**（头 8502f17a，2026-12-16T14:45Z；472 文件 +22,658/−6,270——接口 files 封顶 300 的局部和口径订正；Borkmann 107／Fastabend 36）；12-22 复测：ee42a513 后 +84c（头 3a65be2e48，2026-12-22T10:54Z；compare 首查遇 GitHub 500 diff 不可用，3 次重试读数一致）；pushed_at 12-22T13:58Z；tag 面仍 test-kernel-* 老式无正式 release，pre-release 无版本通道不开升级卡；12-24 复测：ee42a513 后 main +96c（头 0cb42984a3，2026-12-24T02:08Z），累计 180c／215 文件；pushed_at 12-24T09:12Z；releases 顶多出预发布标签 `rust-bpf-sysroot-1.100.1-v4`（2026-12-18T15:31Z，pre-release，是 sysroot 构件标签不是产品版本）；只采了读数，源码级调研未采；pre-release 无版本通道不开升级卡口径不变（主干前进；180（窗 +96）） | 🟢 新登记观察线→**🔴 候选（12-06）→🟢 delta 已收口（12-06 同日晚，报告 `aistudio-delta-evidence-20261206/shirudo-rakazo-archify/REPORT.md` 172 行）**：133c 至 HEAD f852db19（12-04T23:00Z），实质=12-03/12-04 密码加固浪潮——威胁模型 U4（非 ML-DSA-87 签名被接受）**关闭**、新增 A16（密码算法假设）与 R24/R25（Java agent 边界、密码敏捷性单点故障披露）、首个 PQC 强制面 upatch `upatches/tls-pqc-kex`、生产内核构建线从 testing/ 迁出；「skills 14 提交」是 .agents/skills/ 的 18 技能拆分重构（security-audit 明文要求「最强模型 xhigh effort、弱模型可找代码永不作判断」，与 swarm-yuan 同源）→**🔴（12-11）：51c 再过线**（pre-release 无版本通道，按 12-06 先例不开升级卡，维持观察） | eBPF 安全平台；报告/裁决矩阵在 research/20261126-shirudo-ebpf/；**12-06 二轮：必吸收 2 判例落地（威胁模型稳定编号演进记账法、密码敏捷性诚实披露模板）；不开升级卡——pre-release 无版本通道，🔴 候选降回 🟢 观察线；下次锚=f852db19 或首个正式 tag**；12-11 三轮 delta 收口：51c 必吸收 2 挂卡（P178 密钥面校验语义＋单比特变异测试法、P179 角色授予执行层绑定 fail-closed）；pre-release 无版本通道不开升级卡维持 ／ **12-14 复测：2cdc678c 后 3 天 +67c**（头 ed73b260，363 文件 +12295/−2011，作者 Fastabend 33/Borkmann 23），四轮收口必吸收 2 判例挂卡（强制面失守可见性三件套＝失配剔除＋失守上报＋消费者必须读取、失败分类三态与不可证实不计通过）；P178/P179 锚全绿且上游新增 0a667f46/1b0ab2ea/22a1fd33/af283868 四个同族对照锚；威胁模型 R 25→27（新增注册服务信任面与自助注册网络输入面）；下次锚=ed73b260 或首个正式 tag ／ **12-17 五轮 delta 收口（补采）**：175c 真实规模 472 文件 +22,658/−6,270（订正 12-17 复测的局部和），主题聚类 15 组（testing＋Documentation 占近七成）；22 历史锚全为祖先、7 锚文件语义零漂移；威胁模型 R27→R29（新增 R28 树服务信任面、R29 树同步）；必吸收 2 挂卡（P217 拒绝类报错不指绕过路＋P218 新增输入类型拒收三件套），既有判例增补锚 21 个；pre-release 无版本通道不开升级卡；下次锚=8502f17a（上游已到 ca9c0688） ／ **12-17 夜复测（L051）**：8502f17a 后 +98c/279 文件（main fbb9a245，2026-12-17T14:08Z）——窗口读数已采，源码级调研未采（同上），**下次锚维持 8502f17a 不推进**，待下轮派采 ／ **12-18 六轮窗（P219 收口）**：8502f17a 后 +251c/481 文件 +57,429/−8,308（终点 ee42a513，双路对账相等；docs 146 占六成；全窗仅 30 小时，Fixes: 密度 23.5%）；锚零语义漂移（7 锚文件 5 未变 2 变均逐字节同义）；威胁模型 +R30、−U7（出厂 unit 改从运行时镜像启动，本窗首个机制关闭的 U 条）；**必吸收⑤挂卡 P220**（出厂形态即被测形态＋账面缺口关闭闭环）；可选 3（RFC 8785 规范形摘要等）；**下次锚=ee42a513** ／ **12-20 复测**：ee42a513 后 main 前移至 ae81e2cef0（12-19T20:37Z）——同上滚动，下次锚维持 ee42a513|

### 3.2 Harness/Agent 运行时域（15 条）

| 组件 | 基线 | 上游现况 | 判级/差异 | 处置 |
| ------ | ------ | ---------- | ----------- | ------ |
| semantica (semantica-agi) | 11-13 delta 收口（锚 1e14db0af） ／ v0.7.0 / 2a9afec（09-23 源码分析） | **a71639c3b = 34c**（12-03 delta 收口：ahead_by=34 双复跑一致；窗 1=20c/窗 2=14c 与台账历史值三点自洽） ／ **12-11 复测：v0.8.0 已发**（12-08T20:22Z；钉版仍 v0.7.0） ／ **12-14 复测：v0.8.0 后 main +17c**（头 c7a1d513；当日 push 落非 main 分支），升级门维持停；12-22 复测：v0.8.0（12-08T20:22Z 发）后 main +41c（窗 +24c；头 9540d65b3b，2026-12-22T15:49Z 当日 push）；升级门维持停（Python 3.11.5+ 前提）；12-24 复测：v0.8.0 持平（仍 tag 顶，2026-12-08T20:22Z）；v0.8.0...main ahead_by=50（12-22 读数 41→50，窗 +9，全部是 12-23 的 fix）；main 头 e2c94fe9a6（2026-12-23T04:47Z）；升级门维持停（Python 3.11.5+ 前提）（主干前进；50（窗 +9）） | 🔴→**🟢 闭环（12-03）**→**🔴（12-11）：v0.8.0 跨 minor 已发**（安全版+Python 3.11.5+，12-03 升级门重裁=维持停、理由改写） | ✅ 报告 183 行 `semantica-delta-20261203/REPORT.md`（七条 frozen AC 全过；5 组聚类=34 零遗漏）；**纯维护窗**（依赖安全大扫除+LLM 默认模型在役性修复+核心 bugfix），零架构演进零新工具（MCP tools/list 实测 21=门未动）、零新存储后端；全部未发版，在役 0.7.0 零影响；选型三条触发条件全部未触及维持现状；**0.8.0 升级门回「停」**（依赖前提 pillow/requests 红线在本机已回退）；下次锚=a71639c3b 或 v0.8.0 ／ 最优先增量卡（运行时组件，过期风险实存）；10-28 delta 已收口，增量趋缓观察；**12-11 第一波 delta 已完成**：升级门维持停（v0.8.0 前提 Python 3.11.5+），吸收~145c 主题级，报告在 `/Volumes/YOURVOLUME/home-lab/aistudio-delta-evidence-20261211/`，裁决记吸收总账 L045 |
| mattpocock/skills | v1.3.2（11-17 收口） ／ v1.3.2（R143 镜像刷新基线） | **+19c since 11-22**（12-03b 复核：上轮 18c + 晚间窗 1c，v1.3.2 不变，仍不过 20c） ／ v1.3.2 仍 tag 顶；v1.3.2...main 25→**27c**（12-03 实测） ／ **12-06 实测：v1.3.2...main 27→42c、since 11-22 19→33c，过 20c 线**（tag 顶仍 v1.3.2，10-29 发；75 个改动文件里 skills/ 34、.changeset 30；12-05T12:05 仍 push） ／ **12-11 复测：+10c**（窗；tag 顶仍 v1.3.2） ／ **12-14 复测：v1.3.2...main 57c**（窗 +15c；仍无 v1.3.3，镜像跟 tag 纪律不动） ／ **12-17 复测：v1.3.2...main 66c**（窗 +9c；仍无 v1.3.3，镜像跟 tag 纪律不动）；12-22 复测：v1.3.2...main 70c（窗 +4c）；tag 顶仍 v1.3.2；pushed_at 12-21T11:32Z；🔴 候选维持（未派卡待放行，镜像跟 tag 纪律不动）；12-24 复测：v1.3.2...main ahead_by=72（12-22 读数 70→72，窗 +2）；tag 顶仍 v1.3.2；main 头 688f28b1ff（2026-12-23T14:30Z）；🔴 候选维持（未派卡待放行，镜像跟 tag 纪律不动）（主干前进；72（窗 +2）） | 🟡 微增量未过 20c（基础设施类） ／ 🟡 微增（无新 tag，镜像跟 tag 纪律不动）→**🔴 候选（12-06，未派卡待放行）**：基线 v1.3.2 后累计 42c 过线 ／ 12-14 维持 🔴 候选（57c，等 v1.3.3 整刷） | 无需派卡；下轮查 tag v1.3.3 ／ **镜像跟 tag 纪律**——物化基线=v1.3.2 不动，等 v1.3.3+ 整刷；12-06：派卡待放行，物化不动 |
| addyosmani/agent-skills | 0.6.17（11-22 delta+O1-O3 吸收收口，锚 39b723c） ／ 0.6.18＝e997ac5b（11-29 delta 收口，报告 `~/.hermes/shared/research/addyosmani-agent-skills-delta-20261129/REPORT.md`，208 行） | **0.6.19 + 91c**（12-03 delta 收口：ahead_by=91 复测一致；存量维护窗——零新技能、目录 26→26 零破窗） ／ **0.6.19**（12-03T05:46Z 发，`57d90c8b`＝main 头；0.6.17...main **91c**＝56 直提+35 merge，0.6.17..0.6.18 39c＋0.6.18..0.6.19 52c，PR 39 个；零新技能零破窗 26→26，最大结构变更是单技能安装自包含 #670）；12-22 复测：0.6.19→0.6.20（2026-12-19T18:46Z 发，恰钉 main 头：0.6.20...main ahead_by=0）；0.6.19...main ahead_by=41（窗口已被 0.6.20 收编，增量内容未读）；pushed_at 12-19T18:46Z；12-24 复测：0.6.20→0.6.21（2026-12-22T22:03:10Z）；0.6.20...0.6.21 为 26c／27 文件（TDD 技能服从仓库测试策略等，材料见仓外 report.md 3.1）；0.6.20...main ahead_by=26、0.6.19...main 67（发版；26（0.6.20 后）） | 🔴→**🟢 闭环（12-03）** → 🔴（12-22 由 🟢 变） | ✅ 报告 224 行 `addyosmani-agent-skills-delta-20261203/REPORT.md`（13 节验收全过）；**反向印证：N1/O1-O3 全部被上游印证或无害演进，无推翻**；必吸收 1 项 B1（description 变更须配触发正负例回归，#620/#823 样板，落点 skill-frontmatter-batch-editing+agent-eval-system-design §9）；可选 4/不吸收判定齐；漏项核查 #667（O2 锚的后续 bugfix）唯一实质漏报；下次锚=0.6.19 或 compare>20c（2026-12-05 核实：12-03 的 B1 落在 skill-frontmatter-batch-editing 第七节；agent-eval-system-design 第 9 节是 11-23 的融合，见附录 A 第 48 条） |
| OpenExecutive (SenteLabsAI→**ForeactLabs**，#829 改名，旧 org 重定向等效) | 11-22 delta 收口（锚 e22e9b23=v0.7.7+35c） ／ **main@85e2fd78**（11-29 delta 收口，卡 <card-id>，报告头 e22e9b23；v0.8.0＝d1ee533a） | **v0.8.1+58c = 183c**（12-03 delta 收口：ahead_by=183 复测一致；四段 13/31/81/58；HEAD 快照 21d23569；83c 复用 11-29 报告逐行一致+99c 复用同目录 [SIB] b735004b 报告独立对账交叉一致+100c 聚类新做；锚 21d23569 之后新增 65c 未读（12-06）） ／ **v0.8.1**（12-01 发；v0.8.0...v0.8.1 **81c**、v0.8.1...main 19→**57c**（12-03 实测）；11-29 报告头 85e2fd78...main **99c**＝42c 到 v0.8.1＋57c，v0.8.0...85e2fd78 的 39c 属 11-29 已读段）；v0.8.1 release notes 无 BREAKING 节（与 v0.8.0 形态不同）；**12-06 实测：v0.8.1→v0.8.2**（12-03T22:03Z 发，标签提交 `1b5eaf6bd0`；v0.8.1...v0.8.2 **75c**、v0.8.2...main **48c**、上次锚 21d23569...HEAD 1→**65c**；release notes 无 BREAKING 行；12-05T17:36Z 仍 push） ／ **12-11 复测：v0.8.3+v0.8.4 两连发**（12-05／12-09，现 tag 顶 v0.8.4） ／ **12-17 复测：v0.8.6→v0.8.7**（12-14T18:00Z 发，晚于上轮采集时点；v0.8.6...v0.8.7 4c、v0.8.7...main 4c，main 头 75f65bc4）；12-22 复测：v0.8.7→v0.8.8（2026-12-19T13:26Z 发）；v0.8.7...main ahead_by=14；main 头 f35f807942（12-19T18:26Z）；pushed_at 12-22T05:36Z；发版窗 14c 未过线，🟢 维持；12-24 复测：零变化：v0.8.8 仍 releases/latest（2026-12-19T13:26Z）；v0.8.7...main ahead_by=14 持平，v0.8.8...main 2c；main 头 f35f807942 未动；pushed_at 12-22T23:38Z 落在非 main 分支（零变化；14（+0）） | 🔴→**🟢 闭环（12-03）**→**🔴 候选（12-06）→🟢 delta 已收口（12-06 同日晚，报告 `aistudio-delta-evidence-20261206/openexec/REPORT.md` 149 行）**：窗口 21d23569→main f6402cde 共 64c（排除基点口径；台账 65c 系含基点口径，差恒 +1）归 17 主题组；v0.8.2 发版对账 62 条无幽灵项→**🔴（12-11）：v0.8.3/v0.8.4 两连发再过线**→**🟢（12-14 批注已降：v0.8.5/v0.8.6 零必吸收；12-17 对齐本单元）** | ✅ 报告 279 行 `openexec-delta-20261203/REPORT.md`（验收全过）；**O1-O5 三态 5/5 上游已落地**（卡上对话一等公民 #1052/按钮版本哈希排除引用 #1117 族/忙≠断线扩四件 #1111/#1107/#1141/重置白名单勘误 11-29/读预算）；三档吸收：必吸收 5（prompt-injection-guard 污染后放行判据+自写句排除、worker 崩溃回报语义对账、敏感数据卫生四条、盘点三查升级「以目标提交树为准」）、可选 7、不吸收 6 组；**11-29 轮 M1'-M4' 吸收已全落地集群**（四技能升版 grep 实证，勘误 #18 补登）；下次锚=21d23569 或 v0.8.2（2026-12-05 核实：现存文件 279 行，见附录 A 第 44 条）；**12-06：两个触发条件同日命中（新 tag v0.8.2 加锚后 65c），用户追加令放行后同轮 delta 收口——必吸收 3 判例已落地（claim-check 三判 MAX_CHECKS=2 #1200、worker 自述完成≠送达 #1154/#1213、prompt-injection-guard 短读不占预算 #1212 与 read_web_page 按页开门 #1161）；半成品探针 f_*.py 归属不明弃用；known_words 352 行系 351 勘误；下次锚=f6402cde（12-06 main 头）或 v0.8.2**；**12-11 第一波 delta 已完成**：必吸收 3，报告在 `/Volumes/YOURVOLUME/home-lab/aistudio-delta-evidence-20261211/`，裁决记吸收总账 L045 ／ **12-14 复测：v0.8.5+v0.8.6 两连发后再进两版**（v0.8.5=12-10T19:15Z、v0.8.6=12-13T13:44Z，现 tag 顶 v0.8.6；真未读窗 c02b2df5..main 9108bdca 共 6c＝Telegram 部门话题 1＋多邮箱三连 3＋deps 1＋发版 1），四轮收口**必吸收 0**（9 个已吸收锚文件 diff 为空实证零推翻）；判级 🔴→**🟢**（新窗 6c 远低于线）；记档 3（credential 存量兼容布局＋`person::mailbox` 键命名、`key_of` 永不跟到命名他人的 key＝租户隔离红线上游执行层样板、能力扩张不加新门）；P172/P173 维持记档待定；下次锚=9108bdca 或 v0.8.6 |
| DSH (@deepseek-ai/dsh) | 本机 rc.5（11-22 校正） ／ 0.2.2-rc.5（11-23 本机对齐） | **latest=next=0.2.2-rc.5**（不变）；alpha=0.2.3-alpha.3 ／ latest=next=**0.2.2-rc.5**；alpha=0.2.3-alpha.3（不追；12-02 复核持平） ／ **12-17 复测：latest=next=0.3.0-rc.3**（12-16T08:47Z；rc.2 12-14T08:54Z）；alpha 0.3.0-alpha.1 持平；**本机已是 0.3.0-rc.3**（`dsh --version`），「升级门＝停」的 engines 事实未变（node v24.22.1 名义低于 ^24.22.3，npm 非 engine-strict 放行）；12-22 复测：latest=next=0.3.0-rc.4（rc.3→rc.4 新档）；alpha=0.3.0-alpha.1 持平；本机 dsh --version=0.3.0-rc.3（落后一档；engines 名义未达事实未变，npm 非 engine-strict 放行）；12-24 复测：latest 仍 0.3.0-rc.4；next=0.3.0-rc.5（npm 2026-12-23T08:53:49Z）；alpha=0.4.0-alpha.1（npm 2026-12-23T14:38:31Z，跨 minor，破坏面见 §3.9 alpha 行）；本机 dsh --version 13:44Z 读 0.3.0-rc.3、13:57Z 读 0.3.0-rc.4（采集窗内被并行会话升级；engines 名义未达事实未变，npm 非 engine-strict 放行）（发版；—） | 🟢 本机同步 ／ 🟢 已对齐 latest→**🔴（12-14 批注已升：latest 通道跨 minor；12-17 对齐本单元）** | 本机 `npm ls -g` 实测 rc.5=latest；轻跟 alpha 通道 ／ 11-23 实测 `dsh --version`=0.2.2-rc.5 与 npm dist-tags 一致；正确仓=deepseek-ai/deepseek-harness（repo-wide compare 不作 CLI 判级口径） ／ **12-14 复测：latest=next=0.3.0-rc.1**（12-12T11:59Z，0.2.2-rc.5 后 24 天 6 个 release 直跳 0.3.0 线；alpha=0.3.0-alpha.1）；判级 🟢→**🔴 跨 minor**；**升级门＝停**（rc.1 engines 范围为 `^24.22.3` 或 `>=26.13.1`，本机 node v24.22.1 不达标——brew 已有 node 26.14.0 可满足，切换属宿主操作；解除条件=本机 node 达标）；breaking 面：bin 名/launcher 体系不变、apply_patch 默认化、会话内工具错误码结构化、Python PTC 移除；本机两处既有问题记档（`--profile tui` 预设错位、home patch 两条陈旧条目告警）；报告 `aistudio-delta-evidence-20261214/dsh-030rc/REPORT.md`，必吸收 2 记 L048 |
| better-harness (QoderAI) | 0.7.0-alpha2（10-28） ／ 0.6.4 深读（10 月初） | tag 顶仍 alpha2；11-11 后静默 22 天（12-03 复测 pushed=11-11） ／ v0.7.0-alpha2 仍 tag 顶；v0.6.4...main **361c**（12-02 复核持平）；12-22 复测：死水维持：pushed_at 2026-11-11T15:06Z 未变（静默 41 天）；tag 顶 v0.7.0-alpha2；v0.6.4...main 361c 持平；12-24 复测：死水维持：pushed_at 2026-11-11T15:06Z 未变（静默 43 天）；tag 顶 v0.7.0-alpha2；v0.6.4...main 361c 持平（零变化；361（+0）） | 🟢 静默降档收敛 | 轻跟；12-06 临近观察 ／ 观察线（无本机依赖，不派吸收卡） |
| pi-harness (**earendil-works/pi**，原 badlogic/pi-mono 改名) | v1.6.0（11-22 记录） ／ **main@窗口末**（基线 v1.5.0，R143 登记）；11-29 delta 调研（卡 <card-id>，报告 `~/.hermes/shared/research/pi-harness-delta-20261129/REPORT.md`，198 行） | **v1.8.0**（tag 跨两 minor；12-03T12:27 仍 push）；npm 裸名陷阱照旧（`pi-agent` 404/`pi-ai` 抢注） ／ tag 顶 **v1.8.0**（12-03T12:41Z 发，`867444aa6`；v1.8.0 后 main 仍高速推进：v1.7.0...main 1249→**1369c**（12-03 20:38 实测）、报告钉 e992b7fa3@12:42Z 窗口 **1370c**、复跑时已 +43（tip 9f9eb42d97）；swarm-yuan 注册表随 R153 进位 v1.8.0） ／ **12-11 复测：tag 顶 v1.8.0→v1.9.0**（12-09T21:11Z 发；v1.8.0...main 达 1030c） ／ **12-17 复测：e5f16d57a 后 +1279c**（头 67bc0815；v1.10.0...main 累计 2057c；无新 release）；12-22 复测：新 release v1.11.0（2026-12-21T22:24Z 发，跨 minor v1.10→v1.11）；77f2d85e0...main ahead_by=743（头 fae3cd3f98，2026-12-22T15:01Z）；pushed_at 当日 15:02Z；源码级差量 12-23 收口（L059，见本行末段）；12-24 复测：无新 release（v1.11.0 仍最新，2026-12-21T22:24Z）；77f2d85e0...main ahead_by=1246（12-22 读数 743→1246，窗 +503）；v1.11.0...main 549c 未发版；main 头 55c22435a7（2026-12-24T13:10Z）；主会话抽核复读 1248（北京时间 23:50，主干在动）；只读到提交标题级，源码级调研未采（主干前进；1246（窗 +503）） | 🟡 tag 前进两 minor（无在役依赖） ／ 🟡 delta 已完成（卡 <card-id>，2026-12-03 收口；报告 `~/.hermes/shared/research/pi-harness-delta-20261203/REPORT.md` 486 行，四件核验通过——v1.7.0..e992b7fa3＝1370c 在报告自带克隆内 `rev-list --count` 精确复现；子代理收尾逐锚自检被配额窗口打断，编排会话当晚机械补齐全量逐锚复核（五报告 303 锚点全部行界内 0 失败），落地面锚点逐个在位：必吸收①「并集为空返回无答案」rules.ts:488-494、②links.ts:1-6 record-then-check 注释原文、④RecoveryBudget.cs 头注、⑤sign-ins.ts symbol 不可枚举标记逐个在位）→ **🟢 二轮 delta 已收口（12-06，报告 `aistudio-delta-evidence-20261206/pi-harness/REPORT.md` 132 行；窗口 e992b7fa3→main 0c09d43a7 共 611c＝40 merge＋571 non-merge、1843 文件 +99,204/−178,131；必吸收 0——12-03 轮五项必吸收语义在 HEAD 无一被推翻；p3 系整树退场改 p4（14a5a08fe，755 文件 −165,693 行）、必吸收④上游锚 RecoveryBudget.cs 已删（预算改共享窗口状态机「两次展示间一次恢复」，kanban-crash-recovery 的来源锚注需改写）、P081 对照面被 ERNDL-1250 重构定案「无 waker」（ce949b2fe，wakeups.ts 66 行）、chord 链路协议 4→5 是 Breaking（channel.ts:287-288）、可选 3 记档 4 不吸收 4 组；主会话复跑计数 611c 精确一致；下次锚=0c09d43a7 或新 tag）**→**🔴（12-11）：v1.9.0 跨 minor＋主干 1030c** | 无在役依赖，按需跟；版本轴查新 org 路径；深读参照=另一会话报告 `pi-harness-delta-20261203/REPORT.md`（486 行，v1.7.0→HEAD 收口窗口 1426c 三源核对，卡面 1249c 系 13:15 旧值，三基线锚全读）；12-11 三轮收口：v1.8.0→v1.9.0（1030c）必吸收 1 挂卡（P180 路径包含性检查缺陷模式，落点 defensive-patterns.md）；12-07「roles in the World」重构把 veto/tickUnion 换成 who-wins，冲击必吸收①上游对照锚（锚注改写挂 P188）；上轮五项必吸收条文无一被推翻 ／ **12-14 复测：tag 顶 v1.10.0 后 main 又走 778c**（v1.9.1=12-10、v1.10.0=12-11T22:48Z；12-06 锚 0c09d43a7 后全窗 2044c，其中 1014c 为本轮新增段），四轮收口**必吸收 0 新条**；P180 有效（discover.ts:631-648 逐字在位，另发现 http/file.ts:65 第二种 realpath+sep 式 inside() 属安全语义）；P188 重构更深确立——role-at.ts 已迁 `apps/p4/src/things/`，改写锚注须用新路径；五项历史必吸收 HEAD 无一被推翻；可选 3（pending namespaces、codemode parking、page stand-in 测试）记档 4（Radius 面出现、stable 分支指向 v1.10.0、chord watch() Breaking、路径卫生批）；下次锚=e5f16d57a 或新 tag ／ **12-17 复测（补采）**：1279c 双路对账相等（merge 3；fix 584/feat 308/test 240；+322,468/−74,195；树 9,099）；窗内零新 release（latest 仍 v1.10.0）；聚类 18 组合计恰为 1279；锚 ①–⑤/P180/P188 在位、chord 协议版本仍 5；p4 去 private 翻面 `1b82f0a32` 复核（npm 上 @earendil-works/p4 仍 404 未发布）；必吸收 0、可选 2 登记级（插件清单信任边界写法、mutation 纪律规则即数据）；下次锚=67bc0815（上游已到 f4cf143669，窗外 +468c） ／ **12-17 夜复测（L051）**：67bc0815 后 +484c（main 752fc224，2026-12-17T15:31Z）——窗口读数已采，源码级调研未采（同日子代理配额耗尽、轮次转 agent 换血主菜），**下次锚维持 67bc0815 不推进**，待下轮派采 ／ **12-18 增量窗（P219 收口）**：67bc0815 后 +575c（终点 77f2d85e0，双路对账相等；按日 241/301/33；fix 310；+139,797/−26,098；树 9,735）；聚类 18 组；最大新主题＝p4 产品族更名 Pi Roam（75c，bin/PI_ROAM_*/routes 全套，包名目录未动）；锚零语义漂移（协议版本仍 5）；`@earendil-works/p4` npm 仍 404 未发布；必吸收 0、可选 2＋1 扩充（工具 allowlist 授权粒度、送达结算语义、mutation 失败检查命名）；发版零动作；**下次锚=77f2d85e0** ／ **12-20 复测**：77f2d85e0 后 main 又前移至 43ea3c5f45（12-20T10:46Z）——增量待下轮派采（上游继续推进属正常滚动），下次锚维持 77f2d85e0 ／ **12-23 源码级 delta 收口（L059）**：v1.10.0→v1.11.0 全窗 3,329c（锚窗 67bc0815..v1.11.0 1,272c，净新增 697c；merge 80；fix 1,674／feat 727／test 447）；+879,562/−324,439，7,844 文件；聚类 57 簇合计恰为 3,329；最大结构事件＝p4 整树迁 roam（`a5c722693`，10,472 个路径）与 stores 重置（`2f3ce5455`）；18 条带锚结论语义级零反转——事实反转 1（`@earendil-works/pi-roam` 已发 npm latest 1.11.0，p4 名义仍 404）、过期 1（窗内有新 release）、表述过期 2（manifest 信任边界句；role-at who-wins 语义句移入 docs：recipes.md:1803／things-decisions.md:2615／target-api.md:4972）；历轮 `apps/p4/**` 路径锚整树失效（P188 锚注改写须用 `apps/roam/**`）；P180 两处守卫在位（discover.ts:1020、http/file.ts:64-68），协议版本仍 5；必吸收 0、可选 4 登记级（P260）、记档 3（P261）、不吸收 4 组维持；**下次锚=v1.11.0（968e93846b）**，窗外 main +46c 起（头 fae3cd3f98，12-22T16:01Z；12-23 ls-remote 已到 892eaa99ee）|
| Sage (ZHangZHengEric) | 首次登记（12-03；基线锚 33c48de502，报告 sage-delta-20261203/REPORT.md 53KB：→main 59ee855b 精确 30c 复跑两次一致） | RSI 引擎 13 文件+策略面 blob 零变化；记忆插件线 7c（15 测试文件约 2430 行断言）+按需工具发现 8c（仅合成基准） ／ tag 顶 **v2.2.0**（11-13 发）；v2.2.0...main 65→**95c**（12-03 实测；11-29 报告头 33c48de502 后 +30c，主线换轨到 memory 插件与按需工具发现） ／ **12-11 复测：+27c**（窗；v2.2.0...main 达 122c） ／ **12-17 复测：+8c**（累计 140c；main 头 95f549c1；无新 tag）；12-22 复测：v2.2.0...main 146c（窗 +6c，累计 140→146）；main 头 d170834dd0（2026-12-22T02:28Z 当日 push）；tag 顶仍 v2.2.0 无新 tag；12-24 复测：v2.2.0...main ahead_by=160（12-22 读数 146→160，窗 +14）；无新 tag；main 头 098e0df734（2026-12-23T10:39Z）（主干前进；160（窗 +14）） | 🟢 新登记观察线→**🔴（12-11）：+27c 过窗线** | RSI 外部锚线（另一会话规格 2026-10-31-rsi-improvement-plan 引用）；三档：必吸收 4（记忆线四条执行层判例→R7/R11 外部锚）/可选 5/不吸收 9；引擎本体不吸收（上游自述未部署未评测）；下次锚=main 或 v2.2.0...main>95 ／ 必吸收 4 项为设计参照（已存档评测产物的离线复现检查／事务性文件替换门／批量审批的等价条件／增量 Run 恢复与预算化历史读取），锚进规格 2026-10-31-rsi-improvement-plan 的 R2／R7／R11／R12 行；综述底稿 survey-rsi-reviews.md 没有 Sage 小节，Sage 的基线实在该规格 R2/R6/R7 与 docs/reports/2026-10-31-rsi-frontier-survey.md 第 32、98 行。**本轮（12-03 delta）必吸收 4 项（均源码级＋上游测试断言）**：写入回执对账、来源发布边界、证据引用校验、恢复检查点保留规则，锚进同规格新增「八、Sage 12-03 增量外部锚回填」（影响 R7/R11/R12，SPEC_REBIND 重绑，R1-R12 设计不变）；记忆线有 15 个新测试文件约 2,430 行断言支撑，工具发现线只有合成目录基准不作吸收依据。可选 5 项、不吸收 9 项记吸收总账 L035 表二；RSI 引擎 13 文件与「候选不激活」边界窗口内 blob 级零触碰；12-11 三轮收口：+27c 必吸收 2 挂卡（P181 游标增量召回＋发布边界＋失败隔离、P182 有界重放＋内容寻址＋损坏拒绝续跑）；按需工具发现线判停跑（本窗零代码，上两轮「续跑」判定不成立）；记忆线实质推进（游标增量已落上游） ／ **12-14 复测：+10c**（窗收敛，累计 132c；main 头 3f4c036e 当日），维持 🔴 线不回撤；无新 tag 不另派 delta，P181/P182 锚不动 |
| LongHorizon-Harness (lh-harness) | v0.1.7 / a1dd9306（10-18） ／ v0.1.8（PyPI 11-23 基线进位） | PyPI 0.1.8（11-13 复查不变） ／ PyPI 0.1.8 持平；v0.1.8...main 11→**12c**（12-02 实测；仓名正名 `AMAP-ML/LongHorizon-Harness`，末 push 11-11）；12-22 复测：持平维持：v0.1.8...main ahead_by=12 不变；PyPI lh-harness 0.1.8 不变；pushed_at 2026-12-01T07:50Z 未变；12-24 复测：持平维持：v0.1.8...main ahead_by=12 不变；PyPI lh-harness 0.1.8（2026-10-21）不变；pushed_at 2026-12-01T07:50Z 未变（零变化；12（+0）） | 🟢 | 无动作 |
| HarnessEval-W (MirroS-Lab) | 深读+蓝军复核 | 末 push 09-07 ／ **RETIRED 2026-12-06**（§二-14：日历日口径静默 90 天到期，复测仍静默）；12-11 复活检查静默 95 天，零复活维持 ／ 12-17 复查静默 101 天，零复活；12-22 复测：RETIRED 维持零复活：pushed_at 2026-09-07T12:26Z 未变（静默 106 天）；312 星；12-24 复测：RETIRED 维持零复活：pushed_at 2026-09-07T12:26Z 未变（静默 108 天）；312 星（退役零复活；—） | 🟢 ／ 🟢 **RETIRED 维持（12-11 复查零复活）** | 无动作 ／ 已按 §一.3 转 RETIRED（2026-12-06）；调研报告与裁决矩阵原位保留，停上游跟进 |
| Startlux-Decision (laya 线) | v1.1 模型+影子评测（10-17/19） | 决策线退役（用户裁决） ／ laya v0.4.15；主仓 v1.1.0 后 21c（11-29 实测，末 push 11-27；决策退役不改判）；12-22 复测：已裁决退役维持、主仓有新 push：pushed_at 2026-12-18T05:43Z（上轮记 11-27）；v1.1.0...main ahead_by=23（窗 +2c）；判不改（退役是用户裁决非静默原因）；12-24 复测：主仓又有新 push：pushed_at 2026-12-24T09:12Z；v1.1.0...main ahead_by=24（12-22 读数 23→24，窗 +1，#29 把请求 ID 贯通到 vLLM 调用）；判不改（退役是用户裁决非静默原因）（主干前进；24（窗 +1）） | 🟢 ／ 🟢 已裁决退役（slux 关停，决策线非静默原因），仅留评测判例 | 无动作 |
| HelixHarness (didi) | 2026-10-29 开源 1.0.0（单提交 ad6c1bff） | ad6c1bff...main 17c（12-02 复核持平，末 push 11-27） ／ **12-11 复测：17→73c**（现头 5d46460e）；12-22 复测：ea49ce3e 后 +19c（头 e34918b33b，2026-12-18T14:59Z）；tag 顶仍 1.2.1 无新 tag；pushed_at 12-18T14:59Z；19c 临线（差 1c 过 20c 线），🟢 维持、下轮先查 tag；12-24 复测：持平：ea49ce3e 后仍 19c（差 1c 过 20c 线）；tag 顶仍 1.2.1；main 头 e34918b33b 未动（2026-12-18T14:59Z）；🟢 维持、下轮先查 tag（零变化；19（+0，仍差 1 过线）） | 🟡 微增→**🔴（12-11）：+56c 过线**→**🟢（12-14 批注已降：1.2.1 发版收口；12-17 对齐本单元）** | 五项机制已吸收（spec 内容收据、四层上下文读取计量、F2P/P2P 校准合同、隐藏断言与澄清冻结、命令式验收）；见 `2026-10-30-helixharness-absorption.md`；12-11 三轮收口：73c 收缩吸收 1 挂卡（P174 证据三态判据→obs-signals/eval 既有 fail-soft 面）；L005 两个吸收机制（telemetry_collector/spec_receipt）零漂移零破坏；两处上游自态失效（review-state canonical manifest、telemetry 身份 2.1→2.2）记档；勘误＝12-06 行内「17c」系 12-03 读数沿用未复测（挂 P186） ／ **12-14 复测：新 tag 1.2.1（12-13，恰钉 main 头 ea49ce3e）**——锚后 +2c 纯版本 bookkeeping（16 文件仅版本串＋version-policy 发版登记），四轮收口必吸收 0；判级 🔴→**🟢**（2c 发版窗远低于线）；P174 维持（上游侧已在锚前落地，正身 cd81cf9b）；下次锚=ea49ce3e |
| google-research/harness2 | 2026-10-31 首次调研（v0 免论文 2610.14224） | 基线 1cfe254 后 18c（12-02 复核持平）；12-22 复测：持平维持：compare 1cfe254...main ahead_by=18 不变；pushed_at 2026-11-02T02:17Z 未变（静默 50 天）；12-24 复测：持平维持：compare 1cfe254...main ahead_by=18 不变；pushed_at 2026-11-02T02:17Z 未变（零变化；18（+0）） | 🟡 微增 | Propose–Probe–Compose＋八面组件＝本仓改进台同源上游；其同任务行为对比编排记入 R2 参考（报告 §三） |
| microsoft/SkillOpt | 2026-10-31 首次调研（v0.2.0，论文 2605.23904）；11-29 delta 调研（卡 <card-id>，报告 `~/.hermes/shared/research/skillopt-delta-20261129/REPORT.md`，689 行） | v0.2.0...main 456→**459c**（12-02 实测；无新 tag） ／ **12-11 复测：+16c**（窗；无新 tag） ／ **12-14 复测：+8c**（窗收敛，累计 483c；无新 tag），观察线维持 ／ **12-17 复测：+11c**（累计 494c；main 头 b6b927cc；无新 tag）；12-22 复测：v0.2.0...main 500c（窗 +6c，累计 494→500）；tag 顶仍 v0.2.0 无新 tag；pushed_at 2026-12-22T02:11Z 当日；12-24 复测：v0.2.0...main ahead_by=524（12-22 读数 500→524，窗 +24c，过 20c 线）；无新 tag；main 头 884255fc15（2026-12-24T02:11Z）；窗内多为 12-23 一批 fix，只读到提交标题级、源码级调研未采（主干前进；524（窗 +24）） | 🟡 **delta 已完成**（11-29；必吸收 6 项：3 项机制级已落 RSI 改进计划第七节作外部锚，3 项小件 1 落 2 记档）／ 12-24：🟡→🔴（窗 +24c 过 20c 线，v0.2.0...main 累计 524c；增量内容未读，卡待派） | 技能文档=可训练状态＋验证集严格门＋夜间 Sleep 演化（窗口内 Sleep 子系统 209c，占 46%，模块 26→37）；文本学习率对应本仓编辑预算。**采纳面不是全自动**：v0.2.0 起 `auto_adopt` 默认 False，先暂存再显式采纳，全自动的只是核心训练环（§七.26）。星标 18.8k→19358。可选 7 项、不吸收 5 类记档待定 |
| hexo-ai/sia | 2026-10-31 首次调研 | v0.6.0 后 1c；末 push 08-26（12-02 复核静默 98 天，零新 push）；12-11 复查静默 107 天，零复活 ／ 12-17 复查静默 113 天，零复活；12-22 复测：RETIRED 维持零复活：pushed_at 2026-08-26T17:02Z 未变（静默 118 天）；2184 星；12-24 复测：RETIRED 维持零复活：pushed_at 2026-08-26T17:02Z 未变（静默 120 天）（退役零复活；—） | 🟢 RETIRED（12-02 复核未复活；12-11 维持） | 调研档案保留，停上游跟进 |

### 3.3 Agent 编排/多智能体域（5 条）

| 组件 | 基线 | 上游现况 | 判级 | 处置 |
| ------ | ------ | ---------- | ------ | ------ |
| AgentENV (kvcache-ai) | v0.2.5（11-22） ／ 架构综述 | **v0.2.6**（12-03 仍 push） ／ tag 顶 **v0.2.6**（12-02 复核持平） ／ **12-11 复测：v0.2.6 后 +9c** ／ **12-14 复测：v0.2.7 已发**（12-04T03:31Z）＋prerelease v0.3.0-beta（12-04；v0.2.6...main=119c、v0.2.7...main=84c，main 头 b1febb3cc0；12-11 行「+9c」系无效读数——同批已记 35c+61c 自相矛盾，勘误） ／ **12-17 复测：v0.2.7...main 96c**（窗 +12c；main 头 e6b42b0f9c；v0.3.0-beta 仍 prerelease）；12-22 复测：v0.2.7...main 121c（窗 +25c，过 20c 线）；main 头 fa9cbbc58f（2026-12-22T06:32Z）；releases 顶 v0.3.0-beta（12-04，prerelease=true）仍不发 stable；pushed_at 当日 06:39Z；12-24 复测：v0.2.7...main ahead_by=135（12-22 读数 121→135，窗 +14）；main 头 0a9debe9e6（2026-12-24T11:38Z）；releases 顶仍 v0.3.0-beta（2026-12-04，pre-release），不发 stable（主干前进；135（窗 +14）） | 🔴→🟡→**🔴（12-14）跨 minor＋84c**；首次 delta 已收口（必吸收 0——定性订正：非论文型，Kimi K3 agentic RL 训练底座，本仓无消费面）；v0.3.0-beta 破坏面重（0.3.0 不读 pre-0.3.0 catalog/沙箱态、元数据迁 SQL、三步升级），不等 stable；记档 5（软准入配额 dc646ae1a、取消安全指标 37e954f4c、自报状态过滤 b1febb3cc、自适应 QoS 9dd55f59b、脏内存 CLEAR 5af41fa38）；下次锚=b1febb3cc0 | 观察线，不派卡 ／ 12-14 报告 `aistudio-delta-evidence-20261214/agentenv/REPORT.md`，判读记 L048 |
| Dream-RSI / ModularRSI / Qwen-Planner / MobileWorld | 微信文+论文机制调研（10-23 证据矩阵） | 机制结论不随小版本失效 ／ Qwen-Planner（Tongyi-MAI/Qwen-Planner-Agent）零新增（末 push 09-26）；ModularRSI（IQuestLab/ModularRSI）末 push 10-19 零新增；Dream-RSI 正主已锚定（12-03）：论文/项目页仓 `zhengkid/Dream-RSI`（pushed_at=10-23，星 1658）＋**代码正主 `google-research/dream-rsi`**（2026-10-06 开源，末 push 10-08，3 提交零 tag；zhengkid README Release plan 指向该仓）；arXiv 2609.14858 已出 v2（10-06，09-23 机制报告时点只有 v1）；MobileWorld（Tongyi-MAI/MobileWorld）10-23 后 11c（12-02 复核持平，末 push 11-25） ／ **12-11 复测：Dream-RSI 系 5 仓零变化**；**Qwen-Planner-Agent 临线**（Tongyi-MAI/Qwen-Planner-Agent）末 push 09-26、静默 76 天，2026-12-25 到 90 天线——**观察至 2026-12-25**，届时仍静默即按 §一.3 转 RETIRED（§一.3 条件行） ／ 12-17 复测：五仓零变化；Qwen-Planner-Agent 静默 82 天，距 90 天线剩 8 天；12-22 复测：Dream-RSI 双仓文档级复活：zhengkid/Dream-RSI 12-21T05:39Z push 1c（e396ba3017「Add news entry for Dream-RSI acceptance at ICLR2027」）；google-research/dream-rsi 12-21T08:34Z push 1c（7d13d2abc2「Revise README title and description」）；Qwen-Planner-Agent pushed_at 09-26 未变（静默 87 天，临线观察至 12-25 维持）；ModularRSI 10-19、MobileWorld 11-25 未变；12-24 复测：零变化：五仓 pushed_at 全部未变；两个 Dream-RSI 仓 12-22 后 0 提交；Qwen-Planner-Agent 静默 89 天，12-25 到 90 天线（届时仍静默即按 §一.3 转 RETIRED）（零变化；—） | 🟢 ／ 🟢 机制结论不随小版本失效（MobileWorld 微增记档） | 无动作；Qwen-Planner-Agent 观察至 2026-12-25 |
| Graph-Engineering 综述 (DEEP-JLU) | a2de779（09-08 融合） | awesome 清单型 ／ 仓名已锚定 `DEEP-JLU/Awesome-Graph-Engineering`；a2de779...main compare 仍 404（疑历史重写），main 09-09 后 15c（12-02 复核持平，末 push 11-20） ／ **12-11 复测：+4c**（窗） ／ **12-14 复测：本日零新增**（main 头 525a71b2f4＝12-10 PR #15，12-11 复测已覆盖）；12-22 复测：零新增维持：main 头 525a71b2f4（2026-12-10T02:11Z）未再前移；pushed_at 2026-12-10T02:11Z 未变；12-24 复测：零新增维持：main 头 525a71b2f4 未动；pushed_at 2026-12-10T02:11Z 未变（零变化；—） | 🟢 | 无动作 ／ 精确增量留待下轮重锚基线 |
| commerce-agents (anthropics) | 09-04 源码分析 | 11-24 push 已定性（12-03b：since 11-24 **0 commits**，push 内容=文档类 "building commerce agents using claude"） ／ main 09-05 后 0 commits（12-02 复核；pushed_at 11-24 非 main） ／ **12-11 复测：+1c**（窗；口径出入记勘误 #30——复核 main 头仍 21829094b2（12-04T21:10Z）、pushed_at 2026-12-04T21:12:29Z，主干零前进，+1c 系窗口边界口径差）；12-22 复测：零前进维持：main 头 fdb88e34c4（2026-12-11T21:05Z）未再前移；pushed_at 2026-12-11T21:07Z 未变；12-24 复测：零前进维持：main 头 fdb88e34c4 未动；pushed_at 2026-12-11T21:07Z 未变（零变化；—） | 🟢 定性收口（复活观察解除） ／ 🟢 零增量 | 12-03b 欠账收口；维持无动作 |
| AgentTeams (agentscope-ai) | v1.2.5 + Dashboard v1.3.1（2026-11-04 源码级调研；对标吸收七份规格 `2026-11-04-agentteams-{project-workflow,execution-records,project-graph,skill-export,ledger-items,pending-batch,dispatch-debt-backport}`；此前未建行，勘误 #35） | **v1.3.0**（2026-12-17T18:33:11Z，跨 minor）；锚后连发五版 v1.2.6（11-08）／v1.2.7（11-12）／v1.2.8（11-19）／v1.2.9（11-29）／v1.3.0；默认分支 main，pushed_at 2026-12-24T14:48:50Z；6,417 星；仓库自述「An open-source Collaborative Multi-Agent OS for transparent, human-in-the-loop task coordination via Matrix rooms」 | 🔴 跨 minor（v1.2.5→v1.3.0 源码级差量已读：349 提交／1,549 文件 +244,693／−60,288，控制器静态路由 95→232，五个运行时目录改成 git 子模块；锚后 main 又 +56 提交未读，v1.3.1 修复版在备） | 裁决见吸收总账 L061（AgentTeams 27 条：收缩吸收 2 已落地、等效印证 9、记档待定 9、不吸收 7；规格 `2026-12-24-tech-ledger-refresh-agentteams-l061.md`）；Dashboard 独立仓到 v1.4.5（只有标签、没有 release），主仓 Makefile 仍钉 v1.4.1；上游钉 hermes-agent v0.23.0，落后本仓基线三万余提交；本行 2026-12-24 用户点名后补建（勘误 #35） |

### 3.4 支付协议域（4 条，aipay 系列 08-25）

| 组件 | 基线 | 上游现况 | 判级 | 处置 |
| ------ | ------ | ---------- | ------ | ------ |
| x402 (x402-foundation) | 11-22 delta 收口（锚 e35bf884） ／ e35bf884（11-22 delta 报告头） | **870953db = 80c**（12-03 delta 收口：ahead_by=80 四源一致；双报告交叉零冲突；12-03T12:42 头 #4580） ／ npm @x402/core 2.32.0→**2.33.0**（12-01 发）／PyPI 2.29.0→**2.30.0**（12-02 上传；同一发版提交 60d769393d，12-03 复测）；报告头后 main **75c**（12-02/12-03 两次实测一致；窗口内无新安全公告、builder-code 为新主题） ／ **12-11 复测：锚 870953db 后 +49c**（870953db→d2c7782a；npm @x402/core 2.33.0 与 PyPI 2.30.0 零发版） ／ **12-17 复测：5a74911651 后 +31c／139 文件**（头 b56fe0f980，12-16T15:55Z）；既有包 npm 2.34.0／PyPI 2.31.0 零新版本，但 `@x402/base` 12-14T20:12Z 首发上 npm（2.34.0）——主干两日 31c 未发版，新一段积压；12-22 复测：三端发版落地：npm @x402/core 2.35.0、@x402/base 2.35.0（上轮 2.34.0）；PyPI 2.32.0（上轮 2.31.0）；b2028c6a...main ahead_by=31（头 7d05377f95，2026-12-22T15:25Z）；pushed_at 当日 15:25Z；源码侧差量未采；12-24 复测：npm @x402/core 2.35.0、@x402/base 2.35.0 与 PyPI 2.32.0 持平（本窗零发版）；b2028c6a...main ahead_by=59（12-22 读数 31→59，窗 +28／121 文件）；main 头 2637197060（2026-12-23T19:42Z）；只读到提交标题级，安全公告接口本轮未复采（主干前进；59（窗 +28）） | 🔴→**🟢 闭环（12-03）**→**🔴（12-11）：+42c 主干零发版** | ✅ 报告 277 行 `x402-delta-20261203/x402-delta-20261203.md`（12 主题覆盖=80 无遗漏无重复）；**spec core 三连冻 0c**（blob identical、Version History 仍 v2.0）；scheme 层 8c 条款修订（无新 scheme，家族仍 4）；三语言 12-01 同源发版 2.33.0/2.30.0/v2.33.0；无新公告（GHSA-5cgh-j82v-jvrj 仍最新）；**pay 域零 SDK 依赖复验维持，只登记不刷矩阵**；门禁注记两条（①batch-settlement 场景 2.33.0 不含发版后四修复 #4211/#4576/#4579/#4580；②legacy v1 npm 包 #3857 支付绕过修复无发布版，latest 仍 1.2.0）；新设计约束：将来接 exact splits 时收款方校验须付款前钩子自建（上游规范降级「必须核对」→「应当接受」）；下次锚=870953db ／ STANDARDS-MATRIX 4 处刷新（含 auth-capture 第四 scheme 漏盘实缺口）；pay 域网关按需跟；矩阵现行落点=宿主 `~/.hermes/shared/domain-knowledge/pay/agentpay/STANDARDS-MATRIX.md`（11-22 轮必吸收已由卡 <card-id> 落入）。**本轮（12-03 delta）必吸收 B1–B5 落宿主矩阵**：S1 版本注记（npm/go v2.33.0＋py 2.30.0，主干另有 6c 未发版含 withdraw-pending 通道漏 claim 修复）；scheme 条款修订续（EVM channelState 由回执事件推导、SVM 新增 closed 通道态，重评触发追加「运营 SVM exact facilitator」）；资产覆盖 EVM 默认 42→43 发版态／主干 46；builder-code 扩展注记（存档观察不吸收）；**新增 exact 多收款方拆分条款行——客户端同意要求已降级（协议与官方 SDK 不再替客户端把关），集群接入须付款前钩子逐腿校验，判级缺口待门禁**；安全公告行门禁上调 2.33.0/2.30.0/v2.33.0 并记未发版缺口与 legacy v1 参数化路由绕过未发版（npm latest 仍 1.2.0，不作依赖候选）；变更日志一条。spec core 冻结延续（窗口 0c，Version History 仍 v2.0）。exact 拆分是否登记 EVENTS 并出 48h 评估（破「三轮只进矩阵」先例）待用户裁决；可选 6 项、不吸收 7 项记吸收总账 L035 表二；12-11 三轮收口：49c 必吸收 3 挂卡（P175 幂等前置拒签、P176 结算归属 pin、P177 错误路径头卫生）＋二档建议吸收 2；GHSA-5cgh-j82v-jvrj 修复在锚前已随 2.32.0/2.29.0 发出、窗口内签名校验路径零触碰无回归；npm/PyPI 通道积压 55c/54c 挂 P187 ／ **12-14 复测：发版落地＋clearing scheme 接入**——d2c7782a 后 +6c（头 5a74911651）；npm @x402/core **2.34.0**（12-10T21:01Z）与 PyPI **2.31.0**（12-10T21:35Z）同源发版，12-11 行「零发版」勘误（时差口径），**P187 积压全量释放关闭**；**spec 层新增 clearing payment scheme（#4619/#4620），scheme 家族 4→5**（core spec 四连冻延续、「including」措辞零 core 变更接入）；落点=矩阵登记条款行不作 SDK 引入（@x402/base 无 npm 版、canonical 仅 sepolia）；强制约束：exact splits 的 `settlement_pending` 凭据为离线 digest——本仓网关「transaction=链上凭证」审计假设对该 scheme 失效，矩阵行须记；**P175-P177 上游已全部自行落地并随 2.34.0 发版，收口改写为发版态参考**（fetch 拒签 http/fetch/src/index.ts:122、水位线 pin evm voucherStore.ts:19、express removeHeader :328）；四修复 #4211/#4576/#4579/#4580 全入 2.34.0（12-03 门禁注记①清账）；安全公告零新增；必吸收 3 记 L048 ／ **12-17 复测（注册表通道已核验，源码侧差量未采）**：锚 5a74911651 后 +31c／139 文件（头 b56fe0f980）；既有包 npm `@x402/*` 2.34.0、PyPI 2.31.0、go v2.34.0 零新版本；**`@x402/base` 2026-12-14T20:12Z 首发上 npm（2.34.0；此前 20:03Z 先发 `0.0.0-stage`）**——12-14 行「@x402/base 无 npm 版」的前提已变，但发布包内 canonical 仍只有 sepolia、运行时依赖是 `viem` 与 `@x402/core`、`@x402/evm` 的 ~2.34.0，「不作依赖候选」的另两个条件（主网 canonical、运营方合约主网部署）未变；读数出自国内 npm 镜像的包元数据（GitHub 断网期间的替代通道，既有包各版本与上轮 npmjs 直采一致），主会话复核了首发时间与依赖清单；窗内 31 提交的源码侧差量与安全公告接口核验因网络故障未采集，裁决待补记吸收总账 L050 ／ **12-17 复测（补采）**：31c/139 files 双路复核相等（harvest compare＋克隆）；窗内零新发版（npm/PyPI/go 维持，legacy x402 仍 1.2.0）、零新公告（security-advisories API 恰为已知 3 条）；@x402/base 首发是窗内事件（`9cbab10e` prepare）；**spec 层第五窗解冻**——核心规范 2+/1−（Version History 仍 v2.0 顶）、exact 家族新增 transaction-proof 方法（338 行）；P175/P176/P177 三锚在新头在位；本仓无 SDK 消费、无代码级必吸收；下次锚=b56fe0f980（上游已到 9cc88b00） ／ **12-17 夜复测（L051）**：b56fe0f980 后 +25c/106 文件（读数窗至 967776b0，2026-12-17T15:43Z，main 或已再前移）——主题：py/go 失败分类对齐 TS（settle reasons）、SVM split 收款金额 money parser（ts/py/go 三端）、Casper upto 方案规范＋near-intents upfront 方法＋JWS 头 jwk 可选（规范层继续扩，四连冻不再）；本仓无 SDK 消费、代码级必吸收 0；下次锚=967776b0 ／ **12-18 锚补顶（L051 收口）**：967776b0 后 +3c 全文档级（clearing 版本史署名、spec-only 方案说明、lifecycle-hooks fail-closed 示例；clearing spec 两文件小改），无必吸收；**下次锚=b2028c6a**（2026-12-17T17:14Z） ／ **12-20 复测**：b2028c6a 后 main 前移至 6025422761（12-18T18:20Z）——同上滚动，下次锚维持 b2028c6a|
| A2A (a2aproject) | v1.0.1（10-28） | **v1.1.0-rc**，12-01 push ／ 稳定 v1.0.1；tag 面仍 v1.1.0-rc（12-02 实测）；v1.0.1 累计 103→**108c**（12-02 实测；按稳定/RC 口径判黄不变） ／ **12-11 复测：+1c**（窗；tag 面仍 v1.1.0-rc，稳定版仍 v1.0.1） ／ 12-17 复测：累计 113c（窗 +1c）；tag 面仍 v1.1.0-rc，稳定版仍 v1.0.1；12-22 复测：持平维持：v1.0.1...main ahead_by=113 不变；tag 面顶仍 v1.1.0-rc（v1.0.1、v1.0.0 次之）；pushed_at 2026-12-16T11:10Z；12-24 复测：持平维持：v1.0.1...main ahead_by=113 不变；tag 面顶仍 v1.1.0-rc；pushed_at 2026-12-16T11:10Z 未变（零变化；113（+0）） | 🟡 minor 推进中（rc 未正式发） ／ 🟡 1.1 进 rc，稳定版仍 1.0.1 | pay 域按需 ／ ；rc 破坏面未读，不提前升级 |
| AP2 (google-agentic-commerce/ap2) | RETIRED 10-28 | 末 push 06-17（11-13 复查 149 天静默） ／ v0.2.0，末 push 06-17（12-02 静默 168 天） ／ 12-11 复查静默 177 天，无复活 ／ 12-17 复查静默 183 天，无复活；12-22 复测：RETIRED 维持零复活：pushed_at 2026-06-17T01:24Z 未变（静默 188 天）；3308 星；12-24 复测：RETIRED 维持零复活：pushed_at 2026-06-17T01:24Z 未变（静默 190 天）（退役零复活；—） | 🟢 RETIRED 维持 ／ 🟢 RETIRED（12-02 复核未复活；12-11 维持） | 无复活 ／ 调研档案保留，停上游跟进 |
| ACP (agentic-commerce-protocol/agentic-commerce-protocol) | RETIRED 10-28 | 末 push 07-18（11-13 复查 118 天静默） ／ 末 push 07-18（12-02 静默 137 天） ／ 12-11 复查静默 146 天，无复活 ／ 12-17 复查静默 152 天，无复活；12-22 复测：RETIRED 维持零复活：pushed_at 2026-07-18T04:51Z 未变（静默 157 天）；1620 星；12-24 复测：RETIRED 维持零复活：pushed_at 2026-07-18T04:51Z 未变（静默 159 天）（退役零复活；—） | 🟢 RETIRED 维持 ／ 🟢 RETIRED（12-02 复核未复活；12-11 维持） | 无复活 |

### 3.5 知识工程/本体域（4 条，2026-12-27 补建 OpenViking 行）

| 组件 | 基线 | 上游现况 | 判级 | 处置 |
| ------ | ------ | ---------- | ------ | ------ |
| FIBO (edmcouncil) | fibo-01..03 系列深读 | 标准本体稳定 ／ master_2026Q3...master 3c（12-02 复核持平）；12-22 复测：持平维持：compare master_2026Q3...master ahead_by=3 不变；pushed_at 2026-10-27T20:13Z 未变；12-24 复测：compare master_2026Q3...master ahead_by=9（12-22 读数 3→9，窗 +6；GitHub-2266／2267／2271 三条本体约束与文档订正，另 3 个 merge 提交）；pushed_at 2026-12-22T21:18Z（主干前进；9（窗 +6）） | 🟢 ／ 🟢 标准本体稳定 | 无动作 |
| openagentontology (CWNApps) | v0.2.0 复刻报告 ／ （p1-2a） | **11-17T20:13 push（复活）**——增量已查（2026-11-22 第二轮）：since 11-17 仅 **1 commit**（09706eac「Add the nail-before-hammer Frame rule to CLAUDE.md」，纯文档） ／ **复活（11-23 实测）**：11-17 push 1c（纯文档 CLAUDE.md）；v0.2.0...main 8c（12-02 复核零新 push） ／ 12-17 复查静默 30 天（11-17 后零新 push），复活观察维持；12-22 复测：复活观察维持：pushed_at 2026-11-17T20:13Z 未变（静默 35 天；90 天线 2027-02-15）；12-24 复测：复活观察维持：pushed_at 2026-11-17T20:13Z 未变（静默 37 天；90 天线 2027-02-15）（零变化；—） | 🟢 微增量（1c 文档），观察线维持 ／ 🟢 退出 RETIRED 回复活观察 | 90 天静默线自 11-17 起算（至 2027-02-15）；v0.2.0 未变；复活条款生效实例登记 ／ 复活条款触发回观察名单；后续增量按新增量重判级 |
| os-taxonomy | v1.0.0（本地快照型） | —；12-22 复测：静默维持：pushed_at 2026-11-30T14:32Z 未变（静默 22 天）；compare fc060c46...main ahead_by=220 持平；12-24 复测：静默维持：pushed_at 2026-11-30T14:32Z 未变；compare fc060c46...main ahead_by=220 持平（零变化；220（+0）） | 🟢 | 无动作（2026-12-05 核实：公开仓 withmarbleapp/os-taxonomy，见附录 A 第 23 条） |
| OpenViking（volcengine/OpenViking） | 此前从未入账（L058 于 2026-12-22 做过源码级吸收，规格 `2026-12-22-openviking-team-context-absorption.md`，没有建行，见 §七 勘误 #36） | tag v0.5.10 `99824bb7`→**v0.6.0** `b8340cc3`（2026-12-24 发布）；main `a5b735a4`（2026-12-27T02:54:52Z）；12-27 源码级差量 18 条（吸收总账 L063） | 🔴 首次建行（差量已同轮收口） | L058 落地 19 条；L063 增量裁决：收缩吸收 9、等效印证 5、记档待定 1、不吸收 3，未落地项在 L063 表二；许可证 AGPL-3.0，只借鉴机制思想、不复制源码 |

### 3.6 工具链域（12 条，2026-12-27 吸收轮 L064 补建 Quint/Z3/Lean 4 跟踪行）

| 组件 | 基线 | 上游现况 | 判级 | 处置 |
| ------ | ------ | ---------- | ------ | ------ |
| ATT&CK（方法论坐标系） | v20.0（10-27 刷） | **v20.1**（11-05 STIX 补丁版发布） ／ v20.1 仍最新（`mitre-attack/attack-stix-data` tag 顶 v20.1，12-02 复核持平）；12-22 复测：v20.1 仍 tag 顶（v20.0、v19.2 次之）；pushed_at 2026-11-05T16:45Z 未变；12-24 复测：v20.1→v20.2（`mitre-attack/attack-stix-data` tag v20.2，2026-12-23T18:08:41Z）；v20.1...v20.2 为 2c／13 文件；官方称 Agile release：新增 ARTEX（S9069）、VAPOR PANDA（G1060）等 2 个组、3 个战役、1 个软件，techniques 零增改；坐标系落点 security-tool-landscape-tracking 仍在 v20.1（发版；2c） | 🟢 微增量（坐标系补丁） ／ 🟢 已落地 | 落点 security-tool-landscape-tracking 刷新=欠账（低优先，见 §五）（2026-12-05 核实：技能正文已刷到 v20.1，见附录 A 第 32 条） |
| DeepInfer | 5537415（10-25 快照） ／ 5537415（10-25 快照；11-29 delta 收口，报告 `~/.hermes/shared/research/deepinfer-delta-20261129/REPORT.md`，203 行；VERDICT.md 已落基线目录） | 0 落后 ／ main +1c；**集成分支 nv-dev 29c**（12-02 复核持平；末 push 11-19） ／ **12-11 复测：main +2c**（窗） ／ **12-14 复测：main +6c**（锚 5537415 后；nv-dev 29c 自 11-19 停滞），欠账（无 VERDICT）维持 ／ **12-17 复测：main +7c**（窗 +1c，12-16 当日一提交；nv-dev 29c 停滞）；12-22 复测：持平维持：compare 5537415...main ahead_by=7 不变（头 cdd32f0ce5 2026-12-16T04:16Z）；nv-dev 29c 持平；pushed_at 2026-12-16T04:18Z；12-24 复测：持平维持：compare 5537415...main ahead_by=7 不变（头 cdd32f0ce5）；nv-dev 29c 持平；pushed_at 2026-12-16T04:18Z 未变（零变化；7（+0）） | 🟢 | **欠账：调研未收口**（无 VERDICT，按需派卡）（2026-12-05 核实：delta 报告 deepinfer-delta-20261129/REPORT.md 已在，见附录 A 第 25 条） |
| deepseek-recipe | 935817c（10-20 快照） | 0 落后 ／ origin/main=935817c（identical，12-02 复核；仓名 `deepseek-ai/deepseek-recipe`）；12-22 复测：快照新鲜维持：compare 935817c...main ahead_by=0（identical）；pushed_at 2026-10-19T17:51Z 未变；12-24 复测：快照新鲜维持：compare 935817c...main ahead_by=0（identical）；pushed_at 2026-10-19T17:51Z 未变（零变化；0（+0）） | 🟢 ／ 🟢 快照新鲜 | 同上 |
| openclaw-sec-skills (Batman0506) | RETIRED 10-28 ／ 概念引用 | 末 push 06-25（11-13 复查 141 天静默） ／ 末 push 06-25（12-02 静默 160 天） ／ 12-11 复查静默 169 天，无复活 ／ 12-17 复查静默 175 天，无复活；12-22 复测：RETIRED 维持零复活：pushed_at 2026-06-25T03:27Z 未变（静默 180 天）；352 星；12-24 复测：RETIRED 维持零复活：pushed_at 2026-06-25T03:27Z 未变（静默 182 天）（退役零复活；—） | 🟢 RETIRED 维持 ／ 🟢 RETIRED（12-02 复核未复活；12-11 维持） | 无复活 ／ 档案保留 |
| Sonic Harness（蛙池） | 机制分析 S1-S12（10-22） | 闭源无 repo ／ 无公开 repo（闭源产品）；12-22 复测：未采集（闭源产品线无公开通道，行内既定定性，非本次通道故障）；机制层已吸收完结不变；12-24 复测：未采集（闭源产品线无公开通道，行内既定定性，非本次通道故障）（未采集；—） | 🟢 机制层已吸收 | 完结 |
| agent-desktop（vercel-labs） | 1.3.1（11-17 升级） | **1.4.0**（12-01 发版；12-03T03:28 仍 push） ／ **12-11 复测：1.4.0→v1.4.1**（12-09T23:20Z 发；本机 1.4.0 落后一版） ／ 12-17 复测：npm latest 1.4.1 持平（repo 12-16 有 push 未发版）；本机 1.4.1 持平；12-22 复测：npm latest 1.4.1 持平；repo main v1.4.1...main ahead_by=73 未发版（pushed_at 12-22T08:07Z 当日）；本机 agent-desktop --version=1.4.1；版本轴已对齐（npm=本机=1.4.1）；12-24 复测：npm latest 1.4.1 持平；v1.4.1...main ahead_by=73 持平（未发版）；pushed_at 12-23T05:49Z 落非 main 分支；本机 agent-desktop --version=1.4.1（零变化；73（+0）） | 🟡 minor 落后一版 → **当日升级**；12-11：再落后一版（v1.4.1），升级属宿主操作本批只登记（用户 2026-12-06 口径） → 🟢（12-22 由 🟡 变） | ✅ 2026-12-03 升级 1.3.1→1.4.0：status ok=true（9 surfaces，230 refs，accessibility granted）；sandbox list 正常（breaking=guest agent 替代 SSH 通道，沙箱架构变更，能力差异见 §4.9） |
| WeKnora（Tencent） | 在产 v0.9.0（11-17 登记） | **在产 v0.9.1（12-03 升级落地）**；上游 v0.9.1=11-24 发版，38k+ 星 ／ 12-11 复测持平（在产=最新 release；main 已攒 396c 未发版） ／ **12-14 复测：v0.9.1...main 420c**（+24c 未发版，上游发版节奏问题记档；在产=最新 release 维持） ／ **12-17 复测：v0.9.1...main 454c**（窗 +34c 未发版；在产＝最新 release 维持，三容器 healthy）；12-22 复测：v0.9.1（2026-11-24T07:37Z 发）仍 latest；v0.9.1...main ahead_by=502（窗 +48c 未发版）；pushed_at 12-22T03:38Z 当日；在产=最新 release 维持；12-24 复测：v0.9.1 仍最新 release（2026-11-24T07:37Z）；v0.9.1...main ahead_by=520（12-22 读数 502→520，窗 +18 未发版）；main 头 3d8a814284（2026-12-23T09:21Z）；在产容器 v0.9.1 三件 healthy（主干前进；520（窗 +18）） | 🟢 **升级闭环（12-03）** | ✅ 变更流程全走：备份（pg_dumpall 1.2G+compose/.env）→ env 切 v0.9.1 → 三镜像入库（**坑×2 已沉淀 selfhosted-upgrade-orch skill**：①轩辕加速器繁忙拒拉→crane 直连 docker.io 旁路；②crane pull 默认取 amd64 变体致 QEMU 崩（docreader grpc_health_probe SIGSEGV/app SIGSEGV）→ `--platform=linux/arm64` 重拉修复）→ 滚动重建 5 容器 healthy → 数据对账（kb/knowledges 与基线精确一致，chunks/embeddings 增长=升级前导入队列解析尾部补全）→ health ok+生产检索冒烟命中；docreader healthcheck 换 TCP 探测（docker-compose.override.yml，amd64 包 grpc_health_probe SIGSEGV，上游修复后可撤）；v0.9.0 镜像+dump 保留为回退资产；docker-compose.yml.bak-* 在位 |
| LoopForge（Tencent） | 首次登记（12-03；基线锚 fd039e51，微信文触发源码调研 20261128-loopforge-selfhost-article/） | 6241 星；tag **v0.4.3**；12-03T12:34 仍 push ／ **12-06 实测：v0.4.4 已发**（12-05T15:37Z；v0.4.3...v0.4.4 152c，v0.4.4=main 头；登记锚 fd039e51 后 149c） ／ **12-11 复测：v0.4.5 已发**（12-06T20:03Z；新 tag 后 +54c） ／ **12-14 复测：v0.4.5...main 51c**（无新 tag；读数 54→51c 倒挂勘疑——ahead_by 正常只增不减，疑 12-11 的 54c 系报告窗锚口径或 main 有回滚提交，本窗以 51c 为准，下轮对齐口径复核） ／ **12-17 复测：v0.4.5...main 52c**（窗 +1c；无新 tag）；12-14 记的「54→51 倒挂」定谳＝12-11 的 54c 是把 compare 基线错写成 v0.4.4 的读数（v0.4.4...v0.4.5 恰 3c），非 main 回滚（勘误 #32）；12-22 复测：新 release v0.4.6（2026-12-20T11:09Z 发，恰钉 main 头 86bcbcd7cc 12-20T10:26Z）；v0.4.5...main ahead_by=54；pushed_at 12-22T03:53Z；v0.4.5 后 54c 增量已由 v0.4.6 收编、内容未读，🔴 维持；12-24 复测：v0.4.6 持平（2026-12-20T11:09Z）；v0.4.5...main ahead_by=59（12-22 读数 54→59，窗 +5）、v0.4.6...main 5c 未发版（含路径穿越与嵌套 LOOP 私有可见性修复 #2217）；main 头 8bea1b5472（2026-12-24T07:28Z）（主干前进；v0.4.5 后 59（窗 +5）／v0.4.6 后 5） | 🟢 新登记观察线→**🔴 候选（12-06）→🟢 delta 已收口（12-06 同日晚，报告 `aistudio-delta-evidence-20261206/loopforge/REPORT.md` 128 行）**：149c／939 文件 +78,827/−8,719（台账「触 300 封顶」系 GitHub compare API 返回上限，已在报告更正）；**两轮已吸收面零同步义务**（首轮四落点上游仅 i18n 级改动、第二轮锚机制全在位仅行漂移）；#1692 大提交（审批/执行机器/项目凭据）合入 4 天后整笔回滚（5d71907），后续参考该面以回滚后状态为准；`runner_dispatch.go:778` 起门禁命令传责任用户 git token，与本仓「gate 不持密钥」相反，本仓更严维持并记档→**🔴（12-11）：新 tag v0.4.5+54c 再过线** | selfhost 部署文章触发的机制调研（assertless 变异探针已落地 scripts/probe.py）；上游活跃，下轮查 tag ／ 12-06 二轮：必吸收 0、可选 3（暂停×门禁竞态自检、条件路由字段进 P024 回看参照、宿主 cron 首跑语义核对进 12-28 回看批）、记档 6、不吸收 4；下次锚=v0.4.4（即报告窗口末 main 头）或新 tag；**12-11 第一波 delta 已完成**：必吸收 2，报告在 `/Volumes/YOURVOLUME/home-lab/aistudio-delta-evidence-20261211/`，裁决记吸收总账 L045 |
| RAGFlow（infiniflow） | 选型对比线（11-13，落选 WeKnora） | **v1.0.0**（不变）；11-22T13:07 仍 push，94.5k 星 ／ **12-11 复测：v1.0.0→v1.1.0**（12-07T11:54Z 发，跨 minor；选型完结不跟进，记档）；12-22 复测：选型完结维持：最新 stable 仍 v1.1.0（2026-12-07T11:54Z）；releases 次位 v1.0.0；pushed_at 12-22T13:57Z（repo 活跃但选型完结不跟进）；12-24 复测：选型完结维持：最新 stable 仍 v1.1.0（2026-12-07T11:54Z）；pushed_at 2026-12-24T13:08Z（仓活跃，选型完结不跟）（零变化；—） | 🟢 选型完结 | 结论维持 WeKnora；版本轴登记备将来复评，不跟进 |
| Quint（`quint-co/quint`，npm `@informalsystems/quint`） | 本轮首次调研登记（2026-12-27，L064）：v0.35.1 钉版源码与官方 `skills/quint` 规范源码级通读 | npm `@informalsystems/quint` latest **0.35.1**（Apache-2.0，2026-12-27 `npm view` 实测＝本批离线模拟所用版本）；GitHub 仓已迁至 `quint-co/quint`；仓内置 Veil/Lean 4 证明桥（`quint verify --backend veil --proofs`）源码级核实 | 🟢 基线即最新 | 吸收落地中（L064，规格 `docs/superpowers/specs/2026-12-27-formal-contract-receipt-absorption.md`）：列流转多步派发 `.qnt` 模型＋自写薄 ITF 解码回放真实 TS 代码（抽样 `quint run --backend rust` 离线已实测可用，TLC 缺 Apalache jar 未跑通记 P365）；下次刷新触发＝npm latest 过 0.35.1 或 P365 启动 |
| Z3（`Z3Prover/z3`，SMT 约束求解器） | 本轮首次在册登记（2026-12-27，L064）：本机部署在产核查＋晋级与权限反证建模 | GitHub releases/latest tag **z3-5.5.0**（发布于 2026-12-05T00:32:38Z，2026-12-27 API 实测）；本机 `/opt/homebrew/bin/z3` 为 **5.5.0**（与上游一致）；注意 Python 包 `z3` 仅 Homebrew Python 3.15 有，跨解释器走命令行 SMT-LIB | 🟢 同步（本机＝上游） | 收缩吸收落地中（L064）：对试用期晋级规则与权限规则做约束反证与反例复现（`unknown`/超时判不通过，配纯 TS 全域对拍）；不入 npm 依赖 |
| Lean 4（`leanprover/lean4`） | 本轮首次在册登记（2026-12-27，L064）：形式化证明内核与多智能体证明生态源码/论文调研（Veil `TrustAudit.lean` 等） | GitHub releases/latest tag **v4.37.1**（发布于 2026-12-17T13:52:55Z，2026-12-27 API 实测）；本机系统 PATH 原无 `lean`/`lake`/`elan`（2026-12-27 `which` 实测）；**2026-12-28 工具链落位外置盘**（3.3GB，不进系统 PATH，安装位置记在仓内规格 `docs/superpowers/specs/2026-12-27-formal-contract-receipt-absorption.md` 的「工具链实测前提」；官方包 690,173,677 字节经加速镜像 `gh-proxy.com`／`gh.ddlc.top` 分段取回，SHA256 与 GitHub 官方接口一致） | 🟢 工具链已落位外置盘（不在系统 PATH） | 离线小试完成（2026-12-28，L064，规格验证段第 9 小节）：347 行模型证明内核核验退出码 0、用时 3.3 秒、只依赖标准公理，4 个变异探针全部被抓住；仍记档待定（L064 表二 P365/P366）——不设仓库常驻 Lean 编译门（宏代码执行风险＋公理/`implemented_by` 审计前提）；Quint Veil 桥另见 Quint 行；下次刷新触发＝上游 releases/latest 过 v4.37.1 或 P366 启动 |

### 3.7 EDA 工具链域（3 条，2026-11-17 首次登记）

> 来源：20261111-aieda-team-refresh（report-4-agentic-infra-ledger.md，485 条原料）引用的开源组件线。均无本机部署，按需观察。

| 组件 | 基线 | 上游现况（11-17 实测） | 判级 | 处置 |
| ------ | ------ | ---------- | ------ | ------ |
| Xschem（StefanSchippers/xschem） | 调研引用（11-11，原理图工具） | 3.4.7（12-03 仍 push，519 星） ／ 12-17 复测：3.4.7 持平；master 12-15 有新 push（PR #521 长路径可读性修复），未发版；12-22 复测：滚动 push 未发版：pushed_at 2026-12-19T02:22Z（上轮 12-15）；master 头 e21a076c3f（12-19T02:22Z）；529 星；12-24 复测：零变化：pushed_at 2026-12-19T02:22Z 与 master 头 e21a076c3f 未变；tag 顶仍 3.4.7（零变化；—） | 🟡 观察线 | EDA 域按需；无本机依赖不跟进 |
| open_pdks（**fossi-foundation/open-pdks**，原 RTimothyEdwards 改名） | 调研引用（PDK 部署工具） | 12-03T08:37 仍 push，468 星（tag mpw-one-b 老式命名） ／ **12-11 复测：有新 push**（零 tag/零 release 变化，观察线维持） ／ 12-17 复测：12-15T18:51Z 有新 push，零 tag 零 release 维持；12-22 复测：又有新 push：pushed_at 2026-12-19T11:03Z（上轮 12-15T18:51Z）；零 tag 零 release 维持；475 星；12-24 复测：又有新 push：pushed_at 2026-12-23T15:33Z（上轮 12-19T11:03Z），12-19 至 12-23 共 3 提交（PR #615 atto 前缀订正等）；零 tag 零 release 维持；476 星（主干前进；3 提交（12-19 至 12-23）） | 🟡 观察线 | 同上；版本轴查新 org 路径 |
| stdf_mcp（henryxu21/stdf_mcp） | 调研引用（EDA 域唯一 MCP 服务器，STDF 数据工具） | 末 push 2025-12-06（**362 天静默**）；12-11 复查 370 天静默，零复活 ／ 12-17 复查静默 376 天，零复活；12-22 复测：RETIRED 维持零复活：pushed_at 2025-12-06T00:55Z 未变（静默 381 天）；2 星；12-24 复测：RETIRED 维持零复活：pushed_at 2025-12-06T00:55Z 未变（静默 383 天）（退役零复活；—） | 🟢 **RETIRED 2026-11-17**（12-11 维持） | 90 天线判退役；EDA 报告结论「STDF MCP 可落地」需标静默前提 |

### 3.8 数据栈域（1 条，2026-12-03 首次登记）

> 来源：20261202-nacos-agent-plugin（REPORT.md+本地 clone+lab 实测，99 处 github 引用）。

| 组件 | 基线 | 上游现况（12-03 实测） | 判级 | 处置 |
| ------ | ------ | ---------- | ------ | ------ |
| nacos-plugin（nacos-group/nacos-plugin） | 首次登记（12-03；本地 clone + lab-results.json，调研 20261202-nacos-agent-plugin/） | 284 星；末 push 11-20；tag nacos-ai-registry-v0.1.1（调研版本面 0.3.0/nacos 3.3.1） ／ 12-17 复测：末 push 11-20 持平（静默 26 天）；12-22 复测：静默维持：pushed_at 2026-11-20T06:32Z 未变（静默 32 天）；tag 顶 nacos-ai-registry-v0.1.1；285 星；12-24 复测：仓库 pushed_at 2026-12-23T07:59Z 是 PR #197「[Agent Plugins] Fix Skill upload verification and prepare 0.1.2」的分支 push（分支 codex/agent-plugin-0.1.2 指向 develop，open 未合，1 提交／52 文件）；默认分支 develop 头仍 e465d4822e（11-20）；tag 顶仍 nacos-ai-registry-v0.1.1；不计发版（主干前进（仅 PR 分支）；默认分支 +0） | 🟢 新登记观察线 | 数据栈域（nacos 3.3.1 配套 agent 插件）；本地 clone 在调研目录内；上游 13 天静默，下轮查 pushed |

### 3.9 Ycode 借鉴的编码工具域（19 条，2026-12-06 首次登记；2026-12-27 吸收轮补建 5 行）

> 登记缘由：Ycode（zcode 分叉）借鉴的编码工具自 2026-10-18 能力调研后整条没做过增量调研，而技术组件台账 51 行里此前没有一行是编码工具——历次「台账刷新」都碰不到这条线（结构性漏，spec `2026-12-06-tech-ledger-refresh-studio-v0839.md` 变更第 12 条）。本轮九个开源工具基线→最新实测（报告 `aistudio-delta-evidence-20261206/ycode-tools/REPORT.md` 356 行），五个闭源/产品线来源补测（同目录 REPORT2.md 190 行）。能力增量合计 81+14 条。判级口径：本域以「能力增量是否值得跟进」为准，tag 提交数只作参考。

| 组件 | 基线（2026-10-18 能力调研） | 上游现况（12-06 实测） | 判级/差异 | 处置 |
| ------ | ------ | ---------- | ------ | ------ |
| Claude Code（anthropics/claude-code，npm） | v2.1.300（2026-10-18 能力矩阵） | **v2.1.337**（npm 12-04T17:10Z；37 个版本轴）；检出缓存 v2.1.332＋333-337 取 gh releases ／ **12-11 复测：2.1.337→2.1.341** ／ **12-14 复测：2.1.341→2.1.346**（npm latest/next 合流 12-11T18:45Z；stable 通道仍钉 2.1.332），维持 🔴 ／ **12-17 复测：2.1.346→2.1.348**（npm 12-15T17:10Z；next 2.1.349 在途；stable 通道解钉 2.1.332→2.1.345）；12-22 复测：npm latest=next=2.1.355（2026-12-22T05:55Z 发）；stable=2.1.352（12-17T18:35Z，再解钉一档）；gh releases 2.1.353（12-18）／2.1.354（12-21）／2.1.355（12-22）；本机 claude --version=2.1.355=latest；12-24 复测：npm latest=next=2.1.358（2026-12-24T03:45:46Z；窗内 2.1.356／2.1.357／2.1.358 三版）；stable 仍 2.1.352；本机 claude --version=2.1.357（落后一版）（发版；—） | 🔴 大增量（14 条）；12-11 维持 🔴 | 等效印证 1（`permissions.denyInsteadOfPrompting` 2.1.319——zcode 结构性只拒不挂：DenyPermissionBroker `vendor/zcode/.../permission/broker.ts:24-39`＋超时折 deny `permission-flow.ts:342,350`）；必吸收级挂卡 1（hooks `onFailure:"block"` 2.1.328-330，四家汇流，回看 2027-01-06）；可选 3（PreSkillShellCommand 2.1.332 技能内联 shell 拦截、MCP server 供技能、`blockWritesOutsideWorkingDirectories` 2.1.314）；记档 2、不吸收 1（企业网关/Admin Console 族） |
| Codex（openai/codex，npm @openai/codex） | rust-v0.162.1 | **rust-v0.174.0**（12-04 发；alpha 线至 0.176.0-alpha.20；区间 1951c） ／ **12-11 复测：rust-v0.174.0→0.175.0** ／ **12-14 复测：rust-v0.175.0→0.177.4**（3 天 5 个 stable：0.176.1/0.177.0/0.177.1/0.177.3/0.177.4；alpha 0.178.0-alpha.5 在途），维持 🔴 ／ **12-17 复测：0.177.4→0.178.0**（npm 12-15T22:19Z；alpha 0.180.0-alpha.2）；12-22 复测：npm latest=0.179.0（0.178.0→0.179.0 新档）；alpha=0.180.0-alpha.27；本机 npm -g 0.178.0（落后一版）；12-24 复测：npm latest 0.179.0→0.180.0（2026-12-23T01:52:57Z，跨 minor；rust-v0.179.0...rust-v0.180.0 为 168c，文件数 300 封顶）；alpha=0.181.0-alpha.15；本机 npm -g 0.179.0（落后一版）（发版；168c（0.179.0 后）） | 🔴 大增量（10 条）；12-11 维持 🔴 | 可选 1（插件归档签名＋摘要验证 0.174.0 #63487/#63489——swarm-yuan 侧已记 P124）；等效印证 1（exec 遵守审批 #63515 与补丁 766 同向）；记档 3（Guardian v3 reviewer、statusline provider 注册制、code-mode）；不吸收 2（SPIFFE、tcp-tunnel） |
| Kimi Code | 2.1.1 | **2.9.0**（canary 2.9.1 在途 89c） ／ **12-11 复测：2.9.0→2.10.0**（gh tag；npm latest 2.9.1 滞后） ／ **12-14 复测：stable 停 2.10.0**（4 天＋；仅 canary 2.11.0-canary.20261214020135 当日在途），判级 🔴→**🟡**（stable 面停滞，canary 切 stable 再回 🔴） ／ **12-17 复测：stable 2.10.0→2.10.1**（gh 12-15T14:31Z；npm latest 同步到 2.10.1，滞后解除；canary 2.11 在途）；12-22 复测：npm latest=2.10.2（2026-12-21T14:01Z 发）；canary=2.11.0-canary.20261222020259（每日 canary 在途）；gh tags 顶三档均 2.11.0-canary.*；pushed_at 12-22T15:56Z；12-24 复测：npm latest 2.10.2→2.11.0（2026-12-23T10:19:06Z，跨 minor；8 条 Minor Changes、72 条 Patch Changes）；canary=2.12.0-canary.20261224025742；pushed_at 12-24T13:51Z（发版；—） | 🔴 大增量（12 条）；12-11 维持 🔴；**12-17 回 🔴**（stable 停滞解除，行内条件触发） | 不吸收 1（只读 Bash 静态验证自动放行 2.8.0——与本仓补丁 766「非 yolo 一律不自动放行」纪律相反）；等效印证 1（子代理自发派生默认关闭 2.3.2——zcode 子 runtime 硬禁 `subagent.ts:366-368`，更严）；可选 2（跨工具会话导入适配器 2.4.0 /import-sessions、Context usage 逐项明细）；记档 1（SSH host 配置） |
| MiniMax Code | v0.6.5 | **v0.7.2**（main 已发 0.8.0 未打 tag `009354d`） ／ **12-11 复测：v0.7.2→v0.8.5** ／ 12-17 复测：v0.8.5 持平（tag 面停 10 天；main +7c）；12-22 复测：tag 顶仍 v0.8.5；v0.8.5...main ahead_by=8（窗 +1c；头 83d6ef829e 2026-12-18T09:00Z）；pushed_at 2026-12-18T12:31Z；12-24 复测：零变化：tag 顶仍 v0.8.5（2026-12-07T17:36Z）；v0.8.5...main ahead_by=8 持平；main 头 83d6ef829e 未动；pushed_at 2026-12-18T12:31Z 未变（零变化；8（+0）） | 🟡 中增量（7 条）→**🔴（12-11）：tag 跨 0.7→0.8**→**🟡（12-14 批注已降：tag 面停滞；12-17 对齐本单元，本窗维持 🟡）** | 可选 2（PTC beta 0.7.2——Code Mode 汇流第五家、requestMedia 图片预算＋413 降级重发）；记档 1（Plugin V1 公共校验器 schema）；PTC 汇流面与 dsh/codex/CC/CB 合并跟踪；12-11 三轮收口：v0.7.2→v0.8.5 必吸收 2 审计型挂卡（P183 write 防覆盖守卫——先审计本仓 v0.8.28 文件覆盖防护的未读/外部改动两态、P184 失能 Skill 经 tool_search 解锁洞修——先审计本仓/zcode 同型洞）；PTC beta→默认开（0.8.5）回填 P128 五家汇流同向证据；bash timeout_ms 契约与 ACP 扩面记档 ／ **12-14 复测：v0.8.5 后 tag 面停 9 天**（仓仍 push 零新 tag；仓名订正 MiniMax-AI/minimax-code），判级 🔴→**🟡** |
| mimo（XiaomiMiMo/MiMo-Code） | 基线无条目，本轮首测 | opencode 分叉（PR #2591 改名实证）；**v0.1.15→v0.1.18**（11-27）；MiMo Desktop 以它为内核 ／ 12-17 复测：v0.1.18 持平；main +7c 未发版；12-22 复测：tag 顶仍 v0.1.18；v0.1.18...main ahead_by=12（窗 +5c 未发版）；pushed_at 2026-12-21T13:10Z；12-24 复测：tag 顶仍 v0.1.18；v0.1.18...main ahead_by=14（12-22 读数 12→14，窗 +2）；main 头 c11969e2bf（2026-12-24T12:10Z）；pushed_at 12-24T12:26Z；compare 差值 +2 与按时间列出的 3 条提交对不上，以 compare 为准，原因未查（待核）（主干前进；14（窗 +2）） | 🟢 新登记观察线（首测） | 可选 3（/compose-next 六段式、MCP 懒加载、技能动态发现）；记档 1（dream/distill 记忆自演化——与本仓 dreaming 机制同名异构，对照参照） |
| Qwen Code（QwenLM/qwen-code） | 基线无条目，本轮首测 | 阿里开源终端 agent（31k stars，非 fork）已平台化；**约 v0.25.3→v0.29.4**（12-04；另有 v1.0.0-preview.2 线） ／ **12-11 复测：v0.29.4→v0.29.8** ／ **12-14 复测：v0.29.8→v0.30.0**（12-13T19:15Z 发，首跨 0.30；npm 包名订正 @qwen-code/qwen-code——行内 -cli 后缀 404；v1.0.0-preview 线两周期未动），观察线维持、按 🟡 中增量记 ／ **12-17 复测：0.30.0→0.30.3**（12-15T19:43Z，三天三档；main +414c）；12-22 复测：v0.30.3→v0.30.9（12-20T18:54Z）→v0.31.0（2026-12-22T05:29Z 发，跨 minor 0.30→0.31）；npm latest=0.31.0；v0.30.3...main ahead_by=1200（头 b360684298 2026-12-22T15:57Z）；releases/latest 被 sdk-typescript-v0.1.60 子包占位（产品轴以 v0.31.0 tag 为准）；12-24 复测：v0.31.0→v0.31.1（2026-12-24T08:30:07Z；v0.31.0...v0.31.1 为 252c，文件数 300 封顶，发布说明自述无已知破坏性变更）；另有 nightly 预发布 v0.31.0-nightly.20261224；npm latest=0.31.1；v0.31.0...main ahead_by=321、v0.30.3...main 1457；main 头 f38c93f442（2026-12-24T13:43Z）（发版；252c（v0.31.0 后）） | 🟢 新登记观察线（首测，🔴 能量） → 🔴（12-22 由 🟢 变：跨 minor v0.31.0＋主干 1200c） | 必吸收级挂卡 1（hooks `onFailure:"block"` #18975，与 CC 2.1.328-330、codex 0.173.0 #62831 四家汇流——执行层强制不变量；回看 2027-01-06）；可选 1（PreToolUse 并发 −79.7%）；可选 1（worktree 快照/记忆迁移） |
| deepseek-harness（dsh） | dsh-v0.2.1-alpha.2 | alpha 通道 **0.2.3-alpha.4**（npm 12-05T14:21Z）；latest=next=0.2.2-rc.5 持平（alpha 照旧不追） ／ **12-14 复测：alpha=0.3.0-alpha.1**（12-11；latest=next 已跳 0.3.0-rc.1，详见 §3.2 DSH 行 12-14 从句） ／ **12-17 复测：latest=next=0.3.0-rc.3**（rc.2 12-14、rc.3 12-16；rc.3 CUA 默认开），alpha 0.3.0-alpha.1 持平；12-22 复测：alpha=0.3.0-alpha.1 持平；latest=next=0.3.0-rc.4（rc 线再进一档，0.3.0 线并入 §3.2 DSH 主行跟踪）；12-24 复测：alpha=0.3.0-alpha.1→0.4.0-alpha.1（npm 2026-12-23T14:38:31Z，跨 minor）；latest=0.3.0-rc.4 持平、next=0.3.0-rc.5（rc 线再进一档，并入 §3.2 DSH 主行跟踪）；0.4.0 的破坏面（Cordis 键名分隔符由 `.` 改 `:`、Session fork 接口重构、移除 workflow 与 Ralph 工具等）见仓外 report.md 3.1；是否单列升 🔴 待持有人裁决（发版；—） | 🟡 alpha 通道前进（6 条）；12-14 维持 🟡（0.3.0 线进位并入 DSH 主行跟踪） | 可选 1（CUA 系统指针征询＋动作间输入间隙——与 003/005/007 同 face，broker 词表两方法）；记档 2（评审线程分层 forge、liveshare/remote-config 无需求方）；不吸收 1（评审线程族整批） |
| dsh-context（bowenliang123） | 此前从未入账（新线） | **v0.90.1**；第三方 DeepSeek Harness 上下文洞察插件（host 半 Cordis 插件＋client 半浏览器 bundle），dsh 官方实名推荐；漏账原因＝upstream 符号链接 2026-10-21 才建，晚于 10-18 扫描 ／ **12-11 复测：v0.90.1→v0.92.0** ／ **12-14 复测：v0.92.0→v0.95.0**（三天四连发 v0.93/v0.94/v0.94.1/v0.95.0），观察线维持 ／ **12-17 复测：v0.95.0→v0.96.0**（gh 12-16T08:59Z；另有 0.95.1/2/3 三连 12-14）；12-22 复测：v0.96.0→v0.97.0（12-17T15:41Z）→v0.98.0（12-21T12:13Z）→v0.99.0（2026-12-22T01:37Z）三连；pushed_at 12-22T15:17Z 当日；12-24 复测：v0.99.0→v0.99.1（2026-12-23T05:42:06Z；v0.99.0...v0.99.1 为 40c）；main 头 a6c91d08ca（2026-12-24T12:34Z）；pushed_at 12-24T13:45Z；观察线先例维持（发版；40c） | 🟢 新登记观察线（首测） | 可选 1（上下文组成环形图＋逐项明细进上下文档案页签）；与仓内四层上下文计量面（obs-signals contextReads）同域对照 |
| dsh-TUI | v0.15.0 | **v0.20.2** ／ **12-14 复测：v0.20.2→v0.21.2**（v0.21.0/1/2 三连；当日仍 push，本域活跃度最高；仓名锚定 ccch1mneyyy/dsh-TUI） ／ **12-17 复测：v0.21.2→v0.21.3**（12-15T07:22Z；安装器 Node 门槛上调）；12-22 复测：v0.21.3 仍 latest（12-15T07:22Z 持平）；pushed_at 12-22T15:59Z 当日（tag 面停 7 天，主干活跃）；本机 npm -g dsh-tui 0.21.3=latest；12-24 复测：v0.21.3 仍最新 release（npm 同，2026-12-15T07:22Z）；主干活跃：pushed_at 12-24T13:50Z（main 头 24de0b5bf3，2026-12-23T10:25Z），tag 面停 9 天；本机 npm -g 0.21.3（零变化；—） | 🟡 大版本轴前进（10 条）；12-14 维持 🟡 | 记档 2（三类等待统一通知器、`/update` 一体升级）；其余为 TUI 形态层，无对口落点 |
| multica | v0.6.2 | **v0.14.1** ／ **12-11 复测：v0.14.1→v0.14.3** ／ **12-14 复测：v0.14.3→v0.15.0**（12-11 单 minor，节奏较 v0.14 系三连发明显放缓），判级 🔴→**🟡** ／ **12-17 复测：v0.15.0→v0.16.1**（12-16T10:10Z；0.15.1→0.16.0→0.16.1 三连，跨 minor）；12-22 复测：v0.16.1→v0.17.0（2026-12-18T09:39Z）→v0.17.1（12-21T09:58Z）跨 minor 两连；pushed_at 12-22T15:57Z 当日；12-24 复测：v0.17.1→v0.17.2（2026-12-23T10:20Z）→v0.17.3（2026-12-24T09:59Z）两连；pushed_at 12-24T13:50Z（发版；—）；**12-27 源码级调研：v0.17.3→v0.17.4**（2026-12-25T09:54:29Z；快照提交 `568ef1a0`） | 🔴 大增量（10 条）；12-11 维持 🔴；**12-17 回 🔴**（跨 minor 三连发）；12-27 源码级差量同轮收口（吸收总账 L063） | 原记「可选 1」（Issue 依赖＋阻塞清零自动唤醒 0.13.0）：12-27 源码级核对为等效已有（看板依赖门、禁自环与写时拒环，`runtime/hermes_cli/kanban_db.py:1908-1963`），改记等效印证；12-27 源码级全量核对 18 条——吸收 5（本批全部落地，写路由一项只落三条路由、余项记档待定）、收缩吸收 12（落地 1 条：合并投递以实收为准；其余 11 条记档待定，见吸收总账 L063 表二）、等效印证 1；不吸收 1（guest/Free 配额族），另列显式不吸收 9 组 |
| Orca（stablyai/orca） | 基线无条目，12-27 首测 | 桌面侧编码智能体管理工具；最新正式版 **v1.4.323**（2026-12-25T17:04:15Z）；源码快照提交 `dff751cf`（仓内包版本仍写 1.4.214，不随发版抬高） | 🔴 首测（20 条裁决） | 吸收 2（工作树删除的身份围栏、代理调用者与真人角色解耦的敏感设置门禁——后者封住本仓一条越权链，补丁 839）；收缩吸收 12、等效印证 2、记档待定 1、不吸收 3；MIT |
| T3 Code（pingdotgg/t3code） | 基线无条目，12-27 首测 | **v0.1.18**（2026-12-26，发布说明标 2398 项变更）；此后 nightly 连发；源码快照提交 `23f6b94c` | 🔴 首测（18 条裁决） | 吸收 3（工作树破坏性操作前的状态门禁已落地；队列编辑保留附件、跨供应商上下文交接记档待定）；收缩吸收 13、记档待定 2；另列显式不吸收 12 组；MIT |
| Cindy（makecindy/cindy） | 基线无条目，12-27 首测 | **v0.1.206**（2026-12-25，按题给材料）；源码快照提交 `72fbf508` | 🔴 首测（18 条裁决） | 进总账：等效印证 7、记档待定 11（多为上游 hermes-agent 与 studio 的残余缺口）；另列显式不吸收 7 组；Apache-2.0 |
| Herdr（herdrdev/herdr） | 基线无条目，12-27 首测 | 最新 release **v0.9.5**（2026-10-14）；钉死主干 `fc0f99a5` 在其后约 32 个提交，`Cargo.toml` 仍写 0.9.5；跑在用户终端里的复用器与后台守护进程（Rust） | 🔴 首测（矩阵 5 条，另技能契约对照 1 组） | 进总账：记档待定 6（状态协议、多源仲裁、迟滞确认、等待协调器、屏幕规则、委托技能契约对齐）；另列显式不吸收 10 组；Apache-2.0 |
| cospan（keli-wen/cospan） | 基线无条目，12-27 首测 | **v0.2.6**（发布日 2026-12-20，按题给材料）；源码快照提交 `bc65fd98`（main，2026-12-24）；零运行时依赖的纯 ESM | 🔴 首测（16 条裁决） | 进总账：记档待定 14（返工反馈回注、评审器基线清单、取消树结算、异步作业回收契约等）、等效印证 1、不吸收 1（进程内脚本编排运行时）；MIT |
| routa | v0.19.0 | **零增量**（10-18 后 0 提交实测；最新 9dc7b7be 2026-10-14）；12-22 复测：死水维持：main 头 9dc7b7be（2026-10-14）未变；pushed_at 2026-11-11T02:55Z 未变（静默 41 天）；12-24 复测：死水维持：main 头 9dc7b7be8f（2026-10-14）未变；pushed_at 2026-11-11T02:55Z 未变（零变化；—） | 🟢 零增量维持 | 不吸收 0 项；维持观察 |
| Antigravity（Google，闭源产品线） | App 2.24.0／CLI 1.4.0 | **App 2.38.0／CLI 1.5.24**（锚=官方 changelog；Gemini 4 Argon→Neon 四代模型轴） ／ **12-11 复测：App 2.38.0→2.39.0**（CLI 轴本轮页面截断未采集） ／ **12-14 复测：App 2.39.0→2.40.0**（12-11；CLI 轴口径冲突记档——changelog 页 Latest=1.5.16（11-24）与行内 12-06 锚 1.5.24 不同轴，疑上轮取自产品内自报版本，不静默回填） ／ **12-17 复测：App 2.40.0→2.41.1**（12-15）；**CLI 1.5.30**（12-12）——12-14 记档的 CLI 轴口径冲突结案：changelog 页 Latest 与行内 12-06 锚同轴连续，当时的「不同轴」系页面滞后或截断误读（勘误 #32）；12-22 复测：App 2.41.1→2.41.2（changelog 页版本头实测）；CLI 1.5.30 持平（页面 CLI 段顶 1.5.30）；版本发布日期字段本轮未逐条抓取；12-24 复测：零变化：changelog 页版本头仍 App 2.41.2／CLI 1.5.30；版本发布日期字段本轮未抓取（零变化；—） | 🟡 产品线大增量（可选 3＋必吸收候选 1）；12-14 维持 🟡 | 必吸收级挂卡 1（`~/.agents/skills` 跨工具技能根——App 2.36.0＋CLI 1.5.16，行业标准根收敛信号，与 zcode 补丁 009 技能根同面；聚合器加一根与同名优先规则需走查，回看 2027-01-06）；可选 2（Knowledge Work 界面 2.30.0、PostToolUse overwriteResult）；记档 1（/swarm、run_workflow） |
| Qoder（阿里，闭源产品线） | 0.4.8 | **0.6.2**（12-02；changelog.qoder.cn 为准，docs md 滞后无版本号——双频道版本不一致已记档） ／ **12-11 复测：0.6.2→0.6.8** ／ **12-14 复测：0.6.8→0.6.9**（12-11「日常优化」微步）；12-22 复测：changelog 顶 0.6.11（2026-12-18，「自定义指令与云端建站」）；次位 0.6.9（12-11）、0.6.8（12-10）；0.6.10 未出现在前三档；12-24 复测：changelog 顶 0.6.12「Qoder Bot 语音输入」（页面标 2026年12月23日）；次位 0.6.11、0.6.9、0.6.8（发版；—） | 🟡 产品线中增量 | 可选 2（Forge 阶段化研发专家 0.6.1、设备组网 0.5.16/0.5.20）；可选 1（Cursor/Codex/WorkBuddy 数据导入——跨工具导入汇流面）；不吸收 1（云电脑族） |
| WorkBuddy／CodeBuddy（腾讯双产品线） | WB 5.8.2／CB CLI 基线未公布（实核 10-18 约 2.168.3） | **WB 5.12.3／CB CLI 2.189.0**（CB 源码仓 cnb.cool 公开仓仅 docs+CHANGELOG，二进制分发 MIT） ／ **12-11 复测：WB 5.12.3→5.13.0／CB CLI 2.189.0→2.191.0** ／ **12-14 复测：WB 5.13.0→5.13.1**（12-10，8 条修复补丁）／**CB CLI 2.191.0→2.191.1**（npm latest） ／ **12-17 复测：WB 5.13.1 持平；CB CLI 2.191.1→2.191.3**（npm latest 12-15T08:55Z）；12-22 复测：WB 5.13.1→5.13.2（2026-12-17，长会话历史恢复优化、可回放上限 2000 条）；CB CLI npm latest 2.191.3 持平；12-24 复测：WB 5.13.2→5.14.0（页面标 2026-12-23，灰度中）；CB CLI npm latest 2.191.3→2.191.6（窗内 2.191.5、2.191.6；2.191.6 npm 2026-12-23T10:15:32Z）；CHANGELOG 已写到 2.191.7–2.191.9（标 2026-12-24，未到 npm latest，不计）（发版；—） | 🟡 双线前进（可选 3） | 可选 2（worktree 共享自动记忆 #197203——与 Kimi/qwen 三家汇流、`/tool-mode` PTC——PTC 汇流第五家）；可选 1（会话级成本结构化输出）；记档 1 |

> 本域裁决总账：必吸收级挂卡 3（hooks `onFailure:"block"` 四家汇流、`~/.agents/skills` 技能根、Code Mode/PTC 五家汇流立项——回看日 2027-01-06，随吸收总账 L038 表二管理）；等效印证 3；可选 21；记档 15；不吸收 7。本批不改 zcode 引擎补丁面（裁决依据：hook 语义与聚合器变更需 fork 实物走查，发版批内不做；挂卡不丢）。

## 四、已部署组件能力差异明细

### 4.1 REA 6.4.0 → 6.8.0（跨 6.5/6.6/6.7，10-27 落地）

新能力：① Agent Environments（6.8 主打）——从网络捕获/浏览器场景/一句 prompt 构建本地 agent 环境，`environment-serve` 流式 HTTP 服务+证据门控写，逆向回放重验基建；② 新格式面——GPU 代码对象（CUDA/HIP）、Erlang BEAM、Python pyc、Unity IL2CPP（v24/27）、Godot PCK、PyInstaller、Node SEA、devicetree、DOL、PE Authenticode/TLS callbacks、ELF notes、内核模块元数据；③ 原生调查增强——跨 build 函数匹配、伪代码导出、objdump 按符号选段、库存分页；④ 恢复控制——各面 deadline 可调、MCP 启动预算、regex worker heap 上限；⑤ `--format jsonl` 行式导出。

breaking changes（已核对本机面）：`analyze_function` 默认 retained summary（完整档案需 `detail:"complete"`）；MCP input schema 默认 compact（完整版需 `REA_MCP_INPUT_SCHEMA_PROFILE=full`）；Node 前提 ^22.23.4/^24.22.1/>=26.12.1（本机 v24.22.1 ✅）；Browser storage 新旧捕获不能互比。

本机验证（10-27）：`rea --version`=6.8.0；`environment-serve`/`inspect-erlang-beam`/`inspect-gpu-code-objects`/`inspect-il2cpp-metadata` --help 在位；4 profile mcp_servers.rea.enabled=true，wrapper 引用不变。10-31 复测 npm `rea-agents` 仍 6.8.0。

### 4.2 Ghidra 12.1.4 → 12.2（时间线：10-28 悬项 → 11-03 阻塞 → 11-03 强解 → 11-13 补丁退役）

10-28 登记「需 JDK25 换绑待裁决」→ 11-03 换绑撞 6.8.0 门禁（只认 12.1.x）+ 上游砍 mac_arm_64 预编件 → 同日源码重编 mac_arm_64 反编译器（跨版本依赖继承法 33s）+ 回移植上游 main 门禁改动（>=，档案 patches/rea-6.8.0-ghidra122-gate-backport.patch）→ **11-13 REA 6.9.0 发布，doctor 原生 ok=True（门禁 `>=12.1`），补丁自然退役**（详 §九-5/§九-6）。wrapper=12.2+JDK25，回滚锚 .bak-20261103-r2。

发布 10-22，项目数据全兼容。硬前提 JDK 25（本机 jdk-25.jdk 已在位，仅 wrapper JAVA_HOME=temurin-21 未换绑）。Server/BSim TLS 强制化（单机分析面不受影响）。升级动作 = 下载 12.2 + wrapper 换绑 jdk-25 + `rea doctor` 复验；REA 6.8 CHANGELOG 未见 Ghidra 12.2 门槛条目，兼容性以 REA 上游支持矩阵为准。10-31 复核：本机 wrapper 仍指 `ghidra_12.1.4_PUBLIC` + `temurin-21`，未动。**2026-11-07 实测订正：`~/lab/tools/rea-mcp-wrapper.sh` 已 `GHIDRA_INSTALL_DIR=ghidra_12.2_PUBLIC` + `JAVA_HOME=jdk-25.jdk`，与 12.2 最新 release revision 8ca9077 一致，本节缺口关闭。**

### 4.3 ATT&CK v19.2 → v20.0（10-27 落地）

战术面 15 持平。技术 697→706，+9/−0 全 AI 类：Direct Prompt Injection、Indirect Prompt Injection、AI Result Poisoning、AI-Enabled Exfiltration、Impair Autonomous Defenses、Anti-Automation Evasion、Avoid CAPTCHA、Automate CAPTCHA Completion、Steal Application Specific Passwords。落点：`~/.hermes/skills/devops/security-tool-landscape-tracking/SKILL.md` 已刷，llm-redteam 坐标系从此引 v20.0。

### 4.4 REA 6.8.0 → 6.9.0（2026-11-13 升级落地）

发布 2026-11-11（tag rea-agents-6.9.0，源仓 morluto/rea）（2026-12-05 核实：GitHub 发布时间 2026-11-12T08:59Z，见附录 A 第 38 条）。新能力五组：

1. **桌面任务与环境成套**：`capture-desktop-application`→`describe-desktop-application-task`→`export-desktop-application`（记录态构建任务、build computer、一次捕获多任务、seed/end checkpoint、headless 检查/screen judge）；`environment-build/compare/export` 补齐（6.8 只有 serve）——离线构建 bundle、探针对比、导出 agentenv computer。
2. **新格式面**：.NET single-file、Bun standalone、Deno compile、UnityFS、Godot 3 PCK、微信小程序包、Intel HEX/Motorola S-record/U-Boot uImage/FIT/ESP flash/UF2/DfuSe 固件、NTFS MFT/USN、V8 code-cache、OpenAPI/GraphQL（`inspect-api-contract`）、Playwright v10 trace 导入、Linux core-dump、R8 mapping、Windows Shell Link、Python 3.14/3.15 pyc。
3. **原生调查增强**：ELF/PE/Mach-O 加固报告、Mach-O per-slice 加密、unwind tables 恢复函数范围、Ghidra 项目复用+Program checkpoint、RISC-V ilp32+P0 DOS MZ admission、Kuna/目录反编译独立重试。
4. **MCP/CLI 面**：MCP tool families 选择+compact schema、provider 候选刷新不切换、resource-budget 失败可操作化、分页原生观测、CSV/TSV 分析视图、guided workflows、Claude Code/Codex/Cursor/CodeBuddy/LM Studio 插件安装器+Cline 注册。
5. **Hermes 直接相关修复**：#5152 保留远程 OpenCode 注册与 Hermes YAML anchor consumers（不再把 REA 样文本当本地所有权证明）。

本机验证（11-13）：`rea --version`=6.9.0；doctor（wrapper env）ghidra ok=True @12.2、kuna ok=True @1.997、jadx bridge ok、hopper ok、node 24.22.1 ok；非 registration 红项仅 ida（商业有意）；ghidra-java 首跑红系 JVM 冷启动 deadline 瞬态，复跑消失。新命令 `inspect-v8-code-cache`/`inspect-api-contract`/`capture-desktop-application` 等 --help 实测在位。skill `rea-reverse-engineering` 升 v1.6.0 同步。无 breaking（Node 门槛不变）。

#### 另一版记录：REA 6.8.0 → 6.9.0（2026-11-12 发布，本机已 6.9.0）
发布主题（官方 release notes，tag `rea-agents-6.9.0`，日期 2026-11-11）：

1. **桌面任务/环境大版**：build computer（可复用构建机）内捕获/导出/见证桌面任务；SHA-256 钉版 AppImage/上游归档安装桌面应用；一捕获多任务；seed/end 检查点选择＋seed 文档启动打开；ReFS 卷支持（与 NTFS 同保 ACL/文件身份/快照/清理检查）。
2. **新格式面**：.NET 单文件/Bun standalone/Deno compile 可执行的盘点与提取；UnityFS/Godot 3 PCK/微信小程序包/Zstandard ZIP 成员/经典 iNES；Intel HEX/Motorola S-record/U-Boot uImage/FIT/ESP flash/UF2/DfuSe 固件区段（保留容器声明）；NTFS MFT 记录＋USN journal 离线盘点；V8 code-cache 头与字节模式（不执行缓存，报 Electron cachedData 边界）；OpenAPI 操作/GraphQL SDL 离线清单＋与 HAR 观察比对；Windows Shell Link；Python 3.14/3.15 pyc 头识别。
3. **调查增强**：Playwright v10 trace Evidence 导入＋离线验证浏览器场景；R8 mappings 应用＋Android manifest 组件声明＋JNI 静态候选＋外部 DEX 调用者追踪；ELF/PE/Mach-O 加固报告＋Mach-O 分片加密＋unwind 表恢复函数区间；Linux core-dump 进程/映射 notes＋内核版本配置；LLDB 源坐标；Ghidra 项目经验证副本复用＋跨会话 checkpoint；Kuna/目录反编译独立重试。
4. **Evidence/分页/预算**：保留观察全面分页（native/引用/feature 追踪/批量反编译摘要）；Evidence 记录按需读取＋缺失链发现；资源预算失败可操作化（CLI/MCP 全域）＋每调用限额从操作快照读取。
5. **CLI/MCP 面**：guided workflows＋已装指南搜索；MCP 工具族选择＋compact 输出 schema；插件安装（Claude Code/Codex 自包含＋Cursor Marketplace＋CodeBuddy/LM Studio/Cline 注册）；Windows P0 DOS MZ＋RISC-V ilp32 admission。

本机核验（11-13）：`rea --version`=6.9.0、`npm ls -g rea-agents`=6.9.0（双通道一致；台账旧记 6.8.0 系滞后）。wrapper（`~/lab/tools/rea-mcp-wrapper.sh`）GHIDRA 12.2＋JDK25 绑定不变。6.8→6.9 无 breaking 前提变化（Node 前提同 6.8 口径）。

### 4.5 agent-desktop 1.1.0 → 1.3.0（2026-11-13 升级落地；含 1.2.0 静默升级勘误 #9）

- **1.2.0（11-05 发布）**：`agent-desktop mcp`（#519，全命令以 MCP tool over stdio 服务——profile 可经 mcp_servers 直连桌面命令面）；macOS list-row 容器选择（#503）；stdin 接受 text 命令；部分快照保留（#372）；homebrew-core 安装文档。
- **1.3.0（11-12 发布）**：`agent-desktop sandbox`（#505/#506，install/create/start/stop/status/list/rm/exec 全生命周期，macOS VM 沙箱——高危 UI 流隔离执行）；macOS 原生菜单解析+生命周期验证（#376）；libproc 进程清单不 spawn ps（#573）；session/ref/trace/mcp/wait 状态机收紧（#602）；CDP 端口本地全账户可达的安全文档注记。
- 本机验证（11-13）：1.3.0 status ok=true（10 surfaces，accessibility granted，screen_recording denied 可选未授）；sandbox/mcp 子命令 --help 实测在位。技能 `autonomous-ai-agents/agent-desktop` 升 v1.1.0（驱动矩阵+2 行、v1.2/v1.3 新节）。
- 能力意义：sandbox 使桌面自动化高危流可隔离（宿主桌面不再是爆炸半径）；mcp 模式给纯 terminal worker 提供结构化桌面命令面。

### 4.6 REA 6.9.0 → 6.10.1（2026-11-22 升级落地）

6.10.1 是首个发到 npm 的 6.10（6.10.0 未发 npm，6.10.1 含其全部变更 + kuna serial job count 修复）。MCP 工具 **170 → 263**（inventory 263/263 一致）。

新能力七组：
1. **固件与移动镜像面**：UEFI 固件卷/文件/AMI NVRAM 三个离线工具（#12342）；Android boot image + OTA payload；NES 2.0 容器；Intel HEX/S-record/U-Boot（6.9 已有，6.10 补 FIT/legacy uImage 组件对比）。
2. **包与依赖元数据**：Maven/Gradle/NuGet 包元数据；cargo-auditable 依赖（WASM）；Go/Rust 依赖导出 **CycloneDX**（`cyclonedx` provider 面）；ELF 动态依赖 + required symbol versions + 独立 debug 文件链接 + DWARF CU 离线。
3. **字节码与语言面**：CPython 3.14/3.15 bytecode 解码（Kuna 1.1000 起）；JavaScript 语义索引固定对象形状降分配。
4. **Ghidra 12.2 lane 扩展**：DOS COM 文件识别；RISC-V ilp32/MIPS32/PowerPC64 ELF 目标扩充；**门禁从 `>=12.1` 升到 `>=12.2`**（12.1.x 不再接受）。
5. **Evidence revision 2（breaking）**：`evidence_format: 2` 硬切；`subject.identity` 取代 `subject.digest/format/architecture`（file 身份 sha256），identity 参与 Evidence ID；**旧 observations/bundles/snapshots 必须用 6.10 重建**（重导出不会更新身份）；6.7-era artifact summaries 需重建才能用于 `compare_artifacts`。
6. **Setup 与注册面**：管理 fx/Junie/Goose/Kilo 注册；MCP catalog profile 显式选择（full/hot-cold）；共享 `enable: false` 标为人工冲突；compact schema 用可移植方言；**Hermes/Goose YAML alias 保留与修复**（含继承 stdio transport，#11019）。
7. **错误可操作性**：reader 错误点名失败完整性检查与限额；bridge 拒绝区分「请求是否已发出」；超大 MCP 结果给出恢复路径或下一操作。

本机验证（11-22）：`rea --version`=6.10.1；`rea mcp doctor` inventory 263/263；doctor 唯一红=ida-registration（商业有意）；kuna 1.1004 反编译 `/tmp/ls_x64` main 出完整伪代码（evidence_format 2，subject.identity sha256 在位）；skill 副本 4 处刷新（.agents/.claude/orchestrator/.zcode）+ dsh/kiro registration 修复 + gemini 旧路径副本退役。无操作层面 breaking（Evidence rev2 只影响持久 evidence 复用，本机零依赖）。

#### 另一版记录：REA 6.9.0 → 6.10.1（2026-11-20 发布，N33-2 盘点）
发布主题（官方 release notes，tag `rea-agents-6.10.0/6.10.1`）：

1. **UEFI 三件离线工具**：firmware volumes/files/AMI NVRAM 的盘点与提取（`extract-uefi-firmware` 等 CLI＋MCP 面）。
2. **新格式面**：Android boot images/OTA payloads、NES 2.0 容器、Maven POM/Gradle module-metadata/NuGet .nupkg 元数据（`inspect-maven-gradle-metadata`/`inspect-nuget-nupkg`）。
3. **Evidence revision 2（大 breaking）**：file/process/debugger/browser 观测显式 subject 身份体系——`evidence_format: 2` 必填；`subject.identity` 取代 `subject.digest/format/architecture`（文件身份用 sha256）；Identity 参与 Evidence IDs → **旧观测/捆绑/快照必须用 6.10 重建**（重导出不更新身份），跨版本 `compare_artifacts` 前须重建 6.7-era artifact summaries；process captures 须 `manifest.root_process`；Rizin/GDB 会话身份 `{kind:"session",...}`；Ghidra/Hopper profiles 改 `analysis_profile.parameters.producer`；浏览器/PCAP/Android/native 各面 schema 收紧（Recreate 长尾清单见原 notes）。
4. **Ghidra 12.2 lane 扩展**：DOS COM（线性 `0x100` load_address）＋RISC-V/MIPS32/PowerPC64 ELF 目标；前提=受支持 12.x build（≥12.2）＋该 build 声明范围 JDK（验证版 12.2=JDK≥25）。
5. **IDA attached 注册收紧**：须显式 `"protocol":"native"`＋native 插件端点；legacy 1.4 proxy 注册须迁移。
6. 6.10.1 patch：kuna serial job count 常量修复（#12735）。

本机核验（2026-11-23）：`rea --version`=6.10.1；新面 --help 实测在位（extract-uefi-firmware/inspect-maven-gradle-metadata/inspect-nuget-nupkg/inspect-android-* 族）；wrapper `GHIDRA 12.2＋JDK25` 绑定不变且恰好满足 6.10 的 Ghidra 前提（无需动作）。

**对本仓影响判定**：本仓对 REA 为实时调用型消费、无持久化 Evidence 资产——Evidence rev2 的「重建义务」不适用；Node 前提未见变化（沿用 6.8 口径 v24.22.1 ✓）。无迁移动作。

### 4.7 Kuna 1.997 → 1.1004（2026-11-22 同日换绑）

Noelo-Lab/Kuna v1.1004（11-22T14:17 发布，当日最新；1.1000→1.1004 为连续 patch 链）。REA 6.10 验证锚=1.1000，1.1004 报 unverified 属版本串注记非故障。升级理由：1.1000 起支持 CPython 3.14/3.15 bytecode（REA 6.10 依赖此项）。SHA256 2aa1c60d…ebf7d5；目录 kuna-v1.1004/，wrapper 已换绑，1.997 目录保留可回退。实测 `--version` 即时响应（1.997 曾有 deadline 瞬态），反编译端到端通过。

### 4.8 REA 6.10.1 → 7.0.0（2026-11-30 发布；本机静默升级，12-03 补验证，勘误 #16）

> 2026-12-05 核实：7.0.0 由 12-02 兼容升级批升级，规格 2026-12-02-tech-ledger-latest-compat 变更第 8 条；运营版台账当时没记，见附录 A 第 26 条

7.0.0 是跨 major 版本（11-30 发布 npm+GitHub 同日）。**本机在 11-22 至 12-03 之间被静默升级到 7.0.0，无台账记录（勘误 #16，与 #9/#15 同族）**；12-03 复测发现后当日补验证，全过。

新能力十组（release notes 摘要）：
1. **agent 会话内大分析可用性**：紧凑答案+完整 Evidence 分页（含失败调用的部分 observations）。
2. **启动与性能**：聚焦 CLI 命令/MCP 会话按需加载；native readers 有界文件读；JS 分析跨 pass 复用索引。
3. **新格式面**：macOS flat installers、Debian 包、VS Code extensions（VSIX）、OCI image layouts、ISO 9660、Zip64、游戏 ROM（N64/NDS/Mega Drive/Switch NSO/NRO）、LabVIEW RSRC、Qt/SDL/wxWidgets/GTK 桌面发行版识别、DDS/GLB/KTX/Ogg Opus/RIFF/Bink 2/Vulkan pipeline cache。
4. **固件面**：Apple Image4、Qualcomm MBN、UBI 卷、Android DTBO/sparse/AVB、ARM M-profile 与 RISC-V 中断向量、ESP-IDF NVS、EDK2 UEFI 变量、Kubernetes audit log、Linux auditd/systemd journal/utmp-wtmp-btmp。
5. **Ghidra 12.2 lane 扩展**：8051 raw images、ARM M-profile 显式加载地址、RISC-V ilp32f、无 section 表 MIPS32 o32；分析项目内定义函数签名/struct/typedef/函数指针。
6. **Provider 面**：官方 Hex-Rays IDA MCP headless（`"protocol": "hexrays"`，商业授权仍缺）；**Kuna 分析 x86-64 PE**（KUNA_SPECS/SLEIGHHOME 身份入档）；`rea config` 持久 provider 设置（CLI+MCP 共用）。
7. **发布目录对比**：两个 release 目录直接 compare，成员级差异+可复现内容 digest。
8. **恢复自动化**：结构化 target errors+retry hints+预算命中时的精确调整控制。
9. **Android/移动**：jadx-headless-mcp **0.8.0 官方锚**、mitmdump 12.3.1 官方锚、APK 根 manifest/DEX 准入（无 .apk 后缀）、Apktool 元数据恢复包身份。
10. **MCP/注册面**：FastMCP SSE 限制下 catalog 分页、未知调用推荐已发布工具、VS Code Copilot/Devin/Amp/Antigravity 原生配置读取、Windsurf Cascade 原生写入、Claude Code managed MCP policy 遵循、Kiro KIRO_HOME 支持。

本机验证（12-03）：`rea --version`=7.0.0；`rea mcp doctor` healthy=true（274/274 工具+6 prompts，catalog digest 一致）；wrapper env `rea doctor` 全绿——ghidra 12.2 八项 healthy（JDK25 accepted）、jadx 0.8.0 bridge validated、kuna 1.1014、唯一红=ida（商业有意）；kuna 反编译端到端 `rea decompile /tmp/cat_x64 main --provider kuna`（ARM64 ELF）出证 evidence_format 2（provider version 1.1014）；skill 副本 4 处刷新（claude_code/codex/hermes/zcode，副本 version 63）；zcode/dsh/kiro registration 刷新（differing 清零）。无操作层 breaking（Evidence rev2 沿袭 6.10）。

#### 另一版记录：REA 6.10.1 → 7.0.0（2026-11-30 发布 major，12-02 本机升级）
发布主题（官方 release notes，tag `rea-agents-7.0.0`，2026-11-30）：

1. **大分析可分页**：REA 可返回紧凑答案并把完整 Evidence 留存供翻页（含失败调用的部分观测）。
2. **启动减载**：聚焦 CLI 命令与 MCP 会话少加载；原生读取器用有界文件读；JavaScript 分析跨轮次复用索引。
3. **新离线格式**：macOS 安装器、Debian 包、VS Code 扩展、OCI image layout、控制台 ROM、系统审计日志。
4. **固件离线**：Apple Image4 与 Qualcomm MBN 读取、UBI 卷与 Android DTBO 提取、ARM M-profile 与 RISC-V 中断向量解码、ESP-IDF NVS 分区、EDK2 UEFI 变量存储。
5. **Ghidra 嵌入式目标**：8051 裸镜像、ARM M-profile 显式加载地址、RISC-V `ilp32f` ELF、MIPS32 `o32` 缺表镜像。
6. **Hex-Rays 官方 IDA MCP headless**（`"protocol":"hexrays"` 私库租约）＋Kuna 分析 x86-64 PE（`KUNA_SPECS`/`SLEIGHHOME` 源构建引擎）。
7. **发布目录直比**：两个 release 目录直接比对变更成员，完整树得可复现内容摘要。
8. **Ghidra 工程内签名/类型定义**＋长批反编译预取＋已确认的读取消可保留会话。
9. **恢复自动化**：结构化目标错误、重试提示、可配置预算的精确调整控制。
10. **Provider 偏好统一**：CLI 与 MCP 一处设置；doctor 可发现项目级注册并读取更多客户端原生配置。

**⚠ BREAKING（3 条，均为 detail 选择器语义）**：①带 `detail` 选择器的工具省略时可能返回超过 32 KiB 投递预算的保留摘要，完整 Evidence 需 `detail:"complete"`（CLI `--detail complete`）或跟 `delivery.next` 翻页——覆盖原生盘点/trace/xrefs/NuGet/制品提取；受管 `type_names` 同时收窄成员引用与导出类型。②浏览器页面/执行捕获省略 detail 时返回保留摘要（翻页、传引用给 compare_web_captures、或要 complete）。③CLI 超预算结果无显式输出路径时会写完整 Evidence 进 REA 私有缓存（`--no-retain` 或 `REA_CLI_RETAINED_EVIDENCE_BYTES=0` 关闭）；超预算失败操作读 `details.partial_observation_delivery`。

本机核验（2026-12-02）：`rea --version`=7.0.0；Node 前提不变（^22.23.4/^24.22.1/>=26.12.1，本机 v24.22.1 ✓）；wrapper（`~/lab/tools/rea-mcp-wrapper.sh`）GHIDRA 12.2＋JDK25 绑定不变——注意裸 shell 的会话环境带旧导出（GHIDRA_INSTALL_DIR=12.1.4、JAVA_HOME=jdk-17），`rea doctor` 裸跑会误报 unhealthy，经 wrapper 等价环境实测 ghidra provider available/12.2 healthy。升级后按 doctor remediation 刷新：`rea setup --skill-client {shared,claude_code,hermes,zcode} --skill --yes` 四份 reverse-engineer-anything 技能副本＋`rea setup --yes` 注册刷新（hermes orchestrator profile 与 zcode cli config 两处），复验 `rea doctor` **healthy: true**（余下 ida-registration not_configured 为存量未配置态，非本批回归）。升级时 3 个在途 `rea mcp` 进程（6:07PM 起）不受磁盘升级影响，新会话起走 7.0。

**对本仓影响判定**：本仓对 REA 为实时调用型消费、无持久化 Evidence 资产——3 条 breaking 均不改接线（wrapper/profiles 不动），只改调用语义：需要完整结果的分析须显式 `detail:"complete"`，超预算结果默认留私有缓存面（合规视角属本机临时目录，不外发）。无迁移动作；6.10 的 Evidence rev2「重建义务」判定延续（§4.6）。

### 4.9 agent-desktop 1.3.1 → 1.4.0（2026-12-03 升级落地）

发布 2026-12-01。要点：
- **sandbox breaking（`fix(sandbox)!` #675）**：macOS guest 通道从 SSH 改为 guest agent——沙箱架构变更，老 SSH 用法不再适用（本机 sandbox list 空，无存量沙箱受影响）。
- sandbox 安全加固：host key 写入收敛+guest probe 回复限界（#673）。
- **三平台 headless 后台动作**（#660）；macOS 表格单元格网格定位+一次调用写入 cell（#689）；按 tab 键代替写 AXValue（#711）；headed 命令间光标 overlay 保持（#715）；窗口查找/选择验证/dismiss 结果补漏（#668）；双胞胎窗口 ref 识别（#683）；响应 envelope 报告 disposition+delivery truth 收紧（#666）；JSON 契约 golden fixtures（#665）；agent skills 重写+不再建议 --headed 作恢复手段（#667）。

本机验证（12-03）：npm 升级后 `agent-desktop --version`=1.4.0；status ok=true（version 2.7 协议、9 surfaces、230 refs、accessibility granted、state_root_privacy ok）；sandbox list 正常返回空集。

### 4.10 Kuna 1.1004 → 1.1014 与 jadx-headless-mcp 0.7.1 → 0.8.0（2026-12-03 同日换绑）

- **Kuna 1.1014**（12-03T06:35 发布，当日最新；1.1004→1.1014 连续 patch 链）。tar.gz SHA256 实测 `f1c7da24…60595`（release body 无官方 checksum，记本地实测锚）；二进制自身 SHA256（REA evidence 记录）`d7b74f94…1e2a2`。目录 kuna-v1.1014/，wrapper 已换绑，1.1004 目录保留可回退。REA doctor 报 providerVersion 1.1014；反编译端到端出证（§4.8）。
- **jadx-headless-mcp 0.8.0**：REA 7.0 doctor remediation 官方锚（含下载 URL+SHA256 `4b9a01c2…2372`），下载实测一致；jar 落 ~/lab/tools/，wrapper `REA_JADX_MCP_JAR` 换绑，doctor「bridge JAR validated」。上轮暂缓条件（REA 侧锚点跟进）兑现，0.8.0 含 +smali fallback+分页。

## 五、欠账与缺口登记

| 项 | 状态 | 去向 |
| ---- | ------ | ------ |
| DeepInfer / deepseek-recipe 调研未收口（无 VERDICT） | 欠账 | 两仓 0 落后、快照新鲜，只欠裁决文档；按需派卡 ／ `~/.hermes/shared/research/20261026-deepseek-infer-recipe/VERDICT.md`（2026-12-05 核实：delta 报告 deepinfer-delta-20261129/REPORT.md 已在，见附录 A 第 25 条） |
| ~~Ghidra 12.2 升级（JDK 25 换绑）~~ | ✅ 已闭环 ／ ✅ 已完成（2026-11-07 实测订正） | 11-03 强解 + 11-13 补丁自然退役（§4.2/§九-6） ／ wrapper 已绑 12.2+jdk-25（此前某轮已完成，台账 10-31 记录滞后）；12.2=上游最新 |
| REAP 上游高频更新无自动同步 | 已知（10-26 登记） | 低优先；内容零漂移 |
| hermes-studio 0.7.39 → v0.8.0 升级 | ✅ 已完成（2026-10-31 升级批） | spec `2026-10-31-studio-v080-upgrade.md`：pristine 换血＋44 失败件重生成（150/517 退役归档、266/197/528/623 迁位）＋esp32→mcu 品牌迁移；全量重放零失败 |
| zcode 上游 main v3.17.1 线同步 | ✅ 已完成（2026-10-31 同步批） | spec `2026-10-31-zcode-3171-sync.md`：pristine 换血＋8 补丁全重放（002/006 重生成）；引擎构建绿 |
| HexStrikeAI 退役触发 | 已执行（2026-10-28） | T1/T2 done，本表已改 RETIRED；T3 融合卡照常收口；用户显式裁决豁免 85 天线（§一.3 的 90 天规则在个案上由用户裁决） |
| 组件台账计数无自动化守门 | 新增（2026-10-31） | 本轮修复 36/35/6-8-18 三套口径矛盾后，仍无测试解析台账行数；建议下轮加一个机械核对（§三行数=§二合计=§七.3 总数） |
| **wave1 余两卡**（openexec／addyosmani） | 进行中 | semantica/openexec 已收口；addyosmani 在跑，回执后同流程收口 |
| **wave2 两卡**（x402 / Cybermes） | 已派 | 已随 wave1 首回执放行（并发 4<5 上限）；回执后收口+吸收闭环 |
| **openexec 吸收卡**（必吸收 B1/B2/B3） | ✅ done | 四组 grep 机械验收全过；B7/B8 可选档登记为下轮候选 |
| **负载停车三卡**（addyosmani／x402／Cybermes） | 解封后全部复活 | 负载回落错峰重派成功；addyosmani 已收口，x402/Cybermes 在跑 |
| **addyosmani 吸收卡**（必吸收 A1/A2/A3） | ✅ done | 四组 grep 机械验收全过（rule-system-verification 4 命中/fail-closed-gate-acceptance 2/quality-gate-template.py 在位/零发现 2+1）；可选 B1-B4 登记候选 |
| **x402 吸收卡**（STANDARDS-MATRIX 合并刷新+2 条件项） | ✅ done | 矩阵 grep auth-capture 3/spendControls 3/变更日志 4 命中；条件项判不适用（零 SDK 依赖）；**勘误 #11 登记：10-28 刷新虚收**；卡落中央根库已 done 不迁 |
| **Cybermes 调研卡** | ✅ done | 5/5 调研线全收口；P0 两规则已直接落 §10（grep 3 命中） |
| openagentontology 临线复查 | ✅ 已执行 | 11-13 裁决 RETIRED（98 天静默） ／ §3.5 行同批转复活观察；ATT&CK v20.1 企业域 STIX-diff 零差量（15/706 全同）同批入 security-tool-landscape-tracking 技能注记 |
| Kuna 1.990（REA 内嵌验证版）与 1.997（上游最新） | 已决策 | 11-13 绑 1.997（最新优先）；doctor unverified 注记非故障；1.989 目录保留可回退 |
| **11-17 delta 两卡**（addyosmani / openexec） | 已派 | 回执后收口+吸收闭环（验收五件套冻结在卡 body） |
| ~~REA 6.10.1 升级~~ | ✅ 已闭环（2026-11-22） | 升级+Kuna 1.1004+doctor+反编译实测，见 §9-7 |
| jadx-headless-mcp 0.7.1 vs 上游 0.8.0 | ✅ 已闭环（2026-12-03） | REA 7.0 doctor 官方锚升 0.8.0（SHA256 实测一致），暂缓解除→当日升级，见 §4.10 |
| **openagentontology 复活** | ✅ 已查（2026-11-22 第二轮） | 1c 纯文档（CLAUDE.md Frame 规则）→ 🟢 微增量；观察线至 2027-02-15 |
| **OpenExecutive 70c / x402 31c / addyosmani 0.6.17** | ✅ **全链闭环（2026-11-23 00:0x 收口）** | 三 delta 卡 done（6-14 分钟）+ 报告验收全过；两吸收卡 done（五项/三项）+ 落点文件逐组 grep 全过（虚拟收风险零）。可选收尾：addyosmani O1/O2/O3 已落地（卡 done 00:08 + grep 全过）；**openexec O1-O5 维持登记**（卡片统一形态/按钮版本化/忙≠断线/重置白名单化/读预算推导——均需适配设计，按需立项）；x402 可选 4 项维持登记（金额规范化/SIWX 互通/MCP 错误参照/退款重试——pay 域接 SDK 时启用） |
| **fleet SOUL 三节缺失 4 例** | 已识别 | hack-referee / hack-soc / lcm-dev-test / xiao-csw-cashier-mp（见 research/20261122-fleet-capability-audit/） |
| **L5 unattended 标注 0/916** | ✅ 消费面首批已补（2026-11-22 第二轮） | 夜间 loop 消费面 18 技能已标（ok 7 / confirm 11）；其余 898 逐项判语义，按消费面扩展逐步补；26 个 REAP references 内文件系上游原装 frontmatter，计数噪声非缺陷 |
| **ATT&CK v20.1 落点刷新**（11-05 STIX 补丁版） | 欠账（低优先） | security-tool-landscape-tracking 坐标系从 v20.0 刷到 v20.1；按需派卡（2026-12-05 核实：技能正文已刷到 v20.1，见附录 A 第 32 条） |
| **ATT&CK v20.2 落点刷新**（12-23 发布，v20.1...v20.2 共 2 提交／13 文件） | 欠账（低优先，接上一行） | security-tool-landscape-tracking 坐标系要不要从 v20.1 刷到 v20.2，按需派卡（2026-12-24 复测登记） |
| ~~WeKnora 在产 v0.9.0 → 上游 v0.9.1~~ | ✅ 已闭环（2026-12-03 用户裁决升级） | 升级全流程落地+验收过，见 §3.6 WeKnora 行；遗留小项：上游 arm64 grpc_health_probe（amd64 包 SIGSEGV）是否同样问题待观察，override 可撤条件已注记 |
| **CyberStrikeAI 原仓 404** | ✅ 已定性（2026-12-03） | 勘误 #17；线完结登记，产物原位保留 |
| ~~HarnessEval-W 90 天退役线~~ | ✅ 已闭环（RETIRED 2026-12-06） | §二-14 改判执行；12-11 复活检查静默 95 天零复活维持（§3.2 行与 §二-16 同批登记） |
| **Qwen-Planner-Agent 90 天退役线** | 临线（2026-12-25 到线） | 静默 76 天（末 push 09-26）；观察至 2026-12-25，届时仍静默即按 §一.3 转 RETIRED（§3.3 行条件行，2026-12-11 登记） |
| **AgentTeams v1.2.5→v1.3.0 差量调研与吸收裁决** | ✅ 已完成（2026-12-25，L061） | 源码级调研出 26 条候选，裁决 27 条：收缩吸收 2 已落地（环境变量写的版本前置与按备份回滚、项目时间线记被拒的控制尝试），等效印证 9，记档待定 9（P270 至 P278，其中改默认行为的四项待用户点头），不吸收 7；上游 main 在 v1.3.0 之后的 56 个提交与 Dashboard 仓源码未读，下次复测带上 |

## 六、验证锚（重跑可复现）

```bash
# 2026-10-27 全量批量 + 2026-10-28 🔴 面复测：锚命令见 git 历史 10-28 版本节
# 2026-10-31 点名刷新（全部 gh api，认证 5000/hr；勿裸 curl api.github.com）
gh api repos/EKKOLearnAI/hermes-studio/releases/latest --jq '{tag_name,published_at}'      # v0.8.0 / 2026-10-30
gh api repos/EKKOLearnAI/hermes-studio/compare/8f215f59d...v0.8.0 --jq .ahead_by           # 58
gh api repos/NousResearch/hermes-agent/releases/latest --jq .tag_name                     # v0.22.5
gh api repos/NousResearch/hermes-agent/compare/v0.22.5...main --jq .ahead_by               # 3087
git -C upstream/zcode fetch --all --tags
git -C upstream/zcode rev-list --count 3c5b2276..origin/main                               # 1（单提交 5231 文件）
gh api repos/SenteLabsAI/OpenExecutive/releases/latest --jq .tag_name                      # v0.6.8
gh api repos/SenteLabsAI/OpenExecutive/compare/30319d9...v0.6.8 --jq .ahead_by              # 124
gh api repos/mattpocock/skills/tags --jq '.[0].name'                                       # v1.3.2
gh api repos/mattpocock/skills/compare/v1.3.1...v1.3.2 --jq .ahead_by                       # 51
gh api repos/semantica-agi/semantica/compare/v0.7.0...main --jq .ahead_by                    # 217
gh api repos/a2aproject/A2A/tags --jq '.[].name' | head -5                                 # v1.1.0-rc 在前，稳定 release 仍 v1.0.1
gh api repos/shiyeshu/Autopt/compare/06c834e...main --jq .ahead_by                          # 43
gh api repos/Zyrexnn/Cybermes/compare/v3.5.0...main --jq .identical                         # true
gh api repos/mattpocock/skills/compare/v1.3.2...main --jq .ahead_by                         # 1
npm view @deepseek-ai/dsh dist-tags --json                                                  # next=0.2.1-rc.5, alpha=0.2.2-alpha.2
curl -s https://pypi.org/pypi/lh-harness/json | jq -r '.info.version, .releases[.info.version][0].upload_time'  # 0.1.8 / 2026-10-21
# 本机面：rea --version=6.8.0；node v24.22.1；grep v20.0 team/skills/devops/security-tool-landscape-tracking/SKILL.md
# 基线版本：vendor/zcode/package.json=3.16.2；zcode-patches/series 8 条活跃（002-009）

# 2026-11-13 点名触发复测（本表 §二-5 依据）：
gh api repos/semantica-agi/semantica --jq .pushed_at                          # 2026-11-12
gh api "repos/semantica-agi/semantica/commits?since=2026-10-29T00:00:00Z&per_page=100" --jq length    # 48
gh api repos/SenteLabsAI/OpenExecutive/tags --jq '.[0].name'                  # v0.7.3
gh api "repos/SenteLabsAI/OpenExecutive/commits?since=2026-10-29T00:00:00Z&per_page=100" --jq length  # 100 封顶→≥100
gh api "repos/addyosmani/agent-skills/compare/0.6.13...main" --jq .ahead_by   # 105
gh api repos/mattpocock/skills/tags --jq '.[0].name'                          # v1.3.2
gh api repos/Zyrexnn/Cybermes/tags --jq '.[0].name'                           # v3.5.1（25c since 10-29）
gh api "repos/x402-foundation/x402/commits?since=2026-10-29T00:00:00Z&per_page=100" --jq length   # 98
gh api repos/a2aproject/A2A/tags --jq '.[0].name'                             # v1.1.0-rc
gh api repos/kvcache-ai/AgentENV/tags --jq '.[0].name'                        # v0.2.5
gh api repos/vercel-labs/agent-desktop/tags --jq '.[0].name'                  # v1.3.0
gh api repos/CWNApps/openagentontology --jq .pushed_at                        # 2026-08-07 → RETIRED
# RETIRED 复活检查（全部仍静默）：google-agentic-commerce/ap2=06-17；agentic-commerce-protocol/agentic-commerce-protocol=07-18；Batman0506/openclaw-sec-skills=06-25；0x4m4/hexstrike-ai=08-03
npm view rea-agents dist-tags --json        # latest 6.9.0（源仓 morluto/rea）
npm view agent-desktop dist-tags --json     # latest 1.3.0
npm view @deepseek-ai/dsh dist-tags --json  # latest 0.2.2-rc.1 / next 0.2.2-rc.3
curl -s pypi.org/pypi/lh-harness/json       # 0.1.8
# 本机面（11-13）：rea --version=6.9.0；agent-desktop --version=1.3.0；rea doctor（wrapper env）ghidra/kuna/jadx/hopper 全 ok
# 2026-11-13 点名刷新（全部 gh api）
gh api repos/EKKOLearnAI/ekko-studio/releases/latest --jq '{tag_name,published_at}'     # v0.8.21 / 2026-11-11
gh api "repos/EKKOLearnAI/ekko-studio/compare/v0.8.20...v0.8.21" --jq '{ahead_by}'      # 3（72 files）
gh api repos/NousResearch/hermes-agent/releases/latest --jq '.tag_name'                 # v0.23.1（持平）
git -C upstream/zcode fetch origin && git -C upstream/zcode rev-parse --short origin/main  # fec97590（v3.18.2）
gh api repos/semantica-agi/semantica/compare/v0.7.0...main --jq '.ahead_by'              # 255
gh api repos/SenteLabsAI/OpenExecutive/releases/latest --jq '.tag_name'                  # v0.7.3
gh api repos/SenteLabsAI/OpenExecutive/compare/v0.7.0...v0.7.3 --jq '.ahead_by'          # 80
gh api repos/mattpocock/skills/compare/v1.3.2...main --jq '.ahead_by'                    # 5
gh api repos/Zyrexnn/Cybermes/compare/v3.5.0...main --jq '.ahead_by'                     # 71（含集成分支合入；只对 main 曾误判 identical，见 §一.8）
gh api repos/AIPentest/CyberStrikeAI/releases/latest --jq '{tag_name,published_at}'      # v1.8.0 / 2026-11-13
gh api "repos/AIPentest/CyberStrikeAI/compare/v1.7.24...v1.8.0" --jq '.ahead_by'         # 71
gh api repos/QoderAI/better-harness/compare/v0.6.4...main --jq '.ahead_by'               # 361
gh api repos/earendil-works/pi/tags --jq '.[0].name'                                     # v1.5.2
npm view rea-agents version                                                              # 6.9.0；本机 rea --version 同点
# 本机面：rea --version=6.9.0；vendor/hermes-studio/packages/desktop/package.json version=0.8.21（pristine）；vendor/zcode/package.json=3.18.2

# 2026-11-17 复盘触发增量复测（本表 §二-6 依据）：
gh api repos/addyosmani/agent-skills/tags --jq '.[0].name'                  # 0.6.16
gh api repos/addyosmani/agent-skills/compare/0.6.15...main --jq .ahead_by   # 43
gh api repos/SenteLabsAI/OpenExecutive/tags --jq '.[0].name'                # v0.7.5
gh api repos/SenteLabsAI/OpenExecutive/compare/v0.7.3...HEAD --jq .ahead_by # 74
gh api repos/semantica-agi/semantica/compare/1e14db0af...HEAD --jq .ahead_by # 14
gh api repos/Zyrexnn/Cybermes/compare/v3.5.1...HEAD --jq .ahead_by          # 2（tag 已收编 delta，降档收敛）
gh api repos/x402-foundation/x402/compare/1a084343...HEAD --jq .ahead_by    # 5
gh api repos/badlogic/pi-mono/tags --jq '.[0].name'                         # v1.5.2
gh api repos/Tencent/WeKnora/tags --jq '.[0].name'                          # v0.9.0 = 本机在产
gh api repos/infiniflow/ragflow/tags --jq '.[0].name'                       # v1.0.0
gh api repos/henryxu21/stdf_mcp --jq .pushed_at                             # 2025-12-06 → RETIRED
npm view agent-desktop dist-tags --json     # latest 1.3.1（本机 11-17 已升，status 冒烟 ok）
# RETIRED 复活检查（11-17 全静默）：ap2=06-17；agentic-commerce-protocol=07-18；openclaw-sec-skills=06-25；hexstrike-ai=08-03；openagentontology=08-07

# 2026-11-22 点名触发复测+本机兼容升级（本表 §二-7/§九-7 依据）：
gh api repos/morluto/rea/releases?per_page=3 --jq '.[].tag_name'              # rea-agents-6.10.1（6.10.0 未发 npm）
npm view rea-agents dist-tags --json      # latest 6.10.1（本机 11-22 升级）
npm view agent-desktop dist-tags --json   # latest 1.3.1（=本机）
npm view @deepseek-ai/dsh dist-tags --json # latest=next=0.2.2-rc.5（=本机）
gh api repos/Noelo-Lab/kuna/releases --jq '.[0].tag_name'                     # v1.1004（本机 11-22 换绑）
gh api repos/addyosmani/agent-skills/tags --jq '.[0].name'                    # 0.6.17
gh api repos/addyosmani/agent-skills/compare/0.6.16...0.6.17 --jq .ahead_by   # 18
gh api repos/ForeactLabs/OpenExecutive/compare/223fd38d...HEAD --jq .ahead_by # 70
gh api repos/ForeactLabs/OpenExecutive/tags --jq '.[0].name'                  # v0.7.7
gh api repos/semantica-agi/semantica/compare/1e14db0af...HEAD --jq .ahead_by  # 20
gh api repos/x402-foundation/x402/compare/1a084343...HEAD --jq .ahead_by      # 31
gh api repos/Zyrexnn/Cybermes/compare/v3.5.1...HEAD --jq .ahead_by            # 2
gh api repos/mattpocock/skills/commits?since=2026-11-13T00:00:00Z --jq length  # 4
gh api repos/owl234/ARL-Next/releases --jq '.[0].tag_name'                     # v1.5.1
gh api repos/earendil-works/pi/tags --jq '.[0].name'                          # v1.6.0（改名，原 badlogic/pi-mono）
gh api repos/fossi-foundation/open-pdks --jq .pushed_at                        # 2026-11-20（改名，原 RTimothyEdwards）
gh api repos/JoasASantos/REA-Prompts --jq .pushed_at                           # 2026-11-05（改名，原 JoasASantos/REAP 404）
gh api repos/CWNApps/openagentontology --jq .pushed_at                         # 2026-11-17T20:13（复活）
gh api repos/NationalSecurityAgency/ghidra/releases --jq '.[0].tag_name'      # Ghidra_12.2_build（=本机）
gh api repos/1013503897/jadx-headless-mcp/releases --jq '.[0].tag_name'       # v0.8.0（本机保 0.7.1=REA 验证锚）
# RETIRED 静默复查（11-22）：AP2=06-17（156d）；ACP=07-18（127d）；openclaw-sec-skills=06-25（150d）；hexstrike-ai=08-03（111d）；stdf_mcp=2025-12-06（351d）
# 本机验证（11-22）：rea --version=6.10.1；rea mcp doctor inventory=263/263；kuna --version=kuna 1.1004；
#   rea decompile /tmp/ls_x64 main --provider kuna → evidence_format 2
# 2026-11-23 点名刷新（gh api/npm/本机三通道）
gh api repos/EKKOLearnAI/ekko-studio/releases/latest --jq '{tag_name,published_at}'   # v0.8.30 / 2026-11-21
gh api "repos/EKKOLearnAI/ekko-studio/compare/v0.8.28...v0.8.30" --jq '{ahead_by}'    # 16（117 files +3885/−574）
git -C upstream/zcode fetch origin && git -C upstream/zcode rev-parse --short origin/main   # fec97590（3.18.2，公开源码未发 3.19）
plutil -extract CFBundleShortVersionString raw /Applications/ZCode.app/Contents/Info.plist  # 3.19.1（安装版快照另账）
npm run catalog-check                                                                  # OK：3.19.1，7869 键 / 110 命名空间
gh api repos/semantica-agi/semantica/compare/v0.7.0...main --jq .ahead_by              # 276
gh api repos/ForeactLabs/OpenExecutive/releases/latest --jq .tag_name                  # v0.7.7（旧名 SenteLabsAI 重定向）
gh api repos/ForeactLabs/OpenExecutive/compare/v0.7.3...main --jq .ahead_by            # 144
gh api repos/mattpocock/skills/compare/v1.3.2...main --jq .ahead_by                    # 9（降 🟡）
gh api repos/addyosmani/agent-skills/releases/latest --jq .tag_name                    # 0.6.17（🔴 候选）
gh api repos/microsoft/SkillOpt/compare/v0.2.0...main --jq .ahead_by                   # 429（🔴 候选）
gh api repos/ZHangZHengEric/Sage/compare/v2.2.0...main --jq .ahead_by                  # 48（🔴 候选）
gh api repos/owl234/ARL-Next/compare/v1.4.3...main --jq .ahead_by                      # 90（v1.5.1 跨 minor，🔴 候选）
gh api repos/zylc369/OpenSecurity/compare/2.0...main --jq .ahead_by                    # 200（🔴 候选）
gh api repos/AIPentest/CyberStrikeAI/compare/v1.8.0...v1.8.1 --jq .ahead_by            # 24（升档候选交裁决）
gh api repos/Zyrexnn/Cybermes/compare/v1.5.1...dev --jq .ahead_by                      # 2（对齐后微增）
gh api repos/CWNApps/openagentontology --jq .pushed_at                                 # 2026-11-17（复活回观察）
gh api repos/withmarbleapp/os-taxonomy/compare/fc060c46aca8a8797bf23153a16e018100f6f901...main --jq .ahead_by  # 214（🔴 候选，公开仓正名）
gh api repos/deepseek-ai/DeepInfer/compare/553741557a57df44a46fb3ab72b6aafeaf945337...nv-dev --jq .ahead_by    # 29（集成分支立规面，🔴 候选）
npm view rea-agents version                                                            # 6.10.1；本机 rea --version 同点
npm view @deepseek-ai/dsh dist-tags --json                                             # latest=next=0.2.2-rc.5；本机 dsh --version 同点
# 本机面：vendor/hermes-studio/packages/desktop/package.json=0.8.30（pristine）；vendor/zcode/package.json=3.18.2；custom/server/zcode/vendor/rpc pin=@fec97590
# 2026-11-23 ZCode 4.0.0 同步批（上游缓存仓／本机两通道）
git -C upstream/zcode rev-parse --short origin/main                         # a4b44451
git -C upstream/zcode rev-parse --short v4.0.0^{commit}                     # a4b44451（main 与 tag 为同一提交）
git -C upstream/zcode rev-parse --short HEAD                                # a4b44451
plutil -extract CFBundleShortVersionString raw /Applications/ZCode.app/Contents/Info.plist  # 4.0.0（安装版；源码基线与之合一）
npm run catalog-check                                                       # OK：4.0.0，7870 键 / 110 命名空间，与快照一致
# 本机面：vendor/zcode/package.json=4.0.0；vendor/zcode/apps/zcode-cli/package.json=0.18.0（CLI --version）；custom/server/zcode/vendor/rpc pin=@a4b44451

# 2026-11-29 点名刷新（gh api/npm/PyPI/本机 git 四通道；compare 一律 compare 接口取精确值）
gh api repos/EKKOLearnAI/ekko-studio/releases/latest --jq '{tag_name,published_at}'   # v0.8.32 / 2026-11-26
git -C upstream/hermes-studio rev-parse --short 'v0.8.32^{commit}'                     # f57b784f7；v0.8.32^{tree}=ce75cce3d（入库 vendor/hermes-studio 树对象标识相同）
git -C upstream/hermes-studio diff --shortstat v0.8.30 v0.8.32                         # 62 files changed, 1070 insertions(+), 569 deletions(-)
gh api repos/NousResearch/hermes-agent/releases/latest --jq .tag_name                 # v0.23.5（持平；tag 面另有 rc.1-v0.23.6 / abandoned-rc.1-v0.23.6 两个预发布）
gh api repos/NousResearch/hermes-agent/compare/v0.23.5...main --jq .ahead_by           # 403→409（同日两次实测，canary 流持续推送，不追）
git -C upstream/zcode fetch origin && git -C upstream/zcode rev-parse --short origin/main   # a4b44451（4.0.0，持平）
gh api repos/semantica-agi/semantica/compare/v0.7.0...main --jq .ahead_by              # 290
gh api repos/ForeactLabs/OpenExecutive/releases/latest --jq .tag_name                  # v0.8.0（11-27，跨 minor）
gh api repos/ForeactLabs/OpenExecutive/compare/v0.8.0...main --jq .ahead_by            # 39（v0.7.7...main 107；30319d9...main 497）
gh api repos/mattpocock/skills/compare/v1.3.2...main --jq .ahead_by                    # 19（tag 顶仍 v1.3.2）
gh api repos/addyosmani/agent-skills/releases/latest --jq .tag_name                    # 0.6.18（11-24；0.6.17...0.6.18=39c/57 文件）
gh api repos/microsoft/SkillOpt/compare/v0.2.0...main --jq .ahead_by                   # 456
gh api repos/ZHangZHengEric/Sage/compare/v2.2.0...main --jq .ahead_by                  # 64
gh api repos/owl234/ARL-Next/releases/latest --jq .tag_name                            # v1.5.2（11-25；v1.5.1...main 13；v1.4.3...main 102）
gh api repos/zylc369/OpenSecurity/compare/2.0...main --jq .ahead_by                    # 200（持平）
gh api repos/withmarbleapp/os-taxonomy/compare/fc060c46aca8a8797bf23153a16e018100f6f901...main --jq .ahead_by  # 215
gh api repos/earendil-works/pi/tags --jq '.[0:3].[].name'                              # v1.7.0 v1.6.1 v1.6.0（v1.7.0...main 28）
gh api repos/kvcache-ai/AgentENV/tags --jq '.[0].name'                                 # v0.2.6（v0.2.5...main 45）
gh api repos/deepseek-ai/DeepInfer/compare/553741557a57df44a46fb3ab72b6aafeaf945337...nv-dev --jq .ahead_by    # 29（持平）
gh api repos/mitre-attack/attack-stix-data/tags --jq '.[0].name'                       # v20.1（持平；上游 CHANGELOG 已迁址）
gh api repos/AIPentest/CyberStrikeAI --jq .full_name                                    # 404（上游仓不可达）
gh api repos/AMAP-ML/LongHorizon-Harness/compare/v0.1.8...main --jq .ahead_by          # 11（持平；lh-harness 仓名正名）
gh api repos/Tongyi-MAI/MobileWorld/commits?since=2026-10-23T00:00:00Z --jq length     # 11
npm view rea-agents version                                                            # 6.10.1；本机 rea --version 同点
npm view @deepseek-ai/dsh dist-tags --json                                             # latest=next=0.2.2-rc.5；alpha=0.2.3-alpha.3；本机 dsh --version 同点
npm view exa-mcp-server version                                                        # 3.5.1（本批 3.4.3→3.5.1）
# 本机面：vendor/hermes-studio/packages/desktop/package.json=0.8.32（pristine）；vendor/zcode/package.json=4.0.0；custom/server/zcode/vendor/rpc pin=@a4b44451

# 2026-12-02 点名刷新（gh api/npm/PyPI/uv/本机 git 五通道；compare 一律 compare 接口取精确值）
gh api repos/EKKOLearnAI/ekko-studio/releases/latest --jq '{tag_name,published_at}'   # v0.8.35 / 2026-12-02T12:19:30Z
git -C upstream/hermes-studio rev-parse --short 'v0.8.35^{commit}'                     # 1692c0a1d；v0.8.35^{tree}=7083a05b（入库树对象标识相同）
git -C upstream/hermes-studio diff --shortstat v0.8.32 v0.8.35                         # 164 files changed, 12931 insertions(+), 865 deletions(-)
gh api repos/NousResearch/hermes-agent/releases/latest --jq '{tag_name,published_at}'  # v0.23.6 / 2026-12-02T05:35:59Z
git -C upstream/hermes-agent rev-parse --short 'v0.23.6^{commit}'                      # a6d60eda2a；v0.23.6^{tree}=2ff79868（入库树对象标识相同）
git -C upstream/hermes-agent diff --shortstat v0.23.5 v0.23.6                          # 4998 files changed, 165466 insertions(+), 103936 deletions(-)
git -C upstream/zcode fetch origin && git -C upstream/zcode rev-parse --short origin/main   # a4b44451（4.0.0，持平）
gh api repos/semantica-agi/semantica/compare/v0.7.0...main --jq .ahead_by              # 290（持平）
gh api repos/ForeactLabs/OpenExecutive/releases/latest --jq .tag_name                  # v0.8.1（12-01）；v0.8.0...v0.8.1=81；v0.8.1...main=19
gh api repos/mattpocock/skills/compare/v1.3.2...main --jq .ahead_by                    # 25（tag 顶仍 v1.3.2）
gh api repos/earendil-works/pi/compare/v1.7.0...main --jq .ahead_by                    # 1034（11-29 记 28；tag 顶仍 v1.7.0）
gh api repos/microsoft/SkillOpt/compare/v0.2.0...main --jq .ahead_by                   # 459
gh api repos/ZHangZHengEric/Sage/compare/v2.2.0...main --jq .ahead_by                  # 95
gh api repos/owl234/ARL-Next/compare/v1.5.2...main --jq .ahead_by                      # 4
gh api repos/zylc369/OpenSecurity/compare/2.0...main --jq .ahead_by                    # 200（持平）
gh api repos/withmarbleapp/os-taxonomy/compare/fc060c46...main --jq .ahead_by          # 220
gh api repos/deepseek-ai/DeepInfer/compare/5537415...nv-dev --jq .ahead_by             # 29（持平）
gh api repos/x402-foundation/x402/compare/e35bf884...main --jq .ahead_by               # 75
gh api repos/a2aproject/A2A/compare/v1.0.1...main --jq .ahead_by                       # 108
gh api repos/element-hq/element-web/compare/v1.12.36...develop --jq .ahead_by          # 144（stable v1.12.36 持平）
gh api repos/AIPentest/CyberStrikeAI --jq .full_name                                    # 404（上游仓持续不可达）
npm view rea-agents version                                                            # 7.0.0；本机 rea --version 同点（12-02 升级）
npm view ruflo version; npm view @rpamis/comet version; npm view @openai/codex version  # 3.82.0 / 0.5.8 / 0.173.0（本机三件升级回读一致）
npm view exa-mcp-server version                                                        # 3.5.1（持平）
# 本机面：vendor/hermes-studio/packages/desktop/package.json=0.8.35（pristine）；vendor/zcode/package.json=4.0.0

# 2026-12-03 裁决执行批（派卡前当场复测；compare 一律 compare 接口取精确值）
gh api repos/earendil-works/pi/compare/v1.7.0...main --jq .ahead_by                  # 1249（12-02 记 1034；tag 顶仍 v1.7.0；main 头 4fcd17e9）
gh api repos/ForeactLabs/OpenExecutive/compare/v0.8.1...main --jq .ahead_by          # 57（12-02 记 19；v0.8.0...v0.8.1=81；85e2fd78...main=99＝42＋57）
gh api repos/ZHangZHengEric/Sage/compare/v2.2.0...main --jq .ahead_by                # 95（33c48de502...main=30；tag 顶仍 v2.2.0；main 头 59ee855b）
gh api repos/x402-foundation/x402/compare/e35bf884...main --jq .ahead_by             # 75（与 12-02 一致；main 头 c0b465d5）
npm view @x402/core version                                                          # 2.33.0（12-01T20:36Z 发布，dist-tags latest）
curl -s https://pypi.org/pypi/x402/json | jq -r '.info.version'                      # 2.30.0（12-02T19:08Z 上传；发版提交 60d769393d）
gh api repos/yechao-zhang/red-team-agent-skills --jq .pushed_at                      # 2026-01-24T11:55:56Z（RedEvoAgent 配套仓，零复活）
gh api repos/zhengkid/Dream-RSI --jq .pushed_at                                      # 2026-10-23T18:30:23Z（Dream-RSI 论文/项目页仓）
gh api repos/google-research/dream-rsi --jq '{created_at,pushed_at}'                 # 2026-10-06 / 2026-10-08（代码正主，10 月开源，零 tag）
gh api repos/AIPentest/CyberStrikeAI --jq .full_name                                 # 404（上游仓持续不可达，12-03 13:51 CST 复测）
# arXiv：2608.27439（RedEvoAgent）仍 v2 无 v3；2609.14858（Dream-RSI）已出 v2（2026-10-06）

# 2026-12-03 点名触发复测+本机升级（本表 §二-11/§4.8-4.10 依据）：
npm view rea-agents dist-tags --json        # latest 7.0.0（本机 11-22~12-03 间被静默升级，勘误 #16）
rea mcp doctor                              # healthy=true；tools 274/274；prompts 6/6；catalog digest 一致
gh api repos/ForeactLabs/OpenExecutive/tags --jq '.[0].name'                  # v0.8.1
gh api repos/ForeactLabs/OpenExecutive/compare/e22e9b23...HEAD --jq .ahead_by # 182
gh api repos/x402-foundation/x402/compare/e35bf884...HEAD --jq .ahead_by      # 78
gh api repos/addyosmani/agent-skills/tags --jq '.[0].name'                    # 0.6.19
gh api repos/addyosmani/agent-skills/compare/0.6.17...main --jq .ahead_by     # 91
gh api repos/semantica-agi/semantica/compare/1e14db0af...HEAD --jq .ahead_by  # 34（tag 仍 v0.7.0）
gh api repos/mattpocock/skills/commits?since=2026-11-22T00:00:00Z --jq length # 18
gh api repos/earendil-works/pi/tags --jq '.[0].name'                          # v1.8.0
gh api repos/owl234/ARL-Next/releases --jq '.[0].tag_name'                    # v1.5.2
gh api repos/kvcache-ai/AgentENV/tags --jq '.[0].name'                        # v0.2.6
npm view agent-desktop dist-tags --json    # latest 1.4.0（本机 12-03 升级）
gh api repos/Tencent/WeKnora/tags --jq '.[0].name'                            # v0.9.1（在产本机 v0.9.0，待裁决）
gh api repos/Noelo-Lab/Kuna/releases --jq '.[0].tag_name'                     # v1.1014（本机 12-03 换绑）
gh api repos/mitre-attack/attack-STIX-data/releases --jq '.[0].tag_name'      # v20.1（11-05 发布）
gh api repos/AIPentest/CyberStrikeAI --jq .pushed_at                          # 404 → 勘误 #17
gh api repos/shirudo-dev/shirudo --jq .stargazers_count                       # 2680（新登记）
gh api repos/Tencent/LoopForge/tags --jq '.[0].name'                          # v0.4.3（新登记）
gh api repos/nacos-group/nacos-plugin --jq .pushed_at                         # 2026-11-20（新登记）
# RETIRED 静默复查（12-03）：AP2=06-17（169d）；ACP=07-18（138d）；openclaw-sec-skills=06-25（161d）；hexstrike-ai=08-03（122d）；stdf_mcp=2025-12-06（362d）；openagentontology=11-17（compare 09706eac...HEAD=0）
# 本机升级与验证（12-03）：agent-desktop --version=1.4.0（status ok=true, 9 surfaces, 230 refs）；kuna-v1.1014/kuna --version=1.1014；
#   kuna tar.gz SHA256 实测 f1c7da24b31f…60595；jadx-headless-mcp-0.8.0-all.jar SHA256=4b9a01c2…2372（=REA 官方锚）；
#   wrapper env rea doctor 全绿（ghidra 12.2 八项 healthy / jadx 0.8.0 bridge validated / kuna 1.1014 / 唯一红=ida）；
#   rea decompile /tmp/cat_x64 main --provider kuna（ARM64 ELF）→ evidence_format 2（kuna 1.1014）；
#   rea setup --skill-client claude_code/codex/hermes/zcode --skill --yes → 4 处副本 version 63；rea setup --client zcode/dsh/kiro --yes → differing 清零

# 2026-12-03 晚第六轮增量复测（本表 §二-12 依据）：
gh api repos/ForeactLabs/OpenExecutive/compare/21d23569...HEAD --jq .ahead_by    # 1（v0.8.1 不变，15:15 push）
gh api repos/x402-foundation/x402/compare/870953db...HEAD --jq .ahead_by         # 0
gh api repos/addyosmani/agent-skills/compare/0.6.19...main --jq .ahead_by        # 0（tag 0.6.19 不变）
gh api repos/semantica-agi/semantica/compare/a71639c3b...HEAD --jq .ahead_by     # 0
gh api repos/Zyrexnn/Cybermes/compare/v3.5.1...HEAD --jq .ahead_by               # 3
gh api repos/mattpocock/skills/commits?since=2026-12-03T12:00:00Z --jq length    # 1（累计 19c since 11-22，tag v1.3.2 不变）
gh api repos/earendil-works/pi/tags --jq '.[0].name'                             # v1.8.0 不变（14:57 push）
gh api repos/anthropics/commerce-agents/commits?since=2026-11-24T00:00:00Z --jq length  # 0（欠账定性收口）
gh api repos/zylc369/OpenSecurity/commits?since=2026-11-28T00:00:00Z --jq length # 0（欠账定性收口）
gh api repos/MirroS-Lab/HarnessEval-W --jq .pushed_at                            # 2026-09-07（87 天，12-06 到线）
gh api repos/CWNApps/openagentontology/compare/09706eac...HEAD --jq .ahead_by    # 0（观察线维持）
gh api repos/ZHangZHengEric/Sage/compare/59ee855b...main --jq .ahead_by          # 1（微量）
# RETIRED 静默复查（12-03b）：AP2=06-17（169d）；ACP=07-18（138d）；openclaw-sec-skills=06-25（161d）；hexstrike-ai=08-03（122d）；stdf_mcp=2025-12-06（362d）
# 本机面机械比对（12-03b，第五次执行）：rea=7.0.0=latest；agent-desktop=1.4.0=latest；dsh=rc.5=latest（alpha 0.2.3-alpha.3）；webcrack=2.16.0=latest；
#   wrapper REA_KUNA_COMMAND=kuna-v1.1014 ✅；jadx jar SHA256 4b9a01c2…=0.8.0 官方锚 ✅；ghidra 12.2 在位；lh-harness PyPI=0.1.8；WeKnora 容器=v0.9.0×3（上游 v0.9.1 待裁决）
# 2026-12-03 晚点名刷新（gh api 认证口径同上）
gh api repos/EKKOLearnAI/hermes-studio/releases/latest --jq '{tag_name,published_at}'        # v0.8.36 / 2026-12-03T02:16:00Z
gh api repos/EKKOLearnAI/hermes-studio/compare/v0.8.35...v0.8.36 --jq '{ahead_by,behind_by}'  # 4/0
gh api repos/NousResearch/hermes-agent/releases/latest --jq .tag_name                        # v0.23.6（持平）
gh api repos/earendil-works/pi/tags --jq '.[0].name'                                         # v1.8.0（12-03T12:41Z）
gh api repos/earendil-works/pi/compare/v1.7.0...main --jq .ahead_by                          # 报告钉 1370（其后高速推进，复跑 1413）
gh api repos/ForeactLabs/OpenExecutive/compare/v0.8.1...main --jq .ahead_by                  # 57（报告钉；复跑 58）
gh api repos/ZHangZHengEric/Sage/compare/33c48de502...main --jq .ahead_by                    # 30（报告钉；复跑 31）
gh api repos/x402-foundation/x402/compare/e35bf884...main --jq .ahead_by                     # 80（零漂移，tip 870953dbba）
gh api repos/addyosmani/agent-skills/compare/0.6.17...main --jq .ahead_by                    # 91（零漂移，tip=0.6.19=57d90c8b）
gh api repos/mattpocock/skills/compare/v1.3.2...main --jq .ahead_by                          # 27
npm view @fission-ai/openspec version          # 2.3.0（本地两副本已升）
npm view @openai/codex-security version        # 0.12.1（注意裸名 codex-security 是 0.0.2 抢注包）
npm ls -g --prefix /usr/local --depth=0 | grep -E 'openspec|open-code-review'                 # 2.3.0 / 1.14.8
npm ls -g --prefix /opt/homebrew --depth=0 | grep -E 'openspec|codex-security|open-code-review'  # 2.3.0 / 0.12.1 / 1.14.8

# 2026-12-04 发版批点名复核（三树发布版与 main 领先数；swarm-yuan 22 行查新见 skills/swarm-yuan/docs/research/R154-runtime-refresh.md）
gh api repos/EKKOLearnAI/ekko-studio/releases/latest --jq .tag_name                               # v0.8.36（持平）
gh api repos/EKKOLearnAI/ekko-studio/compare/v0.8.36...main --jq .ahead_by                       # 4
gh api repos/NousResearch/hermes-agent/releases/latest --jq .tag_name                             # v0.23.6（持平）
gh api repos/NousResearch/hermes-agent/compare/v0.23.6...main --jq .ahead_by                     # 1294
gh api repos/zai-org/zcode/releases/latest --jq .tag_name                                         # v4.0.0（持平，main 同点）
gh api repos/garrytan/gstack/tags --jq '.[0].name'                                                # v1.106.5.0（持平；#5028 只在 main）
bash skills/swarm-yuan/scripts/upstream-probe.sh --json                                           # 22 行 0 移动（13 行 drift 为格式假象）

# 2026-12-11 台账点名刷新批（本表 §二-16 依据；采集窗 2026-12-10T16:30Z 起，gh api/npm/PyPI/闭源 changelog 四通道）：
npm view rea-agents dist-tags --json                                                              # latest 7.1.0（12-09T23:54Z 发；本机 rea --version=7.0.0 落后一版）
gh api repos/owl234/ARL-Next/releases/latest --jq '{tag_name,published_at}'                       # v1.5.4 / 2026-12-09T04:03Z（v1.5.3→v1.5.4，8c）
gh api repos/semantica-agi/semantica/releases/latest --jq '{tag_name,published_at}'               # v0.8.0 / 2026-12-08T20:22Z（钉版仍 v0.7.0）
gh api repos/ForeactLabs/OpenExecutive/releases --jq '.[0:2].[].tag_name'                         # v0.8.4 v0.8.3（12-05/12-09 两连发）
gh api repos/earendil-works/pi/releases/latest --jq '{tag_name,published_at}'                     # v1.9.0 / 2026-12-09T21:11Z（v1.8.0...main 达 1030c）
gh api repos/Tencent/LoopForge/releases/latest --jq '{tag_name,published_at}'                     # v0.4.5 / 2026-12-06T20:03Z（新 tag 后 +54c）
npm view agent-desktop dist-tags --json                                                           # latest 1.4.1（12-09T23:20Z 发；本机 1.4.0）
gh api repos/infiniflow/ragflow/releases/latest --jq '{tag_name,published_at}'                    # v1.1.0 / 2026-12-07T11:54Z
gh api repos/Ernket/CodeScan-Artex/releases --jq '.[0].tag_name'                                  # v0.3.5（12-07T17:31Z）
gh api repos/shirudo-dev/shirudo/compare/f852db19...main --jq '{ahead_by}'                        # 51（main 头 2cdc678c）
gh api repos/ZHangZHengEric/Sage/compare/v2.2.0...main --jq .ahead_by                             # 122（窗内 +27c）
gh api repos/didi/HelixHarness/compare/ad6c1bff...main --jq '{ahead_by}'                          # 73（main 头 5d46460e）
gh api repos/x402-foundation/x402/compare/870953db...main --jq '{ahead_by}'                       # 49（main 头 d2c7782a）
npm view @x402/core version                                                                       # 2.33.0（零发版）
curl -s https://pypi.org/pypi/x402/json | jq -r '.info.version'                                   # 2.30.0（零发版）
gh api repos/microsoft/SkillOpt/compare/v0.2.0...main --jq .ahead_by                              # 窗内 +16c（无新 tag）
gh api repos/mattpocock/skills/compare/v1.3.2...main --jq .ahead_by                               # 窗内 +10c（tag 顶仍 v1.3.2）
gh api repos/kvcache-ai/AgentENV/compare/v0.2.6...main --jq .ahead_by                             # 窗内 +9c
gh api repos/deepseek-ai/DeepInfer/compare/5537415...main --jq .ahead_by                          # 窗内 main +2c
gh api repos/a2aproject/A2A/compare/v1.0.1...main --jq .ahead_by                                  # 窗内 +1c（tag 面仍 v1.1.0-rc）
gh api "repos/DEEP-JLU/Awesome-Graph-Engineering/commits?since=2026-12-06T00:00:00Z" --jq length  # 4
gh api repos/fossi-foundation/open-pdks --jq .pushed_at                                           # 新 push（零 tag/零 release 变化）
gh api repos/bowenliang123/dsh-context/releases/latest --jq .tag_name                             # v0.92.0（v0.90.1→v0.92.0）
# multica：v0.14.1→v0.14.3（releases/tags 面）
npm view @anthropic-ai/claude-code version                                                        # 2.1.341（2.1.337→2.1.341）
npm view @openai/codex version                                                                    # 0.175.0（rust-v0.174.0→0.175.0）
# Kimi Code：2.9.0→2.10.0（gh tag 面；npm latest 2.9.1 滞后）
# MiniMax Code：v0.7.2→v0.8.5（releases/tags 面）
gh api repos/QwenLM/qwen-code/releases/latest --jq .tag_name                                      # v0.29.8（v0.29.4→v0.29.8）
# Antigravity：App 2.38.0→2.39.0（官方 changelog；CLI 轴本轮页面截断未采集）
# Qoder：0.6.2→0.6.8（changelog.qoder.cn）
# WorkBuddy 5.12.3→5.13.0／CodeBuddy CLI 2.189.0→2.191.0（闭源 changelog／CNB CHANGELOG）
# ---- 零变化 27 行持平读数 ----
gh api repos/NationalSecurityAgency/ghidra/releases/latest --jq .tag_name                         # Ghidra_12.2_build（持平）
gh api repos/shiyeshu/Autopt/compare/06c834e...main --jq .ahead_by                                # 43（持平）
gh api repos/Zyrexnn/Cybermes --jq .pushed_at                                                     # 2026-12-08T00:53:05Z（repo 有 push）；compare v3.5.1...main=3、...dev=2 均持平（勘误 #30）
gh api repos/JoasASantos/REA-Prompts --jq .pushed_at                                              # 持平（末 push 11-05）
gh api repos/zylc369/OpenSecurity/compare/2.0...main --jq .ahead_by                               # 200（持平）
gh api repos/yechao-zhang/red-team-agent-skills --jq .pushed_at                                   # 持平（RedEvoAgent 配套仓轴，末 push 2026-01-24）
gh api repos/addyosmani/agent-skills/releases/latest --jq .tag_name                               # 0.6.19（持平）
npm view @deepseek-ai/dsh dist-tags --json                                                        # latest=next=0.2.2-rc.5；alpha=0.2.3-alpha.4（三通道持平）
gh api repos/QoderAI/better-harness/compare/v0.6.4...main --jq .ahead_by                          # 361（持平）
curl -s https://pypi.org/pypi/lh-harness/json | jq -r '.info.version'                             # 0.1.8（持平）
gh api repos/StartLuxLabs/StartLux-Decision/compare/v1.1.0...main --jq .ahead_by                  # 21（持平）
gh api repos/google-research/harness2/compare/1cfe254...main --jq .ahead_by                       # 18（持平）
# Dream-RSI 系 5 仓（zhengkid/Dream-RSI、google-research/dream-rsi、IQuestLab/ModularRSI、Tongyi-MAI/Qwen-Planner-Agent、Tongyi-MAI/MobileWorld）零变化
gh api repos/Tongyi-MAI/Qwen-Planner-Agent --jq .pushed_at                                        # 2026-09-26（静默 76 天，2026-12-25 到 90 天线）
gh api repos/edmcouncil/fibo/compare/master_2026Q3...master --jq .ahead_by                        # 3（持平）
gh api repos/CWNApps/openagentontology/compare/09706eac...HEAD --jq .ahead_by                     # 0（复活观察线维持）
gh api repos/withmarbleapp/os-taxonomy/compare/fc060c46...main --jq .ahead_by                     # 220（持平）
gh api repos/mitre-attack/attack-stix-data/tags --jq '.[0].name'                                  # v20.1（持平）
# deepseek-recipe：origin/main=935817c identical（本地快照持平）
# Sonic Harness：闭源无 repo，不可测
gh api repos/Tencent/WeKnora/releases/latest --jq .tag_name                                       # v0.9.1（在产=最新 release；v0.9.1...main 已攒 396c 未发版）
gh api repos/StefanSchippers/xschem --jq '{pushed_at,stargazers_count}'                           # 3.4.7 线持平
gh api repos/nacos-group/nacos-plugin --jq .pushed_at                                             # 持平（末 push 11-20）
# mimo（XiaomiMiMo/MiMo-Code）：v0.1.18 持平
# routa：10-18 后零提交维持
# dsh-TUI：v0.20.2 持平
gh api repos/AIPentest/CyberStrikeAI --jq .full_name                                              # 404 维持；接续仓 Sycun/CyberStrikeAI 12-09 有 push
# ---- 勘误 #30 复核（2026-12-11 当日实测）----
gh api repos/anthropics/commerce-agents/commits?per_page=1 --jq '.[0].sha[0:8]'                   # 21829094（12-04T21:10Z 头未动；pushed_at=2026-12-04T21:12:29Z）
gh api repos/Zyrexnn/Cybermes/compare/v3.5.1...main --jq '{ahead_by}'                             # 3（...dev=2；12-08 push 落 dependabot/* 未跟踪分支）
# ---- RETIRED 复活检查（12-11 七线全零复活）----
gh api repos/google-agentic-commerce/ap2 --jq .pushed_at                                          # 06-17（177d）
gh api repos/agentic-commerce-protocol/agentic-commerce-protocol --jq .pushed_at                  # 07-18（146d）
gh api repos/Batman0506/openclaw-sec-skills --jq .pushed_at                                       # 06-25（169d）
gh api repos/0x4m4/hexstrike-ai --jq .pushed_at                                                   # 08-03（130d）
gh api repos/hexo-ai/sia --jq .pushed_at                                                          # 08-26（107d）
gh api repos/henryxu21/stdf_mcp --jq .pushed_at                                                   # 2025-12-06（370d）
gh api repos/MirroS-Lab/HarnessEval-W --jq .pushed_at                                             # 2026-09-07（95d；12-06 改判 RETIRED 维持）
# ---- 基线三树（版本与补丁权威口径在 vendor/VENDOR.md）----
gh api repos/EKKOLearnAI/ekko-studio/releases/latest --jq '{tag_name,published_at}'               # v0.8.40（本批换血 f37a6d94e→3dcc06c07f，4c/52f +713/−723）
gh api repos/NousResearch/hermes-agent/releases/latest --jq .tag_name                             # v1.0.1（本批换血 2e0157dd93→1432f26bd6，1545c/3044f）
gh api repos/zai-org/zcode/releases/latest --jq .tag_name                                         # v4.0.0（tag 面；基线口径=上游 main 4.2.0 @82a618d4 持平，同步口径=上游 main 变更）
# ---- 本机面机械比对（2026-12-11，第八次执行，只读）----
rea --version                                                                                     # 7.0.0（上游 7.1.0，落后一版）
grep REA_KUNA_COMMAND ~/lab/tools/rea-mcp-wrapper.sh                                              # kuna-v1.1015（上游 v1.1017，落后）
agent-desktop --version                                                                           # 1.4.0（上游 v1.4.1，落后一版）
dsh --version; npm ls -g webcrack --depth=0                                                       # 0.2.2-rc.5 / 2.16.0（持平）
ls ~/lab/tools | grep ghidra_12                                                                   # ghidra_12.2_PUBLIC（持平）
sha256 -q ~/lab/tools/jadx-headless-mcp-0.8.0-all.jar                                             # 4b9a01c2…（=0.8.0 官方锚，持平）
docker ps --format '{{.Image}}' | grep weknora                                                    # v0.9.1 三容器（持平）
npm view exa-mcp-server version                                                                   # 3.5.1（持平）

# 2026-12-14 台账全量刷新批（本表 §二-18 依据；采集窗 2026-12-14，gh api/npm/PyPI/官方 changelog 四通道，主会话五路并行测量＋七路 delta）：
git -C upstream/hermes-studio fetch --tags origin && git rev-list v0.8.41..v0.8.44 --count   # 25
git -C upstream/hermes-studio rev-parse v0.8.44^{tree}                                        # cd637b322e6b94f（入库子树同标识）
git -C upstream/hermes-agent fetch --tags origin && git rev-list v1.0.2..v1.0.3 --count       # 1687
git -C upstream/hermes-agent rev-parse v1.0.3^{tree}                                          # e45787098（入库子树同标识）
gh api repos/NousResearch/hermes-agent/releases/latest --jq '.tag_name+" "+.published_at'     # v1.0.3 2026-12-12T20:35:40Z
gh api repos/EKKOLearnAI/ekko-studio/releases/latest --jq .tag_name                           # v0.8.43（发布页滞后；v0.8.44 tag 12-14 落、恰为 main 头）
git -C upstream/zcode ls-remote origin refs/heads/main                                        # 82a618d4（与钉版同提交，持平）
gh api repos/shirudo-dev/shirudo/compare/2cdc678c...ed73b260 --jq .ahead_by                   # 67
gh api repos/earendil-works/pi/releases --jq '.[0].tag_name'                                  # v1.10.0；v1.10.0...main=778c
npm view @deepseek-ai/dsh dist-tags --json                                                    # latest=next=0.3.0-rc.1（12-12T11:59Z）；alpha=0.3.0-alpha.1
npm view @anthropic-ai/claude-code version                                                    # 2.1.346（stable 钉 2.1.332）
npm view @openai/codex dist-tags --json                                                       # latest=0.177.4；alpha=0.178.0-alpha.5
npm view @qwen-code/qwen-code version                                                         # 0.30.0（12-13T19:15Z；行内包名 -cli 后缀 404 已订正）
gh api repos/kvcache-ai/AgentENV/releases/latest --jq '.tag_name+" "+.published_at'           # v0.2.7 2026-12-04T03:31Z；v0.2.6...main=119c
npm view @x402/core version                                                                   # 2.34.0（12-10T21:01Z 发；PyPI 2.31.0 同源）
gh api repos/ForeactLabs/OpenExecutive/releases --jq '.[0].tag_name'                          # v0.8.6（12-13）；v0.8.4...main=8c、v0.8.6...main=3c
gh api repos/didi/HelixHarness/tags --jq '.[0].name'                                          # 1.2.1（恰钉 main 头 ea49ce3e）
gh api repos/shirudo-dev/shirudo --jq .pushed_at                                              # 2026-12-13T17:46Z
gh api repos/0x4m4/HexStrikeAI --jq .pushed_at                                                # 404（两次实测，仓不可达）
gh api repos/Tencent/WeKnora/releases/latest --jq .tag_name                                   # v0.9.1（在产=最新；main 积压 420c）
bash skills/swarm-yuan/scripts/upstream-probe.sh --json                                       # 13 行移动（R159 轮，runtimes.tsv 进位）
npm view agent-desktop dist-tags.latest                                                       # 1.4.1（持平）

# 2026-12-17 台账全量刷新批（本表 §二-19 依据；采集窗 2026-12-17 00:09–00:16 +08:00，gh api/npm/PyPI/官方 changelog 四通道，主会话五路并行测量＋四路 delta）：
git -C upstream/hermes-studio fetch --tags origin && git -C upstream/hermes-studio rev-parse 'v0.8.46^{commit}'  # 33d1940ce68c（v0.8.44→v0.8.46 换血，tag＝main 头）
git -C upstream/hermes-studio rev-parse 'v0.8.46^{tree}'                                # fd9e79810e69（入库子树同标识）
git -C upstream/hermes-studio rev-list --count v0.8.44..v0.8.46                       # 16
git -C upstream/hermes-studio rev-list --count v0.8.46..origin/main                   # 0（tag＝main 头，D1 直钉先例适用）
git -C upstream/hermes-studio diff --shortstat v0.8.44 v0.8.46                        # 156 files changed, 7476 insertions(+), 1260 deletions(-)
gh api repos/EKKOLearnAI/ekko-studio/releases --jq '.[0:3][] | .tag_name+" "+.published_at+" prerelease="+(.prerelease|tostring)'  # v0.8.46 2026-12-16T05:22Z／v0.8.45 12-15T03:43Z／v0.8.44 12-14T05:35Z，全 stable
gh api repos/NousResearch/hermes-agent/releases/latest --jq '.tag_name+" "+.published_at'  # v1.0.5 2026-12-16T13:28Z（=钉版，持平）
git -C upstream/zcode ls-remote origin refs/heads/main                                # 82a618d43999（与钉版同提交，持平）
npm run catalog-check -- --refresh                                                    # 宿主 4.2.1：8099 键 / 111 命名空间（420→421：新增 66 键、移除 1 键）
gh api repos/earendil-works/pi/compare/e5f16d57a...main --jq .ahead_by                # 1279（pi-harness 五轮 delta 窗口）
gh api repos/shirudo-dev/shirudo/compare/ed73b260...main --jq .ahead_by               # 175
gh api repos/x402-foundation/x402/compare/5a74911651...main --jq '{ahead_by,files:(.files|length)}'  # 31 / 139
npm view @x402/core version                                                            # 2.34.0（持平）
curl -s https://registry.npmmirror.com/-/package/@x402/base/dist-tags                  # {"latest":"2.34.0"}（@x402/base 首发；GitHub 断网期间经国内 npm 镜像核验）
curl -s https://registry.npmmirror.com/@x402/base | jq -r '.time | to_entries[] | select(.key != "created" and .key != "modified") | .key+" "+.value'   # 2.34.0 2026-12-14T20:12:01Z／0.0.0-stage 2026-12-14T20:03:49Z
gh api repos/owl234/ARL-Next/releases/latest --jq '.tag_name+" "+.published_at'       # v1.6.0 2026-12-15T09:53Z（恰钉 main 头；v1.5.4...v1.6.0 14c/165 文件；wih 引擎目录 0 文件变化、路由层 assetWih.py +4 行，匹配须不区分大小写）
npm view @deepseek-ai/dsh dist-tags --json                                             # latest=next=0.3.0-rc.3（12-16T08:47Z）；alpha=0.3.0-alpha.1
npm view @anthropic-ai/claude-code dist-tags --json                                    # latest=2.1.348（12-15T17:10Z）；next=2.1.349
npm view @openai/codex dist-tags --json                                                # latest=0.178.0（12-15T22:19Z）；alpha=0.180.0-alpha.2
npm view @qwen-code/qwen-code version                                                  # 0.30.3（12-15T19:43Z）
gh api repos/kvcache-ai/AgentENV/compare/v0.2.7...main --jq .ahead_by                 # 96（窗 +12c）
gh api repos/Tencent/WeKnora/compare/v0.9.1...main --jq .ahead_by                     # 454（窗 +34c 未发版）
gh api repos/0x4m4/hexstrike-ai --jq '{pushed_at,stargazers_count}'                   # 2026-08-03T14:33Z，14515★（136d）；大写拼法 404，勘误 #32
gh api repos/MirroS-Lab/HarnessEval-W --jq .pushed_at                                  # 2026-09-07T12:26Z（101d）
gh api repos/hexo-ai/sia --jq .pushed_at                                               # 2026-08-26T17:02Z（113d）
gh api repos/henryxu21/stdf_mcp --jq .pushed_at                                        # 2025-12-06T00:55Z（376d）
bash skills/swarm-yuan/scripts/upstream-probe.sh --json                               # 7 行移动（R160 轮，runtimes.tsv 进位）
# 本机面（第十一次，只读）：rea --version=7.1.0（=latest）；agent-desktop --version=1.4.1（=latest）；dsh --version=0.3.0-rc.3（=latest）；
#   claude --version=2.1.348（=latest）；npm -g：codex 0.173.0（上游 0.178.0）、dsh-tui 0.20.2（上游 0.21.3）落后——属更新轮默认范围（备份后升级），本批因网络故障未做，挂吸收总账 P201

# 2026-12-22 台账全量刷新批（本表 §二-20 依据；采集窗 2026-12-22T15:49–16:02Z，gh api/npm/PyPI/官方 changelog 四通道，一路只读子代理逐行测量＋主会话抽核；原始输出 ledger-rows/raw-*.txt）：
git -C upstream/hermes-studio fetch --tags origin && git -C upstream/hermes-studio rev-parse 'v0.8.48^{commit}'  # 9c79a08f1（v0.8.46→v0.8.48 换血，releases/latest）
git -C upstream/hermes-studio rev-parse 'v0.8.48^{tree}'                                # 71a39753987c（入库子树同标识）
git -C upstream/hermes-studio rev-list --count v0.8.46..v0.8.48                       # 14
git -C upstream/hermes-studio rev-list --count v0.8.48..origin/main                   # 8（tag 不是 main 头；按正式 tag 钉，不追 main）
git -C upstream/hermes-studio diff --shortstat v0.8.46 v0.8.48                        # 132 files changed, 5165 insertions(+), 467 deletions(-)
gh api repos/EKKOLearnAI/hermes-studio/releases/latest --jq '.tag_name+" "+.published_at'   # v0.8.48 2026-12-22T02:15:46Z
gh api repos/NousResearch/hermes-agent/releases/latest --jq '.tag_name+" "+.published_at'  # v1.0.8 2026-12-20T08:07:16Z（持平）
git -C upstream/zcode rev-list --count 82a618d4..origin/main                           # 0（持平）
bash skills/swarm-yuan/scripts/upstream-probe.sh --json                               # 版本轴 9 行移动（R163 轮；另 4 行为基线串前缀/后缀造成的字符串假漂移）
# 65 行：gh api repos/<o>/<r>/releases/latest｜releases｜tags｜compare/<基线>...main --jq .ahead_by；npm view <pkg> version｜dist-tags --json；
#   PyPI /pypi/<pkg>/json；原始输出与逐行读数 ledger-rows/raw-*.txt、readings.json
# 本机面（升级后）：claude-mem@17.18.1、@alibaba-group/open-code-review@1.15.0、@fission-ai/openspec@2.4.2、@openai/codex-security@0.15.1、
#   ruflo@3.88.1、graphifyy 0.9.132（uv tool）、codex-cli 0.179.0；均 --help 冒烟通过

# 2026-12-24 台账全量刷新批（本表 §二-21 依据；采集窗 2026-12-24T13:30–14:25Z，gh api（认证）／npm registry（显式 --registry=https://registry.npmjs.org/，避开用户级 .npmrc 的镜像指向）／PyPI JSON／git ls-remote／官方 changelog 页，一路只读子代理逐行测量＋主会话抽核五处；原始输出与逐行读数存仓外 /Volumes/YOURVOLUME/home-lab/release-v1037/ledger-rows/<节>-<序号>-<行名>.txt）：
# ---- 基线三树（版本与补丁权威口径在 vendor/VENDOR.md）----
gh api repos/NousResearch/hermes-agent/releases/latest --jq '.tag_name+" "+.published_at+" prerelease="+(.prerelease|tostring)'  # v1.1.0 2026-12-23T20:36:48Z prerelease=false（与钉值一致；v1.0.8→v1.1.0 同日换血批已到这一版；读数 13:34Z）
gh api repos/NousResearch/hermes-agent/git/ref/tags/v1.1.0 --jq '.object.type+" "+.object.sha'                  # tag da0bc9ced4a3a70c3c2458c23bd4fa187012638a（注解标签）
gh api repos/NousResearch/hermes-agent/git/tags/da0bc9ced4a3a70c3c2458c23bd4fa187012638a --jq '.tag+" -> "+.object.type+" "+.object.sha'  # v1.1.0 -> commit 064c0c9df2d1df27a813b5978bcd11fd757dcb2d
gh api repos/NousResearch/hermes-agent/compare/v1.1.0...main --jq '{ahead_by,behind_by,total_commits,status}'   # 133／0／133／ahead（13:34Z；14:05Z 再读 140，落表子代理 16:06Z 复读 239，canary 流不追）
gh api 'repos/NousResearch/hermes-agent/releases?per_page=30' --jq '[.[] | select(.tag_name|test("^v\\.1")) | .tag_name+" "+.published_at+" pre="+(.prerelease|tostring)] | .[]'  # v1.1.0 2026-12-23T20:36:48Z pre=false（v1.1.x 无稳定版）
gh api repos/EKKOLearnAI/hermes-studio/releases/latest --jq '.tag_name+" "+.published_at+" prerelease="+(.prerelease|tostring)'  # v0.8.48 2026-12-22T02:15:46Z prerelease=false（持平；读数 13:34Z）
gh api repos/EKKOLearnAI/hermes-studio/compare/v0.8.48...main --jq '{ahead_by,behind_by,total_commits,status}'  # 6／0／6／ahead；files=62（13:34Z 读，14:05Z 与落表子代理 16:06Z 复读仍 6）
git ls-remote https://github.com/zai-org/zcode.git refs/heads/main                                              # 82a618d43999f50b22115cfba5d602ec2c6b9e8b（与钉版同提交，持平；读数 13:36Z）
gh api repos/zai-org/zcode/compare/82a618d4...main --jq '{ahead_by,behind_by,total_commits,status}'             # 0／0／0／identical；tag 顶与 releases/latest 仍 v4.0.0；宿主安装版 4.2.1（源码未发）
# ---- 勘误 #34：12-22 批注「hermes-studio main 另有 8 个未发布提交」不成立（三条证据取自上游事件流）----
gh api --paginate 'repos/EKKOLearnAI/hermes-studio/events?per_page=100' --jq '.[] | select(.type=="PushEvent" and .payload.ref=="refs/heads/main") | .created_at+" before="+(.payload.before[0:9])' | grep '2026-12-22'  # main 在 12-22 有三次推送：02:02Z（前值 ebc6d9c92）／11:18Z（前值 9c79a08f1）／22:05Z（前值 7121869e0）
gh api repos/EKKOLearnAI/hermes-studio/compare/9c79a08f1...ebc6d9c92 --jq '{status,ahead_by,behind_by}'         # behind／0／2，第一次推送是普通快进、主干没有被改写，v0.8.48 的提交 9c79a08f1 就是这次推送落下的
gh api repos/EKKOLearnAI/hermes-studio/compare/v0.8.48...7121869e0 --jq '{ahead_by,behind_by}'                  # 1／0，发布时主干与 tag 同点，此后 +1（7121869e0，#4109）
git -C upstream/hermes-studio rev-list --count v0.8.48..origin/main                                             # 1（12-24 在本地缓存树复读：origin/main 停在 7121869e0，12-22 抓取后未再 fetch；12-22 批注的「8」不可复现，成因待持有人核）
# ---- AgentTeams（用户点名后补建，§3.3 行）----
gh api 'repos/agentscope-ai/AgentTeams/releases?per_page=12' --jq '.[] | .tag_name+" "+.published_at+" pre="+(.prerelease|tostring)'  # v1.3.0 2026-12-17T18:33:11Z／v1.2.9 2026-11-29T19:16:36Z／v1.2.8 2026-11-19T16:12:35Z／v1.2.7 2026-11-12T02:49:32Z／v1.2.6 2026-11-08T11:48:25Z／v1.2.5 2026-10-16T17:57:06Z（全 pre=false；落表子代理 15:55Z 只读复核一致）
gh api repos/agentscope-ai/AgentTeams --jq '{default_branch,pushed_at,stargazers_count}'                        # main；pushed_at 2026-12-24T14:48:50Z；6,417 星（主会话读数；落表子代理 15:55Z 复读 pushed_at 15:41:30Z、6,418 星，仓在动）
# ---- 判级、临线与勘误用到的读数（65 行逐行命令见仓外 report.md 第一节与各 <节>-<序号>-<行名>.txt，此处不重复）----
gh api repos/earendil-works/pi/compare/77f2d85e0...main --jq '{ahead_by}'                                       # 1246（13:44Z；主会话 23:50 复读 1248，主干在动）；v1.11.0...main=549 未发版
gh api repos/microsoft/SkillOpt/compare/v0.2.0...main --jq '{ahead_by}'                                         # 524（窗 +24，过 20c 线；12-24：🟡→🔴）
gh api repos/shirudo-dev/shirudo/compare/ee42a513...main --jq '{ahead_by,behind_by,total_commits}'              # 180／0／180（窗 +96／215 文件）
gh api repos/x402-foundation/x402/compare/b2028c6a...main --jq '{ahead_by}'                                     # 59（窗 +28／121 文件）
npm view @deepseek-ai/dsh dist-tags --json --registry=https://registry.npmjs.org/                               # latest=0.3.0-rc.4；next=0.3.0-rc.5（2026-12-23T08:53:49Z）；alpha=0.4.0-alpha.1（2026-12-23T14:38:31Z，跨 minor）
npm view @anthropic-ai/claude-code dist-tags --json --registry=https://registry.npmjs.org/                      # latest=next=2.1.358（2026-12-24T03:45:46Z）；stable=2.1.352
gh api repos/mitre-attack/attack-stix-data/releases/latest --jq '.tag_name+" "+.published_at'                   # v20.2 2026-12-23T18:08:41Z（v20.1...v20.2=2c／13 文件）
gh api repos/Tongyi-MAI/Qwen-Planner-Agent --jq .pushed_at                                                      # 2026-09-26T07:36:17Z（静默 89 天，12-25 到 90 天线）
gh api repos/didi/HelixHarness/compare/ea49ce3e...main --jq '{ahead_by}'                                        # 19（持平，差 1c 过 20c 线）
# RETIRED 复活检查（12-24 七线全零复活）：0x4m4/hexstrike-ai=08-03（143d）；MirroS-Lab/HarnessEval-W=09-07（108d）；hexo-ai/sia=08-26（120d）；google-agentic-commerce/ap2=06-17（190d）；agentic-commerce-protocol/agentic-commerce-protocol=07-18（159d）；Batman0506/openclaw-sec-skills=06-25（182d）；henryxu21/stdf_mcp=2025-12-06（383d）
bash skills/swarm-yuan/scripts/upstream-probe.sh --json                                                         # 22 行：探针报漂移 16（真移动 8、基线串假漂移 8）／不漂移 4／测不到 2；进位由 R164 另做
# 本机面（只读，13:57Z）：rea --version=7.2.0（=latest）；dsh --version=0.3.0-rc.4（=latest）；claude --version=2.1.357（latest 2.1.358）；agent-desktop --version=1.4.1（=latest）；
#   npm -g：@openai/codex 0.179.0（latest 0.180.0）、claude-mem 17.18.1（latest 17.20.2）、@openai/codex-security 0.15.1（latest 0.17.0）落后；dsh-tui 0.21.3、@fission-ai/openspec 2.4.2、gitnexus 1.6.12、@rpamis/comet 0.6.0、webcrack 2.16.0 持平；
#   uv tool graphifyy 0.9.132（PyPI 0.9.133）；REA wrapper 绑 kuna-v1.1023（上游 12-24T13:43Z 发 v1.1024，落后一版）；WeKnora 在产容器 v0.9.1 三件（app、docreader healthy）

# ---- 2026-12-27 吸收轮（L063）：取各仓源码快照与 release 读数；git 直连超时，全部走已认证 gh api ----
# 取数两步：commits/HEAD 取提交号 → tarball/<提交号> 取快照（解压到仓外 absorb-20261227/repos/）；release 读数出自各路报告
gh api repos/multica-ai/multica/commits/HEAD --jq .sha                            # 568ef1a0b7d0eee26f6221e893c09ad3d9004760
gh api repos/multica-ai/multica/releases/latest --jq '{tag_name,published_at}'       # v0.17.4 / 2026-12-25T09:54:29Z
gh api repos/stablyai/orca/commits/HEAD --jq .sha                                 # dff751cf711c4b25636cf4e3ade68f28997e4318
gh api repos/stablyai/orca/releases?per_page=5 --jq '.[0]|{tag_name,published_at}'  # v1.4.323 / 2026-12-25T17:04:15Z（仓内 package.json 仍写 1.4.214）
gh api repos/pingdotgg/t3code/commits/HEAD --jq .sha                              # 23f6b94cbeba7b0e940325fa92ad2a371eedef4e
gh api repos/pingdotgg/t3code/releases?per_page=5 --jq '.[0]|{tag_name,published_at}'  # v0.1.18 / 2026-12-26（其后 nightly 连发）
gh api repos/makecindy/cindy/commits/HEAD --jq .sha                               # 72fbf508788c8c37463dbe090cf306dfc0f0a7cb（v0.1.206 日期按题给材料）
gh api repos/herdrdev/herdr/commits/HEAD --jq .sha                                # fc0f99a5c54e40e60270c4f91c20ebaef03bb924
gh api repos/herdrdev/herdr/compare/v0.9.5...fc0f99a5 --jq '{status,ahead_by,behind_by}'  # diverged：主干在 v0.9.5（2026-10-14）之后约 32 个提交
gh api repos/keli-wen/cospan/commits/HEAD --jq .sha                               # bc65fd98fff932cdfa18be3e93c3d50492899d05（main，2026-12-24；v0.2.6 日期按题给材料）
gh api repos/volcengine/OpenViking/git/ref/tags/v0.6.0 --jq .object.sha            # b8340cc3dbd13414f71f79cd7104233f03887222（2026-12-24 发布；v0.5.10 为 99824bb7…）
# 勘误段：本批无读数订正。
```

## 七、整合勘误

1. 剔除幽灵条目：原主索引列「AutoPT (Dizzy-K) 148 天 RETIRED」——30 线台账查无此线（唯一 Autopt 是 shiyeshu，🔴 活跃），判定为索引笔误，已删（2026-10-28）。
2. x402 判级修正：原 v2 §七汇总误归 🟡，行内实为 🔴；10-28 复测≥100c 封顶，定 🔴（2026-10-28）。🔴 5→6 条、🟡 6→5 条。
3. 行数口径：本表分域行级机械计数 35 条，以本表为准（2026-10-28）。行数口径（2026-10-31 修正）：本表分域行级机械计数 **41 条**（10+15+4+4+3+5），其中 §3.2 由 9 改 11（原 9 是标题笔误，实际 10 行，加 HelixHarness 后 11）；§二判级合计 3🔴+10🟡+24🟢=37；此前「35 条」「36 条」「6/8/18」「3/10/23」口径作废。
5. 补漏（2026-10-28 用户质询后机械对账发现）：整合时漏落 OpenSecurity(zylc369) 与 RedEvoAgent 两行，已补回 §3.1——两线均 🟢 完结，无处置变化。
6. 混记勘误（2026-10-28 delta 报告发现）：「agent-skills 0.6.13→v1.3.1」原「agent-skills (mattpocock/skills) 0.6.13→v1.3.1」系两条不同线混记（addyosmani vs mattpocock）——0.6.13 属 addyosmani/agent-skills（tag 顶未动、10-13 后零 push），v1.3.1 属 mattpocock/skills（基线应为 2026-08-24 融合轮）。已拆两行；「市集三件套依赖此线」表述撤销（三件套上游=dsh plugin-market）。
7. 封顶修正（2026-10-28）：semantica 196c/OpenExecutive 113c 为 compare API 全量实测，此前「≥100c 封顶」为近似。判级结论不变。2026-10-31 复测 semantica 217c、OpenExecutive 124c（以 compare API 为准）。
4. 银翼评测系（v1 表 #11）为方法论类无版本轴，按口径移出组件表，落地状态归设计文档附录 B（2026-10-28）。
8. **REA 仓库名正名（2026-11-13）**：GitHub 源仓=morluto/rea；`rea-agents` 只是 npm 包名（gh api repos/rea-agents/rea 404）。§3.1 行已改；skill 的供应链纪律本就双名正确，无传导错误。
9. **agent-desktop 静默升级漏记账（2026-11-13）**：11-04 首登 1.1.0 后、11-13 复测前，本机已被升到 1.2.0（无台账记录，来源不明——疑似 brew/npm 例行动作）。11-13 实测本机 1.2.0→升 1.3.0。教训：本机部署组件版本面变化未过台账登记即发生；下轮季度重跑加本机面版本清单机械比对。
10. **npm 裸名陷阱（2026-11-13）**：pi-harness 线查 npm `pi-agent`（404）与 `pi-ai`（0.0.1 抢注包）均非 badlogic/pi-mono 真实线——版本轴应查仓内包名，§3.2 已注记。
11. **10-28 STANDARDS-MATRIX 刷新虚收（2026-11-14 实证）**：上轮吸收卡报 done，但 11-14 合并刷新时 references/ 全域 grep auth-capture|spendControls 零命中+矩阵变更日志无 10-28 条目——刷新从未落盘（虚收）。本轮吸收卡一次补齐并留归因条目。教训：**跨 profile 域文件的吸收验收必须落点文件 grep，不能只收卡面 done**（与本轮逐卡 grep 验收纪律互证）。
12. **在产组件 WeKnora 从未入账（2026-11-17 复盘机械扫描抓到）**：生产 KB（hermes-research-prod，2026-11-15 转正，docker 5 容器）是「本机常驻 runtime 依赖」却不在组件台账任何一域——部署转正动作与台账登记解耦是漏登根因。教训：**新组件部署转正时必须同步登记组件台账**（kb-platform-deployment 类部署 skill 的收尾清单应含台账登记步）；台账全面性不能只靠季度重跑，上线动作当日登记。本轮已补登 §3.6 并同步把「部署 skill 收尾含台账登记」写入维护契约第 6 条。
13. **判定窗口错位导致 RETIRED 误判（2026-11-22）**：openagentontology 11-17 判 RETIRED 依据 pushed_at=08-07，但同日 20:13 上游又 push——判定发生在 push 之前，结论被后续事实推翻。教训：RETIRED 判定与 push 检查应同时点取数；复活条款照旧每轮复查。已按复活回观察。
14. **仓库改名三例（2026-11-22）**：badlogic/pi-mono→**earendil-works/pi**；RTimothyEdwards/open_pdks→**fossi-foundation/open-pdks**；JoasASantos/REAP→**JoasASantos/REA-Prompts**（旧路径 404）。版本轴行已改；凡引用旧 org 的历史文档按「旧名+新名」并列，勿静默改写历史。
15. **台账本机版本面过期（2026-11-22）**：§3.2 DSH 行记「本机 npm 已装 0.2.2-rc.1」，实测本机为 **rc.5**（latest）。系 11-17 之后静默升级未登记，与勘误 #9 同族；本机版本面每轮必做 `npm ls -g` 实测，禁沿用旧记录。
16. **REA 本机静默跨 major 升级（2026-12-03）**：台账基准 6.10.1（11-22 亲装），12-03 复测发现本机已是 **7.0.0**（11-30 上游发布）——11-22 至 12-03 间发生，无台账记录、来源不明（与 #9/#15 同族，疑似 npm 例行动作）。当日补验证：doctor 全绿、kuna 反编译端到端出证、skill 副本与 registration 刷新。教训重申：本机版本面每轮实测必做；npm 全局包升级不经台账=静默面，考虑 npm-config 钉版本或升级后自检钩子。
17. **CyberStrikeAI 原仓 404（2026-12-03）**：AIPentest/CyberStrikeAI 已不存在（repo 删除或转移），`gh search` 同名多为 fork 群。该线 11-13 已收口（源码深读按当时 HEAD 完成），无在役依赖，判线完结；台账原记 org 名自此无法验证，登记终止。教训：上游轴组件的 org/repo 每轮复测顺带验存在性，404 即定性（删/转/改名三分）。
18. **11-29 轮 delta 全轮漏登（2026-12-03 发现）**：另一编排会话 11-29 已跑 openexec delta（swarm 卡 done，报告 openexec-delta-20261129）与 addyosmani delta（卡 done，报告 addyosmani-agent-skills-delta-20261129），且其必吸收 M1'-M4' 已落地集群（ccswitch-codex-provider-management v1.1.0 / claim-check v1.3.0 / worker-completion-independence-verification v1.12.0 / cybernetics-dual-lens v1.5.0 / decision-tiers.yaml「增补节 2026-11-29」在位，12-03 openexec 报告 grep 实证）——本台账全程未记。本台账基准窗口（11-22）与该轮窗口（11-29）并行存在双事实源；12-03 收口时 openexec 183c 已按「83c 复用 11-29+99c 复用其子代理报告交叉一致」合并，消解双源。教训：多编排会话并行时，delta 线以 swarm 板全板扫描为准入前置，勿只按本台账基准窗口判「待盘」。
19. **sage 线首次入账（2026-12-03）**：ZHangZHengEric/Sage（另一会话 12-03 报告 sage-delta-20261203/REPORT.md，53KB：33c48de502→main 59ee855b 复跑两次数值相同）——本台账此前无此线。补登见 §3.2 sage 行。教训同 #18。
20. **2026-10-31 上游仓改名**：hermes-studio 的 GitHub full_name 实为 `EKKOLearnAI/ekko-studio`（旧名 `hermes-studio` 是重定向别名）；`vendor/VENDOR.md` 的 remote 行需下次同步前更新。另：v1.0.x tag 是 Android 线（APK），不是桌面稳定线，不能拿它判「最新稳定」。
21. **2026-10-31 LongHorizon 日期勘误**：PyPI `lh-harness` 0.1.8 的 `upload_time` 实为 2026-10-21（原台账记 08-20），版本与判定不变。
22. **2026-10-31 A2A 版本勘误**：稳定 release 仍 v1.0.1，但 tag 面已出 `v1.1.0-rc`（2026-10-29）；台账按「稳定版」口径不升 🔴，只记 rc。
23. **2026-10-31 OpenExecutive / mattpocock 版本推进**：OpenExecutive 已发 v0.6.8（10-30），mattpocock/skills 已发 v1.3.2（10-29）；原 10-28 台账的 v0.6.6 / v1.3.1 已过期，delta 报告需按新 tag 重跑。
24. **2026-10-31 HelixHarness 迁移**：2026-10-30 吸收轮把 HelixHarness 行登记在旧账 `docs/upstream-analysis/component-ledger.md`，违反 2026-10-28「旧账冻结」指针；本轮迁入本表 §3.2，旧账该行删除，旧账恢复 10-28 冻结态。

25. **2026-11-29 element-web 许可口径更正**：冻结档案与本轮卡面写的「Apache-2.0」已过时——v1.12.35 与 v1.12.36 均为三重许可 AGPL-3.0-only／GPL-3.0-only／Element Commercial（README.md:101-117），窗口内许可未变；本仓定位仍是「参照不入仓＋fail-soft 503」，挂载的是预构建静态资产。挂载面实际是五枚补丁而非三枚（报告 §2.1）。
26. **2026-11-29 外置盘基线对 worker 不可读**：os-taxonomy 卡实测 shell、osascript、浏览器三通道对外置盘调研区均 EPERM；以后基线文档在外置盘的卡，卡面必须写兜底条款（以台账行与本机在役面为基线、过期清单锚本机文件行号）。
27. **2026-11-29 DeepInfer 落点已归档**：10-26 融合轮的两个落点技能现只在 `~/.hermes/skills-archive/`，其必吸收 5 项无法落位，记档待定交裁决。**同日晚处置**：查明这两个技能是 2026-11-21 23:28 批量归档的（同一时刻 479 个，属全队技能清单收敛治理，低频技能放归档区按需查阅），恢复等于推翻该治理；五条已补进归档副本（v1.1.0），技能不恢复。同时更正一处读法：`~/.hermes/skills-archive/aiteam-multimodal` 是按角色分的旧技能夹快照，不是一个同名的技能。
28. **2026-11-29 OpenSecurity 判级口径**：该线按提交数判级会把平台层工程当成融合面信号——2.0...main 的 200c 里，协议层目录只有一个文件 4+/1-。以后以 `.opencode/{agents,agents-rules,skills,plugins}` 有无差异为主、提交数为辅。
29. **2026-11-29 SkillOpt「全自动」标签过宽**：前沿报告 `docs/reports/2026-10-31-rsi-frontier-survey.md` §三 自动化列写「全自动」，对采纳面不成立——v0.2.0 起 `auto_adopt` 默认 False（`skillopt_sleep/config.py:58`），先暂存再显式采纳；全自动的只是核心训练环。同表星标 18.8k 已漂移到 19358；§九「两项安全修复」欠计数（窗口内安全主题 32c，另有 #264、#336、#381）。报告是历史文档不改写，以本条为准。
30. **2026-12-11 点名刷新批两处窗口口径出入**：①commerce-agents 本窗读「+1c」，当日复核 main 头仍 `21829094`（2026-12-04T21:10Z 合入，pushed_at=2026-12-04T21:12:29Z），主干自 12-04 零前进——+1c 系窗口边界口径差，行内照本窗实测记录并注本条，12-06 的「0c→3c」基数不改；②Cybermes 仓库级 pushed_at=2026-12-08T00:53:05Z（12-08 有 push），但 tracked 分支 compare `v3.5.1...main`=3c、`...dev`=2c 与 12-06 持平——push 落在 dependabot/* 等未跟踪分支，「零变化」判读不误。两处均以本条为准，不静默改历史读数（复核实测见 §六 本批命令块勘误段）。
31. **2026-12-14 全量刷新批八处读数出入**：①AgentENV 12-11 行「+9c」与今日 119c 不可调和（delta 报告 §二：同批已记 35c+61c 自相矛盾，机制未定，本窗以 119c 为准）；②x402 12-11 行「零发版」与 npm 2.34.0/PyPI 2.31.0 的 12-10T21Z 上传时刻冲突（北京 12-11 清晨落地，时差口径）；③commerce-agents「主干零前进」已失效（+2c 模型文档刷新，12-11T21:03Z 落）；④LoopForge 12-11「+54c」与今日同口径 compare 51c 倒挂（ahead_by 正常只增不减，疑报告窗锚口径或回滚，本窗以 51c 为准）；⑤LongHorizon 行「末 push 11-11」与 pushed_at 2026-12-01T07:50Z 不符（main compare 仍 12c，非 main 分支 push，HelixHarness P186 同型）；⑥Qwen Code 行内 npm 包名 @qwen-code/qwen-code-cli 应订正为 @qwen-code/qwen-code（-cli 404 实测）；⑦MiniMax Code 仓名订正 MiniMax-AI/minimax-code（非行内猜测的 MiniMaxAI/MiniMax-CLI-Code）；⑧Antigravity CLI 轴 1.5.16（changelog 页 Latest，11-24）与行内锚 1.5.24（12-06）口径冲突——疑上轮取自产品内自报版本，记档不静默回填。

32. **2026-12-17 全量刷新批十二处读数出入**：①HexStrikeAI——12-14 批与 §六 12-14 块记「原仓 404 两次实测、疑似删除/转私有」，实为大写拼法查询所致；正确仓名是小写 `0x4m4/hexstrike-ai`（14515 星，pushed_at 2026-08-03T14:33Z 未变），§3.1 行内的异常标注撤回（小写拼法读数出自本批 A5 子代理，主会话因网络故障未能复测，下次刷新先复核）。②LoopForge——12-11 行「v0.4.5 后 54c」与 12-14 行「51c」倒挂，定谳为 12-11 把 compare 基线错写成 v0.4.4（`compare/v0.4.4...v0.4.5` 恰 3c，54＝51+3），非 main 回滚或强推；本窗双轴同步 +1（v0.4.5...main 52、v0.4.4...main 55）。③Antigravity CLI 轴——12-14 行记「changelog Latest=1.5.16 与行内锚 1.5.24 不同轴」，本窗 changelog Latest=1.5.30（12-12），与 1.5.24 同轴连续，当时读数系页面滞后或截断。④Kimi Code——12-11 行「npm latest 2.9.1 滞后」已解除，npm 与 gh 同为 2.10.1。⑤commerce-agents——行内 12-11 复测文本「main 头仍 21829094b2、主干零前进」已失效（main 头 fdb88e34c4，2026-12-11T21:05Z），以 12-14 批注的 +2c 为准。⑥REA——npm 发布时间实测 2026-12-09T23:46:38Z，行内记 23:54Z。⑦CodeScan-Artex——12-11 批记「最新 release v0.3.5」时 v0.3.6（12-11T18:57Z）已在，漏记一档；12-14 的 v0.4.0 读数无误。⑧DSH——「升级门＝停（本机 node 不达标）」的 engines 事实未变，但本机已装 0.3.0-rc.3（npm 非 engine-strict 放行），表述改为「已装机、engines 名义未达」。⑨§二-18 的第十次本机面读数（rea 7.0.0 落后一版、dsh 落后两代、Kuna 沿用 12-11）已过时：本窗实测 rea 7.1.0、dsh 0.3.0-rc.3、Kuna v1.1022，三件均＝latest。⑩`upstream/deepseek-harness`、`upstream/dsh-context`、`upstream/dsh-TUI` 三个符号链接的目标卷 `/Volumes/YOURVOLUME/lab/ncwk-upstream-archive/…` 当前不存在；dsh 仓名改从 npm 的 repository.url 实证为 `deepseek-ai/deepseek-harness`。归档卷是否迁移属宿主操作，只登记。⑪12-14 批注改了 8 条判级，其中 4 条没有同步到判级单元：DSH（§3.2）单元仍写「🟢 本机同步／🟢 已对齐 latest」，HelixHarness、OpenExecutive、MiniMax Code 的单元末尾仍停在 12-11 的 🔴。本批按批注在四个单元末尾补上现行判级；判级单元是叙述体、末尾记号不等于现行判级，做机械计数前先对批注。⑫ARL-Next——12-17 批注与行内从句写「路径含 wih 的 0 个」，系大小写敏感匹配漏计：165 个差量文件里路径含 wih 的有 1 个，`backend/app/routes/assetWih.py`（+4 行，资产搜索范围筛选接线，平台路由层）；wih 引擎目录（`services/wih/` 9 个文件、`dicts/wih_rules.yml`、`modules/wihRecord.py`）确实为 0，且 v1.5.2→v1.6.0 全跨度逐字节未动。订正后的读数是「引擎目录 0、路由层 1」，移植件不需同步的结论不变。

33. **2026-12-22 全量刷新批三处订正**：①§3.2 DSH 行（第 314 行）判级单元里的 engines 范围原文写作 `^24.22.3||>=26.13.1`，连续两个竖线在表格行内未被转义，Markdown 渲染时把该行从判级列中间截断、多出一列（本批落表脚本按列切分时发现）；改为文字写法「范围为 `^24.22.3` 或 `>=26.13.1`」，语义不变。②R162 轮（2026-12-20）注记与 CHANGELOG 写「七行进位」并把 graphify 0.9.131 计入，而 `75f44f228d` 对 `runtimes.tsv` 的改动不含 graphify 行，注册表里仍是 v0.9.130；本批订正到 0.9.132 并在 §二-20、R163 轮记档与技能 CHANGELOG 里说明。③本表自 2026-12-17 之后两轮（12-20、12-21）都没有做 65 行全量复测（12-20 只做四线 tips 复测、未写批注、未写命令块与变更日志），本批补齐全量复测；行内 12-20 的四线读数保留为历史。

34. **2026-12-22 批一处读数订正（2026-12-24 复测发现）**：§二-20 与 §六 12-22 命令块注「hermes-studio main 另有 8 个未发布提交」（`git -C upstream/hermes-studio rev-list --count v0.8.48..origin/main # 8`）与上游事件流不符，订正为「发布时主干与 tag 同点，此后 +1，12-24 实测 +6」。证据三条：①上游事件流里 main 在 12-22 有三次推送，依次是 02:02Z（前值 ebc6d9c92）、11:18Z（前值 9c79a08f1）、22:05Z（前值 7121869e0）；②`compare/9c79a08f1...ebc6d9c92` 返回 ahead_by=0、behind_by=2，即第一次推送是普通快进，主干没有被改写，v0.8.48 的提交 9c79a08f1 就是这次推送落下的；③第二次推送的前值正是 v0.8.48 的提交，`compare/v0.8.48...7121869e0` 返回 ahead_by=1、behind_by=0，说明发布时主干与 tag 同点、此后 +1（7121869e0，#4109）；本地缓存树 12-22T15:08Z 抓取的 origin/main 也是 +1，12-24 在缓存树复读同一条命令得 1。所以「8」在任何时点都不成立，疑为口径误读，成因未查实，待持有人核。12-22 的历史文字不改写，以本条为准；复现命令见 §六 12-24 命令块。

35. **AgentTeams 漏建行（2026-12-24 用户点名后补建）**：`agentscope-ai/AgentTeams` 在 2026-11-04 对标吸收轮只立了七份规格（`2026-11-04-agentteams-{project-workflow,execution-records,project-graph,skill-export,ledger-items,pending-batch,dispatch-debt-backport}`），没有在 §三 登记跟踪线，本表此前零处提及。此后 11-13、11-17、11-29、12-02、12-03、12-04、12-11、12-14、12-17、12-22 十轮全量或点名复测都只扫 §三 在册行，所以一次都没扫到它；上游在锚 v1.2.5 之后连发五版（v1.2.6 至 v1.3.0，其中 v1.3.0 跨 minor），期间无人跟踪。教训两条：吸收轮立规格时必须同批在 §三 建行，调研产出与跟踪登记不能分家；点名复测的扫描面是在册行，不在册的线只能靠持有人点名兜底。本批补建 §3.3 行与 §五 欠账行，差量调研与吸收裁决随吸收总账 L061 另做。
36. **五个代码仓与 OpenViking 漏建行（2026-12-27 吸收轮补建）**：`stablyai/orca`、`pingdotgg/t3code`、`makecindy/cindy`、`herdrdev/herdr`、`keli-wen/cospan` 与 `volcengine/OpenViking` 此前没有在 §三 登记跟踪行。前五个仓是首次调研，本无行；OpenViking 的问题与 #35 的 AgentTeams 相同——L058（2026-12-22）做了源码级吸收、落地 19 条，却没有建行，此后 12-24 的全量复测只扫在册行，上游 v0.6.0（2026-12-24 发布）的增量到本批才被跟到。教训同 #35：吸收轮落地时必须同批建行，立规格不建行的线，历次全量复测一次都扫不到。本批补建后 §三 共 72 行。

## 八、变更日志

- 2026-12-27 吸收轮 L064（用户令对形式化验证×RSI 建议「按建议完成」；spec `2026-12-27-formal-contract-receipt-absorption.md`，吸收总账 L064）：§3.6 补建 3 行（Quint、Z3、Lean 4），未做全量复测；新增 §二-23 批注；补建后 §三 75 行。同步复核 `config/mechanism-budget.json` 8 条 2027-01-05 到期 sunset（顺延至 2027-04-05，limits 不变）。
- 2026-12-28 吸收轮 L064 续（用户令「按建议继续」并问 Lean 是否有别的下载镜像）：§3.6 Lean 4 行由 🟡 转 🟢（工具链落位外置盘，v4.37.1 官方包经加速镜像分段取回、SHA256 与官方一致），离线小试完成（347 行模型证明内核核验退出码 0，4 个变异探针全被抓住）；§二-23 批注同步；未做全量复测。
- 2026-12-27 吸收轮（用户令「社暖调研……完善AIStudio」；spec `2026-12-27-agent-workbenches-metr-msft-absorption.md`，吸收总账 L063）：补建 6 行（§3.9 Orca、T3 Code、Cindy、Herdr、cospan；§3.5 OpenViking）并刷新 multica 行（v0.17.4；原「可选 1」订正为等效印证）；未做全量复测；新增 §二-22 批注、§六 12-27 命令块、§七 勘误 #36；补建后 §三 72 行。
- 2026-12-26 换血批（用户令「宿主机已经更新到1.1.1了，接着换血吧」；spec `2026-12-26-vendor-upgrade-agent-v1101-studio-v0849.md`，吸收总账 L062）：hermes-agent v1.1.0 @064c0c9df2d→v1.1.1 @4f19896848cf（releases/latest 2026-12-24T20:49:16Z，是上游 main 的祖先；窗口 275 提交（零合并）/604 文件，+46,447/−4,354；入库子树 `7855a0fa8d`＝`v1.1.1^{tree}`）；ekko-studio v0.8.48 @9c79a08f1→v0.8.49 @fed6ce189d（releases/latest 2026-12-25T02:58:27Z；窗口 11 提交（零合并）/86 文件，+2,427/−307；入库子树 `235fcd706`＝`v0.8.49^{tree}`）；zcode 持平 @82a618d4。
- 2026-12-24 台账全量刷新批（用户令「更新所有台账清单 包括调研的上游源到最新版 吸收版本间差异的优点 整合更新AIStudio」，中途点名「阿里的 AgentTeams 已经升级了 怎么没在更新的台账清单里看到它」；spec `2026-12-24-tech-ledger-refresh-agentteams-l061.md`，吸收总账 L061）：65 行全量复测（发版 13／主干前进 17／零变化 27／退役 7／未采集 1）＋RETIRED 复活检查零复活；判级变动 1 行（SkillOpt 🟡→🔴，窗 +24c 过 20c 线），其余 64 行不变；三棵基线树：hermes-agent v1.1.0 已于同日换血、studio v0.8.48 持平、zcode 4.2.0 持平；AgentTeams 补建行（锚 v1.2.5→v1.3.0；补建后 §三 66 行）；勘误 #34、#35；swarm-yuan 注册表 R164 八行进位（技能 v2.107.11，版本载体随发版批）；AgentTeams v1.2.5→v1.3.0 源码级差量调研与 27 条裁决（2026-12-25 收口，吸收总账 L061：收缩吸收 2 已落地、等效印证 9、记档待定 9、不吸收 7）；§六 代码围栏下移到末尾命令块之后（12-14 起的命令块此前渲染在围栏外）。批注见 §二-21，命令块见 §六。
- 2026-12-24 hermes-agent v1.0.8→v1.1.0 升级批（用户令「升级 Hermes agent 到 1.1.0 版本」；spec `2026-12-24-vendor-upgrade-agent-v1100.md`，吸收总账 L060）：hermes-agent v1.0.8 @a6a705983d7→v1.1.0 @064c0c9df2d（releases/latest 2026-12-23T20:36Z，是上游 main 的祖先；窗口 2187 提交（95 合并）/6054 文件，+235,955/−136,519；入库子树 `cafe834575`＝`v1.1.0^{tree}`）。121 枚 agent 补丁整条变基，停在 11 枚（13 个文件）逐个人工合成，15 枚重生成；四道运行期核对读数见规格。本批只动 agent 一树：studio 维持 v0.8.48、zcode 维持 4.2.0，两树本批未复测。
- 2026-12-22 台账全量刷新批（用户令「更新台账中的所有清单组件及运行时、skill、上游调研物等到最新版」；spec `2026-12-22-tech-ledger-refresh-studio-v0848.md`，吸收总账 L059）：65 行全量复测（发版 19／主干前进 13／零变化 25／退役 7／复活观察 1；未采集 1＝Sonic 闭源）＋RETIRED 复活检查（7 线零复活）；判级变动 3（addyosmani 🟢→🔴、agent-desktop 🟡→🟢、Qwen Code 🟢→🔴）；基线 studio v0.8.46→v0.8.48（394 枚补丁整条变基，7 枚人工合成，819 退役），agent v1.0.8 与 zcode 4.2.0 持平；swarm-yuan R163 九行进位（技能 v2.107.10）；本机七件工具备份后升级；勘误 #33（DSH 行 engines 范围的裸竖线、R162 的 graphify 行、两轮未做全量复测）。
- 2026-12-17 台账全量刷新批（用户令「更新所有台账清单的组件等到最新版」；spec `2026-12-17-tech-ledger-refresh-studio-v0846.md`，吸收总账 L050）：65 行全量复测＋RETIRED 复活检查（7 线零复活，HexStrikeAI「404」系拼法误判）；判级升 🔴 2（Kimi Code 回 🔴／multica 回 🔴），ARL-Next 跨 minor 触发后同轮差量收口回 🟢，无降级，12-14 批漏改的 4 个判级单元补齐；基线 studio v0.8.44→v0.8.46 换血（394 枚补丁整条变基，025 登录页保留本仓实现），agent v1.0.5 与 zcode 4.2.0 维持；驾驶舱进 0.8.46-studio.1；swarm-yuan R160 七行进位（技能 v2.107.6）；四路 delta 窗口读数（pi-harness 1279c／shirudo 175c／x402 31c／ARL-Next v1.6.0），ARL-Next 一路差量同轮收口（必吸收 0），其余三路因网络故障未完成（x402 的注册表通道已核验：既有包零新版本、`@x402/base` 首发 2.34.0）；勘误 #32 十二条。
- 2026-12-14 台账全量刷新批（用户令「更新所有台账清单到最新版，完成升级」＋追加「swarm yuan 的运行时依赖和上游组件清单也一起更新下」；spec `2026-12-14-tech-ledger-refresh-studio-v0844-agent-v103.md`，吸收总账 L048）：65 行全量复测＋RETIRED 复活检查（6 零复活＋HexStrikeAI 仓 404 异常）；判级升 🔴 3（DSH 0.3.0-rc.1 升级门=停／AgentENV v0.2.7／pi-harness v1.10.0）、降 🟢🟡 5（HelixHarness 1.2.1 发版窗→🟢／OpenExecutive→🟢／Kimi→🟡／multica→🟡／MiniMax→🟡）；基线三树 studio v0.8.41→v0.8.44 与 hermes-agent v1.0.2→v1.0.3 双换血（补丁面 studio 12 枚重锚＋agent 5 枚迁址含 goals/file_tools 两处上游包化，533/0＋noop），zcode 持平；delta 七波全收口（必吸收合计 7 条：shirudo 2＋DSH 2＋x402 3，报告在仓外 aistudio-delta-evidence-20261214/）；载体链 v1.0.3-team.1＋0.8.44-studio.1；swarm-yuan R159 十三行进位（技能 v2.107.5）；勘误 #31 八条。批注见 §二-18。
- 2026-12-11 hermes-agent v1.0.1 换血批（用户令「升级 hermes agent 到 1.0.1 版本」，spec `2026-12-11-vendor-upgrade-agent-v1001.md`，吸收总账 L046）：hermes-agent v1.0.0 @2e0157dd93→v1.0.1 @1432f26bd6（releases/latest；1545 提交/3044 文件 +143,078/−41,776，上游自称补丁版、完整发布说明待 1.1.0）；agent 面 121 枚补丁重锚（119 直放、595/707 两枚三方差分移植）；team 载体链进 v1.0.1-team.1；studio v0.8.40 与 zcode 4.2.0 持平。
- 2026-12-11 台账点名刷新批（用户令「更新台账中的所有清单组件及运行时、skill、上游调研物等到最新版」，spec `2026-12-11-tech-ledger-refresh-studio-v0840.md`，吸收总账 L045）：58 行组件线全量复测（移动 31＝发版 9＋主干/标签前进 22／零变化 27）；判级升 🔴 9 条（semantica/OpenExecutive/pi-harness/Sage/HelixHarness/x402/LoopForge/shirudo/MiniMax Code），另 4 行维持已有 🔴（REA 7.1.0 本机在役排最前、Claude Code、Codex、Kimi、multica）；RETIRED 7 线全零复活；本机面第八次机械比对（落后 3 件：rea 7.0.0/Kuna 1.1015/agent-desktop 1.4.0，升级属宿主操作只登记）；基线三树 studio v0.8.39→v0.8.40 本批换血（hermes-agent v1.0.0/zcode 4.2.0 持平，权威口径在 `vendor/VENDOR.md`）；delta 三波全部完成（裁决汇总见 §二-16：落地三件——push 前脏文件检测、审批指定确认人强制、claim-check 判例 v1.5.0；必吸收级挂卡 11 条＋收缩吸收 1 条进 L045 表二 P172-P188，另有 semantica 门维持停与三条重开条件）；Qwen-Planner-Agent 临线观察至 2026-12-25（§3.3 条件行＋§五 欠账行）；勘误 #30（commerce-agents +1c、Cybermes 12-08 push 两处口径出入）＋HelixHarness 12-06「17c」沿用未复测（挂 P186）。批注见 §二-16，命令块见 §六。
- 2026-12-08 七项裁决执行批（用户对七项待裁决逐项答复「合并推送并发版，需要，加，按建议，直接完成，抬到 2.12.0，要」，spec `2026-12-08-decisions-execution-zcode-release.md`）：014 的 `@opentelemetry/core@2` 钉值 2.8.0→2.12.0（抬后降级扫描归零）；依赖豁免清单 20→19（`@opentelemetry/core` 的 GHSA-8988-4f7v-96qf 已不在审计报告里，按登记的退役条件移除）；回归矩阵 25→26（新增 `yc-cli-build`，构建分叉 CLI 包并装载）。本批只动 zcode 一棵树与其守门面，其余组件线未复测、判级不动。批注见 §二-15。
- 2026-12-08 ZCode 4.2.0 同步批（用户令「zcode 同步更新升级到 4.2.0，修复 tar 问题」，spec `2026-12-08-zcode-420-sync-tar-fix.md`）：zcode 4.0.0 @a4b44451→4.2.0 @82a618d4（单 sync 提交 1315 文件）；补丁 17→19（013/014/016 重解析、013 的 provider-utils 钉值 4.0.33→4.0.69、015 重锚；新增 019 tar 8、020）；依赖豁免清单 37→20。本批只动 zcode 一棵树，其余组件线未复测、判级不动。批注见 §二-15。
- 2026-12-05 两版合并：本文件由两份各自演进的版本合并而成，结构取运营版（宿主上维护、2026-12-04 11:30 修改），并入分发版独有的两条维护契约（§一 第 7、8 条）、七个刷新轮次（§二 的二-2 至二-4、二-8 至二-10、二-13）、三节能力盘点另记（§四 的「另一版记录」）以及勘误、变更日志、验证锚的对应条目。两版对 48 条事实说法不一，正文先取运营版说法，逐条对照与处置见附录 A；其中 8 条已按一手来源核实并在正文对应行加注，10 条待台账持有人裁决。
- 2026-12-04 打包前第二次补查（swarm-yuan R156，spec `2026-12-04-swarm-yuan-r156-runtime-refresh.md`，吸收总账 L037）：swarm-yuan 运行时两行进位（claude-mem 17.2.2／codex-cli rust-v0.174.0），技能 v2.107.1；吸收 0、等效印证 5、记档待定 2（P123–P124）、不吸收 27。截止口径：本次发版以打包前最后一次探针为准，此后到发布之间再移动的留给下一轮。
- 2026-12-04 发版前补查（swarm-yuan R155，spec `2026-12-04-swarm-yuan-r155-runtime-refresh.md`，吸收总账 L036）：swarm-yuan 运行时五行进位（gstack v1.107.0.0／graphify 0.9.126／claude-mem 17.2.1／impeccable cli-v4.13.2／claude-code 2.1.336），技能 v2.107.0；吸收 1（gstack #5045／#5048 临时文件纪律：security-spec §2.8＋六处脚本改 `mktemp`）、等效印证 6、记档待定 4（P119–P122）、不吸收 9；基线三树复测持平（hermes-agent main 领先 1470c）。`team/` 分发副本与宿主已装副本双向漂移记档：三件技能本批对齐，其余留同步批。
- 2026-12-04 发版批点名复核（用户令「合入main 清理无用分支，更新并发版（更新hermes agent 及 teams的profile，swarm yuan skills 及其依赖）」，spec `2026-12-04-release-v1.0.25-overlay.md`）：基线三树零移动（studio v0.8.36／hermes-agent v0.23.6／zcode 4.0.0，均为上游最新发布版）；swarm-yuan R154 运行时 22 行零移动、技能版本维持 v2.106.0；gstack #5028 默认关闭模型自动升档记入 P116；agent teams 进 v0.23.6-team.2（L035 吸收批 profile 内容）。🔴🟡 其余行本批未逐条复测。
- **2026-12-03 第七轮（WeKnora 生产升级落地，用户裁决「weknora 升级吧」）**：v0.9.0→v0.9.1 全流程：备份（pg_dumpall 1.2G+compose/.env）→ env 切版本 → 三镜像入库（坑×2：轩辕加速器繁忙拒拉→crane 直连 docker.io 旁路；**crane pull 默认 amd64 变体致 QEMU SIGSEGV**——docreader grpc_health_probe 假阴性+app 不可启动，`--platform=linux/arm64` 重拉修复，教训入 selfhosted-upgrade-orch skill）→ 滚动重建 5 容器 healthy（postgres/redis 零扰动）→ 验收过（kb/knowledges 对账精确一致；chunks/embeddings 增长=升级前导入队列解析尾部补全非丢失；health ok；生产检索冒烟真实命中 0.69 带引用）；docreader healthcheck 换 TCP 探测（docker-compose.override.yml，amd64 包 grpc_health_probe SIGSEGV，上游修复可撤）；v0.9.0 镜像+dump 为回退资产。欠账表 WeKnora 行闭环。**生产升级欠账清零；台账本轮（四轮+五轮+六轮+七轮）全部待决项终结。**
- **2026-12-03 第六轮（同日晚增量复测，闭环锚复核+欠账收口）**：①判级 🔴 0/🟡 7 维持/🟢 其余——**零判级变化零升级零派卡**（上轮四 🔴 全闭环后首轮复核）；②闭环 5 线锚点复核全过（openexec +1c/x402 0c/addyosmani 0c/semantica 0c/Cybermes 3c 全不过线）；③欠账收口 2 条：commerce-agents（11-24 push=文档类，0 commits since，复活观察解除）、OpenSecurity（0 commits since 11-28）；④HarnessEval-W 临线确认 87 天（12-06 到线，不提前退役）；⑤本机面第五次机械比对零静默升级（9 组件全对齐）。**用户待决项不变：WeKnora v0.9.0→v0.9.1 生产升级裁决；openexec 必吸收 5/addyosmani 必吸收 B1 吸收面待裁决（上轮 §二-11 遗留）。**
- **2026-12-03 第五轮（delta 卡三线收口+并行会话产物合并）**：①三张 swarm delta 卡全链闭环（x402/addyosmani/openexec 均独立核验过：ahead_by 80/91/183 三源复测一致、验收件齐、git 纪律无违）——期间 worker-researcher fallback 残留死模型致三卡连崩，修复后重派成功；②发现并行编排会话同日产物四份（pi/sage/openexec/x402 报告+11-29 两轮 done 卡）——openexec/x402 与其报告交叉验证零冲突互补采信（[SIB] 备份 REPORT.b735004b.md / x402 REPORT.first.md 保全双源）；③台账三行闭环登记+勘误 #18/#19 补登；④剩 semantica 一条 🔴 待第二波派卡；⑤吸收面汇总待用户裁决（openexec 必吸收 5/addyosmani 必吸收 B1/x402 登记即闭环）。**⑥同日第二波 semantica 卡收口（183 行纯维护窗，0.8.0 门回「停」）——四条 🔴 全清，本轮 delta 面终结；沉淀 skill `orchestrator-parallel-session-hygiene` v1.0.1（全板扫描准入/产物保全/交叉合并/跨会话吸收机械对账）。⑦同日吸收卡收口（用户裁决「按建议完成」）：必吸收 6 项落地 9 个技能文件全过独立 grep 验收——prompt-injection-guard v1.5.0（污染后放行判据+自写句排除，#1121/#1126/#1117，orch+default 双正本）、kanban-crash-recovery v1.2.0+long-session-hygiene v1.2.0（失败回合落盘/重启对账/截断告示，#1141 族）、ccswitch-codex-provider-management v1.2.0（敏感数据卫生四条，#1102/#1118/#1061/#1063）、tech-component-ledger-refresh-orch v1.4.0+delta-research-dispatch v1.2.0（盘点三查升级「以目标提交树为准」，#1153，两技能同源分工不复制同段）、skill-frontmatter-batch-editing v1.1.0+agent-eval-system-design v1.3.0（description 触发正负例回归，#620/#823）；7 份 .bak-20261203 备份在位，瑕疵=skill-frontmatter-batch-editing 与 agent-eval-system-design 两份缺改前备份（改动已锚号验真，登记不阻塞）。另一会话 4 卡（pi/sage/openexec/x402）已自行收口 done，产物核验过（pi 486 行/1426c 三源、sage 368 行/30c 三源）——代收项消解。**
- 2026-12-03 晚点名刷新批（§一.2 触发，用户令「更新升级组件台账到最新版，分析期间的差异并吸收完善」＋追加「包括 swarm yuan skill…」，spec `2026-12-03-tech-ledger-refresh-delta-absorption.md`，吸收总账 L035）：studio v0.8.36 换血（042/664 重锚、766 四挡语义适配、523/523 幂等二连）；五条 delta 线（pi/OpenExecutive/Sage/x402/addyosmani）收口并逐条裁决（21 吸收/13 等效印证/37 记档/36 不吸收），必吸收 21 项全落地（六技能升版＋permission-semantics 六条＋defensive-patterns 第二节＋decision-tiers v1.3＋RSI 规格第八节＋宿主 STANDARDS-MATRIX 五处＋宿主 skill-frontmatter-batch-editing 1.1.0）；台账五行改「delta 已完成」降 🟡；两政策项待用户裁决（发布冷却 5 天、x402 EVENTS 破例）；本机三件工具升级（双 prefix 订正，ocr 平台包 tarball 直装修复）；swarm-yuan R153 七行进位（v2.106.0）；驾驶舱 0.8.36-studio.1 声明前进。
- 2026-12-03 裁决执行批（用户令「完成未做及挂账」，spec `2026-12-03-pending-closeout-batch.md` P8/P9/D1）：4 条🔴候选派卡前当场复测后全数派 delta 调研卡（swarm 板、worker-researcher）——pi-harness <card-id>（v1.7.0...main 1034→1249c，apps/ 新增 p4/p3-windows）、OpenExecutive <card-id>（85e2fd78→v0.8.1→main 99c；v0.8.1...main 19→57c）、Sage <card-id>（11-29 报告头后 +30c，v2.2.0...main 95c）、x402 <card-id>（报告头后 75c；npm 2.33.0／PyPI 2.30.0）；卡面均条款化「仓内文件只出建议不改正本，由派卡会话收口时统一落」。P9 三件复核：RedEvoAgent 配套仓登记 `yechao-zhang/red-team-agent-skills`（pushed_at=2026-01-24 零复活，arXiv 2608.27439 仍 v2）；Dream-RSI 正主锚定 `zhengkid/Dream-RSI`＋`google-research/dream-rsi`（代码 2026-10 开源），arXiv 2609.14858 出 v2；CyberStrikeAI 12-03 复测四接口仍 404。四卡建后遇宿主 loadavg>150 尖峰＋升级换 venv，同因环境死亡各 1 次转 blocked 安全停车（未重派，unblock 即可重放）。
- **2026-12-03 第四轮（用户令「更新组件及台账清单到最新版」）**：①判级刷新：🔴 5（OpenExecutive v0.8.1+182c / x402 +78c / addyosmani 0.6.19+91c / semantica 累计 34c / REA 7.0.0 静默跨 major）🟡 8 🟢 12；RETIRED 6 线全静默无复活；②**本机升级 3 件**：agent-desktop 1.4.0（sandbox breaking=guest agent 替代 SSH，冒烟 ok）、Kuna 1.1014（SHA256 实测记锚+wrapper 换绑+反编译端到端出证）、jadx-headless-mcp 0.8.0（REA 7.0 官方锚兑现，SHA256 实测一致）；③**REA 7.0.0 被动升级补验证**（勘误 #16）：doctor 全绿 274 工具、skill 副本 4 处刷新（version 63）、zcode/dsh/kiro registration 刷新；④新线登记 3 条：shirudo→§3.1、LoopForge→§3.6、nacos-plugin→§3.8 新域；⑤CyberStrikeAI 原仓 404 完结登记（勘误 #17）；⑥jadx 暂缓解除；WeKnora v0.9.1 在产落后一版交用户裁决；ATT&CK v20.1 落点刷新登欠账；HarnessEval-W 12-06 临退役线；commerce-agents/OpenSecurity 低量新 push 登记。4 条 🔴 delta（openexec/x402/addyosmani/semantica）派卡待用户放行。
- 2026-12-02 点名刷新＋双底座换血批（§一.2 触发，用户令「更新台账中的所有清单组件到最新版，然后完成全功能回归测试，最后发版及发布」，spec `2026-12-02-tech-ledger-latest-compat.md`）：全表点名＋RETIRED 复活检查实测；**vendor 双基线同批升级 studio v0.8.35（1692c0a1d，16c/164f）＋hermes-agent v0.23.6（a6d60eda2a，2545c/4998f 本仓换血史上最大差量）**，入库树对象标识与上游 tag 树双一致；zcode 4.0.0 持平；agent 面重锚批 47 枚＋studio 面 37 枚（016/042 主会话手修两枚计入 studio 面），逐枚判型见 spec；本机 rea-agents 7.0.0 跨 major 升级（§4.8 盘点，3 breaking 均为 detail 语义）、ruflo 3.82.0、graphify 0.9.125、codex 0.173.0、comet 0.5.8、claude-mem 17.2.0、claude-code 2.1.334；新判🔴候选 4 条（pi-harness/OpenExecutive/Sage/x402）只记档未派卡（未获放行）；swarm-yuan R152 十行进位、技能进位 v2.105.0。
- 2026-11-29 点名刷新批（§一.2 触发，用户令「更新台账中的组件版本到最新版」＋追加「依赖或调研的第三方组件或技能、工具的版本也同步更新」，spec `2026-11-29-tech-ledger-latest-compat.md`）：全表点名＋RETIRED 复活检查实测；**vendor 单基线升级 studio v0.8.32**（f57b784f7，4 补丁上下文重锚、0 退役、clean+inject 519/519 零失败幂等二连，入库树对象标识与上游 tag 树相同）；agent v0.23.5／zcode 4.0.0 持平；exa-mcp-server 3.4.3→3.5.1；驾驶舱随底座换血进 0.8.32-studio.1。有新稳定版的线：OpenExecutive 跨 minor 到 v0.8.0、pi-harness 到 v1.7.0、ARL-Next 到 v1.5.2、addyosmani 到 0.6.18、AgentENV 到 v0.2.6、element-web 到 v1.12.36。异常 1 条：CyberStrikeAI 上游仓不可达，跟进暂停。仓名勘误三条（REAP／lh-harness／deepseek-recipe）。swarm-yuan 运行时注册表同批 R151 刷新。同日裁决执行（用户答复「推送，要升级，要」）：升档候选 8 条已派 delta 调研卡（卡号见 §二 裁决执行批注），CyberStrikeAI 因上游不可达不派；本机六个落后工具升级到位（claude-mem 插件 16.0.0→17.0.2、openspec 2.2.0、codex-security 0.11.0 等）。同日收口批（规格 `2026-11-29-ledger-delta-closeout.md`）：第一批 5 张 delta 卡完成并通过四件核验（addyosmani／Sage／os-taxonomy／DeepInfer 四行改「delta 已完成」降 🟡，element-web 必吸收 0 项；DeepInfer「调研未收口」欠账清偿）；补派 OpenExecutive、pi-harness 两张；勘误三条（element-web 许可、外置盘对 worker 不可读、DeepInfer 落点归档）。第二批：ARL-Next、SkillOpt、OpenSecurity 三张完成并通过四件核验，三行改「delta 已完成」降 🟡；ARL-Next 引擎同步落仓内正本，SkillOpt 机制级三项入 RSI 改进计划第七节、密钥后缀脱敏补进 CLI 契约库，OpenSecurity 协议层零漂移写入行内；勘误两条（OpenSecurity 判级口径、SkillOpt 全自动标签）。OpenExecutive 完成（334 行）并落四项于仓内正本；五个技能的正本自宿主回灌；勘误一条（渐进放权判定）。pi-harness 完成（198 行，1659c）并落 3 项于仓内正本（两新文件＋kanban-crash-recovery 1.1.0）；_shared 索引同步并补登记 constraint-policy；邀请链接五件套派 <private-domain> 卡 <card-id>。至全 10 张卡收口，L027 裁决计数 27/0/1/50/53（原文写 49，是订正时漏改，本次一并改正）。同日晚后续批（规格 `2026-11-29-arl-s3-deepinfer-landing.md`，吸收总账 L028）：ARL-Next 可选项 S3 落地（wih-secret-hunter 1.2.0）、DeepInfer 必吸收 5 项补进归档技能副本（不恢复）、决策分层规则提案递卡 <card-id>。
- 2026-11-26 全面复盘与发版批（spec `2026-11-26-full-retro-design-revision-batch.md`、`2026-11-26-release-v1.0.21-overlay.md`）：vendor 三基线持平（studio v0.8.30／agent v0.23.4／zcode 4.0.0 @a4b44451）；Ycode 补丁 11→14（013 生产依赖安全刷新、014 开发依赖安全刷新、015 独立服务端接入预装文档工具——合并期让号，全量重放后补选项类型声明）；补丁在册 518（patches 504＋zcode 14，v1.0.20 时为 510）；净基线全量重放 518/518 零失败；驾驶舱 0.8.30-studio.3、整体源码包 1.0.21-overlay。
- 2026-11-25 sia 转 RETIRED（挂账 N35-4 与 N33-4 的到点复核）：实测 pushed_at=2026-08-26T17:02:30Z、零新 push，静默 90 天达线；§3.2 该行改 RETIRED，判级汇总的 RETIRED 计数 4→5（🟢 总数 28 不变，退役线仍计在 🟢）；档案保留，停上游跟进。
- 2026-11-23 ZCode 4.0.0 同步发版批（spec `2026-11-23-zcode-400-upgrade-release.md`）：**zcode 基线 3.18.2 @fec97590→4.0.0 @a4b44451**（差量 2209 文件，含未发布源码的 3.19.x 全部变更；pristine 逐文件对账 19,354/19,355 相同，唯一差异为 gradlew.bat 换行符既有偏差；清掉 2 个混入基线的钩子留痕文件）；补丁 11 条零退役（004 接管哨兵分支／006 上下文重切／009 扩为两文件并配套上游新测试／011 补 live 入口回译语义；净基线 510/510 零失败幂等，四条变异探针配套用例必红）；宿主 RPC 复制面同步 a4b44451；词条快照 zcode-400；隔离真引擎会话导入→回读闭环通过；cockpit 0.8.30-studio.2／整体包 1.0.20-overlay。未做：3.19.x 与 4.0 的新特性对本仓的功能级逐项对照（挂账）。
- 2026-11-23 N33 清偿批（spec `2026-11-23-n33-closeout-batch.md`）：REA 6.9→6.10.1 差异盘点入账（§4.6，Evidence rev2 判定不适用本仓）；noop-inject 哨兵根治（仓内 scripts 面，台账 N33-1 闭环）。
- 2026-11-23 点名刷新批（§一.2 触发，用户令「更新台账到最新版并完成兼容升级」，spec `2026-11-23-tech-ledger-latest-compat.md`）：全表点名+RETIRED 复活检查实测；**vendor 单基线升级 studio v0.8.30**（5 补丁适配、clean+inject 510/510 零失败幂等二连）；agent v0.23.3/zcode 3.18.2 持平（zcode 安装版快照 3.19.1 另账，公开源码未发布）；**Ycode 宿主 RPC 复制面同步 fec97590**（retryable/profileId 透传、EventError 订阅结束语义；守门废除全文件豁免改确定性比较，RED→GREEN 实证）；rea-agents 6.10.1/DSH 0.2.2-rc.5 本机对齐 latest；判级升 🔴 候选 9 条记档交裁决（addyosmani/SkillOpt/Sage/ARL-Next/OpenSecurity/os-taxonomy 正名公开仓/DeepInfer nv-dev/element-web develop/CyberStrikeAI）；openagentontology 复活回观察；sia/HarnessEval-W 临线观察记档；ATT&CK v20.1 行订正。
- **2026-11-23 00:05 全链收口**：两吸收卡 done（23:40/23:42，快于 15-21 分钟基线）+ orchestrator 落点 grep 独立验收全过（含一处路径勘误：claim-check 实居 devops-worker/ 类目，卡面写的 devops/ 系类目缩写，worker 自行定位正确）。技能三升版：long-session-hygiene v1.1.0 / claim-check v1.2.0 / cybernetics-dual-lens v1.4.0；acceptance-evidence-orch 与 worker-completion-independence-verification 增 N1 条；STANDARDS-MATRIX S1 合并刷新+GHSA 安全公告行+变更日志。本轮（11-22 三轮+11-23 收口）全链终态：3 delta + 3 吸收 6 卡零 crash 零重派；可选面 addyosmani 三项落地、openexec/x402 可选维持登记。
- **2026-11-22 第三轮（用户令「继续 预估完成时间」，三 delta 卡全收+吸收卡派发）**：①三卡实测 6/8/14 分钟（基线 14 分钟，快于基线 2/3），报告独立验收全过（切分自洽/双源计数/四观察点核验/release notes 对账）；②openexec 信号修正：#922 取消步数上限同日被 #928 加回（卡片已知信号只对前半句）；③x402 新发现安全公告 GHSA-5cgh-j82v-jvrj（CVSS 5.4）——旧版 SDK batch-settlement 验签可绕过，版本门禁随吸收卡登记；④addyosmani 目录 25→26 三窗口后首破（accessibility-engineering）；⑤吸收两卡派发（技能层 5 项 / 矩阵 3 项，历史同类 15-21 分钟）；⑥三行判级降吸收决策期。可选登记：openexec O 档 5 项、addyosmani O1（k12 中高相关）、x402 可选 4 项。
- **2026-11-22 第二轮（用户令「按建议执行，继续下一轮」）**：①三张增量卡派发并全部 running（OpenExecutive 基线 223fd38d/70c、x402 基线 1a084343/31c、addyosmani 基线 39b723c/0.6.17 18c tag 触发线，swarm/worker-researcher，验收五件冻结在卡 body）；②openagentontology 复活增量已查=1c 纯文档（CLAUDE.md Frame 规则，09706eac）→ 🟢 微增量，观察线至 2027-02-15；③jadx-headless-mcp 0.8.0 维持暂缓（REA 6.10.1 doctor 验证锚仍 0.7.1，触发条件未到）；④L5 unattended 标注消费面首批 18 技能落地（ok 7/confirm 11，含 nightly loop/radar/域夜间/report-delivery 全链）；⑤基线报告实际路径核实（openexec/addyosmani 在 shared/research，x402 仅外置盘）。
- **2026-11-22 点名触发复测+本机组件兼容升级（本轮）**：触发=用户令「兼容升级台账组件到最新版，补齐 hermes agent teams 能力」。①判级刷新：🔴 3（REA 6.10.1 在役跨 minor/OpenExecutive 70c/x402 31c）🟡 9（addyosmani 0.6.17/semantica +20c/mattpocock 4c/pi v1.6.0/ARL-Next v1.5.1/A2A/AgentENV/xschem/open_pdks）🟢 9；②RETIRED 复活检查 6 线 1 复活（openagentontology，勘误 #13）；③**本机升级 2 件**（rea-agents 6.10.1、Kuna 1.1004）+同步 4 件+暂缓 1 件（jadx 0.8.0 vs REA 锚 0.7.1）+校正 1 件（DSH 本机实为 rc.5，勘误 #15）；④REA 升级兼容验证全过：doctor 唯一红=ida、263 工具 inventory 一致、kuna 反编译直出 evidence_format 2、skill 副本 4 处刷新+dsh/kiro registration 修复+gemini 旧路径退役；⑤skill rea-reverse-engineering 升 v1.7.0（6.10.1 新面+Evidence rev2 迁移注记）；⑥仓库改名三例登记（勘误 #14）。同日 fleet 能力审计（49 profile/916 skill/49 分类）见 ~/.hermes/shared/research/20261122-fleet-capability-audit/。
- **2026-11-17 复盘触发增量复测+台账补登（本轮）**：触发=用户令「全面复盘历史调研信源/工具/技术+核查台账+获取最新版本变化+完善 teams」。①台账全面性核查（41 调研单元机械扫描）抓到在产组件 WeKnora 漏登（勘误 #12，对策=维护契约第 6 条），新登 5 线（WeKnora 在产/RAGFlow 选型完结/xschem+open_pdks EDA 观察/stdf_mcp RETIRED，新增 §3.7 域）；②上游增量实测 11-13 锚后 4 天：🔴 2 条触发线命中（addyosmani 0.6.16+43c 双命中、OpenExecutive v0.7.5+74c）→ delta 卡两张已派；🟡 5 条轻跟（semantica +14c 未过线/x402 +5c+SDK v2.28.0/pi-mono v1.5.2/AgentENV/A2A/DSH）；Cybermes tag 收编 delta 降档收敛；RETIRED 5/5 无复活；③本机面机械比对（勘误 #9 承诺纪律首次执行）抓到 agent-desktop 落后一版并升级 1.3.1（rustsec 修复+sandbox launcher 保活修复）；WeKnora v0.9.0=latest 在产同步。同日三面资产对账（信源/渠道/能力）在 research/20261117-research-capability-audit/ 完成并修复 P0×3。
- **2026-11-13/14 点名触发复测+全链闭环（历史）**：全量上游实测（🟡观察面 14 线 + RETIRED 4 线复活检查 + npm/PyPI 版本轴）；判级 🔴5/🟡8/🟢其余；**5/5 🔴 delta 线全收口+吸收全落地**（semantica 60c/runtime 技能 v1.2.0、openexec 163c/3 判例、addyosmani 105c/四态门+零发现合法、x402 119c/矩阵 7 项合并刷新、Cybermes 71c/P0 两安全规则）；本机组件三升级（REA 6.9.0+Ghidra 补丁退役+Kuna 1.997、agent-desktop 1.3.0）；技能七升（rea-reverse-engineering v1.6.0、agent-desktop v1.1.0、semantica-runtime v1.2.0、cybernetics-dual-lens v1.1.0、kanban-decision-gate-dispatch v1.3.0、rule-system-verification v1.1.0、fail-closed-gate-acceptance v1.1.0、security-domain-delegation §10 补两规则、adversarial-review-closeout/worker-completion-independence-verification/security-tool-acceptance-testing 增节）；openagentontology RETIRED；勘误 #8-#11；夜间三轮 crash 波（网关回收×1+负载尖峰×2）均按分类 7/敌对环境纪律错峰复活，产物零损失。
- 2026-11-13 点名刷新批（§一.2 触发，用户裁决「全做＋三 delta 重跑」，spec `2026-11-13-tech-ledger-refresh-vendor-upgrade.md`）：点名面+RETIRED 线全实测；vendor 双基线随批升级（studio v0.8.21 补丁 042/768 重锚；zcode v3.18.2 补丁零重生成 10/10 直放）；rea-agents 6.9.0 本机核验已最新（§4.4 能力差异入账）；Cybermes 复活 delta 收口＋必吸收 3 项落 security-domain-delegation v1.5.0；OpenExecutive v0.7.3/CyberStrikeAI v1.8.0 delta 收口（均外置盘 research/*-delta-20261113/）；§一.8 集成分支入 compare 基线立规（Cybermes 零漂移误判教训）；addyosmani 复活观察记档。
- 2026-11-11 zcode 3.18.0 同步批：运行时基线三树 zcode 进位 a9fe401e→b95ebaff（v3.18.0，单 sync 提交 5099 文件；session-control/插件 extension host/worktree 隔离/登录 v2 随基线获得）；补丁 002/006 重生成＋新增 011（MCP inputSchema 参数名消毒＋调用回译，Qwen Code 1.0 逐项对照唯一确凿差距吸收项）。spec `2026-11-11-zcode-3180-sync-and-qwen-absorb.md`。
- 2026-11-09 裁决执行批（同日晚）：判级升档 better-harness/pi-harness 落表（用户令「完成未做」）；OpenExecutive v0.7.0 delta 收口（外置盘 openexec-delta-20261109/）；ATT- 2026-11-09 台账刷新批：点名刷新 32 点位CK v20.1 句刷新。spec `2026-11-09-ledger-judgment-followup.md`。
- 2026-11-09 台账刷新批：点名刷新 32 点位（26＋补测 6）；openagentontology RETIRED 复核通过（94 天定谳）；x402 1497c 异常证伪（343c）挂账关闭；Graph-Engineering 正名锚定；DeepInfer +1c 漂移记档；判级建议升 🔴 2 条（better-harness/pi-harness）与 OpenExecutive v0.7.0 delta 重跑待用户裁决。spec `2026-11-09-runtime-deps-refresh.md`。
- 2026-11-04 agent-desktop（Vercel Labs）首登：v1.1.0 安装 + 技能融合（新 skill + computer-use v2.2.0 驱动选择矩阵），报告 research/20261104-agent-desktop/。
- 2026-11-03 运行时台账刷新批：zcode 基线 → a9fe401e（v3.17.2，+1 提交/203 文件，8 补丁重放零失败零重生成，幂等二连验证过；upstream/zcode 缓存树同步治理）；exa-mcp-server 3.4.1→3.4.3（npm latest 实测）；semantica v0.7.0／pua e6e6cd2／hermes-agent v0.22.6／ekko-studio v1.0.9 上游核对均无更新。spec `2026-11-03-runtime-deps-refresh.md`。
- 2026-10-31 RSI 前沿轮：新增四条 harness 自改进框架线（harness2/SkillOpt/sia/Sage，首次在册 🟢），37→41 行；判级汇总 🟢 24→28。
- 2026-10-31 同步批：zcode 基线 → a60ba6a7（v3.17.1，8 补丁重放零失败，002/006 重生成，引擎构建绿）。
- 2026-10-31 升级批：hermes-studio 基线 → v0.8.0@f67b587b9（44 件重生成/2 退役/4 迁位，重放零失败，全量绿）。
- 2026-10-31 点名刷新：三棵 vendor 树 + 本机常驻 + 🔴🟡/RETIRED 线实测；修正 37 行计数口径、HelixHarness 双源、VENDOR 改名/版本/补丁数；登记 hermes-studio v0.8.0 与 zcode 3.17.1 两个升级欠账；DeepInfer 路径与 HexStrikeAI 裁免说明补齐。
- 2026-10-28 13:38 必吸收项全部落地（两张吸收卡 done+机械验收 5 组全过）；台账任务全链完结。
- 2026-10-28 🔴 六条 delta 全部收口（最后三卡 13:04 done）；x402/Autopt/Cybermes 按 delta 实测降档 🟡；T3 融合 done。
- 2026-10-28 类级 bug 修复记录：review 通道强制注入 sdlc-review 技能预载，但该技能已被归档治理收进 .archive/ → review 态卡派给任意 profile 必死循环（ValueError kanban_skills_unavailable）。已从归档恢复到中央库 devops 类别。教训：技能归档前应 grep kanban 源码硬依赖技能名。
- 2026-10-28 HexStrikeAI 正式 RETIRED（T1/T2 收口触发；T3 融合卡不受影响照常跑）。
- 2026-10-28 整合为终态单文件；执行 3 个月退役裁决（RETIRED 4 静默线 + laya 决策线 + artex 已归档线；HexStrikeAI 等卡收口；openagentontology 临线观察）；🔴 面六仓复测并修正判级。三件分卷原件归档 `archive/`。
- 2026-10-27 v1（动作验收）+ v2（历史 30 线差异）落盘，上游状态全量当日实测；REA 升 6.8.0、ATT&CK 刷 v20.0、rea-agents 冒烟通过。留痕卡（卡号略）。

## 九、2026-11-03 REA 生态 delta（微信文触发，报告=research/rea-ecosystem-delta-20261103/）

上游实测：rea 423,724★；当时最新 release 6.8.0=本机。转述文保真度：122 仓实为 117（zhuyansen/awesome-ai-reverse-engineering）；craft-anything=storytld（5036★，alpha，不吸收 watch）。

| 组件 | 基线 | 现况 | 判级 | 处置 |
| ------ | ------ | ------ | ------ | ------ |
| Kuna 1.989 (Noelo-Lab) | 未装 | 2026-11-03 装（免费 Apache-2.0 第 4 原生 provider） | 🟢 已落地 | wrapper REA_KUNA_COMMAND；**11-13 换绑 1.997** |
| jadx-headless-mcp 0.7.1 | 未装 | 2026-11-03 装（SHA256 锚定） | 🟢 已落地 | wrapper REA_JADX_MCP_JAR；doctor「bridge JAR validated」 |
| Apktool 3.0.3 | 未装 | 2026-11-03 brew | 🟢 已落地 | inspect-apktool-client evidence |
| Rizin 0.9.1 / mitmproxy 12.3.1 | 未装 | 2026-11-03 brew | 🟢 已落地 | PATH 解析 |
| skill rea-reverse-engineering | v1.2.0 | v1.3.0→v1.5.0（11-03 两轮） | 🟢 已落地 | **11-13 升 v1.6.0** |
| 缺口登记 | — | angr/capa/ipsw/webcrack/adb/IDA | 🟡 按需 | §九-2/九-3 已装齐除 IDA |

### 九-2、2026-11-03 二轮补充（管线补齐+净室 PoC）

| 组件 | 现况 | 判级 | 处置 |
| ------ | ------ | ------ | ------ |
| angr 9.2.213 | ~/lab/tools/angr-venv（独立 venv） | 🟢 已落地 | 符号执行端到端实证：解 crackme 隐藏约束 x=8250702931895021788，原生运行 WIN(rc=0)。**上游打包缺陷**：需手钉 `bitstring<4` + `pycparser==3.0`（2.22 缺 filename 参、3.12 拆 CLexer） |
| capa 10.0.0 + capa-rules 1058 条 | ~/lab/tools/capa-venv + ~/lab/tools/capa-rules | 🟢 已落地 | busybox.elf 实测出 ATT&CK 映射(rc=0)；**边界：ELF/PE only，拒 Mach-O**（本机样本不适用，Linux/Windows 样本用） |
| ipsw 3.1.741 | brew(blacktop tap) | 🟢 已落地 | jq Mach-O 完整解析（chained fixups/exports trie——REA 未覆盖的深度） |
| webcrack | npm -g | 🟢 已落地 | 对 rea-agents dist 真实 bundle 转换还原正常 |
| adb (platform-tools) | brew cask | 🟢 已落地 | CLI 在位（设备面按需） |
| Clean-Room 净室重构工作流 | 集群首证 | 🟢 PoC 通过 | 黑盒→Kuna 反编译→SPEC.md→仅凭 SPEC 重构→Oracle 10 万+9 边界对拍零不匹配；产物 round2/ |
| 环境陷阱 | 会话级 PYTHONPATH 污染 | 🔴 教训登记 | hermes 会话 PYTHONPATH 指向 py3.14 venv site-packages → 其他 python 的 pip install 被「已满足」跳过依赖 → 静默烂图（angr/capa 双中招）；纪律=装/跑一律 `env -u PYTHONPATH` |

### 九-3、2026-11-03 三轮（交叉验证+四仓 triage+reverify 落地）

| 组件 | 现况 | 判级 | 处置 |
| ------ | ------ | ------ | ------ |
| 多 provider 交叉验证 | Kuna/Ghidra/Hopper 三路实证 | 🟢 方法论落地 | Kuna≡Ghidra 机械比对一致；Hopper=指令层不可直接对拍；skill v1.5.0 收录 |
| reverify 0.10.0[full] | reverify-venv | 🟢 已落地 | 反幻觉判定器四项冒烟双极性全过；unicorn 32 位 x86 档 bug 记录在案 |
| Dryxio/reagent | 收缩吸收 | 🟡 方法论并入 | 11 条 parity 信号入 skill；本体按需（LLM 驱动器须配 cc-switch） |
| reverse-skill / jshookmcp | 等效印证 / 不吸收 | 🟢 裁决收口 | 前者的路由回归基准模式登记为 Resolver 缺口⑦候选改进 |

### 九-4、2026-11-03 Ghidra 12.2 换绑尝试（已由九-5/九-6 收束，历史保留）

12.2 官方包不含 mac_arm_64；REA 6.8.0 硬门禁只认 12.1.x → 当时阻塞回滚。重试触发条件=REA ≥6.9 doctor 接受 12.2。

### 九-5、2026-11-03 Ghidra 12.2 阻塞彻底解决（用户令「彻底解决」）

②mac_arm_64 反编译器源码重编（继承 12.1.4 树 64 件依赖，33s）；①回移植上游 main 门禁改动（minor===→>=，dist 3 处全打，档案 patches/rea-6.8.0-ghidra122-gate-backport.patch 含重放命令与 6.9 自然退役条款）；终验三连全过（doctor 唯一红=ida 商业有意；_transform 常量 7/7 一致 evidence；jq _main 35,058 字符大函数 evidence）；wrapper=12.2+JDK25，回滚锚 .bak-20261103-r2。

### 九-6、2026-11-13 REA 6.9.0 升级与 Ghidra 补丁自然退役（§九-5 终态兑现）

| 项 | 结果 |
| ------ | ------ |
| 升级 | npm 装 rea-agents@6.9.0（11-11 发布，11-13 装并复验；首次 rea+agent-desktop 并行装撞 npm 缓存 ENOENT 回滚，拆单顺序装成） |
| Ghidra 门禁 | **6.9.0 原生放行 12.2**（doctor remediation 文案 "Ghidra 12.x (>=12.1)"，实测 ok=True @ghidra_12.2_PUBLIC）——§九-5 回移植补丁自然退役条件兑现，档案留档不再需要；wrapper 维持 12.2+JDK25 |
| Kuna | 上游 v1.997（tag 顶）；REA 内嵌验证锚 1.990；本机 1.989→**1.997** 换绑（wrapper 改 REA_KUNA_COMMAND；doctor ok=True 报 unverified 属版本串注记非故障；1.989 目录留档可回退） |
| REA skill 副本 | 6.9 自带 reverse-engineer-anything skill 副本 5 处刷新（shared/claude_code/gemini_cli/hermes/zcode 经 `rea setup --skill-client X --skill --yes`；~/.gemini/config 旧路径 rsync 同步+md5 对账一致）——doctor 非注册红项从 {ida, skill:identity} 收敛到仅 ida（商业有意） |
| 瞬态判读 | ghidra-java 首跑红=JVM 冷启动 deadline elapsed，复跑消失，勿当故障修 |
| 能力差异 | 见 §4.4；集群技能 rea-reverse-engineering 同步升 v1.6.0 |

### 九-7、2026-11-22 REA 6.10.1 兼容升级（用户令「兼容升级台账组件到最新版」）

| 项 | 结果 |
| --- | --- |
| 升级 | npm `rea-agents@6.10.1`（11-20 发布；6.10.0 未发 npm）。执行 `npm install -g rea-agents@6.10.1`，38s 完成，`rea --version`=6.10.1 |
| Kuna | 1.997→**1.1004**（11-22T14:17 发布，当日最新；tar.gz SHA256 2aa1c60d…ebf7d5）；wrapper `REA_KUNA_COMMAND` 换绑，备份 `rea-mcp-wrapper.sh.bak-20261122`；1.997 目录保留回退 |
| Ghidra 门禁 | **6.10 升到 `>=12.2`**（6.9 是 >=12.1）；本机 12.2 恰为下限，doctor ghidra-version ok=True，无动作 |
| MCP 工具面 | **170→263**（`rea mcp doctor` inventory:263/263 一致，missing/unexpected/duplicates 全 none） |
| Evidence rev2 | 实测 `rea decompile /tmp/ls_x64 main --provider kuna` 直出 `evidence_format: 2`+`subject.identity.sha256`；本机零持久 evidence 依赖，无迁移动作 |
| 注册面 | `rea setup --skill` 刷新 4 处（~/.agents、~/.claude、orchestrator profile、~/.zcode）；`rea setup --client dsh --client kiro --yes` 修复 2 处 MCP registration（各有 backup）；`~/.gemini/config/skills/reverse-engineer-anything` 旧路径副本退役（改名 .stale-20261122） |
| 终态 doctor | 唯一红项 = `ida-registration`（商业授权有意不装）；`healthy: false` 仅由该项解释 |
| 能力差异 | 见 §4.6（七组新能力）；skill `rea-reverse-engineering` 升 **v1.7.0** |

## 十、2026-11-04 agent-desktop 登记（微信文触发，报告=research/20261104-agent-desktop/）

| 项 | 结果 |
| ------ | ------ |
| 触发 | 公众号转述文（mp.weixin.qq.com/s/7H1UGyHOxRqhgabh_xTIJw）；回源正典=repo README/SKILL.md/CONCEPTS.md/CHANGELOG/docs 站，转述与正典一致 |
| 组件 | Vercel Labs agent-desktop：Rust CLI+C 库，OS 无障碍树（AX/UIA/AT-SPI）驱动桌面，Apache-2.0，无模型内嵌 |
| 版本轴 | 0.1.1(2026-02)→1.0.0(10-27 加 Linux)→1.0.2(10-30)→1.1.0(11-03)→**1.2.0(11-05)→1.3.0(11-12)**（11-13 本机升 1.3.0；勘误 #9 记 1.2.0 静默升级） |
| 实测 | 11-04 v1.1.0 安装+Finder 全链（skeleton→headless click→验证）；11-13 v1.3.0 冒烟（status ok / sandbox 全生命周期 / mcp 模式在位） |
| 融合落点 | ①agent-desktop skill v1.0.0→**v1.1.0**（11-13：驱动矩阵+2 行、v1.2/v1.3 新节）②computer-use v2.1.0→v2.2.0（11-04 驱动选择矩阵）③调研存档 research/20261104-agent-desktop/ |
| 与 cua-driver 关系 | 互补非替代：agent-desktop 把桌面自动化下放到仅有 terminal 的 worker profile；skeleton/drill-down 补 dense Electron token 经济；wait --predicate 补盲等缺口；session+interaction lease 补多 Agent 并发缺口；1.3 sandbox 补高危流隔离缺口，1.2 mcp 补结构化命令面缺口 |
| 实测闭环（11-04 授权后完成） | ✅ Finder 全链通过：skeleton 70 refs → headless click Documents（delivered_verified/semantic_api）→ 窗口名验证 YOURVOLUME→Documents → find 按名定位原卷 → click 还原验证成功。screen_recording 未授（可选，仅 screenshot 需要） |

## 附录 A、两版合并时说法不一的事实（2026-12-05）

本文件由两份各自演进的版本合并而成。下表列出两版对同一事实说法不一的 48 条：正文先采用运营版（宿主上维护、2026-12-04 11:30 修改）的说法，分发版（仓里此前的版本）的说法留在此表。其中 8 条已按一手来源核实并在正文对应行加注，6 条是档位标记的写法差异，24 条是取数日期、起算点或入账时间不同，都不需要裁决；余下 10 条需要台账持有人裁决，表中附建议做法，裁决后改正文并删去对应行。

| 编号 | 事实 | 正文采用的说法（运营版） | 分发版说法 | 类型 | 处置 |
| --- | --- | --- | --- | --- | --- |
| 1 | semantica 的终态判级 | 🔴→**🟢 闭环（12-03）** | 🔴 大增量；本机有 semantica-runtime 常驻技能 | 判级 | 取数日期、起算点或入账时间不同，正文取运营版读数，分发版读数留此备查，无需裁决（semantica 的 delta 报告 12-03 已出，运营版「闭环（12-03）」是更晚的事实） |
| 2 | semantica 在 11-17～11-23 的判级 | semantica（compare 1e14db0af...HEAD +14c 未过 20c 线 | 🔴 4 条原线维持：semantica **276c**（v0.7.0 未发版） | 判级 | 取数日期、起算点或入账时间不同，正文取运营版读数，分发版读数留此备查，无需裁决 |
| 3 | OpenExecutive 的终态判级 | 🔴→**🟢 闭环（12-03）** | 🟡 delta 已完成（卡 〔卡号〕，2026-12-03 收口 | 判级 | 写法差异：两版都表示该线已收口，按台账口径（已完结记 🟢）正文取运营版写法，无需裁决 |
| 4 | addyosmani/agent-skills 的终态判级 | 🔴→**🟢 闭环（12-03）** | 🟡 **delta 已完成**（11-29 卡 〔卡号〕 必吸收 2 项已闭环 | 判级 | 写法差异：两版都表示该线已收口，按台账口径（已完结记 🟢）正文取运营版写法，无需裁决 |
| 5 | addyosmani/agent-skills 在 11-13 的判级 | 🔴 **5 条**（>20c 或跨 minor） | → 🟢 复活观察 | 判级 | 取数日期、起算点或入账时间不同，正文取运营版读数，分发版读数留此备查，无需裁决 |
| 6 | addyosmani/agent-skills 在 11-22/23 的判级 | **判级 🟡 9 条**：addyosmani/agent-skills **0.6.17** | **判级建议升 🔴 9 条（交用户裁决，本批只记档不派卡）**：addyosmani 0.6.13→**0.6.17** | 判级 | 取数日期、起算点或入账时间不同，正文取运营版读数，分发版读数留此备查，无需裁决 |
| 7 | x402 的终态判级 | 🔴→**🟢 闭环（12-03）** | 🟡 delta 已完成（卡 〔卡号〕，2026-12-03 收口 | 判级 | 写法差异：两版都表示该线已收口，按台账口径（已完结记 🟢）正文取运营版写法，无需裁决 |
| 8 | x402 在 11-13 的判级 | x402（98c since 10-29，10-28 delta 后再加速） | x402 11-01 后 87c 活跃 | 判级 | 取数日期、起算点或入账时间不同，正文取运营版读数，分发版读数留此备查，无需裁决 |
| 9 | x402 在 11-22/23 的判级 | x402（锚 1a084343…HEAD **ahead_by=31** 过 20c 线 | x402 npm 2.32.0/PyPI 2.29.0（11-20；11-22 delta 报告头 e35bf88 后零新增） | 判级 | 取数日期、起算点或入账时间不同，正文取运营版读数，分发版读数留此备查，无需裁决 |
| 10 | pi-harness 在 11-13～11-23 的判级 | pi-harness（按需跟； | pi-harness tag 顶 **v1.5.2** | 判级 | 取数日期、起算点或入账时间不同，正文取运营版读数，分发版读数留此备查，无需裁决 |
| 11 | pi-harness 在 12-02/03 的判级 | **pi v1.8.0**（基线 v1.6.0，tag 跨两 minor，无在役依赖，12-03 仍 push） | **新判🔴候选 4 条（只记档交用户裁决，本批未派卡——派卡须放行，问询未获答复按保守侧执行）**：pi-harness（v1.7.0 后 main 28→1034c，apps/ 整树高速演进） | 判级 | 取数日期、起算点或入账时间不同，正文取运营版读数，分发版读数留此备查，无需裁决 |
| 12 | Sage 的判级 | 🟢 新登记观察线 | 🟡 delta 已完成（卡 〔卡号〕，2026-12-03 收口 | 判级 | 写法差异：两版都表示该线已收口，按台账口径（已完结记 🟢）正文取运营版写法，无需裁决 |
| 13 | better-harness 的判级（11-13 起） | 🟢 静默降档收敛 | 🔴 大增量（11-09 用户裁决升档） | 判级 | 待裁决。两版判级不同：运营版 11-13 起记 🟢（静默降档收敛），分发版按 11-09 的用户裁决维持 🔴 到 12-02。建议对照 12-03 的实测（tag 顶仍 alpha2、main 361c 持平）由持有人定档 |
| 14 | lh-harness 的判级 | PyPI 0.1.8（11-13 复查不变） ／ 🟢 | 🟡 tag 后微增 | 判级 | 取数日期、起算点或入账时间不同，正文取运营版读数，分发版读数留此备查，无需裁决 |
| 15 | Autopt 的判级 | 🟢 零增量 | 🟡 delta 已完成 | 判级 | 取数日期、起算点或入账时间不同，正文取运营版读数，分发版读数留此备查，无需裁决 |
| 16 | ARL-Next 在分域表的判级 | 持续维护线 ／ 🟢 | 🟡 **delta 已完成**（卡 〔卡号〕 | 判级 | 写法差异：两版都表示该线已收口，按台账口径（已完结记 🟢）正文取运营版写法，无需裁决 |
| 17 | ARL-Next 在 11-22/23 的判级 | **ARL-Next v1.5.1**（26 维统一级联删除引擎 | ARL-Next **v1.5.1 跨 minor**（11-21 发；v1.4.3 锚后 90c，本机移植件需复核） | 判级 | 取数日期、起算点或入账时间不同，正文取运营版读数，分发版读数留此备查，无需裁决 |
| 18 | OpenSecurity 在分域表的判级 | tag 2.0 不变，10-19 有 push ／ 🟢 | 🟡 **delta 已完成**（11-29；必吸收新增 0 项） | 判级 | 写法差异：两版都表示该线已收口，按台账口径（已完结记 🟢）正文取运营版写法，无需裁决 |
| 19 | OpenSecurity 在 11-22/23 的判级 | OpenSecurity 2.0（11-13 push 后静默） | OpenSecurity 2.0...main **200c**（本轮补测精确 compare 暴露，此前轮未跑） | 判级 | 取数日期、起算点或入账时间不同，正文取运营版读数，分发版读数留此备查，无需裁决 |
| 20 | mattpocock/skills 在 11-13、11-17 的判级 | mattpocock/skills（v1.3.2，7c—— | mattpocock v1.3.2...main 1→**5c** | 判级 | 取数日期、起算点或入账时间不同，正文取运营版读数，分发版读数留此备查，无需裁决 |
| 21 | Cybermes 在 11-13、11-22/23 的判级 | 🔴 **5 条**（>20c 或跨 minor） | 判级回 🟡（对齐完成） | 判级 | 取数日期、起算点或入账时间不同，正文取运营版读数，分发版读数留此备查，无需裁决 |
| 22 | Graph-Engineering 的判级 | awesome 清单型 ／ 🟢 | 🟡 活跃微增（原始增量未知不猜数） | 判级 | 取数日期、起算点或入账时间不同，正文取运营版读数，分发版读数留此备查，无需裁决 |
| 23 | os-taxonomy 的性质与判级 | v1.0.0（本地快照型） ／ — ／ 🟢 | **勘误：非本地快照，公开仓 withmarbleapp/os-taxonomy** | 判级 | 已核实，分发版说法成立，正文已加注：公开仓 withmarbleapp/os-taxonomy（GitHub 接口 private=false），分发版的勘误成立 |
| 24 | REA 在分域表的判级 | 🔴 跨 major | 🟢 已升级到位（跨 major 7.0） | 判级 | 已核实，分发版说法成立，正文已加注：与第 26 条同一次升级；分发版「已升级到位」成立 |
| 25 | DeepInfer / deepseek-recipe「调研未收口」欠账是否清偿 | **欠账：调研未收口**（无 VERDICT，按需派卡） | 🟡 **delta 已完成**（卡 〔卡号〕；「调研未收口」欠账清偿） | 状态或性质 | 已核实，分发版说法成立，正文已加注：delta 报告 deepinfer-delta-20261129/REPORT.md 已在（11-29），「调研未收口」已过时 |
| 26 | REA 7.0.0 的升级性质：静默升级还是本批升级 | 本机在 11-22 至 12-03 之间被静默升级到 7.0.0，无台账记录 | rea-agents 6.10.1→**7.0.0 跨 major 本批升级** | 状态或性质 | 已核实，分发版说法成立，正文已加注：12-02 兼容升级批执行（规格 2026-12-02-tech-ledger-latest-compat 变更第 8 条）；运营版台账当时没记，12-03 补验证时记成「静默升级」 |
| 27 | REA 7.0.0 有没有 breaking | 无操作层 breaking（Evidence rev2 沿袭 6.10） | **⚠ BREAKING（3 条，均为 detail 选择器语义）** | 状态或性质 | 待裁决。建议对照 rea-agents 7.0.0 发布说明原文核实有无 breaking |
| 28 | CyberStrikeAI 这条线的状态 | 🟢 完结（上游轴终止） | ⏸ 跟进暂停（原 🟡／升 🔴 候选挂起，待上游可达后重判） | 状态或性质 | 待裁决。建议按上游现状复核后定「完结」还是「暂停」 |
| 29 | CyberStrikeAI 同名搜索结果的性质 | 搜索同名多为 fork 群 | 同名搜索结果均非 fork，AIPentest 组织下无该仓 | 状态或性质 | 待裁决。同名搜索结果是不是 fork，两版说法相反，建议重查一次 |
| 30 | CyberStrikeAI T2 深读卡的状态 | T2 卡已 done（10-28 台账记「在跑」，11-13 确认终态收口） | **T2 源码深读卡已过期**标记挂行 | 状态或性质 | 待裁决。T2 深读卡是已 done 还是已过期，建议查卡面 |
| 31 | OpenSecurity 11-28 那次 push 的性质，以及增量是否已盘 | 11-28 push 后 **0 commits**，🟢 维持 | main 末 push 11-13，仓库级 pushed_at 11-28 来自 cybergym 分支 | 状态或性质 | 待裁决。建议用 GitHub 接口核对 main 的末次提交与 cybergym 分支 |
| 32 | ATT&CK v20.1 技能面刷新：欠账还是已刷 | 落点 security-tool-landscape-tracking 刷新登记为欠账（低优先） | ATT&CK 技能面 v20.0 指引句刷新为 v20.1（security-tool-landscape-tracking SKILL.md 主体段，11-07 挂账清偿） | 状态或性质 | 已核实，分发版说法成立，正文已加注：分发版技能正文已刷到 ATT&CK v20.1（security-tool-landscape-tracking 第 102–106 行），「欠账」已过时 |
| 33 | openagentontology 判 RETIRED 的日期 | RETIRED 2026-11-13 | RETIRED 已执行（2026-11-07） | 日期或读数 | 取数日期、起算点或入账时间不同，正文取运营版读数，分发版读数留此备查，无需裁决（两版各自执行退役的日期（分发版 11-07、运营版 11-13）） |
| 34 | REAP 快照后有没有漂移 | 低优先；内容零漂移 | 11-07 实测 11-05 有新 push（快照后漂移待比对），机制面无增量 | 日期或读数 | 取数日期、起算点或入账时间不同，正文取运营版读数，分发版读数留此备查，无需裁决（分发版 11-07 记「漂移待比对」，运营版 12-03 已比对为零漂移） |
| 35 | Ghidra 12.2 换绑怎么完成的 | 11-03 换绑撞 6.8.0 门禁（只认 12.1.x） | 升级动作 = 下载 12.2 + wrapper 换绑 jdk-25 + `rea doctor` 复验；REA 6.8 CHANGELOG 未见 Ghidra 12.2 门槛条目 | 状态或性质 | 待裁决。建议以运营版 §九-4、九-5 的处置记录为准，或复核 REA 6.8 的 CHANGELOG |
| 36 | addyosmani 12-03 这轮 delta 有没有看板卡 | 三张 swarm delta 卡全链闭环（x402/addyosmani/openexec | 该线无板卡、系编排会话直派子代理 | 状态或性质 | 待裁决。同一轮 delta 有没有看板卡，两版记述不同，需当事人确认 |
| 37 | semantica 最近一次 push 的日期 | semantica compare a71639c3b...HEAD=**0**（11-30 后静默） | main **290c**（12-02 复核持平；末 push 11-28） | 日期或读数 | 取数日期、起算点或入账时间不同，正文取运营版读数，分发版读数留此备查，无需裁决 |
| 38 | REA 6.9.0 的发布日期 | 发布 2026-11-11（tag rea-agents-6.9.0，源仓 morluto/rea） | 2026-11-12 发布 | 日期或读数 | 已核实，分发版说法成立，正文已加注：GitHub 发布时间 2026-11-12T08:59Z，分发版的日期成立 |
| 39 | ARL-Next v1.5.2 的发版日期 | **ARL-Next v1.5.2**（11-28 发版，基线 v1.5.1） | ARL-Next v1.5.1→**v1.5.2**（11-25 发） | 日期或读数 | 待裁决。建议用 GitHub 发布页核对 v1.5.2 的发版日 |
| 40 | CyberStrikeAI 原仓 404 第一次实测到的日期 | **原仓 404**（12-03 实测； | **上游仓不可达**（2026-11-29 实测 | 日期或读数 | 取数日期、起算点或入账时间不同，正文取运营版读数，分发版读数留此备查，无需裁决（两版各自首次实测到的日期（分发版 11-29 轮的原始记录在本文件 §二-9）） |
| 41 | AP2 静默天数（11-13 读数） | AP2（06-17，149 天） | AP2 150/ACP 118 | 日期或读数 | 取数日期、起算点或入账时间不同，正文取运营版读数，分发版读数留此备查，无需裁决 |
| 42 | AP2 静默天数（11-22/23 读数） | AP2（06-17，156 天） | AP2 159/ACP 128 | 日期或读数 | 取数日期、起算点或入账时间不同，正文取运营版读数，分发版读数留此备查，无需裁决 |
| 43 | Cybermes 11-13 delta 的必吸收项数 | **P0 两项已直接落地 security-domain-delegation §10** | **必吸收 3 项已随批落 security-domain-delegation v1.5.0** | 日期或读数 | 待裁决。建议对照 security-domain-delegation 1.5.0 的变更记录核对必吸收项数 |
| 44 | OpenExecutive 12-03 delta 报告的行数 | 报告 279 行 `openexec-delta-20261203/REPORT.md` | openexec-delta-20261203/REPORT.md` 410 行 | 报告元数据 | 已核实，运营版说法成立，正文已加注：运营版所述报告现存 279 行，分发版说的 410 行对不上现存文件 |
| 45 | OpenExecutive 12-03 delta 的不吸收组数 | 可选 7、不吸收 6 组 | 不吸收 5 组记吸收总账 表二 | 报告元数据 | 取数日期、起算点或入账时间不同，正文取运营版读数，分发版读数留此备查，无需裁决 |
| 46 | pi 12-03 delta 报告窗口内的增量 | v1.7.0→HEAD 收口窗口 1426c 三源核对 | v1.7.0→e992b7fa3 精确 1370c | 报告元数据 | 取数日期、起算点或入账时间不同，正文取运营版读数，分发版读数留此备查，无需裁决 |
| 47 | Sage 第一次入账的时间 | sage 线首次入账（2026-12-03） | 2026-10-31 RSI 前沿轮：新增四条 harness 自改进框架线（harness2/SkillOpt/sia/Sage，首次在册 🟢） | 报告元数据 | 取数日期、起算点或入账时间不同，正文取运营版读数，分发版读数留此备查，无需裁决（两版各自把这条线入账的时间） |
| 48 | addyosmani 12-03 必吸收 B1 落在哪里 | 落点 skill-frontmatter-batch-editing+agent-eval-system-design §9 | 宿主 `skill-frontmatter-batch-editing` 1.1.0 新增第七节 | 状态或性质 | 已核实，分发版说法成立，正文已加注：12-03 的 B1 落在 skill-frontmatter-batch-editing 第七节（v1.1.0）；agent-eval-system-design 第 9 节是 11-23 的融合 |
