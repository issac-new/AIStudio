# 技术组件台账（终态单文件）

> 唯一事实源（范围见 §一.5）。既往全部组件型调研线 × 上游版本差异 × 判级 × 处置，一表统管。
> 建立日 2026-10-28，由三件分卷（主索引/动作验收卷/历史差异卷）整合而成（原件归档本目录 `archive/`）。
> 上游状态实测锚：2026-10-27 全量批量 + 2026-10-28 🔴 面复测 + 2026-10-31 点名刷新 + 2026-11-13 点名刷新 + 2026-11-23 点名刷新 + 2026-11-29 点名刷新 + 2026-12-02 点名刷新（gh api/npm/PyPI/uv，见 §六）+ 2026-12-03 裁决执行批（gh api/npm，见 §六）。
> 口径：只收组件型调研线（有版本轴的 repo/CLI/框架）；方法论类（微信文/论文）不入本表，落地状态归设计文档附录 B。
> 刷新程序权威源 = skill `tech-component-ledger-refresh-orch`（本文件即其产物契约所指的终态台账）。

## 一、维护契约

1. **季度重跑**（随单元对账）：全组件面重扫 + 上游实测 + 判级刷新 + 退役线复活检查。
2. **点名触发**：用户说「组件台账/更新到最新版」→ 增量重查 🔴🟡 两档 + RETIRED 线各查一次 pushed_at。
3. **退役线（用户裁决 2026-10-27）**：上游 `pushed_at` 距基准日 >90 天 → 保留历史轨迹、标 RETIRED、不再跟进。退役 ≠ 删除（报告/裁决矩阵/落地物原位保留，只停上游增量跟进）。临线（75-89 天）标「观察至 +90 天」；在跑卡未收口的临线组件，卡收口后退役。复活条款：重跑时 RETIRED 线仍查 pushed_at，复活（90 天内又有 push）按新增量重判级回观察名单。
4. 判级口径：🔴 基线后大增量（>20 commits 或跨 minor）；🟡 中等增量；🟢 零/微增量/死水/已完结。🔴🟡 判级即派卡依据，放行前交用户裁决。
5. **范围与三账分工（2026-10-31 补）**：本表是「组件型调研线」的唯一事实源，不是全仓所有版本定义的唯一来源。三棵 vendor 树（hermes-studio/hermes-agent/zcode）的钉版、升级流程与活跃补丁数以 `vendor/VENDOR.md` 为准，本表不重复登记版本行；技能域清单与运行时对账归 `skills/swarm-yuan/references/capability-map.md`；`docs/upstream-analysis/component-ledger.md` 已于 2026-10-28 降级为历史档案，不再新增行（2026-10-30 的 HelixHarness 行已迁入本表 §3.2）。方法论类（论文/微信文）不入本表，落地状态归设计文档附录 B。
6. **集成分支入 compare 基线（2026-11-13 立规，源=Cybermes「零漂移」误判教训）**：上游以集成分支（dev/next/release 类）开发、main 只在发布时移动的仓，compare 判漂移必须把集成分支纳入基线（`compare/<tag>...<集成分支>` 或 pushed_at 查集成分支头）；只对 main compare 会把发布间隔误读为「零漂移」。点名刷新时对本表活跃线顺查默认分支是否=集成分支形态。

## 二、判级汇总（2026-10-31 点名刷新后）

- **基线三树（版本轴归 VENDOR.md）**：hermes-studio 已发 v0.8.0（2026-10-30，`f67b587b9`，基线后 58c，跨 minor；补丁 329 目标路径被上游移走，属硬冲突）；hermes-agent 仍 v0.22.5（main 领先 3087c，无新稳定 tag）；zcode 上游 main 到 v3.17.1 线（`a60ba6a7`，单提交 5231 文件，包版本 3.16.2→3.17.1，按「跟 main」政策待升级轮）。
- 🔴 **3 条**：semantica（v0.7.0 未发版，217c）、OpenExecutive（v0.6.8，基线 30319d9 后 124c；v0.6.6→v0.6.8 又 28c）、mattpocock/skills（v1.3.2，v1.3.1 后 51c）。
- 🟡 **10 条**：Ghidra（12.2 待 JDK 25 换绑）、CyberStrikeAI（release 密集，T2 卡在跑）、Autopt（43c，delta 已完成）、Cybermes（v3.5.0，10-31 复测代码零漂移，吸收决策期）、DSH（latest=next=0.2.1-rc.5，alpha=0.2.2-alpha.2）、better-harness（v0.7.0-alpha2，基线后 67c）、pi-harness（v1.4.0，248c）、AgentENV（v0.2.4，21c，论文型不派卡）、x402（2026-08-26 首提交后 295c）、A2A（稳定 1.0.1，tag 面已出 v1.1.0-rc，v1.0.1 后 92c）。
- 🟢 **28 条**：其余全部 + HelixHarness（2026-10-29 开源 1.0.0，五项机制已吸收）。含 RETIRED 5 条（AP2/ACP/openclaw-sec/HexStrikeAI/sia）+ laya 决策退役线（Startlux-Decision）+ 完结线（ARL-Next/REAP/OpenSecurity/RedEvoAgent/LongHorizon/HarnessEval-W/Dream-RSI 系/Graph-Engineering/commerce-agents/FIBO/os-taxonomy/ATT&CK 已落地/DeepInfer/deepseek-recipe/Sonic）。
- 🔴 delta 产物落位：外置盘 research/{semantica,openexec,agent-skills,autopt,cybermes,x402}-delta-20261028/ 各一份报告（卡 t_5bf395b3/t_fb51a770/t_21d69a77/t_767b724d/t_17bc9db5/t_b0c916bb 全 done）。
- **必吸收项已全部落地（2026-10-28 13:38 收口，卡 t_87adf8cb/t_f304f7b4 done）**：semantica-runtime 两条 0.7.0 地雷规避+锚点刷新；prompt-injection-guard 反 padding 三关+八分类；skill-fleet-consistency-audit 第五层 unattended 分类；security-domain-delegation v1.4.0 两节（scope-as-code 四字段+out-of-scope 优先+max_requests 熔断 / sanitizeSlug 防穿越红线）；pay-orchestrator STANDARDS-MATRIX 4 处刷新（auth-capture 第四 scheme/§42 upfront 已实现/§43 SDK spendControls 纵深/双周 SOP rev-list>50 触发器）。agent-skills/Autopt 无必吸收项（结论性收口）。
- 修正记录：x402 原汇总误归 🟡，10-28 复测 ≥100c 封顶升 🔴；Cybermes commits 面波动（since 10-19=0）但 tags v3.5.0 在顶且当日 push，按版本轴维持 🔴；10-31 复测代码零漂移，转 🟡 吸收决策期。
- 管线终态（10-28）：hexstrike T1/T2/T3 全 done（T3 四落地物=skill evidence-governed-execution v1.0.0+pentest-methodology-fusion v2.0.0+4 hack profile 接线+skill-catalog 登记）；🔴 delta 六卡全 done。
- **2026-11-07 全量核对批注（46 条当日实测，spec `2026-11-07-vendor-upgrade-studio-v0817`）**：持平 26／有更新 16／无版本轴 3／未能核对 1（Graph-Engineering 仓 404）。要点：Ghidra 转 🟢（wrapper 实测已绑 12.2+JDK25，§4.2 旧记录订正）；DSH 本机已升 0.2.2-rc.1＋dsh-tui 0.19.0（上游 next=0.2.2-rc.1/alpha=0.2.2-alpha.3）；有更新待盘点=OpenExecutive v0.6.9、AgentENV v0.2.5、ARL-Next v1.4.5、pi-harness v1.5.0、addyosmani/agent-skills 0.6.15（打破 10-13 静默）、REAP 11-05 新 push、ATT&CK v20.1（技能面仍引 v20.0，数据更新挂账）、semantica main 245c 仍未发版（钉 v0.7.0 口径不变）、HelixHarness +4c、harness2 +18c、x402 main ≈1497c（Link 分页口径，增量异常宜 compare 复核）；openagentontology 过 11-05 定日线且 11-07 仍零 push（92 天）→ 按 §一.3 应转 RETIRED（待执行）；运行时基线三树=studio v0.8.17（本批升级）／agent v0.23.0／zcode 3.17.2@a9fe401e 持平；REAGent 6.8.0=npm latest 持平；仓名勘误=hexstrike-ai（0x4m4）、REA-Prompts（JoasASantos）。
- **2026-11-09 点名刷新批注（§一.2 触发，32 点位当日实测=点名 26＋补测 6，spec `2026-11-09-runtime-deps-refresh`）**：🔴 3 条全维持——semantica（v0.7.0...main **252c**、11-09 当日仍 push）、OpenExecutive（已发 **v0.7.0 跨 minor**（11-07 17:42），30319d9...main 210c，10-18/10-31 两轮 delta 版本表过期，重跑 delta 待用户裁决）、mattpocock（v1.3.2 后仅 3c，「v1.3.2 增量待补」欠账关闭）。**判级建议升 🔴 2 条（交用户裁决）**：better-harness（v0.6.4...main 359c，10-31 记 67c 的口径端点建议派卡前复核）、pi-harness（tag 顶 v1.5.0 跨 minor，v1.4.0...main 634c）。🟡 维持 6 条（CyberStrikeAI v1.7.24 release 面持平／Autopt 43c 持平静默 17 天／Cybermes v3.5.0 identical／AgentENV v0.2.5 论文型／x402 343c／A2A rc 未推进）。**x402 挂账证伪关闭**：11-07 的「≈1497c」系 Link 分页口径异常，compare 复核真实 343c（since 10-31 +48c）。**openagentontology RETIRED 复核通过**：11-09 实测 pushed_at=2026-08-07 静默 **94 天**>90、v0.2.0...main 7c 未动，无复活，11-07 判定执行定谳，定日复查线关闭。**Graph-Engineering 正名锚定 `DEEP-JLU/Awesome-Graph-Engineering`**（description 与综述线吻合、399★、10-30 仍收 PR；基线 sha a2de779 对该仓 compare 404 疑历史重写，增量不猜数留待下轮；10-31「仓 404 未定名」欠账可销）。仓名正名勘误：ACP=agentic-commerce-protocol/agentic-commerce-protocol、HexStrikeAI=0x4m4/hexstrike-ai（小写）、Startlux-Decision=StartLuxLabs/StartLux-Decision（slux npm 已 Unpublished 佐证关停）。补测 🟢 线（点名面外、用户质询后补齐）：lh-harness PyPI 0.1.8 持平／rea-agents npm 6.8.0 持平／FIBO 10-27 后零 push 持平／element-web 稳定 v1.12.33 持平（tag 面出 v1.12.34-rc.1 记档）／deepseek-recipe 快照 0 落后持平／**DeepInfer +1c 漂移**（5537415→a679bb86，11-03 push，快照型微增量记档不追）。ATT&CK v20.1 挂账维持（无 v20.2；技能面主引用句 v20.0 属文档句刷新欠账）。运行时基线三树=**studio v0.8.20（本批升级，上游三 tag 连发 10 提交）**／agent v0.23.0（canary 流不追）／zcode a9fe401e（main 同点）。
- **2026-11-09 裁决执行批注（同日晚，用户令「完成未做」，spec `2026-11-09-ledger-judgment-followup`）**：①better-harness/pi-harness 判级正式升 🔴（§3.2 两行随批改判，均观察线无本机依赖不派吸收卡）；②OpenExecutive v0.7.0 delta 重跑收口（报告落外置盘 `research/openexec-delta-20261109/`——五主题/五面同构/结论性，§3.2 行基线进 v0.7.0）；③ATT&CK 技能面 v20.0 指引句刷新为 v20.1（security-tool-landscape-tracking SKILL.md 主体段，11-07 挂账清偿）。
- **2026-11-13 点名刷新批注（§一.2 触发，用户裁决「全做＋三 delta 重跑」，spec `2026-11-13-tech-ledger-refresh-vendor-upgrade`）**：基线三树=**studio v0.8.21 本批升级**（11-11 发，3c/72f：BOT 协作历史统一聊天卡片＋STT 空 transcript 修复）／agent v0.23.1 持平（main +5475c canary 不追）／**zcode v3.18.2 本批同步**（main 两 sync 提交 `fec97590`，148f：memory-diagnostics/credential-security/voice-input）。🔴 5 条全维持：semantica 252→**255c**（11-09 后仅 3 个安全修复，趋缓）、OpenExecutive v0.7.0→**v0.7.3**（4 天 3 版，delta 重跑收口=同构推进无必吸收，基线进 v0.7.3）、mattpocock v1.3.2...main 1→**5c**（implement-spec 每票子代理/chief-of-staff wiki/software-factory 术语；镜像跟 tag 纪律不动，等 v1.3.3+）、better-harness 359→**361c**、pi-harness tag 顶 **v1.5.2**。🟡 面：**Cybermes 复活重判**——「identical 零漂移」系只对 main compare 的观测假象（集成分支 dev 11-13 一次性合入 71c＋tag v3.5.1），delta 重跑收口=Scope Guard fail-open/sanitizeSlug 两条已吸收红线各一次真实加固，**必吸收 3 项已随批落 security-domain-delegation v1.5.0**，判级回 🟡（对齐完成）；CyberStrikeAI v1.7.24→**v1.8.0**（11-13 跨 minor，delta 重跑收口=引擎级重构：Eino 全删换「Go 守治理+Node worker 托管 Pi SDK 1.5.2」双进程＋漏洞复测工作台；基线治理机制零触碰存活，两件机制吸收候选挂可选；**T2 源码深读卡已过期**标记挂行）；Autopt 43c 持平静默 21 天、AgentENV v0.2.5 持平（11-13 仍 push）、x402 11-01 后 87c 活跃、A2A v1.0.1+rc 持平。**addyosmani/agent-skills 打破静默**（10-14 后 ≥100c，11-01 push review findings 验证主题）→ 🟢 复活观察。**RETIRED 5 线复核全无复活**（AP2 150/ACP 118/openclaw-sec 141/HexStrikeAI 102/openagentontology 98 天）。**rea-agents 6.9.0**（11-12 发；本机实测已 6.9.0，台账 6.8.0 行滞后订正；能力差异见 §4.4）。DSH latest 0.2.2-rc.1 持平（next 通道进 rc.3 不追）。
- **2026-11-13 裁决执行批注（同日深夜，用户令「完成未做」，spec `2026-11-13-ledger-judgment-followup`）**：①zcode v3.18.2 逐项裁定收口（13 主题 148 文件全随基线直放、必需 overlay 动作 **0**、Windows 离线包通道零影响、i18n zh-CN +17 行中文受益——报告 `research/zcode-3182-delta-assessment-20261113/`）；②CyberStrikeAI T2 深读重开收口（v1.8.0 基线，必吸收 3 项落 evidence-governed-execution v1.1.0，上表行同批更新）；③可选 7 项触发条件逐项复核——OpenExec B1 定谳**不吸收**（本仓 `vendor/hermes-agent/agent/runaway_guard.py` 三维度检测 exact_action_repeat/exact_result_repeat/polling_repeat 精确覆盖且超出 #752 启发式）、Cybermes B4 前批已完成、其余 5 项触发未满足维持挂起（复核证据逐项入 spec 附录 A）。
- **2026-11-23 点名刷新批注（§一.2 触发，用户令「更新台账到最新版并完成兼容升级」，spec `2026-11-23-tech-ledger-latest-compat`）**：基线三树=**studio v0.8.30 本批升级**（8a51d1bcf，16c/117f，5 补丁适配 510/510 重放零失败幂等二连）／agent v0.23.3 持平（最新稳定，canary 不追）／**zcode 3.18.2 @fec97590 持平**（公开 main 与 Release 均停 3.18.2；本机安装版 3.19.1 为另账快照事实——catalog-check 7869 键一致，公开源码未发布不冒充基线；宿主 RPC 复制面同批同步 fec97590，旧 pin 872ad96 清偿）。本机常驻实测：**rea-agents 6.10.1**（npm latest 11-20 发，`rea --version`＋`npm ls -g` 双通道一致，已对齐；6.9→6.10 能力差异盘点挂下轮）、**DSH 0.2.2-rc.5**（=latest/next 已对齐；alpha 0.2.3-alpha.2 不追）、Ghidra 12.2 持平。🔴 4 条原线维持：semantica **276c**（v0.7.0 未发版）、OpenExecutive **v0.7.7**（11-18 发；v0.7.3...main 144c、30319d9...main 414c；org 改名 SenteLabsAI→ForeactLabs 重定向；delta 重跑待裁决）、better-harness 361c、pi-harness **v1.6.0 跨 minor**（11-20 发；v1.5.0...main 809c）。mattpocock 5→9c 降 🟡。**判级建议升 🔴 9 条（交用户裁决，本批只记档不派卡）**：addyosmani 0.6.13→**0.6.17**（11-18 发；基线后 164c，复活成势）、SkillOpt v0.2.0...main **429c**、Sage v2.2.0...main 48c（11 月以来 135c）、ARL-Next **v1.5.1 跨 minor**（11-21 发；v1.4.3 锚后 90c，本机移植件需复核）、OpenSecurity 2.0...main **200c**（本轮补测精确 compare 暴露，此前轮未跑）、os-taxonomy **214c**（**勘误：非本地快照，公开仓 withmarbleapp/os-taxonomy**，本地技能 manifest 字节哈希锚 fc060c4）、DeepInfer 集成分支 **nv-dev 29c**（main 仅 +1c；§一.6 集成分支立规面）、element-web **develop 282c**（stable v1.12.35，参考线）、CyberStrikeAI v1.8.0→**v1.8.1**（11-19 发；已发版增量 24c，v1.8.1=main 头零漂移——同 Cybermes 对齐锚口径，升档与否交裁决）。🟡 面：Cybermes v3.5.1 后 2c 微增（对齐完成）、Autopt 43c 静默 31 天、AgentENV v0.2.5 持平＋v0.3.0-rc.1 RC 不追、x402 npm 2.32.0/PyPI 2.29.0（11-20；11-22 delta 报告头 e35bf88 后零新增）、A2A rc 后 1c、HelixHarness ad6c1bff...main 16c（feature 线恰 20c 未破阈）、harness2 18c、lh-harness 基线进 0.1.8（tag 后 11c；原始锚 25c 备案）、MobileWorld 6c、Graph-Engineering main 09-09 后 15c（a2de779 compare 404 增量未知不猜数）。**RETIRED 复活 1 条**：openagentontology 11-17 push 1c（纯文档 CLAUDE.md，距今 6 天）→ 退出 RETIRED 回 🟢 复活观察；其余 RETIRED 6 线复核零复活（AP2 159/ACP 128/openclaw-sec 151/HexStrikeAI 112 天；Startlux 决策退役；laya 线）。临线观察：HarnessEval-W 静默 77 天（观察至 12-06）、sia 静默 89 天（观察至 11-24，届时零 push 即转 RETIRED）。ATT&CK v20.1 仍最新（技能面已引 v20.1，§3.6 行同批订正）。
- **2026-11-23 ZCode 4.0.0 同步批注（用户令「Zcode 已升级至 4.0，同步完成 AIStudio 的相关升级」，spec `2026-11-23-zcode-400-upgrade-release`）**：基线三树＝studio v0.8.30 持平／agent v0.23.3 持平／**zcode 4.0.0 @a4b44451 本批升级**（上游 main、tag v4.0.0、缓存树 HEAD 三者同一提交；本机安装版 4.0.0，源码基线与安装版自本批起合一，上一批「安装版 3.19.1 另账快照」的口径作废；catalog-check 7870 键／110 命名空间，相对 3.19.1 新增 1 键）。补丁面 11 条零退役（004/006/009/011 随新基线重做，其余原样应用）；宿主 RPC 复制面同步 a4b44451（10 文件闭包仅 proxy-channel.ts 有差量）。CLI `--version` 读的是 CLI 工作区版本 0.18.0（旧基线 0.17.1），与仓根 4.0.0 分属两套版本号。未做：3.19.x 与 4.0 的新特性对本仓的功能级逐项对照（挂账）。
- **2026-11-29 点名刷新批注（§一.2 触发，用户令「更新台账中的组件版本到最新版」＋追加「AIStudio 及 swarm-yuan skill 等依赖或调研的第三方组件或技能、工具的版本也同步更新」，spec `2026-11-29-tech-ledger-latest-compat`）**：基线三树＝**studio v0.8.32 本批升级**（f57b784f7，13c/62f +1070/−569，含 v0.8.31；4 枚补丁上下文重锚、0 退役，clean+inject 519/519 零失败幂等二连；入库树对象标识与上游 tag 树相同）／agent v0.23.5 持平（v0.23.6 只有 `rc.1-v0.23.6` 与 `abandoned-rc.1-v0.23.6` 两个预发布 tag；main 领先 403→409c，同日两次实测，canary 流持续推送，不追）／**zcode 4.0.0 @a4b44451 持平**（main 与钉版同提交）。本机常驻实测：rea-agents 6.10.1＝npm latest、DSH 0.2.2-rc.5＝latest/next（alpha 通道进 0.2.3-alpha.3，不追）、Ghidra 12.2，三项持平。🔴 4 条原线：semantica 276→**290c**（v0.7.0 仍未发版，末 push 11-28）、OpenExecutive v0.7.7→**v0.8.0 跨 minor**（11-27 发；v0.8.0...main 39c，30319d9...main 497c；末 push 11-29）、better-harness 361c 持平、pi-harness tag 顶 v1.6.0→**v1.7.0**（v1.7.0...main 28c）。mattpocock v1.3.2 仍 tag 顶、基线后 9→**19c**（镜像按 tag 纪律不动）。🔴 候选 9 条复核：addyosmani 0.6.17→**0.6.18**（11-24 发，39c/57 文件）、SkillOpt 429→**456c**、Sage v2.2.0 后 48→**64c**、ARL-Next v1.5.1→**v1.5.2**（11-25 发）、OpenSecurity 200c 持平、os-taxonomy 214→**215c**（末 push 11-29）、DeepInfer nv-dev 29c 持平、element-web stable v1.12.35→**v1.12.36**（11-24 发；v1.12.36...develop 106c，参考线）、CyberStrikeAI **上游仓不可达**（`AIPentest/CyberStrikeAI` 四接口均 404，同名搜索结果均非 fork、AIPentest 组织下无该仓——疑删除或转私有，原因未知；增量跟进与升档候选暂停，已落成果不受影响）。🟡 面：Cybermes v3.5.1 后 main 3c／dev 2c、Autopt 43c 静默 37 天、AgentENV tag 顶 v0.2.5→**v0.2.6**（论文型不派卡）、x402 npm 2.32.0／PyPI 2.29.0 持平但 e35bf884 后 main **61c**（11-22 delta 报告头之后的新增，未读）、A2A v1.0.1 累计 99→103c（tag 面仍 v1.1.0-rc）、HelixHarness 16→17c、harness2 18c、lh-harness PyPI 0.1.8 持平、MobileWorld 10-23 后 11c（末 push 11-25）。**RETIRED 复核零复活**：AP2 165 天／ACP 134／openclaw-sec-skills 157／HexStrikeAI 118／sia 95；Startlux 主仓 11-27 有 push（v1.1.0...main 21c），决策退役不改判。临线观察：HarnessEval-W 静默 83 天，观察至 12-06。其余持平：FIBO 3c、openagentontology 8c（复活观察，零新 push）、commerce-agents main 零新增、Qwen-Planner-Agent 零新增（末 push 09-26）、ModularRSI 零新增（末 push 10-19）、deepseek-recipe origin/main=935817c、ATT&CK v20.1 仍为 `mitre-attack/attack-stix-data` tag 顶（上游 CHANGELOG 已迁址 attack-data-model 站点）。**勘误三条**：行名「REAP」实为 `JoasASantos/REA-Prompts`（末 push 11-05）；lh-harness 仓名为 `AMAP-ML/LongHorizon-Harness`；deepseek-recipe 仓名 `deepseek-ai/deepseek-recipe`。**依赖钉版面**：exa-mcp-server 3.4.3→**3.5.1**（npm latest；本批升级，`runtime/exa` 正本＋补丁 396，stdio 初始化握手实测自报 3.5.1；两版 bin、engines、依赖清单、mcp.json 与打包文件清单全同）、semantica 钉 v0.7.0 不动、pua 钉 e6e6cd2＝上游 main 头（v3.5.1）不动。**范围延伸（用户追加指令）**：swarm-yuan 运行时注册表 22 行同批刷新（R151，`skills/swarm-yuan/docs/research/R151-runtime-refresh.md`）；14 棵参照树缓存的快照记在该轮文档「宿主克隆面」。**未复核 1 条**：RedEvoAgent（arXiv 与配套仓名均未登记）；Dream-RSI 同名仓多个，正主未锚定，同样未复核。
- **2026-11-29 裁决执行批注（同日，用户对三问答复「推送，要升级，要」）**：addyosmani/agent-skills t_ffc87059（0.6.17→0.6.18；**基线订正**：11-17、11-22 两轮 delta 已做到 0.6.17 却未回写本表，行基线由 0.6.13 改 0.6.17）／microsoft/SkillOpt t_9932ff6a（v0.2.0→main 456c）／Sage t_1b159ce7（v2.2.0→main 64c）／ARL-Next t_07fd0511（卡内先定位移植基线提交，再给 wih 引擎差量与移植件同步清单）／OpenSecurity t_6308a89e（2.0→main 200c）／os-taxonomy t_1febe051（k12edu 技能数据面复核并入卡内）／DeepInfer t_343d7f92（nv-dev 29c；调研未收口的欠账并入，验收要求写 VERDICT.md）／element-web t_adaaf5b3（v1.12.35→v1.12.36，148c；挂载面依赖核验）。**CyberStrikeAI 不派**（上游仓不可达）。收口后按 `delta-research-dispatch` 程序做独立核验与台账联动（行改「delta 已完成」并降 🟡）。②**本机六个落后工具已升级**：openspec 1.16.0→2.2.0（本机 `~/lab` 下无 OpenSpec 项目，无需逐项目 `openspec update`）／comet 0.5.1→0.5.7／codex-security 0.8.3→0.11.0（swarm-yuan 用的 scan 参数在新版干跑通过）／ruflo 3.72.2→3.80.12／graphify 0.9.92→0.9.123（uv 工具；随包技能副本同步刷新，旧版由工具自存为 SKILL.md.bak）／claude-mem：Claude Code 插件此前登记 16.0.0 但安装目录缺失（自动更新器 11-24 升级失败留下的半成品），本日更新到 **17.0.2**，依赖与安装标记在位；npm 全局的 15.11.0 是未被使用的残留，未动。升级前的数据与配置备份在 `~/.backup/zcode-tools-20261129/`。
- **2026-11-29 收口批注（第一批 5 张卡，用户令「一起，完成所有」；规格 `2026-11-29-ledger-delta-closeout`）**：四件核验（报告存在且超过 100 行、头部含 compare 精确提交数、三档建议节、基线过期清单引用真实节）逐卡通过——addyosmani/agent-skills 208 行、Sage 174 行、os-taxonomy 216 行、DeepInfer 203 行、element-web 180 行；四行改「delta 已完成」并降 🟡（element-web 无独立行，记于此：**必吸收 0 项**，十项挂载契约在 v1.12.36 与 develop 全部存续、五枚补丁原样有效，matrix-js-sdk 钉版与 element-web 45.2.0 无冲突）。**补派 2 张**：OpenExecutive（t_7a377538，11-22 报告头 e22e9b23→v0.8.0，44c；其后 39c 另列）、pi-harness（t_ae1b1429，v1.5.0→v1.7.0，1659c）；连同 SkillOpt、ARL-Next、OpenSecurity 共 5 张在途。**环境事实**：主机负载一度 29–36（10 核）叠加模型账户级限速（错误码 1302），worker 以限速重排队、以「属主无响应」崩溃后耗尽重试，3 张一度被置 blocked，负载回落后重放；worker 沙箱读不了外置盘（三通道 EPERM），外置盘上的基线文档须在卡内写兜底。

- **2026-11-29 收口批注（第二批：ARL-Next、SkillOpt、OpenSecurity 三张已核验；OpenExecutive、pi-harness 在途）**：ARL-Next 报告 190 行、SkillOpt 689 行、OpenSecurity 182 行，四件核验逐卡通过（脚本 D 项报的「§7」「§3.1」是报告内部交叉引用，人工复核通过）。三行改「delta 已完成」并降 🟡。ARL-Next 必吸收 2 项落仓内正本（wih 引擎同步上游 v1.5.2 的 wih 差量，先测试后实现）；SkillOpt 必吸收 6 项（机制级 3 项作 RSI 改进计划第七节的外部锚；密钥后缀脱敏补进 CLI 契约库的两份实现；取首个可解码 JSON 与反馈整词匹配两项记档待定）；OpenSecurity 必吸收 0 项、必动作 1 项已落（协议层零漂移写入行内，不再派同步卡）。**OpenExecutive**（报告 334 行，四件核验通过；行改「delta 已完成」并降 🟡）：必吸收 4 项落仓内正本，四个技能各升一个次版本；上一轮吸收卡直接改在宿主的五个技能（claim-check、long-session-hygiene、cybernetics-dual-lens、acceptance-evidence-orch、worker-completion-independence-verification）已回灌仓内正本，仓与宿主逐字一致（仓规第 15 条：先改正本）。**pi-harness**（报告 198 行，四件核验通过；行改「delta 已完成」并降 🟡）：必吸收 3 项，两项新文件落 `_shared`（permission-semantics、defensive-patterns）、一节落 kanban-crash-recovery 1.1.0，`shared-rules-reference` 索引同步（顺带补登记 constraint-policy）；邀请链接五件套派 k12edu 卡 t_1fd54a71；基线三锚（外置盘）本轮实测可读未触发 EPERM 兜底；核验脚本对「A:3（§0 包清单）」报假阴性——「9 个 workspace」清单原文在基线 A（pi-deep-dive.md）第 3 行头部块，行号引用非节号，人工复核通过。10/10 收口。
- **2026-11-29 后续批（用户对三项建议答复「按建议完成」；规格 `2026-11-29-arl-s3-deepinfer-landing`；吸收总账 L028，L027 的接续轮）**：①ARL-Next 可选项 S3 静态接口候选提取落地——`wih-secret-hunter` 1.2.0，新模块与上游同版原样移植，规则 `api_endpoint` 默认关闭，守门 26 例（实现前 8 败 16 错，实现后全过；四个变异探针全被抓住；规则关闭时新旧引擎 300 样本零差异），本机端到端证明不向候选接口发请求；同批补记上午漏记的内置四规则说明书。②DeepInfer 必吸收 5 项补进归档技能副本（技能不恢复，见 §七.15）。③决策分层规则「理由冲突消解」以提案卡 t_24608696 递给 platform-ontology-curator（在役副本 `~/.hermes/shared/decision-tiers.yaml` 与仓内 `team/shared/decision-tiers.yaml` 当前逐字节一致；本批不改该文件）。

- **2026-12-02 点名刷新批注（§一.2 触发，用户令「更新台账中的所有清单组件到最新版，然后完成全功能回归测试，最后发版及发布」，spec `2026-12-02-tech-ledger-latest-compat`）**：基线三树＝**studio v0.8.35 本批升级**（1692c0a1d，12-02 发，16c/164f +12,931/−865，含 v0.8.33/v0.8.34；入库树对象标识与上游 tag 树相同；016/042 两枚重锚——042 版本锚进位、016 auth.ts 因上游 purpose/interactiveLogin 面重生成）／**agent v0.23.6 本批升级**（a6d60eda2a，12-02 发，**2545c/4998f +165,466/−103,936 本仓换血史上最大单版差量**；上游把 tools/ 大批迁入 agent/subagents/、approval/ 并 shim 化旧路径，agent 面重锚批 47 枚，逐枚判型见 spec）／zcode 4.0.0 @a4b44451 持平（main 同点）。npm 面：exa-mcp-server 3.5.1 持平、semantica 钉 v0.7.0 不动、pua 钉 e6e6cd2 不动。🔴 4 条原线：semantica 290c 持平（趋缓观察）、better-harness 361c 持平、CyberStrikeAI 上游仍 404（12-02 复测）。**新判🔴候选 4 条（只记档交用户裁决，本批未派卡——派卡须放行，问询未获答复按保守侧执行）**：pi-harness（v1.7.0 后 main 28→1034c，apps/ 整树高速演进）、OpenExecutive（新发 v0.8.1，v0.8.0...v0.8.1=81c，11-29 delta 基线过期）、Sage（v2.2.0 后 65→95c，delta 后又 +30c）、x402（11-22 报告头后 61→75c 未读）。🟡 面复核持平：Autopt 43c／Cybermes 3c+2c／OpenSecurity 200c／DeepInfer nv-dev 29c／HelixHarness 17c／harness2 18c／AgentENV v0.2.6／MobileWorld 11c／Graph-Engineering 15c／SkillOpt 459c／os-taxonomy 220c／ARL-Next v1.5.2 后 4c／lh-harness 12c／mattpocock 25c（镜像跟 tag 不动）；A2A 103→108c（稳定/RC 口径不变）；element-web stable v1.12.36 持平、develop 106→144c（参考线）。**RETIRED 零复活**：AP2 168／ACP 137／openclaw-sec 160／HexStrikeAI 121／sia 98 天；openagentontology 11-17 后零新 push。临线：HarnessEval-W 静默 86 天，观察至 12-06。**本机面**：rea-agents 6.10.1→**7.0.0 跨 major 本批升级**（能力盘点 §4.6；3 breaking 均为 detail 选择器语义，接线不变）／ruflo 3.80.12→3.82.0／graphify 0.9.123→0.9.125（uv 镜像索引滞后，经官方源安装）／codex 0.172.0→0.173.0／comet 0.5.7→0.5.8／claude-mem 插件 17.0.2→17.2.0（市场副本增量配方，缓存目录再现缺失已修复；bun 依赖安装超时挂账）／claude-code 本机自动更新 2.1.334＝npm latest；openspec 2.2.0（npm registry 裸名 `latest` 显示 0.0.0 为占位包，scoped 名 @fission-ai/openspec 实际 2.2.0 持平）／Ghidra 12.2／DSH 0.2.2-rc.5 持平。swarm-yuan 运行时注册表同批 R152 刷新（10 行进位、技能进位 v2.105.0）。
- **2026-12-03 裁决执行批注（用户对含「4 条🔴候选未派卡」的清单明令「完成未做及挂账」，spec `2026-12-03-pending-closeout-batch.md` P8/D1 放行；swarm 看板、执行人 worker-researcher，先例=11-29 裁决执行批注）**：4 条🔴候选派卡前当场复测（2026-12-03 13:15–13:33 CST，gh api/npm/PyPI），随后全数派 delta 调研卡，卡面均条款化「仓内文件只出建议不改正本，由派卡会话收口时统一落」（11-29 教训入卡面）：pi-harness **t_f8ca77cf**（基线=11-29 报告窗口终点 tag v1.7.0；v1.7.0...main 1034→**1249c**，apps/ 六棵——新增 p4 与 p3-windows 两棵，p4 668c／chord 320c 为两大主题）、OpenExecutive **t_b735004b**（基线=11-29 报告头 85e2fd78，即该报告 §11 自荐的下轮锚；85e2fd78...v0.8.1=42c＋v0.8.1...main=57c 合计 99c；台账口径 v0.8.1...main 19→57c，v0.8.0...v0.8.1=81c 中 39c 属 11-29 已读段；卡面专节=Chrome policy 加删对回摆 #1102 与主/旁聊加删对 #1083/#1086/#1090）、Sage **t_61b3aaa8**（基线=11-29 报告头 33c48de502；其后 +30c，v2.2.0...main 65→95c；主线=memory 插件与按需工具发现两线）、x402 **t_67a65379**（基线=11-22 报告头 e35bf884；报告头后 main **75c**；npm @x402/core 2.32.0→**2.33.0**（12-01 发）／PyPI 2.29.0→**2.30.0**（12-02 上传，同一发版提交 60d769393d）；窗口内无新安全公告但有一批无公告安全修复，builder-code 为新主题；矩阵落点=宿主 `~/.hermes/shared/domain-knowledge/pay/agentpay/STANDARDS-MATRIX.md`）。四卡建卡即被调度器接走（首卡 13:50 running），随后 13:53 宿主 loadavg 161–180（>150 尖峰，叠加 hermes-agent 升级换 venv 进程）整波环境死亡——四卡同因 `managed worker lost: managed_worker_failed` 各 1 次转 **blocked** 安全停车（failure_limit=6 未破，卡面与落盘 workspace 完好在位）；按 `delta-research-dispatch` 程序「环境波死亡勿烧轮次硬闯、重派金丝雀先行」，本轮未重派，重派裁决留编排会话（unblock 即可重放）。**P9 复核三件同批**：RedEvoAgent 配套仓名已登记＝**yechao-zhang/red-team-agent-skills**（10-23 融合裁定 §一 在档；12-03 复测 pushed_at=2026-01-24、零 tag 零 release，11-23「main 零 push」维持；arXiv 2608.27439 仍 v2 无 v3）；Dream-RSI 正主锚定（12-03）＝论文/项目页仓 **zhengkid/Dream-RSI**（pushed_at=2026-10-23，其 README Release plan 表明代码已开源）＋**代码正主 google-research/dream-rsi**（2026-10-06 建仓开源、末 push 10-08、3 提交、零 tag 零 release）；arXiv 2609.14858 已出 **v2**（10-06，09-23 机制报告时点只有 v1）；CyberStrikeAI 上游 12-03 13:51 CST 复测 repos/tags/releases/compare 四接口仍 404（同名搜索结果仍均非 fork 无关仓）。

- **2026-12-03 晚点名刷新批注（§一.2 触发，用户令「更新升级组件台账到最新版，分析期间的差异并吸收完善」＋追加「包括 swarm yuan skill 吸收借鉴和依赖的各种第三方运行时及 skill」；spec `2026-12-03-tech-ledger-refresh-delta-absorption.md`，吸收总账 L035）**：🔴🟡 全量复测（2026-12-03 20:38–21:20 CST）+RETIRED 复活检查。**基线**：studio v0.8.35→**v0.8.36**（12-03T02:16Z 发，aa99fd8ca，4 提交/70 文件 +1705/−237；补丁面 042/664 重锚、766 新增 v0.8.36 语义适配——上游新增「全局模式＋已续接＋带模型/推理档」非 ask 会话也走 app-server 的分支档位取 `approvalRequired?'plan':'yolo'` 而本仓不设该字段，四挡（build/guarded/plan）会话续接会被降成 yolo，适配为排除法守卫让四挡非 yolo 留在直连路径、0 退役；clean+inject 523/523 零失败幂等二连；入库子树 3312d3a0＝`v0.8.36^{tree}`）；hermes-agent v0.23.6 持平（main 403e21026 属 canary 流不追）；zcode 4.0.0 @a4b44451 持平（安装版 4.1.2 源码未发布）。npm 面：exa-mcp-server 3.5.1、semantica 钉 v0.7.0（main 290c 未发版）、pua 钉 e6e6cd2 不动。**五条 delta 线**：四张上半日卡（13:53 宿主 loadavg 161–180 整波 `managed_worker_failed`）＋addyosmani 新触发线，由编排会话子代理接手（卡面条款不变），五线全部收口——**pi-harness** 486 行（v1.7.0→e992b7fa3 精确 1370c，克隆内 rev-list 复现；上游 v1.8.0 12-03T12:41Z 发、其后 main 高速推进 +43c/2h；子代理收尾逐锚自检被用量配额 1308 打断，编排会话当晚机械补齐全量逐锚复核（五报告 303 锚点全部行界内、0 失败，脚本 `~/.hermes/shared/research/20261203-tech-ledger-refresh/verify-anchors.py` 可重跑））、**OpenExecutive** 410 行（42/57/99 三段复跑精确，报告后 +1 21d2356916）、**Sage** 368 行（30c/95c 精确，报告后 +1 d9d7138c5f；RSI 引擎 13 文件与「候选不激活」边界 blob 级零触碰）、**x402** 497 行（80c 零漂移；spec core 冻结延续 0c）、**addyosmani** 224 行（91c/52c/tip 三数零漂移；零新技能零破窗）。四件核验五线全过；**裁决计数 21 吸收/0 收缩/13 等效印证/37 记档待定/36 不吸收**（成色 语义8/机制9/效力4）。**必吸收 21 项全落地**：pi 5 项→permission-semantics 三条→六条（默认拒绝/类级扣减/判定写入同一决定＋用例四-六）、defensive-patterns 吊销关在途链路第二节＋恢复不提权补三条、kanban-crash-recovery 1.3.0 第 4-7 条；OpenExec 5 项→prompt-injection-guard 1.5.0 §11 读后放行五判据、ccswitch-codex-provider-management 1.2.0 敏感数据卫生四条、cybernetics-dual-lens 1.6.0 判例节五执行判据六条＋decision-tiers.yaml v1.3 并列注记（tie_note）、kanban-crash-recovery 1.2.0 在途对账三步＋triage-orch「已结束≠已成功」、delta-research-dispatch 1.2.0 盘点以目标树为准三查（判定题：11-29 报告两处「加删对」结论被推翻——#1027 随 v0.8.1 notes 登出但树里没有、#1102 又原样取回）；Sage 4 项→RSI 规格新增「八、Sage 12-03 增量外部锚回填」（SPEC_REBIND 重绑，R7/R11/R12）；x402 5 项→宿主 STANDARDS-MATRIX（S1 版本注记 npm/go v2.33.0+py 2.30.0＋主干 6c 未发版、条款修订续、资产 43 发版态/46 主干、builder-code 注记、新增 exact 多收款方拆分条款行（客户端同意要求降级——集群接入须付款前钩子逐腿校验）、安全公告门禁上调 2.33.0/2.30.0/v2.33.0 并记未发版缺口与 legacy v1 参数化路由绕过未发版）；addyosmani 1 项→宿主 skill-frontmatter-batch-editing 1.1.0 description 触发正负例回归（该技能仓内无副本、宿主即正本）。**两条待用户裁决**：OpenExec O7'' 新依赖发布冷却 5 天（与「刷新到最新版」相抵）、x402 exact 拆分登记 EVENTS 48h 评估（破「三轮只进矩阵」先例）；记档 37 项进吸收总账表二 P105–P118。**勘误**：addyosmani 报告头卡号 t_0147bf49 与「调研员 worker-researcher」不实——该线无板卡、系编排会话直派子代理。四张卡（t_f8ca77cf/t_b735004b/t_61b3aaa8/t_67a65379）带报告路径关单 done。**🟡🟢 面复核**：mattpocock v1.3.2...main 25→27c（tag 顶不动）、DeepInfer main +3c/nv-dev 29c、element-web develop 144→161c（stable v1.12.36 持平）、AgentENV v0.2.6 后 33c、SkillOpt 459→461c、semantica 290c、OpenSecurity 200c、A2A 108c、os-taxonomy 220c、ARL-Next 4c、lh-harness 12c、HelixHarness 17c、harness2 18c、Autopt 43c、Cybermes 3c/2c、better-harness 361c 持平。**RETIRED 零复活**：AP2 169/ACP 138/openclaw-sec 161/HexStrikeAI 122/sia 99 天；openagentontology 11-17 后零 push；HarnessEval-W 静默 87 天（12-06 到线）；CyberStrikeAI 仍 404。**本机面（双 npm prefix 订正）**：12-02 读数取自 /opt/homebrew 副本，PATH 实际解析的 /usr/local 副本 openspec 更旧（1.16.0）——openspec 两副本 1.16.0/2.2.0→**2.3.0**、codex-security（真身 `@openai/codex-security`；裸名是 0.0.2 抢注包）0.11.0→**0.12.1**（门禁同参数 flag 面核验通过）、ocr 两副本→**1.14.8**（主包 optionalDependencies 平台包 `@alibaba-group/ocr-darwin-arm64` 慢网下被静默跳过致主包二进制为损坏占位 SIGKILL，tarball 直装平台包后双副本恢复；该平台包 registry 元数据 404 而 tarball 在位）；rea-agents 7.0.0/ruflo 3.82.0/comet 0.5.8/codex 0.173.0/graphify 0.9.125/gitnexus 1.6.12/DSH 0.2.2-rc.5/Ghidra 12.2 持平；claude-code 本机 2.1.335＝npm latest。备份与回滚命令 `~/.backup/zcode-tools-20261203/`。**swarm-yuan R153**：7 行进位（ocr v1.14.8/openspec v2.3.0/codex-security npm-v0.12.1/impeccable cli-v4.13.1/pi v1.8.0/claude-code v2.1.335/gstack v1.106.5.0）、技能 v2.106.0、security-spec 新增 §2.7 凭据不进命令行参数（gstack #5006，curl 8.7.1 实测）、预算例外第 38 次 624640→628736。**驾驶舱** 0.8.36-studio.1 声明前进、包不重发（整体源码包仍 1.0.24-overlay）。存量告警：FACT_SCRIPT_LOC 10080≠实测 10083（main 同值，warn-only，非本批引入）。
- **2026-12-04 发版批点名复核批注（§一.2 触发，用户令「合入main 清理无用分支，更新并发版（更新hermes agent 及 teams的profile，swarm yuan skills 及其依赖）」；spec `2026-12-04-release-v1.0.25-overlay.md`，swarm-yuan R154）**：本批只复核用户点名的面——基线三树与 swarm-yuan 运行时 22 行（2026-12-04 00:26–00:33 CST），**零移动**：studio v0.8.36（main 领先 4c）／hermes-agent v0.23.6（main 领先 1294c）／zcode 4.0.0（main 同点）均为上游最新发布版，按 tag 口径不追；swarm-yuan R154 22 行 0 移动（探针 13 行漂移为格式假象；gstack 探针 git 通道回空，经 GitHub tags 与 releases 接口复核 tag v1.106.5.0 持平；diagram-design tags 接口第三轮回空，物化不动）。🔴🟡 其余行本批未逐条复测（距 2026-12-03 晚全量复测约 4 小时）。记档：gstack main +1（`3d435525a`，#5028 把模型自动升档改为默认关闭——吸收总账 P116 第 2 件的前提已变）；pi main 比 v1.8.0 多 58c、openspec main 比 v2.2.0 多 19c，走 delta 调研卡通道。agent teams 扩展版本随 L035 吸收批的 profile 内容变化进 v0.23.6-team.2。
- **2026-12-04 发版前补查批注（swarm-yuan R155；spec `2026-12-04-swarm-yuan-r155-runtime-refresh.md`，吸收总账 L036）**：发版核验时复查 swarm-yuan 运行时 22 行（2026-12-04 08:45–09:55 CST），R154 读数后 8 小时内五行移动——gstack **v1.107.0.0**（`3acc02fe3`，12-03T21:05Z 发，19 提交／295 文件；main 比它多 2c）、graphify **0.9.126**、claude-mem **17.2.1**、impeccable **cli-v4.13.2**、claude-code **2.1.336**（本机自动更新同版）；技能进 **v2.107.0**。**裁决计数 1 吸收／0 收缩／6 等效印证／4 记档待定／9 不吸收**（成色 语义1/机制1/效力1）：吸收项＝gstack #5045／#5048 临时文件纪律（`references/security-spec.md` §2.8、六处脚本由 `$$` 拼路径改为 `mktemp`、`tests/test-r118-gate-hardening.sh` 第 17 条断言经变异探针验证）；记档待定进吸收总账 P119–P122。基线三树同批复测持平（hermes-agent releases/latest 仍 v0.23.6，main 领先 1470c 未发版）；pi main 比 v1.8.0 多 319c（R154 记 58c）。同批发现 `team/` 分发副本与宿主已装副本双向漂移（逐文件比对 856 个内容不同），其中 prompt-injection-guard、ccswitch-codex-provider-management、kanban-crash-recovery 三件技能本批改取宿主正文，其余留专门的同步批。
- **2026-12-04 打包前第二次补查批注（swarm-yuan R156；spec `2026-12-04-swarm-yuan-r156-runtime-refresh.md`，吸收总账 L037）**：R155 读数 2 小时 45 分钟后复测 22 行（2026-12-04 11:30–11:50），两行进位——claude-mem 17.2.1→**17.2.2**（npm 2026-12-04T02:44:38Z＝GitHub 标签 v17.2.2，16 提交／86 文件）／codex-cli rust-v0.173.0→**rust-v0.174.0**（release 2026-12-04T02:05:06Z＝npm latest，484 提交）；零移动 18 行、物化 2 行不动。**吸收 0；等效印证 5／记档待定 2／不吸收 27**（成色 0/0/0，默认行为变更：无）：同向五条＝写入围栏坐标先解析符号链接（`vendor/hermes-agent/agent/file_safety.py:75-79,110-117,143-147`）、只读限制跨续接保留（补丁 766）、非交互入口遵守审批（补丁 763、765）、离线档取回即算 sha256、源缺席不猜数（`AGENTS.md:63`）；记档待定进吸收总账 P123（CI 动作钉提交哈希）、P124（第三方包签名验证）。技能进 **v2.107.1**（修订号，先例 v2.100.2）。


## 三、分域总表

### 3.1 hack/安全域（10 条）

| 组件 | 基线（上次调研） | 上游现况（实测） | 判级/差异 | 处置与去向 |
|------|------------------|------------------|-----------|------------|
| REA MCP（rea-agents） | **7.0.0**（12-02 本机升级；11-29 前基线 6.10.1） | **7.0.0**（npm 11-30 发 major；`rea --version` 回读一致；能力盘点见 §4.6） | 🟢 已升级到位（跨 major 7.0） | 11-23 实测本机已 6.10.1=latest；**6.9→6.10 能力差异已盘点（§4.5，同日 N33-2 清偿）**——Evidence rev2 无本仓持久化资产不适用、Ghidra 12.2+JDK25 前提已满足（repo main 领先 npm tag 2500c 属 monorepo 常态，不判级） |
| Ghidra | 12.2（wrapper 实测已绑 `ghidra_12.2_PUBLIC`+JDK25，2026-11-07 订正） | 12.2 持平（releases/latest 仍 Ghidra_12.2_build，11-29 复核；master 676c 为常态开发流，不按 repo commits 判级） | 🟢 已换绑 | 旧记录（12.1.4+temurin-21 待换绑）系台账滞后，§4.2 已订正 |
| HexStrikeAI (0x4m4) | v6.0 源码深读立项（10-22） | 末 push 2026-08-03（12-02 复核静默 121 天，无复活） | 🟢 上游停滞 | RETIRED 2026-10-28（用户显式裁决豁免 85 天线；T1/T2 卡已收口，T3 融合卡 t_58855791 照常跑完） |
| CyberStrikeAI (AIPentest) | v1.8.1（11-23 点名刷新；本仓无镜像，只有两份报告） | **上游仓不可达**（2026-11-29 实测 repos/tags/releases/compare 四接口均 404；12-03 13:51 CST 复测四接口仍 404；11-23 尚可访问 v1.8.1；同名搜索结果均非 fork，AIPentest 组织下无该仓）——疑删除或转私有，原因未知 | ⏸ 跟进暂停（原 🟡／升 🔴 候选挂起，待上游可达后重判） | 11-29：增量跟进与升档候选暂停；11-13 两报告（delta＋T2 深读）结论保留，已落的 evidence-governed-execution v1.1.0 不受影响 |
| Autopt (shiyeshu) | 06c834e（08-18，fixture 已落地 G9） | 43c 持平（12-02 复核零新 push，静默 40 天） | 🟡 delta 已完成 | G9 fixture 复跑全绿 70 passed（独立仿真与上游解耦）；fixture 的 Deputy 硬否决模型与上游有界谏言语义有差异，见 delta §5 |
| Cybermes (Zyrexnn) | v3.5.1（11-13 delta 收口） | v3.5.1 后 main 3c／dev 2c（12-02 复核持平） | 🟢 对齐后微增 | §一.6 立规后观测口径健康；无动作 |
| ARL-Next (owl234) | 移植基线＝上游 v1.3.0（4cd25ee3，2026-09-01；11-29 报告定位），已同步 v1.5.2 的 wih 目录差量 | **v1.5.2**（11-25 发，仍 tag 顶）；v1.5.2...main 4c（12-02 实测；11-29 记 v1.5.1...main 13c） | 🟡 **delta 已完成**（卡 t_07fd0511；报告 `~/.hermes/shared/research/arl-next-delta-20261129/REPORT.md`，190 行） | 必吸收 2 项已同步进 `team/skills/hack-team/wih-secret-hunter/scripts/wih_engine.py`（内置四规则补齐 9ab0d505＋会话恒不信任环境 426eaf49；守门 `team/tests/test_wih_engine_builtin.py` 5 例；默认规则下新旧引擎 300 样本零差异）；可选 2 项：静态 API 接口候选提取已于 11-29 晚落地（用户裁决只做这一项；`scripts/api_extractor.py` 与上游同版原样移植＋引擎接线，规则 `api_endpoint` 默认关闭，`wih-secret-hunter` 1.2.0，守门 `team/tests/test_wih_api_extractor.py` 26 例，含本机端到端「不向候选接口发请求」断言）；同源可达性探测记档待定（会让工具主动发包，未放行） |
| REAP（仓名勘误：实为 `JoasASantos/REA-Prompts`，11-29 订正） | 10-26 快照融合（skill v1.2.0） | main 10-27 后 2c 微增；末 push 2026-11-05，12-02 复核零新 push | 🟢 | 无动作 |
| OpenSecurity (zylc369) | 2.0 源码分析+蓝军报告（10-17）；11-29 delta 调研（卡 t_6308a89e，报告 `~/.hermes/shared/research/opensecurity-delta-20261129/REPORT.md`，182 行） | tag 2.0 不变；2.0...main **200c**（12-02 复核持平；11-23 首次精确 compare；main 末 push 11-13，仓库级 pushed_at 11-28 来自 cybergym 分支） | 🟡 **delta 已完成**（11-29；必吸收新增 0 项） | 基线报告 `~/workspace/research/opensecurity-2.0-20261017/`。**协议层零漂移**：七份融合底本 2.0 与 main 行数逐字一致，已落的 3 个技能／4 个规则节／4 个 SOUL 节无需同步返工，**不要再派同步卡**。窗口性质是平台层工程（TTS 听书 60c、控制台前端 21c、远程节点组网 59c、模型治理 11c、类型门禁 10c、前端构建 9c、文档 27c、仓库管理 3c），`.opencode/{agents,agents-rules,skills,plugins}` 定向差异只有 binary-analysis.md 一个文件 4+/1-。可选 5 项（K1–K5）记档待定。判级口径见 §七.16 |
| RedEvoAgent | arXiv v2（10-23 融合，llm-redteam v1.7.0）；**配套仓名已登记＝`yechao-zhang/red-team-agent-skills`**（10-23 融合裁定 §一 在档，12-03 补登记） | arXiv 仍 v2 无 v3（12-03 复测 abs 页：v1 08-27、v2 09-06）；配套仓零 push 零 tag 零 release（12-03 复测 pushed_at=2026-01-24，11-23「main 零 push」维持） | 🟢 已完结 | 融合产物 v1.7.0 在位，无增量 |

### 3.2 Harness/Agent 运行时域（15 条）

| 组件 | 基线 | 上游现况 | 判级/差异 | 处置 |
|------|------|----------|-----------|------|
| semantica (semantica-agi) | v0.7.0 / 2a9afec（09-23 源码分析） | v0.7.0 未发版（GitHub release 与 PyPI 均 0.7.0），main **290c**（12-02 复核持平；末 push 11-28） | 🔴 大增量；本机有 semantica-runtime 常驻技能 | 最优先增量卡（运行时组件，过期风险实存）；10-28 delta 已收口，增量趋缓观察 |
| OpenExecutive (ForeactLabs，旧名 SenteLabsAI 重定向) | **main@85e2fd78**（11-29 delta 收口，卡 t_7a377538，报告头 e22e9b23；v0.8.0＝d1ee533a） | **v0.8.1**（12-01 发；v0.8.0...v0.8.1 **81c**、v0.8.1...main 19→**57c**（12-03 实测）；11-29 报告头 85e2fd78...main **99c**＝42c 到 v0.8.1＋57c，v0.8.0...85e2fd78 的 39c 属 11-29 已读段）；v0.8.1 release notes 无 BREAKING 节（与 v0.8.0 形态不同） | 🟡 delta 已完成（卡 t_b735004b，2026-12-03 收口；报告 `~/.hermes/shared/research/openexec-delta-20261203/REPORT.md` 410 行，四件核验通过——42/57/99 三段 compare 复跑精确，报告落盘后 main +1（21d2356916 UI 免责文案）不入窗口） | 11-22 报告必吸收 M1–M4 已由吸收卡 t_474098c7 落在宿主，五项产物在位；11-29 轮必吸收 4 项落仓内正本：`ccswitch-codex-provider-management` v1.1.0（凭证卫生判据六条）、`claim-check` v1.3.0（第 5 层：消息动词族、挂卡不等于已发出、催办三分支）、`worker-completion-independence-verification` v1.12.0（回看评级）、`cybernetics-dual-lens` v1.5.0（判例节四：理由分级）。**本轮（12-03 delta）必吸收 5 项落仓内正本**：M1'' 读后放行判据→`prompt-injection-guard` 1.5.0 新增 §11；M2'' 敏感数据卫生四条→`ccswitch-codex-provider-management` 1.2.0；M3'' 唯一裁决点执行判据六条→`cybernetics-dual-lens` 1.6.0 判例节五＋`decision-tiers.yaml` v1.3 reason_strength_ordering 并列注记（tie_note；platform 域提案卡 t_24608696 原已 done，本轮为同节加法注记）；M4'' 失败留痕与在途对账→`kanban-crash-recovery` 1.2.0「在途对账三步」＋`kanban-worker-crash-triage-orch` 补「已结束≠已成功」；M5'' 盘点以目标树为准三查→`delta-research-dispatch` 1.2.0 Pitfalls。判定题：11-29 报告两处「加删对」结论被事实推翻（#1027 随 v0.8.1 notes 登出但树里没有；#1102 又原样取回）——盘点规则改以目标树为准三查（已随 M5'' 落地）。可选 7 项（含 O7'' 新依赖发布冷却 5 天，与「刷新到最新版」口径相抵，待用户裁决）、不吸收 5 组记吸收总账 L035 表二。基线勘误一条：「渐进放权」的判定要修正——提议加人点选的放行早已存在（go_on_its_own.py）并已吸收本侧，「无人点选的自动转自主」上游仍不存在 |
| mattpocock/skills | v1.3.2（R143 镜像刷新基线） | v1.3.2 仍 tag 顶；v1.3.2...main 25→**27c**（12-03 实测） | 🟡 微增（无新 tag，镜像跟 tag 纪律不动） | **镜像跟 tag 纪律**——物化基线=v1.3.2 不动，等 v1.3.3+ 整刷 |
| addyosmani/agent-skills | 0.6.18＝e997ac5b（11-29 delta 收口，报告 `~/.hermes/shared/research/addyosmani-agent-skills-delta-20261129/REPORT.md`，208 行） | **0.6.19**（12-03T05:46Z 发，`57d90c8b`＝main 头；0.6.17...main **91c**＝56 直提+35 merge，0.6.17..0.6.18 39c＋0.6.18..0.6.19 52c，PR 39 个；零新技能零破窗 26→26，最大结构变更是单技能安装自包含 #670） | 🟡 **delta 已完成**（11-29 卡 t_ffc87059 必吸收 2 项已闭环；12-03 新触发线卡 t_0147bf49 收口：报告 `~/.hermes/shared/research/addyosmani-agent-skills-delta-20261203/REPORT.md` 224 行，四件核验通过——91c/52c/tip 三数复跑零漂移） | 必吸收 2 项：仓内正本三处已落（security-tool-acceptance-testing 1.3.0（报告形态门；后与宿主 v1.3.0/v1.4.0 增量合并改配方八，正本 1.5.0）／cot-leakage-audit 1.0.1／fleet-artifact-sync 1.1.0），宿主侧三处吸收卡 t_d70ec25a 已落地并经独立验收（skill-packaging 1.1.0／shared-charter-propagation 1.1.0／soul-charter-propagation 1.1.0）。**本轮（12-03 delta）必吸收 1 项（gap 实证）**：description（路由面）变更须配触发正负例回归（上游 #620/#823 样板：改动→触发评测→负例不误触→留证）→宿主 `skill-frontmatter-batch-editing` 1.1.0 新增第七节（该技能仓内无副本，宿主即正本）。可选 4 项（shallow 边界守卫／失败态留证／agent-first CLI 判据／校验器报错带修法）、不吸收 6 组记吸收总账 L035 表二；对本侧已吸收 N1/O1-O3 全部为印证或无害演进、无推翻；「单技能安装自包含」原则注记本行。下次触发＝tag 顶超过 0.6.19 或 0.6.19...main 多于 20 提交；后续轮解读 diff 须先扣除 references/shared/ 生成副本面 |
| DSH (@deepseek-ai/dsh) | 0.2.2-rc.5（11-23 本机对齐） | latest=next=**0.2.2-rc.5**；alpha=0.2.3-alpha.3（不追；12-02 复核持平） | 🟢 已对齐 latest | 11-23 实测 `dsh --version`=0.2.2-rc.5 与 npm dist-tags 一致；正确仓=deepseek-ai/deepseek-harness（repo-wide compare 不作 CLI 判级口径） |
| better-harness (QoderAI) | 0.6.4 深读（10 月初） | v0.7.0-alpha2 仍 tag 顶；v0.6.4...main **361c**（12-02 复核持平） | 🔴 大增量（11-09 用户裁决升档） | 观察线（无本机依赖，不派吸收卡） |
| pi-harness (earendil-works/pi) | **main@窗口末**（基线 v1.5.0，R143 登记）；11-29 delta 调研（卡 t_ae1b1429，报告 `~/.hermes/shared/research/pi-harness-delta-20261129/REPORT.md`，198 行） | tag 顶 **v1.8.0**（12-03T12:41Z 发，`867444aa6`；v1.8.0 后 main 仍高速推进：v1.7.0...main 1249→**1369c**（12-03 20:38 实测）、报告钉 e992b7fa3@12:42Z 窗口 **1370c**、复跑时已 +43（tip 9f9eb42d97）；swarm-yuan 注册表随 R153 进位 v1.8.0） | 🟡 delta 已完成（卡 t_f8ca77cf，2026-12-03 收口；报告 `~/.hermes/shared/research/pi-harness-delta-20261203/REPORT.md` 486 行，四件核验通过——v1.7.0..e992b7fa3＝1370c 在报告自带克隆内 `rev-list --count` 精确复现；子代理收尾逐锚自检被配额窗口打断，编排会话当晚机械补齐全量逐锚复核（五报告 303 锚点全部行界内 0 失败），落地面锚点逐个在位：必吸收①「并集为空返回无答案」rules.ts:488-494、②links.ts:1-6 record-then-check 注释原文、④RecoveryBudget.cs 头注、⑤sign-ins.ts symbol 不可枚举标记逐个在位） | 实质增量是新增 apps/ 整树（p2 移动原型、p2-mac、p3 一人一 Pi 的 server＋每会话一 worker），文件数 2949→5244。11-29 轮必吸收 3 项落仓内正本：`_shared/02-org-orchestration/permission-semantics.md`（新文件：权限语义并集减全域扣减）、`_shared/defensive-patterns.md`（新文件：会话恢复不得提权）、`kanban-crash-recovery` 1.1.0（归档不变量与恢复不自动续跑）。**本轮（12-03 delta）必吸收 5 项落仓内正本**：①权限语义补三条（默认拒绝／类级扣减压过成员授权／判定与写入同一决定，语义三条→六条＋用例四-六）→permission-semantics.md；②吊销必须关掉在途链路（record-then-check 对 delete-then-close 不留窗口；无登录名链路直接拒绝）→defensive-patterns.md 新增第二节；③归档覆盖全部派生行、不可见由读取层定义＋唤起先过准入、④链路失联按崩溃处理＋恢复预算由卡持有按原因计数→kanban-crash-recovery 1.3.0 第 4-7 条；⑤会话恢复不得提权补三条（身份只来自认证通道／身份标记不可经复制获得／恢复不另起身份不重置预算）→defensive-patterns.md。可选项⑧崩溃后不自动重启与⑨owner 不豁免属政策选项待用户裁决，其余可选 10 项、不吸收 7 项记吸收总账 L035 表二；p3/p4 整体架构与 Chord v2 不移植维持（13 条 Breaking/发布周期）。语义 6 的本侧执行层现状未核查（挂核查卡）。邀请链接五件套派 k12edu 卡 t_1fd54a71（N2） |
| LongHorizon-Harness (lh-harness) | v0.1.8（PyPI 11-23 基线进位） | PyPI 0.1.8 持平；v0.1.8...main 11→**12c**（12-02 实测；仓名正名 `AMAP-ML/LongHorizon-Harness`，末 push 11-11） | 🟡 tag 后微增 | 无动作 |
| HarnessEval-W (MirroS-Lab) | 深读+蓝军复核 | 末 push 09-07（12-02 静默 86 天，临线） | 🟢 观察至 2026-12-06（4 天后到线零 push 即转 RETIRED） | 到线零 push 即按 §一.3 转 RETIRED |
| Startlux-Decision (laya 线) | v1.1 模型+影子评测（10-17/19） | laya v0.4.15；主仓 v1.1.0 后 21c（11-29 实测，末 push 11-27；决策退役不改判） | 🟢 已裁决退役（slux 关停，决策线非静默原因），仅留评测判例 | 无动作 |
| HelixHarness (didi) | 2026-10-29 开源 1.0.0（单提交 ad6c1bff） | ad6c1bff...main 17c（12-02 复核持平，末 push 11-27） | 🟡 微增 | 五项机制已吸收（spec 内容收据、四层上下文读取计量、F2P/P2P 校准合同、隐藏断言与澄清冻结、命令式验收）；见 `2026-10-30-helixharness-absorption.md` |
| google-research/harness2 | 2026-10-31 首次调研（v0 免论文 2610.14224） | 基线 1cfe254 后 18c（12-02 复核持平） | 🟡 微增 | Propose–Probe–Compose＋八面组件＝本仓改进台同源上游；其同任务行为对比编排记入 R2 参考（报告 §三） |
| microsoft/SkillOpt | 2026-10-31 首次调研（v0.2.0，论文 2605.23904）；11-29 delta 调研（卡 t_9932ff6a，报告 `~/.hermes/shared/research/skillopt-delta-20261129/REPORT.md`，689 行） | v0.2.0...main 456→**459c**（12-02 实测；无新 tag） | 🟡 **delta 已完成**（11-29；必吸收 6 项：3 项机制级已落 RSI 改进计划第七节作外部锚，3 项小件 1 落 2 记档） | 技能文档=可训练状态＋验证集严格门＋夜间 Sleep 演化（窗口内 Sleep 子系统 209c，占 46%，模块 26→37）；文本学习率对应本仓编辑预算。**采纳面不是全自动**：v0.2.0 起 `auto_adopt` 默认 False，先暂存再显式采纳，全自动的只是核心训练环（§七.17）。星标 18.8k→19358。可选 7 项、不吸收 5 类记档待定 |
| hexo-ai/sia | 2026-10-31 首次调研 | v0.6.0 后 1c；末 push 08-26（12-02 复核静默 98 天，零新 push） | 🟢 RETIRED（12-02 复核未复活） | 调研档案保留，停上游跟进 |
| ZHangZHengEric/Sage | v2.2.0（11-29 delta 收口，报告 `~/.hermes/shared/research/sage-delta-20261129/REPORT.md`，174 行） | tag 顶 **v2.2.0**（11-13 发）；v2.2.0...main 65→**95c**（12-03 实测；11-29 报告头 33c48de502 后 +30c，主线换轨到 memory 插件与按需工具发现） | 🟡 delta 已完成（卡 t_61b3aaa8，2026-12-03 收口；报告 `~/.hermes/shared/research/sage-delta-20261203/REPORT.md` 368 行，四件核验通过——30c/95c 复跑精确，报告落盘后 main +1（d9d7138c5f 工作区轮询守卫修复）不入窗口） | 必吸收 4 项为设计参照（已存档评测产物的离线复现检查／事务性文件替换门／批量审批的等价条件／增量 Run 恢复与预算化历史读取），锚进规格 2026-10-31-rsi-improvement-plan 的 R2／R7／R11／R12 行；综述底稿 survey-rsi-reviews.md 没有 Sage 小节，Sage 的基线实在该规格 R2/R6/R7 与 docs/reports/2026-10-31-rsi-frontier-survey.md 第 32、98 行。**本轮（12-03 delta）必吸收 4 项（均源码级＋上游测试断言）**：写入回执对账、来源发布边界、证据引用校验、恢复检查点保留规则，锚进同规格新增「八、Sage 12-03 增量外部锚回填」（影响 R7/R11/R12，SPEC_REBIND 重绑，R1-R12 设计不变）；记忆线有 15 个新测试文件约 2,430 行断言支撑，工具发现线只有合成目录基准不作吸收依据。可选 5 项、不吸收 9 项记吸收总账 L035 表二；RSI 引擎 13 文件与「候选不激活」边界窗口内 blob 级零触碰 |

### 3.3 Agent 编排/多智能体域（4 条，survey 型引用）

| 组件 | 基线 | 上游现况 | 判级 | 处置 |
|------|------|----------|------|------|
| AgentENV (kvcache-ai) | 架构综述 | tag 顶 **v0.2.6**（12-02 复核持平） | 🟡 论文型，无本机依赖 | 观察线，不派卡 |
| Dream-RSI / ModularRSI / Qwen-Planner / MobileWorld | 微信文+论文机制调研（10-23 证据矩阵） | Qwen-Planner（Tongyi-MAI/Qwen-Planner-Agent）零新增（末 push 09-26）；ModularRSI（IQuestLab/ModularRSI）末 push 10-19 零新增；Dream-RSI 正主已锚定（12-03）：论文/项目页仓 `zhengkid/Dream-RSI`（pushed_at=10-23，星 1658）＋**代码正主 `google-research/dream-rsi`**（2026-10-06 开源，末 push 10-08，3 提交零 tag；zhengkid README Release plan 指向该仓）；arXiv 2609.14858 已出 v2（10-06，09-23 机制报告时点只有 v1）；MobileWorld（Tongyi-MAI/MobileWorld）10-23 后 11c（12-02 复核持平，末 push 11-25） | 🟢 机制结论不随小版本失效（MobileWorld 微增记档） | 无动作 |
| Graph-Engineering 综述 (DEEP-JLU) | a2de779（09-08 融合） | 仓名已锚定 `DEEP-JLU/Awesome-Graph-Engineering`；a2de779...main compare 仍 404（疑历史重写），main 09-09 后 15c（12-02 复核持平，末 push 11-20） | 🟡 活跃微增（原始增量未知不猜数） | 精确增量留待下轮重锚基线 |
| commerce-agents (anthropics) | 09-04 源码分析 | main 09-05 后 0 commits（12-02 复核；pushed_at 11-24 非 main） | 🟢 零增量 | 无动作 |

### 3.4 支付协议域（4 条，aipay 系列 08-25）

| 组件 | 基线 | 上游现况 | 判级 | 处置 |
|------|------|----------|------|------|
| x402 (x402-foundation) | e35bf884（11-22 delta 报告头） | npm @x402/core 2.32.0→**2.33.0**（12-01 发）／PyPI 2.29.0→**2.30.0**（12-02 上传；同一发版提交 60d769393d，12-03 复测）；报告头后 main **75c**（12-02/12-03 两次实测一致；窗口内无新安全公告、builder-code 为新主题） | 🟡 delta 已完成（卡 t_67a65379，2026-12-03 收口；报告 `~/.hermes/shared/research/x402-delta-20261203/REPORT.md` 497 行，四件核验通过——80c 复跑零漂移，tip 870953dbb 与报告一致） | STANDARDS-MATRIX 4 处刷新（含 auth-capture 第四 scheme 漏盘实缺口）；pay 域网关按需跟；矩阵现行落点=宿主 `~/.hermes/shared/domain-knowledge/pay/agentpay/STANDARDS-MATRIX.md`（11-22 轮必吸收已由卡 t_7d38c883 落入）。**本轮（12-03 delta）必吸收 B1–B5 落宿主矩阵**：S1 版本注记（npm/go v2.33.0＋py 2.30.0，主干另有 6c 未发版含 withdraw-pending 通道漏 claim 修复）；scheme 条款修订续（EVM channelState 由回执事件推导、SVM 新增 closed 通道态，重评触发追加「运营 SVM exact facilitator」）；资产覆盖 EVM 默认 42→43 发版态／主干 46；builder-code 扩展注记（存档观察不吸收）；**新增 exact 多收款方拆分条款行——客户端同意要求已降级（协议与官方 SDK 不再替客户端把关），集群接入须付款前钩子逐腿校验，判级缺口待门禁**；安全公告行门禁上调 2.33.0/2.30.0/v2.33.0 并记未发版缺口与 legacy v1 参数化路由绕过未发版（npm latest 仍 1.2.0，不作依赖候选）；变更日志一条。spec core 冻结延续（窗口 0c，Version History 仍 v2.0）。exact 拆分是否登记 EVENTS 并出 48h 评估（破「三轮只进矩阵」先例）待用户裁决；可选 6 项、不吸收 7 项记吸收总账 L035 表二 |
| A2A (a2aproject) | 同上 | 稳定 v1.0.1；tag 面仍 v1.1.0-rc（12-02 实测）；v1.0.1 累计 103→**108c**（12-02 实测；按稳定/RC 口径判黄不变） | 🟡 1.1 进 rc，稳定版仍 1.0.1 | pay 域按需；rc 破坏面未读，不提前升级 |
| AP2 (google-agentic-commerce) | 同上 | v0.2.0，末 push 06-17（12-02 静默 168 天） | 🟢 RETIRED（12-02 复核未复活） | 调研档案保留，停上游跟进 |
| ACP (agentic-commerce-protocol) | 同上 | 末 push 07-18（12-02 静默 137 天） | 🟢 RETIRED（12-02 复核未复活） | 同上 |

### 3.5 知识工程/本体域（3 条）

| 组件 | 基线 | 上游现况 | 判级 | 处置 |
|------|------|----------|------|------|
| FIBO (edmcouncil) | fibo-01..03 系列深读 | master_2026Q3...master 3c（12-02 复核持平） | 🟢 标准本体稳定 | 无动作 |
| openagentontology (CWNApps) | v0.2.0 复刻报告（p1-2a） | **复活（11-23 实测）**：11-17 push 1c（纯文档 CLAUDE.md）；v0.2.0...main 8c（12-02 复核零新 push） | 🟢 退出 RETIRED 回复活观察 | 复活条款触发回观察名单；后续增量按新增量重判级 |
| os-taxonomy | **main@32ac0219**（11-29 吸收卡 t_d4effed4 刷新；本机 5 个随附数据文件 sha256 与上游 manifest 逐条一致，编排侧独立验收） | 公开仓 **withmarbleapp/os-taxonomy**；fc060c46...main 215→**220c**（12-02 实测）：微话题 1,590→1,845、前置依赖 3,221→3,895、家长摘要 183→177、课标 7→21 套、学科 8→12；新增教学研究层 1,842 条；退役 72 个数学话题 ID | 🟡 **delta 已完成、必吸收已落地**（卡 t_1febe051；基线报告在外置盘，worker 沙箱读不了，按卡内兜底条款改以台账行与本机数据面为基线） | 必吸收 7 项＝k12edu 技能 `os-taxonomy-navigator` 数据面刷新，已由卡 t_d4effed4 完成并通过编排侧独立验收（1,845 话题／3,895 条边／177 条摘要／1,842 条教学研究；新增 `research` 子命令；全边无环；k12edu 面 1212 个 md 文件里没有 `os-taxonomy:` 锚点，也没有裸话题 ID 引用，迁移核对为空集）；课标对照两个文件按「不随附」决策未带；教学研究是 agent 撰写、未经实证的提案，输出不得升格为「经验证教学法」 |

### 3.6 工具链域（5 条，本机部署组件）

| 组件 | 基线 | 上游现况 | 判级 | 处置 |
|------|------|----------|------|------|
| ATT&CK（方法论坐标系） | v20.1（11-09 技能面已刷） | v20.1 仍最新（`mitre-attack/attack-stix-data` tag 顶 v20.1，12-02 复核持平） | 🟢 已落地 | 技能面已引 v20.1（差异见 §4.3） |
| DeepInfer | 5537415（10-25 快照；11-29 delta 收口，报告 `~/.hermes/shared/research/deepinfer-delta-20261129/REPORT.md`，203 行；VERDICT.md 已落基线目录） | main +1c；**集成分支 nv-dev 29c**（12-02 复核持平；末 push 11-19） | 🟡 **delta 已完成**（卡 t_343d7f92；「调研未收口」欠账清偿） | 必吸收 5 项已于 11-29 晚补进归档技能副本 `deepseek-production-inference`（v1.1.0）。两个落点技能属 11-21 全队「技能清单收敛」治理的归档区，经 skill-recall 按需查阅，不恢复（恢复与否是治理裁决，不随本批做）。改前备份在 `~/.hermes/shared/research/20261026-deepseek-infer-recipe/backup-deepseek-production-inference-pre-20261129/` |
| deepseek-recipe | 935817c（10-20 快照） | origin/main=935817c（identical，12-02 复核；仓名 `deepseek-ai/deepseek-recipe`） | 🟢 快照新鲜 | 同上 |
| openclaw-sec-skills (Batman0506) | 概念引用 | 末 push 06-25（12-02 静默 160 天） | 🟢 RETIRED（12-02 复核未复活） | 档案保留 |
| Sonic Harness（蛙池） | 机制分析 S1-S12（10-22） | 无公开 repo（闭源产品） | 🟢 机制层已吸收 | 完结 |

## 四、已部署组件能力差异明细

### 4.1 REA 6.4.0 → 6.8.0（跨 6.5/6.6/6.7）

新能力：① Agent Environments（6.8 主打）——从网络捕获/浏览器场景/一句 prompt 构建本地 agent 环境，`environment-serve` 流式 HTTP 服务+证据门控写，逆向回放重验基建；② 新格式面——GPU 代码对象（CUDA/HIP）、Erlang BEAM、Python pyc、Unity IL2CPP（v24/27）、Godot PCK、PyInstaller、Node SEA、devicetree、DOL、PE Authenticode/TLS callbacks、ELF notes、内核模块元数据；③ 原生调查增强——跨 build 函数匹配、伪代码导出、objdump 按符号选段、库存分页；④ 恢复控制——各面 deadline 可调、MCP 启动预算、regex worker heap 上限；⑤ `--format jsonl` 行式导出。

breaking changes（已核对本机面）：`analyze_function` 默认 retained summary（完整档案需 `detail:"complete"`）；MCP input schema 默认 compact（完整版需 `REA_MCP_INPUT_SCHEMA_PROFILE=full`）；Node 前提 ^22.23.4/^24.22.1/>=26.12.1（本机 v24.22.1 ✅）；Browser storage 新旧捕获不能互比。

本机验证（10-27）：`rea --version`=6.8.0；`environment-serve`/`inspect-erlang-beam`/`inspect-gpu-code-objects`/`inspect-il2cpp-metadata` --help 在位；4 profile mcp_servers.rea.enabled=true，wrapper 引用不变。10-31 复测 npm `rea-agents` 仍 6.8.0。

### 4.2 Ghidra 12.1.4 → 12.2（已完成换绑，2026-11-07 台账订正）

发布 10-22，项目数据全兼容。硬前提 JDK 25（本机 jdk-25.jdk 已在位，仅 wrapper JAVA_HOME=temurin-21 未换绑）。Server/BSim TLS 强制化（单机分析面不受影响）。升级动作 = 下载 12.2 + wrapper 换绑 jdk-25 + `rea doctor` 复验；REA 6.8 CHANGELOG 未见 Ghidra 12.2 门槛条目，兼容性以 REA 上游支持矩阵为准。10-31 复核：本机 wrapper 仍指 `ghidra_12.1.4_PUBLIC` + `temurin-21`，未动。**2026-11-07 实测订正：`~/lab/tools/rea-mcp-wrapper.sh` 已 `GHIDRA_INSTALL_DIR=ghidra_12.2_PUBLIC` + `JAVA_HOME=jdk-25.jdk`，与 12.2 最新 release revision 8ca9077 一致，本节缺口关闭。**

### 4.3 ATT&CK v19.2 → v20.0

战术面 15 持平。技术 697→706，+9/−0 全 AI 类：Direct Prompt Injection、Indirect Prompt Injection、AI Result Poisoning、AI-Enabled Exfiltration、Impair Autonomous Defenses、Anti-Automation Evasion、Avoid CAPTCHA、Automate CAPTCHA Completion、Steal Application Specific Passwords。落点：`team/skills/devops/security-tool-landscape-tracking/SKILL.md` 已刷，llm-redteam 坐标系从此引 v20.0。

### 4.4 REA 6.8.0 → 6.9.0（2026-11-12 发布，本机已 6.9.0）

发布主题（官方 release notes，tag `rea-agents-6.9.0`，日期 2026-11-11）：

1. **桌面任务/环境大版**：build computer（可复用构建机）内捕获/导出/见证桌面任务；SHA-256 钉版 AppImage/上游归档安装桌面应用；一捕获多任务；seed/end 检查点选择＋seed 文档启动打开；ReFS 卷支持（与 NTFS 同保 ACL/文件身份/快照/清理检查）。
2. **新格式面**：.NET 单文件/Bun standalone/Deno compile 可执行的盘点与提取；UnityFS/Godot 3 PCK/微信小程序包/Zstandard ZIP 成员/经典 iNES；Intel HEX/Motorola S-record/U-Boot uImage/FIT/ESP flash/UF2/DfuSe 固件区段（保留容器声明）；NTFS MFT 记录＋USN journal 离线盘点；V8 code-cache 头与字节模式（不执行缓存，报 Electron cachedData 边界）；OpenAPI 操作/GraphQL SDL 离线清单＋与 HAR 观察比对；Windows Shell Link；Python 3.14/3.15 pyc 头识别。
3. **调查增强**：Playwright v10 trace Evidence 导入＋离线验证浏览器场景；R8 mappings 应用＋Android manifest 组件声明＋JNI 静态候选＋外部 DEX 调用者追踪；ELF/PE/Mach-O 加固报告＋Mach-O 分片加密＋unwind 表恢复函数区间；Linux core-dump 进程/映射 notes＋内核版本配置；LLDB 源坐标；Ghidra 项目经验证副本复用＋跨会话 checkpoint；Kuna/目录反编译独立重试。
4. **Evidence/分页/预算**：保留观察全面分页（native/引用/feature 追踪/批量反编译摘要）；Evidence 记录按需读取＋缺失链发现；资源预算失败可操作化（CLI/MCP 全域）＋每调用限额从操作快照读取。
5. **CLI/MCP 面**：guided workflows＋已装指南搜索；MCP 工具族选择＋compact 输出 schema；插件安装（Claude Code/Codex 自包含＋Cursor Marketplace＋CodeBuddy/LM Studio/Cline 注册）；Windows P0 DOS MZ＋RISC-V ilp32 admission。

本机核验（11-13）：`rea --version`=6.9.0、`npm ls -g rea-agents`=6.9.0（双通道一致；台账旧记 6.8.0 系滞后）。wrapper（`~/lab/tools/rea-mcp-wrapper.sh`）GHIDRA 12.2＋JDK25 绑定不变。6.8→6.9 无 breaking 前提变化（Node 前提同 6.8 口径）。

### 4.5 REA 6.9.0 → 6.10.1（2026-11-20 发布，N33-2 盘点）

发布主题（官方 release notes，tag `rea-agents-6.10.0/6.10.1`）：

1. **UEFI 三件离线工具**：firmware volumes/files/AMI NVRAM 的盘点与提取（`extract-uefi-firmware` 等 CLI＋MCP 面）。
2. **新格式面**：Android boot images/OTA payloads、NES 2.0 容器、Maven POM/Gradle module-metadata/NuGet .nupkg 元数据（`inspect-maven-gradle-metadata`/`inspect-nuget-nupkg`）。
3. **Evidence revision 2（大 breaking）**：file/process/debugger/browser 观测显式 subject 身份体系——`evidence_format: 2` 必填；`subject.identity` 取代 `subject.digest/format/architecture`（文件身份用 sha256）；Identity 参与 Evidence IDs → **旧观测/捆绑/快照必须用 6.10 重建**（重导出不更新身份），跨版本 `compare_artifacts` 前须重建 6.7-era artifact summaries；process captures 须 `manifest.root_process`；Rizin/GDB 会话身份 `{kind:"session",...}`；Ghidra/Hopper profiles 改 `analysis_profile.parameters.producer`；浏览器/PCAP/Android/native 各面 schema 收紧（Recreate 长尾清单见原 notes）。
4. **Ghidra 12.2 lane 扩展**：DOS COM（线性 `0x100` load_address）＋RISC-V/MIPS32/PowerPC64 ELF 目标；前提=受支持 12.x build（≥12.2）＋该 build 声明范围 JDK（验证版 12.2=JDK≥25）。
5. **IDA attached 注册收紧**：须显式 `"protocol":"native"`＋native 插件端点；legacy 1.4 proxy 注册须迁移。
6. 6.10.1 patch：kuna serial job count 常量修复（#12735）。

本机核验（2026-11-23）：`rea --version`=6.10.1；新面 --help 实测在位（extract-uefi-firmware/inspect-maven-gradle-metadata/inspect-nuget-nupkg/inspect-android-* 族）；wrapper `GHIDRA 12.2＋JDK25` 绑定不变且恰好满足 6.10 的 Ghidra 前提（无需动作）。

**对本仓影响判定**：本仓对 REA 为实时调用型消费、无持久化 Evidence 资产——Evidence rev2 的「重建义务」不适用；Node 前提未见变化（沿用 6.8 口径 v24.22.1 ✓）。无迁移动作。


### 4.6 REA 6.10.1 → 7.0.0（2026-11-30 发布 major，12-02 本机升级）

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

**对本仓影响判定**：本仓对 REA 为实时调用型消费、无持久化 Evidence 资产——3 条 breaking 均不改接线（wrapper/profiles 不动），只改调用语义：需要完整结果的分析须显式 `detail:"complete"`，超预算结果默认留私有缓存面（合规视角属本机临时目录，不外发）。无迁移动作；6.10 的 Evidence rev2「重建义务」判定延续（§4.5）。

## 五、欠账与缺口登记

| 项 | 状态 | 去向 |
|----|------|------|
| hermes-studio 0.7.39 → v0.8.0 升级 | ✅ 已完成（2026-10-31 升级批） | spec `2026-10-31-studio-v080-upgrade.md`：pristine 换血＋44 失败件重生成（150/517 退役归档、266/197/528/623 迁位）＋esp32→mcu 品牌迁移；全量重放零失败 |
| zcode 上游 main v3.17.1 线同步 | ✅ 已完成（2026-10-31 同步批） | spec `2026-10-31-zcode-3171-sync.md`：pristine 换血＋8 补丁全重放（002/006 重生成）；引擎构建绿 |
| DeepInfer / deepseek-recipe 调研未收口（无 VERDICT） | ✅ 已清偿（2026-11-29，卡 t_343d7f92） | `~/.hermes/shared/research/20261026-deepseek-infer-recipe/VERDICT.md` |
| Ghidra 12.2 升级（JDK 25 换绑） | ✅ 已完成（2026-11-07 实测订正） | wrapper 已绑 12.2+jdk-25（此前某轮已完成，台账 10-31 记录滞后）；12.2=上游最新 |
| REAP 上游高频更新无自动同步 | 已知（10-26 登记） | 低优先；11-07 实测 11-05 有新 push（快照后漂移待比对），机制面无增量 |
| openagentontology 临线 | ✅ RETIRED 已执行（2026-11-07）；**2026-11-23 复活回观察**（11-17 push 1c 纯文档触发复活条款，§3.5 行同批改 🟢） | §3.5 行同批转复活观察；ATT&CK v20.1 企业域 STIX-diff 零差量（15/706 全同）同批入 security-tool-landscape-tracking 技能注记 |
| HexStrikeAI 退役触发 | 已执行（2026-10-28） | T1/T2 done，本表已改 RETIRED；T3 融合卡照常收口；用户显式裁决豁免 85 天线（§一.3 的 90 天规则在个案上由用户裁决） |
| 组件台账计数无自动化守门 | 新增（2026-10-31） | 本轮修复 36/35/6-8-18 三套口径矛盾后，仍无测试解析台账行数；建议下轮加一个机械核对（§三行数=§二合计=§七.3 总数） |

## 六、验证锚（重跑可复现）

```bash
# 2026-12-04 发版批点名复核（三树发布版与 main 领先数；swarm-yuan 22 行查新见 skills/swarm-yuan/docs/research/R154-runtime-refresh.md）
gh api repos/EKKOLearnAI/ekko-studio/releases/latest --jq .tag_name                               # v0.8.36（持平）
gh api repos/EKKOLearnAI/ekko-studio/compare/v0.8.36...main --jq .ahead_by                       # 4
gh api repos/NousResearch/hermes-agent/releases/latest --jq .tag_name                             # v0.23.6（持平）
gh api repos/NousResearch/hermes-agent/compare/v0.23.6...main --jq .ahead_by                     # 1294
gh api repos/zai-org/zcode/releases/latest --jq .tag_name                                         # v4.0.0（持平，main 同点）
gh api repos/garrytan/gstack/tags --jq '.[0].name'                                                # v1.106.5.0（持平；#5028 只在 main）
bash skills/swarm-yuan/scripts/upstream-probe.sh --json                                           # 22 行 0 移动（13 行 drift 为格式假象）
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
```

```bash
# 2026-11-13 点名刷新（全部 gh api）
gh api repos/EKKOLearnAI/ekko-studio/releases/latest --jq '{tag_name,published_at}'     # v0.8.21 / 2026-11-11
gh api "repos/EKKOLearnAI/ekko-studio/compare/v0.8.20...v0.8.21" --jq '{ahead_by}'      # 3（72 files）
gh api repos/NousResearch/hermes-agent/releases/latest --jq '.tag_name'                 # v0.23.1（持平）
git -C upstream/zcode fetch origin && git -C upstream/zcode rev-parse --short origin/main  # fec97590（v3.18.2）
gh api repos/semantica-agi/semantica/compare/v0.7.0...main --jq '.ahead_by'              # 255
gh api repos/SenteLabsAI/OpenExecutive/releases/latest --jq '.tag_name'                  # v0.7.3
gh api repos/SenteLabsAI/OpenExecutive/compare/v0.7.0...v0.7.3 --jq '.ahead_by'          # 80
gh api repos/mattpocock/skills/compare/v1.3.2...main --jq '.ahead_by'                    # 5
gh api repos/Zyrexnn/Cybermes/compare/v3.5.0...main --jq '.ahead_by'                     # 71（含集成分支合入；只对 main 曾误判 identical，见 §一.6）
gh api repos/AIPentest/CyberStrikeAI/releases/latest --jq '{tag_name,published_at}'      # v1.8.0 / 2026-11-13
gh api "repos/AIPentest/CyberStrikeAI/compare/v1.7.24...v1.8.0" --jq '.ahead_by'         # 71
gh api repos/QoderAI/better-harness/compare/v0.6.4...main --jq '.ahead_by'               # 361
gh api repos/earendil-works/pi/tags --jq '.[0].name'                                     # v1.5.2
npm view rea-agents version                                                              # 6.9.0；本机 rea --version 同点
# 本机面：rea --version=6.9.0；vendor/hermes-studio/packages/desktop/package.json version=0.8.21（pristine）；vendor/zcode/package.json=3.18.2
```

```bash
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
```

```bash
# 2026-11-23 ZCode 4.0.0 同步批（上游缓存仓／本机两通道）
git -C upstream/zcode rev-parse --short origin/main                         # a4b44451
git -C upstream/zcode rev-parse --short v4.0.0^{commit}                     # a4b44451（main 与 tag 为同一提交）
git -C upstream/zcode rev-parse --short HEAD                                # a4b44451
plutil -extract CFBundleShortVersionString raw /Applications/ZCode.app/Contents/Info.plist  # 4.0.0（安装版；源码基线与之合一）
npm run catalog-check                                                       # OK：4.0.0，7870 键 / 110 命名空间，与快照一致
# 本机面：vendor/zcode/package.json=4.0.0；vendor/zcode/apps/zcode-cli/package.json=0.18.0（CLI --version）；custom/server/zcode/vendor/rpc pin=@a4b44451
```

```bash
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
```
```bash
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
```
```bash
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
```
## 七、整合勘误

1. 剔除幽灵条目：原主索引列「AutoPT (Dizzy-K) 148 天 RETIRED」——30 线台账查无此线（唯一 Autopt 是 shiyeshu，🔴 活跃），判定为索引笔误，已删。
2. x402 判级修正：原 v2 §七汇总误归 🟡，行内实为 🔴；10-28 复测 ≥100c 封顶，定 🔴。🔴 5→6 条、🟡 6→5 条。
3. 行数口径（2026-10-31 修正）：本表分域行级机械计数 **41 条**（10+15+4+4+3+5），其中 §3.2 由 9 改 11（原 9 是标题笔误，实际 10 行，加 HelixHarness 后 11）；§二判级合计 3🔴+10🟡+24🟢=37；此前「35 条」「36 条」「6/8/18」「3/10/23」口径作废。
5. 补漏（2026-10-28 用户质询后机械对账发现）：整合时漏落 OpenSecurity(zylc369) 与 RedEvoAgent 两行，已补回 §3.1——两线均 🟢 完结，无处置变化。
6. 混记勘误（2026-10-28 delta 报告发现）：原「agent-skills (mattpocock/skills) 0.6.13→v1.3.1」系两条不同线混记——0.6.13 属 addyosmani/agent-skills（tag 顶未动、10-13 后零 push），v1.3.1 属 mattpocock/skills（基线应为 2026-08-24 融合轮）。已拆两行；「市集三件套依赖此线」表述撤销（三件套上游=dsh plugin-market）。
7. 封顶修正：semantica 基线后增量 196c（delta 报告 compare API 全量实测），此前台账「≥100c 封顶」为 API 封顶近似；OpenExecutive 实测 113c。判级结论不变。2026-10-31 复测 semantica 217c、OpenExecutive 124c（以 compare API 为准）。
4. 银翼评测系（v1 表 #11）为方法论类无版本轴，按口径移出组件表，落地状态归设计文档附录 B。
8. **2026-10-31 上游仓改名**：hermes-studio 的 GitHub full_name 实为 `EKKOLearnAI/ekko-studio`（旧名 `hermes-studio` 是重定向别名）；`vendor/VENDOR.md` 的 remote 行需下次同步前更新。另：v1.0.x tag 是 Android 线（APK），不是桌面稳定线，不能拿它判「最新稳定」。
9. **2026-10-31 LongHorizon 日期勘误**：PyPI `lh-harness` 0.1.8 的 `upload_time` 实为 2026-10-21（原台账记 08-20），版本与判定不变。
10. **2026-10-31 A2A 版本勘误**：稳定 release 仍 v1.0.1，但 tag 面已出 `v1.1.0-rc`（2026-10-29）；台账按「稳定版」口径不升 🔴，只记 rc。
11. **2026-10-31 OpenExecutive / mattpocock 版本推进**：OpenExecutive 已发 v0.6.8（10-30），mattpocock/skills 已发 v1.3.2（10-29）；原 10-28 台账的 v0.6.6 / v1.3.1 已过期，delta 报告需按新 tag 重跑。
12. **2026-10-31 HelixHarness 迁移**：2026-10-30 吸收轮把 HelixHarness 行登记在旧账 `docs/upstream-analysis/component-ledger.md`，违反 2026-10-28「旧账冻结」指针；本轮迁入本表 §3.2，旧账该行删除，旧账恢复 10-28 冻结态。

13. **2026-11-29 element-web 许可口径更正**：冻结档案与本轮卡面写的「Apache-2.0」已过时——v1.12.35 与 v1.12.36 均为三重许可 AGPL-3.0-only／GPL-3.0-only／Element Commercial（README.md:101-117），窗口内许可未变；本仓定位仍是「参照不入仓＋fail-soft 503」，挂载的是预构建静态资产。挂载面实际是五枚补丁而非三枚（报告 §2.1）。
14. **2026-11-29 外置盘基线对 worker 不可读**：os-taxonomy 卡实测 shell、osascript、浏览器三通道对外置盘调研区均 EPERM；以后基线文档在外置盘的卡，卡面必须写兜底条款（以台账行与本机在役面为基线、过期清单锚本机文件行号）。
15. **2026-11-29 DeepInfer 落点已归档**：10-26 融合轮的两个落点技能现只在 `~/.hermes/skills-archive/`，其必吸收 5 项无法落位，记档待定交裁决。**同日晚处置**：查明这两个技能是 2026-11-21 23:28 批量归档的（同一时刻 479 个，属全队技能清单收敛治理，低频技能放归档区按需查阅），恢复等于推翻该治理；五条已补进归档副本（v1.1.0），技能不恢复。同时更正一处读法：`~/.hermes/skills-archive/aiteam-multimodal` 是按角色分的旧技能夹快照，不是一个同名的技能。
16. **2026-11-29 OpenSecurity 判级口径**：该线按提交数判级会把平台层工程当成融合面信号——2.0...main 的 200c 里，协议层目录只有一个文件 4+/1-。以后以 `.opencode/{agents,agents-rules,skills,plugins}` 有无差异为主、提交数为辅。
17. **2026-11-29 SkillOpt「全自动」标签过宽**：前沿报告 `docs/reports/2026-10-31-rsi-frontier-survey.md` §三 自动化列写「全自动」，对采纳面不成立——v0.2.0 起 `auto_adopt` 默认 False（`skillopt_sleep/config.py:58`），先暂存再显式采纳；全自动的只是核心训练环。同表星标 18.8k 已漂移到 19358；§九「两项安全修复」欠计数（窗口内安全主题 32c，另有 #264、#336、#381）。报告是历史文档不改写，以本条为准。

## 八、变更日志

- 2026-12-04 打包前第二次补查（swarm-yuan R156，spec `2026-12-04-swarm-yuan-r156-runtime-refresh.md`，吸收总账 L037）：swarm-yuan 运行时两行进位（claude-mem 17.2.2／codex-cli rust-v0.174.0），技能 v2.107.1；吸收 0、等效印证 5、记档待定 2（P123–P124）、不吸收 27。截止口径：本次发版以打包前最后一次探针为准，此后到发布之间再移动的留给下一轮。
- 2026-12-04 发版前补查（swarm-yuan R155，spec `2026-12-04-swarm-yuan-r155-runtime-refresh.md`，吸收总账 L036）：swarm-yuan 运行时五行进位（gstack v1.107.0.0／graphify 0.9.126／claude-mem 17.2.1／impeccable cli-v4.13.2／claude-code 2.1.336），技能 v2.107.0；吸收 1（gstack #5045／#5048 临时文件纪律：security-spec §2.8＋六处脚本改 `mktemp`）、等效印证 6、记档待定 4（P119–P122）、不吸收 9；基线三树复测持平（hermes-agent main 领先 1470c）。`team/` 分发副本与宿主已装副本双向漂移记档：三件技能本批对齐，其余留同步批。
- 2026-12-04 发版批点名复核（用户令「合入main 清理无用分支，更新并发版（更新hermes agent 及 teams的profile，swarm yuan skills 及其依赖）」，spec `2026-12-04-release-v1.0.25-overlay.md`）：基线三树零移动（studio v0.8.36／hermes-agent v0.23.6／zcode 4.0.0，均为上游最新发布版）；swarm-yuan R154 运行时 22 行零移动、技能版本维持 v2.106.0；gstack #5028 默认关闭模型自动升档记入 P116；agent teams 进 v0.23.6-team.2（L035 吸收批 profile 内容）。🔴🟡 其余行本批未逐条复测。
- 2026-12-03 晚点名刷新批（§一.2 触发，用户令「更新升级组件台账到最新版，分析期间的差异并吸收完善」＋追加「包括 swarm yuan skill…」，spec `2026-12-03-tech-ledger-refresh-delta-absorption.md`，吸收总账 L035）：studio v0.8.36 换血（042/664 重锚、766 四挡语义适配、523/523 幂等二连）；五条 delta 线（pi/OpenExecutive/Sage/x402/addyosmani）收口并逐条裁决（21 吸收/13 等效印证/37 记档/36 不吸收），必吸收 21 项全落地（六技能升版＋permission-semantics 六条＋defensive-patterns 第二节＋decision-tiers v1.3＋RSI 规格第八节＋宿主 STANDARDS-MATRIX 五处＋宿主 skill-frontmatter-batch-editing 1.1.0）；台账五行改「delta 已完成」降 🟡；两政策项待用户裁决（发布冷却 5 天、x402 EVENTS 破例）；本机三件工具升级（双 prefix 订正，ocr 平台包 tarball 直装修复）；swarm-yuan R153 七行进位（v2.106.0）；驾驶舱 0.8.36-studio.1 声明前进。
- 2026-12-03 裁决执行批（用户令「完成未做及挂账」，spec `2026-12-03-pending-closeout-batch.md` P8/P9/D1）：4 条🔴候选派卡前当场复测后全数派 delta 调研卡（swarm 板、worker-researcher）——pi-harness t_f8ca77cf（v1.7.0...main 1034→1249c，apps/ 新增 p4/p3-windows）、OpenExecutive t_b735004b（85e2fd78→v0.8.1→main 99c；v0.8.1...main 19→57c）、Sage t_61b3aaa8（11-29 报告头后 +30c，v2.2.0...main 95c）、x402 t_67a65379（报告头后 75c；npm 2.33.0／PyPI 2.30.0）；卡面均条款化「仓内文件只出建议不改正本，由派卡会话收口时统一落」。P9 三件复核：RedEvoAgent 配套仓登记 `yechao-zhang/red-team-agent-skills`（pushed_at=2026-01-24 零复活，arXiv 2608.27439 仍 v2）；Dream-RSI 正主锚定 `zhengkid/Dream-RSI`＋`google-research/dream-rsi`（代码 2026-10 开源），arXiv 2609.14858 出 v2；CyberStrikeAI 12-03 复测四接口仍 404。四卡建后遇宿主 loadavg>150 尖峰＋升级换 venv，同因环境死亡各 1 次转 blocked 安全停车（未重派，unblock 即可重放）。
- 2026-12-02 点名刷新＋双底座换血批（§一.2 触发，用户令「更新台账中的所有清单组件到最新版，然后完成全功能回归测试，最后发版及发布」，spec `2026-12-02-tech-ledger-latest-compat.md`）：全表点名＋RETIRED 复活检查实测；**vendor 双基线同批升级 studio v0.8.35（1692c0a1d，16c/164f）＋hermes-agent v0.23.6（a6d60eda2a，2545c/4998f 本仓换血史上最大差量）**，入库树对象标识与上游 tag 树双一致；zcode 4.0.0 持平；agent 面重锚批 47 枚＋studio 面 37 枚（016/042 主会话手修两枚计入 studio 面），逐枚判型见 spec；本机 rea-agents 7.0.0 跨 major 升级（§4.6 盘点，3 breaking 均为 detail 语义）、ruflo 3.82.0、graphify 0.9.125、codex 0.173.0、comet 0.5.8、claude-mem 17.2.0、claude-code 2.1.334；新判🔴候选 4 条（pi-harness/OpenExecutive/Sage/x402）只记档未派卡（未获放行）；swarm-yuan R152 十行进位、技能进位 v2.105.0。
- 2026-11-29 点名刷新批（§一.2 触发，用户令「更新台账中的组件版本到最新版」＋追加「依赖或调研的第三方组件或技能、工具的版本也同步更新」，spec `2026-11-29-tech-ledger-latest-compat.md`）：全表点名＋RETIRED 复活检查实测；**vendor 单基线升级 studio v0.8.32**（f57b784f7，4 补丁上下文重锚、0 退役、clean+inject 519/519 零失败幂等二连，入库树对象标识与上游 tag 树相同）；agent v0.23.5／zcode 4.0.0 持平；exa-mcp-server 3.4.3→3.5.1；驾驶舱随底座换血进 0.8.32-studio.1。有新稳定版的线：OpenExecutive 跨 minor 到 v0.8.0、pi-harness 到 v1.7.0、ARL-Next 到 v1.5.2、addyosmani 到 0.6.18、AgentENV 到 v0.2.6、element-web 到 v1.12.36。异常 1 条：CyberStrikeAI 上游仓不可达，跟进暂停。仓名勘误三条（REAP／lh-harness／deepseek-recipe）。swarm-yuan 运行时注册表同批 R151 刷新。同日裁决执行（用户答复「推送，要升级，要」）：升档候选 8 条已派 delta 调研卡（卡号见 §二 裁决执行批注），CyberStrikeAI 因上游不可达不派；本机六个落后工具升级到位（claude-mem 插件 16.0.0→17.0.2、openspec 2.2.0、codex-security 0.11.0 等）。同日收口批（规格 `2026-11-29-ledger-delta-closeout.md`）：第一批 5 张 delta 卡完成并通过四件核验（addyosmani／Sage／os-taxonomy／DeepInfer 四行改「delta 已完成」降 🟡，element-web 必吸收 0 项；DeepInfer「调研未收口」欠账清偿）；补派 OpenExecutive、pi-harness 两张；勘误三条（element-web 许可、外置盘对 worker 不可读、DeepInfer 落点归档）。第二批：ARL-Next、SkillOpt、OpenSecurity 三张完成并通过四件核验，三行改「delta 已完成」降 🟡；ARL-Next 引擎同步落仓内正本，SkillOpt 机制级三项入 RSI 改进计划第七节、密钥后缀脱敏补进 CLI 契约库，OpenSecurity 协议层零漂移写入行内；勘误两条（OpenSecurity 判级口径、SkillOpt 全自动标签）。OpenExecutive 完成（334 行）并落四项于仓内正本；五个技能的正本自宿主回灌；勘误一条（渐进放权判定）。pi-harness 完成（198 行，1659c）并落 3 项于仓内正本（两新文件＋kanban-crash-recovery 1.1.0）；_shared 索引同步并补登记 constraint-policy；邀请链接五件套派 k12edu 卡 t_1fd54a71。至全 10 张卡收口，L027 裁决计数 27/0/1/50/53（原文写 49，是订正时漏改，本次一并改正）。同日晚后续批（规格 `2026-11-29-arl-s3-deepinfer-landing.md`，吸收总账 L028）：ARL-Next 可选项 S3 落地（wih-secret-hunter 1.2.0）、DeepInfer 必吸收 5 项补进归档技能副本（不恢复）、决策分层规则提案递卡 t_24608696。
- 2026-11-26 全面复盘与发版批（spec `2026-11-26-full-retro-design-revision-batch.md`、`2026-11-26-release-v1.0.21-overlay.md`）：vendor 三基线持平（studio v0.8.30／agent v0.23.4／zcode 4.0.0 @a4b44451）；Ycode 补丁 11→14（013 生产依赖安全刷新、014 开发依赖安全刷新、015 独立服务端接入预装文档工具——合并期让号，全量重放后补选项类型声明）；补丁在册 518（patches 504＋zcode 14，v1.0.20 时为 510）；净基线全量重放 518/518 零失败；驾驶舱 0.8.30-studio.3、整体源码包 1.0.21-overlay。
- 2026-11-25 sia 转 RETIRED（挂账 N35-4 与 N33-4 的到点复核）：实测 pushed_at=2026-08-26T17:02:30Z、零新 push，静默 90 天达线；§3.2 该行改 RETIRED，判级汇总的 RETIRED 计数 4→5（🟢 总数 28 不变，退役线仍计在 🟢）；档案保留，停上游跟进。
- 2026-11-23 ZCode 4.0.0 同步发版批（spec `2026-11-23-zcode-400-upgrade-release.md`）：**zcode 基线 3.18.2 @fec97590→4.0.0 @a4b44451**（差量 2209 文件，含未发布源码的 3.19.x 全部变更；pristine 逐文件对账 19,354/19,355 相同，唯一差异为 gradlew.bat 换行符既有偏差；清掉 2 个混入基线的钩子留痕文件）；补丁 11 条零退役（004 接管哨兵分支／006 上下文重切／009 扩为两文件并配套上游新测试／011 补 live 入口回译语义；净基线 510/510 零失败幂等，四条变异探针配套用例必红）；宿主 RPC 复制面同步 a4b44451；词条快照 zcode-400；隔离真引擎会话导入→回读闭环通过；cockpit 0.8.30-studio.2／整体包 1.0.20-overlay。未做：3.19.x 与 4.0 的新特性对本仓的功能级逐项对照（挂账）。
- 2026-11-23 N33 清偿批（spec `2026-11-23-n33-closeout-batch.md`）：REA 6.9→6.10.1 差异盘点入账（§4.5，Evidence rev2 判定不适用本仓）；noop-inject 哨兵根治（仓内 scripts 面，台账 N33-1 闭环）。
- 2026-11-23 点名刷新批（§一.2 触发，用户令「更新台账到最新版并完成兼容升级」，spec `2026-11-23-tech-ledger-latest-compat.md`）：全表点名+RETIRED 复活检查实测；**vendor 单基线升级 studio v0.8.30**（5 补丁适配、clean+inject 510/510 零失败幂等二连）；agent v0.23.3/zcode 3.18.2 持平（zcode 安装版快照 3.19.1 另账，公开源码未发布）；**Ycode 宿主 RPC 复制面同步 fec97590**（retryable/profileId 透传、EventError 订阅结束语义；守门废除全文件豁免改确定性比较，RED→GREEN 实证）；rea-agents 6.10.1/DSH 0.2.2-rc.5 本机对齐 latest；判级升 🔴 候选 9 条记档交裁决（addyosmani/SkillOpt/Sage/ARL-Next/OpenSecurity/os-taxonomy 正名公开仓/DeepInfer nv-dev/element-web develop/CyberStrikeAI）；openagentontology 复活回观察；sia/HarnessEval-W 临线观察记档；ATT&CK v20.1 行订正。
- 2026-11-13 点名刷新批（§一.2 触发，用户裁决「全做＋三 delta 重跑」，spec `2026-11-13-tech-ledger-refresh-vendor-upgrade.md`）：点名面+RETIRED 线全实测；vendor 双基线随批升级（studio v0.8.21 补丁 042/768 重锚；zcode v3.18.2 补丁零重生成 10/10 直放）；rea-agents 6.9.0 本机核验已最新（§4.4 能力差异入账）；Cybermes 复活 delta 收口＋必吸收 3 项落 security-domain-delegation v1.5.0；OpenExecutive v0.7.3/CyberStrikeAI v1.8.0 delta 收口（均外置盘 research/*-delta-20261113/）；§一.6 集成分支入 compare 基线立规（Cybermes 零漂移误判教训）；addyosmani 复活观察记档。
- 2026-11-11 zcode 3.18.0 同步批：运行时基线三树 zcode 进位 a9fe401e→b95ebaff（v3.18.0，单 sync 提交 5099 文件；session-control/插件 extension host/worktree 隔离/登录 v2 随基线获得）；补丁 002/006 重生成＋新增 011（MCP inputSchema 参数名消毒＋调用回译，Qwen Code 1.0 逐项对照唯一确凿差距吸收项）。spec `2026-11-11-zcode-3180-sync-and-qwen-absorb.md`。
- 2026-11-09 裁决执行批（同日晚）：判级升档 better-harness/pi-harness 落表（用户令「完成未做」）；OpenExecutive v0.7.0 delta 收口（外置盘 openexec-delta-20261109/）；ATT- 2026-11-09 台账刷新批：点名刷新 32 点位CK v20.1 句刷新。spec `2026-11-09-ledger-judgment-followup.md`。
- 2026-11-09 台账刷新批：点名刷新 32 点位（26＋补测 6）；openagentontology RETIRED 复核通过（94 天定谳）；x402 1497c 异常证伪（343c）挂账关闭；Graph-Engineering 正名锚定；DeepInfer +1c 漂移记档；判级建议升 🔴 2 条（better-harness/pi-harness）与 OpenExecutive v0.7.0 delta 重跑待用户裁决。spec `2026-11-09-runtime-deps-refresh.md`。

- 2026-11-03 运行时台账刷新批：zcode 基线 → a9fe401e（v3.17.2，+1 提交/203 文件，8 补丁重放零失败零重生成，幂等二连验证过；upstream/zcode 缓存树同步治理）；exa-mcp-server 3.4.1→3.4.3（npm latest 实测）；semantica v0.7.0／pua e6e6cd2／hermes-agent v0.22.6／ekko-studio v1.0.9 上游核对均无更新。spec `2026-11-03-runtime-deps-refresh.md`。
- 2026-10-31 RSI 前沿轮：新增四条 harness 自改进框架线（harness2/SkillOpt/sia/Sage，首次在册 🟢），37→41 行；判级汇总 🟢 24→28。
- 2026-10-31 同步批：zcode 基线 → a60ba6a7（v3.17.1，8 补丁重放零失败，002/006 重生成，引擎构建绿）。
- 2026-10-31 升级批：hermes-studio 基线 → v0.8.0@f67b587b9（44 件重生成/2 退役/4 迁位，重放零失败，全量绿）。
- 2026-10-31 点名刷新：三棵 vendor 树 + 本机常驻 + 🔴🟡/RETIRED 线实测；修正 37 行计数口径、HelixHarness 双源、VENDOR 改名/版本/补丁数；登记 hermes-studio v0.8.0 与 zcode 3.17.1 两个升级欠账；DeepInfer 路径与 HexStrikeAI 裁免说明补齐。
- 2026-10-28 13:38 必吸收项全部落地（两张吸收卡 done+机械验收 5 组全过）；台账任务全链完结。
- 2026-10-28 🔴 六条 delta 全部收口（最后三卡 t_767b724d/t_17bc9db5/t_b0c916bb 13:04 done）；x402/Autopt/Cybermes 按 delta 实测降档 🟡；T3 融合 done。
- 2026-10-28 类级 bug 修复记录：review 通道强制注入 sdlc-review 技能预载，但该技能已被归档治理收进 .archive/ → review 态卡派给任意 profile 必死循环（ValueError kanban_skills_unavailable）。已从归档恢复到中央库 devops 类别。教训：技能归档前应 grep kanban 源码硬依赖技能名。
- 2026-10-28 HexStrikeAI 正式 RETIRED（T1/T2 收口触发；T3 融合卡不受影响照常跑）。
- 2026-10-28 整合为终态单文件；执行 3 个月退役裁决（RETIRED 4 静默线 + laya 决策线 + artex 已归档线；HexStrikeAI 等卡收口；openagentontology 临线观察）；🔴 面六仓复测并修正判级。三件分卷原件归档 `archive/`。
- 2026-10-27 v1（动作验收）+ v2（历史 30 线差异）落盘，上游状态全量当日实测；REA 升 6.8.0、ATT&CK 刷 v20.0、rea-agents 冒烟通过。留痕卡 t_2bee444f。
